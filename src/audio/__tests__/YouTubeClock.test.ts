import { describe, expect, it, vi } from 'vitest';
import { YouTubePlayerController } from '../YouTubeClock';

function attachMockPlayer(
  ctrl: YouTubePlayerController,
  expectedVideoId: string,
  expectedDurationSec: number,
  mockPlayer: {
    getVideoData?: () => { video_id?: string };
    getPlayerState: () => number;
    getDuration: () => number;
    getCurrentTime: () => number;
    playVideo?: () => void;
    unMute?: () => void;
    setVolume?: (v: number) => void;
  }
) {
  const internal = ctrl as unknown as {
    player: typeof mockPlayer;
    expectedVideoId: string;
    expectedDurationSec: number;
    running: boolean;
    status: string;
  };
  internal.player = mockPlayer;
  internal.expectedVideoId = expectedVideoId;
  internal.expectedDurationSec = expectedDurationSec;
  internal.running = true;
  internal.status = 'playing';
}

describe('YouTubePlayerController Ad Detection & Unlock', () => {
  it('當 video_id 與目標曲目不同時正確識別為廣告並凍結播放狀態', () => {
    const ctrl = new YouTubePlayerController();
    attachMockPlayer(ctrl, '3ZIFNKYQj7g', 264, {
      getVideoData: () => ({ video_id: 'ad_video_999' }),
      getPlayerState: () => 1,
      getDuration: () => 20,
      getCurrentTime: () => 5,
    });

    expect(ctrl.isAdPlaying()).toBe(true);
    expect(ctrl.isPlaying()).toBe(false);
  });

  it('當長曲目播放中卻回報超短前導廣告片長（<=46s 且 < 預期 45%）時正確識別為廣告', () => {
    const ctrl = new YouTubePlayerController();
    attachMockPlayer(ctrl, '3ZIFNKYQj7g', 264, {
      getVideoData: () => ({ video_id: '3ZIFNKYQj7g' }),
      getPlayerState: () => 1,
      getDuration: () => 15,
      getCurrentTime: () => 3,
    });

    expect(ctrl.isAdPlaying()).toBe(true);
    expect(ctrl.isPlaying()).toBe(false);
  });

  it('切回正片後正確解除廣告狀態並可透過 unlockAndPlay 解除靜音開播', () => {
    const ctrl = new YouTubePlayerController();
    const unMute = vi.fn();
    const setVolume = vi.fn();
    const playVideo = vi.fn();

    attachMockPlayer(ctrl, '3ZIFNKYQj7g', 264, {
      getVideoData: () => ({ video_id: '3ZIFNKYQj7g' }),
      getPlayerState: () => 1,
      getDuration: () => 264,
      getCurrentTime: () => 12,
      unMute,
      setVolume,
      playVideo,
    });

    expect(ctrl.isAdPlaying()).toBe(false);
    expect(ctrl.isPlaying()).toBe(true);

    ctrl.unlockAndPlay(0.8);
    expect(unMute).toHaveBeenCalledTimes(1);
    expect(setVolume).toHaveBeenCalledWith(80);
    expect(playVideo).toHaveBeenCalledTimes(1);
  });
});
