import { describe, expect, it } from 'vitest';
import { CanvasRenderer, resolveTrackStyle } from '../CanvasRenderer';

describe('CanvasRenderer Layout, BM98 Classic & Wide Touch Keys', () => {
  const renderer = new CanvasRenderer();

  it('touch-wide 隱藏影片專注模式下（1024x768）5K+S 軌道寬敞佔用至少 75% 寬度且單鍵 >= 115px', () => {
    const layout = renderer.computeLayout(
      1024,
      768,
      'split-center',
      '5k+s',
      true,
      1.0,
      'touch-wide',
      'left'
    );
    expect(layout.groups).toHaveLength(1);
    const totalW = layout.groups[0].w;
    expect(totalW / 1024).toBeGreaterThanOrEqual(0.75);
    expect(layout.lanes[1].width).toBeGreaterThanOrEqual(115);
    expect(layout.keyDeckHeight).toBeGreaterThanOrEqual(100);
    // 左右均保留安全邊距不溢出
    expect(layout.groups[0].x).toBeGreaterThanOrEqual(10);
    expect(layout.groups[0].x + totalW).toBeLessThanOrEqual(1024 - 10);
  });

  it('bm98-classic 經典緊湊模式（1280x720）無論單側或隱藏影片置中，5K+S 總寬維持在 220~290px 高聚焦區間', () => {
    const classicLeft = renderer.computeLayout(
      1280,
      720,
      'classic-left',
      '5k+s',
      false,
      1.0,
      'bm98-classic',
      'right'
    );
    expect(classicLeft.resolvedStyle).toBe('bm98-classic');
    expect(classicLeft.groups).toHaveLength(1);
    expect(classicLeft.groups[0].w).toBeGreaterThanOrEqual(220);
    expect(classicLeft.groups[0].w).toBeLessThanOrEqual(290);

    const hideVideo = renderer.computeLayout(
      1280,
      720,
      'split-center',
      '5k+s',
      true,
      1.0,
      'bm98-classic',
      'right'
    );
    expect(hideVideo.groups).toHaveLength(1);
    expect(hideVideo.groups[0].w).toBeGreaterThanOrEqual(220);
    expect(hideVideo.groups[0].w).toBeLessThanOrEqual(290);
    // 置中於畫面中央
    const center = hideVideo.groups[0].x + hideVideo.groups[0].w / 2;
    expect(Math.abs(center - 640)).toBeLessThanOrEqual(2);
  });

  it('5K+S 轉盤位置：right 呈現經典 BM98 順序 [1,2,3,4,5,0] 與夾影片 [1,2,3]|[4,5,0]，left 呈現 IIDX 順序', () => {
    const rightSingle = renderer.computeLayout(
      1280,
      720,
      'classic-left',
      '5k+s',
      false,
      1.0,
      'bm98-classic',
      'right'
    );
    expect(rightSingle.lanes.map((l) => l.lane)).toEqual([1, 2, 3, 4, 5, 0]);
    expect(rightSingle.lanes[5].isScratch).toBe(true);

    const rightSplit = renderer.computeLayout(
      1280,
      720,
      'split-center',
      '5k+s',
      false,
      1.0,
      'bm98-classic',
      'right'
    );
    expect(rightSplit.lanes.filter((l) => l.side === 'left').map((l) => l.lane)).toEqual([1, 2, 3]);
    expect(rightSplit.lanes.filter((l) => l.side === 'right').map((l) => l.lane)).toEqual([
      4, 5, 0,
    ]);

    const leftSingle = renderer.computeLayout(
      1280,
      720,
      'classic-left',
      '5k+s',
      false,
      1.0,
      'bm98-classic',
      'left'
    );
    expect(leftSingle.lanes.map((l) => l.lane)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(leftSingle.lanes[0].isScratch).toBe(true);

    const leftSplit = renderer.computeLayout(
      1280,
      720,
      'split-center',
      '5k+s',
      false,
      1.0,
      'bm98-classic',
      'left'
    );
    expect(leftSplit.lanes.filter((l) => l.side === 'left').map((l) => l.lane)).toEqual([0, 1, 2]);
    expect(leftSplit.lanes.filter((l) => l.side === 'right').map((l) => l.lane)).toEqual([3, 4, 5]);
  });

  it('resolveTrackStyle auto 模式於桌機解析為 bm98-classic、直向手機解析為 touch-wide', () => {
    expect(resolveTrackStyle('auto', 1280, 720)).toBe('bm98-classic');
    expect(resolveTrackStyle('auto', 390, 844)).toBe('touch-wide');
    expect(resolveTrackStyle('bm98-classic', 390, 844)).toBe('bm98-classic');
    expect(resolveTrackStyle('touch-wide', 1280, 720)).toBe('touch-wide');
  });

  it('調整 laneWidthScale (1.25x) 可正確放大軌道寬度且不超出螢幕邊界', () => {
    const base = renderer.computeLayout(1024, 768, 'split-center', '4k', true, 1.0, 'touch-wide');
    const wide = renderer.computeLayout(1024, 768, 'split-center', '4k', true, 1.25, 'touch-wide');
    expect(wide.groups[0].w).toBeGreaterThan(base.groups[0].w);
    expect(wide.groups[0].x).toBeGreaterThanOrEqual(10);
    expect(wide.groups[0].x + wide.groups[0].w).toBeLessThanOrEqual(1024 - 10);
  });

  it('直向手機隱藏影片時軌道向上延展至頂部且無上方影片占位', () => {
    const withVid = renderer.computeLayout(390, 844, 'split-center', '4k', false, 1.0, 'auto');
    const noVid = renderer.computeLayout(390, 844, 'split-center', '4k', true, 1.0, 'auto');
    expect(noVid.videoRect.h).toBe(0);
    expect(noVid.trackTop).toBeLessThan(withVid.trackTop);
  });
});
