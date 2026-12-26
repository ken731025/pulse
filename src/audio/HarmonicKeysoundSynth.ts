import type { KeyMode } from '../types/chart';
import type { JudgeGrade } from '../types/game';

export type HarmonicInstrument = 'off' | 'piano' | 'eurobeat' | 'chiptune';

export interface HarmonicNotePlayParams {
  instrument: HarmonicInstrument;
  chartId: string;
  bpm: number;
  songTimeMs: number;
  lane: number;
  keyMode: KeyMode;
  grade?: JudgeGrade;
  volume?: number;
}

/**
 * 4 小節和弦進行定義：每個小節包含 5 個嚴格遞增的 MIDI 音高，對應低音到高音的軌道映射。
 */
type FourBarProgression = readonly [
  readonly [number, number, number, number, number],
  readonly [number, number, number, number, number],
  readonly [number, number, number, number, number],
  readonly [number, number, number, number, number],
];

interface TrackProgressionEntry {
  key: string;
  progression: FourBarProgression;
}

/**
 * 曲目專屬 4 小節和弦進行表：
 * - 3ZIFNKYQj7g : DJ OKAWARI - Flower Dance (G# minor: Emaj7 - F#6 - D#m7 - G#m9)
 * - p1bRqiIX1uE : cranky - 1st Anniversary (D minor Latin Disco: Dm9 - Gm7 - C9 - A7)
 * - CnrBaPQIoLA : cranky - Sagittarius (F minor Dutch Trance: Fm9 - DbM7 - Eb6 - Cm7)
 * - UUfakd1HyK0 : cranky with Queen P.A.L - 07xx1999 complete (F# minor Trance Pop: DM7 - E9 - C#m7 - F#m9)
 * - 0EljVSI2Y94 : cranky - Party4U "NanTa Clause mix" (C minor Rave: Cm9 - AbM7 - Bb9 - G7)
 */
const TRACK_PROGRESSIONS: readonly TrackProgressionEntry[] = [
  {
    // Flower Dance (G# minor)
    key: '3ZIFNKYQj7g',
    progression: [
      [52, 56, 59, 63, 68], // Bar 0: Emaj7 (E3, G#3, B3, D#4, G#4)
      [54, 58, 61, 66, 70], // Bar 1: F#6/add9 (F#3, A#3, C#4, F#4, A#4)
      [51, 54, 58, 61, 66], // Bar 2: D#m7 (D#3, F#3, A#3, C#4, F#4)
      [56, 59, 63, 66, 70], // Bar 3: G#m9 (G#3, B3, D#4, F#4, A#4)
    ],
  },
  {
    // cranky - 1st Anniversary (Latin Disco, D minor)
    key: 'p1bRqiIX1uE',
    progression: [
      [50, 53, 57, 60, 64], // Bar 0: Dm9 (D3, F3, A3, C4, E4)
      [55, 58, 62, 65, 69], // Bar 1: Gm7 (G3, Bb3, D4, F4, A4)
      [48, 52, 55, 58, 62], // Bar 2: C9 (C3, E3, G3, Bb3, D4)
      [45, 49, 52, 55, 61], // Bar 3: A7 (A2, C#3, E3, G3, C#4)
    ],
  },
  {
    // cranky - Sagittarius (Dutch Trance, F minor)
    key: 'CnrBaPQIoLA',
    progression: [
      [53, 56, 60, 63, 67], // Bar 0: Fm9 (F3, Ab3, C4, Eb4, G4)
      [49, 53, 56, 60, 65], // Bar 1: DbM7 (Db3, F3, Ab3, C4, F4)
      [51, 55, 58, 63, 67], // Bar 2: Eb6 (Eb3, G3, Bb3, Eb4, G4)
      [48, 51, 55, 58, 63], // Bar 3: Cm7 (C3, Eb3, G3, Bb3, Eb4)
    ],
  },
  {
    // cranky - 07xx1999 complete (Trance Pop, F# minor)
    key: 'UUfakd1HyK0',
    progression: [
      [50, 54, 57, 61, 66], // Bar 0: Dmaj7 (D3, F#3, A3, C#4, F#4)
      [52, 56, 59, 64, 68], // Bar 1: Eadd9 (E3, G#3, B3, E4, G#4)
      [49, 52, 56, 59, 64], // Bar 2: C#m7 (C#3, E3, G#3, B3, E4)
      [54, 57, 61, 64, 68], // Bar 3: F#m9 (F#3, A3, C#4, E4, G#4)
    ],
  },
  {
    // cranky - Party4U "NanTa Clause mix" (Rave, C minor)
    key: '0EljVSI2Y94',
    progression: [
      [48, 51, 55, 58, 62], // Bar 0: Cm9 (C3, Eb3, G3, Bb3, D4)
      [56, 60, 63, 67, 72], // Bar 1: AbM7 (Ab3, C4, Eb4, G4, C5)
      [58, 62, 65, 68, 72], // Bar 2: Bb9 (Bb3, D4, F4, Ab4, C5)
      [55, 59, 62, 65, 71], // Bar 3: G7 (G3, B3, D4, F4, B4)
    ],
  },
];

/**
 * 通用和諧小調 4 小節進行（A minor: Am9 - Fmaj7 - G6 - Em7）
 */
const DEFAULT_MINOR_PROGRESSION: FourBarProgression = [
  [57, 60, 64, 67, 71], // Bar 0: Am9 (A3, C4, E4, G4, B4)
  [53, 57, 60, 64, 69], // Bar 1: Fmaj7 (F3, A3, C4, E4, A4)
  [55, 59, 62, 64, 67], // Bar 2: G6 (G3, B3, D4, E4, G4)
  [52, 55, 59, 62, 67], // Bar 3: Em7 (E3, G3, B3, D4, G4)
];

function selectProgression(chartId: string): FourBarProgression {
  if (chartId) {
    for (const entry of TRACK_PROGRESSIONS) {
      if (chartId.includes(entry.key)) {
        return entry.progression;
      }
    }
  }
  return DEFAULT_MINOR_PROGRESSION;
}

/**
 * 依據曲目 ID、BPM、歌曲播放時間（ms）、軌道編號與按鍵模式計算當前和諧 MIDI 音高。
 * 純函式、零 DOM 依賴，同一小節內隨軌道由左至右嚴格遞增。
 */
export function resolveHarmonicMidi(
  chartId: string,
  bpm: number,
  songTimeMs: number,
  lane: number,
  keyMode: '5k+s' | '4k'
): number {
  const safeBpm = Number.isFinite(bpm) && bpm > 0 ? bpm : 120;
  const safeTimeMs = Number.isFinite(songTimeMs) ? songTimeMs : 0;
  const measureMs = (60_000 / safeBpm) * 4;
  const rawBar = Math.floor(safeTimeMs / measureMs);
  const barIndex = ((rawBar % 4) + 4) % 4;

  const progression = selectProgression(chartId);
  const chord = progression[barIndex];

  const normalizedLane = Number.isFinite(lane) ? Math.round(lane) : 0;

  if (keyMode === '5k+s') {
    // Lane 0 為轉盤（Scratch），映射為低八度和弦根音
    if (normalizedLane <= 0) {
      return chord[0] - 12;
    }
    const keyIdx = Math.max(0, Math.min(4, normalizedLane - 1));
    return chord[keyIdx];
  }

  // 4K 模式（lane 0..3）：取 [根音, 三音, 五音, 延伸頂音] 兼顧跨度與和聲張力
  const fourKeyIndices = [0, 1, 2, 4] as const;
  const keyIdx = Math.max(0, Math.min(3, normalizedLane));
  return chord[fourKeyIndices[keyIdx]];
}

const BASE_WAVETABLE_MIDI = 60; // C4 (261.6256 Hz)
const BASE_WAVETABLE_FREQ = 440 * Math.pow(2, (BASE_WAVETABLE_MIDI - 69) / 12);

/**
 * 預產三種音色的短波表 AudioBuffer（基準音高 C4），透過 playbackRate 與 detune 零延遲即時移調發聲。
 */
function buildInstrumentWavetable(
  ctx: AudioContext,
  instrument: Exclude<HarmonicInstrument, 'off'>
): AudioBuffer {
  const sr = ctx.sampleRate;

  if (instrument === 'piano') {
    const durSec = 0.42;
    const len = Math.floor(sr * durSec);
    const buf = ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    const f0 = BASE_WAVETABLE_FREQ;
    const harmonics = [
      { mult: 1, amp: 0.56, decay: 5.2 },
      { mult: 2, amp: 0.28, decay: 7.4 },
      { mult: 3, amp: 0.14, decay: 10.5 },
      { mult: 4, amp: 0.08, decay: 14.0 },
      { mult: 5, amp: 0.045, decay: 18.5 },
      { mult: 6, amp: 0.025, decay: 23.0 },
    ];

    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const attack = t < 0.0045 ? t / 0.0045 : 1;
      const tailFade = t > durSec - 0.04 ? Math.max(0, (durSec - t) / 0.04) : 1;
      let sample = 0;
      for (let h = 0; h < harmonics.length; h++) {
        const item = harmonics[h];
        sample +=
          Math.sin(2 * Math.PI * f0 * item.mult * t) *
          item.amp *
          Math.exp(-t * item.decay);
      }
      // 琴槌擊弦瞬態質感
      const hammer =
        t < 0.012
          ? Math.sin(2 * Math.PI * f0 * 9.3 * t) * Math.exp(-t * 280) * 0.14
          : 0;
      data[i] = Math.tanh((sample + hammer) * attack * tailFade * 1.15) * 0.72;
    }
    return buf;
  }

  if (instrument === 'eurobeat') {
    const durSec = 0.28;
    const len = Math.floor(sr * durSec);
    const buf = ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    const detuneRatios = [0.994, 1.0, 1.006, 2.002];
    const detuneAmps = [0.32, 0.38, 0.32, 0.16];
    let lp = 0;

    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const attack = t < 0.006 ? t / 0.006 : 1;
      const env = Math.exp(-t * 8.5) * (t > durSec - 0.03 ? Math.max(0, (durSec - t) / 0.03) : 1);
      let raw = 0;
      for (let v = 0; v < detuneRatios.length; v++) {
        const ph = (t * BASE_WAVETABLE_FREQ * detuneRatios[v]) % 1;
        raw += (ph * 2 - 1) * detuneAmps[v];
      }
      // 90s Synth Brass 動態濾波器包絡
      const cutoffAlpha = 0.08 + 0.48 * Math.exp(-t * 16);
      lp += cutoffAlpha * (raw - lp);
      data[i] = Math.tanh(lp * attack * env * 1.45) * 0.68;
    }
    return buf;
  }

  // chiptune (8-bit 25% 脈寬方波 + 微量量化感)
  const durSec = 0.2;
  const len = Math.floor(sr * durSec);
  const buf = ctx.createBuffer(1, len, sr);
  const data = buf.getChannelData(0);
  const f0 = BASE_WAVETABLE_FREQ;

  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const attack = t < 0.002 ? t / 0.002 : 1;
    const env = Math.exp(-t * 11.5) * (t > durSec - 0.02 ? Math.max(0, (durSec - t) / 0.02) : 1);
    const phase = (t * f0) % 1;
    const pulse = phase < 0.25 ? 1 : -1;
    // 輕微 8-bit 音量階梯量化
    const stepped = Math.round(pulse * env * attack * 12) / 12;
    data[i] = stepped * 0.52;
  }
  return buf;
}

/**
 * 合成黑膠轉盤刮碟音效（純 Web Audio，無外部音檔）
 * @param velocitySign >= 0 向前推碟（音高急升）；< 0 向後拉碟（音高急降）
 */
export function playVinylScratch(
  ctx: AudioContext,
  dest: AudioNode,
  velocitySign = 1
): void {
  const now = ctx.currentTime;
  const dir = velocitySign >= 0 ? 1 : -1;
  const dur = 0.115;

  // 1. 刮碟頻率掃描鋸齒核心
  const osc = ctx.createOscillator();
  const bp = ctx.createBiquadFilter();
  const gain = ctx.createGain();

  osc.type = 'sawtooth';
  if (dir > 0) {
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(1680, now + dur * 0.58);
    osc.frequency.exponentialRampToValueAtTime(520, now + dur);
  } else {
    osc.frequency.setValueAtTime(1520, now);
    osc.frequency.exponentialRampToValueAtTime(260, now + dur * 0.62);
    osc.frequency.exponentialRampToValueAtTime(640, now + dur);
  }

  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(dir > 0 ? 1450 : 1100, now);
  bp.Q.setValueAtTime(2.4, now);

  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(0.38, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

  osc.connect(bp);
  bp.connect(gain);
  gain.connect(dest);
  osc.start(now);
  osc.stop(now + dur + 0.01);

  // 2. 黑膠溝槽摩擦高頻雜訊
  const nLen = Math.floor(ctx.sampleRate * dur);
  const noiseBuf = ctx.createBuffer(1, nLen, ctx.sampleRate);
  const nData = noiseBuf.getChannelData(0);
  for (let i = 0; i < nLen; i++) {
    const t = i / ctx.sampleRate;
    const env = Math.sin(Math.PI * Math.min(1, t / dur));
    nData[i] = (Math.random() * 2 - 1) * env * 0.35;
  }
  const nSrc = ctx.createBufferSource();
  nSrc.buffer = noiseBuf;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(2400, now);
  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(0.28, now);
  nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

  nSrc.connect(hp);
  hp.connect(nGain);
  nGain.connect(dest);
  nSrc.start(now);
}

/**
 * 合成 1998 街機投幣音效（金屬硬幣落槽回彈 + 經典 Credit 確認雙音）
 */
export function playCoinDropSound(ctx: AudioContext, dest: AudioNode): void {
  const now = ctx.currentTime;

  // 1. 金屬硬幣雙重撞擊（0ms 與 +48ms）
  const clinks = [
    { offset: 0, freqs: [2640, 3960, 5420], amp: 0.16, dur: 0.085 },
    { offset: 0.048, freqs: [2880, 4320, 6120], amp: 0.11, dur: 0.07 },
  ];
  for (const clink of clinks) {
    const t0 = now + clink.offset;
    for (let i = 0; i < clink.freqs.length; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(clink.freqs[i], t0);
      gain.gain.setValueAtTime(clink.amp / (i + 1), t0);
      gain.gain.exponentialRampToValueAtTime(0.0008, t0 + clink.dur);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(t0);
      osc.stop(t0 + clink.dur + 0.01);
    }
  }

  // 2. 經典 90s 街機 Credit 確認雙音（B5 -> E6）
  const chimeNotes = [
    { offset: 0.095, freq: 987.77, dur: 0.085 },
    { offset: 0.175, freq: 1318.51, dur: 0.28 },
  ];
  for (const note of chimeNotes) {
    const t0 = now + note.offset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(note.freq, t0);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(4200, t0);

    gain.gain.setValueAtTime(0.001, t0);
    gain.gain.linearRampToValueAtTime(0.2, t0 + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + note.dur);

    osc.connect(lp);
    lp.connect(gain);
    gain.connect(dest);
    osc.start(t0);
    osc.stop(t0 + note.dur + 0.015);
  }
}

/**
 * 合成 CRT 映像管開機音效（消磁低頻脈衝 + 高壓充電靜電掃頻）
 */
export function playCrtPowerOnSound(ctx: AudioContext, dest: AudioNode): void {
  const now = ctx.currentTime;

  // 1. 消磁線圈 Degauss 低頻「嗡—咚」
  const degaussOsc = ctx.createOscillator();
  const degaussGain = ctx.createGain();
  degaussOsc.type = 'triangle';
  degaussOsc.frequency.setValueAtTime(118, now);
  degaussOsc.frequency.exponentialRampToValueAtTime(52, now + 0.28);
  degaussGain.gain.setValueAtTime(0.42, now);
  degaussGain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
  degaussOsc.connect(degaussGain);
  degaussGain.connect(dest);
  degaussOsc.start(now);
  degaussOsc.stop(now + 0.36);

  // 2. 靜電劈啪微噪脈衝
  const staticLen = Math.floor(ctx.sampleRate * 0.24);
  const staticBuf = ctx.createBuffer(1, staticLen, ctx.sampleRate);
  const sData = staticBuf.getChannelData(0);
  for (let i = 0; i < staticLen; i++) {
    const t = i / ctx.sampleRate;
    const crackle = Math.random() > 0.96 ? 1.8 : 0.35;
    sData[i] = (Math.random() * 2 - 1) * crackle * Math.exp(-t * 14);
  }
  const sSrc = ctx.createBufferSource();
  sSrc.buffer = staticBuf;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(3400, now);
  bp.Q.setValueAtTime(1.2, now);
  const sGain = ctx.createGain();
  sGain.gain.setValueAtTime(0.22, now);
  sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
  sSrc.connect(bp);
  bp.connect(sGain);
  sGain.connect(dest);
  sSrc.start(now);

  // 3. 映像管行掃描高頻充電音（柔化至 9.2kHz -> 11.4kHz，維持臨場感不刺耳）
  const whineOsc = ctx.createOscillator();
  const whineGain = ctx.createGain();
  whineOsc.type = 'sine';
  whineOsc.frequency.setValueAtTime(7800, now + 0.04);
  whineOsc.frequency.exponentialRampToValueAtTime(11200, now + 0.38);
  whineGain.gain.setValueAtTime(0.0005, now + 0.04);
  whineGain.gain.linearRampToValueAtTime(0.055, now + 0.14);
  whineGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.52);
  whineOsc.connect(whineGain);
  whineGain.connect(dest);
  whineOsc.start(now + 0.04);
  whineOsc.stop(now + 0.55);
}

/**
 * 合成復古街機戰績熱感應收據列印音效（步進馬達喀噠列印 + 結尾撕紙聲）
 */
export function playReceiptPrintSound(ctx: AudioContext, dest: AudioNode): void {
  const now = ctx.currentTime;
  const steps = 11;
  const stepInterval = 0.036;

  // 1. 步進馬達點陣列印喀噠聲
  for (let i = 0; i < steps; i++) {
    const t0 = now + i * stepInterval;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1450 + (i % 3) * 190, t0);
    osc.frequency.exponentialRampToValueAtTime(620, t0 + 0.018);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2100, t0);
    bp.Q.setValueAtTime(2.0, t0);

    gain.gain.setValueAtTime(0.14, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.022);

    osc.connect(bp);
    bp.connect(gain);
    gain.connect(dest);
    osc.start(t0);
    osc.stop(t0 + 0.025);
  }

  // 2. 結尾收據紙張撕裂高頻雜訊
  const ripStart = now + steps * stepInterval + 0.02;
  const ripDur = 0.12;
  const ripLen = Math.floor(ctx.sampleRate * ripDur);
  const ripBuf = ctx.createBuffer(1, ripLen, ctx.sampleRate);
  const ripData = ripBuf.getChannelData(0);
  for (let i = 0; i < ripLen; i++) {
    const t = i / ctx.sampleRate;
    const env = Math.sin(Math.PI * Math.min(1, t / ripDur)) * Math.exp(-t * 7);
    ripData[i] = (Math.random() * 2 - 1) * env * 0.55;
  }
  const ripSrc = ctx.createBufferSource();
  ripSrc.buffer = ripBuf;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(3200, ripStart);
  const ripGain = ctx.createGain();
  ripGain.gain.setValueAtTime(0.24, ripStart);
  ripGain.gain.exponentialRampToValueAtTime(0.001, ripStart + ripDur);

  ripSrc.connect(hp);
  hp.connect(ripGain);
  ripGain.connect(dest);
  ripSrc.start(ripStart);
}

/**
 * PULSE 和聲鍵音合成器
 * - 預產短波表 AudioBuffer（平台鋼琴 / 90s Eurobeat 鋸齒合成器 / 8-bit 方波）
 * - 依曲目和弦進行與軌道即時計算和諧 MIDI 音高並移調播放
 * - BAD 判定自動套用 ±35 cents detune 模擬走音反饋
 * - 內建純 Web Audio 合成之街機機械／刮碟／投幣／CRT 開機／收據列印音效
 */
export class HarmonicKeysoundSynth {
  private wavetableCache = new WeakMap<
    AudioContext,
    Partial<Record<Exclude<HarmonicInstrument, 'off'>, AudioBuffer>>
  >();
  private badDetuneSign = 1;

  private getWavetable(
    ctx: AudioContext,
    instrument: Exclude<HarmonicInstrument, 'off'>
  ): AudioBuffer {
    let perCtx = this.wavetableCache.get(ctx);
    if (!perCtx) {
      perCtx = {};
      this.wavetableCache.set(ctx, perCtx);
    }
    let buffer = perCtx[instrument];
    if (!buffer) {
      buffer = buildInstrumentWavetable(ctx, instrument);
      perCtx[instrument] = buffer;
    }
    return buffer;
  }

  /**
   * 預熱指定 AudioContext 的三種樂器短波表，消除首次按鍵建立延遲。
   */
  public warmup(ctx: AudioContext): void {
    this.getWavetable(ctx, 'piano');
    this.getWavetable(ctx, 'eurobeat');
    this.getWavetable(ctx, 'chiptune');
  }

  /**
   * 播放和聲鍵音（5K+S 的 lane 0 轉盤自動播放黑膠刮碟聲；BAD 判定附加 ±35 cents detune）
   */
  public playNote(
    ctx: AudioContext,
    dest: AudioNode,
    params: HarmonicNotePlayParams
  ): void {
    const {
      instrument,
      chartId,
      bpm,
      songTimeMs,
      lane,
      keyMode,
      grade,
      volume = 0.85,
    } = params;

    if (instrument === 'off') return;
    if (grade === 'POOR') return;

    // 5K+S 轉盤軌道改以刮碟聲呈現，BAD 時反向拉碟呈現頓挫感
    if (keyMode === '5k+s' && lane === 0) {
      this.playVinylScratch(ctx, dest, grade === 'BAD' ? -1 : 1);
      return;
    }

    const midi = resolveHarmonicMidi(chartId, bpm, songTimeMs, lane, keyMode);
    const buffer = this.getWavetable(ctx, instrument);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = Math.pow(2, (midi - BASE_WAVETABLE_MIDI) / 12);

    // BAD 判定套用 ±35 cents 失準走音（正負交替呈現明顯失諧手感）
    if (grade === 'BAD') {
      src.detune.value = 35 * this.badDetuneSign;
      this.badDetuneSign = -this.badDetuneSign;
    } else {
      src.detune.value = 0;
    }

    const gain = ctx.createGain();
    const clampedVol = Math.max(0, Math.min(1.5, volume));
    const gradeMultiplier =
      grade === 'BAD' ? 0.68 : grade === 'GOOD' ? 0.88 : 1.0;
    gain.gain.setValueAtTime(clampedVol * gradeMultiplier, ctx.currentTime);

    src.connect(gain);
    gain.connect(dest);
    src.start(ctx.currentTime);
  }

  public playVinylScratch(
    ctx: AudioContext,
    dest: AudioNode,
    velocitySign = 1
  ): void {
    playVinylScratch(ctx, dest, velocitySign);
  }

  public playCoinDropSound(ctx: AudioContext, dest: AudioNode): void {
    playCoinDropSound(ctx, dest);
  }

  public playCrtPowerOnSound(ctx: AudioContext, dest: AudioNode): void {
    playCrtPowerOnSound(ctx, dest);
  }

  public playReceiptPrintSound(ctx: AudioContext, dest: AudioNode): void {
    playReceiptPrintSound(ctx, dest);
  }
}

export const sharedHarmonicSynth = new HarmonicKeysoundSynth();
