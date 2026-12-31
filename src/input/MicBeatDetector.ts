/**
 * Browser-side physical rhythm toys:
 * 1) Microphone clap/tap onset detector (for auto audio offset calibration & Clap Mode)
 * 2) Lightweight WebCam hand-wave motion detector (opt-in only, 32x24 offscreen frame diff)
 */

export interface MicBeatOptions {
  threshold?: number; // RMS energy threshold (0.04..0.5)
  cooldownMs?: number; // Min ms between consecutive detected claps
  onBeat: (energy: number, timestampMs: number) => void;
  onLevel?: (rms: number) => void;
  onError?: (message: string) => void;
}

export class MicBeatDetector {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private data: Float32Array<ArrayBuffer> | null = null;
  private rafId = 0;
  private lastBeatMs = -9999;
  private running = false;
  private opts: MicBeatOptions;

  constructor(opts: MicBeatOptions) {
    this.opts = opts;
  }

  public async start(): Promise<boolean> {
    if (this.running) return true;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.opts.onError?.('此瀏覽器不支援麥克風存取');
      return false;
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      const src = this.ctx.createMediaStreamSource(this.stream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      src.connect(this.analyser);
      this.data = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4));
      this.running = true;
      this.loop();
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '無法開啟麥克風權限';
      this.opts.onError?.(msg);
      this.stop();
      return false;
    }
  }

  private loop = (): void => {
    if (!this.running || !this.analyser || !this.data) return;
    this.analyser.getFloatTimeDomainData(this.data);
    let sum = 0;
    for (let i = 0; i < this.data.length; i++) {
      const s = this.data[i];
      sum += s * s;
    }
    const rms = Math.sqrt(sum / this.data.length);
    this.opts.onLevel?.(rms);

    const threshold = this.opts.threshold ?? 0.14;
    const cooldown = this.opts.cooldownMs ?? 190;
    const now = performance.now();
    if (rms >= threshold && now - this.lastBeatMs >= cooldown) {
      this.lastBeatMs = now;
      this.opts.onBeat(rms, now);
    }
    this.rafId = requestAnimationFrame(this.loop);
  };

  public stop(): void {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.analyser = null;
    this.data = null;
  }
}

export interface CameraWaveOptions {
  threshold?: number; // 0..1 average pixel diff ratio
  cooldownMs?: number;
  onWave: (intensity: number, timestampMs: number) => void;
  onMotion?: (level: number) => void;
  onError?: (message: string) => void;
}

export class CameraWaveDetector {
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private prevFrame: Uint8ClampedArray | null = null;
  private rafId = 0;
  private lastWaveMs = -9999;
  private running = false;
  private opts: CameraWaveOptions;

  constructor(opts: CameraWaveOptions) {
    this.opts = opts;
  }

  public async start(): Promise<boolean> {
    if (this.running) return true;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.opts.onError?.('此瀏覽器不支援相機存取');
      return false;
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 160, height: 120, facingMode: 'user' },
      });
      this.video = document.createElement('video');
      this.video.srcObject = this.stream;
      this.video.muted = true;
      this.video.playsInline = true;
      await this.video.play();

      this.canvas = document.createElement('canvas');
      this.canvas.width = 32;
      this.canvas.height = 24;
      this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
      this.prevFrame = null;
      this.running = true;
      this.loop();
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '無法開啟相機權限';
      this.opts.onError?.(msg);
      this.stop();
      return false;
    }
  }

  private loop = (): void => {
    if (!this.running || !this.video || !this.ctx || !this.canvas) return;
    const w = this.canvas.width;
    const h = this.canvas.height;
    this.ctx.drawImage(this.video, 0, 0, w, h);
    const frame = this.ctx.getImageData(0, 0, w, h).data;
    if (this.prevFrame) {
      let diffSum = 0;
      const pixels = w * h;
      for (let i = 0; i < frame.length; i += 4) {
        const lumA = (frame[i] + frame[i + 1] + frame[i + 2]) / 3;
        const lumB = (this.prevFrame[i] + this.prevFrame[i + 1] + this.prevFrame[i + 2]) / 3;
        diffSum += Math.abs(lumA - lumB);
      }
      const level = diffSum / (pixels * 255);
      this.opts.onMotion?.(Math.min(1, level * 5));
      const threshold = this.opts.threshold ?? 0.08;
      const cooldown = this.opts.cooldownMs ?? 280;
      const now = performance.now();
      if (level >= threshold && now - this.lastWaveMs >= cooldown) {
        this.lastWaveMs = now;
        this.opts.onWave(level, now);
      }
    }
    this.prevFrame = new Uint8ClampedArray(frame);
    this.rafId = requestAnimationFrame(this.loop);
  };

  public stop(): void {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.video) {
      this.video.srcObject = null;
      this.video = null;
    }
    this.canvas = null;
    this.ctx = null;
    this.prevFrame = null;
  }
}

export function estimateMedianOffsetMs(deltas: readonly number[]): number {
  if (deltas.length === 0) return 0;
  const sorted = [...deltas].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const raw = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return Math.max(-200, Math.min(200, Math.round(raw)));
}
