export type TitleIntroPhase = 'boot' | 'reveal' | 'ready';

export interface IntroProgressState {
  phase: TitleIntroPhase;
  boot01: number;
  reveal01: number;
  ready: boolean;
  loadPercent: number;
}

export const INTRO_BOOT_END_MS = 480;
export const INTRO_READY_MS = 1220;
export const INTRO_EXIT_DURATION_MS = 440;

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function easeOutCubic(t: number): number {
  const c = clamp01(t);
  return 1 - Math.pow(1 - c, 3);
}

/**
 * Pure deterministic progress calculator for the arcade opening boot & reveal sequence.
 */
export function computeIntroProgress(
  elapsedMs: number,
  reducedMotion = false
): IntroProgressState {
  if (reducedMotion) {
    return {
      phase: 'ready',
      boot01: 1,
      reveal01: 1,
      ready: true,
      loadPercent: 100,
    };
  }

  const t = Math.max(0, Number.isFinite(elapsedMs) ? elapsedMs : 0);
  const boot01 = easeOutCubic(t / INTRO_BOOT_END_MS);
  const reveal01 = easeOutCubic(
    (t - INTRO_BOOT_END_MS * 0.65) / (INTRO_READY_MS - INTRO_BOOT_END_MS * 0.65)
  );
  const loadPercent = Math.min(100, Math.round(easeOutCubic(t / (INTRO_READY_MS * 0.92)) * 100));

  if (t >= INTRO_READY_MS) {
    return {
      phase: 'ready',
      boot01: 1,
      reveal01: 1,
      ready: true,
      loadPercent: 100,
    };
  }
  if (t >= INTRO_BOOT_END_MS) {
    return {
      phase: 'reveal',
      boot01: 1,
      reveal01,
      ready: false,
      loadPercent,
    };
  }
  return {
    phase: 'boot',
    boot01,
    reveal01,
    ready: false,
    loadPercent,
  };
}

/**
 * Pure check deciding whether the page should start on the Title Intro screen
 * or jump directly to Song Select (for deep-link invites or ?skipIntro=1).
 */
export function shouldShowTitleIntro(search: string, hash: string): boolean {
  try {
    const params = new URLSearchParams(search || '');
    if (params.get('skipIntro') === '1') return false;
  } catch {
    // ignore malformed query strings
  }
  const h = (hash || '').trim();
  if (h.startsWith('#room=') || h.startsWith('#vs=') || h.startsWith('#bomb=')) {
    return false;
  }
  return true;
}

interface FloatingParticle {
  xFrac: number;
  speed: number;
  phase: number;
  size: number;
  color: string;
}

const PARTICLES: readonly FloatingParticle[] = Array.from({ length: 26 }, (_, i) => {
  const palette = ['#22d3ee', '#f43f5e', '#c084fc', '#facc15', '#34d399'];
  return {
    xFrac: ((i * 37 + 13) % 100) / 100,
    speed: 0.055 + ((i * 19) % 10) * 0.011,
    phase: ((i * 53) % 100) / 100,
    size: 2.5 + (i % 4) * 1.4,
    color: palette[i % palette.length],
  };
});

/**
 * Renders the 60-144Hz zero-shadowBlur cyber arcade stage backdrop behind TitleIntroScreen:
 * - Deep cyber radial gradient sky
 * - Diagonal sweeping stage spotlights synced to 128 BPM
 * - Scrolling 3D perspective synthwave horizon grid
 * - Concentric expanding pulse rings
 * - Rising neon diamond note particles
 * - Exit warp burst ring when START is pressed
 */
export function drawTitleBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  nowMs: number,
  boot01: number,
  exit01: number,
  reducedMotion = false
): void {
  if (width <= 0 || height <= 0) return;

  // 1. Deep arcade sky
  const bg = ctx.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0, '#04060e');
  bg.addColorStop(0.54, '#091024');
  bg.addColorStop(1, '#120820');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  const cx = width * 0.5;
  const horizonY = height * 0.66;
  const beatMs = 60_000 / 128; // 128 BPM living stage pulse
  const beatPhase = reducedMotion ? 0.35 : (((nowMs % beatMs) + beatMs) % beatMs) / beatMs;
  const beatKick = Math.pow(1 - beatPhase, 2.2);
  const fade = clamp01(boot01);

  // 2. Diagonal sweeping stage spotlights (zero shadowBlur)
  ctx.save();
  const beamCount = 4;
  const beamRgbs = ['34, 211, 238', '244, 63, 94', '192, 132, 252', '56, 189, 248'];
  const len = Math.hypot(width, height) * 1.1;
  for (let i = 0; i < beamCount; i++) {
    const fromLeft = i % 2 === 0;
    const ox = fromLeft ? width * (0.06 + i * 0.04) : width * (0.94 - i * 0.04);
    const oy = height * 1.04;
    const baseAngle = fromLeft ? -Math.PI * 0.32 : -Math.PI * 0.68;
    const sway = reducedMotion ? 0 : Math.sin(nowMs * 0.00065 + i * 1.7) * 0.22;
    const ang = baseAngle + sway;
    const spread = 0.09 + beatKick * 0.025;
    const alpha = (0.055 + beatKick * 0.055) * fade * (1 - exit01 * 0.5);

    ctx.fillStyle = `rgba(${beamRgbs[i % beamRgbs.length]}, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(ox + Math.cos(ang - spread) * len, oy + Math.sin(ang - spread) * len);
    ctx.lineTo(ox + Math.cos(ang + spread) * len, oy + Math.sin(ang + spread) * len);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // 3. Horizon glow band
  const glowGrad = ctx.createRadialGradient(
    cx,
    horizonY,
    8,
    cx,
    horizonY,
    Math.max(width, height) * 0.55
  );
  glowGrad.addColorStop(0, `rgba(34, 211, 238, ${(0.22 * fade + beatKick * 0.08).toFixed(3)})`);
  glowGrad.addColorStop(0.45, `rgba(244, 63, 94, ${(0.1 * fade).toFixed(3)})`);
  glowGrad.addColorStop(1, 'rgba(4, 6, 14, 0)');
  ctx.fillStyle = glowGrad;
  ctx.fillRect(0, 0, width, height);

  // 4. 3D Perspective Synthwave Horizon Grid (scrolling smoothly forward)
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, horizonY, width, height - horizonY);
  ctx.clip();

  const floorH = Math.max(1, height - horizonY);
  const scroll = reducedMotion ? 0 : (nowMs * 0.00055 + exit01 * 1.6) % 1;
  const hLines = 11;
  ctx.lineWidth = 1.25;
  for (let i = 0; i <= hLines; i++) {
    const u = (i + scroll) / hLines;
    const persp = Math.pow(u, 2.15);
    const y = horizonY + persp * floorH;
    const alpha = (0.08 + persp * 0.42) * fade;
    ctx.strokeStyle = `rgba(34, 211, 238, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  const vCols = 14;
  for (let c = -vCols; c <= vCols; c++) {
    const norm = c / vCols;
    const topX = cx + norm * width * 0.24;
    const botX = cx + norm * width * 1.55;
    const alpha = (0.34 - Math.abs(norm) * 0.2) * fade;
    ctx.strokeStyle =
      c % 3 === 0
        ? `rgba(244, 63, 94, ${(alpha * 0.9).toFixed(3)})`
        : `rgba(56, 189, 248, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(topX, horizonY);
    ctx.lineTo(botX, height);
    ctx.stroke();
  }
  ctx.restore();

  // Crisp horizon laser line
  ctx.fillStyle = `rgba(34, 211, 238, ${(0.55 * fade + beatKick * 0.25).toFixed(3)})`;
  ctx.fillRect(0, horizonY - 1, width, 2);

  // 5. Concentric BPM Pulse Rings behind the central logo
  const ringCy = height * 0.39;
  const maxRingR = Math.min(width, height) * 0.46;
  ctx.save();
  for (let r = 0; r < 3; r++) {
    const p = reducedMotion ? 0.3 + r * 0.25 : (((nowMs / 2400) + r / 3) % 1);
    const radius = 36 + p * maxRingR;
    const alpha = (1 - p) * 0.24 * fade;
    ctx.strokeStyle = r % 2 === 0 ? `rgba(34, 211, 238, ${alpha.toFixed(3)})` : `rgba(244, 63, 94, ${alpha.toFixed(3)})`;
    ctx.lineWidth = 2 - p;
    ctx.beginPath();
    ctx.arc(cx, ringCy, radius, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  // 6. Rising neon diamond note particles
  if (!reducedMotion) {
    ctx.save();
    for (let i = 0; i < PARTICLES.length; i++) {
      const pt = PARTICLES[i];
      const travel = (pt.phase + (nowMs * 0.001) * pt.speed) % 1;
      const x = pt.xFrac * width;
      const y = height * (1.02 - travel * 1.06);
      const alpha = Math.sin(travel * Math.PI) * 0.55 * fade;
      const sz = pt.size;
      ctx.fillStyle = pt.color;
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.beginPath();
      ctx.moveTo(x, y - sz);
      ctx.lineTo(x + sz * 0.72, y);
      ctx.lineTo(x, y + sz);
      ctx.lineTo(x - sz * 0.72, y);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // 7. Exit warp shockwave ring when START is pressed
  if (exit01 > 0) {
    const p = easeOutCubic(exit01);
    const maxR = Math.hypot(width, height) * 0.75;
    ctx.save();
    ctx.strokeStyle = `rgba(34, 211, 238, ${((1 - p) * 0.9).toFixed(3)})`;
    ctx.lineWidth = 10 * (1 - p * 0.6);
    ctx.beginPath();
    ctx.arc(cx, ringCy, 40 + p * maxR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = `rgba(250, 204, 21, ${((1 - p) * 0.75).toFixed(3)})`;
    ctx.lineWidth = 4 * (1 - p * 0.5);
    ctx.beginPath();
    ctx.arc(cx, ringCy, 20 + p * maxR * 0.78, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}
