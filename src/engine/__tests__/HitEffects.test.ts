import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadSettings, saveSettings } from '../../storage/SongLibraryDB';
import { DEFAULT_SETTINGS } from '../../types/game';
import { paintHitFrame } from '../HitArt';
import { HitEffectPainter } from '../HitEffectPainter';
import { EFFECT_GROUPS, getHitEffect, HIT_EFFECTS } from '../HitEffects';

afterEach(() => vi.unstubAllGlobals());

describe('Hit effects and player settings', () => {
  it('has 36 distinct designs plus the classic sparks and an off switch', () => {
    const ids = HIT_EFFECTS.map(effect => effect.id);
    expect(new Set(ids).size).toBe(38);
    expect(new Set(HIT_EFFECTS.map(effect => effect.name)).size).toBe(ids.length);
    expect(getHitEffect(DEFAULT_SETTINGS.hitEffect).id).toBe('classic');
    expect(getHitEffect('off').id).toBe('off');
    for (const group of EFFECT_GROUPS) {
      expect(HIT_EFFECTS.filter(effect => effect.group === group)).toHaveLength(6);
    }
  });

  it('loads old and invalid settings without losing the equipped note skin', () => {
    for (const value of [undefined, 42, null, [], '__proto__', 'constructor', 'unknown']) {
      vi.stubGlobal('localStorage', {
        getItem: () => JSON.stringify({ noteSkin: 'cat', hitEffect: value, hitIntensity: value }),
      });
      expect(loadSettings()).toMatchObject({ noteSkin: 'cat', hitEffect: 'classic', hitIntensity: 'normal' });
    }
  });

  it('persists styles and strengths independently from note skins, keys and mods', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key),
      setItem: (key: string, value: string) => store.set(key, value),
    });
    for (const { id } of HIT_EFFECTS) {
      for (const level of ['soft', 'normal', 'strong'] as const) {
        const settings = {
          ...DEFAULT_SETTINGS, hitEffect: id, hitIntensity: level,
          noteSkin: 'heart' as const, laneMod: 'mirror' as const,
        };
        saveSettings(settings);
        expect(loadSettings()).toEqual(settings);
      }
    }
  });
});

function mockCanvas() {
  const commands: unknown[] = [];
  const op = (name: string) => (...args: number[]) => {
    if (!args.every(Number.isFinite)) throw new Error('Invalid geometry');
    commands.push([name, ...args]);
  };
  const ctx = {
    globalAlpha: 1,
    beginPath: op('start'), closePath: op('close'), clip: op('clip'),
    save: op('save'), restore: op('restore'), rect: op('rect'), fillRect: op('fillRect'),
    ellipse: op('ellipse'), moveTo: op('moveTo'), lineTo: op('lineTo'), fill: op('fill'),
    stroke: op('stroke'), translate: op('translate'), scale: op('scale'), rotate: op('rotate'),
    drawImage: vi.fn(),
  };
  return { commands, ctx: ctx as unknown as CanvasRenderingContext2D };
}

describe('Hit animation frames', () => {
  it('animates distinct geometry for every design, not just different palettes', () => {
    const shapes = new Set<string>();
    for (const effect of HIT_EFFECTS) {
      const { commands, ctx } = mockCanvas();
      paintHitFrame(ctx, effect, .37);
      if (effect.id === 'off') {
        expect(commands).toHaveLength(0);
        continue;
      }
      const signature = JSON.stringify(commands);
      expect(shapes.has(signature), effect.name).toBe(false);
      shapes.add(signature);
      commands.length = 0;
      paintHitFrame(ctx, effect, .69);
      expect(JSON.stringify(commands), effect.name).not.toBe(signature);
      expect(ctx).not.toHaveProperty('shadowBlur');
    }
  });

  it('reuses a single cached animation across hits and chooses frames by elapsed time', () => {
    const sheet = mockCanvas();
    const createElement = vi.fn(() => ({ getContext: () => sheet.ctx }));
    vi.stubGlobal('document', { createElement });
    const painter = new HitEffectPainter(getHitEffect('butterfly'));
    const rendered = sheet.commands.length;
    const { ctx } = mockCanvas();
    for (const ms of [0, 120, 120, 320]) painter.draw(ctx, 64, 100, 40, ms, 'P-GREAT', 'normal');
    expect(createElement).toHaveBeenCalledOnce();
    expect(sheet.commands).toHaveLength(rendered);
    const calls = vi.mocked(ctx.drawImage).mock.calls;
    expect(calls).toHaveLength(4);
    expect(calls[1]).toEqual(calls[2]);
    expect(calls[1]).not.toEqual(calls[3]);
  });

  it('scales by intensity and timing grade, and stops when the animation expires', () => {
    const effect = getHitEffect('sakura');
    const painter = new HitEffectPainter(effect);
    const { ctx, commands } = mockCanvas();
    const soft = painter.draw(ctx, 20, 150, 46, 0, 'P-GREAT', 'soft');
    const normal = painter.draw(ctx, 20, 150, 46, 0, 'P-GREAT', 'normal');
    const strong = painter.draw(ctx, 20, 150, 46, 0, 'P-GREAT', 'strong');
    expect(soft).toBeLessThan(normal);
    expect(normal).toBeLessThan(strong);
    expect(painter.draw(ctx, 20, 150, 46, 0, 'GOOD', 'normal')).toBeLessThan(normal);
    commands.length = 0;
    for (const grade of ['BAD', 'POOR'] as const) {
      expect(painter.draw(ctx, 20, 150, 46, 0, grade, 'strong')).toBe(0);
    }
    expect(painter.draw(ctx, 20, 150, 46, effect.duration, 'GREAT', 'strong')).toBe(0);
    expect(commands).toHaveLength(0);
  });
});
