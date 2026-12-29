import type { ChartNote, PulseChart } from '../types/chart';
import type { JudgeGrade } from '../types/game';
import type { OnlineLaneEvent, OnlineProgressSnapshot } from './OnlineProtocol';

/** Default visual playback buffer (ms) so opponent notes and queued hits stay locked together. */
export const OPPONENT_SYNC_BUFFER_MS = 100;

const MAX_EVENT_QUEUE_SIZE = 256;
const CLOCK_SNAP_THRESHOLD_MS = 180;
const CLOCK_LERP_FACTOR = 0.22;
const MAX_BACKWARD_HOLD_MS = 60;
const STUCK_KEY_HEAL_AGE_MS = 350;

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
 * Tracks the opponent's independent song clock and replays queued lane events on the
 * exact same buffered timeline (`renderSongMs = estimatedSongMs - bufferMs`) so hits
 * always match falling notes regardless of start offset, offsetMs, or network jitter.
 */
export class OpponentMirror {
  public readonly chart: PulseChart;
  public readonly notes: MirrorNote[];
  private readonly noteById = new Map<string, MirrorNote>();
  public readonly laneCount: number;
  public readonly lanePressed: boolean[];
  public readonly laneFlashTime: number[];
  public readonly recentHits: MirrorHitFlash[] = [];
  public readonly bufferMs: number;

  public opponentName = 'OPPONENT';
  public opponentColor = '#fb7185';
  public score = 0;
  public accuracy = 100;
  public combo = 0;
  public gauge = 20;
  public failedOut = false;
  public disconnected = false;
  public lastJudge: { grade: JudgeGrade; timestampMs: number } | null = null;

  /** Estimated real-time songMs of the opponent (extrapolated smoothly between packets). */
  public estimatedSongMs: number | null = null;
  /** Monotonic buffered songMs used to draw notes AND trigger queued lane events together. */
  public renderSongMs: number | null = null;

  private readonly eventQueue: OnlineLaneEvent[] = [];
  private readonly lastCommittedAtByLane: number[];
  private lastMask: number | null = null;
  private missCursor = 0;

  constructor(
    chart: PulseChart,
    opponentName = 'OPPONENT',
    opponentColor = '#fb7185',
    bufferMs = OPPONENT_SYNC_BUFFER_MS
  ) {
    this.chart = chart;
    this.opponentName = opponentName;
    this.opponentColor = opponentColor;
    this.bufferMs = Math.max(0, Math.min(400, Number.isFinite(bufferMs) ? bufferMs : OPPONENT_SYNC_BUFFER_MS));
    this.laneCount = chart.keyMode === '5k+s' ? 6 : 4;
    this.lanePressed = new Array<boolean>(this.laneCount).fill(false);
    this.laneFlashTime = new Array<number>(this.laneCount).fill(-9999);
    this.lastCommittedAtByLane = new Array<number>(this.laneCount).fill(-9999);
    this.notes = chart.notes
      .map((n) => ({ ...n, state: 'pending' as const }))
      .sort((a, b) => a.timeMs - b.timeMs);
    for (const n of this.notes) this.noteById.set(n.id, n);
  }

  public get pendingEventCount(): number {
    return this.eventQueue.length;
  }

  /** Returns the opponent's synchronized render songMs, falling back to local songMs before first packet. */
  public getRenderSongMs(fallbackLocalSongMs = 0): number {
    return this.renderSongMs ?? fallbackLocalSongMs;
  }

  /** Anchors the opponent's independent clock from a packet's songMs + estimated one-way latency. */
  public syncClock(sampleSongMs: number, oneWayLatencyMs = 40): void {
    if (!Number.isFinite(sampleSongMs)) return;
    const oneWay = Math.max(0, Math.min(250, Number.isFinite(oneWayLatencyMs) ? oneWayLatencyMs : 40));
    const target = sampleSongMs + oneWay;

    if (this.estimatedSongMs === null || Math.abs(target - this.estimatedSongMs) > CLOCK_SNAP_THRESHOLD_MS) {
      this.estimatedSongMs = target;
      const nextRender = target - this.bufferMs;
      if (this.renderSongMs === null || Math.abs(nextRender - this.renderSongMs) > CLOCK_SNAP_THRESHOLD_MS) {
        this.renderSongMs = nextRender;
      }
    } else {
      this.estimatedSongMs += (target - this.estimatedSongMs) * CLOCK_LERP_FACTOR;
    }
  }

  /** Queues an incoming opponent lane event so it replays on the opponent's buffered song timeline. */
  public applyLaneEvent(ev: OnlineLaneEvent, visualNowMs: number, oneWayLatencyMs = 40): void {
    this.syncClock(ev.songMs, oneWayLatencyMs);

    if (this.bufferMs === 0) {
      this.commitLaneEvent(ev, visualNowMs);
      return;
    }

    // Insert keeping queue sorted by songMs (almost always appends at the tail).
    let insertIdx = this.eventQueue.length;
    while (insertIdx > 0 && this.eventQueue[insertIdx - 1].songMs > ev.songMs) {
      insertIdx--;
    }
    this.eventQueue.splice(insertIdx, 0, ev);

    // Safety cap: immediately flush oldest events if the queue ever grows abnormally large.
    while (this.eventQueue.length > MAX_EVENT_QUEUE_SIZE) {
      const oldest = this.eventQueue.shift();
      if (oldest) this.commitLaneEvent(oldest, visualNowMs);
    }

    // Late packet whose songMs has already passed renderSongMs: commit immediately on arrival.
    if (this.renderSongMs !== null && ev.songMs <= this.renderSongMs) {
      this.flushDueEvents(visualNowMs);
    }
  }

  /** Advances the opponent's clock by dtSec, flushes due queued events, heals stuck keys, and sweeps misses. */
  public advance(dtSec: number, visualNowMs: number, fallbackLocalSongMs = 0): number {
    if (this.estimatedSongMs === null) {
      return fallbackLocalSongMs;
    }

    if (!this.disconnected && Number.isFinite(dtSec) && dtSec > 0) {
      this.estimatedSongMs += Math.min(0.1, dtSec) * 1000;
    }

    const candidateRenderMs = this.estimatedSongMs - this.bufferMs;
    if (this.renderSongMs === null) {
      this.renderSongMs = candidateRenderMs;
    } else if (candidateRenderMs >= this.renderSongMs) {
      this.renderSongMs = candidateRenderMs;
    } else if (this.renderSongMs - candidateRenderMs > MAX_BACKWARD_HOLD_MS) {
      // Major clock correction (e.g. opponent restarted or jumped significantly).
      this.renderSongMs = candidateRenderMs;
    }

    this.flushDueEvents(visualNowMs);
    this.reconcilePressedMask(visualNowMs);
    this.sweepMissed(this.renderSongMs);
    return this.renderSongMs;
  }

  private flushDueEvents(visualNowMs: number): void {
    if (this.renderSongMs === null) return;
    while (this.eventQueue.length > 0 && this.eventQueue[0].songMs <= this.renderSongMs) {
      const ev = this.eventQueue.shift()!;
      this.commitLaneEvent(ev, visualNowMs);
    }
  }

  private commitLaneEvent(ev: OnlineLaneEvent, visualNowMs: number): void {
    const lane = Math.max(0, Math.min(this.laneCount - 1, ev.lane));
    this.lanePressed[lane] = ev.pressed;
    this.lastCommittedAtByLane[lane] = visualNowMs;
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

  public applyProgress(snap: OnlineProgressSnapshot, oneWayLatencyMs = 40): void {
    this.score = snap.score;
    this.accuracy = snap.accuracy;
    this.combo = snap.combo;
    this.gauge = snap.gauge;
    this.failedOut = snap.failedOut;
    if (typeof snap.songMs === 'number' && Number.isFinite(snap.songMs)) {
      this.syncClock(snap.songMs, oneWayLatencyMs);
    }
    if (typeof snap.pressedMask === 'number') {
      this.lastMask = snap.pressedMask;
      if (this.bufferMs === 0 && this.eventQueue.length === 0) {
        this.applyPressedMask(snap.pressedMask);
      }
    }
  }

  private reconcilePressedMask(visualNowMs: number): void {
    if (this.lastMask === null) return;
    for (let i = 0; i < this.laneCount; i++) {
      const age = visualNowMs - this.lastCommittedAtByLane[i];
      if (age < STUCK_KEY_HEAL_AGE_MS) continue;
      const hasQueued = this.eventQueue.some((ev) => ev.lane === i);
      if (hasQueued) continue;
      const shouldBeDown = Boolean((this.lastMask >> i) & 1);
      if (this.lanePressed[i] !== shouldBeDown) {
        this.lanePressed[i] = shouldBeDown;
      }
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

export function buildPressedMask(
  lanePressed: readonly boolean[],
  reverseLaneMap?: ReadonlyMap<number, number>
): number {
  let mask = 0;
  const count = Math.min(6, lanePressed.length);
  for (let i = 0; i < count; i++) {
    if (!lanePressed[i]) continue;
    const mapped = reverseLaneMap?.get(i) ?? i;
    if (mapped >= 0 && mapped < 6) mask |= 1 << mapped;
  }
  return mask;
}
