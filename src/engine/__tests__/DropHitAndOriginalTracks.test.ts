import { describe, expect, it, vi } from 'vitest';
import { getOriginalSynthCharts, TICKS_PER_BAR, TICKS_PER_BEAT, tickToMs } from '../../audio/OriginalSynthTracks';
import { getBuiltinDemoCharts } from '../../audio/SynthDemoTracks';
import { DEFAULT_SETTINGS } from '../../types/game';
import { CanvasRenderer } from '../CanvasRenderer';
import { applyLaneModifier } from '../ChartModifiers';
import { DropHitController } from '../DropHitController';
import { GameEngine } from '../GameEngine';
import { ProceduralBga } from '../ProceduralBga';

describe('原創無版權合成曲（SODA ROCKET / BRASS BANDIT / EVENT HORIZON // 180）', () => {
  const originalCharts = getOriginalSynthCharts();

  it('正確收錄 3 首原創曲 × 雙模式（共 6 張譜面）並併入 getBuiltinDemoCharts()', () => {
    expect(originalCharts).toHaveLength(6);
    const allBuiltin = getBuiltinDemoCharts();
    for (const c of originalCharts) {
      expect(allBuiltin.some((b) => b.id === c.id)).toBe(true);
      expect(c.artist).toBe('PULSE 原創合成');
    }
  });

  it('SODA ROCKET 引爆精準落在 20.000s 與 60.000s，4K 無雙押且 5K 轉盤僅在引爆時出現', () => {
    const soda4k = originalCharts.find((c) => c.id === 'orig-soda-rocket-4k')!;
    const soda5k = originalCharts.find((c) => c.id === 'orig-soda-rocket-5k+s')!;

    expect(soda4k).toBeDefined();
    expect(soda5k).toBeDefined();
    expect(soda4k.bpm).toBe(96);
    expect(soda4k.level).toBe(1);
    expect(soda5k.level).toBe(2);
    expect(soda4k.dropTutorialHint).toBe('等圓圈合起來再按');

    const drops4k = soda4k.notes.filter((n) => n.isDropHit);
    const drops5k = soda5k.notes.filter((n) => n.isDropHit);
    expect(drops4k.map((n) => n.timeMs)).toEqual([20_000, 60_000]);
    expect(drops5k.map((n) => n.timeMs)).toEqual([20_000, 60_000]);
    // 4K 用第 2 軌 (lane 1)，5K 用轉盤 (lane 0)
    expect(drops4k.every((n) => n.lane === 1)).toBe(true);
    expect(drops5k.every((n) => n.lane === 0)).toBe(true);

    // 4K 全曲無雙押
    const timeCounts = new Map<number, number>();
    for (const n of soda4k.notes) {
      timeCounts.set(n.timeMs, (timeCounts.get(n.timeMs) ?? 0) + 1);
    }
    expect(Math.max(...timeCounts.values())).toBe(1);

    // 5K 轉盤只在引爆時出現
    const allScratches5k = soda5k.notes.filter((n) => n.lane === 0);
    expect(allScratches5k).toHaveLength(2);
    expect(allScratches5k.every((n) => n.isDropHit)).toBe(true);
  });

  it('三首原創曲每個引爆段皆滿足：蓄力 >= 4 顆、[T-B, T) 留白無音符、(T, T+B) 喘息無音符', () => {
    for (const chart of originalCharts) {
      const dropBars = chart.dropBars ?? [];
      expect(dropBars.length).toBeGreaterThanOrEqual(2);
      const beatMs = 60_000 / chart.bpm;

      const ctrl = new DropHitController(chart.notes, chart.bpm, dropBars, true, chart.dropTutorialHint);
      expect(ctrl.enabled).toBe(true);
      expect(ctrl.events).toHaveLength(dropBars.length);

      for (const ev of ctrl.events) {
        // 蓄力段至少 4 顆音符
        expect(ev.chargeTotal).toBeGreaterThanOrEqual(4);

        // 驗證引爆時間對齊 480 TPB
        const expectedDropMs = tickToMs((ev.bar - 1) * TICKS_PER_BAR, chart.bpm);
        expect(Math.abs(ev.dropTimeMs - expectedDropMs)).toBeLessThanOrEqual(1);

        // 留白一拍 [T-B, T) 不放任何音符
        const inSilence = chart.notes.filter(
          (n) => n.timeMs >= ev.dropTimeMs - beatMs + 5 && n.timeMs < ev.dropTimeMs - 5
        );
        expect(inSilence).toHaveLength(0);

        // 引爆後一拍 (T, T+B) 不放其他音符
        const inBreather = chart.notes.filter(
          (n) => n.timeMs > ev.dropTimeMs + 5 && n.timeMs < ev.dropTimeMs + beatMs - 5
        );
        expect(inBreather).toHaveLength(0);
      }
    }
  });

  it('EVENT HORIZON // 180 符合難度階梯（Lv.12/10）且 4K/5K 連打與轉盤護欄合規', () => {
    const boss4k = originalCharts.find((c) => c.id === 'orig-event-horizon-180-4k')!;
    const boss5k = originalCharts.find((c) => c.id === 'orig-event-horizon-180-5k+s')!;
    expect(boss5k.level).toBe(12);
    expect(boss4k.level).toBe(10);
    expect(boss5k.dropBars).toEqual([17, 41, 65]);

    const sixteenthMs = tickToMs(TICKS_PER_BEAT / 4, 180); // ~83ms
    const maxRun = (notes: typeof boss4k.notes) => {
      let best = 1;
      let cur = 1;
      for (let i = 1; i < notes.length; i++) {
        const dt = notes[i].timeMs - notes[i - 1].timeMs;
        if (dt > 20 && dt <= sixteenthMs + 15) {
          cur++;
          if (cur > best) best = cur;
        } else if (dt > sixteenthMs + 15) {
          cur = 1;
        }
      }
      return best;
    };

    expect(maxRun(boss4k.notes)).toBeLessThanOrEqual(4);
    expect(maxRun(boss5k.notes)).toBeLessThanOrEqual(8);

    // 5K 轉盤不與密集 16 分連打同時出現
    const scratches = boss5k.notes.filter((n) => n.lane === 0 && !n.isDropHit);
    for (const s of scratches) {
      const nearby = boss5k.notes.filter(
        (n) => n.id !== s.id && Math.abs(n.timeMs - s.timeMs) <= sixteenthMs + 10
      );
      expect(nearby).toHaveLength(0);
    }
  });
});

describe('一拍炸場｜DROP HIT 狀態機與完整驗收情境', () => {
  const soda4k = getOriginalSynthCharts().find((c) => c.id === 'orig-soda-rocket-4k')!;
  const soda5k = getOriginalSynthCharts().find((c) => c.id === 'orig-soda-rocket-5k+s')!;

  it('涵蓋蓄力達 MAX、提前命中、晚命中、連按單次保護、漏按補輕鼓與重開歸零', () => {
    const engine = new GameEngine(soda4k, 'bm98-normal', 15, 'relaxed', false);
    const ctrl = new DropHitController(
      engine.chart.notes,
      engine.chart.bpm,
      engine.chart.dropBars,
      true,
      engine.chart.dropTutorialHint
    );

    const drop1 = ctrl.events[0];
    const drop2 = ctrl.events[1];

    // 1. 蓄力段命中所有金色音符 -> 達成 MAX (>= 75%)
    for (const cid of drop1.chargeNoteIds) {
      const res = ctrl.onNoteJudged(cid, 'P-GREAT', drop1.chargeStartMs + 500, 1000, false);
      expect(res).toBeNull();
    }
    expect(ctrl.isEventMax(drop1)).toBe(true);

    // 2. 第 1 次引爆：提前 50ms 命中（GREAT）-> 觸發 hit，再連按絕不重複觸發
    const earlyOutcome = engine.handleLaneDown(drop1.dropLane, drop1.dropTimeMs - 50, 2000);
    expect(earlyOutcome.isDropHit).toBe(true);
    expect(earlyOutcome.judged?.grade).toBe('GREAT');

    const trig1 = ctrl.onNoteJudged(
      earlyOutcome.noteId,
      earlyOutcome.judged!.grade,
      drop1.dropTimeMs - 50,
      2000,
      false
    );
    expect(trig1).toMatchObject({ kind: 'hit', isMax: true, isAuto: false, dropIndex: 0 });

    // 連按保護：再按同軌與重送同 ID 皆不會重複觸發
    const mashOutcome = engine.handleLaneDown(drop1.dropLane, drop1.dropTimeMs - 10, 2040);
    expect(mashOutcome.isDropHit).toBeUndefined();
    const dupTrig = ctrl.onNoteJudged(drop1.dropNoteId, 'P-GREAT', drop1.dropTimeMs, 2050, false);
    expect(dupTrig).toBeNull();

    // 3. 第 2 次引爆：不蓄力也能引爆，晚 20ms 命中（P-GREAT）-> perfect（非 MAX）
    const lateOutcome = engine.handleLaneDown(drop2.dropLane, drop2.dropTimeMs + 20, 6000);
    expect(lateOutcome.isDropHit).toBe(true);
    expect(lateOutcome.judged?.grade).toBe('P-GREAT');

    const trig2 = ctrl.onNoteJudged(
      lateOutcome.noteId,
      lateOutcome.judged!.grade,
      drop2.dropTimeMs + 20,
      6000,
      false
    );
    expect(trig2).toMatchObject({ kind: 'perfect', isMax: false, isAuto: false, dropIndex: 1 });

    expect(ctrl.buildSummary()).toEqual({
      totalDrops: 2,
      perfectDrops: 1,
      maxPerfectDrops: 0,
      hitDrops: 2,
      autoDrops: 0,
    });

    // 4. 重新開始 reset()：蓄力與結果完全清空無殘留
    ctrl.reset();
    expect(ctrl.events[0].chargeHits).toBe(0);
    expect(ctrl.events[0].resolved).toBe(false);
    expect(ctrl.buildSummary()).toEqual({
      totalDrops: 2,
      perfectDrops: 0,
      maxPerfectDrops: 0,
      hitDrops: 0,
      autoDrops: 0,
    });
  });

  it('完全漏按（POOR）時於結案點觸發一次 miss 柔落地聲', () => {
    const engine = new GameEngine(soda4k, 'bm98-normal', 15, 'relaxed', false);
    const ctrl = new DropHitController(engine.chart.notes, engine.chart.bpm, engine.chart.dropBars, true);
    const drop1 = ctrl.events[0];

    engine.update(drop1.dropTimeMs + 220, 5000, 0.016);
    const missedDropEv = engine.autoJudgeEvents.find((e) => e.noteId === drop1.dropNoteId);
    expect(missedDropEv).toMatchObject({ grade: 'POOR', isDropHit: true });

    const trig = ctrl.onNoteJudged(missedDropEv!.noteId, missedDropEv!.grade, drop1.dropTimeMs + 220, 5000, false);
    expect(trig).toMatchObject({ kind: 'miss', isAuto: false });
    expect(ctrl.buildSummary().hitDrops).toBe(0);
  });

  it('AUTO-SCRATCH 觸發引爆可看演出並標 AUTO，但不計入手動完美引爆成就', () => {
    const engine = new GameEngine(soda5k, 'bm98-normal', 15, 'relaxed', true);
    const ctrl = new DropHitController(engine.chart.notes, engine.chart.bpm, engine.chart.dropBars, true);
    const drop1 = ctrl.events[0];

    // 先蓄滿 MAX
    for (const cid of drop1.chargeNoteIds) {
      ctrl.onNoteJudged(cid, 'P-GREAT', drop1.chargeStartMs + 200, 1000, false);
    }

    // 推進到 T=20000ms，由 AUTO-SCRATCH 自動命中轉盤引爆音
    engine.update(drop1.dropTimeMs, 3000, 0.016);
    const autoDropEv = engine.autoJudgeEvents.find((e) => e.noteId === drop1.dropNoteId);
    expect(autoDropEv).toMatchObject({ lane: 0, grade: 'P-GREAT', isAutoScratch: true, isDropHit: true });

    const trig = ctrl.onNoteJudged(autoDropEv!.noteId, autoDropEv!.grade, drop1.dropTimeMs, 3000, true);
    expect(trig).toMatchObject({ kind: 'perfect-max', isMax: true, isAuto: true });

    const summary = ctrl.buildSummary();
    expect(summary.autoDrops).toBe(1);
    expect(summary.perfectDrops).toBe(0);
    expect(summary.hitDrops).toBe(0);
  });

  it('搭配 MIRROR Mod 時，DROP HIT 特效與判定自動跟隨鏡像後的真實軌道', () => {
    const mirrored = applyLaneModifier(soda4k, 'mirror').chart;
    const ctrl = new DropHitController(mirrored.notes, mirrored.bpm, mirrored.dropBars, true);
    // 原 4K lane 1 經 MIRROR 後必為 lane 2
    expect(ctrl.events[0].dropLane).toBe(2);
    expect(ctrl.events[1].dropLane).toBe(2);
  });

  it('CanvasRenderer 與 ProceduralBga 在留白與引爆狀態下正常繪製且零 shadowBlur', () => {
    const fillTexts: string[] = [];
    let shadowBlurWrites = 0;
    const makeCtx = () => {
      const c = {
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
        fillText: vi.fn((text: string) => fillTexts.push(text)),
        strokeText: vi.fn(),
        measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
        createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
        createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
        fillStyle: '#000',
        strokeStyle: '#000',
        lineWidth: 1,
        lineJoin: 'miter',
        font: '12px sans-serif',
        textAlign: 'left',
        textBaseline: 'alphabetic',
        globalAlpha: 1,
        globalCompositeOperation: 'source-over',
      };
      Object.defineProperty(c, 'shadowBlur', {
        get: () => 0,
        set: () => {
          shadowBlurWrites++;
        },
      });
      return c as unknown as CanvasRenderingContext2D;
    };

    const engine = new GameEngine(soda4k, 'bm98-normal', 15, 'relaxed', false);
    const ctrl = new DropHitController(soda4k.notes, soda4k.bpm, soda4k.dropBars, true, soda4k.dropTutorialHint);
    const renderer = new CanvasRenderer();
    const bga = new ProceduralBga();

    // 留白一拍 [19375..20000ms]：顯示「等圓圈合起來再按」與細線 BGA
    const silenceSnap = ctrl.getVisualSnapshot(19_700, 19_700);
    expect(silenceSnap.phase).toBe('silence');
    renderer.render(makeCtx(), 1280, 720, engine, DEFAULT_SETTINGS, 19_700, 19_700, 0.016, {
      dropState: silenceSnap,
    });
    bga.render(makeCtx(), 640, 360, 'neon-rave', 19_700, soda4k.bpm, null, silenceSnap);
    expect(fillTexts).toContain('等圓圈合起來再按');

    // 蓄滿 MAX 並完美引爆 -> 顯示 MAX DROP HIT!!
    for (const cid of ctrl.events[0].chargeNoteIds) {
      ctrl.onNoteJudged(cid, 'P-GREAT', 18_000, 18_000, false);
    }
    ctrl.onNoteJudged(ctrl.events[0].dropNoteId, 'P-GREAT', 20_000, 20_000, false);
    const burstSnap = ctrl.getVisualSnapshot(20_100, 20_100);
    expect(burstSnap.burst?.kind).toBe('perfect-max');
    renderer.render(makeCtx(), 1280, 720, engine, DEFAULT_SETTINGS, 20_100, 20_100, 0.016, {
      dropState: burstSnap,
    });
    bga.render(makeCtx(), 640, 360, 'neon-rave', 20_100, soda4k.bpm, null, burstSnap);

    expect(fillTexts).toContain('MAX DROP HIT!!');
    expect(shadowBlurWrites).toBe(0);
  });
});
