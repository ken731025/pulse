import type { PlayResult } from '../types/game';

export interface PlayHistoryEntry {
  chartId: string;
  title: string;
  artist: string;
  keyMode: string;
  score: number;
  accuracy: number;
  maxCombo: number;
  maxFeverLevel: number;
  totalNotes: number;
  avgDeltaMs: number;
  deltaStdDevMs: number;
  fastCount: number;
  slowCount: number;
  cleared: boolean;
  fullCombo: boolean;
  bossDefeated: boolean;
  rank: string;
  playedAt: number;
}

export interface YearReviewSummary {
  totalPlays: number;
  totalNotes: number;
  clearCount: number;
  fcCount: number;
  bossWins: number;
  avgAccuracy: number;
  avgStdDevMs: number;
  avgDeltaMs: number;
  maxCombo: number;
  maxFeverLevel: number;
  bestScore: number;
  fastRatio: number;
  timingArchetype: { label: string; desc: string; color: string };
  topSong: { title: string; count: number } | null;
  radar: { label: string; value: number }[]; // 6 axes, 0..100
  yearLabel: string;
}

const HISTORY_KEY = 'pulse_bm98_history_v1';
const MAX_ENTRIES = 120;

export function loadPlayHistory(): PlayHistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter((e) => e && typeof e.chartId === 'string' && typeof e.score === 'number');
  } catch {
    return [];
  }
}

export function appendPlayHistory(result: PlayResult): PlayHistoryEntry[] {
  const entry: PlayHistoryEntry = {
    chartId: result.chartId,
    title: result.title,
    artist: result.artist,
    keyMode: result.keyMode,
    score: result.score,
    accuracy: result.accuracy,
    maxCombo: result.maxCombo,
    maxFeverLevel: result.maxFeverLevel ?? 1,
    totalNotes: result.totalNotes,
    avgDeltaMs: result.avgDeltaMs,
    deltaStdDevMs: result.deltaStdDevMs ?? 24,
    fastCount: result.fastCount,
    slowCount: result.slowCount,
    cleared: result.cleared,
    fullCombo: result.fullCombo,
    bossDefeated: Boolean(result.bossDefeated),
    rank: result.rank,
    playedAt: result.playedAt,
  };
  const next = [entry, ...loadPlayHistory()].slice(0, MAX_ENTRIES);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export function computeYearReviewSummary(
  entries: readonly PlayHistoryEntry[],
  bossWinsOverride?: number
): YearReviewSummary {
  const count = entries.length;
  if (count === 0) {
    return {
      totalPlays: 0,
      totalNotes: 0,
      clearCount: 0,
      fcCount: 0,
      bossWins: bossWinsOverride ?? 0,
      avgAccuracy: 0,
      avgStdDevMs: 0,
      avgDeltaMs: 0,
      maxCombo: 0,
      maxFeverLevel: 1,
      bestScore: 0,
      fastRatio: 0.5,
      timingArchetype: {
        label: '等待開局',
        desc: '打完幾首曲目後，會自動分析你的早／晚拍人格！',
        color: '#94a3b8',
      },
      topSong: null,
      radar: [
        { label: '手速', value: 20 },
        { label: '準度', value: 20 },
        { label: '穩定', value: 20 },
        { label: '耐力', value: 20 },
        { label: '爆發', value: 20 },
        { label: '挑戰', value: 20 },
      ],
      yearLabel: '2027',
    };
  }

  let totalNotes = 0;
  let clearCount = 0;
  let fcCount = 0;
  let bossWins = 0;
  let sumAcc = 0;
  let sumStd = 0;
  let sumDelta = 0;
  let maxCombo = 0;
  let maxFeverLevel = 1;
  let bestScore = 0;
  let totalFast = 0;
  let totalSlow = 0;
  const songCounts = new Map<string, number>();

  for (const e of entries) {
    totalNotes += e.totalNotes;
    if (e.cleared) clearCount++;
    if (e.fullCombo) fcCount++;
    if (e.bossDefeated) bossWins++;
    sumAcc += e.accuracy;
    sumStd += e.deltaStdDevMs;
    sumDelta += e.avgDeltaMs;
    maxCombo = Math.max(maxCombo, e.maxCombo);
    maxFeverLevel = Math.max(maxFeverLevel, e.maxFeverLevel);
    bestScore = Math.max(bestScore, e.score);
    totalFast += e.fastCount;
    totalSlow += e.slowCount;
    songCounts.set(e.title, (songCounts.get(e.title) ?? 0) + 1);
  }

  const avgAccuracy = sumAcc / count;
  const avgStdDevMs = sumStd / count;
  const avgDeltaMs = sumDelta / count;
  const fastSlowSum = Math.max(1, totalFast + totalSlow);
  const fastRatio = totalFast / fastSlowSum;

  let timingArchetype = {
    label: '絕對節拍機',
    desc: '早拍晚拍幾乎歸零，體內自帶石英鐘！',
    color: '#34d399',
  };
  if (avgDeltaMs <= -12) {
    timingArchetype = {
      label: '急性子衝鋒手',
      desc: '總是搶在拍點前就出手，建議微調 Offset 往負值修正。',
      color: '#38bdf8',
    };
  } else if (avgDeltaMs >= 12) {
    timingArchetype = {
      label: '靈魂拖拍派',
      desc: '喜歡等音樂出來再回擊，藍牙耳機記得開校準！',
      color: '#c084fc',
    };
  } else if (avgStdDevMs <= 16) {
    timingArchetype = {
      label: '精密節拍大師',
      desc: '誤差極度集中，穩定度足以挑戰皆傳！',
      color: '#facc15',
    };
  }

  let topSong: { title: string; count: number } | null = null;
  for (const [title, c] of songCounts.entries()) {
    if (!topSong || c > topSong.count) topSong = { title, count: c };
  }

  const clamp100 = (n: number) => Math.max(10, Math.min(100, Math.round(n)));
  const avgNotes = totalNotes / count;
  const clearRate = clearCount / count;
  const speedScore = clamp100((avgNotes / 420) * 100);
  const accScore = clamp100(avgAccuracy);
  const stabilityScore = clamp100(115 - avgStdDevMs * 2.2);
  const staminaScore = clamp100((Math.log10(totalNotes + 10) / 4.2) * 100);
  const feverScore = clamp100((maxFeverLevel / 5) * 70 + Math.min(30, (maxCombo / 400) * 30));
  const challengeScore = clamp100(clearRate * 65 + Math.min(35, fcCount * 8 + bossWins * 12));

  return {
    totalPlays: count,
    totalNotes,
    clearCount,
    fcCount,
    bossWins: bossWinsOverride ?? bossWins,
    avgAccuracy,
    avgStdDevMs,
    avgDeltaMs,
    maxCombo,
    maxFeverLevel,
    bestScore,
    fastRatio,
    timingArchetype,
    topSong,
    radar: [
      { label: '手速', value: speedScore },
      { label: '準度', value: accScore },
      { label: '穩定', value: stabilityScore },
      { label: '耐力', value: staminaScore },
      { label: '爆發', value: feverScore },
      { label: '挑戰', value: challengeScore },
    ],
    yearLabel: '2027',
  };
}
