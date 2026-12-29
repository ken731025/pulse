import type { ChartNote } from '../types/chart';
import type { DropHitSummary, JudgeGrade } from '../types/game';

export type DropImpactKind = 'perfect-max' | 'perfect' | 'hit' | 'miss';

export interface DropEventState {
  readonly dropIndex: number;
  readonly bar: number;
  readonly dropTimeMs: number;
  readonly chargeStartMs: number;
  readonly silenceStartMs: number;
  readonly afterglowEndMs: number;
  readonly dropNoteId: string;
  readonly dropLane: number;
  readonly chargeNoteIds: ReadonlySet<string>;
  readonly chargeTotal: number;
  chargeHits: number;
  resolved: boolean;
  outcome?: DropImpactKind;
  isAuto: boolean;
  triggeredAtVisualMs: number;
  triggeredSongMs: number;
}

export interface DropTriggerResult {
  kind: DropImpactKind;
  isMax: boolean;
  isAuto: boolean;
  dropIndex: number;
  dropTimeMs: number;
}

export interface DropBurstVisual {
  kind: DropImpactKind;
  isMax: boolean;
  isAuto: boolean;
  progress01: number; // 0 -> 1 over 4 beats
  rainbowTrail: boolean;
  lane: number;
}

export interface DropHitVisualState {
  enabled: boolean;
  phase: 'idle' | 'charging' | 'silence' | 'detonated';
  chargeNoteIds: ReadonlySet<string>;
  dropNoteIds: ReadonlySet<string>;
  activeDrop: {
    dropIndex: number;
    dropNoteId: string;
    dropLane: number;
    dropTimeMs: number;
    chargeHits: number;
    chargeTotal: number;
    chargeRatio: number;
    isMax: boolean;
    silenceProgress: number; // 0..1 during [T-B, T]
    tutorialHint?: string;
  } | null;
  burst: DropBurstVisual | null;
}

const MAX_CHARGE_THRESHOLD = 0.75;
const TIME_MATCH_TOLERANCE_MS = 28;

/**
 * 「一拍炸場｜DROP HIT」核心狀態機：
 * - T-8B .. T-B：蓄力段（短音標金色，命中率 >= 75% 點亮 MAX，不設最低門檻）
 * - T-B .. T：全場留白一拍（背景收縮為細線，巨型音符沿正常流速進場）
 * - T：引爆點（單次觸發保護，區分手動完美 / MAX 完美 / 普通命中 / Miss / AUTO-SCRATCH）
 */
export class DropHitController {
  public readonly enabled: boolean;
  public readonly bpm: number;
  public readonly beatMs: number;
  public readonly tutorialHint?: string;
  public readonly events: DropEventState[];

  private readonly chargeNoteToEvent = new Map<string, DropEventState>();
  private readonly dropNoteToEvent = new Map<string, DropEventState>();
  private readonly allChargeNoteIds = new Set<string>();
  private readonly allDropNoteIds = new Set<string>();
  private readonly countedChargeNoteIds = new Set<string>();

  constructor(
    notes: readonly ChartNote[],
    bpm: number,
    dropBars: readonly number[] | undefined,
    enabled: boolean,
    tutorialHint?: string
  ) {
    this.bpm = Math.max(40, bpm || 120);
    this.beatMs = 60_000 / this.bpm;
    this.tutorialHint = tutorialHint;
    this.events = [];

    if (!enabled || !dropBars || dropBars.length === 0) {
      this.enabled = false;
      return;
    }

    const sortedBars = [...dropBars].filter((b) => Number.isFinite(b) && b >= 2).sort((a, b) => a - b);

    sortedBars.forEach((bar, dropIndex) => {
      const dropTimeMs = Math.round((bar - 1) * 4 * this.beatMs);
      const chargeStartMs = dropTimeMs - 8 * this.beatMs;
      const silenceStartMs = dropTimeMs - this.beatMs;
      const afterglowEndMs = dropTimeMs + 4 * this.beatMs;

      const dropNote = notes.find(
        (n) => n.isDropHit && Math.abs(n.timeMs - dropTimeMs) <= TIME_MATCH_TOLERANCE_MS
      );
      if (!dropNote) return;

      const chargeSet = new Set<string>();
      for (const n of notes) {
        if (n.id === dropNote.id || n.isDropHit) continue;
        // 僅將蓄力段 [T-8B, T-B) 內的普通短音納入蓄力計數
        if (n.endTimeMs && n.endTimeMs > n.timeMs) continue;
        if (n.timeMs >= chargeStartMs - 15 && n.timeMs < silenceStartMs - 15) {
          chargeSet.add(n.id);
        }
      }

      const ev: DropEventState = {
        dropIndex,
        bar,
        dropTimeMs: dropNote.timeMs,
        chargeStartMs,
        silenceStartMs,
        afterglowEndMs,
        dropNoteId: dropNote.id,
        dropLane: dropNote.lane,
        chargeNoteIds: chargeSet,
        chargeTotal: chargeSet.size,
        chargeHits: 0,
        resolved: false,
        isAuto: false,
        triggeredAtVisualMs: -Infinity,
        triggeredSongMs: -Infinity,
      };

      this.events.push(ev);
      this.dropNoteToEvent.set(dropNote.id, ev);
      this.allDropNoteIds.add(dropNote.id);
      for (const cid of chargeSet) {
        this.chargeNoteToEvent.set(cid, ev);
        this.allChargeNoteIds.add(cid);
      }
    });

    this.enabled = this.events.length > 0;
  }

  public reset(): void {
    this.countedChargeNoteIds.clear();
    for (const ev of this.events) {
      ev.chargeHits = 0;
      ev.resolved = false;
      ev.outcome = undefined;
      ev.isAuto = false;
      ev.triggeredAtVisualMs = -Infinity;
      ev.triggeredSongMs = -Infinity;
    }
  }

  public isChargeNote(noteId: string): boolean {
    return this.allChargeNoteIds.has(noteId);
  }

  public isDropNote(noteId: string): boolean {
    return this.allDropNoteIds.has(noteId);
  }

  public isEventMax(ev: DropEventState): boolean {
    if (ev.chargeTotal <= 0) return false;
    return ev.chargeHits / ev.chargeTotal >= MAX_CHARGE_THRESHOLD;
  }

  /**
   * 記錄任一音符判定：
   * - 蓄力段金色短音命中時充能（每顆限計一次）
   * - 引爆音符觸發時回傳單次引爆結果（同一事件絕不重複觸發）
   */
  public onNoteJudged(
    noteId: string | undefined,
    grade: JudgeGrade,
    songTimeMs: number,
    visualNowMs: number,
    isAutoScratch = false
  ): DropTriggerResult | null {
    if (!this.enabled || !noteId) return null;

    // 1. 檢查是否為蓄力段音符
    const chargeEv = this.chargeNoteToEvent.get(noteId);
    if (chargeEv && !chargeEv.resolved && !this.countedChargeNoteIds.has(noteId)) {
      this.countedChargeNoteIds.add(noteId);
      if (grade === 'P-GREAT' || grade === 'GREAT' || grade === 'GOOD') {
        chargeEv.chargeHits++;
      }
      return null;
    }

    // 2. 檢查是否為引爆音符（嚴格單次觸發）
    const dropEv = this.dropNoteToEvent.get(noteId);
    if (!dropEv || dropEv.resolved) return null;

    dropEv.resolved = true;
    dropEv.isAuto = Boolean(isAutoScratch);
    dropEv.triggeredAtVisualMs = visualNowMs;
    dropEv.triggeredSongMs = songTimeMs;

    const isMax = this.isEventMax(dropEv);
    let kind: DropImpactKind;
    if (grade === 'BAD' || grade === 'POOR') {
      kind = 'miss';
    } else if (grade === 'P-GREAT') {
      kind = isMax ? 'perfect-max' : 'perfect';
    } else {
      kind = 'hit';
    }

    dropEv.outcome = kind;
    return {
      kind,
      isMax,
      isAuto: dropEv.isAuto,
      dropIndex: dropEv.dropIndex,
      dropTimeMs: dropEv.dropTimeMs,
    };
  }

  /**
   * 取得當前幀的視覺快照（供 CanvasRenderer 與 ProceduralBga 同步繪製）
   */
  public getVisualSnapshot(songTimeMs: number, visualNowMs: number): DropHitVisualState {
    if (!this.enabled) {
      return {
        enabled: false,
        phase: 'idle',
        chargeNoteIds: this.allChargeNoteIds,
        dropNoteIds: this.allDropNoteIds,
        activeDrop: null,
        burst: null,
      };
    }

    const burstDurMs = Math.max(600, this.beatMs * 4);

    // 1. 優先檢查剛觸發且尚在 4 拍餘輝內的引爆特效
    let activeBurst: DropBurstVisual | null = null;
    for (let i = this.events.length - 1; i >= 0; i--) {
      const ev = this.events[i];
      if (!ev.resolved || !ev.outcome) continue;
      const elapsed = visualNowMs - ev.triggeredAtVisualMs;
      if (elapsed >= 0 && elapsed <= burstDurMs) {
        const isMax = this.isEventMax(ev);
        activeBurst = {
          kind: ev.outcome,
          isMax,
          isAuto: ev.isAuto,
          progress01: Math.min(1, elapsed / burstDurMs),
          rainbowTrail: ev.outcome === 'perfect-max',
          lane: ev.dropLane,
        };
        break;
      }
    }

    // 2. 尋找目前處於蓄力段或留白段的未結案引爆事件
    for (let i = 0; i < this.events.length; i++) {
      const ev = this.events[i];
      if (ev.resolved) continue;

      if (songTimeMs >= ev.silenceStartMs && songTimeMs <= ev.dropTimeMs + 220) {
        const silenceProgress = Math.max(
          0,
          Math.min(1, (songTimeMs - ev.silenceStartMs) / Math.max(1, this.beatMs))
        );
        const chargeRatio = ev.chargeTotal > 0 ? Math.min(1, ev.chargeHits / ev.chargeTotal) : 0;
        return {
          enabled: true,
          phase: 'silence',
          chargeNoteIds: this.allChargeNoteIds,
          dropNoteIds: this.allDropNoteIds,
          activeDrop: {
            dropIndex: ev.dropIndex,
            dropNoteId: ev.dropNoteId,
            dropLane: ev.dropLane,
            dropTimeMs: ev.dropTimeMs,
            chargeHits: ev.chargeHits,
            chargeTotal: ev.chargeTotal,
            chargeRatio,
            isMax: this.isEventMax(ev),
            silenceProgress,
            tutorialHint: ev.dropIndex === 0 ? this.tutorialHint : undefined,
          },
          burst: activeBurst,
        };
      }

      if (songTimeMs >= ev.chargeStartMs && songTimeMs < ev.silenceStartMs) {
        const chargeRatio = ev.chargeTotal > 0 ? Math.min(1, ev.chargeHits / ev.chargeTotal) : 0;
        return {
          enabled: true,
          phase: 'charging',
          chargeNoteIds: this.allChargeNoteIds,
          dropNoteIds: this.allDropNoteIds,
          activeDrop: {
            dropIndex: ev.dropIndex,
            dropNoteId: ev.dropNoteId,
            dropLane: ev.dropLane,
            dropTimeMs: ev.dropTimeMs,
            chargeHits: ev.chargeHits,
            chargeTotal: ev.chargeTotal,
            chargeRatio,
            isMax: this.isEventMax(ev),
            silenceProgress: 0,
            tutorialHint: ev.dropIndex === 0 ? this.tutorialHint : undefined,
          },
          burst: activeBurst,
        };
      }
    }

    return {
      enabled: true,
      phase: activeBurst ? 'detonated' : 'idle',
      chargeNoteIds: this.allChargeNoteIds,
      dropNoteIds: this.allDropNoteIds,
      activeDrop: null,
      burst: activeBurst,
    };
  }

  public buildSummary(): DropHitSummary {
    let perfectDrops = 0;
    let maxPerfectDrops = 0;
    let hitDrops = 0;
    let autoDrops = 0;

    for (const ev of this.events) {
      if (!ev.resolved || !ev.outcome) continue;
      if (ev.isAuto) {
        autoDrops++;
        continue;
      }
      if (ev.outcome === 'perfect-max') {
        perfectDrops++;
        maxPerfectDrops++;
        hitDrops++;
      } else if (ev.outcome === 'perfect') {
        perfectDrops++;
        hitDrops++;
      } else if (ev.outcome === 'hit') {
        hitDrops++;
      }
    }

    return {
      totalDrops: this.events.length,
      perfectDrops,
      maxPerfectDrops,
      hitDrops,
      autoDrops,
    };
  }
}
