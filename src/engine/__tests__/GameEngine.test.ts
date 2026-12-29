import { describe, expect, it } from 'vitest';
import type { PulseChart } from '../../types/chart';
import {
  GameEngine,
  JUDGE_WINDOWS_ARCADE,
  JUDGE_WINDOWS_MS,
} from '../GameEngine';

function createMockChart(notes: PulseChart['notes']): PulseChart {
  return {
    id: 'test-chart',
    title: 'TEST',
    artist: 'TEST',
    sourceType: 'builtin',
    keyMode: '5k+s',
    bpm: 120,
    durationMs: 10_000,
    difficulty: 'NORMAL',
    level: 5,
    offsetMs: 0,
    notes,
    bpmEvents: [{ timeMs: 0, bpm: 120, beat: 0 }],
    bgmEvents: [],
    bgaEvents: [],
  };
}

describe('GameEngine', () => {
  it('精準分類各判定視窗邊界 (預設黃金平衡 ±35ms PERFECT 與街機 ±22ms 模式)', () => {
    expect(JUDGE_WINDOWS_MS.PGREAT).toBe(35);
    expect(GameEngine.classifyDelta(0)).toBe('P-GREAT');
    expect(GameEngine.classifyDelta(35)).toBe('P-GREAT');
    expect(GameEngine.classifyDelta(36)).toBe('GREAT');
    expect(GameEngine.classifyDelta(75)).toBe('GREAT');
    expect(GameEngine.classifyDelta(120)).toBe('GOOD');
    expect(GameEngine.classifyDelta(165)).toBe('BAD');
    expect(GameEngine.classifyDelta(166)).toBeNull();

    // 街機嚴格模式仍維持 ±22ms 邊界
    expect(GameEngine.classifyDelta(22, JUDGE_WINDOWS_ARCADE)).toBe('P-GREAT');
    expect(GameEngine.classifyDelta(23, JUDGE_WINDOWS_ARCADE)).toBe('GREAT');
  });

  it('正確累積分數、Combo、FAST/SLOW 與 1,000,000 滿分計算', () => {
    const chart = createMockChart([
      { id: 'n1', lane: 1, timeMs: 1000 },
      { id: 'n2', lane: 2, timeMs: 2000 },
      { id: 'n3', lane: 0, timeMs: 3000 },
    ]);
    const engine = new GameEngine(chart, 'bm98-normal');

    const r1 = engine.handleLaneDown(1, 1032, 1032); // +32ms -> PERFECT (35ms 內)
    expect(r1.judged?.grade).toBe('P-GREAT');
    expect(engine.combo).toBe(1);

    const r2 = engine.handleLaneDown(2, 1945, 1945); // -55ms -> GREAT (FAST)
    expect(r2.judged?.grade).toBe('GREAT');
    expect(engine.fastCount).toBe(1);
    expect(engine.combo).toBe(2);

    const r3 = engine.handleLaneDown(0, 3145, 3145); // +145ms -> BAD (SLOW, 斷連)
    expect(r3.judged?.grade).toBe('BAD');
    expect(engine.slowCount).toBe(1);
    expect(engine.combo).toBe(0);
    expect(engine.maxCombo).toBe(2);

    const result = engine.buildResult();
    expect(result.counts['P-GREAT']).toBe(1);
    expect(result.counts.GREAT).toBe(1);
    expect(result.counts.BAD).toBe(1);
    expect(result.fullCombo).toBe(false);
  });

  it('漏按超過 150ms 自動判 POOR 並於 EX-HARD 地獄模式歸零觸發 failedOut', () => {
    const notes = Array.from({ length: 10 }, (_, i) => ({
      id: `m-${i}`,
      lane: 1,
      timeMs: 500 + i * 200,
    }));
    const engine = new GameEngine(createMockChart(notes), 'ex-hard');
    // 10 次 POOR 各扣 14% => 歸零
    engine.update(3500, 3500, 0.016);

    expect(engine.counts.POOR).toBe(10);
    expect(engine.gauge).toBe(0);
    expect(engine.isDanger).toBe(true);
    expect(engine.failedOut).toBe(true);
    expect(engine.failReason).toBe('GAUGE_ZERO');
    const res = engine.buildResult();
    expect(res.cleared).toBe(false);
    expect(res.rank).toBe('F');
  });

  it('SURVIVAL 關門模式：GOOD 不扣命、BAD/POOR 達上限立即觸發 MISS_LIMIT 關門', () => {
    const notes = Array.from({ length: 7 }, (_, i) => ({
      id: `s-${i}`,
      lane: 1,
      timeMs: 500 + i * 500,
    }));
    const engine = new GameEngine(createMockChart(notes), 'survival', 5);
    expect(engine.remainingMisses).toBe(5);
    expect(engine.isDanger).toBe(false);

    // 第 1 顆 (500ms) 按出 GOOD (+95ms) => 不扣命
    engine.handleLaneDown(1, 595, 595);
    expect(engine.remainingMisses).toBe(5);

    // 第 2 顆 (1000ms) 按出 BAD (+145ms) => 扣 1 命 (剩 4 命)
    engine.handleLaneDown(1, 1145, 1145);
    expect(engine.remainingMisses).toBe(4);
    expect(engine.failedOut).toBe(false);

    // 接著故意漏按後面 5 顆 => 累積達 5 次失誤瞬間關門
    engine.update(4500, 4500, 0.016);
    expect(engine.remainingMisses).toBe(0);
    expect(engine.isDanger).toBe(true);
    expect(engine.failedOut).toBe(true);
    expect(engine.failReason).toBe('MISS_LIMIT');

    const result = engine.buildResult();
    expect(result.gaugeMode).toBe('survival');
    expect(result.failedOut).toBe(true);
    expect(result.cleared).toBe(false);
    expect(result.rank).toBe('F');
  });

  it('trimNotesAfter 動態裁切超界音符與長押，且打完剩餘音符可正常達成 1,000,000 滿分與 Full Combo', () => {
    const chart = createMockChart([
      { id: 't1', lane: 1, timeMs: 1000 },
      { id: 't2', lane: 2, timeMs: 2000, endTimeMs: 3600 }, // 跨界長押 -> 截斷至 3000
      { id: 't3', lane: 3, timeMs: 4200 }, // 超出上限 -> 移除
      { id: 't4', lane: 4, timeMs: 5000 }, // 超出上限 -> 移除
    ]);
    const engine = new GameEngine(chart, 'bm98-normal');
    engine.trimNotesAfter(3000);

    expect(engine.notes).toHaveLength(2);
    expect(engine.notes[1].endTimeMs).toBe(3000);

    engine.handleLaneDown(1, 1000, 1000);
    engine.handleLaneDown(2, 2000, 2000);
    engine.update(3010, 3010, 0.016);

    const res = engine.buildResult();
    expect(res.score).toBe(1_000_000);
    expect(res.fullCombo).toBe(true);
    expect(res.totalNotes).toBe(3); // t1 (1) + t2 頭尾 (2)
  });

  it('正確處理長押音符：按到底完成與提早放開斷連', () => {
    const chart = createMockChart([
      { id: 'ln1', lane: 1, timeMs: 1000, endTimeMs: 2000 },
      { id: 'ln2', lane: 2, timeMs: 3000, endTimeMs: 4000 },
    ]);
    const engine = new GameEngine(chart, 'bm98-normal');

    // ln1 按下並按至 2000ms 自動收尾
    engine.handleLaneDown(1, 1000, 1000);
    expect(engine.notes[0].state).toBe('holding');
    engine.update(2010, 2010, 0.016);
    expect(engine.notes[0].state).toBe('hit');
    expect(engine.counts['P-GREAT']).toBe(2);

    // ln2 按下但在 3300ms 過早鬆開 -> 判 BAD 斷連
    engine.handleLaneDown(2, 3000, 3000);
    const up = engine.handleLaneUp(2, 3300, 3300);
    expect(up?.grade).toBe('BAD');
    expect(engine.combo).toBe(0);
  });

  it('buildResult 正確記錄有效命中 hitDeltas 與 deltaStdDevMs，並排除 POOR 漏判干擾', () => {
    const chart = createMockChart([
      { id: 'd1', lane: 1, timeMs: 1000 },
      { id: 'd2', lane: 2, timeMs: 2000 },
      { id: 'd3', lane: 3, timeMs: 3000 },
      { id: 'd4', lane: 4, timeMs: 4000 },
    ]);
    const engine = new GameEngine(chart, 'bm98-normal');

    engine.handleLaneDown(1, 1080, 1080); // +80ms
    engine.handleLaneDown(2, 2090, 2090); // +90ms
    engine.handleLaneDown(3, 3085, 3085); // +85ms
    // d4 故意不按讓它漏判 POOR
    engine.update(4500, 4500, 0.016);

    const res = engine.buildResult();
    expect(res.hitDeltas).toEqual([80, 90, 85]);
    expect(res.deltaStdDevMs).toBeDefined();
    expect(res.deltaStdDevMs!).toBeGreaterThanOrEqual(3);
    expect(res.deltaStdDevMs!).toBeLessThanOrEqual(6);
  });

  it('update() 透過 autoJudgeEvents 即時回報自動漏判 POOR 與長押收尾 P-GREAT，並於下一幀清空', () => {
    const chart = createMockChart([
      { id: 'a1', lane: 1, timeMs: 1000 },
      { id: 'a2', lane: 2, timeMs: 2000, endTimeMs: 2600 },
    ]);
    const engine = new GameEngine(chart, 'bm98-normal');

    // 漏過 a1 -> 應在 autoJudgeEvents 出現 1 筆 POOR
    engine.update(1300, 1300, 0.016);
    expect(engine.autoJudgeEvents).toEqual([{ lane: 1, grade: 'POOR', noteId: 'a1' }]);

    // 下一幀無新自動判定 -> 應已清空
    engine.update(1400, 1400, 0.016);
    expect(engine.autoJudgeEvents).toHaveLength(0);

    // 按住 a2 並跑到尾端 -> 應回報 1 筆長押收尾 P-GREAT
    engine.handleLaneDown(2, 2000, 2000);
    engine.update(2650, 2650, 0.016);
    expect(engine.autoJudgeEvents).toEqual([{ lane: 2, grade: 'P-GREAT', noteId: 'a2', isLongEnd: true }]);
  });
});
