import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface PulseYouTubeState {
  currentTime: number;
  duration: number;
  state: number;
  videoId: string;
  muted: boolean;
  event?: string;
  error?: number;
}

export interface PulseYouTubePlugin {
  mount(options: {
    videoId: string;
    startSec?: number;
    volume?: number;
    x: number;
    y: number;
    w: number;
    h: number;
  }): Promise<void>;
  setFrame(options: { x: number; y: number; w: number; h: number }): Promise<void>;
  setInteractive(options: { enabled: boolean }): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  seekTo(options: { seconds: number }): Promise<void>;
  setVolume(options: { volume: number }): Promise<void>;
  mute(): Promise<void>;
  unMute(): Promise<void>;
  setPlaybackRate(options: { rate: number }): Promise<void>;
  getState(): Promise<PulseYouTubeState>;
  destroy(): Promise<void>;
  addListener(
    eventName: 'state',
    listenerFunc: (state: PulseYouTubeState) => void
  ): Promise<PluginListenerHandle>;
}

export const PulseYouTube = registerPlugin<PulseYouTubePlugin>('PulseYouTube');

export function shouldUseNativeYouTubePlayer(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios';
}

export class NativeYouTubePlayer {
  private currentTime = 0;
  private duration = 0;
  private state = -1;
  private videoId = '';
  private muted = false;
  private volume = 85;
  private destroyed = false;
  private listener: PluginListenerHandle | null = null;
  private pollTimer: number | null = null;
  private onStateChange?: (e: { data: number }) => void;
  private onError?: (e: { data: number }) => void;
  private onReady?: () => void;
  private readySent = false;

  public async mount(
    container: HTMLElement,
    videoId: string,
    startSec: number,
    volume01: number,
    handlers: {
      onReady?: () => void;
      onStateChange?: (e: { data: number }) => void;
      onError?: (e: { data: number }) => void;
    }
  ): Promise<void> {
    this.onReady = handlers.onReady;
    this.onStateChange = handlers.onStateChange;
    this.onError = handlers.onError;
    this.volume = Math.round(Math.max(0, Math.min(1, volume01)) * 100);
    await new Promise<void>((resolve) => {
      window.requestAnimationFrame(() => resolve());
    });
    const rect = container.getBoundingClientRect();
    this.listener = await PulseYouTube.addListener('state', (next) => {
      this.applyState(next);
    });
    await PulseYouTube.mount({
      videoId,
      startSec,
      volume: this.volume,
      x: rect.left,
      y: rect.top,
      w: Math.max(1, rect.width),
      h: Math.max(1, rect.height),
    });
    this.syncFrame(container, true);
    this.pollTimer = window.setInterval(() => {
      void PulseYouTube.getState()
        .then((next) => this.applyState(next))
        .catch(() => {});
    }, 150);
  }

  public syncFrame(container: HTMLElement | null, interactive: boolean): void {
    if (!container || this.destroyed) return;
    const rect = container.getBoundingClientRect();
    void PulseYouTube.setFrame({
      x: rect.left,
      y: rect.top,
      w: Math.max(1, rect.width),
      h: Math.max(1, rect.height),
    });
    void PulseYouTube.setInteractive({ enabled: interactive });
  }

  private applyState(next: PulseYouTubeState): void {
    if (this.destroyed) return;
    this.currentTime = next.currentTime || 0;
    this.duration = next.duration || 0;
    this.videoId = next.videoId || this.videoId;
    this.muted = Boolean(next.muted);
    if (next.event === 'error' || (next.error && next.error > 0)) {
      this.onError?.({ data: next.error || 150 });
      return;
    }
    if (!this.readySent && (next.event === 'ready' || next.state >= 0)) {
      this.readySent = true;
      this.onReady?.();
    }
    if (next.state !== this.state) {
      this.state = next.state;
      this.onStateChange?.({ data: next.state });
    } else {
      this.state = next.state;
    }
  }

  public playVideo(): void {
    void PulseYouTube.play();
  }

  public pauseVideo(): void {
    void PulseYouTube.pause();
  }

  public stopVideo(): void {
    void PulseYouTube.pause();
  }

  public seekTo(seconds: number, _allowSeekAhead?: boolean): void {
    this.currentTime = seconds;
    void PulseYouTube.seekTo({ seconds });
  }

  public getCurrentTime(): number {
    return this.currentTime;
  }

  public getDuration(): number {
    return this.duration;
  }

  public getPlayerState(): number {
    return this.state;
  }

  public getVideoData(): { video_id?: string } {
    return { video_id: this.videoId };
  }

  public setPlaybackRate(rate: number): void {
    void PulseYouTube.setPlaybackRate({ rate });
  }

  public setVolume(volume: number): void {
    this.volume = volume;
    void PulseYouTube.setVolume({ volume });
  }

  public mute(): void {
    this.muted = true;
    void PulseYouTube.mute();
  }

  public unMute(): void {
    this.muted = false;
    void PulseYouTube.unMute();
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    void this.listener?.remove();
    this.listener = null;
    void PulseYouTube.destroy();
  }
}
