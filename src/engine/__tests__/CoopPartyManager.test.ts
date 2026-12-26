import { describe, expect, it } from 'vitest';
import {
  CoopTracker,
  getVersusKeyToPlayerLane,
  mapTabletopTouch,
} from '../CoopPartyManager';

describe('CoopTracker', () => {
  it('5k+s 模式正確劃分 P1 (轉盤+K1+K2) 與 P2 (K3+K4+K5) 歸屬並累計數據', () => {
    const tracker = new CoopTracker('5k+s');

    expect(tracker.getPlayerForLane(0)).toBe(1);
    expect(tracker.getPlayerForLane(1)).toBe(1);
    expect(tracker.getPlayerForLane(2)).toBe(1);
    expect(tracker.getPlayerForLane(3)).toBe(2);
    expect(tracker.getPlayerForLane(4)).toBe(2);
    expect(tracker.getPlayerForLane(5)).toBe(2);

    expect(tracker.recordJudge(0, 'P-GREAT')).toBe(1);
    expect(tracker.recordJudge(1, 'GREAT')).toBe(1);
    expect(tracker.recordJudge(2, 'BAD')).toBe(1);
    expect(tracker.recordJudge(3, 'P-GREAT')).toBe(2);
    expect(tracker.recordJudge(4, 'GOOD')).toBe(2);
    expect(tracker.recordJudge(5, 'POOR')).toBe(2);
    expect(tracker.recordEvent({ lane: 5, grade: 'POOR' })).toBe(2);

    const report = tracker.buildBlameReport(false);
    expect(report.p1Perfects).toBe(1);
    expect(report.p1Hits).toBe(2);
    expect(report.p1Misses).toBe(1);
    expect(report.p2Perfects).toBe(1);
    expect(report.p2Hits).toBe(2);
    expect(report.p2Misses).toBe(2);
    expect(report.culprit).toBe('P2');
    expect(report.headline).toContain('P2');
    expect(report.headline).toContain('2');
  });

  it('4k 模式正確劃分 P1 (左2軌 0,1) 與 P2 (右2軌 2,3) 歸屬', () => {
    const tracker = new CoopTracker('4k');

    expect(tracker.recordJudge(0, 'P-GREAT')).toBe(1);
    expect(tracker.recordJudge(1, 'POOR')).toBe(1);
    expect(tracker.recordJudge(1, 'BAD')).toBe(1);
    expect(tracker.recordJudge(2, 'GREAT')).toBe(2);
    expect(tracker.recordJudge(3, 'P-GREAT')).toBe(2);

    const report = tracker.buildBlameReport(true, 48.4);
    expect(report.p1Hits).toBe(1);
    expect(report.p1Perfects).toBe(1);
    expect(report.p1Misses).toBe(2);
    expect(report.p2Hits).toBe(2);
    expect(report.p2Perfects).toBe(1);
    expect(report.p2Misses).toBe(0);
    expect(report.culprit).toBe('P1');
    expect(report.headline).toContain('P1');
    expect(report.headline).toContain('48%');
  });

  it('5k+s 模式 P1 大量漏接轉盤翻車時產出轉盤專屬戰犯文案', () => {
    const tracker = new CoopTracker('5k+s');
    for (let i = 0; i < 4; i++) {
      tracker.recordJudge(0, 'POOR');
    }
    tracker.recordJudge(3, 'P-GREAT');

    const report = tracker.buildBlameReport(true, 73);
    expect(report.culprit).toBe('P1');
    expect(report.p1Misses).toBe(4);
    expect(report.headline).toContain('轉盤');
    expect(report.headline).toContain('4');
    expect(report.headline).toContain('73%');
  });

  it('5k+s 右轉盤模式正確劃分 P1 (K1+K2+K3) 與 P2 (K4+K5+轉盤) 並在 P2 漏轉盤時產出 P2 轉盤戰犯文案', () => {
    const tracker = new CoopTracker('5k+s', 'right');

    expect(tracker.getPlayerForLane(1)).toBe(1);
    expect(tracker.getPlayerForLane(2)).toBe(1);
    expect(tracker.getPlayerForLane(3)).toBe(1);
    expect(tracker.getPlayerForLane(4)).toBe(2);
    expect(tracker.getPlayerForLane(5)).toBe(2);
    expect(tracker.getPlayerForLane(0)).toBe(2);

    for (let i = 0; i < 4; i++) {
      expect(tracker.recordJudge(0, 'POOR')).toBe(2);
    }
    expect(tracker.recordJudge(1, 'P-GREAT')).toBe(1);

    const report = tracker.buildBlameReport(true, 62);
    expect(report.culprit).toBe('P2');
    expect(report.p2Misses).toBe(4);
    expect(report.headline).toContain('P2');
    expect(report.headline).toContain('轉盤');
    expect(report.headline).toContain('62%');
  });

  it('雙方失誤次數相同（含零失誤）時判定為 TIE 並支援 reset()', () => {
    const tracker = new CoopTracker('4k');
    tracker.recordJudge(0, 'P-GREAT');
    tracker.recordJudge(1, 'P-GREAT');
    tracker.recordJudge(2, 'P-GREAT');
    tracker.recordJudge(3, 'GREAT');

    const perfectReport = tracker.buildBlameReport(false);
    expect(perfectReport.culprit).toBe('TIE');
    expect(perfectReport.p1Misses).toBe(0);
    expect(perfectReport.p2Misses).toBe(0);
    expect(perfectReport.headline).toContain('零失誤');

    tracker.recordJudge(0, 'POOR');
    tracker.recordJudge(2, 'BAD');
    const tiedFail = tracker.buildBlameReport(true, 80);
    expect(tiedFail.culprit).toBe('TIE');
    expect(tiedFail.p1Misses).toBe(1);
    expect(tiedFail.p2Misses).toBe(1);
    expect(tiedFail.headline).toContain('80%');

    tracker.reset();
    const afterReset = tracker.buildBlameReport(false);
    expect(afterReset.p1Hits).toBe(0);
    expect(afterReset.p2Hits).toBe(0);
    expect(afterReset.p1Misses).toBe(0);
    expect(afterReset.p2Misses).toBe(0);
    expect(afterReset.culprit).toBe('TIE');
  });
});

describe('getVersusKeyToPlayerLane', () => {
  it('正確對應 P1 (A/S/D/F) 與 P2 (J/K/L/; 及方向鍵) 的 4K 鍵位', () => {
    expect(getVersusKeyToPlayerLane('KeyA')).toEqual({ player: 1, lane: 0 });
    expect(getVersusKeyToPlayerLane('KeyS')).toEqual({ player: 1, lane: 1 });
    expect(getVersusKeyToPlayerLane('KeyD')).toEqual({ player: 1, lane: 2 });
    expect(getVersusKeyToPlayerLane('KeyF')).toEqual({ player: 1, lane: 3 });

    expect(getVersusKeyToPlayerLane('KeyJ')).toEqual({ player: 2, lane: 0 });
    expect(getVersusKeyToPlayerLane('KeyK')).toEqual({ player: 2, lane: 1 });
    expect(getVersusKeyToPlayerLane('KeyL')).toEqual({ player: 2, lane: 2 });
    expect(getVersusKeyToPlayerLane('Semicolon')).toEqual({ player: 2, lane: 3 });

    expect(getVersusKeyToPlayerLane('ArrowLeft')).toEqual({ player: 2, lane: 0 });
    expect(getVersusKeyToPlayerLane('ArrowDown')).toEqual({ player: 2, lane: 1 });
    expect(getVersusKeyToPlayerLane('ArrowUp')).toEqual({ player: 2, lane: 2 });
    expect(getVersusKeyToPlayerLane('ArrowRight')).toEqual({ player: 2, lane: 3 });
  });

  it('未綁定按鍵回傳 null', () => {
    expect(getVersusKeyToPlayerLane('Space')).toBeNull();
    expect(getVersusKeyToPlayerLane('KeyZ')).toBeNull();
    expect(getVersusKeyToPlayerLane('Enter')).toBeNull();
    expect(getVersusKeyToPlayerLane('')).toBeNull();
  });
});

describe('mapTabletopTouch', () => {
  it('下半場 (y >= height / 2) 正確由左至右對映為 P1 軌道', () => {
    const width = 400;
    const height = 800;

    expect(mapTabletopTouch(10, 400, width, height, 4)).toEqual({ player: 1, lane: 0 });
    expect(mapTabletopTouch(150, 500, width, height, 4)).toEqual({ player: 1, lane: 1 });
    expect(mapTabletopTouch(250, 650, width, height, 4)).toEqual({ player: 1, lane: 2 });
    expect(mapTabletopTouch(390, 799, width, height, 4)).toEqual({ player: 1, lane: 3 });
    expect(mapTabletopTouch(400, 800, width, height, 4)).toEqual({ player: 1, lane: 3 });
  });

  it('上半場 (y < height / 2) 正確對映為 P2 且 X 座標左右鏡像翻轉', () => {
    const width = 400;
    const height = 800;

    // 螢幕最左側對 180° 對坐的 P2 而言是最右側軌道 (lane 3)
    expect(mapTabletopTouch(0, 0, width, height, 4)).toEqual({ player: 2, lane: 3 });
    expect(mapTabletopTouch(50, 200, width, height, 4)).toEqual({ player: 2, lane: 3 });
    expect(mapTabletopTouch(150, 200, width, height, 4)).toEqual({ player: 2, lane: 2 });
    expect(mapTabletopTouch(250, 200, width, height, 4)).toEqual({ player: 2, lane: 1 });
    expect(mapTabletopTouch(350, 399, width, height, 4)).toEqual({ player: 2, lane: 0 });
    expect(mapTabletopTouch(400, 100, width, height, 4)).toEqual({ player: 2, lane: 0 });
  });

  it('支援 6 軌 (5k+s) 鏡像對映並安全擋掉越界或無效參數', () => {
    expect(mapTabletopTouch(10, 100, 600, 1000, 6)).toEqual({ player: 2, lane: 5 });
    expect(mapTabletopTouch(590, 100, 600, 1000, 6)).toEqual({ player: 2, lane: 0 });
    expect(mapTabletopTouch(10, 700, 600, 1000, 6)).toEqual({ player: 1, lane: 0 });
    expect(mapTabletopTouch(590, 700, 600, 1000, 6)).toEqual({ player: 1, lane: 5 });

    expect(mapTabletopTouch(-1, 100, 400, 800, 4)).toBeNull();
    expect(mapTabletopTouch(401, 100, 400, 800, 4)).toBeNull();
    expect(mapTabletopTouch(100, -5, 400, 800, 4)).toBeNull();
    expect(mapTabletopTouch(100, 801, 400, 800, 4)).toBeNull();
    expect(mapTabletopTouch(100, 100, 0, 800, 4)).toBeNull();
    expect(mapTabletopTouch(100, 100, 400, 0, 4)).toBeNull();
    expect(mapTabletopTouch(100, 100, 400, 800, 0)).toBeNull();
    expect(mapTabletopTouch(Number.NaN, 100, 400, 800, 4)).toBeNull();
  });
});
