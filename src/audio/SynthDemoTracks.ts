import { sharedAudioEngine } from './AudioEngine';
import {
  getOriginalSynthCharts,
  isOriginalSynthTrack,
  renderOriginalTrackAudio,
} from './OriginalSynthTracks';
import type {
  ChartNote,
  DifficultyName,
  KeyMode,
  ProceduralTheme,
  PulseChart,
} from '../types/chart';

interface DemoSongBlueprint {
  groupId: string;
  title: string;
  subtitle: string;
  artist: string;
  genre: string;
  bpm: number;
  measures: number;
  theme: ProceduralTheme;
  coverAccent: string;
  scaleNotes: number[]; // MIDI notes
  chordRoots: number[]; // 4-bar progression
  leadPattern: number[]; // 16-step scale index (-1 = rest)
  bassPattern: number[]; // 16-step octave offset (-1 = rest)
  scratchSteps: number[]; // 16-step scratch positions
  levels: Record<KeyMode, { difficulty: DifficultyName; level: number }>;
}

const DEMO_BLUEPRINTS: DemoSongBlueprint[] = [
  {
    groupId: 'demo-neon-pulse-98',
    title: 'NEON PULSE 98',
    subtitle: 'BM98 TRIBUTE MIX',
    artist: 'PULSE SOUND TEAM',
    genre: '90s EUROBEAT / RAVE',
    bpm: 128,
    measures: 28,
    theme: 'neon-rave',
    coverAccent: '#22d3ee',
    scaleNotes: [60, 62, 63, 65, 67, 68, 70, 72, 74, 75], // C minor
    chordRoots: [48, 44, 46, 43], // Cm - Ab - Bb - G
    leadPattern: [0, -1, 4, 3, 2, -1, 4, -1, 7, 6, 4, -1, 3, 2, 0, -1],
    bassPattern: [0, 0, 12, 0, 0, 12, 0, 12, 0, 0, 12, 0, 0, 12, 7, 12],
    scratchSteps: [0, 6, 12, 14],
    levels: {
      '5k+s': { difficulty: 'NORMAL', level: 5 },
      '4k': { difficulty: 'NORMAL', level: 4 },
    },
  },
  {
    groupId: 'demo-cyber-drift',
    title: 'CYBER DRIFT',
    subtitle: 'OVERDRIVE EDIT',
    artist: 'K.SHIMIZU // SYNTH',
    genre: 'CYBER TRANCE',
    bpm: 142,
    measures: 30,
    theme: 'cyber-drift',
    coverAccent: '#f43f5e',
    scaleNotes: [62, 64, 65, 67, 69, 70, 72, 74, 76, 77], // D minor
    chordRoots: [50, 46, 48, 45], // Dm - Bb - C - A
    leadPattern: [0, 2, 4, 7, 4, 2, 5, 4, 7, 9, 7, 5, 4, 2, 3, 4],
    bassPattern: [0, 12, 0, 12, 0, 12, 0, 12, 0, 12, 0, 12, 0, 7, 10, 12],
    scratchSteps: [0, 4, 10, 14],
    levels: {
      '5k+s': { difficulty: 'HARD', level: 8 },
      '4k': { difficulty: 'HARD', level: 7 },
    },
  },
  {
    groupId: 'demo-midnight-groove',
    title: 'MIDNIGHT GROOVE',
    subtitle: 'SHIBUYA LOUNGE',
    artist: 'VELVET TURNTABLE',
    genre: 'NU-DISCO / HOUSE',
    bpm: 116,
    measures: 26,
    theme: 'midnight-groove',
    coverAccent: '#a855f7',
    scaleNotes: [57, 60, 62, 64, 67, 69, 72, 74, 76, 79], // A minor pentatonic+
    chordRoots: [45, 41, 48, 43], // Am - F - C - G
    leadPattern: [0, -1, 3, -1, 4, -1, 5, 4, 3, -1, 1, -1, 4, -1, 2, -1],
    bassPattern: [0, -1, 0, 12, -1, 0, 7, -1, 0, -1, 0, 12, -1, 7, 5, -1],
    scratchSteps: [0, 8, 12],
    levels: {
      '5k+s': { difficulty: 'EASY', level: 3 },
      '4k': { difficulty: 'EASY', level: 3 },
    },
  },
];

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function buildChartNotes(bp: DemoSongBlueprint, keyMode: KeyMode): ChartNote[] {
  const stepMs = (60_000 / bp.bpm) / 4; // 16分音符毫秒數
  const notes: ChartNote[] = [];
  let noteIndex = 0;

  for (let m = 0; m < bp.measures; m++) {
    // 段落結構：0-3 Intro, 4-11 Verse, 12-19 Chorus/Drop, 20-23 Break, 24+ Finale
    const isIntro = m < 4;
    const isDrop = (m >= 12 && m < 20) || m >= 24;
    const isBreak = m >= 20 && m < 24;

    for (let step = 0; step < 16; step++) {
      const globalStep = m * 16 + step;
      const timeMs = Math.round(globalStep * stepMs);

      // Intro 只放四分音符暖身
      if (isIntro && step % 4 !== 0) continue;
      // Break 段落主打長押與留白
      if (isBreak) {
        if (step === 0 || step === 8) {
          const lane = keyMode === '5k+s' ? ((m + (step === 8 ? 3 : 1)) % 5) + 1 : (m + step / 8) % 4;
          notes.push({
            id: `${bp.groupId}-${keyMode}-${noteIndex++}`,
            lane,
            timeMs,
            endTimeMs: Math.round(timeMs + stepMs * 5.5),
          });
        }
        if (keyMode === '5k+s' && step === 14 && m % 2 === 1) {
          notes.push({
            id: `${bp.groupId}-${keyMode}-${noteIndex++}`,
            lane: 0,
            timeMs,
          });
        }
        continue;
      }

      const leadIdx = bp.leadPattern[step];
      const isKick = step % 4 === 0;
      const isScratch = bp.scratchSteps.includes(step) && (isDrop || m % 2 === 1);

      if (keyMode === '5k+s') {
        // 轉盤音符
        if (isScratch && (step !== 0 || m % 2 === 0)) {
          notes.push({
            id: `${bp.groupId}-${keyMode}-${noteIndex++}`,
            lane: 0,
            timeMs,
          });
        }

        // 主旋律對應 5 鍵 (1..5)
        if (leadIdx >= 0) {
          // 非 Drop 段落降低 16 分音符密度讓體感更平滑
          if (!isDrop && step % 2 === 1 && bp.levels['5k+s'].level < 7) {
            continue;
          }
          const lane = ((leadIdx + (m % 2)) % 5) + 1;
          const makeLong =
            !isDrop && step === 0 && m % 4 === 3;
          notes.push({
            id: `${bp.groupId}-${keyMode}-${noteIndex++}`,
            lane,
            timeMs,
            endTimeMs: makeLong ? Math.round(timeMs + stepMs * 3.5) : undefined,
          });

          // Drop 段落重拍加入雙押和弦感
          if (isDrop && isKick && step === 0) {
            const chordLane = ((lane + 1) % 5) + 1;
            notes.push({
              id: `${bp.groupId}-${keyMode}-${noteIndex++}`,
              lane: chordLane,
              timeMs,
            });
          }
        } else if (isKick && isIntro) {
          notes.push({
            id: `${bp.groupId}-${keyMode}-${noteIndex++}`,
            lane: ((m + step / 4) % 5) + 1,
            timeMs,
          });
        }
      } else {
        // 4K 休閒模式 (0..3)
        if (leadIdx >= 0) {
          if (!isDrop && step % 2 === 1 && bp.levels['4k'].level < 6) {
            continue;
          }
          const lane = (leadIdx + m) % 4;
          const makeLong = !isDrop && step === 0 && m % 4 === 3;
          notes.push({
            id: `${bp.groupId}-${keyMode}-${noteIndex++}`,
            lane,
            timeMs,
            endTimeMs: makeLong ? Math.round(timeMs + stepMs * 3.5) : undefined,
          });

          if (isDrop && step === 0 && m % 2 === 0) {
            notes.push({
              id: `${bp.groupId}-${keyMode}-${noteIndex++}`,
              lane: (lane + 2) % 4,
              timeMs,
            });
          }
        } else if (isKick && isIntro) {
          notes.push({
            id: `${bp.groupId}-${keyMode}-${noteIndex++}`,
            lane: (m + step / 4) % 4,
            timeMs,
          });
        }
      }
    }
  }

  // 依時間與軌道排序並去重同時間同軌道音符
  notes.sort((a, b) => a.timeMs - b.timeMs || a.lane - b.lane);
  const deduped: ChartNote[] = [];
  for (const n of notes) {
    const prev = deduped[deduped.length - 1];
    if (prev && prev.lane === n.lane && Math.abs(prev.timeMs - n.timeMs) < 35) {
      continue;
    }
    deduped.push(n);
  }
  return deduped;
}

export function getBuiltinDemoCharts(): PulseChart[] {
  const charts: PulseChart[] = [...getOriginalSynthCharts()];
  for (const bp of DEMO_BLUEPRINTS) {
    const durationMs = Math.round((60_000 / bp.bpm) * 4 * bp.measures) + 1500;
    for (const keyMode of ['5k+s', '4k'] as KeyMode[]) {
      const lv = bp.levels[keyMode];
      charts.push({
        id: `${bp.groupId}-${keyMode}`,
        songGroupId: bp.groupId,
        title: bp.title,
        subtitle: bp.subtitle,
        artist: bp.artist,
        genre: bp.genre,
        sourceType: 'builtin',
        keyMode,
        bpm: bp.bpm,
        durationMs,
        difficulty: lv.difficulty,
        level: lv.level,
        offsetMs: 0,
        notes: buildChartNotes(bp, keyMode),
        bpmEvents: [{ timeMs: 0, bpm: bp.bpm, beat: 0 }],
        bgmEvents: [],
        bgaEvents: [],
        proceduralTheme: bp.theme,
        coverAccent: bp.coverAccent,
      });
    }
  }
  return charts;
}

const audioBufferCache = new Map<string, AudioBuffer>();

/**
 * 極速立體聲 PCM 合成器：於 100ms 內直接合成高品質多軌電子樂 AudioBuffer
 * 避免 OfflineAudioContext 建立數千節點造成載入延遲，實現「點下去秒開打歌」體驗
 */
export async function renderDemoTrackAudio(
  songGroupId: string,
  options?: { muteDropKicks?: boolean }
): Promise<AudioBuffer> {
  if (isOriginalSynthTrack(songGroupId)) {
    return renderOriginalTrackAudio(songGroupId, options?.muteDropKicks ?? true);
  }
  const cached = audioBufferCache.get(songGroupId);
  if (cached) return cached;

  const bp = DEMO_BLUEPRINTS.find((b) => b.groupId === songGroupId) ?? DEMO_BLUEPRINTS[0];
  const sampleRate = 44100;
  const stepSec = 60 / bp.bpm / 4;
  const totalSec = bp.measures * 16 * stepSec + 1.8;
  const totalSamples = Math.ceil(totalSec * sampleRate);

  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);

  // 輔助函式：安全疊加音訊至左右聲道（含 pan -1..1）
  const addVoice = (
    startSec: number,
    durSec: number,
    pan: number,
    generator: (t: number, dt: number) => number
  ) => {
    const s0 = Math.max(0, Math.floor(startSec * sampleRate));
    const len = Math.min(Math.floor(durSec * sampleRate), totalSamples - s0);
    const lGain = Math.sqrt(0.5 * (1 - pan));
    const rGain = Math.sqrt(0.5 * (1 + pan));
    const dt = 1 / sampleRate;
    for (let i = 0; i < len; i++) {
      const v = generator(i * dt, dt);
      left[s0 + i] += v * lGain;
      right[s0 + i] += v * rGain;
    }
  };

  // 可重複決定性雜訊（避免每次隨機波動過大）
  let seed = 1337;
  const nextNoise = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  for (let m = 0; m < bp.measures; m++) {
    const chordRoot = bp.chordRoots[m % bp.chordRoots.length];
    const isIntro = m < 4;
    const isDrop = (m >= 12 && m < 20) || m >= 24;
    const isBreak = m >= 20 && m < 24;
    const measureStart = m * 16 * stepSec;
    const measureDur = 16 * stepSec;

    // 1. 和弦 Pad（立體聲寬廣合成鋪底）
    const padFreqs = [0, 3, 7, 10].map((semi) => midiToFreq(chordRoot + 12 + semi));
    const padAmp = isBreak ? 0.055 : isDrop ? 0.048 : 0.036;
    let padLp = 0;
    const padAlpha = isDrop ? 0.16 : 0.09;
    addVoice(measureStart, measureDur, 0, (t) => {
      const env =
        t < 0.08
          ? t / 0.08
          : t > measureDur - 0.12
          ? Math.max(0, (measureDur - t) / 0.12)
          : 1;
      let sum = 0;
      for (let k = 0; k < padFreqs.length; k++) {
        const ph = (t * padFreqs[k]) % 1;
        sum += ph * 2 - 1;
      }
      padLp += padAlpha * (sum * 0.25 - padLp);
      return padLp * env * padAmp;
    });

    for (let step = 0; step < 16; step++) {
      const t0 = measureStart + step * stepSec;

      // 2. 909 Punchy Kick
      if (step % 4 === 0 && !isBreak) {
        let phase = 0;
        const kickAmp = isDrop ? 0.56 : 0.44;
        addVoice(t0, 0.22, 0, (t, dt) => {
          const freq = 42 + 115 * Math.exp(-t * 34);
          phase += 2 * Math.PI * freq * dt;
          const env = Math.exp(-t * 16);
          return Math.sin(phase) * env * kickAmp;
        });
      }

      // 3. Snappy Snare / Clap
      if ((step === 4 || step === 12) && !isIntro && !isBreak) {
        let bpState = 0;
        const snareAmp = isDrop ? 0.34 : 0.24;
        addVoice(t0, 0.15, 0.05, (t) => {
          const n = nextNoise();
          bpState = bpState * 0.72 + n * 0.28;
          const body = Math.sin(2 * Math.PI * 195 * t) * Math.exp(-t * 36) * 0.35;
          return (bpState * 0.8 + body) * Math.exp(-t * 24) * snareAmp;
        });
      }

      // 4. Crisp Hi-Hat
      if (!isBreak && (step % 2 === 1 || (isDrop && step % 2 === 0))) {
        const isOpen = step % 4 === 2;
        const dur = isOpen ? 0.1 : 0.036;
        const amp = isOpen ? 0.11 : 0.06;
        let prevN = 0;
        addVoice(t0, dur, step % 2 === 0 ? -0.25 : 0.25, (t) => {
          const n = nextNoise();
          const hp = n - prevN * 0.85;
          prevN = n;
          return hp * Math.exp(-t * (isOpen ? 28 : 95)) * amp;
        });
      }

      // 5. Rolling Synth Bass
      const bassOffset = bp.bassPattern[step];
      if (bassOffset >= 0 && !isIntro && !isBreak) {
        const freq = midiToFreq(chordRoot - 12 + bassOffset);
        let lp = 0;
        addVoice(t0, stepSec * 0.92, -0.06, (t) => {
          const saw = ((t * freq) % 1) * 2 - 1;
          const cutoff = isDrop ? 0.22 * Math.exp(-t * 9) + 0.04 : 0.14 * Math.exp(-t * 10) + 0.03;
          lp += cutoff * (saw - lp);
          return lp * Math.exp(-t * 8) * 0.34;
        });
      }

      // 6. Supersaw Lead Melody
      const leadIdx = bp.leadPattern[step];
      if (leadIdx >= 0 && !isIntro && !isBreak) {
        const freq = midiToFreq(bp.scaleNotes[leadIdx % bp.scaleNotes.length]);
        const freq2 = freq * 1.005;
        let lp = 0;
        const amp = isDrop ? 0.18 : 0.13;
        const pan = ((step % 4) - 1.5) * 0.16;
        addVoice(t0, stepSec * 1.45, pan, (t) => {
          const s1 = ((t * freq) % 1) * 2 - 1;
          const s2 = ((t * freq2) % 1) < 0.5 ? 1 : -1;
          const raw = s1 * 0.65 + s2 * 0.35;
          const alpha = isDrop ? 0.34 : 0.22;
          lp += alpha * (raw - lp);
          const env = (t < 0.008 ? t / 0.008 : 1) * Math.exp(-t * 7.5);
          return lp * env * amp;
        });
      }

      // 7. Vinyl Scratch 刮碟音效
      if (bp.scratchSteps.includes(step) && (isDrop || m % 2 === 1) && !isIntro && !isBreak) {
        let ph = 0;
        addVoice(t0, 0.11, -0.4, (t, dt) => {
          const freq = 320 + 1250 * Math.sin((t / 0.11) * Math.PI);
          ph = (ph + freq * dt) % 1;
          const saw = ph * 2 - 1;
          const env = Math.sin((t / 0.11) * Math.PI);
          return (saw * 0.75 + nextNoise() * 0.2) * env * 0.13;
        });
      }
    }
  }

  // 軟限幅器（Soft Limiter / Tanh Saturation）讓整體響度飽滿不破音
  for (let i = 0; i < totalSamples; i++) {
    left[i] = Math.tanh(left[i] * 1.25) * 0.88;
    right[i] = Math.tanh(right[i] * 1.25) * 0.88;
  }

  const ctx = sharedAudioEngine.ensureContext();
  const buffer = ctx.createBuffer(2, totalSamples, sampleRate);
  buffer.copyToChannel(left, 0);
  buffer.copyToChannel(right, 1);

  audioBufferCache.set(songGroupId, buffer);
  return buffer;
}
