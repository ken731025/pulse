import { MAX_ROOM_PLAYERS, isValidRoomCode, normalizeRoomCode } from '../../src/online/OnlineProtocol';
import { PulseRoomCore, type SocketLike } from '../../src/online/PulseRoomCore';

export interface Env {
  PULSE_ROOMS: DurableObjectNamespace;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export class PulseRoom {
  private readonly core: PulseRoomCore;

  constructor(private readonly state: DurableObjectState) {
    this.core = new PulseRoomCore(state.id.name ?? 'PULSE');
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response(JSON.stringify(this.core.getState()), {
        headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
      });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();

    const sock: SocketLike = {
      send: (d) => server.send(d),
      close: (c, r) => server.close(c, r),
    };

    server.addEventListener('message', (event) => {
      if (typeof event.data === 'string') {
        this.core.handleRawMessage(sock, event.data);
      }
    });
    server.addEventListener('close', () => this.core.handleDisconnect(sock));
    server.addEventListener('error', () => this.core.handleDisconnect(sock));

    return new Response(null, { status: 101, webSocket: client });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    const url = new URL(request.url);
    if (url.pathname === '/health') {
      return new Response(JSON.stringify({ ok: true, maxPlayers: MAX_ROOM_PLAYERS }), {
        headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
      });
    }
    const match = url.pathname.match(/^\/room\/([A-Za-z0-9_-]+)$/);
    if (!match) {
      return new Response('PULSE Online Relay Ready', { status: 200, headers: CORS_HEADERS });
    }
    const code = normalizeRoomCode(match[1]);
    if (!isValidRoomCode(code)) {
      return new Response(JSON.stringify({ error: 'Invalid room code' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
      });
    }
    const id = env.PULSE_ROOMS.idFromName(code);
    const stub = env.PULSE_ROOMS.get(id);
    return stub.fetch(request);
  },
};
