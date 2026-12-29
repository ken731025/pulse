const RELAY_URL_KEY = 'pulse_online_relay_url_v1';
const PLAYER_ID_KEY = 'pulse_online_player_id_v1';
const DEFAULT_RELAY_WS_URL = 'wss://pulse-online.music2027.workers.dev';

export function getDefaultRelayUrl(): string {
  const envUrl =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_ONLINE_WS_URL as string | undefined)
      : undefined;
  return envUrl && envUrl.trim() ? envUrl.trim() : DEFAULT_RELAY_WS_URL;
}

export function loadRelayUrl(): string {
  try {
    const saved = localStorage.getItem(RELAY_URL_KEY);
    if (saved && saved.trim()) return saved.trim();
  } catch {
    // ignore storage errors
  }
  return getDefaultRelayUrl();
}

export function saveRelayUrl(url: string): void {
  try {
    const clean = url.trim().replace(/\/+$/, '');
    if (clean) {
      localStorage.setItem(RELAY_URL_KEY, clean);
    } else {
      localStorage.removeItem(RELAY_URL_KEY);
    }
  } catch {
    // ignore
  }
}

export function getOrCreateOnlinePlayerId(): string {
  try {
    const existing = localStorage.getItem(PLAYER_ID_KEY);
    if (existing && existing.length >= 6) return existing;
    const id = `p-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
    localStorage.setItem(PLAYER_ID_KEY, id);
    return id;
  } catch {
    return `p-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function normalizeRelayWsUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (trimmed.startsWith('http://')) return `ws://${trimmed.slice(7)}`;
  if (trimmed.startsWith('https://')) return `wss://${trimmed.slice(8)}`;
  if (trimmed.startsWith('ws://') || trimmed.startsWith('wss://')) return trimmed;
  return `wss://${trimmed}`;
}

export function buildRoomWsUrl(baseUrl: string, roomCode: string): string {
  const wsBase = normalizeRelayWsUrl(baseUrl);
  if (!wsBase) return '';
  return `${wsBase}/room/${encodeURIComponent(roomCode.toUpperCase())}`;
}
