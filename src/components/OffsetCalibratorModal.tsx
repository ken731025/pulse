import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bluetooth,
  Camera,
  Check,
  Headphones,
  Mic,
  Play,
  RotateCcw,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { sharedAudioEngine } from '../audio/AudioEngine';
import { CameraWaveDetector, MicBeatDetector, estimateMedianOffsetMs } from '../input/MicBeatDetector';
import {
  BLUETOOTH_HITSOUND_WARN_MS,
  CALIBRATION_BEAT_INTERVAL_MS,
  OFFSET_MAX_MS,
  OFFSET_MIN_MS,
  OFFSET_PRESETS,
  analyzeTimingDeltas,
  clampOffsetMs,
  foldBluetoothTapDelta,
} from '../engine/OffsetDiagnostics';
import type { PlayerSettings } from '../types/game';

interface OffsetCalibratorModalProps {
  settings: PlayerSettings;
  onChange: (next: PlayerSettings) => void;
  onClose: () => void;
}

type CalibMode = 'listen' | 'verify';

interface LiveTapFeedback {
  deltaMs: number;
  label: string;
  color: string;
  seq: number;
}

export const OffsetCalibratorModal: React.FC<OffsetCalibratorModalProps> = ({
  settings,
  onChange,
  onClose,
}) => {
  const [mode, setMode] = useState<CalibMode>('listen');
  const [running, setRunning] = useState(false);
  const [beatPulse, setBeatPulse] = useState(false);
  const [tapFlash, setTapFlash] = useState(false);
  const [taps, setTaps] = useState<number[]>([]);
  const [liveFeedback, setLiveFeedback] = useState<LiveTapFeedback | null>(null);
  const [appliedToast, setAppliedToast] = useState<string>('');
  const [verifyNoteY, setVerifyNoteY] = useState<number>(0);

  // 2027 物理小道具：麥克風拍手偵測 & 選配 WebCam 揮手偵測
  const [micActive, setMicActive] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [micError, setMicError] = useState('');
  const [camActive, setCamActive] = useState(false);
  const [camLevel, setCamLevel] = useState(0);
  const [camError, setCamError] = useState('');
  const micRef = useRef<MicBeatDetector | null>(null);
  const camRef = useRef<CameraWaveDetector | null>(null);
  const handleTapRef = useRef<() => void>(() => {});

  const offsetRef = useRef<number>(settings.offsetMs);
  offsetRef.current = settings.offsetMs;

  const beatStartPerfRef = useRef<number>(0);
  const lastBeatIndexRef = useRef<number>(-1);
  const tapSeqRef = useRef<number>(0);
  const pulseTimerRef = useRef<number | null>(null);
  const tapFlashTimerRef = useRef<number | null>(null);

  const updateOffset = useCallback(
    (nextMs: number, toastMsg?: string) => {
      const clamped = clampOffsetMs(nextMs);
      onChange({ ...settings, offsetMs: clamped });
      if (toastMsg) {
        setAppliedToast(toastMsg);
        window.setTimeout(() => setAppliedToast(''), 2600);
      }
    },
    [onChange, settings]
  );

  const toggleHitsound = useCallback(
    (enable: boolean) => {
      onChange({ ...settings, enableHitsound: enable });
    },
    [onChange, settings]
  );

  // 高精度 rAF 節拍器循環（同時驅動聽拍發聲與試打模式落鍵動畫）
  useEffect(() => {
    if (!running) {
      setBeatPulse(false);
      setVerifyNoteY(0);
      return;
    }

    sharedAudioEngine.unlockForMobile();
    sharedAudioEngine.ensureContext();
    beatStartPerfRef.current = performance.now();
    lastBeatIndexRef.current = -1;

    let rafId = 0;
    const interval = CALIBRATION_BEAT_INTERVAL_MS;

    const tick = (now: number) => {
      const elapsed = now - beatStartPerfRef.current;
      const beatIdx = Math.floor(elapsed / interval);

      if (beatIdx > lastBeatIndexRef.current && elapsed >= 0) {
        lastBeatIndexRef.current = beatIdx;
        sharedAudioEngine.playMetronomeTick(beatIdx % 4 === 0);
        setBeatPulse(true);
        if (pulseTimerRef.current !== null) window.clearTimeout(pulseTimerRef.current);
        pulseTimerRef.current = window.setTimeout(() => setBeatPulse(false), 110);
      }

      // 試打驗證模式：依據目前 offsetMs 同步計算落鍵進度 (0..1，1 = 判定線)
      // 與主遊戲公式完全一致：adjustedSongMs = rawSongMs - offsetMs
      const adjusted = elapsed - offsetRef.current;
      const phase = ((adjusted % interval) + interval) % interval;
      setVerifyNoteY(phase / interval);

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      if (pulseTimerRef.current !== null) window.clearTimeout(pulseTimerRef.current);
    };
  }, [running]);

  const handleTap = useCallback(() => {
    if (!running) return;
    const now = performance.now();
    const interval = CALIBRATION_BEAT_INTERVAL_MS;
    const elapsed = now - beatStartPerfRef.current;

    setTapFlash(true);
    if (tapFlashTimerRef.current !== null) window.clearTimeout(tapFlashTimerRef.current);
    tapFlashTimerRef.current = window.setTimeout(() => setTapFlash(false), 95);

    if (mode === 'listen') {
      // 閉眼聽拍模式：直接量測「按下瞬間」與「最近一次節拍器發聲」的絕對延遲
      const delta = foldBluetoothTapDelta(elapsed, interval);
      setTaps((prev) => [...prev.slice(-15), delta]);
      tapSeqRef.current++;
      setLiveFeedback({
        deltaMs: delta,
        label: delta >= 0 ? `+${delta} ms` : `${delta} ms`,
        color: Math.abs(delta) <= 25 ? '#34d399' : delta > 0 ? '#38bdf8' : '#a78bfa',
        seq: tapSeqRef.current,
      });
    } else {
      // 試打驗證模式：套用目前 offsetMs 後，檢驗相對理想拍點是否已歸零
      const adjusted = elapsed - offsetRef.current;
      const nearestBeat = Math.round(adjusted / interval) * interval;
      const residual = Math.round(adjusted - nearestBeat);
      setTaps((prev) => [...prev.slice(-15), residual]);
      tapSeqRef.current++;
      const absR = Math.abs(residual);
      const label =
        absR <= 20
          ? `PERFECT (${residual >= 0 ? '+' : ''}${residual}ms)`
          : residual > 0
          ? `SLOW (+${residual}ms)`
          : `FAST (${residual}ms)`;
      const color = absR <= 20 ? '#34d399' : absR <= 45 ? '#facc15' : '#fb7185';
      setLiveFeedback({
        deltaMs: residual,
        label,
        color,
        seq: tapSeqRef.current,
      });
    }
  }, [mode, running]);

  // 清理麥克風與相機資源
  useEffect(() => {
    return () => {
      micRef.current?.stop();
      micRef.current = null;
      camRef.current?.stop();
      camRef.current = null;
    };
  }, []);

  const toggleMicCalibrator = useCallback(async () => {
    if (micActive) {
      micRef.current?.stop();
      micRef.current = null;
      setMicActive(false);
      setMicLevel(0);
      return;
    }
    setMicError('');
    const detector = new MicBeatDetector({
      threshold: 0.14,
      cooldownMs: 210,
      onLevel: (rms) => setMicLevel(Math.min(1, rms * 4)),
      onBeat: () => handleTapRef.current(),
      onError: (msg) => {
        setMicError(msg);
        setMicActive(false);
      },
    });
    micRef.current = detector;
    const ok = await detector.start();
    setMicActive(ok);
    if (ok && !running) {
      setMode('listen');
      setTaps([]);
      setRunning(true);
    }
  }, [micActive, running]);

  const toggleCamWave = useCallback(async () => {
    if (camActive) {
      camRef.current?.stop();
      camRef.current = null;
      setCamActive(false);
      setCamLevel(0);
      return;
    }
    setCamError('');
    const detector = new CameraWaveDetector({
      threshold: 0.08,
      cooldownMs: 260,
      onMotion: (lvl) => setCamLevel(lvl),
      onWave: () => handleTapRef.current(),
      onError: (msg) => {
        setCamError(msg);
        setCamActive(false);
      },
    });
    camRef.current = detector;
    const ok = await detector.start();
    setCamActive(ok);
    if (ok && !running) {
      setRunning(true);
    }
  }, [camActive, running]);

  // 鍵盤快捷操作：Space / Enter 敲擊對拍，Esc 關閉
  useEffect(() => {
    handleTapRef.current = handleTap;
  }, [handleTap]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if ((e.code === 'Space' || e.code === 'Enter') && running && !e.repeat) {
        e.preventDefault();
        handleTap();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [running, handleTap, onClose]);

  const diagnostic = useMemo(
    () => analyzeTimingDeltas(taps, mode === 'listen' ? 0 : settings.offsetMs, 4),
    [taps, mode, settings.offsetMs]
  );

  const showBtHitsoundWarning =
    settings.offsetMs >= BLUETOOTH_HITSOUND_WARN_MS && settings.enableHitsound;

  // 散佈尺座標映射：聽拍模式 [-160, +420]ms；試打模式 [-150, +150]ms
  const barMin = mode === 'listen' ? -160 : -150;
  const barMax = mode === 'listen' ? 420 : 150;
  const toPercent = (ms: number) => {
    const clamped = Math.max(barMin, Math.min(barMax, ms));
    return ((clamped - barMin) / (barMax - barMin)) * 100;
  };
  const zeroPct = toPercent(0);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 75,
        background: 'rgba(2, 6, 23, 0.84)',
        backdropFilter: 'blur(10px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
      onClick={onClose}
    >
      <div
        className="glass-panel"
        style={{
          width: 'min(760px, 100%)',
          maxHeight: '92dvh',
          borderRadius: 20,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          border: '1.5px solid rgba(56, 189, 248, 0.42)',
          boxShadow: '0 0 42px rgba(14, 165, 233, 0.22)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '15px 20px',
            borderBottom: '1px solid rgba(148,163,184,0.18)',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                background: 'rgba(56, 189, 248, 0.18)',
                border: '1px solid rgba(56, 189, 248, 0.5)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Headphones size={18} color="#38bdf8" />
            </div>
            <div>
              <div className="font-display" style={{ fontSize: 16, fontWeight: 800, color: '#f8fafc' }}>
                OFFSET CALIBRATION LAB // 藍牙延遲校正與節奏鑑定
              </div>
              <div style={{ fontSize: 11.5, color: '#94a3b8' }}>
                精準揪出「到底係自己甩 beat，定係藍牙耳機慢半拍」
              </div>
            </div>
          </div>

          <button className="neon-btn neon-btn-ghost" style={{ padding: 8 }} onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div
          style={{
            padding: '16px 20px 20px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          {/* 1. 當前 Offset 數值＋快速耳機檔位 */}
          <div
            style={{
              padding: 14,
              borderRadius: 14,
              background: 'rgba(15, 23, 42, 0.78)',
              border: '1px solid rgba(148, 163, 184, 0.2)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Bluetooth size={15} color="#38bdf8" />
                <span style={{ fontSize: 13, fontWeight: 700, color: '#e2e8f0' }}>
                  目前全域音畫延遲補償 (Audio Offset)
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {appliedToast && (
                  <span style={{ fontSize: 11.5, color: '#34d399', fontWeight: 700 }}>
                    ✓ {appliedToast}
                  </span>
                )}
                <strong
                  className="font-display"
                  style={{
                    fontSize: 22,
                    color: settings.offsetMs === 0 ? '#34d399' : '#facc15',
                  }}
                >
                  {settings.offsetMs >= 0 ? `+${settings.offsetMs}` : settings.offsetMs} ms
                </strong>
              </div>
            </div>

            {/* 滑桿 (-300 ~ +500ms) */}
            <input
              type="range"
              className="slider-neon"
              min={OFFSET_MIN_MS}
              max={OFFSET_MAX_MS}
              step={2}
              value={settings.offsetMs}
              onChange={(e) => updateOffset(parseInt(e.target.value, 10))}
            />

            {/* 微調按鈕列 */}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {[-50, -25, -5, 0, 5, 25, 50].map((delta) => (
                <button
                  key={delta}
                  className="neon-btn neon-btn-ghost"
                  style={{ flex: 1, minWidth: 52, padding: '5px 0', fontSize: 11.5, justifyContent: 'center' }}
                  onClick={() =>
                    delta === 0
                      ? updateOffset(0, '已歸零')
                      : updateOffset(settings.offsetMs + delta)
                  }
                >
                  {delta === 0 ? '歸零' : delta > 0 ? `+${delta}` : `${delta}`}
                </button>
              ))}
            </div>

            {/* 一鍵耳機預設檔 */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: 6, marginTop: 2 }}>
              {OFFSET_PRESETS.map((p) => {
                const active = Math.abs(settings.offsetMs - p.offsetMs) <= 8;
                return (
                  <button
                    key={p.id}
                    onClick={() => updateOffset(p.offsetMs, `已套用 ${p.shortLabel}`)}
                    style={{
                      padding: '8px 9px',
                      borderRadius: 10,
                      border: `1.5px solid ${active ? '#38bdf8' : 'rgba(148,163,184,0.2)'}`,
                      background: active ? 'rgba(56, 189, 248, 0.16)' : 'rgba(2, 6, 23, 0.55)',
                      color: active ? '#f8fafc' : '#cbd5e1',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <div className="font-display" style={{ fontSize: 11.5, fontWeight: 700, color: active ? '#38bdf8' : '#e2e8f0' }}>
                      {p.shortLabel}
                    </div>
                    <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 2 }}>{p.hint}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 藍牙耳機專屬打擊音效提醒 */}
          {showBtHitsoundWarning && (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: 12,
                background: 'rgba(250, 204, 21, 0.12)',
                border: '1px solid rgba(250, 204, 21, 0.45)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#fef08a' }}>
                <Volume2 size={16} color="#facc15" />
                <span>
                  偵測到藍牙大延遲補償（+{settings.offsetMs}ms）：建議<strong>關閉即時打擊音效</strong>，避免按鍵聲慢半拍回傳干擾節奏！
                </span>
              </div>
              <button
                className="neon-btn"
                style={{ padding: '5px 12px', fontSize: 11.5 }}
                onClick={() => toggleHitsound(false)}
              >
                <VolumeX size={13} /> 一鍵關閉打擊音
              </button>
            </div>
          )}

          {settings.offsetMs >= BLUETOOTH_HITSOUND_WARN_MS && !settings.enableHitsound && (
            <div
              style={{
                padding: '7px 12px',
                borderRadius: 10,
                background: 'rgba(16, 185, 129, 0.1)',
                border: '1px solid rgba(52, 211, 153, 0.3)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: 11.5,
                color: '#6ee7b7',
              }}
            >
              <span>✓ 已關閉即時打擊音效（藍牙最佳模式，純跟音樂節拍打最準）</span>
              <button
                className="neon-btn neon-btn-ghost"
                style={{ padding: '3px 9px', fontSize: 11 }}
                onClick={() => toggleHitsound(true)}
              >
                重新開啟
              </button>
            </div>
          )}

          {/* 2. 雙模式互動校正器 */}
          <div
            style={{
              padding: 15,
              borderRadius: 14,
              background: 'rgba(7, 11, 24, 0.85)',
              border: '1px solid rgba(56, 189, 248, 0.25)',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <div className="pill-toggle">
                <button
                  className={mode === 'listen' ? 'active' : ''}
                  style={{ fontSize: 12, padding: '6px 12px' }}
                  onClick={() => {
                    setMode('listen');
                    setTaps([]);
                    setLiveFeedback(null);
                  }}
                >
                  🎧 1. 閉眼聽拍抓耳機延遲
                </button>
                <button
                  className={mode === 'verify' ? 'active-pink' : ''}
                  style={{ fontSize: 12, padding: '6px 12px' }}
                  onClick={() => {
                    setMode('verify');
                    setTaps([]);
                    setLiveFeedback(null);
                  }}
                >
                  🎯 2. 視聽落鍵即時試打驗證
                </button>
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  className={`neon-btn ${running ? 'neon-btn-ghost' : 'neon-btn-primary'}`}
                  style={{ padding: '7px 14px', fontSize: 12.5 }}
                  onClick={() => {
                    if (running) {
                      setRunning(false);
                    } else {
                      setTaps([]);
                      setLiveFeedback(null);
                      setRunning(true);
                    }
                  }}
                >
                  {running ? (
                    <>
                      <Square size={13} /> 停止節拍
                    </>
                  ) : (
                    <>
                      <Play size={13} fill="#fff" /> 開始 80 BPM 校準
                    </>
                  )}
                </button>
                {taps.length > 0 && (
                  <button
                    className="neon-btn neon-btn-ghost"
                    style={{ padding: '7px 10px', fontSize: 12 }}
                    onClick={() => {
                      setTaps([]);
                      setLiveFeedback(null);
                    }}
                    title="清除重測"
                  >
                    <RotateCcw size={13} />
                  </button>
                )}
              </div>
            </div>

            <div style={{ fontSize: 12, color: '#94a3b8' }}>
              {mode === 'listen'
                ? '👉 玩法：不要看畫面，純粹「聽到滴答聲」就按空白鍵 SPACE（或點下方大圓鈕）連續敲 8~12 下，就能精準測出藍牙延遲！'
                : '👉 玩法：一邊聽滴答聲、一邊看右邊音符落到藍線時按下 SPACE（或大圓鈕）。若一直出現 SLOW 就把 Offset 調大、FAST 就調小，直到接近 0ms！'}
            </div>

            {/* 互動敲擊區 + 迷你落鍵預覽 */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: mode === 'verify' ? '1fr 130px' : '1fr',
                gap: 12,
                alignItems: 'stretch',
              }}
            >
              {/* 大敲擊感應按鈕 */}
              <button
                type="button"
                disabled={!running}
                onPointerDown={(e) => {
                  e.preventDefault();
                  handleTap();
                }}
                style={{
                  minHeight: 118,
                  borderRadius: 14,
                  border: `2px solid ${
                    tapFlash
                      ? '#38bdf8'
                      : beatPulse && mode === 'verify'
                      ? '#f43f5e'
                      : running
                      ? 'rgba(56, 189, 248, 0.5)'
                      : 'rgba(148, 163, 184, 0.22)'
                  }`,
                  background: tapFlash
                    ? 'linear-gradient(135deg, rgba(56,189,248,0.34), rgba(15,23,42,0.92))'
                    : running
                    ? 'linear-gradient(135deg, rgba(15,23,42,0.9), rgba(30,41,59,0.75))'
                    : 'rgba(15, 23, 42, 0.45)',
                  cursor: running ? 'pointer' : 'default',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  padding: 14,
                  touchAction: 'manipulation',
                  userSelect: 'none',
                  transition: 'border-color 0.08s ease, background 0.08s ease',
                }}
              >
                {!running ? (
                  <div style={{ color: '#94a3b8', fontSize: 13 }}>
                    請先點擊上方「開始 80 BPM 校準」按鈕
                  </div>
                ) : (
                  <>
                    <div
                      className="font-display"
                      style={{
                        fontSize: 22,
                        fontWeight: 900,
                        color: liveFeedback ? liveFeedback.color : '#e2e8f0',
                      }}
                    >
                      {liveFeedback ? liveFeedback.label : '聽節拍按 SPACE 或點這裡！'}
                    </div>
                    <div style={{ fontSize: 12, color: '#94a3b8' }}>
                      已收集 <strong style={{ color: '#f8fafc' }}>{taps.length}</strong> 下
                      {taps.length < 4 ? `（再敲 ${4 - taps.length} 下開始鑑定）` : '（建議敲滿 8~12 下最準）'}
                    </div>
                  </>
                )}
              </button>

              {/* 步驟 2 迷你落鍵軌道預覽 */}
              {mode === 'verify' && (
                <div
                  style={{
                    position: 'relative',
                    height: 118,
                    borderRadius: 12,
                    background: '#020408',
                    border: '1.5px solid #64748b',
                    overflow: 'hidden',
                  }}
                >
                  {/* 判定線 */}
                  <div
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      bottom: 20,
                      height: 4,
                      background: '#38bdf8',
                      boxShadow: '0 0 8px #38bdf8',
                    }}
                  />
                  {/* 下落測試音符 */}
                  {running && (
                    <div
                      style={{
                        position: 'absolute',
                        left: 16,
                        right: 16,
                        top: `${Math.round(verifyNoteY * 94) - 4}px`,
                        height: 10,
                        borderRadius: 3,
                        background: 'linear-gradient(180deg, #ffffff, #38bdf8)',
                        border: '1px solid #bae6fd',
                      }}
                    />
                  )}
                  <div
                    className="font-display"
                    style={{
                      position: 'absolute',
                      bottom: 3,
                      left: 0,
                      right: 0,
                      textAlign: 'center',
                      fontSize: 9,
                      color: '#94a3b8',
                    }}
                  >
                    LIVE SYNC
                  </div>
                </div>
              )}
            </div>

            {/* 視覺化 Timing Bar 誤差散佈尺 */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, color: '#94a3b8', marginBottom: 4 }}>
                <span>FAST ({barMin}ms)</span>
                <span style={{ color: '#34d399', fontWeight: 700 }}>0ms 完美同步</span>
                <span>SLOW (+{barMax}ms 藍牙慢半拍)</span>
              </div>
              <div
                style={{
                  position: 'relative',
                  height: 26,
                  borderRadius: 99,
                  background: 'rgba(15, 23, 42, 0.95)',
                  border: '1px solid rgba(148, 163, 184, 0.28)',
                  overflow: 'hidden',
                }}
              >
                {/* ±35ms PERFECT 綠色區間 */}
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: `${toPercent(-35)}%`,
                    width: `${Math.max(2, toPercent(35) - toPercent(-35))}%`,
                    background: 'rgba(52, 211, 153, 0.16)',
                  }}
                />
                {/* 0ms 中線 */}
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: `${zeroPct}%`,
                    width: 2,
                    background: '#34d399',
                  }}
                />
                {/* 每次敲擊落點 */}
                {taps.map((d, idx) => (
                  <div
                    key={`${idx}-${d}`}
                    style={{
                      position: 'absolute',
                      top: '50%',
                      left: `${toPercent(d)}%`,
                      width: 7,
                      height: 7,
                      borderRadius: '50%',
                      transform: 'translate(-50%, -50%)',
                      background: Math.abs(d) <= 35 ? '#34d399' : d > 0 ? '#38bdf8' : '#a78bfa',
                      opacity: 0.45 + ((idx + 1) / taps.length) * 0.55,
                    }}
                  />
                ))}
                {/* 平均延遲指針 */}
                {diagnostic.verdict !== 'insufficient' && (
                  <div
                    style={{
                      position: 'absolute',
                      top: 2,
                      bottom: 2,
                      left: `${toPercent(diagnostic.meanMs)}%`,
                      width: 3,
                      borderRadius: 2,
                      transform: 'translateX(-50%)',
                      background: '#facc15',
                    }}
                  />
                )}
              </div>
            </div>

            {/* 3. 即時「耳機慢半拍 vs 自己甩 Beat」鑑定結果卡片 */}
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 12,
                background: 'rgba(15, 23, 42, 0.88)',
                border: `1.5px solid ${diagnostic.accentColor}66`,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <span
                  className="badge"
                  style={{
                    background: `${diagnostic.accentColor}24`,
                    color: diagnostic.accentColor,
                    fontSize: 11.5,
                  }}
                >
                  <Activity size={12} /> {diagnostic.badgeText}
                </span>
                {diagnostic.verdict !== 'insufficient' && (
                  <div style={{ fontSize: 12, color: '#cbd5e1', display: 'flex', gap: 12 }}>
                    <span>
                      平均偏移：<strong style={{ color: '#facc15' }}>{diagnostic.meanMs >= 0 ? `+${diagnostic.meanMs}` : diagnostic.meanMs}ms</strong>
                    </span>
                    <span>
                      節奏穩定度：<strong style={{ color: diagnostic.stdDevMs <= 35 ? '#34d399' : '#fb7185' }}>±{diagnostic.stdDevMs}ms</strong>
                    </span>
                  </div>
                )}
              </div>

              <div style={{ fontSize: 14.5, fontWeight: 800, color: '#f8fafc' }}>
                {diagnostic.headline}
              </div>
              <div style={{ fontSize: 12, color: '#94a3b8', lineHeight: 1.5 }}>
                {diagnostic.detail}
              </div>

              {diagnostic.verdict !== 'insufficient' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 2 }}>
                  <button
                    className="neon-btn neon-btn-primary"
                    style={{ padding: '7px 14px', fontSize: 12.5 }}
                    onClick={() => {
                      updateOffset(
                        diagnostic.suggestedOffsetMs,
                        `已套用 ${diagnostic.suggestedOffsetMs >= 0 ? '+' : ''}${diagnostic.suggestedOffsetMs}ms！`
                      );
                      if (mode === 'listen') {
                        setMode('verify');
                        setTaps([]);
                        setLiveFeedback(null);
                      }
                    }}
                  >
                    <Check size={14} /> 套用建議延遲 ({diagnostic.suggestedOffsetMs >= 0 ? `+${diagnostic.suggestedOffsetMs}` : diagnostic.suggestedOffsetMs}ms)
                    {mode === 'listen' ? ' 並切到試打驗證' : ''}
                  </button>
                  {taps.length >= 4 && (
                    <button
                      type="button"
                      className="neon-btn neon-btn-ghost"
                      style={{ padding: '7px 12px', fontSize: 12 }}
                      onClick={() => {
                        const med = estimateMedianOffsetMs(taps);
                        updateOffset(med, `已套用中位數延遲 ${med >= 0 ? '+' : ''}${med}ms！`);
                      }}
                    >
                      套用中位數 ({estimateMedianOffsetMs(taps) >= 0 ? '+' : ''}{estimateMedianOffsetMs(taps)}ms)
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* 4. 2027 物理小道具：麥克風拍手校準 & 選配 WebCam 揮手節拍 */}
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 12,
                background: 'rgba(15, 23, 42, 0.78)',
                border: '1px solid rgba(56, 189, 248, 0.28)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ fontSize: 12.5, fontWeight: 800, color: '#7dd3fc' }}>
                2027 免裝備物理小道具（選配，需手動開啟權限）
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <button
                  type="button"
                  className={`neon-btn ${micActive ? 'neon-btn-primary' : 'neon-btn-ghost'}`}
                  style={{ padding: '6px 12px', fontSize: 12 }}
                  onClick={() => void toggleMicCalibrator()}
                >
                  <Mic size={14} /> {micActive ? '停止拍手偵測' : '麥克風拍手自動對拍'}
                </button>
                <button
                  type="button"
                  className={`neon-btn ${camActive ? 'neon-btn-primary' : 'neon-btn-ghost'}`}
                  style={{ padding: '6px 12px', fontSize: 12 }}
                  onClick={() => void toggleCamWave()}
                >
                  <Camera size={14} /> {camActive ? '關閉揮手相機' : '相機揮手打拍'}
                </button>
                <label style={{ fontSize: 12, color: '#cbd5e1', display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={settings.clapModeEnabled === true}
                    onChange={(e) => onChange({ ...settings, clapModeEnabled: e.target.checked })}
                  />
                  打歌開啟拍手同樂（Clap Mode）
                </label>
              </div>
              {(micActive || camActive) && (
                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  {micActive && (
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 10, color: '#94a3b8', marginBottom: 3 }}>麥克風音量能量</div>
                      <div style={{ height: 6, borderRadius: 999, background: '#020617', overflow: 'hidden' }}>
                        <div style={{ width: `${Math.round(micLevel * 100)}%`, height: '100%', background: '#34d399' }} />
                      </div>
                    </div>
                  )}
                  {camActive && (
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 10, color: '#94a3b8', marginBottom: 3 }}>相機揮手動態</div>
                      <div style={{ height: 6, borderRadius: 999, background: '#020617', overflow: 'hidden' }}>
                        <div style={{ width: `${Math.round(camLevel * 100)}%`, height: '100%', background: '#e879f9' }} />
                      </div>
                    </div>
                  )}
                </div>
              )}
              {(micError || camError) && (
                <div style={{ fontSize: 11, color: '#fb7185' }}>{micError || camError}</div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
