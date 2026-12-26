import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Circle,
  Crosshair,
  Download,
  Gauge,
  Pause,
  Play,
  Save,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import { sharedAudioEngine } from '../audio/AudioEngine';
import { generateChartFromAudioBuffer } from '../audio/AutoChartGenerator';
import { renderDemoTrackAudio } from '../audio/SynthDemoTracks';
import { YouTubePlayerController } from '../audio/YouTubeClock';
import { exportChartAsJson } from '../parsers/MediaLoader';
import type { ChartNote, DifficultyName, KeyMode, PulseChart } from '../types/chart';
import { formatKeyCode, type PlayerSettings } from '../types/game';

interface ChartEditorProps {
  initialChart: PulseChart;
  settings: PlayerSettings;
  onSaveChart: (chart: PulseChart) => void;
  onTestPlay: (chart: PulseChart, startFromMs: number) => void;
  onBack: () => void;
}

export const ChartEditor: React.FC<ChartEditorProps> = ({
  initialChart,
  settings,
  onSaveChart,
  onTestPlay,
  onBack,
}) => {
  const [title, setTitle] = useState(initialChart.title);
  const [artist, setArtist] = useState(initialChart.artist);
  const [bpm, setBpm] = useState(initialChart.bpm || 128);
  const [offsetMs, setOffsetMs] = useState(initialChart.offsetMs || 0);
  const [keyMode, setKeyMode] = useState<KeyMode>(initialChart.keyMode);
  const [difficulty, setDifficulty] = useState<DifficultyName>(initialChart.difficulty);
  const [level, setLevel] = useState(initialChart.level);
  const [notes, setNotes] = useState<ChartNote[]>(initialChart.notes);
  const [snapDiv, setSnapDiv] = useState<number>(4); // 1/4, 1/8, 1/12, 1/16 對應每拍切分 1,2,3,4
  const [snapEnabled, setSnapEnabled] = useState<boolean>(true);
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [zoomPxPerSec, setZoomPxPerSec] = useState(220);
  const [statusMsg, setStatusMsg] = useState('');
  const [tapBpmLog, setTapBpmLog] = useState<number[]>([]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const ytCtrlRef = useRef<YouTubePlayerController | null>(null);
  const audioBufferRef = useRef<AudioBuffer | null>(null);
  const draggingRef = useRef<{ lane: number; startMs: number; noteId?: string } | null>(null);
  const isPlayingRef = useRef(false);
  const isRecordingRef = useRef(false);
  const snapEnabledRef = useRef(true);
  const currentTimeRef = useRef(0);

  isPlayingRef.current = isPlaying;
  isRecordingRef.current = isRecording;
  snapEnabledRef.current = snapEnabled;
  currentTimeRef.current = currentTimeMs;

  const isYouTube = Boolean(initialChart.youtubeVideoId);
  const laneCount = keyMode === '5k+s' ? 6 : 4;
  const durationMs = Math.max(initialChart.durationMs, 30_000);

  // 載入音訊或 YouTube 同步播放器供慢速對拍與錄製
  useEffect(() => {
    let cancelled = false;
    const loadAudio = async () => {
      try {
        sharedAudioEngine.ensureContext();
        if (initialChart.youtubeVideoId && ytContainerRef.current) {
          const ytCtrl = new YouTubePlayerController();
          ytCtrlRef.current = ytCtrl;
          await ytCtrl.mount(
            ytContainerRef.current,
            initialChart.youtubeVideoId,
            settings.masterVolume,
            0,
            {
              onStatus: (st) => {
                if (cancelled) return;
                if (st === 'playing') setIsPlaying(true);
                else if (st === 'paused' || st === 'ended') setIsPlaying(false);
              },
            },
            false
          );
          if (cancelled) {
            ytCtrl.destroy();
          }
          return;
        }
        if (initialChart.sourceType === 'builtin') {
          const buf = await renderDemoTrackAudio(initialChart.songGroupId ?? 'demo-neon-pulse-98');
          if (!cancelled) {
            audioBufferRef.current = buf;
            sharedAudioEngine.loadAudioBuffer(buf, videoRef.current);
          }
        } else if (initialChart.audioUrl || initialChart.videoUrl) {
          const url = initialChart.audioUrl ?? initialChart.videoUrl!;
          const resp = await fetch(url);
          const arr = await resp.arrayBuffer();
          const buf = await sharedAudioEngine.ensureContext().decodeAudioData(arr);
          if (!cancelled) {
            audioBufferRef.current = buf;
            sharedAudioEngine.loadAudioBuffer(buf, videoRef.current);
          }
        }
      } catch {
        // 若解碼失敗，仍可純編輯
      }
    };
    void loadAudio();
    return () => {
      cancelled = true;
      sharedAudioEngine.stop();
      ytCtrlRef.current?.destroy();
      ytCtrlRef.current = null;
    };
  }, [initialChart, settings.masterVolume]);

  // 播放與畫面同步循環（支援 YouTube 同步與本機音訊）
  useEffect(() => {
    let rafId = 0;
    const loop = () => {
      if (isYouTube && ytCtrlRef.current) {
        if (ytCtrlRef.current.isPlaying()) {
          const t = Math.max(0, ytCtrlRef.current.getCurrentTimeMs());
          currentTimeRef.current = t;
          setCurrentTimeMs(t);
        }
      } else if (isPlayingRef.current) {
        const t = Math.max(0, sharedAudioEngine.getCurrentTimeMs());
        currentTimeRef.current = t;
        setCurrentTimeMs(t);
        sharedAudioEngine.syncVideoElement(videoRef.current);
        if (t >= durationMs) {
          sharedAudioEngine.stop();
          setIsPlaying(false);
        }
      }
      drawGrid();
      rafId = window.requestAnimationFrame(loop);
    };
    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  });

  // 鍵盤錄製模式 (Tap-to-Record) + 空白鍵播放/暫停
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const targetTag = (e.target as HTMLElement)?.tagName;
      if (targetTag === 'INPUT' || targetTag === 'SELECT') return;
      if (e.repeat) return;

      if (e.code === 'Space' && !isRecordingRef.current) {
        e.preventDefault();
        togglePlay();
        return;
      }

      if (!isRecordingRef.current) return;
      const bindings = settings.keyBindings;
      let lane = -1;
      if (keyMode === '5k+s') {
        if (e.code === bindings['5k+s'].scratchAlt) lane = 0;
        else lane = bindings['5k+s'].lanes.indexOf(e.code);
      } else {
        lane = bindings['4k'].lanes.indexOf(e.code);
      }

      if (lane !== -1) {
        e.preventDefault();
        const recordMs = snapEnabledRef.current
          ? snapTimeMs(currentTimeRef.current)
          : Math.max(0, Math.round(currentTimeRef.current));
        sharedAudioEngine.playKeysound(undefined, keyMode === '5k+s' && lane === 0);
        setNotes((prev) => {
          const exists = prev.some(
            (n) => n.lane === lane && Math.abs(n.timeMs - recordMs) < 25
          );
          if (exists) return prev;
          return [
            ...prev,
            {
              id: `rec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              lane,
              timeMs: recordMs,
            },
          ].sort((a, b) => a.timeMs - b.timeMs || a.lane - b.lane);
        });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [keyMode, settings.keyBindings, bpm, offsetMs, snapDiv]);

  const snapTimeMs = (rawMs: number): number => {
    const stepMs = 60_000 / Math.max(40, bpm) / snapDiv;
    const relative = rawMs - offsetMs;
    const snapped = Math.round(relative / stepMs) * stepMs + offsetMs;
    return Math.max(0, Math.round(snapped));
  };

  const togglePlay = () => {
    if (isYouTube && ytCtrlRef.current) {
      if (isPlayingRef.current) {
        ytCtrlRef.current.pause();
        setIsPlaying(false);
      } else {
        ytCtrlRef.current.setPlaybackRate(playbackRate);
        ytCtrlRef.current.play();
        setIsPlaying(true);
      }
      return;
    }

    if (isPlayingRef.current) {
      sharedAudioEngine.pause();
      setIsPlaying(false);
    } else {
      sharedAudioEngine.ensureContext();
      if (audioBufferRef.current) {
        sharedAudioEngine.loadAudioBuffer(audioBufferRef.current, videoRef.current);
      }
      sharedAudioEngine.start(0, currentTimeRef.current, playbackRate);
      setIsPlaying(true);
    }
  };

  const seekTo = (ms: number) => {
    const clamped = Math.max(0, Math.min(durationMs, ms));
    currentTimeRef.current = clamped;
    setCurrentTimeMs(clamped);
    if (isYouTube && ytCtrlRef.current) {
      ytCtrlRef.current.seekToSec(clamped / 1000);
      return;
    }
    if (videoRef.current && videoRef.current.readyState >= 1) {
      try {
        videoRef.current.currentTime = clamped / 1000;
      } catch {
        // ignore
      }
    }
    if (isPlayingRef.current) {
      sharedAudioEngine.start(0, clamped, playbackRate);
    }
  };

  /** 一鍵鎖定第一顆鋼琴音：將整張譜面的首顆音符對齊目前播放時間 */
  const handleAlignFirstPianoNote = () => {
    const nowMs = Math.round(currentTimeRef.current);
    if (notes.length === 0) {
      setOffsetMs(nowMs);
      setStatusMsg(`已將拍線首拍設為 ${(nowMs / 1000).toFixed(2)}s`);
      return;
    }
    const earliest = Math.min(...notes.map((n) => n.timeMs));
    const shift = nowMs - earliest;
    setNotes((prev) =>
      prev.map((n) => ({
        ...n,
        timeMs: Math.max(0, Math.round(n.timeMs + shift)),
        endTimeMs:
          n.endTimeMs !== undefined
            ? Math.max(0, Math.round(n.endTimeMs + shift))
            : undefined,
      }))
    );
    setOffsetMs(0);
    setStatusMsg(
      `已將首顆鋼琴音精準對齊至 ${(nowMs / 1000).toFixed(2)}s（全譜平移 ${shift >= 0 ? `+${shift}` : shift}ms）`
    );
  };

  /** 連點測真實小數點 BPM（Tap Tempo），自動按新舊比例微調音符間距 */
  const handleTapTempo = () => {
    const now = performance.now();
    const recent = tapBpmLog.filter((t) => now - t < 2500);
    const updated = [...recent, now].slice(-8);
    setTapBpmLog(updated);
    if (updated.length < 4) {
      setStatusMsg(`Tap Tempo 測速中...（請跟著鋼琴拍子再點 ${4 - updated.length} 下）`);
      return;
    }
    let sum = 0;
    for (let i = 1; i < updated.length; i++) {
      sum += updated[i] - updated[i - 1];
    }
    const avgInterval = sum / (updated.length - 1);
    const measuredBpm = Math.round(((60_000 / avgInterval) * playbackRate) * 100) / 100;
    if (measuredBpm >= 45 && measuredBpm <= 260) {
      const prevBpm = bpm;
      setBpm(measuredBpm);
      if (notes.length > 0 && Math.abs(measuredBpm - prevBpm) > 0.05) {
        const firstT = Math.min(...notes.map((n) => n.timeMs));
        const ratio = prevBpm / measuredBpm;
        setNotes((prev) =>
          prev.map((n) => ({
            ...n,
            timeMs: Math.round(firstT + (n.timeMs - firstT) * ratio),
            endTimeMs:
              n.endTimeMs !== undefined
                ? Math.round(firstT + (n.endTimeMs - firstT) * ratio)
                : undefined,
          }))
        );
      }
      setStatusMsg(`已測得精準 BPM：${measuredBpm.toFixed(2)}（全譜拍點已同步校準）`);
    }
  };

  const buildCurrentChart = (): PulseChart => ({
    ...initialChart,
    title: title.trim() || 'UNTITLED CHART',
    artist: artist.trim() || 'CUSTOM CREATOR',
    sourceType: initialChart.sourceType === 'builtin' ? 'custom' : initialChart.sourceType,
    keyMode,
    bpm,
    offsetMs,
    difficulty,
    level,
    durationMs,
    notes: [...notes].sort((a, b) => a.timeMs - b.timeMs || a.lane - b.lane),
    bpmEvents: [{ timeMs: 0, bpm, beat: 0 }],
  });

  const handleAutoDraft = () => {
    if (!audioBufferRef.current) {
      setStatusMsg('目前沒有已解碼的音訊可自動分析');
      return;
    }
    const generated = generateChartFromAudioBuffer(audioBufferRef.current, {
      title,
      artist,
      keyMode,
      difficulty,
      videoUrl: initialChart.videoUrl,
      audioUrl: initialChart.audioUrl,
    });
    setBpm(generated.bpm);
    setOffsetMs(generated.offsetMs);
    setNotes(generated.notes);
    setStatusMsg(`已自動生成 ${generated.notes.length} 個音符草稿 (估算 ${generated.bpm} BPM)`);
  };

  const laneLabels = useMemo(() => {
    if (keyMode === '5k+s') {
      return settings.keyBindings['5k+s'].lanes.map((c, idx) =>
        idx === 0 ? `SCR (${formatKeyCode(c)})` : `K${idx} (${formatKeyCode(c)})`
      );
    }
    return settings.keyBindings['4k'].lanes.map((c, idx) => `K${idx + 1} (${formatKeyCode(c)})`);
  }, [keyMode, settings.keyBindings]);

  const drawGrid = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const tw = Math.round(rect.width * dpr);
    const th = Math.round(rect.height * dpr);
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = rect.width;
    const h = rect.height;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#070b17';
    ctx.fillRect(0, 0, w, h);

    const rulerW = 68;
    const gridW = w - rulerW - 16;
    const laneW = gridW / laneCount;
    const playheadY = h * 0.78;
    const pxPerMs = zoomPxPerSec / 1000;
    const curMs = currentTimeRef.current;

    // 繪製軌道底色
    for (let l = 0; l < laneCount; l++) {
      const lx = rulerW + l * laneW;
      if (keyMode === '5k+s' && l === 0) {
        ctx.fillStyle = 'rgba(244, 63, 94, 0.09)';
      } else if ((keyMode === '5k+s' && (l === 2 || l === 4)) || (keyMode === '4k' && (l === 1 || l === 2))) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.06)';
      } else {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.02)';
      }
      ctx.fillRect(lx, 0, laneW, h);
      ctx.strokeStyle = 'rgba(148,163,184,0.18)';
      ctx.beginPath();
      ctx.moveTo(lx, 0);
      ctx.lineTo(lx, h);
      ctx.stroke();
    }

    // 繪製拍線與小節編號
    const beatMs = 60_000 / Math.max(40, bpm);
    const stepMs = beatMs / snapDiv;
    const minVisibleMs = curMs - (h - playheadY) / pxPerMs - stepMs;
    const maxVisibleMs = curMs + playheadY / pxPerMs + stepMs;

    const firstStep = Math.max(0, Math.floor((minVisibleMs - offsetMs) / stepMs));
    const lastStep = Math.ceil((maxVisibleMs - offsetMs) / stepMs);

    for (let s = firstStep; s <= lastStep; s++) {
      const t = offsetMs + s * stepMs;
      const y = playheadY - (t - curMs) * pxPerMs;
      if (y < -10 || y > h + 10) continue;

      const isMeasure = s % (snapDiv * 4) === 0;
      const isBeat = s % snapDiv === 0;

      ctx.strokeStyle = isMeasure
        ? 'rgba(250, 204, 21, 0.65)'
        : isBeat
        ? 'rgba(148, 163, 184, 0.35)'
        : 'rgba(148, 163, 184, 0.12)';
      ctx.lineWidth = isMeasure ? 1.8 : 1;
      ctx.beginPath();
      ctx.moveTo(rulerW, y);
      ctx.lineTo(rulerW + gridW, y);
      ctx.stroke();

      if (isMeasure) {
        const measureNum = Math.round(s / (snapDiv * 4)) + 1;
        ctx.fillStyle = '#facc15';
        ctx.font = '700 11px Orbitron, sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(`#${measureNum}`, rulerW - 10, y + 4);
      } else if (isBeat) {
        ctx.fillStyle = '#64748b';
        ctx.font = '600 10px Rajdhani, sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(`${(t / 1000).toFixed(1)}s`, rulerW - 10, y + 3);
      }
    }

    // 繪製音符
    for (const n of notes) {
      if (n.lane >= laneCount) continue;
      const y = playheadY - (n.timeMs - curMs) * pxPerMs;
      const endY = n.endTimeMs ? playheadY - (n.endTimeMs - curMs) * pxPerMs : y;
      if (endY > h + 30 && y > h + 30) continue;
      if (y < -30 && endY < -30) continue;

      const lx = rulerW + n.lane * laneW;
      const isScratch = keyMode === '5k+s' && n.lane === 0;
      const isBlue =
        (keyMode === '5k+s' && (n.lane === 2 || n.lane === 4)) ||
        (keyMode === '4k' && (n.lane === 1 || n.lane === 2));

      if (n.endTimeMs && n.endTimeMs > n.timeMs) {
        ctx.fillStyle = isScratch
          ? 'rgba(244,63,94,0.5)'
          : isBlue
          ? 'rgba(56,189,248,0.5)'
          : 'rgba(226,232,240,0.45)';
        ctx.fillRect(lx + 10, endY, laneW - 20, Math.max(4, y - endY));
      }

      ctx.fillStyle = isScratch ? '#f43f5e' : isBlue ? '#38bdf8' : '#f8fafc';
      ctx.fillRect(lx + 4, y - 7, laneW - 8, 14);
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.fillRect(lx + 6, y - 5, laneW - 12, 3);
    }

    // 播放頭紅線
    ctx.strokeStyle = isRecordingRef.current ? '#f43f5e' : '#22d3ee';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(rulerW, playheadY);
    ctx.lineTo(rulerW + gridW, playheadY);
    ctx.stroke();

    // 底部軌道名稱列
    ctx.fillStyle = 'rgba(5, 8, 18, 0.92)';
    ctx.fillRect(rulerW, h - 30, gridW, 30);
    for (let l = 0; l < laneCount; l++) {
      const lx = rulerW + l * laneW;
      ctx.fillStyle = keyMode === '5k+s' && l === 0 ? '#fda4af' : '#cbd5e1';
      ctx.font = '700 11px Orbitron, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(laneLabels[l] ?? `L${l}`, lx + laneW / 2, h - 11);
    }

    ctx.restore();
  };

  const clientPosToLaneAndTime = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const rulerW = 68;
    const gridW = rect.width - rulerW - 16;
    if (x < rulerW || x > rulerW + gridW) return null;

    const lane = Math.floor(((x - rulerW) / gridW) * laneCount);
    const playheadY = rect.height * 0.78;
    const pxPerMs = zoomPxPerSec / 1000;
    const rawTimeMs = currentTimeRef.current + (playheadY - y) / pxPerMs;
    return { lane: Math.max(0, Math.min(laneCount - 1, lane)), timeMs: snapTimeMs(rawTimeMs) };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pos = clientPosToLaneAndTime(e.clientX, e.clientY);
    if (!pos) return;

    // 檢查是否點中現有音符（若是則刪除）
    const existingIdx = notes.findIndex(
      (n) => n.lane === pos.lane && Math.abs(n.timeMs - pos.timeMs) < 35
    );
    if (existingIdx !== -1) {
      setNotes((prev) => prev.filter((_, idx) => idx !== existingIdx));
      return;
    }

    // 新增音符並開始追蹤拖曳（往上拖出長押）
    const newId = `ed-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newNote: ChartNote = { id: newId, lane: pos.lane, timeMs: pos.timeMs };
    setNotes((prev) =>
      [...prev, newNote].sort((a, b) => a.timeMs - b.timeMs || a.lane - b.lane)
    );
    draggingRef.current = { lane: pos.lane, startMs: pos.timeMs, noteId: newId };
    sharedAudioEngine.ensureContext();
    sharedAudioEngine.playKeysound(undefined, keyMode === '5k+s' && pos.lane === 0);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!draggingRef.current?.noteId) return;
    const pos = clientPosToLaneAndTime(e.clientX, e.clientY);
    if (!pos) return;
    const drag = draggingRef.current;
    if (pos.timeMs - drag.startMs >= 80) {
      setNotes((prev) =>
        prev.map((n) => (n.id === drag.noteId ? { ...n, endTimeMs: pos.timeMs } : n))
      );
    } else {
      setNotes((prev) =>
        prev.map((n) => (n.id === drag.noteId ? { ...n, endTimeMs: undefined } : n))
      );
    }
  };

  const handleCanvasPointerUp = () => {
    draggingRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const deltaMs = -e.deltaY * (1000 / zoomPxPerSec) * 0.65;
    seekTo(currentTimeRef.current + deltaMs);
  };

  return (
    <div
      className="arcade-bg"
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* 頂部工具列 */}
      <div
        className="glass-panel"
        style={{
          padding: '10px 18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          zIndex: 5,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button
            className="neon-btn neon-btn-ghost"
            style={{ padding: '7px 12px' }}
            onClick={() => {
              sharedAudioEngine.stop();
              onBack();
            }}
          >
            <ArrowLeft size={16} /> 返回
          </button>
          <div>
            <div className="font-display" style={{ fontSize: 15, color: '#22d3ee' }}>
              PULSE CHART STUDIO // 譜面編輯器
            </div>
            <div style={{ fontSize: 11, color: '#94a3b8' }}>
              左鍵點擊新增/刪除音符 • 向上拖曳建立長押 • 滾輪移動時間軸 • 空白鍵試聽
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button className="neon-btn neon-btn-ghost" onClick={handleAutoDraft} title="根據音樂自動分析生成草稿">
            <Wand2 size={15} /> 自動造譜草稿
          </button>
          <button
            className="neon-btn neon-btn-ghost"
            onClick={() => exportChartAsJson(buildCurrentChart())}
          >
            <Download size={15} /> 匯出 JSON
          </button>
          <button
            className="neon-btn"
            onClick={() => {
              const built = buildCurrentChart();
              onSaveChart(built);
              setStatusMsg('已儲存至本機曲庫！');
            }}
          >
            <Save size={15} /> 儲存曲庫
          </button>
          <button
            className="neon-btn neon-btn-primary"
            onClick={() => {
              sharedAudioEngine.stop();
              ytCtrlRef.current?.pause();
              onTestPlay(buildCurrentChart(), Math.max(0, currentTimeMs - 1000));
            }}
          >
            <Play size={15} /> 從此處試玩
          </button>
        </div>
      </div>

      {/* 主體：左影片與參數欄 + 右編輯畫布 */}
      <div
        style={{
          flex: 1,
          display: 'grid',
          gridTemplateColumns: '340px 1fr',
          gap: 14,
          padding: 14,
          overflow: 'hidden',
          zIndex: 2,
        }}
      >
        {/* 左側控制與影片預覽 */}
        <div
          className="glass-panel"
          style={{
            borderRadius: 14,
            padding: 14,
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            overflowY: 'auto',
          }}
        >
          {/* 影片預覽視窗 */}
          <div
            style={{
              width: '100%',
              aspectRatio: '16/9',
              borderRadius: 10,
              overflow: 'hidden',
              background: '#020617',
              border: '1px solid rgba(56,189,248,0.28)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {initialChart.youtubeVideoId ? (
              <div
                ref={ytContainerRef}
                style={{ width: '100%', height: '100%' }}
              />
            ) : initialChart.videoUrl ? (
              <video
                ref={videoRef}
                src={initialChart.videoUrl}
                muted
                playsInline
                style={{ width: '100%', height: '100%', objectFit: 'contain' }}
              />
            ) : (
              <div style={{ textAlign: 'center', color: '#64748b', fontSize: 12 }}>
                <Sparkles size={22} color="#38bdf8" style={{ marginBottom: 4 }} />
                <div>純音訊模式（將自動搭配動態視覺）</div>
              </div>
            )}
          </div>

          {/* 播放、錄製與鋼琴對拍校準按鈕 */}
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className="neon-btn"
              style={{ flex: 1 }}
              onClick={togglePlay}
            >
              {isPlaying ? <Pause size={15} /> : <Play size={15} />}
              {isPlaying ? '暫停' : '播放'}
            </button>
            <button
              className={`neon-btn ${isRecording ? 'neon-btn-primary' : 'neon-btn-ghost'}`}
              style={{ flex: 1 }}
              onClick={() => setIsRecording((v) => !v)}
            >
              <Circle size={13} fill={isRecording ? '#fff' : 'none'} />
              {isRecording ? '錄製中(敲鍵盤)' : '敲擊錄製'}
            </button>
          </div>

          {/* 鋼琴精準對拍神器：鎖定首顆鋼琴音 & Tap Tempo */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <button
              className="neon-btn neon-btn-ghost"
              style={{ padding: '7px 8px', fontSize: 11, borderColor: 'rgba(244,114,182,0.45)', color: '#fbcfe8' }}
              onClick={handleAlignFirstPianoNote}
              title="聽到第一顆鋼琴音敲下時點一下，全譜自動對齊此毫秒！"
            >
              <Crosshair size={13} /> 鎖定首顆鋼琴音
            </button>
            <button
              className="neon-btn neon-btn-ghost"
              style={{ padding: '7px 8px', fontSize: 11, borderColor: 'rgba(56,189,248,0.45)', color: '#bae6fd' }}
              onClick={handleTapTempo}
              title="跟著鋼琴拍子連點 4 下，自動計算精確小數點 BPM"
            >
              <Gauge size={13} /> 連點測 BPM
            </button>
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
              <span>時間軸進度</span>
              <span className="font-display" style={{ color: '#22d3ee' }}>
                {(currentTimeMs / 1000).toFixed(2)}s / {(durationMs / 1000).toFixed(1)}s
              </span>
            </div>
            <input
              type="range"
              className="slider-neon"
              min={0}
              max={durationMs}
              step={10}
              value={currentTimeMs}
              onChange={(e) => seekTo(parseFloat(e.target.value))}
            />
          </div>

          {/* 曲目資訊與拍格設定 */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 12 }}>
            <label style={{ gridColumn: '1 / -1' }}>
              <div style={{ color: '#94a3b8', marginBottom: 3 }}>曲名</div>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                style={inputStyle}
              />
            </label>
            <label style={{ gridColumn: '1 / -1' }}>
              <div style={{ color: '#94a3b8', marginBottom: 3 }}>作曲 / 來源</div>
              <input
                value={artist}
                onChange={(e) => setArtist(e.target.value)}
                style={inputStyle}
              />
            </label>
            <label>
              <div style={{ color: '#94a3b8', marginBottom: 3 }}>BPM（支援小數）</div>
              <input
                type="number"
                min={40}
                max={300}
                step={0.05}
                value={bpm}
                onChange={(e) => setBpm(Math.max(40, Number(e.target.value) || 100))}
                style={inputStyle}
              />
            </label>
            <label>
              <div style={{ color: '#94a3b8', marginBottom: 3 }}>首拍偏移 (ms)</div>
              <input
                type="number"
                value={offsetMs}
                onChange={(e) => setOffsetMs(Number(e.target.value) || 0)}
                style={inputStyle}
              />
            </label>
            <label>
              <div style={{ color: '#94a3b8', marginBottom: 3 }}>模式</div>
              <select
                value={keyMode}
                onChange={(e) => setKeyMode(e.target.value as KeyMode)}
                style={inputStyle}
              >
                <option value="5k+s">BM98 5K + 轉盤</option>
                <option value="4k">休閒 4K</option>
              </select>
            </label>
            <label>
              <div style={{ color: '#94a3b8', marginBottom: 3 }}>難度 / 星級</div>
              <div style={{ display: 'flex', gap: 4 }}>
                <select
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as DifficultyName)}
                  style={{ ...inputStyle, flex: 1 }}
                >
                  <option value="EASY">EASY</option>
                  <option value="NORMAL">NORMAL</option>
                  <option value="HARD">HARD</option>
                  <option value="ANOTHER">ANOTHER</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={level}
                  onChange={(e) => setLevel(Math.max(1, Math.min(12, Number(e.target.value) || 5)))}
                  style={{ ...inputStyle, width: 48 }}
                />
              </div>
            </label>
            <label>
              <div style={{ color: '#94a3b8', marginBottom: 3 }}>拍格吸附 (Snap)</div>
              <select
                value={snapDiv}
                onChange={(e) => setSnapDiv(Number(e.target.value))}
                style={inputStyle}
              >
                <option value={1}>1/4 拍</option>
                <option value={2}>1/8 拍</option>
                <option value={3}>1/12 三連音</option>
                <option value={4}>1/16 拍</option>
              </select>
            </label>
            <label>
              <div style={{ color: '#94a3b8', marginBottom: 3 }}>試聽倍速</div>
              <select
                value={playbackRate}
                onChange={(e) => {
                  const nextRate = Number(e.target.value);
                  setPlaybackRate(nextRate);
                  if (isYouTube && ytCtrlRef.current) {
                    ytCtrlRef.current.setPlaybackRate(nextRate);
                  }
                }}
                style={inputStyle}
              >
                <option value={0.5}>0.5x 慢速聽鋼琴</option>
                <option value={0.75}>0.75x</option>
                <option value={1.0}>1.0x 原速</option>
              </select>
            </label>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#cbd5e1', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={snapEnabled}
              onChange={(e) => setSnapEnabled(e.target.checked)}
            />
            敲擊錄製時啟用拍格吸附（取消勾選＝自由拍原生毫秒跟彈）
          </label>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
              <span>網格縮放</span>
              <span>{zoomPxPerSec} px/s</span>
            </div>
            <input
              type="range"
              className="slider-neon"
              min={100}
              max={480}
              step={20}
              value={zoomPxPerSec}
              onChange={(e) => setZoomPxPerSec(Number(e.target.value))}
            />
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: 12,
              paddingTop: 4,
            }}
          >
            <span style={{ color: '#cbd5e1' }}>總音符數：<strong>{notes.length}</strong></span>
            <button
              className="neon-btn neon-btn-ghost"
              style={{ padding: '5px 10px', fontSize: 11, color: '#fda4af' }}
              onClick={() => setNotes([])}
            >
              <Trash2 size={13} /> 清空音符
            </button>
          </div>

          {statusMsg && (
            <div
              style={{
                padding: '8px 10px',
                borderRadius: 8,
                background: 'rgba(34, 211, 238, 0.14)',
                border: '1px solid rgba(34, 211, 238, 0.35)',
                color: '#a5f3fc',
                fontSize: 12,
              }}
            >
              {statusMsg}
            </div>
          )}
        </div>

        {/* 右側互動軌道網格畫布 */}
        <div
          className="glass-panel"
          style={{
            borderRadius: 14,
            overflow: 'hidden',
            position: 'relative',
          }}
        >
          <canvas
            ref={canvasRef}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerLeave={handleCanvasPointerUp}
            onWheel={handleWheel}
            style={{ width: '100%', height: '100%', display: 'block', cursor: 'crosshair' }}
          />
        </div>
      </div>
    </div>
  );
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '6px 8px',
  borderRadius: 7,
  background: '#0f172a',
  border: '1px solid rgba(148,163,184,0.28)',
  color: '#f8fafc',
  fontSize: 12,
};
