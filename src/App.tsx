import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Bomb, Play, ShieldAlert, X } from 'lucide-react';
import { sharedAudioEngine } from './audio/AudioEngine';
import { getJ219Charts } from './audio/J219Chart';
import { getLyriaCharts } from './audio/LyriaTracks';
import { getBuiltinDemoCharts } from './audio/SynthDemoTracks';
import { loadYouTubeIframeApi } from './audio/YouTubeClock';
import { getFeaturedYouTubeCharts } from './audio/YouTubeTracks';
import { GameplayScreen } from './components/GameplayScreen';
import { SongSelect, type MysteryDisplayInfo } from './components/SongSelect';
import { TitleIntroScreen } from './components/TitleIntroScreen';
import { shouldShowTitleIntro } from './engine/TitleIntroEngine';
import type { OnlineSession } from './online/OnlineSession';
import { normalizeRoomCode } from './online/OnlineProtocol';

const OnlineLobbyModal = lazy(() =>
  import('./components/OnlineLobbyModal').then((m) => ({ default: m.OnlineLobbyModal }))
);

const ChartEditor = lazy(() =>
  import('./components/ChartEditor').then((m) => ({ default: m.ChartEditor }))
);
const OffsetCalibratorModal = lazy(() =>
  import('./components/OffsetCalibratorModal').then((m) => ({ default: m.OffsetCalibratorModal }))
);
const ResultScreen = lazy(() =>
  import('./components/ResultScreen').then((m) => ({ default: m.ResultScreen }))
);
const ScoreTallyScreen = lazy(() =>
  import('./components/ScoreTallyScreen').then((m) => ({ default: m.ScoreTallyScreen }))
);
import type { DanNextStagePreview } from './components/ScoreTallyScreen';
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
const SmartSongKitModal = lazy(() =>
  import('./components/SmartSongKitModal').then((m) => ({ default: m.SmartSongKitModal }))
);
const DanSeasonModal = lazy(() =>
  import('./components/DanSeasonModal').then((m) => ({ default: m.DanSeasonModal }))
);
const YearReviewModal = lazy(() =>
  import('./components/YearReviewModal').then((m) => ({ default: m.YearReviewModal }))
);
import {
  applyPlayResultToSeason,
  loadSeason2027State,
  recordDanCourseOutcome,
  saveSeason2027State,
  type DanCourse,
  type Season2027State,
} from './progression/DanAndSeason';
import { appendPlayHistory } from './social/YearReviewStats';
import {
  decodeGhostChallenge,
  decodeMysteryBomb,
  type GhostChallengePayload,
  type MysteryBombPayload,
} from './social/ShareCodec';
import {
  getAllBestRecords,
  getAllCustomCharts,
  loadChartOffsets,
  loadSettings,
  saveChartOffset,
  saveCustomChart,
  savePlayResult,
  saveSettings,
} from './storage/SongLibraryDB';
import type { PulseChart } from './types/chart';
import type { BestRecord, PlayerSettings, PlayResult } from './types/game';

type ScreenView = 'title' | 'select' | 'play' | 'tally' | 'result' | 'editor';

function buildMysteryBombChart(payload: MysteryBombPayload): PulseChart {
  const lastNoteMs = payload.notes.reduce(
    (max, n) => Math.max(max, n.endTimeMs ?? n.timeMs),
    0
  );
  return {
    id: `bomb-${payload.videoId}-${payload.notes.length}`,
    title: payload.title || `YouTube (${payload.videoId})`,
    artist: `毒譜盲盒 • 來自 ${payload.sender}`,
    genre: 'MYSTERY BOMB',
    sourceType: 'youtube',
    keyMode: payload.keyMode,
    bpm: payload.bpm || 140,
    durationMs: Math.max(60_000, lastNoteMs + 15_000),
    difficulty: 'ANOTHER',
    level: 10,
    offsetMs: payload.offsetMs || 0,
    notes: payload.notes.map((n, idx) => ({
      id: `bomb-n-${idx}`,
      lane: n.lane,
      timeMs: n.timeMs,
      endTimeMs: n.endTimeMs,
    })),
    bpmEvents: [{ timeMs: 0, bpm: payload.bpm || 140, beat: 0 }],
    bgmEvents: [],
    bgaEvents: [],
    youtubeVideoId: payload.videoId,
    thumbnailUrl: `https://i.ytimg.com/vi/${payload.videoId}/hqdefault.jpg`,
    coverAccent: '#f43f5e',
  };
}

function findMatchingChartForGhost(
  charts: PulseChart[],
  ghost: GhostChallengePayload
): PulseChart | undefined {
  const exact = charts.find((c) => c.id === ghost.chartId);
  if (exact) return exact;
  return charts.find(
    (c) =>
      (c.youtubeVideoId && ghost.chartId.includes(c.youtubeVideoId)) ||
      (c.songGroupId && ghost.chartId.includes(c.songGroupId))
  );
}

export const App: React.FC = () => {
  const [view, setView] = useState<ScreenView>(() =>
    typeof window !== 'undefined' &&
    shouldShowTitleIntro(window.location.search, window.location.hash)
      ? 'title'
      : 'select'
  );
  const [charts, setCharts] = useState<PulseChart[]>(() => [
    ...getLyriaCharts(),
    ...getJ219Charts(),
    ...getFeaturedYouTubeCharts(loadChartOffsets()),
    ...getBuiltinDemoCharts(),
  ]);
  const [records, setRecords] = useState<Record<string, BestRecord>>({});
  const [settings, setSettings] = useState<PlayerSettings>(() => loadSettings());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [calibratorOpen, setCalibratorOpen] = useState(false);
  const [onlineOpen, setOnlineOpen] = useState(false);
  const [onlineRoomCode, setOnlineRoomCode] = useState('');
  const [onlineSession, setOnlineSession] = useState<OnlineSession | null>(null);
  const [smartKitOpen, setSmartKitOpen] = useState(false);
  const [danSeasonOpen, setDanSeasonOpen] = useState(false);
  const [yearReviewOpen, setYearReviewOpen] = useState(false);
  const [season, setSeason] = useState<Season2027State>(() => loadSeason2027State());
  const [danRun, setDanRun] = useState<{
    course: DanCourse;
    charts: PulseChart[];
    index: number;
    gauge: number;
    accuracies: number[];
  } | null>(null);
  const danRunRef = useRef(danRun);
  danRunRef.current = danRun;

  const [activeChart, setActiveChart] = useState<PulseChart | null>(null);
  const [playStartMs, setPlayStartMs] = useState(0);
  const [onlineStartAtServerMs, setOnlineStartAtServerMs] = useState<number | null>(null);
  const [lastResult, setLastResult] = useState<PlayResult | null>(null);
  const [tallyState, setTallyState] = useState<{
    previousBestScore: number | null;
    nextDanChart: PulseChart | null;
    danPreview: DanNextStagePreview | null;
  }>({ previousBestScore: null, nextDanChart: null, danPreview: null });
  const [returnToEditor, setReturnToEditor] = useState(false);

  // #3 幽靈戰書 & #4 毒譜盲盒狀態
  const [activeGhost, setActiveGhost] = useState<GhostChallengePayload | null>(null);
  const [selectedChartId, setSelectedChartId] = useState<string | undefined>(undefined);
  const [mysteryInfo, setMysteryInfo] = useState<MysteryDisplayInfo | null>(null);
  const [pendingBombModal, setPendingBombModal] = useState<{
    chart: PulseChart;
    payload: MysteryBombPayload;
  } | null>(null);

  const chartsRef = useRef(charts);
  chartsRef.current = charts;
  const recordsRef = useRef(records);
  recordsRef.current = records;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // 初始化載入 IndexedDB 最佳紀錄、已儲存自訂譜面，並背景預熱 YouTube IFrame API
  useEffect(() => {
    void loadYouTubeIframeApi().catch(() => {});
    void (async () => {
      const [recs, customList] = await Promise.all([
        getAllBestRecords(),
        getAllCustomCharts(),
      ]);
      setRecords(recs);
      if (customList.length > 0) {
        const restored: PulseChart[] = customList.map((c) => ({
          ...c,
          sourceType: c.youtubeVideoId ? 'youtube' : 'custom',
          bgmEvents: [],
          bgaEvents: [],
          proceduralTheme: c.youtubeVideoId ? undefined : c.proceduralTheme ?? 'neon-rave',
          coverAccent: c.youtubeVideoId ? '#f472b6' : '#34d399',
        }));
        setCharts((prev) => {
          const map = new Map(prev.map((p) => [p.id, p]));
          // 若玩家有修改過內建/YouTube 譜面並儲存，以玩家精調版本覆蓋顯示
          for (const r of restored) {
            map.set(r.id, r);
          }
          return Array.from(map.values());
        });
      }
    })();
  }, []);

  const handleUpdateSettings = useCallback((next: PlayerSettings) => {
    setSettings(next);
    saveSettings(next);
  }, []);

  const handleAddCharts = useCallback((newCharts: PulseChart[]) => {
    setCharts((prev) => {
      const map = new Map(prev.map((c) => [c.id, c]));
      for (const nc of newCharts) map.set(nc.id, nc);
      return Array.from(map.values());
    });
  }, []);

  const handleStartPlay = useCallback(
    (chart: PulseChart, startMs = 0, fromEditor = false, onlineStartAt: number | null = null) => {
      // 若開啟盲盒曲目，按下 START 瞬間即揭曉真身
      setMysteryInfo((prev) =>
        prev && prev.chartId === chart.id && !prev.revealed
          ? { ...prev, revealed: true }
          : prev
      );
      setPendingBombModal(null);
      setActiveChart(chart);
      setPlayStartMs(startMs);
      setOnlineStartAtServerMs(onlineStartAt);
      setReturnToEditor(fromEditor);
      setView('play');
    },
    []
  );

  // 頁面啟動與 hashchange 時自動解析 #vs= 幽靈戰書與 #bomb= 毒譜盲盒
  useEffect(() => {
    let cancelled = false;

    const processLocationHash = async () => {
      const hash = window.location.hash || '';
      if (!hash) return;

      if (hash.startsWith('#vs=')) {
        const ghost = await decodeGhostChallenge(hash);
        if (cancelled || !ghost) return;
        setActiveGhost(ghost);
        const matched = findMatchingChartForGhost(chartsRef.current, ghost);
        if (matched) {
          setSelectedChartId(matched.id);
        }
        setView('select');
      } else if (hash.startsWith('#room=')) {
        const code = normalizeRoomCode(hash.slice(6));
        if (code.length >= 4) {
          setOnlineRoomCode(code);
          setOnlineOpen(true);
          setView('select');
        }
      } else if (hash.startsWith('#bomb=')) {
        const bomb = await decodeMysteryBomb(hash);
        if (cancelled || !bomb) return;
        const bombChart = buildMysteryBombChart(bomb);
        handleAddCharts([bombChart]);
        setSelectedChartId(bombChart.id);

        // 強制套用盲盒設定的血條規則（如 SURVIVAL 5-MISS）
        const nextSettings: PlayerSettings = {
          ...settingsRef.current,
          gaugeMode: bomb.gaugeMode,
          survivalMissLimit: bomb.missLimit,
        };
        handleUpdateSettings(nextSettings);

        setMysteryInfo({
          chartId: bombChart.id,
          sender: bomb.sender || '神秘譜師',
          revealed: !bomb.mystery,
        });
        setPendingBombModal({ chart: bombChart, payload: bomb });
        setView('select');
      }
    };

    void processLocationHash();
    const onHashChange = () => {
      void processLocationHash();
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      cancelled = true;
      window.removeEventListener('hashchange', onHashChange);
    };
  }, [handleAddCharts, handleUpdateSettings]);

  // Listen to online room match_start & final standings updates
  useEffect(() => {
    if (!onlineSession) return;
    const unsubStart = onlineSession.onMatchStart((startAt, room) => {
      const targetChart =
        chartsRef.current.find((c) => c.id === room.chartId) ?? chartsRef.current[0];
      if (!targetChart) return;
      handleUpdateSettings({
        ...settingsRef.current,
        partyMode: 'solo',
        gaugeMode: room.gaugeMode,
        autoScratch: false,
      });
      setOnlineOpen(false);
      handleStartPlay(targetChart, 0, false, startAt);
    });
    const unsubResults = onlineSession.onMatchResults((standings) => {
      setLastResult((prev) => {
        if (!prev) return prev;
        const enriched = standings.map((s) => ({
          ...s,
          isSelf: s.playerId === onlineSession.playerId,
        }));
        return { ...prev, onlineStandings: enriched };
      });
    });
    return () => {
      unsubStart();
      unsubResults();
    };
  }, [onlineSession, handleStartPlay, handleUpdateSettings]);

  const handleAcceptGhost = useCallback(
    (ghost: GhostChallengePayload) => {
      const matched = findMatchingChartForGhost(chartsRef.current, ghost);
      if (!matched) return;
      if (ghost.gaugeMode && ghost.gaugeMode !== settingsRef.current.gaugeMode) {
        handleUpdateSettings({ ...settingsRef.current, gaugeMode: ghost.gaugeMode });
      }
      setSelectedChartId(matched.id);
      handleStartPlay(matched, 0, false);
    },
    [handleStartPlay, handleUpdateSettings]
  );

  const handleCompletePlay = useCallback(async (result: PlayResult) => {
    const activeDan = danRunRef.current;
    const enriched: PlayResult = { ...result };
    const previousBestScore = recordsRef.current[enriched.chartId]?.bestScore ?? null;

    // 2027 Play History & Season Pass XP
    appendPlayHistory(enriched);
    setSeason((prev) => {
      const { next, xpGained } = applyPlayResultToSeason(prev, enriched);
      enriched.seasonXpGained = xpGained;
      saveSeason2027State(next);
      return next;
    });

    // 2027 Dan Course progression (4 consecutive songs sharing a single Course Gauge)
    let nextDanChart: PulseChart | null = null;
    let danPreview: DanNextStagePreview | null = null;
    if (activeDan) {
      const nextAccs = [...activeDan.accuracies, enriched.accuracy];
      const nextIndex = activeDan.index + 1;
      enriched.danCourseId = activeDan.course.id;
      enriched.danStageIndex = activeDan.index;

      if (enriched.failedOut) {
        setSeason((prev) => {
          const avgAcc = nextAccs.reduce((a, b) => a + b, 0) / nextAccs.length;
          const next = recordDanCourseOutcome(prev, activeDan.course.id, false, avgAcc, 0);
          saveSeason2027State(next);
          return next;
        });
        enriched.danCourseCleared = false;
        setDanRun(null);
      } else if (nextIndex >= activeDan.charts.length) {
        const avgAcc = nextAccs.reduce((a, b) => a + b, 0) / nextAccs.length;
        setSeason((prev) => {
          const next = recordDanCourseOutcome(prev, activeDan.course.id, true, avgAcc, enriched.finalGauge);
          saveSeason2027State(next);
          return next;
        });
        enriched.danCourseCleared = true;
        setDanRun(null);
      } else {
        nextDanChart = activeDan.charts[nextIndex];
        const nextGauge = Math.max(5, enriched.finalGauge);
        setDanRun({
          ...activeDan,
          index: nextIndex,
          gauge: nextGauge,
          accuracies: nextAccs,
        });
        danPreview = {
          courseBadge: activeDan.course.rankBadge,
          stageNumber: nextIndex + 1,
          totalStages: activeDan.charts.length,
          nextTitle: nextDanChart.title,
          nextDifficulty: nextDanChart.difficulty,
          nextLevel: nextDanChart.level,
          remainingGauge: nextGauge,
        };
      }
    }

    setLastResult(enriched);
    // AUTO-SCRATCH 輔助模式不覆寫正式最佳紀錄，保留 BM98 / IIDX ASSIST 公平性
    if (!enriched.activeMods?.autoScratch) {
      const updatedBest = await savePlayResult(enriched);
      if (updatedBest) {
        setRecords((prev) => ({ ...prev, [enriched.chartId]: updatedBest }));
      }
    }

    // 中途關門失敗已播完街機鐵門關門演出，直接進結算頁；正常完曲（含段位連戰中場）皆走過場算分畫面
    if (enriched.failedOut) {
      setTallyState({ previousBestScore: null, nextDanChart: null, danPreview: null });
      setView('result');
      return;
    }

    setTallyState({
      previousBestScore,
      nextDanChart,
      danPreview,
    });
    setView('tally');
  }, []);

  const handleFinishTally = useCallback(() => {
    if (tallyState.nextDanChart) {
      const nextChart = tallyState.nextDanChart;
      setTallyState({ previousBestScore: null, nextDanChart: null, danPreview: null });
      handleStartPlay(nextChart, 0, false, null);
      return;
    }
    setView('result');
  }, [handleStartPlay, tallyState.nextDanChart]);

  const handleUpdateChartOffset = useCallback((chartId: string, offsetMs: number) => {
    saveChartOffset(chartId, offsetMs);
    setCharts((prev) =>
      prev.map((c) => (c.id === chartId ? { ...c, offsetMs } : c))
    );
    setActiveChart((prev) => (prev && prev.id === chartId ? { ...prev, offsetMs } : prev));
  }, []);

  const handleSaveCustomChart = useCallback((chart: PulseChart) => {
    const savedChart: PulseChart = {
      ...chart,
      id: chart.sourceType === 'builtin' ? `custom-${Date.now()}` : chart.id,
      sourceType: chart.youtubeVideoId
        ? 'youtube'
        : chart.sourceType === 'builtin'
        ? 'custom'
        : chart.sourceType,
    };
    handleAddCharts([savedChart]);
    setActiveChart(savedChart);
    void saveCustomChart({
      id: savedChart.id,
      title: savedChart.title,
      artist: savedChart.artist,
      genre: savedChart.genre,
      keyMode: savedChart.keyMode,
      bpm: savedChart.bpm,
      durationMs: savedChart.durationMs,
      difficulty: savedChart.difficulty,
      level: savedChart.level,
      offsetMs: savedChart.offsetMs,
      notes: savedChart.notes,
      bpmEvents: savedChart.bpmEvents,
      proceduralTheme: savedChart.proceduralTheme,
      youtubeVideoId: savedChart.youtubeVideoId,
      thumbnailUrl: savedChart.thumbnailUrl,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  }, [handleAddCharts]);

  return (
    <div style={{ width: '100%', height: '100%' }}>
      {view === 'title' && (
        <TitleIntroScreen
          chartCount={charts.length}
          onStart={() => setView('select')}
        />
      )}

      {view === 'select' && (
        <SongSelect
          charts={charts}
          records={records}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          onSelectPlay={(chart) => handleStartPlay(chart, 0, false)}
          onOpenEditor={(chart) => {
            setActiveChart(chart);
            setView('editor');
          }}
          onAddCharts={handleAddCharts}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenOffsetCalibrator={() => setCalibratorOpen(true)}
          onOpenOnline={() => setOnlineOpen(true)}
          onOpenSmartKit={() => setSmartKitOpen(true)}
          onOpenDanSeason={() => setDanSeasonOpen(true)}
          onOpenYearReview={() => setYearReviewOpen(true)}
          equippedTitle={season.equippedTitle}
          onlineActive={Boolean(onlineSession?.room)}
          activeGhost={activeGhost}
          onAcceptGhost={handleAcceptGhost}
          onDismissGhost={() => setActiveGhost(null)}
          mysteryInfo={mysteryInfo}
          externalSelectedId={selectedChartId}
        />
      )}

      {view === 'play' && activeChart && (
        <GameplayScreen
          chart={activeChart}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          onUpdateChartOffset={handleUpdateChartOffset}
          onComplete={handleCompletePlay}
          onExit={() => {
            setDanRun(null);
            setView(returnToEditor ? 'editor' : 'select');
          }}
          startFromMs={playStartMs}
          initialGauge={danRun ? danRun.gauge : undefined}
          danLabel={
            danRun
              ? `${danRun.course.rankBadge} • 第 ${danRun.index + 1}/${danRun.charts.length} 曲`
              : undefined
          }
          activeGhost={activeGhost}
          onlineSession={onlineSession}
          startAtServerMs={onlineSession ? onlineStartAtServerMs : null}
        />
      )}

      <Suspense fallback={null}>
        {view === 'tally' && lastResult && (
          <ScoreTallyScreen
            result={lastResult}
            previousBestScore={tallyState.previousBestScore}
            danNextStage={tallyState.danPreview}
            onFinish={handleFinishTally}
          />
        )}

        {view === 'result' && lastResult && (
          <ResultScreen
            result={lastResult}
            bestRecord={records[lastResult.chartId]}
            playerName={settings.playerName}
            currentOffsetMs={settings.offsetMs}
            onApplyOffsetMs={(nextOffset) =>
              handleUpdateSettings({ ...settings, offsetMs: nextOffset })
            }
            onOpenOffsetCalibrator={() => setCalibratorOpen(true)}
            onUpdatePlayerName={(name) =>
              handleUpdateSettings({ ...settings, playerName: name })
            }
            activeGhost={activeGhost}
            onOnlineRematch={
              onlineSession?.room
                ? () => {
                    onlineSession.requestRematch();
                    setView('select');
                    setOnlineOpen(true);
                  }
                : undefined
            }
            onRetry={() => {
              if (activeChart) handleStartPlay(activeChart, 0, false);
            }}
            onBackToSelect={() => setView(returnToEditor ? 'editor' : 'select')}
          />
        )}

        {view === 'editor' && activeChart && (
          <ChartEditor
            initialChart={activeChart}
            settings={settings}
            onSaveChart={handleSaveCustomChart}
            onTestPlay={(chart, startMs) => handleStartPlay(chart, startMs, true)}
            onBack={() => setView('select')}
          />
        )}

        {smartKitOpen && (
          <SmartSongKitModal
            activeChart={charts.find((c) => c.id === selectedChartId) ?? charts[0]}
            settings={settings}
            onApplyKit={(newCharts, nextSettings) => {
              handleAddCharts(newCharts);
              handleUpdateSettings(nextSettings);
              if (newCharts[1]) setSelectedChartId(newCharts[1].id);
            }}
            onClose={() => setSmartKitOpen(false)}
          />
        )}

        {danSeasonOpen && (
          <DanSeasonModal
            charts={charts}
            season={season}
            onStartDanCourse={(course, resolvedCharts) => {
              if (resolvedCharts.length === 0) return;
              handleUpdateSettings({
                ...settingsRef.current,
                partyMode: 'solo',
                gaugeMode: 'bm98-normal',
                autoScratch: false,
              });
              setDanRun({
                course,
                charts: resolvedCharts,
                index: 0,
                gauge: 100,
                accuracies: [],
              });
              handleStartPlay(resolvedCharts[0], 0, false, null);
            }}
            onEquipTitle={(title) => {
              setSeason((prev) => {
                const next = { ...prev, equippedTitle: title };
                saveSeason2027State(next);
                return next;
              });
            }}
            onClose={() => setDanSeasonOpen(false)}
          />
        )}

        {yearReviewOpen && (
          <YearReviewModal
            playerName={settings.playerName}
            season={season}
            onClose={() => setYearReviewOpen(false)}
          />
        )}
      </Suspense>

      {/* #4 收到神秘毒譜盲盒挑戰卡片（按 START 瞬間才揭曉真實 MV 與歌名） */}
      {pendingBombModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 85,
            background: 'rgba(2, 6, 23, 0.86)',
            backdropFilter: 'blur(10px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
          }}
          onClick={() => setPendingBombModal(null)}
        >
          <div
            className="glass-panel"
            style={{
              width: 'min(480px, 95vw)',
              borderRadius: 20,
              padding: 26,
              border: '2px solid rgba(244, 63, 94, 0.78)',
              boxShadow: '0 0 48px rgba(244, 63, 94, 0.35)',
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
              textAlign: 'center',
              position: 'relative',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="neon-btn neon-btn-ghost"
              style={{ position: 'absolute', top: 14, right: 14, padding: 6 }}
              onClick={() => setPendingBombModal(null)}
            >
              <X size={16} />
            </button>

            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <div
                style={{
                  width: 60,
                  height: 60,
                  borderRadius: '50%',
                  background: 'rgba(244, 63, 94, 0.22)',
                  border: '2px solid #fb7185',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 0 24px rgba(244, 63, 94, 0.55)',
                }}
              >
                <Bomb size={30} color="#fda4af" />
              </div>
            </div>

            <div>
              <div className="font-display" style={{ fontSize: 12, color: '#fda4af', letterSpacing: '0.16em' }}>
                INCOMING MYSTERY BOMB // 收到毒譜盲盒
              </div>
              <h2 className="font-display" style={{ margin: '6px 0 4px', fontSize: 26, color: '#fff' }}>
                {pendingBombModal.payload.mystery
                  ? '??? 神秘毒譜盲盒挑戰'
                  : pendingBombModal.chart.title}
              </h2>
              <div style={{ fontSize: 13.5, color: '#fbcfe8' }}>
                來自 <strong>{pendingBombModal.payload.sender || '神秘譜師'}</strong> 的特製 YouTube 譜面
              </div>
            </div>

            <div
              style={{
                padding: '12px 14px',
                borderRadius: 12,
                background: 'rgba(15, 23, 42, 0.82)',
                border: '1px solid rgba(244, 63, 94, 0.35)',
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: 8,
              }}
            >
              <div>
                <div style={{ fontSize: 10, color: '#94a3b8' }}>音符數</div>
                <div className="font-display" style={{ fontSize: 17, color: '#38bdf8' }}>
                  {pendingBombModal.chart.notes.length}
                </div>
              </div>
              <div>
                <div style={{ fontSize: 10, color: '#94a3b8' }}>BPM / 模式</div>
                <div className="font-display" style={{ fontSize: 15, color: '#facc15' }}>
                  {pendingBombModal.chart.bpm} • {pendingBombModal.chart.keyMode.toUpperCase()}
                </div>
              </div>
              <div>
                <div style={{ fontSize: 10, color: '#94a3b8' }}>鎖定規則</div>
                <div className="font-display" style={{ fontSize: 13, color: '#fb7185', fontWeight: 800 }}>
                  {pendingBombModal.payload.gaugeMode === 'survival'
                    ? `SURVIVAL ${pendingBombModal.payload.missLimit}M`
                    : pendingBombModal.payload.gaugeMode.toUpperCase()}
                </div>
              </div>
            </div>

            <div
              style={{
                fontSize: 12,
                color: '#fde68a',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
              }}
            >
              <ShieldAlert size={14} />
              已強制套用盲盒血條規則，按下 START 瞬間才會揭曉真實 MV 與歌名！
            </div>

            <div style={{ display: 'flex', gap: 10 }}>
              <button
                className="neon-btn neon-btn-ghost"
                style={{ flex: 0.7 }}
                onClick={() => setPendingBombModal(null)}
              >
                先回大廳
              </button>
              <button
                className="neon-btn neon-btn-primary"
                style={{ flex: 1.5, padding: '12px 18px', fontSize: 15 }}
                onClick={() => {
                  sharedAudioEngine.unlockForMobile();
                  handleStartPlay(pendingBombModal.chart, 0, false);
                }}
              >
                <Play size={17} fill="#fff" /> START // 拆開盲盒開打！
              </button>
            </div>
          </div>
        </div>
      )}

      <Suspense fallback={null}>
        {settingsOpen && (
          <SettingsModal
            settings={settings}
            onChange={handleUpdateSettings}
            onOpenOffsetCalibrator={() => {
              setSettingsOpen(false);
              setCalibratorOpen(true);
            }}
            onClose={() => setSettingsOpen(false)}
          />
        )}

        {calibratorOpen && (
          <OffsetCalibratorModal
            settings={settings}
            onChange={handleUpdateSettings}
            onClose={() => setCalibratorOpen(false)}
          />
        )}

        {onlineOpen && (
          <OnlineLobbyModal
            charts={charts}
            settings={settings}
            activeChart={activeChart ?? charts[0]}
            session={onlineSession}
            initialRoomCode={onlineRoomCode}
            onSessionChange={(next) => {
              setOnlineSession(next);
              if (!next) setOnlineRoomCode('');
            }}
            onUpdateSettings={handleUpdateSettings}
            onClose={() => setOnlineOpen(false)}
          />
        )}
      </Suspense>
    </div>
  );
};
