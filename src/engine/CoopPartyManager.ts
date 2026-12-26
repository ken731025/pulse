import type { KeyMode } from '../types/chart';
import type { JudgeEvent, JudgeGrade, ScratchSide } from '../types/game';

export type PartyMode = 'solo' | 'coop-2p' | 'versus-split' | 'tabletop-180';

export type CoopCulprit = 'P1' | 'P2' | 'TIE';

export interface CoopBlameReport {
  p1Misses: number;
  p2Misses: number;
  p1Perfects: number;
  p2Perfects: number;
  p1Hits: number;
  p2Hits: number;
  culprit: CoopCulprit;
  headline: string;
}

export interface PlayerLaneMapping {
  player: 1 | 2;
  lane: number;
}

const VERSUS_KEY_MAP: Readonly<Record<string, PlayerLaneMapping>> = {
  // P1 左側 4K：A / S / D / F
  KeyA: { player: 1, lane: 0 },
  KeyS: { player: 1, lane: 1 },
  KeyD: { player: 1, lane: 2 },
  KeyF: { player: 1, lane: 3 },
  // P2 右側 4K 主鍵位：J / K / L / ;
  KeyJ: { player: 2, lane: 0 },
  KeyK: { player: 2, lane: 1 },
  KeyL: { player: 2, lane: 2 },
  Semicolon: { player: 2, lane: 3 },
  // P2 右側 4K 備援方向鍵：左 / 下 / 上 / 右
  ArrowLeft: { player: 2, lane: 0 },
  ArrowDown: { player: 2, lane: 1 },
  ArrowUp: { player: 2, lane: 2 },
  ArrowRight: { player: 2, lane: 3 },
};

/**
 * 2P 協力追蹤器：
 * - `5k+s` (left 轉盤)：P1 負責轉盤 (0) + K1 (1) + K2 (2)；P2 負責 K3 (3) + K4 (4) + K5 (5)
 * - `5k+s` (right 轉盤)：P1 負責 K1 (1) + K2 (2) + K3 (3)；P2 負責 K4 (4) + K5 (5) + 轉盤 (0)
 * - `4k` 模式：P1 負責左 2 軌 (lane 0, 1)；P2 負責右 2 軌 (lane 2, 3)
 */
export class CoopTracker {
  public readonly keyMode: KeyMode;
  public readonly scratchSide: ScratchSide;
  public p1Misses = 0;
  public p2Misses = 0;
  public p1Perfects = 0;
  public p2Perfects = 0;
  public p1Hits = 0;
  public p2Hits = 0;
  private scratchMisses = 0;

  constructor(keyMode: KeyMode = '5k+s', scratchSide: ScratchSide = 'left') {
    this.keyMode = keyMode;
    this.scratchSide = scratchSide;
  }

  public static getPlayerForLane(
    keyMode: KeyMode,
    lane: number,
    scratchSide: ScratchSide = 'left'
  ): 1 | 2 {
    if (keyMode === '5k+s') {
      if (scratchSide === 'right') {
        return lane >= 1 && lane <= 3 ? 1 : 2;
      }
      return lane <= 2 ? 1 : 2;
    }
    return lane <= 1 ? 1 : 2;
  }

  public getPlayerForLane(lane: number): 1 | 2 {
    return CoopTracker.getPlayerForLane(this.keyMode, lane, this.scratchSide);
  }

  public reset(): void {
    this.p1Misses = 0;
    this.p2Misses = 0;
    this.p1Perfects = 0;
    this.p2Perfects = 0;
    this.p1Hits = 0;
    this.p2Hits = 0;
    this.scratchMisses = 0;
  }

  /**
   * 紀錄單次判定事件並歸屬給 P1 或 P2。
   * - `P-GREAT`：計入 Perfect 與 Hit
   * - `GREAT` / `GOOD`：計入 Hit
   * - `BAD` / `POOR`：計入 Miss
   */
  public recordJudge(lane: number, grade: JudgeGrade): 1 | 2 {
    const player = this.getPlayerForLane(lane);
    const isMiss = grade === 'BAD' || grade === 'POOR';

    if (isMiss && this.keyMode === '5k+s' && lane === 0) {
      this.scratchMisses++;
    }

    if (player === 1) {
      if (isMiss) {
        this.p1Misses++;
      } else {
        this.p1Hits++;
        if (grade === 'P-GREAT') {
          this.p1Perfects++;
        }
      }
    } else {
      if (isMiss) {
        this.p2Misses++;
      } else {
        this.p2Hits++;
        if (grade === 'P-GREAT') {
          this.p2Perfects++;
        }
      }
    }

    return player;
  }

  public recordEvent(event: Pick<JudgeEvent, 'lane' | 'grade'>): 1 | 2 {
    return this.recordJudge(event.lane, event.grade);
  }

  public buildBlameReport(failedOut: boolean, failProgress?: number): CoopBlameReport {
    const culprit: CoopCulprit =
      this.p1Misses > this.p2Misses
        ? 'P1'
        : this.p2Misses > this.p1Misses
        ? 'P2'
        : 'TIE';

    const headline = this.buildHeadline(culprit, failedOut, failProgress);

    return {
      p1Misses: this.p1Misses,
      p2Misses: this.p2Misses,
      p1Perfects: this.p1Perfects,
      p2Perfects: this.p2Perfects,
      p1Hits: this.p1Hits,
      p2Hits: this.p2Hits,
      culprit,
      headline,
    };
  }

  private buildHeadline(
    culprit: CoopCulprit,
    failedOut: boolean,
    failProgress?: number
  ): string {
    const progressText =
      typeof failProgress === 'number' && Number.isFinite(failProgress)
        ? `在 ${Math.max(0, Math.min(100, Math.round(failProgress)))}% `
        : '';

    const scratchOwner: 1 | 2 = this.scratchSide === 'right' ? 2 : 1;
    const ownerMisses = scratchOwner === 1 ? this.p1Misses : this.p2Misses;
    const scratchHeavyFail =
      this.keyMode === '5k+s' &&
      this.scratchMisses >= 3 &&
      this.scratchMisses * 2 >= ownerMisses;

    if (failedOut) {
      if (culprit === 'P1') {
        if (scratchHeavyFail && scratchOwner === 1) {
          return `P1 漏接 ${this.scratchMisses} 次轉盤${progressText}導致團隊翻車！`;
        }
        return `頭號戰犯 P1！${progressText}狂漏 ${this.p1Misses} 顆音符直接送團隊下去！`;
      }
      if (culprit === 'P2') {
        if (scratchHeavyFail && scratchOwner === 2) {
          return `P2 漏接 ${this.scratchMisses} 次轉盤${progressText}導致團隊翻車！`;
        }
        return `頭號戰犯 P2！右半邊失守漏接 ${this.p2Misses} 次${progressText}導致團隊翻車！`;
      }
      return `雙人同歸於盡！P1 與 P2 各漏 ${this.p1Misses} 次${progressText}攜手翻車！`;
    }

    if (this.p1Misses === 0 && this.p2Misses === 0) {
      if (this.p1Hits + this.p2Hits === 0) {
        return '雙方尚未開火，準備好雙人協力了嗎？';
      }
      if (this.p1Perfects > this.p2Perfects) {
        return `神仙默契零失誤！P1 狂刷 ${this.p1Perfects} 個 PERFECT 帶飛全場！`;
      }
      if (this.p2Perfects > this.p1Perfects) {
        return `神仙默契零失誤！P2 狂刷 ${this.p2Perfects} 個 PERFECT 帶飛全場！`;
      }
      return '心有靈犀零失誤！P1 與 P2 完美協力通關！';
    }

    if (culprit === 'P1') {
      if (scratchHeavyFail && scratchOwner === 1) {
        return `驚險過關！但 P1 漏接 ${this.scratchMisses} 次轉盤差點把團隊送走！`;
      }
      return `P2 辛苦扛過關！P1 漏接 ${this.p1Misses} 次（P2 僅 ${this.p2Misses} 次），戰犯就是你！`;
    }

    if (culprit === 'P2') {
      if (scratchHeavyFail && scratchOwner === 2) {
        return `驚險過關！但 P2 漏接 ${this.scratchMisses} 次轉盤差點把團隊送走！`;
      }
      return `P1 辛苦扛過關！P2 漏接 ${this.p2Misses} 次（P1 僅 ${this.p1Misses} 次），宵夜 P2 請客！`;
    }

    return `平手不甩鍋！P1 與 P2 各漏接 ${this.p1Misses} 次，默契與失誤都剛好對半！`;
  }
}

/**
 * 筆電雙人 4K 分割 PK 鍵位對應：
 * - P1：`KeyA`, `KeyS`, `KeyD`, `KeyF` -> lane 0..3
 * - P2：`KeyJ`, `KeyK`, `KeyL`, `Semicolon` 或 `ArrowLeft`, `ArrowDown`, `ArrowUp`, `ArrowRight` -> lane 0..3
 */
export function getVersusKeyToPlayerLane(code: string): PlayerLaneMapping | null {
  const mapped = VERSUS_KEY_MAP[code];
  return mapped ? { player: mapped.player, lane: mapped.lane } : null;
}

/**
 * iPad 180° 平板對坐決鬥觸控座標對映：
 * - 上半場 (`y < height / 2`) 為 P2，因 180° 上下對坐故 X 座標左右鏡像翻轉
 * - 下半場 (`y >= height / 2`) 為 P1，X 座標正常由左至右對映
 */
export function mapTabletopTouch(
  x: number,
  y: number,
  width: number,
  height: number,
  laneCount: number
): PlayerLaneMapping | null {
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    !Number.isFinite(laneCount)
  ) {
    return null;
  }

  const lanes = Math.floor(laneCount);
  if (width <= 0 || height <= 0 || lanes <= 0) {
    return null;
  }

  if (x < 0 || x > width || y < 0 || y > height) {
    return null;
  }

  const rawLane = Math.min(lanes - 1, Math.max(0, Math.floor((x / width) * lanes)));
  if (y < height / 2) {
    return {
      player: 2,
      lane: lanes - 1 - rawLane,
    };
  }

  return {
    player: 1,
    lane: rawLane,
  };
}
