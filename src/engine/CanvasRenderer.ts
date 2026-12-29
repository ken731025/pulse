import type { KeyMode, LayoutMode } from '../types/chart';
import {
  formatKeyCode,
  type JudgeGrade,
  type KeyBindings,
  type PlayerSettings,
  type ResolvedTrackStyle,
  type ScratchSide,
  type TrackStyle,
} from '../types/game';
import type { ChronoState } from './ChronoWarpController';
import { clampSuddenPlusRatio, computeEffectiveApproachMs } from './ChartModifiers';
import type { PartyMode } from './CoopPartyManager';
import { computeBridgeTrajectory } from './CrossNotePlanner';
import type { DropHitVisualState } from './DropHitController';
import type { GameEngine, RuntimeNote } from './GameEngine';

let cachedCoarsePointer: boolean | null = null;
let coarsePointerListenerBound = false;

function getCoarsePointerCached(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  if (cachedCoarsePointer === null) {
    const mq = window.matchMedia('(pointer: coarse)');
    cachedCoarsePointer = mq.matches;
    if (!coarsePointerListenerBound && typeof mq.addEventListener === 'function') {
      coarsePointerListenerBound = true;
      mq.addEventListener('change', (e) => {
        cachedCoarsePointer = e.matches;
      });
    }
  }
  return cachedCoarsePointer;
}

/**
 * 依據使用者偏好與當前裝置環境解析實際軌道風格：
 * - 'bm98-classic' / 'touch-wide'：強制套用指定風格
 * - 'auto'：直向手機或粗指標觸控裝置（iPhone / iPad）自動使用 'touch-wide'，
 *           電腦桌機 / 筆電滑鼠鍵盤自動使用 'bm98-classic' 緊湊窄軌
 */
export function resolveTrackStyle(
  trackStyle: TrackStyle | undefined,
  width: number,
  height: number
): ResolvedTrackStyle {
  if (trackStyle === 'bm98-classic' || trackStyle === 'touch-wide') {
    return trackStyle;
  }
  const isPortraitMobile = width < 680 && height > width;
  if (isPortraitMobile) return 'touch-wide';
  if (getCoarsePointerCached()) {
    return 'touch-wide';
  }
  return 'bm98-classic';
}

interface LaneColumnSpec {
  lane: number;
  w: number;
  isScratch: boolean;
  isBlue: boolean;
}

function buildSingleGroup5kSpecs(
  keyW: number,
  scratchW: number,
  scratchSide: ScratchSide
): LaneColumnSpec[] {
  const keys: LaneColumnSpec[] = [
    { lane: 1, w: keyW, isScratch: false, isBlue: false },
    { lane: 2, w: keyW, isScratch: false, isBlue: true },
    { lane: 3, w: keyW, isScratch: false, isBlue: false },
    { lane: 4, w: keyW, isScratch: false, isBlue: true },
    { lane: 5, w: keyW, isScratch: false, isBlue: false },
  ];
  const scratch: LaneColumnSpec = { lane: 0, w: scratchW, isScratch: true, isBlue: false };
  return scratchSide === 'right' ? [...keys, scratch] : [scratch, ...keys];
}

export interface SafeAreaInsetsLike {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export type OneHandModeLike = 'off' | 'left' | 'right';

export interface LayoutOptions {
  safeArea?: SafeAreaInsetsLike;
  judgeLineOffsetPx?: number;
  oneHandMode?: OneHandModeLike;
}

type MobileCanvasSettings = PlayerSettings & {
  normalizeHiSpeed?: boolean;
  judgeLineOffsetPx?: number;
  oneHandMode?: OneHandModeLike;
};

function sanitizeSafeInset(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

function clampJudgeLineOffset(offsetPx: number | undefined): number {
  if (typeof offsetPx !== 'number' || !Number.isFinite(offsetPx)) return 0;
  return Math.max(0, Math.min(90, offsetPx));
}

/**
 * 計算音符下落速度 (px/ms)：
 * - normalizeHiSpeed !== false（預設開啟）：依軌道有效高度與固定視讀時間 (1800 / hiSpeed ms) 自動換算，
 *   確保直向手機、橫向手機、摺疊機與桌機體感視讀時間完全一致。
 * - normalizeHiSpeed === false：回退經典固定像素倍率 (legacyScale * hiSpeed)。
 */
export function computePxPerMs(
  trackHeight: number,
  hiSpeed: number,
  normalizeHiSpeed: boolean | undefined = true,
  legacyScale = 0.28
): number {
  if (normalizeHiSpeed !== false) {
    const approachMs = 1800 / Math.max(0.8, hiSpeed);
    return Math.max(0.14, Math.max(1, trackHeight) / approachMs);
  }
  return legacyScale * hiSpeed;
}

export interface RenderExtras {
  crossOrigins?: Map<string, number>;
  chronoState?: ChronoState;
  chronoEnergy?: number;
  ghostDiff?: { name: string; diffScore: number } | null;
  versusEngine?: GameEngine | null;
  partyMode?: PartyMode;
  safeArea?: SafeAreaInsetsLike;
  dropState?: DropHitVisualState | null;
}

interface HitParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
  gravityDir: 1 | -1;
}

export interface LaneGeometry {
  lane: number;
  x: number;
  width: number;
  isScratch: boolean;
  isBlueKey: boolean;
  side: 'left' | 'right';
}

export interface LayoutMetrics {
  lanes: LaneGeometry[];
  judgeY: number;
  trackTop: number;
  keyDeckHeight: number;
  isPortraitMobile: boolean;
  isCompactHeight: boolean;
  resolvedStyle: ResolvedTrackStyle;
  scratchSide: ScratchSide;
  videoRect: { x: number; y: number; w: number; h: number };
  groups: { x: number; w: number; side: 'left' | 'right' }[];
}

const JUDGE_COLORS: Record<JudgeGrade, { main: string; glow: string }> = {
  'P-GREAT': { main: '#fef08a', glow: '#22d3ee' },
  GREAT: { main: '#facc15', glow: '#f59e0b' },
  GOOD: { main: '#38bdf8', glow: '#0284c7' },
  BAD: { main: '#e879f9', glow: '#a21caf' },
  POOR: { main: '#fb7185', glow: '#be123c' },
};

interface DirtyRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface StaticGroupCache {
  key: string;
  canvas: HTMLCanvasElement;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * 專責 60~144Hz 高幀率繪製：
 * - 經典 BM98 單側佈局（classic-left）
 * - 對稱夾心影院佈局（split-center）
 * - 髒矩形局部清除、排版快取、靜態軌道背板離屏快取、判定文字精靈快取（零 GC、零 shadowBlur）
 */
export class CanvasRenderer {
  private particles: HitParticle[] = [];
  private lastJudgeId = -1;
  private lastJudgeIdP2 = -1;
  private cachedBorderGradKey = '';
  private cachedBorderGrad: CanvasGradient | null = null;
  private cachedPanelGradKey = '';
  private cachedPanelGrad: CanvasGradient | null = null;

  // 120Hz 排版與查找快取（簽章不變時零物件/陣列/Map 配置）
  private cachedLayoutKey = '';
  private cachedLayout: LayoutMetrics | null = null;
  private cachedLaneMap = new Map<number, LaneGeometry>();

  // 120Hz 髒矩形局部清除狀態（避免每幀清空 80%+ 空白影片區）
  private prevDirtyRects: DirtyRect[] = [];
  private curDirtyRects: DirtyRect[] = [];
  private forceFullClear = true;
  private lastCanvasW = 0;
  private lastCanvasH = 0;

  // 靜態軌道背景離屏快取（按群組矩形快取，避免浪費中央影片區記憶體）
  private staticGroupCaches: StaticGroupCache[] = [];
  private staticLayerKey = '';

  // 判定大字精靈快取（以 drawImage 取代每幀昂貴的粗描邊 strokeText）
  private judgeSprites = new Map<string, HTMLCanvasElement>();

  /** 強制下一幀整幅清除（用於 resize、全螢幕或版面切換安全保護） */
  public resetDirtyRect(): void {
    this.forceFullClear = true;
    this.prevDirtyRects.length = 0;
    this.curDirtyRects.length = 0;
  }

  private addDirtyRect(x: number, y: number, w: number, h: number, maxW: number, maxH: number): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(maxW, Math.ceil(x + w));
    const y1 = Math.min(maxH, Math.ceil(y + h));
    if (x1 > x0 && y1 > y0) {
      this.curDirtyRects.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    }
  }

  private getJudgeSprite(grade: JudgeGrade, flash: boolean): HTMLCanvasElement | null {
    if (typeof document === 'undefined') return null;
    const key = `${grade}:${flash ? '1' : '0'}`;
    const existing = this.judgeSprites.get(key);
    if (existing) return existing;

    const displayGrade = grade === 'P-GREAT' ? 'PERFECT' : grade;
    const scale = 2; // 2x 精靈解析度，在彈跳縮放時維持極致銳利
    const cw = 260;
    const ch = 64;
    const canvas = document.createElement('canvas');
    canvas.width = cw * scale;
    canvas.height = ch * scale;
    const sctx = canvas.getContext('2d');
    if (!sctx) return null;

    sctx.scale(scale, scale);
    sctx.textAlign = 'center';
    sctx.textBaseline = 'middle';
    sctx.lineJoin = 'round';
    sctx.lineWidth = 5;
    sctx.strokeStyle = 'rgba(2, 6, 23, 0.85)';
    sctx.font = '900 30px Orbitron, sans-serif';
    sctx.strokeText(displayGrade, cw / 2, ch / 2);
    sctx.fillStyle = flash ? '#ffffff' : JUDGE_COLORS[grade].main;
    sctx.fillText(displayGrade, cw / 2, ch / 2);

    this.judgeSprites.set(key, canvas);
    return canvas;
  }

  private getCachedLayout(
    width: number,
    height: number,
    layoutMode: LayoutMode,
    keyMode: KeyMode,
    hideVideo: boolean,
    laneWidthScale: number,
    trackStyle: TrackStyle,
    scratchSide: ScratchSide,
    options?: LayoutOptions
  ): { layout: LayoutMetrics; laneMap: Map<number, LaneGeometry> } {
    const safeTop = sanitizeSafeInset(options?.safeArea?.top);
    const safeRight = sanitizeSafeInset(options?.safeArea?.right);
    const safeBottom = sanitizeSafeInset(options?.safeArea?.bottom);
    const safeLeft = sanitizeSafeInset(options?.safeArea?.left);
    const judgeOffset = clampJudgeLineOffset(options?.judgeLineOffsetPx);
    const oneHand: OneHandModeLike =
      options?.oneHandMode === 'left' || options?.oneHandMode === 'right'
        ? options.oneHandMode
        : 'off';
    const coarse = getCoarsePointerCached() ? '1' : '0';

    const key = `${width}:${height}:${layoutMode}:${keyMode}:${hideVideo ? 1 : 0}:${laneWidthScale.toFixed(3)}:${trackStyle}:${scratchSide}:${safeTop}:${safeRight}:${safeBottom}:${safeLeft}:${judgeOffset}:${oneHand}:${coarse}`;
    if (key === this.cachedLayoutKey && this.cachedLayout) {
      return { layout: this.cachedLayout, laneMap: this.cachedLaneMap };
    }

    const layout = this.computeLayout(
      width,
      height,
      layoutMode,
      keyMode,
      hideVideo,
      laneWidthScale,
      trackStyle,
      scratchSide,
      options
    );
    this.cachedLayoutKey = key;
    this.cachedLayout = layout;
    this.cachedLaneMap.clear();
    for (let i = 0; i < layout.lanes.length; i++) {
      const lg = layout.lanes[i];
      this.cachedLaneMap.set(lg.lane, lg);
    }
    this.forceFullClear = true;
    return { layout, laneMap: this.cachedLaneMap };
  }

  private ensureStaticGroupCaches(
    layout: LayoutMetrics,
    laneOpacity: number,
    isClassic: boolean
  ): StaticGroupCache[] | null {
    if (typeof document === 'undefined') return null;
    const trackHeight = Math.max(40, layout.judgeY - layout.trackTop);
    const totalH = trackHeight + layout.keyDeckHeight;
    const layerKey = `${this.cachedLayoutKey}:${laneOpacity.toFixed(2)}:${isClassic ? 1 : 0}`;
    if (layerKey === this.staticLayerKey && this.staticGroupCaches.length === layout.groups.length) {
      return this.staticGroupCaches;
    }

    this.staticLayerKey = layerKey;
    const caches: StaticGroupCache[] = [];
    for (let gi = 0; gi < layout.groups.length; gi++) {
      const grp = layout.groups[gi];
      const pad = 2; // 容納 2px 外框描邊
      const cw = Math.max(1, Math.ceil(grp.w + pad * 2));
      const ch = Math.max(1, Math.ceil(totalH + pad * 2));
      const c = document.createElement('canvas');
      c.width = cw;
      c.height = ch;
      const gctx = c.getContext('2d');
      if (!gctx) return null;

      const ox = grp.x - pad;
      const oy = layout.trackTop - pad;
      gctx.translate(-ox, -oy);

      if (isClassic) {
        gctx.fillStyle = `rgba(2, 4, 8, ${Math.max(0.92, laneOpacity)})`;
        gctx.fillRect(grp.x, layout.trackTop, grp.w, totalH);
        gctx.strokeStyle = '#94a3b8';
        gctx.lineWidth = 2;
        gctx.strokeRect(grp.x, layout.trackTop, grp.w, totalH);
        gctx.strokeStyle = '#334155';
        gctx.lineWidth = 1;
        gctx.strokeRect(grp.x + 2, layout.trackTop + 2, grp.w - 4, totalH - 4);
      } else {
        gctx.fillStyle = `rgba(5, 8, 18, ${laneOpacity})`;
        gctx.fillRect(grp.x, layout.trackTop, grp.w, totalH);

        const borderBottom = layout.judgeY + layout.keyDeckHeight;
        const borderKey = `${layout.trackTop}:${borderBottom}`;
        if (this.cachedBorderGradKey !== borderKey || !this.cachedBorderGrad) {
          const g = gctx.createLinearGradient(0, layout.trackTop, 0, borderBottom);
          g.addColorStop(0, 'rgba(34, 211, 238, 0.25)');
          g.addColorStop(0.75, 'rgba(56, 189, 248, 0.8)');
          g.addColorStop(1, 'rgba(244, 63, 94, 0.85)');
          this.cachedBorderGradKey = borderKey;
          this.cachedBorderGrad = g;
        }
        gctx.strokeStyle = this.cachedBorderGrad;
        gctx.lineWidth = 2;
        gctx.strokeRect(grp.x, layout.trackTop, grp.w, totalH);
      }

      // 繪製所屬此群組的各軌靜態微底色與分隔線
      for (let i = 0; i < layout.lanes.length; i++) {
        const lg = layout.lanes[i];
        if (lg.side !== grp.side) continue;
        const prevLane = i > 0 ? layout.lanes[i - 1] : null;
        const sameGroupAsPrev = prevLane !== null && prevLane.side === lg.side;

        if (isClassic) {
          if (lg.isScratch) {
            gctx.fillStyle = 'rgba(244, 63, 94, 0.06)';
            gctx.fillRect(lg.x, layout.trackTop, lg.width, trackHeight);
          } else if (lg.isBlueKey) {
            gctx.fillStyle = 'rgba(37, 99, 235, 0.05)';
            gctx.fillRect(lg.x, layout.trackTop, lg.width, trackHeight);
          }
        } else {
          if (lg.isScratch) {
            gctx.fillStyle = 'rgba(244, 63, 94, 0.08)';
            gctx.fillRect(lg.x, layout.trackTop, lg.width, trackHeight);
          } else if (lg.isBlueKey) {
            gctx.fillStyle = 'rgba(56, 189, 248, 0.06)';
            gctx.fillRect(lg.x, layout.trackTop, lg.width, trackHeight);
          }
        }

        const isScratchBoundary =
          isClassic && sameGroupAsPrev && (lg.isScratch || prevLane!.isScratch);
        gctx.strokeStyle = isScratchBoundary
          ? 'rgba(148, 163, 184, 0.72)'
          : isClassic
          ? 'rgba(186, 200, 218, 0.34)'
          : 'rgba(148, 163, 184, 0.14)';
        gctx.lineWidth = isScratchBoundary ? 2 : 1;
        gctx.beginPath();
        gctx.moveTo(lg.x, layout.trackTop);
        gctx.lineTo(lg.x, layout.judgeY);
        gctx.stroke();
      }

      caches.push({ key: layerKey, canvas: c, x: ox, y: oy, w: cw, h: ch });
    }

    this.staticGroupCaches = caches;
    return caches;
  }

  public spawnHitBurst(
    laneX: number,
    laneW: number,
    judgeY: number,
    grade: JudgeGrade,
    flipY = false
  ): void {
    const colors = JUDGE_COLORS[grade];
    const count = grade === 'P-GREAT' ? 12 : grade === 'GREAT' ? 8 : 5;
    const cx = laneX + laneW / 2;
    const ySign: 1 | -1 = flipY ? -1 : 1;
    for (let i = 0; i < count; i++) {
      // 控制粒子上限避免大量連打時拖慢幀率
      if (this.particles.length >= 64) {
        this.particles.shift();
      }
      const angle = -Math.PI * Math.random();
      const speed = 1.8 + Math.random() * 5.0;
      this.particles.push({
        x: cx + (Math.random() - 0.5) * laneW * 0.65,
        y: judgeY,
        vx: Math.cos(angle) * speed * (Math.random() > 0.5 ? 1 : -1) * 0.85,
        vy: (Math.sin(angle) * speed - 1.2) * ySign,
        life: 0,
        maxLife: 0.24 + Math.random() * 0.2,
        color: i % 2 === 0 ? colors.main : colors.glow,
        size: 3 + Math.random() * 3.5,
        gravityDir: ySign,
      });
    }
  }

  public computeLayout(
    width: number,
    height: number,
    layoutMode: LayoutMode,
    keyMode: KeyMode,
    hideVideo = false,
    laneWidthScale = 1.0,
    trackStyle: TrackStyle = 'touch-wide',
    scratchSide: ScratchSide = 'right',
    options?: LayoutOptions
  ): LayoutMetrics {
    const safeTop = sanitizeSafeInset(options?.safeArea?.top);
    const safeRight = sanitizeSafeInset(options?.safeArea?.right);
    const safeBottom = sanitizeSafeInset(options?.safeArea?.bottom);
    const safeLeft = sanitizeSafeInset(options?.safeArea?.left);
    const judgeOffset = clampJudgeLineOffset(options?.judgeLineOffsetPx);
    const oneHandMode: OneHandModeLike =
      options?.oneHandMode === 'left' || options?.oneHandMode === 'right'
        ? options.oneHandMode
        : 'off';

    const isPortraitPhone = width < 680 && height > width;
    const isCompactHeight = height < 520;
    const scale = Math.max(0.7, Math.min(1.4, laneWidthScale || 1.0));
    const resolvedStyle = resolveTrackStyle(trackStyle, width, height);
    const isClassic = resolvedStyle === 'bm98-classic';
    const isFoldableSquare =
      resolvedStyle === 'touch-wide' && width >= 580 && height > 0 && width / height < 1.18;
    const isPortraitMobile = isPortraitPhone || isFoldableSquare;

    const topMargin = (isCompactHeight ? 42 : 56) + safeTop;
    const bottomHud = (isCompactHeight ? 54 : 82) + safeBottom;
    const keyDeckHeight = isClassic
      ? isCompactHeight
        ? 82
        : 104
      : isFoldableSquare
      ? 92
      : isPortraitMobile
      ? 86
      : hideVideo
      ? isCompactHeight
        ? 72
        : 106
      : isCompactHeight
      ? 62
      : 86;

    const lanes: LaneGeometry[] = [];
    const groups: { x: number; w: number; side: 'left' | 'right' }[] = [];

    // iPhone / 手機直向 與 摺疊機展開方形螢幕專屬模式：
    // 顯示影片時「上 16:9 寬影片 ＋ 下置中觸控軌」；隱藏影片時軌道向上延展佔滿全高！
    if (isPortraitMobile) {
      const padLeft = safeLeft + 6;
      const padRight = safeRight + 6;
      const availW = Math.max(200, width - padLeft - padRight);
      const maxVideoH = Math.round(height * (isFoldableSquare ? 0.36 : 0.31));
      const videoH = hideVideo ? 0 : Math.min(Math.round(availW * (9 / 16)), maxVideoH);
      const videoW =
        hideVideo || !isFoldableSquare
          ? availW
          : Math.min(availW, Math.max(320, Math.round(videoH * (16 / 9))));
      const videoX = padLeft + Math.round((availW - videoW) / 2);
      const videoRect = { x: videoX, y: topMargin, w: videoW, h: videoH };
      const trackTop = hideVideo ? topMargin : topMargin + videoH + 10;
      const judgeY = Math.max(trackTop + 60, height - bottomHud - keyDeckHeight - judgeOffset);

      // 摺疊機展開採黃金寬度置中觸控軌，直向手機則依可用寬度鋪滿
      const baseTouchW = isFoldableSquare
        ? Math.max(
            260,
            Math.min(
              availW,
              Math.round(Math.min(availW * 0.84, Math.max(440, width * 0.72)) * scale)
            )
          )
        : availW;
      const oneHandFactor = oneHandMode !== 'off' ? 0.74 : 1;

      if (keyMode === '5k+s') {
        const rawTargetW = isClassic ? Math.min(availW, Math.round(264 * scale)) : baseTouchW;
        const targetW = Math.max(180, Math.round(rawTargetW * oneHandFactor));
        const scratchW = Math.round(targetW * 0.22);
        const keyW = Math.floor((targetW - scratchW) / 5);
        const totalW = scratchW + keyW * 5;
        let cursor =
          oneHandMode === 'left'
            ? padLeft
            : oneHandMode === 'right'
            ? Math.max(padLeft, width - padRight - totalW)
            : padLeft + Math.round((availW - totalW) / 2);
        const startX = cursor;
        const specs = buildSingleGroup5kSpecs(keyW, scratchW, scratchSide);
        for (const s of specs) {
          lanes.push({
            lane: s.lane,
            x: cursor,
            width: s.w,
            isScratch: s.isScratch,
            isBlueKey: s.isBlue,
            side: 'left',
          });
          cursor += s.w;
        }
        groups.push({ x: startX, w: totalW, side: 'left' });
      } else {
        const rawTargetW = isClassic ? Math.min(availW, Math.round(188 * scale)) : baseTouchW;
        const targetW = Math.max(160, Math.round(rawTargetW * oneHandFactor));
        const keyW = Math.floor(targetW / 4);
        const totalW = keyW * 4;
        let cursor =
          oneHandMode === 'left'
            ? padLeft
            : oneHandMode === 'right'
            ? Math.max(padLeft, width - padRight - totalW)
            : padLeft + Math.round((availW - totalW) / 2);
        const startX = cursor;
        for (let i = 0; i < 4; i++) {
          lanes.push({
            lane: i,
            x: cursor,
            width: keyW,
            isScratch: false,
            isBlueKey: i === 1 || i === 2,
            side: 'left',
          });
          cursor += keyW;
        }
        groups.push({ x: startX, w: totalW, side: 'left' });
      }

      return {
        lanes,
        judgeY,
        trackTop,
        keyDeckHeight,
        isPortraitMobile: true,
        isCompactHeight,
        resolvedStyle,
        scratchSide,
        videoRect,
        groups,
      };
    }

    const trackTop = topMargin;
    const judgeY = Math.max(trackTop + 60, height - bottomHud - keyDeckHeight - judgeOffset);

    // 橫向／平板／桌機隱藏影片專注模式：
    // - bm98-classic：緊湊置中（5K+S 約 234~274px），眼睛不需左右掃視
    // - touch-wide：佔滿約 82% 寬度，手指敲擊寬大超好按
    if (hideVideo) {
      if (isClassic) {
        const leftBound = Math.max(12, safeLeft + 12);
        const rightBound = Math.max(12, safeRight + 12);
        const usableW = Math.max(160, width - leftBound - rightBound);

        if (keyMode === '5k+s') {
          const maxTotal = Math.max(210, usableW);
          const rawKeyW = Math.round(Math.max(36, Math.min(42, width * 0.034)) * scale);
          const rawScratchW = Math.round(Math.max(54, Math.min(64, width * 0.052)) * scale);
          const shrink =
            rawKeyW * 5 + rawScratchW > maxTotal ? maxTotal / (rawKeyW * 5 + rawScratchW) : 1;
          const keyW = Math.floor(rawKeyW * shrink);
          const scratchW = Math.floor(rawScratchW * shrink);
          const actualW = keyW * 5 + scratchW;
          let cursor = Math.max(leftBound, leftBound + Math.round((usableW - actualW) / 2));
          const startX = cursor;
          const specs = buildSingleGroup5kSpecs(keyW, scratchW, scratchSide);
          for (const s of specs) {
            lanes.push({
              lane: s.lane,
              x: cursor,
              width: s.w,
              isScratch: s.isScratch,
              isBlueKey: s.isBlue,
              side: 'left',
            });
            cursor += s.w;
          }
          groups.push({ x: startX, w: actualW, side: 'left' });
        } else {
          const maxTotal = Math.max(160, usableW);
          const rawKeyW = Math.round(Math.max(40, Math.min(48, width * 0.038)) * scale);
          const keyW = Math.min(rawKeyW, Math.floor(maxTotal / 4));
          const actualW = keyW * 4;
          let cursor = Math.max(leftBound, leftBound + Math.round((usableW - actualW) / 2));
          const startX = cursor;
          for (let i = 0; i < 4; i++) {
            lanes.push({
              lane: i,
              x: cursor,
              width: keyW,
              isScratch: false,
              isBlueKey: i === 1 || i === 2,
              side: 'left',
            });
            cursor += keyW;
          }
          groups.push({ x: startX, w: actualW, side: 'left' });
        }
      } else {
        const baseSidePad = Math.max(24, Math.round(width * 0.055));
        const leftPad = Math.max(baseSidePad, safeLeft + 10);
        const rightPad = Math.max(baseSidePad, safeRight + 10);
        const minLeft = safeLeft + 10;
        const minRight = safeRight + 10;
        const maxUsableW = Math.max(240, width - leftPad - rightPad);
        const maxStrictW = Math.max(240, width - minLeft - minRight);
        const baseTotalW = Math.min(maxUsableW, Math.min(960, Math.round(width * 0.82)));
        const totalW = Math.max(
          Math.min(280, maxStrictW),
          Math.min(maxStrictW, Math.round(baseTotalW * scale))
        );

        if (keyMode === '5k+s') {
          const scratchW = Math.round(totalW * 0.21);
          const keyW = Math.floor((totalW - scratchW) / 5);
          const actualW = scratchW + keyW * 5;
          let cursor = minLeft + Math.round((maxStrictW - actualW) / 2);
          const startX = cursor;
          const specs = buildSingleGroup5kSpecs(keyW, scratchW, scratchSide);
          for (const s of specs) {
            lanes.push({
              lane: s.lane,
              x: cursor,
              width: s.w,
              isScratch: s.isScratch,
              isBlueKey: s.isBlue,
              side: 'left',
            });
            cursor += s.w;
          }
          groups.push({ x: startX, w: actualW, side: 'left' });
        } else {
          const keyW = Math.floor(totalW / 4);
          const actualW = keyW * 4;
          let cursor = minLeft + Math.round((maxStrictW - actualW) / 2);
          const startX = cursor;
          for (let i = 0; i < 4; i++) {
            lanes.push({
              lane: i,
              x: cursor,
              width: keyW,
              isScratch: false,
              isBlueKey: i === 1 || i === 2,
              side: 'left',
            });
            cursor += keyW;
          }
          groups.push({ x: startX, w: actualW, side: 'left' });
        }
      }
      return {
        lanes,
        judgeY,
        trackTop,
        keyDeckHeight,
        isPortraitMobile: false,
        isCompactHeight,
        resolvedStyle,
        scratchSide,
        videoRect: { x: 0, y: topMargin, w: 0, h: 0 },
        groups,
      };
    }

    if (layoutMode === 'classic-left') {
      const baseSidePad = Math.max(12, Math.round(width * 0.02));
      const leftSidePad = Math.max(baseSidePad, safeLeft + 10);
      const rightSidePad = Math.max(baseSidePad, safeRight + 10);
      const maxTrackW = Math.max(200, width - leftSidePad - rightSidePad - 190);
      const videoH = Math.max(60, height - topMargin - bottomHud);
      if (keyMode === '5k+s') {
        const rawScratchW = isClassic
          ? Math.round(Math.max(52, Math.min(62, width * 0.05)) * scale)
          : Math.round(Math.max(58, Math.min(104, width * 0.082)) * scale);
        const rawKeyW = isClassic
          ? Math.round(Math.max(34, Math.min(42, width * 0.032)) * scale)
          : Math.round(Math.max(46, Math.min(78, width * 0.058)) * scale);
        const shrink =
          rawScratchW + rawKeyW * 5 > maxTrackW ? maxTrackW / (rawScratchW + rawKeyW * 5) : 1;
        const scratchW = Math.floor(rawScratchW * shrink);
        const keyW = Math.floor(rawKeyW * shrink);
        let cursor = leftSidePad;
        const specs = buildSingleGroup5kSpecs(keyW, scratchW, scratchSide);
        for (const s of specs) {
          lanes.push({
            lane: s.lane,
            x: cursor,
            width: s.w,
            isScratch: s.isScratch,
            isBlueKey: s.isBlue,
            side: 'left',
          });
          cursor += s.w;
        }
        groups.push({ x: leftSidePad, w: cursor - leftSidePad, side: 'left' });
        const vx = cursor + 16;
        const vw = Math.max(180, width - vx - rightSidePad);
        return {
          lanes,
          judgeY,
          trackTop,
          keyDeckHeight,
          isPortraitMobile: false,
          isCompactHeight,
          resolvedStyle,
          scratchSide,
          videoRect: { x: vx, y: topMargin, w: vw, h: videoH },
          groups,
        };
      } else {
        const rawKeyW = isClassic
          ? Math.round(Math.max(38, Math.min(46, width * 0.036)) * scale)
          : Math.round(Math.max(58, Math.min(96, width * 0.078)) * scale);
        const keyW = Math.min(rawKeyW, Math.floor(maxTrackW / 4));
        let cursor = leftSidePad;
        for (let i = 0; i < 4; i++) {
          lanes.push({
            lane: i,
            x: cursor,
            width: keyW,
            isScratch: false,
            isBlueKey: i === 1 || i === 2,
            side: 'left',
          });
          cursor += keyW;
        }
        groups.push({ x: leftSidePad, w: cursor - leftSidePad, side: 'left' });
        const vx = cursor + 16;
        const vw = Math.max(180, width - vx - rightSidePad);
        return {
          lanes,
          judgeY,
          trackTop,
          keyDeckHeight,
          isPortraitMobile: false,
          isCompactHeight,
          resolvedStyle,
          scratchSide,
          videoRect: { x: vx, y: topMargin, w: vw, h: videoH },
          groups,
        };
      }
    } else {
      // split-center：左右兩側軌道，正中央寬敞大螢幕播影片（支援 bm98-classic 緊湊窄軌與 touch-wide 寬鍵）
      const baseEdgePad = Math.max(10, Math.round(width * 0.015));
      const leftEdgePad = Math.max(baseEdgePad, safeLeft + 10);
      const rightEdgePad = Math.max(baseEdgePad, safeRight + 10);
      const maxOneSideW = Math.max(
        100,
        Math.floor((width - leftEdgePad - rightEdgePad - 190) / 2)
      );
      const videoH = Math.max(60, height - topMargin - bottomHud);

      if (keyMode === '5k+s') {
        const rawScratchW = isClassic
          ? Math.round(Math.max(50, Math.min(60, width * 0.048)) * scale)
          : Math.round(Math.max(56, Math.min(94, width * 0.074)) * scale);
        const rawKeyW = isClassic
          ? Math.round(Math.max(34, Math.min(42, width * 0.032)) * scale)
          : Math.round(Math.max(48, Math.min(76, width * 0.062)) * scale);
        const shrink =
          rawScratchW + rawKeyW * 2 > maxOneSideW
            ? maxOneSideW / (rawScratchW + rawKeyW * 2)
            : 1;
        const scratchW = Math.floor(rawScratchW * shrink);
        const keyW = Math.floor(rawKeyW * shrink);

        if (scratchSide === 'right') {
          // 經典 BM98 右轉盤對稱分組：左側 [K1, K2, K3]，右側 [K4, K5, Scratch]
          const rightGroupW = keyW * 2 + scratchW;
          const leftKeyW = isClassic ? keyW : Math.round(rightGroupW / 3);
          const leftGroupW = leftKeyW * 3;

          let lx = leftEdgePad;
          const leftSpecs: LaneColumnSpec[] = [
            { lane: 1, w: leftKeyW, isScratch: false, isBlue: false },
            { lane: 2, w: leftKeyW, isScratch: false, isBlue: true },
            { lane: 3, w: leftKeyW, isScratch: false, isBlue: false },
          ];
          for (const s of leftSpecs) {
            lanes.push({
              lane: s.lane,
              x: lx,
              width: s.w,
              isScratch: s.isScratch,
              isBlueKey: s.isBlue,
              side: 'left',
            });
            lx += s.w;
          }
          groups.push({ x: leftEdgePad, w: leftGroupW, side: 'left' });

          const rxStart = width - rightEdgePad - rightGroupW;
          let rx = rxStart;
          const rightSpecs: LaneColumnSpec[] = [
            { lane: 4, w: keyW, isScratch: false, isBlue: true },
            { lane: 5, w: keyW, isScratch: false, isBlue: false },
            { lane: 0, w: scratchW, isScratch: true, isBlue: false },
          ];
          for (const s of rightSpecs) {
            lanes.push({
              lane: s.lane,
              x: rx,
              width: s.w,
              isScratch: s.isScratch,
              isBlueKey: s.isBlue,
              side: 'right',
            });
            rx += s.w;
          }
          groups.push({ x: rxStart, w: rightGroupW, side: 'right' });

          const vx = leftEdgePad + leftGroupW + 12;
          const vw = Math.max(160, rxStart - 12 - vx);
          return {
            lanes,
            judgeY,
            trackTop,
            keyDeckHeight,
            isPortraitMobile: false,
            isCompactHeight,
            resolvedStyle,
            scratchSide,
            videoRect: { x: vx, y: topMargin, w: vw, h: videoH },
            groups,
          };
        }

        // IIDX 左轉盤分組：左側 [Scratch, K1, K2]，右側 [K3, K4, K5]
        let lx = leftEdgePad;
        const leftSpecs: LaneColumnSpec[] = [
          { lane: 0, w: scratchW, isScratch: true, isBlue: false },
          { lane: 1, w: keyW, isScratch: false, isBlue: false },
          { lane: 2, w: keyW, isScratch: false, isBlue: true },
        ];
        for (const s of leftSpecs) {
          lanes.push({
            lane: s.lane,
            x: lx,
            width: s.w,
            isScratch: s.isScratch,
            isBlueKey: s.isBlue,
            side: 'left',
          });
          lx += s.w;
        }
        const leftGroupW = lx - leftEdgePad;
        groups.push({ x: leftEdgePad, w: leftGroupW, side: 'left' });

        const rightKeyW = isClassic ? keyW : Math.round(leftGroupW / 3);
        const rightGroupW = rightKeyW * 3;
        const rxStart = width - rightEdgePad - rightGroupW;
        let rx = rxStart;
        const rightSpecs = [
          { lane: 3, isBlue: false },
          { lane: 4, isBlue: true },
          { lane: 5, isBlue: false },
        ];
        for (const s of rightSpecs) {
          lanes.push({
            lane: s.lane,
            x: rx,
            width: rightKeyW,
            isScratch: false,
            isBlueKey: s.isBlue,
            side: 'right',
          });
          rx += rightKeyW;
        }
        groups.push({ x: rxStart, w: rightGroupW, side: 'right' });

        const vx = leftEdgePad + leftGroupW + 12;
        const vw = Math.max(160, rxStart - 12 - vx);
        return {
          lanes,
          judgeY,
          trackTop,
          keyDeckHeight,
          isPortraitMobile: false,
          isCompactHeight,
          resolvedStyle,
          scratchSide,
          videoRect: { x: vx, y: topMargin, w: vw, h: videoH },
          groups,
        };
      } else {
        // 4K 對稱模式：左側 K1 + K2，右側 K3 + K4
        const rawKeyW = isClassic
          ? Math.round(Math.max(38, Math.min(46, width * 0.036)) * scale)
          : Math.round(Math.max(62, Math.min(98, width * 0.088)) * scale);
        const keyW = Math.min(rawKeyW, Math.floor(maxOneSideW / 2));
        const groupW = keyW * 2;

        lanes.push(
          {
            lane: 0,
            x: leftEdgePad,
            width: keyW,
            isScratch: false,
            isBlueKey: false,
            side: 'left',
          },
          {
            lane: 1,
            x: leftEdgePad + keyW,
            width: keyW,
            isScratch: false,
            isBlueKey: true,
            side: 'left',
          }
        );
        groups.push({ x: leftEdgePad, w: groupW, side: 'left' });

        const rxStart = width - rightEdgePad - groupW;
        lanes.push(
          { lane: 2, x: rxStart, width: keyW, isScratch: false, isBlueKey: true, side: 'right' },
          {
            lane: 3,
            x: rxStart + keyW,
            width: keyW,
            isScratch: false,
            isBlueKey: false,
            side: 'right',
          }
        );
        groups.push({ x: rxStart, w: groupW, side: 'right' });

        const vx = leftEdgePad + groupW + 12;
        const vw = Math.max(160, rxStart - 12 - vx);
        return {
          lanes,
          judgeY,
          trackTop,
          keyDeckHeight,
          isPortraitMobile: false,
          isCompactHeight,
          resolvedStyle,
          scratchSide,
          videoRect: { x: vx, y: topMargin, w: vw, h: videoH },
          groups,
        };
      }
    }
  }

  public render(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    engine: GameEngine,
    settings: PlayerSettings,
    songTimeMs: number,
    visualNowMs: number,
    dtSec: number,
    extras?: RenderExtras
  ): LayoutMetrics {
    const partyMode: PartyMode = extras?.partyMode ?? settings.partyMode ?? 'solo';
    const sizeChanged = width !== this.lastCanvasW || height !== this.lastCanvasH;
    this.lastCanvasW = width;
    this.lastCanvasH = height;

    if (partyMode === 'versus-split') {
      ctx.clearRect(0, 0, width, height);
      this.forceFullClear = true;
      return this.renderVersusSplit(
        ctx,
        width,
        height,
        engine,
        extras?.versusEngine ?? engine,
        settings,
        songTimeMs,
        visualNowMs,
        dtSec,
        extras
      );
    }
    if (partyMode === 'tabletop-180') {
      ctx.clearRect(0, 0, width, height);
      this.forceFullClear = true;
      return this.renderTabletop180(
        ctx,
        width,
        height,
        engine,
        extras?.versusEngine ?? engine,
        settings,
        songTimeMs,
        visualNowMs,
        dtSec,
        extras
      );
    }

    const mobileSettings = settings as MobileCanvasSettings;
    const { layout, laneMap } = this.getCachedLayout(
      width,
      height,
      settings.layoutMode,
      engine.chart.keyMode,
      settings.hideVideo,
      settings.laneWidthScale,
      settings.trackStyle,
      settings.scratchSide,
      {
        safeArea: extras?.safeArea,
        judgeLineOffsetPx: mobileSettings.judgeLineOffsetPx,
        oneHandMode: mobileSettings.oneHandMode,
      }
    );

    const crossOrigins = extras?.crossOrigins;
    const enableBridge = Boolean(
      crossOrigins &&
        crossOrigins.size > 0 &&
        settings.mvBridgeEnabled &&
        !settings.hideVideo &&
        !layout.isPortraitMobile &&
        settings.layoutMode === 'split-center'
    );

    const dropState = extras?.dropState ?? null;
    const dropVisualActive = Boolean(
      dropState?.enabled && (dropState.phase !== 'idle' || dropState.burst)
    );

    // 髒矩形局部清除：僅清上一幀實際繪製過的區域，跳過中央 80%+ 空白影片區
    if (
      this.forceFullClear ||
      sizeChanged ||
      enableBridge ||
      dropVisualActive ||
      this.prevDirtyRects.length === 0
    ) {
      ctx.clearRect(0, 0, width, height);
      this.forceFullClear = false;
    } else {
      for (let i = 0; i < this.prevDirtyRects.length; i++) {
        const r = this.prevDirtyRects[i];
        ctx.clearRect(r.x, r.y, r.w, r.h);
      }
    }
    this.curDirtyRects.length = 0;

    const isClassic = layout.resolvedStyle === 'bm98-classic';

    // 偵測新判定事件以觸發火花特效
    if (engine.lastJudge && engine.lastJudge.timestampMs !== this.lastJudgeId) {
      this.lastJudgeId = engine.lastJudge.timestampMs;
      const lg = laneMap.get(engine.lastJudge.lane);
      if (lg && engine.lastJudge.grade !== 'POOR') {
        this.spawnHitBurst(lg.x, lg.width, layout.judgeY, engine.lastJudge.grade);
      }
    }

    const chronoState: ChronoState = extras?.chronoState ?? 'normal';
    const isOverclock = chronoState === 'overclock';

    // 下落速度：pixels per ms（預設依軌道高度正規化為恆定視讀時間，避免直橫向切換速度暴衝）
    const trackHeight = Math.max(40, layout.judgeY - layout.trackTop);
    const pxPerMs = computePxPerMs(
      trackHeight,
      settings.hiSpeed,
      mobileSettings.normalizeHiSpeed,
      0.28
    );

    // 登記本幀軌道群組髒矩形（含外框與 Chrono-Warp 金焰火花外擴空間）
    const grpTotalH = trackHeight + layout.keyDeckHeight;
    for (let gi = 0; gi < layout.groups.length; gi++) {
      const grp = layout.groups[gi];
      this.addDirtyRect(grp.x - 16, layout.trackTop - 12, grp.w + 32, grpTotalH + 26, width, height);
    }

    // 1. 繪製軌道靜態背板、外框與分隔線（優先使用離屏快取貼圖，每組僅 1 次 drawImage）
    const staticCaches = this.ensureStaticGroupCaches(layout, settings.laneOpacity, isClassic);
    if (staticCaches) {
      for (let gi = 0; gi < staticCaches.length; gi++) {
        const sc = staticCaches[gi];
        ctx.drawImage(sc.canvas, sc.x, sc.y);
      }
    } else {
      for (const grp of layout.groups) {
        if (isClassic) {
          ctx.fillStyle = `rgba(2, 4, 8, ${Math.max(0.92, settings.laneOpacity)})`;
          ctx.fillRect(grp.x, layout.trackTop, grp.w, grpTotalH);
          ctx.strokeStyle = '#94a3b8';
          ctx.lineWidth = 2;
          ctx.strokeRect(grp.x, layout.trackTop, grp.w, grpTotalH);
          ctx.strokeStyle = '#334155';
          ctx.lineWidth = 1;
          ctx.strokeRect(grp.x + 2, layout.trackTop + 2, grp.w - 4, grpTotalH - 4);
        } else {
          ctx.fillStyle = `rgba(5, 8, 18, ${settings.laneOpacity})`;
          ctx.fillRect(grp.x, layout.trackTop, grp.w, grpTotalH);
          const borderBottom = layout.judgeY + layout.keyDeckHeight;
          const borderKey = `${layout.trackTop}:${borderBottom}`;
          if (this.cachedBorderGradKey !== borderKey || !this.cachedBorderGrad) {
            const g = ctx.createLinearGradient(0, layout.trackTop, 0, borderBottom);
            g.addColorStop(0, 'rgba(34, 211, 238, 0.25)');
            g.addColorStop(0.75, 'rgba(56, 189, 248, 0.8)');
            g.addColorStop(1, 'rgba(244, 63, 94, 0.85)');
            this.cachedBorderGradKey = borderKey;
            this.cachedBorderGrad = g;
          }
          ctx.strokeStyle = this.cachedBorderGrad;
          ctx.lineWidth = 2;
          ctx.strokeRect(grp.x, layout.trackTop, grp.w, grpTotalH);
        }
      }
    }

    // 2. 繪製按下時的光柱 (Key Beam)；若無離屏快取則一併補畫軌道分隔線
    for (let i = 0; i < layout.lanes.length; i++) {
      const lg = layout.lanes[i];
      if (!staticCaches) {
        const prevLane = i > 0 ? layout.lanes[i - 1] : null;
        const sameGroupAsPrev = prevLane !== null && prevLane.side === lg.side;
        if (isClassic) {
          if (lg.isScratch) {
            ctx.fillStyle = 'rgba(244, 63, 94, 0.06)';
            ctx.fillRect(lg.x, layout.trackTop, lg.width, trackHeight);
          } else if (lg.isBlueKey) {
            ctx.fillStyle = 'rgba(37, 99, 235, 0.05)';
            ctx.fillRect(lg.x, layout.trackTop, lg.width, trackHeight);
          }
        } else {
          if (lg.isScratch) {
            ctx.fillStyle = 'rgba(244, 63, 94, 0.08)';
            ctx.fillRect(lg.x, layout.trackTop, lg.width, trackHeight);
          } else if (lg.isBlueKey) {
            ctx.fillStyle = 'rgba(56, 189, 248, 0.06)';
            ctx.fillRect(lg.x, layout.trackTop, lg.width, trackHeight);
          }
        }
        const isScratchBoundary =
          isClassic && sameGroupAsPrev && (lg.isScratch || prevLane!.isScratch);
        ctx.strokeStyle = isScratchBoundary
          ? 'rgba(148, 163, 184, 0.72)'
          : isClassic
          ? 'rgba(186, 200, 218, 0.34)'
          : 'rgba(148, 163, 184, 0.14)';
        ctx.lineWidth = isScratchBoundary ? 2 : 1;
        ctx.beginPath();
        ctx.moveTo(lg.x, layout.trackTop);
        ctx.lineTo(lg.x, layout.judgeY);
        ctx.stroke();
      }

      // 按鍵光柱 (Key Beam：3 段純色透明度疊層，零每幀 createLinearGradient 分配)
      const isDown = engine.lanePressed[lg.lane];
      const sinceFlash = visualNowMs - engine.laneFlashTime[lg.lane];
      const beamAlpha = isDown ? 0.52 : Math.max(0, 0.4 * (1 - sinceFlash / 140));

      if (beamAlpha > 0.01) {
        const beamH = Math.min(trackHeight, isClassic ? 210 : 260);
        const rgb = lg.isScratch
          ? '244, 63, 94'
          : lg.isBlueKey
          ? '56, 189, 248'
          : '226, 232, 240';
        const baseA = lg.isScratch || lg.isBlueKey ? beamAlpha : beamAlpha * 0.88;
        const bx = lg.x + 1;
        const bw = lg.width - 2;
        const seg1 = Math.round(beamH * 0.34);
        const seg2 = Math.round(beamH * 0.68);
        ctx.fillStyle = `rgba(${rgb}, ${(baseA * 0.22).toFixed(3)})`;
        ctx.fillRect(bx, layout.judgeY - beamH, bw, beamH - seg2);
        ctx.fillStyle = `rgba(${rgb}, ${(baseA * 0.54).toFixed(3)})`;
        ctx.fillRect(bx, layout.judgeY - seg2, bw, seg2 - seg1);
        ctx.fillStyle = `rgba(${rgb}, ${baseA.toFixed(3)})`;
        ctx.fillRect(bx, layout.judgeY - seg1, bw, seg1);
      }
    }

    // 3. 繪製小節線（Measure Bar Lines — 合併為最多 2 次 stroke）
    this.drawBeatLines(ctx, layout, engine, songTimeMs, pxPerMs);

    // 4. 繪製判定線（零 shadowBlur 高速繪製）
    for (const grp of layout.groups) {
      if (isClassic && chronoState === 'normal') {
        // 經典 BM98 招牌電光藍＋細白雙層判定條
        ctx.fillStyle = 'rgba(37, 99, 235, 0.38)';
        ctx.fillRect(grp.x + 2, layout.judgeY - 5, grp.w - 4, 10);
        ctx.fillStyle = '#2563eb';
        ctx.fillRect(grp.x + 2, layout.judgeY - 3, grp.w - 4, 6);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(grp.x + 2, layout.judgeY - 2, grp.w - 4, 3);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(grp.x + 2, layout.judgeY - 1, grp.w - 4, 1);
      } else {
        ctx.fillStyle =
          chronoState === 'bullet'
            ? 'rgba(56, 189, 248, 0.34)'
            : isOverclock
            ? 'rgba(250, 204, 21, 0.34)'
            : 'rgba(244, 63, 94, 0.28)';
        ctx.fillRect(grp.x + 1, layout.judgeY - 7, grp.w - 2, 14);
        ctx.fillStyle =
          chronoState === 'bullet' ? '#38bdf8' : isOverclock ? '#f59e0b' : '#fb7185';
        ctx.fillRect(grp.x + 1, layout.judgeY - 3, grp.w - 2, 6);
        ctx.fillStyle = '#fff1f2';
        ctx.fillRect(grp.x + 2, layout.judgeY - 1, grp.w - 4, 2);
      }
    }

    const bridgeNotes: RuntimeNote[] = [];

    // 5. 繪製音符（包含長押尾帶與單鍵；完全避免每顆建立 Gradient 與 shadowBlur）
    ctx.save();
    ctx.beginPath();
    for (const grp of layout.groups) {
      ctx.rect(grp.x, layout.trackTop, grp.w, trackHeight + 16);
    }
    ctx.clip();

    const noteH = isClassic ? 8 : settings.hideVideo ? 18 : 15;
    // 二分搜尋定位可見視窗起始索引（往前多留 3.5 秒確保長押尾帶不被截斷），超出畫面頂端立刻跳出
    const allNotes = engine.notes;
    const minSearchMs = songTimeMs - 3500;
    const maxVisibleMs = songTimeMs + (trackHeight + 60) / pxPerMs;
    let lo = 0;
    let hi = allNotes.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (allNotes[mid].timeMs < minSearchMs) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }

    for (let ni = lo; ni < allNotes.length; ni++) {
      const note = allNotes[ni];
      if (note.timeMs > maxVisibleMs) break;
      if (note.state === 'hit') continue;
      const lg = laneMap.get(note.lane);
      if (!lg) continue;

      const isLong = Boolean(note.endTimeMs && note.endTimeMs > note.timeMs);
      if (enableBridge && !isLong && crossOrigins!.has(note.id)) {
        const headY = layout.judgeY - (note.timeMs - songTimeMs) * pxPerMs;
        if (headY >= layout.trackTop - 36 && headY <= layout.judgeY + 80) {
          bridgeNotes.push(note);
        }
        continue;
      }

      const headY = layout.judgeY - (note.timeMs - songTimeMs) * pxPerMs;
      const tailY = note.endTimeMs
        ? layout.judgeY - (note.endTimeMs - songTimeMs) * pxPerMs
        : headY;

      if (tailY < layout.trackTop - 30 && headY < layout.trackTop - 30) continue;
      if (headY > layout.judgeY + 80 && tailY > layout.judgeY + 80) continue;

      const drawHeadY = note.state === 'holding' ? layout.judgeY : headY;
      const isMissed = note.state === 'missed';
      const isChargeNote = Boolean(dropState?.enabled && dropState.chargeNoteIds.has(note.id));
      const isDropHitNote = Boolean(dropState?.enabled && note.isDropHit);

      // 巨型「一拍炸場｜DROP HIT」音符：橫跨所屬軌道群組光條 + 實際目標軌實心箭頭（跟隨 Mod 重排後的真實軌道）
      if (isDropHitNote) {
        const hostGroup = layout.groups.find((g) => g.side === lg.side) ?? layout.groups[0];
        const isMaxReady = Boolean(dropState?.activeDrop?.isMax);
        const dropH = isClassic ? 16 : 22;
        const dy = drawHeadY - dropH / 2;

        if (isMissed) ctx.globalAlpha = 0.4;
        if (hostGroup) {
          ctx.fillStyle = isMaxReady ? 'rgba(250, 204, 21, 0.28)' : 'rgba(56, 189, 248, 0.24)';
          ctx.fillRect(hostGroup.x + 2, dy - 4, hostGroup.w - 4, dropH + 8);
          ctx.fillStyle = isMaxReady ? '#facc15' : '#38bdf8';
          ctx.fillRect(hostGroup.x + 2, drawHeadY - 2, hostGroup.w - 4, 4);
        }

        // 目標軌道主體與實心向下箭頭（明確指示玩家實際要按的那一軌）
        const inset = 2;
        const nx = lg.x + inset;
        const nw = lg.width - inset * 2;
        ctx.fillStyle = isMaxReady ? '#fef08a' : '#e0f2fe';
        ctx.fillRect(nx, dy, nw, dropH);
        ctx.fillStyle = isMaxReady ? '#f59e0b' : '#0284c7';
        ctx.fillRect(nx + 2, dy + 3, Math.max(4, nw - 4), dropH - 6);

        // 實心箭頭指向判定線
        const cx = lg.x + lg.width / 2;
        const arrowW = Math.min(16, Math.max(8, nw * 0.34));
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(cx - arrowW, dy + 4);
        ctx.lineTo(cx + arrowW, dy + 4);
        ctx.lineTo(cx, dy + dropH - 3);
        ctx.closePath();
        ctx.fill();

        if (isMissed) ctx.globalAlpha = 1;
        continue;
      }

      // 長押本體光帶（使用雙層純色取代每顆 Gradient）
      if (isLong) {
        const bodyTop = Math.min(tailY, drawHeadY);
        const bodyHeight = Math.max(4, drawHeadY - bodyTop);
        const pad = isClassic ? (lg.isScratch ? 7 : 5) : lg.isScratch ? 8 : 7;

        ctx.fillStyle = isMissed
          ? 'rgba(100,116,139,0.4)'
          : lg.isScratch
          ? 'rgba(244, 63, 94, 0.72)'
          : lg.isBlueKey
          ? isClassic
            ? 'rgba(37, 99, 235, 0.78)'
            : 'rgba(14, 165, 233, 0.72)'
          : 'rgba(203, 213, 225, 0.72)';
        ctx.fillRect(lg.x + pad, bodyTop, lg.width - pad * 2, bodyHeight);

        // 中央亮芯
        ctx.fillStyle = isMissed
          ? 'rgba(148,163,184,0.45)'
          : lg.isScratch
          ? 'rgba(253, 164, 175, 0.9)'
          : lg.isBlueKey
          ? 'rgba(125, 211, 252, 0.92)'
          : 'rgba(255, 255, 255, 0.92)';
        ctx.fillRect(
          lg.x + pad + (isClassic ? 2 : 4),
          bodyTop,
          Math.max(2, lg.width - (pad + (isClassic ? 2 : 4)) * 2),
          bodyHeight
        );

        // 長押尾端帽蓋
        ctx.fillStyle = lg.isScratch ? '#fda4af' : lg.isBlueKey ? '#7dd3fc' : '#ffffff';
        ctx.fillRect(lg.x + pad - 1, bodyTop - 3, lg.width - (pad - 1) * 2, isClassic ? 4 : 5);
      }

      // 單鍵 / 長押起點頭塊（零 shadowBlur 高速立體條）
      const inset = isClassic ? 2 : 3;
      const nx = lg.x + inset;
      const nw = lg.width - inset * 2;
      const ny = drawHeadY - noteH / 2;

      if (isMissed) ctx.globalAlpha = 0.4;

      if (isClassic) {
        // 經典 BM98 薄型金屬三段高反差音符條（頂高光 / 中主色 / 底陰影；蓄力段短音改耀眼金色）
        if (isChargeNote && !isMissed) {
          ctx.fillStyle = '#fef9c3';
          ctx.fillRect(nx, ny, nw, 2);
          ctx.fillStyle = '#facc15';
          ctx.fillRect(nx, ny + 2, nw, noteH - 4);
          ctx.fillStyle = '#b45309';
          ctx.fillRect(nx, ny + noteH - 2, nw, 2);
        } else if (lg.isScratch) {
          ctx.fillStyle = '#fda4af';
          ctx.fillRect(nx, ny, nw, 2);
          ctx.fillStyle = '#e11d48';
          ctx.fillRect(nx, ny + 2, nw, noteH - 4);
          ctx.fillStyle = '#881337';
          ctx.fillRect(nx, ny + noteH - 2, nw, 2);
        } else if (lg.isBlueKey) {
          ctx.fillStyle = '#7dd3fc';
          ctx.fillRect(nx, ny, nw, 2);
          ctx.fillStyle = '#2563eb';
          ctx.fillRect(nx, ny + 2, nw, noteH - 4);
          ctx.fillStyle = '#1e3a8a';
          ctx.fillRect(nx, ny + noteH - 2, nw, 2);
        } else {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(nx, ny, nw, 2);
          ctx.fillStyle = '#cbd5e1';
          ctx.fillRect(nx, ny + 2, nw, noteH - 4);
          ctx.fillStyle = '#475569';
          ctx.fillRect(nx, ny + noteH - 2, nw, 2);
        }
        // 俐落 1px 內框增加密集連打區隔度
        ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.fillRect(nx + 2, ny + 1, Math.max(2, nw - 4), 1);
      } else {
        if (isChargeNote && !isMissed) {
          ctx.fillStyle = 'rgba(250, 204, 21, 0.34)';
          ctx.fillRect(nx - 2, ny - 2, nw + 4, noteH + 4);
          ctx.fillStyle = '#facc15';
          ctx.fillRect(nx, ny, nw, noteH);
          ctx.fillStyle = '#b45309';
          ctx.fillRect(nx, ny + noteH - 4, nw, 4);
        } else if (lg.isScratch) {
          ctx.fillStyle = 'rgba(244, 63, 94, 0.25)';
          ctx.fillRect(nx - 2, ny - 2, nw + 4, noteH + 4);
          ctx.fillStyle = '#f43f5e';
          ctx.fillRect(nx, ny, nw, noteH);
          ctx.fillStyle = '#9f1239';
          ctx.fillRect(nx, ny + noteH - 4, nw, 4);
        } else if (lg.isBlueKey) {
          ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
          ctx.fillRect(nx - 1, ny - 2, nw + 2, noteH + 4);
          ctx.fillStyle = '#0ea5e9';
          ctx.fillRect(nx, ny, nw, noteH);
          ctx.fillStyle = '#0369a1';
          ctx.fillRect(nx, ny + noteH - 4, nw, 4);
        } else {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
          ctx.fillRect(nx - 1, ny - 2, nw + 2, noteH + 4);
          ctx.fillStyle = '#e2e8f0';
          ctx.fillRect(nx, ny, nw, noteH);
          ctx.fillStyle = '#94a3b8';
          ctx.fillRect(nx, ny + noteH - 4, nw, 4);
        }
        // 高光內飾條
        ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.fillRect(nx + 3, ny + 2, nw - 6, 3);
      }

      // 超頻暴走狀態於音符疊加金焰光暈與熾焰頂邊
      if (isOverclock && !isMissed) {
        ctx.fillStyle = 'rgba(250, 204, 21, 0.34)';
        ctx.fillRect(nx - 2, ny - 4, nw + 4, noteH + 6);
        ctx.fillStyle = '#facc15';
        ctx.fillRect(nx, ny - 1, nw, 3);
      }

      if (isMissed) ctx.globalAlpha = 1;
    }
    ctx.restore();

    // 5a. BM98 Sudden+ 上方軌道簾幕遮罩（於音符之後、立交橋與判定文字之前繪製，呈現音符自閘門下方滑出效果）
    const suddenRatio = clampSuddenPlusRatio(settings.suddenPlusRatio);
    if (suddenRatio > 0) {
      const effApproachMs = computeEffectiveApproachMs(
        trackHeight,
        settings.hiSpeed,
        mobileSettings.normalizeHiSpeed,
        suddenRatio
      );
      this.drawSuddenPlusCurtain(
        ctx,
        layout.groups,
        layout.trackTop,
        trackHeight,
        suddenRatio,
        effApproachMs,
        isClassic
      );
    }

    // 5b. 繪製「MV 破牆立交橋」跨螢幕飛越音符（跳過軌道 clip()，於中央 MV 上方繪製金色音符與 4 段霓虹殘影）
    if (bridgeNotes.length > 0 && crossOrigins) {
      this.drawCrossBridgeNotes(
        ctx,
        bridgeNotes,
        crossOrigins,
        laneMap,
        layout,
        width,
        songTimeMs,
        pxPerMs,
        noteH
      );
    }

    // 5c. 繪製時間扭曲（子彈時間冰藍光框 / 超頻暴走金焰特效）
    if (chronoState !== 'normal') {
      this.drawChronoTrackEffects(
        ctx,
        layout.groups,
        layout.trackTop,
        trackHeight + layout.keyDeckHeight,
        chronoState,
        extras?.chronoEnergy,
        visualNowMs
      );
    }

    // 5d. 「一拍炸場｜DROP HIT」蓄力外圈、留白收束光環、引爆放射波與四拍彩色尾焰
    if (dropState?.enabled && (dropState.phase !== 'idle' || dropState.burst)) {
      this.drawDropHitEffects(ctx, layout, laneMap, dropState, width, height);
    }

    // 6. 繪製底部街機按鍵盤與旋轉黑膠轉盤底座
    if (isClassic) {
      this.drawClassicBm98KeyDeck(ctx, layout, engine, settings.keyBindings, visualNowMs);
    } else {
      this.drawKeyDeck(ctx, layout, engine, visualNowMs);
    }

    // 7. 更新與繪製命中爆發粒子（同步紀錄粒子包圍盒至髒矩形）
    this.updateAndDrawParticles(ctx, dtSec, width, height);

    // 8. 繪製判定大字、Combo 與 FAST/SLOW 提示
    this.drawJudgeFeedback(ctx, layout, engine, settings, visualNowMs, width, height);

    // 9. 2P 協力模式左右分工標記
    if (partyMode === 'coop-2p') {
      this.drawCoopSideBadges(ctx, layout);
    }

    // 9b. AUTO-SCRATCH 自動轉盤標記（於轉盤軌頂部與判定線旁顯示）
    if (engine.autoScratch && engine.chart.keyMode === '5k+s') {
      this.drawAutoScratchIndicator(ctx, layout, suddenRatio);
    }

    // 10. 幽靈戰書即時分差（領先綠 / 落後紅）
    if (extras?.ghostDiff) {
      this.drawGhostDiffBadge(ctx, layout, settings, extras.ghostDiff, width, height);
    }

    // 交換雙緩衝髒矩形陣列（零配置）
    const tmp = this.prevDirtyRects;
    this.prevDirtyRects = this.curDirtyRects;
    this.curDirtyRects = tmp;

    return layout;
  }

  private drawBeatLines(
    ctx: CanvasRenderingContext2D,
    layout: LayoutMetrics,
    engine: GameEngine,
    songTimeMs: number,
    pxPerMs: number
  ): void {
    const bpm = engine.chart.bpm || 128;
    const beatMs = 60_000 / bpm;
    const visibleMs = (layout.judgeY - layout.trackTop) / pxPerMs + 200;
    const startBeat = Math.max(0, Math.floor((songTimeMs - 100) / beatMs));
    const endBeat = Math.ceil((songTimeMs + visibleMs) / beatMs);

    // 合併所有小節線與普通拍線，最多只需 2 次 stroke() Draw Call
    const isClassic = layout.resolvedStyle === 'bm98-classic';
    let hasMeasure = false;
    let hasBeat = false;

    ctx.beginPath();
    for (let b = startBeat; b <= endBeat; b++) {
      if (b % 4 !== 0) continue;
      const y = layout.judgeY - (b * beatMs - songTimeMs) * pxPerMs;
      if (y < layout.trackTop || y > layout.judgeY) continue;
      hasMeasure = true;
      for (const grp of layout.groups) {
        ctx.moveTo(grp.x + 1, y);
        ctx.lineTo(grp.x + grp.w - 1, y);
      }
    }
    if (hasMeasure) {
      ctx.strokeStyle = isClassic ? 'rgba(186, 200, 218, 0.42)' : 'rgba(148, 163, 184, 0.36)';
      ctx.lineWidth = isClassic ? 1.2 : 1.5;
      ctx.stroke();
    }

    ctx.beginPath();
    for (let b = startBeat; b <= endBeat; b++) {
      if (b % 4 === 0) continue;
      const y = layout.judgeY - (b * beatMs - songTimeMs) * pxPerMs;
      if (y < layout.trackTop || y > layout.judgeY) continue;
      hasBeat = true;
      for (const grp of layout.groups) {
        ctx.moveTo(grp.x + 1, y);
        ctx.lineTo(grp.x + grp.w - 1, y);
      }
    }
    if (hasBeat) {
      ctx.strokeStyle = isClassic ? 'rgba(148, 163, 184, 0.08)' : 'rgba(148, 163, 184, 0.1)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  /**
   * 經典 BM98 K3.3x 復古街機琴鍵盤面（零 shadowBlur 高速繪製）：
   * - 銀灰金屬機台面板外殼
   * - 5K+S 錯位 3 白下 / 2 黑上立體街機琴鍵（4K 採外白下 / 內黑上輕微錯位）
   * - 高對比金屬銀邊＋電藍環黑膠轉盤
   * - 底部經典藍色迷你 LED 等化器＋推桿飾板
   */
  private drawClassicBm98KeyDeck(
    ctx: CanvasRenderingContext2D,
    layout: LayoutMetrics,
    engine: GameEngine,
    bindings: KeyBindings,
    visualNowMs: number
  ): void {
    const deckTop = layout.judgeY + 3;
    const deckH = layout.keyDeckHeight - 5;
    const eqH = Math.min(22, Math.max(15, Math.round(deckH * 0.23)));
    const mainH = Math.max(36, deckH - eqH - 4);
    const labels =
      engine.chart.keyMode === '5k+s'
        ? bindings['5k+s'].lanes.map(formatKeyCode)
        : bindings['4k'].lanes.map(formatKeyCode);

    // 1. 每個群組底部的銀灰街機機台面板 + 迷你 EQ 飾板（快取漸層零每幀分配）
    const panelKey = `${deckTop}:${deckH}`;
    if (this.cachedPanelGradKey !== panelKey || !this.cachedPanelGrad) {
      const pg = ctx.createLinearGradient(0, deckTop, 0, deckTop + deckH);
      pg.addColorStop(0, '#cbd5e1');
      pg.addColorStop(0.18, '#94a3b8');
      pg.addColorStop(0.72, '#64748b');
      pg.addColorStop(1, '#334155');
      this.cachedPanelGradKey = panelKey;
      this.cachedPanelGrad = pg;
    }

    for (const grp of layout.groups) {
      const gx = grp.x + 2;
      const gw = grp.w - 4;
      ctx.fillStyle = this.cachedPanelGrad;
      ctx.fillRect(gx, deckTop, gw, deckH);

      // 機殼頂高光與暗槽邊
      ctx.fillStyle = '#f1f5f9';
      ctx.fillRect(gx, deckTop, gw, 2);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(gx, deckTop + mainH + 1, gw, 2);

      // 底部迷你藍色 EQ 等化器與小推桿裝飾條
      const eqTop = deckTop + mainH + 4;
      const eqInnerH = Math.max(8, eqH - 2);
      ctx.fillStyle = '#050b18';
      ctx.fillRect(gx + 3, eqTop, gw - 6, eqInnerH);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1;
      ctx.strokeRect(gx + 3, eqTop, gw - 6, eqInnerH);

      // EQ 藍格動態燈柱（依據目前連擊與時間微微律動）
      const eqCols = Math.max(6, Math.min(14, Math.floor((gw - 12) / 14)));
      const cellW = (gw - 12) / eqCols;
      const activeBoost = engine.lanePressed.some(Boolean) ? 0.28 : 0;
      const ledH = Math.max(4, eqInnerH - 6);
      for (let c = 0; c < eqCols; c++) {
        const wave =
          0.35 +
          0.35 * Math.sin(visualNowMs * 0.008 + c * 0.95) +
          activeBoost;
        const barH = Math.max(2, Math.min(ledH, Math.round(ledH * wave)));
        const cx = gx + 6 + c * cellW;
        ctx.fillStyle = '#1d4ed8';
        ctx.fillRect(cx + 1, eqTop + 2 + (ledH - barH), Math.max(2, cellW - 3), barH);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(cx + 1, eqTop + 2 + (ledH - barH), Math.max(2, cellW - 3), 2);
        // 底部小推桿刻度點
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(cx + Math.floor(cellW / 2) - 1, eqTop + eqInnerH - 3, 2, 2);
      }
    }

    // 2. 繪製錯位立體街機按鍵與高對比黑膠轉盤
    const is5k = engine.chart.keyMode === '5k+s';
    for (const lg of layout.lanes) {
      const pressed = engine.lanePressed[lg.lane];
      const label = labels[lg.lane] ?? '';

      if (lg.isScratch) {
        // 轉盤深色金屬凹槽
        const boxPad = 3;
        const bx = lg.x + boxPad;
        const bw = lg.width - boxPad * 2;
        const by = deckTop + 3;
        const bh = mainH - 4;
        ctx.fillStyle = '#0b1120';
        ctx.fillRect(bx, by, bw, bh);
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx, by, bw, bh);

        const cx = lg.x + lg.width / 2;
        const cy = by + bh / 2;
        const radius = Math.max(12, Math.min(bw * 0.45, bh * 0.45));

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(engine.scratchAngle);

        // 外金屬邊框與經典電藍環（按下切亮粉紅/電青）
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
        ctx.fillStyle = '#090d16';
        ctx.fill();
        ctx.lineWidth = pressed ? 3 : 2.2;
        ctx.strokeStyle = pressed ? '#fb7185' : '#3b82f6';
        ctx.stroke();

        // 唱片金屬溝槽與雙道高對比反光指針
        ctx.beginPath();
        ctx.arc(0, 0, radius * 0.72, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(0, -radius * 0.88);
        ctx.lineTo(0, -radius * 0.24);
        ctx.strokeStyle = pressed ? '#fda4af' : '#e2e8f0';
        ctx.lineWidth = 2.6;
        ctx.stroke();

        // 中心金屬軸
        ctx.beginPath();
        ctx.arc(0, 0, radius * 0.24, 0, Math.PI * 2);
        ctx.fillStyle = pressed ? '#fb7185' : '#cbd5e1';
        ctx.fill();
        ctx.restore();

        // 精簡鍵位標籤
        ctx.fillStyle = pressed ? '#fecdd3' : '#93c5fd';
        ctx.font = '700 9px Orbitron, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(label, cx, by + bh - 2);
      } else {
        // 錯位琴鍵位置計算：
        // - 5K+S：白鍵 (K1/K3/K5) 在下排，黑鍵/藍軌 (K2/K4) 錯位在上排
        // - 4K：外白鍵在下排、內藍鍵微錯位在上排
        const padX = Math.max(2, Math.round(lg.width * 0.08));
        const kx = lg.x + padX;
        const kw = Math.max(16, lg.width - padX * 2);
        const topOffset = lg.isBlueKey ? 3 : Math.round(mainH * (is5k ? 0.34 : 0.2));
        const kh = lg.isBlueKey
          ? Math.round(mainH * (is5k ? 0.56 : 0.64))
          : Math.max(22, mainH - topOffset - 3);
        const ky = deckTop + topOffset + (pressed ? 2 : 0);

        // 鍵槽暗影底框
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(kx - 1, deckTop + topOffset - 1, kw + 2, kh + 3);

        if (lg.isBlueKey) {
          // 上排黑鍵（對應電藍音符，按下閃亮電光藍）
          ctx.fillStyle = pressed ? '#38bdf8' : '#1e293b';
          ctx.fillRect(kx, ky, kw, kh);
          // 頂高光＋底斜角
          ctx.fillStyle = pressed ? '#e0f2fe' : '#64748b';
          ctx.fillRect(kx, ky, kw, 2);
          ctx.fillStyle = pressed ? '#0284c7' : '#020617';
          ctx.fillRect(kx, ky + kh - 3, kw, 3);
          // 內嵌電藍識別細線
          ctx.fillStyle = pressed ? '#ffffff' : '#3b82f6';
          ctx.fillRect(kx + 2, ky + 3, kw - 4, 2);
        } else {
          // 下排白鍵（經典 BM98 亮白立體鍵帽，按下泛電藍白光）
          ctx.fillStyle = pressed ? '#bae6fd' : '#f8fafc';
          ctx.fillRect(kx, ky, kw, kh);
          // 立體凹面內框
          ctx.fillStyle = pressed ? '#7dd3fc' : '#e2e8f0';
          ctx.fillRect(kx + 2, ky + 3, kw - 4, Math.max(4, kh - 8));
          // 頂白光與底部立體厚度
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(kx, ky, kw, 2);
          ctx.fillStyle = pressed ? '#38bdf8' : '#94a3b8';
          ctx.fillRect(kx, ky + kh - 3, kw, 3);
        }

        // 鍵位小字（清晰不雜亂）
        ctx.fillStyle = lg.isBlueKey
          ? pressed
            ? '#082f49'
            : '#bae6fd'
          : '#0f172a';
        ctx.font = `700 ${kw >= 32 ? 11 : 9}px Orbitron, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(label, kx + kw / 2, ky + kh - Math.max(5, Math.round(kh * 0.2)));
      }
    }
  }

  /**
   * 觸控寬鍵模式（touch-wide）防拇指遮擋按鍵盤面（全程 0 個 ctx.shadowBlur）：
   * - 隱藏桌機鍵盤字母，改繪製街機發光紋理鍵帽＋中心圓點／短亮條
   * - 轉盤繪製「▲ 滑動搓盤 ▼」視覺滑動指示
   * - 按下與命中時於判定線上方 45~165px 繪製高對比亮環與加亮光柱，拇指蓋住鍵帽仍清晰見回饋
   */
  private drawKeyDeck(
    ctx: CanvasRenderingContext2D,
    layout: LayoutMetrics,
    engine: GameEngine,
    visualNowMs: number
  ): void {
    const deckTop = layout.judgeY + 4;
    const deckH = layout.keyDeckHeight - 6;

    for (const lg of layout.lanes) {
      const pressed = Boolean(engine.lanePressed[lg.lane]);
      const sinceFlash = visualNowMs - (engine.laneFlashTime[lg.lane] ?? -9999);
      const hitFlash = Math.max(0, 1 - sinceFlash / 190);
      const activeLevel = Math.max(pressed ? 0.85 : 0, hitFlash);

      // 1. 防拇指遮擋上方回饋區（判定線上方 45 ~ 165px：高對比亮環＋加亮光柱，0 shadowBlur）
      if (activeLevel > 0.02) {
        const bandBottom = Math.max(layout.trackTop + 4, layout.judgeY - 45);
        const bandTop = Math.max(layout.trackTop, layout.judgeY - 165);
        const bandH = bandBottom - bandTop;
        if (bandH > 6) {
          const rgb = lg.isScratch
            ? '251, 113, 133'
            : lg.isBlueKey
            ? '56, 189, 248'
            : '248, 250, 252';
          const cx = lg.x + lg.width / 2;

          // 加亮雙層光柱（外柔柱＋中央聚光芯）
          ctx.fillStyle = `rgba(${rgb}, ${(activeLevel * 0.22).toFixed(3)})`;
          ctx.fillRect(lg.x + 3, bandTop, Math.max(4, lg.width - 6), bandH);

          const coreW = Math.max(4, Math.round(lg.width * 0.34));
          ctx.fillStyle = `rgba(${rgb}, ${(activeLevel * 0.42).toFixed(3)})`;
          ctx.fillRect(cx - coreW / 2, bandTop, coreW, bandH);

          // 高對比亮環（常亮按壓環位於 judgeY - 78；命中瞬間額外向上擴散脈衝環）
          const ringY = Math.max(bandTop + 14, Math.min(bandBottom - 10, layout.judgeY - 78));
          const ringRx = Math.min(lg.width * 0.36, 26);
          const ringRy = Math.max(8, ringRx * 0.56);

          ctx.save();
          ctx.beginPath();
          ctx.ellipse(cx, ringY, ringRx + 3, ringRy + 2, 0, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(${rgb}, ${(activeLevel * 0.45).toFixed(3)})`;
          ctx.lineWidth = 4;
          ctx.stroke();

          ctx.beginPath();
          ctx.ellipse(cx, ringY, ringRx, ringRy, 0, 0, Math.PI * 2);
          ctx.strokeStyle = lg.isScratch
            ? '#ffe4e6'
            : lg.isBlueKey
            ? '#e0f2fe'
            : '#ffffff';
          ctx.lineWidth = 2;
          ctx.stroke();

          // 命中瞬間於判定線上方 60~140px 繪製上升擴散光環與左右準星短線
          if (hitFlash > 0.05) {
            const rise = (1 - hitFlash) * 62;
            const pulseY = Math.max(bandTop + 10, Math.min(bandBottom - 8, layout.judgeY - 64 - rise));
            const pulseRx = Math.min(lg.width * 0.44, ringRx + (1 - hitFlash) * 12);
            const pulseRy = Math.max(6, pulseRx * 0.48);
            ctx.beginPath();
            ctx.ellipse(cx, pulseY, pulseRx, pulseRy, 0, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(${rgb}, ${(hitFlash * 0.92).toFixed(3)})`;
            ctx.lineWidth = 2.4;
            ctx.stroke();

            // 判定線上方 52px 高對比左右回饋短亮條
            const tickY = Math.max(bandTop + 4, layout.judgeY - 52);
            const tickW = Math.max(6, Math.round(lg.width * 0.16));
            ctx.fillStyle = `rgba(${rgb}, ${(hitFlash * 0.95).toFixed(3)})`;
            ctx.fillRect(lg.x + 3, tickY - 1.5, tickW, 3);
            ctx.fillRect(lg.x + lg.width - 3 - tickW, tickY - 1.5, tickW, 3);
          }
          ctx.restore();
        }
      }

      if (lg.isScratch) {
        // 觸控轉盤底槽（深色抗誤觸凹槽＋上下滑動軌道邊線）
        const pad = 3;
        const sx = lg.x + pad;
        const sw = Math.max(20, lg.width - pad * 2);
        const sy = deckTop + 1;
        const sh = Math.max(28, deckH - 3);

        ctx.fillStyle = pressed ? 'rgba(136, 19, 55, 0.55)' : 'rgba(15, 23, 42, 0.72)';
        this.roundRect(ctx, sx, sy, sw, sh, 8);
        ctx.fill();
        ctx.strokeStyle = pressed ? '#fda4af' : 'rgba(244, 63, 94, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // 繪製旋轉黑膠轉盤
        const cx = lg.x + lg.width / 2;
        const cy = deckTop + deckH * 0.46;
        const radius = Math.max(12, Math.min(lg.width * 0.34, deckH * 0.32));

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(engine.scratchAngle);

        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
        ctx.fillStyle = pressed ? '#4c0519' : '#0f172a';
        ctx.fill();
        ctx.lineWidth = pressed ? 3.2 : 2.2;
        ctx.strokeStyle = pressed ? '#fda4af' : '#f43f5e';
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, 0, radius * 0.68, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.48)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(0, -radius * 0.88);
        ctx.lineTo(0, -radius * 0.25);
        ctx.strokeStyle = '#fda4af';
        ctx.lineWidth = 2.8;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, 0, radius * 0.22, 0, Math.PI * 2);
        ctx.fillStyle = pressed ? '#ffe4e6' : '#f43f5e';
        ctx.fill();
        ctx.restore();

        // 上下明顯滑動搓盤視覺箭頭與標籤（「▲ 滑動搓盤 ▼」，不顯示桌機鍵盤字母）
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = pressed ? '#ffe4e6' : '#fda4af';
        ctx.font = '800 9px sans-serif';
        ctx.fillText('▲', cx, sy + 9);

        const pillW = Math.min(sw - 4, Math.max(48, sw - 6));
        const pillH = 16;
        const pillX = cx - pillW / 2;
        const pillY = sy + sh - pillH - 2;
        ctx.fillStyle = pressed ? 'rgba(244, 63, 94, 0.88)' : 'rgba(2, 6, 23, 0.82)';
        this.roundRect(ctx, pillX, pillY, pillW, pillH, 4);
        ctx.fill();
        ctx.strokeStyle = pressed ? '#ffe4e6' : 'rgba(251, 113, 133, 0.65)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = pressed ? '#ffffff' : '#fecdd3';
        const scratchCaption = sw >= 68 ? '▲ 滑動搓盤 ▼' : '▲ 搓盤 ▼';
        ctx.font = `700 ${sw >= 82 ? 10 : 9}px sans-serif`;
        ctx.fillText(scratchCaption, cx, pillY + pillH / 2 + 0.5);
        ctx.restore();
      } else {
        // 街機發光紋理鍵帽（隱藏桌機字母，改繪中心圓點＋短亮條，零 shadowBlur）
        const pad = 3;
        const kx = lg.x + pad;
        const kw = Math.max(16, lg.width - pad * 2);
        const kh = Math.max(24, deckH - 8);
        const ky = deckTop + (pressed ? 4 : 2);

        if (pressed) {
          ctx.fillStyle = lg.isBlueKey ? 'rgba(56, 189, 248, 0.36)' : 'rgba(255, 255, 255, 0.32)';
          ctx.fillRect(kx - 2, ky - 2, kw + 4, kh + 4);
        }

        // 鍵帽本體
        ctx.fillStyle = lg.isBlueKey
          ? pressed
            ? '#38bdf8'
            : '#132743'
          : pressed
          ? '#f1f5f9'
          : '#233146';
        this.roundRect(ctx, kx, ky, kw, kh, 7);
        ctx.fill();

        // 街機立體頂高光與底緣斜角
        ctx.fillStyle = pressed
          ? 'rgba(255, 255, 255, 0.65)'
          : lg.isBlueKey
          ? 'rgba(125, 211, 252, 0.35)'
          : 'rgba(226, 232, 240, 0.25)';
        ctx.fillRect(kx + 5, ky + 3, Math.max(4, kw - 10), 3);

        ctx.fillStyle = pressed
          ? lg.isBlueKey
            ? 'rgba(3, 105, 161, 0.55)'
            : 'rgba(100, 116, 139, 0.45)'
          : 'rgba(2, 6, 23, 0.45)';
        ctx.fillRect(kx + 4, ky + kh - 5, Math.max(4, kw - 8), 3);

        // 細緻防滑橫向紋理線
        const texColor = pressed
          ? 'rgba(15, 23, 42, 0.16)'
          : lg.isBlueKey
          ? 'rgba(56, 189, 248, 0.14)'
          : 'rgba(226, 232, 240, 0.11)';
        ctx.fillStyle = texColor;
        const texX = kx + Math.max(6, Math.round(kw * 0.16));
        const texW = Math.max(6, kw - Math.max(6, Math.round(kw * 0.16)) * 2);
        ctx.fillRect(texX, ky + Math.round(kh * 0.22), texW, 1.5);
        ctx.fillRect(texX, ky + Math.round(kh * 0.78), texW, 1.5);

        // 鍵帽外描邊
        ctx.strokeStyle = pressed
          ? '#ffffff'
          : lg.isBlueKey
          ? 'rgba(56, 189, 248, 0.68)'
          : 'rgba(226, 232, 240, 0.44)';
        ctx.lineWidth = 1.5;
        this.roundRect(ctx, kx, ky, kw, kh, 7);
        ctx.stroke();

        // 中心發光圓點＋短亮條（取代桌機鍵盤字母）
        const cx = kx + kw / 2;
        const dotY = ky + Math.round(kh * 0.4);
        const dotR = pressed ? 4.5 : 3.5;

        if (pressed) {
          ctx.beginPath();
          ctx.arc(cx, dotY, dotR + 3.5, 0, Math.PI * 2);
          ctx.strokeStyle = lg.isBlueKey ? 'rgba(8, 47, 73, 0.45)' : 'rgba(15, 23, 42, 0.35)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }

        ctx.beginPath();
        ctx.arc(cx, dotY, dotR, 0, Math.PI * 2);
        ctx.fillStyle = pressed
          ? '#0f172a'
          : lg.isBlueKey
          ? '#7dd3fc'
          : '#f1f5f9';
        ctx.fill();

        const barW = Math.min(36, Math.max(14, Math.round(kw * 0.42)));
        const barH = 4;
        const barY = ky + Math.round(kh * 0.62);
        ctx.fillStyle = pressed
          ? '#0f172a'
          : lg.isBlueKey
          ? '#38bdf8'
          : '#cbd5e1';
        this.roundRect(ctx, cx - barW / 2, barY, barW, barH, 2);
        ctx.fill();
      }
    }
  }

  private drawJudgeFeedback(
    ctx: CanvasRenderingContext2D,
    layout: LayoutMetrics,
    engine: GameEngine,
    settings: PlayerSettings,
    visualNowMs: number,
    canvasW: number,
    canvasH: number
  ): void {
    const judge = engine.lastJudge;
    if (!judge) return;
    const elapsed = visualNowMs - judge.timestampMs;
    if (elapsed > 520) return;

    const alpha = elapsed > 340 ? Math.max(0, 1 - (elapsed - 340) / 180) : 1;
    const popScale = elapsed < 80 ? 0.85 + (elapsed / 80) * 0.25 : Math.max(1, 1.1 - (elapsed - 80) / 160);

    // 單側 / 直向 / 隱藏影片置中模式顯示在軌道中央；雙側夾影片模式顯示於中央影片偏下方
    const cx =
      layout.isPortraitMobile || settings.hideVideo || settings.layoutMode === 'classic-left'
        ? layout.groups[0].x + layout.groups[0].w / 2
        : layout.videoRect.x + layout.videoRect.w / 2;
    const cy = layout.isPortraitMobile
      ? layout.trackTop + (layout.judgeY - layout.trackTop) * 0.42
      : settings.hideVideo || settings.layoutMode === 'classic-left'
      ? layout.judgeY - (layout.isCompactHeight ? 95 : 140)
      : layout.judgeY - (layout.isCompactHeight ? 72 : 96);

    // 登記判定文字完整髒矩形（覆蓋最大彈跳倍率與 FAST/SLOW + COMBO）
    this.addDirtyRect(cx - 165, cy - 60, 330, 120, canvasW, canvasH);

    const colors = JUDGE_COLORS[judge.grade];
    const flash = judge.grade === 'P-GREAT' && Math.floor(visualNowMs / 45) % 2 === 0;
    const sprite = this.getJudgeSprite(judge.grade, flash);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, cy);
    ctx.scale(popScale, popScale);
    ctx.textAlign = 'center';

    // 優先使用預渲染精靈圖貼圖，徹底消除 120Hz 每幀 strokeText() 向量光柵化
    if (sprite) {
      ctx.drawImage(sprite, -130, -32, 260, 64);
    } else {
      const displayGrade = judge.grade === 'P-GREAT' ? 'PERFECT' : judge.grade;
      ctx.lineJoin = 'round';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(2, 6, 23, 0.85)';
      ctx.font = '900 30px Orbitron, sans-serif';
      ctx.strokeText(displayGrade, 0, 0);
      ctx.fillStyle = flash ? '#ffffff' : colors.main;
      ctx.fillText(displayGrade, 0, 0);
    }

    // Combo 數字
    if (engine.combo >= 2) {
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(2, 6, 23, 0.85)';
      ctx.lineWidth = 4;
      ctx.font = '900 22px Orbitron, sans-serif';
      ctx.strokeText(`${engine.combo} COMBO`, 0, 30);
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(`${engine.combo} COMBO`, 0, 30);
    }

    // FAST / SLOW 指示器
    if (settings.showFastSlow && judge.grade !== 'P-GREAT' && judge.grade !== 'POOR') {
      const isFast = judge.deltaMs < 0;
      const fsText = `${isFast ? 'FAST' : 'SLOW'} ${Math.round(Math.abs(judge.deltaMs))}ms`;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(2, 6, 23, 0.85)';
      ctx.lineWidth = 3;
      ctx.font = '700 12px Orbitron, sans-serif';
      ctx.strokeText(fsText, 0, -28);
      ctx.fillStyle = isFast ? '#7dd3fc' : '#fda4af';
      ctx.fillText(fsText, 0, -28);
    }

    ctx.restore();
  }

  private updateAndDrawParticles(
    ctx: CanvasRenderingContext2D,
    dtSec: number,
    canvasW?: number,
    canvasH?: number
  ): void {
    if (this.particles.length === 0) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    ctx.save();
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dtSec;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * (dtSec * 60);
      p.y += p.vy * (dtSec * 60);
      p.vy += 0.14 * p.gravityDir * (dtSec * 60);

      const alpha = 1 - p.life / p.maxLife;
      const sz = p.size * alpha;
      const px0 = p.x - sz;
      const py0 = p.y - sz;
      const ps = sz * 2;
      if (px0 < minX) minX = px0;
      if (py0 < minY) minY = py0;
      if (px0 + ps > maxX) maxX = px0 + ps;
      if (py0 + ps > maxY) maxY = py0 + ps;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.fillRect(px0, py0, ps, ps);
    }
    ctx.restore();

    if (canvasW !== undefined && canvasH !== undefined && maxX > minX && maxY > minY) {
      this.addDirtyRect(minX - 4, minY - 4, maxX - minX + 8, maxY - minY + 8, canvasW, canvasH);
    }
  }

  /**
   * 繪製「MV 破牆立交橋」金色跨螢幕飛越音符與 4 段霓虹殘影
   */
  private drawCrossBridgeNotes(
    ctx: CanvasRenderingContext2D,
    bridgeNotes: RuntimeNote[],
    crossOrigins: Map<string, number>,
    laneMap: Map<number, LaneGeometry>,
    layout: LayoutMetrics,
    canvasWidth: number,
    songTimeMs: number,
    pxPerMs: number,
    noteH: number
  ): void {
    const trackHeight = Math.max(1, layout.judgeY - layout.trackTop);
    const centerArcX =
      layout.videoRect.w > 0
        ? layout.videoRect.x + layout.videoRect.w / 2
        : canvasWidth / 2;

    ctx.save();
    for (const note of bridgeNotes) {
      const targetLg = laneMap.get(note.lane);
      const originLane = crossOrigins.get(note.id);
      const originLg = originLane !== undefined ? laneMap.get(originLane) : undefined;
      if (!targetLg || !originLg) continue;

      const headY = layout.judgeY - (note.timeMs - songTimeMs) * pxPerMs;
      const progress01 = (headY - layout.trackTop) / trackHeight;
      if (progress01 < -0.05) continue;

      const originX = originLg.x + originLg.width / 2;
      const targetX = targetLg.x + targetLg.width / 2;
      const traj = computeBridgeTrajectory(
        progress01,
        originX,
        targetX,
        layout.trackTop,
        layout.judgeY,
        centerArcX
      );

      const isMissed = note.state === 'missed';
      const baseAlpha = (isMissed ? 0.4 : 1) * traj.alpha;
      const nw = (targetLg.width - 6) * traj.scale;
      const nh = noteH * Math.max(1, traj.scale * 0.96);

      // 繪製 4 段霓虹殘影（由遠到近）
      if (traj.trail.length > 0 && !isMissed) {
        for (let i = traj.trail.length - 1; i >= 0; i--) {
          const tp = traj.trail[i];
          const shrink = 1 - (i + 1) * 0.13;
          const tw = nw * shrink;
          const th = nh * shrink;
          ctx.globalAlpha = baseAlpha * tp.alpha;
          ctx.fillStyle = i % 2 === 0 ? '#facc15' : '#38bdf8';
          ctx.fillRect(tp.x - tw / 2 - 2, tp.y - th / 2 - 2, tw + 4, th + 4);
          ctx.fillStyle = i % 2 === 0 ? '#fef08a' : '#bae6fd';
          ctx.fillRect(tp.x - tw / 2, tp.y - th / 2, tw, th);
        }
      }

      // 繪製金色破牆本體
      const nx = traj.x - nw / 2;
      const ny = traj.y - nh / 2;
      ctx.globalAlpha = baseAlpha;

      // 外層金光暈
      ctx.fillStyle = traj.inBridge
        ? 'rgba(250, 204, 21, 0.42)'
        : 'rgba(250, 204, 21, 0.28)';
      ctx.fillRect(nx - 3, ny - 3, nw + 6, nh + 6);

      // 金色主體與琥珀底緣
      ctx.fillStyle = '#facc15';
      ctx.fillRect(nx, ny, nw, nh);
      ctx.fillStyle = '#b45309';
      ctx.fillRect(nx, ny + nh - 4, nw, 4);

      // 白金高光與中央閃耀稜形標記
      ctx.fillStyle = '#fef9c3';
      ctx.fillRect(nx + 3, ny + 2, Math.max(4, nw - 6), 3);

      const cx = traj.x;
      const cy = traj.y;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 4);
      ctx.lineTo(cx + 5, cy);
      ctx.lineTo(cx, cy + 4);
      ctx.lineTo(cx - 5, cy);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  /**
   * 時間扭曲軌道邊緣特效：
   * - bullet（子彈時間 0.75x）：冰藍光框與霜藍掃描微光
   * - overclock（超頻暴走 1.25x）：金焰邊框與上升火焰火花
   */
  private drawChronoTrackEffects(
    ctx: CanvasRenderingContext2D,
    groups: { x: number; w: number; side: 'left' | 'right' }[],
    topY: number,
    totalH: number,
    chronoState: ChronoState,
    chronoEnergy: number | undefined,
    visualNowMs: number
  ): void {
    if (chronoState === 'normal') return;
    const lowWarn =
      typeof chronoEnergy === 'number' && chronoEnergy < 20
        ? 0.45 + 0.55 * Math.abs(Math.sin(visualNowMs / 90))
        : 1;
    const pulse = (0.72 + 0.28 * Math.sin(visualNowMs / 130)) * lowWarn;

    ctx.save();
    for (const grp of groups) {
      if (chronoState === 'bullet') {
        // 冰藍外發光框 + 銳利內框
        ctx.strokeStyle = `rgba(56, 189, 248, ${0.42 * pulse})`;
        ctx.lineWidth = 7;
        ctx.strokeRect(grp.x - 2, topY - 2, grp.w + 4, totalH + 4);

        ctx.strokeStyle = `rgba(186, 230, 253, ${0.9 * pulse})`;
        ctx.lineWidth = 2;
        ctx.strokeRect(grp.x, topY, grp.w, totalH);

        // 微弱冰霜橫向掃描條
        const scanY = topY + ((visualNowMs * 0.14) % Math.max(1, totalH));
        ctx.fillStyle = `rgba(125, 211, 252, ${0.14 * pulse})`;
        ctx.fillRect(grp.x + 1, scanY, grp.w - 2, 18);
      } else {
        // 超頻金焰外發光框 + 熾金內框
        ctx.strokeStyle = `rgba(249, 115, 22, ${0.45 * pulse})`;
        ctx.lineWidth = 8;
        ctx.strokeRect(grp.x - 2, topY - 2, grp.w + 4, totalH + 4);

        ctx.strokeStyle = `rgba(250, 204, 21, ${0.95 * pulse})`;
        ctx.lineWidth = 2.5;
        ctx.strokeRect(grp.x, topY, grp.w, totalH);

        // 軌道兩側上升金焰粒子（確定性計算，零 GC 配置）
        const sparkCount = 6;
        for (let i = 0; i < sparkCount; i++) {
          const phase = ((visualNowMs * 0.0014 + i / sparkCount) % 1);
          const sy = topY + totalH - phase * totalH;
          const alpha = Math.sin(phase * Math.PI) * 0.85 * pulse;
          const sz = 2.5 + (1 - phase) * 3.5;
          ctx.fillStyle = i % 2 === 0 ? `rgba(250, 204, 21, ${alpha})` : `rgba(251, 146, 60, ${alpha})`;
          ctx.fillRect(grp.x - sz * 0.6, sy - sz, sz, sz * 2.2);
          ctx.fillRect(grp.x + grp.w - sz * 0.4, sy - sz, sz, sz * 2.2);
        }
      }
    }
    ctx.restore();
  }

  /**
   * 繪製幽靈戰書即時分差徽章（領先綠 / 落後紅）
   */
  private drawGhostDiffBadge(
    ctx: CanvasRenderingContext2D,
    layout: LayoutMetrics,
    settings: PlayerSettings,
    ghostDiff: { name: string; diffScore: number },
    canvasW: number,
    canvasH: number
  ): void {
    const ahead = ghostDiff.diffScore >= 0;
    const sign = ahead ? '+' : '-';
    const absScore = Math.abs(Math.round(ghostDiff.diffScore)).toLocaleString();
    const safeName = (ghostDiff.name || 'GHOST').slice(0, 10);
    const text = `VS ${safeName}  ${sign}${absScore}`;

    ctx.save();
    ctx.font = '800 12px Orbitron, sans-serif';
    const textW = ctx.measureText(text).width;
    const padX = 12;
    const badgeW = textW + padX * 2;
    const badgeH = 26;

    let bx: number;
    let by: number;
    if (!settings.hideVideo && !layout.isPortraitMobile && layout.videoRect.w >= 140) {
      bx = layout.videoRect.x + (layout.videoRect.w - badgeW) / 2;
      by = layout.trackTop + 10;
    } else {
      const grp = layout.groups[0];
      bx = grp ? grp.x + grp.w - badgeW - 6 : 12;
      by = layout.trackTop + 8;
    }

    this.addDirtyRect(bx - 4, by - 4, badgeW + 8, badgeH + 8, canvasW, canvasH);

    ctx.fillStyle = ahead ? 'rgba(6, 78, 59, 0.84)' : 'rgba(76, 5, 25, 0.84)';
    this.roundRect(ctx, bx, by, badgeW, badgeH, 8);
    ctx.fill();

    ctx.strokeStyle = ahead ? 'rgba(74, 222, 128, 0.85)' : 'rgba(251, 113, 133, 0.85)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = ahead ? '#4ade80' : '#fb7185';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, bx + badgeW / 2, by + badgeH / 2 + 0.5);
    ctx.restore();
  }

  /**
   * 經典 BM98 / IIDX SUDDEN+ 上方軌道遮蔽簾幕（零每幀漸層分配，含即時綠數字視讀毫秒標示）
   */
  private drawSuddenPlusCurtain(
    ctx: CanvasRenderingContext2D,
    groups: readonly { x: number; w: number }[],
    trackTop: number,
    trackHeight: number,
    suddenRatio: number,
    effectiveApproachMs: number,
    isClassic: boolean
  ): void {
    const coverH = Math.max(18, Math.round(trackHeight * suddenRatio));
    const bottomY = trackTop + coverH;
    const pct = Math.round(suddenRatio * 100);

    ctx.save();
    for (let gi = 0; gi < groups.length; gi++) {
      const grp = groups[gi];
      const cx = grp.x + 1;
      const cw = Math.max(8, grp.w - 2);

      // 主金屬遮蔽門板
      ctx.fillStyle = isClassic ? 'rgba(4, 8, 16, 0.96)' : 'rgba(6, 11, 24, 0.94)';
      ctx.fillRect(cx, trackTop + 1, cw, Math.max(0, coverH - 1));

      // 橫向機械百葉條紋（每 10px 一道微光橫紋，零路徑開銷）
      ctx.fillStyle = 'rgba(148, 163, 184, 0.07)';
      for (let sy = trackTop + 6; sy < bottomY - 12; sy += 10) {
        ctx.fillRect(cx + 2, sy, Math.max(0, cw - 4), 2);
      }

      // 下緣霓虹鎖定門條
      ctx.fillStyle = 'rgba(74, 222, 128, 0.22)';
      ctx.fillRect(cx, bottomY - 5, cw, 5);
      ctx.fillStyle = '#4ade80';
      ctx.fillRect(cx, bottomY - 2, cw, 2);

      // 招牌 IIDX 綠數字視讀資訊（僅在主組或足夠寬度時顯示文字，避免窄軌擠爆）
      if (cw >= 78 && coverH >= 24) {
        const label =
          cw >= 140
            ? `SUD+ ${pct}% • ${effectiveApproachMs}ms`
            : `${pct}% • ${effectiveApproachMs}ms`;
        ctx.font = '800 10px Orbitron, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillStyle = '#4ade80';
        ctx.fillText(label, cx + cw / 2, bottomY - 5);
      }
    }
    ctx.restore();
  }

  /**
   * 「一拍炸場｜DROP HIT」蓄力外圈、留白收束光環、引爆放射波與四拍彩色尾焰（零 shadowBlur）
   */
  private drawDropHitEffects(
    ctx: CanvasRenderingContext2D,
    layout: LayoutMetrics,
    laneMap: Map<number, LaneGeometry>,
    dropState: DropHitVisualState,
    canvasW: number,
    canvasH: number
  ): void {
    const trackHeight = Math.max(40, layout.judgeY - layout.trackTop);
    const active = dropState.activeDrop;

    ctx.save();

    // 1. 蓄力段 (T-8B..T-B)：在目標軌道所屬群組中上方繪製蓄力進度外圈，達 75% 點亮 MAX
    if (active && (dropState.phase === 'charging' || dropState.phase === 'silence')) {
      const targetLg = laneMap.get(active.dropLane);
      const hostGroup =
        (targetLg && layout.groups.find((g) => g.side === targetLg.side)) ?? layout.groups[0];
      const cx = targetLg
        ? targetLg.x + targetLg.width / 2
        : hostGroup
        ? hostGroup.x + hostGroup.w / 2
        : canvasW / 2;
      const meterCx = hostGroup ? hostGroup.x + hostGroup.w / 2 : cx;
      const meterCy = layout.trackTop + Math.min(92, trackHeight * 0.24);
      const ringR = layout.isPortraitMobile ? 24 : 30;

      // 註冊髒矩形
      this.addDirtyRect(meterCx - ringR - 80, meterCy - ringR - 24, (ringR + 80) * 2, (ringR + 28) * 2, canvasW, canvasH);

      // 底圈
      ctx.fillStyle = 'rgba(2, 6, 23, 0.78)';
      ctx.beginPath();
      ctx.arc(meterCx, meterCy, ringR + 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.3)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(meterCx, meterCy, ringR, 0, Math.PI * 2);
      ctx.stroke();

      // 充能弧線
      const startAngle = -Math.PI / 2;
      const endAngle = startAngle + Math.PI * 2 * Math.max(0, Math.min(1, active.chargeRatio));
      ctx.strokeStyle = active.isMax ? '#facc15' : '#38bdf8';
      ctx.lineWidth = active.isMax ? 5.5 : 4.5;
      ctx.beginPath();
      ctx.arc(meterCx, meterCy, ringR, startAngle, endAngle);
      ctx.stroke();

      // 中心百分比 / MAX 字樣
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = active.isMax ? '900 13px Orbitron, sans-serif' : '800 11px Orbitron, sans-serif';
      ctx.fillStyle = active.isMax ? '#fef08a' : '#e0f2fe';
      ctx.fillText(
        active.isMax ? 'MAX' : `${Math.round(active.chargeRatio * 100)}%`,
        meterCx,
        meterCy - 2
      );
      ctx.font = '700 8px Orbitron, sans-serif';
      ctx.fillStyle = active.isMax ? '#facc15' : '#7dd3fc';
      ctx.fillText('DROP', meterCx, meterCy + 11);

      // 2. 留白一拍 (T-B..T)：收束對準光圈直鎖目標軌道判定點（不遮蔽判定線）
      if (dropState.phase === 'silence') {
        const sp = Math.max(0, Math.min(1, active.silenceProgress));
        const targetX = targetLg ? targetLg.x + targetLg.width / 2 : meterCx;
        const targetY = layout.judgeY;
        const maxConvergeR = Math.min(115, Math.max(56, (hostGroup?.w ?? 180) * 0.56));
        const convergeR = Math.max(14, maxConvergeR * (1 - sp * 0.86));

        this.addDirtyRect(
          targetX - maxConvergeR - 12,
          targetY - maxConvergeR - 46,
          (maxConvergeR + 12) * 2,
          (maxConvergeR + 46) * 2,
          canvasW,
          canvasH
        );

        // 收束外環（橫跨軌道聚焦至實際目標鍵）
        ctx.strokeStyle = active.isMax
          ? `rgba(250, 204, 21, ${(0.45 + sp * 0.55).toFixed(3)})`
          : `rgba(56, 189, 248, ${(0.45 + sp * 0.55).toFixed(3)})`;
        ctx.lineWidth = 3 + sp * 2.5;
        ctx.beginPath();
        ctx.arc(targetX, targetY, convergeR, 0, Math.PI * 2);
        ctx.stroke();

        // 目標軌道固定鎖定內圈
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(targetX, targetY, 15, 0, Math.PI * 2);
        ctx.stroke();

        // 新手首次引爆提示（例如 SODA ROCKET：「等圓圈合起來再按」）
        if (active.tutorialHint) {
          const hintY = Math.max(layout.trackTop + 26, meterCy + ringR + 22);
          ctx.font = '700 13px "Noto Sans TC", sans-serif';
          const tw = ctx.measureText(active.tutorialHint).width + 24;
          ctx.fillStyle = 'rgba(2, 6, 23, 0.88)';
          this.roundRect(ctx, meterCx - tw / 2, hintY - 14, tw, 28, 99);
          ctx.fill();
          ctx.strokeStyle = active.isMax ? '#facc15' : '#38bdf8';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.fillStyle = '#fef08a';
          ctx.fillText(active.tutorialHint, meterCx, hintY + 1);
        }
      }
    }

    // 3. 引爆放射波與 4 拍彩色尾焰（MAX + P-GREAT 專屬）
    const burst = dropState.burst;
    if (burst) {
      const inv = 1 - burst.progress01;
      const targetLg = laneMap.get(burst.lane);
      const hostGroup =
        (targetLg && layout.groups.find((g) => g.side === targetLg.side)) ?? layout.groups[0];
      const bx = targetLg
        ? targetLg.x + targetLg.width / 2
        : hostGroup
        ? hostGroup.x + hostGroup.w / 2
        : canvasW / 2;
      const by = layout.judgeY;

      if (burst.kind !== 'miss') {
        const waveR = 24 + burst.progress01 * Math.min(canvasW, canvasH) * 0.45;
        ctx.strokeStyle = burst.rainbowTrail
          ? `hsla(${Math.round(burst.progress01 * 340 + 35)}, 95%, 65%, ${(inv * 0.9).toFixed(3)})`
          : `rgba(56, 189, 248, ${(inv * 0.82).toFixed(3)})`;
        ctx.lineWidth = Math.max(2, inv * 9);
        ctx.beginPath();
        ctx.arc(bx, by, waveR, 0, Math.PI * 2);
        ctx.stroke();

        // MAX + 最高判定：四拍彩色軌道邊框尾焰
        if (burst.rainbowTrail) {
          const hue1 = Math.round((burst.progress01 * 540) % 360);
          const hue2 = (hue1 + 120) % 360;
          const totalH = trackHeight + layout.keyDeckHeight;
          for (let gi = 0; gi < layout.groups.length; gi++) {
            const grp = layout.groups[gi];
            ctx.strokeStyle = `hsla(${gi % 2 === 0 ? hue1 : hue2}, 95%, 64%, ${(inv * 0.85).toFixed(3)})`;
            ctx.lineWidth = 3 + inv * 3;
            ctx.strokeRect(grp.x - 2, layout.trackTop - 2, grp.w + 4, totalH + 4);
          }
        }
      }

      // 前 55% 顯示醒目引爆文字標語
      if (burst.progress01 < 0.55) {
        const labelAlpha = Math.min(1, (0.55 - burst.progress01) / 0.2);
        const bannerCx = hostGroup ? hostGroup.x + hostGroup.w / 2 : bx;
        const bannerCy = layout.trackTop + Math.min(110, trackHeight * 0.3) - burst.progress01 * 28;
        const title = burst.isAuto
          ? 'AUTO DROP HIT'
          : burst.kind === 'perfect-max'
          ? 'MAX DROP HIT!!'
          : burst.kind === 'perfect'
          ? 'PERFECT DROP!'
          : burst.kind === 'hit'
          ? 'DROP HIT!'
          : 'SOFT LANDING';
        ctx.globalAlpha = labelAlpha;
        ctx.font = '900 18px Orbitron, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle =
          burst.isAuto
            ? '#fde047'
            : burst.kind === 'perfect-max'
            ? '#fef08a'
            : burst.kind === 'miss'
            ? '#94a3b8'
            : '#38bdf8';
        ctx.fillText(title, bannerCx, bannerCy);
        ctx.globalAlpha = 1;
      }
    }

    ctx.restore();
  }

  /**
   * 5K+S AUTO-SCRATCH 自動轉盤狀態指示徽章
   */
  private drawAutoScratchIndicator(
    ctx: CanvasRenderingContext2D,
    layout: LayoutMetrics,
    suddenRatio: number
  ): void {
    const scratchLane = layout.lanes.find((l) => l.isScratch);
    if (!scratchLane) return;

    const trackHeight = Math.max(40, layout.judgeY - layout.trackTop);
    const badgeY =
      suddenRatio > 0
        ? Math.min(layout.judgeY - 28, layout.trackTop + Math.round(trackHeight * suddenRatio) + 6)
        : layout.trackTop + 8;
    const bw = Math.max(36, Math.min(scratchLane.width - 4, 54));
    const bx = scratchLane.x + (scratchLane.width - bw) / 2;

    ctx.save();
    ctx.fillStyle = 'rgba(250, 204, 21, 0.22)';
    this.roundRect(ctx, bx, badgeY, bw, 17, 5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.78)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#fde047';
    ctx.font = '800 9px Orbitron, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('AUTO', bx + bw / 2, badgeY + 9);
    ctx.restore();
  }

  /**
   * 2P 協力模式左右分工提示標記
   */
  private drawCoopSideBadges(ctx: CanvasRenderingContext2D, layout: LayoutMetrics): void {
    ctx.save();
    ctx.font = '800 11px Orbitron, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (layout.groups.length >= 2) {
      const left = layout.groups[0];
      const right = layout.groups[1];
      ctx.fillStyle = 'rgba(14, 165, 233, 0.82)';
      this.roundRect(ctx, left.x + 6, layout.trackTop + 6, 62, 20, 6);
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.fillText('P1 ZONE', left.x + 37, layout.trackTop + 16);

      ctx.fillStyle = 'rgba(244, 63, 94, 0.82)';
      this.roundRect(ctx, right.x + right.w - 68, layout.trackTop + 6, 62, 20, 6);
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.fillText('P2 ZONE', right.x + right.w - 37, layout.trackTop + 16);
    } else if (layout.groups.length === 1) {
      const grp = layout.groups[0];
      const splitX = grp.x + grp.w / 2;
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.5)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(splitX, layout.trackTop);
      ctx.lineTo(splitX, layout.judgeY);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#38bdf8';
      ctx.fillText('P1', grp.x + grp.w * 0.25, layout.trackTop + 14);
      ctx.fillStyle = '#fb7185';
      ctx.fillText('P2', grp.x + grp.w * 0.75, layout.trackTop + 14);
    }
    ctx.restore();
  }

  /**
   * 雙人同機 4K 左右分割 PK 模式（versus-split）：
   * 左側繪製 P1 4K（A/S/D/F），右側繪製 P2 4K（J/K/L/;），中央顯示 MV 或 VS 分隔區
   */
  private renderVersusSplit(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    p1Engine: GameEngine,
    p2Engine: GameEngine,
    settings: PlayerSettings,
    songTimeMs: number,
    visualNowMs: number,
    dtSec: number,
    extras?: RenderExtras
  ): LayoutMetrics {
    const mobileSettings = settings as MobileCanvasSettings;
    const safeTop = sanitizeSafeInset(extras?.safeArea?.top);
    const safeRight = sanitizeSafeInset(extras?.safeArea?.right);
    const safeBottom = sanitizeSafeInset(extras?.safeArea?.bottom);
    const safeLeft = sanitizeSafeInset(extras?.safeArea?.left);
    const judgeOffset = clampJudgeLineOffset(mobileSettings.judgeLineOffsetPx);

    const isPortraitMobile = width < 680 && height > width;
    const isCompactHeight = height < 520;
    const scale = Math.max(0.7, Math.min(1.4, settings.laneWidthScale || 1.0));

    const topMargin = (isCompactHeight ? 42 : 56) + safeTop;
    const bottomHud = (isCompactHeight ? 54 : 82) + safeBottom;
    const keyDeckHeight = isCompactHeight ? 58 : 78;
    const trackTop = topMargin;
    const judgeY = Math.max(trackTop + 80, height - bottomHud - keyDeckHeight - judgeOffset);
    const trackHeight = Math.max(80, judgeY - trackTop);

    const baseEdgePad = Math.max(8, Math.round(width * 0.014));
    const leftEdgePad = Math.max(baseEdgePad, safeLeft + 8);
    const rightEdgePad = Math.max(baseEdgePad, safeRight + 8);
    let keyW: number;
    let p1X: number;
    let p2X: number;
    let videoRect: { x: number; y: number; w: number; h: number };

    if (settings.hideVideo) {
      const centerGap = Math.max(18, Math.round(width * 0.035));
      const usableW = Math.max(240, width - leftEdgePad - rightEdgePad);
      const maxSideW = Math.max(100, Math.floor((usableW - centerGap) / 2));
      const rawKeyW = Math.round(Math.max(36, Math.min(86, width * 0.075)) * scale);
      keyW = Math.max(22, Math.min(rawKeyW, Math.floor(maxSideW / 4)));
      const groupW = keyW * 4;
      const centerX = leftEdgePad + usableW / 2;
      p1X = Math.max(leftEdgePad, Math.round(centerX - centerGap / 2 - groupW));
      p2X = Math.min(width - rightEdgePad - groupW, Math.round(centerX + centerGap / 2));
      videoRect = { x: 0, y: topMargin, w: 0, h: 0 };
    } else {
      const centerMinW = Math.min(260, Math.max(110, Math.round(width * 0.24)));
      const maxSideW = Math.max(
        96,
        Math.floor((width - leftEdgePad - rightEdgePad - centerMinW - 20) / 2)
      );
      const rawKeyW = Math.round(Math.max(30, Math.min(68, width * 0.056)) * scale);
      keyW = Math.max(22, Math.min(rawKeyW, Math.floor(maxSideW / 4)));
      const groupW = keyW * 4;
      p1X = leftEdgePad;
      p2X = width - rightEdgePad - groupW;
      const vx = p1X + groupW + 10;
      const vw = Math.max(0, p2X - 10 - vx);
      videoRect = {
        x: vx,
        y: topMargin,
        w: vw,
        h: Math.max(60, height - topMargin - bottomHud),
      };
    }

    const groupW = keyW * 4;
    const p1Lanes: LaneGeometry[] = [];
    const p2Lanes: LaneGeometry[] = [];
    for (let i = 0; i < 4; i++) {
      p1Lanes.push({
        lane: i,
        x: p1X + i * keyW,
        width: keyW,
        isScratch: false,
        isBlueKey: i === 1 || i === 2,
        side: 'left',
      });
      p2Lanes.push({
        lane: i,
        x: p2X + i * keyW,
        width: keyW,
        isScratch: false,
        isBlueKey: i === 1 || i === 2,
        side: 'right',
      });
    }

    const groups: { x: number; w: number; side: 'left' | 'right' }[] = [
      { x: p1X, w: groupW, side: 'left' },
      { x: p2X, w: groupW, side: 'right' },
    ];

    // 偵測 P1 / P2 新判定觸發火花
    if (p1Engine.lastJudge && p1Engine.lastJudge.timestampMs !== this.lastJudgeId) {
      this.lastJudgeId = p1Engine.lastJudge.timestampMs;
      const lg = p1Lanes[this.normalize4KLane(p1Engine.lastJudge.lane, p1Engine.chart.keyMode)];
      if (lg && p1Engine.lastJudge.grade !== 'POOR') {
        this.spawnHitBurst(lg.x, lg.width, judgeY, p1Engine.lastJudge.grade);
      }
    }
    if (p2Engine.lastJudge && p2Engine.lastJudge.timestampMs !== this.lastJudgeIdP2) {
      this.lastJudgeIdP2 = p2Engine.lastJudge.timestampMs;
      const lg = p2Lanes[this.normalize4KLane(p2Engine.lastJudge.lane, p2Engine.chart.keyMode)];
      if (lg && p2Engine.lastJudge.grade !== 'POOR') {
        this.spawnHitBurst(lg.x, lg.width, judgeY, p2Engine.lastJudge.grade);
      }
    }

    const pxPerMs = computePxPerMs(
      trackHeight,
      settings.hiSpeed,
      mobileSettings.normalizeHiSpeed,
      0.28
    );
    const chronoState: ChronoState = extras?.chronoState ?? 'normal';

    this.drawPlayer4KField(
      ctx,
      p1Engine,
      p1Lanes,
      groups[0],
      trackTop,
      judgeY,
      keyDeckHeight,
      settings,
      songTimeMs,
      visualNowMs,
      pxPerMs,
      'P1',
      '#38bdf8',
      ['A', 'S', 'D', 'F'],
      chronoState
    );
    this.drawPlayer4KField(
      ctx,
      p2Engine,
      p2Lanes,
      groups[1],
      trackTop,
      judgeY,
      keyDeckHeight,
      settings,
      songTimeMs,
      visualNowMs,
      pxPerMs,
      'P2',
      '#fb7185',
      ['J', 'K', 'L', ';'],
      chronoState
    );

    if (chronoState !== 'normal') {
      this.drawChronoTrackEffects(
        ctx,
        groups,
        trackTop,
        trackHeight + keyDeckHeight,
        chronoState,
        extras?.chronoEnergy,
        visualNowMs
      );
    }

    // 中央 VS 徽章（隱藏影片時顯示於兩軌之間）
    if (settings.hideVideo) {
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      this.roundRect(ctx, width / 2 - 20, trackTop + trackHeight * 0.42 - 14, 40, 28, 8);
      ctx.fill();
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.8)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#facc15';
      ctx.font = '900 13px Orbitron, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('VS', width / 2, trackTop + trackHeight * 0.42);
      ctx.restore();
    }

    this.updateAndDrawParticles(ctx, dtSec);

    return {
      lanes: [...p1Lanes, ...p2Lanes],
      judgeY,
      trackTop,
      keyDeckHeight,
      isPortraitMobile,
      isCompactHeight,
      resolvedStyle: resolveTrackStyle(settings.trackStyle, width, height),
      scratchSide: settings.scratchSide ?? 'right',
      videoRect,
      groups,
    };
  }

  /**
   * 平板 180° 上下對坐決鬥模式（tabletop-180）：
   * - 上半場透過 ctx.rotate(Math.PI) 繪製倒立 P2 4K（與 mapTabletopTouch 左右鏡像完全對齊）
   * - 下半場繪製正向 P1 4K
   * - 中央顯示緊湊橫條 MV 或發光專注分隔線
   */
  private renderTabletop180(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    p1Engine: GameEngine,
    p2Engine: GameEngine,
    settings: PlayerSettings,
    songTimeMs: number,
    visualNowMs: number,
    dtSec: number,
    extras?: RenderExtras
  ): LayoutMetrics {
    const mobileSettings = settings as MobileCanvasSettings;
    const safeTop = sanitizeSafeInset(extras?.safeArea?.top);
    const safeRight = sanitizeSafeInset(extras?.safeArea?.right);
    const safeBottom = sanitizeSafeInset(extras?.safeArea?.bottom);
    const safeLeft = sanitizeSafeInset(extras?.safeArea?.left);
    const judgeOffset = clampJudgeLineOffset(mobileSettings.judgeLineOffsetPx);

    const isPortraitMobile = width < 680 && height > width;
    const isCompactHeight = height < 520;
    const midY = height / 2;

    const stripH = settings.hideVideo
      ? 22
      : Math.max(58, Math.min(132, Math.round(height * 0.16)));
    const edgeSafeH = Math.max(safeLeft, safeRight);
    const edgeSafeV = Math.max(safeTop, safeBottom);
    const padX = Math.max(8, Math.round(width * 0.015), edgeSafeH + 8);
    const videoRect = settings.hideVideo
      ? { x: 0, y: Math.round(midY), w: 0, h: 0 }
      : {
          x: Math.max(padX, Math.round(width * 0.08)),
          y: Math.round(midY - stripH / 2),
          w: Math.max(120, width - Math.max(padX, Math.round(width * 0.08)) * 2),
          h: stripH,
        };

    const availW = Math.max(180, width - padX * 2);
    const keyW = Math.floor(availW / 4);
    const actualW = keyW * 4;
    const startX = Math.round((width - actualW) / 2);

    // 上下半場對稱避開動態島 (safeTop) 與 Home Bar (safeBottom)
    const halfTrackTop = Math.round(midY + stripH / 2 + 4);
    const bottomPad = 10 + edgeSafeV;
    const availHalfH = Math.max(100, height - halfTrackTop - bottomPad);
    const keyDeckHeight = Math.max(42, Math.min(70, Math.round(availHalfH * 0.24)));
    const judgeY = Math.max(
      halfTrackTop + 60,
      height - bottomPad - keyDeckHeight - Math.min(judgeOffset, Math.max(0, availHalfH - keyDeckHeight - 60))
    );
    const halfTrackHeight = Math.max(60, judgeY - halfTrackTop);

    const lanes: LaneGeometry[] = [];
    for (let i = 0; i < 4; i++) {
      lanes.push({
        lane: i,
        x: startX + i * keyW,
        width: keyW,
        isScratch: false,
        isBlueKey: i === 1 || i === 2,
        side: 'left',
      });
    }
    const group: { x: number; w: number; side: 'left' | 'right' } = {
      x: startX,
      w: actualW,
      side: 'left',
    };

    // 偵測 P1 / P2 判定觸發火花（P2 座標映回螢幕上半場並反轉粒子重力方向）
    if (p1Engine.lastJudge && p1Engine.lastJudge.timestampMs !== this.lastJudgeId) {
      this.lastJudgeId = p1Engine.lastJudge.timestampMs;
      const lg = lanes[this.normalize4KLane(p1Engine.lastJudge.lane, p1Engine.chart.keyMode)];
      if (lg && p1Engine.lastJudge.grade !== 'POOR') {
        this.spawnHitBurst(lg.x, lg.width, judgeY, p1Engine.lastJudge.grade, false);
      }
    }
    if (p2Engine.lastJudge && p2Engine.lastJudge.timestampMs !== this.lastJudgeIdP2) {
      this.lastJudgeIdP2 = p2Engine.lastJudge.timestampMs;
      const lg = lanes[this.normalize4KLane(p2Engine.lastJudge.lane, p2Engine.chart.keyMode)];
      if (lg && p2Engine.lastJudge.grade !== 'POOR') {
        const screenX = width - (lg.x + lg.width);
        const screenJudgeY = height - judgeY;
        this.spawnHitBurst(screenX, lg.width, screenJudgeY, p2Engine.lastJudge.grade, true);
      }
    }

    // 半屏高度依有效軌道高度正規化視讀時間（關閉 normalizeHiSpeed 才回退舊的 0.2 * hiSpeed）
    const pxPerMs = computePxPerMs(
      halfTrackHeight,
      settings.hiSpeed,
      mobileSettings.normalizeHiSpeed,
      0.2
    );
    const chronoState: ChronoState = extras?.chronoState ?? 'normal';

    // 下半場：正向 P1 4K
    this.drawPlayer4KField(
      ctx,
      p1Engine,
      lanes,
      group,
      halfTrackTop,
      judgeY,
      keyDeckHeight,
      settings,
      songTimeMs,
      visualNowMs,
      pxPerMs,
      'P1',
      '#38bdf8',
      ['1', '2', '3', '4'],
      chronoState
    );

    // 上半場：旋轉 180° 繪製倒立 P2 4K
    ctx.save();
    ctx.translate(width, height);
    ctx.rotate(Math.PI);
    this.drawPlayer4KField(
      ctx,
      p2Engine,
      lanes,
      group,
      halfTrackTop,
      judgeY,
      keyDeckHeight,
      settings,
      songTimeMs,
      visualNowMs,
      pxPerMs,
      'P2',
      '#fb7185',
      ['1', '2', '3', '4'],
      chronoState
    );
    ctx.restore();

    // 中央緊湊橫條 MV 邊框或專注對決分隔線
    ctx.save();
    if (settings.hideVideo) {
      ctx.fillStyle = 'rgba(2, 6, 23, 0.92)';
      ctx.fillRect(startX, midY - stripH / 2, actualW, stripH);

      const divGrad = ctx.createLinearGradient(startX, midY, startX + actualW, midY);
      divGrad.addColorStop(0, '#38bdf8');
      divGrad.addColorStop(0.5, '#facc15');
      divGrad.addColorStop(1, '#fb7185');
      ctx.strokeStyle = divGrad;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(startX, midY);
      ctx.lineTo(startX + actualW, midY);
      ctx.stroke();

      ctx.fillStyle = '#0f172a';
      this.roundRect(ctx, width / 2 - 48, midY - 10, 96, 20, 6);
      ctx.fill();
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.75)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.fillStyle = '#fef08a';
      ctx.font = '800 10px Orbitron, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('180° DUEL', width / 2, midY + 0.5);
    } else {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.65)';
      ctx.lineWidth = 2;
      ctx.strokeRect(videoRect.x, videoRect.y, videoRect.w, videoRect.h);
    }
    ctx.restore();

    this.updateAndDrawParticles(ctx, dtSec);

    return {
      lanes,
      judgeY,
      trackTop: 0,
      keyDeckHeight,
      isPortraitMobile,
      isCompactHeight,
      resolvedStyle: resolveTrackStyle(settings.trackStyle, width, height),
      scratchSide: settings.scratchSide ?? 'right',
      videoRect,
      groups: [group],
    };
  }

  private normalize4KLane(lane: number, keyMode: KeyMode): number {
    if (keyMode === '4k') {
      return Math.max(0, Math.min(3, lane));
    }
    if (lane <= 0) return 0;
    return Math.max(0, Math.min(3, Math.floor(((lane - 1) * 4) / 5)));
  }

  /**
   * 繪製單側 4K 對戰場地（供 versus-split 左右雙場與 tabletop-180 上下對坐共用）
   */
  private drawPlayer4KField(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    lanes: LaneGeometry[],
    grp: { x: number; w: number; side: 'left' | 'right' },
    trackTop: number,
    judgeY: number,
    keyDeckHeight: number,
    settings: PlayerSettings,
    songTimeMs: number,
    visualNowMs: number,
    pxPerMs: number,
    playerLabel: 'P1' | 'P2',
    accentColor: string,
    keyLabels: readonly [string, string, string, string],
    chronoState: ChronoState
  ): void {
    const trackHeight = Math.max(40, judgeY - trackTop);
    const isOverclock = chronoState === 'overclock';

    // 1. 軌道背板與外框
    ctx.save();
    ctx.fillStyle = `rgba(5, 8, 18, ${settings.laneOpacity})`;
    ctx.fillRect(grp.x, trackTop, grp.w, trackHeight + keyDeckHeight);
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 2;
    ctx.strokeRect(grp.x, trackTop, grp.w, trackHeight + keyDeckHeight);
    ctx.restore();

    // 2. 軌道分隔線與光柱
    for (const lg of lanes) {
      if (lg.isBlueKey) {
        ctx.fillStyle =
          playerLabel === 'P1' ? 'rgba(56, 189, 248, 0.07)' : 'rgba(244, 63, 94, 0.07)';
        ctx.fillRect(lg.x, trackTop, lg.width, trackHeight);
      }

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(lg.x, trackTop);
      ctx.lineTo(lg.x, judgeY);
      ctx.stroke();

      const isDown = Boolean(engine.lanePressed[lg.lane]);
      const sinceFlash = visualNowMs - (engine.laneFlashTime[lg.lane] ?? -9999);
      const beamAlpha = isDown ? 0.52 : Math.max(0, 0.4 * (1 - sinceFlash / 140));
      if (beamAlpha > 0.01) {
        const beamH = Math.min(trackHeight, 200);
        const rgb = playerLabel === 'P1' ? '56, 189, 248' : '251, 113, 133';
        const bx = lg.x + 1;
        const bw = lg.width - 2;
        const seg1 = Math.round(beamH * 0.34);
        const seg2 = Math.round(beamH * 0.68);
        ctx.fillStyle = `rgba(${rgb}, ${(beamAlpha * 0.22).toFixed(3)})`;
        ctx.fillRect(bx, judgeY - beamH, bw, beamH - seg2);
        ctx.fillStyle = `rgba(${rgb}, ${(beamAlpha * 0.54).toFixed(3)})`;
        ctx.fillRect(bx, judgeY - seg2, bw, seg2 - seg1);
        ctx.fillStyle = `rgba(${rgb}, ${beamAlpha.toFixed(3)})`;
        ctx.fillRect(bx, judgeY - seg1, bw, seg1);
      }
    }

    // 3. 小節線（合併為最多 2 次 stroke）
    const bpm = engine.chart.bpm || 128;
    const beatMs = 60_000 / bpm;
    const visibleMs = trackHeight / pxPerMs + 160;
    const startBeat = Math.max(0, Math.floor((songTimeMs - 100) / beatMs));
    const endBeat = Math.ceil((songTimeMs + visibleMs) / beatMs);
    let hasMeasure = false;
    ctx.beginPath();
    for (let b = startBeat; b <= endBeat; b++) {
      if (b % 4 !== 0) continue;
      const y = judgeY - (b * beatMs - songTimeMs) * pxPerMs;
      if (y < trackTop || y > judgeY) continue;
      hasMeasure = true;
      ctx.moveTo(grp.x + 1, y);
      ctx.lineTo(grp.x + grp.w - 1, y);
    }
    if (hasMeasure) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.34)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    let hasBeat = false;
    ctx.beginPath();
    for (let b = startBeat; b <= endBeat; b++) {
      if (b % 4 === 0) continue;
      const y = judgeY - (b * beatMs - songTimeMs) * pxPerMs;
      if (y < trackTop || y > judgeY) continue;
      hasBeat = true;
      ctx.moveTo(grp.x + 1, y);
      ctx.lineTo(grp.x + grp.w - 1, y);
    }
    if (hasBeat) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // 4. 判定線
    ctx.fillStyle =
      playerLabel === 'P1' ? 'rgba(56, 189, 248, 0.28)' : 'rgba(244, 63, 94, 0.28)';
    ctx.fillRect(grp.x + 1, judgeY - 6, grp.w - 2, 12);
    ctx.fillStyle = accentColor;
    ctx.fillRect(grp.x + 1, judgeY - 2.5, grp.w - 2, 5);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(grp.x + 2, judgeY - 1, grp.w - 4, 2);

    // 5. 音符繪製（二分搜尋定位可見視窗 + 裁切至該玩家軌道）
    ctx.save();
    ctx.beginPath();
    ctx.rect(grp.x, trackTop, grp.w, trackHeight + 14);
    ctx.clip();

    const noteH = trackHeight < 220 ? 12 : 14;
    const allNotes = engine.notes;
    const minSearchMs = songTimeMs - 3500;
    const maxVisibleMs = songTimeMs + (trackHeight + 60) / pxPerMs;
    let lo = 0;
    let hi = allNotes.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (allNotes[mid].timeMs < minSearchMs) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    for (let ni = lo; ni < allNotes.length; ni++) {
      const note = allNotes[ni];
      if (note.timeMs > maxVisibleMs) break;
      if (note.state === 'hit') continue;
      const mappedLane = this.normalize4KLane(note.lane, engine.chart.keyMode);
      const lg = lanes[mappedLane];
      if (!lg) continue;

      const headY = judgeY - (note.timeMs - songTimeMs) * pxPerMs;
      const tailY = note.endTimeMs
        ? judgeY - (note.endTimeMs - songTimeMs) * pxPerMs
        : headY;

      if (tailY < trackTop - 26 && headY < trackTop - 26) continue;
      if (headY > judgeY + 60 && tailY > judgeY + 60) continue;

      const drawHeadY = note.state === 'holding' ? judgeY : headY;
      const isMissed = note.state === 'missed';

      if (note.endTimeMs && note.endTimeMs > note.timeMs) {
        const bodyTop = Math.min(tailY, drawHeadY);
        const bodyHeight = Math.max(4, drawHeadY - bodyTop);
        const pad = 6;
        ctx.fillStyle = isMissed
          ? 'rgba(100,116,139,0.4)'
          : lg.isBlueKey
          ? playerLabel === 'P1'
            ? 'rgba(14, 165, 233, 0.72)'
            : 'rgba(244, 63, 94, 0.72)'
          : 'rgba(203, 213, 225, 0.72)';
        ctx.fillRect(lg.x + pad, bodyTop, lg.width - pad * 2, bodyHeight);
      }

      const nx = lg.x + 3;
      const nw = lg.width - 6;
      const ny = drawHeadY - noteH / 2;
      if (isMissed) ctx.globalAlpha = 0.4;

      if (lg.isBlueKey) {
        ctx.fillStyle = playerLabel === 'P1' ? '#0ea5e9' : '#f43f5e';
        ctx.fillRect(nx, ny, nw, noteH);
        ctx.fillStyle = playerLabel === 'P1' ? '#0369a1' : '#9f1239';
        ctx.fillRect(nx, ny + noteH - 3, nw, 3);
      } else {
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(nx, ny, nw, noteH);
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(nx, ny + noteH - 3, nw, 3);
      }

      if (isOverclock && !isMissed) {
        ctx.fillStyle = '#facc15';
        ctx.fillRect(nx, ny - 1, nw, 2.5);
      }

      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.fillRect(nx + 2, ny + 2, Math.max(2, nw - 4), 2.5);

      if (isMissed) ctx.globalAlpha = 1;
    }
    ctx.restore();

    // 5a. Versus 雙人模式同樣套用 Sudden+ 簾幕（若玩家有開啟）
    const suddenRatio = clampSuddenPlusRatio(settings.suddenPlusRatio);
    if (suddenRatio > 0) {
      const mobileSettings = settings as MobileCanvasSettings;
      const effApproachMs = computeEffectiveApproachMs(
        trackHeight,
        settings.hiSpeed,
        mobileSettings.normalizeHiSpeed,
        suddenRatio
      );
      this.drawSuddenPlusCurtain(
        ctx,
        [grp],
        trackTop,
        trackHeight,
        suddenRatio,
        effApproachMs,
        false
      );
    }

    // 6. 底部 4K 按鍵盤
    const deckTop = judgeY + 3;
    const deckH = Math.max(24, keyDeckHeight - 5);
    for (let i = 0; i < lanes.length; i++) {
      const lg = lanes[i];
      const pressed = Boolean(engine.lanePressed[lg.lane]);
      const pad = 2.5;
      const kx = lg.x + pad;
      const kw = Math.max(8, lg.width - pad * 2);
      const kh = Math.max(18, deckH - 6);
      const ky = deckTop + (pressed ? 3 : 1);

      ctx.fillStyle = lg.isBlueKey
        ? pressed
          ? accentColor
          : playerLabel === 'P1'
          ? '#162c49'
          : '#3b1022'
        : pressed
        ? '#f1f5f9'
        : '#273549';
      this.roundRect(ctx, kx, ky, kw, kh, 5);
      ctx.fill();
      ctx.strokeStyle = pressed ? '#ffffff' : accentColor;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.fillStyle = pressed ? '#0f172a' : '#e2e8f0';
      ctx.font = `700 ${lg.width >= 60 ? 13 : 11}px Orbitron, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(keyLabels[i] ?? '', kx + kw / 2, ky + kh * 0.58);
    }

    // 7. 頂部玩家分數列
    ctx.save();
    ctx.fillStyle = 'rgba(2, 6, 23, 0.78)';
    ctx.fillRect(grp.x + 1, trackTop + 1, grp.w - 2, 24);
    ctx.fillStyle = accentColor;
    ctx.font = '800 11px Orbitron, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(playerLabel, grp.x + 7, trackTop + 13);

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'right';
    ctx.fillText(
      `${engine.score.toLocaleString()}  ${engine.getAccuracy().toFixed(1)}%`,
      grp.x + grp.w - 7,
      trackTop + 13
    );
    ctx.restore();

    // 8. 該玩家獨立判定與 Combo 顯示
    const judge = engine.lastJudge;
    if (judge) {
      const elapsed = visualNowMs - judge.timestampMs;
      if (elapsed <= 480) {
        const alpha = elapsed > 310 ? Math.max(0, 1 - (elapsed - 310) / 170) : 1;
        const popScale =
          elapsed < 75 ? 0.85 + (elapsed / 75) * 0.22 : Math.max(1, 1.07 - (elapsed - 75) / 160);
        const colors = JUDGE_COLORS[judge.grade];
        const cx = grp.x + grp.w / 2;
        const cy = trackTop + trackHeight * 0.55;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(cx, cy);
        ctx.scale(popScale, popScale);
        ctx.textAlign = 'center';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(2, 6, 23, 0.88)';

        const displayGrade = judge.grade === 'P-GREAT' ? 'PERFECT' : judge.grade;
        ctx.font = `900 ${grp.w < 180 ? 18 : 23}px Orbitron, sans-serif`;
        ctx.strokeText(displayGrade, 0, 0);
        ctx.fillStyle = colors.main;
        ctx.fillText(displayGrade, 0, 0);

        if (engine.combo >= 2) {
          ctx.lineWidth = 3;
          ctx.font = `900 ${grp.w < 180 ? 14 : 17}px Orbitron, sans-serif`;
          ctx.strokeText(`${engine.combo} COMBO`, 0, 22);
          ctx.fillStyle = '#f8fafc';
          ctx.fillText(`${engine.combo} COMBO`, 0, 22);
        }
        ctx.restore();
      }
    }
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
}
