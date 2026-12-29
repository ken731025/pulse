import type { OpponentMirror } from '../online/OpponentMirror';
import type { JudgeGrade, ScratchSide } from '../types/game';
import { computePxPerMs } from './CanvasRenderer';

const CLASSIC_NOTE_COLORS = {
  main: ['#ffffff', '#cbd5e1', '#475569'],
  accent: ['#7dd3fc', '#2563eb', '#1e3a8a'],
  scratch: ['#fda4af', '#e11d48', '#881337'],
};

const JUDGE_TEXT_COLOR: Record<JudgeGrade, string> = {
  'P-GREAT': '#fef08a',
  GREAT: '#facc15',
  GOOD: '#38bdf8',
  BAD: '#e879f9',
  POOR: '#fb7185',
};

export interface OpponentPanelRect {
  x: number;
  y: number;
  w: number;
  h: number;
  compact: boolean;
}

/**
 * Renders the opponent's live playfield in clean "原版清晰模式" (classic high-contrast style)
 * with zero shadowBlur and zero distractions from the player's own equipped skin.
 */
export function drawOpponentArcadePanel(
  ctx: CanvasRenderingContext2D,
  mirror: OpponentMirror,
  rect: OpponentPanelRect,
  songTimeMs: number,
  visualNowMs: number,
  hiSpeed: number,
  normalizeHiSpeed: boolean,
  scratchSide: ScratchSide
): void {
  const { x, y, w, h, compact } = rect;
  if (w < 60 || h < 90) return;

  mirror.sweepMissed(songTimeMs);

  const headerH = compact ? 28 : 42;
  const gaugeH = compact ? 6 : 8;
  const deckH = compact ? 14 : 44;
  const trackTop = y + headerH;
  const judgeY = y + h - deckH - gaugeH - 2;
  const trackH = Math.max(40, judgeY - trackTop);
  const pxPerMs = computePxPerMs(trackH, hiSpeed, normalizeHiSpeed, 0.25);

  ctx.save();
  // Clean matte dark backing
  ctx.fillStyle = 'rgba(2, 5, 12, 0.94)';
  ctx.fillRect(x, y, w, h);

  // Header bar with opponent color dot, name, score & status
  ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
  ctx.fillRect(x, y, w, headerH);
  ctx.fillStyle = mirror.opponentColor;
  ctx.fillRect(x, y, w, 2);

  const dotR = compact ? 3 : 4;
  ctx.fillStyle = mirror.disconnected ? '#64748b' : mirror.opponentColor;
  ctx.beginPath();
  ctx.arc(x + 9, y + (compact ? 10 : 14), dotR, 0, Math.PI * 2);
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f8fafc';
  ctx.font = `700 ${compact ? 9.5 : 12}px "Noto Sans TC", sans-serif`;
  const maxChars = compact ? 6 : 12;
  const label = mirror.opponentName.length > maxChars
    ? `${mirror.opponentName.slice(0, maxChars)}…`
    : mirror.opponentName;
  ctx.fillText(label, x + 16, y + (compact ? 10 : 14));

  // Status badge on header right
  ctx.textAlign = 'right';
  ctx.font = `800 ${compact ? 8 : 9.5}px Orbitron, sans-serif`;
  if (mirror.disconnected) {
    ctx.fillStyle = '#fb7185';
    ctx.fillText('OFF', x + w - 7, y + (compact ? 10 : 14));
  } else if (mirror.failedOut) {
    ctx.fillStyle = '#fb7185';
    ctx.fillText('K.O.', x + w - 7, y + (compact ? 10 : 14));
  } else {
    ctx.fillStyle = '#6ee7b7';
    ctx.fillText('LIVE', x + w - 7, y + (compact ? 10 : 14));
  }

  // Score & accuracy row
  ctx.textAlign = 'left';
  ctx.fillStyle = '#e2e8f0';
  ctx.font = `800 ${compact ? 8.5 : 12}px Orbitron, sans-serif`;
  ctx.fillText(
    compact ? `${Math.round(mirror.score / 1000)}K` : mirror.score.toLocaleString(),
    x + 8,
    y + (compact ? 21 : 31)
  );
  ctx.textAlign = 'right';
  ctx.fillStyle = '#94a3b8';
  ctx.font = `700 ${compact ? 8 : 11}px Orbitron, sans-serif`;
  ctx.fillText(`${mirror.accuracy.toFixed(1)}%`, x + w - 7, y + (compact ? 21 : 31));

  // Build classic high-contrast columns (4K or 5K+S)
  const is5k = mirror.chart.keyMode === '5k+s';
  const innerX = x + 2;
  const innerW = w - 4;
  interface Col { lane: number; x: number; w: number; isScratch: boolean; isBlue: boolean }
  const cols: Col[] = [];
  if (is5k) {
    const scrW = Math.round(innerW * 0.22);
    const keyW = (innerW - scrW) / 5;
    const keys: { lane: number; w: number; isScratch: boolean; isBlue: boolean }[] = [
      { lane: 1, w: keyW, isScratch: false, isBlue: false },
      { lane: 2, w: keyW, isScratch: false, isBlue: true },
      { lane: 3, w: keyW, isScratch: false, isBlue: false },
      { lane: 4, w: keyW, isScratch: false, isBlue: true },
      { lane: 5, w: keyW, isScratch: false, isBlue: false },
    ];
    const ordered = scratchSide === 'right'
      ? [...keys, { lane: 0, w: scrW, isScratch: true, isBlue: false }]
      : [{ lane: 0, w: scrW, isScratch: true, isBlue: false }, ...keys];
    let cx = innerX;
    for (const s of ordered) {
      cols.push({ ...s, x: cx });
      cx += s.w;
    }
  } else {
    const keyW = innerW / 4;
    for (let i = 0; i < 4; i++) {
      cols.push({ lane: i, x: innerX + i * keyW, w: keyW, isScratch: false, isBlue: i === 1 || i === 2 });
    }
  }

  const colByLane = new Map<number, Col>();
  for (const c of cols) colByLane.set(c.lane, c);

  // Subtle lane tints, dividers & live key beams
  for (let i = 0; i < cols.length; i++) {
    const c = cols[i];
    if (c.isScratch) {
      ctx.fillStyle = 'rgba(244, 63, 94, 0.07)';
      ctx.fillRect(c.x, trackTop, c.w, trackH);
    } else if (c.isBlue) {
      ctx.fillStyle = 'rgba(37, 99, 235, 0.06)';
      ctx.fillRect(c.x, trackTop, c.w, trackH);
    }

    if (i > 0) {
      const scratchEdge = c.isScratch || cols[i - 1].isScratch;
      ctx.strokeStyle = scratchEdge ? 'rgba(148, 163, 184, 0.72)' : 'rgba(186, 200, 218, 0.28)';
      ctx.lineWidth = scratchEdge ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(c.x, trackTop);
      ctx.lineTo(c.x, judgeY);
      ctx.stroke();
    }

    const down = mirror.lanePressed[c.lane];
    const age = visualNowMs - mirror.laneFlashTime[c.lane];
    const beamA = down ? 0.52 : Math.max(0, 0.36 * (1 - age / 140));
    if (beamA > 0.02) {
      const bh = Math.min(trackH, compact ? 70 : 180);
      const rgb = c.isScratch ? '244, 63, 94' : c.isBlue ? '56, 189, 248' : '226, 232, 240';
      ctx.fillStyle = `rgba(${rgb}, ${(beamA * 0.28).toFixed(3)})`;
      ctx.fillRect(c.x + 1, judgeY - bh, Math.max(1, c.w - 2), bh * 0.55);
      ctx.fillStyle = `rgba(${rgb}, ${(beamA * 0.78).toFixed(3)})`;
      ctx.fillRect(c.x + 1, judgeY - bh * 0.45, Math.max(1, c.w - 2), bh * 0.45);
    }
  }

  // Classic blue/white measure lines
  const beatMs = 60_000 / (mirror.chart.bpm || 128);
  const startBeat = Math.max(0, Math.floor((songTimeMs - 100) / beatMs));
  const endBeat = Math.ceil((songTimeMs + trackH / pxPerMs + 100) / beatMs);
  ctx.strokeStyle = 'rgba(186, 200, 218, 0.32)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let b = startBeat; b <= endBeat; b++) {
    if (b % 4 !== 0) continue;
    const by = judgeY - (b * beatMs - songTimeMs) * pxPerMs;
    if (by < trackTop || by > judgeY) continue;
    ctx.moveTo(innerX, by);
    ctx.lineTo(innerX + innerW, by);
  }
  ctx.stroke();

  // Classic electric blue + white judge bar
  ctx.fillStyle = 'rgba(37, 99, 235, 0.4)';
  ctx.fillRect(innerX, judgeY - 3, innerW, 6);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(innerX, judgeY - 2, innerW, 3);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(innerX, judgeY - 1, innerW, 1);

  // Classic falling notes & holds (clipped to track area)
  ctx.save();
  ctx.beginPath();
  ctx.rect(innerX, trackTop, innerW, trackH + 4);
  ctx.clip();

  const noteH = compact ? 5 : 8;
  const minMs = songTimeMs - 2500;
  const maxMs = songTimeMs + (trackH + 40) / pxPerMs;
  const all = mirror.notes;
  let lo = 0;
  let hi = all.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (all[mid].timeMs < minMs) lo = mid + 1;
    else hi = mid;
  }

  for (let i = lo; i < all.length; i++) {
    const n = all[i];
    if (n.timeMs > maxMs) break;
    if (n.state === 'hit') continue;
    const col = colByLane.get(n.lane);
    if (!col) continue;

    const headY = n.state === 'holding' ? judgeY : judgeY - (n.timeMs - songTimeMs) * pxPerMs;
    const tailY = n.endTimeMs ? judgeY - (n.endTimeMs - songTimeMs) * pxPerMs : headY;
    if (tailY < trackTop - 10 && headY < trackTop - 10) continue;
    if (headY > judgeY + 24 && tailY > judgeY + 24) continue;

    const role = col.isScratch ? 'scratch' : col.isBlue ? 'accent' : 'main';
    const colors = CLASSIC_NOTE_COLORS[role];
    if (n.state === 'missed') ctx.globalAlpha = 0.3;

    if (n.endTimeMs && n.endTimeMs > n.timeMs) {
      const top = Math.min(tailY, headY);
      const bh = Math.max(2, headY - top);
      const pad = Math.max(2, Math.round(col.w * 0.18));
      ctx.fillStyle = role === 'scratch' ? 'rgba(244,63,94,0.68)' : role === 'accent' ? 'rgba(37,99,235,0.74)' : 'rgba(203,213,225,0.68)';
      ctx.fillRect(col.x + pad, top, Math.max(2, col.w - pad * 2), bh);
    }

    const nx = col.x + 1.5;
    const nw = Math.max(3, col.w - 3);
    const ny = headY - noteH / 2;
    ctx.fillStyle = colors[0];
    ctx.fillRect(nx, ny, nw, 2);
    ctx.fillStyle = colors[1];
    ctx.fillRect(nx, ny + 2, nw, Math.max(1, noteH - 3));
    ctx.fillStyle = colors[2];
    ctx.fillRect(nx, ny + noteH - 1.5, nw, 1.5);
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  // Lightweight hit flashes at judge line
  for (let i = mirror.recentHits.length - 1; i >= 0; i--) {
    const hf = mirror.recentHits[i];
    const age = visualNowMs - hf.timestampMs;
    if (age > 240) continue;
    const col = colByLane.get(hf.lane);
    if (!col) continue;
    const p = Math.max(0, 1 - age / 240);
    const rad = Math.min(col.w * 0.65, (compact ? 10 : 22) * (1.25 - p * 0.4));
    ctx.fillStyle = `rgba(254, 240, 138, ${(p * 0.55).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(col.x + col.w / 2, judgeY, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  // Classic keybed strip at bottom
  const deckTop = judgeY + 2;
  for (const c of cols) {
    const down = mirror.lanePressed[c.lane];
    const px = c.x + 1.5;
    const pw = Math.max(3, c.w - 3);
    const ph = Math.max(6, deckH - 6);
    if (c.isScratch) {
      ctx.fillStyle = down ? '#fb7185' : '#1e293b';
      ctx.fillRect(px, deckTop + 2, pw, ph);
      ctx.strokeStyle = down ? '#fff' : '#f43f5e';
      ctx.lineWidth = 1;
      ctx.strokeRect(px, deckTop + 2, pw, ph);
    } else if (c.isBlue) {
      ctx.fillStyle = down ? '#38bdf8' : '#1e293b';
      ctx.fillRect(px, deckTop + 2, pw, compact ? ph : Math.round(ph * 0.65));
    } else {
      ctx.fillStyle = down ? '#bae6fd' : '#e2e8f0';
      ctx.fillRect(px, deckTop + (compact ? 2 : Math.round(ph * 0.25)), pw, compact ? ph : Math.round(ph * 0.72));
    }
  }

  // Live opponent gauge bar along bottom
  const gy = y + h - gaugeH;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(x, gy, w, gaugeH);
  const gRatio = Math.max(0, Math.min(1, mirror.gauge / 100));
  ctx.fillStyle = mirror.failedOut ? '#ef4444' : mirror.gauge >= 80 ? '#facc15' : mirror.opponentColor;
  ctx.fillRect(x, gy, w * gRatio, gaugeH);

  // Opponent judge text & combo overlay
  if (mirror.lastJudge && visualNowMs - mirror.lastJudge.timestampMs < 420) {
    const el = visualNowMs - mirror.lastJudge.timestampMs;
    const a = el > 260 ? Math.max(0, 1 - (el - 260) / 160) : 1;
    ctx.globalAlpha = a;
    ctx.textAlign = 'center';
    ctx.font = `900 ${compact ? 10 : 18}px Orbitron, sans-serif`;
    ctx.fillStyle = JUDGE_TEXT_COLOR[mirror.lastJudge.grade];
    const txt = mirror.lastJudge.grade === 'P-GREAT' ? 'PERFECT' : mirror.lastJudge.grade;
    ctx.fillText(txt, x + w / 2, trackTop + trackH * 0.45);
    if (mirror.combo >= 2 && !compact) {
      ctx.font = '800 13px Orbitron, sans-serif';
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(`${mirror.combo} COMBO`, x + w / 2, trackTop + trackH * 0.45 + 18);
    }
    ctx.globalAlpha = 1;
  }

  // K.O. / Offline dim overlay
  if (mirror.failedOut || mirror.disconnected) {
    ctx.fillStyle = 'rgba(2, 6, 23, 0.56)';
    ctx.fillRect(x, trackTop, w, trackH);
    ctx.textAlign = 'center';
    ctx.font = `900 ${compact ? 12 : 22}px Orbitron, sans-serif`;
    ctx.fillStyle = '#fb7185';
    ctx.fillText(mirror.disconnected ? 'OFFLINE' : 'K.O.', x + w / 2, trackTop + trackH * 0.5);
  }

  // Crisp outer frame
  ctx.strokeStyle = mirror.opponentColor;
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, w, h);
  ctx.restore();
}
