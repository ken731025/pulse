import { describe, expect, it, vi } from 'vitest';
import { PulseRoomCore } from '../PulseRoomCore';
import {
  DISCONNECT_TIMEOUT_MS,
  MAX_ROOM_PLAYERS,
  generateRoomCode,
  normalizeRoomCode,
  rankStandings,
  validateClientMessage,
  validateServerMessage,
  type ClientMessage,
  type ServerMessage,
} from '../OnlineProtocol';
import { OnlineSession } from '../OnlineSession';
import type { OnlineTransport, TransportStatus } from '../OnlineTransport';

function createMockSocket() {
  const sent: ServerMessage[] = [];
  let closed = false;
  return {
    sent,
    isClosed: () => closed,
    send: (raw: string) => {
      sent.push(JSON.parse(raw) as ServerMessage);
    },
    close: () => {
      closed = true;
    },
  };
}

class LoopbackTransport implements OnlineTransport {
  public readonly roomCode: string;
  private msgListeners = new Set<(m: ServerMessage) => void>();
  private statusListeners = new Set<(s: TransportStatus, d?: string) => void>();
  private readonly room: PulseRoomCore;
  public readonly sent: ClientMessage[] = [];
  private readonly socket = {
    send: (raw: string) => {
      const msg = JSON.parse(raw) as ServerMessage;
      for (const cb of this.msgListeners) cb(msg);
    },
    close: () => {
      for (const cb of this.statusListeners) cb('closed');
    },
  };

  constructor(room: PulseRoomCore) {
    this.room = room;
    this.roomCode = room.roomCode;
  }

  public async connect(): Promise<void> {
    for (const cb of this.statusListeners) cb('connected');
  }

  public send(msg: ClientMessage): void {
    this.sent.push(msg);
    this.room.handleRawMessage(this.socket, JSON.stringify(msg));
  }

  public onMessage(cb: (m: ServerMessage) => void): () => void {
    this.msgListeners.add(cb);
    return () => this.msgListeners.delete(cb);
  }

  public onStatus(cb: (s: TransportStatus, d?: string) => void): () => void {
    this.statusListeners.add(cb);
    return () => this.statusListeners.delete(cb);
  }

  public close(): void {
    this.room.handleDisconnect(this.socket);
    for (const cb of this.statusListeners) cb('closed');
  }
}

describe('OnlineProtocol validation and ranking', () => {
  it('generates and normalizes valid room codes', () => {
    const code = generateRoomCode();
    expect(code).toMatch(/^[A-Z2-9]{6}$/);
    expect(normalizeRoomCode(' ab-c 1234 ')).toBe('ABC123');
  });

  it('clamps out-of-range progress/finish values and rejects malformed payloads', () => {
    expect(validateClientMessage(null)).toBeNull();
    expect(validateClientMessage({ type: 'hack' })).toBeNull();
    const prog = validateClientMessage({
      type: 'progress',
      progress01: 2,
      score: 9_999_999,
      accuracy: -5,
      combo: 999_999,
      gauge: 150,
      failedOut: false,
    });
    expect(prog).toMatchObject({
      type: 'progress',
      progress01: 1,
      score: 1_000_000,
      accuracy: 0,
      combo: 100_000,
      gauge: 100,
    });
    expect(validateServerMessage({ type: 'pong', clientTimeMs: 10, serverTimeMs: 20 })).toMatchObject({
      type: 'pong',
      clientTimeMs: 10,
      serverTimeMs: 20,
    });
  });

  it('ranks players accurately and shares placement on exact score+accuracy ties', () => {
    const ranked = rankStandings([
      { playerId: 'c', name: 'C', color: '#fff', score: 800000, accuracy: 92, maxCombo: 100, rank: 'A', cleared: true, failedOut: false },
      { playerId: 'a', name: 'A', color: '#fff', score: 950000, accuracy: 98.5, maxCombo: 300, rank: 'AAA', cleared: true, failedOut: false },
      { playerId: 'b', name: 'B', color: '#fff', score: 950000, accuracy: 98.5, maxCombo: 250, rank: 'AAA', cleared: true, failedOut: false },
      { playerId: 'd', name: 'D', color: '#fff', score: 900000, accuracy: 95, maxCombo: 200, rank: 'AA', cleared: true, failedOut: false },
    ]);
    expect(ranked.map((r) => [r.playerId, r.placement])).toEqual([
      ['a', 1],
      ['b', 1],
      ['d', 3],
      ['c', 4],
    ]);
  });
});

describe('PulseRoomCore (2-8 player room state machine)', () => {
  it('supports up to 8 players with unique colors and rejects the 9th player', () => {
    const room = new PulseRoomCore('ROOM88', () => 10_000);
    const sockets = Array.from({ length: MAX_ROOM_PLAYERS }, () => createMockSocket());
    sockets.forEach((s, i) => {
      room.handleMessage(s, {
        type: 'join',
        playerId: `p${i + 1}`,
        name: `Player ${i + 1}`,
        chartId: 'j219-5k',
        chartTitle: 'J219',
        keyMode: '5k+s',
        gaugeMode: 'bm98-normal',
      });
    });

    const state = room.getState();
    expect(state.players).toHaveLength(8);
    expect(new Set(state.players.map((p) => p.color)).size).toBe(8);
    expect(state.hostId).toBe('p1');

    const ninth = createMockSocket();
    room.handleMessage(ninth, { type: 'join', playerId: 'p9', name: 'Late 9th' });
    expect(ninth.sent.at(-1)).toMatchObject({ type: 'error', code: 'ROOM_FULL' });
  });

  it('enforces host permissions, syncs countdown start, relays progress, handles disconnect & rematch', () => {
    let clock = 50_000;
    const room = new PulseRoomCore('VERSUS', () => clock);
    const s1 = createMockSocket();
    const s2 = createMockSocket();
    const s3 = createMockSocket();

    room.handleMessage(s1, { type: 'join', playerId: 'p1', name: 'Host', chartId: 'j219-5k', chartTitle: 'J219', keyMode: '5k+s' });
    room.handleMessage(s2, { type: 'join', playerId: 'p2', name: 'Guest2' });
    room.handleMessage(s3, { type: 'join', playerId: 'p3', name: 'Guest3' });

    // Guest cannot change chart
    room.handleMessage(s2, { type: 'select_chart', chartId: 'hack', chartTitle: 'Hack', keyMode: '4k' });
    expect(room.getState().chartId).toBe('j219-5k');

    // Host changing chart resets ready flags
    room.handleMessage(s2, { type: 'set_ready', ready: true });
    room.handleMessage(s1, { type: 'select_chart', chartId: 'j219-4k', chartTitle: 'J219 4K', keyMode: '4k' });
    expect(room.getState().players.every((p) => !p.ready)).toBe(true);

    // All 3 players ready -> automatic match_start
    room.handleMessage(s1, { type: 'set_ready', ready: true });
    room.handleMessage(s2, { type: 'set_ready', ready: true });
    expect(room.getState().phase).toBe('lobby');
    room.handleMessage(s3, { type: 'set_ready', ready: true });
    expect(room.getState().phase).toBe('countdown');
    expect(s1.sent.some((m) => m.type === 'match_start')).toBe(true);

    // Late join rejected during active match
    const late = createMockSocket();
    room.handleMessage(late, { type: 'join', playerId: 'p4', name: 'Late' });
    expect(late.sent.at(-1)).toMatchObject({ type: 'error', code: 'MATCH_IN_PROGRESS' });

    // Progress relayed to peers only
    room.handleMessage(s1, { type: 'progress', progress01: 0.4, score: 420000, accuracy: 97, combo: 120, gauge: 88, failedOut: false });
    expect(s2.sent.some((m) => m.type === 'player_progress' && m.data.score === 420000)).toBe(true);
    expect(s1.sent.some((m) => m.type === 'player_progress')).toBe(false);

    // P3 disconnects mid-match & host P1 disconnects -> P2 promoted to host!
    room.handleDisconnect(s3);
    room.handleMessage(s1, { type: 'finish', score: 910000, accuracy: 96.5, maxCombo: 280, rank: 'AA', cleared: true, failedOut: false });
    room.handleMessage(s2, { type: 'finish', score: 950000, accuracy: 98.2, maxCombo: 320, rank: 'AAA', cleared: true, failedOut: false });

    expect(room.getState().phase).toBe('finished');
    const resultsMsg = s2.sent.find((m) => m.type === 'match_results');
    expect(resultsMsg && resultsMsg.type === 'match_results' && resultsMsg.standings.map((x) => x.playerId)).toEqual(['p2', 'p1', 'p3']);
    expect(resultsMsg && resultsMsg.type === 'match_results' && resultsMsg.standings[2].isDisconnected).toBe(true);

    // Host leaves -> P2 becomes new host on rematch
    room.handleDisconnect(s1);
    expect(room.getState().hostId).toBe('p2');
    room.handleMessage(s2, { type: 'rematch' });
    expect(room.getState().phase).toBe('lobby');
  });
});

describe('OnlineSession integration with LoopbackTransport', () => {
  it('syncs 4 players, throttles progress to 10Hz, tracks stale disconnects and computes live standings', async () => {
    let nowMs = 1_000;
    const room = new PulseRoomCore('QUAD04', () => nowMs + 250);
    const sessions = [1, 2, 3, 4].map((i) => new OnlineSession(new LoopbackTransport(room), `p${i}`, `P${i}`, () => nowMs));
    const starts: number[] = [];
    sessions[0].onMatchStart((ts) => starts.push(ts));

    for (const s of sessions) {
      await s.connectAndJoin({ chartId: 'j219-4k', chartTitle: 'J219', keyMode: '4k', gaugeMode: 'bm98-normal' });
    }
    for (const s of sessions) s.setReady(true);
    expect(starts).toHaveLength(1);
    expect(sessions[0].room?.players).toHaveLength(4);

    // Verify throttle: two sends 20ms apart send only once unless force=true
    const t0 = (sessions[1].transport as LoopbackTransport).sent.filter((m) => m.type === 'progress').length;
    sessions[1].sendProgress({ progress01: 0.1, score: 100000, accuracy: 99, combo: 20, gauge: 60, failedOut: false });
    nowMs += 20;
    sessions[1].sendProgress({ progress01: 0.12, score: 120000, accuracy: 99, combo: 24, gauge: 61, failedOut: false });
    expect((sessions[1].transport as LoopbackTransport).sent.filter((m) => m.type === 'progress').length).toBe(t0 + 1);
    sessions[1].sendProgress({ progress01: 0.15, score: 150000, accuracy: 90, combo: 0, gauge: 0, failedOut: true }, true);
    expect((sessions[1].transport as LoopbackTransport).sent.filter((m) => m.type === 'progress').length).toBe(t0 + 2);

    // Advance beyond disconnect timeout -> P2 becomes stale while P1 has fresh selfSnapshot
    nowMs += DISCONNECT_TIMEOUT_MS + 1000;
    const standings = sessions[0].getLiveStandings({
      score: 400000,
      accuracy: 97,
      combo: 80,
      gauge: 75,
      failedOut: false,
    });
    expect(standings[0].playerId).toBe('p1');
    expect(standings[0].placement).toBe(1);
    const p2 = standings.find((x) => x.playerId === 'p2')!;
    expect(p2.failedOut).toBe(true);
    expect(p2.isDisconnected).toBe(true);

    vi.useRealTimers();
    for (const s of sessions) s.leave();
  });
});
