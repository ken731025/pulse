import React, { useRef, useState } from 'react';
import { Sparkles, Upload, X, Youtube, Check } from 'lucide-react';
import { extractYouTubeVideoId } from '../audio/YouTubeTracks';
import { generateSmartSongKit, type SmartSongKitResult } from '../engine/SmartSongKit';
import type { KeyMode, PulseChart } from '../types/chart';
import type { PlayerSettings } from '../types/game';

interface SmartSongKitModalProps {
  activeChart?: PulseChart | null;
  settings: PlayerSettings;
  onApplyKit: (charts: PulseChart[], nextSettings: PlayerSettings, toastMsg: string) => void;
  onClose: () => void;
}

const PROMPT_CHIPS = [
  '賽博深夜電音超炸',
  '夜櫻鋼琴治癒慢歌',
  '黃金殿堂史詩王戰',
  '極光幻夢星空旋律',
  '復古蒸汽浪潮夕陽',
  '像素街機 8-bit 暴擊',
];

export const SmartSongKitModal: React.FC<SmartSongKitModalProps> = ({
  activeChart,
  settings,
  onApplyKit,
  onClose,
}) => {
  const [prompt, setPrompt] = useState('賽博深夜電音超炸');
  const [title, setTitle] = useState(activeChart?.title ?? '');
  const [urlInput, setUrlInput] = useState('');
  const [bpm, setBpm] = useState(activeChart?.bpm ?? 142);
  const [keyMode, setKeyMode] = useState<KeyMode>(settings.keyMode);
  const [busy, setBusy] = useState(false);
  const [pcmState, setPcmState] = useState<{ data: Float32Array; sampleRate: number; durationMs: number; name: string } | null>(null);
  const [result, setResult] = useState<SmartSongKitResult | null>(null);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleAudioPick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const buf = await file.arrayBuffer();
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const decoded = await ctx.decodeAudioData(buf);
      const data = decoded.getChannelData(0).slice();
      const sr = decoded.sampleRate;
      const durationMs = Math.round(decoded.duration * 1000);
      await ctx.close().catch(() => {});
      setPcmState({ data, sampleRate: sr, durationMs, name: file.name });
      if (!title.trim()) {
        setTitle(file.name.replace(/\.[^.]+$/, ''));
      }
    } catch {
      setError('音檔解碼失敗，請改用 .mp3 / .wav / .ogg 檔案或直接貼上 YouTube 連結');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerate = () => {
    setError('');
    const ytId = urlInput.trim() ? extractYouTubeVideoId(urlInput.trim()) : null;
    if (urlInput.trim() && !ytId) {
      setError('YouTube 網址格式不正確，請貼上包含 watch?v= 或 youtu.be/ 的連結');
      return;
    }
    const kit = generateSmartSongKit({
      prompt: prompt.trim(),
      title: title.trim() || activeChart?.title || (ytId ? `YouTube ${ytId}` : '2027 AI Song Kit'),
      bpm,
      durationMs: pcmState?.durationMs ?? activeChart?.durationMs ?? 125_000,
      keyMode,
      youtubeVideoId: ytId ?? undefined,
      sourceChart: !ytId && !pcmState ? activeChart ?? undefined : undefined,
      pcmData: pcmState?.data,
      sampleRate: pcmState?.sampleRate,
    });
    setResult(kit);
  };

  const handleApply = () => {
    if (!result) return;
    const p = result.preset;
    const nextSettings: PlayerSettings = {
      ...settings,
      noteSkin: p.noteSkin,
      laneSkin: p.laneSkin,
      hitEffect: p.hitEffect,
      hitIntensity: p.hitIntensity,
      laneOpacity: p.laneOpacity ?? settings.laneOpacity,
      lanePatternOpacity: p.lanePatternOpacity ?? settings.lanePatternOpacity,
    };
    onApplyKit(
      result.charts,
      nextSettings,
      `已套用「${result.kitName}」並新增 4 張難度譜面（含 DROP HIT）！`
    );
    onClose();
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 80,
        background: 'rgba(2,6,23,0.78)',
        backdropFilter: 'blur(8px)',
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
          width: 'min(640px, 100%)',
          maxHeight: '90vh',
          overflowY: 'auto',
          borderRadius: 18,
          padding: 20,
          border: '1px solid rgba(56,189,248,0.35)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Sparkles size={22} color="#38bdf8" />
            <div>
              <h2 className="font-display" style={{ margin: 0, fontSize: 18, letterSpacing: 1 }}>
                AI 一句話歌曲套裝生成器
              </h2>
              <div style={{ fontSize: 12, color: '#94a3b8' }}>
                自動配對皮膚套裝、BGA 主題、四階譜面（EASY～MASTER）與 DROP HIT
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="關閉"
            style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: 6 }}
          >
            <X size={20} />
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <label style={{ fontSize: 12, color: '#cbd5e1', fontWeight: 700, display: 'block', marginBottom: 6 }}>
              一句話形容想要的氛圍
            </label>
            <input
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="例如：賽博深夜電音超炸、櫻花鋼琴治癒慢歌…"
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: 10,
                border: '1px solid rgba(148,163,184,0.3)',
                background: 'rgba(15,23,42,0.85)',
                color: '#f8fafc',
                fontSize: 14,
              }}
            />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
              {PROMPT_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setPrompt(chip)}
                  style={{
                    fontSize: 11,
                    padding: '4px 10px',
                    borderRadius: 999,
                    border: `1px solid ${prompt === chip ? '#38bdf8' : 'rgba(148,163,184,0.28)'}`,
                    background: prompt === chip ? 'rgba(56,189,248,0.2)' : 'rgba(15,23,42,0.6)',
                    color: '#e2e8f0',
                    cursor: 'pointer',
                  }}
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px 120px', gap: 8 }}>
            <div>
              <label style={{ fontSize: 11, color: '#94a3b8', display: 'block', marginBottom: 4 }}>曲名</label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={activeChart?.title || '輸入曲名'}
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  borderRadius: 8,
                  border: '1px solid rgba(148,163,184,0.28)',
                  background: 'rgba(15,23,42,0.85)',
                  color: '#f8fafc',
                  fontSize: 13,
                }}
              />
            </div>
            <div>
              <label style={{ fontSize: 11, color: '#94a3b8', display: 'block', marginBottom: 4 }}>BPM</label>
              <input
                type="number"
                min={60}
                max={240}
                value={bpm}
                onChange={(e) => setBpm(Number(e.target.value) || 140)}
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  borderRadius: 8,
                  border: '1px solid rgba(148,163,184,0.28)',
                  background: 'rgba(15,23,42,0.85)',
                  color: '#f8fafc',
                  fontSize: 13,
                }}
              />
            </div>
            <div>
              <label style={{ fontSize: 11, color: '#94a3b8', display: 'block', marginBottom: 4 }}>按鍵模式</label>
              <select
                value={keyMode}
                onChange={(e) => setKeyMode(e.target.value as KeyMode)}
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  borderRadius: 8,
                  border: '1px solid rgba(148,163,184,0.28)',
                  background: 'rgba(15,23,42,0.85)',
                  color: '#f8fafc',
                  fontSize: 13,
                }}
              >
                <option value="5k+s">5K+S</option>
                <option value="4k">4K</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8, alignItems: 'end' }}>
            <div>
              <label style={{ fontSize: 11, color: '#94a3b8', display: 'flex', alignItems: 'center', gap: 5, marginBottom: 4 }}>
                <Youtube size={13} color="#fb7185" /> YouTube 連結（選填）
              </label>
              <input
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://youtu.be/...（留空則套用目前曲目或產生獨立譜）"
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  borderRadius: 8,
                  border: '1px solid rgba(148,163,184,0.28)',
                  background: 'rgba(15,23,42,0.85)',
                  color: '#f8fafc',
                  fontSize: 13,
                }}
              />
            </div>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={busy}
              style={{
                padding: '8px 12px',
                borderRadius: 8,
                border: '1px solid rgba(56,189,248,0.4)',
                background: 'rgba(15,23,42,0.8)',
                color: '#7dd3fc',
                cursor: 'pointer',
                fontSize: 12,
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                height: 35,
              }}
            >
              <Upload size={14} /> {pcmState ? '已載入音檔' : '上傳音檔偵測副歌'}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="audio/*"
              hidden
              onChange={(e) => void handleAudioPick(e.target.files?.[0])}
            />
          </div>

          {pcmState && (
            <div style={{ fontSize: 11, color: '#34d399' }}>
              已解析音訊「{pcmState.name}」（{Math.round(pcmState.durationMs / 1000)} 秒）— 生成時會自動分析真實起音與副歌能量爆發點。
            </div>
          )}
          {error && <div style={{ fontSize: 12, color: '#fb7185' }}>{error}</div>}

          <button
            type="button"
            className="neon-btn neon-btn-primary"
            onClick={handleGenerate}
            style={{
              padding: '11px 16px',
              borderRadius: 12,
              fontSize: 14,
              fontWeight: 800,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
            }}
          >
            <Sparkles size={16} /> 立即生成專屬套裝與四階譜面
          </button>

          {result && (
            <div
              style={{
                padding: 14,
                borderRadius: 14,
                background: 'rgba(15,23,42,0.85)',
                border: `1.5px solid ${result.accentColor}`,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                <div style={{ fontWeight: 800, fontSize: 15, color: result.accentColor }}>
                  {result.kitName} • {result.moodTag}
                </div>
                <span className="badge" style={{ background: 'rgba(255,255,255,0.08)', color: '#e2e8f0' }}>
                  {result.bpm} BPM • {result.preset.name}
                </span>
              </div>
              <div style={{ fontSize: 12, color: '#cbd5e1', lineHeight: 1.5 }}>{result.summary}</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
                {result.charts.map((c) => (
                  <div
                    key={c.id}
                    style={{
                      padding: '8px 6px',
                      borderRadius: 8,
                      background: 'rgba(2,6,23,0.7)',
                      border: '1px solid rgba(148,163,184,0.2)',
                      textAlign: 'center',
                    }}
                  >
                    <div style={{ fontSize: 10, color: '#94a3b8' }}>{c.difficulty}</div>
                    <div className="font-display" style={{ fontSize: 14, fontWeight: 800, color: result.accentColor }}>
                      LV.{c.level}
                    </div>
                    <div style={{ fontSize: 10, color: '#cbd5e1' }}>{c.notes.length} 鍵</div>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={handleApply}
                style={{
                  padding: '10px 14px',
                  borderRadius: 10,
                  border: 'none',
                  background: result.accentColor,
                  color: '#020617',
                  fontWeight: 900,
                  fontSize: 13,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <Check size={16} /> 套用整組皮膚主題並加入 4 張譜面
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
