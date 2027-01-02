import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bomb,
  Columns2,
  Disc3,
  Edit3,
  Eye,
  EyeOff,
  Film,
  Flame,
  FolderOpen,
  Ghost,
  Headphones,
  Minus,
  Music2,
  PanelLeft,
  Play,
  Plus,
  Settings,
  Shield,
  ShieldAlert,
  Sparkles,
  Swords,
  Trophy,
  Upload,
  Users,
  X,
  Youtube,
} from 'lucide-react';
import { sharedAudioEngine } from '../audio/AudioEngine';
import { generateChartFromAudioBuffer } from '../audio/AutoChartGenerator';
import { createCustomYouTubeChart, extractYouTubeVideoId } from '../audio/YouTubeTracks';
import {
  clampSuddenPlusRatio,
  computeEffectiveApproachMs,
  formatActiveModBadges,
} from '../engine/ChartModifiers';
import { TurntableController } from '../input/TurntableController';
import {
  extractFilesFromDataTransfer,
  inspectImportedFiles,
  type ImportedMediaBundle,
} from '../parsers/MediaLoader';
import type { GhostChallengePayload } from '../social/ShareCodec';
import type { DifficultyName, KeyMode, LayoutMode, PulseChart } from '../types/chart';
import {
  formatKeyCode,
  type BestRecord,
  type GaugeMode,
  type HarmonicInstrument,
  type LaneMod,
  type PartyMode,
  type PlayerSettings,
} from '../types/game';
import { AppearanceStudio } from './AppearanceStudio';

export interface MysteryDisplayInfo {
  chartId: string;
  sender: string;
  revealed: boolean;
}

interface SongSelectProps {
  charts: PulseChart[];
  records: Record<string, BestRecord>;
  settings: PlayerSettings;
  onUpdateSettings: (next: PlayerSettings) => void;
  onSelectPlay: (chart: PulseChart) => void;
  onOpenEditor: (chart: PulseChart) => void;
  onAddCharts: (newCharts: PulseChart[]) => void;
  onOpenSettings: () => void;
  onOpenOffsetCalibrator?: () => void;
  onOpenOnline?: () => void;
  onOpenSmartKit?: () => void;
  onOpenDanSeason?: () => void;
  onOpenYearReview?: () => void;
  equippedTitle?: string;
  onlineActive?: boolean;
  activeGhost?: GhostChallengePayload | null;
  onAcceptGhost?: (ghost: GhostChallengePayload) => void;
  onDismissGhost?: () => void;
  mysteryInfo?: MysteryDisplayInfo | null;
  externalSelectedId?: string;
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
  onOpenOffsetCalibrator,
  onOpenOnline,
  onOpenSmartKit,
  onOpenDanSeason,
  onOpenYearReview,
  equippedTitle,
  onlineActive = false,
  activeGhost,
  onAcceptGhost,
  onDismissGhost,
  mysteryInfo,
  externalSelectedId,
}) => {
  const [filter, setFilter] = useState<CategoryFilter>('all');
  const [selectedId, setSelectedId] = useState<string>(externalSelectedId || charts[0]?.id || '');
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

  useEffect(() => {
    if (externalSelectedId) {
      setSelectedId(externalSelectedId);
      setFilter('all');
    }
  }, [externalSelectedId]);

  const isMaskedMystery = (c?: PulseChart | null): boolean =>
    Boolean(c && mysteryInfo && !mysteryInfo.revealed && mysteryInfo.chartId === c.id);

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
              <span className="font-display song-select-brand-sub" style={{ fontSize: 11, color: '#94a3b8' }}>
                BM98 TRIBUTE // VIDEO RHYTHM ENGINE
              </span>
            </div>
          </div>
        </div>

        <div className="song-select-actions">
          <button
            className="neon-btn neon-btn-ghost"
            style={{ padding: '8px 14px', fontSize: 13, borderColor: 'rgba(239,68,68,0.45)', color: '#fecaca' }}
            onClick={() => setYtModalOpen(true)}
          >
            <Youtube size={15} color="#ef4444" /> 新增 YouTube
          </button>
          <button
            className="neon-btn neon-btn-ghost"
            style={{ padding: '8px 14px', fontSize: 13 }}
            onClick={() => fileInputRef.current?.click()}
          >
            <Film size={15} /> 匯入 MP4/MP3
          </button>
          <button
            className="neon-btn neon-btn-ghost"
            style={{ padding: '8px 14px', fontSize: 13 }}
            onClick={() => folderInputRef.current?.click()}
          >
            <FolderOpen size={15} /> BMS 曲包
          </button>
          <button
            className="neon-btn neon-btn-ghost"
            style={{
              padding: '8px 14px',
              fontSize: 13,
              borderColor:
                settings.offsetMs !== 0
                  ? 'rgba(250, 204, 21, 0.55)'
                  : 'rgba(56, 189, 248, 0.45)',
              color: settings.offsetMs !== 0 ? '#fde047' : '#bae6fd',
            }}
            onClick={() => onOpenOffsetCalibrator?.()}
            title="藍牙耳機延遲校正 & 測試是耳機慢半拍還是自己甩 beat"
          >
            <Headphones size={15} color={settings.offsetMs !== 0 ? '#facc15' : '#38bdf8'} />
            {settings.offsetMs !== 0
              ? ` 延遲 ${settings.offsetMs > 0 ? `+${settings.offsetMs}` : settings.offsetMs}ms`
              : ' 延遲校正'}
          </button>
          <AppearanceStudio compact settings={settings} keyMode={activeChart?.keyMode} onChange={onUpdateSettings} />
          {onOpenSmartKit && (
            <button
              type="button"
              className="neon-btn neon-btn-ghost"
              style={{ padding: '8px 12px', fontSize: 13, borderColor: 'rgba(56,189,248,0.5)', color: '#7dd3fc' }}
              onClick={onOpenSmartKit}
              title="AI 一句話貼歌 → 自動配主題套裝、四階譜面與 DROP HIT"
            >
              <Sparkles size={15} /> AI 套裝
            </button>
          )}
          {onOpenDanSeason && (
            <button
              type="button"
              className="neon-btn neon-btn-ghost"
              style={{ padding: '8px 12px', fontSize: 13, borderColor: 'rgba(250,204,21,0.5)', color: '#fef08a' }}
              onClick={onOpenDanSeason}
              title={`段位認證與 2027 賽季通行證（${equippedTitle ?? 'PULSE 玩家'}）`}
            >
              <Trophy size={15} /> 段位/賽季
            </button>
          )}
          {onOpenYearReview && (
            <button
              type="button"
              className="neon-btn neon-btn-ghost"
              style={{ padding: '8px 12px', fontSize: 13, borderColor: 'rgba(232,121,249,0.5)', color: '#f5d0fe' }}
              onClick={onOpenYearReview}
              title="2027 年度回顧雷達圖 & 1080×1920 限動海報"
            >
              <Shield size={15} /> 2027 回顧
            </button>
          )}
          <button
            type="button"
            className="neon-btn neon-btn-ghost"
            style={{
              padding: '8px 12px',
              fontSize: 13,
              borderColor: settings.bossModeEnabled ? '#fb7185' : 'rgba(251,113,133,0.35)',
              background: settings.bossModeEnabled ? 'rgba(244,63,94,0.25)' : undefined,
              color: settings.bossModeEnabled ? '#ffe4e6' : '#fda4af',
            }}
            onClick={() => onUpdateSettings({ ...settings, bossModeEnabled: !settings.bossModeEnabled })}
            title="切換 BPM 動態 BOSS 戰討伐模式（單人）"
          >
            <Swords size={15} /> {settings.bossModeEnabled ? 'BOSS 戰 ON' : 'BOSS 戰'}
          </button>
          {onOpenOnline && (
            <button
              type="button"
              className="neon-btn online-trigger-compact"
              style={{
                padding: '8px 14px',
                fontSize: 13,
                color: '#a7f3d0',
                background: onlineActive
                  ? 'linear-gradient(115deg, #05966966, #0284c748)'
                  : 'linear-gradient(115deg, #05966938, #0284c730)',
                borderColor: onlineActive ? '#34d399' : '#34d39970',
              }}
              onClick={onOpenOnline}
              title="2–8 人即時連線對戰房間"
            >
              <Users size={15} /> {onlineActive ? '房間中' : '連線對戰'}
            </button>
          )}
          <button
            className="neon-btn song-settings-button"
            style={{ padding: '8px 14px', fontSize: 13 }}
            onClick={onOpenSettings}
          >
            <Settings size={15} /> 設定
          </button>
        </div>
      </header>

      {/* #3 收到幽靈戰書頂部醒目橫幅 */}
      {activeGhost && (
        <div
          style={{
            margin: '10px 18px 0',
            padding: '10px 16px',
            borderRadius: 14,
            background:
              'linear-gradient(90deg, rgba(124,58,237,0.34), rgba(244,63,94,0.28), rgba(15,23,42,0.92))',
            border: '1.5px solid rgba(244, 114, 182, 0.72)',
            boxShadow: '0 0 28px rgba(244, 63, 94, 0.25)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            zIndex: 4,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                background: 'rgba(244, 63, 94, 0.28)',
                border: '1px solid #fb7185',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Ghost size={19} color="#fda4af" />
            </div>
            <div style={{ minWidth: 0 }}>
              <div className="font-display" style={{ fontSize: 13.5, fontWeight: 800, color: '#fff' }}>
                收到來自 {activeGhost.playerName} 的幽靈戰書！（{activeGhost.rank} • {activeGhost.score.toLocaleString()} 分）
              </div>
              <div style={{ fontSize: 12, color: '#fbcfe8', marginTop: 1 }}>
                「{activeGhost.taunt || '敢不敢來挑戰我的分數？'}」
                {!activeGhost.cleared && typeof activeGhost.failProgress === 'number'
                  ? ` • ☠️ 陣亡於 ${Math.round(activeGhost.failProgress)}%`
                  : ''}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <button
              className="neon-btn neon-btn-primary"
              style={{ padding: '7px 14px', fontSize: 12.5 }}
              onClick={() => {
                sharedAudioEngine.unlockForMobile();
                onAcceptGhost?.(activeGhost);
              }}
            >
              <Swords size={14} /> 一鍵應戰
            </button>
            <button
              className="neon-btn neon-btn-ghost"
              style={{ padding: '7px 9px' }}
              onClick={() => onDismissGhost?.()}
              title="關閉戰書橫幅"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* 主內容區：左曲目清單 + 右詳細控制與佈局預覽 */}
      <main
        className="song-select-main"
        style={{ zIndex: 2 }}
      >
        {/* 左欄：曲目篩選 + 拖曳提示 + 歌單列表 */}
        <section className="glass-panel song-list-panel">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div className="pill-toggle song-filter-pills">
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

          {/* 快捷拖曳區（窄手機螢幕自動隱藏，把空間留給歌單） */}
          <div
            className="song-dropzone"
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
          <div className="song-list-scroll">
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
                const masked = isMaskedMystery(c);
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
                            {masked
                              ? `??? [來自 ${mysteryInfo?.sender ?? '神秘人'} 的神秘挑戰]`
                              : c.title}
                          </span>
                          {masked && (
                            <span
                              className="badge"
                              style={{ background: 'rgba(244,63,94,0.28)', color: '#fda4af' }}
                            >
                              <Bomb size={10} /> 盲盒
                            </span>
                          )}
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
                          {c.dropBars && c.dropBars.length > 0 && (
                            <span
                              className="badge font-display"
                              style={{
                                background: 'rgba(250,204,21,0.2)',
                                color: '#fef08a',
                                border: '1px solid rgba(250,204,21,0.45)',
                              }}
                            >
                              ⚡ DROP HIT
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>
                          {masked
                            ? `神秘毒譜盲盒 • ${c.bpm} BPM • ${c.notes.length} Notes`
                            : `${c.artist} • ${c.bpm} BPM • ${c.notes.length} Notes`}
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
                              : c.difficulty === 'MASTER'
                              ? '#c084fc'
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

          {/* 手機 / 摺疊機合蓋窄螢幕專用：選好歌直接在歌單底部調流速、藏影並一鍵開打，免捲到底！ */}
          {activeChart && (
            <div className="mobile-quick-play-bar">
              <div className="mobile-quick-play-top">
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div
                    className="font-display"
                    style={{
                      fontSize: 12.5,
                      fontWeight: 700,
                      color: '#f8fafc',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {isMaskedMystery(activeChart) ? '??? 神秘盲盒' : activeChart.title}
                  </div>
                  <div style={{ fontSize: 11, color: '#94a3b8' }}>
                    {activeChart.difficulty} ★{activeChart.level} • {activeChart.keyMode.toUpperCase()}
                  </div>
                </div>
                <button
                  className="neon-btn neon-btn-primary"
                  style={{ padding: '8px 16px', fontSize: 13, flexShrink: 0 }}
                  onClick={() => {
                    sharedAudioEngine.unlockForMobile();
                    onSelectPlay(activeChart);
                  }}
                >
                  <Play size={14} fill="#fff" /> 立即開打
                </button>
              </div>

              <div className="mobile-quick-play-controls">
                <div className="mobile-speed-pill" aria-label="快速調整流速">
                  <span style={{ fontSize: 11, color: '#94a3b8', paddingLeft: 6, fontWeight: 700 }}>
                    流速
                  </span>
                  <button
                    type="button"
                    aria-label="降低流速"
                    onClick={() =>
                      onUpdateSettings({
                        ...settings,
                        hiSpeed: Math.max(1, Math.round((settings.hiSpeed - 0.1) * 10) / 10),
                      })
                    }
                  >
                    <Minus size={13} />
                  </button>
                  <span
                    className="font-display"
                    style={{
                      minWidth: 42,
                      textAlign: 'center',
                      fontSize: 12.5,
                      fontWeight: 700,
                      color: '#22d3ee',
                    }}
                  >
                    {settings.hiSpeed.toFixed(1)}x
                  </span>
                  <button
                    type="button"
                    aria-label="提高流速"
                    onClick={() =>
                      onUpdateSettings({
                        ...settings,
                        hiSpeed: Math.min(6, Math.round((settings.hiSpeed + 0.1) * 10) / 10),
                      })
                    }
                  >
                    <Plus size={13} />
                  </button>
                </div>

                <button
                  type="button"
                  className={`mobile-hide-video-pill${settings.hideVideo ? ' active' : ''}`}
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      hideVideo: !settings.hideVideo,
                    })
                  }
                  title="隱藏背景影片專注讀譜（不斷音）"
                >
                  {settings.hideVideo ? <EyeOff size={14} /> : <Eye size={14} />}
                  <span>{settings.hideVideo ? '藏影 ON' : '藏影'}</span>
                </button>
              </div>
            </div>
          )}
        </section>

        {/* 右欄：選中曲目卡片、雙佈局即時視覺預覽、啟動遊戲 */}
        <section className="glass-panel song-detail-panel">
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
                  {isMaskedMystery(activeChart)
                    ? `??? [來自 ${mysteryInfo?.sender ?? '神秘人'} 的神秘挑戰]`
                    : activeChart.title}
                </h2>
                <div style={{ fontSize: 14, color: '#94a3b8' }}>
                  {isMaskedMystery(activeChart)
                    ? 'MYSTERY BOMB // 按下 START GAME 瞬間揭曉真實 MV 與歌名！'
                    : activeChart.artist}
                </div>

                {isMaskedMystery(activeChart) ? (
                  <div
                    style={{
                      marginTop: 10,
                      width: '100%',
                      height: 112,
                      borderRadius: 12,
                      overflow: 'hidden',
                      position: 'relative',
                      border: '1.5px solid rgba(244,63,94,0.65)',
                      background:
                        'radial-gradient(circle at 50% 45%, rgba(244,63,94,0.34), rgba(15,23,42,0.96) 72%)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 4,
                    }}
                  >
                    <div
                      className="font-display animate-pulse-glow"
                      style={{ fontSize: 34, fontWeight: 900, color: '#fda4af', letterSpacing: '0.18em' }}
                    >
                      ???
                    </div>
                    <div style={{ fontSize: 11.5, color: '#fde68a', fontWeight: 700 }}>
                      來自 {mysteryInfo?.sender} 的神秘毒譜盲盒 • 開打才揭曉真身
                    </div>
                  </div>
                ) : (
                  activeChart.thumbnailUrl && (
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
                          flexWrap: 'wrap',
                          gap: 6,
                          padding: '8px 12px',
                        }}
                      >
                        <span
                          className="badge"
                          style={{
                            background: activeChart.youtubeVideoId
                              ? 'rgba(239,68,68,0.88)'
                              : 'rgba(14,165,233,0.88)',
                            color: '#fff',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {activeChart.youtubeVideoId ? (
                            <>
                              <Youtube size={12} /> YouTube 同步播映
                            </>
                          ) : (
                            <>
                              <Film size={12} /> BM98 原版 BGA 同步播映
                            </>
                          )}
                        </span>
                        <span style={{ fontSize: 11, color: '#cbd5e1', whiteSpace: 'nowrap' }}>
                          Offset: {activeChart.offsetMs}ms（暫停可微調）
                        </span>
                      </div>
                    </div>
                  )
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

                {/* 軌道視覺風格與轉盤位置一鍵切換 */}
                <div
                  style={{
                    marginTop: 10,
                    paddingTop: 10,
                    borderTop: '1px solid rgba(148,163,184,0.14)',
                    display: 'grid',
                    gridTemplateColumns: '1fr auto',
                    gap: 8,
                    alignItems: 'center',
                  }}
                >
                  <div>
                    <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 4 }}>
                      按鍵版面風格（電腦自動套用 BM98 緊湊窄軌）
                    </div>
                    <div className="pill-toggle" style={{ width: '100%' }}>
                      {(
                        [
                          ['auto', '自動'],
                          ['bm98-classic', 'BM98 緊湊'],
                          ['touch-wide', '觸控寬鍵'],
                        ] as const
                      ).map(([styleVal, label]) => (
                        <button
                          key={styleVal}
                          style={{ flex: 1, justifyContent: 'center', padding: '4px 6px', fontSize: 11 }}
                          className={settings.trackStyle === styleVal ? 'active' : ''}
                          onClick={() => onUpdateSettings({ ...settings, trackStyle: styleVal })}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 4 }}>5K+S 轉盤</div>
                    <div className="pill-toggle">
                      <button
                        style={{ padding: '4px 8px', fontSize: 11 }}
                        className={settings.scratchSide === 'right' ? 'active' : ''}
                        onClick={() => onUpdateSettings({ ...settings, scratchSide: 'right' })}
                      >
                        右(BM98)
                      </button>
                      <button
                        style={{ padding: '4px 8px', fontSize: 11 }}
                        className={settings.scratchSide === 'left' ? 'active-pink' : ''}
                        onClick={() => onUpdateSettings({ ...settings, scratchSide: 'left' })}
                      >
                        左(IIDX)
                      </button>
                    </div>
                  </div>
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

              {/* 🎛️ BM98 經典 MOD RACK（Random / Mirror / S-Random / Sudden+ / Auto-Scratch） */}
              {(() => {
                const curLaneMod: LaneMod = settings.laneMod ?? 'off';
                const curSudden = clampSuddenPlusRatio(settings.suddenPlusRatio);
                const curAutoScratch = Boolean(settings.autoScratch);
                const modBadges = formatActiveModBadges({
                  laneMod: curLaneMod,
                  suddenPlusRatio: curSudden,
                  autoScratch: curAutoScratch,
                });
                const hasAnyMod = modBadges.length > 0;
                const approachMs = computeEffectiveApproachMs(
                  540,
                  settings.hiSpeed,
                  settings.normalizeHiSpeed,
                  curSudden
                );

                return (
                  <div
                    style={{
                      padding: 12,
                      borderRadius: 14,
                      background: 'rgba(7,11,22,0.76)',
                      border: `1px solid ${
                        hasAnyMod ? 'rgba(74, 222, 128, 0.48)' : 'rgba(56, 189, 248, 0.22)'
                      }`,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 9,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                      <span
                        style={{
                          fontSize: 12,
                          color: '#bbf7d0',
                          fontWeight: 700,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <Disc3 size={14} color="#4ade80" />
                        BM98 經典 MOD RACK
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                        {modBadges.map((tag) => (
                          <span
                            key={tag}
                            className="badge font-display"
                            style={{
                              fontSize: 10,
                              padding: '2px 7px',
                              background: tag.startsWith('SUD+')
                                ? 'rgba(74,222,128,0.2)'
                                : tag === 'AUTO-S'
                                ? 'rgba(250,204,21,0.22)'
                                : 'rgba(168,85,247,0.24)',
                              color: tag.startsWith('SUD+')
                                ? '#4ade80'
                                : tag === 'AUTO-S'
                                ? '#fde047'
                                : '#e9d5ff',
                            }}
                          >
                            {tag}
                          </span>
                        ))}
                        {hasAnyMod && (
                          <button
                            type="button"
                            className="neon-btn neon-btn-ghost"
                            style={{ padding: '2px 7px', fontSize: 10 }}
                            onClick={() =>
                              onUpdateSettings({
                                ...settings,
                                laneMod: 'off',
                                suddenPlusRatio: 0,
                                autoScratch: false,
                              })
                            }
                          >
                            全部關閉
                          </button>
                        )}
                      </div>
                    </div>

                    {/* 軌道洗牌 / 鏡像 */}
                    <div>
                      <div style={{ fontSize: 10.5, color: '#94a3b8', marginBottom: 4 }}>
                        譜面軌道配置（5K+S 轉盤固定不動，僅重排 5 鍵）
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 5 }}>
                        {(
                          [
                            ['off', 'OFF', '原譜', '#94a3b8'],
                            ['mirror', 'MIRROR', '左右鏡像', '#38bdf8'],
                            ['random', 'RANDOM', '軌道洗牌', '#c084fc'],
                            ['s-random', 'S-RAN', '逐音亂打', '#f43f5e'],
                          ] as [LaneMod, string, string, string][]
                        ).map(([modVal, title, sub, accent]) => {
                          const active = curLaneMod === modVal;
                          return (
                            <button
                              key={modVal}
                              type="button"
                              onClick={() => onUpdateSettings({ ...settings, laneMod: modVal })}
                              style={{
                                padding: '6px 4px',
                                borderRadius: 8,
                                border: `1.5px solid ${active ? accent : 'rgba(148,163,184,0.2)'}`,
                                background: active ? `${accent}24` : 'rgba(15,23,42,0.7)',
                                color: active ? '#fff' : '#94a3b8',
                                cursor: 'pointer',
                                textAlign: 'center',
                                transition: 'all 0.14s ease',
                              }}
                            >
                              <div className="font-display" style={{ fontSize: 10.5, fontWeight: 700, color: active ? accent : '#cbd5e1' }}>
                                {title}
                              </div>
                              <div style={{ fontSize: 9.5, marginTop: 1, opacity: 0.9 }}>{sub}</div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* SUDDEN+ 上方簾幕 */}
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, marginBottom: 4 }}>
                        <span style={{ color: '#cbd5e1' }}>SUDDEN+ 上方簾幕（遊戲中熱鍵 [ / ]）</span>
                        <span className="font-display" style={{ color: '#4ade80', fontWeight: 700 }}>
                          {Math.round(curSudden * 100)}% • {approachMs}ms
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <input
                          type="range"
                          className="slider-neon"
                          style={{ flex: 1 }}
                          min={0}
                          max={65}
                          step={5}
                          value={Math.round(curSudden * 100)}
                          onChange={(e) =>
                            onUpdateSettings({
                              ...settings,
                              suddenPlusRatio: clampSuddenPlusRatio(parseInt(e.target.value, 10) / 100),
                            })
                          }
                        />
                        <div className="pill-toggle">
                          {[0, 0.25, 0.4].map((r) => (
                            <button
                              key={r}
                              type="button"
                              style={{ padding: '3px 7px', fontSize: 10 }}
                              className={Math.abs(curSudden - r) < 0.01 ? 'active' : ''}
                              onClick={() => onUpdateSettings({ ...settings, suddenPlusRatio: r })}
                            >
                              {r === 0 ? 'OFF' : `${Math.round(r * 100)}%`}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* AUTO-SCRATCH 自動轉盤 */}
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({ ...settings, autoScratch: !curAutoScratch })
                      }
                      style={{
                        padding: '7px 10px',
                        borderRadius: 9,
                        border: `1.5px solid ${curAutoScratch ? '#facc15' : 'rgba(148,163,184,0.22)'}`,
                        background: curAutoScratch
                          ? 'rgba(250, 204, 21, 0.16)'
                          : 'rgba(15, 23, 42, 0.68)',
                        color: curAutoScratch ? '#fef08a' : '#cbd5e1',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <div>
                        <div className="font-display" style={{ fontSize: 11.5, fontWeight: 700 }}>
                          AUTO-SCRATCH 自動轉盤（5K+S 專用）
                        </div>
                        <div style={{ fontSize: 10, color: curAutoScratch ? '#fde68a' : '#94a3b8', marginTop: 1 }}>
                          紅碟自動精準搓盤、專心練 5 鍵（標記為 ASSIST，不覆寫正式 PB）
                        </div>
                      </div>
                      <span
                        className="font-display"
                        style={{
                          fontSize: 11,
                          fontWeight: 800,
                          color: curAutoScratch ? '#facc15' : '#64748b',
                          flexShrink: 0,
                        }}
                      >
                        {curAutoScratch ? 'ON' : 'OFF'}
                      </span>
                    </button>
                  </div>
                );
              })()}

              {/* ✨ 驚喜玩法模式快捷區 */}
              <div
                style={{
                  padding: 12,
                  borderRadius: 14,
                  background: 'linear-gradient(135deg, rgba(15,23,42,0.82), rgba(30,27,75,0.58))',
                  border: '1px solid rgba(168, 85, 247, 0.36)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ fontSize: 12, color: '#e9d5ff', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Sparkles size={14} color="#c084fc" />
                    ✨ 驚喜玩法模式
                  </span>
                  <span style={{ fontSize: 10.5, color: '#94a3b8' }}>一鍵自由混搭</span>
                </div>

                {/* 同機派對模式 */}
                <div>
                  <div style={{ fontSize: 10.5, color: '#94a3b8', marginBottom: 4 }}>同機派對模式</div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 5 }}>
                    {(
                      [
                        ['solo', '單人', '#38bdf8'],
                        ['coop-2p', '2P協力(戰犯)', '#f472b6'],
                        ['versus-split', '2P左右PK', '#fb923c'],
                        ['tabletop-180', '平板180°', '#a855f7'],
                      ] as [PartyMode, string, string][]
                    ).map(([mode, label, accent]) => {
                      const active = settings.partyMode === mode;
                      return (
                        <button
                          key={mode}
                          onClick={() => onUpdateSettings({ ...settings, partyMode: mode })}
                          style={{
                            padding: '6px 4px',
                            borderRadius: 8,
                            border: `1.5px solid ${active ? accent : 'rgba(148,163,184,0.2)'}`,
                            background: active ? `${accent}26` : 'rgba(15,23,42,0.7)',
                            color: active ? '#fff' : '#94a3b8',
                            fontSize: 11,
                            fontWeight: 700,
                            cursor: 'pointer',
                            transition: 'all 0.14s ease',
                          }}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 和聲鍵音與總靜音開關 */}
                <div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      marginBottom: 5,
                    }}
                  >
                    <span style={{ fontSize: 10.5, color: '#94a3b8' }}>和聲鍵音合成器</span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({
                          ...settings,
                          enableHitsound: !settings.enableHitsound,
                        })
                      }
                      style={{
                        padding: '2px 9px',
                        borderRadius: 999,
                        border: `1px solid ${
                          settings.enableHitsound ? 'rgba(52,211,153,0.55)' : 'rgba(244,63,94,0.65)'
                        }`,
                        background: settings.enableHitsound
                          ? 'rgba(16,185,129,0.18)'
                          : 'rgba(244,63,94,0.22)',
                        color: settings.enableHitsound ? '#6ee7b7' : '#fda4af',
                        fontSize: 10.5,
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      {settings.enableHitsound ? '鍵音 ON' : '完全靜音'}
                    </button>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 5 }}>
                    {(
                      [
                        ['off', '預設電子', '#94a3b8'],
                        ['piano', '平台鋼琴', '#38bdf8'],
                        ['eurobeat', 'Eurobeat', '#f43f5e'],
                        ['chiptune', '8-bit', '#34d399'],
                      ] as [HarmonicInstrument, string, string][]
                    ).map(([inst, label, accent]) => {
                      const active = settings.enableHitsound && settings.harmonicInstrument === inst;
                      return (
                        <button
                          key={inst}
                          type="button"
                          onClick={() =>
                            onUpdateSettings({
                              ...settings,
                              enableHitsound: true,
                              harmonicInstrument: inst,
                            })
                          }
                          style={{
                            padding: '6px 4px',
                            borderRadius: 8,
                            border: `1.5px solid ${active ? accent : 'rgba(148,163,184,0.2)'}`,
                            background: active ? `${accent}26` : 'rgba(15,23,42,0.7)',
                            color: active ? '#fff' : '#94a3b8',
                            opacity: settings.enableHitsound ? 1 : 0.58,
                            fontSize: 11,
                            fontWeight: 700,
                            cursor: 'pointer',
                            transition: 'all 0.14s ease',
                          }}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 4 顆霓虹小開關切換 */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  {(
                    [
                      {
                        label: '1998 CRT機台',
                        active: settings.arcadeCabinetMode,
                        accent: '#facc15',
                        onToggle: () =>
                          onUpdateSettings({
                            ...settings,
                            arcadeCabinetMode: !settings.arcadeCabinetMode,
                          }),
                      },
                      {
                        label: 'MV破牆音符',
                        active: settings.mvBridgeEnabled,
                        accent: '#f472b6',
                        onToggle: () =>
                          onUpdateSettings({
                            ...settings,
                            mvBridgeEnabled: !settings.mvBridgeEnabled,
                          }),
                      },
                      {
                        label: '時間扭曲',
                        active: settings.chronoWarpEnabled,
                        accent: '#22d3ee',
                        onToggle: () =>
                          onUpdateSettings({
                            ...settings,
                            chronoWarpEnabled: !settings.chronoWarpEnabled,
                          }),
                      },
                      {
                        label: '甩機/滾輪搓盤',
                        active: settings.wheelScratchEnabled || settings.gyroScratchEnabled,
                        accent: '#34d399',
                        onToggle: async () => {
                          const currentlyOn =
                            settings.wheelScratchEnabled || settings.gyroScratchEnabled;
                          if (currentlyOn) {
                            onUpdateSettings({
                              ...settings,
                              wheelScratchEnabled: false,
                              gyroScratchEnabled: false,
                            });
                            showToast('已關閉甩機與滾輪搓盤');
                          } else {
                            const status = await TurntableController.requestGyroPermission();
                            onUpdateSettings({
                              ...settings,
                              wheelScratchEnabled: true,
                              gyroScratchEnabled: status !== 'denied',
                            });
                            showToast(
                              status === 'granted'
                                ? '已開啟甩機＋滾輪雙向搓盤（陀螺儀已授權）！'
                                : '已開啟滾輪雙向搓盤（5K+S 轉盤適用）！'
                            );
                          }
                        },
                      },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => void item.onToggle()}
                      style={{
                        padding: '7px 9px',
                        borderRadius: 9,
                        border: `1.5px solid ${item.active ? item.accent : 'rgba(148,163,184,0.22)'}`,
                        background: item.active ? `${item.accent}22` : 'rgba(15,23,42,0.68)',
                        boxShadow: item.active ? `0 0 12px ${item.accent}33` : 'none',
                        color: item.active ? '#fff' : '#94a3b8',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 6,
                        cursor: 'pointer',
                        fontSize: 11.5,
                        fontWeight: 700,
                      }}
                    >
                      <span>{item.label}</span>
                      <span
                        className="font-display"
                        style={{
                          fontSize: 9.5,
                          padding: '2px 6px',
                          borderRadius: 99,
                          background: item.active ? item.accent : 'rgba(51,65,85,0.8)',
                          color: item.active ? '#020617' : '#94a3b8',
                        }}
                      >
                        {item.active ? 'ON' : 'OFF'}
                      </span>
                    </button>
                  ))}
                </div>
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
            padding: 10,
          }}
        >
          <div
            className="glass-panel"
            style={{
              width: 'min(470px, 94vw)',
              maxHeight: '90dvh',
              overflowY: 'auto',
              borderRadius: 18,
              padding: 20,
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
            }}
          >
            <div className="font-display" style={{ fontSize: 20, color: '#22d3ee' }}>
              IMPORT LOCAL MEDIA // 匯入影片與音樂
            </div>
            <div style={{ fontSize: 13, color: '#cbd5e1', overflowWrap: 'anywhere' }}>
              已載入：<strong>{pendingMedia.title}</strong>
              {pendingMedia.videoFile ? '（含影片畫面）' : '（純音訊，將自動配對動態背景）'}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <label style={{ fontSize: 12, minWidth: 0 }}>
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

              <label style={{ fontSize: 12, minWidth: 0 }}>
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
                  <option value="MASTER">MASTER (頂級極限)</option>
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
            padding: 10,
          }}
          onClick={() => setYtModalOpen(false)}
        >
          <div
            className="glass-panel"
            style={{
              width: 'min(470px, 94vw)',
              maxHeight: '90dvh',
              overflowY: 'auto',
              borderRadius: 18,
              padding: 20,
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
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
              <label style={{ fontSize: 12, minWidth: 0 }}>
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
              <label style={{ fontSize: 12, minWidth: 0 }}>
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
              <label style={{ fontSize: 12, minWidth: 0 }}>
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
              <label style={{ fontSize: 12, minWidth: 0 }}>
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
                  <option value="MASTER">MASTER</option>
                </select>
              </label>
            </div>

            <div style={{ display: 'flex', gap: 10, marginTop: 4, flexWrap: 'wrap' }}>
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
