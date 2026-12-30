import { mapTabletopTouch, type PartyMode } from '../engine/CoopPartyManager';
import type { LayoutMetrics } from '../engine/CanvasRenderer';

export const TOUCH_OUTER_MARGIN_X_PX = 32;
export const TOUCH_TOP_MARGIN_PX = 24;
export const TOUCH_HYSTERESIS_PX = 20;
export const TOUCH_HOLD_HYSTERESIS_PX = 26;
export const SCRATCH_UNLOCK_DX_PX = 24;

export interface TouchTarget {
  player: 1 | 2;
  lane: number;
}

export interface TouchZoneRect {
  x: number;
  w: number;
  top: number;
  height: number;
}

/**
 * Computes DOM touch-zone rectangles aligned with hitTestLaneTarget.
 * Extends down to the bottom of the screen so taps slightly below the key deck never hit a dead zone.
 */
export function computeTouchGroups(
  metrics: LayoutMetrics,
  cssW: number,
  cssH: number,
  partyMode: PartyMode,
  hideVideo: boolean
): TouchZoneRect[] {
  if (partyMode === 'tabletop-180') {
    const topH = hideVideo
      ? Math.round(cssH / 2)
      : Math.max(40, Math.round(metrics.videoRect.y));
    const bottomTop = hideVideo
      ? Math.round(cssH / 2)
      : Math.min(cssH - 40, Math.round(metrics.videoRect.y + metrics.videoRect.h));
    return [
      { x: 0, w: cssW, top: 0, height: topH },
      { x: 0, w: cssW, top: bottomTop, height: Math.max(40, cssH - bottomTop) },
    ];
  }

  const top = Math.max(0, metrics.trackTop - TOUCH_TOP_MARGIN_PX);
  const height = Math.max(40, cssH - top);
  return metrics.groups.map((g) => {
    const x = Math.max(0, g.x - TOUCH_OUTER_MARGIN_X_PX);
    const right = Math.min(cssW, g.x + g.w + TOUCH_OUTER_MARGIN_X_PX);
    return {
      x,
      w: Math.max(0, right - x),
      top,
      height,
    };
  });
}

/**
 * Resolves a local canvas-relative point (x, y) into a player/lane hit target.
 * Extends to the bottom of the screen (rectH) and matches the ±32px outer margin in computeTouchGroups.
 */
export function hitTestLaneTarget(
  x: number,
  y: number,
  rectW: number,
  rectH: number,
  metrics: LayoutMetrics | null,
  partyMode: PartyMode
): TouchTarget | null {
  if (partyMode === 'tabletop-180') {
    return mapTabletopTouch(x, y, rectW, rectH, 4);
  }
  if (!metrics) return null;
  if (y < metrics.trackTop - TOUCH_TOP_MARGIN_PX || y > rectH) {
    return null;
  }

  const isSplitVersus = partyMode === 'versus-split';

  for (const lg of metrics.lanes) {
    if (x >= lg.x && x <= lg.x + lg.width) {
      const player: 1 | 2 = isSplitVersus && lg.side === 'right' ? 2 : 1;
      return { player, lane: lg.lane };
    }
  }

  let closestTarget: TouchTarget | null = null;
  let closestDist = TOUCH_OUTER_MARGIN_X_PX + 0.001;
  for (const lg of metrics.lanes) {
    const dist = x < lg.x ? lg.x - x : x > lg.x + lg.width ? x - (lg.x + lg.width) : 0;
    if (dist < closestDist) {
      closestDist = dist;
      const player: 1 | 2 = isSplitVersus && lg.side === 'right' ? 2 : 1;
      closestTarget = { player, lane: lg.lane };
    }
  }
  return closestTarget;
}

/**
 * Checks whether a moving finger is still comfortably inside its previous lane's hysteresis margin
 * so rapid taps with natural thumb roll do not prematurely release and drop notes.
 */
export function isPointWithinLaneHysteresis(
  x: number,
  y: number,
  prev: TouchTarget,
  rectW: number,
  rectH: number,
  metrics: LayoutMetrics | null,
  partyMode: PartyMode,
  holdingLong: boolean
): boolean {
  const hysteresisPx = holdingLong ? TOUCH_HOLD_HYSTERESIS_PX : TOUCH_HYSTERESIS_PX;

  if (partyMode === 'tabletop-180') {
    const halfH = rectH / 2;
    const inCorrectHalf =
      prev.player === 2 ? y <= halfH + hysteresisPx : y >= halfH - hysteresisPx;
    if (!inCorrectHalf) return false;
    const laneW = rectW / 4;
    const visualCol = prev.player === 2 ? 3 - prev.lane : prev.lane;
    const leftBound = visualCol * laneW;
    const rightBound = (visualCol + 1) * laneW;
    return x >= leftBound - hysteresisPx && x <= rightBound + hysteresisPx;
  }

  if (!metrics) return false;
  if (y < metrics.trackTop - TOUCH_TOP_MARGIN_PX - hysteresisPx || y > rectH + hysteresisPx) {
    return false;
  }

  const isSplitVersus = partyMode === 'versus-split';
  for (const lg of metrics.lanes) {
    const lgPlayer: 1 | 2 = isSplitVersus && lg.side === 'right' ? 2 : 1;
    if (lgPlayer === prev.player && lg.lane === prev.lane) {
      return x >= lg.x - hysteresisPx && x <= lg.x + lg.width + hysteresisPx;
    }
  }
  return false;
}
