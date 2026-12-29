import { formatKeyCode, type KeyBindings } from '../types/game';
import type { GameEngine } from './GameEngine';
import { laneBgWithAlpha, laneTintWithAlpha } from './LaneArt';
import type { LaneSkin } from './LaneSkins';

export interface KeyDeckLaneLike {
  lane: number;
  x: number;
  width: number;
  isScratch: boolean;
  isBlueKey: boolean;
  side: 'left' | 'right';
}

export interface KeyDeckLayoutLike {
  lanes: KeyDeckLaneLike[];
  groups: { x: number; w: number; side: 'left' | 'right' }[];
  judgeY: number;
  trackTop: number;
  keyDeckHeight: number;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * 經典 BM98 街機琴鍵盤面與黑膠轉盤（支援軌道皮膚連動，classic 維持原版銀灰機台）。
 */
export function drawClassicKeyDeck(
  ctx: CanvasRenderingContext2D,
  layout: KeyDeckLayoutLike,
  engine: GameEngine,
  bindings: KeyBindings,
  visualNowMs: number,
  laneSkin: LaneSkin,
  getPanelGrad: (deckTop: number, deckH: number) => CanvasGradient
): void {
  const deckTop = layout.judgeY + 3;
  const deckH = layout.keyDeckHeight - 5;
  const eqH = Math.min(22, Math.max(15, Math.round(deckH * 0.23)));
  const mainH = Math.max(36, deckH - eqH - 4);
  const labels =
    engine.chart.keyMode === '5k+s'
      ? bindings['5k+s'].lanes.map(formatKeyCode)
      : bindings['4k'].lanes.map(formatKeyCode);

  const isDefault = laneSkin.id === 'classic';
  const c = laneSkin.colors;
  const panelGrad = isDefault ? getPanelGrad(deckTop, deckH) : null;

  for (const grp of layout.groups) {
    const gx = grp.x + 2;
    const gw = grp.w - 4;
    if (isDefault && panelGrad) {
      ctx.fillStyle = panelGrad;
      ctx.fillRect(gx, deckTop, gw, deckH);
      ctx.fillStyle = '#f1f5f9';
      ctx.fillRect(gx, deckTop, gw, 2);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(gx, deckTop + mainH + 1, gw, 2);
    } else {
      ctx.fillStyle = laneBgWithAlpha(laneSkin, 0.96);
      ctx.fillRect(gx, deckTop, gw, deckH);
      ctx.fillStyle = laneTintWithAlpha(c.border, 0.22);
      ctx.fillRect(gx, deckTop, gw, Math.max(4, Math.round(deckH * 0.14)));
      ctx.fillStyle = c.border;
      ctx.fillRect(gx, deckTop, gw, 2);
      ctx.fillStyle = c.borderInner;
      ctx.fillRect(gx, deckTop + mainH + 1, gw, 1.5);
    }

    const eqTop = deckTop + mainH + 4;
    const eqInnerH = Math.max(8, eqH - 2);
    ctx.fillStyle = isDefault ? '#050b18' : laneBgWithAlpha(laneSkin, 0.98);
    ctx.fillRect(gx + 3, eqTop, gw - 6, eqInnerH);
    ctx.strokeStyle = isDefault ? '#334155' : laneTintWithAlpha(c.border, 0.55);
    ctx.lineWidth = 1;
    ctx.strokeRect(gx + 3, eqTop, gw - 6, eqInnerH);

    const eqCols = Math.max(6, Math.min(14, Math.floor((gw - 12) / 14)));
    const cellW = (gw - 12) / eqCols;
    const activeBoost = engine.lanePressed.some(Boolean) ? 0.28 : 0;
    const ledH = Math.max(4, eqInnerH - 6);
    for (let i = 0; i < eqCols; i++) {
      const wave = 0.35 + 0.35 * Math.sin(visualNowMs * 0.008 + i * 0.95) + activeBoost;
      const barH = Math.max(2, Math.min(ledH, Math.round(ledH * wave)));
      const cx = gx + 6 + i * cellW;
      ctx.fillStyle = isDefault
        ? '#1d4ed8'
        : i % 3 === 0
        ? `rgba(${c.beamScratch}, 0.72)`
        : `rgba(${c.beamAccent}, 0.72)`;
      ctx.fillRect(cx + 1, eqTop + 2 + (ledH - barH), Math.max(2, cellW - 3), barH);
      ctx.fillStyle = isDefault ? '#38bdf8' : c.judgeCore;
      ctx.fillRect(cx + 1, eqTop + 2 + (ledH - barH), Math.max(2, cellW - 3), 2);
      ctx.fillStyle = isDefault ? '#94a3b8' : c.border;
      ctx.fillRect(cx + Math.floor(cellW / 2) - 1, eqTop + eqInnerH - 3, 2, 2);
    }
  }

  const is5k = engine.chart.keyMode === '5k+s';
  for (const lg of layout.lanes) {
    const pressed = engine.lanePressed[lg.lane];
    const label = labels[lg.lane] ?? '';

    if (lg.isScratch) {
      const boxPad = 3;
      const bx = lg.x + boxPad;
      const bw = lg.width - boxPad * 2;
      const by = deckTop + 3;
      const bh = mainH - 4;
      ctx.fillStyle = isDefault ? '#0b1120' : laneBgWithAlpha(laneSkin, 0.98);
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = isDefault ? '#cbd5e1' : c.scratchDivider;
      ctx.lineWidth = 1;
      ctx.strokeRect(bx, by, bw, bh);

      const cx = lg.x + lg.width / 2;
      const cy = by + bh / 2;
      const radius = Math.max(12, Math.min(bw * 0.45, bh * 0.45));

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(engine.scratchAngle);

      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fillStyle = isDefault ? '#090d16' : laneTintWithAlpha(c.scratchBg, 0.14);
      ctx.fill();
      ctx.lineWidth = pressed ? 3 : 2.2;
      ctx.strokeStyle = isDefault
        ? pressed ? '#fb7185' : '#3b82f6'
        : pressed ? c.judgeCore : c.scratchBg;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, radius * 0.72, 0, Math.PI * 2);
      ctx.strokeStyle = isDefault ? 'rgba(148, 163, 184, 0.45)' : c.divider;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, -radius * 0.88);
      ctx.lineTo(0, -radius * 0.24);
      ctx.strokeStyle = isDefault
        ? pressed ? '#fda4af' : '#e2e8f0'
        : pressed ? c.judgeCore : `rgba(${c.beamScratch}, 0.92)`;
      ctx.lineWidth = 2.6;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, radius * 0.24, 0, Math.PI * 2);
      ctx.fillStyle = isDefault
        ? pressed ? '#fb7185' : '#cbd5e1'
        : pressed ? c.judgeCore : c.scratchBg;
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = isDefault
        ? pressed ? '#fecdd3' : '#93c5fd'
        : pressed ? c.judgeCore : `rgba(${c.beamScratch}, 0.95)`;
      ctx.font = '700 9px Orbitron, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(label, cx, by + bh - 2);
    } else {
      const padX = Math.max(2, Math.round(lg.width * 0.08));
      const kx = lg.x + padX;
      const kw = Math.max(16, lg.width - padX * 2);
      const topOffset = lg.isBlueKey ? 3 : Math.round(mainH * (is5k ? 0.34 : 0.2));
      const kh = lg.isBlueKey
        ? Math.round(mainH * (is5k ? 0.56 : 0.64))
        : Math.max(22, mainH - topOffset - 3);
      const ky = deckTop + topOffset + (pressed ? 2 : 0);

      ctx.fillStyle = isDefault ? '#0f172a' : 'rgba(2, 6, 18, 0.85)';
      ctx.fillRect(kx - 1, deckTop + topOffset - 1, kw + 2, kh + 3);

      if (lg.isBlueKey) {
        if (isDefault) {
          ctx.fillStyle = pressed ? '#38bdf8' : '#1e293b';
          ctx.fillRect(kx, ky, kw, kh);
          ctx.fillStyle = pressed ? '#e0f2fe' : '#64748b';
          ctx.fillRect(kx, ky, kw, 2);
          ctx.fillStyle = pressed ? '#0284c7' : '#020617';
          ctx.fillRect(kx, ky + kh - 3, kw, 3);
          ctx.fillStyle = pressed ? '#ffffff' : '#3b82f6';
          ctx.fillRect(kx + 2, ky + 3, kw - 4, 2);
        } else {
          ctx.fillStyle = pressed ? c.accentBg : laneTintWithAlpha(c.accentBg, 0.24);
          ctx.fillRect(kx, ky, kw, kh);
          ctx.fillStyle = pressed ? c.judgeCore : laneTintWithAlpha(c.accentBg, 0.62);
          ctx.fillRect(kx, ky, kw, 2);
          ctx.fillStyle = laneBgWithAlpha(laneSkin, 0.9);
          ctx.fillRect(kx, ky + kh - 3, kw, 3);
          ctx.fillStyle = pressed ? '#ffffff' : c.accentBg;
          ctx.fillRect(kx + 2, ky + 3, kw - 4, 2);
        }
      } else {
        if (isDefault) {
          ctx.fillStyle = pressed ? '#bae6fd' : '#f8fafc';
          ctx.fillRect(kx, ky, kw, kh);
          ctx.fillStyle = pressed ? '#7dd3fc' : '#e2e8f0';
          ctx.fillRect(kx + 2, ky + 3, kw - 4, Math.max(4, kh - 8));
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(kx, ky, kw, 2);
          ctx.fillStyle = pressed ? '#38bdf8' : '#94a3b8';
          ctx.fillRect(kx, ky + kh - 3, kw, 3);
        } else {
          ctx.fillStyle = pressed ? `rgba(${c.beamMain}, 0.95)` : `rgba(${c.beamMain}, 0.86)`;
          ctx.fillRect(kx, ky, kw, kh);
          ctx.fillStyle = pressed ? c.judgeCore : laneTintWithAlpha(c.border, 0.22);
          ctx.fillRect(kx + 2, ky + 3, kw - 4, Math.max(4, kh - 8));
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(kx, ky, kw, 2);
          ctx.fillStyle = pressed ? c.border : laneTintWithAlpha(c.border, 0.58);
          ctx.fillRect(kx, ky + kh - 3, kw, 3);
        }
      }

      ctx.fillStyle = lg.isBlueKey
        ? pressed
          ? '#082f49'
          : isDefault
          ? '#bae6fd'
          : c.judgeCore
        : '#0f172a';
      ctx.font = `700 ${kw >= 32 ? 11 : 9}px Orbitron, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(label, kx + kw / 2, ky + kh - Math.max(5, Math.round(kh * 0.2)));
    }
  }
}

/**
 * 觸控寬鍵模式（touch-wide）防拇指遮擋按鍵盤面與轉盤（支援軌道皮膚連動，零 shadowBlur）。
 */
export function drawTouchKeyDeck(
  ctx: CanvasRenderingContext2D,
  layout: KeyDeckLayoutLike,
  engine: GameEngine,
  visualNowMs: number,
  laneSkin: LaneSkin
): void {
  const deckTop = layout.judgeY + 4;
  const deckH = layout.keyDeckHeight - 6;
  const isDefault = laneSkin.id === 'classic';
  const c = laneSkin.colors;

  for (const lg of layout.lanes) {
    const pressed = Boolean(engine.lanePressed[lg.lane]);
    const sinceFlash = visualNowMs - (engine.laneFlashTime[lg.lane] ?? -9999);
    const hitFlash = Math.max(0, 1 - sinceFlash / 190);
    const activeLevel = Math.max(pressed ? 0.85 : 0, hitFlash);
    const rgb = lg.isScratch
      ? isDefault ? '251, 113, 133' : c.beamScratch
      : lg.isBlueKey
      ? isDefault ? '56, 189, 248' : c.beamAccent
      : isDefault ? '248, 250, 252' : c.beamMain;

    if (activeLevel > 0.02) {
      const bandBottom = Math.max(layout.trackTop + 4, layout.judgeY - 45);
      const bandTop = Math.max(layout.trackTop, layout.judgeY - 165);
      const bandH = bandBottom - bandTop;
      if (bandH > 6) {
        const cx = lg.x + lg.width / 2;

        ctx.fillStyle = `rgba(${rgb}, ${(activeLevel * 0.22).toFixed(3)})`;
        ctx.fillRect(lg.x + 3, bandTop, Math.max(4, lg.width - 6), bandH);

        const coreW = Math.max(4, Math.round(lg.width * 0.34));
        ctx.fillStyle = `rgba(${rgb}, ${(activeLevel * 0.42).toFixed(3)})`;
        ctx.fillRect(cx - coreW / 2, bandTop, coreW, bandH);

        const ringY = Math.max(bandTop + 14, Math.min(bandBottom - 10, layout.judgeY - 78));
        const ringRx = Math.min(lg.width * 0.36, 26);
        const ringRy = Math.max(8, ringRx * 0.56);

        ctx.save();
        ctx.beginPath();
        ctx.ellipse(cx, ringY, ringRx + 3, ringRy + 2, 0, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${rgb}, ${(activeLevel * 0.45).toFixed(3)})`;
        ctx.lineWidth = 4;
        ctx.stroke();

        ctx.beginPath();
        ctx.ellipse(cx, ringY, ringRx, ringRy, 0, 0, Math.PI * 2);
        ctx.strokeStyle = isDefault
          ? lg.isScratch ? '#ffe4e6' : lg.isBlueKey ? '#e0f2fe' : '#ffffff'
          : c.judgeCore;
        ctx.lineWidth = 2;
        ctx.stroke();

        if (hitFlash > 0.05) {
          const rise = (1 - hitFlash) * 62;
          const pulseY = Math.max(bandTop + 10, Math.min(bandBottom - 8, layout.judgeY - 64 - rise));
          const pulseRx = Math.min(lg.width * 0.44, ringRx + (1 - hitFlash) * 12);
          const pulseRy = Math.max(6, pulseRx * 0.48);
          ctx.beginPath();
          ctx.ellipse(cx, pulseY, pulseRx, pulseRy, 0, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(${rgb}, ${(hitFlash * 0.92).toFixed(3)})`;
          ctx.lineWidth = 2.4;
          ctx.stroke();

          const tickY = Math.max(bandTop + 4, layout.judgeY - 52);
          const tickW = Math.max(6, Math.round(lg.width * 0.16));
          ctx.fillStyle = `rgba(${rgb}, ${(hitFlash * 0.95).toFixed(3)})`;
          ctx.fillRect(lg.x + 3, tickY - 1.5, tickW, 3);
          ctx.fillRect(lg.x + lg.width - 3 - tickW, tickY - 1.5, tickW, 3);
        }
        ctx.restore();
      }
    }

    if (lg.isScratch) {
      const pad = 3;
      const sx = lg.x + pad;
      const sw = Math.max(20, lg.width - pad * 2);
      const sy = deckTop + 1;
      const sh = Math.max(28, deckH - 3);

      ctx.fillStyle = isDefault
        ? pressed ? 'rgba(136, 19, 55, 0.55)' : 'rgba(15, 23, 42, 0.72)'
        : pressed ? laneTintWithAlpha(c.scratchBg, 0.42) : laneBgWithAlpha(laneSkin, 0.9);
      drawRoundedRect(ctx, sx, sy, sw, sh, 8);
      ctx.fill();
      ctx.strokeStyle = isDefault
        ? pressed ? '#fda4af' : 'rgba(244, 63, 94, 0.55)'
        : pressed ? c.judgeCore : c.scratchDivider;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      const cx = lg.x + lg.width / 2;
      const cy = deckTop + deckH * 0.46;
      const radius = Math.max(12, Math.min(lg.width * 0.34, deckH * 0.32));

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(engine.scratchAngle);

      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fillStyle = isDefault
        ? pressed ? '#4c0519' : '#0f172a'
        : laneBgWithAlpha(laneSkin, 0.95);
      ctx.fill();
      ctx.lineWidth = pressed ? 3.2 : 2.2;
      ctx.strokeStyle = isDefault
        ? pressed ? '#fda4af' : '#f43f5e'
        : pressed ? c.judgeCore : c.scratchBg;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, radius * 0.68, 0, Math.PI * 2);
      ctx.strokeStyle = isDefault ? 'rgba(244, 63, 94, 0.48)' : laneTintWithAlpha(c.scratchBg, 0.5);
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, -radius * 0.88);
      ctx.lineTo(0, -radius * 0.25);
      ctx.strokeStyle = isDefault ? '#fda4af' : c.judgeCore;
      ctx.lineWidth = 2.8;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, radius * 0.22, 0, Math.PI * 2);
      ctx.fillStyle = isDefault
        ? pressed ? '#ffe4e6' : '#f43f5e'
        : pressed ? c.judgeCore : c.scratchBg;
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isDefault
        ? pressed ? '#ffe4e6' : '#fda4af'
        : c.judgeCore;
      ctx.font = '800 9px sans-serif';
      ctx.fillText('▲', cx, sy + 9);

      const pillW = Math.min(sw - 4, Math.max(48, sw - 6));
      const pillH = 16;
      const pillX = cx - pillW / 2;
      const pillY = sy + sh - pillH - 2;
      ctx.fillStyle = isDefault
        ? pressed ? 'rgba(244, 63, 94, 0.88)' : 'rgba(2, 6, 23, 0.82)'
        : pressed ? c.scratchBg : laneBgWithAlpha(laneSkin, 0.92);
      drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 4);
      ctx.fill();
      ctx.strokeStyle = isDefault
        ? pressed ? '#ffe4e6' : 'rgba(251, 113, 133, 0.65)'
        : c.scratchDivider;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = pressed ? '#0f172a' : isDefault ? '#fecdd3' : c.judgeCore;
      const scratchCaption = sw >= 68 ? '▲ 滑動搓盤 ▼' : '▲ 搓盤 ▼';
      ctx.font = `700 ${sw >= 82 ? 10 : 9}px sans-serif`;
      ctx.fillText(scratchCaption, cx, pillY + pillH / 2 + 0.5);
      ctx.restore();
    } else {
      const pad = 3;
      const kx = lg.x + pad;
      const kw = Math.max(16, lg.width - pad * 2);
      const kh = Math.max(24, deckH - 8);
      const ky = deckTop + (pressed ? 4 : 2);

      if (pressed) {
        ctx.fillStyle = `rgba(${rgb}, 0.34)`;
        ctx.fillRect(kx - 2, ky - 2, kw + 4, kh + 4);
      }

      if (isDefault) {
        ctx.fillStyle = lg.isBlueKey
          ? pressed ? '#38bdf8' : '#132743'
          : pressed ? '#f1f5f9' : '#233146';
      } else {
        ctx.fillStyle = lg.isBlueKey
          ? pressed ? c.accentBg : laneTintWithAlpha(c.accentBg, 0.22)
          : pressed ? `rgba(${c.beamMain}, 0.94)` : laneTintWithAlpha(c.border, 0.16);
      }
      drawRoundedRect(ctx, kx, ky, kw, kh, 7);
      ctx.fill();

      ctx.fillStyle = pressed
        ? 'rgba(255, 255, 255, 0.65)'
        : lg.isBlueKey
        ? `rgba(${rgb}, 0.35)`
        : `rgba(${rgb}, 0.25)`;
      ctx.fillRect(kx + 5, ky + 3, Math.max(4, kw - 10), 3);

      ctx.fillStyle = pressed ? 'rgba(2, 6, 23, 0.28)' : 'rgba(2, 6, 23, 0.45)';
      ctx.fillRect(kx + 4, ky + kh - 5, Math.max(4, kw - 8), 3);

      ctx.fillStyle = pressed ? 'rgba(15, 23, 42, 0.16)' : `rgba(${rgb}, 0.14)`;
      const texPad = Math.max(6, Math.round(kw * 0.16));
      const texX = kx + texPad;
      const texW = Math.max(6, kw - texPad * 2);
      ctx.fillRect(texX, ky + Math.round(kh * 0.22), texW, 1.5);
      ctx.fillRect(texX, ky + Math.round(kh * 0.78), texW, 1.5);

      ctx.strokeStyle = pressed
        ? '#ffffff'
        : isDefault
        ? lg.isBlueKey ? 'rgba(56, 189, 248, 0.68)' : 'rgba(226, 232, 240, 0.44)'
        : lg.isBlueKey ? c.accentBg : laneTintWithAlpha(c.border, 0.62);
      ctx.lineWidth = 1.5;
      drawRoundedRect(ctx, kx, ky, kw, kh, 7);
      ctx.stroke();

      const cx = kx + kw / 2;
      const dotY = ky + Math.round(kh * 0.4);
      const dotR = pressed ? 4.5 : 3.5;

      if (pressed) {
        ctx.beginPath();
        ctx.arc(cx, dotY, dotR + 3.5, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.38)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(cx, dotY, dotR, 0, Math.PI * 2);
      ctx.fillStyle = pressed ? '#0f172a' : isDefault ? (lg.isBlueKey ? '#7dd3fc' : '#f1f5f9') : c.judgeCore;
      ctx.fill();

      const barW = Math.min(36, Math.max(14, Math.round(kw * 0.42)));
      const barH = 4;
      const barY = ky + Math.round(kh * 0.62);
      ctx.fillStyle = pressed
        ? '#0f172a'
        : isDefault
        ? lg.isBlueKey ? '#38bdf8' : '#cbd5e1'
        : lg.isBlueKey ? c.accentBg : c.border;
      drawRoundedRect(ctx, cx - barW / 2, barY, barW, barH, 2);
      ctx.fill();
    }
  }
}

/**
 * 雙人模式單鍵鍵帽配色 helper（支援軌道皮膚連動）。
 */
export function drawVersusKeyCap(
  ctx: CanvasRenderingContext2D,
  lg: KeyDeckLaneLike,
  deckTop: number,
  deckH: number,
  pressed: boolean,
  label: string,
  playerLabel: 'P1' | 'P2',
  accentColor: string,
  laneSkin: LaneSkin
): void {
  const isDefault = laneSkin.id === 'classic';
  const c = laneSkin.colors;
  const pad = 2.5;
  const kx = lg.x + pad;
  const kw = Math.max(8, lg.width - pad * 2);
  const kh = Math.max(18, deckH - 6);
  const ky = deckTop + (pressed ? 3 : 1);

  if (isDefault) {
    ctx.fillStyle = lg.isBlueKey
      ? pressed
        ? accentColor
        : playerLabel === 'P1' ? '#162c49' : '#3b1022'
      : pressed
      ? '#f1f5f9'
      : '#273549';
  } else {
    const rgb = lg.isBlueKey
      ? playerLabel === 'P1' ? c.beamAccent : c.beamScratch
      : c.beamMain;
    ctx.fillStyle = pressed ? `rgba(${rgb}, 0.92)` : `rgba(${rgb}, 0.2)`;
  }
  drawRoundedRect(ctx, kx, ky, kw, kh, 5);
  ctx.fill();
  ctx.strokeStyle = pressed ? '#ffffff' : isDefault ? accentColor : c.border;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.fillStyle = pressed ? '#0f172a' : isDefault ? '#e2e8f0' : c.judgeCore;
  ctx.font = `700 ${lg.width >= 60 ? 13 : 11}px Orbitron, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, kx + kw / 2, ky + kh * 0.58);
}

/**
 * 即時 FAST / SLOW 誤差條（zero shadowBlur）。
 * 顯示最近最多 20 顆命中的時間差分佈：左青=FAST、中金=PERFECT、右粉=SLOW。
 */
export function drawLiveTimingBar(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  width: number,
  deltas: readonly number[],
  pgreatWindowMs: number,
  missWindowMs: number
): void {
  if (deltas.length === 0 || width < 80) return;
  const halfW = width / 2;
  const rangeMs = Math.max(80, Math.min(180, missWindowMs));
  const barH = 12;
  const left = centerX - halfW;
  const top = centerY - barH / 2;

  ctx.save();
  // Backdrop capsule
  ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
  drawRoundedRect(ctx, left - 4, top - 2, width + 8, barH + 4, 5);
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Perfect zone highlight band
  const perfHalf = Math.min(halfW, (pgreatWindowMs / rangeMs) * halfW);
  ctx.fillStyle = 'rgba(250, 204, 21, 0.16)';
  ctx.fillRect(centerX - perfHalf, top + 1, perfHalf * 2, barH - 2);

  // Axis & center tick
  ctx.fillStyle = 'rgba(226, 232, 240, 0.65)';
  ctx.fillRect(centerX - 0.75, top, 1.5, barH);

  // Individual hit ticks (older ticks fade smoothly)
  const count = deltas.length;
  let sum = 0;
  for (let i = 0; i < count; i++) {
    const d = deltas[i];
    sum += d;
    const clamped = Math.max(-rangeMs, Math.min(rangeMs, d));
    const tx = centerX + (clamped / rangeMs) * halfW;
    const ageRatio = (i + 1) / count;
    const absD = Math.abs(d);
    ctx.globalAlpha = 0.22 + ageRatio * 0.78;
    ctx.fillStyle = absD <= pgreatWindowMs ? '#facc15' : d < 0 ? '#38bdf8' : '#fb7185';
    ctx.fillRect(tx - 1, top + 1, 2, barH - 2);
  }

  // Rolling average marker triangle above bar
  const avg = Math.max(-rangeMs, Math.min(rangeMs, sum / count));
  const avgX = centerX + (avg / rangeMs) * halfW;
  ctx.globalAlpha = 0.95;
  ctx.fillStyle = Math.abs(avg) <= pgreatWindowMs ? '#fef08a' : avg < 0 ? '#7dd3fc' : '#fda4af';
  ctx.beginPath();
  ctx.moveTo(avgX, top - 1);
  ctx.lineTo(avgX - 3.5, top - 6);
  ctx.lineTo(avgX + 3.5, top - 6);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}
