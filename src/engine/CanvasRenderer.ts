import type { KeyMode, LayoutMode } from '../types/chart';
import { formatKeyCode, type JudgeGrade, type KeyBindings, type PlayerSettings } from '../types/game';
import type { GameEngine } from './GameEngine';

interface HitParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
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

/**
 * 專責 60~144Hz 高幀率繪製：
 * - 經典 BM98 單側佈局（classic-left）
 * - 對稱夾心影院佈局（split-center）
 * - 音符下落、長押光帶、小節線、按鍵光柱、轉盤動畫、判定爆炸粒子
 */
export class CanvasRenderer {
  private particles: HitParticle[] = [];
  private lastJudgeId = -1;

  public spawnHitBurst(laneX: number, laneW: number, judgeY: number, grade: JudgeGrade): void {
    const colors = JUDGE_COLORS[grade];
    const count = grade === 'P-GREAT' ? 12 : grade === 'GREAT' ? 8 : 5;
    const cx = laneX + laneW / 2;
    for (let i = 0; i < count; i++) {
      // 控制粒子上限避免大量連打時拖慢幀率
      if (this.particles.length >= 48) {
        this.particles.shift();
      }
      const angle = -Math.PI * Math.random();
      const speed = 1.8 + Math.random() * 5.0;
      this.particles.push({
        x: cx + (Math.random() - 0.5) * laneW * 0.65,
        y: judgeY,
        vx: Math.cos(angle) * speed * (Math.random() > 0.5 ? 1 : -1) * 0.85,
        vy: Math.sin(angle) * speed - 1.2,
        life: 0,
        maxLife: 0.24 + Math.random() * 0.2,
        color: i % 2 === 0 ? colors.main : colors.glow,
        size: 3 + Math.random() * 3.5,
      });
    }
  }

  public computeLayout(
    width: number,
    height: number,
    layoutMode: LayoutMode,
    keyMode: KeyMode,
    hideVideo = false,
    laneWidthScale = 1.0
  ): LayoutMetrics {
    const isPortraitMobile = width < 680 && height > width;
    const isCompactHeight = height < 520;
    const scale = Math.max(0.7, Math.min(1.4, laneWidthScale || 1.0));

    const topMargin = isCompactHeight ? 42 : 56;
    const bottomHud = isCompactHeight ? 54 : 82;
    const keyDeckHeight = isPortraitMobile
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

    // iPhone / 手機直向專屬模式：顯示影片時上影下軌；隱藏影片時軌道向上延展佔滿全高！
    if (isPortraitMobile) {
      const padX = 6;
      const availW = Math.max(240, width - padX * 2);
      const videoH = hideVideo
        ? 0
        : Math.min(Math.round(availW * (9 / 16)), Math.round(height * 0.31));
      const videoRect = { x: padX, y: topMargin, w: availW, h: videoH };
      const trackTop = hideVideo ? topMargin : topMargin + videoH + 10;
      const judgeY = height - bottomHud - keyDeckHeight;

      if (keyMode === '5k+s') {
        const scratchW = Math.round(availW * 0.21);
        const keyW = Math.floor((availW - scratchW) / 5);
        const totalW = scratchW + keyW * 5;
        let cursor = Math.round((width - totalW) / 2);
        const startX = cursor;
        const specs = [
          { lane: 0, w: scratchW, isScratch: true, isBlue: false },
          { lane: 1, w: keyW, isScratch: false, isBlue: false },
          { lane: 2, w: keyW, isScratch: false, isBlue: true },
          { lane: 3, w: keyW, isScratch: false, isBlue: false },
          { lane: 4, w: keyW, isScratch: false, isBlue: true },
          { lane: 5, w: keyW, isScratch: false, isBlue: false },
        ];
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
        const keyW = Math.floor(availW / 4);
        const totalW = keyW * 4;
        let cursor = Math.round((width - totalW) / 2);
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
        videoRect,
        groups,
      };
    }

    const judgeY = height - bottomHud - keyDeckHeight;
    const trackTop = topMargin;

    // 橫向／平板／桌機隱藏影片專注模式：佔滿約 82% 寬度（可再依 laneWidthScale 放大），手指敲擊寬大超好按！
    if (hideVideo) {
      const safeSidePad = Math.max(24, Math.round(width * 0.055));
      const maxUsableW = Math.max(280, width - safeSidePad * 2);
      const baseTotalW = Math.min(maxUsableW, Math.min(960, Math.round(width * 0.82)));
      const totalW = Math.max(280, Math.min(width - 20, Math.round(baseTotalW * scale)));

      if (keyMode === '5k+s') {
        const scratchW = Math.round(totalW * 0.21);
        const keyW = Math.floor((totalW - scratchW) / 5);
        const actualW = scratchW + keyW * 5;
        let cursor = Math.round((width - actualW) / 2);
        const startX = cursor;
        const specs = [
          { lane: 0, w: scratchW, isScratch: true, isBlue: false },
          { lane: 1, w: keyW, isScratch: false, isBlue: false },
          { lane: 2, w: keyW, isScratch: false, isBlue: true },
          { lane: 3, w: keyW, isScratch: false, isBlue: false },
          { lane: 4, w: keyW, isScratch: false, isBlue: true },
          { lane: 5, w: keyW, isScratch: false, isBlue: false },
        ];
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
        let cursor = Math.round((width - actualW) / 2);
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
      return {
        lanes,
        judgeY,
        trackTop,
        keyDeckHeight,
        isPortraitMobile: false,
        isCompactHeight,
        videoRect: { x: 0, y: topMargin, w: 0, h: 0 },
        groups,
      };
    }

    if (layoutMode === 'classic-left') {
      const sidePad = Math.max(12, Math.round(width * 0.02));
      const maxTrackW = Math.max(220, width - sidePad * 2 - 190);
      if (keyMode === '5k+s') {
        const rawScratchW = Math.round(Math.max(58, Math.min(104, width * 0.082)) * scale);
        const rawKeyW = Math.round(Math.max(46, Math.min(78, width * 0.058)) * scale);
        const shrink = rawScratchW + rawKeyW * 5 > maxTrackW ? maxTrackW / (rawScratchW + rawKeyW * 5) : 1;
        const scratchW = Math.floor(rawScratchW * shrink);
        const keyW = Math.floor(rawKeyW * shrink);
        let cursor = sidePad;
        const specs = [
          { lane: 0, w: scratchW, isScratch: true, isBlue: false },
          { lane: 1, w: keyW, isScratch: false, isBlue: false },
          { lane: 2, w: keyW, isScratch: false, isBlue: true },
          { lane: 3, w: keyW, isScratch: false, isBlue: false },
          { lane: 4, w: keyW, isScratch: false, isBlue: true },
          { lane: 5, w: keyW, isScratch: false, isBlue: false },
        ];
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
        groups.push({ x: sidePad, w: cursor - sidePad, side: 'left' });
        const vx = cursor + 16;
        const vw = Math.max(180, width - vx - sidePad);
        return {
          lanes,
          judgeY,
          trackTop,
          keyDeckHeight,
          isPortraitMobile: false,
          isCompactHeight,
          videoRect: { x: vx, y: topMargin, w: vw, h: height - topMargin - bottomHud },
          groups,
        };
      } else {
        const rawKeyW = Math.round(Math.max(58, Math.min(96, width * 0.078)) * scale);
        const keyW = Math.min(rawKeyW, Math.floor(maxTrackW / 4));
        let cursor = sidePad;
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
        groups.push({ x: sidePad, w: cursor - sidePad, side: 'left' });
        const vx = cursor + 16;
        const vw = Math.max(180, width - vx - sidePad);
        return {
          lanes,
          judgeY,
          trackTop,
          keyDeckHeight,
          isPortraitMobile: false,
          isCompactHeight,
          videoRect: { x: vx, y: topMargin, w: vw, h: height - topMargin - bottomHud },
          groups,
        };
      }
    } else {
      // split-center：左右兩側軌道，正中央寬敞大螢幕播影片（支援 laneWidthScale 放大按鍵）
      const edgePad = Math.max(10, Math.round(width * 0.015));
      const maxOneSideW = Math.max(110, Math.floor((width - edgePad * 2 - 190) / 2));

      if (keyMode === '5k+s') {
        const rawScratchW = Math.round(Math.max(56, Math.min(94, width * 0.074)) * scale);
        const rawKeyW = Math.round(Math.max(48, Math.min(76, width * 0.062)) * scale);
        const shrink =
          rawScratchW + rawKeyW * 2 > maxOneSideW
            ? maxOneSideW / (rawScratchW + rawKeyW * 2)
            : 1;
        const scratchW = Math.floor(rawScratchW * shrink);
        const keyW = Math.floor(rawKeyW * shrink);

        // 左側：Scratch + K1 + K2
        let lx = edgePad;
        const leftSpecs = [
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
        const leftGroupW = lx - edgePad;
        groups.push({ x: edgePad, w: leftGroupW, side: 'left' });

        // 右側：K3 + K4 + K5（寬度比照視覺對稱）
        const rightKeyW = Math.round(leftGroupW / 3);
        const rightGroupW = rightKeyW * 3;
        const rxStart = width - edgePad - rightGroupW;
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

        const vx = edgePad + leftGroupW + 12;
        const vw = Math.max(160, rxStart - 12 - vx);
        return {
          lanes,
          judgeY,
          trackTop,
          keyDeckHeight,
          isPortraitMobile: false,
          isCompactHeight,
          videoRect: { x: vx, y: topMargin, w: vw, h: height - topMargin - bottomHud },
          groups,
        };
      } else {
        // 4K 對稱模式：左側 K1 + K2，右側 K3 + K4
        const rawKeyW = Math.round(Math.max(62, Math.min(98, width * 0.088)) * scale);
        const keyW = Math.min(rawKeyW, Math.floor(maxOneSideW / 2));
        const groupW = keyW * 2;

        lanes.push(
          { lane: 0, x: edgePad, width: keyW, isScratch: false, isBlueKey: false, side: 'left' },
          { lane: 1, x: edgePad + keyW, width: keyW, isScratch: false, isBlueKey: true, side: 'left' }
        );
        groups.push({ x: edgePad, w: groupW, side: 'left' });

        const rxStart = width - edgePad - groupW;
        lanes.push(
          { lane: 2, x: rxStart, width: keyW, isScratch: false, isBlueKey: true, side: 'right' },
          { lane: 3, x: rxStart + keyW, width: keyW, isScratch: false, isBlueKey: false, side: 'right' }
        );
        groups.push({ x: rxStart, w: groupW, side: 'right' });

        const vx = edgePad + groupW + 12;
        const vw = Math.max(160, rxStart - 12 - vx);
        return {
          lanes,
          judgeY,
          trackTop,
          keyDeckHeight,
          isPortraitMobile: false,
          isCompactHeight,
          videoRect: { x: vx, y: topMargin, w: vw, h: height - topMargin - bottomHud },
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
    dtSec: number
  ): LayoutMetrics {
    ctx.clearRect(0, 0, width, height);

    const layout = this.computeLayout(
      width,
      height,
      settings.layoutMode,
      engine.chart.keyMode,
      settings.hideVideo,
      settings.laneWidthScale
    );
    const laneMap = new Map<number, LaneGeometry>();
    for (const lg of layout.lanes) laneMap.set(lg.lane, lg);

    // 偵測新判定事件以觸發火花特效
    if (engine.lastJudge && engine.lastJudge.timestampMs !== this.lastJudgeId) {
      this.lastJudgeId = engine.lastJudge.timestampMs;
      const lg = laneMap.get(engine.lastJudge.lane);
      if (lg && engine.lastJudge.grade !== 'POOR') {
        this.spawnHitBurst(lg.x, lg.width, layout.judgeY, engine.lastJudge.grade);
      }
    }

    // 下落速度：pixels per ms
    const pxPerMs = 0.28 * settings.hiSpeed;
    const trackHeight = layout.judgeY - layout.trackTop;

    // 1. 繪製軌道外框與半透明深色背板
    for (const grp of layout.groups) {
      ctx.save();
      ctx.fillStyle = `rgba(5, 8, 18, ${settings.laneOpacity})`;
      ctx.fillRect(grp.x, layout.trackTop, grp.w, trackHeight + layout.keyDeckHeight);

      // 霓虹側邊框發光
      const borderGrad = ctx.createLinearGradient(0, layout.trackTop, 0, layout.judgeY + layout.keyDeckHeight);
      borderGrad.addColorStop(0, 'rgba(34, 211, 238, 0.25)');
      borderGrad.addColorStop(0.75, 'rgba(56, 189, 248, 0.8)');
      borderGrad.addColorStop(1, 'rgba(244, 63, 94, 0.85)');
      ctx.strokeStyle = borderGrad;
      ctx.lineWidth = 2;
      ctx.strokeRect(grp.x, layout.trackTop, grp.w, trackHeight + layout.keyDeckHeight);
      ctx.restore();
    }

    // 2. 繪製各軌底色、分隔線與按下時的光柱 (Key Beam)
    for (const lg of layout.lanes) {
      // 軌道微底色區分
      if (lg.isScratch) {
        ctx.fillStyle = 'rgba(244, 63, 94, 0.08)';
        ctx.fillRect(lg.x, layout.trackTop, lg.width, trackHeight);
      } else if (lg.isBlueKey) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.06)';
        ctx.fillRect(lg.x, layout.trackTop, lg.width, trackHeight);
      }

      // 軌道分隔線
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(lg.x, layout.trackTop);
      ctx.lineTo(lg.x, layout.judgeY);
      ctx.stroke();

      // 按鍵光柱 (Key Beam)
      const isDown = engine.lanePressed[lg.lane];
      const sinceFlash = visualNowMs - engine.laneFlashTime[lg.lane];
      const beamAlpha = isDown ? 0.55 : Math.max(0, 0.42 * (1 - sinceFlash / 140));

      if (beamAlpha > 0.01) {
        const beamH = Math.min(trackHeight, 260);
        const grad = ctx.createLinearGradient(0, layout.judgeY, 0, layout.judgeY - beamH);
        const beamColor = lg.isScratch
          ? `rgba(244, 63, 94, ${beamAlpha})`
          : lg.isBlueKey
          ? `rgba(56, 189, 248, ${beamAlpha})`
          : `rgba(226, 232, 240, ${beamAlpha * 0.88})`;
        grad.addColorStop(0, beamColor);
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(lg.x + 1, layout.judgeY - beamH, lg.width - 2, beamH);
      }
    }

    // 3. 繪製小節線（Measure Bar Lines）
    this.drawBeatLines(ctx, layout, engine, songTimeMs, pxPerMs);

    // 4. 繪製判定線（零 shadowBlur 雙層發光霓虹橫條，速度提升 20 倍）
    for (const grp of layout.groups) {
      ctx.fillStyle = 'rgba(244, 63, 94, 0.28)';
      ctx.fillRect(grp.x + 1, layout.judgeY - 7, grp.w - 2, 14);
      ctx.fillStyle = '#fb7185';
      ctx.fillRect(grp.x + 1, layout.judgeY - 3, grp.w - 2, 6);
      ctx.fillStyle = '#fff1f2';
      ctx.fillRect(grp.x + 2, layout.judgeY - 1, grp.w - 4, 2);
    }

    // 5. 繪製音符（包含長押尾帶與單鍵；完全避免每顆建立 Gradient 與 shadowBlur）
    ctx.save();
    ctx.beginPath();
    for (const grp of layout.groups) {
      ctx.rect(grp.x, layout.trackTop, grp.w, trackHeight + 16);
    }
    ctx.clip();

    const noteH = settings.hideVideo ? 18 : 15;
    for (const note of engine.notes) {
      if (note.state === 'hit') continue;
      const lg = laneMap.get(note.lane);
      if (!lg) continue;

      const headY = layout.judgeY - (note.timeMs - songTimeMs) * pxPerMs;
      const tailY = note.endTimeMs
        ? layout.judgeY - (note.endTimeMs - songTimeMs) * pxPerMs
        : headY;

      if (tailY < layout.trackTop - 30 && headY < layout.trackTop - 30) continue;
      if (headY > layout.judgeY + 80 && tailY > layout.judgeY + 80) continue;

      const drawHeadY = note.state === 'holding' ? layout.judgeY : headY;
      const isMissed = note.state === 'missed';

      // 長押本體光帶（使用雙層純色取代每顆 Gradient）
      if (note.endTimeMs && note.endTimeMs > note.timeMs) {
        const bodyTop = Math.min(tailY, drawHeadY);
        const bodyHeight = Math.max(4, drawHeadY - bodyTop);
        const pad = lg.isScratch ? 8 : 7;

        ctx.fillStyle = isMissed
          ? 'rgba(100,116,139,0.4)'
          : lg.isScratch
          ? 'rgba(244, 63, 94, 0.72)'
          : lg.isBlueKey
          ? 'rgba(14, 165, 233, 0.72)'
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
        ctx.fillRect(lg.x + pad + 4, bodyTop, Math.max(2, lg.width - (pad + 4) * 2), bodyHeight);

        // 長押尾端帽蓋
        ctx.fillStyle = lg.isScratch ? '#fda4af' : lg.isBlueKey ? '#7dd3fc' : '#ffffff';
        ctx.fillRect(lg.x + pad - 1, bodyTop - 3, lg.width - (pad - 1) * 2, 5);
      }

      // 單鍵 / 長押起點頭塊（零 shadowBlur 高速立體條）
      const nx = lg.x + 3;
      const nw = lg.width - 6;
      const ny = drawHeadY - noteH / 2;

      if (isMissed) ctx.globalAlpha = 0.4;

      if (lg.isScratch) {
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

      if (isMissed) ctx.globalAlpha = 1;
    }
    ctx.restore();

    // 6. 繪製底部街機按鍵盤與旋轉黑膠轉盤底座
    this.drawKeyDeck(ctx, layout, engine, settings.keyBindings);

    // 7. 更新與繪製命中爆發粒子
    this.updateAndDrawParticles(ctx, dtSec);

    // 8. 繪製判定大字、Combo 與 FAST/SLOW 提示
    this.drawJudgeFeedback(ctx, layout, engine, settings, visualNowMs);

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

    for (let b = startBeat; b <= endBeat; b++) {
      const t = b * beatMs;
      const y = layout.judgeY - (t - songTimeMs) * pxPerMs;
      if (y < layout.trackTop || y > layout.judgeY) continue;
      const isMeasure = b % 4 === 0;
      ctx.strokeStyle = isMeasure ? 'rgba(148, 163, 184, 0.36)' : 'rgba(148, 163, 184, 0.1)';
      ctx.lineWidth = isMeasure ? 1.5 : 1;
      for (const grp of layout.groups) {
        ctx.beginPath();
        ctx.moveTo(grp.x + 1, y);
        ctx.lineTo(grp.x + grp.w - 1, y);
        ctx.stroke();
      }
    }
  }

  private drawKeyDeck(
    ctx: CanvasRenderingContext2D,
    layout: LayoutMetrics,
    engine: GameEngine,
    bindings: KeyBindings
  ): void {
    const deckTop = layout.judgeY + 4;
    const deckH = layout.keyDeckHeight - 6;
    const labels =
      engine.chart.keyMode === '5k+s'
        ? bindings['5k+s'].lanes.map(formatKeyCode)
        : bindings['4k'].lanes.map(formatKeyCode);

    for (const lg of layout.lanes) {
      const pressed = engine.lanePressed[lg.lane];
      const label = labels[lg.lane] ?? '';

      if (lg.isScratch) {
        // 繪製經典 BM98 旋轉黑膠轉盤
        const cx = lg.x + lg.width / 2;
        const cy = deckTop + deckH / 2;
        const radius = Math.min(lg.width * 0.42, deckH * 0.44);

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(engine.scratchAngle);

        // 外發光環
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
        ctx.fillStyle = pressed ? '#3b0a18' : '#111827';
        ctx.fill();
        ctx.lineWidth = pressed ? 3.5 : 2.2;
        ctx.strokeStyle = pressed ? '#fb7185' : '#f43f5e';
        ctx.stroke();

        // 唱片紋路與定位標記線
        ctx.beginPath();
        ctx.arc(0, 0, radius * 0.68, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.45)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(0, -radius * 0.88);
        ctx.lineTo(0, -radius * 0.25);
        ctx.strokeStyle = '#fda4af';
        ctx.lineWidth = 3;
        ctx.stroke();

        // 唱片中心軸
        ctx.beginPath();
        ctx.arc(0, 0, radius * 0.22, 0, Math.PI * 2);
        ctx.fillStyle = pressed ? '#fda4af' : '#f43f5e';
        ctx.fill();
        ctx.restore();

        // 鍵位標籤
        ctx.fillStyle = '#fecdd3';
        ctx.font = '700 10px Orbitron, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(label, cx, deckTop + deckH - 3);
      } else {
        // 街機發光琴鍵（零 shadowBlur 高速繪製）
        const pad = 3;
        const kx = lg.x + pad;
        const kw = lg.width - pad * 2;
        const kh = deckH - 8;
        const ky = deckTop + (pressed ? 4 : 2);

        if (pressed) {
          ctx.fillStyle = lg.isBlueKey ? 'rgba(56, 189, 248, 0.35)' : 'rgba(255, 255, 255, 0.32)';
          ctx.fillRect(kx - 2, ky - 2, kw + 4, kh + 4);
        }
        ctx.fillStyle = lg.isBlueKey
          ? pressed
            ? '#38bdf8'
            : '#162c49'
          : pressed
          ? '#f1f5f9'
          : '#273549';
        this.roundRect(ctx, kx, ky, kw, kh, 6);
        ctx.fill();

        ctx.strokeStyle = pressed
          ? '#ffffff'
          : lg.isBlueKey
          ? 'rgba(56, 189, 248, 0.6)'
          : 'rgba(226, 232, 240, 0.38)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = pressed ? '#0f172a' : lg.isBlueKey ? '#bae6fd' : '#e2e8f0';
        ctx.font = `700 ${lg.width >= 100 ? 16 : 13}px Orbitron, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(label, kx + kw / 2, ky + kh - Math.round(kh * 0.22));
      }
    }
  }

  private drawJudgeFeedback(
    ctx: CanvasRenderingContext2D,
    layout: LayoutMetrics,
    engine: GameEngine,
    settings: PlayerSettings,
    visualNowMs: number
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

    const colors = JUDGE_COLORS[judge.grade];

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, cy);
    ctx.scale(popScale, popScale);
    ctx.textAlign = 'center';

    // PERFECT (原 P-GREAT) 彩虹閃耀感（用粗描邊取代昂貴的文字 shadowBlur）
    const flash = judge.grade === 'P-GREAT' && Math.floor(visualNowMs / 45) % 2 === 0;
    const displayGrade = judge.grade === 'P-GREAT' ? 'PERFECT' : judge.grade;
    ctx.lineJoin = 'round';
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(2, 6, 23, 0.85)';
    ctx.font = '900 30px Orbitron, sans-serif';
    ctx.strokeText(displayGrade, 0, 0);
    ctx.fillStyle = flash ? '#ffffff' : colors.main;
    ctx.fillText(displayGrade, 0, 0);

    // Combo 數字
    if (engine.combo >= 2) {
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
      ctx.lineWidth = 3;
      ctx.font = '700 12px Orbitron, sans-serif';
      ctx.strokeText(fsText, 0, -28);
      ctx.fillStyle = isFast ? '#7dd3fc' : '#fda4af';
      ctx.fillText(fsText, 0, -28);
    }

    ctx.restore();
  }

  private updateAndDrawParticles(ctx: CanvasRenderingContext2D, dtSec: number): void {
    if (this.particles.length === 0) return;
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
      p.vy += 0.14 * (dtSec * 60);

      const alpha = 1 - p.life / p.maxLife;
      const sz = p.size * alpha;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - sz, p.y - sz, sz * 2, sz * 2);
    }
    ctx.restore();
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
