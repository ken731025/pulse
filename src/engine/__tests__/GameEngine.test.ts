import { describe, expect, it } from 'vitest';
import type { PulseChart } from '../../types/chart';
import { GameEngine, JUDGE_WINDOWS_MS } from '../GameEngine';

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
  it('精準分類各判定視窗邊界 (P-GREAT / GREAT / GOOD / BAD)', () => {
    expect(GameEngine.classifyDelta(0)).toBe('P-GREAT');
    expect(GameEngine.classifyDelta(JUDGE_WINDOWS_MS.PGREAT)).toBe('P-GREAT');
    expect(GameEngine.classifyDelta(JUDGE_WINDOWS_MS.PGREAT + 1)).toBe('GREAT');
    expect(GameEngine.classifyDelta(JUDGE_WINDOWS_MS.GREAT)).toBe('GREAT');
    expect(GameEngine.classifyDelta(JUDGE_WINDOWS_MS.GOOD)).toBe('GOOD');
    expect(GameEngine.classifyDelta(JUDGE_WINDOWS_MS.BAD)).toBe('BAD');
    expect(GameEngine.classifyDelta(JUDGE_WINDOWS_MS.BAD + 1)).toBeNull();
  });

  it('正確累積分數、Combo、FAST/SLOW 與 1,000,000 滿分計算', () => {
    const chart = createMockChart([
      { id: 'n1', lane: 1, timeMs: 1000 },
      { id: 'n2', lane: 2, timeMs: 2000 },
      { id: 'n3', lane: 0, timeMs: 3000 },
    ]);
    const engine = new GameEngine(chart, 'bm98-normal');

    const r1 = engine.handleLaneDown(1, 1005, 1005); // +5ms -> P-GREAT
    expect(r1.judged?.grade).toBe('P-GREAT');
    expect(engine.combo).toBe(1);

    const r2 = engine.handleLaneDown(2, 1970, 1970); // -30ms -> GREAT (FAST)
    expect(r2.judged?.grade).toBe('GREAT');
    expect(engine.fastCount).toBe(1);
    expect(engine.combo).toBe(2);

    const r3 = engine.handleLaneDown(0, 3110, 3110); // +110ms -> BAD (SLOW, 斷連)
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

  it('漏按超過 150ms 自動判 POOR 並於街機嚴格模式歸零觸發 failedOut', () => {
    const notes = Array.from({ length: 12 }, (_, i) => ({
      id: `m-${i}`,
      lane: 1,
      timeMs: 500 + i * 200,
    }));
    const engine = new GameEngine(createMockChart(notes), 'arcade-hard');
    engine.update(4000, 4000, 0.016);

    expect(engine.counts.POOR).toBe(12);
    expect(engine.gauge).toBe(0);
    expect(engine.failedOut).toBe(true);
    expect(engine.buildResult().cleared).toBe(false);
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
});
