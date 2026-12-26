import { describe, expect, it } from 'vitest';
import type { ChartNote, KeyMode } from '../../types/chart';
import {
  BRIDGE_LOCK_PROGRESS,
  CROSS_MIN_INTERVAL_MS,
  CROSS_MIN_START_MS,
  assignCrossBridgeOrigins,
  computeBridgeTrajectory,
} from '../CrossNotePlanner';
import {
  CHRONO_DEFAULT_COOLDOWN_MS,
  CHRONO_DRAIN_PER_SEC,
  CHRONO_INITIAL_ENERGY,
  CHRONO_MAX_ENERGY,
  CHRONO_MIN_ACTIVATE_ENERGY,
  ChronoWarpController,
} from '../ChronoWarpController';

function makeNote(
  index: number,
  lane: number,
  timeMs: number,
  endTimeMs?: number
): ChartNote {
  return {
    id: `n-${index}`,
    lane,
    timeMs,
    ...(endTimeMs !== undefined ? { endTimeMs } : {}),
  };
}

function buildTestChartNotes(count: number, keyMode: KeyMode, startMs = 0, stepMs = 250): ChartNote[] {
  const laneCount = keyMode === '5k+s' ? 6 : 4;
  const notes: ChartNote[] = [];
  for (let i = 0; i < count; i++) {
    const timeMs = startMs + i * stepMs;
    const lane = i % laneCount;
    // 每隔 10 顆穿插一顆長押，測試是否被正確排除
    const isLong = i % 10 === 5;
    notes.push(makeNote(i, lane, timeMs, isLong ? timeMs + 600 : undefined));
  }
  return notes;
}

describe('CrossNotePlanner', () => {
  describe('assignCrossBridgeOrigins', () => {
    it('避開開頭 8 秒與所有長押，且不修改原譜面陣列（5k+s）', () => {
      const notes = buildTestChartNotes(220, '5k+s', 0, 250);
      // 刻意打亂順序驗證函式不原地排序修改原陣列
      const shuffled = [...notes].reverse();
      const snapshotBefore = JSON.stringify(shuffled);

      const origins = assignCrossBridgeOrigins(shuffled, '5k+s');

      expect(JSON.stringify(shuffled)).toBe(snapshotBefore);
      expect(origins.size).toBeGreaterThan(0);

      const noteById = new Map(shuffled.map((n) => [n.id, n]));
      const pickedTimes: number[] = [];

      for (const [noteId, originLane] of origins.entries()) {
        const note = noteById.get(noteId);
        expect(note).toBeDefined();
        if (!note) continue;

        // 必不在開頭 8 秒內
        expect(note.timeMs).toBeGreaterThanOrEqual(CROSS_MIN_START_MS);
        // 必不是長押
        expect(note.endTimeMs).toBeUndefined();
        // 5k+s 對側檢查：左群 0..2 <-> 右群 3..5
        if (note.lane <= 2) {
          expect(originLane).toBeGreaterThanOrEqual(3);
          expect(originLane).toBeLessThanOrEqual(5);
        } else {
          expect(originLane).toBeGreaterThanOrEqual(0);
          expect(originLane).toBeLessThanOrEqual(2);
        }
        pickedTimes.push(note.timeMs);
      }

      // 驗證挑選比例適度（約每 16~24 顆合格單鍵挑 1 顆）
      const eligibleSingles = shuffled.filter(
        (n) => n.timeMs >= CROSS_MIN_START_MS && n.endTimeMs === undefined
      );
      const ratio = eligibleSingles.length / origins.size;
      expect(ratio).toBeGreaterThanOrEqual(15);
      expect(ratio).toBeLessThanOrEqual(26);

      // 驗證相鄰跨軌音符具備安全時間間隔
      pickedTimes.sort((a, b) => a - b);
      for (let i = 1; i < pickedTimes.length; i++) {
        expect(pickedTimes[i] - pickedTimes[i - 1]).toBeGreaterThanOrEqual(CROSS_MIN_INTERVAL_MS);
      }
    });

    it('5k+s 右轉盤配置（BM98 原味）正確在左群 [1,2,3] 與右群 [4,5,0] 間跨側配對', () => {
      const notes = buildTestChartNotes(160, '5k+s', 8_000, 220);
      const origins = assignCrossBridgeOrigins(notes, '5k+s', 'right');
      expect(origins.size).toBeGreaterThan(0);

      const leftSet = new Set([1, 2, 3]);
      const rightSet = new Set([4, 5, 0]);
      const noteById = new Map(notes.map((n) => [n.id, n]));
      for (const [noteId, originLane] of origins.entries()) {
        const note = noteById.get(noteId)!;
        if (leftSet.has(note.lane)) {
          expect(rightSet.has(originLane)).toBe(true);
        } else {
          expect(leftSet.has(originLane)).toBe(true);
        }
      }
    });

    it('4k 模式正確配對對側軌道（0..1 <-> 2..3）', () => {
      const notes = buildTestChartNotes(160, '4k', 8_000, 220);
      const origins = assignCrossBridgeOrigins(notes, '4k');
      expect(origins.size).toBeGreaterThan(0);

      const noteById = new Map(notes.map((n) => [n.id, n]));
      for (const [noteId, originLane] of origins.entries()) {
        const note = noteById.get(noteId)!;
        if (note.lane <= 1) {
          expect(originLane).toBeGreaterThanOrEqual(2);
          expect(originLane).toBeLessThanOrEqual(3);
        } else {
          expect(originLane).toBeGreaterThanOrEqual(0);
          expect(originLane).toBeLessThanOrEqual(1);
        }
      }
    });

    it('所有音符皆在 8 秒內或皆為長押時回傳空 Map', () => {
      const earlyNotes = buildTestChartNotes(40, '5k+s', 0, 150); // 最大時間 5850ms < 8000ms
      expect(assignCrossBridgeOrigins(earlyNotes, '5k+s').size).toBe(0);

      const allLongNotes = Array.from({ length: 40 }, (_, i) =>
        makeNote(i, i % 4, 10_000 + i * 300, 10_500 + i * 300)
      );
      expect(assignCrossBridgeOrigins(allLongNotes, '4k').size).toBe(0);
    });
  });

  describe('computeBridgeTrajectory', () => {
    const originX = 120;
    const targetX = 880;
    const trackTop = 60;
    const judgeY = 660;
    const centerArcX = 500;

    it('progress01 < 0.82 時沿二次貝茲曲線橫越中央並提供 4 段遞減尾焰殘影', () => {
      const start = computeBridgeTrajectory(0, originX, targetX, trackTop, judgeY, centerArcX);
      expect(start.inBridge).toBe(true);
      expect(start.x).toBeCloseTo(originX, 5);
      expect(start.y).toBeCloseTo(trackTop, 5);
      expect(start.trail).toHaveLength(4);

      // 飛越中點（progress01 = 0.41 => u = 0.5）：對稱起終點應正好經過 centerArcX
      const mid = computeBridgeTrajectory(0.41, originX, targetX, trackTop, judgeY, centerArcX);
      expect(mid.inBridge).toBe(true);
      expect(mid.x).toBeCloseTo(centerArcX, 5);
      expect(mid.scale).toBeGreaterThan(1.1);
      expect(mid.trail).toHaveLength(4);
      // 尾焰透明度嚴格遞減且 Y 座標位於本體後方（較小）
      for (let i = 0; i < mid.trail.length; i++) {
        expect(mid.trail[i].y).toBeLessThan(mid.y);
        if (i > 0) {
          expect(mid.trail[i].alpha).toBeLessThan(mid.trail[i - 1].alpha);
        }
      }
    });

    it('progress01 >= 0.82 時精準鎖回 x = targetX，直落至判定線不漂移', () => {
      const atLock = computeBridgeTrajectory(
        BRIDGE_LOCK_PROGRESS,
        originX,
        targetX,
        trackTop,
        judgeY,
        centerArcX
      );
      expect(atLock.inBridge).toBe(false);
      expect(atLock.x).toBe(targetX);
      expect(atLock.y).toBeCloseTo(trackTop + BRIDGE_LOCK_PROGRESS * (judgeY - trackTop), 5);
      expect(atLock.scale).toBe(1);
      expect(atLock.alpha).toBe(1);
      expect(atLock.trail).toHaveLength(0);

      for (const p of [0.85, 0.92, 1.0, 1.04]) {
        const res = computeBridgeTrajectory(p, originX, targetX, trackTop, judgeY, centerArcX);
        expect(res.inBridge).toBe(false);
        expect(res.x).toBe(targetX);
        expect(res.y).toBeCloseTo(trackTop + p * (judgeY - trackTop), 5);
      }

      // 確認 0.82 交界點前極限與鎖定點連續無瞬移
      const justBefore = computeBridgeTrajectory(
        BRIDGE_LOCK_PROGRESS - 1e-5,
        originX,
        targetX,
        trackTop,
        judgeY,
        centerArcX
      );
      expect(Math.abs(justBefore.x - atLock.x)).toBeLessThan(0.1);
      expect(Math.abs(justBefore.y - atLock.y)).toBeLessThan(0.1);
    });
  });
});

describe('ChronoWarpController', () => {
  it('開局預設能量 40、狀態 normal、冷卻 650ms、倍率皆為 1.0', () => {
    const ctrl = new ChronoWarpController();
    expect(ctrl.energy).toBe(CHRONO_INITIAL_ENERGY);
    expect(ctrl.state).toBe('normal');
    expect(ctrl.cooldownMs).toBe(CHRONO_DEFAULT_COOLDOWN_MS);
    expect(ctrl.getPlaybackRate()).toBe(1.0);
    expect(ctrl.getScoreMultiplier()).toBe(1.0);

    const snap = ctrl.getSnapshot(0);
    expect(snap.energy).toBe(40);
    expect(snap.maxEnergy).toBe(CHRONO_MAX_ENERGY);
    expect(snap.canActivate).toBe(true);
    expect(snap.remainingCooldownMs).toBe(0);
  });

  it('onJudge 依判定正確充能（P-GREAT +7、GREAT +3、其餘 +0，上限 100）', () => {
    const ctrl = new ChronoWarpController({ initialEnergy: 0 });
    expect(ctrl.onJudge('P-GREAT')).toBe(7);
    expect(ctrl.onJudge('GREAT')).toBe(10);
    expect(ctrl.onJudge('GOOD')).toBe(10);
    expect(ctrl.onJudge('BAD')).toBe(10);
    expect(ctrl.onJudge('POOR')).toBe(10);

    for (let i = 0; i < 20; i++) {
      ctrl.onJudge('P-GREAT');
    }
    expect(ctrl.energy).toBe(100);
  });

  it('能量不足 25 時無法啟動，達到 25 即可啟動 bullet / overclock 並套用正確速度與分數倍率', () => {
    const ctrl = new ChronoWarpController({ initialEnergy: CHRONO_MIN_ACTIVATE_ENERGY - 1 });
    expect(ctrl.activate('bullet', 1_000)).toBe(false);
    expect(ctrl.state).toBe('normal');

    ctrl.onJudge('GREAT'); // 24 + 3 = 27 >= 25
    expect(ctrl.activate('bullet', 1_000)).toBe(true);
    expect(ctrl.state).toBe('bullet');
    expect(ctrl.getPlaybackRate()).toBe(0.75);
    expect(ctrl.getScoreMultiplier()).toBe(0.7);

    // 超過冷卻 650ms 後切至 overclock
    expect(ctrl.activate('overclock', 1_700)).toBe(true);
    expect(ctrl.state).toBe('overclock');
    expect(ctrl.getPlaybackRate()).toBe(1.25);
    expect(ctrl.getScoreMultiplier()).toBe(1.5);
  });

  it('冷卻保護：切換後 650ms 內禁止再次啟動或切換模式，期滿後恢復可切換', () => {
    const ctrl = new ChronoWarpController({ initialEnergy: 80 });
    expect(ctrl.activate('bullet', 2_000)).toBe(true);
    // 300ms 後（< 650ms）不可直接切 overclock
    expect(ctrl.activate('overclock', 2_300)).toBe(false);
    expect(ctrl.state).toBe('bullet');
    expect(ctrl.getRemainingCooldownMs(2_300)).toBe(350);

    // 手動解除後亦觸發 650ms 防抖冷卻保護 YouTube 倍速切換
    expect(ctrl.deactivate(2_500)).toBe(true);
    expect(ctrl.state).toBe('normal');
    expect(ctrl.getPlaybackRate()).toBe(1.0);
    expect(ctrl.activate('overclock', 3_000)).toBe(false); // 間隔 500ms < 650ms
    expect(ctrl.getSnapshot(3_000).canActivate).toBe(false);

    // 間隔滿 650ms（3150ms）後成功啟動
    expect(ctrl.getSnapshot(3_150).canActivate).toBe(true);
    expect(ctrl.activate('overclock', 3_150)).toBe(true);
    expect(ctrl.state).toBe('overclock');
  });

  it('運作時每秒消耗 16 能量，歸零時自動平滑恢復為 1.0x normal 並回報 changed = true', () => {
    const ctrl = new ChronoWarpController({ initialEnergy: 40 });
    expect(ctrl.activate('overclock', 1_000)).toBe(true);

    // 運作 1 秒：消耗 16 -> 剩 24
    const step1 = ctrl.update(1.0, 2_000);
    expect(step1).toEqual({ changed: false, rate: 1.25, state: 'overclock' });
    expect(ctrl.energy).toBeCloseTo(40 - CHRONO_DRAIN_PER_SEC, 5);

    // 再運作 1 秒：剩 8
    const step2 = ctrl.update(1.0, 3_000);
    expect(step2).toEqual({ changed: false, rate: 1.25, state: 'overclock' });
    expect(ctrl.energy).toBeCloseTo(8, 5);

    // 再運作 0.5 秒：8 - 8 = 0 -> 自動歸零恢復 normal 1.0x
    const step3 = ctrl.update(0.5, 3_500);
    expect(step3).toEqual({ changed: true, rate: 1.0, state: 'normal' });
    expect(ctrl.energy).toBe(0);
    expect(ctrl.state).toBe('normal');
    expect(ctrl.getPlaybackRate()).toBe(1.0);
    expect(ctrl.getScoreMultiplier()).toBe(1.0);

    // 恢復 normal 後繼續 update 不再消耗也不觸發 changed
    const step4 = ctrl.update(1.0, 4_500);
    expect(step4).toEqual({ changed: false, rate: 1.0, state: 'normal' });
  });
});
