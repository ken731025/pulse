import type { ChartNote, KeyMode } from '../types/chart';
import type { ScratchSide } from '../types/game';

/** 音符飛越立交橋並在軌道上方收束定位的進度門檻（82%） */
export const BRIDGE_LOCK_PROGRESS = 0.82;

/** 開頭保護時間（毫秒）：前 8 秒不觸發跨螢幕飛越，讓玩家先適應節奏 */
export const CROSS_MIN_START_MS = 8_000;

/** 兩顆跨螢幕飛越音符之間的最小時間間隔（毫秒），避免空中互相交錯眼花 */
export const CROSS_MIN_INTERVAL_MS = 1_200;

/** 挑選視窗區間：約每 16~24 顆音符挑選 1 顆高潮重拍 */
const WINDOW_MIN_STRIDE = 16;
const WINDOW_MAX_STRIDE = 24;

/** 尾焰殘影段數與步長 */
const TRAIL_SEGMENT_COUNT = 4;
const TRAIL_STEP_PROGRESS = 0.036;
const TRAIL_ALPHAS = [0.64, 0.44, 0.27, 0.13] as const;

export interface CrossNoteFlightPoint {
  x: number;
  y: number;
  scale: number;
  alpha: number;
  inBridge: boolean;
}

export interface BridgeTrailPoint {
  x: number;
  y: number;
  alpha: number;
}

export interface BridgeTrajectoryResult extends CrossNoteFlightPoint {
  trail: BridgeTrailPoint[];
}

function isLongNote(note: ChartNote): boolean {
  return typeof note.endTimeMs === 'number' && note.endTimeMs > note.timeMs;
}

function isValidLane(lane: number, keyMode: KeyMode): boolean {
  if (!Number.isInteger(lane)) return false;
  return keyMode === '5k+s' ? lane >= 0 && lane <= 5 : lane >= 0 && lane <= 3;
}

/**
 * 取得 split-center 佈局下的對側鏡像起跳軌道：
 * - 5k+s (left 轉盤):  左群 [0, 1, 2] <-> 右群 [3, 4, 5]（0<->5, 1<->4, 2<->3）
 * - 5k+s (right 轉盤): 左群 [1, 2, 3] <-> 右群 [4, 5, 0]（1<->0, 2<->5, 3<->4）
 * - 4k:                左群 [0, 1]    <-> 右群 [2, 3]    （0<->3, 1<->2）
 */
export function getOppositeLane(
  lane: number,
  keyMode: KeyMode,
  scratchSide: ScratchSide = 'left'
): number {
  if (keyMode === '5k+s' && scratchSide === 'right') {
    const rightPairs: Record<number, number> = {
      1: 0,
      2: 5,
      3: 4,
      4: 3,
      5: 2,
      0: 1,
    };
    return rightPairs[lane] ?? 5 - lane;
  }
  const maxLane = keyMode === '5k+s' ? 5 : 3;
  return maxLane - lane;
}

/**
 * 評估候選單鍵音符的高潮重拍權重（純確定性演算法，無隨機性）：
 * - 同時押和弦（重拍強調）加分
 * - 周圍 ±1500ms 局部密度較高（副歌／高潮段）加分
 * - 樂句開頭（前有短暫留白）加分
 */
function scoreClimaxCandidate(
  candidate: ChartNote,
  sortedAll: readonly ChartNote[],
  allIndex: number
): number {
  let score = 0;

  // 1. 同時押和弦重拍偵測（±25ms 內有其他音符）
  let simultaneousCount = 0;
  for (let i = allIndex - 1; i >= 0 && candidate.timeMs - sortedAll[i].timeMs <= 25; i--) {
    simultaneousCount++;
  }
  for (
    let i = allIndex + 1;
    i < sortedAll.length && sortedAll[i].timeMs - candidate.timeMs <= 25;
    i++
  ) {
    simultaneousCount++;
  }
  if (simultaneousCount > 0) {
    score += 3.5 + Math.min(2, simultaneousCount * 0.5);
  }

  // 2. 局部密度（±1500ms 內音符數，反應副歌／高潮能量）
  let localDensity = 0;
  for (let i = allIndex - 1; i >= 0 && candidate.timeMs - sortedAll[i].timeMs <= 1500; i--) {
    localDensity++;
  }
  for (
    let i = allIndex + 1;
    i < sortedAll.length && sortedAll[i].timeMs - candidate.timeMs <= 1500;
    i++
  ) {
    localDensity++;
  }
  score += Math.min(4, localDensity * 0.18);

  // 3. 樂句起手重音（前一顆非同時押音符距離 >= 280ms）
  let prevIndex = allIndex - 1;
  while (prevIndex >= 0 && candidate.timeMs - sortedAll[prevIndex].timeMs <= 25) {
    prevIndex--;
  }
  if (prevIndex >= 0 && candidate.timeMs - sortedAll[prevIndex].timeMs >= 280) {
    score += 1.5;
  }

  return score;
}

/**
 * 依據時間分佈，自動挑選出適度比例（約每 16~24 顆高潮重拍挑 1 顆，
 * 避開長押與開頭 8 秒）的單鍵音符，並配對其「對側軌道」作為起跳軌道 originLane。
 * 不修改原始譜面陣列。
 */
export function assignCrossBridgeOrigins(
  notes: readonly ChartNote[],
  keyMode: KeyMode,
  scratchSide: ScratchSide = 'left'
): Map<string, number> {
  const result = new Map<string, number>();
  if (notes.length === 0) return result;

  // 建立唯讀排序副本，絕不修改原陣列
  const sortedAll = [...notes].sort((a, b) => a.timeMs - b.timeMs || a.lane - b.lane);

  // 過濾出所有位於開頭 8 秒之後、非長押且軌道合法的候選單鍵，並記錄其在 sortedAll 的索引
  const eligible: { note: ChartNote; allIndex: number }[] = [];
  for (let i = 0; i < sortedAll.length; i++) {
    const note = sortedAll[i];
    if (note.timeMs < CROSS_MIN_START_MS) continue;
    if (isLongNote(note)) continue;
    if (!isValidLane(note.lane, keyMode)) continue;
    eligible.push({ note, allIndex: i });
  }

  if (eligible.length < WINDOW_MIN_STRIDE) {
    return result;
  }

  let baseIndex = 0;
  let lastPickedTimeMs = -Infinity;

  while (baseIndex + WINDOW_MIN_STRIDE - 1 < eligible.length) {
    const winStart = baseIndex + WINDOW_MIN_STRIDE - 1;
    const winEnd = Math.min(eligible.length - 1, baseIndex + WINDOW_MAX_STRIDE - 1);

    let bestEligibleIdx = -1;
    let bestScore = -Infinity;

    for (let idx = winStart; idx <= winEnd; idx++) {
      const item = eligible[idx];
      if (item.note.timeMs - lastPickedTimeMs < CROSS_MIN_INTERVAL_MS) continue;

      const score = scoreClimaxCandidate(item.note, sortedAll, item.allIndex);
      if (score > bestScore) {
        bestScore = score;
        bestEligibleIdx = idx;
      }
    }

    if (bestEligibleIdx === -1) {
      // 若整個視窗都在最小時間間隔內（超高密度連打），向後找第一顆滿足時間間隔的音符
      let fallbackIdx = winEnd + 1;
      while (
        fallbackIdx < eligible.length &&
        eligible[fallbackIdx].note.timeMs - lastPickedTimeMs < CROSS_MIN_INTERVAL_MS
      ) {
        fallbackIdx++;
      }
      if (fallbackIdx >= eligible.length) break;
      bestEligibleIdx = fallbackIdx;
    }

    const picked = eligible[bestEligibleIdx].note;
    result.set(picked.id, getOppositeLane(picked.lane, keyMode, scratchSide));
    lastPickedTimeMs = picked.timeMs;

    // 下一輪從本次挑選之後重新計算 16~24 顆距離
    baseIndex = bestEligibleIdx + 1;
  }

  return result;
}

/**
 * 計算二次貝茲曲線在指定 progress01 處的空間座標（供本體與尾焰共用）。
 */
function sampleBridgePosition(
  progress01: number,
  originX: number,
  targetX: number,
  trackTop: number,
  judgeY: number,
  centerArcX: number
): { x: number; y: number } {
  const spanY = judgeY - trackTop;

  if (progress01 >= BRIDGE_LOCK_PROGRESS) {
    return {
      x: targetX,
      y: trackTop + progress01 * spanY,
    };
  }

  if (progress01 <= 0) {
    return {
      x: originX,
      y: trackTop + progress01 * spanY,
    };
  }

  const u = progress01 / BRIDGE_LOCK_PROGRESS;
  const invU = 1 - u;

  // 二次貝茲控制點：X 落在中央 MV 拱心 centerArcX，Y 略高於線性中點呈現立交橋飛躍弧度
  const lockY = trackTop + BRIDGE_LOCK_PROGRESS * spanY;
  const controlY = trackTop + (lockY - trackTop) * 0.35;

  const x = invU * invU * originX + 2 * invU * u * centerArcX + u * u * targetX;
  const y = invU * invU * trackTop + 2 * invU * u * controlY + u * u * lockY;

  return { x, y };
}

/**
 * 計算「MV 破牆立交橋」跨螢幕飛越音符的即時座標與 4 段尾焰殘影：
 * - 當 progress01 ∈ [0, 0.82)：沿二次貝茲曲線橫越中央 centerArcX 飛向 targetX，回傳 4 段尾焰殘影。
 * - 當 progress01 >= 0.82：精準鎖回 x = targetX 並收斂殘影，確保接近判定線時直落清晰好判。
 */
export function computeBridgeTrajectory(
  progress01: number,
  originX: number,
  targetX: number,
  trackTop: number,
  judgeY: number,
  centerArcX: number
): BridgeTrajectoryResult {
  const inBridge = progress01 < BRIDGE_LOCK_PROGRESS;
  const pos = sampleBridgePosition(progress01, originX, targetX, trackTop, judgeY, centerArcX);

  if (!inBridge) {
    return {
      x: targetX,
      y: pos.y,
      scale: 1,
      alpha: 1,
      inBridge: false,
      trail: [],
    };
  }

  const clampedP = Math.max(0, progress01);
  const u = clampedP / BRIDGE_LOCK_PROGRESS;
  // 空中飛躍時的立體放大感（最高 1.26x，落回目標軌前自然收斂回 1.0x）
  const scale = 1 + 0.26 * Math.sin(u * Math.PI);
  // 頂端剛出現時柔和淡入，飛越途中保持高辨識度
  const alpha = u < 0.08 ? 0.55 + (u / 0.08) * 0.45 : 1;

  const trail: BridgeTrailPoint[] = [];
  for (let i = 1; i <= TRAIL_SEGMENT_COUNT; i++) {
    const trailP = Math.max(0, clampedP - i * TRAIL_STEP_PROGRESS);
    const tp = sampleBridgePosition(trailP, originX, targetX, trackTop, judgeY, centerArcX);
    trail.push({
      x: tp.x,
      y: tp.y,
      alpha: TRAIL_ALPHAS[i - 1],
    });
  }

  return {
    x: pos.x,
    y: pos.y,
    scale,
    alpha,
    inBridge: true,
    trail,
  };
}
