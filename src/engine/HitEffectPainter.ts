import type { JudgeGrade } from '../types/game';
import { paintHitFrame } from './HitArt';
import { DEFAULT_HIT_EFFECT, type HitEffect, type HitIntensity } from './HitEffects';

const FRAMES = 48;
const COLUMNS = 8;
const W = 128;
const H = 100;
const BASELINE = 80;
const SCALE = 2;
const INTENSITY = {
  soft: { scale: .72, opacity: .66 },
  normal: { scale: 1, opacity: .93 },
  strong: { scale: 1.23, opacity: 1 },
};

// Only cache the equipped animation, once for both players. Previews draw
// directly so browsing the catalog doesn't allocate dozens of animation sheets.
function buildSheet(effect: HitEffect): HTMLCanvasElement | null {
  if (effect.id === 'classic' || effect.id === 'off' || typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = COLUMNS * W * SCALE;
  canvas.height = FRAMES / COLUMNS * H * SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(SCALE, SCALE);
  for (let frame = 0; frame < FRAMES; frame++) {
    ctx.save();
    ctx.translate(frame % COLUMNS * W + W / 2, Math.floor(frame / COLUMNS) * H + BASELINE);
    ctx.beginPath();
    ctx.rect(-W / 2, -BASELINE, W, H);
    ctx.clip();
    paintHitFrame(ctx, effect, frame / FRAMES);
    ctx.restore();
  }
  return canvas;
}

export class HitEffectPainter {
  private readonly sheet: HTMLCanvasElement | null;

  constructor(readonly effect: HitEffect = DEFAULT_HIT_EFFECT, cache = true) {
    this.sheet = cache ? buildSheet(effect) : null;
  }

  /** Returns the width of the affected square, centered horizontally on the lane. */
  draw(
    ctx: CanvasRenderingContext2D, x: number, judgeY: number, laneWidth: number,
    ageMs: number, grade: JudgeGrade, intensity: HitIntensity, maxScale = 1.45
  ): number {
    if (this.effect.id === 'off' || grade === 'BAD' || grade === 'POOR' || ageMs >= this.effect.duration) return 0;
    const progress = Math.max(0, ageMs) / this.effect.duration;
    const strength = INTENSITY[intensity];
    const gradeScale = grade === 'P-GREAT' ? 1 : grade === 'GREAT' ? .88 : .72;
    const scale = Math.min(maxScale, Math.max(.56, Math.min(1.17, laneWidth / 53)) * strength.scale * gradeScale);
    ctx.save();
    ctx.globalAlpha *= strength.opacity;
    ctx.translate(x, judgeY);
    ctx.scale(scale, scale);
    if (this.sheet) {
      const frame = Math.floor(progress * FRAMES);
      ctx.drawImage(this.sheet,
        frame % COLUMNS * W * SCALE, Math.floor(frame / COLUMNS) * H * SCALE, W * SCALE, H * SCALE,
        -W / 2, -BASELINE, W, H);
    } else {
      paintHitFrame(ctx, this.effect, progress, grade);
    }
    ctx.restore();
    return W * scale;
  }
}
