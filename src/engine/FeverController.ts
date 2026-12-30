import type { JudgeGrade } from '../types/game';

export type FeverLevel = 1 | 2 | 3 | 4 | 5;

export interface FeverTierStyle {
  level: FeverLevel;
  label: string;
  primary: string;
  glowRgb: string;
  text: string;
}

export const FEVER_TIER_STYLES: Record<FeverLevel, FeverTierStyle> = {
  1: { level: 1, label: 'x1', primary: '#94a3b8', glowRgb: '148, 163, 184', text: '#f8fafc' },
  2: { level: 2, label: 'FEVER x2', primary: '#22d3ee', glowRgb: '34, 211, 238', text: '#67e8f9' },
  3: { level: 3, label: 'FEVER x3', primary: '#34d399', glowRgb: '52, 211, 153', text: '#6ee7b7' },
  4: { level: 4, label: 'FEVER x4', primary: '#e879f9', glowRgb: '232, 121, 249', text: '#f5d0fe' },
  5: { level: 5, label: 'MAX FEVER x5', primary: '#facc15', glowRgb: '250, 204, 21', text: '#fef08a' },
};

export interface FeverJudgeResult {
  leveledUp: boolean;
  broken: boolean;
  multiplier: FeverLevel;
  level: FeverLevel;
}

export interface FeverSnapshot {
  enabled: boolean;
  level: FeverLevel;
  gauge01: number;
  maxLevel: FeverLevel;
  triggerCount: number;
  lastLevelUpMs: number;
  lastBreakMs: number;
}

/**
 * DJMAX RESPECT V-inspired Auto-Fever state machine.
 * Purely multiplies combo counts (x1..x5) and drives hype visuals/SFX without altering accuracy or 1M score ceiling.
 */
export class FeverController {
  public readonly enabled: boolean;
  private readonly chargePerPerfect: number;

  public level: FeverLevel = 1;
  /** 0..100 fill toward the next Fever tier. Locked at 100 when level === 5 (MAX). */
  public gauge = 0;
  public maxLevel: FeverLevel = 1;
  public triggerCount = 0;
  public lastLevelUpMs = -9999;
  public lastBreakMs = -9999;

  constructor(enabled: boolean, totalJudgeUnits = 200) {
    this.enabled = Boolean(enabled);
    const safeUnits = Math.max(20, Number.isFinite(totalJudgeUnits) ? totalJudgeUnits : 200);
    // Scale gently so short charts can reach x2..x4 while dense charts pace evenly toward x5.
    const hitsPerTier = Math.max(18, Math.min(36, Math.round(safeUnits * 0.14)));
    this.chargePerPerfect = 100 / hitsPerTier;
  }

  public getMultiplier(): FeverLevel {
    return this.enabled ? this.level : 1;
  }

  public onJudge(grade: JudgeGrade, visualNowMs: number): FeverJudgeResult {
    if (!this.enabled) {
      return { leveledUp: false, broken: false, multiplier: 1, level: 1 };
    }

    if (grade === 'BAD' || grade === 'POOR') {
      const wasActive = this.level > 1;
      this.level = 1;
      this.gauge = 0;
      if (wasActive) {
        this.lastBreakMs = visualNowMs;
      }
      return { leveledUp: false, broken: wasActive, multiplier: 1, level: 1 };
    }

    if (this.level >= 5) {
      this.gauge = 100;
      return { leveledUp: false, broken: false, multiplier: 5, level: 5 };
    }

    const weight = grade === 'P-GREAT' ? 1.0 : grade === 'GREAT' ? 0.65 : 0.2;
    this.gauge += this.chargePerPerfect * weight;

    let leveledUp = false;
    if (this.gauge >= 100) {
      const nextLevel = Math.min(5, this.level + 1) as FeverLevel;
      this.level = nextLevel;
      this.maxLevel = Math.max(this.maxLevel, nextLevel) as FeverLevel;
      this.triggerCount++;
      this.lastLevelUpMs = visualNowMs;
      this.gauge = nextLevel >= 5 ? 100 : 0;
      leveledUp = true;
    }

    return {
      leveledUp,
      broken: false,
      multiplier: this.level,
      level: this.level,
    };
  }

  public reset(): void {
    this.level = 1;
    this.gauge = 0;
    this.maxLevel = 1;
    this.triggerCount = 0;
    this.lastLevelUpMs = -9999;
    this.lastBreakMs = -9999;
  }

  public getSnapshot(): FeverSnapshot {
    return {
      enabled: this.enabled,
      level: this.level,
      gauge01: Math.max(0, Math.min(1, this.gauge / 100)),
      maxLevel: this.maxLevel,
      triggerCount: this.triggerCount,
      lastLevelUpMs: this.lastLevelUpMs,
      lastBreakMs: this.lastBreakMs,
    };
  }
}
