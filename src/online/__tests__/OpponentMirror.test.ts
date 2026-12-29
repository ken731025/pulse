import { describe, expect, it, vi } from 'vitest';
import type { PulseChart } from '../../types/chart';
import { DEFAULT_SETTINGS } from '../../types/game';
import { loadSettings } from '../../storage/SongLibraryDB';
import { drawOpponentArcadePanel } from '../../engine/OpponentPreviewRenderer';
import { buildPressedMask, OpponentMirror } from '../OpponentMirror';
import { PulseRoomCore } from '../PulseRoomCore';
import { validateClientMessage, type ServerMessage } from '../OnlineProtocol';

function makeSocket() {
  const sent: ServerMessage[] = [];
  return {
    sent,
    send: (raw: string) => sent.push(JSON.parse(raw) as ServerMessage),
    close: () => {},
  };
}

function makeChart(): PulseChart {
  return {
    id: 'opp-test',
    title: 'Duel',
    artist: 'PULSE',
    bpm: 140,
    durationMs: 30_000,
    offsetMs: 0,
    difficulty: 'HARD',
    level: 7,
    keyMode: '5k+s',
    sourceType: 'builtin',
    bpmEvents: [],
    bgmEvents: [],
    bgaEvents: [],
    notes: [
      { id: 'n1', lane: 1, timeMs: 1000 },
      { id: 'n2', lane: 2, timeMs: 1200, endTimeMs: 1600 },
      { id: 'n3', lane: 0, timeMs: 2000 },
    ],
  };
}

describe('2-player live opponent lane event gating', () => {
  it('defaults showOnlineOpponentView to false and preserves saved preference', () => {
    expect(DEFAULT_SETTINGS.showOnlineOpponentView).toBe(false);
    vi.stubGlobal('localStorage', {
      getItem: () => JSON.stringify({ showOnlineOpponentView: true }),
    });
    expect(loadSettings().showOnlineOpponentView).toBe(true);
    vi.unstubAllGlobals();
  });

  it('validates lane_event and pressedMask bounds cleanly', () => {
    expect(
      validateClientMessage({ type: 'lane_event', lane: 9, pressed: true, songMs: 500, grade: 'P-GREAT' })
    ).toMatchObject({ type: 'lane_event', lane: 5, pressed: true, songMs: 500, grade: 'P-GREAT' });
    expect(
      validateClientMessage({ type: 'progress', progress01: 0.5, score: 100, accuracy: 99, combo: 5, gauge: 50, failedOut: false, pressedMask: 99 })
    ).toMatchObject({ pressedMask: 63 });
  });

  it('relays lane_event in 2-player rooms and strictly drops it in 3+ player rooms', () => {
    const room2 = new PulseRoomCore('DUEL02', () => 1000);
    const a = makeSocket();
    const b = makeSocket();
    room2.handleMessage(a, { type: 'join', playerId: 'p1', name: 'P1' });
    room2.handleMessage(b, { type: 'join', playerId: 'p2', name: 'P2' });
    room2.handleMessage(a, { type: 'set_ready', ready: true });
    room2.handleMessage(b, { type: 'set_ready', ready: true });

    room2.handleMessage(a, { type: 'lane_event', lane: 1, pressed: true, songMs: 1000, noteId: 'n1', grade: 'P-GREAT' });
    expect(b.sent.some((m) => m.type === 'opponent_event' && m.data.noteId === 'n1')).toBe(true);
    expect(a.sent.some((m) => m.type === 'opponent_event')).toBe(false);

    // 3-player room must NOT relay lane_event at all
    const room3 = new PulseRoomCore('TRIO03', () => 1000);
    const s1 = makeSocket();
    const s2 = makeSocket();
    const s3 = makeSocket();
    room3.handleMessage(s1, { type: 'join', playerId: 'p1', name: 'P1' });
    room3.handleMessage(s2, { type: 'join', playerId: 'p2', name: 'P2' });
    room3.handleMessage(s3, { type: 'join', playerId: 'p3', name: 'P3' });
    room3.handleMessage(s1, { type: 'set_ready', ready: true });
    room3.handleMessage(s2, { type: 'set_ready', ready: true });
    room3.handleMessage(s3, { type: 'set_ready', ready: true });

    room3.handleMessage(s1, { type: 'lane_event', lane: 1, pressed: true, songMs: 1000, noteId: 'n1', grade: 'P-GREAT' });
    expect(s2.sent.some((m) => m.type === 'opponent_event')).toBe(false);
    expect(s3.sent.some((m) => m.type === 'opponent_event')).toBe(false);
  });
});

describe('OpponentMirror and OpponentPreviewRenderer', () => {
  it('applies exact note hits, hold state, self-healing pressedMask and renders with zero shadowBlur', () => {
    const mirror = new OpponentMirror(makeChart(), 'RIVAL', '#fb7185');
    mirror.applyLaneEvent({ playerId: 'p2', lane: 1, pressed: true, songMs: 1000, noteId: 'n1', grade: 'P-GREAT' }, 100);
    expect(mirror.notes[0].state).toBe('hit');
    expect(mirror.lanePressed[1]).toBe(true);

    mirror.applyLaneEvent({ playerId: 'p2', lane: 2, pressed: true, songMs: 1200, noteId: 'n2', grade: 'GREAT' }, 200);
    expect(mirror.notes[1].state).toBe('holding');

    // Self-heal stuck beam via pressedMask
    const mask = buildPressedMask([false, false, true, false, false, false]);
    expect(mask).toBe(4);
    mirror.applyPressedMask(mask);
    expect(mirror.lanePressed[1]).toBe(false);
    expect(mirror.lanePressed[2]).toBe(true);

    mirror.sweepMissed(2500);
    expect(mirror.notes[2].state).toBe('missed');

    let shadowBlurWrites = 0;
    const noop = vi.fn();
    const ctx = {
      save: noop, restore: noop, beginPath: noop, rect: noop, clip: noop,
      moveTo: noop, lineTo: noop, arc: noop, fill: noop, stroke: noop,
      fillRect: noop, strokeRect: noop, fillText: noop,
      fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, font: '12px sans-serif',
      textAlign: 'left', textBaseline: 'alphabetic', globalAlpha: 1,
    };
    Object.defineProperty(ctx, 'shadowBlur', { get: () => 0, set: () => { shadowBlurWrites++; } });

    drawOpponentArcadePanel(ctx as unknown as CanvasRenderingContext2D, mirror, { x: 800, y: 50, w: 220, h: 520, compact: false }, 1200, 220, 2.4, true, 'right');
    drawOpponentArcadePanel(ctx as unknown as CanvasRenderingContext2D, mirror, { x: 280, y: 60, w: 94, h: 148, compact: true }, 1200, 220, 2.4, true, 'right');
    expect(shadowBlurWrites).toBe(0);
  });
});
