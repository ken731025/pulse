import { describe, expect, it } from 'vitest';
import { CanvasRenderer } from '../CanvasRenderer';

describe('CanvasRenderer Layout & Wide Touch Keys', () => {
  const renderer = new CanvasRenderer();

  it('隱藏影片專注模式下（1024x768）5K+S 軌道寬敞佔用至少 75% 寬度且單鍵 >= 115px', () => {
    const layout = renderer.computeLayout(1024, 768, 'split-center', '5k+s', true, 1.0);
    expect(layout.groups).toHaveLength(1);
    const totalW = layout.groups[0].w;
    expect(totalW / 1024).toBeGreaterThanOrEqual(0.75);
    expect(layout.lanes[1].width).toBeGreaterThanOrEqual(115);
    expect(layout.keyDeckHeight).toBeGreaterThanOrEqual(100);
    // 左右均保留安全邊距不溢出
    expect(layout.groups[0].x).toBeGreaterThanOrEqual(10);
    expect(layout.groups[0].x + totalW).toBeLessThanOrEqual(1024 - 10);
  });

  it('調整 laneWidthScale (1.25x) 可正確放大軌道寬度且不超出螢幕邊界', () => {
    const base = renderer.computeLayout(1024, 768, 'split-center', '4k', true, 1.0);
    const wide = renderer.computeLayout(1024, 768, 'split-center', '4k', true, 1.25);
    expect(wide.groups[0].w).toBeGreaterThan(base.groups[0].w);
    expect(wide.groups[0].x).toBeGreaterThanOrEqual(10);
    expect(wide.groups[0].x + wide.groups[0].w).toBeLessThanOrEqual(1024 - 10);
  });

  it('直向手機隱藏影片時軌道向上延展至頂部且無上方影片占位', () => {
    const withVid = renderer.computeLayout(390, 844, 'split-center', '4k', false, 1.0);
    const noVid = renderer.computeLayout(390, 844, 'split-center', '4k', true, 1.0);
    expect(noVid.videoRect.h).toBe(0);
    expect(noVid.trackTop).toBeLessThan(withVid.trackTop);
  });
});
