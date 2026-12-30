import { describe, expect, it } from 'vitest';
import { CanvasRenderer, type LayoutMetrics } from '../../engine/CanvasRenderer';
import {
  computeTouchGroups,
  hitTestLaneTarget,
  isPointWithinLaneHysteresis,
  TOUCH_HOLD_HYSTERESIS_PX,
  TOUCH_HYSTERESIS_PX,
  TOUCH_OUTER_MARGIN_X_PX,
} from '../TouchHitTest';

function buildPortrait4KMetrics(width = 402, height = 874): LayoutMetrics {
  const renderer = new CanvasRenderer();
  const layout = renderer.computeLayout(
    width,
    height,
    'split-center',
    '4k',
    false,
    1,
    'touch-wide',
    'right',
    { safeArea: { top: 59, right: 0, bottom: 34, left: 0 } }
  );
  return {
    ...layout,
    videoRect: layout.videoRect,
  };
}

describe('iPhone 16 Pro portrait 4K touch hit-testing', () => {
  it('keeps outermost portrait lanes at least 14px away from screen bezels', () => {
    const m = buildPortrait4KMetrics(402, 874);
    expect(m.isPortraitMobile).toBe(true);
    expect(m.lanes[0].x).toBeGreaterThanOrEqual(14);
    const rightmost = m.lanes[m.lanes.length - 1];
    expect(402 - (rightmost.x + rightmost.width)).toBeGreaterThanOrEqual(14);
  });

  it('extends touch groups and hitTestLaneTarget all the way to the bottom edge with zero dead zone', () => {
    const w = 402;
    const h = 874;
    const m = buildPortrait4KMetrics(w, h);
    const groups = computeTouchGroups(m, w, h, 'solo', false);
    expect(groups).toHaveLength(1);
    expect(groups[0].top + groups[0].height).toBe(h);
    expect(groups[0].x).toBe(0);
    expect(groups[0].w).toBe(w);

    // Taps far below the key deck (inside the former bottom HUD dead zone) still hit the lane.
    for (const lane of m.lanes) {
      const cx = lane.x + lane.width / 2;
      expect(hitTestLaneTarget(cx, h - 10, w, h, m, 'solo')).toEqual({
        player: 1,
        lane: lane.lane,
      });
    }

    // Taps along the outer left & right screen edges still resolve to lanes 0 and 3.
    expect(hitTestLaneTarget(2, m.judgeY + 20, w, h, m, 'solo')).toEqual({
      player: 1,
      lane: 0,
    });
    expect(hitTestLaneTarget(w - 2, m.judgeY + 20, w, h, m, 'solo')).toEqual({
      player: 1,
      lane: 3,
    });
  });

  it('matches outer margin between computeTouchGroups and hitTestLaneTarget', () => {
    const w = 402;
    const h = 874;
    const m = buildPortrait4KMetrics(w, h);
    // Simulate a narrower one-hand track so outer margins sit inside the viewport
    const renderer = new CanvasRenderer();
    const oneHand = renderer.computeLayout(
      w,
      h,
      'split-center',
      '4k',
      false,
      1,
      'touch-wide',
      'right',
      { safeArea: { top: 59, right: 0, bottom: 34, left: 0 }, oneHandMode: 'right' }
    );
    const groups = computeTouchGroups(oneHand, w, h, 'solo', false);
    const leftEdgeInside = groups[0].x + 1;
    expect(hitTestLaneTarget(leftEdgeInside, oneHand.judgeY, w, h, oneHand, 'solo')).toEqual({
      player: 1,
      lane: 0,
    });
    // Just past the ±32px outer margin is cleanly outside
    expect(hitTestLaneTarget(oneHand.lanes[0].x - TOUCH_OUTER_MARGIN_X_PX - 5, oneHand.judgeY, w, h, oneHand, 'solo')).toBeNull();
    // Unused import safeguard
    expect(m.lanes).toHaveLength(4);
  });

  it('uses relaxed hysteresis (20px normal, 26px hold) to prevent rapid-tap micro-roll drops', () => {
    const w = 402;
    const h = 874;
    const m = buildPortrait4KMetrics(w, h);
    const lane1 = m.lanes[1];
    const justPastOld12 = lane1.x + lane1.width + 16;
    const insideHold26 = lane1.x + lane1.width + 24;
    const farOutside = lane1.x + lane1.width + 32;

    expect(TOUCH_HYSTERESIS_PX).toBe(20);
    expect(TOUCH_HOLD_HYSTERESIS_PX).toBe(26);
    expect(
      isPointWithinLaneHysteresis(justPastOld12, h - 20, { player: 1, lane: 1 }, w, h, m, 'solo', false)
    ).toBe(true);
    expect(
      isPointWithinLaneHysteresis(insideHold26, h - 20, { player: 1, lane: 1 }, w, h, m, 'solo', false)
    ).toBe(false);
    expect(
      isPointWithinLaneHysteresis(insideHold26, h - 20, { player: 1, lane: 1 }, w, h, m, 'solo', true)
    ).toBe(true);
    expect(
      isPointWithinLaneHysteresis(farOutside, h - 20, { player: 1, lane: 1 }, w, h, m, 'solo', true)
    ).toBe(false);
  });
});
