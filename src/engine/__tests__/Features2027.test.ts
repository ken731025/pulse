import { describe, expect, it } from 'vitest';
import { BossBattleController } from '../BossBattleController';
import { FeverController, FEVER_BURST_DURATION_MS } from '../FeverController';
import { generateSmartSongKit } from '../SmartSongKit';
import { estimateMedianOffsetMs } from '../../input/MicBeatDetector';
import {
  DAN_COURSES,
  applyPlayResultToSeason,
  getSeasonTierInfo,
  recordDanCourseOutcome,
  type Season2027State,
} from '../../progression/DanAndSeason';
import { computeRelayTurn, validateClientMessage } from '../../online/OnlineProtocol';
import { PulseRoomCore, type SocketLike } from '../../online/PulseRoomCore';
import { computeYearReviewSummary } from '../../social/YearReviewStats';
import type { PlayResult } from '../../types/game';

function mockSocket(): SocketLike & { messages: unknown[] } {
  const messages: unknown[] = [];
  return {
    messages,
    send: (d: string) => messages.push(JSON.parse(d)),
    close: () => {},
  };
}

function makeDummyResult(overrides: Partial<PlayResult> = {}): PlayResult {
  return {
    chartId: 'demo-neon-rave-normal',
    title: 'Neon Rave',
    artist: 'PULSE',
    keyMode: '5k+s',
    difficulty: 'NORMAL',
    level: 6,
    score: 940000,
    exScore: 400,
    maxExScore: 440,
    accuracy: 95.5,
    maxCombo: 220,
    maxFeverLevel: 5,
    totalNotes: 220,
    counts: { 'P-GREAT': 190, GREAT: 20, GOOD: 5, BAD: 3, POOR: 2 },
    fastCount: 12,
    slowCount: 10,
    avgDeltaMs: -2,
    deltaStdDevMs: 14,
    finalGauge: 88,
    gaugeMode: 'bm98-normal',
    failedOut: false,
    cleared: true,
    fullCombo: false,
    rank: 'AA',
    gaugeHistory: [],
    playedAt: Date.now(),
    ...overrides,
  };
}

describe('2027 Features Suite', () => {
  it('SmartSongKit generates themed preset + 4-tier ladder + automatic DROP HITs', () => {
    const kit = generateSmartSongKit({
      prompt: '賽博深夜電音超炸',
      title: 'Midnight Cyber',
      bpm: 160,
      durationMs: 90_000,
      keyMode: '5k+s',
    });
    expect(kit.preset.id).toBe('cyber-pulse');
    expect(kit.charts).toHaveLength(4);
    expect(kit.charts.map((c) => c.difficulty)).toEqual(['EASY', 'NORMAL', 'HARD', 'MASTER']);
    expect(kit.dropBars.length).toBeGreaterThan(0);
    expect(kit.charts.every((c) => c.notes.some((n) => n.isDropHit))).toBe(true);
  });

  it('DanAndSeason tracks XP tiers, unlocked titles, and Dan Course clears', () => {
    let state: Season2027State = {
      xp: 0,
      totalPlays: 0,
      bossWins: 0,
      unlockedTitles: ['PULSE 玩家'],
      equippedTitle: 'PULSE 玩家',
      danRecords: {},
    };
    const r = makeDummyResult({ bossDefeated: true, fullCombo: true, rank: 'AAA' });
    const applied = applyPlayResultToSeason(state, r);
    expect(applied.xpGained).toBeGreaterThan(300);
    state = applied.next;
    expect(state.bossWins).toBe(1);
    expect(getSeasonTierInfo(state.xp).tier).toBeGreaterThanOrEqual(2);

    const afterDan = recordDanCourseOutcome(state, DAN_COURSES[0].id, true, 96.4, 82);
    expect(afterDan.danRecords[DAN_COURSES[0].id].cleared).toBe(true);
    expect(afterDan.unlockedTitles).toContain(DAN_COURSES[0].rewardTitle);
  });

  it('BossBattleController deals Fever/Burst multiplied damage and triggers defeat', () => {
    const boss = new BossBattleController(true, 60, 10, 'Test');
    expect(boss.defeated).toBe(false);
    boss.update(18_000, 140, 18_000);
    expect(['tremble', 'curtain', 'overdrive']).toContain(boss.attack);

    for (let i = 0; i < 60; i++) {
      boss.onJudge('P-GREAT', 5, true, 20_000 + i * 100);
    }
    expect(boss.defeated).toBe(true);
    expect(boss.hp).toBe(0);
  });

  it('FeverController supports MV Awakening Skill Burst lifecycle without breaking reset', () => {
    const fever = new FeverController(true, 100);
    expect(fever.isBurstReady(0)).toBe(false);
    // Reach MAX x5
    for (let i = 0; i < 100; i++) {
      fever.onJudge('P-GREAT', i * 100);
    }
    expect(fever.level).toBe(5);
    expect(fever.isBurstReady(10_500)).toBe(true);
    expect(fever.tryActivateBurst(10_500)).toBe(true);
    expect(fever.burstActive).toBe(true);
    expect(fever.burstCount).toBe(1);
    fever.update(10_500 + FEVER_BURST_DURATION_MS + 10);
    expect(fever.burstActive).toBe(false);
    fever.reset();
    expect(fever.burstCount).toBe(0);
  });

  it('YearReviewStats computes 6-axis radar and timing archetype', () => {
    const summary = computeYearReviewSummary([
      {
        chartId: 'a',
        title: 'Track A',
        artist: 'Artist',
        keyMode: '5k+s',
        score: 960000,
        accuracy: 97,
        maxCombo: 350,
        maxFeverLevel: 5,
        totalNotes: 400,
        avgDeltaMs: -15,
        deltaStdDevMs: 12,
        fastCount: 80,
        slowCount: 20,
        cleared: true,
        fullCombo: true,
        bossDefeated: true,
        rank: 'AAA',
        playedAt: Date.now(),
      },
    ]);
    expect(summary.radar).toHaveLength(6);
    expect(summary.timingArchetype.label).toBe('急性子衝鋒手');
    expect(summary.topSong?.title).toBe('Track A');
  });

  it('Online Relay turn math and spectator emote broadcasting work cleanly', () => {
    const turn0 = computeRelayTurn(0, 120, 3, 8);
    expect(turn0.activeIndex).toBe(0);
    const barMs = (60_000 / 120) * 4;
    const turn1 = computeRelayTurn(barMs * 8 + 10, 120, 3, 8);
    expect(turn1.activeIndex).toBe(1);

    expect(validateClientMessage({ type: 'emote', text: '🔥' })).toEqual({ type: 'emote', text: '🔥' });

    const room = new PulseRoomCore('RLY202', () => 1000);
    const s1 = mockSocket();
    const spec = mockSocket();
    room.handleMessage(s1, { type: 'join', playerId: 'p1', name: 'P1' });
    room.handleMessage(s1, { type: 'update_rules', gaugeMode: 'bm98-normal', matchMode: 'relay' });
    expect(room.getState().matchMode).toBe('relay');

    room.handleMessage(spec, { type: 'join', playerId: 'sp1', name: 'Fan', role: 'spectator' });
    expect(room.getState().players).toHaveLength(1);
    expect(room.getState().spectatorCount).toBe(1);

    room.handleMessage(spec, { type: 'emote', text: '神手！' });
    const emoteMsg = s1.messages.find((m) => (m as { type?: string }).type === 'emote_event') as {
      data?: { text?: string; role?: string };
    };
    expect(emoteMsg?.data?.text).toBe('神手！');
    expect(emoteMsg?.data?.role).toBe('spectator');
  });

  it('MicBeatDetector median offset helper clamps and ignores outliers cleanly', () => {
    expect(estimateMedianOffsetMs([10, 20, 30, 180])).toBe(25);
    expect(estimateMedianOffsetMs([500, 600])).toBe(200);
    expect(estimateMedianOffsetMs([-500, -400])).toBe(-200);
    expect(estimateMedianOffsetMs([])).toBe(0);
  });
});
