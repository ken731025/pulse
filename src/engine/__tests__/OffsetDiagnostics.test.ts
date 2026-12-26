import { describe, expect, it } from 'vitest';
import {
  CALIBRATION_BEAT_INTERVAL_MS,
  OFFSET_MAX_MS,
  OFFSET_MIN_MS,
  analyzeTimingDeltas,
  clampOffsetMs,
  foldBluetoothTapDelta,
} from '../OffsetDiagnostics';

describe('OffsetDiagnostics (藍牙延遲校正與甩 Beat 鑑定)', () => {
  it('foldBluetoothTapDelta 在 750ms 週期下正確保留 +280ms ~ +480ms 藍牙大延遲，不誤折成負值', () => {
    expect(CALIBRATION_BEAT_INTERVAL_MS).toBe(750);
    expect(foldBluetoothTapDelta(0)).toBe(0);
    expect(foldBluetoothTapDelta(180)).toBe(180);
    expect(foldBluetoothTapDelta(280)).toBe(280);
    expect(foldBluetoothTapDelta(360)).toBe(360);
    expect(foldBluetoothTapDelta(480)).toBe(480);
    // 超過週期且落在下一拍前 180ms 視窗內 -> 判定為搶拍負值
    expect(foldBluetoothTapDelta(750 - 60)).toBe(-60);
    expect(foldBluetoothTapDelta(1500 - 120)).toBe(-120);
    // 多拍循環仍精準折疊
    expect(foldBluetoothTapDelta(750 * 3 + 225)).toBe(225);
  });

  it('穩定偏晚 (+180ms ± 10ms) 精準鑑定為 headphone-lag（耳機慢半拍）並給出正確補償值', () => {
    const deltas = [172, 185, 178, 182, 190, 176, 184, 179, 181, 183];
    const diag = analyzeTimingDeltas(deltas, 0, 6);

    expect(diag.verdict).toBe('headphone-lag');
    expect(diag.meanMs).toBeGreaterThanOrEqual(175);
    expect(diag.meanMs).toBeLessThanOrEqual(186);
    expect(diag.stdDevMs).toBeLessThanOrEqual(15);
    expect(diag.canAutoApply).toBe(true);
    expect(diag.suggestedOffsetMs).toBe(Math.round(diag.meanMs));
    expect(diag.headline).toContain('耳機慢半拍');
  });

  it('在已有 Offset (+150ms) 下依然穩定偏早 (-65ms)，正確鑑定 early-offset 並建議往回調至 +85ms', () => {
    const deltas = [-60, -72, -64, -68, -59, -66, -65, -67];
    const diag = analyzeTimingDeltas(deltas, 150, 6);

    expect(diag.verdict).toBe('early-offset');
    expect(diag.canAutoApply).toBe(true);
    expect(diag.suggestedOffsetMs).toBeGreaterThanOrEqual(80);
    expect(diag.suggestedOffsetMs).toBeLessThanOrEqual(90);
  });

  it('平均接近 0 但快慢劇烈起伏 (±75ms) 鑑定為 human-offbeat（耳機不背鍋，自己甩 beat）', () => {
    const deltas = [-85, 90, -70, 82, -95, 76, -68, 88, -74, 72];
    const diag = analyzeTimingDeltas(deltas, 180, 6);

    expect(diag.verdict).toBe('human-offbeat');
    expect(diag.stdDevMs).toBeGreaterThan(50);
    expect(diag.canAutoApply).toBe(false);
    expect(diag.headline).toContain('甩 beat');
  });

  it('同時偏晚 (+145ms) 且大幅飄移 (±60ms) 鑑定為 both-lag-and-offbeat（雙重暴擊）', () => {
    const deltas = [70, 210, 90, 200, 85, 220, 110, 195, 75, 215];
    const diag = analyzeTimingDeltas(deltas, 0, 6);

    expect(diag.verdict).toBe('both-lag-and-offbeat');
    expect(diag.canAutoApply).toBe(true);
    expect(diag.suggestedOffsetMs).toBeGreaterThanOrEqual(120);
  });

  it('平均與標準差皆小 (+3ms ± 9ms) 鑑定為 synced（人肉節拍器）', () => {
    const deltas = [-6, 8, 2, -4, 12, 5, -9, 10, 1, 4];
    const diag = analyzeTimingDeltas(deltas, 180, 6);

    expect(diag.verdict).toBe('synced');
    expect(diag.stdDevMs).toBeLessThanOrEqual(15);
    expect(diag.canAutoApply).toBe(false);
  });

  it('樣本數不足時回傳 insufficient，且 clampOffsetMs 嚴格夾限於 [-300, 500]', () => {
    const diag = analyzeTimingDeltas([180, 182], 0, 6);
    expect(diag.verdict).toBe('insufficient');
    expect(diag.canAutoApply).toBe(false);

    expect(clampOffsetMs(-999)).toBe(OFFSET_MIN_MS);
    expect(clampOffsetMs(999)).toBe(OFFSET_MAX_MS);
    expect(clampOffsetMs(NaN)).toBe(0);
  });

  it('穩健去極端值平均不會被單一離群手滑 (+450ms) 嚴重扭曲', () => {
    const deltas = [180, 182, 178, 181, 179, 183, 180, 450];
    const diag = analyzeTimingDeltas(deltas, 0, 6);
    expect(diag.meanMs).toBeGreaterThanOrEqual(178);
    expect(diag.meanMs).toBeLessThanOrEqual(185);
  });
});
