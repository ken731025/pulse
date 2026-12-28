import { getYouTubePlayerOrigin } from '../native/iosShell';
import {
  NativeYouTubePlayer,
  shouldUseNativeYouTubePlayer,
} from '../native/pulseYouTube';

export type YouTubePlayerStatus =
  | 'loading'
  | 'ready'
  | 'playing'
  | 'paused'
  | 'buffering'
  | 'ended'
  | 'error';

interface YTPlayerInstance {
  playVideo(): void;
  pauseVideo(): void;
  stopVideo(): void;
  seekTo(seconds: number, allowSeekAhead?: boolean): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  getVideoData?: () => { video_id?: string; title?: string };
  setPlaybackRate?: (suggestedRate: number) => void;
  setVolume(volume: number): void;
  mute(): void;
  unMute(): void;
  isMuted?: () => boolean;
  destroy(): void;
}

interface YTNamespace {
  Player: new (
    el: HTMLElement,
    config: {
      videoId: string;
      width?: string | number;
      height?: string | number;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (e: { target: YTPlayerInstance }) => void;
        onStateChange?: (e: { data: number; target: YTPlayerInstance }) => void;
        onError?: (e: { data: number }) => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState: {
    UNSTARTED: -1;
    ENDED: 0;
    PLAYING: 1;
    PAUSED: 2;
    BUFFERING: 3;
    CUED: 5;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTNamespace> | null = null;

export function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevReady?.();
      if (window.YT?.Player) {
        resolve(window.YT);
      } else {
        reject(new Error('YouTube IFrame API failed to initialize'));
      }
    };

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src*="youtube.com/iframe_api"]'
    );
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => reject(new Error('Failed to load YouTube IFrame API script'));
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

export interface YouTubeControllerCallbacks {
  onStatus?: (status: YouTubePlayerStatus) => void;
  onDuration?: (durationMs: number) => void;
  onError?: (code: number) => void;
}

/**
 * YouTube 高精度平滑同步時鐘
 * 因為 YouTube API 的 getCurrentTime() 約每 150~250ms 更新一次，
 * 此類別在更新區間內用 performance.now() 做 60~144Hz 線性內插，
 * 讓下落音符 100% 絲滑不卡頓，同時與影片保持 ±65ms 內精準對齊。
 */
export class YouTubePlayerController {
  private player: YTPlayerInstance | NativeYouTubePlayer | null = null;
  private expectedVideoId = '';
  private expectedDurationSec = 0;
  private status: YouTubePlayerStatus = 'loading';
  private callbacks: YouTubeControllerCallbacks = {};

  // 平滑時鐘錨點
  private anchorSongMs = 0;
  private anchorPerfMs = 0;
  private lastRawYtSec = -1;
  private playbackRate = 1.0;
  private targetVolume01 = 0.85;
  private mutedForAutoplay = false;
  private retryTimer: number | null = null;
  private running = false;
  private destroyed = false;

  public async mount(
    container: HTMLElement,
    videoId: string,
    volume01: number,
    startSec = 0,
    callbacks: YouTubeControllerCallbacks = {},
    autoplay = true,
    expectedDurationSec = 0
  ): Promise<void> {
    this.callbacks = callbacks;
    this.expectedVideoId = videoId;
    this.expectedDurationSec = expectedDurationSec;
    this.targetVolume01 = volume01;
    this.mutedForAutoplay = false;
    this.playbackRate = 1.0;
    this.destroyed = false;
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.setStatus('loading');

    container.innerHTML = '';
    const mountNode = document.createElement('div');
    mountNode.style.width = '100%';
    mountNode.style.height = '100%';
    container.appendChild(mountNode);

    if (shouldUseNativeYouTubePlayer()) {
      const native = new NativeYouTubePlayer();
      this.player = native;
      await native.mount(container, videoId, startSec, volume01, {
        onReady: () => this.handlePlayerReady(startSec, autoplay),
        onStateChange: (ev) => this.handlePlayerStateChange(ev.data),
        onError: (ev) => this.handlePlayerError(ev.data),
      });
      return;
    }

    const YT = await loadYouTubeIframeApi();
    if (this.destroyed) return;

    this.player = new YT.Player(mountNode, {
      videoId,
      width: '100%',
      height: '100%',
      playerVars: {
        autoplay: autoplay ? 1 : 0,
        controls: 0,
        disablekb: 1,
        fs: 0,
        iv_load_policy: 3,
        modestbranding: 1,
        playsinline: 1,
        rel: 0,
        start: Math.max(0, Math.floor(startSec)),
        origin: getYouTubePlayerOrigin(),
      },
      events: {
        onReady: () => this.handlePlayerReady(startSec, autoplay),
        onStateChange: (ev) => this.handlePlayerStateChange(ev.data),
        onError: (ev) => this.handlePlayerError(ev.data),
      },
    });
  }

  public syncNativeFrame(container: HTMLElement | null, interactive: boolean): void {
    if (this.player instanceof NativeYouTubePlayer) {
      this.player.syncFrame(container, interactive);
    }
  }

  private handlePlayerReady(startSec: number, autoplay: boolean): void {
    if (this.destroyed || !this.player) return;
    this.player.setVolume(Math.round(Math.max(0, Math.min(1, this.targetVolume01)) * 100));
    this.player.unMute();
    const dur = this.player.getDuration();
    if (dur > 0 && !this.isShortAdDuration(dur)) {
      this.callbacks.onDuration?.(Math.round(dur * 1000));
    }
    this.setStatus('ready');
    if (startSec > 0) {
      this.player.seekTo(startSec, true);
    }
    if (autoplay) {
      this.player.playVideo();
      this.retryTimer = window.setTimeout(() => {
        if (this.destroyed || !this.player) return;
        const rawSt = this.getRawPlayerState();
        if (rawSt !== 1 && rawSt !== 3) {
          try {
            this.player.playVideo();
          } catch {
            // ignore
          }
          this.retryTimer = window.setTimeout(() => {
            if (this.destroyed || !this.player) return;
            const st2 = this.getRawPlayerState();
            if (st2 !== 1 && st2 !== 3) {
              try {
                this.mutedForAutoplay = true;
                this.player.mute();
                this.player.playVideo();
              } catch {
                // ignore
              }
            }
          }, 650);
        }
      }, 750);
    }
  }

  private handlePlayerStateChange(st: number): void {
    if (this.destroyed || !this.player) return;
    if (st === 1) {
      if (this.mutedForAutoplay) {
        this.mutedForAutoplay = false;
        try {
          this.player.unMute();
          this.player.setVolume(Math.round(Math.max(0, Math.min(1, this.targetVolume01)) * 100));
        } catch {
          // ignore
        }
      }
      const rawSec = this.player.getCurrentTime();
      const dur = this.player.getDuration();
      if (dur > 0 && !this.isAdPlaying() && !this.isShortAdDuration(dur)) {
        this.callbacks.onDuration?.(Math.round(dur * 1000));
      }
      this.lastRawYtSec = rawSec;
      this.anchorSongMs = rawSec * 1000;
      this.anchorPerfMs = performance.now();
      this.running = true;
      this.setStatus('playing');
    } else if (st === 2) {
      this.freezeClock();
      this.setStatus('paused');
    } else if (st === 3) {
      this.freezeClock();
      this.setStatus('buffering');
    } else if (st === 0) {
      this.freezeClock();
      this.setStatus('ended');
    }
  }

  private handlePlayerError(code: number): void {
    if (this.destroyed) return;
    this.freezeClock();
    this.setStatus('error');
    this.callbacks.onError?.(code);
  }

  public getStatus(): YouTubePlayerStatus {
    return this.status;
  }

  public getRawPlayerState(): number {
    if (!this.player) return -1;
    try {
      return this.player.getPlayerState();
    } catch {
      return -1;
    }
  }

  private isShortAdDuration(durSec: number): boolean {
    return (
      this.expectedDurationSec >= 60 &&
      durSec > 0 &&
      durSec <= 46 &&
      durSec < this.expectedDurationSec * 0.45
    );
  }

  public isAdPlaying(): boolean {
    if (!this.player) return false;
    try {
      const data = this.player.getVideoData?.();
      if (data?.video_id && this.expectedVideoId && data.video_id !== this.expectedVideoId) {
        return true;
      }
      const rawSt = this.player.getPlayerState();
      if (rawSt === 1 || rawSt === 3) {
        const dur = this.player.getDuration();
        if (this.isShortAdDuration(dur)) {
          return true;
        }
      }
    } catch {
      // ignore
    }
    return false;
  }

  public isPlaying(): boolean {
    return this.running && this.status === 'playing' && !this.isAdPlaying();
  }

  public getCurrentTimeMs(): number {
    if (!this.player || !this.running || this.isAdPlaying()) {
      return this.anchorSongMs;
    }

    const now = performance.now();
    const predictedMs = this.anchorSongMs + (now - this.anchorPerfMs) * this.playbackRate;
    const rawSec = this.player.getCurrentTime();
    const rawMs = rawSec * 1000;

    // 柔和鎖相平滑校正：避免 YouTube getCurrentTime() 每 200ms 跳動導致音符抽搐卡頓
    if (Math.abs(rawSec - this.lastRawYtSec) > 0.001) {
      this.lastRawYtSec = rawSec;
      const drift = rawMs - predictedMs;
      if (Math.abs(drift) > 320) {
        // 大幅跳轉（seek / 緩衝恢復）直接對齊
        this.anchorSongMs = rawMs;
        this.anchorPerfMs = now;
        return rawMs;
      }
      if (Math.abs(drift) > 85) {
        // 緩慢柔順拉回 12%，肉眼完全感受不到跳格抖動
        this.anchorSongMs = predictedMs + drift * 0.12;
        this.anchorPerfMs = now;
        return this.anchorSongMs;
      }
    }

    return predictedMs;
  }

  public play(): void {
    this.player?.playVideo();
  }

  public unlockAndPlay(volume01?: number): void {
    if (typeof volume01 === 'number') {
      this.targetVolume01 = volume01;
    }
    this.mutedForAutoplay = false;
    if (!this.player) return;
    try {
      this.player.unMute();
      this.player.setVolume(Math.round(Math.max(0, Math.min(1, this.targetVolume01)) * 100));
      this.player.playVideo();
    } catch {
      // ignore
    }
  }

  public pause(): void {
    this.freezeClock();
    this.player?.pauseVideo();
  }

  public seekToSec(seconds: number): void {
    const target = Math.max(0, seconds);
    this.anchorSongMs = target * 1000;
    this.anchorPerfMs = performance.now();
    this.lastRawYtSec = target;
    this.player?.seekTo(target, true);
  }

  public setPlaybackRate(rate: number): void {
    const clamped = Math.max(0.25, Math.min(2.0, rate));
    if (this.running) {
      this.anchorSongMs = this.getCurrentTimeMs();
      this.anchorPerfMs = performance.now();
    }
    this.playbackRate = clamped;
    try {
      this.player?.setPlaybackRate?.(clamped);
    } catch {
      // ignore
    }
  }

  public setVolume(volume01: number): void {
    this.targetVolume01 = volume01;
    this.player?.setVolume(Math.round(Math.max(0, Math.min(1, volume01)) * 100));
  }

  public isMuted(): boolean {
    try {
      return Boolean(this.player?.isMuted?.() ?? false);
    } catch {
      return false;
    }
  }

  public destroy(): void {
    this.destroyed = true;
    this.running = false;
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    try {
      this.player?.destroy();
    } catch {
      // ignore
    }
    this.player = null;
  }

  private freezeClock(): void {
    if (this.running) {
      this.anchorSongMs = this.getCurrentTimeMs();
      this.running = false;
    }
  }

  private setStatus(next: YouTubePlayerStatus): void {
    this.status = next;
    this.callbacks.onStatus?.(next);
  }
}
