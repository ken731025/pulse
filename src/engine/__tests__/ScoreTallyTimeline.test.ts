import { describe, expect, it } from 'vitest';
import {
  computeTallyFrame,
  getTallyPhaseMarks,
  isAllPerfectResult,
  isNewRecordResult,
  resolveTallyBanner,
} from '../ScoreTallyTimeline';
import type { PlayResult } from '../../types/game';

function makeResult(overrides: Partial<PlayResult> = {}): PlayResult {
  return {
    chartId: 'lyria-neon-overdrive-5ks-normal',
    title: 'NEON OVERDRIVE',
    artist: 'PULSE × Lyria 4',
    keyMode: '5k+s',
    difficulty: 'NORMAL',
    level: 6,
    score: 965_420,
    exScore: 710,
    maxExScore: 736,
    accuracy: 96.47,
    maxCombo: 320,
    maxFeverLevel: 5,
    totalNotes: 368,
    counts: { 'P-GREAT': 340, GREAT: 20, GOOD: 5, BAD: 2, POOR: 1 },
    fastCount: 15,
    slowCount: 12,
    avgDeltaMs: -1.2,
    finalGauge: 92,
    gaugeMode: 'bm98-normal',
    failedOut: false,
    cleared: true,
    fullCombo: false,
    rank: 'AAA',
    gaugeHistory: [],
    playedAt: Date.now(),
    ...overrides,
  };
}

describe('ScoreTallyTimeline', () => {
  it('resolves banners with correct priority (ALL_PERFECT > DAN > BOSS > FC > CLEAR > FAILED)', () => {
    const ap = makeResult({
      fullCombo: true,
      counts: { 'P-GREAT': 368, GREAT: 0, GOOD: 0, BAD: 0, POOR: 0 },
    });
    expect(isAllPerfectResult(ap)).toBe(true);
    expect(resolveTallyBanner(ap).kind).toBe('ALL_PERFECT');

    expect(resolveTallyBanner(makeResult({ danCourseCleared: true })).kind).toBe('DAN_CLEARED');
    expect(resolveTallyBanner(makeResult({ bossDefeated: true, bossName: 'CHRONO' })).kind).toBe(
      'BOSS_DEFEATED'
    );
    expect(resolveTallyBanner(makeResult({ fullCombo: true })).kind).toBe('FULL_COMBO');
    expect(resolveTallyBanner(makeResult({ cleared: true })).kind).toBe('STAGE_CLEAR');
    expect(resolveTallyBanner(makeResult({ cleared: false, rank: 'D' })).kind).toBe('TRACK_FAILED');
  });

  it('progresses monotonically through banner -> rolling -> stamp -> hold -> done', () => {
    const res = makeResult();
    const marks = getTallyPhaseMarks();
    expect(marks.totalDurationMs).toBe(3250);

    const f0 = computeTallyFrame(0, res, { previousBestScore: 900_000 });
    expect(f0.phase).toBe('banner');
    expect(f0.displayScore).toBe(0);
    expect(f0.rankVisible).toBe(false);
    expect(f0.isNewRecord).toBe(true);
    expect(f0.scoreDeltaFromBest).toBe(65_420);

    const fMid = computeTallyFrame(1100, res, { previousBestScore: 900_000 });
    expect(fMid.phase).toBe('rolling');
    expect(fMid.displayScore).toBeGreaterThan(0);
    expect(fMid.displayScore).toBeLessThan(res.score);
    expect(fMid.rankVisible).toBe(false);

    const fStamp = computeTallyFrame(1850, res, { previousBestScore: 900_000 });
    expect(fStamp.phase).toBe('stamp');
    expect(fStamp.displayScore).toBe(res.score);
    expect(fStamp.displayAccuracy).toBe(res.accuracy);
    expect(fStamp.rankVisible).toBe(true);
    expect(fStamp.rankStampOpacity).toBeGreaterThan(0);

    const fHold = computeTallyFrame(2800, res);
    expect(fHold.phase).toBe('hold');
    expect(fHold.rankStampScale).toBe(1);
    expect(fHold.showBonuses).toBe(true);
    expect(fHold.completed).toBe(false);

    const fDone = computeTallyFrame(3300, res);
    expect(fDone.phase).toBe('done');
    expect(fDone.completed).toBe(true);
    expect(fDone.judgeCounts).toEqual([340, 20, 5, 2, 1]);
  });

  it('uses compact timing for Dan intermission and instant values for reducedMotion', () => {
    const res = makeResult();
    const danMarks = getTallyPhaseMarks({ isDanIntermission: true });
    expect(danMarks.totalDurationMs).toBe(2600);

    const rm = computeTallyFrame(50, res, { reducedMotion: true });
    expect(rm.displayScore).toBe(res.score);
    expect(rm.rankVisible).toBe(true);
    expect(rm.rankStampScale).toBe(1);
    expect(rm.completed).toBe(false);

    const rmDone = computeTallyFrame(1300, res, { reducedMotion: true });
    expect(rmDone.completed).toBe(true);
  });

  it('disables NEW RECORD when autoScratch assist is active or on first play', () => {
    const res = makeResult();
    expect(isNewRecordResult(res, null)).toBe(false);
    expect(isNewRecordResult(res, 990_000)).toBe(false);
    expect(isNewRecordResult(res, 900_000)).toBe(true);
    expect(
      isNewRecordResult(
        makeResult({ activeMods: { laneMod: 'off', suddenPlusRatio: 0, autoScratch: true } }),
        900_000
      )
    ).toBe(false);
  });
});
