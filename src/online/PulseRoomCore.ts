import {
  COUNTDOWN_LEAD_MS,
  EMOTE_COOLDOWN_MS,
  MAX_ROOM_PLAYERS,
  MIN_ROOM_PLAYERS,
  PLAYER_COLORS,
  normalizeRoomCode,
  rankStandings,
  validateClientMessage,
  type ClientMessage,
  type OnlineFinishSummary,
  type OnlineMatchMode,
  type OnlinePlayerInfo,
  type OnlineProgressSnapshot,
  type OnlineRoomState,
  type ServerMessage,
} from './OnlineProtocol';

export interface SocketLike {
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

interface MemberRecord {
  info: OnlinePlayerInfo;
  socket: SocketLike;
  latestProgress?: OnlineProgressSnapshot;
  finish?: OnlineFinishSummary;
  lastEmoteAtMs?: number;
}

interface SpectatorRecord {
  id: string;
  name: string;
  color: string;
  socket: SocketLike;
  lastEmoteAtMs?: number;
}

/**
 * Pure, runtime-agnostic 2-8 player room state machine.
 * Shared identically by the Cloudflare Durable Object Worker and Vitest / local E2E relays.
 */
export class PulseRoomCore {
  public readonly roomCode: string;
  private phase: OnlineRoomState['phase'] = 'lobby';
  private hostId = '';
  private chartId = 'bms-cranky-j219-5k+s';
  private chartTitle = 'J219';
  private keyMode: OnlineRoomState['keyMode'] = '5k+s';
  private gaugeMode: OnlineRoomState['gaugeMode'] = 'bm98-normal';
  private matchMode: OnlineMatchMode = 'versus';
  private startAtServerMs?: number;
  private members = new Map<string, MemberRecord>();
  private spectators = new Map<string, SpectatorRecord>();
  private socketToPlayer = new Map<SocketLike, string>();
  private socketToSpectator = new Map<SocketLike, string>();
  private usedColors = new Set<string>();
  private emoteSeq = 0;
  private readonly now: () => number;

  constructor(roomCode: string, now: () => number = () => Date.now()) {
    this.roomCode = normalizeRoomCode(roomCode);
    this.now = now;
  }

  public getState(): OnlineRoomState {
    return {
      roomCode: this.roomCode,
      phase: this.phase,
      hostId: this.hostId,
      chartId: this.chartId,
      chartTitle: this.chartTitle,
      keyMode: this.keyMode,
      gaugeMode: this.gaugeMode,
      matchMode: this.matchMode,
      maxPlayers: MAX_ROOM_PLAYERS,
      startAtServerMs: this.startAtServerMs,
      spectatorCount: this.spectators.size,
      players: Array.from(this.members.values()).map((m) => ({
        ...m.info,
        isHost: m.info.id === this.hostId,
        role: 'player',
      })),
    };
  }

  private pickColor(): string {
    for (const c of PLAYER_COLORS) {
      if (!this.usedColors.has(c)) return c;
    }
    return PLAYER_COLORS[this.members.size % PLAYER_COLORS.length];
  }

  private sendTo(socket: SocketLike, msg: ServerMessage): void {
    try {
      socket.send(JSON.stringify(msg));
    } catch {
      // ignore broken socket
    }
  }

  private broadcast(msg: ServerMessage, except?: SocketLike): void {
    const raw = JSON.stringify(msg);
    for (const m of this.members.values()) {
      if (m.socket === except || !m.info.connected) continue;
      try {
        m.socket.send(raw);
      } catch {
        // ignore broken socket
      }
    }
    for (const s of this.spectators.values()) {
      if (s.socket === except) continue;
      try {
        s.socket.send(raw);
      } catch {
        // ignore broken socket
      }
    }
  }

  private broadcastRoomState(): void {
    this.broadcast({ type: 'room_state', room: this.getState() });
  }

  private maybeFinishMatch(): void {
    if (this.phase !== 'playing' && this.phase !== 'countdown') return;
    const connected = Array.from(this.members.values()).filter((m) => m.info.connected);
    if (connected.length === 0) {
      this.phase = 'lobby';
      this.startAtServerMs = undefined;
      return;
    }
    if (!connected.every((m) => Boolean(m.finish))) return;

    this.phase = 'finished';
    const entries = Array.from(this.members.values()).map((m) => {
      if (m.finish) {
        return { ...m.finish, isDisconnected: !m.info.connected };
      }
      const p = m.latestProgress;
      return {
        playerId: m.info.id,
        name: m.info.name,
        color: m.info.color,
        score: p?.score ?? 0,
        accuracy: p?.accuracy ?? 0,
        maxCombo: p?.combo ?? 0,
        rank: 'F' as const,
        cleared: false,
        failedOut: p?.failedOut ?? true,
        failProgress: p?.failProgress ?? (p ? Math.round(p.progress01 * 100) : 0),
        isDisconnected: !m.info.connected,
      };
    });
    const standings = rankStandings(entries);
    this.broadcast({ type: 'match_results', standings });
    this.broadcastRoomState();
  }

  private maybeStartMatch(): void {
    if (this.phase !== 'lobby') return;
    const connected = Array.from(this.members.values()).filter((m) => m.info.connected);
    if (connected.length < MIN_ROOM_PLAYERS) return;
    if (!connected.every((m) => m.info.ready)) return;

    this.phase = 'countdown';
    this.startAtServerMs = this.now() + COUNTDOWN_LEAD_MS;
    for (const m of this.members.values()) {
      m.finish = undefined;
      m.latestProgress = undefined;
    }
    this.broadcast({
      type: 'match_start',
      startAtServerMs: this.startAtServerMs,
      room: this.getState(),
    });
  }

  public handleRawMessage(socket: SocketLike, rawText: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      this.sendTo(socket, { type: 'error', code: 'BAD_JSON', message: '封包格式錯誤' });
      return;
    }
    const msg = validateClientMessage(parsed);
    if (!msg) {
      this.sendTo(socket, { type: 'error', code: 'BAD_MESSAGE', message: '不支援的連線指令' });
      return;
    }
    this.handleMessage(socket, msg);
  }

  public handleMessage(socket: SocketLike, msg: ClientMessage): void {
    if (msg.type === 'ping') {
      this.sendTo(socket, {
        type: 'pong',
        clientTimeMs: msg.clientTimeMs,
        serverTimeMs: this.now(),
      });
      return;
    }

    if (msg.type === 'join') {
      if (msg.role === 'spectator') {
        const spec: SpectatorRecord = {
          id: msg.playerId,
          name: msg.name,
          color: PLAYER_COLORS[this.spectators.size % PLAYER_COLORS.length],
          socket,
        };
        this.spectators.set(msg.playerId, spec);
        this.socketToSpectator.set(socket, msg.playerId);
        this.sendTo(socket, {
          type: 'welcome',
          playerId: msg.playerId,
          serverTimeMs: this.now(),
          room: this.getState(),
        });
        this.broadcastRoomState();
        return;
      }

      const existing = this.members.get(msg.playerId);
      if (existing) {
        this.socketToPlayer.delete(existing.socket);
        existing.socket = socket;
        existing.info.connected = true;
        existing.info.name = msg.name;
        this.socketToPlayer.set(socket, msg.playerId);
        this.sendTo(socket, {
          type: 'welcome',
          playerId: msg.playerId,
          serverTimeMs: this.now(),
          room: this.getState(),
        });
        this.broadcastRoomState();
        return;
      }

      if (this.members.size >= MAX_ROOM_PLAYERS) {
        this.sendTo(socket, {
          type: 'error',
          code: 'ROOM_FULL',
          message: `房間已滿（上限 ${MAX_ROOM_PLAYERS} 人）`,
        });
        return;
      }

      if (this.phase === 'playing' || this.phase === 'countdown') {
        this.sendTo(socket, {
          type: 'error',
          code: 'MATCH_IN_PROGRESS',
          message: '此房間正在對戰中，請等待本局結束後再加入',
        });
        return;
      }

      const color = this.pickColor();
      this.usedColors.add(color);
      const isFirst = this.members.size === 0 || !this.hostId;
      if (isFirst) {
        this.hostId = msg.playerId;
        if (msg.chartId) this.chartId = msg.chartId;
        if (msg.chartTitle) this.chartTitle = msg.chartTitle;
        if (msg.keyMode) this.keyMode = msg.keyMode;
        if (msg.gaugeMode) this.gaugeMode = msg.gaugeMode;
      }

      this.members.set(msg.playerId, {
        info: {
          id: msg.playerId,
          name: msg.name,
          color,
          ready: false,
          isHost: msg.playerId === this.hostId,
          connected: true,
          pingMs: 0,
        },
        socket,
      });
      this.socketToPlayer.set(socket, msg.playerId);
      this.sendTo(socket, {
        type: 'welcome',
        playerId: msg.playerId,
        serverTimeMs: this.now(),
        room: this.getState(),
      });
      this.broadcastRoomState();
      return;
    }

    const spectatorId = this.socketToSpectator.get(socket);
    if (spectatorId) {
      const spec = this.spectators.get(spectatorId);
      if (!spec) return;
      if (msg.type === 'emote') {
        const now = this.now();
        if (spec.lastEmoteAtMs && now - spec.lastEmoteAtMs < EMOTE_COOLDOWN_MS) return;
        spec.lastEmoteAtMs = now;
        this.broadcast({
          type: 'emote_event',
          data: {
            id: `em-${this.emoteSeq++}`,
            playerId: spec.id,
            name: spec.name,
            color: spec.color,
            text: msg.text,
            role: 'spectator',
            sentAtMs: now,
          },
        });
      } else if (msg.type === 'leave') {
        this.spectators.delete(spectatorId);
        this.socketToSpectator.delete(socket);
        this.broadcastRoomState();
        try {
          socket.close(1000, 'Left');
        } catch {
          // ignore
        }
      }
      return;
    }

    const playerId = this.socketToPlayer.get(socket);
    if (!playerId) {
      this.sendTo(socket, { type: 'error', code: 'NOT_JOINED', message: '尚未加入房間' });
      return;
    }
    const member = this.members.get(playerId);
    if (!member) return;

    switch (msg.type) {
      case 'set_ready':
        if (this.phase !== 'lobby') return;
        member.info.ready = msg.ready;
        this.broadcastRoomState();
        this.maybeStartMatch();
        break;
      case 'select_chart':
        if (playerId !== this.hostId || this.phase !== 'lobby') return;
        this.chartId = msg.chartId;
        this.chartTitle = msg.chartTitle;
        this.keyMode = msg.keyMode;
        for (const m of this.members.values()) m.info.ready = false;
        this.broadcastRoomState();
        break;
      case 'update_rules':
        if (playerId !== this.hostId || this.phase !== 'lobby') return;
        this.gaugeMode = msg.gaugeMode;
        if (msg.matchMode) this.matchMode = msg.matchMode;
        for (const m of this.members.values()) m.info.ready = false;
        this.broadcastRoomState();
        break;
      case 'emote': {
        const now = this.now();
        if (member.lastEmoteAtMs && now - member.lastEmoteAtMs < EMOTE_COOLDOWN_MS) return;
        member.lastEmoteAtMs = now;
        this.broadcast({
          type: 'emote_event',
          data: {
            id: `em-${this.emoteSeq++}`,
            playerId: member.info.id,
            name: member.info.name,
            color: member.info.color,
            text: msg.text,
            role: 'player',
            sentAtMs: now,
          },
        });
        break;
      }
      case 'progress': {
        if (this.phase === 'countdown') {
          this.phase = 'playing';
          this.broadcastRoomState();
        }
        const snapshot: OnlineProgressSnapshot = {
          playerId,
          progress01: msg.progress01,
          songMs: msg.songMs,
          score: msg.score,
          accuracy: msg.accuracy,
          combo: msg.combo,
          gauge: msg.gauge,
          failedOut: msg.failedOut,
          failProgress: msg.failProgress,
          pressedMask: msg.pressedMask,
          updatedAtMs: this.now(),
        };
        member.latestProgress = snapshot;
        this.broadcast({ type: 'player_progress', data: snapshot }, socket);
        break;
      }
      case 'lane_event': {
        // Strictly relay live lane events only in 2-player matches (zero extra bandwidth for 3-8P rooms).
        if (this.phase === 'lobby' || this.members.size !== 2) return;
        this.broadcast(
          {
            type: 'opponent_event',
            data: {
              playerId,
              lane: msg.lane,
              pressed: msg.pressed,
              songMs: msg.songMs,
              noteId: msg.noteId,
              grade: msg.grade,
              isLongEnd: msg.isLongEnd,
            },
          },
          socket
        );
        break;
      }
      case 'finish': {
        const summary: OnlineFinishSummary = {
          playerId,
          name: member.info.name,
          color: member.info.color,
          score: msg.score,
          accuracy: msg.accuracy,
          maxCombo: msg.maxCombo,
          rank: msg.rank,
          cleared: msg.cleared,
          failedOut: msg.failedOut,
          failProgress: msg.failProgress,
        };
        member.finish = summary;
        this.broadcast({ type: 'player_finish', data: summary });
        this.maybeFinishMatch();
        break;
      }
      case 'rematch':
        if (this.phase !== 'finished' && this.phase !== 'playing') return;
        this.phase = 'lobby';
        this.startAtServerMs = undefined;
        for (const m of this.members.values()) {
          m.info.ready = false;
          m.finish = undefined;
          m.latestProgress = undefined;
        }
        this.broadcastRoomState();
        break;
      case 'kick': {
        if (playerId !== this.hostId || msg.targetId === playerId) return;
        const target = this.members.get(msg.targetId);
        if (!target) return;
        this.sendTo(target.socket, { type: 'kicked', message: '你已被房主移出房間' });
        this.removePlayer(msg.targetId);
        try {
          target.socket.close(4001, 'Kicked');
        } catch {
          // ignore
        }
        break;
      }
      case 'leave':
        this.removePlayer(playerId);
        try {
          socket.close(1000, 'Left');
        } catch {
          // ignore
        }
        break;
    }
  }

  public handleDisconnect(socket: SocketLike): void {
    const spectatorId = this.socketToSpectator.get(socket);
    if (spectatorId) {
      this.socketToSpectator.delete(socket);
      this.spectators.delete(spectatorId);
      this.broadcastRoomState();
      return;
    }
    const playerId = this.socketToPlayer.get(socket);
    if (!playerId) return;
    this.socketToPlayer.delete(socket);
    const member = this.members.get(playerId);
    if (!member) return;

    if (this.phase === 'playing' || this.phase === 'countdown') {
      member.info.connected = false;
      this.reassignHostIfNeeded();
      this.broadcastRoomState();
      this.maybeFinishMatch();
      return;
    }

    this.removePlayer(playerId);
  }

  private removePlayer(playerId: string): void {
    const member = this.members.get(playerId);
    if (!member) return;
    this.socketToPlayer.delete(member.socket);
    this.members.delete(playerId);
    this.usedColors.delete(member.info.color);
    this.reassignHostIfNeeded();
    if (this.members.size === 0) {
      this.phase = 'lobby';
      this.hostId = '';
      this.startAtServerMs = undefined;
    } else {
      this.broadcastRoomState();
    }
  }

  private reassignHostIfNeeded(): void {
    const currentHost = this.members.get(this.hostId);
    if (currentHost && currentHost.info.connected) return;
    const next = Array.from(this.members.values()).find((m) => m.info.connected);
    this.hostId = next ? next.info.id : '';
  }
}
