import { describe, expect, it, vi } from 'vitest';
import type { PulseChart } from '../../types/chart';
import { DEFAULT_SETTINGS } from '../../types/game';
import { loadSettings } from '../../storage/SongLibraryDB';
import { applyLaneModifier } from '../../engine/ChartModifiers';
import { GameEngine } from '../../engine/GameEngine';
import { drawOpponentArcadePanel } from '../../engine/OpponentPreviewRenderer';
import {
  buildPressedMask,
  OPPONENT_SYNC_BUFFER_MS,
  OpponentMirror,
} from '../OpponentMirror';
import { PulseRoomCore } from '../PulseRoomCore';
import { validateClientMessage, validateServerMessage, type ServerMessage } from '../OnlineProtocol';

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
      { id: 'n4', lane: 4, timeMs: 2400 },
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

  it('validates lane_event, progress songMs, and pressedMask bounds cleanly', () => {
    expect(
      validateClientMessage({ type: 'lane_event', lane: 9, pressed: true, songMs: 500, grade: 'P-GREAT' })
    ).toMatchObject({ type: 'lane_event', lane: 5, pressed: true, songMs: 500, grade: 'P-GREAT' });
    expect(
      validateClientMessage({
        type: 'progress',
        progress01: 0.5,
        songMs: 1234.6,
        score: 100,
        accuracy: 99,
        combo: 5,
        gauge: 50,
        failedOut: false,
        pressedMask: 99,
      })
    ).toMatchObject({ songMs: 1235, pressedMask: 63 });
    expect(
      validateServerMessage({
        type: 'player_progress',
        data: {
          playerId: 'p2',
          progress01: 0.25,
          songMs: -500,
          score: 500,
          accuracy: 100,
          combo: 2,
          gauge: 30,
          failedOut: false,
          updatedAtMs: 5000,
        },
      })
    ).toMatchObject({
      type: 'player_progress',
      data: { playerId: 'p2', songMs: -500 },
    });
  });

  it('relays lane_event and progress songMs in 2-player rooms and drops lane_event in 3+ player rooms', () => {
    const room2 = new PulseRoomCore('DUEL02', () => 1000);
    const a = makeSocket();
    const b = makeSocket();
    room2.handleMessage(a, { type: 'join', playerId: 'p1', name: 'P1' });
    room2.handleMessage(b, { type: 'join', playerId: 'p2', name: 'P2' });
    room2.handleMessage(a, { type: 'set_ready', ready: true });
    room2.handleMessage(b, { type: 'set_ready', ready: true });

    room2.handleMessage(a, { type: 'progress', progress01: 0.1, songMs: 1500, score: 1000, accuracy: 100, combo: 1, gauge: 25, failedOut: false, pressedMask: 2 });
    expect(b.sent.some((m) => m.type === 'player_progress' && m.data.songMs === 1500)).toBe(true);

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

describe('OpponentMirror independent clock, buffer queue, and lane sync', () => {
  it('uses 100ms default buffer to lock queued lane events to opponent renderSongMs', () => {
    expect(OPPONENT_SYNC_BUFFER_MS).toBe(100);
    const mirror = new OpponentMirror(makeChart(), 'RIVAL', '#fb7185');

    // Anchor clock from opponent progress when local player is far ahead (+500ms skew)
    mirror.applyProgress({
      playerId: 'p2',
      progress01: 0.03,
      songMs: 920,
      score: 0,
      accuracy: 100,
      combo: 0,
      gauge: 20,
      failedOut: false,
      updatedAtMs: 1000,
    }, 40); // estimated = 960, render = 860

    expect(mirror.getRenderSongMs(1500)).toBe(860);

    // Hit event arrives early relative to buffered render clock (1000 > 860)
    mirror.applyLaneEvent(
      { playerId: 'p2', lane: 1, pressed: true, songMs: 1000, noteId: 'n1', grade: 'P-GREAT' },
      1000,
      40
    );
    expect(mirror.notes[0].state).toBe('pending');
    expect(mirror.pendingEventCount).toBe(1);

    // Advance 120ms -> render still just before 1000ms
    const t1 = mirror.advance(0.1, 1100, 1600);
    expect(t1).toBeLessThan(1000);
    expect(mirror.notes[0].state).toBe('pending');

    // Advance past 1000ms -> event fires at exact aligned song time
    const t2 = mirror.advance(0.06, 1160, 1660);
    expect(t2).toBeGreaterThanOrEqual(1000);
    expect(mirror.notes[0].state).toBe('hit');
    expect(mirror.lanePressed[1]).toBe(true);
    expect(mirror.pendingEventCount).toBe(0);
  });

  it('tracks independent clock against ±500ms local drift and handles late jitter packets', () => {
    const mirror = new OpponentMirror(makeChart(), 'RIVAL', '#fb7185', 100);
    // Opponent starts at 1000ms while local is at 500ms
    mirror.applyProgress({
      playerId: 'p2',
      progress01: 0.03,
      songMs: 1000,
      score: 0,
      accuracy: 100,
      combo: 0,
      gauge: 20,
      failedOut: false,
      updatedAtMs: 1000,
    }, 60); // est = 1060, render = 960
    expect(mirror.getRenderSongMs(500)).toBe(960);

    // Advance to render = 1060ms; a jitter-delayed event from 1000ms commits immediately
    mirror.advance(0.1, 1100, 600);
    expect(mirror.getRenderSongMs(600)).toBe(1060);
    mirror.applyLaneEvent(
      { playerId: 'p2', lane: 1, pressed: true, songMs: 1000, noteId: 'n1', grade: 'GREAT' },
      1100,
      100
    );
    expect(mirror.notes[0].state).toBe('hit');
    expect(mirror.pendingEventCount).toBe(0);
  });

  it('handles full long-note lifecycle from GameEngine (down -> holding -> auto-complete / release)', () => {
    const chart = makeChart();
    const engine = new GameEngine(chart, 'bm98-normal', 15, 'relaxed', false);
    const mirror = new OpponentMirror(chart, 'RIVAL', '#fb7185', 0);

    // Press long note n2 (lane 2, 1200..1600)
    const down = engine.handleLaneDown(2, 1200, 100);
    expect(down.noteId).toBe('n2');
    expect(engine.lastJudgedNoteId).toBe('n2');
    mirror.applyLaneEvent(
      { playerId: 'p2', lane: 2, pressed: true, songMs: 1200, noteId: down.noteId, grade: down.judged?.grade },
      100
    );
    expect(mirror.notes[1].state).toBe('holding');

    // Auto-complete at tail end emits noteId + isLongEnd
    engine.update(1605, 505, 0.016);
    const autoEnd = engine.autoJudgeEvents.find((e) => e.noteId === 'n2' && e.isLongEnd);
    expect(autoEnd).toBeDefined();
    mirror.applyLaneEvent(
      { playerId: 'p2', lane: autoEnd!.lane, pressed: false, songMs: 1605, noteId: autoEnd!.noteId, grade: autoEnd!.grade, isLongEnd: true },
      505
    );
    expect(mirror.notes[1].state).toBe('hit');
    expect(mirror.lanePressed[2]).toBe(false);

    // Missed note n3 produces POOR with noteId
    engine.update(2250, 1150, 0.016);
    const autoMiss = engine.autoJudgeEvents.find((e) => e.noteId === 'n3' && e.grade === 'POOR');
    expect(autoMiss).toBeDefined();
    mirror.applyLaneEvent(
      { playerId: 'p2', lane: autoMiss!.lane, pressed: false, songMs: 2250, noteId: autoMiss!.noteId, grade: 'POOR' },
      1150
    );
    expect(mirror.notes[2].state).toBe('missed');

    // Early release of a long note sets lastJudgedNoteId
    const engine2 = new GameEngine(chart, 'bm98-normal', 15, 'relaxed', false);
    engine2.handleLaneDown(2, 1200, 100);
    const earlyUp = engine2.handleLaneUp(2, 1300, 200);
    expect(earlyUp?.grade).toBe('BAD');
    expect(engine2.lastJudgedNoteId).toBe('n2');
  });

  it('maps mirror/random pressedMask back to original lanes and renders zero shadowBlur', () => {
    const chart = makeChart();
    const mirrored = applyLaneModifier(chart, 'mirror');
    expect(mirrored.chart.notes[0].lane).toBe(5); // 1 -> 5 under 5K+S mirror
    const reverseMirror = new Map<number, number>([
      [0, 0],
      [5, 1],
      [4, 2],
      [3, 3],
      [2, 4],
      [1, 5],
    ]);
    // Opponent pressed lane 5 (mirrored lane 1) -> mask encodes original lane 1 (bit 1 = 2)
    expect(buildPressedMask([false, false, false, false, false, true], reverseMirror)).toBe(2);

    const mirror = new OpponentMirror(chart, 'RIVAL', '#fb7185', 0);
    mirror.applyLaneEvent({ playerId: 'p2', lane: 1, pressed: true, songMs: 1000, noteId: 'n1', grade: 'P-GREAT' }, 100);
    expect(mirror.notes[0].state).toBe('hit');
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
