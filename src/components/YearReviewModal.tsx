import React, { useMemo, useState } from 'react';
import { Download, Share2, Sparkles, X } from 'lucide-react';
import { DAN_COURSES, type Season2027State } from '../progression/DanAndSeason';
import { generateStoryPosterDataUrl } from '../social/StoryPosterGenerator';
import { computeYearReviewSummary, loadPlayHistory } from '../social/YearReviewStats';

interface YearReviewModalProps {
  playerName: string;
  season: Season2027State;
  onClose: () => void;
}

export const YearReviewModal: React.FC<YearReviewModalProps> = ({
  playerName,
  season,
  onClose,
}) => {
  const history = useMemo(() => loadPlayHistory(), []);
  const summary = useMemo(
    () => computeYearReviewSummary(history, season.bossWins),
    [history, season.bossWins]
  );
  const highestDan = useMemo(() => {
    for (let i = DAN_COURSES.length - 1; i >= 0; i--) {
      if (season.danRecords[DAN_COURSES[i].id]?.cleared) return DAN_COURSES[i].rankBadge;
    }
    return undefined;
  }, [season.danRecords]);

  const [posterUrl, setPosterUrl] = useState<string>('');
  const [feedback, setFeedback] = useState<string>('');

  const ensurePoster = (): string => {
    if (posterUrl) return posterUrl;
    const url = generateStoryPosterDataUrl(summary, season, {
      playerName,
      equippedTitle: season.equippedTitle,
      danLabel: highestDan,
    });
    setPosterUrl(url);
    return url;
  };

  const handleDownload = () => {
    const url = ensurePoster();
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `PULSE-2027-${(playerName || 'PLAYER').replace(/[^a-zA-Z0-9_-]/g, '')}.png`;
    a.click();
    setFeedback('已下載 1080×1920 限動海報 PNG！');
    window.setTimeout(() => setFeedback(''), 2600);
  };

  const handleShare = async () => {
    const url = ensurePoster();
    if (!url) return;
    try {
      const res = await fetch(url);
      const blob = await res.blob();
      const file = new File([blob], 'pulse-2027-review.png', { type: 'image/png' });
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          title: 'PULSE 2027 年度回顧',
          text: `我在 PULSE 2027 的節奏人格是「${summary.timingArchetype.label}」！`,
          files: [file],
        });
        return;
      }
    } catch {
      // fall back to download
    }
    handleDownload();
  };

  // Build SVG radar polygon points
  const cx = 130;
  const cy = 122;
  const r = 82;
  const polygonPoints = summary.radar
    .map((ax, i) => {
      const a = -Math.PI / 2 + (Math.PI * 2 * i) / 6;
      const dist = (ax.value / 100) * r;
      return `${cx + Math.cos(a) * dist},${cy + Math.sin(a) * dist}`;
    })
    .join(' ');

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 80,
        background: 'rgba(2,6,23,0.82)',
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
          width: 'min(740px, 100%)',
          maxHeight: '90vh',
          overflowY: 'auto',
          borderRadius: 18,
          padding: 20,
          border: '1px solid rgba(232,121,249,0.4)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Sparkles size={22} color="#e879f9" />
            <div>
              <h2 className="font-display" style={{ margin: 0, fontSize: 18 }}>
                2027 年度回顧 & 戰績雷達圖
              </h2>
              <div style={{ fontSize: 12, color: '#94a3b8' }}>
                {playerName} • {season.equippedTitle}{highestDan ? ` • ${highestDan}` : ''}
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

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16, alignItems: 'center' }}>
          {/* SVG 6-Axis Radar */}
          <div
            style={{
              padding: 14,
              borderRadius: 14,
              background: 'rgba(15,23,42,0.85)',
              border: '1px solid rgba(56,189,248,0.25)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
            }}
          >
            <svg viewBox="0 0 260 245" width="100%" style={{ maxWidth: 280 }}>
              {[0.25, 0.5, 0.75, 1].map((scale) => {
                const pts = summary.radar
                  .map((_, i) => {
                    const a = -Math.PI / 2 + (Math.PI * 2 * i) / 6;
                    return `${cx + Math.cos(a) * r * scale},${cy + Math.sin(a) * r * scale}`;
                  })
                  .join(' ');
                return (
                  <polygon
                    key={scale}
                    points={pts}
                    fill="none"
                    stroke={scale === 1 ? 'rgba(56,189,248,0.45)' : 'rgba(148,163,184,0.2)'}
                    strokeWidth={scale === 1 ? 1.5 : 1}
                  />
                );
              })}
              <polygon points={polygonPoints} fill="rgba(34,211,238,0.28)" stroke="#22d3ee" strokeWidth={2.5} />
              {summary.radar.map((ax, i) => {
                const a = -Math.PI / 2 + (Math.PI * 2 * i) / 6;
                const lx = cx + Math.cos(a) * (r + 24);
                const ly = cy + Math.sin(a) * (r + 20);
                return (
                  <g key={ax.label}>
                    <text x={lx} y={ly} textAnchor="middle" fill="#e2e8f0" fontSize={11} fontWeight={700}>
                      {ax.label}
                    </text>
                    <text x={lx} y={ly + 12} textAnchor="middle" fill="#67e8f9" fontSize={10} fontWeight={800}>
                      {ax.value}
                    </text>
                  </g>
                );
              })}
            </svg>
            <div style={{ textAlign: 'center', marginTop: 4 }}>
              <div style={{ fontSize: 11, color: '#94a3b8' }}>早／晚拍人格</div>
              <div style={{ fontSize: 17, fontWeight: 900, color: summary.timingArchetype.color }}>
                {summary.timingArchetype.label}
              </div>
              <div style={{ fontSize: 11, color: '#cbd5e1', marginTop: 2 }}>{summary.timingArchetype.desc}</div>
            </div>
          </div>

          {/* Stats + Story Poster export */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {[
                ['總遊玩', `${summary.totalPlays} 局`],
                ['擊中音符', summary.totalNotes.toLocaleString()],
                ['平均準度', `${summary.avgAccuracy.toFixed(1)}%`],
                ['最高連擊', `${summary.maxCombo}`],
                ['最高 FEVER', `x${summary.maxFeverLevel}`],
                ['BOSS 討伐', `${summary.bossWins} 勝`],
              ].map(([k, v]) => (
                <div
                  key={k}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: 'rgba(15,23,42,0.78)',
                    border: '1px solid rgba(148,163,184,0.18)',
                  }}
                >
                  <div style={{ fontSize: 10, color: '#94a3b8' }}>{k}</div>
                  <div className="font-display" style={{ fontSize: 16, fontWeight: 800, color: '#f8fafc', marginTop: 2 }}>
                    {v}
                  </div>
                </div>
              ))}
            </div>

            {summary.topSong && (
              <div
                style={{
                  padding: '9px 12px',
                  borderRadius: 10,
                  background: 'rgba(244,114,182,0.12)',
                  border: '1px solid rgba(244,114,182,0.35)',
                  fontSize: 12,
                  color: '#fbcfe8',
                }}
              >
                本命愛曲：<strong>{summary.topSong.title}</strong>（{summary.topSong.count} 次）
              </div>
            )}

            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
              <button
                type="button"
                className="neon-btn neon-btn-primary"
                onClick={handleDownload}
                style={{
                  flex: 1,
                  padding: '10px 12px',
                  borderRadius: 10,
                  fontWeight: 800,
                  fontSize: 13,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <Download size={15} /> 下載 1080×1920 海報
              </button>
              <button
                type="button"
                onClick={() => void handleShare()}
                style={{
                  padding: '10px 14px',
                  borderRadius: 10,
                  border: '1px solid rgba(232,121,249,0.5)',
                  background: 'rgba(232,121,249,0.18)',
                  color: '#f5d0fe',
                  fontWeight: 800,
                  fontSize: 13,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <Share2 size={15} /> 分享限動
              </button>
            </div>
            {feedback && <div style={{ fontSize: 12, color: '#34d399', textAlign: 'center' }}>{feedback}</div>}
          </div>
        </div>
      </div>
    </div>
  );
};
