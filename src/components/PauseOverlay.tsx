import React from 'react';
import { Columns2, Eye, EyeOff, PanelLeft, Play, RotateCcw, Sliders, Volume2, VolumeX, XCircle, Zap } from 'lucide-react';
import { clampSuddenPlusRatio, computeEffectiveApproachMs } from '../engine/ChartModifiers';
import { clampPatternOpacity } from '../engine/ThemePresets';
import type { PulseChart } from '../types/chart';
import type { HarmonicInstrument, PlayerSettings } from '../types/game';
import { AppearanceStudio } from './AppearanceStudio';

export interface LiveTimingDiagLike {
  canAutoApply: boolean;
  meanMs: number;
  suggestedOffsetMs: number;
}

interface PauseOverlayProps {
  chart: PulseChart;
  settings: PlayerSettings;
  isYouTube: boolean;
  isOnline?: boolean;
  isOnlineTwoPlayer?: boolean;
  chartOffsetMs: number;
  trackHeightPx: number;
  liveTimingDiag: LiveTimingDiagLike | null;
  onUpdateSettings: (next: PlayerSettings) => void;
  onSwitchLayout: (mode: PlayerSettings['layoutMode']) => void;
  onScratchSideChange: (side: PlayerSettings['scratchSide']) => void;
  onChartOffsetChange: (nextOffset: number) => void;
  onResume: () => void;
  onRestart: () => void;
  onExit: () => void;
}

export const PauseOverlay: React.FC<PauseOverlayProps> = ({
  chart,
  settings,
  isYouTube,
  isOnline = false,
  isOnlineTwoPlayer = false,
  chartOffsetMs,
  trackHeightPx,
  liveTimingDiag,
  onUpdateSettings,
  onSwitchLayout,
  onScratchSideChange,
  onChartOffsetChange,
  onResume,
  onRestart,
  onExit,
}) => {
  return (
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
          width: 'min(420px, 92vw)',
          maxHeight: '90dvh',
          overflowY: 'auto',
          borderRadius: 18,
          padding: 20,
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        <div className="font-display" style={{ fontSize: 22, textAlign: 'center', color: '#22d3ee' }}>
          PAUSED
        </div>

        <AppearanceStudio settings={settings} keyMode={chart.keyMode} onChange={onUpdateSettings} />

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '6px 10px',
            borderRadius: 10,
            background: 'rgba(15,23,42,0.7)',
            border: '1px solid rgba(148,163,184,0.2)',
          }}
        >
          <span style={{ fontSize: 12, color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: 6 }}>
            {settings.hideVideo ? <EyeOff size={14} color="#fb7185" /> : <Eye size={14} color="#38bdf8" />}
            隱藏影片（專注打歌模式，不斷音）
          </span>
          <button
            className={`neon-btn ${settings.hideVideo ? 'neon-btn-primary' : 'neon-btn-ghost'}`}
            style={{ padding: '4px 12px', fontSize: 11 }}
            onClick={() => onUpdateSettings({ ...settings, hideVideo: !settings.hideVideo })}
          >
            {settings.hideVideo ? '已隱藏' : '顯示中'}
          </button>
        </div>

        {isOnlineTwoPlayer && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '6px 10px',
              borderRadius: 10,
              background: 'rgba(6, 78, 59, 0.25)',
              border: '1px solid rgba(52, 211, 153, 0.4)',
            }}
          >
            <span style={{ fontSize: 12, color: '#d1fae5', display: 'flex', alignItems: 'center', gap: 6 }}>
              {settings.showOnlineOpponentView ? <Eye size={14} color="#34d399" /> : <EyeOff size={14} color="#94a3b8" />}
              對手即時畫面（原版清晰模式）
            </span>
            <button
              className={`neon-btn ${settings.showOnlineOpponentView ? 'neon-btn-primary' : 'neon-btn-ghost'}`}
              style={{ padding: '4px 12px', fontSize: 11 }}
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  showOnlineOpponentView: !settings.showOnlineOpponentView,
                })
              }
            >
              {settings.showOnlineOpponentView ? '顯示中' : '已隱藏'}
            </button>
          </div>
        )}

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '6px 10px',
            borderRadius: 10,
            background: 'rgba(15,23,42,0.7)',
            border: '1px solid rgba(148,163,184,0.2)',
          }}
        >
          <span style={{ fontSize: 12, color: '#e2e8f0' }}>
            即時誤差條（FAST / SLOW Timing Bar）
          </span>
          <button
            className={`neon-btn ${settings.showTimingBar !== false ? 'neon-btn-primary' : 'neon-btn-ghost'}`}
            style={{ padding: '4px 12px', fontSize: 11 }}
            onClick={() =>
              onUpdateSettings({ ...settings, showTimingBar: settings.showTimingBar === false })
            }
          >
            {settings.showTimingBar !== false ? '顯示中' : '已關閉'}
          </button>
        </div>

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            padding: '8px 10px',
            borderRadius: 10,
            background: 'rgba(15,23,42,0.7)',
            border: '1px solid rgba(56,189,248,0.24)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: 12, color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: 6 }}>
              {settings.enableHitsound ? (
                <Volume2 size={14} color="#34d399" />
              ) : (
                <VolumeX size={14} color="#fb7185" />
              )}
              打擊與和聲鍵音（立即生效）
            </span>
            <button
              type="button"
              className={`neon-btn ${settings.enableHitsound ? 'neon-btn-primary' : 'neon-btn-ghost'}`}
              style={{ padding: '4px 12px', fontSize: 11 }}
              onClick={() =>
                onUpdateSettings({ ...settings, enableHitsound: !settings.enableHitsound })
              }
            >
              {settings.enableHitsound ? '鍵音 ON' : '完全靜音'}
            </button>
          </div>
          {chart.sourceType !== 'bms' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 5 }}>
              {(
                [
                  ['off', '預設電子', '#94a3b8'],
                  ['piano', '鋼琴', '#38bdf8'],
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
                      padding: '5px 4px',
                      borderRadius: 7,
                      border: `1.5px solid ${active ? accent : 'rgba(148,163,184,0.2)'}`,
                      background: active ? `${accent}26` : 'rgba(15,23,42,0.75)',
                      color: active ? '#fff' : '#94a3b8',
                      opacity: settings.enableHitsound ? 1 : 0.55,
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '6px 10px',
            borderRadius: 10,
            background: 'rgba(15,23,42,0.7)',
            border: '1px solid rgba(250,204,21,0.28)',
          }}
        >
          <span style={{ fontSize: 12, color: '#e2e8f0' }}>
            FEVER 連擊倍率（x2～x5，重開生效）
          </span>
          <button
            className={`neon-btn ${settings.feverEnabled !== false ? 'neon-btn-primary' : 'neon-btn-ghost'}`}
            style={{ padding: '4px 12px', fontSize: 11 }}
            onClick={() =>
              onUpdateSettings({ ...settings, feverEnabled: settings.feverEnabled === false })
            }
          >
            {settings.feverEnabled !== false ? 'ON' : 'OFF'}
          </button>
        </div>

        <div>
          <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 6 }}>即時切換畫面佈局</div>
          <div className="pill-toggle" style={{ width: '100%' }}>
            <button
              style={{ flex: 1, justifyContent: 'center' }}
              className={settings.layoutMode === 'classic-left' ? 'active' : ''}
              onClick={() => onSwitchLayout('classic-left')}
            >
              <PanelLeft size={14} /> BM98 單側軌道
            </button>
            <button
              style={{ flex: 1, justifyContent: 'center' }}
              className={settings.layoutMode === 'split-center' ? 'active-pink' : ''}
              onClick={() => onSwitchLayout('split-center')}
            >
              <Columns2 size={14} /> 雙側夾中間影片
            </button>
          </div>
        </div>

        <div>
          <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 6 }}>軌道風格與版面寬度</div>
          <div className="pill-toggle" style={{ width: '100%' }}>
            {(
              [
                ['auto', '自動適配'],
                ['bm98-classic', 'BM98 緊湊'],
                ['touch-wide', '觸控寬鍵'],
              ] as const
            ).map(([styleVal, label]) => (
              <button
                key={styleVal}
                style={{ flex: 1, justifyContent: 'center', fontSize: 11.5 }}
                className={settings.trackStyle === styleVal ? 'active' : ''}
                onClick={() => onUpdateSettings({ ...settings, trackStyle: styleVal })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {chart.keyMode === '5k+s' && (
          <div>
            <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 6 }}>轉盤位置 (5K+S)</div>
            <div className="pill-toggle" style={{ width: '100%' }}>
              <button
                style={{ flex: 1, justifyContent: 'center', fontSize: 11.5 }}
                className={settings.scratchSide === 'right' ? 'active' : ''}
                onClick={() => onScratchSideChange('right')}
              >
                右側（BM98 原味）
              </button>
              <button
                style={{ flex: 1, justifyContent: 'center', fontSize: 11.5 }}
                className={settings.scratchSide === 'left' ? 'active-pink' : ''}
                onClick={() => onScratchSideChange('left')}
              >
                左側（IIDX）
              </button>
            </div>
          </div>
        )}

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
            onChange={(e) => onUpdateSettings({ ...settings, hiSpeed: parseFloat(e.target.value) })}
          />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, marginBottom: 4 }}>
              <span>軌道不透明度</span>
              <strong>{Math.round(settings.laneOpacity * 100)}%</strong>
            </div>
            <input
              type="range"
              className="slider-neon"
              min={35}
              max={96}
              step={1}
              value={Math.round(settings.laneOpacity * 100)}
              onChange={(e) =>
                onUpdateSettings({ ...settings, laneOpacity: parseInt(e.target.value, 10) / 100 })
              }
            />
          </div>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, marginBottom: 4 }}>
              <span>花紋濃度</span>
              <strong>{Math.round(clampPatternOpacity(settings.lanePatternOpacity) * 100)}%</strong>
            </div>
            <input
              type="range"
              className="slider-neon"
              min={0}
              max={100}
              step={5}
              value={Math.round(clampPatternOpacity(settings.lanePatternOpacity) * 100)}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  lanePatternOpacity: clampPatternOpacity(parseInt(e.target.value, 10) / 100),
                })
              }
            />
          </div>
        </div>

        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
            <span style={{ color: '#86efac', fontWeight: 700 }}>
              BM98 SUDDEN+ 軌道簾幕（熱鍵 [ / ]）
            </span>
            <strong className="font-display" style={{ color: '#4ade80' }}>
              {Math.round(clampSuddenPlusRatio(settings.suddenPlusRatio) * 100)}% •{' '}
              {computeEffectiveApproachMs(
                trackHeightPx,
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
              onUpdateSettings({
                ...settings,
                suddenPlusRatio: clampSuddenPlusRatio(parseInt(e.target.value, 10) / 100),
              })
            }
          />
          <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
            {[0, 0.2, 0.35, 0.5].map((ratio) => {
              const active = Math.abs(clampSuddenPlusRatio(settings.suddenPlusRatio) - ratio) < 0.01;
              return (
                <button
                  key={ratio}
                  type="button"
                  className={`neon-btn ${active ? 'neon-btn-primary' : 'neon-btn-ghost'}`}
                  style={{ flex: 1, padding: '4px 0', fontSize: 11, justifyContent: 'center' }}
                  onClick={() => onUpdateSettings({ ...settings, suddenPlusRatio: ratio })}
                >
                  {ratio === 0 ? 'OFF' : `${Math.round(ratio * 100)}%`}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
            <span>按鍵 / 軌道寬度</span>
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
            onChange={(e) =>
              onUpdateSettings({ ...settings, laneWidthScale: parseFloat(e.target.value) })
            }
          />
        </div>

        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
            <span>🎧 耳機 / 音畫延遲補償 (Audio Offset)</span>
            <strong className="font-display" style={{ color: '#facc15' }}>
              {settings.offsetMs >= 0 ? `+${settings.offsetMs}` : settings.offsetMs} ms
            </strong>
          </div>
          <input
            type="range"
            className="slider-neon"
            min={-300}
            max={500}
            step={2}
            value={settings.offsetMs}
            onChange={(e) => onUpdateSettings({ ...settings, offsetMs: parseInt(e.target.value, 10) })}
          />
          <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
            {[-25, -5, 0, 5, 25].map((delta) => (
              <button
                key={delta}
                className="neon-btn neon-btn-ghost"
                style={{ flex: 1, padding: '4px 0', fontSize: 11, justifyContent: 'center' }}
                onClick={() => {
                  const next = delta === 0 ? 0 : Math.max(-300, Math.min(500, settings.offsetMs + delta));
                  onUpdateSettings({ ...settings, offsetMs: next });
                }}
              >
                {delta === 0 ? '歸零' : delta > 0 ? `+${delta}` : `${delta}`}
              </button>
            ))}
          </div>
          <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 4 }}>
            戴藍牙耳機一直出現 SLOW 請往 +ms 調；一直出現 FAST 請往 -ms 調
          </div>
          {liveTimingDiag?.canAutoApply && (
            <button
              type="button"
              className="neon-btn neon-btn-primary"
              style={{
                width: '100%',
                marginTop: 8,
                padding: '8px 12px',
                fontSize: 12,
                justifyContent: 'center',
                gap: 6,
                background:
                  settings.offsetMs === liveTimingDiag.suggestedOffsetMs
                    ? 'rgba(16, 185, 129, 0.25)'
                    : undefined,
                borderColor:
                  settings.offsetMs === liveTimingDiag.suggestedOffsetMs
                    ? 'rgba(52, 211, 153, 0.7)'
                    : undefined,
              }}
              onClick={() => onUpdateSettings({ ...settings, offsetMs: liveTimingDiag.suggestedOffsetMs })}
            >
              <Zap size={14} />
              {settings.offsetMs === liveTimingDiag.suggestedOffsetMs
                ? `✓ 已補償至 ${
                    liveTimingDiag.suggestedOffsetMs >= 0
                      ? `+${liveTimingDiag.suggestedOffsetMs}`
                      : liveTimingDiag.suggestedOffsetMs
                  }ms`
                : `⚡ 本局平均${liveTimingDiag.meanMs > 0 ? '偏慢' : '偏早'} ${Math.round(
                    Math.abs(liveTimingDiag.meanMs)
                  )}ms → 一鍵補償至 ${
                    liveTimingDiag.suggestedOffsetMs >= 0
                      ? `+${liveTimingDiag.suggestedOffsetMs}`
                      : liveTimingDiag.suggestedOffsetMs
                  }ms`}
            </button>
          )}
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
              min={-2000}
              max={5000}
              step={10}
              value={chartOffsetMs}
              onChange={(e) => onChartOffsetChange(parseInt(e.target.value, 10))}
            />
            <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
              {[-50, -10, 10, 50].map((delta) => (
                <button
                  key={delta}
                  className="neon-btn neon-btn-ghost"
                  style={{ flex: 1, padding: '4px 0', fontSize: 11 }}
                  onClick={() => onChartOffsetChange(Math.max(-2000, Math.min(5000, chartOffsetMs + delta)))}
                >
                  {delta > 0 ? `+${delta}ms` : `${delta}ms`}
                </button>
              ))}
            </div>
            <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 4 }}>
              音符比鋼琴早掉請按 +ms；音符比鋼琴晚掉請按 -ms（自動記住）
            </div>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
          <button className="neon-btn neon-btn-primary" onClick={onResume}>
            <Play size={16} /> 繼續遊玩
          </button>
          {!isOnline && (
            <button className="neon-btn" onClick={onRestart}>
              <RotateCcw size={16} /> 重新開始本曲 (R)
            </button>
          )}
          <button className="neon-btn neon-btn-ghost" onClick={onExit}>
            <XCircle size={16} /> {isOnline ? '放棄並返回房間' : '返回選歌大廳'}
          </button>
        </div>
      </div>
    </div>
  );
};
