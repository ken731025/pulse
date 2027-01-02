import type { BgmEvent } from '../types/chart';
import {
  sharedHarmonicSynth,
  type HarmonicNotePlayParams,
} from './HarmonicKeysoundSynth';

export interface AudioClockState {
  isPlaying: boolean;
  isPaused: boolean;
  currentTimeMs: number;
}

/**
 * 高精度 Web Audio 引擎
 * - 支援 Lead-in 負時間（音符先從頂端落下，0ms 精準起播音樂）
 * - 支援單軌 AudioBuffer（內建示範曲 / MP3）
 * - 支援 HTMLVideoElement 雙向平滑校正同步（MP4 MV 模式）
 * - 支援 BMS Keysound 即時發聲與 BGM Lookahead 排程
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private chronoFilter: BiquadFilterNode | null = null;
  private hitsoundGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;

  // 單軌播放狀態
  private mainBuffer: AudioBuffer | null = null;
  private mainSource: AudioBufferSourceNode | null = null;
  private videoElement: HTMLVideoElement | null = null;
  private useVideoAudio = false;
  private lastVideoSeekAtMs = 0;

  // BMS 模式狀態
  private keysounds = new Map<string, AudioBuffer>();
  private bgmEvents: BgmEvent[] = [];
  private bgmCursor = 0;
  private bgmTimer: number | null = null;
  private isBmsMode = false;

  // 時鐘狀態
  private startCtxTime = 0; // 對應歌曲 time = 0ms 時的 AudioContext.currentTime
  private pausedAtMs = -1800;
  private playing = false;
  private paused = false;
  private playbackRate = 1.0;
  private lastObservedCtxTime = -1;
  private lastObservedWallMs = 0;
  private usingFallbackClock = false;
  private fallbackStartWallMs = 0;
  private fallbackStartSongMs = 0;

  // 音量與設定
  private masterVolume = 0.85;
  private hitsoundVolume = 0.55;
  private enableHitsound = true;

  // 內建合成打擊音緩衝
  private clickBuffer: AudioBuffer | null = null;
  private scratchBuffer: AudioBuffer | null = null;
  private dropKickBuffer: AudioBuffer | null = null;
  private dropSoftThudBuffer: AudioBuffer | null = null;
  private dropChordBuffers = new Map<string, AudioBuffer>();

  // 防止重複綁定 statechange 監聽器
  private stateChangeBoundCtx: AudioContext | null = null;
  private keepAliveOsc: OscillatorNode | null = null;
  private readonly handleAudioContextStateChange = (): void => {
    if (!this.ctx) return;
    this.resumeIfInterrupted(this.ctx);
  };

  private bindStateChangeListener(ctx: AudioContext): void {
    if (this.stateChangeBoundCtx === ctx) return;
    if (this.stateChangeBoundCtx) {
      this.stateChangeBoundCtx.removeEventListener('statechange', this.handleAudioContextStateChange);
    }
    ctx.addEventListener('statechange', this.handleAudioContextStateChange);
    this.stateChangeBoundCtx = ctx;
  }

  private resumeIfInterrupted(ctx: AudioContext): void {
    const state = ctx.state as string;
    if (state === 'suspended' || state === 'interrupted') {
      void ctx.resume().catch(() => {});
    }
  }

  public ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterVolume;

      this.chronoFilter = this.ctx.createBiquadFilter();
      this.chronoFilter.type = 'lowpass';
      this.chronoFilter.frequency.value = this.playbackRate < 0.95 ? 1600 : 22000;
      this.chronoFilter.Q.value = 0.7;

      this.hitsoundGain = this.ctx.createGain();
      this.hitsoundGain.gain.value = this.hitsoundVolume;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.8;

      this.masterGain.connect(this.chronoFilter);
      this.chronoFilter.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
      this.hitsoundGain.connect(this.ctx.destination);

      this.buildBuiltinHitsounds();
      sharedHarmonicSynth.warmup(this.ctx);
    }
    this.bindStateChangeListener(this.ctx);
    this.resumeIfInterrupted(this.ctx);
    return this.ctx;
  }

  /**
   * 針對 iOS Safari 在首次使用者點擊手勢內解鎖 Web Audio 播放權限
   */
  public unlockForMobile(): void {
    const ctx = this.ensureContext();
    this.bindStateChangeListener(ctx);
    this.resumeIfInterrupted(ctx);
    try {
      const silent = ctx.createBuffer(1, 1, ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = silent;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // ignore
    }
    this.startSilentKeepAlive(ctx);
  }

  public isContextRunning(): boolean {
    return Boolean(this.ctx && (this.ctx.state as string) === 'running');
  }

  private startSilentKeepAlive(ctx: AudioContext): void {
    if (this.keepAliveOsc) return;
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = 0.00001;
      osc.frequency.value = 20;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      this.keepAliveOsc = osc;
    } catch {
      // ignore
    }
  }

  /**
   * 安全讀取音訊輸出延遲（毫秒），不支援或尚未初始化時回傳 0
   */
  public getOutputLatencyMs(): number {
    const ctx = this.ctx;
    if (!ctx) return 0;
    try {
      const extCtx = ctx as AudioContext & { outputLatency?: number; baseLatency?: number };
      const latencySec = extCtx.outputLatency;
      if (typeof latencySec === 'number' && Number.isFinite(latencySec) && latencySec > 0) {
        return latencySec * 1000;
      }
      return 0;
    } catch {
      return 0;
    }
  }

  public getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  public setVolumes(master: number, hitsound: number, enableHitsound: boolean): void {
    this.masterVolume = Math.max(0, Math.min(1, master));
    this.hitsoundVolume = Math.max(0, Math.min(1, hitsound));
    this.enableHitsound = enableHitsound;

    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(this.masterVolume, this.ctx.currentTime);
    }
    if (this.hitsoundGain && this.ctx) {
      this.hitsoundGain.gain.setValueAtTime(this.hitsoundVolume, this.ctx.currentTime);
    }
    if (this.videoElement && this.useVideoAudio) {
      this.videoElement.volume = this.masterVolume;
    }
  }

  public loadAudioBuffer(buffer: AudioBuffer, videoEl?: HTMLVideoElement | null): void {
    this.stop();
    this.isBmsMode = false;
    this.mainBuffer = buffer;
    this.videoElement = videoEl ?? null;
    this.useVideoAudio = false;
    this.lastVideoSeekAtMs = 0;
    if (this.videoElement) {
      this.videoElement.muted = true;
    }
  }

  public loadVideoAsAudio(videoEl: HTMLVideoElement): void {
    this.stop();
    this.isBmsMode = false;
    this.mainBuffer = null;
    this.videoElement = videoEl;
    this.useVideoAudio = true;
    this.lastVideoSeekAtMs = 0;
    this.videoElement.muted = false;
    this.videoElement.volume = this.masterVolume;
  }

  public async loadBmsSounds(
    files: Map<string, File>,
    bgmEvents: BgmEvent[],
    onProgress?: (loaded: number, total: number) => void
  ): Promise<void> {
    this.stop();
    const ctx = this.ensureContext();
    this.isBmsMode = true;
    this.mainBuffer = null;
    this.videoElement = null;
    this.useVideoAudio = false;
    this.keysounds.clear();
    this.bgmEvents = [...bgmEvents].sort((a, b) => a.timeMs - b.timeMs);

    const entries = Array.from(files.entries());
    let loaded = 0;
    const total = entries.length;

    // 分批並行解碼避免瀏覽器同時解碼過多造成卡頓
    const batchSize = 8;
    for (let i = 0; i < entries.length; i += batchSize) {
      const batch = entries.slice(i, i + batchSize);
      await Promise.all(
        batch.map(async ([id, file]) => {
          try {
            const arr = await file.arrayBuffer();
            const decoded = await ctx.decodeAudioData(arr);
            this.keysounds.set(id, decoded);
          } catch {
            // 單一音檔解碼失敗不中斷整曲載入
          } finally {
            loaded++;
            onProgress?.(loaded, total);
          }
        })
      );
    }
  }

  public start(leadInMs = 1800, startOffsetMs = 0, rate = 1.0): void {
    const ctx = this.ensureContext();
    this.unlockForMobile();
    this.stopSourcesOnly();

    this.playbackRate = Math.max(0.5, Math.min(2.0, Number.isFinite(rate) ? rate : 1.0));
    this.applyChronoFilter(this.playbackRate);
    const initialSongMs = startOffsetMs - leadInMs;
    this.pausedAtMs = initialSongMs;
    this.startCtxTime = ctx.currentTime - initialSongMs / (1000 * this.playbackRate);
    this.playing = true;
    this.paused = false;
    this.resetClockObservation(initialSongMs);

    this.schedulePlaybackFrom(initialSongMs);
  }

  /**
   * 動態切換播放倍率（支援 0.75x 子彈時間 / 1.0x 正常 / 1.25x 超頻）：
   * - 即時重錨 startCtxTime 確保歌曲時鐘零跳拍
   * - 同步更新 mainSource.playbackRate 與外部 videoElement.playbackRate
   * - 當 rate < 0.95 啟用 1600Hz 低通濾波營造水下慢動作音場，恢復時拉回 22000Hz
   */
  public setPlaybackRate(rate: number): void {
    const nextRate = Math.max(0.5, Math.min(2.0, Number.isFinite(rate) ? rate : 1.0));
    const prevRate = this.playbackRate;

    if (this.ctx && this.playing) {
      const nowSongMs = this.getCurrentTimeMs();
      this.playbackRate = nextRate;
      this.startCtxTime = this.ctx.currentTime - nowSongMs / (1000 * nextRate);

      if (this.mainSource) {
        if (nowSongMs < 0) {
          // 尚在 Lead-in 階段尚未起播，重新排程主音軌起點以精準對齊新倍率
          this.stopSourcesOnly();
          this.schedulePlaybackFrom(nowSongMs);
        } else {
          this.mainSource.playbackRate.setValueAtTime(nextRate, this.ctx.currentTime);
        }
      }
    } else {
      this.playbackRate = nextRate;
    }

    if (this.videoElement && Math.abs(this.videoElement.playbackRate - nextRate) > 0.005) {
      try {
        this.videoElement.playbackRate = nextRate;
      } catch {
        // ignore
      }
    }

    if (prevRate !== nextRate || this.chronoFilter) {
      this.applyChronoFilter(nextRate);
    }
  }

  public getPlaybackRate(): number {
    return this.playbackRate;
  }

  private applyChronoFilter(rate: number): void {
    if (!this.chronoFilter || !this.ctx) return;
    const targetFreq = rate < 0.95 ? 1600 : 22000;
    const now = this.ctx.currentTime;
    this.chronoFilter.frequency.cancelScheduledValues(now);
    this.chronoFilter.frequency.setTargetAtTime(targetFreq, now, 0.04);
  }

  public pause(): void {
    if (!this.playing || this.paused) return;
    this.pausedAtMs = this.getCurrentTimeMs();
    this.paused = true;
    this.playing = false;
    this.stopSourcesOnly();
    if (this.videoElement && !this.videoElement.paused) {
      this.videoElement.pause();
    }
  }

  public resume(): void {
    if (!this.paused) return;
    const ctx = this.ensureContext();
    this.startCtxTime = ctx.currentTime - this.pausedAtMs / (1000 * this.playbackRate);
    this.playing = true;
    this.paused = false;
    this.resetClockObservation(this.pausedAtMs);
    this.schedulePlaybackFrom(this.pausedAtMs);
  }

  public stop(): void {
    this.playing = false;
    this.paused = false;
    this.pausedAtMs = 0;
    this.playbackRate = 1.0;
    this.lastVideoSeekAtMs = 0;
    this.usingFallbackClock = false;
    this.lastObservedCtxTime = -1;
    this.applyChronoFilter(1.0);
    this.stopSourcesOnly();
    if (this.videoElement) {
      this.videoElement.pause();
      try {
        this.videoElement.playbackRate = 1.0;
        this.videoElement.currentTime = 0;
      } catch {
        // ignore
      }
    }
  }

  public getCurrentTimeMs(): number {
    if (!this.playing || !this.ctx) {
      return this.pausedAtMs;
    }

    const ctxTime = this.ctx.currentTime;
    const wallMs =
      typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now();
    const ctxSongMs = (ctxTime - this.startCtxTime) * 1000 * this.playbackRate;

    // iOS Simulator 上 AudioContext.currentTime 可能完全不前進；此時改用牆鐘，避免節奏遊戲卡死。
    if (this.lastObservedCtxTime >= 0 && ctxTime === this.lastObservedCtxTime) {
      if (!this.usingFallbackClock && wallMs - this.lastObservedWallMs > 280) {
        this.usingFallbackClock = true;
        this.fallbackStartWallMs = wallMs;
        this.fallbackStartSongMs = ctxSongMs;
      }
      if (this.usingFallbackClock) {
        return this.fallbackStartSongMs + (wallMs - this.fallbackStartWallMs) * this.playbackRate;
      }
    } else {
      this.usingFallbackClock = false;
      this.lastObservedCtxTime = ctxTime;
      this.lastObservedWallMs = wallMs;
    }

    return ctxSongMs;
  }

  private resetClockObservation(songMs: number): void {
    this.lastObservedCtxTime = this.ctx ? this.ctx.currentTime : -1;
    this.lastObservedWallMs =
      typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now();
    this.usingFallbackClock = false;
    this.fallbackStartWallMs = this.lastObservedWallMs;
    this.fallbackStartSongMs = songMs;
  }

  public getState(): AudioClockState {
    return {
      isPlaying: this.playing,
      isPaused: this.paused,
      currentTimeMs: this.getCurrentTimeMs(),
    };
  }

  /**
   * 在動畫迴圈中呼叫：確保外部 `<video>` 與 AudioContext 主時鐘平滑同步，避免頻繁硬 seek 造成解碼掉幀
   * - drift < 80ms：完全不干預，維持原生硬體解碼滿幀輸出
   * - 80ms <= drift <= 350ms：微調 playbackRate (±4%) 無縫追幀，0 次硬 seek
   * - drift > 350ms 且距上次 seek > 1000ms（且非 seeking 中）：才執行一次硬 seek 對齊
   */
  public syncVideoElement(videoEl: HTMLVideoElement | null): void {
    if (!videoEl) return;
    const nowMs = this.getCurrentTimeMs();
    const perfNow = typeof performance !== 'undefined' ? performance.now() : Date.now();

    if (!this.playing) {
      if (!videoEl.paused) videoEl.pause();
      return;
    }

    if (nowMs < 0) {
      if (!videoEl.paused) videoEl.pause();
      if (
        videoEl.readyState >= 2 &&
        !videoEl.seeking &&
        Math.abs(videoEl.currentTime) > 0.12 &&
        perfNow - this.lastVideoSeekAtMs > 500
      ) {
        try {
          videoEl.currentTime = 0;
          this.lastVideoSeekAtMs = perfNow;
        } catch {
          // ignore
        }
      }
      return;
    }

    const targetSec = nowMs / 1000;
    if (videoEl.duration && targetSec >= videoEl.duration) {
      if (!videoEl.paused) videoEl.pause();
      return;
    }

    if (videoEl.readyState < 2 || videoEl.seeking) {
      return;
    }

    const signedDrift = targetSec - videoEl.currentTime;
    const absDrift = Math.abs(signedDrift);

    if (videoEl.paused) {
      videoEl.playbackRate = this.playbackRate;
      if (absDrift > 0.12 && perfNow - this.lastVideoSeekAtMs > 400) {
        try {
          videoEl.currentTime = targetSec;
          this.lastVideoSeekAtMs = perfNow;
        } catch {
          // ignore
        }
      }
      void videoEl.play().catch(() => {});
      return;
    }

    // 1. 嚴重漂移（> 350ms，例如切頁/卡頓後恢復）：加上 1000ms 冷卻保護才硬 seek
    if (absDrift > 0.35) {
      if (perfNow - this.lastVideoSeekAtMs > 1000) {
        try {
          videoEl.currentTime = targetSec;
          this.lastVideoSeekAtMs = perfNow;
        } catch {
          // ignore
        }
      }
      if (Math.abs(videoEl.playbackRate - this.playbackRate) > 0.005) {
        try {
          videoEl.playbackRate = this.playbackRate;
        } catch {
          // ignore
        }
      }
      return;
    }

    // 2. 輕中度漂移（80ms ~ 350ms）：微調 playbackRate (±4%) 無縫追幀，零硬 seek
    let desiredRate = this.playbackRate;
    if (absDrift >= 0.08) {
      desiredRate = signedDrift > 0 ? this.playbackRate * 1.04 : this.playbackRate * 0.96;
      desiredRate = Math.max(0.5, Math.min(2.0, desiredRate));
    }

    if (Math.abs(videoEl.playbackRate - desiredRate) > 0.005) {
      try {
        videoEl.playbackRate = desiredRate;
      } catch {
        // ignore
      }
    }
  }

  public playKeysound(keysoundId?: string, isScratch = false): void {
    const ctx = this.ctx;
    if (!ctx) return;

    if (this.isBmsMode && keysoundId) {
      const buf = this.keysounds.get(keysoundId);
      if (buf && this.masterGain) {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(this.masterGain);
        src.start(0);
      }
      return;
    }

    if (!this.enableHitsound || !this.hitsoundGain) return;
    const buf = isScratch ? this.scratchBuffer : this.clickBuffer;
    if (!buf) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.hitsoundGain);
    src.start(0);
  }

  public playHarmonicNote(params: HarmonicNotePlayParams): void {
    if (!this.enableHitsound || params.instrument === 'off') return;
    const ctx = this.ensureContext();
    const dest = this.hitsoundGain ?? ctx.destination;
    sharedHarmonicSynth.playNote(ctx, dest, params);
  }

  public playVinylScratchDirectional(dir: 1 | -1 = 1): void {
    if (!this.enableHitsound) return;
    const ctx = this.ensureContext();
    const dest = this.hitsoundGain ?? ctx.destination;
    sharedHarmonicSynth.playVinylScratch(ctx, dest, dir);
  }

  public playCoinDrop(): void {
    const ctx = this.ensureContext();
    const dest = this.masterGain ?? ctx.destination;
    sharedHarmonicSynth.playCoinDropSound(ctx, dest);
  }

  public playCrtPowerOn(): void {
    const ctx = this.ensureContext();
    const dest = this.masterGain ?? ctx.destination;
    sharedHarmonicSynth.playCrtPowerOnSound(ctx, dest);
  }

  public playReceiptPrint(): void {
    const ctx = this.ensureContext();
    const dest = this.masterGain ?? ctx.destination;
    sharedHarmonicSynth.playReceiptPrintSound(ctx, dest);
  }

  /**
   * 「一拍炸場｜DROP HIT」即時重鼓／柔落地／MAX 高八度和弦音效（快取短 AudioBuffer，零 GC 延遲）
   */
  public playDropImpact(
    kind: 'perfect-max' | 'perfect' | 'hit' | 'miss',
    chordMidi?: number[]
  ): void {
    const ctx = this.ctx ?? this.ensureContext();
    const dest = this.masterGain ?? ctx.destination;
    if (!ctx || !dest) return;

    if (kind === 'miss') {
      if (!this.dropSoftThudBuffer) {
        this.dropSoftThudBuffer = this.buildDropSoftThudBuffer(ctx);
      }
      const src = ctx.createBufferSource();
      src.buffer = this.dropSoftThudBuffer;
      src.connect(dest);
      src.start(0);
      return;
    }

    if (!this.dropKickBuffer) {
      this.dropKickBuffer = this.buildDropKickBuffer(ctx);
    }
    const kickSrc = ctx.createBufferSource();
    kickSrc.buffer = this.dropKickBuffer;
    kickSrc.connect(dest);
    kickSrc.start(0);

    if (kind === 'perfect-max') {
      const midiList = chordMidi && chordMidi.length > 0 ? chordMidi : [77, 81, 84, 88];
      const key = midiList.join(',');
      let chordBuf = this.dropChordBuffers.get(key);
      if (!chordBuf) {
        chordBuf = this.buildDropMaxChordBuffer(ctx, midiList);
        this.dropChordBuffers.set(key, chordBuf);
      }
      const chordSrc = ctx.createBufferSource();
      chordSrc.buffer = chordBuf;
      chordSrc.connect(dest);
      chordSrc.start(0);
    }
  }

  private buildDropKickBuffer(ctx: AudioContext): AudioBuffer {
    const sr = ctx.sampleRate;
    const dur = 0.48;
    const len = Math.floor(sr * dur);
    const buf = ctx.createBuffer(2, len, sr);
    const l = buf.getChannelData(0);
    const r = buf.getChannelData(1);

    let ph = 0;
    let seed = 4242;
    const nextNoise = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed / 0xffffffff) * 2 - 1;
    };

    const dt = 1 / sr;
    for (let i = 0; i < len; i++) {
      const t = i * dt;
      // 重磅下潛低頻大鼓 + 瞬態衝擊 + 寬廣空氣炸裂
      const freq = 36 + 150 * Math.exp(-t * 32);
      ph += 2 * Math.PI * freq * dt;
      const body = Math.sin(ph) * Math.exp(-t * 6.5) * 0.92;
      const punch = t < 0.012 ? Math.sin(2 * Math.PI * 1200 * t) * (1 - t / 0.012) * 0.35 : 0;
      const airL = nextNoise() * Math.exp(-t * 18) * 0.24;
      const airR = nextNoise() * Math.exp(-t * 18) * 0.24;
      l[i] = Math.tanh((body + punch + airL) * 1.35) * 0.92;
      r[i] = Math.tanh((body + punch + airR) * 1.35) * 0.92;
    }
    return buf;
  }

  private buildDropSoftThudBuffer(ctx: AudioContext): AudioBuffer {
    const sr = ctx.sampleRate;
    const dur = 0.22;
    const len = Math.floor(sr * dur);
    const buf = ctx.createBuffer(2, len, sr);
    const l = buf.getChannelData(0);
    const r = buf.getChannelData(1);
    let ph = 0;
    const dt = 1 / sr;
    for (let i = 0; i < len; i++) {
      const t = i * dt;
      const freq = 48 + 55 * Math.exp(-t * 28);
      ph += 2 * Math.PI * freq * dt;
      const v = Math.sin(ph) * Math.exp(-t * 15) * 0.36;
      l[i] = v;
      r[i] = v;
    }
    return buf;
  }

  private buildDropMaxChordBuffer(ctx: AudioContext, midiList: number[]): AudioBuffer {
    const sr = ctx.sampleRate;
    const dur = 0.95;
    const len = Math.floor(sr * dur);
    const buf = ctx.createBuffer(2, len, sr);
    const l = buf.getChannelData(0);
    const r = buf.getChannelData(1);
    const freqs = midiList.map((m) => 440 * Math.pow(2, (m - 69) / 12));
    const dt = 1 / sr;

    for (let i = 0; i < len; i++) {
      const t = i * dt;
      const env = (t < 0.012 ? t / 0.012 : 1) * Math.exp(-t * 3.8);
      let sumL = 0;
      let sumR = 0;
      for (let k = 0; k < freqs.length; k++) {
        const f = freqs[k];
        const sL = Math.sin(2 * Math.PI * f * 0.998 * t) + 0.35 * (((t * f * 0.998) % 1) * 2 - 1);
        const sR = Math.sin(2 * Math.PI * f * 1.002 * t) + 0.35 * (((t * f * 1.002) % 1) * 2 - 1);
        sumL += sL;
        sumR += sR;
      }
      const norm = 0.24 / Math.max(1, freqs.length);
      l[i] = Math.tanh(sumL * norm * env) * 0.85;
      r[i] = Math.tanh(sumR * norm * env) * 0.85;
    }
    return buf;
  }

  public playMetronomeTick(accent = false): void {
    const ctx = this.ensureContext();
    if (!this.hitsoundGain) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = accent ? 'triangle' : 'sine';
    osc.frequency.value = accent ? 1320 : 880;
    gain.gain.setValueAtTime(0.32, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.055);
    osc.connect(gain);
    gain.connect(this.hitsoundGain);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.06);
  }

  /**
   * 合成經典街機「鐵閘門重擊關閉 + 唱片煞車斷電」音效
   */
  public playFailShutterSound(): void {
    const ctx = this.ensureContext();
    const now = ctx.currentTime;
    const dest = this.masterGain ?? ctx.destination;

    // 1. 唱片急降斷電煞車音 (Vinyl Power-Down)
    const brakeOsc = ctx.createOscillator();
    const brakeGain = ctx.createGain();
    brakeOsc.type = 'sawtooth';
    brakeOsc.frequency.setValueAtTime(520, now);
    brakeOsc.frequency.exponentialRampToValueAtTime(42, now + 0.65);
    brakeGain.gain.setValueAtTime(0.28, now);
    brakeGain.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
    brakeOsc.connect(brakeGain);
    brakeGain.connect(dest);
    brakeOsc.start(now);
    brakeOsc.stop(now + 0.75);

    // 2. 低頻重金屬鐵閘門重擊 (Heavy Shutter Slam at +0.18s)
    const slamTime = now + 0.16;
    const subOsc = ctx.createOscillator();
    const subGain = ctx.createGain();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(125, slamTime);
    subOsc.frequency.exponentialRampToValueAtTime(28, slamTime + 0.32);
    subGain.gain.setValueAtTime(0.65, slamTime);
    subGain.gain.exponentialRampToValueAtTime(0.001, slamTime + 0.36);
    subOsc.connect(subGain);
    subGain.connect(dest);
    subOsc.start(slamTime);
    subOsc.stop(slamTime + 0.38);

    // 3. 金屬碰撞雜訊衝擊
    const len = Math.floor(ctx.sampleRate * 0.28);
    const noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const t = i / ctx.sampleRate;
      data[i] = (Math.random() * 2 - 1) * Math.exp(-t * 14);
    }
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 680;
    bp.Q.value = 1.4;
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.45, slamTime);
    nGain.gain.exponentialRampToValueAtTime(0.001, slamTime + 0.28);
    noiseSrc.connect(bp);
    bp.connect(nGain);
    nGain.connect(dest);
    noiseSrc.start(slamTime);
  }

  private schedulePlaybackFrom(songMs: number): void {
    const ctx = this.ctx;
    if (!ctx) return;

    if (this.isBmsMode) {
      // 找到第一個 >= songMs 的 BGM 事件索引
      this.bgmCursor = 0;
      while (
        this.bgmCursor < this.bgmEvents.length &&
        this.bgmEvents[this.bgmCursor].timeMs < songMs - 20
      ) {
        this.bgmCursor++;
      }
      this.startBmsScheduler();
      return;
    }

    if (this.mainBuffer && this.masterGain) {
      const src = ctx.createBufferSource();
      src.buffer = this.mainBuffer;
      src.playbackRate.value = this.playbackRate;
      src.connect(this.masterGain);

      if (songMs < 0) {
        const delaySec = Math.abs(songMs) / (1000 * this.playbackRate);
        src.start(ctx.currentTime + delaySec, 0);
      } else {
        const offsetSec = songMs / 1000;
        if (offsetSec < this.mainBuffer.duration) {
          src.start(ctx.currentTime, offsetSec);
        }
      }
      this.mainSource = src;
    }
  }

  private startBmsScheduler(): void {
    if (this.bgmTimer !== null) {
      window.clearInterval(this.bgmTimer);
    }
    const lookaheadMs = 140;
    this.bgmTimer = window.setInterval(() => {
      if (!this.playing || !this.ctx || !this.masterGain) return;
      const nowMs = this.getCurrentTimeMs();
      while (
        this.bgmCursor < this.bgmEvents.length &&
        this.bgmEvents[this.bgmCursor].timeMs <= nowMs + lookaheadMs
      ) {
        const ev = this.bgmEvents[this.bgmCursor];
        this.bgmCursor++;
        const buf = this.keysounds.get(ev.keysoundId);
        if (!buf) continue;
        const deltaSec = (ev.timeMs - nowMs) / (1000 * this.playbackRate);
        const startAt = Math.max(this.ctx.currentTime, this.ctx.currentTime + deltaSec);
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = this.playbackRate;
        src.connect(this.masterGain);
        src.start(startAt);
      }
    }, 25);
  }

  private stopSourcesOnly(): void {
    if (this.mainSource) {
      try {
        this.mainSource.stop();
        this.mainSource.disconnect();
      } catch {
        // ignore
      }
      this.mainSource = null;
    }
    if (this.bgmTimer !== null) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  private buildBuiltinHitsounds(): void {
    if (!this.ctx) return;
    const sr = this.ctx.sampleRate;

    // 1. 清脆電子按鍵打擊音 (Click)
    const clickLen = Math.floor(sr * 0.045);
    const clickBuf = this.ctx.createBuffer(1, clickLen, sr);
    const clickData = clickBuf.getChannelData(0);
    for (let i = 0; i < clickLen; i++) {
      const t = i / sr;
      const env = Math.exp(-t * 95);
      const tone = Math.sin(2 * Math.PI * (1450 - t * 9000) * t);
      const noise = (Math.random() * 2 - 1) * 0.25;
      clickData[i] = (tone * 0.75 + noise) * env * 0.55;
    }
    this.clickBuffer = clickBuf;

    // 2. BM98 風格轉盤刮碟聲 (Scratch)
    const scrLen = Math.floor(sr * 0.095);
    const scrBuf = this.ctx.createBuffer(1, scrLen, sr);
    const scrData = scrBuf.getChannelData(0);
    for (let i = 0; i < scrLen; i++) {
      const t = i / sr;
      const env = Math.sin(Math.PI * Math.min(1, t / 0.095)) * Math.exp(-t * 14);
      const freq = 320 + 2100 * Math.sin(t * 68);
      const saw = ((t * freq) % 1) * 2 - 1;
      const hiss = (Math.random() * 2 - 1) * 0.35;
      scrData[i] = (saw * 0.55 + hiss) * env * 0.5;
    }
    this.scratchBuffer = scrBuf;
  }

  /**
   * 輕量 FEVER 升階上行和弦合成音效（隨 x2..x5 提升音高，零外部音檔）
   */
  public playFeverLevelUp(level: number): void {
    if (!this.ctx || (this.ctx.state as string) !== 'running') return;
    const now = this.ctx.currentTime;
    const rootFreqs = [440, 523.25, 659.25, 783.99, 1046.5];
    const root = rootFreqs[Math.max(0, Math.min(4, Math.round(level) - 1))];
    const chord = [root, root * 1.25, root * 1.5];
    chord.forEach((freq, idx) => {
      try {
        const osc = this.ctx!.createOscillator();
        const gain = this.ctx!.createGain();
        osc.type = level >= 5 ? 'triangle' : 'sine';
        const start = now + idx * 0.032;
        osc.frequency.setValueAtTime(freq, start);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.04, start + 0.14);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.085 * this.masterVolume, start + 0.014);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.24);
        osc.connect(gain);
        gain.connect(this.ctx!.destination);
        osc.start(start);
        osc.stop(start + 0.26);
      } catch {
        // ignore audio errors during teardown
      }
    });
  }

  /**
   * 輕量 FEVER 中斷下行提示音（短促不蓋過音樂）
   */
  public playFeverBreak(): void {
    if (!this.ctx || (this.ctx.state as string) !== 'running') return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(260, now);
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.14);
      gain.gain.setValueAtTime(0.045 * this.masterVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.16);
    } catch {
      // ignore audio errors
    }
  }

  /**
   * 2027 Skill Burst (MV 覺醒爆發) 啟動和弦掃頻音效（零外部音檔）
   */
  public playFeverBurstActivate(): void {
    if (!this.ctx || (this.ctx.state as string) !== 'running') return;
    const now = this.ctx.currentTime;
    const chord = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    chord.forEach((freq, idx) => {
      try {
        const osc = this.ctx!.createOscillator();
        const gain = this.ctx!.createGain();
        osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
        const start = now + idx * 0.028;
        osc.frequency.setValueAtTime(freq * 0.92, start);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.02, start + 0.35);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.075 * this.masterVolume, start + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.55);
        osc.connect(gain);
        gain.connect(this.ctx!.destination);
        osc.start(start);
        osc.stop(start + 0.58);
      } catch {
        // ignore audio errors
      }
    });
  }

  /**
   * 2027 Skill Burst 期間的強化閃亮泛音打擊音
   */
  public playBurstHit(): void {
    if (!this.enableHitsound || !this.ctx || (this.ctx.state as string) !== 'running') return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1760, now);
      osc.frequency.exponentialRampToValueAtTime(2637, now + 0.08);
      gain.gain.setValueAtTime(0.032 * this.masterVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.09);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.1);
    } catch {
      // ignore audio errors
    }
  }

  /**
   * 過場算分畫面啟動音效（STAGE CLEAR / FULL COMBO 清亮上行掃音，或 TRACK FAILED 沉穩收束）
   */
  public playTallyBanner(cleared: boolean, fullCombo: boolean): void {
    if (!this.ctx || (this.ctx.state as string) !== 'running') return;
    const now = this.ctx.currentTime;
    const notes = !cleared
      ? [330, 261.63, 220]
      : fullCombo
      ? [523.25, 659.25, 783.99, 1046.5]
      : [440, 554.37, 659.25];
    notes.forEach((freq, idx) => {
      try {
        const osc = this.ctx!.createOscillator();
        const gain = this.ctx!.createGain();
        osc.type = cleared ? 'triangle' : 'sawtooth';
        const start = now + idx * 0.045;
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime((cleared ? 0.068 : 0.042) * this.masterVolume, start + 0.016);
        gain.gain.exponentialRampToValueAtTime(0.0008, start + 0.28);
        osc.connect(gain);
        gain.connect(this.ctx!.destination);
        osc.start(start);
        osc.stop(start + 0.3);
      } catch {
        // ignore audio errors
      }
    });
  }

  /**
   * 算分滾動高速計分器滴答聲（依進度微幅升調，短促清脆）
   */
  public playTallyTick(progress01: number): void {
    if (!this.ctx || (this.ctx.state as string) !== 'running') return;
    try {
      const now = this.ctx.currentTime;
      const p = Math.max(0, Math.min(1, Number.isFinite(progress01) ? progress01 : 0));
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const freq = 760 + p * 520;
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.12, now + 0.025);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.036 * this.masterVolume, now + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.036);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.04);
    } catch {
      // ignore audio errors
    }
  }

  /**
   * 評級蓋章瞬間音效：重低音衝擊＋對應評級和弦，NEW RECORD 額外疊加高音泛音
   */
  public playRankStamp(rank: string, isNewRecord = false): void {
    if (!this.ctx || (this.ctx.state as string) !== 'running') return;
    const now = this.ctx.currentTime;
    try {
      // Sub impact punch
      const sub = this.ctx.createOscillator();
      const subGain = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(160, now);
      sub.frequency.exponentialRampToValueAtTime(48, now + 0.19);
      subGain.gain.setValueAtTime(0.14 * this.masterVolume, now);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      sub.connect(subGain);
      subGain.connect(this.ctx.destination);
      sub.start(now);
      sub.stop(now + 0.24);

      const highRank = rank === 'AAA' || rank === 'AA' || rank === 'A';
      const chord =
        rank === 'AAA'
          ? [523.25, 659.25, 783.99, 1046.5, 1318.5]
          : highRank
          ? [440, 554.37, 659.25, 880]
          : [330, 392, 493.88];

      chord.forEach((freq, idx) => {
        const osc = this.ctx!.createOscillator();
        const g = this.ctx!.createGain();
        osc.type = idx === chord.length - 1 ? 'sine' : 'triangle';
        const start = now + idx * 0.022;
        osc.frequency.setValueAtTime(freq, start);
        g.gain.setValueAtTime(0.001, start);
        g.gain.linearRampToValueAtTime(0.065 * this.masterVolume, start + 0.018);
        g.gain.exponentialRampToValueAtTime(0.0008, start + 0.58);
        osc.connect(g);
        g.connect(this.ctx!.destination);
        osc.start(start);
        osc.stop(start + 0.62);
      });

      if (isNewRecord) {
        const sparkle = [1567.98, 2093.0];
        sparkle.forEach((freq, idx) => {
          const osc = this.ctx!.createOscillator();
          const g = this.ctx!.createGain();
          osc.type = 'sine';
          const start = now + 0.14 + idx * 0.065;
          osc.frequency.setValueAtTime(freq, start);
          g.gain.setValueAtTime(0.001, start);
          g.gain.linearRampToValueAtTime(0.055 * this.masterVolume, start + 0.012);
          g.gain.exponentialRampToValueAtTime(0.0008, start + 0.34);
          osc.connect(g);
          g.connect(this.ctx!.destination);
          osc.start(start);
          osc.stop(start + 0.36);
        });
      }
    } catch {
      // ignore audio errors
    }
  }

  /**
   * 網站開場按下 START 時的街機啟動和弦音效（解鎖 Web Audio 後立即播放，零外部素材）
   */
  public playTitleStartChime(): void {
    if (!this.ctx || (this.ctx.state as string) !== 'running') return;
    const now = this.ctx.currentTime;
    try {
      // Crisp arcade coin/start sub punch
      const sub = this.ctx.createOscillator();
      const subG = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(190, now);
      sub.frequency.exponentialRampToValueAtTime(64, now + 0.16);
      subG.gain.setValueAtTime(0.11 * this.masterVolume, now);
      subG.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      sub.connect(subG);
      subG.connect(this.ctx.destination);
      sub.start(now);
      sub.stop(now + 0.2);

      // Sparkling ascending cyber major-9th arpeggio
      const arp = [523.25, 659.25, 783.99, 1046.5, 1174.66];
      arp.forEach((freq, idx) => {
        const osc = this.ctx!.createOscillator();
        const g = this.ctx!.createGain();
        osc.type = idx >= 3 ? 'sine' : 'triangle';
        const start = now + idx * 0.036;
        osc.frequency.setValueAtTime(freq, start);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.015, start + 0.22);
        g.gain.setValueAtTime(0.001, start);
        g.gain.linearRampToValueAtTime(0.072 * this.masterVolume, start + 0.014);
        g.gain.exponentialRampToValueAtTime(0.0008, start + 0.42);
        osc.connect(g);
        g.connect(this.ctx!.destination);
        osc.start(start);
        osc.stop(start + 0.45);
      });
    } catch {
      // ignore audio errors
    }
  }

  public dispose(): void {
    this.stop();
    if (this.stateChangeBoundCtx) {
      this.stateChangeBoundCtx.removeEventListener('statechange', this.handleAudioContextStateChange);
      this.stateChangeBoundCtx = null;
    }
    if (this.keepAliveOsc) {
      try {
        this.keepAliveOsc.stop();
      } catch {
        // ignore
      }
      this.keepAliveOsc = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}

export const sharedAudioEngine = new AudioEngine();
