import type { ClearRank, PlayResult } from '../types/game';

export type TallyBannerKind =
  | 'ALL_PERFECT'
  | 'FULL_COMBO'
  | 'BOSS_DEFEATED'
  | 'DAN_CLEARED'
  | 'STAGE_CLEAR'
  | 'TRACK_FAILED';

export interface TallyBannerMeta {
  kind: TallyBannerKind;
  headline: string;
  subline: string;
  accent: string;
  secondary: string;
  glowRgb: string;
}

export interface TallyTimelineOptions {
  /** Compact 2.6s variant used between Dan Course stages 1-3. */
  isDanIntermission?: boolean;
  /** Honors prefers-reduced-motion: jump directly to settled values and auto-advance quickly. */
  reducedMotion?: boolean;
  /** Previous best score captured before saving this play, used to detect NEW RECORD! */
  previousBestScore?: number | null;
}

export interface TallyPhaseMarks {
  bannerEndMs: number;
  rollStartMs: number;
  rollEndMs: number;
  stampStartMs: number;
  stampEndMs: number;
  totalDurationMs: number;
}

export interface TallyFrameState {
  phase: 'banner' | 'rolling' | 'stamp' | 'hold' | 'done';
  banner01: number;
  roll01: number;
  displayScore: number;
  displayAccuracy: number;
  displayCombo: number;
  displayGauge: number;
  judgeCounts: [number, number, number, number, number];
  judgeReveal01: [number, number, number, number, number];
  rankVisible: boolean;
  rankStampScale: number;
  rankStampOpacity: number;
  shockwave01: number;
  showBonuses: boolean;
  isNewRecord: boolean;
  scoreDeltaFromBest: number;
  completed: boolean;
  marks: TallyPhaseMarks;
}

export const RANK_TALLY_STYLE: Record<
  ClearRank,
  { color: string; glowRgb: string; tagline: string }
> = {
  AAA: { color: '#fef08a', glowRgb: '250, 204, 21', tagline: 'ARCADE MASTERPIECE' },
  AA: { color: '#38bdf8', glowRgb: '56, 189, 248', tagline: 'OUTSTANDING PLAY' },
  A: { color: '#34d399', glowRgb: '52, 211, 153', tagline: 'SOLID GROOVE' },
  B: { color: '#c084fc', glowRgb: '192, 132, 252', tagline: 'GOOD RHYTHM' },
  C: { color: '#fb923c', glowRgb: '251, 146, 60', tagline: 'KEEP PUSHING' },
  D: { color: '#f87171', glowRgb: '248, 113, 113', tagline: 'WARMING UP' },
  F: { color: '#94a3b8', glowRgb: '148, 163, 184', tagline: 'TRY AGAIN' },
};

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function easeOutExpo(t: number): number {
  const c = clamp01(t);
  return c >= 1 ? 1 : 1 - Math.pow(2, -10 * c);
}

function easeOutCubic(t: number): number {
  const c = clamp01(t);
  return 1 - Math.pow(1 - c, 3);
}

export function getTallyPhaseMarks(opts: TallyTimelineOptions = {}): TallyPhaseMarks {
  if (opts.reducedMotion) {
    return {
      bannerEndMs: 120,
      rollStartMs: 120,
      rollEndMs: 180,
      stampStartMs: 180,
      stampEndMs: 260,
      totalDurationMs: opts.isDanIntermission ? 1100 : 1250,
    };
  }
  if (opts.isDanIntermission) {
    return {
      bannerEndMs: 420,
      rollStartMs: 420,
      rollEndMs: 1350,
      stampStartMs: 1350,
      stampEndMs: 1950,
      totalDurationMs: 2600,
    };
  }
  return {
    bannerEndMs: 550,
    rollStartMs: 550,
    rollEndMs: 1750,
    stampStartMs: 1750,
    stampEndMs: 2550,
    totalDurationMs: 3250,
  };
}

export function isAllPerfectResult(result: PlayResult): boolean {
  return (
    result.cleared &&
    result.totalNotes > 0 &&
    result.counts['P-GREAT'] > 0 &&
    result.counts.GREAT === 0 &&
    result.counts.GOOD === 0 &&
    result.counts.BAD === 0 &&
    result.counts.POOR === 0
  );
}

export function resolveTallyBanner(result: PlayResult): TallyBannerMeta {
  if (isAllPerfectResult(result)) {
    return {
      kind: 'ALL_PERFECT',
      headline: 'ALL PERFECT!!',
      subline: '全數 PERFECT 零失誤傳說達成',
      accent: '#fef08a',
      secondary: '#22d3ee',
      glowRgb: '250, 204, 21',
    };
  }
  if (result.danCourseCleared === true) {
    return {
      kind: 'DAN_CLEARED',
      headline: 'DAN CERTIFIED!!',
      subline: '段位認定四連戰合格達成',
      accent: '#facc15',
      secondary: '#f472b6',
      glowRgb: '250, 204, 21',
    };
  }
  if (result.bossDefeated) {
    return {
      kind: 'BOSS_DEFEATED',
      headline: 'BOSS DEFEATED!!',
      subline: `${result.bossName ?? 'BOSS'} 討伐成功`,
      accent: '#34d399',
      secondary: '#facc15',
      glowRgb: '52, 211, 153',
    };
  }
  if (result.fullCombo && result.cleared) {
    return {
      kind: 'FULL_COMBO',
      headline: 'FULL COMBO!!',
      subline: '全曲不斷連完美收官',
      accent: '#38bdf8',
      secondary: '#facc15',
      glowRgb: '56, 189, 248',
    };
  }
  if (result.cleared) {
    return {
      kind: 'STAGE_CLEAR',
      headline: 'STAGE CLEAR',
      subline: '演奏完成 • 成績結算中',
      accent: '#22d3ee',
      secondary: '#c084fc',
      glowRgb: '34, 211, 238',
    };
  }
  return {
    kind: 'TRACK_FAILED',
    headline: 'TRACK FAILED',
    subline: '血條未達過關門檻 • 再接再厲',
    accent: '#fb7185',
    secondary: '#f97316',
    glowRgb: '244, 63, 94',
  };
}

export function isNewRecordResult(
  result: PlayResult,
  previousBestScore: number | null | undefined
): boolean {
  if (result.activeMods?.autoScratch) return false;
  if (result.score <= 0) return false;
  if (typeof previousBestScore !== 'number' || !Number.isFinite(previousBestScore) || previousBestScore <= 0) {
    return false;
  }
  return result.score > previousBestScore;
}

export function computeTallyFrame(
  elapsedMs: number,
  result: PlayResult,
  opts: TallyTimelineOptions = {}
): TallyFrameState {
  const marks = getTallyPhaseMarks(opts);
  const t = Math.max(0, Number.isFinite(elapsedMs) ? elapsedMs : 0);
  const isNewRecord = isNewRecordResult(result, opts.previousBestScore);
  const scoreDeltaFromBest =
    isNewRecord && typeof opts.previousBestScore === 'number'
      ? result.score - opts.previousBestScore
      : 0;

  const targetCounts: [number, number, number, number, number] = [
    result.counts['P-GREAT'],
    result.counts.GREAT,
    result.counts.GOOD,
    result.counts.BAD,
    result.counts.POOR,
  ];

  if (opts.reducedMotion) {
    const done = t >= marks.totalDurationMs;
    return {
      phase: done ? 'done' : 'hold',
      banner01: 1,
      roll01: 1,
      displayScore: result.score,
      displayAccuracy: result.accuracy,
      displayCombo: result.maxCombo,
      displayGauge: result.finalGauge,
      judgeCounts: targetCounts,
      judgeReveal01: [1, 1, 1, 1, 1],
      rankVisible: true,
      rankStampScale: 1,
      rankStampOpacity: 1,
      shockwave01: 1,
      showBonuses: true,
      isNewRecord,
      scoreDeltaFromBest,
      completed: done,
      marks,
    };
  }

  const banner01 = easeOutCubic(t / Math.max(1, marks.bannerEndMs));
  const rawRoll = (t - marks.rollStartMs) / Math.max(1, marks.rollEndMs - marks.rollStartMs);
  const roll01 = easeOutExpo(rawRoll);

  const displayScore = rawRoll >= 1 ? result.score : Math.round(result.score * roll01);
  const displayAccuracy =
    rawRoll >= 1
      ? result.accuracy
      : Math.round(result.accuracy * roll01 * 100) / 100;
  const displayCombo = rawRoll >= 1 ? result.maxCombo : Math.round(result.maxCombo * roll01);
  const displayGauge =
    rawRoll >= 1 ? result.finalGauge : Math.round(result.finalGauge * easeOutCubic(rawRoll) * 10) / 10;

  // Stagger the 5 judge rows across the rolling window so each pops in crisply.
  const rollSpan = Math.max(1, marks.rollEndMs - marks.rollStartMs);
  const judgeReveal01 = [0, 1, 2, 3, 4].map((idx) => {
    const start = marks.rollStartMs + idx * (rollSpan * 0.12);
    const local = (t - start) / (rollSpan * 0.45);
    return easeOutCubic(local);
  }) as [number, number, number, number, number];

  const judgeCounts = targetCounts.map((val, idx) =>
    rawRoll >= 1 ? val : Math.round(val * judgeReveal01[idx])
  ) as [number, number, number, number, number];

  // Phase 3: Dramatic rank stamp slam (scale 2.35 -> 0.94 overshoot -> 1.0)
  const rankVisible = t >= marks.stampStartMs;
  let rankStampScale = 2.35;
  let rankStampOpacity = 0;
  let shockwave01 = 0;
  if (rankVisible) {
    const s = clamp01((t - marks.stampStartMs) / Math.max(1, marks.stampEndMs - marks.stampStartMs));
    rankStampOpacity = clamp01(s / 0.18);
    if (s < 0.34) {
      const p = easeOutCubic(s / 0.34);
      rankStampScale = 2.35 - (2.35 - 0.93) * p;
    } else if (s < 0.56) {
      const p = (s - 0.34) / 0.22;
      rankStampScale = 0.93 + 0.07 * easeOutCubic(p);
    } else {
      rankStampScale = 1.0;
    }
    shockwave01 = clamp01((s - 0.12) / 0.72);
  }

  const showBonuses = t >= marks.stampStartMs + 220;
  const completed = t >= marks.totalDurationMs;

  let phase: TallyFrameState['phase'] = 'banner';
  if (completed) phase = 'done';
  else if (t >= marks.stampEndMs) phase = 'hold';
  else if (t >= marks.stampStartMs) phase = 'stamp';
  else if (t >= marks.rollStartMs) phase = 'rolling';

  return {
    phase,
    banner01,
    roll01,
    displayScore,
    displayAccuracy,
    displayCombo,
    displayGauge,
    judgeCounts,
    judgeReveal01,
    rankVisible,
    rankStampScale,
    rankStampOpacity,
    shockwave01,
    showBonuses,
    isNewRecord,
    scoreDeltaFromBest,
    completed,
    marks,
  };
}
