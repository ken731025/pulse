import type { ChartNote, KeyMode, PulseChart } from '../types/chart';
import type { ActiveModSummary, LaneMod } from '../types/game';
import { computePxPerMs } from './CanvasRenderer';

export const SUDDEN_PLUS_MIN_RATIO = 0;
export const SUDDEN_PLUS_MAX_RATIO = 0.65;

/** S-Random 同時押分組容差（毫秒） */
const CHORD_SLICE_MS = 16;
/** S-Random 長押佔用結束後的額外保護間隔（毫秒） */
const LONG_NOTE_RELEASE_GUARD_MS = 85;
/** S-Random 避免極端同鍵連打的偏好冷卻（毫秒） */
const JACK_AVOID_COOLDOWN_MS = 140;

export interface ModifiedChartResult {
  chart: PulseChart;
  laneMod: LaneMod;
  permutation?: number[];
  seed?: number;
}

/**
 * 將 Sudden+ 簾幕遮蔽比例限制在安全範圍 [0, 0.65]（最多遮蓋軌道上方 65%）
 */
export function clampSuddenPlusRatio(ratio: number | undefined): number {
  if (typeof ratio !== 'number' || !Number.isFinite(ratio)) return 0;
  const clamped = Math.max(SUDDEN_PLUS_MIN_RATIO, Math.min(SUDDEN_PLUS_MAX_RATIO, ratio));
  return Math.round(clamped * 100) / 100;
}

/**
 * 計算套用 Hi-Speed 與 Sudden+ 簾幕後的實際可視視讀反應時間（毫秒，等同 IIDX 綠數字概念）
 */
export function computeEffectiveApproachMs(
  trackHeight: number,
  hiSpeed: number,
  normalizeHiSpeed: boolean | undefined = true,
  suddenPlusRatio = 0
): number {
  const safeHeight = Math.max(40, Number.isFinite(trackHeight) ? trackHeight : 540);
  const pxPerMs = computePxPerMs(safeHeight, hiSpeed, normalizeHiSpeed, 0.28);
  const fullApproachMs = safeHeight / Math.max(0.05, pxPerMs);
  const ratio = clampSuddenPlusRatio(suddenPlusRatio);
  return Math.max(80, Math.round(fullApproachMs * (1 - ratio)));
}

/** Mulberry32 確定性偽亂數產生器（便於測試與未來同種子分享） */
function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function getKeyLanes(keyMode: KeyMode): number[] {
  return keyMode === '5k+s' ? [1, 2, 3, 4, 5] : [0, 1, 2, 3];
}

function isSameArray(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function shuffleInPlace<T>(arr: T[], rand: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function buildNonIdentityPermutation(baseLanes: readonly number[], rand: () => number): number[] {
  const perm = [...baseLanes];
  if (perm.length <= 1) return perm;

  for (let attempt = 0; attempt < 6; attempt++) {
    shuffleInPlace(perm, rand);
    if (!isSameArray(perm, baseLanes)) {
      return perm;
    }
  }
  // 極低機率下若仍為恆等排列，強制交換前兩軌確保 RANDOM 必有變化
  const tmp = perm[0];
  perm[0] = perm[1];
  perm[1] = tmp;
  return perm;
}

function applyMirror(notes: readonly ChartNote[], keyMode: KeyMode): ChartNote[] {
  return notes.map((n) => {
    if (keyMode === '5k+s') {
      // 5K+S 轉盤 (0) 維持原位，僅鍵位 1..5 左右鏡像 (1<->5, 2<->4, 3<->3)
      if (n.lane === 0) return { ...n };
      if (n.lane >= 1 && n.lane <= 5) {
        return { ...n, lane: 6 - n.lane };
      }
      return { ...n };
    }
    if (n.lane >= 0 && n.lane <= 3) {
      return { ...n, lane: 3 - n.lane };
    }
    return { ...n };
  });
}

function applyRandom(
  notes: readonly ChartNote[],
  keyMode: KeyMode,
  rand: () => number
): { notes: ChartNote[]; permutation: number[] } {
  const baseLanes = getKeyLanes(keyMode);
  const permutation = buildNonIdentityPermutation(baseLanes, rand);
  const laneMap = new Map<number, number>();
  for (let i = 0; i < baseLanes.length; i++) {
    laneMap.set(baseLanes[i], permutation[i]);
  }

  const mapped = notes.map((n) => {
    const target = laneMap.get(n.lane);
    return target !== undefined ? { ...n, lane: target } : { ...n };
  });

  return { notes: mapped, permutation };
}

/**
 * 經典 BM98 / BMS S-RANDOM（Super Random）逐音符重排：
 * - 5K+S 模式下轉盤 (lane 0) 不受影響。
 * - 同一時間切片（±16ms 和弦）嚴格不撞軌。
 * - 長押按住期間嚴格保留該軌道（含放開後 85ms 緩衝），絕不重疊。
 * - 優先避開 140ms 內剛按過的軌道，減少不可讀極端連打同時保留高隨機性。
 */
function applySRandom(
  notes: readonly ChartNote[],
  keyMode: KeyMode,
  rand: () => number
): ChartNote[] {
  const keyLanes = getKeyLanes(keyMode);
  const sorted = notes
    .map((n) => ({ ...n }))
    .sort((a, b) => a.timeMs - b.timeMs || a.lane - b.lane);

  const result: ChartNote[] = [];
  const laneBusyUntil = new Map<number, number>();
  const laneLastUsedAt = new Map<number, number>();

  for (const lane of keyLanes) {
    laneBusyUntil.set(lane, -Infinity);
    laneLastUsedAt.set(lane, -Infinity);
  }

  let idx = 0;
  while (idx < sorted.length) {
    const sliceStartMs = sorted[idx].timeMs;
    const slice: ChartNote[] = [];
    while (idx < sorted.length && sorted[idx].timeMs - sliceStartMs <= CHORD_SLICE_MS) {
      slice.push(sorted[idx]);
      idx++;
    }

    const usedInSlice = new Set<number>();

    // 先放行非鍵位（例如 5K+S 的轉盤 lane 0）
    const keySlice: ChartNote[] = [];
    for (const note of slice) {
      if (keyMode === '5k+s' && note.lane === 0) {
        result.push(note);
      } else if (keyLanes.includes(note.lane)) {
        keySlice.push(note);
      } else {
        result.push(note);
      }
    }

    // 長押音符優先分配，確保能取得乾淨未佔用的軌道
    keySlice.sort((a, b) => {
      const aLong = a.endTimeMs && a.endTimeMs > a.timeMs ? 1 : 0;
      const bLong = b.endTimeMs && b.endTimeMs > b.timeMs ? 1 : 0;
      return bLong - aLong;
    });

    for (const note of keySlice) {
      const available = keyLanes.filter(
        (lane) =>
          !usedInSlice.has(lane) &&
          (laneBusyUntil.get(lane) ?? -Infinity) <= note.timeMs
      );

      let chosenLane: number;
      if (available.length > 0) {
        const fresh = available.filter(
          (lane) => note.timeMs - (laneLastUsedAt.get(lane) ?? -Infinity) >= JACK_AVOID_COOLDOWN_MS
        );
        const pool = fresh.length > 0 ? fresh : available;
        chosenLane = pool[Math.floor(rand() * pool.length)];
      } else {
        // 極端情況（例如同時超過軌道數）：挑最早解鎖且同切片未重複的軌道
        const fallback = keyLanes.filter((lane) => !usedInSlice.has(lane));
        const pool = fallback.length > 0 ? fallback : keyLanes;
        pool.sort(
          (a, b) =>
            (laneBusyUntil.get(a) ?? -Infinity) - (laneBusyUntil.get(b) ?? -Infinity)
        );
        chosenLane = pool[0];
      }

      usedInSlice.add(chosenLane);
      const isLong = typeof note.endTimeMs === 'number' && note.endTimeMs > note.timeMs;
      if (isLong && note.endTimeMs !== undefined) {
        laneBusyUntil.set(chosenLane, note.endTimeMs + LONG_NOTE_RELEASE_GUARD_MS);
        laneLastUsedAt.set(chosenLane, note.endTimeMs);
      } else {
        laneLastUsedAt.set(chosenLane, note.timeMs);
      }

      result.push({ ...note, lane: chosenLane });
    }
  }

  result.sort((a, b) => a.timeMs - b.timeMs || a.lane - b.lane);
  return result;
}

/**
 * 依據指定的 BM98 軌道改裝模式轉換譜面（純函數，不修改原始 chart 與 notes）
 */
export function applyLaneModifier(
  chart: PulseChart,
  laneMod: LaneMod,
  seed?: number
): ModifiedChartResult {
  if (laneMod === 'off') {
    return {
      chart,
      laneMod: 'off',
    };
  }

  if (laneMod === 'mirror') {
    return {
      chart: {
        ...chart,
        notes: applyMirror(chart.notes, chart.keyMode),
      },
      laneMod: 'mirror',
    };
  }

  const resolvedSeed =
    typeof seed === 'number' && Number.isFinite(seed)
      ? seed >>> 0
      : ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0);
  const rand = createSeededRng(resolvedSeed);

  if (laneMod === 'random') {
    const { notes, permutation } = applyRandom(chart.notes, chart.keyMode, rand);
    return {
      chart: {
        ...chart,
        notes,
      },
      laneMod: 'random',
      permutation,
      seed: resolvedSeed,
    };
  }

  return {
    chart: {
      ...chart,
      notes: applySRandom(chart.notes, chart.keyMode, rand),
    },
    laneMod: 's-random',
    seed: resolvedSeed,
  };
}

/**
 * 產出目前啟用的 Mod Rack 精簡徽章列表（供 HUD、結算畫面與街機收據共用）
 */
export function formatActiveModBadges(mods?: ActiveModSummary | null): string[] {
  if (!mods) return [];
  const badges: string[] = [];
  if (mods.laneMod === 'mirror') badges.push('MIRROR');
  else if (mods.laneMod === 'random') badges.push('RANDOM');
  else if (mods.laneMod === 's-random') badges.push('S-RANDOM');

  const sudPct = Math.round(clampSuddenPlusRatio(mods.suddenPlusRatio) * 100);
  if (sudPct > 0) {
    badges.push(`SUD+ ${sudPct}%`);
  }
  if (mods.autoScratch) {
    badges.push('AUTO-S');
  }
  return badges;
}
