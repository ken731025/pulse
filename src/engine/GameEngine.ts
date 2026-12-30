import type { ChartNote, PulseChart } from '../types/chart';
import { FeverController, type FeverJudgeResult } from './FeverController';
import { computeRobustTimingStats } from './OffsetDiagnostics';
import type {
  ClearRank,
  FailReason,
  GaugeMode,
  JudgeCounts,
  JudgeEvent,
  JudgeGrade,
  JudgeTimingPreset,
  PlayResult,
} from '../types/game';

export interface JudgeWindowConfig {
  readonly PGREAT: number;
  readonly GREAT: number;
  readonly GOOD: number;
  readonly BAD: number;
  readonly MISS: number;
}

/** 預設黃金平衡判定：±35ms 內即為 PERFECT */
export const JUDGE_WINDOWS_RELAXED: JudgeWindowConfig = {
  PGREAT: 35,
  GREAT: 75,
  GOOD: 120,
  BAD: 165,
  MISS: 180,
};

/** 經典街機嚴格判定：±22ms 內為 PERFECT */
export const JUDGE_WINDOWS_ARCADE: JudgeWindowConfig = {
  PGREAT: 22,
  GREAT: 45,
  GOOD: 90,
  BAD: 135,
  MISS: 150,
};

export const JUDGE_WINDOWS_MS = JUDGE_WINDOWS_RELAXED;
const HIT_HISTORY_SIZE = 24;

export type NoteRuntimeState = 'pending' | 'holding' | 'hit' | 'missed';

export interface RuntimeNote extends ChartNote {
  state: NoteRuntimeState;
  holdStartMs?: number;
}

export interface LanePressOutcome {
  judged?: JudgeEvent;
  keysoundId?: string;
  noteId?: string;
  isDropHit?: boolean;
}

export interface AutoJudgeEvent {
  lane: number;
  grade: JudgeGrade;
  isAutoScratch?: boolean;
  keysoundId?: string;
  noteId?: string;
  isDropHit?: boolean;
  isLongEnd?: boolean;
}

export class GameEngine {
  public readonly chart: PulseChart;
  public readonly gaugeMode: GaugeMode;
  public readonly missLimit: number;
  public readonly judgePreset: JudgeTimingPreset;
  public readonly autoScratch: boolean;
  public readonly fever: FeverController;
  public lastFeverEvent: FeverJudgeResult | null = null;
  private readonly trackDropEvents: boolean;
  public readonly windows: JudgeWindowConfig;
  public readonly notes: RuntimeNote[];

  public score = 0;
  public scoreMultiplier = 1.0;
  public exScore = 0;
  public combo = 0;
  public maxCombo = 0;
  /** Unmultiplied hit streak used strictly for FULL COMBO checks regardless of FEVER. */
  public baseCombo = 0;
  public maxBaseCombo = 0;
  public gauge: number;
  public missUsed = 0;
  public failedOut = false;
  public failReason?: FailReason;
  public failProgress?: number;

  public counts: JudgeCounts = {
    'P-GREAT': 0,
    GREAT: 0,
    GOOD: 0,
    BAD: 0,
    POOR: 0,
  };

  public fastCount = 0;
  public slowCount = 0;
  private deltaSum = 0;
  private deltaSamples = 0;
  private hitDeltas: number[] = [];
  private weightedScoreUnits = 0;
  private hasNonUnitMultiplier = false;

  public lastJudge: JudgeEvent | null = null;
  public lastJudgedNoteId: string | undefined = undefined;
  // Keep references to successful judgements so chords, releases and AUTO hits
  // between frames survive even when a later miss replaces lastJudge.
  private readonly hitHistory: JudgeEvent[] = [];
  private nextHit = 0;

  public recentHit(offset: number): JudgeEvent | undefined {
    if (offset < 0 || offset >= this.hitHistory.length) return undefined;
    return this.hitHistory[(this.nextHit - 1 - offset + HIT_HISTORY_SIZE) % HIT_HISTORY_SIZE];
  }

  /** Returns the most recent N non-POOR hit deltas in ms for the live timing bar (oldest → newest). */
  public getRecentTimingDeltas(maxCount = 20): number[] {
    const start = Math.max(0, this.hitDeltas.length - maxCount);
    return this.hitDeltas.slice(start);
  }

  /** 最近一次 update() 期間產生的自動判定（漏判 POOR / 長押自然收尾 P-GREAT / 自動轉盤 P-GREAT），每幀復用零 GC */
  public readonly autoJudgeEvents: AutoJudgeEvent[] = [];
  public lanePressed: boolean[];
  public laneFlashTime: number[];
  public scratchAngle = 0;
  public scratchVelocity = 0.015;

  public gaugeHistory: { progress: number; value: number }[] = [];
  public scoreBuckets: number[] = [];
  private lastSampledBucket = -1;
  private totalJudgeUnits: number;
  /** 單調遞增活躍游標：略過已判定（hit / missed）的音符前綴，讓 120Hz 每幀更新降為 O(1) */
  private updateStartIndex = 0;

  constructor(
    chart: PulseChart,
    gaugeMode: GaugeMode = 'bm98-normal',
    survivalMissLimit = 15,
    judgePreset: JudgeTimingPreset = 'relaxed',
    autoScratch = false,
    feverEnabled = false
  ) {
    this.chart = chart;
    this.gaugeMode = gaugeMode;
    this.missLimit = Math.max(1, Math.round(survivalMissLimit));
    this.judgePreset = judgePreset;
    this.autoScratch = Boolean(autoScratch) && chart.keyMode === '5k+s';
    this.trackDropEvents = Boolean(chart.dropBars && chart.dropBars.length > 0);
    this.windows = judgePreset === 'arcade' ? JUDGE_WINDOWS_ARCADE : JUDGE_WINDOWS_RELAXED;
    this.notes = chart.notes
      .map((n) => ({ ...n, state: 'pending' as NoteRuntimeState }))
      .sort((a, b) => a.timeMs - b.timeMs || a.lane - b.lane);

    const laneCount = chart.keyMode === '5k+s' ? 6 : 4;
    this.lanePressed = new Array(laneCount).fill(false);
    this.laneFlashTime = new Array(laneCount).fill(-9999);

    this.gauge =
      gaugeMode === 'ex-hard' || gaugeMode === 'survival'
        ? 100
        : gaugeMode === 'practice-nofail'
        ? 50
        : 20;

    this.totalJudgeUnits = this.recomputeTotalJudgeUnits();
    this.fever = new FeverController(feverEnabled, this.totalJudgeUnits);
    this.gaugeHistory.push({ progress: 0, value: this.gauge });
  }

  private recomputeTotalJudgeUnits(): number {
    let units = 0;
    for (const n of this.notes) {
      units += n.endTimeMs && n.endTimeMs > n.timeMs ? 2 : 1;
    }
    return Math.max(1, units);
  }

  /**
   * 動態裁切超出實際音樂結束時間的殘餘音符，並重新校準總分基數與 Full Combo 條件
   */
  public trimNotesAfter(maxSongTimeMs: number): void {
    const limit = Math.max(0, maxSongTimeMs);
    for (let i = this.notes.length - 1; i >= 0; i--) {
      const n = this.notes[i];
      if (n.state !== 'pending') continue;
      if (n.timeMs > limit) {
        this.notes.splice(i, 1);
      } else if (n.endTimeMs !== undefined && n.endTimeMs > limit) {
        n.endTimeMs = limit - n.timeMs >= 120 ? Math.round(limit) : undefined;
      }
    }
    this.totalJudgeUnits = this.recomputeTotalJudgeUnits();
    if (this.updateStartIndex > this.notes.length) {
      this.updateStartIndex = this.notes.length;
    }
  }

  public static classifyDelta(
    absDeltaMs: number,
    windows: JudgeWindowConfig = JUDGE_WINDOWS_MS
  ): JudgeGrade | null {
    if (absDeltaMs <= windows.PGREAT) return 'P-GREAT';
    if (absDeltaMs <= windows.GREAT) return 'GREAT';
    if (absDeltaMs <= windows.GOOD) return 'GOOD';
    if (absDeltaMs <= windows.BAD) return 'BAD';
    return null;
  }

  public handleLaneDown(lane: number, songTimeMs: number, visualNowMs: number): LanePressOutcome {
    if (lane < 0 || lane >= this.lanePressed.length) return {};
    this.lastJudgedNoteId = undefined;
    this.lanePressed[lane] = true;
    this.laneFlashTime[lane] = visualNowMs;

    if (this.chart.keyMode === '5k+s' && lane === 0) {
      this.scratchVelocity = 0.24;
      // AUTO-SCRATCH 啟用時，玩家誤觸轉盤僅保留視覺旋轉回饋，不搶判也不產生誤判 BAD
      if (this.autoScratch) {
        return {};
      }
    }

    // 尋找此軌最接近且在判定窗內的 pending 音符
    let target: RuntimeNote | null = null;
    let bestAbs = Infinity;
    let nearestKeysound: string | undefined;
    let nearestKsDist = Infinity;

    const startIdx = Math.max(0, this.updateStartIndex - 8);
    for (let i = startIdx; i < this.notes.length; i++) {
      const note = this.notes[i];
      if (note.lane !== lane) continue;

      if (note.keysoundId) {
        const ksDist = Math.abs(note.timeMs - songTimeMs);
        if (ksDist < nearestKsDist) {
          nearestKsDist = ksDist;
          nearestKeysound = note.keysoundId;
        }
      }

      if (note.state !== 'pending') continue;
      const diff = songTimeMs - note.timeMs; // 負=太早(FAST), 正=太晚(SLOW)
      const absDiff = Math.abs(diff);

      if (absDiff <= this.windows.BAD && absDiff < bestAbs) {
        bestAbs = absDiff;
        target = note;
      }
      // 因為已按時間排序，超過視窗即可提前跳出
      if (note.timeMs - songTimeMs > this.windows.BAD + 40) {
        break;
      }
    }

    if (!target) {
      return { keysoundId: nearestKeysound };
    }

    const deltaMs = songTimeMs - target.timeMs;
    const grade = GameEngine.classifyDelta(Math.abs(deltaMs), this.windows) ?? 'BAD';

    if (target.endTimeMs && target.endTimeMs > target.timeMs) {
      if (grade === 'BAD') {
        target.state = 'missed';
        this.applyJudge(grade, lane, deltaMs, visualNowMs, false);
        // 長押起點失敗同時計一次尾端漏判
        this.applyJudge('POOR', lane, deltaMs, visualNowMs, true);
      } else {
        target.state = 'holding';
        target.holdStartMs = songTimeMs;
        this.applyJudge(grade, lane, deltaMs, visualNowMs, false);
      }
    } else {
      target.state = 'hit';
      this.applyJudge(grade, lane, deltaMs, visualNowMs, false);
    }

    this.lastJudgedNoteId = target.id;
    return {
      judged: this.lastJudge ?? undefined,
      keysoundId: target.keysoundId ?? nearestKeysound,
      noteId: target.id,
      isDropHit: target.isDropHit,
    };
  }

  public handleLaneUp(lane: number, songTimeMs: number, visualNowMs: number): JudgeEvent | null {
    if (lane < 0 || lane >= this.lanePressed.length) return null;
    this.lastJudgedNoteId = undefined;
    if (this.autoScratch && this.chart.keyMode === '5k+s' && lane === 0) {
      this.lanePressed[0] = false;
      return null;
    }
    this.lanePressed[lane] = false;

    for (let i = this.updateStartIndex; i < this.notes.length; i++) {
      const note = this.notes[i];
      if (note.lane !== lane || note.state !== 'holding' || !note.endTimeMs) continue;
      const deltaMs = songTimeMs - note.endTimeMs;
      const absDelta = Math.abs(deltaMs);

      if (absDelta <= this.windows.GOOD) {
        note.state = 'hit';
        const grade: JudgeGrade =
          absDelta <= this.windows.GREAT ? 'P-GREAT' : 'GREAT';
        this.applyJudge(grade, lane, deltaMs, visualNowMs, true);
        this.lastJudgedNoteId = note.id;
        return this.lastJudge;
      } else if (deltaMs < -this.windows.GOOD) {
        // 太早鬆開長押
        note.state = 'missed';
        this.applyJudge('BAD', lane, deltaMs, visualNowMs, true);
        this.lastJudgedNoteId = note.id;
        return this.lastJudge;
      }
    }
    return null;
  }

  /**
   * 施加具方向性的 DJ 搓盤角速度脈衝（+1 順時針推碟 / -1 逆時針拉碟）
   */
  public applyScratchImpulse(direction: 1 | -1, intensity = 1): void {
    const dir = direction < 0 ? -1 : 1;
    const clampedIntensity = Math.max(0.3, Math.min(2.0, Number.isFinite(intensity) ? intensity : 1));
    this.scratchVelocity = dir * 0.28 * clampedIntensity;
  }

  /**
   * 每幀呼叫：更新漏判音符、長押自然完成、轉盤減速動畫與血條歷程採樣
   */
  public update(songTimeMs: number, visualNowMs: number, dtSec: number): void {
    this.autoJudgeEvents.length = 0;

    // 轉盤慣性旋轉動畫（支援正負方向平滑衰減回基礎慢速旋轉 0.014）
    const baseScratchVel = 0.014;
    this.scratchAngle += this.scratchVelocity * (dtSec * 60);
    const decay = Math.pow(0.88, dtSec * 60);
    this.scratchVelocity = baseScratchVel + (this.scratchVelocity - baseScratchVel) * decay;
    if (Math.abs(this.scratchVelocity - baseScratchVel) < 0.0005) {
      this.scratchVelocity = baseScratchVel;
    }

    // 推進單調活躍游標，略過前方已完全結束（hit / missed）的音符
    while (
      this.updateStartIndex < this.notes.length &&
      (this.notes[this.updateStartIndex].state === 'hit' ||
        this.notes[this.updateStartIndex].state === 'missed')
    ) {
      this.updateStartIndex++;
    }

    for (let i = this.updateStartIndex; i < this.notes.length; i++) {
      const note = this.notes[i];
      if (note.state === 'pending') {
        // AUTO-SCRATCH：在 5K+S 模式下於音符精準落點自動完美搓盤
        if (this.autoScratch && note.lane === 0 && songTimeMs >= note.timeMs) {
          this.laneFlashTime[0] = visualNowMs;
          this.scratchVelocity = 0.26;
          if (note.endTimeMs && note.endTimeMs > note.timeMs) {
            note.state = 'holding';
            note.holdStartMs = songTimeMs;
            this.lanePressed[0] = true;
          } else {
            note.state = 'hit';
          }
          this.applyJudge('P-GREAT', 0, 0, visualNowMs, false);
          this.autoJudgeEvents.push({
            lane: 0,
            grade: 'P-GREAT',
            isAutoScratch: true,
            keysoundId: note.keysoundId,
            noteId: note.id,
            isDropHit: note.isDropHit,
          });
          continue;
        }
        if (songTimeMs - note.timeMs > this.windows.MISS) {
          note.state = 'missed';
          this.applyJudge('POOR', note.lane, this.windows.MISS, visualNowMs, false);
          this.autoJudgeEvents.push(
            this.trackDropEvents
              ? { lane: note.lane, grade: 'POOR', noteId: note.id, isDropHit: note.isDropHit }
              : { lane: note.lane, grade: 'POOR', noteId: note.id }
          );
          if (note.endTimeMs && note.endTimeMs > note.timeMs) {
            this.applyJudge('POOR', note.lane, this.windows.MISS, visualNowMs, true);
            this.autoJudgeEvents.push(
              this.trackDropEvents
                ? { lane: note.lane, grade: 'POOR', noteId: note.id, isDropHit: note.isDropHit, isLongEnd: true }
                : { lane: note.lane, grade: 'POOR', noteId: note.id, isLongEnd: true }
            );
          }
        }
      } else if (note.state === 'holding' && note.endTimeMs) {
        // 長押按住超過尾端時間自動完美收尾
        if (songTimeMs >= note.endTimeMs) {
          note.state = 'hit';
          if (this.autoScratch && note.lane === 0) {
            this.lanePressed[0] = false;
            this.laneFlashTime[0] = visualNowMs;
          }
          this.applyJudge('P-GREAT', note.lane, 0, visualNowMs, true);
          this.autoJudgeEvents.push({
            lane: note.lane,
            grade: 'P-GREAT',
            noteId: note.id,
            isLongEnd: true,
            isAutoScratch: this.autoScratch && note.lane === 0 ? true : undefined,
          });
        }
      }

      if (note.timeMs - songTimeMs > 600) {
        break;
      }
    }

    // 記錄血條曲線與幽靈分數曲線（共 50 個點，每 2% 進度取樣一次）
    if (this.chart.durationMs > 0 && songTimeMs >= 0) {
      const progress = Math.min(1, songTimeMs / this.chart.durationMs);
      const bucket = Math.floor(progress * 50);
      if (bucket > this.lastSampledBucket) {
        const pct = Math.min(100, Math.max(0, Math.round((this.score / 1_000_000) * 100)));
        const startBucket = Math.max(0, this.lastSampledBucket + 1);
        const endBucket = Math.min(49, bucket);
        for (let b = startBucket; b <= endBucket; b++) {
          this.scoreBuckets[b] = pct;
        }
        if (bucket >= 50) {
          this.scoreBuckets[49] = pct;
        }
        this.lastSampledBucket = bucket;
        this.gaugeHistory.push({ progress, value: Math.round(this.gauge * 10) / 10 });
      }
    }
  }

  private applyJudge(
    grade: JudgeGrade,
    lane: number,
    deltaMs: number,
    visualNowMs: number,
    isLongEnd: boolean
  ): void {
    this.counts[grade]++;

    if (grade !== 'POOR') {
      this.deltaSum += deltaMs;
      this.deltaSamples++;
      if (!isLongEnd) {
        this.hitDeltas.push(Math.round(deltaMs));
      }
      if (grade !== 'P-GREAT') {
        if (deltaMs < 0) this.fastCount++;
        else if (deltaMs > 0) this.slowCount++;
      }
    }

    // Combo、FEVER 倍率與 EX Score
    const feverRes = this.fever.onJudge(grade, visualNowMs);
    this.lastFeverEvent = feverRes;
    if (grade === 'P-GREAT' || grade === 'GREAT' || grade === 'GOOD') {
      this.baseCombo++;
      if (this.baseCombo > this.maxBaseCombo) {
        this.maxBaseCombo = this.baseCombo;
      }
      this.combo += feverRes.multiplier;
      if (grade === 'P-GREAT') this.exScore += 2;
      else if (grade === 'GREAT') this.exScore += 1;
    } else {
      this.combo = 0;
      this.baseCombo = 0;
    }

    if (this.combo > this.maxCombo) {
      this.maxCombo = this.combo;
    }

    // 1,000,000 分制精確計算（支援時間扭曲倍率；全程 1.0x 時完全保留原始精確公式）
    const gradeWeight =
      grade === 'P-GREAT' ? 1.0 : grade === 'GREAT' ? 0.8 : grade === 'GOOD' ? 0.5 : 0;
    const mult =
      Number.isFinite(this.scoreMultiplier) && this.scoreMultiplier > 0
        ? this.scoreMultiplier
        : 1.0;
    if (mult !== 1.0) {
      this.hasNonUnitMultiplier = true;
    }
    this.weightedScoreUnits += gradeWeight * mult;

    if (!this.hasNonUnitMultiplier) {
      const weightedHits =
        this.counts['P-GREAT'] * 1.0 +
        this.counts.GREAT * 0.8 +
        this.counts.GOOD * 0.5;
      this.score = Math.round((weightedHits / this.totalJudgeUnits) * 1_000_000);
    } else {
      this.score = Math.round((this.weightedScoreUnits / this.totalJudgeUnits) * 1_000_000);
    }

    // Groove Gauge 血條增減
    this.updateGauge(grade);

    this.lastJudge = {
      grade,
      lane,
      deltaMs,
      timestampMs: visualNowMs,
      isLongEnd,
    };
    if (grade === 'P-GREAT' || grade === 'GREAT' || grade === 'GOOD') {
      this.hitHistory[this.nextHit] = this.lastJudge;
      this.nextHit = (this.nextHit + 1) % HIT_HISTORY_SIZE;
    }
  }

  public get remainingMisses(): number {
    return Math.max(0, this.missLimit - this.missUsed);
  }

  public get isDanger(): boolean {
    if (this.failedOut) return true;
    if (this.gaugeMode === 'survival') {
      return this.remainingMisses <= Math.min(4, Math.ceil(this.missLimit * 0.25));
    }
    if (this.gaugeMode === 'ex-hard') {
      return this.gauge < 30;
    }
    return false;
  }

  private updateGauge(grade: JudgeGrade): void {
    // 動態縮放讓曲目音符多寡都能合理充血至 80% 以上
    const densityScale = Math.max(0.45, Math.min(1.6, 180 / this.totalJudgeUnits));

    if (this.gaugeMode === 'survival') {
      if (grade === 'BAD' || grade === 'POOR') {
        this.missUsed++;
      }
      this.gauge = Math.max(0, (this.remainingMisses / this.missLimit) * 100);
      if (this.remainingMisses <= 0 && !this.failedOut) {
        this.failedOut = true;
        this.failReason = 'MISS_LIMIT';
      }
    } else if (this.gaugeMode === 'ex-hard') {
      const deltaMap: Record<JudgeGrade, number> = {
        'P-GREAT': 0.35,
        GREAT: 0.15,
        GOOD: 0,
        BAD: -9.0,
        POOR: -14.0,
      };
      this.gauge = Math.max(0, Math.min(100, this.gauge + deltaMap[grade]));
      if (this.gauge <= 0 && !this.failedOut) {
        this.failedOut = true;
        this.failReason = 'GAUGE_ZERO';
      }
    } else if (this.gaugeMode === 'bm98-normal') {
      const deltaMap: Record<JudgeGrade, number> = {
        'P-GREAT': 1.55 * densityScale,
        GREAT: 1.1 * densityScale,
        GOOD: 0.4 * densityScale,
        BAD: -4.0,
        POOR: -6.0,
      };
      this.gauge = Math.max(2, Math.min(100, this.gauge + deltaMap[grade]));
    } else {
      const deltaMap: Record<JudgeGrade, number> = {
        'P-GREAT': 1.2 * densityScale,
        GREAT: 0.8 * densityScale,
        GOOD: 0.3 * densityScale,
        BAD: -1.5,
        POOR: -2.0,
      };
      this.gauge = Math.max(10, Math.min(100, this.gauge + deltaMap[grade]));
    }
  }

  public getAccuracy(): number {
    const judgedTotal =
      this.counts['P-GREAT'] +
      this.counts.GREAT +
      this.counts.GOOD +
      this.counts.BAD +
      this.counts.POOR;
    if (judgedTotal === 0) return 100;
    const weighted =
      this.counts['P-GREAT'] * 1.0 +
      this.counts.GREAT * 0.8 +
      this.counts.GOOD * 0.5;
    return Math.round((weighted / judgedTotal) * 10000) / 100;
  }

  public static computeRank(accuracy: number): ClearRank {
    if (accuracy >= 95) return 'AAA';
    if (accuracy >= 88.89) return 'AA';
    if (accuracy >= 77.78) return 'A';
    if (accuracy >= 66.67) return 'B';
    if (accuracy >= 55.56) return 'C';
    if (accuracy >= 44.44) return 'D';
    return 'F';
  }

  public buildResult(): PlayResult {
    const maxExScore = this.totalJudgeUnits * 2;
    const finalAcc =
      Math.round(
        (((this.counts['P-GREAT'] + this.counts.GREAT * 0.8 + this.counts.GOOD * 0.5) /
          this.totalJudgeUnits) *
          100) *
          100
      ) / 100;

    const rank = this.failedOut ? 'F' : GameEngine.computeRank(finalAcc);
    const cleared =
      this.gaugeMode === 'bm98-normal'
        ? this.gauge >= 80
        : this.gaugeMode === 'survival' || this.gaugeMode === 'ex-hard'
        ? !this.failedOut && this.gauge > 0
        : finalAcc >= 50;

    const fullCombo =
      !this.failedOut &&
      this.counts.BAD === 0 &&
      this.counts.POOR === 0 &&
      this.maxBaseCombo >= this.totalJudgeUnits;

    return {
      chartId: this.chart.id,
      title: this.chart.title,
      artist: this.chart.artist,
      keyMode: this.chart.keyMode,
      difficulty: this.chart.difficulty,
      level: this.chart.level,
      score: this.score,
      exScore: this.exScore,
      maxExScore,
      accuracy: finalAcc,
      maxCombo: this.maxCombo,
      maxBaseCombo: this.maxBaseCombo,
      feverEnabled: this.fever.enabled,
      maxFeverLevel: this.fever.maxLevel,
      feverTriggerCount: this.fever.triggerCount,
      totalNotes: this.totalJudgeUnits,
      counts: { ...this.counts },
      fastCount: this.fastCount,
      slowCount: this.slowCount,
      avgDeltaMs:
        this.deltaSamples > 0 ? Math.round((this.deltaSum / this.deltaSamples) * 10) / 10 : 0,
      deltaStdDevMs:
        this.hitDeltas.length > 0 ? computeRobustTimingStats(this.hitDeltas).stdDevMs : 0,
      hitDeltas: [...this.hitDeltas],
      finalGauge: Math.round(this.gauge * 10) / 10,
      gaugeMode: this.gaugeMode,
      failedOut: this.failedOut,
      failReason: this.failReason,
      missLimit: this.gaugeMode === 'survival' ? this.missLimit : undefined,
      failProgress: this.failProgress,
      cleared,
      fullCombo,
      rank,
      gaugeHistory: this.gaugeHistory,
      scoreBuckets: [...this.scoreBuckets],
      playedAt: Date.now(),
    };
  }
}
