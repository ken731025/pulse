import React, { useMemo, useRef, useState } from 'react';
import {
  Columns2,
  Disc3,
  Edit3,
  Film,
  Flame,
  FolderOpen,
  Music2,
  PanelLeft,
  Play,
  Settings,
  ShieldAlert,
  Sparkles,
  Upload,
  Youtube,
} from 'lucide-react';
import { sharedAudioEngine } from '../audio/AudioEngine';
import { generateChartFromAudioBuffer } from '../audio/AutoChartGenerator';
import { createCustomYouTubeChart, extractYouTubeVideoId } from '../audio/YouTubeTracks';
import {
  extractFilesFromDataTransfer,
  inspectImportedFiles,
  type ImportedMediaBundle,
} from '../parsers/MediaLoader';
import type { DifficultyName, KeyMode, LayoutMode, PulseChart } from '../types/chart';
import { formatKeyCode, type BestRecord, type GaugeMode, type PlayerSettings } from '../types/game';

interface SongSelectProps {
  charts: PulseChart[];
  records: Record<string, BestRecord>;
  settings: PlayerSettings;
  onUpdateSettings: (next: PlayerSettings) => void;
  onSelectPlay: (chart: PulseChart) => void;
  onOpenEditor: (chart: PulseChart) => void;
  onAddCharts: (newCharts: PulseChart[]) => void;
  onOpenSettings: () => void;
}

type CategoryFilter = 'all' | 'youtube' | 'builtin' | 'media' | 'bms';

export const SongSelect: React.FC<SongSelectProps> = ({
  charts,
  records,
  settings,
  onUpdateSettings,
  onSelectPlay,
  onOpenEditor,
  onAddCharts,
  onOpenSettings,
}) => {
  const [filter, setFilter] = useState<CategoryFilter>('all');
  const [selectedId, setSelectedId] = useState<string>(charts[0]?.id ?? '');
  const [dragOver, setDragOver] = useState(false);
  const [importBusy, setImportBusy] = useState<string>('');
  const [pendingMedia, setPendingMedia] = useState<ImportedMediaBundle | null>(null);
  const [autoDiff, setAutoDiff] = useState<DifficultyName>('NORMAL');
  const [autoKeyMode, setAutoKeyMode] = useState<KeyMode>(settings.keyMode);
  const [toast, setToast] = useState<string>('');
  const [ytModalOpen, setYtModalOpen] = useState(false);
  const [ytUrlInput, setYtUrlInput] = useState('');
  const [ytTitleInput, setYtTitleInput] = useState('');
  const [ytBpmInput, setYtBpmInput] = useState(140);
  const [ytDiffInput, setYtDiffInput] = useState<DifficultyName>('NORMAL');
  const [ytModeInput, setYtModeInput] = useState<KeyMode>('5k+s');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const visibleCharts = useMemo(() => {
    return charts.filter((c) => {
      if (filter === 'youtube' && c.sourceType !== 'youtube') return false;
      if (filter === 'builtin' && c.sourceType !== 'builtin') return false;
      if (filter === 'bms' && c.sourceType !== 'bms') return false;
      if (filter === 'media' && c.sourceType !== 'media' && c.sourceType !== 'custom') return false;
      return true;
    });
  }, [charts, filter]);

  const activeChart =
    visibleCharts.find((c) => c.id === selectedId) ?? visibleCharts[0] ?? charts[0];
  const activeRecord = activeChart ? records[activeChart.id] : undefined;

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 4200);
  };

  const handleFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setImportBusy('正在解析匯入的檔案...');
    try {
      const bundle = await inspectImportedFiles(files);
      if (!bundle) {
        showToast('未偵測到支援的 .mp4 / .mp3 / .bms / .pulse.json 檔案');
        return;
      }

      if (bundle.kind === 'bms' && bundle.charts && bundle.charts.length > 0) {
        onAddCharts(bundle.charts);
        setSelectedId(bundle.charts[0].id);
        setFilter('bms');
        showToast(`成功載入 BM98 曲包：共 ${bundle.charts.length} 張譜面！`);
      } else if (bundle.kind === 'custom-json' && bundle.charts && bundle.charts.length > 0) {
        onAddCharts(bundle.charts);
        setSelectedId(bundle.charts[0].id);
        setFilter('media');
        showToast(`已載入自訂譜面「${bundle.charts[0].title}」`);
      } else if (bundle.kind === 'media') {
        setAutoKeyMode(settings.keyMode);
        setPendingMedia(bundle);
      }
    } catch (err) {
      console.error(err);
      showToast('檔案解析失敗，請確認檔案格式是否完整');
    } finally {
      setImportBusy('');
    }
  };

  const handleConfirmAutoChart = async (openInEditor: boolean) => {
    if (!pendingMedia) return;
    setImportBusy('正在分析音訊頻譜並自動產生對拍譜面...');
    try {
      const videoUrl = pendingMedia.videoFile
        ? URL.createObjectURL(pendingMedia.videoFile)
        : undefined;
      const audioUrl = pendingMedia.audioFile
        ? URL.createObjectURL(pendingMedia.audioFile)
        : videoUrl;

      const sourceFile = pendingMedia.audioFile ?? pendingMedia.videoFile!;
      const arr = await sourceFile.arrayBuffer();
      const ctx = sharedAudioEngine.ensureContext();
      const decoded = await ctx.decodeAudioData(arr);

      const generated = generateChartFromAudioBuffer(decoded, {
        title: pendingMedia.title ?? 'LOCAL TRACK',
        artist: pendingMedia.videoFile ? 'LOCAL MV / VIDEO' : 'LOCAL AUDIO',
        keyMode: autoKeyMode,
        difficulty: autoDiff,
        videoUrl,
        audioUrl,
      });

      onAddCharts([generated]);
      setSelectedId(generated.id);
      setPendingMedia(null);
      setFilter('media');
      showToast(`已為「${generated.title}」生成 ${generated.notes.length} 個音符 (${generated.bpm} BPM)！`);

      if (openInEditor) {
        onOpenEditor(generated);
      } else {
        onSelectPlay(generated);
      }
    } catch (err) {
      console.error(err);
      showToast('無法解碼此媒體音軌（請嘗試標準 MP4 / MP3 / WAV 檔案）');
    } finally {
      setImportBusy('');
    }
  };

  const setLayout = (layoutMode: LayoutMode) =>
    onUpdateSettings({ ...settings, layoutMode });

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
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false);
      }}
      onDrop={async (e) => {
        e.preventDefault();
        setDragOver(false);
        const files = await extractFilesFromDataTransfer(e.dataTransfer);
        await handleFiles(files);
      }}
    >
      {/* 隱藏檔案選擇器 */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".mp4,.webm,.mp3,.wav,.ogg,.bms,.bme,.json"
        style={{ display: 'none' }}
        onChange={(e) => {
          const list = Array.from(e.target.files ?? []);
          void handleFiles(list);
          e.target.value = '';
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        webkitdirectory=""
        style={{ display: 'none' }}
        onChange={(e) => {
          const list = Array.from(e.target.files ?? []);
          void handleFiles(list);
          e.target.value = '';
        }}
      />

      {/* 頂部導覽列 */}
      <header
        className="glass-panel song-select-header"
        style={{ zIndex: 5 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 12,
              background: 'linear-gradient(135deg, #22d3ee, #f43f5e)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 0 20px rgba(34,211,238,0.45)',
            }}
          >
            <Disc3 size={24} color="#fff" />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
              <span
                className="font-display"
                style={{
                  fontSize: 24,
                  fontWeight: 900,
                  background: 'linear-gradient(90deg, #fff, #38bdf8, #f43f5e)',
                  WebkitBackgroundClip: 'text',
                  WebkitTextFillColor: 'transparent',
                }}
              >
                PULSE
              </span>
              <span className="font-display" style={{ fontSize: 11, color: '#94a3b8' }}>
                BM98 TRIBUTE // VIDEO RHYTHM ENGINE
              </span>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            className="neon-btn neon-btn-ghost"
            style={{ padding: '8px 14px', fontSize: 13, borderColor: 'rgba(239,68,68,0.45)', color: '#fecaca' }}
            onClick={() => setYtModalOpen(true)}
          >
            <Youtube size={15} color="#ef4444" /> 新增 YouTube 曲目
          </button>
          <button
            className="neon-btn neon-btn-ghost"
            style={{ padding: '8px 14px', fontSize: 13 }}
            onClick={() => fileInputRef.current?.click()}
          >
            <Film size={15} /> 匯入 MP4 / MP3
          </button>
          <button
            className="neon-btn neon-btn-ghost"
            style={{ padding: '8px 14px', fontSize: 13 }}
            onClick={() => folderInputRef.current?.click()}
          >
            <FolderOpen size={15} /> 載入 BMS 曲包資料夾
          </button>
          <button
            className="neon-btn"
            style={{ padding: '8px 14px', fontSize: 13 }}
            onClick={onOpenSettings}
          >
            <Settings size={15} /> 鍵位與設定
          </button>
        </div>
      </header>

      {/* 主內容區：左曲目清單 + 右詳細控制與佈局預覽 */}
      <main
        className="song-select-main"
        style={{ zIndex: 2 }}
      >
        {/* 左欄：曲目篩選 + 拖曳提示 + 歌單列表 */}
        <section
          className="glass-panel"
          style={{
            borderRadius: 18,
            padding: 16,
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            overflow: 'hidden',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div className="pill-toggle">
              {(
                [
                  ['all', '全部曲目'],
                  ['youtube', 'BM98 YouTube'],
                  ['builtin', '內建原創'],
                  ['media', '我的影片/自製'],
                  ['bms', 'BMS 曲包'],
                ] as [CategoryFilter, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  className={filter === key ? 'active' : ''}
                  onClick={() => setFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <span style={{ fontSize: 12, color: '#94a3b8' }}>共 {visibleCharts.length} 張譜面</span>
          </div>

          {/* 快捷拖曳區 */}
          <div
            onClick={() => fileInputRef.current?.click()}
            style={{
              padding: '10px 14px',
              borderRadius: 12,
              border: `1.5px dashed ${dragOver ? '#22d3ee' : 'rgba(56,189,248,0.32)'}`,
              background: dragOver ? 'rgba(34,211,238,0.14)' : 'rgba(15,23,42,0.55)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              cursor: 'pointer',
              transition: 'all 0.16s ease',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Upload size={18} color="#22d3ee" />
              <div>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#e2e8f0' }}>
                  將 MP4 影片、MP3 音樂或整個 BM98 BMS 資料夾拖曳至此
                </div>
                <div style={{ fontSize: 11, color: '#94a3b8' }}>
                  支援自動節拍造譜、手動譜面編輯，以及經典 Shift-JIS .bms/.bme 按鍵音播放
                </div>
              </div>
            </div>
            <Sparkles size={16} color="#f43f5e" />
          </div>

          {/* 曲目捲動清單 */}
          <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, paddingRight: 4 }}>
            {visibleCharts.length === 0 ? (
              <div
                style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#64748b',
                  gap: 8,
                  padding: 30,
                }}
              >
                <Music2 size={34} />
                <div>此分類尚無曲目，試著匯入您的 MP4 影片或 BMS 資料夾！</div>
              </div>
            ) : (
              visibleCharts.map((c) => {
                const selected = activeChart?.id === c.id;
                const rec = records[c.id];
                const accent = c.coverAccent ?? '#22d3ee';
                return (
                  <button
                    key={c.id}
                    onClick={() => setSelectedId(c.id)}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      padding: '12px 14px',
                      borderRadius: 12,
                      border: `1px solid ${selected ? accent : 'rgba(148,163,184,0.14)'}`,
                      background: selected
                        ? 'linear-gradient(135deg, rgba(34,211,238,0.16), rgba(15,23,42,0.92))'
                        : 'rgba(15,23,42,0.62)',
                      boxShadow: selected ? `0 0 22px ${accent}33` : 'none',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      transition: 'all 0.14s ease',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                      {/* Clear Lamp 燈條 */}
                      <div
                        style={{
                          width: 5,
                          height: 40,
                          borderRadius: 99,
                          background: rec?.fullCombo
                            ? '#facc15'
                            : rec?.cleared
                            ? '#34d399'
                            : selected
                            ? accent
                            : 'rgba(100,116,139,0.45)',
                          boxShadow: rec?.cleared ? '0 0 10px #34d399' : 'none',
                        }}
                      />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span
                            className="font-display"
                            style={{
                              fontSize: 15,
                              fontWeight: 700,
                              color: '#f8fafc',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {c.title}
                          </span>
                          <span
                            className="badge"
                            style={{
                              background:
                                c.keyMode === '5k+s'
                                  ? 'rgba(244,63,94,0.2)'
                                  : 'rgba(56,189,248,0.2)',
                              color: c.keyMode === '5k+s' ? '#fda4af' : '#7dd3fc',
                            }}
                          >
                            {c.keyMode.toUpperCase()}
                          </span>
                          {c.youtubeVideoId && (
                            <span
                              className="badge"
                              style={{ background: 'rgba(239,68,68,0.22)', color: '#fca5a5' }}
                            >
                              YT MV
                            </span>
                          )}
                          {c.videoUrl && (
                            <span
                              className="badge"
                              style={{ background: 'rgba(52,211,153,0.18)', color: '#6ee7b7' }}
                            >
                              MV
                            </span>
                          )}
                          {c.sourceType === 'bms' && (
                            <span
                              className="badge"
                              style={{ background: 'rgba(250,204,21,0.18)', color: '#fde047' }}
                            >
                              BMS
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>
                          {c.artist} • {c.bpm} BPM • {c.notes.length} Notes
                        </div>
                      </div>
                    </div>

                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <div
                        className="font-display"
                        style={{
                          fontSize: 13,
                          fontWeight: 700,
                          color:
                            c.difficulty === 'EASY'
                              ? '#34d399'
                              : c.difficulty === 'NORMAL'
                              ? '#38bdf8'
                              : c.difficulty === 'HARD'
                              ? '#fb923c'
                              : '#f43f5e',
                        }}
                      >
                        {c.difficulty} ★{c.level}
                      </div>
                      {rec ? (
                        <div className="font-display" style={{ fontSize: 11, color: '#facc15' }}>
                          {rec.bestRank} • {rec.bestScore.toLocaleString()}
                        </div>
                      ) : (
                        <div style={{ fontSize: 11, color: '#64748b' }}>NO PLAY</div>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* 右欄：選中曲目卡片、雙佈局即時視覺預覽、啟動遊戲 */}
        <section
          className="glass-panel"
          style={{
            borderRadius: 18,
            padding: 20,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: 14,
            overflowY: 'auto',
          }}
        >
          {activeChart ? (
            <>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                  <span className="badge" style={{ background: 'rgba(56,189,248,0.18)', color: '#7dd3fc' }}>
                    {activeChart.genre ?? 'RHYTHM STAGE'}
                  </span>
                  <span className="font-display" style={{ fontSize: 12, color: '#94a3b8' }}>
                    LENGTH {Math.floor(activeChart.durationMs / 60000)}:
                    {String(Math.floor((activeChart.durationMs % 60000) / 1000)).padStart(2, '0')}
                  </span>
                </div>

                <h2 className="font-display" style={{ margin: '2px 0 4px', fontSize: 26, lineHeight: 1.15 }}>
                  {activeChart.title}
                </h2>
                <div style={{ fontSize: 14, color: '#94a3b8' }}>{activeChart.artist}</div>

                {activeChart.thumbnailUrl && (
                  <div
                    style={{
                      marginTop: 10,
                      width: '100%',
                      height: 112,
                      borderRadius: 12,
                      overflow: 'hidden',
                      position: 'relative',
                      border: '1px solid rgba(239,68,68,0.35)',
                      background: '#020617',
                    }}
                  >
                    <img
                      src={activeChart.thumbnailUrl}
                      alt={activeChart.title}
                      style={{ width: '100%', height: '100%', objectFit: 'cover', opacity: 0.88 }}
                    />
                    <div
                      style={{
                        position: 'absolute',
                        inset: 0,
                        background:
                          'linear-gradient(90deg, rgba(2,6,23,0.72) 0%, rgba(2,6,23,0.15) 60%, rgba(2,6,23,0.55) 100%)',
                        display: 'flex',
                        alignItems: 'flex-end',
                        justifyContent: 'space-between',
                        padding: '8px 12px',
                      }}
                    >
                      <span className="badge" style={{ background: 'rgba(239,68,68,0.88)', color: '#fff' }}>
                        <Youtube size={12} /> YouTube 原版影片同步播映
                      </span>
                      <span style={{ fontSize: 11, color: '#cbd5e1' }}>
                        Offset: {activeChart.offsetMs}ms（暫停可微調）
                      </span>
                    </div>
                  </div>
                )}

                {/* 關鍵數據格 */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(4, 1fr)',
                    gap: 8,
                    marginTop: 14,
                  }}
                >
                  {[
                    ['BPM', `${activeChart.bpm}`],
                    ['MODE', activeChart.keyMode.toUpperCase()],
                    ['NOTES', `${activeChart.notes.length}`],
                    ['BEST', activeRecord ? activeRecord.bestRank : '--'],
                  ].map(([k, v]) => (
                    <div
                      key={k}
                      style={{
                        padding: '9px 10px',
                        borderRadius: 10,
                        background: 'rgba(15,23,42,0.72)',
                        border: '1px solid rgba(148,163,184,0.14)',
                        textAlign: 'center',
                      }}
                    >
                      <div style={{ fontSize: 10, color: '#94a3b8' }}>{k}</div>
                      <div className="font-display" style={{ fontSize: 16, fontWeight: 700, marginTop: 2 }}>
                        {v}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* 雙佈局視覺化選擇器 */}
              <div
                style={{
                  padding: 14,
                  borderRadius: 14,
                  background: 'rgba(7,11,22,0.72)',
                  border: '1px solid rgba(56,189,248,0.2)',
                }}
              >
                <div style={{ fontSize: 12, color: '#cbd5e1', fontWeight: 700, marginBottom: 10 }}>
                  選擇遊玩畫面佈局（遊戲中也隨時可一鍵切換）
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  {/* 經典 BM98 單側預覽 */}
                  <button
                    onClick={() => setLayout('classic-left')}
                    style={{
                      padding: 10,
                      borderRadius: 10,
                      border: `1.5px solid ${
                        settings.layoutMode === 'classic-left' ? '#22d3ee' : 'rgba(148,163,184,0.2)'
                      }`,
                      background:
                        settings.layoutMode === 'classic-left'
                          ? 'rgba(34,211,238,0.14)'
                          : 'rgba(15,23,42,0.65)',
                      cursor: 'pointer',
                      textAlign: 'left',
                      color: '#f8fafc',
                    }}
                  >
                    <div
                      style={{
                        height: 52,
                        borderRadius: 6,
                        background: '#020617',
                        border: '1px solid rgba(148,163,184,0.2)',
                        display: 'flex',
                        padding: 4,
                        gap: 4,
                        marginBottom: 8,
                      }}
                    >
                      <div
                        style={{
                          width: '34%',
                          borderRadius: 3,
                          background: 'linear-gradient(180deg, rgba(244,63,94,0.5), rgba(56,189,248,0.6))',
                        }}
                      />
                      <div
                        style={{
                          flex: 1,
                          borderRadius: 3,
                          background: 'rgba(56,189,248,0.16)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: 9,
                          color: '#7dd3fc',
                        }}
                      >
                        VIDEO / BGA
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700 }}>
                      <PanelLeft size={14} color="#22d3ee" /> 經典 BM98 單側
                    </div>
                    <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                      左邊下落軌道＋中右大螢幕
                    </div>
                  </button>

                  {/* 雙側夾影片預覽 */}
                  <button
                    onClick={() => setLayout('split-center')}
                    style={{
                      padding: 10,
                      borderRadius: 10,
                      border: `1.5px solid ${
                        settings.layoutMode === 'split-center' ? '#f43f5e' : 'rgba(148,163,184,0.2)'
                      }`,
                      background:
                        settings.layoutMode === 'split-center'
                          ? 'rgba(244,63,94,0.14)'
                          : 'rgba(15,23,42,0.65)',
                      cursor: 'pointer',
                      textAlign: 'left',
                      color: '#f8fafc',
                    }}
                  >
                    <div
                      style={{
                        height: 52,
                        borderRadius: 6,
                        background: '#020617',
                        border: '1px solid rgba(148,163,184,0.2)',
                        display: 'flex',
                        padding: 4,
                        gap: 4,
                        marginBottom: 8,
                      }}
                    >
                      <div
                        style={{
                          width: '20%',
                          borderRadius: 3,
                          background: 'linear-gradient(180deg, rgba(244,63,94,0.65), rgba(56,189,248,0.45))',
                        }}
                      />
                      <div
                        style={{
                          flex: 1,
                          borderRadius: 3,
                          background: 'rgba(244,63,94,0.16)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: 9,
                          color: '#fda4af',
                        }}
                      >
                        CENTER MV
                      </div>
                      <div
                        style={{
                          width: '20%',
                          borderRadius: 3,
                          background: 'linear-gradient(180deg, rgba(56,189,248,0.65), rgba(226,232,240,0.45))',
                        }}
                      />
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700 }}>
                      <Columns2 size={14} color="#f43f5e" /> 雙側夾中間影片
                    </div>
                    <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                      正中無遮擋 MV＋左右對稱按鍵
                    </div>
                  </button>
                </div>
              </div>

              {/* 關卡血條難度選擇器（支援關門挑戰模式） */}
              <div
                style={{
                  padding: 12,
                  borderRadius: 14,
                  background: 'rgba(7,11,22,0.72)',
                  border: `1px solid ${
                    settings.gaugeMode === 'survival' || settings.gaugeMode === 'ex-hard'
                      ? 'rgba(244,63,94,0.52)'
                      : 'rgba(56,189,248,0.2)'
                  }`,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 8,
                    gap: 8,
                  }}
                >
                  <span style={{ fontSize: 12, color: '#cbd5e1', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Flame size={14} color={settings.gaugeMode === 'survival' || settings.gaugeMode === 'ex-hard' ? '#fb7185' : '#38bdf8'} />
                    關卡難度規則（套用於全曲目）
                  </span>
                  {(settings.gaugeMode === 'survival' || settings.gaugeMode === 'ex-hard') && (
                    <span className="badge" style={{ background: 'rgba(244,63,94,0.24)', color: '#fda4af' }}>
                      <ShieldAlert size={11} /> 失誤過多強制關門
                    </span>
                  )}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
                  {(
                    [
                      ['practice-nofail', '練習觀影', '不關門', '#34d399'],
                      ['bm98-normal', 'BM98標準', '80%過關', '#38bdf8'],
                      ['survival', 'SURVIVAL', `${settings.survivalMissLimit}失誤關門`, '#fb923c'],
                      ['ex-hard', 'EX-HARD', '歸零關門', '#f43f5e'],
                    ] as [GaugeMode, string, string, string][]
                  ).map(([mode, title, sub, accent]) => {
                    const active = settings.gaugeMode === mode;
                    return (
                      <button
                        key={mode}
                        onClick={() => onUpdateSettings({ ...settings, gaugeMode: mode })}
                        style={{
                          padding: '7px 5px',
                          borderRadius: 9,
                          border: `1.5px solid ${active ? accent : 'rgba(148,163,184,0.2)'}`,
                          background: active ? `${accent}22` : 'rgba(15,23,42,0.68)',
                          boxShadow: active ? `0 0 14px ${accent}33` : 'none',
                          color: active ? '#fff' : '#94a3b8',
                          cursor: 'pointer',
                          textAlign: 'center',
                          transition: 'all 0.14s ease',
                        }}
                      >
                        <div className="font-display" style={{ fontSize: 10.5, fontWeight: 700, color: active ? accent : '#cbd5e1' }}>
                          {title}
                        </div>
                        <div style={{ fontSize: 10, marginTop: 2, opacity: 0.9 }}>{sub}</div>
                      </button>
                    );
                  })}
                </div>

                {settings.gaugeMode === 'survival' && (
                  <div
                    style={{
                      marginTop: 9,
                      paddingTop: 8,
                      borderTop: '1px solid rgba(148,163,184,0.14)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <span style={{ fontSize: 11, color: '#fed7aa' }}>容許 MISS 次數（BAD/POOR 扣 1）：</span>
                    <div className="pill-toggle">
                      {[5, 10, 15, 20].map((lim) => (
                        <button
                          key={lim}
                          style={{ padding: '3px 8px', fontSize: 11 }}
                          className={settings.survivalMissLimit === lim ? 'active-pink' : ''}
                          onClick={() => onUpdateSettings({ ...settings, survivalMissLimit: lim })}
                        >
                          {lim}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 快捷流速與鍵位提醒 */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                    <span style={{ color: '#94a3b8' }}>下落流速 (Hi-Speed)</span>
                    <strong className="font-display" style={{ color: '#22d3ee' }}>
                      {settings.hiSpeed.toFixed(1)}x
                    </strong>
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

                <div
                  style={{
                    fontSize: 12,
                    color: '#94a3b8',
                    background: 'rgba(15,23,42,0.6)',
                    padding: '8px 12px',
                    borderRadius: 10,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    flexWrap: 'wrap',
                  }}
                >
                  <span>當前按鍵 ({activeChart.keyMode.toUpperCase()})：</span>
                  <span className="font-display" style={{ color: '#e2e8f0', fontSize: 11 }}>
                    {activeChart.keyMode === '5k+s'
                      ? settings.keyBindings['5k+s'].lanes.map(formatKeyCode).join(' / ')
                      : settings.keyBindings['4k'].lanes.map(formatKeyCode).join(' / ')}
                  </span>
                </div>
              </div>

              {/* 啟動按鈕列 */}
              <div style={{ display: 'flex', gap: 10 }}>
                <button
                  className="neon-btn neon-btn-ghost"
                  style={{ flex: 0.7 }}
                  onClick={() => onOpenEditor(activeChart)}
                >
                  <Edit3 size={16} /> 編輯譜面
                </button>
                <button
                  className="neon-btn neon-btn-primary"
                  style={{ flex: 1.5, padding: '14px 20px', fontSize: 16 }}
                  onClick={() => {
                    sharedAudioEngine.unlockForMobile();
                    onSelectPlay(activeChart);
                  }}
                >
                  <Play size={18} fill="#fff" /> START GAME // 開始打歌
                </button>
              </div>
            </>
          ) : null}
        </section>
      </main>

      {/* 匯入本機 MP4 / MP3 後的自動造譜彈窗 */}
      {pendingMedia && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 50,
            background: 'rgba(2, 6, 23, 0.8)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
          }}
        >
          <div
            className="glass-panel"
            style={{ width: 460, borderRadius: 18, padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}
          >
            <div className="font-display" style={{ fontSize: 20, color: '#22d3ee' }}>
              IMPORT LOCAL MEDIA // 匯入影片與音樂
            </div>
            <div style={{ fontSize: 13, color: '#cbd5e1' }}>
              已載入：<strong>{pendingMedia.title}</strong>
              {pendingMedia.videoFile ? '（含影片畫面）' : '（純音訊，將自動配對動態背景）'}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <label style={{ fontSize: 12 }}>
                <div style={{ color: '#94a3b8', marginBottom: 4 }}>按鍵模式</div>
                <select
                  value={autoKeyMode}
                  onChange={(e) => setAutoKeyMode(e.target.value as KeyMode)}
                  style={{
                    width: '100%',
                    padding: 8,
                    borderRadius: 8,
                    background: '#0f172a',
                    color: '#fff',
                    border: '1px solid rgba(148,163,184,0.3)',
                  }}
                >
                  <option value="5k+s">經典 BM98 (5K + 轉盤)</option>
                  <option value="4k">現代休閒 (4K)</option>
                </select>
              </label>

              <label style={{ fontSize: 12 }}>
                <div style={{ color: '#94a3b8', marginBottom: 4 }}>自動造譜難度</div>
                <select
                  value={autoDiff}
                  onChange={(e) => setAutoDiff(e.target.value as DifficultyName)}
                  style={{
                    width: '100%',
                    padding: 8,
                    borderRadius: 8,
                    background: '#0f172a',
                    color: '#fff',
                    border: '1px solid rgba(148,163,184,0.3)',
                  }}
                >
                  <option value="EASY">EASY (輕鬆入門)</option>
                  <option value="NORMAL">NORMAL (標準節奏)</option>
                  <option value="HARD">HARD (進階挑戰)</option>
                  <option value="ANOTHER">ANOTHER (高密魔鬼)</option>
                </select>
              </label>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button
                className="neon-btn neon-btn-primary"
                onClick={() => void handleConfirmAutoChart(false)}
              >
                <Sparkles size={16} /> 自動分析節拍並立即遊玩
              </button>
              <button
                className="neon-btn"
                onClick={() => void handleConfirmAutoChart(true)}
              >
                <Edit3 size={16} /> 生成草稿並開啟譜面編輯器
              </button>
              <button
                className="neon-btn neon-btn-ghost"
                onClick={() => setPendingMedia(null)}
              >
                取消
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 新增自訂 YouTube 曲目彈窗 */}
      {ytModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 55,
            background: 'rgba(2, 6, 23, 0.82)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
          }}
          onClick={() => setYtModalOpen(false)}
        >
          <div
            className="glass-panel"
            style={{ width: 470, borderRadius: 18, padding: 24, display: 'flex', flexDirection: 'column', gap: 14 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Youtube size={22} color="#ef4444" />
              <span className="font-display" style={{ fontSize: 18, color: '#f8fafc' }}>
                ADD YOUTUBE TRACK // 收錄 YouTube 歌曲
              </span>
            </div>
            <label style={{ fontSize: 12 }}>
              <div style={{ color: '#94a3b8', marginBottom: 4 }}>YouTube 影片網址或 ID</div>
              <input
                placeholder="https://www.youtube.com/watch?v=..."
                value={ytUrlInput}
                onChange={(e) => setYtUrlInput(e.target.value)}
                style={{
                  width: '100%',
                  padding: '9px 10px',
                  borderRadius: 8,
                  background: '#0f172a',
                  color: '#fff',
                  border: '1px solid rgba(148,163,184,0.32)',
                }}
              />
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: '1.6fr 0.8fr', gap: 10 }}>
              <label style={{ fontSize: 12 }}>
                <div style={{ color: '#94a3b8', marginBottom: 4 }}>歌名（留空將自動抓取）</div>
                <input
                  placeholder="可選填歌名"
                  value={ytTitleInput}
                  onChange={(e) => setYtTitleInput(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: '#0f172a',
                    color: '#fff',
                    border: '1px solid rgba(148,163,184,0.32)',
                  }}
                />
              </label>
              <label style={{ fontSize: 12 }}>
                <div style={{ color: '#94a3b8', marginBottom: 4 }}>BPM 節奏</div>
                <input
                  type="number"
                  min={60}
                  max={260}
                  value={ytBpmInput}
                  onChange={(e) => setYtBpmInput(Math.max(60, Number(e.target.value) || 140))}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: '#0f172a',
                    color: '#fff',
                    border: '1px solid rgba(148,163,184,0.32)',
                  }}
                />
              </label>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <label style={{ fontSize: 12 }}>
                <div style={{ color: '#94a3b8', marginBottom: 4 }}>按鍵模式</div>
                <select
                  value={ytModeInput}
                  onChange={(e) => setYtModeInput(e.target.value as KeyMode)}
                  style={{
                    width: '100%',
                    padding: 8,
                    borderRadius: 8,
                    background: '#0f172a',
                    color: '#fff',
                    border: '1px solid rgba(148,163,184,0.3)',
                  }}
                >
                  <option value="5k+s">經典 BM98 (5K + 空白鍵轉盤)</option>
                  <option value="4k">現代休閒 (4K)</option>
                </select>
              </label>
              <label style={{ fontSize: 12 }}>
                <div style={{ color: '#94a3b8', marginBottom: 4 }}>譜面難度</div>
                <select
                  value={ytDiffInput}
                  onChange={(e) => setYtDiffInput(e.target.value as DifficultyName)}
                  style={{
                    width: '100%',
                    padding: 8,
                    borderRadius: 8,
                    background: '#0f172a',
                    color: '#fff',
                    border: '1px solid rgba(148,163,184,0.3)',
                  }}
                >
                  <option value="EASY">EASY</option>
                  <option value="NORMAL">NORMAL</option>
                  <option value="HARD">HARD</option>
                  <option value="ANOTHER">ANOTHER</option>
                </select>
              </label>
            </div>

            <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
              <button
                className="neon-btn neon-btn-ghost"
                style={{ flex: 1 }}
                onClick={() => setYtModalOpen(false)}
              >
                取消
              </button>
              <button
                className="neon-btn neon-btn-primary"
                style={{ flex: 1.5 }}
                onClick={async () => {
                  const vid = extractYouTubeVideoId(ytUrlInput);
                  if (!vid) {
                    showToast('請輸入有效的 YouTube 影片網址或 11 碼影片 ID');
                    return;
                  }
                  let resolvedTitle = ytTitleInput.trim();
                  let resolvedArtist = 'YOUTUBE MV';
                  if (!resolvedTitle) {
                    try {
                      const res = await fetch(
                        `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${vid}&format=json`
                      );
                      if (res.ok) {
                        const data = (await res.json()) as { title?: string; author_name?: string };
                        resolvedTitle = data.title || `YouTube (${vid})`;
                        resolvedArtist = data.author_name || resolvedArtist;
                      }
                    } catch {
                      resolvedTitle = `YouTube (${vid})`;
                    }
                  }
                  const created = createCustomYouTubeChart({
                    videoId: vid,
                    title: resolvedTitle || `YouTube (${vid})`,
                    artist: resolvedArtist,
                    bpm: ytBpmInput,
                    keyMode: ytModeInput,
                    difficulty: ytDiffInput,
                  });
                  onAddCharts([created]);
                  setSelectedId(created.id);
                  setFilter('youtube');
                  setYtModalOpen(false);
                  setYtUrlInput('');
                  setYtTitleInput('');
                  showToast(`已收錄 YouTube 曲目「${created.title}」！`);
                }}
              >
                <Sparkles size={15} /> 加入歌單並產生譜面
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 忙碌中遮罩 */}
      {importBusy && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 70,
            background: 'rgba(2,6,23,0.84)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
          }}
        >
          <div className="font-display animate-pulse-glow" style={{ fontSize: 22, color: '#22d3ee' }}>
            ANALYZING AUDIO...
          </div>
          <div style={{ fontSize: 14, color: '#94a3b8' }}>{importBusy}</div>
        </div>
      )}

      {/* 底部提示 Toast */}
      {toast && (
        <div
          style={{
            position: 'fixed',
            bottom: 24,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 80,
            padding: '10px 20px',
            borderRadius: 99,
            background: 'rgba(14, 165, 233, 0.92)',
            color: '#fff',
            fontWeight: 700,
            fontSize: 13,
            boxShadow: '0 8px 28px rgba(14,165,233,0.45)',
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
};
