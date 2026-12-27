import { describe, expect, it } from 'vitest';
import { getJ219Charts, J219_BPM, J219_DURATION_MS, resolvePublicAsset } from '../J219Chart';

describe('J219Chart', () => {
  it('resolves public asset URLs relative to BASE_URL without collapsing to root', () => {
    const audioUrl = resolvePublicAsset('tracks/j219/j219.mp3');
    const videoUrl = resolvePublicAsset('tracks/j219/j219.mp4');
    const coverUrl = resolvePublicAsset('tracks/j219/cover.jpg');

    expect(audioUrl).toMatch(/tracks\/j219\/j219\.mp3$/);
    expect(videoUrl).toMatch(/tracks\/j219\/j219\.mp4$/);
    expect(coverUrl).toMatch(/tracks\/j219\/cover\.jpg$/);
    // 不應產生雙斜線
    expect(audioUrl).not.toContain('//tracks');
  });

  it('exposes both 5K+S and 4K J219 charts with synced media metadata', () => {
    const charts = getJ219Charts();
    expect(charts).toHaveLength(2);

    const chart5ks = charts.find((c) => c.keyMode === '5k+s');
    const chart4k = charts.find((c) => c.keyMode === '4k');
    expect(chart5ks).toBeDefined();
    expect(chart4k).toBeDefined();

    for (const c of charts) {
      expect(c.bpm).toBe(J219_BPM);
      expect(c.durationMs).toBe(J219_DURATION_MS);
      expect(c.audioUrl).toMatch(/tracks\/j219\/j219\.mp3$/);
      expect(c.videoUrl).toMatch(/tracks\/j219\/j219\.mp4$/);
      expect(c.thumbnailUrl).toMatch(/tracks\/j219\/cover\.jpg$/);
      expect(c.notes.length).toBeGreaterThan(300);
      expect(Math.max(...c.notes.map((n) => n.timeMs))).toBeLessThan(J219_DURATION_MS);
    }

    expect(chart5ks!.notes.every((n) => n.lane >= 0 && n.lane <= 5)).toBe(true);
    expect(chart4k!.notes.every((n) => n.lane >= 0 && n.lane <= 3)).toBe(true);
  });
});
