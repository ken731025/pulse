export type HapticKind = 'tap' | 'scratch' | 'miss';

const HAPTIC_THROTTLE_MS = 22;

const HAPTIC_PATTERNS: Record<HapticKind, number | number[]> = {
  tap: 8,
  scratch: 14,
  miss: [14, 24, 16],
};

let lastHapticTimestampMs = -Infinity;

/**
 * 觸發行動裝置微震回饋（支援 22ms 防過熱節流）
 * - iOS / 桌機等不支援 navigator.vibrate 的環境靜默跳過不報錯
 */
export function triggerHaptic(kind: HapticKind, enabled: boolean): void {
  if (!enabled) return;
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return;
  }

  const now =
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
  if (now - lastHapticTimestampMs < HAPTIC_THROTTLE_MS) {
    return;
  }
  lastHapticTimestampMs = now;

  try {
    navigator.vibrate(HAPTIC_PATTERNS[kind]);
  } catch {
    // 靜默忽略權限或裝置不支援錯誤
  }
}
