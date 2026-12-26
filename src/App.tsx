import React, { useCallback, useEffect, useState } from 'react';
import { getBuiltinDemoCharts } from './audio/SynthDemoTracks';
import { getFeaturedYouTubeCharts } from './audio/YouTubeTracks';
import { ChartEditor } from './components/ChartEditor';
import { GameplayScreen } from './components/GameplayScreen';
import { ResultScreen } from './components/ResultScreen';
import { SettingsModal } from './components/SettingsModal';
import { SongSelect } from './components/SongSelect';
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

type ScreenView = 'select' | 'play' | 'result' | 'editor';

export const App: React.FC = () => {
  const [view, setView] = useState<ScreenView>('select');
  const [charts, setCharts] = useState<PulseChart[]>(() => [
    ...getFeaturedYouTubeCharts(loadChartOffsets()),
    ...getBuiltinDemoCharts(),
  ]);
  const [records, setRecords] = useState<Record<string, BestRecord>>({});
  const [settings, setSettings] = useState<PlayerSettings>(() => loadSettings());
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [activeChart, setActiveChart] = useState<PulseChart | null>(null);
  const [playStartMs, setPlayStartMs] = useState(0);
  const [lastResult, setLastResult] = useState<PlayResult | null>(null);
  const [returnToEditor, setReturnToEditor] = useState(false);

  // 初始化載入 IndexedDB 最佳紀錄與已儲存的自訂譜面
  useEffect(() => {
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

  const handleStartPlay = useCallback((chart: PulseChart, startMs = 0, fromEditor = false) => {
    setActiveChart(chart);
    setPlayStartMs(startMs);
    setReturnToEditor(fromEditor);
    setView('play');
  }, []);

  const handleCompletePlay = useCallback(async (result: PlayResult) => {
    setLastResult(result);
    const updatedBest = await savePlayResult(result);
    if (updatedBest) {
      setRecords((prev) => ({ ...prev, [result.chartId]: updatedBest }));
    }
    setView('result');
  }, []);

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
        />
      )}

      {view === 'play' && activeChart && (
        <GameplayScreen
          chart={activeChart}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          onUpdateChartOffset={handleUpdateChartOffset}
          onComplete={handleCompletePlay}
          onExit={() => setView(returnToEditor ? 'editor' : 'select')}
          startFromMs={playStartMs}
        />
      )}

      {view === 'result' && lastResult && (
        <ResultScreen
          result={lastResult}
          bestRecord={records[lastResult.chartId]}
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

      {settingsOpen && (
        <SettingsModal
          settings={settings}
          onChange={handleUpdateSettings}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
};
