import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PulseChart } from '../../types/chart';
import { DEFAULT_SETTINGS } from '../../types/game';
import { CanvasRenderer, computePxPerMs, resolveTrackStyle } from '../CanvasRenderer';
import { GameEngine } from '../GameEngine';
import { HitEffectPainter } from '../HitEffectPainter';
import { NotePainter } from '../NotePainter';

function createMockCtx() {
  const fillTexts: { text: string; x: number; y: number }[] = [];
  const fillRects: { x: number; y: number; w: number; h: number }[] = [];
  let shadowBlurWrites = 0;

  const ctx = {
    clearRect: vi.fn(),
    fillRect: vi.fn((x: number, y: number, w: number, h: number) => {
      fillRects.push({ x, y, w, h });
    }),
    strokeRect: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    scale: vi.fn(),
    setLineDash: vi.fn(),
    fillText: vi.fn((text: string, x: number, y: number) => {
      fillTexts.push({ text, x, y });
    }),
    strokeText: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 8 })),
    createLinearGradient: vi.fn(() => ({
      addColorStop: vi.fn(),
    })),
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineJoin: 'miter',
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
  };

  Object.defineProperty(ctx, 'shadowBlur', {
    get: () => 0,
    set: () => {
      shadowBlurWrites++;
    },
  });

  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    fillTexts,
    fillRects,
    getShadowBlurWrites: () => shadowBlurWrites,
  };
}

function createSampleChart(keyMode: '4k' | '5k+s'): PulseChart {
  return {
    id: `test-${keyMode}`,
    title: 'Test Song',
    artist: 'Test Artist',
    bpm: 128,
    durationMs: 60_000,
    offsetMs: 0,
    difficulty: 'NORMAL',
    level: 5,
    keyMode,
    sourceType: 'builtin',
    bpmEvents: [],
    bgmEvents: [],
    bgaEvents: [],
    notes: [
      { id: 'n1', lane: 0, timeMs: 1000 },
      { id: 'n2', lane: 1, timeMs: 1500 },
    ],
  };
}

describe('Hit feedback', () => {
  afterEach(() => vi.restoreAllMocks());

  it('draws both keys of a chord even if the last judgement in the frame is a miss', () => {
    const chart = createSampleChart('4k');
    chart.notes = [
      { id: 'miss', lane: 0, timeMs: 500 },
      { id: 'a', lane: 1, timeMs: 1000 },
      { id: 'b', lane: 3, timeMs: 1000 },
      { id: 'follow-up', lane: 1, timeMs: 1090 },
    ];
    const engine = new GameEngine(chart);
    engine.handleLaneDown(1, 1000, 2000);
    engine.handleLaneDown(3, 1000, 2000);
    engine.handleLaneDown(2, 1000, 2000); // Empty lane
    engine.update(1010, 2010, 1/120);
    expect(engine.lastJudge?.grade).toBe('POOR');
    const renderer = new CanvasRenderer();
    const { ctx, getShadowBlurWrites } = createMockCtx();
    const hits = vi.spyOn(HitEffectPainter.prototype, 'draw');
    const heads = vi.spyOn(NotePainter.prototype, 'head');
    const settings = { ...DEFAULT_SETTINGS, hitEffect: 'arc' as const, hitIntensity: 'strong' as const };
    const layout = renderer.render(ctx, 1280, 720, engine, settings, 1020, 2020, 1/120);
    expect(hits).toHaveBeenCalledTimes(2);
    expect(heads.mock.invocationCallOrder[0]).toBeGreaterThan(hits.mock.invocationCallOrder[1]);
    for (const index of [1, 3]) {
      const lane = layout.lanes.find(l => l.lane === index)!;
      expect(hits.mock.calls.some(([, x, y, , age, grade, level]) =>
        x === lane.x + lane.width / 2 && y === layout.judgeY && age === 20 &&
        grade === 'P-GREAT' && level === 'strong')).toBe(true);
    }
    expect(getShadowBlurWrites()).toBe(0);
    hits.mockClear();
    renderer.render(ctx, 1280, 720, engine, { ...settings, hitEffect: 'off' }, 1030, 2030, 1/120);
    renderer.render(ctx, 1280, 720, engine, settings, 1700, 2700, 1/120);
    renderer.render(ctx, 1280, 720, new GameEngine(chart), settings, 0, 2040, 1/120);
    expect(hits).not.toHaveBeenCalled();
  });

  it('includes automatic scratches and both ends of holds without repeating them', () => {
    const chart = createSampleChart('5k+s');
    chart.notes[0].endTimeMs = 1400;
    chart.notes[1].endTimeMs = 1900;
    const engine = new GameEngine(chart, 'practice-nofail', 15, 'relaxed', true);
    engine.update(1000, 1000, 1/120);
    engine.update(1401, 1401, 1/120);
    engine.handleLaneDown(1, 1500, 1500);
    engine.handleLaneUp(1, 1900, 1900);
    engine.update(1910, 1910, 1/120);
    expect([0, 1, 2, 3].map(i => [engine.recentHit(i)?.lane, engine.recentHit(i)?.isLongEnd]))
      .toEqual([[1, true], [1, false], [0, true], [0, false]]);
    expect(engine.recentHit(4)).toBeUndefined();
  });

  it.each(['versus-split', 'tabletop-180'] as const)('draws each player’s own hits in %s', partyMode => {
    const first = new GameEngine(createSampleChart('4k'));
    const second = new GameEngine(createSampleChart('4k'));
    first.handleLaneDown(0, 1000, 1000);
    second.handleLaneDown(0, 1005, 1005);
    const hits = vi.spyOn(HitEffectPainter.prototype, 'draw');
    new CanvasRenderer().render(createMockCtx().ctx, 1280, 720, first,
      { ...DEFAULT_SETTINGS, hitEffect: 'sakura', partyMode }, 1010, 1010, 1/120,
      { versusEngine: second });
    expect(hits.mock.calls.map(c => c[4])).toEqual([10, 5]);
  });
});

describe('Falling note skins', () => {
  afterEach(() => vi.restoreAllMocks());

  it('swaps skins on the same frame geometry for scratch, keys and holds', () => {
    const renderer = new CanvasRenderer();
    const chart = createSampleChart('5k+s');
    chart.notes.push({ id: 'hold', lane: 2, timeMs: 1350, endTimeMs: 1700 });
    const engine = new GameEngine(chart);
    const before = structuredClone(engine.notes);
    const { ctx, getShadowBlurWrites } = createMockCtx();
    const head = vi.spyOn(NotePainter.prototype, 'head');
    const hold = vi.spyOn(NotePainter.prototype, 'hold');
    const centers = () => head.mock.calls.map(([, role, , x, y, w, h]) => [role, x + w / 2, y + h / 2]);
    const layout = renderer.render(ctx, 1280, 720, engine, DEFAULT_SETTINGS, 950, 950, 1/120);
    const originalCenters = centers();
    head.mockClear();
    hold.mockClear();
    const changed = renderer.render(ctx, 1280, 720, engine,
      { ...DEFAULT_SETTINGS, noteSkin: 'orbit' }, 950, 950, 1/120);
    expect(changed).toBe(layout);
    expect(centers()).toEqual(originalCenters);
    expect(head.mock.calls.map(c => c[1]).sort()).toEqual(['accent', 'main', 'scratch']);
    expect(hold).toHaveBeenCalledTimes(1);
    expect(hold.mock.calls[0][1]).toBe('accent');
    expect(ctx.ellipse).toHaveBeenCalled();
    expect(engine.notes).toEqual(before);
    expect(getShadowBlurWrites()).toBe(0);
  });

  it.each(['versus-split', 'tabletop-180'] as const)('skins both players in %s', partyMode => {
    const chart = createSampleChart('4k');
    chart.notes[1].endTimeMs = 1650;
    const { ctx } = createMockCtx();
    const head = vi.spyOn(NotePainter.prototype, 'head');
    const hold = vi.spyOn(NotePainter.prototype, 'hold');
    new CanvasRenderer().render(ctx, 1280, 720, new GameEngine(chart),
      { ...DEFAULT_SETTINGS, partyMode, noteSkin: 'plasma' }, 950, 950, 1/120,
      { versusEngine: new GameEngine(chart) });
    expect(head.mock.calls.map(c => c[1]).sort()).toEqual(['accent', 'main', 'main', 'scratch']);
    expect(hold.mock.calls.map(c => c[1]).sort()).toEqual(['accent', 'scratch']);
    expect(ctx.ellipse).toHaveBeenCalled();
  });

  it('swaps lane skins across solo and 2P modes without moving lanes or using shadowBlur', () => {
    const renderer = new CanvasRenderer();
    const chart = createSampleChart('5k+s');
    const engine = new GameEngine(chart);
    engine.lanePressed[1] = true;
    const base = createMockCtx();
    const themed = createMockCtx();
    const baseLayout = renderer.render(base.ctx, 1280, 720, engine, DEFAULT_SETTINGS, 500, 1000, 1/120);
    const themedLayout = renderer.render(themed.ctx, 1280, 720, engine,
      { ...DEFAULT_SETTINGS, laneSkin: 'sakura-night' }, 500, 1000, 1/120);
    expect(themedLayout).toBe(baseLayout);
    expect(themed.getShadowBlurWrites()).toBe(0);
    expect(themed.ctx.ellipse).toHaveBeenCalled();

    const p1 = new GameEngine(createSampleChart('4k'));
    const p2 = new GameEngine(createSampleChart('4k'));
    p1.lanePressed[0] = true;
    p2.lanePressed[2] = true;
    const versus = createMockCtx();
    renderer.render(versus.ctx, 1280, 720, p1,
      { ...DEFAULT_SETTINGS, partyMode: 'versus-split', laneSkin: 'cyber-grid' }, 500, 1000, 1/120,
      { versusEngine: p2, partyMode: 'versus-split' });
    expect(versus.getShadowBlurWrites()).toBe(0);
    expect(versus.ctx.createLinearGradient).not.toHaveBeenCalled();
  });

  it('preserves gold cues and keeps a DROP target on its own lane even with a bridge assignment', () => {
    const chart = createSampleChart('5k+s');
    chart.notes[1].isDropHit = true;
    chart.notes.push({ id: 'bridge', lane: 2, timeMs: 1150 });
    const head = vi.spyOn(NotePainter.prototype, 'head');
    const { ctx, fillRects } = createMockCtx();
    const layout = new CanvasRenderer().render(ctx, 1280, 720, new GameEngine(chart),
      { ...DEFAULT_SETTINGS, noteSkin: 'volt', trackStyle: 'bm98-classic' }, 950, 950, 1/120,
      {
        crossOrigins: new Map([['bridge', 5], ['n2', 0]]),
        dropState: {
          enabled: true, phase: 'charging', activeDrop: null, burst: null,
          chargeNoteIds: new Set(['n1']), dropNoteIds: new Set(['n2']),
        },
      });
    expect(head.mock.calls.map(c => c[1])).toEqual(['gold', 'gold']);
    const target = layout.lanes.find(lane => lane.lane === 1)!;
    expect(fillRects).toContainEqual(expect.objectContaining({ x: target.x + 2, w: target.width - 4, h: 16 }));
  });
});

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

  it('(a) 安全區邊距避讓：直向、橫向與 tabletop-180 均避開動態島與 Home Bar', () => {
    const safeArea = { top: 59, right: 44, bottom: 34, left: 59 };

    // 1. 直向手機
    const portraitBase = renderer.computeLayout(390, 844, 'split-center', '4k', false, 1.0, 'auto');
    const portraitSafe = renderer.computeLayout(
      390,
      844,
      'split-center',
      '4k',
      false,
      1.0,
      'auto',
      'right',
      { safeArea }
    );
    expect(portraitSafe.videoRect.y).toBe(portraitBase.videoRect.y + safeArea.top);
    expect(portraitSafe.judgeY).toBe(portraitBase.judgeY - safeArea.bottom);
    expect(portraitSafe.groups[0].x).toBeGreaterThanOrEqual(safeArea.left + 6);
    expect(portraitSafe.groups[0].x + portraitSafe.groups[0].w).toBeLessThanOrEqual(
      390 - safeArea.right - 6
    );

    // 2. 橫向 split-center（例如 iPhone 橫拿動態島在左側）
    const landBase = renderer.computeLayout(
      844,
      390,
      'split-center',
      '4k',
      false,
      1.0,
      'touch-wide'
    );
    const landSafe = renderer.computeLayout(
      844,
      390,
      'split-center',
      '4k',
      false,
      1.0,
      'touch-wide',
      'right',
      { safeArea }
    );
    expect(landSafe.trackTop).toBe(landBase.trackTop + safeArea.top);
    expect(landSafe.judgeY).toBe(landBase.judgeY - safeArea.bottom);
    expect(landSafe.groups[0].x).toBeGreaterThanOrEqual(safeArea.left + 10);
    const rightGroup = landSafe.groups[1];
    expect(rightGroup.x + rightGroup.w).toBeLessThanOrEqual(844 - safeArea.right - 10);

    // 3. tabletop-180 上下安全區避讓
    const chart = createSampleChart('4k');
    const p1 = new GameEngine(chart, DEFAULT_SETTINGS.gaugeMode);
    const p2 = new GameEngine(chart, DEFAULT_SETTINGS.gaugeMode);
    const mockBase = createMockCtx();
    const mockSafe = createMockCtx();
    const ttBase = renderer.render(
      mockBase.ctx,
      768,
      1024,
      p1,
      { ...DEFAULT_SETTINGS, partyMode: 'tabletop-180' },
      0,
      0,
      0.016,
      { versusEngine: p2, partyMode: 'tabletop-180' }
    );
    const ttSafe = renderer.render(
      mockSafe.ctx,
      768,
      1024,
      p1,
      { ...DEFAULT_SETTINGS, partyMode: 'tabletop-180' },
      0,
      0,
      0.016,
      { versusEngine: p2, partyMode: 'tabletop-180', safeArea: { top: 50, right: 20, bottom: 34, left: 20 } }
    );
    expect(ttSafe.judgeY + ttSafe.keyDeckHeight).toBeLessThanOrEqual(1024 - 50 - 10);
    expect(ttSafe.judgeY).toBeLessThan(ttBase.judgeY);
    expect(ttSafe.groups[0].x).toBeGreaterThanOrEqual(20 + 8);
  });

  it('(b) 摺疊機展開方形螢幕 (720x820, touch-wide) 進入上 16:9 寬影下置中黃金軌模式', () => {
    const fold = renderer.computeLayout(
      720,
      820,
      'split-center',
      '4k',
      false,
      1.0,
      'touch-wide',
      'right'
    );
    expect(fold.isPortraitMobile).toBe(true);
    expect(fold.groups).toHaveLength(1);
    // 上方影片寬敞呈現接近 16:9，且軌道嚴格位於影片下方
    expect(fold.videoRect.w).toBeGreaterThanOrEqual(420);
    expect(fold.videoRect.h).toBeGreaterThanOrEqual(220);
    const ratio = fold.videoRect.w / fold.videoRect.h;
    expect(ratio).toBeGreaterThanOrEqual(1.65);
    expect(ratio).toBeLessThanOrEqual(1.9);
    expect(fold.trackTop).toBeGreaterThanOrEqual(fold.videoRect.y + fold.videoRect.h);
    // 下方為黃金寬度置中觸控軌（不撐爆 100% 寬度，且對稱置中）
    expect(fold.groups[0].w).toBeGreaterThanOrEqual(420);
    expect(fold.groups[0].w).toBeLessThan(700);
    const trackCenter = fold.groups[0].x + fold.groups[0].w / 2;
    expect(Math.abs(trackCenter - 360)).toBeLessThanOrEqual(2);
  });

  it('(c) oneHandMode 左／右靠齊與收窄至約 74%（並尊重安全區）', () => {
    const safeArea = { top: 47, right: 16, bottom: 34, left: 20 };
    const off = renderer.computeLayout(
      390,
      844,
      'split-center',
      '4k',
      false,
      1.0,
      'touch-wide',
      'right',
      { safeArea, oneHandMode: 'off' }
    );
    const left = renderer.computeLayout(
      390,
      844,
      'split-center',
      '4k',
      false,
      1.0,
      'touch-wide',
      'right',
      { safeArea, oneHandMode: 'left' }
    );
    const right = renderer.computeLayout(
      390,
      844,
      'split-center',
      '4k',
      false,
      1.0,
      'touch-wide',
      'right',
      { safeArea, oneHandMode: 'right' }
    );

    const widthRatioLeft = left.groups[0].w / off.groups[0].w;
    const widthRatioRight = right.groups[0].w / off.groups[0].w;
    expect(widthRatioLeft).toBeGreaterThanOrEqual(0.7);
    expect(widthRatioLeft).toBeLessThanOrEqual(0.78);
    expect(widthRatioRight).toBeGreaterThanOrEqual(0.7);
    expect(widthRatioRight).toBeLessThanOrEqual(0.78);

    // 貼左：safeLeft + 14；貼右：width - safeRight - 14 - totalW（避開 iPhone 16 Pro 窄邊框防誤觸區）
    expect(left.groups[0].x).toBe(safeArea.left + 14);
    expect(right.groups[0].x).toBe(390 - safeArea.right - 14 - right.groups[0].w);
    expect(right.groups[0].x + right.groups[0].w).toBe(390 - safeArea.right - 14);
  });

  it('(d) judgeLineOffsetPx 正確抬升 judgeY 並夾限於 0..90px', () => {
    const base = renderer.computeLayout(
      390,
      844,
      'split-center',
      '4k',
      false,
      1.0,
      'touch-wide',
      'right',
      { judgeLineOffsetPx: 0 }
    );
    const lifted45 = renderer.computeLayout(
      390,
      844,
      'split-center',
      '4k',
      false,
      1.0,
      'touch-wide',
      'right',
      { judgeLineOffsetPx: 45 }
    );
    const liftedOver = renderer.computeLayout(
      390,
      844,
      'split-center',
      '4k',
      false,
      1.0,
      'touch-wide',
      'right',
      { judgeLineOffsetPx: 140 }
    );
    const liftedNeg = renderer.computeLayout(
      390,
      844,
      'split-center',
      '4k',
      false,
      1.0,
      'touch-wide',
      'right',
      { judgeLineOffsetPx: -30 }
    );

    expect(base.judgeY - lifted45.judgeY).toBe(45);
    expect(base.judgeY - liftedOver.judgeY).toBe(90);
    expect(liftedNeg.judgeY).toBe(base.judgeY);
  });

  it('跨螢幕恆定視讀時間 (computePxPerMs) 讓不同高度軌道維持相同視讀毫秒，關閉時回退舊公式', () => {
    const hiSpeed = 2.4;
    const portraitTrackH = 420;
    const landscapeTrackH = 210;
    const pxPortrait = computePxPerMs(portraitTrackH, hiSpeed, true);
    const pxLandscape = computePxPerMs(landscapeTrackH, hiSpeed, true);

    // 兩個高度的視讀時間 (trackHeight / pxPerMs) 應完全一致 (1800 / 2.4 = 750ms)
    expect(portraitTrackH / pxPortrait).toBeCloseTo(750, 3);
    expect(landscapeTrackH / pxLandscape).toBeCloseTo(750, 3);

    // 關閉 normalizeHiSpeed 回退舊公式 0.28 * hiSpeed
    expect(computePxPerMs(landscapeTrackH, hiSpeed, false)).toBeCloseTo(0.28 * hiSpeed, 6);
  });

  it('touch-wide 防拇指遮擋鍵盤：隱藏桌機鍵盤字母、顯示搓盤箭頭提示、零 shadowBlur 且於判定線上方繪製回饋', () => {
    const chart = createSampleChart('5k+s');
    const engine = new GameEngine(chart, DEFAULT_SETTINGS.gaugeMode);
    engine.lanePressed[1] = true;
    engine.laneFlashTime[1] = 1000;

    const mock = createMockCtx();
    const layout = renderer.render(
      mock.ctx,
      390,
      844,
      engine,
      { ...DEFAULT_SETTINGS, trackStyle: 'touch-wide' },
      1000,
      1020,
      0.016
    );

    // 0 個 shadowBlur
    expect(mock.getShadowBlurWrites()).toBe(0);

    // 不顯示桌機鍵盤字母 (S/D/F/J/K/SPACE)
    const renderedTexts = mock.fillTexts.map((t) => t.text);
    for (const forbidden of ['SPACE', 'S', 'D', 'F', 'J', 'K']) {
      expect(renderedTexts).not.toContain(forbidden);
    }

    // 轉盤顯示明顯滑動搓盤視覺指示
    expect(renderedTexts.some((t) => t.includes('搓盤'))).toBe(true);

    // 按下與命中時在判定線上方 45~165px 範圍內繪製亮環／加亮光柱
    const aboveJudgeRects = mock.fillRects.filter(
      (r) => r.y >= layout.judgeY - 170 && r.y <= layout.judgeY - 45
    );
    expect(aboveJudgeRects.length).toBeGreaterThan(0);
    expect(mock.ctx.ellipse).toHaveBeenCalled();
  });
});
