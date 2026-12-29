import { laneBgWithAlpha, laneTintWithAlpha, paintLanePattern } from './LaneArt';
import { DEFAULT_LANE_SKIN, type LaneSkin } from './LaneSkins';

export interface LaneGroupRect {
  x: number;
  w: number;
  side: 'left' | 'right';
}

export interface LaneColumnLike {
  x: number;
  width: number;
  isScratch: boolean;
  isBlueKey: boolean;
  side: 'left' | 'right';
}

/**
 * Draws the static backing, themed procedural pattern, lane tints, dividers and frame
 * for a single track group. Used inside offscreen caches (120Hz zero overhead) and picker previews.
 */
export function drawLaneGroupSurface(
  ctx: CanvasRenderingContext2D,
  skin: LaneSkin,
  grp: LaneGroupRect,
  lanes: readonly LaneColumnLike[],
  trackTop: number,
  trackHeight: number,
  totalH: number,
  laneOpacity: number,
  isClassic: boolean,
  patternOpacity = 1
): void {
  const effectiveSkin = skin ?? DEFAULT_LANE_SKIN;
  const c = effectiveSkin.colors;
  const isDefault = effectiveSkin.id === 'classic';

  if (isDefault) {
    if (isClassic) {
      ctx.fillStyle = `rgba(2, 4, 8, ${Math.max(0.92, laneOpacity)})`;
      ctx.fillRect(grp.x, trackTop, grp.w, totalH);
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2;
      ctx.strokeRect(grp.x, trackTop, grp.w, totalH);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1;
      ctx.strokeRect(grp.x + 2, trackTop + 2, grp.w - 4, totalH - 4);
    } else {
      ctx.fillStyle = `rgba(5, 8, 18, ${laneOpacity})`;
      ctx.fillRect(grp.x, trackTop, grp.w, totalH);
      const grad = ctx.createLinearGradient(0, trackTop, 0, trackTop + totalH);
      grad.addColorStop(0, 'rgba(34, 211, 238, 0.25)');
      grad.addColorStop(0.75, 'rgba(56, 189, 248, 0.8)');
      grad.addColorStop(1, 'rgba(244, 63, 94, 0.85)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 2;
      ctx.strokeRect(grp.x, trackTop, grp.w, totalH);
    }
  } else {
    const bgAlpha = isClassic ? Math.max(0.9, laneOpacity) : Math.max(0.5, laneOpacity);
    ctx.fillStyle = laneBgWithAlpha(effectiveSkin, bgAlpha);
    ctx.fillRect(grp.x, trackTop, grp.w, totalH);

    // Distinct per-skin procedural art restricted to the note fall area so key decks stay sharp.
    const patAlpha = Math.max(0, Math.min(1, patternOpacity));
    if (patAlpha > 0.01) {
      const prevAlpha = ctx.globalAlpha;
      ctx.globalAlpha = prevAlpha * patAlpha;
      paintLanePattern(ctx, effectiveSkin.id, c, grp.x + 1, trackTop + 1, grp.w - 2, trackHeight - 1);
      ctx.globalAlpha = prevAlpha;
    }
  }

  // Per-lane subtle tint & dividers
  const judgeY = trackTop + trackHeight;
  for (let i = 0; i < lanes.length; i++) {
    const lg = lanes[i];
    if (lg.side !== grp.side) continue;
    const prevLane = i > 0 ? lanes[i - 1] : null;
    const sameGroupAsPrev = prevLane !== null && prevLane.side === lg.side;

    if (isDefault) {
      if (isClassic) {
        if (lg.isScratch) {
          ctx.fillStyle = 'rgba(244, 63, 94, 0.06)';
          ctx.fillRect(lg.x, trackTop, lg.width, trackHeight);
        } else if (lg.isBlueKey) {
          ctx.fillStyle = 'rgba(37, 99, 235, 0.05)';
          ctx.fillRect(lg.x, trackTop, lg.width, trackHeight);
        }
      } else {
        if (lg.isScratch) {
          ctx.fillStyle = 'rgba(244, 63, 94, 0.08)';
          ctx.fillRect(lg.x, trackTop, lg.width, trackHeight);
        } else if (lg.isBlueKey) {
          ctx.fillStyle = 'rgba(56, 189, 248, 0.06)';
          ctx.fillRect(lg.x, trackTop, lg.width, trackHeight);
        }
      }
      const isScratchBoundary =
        isClassic && sameGroupAsPrev && (lg.isScratch || prevLane!.isScratch);
      ctx.strokeStyle = isScratchBoundary
        ? 'rgba(148, 163, 184, 0.72)'
        : isClassic
        ? 'rgba(186, 200, 218, 0.34)'
        : 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = isScratchBoundary ? 2 : 1;
    } else {
      if (lg.isScratch) {
        ctx.fillStyle = laneTintWithAlpha(c.scratchBg, 0.085);
        ctx.fillRect(lg.x, trackTop, lg.width, trackHeight);
      } else if (lg.isBlueKey) {
        ctx.fillStyle = laneTintWithAlpha(c.accentBg, 0.065);
        ctx.fillRect(lg.x, trackTop, lg.width, trackHeight);
      }
      const isScratchBoundary = sameGroupAsPrev && (lg.isScratch || prevLane!.isScratch);
      ctx.strokeStyle = isScratchBoundary ? c.scratchDivider : c.divider;
      ctx.lineWidth = isScratchBoundary ? 2 : 1;
    }

    if (sameGroupAsPrev || isDefault) {
      ctx.beginPath();
      ctx.moveTo(lg.x, trackTop);
      ctx.lineTo(lg.x, judgeY);
      ctx.stroke();
    }
  }

  // Outer & inner themed rail frame drawn last so edges stay crisp over patterns.
  if (!isDefault) {
    ctx.strokeStyle = c.border;
    ctx.lineWidth = 2;
    ctx.strokeRect(grp.x, trackTop, grp.w, totalH);
    ctx.strokeStyle = c.borderInner;
    ctx.lineWidth = 1;
    ctx.strokeRect(grp.x + 2.5, trackTop + 2.5, Math.max(0, grp.w - 5), Math.max(0, totalH - 5));
    // Crisp corner brackets
    const tick = Math.min(10, Math.floor(grp.w * 0.08));
    if (tick >= 4) {
      ctx.strokeStyle = c.judgeCore;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(grp.x, trackTop + tick);
      ctx.lineTo(grp.x, trackTop);
      ctx.lineTo(grp.x + tick, trackTop);
      ctx.moveTo(grp.x + grp.w - tick, trackTop);
      ctx.lineTo(grp.x + grp.w, trackTop);
      ctx.lineTo(grp.x + grp.w, trackTop + tick);
      ctx.stroke();
    }
  }
}

/**
 * Draws the themed judgment line across a group rectangle (zero shadowBlur).
 */
export function drawLaneJudgeBar(
  ctx: CanvasRenderingContext2D,
  skin: LaneSkin,
  x: number,
  w: number,
  judgeY: number,
  isClassic: boolean,
  chronoState: 'normal' | 'bullet' | 'overclock' = 'normal'
): void {
  if (skin.id === 'classic') {
    if (isClassic && chronoState === 'normal') {
      ctx.fillStyle = 'rgba(37, 99, 235, 0.38)';
      ctx.fillRect(x + 2, judgeY - 5, w - 4, 10);
      ctx.fillStyle = '#2563eb';
      ctx.fillRect(x + 2, judgeY - 3, w - 4, 6);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(x + 2, judgeY - 2, w - 4, 3);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x + 2, judgeY - 1, w - 4, 1);
    } else {
      ctx.fillStyle =
        chronoState === 'bullet'
          ? 'rgba(56, 189, 248, 0.34)'
          : chronoState === 'overclock'
          ? 'rgba(250, 204, 21, 0.34)'
          : 'rgba(244, 63, 94, 0.28)';
      ctx.fillRect(x + 1, judgeY - 7, w - 2, 14);
      ctx.fillStyle =
        chronoState === 'bullet' ? '#38bdf8' : chronoState === 'overclock' ? '#f59e0b' : '#fb7185';
      ctx.fillRect(x + 1, judgeY - 3, w - 2, 6);
      ctx.fillStyle = '#fff1f2';
      ctx.fillRect(x + 2, judgeY - 1, w - 4, 2);
    }
    return;
  }

  const c = skin.colors;
  const glow =
    chronoState === 'bullet'
      ? 'rgba(56, 189, 248, 0.34)'
      : chronoState === 'overclock'
      ? 'rgba(250, 204, 21, 0.34)'
      : c.judgeGlow;
  const main =
    chronoState === 'bullet' ? '#38bdf8' : chronoState === 'overclock' ? '#f59e0b' : c.judgeMain;
  const core = chronoState === 'normal' ? c.judgeCore : '#fff1f2';

  const pad = isClassic ? 2 : 1;
  ctx.fillStyle = glow;
  ctx.fillRect(x + pad, judgeY - (isClassic ? 6 : 7), w - pad * 2, isClassic ? 12 : 14);
  ctx.fillStyle = main;
  ctx.fillRect(x + pad, judgeY - 3, w - pad * 2, 6);
  ctx.fillStyle = core;
  ctx.fillRect(x + 2, judgeY - 1, w - 4, isClassic ? 1.5 : 2);
}

/**
 * Draws a compact miniature track preview inside a picker tile or trigger button.
 */
export function drawLaneSample(
  ctx: CanvasRenderingContext2D,
  skin: LaneSkin,
  w: number,
  h: number,
  patternOpacity = 1
): void {
  const padX = 4;
  const padY = 4;
  const gx = padX;
  const gw = Math.max(20, w - padX * 2);
  const trackH = Math.max(24, h - padY * 2 - 8);
  const totalH = h - padY * 2;
  const colW = gw / 4;
  const lanes: LaneColumnLike[] = [
    { x: gx, width: colW, isScratch: false, isBlueKey: false, side: 'left' },
    { x: gx + colW, width: colW, isScratch: false, isBlueKey: true, side: 'left' },
    { x: gx + colW * 2, width: colW, isScratch: false, isBlueKey: true, side: 'left' },
    { x: gx + colW * 3, width: colW, isScratch: true, isBlueKey: false, side: 'left' },
  ];
  ctx.clearRect(0, 0, w, h);
  drawLaneGroupSurface(
    ctx,
    skin,
    { x: gx, w: gw, side: 'left' },
    lanes,
    padY,
    trackH,
    totalH,
    0.94,
    false,
    patternOpacity
  );

  // One tiny measure line for visual rhythm context
  ctx.strokeStyle = skin.colors.measureLine;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(gx + 1, padY + trackH * 0.42);
  ctx.lineTo(gx + gw - 1, padY + trackH * 0.42);
  ctx.stroke();

  // Miniature judge bar
  drawLaneJudgeBar(ctx, skin, gx, gw, padY + trackH, false);

  // Subtle keybed glow dots at the bottom
  for (let i = 0; i < 4; i++) {
    const lx = gx + i * colW + 3;
    const lw = Math.max(4, colW - 6);
    const rgb = i === 3 ? skin.colors.beamScratch : i === 1 || i === 2 ? skin.colors.beamAccent : skin.colors.beamMain;
    ctx.fillStyle = `rgba(${rgb}, 0.55)`;
    ctx.fillRect(lx, padY + trackH + 3, lw, 3);
  }
}
