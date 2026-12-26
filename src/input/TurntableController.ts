export type GyroPermissionStatus = 'granted' | 'denied' | 'unsupported';
export type ScratchDirection = 1 | -1;

export interface TurntableAttachOptions {
  enableGyro: boolean;
  enableWheel: boolean;
  onScratch: (direction: ScratchDirection, intensity: number) => void;
  /** 陀螺儀角速度觸發門檻（deg/s），預設 160 */
  gyroThresholdDegPerSec?: number;
  /** 陀螺儀甩機防抖時間（ms），預設 75 */
  gyroDebounceMs?: number;
  /** 滑鼠滾輪刮碟防抖時間（ms），預設 55 */
  wheelDebounceMs?: number;
  /** 滑鼠滾輪最小 deltaY 門檻，避免極輕微觸控板雜訊，預設 4 */
  wheelMinDelta?: number;
  /** 監聽目標（預設 window） */
  target?: Window | HTMLElement;
}

interface DeviceMotionEventPermissionApi {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

const DEFAULT_GYRO_THRESHOLD = 160;
const DEFAULT_GYRO_DEBOUNCE_MS = 75;
const DEFAULT_WHEEL_DEBOUNCE_MS = 55;
const DEFAULT_WHEEL_MIN_DELTA = 4;

const IGNORED_CONTAINER_SELECTOR = [
  '[role="dialog"]',
  '[aria-modal="true"]',
  '[data-modal]',
  '[data-turntable-ignore]',
  '.glass-panel',
  '.settings-grid',
].join(', ');

const IGNORED_TAG_NAMES = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'OPTION']);

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function isScrollableElement(el: Element): boolean {
  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return false;
  }
  const style = window.getComputedStyle(el);
  const overflowY = style.overflowY;
  const overflowX = style.overflowX;

  const canScrollY =
    (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') &&
    el.scrollHeight > el.clientHeight + 2;
  const canScrollX =
    (overflowX === 'auto' || overflowX === 'scroll' || overflowX === 'overlay') &&
    el.scrollWidth > el.clientWidth + 2;

  return canScrollY || canScrollX;
}

/**
 * 判斷滑鼠滾輪事件來源是否位於設定彈窗、對話框或可捲動區域內，避免影響正常捲動與設定操作。
 */
function shouldIgnoreWheelTarget(target: EventTarget | null): boolean {
  if (!target || typeof Element === 'undefined' || !(target instanceof Element)) {
    return false;
  }

  if (IGNORED_TAG_NAMES.has(target.tagName)) {
    return true;
  }

  if (typeof target.closest === 'function' && target.closest(IGNORED_CONTAINER_SELECTOR)) {
    return true;
  }

  let current: Element | null = target;
  while (
    current &&
    current !== document.body &&
    current !== document.documentElement
  ) {
    if (isScrollableElement(current)) {
      return true;
    }
    current = current.parentElement;
  }

  return false;
}

/**
 * 安全請求 iOS 13+ 陀螺儀 / 動態感測器權限。
 * 非 iOS 環境若支援 devicemotion 直接回傳 `'granted'`，否則回傳 `'unsupported'`。
 */
export async function requestGyroPermission(): Promise<GyroPermissionStatus> {
  return TurntableController.requestGyroPermission();
}

/**
 * DJ 實體搓盤輸入控制器：
 * - iPhone / 行動裝置：透過 `devicemotion` 偵測雙向甩機搓盤
 * - 桌機：透過 `wheel` 滑鼠滾輪上下刮碟（自動排除設定彈窗與捲動區塊）
 */
export class TurntableController {
  private attached = false;
  private options: TurntableAttachOptions | null = null;
  private wheelTarget: Window | HTMLElement | null = null;
  private lastGyroTriggerMs = -Infinity;
  private lastWheelTriggerMs = -Infinity;
  private lastAccelX: number | null = null;

  public static async requestGyroPermission(): Promise<GyroPermissionStatus> {
    if (typeof window === 'undefined' || typeof window.DeviceMotionEvent === 'undefined') {
      return 'unsupported';
    }

    const dme = window.DeviceMotionEvent as unknown as DeviceMotionEventPermissionApi;
    if (typeof dme.requestPermission === 'function') {
      try {
        const result = await dme.requestPermission();
        return result === 'granted' ? 'granted' : 'denied';
      } catch {
        return 'denied';
      }
    }

    return 'ondevicemotion' in window ? 'granted' : 'unsupported';
  }

  public get isAttached(): boolean {
    return this.attached;
  }

  public attach(options: TurntableAttachOptions): void {
    this.detach();

    if (typeof window === 'undefined') {
      return;
    }

    this.options = options;
    this.lastGyroTriggerMs = -Infinity;
    this.lastWheelTriggerMs = -Infinity;
    this.lastAccelX = null;

    if (options.enableGyro) {
      window.addEventListener('devicemotion', this.handleDeviceMotion);
    }

    if (options.enableWheel) {
      this.wheelTarget = options.target ?? window;
      this.wheelTarget.addEventListener('wheel', this.handleWheel as EventListener, {
        passive: false,
      });
    }

    this.attached = true;
  }

  public detach(): void {
    if (!this.attached) {
      return;
    }

    if (typeof window !== 'undefined') {
      window.removeEventListener('devicemotion', this.handleDeviceMotion);
    }

    if (this.wheelTarget) {
      this.wheelTarget.removeEventListener('wheel', this.handleWheel as EventListener);
      this.wheelTarget = null;
    }

    this.options = null;
    this.lastAccelX = null;
    this.attached = false;
  }

  private readonly handleDeviceMotion = (event: DeviceMotionEvent): void => {
    const opts = this.options;
    if (!opts || !opts.enableGyro) return;

    const threshold = opts.gyroThresholdDegPerSec ?? DEFAULT_GYRO_THRESHOLD;
    const debounceMs = opts.gyroDebounceMs ?? DEFAULT_GYRO_DEBOUNCE_MS;
    const signal = this.extractGyroSignal(event, threshold);

    if (signal === null || Math.abs(signal) < threshold) {
      return;
    }

    const now = nowMs();
    if (now - this.lastGyroTriggerMs < debounceMs) {
      return;
    }

    this.lastGyroTriggerMs = now;
    const direction: ScratchDirection = signal >= 0 ? 1 : -1;
    const intensity = Math.min(1, Math.max(0.25, Math.abs(signal) / (threshold * 2.5)));
    opts.onScratch(direction, intensity);
  };

  /**
   * 依序讀取 `rotationRate.gamma` -> `rotationRate.alpha` -> `accelerationIncludingGravity.x`（高通變化量換算為等效角速度）。
   */
  private extractGyroSignal(event: DeviceMotionEvent, threshold: number): number | null {
    const rot = event.rotationRate;
    const gamma = rot?.gamma;
    const alpha = rot?.alpha;

    const hasGamma = typeof gamma === 'number' && Number.isFinite(gamma);
    const hasAlpha = typeof alpha === 'number' && Number.isFinite(alpha);

    if (hasGamma && Math.abs(gamma) >= threshold) {
      return gamma;
    }
    if (hasAlpha && Math.abs(alpha) >= threshold) {
      return alpha;
    }
    if (hasGamma) {
      return gamma;
    }
    if (hasAlpha) {
      return alpha;
    }

    const ax = event.accelerationIncludingGravity?.x;
    if (typeof ax === 'number' && Number.isFinite(ax)) {
      const prev = this.lastAccelX;
      this.lastAccelX = ax;
      if (prev === null) {
        // 單次甩機加速度高於 1G (9.81 m/s²) 換算等效角速度
        return ax * 15;
      }
      // 使用相鄰取樣差值消除靜態重力偏移
      return (ax - prev) * 20;
    }

    return null;
  }

  private readonly handleWheel = (event: WheelEvent): void => {
    const opts = this.options;
    if (!opts || !opts.enableWheel) return;

    if (shouldIgnoreWheelTarget(event.target)) {
      return;
    }

    const deltaY = event.deltaY;
    const minDelta = opts.wheelMinDelta ?? DEFAULT_WHEEL_MIN_DELTA;
    if (!Number.isFinite(deltaY) || Math.abs(deltaY) < minDelta) {
      return;
    }

    if (event.cancelable) {
      event.preventDefault();
    }

    const debounceMs = opts.wheelDebounceMs ?? DEFAULT_WHEEL_DEBOUNCE_MS;
    const now = nowMs();
    if (now - this.lastWheelTriggerMs < debounceMs) {
      return;
    }

    this.lastWheelTriggerMs = now;
    const direction: ScratchDirection = deltaY > 0 ? 1 : -1;
    const intensity = Math.min(1, Math.max(0.25, Math.abs(deltaY) / 120));
    opts.onScratch(direction, intensity);
  };
}
