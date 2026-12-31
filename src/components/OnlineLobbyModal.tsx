import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Crown,
  LogOut,
  Plus,
  Server,
  UserMinus,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import {
  getOrCreateOnlinePlayerId,
  loadRelayUrl,
  saveRelayUrl,
} from '../online/OnlineConfig';
import {
  generateRoomCode,
  MAX_ROOM_PLAYERS,
  MIN_ROOM_PLAYERS,
  normalizeRoomCode,
  ONLINE_EMOTE_PRESETS,
  type OnlineMatchMode,
  type OnlineRole,
} from '../online/OnlineProtocol';
import { OnlineSession, type OnlineSessionSnapshot } from '../online/OnlineSession';
import { WebSocketTransport } from '../online/WebSocketTransport';
import { drawQrToCanvas } from '../social/QrMatrix';
import type { PulseChart } from '../types/chart';
import type { GaugeMode, PlayerSettings } from '../types/game';
import './OnlineLobbyModal.css';

function isShareableChart(chart: PulseChart): boolean {
  return (
    chart.sourceType === 'builtin' ||
    chart.sourceType === 'youtube' ||
    chart.id.startsWith('bms-cranky-j219')
  );
}

function QrCodeBox({ url }: { url: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx || !url) return;
    drawQrToCanvas(ctx, url, 0, 0, 272, '#0b1120', '#ffffff');
  }, [url]);
  return <canvas ref={ref} width={272} height={272} aria-label="房間邀請 QR Code" />;
}

interface Props {
  charts: PulseChart[];
  settings: PlayerSettings;
  activeChart?: PulseChart | null;
  session: OnlineSession | null;
  initialRoomCode?: string;
  onSessionChange: (session: OnlineSession | null) => void;
  onUpdateSettings?: (next: PlayerSettings) => void;
  onClose: () => void;
}

const GAUGE_OPTIONS: [GaugeMode, string][] = [
  ['practice-nofail', '練習不關門'],
  ['bm98-normal', 'BM98 標準'],
  ['survival', 'SURVIVAL'],
  ['ex-hard', 'EX-HARD'],
];

export const OnlineLobbyModal: React.FC<Props> = ({
  charts,
  settings,
  activeChart,
  session,
  initialRoomCode = '',
  onSessionChange,
  onUpdateSettings,
  onClose,
}) => {
  const sharedCharts = useMemo(() => charts.filter(isShareableChart), [charts]);
  const [relayUrl, setRelayUrl] = useState<string>(() => loadRelayUrl());
  const [showRelayConfig, setShowRelayConfig] = useState<boolean>(() => !loadRelayUrl());
  const [joinCode, setJoinCode] = useState<string>(() => normalizeRoomCode(initialRoomCode));
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);
  const [snap, setSnap] = useState<OnlineSessionSnapshot | null>(() => session?.getSnapshot() ?? null);

  useEffect(() => {
    if (!session) {
      setSnap(null);
      return;
    }
    return session.subscribe(setSnap);
  }, [session]);

  useEffect(() => {
    if (initialRoomCode) setJoinCode(normalizeRoomCode(initialRoomCode));
  }, [initialRoomCode]);

  const room = snap?.room ?? null;
  const isHost = Boolean(room && snap && room.hostId === snap.playerId);
  const me = room?.players.find((p) => p.id === snap?.playerId);
  const readyCount = room?.players.filter((p) => p.connected && p.ready).length ?? 0;
  const connectedCount = room?.players.filter((p) => p.connected).length ?? 0;

  const inviteUrl = useMemo(() => {
    if (!room || typeof window === 'undefined') return '';
    return `${window.location.origin}${window.location.pathname}#room=${room.roomCode}`;
  }, [room?.roomCode]);

  const connectRoom = async (code: string, role: OnlineRole = 'player') => {
    const cleanCode = normalizeRoomCode(code);
    if (cleanCode.length < 4) {
      setLocalError('請輸入 4～6 碼房間代碼');
      return;
    }
    const cleanUrl = relayUrl.trim().replace(/\/+$/, '');
    if (!cleanUrl) {
      setShowRelayConfig(true);
      setLocalError('請先填入 Cloudflare Worker 連線伺服器網址（例如 wss://pulse-online.xxx.workers.dev）');
      return;
    }

    setBusy(true);
    setLocalError(null);
    saveRelayUrl(cleanUrl);
    try {
      const playerId = getOrCreateOnlinePlayerId();
      const transport = new WebSocketTransport(cleanUrl, cleanCode);
      const nextSession = new OnlineSession(transport, playerId, settings.playerName || 'PLAYER');
      const startChart = (activeChart && isShareableChart(activeChart) ? activeChart : sharedCharts[0]);
      await nextSession.connectAndJoin(
        startChart
          ? {
              chartId: startChart.id,
              chartTitle: `${startChart.title} [${startChart.keyMode.toUpperCase()} ${startChart.difficulty}]`,
              keyMode: startChart.keyMode,
              gaugeMode: settings.gaugeMode,
              role,
            }
          : {
              chartId: 'bms-cranky-j219-5k+s',
              chartTitle: 'J219',
              keyMode: '5k+s',
              gaugeMode: settings.gaugeMode,
              role,
            }
      );
      onSessionChange(nextSession);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : '連線失敗，請檢查伺服器網址');
    } finally {
      setBusy(false);
    }
  };

  const handleLeave = () => {
    session?.leave();
    onSessionChange(null);
    setLocalError(null);
  };

  const handleCopy = async (kind: 'code' | 'link', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const errorText = localError || snap?.errorMessage || null;

  return (
    <div className="online-dialog-backdrop" onClick={onClose}>
      <div
        className="online-dialog"
        role="dialog"
        aria-label="多人連線對戰大廳"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
          e.stopPropagation();
        }}
      >
        <header className="online-header">
          <Users size={21} color="#34d399" />
          <h2 className="font-display">連線對戰</h2>
          <span className="font-display">2–8 PLAYERS // LIVE</span>
          <button
            type="button"
            className="online-close"
            aria-label="關閉連線大廳"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </header>

        <div className="online-body">
          {errorText && (
            <div className="online-error" role="alert">
              <AlertTriangle size={16} style={{ flex: 'none' }} />
              <span>{errorText}</span>
            </div>
          )}

          {!room && (
            <>
              <div className="online-entry-grid">
                <section className="online-card">
                  <h3>建立多人房間</h3>
                  <p>
                    產生 6 碼房號與邀請連結／QR Code，支援 <strong>2～8 位玩家</strong>同步開戰、即時排行與同房再戰。
                  </p>
                  <button
                    type="button"
                    className="neon-btn neon-btn-primary"
                    disabled={busy}
                    onClick={() => void connectRoom(generateRoomCode())}
                    style={{ marginTop: 'auto' }}
                  >
                    <Plus size={16} /> {busy ? '連線中...' : '建立房間'}
                  </button>
                </section>

                <section className="online-card">
                  <h3>輸入房號加入</h3>
                  <input
                    type="text"
                    className="online-input online-code-input font-display"
                    placeholder="ABC123"
                    maxLength={6}
                    value={joinCode}
                    onChange={(e) => setJoinCode(normalizeRoomCode(e.target.value))}
                  />
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="neon-btn"
                      style={{ flex: 1 }}
                      disabled={busy || joinCode.length < 4}
                      onClick={() => void connectRoom(joinCode, 'player')}
                    >
                      <Wifi size={16} /> {busy ? '連線中...' : '加入房間'}
                    </button>
                    <button
                      type="button"
                      className="neon-btn neon-btn-ghost"
                      disabled={busy || joinCode.length < 4}
                      onClick={() => void connectRoom(joinCode, 'spectator')}
                    >
                      旁觀應援
                    </button>
                  </div>
                </section>
              </div>

              <div className="online-relay-box">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#cbd5e1', fontWeight: 700 }}>
                    <Server size={14} color="#38bdf8" /> 連線伺服器（Cloudflare Worker）
                  </span>
                  <button
                    type="button"
                    className="neon-btn neon-btn-ghost"
                    style={{ padding: '4px 10px', fontSize: 11 }}
                    onClick={() => setShowRelayConfig((v) => !v)}
                  >
                    {showRelayConfig ? '收合設定' : relayUrl ? '修改網址' : '設定網址'}
                  </button>
                </div>
                {showRelayConfig && (
                  <>
                    <input
                      type="text"
                      className="online-input"
                      placeholder="wss://pulse-online.<your-subdomain>.workers.dev"
                      value={relayUrl}
                      onChange={(e) => setRelayUrl(e.target.value)}
                    />
                    <div style={{ fontSize: 11, color: '#64748b' }}>
                      本機開發可填 <code>ws://127.0.0.1:8787</code>；正式部署請在 <code>worker/</code> 執行 <code>npx wrangler deploy</code> 後貼上 Worker 網址。
                    </div>
                  </>
                )}
              </div>
            </>
          )}

          {room && (
            <div className="online-room-layout">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="online-code-banner">
                  <div>
                    <div style={{ fontSize: 11, color: '#94a3b8' }}>房間代碼（上限 {MAX_ROOM_PLAYERS} 人）</div>
                    <div className="online-code-big font-display">{room.roomCode}</div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="neon-btn neon-btn-ghost"
                      style={{ padding: '6px 10px', fontSize: 12 }}
                      onClick={() => void handleCopy('code', room.roomCode)}
                    >
                      {copied === 'code' ? <Check size={14} /> : <Copy size={14} />} 房號
                    </button>
                    <button
                      type="button"
                      className="neon-btn"
                      style={{ padding: '6px 10px', fontSize: 12 }}
                      onClick={() => void handleCopy('link', inviteUrl)}
                    >
                      {copied === 'link' ? <Check size={14} /> : <Copy size={14} />} 邀請連結
                    </button>
                  </div>
                </div>

                <div className="online-player-list" aria-label="房間玩家列表">
                  {room.players.map((p) => (
                    <div key={p.id} className="online-player-row">
                      <span className="online-player-dot" style={{ background: p.color }} />
                      <span className="online-player-name">
                        {p.isHost && <Crown size={14} color="#facc15" />}
                        {p.name}
                        {p.id === snap?.playerId && (
                          <small style={{ color: '#67e8f9', fontWeight: 600 }}>（你）</small>
                        )}
                      </span>
                      <span className="online-player-meta">
                        {p.id === snap?.playerId && snap?.pingMs ? (
                          <span style={{ color: '#94a3b8' }}>{snap.pingMs}ms</span>
                        ) : null}
                        {p.connected ? (
                          p.ready ? (
                            <span className="online-badge-ready">READY</span>
                          ) : (
                            <span className="online-badge-wait">等待中</span>
                          )
                        ) : (
                          <span className="online-badge-wait" style={{ color: '#fb7185' }}>離線</span>
                        )}
                        {isHost && p.id !== snap?.playerId && (
                          <button
                            type="button"
                            className="online-close"
                            style={{ width: 24, height: 24, marginLeft: 2 }}
                            title="移出房間"
                            onClick={() => session?.kick(p.id)}
                          >
                            <UserMinus size={13} />
                          </button>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="online-card" style={{ padding: 12 }}>
                  <div style={{ fontSize: 11.5, color: '#94a3b8', fontWeight: 700 }}>
                    對戰曲目（{isHost ? '房主可切換' : '由房主選擇'}）
                  </div>
                  {isHost ? (
                    <select
                      className="online-input"
                      value={room.chartId}
                      disabled={room.phase !== 'lobby'}
                      onChange={(e) => {
                        const found = sharedCharts.find((c) => c.id === e.target.value);
                        if (found) {
                          session?.selectChart(
                            found.id,
                            `${found.title} [${found.keyMode.toUpperCase()} ${found.difficulty}]`,
                            found.keyMode
                          );
                        }
                      }}
                    >
                      {sharedCharts.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.title} · {c.keyMode.toUpperCase()} {c.difficulty} ★{c.level}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: '#f8fafc' }}>
                      {room.chartTitle}
                    </div>
                  )}

                  <div style={{ fontSize: 11.5, color: '#94a3b8', fontWeight: 700, marginTop: 4 }}>
                    對戰賽制（2–4 人支援接力賽）
                  </div>
                  {isHost ? (
                    <select
                      className="online-input"
                      value={room.matchMode ?? 'versus'}
                      disabled={room.phase !== 'lobby'}
                      onChange={(e) =>
                        session?.updateRules(room.gaugeMode, e.target.value as OnlineMatchMode)
                      }
                    >
                      <option value="versus">經典競賽（每人獨立得分）</option>
                      <option value="relay">接力賽 TAG / RELAY（每 8 小節交棒）</option>
                    </select>
                  ) : (
                    <div style={{ fontSize: 12.5, color: '#67e8f9', fontWeight: 700 }}>
                      {room.matchMode === 'relay' ? '接力賽 TAG / RELAY（每 8 小節交棒）' : '經典競賽'}
                    </div>
                  )}

                  <div style={{ fontSize: 11.5, color: '#94a3b8', fontWeight: 700, marginTop: 4 }}>
                    血條規則（已鎖定停用 Chrono-Warp）
                  </div>
                  {isHost ? (
                    <select
                      className="online-input"
                      value={room.gaugeMode}
                      disabled={room.phase !== 'lobby'}
                      onChange={(e) =>
                        session?.updateRules(e.target.value as GaugeMode, room.matchMode ?? 'versus')
                      }
                    >
                      {GAUGE_OPTIONS.map(([val, label]) => (
                        <option key={val} value={val}>
                          {label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div style={{ fontSize: 12.5, color: '#cbd5e1' }}>
                      {GAUGE_OPTIONS.find(([v]) => v === room.gaugeMode)?.[1] ?? room.gaugeMode}
                    </div>
                  )}
                  <div style={{ marginTop: 6, fontSize: 11, color: '#94a3b8' }}>
                    觀眾應援：{room.spectatorCount ?? 0} 人
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                    {ONLINE_EMOTE_PRESETS.slice(0, 6).map((em) => (
                      <button
                        key={em}
                        type="button"
                        className="neon-btn neon-btn-ghost"
                        style={{ padding: '4px 8px', fontSize: 13 }}
                        onClick={() => session?.sendEmote(em)}
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                </div>

                {inviteUrl && (
                  <div className="online-qr-wrap">
                    <QrCodeBox url={inviteUrl} />
                    <span style={{ fontSize: 11, color: '#94a3b8' }}>手機掃碼直接進房</span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <footer className="online-footer">
          {room ? (
            <>
              <button type="button" className="neon-btn neon-btn-ghost" onClick={handleLeave}>
                <LogOut size={15} /> 離開房間
              </button>
              {room.players.length === 2 && onUpdateSettings && (
                <button
                  type="button"
                  className={`neon-btn ${settings.showOnlineOpponentView ? '' : 'neon-btn-ghost'}`}
                  style={{ padding: '6px 10px', fontSize: 12 }}
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      showOnlineOpponentView: !settings.showOnlineOpponentView,
                    })
                  }
                >
                  {settings.showOnlineOpponentView ? '對手畫面：開' : '對手畫面：關'}
                </button>
              )}
              <div style={{ fontSize: 12, color: '#94a3b8' }}>
                {connectedCount < MIN_ROOM_PLAYERS
                  ? `至少需要 ${MIN_ROOM_PLAYERS} 人才能開始（目前 ${connectedCount} 人）`
                  : `已準備 ${readyCount} / ${connectedCount} 人（全員準備自動倒數起跑）`}
              </div>
              <button
                type="button"
                className={`neon-btn ${me?.ready ? 'neon-btn-ghost' : 'neon-btn-primary'}`}
                disabled={room.phase !== 'lobby'}
                onClick={() => session?.setReady(!me?.ready)}
              >
                <Check size={16} strokeWidth={3} />
                {me?.ready ? '取消準備' : '準備好了！'}
              </button>
            </>
          ) : (
            <>
              <span style={{ fontSize: 11.5, color: '#64748b' }}>
                僅開放內建／J219／YouTube 共享曲目連線，判定與音訊皆在本地高精度執行
              </span>
              <button type="button" className="neon-btn neon-btn-ghost" onClick={onClose}>
                關閉
              </button>
            </>
          )}
        </footer>
      </div>
    </div>
  );
};
