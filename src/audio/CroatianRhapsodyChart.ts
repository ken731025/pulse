import type { ChartNote, DifficultyName, PulseChart } from '../types/chart';

export const CROATIAN_RHAPSODY_VIDEO_ID = 'o3kuoEMyJGI';
export const CROATIAN_RHAPSODY_BPM = 96;
export const CROATIAN_RHAPSODY_DURATION_MS = 212_000; // 3:32 Warner Classics 官方專輯完整版
/**
 * 0:00 ~ 0:04.5 為前奏弦樂鋪陳與起手醞釀，第一段招牌鋼琴切分動機於 4,500ms 進場
 * （遊戲暫停選單亦支援本曲專屬 Chart Offset 即時微調並自動記住）
 */
export const CROATIAN_RHAPSODY_PIANO_START_MS = 4_500;

export type CroatianTier = 'normal' | 'hard' | 'another';

/**
 * 依據 Maksim Mrvica《Croatian Rhapsody》（克羅埃西亞狂想曲 / 96 BPM / 3:32）
 * 專為 4K 真實鋼琴手型編排（lane 0=低音左手 → 1=中低音 → 2=中高音 → 3=高音右手）：
 * - 0:00 ~ 0:04.5：弦樂前奏鋪陳留白
 * - Bars 0~7   (0:04.5 ~ 0:24.5)：Intro 招牌急促切分鋼琴動機＋漸強蓄力
 * - Bars 8~23  (0:24.5 ~ 1:04.5)：Theme A 悲壯激昂主旋律＋16 分短切分跳音
 * - Bars 24~39 (1:04.5 ~ 1:44.5)：Theme B 副歌高音八度齊奏＋左手延音長押對位
 * - Bars 40~51 (1:44.5 ~ 2:14.5)：Interlude 戰火靜謐獨白 → 極速音階漸強爬升
 * - Bars 52~71 (2:14.5 ~ 3:04.5)：Grand Climax 邁可森 16 分鋼琴瀑布＋雙手重音和弦
 * - Bars 72~78 (3:04.5 ~ 3:22.0)：Coda 華麗下行收束與雙手震撼終止，保留最後 10 秒餘韻淡出
 */
export function buildCroatianRhapsodyNotes(tier: CroatianTier): ChartNote[] {
  const beatMs = 60_000 / CROATIAN_RHAPSODY_BPM; // 625ms
  const stepMs = beatMs / 4; // 156.25ms (16分音符)
  const measureMs = beatMs * 4; // 2500ms
  const maxPlayableMs = 202_000; // 3:22 強制收尾，保留最後 10 秒淡出不落空音符

  const notes: ChartNote[] = [];
  let seq = 0;

  // 追蹤各軌長押結束時間，避免長押進行中在同一軌重複落鍵
  const laneBusyUntil = [0, 0, 0, 0];

  const pushNote = (bar: number, step: number, lane: number, holdSteps = 0) => {
    const safeLane = Math.max(0, Math.min(3, lane));
    const timeMs = Math.round(CROATIAN_RHAPSODY_PIANO_START_MS + bar * measureMs + step * stepMs);
    if (timeMs > maxPlayableMs) return;
    if (timeMs < laneBusyUntil[safeLane] + 55) return;

    let endTimeMs: number | undefined;
    if (holdSteps > 0) {
      const rawEnd = Math.round(timeMs + holdSteps * stepMs);
      endTimeMs = Math.min(maxPlayableMs, rawEnd);
      if (endTimeMs - timeMs < 150) {
        endTimeMs = undefined;
      }
    }

    notes.push({
      id: `cr-4k-${tier}-${seq++}`,
      lane: safeLane,
      timeMs,
      endTimeMs,
    });

    laneBusyUntil[safeLane] = Math.max(laneBusyUntil[safeLane], endTimeMs ?? timeMs);
  };

  // === 4K 真實鋼琴樂句庫（0=低音左手, 1=中低音, 2=中高音, 3=高音右手, -1=休止） ===

  // 1. Intro 招牌急促切分下行波浪動機（G#-A-G#-F#-E 節奏輪廓）
  const introMotif = [
    [2, -1, 3, -1, 2, -1, 1, 2, 0, -1, 1, -1, 2, -1, 1, -1],
    [2, -1, 3, 2, 1, -1, 0, -1, 1, -1, 2, -1, 1, -1, 0, -1],
    [1, -1, 2, -1, 3, -1, 2, 1, 2, -1, 3, -1, 2, -1, 1, -1],
    [3, -1, 2, 1, 0, -1, 1, 2, 3, -1, 2, -1, 1, -1, -1, -1],
  ];

  // 2. Theme A（悲壯激昂主旋律：招牌 16 分切分跳音與折返）
  const themeAPhrase = [
    [1, -1, 2, 3, -1, 2, 1, -1, 0, -1, 2, 1, -1, 0, 1, -1],
    [2, -1, 3, 2, 1, -1, 2, -1, 3, -1, 2, 1, 0, -1, 1, 2],
    [3, -1, 2, 3, -1, 1, 2, -1, 0, 1, 2, -1, 3, -1, 2, 1],
    [2, 1, 0, -1, 1, 2, 3, -1, 2, -1, 1, 0, 1, -1, -1, -1],
  ];

  // 3. Theme B / Chorus（高音八度齊奏爆發＋右區密集切分）
  const themeBChorus = [
    [3, -1, 2, 3, 1, -1, 2, 3, 2, -1, 1, 2, 3, -1, 2, 1],
    [3, 2, 1, -1, 2, 3, 2, 1, 0, -1, 1, 2, 3, 2, 1, -1],
    [2, -1, 3, 2, 3, -1, 1, 2, 3, -1, 2, 1, 2, 3, 2, -1],
    [3, 2, 3, 1, 2, 1, 0, -1, 1, 2, 3, 2, 1, -1, 2, -1],
  ];

  // 4. Interlude Crescendo（中段極速漸強音階爬升）
  const interludeCrescendo = [
    [0, 1, 2, 3, 2, 1, 0, 1, 2, 3, 2, 3, 1, 2, 3, 2],
    [1, 2, 3, 2, 1, 0, 1, 2, 3, 2, 1, 2, 3, 2, 1, 0],
    [0, 1, 2, 1, 2, 3, 2, 3, 1, 2, 3, 2, 0, 1, 2, 3],
    [3, 2, 1, 0, 1, 2, 3, 2, 3, 2, 1, 2, 3, -1, 2, 3],
  ];

  // 5. Grand Climax（邁可森極速 16 分鋼琴瀑布：符合人體工學的波浪交互與折返）
  const climaxWaterfall = [
    [0, 1, 2, 3, 2, 1, 0, 2, 3, 2, 1, 0, 1, 2, 3, 2],
    [3, 2, 1, 0, 1, 2, 3, 1, 2, 3, 2, 1, 0, 1, 2, 3],
    [0, 2, 1, 3, 2, 0, 1, 2, 3, 1, 2, 0, 1, 3, 2, 1],
    [3, 2, 3, 1, 2, 1, 0, 1, 2, 3, 2, 1, 0, 2, 1, 3],
  ];

  // 共 79 小節（Bars 0..78，對應 0:04.5 ~ 3:22.0）
  for (let bar = 0; bar <= 78; bar++) {
    const pIdx = bar % 4;

    // === 段落 1：Bars 0~7 (0:04.5 ~ 0:24.5) Intro 鋼琴動機登場 ===
    if (bar <= 7) {
      if (bar === 7) {
        // 第 8 小節：蓄力重拍和弦＋快速上行過門衝入主旋律
        pushNote(bar, 0, 0, 4);
        pushNote(bar, 0, 3, 4);
        if (tier === 'normal') {
          pushNote(bar, 8, 1);
          pushNote(bar, 12, 2);
          pushNote(bar, 14, 3);
        } else {
          const fill = tier === 'another' ? [8, 9, 10, 11, 12, 13, 14, 15] : [8, 10, 12, 13, 14, 15];
          for (let i = 0; i < fill.length; i++) {
            pushNote(bar, fill[i], i % 4);
          }
        }
        continue;
      }

      const row = introMotif[pIdx];
      for (let s = 0; s < 16; s++) {
        const lane = row[s];
        if (lane < 0) continue;
        if (tier === 'normal' && s % 4 !== 0 && !(s === 6 || s === 10)) continue;
        if (tier === 'hard' && s % 2 === 1 && bar < 4) continue;
        pushNote(bar, s, lane);
        // ANOTHER 在重拍加入左手低音支撐
        if (tier === 'another' && s === 0 && bar >= 4) {
          pushNote(bar, s, lane === 0 ? 3 : 0);
        }
      }
      continue;
    }

    // === 段落 2：Bars 8~23 (0:24.5 ~ 1:04.5) Theme A 招牌主旋律 ===
    if (bar >= 8 && bar <= 23) {
      const row = themeAPhrase[pIdx];
      for (let s = 0; s < 16; s++) {
        const lane = row[s];
        if (lane < 0) continue;
        if (tier === 'normal') {
          // 保留流暢 8 分主幹與拍頭，避開過密 16 分連打
          if (s % 2 === 1) continue;
          pushNote(bar, s, lane);
          if (s === 0 && pIdx === 0) {
            pushNote(bar, s, lane === 0 ? 3 : 0);
          }
        } else if (tier === 'hard') {
          // 保留招牌 16 分短切分，適度留呼吸
          if (s % 2 === 1 && bar % 2 === 0 && s > 8) continue;
          pushNote(bar, s, lane);
          if (s === 0 && bar % 2 === 0) {
            pushNote(bar, s, lane <= 1 ? 3 : 0);
          }
        } else {
          // ANOTHER：完整 16 分激昂切分＋雙手八度重擊
          pushNote(bar, s, lane);
          if ((s === 0 || (s === 8 && pIdx === 2)) && bar >= 12) {
            pushNote(bar, s, lane <= 1 ? 3 : 0);
          }
        }
      }
      continue;
    }

    // === 段落 3：Bars 24~39 (1:04.5 ~ 1:44.5) Theme B 副歌高張力爆發 ===
    if (bar >= 24 && bar <= 39) {
      const row = themeBChorus[pIdx];
      // 左手低音踏板長押（佔 lane 0，讓右手在 1,2,3 盡情彈奏高音旋律）
      const useBassHold = bar % 2 === 0 && (tier !== 'normal' || pIdx === 0);
      if (useBassHold) {
        pushNote(bar, 0, 0, 5);
      }

      for (let s = 0; s < 16; s++) {
        const lane = row[s];
        if (lane < 0) continue;
        if (useBassHold && s <= 5 && lane === 0) continue;

        if (tier === 'normal') {
          if (s % 2 === 1) continue;
          pushNote(bar, s, lane);
        } else if (tier === 'hard') {
          if (s % 4 === 3 && pIdx !== 3) continue;
          pushNote(bar, s, lane);
          if (s === 8 && pIdx === 3) {
            pushNote(bar, s, lane === 3 ? 0 : 3);
          }
        } else {
          pushNote(bar, s, lane);
          if (s === 0 && !useBassHold) {
            pushNote(bar, s, lane <= 1 ? 3 : 0);
          }
          if (s === 8 && (pIdx === 1 || pIdx === 3)) {
            pushNote(bar, s, lane === 3 ? 1 : 3);
          }
        }
      }
      continue;
    }

    // === 段落 4：Bars 40~51 (1:44.5 ~ 2:14.5) Interlude 靜謐轉折 → 漸強音階 ===
    if (bar >= 40 && bar <= 43) {
      // 4 小節抒情鋼琴獨白（長押延音＋高音單顆）
      const bassLane = pIdx % 2 === 0 ? 0 : 1;
      pushNote(bar, 0, bassLane, 6);
      pushNote(bar, 4, 2);
      pushNote(bar, 8, 3, 4);
      if (tier !== 'normal') {
        pushNote(bar, 12, 2);
        pushNote(bar, 14, 1);
      }
      if (tier === 'another') {
        pushNote(bar, 6, 3);
        pushNote(bar, 15, 2);
      }
      continue;
    }

    if (bar >= 44 && bar <= 51) {
      // 8 小節漸強（Crescendo）：前 4 小節蓄勢、後 4 小節全速音階狂奔
      const row = interludeCrescendo[pIdx];
      const fullThrottle = bar >= 48;
      for (let s = 0; s < 16; s++) {
        const lane = row[s];
        if (lane < 0) continue;
        if (tier === 'normal') {
          if (s % 2 === 1) continue;
          if (!fullThrottle && s % 4 === 2) continue;
          pushNote(bar, s, lane);
        } else if (tier === 'hard') {
          if (!fullThrottle && s % 2 === 1) continue;
          if (fullThrottle && s % 4 === 3 && bar < 50) continue;
          pushNote(bar, s, lane);
        } else {
          if (!fullThrottle && s % 4 === 3) continue;
          pushNote(bar, s, lane);
          if (fullThrottle && s === 0) {
            pushNote(bar, s, lane === 0 ? 3 : 0);
          }
        }
      }
      continue;
    }

    // === 段落 5：Bars 52~71 (2:14.5 ~ 3:04.5) Grand Climax 終極狂想高潮 ===
    if (bar >= 52 && bar <= 71) {
      const isWaterfall =
        tier === 'another'
          ? bar >= 54
          : tier === 'hard'
          ? bar >= 56 && bar % 2 === 0
          : false;
      const row = isWaterfall ? climaxWaterfall[pIdx] : themeBChorus[pIdx];

      for (let s = 0; s < 16; s++) {
        const lane = row[s];
        if (lane < 0) continue;

        if (tier === 'normal') {
          if (s % 2 === 1) continue;
          pushNote(bar, s, lane);
          if (s === 0 && bar % 2 === 0) {
            pushNote(bar, s, lane <= 1 ? 3 : 0);
          }
        } else if (tier === 'hard') {
          // 保留流暢 16 分音階裝飾與重拍八度
          if (isWaterfall && s % 4 === 3 && pIdx !== 3) continue;
          if (!isWaterfall && s % 2 === 1 && s < 8) continue;
          pushNote(bar, s, lane);
          if (s === 0 && bar % 2 === 0) {
            pushNote(bar, s, lane <= 1 ? 3 : 0);
          }
        } else {
          // ANOTHER ★10：邁可森全開 16 分鋼琴瀑布＋雙手重音和弦
          pushNote(bar, s, lane);
          if (s === 0 || (s === 8 && bar % 2 === 1)) {
            pushNote(bar, s, lane <= 1 ? 3 : 0);
          }
        }
      }
      continue;
    }

    // === 段落 6：Bars 72~77 (3:04.5 ~ 3:19.5) Coda 華麗下行收束 ===
    if (bar >= 72 && bar <= 77) {
      const row = introMotif[pIdx];
      for (let s = 0; s < 16; s++) {
        const lane = row[s];
        if (lane < 0) continue;
        if (bar >= 76 && s % 4 !== 0) continue;
        if (tier === 'normal' && s % 4 !== 0) continue;
        if (tier === 'hard' && s % 2 === 1) continue;
        const hold = bar === 77 && s === 0 ? 4 : 0;
        pushNote(bar, s, lane, hold);
      }
      continue;
    }

    // === 段落 7：Bar 78 (3:19.5 ~ 3:22.0) 雙手鋼琴震撼終止和弦 ===
    if (bar === 78) {
      pushNote(bar, 0, 0, 12);
      pushNote(bar, 0, 3, 12);
      if (tier === 'another') {
        pushNote(bar, 0, 2, 12);
      }
    }
  }

  // 最終排序與同軌防重疊保護
  notes.sort((a, b) => a.timeMs - b.timeMs || a.lane - b.lane);
  const cleaned: ChartNote[] = [];
  for (const n of notes) {
    const prev = cleaned[cleaned.length - 1];
    if (prev && prev.lane === n.lane && Math.abs(prev.timeMs - n.timeMs) < 55) continue;
    cleaned.push(n);
  }
  return cleaned;
}

export function getCroatianRhapsodyCharts(savedOffsets?: Record<string, number>): PulseChart[] {
  const specs: {
    idSuffix: string;
    tier: CroatianTier;
    difficulty: DifficultyName;
    level: number;
    subtitle: string;
  }[] = [
    {
      idSuffix: '4k-normal',
      tier: 'normal',
      difficulty: 'NORMAL',
      level: 5,
      subtitle: 'PIANO MELODY // 4K 鋼琴主旋律',
    },
    {
      idSuffix: '4k-hard',
      tier: 'hard',
      difficulty: 'HARD',
      level: 8,
      subtitle: 'SYNCOPATED RHAPSODY // 4K 激昂切分鋼琴',
    },
    {
      idSuffix: '4k-another',
      tier: 'another',
      difficulty: 'ANOTHER',
      level: 10,
      subtitle: 'VIRTUOSO WATERFALL // 4K 16分鋼琴瀑布',
    },
  ];

  return specs.map((sp) => {
    const id = `yt-${CROATIAN_RHAPSODY_VIDEO_ID}-${sp.idSuffix}`;
    return {
      id,
      songGroupId: `yt-${CROATIAN_RHAPSODY_VIDEO_ID}`,
      title: 'Croatian Rhapsody',
      subtitle: sp.subtitle,
      artist: 'Maksim Mrvica',
      genre: 'CLASSICAL CROSSOVER / PIANO',
      sourceType: 'youtube',
      keyMode: '4k',
      bpm: CROATIAN_RHAPSODY_BPM,
      durationMs: CROATIAN_RHAPSODY_DURATION_MS,
      difficulty: sp.difficulty,
      level: sp.level,
      offsetMs: savedOffsets?.[id] ?? 0,
      notes: buildCroatianRhapsodyNotes(sp.tier),
      bpmEvents: [{ timeMs: 0, bpm: CROATIAN_RHAPSODY_BPM, beat: 0 }],
      bgmEvents: [],
      bgaEvents: [],
      youtubeVideoId: CROATIAN_RHAPSODY_VIDEO_ID,
      thumbnailUrl: `https://i.ytimg.com/vi/${CROATIAN_RHAPSODY_VIDEO_ID}/hqdefault.jpg`,
      coverAccent: '#f59e0b',
    };
  });
}
