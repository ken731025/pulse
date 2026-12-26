import { describe, expect, it } from 'vitest';
import { DEFAULT_KEY_BINDINGS_FLAT } from '../../types/game';
import {
  extractYouTubeVideoId,
  FEATURED_YOUTUBE_TRACKS,
  getFeaturedYouTubeCharts,
} from '../YouTubeTracks';

describe('YouTubeTracks & Space Scratch Key', () => {
  it('預設 5K+S 轉盤鍵已改為空白鍵 (Space)', () => {
    expect(DEFAULT_KEY_BINDINGS_FLAT['5k+s'].lanes[0]).toBe('Space');
    expect(DEFAULT_KEY_BINDINGS_FLAT['5k+s'].lanes.slice(1)).toEqual([
      'KeyS',
      'KeyD',
      'KeyF',
      'KeyJ',
      'KeyK',
    ]);
  });

  it('正確收錄 4 首 cranky BM98 精選曲目 (含 5K+S 與 4K 共 8 張譜面)', () => {
    expect(FEATURED_YOUTUBE_TRACKS).toHaveLength(4);
    const charts = getFeaturedYouTubeCharts();
    expect(charts).toHaveLength(8);

    const ids = new Set(charts.map((c) => c.youtubeVideoId));
    expect(ids.has('p1bRqiIX1uE')).toBe(true);
    expect(ids.has('CnrBaPQIoLA')).toBe(true);
    expect(ids.has('UUfakd1HyK0')).toBe(true);
    expect(ids.has('0EljVSI2Y94')).toBe(true);

    for (const c of charts) {
      expect(c.notes.length).toBeGreaterThan(100);
      const maxLane = c.keyMode === '5k+s' ? 5 : 3;
      for (const n of c.notes) {
        expect(n.lane).toBeGreaterThanOrEqual(0);
        expect(n.lane).toBeLessThanOrEqual(maxLane);
      }
    }
  });

  it('正確從各種 YouTube 網址萃取 Video ID', () => {
    expect(
      extractYouTubeVideoId(
        'https://www.youtube.com/watch?v=p1bRqiIX1uE&list=PL1MUoSZZ71tCwrFCZuf9QTjQI4a7cdWXH&index=4'
      )
    ).toBe('p1bRqiIX1uE');
    expect(extractYouTubeVideoId('https://youtu.be/0EljVSI2Y94')).toBe('0EljVSI2Y94');
    expect(extractYouTubeVideoId('UUfakd1HyK0')).toBe('UUfakd1HyK0');
    expect(extractYouTubeVideoId('not-a-valid-youtube-link')).toBeNull();
  });
});
