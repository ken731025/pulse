export const OFFSET_MIN_MS = -300;
export const OFFSET_MAX_MS = 500;

/** 80 BPM = 每 750ms 一拍，給藍牙耳機留出充裕的正向延遲量測空間 */
export const CALIBRATION_BEAT_INTERVAL_MS = 750;

/** 超過此門檻則視為藍牙大延遲，建議提示玩家關閉即時打擊音效避免干擾節奏 */
export const BLUETOOTH_HITSOUND_WARN_MS = 80;

export interface OffsetPreset {
  id: string;
  label: string;
  shortLabel: string;
  offsetMs: number;
  hint: string;
  recommendMuteHitsound: boolean;
}

export const OFFSET_PRESETS: readonly OffsetPreset[] = [
  {
    id: 'wired',
    label: '有線耳機 / 內建喇叭',
    shortLabel: '有線 0ms',
    offsetMs: 0,
    hint: '幾乎零延遲，可放心開啟按鍵打擊音',
    recommendMuteHitsound: false,
  },
  {
    id: 'bt-low',
    label: 'AirPods / 低延遲藍牙',
    shortLabel: 'AirPods +150ms',
    offsetMs: 150,
    hint: '常見 iOS / AAC 低延遲藍牙起手值',
    recommendMuteHitsound: true,
  },
  {
    id: 'bt-std',
    label: '一般藍牙耳機',
    shortLabel: '一般藍牙 +220ms',
    offsetMs: 220,
    hint: '多數 Windows / Android 藍牙耳機區間',
    recommendMuteHitsound: true,
  },
  {
    id: 'bt-speaker',
    label: '藍牙音響 / 電視輸出',
    shortLabel: '藍牙音響 +300ms',
    offsetMs: 300,
    hint: '高緩衝無線音響或外接螢幕喇叭',
    recommendMuteHitsound: true,
  },
];

export type TimingVerdict =
  | 'insufficient'
  | 'synced'
  | 'headphone-lag'
  | 'early-offset'
  | 'human-offbeat'
  | 'both-lag-and-offbeat';

export interface TimingDiagnostic {
  verdict: TimingVerdict;
  sampleCount: number;
  meanMs: number;
  stdDevMs: number;
  fastRatio: number;
  slowRatio: number;
  /** 相對於目前 offsetMs 的建議微調增量（正值=需再往後補償） */
  recommendedAdjustmentMs: number;
  /** 建議套用的最終 offsetMs（已夾限於 [-300, 500]） */
  suggestedOffsetMs: number;
  /** 是否值得跳出「一鍵套用建議值」按鈕 */
  canAutoApply: boolean;
  badgeText: string;
  headline: string;
  detail: string;
  accentColor: string;
}

export function clampOffsetMs(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(OFFSET_MIN_MS, Math.min(OFFSET_MAX_MS, Math.round(value)));
}

/**
 * 將「距離最近一次節拍器發聲經過的時間」折疊為對拍偏移量（ms）：
 * - 正值代表「晚於節拍器發聲」（例如藍牙耳機慢 +280ms）
 * - 負值代表「略早於下一拍發聲」（例如搶拍 -60ms）
 *
 * 刻意採用非對稱折疊視窗 [-180ms, intervalMs - 180ms]（在 750ms 週期下為 [-180, +570]），
 * 徹底避免舊版 500ms 週期 (>250ms 折回負值) 把藍牙耳機 +280ms 延遲誤判成 -220ms 的問題。
 */
export function foldBluetoothTapDelta(
  elapsedSinceBeatMs: number,
  intervalMs: number = CALIBRATION_BEAT_INTERVAL_MS
): number {
  const safeInterval = Math.max(400, intervalMs);
  const earlyWindow = Math.min(180, Math.round(safeInterval * 0.25));
  const mod = ((elapsedSinceBeatMs % safeInterval) + safeInterval) % safeInterval;
  if (mod > safeInterval - earlyWindow) {
    return Math.round(mod - safeInterval);
  }
  return Math.round(mod);
}

/**
 * 計算去極端值平均（Trimmed Mean）與樣本標準差，
 * 避免偶爾手滑或分心漏拍的一兩顆極端值把整體診斷拉歪。
 */
export function computeRobustTimingStats(deltas: readonly number[]): {
  meanMs: number;
  stdDevMs: number;
  trimmedCount: number;
} {
  const clean = deltas.filter((d) => Number.isFinite(d));
  if (clean.length === 0) {
    return { meanMs: 0, stdDevMs: 0, trimmedCount: 0 };
  }

  const sorted = [...clean].sort((a, b) => a - b);
  // 樣本數 >= 6 時，頭尾各裁切 10%（至少各 1 筆）來算穩健平均
  const trimEach = sorted.length >= 6 ? Math.max(1, Math.floor(sorted.length * 0.1)) : 0;
  const core = sorted.slice(trimEach, sorted.length - trimEach);
  const working = core.length > 0 ? core : sorted;

  const mean = working.reduce((acc, v) => acc + v, 0) / working.length;
  // 標準差以全量樣本（僅裁切最多最極端的 5%）計算，如實反映玩家節奏穩定度
  const sdTrim = sorted.length >= 12 ? Math.max(1, Math.floor(sorted.length * 0.05)) : 0;
  const sdCore = sorted.slice(sdTrim, sorted.length - sdTrim);
  const sdWorking = sdCore.length > 0 ? sdCore : sorted;
  const sdMean = sdWorking.reduce((acc, v) => acc + v, 0) / sdWorking.length;
  const variance =
    sdWorking.reduce((acc, v) => {
      const diff = v - sdMean;
      return acc + diff * diff;
    }, 0) / sdWorking.length;

  return {
    meanMs: Math.round(mean * 10) / 10,
    stdDevMs: Math.round(Math.sqrt(variance) * 10) / 10,
    trimmedCount: working.length,
  };
}

/**
 * 科學鑑定「耳機慢半拍 vs 自己甩 Beat」：
 * - 固定偏移（|mean| 大）+ 低標準差（SD 小）=> 設備 / 耳機延遲，玩家節奏很穩！
 * - 高標準差（SD 大）+ 平均接近 0 => 耳機不背鍋，玩家自己節奏忽快忽慢！
 * - 兩者兼具 => 耳機先拖慢＋自己也有點飄，建議先套用耳機補償再重測！
 *
 * @param deltas 有效命中的時間偏移陣列（ms，正=SLOW 偏晚 / 負=FAST 偏早）
 * @param currentOffsetMs 目前玩家設定的 offsetMs（若在純聽拍絕對校正模式傳 0）
 * @param minSamples 進入正式診斷所需最少樣本數（校準器可用 4，實戰結算建議 8）
 */
export function analyzeTimingDeltas(
  deltas: readonly number[],
  currentOffsetMs: number,
  minSamples = 6
): TimingDiagnostic {
  const clean = deltas.filter((d) => Number.isFinite(d));
  const sampleCount = clean.length;

  if (sampleCount < minSamples) {
    return {
      verdict: 'insufficient',
      sampleCount,
      meanMs: 0,
      stdDevMs: 0,
      fastRatio: 0,
      slowRatio: 0,
      recommendedAdjustmentMs: 0,
      suggestedOffsetMs: clampOffsetMs(currentOffsetMs),
      canAutoApply: false,
      badgeText: `樣本收集 (${sampleCount}/${minSamples})`,
      headline: `還差 ${minSamples - sampleCount} 下就能揪出兇手！`,
      detail: '請跟著節拍持續敲擊，系統將自動計算你的平均延遲與節奏穩定度。',
      accentColor: '#94a3b8',
    };
  }

  const { meanMs, stdDevMs } = computeRobustTimingStats(clean);
  const fastCount = clean.filter((d) => d < -12).length;
  const slowCount = clean.filter((d) => d > 12).length;
  const fastRatio = Math.round((fastCount / sampleCount) * 100) / 100;
  const slowRatio = Math.round((slowCount / sampleCount) * 100) / 100;

  const roundedMean = Math.round(meanMs);
  const suggestedOffsetMs = clampOffsetMs(currentOffsetMs + roundedMean);
  const actualDelta = suggestedOffsetMs - Math.round(currentOffsetMs);
  const absMean = Math.abs(meanMs);
  const fmtMean = `${roundedMean >= 0 ? '+' : ''}${roundedMean}ms`;
  const fmtSuggested = `${suggestedOffsetMs >= 0 ? '+' : ''}${suggestedOffsetMs}ms`;

  // 1. 穩定且明顯偏晚 -> 100% 耳機慢半拍！
  if (meanMs >= 25 && stdDevMs <= 38) {
    return {
      verdict: 'headphone-lag',
      sampleCount,
      meanMs,
      stdDevMs,
      fastRatio,
      slowRatio,
      recommendedAdjustmentMs: actualDelta,
      suggestedOffsetMs,
      canAutoApply: Math.abs(actualDelta) >= 12,
      badgeText: '🎧 耳機慢半拍確診',
      headline: `100% 係耳機慢半拍！你節奏超穩（誤差僅 ±${Math.round(stdDevMs)}ms）`,
      detail: `你的落點高度集中但整體偏晚 ${fmtMean}，明顯是藍牙／音訊輸出緩衝造成的固定延遲。一鍵套用 ${fmtSuggested} 補償即可直接對準拍點！`,
      accentColor: '#38bdf8',
    };
  }

  // 2. 穩定且明顯偏早 -> Offset 調太高（或視覺搶拍）
  if (meanMs <= -25 && stdDevMs <= 38) {
    return {
      verdict: 'early-offset',
      sampleCount,
      meanMs,
      stdDevMs,
      fastRatio,
      slowRatio,
      recommendedAdjustmentMs: actualDelta,
      suggestedOffsetMs,
      canAutoApply: Math.abs(actualDelta) >= 12,
      badgeText: '⚡ 偏早偏移（手很穩）',
      headline: `你的節奏很穩（±${Math.round(stdDevMs)}ms），但整體提早了 ${fmtMean}！`,
      detail: `可能原本的 Offset 調過頭（或改接有線耳機忘了調回）。建議一鍵調整為 ${fmtSuggested} 讓判定線回到正中央。`,
      accentColor: '#a78bfa',
    };
  }

  // 3. 明顯偏晚（或偏早）＋ 同時手也飄 -> 雙重暴擊
  if (absMean >= 35 && stdDevMs > 38) {
    const dirLabel = meanMs > 0 ? '慢半拍' : '偏早';
    return {
      verdict: 'both-lag-and-offbeat',
      sampleCount,
      meanMs,
      stdDevMs,
      fastRatio,
      slowRatio,
      recommendedAdjustmentMs: actualDelta,
      suggestedOffsetMs,
      canAutoApply: Math.abs(actualDelta) >= 15,
      badgeText: '🎧+😂 雙重暴擊',
      headline: `耳機先${dirLabel}了 ${fmtMean}，同時你自己也有點小甩 beat（±${Math.round(stdDevMs)}ms）！`,
      detail: `先把延遲補償調到 ${fmtSuggested} 排除設備鍋，再打一場就能見真章看自己穩不穩！`,
      accentColor: '#f59e0b',
    };
  }

  // 4. 平均大致對齊，但標準差偏大 -> 耳機表示不背鍋，自己甩 beat！
  if (stdDevMs > 40) {
    return {
      verdict: 'human-offbeat',
      sampleCount,
      meanMs,
      stdDevMs,
      fastRatio,
      slowRatio,
      recommendedAdjustmentMs: actualDelta,
      suggestedOffsetMs,
      canAutoApply: false,
      badgeText: '😂 耳機表示不背鍋',
      headline: `這鍋耳機不背😂！你快慢起伏達 ±${Math.round(stdDevMs)}ms，是真的甩 beat 了`,
      detail: `平均偏移只有 ${fmtMean}，代表耳機同步其實沒歪，但你的按鍵一下太早 (FAST) 一下太晚 (SLOW)。建議開啟「隱藏影片」或調慢一點 Hi-Speed 專心聽鼓點！`,
      accentColor: '#fb7185',
    };
  }

  // 5. 均值接近 0 且標準差極低 -> 完美同步！
  return {
    verdict: 'synced',
    sampleCount,
    meanMs,
    stdDevMs,
    fastRatio,
    slowRatio,
    recommendedAdjustmentMs: actualDelta,
    suggestedOffsetMs,
    canAutoApply: Math.abs(actualDelta) >= 15,
    badgeText: '🎯 人肉節拍器同步',
    headline: `完美同步！平均偏移僅 ${fmtMean}、穩定度 ±${Math.round(stdDevMs)}ms`,
    detail:
      Math.abs(actualDelta) >= 15
        ? `目前手感已經很棒，如果想追求極致 0ms 也可以微調至 ${fmtSuggested}。`
        : '你的耳機延遲與個人節奏感都穩如泰山，盡情開刷高分吧！',
    accentColor: '#34d399',
  };
}
