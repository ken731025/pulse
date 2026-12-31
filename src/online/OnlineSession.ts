import {
  DISCONNECT_TIMEOUT_MS,
  PROGRESS_INTERVAL_MS,
  rankStandings,
  type ClientMessage,
  type OnlineEmoteEvent,
  type OnlineFinishSummary,
  type OnlineLaneEvent,
  type OnlineMatchMode,
  type OnlinePlayerInfo,
  type OnlineProgressSnapshot,
  type OnlineRole,
  type OnlineRoomState,
  type OnlineStanding,
  type ServerMessage,
} from './OnlineProtocol';
import type { OnlineTransport, TransportStatus } from './OnlineTransport';
import type { KeyMode } from '../types/chart';
import type { ClearRank, GaugeMode, JudgeGrade } from '../types/game';

export interface OnlineSessionSnapshot {
  status: TransportStatus;
  statusDetail?: string;
  playerId: string;
  room: OnlineRoomState | null;
  pingMs: number;
  serverClockOffsetMs: number;
  errorMessage: string | null;
  lastMatchStandings: OnlineStanding[] | null;
}

export class OnlineSession {
  public readonly transport: OnlineTransport;
  public readonly playerId: string;
  public readonly playerName: string;

  public status: TransportStatus = 'idle';
  public statusDetail?: string;
  public room: OnlineRoomState | null = null;
  public pingMs = 0;
  public serverClockOffsetMs = 0;
  public errorMessage: string | null = null;
  public lastMatchStandings: OnlineStanding[] | null = null;

  private readonly progressMap = new Map<string, OnlineProgressSnapshot>();
  private readonly finishMap = new Map<string, OnlineFinishSummary>();
  private readonly receivedAtMap = new Map<string, number>();
  private bestRttMs = Infinity;
  private lastProgressSentAtMs = 0;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<(snap: OnlineSessionSnapshot) => void>();
  private matchStartListeners = new Set<(startAtServerMs: number, room: OnlineRoomState) => void>();
  private resultsListeners = new Set<(standings: OnlineStanding[]) => void>();
  private opponentEventListeners = new Set<(ev: OnlineLaneEvent) => void>();
  private progressListeners = new Set<(snap: OnlineProgressSnapshot) => void>();
  private emoteListeners = new Set<(ev: OnlineEmoteEvent) => void>();
  public role: OnlineRole = 'player';
  private unsubs: (() => void)[] = [];
  private readonly now: () => number;

  constructor(
    transport: OnlineTransport,
    playerId: string,
    playerName: string,
    now: () => number = () => Date.now()
  ) {
    this.transport = transport;
    this.playerId = playerId;
    this.playerName = playerName;
    this.now = now;

    this.unsubs.push(
      transport.onStatus((status, detail) => {
        this.status = status;
        this.statusDetail = detail;
        if (status === 'error' && detail) {
          this.errorMessage = detail;
        }
        this.emit();
      }),
      transport.onMessage((msg) => this.handleServerMessage(msg))
    );
  }

  public getSnapshot(): OnlineSessionSnapshot {
    return {
      status: this.status,
      statusDetail: this.statusDetail,
      playerId: this.playerId,
      room: this.room,
      pingMs: this.pingMs,
      serverClockOffsetMs: this.serverClockOffsetMs,
      errorMessage: this.errorMessage,
      lastMatchStandings: this.lastMatchStandings,
    };
  }

  public subscribe(cb: (snap: OnlineSessionSnapshot) => void): () => void {
    this.listeners.add(cb);
    cb(this.getSnapshot());
    return () => this.listeners.delete(cb);
  }

  public onMatchStart(cb: (startAtServerMs: number, room: OnlineRoomState) => void): () => void {
    this.matchStartListeners.add(cb);
    return () => this.matchStartListeners.delete(cb);
  }

  public onMatchResults(cb: (standings: OnlineStanding[]) => void): () => void {
    this.resultsListeners.add(cb);
    return () => this.resultsListeners.delete(cb);
  }

  public onOpponentEvent(cb: (ev: OnlineLaneEvent) => void): () => void {
    this.opponentEventListeners.add(cb);
    return () => this.opponentEventListeners.delete(cb);
  }

  public onOpponentProgress(cb: (snap: OnlineProgressSnapshot) => void): () => void {
    this.progressListeners.add(cb);
    return () => this.progressListeners.delete(cb);
  }

  public onEmote(cb: (ev: OnlineEmoteEvent) => void): () => void {
    this.emoteListeners.add(cb);
    return () => this.emoteListeners.delete(cb);
  }

  public sendEmote(text: string): void {
    const trimmed = text.trim().slice(0, 16);
    if (!trimmed) return;
    this.transport.send({ type: 'emote', text: trimmed });
  }

  public isTwoPlayerMatch(): boolean {
    return Boolean(this.room && this.room.players.length === 2);
  }

  public getOpponentInfo(): OnlinePlayerInfo | null {
    if (!this.isTwoPlayerMatch() || !this.room) return null;
    return this.room.players.find((p) => p.id !== this.playerId) ?? null;
  }

  /** Estimates one-way network latency (ms) to the opponent for clock sync anchoring. */
  public getOpponentOneWayLatencyMs(): number {
    const opp = this.getOpponentInfo();
    const oppPing = opp?.pingMs ?? 0;
    const selfPing = this.pingMs;
    if (selfPing > 0 && oppPing > 0) {
      return Math.max(0, Math.min(250, (selfPing + oppPing) / 4));
    }
    if (selfPing > 0) {
      return Math.max(0, Math.min(250, selfPing / 2));
    }
    if (oppPing > 0) {
      return Math.max(0, Math.min(250, oppPing / 2));
    }
    return 40;
  }

  /** Strictly sends live lane events only in 2-player online matches. */
  public sendLaneEvent(ev: {
    lane: number;
    pressed: boolean;
    songMs: number;
    noteId?: string;
    grade?: JudgeGrade;
    isLongEnd?: boolean;
  }): void {
    if (!this.isTwoPlayerMatch()) return;
    this.transport.send({ type: 'lane_event', ...ev });
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const cb of this.listeners) cb(snap);
  }

  public getServerNowMs(): number {
    return this.now() + this.serverClockOffsetMs;
  }

  public isHost(): boolean {
    return Boolean(this.room && this.room.hostId === this.playerId);
  }

  public async connectAndJoin(initialChart?: {
    chartId: string;
    chartTitle: string;
    keyMode: KeyMode;
    gaugeMode: GaugeMode;
    role?: OnlineRole;
  }): Promise<void> {
    this.errorMessage = null;
    this.role = initialChart?.role ?? 'player';
    await this.transport.connect();
    this.transport.send({
      type: 'join',
      playerId: this.playerId,
      name: this.playerName,
      role: this.role,
      chartId: initialChart?.chartId,
      chartTitle: initialChart?.chartTitle,
      keyMode: initialChart?.keyMode,
      gaugeMode: initialChart?.gaugeMode,
    });
    this.runClockSyncBurst();
    if (!this.pingTimer) {
      this.pingTimer = globalThis.setInterval(() => {
        if (this.status === 'connected') {
          this.transport.send({ type: 'ping', clientTimeMs: this.now() });
        }
      }, 4000);
    }
  }

  /** Sends 3 rapid pings and retains the clock offset from the lowest-RTT sample. */
  public runClockSyncBurst(): void {
    this.bestRttMs = Infinity;
    for (let i = 0; i < 3; i++) {
      globalThis.setTimeout(() => {
        if (this.status === 'connected') {
          this.transport.send({ type: 'ping', clientTimeMs: this.now() });
        }
      }, i * 180);
    }
  }

  public setReady(ready: boolean): void {
    this.transport.send({ type: 'set_ready', ready });
  }

  public selectChart(chartId: string, chartTitle: string, keyMode: KeyMode): void {
    this.transport.send({ type: 'select_chart', chartId, chartTitle, keyMode });
  }

  public updateRules(gaugeMode: GaugeMode, matchMode?: OnlineMatchMode): void {
    this.transport.send({ type: 'update_rules', gaugeMode, matchMode });
  }

  public kick(targetId: string): void {
    this.transport.send({ type: 'kick', targetId });
  }

  public requestRematch(): void {
    this.progressMap.clear();
    this.finishMap.clear();
    this.receivedAtMap.clear();
    this.lastMatchStandings = null;
    this.transport.send({ type: 'rematch' });
    this.emit();
  }

  public sendProgress(
    snapshot: Omit<OnlineProgressSnapshot, 'playerId' | 'updatedAtMs'>,
    force = false
  ): void {
    const now = this.now();
    this.progressMap.set(this.playerId, {
      ...snapshot,
      playerId: this.playerId,
      updatedAtMs: now,
    });
    if (!force && now - this.lastProgressSentAtMs < PROGRESS_INTERVAL_MS) return;
    this.lastProgressSentAtMs = now;
    const msg: ClientMessage = {
      type: 'progress',
      progress01: snapshot.progress01,
      songMs: snapshot.songMs,
      score: snapshot.score,
      accuracy: snapshot.accuracy,
      combo: snapshot.combo,
      gauge: snapshot.gauge,
      failedOut: snapshot.failedOut,
      failProgress: snapshot.failProgress,
      pressedMask: snapshot.pressedMask,
    };
    this.transport.send(msg);
  }

  public sendFinish(summary: {
    score: number;
    accuracy: number;
    maxCombo: number;
    rank: ClearRank;
    cleared: boolean;
    failedOut: boolean;
    failProgress?: number;
  }): void {
    const me = this.room?.players.find((p) => p.id === this.playerId);
    this.finishMap.set(this.playerId, {
      playerId: this.playerId,
      name: me?.name ?? this.playerName,
      color: me?.color ?? '#38bdf8',
      ...summary,
    });
    this.transport.send({ type: 'finish', ...summary });
  }

  /**
   * Builds live sorted 2-8 player standings for the Canvas HUD leaderboard.
   */
  public getLiveStandings(selfSnapshot?: {
    score: number;
    accuracy: number;
    combo: number;
    gauge: number;
    failedOut: boolean;
    failProgress?: number;
  }): OnlineStanding[] {
    if (!this.room) return [];
    const now = this.now();
    const raw = this.room.players.map((p) => {
      const isSelf = p.id === this.playerId;
      const fin = this.finishMap.get(p.id);
      const prog = this.progressMap.get(p.id);
      const lastSeen = this.receivedAtMap.get(p.id) ?? 0;
      const stale =
        !isSelf &&
        !fin &&
        (!p.connected || (this.room?.phase === 'playing' && lastSeen > 0 && now - lastSeen > DISCONNECT_TIMEOUT_MS));

      if (isSelf && selfSnapshot) {
        return {
          playerId: p.id,
          name: p.name,
          color: p.color,
          score: selfSnapshot.score,
          accuracy: selfSnapshot.accuracy,
          maxCombo: selfSnapshot.combo,
          combo: selfSnapshot.combo,
          gauge: selfSnapshot.gauge,
          rank: 'F' as const,
          cleared: !selfSnapshot.failedOut,
          failedOut: selfSnapshot.failedOut,
          failProgress: selfSnapshot.failProgress,
          isSelf: true,
          isDisconnected: false,
        };
      }
      if (fin) {
        return {
          ...fin,
          combo: fin.maxCombo,
          gauge: prog?.gauge ?? (fin.failedOut ? 0 : 100),
          isSelf,
          isDisconnected: stale,
        };
      }
      return {
        playerId: p.id,
        name: p.name,
        color: p.color,
        score: prog?.score ?? 0,
        accuracy: prog?.accuracy ?? 0,
        maxCombo: prog?.combo ?? 0,
        combo: prog?.combo ?? 0,
        gauge: prog?.gauge ?? 50,
        rank: 'F' as const,
        cleared: !(prog?.failedOut ?? false),
        failedOut: prog?.failedOut ?? false,
        failProgress: prog?.failProgress,
        isSelf,
        isDisconnected: stale,
      };
    });
    return rankStandings(raw);
  }

  private handleServerMessage(msg: ServerMessage): void {
    switch (msg.type) {
      case 'welcome':
        this.room = msg.room;
        this.serverClockOffsetMs = msg.serverTimeMs - this.now();
        this.errorMessage = null;
        this.emit();
        break;
      case 'room_state':
        this.room = msg.room;
        this.emit();
        break;
      case 'pong': {
        const t1 = this.now();
        const rtt = Math.max(0, t1 - msg.clientTimeMs);
        this.pingMs = Math.round(rtt);
        if (rtt <= this.bestRttMs) {
          this.bestRttMs = rtt;
          this.serverClockOffsetMs = msg.serverTimeMs - (msg.clientTimeMs + rtt / 2);
        }
        this.emit();
        break;
      }
      case 'match_start':
        this.room = msg.room;
        this.progressMap.clear();
        this.finishMap.clear();
        this.receivedAtMap.clear();
        this.lastMatchStandings = null;
        this.emit();
        for (const cb of this.matchStartListeners) cb(msg.startAtServerMs, msg.room);
        break;
      case 'player_progress':
        if (this.room && this.room.phase === 'countdown') {
          this.room = { ...this.room, phase: 'playing' };
        }
        this.progressMap.set(msg.data.playerId, msg.data);
        this.receivedAtMap.set(msg.data.playerId, this.now());
        for (const cb of this.progressListeners) cb(msg.data);
        break;
      case 'opponent_event':
        for (const cb of this.opponentEventListeners) cb(msg.data);
        break;
      case 'emote_event':
        for (const cb of this.emoteListeners) cb(msg.data);
        break;
      case 'player_finish':
        this.finishMap.set(msg.data.playerId, msg.data);
        this.receivedAtMap.set(msg.data.playerId, this.now());
        this.emit();
        break;
      case 'match_results':
        this.lastMatchStandings = msg.standings;
        this.emit();
        for (const cb of this.resultsListeners) cb(msg.standings);
        break;
      case 'error':
        this.errorMessage = msg.message;
        this.emit();
        break;
      case 'kicked':
        this.errorMessage = msg.message;
        this.leave();
        break;
    }
  }

  public leave(): void {
    if (this.pingTimer) {
      globalThis.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    try {
      this.transport.send({ type: 'leave' });
    } catch {
      // ignore
    }
    this.transport.close();
    for (const u of this.unsubs) u();
    this.unsubs = [];
    this.emit();
  }
}
