import { describe, expect, it, vi } from 'vitest';
import type { ChartNote, PulseChart } from '../../types/chart';
import { DEFAULT_SETTINGS } from '../../types/game';
import { CanvasRenderer } from '../CanvasRenderer';
import {
  applyLaneModifier,
  clampSuddenPlusRatio,
  computeEffectiveApproachMs,
  formatActiveModBadges,
} from '../ChartModifiers';
import { GameEngine } from '../GameEngine';

function createChart(keyMode: '5k+s' | '4k', notes: ChartNote[]): PulseChart {
  return {
    id: `mod-test-${keyMode}`,
    title: 'Mod Rack Test Track',
    artist: 'PULSE Test',
    sourceType: 'builtin',
    keyMode,
    bpm: 150,
    durationMs: 20_000,
    difficulty: 'HARD',
    level: 9,
    offsetMs: 0,
    notes,
    bpmEvents: [{ timeMs: 0, bpm: 150, beat: 0 }],
    bgmEvents: [],
    bgaEvents: [],
  };
}

describe('BM98 Mod Rack (ChartModifiers)', () => {
  it('MIRROR 模式在 5K+S 保留轉盤(0)並鏡像 1<->5, 2<->4, 3<->3，不修改原譜', () => {
    const notes: ChartNote[] = [
      { id: 's', lane: 0, timeMs: 1000 },
      { id: 'k1', lane: 1, timeMs: 1200 },
      { id: 'k2', lane: 2, timeMs: 1400 },
      { id: 'k3', lane: 3, timeMs: 1600 },
      { id: 'k4', lane: 4, timeMs: 1800 },
      { id: 'k5', lane: 5, timeMs: 2000 },
    ];
    const chart = createChart('5k+s', notes);
    const res = applyLaneModifier(chart, 'mirror');

    expect(res.chart.notes.map((n) => n.lane)).toEqual([0, 5, 4, 3, 2, 1]);
    // 原譜完全不變
    expect(chart.notes.map((n) => n.lane)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('MIRROR 模式在 4K 鏡像 0<->3, 1<->2', () => {
    const chart = createChart('4k', [
      { id: 'a', lane: 0, timeMs: 1000 },
      { id: 'b', lane: 1, timeMs: 1200 },
      { id: 'c', lane: 2, timeMs: 1400 },
      { id: 'd', lane: 3, timeMs: 1600 },
    ]);
    const res = applyLaneModifier(chart, 'mirror');
    expect(res.chart.notes.map((n) => n.lane)).toEqual([3, 2, 1, 0]);
  });

  it('RANDOM 模式產生確定性非恆等排列，保留轉盤且維持和弦一一對應', () => {
    const notes: ChartNote[] = [
      { id: 's1', lane: 0, timeMs: 1000 },
      { id: 'a1', lane: 1, timeMs: 1000 },
      { id: 'a2', lane: 2, timeMs: 1000 },
      { id: 'a3', lane: 3, timeMs: 1200 },
      { id: 'a4', lane: 4, timeMs: 1400 },
      { id: 'a5', lane: 5, timeMs: 1600 },
      { id: 'b1', lane: 1, timeMs: 2000 },
    ];
    const chart = createChart('5k+s', notes);
    const res1 = applyLaneModifier(chart, 'random', 123456);
    const res2 = applyLaneModifier(chart, 'random', 123456);

    expect(res1.permutation).toBeDefined();
    expect(res1.permutation).toEqual(res2.permutation);
    expect(res1.permutation).not.toEqual([1, 2, 3, 4, 5]);
    expect([...(res1.permutation ?? [])].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);

    // 轉盤固定為 0
    expect(res1.chart.notes.find((n) => n.id === 's1')?.lane).toBe(0);
    // 同一原軌 (lane 1) 映射到同一個新軌
    const mappedA1 = res1.chart.notes.find((n) => n.id === 'a1')?.lane;
    const mappedB1 = res1.chart.notes.find((n) => n.id === 'b1')?.lane;
    expect(mappedA1).toBe(mappedB1);
    expect(mappedA1).toBe(res1.permutation![0]);
  });

  it('S-RANDOM 模式嚴格防止和弦撞軌與長押佔用重疊，並保留 5K+S 轉盤', () => {
    const notes: ChartNote[] = [
      // 一條橫跨 1000..3000ms 的長押
      { id: 'ln1', lane: 1, timeMs: 1000, endTimeMs: 3000 },
      { id: 'ln2', lane: 2, timeMs: 1000, endTimeMs: 2500 },
      // 期間內的轉盤與多組雙押
      { id: 's1', lane: 0, timeMs: 1400 },
      { id: 'c1', lane: 3, timeMs: 1400 },
      { id: 'c2', lane: 4, timeMs: 1400 },
      { id: 'c3', lane: 5, timeMs: 1400 },
      { id: 'd1', lane: 3, timeMs: 1800 },
      { id: 'd2', lane: 5, timeMs: 1800 },
      { id: 'e1', lane: 3, timeMs: 2200 },
      { id: 'e2', lane: 4, timeMs: 2200 },
    ];
    const chart = createChart('5k+s', notes);
    const res = applyLaneModifier(chart, 's-random', 98765);

    expect(res.chart.notes.length).toBe(notes.length);
    // 轉盤必留 0
    expect(res.chart.notes.find((n) => n.id === 's1')?.lane).toBe(0);

    // 檢查 1400ms 的三顆鍵位音符 + 兩條進行中的長押，五條軌道完全不重疊
    const ln1Lane = res.chart.notes.find((n) => n.id === 'ln1')!.lane;
    const ln2Lane = res.chart.notes.find((n) => n.id === 'ln2')!.lane;
    const chord1400 = res.chart.notes
      .filter((n) => n.timeMs === 1400 && n.lane !== 0)
      .map((n) => n.lane);
    const allAt1400 = [ln1Lane, ln2Lane, ...chord1400];
    expect(new Set(allAt1400).size).toBe(5);

    // 檢查 1800ms 與 2200ms 皆未侵入長押軌道
    for (const t of [1800, 2200]) {
      const lanesAtT = res.chart.notes.filter((n) => n.timeMs === t).map((n) => n.lane);
      expect(new Set(lanesAtT).size).toBe(lanesAtT.length);
      for (const lane of lanesAtT) {
        expect(lane).not.toBe(ln1Lane);
        expect(lane).not.toBe(ln2Lane);
      }
    }
  });

  it('Sudden+ 比例限幅、綠數字視讀時間計算與徽章格式化正確', () => {
    expect(clampSuddenPlusRatio(-0.2)).toBe(0);
    expect(clampSuddenPlusRatio(0.95)).toBe(0.65);
    expect(clampSuddenPlusRatio(0.3)).toBe(0.3);

    const fullMs = computeEffectiveApproachMs(540, 2.4, true, 0);
    const halfMs = computeEffectiveApproachMs(540, 2.4, true, 0.5);
    expect(fullMs).toBe(750);
    expect(halfMs).toBe(375);

    expect(
      formatActiveModBadges({
        laneMod: 'random',
        suddenPlusRatio: 0.3,
        autoScratch: true,
      })
    ).toEqual(['RANDOM', 'SUD+ 30%', 'AUTO-S']);

    expect(
      formatActiveModBadges({
        laneMod: 'off',
        suddenPlusRatio: 0,
        autoScratch: false,
      })
    ).toEqual([]);
  });
});

describe('GameEngine AUTO-SCRATCH', () => {
  it('5K+S 開啟 AUTO-SCRATCH 會自動完美命中單鍵與長押轉盤，且玩家誤觸轉盤不會造成 BAD', () => {
    const chart = createChart('5k+s', [
      { id: 's1', lane: 0, timeMs: 1000, keysoundId: 'KS_SCRATCH' },
      { id: 'k1', lane: 1, timeMs: 1200 },
      { id: 's2', lane: 0, timeMs: 2000, endTimeMs: 2500, keysoundId: 'KS_SCRATCH_LN' },
    ]);
    const engine = new GameEngine(chart, 'bm98-normal', 15, 'relaxed', true);
    expect(engine.autoScratch).toBe(true);

    // 在轉盤音符前 140ms（原本會判 BAD 的時間點）玩家手滑按到轉盤，應安全忽略不扣判定
    const accidental = engine.handleLaneDown(0, 860, 100);
    expect(accidental.judged).toBeUndefined();
    expect(engine.counts.BAD).toBe(0);

    // 時間到達 1000ms，自動完美觸發單鍵轉盤
    engine.update(1000, 1000, 0.016);
    expect(engine.notes[0].state).toBe('hit');
    expect(engine.counts['P-GREAT']).toBe(1);
    expect(engine.autoJudgeEvents).toHaveLength(1);
    expect(engine.autoJudgeEvents[0]).toMatchObject({
      lane: 0,
      grade: 'P-GREAT',
      isAutoScratch: true,
      keysoundId: 'KS_SCRATCH',
    });

    // 一般按鍵 (lane 1) 不會被自動打擊，過期仍正常漏判 POOR
    engine.update(1500, 1500, 0.016);
    expect(engine.notes[1].state).toBe('missed');
    expect(engine.counts.POOR).toBe(1);

    // 長押轉盤自動起手 holding 並於 2500ms 完美收尾
    engine.update(2005, 2005, 0.016);
    expect(engine.notes[2].state).toBe('holding');
    expect(engine.lanePressed[0]).toBe(true);
    expect(engine.counts['P-GREAT']).toBe(2);

    engine.update(2505, 2505, 0.016);
    expect(engine.notes[2].state).toBe('hit');
    expect(engine.lanePressed[0]).toBe(false);
    expect(engine.counts['P-GREAT']).toBe(3);
  });

  it('4K 模式下即使傳入 autoScratch=true 也會自動停用', () => {
    const chart = createChart('4k', [{ id: 'n1', lane: 0, timeMs: 1000 }]);
    const engine = new GameEngine(chart, 'bm98-normal', 15, 'relaxed', true);
    expect(engine.autoScratch).toBe(false);
    engine.update(1005, 1005, 0.016);
    expect(engine.notes[0].state).toBe('pending');
  });

  it('CanvasRenderer 正確繪製 SUDDEN+ 綠數字簾幕與 AUTO-SCRATCH 徽章且維持零 shadowBlur', () => {
    const fillTexts: string[] = [];
    let shadowBlurWrites = 0;
    const ctx = {
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      beginPath: vi.fn(),
      closePath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      arc: vi.fn(),
      ellipse: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: vi.fn(),
      setLineDash: vi.fn(),
      fillText: vi.fn((text: string) => {
        fillTexts.push(text);
      }),
      strokeText: vi.fn(),
      measureText: vi.fn((text: string) => ({ width: text.length * 8 })),
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      lineJoin: 'miter',
      font: '12px sans-serif',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      globalAlpha: 1,
    };
    Object.defineProperty(ctx, 'shadowBlur', {
      get: () => 0,
      set: () => {
        shadowBlurWrites++;
      },
    });

    const chart = createChart('5k+s', [
      { id: 's1', lane: 0, timeMs: 1000 },
      { id: 'k1', lane: 1, timeMs: 1200 },
    ]);
    const engine = new GameEngine(chart, 'bm98-normal', 15, 'relaxed', true);
    const renderer = new CanvasRenderer();
    renderer.render(
      ctx as unknown as CanvasRenderingContext2D,
      1280,
      720,
      engine,
      {
        ...DEFAULT_SETTINGS,
        layoutMode: 'classic-left',
        suddenPlusRatio: 0.35,
        autoScratch: true,
      },
      900,
      900,
      0.016
    );

    expect(shadowBlurWrites).toBe(0);
    expect(fillTexts.some((t) => t.includes('35%') && t.includes('ms'))).toBe(true);
    expect(fillTexts).toContain('AUTO');
  });
});
