import type {
  ChartNote,
  DifficultyName,
  KeyMode,
  ProceduralTheme,
  PulseChart,
} from '../types/chart';
import { sharedAudioEngine } from './AudioEngine';

export const TICKS_PER_BEAT = 480;
export const TICKS_PER_BAR = TICKS_PER_BEAT * 4; // 1920 ticks (4/4)

export type SynthInstrumentRole =
  | 'kick'
  | 'drop-kick'
  | 'snare'
  | 'clap'
  | 'hat'
  | 'bass-tri'
  | 'bass-funk'
  | 'bass-reese'
  | 'lead-bubble'
  | 'lead-brass'
  | 'lead-chip'
  | 'pad'
  | 'riser';

export interface SynthAudioEvent {
  tick: number;
  durTicks: number;
  role: SynthInstrumentRole;
  midi?: number;
  chordMidi?: number[];
  amp: number;
  pan?: number;
  accent?: boolean;
}

export interface ScheduledChartEvent {
  tick: number;
  durTicks?: number;
  lane: number;
  isDropHit?: boolean;
}

export interface OriginalTrackSpec {
  groupId: string;
  title: string;
  subtitle: string;
  artist: string;
  genre: string;
  bpm: number;
  measures: number;
  dropBars: number[];
  dropTutorialHint?: string;
  dropChordMidi: number[];
  theme: ProceduralTheme;
  coverAccent: string;
  levels: Record<KeyMode, { difficulty: DifficultyName; level: number }>;
  seed: number;
}

export interface CompiledOriginalTrack {
  spec: OriginalTrackSpec;
  audioEvents: SynthAudioEvent[];
  chartEvents: Record<KeyMode, ScheduledChartEvent[]>;
}

export function tickToSec(tick: number, bpm: number): number {
  return (tick / TICKS_PER_BEAT) * (60 / bpm);
}

export function tickToMs(tick: number, bpm: number): number {
  return Math.round(tickToSec(tick, bpm) * 1000);
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function isInsideSilenceBeat(tick: number, dropBars: readonly number[]): boolean {
  for (let i = 0; i < dropBars.length; i++) {
    const dropTick = (dropBars[i] - 1) * TICKS_PER_BAR;
    if (tick >= dropTick - TICKS_PER_BEAT && tick < dropTick) {
      return true;
    }
  }
  return false;
}

function isExactDropTick(tick: number, dropBars: readonly number[]): boolean {
  for (let i = 0; i < dropBars.length; i++) {
    if (tick === (dropBars[i] - 1) * TICKS_PER_BAR) return true;
  }
  return false;
}

function isDropBreatherTick(tick: number, dropBars: readonly number[]): boolean {
  for (let i = 0; i < dropBars.length; i++) {
    const dropTick = (dropBars[i] - 1) * TICKS_PER_BAR;
    if (tick > dropTick && tick < dropTick + TICKS_PER_BEAT) {
      return true;
    }
  }
  return false;
}

// ============================================================================
// 1. SODA ROCKET — 96 BPM, F Major, 32 bars (80s), Drop Bars: 9 (20s), 25 (60s)
// ============================================================================
const SODA_ROCKET_SPEC: OriginalTrackSpec = {
  groupId: 'orig-soda-rocket',
  title: 'SODA ROCKET',
  subtitle: 'F MAJOR BUBBLE POP',
  artist: 'PULSE 原創合成',
  genre: 'BUBBLE CHIP-POP',
  bpm: 96,
  measures: 32,
  dropBars: [9, 25],
  dropTutorialHint: '等圓圈合起來再按',
  dropChordMidi: [77, 81, 84, 86], // High F6
  theme: 'neon-rave',
  coverAccent: '#38bdf8',
  levels: {
    '5k+s': { difficulty: 'EASY', level: 2 },
    '4k': { difficulty: 'EASY', level: 1 },
  },
  seed: 9601,
};

function compileSodaRocket(): CompiledOriginalTrack {
  const spec = SODA_ROCKET_SPEC;
  const audio: SynthAudioEvent[] = [];
  const chart5k: ScheduledChartEvent[] = [];
  const chart4k: ScheduledChartEvent[] = [];

  // F6 -> C/E -> Dm7 -> Bbmaj7
  const chords = [
    { notes: [53, 57, 60, 62], bass: 41 }, // F6
    { notes: [52, 55, 60, 64], bass: 40 }, // C/E
    { notes: [50, 53, 57, 60], bass: 38 }, // Dm7
    { notes: [46, 50, 53, 57], bass: 34 }, // Bbmaj7
  ];

  // 首小節動機：A4(69) 八分, C5(72) 八分, G4(67) 四分, F4(65) 四分, 休止四分；下一句高八度回答
  const motifA: { off: number; dur: number; midi: number }[] = [
    { off: 0, dur: 210, midi: 69 },
    { off: 240, dur: 210, midi: 72 },
    { off: 480, dur: 420, midi: 67 },
    { off: 960, dur: 420, midi: 65 },
  ];
  const motifB: { off: number; dur: number; midi: number }[] = [
    { off: 0, dur: 210, midi: 81 },
    { off: 240, dur: 210, midi: 84 },
    { off: 480, dur: 420, midi: 79 },
    { off: 960, dur: 420, midi: 77 },
    { off: 1440, dur: 210, midi: 79 },
  ];

  for (let bar = 1; bar <= spec.measures; bar++) {
    const barTick = (bar - 1) * TICKS_PER_BAR;
    const chord = chords[(bar - 1) % 4];
    const isChorus = (bar >= 9 && bar <= 16) || bar >= 25;
    const isBuildupBar = bar === 7 || bar === 8 || bar === 23 || bar === 24;
    const isPreDropBar = bar === 8 || bar === 24;
    const isDropBar = spec.dropBars.includes(bar);

    // 和弦 Pad（留白拍前收乾淨）
    const padDur = isPreDropBar ? TICKS_PER_BEAT * 3 - 60 : TICKS_PER_BAR - 40;
    audio.push({
      tick: barTick,
      durTicks: padDur,
      role: 'pad',
      chordMidi: chord.notes,
      amp: isChorus ? 0.085 : 0.06,
    });

    // 鼓組與貝斯
    for (let beat = 0; beat < 4; beat++) {
      const bt = barTick + beat * TICKS_PER_BEAT;
      if (isInsideSilenceBeat(bt, spec.dropBars)) continue;

      const isKickBeat = beat === 0 || beat === 2 || (isChorus && (beat === 1 || beat === 3));
      if (isKickBeat && !isBuildupBar) {
        audio.push({
          tick: bt,
          durTicks: 260,
          role: isDropBar && beat === 0 ? 'drop-kick' : 'kick',
          amp: isChorus ? 0.56 : 0.44,
        });
      }

      // 輕拍手（副歌與主歌 2/4 拍；蓄力段逐拍拍手加速）
      if (isBuildupBar) {
        const subStep = bar === 8 || bar === 24 ? 240 : 480;
        for (let sub = 0; sub < TICKS_PER_BEAT; sub += subStep) {
          const st = bt + sub;
          if (isInsideSilenceBeat(st, spec.dropBars)) continue;
          audio.push({
            tick: st,
            durTicks: 150,
            role: 'clap',
            amp: 0.22 + (bar === 8 || bar === 24 ? 0.1 : 0),
          });
        }
      } else if (beat === 1 || beat === 3) {
        audio.push({
          tick: bt,
          durTicks: 160,
          role: 'clap',
          amp: isChorus ? 0.3 : 0.22,
        });
      }

      // 輕盈 Hi-Hat
      if (!isBuildupBar) {
        audio.push({ tick: bt + 240, durTicks: 80, role: 'hat', amp: isChorus ? 0.095 : 0.065, pan: 0.2 });
      }

      // 三角波低音（蓄力最後一小節抽掉低音，營造升空感）
      if (!isPreDropBar) {
        const bassMidi = beat === 2 ? chord.bass + 7 : chord.bass;
        audio.push({
          tick: bt,
          durTicks: 420,
          role: 'bass-tri',
          midi: bassMidi,
          amp: isChorus ? 0.38 : isBuildupBar ? 0.2 : 0.3,
        });
      }
    }

    // 汽水冒泡短方波主奏
    const phrase = bar % 2 === 1 ? motifA : motifB;
    for (const note of phrase) {
      const nt = barTick + note.off;
      if (isInsideSilenceBeat(nt, spec.dropBars)) continue;
      audio.push({
        tick: nt,
        durTicks: note.dur,
        role: 'lead-bubble',
        midi: isChorus ? note.midi + (bar >= 25 ? 12 : 0) : note.midi,
        amp: isChorus ? 0.2 : 0.16,
        pan: note.off % 480 === 0 ? -0.18 : 0.18,
      });
    }

    // 蓄力段上揚泡泡音階（T-8B..T-B）
    if (isBuildupBar) {
      const climb = [65, 67, 69, 72, 74, 77, 79, 81];
      for (let step = 0; step < 8; step++) {
        const rt = barTick + step * 240;
        if (isInsideSilenceBeat(rt, spec.dropBars)) continue;
        audio.push({
          tick: rt,
          durTicks: 180,
          role: 'riser',
          midi: climb[(step + (isPreDropBar ? 4 : 0)) % climb.length] + (isPreDropBar ? 12 : 0),
          amp: 0.11 + step * 0.012,
        });
      }
    }

    // === 譜面事件（與音訊共用同一 480-TPB 時基）===
    if (isDropBar) {
      // 引爆點 T：5K 用轉盤(0)，4K 用第 2 軌(1)；T..T+B 留空不放其他音
      chart5k.push({ tick: barTick, lane: 0, isDropHit: true });
      chart4k.push({ tick: barTick, lane: 1, isDropHit: true });
    }

    // 蓄力段保證每段 >= 4 顆（此處放 6~7 顆穩定四分音符讓新手輕鬆蓄滿 MAX）
    if (isBuildupBar) {
      const beats = isPreDropBar ? [0, 1, 2] : [0, 1, 2, 3];
      for (const beat of beats) {
        const ct = barTick + beat * TICKS_PER_BEAT;
        const lane5 = ((bar + beat) % 5) + 1;
        const lane4 = (bar + beat) % 4;
        chart5k.push({ tick: ct, lane: lane5 });
        chart4k.push({ tick: ct, lane: lane4 });
      }
      continue;
    }

    // 一般段落
    // 4K：只打四分與二分音符，全曲無雙押
    const fourKBeats = isChorus ? [0, 1, 2, 3] : [0, 2];
    for (const beat of fourKBeats) {
      const ct = barTick + beat * TICKS_PER_BEAT;
      if (isExactDropTick(ct, spec.dropBars) || isDropBreatherTick(ct, spec.dropBars) || isInsideSilenceBeat(ct, spec.dropBars)) {
        continue;
      }
      const lane4 = (bar + beat) % 4;
      chart4k.push({ tick: ct, lane: lane4 });
    }

    // 5K+S：一般四分＋八分音符兩連，轉盤只在引爆時出現
    const fiveKOffsets = isChorus
      ? [0, 240, 480, 960, 1440]
      : bar <= 4
      ? [0, 960]
      : [0, 480, 960, 1440];
    for (let oi = 0; oi < fiveKOffsets.length; oi++) {
      const ct = barTick + fiveKOffsets[oi];
      if (isExactDropTick(ct, spec.dropBars) || isDropBreatherTick(ct, spec.dropBars) || isInsideSilenceBeat(ct, spec.dropBars)) {
        continue;
      }
      const lane5 = ((bar + oi) % 5) + 1;
      chart5k.push({ tick: ct, lane: lane5 });
    }
  }

  return {
    spec,
    audioEvents: audio,
    chartEvents: { '5k+s': chart5k, '4k': chart4k },
  };
}

// ============================================================================
// 2. BRASS BANDIT — 132 BPM, G Minor, 48 bars (~87.3s), Drop Bars: 17, 33
// ============================================================================
const BRASS_BANDIT_SPEC: OriginalTrackSpec = {
  groupId: 'orig-brass-bandit',
  title: 'BRASS BANDIT',
  subtitle: 'ARCADE JAZZ-FUNK',
  artist: 'PULSE 原創合成',
  genre: 'ARCADE JAZZ-FUNK',
  bpm: 132,
  measures: 48,
  dropBars: [17, 33],
  dropChordMidi: [79, 82, 86, 89, 93], // High Gm9
  theme: 'midnight-groove',
  coverAccent: '#f59e0b',
  levels: {
    '5k+s': { difficulty: 'NORMAL', level: 6 },
    '4k': { difficulty: 'NORMAL', level: 5 },
  },
  seed: 13202,
};

function compileBrassBandit(): CompiledOriginalTrack {
  const spec = BRASS_BANDIT_SPEC;
  const audio: SynthAudioEvent[] = [];
  const chart5k: ScheduledChartEvent[] = [];
  const chart4k: ScheduledChartEvent[] = [];

  // Gm9 -> C9 -> Ebmaj7 -> D7
  const chords = [
    { notes: [55, 58, 62, 65, 69], bass: 43 }, // Gm9
    { notes: [48, 52, 55, 58, 62], bass: 36 }, // C9
    { notes: [51, 55, 58, 62], bass: 39 }, // Ebmaj7
    { notes: [50, 54, 57, 60], bass: 38 }, // D7
  ];

  // 首小節八分音符格：「休、D5、Bb4、休、G4、A4、休、F5」
  const brassMotif: { step: number; midi: number; dur: number }[] = [
    { step: 1, midi: 74, dur: 190 }, // D5
    { step: 2, midi: 70, dur: 190 }, // Bb4
    { step: 4, midi: 67, dur: 190 }, // G4
    { step: 5, midi: 69, dur: 190 }, // A4
    { step: 7, midi: 77, dur: 210 }, // F5
  ];

  for (let bar = 1; bar <= spec.measures; bar++) {
    const barTick = (bar - 1) * TICKS_PER_BAR;
    const chord = chords[(bar - 1) % 4];
    const isChorus = (bar >= 17 && bar <= 28) || bar >= 33;
    const isBuildupBar = bar === 15 || bar === 16 || bar === 31 || bar === 32;
    const isPreDropBar = bar === 16 || bar === 32;
    const isDropBar = spec.dropBars.includes(bar);

    // 放克電鋼琴和弦鋪底
    audio.push({
      tick: barTick,
      durTicks: isPreDropBar ? TICKS_PER_BEAT * 3 - 60 : TICKS_PER_BAR - 40,
      role: 'pad',
      chordMidi: chord.notes,
      amp: isChorus ? 0.065 : 0.048,
    });

    // 鼓組：切分放克大鼓 + 合成小鼓 + 搖擺感 Hi-Hat
    const kickSteps = isBuildupBar ? (isPreDropBar ? [] : [0, 4]) : [0, 3, 6];
    for (const ks of kickSteps) {
      const kt = barTick + ks * 240;
      if (isInsideSilenceBeat(kt, spec.dropBars)) continue;
      audio.push({
        tick: kt,
        durTicks: 240,
        role: isDropBar && ks === 0 ? 'drop-kick' : 'kick',
        amp: isChorus ? 0.54 : 0.44,
      });
    }

    // 小鼓（2/4 拍，蓄力段加密滾奏）
    if (isBuildupBar) {
      const snareGrid = isPreDropBar ? [0, 240, 480, 720, 960, 1080, 1200, 1320] : [480, 960, 1440];
      for (const off of snareGrid) {
        const st = barTick + off;
        if (isInsideSilenceBeat(st, spec.dropBars)) continue;
        audio.push({ tick: st, durTicks: 140, role: 'snare', amp: 0.24 + (off / 1920) * 0.16 });
      }
    } else {
      for (const off of [480, 1440]) {
        const st = barTick + off;
        if (isInsideSilenceBeat(st, spec.dropBars)) continue;
        audio.push({ tick: st, durTicks: 160, role: 'snare', amp: isChorus ? 0.36 : 0.28, pan: 0.08 });
      }
    }

    // 16 分切分 Hi-Hat
    if (!isPreDropBar) {
      for (let s = 0; s < 8; s++) {
        const ht = barTick + s * 240;
        if (isInsideSilenceBeat(ht, spec.dropBars)) continue;
        audio.push({
          tick: ht,
          durTicks: s % 2 === 1 ? 95 : 55,
          role: 'hat',
          amp: s % 2 === 1 ? 0.1 : 0.055,
          pan: s % 2 === 0 ? -0.22 : 0.22,
        });
      }
    }

    // 奇數小節：雙鋸齒短銅管動機；偶數小節：切分放克貝斯回應同一節奏！
    if (bar % 2 === 1) {
      for (const m of brassMotif) {
        const nt = barTick + m.step * 240;
        if (isInsideSilenceBeat(nt, spec.dropBars)) continue;
        audio.push({
          tick: nt,
          durTicks: m.dur,
          role: 'lead-brass',
          midi: m.midi + (bar >= 33 ? 0 : 0),
          amp: isChorus ? 0.24 : 0.18,
          pan: m.step % 2 === 0 ? -0.2 : 0.2,
        });
      }
      // 基礎根音低音托底（蓄力最後一小節抽掉低音）
      if (!isPreDropBar) {
        audio.push({ tick: barTick, durTicks: 380, role: 'bass-funk', midi: chord.bass, amp: 0.34 });
        audio.push({ tick: barTick + 960, durTicks: 340, role: 'bass-funk', midi: chord.bass + 7, amp: 0.3 });
      }
    } else {
      // 貝斯回應同一節奏型！
      if (!isPreDropBar) {
        const bassIntervals = [0, 3, 7, 10, 12];
        brassMotif.forEach((m, idx) => {
          const nt = barTick + m.step * 240;
          if (isInsideSilenceBeat(nt, spec.dropBars)) return;
          audio.push({
            tick: nt,
            durTicks: 190,
            role: 'bass-funk',
            midi: chord.bass + bassIntervals[idx % bassIntervals.length],
            amp: isChorus ? 0.38 : 0.32,
          });
        });
      }
      // 副歌偶數小節加上短銅管尾音呼應
      if (isChorus && !isPreDropBar) {
        audio.push({ tick: barTick + 1440, durTicks: 210, role: 'lead-brass', midi: 74, amp: 0.2, pan: 0.18 });
        audio.push({ tick: barTick + 1680, durTicks: 190, role: 'lead-brass', midi: 79, amp: 0.22, pan: -0.18 });
      }
    }

    // === 譜面事件 ===
    if (isDropBar) {
      chart5k.push({ tick: barTick, lane: 0, isDropHit: true });
      chart4k.push({ tick: barTick, lane: 1, isDropHit: true });
    }

    // 第二次引爆前（bar 31-32）：直接把經典銅管動機節奏交給玩家打，讓聽過的樂句變成提示！
    if (bar === 31 || bar === 32) {
      brassMotif.forEach((m, idx) => {
        const ct = barTick + m.step * 240;
        if (isInsideSilenceBeat(ct, spec.dropBars)) return;
        const lane5 = ((idx * 2 + (bar === 32 ? 1 : 0)) % 5) + 1;
        const lane4 = (idx + (bar === 32 ? 1 : 0)) % 4;
        chart5k.push({ tick: ct, lane: lane5 });
        chart4k.push({ tick: ct, lane: lane4 });
      });
      continue;
    }

    // 第一次引爆前（bar 15-16）：切分蓄力段（共 7 顆短音）
    if (bar === 15 || bar === 16) {
      const steps = bar === 15 ? [0, 2, 4, 6] : [0, 2, 4];
      steps.forEach((s, idx) => {
        const ct = barTick + s * 240;
        chart5k.push({ tick: ct, lane: ((idx + bar) % 5) + 1 });
        chart4k.push({ tick: ct, lane: (idx + bar) % 4 });
      });
      continue;
    }

    // 一般段落：4K 反拍與短交替；5K 銅管句尾加搓盤，偶爾雙押
    const patternSteps =
      bar <= 4
        ? [1, 4, 7]
        : isChorus
        ? [0, 1, 2, 4, 5, 7]
        : [1, 2, 4, 5, 7];

    patternSteps.forEach((step, idx) => {
      const ct = barTick + step * 240;
      if (isExactDropTick(ct, spec.dropBars) || isDropBreatherTick(ct, spec.dropBars) || isInsideSilenceBeat(ct, spec.dropBars)) {
        return;
      }

      // 4K 反拍與短交替
      const lane4 = (bar % 2 === 0 ? [0, 2, 1, 3, 2, 0] : [3, 1, 2, 0, 1, 3])[idx % 6];
      chart4k.push({ tick: ct, lane: lane4 });

      // 5K+S：銅管句尾 (step 7 on odd bars) 加搓盤，副歌重拍偶爾雙押
      if (bar % 2 === 1 && step === 7 && bar >= 5) {
        chart5k.push({ tick: ct, lane: 0 });
      } else {
        const lane5 = ((bar + idx * 2) % 5) + 1;
        chart5k.push({ tick: ct, lane: lane5 });
        if (isChorus && step === 4 && bar % 2 === 0) {
          chart5k.push({ tick: ct, lane: ((lane5 + 1) % 5) + 1 });
        }
      }
    });
  }

  return {
    spec,
    audioEvents: audio,
    chartEvents: { '5k+s': chart5k, '4k': chart4k },
  };
}

// ============================================================================
// 3. EVENT HORIZON // 180 — 180 BPM, F# Minor, 72 bars (96s), Drops: 17, 41, 65
// ============================================================================
const EVENT_HORIZON_SPEC: OriginalTrackSpec = {
  groupId: 'orig-event-horizon-180',
  title: 'EVENT HORIZON // 180',
  subtitle: 'CHIPTUNE DRUM & BASS',
  artist: 'PULSE 原創合成',
  genre: 'CHIPTUNE DRUM & BASS',
  bpm: 180,
  measures: 72,
  dropBars: [17, 41, 65],
  dropChordMidi: [78, 81, 85, 92], // High F#m(add9)
  theme: 'cyber-drift',
  coverAccent: '#f43f5e',
  levels: {
    '5k+s': { difficulty: 'MASTER', level: 12 },
    '4k': { difficulty: 'ANOTHER', level: 10 },
  },
  seed: 18003,
};

function compileEventHorizon(): CompiledOriginalTrack {
  const spec = EVENT_HORIZON_SPEC;
  const audio: SynthAudioEvent[] = [];
  const chart5k: ScheduledChartEvent[] = [];
  const chart4k: ScheduledChartEvent[] = [];

  // F#m(add9) -> Dmaj7 -> Bm7 -> C#7
  const chords = [
    { notes: [54, 57, 61, 68], bass: 42 }, // F#m(add9)
    { notes: [50, 54, 57, 61], bass: 38 }, // Dmaj7
    { notes: [47, 50, 54, 57], bass: 35 }, // Bm7
    { notes: [49, 53, 56, 59], bass: 37 }, // C#7
  ];

  // 首拍四個十六分：F#5(78), C#5(73), G#5(80), A5(81)；第二拍兩個八分：E5(76), C#5(73)
  const leadMotif: { off: number; dur: number; midi: number }[] = [
    { off: 0, dur: 105, midi: 78 },
    { off: 120, dur: 105, midi: 73 },
    { off: 240, dur: 105, midi: 80 },
    { off: 360, dur: 105, midi: 81 },
    { off: 480, dur: 210, midi: 76 },
    { off: 720, dur: 210, midi: 73 },
  ];

  for (let bar = 1; bar <= spec.measures; bar++) {
    const barTick = (bar - 1) * TICKS_PER_BAR;
    const chord = chords[(bar - 1) % 4];
    const isHalfTime = bar >= 33 && bar <= 40;
    const isFinale = bar >= 65;
    const isHighEnergy = (bar >= 17 && bar <= 32) || (bar >= 41 && bar <= 62) || isFinale;
    const isBuildupBar =
      bar === 15 || bar === 16 || bar === 39 || bar === 40 || bar === 63 || bar === 64;
    const isPreDropBar = bar === 16 || bar === 40 || bar === 64;
    const isDropBar = spec.dropBars.includes(bar);

    // 鋪底和弦
    audio.push({
      tick: barTick,
      durTicks: isPreDropBar ? TICKS_PER_BEAT * 3 - 60 : TICKS_PER_BAR - 40,
      role: 'pad',
      chordMidi: chord.notes,
      amp: isHalfTime ? 0.08 : 0.055,
    });

    // 鼓組：高速 DnB Two-Step vs 第 33~40 小節半拍律動（Half-time）
    if (isBuildupBar) {
      const roll = isPreDropBar
        ? [0, 240, 480, 600, 720, 840, 960, 1080, 1200, 1320]
        : [0, 480, 960, 1440];
      for (const off of roll) {
        const st = barTick + off;
        if (isInsideSilenceBeat(st, spec.dropBars)) continue;
        audio.push({
          tick: st,
          durTicks: 110,
          role: 'snare',
          amp: 0.24 + (off / 1920) * 0.18,
        });
      }
    } else if (isHalfTime) {
      // 半拍律動：Beat 1 重鼓、Beat 3 大噪音小鼓（BPM 維持 180 不變）
      audio.push({ tick: barTick, durTicks: 260, role: 'kick', amp: 0.56 });
      audio.push({ tick: barTick + 960, durTicks: 220, role: 'snare', amp: 0.42 });
      for (let s = 0; s < 8; s++) {
        audio.push({ tick: barTick + s * 240, durTicks: 60, role: 'hat', amp: 0.06, pan: s % 2 ? 0.25 : -0.25 });
      }
    } else {
      // 經典 180 BPM DnB Two-Step: Kick @ 0, 1200t | Snare @ 480t, 1440t
      audio.push({
        tick: barTick,
        durTicks: 210,
        role: isDropBar ? 'drop-kick' : 'kick',
        amp: isHighEnergy ? 0.58 : 0.46,
      });
      if (!isInsideSilenceBeat(barTick + 1200, spec.dropBars)) {
        audio.push({ tick: barTick + 1200, durTicks: 190, role: 'kick', amp: isHighEnergy ? 0.52 : 0.42 });
      }
      for (const off of [480, 1440]) {
        if (isInsideSilenceBeat(barTick + off, spec.dropBars)) continue;
        audio.push({ tick: barTick + off, durTicks: 150, role: 'snare', amp: isHighEnergy ? 0.4 : 0.3 });
      }
      for (let s = 0; s < 8; s++) {
        const ht = barTick + s * 240;
        if (isInsideSilenceBeat(ht, spec.dropBars)) continue;
        audio.push({
          tick: ht,
          durTicks: 48,
          role: 'hat',
          amp: s % 2 === 1 ? 0.095 : 0.055,
          pan: s % 2 ? 0.3 : -0.3,
        });
      }
    }

    // 微幅失諧雙鋸齒低音（Reese Bass）
    if (!isPreDropBar) {
      audio.push({
        tick: barTick,
        durTicks: isBuildupBar ? 900 : TICKS_PER_BAR - 60,
        role: 'bass-reese',
        midi: chord.bass,
        amp: isHighEnergy ? 0.36 : isHalfTime ? 0.32 : 0.24,
      });
    }

    // 短脈衝晶片主奏（最後一次引爆後疊加高八度形成收尾高潮！）
    const playLead = bar >= 5 || isFinale;
    if (playLead) {
      const repeats = isHalfTime ? [0] : [0, 960];
      for (const repOff of repeats) {
        for (const m of leadMotif) {
          const nt = barTick + repOff + m.off;
          if (nt >= barTick + TICKS_PER_BAR || isInsideSilenceBeat(nt, spec.dropBars)) continue;
          const transpose = repOff > 0 && bar % 2 === 0 ? 2 : 0;
          audio.push({
            tick: nt,
            durTicks: m.dur,
            role: 'lead-chip',
            midi: m.midi + transpose,
            amp: isHighEnergy ? 0.19 : 0.14,
            pan: m.off % 240 === 0 ? -0.22 : 0.22,
          });
          if (isFinale) {
            // 收尾高潮疊高八度
            audio.push({
              tick: nt,
              durTicks: m.dur,
              role: 'lead-chip',
              midi: m.midi + transpose + 12,
              amp: 0.11,
              pan: m.off % 240 === 0 ? 0.22 : -0.22,
            });
          }
        }
      }
    }

    // 蓄力段晶片急速爬升
    if (isBuildupBar) {
      const arp = [66, 69, 73, 76, 78, 81, 85, 88];
      for (let i = 0; i < 8; i++) {
        const rt = barTick + i * 240;
        if (isInsideSilenceBeat(rt, spec.dropBars)) continue;
        audio.push({
          tick: rt,
          durTicks: 140,
          role: 'riser',
          midi: arp[(i + (isPreDropBar ? 3 : 0)) % arp.length],
          amp: 0.12 + i * 0.012,
        });
      }
    }

    // === 譜面事件（嚴守 4K 最多 4 顆 16 分連打、5K 最多 8 顆 16 分連打＋至少一拍喘息、轉盤不與連打重疊）===
    if (isDropBar) {
      chart5k.push({ tick: barTick, lane: 0, isDropHit: true });
      chart4k.push({ tick: barTick, lane: 1, isDropHit: true });
    }

    if (isBuildupBar) {
      // 蓄力段：7~8 顆穩定八分／四分音（確保 >= 4 顆且流暢）
      const offsets = isPreDropBar ? [0, 240, 480, 720, 960, 1200] : [0, 480, 960, 1440];
      offsets.forEach((off, idx) => {
        const ct = barTick + off;
        chart5k.push({ tick: ct, lane: ((idx + bar) % 5) + 1 });
        chart4k.push({ tick: ct, lane: (idx + bar) % 4 });
      });
      continue;
    }

    if (isHalfTime) {
      // 第 33~40 小節半拍律動：大開大合重拍與長押喘息
      chart5k.push({ tick: barTick, lane: ((bar % 5) + 1), durTicks: 420 });
      chart5k.push({ tick: barTick + 960, lane: (((bar + 2) % 5) + 1) });
      if (bar % 2 === 0) chart5k.push({ tick: barTick + 1440, lane: 0 });
      chart4k.push({ tick: barTick, lane: bar % 4, durTicks: 420 });
      chart4k.push({ tick: barTick + 960, lane: (bar + 2) % 4 });
      continue;
    }

    // 高速 DnB 段落：
    // 4K：前半拍最多 4 顆十六分連打（0, 120, 240, 360），接著至少 1 拍喘息（480..960 只放單顆或休止）
    if (isHighEnergy && !isDropBar && bar % 2 === 1) {
      const stream4 = [0, 120, 240, 360];
      stream4.forEach((off, idx) => {
        const lane4 = (bar % 4 === 1 ? [0, 1, 2, 3] : [3, 2, 1, 0])[idx];
        chart4k.push({ tick: barTick + off, lane: lane4 });
      });
      // >= 1 拍喘息後於 beat 3 (960) & beat 4 (1440) 收尾
      chart4k.push({ tick: barTick + 960, lane: (bar + 1) % 4 });
      chart4k.push({ tick: barTick + 1440, lane: (bar + 3) % 4 });
    } else {
      const base4 = isDropBar ? [480, 960, 1440] : [0, 480, 720, 960, 1440];
      base4.forEach((off, idx) => {
        const ct = barTick + off;
        if (isExactDropTick(ct, spec.dropBars) || isDropBreatherTick(ct, spec.dropBars) || isInsideSilenceBeat(ct, spec.dropBars)) {
          return;
        }
        chart4k.push({ tick: ct, lane: (bar + idx) % 4 });
      });
    }

    // 5K+S：高能段最長 8 顆十六分連打（0..840t），接著至少一拍喘息（960..1440t 休止或尾拍單點）；轉盤絕不與連打重疊
    if (isHighEnergy && !isDropBar && bar % 2 === 1) {
      const stream8 = [0, 120, 240, 360, 480, 600, 720, 840];
      const stair = bar % 4 === 1 ? [1, 2, 3, 4, 5, 4, 3, 2] : [5, 4, 3, 2, 1, 2, 3, 4];
      stream8.forEach((off, idx) => {
        chart5k.push({ tick: barTick + off, lane: stair[idx] });
      });
      // 至少一拍喘息：840t 到 1440t 間隔 600t (> 480t = 1 拍)
      chart5k.push({ tick: barTick + 1440, lane: bar % 4 === 1 ? 1 : 5 });
    } else if (!isDropBar) {
      // 偶數小節：獨立轉盤點（遠離連打）＋ 雙押高潮點
      const sparse5 = [0, 480, 960, 1440];
      sparse5.forEach((off, idx) => {
        const ct = barTick + off;
        if (isInsideSilenceBeat(ct, spec.dropBars)) return;
        if (idx === 3 && bar >= 9) {
          chart5k.push({ tick: ct, lane: 0 });
        } else {
          const lane5 = ((bar + idx) % 5) + 1;
          chart5k.push({ tick: ct, lane: lane5 });
          if (isFinale && idx === 1) {
            chart5k.push({ tick: ct, lane: ((lane5 + 2) % 5) + 1 });
          }
        }
      });
    } else {
      // 引爆小節後半：T..T+B 留白，從 beat 2 (480) 後重新接入節奏
      chart5k.push({ tick: barTick + 480, lane: 3 });
      chart5k.push({ tick: barTick + 960, lane: 1 });
      chart5k.push({ tick: barTick + 960, lane: 5 });
      chart5k.push({ tick: barTick + 1440, lane: 2 });
    }
  }

  return {
    spec,
    audioEvents: audio,
    chartEvents: { '5k+s': chart5k, '4k': chart4k },
  };
}

const COMPILED_ORIGINAL_TRACKS: CompiledOriginalTrack[] = [
  compileSodaRocket(),
  compileBrassBandit(),
  compileEventHorizon(),
];

export function isOriginalSynthTrack(songGroupId: string): boolean {
  return COMPILED_ORIGINAL_TRACKS.some((t) => t.spec.groupId === songGroupId);
}

export function getOriginalSynthCharts(): PulseChart[] {
  const charts: PulseChart[] = [];

  for (const compiled of COMPILED_ORIGINAL_TRACKS) {
    const { spec } = compiled;
    const durationMs = tickToMs(spec.measures * TICKS_PER_BAR, spec.bpm) + 1500;

    for (const keyMode of ['5k+s', '4k'] as KeyMode[]) {
      const lv = spec.levels[keyMode];
      const rawEvents = compiled.chartEvents[keyMode];

      const sorted = [...rawEvents].sort((a, b) => a.tick - b.tick || a.lane - b.lane);
      const notes: ChartNote[] = [];
      let idx = 0;

      for (const ev of sorted) {
        const timeMs = tickToMs(ev.tick, spec.bpm);
        const prev = notes[notes.length - 1];
        if (prev && prev.lane === ev.lane && Math.abs(prev.timeMs - timeMs) < 30 && !ev.isDropHit) {
          continue;
        }
        const dropTag = ev.isDropHit ? `drop-bar-${Math.round(ev.tick / TICKS_PER_BAR) + 1}` : `n-${idx++}`;
        notes.push({
          id: `${spec.groupId}-${keyMode}-${dropTag}`,
          lane: ev.lane,
          timeMs,
          endTimeMs: ev.durTicks ? tickToMs(ev.tick + ev.durTicks, spec.bpm) : undefined,
          isDropHit: ev.isDropHit,
        });
      }

      charts.push({
        id: `${spec.groupId}-${keyMode}`,
        songGroupId: spec.groupId,
        title: spec.title,
        subtitle: spec.subtitle,
        artist: spec.artist,
        genre: spec.genre,
        sourceType: 'builtin',
        keyMode,
        bpm: spec.bpm,
        durationMs,
        difficulty: lv.difficulty,
        level: lv.level,
        offsetMs: 0,
        notes,
        bpmEvents: [{ timeMs: 0, bpm: spec.bpm, beat: 0 }],
        bgmEvents: [],
        bgaEvents: [],
        proceduralTheme: spec.theme,
        coverAccent: spec.coverAccent,
        dropBars: [...spec.dropBars],
        dropTutorialHint: spec.dropTutorialHint,
        dropChordMidi: [...spec.dropChordMidi],
      });
    }
  }

  return charts;
}

const originalAudioCache = new Map<string, AudioBuffer>();

/**
 * 選曲後才即時以離線立體聲合成器渲染當前曲目（絕不預載多首完整音訊）。
 * - `muteDropKicks = true`：移出引爆點 T 的重鼓並確保 [T-B, T) 徹底靜音零殘響，由玩家現場打回重鼓。
 * - `muteDropKicks = false`：保留完整伴奏與正常重鼓（供 Versus / Co-op 模式使用）。
 */
export async function renderOriginalTrackAudio(
  songGroupId: string,
  muteDropKicks = true
): Promise<AudioBuffer> {
  const cacheKey = `${songGroupId}:${muteDropKicks ? 'drop' : 'full'}`;
  const cached = originalAudioCache.get(cacheKey);
  if (cached) return cached;

  const compiled = COMPILED_ORIGINAL_TRACKS.find((t) => t.spec.groupId === songGroupId);
  if (!compiled) {
    throw new Error(`Unknown original track: ${songGroupId}`);
  }

  const { spec, audioEvents } = compiled;
  const sampleRate = 44100;
  const totalSec = tickToSec(spec.measures * TICKS_PER_BAR, spec.bpm) + 1.6;
  const totalSamples = Math.ceil(totalSec * sampleRate);

  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);

  // 固定種子偽亂數噪音（零外部音源取樣，結果完全可重現）
  let noiseSeed = spec.seed >>> 0;
  const nextNoise = () => {
    noiseSeed = (Math.imul(noiseSeed, 1664525) + 1013904223) >>> 0;
    return (noiseSeed / 0xffffffff) * 2 - 1;
  };

  const addVoice = (
    startSec: number,
    durSec: number,
    pan: number,
    gen: (t: number, dt: number) => number
  ) => {
    const s0 = Math.max(0, Math.floor(startSec * sampleRate));
    const len = Math.min(Math.floor(durSec * sampleRate), totalSamples - s0);
    if (len <= 0) return;
    const clampedPan = Math.max(-1, Math.min(1, pan));
    const lGain = Math.sqrt(0.5 * (1 - clampedPan));
    const rGain = Math.sqrt(0.5 * (1 + clampedPan));
    const dt = 1 / sampleRate;
    for (let i = 0; i < len; i++) {
      const v = gen(i * dt, dt);
      left[s0 + i] += v * lGain;
      right[s0 + i] += v * rGain;
    }
  };

  for (const ev of audioEvents) {
    if (muteDropKicks && ev.role === 'drop-kick') {
      continue;
    }

    const startSec = tickToSec(ev.tick, spec.bpm);
    const durSec = Math.max(0.03, tickToSec(ev.durTicks, spec.bpm));
    const pan = ev.pan ?? 0;

    if (ev.role === 'kick' || ev.role === 'drop-kick') {
      let ph = 0;
      addVoice(startSec, Math.max(0.2, durSec), 0, (t, dt) => {
        const freq = 42 + 125 * Math.exp(-t * 36);
        ph += 2 * Math.PI * freq * dt;
        const click = t < 0.008 ? (1 - t / 0.008) * 0.25 : 0;
        return (Math.sin(ph) + click) * Math.exp(-t * 16) * ev.amp;
      });
    } else if (ev.role === 'snare') {
      let lp = 0;
      addVoice(startSec, Math.max(0.14, durSec), pan, (t) => {
        const n = nextNoise();
        lp = lp * 0.62 + n * 0.38;
        const body = Math.sin(2 * Math.PI * 195 * t) * Math.exp(-t * 32) * 0.42;
        return (lp * 0.85 + body) * Math.exp(-t * 21) * ev.amp;
      });
    } else if (ev.role === 'clap') {
      let prev = 0;
      addVoice(startSec, 0.14, pan, (t) => {
        const n = nextNoise();
        const hp = n - prev * 0.7;
        prev = n;
        const burst = t < 0.01 ? 1 : t < 0.022 ? 0.7 : Math.exp(-(t - 0.022) * 28);
        return hp * burst * ev.amp;
      });
    } else if (ev.role === 'hat') {
      let prev = 0;
      addVoice(startSec, Math.min(0.09, durSec), pan, (t) => {
        const n = nextNoise();
        const hp = n - prev * 0.88;
        prev = n;
        return hp * Math.exp(-t * 68) * ev.amp;
      });
    } else if (ev.role === 'bass-tri' && ev.midi !== undefined) {
      const freq = midiToFreq(ev.midi);
      addVoice(startSec, durSec, -0.05, (t) => {
        const ph = (t * freq) % 1;
        const tri = 4 * Math.abs(ph - 0.5) - 1;
        const env = (t < 0.006 ? t / 0.006 : 1) * Math.exp(-t * 4.5);
        return tri * env * ev.amp;
      });
    } else if (ev.role === 'bass-funk' && ev.midi !== undefined) {
      const freq = midiToFreq(ev.midi);
      let lp = 0;
      addVoice(startSec, durSec, -0.08, (t) => {
        const saw = ((t * freq) % 1) * 2 - 1;
        const sub = Math.sin(2 * Math.PI * freq * t) * 0.45;
        const alpha = 0.28 * Math.exp(-t * 14) + 0.05;
        lp += alpha * (saw - lp);
        const env = (t < 0.004 ? t / 0.004 : 1) * Math.exp(-t * 9);
        return (lp * 0.8 + sub) * env * ev.amp;
      });
    } else if (ev.role === 'bass-reese' && ev.midi !== undefined) {
      const f1 = midiToFreq(ev.midi) * 0.996;
      const f2 = midiToFreq(ev.midi) * 1.004;
      let lp = 0;
      addVoice(startSec, durSec, 0, (t) => {
        const s1 = ((t * f1) % 1) * 2 - 1;
        const s2 = ((t * f2) % 1) * 2 - 1;
        const raw = (s1 + s2) * 0.5;
        const cutoff = 0.09 + 0.06 * Math.sin(2 * Math.PI * 1.5 * t);
        lp += cutoff * (raw - lp);
        const fadeOut = t > durSec - 0.03 ? Math.max(0, (durSec - t) / 0.03) : 1;
        const env = (t < 0.015 ? t / 0.015 : 1) * fadeOut;
        return lp * env * ev.amp;
      });
    } else if (ev.role === 'lead-bubble' && ev.midi !== undefined) {
      const freq = midiToFreq(ev.midi);
      addVoice(startSec, durSec, pan, (t) => {
        const sq = (t * freq) % 1 < 0.28 ? 1 : -1;
        const env = (t < 0.004 ? t / 0.004 : 1) * Math.exp(-t * 11);
        return sq * env * ev.amp;
      });
    } else if (ev.role === 'lead-brass' && ev.midi !== undefined) {
      const f1 = midiToFreq(ev.midi) * 0.997;
      const f2 = midiToFreq(ev.midi) * 1.003;
      let lp = 0;
      addVoice(startSec, durSec, pan, (t) => {
        const s1 = ((t * f1) % 1) * 2 - 1;
        const s2 = ((t * f2) % 1) * 2 - 1;
        const raw = (s1 + s2) * 0.5;
        const alpha = t < 0.025 ? 0.08 + (t / 0.025) * 0.34 : 0.42 * Math.exp(-(t - 0.025) * 8) + 0.08;
        lp += alpha * (raw - lp);
        const fadeOut = t > durSec - 0.025 ? Math.max(0, (durSec - t) / 0.025) : 1;
        const env = (t < 0.01 ? t / 0.01 : 1) * fadeOut;
        return lp * env * ev.amp;
      });
    } else if ((ev.role === 'lead-chip' || ev.role === 'riser') && ev.midi !== undefined) {
      const freq = midiToFreq(ev.midi);
      const duty = ev.role === 'riser' ? 0.2 : 0.25;
      addVoice(startSec, durSec, pan, (t) => {
        const sq = (t * freq) % 1 < duty ? 1 : -1;
        const env = (t < 0.003 ? t / 0.003 : 1) * Math.exp(-t * 13);
        return sq * env * ev.amp;
      });
    } else if (ev.role === 'pad' && ev.chordMidi && ev.chordMidi.length > 0) {
      const freqs = ev.chordMidi.map(midiToFreq);
      let lp = 0;
      addVoice(startSec, durSec, 0, (t) => {
        let sum = 0;
        for (let k = 0; k < freqs.length; k++) {
          sum += ((t * freqs[k]) % 1) * 2 - 1;
        }
        lp += 0.11 * (sum / freqs.length - lp);
        const fadeIn = t < 0.05 ? t / 0.05 : 1;
        const fadeOut = t > durSec - 0.08 ? Math.max(0, (durSec - t) / 0.08) : 1;
        return lp * fadeIn * fadeOut * ev.amp;
      });
    }
  }

  // 嚴格收音：在 DROP HIT 模式中，[T-B, T) 一拍完全靜音（包含任何殘響尾音）
  if (muteDropKicks) {
    const fadeSamples = Math.floor(0.012 * sampleRate);
    for (const dropBar of spec.dropBars) {
      const silenceStartSec = tickToSec((dropBar - 1) * TICKS_PER_BAR - TICKS_PER_BEAT, spec.bpm);
      const silenceEndSec = tickToSec((dropBar - 1) * TICKS_PER_BAR, spec.bpm);
      const sStart = Math.max(0, Math.floor(silenceStartSec * sampleRate));
      const sEnd = Math.min(totalSamples, Math.floor(silenceEndSec * sampleRate));

      // 靜音前 12ms 平滑淡出避免爆音 click
      for (let i = Math.max(0, sStart - fadeSamples); i < sStart; i++) {
        const g = (sStart - i) / Math.max(1, fadeSamples);
        left[i] *= g;
        right[i] *= g;
      }
      // 留白一拍徹底歸零
      for (let i = sStart; i < sEnd; i++) {
        left[i] = 0;
        right[i] = 0;
      }
    }
  }

  // 軟限幅確保響度飽滿且絕不削波破音
  for (let i = 0; i < totalSamples; i++) {
    left[i] = Math.tanh(left[i] * 1.2) * 0.88;
    right[i] = Math.tanh(right[i] * 1.2) * 0.88;
  }

  const ctx = sharedAudioEngine.ensureContext();
  const buffer = ctx.createBuffer(2, totalSamples, sampleRate);
  buffer.copyToChannel(left, 0);
  buffer.copyToChannel(right, 1);

  originalAudioCache.set(cacheKey, buffer);
  return buffer;
}
