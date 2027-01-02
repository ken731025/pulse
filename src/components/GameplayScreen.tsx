import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Columns2,
  Eye,
  EyeOff,
  Flame,
  Ghost,
  Maximize2,
  Minimize2,
  PanelLeft,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  Snowflake,
  Volume2,
  XCircle,
} from 'lucide-react';
import { sharedAudioEngine } from '../audio/AudioEngine';
import { renderDemoTrackAudio } from '../audio/SynthDemoTracks';
import { YouTubePlayerController, type YouTubePlayerStatus } from '../audio/YouTubeClock';
import { shouldUseNativeYouTubePlayer } from '../native/pulseYouTube';
import { CanvasRenderer, type LayoutMetrics, type RenderExtras } from '../engine/CanvasRenderer';
import {
  applyLaneModifier,
  clampSuddenPlusRatio,
  formatActiveModBadges,
} from '../engine/ChartModifiers';
import {
  ChronoWarpController,
  type ChronoState,
  type ChronoWarpMode,
} from '../engine/ChronoWarpController';
import {
  CoopTracker,
  getVersusKeyToPlayerLane,
} from '../engine/CoopPartyManager';
import { assignCrossBridgeOrigins } from '../engine/CrossNotePlanner';
import { DropHitController } from '../engine/DropHitController';
import { FEVER_TIER_STYLES } from '../engine/FeverController';
import { BossBattleController } from '../engine/BossBattleController';
import { MicBeatDetector } from '../input/MicBeatDetector';
import { computeRelayTurn, ONLINE_EMOTE_PRESETS, type OnlineEmoteEvent } from '../online/OnlineProtocol';
import { GameEngine } from '../engine/GameEngine';
import { analyzeTimingDeltas } from '../engine/OffsetDiagnostics';
import { ProceduralBga } from '../engine/ProceduralBga';
import { triggerHaptic } from '../input/HapticsController';
import {
  computeTouchGroups,
  hitTestLaneTarget,
  isPointWithinLaneHysteresis,
  SCRATCH_UNLOCK_DX_PX,
} from '../input/TouchHitTest';
import { TurntableController } from '../input/TurntableController';
import type { GhostChallengePayload } from '../social/ShareCodec';
import type { ChartNote, LayoutMode, PulseChart } from '../types/chart';
import type { ActiveModSummary, JudgeGrade, PlayerSettings, PlayResult, SafeAreaInsets } from '../types/game';
import {
  ArcadeCabinetOverlay,
  type ArcadeCabinetOverlayHandle,
} from './ArcadeCabinetOverlay';
import { PauseOverlay } from './PauseOverlay';
import type { OnlineSession } from '../online/OnlineSession';
import { buildPressedMask, OpponentMirror } from '../online/OpponentMirror';

interface GameplayScreenProps {
  chart: PulseChart;
  settings: PlayerSettings;
  onUpdateSettings: (next: PlayerSettings) => void;
  onUpdateChartOffset?: (chartId: string, offsetMs: number) => void;
  onComplete: (result: PlayResult) => void;
  onExit: () => void;
  startFromMs?: number;
  initialGauge?: number;
  danLabel?: string;
  activeGhost?: GhostChallengePayload | null;
  onlineSession?: OnlineSession | null;
  startAtServerMs?: number | null;
}

interface HudSnapshot {
  score: number;
  exScore: number;
  combo: number;
  gauge: number;
  remainingMisses: number;
  missLimit: number;
  isDanger: boolean;
  accuracy: number;
  progress: number;
  currentTimeMs: number;
  fps: number;
  chronoEnergy: number;
  chronoState: ChronoState;
  chronoCanActivate: boolean;
}

function normalizeChartTo4K(chart: PulseChart): PulseChart {
  if (chart.keyMode === '4k') return chart;
  const seen = new Set<string>();
  const mappedNotes: ChartNote[] = [];
  for (const n of chart.notes) {
    const lane4 =
      n.lane <= 0 ? 0 : Math.max(0, Math.min(3, Math.floor(((n.lane - 1) * 4) / 5)));
    const key = `${lane4}@${Math.round(n.timeMs / 20)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    mappedNotes.push({
      ...n,
      lane: lane4,
    });
  }
  return {
    ...chart,
    keyMode: '4k',
    notes: mappedNotes,
  };
}

export const GameplayScreen: React.FC<GameplayScreenProps> = ({
  chart,
  settings,
  onUpdateSettings,
  onUpdateChartOffset,
  onComplete,
  onExit,
  startFromMs = 0,
  initialGauge,
  danLabel,
  activeGhost = null,
  onlineSession = null,
  startAtServerMs = null,
}) => {
  const isOnline = Boolean(onlineSession);
  const isOnlineTwoPlayer = Boolean(onlineSession?.isTwoPlayerMatch());
  const onlineSessionRef = useRef<OnlineSession | null>(onlineSession);
  onlineSessionRef.current = onlineSession;
  const opponentMirrorRef = useRef<OpponentMirror | null>(null);
  const onlineSentFailRef = useRef(false);
  const origLaneByNoteIdRef = useRef<Map<string, number>>(new Map());
  const reverseLaneMapRef = useRef<Map<number, number>>(new Map());
  const gameRootRef = useRef<HTMLDivElement | null>(null);
  const touchDebugElRef = useRef<HTMLDivElement | null>(null);
  const touchDebugEnabled =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('touchDebug') === '1';
  const touchDebugStatsRef = useRef({
    starts: 0,
    hits: 0,
    misses: 0,
    cancels: 0,
    last: '-',
  });
  const ytInteractiveRef = useRef(false);
  const arcadeReadyRef = useRef(false);
  const trackCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgaCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const ytCtrlRef = useRef<YouTubePlayerController | null>(null);

  const lastFeverLevelUpPlayedRef = useRef(-9999);
  const lastFeverBreakPlayedRef = useRef(-9999);
  const bossCtrlRef = useRef<BossBattleController | null>(null);
  const clapDetectorRef = useRef<MicBeatDetector | null>(null);
  const [burstReadyUi, setBurstReadyUi] = useState(false);
  const [burstActiveUi, setBurstActiveUi] = useState(false);
  const [relayBanner, setRelayBanner] = useState<string>('');
  const [floatingEmotes, setFloatingEmotes] = useState<OnlineEmoteEvent[]>([]);
  const engineRef = useRef<GameEngine | null>(null);
  const engineP2Ref = useRef<GameEngine | null>(null);
  const activeModsRef = useRef<ActiveModSummary>({
    laneMod: settings.laneMod ?? 'off',
    suddenPlusRatio: clampSuddenPlusRatio(settings.suddenPlusRatio),
    autoScratch: Boolean(settings.autoScratch) && chart.keyMode === '5k+s',
  });
  const coopTrackerRef = useRef<CoopTracker | null>(null);
  const dropCtrlRef = useRef<DropHitController | null>(null);
  const crossOriginsRef = useRef<Map<string, number> | undefined>(undefined);
  const chronoRef = useRef<ChronoWarpController>(new ChronoWarpController());
  const rendererRef = useRef<CanvasRenderer>(new CanvasRenderer());
  const proceduralBgaRef = useRef<ProceduralBga>(new ProceduralBga());
  const bmsImagesRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const bmsBgaUrlsRef = useRef<string[]>([]);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const partyMode = settings.partyMode;
  const isVersusMode = partyMode === 'versus-split' || partyMode === 'tabletop-180';
  const isTabletop180 = partyMode === 'tabletop-180';

  const effectiveGhost =
    activeGhost &&
    !isVersusMode &&
    (activeGhost.chartId === chart.id ||
      (chart.youtubeVideoId && activeGhost.chartId.includes(chart.youtubeVideoId)))
      ? activeGhost
      : null;
  const effectiveGhostRef = useRef<GhostChallengePayload | null>(effectiveGhost);
  effectiveGhostRef.current = effectiveGhost;

  // #2 1998 投幣 CRT 機台狀態（Glitch 採命令式 ref 觸發，彈錯瞬間 0 次主畫面 React 重渲染）
  const [coinInserted, setCoinInserted] = useState<boolean>(() => !settings.arcadeCabinetMode);
  const arcadeOverlayRef = useRef<ArcadeCabinetOverlayHandle | null>(null);
  const arcadeReady = !settings.arcadeCabinetMode || coinInserted;

  // #3 幽靈戰書嗆聲氣泡狀態
  const [ghostTauntBubble, setGhostTauntBubble] = useState<string | null>(null);
  const ghostBubbleTimerRef = useRef<number | null>(null);
  const ghostIntroShownRef = useRef(false);
  const ghostPassedTombRef = useRef(false);
  const ghostOvertakeShownRef = useRef(false);
  const prevGhostDiffRef = useRef<number | null>(null);
  const prevBadPoorCountRef = useRef<number>(0);

  const showGhostBubble = useCallback((msg: string) => {
    setGhostTauntBubble(msg);
    if (ghostBubbleTimerRef.current !== null) {
      window.clearTimeout(ghostBubbleTimerRef.current);
    }
    ghostBubbleTimerRef.current = window.setTimeout(() => {
      setGhostTauntBubble(null);
      ghostBubbleTimerRef.current = null;
    }, 3600);
  }, []);

  useEffect(() => {
    return () => {
      if (ghostBubbleTimerRef.current !== null) {
        window.clearTimeout(ghostBubbleTimerRef.current);
      }
    };
  }, []);

  const isYouTube = Boolean(chart.youtubeVideoId);
  const [chartOffsetMs, setChartOffsetMs] = useState<number>(chart.offsetMs || 0);
  const chartOffsetRef = useRef<number>(chart.offsetMs || 0);
  chartOffsetRef.current = chartOffsetMs;

  const [ytStatus, setYtStatus] = useState<YouTubePlayerStatus>('loading');
  const [ytNeedsClick, setYtNeedsClick] = useState(false);
  const ytNeedsClickRef = useRef(false);
  ytNeedsClickRef.current = ytNeedsClick;
  const [ytMutedWarning, setYtMutedWarning] = useState(false);
  const prevAdActiveRef = useRef(false);
  const [ytDurationMs, setYtDurationMs] = useState(chart.durationMs);
  const ytDurationRef = useRef(chart.durationMs);
  ytDurationRef.current = ytDurationMs;

  const [loadingMsg, setLoadingMsg] = useState<string>(
    settings.arcadeCabinetMode ? '' : '正在初始化音訊與影片資源...'
  );
  const [paused, setPaused] = useState(false);
  const [pauseBaseOffsetMs, setPauseBaseOffsetMs] = useState<number>(settings.offsetMs);
  const [resumeCountdown, setResumeCountdown] = useState<number | null>(null);
  const resumeCountdownRef = useRef<number | null>(null);
  const resumeTimersRef = useRef<number[]>([]);
  const [closedResult, setClosedResult] = useState<PlayResult | null>(null);
  const [runNonce, setRunNonce] = useState(0);
  const pausedRef = useRef(false);
  const finishedRef = useRef(false);

  const [videoRect, setVideoRect] = useState({ x: 320, y: 58, w: 640, h: 480 });
  const [touchGroups, setTouchGroups] = useState<{ x: number; w: number; top: number; height: number }[]>([]);
  const [compactHud, setCompactHud] = useState(false);
  const [portraitMobile, setPortraitMobile] = useState(false);
  const [adActive, setAdActive] = useState(false);
  const [introCountdownSec, setIntroCountdownSec] = useState<number | null>(null);
  const [audioNeedsTap, setAudioNeedsTap] = useState(false);
  const audioNeedsTapRef = useRef(false);
  audioNeedsTapRef.current = audioNeedsTap;
  const [isFullscreen, setIsFullscreen] = useState(false);
  const supportsFullscreen =
    typeof document !== 'undefined' &&
    Boolean(
      document.documentElement.requestFullscreen ||
        (
          document.documentElement as HTMLElement & {
            webkitRequestFullscreen?: () => Promise<void>;
          }
        ).webkitRequestFullscreen
    );
  const firstNoteMsRef = useRef<number>(
    chart.notes.length > 0 ? Math.min(...chart.notes.map((n) => n.timeMs)) : 0
  );
  const layoutMetricsRef = useRef<LayoutMetrics | null>(null);
  const canvasSizeRef = useRef<{ w: number; h: number }>({ w: window.innerWidth, h: window.innerHeight });
  const canvasRectRef = useRef<{ left: number; top: number; width: number; height: number }>({
    left: 0,
    top: 0,
    width: window.innerWidth,
    height: window.innerHeight,
  });
  const safeAreaRef = useRef<SafeAreaInsets>({ top: 0, right: 0, bottom: 0, left: 0 });
  const safeAreaProbeRef = useRef<HTMLDivElement | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const activeTouchesRef = useRef<
    Map<
      number,
      {
        player: 1 | 2;
        lane: number;
        startX: number;
        startY: number;
        lastScratchY: number;
        lockedScratch?: boolean;
      }
    >
  >(new Map());
  const activeMouseLaneRef = useRef<{ player: 1 | 2; lane: number } | null>(null);
  // 120Hz 高頻 HUD DOM 直寫 ref（遊玩中分數／進度／血條／ACC／FPS／能量條變化時 0 次 React 主畫面重渲染）
  const scoreTextRef = useRef<HTMLDivElement | null>(null);
  const progressTextRef = useRef<HTMLSpanElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const accTextRef = useRef<HTMLDivElement | null>(null);
  const fpsWrapRef = useRef<HTMLDivElement | null>(null);
  const fpsValueRef = useRef<HTMLSpanElement | null>(null);
  const gaugePctRef = useRef<HTMLSpanElement | null>(null);
  const gaugeBarRef = useRef<HTMLDivElement | null>(null);
  const exGaugePctRef = useRef<HTMLSpanElement | null>(null);
  const exGaugeBarRef = useRef<HTMLDivElement | null>(null);
  const chronoBulletBarRef = useRef<HTMLDivElement | null>(null);
  const chronoOverclockBarRef = useRef<HTMLDivElement | null>(null);
  const feverEdgeOverlayRef = useRef<HTMLDivElement | null>(null);
  const feverBarRef = useRef<HTMLDivElement | null>(null);
  const feverShimmerRef = useRef<HTMLDivElement | null>(null);
  const feverLabelRef = useRef<HTMLSpanElement | null>(null);
  const feverPctRef = useRef<HTMLSpanElement | null>(null);
  const reducedMotionRef = useRef<boolean>(
    typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  );
  const [hud, setHud] = useState<HudSnapshot>({
    score: 0,
    exScore: 0,
    combo: 0,
    gauge: settings.gaugeMode === 'ex-hard' || settings.gaugeMode === 'survival' ? 100 : 20,
    remainingMisses: settings.survivalMissLimit,
    missLimit: settings.survivalMissLimit,
    isDanger: false,
    accuracy: 100,
    progress: 0,
    currentTimeMs: -1800,
    fps: 60,
    chronoEnergy: 40,
    chronoState: 'normal',
    chronoCanActivate: true,
  });

  // 輔助：同步時間扭曲速率與分數倍率
  const syncChronoRate = useCallback(() => {
    const chrono = chronoRef.current;
    const rate = chrono.getPlaybackRate();
    const mult = chrono.getScoreMultiplier();
    if (engineRef.current) engineRef.current.scoreMultiplier = mult;
    if (engineP2Ref.current) engineP2Ref.current.scoreMultiplier = mult;
    if (chart.youtubeVideoId && ytCtrlRef.current) {
      ytCtrlRef.current.setPlaybackRate(rate);
    } else {
      sharedAudioEngine.setPlaybackRate(rate);
    }
  }, [chart.youtubeVideoId]);

  // 輔助：觸發或取消時間扭曲技能 (Q / E 或觸控技能鈕)
  const toggleChronoWarp = useCallback(
    (mode: ChronoWarpMode) => {
      if (onlineSessionRef.current || !settingsRef.current.chronoWarpEnabled || pausedRef.current || finishedRef.current) {
        return;
      }
      const now = performance.now();
      const chrono = chronoRef.current;
      let changed = false;
      if (chrono.state === mode) {
        changed = chrono.deactivate(now);
      } else {
        changed = chrono.activate(mode, now);
      }
      if (changed) {
        syncChronoRate();
        const snap = chrono.getSnapshot(now);
        setHud((prev) => ({
          ...prev,
          chronoEnergy: snap.energy,
          chronoState: snap.state,
          chronoCanActivate: snap.canActivate,
        }));
      }
    },
    [syncChronoRate]
  );

  // 輔助：組裝最終結算結果（附帶 coopReport / versusResult / activeMods）
  const buildFinalPlayResult = useCallback((p1Engine: GameEngine): PlayResult => {
    const base = p1Engine.buildResult();
    const curSudden = clampSuddenPlusRatio(settingsRef.current.suddenPlusRatio);
    base.activeMods = {
      ...activeModsRef.current,
      suddenPlusRatio: curSudden,
      autoScratch: p1Engine.autoScratch,
      feverEnabled: p1Engine.fever.enabled,
    };
    base.burstCount = p1Engine.fever.burstCount;
    if (bossCtrlRef.current?.enabled) {
      const bSnap = bossCtrlRef.current.getSnapshot();
      base.bossDefeated = bSnap.defeated;
      base.bossHpRemainingRatio = bSnap.hpRatio;
      base.bossName = bSnap.name;
    }
    if (dropCtrlRef.current?.enabled) {
      base.dropHitSummary = dropCtrlRef.current.buildSummary();
    }
    if (settingsRef.current.partyMode === 'coop-2p' && coopTrackerRef.current) {
      base.coopReport = coopTrackerRef.current.buildBlameReport(
        p1Engine.failedOut,
        p1Engine.failProgress
      );
    }
    if (
      (settingsRef.current.partyMode === 'versus-split' ||
        settingsRef.current.partyMode === 'tabletop-180') &&
      engineP2Ref.current
    ) {
      const p2 = engineP2Ref.current;
      const p1Score = p1Engine.score;
      const p2Score = p2.score;
      base.versusResult = {
        p1Score,
        p2Score,
        p1Accuracy: p1Engine.getAccuracy(),
        p2Accuracy: p2.getAccuracy(),
        winner: p1Score > p2Score ? 'P1' : p2Score > p1Score ? 'P2' : 'TIE',
      };
    }
    const os = onlineSessionRef.current;
    if (os) {
      os.sendFinish({
        score: base.score,
        accuracy: base.accuracy,
        maxCombo: base.maxCombo,
        rank: base.rank,
        cleared: base.cleared,
        failedOut: base.failedOut,
        failProgress: base.failProgress,
      });
      const standings = os.getLiveStandings({
        score: base.score,
        accuracy: base.accuracy,
        combo: base.maxCombo,
        gauge: base.finalGauge,
        failedOut: base.failedOut,
        failProgress: base.failProgress,
      });
      if (standings.length > 0) {
        base.onlineStandings = standings;
      }
    }
    return base;
  }, []);

  // Subscribe to online cheer emotes / danmaku
  useEffect(() => {
    if (!onlineSession) {
      setFloatingEmotes([]);
      return;
    }
    return onlineSession.onEmote((ev) => {
      setFloatingEmotes((prev) => [...prev.slice(-14), ev]);
      window.setTimeout(() => {
        setFloatingEmotes((prev) => prev.filter((item) => item.id !== ev.id));
      }, 2800);
    });
  }, [onlineSession]);

  // Optional 2027 Mic Clap Mode during gameplay
  useEffect(() => {
    if (!settings.clapModeEnabled) {
      clapDetectorRef.current?.stop();
      clapDetectorRef.current = null;
      return;
    }
    const det = new MicBeatDetector({
      threshold: 0.16,
      cooldownMs: 210,
      onBeat: () => {
        if (pausedRef.current || finishedRef.current) return;
        const eng = engineRef.current;
        if (!eng) return;
        const rawMs = isYouTube
          ? ytCtrlRef.current?.getCurrentTimeMs() ?? 0
          : sharedAudioEngine.getCurrentTimeMs();
        const songMs = rawMs - settingsRef.current.offsetMs - chartOffsetRef.current;
        const nowMs = performance.now();
        let bestLane = -1;
        let bestDiff = 180;
        for (const n of eng.notes) {
          if (n.state !== 'pending') continue;
          const d = Math.abs(n.timeMs - songMs);
          if (d < bestDiff) {
            bestDiff = d;
            bestLane = n.lane;
          }
        }
        if (bestLane >= 0) {
          eng.handleLaneDown(bestLane, songMs, nowMs);
          eng.handleLaneUp(bestLane, songMs, nowMs);
        }
      },
    });
    clapDetectorRef.current = det;
    void det.start();
    return () => {
      det.stop();
      clapDetectorRef.current = null;
    };
  }, [settings.clapModeEnabled]);

  // Strictly create & subscribe OpponentMirror ONLY in 2-player online matches
  useEffect(() => {
    if (!onlineSession || !onlineSession.isTwoPlayerMatch()) {
      opponentMirrorRef.current = null;
      return;
    }
    const opp = onlineSession.getOpponentInfo();
    const mirror = new OpponentMirror(chart, opp?.name ?? 'OPPONENT', opp?.color ?? '#fb7185');
    opponentMirrorRef.current = mirror;
    const unsubEv = onlineSession.onOpponentEvent((ev) => {
      if (ev.playerId !== onlineSession.playerId) {
        mirror.applyLaneEvent(ev, performance.now(), onlineSession.getOpponentOneWayLatencyMs());
      }
    });
    const unsubProg = onlineSession.onOpponentProgress((snap) => {
      if (snap.playerId !== onlineSession.playerId) {
        mirror.applyProgress(snap, onlineSession.getOpponentOneWayLatencyMs());
      }
    });
    return () => {
      unsubEv();
      unsubProg();
      opponentMirrorRef.current = null;
    };
  }, [onlineSession, chart]);
  // 投幣啟動 1998 CRT 機台
  const handleInsertCoin = useCallback(() => {
    sharedAudioEngine.unlockForMobile();
    sharedAudioEngine.ensureContext();
    sharedAudioEngine.playCoinDrop();
    sharedAudioEngine.playCrtPowerOn();
    setCoinInserted(true);
  }, []);

  // 使用 ResizeObserver 快取 Canvas 座標尺寸與四邊安全區，徹底消除每次觸控與每幀 getBoundingClientRect() 觸發 Reflow
  useEffect(() => {
    const canvas = trackCanvasRef.current;
    if (!canvas) return;
    const parseCssPx = (raw: string): number | null => {
      const trimmed = raw.trim();
      if (!trimmed || trimmed.startsWith('env(') || trimmed.startsWith('var(')) return null;
      const n = parseFloat(trimmed);
      return Number.isFinite(n) && n >= 0 ? n : null;
    };
    const readSafeArea = (): SafeAreaInsets => {
      const rootStyle = window.getComputedStyle(document.documentElement);
      const probeStyle = safeAreaProbeRef.current
        ? window.getComputedStyle(safeAreaProbeRef.current)
        : null;
      const readSide = (
        varName: string,
        prop: 'paddingTop' | 'paddingRight' | 'paddingBottom' | 'paddingLeft'
      ): number => {
        const fromVar = parseCssPx(rootStyle.getPropertyValue(varName));
        if (fromVar !== null) return fromVar;
        if (probeStyle) {
          const fromProbe = parseCssPx(probeStyle[prop]);
          if (fromProbe !== null) return fromProbe;
        }
        return 0;
      };
      return {
        top: readSide('--sat', 'paddingTop'),
        right: readSide('--sar', 'paddingRight'),
        bottom: readSide('--sab', 'paddingBottom'),
        left: readSide('--sal', 'paddingLeft'),
      };
    };
    const syncSize = () => {
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      canvasRectRef.current = {
        left: rect.left,
        top: rect.top,
        width: Math.max(1, rect.width),
        height: Math.max(1, rect.height),
      };
      canvasSizeRef.current = { w, h };
      safeAreaRef.current = readSafeArea();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const tw = Math.round(w * dpr);
      const th = Math.round(h * dpr);
      if (canvas.width !== tw || canvas.height !== th) {
        canvas.width = tw;
        canvas.height = th;
      }
      rendererRef.current.resetDirtyRect();
    };
    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(canvas);
    window.addEventListener('resize', syncSize);
    window.addEventListener('orientationchange', syncSize);
    window.visualViewport?.addEventListener('resize', syncSize);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', syncSize);
      window.removeEventListener('orientationchange', syncSize);
      window.visualViewport?.removeEventListener('resize', syncSize);
    };
  }, []);

  // 清除 3-2-1 復原倒數計時器
  const clearResumeCountdown = useCallback(() => {
    for (const id of resumeTimersRef.current) {
      window.clearTimeout(id);
    }
    resumeTimersRef.current = [];
    resumeCountdownRef.current = null;
    setResumeCountdown(null);
  }, []);

  useEffect(() => {
    return () => {
      clearResumeCountdown();
    };
  }, [clearResumeCountdown]);

  // 立即進入暫停（供按鈕、ESC、切背景/熄屏呼叫）
  const pauseGameImmediately = useCallback(() => {
    if (!arcadeReady || finishedRef.current) return;
    clearResumeCountdown();
    if (!pausedRef.current) {
      setPauseBaseOffsetMs(settingsRef.current.offsetMs);
      pausedRef.current = true;
      if (chart.youtubeVideoId && ytCtrlRef.current) {
        ytCtrlRef.current.pause();
      } else {
        sharedAudioEngine.pause();
      }
    }
    setPaused(true);
  }, [arcadeReady, chart.youtubeVideoId, clearResumeCountdown]);

  // 3-2-1（共 1.5 秒）半透明中央倒數復原，歸零才恢復音樂與下落
  const resumeWithCountdown = useCallback(() => {
    if (!arcadeReady || finishedRef.current) return;
    clearResumeCountdown();
    setPaused(false);
    pausedRef.current = true;
    resumeCountdownRef.current = 3;
    setResumeCountdown(3);

    const t2 = window.setTimeout(() => {
      resumeCountdownRef.current = 2;
      setResumeCountdown(2);
    }, 500);
    const t1 = window.setTimeout(() => {
      resumeCountdownRef.current = 1;
      setResumeCountdown(1);
    }, 1000);
    const tGo = window.setTimeout(() => {
      resumeTimersRef.current = [];
      resumeCountdownRef.current = null;
      setResumeCountdown(null);
      if (finishedRef.current) return;
      pausedRef.current = false;
      if (chart.youtubeVideoId && ytCtrlRef.current) {
        ytCtrlRef.current.play();
      } else {
        sharedAudioEngine.resume();
      }
    }, 1500);
    resumeTimersRef.current = [t2, t1, tGo];
  }, [arcadeReady, chart.youtubeVideoId, clearResumeCountdown]);

  const togglePause = useCallback(() => {
    if (!arcadeReady || finishedRef.current) return;
    if (pausedRef.current && resumeCountdownRef.current === null) {
      resumeWithCountdown();
    } else {
      pauseGameImmediately();
    }
  }, [arcadeReady, pauseGameImmediately, resumeWithCountdown]);

  // 監聽切背景 (visibilitychange) 與頁離 (pagehide)：進行中自動暫停避免直接漏光血量
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden && arcadeReady && !finishedRef.current) {
        if (!pausedRef.current || resumeCountdownRef.current !== null) {
          pauseGameImmediately();
        }
      }
    };
    const onPageHide = () => {
      if (arcadeReady && !finishedRef.current) {
        if (!pausedRef.current || resumeCountdownRef.current !== null) {
          pauseGameImmediately();
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [arcadeReady, pauseGameImmediately]);

  // 正常遊玩期間安全申請 Screen Wake Lock，暫停或離開時自動釋放
  useEffect(() => {
    let cancelled = false;
    const releaseLock = () => {
      const current = wakeLockRef.current;
      wakeLockRef.current = null;
      if (current) {
        current.release().catch(() => {});
      }
    };

    if (arcadeReady && !paused && !closedResult) {
      const nav = navigator as Navigator & {
        wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> };
      };
      nav.wakeLock
        ?.request('screen')
        .then((sentinel) => {
          if (cancelled) {
            sentinel.release().catch(() => {});
          } else {
            wakeLockRef.current = sentinel;
          }
        })
        .catch(() => {});
    } else {
      releaseLock();
    }

    return () => {
      cancelled = true;
      releaseLock();
    };
  }, [arcadeReady, paused, closedResult]);

  // 監聽行動端全螢幕狀態變化
  useEffect(() => {
    const syncFs = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      setIsFullscreen(Boolean(doc.fullscreenElement || doc.webkitFullscreenElement));
    };
    syncFs();
    document.addEventListener('fullscreenchange', syncFs);
    document.addEventListener('webkitfullscreenchange', syncFs);
    return () => {
      document.removeEventListener('fullscreenchange', syncFs);
      document.removeEventListener('webkitfullscreenchange', syncFs);
    };
  }, []);

  const toggleFullscreen = useCallback(() => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void>;
    };
    if (doc.fullscreenElement || doc.webkitFullscreenElement) {
      (doc.exitFullscreen?.() ?? doc.webkitExitFullscreen?.())?.catch(() => {});
      return;
    }
    const el = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void>;
    };
    const req = el.requestFullscreen?.() ?? el.webkitRequestFullscreen?.();
    Promise.resolve(req)
      .then(() => {
        const orient = screen.orientation as ScreenOrientation & {
          lock?: (orientation: string) => Promise<void>;
        };
        orient?.lock?.('landscape')?.catch(() => {});
      })
      .catch(() => {});
  }, []);

  // 根據設定同步音量
  useEffect(() => {
    sharedAudioEngine.setVolumes(
      settings.masterVolume,
      settings.hitsoundVolume,
      settings.enableHitsound
    );
    ytCtrlRef.current?.setVolume(settings.masterVolume);
  }, [settings.masterVolume, settings.hitsoundVolume, settings.enableHitsound]);

  // 載入曲目資源並啟動主迴圈（若開啟 1998 CRT 模式則等待投幣後再啟動）
  useEffect(() => {
    if (!arcadeReady) {
      setLoadingMsg('');
      return;
    }

    let cancelled = false;
    let rafId = 0;
    let autoplayTimer = 0;

    setChartOffsetMs(chart.offsetMs || 0);
    setYtDurationMs(chart.durationMs);
    setYtNeedsClick(false);
    setYtMutedWarning(false);
    clearResumeCountdown();

    const activeParty = settingsRef.current.partyMode;
    const versusActive = activeParty === 'versus-split' || activeParty === 'tabletop-180';
    const baseChart = versusActive ? normalizeChartTo4K(chart) : chart;
    const origLaneMap = new Map<string, number>();
    for (const n of baseChart.notes) origLaneMap.set(n.id, n.lane);
    origLaneByNoteIdRef.current = origLaneMap;

    const modResult = applyLaneModifier(baseChart, settingsRef.current.laneMod ?? 'off');
    const reverseLaneMap = new Map<number, number>();
    if (modResult.laneMod === 'mirror') {
      if (baseChart.keyMode === '5k+s') {
        reverseLaneMap.set(0, 0);
        for (let l = 1; l <= 5; l++) reverseLaneMap.set(6 - l, l);
      } else {
        for (let l = 0; l <= 3; l++) reverseLaneMap.set(3 - l, l);
      }
    } else if (modResult.laneMod === 'random' && modResult.permutation) {
      const baseLanes = baseChart.keyMode === '5k+s' ? [1, 2, 3, 4, 5] : [0, 1, 2, 3];
      for (let i = 0; i < baseLanes.length; i++) {
        reverseLaneMap.set(modResult.permutation[i], baseLanes[i]);
      }
    }
    reverseLaneMapRef.current = reverseLaneMap;
    const effectiveChart = modResult.chart;
    const autoScratchActive =
      !versusActive &&
      Boolean(settingsRef.current.autoScratch) &&
      effectiveChart.keyMode === '5k+s';

    activeModsRef.current = {
      laneMod: modResult.laneMod,
      suddenPlusRatio: clampSuddenPlusRatio(settingsRef.current.suddenPlusRatio),
      autoScratch: autoScratchActive,
      lanePermutation: modResult.permutation,
    };

    firstNoteMsRef.current =
      effectiveChart.notes.length > 0 ? Math.min(...effectiveChart.notes.map((n) => n.timeMs)) : 0;

    lastFeverLevelUpPlayedRef.current = -9999;
    lastFeverBreakPlayedRef.current = -9999;
    const feverOn = settingsRef.current.feverEnabled !== false;
    const engine = new GameEngine(
      effectiveChart,
      versusActive ? 'practice-nofail' : settingsRef.current.gaugeMode,
      settingsRef.current.survivalMissLimit,
      settingsRef.current.judgePreset,
      autoScratchActive,
      feverOn
    );
    engine.fever.burstEnabled =
      !onlineSessionRef.current && settingsRef.current.feverBurstEnabled !== false;
    if (typeof initialGauge === 'number' && Number.isFinite(initialGauge)) {
      engine.gauge = Math.max(5, Math.min(100, initialGauge));
    }
    engineRef.current = engine;

    bossCtrlRef.current = new BossBattleController(
      Boolean(!onlineSessionRef.current && activeParty === 'solo' && settingsRef.current.bossModeEnabled),
      effectiveChart.notes.length,
      effectiveChart.level,
      effectiveChart.title
    );

    if (versusActive) {
      engineP2Ref.current = new GameEngine(
        effectiveChart,
        'practice-nofail',
        settingsRef.current.survivalMissLimit,
        settingsRef.current.judgePreset,
        false,
        feverOn
      );
    } else {
      engineP2Ref.current = null;
    }

    coopTrackerRef.current =
      activeParty === 'coop-2p'
        ? new CoopTracker(effectiveChart.keyMode, settingsRef.current.scratchSide)
        : null;

    // 「一拍炸場｜DROP HIT」控制器（MVP 開放新曲單人 4K / 5K+S；跟隨 Mod 變換後的實際軌道走）
    const dropHitEnabled =
      activeParty === 'solo' && Boolean(effectiveChart.dropBars && effectiveChart.dropBars.length > 0);
    dropCtrlRef.current = new DropHitController(
      effectiveChart.notes,
      effectiveChart.bpm,
      effectiveChart.dropBars,
      dropHitEnabled,
      effectiveChart.dropTutorialHint
    );

    // #7 MV 破牆立交橋跨軌音符規劃
    crossOriginsRef.current = versusActive
      ? undefined
      : assignCrossBridgeOrigins(
          engine.notes,
          effectiveChart.keyMode,
          settingsRef.current.scratchSide
        );

    // #8 時間扭曲控制器重置
    chronoRef.current.reset();
    sharedAudioEngine.setPlaybackRate(1.0);

    // #3 幽靈戰書狀態重置
    ghostIntroShownRef.current = false;
    ghostPassedTombRef.current = false;
    ghostOvertakeShownRef.current = false;
    prevGhostDiffRef.current = null;
    prevBadPoorCountRef.current = 0;
    setGhostTauntBubble(null);

    finishedRef.current = false;
    pausedRef.current = false;
    setPaused(false);
    setClosedResult(null);
    setAudioNeedsTap(false);

    const awaitOnlineAudioStart = async (leadInMs: number): Promise<number> => {
      const os = onlineSessionRef.current;
      if (!os || typeof startAtServerMs !== 'number' || !Number.isFinite(startAtServerMs)) {
        return startFromMs;
      }
      const targetStartServerMs = startAtServerMs - leadInMs;
      while (!cancelled) {
        const remainingMs = targetStartServerMs - os.getServerNowMs();
        if (remainingMs <= 10) break;
        const secLabel = (remainingMs / 1000).toFixed(1);
        setLoadingMsg(`正在同步開局（${secLabel}s）...`);
        await new Promise<void>((resolve) => {
          window.setTimeout(resolve, Math.min(80, Math.max(8, Math.round(remainingMs))));
        });
      }
      if (cancelled) return startFromMs;
      const lateMs = Math.max(0, os.getServerNowMs() - targetStartServerMs);
      // Compensate late loaders so beat 0 still hits at startAtServerMs (capped at leadInMs).
      return startFromMs + Math.min(leadInMs, Math.round(lateMs));
    };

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
                    if (cancelled) return;
                    const rawSt = ytCtrl.getRawPlayerState();
                    // 僅在真的被瀏覽器阻擋（非播放、非緩衝、非廣告中）時才顯示輕量啟動提示
                    if (!ytCtrl.isAdPlaying() && rawSt !== 1 && rawSt !== 3) {
                      setYtNeedsClick(true);
                    }
                  }, 2200);
                } else if (st === 'ended' && !finishedRef.current) {
                  finishedRef.current = true;
                  onComplete(buildFinalPlayResult(engine));
                } else if (st === 'error') {
                  setLoadingMsg('此 YouTube 影片無法嵌入或載入失敗，請返回換曲或改用本機檔案。');
                }
              },
              onDuration: (durMs) => {
                if (!cancelled && durMs > 5000) {
                  setYtDurationMs(durMs);
                  // 依據真實 YouTube 片長裁切尾端超界音符，確保音樂結束前就停止落音符
                  const tailMargin = 3800;
                  const maxSongMs = Math.max(4000, durMs - chartOffsetRef.current - tailMargin);
                  engine.trimNotesAfter(maxSongMs);
                  engineP2Ref.current?.trimNotesAfter(maxSongMs);
                }
              },
            },
            true,
            chart.durationMs / 1000
          );
          if (cancelled) {
            ytCtrl.destroy();
            return;
          }
        } else if (chart.sourceType === 'builtin' && !chart.audioUrl) {
          setLoadingMsg('正在合成高音質電子樂音軌...');
          const buf = await renderDemoTrackAudio(chart.songGroupId ?? 'demo-neon-pulse-98', {
            muteDropKicks: dropHitEnabled,
          });
          if (cancelled) return;
          sharedAudioEngine.loadAudioBuffer(buf, videoRef.current);
          const syncedStartMs = await awaitOnlineAudioStart(1800);
          if (cancelled) return;
          setLoadingMsg('');
          sharedAudioEngine.start(1800, syncedStartMs, 1.0);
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
          const syncedStartMs = await awaitOnlineAudioStart(1800);
          if (cancelled) return;
          setLoadingMsg('');
          sharedAudioEngine.start(1800, syncedStartMs, 1.0);
        } else if (chart.audioUrl || chart.videoUrl) {
          setLoadingMsg('正在解碼本機音訊與同步影片...');
          const mediaUrl = chart.audioUrl ?? chart.videoUrl!;
          try {
            const resp = await fetch(mediaUrl);
            if (!resp.ok) {
              throw new Error(`HTTP ${resp.status} while fetching ${mediaUrl}`);
            }
            const arr = await resp.arrayBuffer();
            const decoded = await sharedAudioEngine.ensureContext().decodeAudioData(arr);
            if (cancelled) return;
            sharedAudioEngine.loadAudioBuffer(decoded, videoRef.current);
          } catch (mediaErr) {
            console.error('[PULSE] 音訊載入失敗，改用影片音軌備援:', mediaUrl, mediaErr);
            if (videoRef.current) {
              sharedAudioEngine.loadVideoAsAudio(videoRef.current);
            }
          }
          if (cancelled) return;
          const syncedStartMs = await awaitOnlineAudioStart(1800);
          if (cancelled) return;
          setLoadingMsg('');
          sharedAudioEngine.start(1800, syncedStartMs, 1.0);
        } else {
          // 純自訂無外部音檔曲目：以 Web Audio 靜音高精度時鐘驅動落鍵與計分
          sharedAudioEngine.ensureContext();
          const syncedStartMs = await awaitOnlineAudioStart(1800);
          if (cancelled) return;
          setLoadingMsg('');
          sharedAudioEngine.start(1800, syncedStartMs, 1.0);
        }

        // 啟動高幀率動畫循環（統一使用 rAF timestamp 消除與 performance.now() 的微幅時鐘抖動）
        let lastFrameTime = -1;
        let lastHudUpdate = 0;
        let lastRectSig = '';
        let fpsFrames = 0;
        let fpsLastMark = -1;
        let currentFps = 60;
        let lastDiscreteKey = '';
        let lastAdFlag = false;
        let lastMutedFlag = false;
        let lastIntroSec: number | null = null;

        const loop = (now: number) => {
          if (cancelled) return;
          if (lastFrameTime < 0) {
            lastFrameTime = now;
            fpsLastMark = now;
          }
          const dtSec = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
          lastFrameTime = now;

          fpsFrames++;
          if (now - fpsLastMark >= 500) {
            currentFps = Math.round((fpsFrames * 1000) / (now - fpsLastMark));
            fpsFrames = 0;
            fpsLastMark = now;
          }

          const curSettings = settingsRef.current;
          const ytActive = Boolean(chart.youtubeVideoId && ytCtrlRef.current);
          const rawSongMs = ytActive
            ? ytCtrlRef.current!.getCurrentTimeMs()
            : sharedAudioEngine.getCurrentTimeMs();
          const adjustedSongMs = rawSongMs - curSettings.offsetMs - chartOffsetRef.current;
          const activeDurationMs = ytActive ? ytDurationRef.current : chart.durationMs;

          if (
            !ytActive &&
            !pausedRef.current &&
            !sharedAudioEngine.isContextRunning() &&
            !audioNeedsTapRef.current
          ) {
            audioNeedsTapRef.current = true;
            setAudioNeedsTap(true);
          }

          const clockRunning = ytActive
            ? ytCtrlRef.current!.isPlaying()
            : !pausedRef.current && sharedAudioEngine.isContextRunning();

          if (!pausedRef.current && clockRunning) {
            if (!ytActive) {
              sharedAudioEngine.syncVideoElement(videoRef.current);
            }

            // #8 時間扭曲能量消耗與自動還原偵測（連線對戰強制停用，維持 1.0x 公平與同步）
            if (!onlineSessionRef.current && curSettings.chronoWarpEnabled) {
              const chronoUpd = chronoRef.current.update(dtSec, now);
              if (chronoUpd.changed) {
                syncChronoRate();
              }
            }

            engine.update(adjustedSongMs, now, dtSec);
            if (engineP2Ref.current) {
              engineP2Ref.current.update(adjustedSongMs, now, dtSec);
            }

            // 讀取引擎零配置 autoJudgeEvents（徹底取代每幀 notes.map() 消除 GC 微卡頓）
            if (engine.autoJudgeEvents.length > 0) {
              const sendAutoEv = onlineSessionRef.current?.isTwoPlayerMatch();
              for (let i = 0; i < engine.autoJudgeEvents.length; i++) {
                const ev = engine.autoJudgeEvents[i];
                if (sendAutoEv) {
                  const mappedLane =
                    (ev.noteId ? origLaneByNoteIdRef.current.get(ev.noteId) : undefined) ??
                    reverseLaneMapRef.current.get(ev.lane) ??
                    ev.lane;
                  onlineSessionRef.current?.sendLaneEvent({
                    lane: mappedLane,
                    pressed: false,
                    songMs: adjustedSongMs,
                    noteId: ev.noteId,
                    grade: ev.grade,
                    isLongEnd: ev.isLongEnd,
                  });
                }
                coopTrackerRef.current?.recordJudge(ev.lane, ev.grade);
                chronoRef.current.onJudge(ev.grade);
                const dropTrigger =
                  dropCtrlRef.current?.onNoteJudged(
                    ev.noteId,
                    ev.grade,
                    adjustedSongMs,
                    now,
                    Boolean(ev.isAutoScratch)
                  ) ?? null;

                if (dropTrigger) {
                  sharedAudioEngine.playDropImpact(dropTrigger.kind, chart.dropChordMidi);
                  if (dropTrigger.kind === 'miss') {
                    triggerHaptic('miss', curSettings.hapticsEnabled);
                  }
                } else if (ev.isAutoScratch) {
                  if (curSettings.harmonicInstrument !== 'off' && chart.sourceType !== 'bms') {
                    sharedAudioEngine.playHarmonicNote({
                      instrument: curSettings.harmonicInstrument,
                      chartId: chart.youtubeVideoId || chart.id,
                      bpm: chart.bpm,
                      songTimeMs: adjustedSongMs,
                      lane: 0,
                      keyMode: engine.chart.keyMode,
                      grade: ev.grade,
                      volume: curSettings.hitsoundVolume,
                    });
                  } else {
                    sharedAudioEngine.playKeysound(ev.keysoundId, true);
                  }
                } else if (ev.grade === 'BAD' || ev.grade === 'POOR') {
                  triggerHaptic('miss', curSettings.hapticsEnabled);
                }
              }
            }

            // #2 CRT 模式：漏接 BAD / POOR 時命令式觸發純 GPU VHS 雜訊（零主畫面 React 重繪）
            const curBadPoor = engine.counts.BAD + engine.counts.POOR;
            if (curBadPoor > prevBadPoorCountRef.current) {
              prevBadPoorCountRef.current = curBadPoor;
              if (curSettings.arcadeCabinetMode) {
                arcadeOverlayRef.current?.triggerGlitch();
              }
            }
            if (engine.fever.enabled) {
              engine.fever.update(now);
              const nextReady = engine.fever.isBurstReady(now);
              const nextActive = engine.fever.burstActive;
              setBurstReadyUi((prev) => (prev === nextReady ? prev : nextReady));
              setBurstActiveUi((prev) => (prev === nextActive ? prev : nextActive));
              if (engine.fever.lastLevelUpMs !== lastFeverLevelUpPlayedRef.current && engine.fever.lastLevelUpMs > 0) {
                lastFeverLevelUpPlayedRef.current = engine.fever.lastLevelUpMs;
                sharedAudioEngine.playFeverLevelUp(engine.fever.level);
              }
              if (engine.fever.lastBreakMs !== lastFeverBreakPlayedRef.current && engine.fever.lastBreakMs > 0) {
                lastFeverBreakPlayedRef.current = engine.fever.lastBreakMs;
                sharedAudioEngine.playFeverBreak();
              }
            }
            if (bossCtrlRef.current?.enabled) {
              bossCtrlRef.current.update(adjustedSongMs, chart.bpm || 128, now);
            }
            if (onlineSessionRef.current?.room?.matchMode === 'relay' && onlineSessionRef.current.room.players.length >= 2) {
              const players = onlineSessionRef.current.room.players;
              const turn = computeRelayTurn(adjustedSongMs, chart.bpm || 128, players.length);
              const activeP = players[turn.activeIndex];
              const isMyTurn = activeP?.id === onlineSessionRef.current.playerId;
              const nextBanner = isMyTurn
                ? `接力棒在你手中！（剩 ${turn.barsUntilSwap} 小節換棒）`
                : `隊友回合：${activeP?.name ?? '隊友'}（剩 ${turn.barsUntilSwap} 小節換你）`;
              setRelayBanner((prev) => (prev === nextBanner ? prev : nextBanner));
            } else {
              setRelayBanner((prev) => (prev === '' ? prev : ''));
            }
          }

          // #3 幽靈戰書即時分差計算與超車／墓碑嗆聲氣泡觸發
          const progress01 = Math.max(0, Math.min(1, rawSongMs / Math.max(1, activeDurationMs)));
          const ghost = effectiveGhostRef.current;
          let ghostDiffPayload: { name: string; diffScore: number } | null = null;
          if (ghost) {
            const buckets = ghost.scoreBuckets;
            const ghostScoreNow =
              buckets && buckets.length > 0
                ? Math.round(
                    ((buckets[Math.min(buckets.length - 1, Math.floor(progress01 * buckets.length))] ??
                      0) /
                      100) *
                      1_000_000
                  )
                : Math.round(ghost.score * progress01);
            const diffScore = engine.score - ghostScoreNow;
            ghostDiffPayload = { name: ghost.playerName, diffScore };

            if (!ghostIntroShownRef.current && rawSongMs > 1200 && clockRunning) {
              ghostIntroShownRef.current = true;
              showGhostBubble(
                `👻 ${ghost.playerName}：「${ghost.taunt || '敢不敢來挑戰我的紀錄？'}」`
              );
            }
            if (
              !ghost.cleared &&
              typeof ghost.failProgress === 'number' &&
              !ghostPassedTombRef.current &&
              progress01 * 100 > ghost.failProgress + 0.5
            ) {
              ghostPassedTombRef.current = true;
              showGhostBubble(
                `🔥 你已跨越 ${ghost.playerName} 的陣亡墓碑 (${Math.round(ghost.failProgress)}%)！繼續衝！`
              );
            }
            if (
              !ghostOvertakeShownRef.current &&
              progress01 > 0.25 &&
              prevGhostDiffRef.current !== null &&
              prevGhostDiffRef.current < 0 &&
              diffScore > 0
            ) {
              ghostOvertakeShownRef.current = true;
              showGhostBubble(
                `⚡ 反超 ${ghost.playerName}！對手嗆聲：「${ghost.taunt || '竟然被你超車了？！'}」`
              );
            }
            prevGhostDiffRef.current = diffScore;
          }

          const dropVisual =
            dropCtrlRef.current?.enabled
              ? dropCtrlRef.current.getVisualSnapshot(adjustedSongMs, now)
              : null;

          // Online multiplayer: stream throttled 10Hz progress & compute live 2-8 player standings
          const os = onlineSessionRef.current;
          let onlineStandingsPayload = null;
          if (os && clockRunning) {
            const failJustHappened = engine.failedOut && !onlineSentFailRef.current;
            if (failJustHappened) onlineSentFailRef.current = true;
            os.sendProgress(
              {
                progress01,
                songMs: Math.round(adjustedSongMs),
                score: engine.score,
                accuracy: engine.getAccuracy(),
                combo: engine.combo,
                gauge: engine.gauge,
                failedOut: engine.failedOut,
                failProgress: engine.failProgress,
                pressedMask: buildPressedMask(engine.lanePressed, reverseLaneMapRef.current),
              },
              failJustHappened
            );
            const mirror = opponentMirrorRef.current;
            if (mirror && os.isTwoPlayerMatch()) {
              const opp = os.getOpponentInfo();
              mirror.disconnected = Boolean(opp && !opp.connected);
              mirror.advance(dtSec, now, adjustedSongMs);
            }
            onlineStandingsPayload = os.getLiveStandings({
              score: engine.score,
              accuracy: engine.getAccuracy(),
              combo: engine.combo,
              gauge: engine.gauge,
              failedOut: engine.failedOut,
              failProgress: engine.failProgress,
            });
          } else if (os) {
            onlineStandingsPayload = os.getLiveStandings();
          }

          // 繪製主軌道 Canvas（直接讀取 ResizeObserver 快取尺寸，零 Reflow）
          const canvas = trackCanvasRef.current;
          if (canvas) {
            const { w: cssW, h: cssH } = canvasSizeRef.current;
            const dpr = canvas.width / Math.max(1, cssW);
            const ctx = canvas.getContext('2d', { alpha: true });
            if (ctx) {
              ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
              const extras: RenderExtras = {
                crossOrigins:
                  curSettings.mvBridgeEnabled && !versusActive
                    ? crossOriginsRef.current
                    : undefined,
                chronoState: !os && curSettings.chronoWarpEnabled ? chronoRef.current.state : 'normal',
                chronoEnergy: chronoRef.current.energy,
                ghostDiff: ghostDiffPayload,
                onlineStandings: onlineStandingsPayload,
                opponentMirror: isOnlineTwoPlayer ? opponentMirrorRef.current : null,
                showOnlineOpponentView: isOnlineTwoPlayer && Boolean(curSettings.showOnlineOpponentView),
                versusEngine: engineP2Ref.current,
                partyMode: activeParty,
                safeArea: safeAreaRef.current,
                dropState: dropVisual,
                bossState: bossCtrlRef.current?.enabled ? bossCtrlRef.current.getSnapshot() : null,
              };
              const metrics = rendererRef.current.render(
                ctx,
                cssW,
                cssH,
                engine,
                curSettings,
                adjustedSongMs,
                now,
                dtSec,
                extras
              );
              layoutMetricsRef.current = metrics;

              const sa = safeAreaRef.current;
              const sig = `${Math.round(metrics.videoRect.x)}-${Math.round(metrics.videoRect.y)}-${Math.round(metrics.videoRect.w)}-${Math.round(metrics.videoRect.h)}-${metrics.isCompactHeight}-${metrics.isPortraitMobile}-${metrics.groups.length}-${curSettings.hideVideo}-${curSettings.laneWidthScale.toFixed(2)}-${metrics.resolvedStyle}-${metrics.scratchSide}-${activeParty}-${curSettings.judgeLineOffsetPx}-${curSettings.oneHandMode}-${Math.round(sa.top)}-${Math.round(sa.right)}-${Math.round(sa.bottom)}-${Math.round(sa.left)}`;
              if (sig !== lastRectSig) {
                lastRectSig = sig;
                setVideoRect(metrics.videoRect);
                setCompactHud(metrics.isCompactHeight);
                setPortraitMobile(metrics.isPortraitMobile);
                setTouchGroups(
                  computeTouchGroups(metrics, cssW, cssH, activeParty, curSettings.hideVideo)
                );
              }
            }
          }

          // 繪製 Procedural BGA 或 BMS 圖片 BGA（隱藏影片時跳過繪製以節省 GPU 與電量）
          const bgaCanvas = bgaCanvasRef.current;
          if (bgaCanvas && !curSettings.hideVideo && !chart.videoUrl && !chart.youtubeVideoId) {
            const bw = Math.max(1, Math.round(layoutMetricsRef.current?.videoRect.w ?? 640));
            const bh = Math.max(1, Math.round(layoutMetricsRef.current?.videoRect.h ?? 360));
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
                  sharedAudioEngine.getAnalyser(),
                  dropVisual
                );
              }
            }
          }

          // 節流更新 HUD：高頻指標直接寫入 DOM ref（0 次 React 重繪），僅離散狀態變化才呼叫 setState
          if (now - lastHudUpdate > 125) {
            lastHudUpdate = now;
            const isAd = Boolean(ytActive && ytCtrlRef.current?.isAdPlaying());
            if (ytActive) {
              if (isAd !== lastAdFlag) {
                lastAdFlag = isAd;
                setAdActive(isAd);
              }
              const rawSt = ytCtrlRef.current?.getRawPlayerState() ?? -1;
              if ((isAd || rawSt === 1) && ytNeedsClickRef.current) {
                setYtNeedsClick(false);
              }
              const isMutedNow = Boolean(
                !isAd &&
                  ytCtrlRef.current?.isPlaying() &&
                  ytCtrlRef.current?.isMuted()
              );
              if (isMutedNow !== lastMutedFlag) {
                lastMutedFlag = isMutedNow;
                setYtMutedWarning(isMutedNow);
              }
              // 廣告剛略過／結束切回正片瞬間，主動將鍵盤焦點拉回遊戲視窗，立刻可接音符！
              if (prevAdActiveRef.current && !isAd) {
                if (document.activeElement?.tagName === 'IFRAME') {
                  (document.activeElement as HTMLElement).blur();
                }
                window.focus();
              }
              prevAdActiveRef.current = isAd;
            }
            const untilFirstMs = firstNoteMsRef.current - adjustedSongMs;
            const nextIntroSec =
              !isAd && clockRunning && untilFirstMs > 1800 && firstNoteMsRef.current >= 5000
                ? Math.ceil(untilFirstMs / 1000)
                : null;
            if (nextIntroSec !== lastIntroSec) {
              lastIntroSec = nextIntroSec;
              setIntroCountdownSec(nextIntroSec);
            }

            const acc = engine.getAccuracy();
            const gaugePct = Math.round(engine.gauge);
            const filledSeg = Math.round((engine.gauge / 100) * 50);
            const barWidthPct = Math.max(0, Math.min(100, (filledSeg / 50) * 100));
            const chronoSnap = chronoRef.current.getSnapshot(now);
            const chronoPct = `${Math.round(chronoSnap.energy)}%`;

            // 直接更新高頻 DOM 文字與進度條（徹底避開整棵 GameplayScreen React reconcile）
            if (scoreTextRef.current) {
              scoreTextRef.current.textContent = engine.score.toString().padStart(7, '0');
            }
            if (progressTextRef.current) {
              progressTextRef.current.textContent = `${Math.round(progress01 * 100)}%`;
            }
            if (progressBarRef.current) {
              progressBarRef.current.style.width = `${progress01 * 100}%`;
            }
            if (accTextRef.current) {
              accTextRef.current.textContent = `${acc.toFixed(1)}%`;
            }
            if (fpsValueRef.current) {
              fpsValueRef.current.textContent = String(currentFps);
            }
            if (fpsWrapRef.current) {
              fpsWrapRef.current.style.color = currentFps >= 55 ? '#34d399' : '#facc15';
            }
            if (gaugePctRef.current) {
              gaugePctRef.current.textContent = `${gaugePct}%`;
              gaugePctRef.current.style.color = engine.gauge >= 80 ? '#34d399' : '#38bdf8';
            }
            if (gaugeBarRef.current) {
              gaugeBarRef.current.style.width = `${barWidthPct}%`;
              gaugeBarRef.current.style.backgroundSize =
                filledSeg > 0 ? `${(50 / filledSeg) * 100}% 100%` : '100% 100%';
            }
            if (exGaugePctRef.current) {
              exGaugePctRef.current.textContent = `${gaugePct}%`;
              exGaugePctRef.current.style.color = engine.isDanger ? '#f43f5e' : '#fde047';
            }
            if (exGaugeBarRef.current) {
              exGaugeBarRef.current.style.width = `${barWidthPct}%`;
              exGaugeBarRef.current.style.background =
                filledSeg <= 15
                  ? '#ef4444'
                  : 'linear-gradient(90deg, #ef4444 0%, #f43f5e 40%, #fde047 100%)';
            }
            if (engine.fever.enabled) {
              const fSnap = engine.fever.getSnapshot();
              const isMax = fSnap.level >= 5;
              const fStyle = FEVER_TIER_STYLES[fSnap.level];
              const nextStyle = FEVER_TIER_STYLES[Math.min(5, fSnap.level + 1) as 1 | 2 | 3 | 4 | 5];
              const pct = isMax ? 100 : Math.round(fSnap.gauge01 * 100);
              if (feverBarRef.current) {
                feverBarRef.current.style.width = `${pct}%`;
                feverBarRef.current.style.background = isMax
                  ? 'linear-gradient(90deg, #f97316 0%, #facc15 50%, #fef08a 100%)'
                  : `linear-gradient(90deg, ${fStyle.level >= 2 ? fStyle.primary : '#38bdf8'} 0%, ${nextStyle.primary} 100%)`;
              }
              if (feverShimmerRef.current) {
                const activeShimmer = fSnap.level >= 2 && !reducedMotionRef.current;
                feverShimmerRef.current.style.display = activeShimmer ? 'block' : 'none';
                feverShimmerRef.current.className = isMax
                  ? 'fever-bar-shimmer fever-bar-shimmer-max'
                  : 'fever-bar-shimmer';
              }
              if (feverLabelRef.current) {
                feverLabelRef.current.textContent = isMax
                  ? 'MAX FEVER x5'
                  : fSnap.level >= 2
                  ? `FEVER x${fSnap.level}`
                  : 'FEVER x1';
                feverLabelRef.current.style.color = fSnap.level >= 2 ? fStyle.text : '#94a3b8';
              }
              if (feverPctRef.current) {
                feverPctRef.current.textContent = isMax ? 'MAX!' : `${pct}%`;
                feverPctRef.current.style.color = isMax ? '#fef08a' : nextStyle.text;
              }
              if (feverEdgeOverlayRef.current) {
                const lvlAge = now - fSnap.lastLevelUpMs;
                const burst = !reducedMotionRef.current && fSnap.level >= 2 && lvlAge >= 0 && lvlAge < 520
                  ? (1 - lvlAge / 520) * 0.48
                  : 0;
                const brkAge = now - fSnap.lastBreakMs;
                const brk = !reducedMotionRef.current && brkAge >= 0 && brkAge < 320
                  ? (1 - brkAge / 320) * 0.45
                  : 0;
                const pulse = reducedMotionRef.current
                  ? 0.85
                  : 0.72 + 0.28 * Math.sin(now / (isMax ? 105 : 165));
                if (brk > 0.02) {
                  feverEdgeOverlayRef.current.style.opacity = `${brk.toFixed(3)}`;
                  feverEdgeOverlayRef.current.style.background =
                    'radial-gradient(ellipse at 50% 50%, transparent 52%, rgba(244, 63, 94, 0.36) 86%, rgba(225, 29, 72, 0.65) 100%)';
                } else if (fSnap.level >= 2) {
                  const edgeAlpha = Math.min(0.85, (0.14 + fSnap.level * 0.065) * pulse + burst);
                  feverEdgeOverlayRef.current.style.opacity = `${edgeAlpha.toFixed(3)}`;
                  feverEdgeOverlayRef.current.style.background =
                    `radial-gradient(ellipse at 50% 50%, transparent 58%, rgba(${fStyle.glowRgb}, 0.28) 88%, rgba(${fStyle.glowRgb}, 0.62) 100%)`;
                } else {
                  feverEdgeOverlayRef.current.style.opacity = '0';
                }
              }
            } else if (feverEdgeOverlayRef.current) {
              feverEdgeOverlayRef.current.style.opacity = '0';
            }
            if (chronoBulletBarRef.current) {
              chronoBulletBarRef.current.style.width = chronoPct;
            }
            if (chronoOverclockBarRef.current) {
              chronoOverclockBarRef.current.style.width = chronoPct;
            }

            // 僅在離散狀態真正改變時觸發 React setHud
            const discreteKey = `${engine.isDanger ? 1 : 0}:${engine.remainingMisses}:${engine.missLimit}:${chronoSnap.state}:${chronoSnap.canActivate ? 1 : 0}`;
            if (discreteKey !== lastDiscreteKey) {
              lastDiscreteKey = discreteKey;
              setHud({
                score: engine.score,
                exScore: engine.exScore,
                combo: engine.combo,
                gauge: engine.gauge,
                remainingMisses: engine.remainingMisses,
                missLimit: engine.missLimit,
                isDanger: engine.isDanger,
                accuracy: acc,
                progress: progress01,
                currentTimeMs: rawSongMs,
                fps: currentFps,
                chronoEnergy: chronoSnap.energy,
                chronoState: chronoSnap.state,
                chronoCanActivate: chronoSnap.canActivate,
              });
            }
          }

          // 判斷是否觸發關門失敗或曲終
          if (!finishedRef.current && !pausedRef.current) {
            if (engine.failedOut) {
              finishedRef.current = true;
              const failPct = Math.max(
                0,
                Math.min(100, Math.round((rawSongMs / Math.max(1, activeDurationMs)) * 100))
              );
              engine.failProgress = failPct;
              sharedAudioEngine.setPlaybackRate(1.0);
              sharedAudioEngine.stop();
              ytCtrlRef.current?.pause();
              if (videoRef.current && !videoRef.current.paused) {
                videoRef.current.pause();
              }
              sharedAudioEngine.playFailShutterSound();
              setHud((prev) => ({
                ...prev,
                gauge: 0,
                remainingMisses: 0,
                isDanger: true,
                progress: failPct / 100,
              }));
              setClosedResult(buildFinalPlayResult(engine));
              return;
            }
            if (
              (!ytActive && rawSongMs >= activeDurationMs + 400) ||
              (ytActive && rawSongMs >= activeDurationMs - 150)
            ) {
              finishedRef.current = true;
              sharedAudioEngine.setPlaybackRate(1.0);
              sharedAudioEngine.stop();
              ytCtrlRef.current?.pause();
              onComplete(buildFinalPlayResult(engine));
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
      sharedAudioEngine.setPlaybackRate(1.0);
      sharedAudioEngine.stop();
      ytCtrlRef.current?.destroy();
      ytCtrlRef.current = null;
      for (const u of bmsBgaUrlsRef.current) {
        URL.revokeObjectURL(u);
      }
      bmsBgaUrlsRef.current = [];
    };
  }, [chart, startFromMs, startAtServerMs, onComplete, runNonce, arcadeReady, partyMode, buildFinalPlayResult, showGhostBubble, syncChronoRate, clearResumeCountdown]);

  // 統一的軌道按下 / 放開觸發器（鍵盤、多點觸控與 DJ 搓盤共用，支援 P1/P2）
  const mapLaneForOpponent = useCallback((lane: number, noteId?: string): number => {
    if (noteId) {
      const orig = origLaneByNoteIdRef.current.get(noteId);
      if (typeof orig === 'number') return orig;
    }
    const rev = reverseLaneMapRef.current.get(lane);
    return typeof rev === 'number' ? rev : lane;
  }, []);

  const triggerLaneDown = useCallback(
    (lane: number, player: 1 | 2 = 1, skipAudio = false) => {
      const targetEngine = player === 2 ? engineP2Ref.current : engineRef.current;
      if (pausedRef.current || finishedRef.current || !targetEngine) return;
      const now = performance.now();
      const rawSongMs =
        chart.youtubeVideoId && ytCtrlRef.current
          ? ytCtrlRef.current.getCurrentTimeMs()
          : sharedAudioEngine.getCurrentTimeMs();
      const songMs = rawSongMs - settingsRef.current.offsetMs - chartOffsetRef.current;
      const outcome = targetEngine.handleLaneDown(lane, songMs, now);
      if (onlineSessionRef.current?.isTwoPlayerMatch()) {
        onlineSessionRef.current.sendLaneEvent({
          lane: mapLaneForOpponent(lane, outcome.noteId),
          pressed: true,
          songMs,
          noteId: outcome.noteId,
          grade: outcome.judged?.grade,
          isLongEnd: outcome.judged?.isLongEnd,
        });
      }
      const isScratchLane = targetEngine.chart.keyMode === '5k+s' && lane === 0;
      const hapticsOn = settingsRef.current.hapticsEnabled;

      // 觸覺微震回饋：命中單鍵 tap / 轉盤 scratch / BAD 或 POOR 則 miss
      if (outcome.judged) {
        if (outcome.judged.grade === 'BAD' || outcome.judged.grade === 'POOR') {
          triggerHaptic('miss', hapticsOn);
        } else if (!skipAudio || !isScratchLane) {
          triggerHaptic(isScratchLane ? 'scratch' : 'tap', hapticsOn);
        }
      } else if (isScratchLane && !skipAudio) {
        triggerHaptic('scratch', hapticsOn);
      }

      // 記錄 2P 協力、時間扭曲充能、DROP HIT 引爆與 CRT VHS 失誤雜訊
      if (player === 1 && targetEngine.fever.enabled) {
        if (targetEngine.lastFeverEvent?.leveledUp) {
          lastFeverLevelUpPlayedRef.current = targetEngine.fever.lastLevelUpMs;
          sharedAudioEngine.playFeverLevelUp(targetEngine.fever.level);
        } else if (targetEngine.lastFeverEvent?.broken) {
          lastFeverBreakPlayedRef.current = targetEngine.fever.lastBreakMs;
          sharedAudioEngine.playFeverBreak();
        }
      }
      let handledByDropImpact = false;
      if (player === 1 && outcome.judged) {
        if (bossCtrlRef.current?.enabled) {
          bossCtrlRef.current.onJudge(
            outcome.judged.grade,
            targetEngine.fever.getMultiplier(),
            targetEngine.fever.burstActive,
            now
          );
        }
        if (targetEngine.fever.burstActive && (outcome.judged.grade === 'P-GREAT' || outcome.judged.grade === 'GREAT')) {
          sharedAudioEngine.playBurstHit();
        }
        coopTrackerRef.current?.recordEvent(outcome.judged);
        chronoRef.current.onJudge(outcome.judged.grade);
        const dropTrigger =
          dropCtrlRef.current?.onNoteJudged(
            outcome.noteId,
            outcome.judged.grade,
            songMs,
            now,
            false
          ) ?? null;
        if (dropTrigger) {
          handledByDropImpact = true;
          sharedAudioEngine.playDropImpact(dropTrigger.kind, chart.dropChordMidi);
        }
        if (outcome.judged.grade === 'BAD' || outcome.judged.grade === 'POOR') {
          prevBadPoorCountRef.current =
            targetEngine.counts.BAD + targetEngine.counts.POOR;
          if (settingsRef.current.arcadeCabinetMode) {
            arcadeOverlayRef.current?.triggerGlitch();
          }
        }
      }

      if (!skipAudio && !handledByDropImpact) {
        const curSettings = settingsRef.current;
        if (curSettings.harmonicInstrument !== 'off' && chart.sourceType !== 'bms') {
          sharedAudioEngine.playHarmonicNote({
            instrument: curSettings.harmonicInstrument,
            chartId: chart.youtubeVideoId || chart.id,
            bpm: chart.bpm,
            songTimeMs: songMs,
            lane,
            keyMode: targetEngine.chart.keyMode,
            grade: outcome.judged?.grade as JudgeGrade | undefined,
            volume: curSettings.hitsoundVolume,
          });
        } else {
          sharedAudioEngine.playKeysound(
            outcome.keysoundId,
            isScratchLane
          );
        }
      }
    },
    [chart.bpm, chart.dropChordMidi, chart.id, chart.sourceType, chart.youtubeVideoId, mapLaneForOpponent]
  );

  const triggerLaneUp = useCallback(
    (lane: number, player: 1 | 2 = 1) => {
      const targetEngine = player === 2 ? engineP2Ref.current : engineRef.current;
      if (pausedRef.current || finishedRef.current || !targetEngine) return;
      const now = performance.now();
      const rawSongMs =
        chart.youtubeVideoId && ytCtrlRef.current
          ? ytCtrlRef.current.getCurrentTimeMs()
          : sharedAudioEngine.getCurrentTimeMs();
      const songMs = rawSongMs - settingsRef.current.offsetMs - chartOffsetRef.current;
      const judged = targetEngine.handleLaneUp(lane, songMs, now);
      const judgedNoteId = targetEngine.lastJudgedNoteId;
      if (onlineSessionRef.current?.isTwoPlayerMatch()) {
        onlineSessionRef.current.sendLaneEvent({
          lane: mapLaneForOpponent(lane, judgedNoteId),
          pressed: false,
          songMs,
          noteId: judgedNoteId,
          grade: judged?.grade,
          isLongEnd: judged?.isLongEnd,
        });
      }
      if (judged && (judged.grade === 'BAD' || judged.grade === 'POOR')) {
        triggerHaptic('miss', settingsRef.current.hapticsEnabled);
      }
      if (player === 1 && judged) {
        if (targetEngine.fever.enabled) {
          if (targetEngine.lastFeverEvent?.leveledUp) {
            lastFeverLevelUpPlayedRef.current = targetEngine.fever.lastLevelUpMs;
            sharedAudioEngine.playFeverLevelUp(targetEngine.fever.level);
          } else if (targetEngine.lastFeverEvent?.broken) {
            lastFeverBreakPlayedRef.current = targetEngine.fever.lastBreakMs;
            sharedAudioEngine.playFeverBreak();
          }
        }
        coopTrackerRef.current?.recordEvent(judged);
        chronoRef.current.onJudge(judged.grade);
        if (judged.grade === 'BAD' || judged.grade === 'POOR') {
          prevBadPoorCountRef.current =
            targetEngine.counts.BAD + targetEngine.counts.POOR;
          if (settingsRef.current.arcadeCabinetMode) {
            arcadeOverlayRef.current?.triggerGlitch();
          }
        }
      }
    },
    [chart.youtubeVideoId, mapLaneForOpponent]
  );

  // #1 實體感 DJ 雙向搓盤（手機甩機陀螺儀 + 滑鼠滾輪雙向搓盤）
  useEffect(() => {
    if (!arcadeReady || isVersusMode || chart.keyMode !== '5k+s') return;
    if (!settings.gyroScratchEnabled && !settings.wheelScratchEnabled) return;

    const controller = new TurntableController();
    let releaseTimer: number | null = null;
    controller.attach({
      enableGyro: settings.gyroScratchEnabled,
      enableWheel: settings.wheelScratchEnabled,
      onScratch: (dir, intensity) => {
        if (pausedRef.current || finishedRef.current || !engineRef.current) return;
        sharedAudioEngine.ensureContext();
        triggerLaneDown(0, 1, true);
        engineRef.current.applyScratchImpulse(dir, intensity);
        sharedAudioEngine.playVinylScratchDirectional(dir);
        if (releaseTimer !== null) window.clearTimeout(releaseTimer);
        releaseTimer = window.setTimeout(() => {
          triggerLaneUp(0, 1);
          releaseTimer = null;
        }, 65);
      },
    });

    return () => {
      if (releaseTimer !== null) window.clearTimeout(releaseTimer);
      controller.detach();
    };
  }, [
    arcadeReady,
    isVersusMode,
    chart.keyMode,
    settings.gyroScratchEnabled,
    settings.wheelScratchEnabled,
    triggerLaneDown,
    triggerLaneUp,
  ]);

  // 鍵盤低延遲輸入監聽（支援單人/2P協力、2P左右PK 以及 Q/E 時間扭曲熱鍵）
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
        if (finishedRef.current || !arcadeReady) return;
        togglePause();
        return;
      }

      // Quick retry: R when paused, or Shift+R during gameplay (disabled during online matches)
      if (
        !onlineSessionRef.current &&
        e.code === 'KeyR' &&
        !e.repeat &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !finishedRef.current &&
        (pausedRef.current || e.shiftKey)
      ) {
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
        e.preventDefault();
        handleRestartRef.current();
        return;
      }

      if (pausedRef.current || finishedRef.current || !arcadeReady) return;

      // 2027 Skill Burst (MV 覺醒爆發)：KeyB 或 ShiftRight 觸發（僅限單人模式）
      if (
        !onlineSessionRef.current &&
        (e.code === 'KeyB' || e.code === 'ShiftRight') &&
        !e.repeat &&
        engineRef.current?.fever.tryActivateBurst(performance.now())
      ) {
        sharedAudioEngine.playFeverBurstActivate();
        setBurstReadyUi(false);
        setBurstActiveUi(true);
        return;
      }

      // 若瀏覽器暫停了 YouTube 自動開播，玩家按任意打歌鍵 / Space / Enter 即可直接解鎖開播，免移滑鼠！
      if (isYouTube && ytNeedsClickRef.current && !e.repeat) {
        const isActionKey =
          e.code === 'Space' ||
          e.code === 'Enter' ||
          codeToLane(e.code) !== -1 ||
          Boolean(getVersusKeyToPlayerLane(e.code));
        if (isActionKey) {
          e.preventDefault();
          sharedAudioEngine.unlockForMobile();
          ytCtrlRef.current?.unlockAndPlay(settingsRef.current.masterVolume);
          setYtNeedsClick(false);
          return;
        }
      }

      // #5 雙人左右 PK / 平板 180° 鍵盤對映
      const curParty = settingsRef.current.partyMode;
      if (curParty === 'versus-split' || curParty === 'tabletop-180') {
        const versusMap = getVersusKeyToPlayerLane(e.code);
        if (versusMap) {
          e.preventDefault();
          if (e.repeat) return;
          triggerLaneDown(versusMap.lane, versusMap.player);
          return;
        }
      } else {
        const lane = codeToLane(e.code);
        if (lane !== -1 && engineRef.current) {
          e.preventDefault();
          if (e.repeat) return;
          triggerLaneDown(lane, 1);
          return;
        }
      }

      // #8 時間扭曲熱鍵：Q = 0.75x 子彈時間，E = 1.25x 超頻暴走
      if (settingsRef.current.chronoWarpEnabled && !e.repeat) {
        if (e.code === 'KeyQ') {
          e.preventDefault();
          toggleChronoWarp('bullet');
          return;
        } else if (e.code === 'KeyE') {
          e.preventDefault();
          toggleChronoWarp('overclock');
          return;
        }
      }

      // BM98 SUDDEN+ 即時微調熱鍵：[ 收起簾幕 (-5%) / ] 拉下簾幕 (+5%)
      if ((e.code === 'BracketLeft' || e.code === 'BracketRight') && !e.repeat) {
        e.preventDefault();
        const curSud = clampSuddenPlusRatio(settingsRef.current.suddenPlusRatio);
        const delta = e.code === 'BracketRight' ? 0.05 : -0.05;
        const nextSud = clampSuddenPlusRatio(curSud + delta);
        if (nextSud !== curSud) {
          onUpdateSettings({ ...settingsRef.current, suddenPlusRatio: nextSud });
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (pausedRef.current || finishedRef.current || !arcadeReady) return;

      // 2027 Skill Burst (MV 覺醒爆發)：KeyB 或 ShiftRight 觸發（僅限單人模式）
      if (
        !onlineSessionRef.current &&
        (e.code === 'KeyB' || e.code === 'ShiftRight') &&
        !e.repeat &&
        engineRef.current?.fever.tryActivateBurst(performance.now())
      ) {
        sharedAudioEngine.playFeverBurstActivate();
        setBurstReadyUi(false);
        setBurstActiveUi(true);
        return;
      }

      // 若瀏覽器暫停了 YouTube 自動開播，玩家按任意打歌鍵 / Space / Enter 即可直接解鎖開播，免移滑鼠！
      if (isYouTube && ytNeedsClickRef.current && !e.repeat) {
        const isActionKey =
          e.code === 'Space' ||
          e.code === 'Enter' ||
          codeToLane(e.code) !== -1 ||
          Boolean(getVersusKeyToPlayerLane(e.code));
        if (isActionKey) {
          e.preventDefault();
          sharedAudioEngine.unlockForMobile();
          ytCtrlRef.current?.unlockAndPlay(settingsRef.current.masterVolume);
          setYtNeedsClick(false);
          return;
        }
      }
      const curParty = settingsRef.current.partyMode;
      if (curParty === 'versus-split' || curParty === 'tabletop-180') {
        const versusMap = getVersusKeyToPlayerLane(e.code);
        if (versusMap) {
          triggerLaneUp(versusMap.lane, versusMap.player);
        }
        return;
      }
      const lane = codeToLane(e.code);
      if (lane === -1 || !engineRef.current) return;
      triggerLaneUp(lane, 1);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [chart, arcadeReady, isYouTube, onUpdateSettings, toggleChronoWarp, togglePause, triggerLaneDown, triggerLaneUp]);

  // 當玩家點擊 YouTube 影片上的「略過廣告」後，自動將鍵盤焦點優雅拉回遊戲視窗
  useEffect(() => {
    if (!isYouTube) return;
    let refocusTimer = 0;
    const onWindowBlur = () => {
      window.clearTimeout(refocusTimer);
      refocusTimer = window.setTimeout(() => {
        if (document.activeElement?.tagName === 'IFRAME') {
          (document.activeElement as HTMLElement).blur();
          window.focus();
        }
      }, 320);
    };
    window.addEventListener('blur', onWindowBlur);
    return () => {
      window.clearTimeout(refocusTimer);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [isYouTube]);

  // iPhone / iPad 原生多點觸控（Multi-Touch）打擊、遲滯防長押斷開、5K+S 轉盤防誤鎖、全螢幕防手勢攔截（零 Reflow）
  useEffect(() => {
    const root = gameRootRef.current;
    if (!root) return;

    const updateTouchDebug = () => {
      if (!touchDebugEnabled || !touchDebugElRef.current) return;
      const s = touchDebugStatsRef.current;
      touchDebugElRef.current.textContent =
        `TOUCH S:${s.starts} H:${s.hits} M:${s.misses} C:${s.cancels} A:${activeTouchesRef.current.size} | ${s.last}`;
    };

    const isInteractiveTarget = (node: EventTarget | null): boolean => {
      if (!(node instanceof Element)) return false;
      if (node.closest('button, input, select, textarea, a, [role="button"], [data-touch-passthrough="true"]')) {
        return true;
      }
      if (ytInteractiveRef.current && ytContainerRef.current?.contains(node)) {
        return true;
      }
      return false;
    };

    const hitTestTarget = (
      clientX: number,
      clientY: number
    ): { player: 1 | 2; lane: number } | null => {
      const rect = canvasRectRef.current;
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      return hitTestLaneTarget(
        x,
        y,
        rect.width,
        rect.height,
        layoutMetricsRef.current,
        settingsRef.current.partyMode
      );
    };

    const isScratchTarget = (target: { player: 1 | 2; lane: number }): boolean => {
      const curParty = settingsRef.current.partyMode;
      const versus = curParty === 'versus-split' || curParty === 'tabletop-180';
      return !versus && chart.keyMode === '5k+s' && target.player === 1 && target.lane === 0;
    };

    const isLaneHoldingLong = (player: 1 | 2, lane: number): boolean => {
      const eng = player === 2 ? engineP2Ref.current : engineRef.current;
      if (!eng) return false;
      for (let i = 0; i < eng.notes.length; i++) {
        const n = eng.notes[i];
        if (n.lane === lane && n.state === 'holding') {
          return true;
        }
      }
      return false;
    };

    const isWithinHysteresis = (
      clientX: number,
      clientY: number,
      prev: { player: 1 | 2; lane: number }
    ): boolean => {
      const rect = canvasRectRef.current;
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      return isPointWithinLaneHysteresis(
        x,
        y,
        prev,
        rect.width,
        rect.height,
        layoutMetricsRef.current,
        settingsRef.current.partyMode,
        isLaneHoldingLong(prev.player, prev.lane)
      );
    };

    const isTargetHeldByOtherTouch = (
      target: { player: 1 | 2; lane: number },
      excludeId: number
    ): boolean => {
      for (const [tid, t] of activeTouchesRef.current.entries()) {
        if (tid !== excludeId && t.player === target.player && t.lane === target.lane) {
          return true;
        }
      }
      return false;
    };

    const onTouchStart = (e: TouchEvent) => {
      if (!arcadeReadyRef.current || pausedRef.current || finishedRef.current) return;
      if (isInteractiveTarget(e.target)) return;
      // Always block Safari scroll / double-tap / 3-finger undo gestures during active gameplay.
      e.preventDefault();
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        const target = hitTestTarget(t.clientX, t.clientY);
        if (touchDebugEnabled) {
          touchDebugStatsRef.current.starts++;
          if (target) touchDebugStatsRef.current.hits++;
          else touchDebugStatsRef.current.misses++;
          touchDebugStatsRef.current.last = `${Math.round(t.clientX)},${Math.round(t.clientY)} ${target ? `P${target.player}L${target.lane}` : 'MISS'}`;
        }
        if (target) {
          if (!sharedAudioEngine.isContextRunning()) {
            sharedAudioEngine.ensureContext();
          }
          const lockedScratch = isScratchTarget(target);
          activeTouchesRef.current.set(t.identifier, {
            player: target.player,
            lane: target.lane,
            startX: t.clientX,
            startY: t.clientY,
            lastScratchY: t.clientY,
            lockedScratch,
          });
          triggerLaneDown(target.lane, target.player);
        }
      }
      updateTouchDebug();
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!arcadeReadyRef.current || pausedRef.current || finishedRef.current) return;
      if (isInteractiveTarget(e.target) && activeTouchesRef.current.size === 0) return;
      e.preventDefault();
      if (activeTouchesRef.current.size === 0) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        const prevTarget = activeTouchesRef.current.get(t.identifier);
        if (!prevTarget) continue;

        // 5K+S 轉盤防誤鎖：垂直滑動照常搓盤；若未長押轉盤且明確橫向滑進鍵位區 >= 24px，允許切入相鄰鍵
        if (prevTarget.lockedScratch || isScratchTarget(prevTarget)) {
          const dx = Math.abs(t.clientX - prevTarget.startX);
          const candidate =
            dx >= SCRATCH_UNLOCK_DX_PX && !isLaneHoldingLong(prevTarget.player, prevTarget.lane)
              ? hitTestTarget(t.clientX, t.clientY)
              : null;
          if (candidate && !isScratchTarget(candidate)) {
            if (!isTargetHeldByOtherTouch(prevTarget, t.identifier)) {
              triggerLaneUp(prevTarget.lane, prevTarget.player);
            }
            activeTouchesRef.current.set(t.identifier, {
              player: candidate.player,
              lane: candidate.lane,
              startX: t.clientX,
              startY: t.clientY,
              lastScratchY: t.clientY,
              lockedScratch: false,
            });
            triggerLaneDown(candidate.lane, candidate.player);
            continue;
          }
          const dy = t.clientY - prevTarget.lastScratchY;
          if (Math.abs(dy) >= 24) {
            const dir: 1 | -1 = dy > 0 ? 1 : -1;
            prevTarget.lastScratchY = t.clientY;
            if (!sharedAudioEngine.isContextRunning()) {
              sharedAudioEngine.ensureContext();
            }
            triggerLaneDown(0, 1, true);
            engineRef.current?.applyScratchImpulse(dir, 1.2);
            sharedAudioEngine.playVinylScratchDirectional(dir);
            triggerHaptic('scratch', settingsRef.current.hapticsEnabled);
          }
          continue;
        }

        // 放寬遲滯緩衝（一般鍵 20px、長押 holding 26px），避免快速連打指腹微滾誤放鍵
        if (isWithinHysteresis(t.clientX, t.clientY, prevTarget)) {
          continue;
        }

        const nextTarget = hitTestTarget(t.clientX, t.clientY);
        const changed =
          !nextTarget ||
          nextTarget.player !== prevTarget.player ||
          nextTarget.lane !== prevTarget.lane;
        if (changed) {
          if (!isTargetHeldByOtherTouch(prevTarget, t.identifier)) {
            triggerLaneUp(prevTarget.lane, prevTarget.player);
          }
          if (nextTarget) {
            activeTouchesRef.current.set(t.identifier, {
              player: nextTarget.player,
              lane: nextTarget.lane,
              startX: t.clientX,
              startY: t.clientY,
              lastScratchY: t.clientY,
              lockedScratch: isScratchTarget(nextTarget),
            });
            triggerLaneDown(nextTarget.lane, nextTarget.player);
          } else {
            activeTouchesRef.current.delete(t.identifier);
          }
        }
      }
      updateTouchDebug();
    };

    const handleTouchFinish = (e: TouchEvent, isCancel: boolean) => {
      if (isCancel && touchDebugEnabled) {
        touchDebugStatsRef.current.cancels += e.changedTouches.length;
      }
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        const prevTarget = activeTouchesRef.current.get(t.identifier);
        if (prevTarget) {
          activeTouchesRef.current.delete(t.identifier);
          if (!isTargetHeldByOtherTouch(prevTarget, t.identifier)) {
            triggerLaneUp(prevTarget.lane, prevTarget.player);
          }
        }
      }
      updateTouchDebug();
    };

    const onTouchEnd = (e: TouchEvent) => handleTouchFinish(e, false);
    const onTouchCancel = (e: TouchEvent) => handleTouchFinish(e, true);

    const onMouseDown = (e: MouseEvent) => {
      if (!arcadeReadyRef.current || pausedRef.current || finishedRef.current) return;
      if (isInteractiveTarget(e.target)) return;
      const target = hitTestTarget(e.clientX, e.clientY);
      if (target) {
        if (!sharedAudioEngine.isContextRunning()) {
          sharedAudioEngine.ensureContext();
        }
        activeMouseLaneRef.current = target;
        triggerLaneDown(target.lane, target.player);
      }
    };

    const onMouseUp = () => {
      if (activeMouseLaneRef.current !== null) {
        triggerLaneUp(activeMouseLaneRef.current.lane, activeMouseLaneRef.current.player);
        activeMouseLaneRef.current = null;
      }
    };

    const blockGesture = (e: Event) => {
      if (!arcadeReadyRef.current || pausedRef.current || finishedRef.current) return;
      if (isInteractiveTarget(e.target)) return;
      e.preventDefault();
    };

    root.addEventListener('touchstart', onTouchStart, { passive: false });
    root.addEventListener('touchmove', onTouchMove, { passive: false });
    root.addEventListener('touchend', onTouchEnd, { passive: false });
    root.addEventListener('touchcancel', onTouchCancel, { passive: false });
    root.addEventListener('mousedown', onMouseDown);
    root.addEventListener('selectstart', blockGesture);
    root.addEventListener('contextmenu', blockGesture);
    root.addEventListener('gesturestart', blockGesture, { passive: false });
    root.addEventListener('gesturechange', blockGesture, { passive: false });
    window.addEventListener('mouseup', onMouseUp);

    return () => {
      activeTouchesRef.current.clear();
      root.removeEventListener('touchstart', onTouchStart);
      root.removeEventListener('touchmove', onTouchMove);
      root.removeEventListener('touchend', onTouchEnd);
      root.removeEventListener('touchcancel', onTouchCancel);
      root.removeEventListener('mousedown', onMouseDown);
      root.removeEventListener('selectstart', blockGesture);
      root.removeEventListener('contextmenu', blockGesture);
      root.removeEventListener('gesturestart', blockGesture);
      root.removeEventListener('gesturechange', blockGesture);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [chart, touchDebugEnabled, triggerLaneDown, triggerLaneUp]);

  const handleSwitchLayout = (mode: LayoutMode) => {
    onUpdateSettings({ ...settings, layoutMode: mode });
  };

  const handleRestart = () => {
    clearResumeCountdown();
    sharedAudioEngine.unlockForMobile();
    setRunNonce((n) => n + 1);
  };
  const handleRestartRef = useRef(handleRestart);
  handleRestartRef.current = handleRestart;

  // YouTube 影片容器僅在廣告 / 需要手動點播 / ready / 暫停時可點，正片遊玩中強制 pointerEvents: 'none' 防誤觸暫停
  const ytInteractive =
    adActive ||
    ytNeedsClick ||
    ytStatus === 'ready' ||
    ytStatus === 'loading' ||
    ytStatus === 'error' ||
    paused;
  ytInteractiveRef.current = ytInteractive;
  arcadeReadyRef.current = arcadeReady;

  useEffect(() => {
    if (!shouldUseNativeYouTubePlayer() || !chart.youtubeVideoId) return;
    ytCtrlRef.current?.syncNativeFrame(ytContainerRef.current, ytInteractive);
  }, [chart.youtubeVideoId, videoRect, ytInteractive, compactHud, portraitMobile]);

  // 打開暫停選單時計算本局即時偏差診斷（至少 5 筆有效命中）
  const liveTimingDiag =
    paused && engineRef.current
      ? analyzeTimingDeltas(
          engineRef.current.buildResult().hitDeltas ?? [],
          pauseBaseOffsetMs,
          5
        )
      : null;

  // 分段式 BM98 Groove Gauge（共 50 格，前 40 格青色、80%+ 亮紅/綠霓虹）
  const gaugeSegments = 50;
  const filledSegments = Math.round((hud.gauge / 100) * gaugeSegments);

  return (
    <div
      ref={gameRootRef}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        background: '#03050c',
        overflow: 'hidden',
        touchAction: 'none',
        overscrollBehavior: 'none',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        WebkitTouchCallout: 'none',
      }}
    >
      {/* 不可見的 Safe Area 像素探針，供 ResizeObserver 穩定轉出四邊安全區 px */}
      <div
        ref={safeAreaProbeRef}
        aria-hidden="true"
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: 0,
          height: 0,
          visibility: 'hidden',
          pointerEvents: 'none',
          paddingTop: 'var(--sat, env(safe-area-inset-top, 0px))',
          paddingRight: 'var(--sar, env(safe-area-inset-right, 0px))',
          paddingBottom: 'var(--sab, env(safe-area-inset-bottom, 0px))',
          paddingLeft: 'var(--sal, env(safe-area-inset-left, 0px))',
        }}
      />

      {/* 底層：影片 / BGA 播放區（隱藏影片時保留在背景以維持不斷音；遇廣告時暫時浮現供點略過，播完自動還原！） */}
      <div
        style={
          settings.hideVideo
            ? isYouTube && adActive
              ? {
                  position: 'absolute',
                  left: '50%',
                  top: '50%',
                  transform: 'translate(-50%, -50%)',
                  width: 'min(560px, 88vw)',
                  height: 'min(315px, 50vh)',
                  borderRadius: 14,
                  overflow: 'hidden',
                  border: '2px solid rgba(250, 204, 21, 0.85)',
                  boxShadow: '0 12px 48px rgba(0, 0, 0, 0.78)',
                  background: '#000',
                  zIndex: 24,
                  pointerEvents: ytInteractive ? 'auto' : 'none',
                }
              : {
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  width: 240,
                  height: 135,
                  opacity: 0,
                  pointerEvents: 'none',
                  overflow: 'hidden',
                  zIndex: 0,
                }
            : {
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
                contain: 'layout paint',
                pointerEvents: isYouTube && !ytInteractive ? 'none' : 'auto',
              }
        }
      >
        {chart.youtubeVideoId ? (
          <div
            style={{
              position: 'relative',
              width: '100%',
              height: '100%',
              background: '#000',
              pointerEvents: ytInteractive ? 'auto' : 'none',
            }}
          >
            {/* 僅在廣告 / 待點播 / 暫停時開放點擊；正片遊玩中強制 pointerEvents: 'none' 防誤觸暫停！ */}
            <div
              ref={ytContainerRef}
              style={{
                width: '100%',
                height: '100%',
                pointerEvents: ytInteractive ? 'auto' : 'none',
              }}
            />
            {/* 廣告播放時自動撤除暗幕（100% 清晰好按略過），正片自動還原亮度 */}
            {settings.videoBrightness < 0.99 && !adActive && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: `rgba(0, 0, 0, ${Math.max(0, 1 - settings.videoBrightness)})`,
                  pointerEvents: 'none',
                }}
              />
            )}
            {adActive && (
              <div
                style={{
                  position: 'absolute',
                  top: 12,
                  left: 14,
                  padding: '5px 11px',
                  borderRadius: 8,
                  background: 'rgba(234, 179, 8, 0.9)',
                  color: '#0f172a',
                  fontSize: 12,
                  fontWeight: 700,
                  pointerEvents: 'none',
                }}
              >
                YouTube 廣告中（可直接點右下角「略過」，音符已自動等待）
              </div>
            )}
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
          </div>
        ) : chart.videoUrl ? (
          <div style={{ position: 'relative', width: '100%', height: '100%', background: '#000' }}>
            <video
              ref={videoRef}
              src={chart.videoUrl}
              playsInline
              {...{ 'webkit-playsinline': 'true' }}
              muted={Boolean(chart.audioUrl)}
              preload="auto"
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'contain',
                background: '#000',
                transform: 'translateZ(0)',
                display: 'block',
              }}
            />
            {/* 以純黑半透明疊層取代 CSS filter: brightness()，避免每幀對整個影片做像素著色器重繪掉幀 */}
            {settings.videoBrightness < 0.99 && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: `rgba(0, 0, 0, ${Math.max(0, 1 - settings.videoBrightness)})`,
                  pointerEvents: 'none',
                }}
              />
            )}
          </div>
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

        {/* 影片角落精緻曲目浮水印（移除 backdrop-filter 避免每幀對播放中的影片做模糊讀回合成） */}
        <div
          style={{
            position: 'absolute',
            top: 12,
            right: 14,
            padding: '5px 11px',
            borderRadius: 8,
            background: 'rgba(2, 6, 23, 0.78)',
            border: '1px solid rgba(148,163,184,0.24)',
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

      {/* 中層：全畫面高幀率軌道與特效 Canvas（pointerEvents: none 讓中間 YouTube 影片可點略過廣告） */}
      <canvas
        ref={trackCanvasRef}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
          willChange: 'transform',
          transform: 'translateZ(0)',
          zIndex: 5,
        }}
      />

      {/* 專屬軌道多點觸控熱區層：對齊 hitTestLaneTarget（延伸至螢幕底部），避免擋住 YouTube 廣告按鈕 */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
          zIndex: 6,
        }}
      >
        {touchGroups.map((g, idx) => (
          <div
            key={idx}
            style={{
              position: 'absolute',
              left: g.x,
              top: g.top,
              width: g.w,
              height: g.height,
              pointerEvents: 'auto',
              touchAction: 'none',
            }}
          />
        ))}
      </div>

      {/* 若 iOS / 瀏覽器嚴格阻擋自動播放，僅顯示不擋影片與略過按鈕的精簡浮動膠囊（零毛玻璃、支援鍵盤任意鍵直接啟動） */}
      {audioNeedsTap && !paused && !closedResult && !loadingMsg && (
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: '42%',
            display: 'flex',
            justifyContent: 'center',
            zIndex: 26,
            pointerEvents: 'none',
          }}
        >
          <button
            className="neon-btn neon-btn-primary"
            style={{
              padding: '10px 20px',
              fontSize: 14,
              pointerEvents: 'auto',
              boxShadow: '0 8px 28px rgba(244, 63, 94, 0.45)',
            }}
            onClick={(e) => {
              e.currentTarget.blur();
              sharedAudioEngine.unlockForMobile();
              setAudioNeedsTap(false);
            }}
          >
            <Play size={16} fill="#fff" /> 點一下開始播放音樂
          </button>
        </div>
      )}

      {isYouTube && ytNeedsClick && !adActive && !paused && (
        <div
          style={{
            position: 'absolute',
            top: compactHud
              ? 'calc(50px + env(safe-area-inset-top))'
              : 'calc(66px + env(safe-area-inset-top))',
            left: '50%',
            transform: 'translateX(-50%)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 6,
            zIndex: 25,
            pointerEvents: 'none',
          }}
        >
          <button
            className="neon-btn neon-btn-primary"
            style={{
              padding: '10px 20px',
              fontSize: 14,
              pointerEvents: 'auto',
              boxShadow: '0 8px 28px rgba(244, 63, 94, 0.45)',
            }}
            onClick={(e) => {
              e.currentTarget.blur();
              sharedAudioEngine.unlockForMobile();
              ytCtrlRef.current?.unlockAndPlay(settingsRef.current.masterVolume);
              setYtNeedsClick(false);
            }}
          >
            <Play size={16} fill="#fff" /> 點擊或按任意打歌鍵啟動影片
          </button>
          <span
            style={{
              fontSize: 11,
              color: '#e2e8f0',
              background: 'rgba(2, 6, 23, 0.82)',
              padding: '2px 10px',
              borderRadius: 99,
            }}
          >
            若畫面已有廣告可直接點右下角略過
          </span>
        </div>
      )}

      {/* iOS YouTube 靜音偵測解音膠囊：正片播放中但仍被靜音時顯示一鍵解除靜音 */}
      {isYouTube && ytMutedWarning && !ytNeedsClick && !adActive && !paused && !closedResult && !loadingMsg && (
        <div
          style={{
            position: 'absolute',
            top: compactHud
              ? 'calc(48px + env(safe-area-inset-top))'
              : 'calc(60px + env(safe-area-inset-top))',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 26,
            pointerEvents: 'none',
          }}
        >
          <button
            type="button"
            className="neon-btn neon-btn-primary"
            style={{
              pointerEvents: 'auto',
              padding: '7px 15px',
              minHeight: 36,
              fontSize: 12.5,
              borderRadius: 99,
              boxShadow: '0 6px 24px rgba(244, 63, 94, 0.5)',
              whiteSpace: 'nowrap',
            }}
            onClick={(e) => {
              e.currentTarget.blur();
              sharedAudioEngine.unlockForMobile();
              ytCtrlRef.current?.unlockAndPlay(settingsRef.current.masterVolume);
              setYtMutedWarning(false);
            }}
          >
            <Volume2 size={15} /> 🔊 點此開啟影片聲音
          </button>
        </div>
      )}

      {/* 開場留白／太空對話倒數提示（例如 Flower Dance 前 26 秒） */}
      {introCountdownSec !== null && !paused && !closedResult && !loadingMsg && (
        <div
          style={{
            position: 'absolute',
            top: compactHud
              ? 'calc(48px + env(safe-area-inset-top))'
              : 'calc(62px + env(safe-area-inset-top))',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 17,
            padding: '6px 16px',
            borderRadius: 99,
            background:
              introCountdownSec <= 3
                ? 'rgba(14, 165, 233, 0.9)'
                : 'rgba(15, 23, 42, 0.82)',
            border: `1px solid ${introCountdownSec <= 3 ? '#7dd3fc' : 'rgba(244,114,182,0.55)'}`,
            boxShadow: '0 6px 24px rgba(0,0,0,0.45)',
            pointerEvents: 'none',
            textAlign: 'center',
          }}
        >
          <span
            className="font-display"
            style={{
              fontSize: compactHud ? 11 : 13,
              fontWeight: 700,
              color: introCountdownSec <= 3 ? '#ffffff' : '#f9a8d4',
            }}
          >
            {introCountdownSec <= 3
              ? `READY... ${introCountdownSec}`
              : `INTRO • 鋼琴進場倒數 ${introCountdownSec}s`}
          </span>
        </div>
      )}

      {/* DANGER 危險紅光脈動警報（剩餘容許失誤不足或 EX-HARD 血量低於 30%） */}
      {hud.isDanger && !closedResult && !loadingMsg && (
        <>
          <div className="danger-vignette" />
          <div
            style={{
              position: 'absolute',
              top: compactHud
                ? 'calc(46px + env(safe-area-inset-top))'
                : 'calc(58px + env(safe-area-inset-top))',
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 18,
              padding: '3px 12px',
              borderRadius: 99,
              background: 'rgba(225, 29, 72, 0.88)',
              border: '1px solid #fda4af',
              boxShadow: '0 0 16px rgba(244, 63, 94, 0.8)',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              pointerEvents: 'none',
            }}
            className="animate-pulse-glow"
          >
            <AlertTriangle size={13} color="#fef08a" />
            <span className="font-display" style={{ fontSize: 11, fontWeight: 900, color: '#fff' }}>
              {settings.gaugeMode === 'survival'
                ? `DANGER // 僅剩 ${hud.remainingMisses} 次容錯`
                : `DANGER // EX-HARD ${Math.round(hud.gauge)}%`}
            </span>
          </div>
        </>
      )}

      {/* #3 幽靈戰書嗆聲氣泡 */}
      {ghostTauntBubble && !paused && !closedResult && !loadingMsg && (
        <div
          style={{
            position: 'absolute',
            top: compactHud
              ? 'calc(48px + env(safe-area-inset-top))'
              : 'calc(64px + env(safe-area-inset-top))',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 22,
            maxWidth: 'min(520px, 90vw)',
            padding: '7px 16px',
            borderRadius: 99,
            background: 'linear-gradient(90deg, rgba(124,58,237,0.92), rgba(244,63,94,0.88))',
            border: '1.5px solid #f9a8d4',
            boxShadow: '0 8px 28px rgba(244,63,94,0.45)',
            color: '#fff',
            fontSize: compactHud ? 11.5 : 13,
            fontWeight: 700,
            pointerEvents: 'none',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          <Ghost size={15} color="#fef08a" style={{ flexShrink: 0 }} />
          <span>{ghostTauntBubble}</span>
        </div>
      )}

      {/* 平板 180° 對坐模式專用側邊迷你暫停鈕（避免頂/底 HUD 遮住上下兩側軌道） */}
      {isTabletop180 && (
        <button
          className="neon-btn neon-btn-ghost"
          style={{
            position: 'absolute',
            right: 'max(10px, env(safe-area-inset-right))',
            top: '50%',
            transform: 'translateY(-50%)',
            zIndex: 24,
            minHeight: 38,
            padding: '6px 12px',
            fontSize: 12,
            background: 'rgba(2, 6, 23, 0.85)',
          }}
          onClick={(e) => {
            e.currentTarget.blur();
            togglePause();
          }}
        >
          <Pause size={14} /> 暫停
        </button>
      )}

      {/* 頂部精簡 HUD 資訊列（平板 180° 模式隱藏以免擋住 P2 倒立軌道） */}
      {!isTabletop180 && (
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: compactHud
            ? 'calc(44px + env(safe-area-inset-top))'
            : 'calc(52px + env(safe-area-inset-top))',
          boxSizing: 'border-box',
          paddingTop: 'env(safe-area-inset-top)',
          paddingBottom: 0,
          paddingLeft: 'max(12px, env(safe-area-inset-left))',
          paddingRight: 'max(12px, env(safe-area-inset-right))',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: 'linear-gradient(180deg, rgba(2,6,23,0.92), rgba(2,6,23,0.35))',
          borderBottom: '1px solid rgba(56,189,248,0.16)',
          zIndex: 15,
          pointerEvents: 'none',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: compactHud ? 8 : 14, minWidth: 0 }}>
          <button
            className="neon-btn neon-btn-ghost"
            style={{
              minHeight: 38,
              padding: compactHud ? '6px 10px' : '6px 12px',
              fontSize: compactHud ? 11.5 : 12.5,
              flexShrink: 0,
              pointerEvents: 'auto',
            }}
            onClick={(e) => {
              e.currentTarget.blur();
              togglePause();
            }}
          >
            <Pause size={14} /> {compactHud || portraitMobile ? '暫停' : '暫停 (ESC)'}
          </button>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, minWidth: 0 }}>
            <span
              className="font-display"
              style={{
                fontSize: compactHud ? 13 : 15,
                fontWeight: 700,
                color: '#f8fafc',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {chart.title}
            </span>
            {!portraitMobile && (
              <span className="badge" style={{ background: 'rgba(244,63,94,0.2)', color: '#fda4af', flexShrink: 0 }}>
                {chart.difficulty} ★{chart.level}
              </span>
            )}
            {!portraitMobile &&
              formatActiveModBadges({
                laneMod: settings.laneMod ?? 'off',
                suddenPlusRatio: clampSuddenPlusRatio(settings.suddenPlusRatio),
                autoScratch: !isVersusMode && Boolean(settings.autoScratch) && chart.keyMode === '5k+s',
              }).map((tag) => (
                <span
                  key={tag}
                  className="badge font-display"
                  style={{
                    background: tag.startsWith('SUD+')
                      ? 'rgba(74, 222, 128, 0.18)'
                      : tag === 'AUTO-S'
                      ? 'rgba(250, 204, 21, 0.2)'
                      : 'rgba(168, 85, 247, 0.24)',
                    color: tag.startsWith('SUD+')
                      ? '#4ade80'
                      : tag === 'AUTO-S'
                      ? '#fde047'
                      : '#e9d5ff',
                    border: `1px solid ${
                      tag.startsWith('SUD+')
                        ? 'rgba(74, 222, 128, 0.48)'
                        : tag === 'AUTO-S'
                        ? 'rgba(250, 204, 21, 0.5)'
                        : 'rgba(192, 132, 252, 0.48)'
                    }`,
                    flexShrink: 0,
                  }}
                >
                  {tag}
                </span>
              ))}
          </div>
        </div>

        {/* 即時「全螢幕」、「隱藏影片」與雙佈局快速切換按鈕 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: compactHud ? 6 : 10, flexShrink: 0 }}>
          {supportsFullscreen && (
            <button
              type="button"
              className={`neon-btn ${isFullscreen ? 'neon-btn-primary' : 'neon-btn-ghost'}`}
              style={{
                minHeight: 34,
                minWidth: 34,
                padding: '4px 7px',
                fontSize: 11,
                justifyContent: 'center',
                pointerEvents: 'auto',
              }}
              onClick={(e) => {
                e.currentTarget.blur();
                toggleFullscreen();
              }}
              title={isFullscreen ? '離開全螢幕' : '一鍵全螢幕（並嘗試鎖定橫向）'}
              aria-label={isFullscreen ? '離開全螢幕' : '一鍵全螢幕'}
            >
              {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>
          )}

          <button
            className={`neon-btn ${settings.hideVideo ? 'neon-btn-primary' : 'neon-btn-ghost'}`}
            style={{
              minHeight: 34,
              padding: compactHud || portraitMobile ? '4px 8px' : '5px 10px',
              fontSize: compactHud || portraitMobile ? 11 : 12,
              gap: 5,
              pointerEvents: 'auto',
            }}
            onClick={(e) => {
              e.currentTarget.blur();
              onUpdateSettings({ ...settings, hideVideo: !settings.hideVideo });
            }}
            title={settings.hideVideo ? '恢復顯示影片畫面' : '隱藏影片進入專注打歌模式（音樂不斷）'}
          >
            {settings.hideVideo ? <Eye size={13} /> : <EyeOff size={13} />}
            {portraitMobile
              ? settings.hideVideo
                ? '顯示影'
                : '藏影'
              : settings.hideVideo
              ? '顯示影片'
              : '隱藏影片'}
          </button>

          {!portraitMobile && !settings.hideVideo && (
            <div className="pill-toggle" style={{ pointerEvents: 'auto' }}>
              <button
                style={compactHud ? { padding: '4px 8px', fontSize: 11 } : undefined}
                className={settings.layoutMode === 'classic-left' ? 'active' : ''}
                onClick={(e) => {
                  e.currentTarget.blur();
                  handleSwitchLayout('classic-left');
                }}
                title="經典 BM98 左側軌道佈局"
              >
                <PanelLeft size={12} /> 單側
              </button>
              <button
                style={compactHud ? { padding: '4px 8px', fontSize: 11 } : undefined}
                className={settings.layoutMode === 'split-center' ? 'active-pink' : ''}
                onClick={(e) => {
                  e.currentTarget.blur();
                  handleSwitchLayout('split-center');
                }}
                title="左右軌道夾中間影片"
              >
                <Columns2 size={12} /> 夾影片
              </button>
            </div>
          )}

          <div style={{ textAlign: 'right', display: 'flex', alignItems: 'center', gap: 8 }}>
            {isOnlineTwoPlayer && (
              <button
                type="button"
                className={`neon-btn ${settings.showOnlineOpponentView ? 'neon-btn-primary' : 'neon-btn-ghost'}`}
                style={{
                  padding: compactHud ? '4px 7px' : '5px 10px',
                  fontSize: compactHud ? 10.5 : 11.5,
                  whiteSpace: 'nowrap',
                  pointerEvents: 'auto',
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdateSettings({
                    ...settings,
                    showOnlineOpponentView: !settings.showOnlineOpponentView,
                  });
                }}
                title="切換是否顯示對手即時對戰畫面（僅 2 人對戰提供）"
                aria-label={settings.showOnlineOpponentView ? '隱藏對手畫面' : '顯示對手畫面'}
              >
                {settings.showOnlineOpponentView ? <Eye size={12} /> : <EyeOff size={12} />}
                {compactHud ? null : settings.showOnlineOpponentView ? ' 隱藏對手' : ' 顯示對手'}
              </button>
            )}
            <div
              ref={scoreTextRef}
              className="font-display"
              style={{ fontSize: compactHud ? 15 : 20, fontWeight: 900, color: '#22d3ee' }}
            >
              {hud.score.toString().padStart(7, '0')}
            </div>
          </div>
        </div>
      </div>
      )}

      {/* #8 時間扭曲雙刃劍：手機直向固定於上方狀態列正下方左側安全區（不壓影片下緣讀譜區、不壓下方按鍵） */}
      {settings.chronoWarpEnabled &&
        !isOnline &&
        arcadeReady &&
        !isTabletop180 &&
        !paused &&
        !closedResult &&
        !loadingMsg && (() => {
          const placeTopRight =
            !portraitMobile && (settings.hideVideo || settings.layoutMode === 'classic-left');
          const topBelowHud = compactHud
            ? 'calc(48px + env(safe-area-inset-top))'
            : 'calc(56px + env(safe-area-inset-top))';
          const wrapperStyle: React.CSSProperties = portraitMobile
            ? {
                position: 'absolute',
                top: topBelowHud,
                left: 'max(10px, env(safe-area-inset-left))',
                zIndex: 20,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }
            : placeTopRight
            ? {
                position: 'absolute',
                top: topBelowHud,
                right: 'max(14px, env(safe-area-inset-right))',
                zIndex: 20,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }
            : {
                position: 'absolute',
                top: topBelowHud,
                left: '50%',
                transform: 'translateX(-50%)',
                zIndex: 20,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              };

          return (
            <div style={wrapperStyle}>
              <button
                type="button"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  e.currentTarget.blur();
                  toggleChronoWarp('bullet');
                }}
                style={{
                  padding: compactHud || portraitMobile ? '4px 8px' : '5px 10px',
                  borderRadius: 9,
                  border: `1.5px solid ${
                    hud.chronoState === 'bullet'
                      ? '#38bdf8'
                      : hud.chronoCanActivate
                      ? 'rgba(56,189,248,0.52)'
                      : 'rgba(100,116,139,0.35)'
                  }`,
                  background:
                    hud.chronoState === 'bullet'
                      ? 'rgba(14, 165, 233, 0.42)'
                      : 'rgba(2, 6, 23, 0.78)',
                  color:
                    hud.chronoCanActivate || hud.chronoState === 'bullet' ? '#e0f2fe' : '#64748b',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  gap: 2,
                  minWidth: compactHud || portraitMobile ? 76 : 94,
                  touchAction: 'manipulation',
                }}
                title="子彈時間 0.75x 拆彈（熱鍵 Q，得分 0.7x）"
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                    fontSize: compactHud || portraitMobile ? 10 : 11,
                    fontWeight: 800,
                    whiteSpace: 'nowrap',
                  }}
                >
                  <Snowflake size={11} color="#38bdf8" />
                  <span className="font-display">
                    {portraitMobile ? '0.75x' : '0.75x [Q]'}
                  </span>
                </div>
                <div
                  style={{
                    width: '100%',
                    height: 3,
                    borderRadius: 99,
                    background: 'rgba(30,41,59,0.9)',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    ref={chronoBulletBarRef}
                    style={{
                      width: `${Math.round(hud.chronoEnergy)}%`,
                      height: '100%',
                      background: '#38bdf8',
                    }}
                  />
                </div>
              </button>

              <button
                type="button"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  e.currentTarget.blur();
                  toggleChronoWarp('overclock');
                }}
                style={{
                  padding: compactHud || portraitMobile ? '4px 8px' : '5px 10px',
                  borderRadius: 9,
                  border: `1.5px solid ${
                    hud.chronoState === 'overclock'
                      ? '#facc15'
                      : hud.chronoCanActivate
                      ? 'rgba(250,204,21,0.52)'
                      : 'rgba(100,116,139,0.35)'
                  }`,
                  background:
                    hud.chronoState === 'overclock'
                      ? 'rgba(234, 179, 8, 0.38)'
                      : 'rgba(2, 6, 23, 0.78)',
                  color:
                    hud.chronoCanActivate || hud.chronoState === 'overclock'
                      ? '#fef08a'
                      : '#64748b',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-end',
                  gap: 2,
                  minWidth: compactHud || portraitMobile ? 76 : 94,
                  touchAction: 'manipulation',
                }}
                title="超頻暴走 1.25x（熱鍵 E，得分 1.5x 突破百萬分）"
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                    fontSize: compactHud || portraitMobile ? 10 : 11,
                    fontWeight: 800,
                    whiteSpace: 'nowrap',
                  }}
                >
                  <Flame size={11} color="#facc15" />
                  <span className="font-display">
                    {portraitMobile ? '1.25x' : '1.25x [E]'}
                  </span>
                </div>
                <div
                  style={{
                    width: '100%',
                    height: 3,
                    borderRadius: 99,
                    background: 'rgba(30,41,59,0.9)',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    ref={chronoOverclockBarRef}
                    style={{
                      width: `${Math.round(hud.chronoEnergy)}%`,
                      height: '100%',
                      background: 'linear-gradient(90deg, #f97316, #facc15)',
                    }}
                  />
                </div>
              </button>
            </div>
          );
        })()}

      {/* 觸控層上方：全螢幕 FEVER 邊緣脈衝光暈層（純 GPU opacity，零點擊攔截、零 React 重渲染） */}
      {settings.feverEnabled !== false && (
        <div
          ref={feverEdgeOverlayRef}
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            zIndex: 11,
            opacity: 0,
            willChange: 'opacity',
            transform: 'translateZ(0)',
            contain: 'strict',
          }}
        />
      )}

      {/* 2027 段位道場標籤 & 連線接力賽換棒提示（零點擊攔截） */}
      {(danLabel || relayBanner) && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(56px + env(safe-area-inset-top))',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 18,
            pointerEvents: 'none',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 4,
          }}
        >
          {danLabel && (
            <div
              className="font-display"
              style={{
                padding: '3px 12px',
                borderRadius: 999,
                background: 'rgba(2,6,23,0.78)',
                border: '1px solid rgba(250,204,21,0.65)',
                color: '#fef08a',
                fontSize: 11,
                fontWeight: 800,
              }}
            >
              {danLabel}
            </div>
          )}
          {relayBanner && (
            <div
              style={{
                padding: '4px 14px',
                borderRadius: 999,
                background: relayBanner.includes('在你手中') ? 'rgba(14,165,233,0.88)' : 'rgba(15,23,42,0.84)',
                border: '1px solid rgba(56,189,248,0.65)',
                color: '#f8fafc',
                fontSize: 12,
                fontWeight: 800,
              }}
            >
              {relayBanner}
            </div>
          )}
        </div>
      )}

      {/* 2027 觀眾與玩家應援彈幕（純顯示、零點擊攔截） */}
      {floatingEmotes.length > 0 && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            zIndex: 19,
            overflow: 'hidden',
          }}
        >
          {floatingEmotes.map((em, i) => (
            <div
              key={em.id}
              style={{
                position: 'absolute',
                right: 18,
                bottom: 100 + (i % 5) * 34,
                padding: '4px 12px',
                borderRadius: 999,
                background: 'rgba(2,6,23,0.75)',
                border: `1px solid ${em.color}`,
                color: '#f8fafc',
                fontSize: 13,
                fontWeight: 800,
                whiteSpace: 'nowrap',
              }}
            >
              <span style={{ color: em.color }}>{em.name}</span>：{em.text}
            </div>
          ))}
        </div>
      )}

      {/* 2027 連線應援快捷按鈕（僅在連線房間中顯示，小巧不擋鍵區） */}
      {onlineSession && (
        <div
          style={{
            position: 'absolute',
            right: 'max(10px, env(safe-area-inset-right))',
            top: 'calc(58px + env(safe-area-inset-top))',
            zIndex: 25,
            display: 'flex',
            gap: 4,
          }}
        >
          {ONLINE_EMOTE_PRESETS.slice(0, 4).map((em) => (
            <button
              key={em}
              type="button"
              onClick={() => onlineSession.sendEmote(em)}
              style={{
                width: 28,
                height: 28,
                borderRadius: 999,
                border: '1px solid rgba(56,189,248,0.45)',
                background: 'rgba(2,6,23,0.75)',
                color: '#fff',
                fontSize: 13,
                cursor: 'pointer',
              }}
            >
              {em}
            </button>
          ))}
        </div>
      )}

      {/* 2027 Skill Burst（MV 覺醒爆發）啟動鈕（僅在 MAX FEVER x5 單人就緒或啟動中顯示） */}
      {!onlineSession && (burstReadyUi || burstActiveUi) && (
        <button
          type="button"
          onClick={() => {
            if (engineRef.current?.fever.tryActivateBurst(performance.now())) {
              sharedAudioEngine.playFeverBurstActivate();
              setBurstReadyUi(false);
              setBurstActiveUi(true);
            }
          }}
          style={{
            position: 'absolute',
            left: 'max(12px, env(safe-area-inset-left))',
            bottom: 'calc(84px + env(safe-area-inset-bottom))',
            zIndex: 26,
            padding: '7px 14px',
            borderRadius: 999,
            border: '2px solid #facc15',
            background: burstActiveUi
              ? 'linear-gradient(90deg, #22d3ee, #e879f9, #facc15)'
              : 'rgba(250,204,21,0.25)',
            color: burstActiveUi ? '#020617' : '#fef08a',
            fontWeight: 900,
            fontSize: 12,
            letterSpacing: 1,
            cursor: 'pointer',
          }}
        >
          {burstActiveUi ? 'MV 覺醒中！' : 'BURST [B]'}
        </button>
      )}

      {/* 底部經典 BM98 Groove Gauge 街機儀表板（平板 180° 模式隱藏） */}
      {!isTabletop180 && (
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: compactHud
            ? 'calc(48px + env(safe-area-inset-bottom))'
            : 'calc(74px + env(safe-area-inset-bottom))',
          boxSizing: 'border-box',
          paddingTop: compactHud ? 4 : 8,
          paddingBottom: 'env(safe-area-inset-bottom)',
          paddingLeft: 'max(14px, env(safe-area-inset-left))',
          paddingRight: 'max(14px, env(safe-area-inset-right))',
          background: 'linear-gradient(0deg, rgba(2,6,23,0.96), rgba(6,10,24,0.82))',
          borderTop: '1px solid rgba(56,189,248,0.22)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: compactHud ? 12 : 24,
          zIndex: 15,
          pointerEvents: 'none',
        }}
      >
        {/* 左側：Groove Gauge / SURVIVAL 剩餘生命格 / EX-HARD 紅血條 */}
        <div style={{ flex: 1.4, maxWidth: 560 }}>
          {settings.gaugeMode === 'survival' ? (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: compactHud ? 9 : 11, marginBottom: compactHud ? 2 : 4 }}>
                <span className="font-display" style={{ color: hud.isDanger ? '#fb7185' : '#fdba74', fontWeight: 700 }}>
                  SURVIVAL // 剩餘容許 MISS
                </span>
                <span
                  className="font-display"
                  style={{
                    color: hud.isDanger ? '#f43f5e' : '#facc15',
                    fontWeight: 900,
                  }}
                >
                  {hud.remainingMisses} / {hud.missLimit}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 3, height: compactHud ? 12 : 18 }}>
                {Array.from({ length: hud.missLimit }).map((_, i) => {
                  const active = i < hud.remainingMisses;
                  const dangerBar = hud.isDanger;
                  return (
                    <div
                      key={i}
                      style={{
                        flex: 1,
                        borderRadius: 3,
                        background: active
                          ? dangerBar
                            ? '#f43f5e'
                            : 'linear-gradient(180deg, #fde047, #f97316)'
                          : 'rgba(30, 41, 59, 0.8)',
                        boxShadow: active
                          ? dangerBar
                            ? '0 0 10px rgba(244,63,94,0.9)'
                            : '0 0 8px rgba(249,115,22,0.75)'
                          : 'none',
                      }}
                    />
                  );
                })}
              </div>
            </>
          ) : settings.gaugeMode === 'ex-hard' ? (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: compactHud ? 9 : 11, marginBottom: compactHud ? 2 : 4 }}>
                <span className="font-display" style={{ color: '#fda4af', fontWeight: 700 }}>
                  EX-HARD GAUGE (歸零強制關門)
                </span>
                <span
                  ref={exGaugePctRef}
                  className="font-display"
                  style={{
                    color: hud.isDanger ? '#f43f5e' : '#fde047',
                    fontWeight: 900,
                  }}
                >
                  {Math.round(hud.gauge)}%
                </span>
              </div>
              {/* 單層 CSS 分格血條（取代 50 顆帶 box-shadow 的獨立 DOM，渲染開銷直降 95%） */}
              <div
                style={{
                  position: 'relative',
                  height: compactHud ? 12 : 18,
                  borderRadius: 4,
                  overflow: 'hidden',
                  background: 'rgba(69, 10, 10, 0.58)',
                }}
              >
                <div
                  ref={exGaugeBarRef}
                  style={{
                    width: `${Math.max(0, Math.min(100, (filledSegments / gaugeSegments) * 100))}%`,
                    height: '100%',
                    background:
                      filledSegments <= 15
                        ? '#ef4444'
                        : 'linear-gradient(90deg, #ef4444 0%, #f43f5e 40%, #fde047 100%)',
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    pointerEvents: 'none',
                    backgroundImage:
                      'repeating-linear-gradient(90deg, transparent 0%, transparent calc(2% - 1.5px), #050814 calc(2% - 1.5px), #050814 2%)',
                  }}
                />
              </div>
            </>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: compactHud ? 9 : 11, marginBottom: compactHud ? 2 : 4 }}>
                <span className="font-display" style={{ color: '#94a3b8' }}>
                  GROOVE GAUGE {!compactHud && settings.gaugeMode === 'bm98-normal' ? '(80% CLEAR)' : ''}
                </span>
                <span
                  ref={gaugePctRef}
                  className="font-display"
                  style={{
                    color: hud.gauge >= 80 ? '#34d399' : '#38bdf8',
                    fontWeight: 700,
                  }}
                >
                  {Math.round(hud.gauge)}%
                </span>
              </div>
              {/* 單層 CSS 50 格經典 BM98 Groove Gauge（0~80% 青色、80~100% 亮粉紅，零 50 顆 box-shadow 瓶頸） */}
              <div
                style={{
                  position: 'relative',
                  height: compactHud ? 12 : 18,
                  borderRadius: 4,
                  overflow: 'hidden',
                  background:
                    'linear-gradient(90deg, rgba(30, 41, 59, 0.85) 0%, rgba(30, 41, 59, 0.85) 80%, rgba(244, 63, 94, 0.2) 80%, rgba(244, 63, 94, 0.2) 100%)',
                }}
              >
                <div
                  ref={gaugeBarRef}
                  style={{
                    width: `${Math.max(0, Math.min(100, (filledSegments / gaugeSegments) * 100))}%`,
                    height: '100%',
                    background:
                      'linear-gradient(90deg, #22d3ee 0%, #22d3ee 80%, #f43f5e 80%, #f43f5e 100%)',
                    backgroundSize:
                      filledSegments > 0
                        ? `${(gaugeSegments / filledSegments) * 100}% 100%`
                        : '100% 100%',
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    pointerEvents: 'none',
                    backgroundImage:
                      'repeating-linear-gradient(90deg, transparent 0%, transparent calc(2% - 1.5px), #050814 calc(2% - 1.5px), #050814 2%)',
                  }}
                />
              </div>
            </>
          )}
        </div>

        {/* 中間：醒目 FEVER 進度條 + 曲目進度條（皆維持 pointerEvents: 'none'，零觸控死區） */}
        {settings.feverEnabled !== false && (
          <div
            style={{
              flex: portraitMobile ? 0.95 : 1.0,
              maxWidth: portraitMobile ? 160 : 250,
              minWidth: portraitMobile ? 86 : 130,
              position: 'relative',
              pointerEvents: 'none',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'baseline',
                fontSize: compactHud || portraitMobile ? 9 : 11,
                marginBottom: compactHud ? 2 : 4,
              }}
            >
              <span
                ref={feverLabelRef}
                className="font-display"
                style={{ color: '#94a3b8', fontWeight: 900, letterSpacing: '0.04em' }}
              >
                FEVER x1
              </span>
              <span
                ref={feverPctRef}
                className="font-display"
                style={{ color: '#67e8f9', fontWeight: 800 }}
              >
                0%
              </span>
            </div>
            <div
              style={{
                position: 'relative',
                height: compactHud || portraitMobile ? 10 : 14,
                borderRadius: 4,
                overflow: 'hidden',
                background: 'rgba(15, 23, 42, 0.88)',
                border: '1px solid rgba(148, 163, 184, 0.28)',
              }}
            >
              <div
                ref={feverBarRef}
                style={{
                  position: 'relative',
                  overflow: 'hidden',
                  width: '0%',
                  height: '100%',
                  background: 'linear-gradient(90deg, #38bdf8 0%, #22d3ee 100%)',
                }}
              >
                <div
                  ref={feverShimmerRef}
                  className="fever-bar-shimmer"
                  style={{ display: 'none' }}
                />
              </div>
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  pointerEvents: 'none',
                  backgroundImage:
                    'repeating-linear-gradient(90deg, transparent 0%, transparent calc(20% - 1.5px), rgba(2,6,23,0.9) calc(20% - 1.5px), rgba(2,6,23,0.9) 20%)',
                }}
              />
            </div>
          </div>
        )}

        {/* 中間：曲目進度條（含 #3 幽靈對手霓虹陣亡墓碑標記） */}
        {!portraitMobile && (
          <div style={{ flex: 1, maxWidth: 260, position: 'relative' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: compactHud ? 9 : 11, color: '#94a3b8', marginBottom: compactHud ? 3 : 5 }}>
              <span>PROGRESS</span>
              <span ref={progressTextRef} className="font-display">{Math.round(hud.progress * 100)}%</span>
            </div>
            <div style={{ position: 'relative', height: 6, borderRadius: 99, background: 'rgba(30,41,59,0.9)' }}>
              <div
                ref={progressBarRef}
                style={{
                  width: `${hud.progress * 100}%`,
                  height: '100%',
                  borderRadius: 99,
                  background: 'linear-gradient(90deg, #22d3ee, #f43f5e)',
                }}
              />
              {effectiveGhost &&
                !effectiveGhost.cleared &&
                typeof effectiveGhost.failProgress === 'number' && (
                  <div
                    style={{
                      position: 'absolute',
                      left: `${Math.max(2, Math.min(98, effectiveGhost.failProgress))}%`,
                      top: -18,
                      transform: 'translateX(-50%)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      pointerEvents: 'none',
                    }}
                  >
                    <span
                      style={{
                        fontSize: 9.5,
                        fontWeight: 800,
                        color: '#fda4af',
                        background: 'rgba(15, 23, 42, 0.92)',
                        border: '1px solid rgba(244, 63, 94, 0.75)',
                        borderRadius: 6,
                        padding: '1px 5px',
                        whiteSpace: 'nowrap',
                        boxShadow: '0 0 10px rgba(244,63,94,0.65)',
                      }}
                    >
                      ☠️ {effectiveGhost.playerName} {Math.round(effectiveGhost.failProgress)}%
                    </span>
                    <div
                      style={{
                        width: 2,
                        height: 8,
                        background: '#fb7185',
                        boxShadow: '0 0 6px #f43f5e',
                      }}
                    />
                  </div>
                )}
            </div>
          </div>
        )}

        {/* 右側：準確率與 Hi-Speed */}
        <div style={{ display: 'flex', gap: compactHud ? 12 : 20, alignItems: 'center', flexShrink: 0 }}>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 9, color: '#94a3b8' }}>ACC</div>
            <div ref={accTextRef} className="font-display" style={{ fontSize: compactHud ? 13 : 17, color: '#facc15' }}>
              {hud.accuracy.toFixed(1)}%
            </div>
          </div>
          {!portraitMobile && (
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 9, color: '#94a3b8' }}>FPS / SPD</div>
              <div ref={fpsWrapRef} className="font-display" style={{ fontSize: compactHud ? 12 : 15, color: hud.fps >= 55 ? '#34d399' : '#facc15' }}>
                <span ref={fpsValueRef}>{hud.fps}</span> <span style={{ color: '#94a3b8', fontSize: 11 }}>• {settings.hiSpeed.toFixed(1)}x</span>
              </div>
            </div>
          )}
        </div>
      </div>
      )}

      {/* #2 1998 投幣 CRT 機台覆蓋層（純 GPU 合成 + 命令式 ref 觸發 Glitch，彈錯 0 重繪不卡頓） */}
      <ArcadeCabinetOverlay
        ref={arcadeOverlayRef}
        enabled={settings.arcadeCabinetMode}
        coinInserted={coinInserted}
        onInsertCoin={handleInsertCoin}
        isDanger={hud.isDanger}
      />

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

      {/* 街機雙開鐵閘門強制關門演出（TRACK CLOSED） */}
      {closedResult && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 45,
            overflow: 'hidden',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div className="shutter-door-top" />
          <div className="shutter-door-bottom" />

          <div
            className="glass-panel shutter-card"
            style={{
              position: 'relative',
              zIndex: 2,
              width: 'min(480px, 94vw)',
              borderRadius: 20,
              padding: '24px 26px',
              border: '2px solid rgba(244, 63, 94, 0.85)',
              boxShadow: '0 0 50px rgba(244, 63, 94, 0.45)',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <div
                style={{
                  width: 54,
                  height: 54,
                  borderRadius: '50%',
                  background: 'rgba(244, 63, 94, 0.22)',
                  border: '2px solid #f43f5e',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 0 24px rgba(244,63,94,0.65)',
                }}
              >
                <ShieldAlert size={30} color="#fb7185" />
              </div>
            </div>

            <div>
              <div
                className="font-display"
                style={{
                  fontSize: 30,
                  fontWeight: 900,
                  color: '#fb7185',
                  textShadow: '0 0 20px rgba(244, 63, 94, 0.75)',
                }}
              >
                TRACK CLOSED
              </div>
              <div style={{ fontSize: 13, color: '#fecdd3', marginTop: 4, fontWeight: 700 }}>
                {closedResult.failReason === 'MISS_LIMIT'
                  ? `失誤已達上限 (${closedResult.missLimit} 次 BAD / POOR)，曲目已強制關閉！`
                  : 'EX-HARD 血量已歸零，曲目已強制關閉！'}
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: 8,
                padding: 10,
                borderRadius: 12,
                background: 'rgba(15, 23, 42, 0.75)',
                border: '1px solid rgba(244,63,94,0.28)',
              }}
            >
              <div>
                <div style={{ fontSize: 10, color: '#94a3b8' }}>達成進度</div>
                <div className="font-display" style={{ fontSize: 18, color: '#facc15', marginTop: 2 }}>
                  {Math.round(closedResult.failProgress ?? 0)}%
                </div>
              </div>
              <div>
                <div style={{ fontSize: 10, color: '#94a3b8' }}>MAX COMBO</div>
                <div className="font-display" style={{ fontSize: 18, color: '#38bdf8', marginTop: 2 }}>
                  {closedResult.maxCombo}
                </div>
              </div>
              <div>
                <div style={{ fontSize: 10, color: '#94a3b8' }}>失誤數</div>
                <div className="font-display" style={{ fontSize: 18, color: '#fb7185', marginTop: 2 }}>
                  {closedResult.counts.BAD + closedResult.counts.POOR}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button className="neon-btn neon-btn-primary" onClick={handleRestart}>
                <RotateCcw size={16} /> 立即重試本曲
              </button>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <button
                  className="neon-btn"
                  onClick={() => onComplete(closedResult)}
                >
                  <BarChart3 size={15} /> 查看失敗結算
                </button>
                <button
                  className="neon-btn neon-btn-ghost"
                  onClick={onExit}
                >
                  <XCircle size={15} /> 返回選歌大廳
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3-2-1 復原倒數覆蓋層（半透明中央倒數，歸零才恢復音樂與下落，讓雙手有充裕時間回位） */}
      {resumeCountdown !== null && !paused && !closedResult && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 34,
            background: 'rgba(2, 6, 23, 0.45)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            pointerEvents: 'none',
          }}
        >
          <div
            className="font-display"
            style={{
              fontSize: compactHud ? 68 : 96,
              fontWeight: 900,
              lineHeight: 1,
              color: '#38bdf8',
              textShadow: '0 0 32px rgba(34, 211, 238, 0.85), 0 0 60px rgba(244, 63, 94, 0.45)',
            }}
          >
            {resumeCountdown}
          </div>
          <div
            className="font-display"
            style={{
              fontSize: compactHud ? 13 : 16,
              letterSpacing: '0.2em',
              color: '#e2e8f0',
              textShadow: '0 2px 10px rgba(0,0,0,0.8)',
            }}
          >
            READY... 雙手就位
          </div>
        </div>
      )}

      {/* 觸控診斷小膠囊（僅 URL 帶 ?touchDebug=1 時顯示，零 React 重渲染、不擋點擊） */}
      {touchDebugEnabled && (
        <div
          ref={touchDebugElRef}
          aria-hidden="true"
          style={{
            position: 'fixed',
            top: 'calc(96px + env(safe-area-inset-top))',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 50,
            pointerEvents: 'none',
            padding: '3px 10px',
            borderRadius: 99,
            background: 'rgba(2, 6, 23, 0.84)',
            border: '1px solid rgba(34, 211, 238, 0.6)',
            color: '#67e8f9',
            fontFamily: 'ui-monospace, SFMono-Regular, monospace',
            fontSize: 10.5,
            whiteSpace: 'nowrap',
          }}
        >
          TOUCH S:0 H:0 M:0 C:0 A:0 | -
        </div>
      )}

      {paused && (
        <PauseOverlay
          chart={chart}
          settings={settings}
          isYouTube={isYouTube}
          isOnline={isOnline}
          isOnlineTwoPlayer={isOnlineTwoPlayer}
          chartOffsetMs={chartOffsetMs}
          trackHeightPx={layoutMetricsRef.current ? layoutMetricsRef.current.judgeY - layoutMetricsRef.current.trackTop : 540}
          liveTimingDiag={liveTimingDiag}
          onUpdateSettings={onUpdateSettings}
          onSwitchLayout={handleSwitchLayout}
          onScratchSideChange={(side) => {
            onUpdateSettings({ ...settings, scratchSide: side });
            if (engineRef.current && !isVersusMode) {
              crossOriginsRef.current = assignCrossBridgeOrigins(
                engineRef.current.notes,
                engineRef.current.chart.keyMode,
                side
              );
            }
          }}
          onChartOffsetChange={(nextOffset) => {
            setChartOffsetMs(nextOffset);
            onUpdateChartOffset?.(chart.id, nextOffset);
            if (engineRef.current) {
              const maxSongMs = Math.max(4000, ytDurationRef.current - nextOffset - 4500);
              engineRef.current.trimNotesAfter(maxSongMs);
            }
          }}
          onResume={togglePause}
          onRestart={handleRestart}
          onExit={onExit}
        />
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
