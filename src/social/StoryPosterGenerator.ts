import type { YearReviewSummary } from './YearReviewStats';
import type { Season2027State } from '../progression/DanAndSeason';

export interface StoryPosterOptions {
  playerName: string;
  equippedTitle?: string;
  danLabel?: string;
}

function drawPolygon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  sides: number,
  rotationRad = -Math.PI / 2
): void {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = rotationRad + (Math.PI * 2 * i) / sides;
    const x = cx + Math.cos(a) * radius;
    const y = cy + Math.sin(a) * radius;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

/**
 * Generates a 1080×1920 vertical IG Stories / Threads shareable neon arcade poster.
 * Pure Canvas 2D, zero external fonts required beyond system/loaded fonts.
 */
export function generateStoryPosterDataUrl(
  summary: YearReviewSummary,
  season: Season2027State,
  opts: StoryPosterOptions
): string {
  const W = 1080;
  const H = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Background gradient
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#050816');
  bg.addColorStop(0.45, '#0b1430');
  bg.addColorStop(1, '#180929');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Diagonal neon beams
  ctx.save();
  for (let i = 0; i < 4; i++) {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, i % 2 === 0 ? 'rgba(34,211,238,0.14)' : 'rgba(232,121,249,0.12)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(120 + i * 240, 0);
    ctx.lineTo(290 + i * 240, 0);
    ctx.lineTo(-100 + i * 240, H);
    ctx.lineTo(-270 + i * 240, H);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Outer neon frame
  ctx.strokeStyle = 'rgba(34,211,238,0.5)';
  ctx.lineWidth = 4;
  ctx.strokeRect(42, 42, W - 84, H - 84);
  ctx.strokeStyle = 'rgba(250,204,21,0.32)';
  ctx.lineWidth = 2;
  ctx.strokeRect(58, 58, W - 116, H - 116);

  // Header
  ctx.textAlign = 'center';
  ctx.fillStyle = '#38bdf8';
  ctx.font = '800 30px Orbitron, system-ui, sans-serif';
  ctx.fillText(`PULSE • ${summary.yearLabel} YEAR IN REVIEW`, W / 2, 138);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 76px Orbitron, system-ui, sans-serif';
  ctx.fillText((opts.playerName || 'PLAYER').toUpperCase().slice(0, 14), W / 2, 232);

  // Title pill
  const pillText = `${opts.equippedTitle || season.equippedTitle || 'PULSE 玩家'}${
    opts.danLabel ? `  •  ${opts.danLabel}` : ''
  }`;
  ctx.font = '700 30px system-ui, sans-serif';
  const pillW = Math.min(820, Math.max(360, ctx.measureText(pillText).width + 72));
  ctx.fillStyle = 'rgba(250,204,21,0.16)';
  ctx.strokeStyle = 'rgba(250,204,21,0.7)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(W / 2 - pillW / 2, 266, pillW, 64, 32);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fef08a';
  ctx.fillText(pillText, W / 2, 309);

  // 6-axis Radar chart
  const rCx = W / 2;
  const rCy = 640;
  const rMax = 215;

  for (let ring = 1; ring <= 4; ring++) {
    drawPolygon(ctx, rCx, rCy, (rMax * ring) / 4, 6);
    ctx.strokeStyle = ring === 4 ? 'rgba(56,189,248,0.45)' : 'rgba(148,163,184,0.22)';
    ctx.lineWidth = ring === 4 ? 3 : 2;
    ctx.stroke();
  }
  for (let i = 0; i < 6; i++) {
    const a = -Math.PI / 2 + (Math.PI * 2 * i) / 6;
    ctx.beginPath();
    ctx.moveTo(rCx, rCy);
    ctx.lineTo(rCx + Math.cos(a) * rMax, rCy + Math.sin(a) * rMax);
    ctx.strokeStyle = 'rgba(148,163,184,0.25)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Radar fill polygon
  ctx.beginPath();
  summary.radar.forEach((ax, i) => {
    const a = -Math.PI / 2 + (Math.PI * 2 * i) / 6;
    const dist = rMax * Math.max(0.1, Math.min(1, ax.value / 100));
    const x = rCx + Math.cos(a) * dist;
    const y = rCy + Math.sin(a) * dist;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.fillStyle = 'rgba(34,211,238,0.28)';
  ctx.fill();
  ctx.strokeStyle = '#22d3ee';
  ctx.lineWidth = 5;
  ctx.stroke();

  // Radar vertices + labels
  summary.radar.forEach((ax, i) => {
    const a = -Math.PI / 2 + (Math.PI * 2 * i) / 6;
    const dist = rMax * Math.max(0.1, Math.min(1, ax.value / 100));
    ctx.beginPath();
    ctx.arc(rCx + Math.cos(a) * dist, rCy + Math.sin(a) * dist, 8, 0, Math.PI * 2);
    ctx.fillStyle = '#fef08a';
    ctx.fill();

    const lx = rCx + Math.cos(a) * (rMax + 56);
    const ly = rCy + Math.sin(a) * (rMax + 48);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 28px system-ui, sans-serif';
    ctx.fillText(ax.label, lx, ly - 4);
    ctx.fillStyle = '#67e8f9';
    ctx.font = '800 24px Orbitron, system-ui, sans-serif';
    ctx.fillText(`${ax.value}`, lx, ly + 26);
  });

  // Archetype card
  ctx.fillStyle = 'rgba(15,23,42,0.82)';
  ctx.strokeStyle = summary.timingArchetype.color;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(92, 955, W - 184, 150, 28);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 24px system-ui, sans-serif';
  ctx.fillText('你的節奏人格', W / 2, 1002);
  ctx.fillStyle = summary.timingArchetype.color;
  ctx.font = '900 44px system-ui, sans-serif';
  ctx.fillText(summary.timingArchetype.label, W / 2, 1054);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '500 22px system-ui, sans-serif';
  ctx.fillText(summary.timingArchetype.desc.slice(0, 30), W / 2, 1090);

  // 2x3 Stats Grid
  const stats = [
    ['總遊玩曲數', `${summary.totalPlays}`],
    ['擊中音符總數', `${summary.totalNotes.toLocaleString()}`],
    ['平均準確度', `${summary.avgAccuracy.toFixed(1)}%`],
    ['最高連擊', `${summary.maxCombo.toLocaleString()}`],
    ['最高 FEVER', `x${summary.maxFeverLevel}`],
    ['BOSS 討伐', `${summary.bossWins} 勝`],
  ];
  const cardW = 426;
  const cardH = 148;
  const startX = 92;
  const startY = 1152;
  const gapX = 44;
  const gapY = 30;
  stats.forEach(([k, v], i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = startX + col * (cardW + gapX);
    const y = startY + row * (cardH + gapY);
    ctx.fillStyle = 'rgba(15,23,42,0.78)';
    ctx.strokeStyle = 'rgba(148,163,184,0.28)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, y, cardW, cardH, 24);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 24px system-ui, sans-serif';
    ctx.fillText(k, x + cardW / 2, y + 54);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '900 46px Orbitron, system-ui, sans-serif';
    ctx.fillText(v, x + cardW / 2, y + 112);
  });

  // Top song + footer
  if (summary.topSong) {
    ctx.fillStyle = '#f472b6';
    ctx.font = '700 28px system-ui, sans-serif';
    ctx.fillText(
      `本命愛曲：${summary.topSong.title.slice(0, 22)}（${summary.topSong.count} 次）`,
      W / 2,
      1720
    );
  }
  ctx.fillStyle = '#64748b';
  ctx.font = '600 24px Orbitron, system-ui, sans-serif';
  ctx.fillText('PLAY AT KEN731025.GITHUB.IO/PULSE', W / 2, 1810);

  return canvas.toDataURL('image/png');
}
