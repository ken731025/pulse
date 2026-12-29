import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadSettings, saveSettings } from '../../storage/SongLibraryDB';
import { DEFAULT_SETTINGS } from '../../types/game';
import { paintNoteArt } from '../NoteArt';
import { NotePainter } from '../NotePainter';
import { DEFAULT_NOTE_SKIN, getNoteSkin, NOTE_SKINS, SKIN_GROUPS } from '../NoteSkins';

afterEach(() => vi.unstubAllGlobals());

describe('Note skin catalog and preferences', () => {
  it('has a stable default, distinct IDs and at least six options per collection', () => {
    expect(getNoteSkin(DEFAULT_SETTINGS.noteSkin)).toBe(DEFAULT_NOTE_SKIN);
    expect(DEFAULT_NOTE_SKIN.id).toBe('classic');
    expect(new Set(NOTE_SKINS.map(s => s.id)).size).toBe(NOTE_SKINS.length);
    expect(new Set(NOTE_SKINS.map(s => s.name)).size).toBe(NOTE_SKINS.length);
    for (const group of SKIN_GROUPS) {
      expect(NOTE_SKINS.filter(s => s.group === group).length).toBeGreaterThanOrEqual(6);
    }
    for (const item of NOTE_SKINS) {
      expect(new Set(Object.values(item.colors)).size).toBe(4);
      expect(getNoteSkin(item.id)).toBe(item);
    }
  });

  it('round-trips every skin without changing other player preferences', () => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
    });
    for (const item of NOTE_SKINS) {
      const settings = { ...DEFAULT_SETTINGS, noteSkin: item.id, hiSpeed: 3.8, laneMod: 'mirror' as const };
      saveSettings(settings);
      expect(loadSettings()).toEqual(settings);
    }
  });

  it('preserves old saves and rejects unavailable, malformed and inherited names', () => {
    for (const noteSkin of [undefined, null, 10, {}, ['volt'], 'deleted-skin', '__proto__', 'toString']) {
      vi.stubGlobal('localStorage', {
        getItem: () => JSON.stringify({ noteSkin, hiSpeed: 3.5, scratchSide: 'left' }),
      });
      expect(loadSettings()).toMatchObject({ noteSkin: 'classic', hiSpeed: 3.5, scratchSide: 'left' });
    }
  });
});

describe('Note skin art', () => {
  it('each design draws distinct geometry even with identical colors', () => {
    const signatures = new Set<string>();
    for (const skin of NOTE_SKINS) {
      if (skin.id === 'classic') continue;
      const commands: unknown[] = [];
      const trace = (op: string) => (...args: number[]) => {
        expect(args.every(Number.isFinite)).toBe(true);
        commands.push([op, ...args]);
      };
      const ctx = {
        beginPath() {}, closePath() {}, fill() {},
        moveTo: trace('move'), lineTo: trace('line'),
        fillRect: trace('rect'), ellipse: trace('ellipse'),
      } as unknown as CanvasRenderingContext2D;
      paintNoteArt(ctx, skin.id, '#ffffff');
      expect(commands.length).toBeGreaterThan(0);
      const signature = JSON.stringify(commands);
      expect(signatures.has(signature), skin.name).toBe(false);
      signatures.add(signature);
    }
  });

  it('rasterizes the four roles once and draws one sprite per head across frames', () => {
    const setTransform = vi.fn();
    const sheet = { getContext: () => ({ setTransform, fillRect: vi.fn() }) };
    const createElement = vi.fn(() => sheet);
    vi.stubGlobal('document', { createElement });
    const painter = new NotePainter(getNoteSkin('frame'));
    const drawImage = vi.fn();
    const ctx = { drawImage, fillRect: vi.fn() } as unknown as CanvasRenderingContext2D;
    for (let i = 0; i < 120; i++) {
      for (const role of ['main', 'accent', 'scratch', 'gold'] as const) {
        painter.head(ctx, role, 'wide', 10, i, 42, 15);
      }
    }
    expect(createElement).toHaveBeenCalledTimes(1);
    expect(setTransform).toHaveBeenCalledTimes(4);
    expect(drawImage).toHaveBeenCalledTimes(480);
    expect(new Set(drawImage.mock.calls.map(call => call[2])).size).toBe(4);
    expect(drawImage.mock.calls.at(-1)?.slice(-4)).toEqual([10, 119, 42, 15]);
  });

  it('dims missed holds and leaves the caller’s opacity unchanged', () => {
    const painter = new NotePainter(getNoteSkin('volt'));
    const alphas: number[] = [];
    const ctx = {
      globalAlpha: .75,
      fillRect: () => alphas.push(ctx.globalAlpha),
    } as unknown as CanvasRenderingContext2D;
    painter.hold(ctx, 'scratch', 'classic', 10, 20, 30, 60, true);
    expect(alphas.length).toBeGreaterThan(0);
    expect(Math.max(...alphas)).toBeLessThan(.75);
    expect(ctx.globalAlpha).toBe(.75);
  });

  it('keeps pictorial notes centered and readable across extra-wide tablet lanes', () => {
    const painter = new NotePainter(getNoteSkin('orbit'));
    const ctx = {
      save: vi.fn(), restore: vi.fn(), fillRect: vi.fn(), translate: vi.fn(), scale: vi.fn(),
      beginPath: vi.fn(), ellipse: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), closePath: vi.fn(), fill: vi.fn(),
    };
    painter.head(ctx as unknown as CanvasRenderingContext2D, 'main', 'wide', 10, 50, 220, 16);
    expect(ctx.translate).toHaveBeenCalledWith(80, 50);
    expect(ctx.scale).toHaveBeenCalledWith(80 / 96, 16 / 28);
    expect(ctx.fillRect.mock.calls.map(([x, , w]) => [x, w])).toEqual([[10, 70], [160, 70]]);
  });
});
