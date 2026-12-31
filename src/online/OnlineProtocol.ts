import type { KeyMode } from '../types/chart';
import type { ClearRank, GaugeMode, JudgeGrade } from '../types/game';

export const MAX_ROOM_PLAYERS = 8;
export const MIN_ROOM_PLAYERS = 2;
export const PROGRESS_INTERVAL_MS = 100;
export const DISCONNECT_TIMEOUT_MS = 8_000;
export const COUNTDOWN_LEAD_MS = 3_800;

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const PLAYER_COLORS = [
  '#38bdf8', // Sky
  '#fb7185', // Rose
  '#34d399', // Emerald
  '#facc15', // Gold
  '#c084fc', // Violet
  '#fb923c', // Orange
  '#f472b6', // Pink
  '#a3e635', // Lime
] as const;

export type RoomPhase = 'lobby' | 'countdown' | 'playing' | 'finished';
export type OnlineMatchMode = 'versus' | 'relay';
export type OnlineRole = 'player' | 'spectator';

export const RELAY_BARS_PER_TURN = 8;
export const EMOTE_COOLDOWN_MS = 650;
export const ONLINE_EMOTE_PRESETS = [
  '🔥',
  '⚡',
  '👏',
  '💎',
  '👑',
  '🚀',
  '加油！',
  '神手！',
  'MAX!',
] as const;

export interface OnlineEmoteEvent {
  id: string;
  playerId: string;
  name: string;
  color: string;
  text: string;
  role: OnlineRole;
  sentAtMs: number;
}

export interface OnlinePlayerInfo {
  id: string;
  name: string;
  color: string;
  ready: boolean;
  isHost: boolean;
  connected: boolean;
  pingMs: number;
  role?: OnlineRole;
}

export interface OnlineLaneEvent {
  playerId: string;
  lane: number;
  pressed: boolean;
  songMs: number;
  noteId?: string;
  grade?: JudgeGrade;
  isLongEnd?: boolean;
}

export interface OnlineProgressSnapshot {
  playerId: string;
  progress01: number;
  songMs?: number;
  score: number;
  accuracy: number;
  combo: number;
  gauge: number;
  failedOut: boolean;
  failProgress?: number;
  pressedMask?: number;
  updatedAtMs: number;
}

export interface OnlineFinishSummary {
  playerId: string;
  name: string;
  color: string;
  score: number;
  accuracy: number;
  maxCombo: number;
  rank: ClearRank;
  cleared: boolean;
  failedOut: boolean;
  failProgress?: number;
}

export interface OnlineStanding extends OnlineFinishSummary {
  placement: number;
  isSelf?: boolean;
  isDisconnected?: boolean;
  gauge?: number;
  combo?: number;
}

export interface OnlineRoomState {
  roomCode: string;
  phase: RoomPhase;
  hostId: string;
  chartId: string;
  chartTitle: string;
  keyMode: KeyMode;
  gaugeMode: GaugeMode;
  matchMode?: OnlineMatchMode;
  maxPlayers: number;
  startAtServerMs?: number;
  players: OnlinePlayerInfo[];
  spectatorCount?: number;
}

// Client -> Server messages
export type ClientMessage =
  | { type: 'join'; playerId: string; name: string; role?: OnlineRole; chartId?: string; chartTitle?: string; keyMode?: KeyMode; gaugeMode?: GaugeMode }
  | { type: 'set_ready'; ready: boolean }
  | { type: 'select_chart'; chartId: string; chartTitle: string; keyMode: KeyMode }
  | { type: 'update_rules'; gaugeMode: GaugeMode; matchMode?: OnlineMatchMode }
  | { type: 'emote'; text: string }
  | { type: 'ping'; clientTimeMs: number }
  | { type: 'progress'; progress01: number; songMs?: number; score: number; accuracy: number; combo: number; gauge: number; failedOut: boolean; failProgress?: number; pressedMask?: number }
  | { type: 'lane_event'; lane: number; pressed: boolean; songMs: number; noteId?: string; grade?: JudgeGrade; isLongEnd?: boolean }
  | { type: 'finish'; score: number; accuracy: number; maxCombo: number; rank: ClearRank; cleared: boolean; failedOut: boolean; failProgress?: number }
  | { type: 'rematch' }
  | { type: 'kick'; targetId: string }
  | { type: 'leave' };

// Server -> Client messages
export type ServerMessage =
  | { type: 'welcome'; playerId: string; serverTimeMs: number; room: OnlineRoomState }
  | { type: 'room_state'; room: OnlineRoomState }
  | { type: 'pong'; clientTimeMs: number; serverTimeMs: number }
  | { type: 'match_start'; startAtServerMs: number; room: OnlineRoomState }
  | { type: 'player_progress'; data: OnlineProgressSnapshot }
  | { type: 'opponent_event'; data: OnlineLaneEvent }
  | { type: 'emote_event'; data: OnlineEmoteEvent }
  | { type: 'player_finish'; data: OnlineFinishSummary }
  | { type: 'match_results'; standings: OnlineStanding[] }
  | { type: 'error'; code: string; message: string }
  | { type: 'kicked'; message: string };

const CLEAR_RANKS = new Set<ClearRank>(['AAA', 'AA', 'A', 'B', 'C', 'D', 'F']);
const JUDGE_GRADES = new Set<JudgeGrade>(['P-GREAT', 'GREAT', 'GOOD', 'BAD', 'POOR']);
const GAUGE_MODES = new Set<GaugeMode>(['practice-nofail', 'bm98-normal', 'survival', 'ex-hard']);
const MATCH_MODES = new Set<OnlineMatchMode>(['versus', 'relay']);
const KEY_MODES = new Set<KeyMode>(['5k+s', '4k']);
const ROOM_PHASES = new Set<RoomPhase>(['lobby', 'countdown', 'playing', 'finished']);

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

function cleanStr(v: unknown, maxLen: number, fallback = ''): string {
  if (typeof v !== 'string') return fallback;
  return v.trim().slice(0, maxLen) || fallback;
}

export function normalizeRoomCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

export function isValidRoomCode(code: string): boolean {
  return /^[A-Z0-9]{4,8}$/.test(code);
}

export function generateRoomCode(rand: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += ROOM_CODE_ALPHABET[Math.floor(rand() * ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

export function validateClientMessage(raw: unknown): ClientMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  switch (o.type) {
    case 'join': {
      const playerId = cleanStr(o.playerId, 48);
      if (!playerId) return null;
      return {
        type: 'join',
        playerId,
        name: cleanStr(o.name, 18, 'PLAYER'),
        role: o.role === 'spectator' ? 'spectator' : 'player',
        chartId: typeof o.chartId === 'string' ? o.chartId.slice(0, 80) : undefined,
        chartTitle: typeof o.chartTitle === 'string' ? o.chartTitle.slice(0, 80) : undefined,
        keyMode: KEY_MODES.has(o.keyMode as KeyMode) ? (o.keyMode as KeyMode) : undefined,
        gaugeMode: GAUGE_MODES.has(o.gaugeMode as GaugeMode) ? (o.gaugeMode as GaugeMode) : undefined,
      };
    }
    case 'set_ready':
      return { type: 'set_ready', ready: Boolean(o.ready) };
    case 'select_chart': {
      const chartId = cleanStr(o.chartId, 80);
      if (!chartId) return null;
      return {
        type: 'select_chart',
        chartId,
        chartTitle: cleanStr(o.chartTitle, 80, chartId),
        keyMode: KEY_MODES.has(o.keyMode as KeyMode) ? (o.keyMode as KeyMode) : '5k+s',
      };
    }
    case 'update_rules':
      if (!GAUGE_MODES.has(o.gaugeMode as GaugeMode)) return null;
      return {
        type: 'update_rules',
        gaugeMode: o.gaugeMode as GaugeMode,
        matchMode: MATCH_MODES.has(o.matchMode as OnlineMatchMode)
          ? (o.matchMode as OnlineMatchMode)
          : undefined,
      };
    case 'emote': {
      const text = cleanStr(o.text, 16);
      return text ? { type: 'emote', text } : null;
    }
    case 'ping':
      return { type: 'ping', clientTimeMs: clampNum(o.clientTimeMs, 0, Number.MAX_SAFE_INTEGER, 0) };
    case 'progress':
      return {
        type: 'progress',
        progress01: clampNum(o.progress01, 0, 1, 0),
        songMs:
          typeof o.songMs === 'number' && Number.isFinite(o.songMs)
            ? Math.round(clampNum(o.songMs, -10_000, 3_600_000, 0))
            : undefined,
        score: Math.round(clampNum(o.score, 0, 1_000_000, 0)),
        accuracy: Math.round(clampNum(o.accuracy, 0, 100, 0) * 100) / 100,
        combo: Math.round(clampNum(o.combo, 0, 100_000, 0)),
        gauge: Math.round(clampNum(o.gauge, 0, 100, 0) * 10) / 10,
        failedOut: Boolean(o.failedOut),
        failProgress:
          typeof o.failProgress === 'number' && Number.isFinite(o.failProgress)
            ? clampNum(o.failProgress, 0, 100, 0)
            : undefined,
        pressedMask:
          typeof o.pressedMask === 'number' && Number.isFinite(o.pressedMask)
            ? Math.round(clampNum(o.pressedMask, 0, 63, 0))
            : undefined,
      };
    case 'lane_event':
      return {
        type: 'lane_event',
        lane: Math.round(clampNum(o.lane, 0, 5, 0)),
        pressed: Boolean(o.pressed),
        songMs: Math.round(clampNum(o.songMs, -10_000, 3_600_000, 0)),
        noteId: typeof o.noteId === 'string' && o.noteId.length > 0 ? o.noteId.slice(0, 64) : undefined,
        grade: JUDGE_GRADES.has(o.grade as JudgeGrade) ? (o.grade as JudgeGrade) : undefined,
        isLongEnd: typeof o.isLongEnd === 'boolean' ? o.isLongEnd : undefined,
      };
    case 'finish': {
      const rank = CLEAR_RANKS.has(o.rank as ClearRank) ? (o.rank as ClearRank) : 'F';
      return {
        type: 'finish',
        score: Math.round(clampNum(o.score, 0, 1_000_000, 0)),
        accuracy: Math.round(clampNum(o.accuracy, 0, 100, 0) * 100) / 100,
        maxCombo: Math.round(clampNum(o.maxCombo, 0, 100_000, 0)),
        rank,
        cleared: Boolean(o.cleared),
        failedOut: Boolean(o.failedOut),
        failProgress:
          typeof o.failProgress === 'number' && Number.isFinite(o.failProgress)
            ? clampNum(o.failProgress, 0, 100, 0)
            : undefined,
      };
    }
    case 'rematch':
      return { type: 'rematch' };
    case 'kick': {
      const targetId = cleanStr(o.targetId, 48);
      return targetId ? { type: 'kick', targetId } : null;
    }
    case 'leave':
      return { type: 'leave' };
    default:
      return null;
  }
}

export function validateServerMessage(raw: unknown): ServerMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  switch (o.type) {
    case 'welcome': {
      const room = validateRoomState(o.room);
      if (!room || typeof o.playerId !== 'string') return null;
      return {
        type: 'welcome',
        playerId: o.playerId,
        serverTimeMs: clampNum(o.serverTimeMs, 0, Number.MAX_SAFE_INTEGER, Date.now()),
        room,
      };
    }
    case 'room_state': {
      const room = validateRoomState(o.room);
      return room ? { type: 'room_state', room } : null;
    }
    case 'pong':
      return {
        type: 'pong',
        clientTimeMs: clampNum(o.clientTimeMs, 0, Number.MAX_SAFE_INTEGER, 0),
        serverTimeMs: clampNum(o.serverTimeMs, 0, Number.MAX_SAFE_INTEGER, Date.now()),
      };
    case 'match_start': {
      const room = validateRoomState(o.room);
      if (!room) return null;
      return {
        type: 'match_start',
        startAtServerMs: clampNum(o.startAtServerMs, 0, Number.MAX_SAFE_INTEGER, Date.now()),
        room,
      };
    }
    case 'player_progress': {
      const d = o.data as Record<string, unknown> | undefined;
      if (!d || typeof d.playerId !== 'string') return null;
      return {
        type: 'player_progress',
        data: {
          playerId: d.playerId,
          progress01: clampNum(d.progress01, 0, 1, 0),
          songMs:
            typeof d.songMs === 'number' && Number.isFinite(d.songMs)
              ? Math.round(clampNum(d.songMs, -10_000, 3_600_000, 0))
              : undefined,
          score: Math.round(clampNum(d.score, 0, 1_000_000, 0)),
          accuracy: clampNum(d.accuracy, 0, 100, 0),
          combo: Math.round(clampNum(d.combo, 0, 100_000, 0)),
          gauge: clampNum(d.gauge, 0, 100, 0),
          failedOut: Boolean(d.failedOut),
          failProgress:
            typeof d.failProgress === 'number' && Number.isFinite(d.failProgress)
              ? clampNum(d.failProgress, 0, 100, 0)
              : undefined,
          pressedMask:
            typeof d.pressedMask === 'number' && Number.isFinite(d.pressedMask)
              ? Math.round(clampNum(d.pressedMask, 0, 63, 0))
              : undefined,
          updatedAtMs: clampNum(d.updatedAtMs, 0, Number.MAX_SAFE_INTEGER, Date.now()),
        },
      };
    }
    case 'opponent_event': {
      const d = o.data as Record<string, unknown> | undefined;
      if (!d || typeof d.playerId !== 'string') return null;
      return {
        type: 'opponent_event',
        data: {
          playerId: d.playerId,
          lane: Math.round(clampNum(d.lane, 0, 5, 0)),
          pressed: Boolean(d.pressed),
          songMs: Math.round(clampNum(d.songMs, -10_000, 3_600_000, 0)),
          noteId: typeof d.noteId === 'string' && d.noteId.length > 0 ? d.noteId.slice(0, 64) : undefined,
          grade: JUDGE_GRADES.has(d.grade as JudgeGrade) ? (d.grade as JudgeGrade) : undefined,
          isLongEnd: typeof d.isLongEnd === 'boolean' ? d.isLongEnd : undefined,
        },
      };
    }
    case 'emote_event': {
      const d = o.data as Record<string, unknown> | undefined;
      if (!d || typeof d.text !== 'string' || typeof d.playerId !== 'string') return null;
      return {
        type: 'emote_event',
        data: {
          id: cleanStr(d.id, 48, `${d.playerId}-${Date.now()}`),
          playerId: d.playerId,
          name: cleanStr(d.name, 18, 'FAN'),
          color: cleanStr(d.color, 16, PLAYER_COLORS[0]),
          text: cleanStr(d.text, 16, '🔥'),
          role: d.role === 'spectator' ? 'spectator' : 'player',
          sentAtMs: clampNum(d.sentAtMs, 0, Number.MAX_SAFE_INTEGER, Date.now()),
        },
      };
    }
    case 'player_finish': {
      const d = o.data as Record<string, unknown> | undefined;
      if (!d || typeof d.playerId !== 'string') return null;
      return {
        type: 'player_finish',
        data: {
          playerId: d.playerId,
          name: cleanStr(d.name, 18, 'PLAYER'),
          color: cleanStr(d.color, 16, PLAYER_COLORS[0]),
          score: Math.round(clampNum(d.score, 0, 1_000_000, 0)),
          accuracy: clampNum(d.accuracy, 0, 100, 0),
          maxCombo: Math.round(clampNum(d.maxCombo, 0, 100_000, 0)),
          rank: CLEAR_RANKS.has(d.rank as ClearRank) ? (d.rank as ClearRank) : 'F',
          cleared: Boolean(d.cleared),
          failedOut: Boolean(d.failedOut),
          failProgress:
            typeof d.failProgress === 'number' && Number.isFinite(d.failProgress)
              ? clampNum(d.failProgress, 0, 100, 0)
              : undefined,
        },
      };
    }
    case 'match_results': {
      if (!Array.isArray(o.standings)) return null;
      const standings: OnlineStanding[] = o.standings
        .slice(0, MAX_ROOM_PLAYERS)
        .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object' && typeof (s as Record<string, unknown>).playerId === 'string'))
        .map((s, idx) => ({
          placement: Math.round(clampNum(s.placement, 1, MAX_ROOM_PLAYERS, idx + 1)),
          playerId: String(s.playerId),
          name: cleanStr(s.name, 18, 'PLAYER'),
          color: cleanStr(s.color, 16, PLAYER_COLORS[idx % PLAYER_COLORS.length]),
          score: Math.round(clampNum(s.score, 0, 1_000_000, 0)),
          accuracy: clampNum(s.accuracy, 0, 100, 0),
          maxCombo: Math.round(clampNum(s.maxCombo, 0, 100_000, 0)),
          rank: CLEAR_RANKS.has(s.rank as ClearRank) ? (s.rank as ClearRank) : 'F',
          cleared: Boolean(s.cleared),
          failedOut: Boolean(s.failedOut),
          failProgress:
            typeof s.failProgress === 'number' && Number.isFinite(s.failProgress)
              ? clampNum(s.failProgress, 0, 100, 0)
              : undefined,
          isDisconnected: Boolean(s.isDisconnected),
        }));
      return { type: 'match_results', standings };
    }
    case 'error':
      return {
        type: 'error',
        code: cleanStr(o.code, 32, 'ERROR'),
        message: cleanStr(o.message, 160, '連線發生錯誤'),
      };
    case 'kicked':
      return { type: 'kicked', message: cleanStr(o.message, 160, '你已被房主移出房間') };
    default:
      return null;
  }
}

function validateRoomState(raw: unknown): OnlineRoomState | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.roomCode !== 'string' || !Array.isArray(o.players)) return null;
  return {
    roomCode: normalizeRoomCode(o.roomCode),
    phase: ROOM_PHASES.has(o.phase as RoomPhase) ? (o.phase as RoomPhase) : 'lobby',
    hostId: cleanStr(o.hostId, 48),
    chartId: cleanStr(o.chartId, 80, 'j219-5k'),
    chartTitle: cleanStr(o.chartTitle, 80, 'J219'),
    keyMode: KEY_MODES.has(o.keyMode as KeyMode) ? (o.keyMode as KeyMode) : '5k+s',
    gaugeMode: GAUGE_MODES.has(o.gaugeMode as GaugeMode) ? (o.gaugeMode as GaugeMode) : 'bm98-normal',
    matchMode: MATCH_MODES.has(o.matchMode as OnlineMatchMode) ? (o.matchMode as OnlineMatchMode) : 'versus',
    maxPlayers: Math.round(clampNum(o.maxPlayers, 2, MAX_ROOM_PLAYERS, MAX_ROOM_PLAYERS)),
    spectatorCount: Math.round(clampNum(o.spectatorCount, 0, 64, 0)),
    startAtServerMs:
      typeof o.startAtServerMs === 'number' && Number.isFinite(o.startAtServerMs)
        ? o.startAtServerMs
        : undefined,
    players: o.players
      .slice(0, MAX_ROOM_PLAYERS)
      .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object' && typeof (p as Record<string, unknown>).id === 'string'))
      .map((p, idx) => ({
        id: String(p.id),
        name: cleanStr(p.name, 18, 'PLAYER'),
        color: cleanStr(p.color, 16, PLAYER_COLORS[idx % PLAYER_COLORS.length]),
        ready: Boolean(p.ready),
        isHost: Boolean(p.isHost),
        connected: p.connected !== false,
        pingMs: Math.round(clampNum(p.pingMs, 0, 9999, 0)),
        role: p.role === 'spectator' ? 'spectator' : 'player',
      })),
  };
}

/**
 * Computes which player slot holds the active turn in online Tag / Relay mode.
 */
export function computeRelayTurn(
  songMs: number,
  bpm: number,
  playerCount: number,
  barsPerTurn = RELAY_BARS_PER_TURN
): { activeIndex: number; bar: number; barsUntilSwap: number } {
  const safeCount = Math.max(1, Math.floor(playerCount));
  const barMs = (60_000 / Math.max(60, bpm)) * 4;
  const bar = Math.max(0, Math.floor(Math.max(0, songMs) / barMs));
  const turn = Math.floor(bar / barsPerTurn);
  const activeIndex = turn % safeCount;
  const barsUntilSwap = barsPerTurn - (bar % barsPerTurn);
  return { activeIndex, bar: bar + 1, barsUntilSwap };
}

/**
 * Ranks 2-8 players deterministically (higher score -> higher accuracy -> higher maxCombo).
 * Ties share the same placement number.
 */
export function rankStandings(
  entries: readonly Omit<OnlineStanding, 'placement'>[]
): OnlineStanding[] {
  const sorted = [...entries].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.accuracy !== a.accuracy) return b.accuracy - a.accuracy;
    if (b.maxCombo !== a.maxCombo) return b.maxCombo - a.maxCombo;
    return a.playerId.localeCompare(b.playerId);
  });
  return sorted.map((entry, idx) => ({
    ...entry,
    placement:
      idx > 0 &&
      entry.score === sorted[idx - 1].score &&
      Math.abs(entry.accuracy - sorted[idx - 1].accuracy) < 0.005
        ? idx // tie shares previous rank when sorted cleanly; refined below
        : idx + 1,
  })).reduce<OnlineStanding[]>((acc, item, idx) => {
    if (
      idx > 0 &&
      item.score === acc[idx - 1].score &&
      Math.abs(item.accuracy - acc[idx - 1].accuracy) < 0.005
    ) {
      acc.push({ ...item, placement: acc[idx - 1].placement });
    } else {
      acc.push({ ...item, placement: idx + 1 });
    }
    return acc;
  }, []);
}
