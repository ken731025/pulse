import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Headphones,
  Keyboard,
  RotateCcw,
  Sliders,
  Smartphone,
  Sparkles,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  clampSuddenPlusRatio,
  computeEffectiveApproachMs,
} from '../engine/ChartModifiers';
import { OFFSET_MAX_MS, OFFSET_MIN_MS } from '../engine/OffsetDiagnostics';
import { TurntableController, type GyroPermissionStatus } from '../input/TurntableController';
import {
  CLASSIC_BM98_KEY_BINDINGS,
  DEFAULT_KEY_BINDINGS_FLAT,
  DEFAULT_SETTINGS,
  formatKeyCode,
  type GaugeMode,
  type HarmonicInstrument,
  type JudgeTimingPreset,
  type LaneMod,
  type OneHandMode,
  type PartyMode,
  type PlayerSettings,
  type ScratchSide,
  type TrackStyle,
} from '../types/game';
import { AppearanceStudio } from './AppearanceStudio';
import { clampPatternOpacity } from '../engine/ThemePresets';

interface SettingsModalProps {
  settings: PlayerSettings;
  onChange: (next: PlayerSettings) => void;
  onOpenOffsetCalibrator?: () => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onChange,
  onOpenOffsetCalibrator,
  onClose,
}) => {
  const [capturingTarget, setCapturingTarget] = useState<
    | { mode: '5k+s'; index: number | 'scratchAlt' }
    | { mode: '4k'; index: number }
    | null
  >(null);

  const [gyroStatus, setGyroStatus] = useState<GyroPermissionStatus | null>(null);
  const [keyBindingsExpanded, setKeyBindingsExpanded] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth > 860 : true
  );

  useEffect(() => {
    if (!capturingTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        setCapturingTarget(null);
        return;
      }
      const next = structuredClone(settings);
      if (capturingTarget.mode === '5k+s') {
        if (capturingTarget.index === 'scratchAlt') {
          next.keyBindings['5k+s'].scratchAlt = e.code;
        } else {
          next.keyBindings['5k+s'].lanes[capturingTarget.index] = e.code;
        }
      } else {
        next.keyBindings['4k'].lanes[capturingTarget.index] = e.code;
      }
      onChange(next);
      setCapturingTarget(null);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [capturingTarget, settings, onChange]);

  const update = <K extends keyof PlayerSettings>(key: K, value: PlayerSettings[K]) => {
    onChange({ ...settings, [key]: value });
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        background: 'rgba(2, 6, 23, 0.78)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 12,
      }}
      onClick={onClose}
    >
      <div
        className="glass-panel"
        style={{
          width: 'min(820px, 100%)',
          maxHeight: '90dvh',
          borderRadius: 18,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '16px 22px',
            borderBottom: '1px solid rgba(148,163,184,0.16)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Sliders size={20} color="#22d3ee" />
            <span className="font-display" style={{ fontSize: 18, fontWeight: 700 }}>
              SYSTEM SETTINGS // 遊戲設定與鍵位
            </span>
          </div>
          <button className="neon-btn neon-btn-ghost" style={{ padding: 8 }} onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="settings-grid">
          {/* 左欄：音畫、速度、血條設定 */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#38bdf8', fontWeight: 700 }}>
              <Volume2 size={16} /> 視覺與音訊同步
            </div>

            <AppearanceStudio settings={settings} onChange={onChange} />

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '8px 10px',
                borderRadius: 10,
                background: 'rgba(15,23,42,0.7)',
                border: '1px solid rgba(148,163,184,0.2)',
                fontSize: 12.5,
              }}
            >
              <span>即時誤差條（FAST / SLOW Timing Bar）</span>
              <button
                type="button"
                className={`neon-btn ${settings.showTimingBar !== false ? 'neon-btn-primary' : 'neon-btn-ghost'}`}
                style={{ padding: '4px 12px', fontSize: 11.5 }}
                onClick={() => update('showTimingBar', settings.showTimingBar === false)}
              >
                {settings.showTimingBar !== false ? '顯示中' : '已關閉'}
              </button>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '8px 10px',
                borderRadius: 10,
                background: 'rgba(15,23,42,0.7)',
                border: '1px solid rgba(250,204,21,0.28)',
                fontSize: 12.5,
              }}
            >
              <span>FEVER 連擊倍率（x2～x5，不影響準確率）</span>
              <button
                type="button"
                className={`neon-btn ${settings.feverEnabled !== false ? 'neon-btn-primary' : 'neon-btn-ghost'}`}
                style={{ padding: '4px 12px', fontSize: 11.5 }}
                onClick={() => update('feverEnabled', settings.feverEnabled === false)}
              >
                {settings.feverEnabled !== false ? 'ON' : 'OFF'}
              </button>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 4 }}>
                <span>軌道背景花紋濃度</span>
                <strong className="font-display" style={{ color: '#67e8f9' }}>
                  {Math.round(clampPatternOpacity(settings.lanePatternOpacity) * 100)}%
                </strong>
              </div>
              <input
                type="range"
                className="slider-neon"
                min={0}
                max={100}
                step={5}
                value={Math.round(clampPatternOpacity(settings.lanePatternOpacity) * 100)}
                onChange={(e) =>
                  update('lanePatternOpacity', clampPatternOpacity(parseInt(e.target.value, 10) / 100))
                }
              />
            </div>

            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, marginBottom: 6 }}>
                <User size={14} color="#facc15" />
                <span>玩家暱稱（用於毒舌街機收據 & 幽靈戰書）</span>
              </div>
              <input
                type="text"
                maxLength={20}
                value={settings.playerName}
                placeholder="PLAYER"
                onChange={(e) => update('playerName', e.target.value)}
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: '#0f172a',
                  border: '1px solid rgba(250,204,21,0.35)',
                  color: '#f8fafc',
                  fontSize: 13,
                }}
              />
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 6 }}>
                <span>下落流速 (Hi-Speed)</span>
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
                onChange={(e) => update('hiSpeed', parseFloat(e.target.value))}
              />
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 6 }}>
                <span>耳機 / 音畫延遲補償 (Audio Offset)</span>
                <strong className="font-display" style={{ color: '#facc15' }}>
                  {settings.offsetMs >= 0 ? `+${settings.offsetMs}` : settings.offsetMs} ms
                </strong>
              </div>
              <input
                type="range"
                className="slider-neon"
                min={OFFSET_MIN_MS}
                max={OFFSET_MAX_MS}
                step={2}
                value={settings.offsetMs}
                onChange={(e) => update('offsetMs', parseInt(e.target.value, 10))}
              />
              <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                {onOpenOffsetCalibrator && (
                  <button
                    className="neon-btn neon-btn-primary"
                    style={{ padding: '6px 12px', fontSize: 12 }}
                    onClick={onOpenOffsetCalibrator}
                  >
                    <Headphones size={14} /> 開啟藍牙 / 延遲校正實驗室
                  </button>
                )}
                {settings.offsetMs !== 0 && (
                  <button
                    className="neon-btn neon-btn-ghost"
                    style={{ padding: '5px 10px', fontSize: 12 }}
                    onClick={() => update('offsetMs', 0)}
                  >
                    歸零 (0ms)
                  </button>
                )}
              </div>
              <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>
                支援 -300 ~ +500ms（AirPods / 藍牙耳機常見 +150 ~ +300ms）
              </div>
              {settings.offsetMs >= 120 && settings.enableHitsound && (
                <div
                  style={{
                    marginTop: 8,
                    padding: '9px 11px',
                    borderRadius: 10,
                    background: 'rgba(250, 204, 21, 0.1)',
                    border: '1px solid rgba(250, 204, 21, 0.45)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ fontSize: 11.5, color: '#fde68a', lineHeight: 1.4 }}>
                    偵測到較高音訊延遲（+{settings.offsetMs}ms）：建議關閉即時打擊音，避免藍牙回音割裂手感。
                  </div>
                  <button
                    type="button"
                    className="neon-btn"
                    style={{
                      padding: '6px 10px',
                      fontSize: 12,
                      borderColor: 'rgba(250, 204, 21, 0.65)',
                      background: 'linear-gradient(135deg, rgba(250,204,21,0.24), rgba(245,158,11,0.14))',
                      color: '#fef08a',
                      justifyContent: 'flex-start',
                    }}
                    onClick={() => update('enableHitsound', false)}
                  >
                    <VolumeX size={14} /> 🎧 藍牙零回音保護：一鍵靜音即時打擊音
                  </button>
                </div>
              )}
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 6 }}>
                <span>主音量 (Master Volume)</span>
                <span>{Math.round(settings.masterVolume * 100)}%</span>
              </div>
              <input
                type="range"
                className="slider-neon"
                min={0}
                max={1}
                step={0.05}
                value={settings.masterVolume}
                onChange={(e) => update('masterVolume', parseFloat(e.target.value))}
              />
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 6 }}>
                <span>按鍵打擊音效音量</span>
                <span>{Math.round(settings.hitsoundVolume * 100)}%</span>
              </div>
              <input
                type="range"
                className="slider-neon"
                min={0}
                max={1}
                step={0.05}
                value={settings.hitsoundVolume}
                onChange={(e) => update('hitsoundVolume', parseFloat(e.target.value))}
              />
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 6 }}>
                <span>中間影片亮度 (Video Brightness)</span>
                <span>{Math.round(settings.videoBrightness * 100)}%</span>
              </div>
              <input
                type="range"
                className="slider-neon"
                min={0.25}
                max={1}
                step={0.05}
                value={settings.videoBrightness}
                onChange={(e) => update('videoBrightness', parseFloat(e.target.value))}
              />
            </div>

            <div>
              <div style={{ fontSize: 13, marginBottom: 6 }}>軌道視覺風格 (Track Style)</div>
              <div className="pill-toggle" style={{ width: '100%' }}>
                {(
                  [
                    ['auto', '自動適配'],
                    ['bm98-classic', 'BM98 經典緊湊'],
                    ['touch-wide', '觸控寬鍵'],
                  ] as [TrackStyle, string][]
                ).map(([styleVal, label]) => (
                  <button
                    key={styleVal}
                    style={{ flex: 1, justifyContent: 'center', fontSize: 12 }}
                    className={settings.trackStyle === styleVal ? 'active' : ''}
                    onClick={() => update('trackStyle', styleVal)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>
                自動模式：電腦自動啟用 BM98 窄軌＋錯位琴鍵，iPhone／平板觸控自動保留寬鍵。
              </div>
            </div>

            <div>
              <div style={{ fontSize: 13, marginBottom: 6 }}>5K+S 轉盤位置 (Scratch Side)</div>
              <div className="pill-toggle" style={{ width: '100%' }}>
                {(
                  [
                    ['right', '右側轉盤（經典 BM98 原味）'],
                    ['left', '左側轉盤（IIDX 風格）'],
                  ] as [ScratchSide, string][]
                ).map(([sideVal, label]) => (
                  <button
                    key={sideVal}
                    style={{ flex: 1, justifyContent: 'center', fontSize: 12 }}
                    className={
                      settings.scratchSide === sideVal
                        ? sideVal === 'right'
                          ? 'active'
                          : 'active-pink'
                        : ''
                    }
                    onClick={() => update('scratchSide', sideVal)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 6 }}>
                <span>按鍵 / 軌道寬度 (Track Width)</span>
                <strong className="font-display" style={{ color: '#22d3ee' }}>
                  {Math.round((settings.laneWidthScale ?? 1) * 100)}%
                </strong>
              </div>
              <input
                type="range"
                className="slider-neon"
                min={0.7}
                max={1.4}
                step={0.05}
                value={settings.laneWidthScale ?? 1}
                onChange={(e) => update('laneWidthScale', parseFloat(e.target.value))}
              />
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 6 }}>
                <span>軌道背板不透明度</span>
                <span>{Math.round(settings.laneOpacity * 100)}%</span>
              </div>
              <input
                type="range"
                className="slider-neon"
                min={0.35}
                max={0.95}
                step={0.05}
                value={settings.laneOpacity}
                onChange={(e) => update('laneOpacity', parseFloat(e.target.value))}
              />
            </div>

            <div>
              <div style={{ fontSize: 13, marginBottom: 6 }}>點擊判定寬鬆度 (Timing Window)</div>
              <select
                value={settings.judgePreset}
                onChange={(e) => update('judgePreset', e.target.value as JudgeTimingPreset)}
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: '#0f172a',
                  border: '1px solid rgba(148,163,184,0.3)',
                  color: '#f8fafc',
                }}
              >
                <option value="relaxed">黃金平衡（±35ms PERFECT，預設推薦）</option>
                <option value="arcade">經典街機嚴格（±22ms PERFECT）</option>
              </select>
            </div>

            <div>
              <div style={{ fontSize: 13, marginBottom: 6 }}>關卡血條難度 (Gauge Mode)</div>
              <select
                value={settings.gaugeMode}
                onChange={(e) => update('gaugeMode', e.target.value as GaugeMode)}
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: '#0f172a',
                  border: '1px solid rgba(148,163,184,0.3)',
                  color: '#f8fafc',
                }}
              >
                <option value="practice-nofail">輕鬆觀影練習（不會關門，自在欣賞影片）</option>
                <option value="bm98-normal">BM98 經典（20%起步，曲終達 80% 過關）</option>
                <option value="survival">SURVIVAL 關門（失誤達上限立即關閉曲目！）</option>
                <option value="ex-hard">EX-HARD 地獄紅血條（100%起步，歸零立即關門！）</option>
              </select>

              {settings.gaugeMode === 'survival' && (
                <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ fontSize: 12, color: '#fda4af' }}>容許失誤上限 (BAD + POOR)</span>
                  <div className="pill-toggle">
                    {[5, 10, 15, 20].map((lim) => (
                      <button
                        key={lim}
                        className={settings.survivalMissLimit === lim ? 'active-pink' : ''}
                        style={{ padding: '4px 9px', fontSize: 11 }}
                        onClick={() => update('survivalMissLimit', lim)}
                      >
                        {lim}次
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* 🎛️ BM98 經典 Mod Rack */}
            <div
              style={{
                padding: 12,
                borderRadius: 12,
                background: 'rgba(15, 23, 42, 0.76)',
                border: '1px solid rgba(74, 222, 128, 0.34)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ color: '#4ade80', fontWeight: 700, fontSize: 13 }}>
                🎛️ BM98 經典 MOD RACK
              </div>

              <div>
                <div style={{ fontSize: 12, color: '#cbd5e1', marginBottom: 6 }}>譜面軌道改裝 (Lane Mod)</div>
                <div className="pill-toggle" style={{ width: '100%' }}>
                  {(
                    [
                      ['off', 'OFF'],
                      ['mirror', 'MIRROR'],
                      ['random', 'RANDOM'],
                      ['s-random', 'S-RAN'],
                    ] as [LaneMod, string][]
                  ).map(([modVal, label]) => (
                    <button
                      key={modVal}
                      type="button"
                      style={{ flex: 1, justifyContent: 'center', fontSize: 11.5 }}
                      className={(settings.laneMod ?? 'off') === modVal ? 'active' : ''}
                      onClick={() => update('laneMod', modVal)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>
                  MIRROR 左右鏡像、RANDOM 全曲軌道洗牌、S-RAN 逐音符防撞軌亂打（5K+S 轉盤固定不動）。
                </div>
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 4 }}>
                  <span>SUDDEN+ 上方簾幕遮蔽（熱鍵 [ / ]）</span>
                  <strong className="font-display" style={{ color: '#4ade80' }}>
                    {Math.round(clampSuddenPlusRatio(settings.suddenPlusRatio) * 100)}% •{' '}
                    {computeEffectiveApproachMs(
                      540,
                      settings.hiSpeed,
                      settings.normalizeHiSpeed,
                      settings.suddenPlusRatio
                    )}
                    ms
                  </strong>
                </div>
                <input
                  type="range"
                  className="slider-neon"
                  min={0}
                  max={65}
                  step={5}
                  value={Math.round(clampSuddenPlusRatio(settings.suddenPlusRatio) * 100)}
                  onChange={(e) =>
                    update('suddenPlusRatio', clampSuddenPlusRatio(parseInt(e.target.value, 10) / 100))
                  }
                />
              </div>

              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer', fontSize: 12.5 }}>
                <input
                  type="checkbox"
                  style={{ marginTop: 2 }}
                  checked={Boolean(settings.autoScratch)}
                  onChange={(e) => update('autoScratch', e.target.checked)}
                />
                <span>
                  <strong style={{ color: '#fef08a' }}>AUTO-SCRATCH 自動轉盤（5K+S 專用）</strong>
                  <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                    自動精準搓盤、專注 5 鍵練習（結算標記 ASSIST 且不覆寫正式最佳紀錄）。
                  </div>
                </span>
              </label>
            </div>

            <div style={{ display: 'flex', gap: 16, fontSize: 13, flexWrap: 'wrap' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={settings.hideVideo}
                  onChange={(e) => update('hideVideo', e.target.checked)}
                />
                隱藏背景影片（專注打歌）
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={settings.enableHitsound}
                  onChange={(e) => update('enableHitsound', e.target.checked)}
                />
                啟用電子打擊音
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={settings.showFastSlow}
                  onChange={(e) => update('showFastSlow', e.target.checked)}
                />
                顯示 FAST / SLOW
              </label>
            </div>

            {/* 📱 手機與觸控體驗設定區 */}
            <div
              style={{
                padding: 12,
                borderRadius: 12,
                background: 'rgba(15, 23, 42, 0.76)',
                border: '1px solid rgba(34, 211, 238, 0.34)',
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#22d3ee', fontWeight: 700, fontSize: 13 }}>
                <Smartphone size={15} /> 📱 手機與觸控體驗
              </div>

              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer', fontSize: 12.5 }}>
                <input
                  type="checkbox"
                  style={{ marginTop: 2 }}
                  checked={settings.normalizeHiSpeed ?? true}
                  onChange={(e) => update('normalizeHiSpeed', e.target.checked)}
                />
                <span>
                  <strong style={{ color: '#e2e8f0' }}>跨螢幕恆定流速 (Normalize Hi-Speed)</strong>
                  <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                    直向、橫向或摺疊機切換時維持一致視讀反應時間，不暴衝也不過慢。
                  </div>
                </span>
              </label>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 4 }}>
                  <span>判定線高度抬升 (Judge Line Lift)</span>
                  <strong className="font-display" style={{ color: '#22d3ee' }}>
                    {settings.judgeLineOffsetPx ?? 0} px
                  </strong>
                </div>
                <input
                  type="range"
                  className="slider-neon"
                  min={0}
                  max={90}
                  step={2}
                  value={settings.judgeLineOffsetPx ?? 0}
                  onChange={(e) => update('judgeLineOffsetPx', parseInt(e.target.value, 10))}
                />
                <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                  將判定線向上抬升 0 ~ 90px，底部留出更舒適的拇指與手掌緩衝區。
                </div>
              </div>

              <div>
                <div style={{ fontSize: 12.5, marginBottom: 6 }}>直向單手通勤模式</div>
                <div className="pill-toggle" style={{ width: '100%' }}>
                  {(
                    [
                      ['off', '關閉'],
                      ['left', '靠左'],
                      ['right', '靠右'],
                    ] as [OneHandMode, string][]
                  ).map(([modeVal, label]) => (
                    <button
                      key={modeVal}
                      type="button"
                      style={{ flex: 1, justifyContent: 'center', fontSize: 12 }}
                      className={(settings.oneHandMode ?? 'off') === modeVal ? 'active' : ''}
                      onClick={() => update('oneHandMode', modeVal)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>
                  直向遊玩時收窄軌道並貼齊左／右單側，單手大拇指即可輕鬆通關。
                </div>
              </div>

              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer', fontSize: 12.5 }}>
                <input
                  type="checkbox"
                  style={{ marginTop: 2 }}
                  checked={settings.hapticsEnabled ?? true}
                  onChange={(e) => update('hapticsEnabled', e.target.checked)}
                />
                <span>
                  <strong style={{ color: '#e2e8f0' }}>觸覺微震回饋 (Haptics)</strong>
                  <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                    觸控命中、搓盤與失誤時提供細膩震動（不支援震動的裝置自動靜默）。
                  </div>
                </span>
              </label>
            </div>

            {/* 驚喜玩法與互動開關 */}
            <div
              style={{
                padding: 12,
                borderRadius: 12,
                background: 'rgba(15, 23, 42, 0.72)',
                border: '1px solid rgba(244, 63, 94, 0.28)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#fda4af', fontWeight: 700, fontSize: 13 }}>
                <Sparkles size={15} /> 驚喜玩法與感測控制
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <label style={{ fontSize: 12 }}>
                  <div style={{ color: '#94a3b8', marginBottom: 4 }}>同機派對模式</div>
                  <select
                    value={settings.partyMode}
                    onChange={(e) => update('partyMode', e.target.value as PartyMode)}
                    style={{
                      width: '100%',
                      padding: '6px 8px',
                      borderRadius: 8,
                      background: '#0f172a',
                      border: '1px solid rgba(148,163,184,0.3)',
                      color: '#f8fafc',
                      fontSize: 12,
                    }}
                  >
                    <option value="solo">單人遊玩</option>
                    <option value="coop-2p">2P 協力（結算揪戰犯）</option>
                    <option value="versus-split">2P 左右分割 4K PK</option>
                    <option value="tabletop-180">平板 180° 上下對坐</option>
                  </select>
                </label>

                <label style={{ fontSize: 12 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                      marginBottom: 4,
                    }}
                  >
                    <span style={{ color: '#94a3b8' }}>和聲鍵音合成器</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        update('enableHitsound', !settings.enableHitsound);
                      }}
                      style={{
                        padding: '1px 8px',
                        borderRadius: 999,
                        border: `1px solid ${
                          settings.enableHitsound ? 'rgba(52,211,153,0.55)' : 'rgba(244,63,94,0.65)'
                        }`,
                        background: settings.enableHitsound
                          ? 'rgba(16,185,129,0.18)'
                          : 'rgba(244,63,94,0.22)',
                        color: settings.enableHitsound ? '#6ee7b7' : '#fda4af',
                        fontSize: 10.5,
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {settings.enableHitsound ? '鍵音 ON' : '已完全靜音'}
                    </button>
                  </div>
                  <select
                    value={settings.harmonicInstrument}
                    onChange={(e) =>
                      onChange({
                        ...settings,
                        enableHitsound: true,
                        harmonicInstrument: e.target.value as HarmonicInstrument,
                      })
                    }
                    style={{
                      width: '100%',
                      padding: '6px 8px',
                      borderRadius: 8,
                      background: '#0f172a',
                      border: '1px solid rgba(148,163,184,0.3)',
                      color: settings.enableHitsound ? '#f8fafc' : '#64748b',
                      fontSize: 12,
                    }}
                  >
                    <option value="off">預設電子打擊音</option>
                    <option value="piano">平台鋼琴 (Grand Piano)</option>
                    <option value="eurobeat">90s Eurobeat Synth</option>
                    <option value="chiptune">復古 8-bit Chiptune</option>
                  </select>
                </label>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 7, fontSize: 12.5 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={settings.arcadeCabinetMode}
                    onChange={(e) => update('arcadeCabinetMode', e.target.checked)}
                  />
                  1998 投幣 CRT 機台模式（含掃描線與失誤 VHS 雜訊）
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={settings.mvBridgeEnabled}
                    onChange={(e) => update('mvBridgeEnabled', e.target.checked)}
                  />
                  MV 破牆音符（雙側夾影片時跨螢幕飛越重拍）
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={settings.chronoWarpEnabled}
                    onChange={(e) => update('chronoWarpEnabled', e.target.checked)}
                  />
                  時間扭曲雙刃劍（Q 鍵 0.75x 子彈時間 / E 鍵 1.25x 超頻暴走）
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={settings.wheelScratchEnabled}
                    onChange={(e) => update('wheelScratchEnabled', e.target.checked)}
                  />
                  滑鼠滾輪雙向 DJ 搓盤（5K+S 適用）
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={settings.gyroScratchEnabled}
                    onChange={async (e) => {
                      const nextVal = e.target.checked;
                      update('gyroScratchEnabled', nextVal);
                      if (nextVal) {
                        const st = await TurntableController.requestGyroPermission();
                        setGyroStatus(st);
                      }
                    }}
                  />
                  手機甩機陀螺儀搓盤（iPhone / 行動裝置）
                </label>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', paddingTop: 2 }}>
                <button
                  type="button"
                  className="neon-btn neon-btn-ghost"
                  style={{ padding: '5px 10px', fontSize: 11.5 }}
                  onClick={async () => {
                    const st = await TurntableController.requestGyroPermission();
                    setGyroStatus(st);
                    if (st === 'granted') {
                      update('gyroScratchEnabled', true);
                    }
                  }}
                >
                  <Smartphone size={13} /> 請求 iOS 陀螺儀授權
                </button>
                {gyroStatus && (
                  <span
                    style={{
                      fontSize: 11,
                      color:
                        gyroStatus === 'granted'
                          ? '#34d399'
                          : gyroStatus === 'denied'
                          ? '#fb7185'
                          : '#94a3b8',
                    }}
                  >
                    {gyroStatus === 'granted'
                      ? '已取得陀螺儀授權！'
                      : gyroStatus === 'denied'
                      ? '權限遭拒，請於瀏覽器設定開啟動作感測'
                      : '此瀏覽器不需額外授權或不支援陀螺儀'}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* 右欄：按鍵自訂 */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#f43f5e', fontWeight: 700 }}>
                <Keyboard size={16} /> 鍵盤按鍵綁定
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                {keyBindingsExpanded && (
                  <>
                    <button
                      type="button"
                      className="neon-btn neon-btn-ghost"
                      style={{ padding: '4px 9px', fontSize: 11 }}
                      onClick={() => update('keyBindings', DEFAULT_KEY_BINDINGS_FLAT)}
                    >
                      平排預設
                    </button>
                    <button
                      type="button"
                      className="neon-btn neon-btn-ghost"
                      style={{ padding: '4px 9px', fontSize: 11 }}
                      onClick={() => update('keyBindings', CLASSIC_BM98_KEY_BINDINGS)}
                    >
                      BM98 經典 (ZSXDC)
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="neon-btn neon-btn-ghost"
                  style={{ padding: '5px 10px', fontSize: 11.5 }}
                  onClick={() => {
                    if (keyBindingsExpanded) setCapturingTarget(null);
                    setKeyBindingsExpanded((prev) => !prev);
                  }}
                >
                  {keyBindingsExpanded ? (
                    <>
                      <ChevronUp size={14} /> 收合鍵位
                    </>
                  ) : (
                    <>
                      <ChevronDown size={14} /> 展開鍵位
                    </>
                  )}
                </button>
              </div>
            </div>

            {capturingTarget && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: 'rgba(244, 63, 94, 0.16)',
                  border: '1.5px solid rgba(244, 63, 94, 0.72)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  flexWrap: 'wrap',
                }}
              >
                <span style={{ fontSize: 12.5, color: '#ffe4e6', fontWeight: 700 }}>
                  等待鍵盤按鍵輸入中…（手機無 ESC 鍵請點右側按鈕退出）
                </span>
                <button
                  type="button"
                  className="neon-btn neon-btn-primary"
                  style={{ padding: '6px 14px', fontSize: 12, flexShrink: 0 }}
                  onClick={() => setCapturingTarget(null)}
                >
                  <X size={14} /> 取消捕獲
                </button>
              </div>
            )}

            {!keyBindingsExpanded ? (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 12,
                  background: 'rgba(15, 23, 42, 0.58)',
                  border: '1px dashed rgba(148,163,184,0.28)',
                  fontSize: 12,
                  color: '#94a3b8',
                  lineHeight: 1.5,
                }}
              >
                行動裝置預設收合實體鍵盤綁定區以節省空間；若使用外接藍牙鍵盤，請點上方「展開鍵位」進行自訂。
              </div>
            ) : (
              <>
                <div
                  style={{
                    padding: 12,
                    borderRadius: 12,
                    background: 'rgba(15, 23, 42, 0.7)',
                    border: '1px solid rgba(148,163,184,0.16)',
                  }}
                >
                  <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 8 }}>
                    5K + 轉盤模式（點選按鈕後按下新鍵盤按鍵）
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                    {['SCRATCH', 'KEY 1 (白)', 'KEY 2 (藍)', 'KEY 3 (白)', 'KEY 4 (藍)', 'KEY 5 (白)'].map(
                      (label, idx) => {
                        const active =
                          capturingTarget?.mode === '5k+s' && capturingTarget.index === idx;
                        return (
                          <button
                            key={label}
                            type="button"
                            className={`neon-btn ${active ? 'neon-btn-primary' : 'neon-btn-ghost'}`}
                            style={{
                              flexDirection: 'column',
                              gap: 2,
                              padding: '8px 6px',
                              borderColor:
                                idx === 0
                                  ? 'rgba(244,63,94,0.5)'
                                  : idx === 2 || idx === 4
                                  ? 'rgba(56,189,248,0.45)'
                                  : undefined,
                            }}
                            onClick={() => setCapturingTarget({ mode: '5k+s', index: idx })}
                          >
                            <span style={{ fontSize: 10, color: '#94a3b8' }}>{label}</span>
                            <span className="font-display" style={{ fontSize: 13 }}>
                              {active
                                ? '請按按鍵...'
                                : formatKeyCode(settings.keyBindings['5k+s'].lanes[idx])}
                            </span>
                          </button>
                        );
                      }
                    )}
                  </div>

                  <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span style={{ fontSize: 12, color: '#94a3b8' }}>轉盤第二輔助鍵（方便連搓）</span>
                    <button
                      type="button"
                      className={`neon-btn ${
                        capturingTarget?.mode === '5k+s' && capturingTarget.index === 'scratchAlt'
                          ? 'neon-btn-primary'
                          : 'neon-btn-ghost'
                      }`}
                      style={{ padding: '5px 12px', fontSize: 12 }}
                      onClick={() => setCapturingTarget({ mode: '5k+s', index: 'scratchAlt' })}
                    >
                      {capturingTarget?.mode === '5k+s' && capturingTarget.index === 'scratchAlt'
                        ? '請按按鍵...'
                        : formatKeyCode(settings.keyBindings['5k+s'].scratchAlt)}
                    </button>
                  </div>
                </div>

                <div
                  style={{
                    padding: 12,
                    borderRadius: 12,
                    background: 'rgba(15, 23, 42, 0.7)',
                    border: '1px solid rgba(148,163,184,0.16)',
                  }}
                >
                  <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 8 }}>
                    4K 休閒模式（雙側佈局時左 2 軌、右 2 軌）
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                    {['左 1', '左 2', '右 1', '右 2'].map((label, idx) => {
                      const active =
                        capturingTarget?.mode === '4k' && capturingTarget.index === idx;
                      return (
                        <button
                          key={label}
                          type="button"
                          className={`neon-btn ${active ? 'neon-btn-primary' : 'neon-btn-ghost'}`}
                          style={{ flexDirection: 'column', gap: 2, padding: '8px 6px' }}
                          onClick={() => setCapturingTarget({ mode: '4k', index: idx })}
                        >
                          <span style={{ fontSize: 10, color: '#94a3b8' }}>{label}</span>
                          <span className="font-display" style={{ fontSize: 13 }}>
                            {active
                              ? '...'
                              : formatKeyCode(settings.keyBindings['4k'].lanes[idx])}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            <div style={{ marginTop: 'auto', display: 'flex', justifyContent: 'space-between', paddingTop: 6 }}>
              <button
                className="neon-btn neon-btn-ghost"
                style={{ fontSize: 12 }}
                onClick={() => onChange(DEFAULT_SETTINGS)}
              >
                <RotateCcw size={14} /> 恢復全部預設
              </button>
              <button className="neon-btn" onClick={onClose}>
                完成並套用
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
