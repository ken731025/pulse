import type { ClientMessage, ServerMessage } from './OnlineProtocol';

export type TransportStatus = 'idle' | 'connecting' | 'connected' | 'closed' | 'error';

export interface OnlineTransport {
  readonly roomCode: string;
  connect(): Promise<void>;
  send(msg: ClientMessage): void;
  onMessage(cb: (msg: ServerMessage) => void): () => void;
  onStatus(cb: (status: TransportStatus, detail?: string) => void): () => void;
  close(): void;
}
