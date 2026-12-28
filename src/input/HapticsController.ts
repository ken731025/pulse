import { Capacitor } from '@capacitor/core';

export type HapticKind = 'tap' | 'scratch' | 'miss';

const HAPTIC_THROTTLE_MS = 22;

const HAPTIC_PATTERNS: Record<HapticKind, number | number[]> = {
  tap: 8,
  scratch: 14,
  miss: [14, 24, 16],
};

let lastHapticTimestampMs = -Infinity;

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

async function triggerNativeHaptic(kind: HapticKind): Promise<void> {
  try {
    const { Haptics, ImpactStyle, NotificationType } = await import('@capacitor/haptics');
    if (kind === 'miss') {
      await Haptics.notification({ type: NotificationType.Error });
      return;
    }
    await Haptics.impact({
      style: kind === 'scratch' ? ImpactStyle.Medium : ImpactStyle.Light,
    });
  } catch {
    // Native haptics unavailable; keep gameplay going.
  }
}

/**
 * 觸發行動裝置微震回饋（支援 22ms 防過熱節流）
 * - iOS 原生 App：走 Capacitor Haptics（Taptic Engine）
 * - Android / 支援 Vibration API 的瀏覽器：navigator.vibrate
 * - 其餘環境靜默跳過不報錯
 */
export function triggerHaptic(kind: HapticKind, enabled: boolean): void {
  if (!enabled) return;

  const now = nowMs();
  if (now - lastHapticTimestampMs < HAPTIC_THROTTLE_MS) {
    return;
  }
  lastHapticTimestampMs = now;

  if (Capacitor.isNativePlatform()) {
    void triggerNativeHaptic(kind);
    return;
  }

  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return;
  }

  try {
    navigator.vibrate(HAPTIC_PATTERNS[kind]);
  } catch {
    // 靜默忽略權限或裝置不支援錯誤
  }
}
