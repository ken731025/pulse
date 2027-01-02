import { describe, expect, it, vi } from 'vitest';
import { AudioEngine } from '../AudioEngine';
import { sharedHarmonicSynth } from '../HarmonicKeysoundSynth';

function createMockVideo(initialTimeSec: number, overrides: Partial<HTMLVideoElement> = {}) {
  let currentTime = initialTimeSec;
  const setCurrentTime = vi.fn((val: number) => {
    currentTime = val;
  });
  const video = {
    get currentTime() {
      return currentTime;
    },
    set currentTime(val: number) {
      setCurrentTime(val);
    },
    duration: 95.5,
    paused: false,
    seeking: false,
    readyState: 4,
    playbackRate: 1.0,
    play: vi.fn().mockResolvedValue(undefined),
    pause: vi.fn(),
    ...overrides,
  } as unknown as HTMLVideoElement;
  return { video, setCurrentTime };
}

function makePlayingEngine(songTimeMs: number, playbackRate = 1.0): AudioEngine {
  const engine = new AudioEngine();
  const internal = engine as unknown as {
    playing: boolean;
    playbackRate: number;
    getCurrentTimeMs: () => number;
  };
  internal.playing = true;
  internal.playbackRate = playbackRate;
  internal.getCurrentTimeMs = () => songTimeMs;
  return engine;
}

describe('AudioEngine.syncVideoElement', () => {
  it('does not hard-seek or alter playbackRate on small drift (< 80ms)', () => {
    const engine = makePlayingEngine(10_050); // 10.050s (50ms ahead)
    const { video, setCurrentTime } = createMockVideo(10.0);

    engine.syncVideoElement(video);

    expect(setCurrentTime).not.toHaveBeenCalled();
    expect(video.playbackRate).toBe(1.0);
  });

  it('uses gentle playbackRate nudge instead of hard-seek for moderate drift (80ms–350ms)', () => {
    const engineAhead = makePlayingEngine(10_180); // 180ms ahead
    const vAhead = createMockVideo(10.0);
    engineAhead.syncVideoElement(vAhead.video);
    expect(vAhead.setCurrentTime).not.toHaveBeenCalled();
    expect(vAhead.video.playbackRate).toBeCloseTo(1.04, 3);

    const engineBehind = makePlayingEngine(10_000); // 180ms behind
    const vBehind = createMockVideo(10.18);
    engineBehind.syncVideoElement(vBehind.video);
    expect(vBehind.setCurrentTime).not.toHaveBeenCalled();
    expect(vBehind.video.playbackRate).toBeCloseTo(0.96, 3);
  });

  it('skips sync while video is already seeking', () => {
    const engine = makePlayingEngine(15_000);
    const { video, setCurrentTime } = createMockVideo(10.0, { seeking: true });

    engine.syncVideoElement(video);

    expect(setCurrentTime).not.toHaveBeenCalled();
  });

  it('hard-seeks only on large drift (> 350ms) and respects cooldown', () => {
    const nowSpy = vi.spyOn(performance, 'now');
    nowSpy.mockReturnValue(2_000);

    const engine = makePlayingEngine(12_000);
    const { video, setCurrentTime } = createMockVideo(10.0);

    engine.syncVideoElement(video);
    expect(setCurrentTime).toHaveBeenCalledTimes(1);
    expect(setCurrentTime).toHaveBeenCalledWith(12);

    // Within 1000ms cooldown, do not seek again even if drift is still large
    nowSpy.mockReturnValue(2_500);
    (video as unknown as { currentTime: number }).currentTime = 10.0;
    setCurrentTime.mockClear();
    engine.syncVideoElement(video);
    expect(setCurrentTime).not.toHaveBeenCalled();

    // After cooldown expires, allow seek again
    nowSpy.mockReturnValue(3_100);
    engine.syncVideoElement(video);
    expect(setCurrentTime).toHaveBeenCalledTimes(1);

    nowSpy.mockRestore();
  });
});

describe('AudioEngine fallback clock', () => {
  it('advances with wall clock when AudioContext.currentTime stays frozen', () => {
    const engine = new AudioEngine();
    const internal = engine as unknown as {
      ctx: { currentTime: number };
      playing: boolean;
      startCtxTime: number;
      playbackRate: number;
      lastObservedCtxTime: number;
      lastObservedWallMs: number;
    };
    internal.ctx = { currentTime: 2 };
    internal.playing = true;
    internal.startCtxTime = 2;
    internal.playbackRate = 1;
    internal.lastObservedCtxTime = 2;
    internal.lastObservedWallMs = 1_000;

    const nowSpy = vi.spyOn(performance, 'now');
    nowSpy.mockReturnValue(1_400);
    expect(engine.getCurrentTimeMs()).toBe(0);
    nowSpy.mockReturnValue(1_800);
    expect(engine.getCurrentTimeMs()).toBeGreaterThan(350);

    nowSpy.mockRestore();
  });
});

describe('AudioEngine hitsound & harmonic synth mute guard', () => {
  it('silences harmonic synth, vinyl scratch, and burst hits when enableHitsound is false', () => {
    const engine = new AudioEngine();
    const playNoteSpy = vi.spyOn(sharedHarmonicSynth, 'playNote').mockImplementation(() => {});
    const playScratchSpy = vi.spyOn(sharedHarmonicSynth, 'playVinylScratch').mockImplementation(() => {});
    const createOsc = vi.fn();
    (engine as unknown as { ctx: unknown }).ctx = {
      state: 'running',
      currentTime: 0,
      destination: {},
      createOscillator: createOsc,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };

    engine.setVolumes(0.85, 0.55, false);
    engine.playHarmonicNote({
      instrument: 'piano',
      chartId: 'test',
      bpm: 140,
      songTimeMs: 1000,
      lane: 1,
      keyMode: '5k+s',
    });
    engine.playVinylScratchDirectional(1);
    engine.playBurstHit();

    expect(playNoteSpy).not.toHaveBeenCalled();
    expect(playScratchSpy).not.toHaveBeenCalled();
    expect(createOsc).not.toHaveBeenCalled();

    // When re-enabled, 'off' still does not trigger harmonic synth, while 'piano' does.
    engine.setVolumes(0.85, 0.55, true);
    engine.playHarmonicNote({
      instrument: 'off',
      chartId: 'test',
      bpm: 140,
      songTimeMs: 1000,
      lane: 1,
      keyMode: '5k+s',
    });
    expect(playNoteSpy).not.toHaveBeenCalled();

    engine.playHarmonicNote({
      instrument: 'piano',
      chartId: 'test',
      bpm: 140,
      songTimeMs: 1000,
      lane: 1,
      keyMode: '5k+s',
    });
    expect(playNoteSpy).toHaveBeenCalledTimes(1);

    playNoteSpy.mockRestore();
    playScratchSpy.mockRestore();
  });
});
