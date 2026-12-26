import type { JudgeGrade } from '../types/game';

export type ChronoState = 'normal' | 'bullet' | 'overclock';
export type ChronoWarpMode = 'bullet' | 'overclock';

export interface ChronoWarpOptions {
  /** 開局初始能量（0~100，預設 40） */
  initialEnergy?: number;
  /** 切換後防抖冷卻時間（毫秒，預設 650ms 保護 YouTube 倍速切換） */
  cooldownMs?: number;
}

export interface ChronoUpdateResult {
  changed: boolean;
  rate: number;
  state: ChronoState;
}

export interface ChronoSnapshot {
  energy: number;
  maxEnergy: number;
  state: ChronoState;
  playbackRate: number;
  scoreMultiplier: number;
  cooldownMs: number;
  remainingCooldownMs: number;
  canActivate: boolean;
}

export const CHRONO_MAX_ENERGY = 100;
export const CHRONO_INITIAL_ENERGY = 40;
export const CHRONO_MIN_ACTIVATE_ENERGY = 25;
export const CHRONO_DRAIN_PER_SEC = 16;
export const CHRONO_DEFAULT_COOLDOWN_MS = 650;

const PLAYBACK_RATES: Record<ChronoState, number> = {
  normal: 1.0,
  bullet: 0.75,
  overclock: 1.25,
};

const SCORE_MULTIPLIERS: Record<ChronoState, number> = {
  normal: 1.0,
  bullet: 0.7,
  overclock: 1.5,
};

const JUDGE_ENERGY_GAIN: Record<JudgeGrade, number> = {
  'P-GREAT': 7,
  GREAT: 3,
  GOOD: 0,
  BAD: 0,
  POOR: 0,
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * 時間扭曲雙刃劍控制器（0.75x 子彈時間拆彈 × 1.25x 超頻狂飆）：
 * - 透過精準打擊（P-GREAT +7 / GREAT +3）累積能量（上限 100，開局預設 40）。
 * - 能量 >= 25 且無冷卻即可啟動 bullet（0.75x、0.7x 得分）或 overclock（1.25x、1.5x 得分）。
 * - 啟動中每秒消耗 16 能量，歸零時自動平滑恢復為 1.0x normal 狀態。
 * - 內建 650ms 防抖冷卻以保護 YouTube IFrame 倍速切換穩定性。
 */
export class ChronoWarpController {
  private readonly initialEnergy: number;
  public readonly cooldownMs: number;

  private _energy: number;
  private _state: ChronoState = 'normal';
  private lastSwitchMs = -Infinity;
  private lastKnownNowMs: number | null = null;

  constructor(options?: ChronoWarpOptions) {
    this.initialEnergy = clamp(
      options?.initialEnergy ?? CHRONO_INITIAL_ENERGY,
      0,
      CHRONO_MAX_ENERGY
    );
    this.cooldownMs = Math.max(0, options?.cooldownMs ?? CHRONO_DEFAULT_COOLDOWN_MS);
    this._energy = this.initialEnergy;
  }

  public get energy(): number {
    return this._energy;
  }

  public get state(): ChronoState {
    return this._state;
  }

  public reset(): void {
    this._energy = this.initialEnergy;
    this._state = 'normal';
    this.lastSwitchMs = -Infinity;
    this.lastKnownNowMs = null;
  }

  /**
   * 判定回饋充能：P-GREAT +7、GREAT +3，其餘不充能（上限 100）。
   */
  public onJudge(grade: JudgeGrade): number {
    const gain = JUDGE_ENERGY_GAIN[grade] ?? 0;
    if (gain > 0) {
      this._energy = clamp(this._energy + gain, 0, CHRONO_MAX_ENERGY);
    }
    return this._energy;
  }

  public isOnCooldown(nowMs: number): boolean {
    if (this.lastSwitchMs === -Infinity) return false;
    return nowMs - this.lastSwitchMs < this.cooldownMs;
  }

  public getRemainingCooldownMs(nowMs: number): number {
    if (this.lastSwitchMs === -Infinity) return 0;
    return Math.max(0, this.cooldownMs - (nowMs - this.lastSwitchMs));
  }

  /**
   * 啟動時間扭曲模式（bullet / overclock）。
   * 條件：能量 >= 25、不處於 650ms 冷卻期，且目標模式與目前不同。
   */
  public activate(mode: ChronoWarpMode, nowMs: number): boolean {
    this.lastKnownNowMs = nowMs;
    if (this._state === mode) return false;
    if (this.isOnCooldown(nowMs)) return false;
    if (this._energy < CHRONO_MIN_ACTIVATE_ENERGY) return false;

    this._state = mode;
    this.lastSwitchMs = nowMs;
    return true;
  }

  /**
   * 手動解除時間扭曲，立即恢復 1.0x 並記錄防抖冷卻起點。
   */
  public deactivate(nowMs: number): boolean {
    this.lastKnownNowMs = nowMs;
    if (this._state === 'normal') return false;

    this._state = 'normal';
    this.lastSwitchMs = nowMs;
    return true;
  }

  /**
   * 每幀更新能量消耗：啟動中每秒消耗 16 能量，歸零自動恢復 normal (1.0x)。
   */
  public update(dtSec: number, nowMs: number): ChronoUpdateResult {
    this.lastKnownNowMs = nowMs;
    const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? dtSec : 0;

    if (this._state === 'normal') {
      return {
        changed: false,
        rate: PLAYBACK_RATES.normal,
        state: 'normal',
      };
    }

    if (safeDt > 0) {
      this._energy = Math.max(0, this._energy - CHRONO_DRAIN_PER_SEC * safeDt);
    }

    if (this._energy <= 0) {
      this._energy = 0;
      this._state = 'normal';
      this.lastSwitchMs = nowMs;
      return {
        changed: true,
        rate: PLAYBACK_RATES.normal,
        state: 'normal',
      };
    }

    return {
      changed: false,
      rate: PLAYBACK_RATES[this._state],
      state: this._state,
    };
  }

  public getPlaybackRate(): number {
    return PLAYBACK_RATES[this._state];
  }

  public getScoreMultiplier(): number {
    return SCORE_MULTIPLIERS[this._state];
  }

  public getSnapshot(nowMs?: number): ChronoSnapshot {
    const refNow = nowMs ?? this.lastKnownNowMs;
    const remainingCooldownMs = refNow !== null ? this.getRemainingCooldownMs(refNow) : 0;
    return {
      energy: this._energy,
      maxEnergy: CHRONO_MAX_ENERGY,
      state: this._state,
      playbackRate: this.getPlaybackRate(),
      scoreMultiplier: this.getScoreMultiplier(),
      cooldownMs: this.cooldownMs,
      remainingCooldownMs,
      canActivate:
        this._state === 'normal' &&
        this._energy >= CHRONO_MIN_ACTIVATE_ENERGY &&
        remainingCooldownMs === 0,
    };
  }
}
