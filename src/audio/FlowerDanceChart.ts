import type { ChartNote, DifficultyName, KeyMode, PulseChart } from '../types/chart';
import {
  buildFlowerDanceMasterNotes,
  FLOWER_DANCE_MASTER_BPM,
  FLOWER_DANCE_MASTER_DURATION_MS,
  FLOWER_DANCE_MASTER_START_MS,
  FLOWER_DANCE_MASTER_VIDEO_ID,
  getFlowerDanceMasterChart,
} from './FlowerDanceMasterChart';

const FLOWER_DANCE_VIDEO_ID = FLOWER_DANCE_MASTER_VIDEO_ID;
const FLOWER_DANCE_BPM = FLOWER_DANCE_MASTER_BPM; // 實測主段落 99.38 BPM（與 MASTER 一致）
const FLOWER_DANCE_DURATION_MS = FLOWER_DANCE_MASTER_DURATION_MS; // 4:23.80 官方專輯完整版
const MAX_PLAYABLE_MS = FLOWER_DANCE_DURATION_MS - 4_100; // 259,700ms，留 4.1 秒以上安全淡出緩衝
const MIN_SAME_LANE_GAP_MS = 65;

/**
 * 0:00 ~ 0:26.46 為電影太空對話取樣 ("They serve the purpose... maybe we can make a deal.")
 * 透過實測波形鎖定：第一顆招牌鋼琴音於影片 26,465ms 精準落下，尾奏 253s~259s 完整貼合真實漸慢（Ritardando）
 */
export const FLOWER_DANCE_PIANO_START_MS = FLOWER_DANCE_MASTER_START_MS;

type FlowerDanceTier = 'normal' | 'hard' | 'another';

interface OnsetGroup {
  idx: number;
  timeMs: number;
  notes: ChartNote[];
  lanes: number[];
  minLane: number;
  maxLane: number;
  melodyLane: number;
  count: number;
  isHand: boolean;
  isJump: boolean;
  hasHold: boolean;
  maxHoldMs: number;
  isIntro: boolean;
  isRitard: boolean;
  isChorus: boolean;
  nearestBeat: number;
  beatInBar: number;
  isOnBeat: boolean;
  isDownbeat: boolean;
  isBackbeat: boolean;
  isOnEighth: boolean;
  isOnSixteenth: boolean;
  prevGap: number;
  nextGap: number;
}

interface LayeredTimeline {
  groups: OnsetGroup[];
  normalIndices: number[];
  hardIndices: number[];
  anotherIndices: number[];
}

/**
 * 從 FlowerDanceMasterChart.ts 的實測鋼琴＋爵士鼓真實時間軸萃取時間群組，
 * 並以音樂結構（主旋律重拍、8分切分、16分流水、爵士重拍雙押、句尾延音、253s~259s 尾奏漸慢）
 * 分層構築 NORMAL ⊂ HARD ⊂ ANOTHER ⊂ MASTER 四階時間軸。
 */
function buildLayeredTimeline(): LayeredTimeline {
  const masterNotes = buildFlowerDanceMasterNotes();
  const rawGroups: { timeMs: number; notes: ChartNote[] }[] = [];

  for (const n of masterNotes) {
    const last = rawGroups[rawGroups.length - 1];
    if (!last || last.timeMs !== n.timeMs) {
      rawGroups.push({ timeMs: n.timeMs, notes: [n] });
    } else {
      last.notes.push(n);
    }
  }

  const t0 = rawGroups[0]?.timeMs ?? FLOWER_DANCE_PIANO_START_MS;
  const approxBeatMs = 600; // 主段落約 100 BPM 實測拍網（242.5s 起進入真實 Ritardando 漸慢）

  const groups: OnsetGroup[] = rawGroups.map((g, idx) => {
    const lanes = g.notes.map((n) => n.lane).sort((a, b) => a - b);
    const holdNotes = g.notes.filter((n) => n.endTimeMs !== undefined);
    const maxHoldMs = holdNotes.reduce(
      (max, n) => Math.max(max, (n.endTimeMs ?? n.timeMs) - n.timeMs),
      0
    );

    const isRitard = g.timeMs >= 242_500;
    const beatFloat = (g.timeMs - t0) / approxBeatMs;
    const nearestBeat = Math.round(beatFloat);
    const beatErr = Math.abs(beatFloat - nearestBeat) * approxBeatMs;
    const eighthErr = Math.abs(beatFloat * 2 - Math.round(beatFloat * 2)) * (approxBeatMs / 2);

    const isOnBeat = !isRitard && beatErr <= 48;
    const beatInBar = ((nearestBeat % 4) + 4) % 4;
    const isDownbeat = isOnBeat && beatInBar === 0;
    const isBackbeat = isOnBeat && (beatInBar === 1 || beatInBar === 3);
    const isOnEighth = !isRitard && !isOnBeat && eighthErr <= 48;
    const isOnSixteenth = !isRitard && !isOnBeat && !isOnEighth;

    const prevGap = idx > 0 ? g.timeMs - rawGroups[idx - 1].timeMs : 9_999;
    const nextGap = idx < rawGroups.length - 1 ? rawGroups[idx + 1].timeMs - g.timeMs : 9_999;

    const nonHoldLanes = g.notes.filter((n) => n.endTimeMs === undefined).map((n) => n.lane);
    const upperLane = nonHoldLanes.length > 0 ? Math.max(...nonHoldLanes) : lanes[lanes.length - 1];
    const lowerLane = lanes[0];
    // 主拍低音和弦適度保留左手低音根音，其餘跟隨右手鋼琴旋律最高音
    const melodyLane =
      lanes.length >= 2 && lowerLane === 0 && (isDownbeat || beatInBar === 2)
        ? nearestBeat % 8 === 0
          ? 0
          : upperLane
        : upperLane;

    const isChorus =
      (g.timeMs >= 55_000 && g.timeMs <= 102_000) ||
      (g.timeMs >= 130_000 && g.timeMs <= 162_000);

    return {
      idx,
      timeMs: g.timeMs,
      notes: g.notes,
      lanes,
      minLane: lowerLane,
      maxLane: lanes[lanes.length - 1],
      melodyLane,
      count: g.notes.length,
      isHand: g.notes.length >= 3,
      isJump: g.notes.length >= 2,
      hasHold: holdNotes.length > 0,
      maxHoldMs,
      isIntro: g.timeMs < 45_500, // 0:26.46 ~ 0:45.50 純鋼琴獨奏引子
      isRitard,
      isChorus,
      nearestBeat,
      beatInBar,
      isOnBeat,
      isDownbeat,
      isBackbeat,
      isOnEighth,
      isOnSixteenth,
      prevGap,
      nextGap,
    };
  });

  // === 第 1 層（NORMAL ★5）：精選最鮮明鋼琴主旋律重拍與溫柔漸慢收尾 ===
  const normalSet = new Set<number>();
  let lastNormalMs = -9_999;
  let normalRitStep = 0;

  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    const gap = g.timeMs - lastNormalMs;
    let take = false;

    if (i === 0 || i === groups.length - 1) {
      take = true;
    } else if (g.isRitard) {
      if ((g.isJump || g.hasHold || normalRitStep % 2 === 0 || gap >= 680) && gap >= 340) {
        take = true;
      }
      normalRitStep++;
    } else if (g.isHand || g.hasHold) {
      if (gap >= 260) take = true;
    } else if (g.isOnBeat) {
      if (gap >= 270) take = true;
    } else if (g.isJump && g.isOnEighth) {
      if (gap >= 380) take = true;
    } else if (gap >= 520) {
      take = true;
    }

    if (take) {
      normalSet.add(i);
      lastNormalMs = g.timeMs;
    }
  }

  // === 第 2 層（HARD ★7）：保留清晰鋼琴 8 分切分與樂句起音（嚴格包含 NORMAL） ===
  const hardSet = new Set<number>(normalSet);
  let lastHardMs = -9_999;
  let hardRitStep = 0;
  let hardEighthToggle = 0;

  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    if (hardSet.has(i)) {
      lastHardMs = g.timeMs;
      if (g.isRitard) hardRitStep++;
      continue;
    }

    const gap = g.timeMs - lastHardMs;
    let take = false;

    if (g.isRitard) {
      if (hardRitStep % 2 === 0 && gap >= 300) take = true;
      hardRitStep++;
    } else if (g.isJump || g.hasHold) {
      if (gap >= 240) take = true;
    } else if (g.isOnEighth) {
      const minGap = g.isChorus || g.isIntro ? 265 : 320;
      if (gap >= minGap && (g.isChorus || g.isIntro || hardEighthToggle % 3 !== 2)) {
        take = true;
      }
      hardEighthToggle++;
    } else if (g.isOnSixteenth) {
      // 保留重拍前的俐落 16 分切分前導音（Anacrusis）
      const nextG = groups[i + 1];
      const isPickup =
        nextG !== undefined &&
        (nextG.isDownbeat || nextG.isJump) &&
        g.nextGap <= 175 &&
        g.nextGap >= 130;
      if (isPickup && gap >= 360) take = true;
    }

    if (take) {
      hardSet.add(i);
      lastHardMs = g.timeMs;
    }
  }

  // === 第 3 層（ANOTHER ★9）：保留絕大多數真實鋼琴起音與完整尾奏漸慢（嚴格包含 HARD） ===
  const anotherSet = new Set<number>(hardSet);
  let lastAnotherMs = -9_999;
  let dense16thCounter = 0;

  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    if (anotherSet.has(i)) {
      lastAnotherMs = g.timeMs;
      continue;
    }

    const gap = g.timeMs - lastAnotherMs;
    if (g.isRitard) {
      anotherSet.add(i);
      lastAnotherMs = g.timeMs;
    } else if (gap >= 140) {
      const isDense16th = g.prevGap < 180 && g.nextGap < 180 && g.isOnSixteenth;
      if (!isDense16th) {
        anotherSet.add(i);
        lastAnotherMs = g.timeMs;
      } else {
        dense16thCounter++;
        if (dense16thCounter % 3 !== 0) {
          anotherSet.add(i);
          lastAnotherMs = g.timeMs;
        }
      }
    }
  }

  return {
    groups,
    normalIndices: [...normalSet].sort((a, b) => a - b),
    hardIndices: [...hardSet].sort((a, b) => a - b),
    anotherIndices: [...anotherSet].sort((a, b) => a - b),
  };
}

let cachedTimeline: LayeredTimeline | null = null;
function getLayeredTimeline(): LayeredTimeline {
  if (!cachedTimeline) {
    cachedTimeline = buildLayeredTimeline();
  }
  return cachedTimeline;
}

/**
 * 嚴格後處理防呆：
 * 1. 所有音符與長押尾端強制裁切於 MAX_PLAYABLE_MS (durationMs - 4,100ms) 以內
 * 2. 同軌任何音符（含長押尾端至下一音符頭）嚴格滿足 >= 65ms 無重疊
 */
function sanitizeNotes(rawNotes: ChartNote[], laneCount: number): ChartNote[] {
  rawNotes.sort((a, b) => a.timeMs - b.timeMs || a.lane - b.lane);
  const byLane: ChartNote[][] = Array.from({ length: laneCount }, () => []);
  for (const n of rawNotes) {
    if (n.lane < 0 || n.lane >= laneCount) continue;
    byLane[n.lane].push(n);
  }

  const cleaned: ChartNote[] = [];
  for (let lane = 0; lane < laneCount; lane++) {
    const arr = byLane[lane];
    let busyUntil = -1_000;

    for (let i = 0; i < arr.length; i++) {
      const n = arr[i];
      if (n.timeMs > MAX_PLAYABLE_MS) continue;
      if (n.timeMs < busyUntil + MIN_SAME_LANE_GAP_MS) continue;

      let endTimeMs = n.endTimeMs;
      if (endTimeMs !== undefined) {
        endTimeMs = Math.min(MAX_PLAYABLE_MS, endTimeMs);
        const nextNote = arr[i + 1];
        if (nextNote) {
          endTimeMs = Math.min(endTimeMs, nextNote.timeMs - (MIN_SAME_LANE_GAP_MS + 10));
        }
        if (endTimeMs - n.timeMs < 160) {
          endTimeMs = undefined;
        }
      }

      cleaned.push({
        id: n.id,
        lane: n.lane,
        timeMs: n.timeMs,
        ...(endTimeMs !== undefined ? { endTimeMs } : {}),
      });
      busyUntil = endTimeMs ?? n.timeMs;
    }
  }

  cleaned.sort((a, b) => a.timeMs - b.timeMs || a.lane - b.lane);
  return cleaned;
}

/**
 * 將 4K 音高輪廓 (0..3) 優雅展開至 5K 鋼琴鍵 (1..5)，
 * 嚴格維持「低音偏左、高音偏右」手型並自然運用中央白鍵 (lane 3) 避免連續縱連。
 */
function mapPitchTo5kPiano(
  rawLane: number,
  prevRawLane: number,
  nextRawLane: number,
  prevPianoLane: number,
  dtMs: number,
  stepIndex: number
): number {
  let candidate: number;
  if (rawLane <= 0) {
    candidate = 1;
  } else if (rawLane >= 3) {
    candidate = 5;
  } else if (rawLane === 1) {
    if (prevRawLane === 0 && nextRawLane >= 2) {
      candidate = 3;
    } else if (prevPianoLane === 2 && dtMs < 460) {
      candidate = 3;
    } else {
      candidate = stepIndex % 6 === 0 ? 3 : 2;
    }
  } else {
    // rawLane === 2
    if (prevRawLane === 3 && nextRawLane <= 1) {
      candidate = 3;
    } else if (prevPianoLane === 4 && dtMs < 460) {
      candidate = 3;
    } else {
      candidate = stepIndex % 6 === 3 ? 3 : 4;
    }
  }

  if (candidate === prevPianoLane && dtMs < 280) {
    if (rawLane <= 0) candidate = 2;
    else if (rawLane >= 3) candidate = 4;
    else if (rawLane === 1) candidate = candidate === 2 ? 3 : 2;
    else candidate = candidate === 4 ? 3 : 4;
  }

  return Math.max(1, Math.min(5, candidate));
}

/**
 * 判斷該實測起音點是否適合配置 5K+S 爵士轉盤 (lane 0)：
 * - 0:26.46 ~ 0:45.50 純鋼琴獨奏引子完全留白不搓盤
 * - 0:45.66 (Beat 32) 爵士鼓組進場第一拍準確落盤
 * - 副歌三鍵高潮點、強爵士大鼓重拍、反拍軍鼓與樂句轉折點精準搓盤
 * - 252.7s 尾奏漸慢前最後一次樂句轉折輕點後，留純鋼琴收尾
 */
function shouldPlaceJazzScratch(g: OnsetGroup, lastScratchMs: number): boolean {
  const scratchGap = g.timeMs - lastScratchMs;

  if (!g.isIntro && !g.isRitard) {
    if (g.isHand && scratchGap >= 450) return true;
    if (g.nearestBeat === 32 && g.isDownbeat) return true;
    if (g.isDownbeat && g.isJump && scratchGap >= 1_100) return true;
    if (g.isChorus && g.isJump && g.isBackbeat && scratchGap >= 1_150) return true;
    if (g.isJump && (g.isBackbeat || g.hasHold) && scratchGap >= 1_800) return true;
    if (g.isJump && g.isOnEighth && scratchGap >= 2_300) return true;
    return false;
  }

  if (g.isRitard && g.timeMs >= 252_000 && g.timeMs <= 253_500 && g.isJump && scratchGap >= 1_500) {
    return true;
  }

  return false;
}

/**
 * 依據 DJ OKAWARI - Flower Dance (3ZIFNKYQj7g) 實測波形鋼琴＋爵士鼓真實時間軸分層構築：
 * - NORMAL  ★5 (4K)  ：精選最鮮明主旋律鋼琴重拍，簡潔順手、每一下都對在鋼琴主音上
 * - HARD    ★7 (5K+S)：1..5 呈現真實鋼琴高低音旋律與切分，lane 0 精準對準爵士重拍與樂句轉折
 * - ANOTHER ★9 (4K)  ：保留絕大多數真實鋼琴起音、流暢音高階梯、適量爵士雙押與句尾長押
 * - 尾聲 253s~259s 完整跟隨實測漸慢（Ritardando）收束於 258,995ms 溫柔終止和弦
 */
export function buildFlowerDanceNotes(
  keyMode: KeyMode,
  tier: FlowerDanceTier
): ChartNote[] {
  const { groups, normalIndices, hardIndices, anotherIndices } = getLayeredTimeline();
  const idxs =
    tier === 'normal' ? normalIndices : tier === 'hard' ? hardIndices : anotherIndices;

  const notes: ChartNote[] = [];
  let seq = 0;

  if (keyMode === '5k+s') {
    let prevPianoLane = -1;
    let prevPianoTime = -9_999;
    let prevRawLane = -1;
    let lastScratchMs = -9_999;

    for (let k = 0; k < idxs.length; k++) {
      const g = groups[idxs[k]];
      const nextG = k + 1 < idxs.length ? groups[idxs[k + 1]] : undefined;
      const nextRaw = nextG ? nextG.melodyLane : g.melodyLane;
      const isLast = k === idxs.length - 1;

      if (isLast) {
        const endTimeMs = Math.min(MAX_PLAYABLE_MS, g.timeMs + Math.max(600, g.maxHoldMs));
        notes.push({
          id: `fd-${keyMode}-${tier}-${seq++}`,
          lane: 2,
          timeMs: g.timeMs,
          endTimeMs,
        });
        notes.push({
          id: `fd-${keyMode}-${tier}-${seq++}`,
          lane: 5,
          timeMs: g.timeMs,
          endTimeMs,
        });
        continue;
      }

      const doScratch =
        tier === 'normal'
          ? g.isHand || (g.isDownbeat && g.isJump && !g.isIntro && g.timeMs - lastScratchMs >= 2_400)
          : shouldPlaceJazzScratch(g, lastScratchMs);

      const rawForPiano =
        g.isJump && !doScratch && g.minLane <= 1 && prevRawLane >= 2 && k % 3 === 0
          ? g.minLane
          : g.melodyLane;
      const pianoLane = mapPitchTo5kPiano(
        rawForPiano,
        prevRawLane,
        nextRaw,
        prevPianoLane,
        g.timeMs - prevPianoTime,
        k
      );

      const nextGap = nextG ? nextG.timeMs - g.timeMs : 9_999;
      const endTimeMs =
        g.hasHold && g.maxHoldMs >= 400 && nextGap >= 500
          ? g.timeMs + g.maxHoldMs
          : undefined;

      notes.push({
        id: `fd-${keyMode}-${tier}-${seq++}`,
        lane: pianoLane,
        timeMs: g.timeMs,
        ...(endTimeMs !== undefined ? { endTimeMs } : {}),
      });

      if (doScratch) {
        notes.push({
          id: `fd-scr-${tier}-${seq++}`,
          lane: 0,
          timeMs: g.timeMs,
        });
        lastScratchMs = g.timeMs;
      } else if (tier !== 'normal' && g.isJump && !g.isRitard && g.isIntro && g.isDownbeat) {
        // 獨奏引子強拍以雙鍵鋼琴和弦鋪陳厚度
        const secondLane = pianoLane >= 4 ? 1 : 5;
        notes.push({
          id: `fd-${keyMode}-${tier}-${seq++}`,
          lane: secondLane,
          timeMs: g.timeMs,
          ...(endTimeMs !== undefined ? { endTimeMs } : {}),
        });
      } else if (
        tier !== 'normal' &&
        g.isJump &&
        endTimeMs !== undefined &&
        g.notes.every((n) => n.endTimeMs !== undefined) &&
        k % 2 === 0
      ) {
        // 句尾共振雙鍵延音（無轉盤干擾時）
        const secondLane = pianoLane >= 4 ? 2 : 5;
        if (Math.abs(secondLane - pianoLane) >= 2) {
          notes.push({
            id: `fd-${keyMode}-${tier}-${seq++}`,
            lane: secondLane,
            timeMs: g.timeMs,
            endTimeMs,
          });
        }
      }

      prevPianoLane = pianoLane;
      prevPianoTime = g.timeMs;
      prevRawLane = rawForPiano;
    }

    return sanitizeNotes(notes, 6);
  }

  // === 4K 譜面構築（NORMAL ★5 / ANOTHER ★9） ===
  if (tier === 'normal') {
    let prevLane = -1;
    let prevTime = -9_999;
    let holdToggle = 0;

    for (let k = 0; k < idxs.length; k++) {
      const g = groups[idxs[k]];
      const nextG = k + 1 < idxs.length ? groups[idxs[k + 1]] : undefined;
      const isLast = k === idxs.length - 1;

      if (isLast) {
        for (const n of g.notes) {
          notes.push({
            id: `fd-${keyMode}-${tier}-${seq++}`,
            lane: n.lane,
            timeMs: g.timeMs,
            ...(n.endTimeMs !== undefined ? { endTimeMs: n.endTimeMs } : {}),
          });
        }
        continue;
      }

      let lane = g.melodyLane;
      if (g.isJump && g.minLane <= 1 && prevLane >= 2 && k % 2 === 0) {
        lane = g.minLane;
      }
      if (lane === prevLane && g.timeMs - prevTime < 380) {
        const target = nextG ? nextG.melodyLane : lane >= 2 ? lane - 1 : lane + 1;
        const step = target > lane ? 1 : target < lane ? -1 : lane >= 2 ? -1 : 1;
        lane = Math.max(0, Math.min(3, lane + step));
      }

      const nextGap = nextG ? nextG.timeMs - g.timeMs : 9_999;
      let endTimeMs: number | undefined;
      if (g.hasHold && g.maxHoldMs >= 420 && nextGap >= 580) {
        // 保留具代表性的句尾鋼琴延音，避免 ★5 長押過度密集
        if (holdToggle % 2 === 0 || g.isRitard) {
          endTimeMs = g.timeMs + g.maxHoldMs;
        }
        holdToggle++;
      }

      notes.push({
        id: `fd-${keyMode}-${tier}-${seq++}`,
        lane,
        timeMs: g.timeMs,
        ...(endTimeMs !== undefined ? { endTimeMs } : {}),
      });
      prevLane = lane;
      prevTime = g.timeMs;
    }

    return sanitizeNotes(notes, 4);
  }

  // ANOTHER ★9 (4K)（若以 4K 呼叫 hard 亦可平滑對應）
  let lastJumpMs = -9_999;
  let prevLane = -1;
  let prevTime = -9_999;
  const downbeatJumpMinGap = tier === 'another' ? 1_050 : 1_600;
  const chorusJumpMinGap = tier === 'another' ? 1_250 : 1_900;

  for (let k = 0; k < idxs.length; k++) {
    const g = groups[idxs[k]];
    const nextG = k + 1 < idxs.length ? groups[idxs[k + 1]] : undefined;
    const isLast = k === idxs.length - 1;

    if (isLast) {
      for (const n of g.notes) {
        notes.push({
          id: `fd-${keyMode}-${tier}-${seq++}`,
          lane: n.lane,
          timeMs: g.timeMs,
          ...(n.endTimeMs !== undefined ? { endTimeMs: n.endTimeMs } : {}),
        });
      }
      continue;
    }

    const jumpGap = g.timeMs - lastJumpMs;
    const isDoubleHold =
      g.notes.length >= 2 && g.notes.filter((n) => n.endTimeMs !== undefined).length >= 2;
    const wantJump =
      g.isHand ||
      (isDoubleHold && jumpGap >= 1_050) ||
      (g.isJump && g.isDownbeat && jumpGap >= downbeatJumpMinGap) ||
      (g.isJump && g.isChorus && g.isBackbeat && jumpGap >= chorusJumpMinGap) ||
      (g.isJump && g.isRitard && jumpGap >= 1_800);

    const nextGap = nextG ? nextG.timeMs - g.timeMs : 9_999;

    if (wantJump && g.lanes.length >= 2) {
      // 將 MASTER 的三鍵和弦收斂為俐落雙押，保留三鍵作為 MASTER ★12 專屬挑戰
      const chosen =
        g.notes.length >= 3
          ? [g.notes[0], g.notes[g.notes.length - 1]]
          : [g.notes[0], g.notes[1]];

      for (const n of chosen) {
        const keepHold = n.endTimeMs !== undefined && nextGap >= 420;
        notes.push({
          id: `fd-${keyMode}-${tier}-${seq++}`,
          lane: n.lane,
          timeMs: g.timeMs,
          ...(keepHold && n.endTimeMs !== undefined ? { endTimeMs: n.endTimeMs } : {}),
        });
      }
      lastJumpMs = g.timeMs;
      prevLane = chosen[chosen.length - 1].lane;
      prevTime = g.timeMs;
    } else {
      const holdNote = g.notes.find((n) => n.endTimeMs !== undefined);
      const keepHold =
        holdNote !== undefined &&
        holdNote.endTimeMs !== undefined &&
        holdNote.endTimeMs - g.timeMs >= 380 &&
        nextGap >= 420;

      let lane = keepHold && holdNote ? holdNote.lane : g.melodyLane;
      const endTimeMs = keepHold && holdNote ? holdNote.endTimeMs : undefined;

      // 輕度防縱連：避免因抽稀產生連續 < 155ms 同軌連打
      if (endTimeMs === undefined && lane === prevLane && g.timeMs - prevTime < 155) {
        const alt = g.lanes.find((l) => l !== lane);
        lane = alt !== undefined ? alt : lane >= 2 ? lane - 1 : lane + 1;
      }

      notes.push({
        id: `fd-${keyMode}-${tier}-${seq++}`,
        lane,
        timeMs: g.timeMs,
        ...(endTimeMs !== undefined ? { endTimeMs } : {}),
      });
      prevLane = lane;
      prevTime = g.timeMs;
    }
  }

  return sanitizeNotes(notes, 4);
}

export function getFlowerDanceCharts(savedOffsets?: Record<string, number>): PulseChart[] {
  const specs: {
    idSuffix: string;
    keyMode: KeyMode;
    tier: FlowerDanceTier;
    difficulty: DifficultyName;
    level: number;
    subtitle: string;
  }[] = [
    {
      idSuffix: '4k-normal',
      keyMode: '4k',
      tier: 'normal',
      difficulty: 'NORMAL',
      level: 5,
      subtitle: 'PIANO MELODY // 0:26 真實鋼琴主旋律',
    },
    {
      idSuffix: '5ks-hard',
      keyMode: '5k+s',
      tier: 'hard',
      difficulty: 'HARD',
      level: 7,
      subtitle: 'PIANO + JAZZ SCRATCH // 5K+S 真實爵士手編譜',
    },
    {
      idSuffix: '4k-another',
      keyMode: '4k',
      tier: 'another',
      difficulty: 'ANOTHER',
      level: 9,
      subtitle: 'KALEIDOSCOPE PIANO // 4K 真實鋼琴進階譜',
    },
  ];

  return [
    ...specs.map((sp) => {
      const id = `yt-${FLOWER_DANCE_VIDEO_ID}-${sp.idSuffix}`;
      return {
        id,
        songGroupId: `yt-${FLOWER_DANCE_VIDEO_ID}`,
        title: 'Flower Dance',
        subtitle: sp.subtitle,
        artist: 'DJ OKAWARI',
        genre: 'JAZZ HIP-HOP / PIANO',
        sourceType: 'youtube' as const,
        keyMode: sp.keyMode,
        bpm: FLOWER_DANCE_BPM,
        durationMs: FLOWER_DANCE_DURATION_MS,
        difficulty: sp.difficulty,
        level: sp.level,
        offsetMs: savedOffsets?.[id] ?? 0,
        notes: buildFlowerDanceNotes(sp.keyMode, sp.tier),
        bpmEvents: [{ timeMs: 0, bpm: FLOWER_DANCE_BPM, beat: 0 }],
        bgmEvents: [],
        bgaEvents: [],
        youtubeVideoId: FLOWER_DANCE_VIDEO_ID,
        thumbnailUrl: `https://i.ytimg.com/vi/${FLOWER_DANCE_VIDEO_ID}/hqdefault.jpg`,
        coverAccent: '#f472b6',
      };
    }),
    getFlowerDanceMasterChart(savedOffsets),
  ];
}
