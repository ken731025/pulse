import { THEME_PRESETS, type AppearancePreset } from './ThemePresets';
import { analyzePcmAndGenerateChart } from '../audio/AutoChartGenerator';
import type { ChartNote, DifficultyName, KeyMode, ProceduralTheme, PulseChart } from '../types/chart';

export interface SmartSongKitRequest {
  prompt: string;
  title: string;
  artist?: string;
  bpm: number;
  durationMs: number;
  keyMode: KeyMode;
  youtubeVideoId?: string;
  sourceChart?: PulseChart;
  /** 可選：上傳音訊的單聲道 PCM，會執行真正的起音與能量副歌偵測 */
  pcmData?: Float32Array;
  sampleRate?: number;
}

export interface SmartSongKitResult {
  kitName: string;
  moodTag: string;
  summary: string;
  preset: AppearancePreset;
  proceduralTheme: ProceduralTheme;
  accentColor: string;
  bpm: number;
  dropBars: number[];
  dropChordMidi: number[];
  charts: PulseChart[];
}

interface MoodRule {
  keywords: RegExp;
  presetId: string;
  moodTag: string;
  theme: ProceduralTheme;
  accent: string;
  chordMidi: number[];
  kitPrefix: string;
}

const MOOD_RULES: readonly MoodRule[] = [
  {
    keywords: /櫻|桜|sakura|flower|和風|春|祭|piano|鋼琴|治癒|抒情|moon|夜櫻/i,
    presetId: 'sakura-matsuri',
    moodTag: '夜櫻和風',
    theme: 'midnight-groove',
    accent: '#f472b6',
    chordMidi: [64, 68, 71, 75],
    kitPrefix: '夜櫻覺醒',
  },
  {
    keywords: /賽博|cyber|電音|edm|techno|rave|trap|dubstep|炸|爆|燃|fast|speed|eurobeat|hyper/i,
    presetId: 'cyber-pulse',
    moodTag: '賽博暴走',
    theme: 'cyber-drift',
    accent: '#22d3ee',
    chordMidi: [60, 64, 67, 72],
    kitPrefix: '超頻脈衝',
  },
  {
    keywords: /金|gold|皇|royal|vip|boss|史詩|epic|傳說|神曲|華麗|王者/i,
    presetId: 'gold-vip-hall',
    moodTag: '黃金殿堂',
    theme: 'neon-rave',
    accent: '#facc15',
    chordMidi: [62, 66, 69, 74],
    kitPrefix: '黃金聖殿',
  },
  {
    keywords: /極光|aurora|夢|dream|星|star|宇宙|space|fantasy|空|海|藍/i,
    presetId: 'aurora-dream',
    moodTag: '極光幻夢',
    theme: 'midnight-groove',
    accent: '#34d399',
    chordMidi: [65, 69, 72, 76],
    kitPrefix: '極光漫遊',
  },
  {
    keywords: /復古|retro|80|90|synth|vapor|蒸汽|sunset|夕陽|city|城市|disco/i,
    presetId: 'synth-sunset',
    moodTag: '蒸汽浪潮',
    theme: 'cyber-drift',
    accent: '#fb923c',
    chordMidi: [57, 60, 64, 69],
    kitPrefix: '霓虹落日',
  },
  {
    keywords: /像素|pixel|8bit|chip|game|街機|arcade|電玩|mario|boss/i,
    presetId: 'retro-pixel',
    moodTag: '像素機台',
    theme: 'neon-rave',
    accent: '#a3e635',
    chordMidi: [60, 67, 72, 76],
    kitPrefix: '像素暴擊',
  },
  {
    keywords: /競技|競賽|hard|極簡|黑|dark|obsidian|專注|高對比|pro/i,
    presetId: 'obsidian-pro',
    moodTag: '曜石競技',
    theme: 'cyber-drift',
    accent: '#94a3b8',
    chordMidi: [55, 59, 62, 67],
    kitPrefix: '曜石挑戰',
  },
];

function selectMoodRule(prompt: string, title: string, bpm: number): MoodRule {
  const combined = `${prompt} ${title}`;
  for (const rule of MOOD_RULES) {
    if (rule.keywords.test(combined)) return rule;
  }
  if (bpm >= 158) return MOOD_RULES[1]; // cyber-pulse
  if (bpm <= 112) return MOOD_RULES[0]; // sakura-matsuri
  if (bpm >= 138) return MOOD_RULES[2]; // gold-vip-hall
  return MOOD_RULES[3]; // aurora-dream
}

function detectDropBarsFromPcm(
  pcm: Float32Array,
  sampleRate: number,
  bpm: number
): number[] {
  const barMs = (60_000 / Math.max(60, bpm)) * 4;
  const barSamples = Math.max(1024, Math.floor((barMs / 1000) * sampleRate));
  const barCount = Math.floor(pcm.length / barSamples);
  if (barCount < 6) return [5];

  const energies: number[] = [];
  for (let b = 0; b < barCount; b++) {
    const start = b * barSamples;
    let sum = 0;
    const step = Math.max(1, Math.floor(barSamples / 512));
    let n = 0;
    for (let i = start; i < start + barSamples && i < pcm.length; i += step) {
      const s = pcm[i];
      sum += s * s;
      n++;
    }
    energies.push(Math.sqrt(sum / Math.max(1, n)));
  }

  // Find sharpest upward energy jumps (chorus/drop entrances).
  const scored: { bar: number; score: number }[] = [];
  for (let b = 2; b < barCount - 1; b++) {
    const prevMean = (energies[b - 1] + energies[b - 2]) / 2;
    const jump = energies[b] - prevMean;
    if (jump > 0) {
      scored.push({ bar: b + 1, score: jump + energies[b] * 0.25 });
    }
  }
  scored.sort((a, b) => b.score - a.score);

  const chosen: number[] = [];
  for (const item of scored) {
    if (chosen.every((c) => Math.abs(c - item.bar) >= 8)) {
      chosen.push(item.bar);
      if (chosen.length >= 3) break;
    }
  }
  chosen.sort((a, b) => a - b);
  return chosen.length > 0 ? chosen : [Math.max(4, Math.round(barCount * 0.35))];
}

function defaultDropBars(durationMs: number, bpm: number): number[] {
  const barMs = (60_000 / Math.max(60, bpm)) * 4;
  const totalBars = Math.max(8, Math.floor(durationMs / barMs));
  const picks = new Set<number>();
  for (const frac of [0.25, 0.55, 0.8]) {
    const raw = Math.round(totalBars * frac);
    const snapped = Math.max(4, Math.min(totalBars - 2, Math.round(raw / 4) * 4));
    picks.add(snapped);
  }
  return Array.from(picks).sort((a, b) => a - b);
}

function markDropHitNotes(notes: ChartNote[], dropBars: number[], bpm: number): ChartNote[] {
  if (dropBars.length === 0 || notes.length === 0) return notes;
  const barMs = (60_000 / Math.max(60, bpm)) * 4;
  const dropTargets = dropBars.map((b) => (b - 1) * barMs);
  const usedIdx = new Set<number>();

  const out = notes.map((n) => ({ ...n, isDropHit: false }));
  for (const target of dropTargets) {
    let bestIdx = -1;
    let bestDiff = 650;
    for (let i = 0; i < out.length; i++) {
      if (usedIdx.has(i)) continue;
      const diff = Math.abs(out[i].timeMs - target);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      out[bestIdx].isDropHit = true;
      usedIdx.add(bestIdx);
    }
  }
  return out;
}

function buildSynthesizedLadderNotes(
  bpm: number,
  durationMs: number,
  keyMode: KeyMode,
  difficulty: DifficultyName,
  seedStr: string
): ChartNote[] {
  const beatMs = 60_000 / Math.max(60, bpm);
  const safeDur = Math.max(40_000, Math.min(260_000, durationMs));
  let hash = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    hash = Math.imul(hash ^ seedStr.charCodeAt(i), 16777619);
  }
  const rand = () => {
    hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
    return ((hash >>> 0) % 10000) / 10000;
  };

  const stepBeats =
    difficulty === 'EASY' ? 1 : difficulty === 'NORMAL' ? 0.5 : difficulty === 'HARD' ? 0.5 : 0.25;
  const density =
    difficulty === 'EASY' ? 0.72 : difficulty === 'NORMAL' ? 0.68 : difficulty === 'HARD' ? 0.8 : 0.64;
  const chordChance =
    difficulty === 'EASY' ? 0.04 : difficulty === 'NORMAL' ? 0.14 : difficulty === 'HARD' ? 0.24 : 0.34;
  const minLane = keyMode === '5k+s' ? 1 : 0;
  const maxLane = keyMode === '5k+s' ? 5 : 3;

  const notes: ChartNote[] = [];
  let idx = 0;
  let prevLane = minLane;
  for (let t = beatMs * 4; t < safeDur - 2500; t += beatMs * stepBeats) {
    if (rand() > density) continue;
    const laneOffset = 1 + Math.floor(rand() * (maxLane - minLane));
    const lane = minLane + ((prevLane - minLane + laneOffset) % (maxLane - minLane + 1));
    prevLane = lane;
    const timeMs = Math.round(t);
    notes.push({ id: `kit-${difficulty}-${idx++}`, lane, timeMs });
    if (rand() < chordChance) {
      const altLane = minLane + ((lane - minLane + 2) % (maxLane - minLane + 1));
      notes.push({ id: `kit-${difficulty}-${idx++}`, lane: altLane, timeMs });
    }
    if (keyMode === '5k+s' && rand() < (difficulty === 'EASY' ? 0.06 : 0.14)) {
      notes.push({ id: `kit-${difficulty}-${idx++}`, lane: 0, timeMs });
    }
  }
  return notes;
}

const LADDER_SPECS: readonly { diff: DifficultyName; levelBase: number }[] = [
  { diff: 'EASY', levelBase: 3 },
  { diff: 'NORMAL', levelBase: 6 },
  { diff: 'HARD', levelBase: 9 },
  { diff: 'MASTER', levelBase: 12 },
];

export function generateSmartSongKit(req: SmartSongKitRequest): SmartSongKitResult {
  const safeBpm = Math.max(60, Math.min(240, Math.round(req.bpm || req.sourceChart?.bpm || 138)));
  const safeTitle = (req.title || req.sourceChart?.title || '2027 Custom Track').trim().slice(0, 64);
  const safeArtist = (req.artist || req.sourceChart?.artist || 'AI Song Kit').trim().slice(0, 48);
  const safeDur = Math.max(
    45_000,
    req.durationMs || req.sourceChart?.durationMs || 120_000
  );

  const rule = selectMoodRule(req.prompt, safeTitle, safeBpm);
  const preset = THEME_PRESETS.find((p) => p.id === rule.presetId) ?? THEME_PRESETS[0];

  let resolvedBpm = safeBpm;
  let dropBars: number[];
  if (req.pcmData && req.sampleRate) {
    const quick = analyzePcmAndGenerateChart(req.pcmData, req.sampleRate, req.keyMode, 'NORMAL');
    resolvedBpm = quick.bpm || safeBpm;
    dropBars = detectDropBarsFromPcm(req.pcmData, req.sampleRate, resolvedBpm);
  } else {
    dropBars = defaultDropBars(safeDur, resolvedBpm);
  }

  const groupId = `kit-${safeTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 20)}-${Date.now().toString(36)}`;
  const charts: PulseChart[] = LADDER_SPECS.map(({ diff, levelBase }) => {
    let baseNotes: ChartNote[];
    if (req.pcmData && req.sampleRate) {
      baseNotes = analyzePcmAndGenerateChart(req.pcmData, req.sampleRate, req.keyMode, diff).notes;
    } else if (req.sourceChart && req.sourceChart.notes.length > 0 && diff === req.sourceChart.difficulty) {
      baseNotes = req.sourceChart.notes.map((n, idx) => ({ ...n, id: `kit-${diff}-${idx}` }));
    } else {
      baseNotes = buildSynthesizedLadderNotes(
        resolvedBpm,
        safeDur,
        req.keyMode,
        diff,
        `${safeTitle}-${req.prompt}-${diff}`
      );
    }

    const withDrops = markDropHitNotes(baseNotes, dropBars, resolvedBpm);
    const levelBoost = resolvedBpm >= 165 ? 1 : 0;

    return {
      id: `${groupId}-${diff.toLowerCase()}`,
      songGroupId: groupId,
      title: safeTitle,
      subtitle: `${rule.kitPrefix} • ${diff}`,
      artist: safeArtist,
      genre: `SMART KIT • ${rule.moodTag}`,
      sourceType: req.youtubeVideoId || req.sourceChart?.youtubeVideoId ? 'youtube' : req.sourceChart?.sourceType === 'media' ? 'media' : 'custom',
      keyMode: req.keyMode,
      bpm: resolvedBpm,
      durationMs: safeDur,
      difficulty: diff,
      level: Math.min(13, levelBase + levelBoost),
      offsetMs: req.sourceChart?.offsetMs ?? 0,
      notes: withDrops,
      bpmEvents: [{ timeMs: 0, bpm: resolvedBpm, beat: 0 }],
      bgmEvents: [],
      bgaEvents: [],
      proceduralTheme: rule.theme,
      youtubeVideoId: req.youtubeVideoId ?? req.sourceChart?.youtubeVideoId,
      audioUrl: req.sourceChart?.audioUrl,
      videoUrl: req.sourceChart?.videoUrl,
      thumbnailUrl:
        (req.youtubeVideoId ?? req.sourceChart?.youtubeVideoId)
          ? `https://i.ytimg.com/vi/${req.youtubeVideoId ?? req.sourceChart?.youtubeVideoId}/hqdefault.jpg`
          : req.sourceChart?.thumbnailUrl,
      coverAccent: rule.accent,
      dropBars,
      dropChordMidi: rule.chordMidi,
      dropTutorialHint: '副歌引爆點已自動標記！',
    };
  });

  const dropLabel = dropBars.map((b) => `B${b}`).join(' / ');
  return {
    kitName: `${rule.kitPrefix}套裝`,
    moodTag: rule.moodTag,
    summary: `已配好「${preset.name}」外觀套裝、${resolvedBpm} BPM 四階譜面（EASY～MASTER）並標記 DROP HIT（${dropLabel}）。`,
    preset,
    proceduralTheme: rule.theme,
    accentColor: rule.accent,
    bpm: resolvedBpm,
    dropBars,
    dropChordMidi: rule.chordMidi,
    charts,
  };
}
