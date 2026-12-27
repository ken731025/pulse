import { describe, expect, it, vi } from 'vitest';
import type { PulseChart } from '../../types/chart';
import { DEFAULT_SETTINGS, type PlayerSettings } from '../../types/game';
import { CanvasRenderer } from '../CanvasRenderer';
import { GameEngine } from '../GameEngine';

function createMockCtx() {
  const clearRect = vi.fn();
  const noop = vi.fn();
  const grad = { addColorStop: noop };
  const ctx = {
    clearRect,
    fillRect: noop,
    strokeRect: noop,
    rect: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    arc: noop,
    ellipse: noop,
    clip: noop,
    save: noop,
    restore: noop,
    translate: noop,
    rotate: noop,
    scale: noop,
    stroke: noop,
    fill: noop,
    strokeText: noop,
    fillText: noop,
    drawImage: noop,
    setLineDash: noop,
    measureText: vi.fn(() => ({ width: 80 })),
    createLinearGradient: vi.fn(() => grad),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineJoin: 'miter',
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
  } as unknown as CanvasRenderingContext2D;
  return { ctx, clearRect };
}

function makeSettings(overrides: Partial<PlayerSettings> = {}): PlayerSettings {
  return {
    ...DEFAULT_SETTINGS,
    layoutMode: 'classic-left',
    keyMode: '4k',
    hiSpeed: 2.4,
    offsetMs: 0,
    laneOpacity: 0.9,
    videoBrightness: 0.85,
    hideVideo: false,
    laneWidthScale: 1.0,
    trackStyle: 'bm98-classic',
    scratchSide: 'right',
    arcadeCabinetMode: false,
    mvBridgeEnabled: false,
    chronoWarpEnabled: false,
    partyMode: 'solo',
    normalizeHiSpeed: true,
    judgeLineOffsetPx: 0,
    oneHandMode: 'off',
    hapticsEnabled: true,
    ...overrides,
  };
}

function makeChart(noteCount = 40): PulseChart {
  return {
    id: 'perf-test',
    title: 'Perf Test',
    artist: 'PULSE',
    genre: 'TEST',
    sourceType: 'builtin',
    keyMode: '4k',
    bpm: 147,
    durationMs: 60_000,
    difficulty: 'HARD',
    level: 7,
    offsetMs: 0,
    notes: Array.from({ length: noteCount }, (_, i) => ({
      id: `n-${i}`,
      lane: i % 4,
      timeMs: 1000 + i * 250,
    })),
    bpmEvents: [{ timeMs: 0, bpm: 147, beat: 0 }],
    bgmEvents: [],
    bgaEvents: [],
    coverAccent: '#22d3ee',
  };
}

describe('120 FPS CanvasRenderer & GameEngine optimizations', () => {
  it('reuses cached LayoutMetrics reference across frames when inputs do not change', () => {
    const renderer = new CanvasRenderer();
    const engine = new GameEngine(makeChart(20));
    const settings = makeSettings();
    const { ctx } = createMockCtx();

    const m1 = renderer.render(ctx, 1280, 720, engine, settings, 500, 1000, 1 / 120);
    const m2 = renderer.render(ctx, 1280, 720, engine, settings, 508, 1008, 1 / 120);
    expect(m2).toBe(m1);

    // Changing laneWidthScale invalidates layout cache cleanly
    const m3 = renderer.render(
      ctx,
      1280,
      720,
      engine,
      makeSettings({ laneWidthScale: 1.2 }),
      516,
      1016,
      1 / 120
    );
    expect(m3).not.toBe(m1);
  });

  it('uses dirty-rect clearRect instead of full-screen clear after the first frame', () => {
    const renderer = new CanvasRenderer();
    const engine = new GameEngine(makeChart(10));
    const settings = makeSettings({ layoutMode: 'classic-left' });
    const { ctx, clearRect } = createMockCtx();

    // First frame must full-clear
    renderer.render(ctx, 1920, 1080, engine, settings, 500, 1000, 1 / 120);
    expect(clearRect).toHaveBeenCalledWith(0, 0, 1920, 1080);

    // Second frame clears only dirty rects covering tracks (much smaller than 1920x1080)
    clearRect.mockClear();
    renderer.render(ctx, 1920, 1080, engine, settings, 508, 1008, 1 / 120);
    expect(clearRect).toHaveBeenCalled();
    for (const call of clearRect.mock.calls) {
      const [, , w, h] = call as [number, number, number, number];
      expect(w * h).toBeLessThan(1920 * 1080 * 0.5);
    }

    // resetDirtyRect forces full-clear on next frame
    renderer.resetDirtyRect();
    clearRect.mockClear();
    renderer.render(ctx, 1920, 1080, engine, settings, 516, 1016, 1 / 120);
    expect(clearRect).toHaveBeenCalledWith(0, 0, 1920, 1080);
  });

  it('does not create per-frame LinearGradients in versus-split 2P mode', () => {
    const renderer = new CanvasRenderer();
    const p1 = new GameEngine(makeChart(20));
    const p2 = new GameEngine(makeChart(20));
    p1.lanePressed[1] = true;
    p2.lanePressed[2] = true;
    const settings = makeSettings({ partyMode: 'versus-split' });
    const { ctx } = createMockCtx();

    renderer.render(ctx, 1280, 720, p1, settings, 1200, 1000, 1 / 120, {
      partyMode: 'versus-split',
      versusEngine: p2,
    });
    expect(ctx.createLinearGradient).not.toHaveBeenCalled();
  });

  it('GameEngine cursor optimization accurately misses notes and completes long notes', () => {
    const chart = makeChart(0);
    chart.notes = [
      { id: 'n1', lane: 0, timeMs: 500 },
      { id: 'n2', lane: 1, timeMs: 1000, endTimeMs: 1500 },
      { id: 'n3', lane: 2, timeMs: 2500 },
    ];
    const engine = new GameEngine(chart);

    // Hit n2 head early-on-time
    engine.update(750, 750, 1 / 120);
    expect(engine.counts.POOR).toBe(1); // n1 missed

    engine.handleLaneDown(1, 1000, 1000);
    engine.update(1520, 1520, 1 / 120);
    expect(engine.counts['P-GREAT']).toBe(2); // n2 head + natural LN end

    engine.update(2800, 2800, 1 / 120);
    expect(engine.counts.POOR).toBe(2); // n3 missed
  });
});
