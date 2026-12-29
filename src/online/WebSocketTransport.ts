import { buildRoomWsUrl } from './OnlineConfig';
import { validateServerMessage, type ClientMessage, type ServerMessage } from './OnlineProtocol';
import type { OnlineTransport, TransportStatus } from './OnlineTransport';

export class WebSocketTransport implements OnlineTransport {
  public readonly roomCode: string;
  private readonly wsUrl: string;
  private socket: WebSocket | null = null;
  private messageListeners = new Set<(msg: ServerMessage) => void>();
  private statusListeners = new Set<(status: TransportStatus, detail?: string) => void>();
  private status: TransportStatus = 'idle';

  constructor(baseRelayUrl: string, roomCode: string) {
    this.roomCode = roomCode.toUpperCase();
    this.wsUrl = buildRoomWsUrl(baseRelayUrl, this.roomCode);
  }

  private emitStatus(status: TransportStatus, detail?: string): void {
    this.status = status;
    for (const cb of this.statusListeners) cb(status, detail);
  }

  public connect(): Promise<void> {
    if (!this.wsUrl) {
      this.emitStatus('error', '尚未設定連線伺服器網址');
      return Promise.reject(new Error('尚未設定連線伺服器網址'));
    }

    this.emitStatus('connecting');
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = globalThis.setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            this.socket?.close();
          } catch {
            // ignore
          }
          this.emitStatus('error', '連線逾時，請確認伺服器網址與網路狀態');
          reject(new Error('連線逾時'));
        }
      }, 9000);

      try {
        const ws = new WebSocket(this.wsUrl);
        this.socket = ws;

        ws.addEventListener('open', () => {
          if (settled) return;
          settled = true;
          globalThis.clearTimeout(timer);
          this.emitStatus('connected');
          resolve();
        });

        ws.addEventListener('message', (event) => {
          if (typeof event.data !== 'string') return;
          try {
            const parsed = JSON.parse(event.data);
            const validated = validateServerMessage(parsed);
            if (!validated) return;
            for (const cb of this.messageListeners) cb(validated);
          } catch {
            // ignore malformed frames
          }
        });

        ws.addEventListener('error', () => {
          if (!settled) {
            settled = true;
            globalThis.clearTimeout(timer);
            this.emitStatus('error', '無法連線至對戰伺服器');
            reject(new Error('無法連線至對戰伺服器'));
          } else if (this.status !== 'closed') {
            this.emitStatus('error', '連線中斷');
          }
        });

        ws.addEventListener('close', (ev) => {
          globalThis.clearTimeout(timer);
          if (!settled) {
            settled = true;
            this.emitStatus('error', ev.reason || '連線已關閉');
            reject(new Error(ev.reason || '連線已關閉'));
            return;
          }
          if (this.status !== 'closed') {
            this.emitStatus('closed', ev.reason || undefined);
          }
        });
      } catch (err) {
        globalThis.clearTimeout(timer);
        this.emitStatus('error', '伺服器網址格式不正確');
        reject(err instanceof Error ? err : new Error('無法建立連線'));
      }
    });
  }

  public send(msg: ClientMessage): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
    try {
      this.socket.send(JSON.stringify(msg));
    } catch {
      // ignore send failures
    }
  }

  public onMessage(cb: (msg: ServerMessage) => void): () => void {
    this.messageListeners.add(cb);
    return () => this.messageListeners.delete(cb);
  }

  public onStatus(cb: (status: TransportStatus, detail?: string) => void): () => void {
    this.statusListeners.add(cb);
    return () => this.statusListeners.delete(cb);
  }

  public close(): void {
    this.emitStatus('closed');
    if (this.socket) {
      try {
        this.socket.close(1000, 'Client closed');
      } catch {
        // ignore
      }
      this.socket = null;
    }
  }
}
