import type { ChartNote, PulseChart } from '../types/chart';
import type { JudgeGrade } from '../types/game';
import type { OnlineLaneEvent, OnlineProgressSnapshot } from './OnlineProtocol';

export interface MirrorNote extends ChartNote {
  state: 'pending' | 'holding' | 'hit' | 'missed';
}

export interface MirrorHitFlash {
  lane: number;
  grade: JudgeGrade;
  timestampMs: number;
}

/**
 * Lightweight audio-free visual mirror of the opponent in a 2-player online duel.
 * Never affects local judging, scoring, or audio.
 */
export class OpponentMirror {
  public readonly chart: PulseChart;
  public readonly notes: MirrorNote[];
  private readonly noteById = new Map<string, MirrorNote>();
  public readonly laneCount: number;
  public readonly lanePressed: boolean[];
  public readonly laneFlashTime: number[];
  public readonly recentHits: MirrorHitFlash[] = [];

  public opponentName = 'OPPONENT';
  public opponentColor = '#fb7185';
  public score = 0;
  public accuracy = 100;
  public combo = 0;
  public gauge = 20;
  public failedOut = false;
  public disconnected = false;
  public lastJudge: { grade: JudgeGrade; timestampMs: number } | null = null;
  private missCursor = 0;

  constructor(chart: PulseChart, opponentName = 'OPPONENT', opponentColor = '#fb7185') {
    this.chart = chart;
    this.opponentName = opponentName;
    this.opponentColor = opponentColor;
    this.laneCount = chart.keyMode === '5k+s' ? 6 : 4;
    this.lanePressed = new Array<boolean>(this.laneCount).fill(false);
    this.laneFlashTime = new Array<number>(this.laneCount).fill(-9999);
    this.notes = chart.notes
      .map((n) => ({ ...n, state: 'pending' as const }))
      .sort((a, b) => a.timeMs - b.timeMs);
    for (const n of this.notes) this.noteById.set(n.id, n);
  }

  public applyLaneEvent(ev: OnlineLaneEvent, visualNowMs: number): void {
    const lane = Math.max(0, Math.min(this.laneCount - 1, ev.lane));
    this.lanePressed[lane] = ev.pressed;
    if (ev.pressed) {
      this.laneFlashTime[lane] = visualNowMs;
    }

    if (ev.noteId) {
      const target = this.noteById.get(ev.noteId);
      if (target) {
        const isLong = Boolean(target.endTimeMs && target.endTimeMs > target.timeMs);
        if (ev.grade === 'POOR' || ev.grade === 'BAD') {
          target.state = 'missed';
        } else if (isLong && !ev.isLongEnd && ev.pressed) {
          target.state = 'holding';
        } else {
          target.state = 'hit';
        }
      }
    }

    if (ev.grade) {
      this.lastJudge = { grade: ev.grade, timestampMs: visualNowMs };
      if (ev.grade === 'P-GREAT' || ev.grade === 'GREAT' || ev.grade === 'GOOD') {
        this.recentHits.push({ lane, grade: ev.grade, timestampMs: visualNowMs });
        if (this.recentHits.length > 16) this.recentHits.shift();
      }
    }
  }

  public applyProgress(snap: OnlineProgressSnapshot): void {
    this.score = snap.score;
    this.accuracy = snap.accuracy;
    this.combo = snap.combo;
    this.gauge = snap.gauge;
    this.failedOut = snap.failedOut;
    if (typeof snap.pressedMask === 'number') {
      this.applyPressedMask(snap.pressedMask);
    }
  }

  /** Self-heals any dropped key-up packet so opponent key beams never stick. */
  public applyPressedMask(mask: number): void {
    for (let i = 0; i < this.laneCount; i++) {
      this.lanePressed[i] = Boolean((mask >> i) & 1);
    }
  }

  /** Marks notes long past the judge window as missed for clean visual decay. */
  public sweepMissed(songTimeMs: number, missWindowMs = 240): void {
    while (this.missCursor < this.notes.length) {
      const n = this.notes[this.missCursor];
      const checkMs = n.endTimeMs && n.endTimeMs > n.timeMs ? n.endTimeMs : n.timeMs;
      if (songTimeMs - checkMs <= missWindowMs) break;
      if (n.state === 'pending' || n.state === 'holding') {
        n.state = 'missed';
      }
      this.missCursor++;
    }
  }
}

export function buildPressedMask(lanePressed: readonly boolean[]): number {
  let mask = 0;
  const count = Math.min(6, lanePressed.length);
  for (let i = 0; i < count; i++) {
    if (lanePressed[i]) mask |= 1 << i;
  }
  return mask;
}
