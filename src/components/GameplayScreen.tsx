import React, { useEffect, useRef, useState } from 'react';
import {
  Columns2,
  PanelLeft,
  Pause,
  Play,
  RotateCcw,
  Sliders,
  XCircle,
} from 'lucide-react';
import { sharedAudioEngine } from '../audio/AudioEngine';
import { renderDemoTrackAudio } from '../audio/SynthDemoTracks';
import { YouTubePlayerController, type YouTubePlayerStatus } from '../audio/YouTubeClock';
import { CanvasRenderer } from '../engine/CanvasRenderer';
import { GameEngine } from '../engine/GameEngine';
import { ProceduralBga } from '../engine/ProceduralBga';
import type { LayoutMode, PulseChart } from '../types/chart';
import type { PlayerSettings, PlayResult } from '../types/game';

interface GameplayScreenProps {
  chart: PulseChart;
  settings: PlayerSettings;
  onUpdateSettings: (next: PlayerSettings) => void;
  onUpdateChartOffset?: (chartId: string, offsetMs: number) => void;
  onComplete: (result: PlayResult) => void;
  onExit: () => void;
  startFromMs?: number;
}

interface HudSnapshot {
  score: number;
  exScore: number;
  combo: number;
  gauge: number;
  accuracy: number;
  progress: number;
  currentTimeMs: number;
}

export const GameplayScreen: React.FC<GameplayScreenProps> = ({
  chart,
  settings,
  onUpdateSettings,
  onUpdateChartOffset,
  onComplete,
  onExit,
  startFromMs = 0,
}) => {
  const trackCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgaCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const ytCtrlRef = useRef<YouTubePlayerController | null>(null);

  const engineRef = useRef<GameEngine | null>(null);
  const rendererRef = useRef<CanvasRenderer>(new CanvasRenderer());
  const proceduralBgaRef = useRef<ProceduralBga>(new ProceduralBga());
  const bmsImagesRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const bmsBgaUrlsRef = useRef<string[]>([]);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const isYouTube = Boolean(chart.youtubeVideoId);
  const [chartOffsetMs, setChartOffsetMs] = useState<number>(chart.offsetMs || 0);
  const chartOffsetRef = useRef<number>(chart.offsetMs || 0);
  chartOffsetRef.current = chartOffsetMs;

  const [ytStatus, setYtStatus] = useState<YouTubePlayerStatus>('loading');
  const [ytNeedsClick, setYtNeedsClick] = useState(false);
  const [ytDurationMs, setYtDurationMs] = useState(chart.durationMs);
  const ytDurationRef = useRef(chart.durationMs);
  ytDurationRef.current = ytDurationMs;

  const [loadingMsg, setLoadingMsg] = useState<string>('正在初始化音訊與影片資源...');
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const finishedRef = useRef(false);

  const [videoRect, setVideoRect] = useState({ x: 320, y: 58, w: 640, h: 480 });
  const [hud, setHud] = useState<HudSnapshot>({
    score: 0,
    exScore: 0,
    combo: 0,
    gauge: settings.gaugeMode === 'arcade-hard' ? 100 : 20,
    accuracy: 100,
    progress: 0,
    currentTimeMs: -1800,
  });

  // 根據設定同步音量
  useEffect(() => {
    sharedAudioEngine.setVolumes(
      settings.masterVolume,
      settings.hitsoundVolume,
      settings.enableHitsound
    );
    ytCtrlRef.current?.setVolume(settings.masterVolume);
  }, [settings.masterVolume, settings.hitsoundVolume, settings.enableHitsound]);

  // 載入曲目資源並啟動主迴圈
  useEffect(() => {
    let cancelled = false;
    let rafId = 0;
    let autoplayTimer = 0;

    setChartOffsetMs(chart.offsetMs || 0);
    setYtDurationMs(chart.durationMs);
    setYtNeedsClick(false);

    const engine = new GameEngine(chart, settingsRef.current.gaugeMode);
    engineRef.current = engine;
    finishedRef.current = false;
    pausedRef.current = false;
    setPaused(false);

    const initResources = async () => {
      try {
        sharedAudioEngine.ensureContext();
        sharedAudioEngine.setVolumes(
          settingsRef.current.masterVolume,
          settingsRef.current.hitsoundVolume,
          settingsRef.current.enableHitsound
        );

        // 1. 載入音訊／影片來源
        if (chart.youtubeVideoId && ytContainerRef.current) {
          setLoadingMsg('正在連接 YouTube 官方高畫質播放器...');
          const ytCtrl = new YouTubePlayerController();
          ytCtrlRef.current = ytCtrl;
          await ytCtrl.mount(
            ytContainerRef.current,
            chart.youtubeVideoId,
            settingsRef.current.masterVolume,
            startFromMs / 1000,
            {
              onStatus: (st) => {
                if (cancelled) return;
                setYtStatus(st);
                if (st === 'playing') {
                  setLoadingMsg('');
                  setYtNeedsClick(false);
                } else if (st === 'ready') {
                  setLoadingMsg('');
                  autoplayTimer = window.setTimeout(() => {
                    if (!cancelled && ytCtrl.getStatus() !== 'playing') {
                      setYtNeedsClick(true);
                    }
                  }, 1400);
                } else if (st === 'ended' && !finishedRef.current) {
                  finishedRef.current = true;
                  onComplete(engine.buildResult());
                } else if (st === 'error') {
                  setLoadingMsg('此 YouTube 影片無法嵌入或載入失敗，請返回換曲或改用本機檔案。');
                }
              },
              onDuration: (durMs) => {
                if (!cancelled && durMs > 5000) {
                  setYtDurationMs(durMs);
                }
              },
            }
          );
          if (cancelled) {
            ytCtrl.destroy();
            return;
          }
        } else if (chart.sourceType === 'builtin') {
          setLoadingMsg('正在合成高音質電子樂音軌...');
          const buf = await renderDemoTrackAudio(chart.songGroupId ?? 'demo-neon-pulse-98');
          if (cancelled) return;
          sharedAudioEngine.loadAudioBuffer(buf, videoRef.current);
          setLoadingMsg('');
          sharedAudioEngine.start(1800, startFromMs, 1.0);
        } else if (chart.sourceType === 'bms' && chart.bmsAudioFiles) {
          setLoadingMsg(`正在載入 BM98 Keysound 音檔 (0/${chart.bmsAudioFiles.size})...`);
          await sharedAudioEngine.loadBmsSounds(
            chart.bmsAudioFiles,
            chart.bgmEvents,
            (loaded, total) => {
              if (!cancelled) {
                setLoadingMsg(`正在載入 BM98 Keysound 音檔 (${loaded}/${total})...`);
              }
            }
          );
          // 預載 BMS BGA 圖片
          if (chart.bmsBgaFiles && chart.bmsBgaFiles.size > 0) {
            bmsImagesRef.current.clear();
            for (const [id, file] of chart.bmsBgaFiles.entries()) {
              if (/\.(png|jpe?g|bmp|gif|webp)$/i.test(file.name)) {
                const url = URL.createObjectURL(file);
                bmsBgaUrlsRef.current.push(url);
                const img = new Image();
                img.src = url;
                bmsImagesRef.current.set(id, img);
              }
            }
          }
          if (cancelled) return;
          setLoadingMsg('');
          sharedAudioEngine.start(1800, startFromMs, 1.0);
        } else if (chart.audioUrl || chart.videoUrl) {
          setLoadingMsg('正在解碼本機音訊與同步影片...');
          const mediaUrl = chart.audioUrl ?? chart.videoUrl!;
          try {
            const resp = await fetch(mediaUrl);
            const arr = await resp.arrayBuffer();
            const decoded = await sharedAudioEngine.ensureContext().decodeAudioData(arr);
            if (cancelled) return;
            sharedAudioEngine.loadAudioBuffer(decoded, videoRef.current);
          } catch {
            if (videoRef.current) {
              sharedAudioEngine.loadVideoAsAudio(videoRef.current);
            }
          }
          if (cancelled) return;
          setLoadingMsg('');
          sharedAudioEngine.start(1800, startFromMs, 1.0);
        }

        // 啟動高幀率動畫循環
        let lastFrameTime = performance.now();
        let lastHudUpdate = 0;
        let lastRectSig = '';

        const loop = (now: number) => {
          if (cancelled) return;
          const dtSec = Math.min(0.05, (now - lastFrameTime) / 1000);
          lastFrameTime = now;

          const curSettings = settingsRef.current;
          const ytActive = Boolean(chart.youtubeVideoId && ytCtrlRef.current);
          const rawSongMs = ytActive
            ? ytCtrlRef.current!.getCurrentTimeMs()
            : sharedAudioEngine.getCurrentTimeMs();
          const adjustedSongMs = rawSongMs - curSettings.offsetMs - chartOffsetRef.current;
          const activeDurationMs = ytActive ? ytDurationRef.current : chart.durationMs;

          const clockRunning = ytActive
            ? ytCtrlRef.current!.isPlaying()
            : !pausedRef.current;

          if (!pausedRef.current && clockRunning) {
            if (!ytActive) {
              sharedAudioEngine.syncVideoElement(videoRef.current);
            }
            engine.update(adjustedSongMs, now, dtSec);
          }

          // 繪製主軌道 Canvas
          const canvas = trackCanvasRef.current;
          if (canvas) {
            const dpr = window.devicePixelRatio || 1;
            const rect = canvas.getBoundingClientRect();
            const targetW = Math.round(rect.width * dpr);
            const targetH = Math.round(rect.height * dpr);
            if (canvas.width !== targetW || canvas.height !== targetH) {
              canvas.width = targetW;
              canvas.height = targetH;
            }
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.save();
              ctx.scale(dpr, dpr);
              const metrics = rendererRef.current.render(
                ctx,
                rect.width,
                rect.height,
                engine,
                curSettings,
                adjustedSongMs,
                now,
                dtSec
              );
              ctx.restore();

              const sig = `${Math.round(metrics.videoRect.x)}-${Math.round(metrics.videoRect.w)}-${Math.round(metrics.videoRect.h)}`;
              if (sig !== lastRectSig) {
                lastRectSig = sig;
                setVideoRect(metrics.videoRect);
              }
            }
          }

          // 繪製 Procedural BGA 或 BMS 圖片 BGA（僅非影片與非 YouTube 時）
          const bgaCanvas = bgaCanvasRef.current;
          if (bgaCanvas && !chart.videoUrl && !chart.youtubeVideoId) {
            const rect = bgaCanvas.getBoundingClientRect();
            const bw = Math.max(1, Math.round(rect.width));
            const bh = Math.max(1, Math.round(rect.height));
            if (bgaCanvas.width !== bw || bgaCanvas.height !== bh) {
              bgaCanvas.width = bw;
              bgaCanvas.height = bh;
            }
            const bctx = bgaCanvas.getContext('2d');
            if (bctx) {
              if (chart.sourceType === 'bms' && bmsImagesRef.current.size > 0) {
                drawBmsBga(bctx, bw, bh, chart, bmsImagesRef.current, adjustedSongMs, engine);
              } else {
                proceduralBgaRef.current.render(
                  bctx,
                  bw,
                  bh,
                  chart.proceduralTheme ?? 'neon-rave',
                  adjustedSongMs,
                  chart.bpm,
                  sharedAudioEngine.getAnalyser()
                );
              }
            }
          }

          // 節流更新 React HUD
          if (now - lastHudUpdate > 60) {
            lastHudUpdate = now;
            setHud({
              score: engine.score,
              exScore: engine.exScore,
              combo: engine.combo,
              gauge: engine.gauge,
              accuracy: engine.getAccuracy(),
              progress: Math.max(0, Math.min(1, rawSongMs / Math.max(1, activeDurationMs))),
              currentTimeMs: rawSongMs,
            });
          }

          // 判斷是否曲終或嚴格模式失敗
          if (!finishedRef.current && !pausedRef.current) {
            if (engine.failedOut || (!ytActive && rawSongMs >= activeDurationMs + 800)) {
              finishedRef.current = true;
              sharedAudioEngine.stop();
              ytCtrlRef.current?.pause();
              onComplete(engine.buildResult());
              return;
            }
          }

          rafId = window.requestAnimationFrame(loop);
        };

        rafId = window.requestAnimationFrame(loop);
      } catch (err) {
        console.error(err);
        if (!cancelled) setLoadingMsg('載入曲目時發生錯誤，請返回重試。');
      }
    };

    void initResources();

    return () => {
      cancelled = true;
      window.clearTimeout(autoplayTimer);
      window.cancelAnimationFrame(rafId);
      sharedAudioEngine.stop();
      ytCtrlRef.current?.destroy();
      ytCtrlRef.current = null;
      for (const u of bmsBgaUrlsRef.current) {
        URL.revokeObjectURL(u);
      }
      bmsBgaUrlsRef.current = [];
    };
  }, [chart, startFromMs, onComplete]);

  // 鍵盤低延遲輸入監聽
  useEffect(() => {
    const codeToLane = (code: string): number => {
      const bindings = settingsRef.current.keyBindings;
      if (chart.keyMode === '5k+s') {
        if (code === bindings['5k+s'].scratchAlt) return 0;
        return bindings['5k+s'].lanes.indexOf(code);
      }
      return bindings['4k'].lanes.indexOf(code);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        if (finishedRef.current) return;
        setPaused((prev) => {
          const next = !prev;
          pausedRef.current = next;
          if (chart.youtubeVideoId && ytCtrlRef.current) {
            if (next) ytCtrlRef.current.pause();
            else ytCtrlRef.current.play();
          } else {
            if (next) sharedAudioEngine.pause();
            else sharedAudioEngine.resume();
          }
          return next;
        });
        return;
      }

      if (pausedRef.current || finishedRef.current) return;
      const lane = codeToLane(e.code);
      if (lane === -1 || !engineRef.current) return;

      // 阻止空白鍵捲動或觸發已聚焦按鈕
      e.preventDefault();
      if (e.repeat) return;

      const now = performance.now();
      const rawSongMs =
        chart.youtubeVideoId && ytCtrlRef.current
          ? ytCtrlRef.current.getCurrentTimeMs()
          : sharedAudioEngine.getCurrentTimeMs();
      const songMs = rawSongMs - settingsRef.current.offsetMs - chartOffsetRef.current;
      const outcome = engineRef.current.handleLaneDown(lane, songMs, now);
      sharedAudioEngine.playKeysound(
        outcome.keysoundId,
        chart.keyMode === '5k+s' && lane === 0
      );
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (pausedRef.current || finishedRef.current) return;
      const lane = codeToLane(e.code);
      if (lane === -1 || !engineRef.current) return;
      const now = performance.now();
      const rawSongMs =
        chart.youtubeVideoId && ytCtrlRef.current
          ? ytCtrlRef.current.getCurrentTimeMs()
          : sharedAudioEngine.getCurrentTimeMs();
      const songMs = rawSongMs - settingsRef.current.offsetMs - chartOffsetRef.current;
      engineRef.current.handleLaneUp(lane, songMs, now);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [chart]);

  const togglePause = () => {
    setPaused((prev) => {
      const next = !prev;
      pausedRef.current = next;
      if (isYouTube && ytCtrlRef.current) {
        if (next) ytCtrlRef.current.pause();
        else ytCtrlRef.current.play();
      } else {
        if (next) sharedAudioEngine.pause();
        else sharedAudioEngine.resume();
      }
      return next;
    });
  };

  const handleSwitchLayout = (mode: LayoutMode) => {
    onUpdateSettings({ ...settings, layoutMode: mode });
  };

  const handleRestart = () => {
    const freshEngine = new GameEngine(chart, settingsRef.current.gaugeMode);
    engineRef.current = freshEngine;
    finishedRef.current = false;
    pausedRef.current = false;
    setPaused(false);
    if (isYouTube && ytCtrlRef.current) {
      ytCtrlRef.current.seekToSec(startFromMs / 1000);
      ytCtrlRef.current.play();
    } else {
      sharedAudioEngine.stop();
      sharedAudioEngine.start(1800, startFromMs, 1.0);
    }
  };

  // 分段式 BM98 Groove Gauge（共 50 格，前 40 格青色、80%+ 亮紅/綠霓虹）
  const gaugeSegments = 50;
  const filledSegments = Math.round((hud.gauge / 100) * gaugeSegments);

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        background: '#03050c',
        overflow: 'hidden',
      }}
    >
      {/* 底層：影片 / BGA 播放區（精準對齊 CanvasRenderer 計算出的 videoRect） */}
      <div
        style={{
          position: 'absolute',
          left: videoRect.x,
          top: videoRect.y,
          width: videoRect.w,
          height: videoRect.h,
          borderRadius: 14,
          overflow: 'hidden',
          border: '1px solid rgba(56, 189, 248, 0.28)',
          boxShadow: '0 0 40px rgba(14, 165, 233, 0.16), inset 0 0 30px rgba(0,0,0,0.6)',
          background: '#050814',
        }}
      >
        {chart.youtubeVideoId ? (
          <div style={{ position: 'relative', width: '100%', height: '100%', background: '#000' }}>
            <div
              ref={ytContainerRef}
              style={{
                width: '100%',
                height: '100%',
                filter: `brightness(${settings.videoBrightness})`,
                pointerEvents: 'none',
              }}
            />
            {ytStatus === 'buffering' && !loadingMsg && (
              <div
                style={{
                  position: 'absolute',
                  bottom: 14,
                  left: 14,
                  padding: '6px 12px',
                  borderRadius: 8,
                  background: 'rgba(2, 6, 23, 0.78)',
                  border: '1px solid rgba(56,189,248,0.4)',
                  fontSize: 12,
                  color: '#7dd3fc',
                }}
              >
                YouTube 影片緩衝中（音符已自動同步暫停）...
              </div>
            )}
            {ytNeedsClick && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: 'rgba(2, 6, 23, 0.72)',
                  backdropFilter: 'blur(4px)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 12,
                  zIndex: 20,
                }}
              >
                <button
                  className="neon-btn neon-btn-primary"
                  style={{ padding: '14px 26px', fontSize: 16 }}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    sharedAudioEngine.ensureContext();
                    ytCtrlRef.current?.play();
                    setYtNeedsClick(false);
                  }}
                >
                  <Play size={18} fill="#fff" /> 點擊啟動 YouTube 影片並開始打歌
                </button>
                <span style={{ fontSize: 12, color: '#94a3b8' }}>
                  （瀏覽器需要手動點擊一次以啟用有聲播放）
                </span>
              </div>
            )}
          </div>
        ) : chart.videoUrl ? (
          <video
            ref={videoRef}
            src={chart.videoUrl}
            playsInline
            preload="auto"
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'contain',
              filter: `brightness(${settings.videoBrightness})`,
              background: '#000',
            }}
          />
        ) : (
          <canvas
            ref={bgaCanvasRef}
            style={{
              width: '100%',
              height: '100%',
              display: 'block',
              opacity: settings.videoBrightness,
            }}
          />
        )}

        {/* 影片角落精緻曲目浮水印 */}
        <div
          style={{
            position: 'absolute',
            top: 12,
            right: 14,
            padding: '5px 11px',
            borderRadius: 8,
            background: 'rgba(2, 6, 23, 0.58)',
            border: '1px solid rgba(148,163,184,0.2)',
            backdropFilter: 'blur(6px)',
            textAlign: 'right',
            pointerEvents: 'none',
          }}
        >
          <div className="font-display" style={{ fontSize: 12, color: '#e2e8f0' }}>
            {chart.title}
          </div>
          <div style={{ fontSize: 10, color: '#94a3b8' }}>
            {chart.bpm} BPM • {chart.keyMode.toUpperCase()}
          </div>
        </div>
      </div>

      {/* 中層：全畫面高幀率軌道與特效 Canvas */}
      <canvas
        ref={trackCanvasRef}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
        }}
      />

      {/* 頂部精簡 HUD 資訊列 */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: 50,
          padding: '0 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: 'linear-gradient(180deg, rgba(2,6,23,0.92), rgba(2,6,23,0.35))',
          borderBottom: '1px solid rgba(56,189,248,0.16)',
          zIndex: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <button
            className="neon-btn neon-btn-ghost"
            style={{ padding: '5px 10px', fontSize: 12 }}
            onClick={(e) => {
              e.currentTarget.blur();
              togglePause();
            }}
          >
            <Pause size={14} /> 暫停 (ESC)
          </button>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
            <span className="font-display" style={{ fontSize: 15, fontWeight: 700, color: '#f8fafc' }}>
              {chart.title}
            </span>
            <span className="badge" style={{ background: 'rgba(244,63,94,0.2)', color: '#fda4af' }}>
              {chart.difficulty} ★{chart.level}
            </span>
          </div>
        </div>

        {/* 即時雙佈局快速切換按鈕 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div className="pill-toggle">
            <button
              className={settings.layoutMode === 'classic-left' ? 'active' : ''}
              onClick={(e) => {
                e.currentTarget.blur();
                handleSwitchLayout('classic-left');
              }}
              title="經典 BM98 左側軌道佈局"
            >
              <PanelLeft size={13} /> BM98 單側
            </button>
            <button
              className={settings.layoutMode === 'split-center' ? 'active-pink' : ''}
              onClick={(e) => {
                e.currentTarget.blur();
                handleSwitchLayout('split-center');
              }}
              title="左右軌道夾中間影片"
            >
              <Columns2 size={13} /> 雙側夾影片
            </button>
          </div>

          <div style={{ textAlign: 'right' }}>
            <div className="font-display" style={{ fontSize: 20, fontWeight: 900, color: '#22d3ee' }}>
              {hud.score.toString().padStart(7, '0')}
            </div>
          </div>
        </div>
      </div>

      {/* 底部經典 BM98 Groove Gauge 街機儀表板 */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: 76,
          padding: '8px 22px',
          background: 'linear-gradient(0deg, rgba(2,6,23,0.96), rgba(6,10,24,0.82))',
          borderTop: '1px solid rgba(56,189,248,0.22)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 24,
          zIndex: 10,
        }}
      >
        {/* 左側：Groove Gauge 50 格發光血條 */}
        <div style={{ flex: 1.4, maxWidth: 560 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 4 }}>
            <span className="font-display" style={{ color: '#94a3b8' }}>
              GROOVE GAUGE {settings.gaugeMode === 'bm98-normal' ? '(80% CLEAR)' : ''}
            </span>
            <span
              className="font-display"
              style={{
                color: hud.gauge >= 80 ? '#34d399' : '#38bdf8',
                fontWeight: 700,
              }}
            >
              {Math.round(hud.gauge)}%
            </span>
          </div>
          <div style={{ display: 'flex', gap: 2, height: 18 }}>
            {Array.from({ length: gaugeSegments }).map((_, i) => {
              const isClearZone = i >= 40; // 80% 過關紅區
              const active = i < filledSegments;
              const bg = active
                ? isClearZone
                  ? '#f43f5e'
                  : '#22d3ee'
                : isClearZone
                ? 'rgba(244, 63, 94, 0.16)'
                : 'rgba(30, 41, 59, 0.8)';
              return (
                <div
                  key={i}
                  style={{
                    flex: 1,
                    borderRadius: 2,
                    background: bg,
                    boxShadow: active
                      ? isClearZone
                        ? '0 0 8px rgba(244,63,94,0.85)'
                        : '0 0 6px rgba(34,211,238,0.6)'
                      : 'none',
                  }}
                />
              );
            })}
          </div>
        </div>

        {/* 中間：曲目進度條 */}
        <div style={{ flex: 1, maxWidth: 280 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#94a3b8', marginBottom: 5 }}>
            <span>PROGRESS</span>
            <span className="font-display">{Math.round(hud.progress * 100)}%</span>
          </div>
          <div style={{ height: 6, borderRadius: 99, background: 'rgba(30,41,59,0.9)', overflow: 'hidden' }}>
            <div
              style={{
                width: `${hud.progress * 100}%`,
                height: '100%',
                background: 'linear-gradient(90deg, #22d3ee, #f43f5e)',
              }}
            />
          </div>
        </div>

        {/* 右側：準確率與 Hi-Speed */}
        <div style={{ display: 'flex', gap: 20, alignItems: 'center' }}>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 10, color: '#94a3b8' }}>ACCURACY</div>
            <div className="font-display" style={{ fontSize: 17, color: '#facc15' }}>
              {hud.accuracy.toFixed(1)}%
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 10, color: '#94a3b8' }}>HI-SPEED</div>
            <div className="font-display" style={{ fontSize: 17, color: '#e2e8f0' }}>
              {settings.hiSpeed.toFixed(1)}x
            </div>
          </div>
        </div>
      </div>

      {/* 載入中遮罩 */}
      {loadingMsg && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 40,
            background: 'rgba(3, 5, 12, 0.92)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 14,
          }}
        >
          <div className="font-display animate-pulse-glow" style={{ fontSize: 28, color: '#22d3ee' }}>
            LOADING STAGE...
          </div>
          <div style={{ color: '#94a3b8', fontSize: 14 }}>{loadingMsg}</div>
        </div>
      )}

      {/* 暫停選單（可即時調整佈局、流速與影片亮度） */}
      {paused && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 35,
            background: 'rgba(2, 6, 23, 0.78)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div
            className="glass-panel"
            style={{
              width: 420,
              borderRadius: 18,
              padding: 24,
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
            }}
          >
            <div className="font-display" style={{ fontSize: 22, textAlign: 'center', color: '#22d3ee' }}>
              PAUSED
            </div>

            <div>
              <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 6 }}>即時切換畫面佈局</div>
              <div className="pill-toggle" style={{ width: '100%' }}>
                <button
                  style={{ flex: 1, justifyContent: 'center' }}
                  className={settings.layoutMode === 'classic-left' ? 'active' : ''}
                  onClick={() => handleSwitchLayout('classic-left')}
                >
                  <PanelLeft size={14} /> BM98 單側軌道
                </button>
                <button
                  style={{ flex: 1, justifyContent: 'center' }}
                  className={settings.layoutMode === 'split-center' ? 'active-pink' : ''}
                  onClick={() => handleSwitchLayout('split-center')}
                >
                  <Columns2 size={14} /> 雙側夾中間影片
                </button>
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <Sliders size={13} /> 下落流速 (Hi-Speed)
                </span>
                <strong className="font-display">{settings.hiSpeed.toFixed(1)}x</strong>
              </div>
              <input
                type="range"
                className="slider-neon"
                min={1}
                max={6}
                step={0.1}
                value={settings.hiSpeed}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, hiSpeed: parseFloat(e.target.value) })
                }
              />
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                <span>影片亮度</span>
                <span>{Math.round(settings.videoBrightness * 100)}%</span>
              </div>
              <input
                type="range"
                className="slider-neon"
                min={0.25}
                max={1}
                step={0.05}
                value={settings.videoBrightness}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, videoBrightness: parseFloat(e.target.value) })
                }
              />
            </div>

            {isYouTube && (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                  <span>YouTube 對拍起始偏移 (Chart Offset)</span>
                  <strong className="font-display" style={{ color: '#facc15' }}>
                    {chartOffsetMs >= 0 ? `+${chartOffsetMs}` : chartOffsetMs} ms
                  </strong>
                </div>
                <input
                  type="range"
                  className="slider-neon"
                  min={-1000}
                  max={5000}
                  step={25}
                  value={chartOffsetMs}
                  onChange={(e) => {
                    const nextOffset = parseInt(e.target.value, 10);
                    setChartOffsetMs(nextOffset);
                    onUpdateChartOffset?.(chart.id, nextOffset);
                  }}
                />
                <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 3 }}>
                  若音符比音樂早掉，請往右增加偏移（自動記住此曲設定）
                </div>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
              <button className="neon-btn neon-btn-primary" onClick={togglePause}>
                <Play size={16} /> 繼續遊玩
              </button>
              <button className="neon-btn" onClick={handleRestart}>
                <RotateCcw size={16} /> 重新開始本曲
              </button>
              <button className="neon-btn neon-btn-ghost" onClick={onExit}>
                <XCircle size={16} /> 返回選歌大廳
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function drawBmsBga(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  chart: PulseChart,
  images: Map<string, HTMLImageElement>,
  songTimeMs: number,
  engine: GameEngine
): void {
  ctx.fillStyle = '#050814';
  ctx.fillRect(0, 0, w, h);

  let activeBase: string | null = null;
  let activeOverlay: string | null = null;
  let activePoor: string | null = null;

  for (const ev of chart.bgaEvents) {
    if (ev.timeMs > songTimeMs) break;
    if (ev.layer === 'base') activeBase = ev.assetId;
    else if (ev.layer === 'overlay') activeOverlay = ev.assetId;
    else if (ev.layer === 'poor') activePoor = ev.assetId;
  }

  const showPoor =
    engine.lastJudge &&
    (engine.lastJudge.grade === 'POOR' || engine.lastJudge.grade === 'BAD') &&
    performance.now() - engine.lastJudge.timestampMs < 320 &&
    activePoor;

  const drawFit = (img?: HTMLImageElement) => {
    if (!img || !img.complete || img.naturalWidth === 0) return;
    const scale = Math.min(w / img.naturalWidth, h / img.naturalHeight);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
  };

  if (showPoor && activePoor) {
    drawFit(images.get(activePoor));
    return;
  }
  if (activeBase) drawFit(images.get(activeBase));
  if (activeOverlay) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    drawFit(images.get(activeOverlay));
    ctx.restore();
  }
}
