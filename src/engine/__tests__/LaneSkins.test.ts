import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadSettings, saveSettings } from '../../storage/SongLibraryDB';
import { DEFAULT_SETTINGS } from '../../types/game';
import { paintLanePattern } from '../LaneArt';
import { drawLaneGroupSurface, drawLaneJudgeBar, drawLaneSample, type LaneColumnLike } from '../LanePainter';
import { DEFAULT_LANE_SKIN, getLaneSkin, LANE_GROUPS, LANE_SKINS, type LanePalette } from '../LaneSkins';

afterEach(() => vi.unstubAllGlobals());

function createTraceCtx() {
  const commands: unknown[] = [];
  let shadowBlurWrites = 0;
  const trace = (op: string) => (...args: number[]) => {
    for (const arg of args) {
      if (typeof arg === 'number' && !Number.isFinite(arg)) {
        throw new Error(`Non-finite arg in ${op}: ${arg}`);
      }
    }
    commands.push([op, ...args]);
  };
  const ctx = {
    save: () => commands.push(['save']),
    restore: () => commands.push(['restore']),
    translate: trace('translate'),
    rotate: trace('rotate'),
    scale: trace('scale'),
    beginPath: () => commands.push(['beginPath']),
    closePath: () => commands.push(['closePath']),
    rect: trace('rect'),
    clip: () => commands.push(['clip']),
    clearRect: trace('clearRect'),
    fillRect: trace('fillRect'),
    strokeRect: trace('strokeRect'),
    moveTo: trace('moveTo'),
    lineTo: trace('lineTo'),
    quadraticCurveTo: trace('quad'),
    arc: trace('arc'),
    ellipse: trace('ellipse'),
    fill: () => commands.push(['fill']),
    stroke: () => commands.push(['stroke']),
    createLinearGradient: () => ({ addColorStop: () => {} }),
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
  };
  Object.defineProperty(ctx, 'shadowBlur', {
    get: () => 0,
    set: () => {
      shadowBlurWrites++;
    },
  });
  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    commands,
    getShadowBlurWrites: () => shadowBlurWrites,
  };
}

describe('Lane skin catalog and player preferences', () => {
  it('has 36 distinct skins plus the classic arcade default (37 total)', () => {
    expect(LANE_SKINS).toHaveLength(37);
    expect(DEFAULT_LANE_SKIN.id).toBe('classic');
    expect(getLaneSkin(DEFAULT_SETTINGS.laneSkin)).toBe(DEFAULT_LANE_SKIN);
    expect(new Set(LANE_SKINS.map((s) => s.id)).size).toBe(LANE_SKINS.length);
    expect(new Set(LANE_SKINS.map((s) => s.name)).size).toBe(LANE_SKINS.length);
    for (const group of LANE_GROUPS) {
      expect(LANE_SKINS.filter((s) => s.group === group)).toHaveLength(6);
    }
    for (const item of LANE_SKINS) {
      expect(getLaneSkin(item.id)).toBe(item);
      expect(item.colors.beamMain.split(',').map((v) => Number(v.trim()))).toHaveLength(3);
      expect(item.colors.beamAccent.split(',').map((v) => Number(v.trim()))).toHaveLength(3);
      expect(item.colors.beamScratch.split(',').map((v) => Number(v.trim()))).toHaveLength(3);
    }
  });

  it('round-trips every lane skin without altering note skin, hit effect or gameplay mods', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    });
    for (const item of LANE_SKINS) {
      const settings = {
        ...DEFAULT_SETTINGS,
        laneSkin: item.id,
        noteSkin: 'orbit' as const,
        hitEffect: 'sakura' as const,
        hiSpeed: 3.6,
        laneOpacity: 0.84,
      };
      saveSettings(settings);
      expect(loadSettings()).toEqual(settings);
    }
  });

  it('loads legacy saves and falls back safely on malformed or prototype-polluting values', () => {
    for (const laneSkin of [undefined, null, 123, {}, ['cyber-grid'], 'removed', '__proto__', 'toString']) {
      vi.stubGlobal('localStorage', {
        getItem: () => JSON.stringify({ noteSkin: 'cat', hitEffect: 'arc', laneSkin, hiSpeed: 3.2 }),
      });
      expect(loadSettings()).toMatchObject({
        laneSkin: 'classic',
        noteSkin: 'cat',
        hitEffect: 'arc',
        hiSpeed: 3.2,
      });
    }
  });
});

describe('Lane skin procedural art and painter', () => {
  it('draws unique pattern geometry for every non-classic skin even with identical colors', () => {
    const flatPalette: LanePalette = {
      bg: '#050812',
      accentBg: '#38bdf8',
      scratchBg: '#f43f5e',
      border: '#38bdf8',
      borderInner: '#334155',
      divider: '#334155',
      scratchDivider: '#94a3b8',
      judgeGlow: '#38bdf8',
      judgeMain: '#38bdf8',
      judgeCore: '#ffffff',
      measureLine: '#ffffff',
      beatLine: '#64748b',
      beamMain: '255, 255, 255',
      beamAccent: '255, 255, 255',
      beamScratch: '255, 255, 255',
      pattern: '#ffffff',
      patternAlt: '#cccccc',
    };
    const signatures = new Set<string>();
    for (const skin of LANE_SKINS) {
      const { ctx, commands, getShadowBlurWrites } = createTraceCtx();
      paintLanePattern(ctx, skin.id, flatPalette, 10, 20, 220, 360);
      expect(getShadowBlurWrites(), skin.name).toBe(0);
      if (skin.id === 'classic') {
        expect(commands).toHaveLength(0);
        continue;
      }
      expect(commands.length, skin.name).toBeGreaterThan(2);
      const sig = JSON.stringify(commands);
      expect(signatures.has(sig), `Duplicate pattern geometry: ${skin.name}`).toBe(false);
      signatures.add(sig);
    }
  });

  it('renders surface, judge bar and sample thumbnails cleanly with zero shadowBlur', () => {
    const lanes: LaneColumnLike[] = [
      { x: 0, width: 48, isScratch: false, isBlueKey: false, side: 'left' },
      { x: 48, width: 48, isScratch: false, isBlueKey: true, side: 'left' },
      { x: 96, width: 48, isScratch: false, isBlueKey: true, side: 'left' },
      { x: 144, width: 64, isScratch: true, isBlueKey: false, side: 'left' },
    ];
    for (const skin of LANE_SKINS) {
      const { ctx, commands, getShadowBlurWrites } = createTraceCtx();
      drawLaneGroupSurface(ctx, skin, { x: 0, w: 208, side: 'left' }, lanes, 40, 300, 380, 0.8, false);
      drawLaneJudgeBar(ctx, skin, 0, 208, 340, false, 'normal');
      drawLaneSample(ctx, skin, 96, 68);
      expect(commands.length, skin.name).toBeGreaterThan(0);
      expect(getShadowBlurWrites(), skin.name).toBe(0);
    }
  });
});
