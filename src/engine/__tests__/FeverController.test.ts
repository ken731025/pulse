import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../../types/game';
import type { PulseChart } from '../../types/chart';
import { loadSettings } from '../../storage/SongLibraryDB';
import { CanvasRenderer } from '../CanvasRenderer';
import { FeverController } from '../FeverController';
import { GameEngine } from '../GameEngine';

function makeChart(noteCount: number): PulseChart {
  const notes = Array.from({ length: noteCount }, (_, i) => ({
    id: `n-${i}`,
    lane: i % 4,
    timeMs: 1000 + i * 200,
  }));
  return {
    id: 'fever-test',
    title: 'Fever Test',
    artist: 'PULSE',
    bpm: 150,
    durationMs: 1000 + noteCount * 200 + 2000,
    offsetMs: 0,
    difficulty: 'HARD',
    level: 8,
    keyMode: '4k',
    sourceType: 'builtin',
    bpmEvents: [],
    bgmEvents: [],
    bgaEvents: [],
    notes,
  };
}

describe('FeverController (DJMAX-style Auto-Fever)', () => {
  it('defaults feverEnabled to true and preserves saved OFF preference', () => {
    expect(DEFAULT_SETTINGS.feverEnabled).toBe(true);
    vi.stubGlobal('localStorage', {
      getItem: () => JSON.stringify({ feverEnabled: false }),
    });
    expect(loadSettings().feverEnabled).toBe(false);
    vi.stubGlobal('localStorage', {
      getItem: () => JSON.stringify({}),
    });
    expect(loadSettings().feverEnabled).toBe(true);
    vi.unstubAllGlobals();
  });

  it('stays strictly at x1 when disabled', () => {
    const fc = new FeverController(false, 100);
    for (let i = 0; i < 60; i++) {
      const res = fc.onJudge('P-GREAT', i * 100);
      expect(res.multiplier).toBe(1);
      expect(res.leveledUp).toBe(false);
    }
    expect(fc.maxLevel).toBe(1);
    expect(fc.triggerCount).toBe(0);
  });

  it('levels up x1 -> x2 -> x3 -> x4 -> x5, locks MAX gauge, and breaks on BAD/POOR', () => {
    const fc = new FeverController(true, 100); // hitsPerTier = 18
    let saw2 = false;
    let saw3 = false;
    let saw4 = false;
    let saw5 = false;
    for (let i = 0; i < 120; i++) {
      const res = fc.onJudge('P-GREAT', i * 50);
      if (res.level === 2) saw2 = true;
      if (res.level === 3) saw3 = true;
      if (res.level === 4) saw4 = true;
      if (res.level === 5) saw5 = true;
    }
    expect(saw2 && saw3 && saw4 && saw5).toBe(true);
    expect(fc.level).toBe(5);
    expect(fc.gauge).toBe(100);
    expect(fc.triggerCount).toBe(4);

    // Miss breaks Fever cleanly
    const brk = fc.onJudge('POOR', 9000);
    expect(brk.broken).toBe(true);
    expect(fc.level).toBe(1);
    expect(fc.gauge).toBe(0);
    expect(fc.maxLevel).toBe(5);

    // Subsequent miss while already at x1 does not re-trigger break
    expect(fc.onJudge('BAD', 9200).broken).toBe(false);
  });

  it('weights GREAT and GOOD lower than P-GREAT', () => {
    const fcP = new FeverController(true, 100);
    const fcG = new FeverController(true, 100);
    const fcGood = new FeverController(true, 100);
    for (let i = 0; i < 10; i++) {
      fcP.onJudge('P-GREAT', i * 50);
      fcG.onJudge('GREAT', i * 50);
      fcGood.onJudge('GOOD', i * 50);
    }
    expect(fcP.gauge).toBeGreaterThan(fcG.gauge);
    expect(fcG.gauge).toBeGreaterThan(fcGood.gauge);
  });
});

describe('GameEngine FEVER integration', () => {
  it('multiplies combo without altering accuracy, 1M score ceiling, or fullCombo honesty', () => {
    const chart = makeChart(50);
    const engOff = new GameEngine(chart, 'bm98-normal', 15, 'relaxed', false, false);
    const engOn = new GameEngine(chart, 'bm98-normal', 15, 'relaxed', false, true);

    // Hit first 40 notes perfectly (miss last 10 -> NOT a full combo!)
    for (let i = 0; i < 40; i++) {
      const n = chart.notes[i];
      engOff.handleLaneDown(n.lane, n.timeMs, n.timeMs);
      engOn.handleLaneDown(n.lane, n.timeMs, n.timeMs);
    }
    // Check that multiplied combo already exceeded totalJudgeUnits=50? Hit 48 with 2 misses to verify!
    for (let i = 40; i < 48; i++) {
      const n = chart.notes[i];
      engOff.handleLaneDown(n.lane, n.timeMs, n.timeMs);
      engOn.handleLaneDown(n.lane, n.timeMs, n.timeMs);
    }
    engOff.update(chart.durationMs, chart.durationMs, 0.016);
    engOn.update(chart.durationMs, chart.durationMs, 0.016);

    const resOff = engOff.buildResult();
    const resOn = engOn.buildResult();

    // Score and accuracy MUST be identical (fair for leaderboards & online versus)
    expect(resOn.score).toBe(resOff.score);
    expect(resOn.accuracy).toBe(resOff.accuracy);
    expect(resOn.exScore).toBe(resOff.exScore);

    // Combo is multiplied significantly above unmultiplied base combo
    expect(resOn.maxCombo).toBeGreaterThan(resOn.maxBaseCombo!);
    expect(resOn.maxBaseCombo).toBe(48);
    expect(resOn.maxCombo).toBeGreaterThan(resOn.totalNotes); // > 50!
    // Must STILL NOT count as Full Combo because 2 notes were missed!
    expect(resOn.fullCombo).toBe(false);
    expect(resOn.feverEnabled).toBe(true);
    expect((resOn.maxFeverLevel ?? 1)).toBeGreaterThanOrEqual(2);
    expect((resOn.feverTriggerCount ?? 0)).toBeGreaterThanOrEqual(1);
  });

  it('renders all 5 FEVER visual layers, level-up shockwave, break shatter, and horizontal bar with zero shadowBlur', () => {
    let shadowBlurWrites = 0;
    const noop = vi.fn();
    const ctx = {
      save: noop, restore: noop, beginPath: noop, closePath: noop, rect: noop, clip: noop,
      moveTo: noop, lineTo: noop, arc: noop, arcTo: noop, ellipse: noop, roundRect: noop,
      quadraticCurveTo: noop, bezierCurveTo: noop, setLineDash: noop, fill: noop, stroke: noop, clearRect: noop,
      fillRect: noop, strokeRect: noop, fillText: noop, strokeText: noop, drawImage: noop,
      translate: noop, scale: noop, setTransform: noop, rotate: noop,
      measureText: (txt: string) => ({ width: txt.length * 7 }),
      createLinearGradient: () => ({ addColorStop: noop }),
      createRadialGradient: () => ({ addColorStop: noop }),
      fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, font: '12px sans-serif',
      textAlign: 'left', textBaseline: 'alphabetic', globalAlpha: 1, lineJoin: 'miter',
    };
    Object.defineProperty(ctx, 'shadowBlur', {
      get: () => 0,
      set: () => { shadowBlurWrites++; },
    });

    const chart = makeChart(60);
    const engine = new GameEngine(chart, 'bm98-normal', 15, 'relaxed', false, true);
    const renderer = new CanvasRenderer();
    const settings = { ...DEFAULT_SETTINGS, feverEnabled: true, keyMode: '4k' as const };

    // Level 1 charging
    engine.handleLaneDown(0, 1000, 1000);
    renderer.render(ctx as unknown as CanvasRenderingContext2D, 402, 874, engine, settings, 1000, 1000, 0.016);

    // Force level 2 shockwave flash (120ms after level up)
    engine.fever.level = 2;
    engine.fever.gauge = 60;
    engine.fever.lastLevelUpMs = 2000;
    renderer.render(ctx as unknown as CanvasRenderingContext2D, 1366, 768, engine, settings, 2120, 2120, 0.016);

    // Force MAX FEVER x5 full effects
    engine.fever.level = 5;
    engine.fever.gauge = 100;
    engine.fever.lastLevelUpMs = 3000;
    renderer.render(ctx as unknown as CanvasRenderingContext2D, 402, 874, engine, settings, 3150, 3150, 0.016);
    renderer.render(ctx as unknown as CanvasRenderingContext2D, 1366, 768, engine, settings, 3800, 3800, 0.016);

    // Force MAX FEVER x5 sustained well AFTER level-up burst (lvlUpAge > 2000ms) across multiple beats
    engine.fever.level = 5;
    engine.fever.gauge = 100;
    engine.fever.lastLevelUpMs = 1000;
    const fillRectCallsBefore = noop.mock.calls.length;
    renderer.render(ctx as unknown as CanvasRenderingContext2D, 1366, 768, engine, settings, 3000, 3000, 0.016);
    renderer.render(ctx as unknown as CanvasRenderingContext2D, 1366, 768, engine, settings, 3250, 3250, 0.016);
    renderer.render(ctx as unknown as CanvasRenderingContext2D, 402, 874, engine, settings, 3400, 3400, 0.016);
    expect(noop.mock.calls.length).toBeGreaterThan(fillRectCallsBefore + 50);

    // Force break shatter effect
    engine.fever.level = 1;
    engine.fever.gauge = 0;
    engine.fever.lastBreakMs = 4000;
    renderer.render(ctx as unknown as CanvasRenderingContext2D, 402, 874, engine, settings, 4100, 4100, 0.016);

    expect(shadowBlurWrites).toBe(0);
  });
});
