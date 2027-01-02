import { describe, expect, it, vi } from 'vitest';
import {
  INTRO_BOOT_END_MS,
  INTRO_READY_MS,
  computeIntroProgress,
  drawTitleBackdrop,
  shouldShowTitleIntro,
} from '../TitleIntroEngine';

function createMockCtx() {
  let maxShadowBlur = 0;
  const grad = { addColorStop: vi.fn() };
  const ctx = {
    get shadowBlur() {
      return maxShadowBlur;
    },
    set shadowBlur(v: number) {
      if (v > maxShadowBlur) maxShadowBlur = v;
    },
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    createLinearGradient: vi.fn(() => grad),
    createRadialGradient: vi.fn(() => grad),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    arc: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
  };
  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    getMaxShadowBlur: () => maxShadowBlur,
  };
}

describe('TitleIntroEngine', () => {
  it('progresses cleanly through boot -> reveal -> ready and honors reducedMotion', () => {
    const p0 = computeIntroProgress(0, false);
    expect(p0.phase).toBe('boot');
    expect(p0.ready).toBe(false);
    expect(p0.loadPercent).toBe(0);

    const pMid = computeIntroProgress(INTRO_BOOT_END_MS + 100, false);
    expect(pMid.phase).toBe('reveal');
    expect(pMid.boot01).toBe(1);
    expect(pMid.reveal01).toBeGreaterThan(0);
    expect(pMid.reveal01).toBeLessThan(1);
    expect(pMid.ready).toBe(false);

    const pReady = computeIntroProgress(INTRO_READY_MS + 50, false);
    expect(pReady.phase).toBe('ready');
    expect(pReady.ready).toBe(true);
    expect(pReady.loadPercent).toBe(100);

    const pReduced = computeIntroProgress(0, true);
    expect(pReduced.phase).toBe('ready');
    expect(pReduced.ready).toBe(true);
    expect(pReduced.loadPercent).toBe(100);
  });

  it('skips intro for ?skipIntro=1 and #room= / #vs= / #bomb= deep links, shows otherwise', () => {
    expect(shouldShowTitleIntro('', '')).toBe(true);
    expect(shouldShowTitleIntro('?touchDebug=1', '')).toBe(true);
    expect(shouldShowTitleIntro('?skipIntro=1', '')).toBe(false);
    expect(shouldShowTitleIntro('', '#room=ABC123')).toBe(false);
    expect(shouldShowTitleIntro('', '#vs=eyJ0ZXN0IjoxfQ')).toBe(false);
    expect(shouldShowTitleIntro('', '#bomb=eyJ0ZXN0IjoxfQ')).toBe(false);
  });

  it('renders multiple stage backdrop frames with zero shadowBlur and supports exit warp', () => {
    const { ctx, getMaxShadowBlur } = createMockCtx();
    for (let f = 0; f < 5; f++) {
      drawTitleBackdrop(ctx, 1366, 768, f * 200, Math.min(1, f * 0.4), f === 4 ? 0.5 : 0, false);
    }
    drawTitleBackdrop(ctx, 402, 874, 1500, 1, 0, true);
    expect(getMaxShadowBlur()).toBe(0);
  });
});
