import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadSettings, saveSettings } from '../../storage/SongLibraryDB';
import type { PulseChart } from '../../types/chart';
import { DEFAULT_KEY_BINDINGS_FLAT, DEFAULT_SETTINGS } from '../../types/game';
import {
  drawClassicKeyDeck,
  drawLiveTimingBar,
  drawTouchKeyDeck,
  drawVersusKeyCap,
} from '../CanvasKeyDeck';
import { GameEngine } from '../GameEngine';
import { getHitEffect } from '../HitEffects';
import { drawLaneGroupSurface } from '../LanePainter';
import { getLaneSkin } from '../LaneSkins';
import { getNoteSkin } from '../NoteSkins';
import {
  clampLaneOpacity,
  clampPatternOpacity,
  loadFavoritePresets,
  sanitizePreset,
  saveFavoritePresets,
  THEME_PRESETS,
} from '../ThemePresets';

afterEach(() => vi.unstubAllGlobals());

function makeCtx() {
  let shadowBlurWrites = 0;
  const noop = vi.fn();
  const ctx = {
    save: noop,
    restore: noop,
    translate: noop,
    rotate: noop,
    scale: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    arc: noop,
    ellipse: noop,
    rect: noop,
    clip: noop,
    fillRect: noop,
    strokeRect: noop,
    fill: noop,
    stroke: noop,
    fillText: noop,
    createLinearGradient: () => ({ addColorStop: noop }),
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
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
    getShadowBlurWrites: () => shadowBlurWrites,
  };
}

function makeChart(): PulseChart {
  return {
    id: 'tb-chart',
    title: 'Timing Test',
    artist: 'PULSE',
    bpm: 120,
    durationMs: 30_000,
    offsetMs: 0,
    difficulty: 'NORMAL',
    level: 5,
    keyMode: '5k+s',
    sourceType: 'builtin',
    bpmEvents: [],
    bgmEvents: [],
    bgaEvents: [],
    notes: [
      { id: 'n1', lane: 1, timeMs: 1000 },
      { id: 'n2', lane: 2, timeMs: 1500 },
      { id: 'n3', lane: 3, timeMs: 2000 },
    ],
  };
}

describe('Theme presets and favorite combos', () => {
  it('has 8 unique valid presets matching real note, lane and hit effect IDs', () => {
    expect(THEME_PRESETS.length).toBeGreaterThanOrEqual(8);
    expect(new Set(THEME_PRESETS.map((p) => p.id)).size).toBe(THEME_PRESETS.length);
    expect(new Set(THEME_PRESETS.map((p) => p.name)).size).toBe(THEME_PRESETS.length);
    for (const p of THEME_PRESETS) {
      expect(getNoteSkin(p.noteSkin).id).toBe(p.noteSkin);
      expect(getLaneSkin(p.laneSkin).id).toBe(p.laneSkin);
      expect(getHitEffect(p.hitEffect).id).toBe(p.hitEffect);
    }
  });

  it('sanitizes, caps and round-trips favorite presets safely', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    });
    expect(sanitizePreset(null)).toBeNull();
    expect(sanitizePreset({ id: '', name: 'Bad' })).toBeNull();
    const cleaned = sanitizePreset({
      id: 'my-1',
      name: '  櫻花賽博  ',
      noteSkin: 'unknown-note',
      laneSkin: 'sakura-night',
      hitEffect: 'sakura',
      hitIntensity: 'wild',
      laneOpacity: 5,
      lanePatternOpacity: -2,
    });
    expect(cleaned).toMatchObject({
      id: 'my-1',
      name: '櫻花賽博',
      noteSkin: 'classic',
      laneSkin: 'sakura-night',
      hitEffect: 'sakura',
      hitIntensity: 'normal',
      laneOpacity: 0.96,
      lanePatternOpacity: 0,
    });

    const many = Array.from({ length: 15 }, (_, i) => ({
      ...THEME_PRESETS[0],
      id: `fav-${i}`,
      name: `Fav ${i}`,
    }));
    saveFavoritePresets(many);
    expect(loadFavoritePresets()).toHaveLength(12);
  });

  it('persists lanePatternOpacity and showTimingBar while preserving legacy defaults', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    });
    expect(clampPatternOpacity(undefined)).toBe(1);
    expect(clampLaneOpacity(undefined)).toBe(0.78);
    store.set('pulse_bm98_settings_v2', JSON.stringify({ hiSpeed: 3.4 }));
    expect(loadSettings()).toMatchObject({
      lanePatternOpacity: 1,
      showTimingBar: true,
      hiSpeed: 3.4,
    });
    const next = { ...DEFAULT_SETTINGS, lanePatternOpacity: 0.35, showTimingBar: false };
    saveSettings(next);
    expect(loadSettings()).toMatchObject({ lanePatternOpacity: 0.35, showTimingBar: false });
  });
});

describe('Themed key deck, pattern opacity and live timing bar', () => {
  it('draws classic, touch and versus key decks with themed colors and zero shadowBlur', () => {
    const chart = makeChart();
    const engine = new GameEngine(chart);
    engine.lanePressed[1] = true;
    engine.lanePressed[0] = true;
    engine.laneFlashTime[1] = 1000;
    const layout = {
      lanes: [
        { lane: 1, x: 20, width: 42, isScratch: false, isBlueKey: false, side: 'left' as const },
        { lane: 2, x: 62, width: 42, isScratch: false, isBlueKey: true, side: 'left' as const },
        { lane: 0, x: 104, width: 58, isScratch: true, isBlueKey: false, side: 'left' as const },
      ],
      groups: [{ x: 20, w: 142, side: 'left' as const }],
      judgeY: 500,
      trackTop: 60,
      keyDeckHeight: 96,
    };

    for (const id of ['classic', 'sakura-night', 'gold-vip', 'cyber-grid'] as const) {
      const skin = getLaneSkin(id);
      const { ctx, getShadowBlurWrites } = makeCtx();
      drawClassicKeyDeck(ctx, layout, engine, DEFAULT_KEY_BINDINGS_FLAT, 1020, skin, () => ({
        addColorStop: vi.fn(),
      }) as unknown as CanvasGradient);
      drawTouchKeyDeck(ctx, layout, engine, 1020, skin);
      drawVersusKeyCap(ctx, layout.lanes[1], 504, 70, true, 'S', 'P1', '#38bdf8', skin);
      expect(getShadowBlurWrites(), id).toBe(0);
    }
  });

  it('tracks recent deltas and renders the live timing bar with zero shadowBlur', () => {
    const engine = new GameEngine(makeChart());
    engine.handleLaneDown(1, 988, 988); // -12ms FAST
    engine.handleLaneDown(2, 1518, 1518); // +18ms SLOW
    engine.handleLaneDown(3, 2002, 2002); // +2ms PERFECT
    const deltas = engine.getRecentTimingDeltas(20);
    expect(deltas).toEqual([-12, 18, 2]);
    const { ctx, getShadowBlurWrites } = makeCtx();
    drawLiveTimingBar(ctx, 200, 480, 160, deltas, engine.windows.PGREAT, engine.windows.MISS);
    expect(getShadowBlurWrites()).toBe(0);
    expect(ctx.fillRect).toHaveBeenCalled();
  });

  it('skips decorative pattern strokes when lanePatternOpacity is 0 and restores globalAlpha otherwise', () => {
    const skin = getLaneSkin('cyber-grid');
    const lanes = [
      { x: 0, width: 48, isScratch: false, isBlueKey: false, side: 'left' as const },
      { x: 48, width: 48, isScratch: false, isBlueKey: true, side: 'left' as const },
    ];
    const zero = makeCtx();
    drawLaneGroupSurface(zero.ctx, skin, { x: 0, w: 96, side: 'left' }, lanes, 0, 200, 240, 0.85, false, 0);
    const half = makeCtx();
    half.ctx.globalAlpha = 0.8;
    drawLaneGroupSurface(half.ctx, skin, { x: 0, w: 96, side: 'left' }, lanes, 0, 200, 240, 0.85, false, 0.5);
    expect(half.ctx.globalAlpha).toBe(0.8);
    expect(vi.mocked(half.ctx.moveTo).mock.calls.length).toBeGreaterThan(
      vi.mocked(zero.ctx.moveTo).mock.calls.length
    );
  });
});
