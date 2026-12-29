import type { LaneSkin, LaneSkinId } from './LaneSkins';

// Deterministic pseudo-random helper so offscreen caches & tests are 100% reproducible.
function seed(n: number): number {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function hexToRgba(hex: string, alpha: number): string {
  if (!hex.startsWith('#') || (hex.length !== 7 && hex.length !== 4)) return hex;
  const full = hex.length === 4 ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}` : hex;
  const r = parseInt(full.slice(1, 3), 16);
  const g = parseInt(full.slice(3, 5), 16);
  const b = parseInt(full.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

/**
 * Paints the decorative pattern of a lane skin inside the rectangle `(x, y, w, h)`.
 * Every non-classic skin draws distinct procedural geometry with zero shadowBlur and zero allocations.
 */
export function paintLanePattern(
  ctx: CanvasRenderingContext2D,
  id: LaneSkinId,
  colors: LaneSkin['colors'],
  x: number,
  y: number,
  w: number,
  h: number
): void {
  if (id === 'classic' || w <= 2 || h <= 2) return;
  const p = colors.pattern;
  const alt = colors.patternAlt;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  switch (id) {
    // ── 霓虹 ──
    case 'cyber-grid': {
      ctx.strokeStyle = p;
      ctx.lineWidth = 1;
      const stepY = Math.max(18, Math.round(h / 11));
      ctx.beginPath();
      for (let py = y + stepY; py < y + h; py += stepY) {
        ctx.moveTo(x, py);
        ctx.lineTo(x + w, py);
      }
      ctx.stroke();
      ctx.strokeStyle = alt;
      ctx.beginPath();
      const stepX = Math.max(20, Math.round(w / 5));
      for (let px = x + stepX; px < x + w; px += stepX) {
        ctx.moveTo(px, y);
        ctx.lineTo(px, y + h);
      }
      ctx.stroke();
      // Subtle top vanishing V lines
      ctx.strokeStyle = p;
      ctx.beginPath();
      ctx.moveTo(x + w * 0.5, y);
      ctx.lineTo(x, y + h);
      ctx.moveTo(x + w * 0.5, y);
      ctx.lineTo(x + w, y + h);
      ctx.stroke();
      break;
    }

    case 'synthwave': {
      // Sunset horizontal strata near the lower half
      ctx.fillStyle = p;
      const bands = 8;
      for (let i = 0; i < bands; i++) {
        const by = y + h * (0.28 + i * 0.088);
        const bh = 2 + i * 1.1;
        ctx.fillRect(x, by, w, bh);
      }
      // Subtle sun disc near top center
      const sr = Math.max(12, Math.min(w * 0.28, h * 0.16));
      ctx.fillStyle = alt;
      ctx.beginPath();
      ctx.arc(x + w * 0.5, y + h * 0.26, sr, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'neon-rails': {
      // Bright twin vertical light strips inside left and right edges
      const rw = Math.max(3, Math.round(w * 0.032));
      ctx.fillStyle = p;
      ctx.fillRect(x + 4, y, rw, h);
      ctx.fillRect(x + 4 + rw + 3, y, Math.max(1, rw * 0.5), h);
      ctx.fillStyle = alt;
      ctx.fillRect(x + w - 4 - rw, y, rw, h);
      ctx.fillRect(x + w - 7 - rw * 1.5, y, Math.max(1, rw * 0.5), h);
      break;
    }

    case 'pulse-wave': {
      // Vertical equalizer bars along both sides
      const rows = Math.max(8, Math.floor(h / 14));
      for (let i = 0; i < rows; i++) {
        const ry = y + i * (h / rows) + 3;
        const barH = Math.max(3, Math.floor(h / rows) - 6);
        const lenL = Math.max(6, Math.round(w * (0.06 + 0.14 * seed(i + 3))));
        const lenR = Math.max(6, Math.round(w * (0.06 + 0.14 * seed(i + 31))));
        ctx.fillStyle = i % 3 === 0 ? alt : p;
        ctx.fillRect(x + 2, ry, lenL, barH);
        ctx.fillRect(x + w - 2 - lenR, ry, lenR, barH);
      }
      break;
    }

    case 'holo-stripe': {
      const gap = 28;
      ctx.strokeStyle = p;
      ctx.lineWidth = 6;
      ctx.beginPath();
      for (let d = -h; d < w + h; d += gap * 2) {
        ctx.moveTo(x + d, y);
        ctx.lineTo(x + d - h * 0.55, y + h);
      }
      ctx.stroke();
      ctx.strokeStyle = alt;
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let d = -h + gap; d < w + h; d += gap * 2) {
        ctx.moveTo(x + d, y);
        ctx.lineTo(x + d - h * 0.55, y + h);
      }
      ctx.stroke();
      break;
    }

    case 'laser-maze': {
      ctx.strokeStyle = p;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      const step = Math.max(26, Math.round(Math.min(w, h) * 0.34));
      for (let py = y; py < y + h + step; py += step) {
        ctx.moveTo(x, py);
        ctx.lineTo(x + w, py + step * 0.65);
        ctx.moveTo(x + w, py);
        ctx.lineTo(x, py + step * 0.65);
      }
      ctx.stroke();
      ctx.strokeStyle = alt;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + w * 0.2, y);
      ctx.lineTo(x + w * 0.8, y + h);
      ctx.moveTo(x + w * 0.8, y);
      ctx.lineTo(x + w * 0.2, y + h);
      ctx.stroke();
      break;
    }

    // ── 極簡 ──
    case 'obsidian': {
      // Hairline top-down light sheen strip + bottom vignette frame
      ctx.fillStyle = p;
      ctx.fillRect(x + w * 0.48, y, Math.max(1, w * 0.04), h);
      ctx.fillStyle = alt;
      ctx.fillRect(x + 3, y + h - 42, w - 6, 1);
      ctx.fillRect(x + 3, y + 42, w - 6, 1);
      break;
    }

    case 'blueprint': {
      ctx.strokeStyle = p;
      ctx.lineWidth = 1;
      const cell = 24;
      ctx.beginPath();
      for (let px = x + cell; px < x + w; px += cell) {
        ctx.moveTo(px, y);
        ctx.lineTo(px, y + h);
      }
      for (let py = y + cell; py < y + h; py += cell) {
        ctx.moveTo(x, py);
        ctx.lineTo(x + w, py);
      }
      ctx.stroke();
      // Crisp crosshair registration marks
      ctx.strokeStyle = alt;
      ctx.beginPath();
      for (let py = y + cell * 2; py < y + h - 10; py += cell * 3) {
        const cx = x + w * 0.5;
        ctx.moveTo(cx - 6, py);
        ctx.lineTo(cx + 6, py);
        ctx.moveTo(cx, py - 6);
        ctx.lineTo(cx, py + 6);
      }
      ctx.stroke();
      break;
    }

    case 'frosted': {
      // Soft diagonal specular sheen bands across frosted glass
      ctx.fillStyle = p;
      ctx.beginPath();
      ctx.moveTo(x, y + h * 0.12);
      ctx.lineTo(x + w, y + h * 0.02);
      ctx.lineTo(x + w, y + h * 0.18);
      ctx.lineTo(x, y + h * 0.28);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = alt;
      ctx.beginPath();
      ctx.moveTo(x, y + h * 0.56);
      ctx.lineTo(x + w, y + h * 0.44);
      ctx.lineTo(x + w, y + h * 0.52);
      ctx.lineTo(x, y + h * 0.64);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'carbon': {
      // Interlaced carbon weave blocks
      const sz = 10;
      for (let py = y; py < y + h; py += sz) {
        const row = Math.floor((py - y) / sz);
        for (let px = x + (row % 2) * sz; px < x + w; px += sz * 2) {
          ctx.fillStyle = p;
          ctx.fillRect(px, py, sz - 1, sz * 0.45);
          ctx.fillStyle = alt;
          ctx.fillRect(px + sz, py + sz * 0.5, sz - 1, sz * 0.45);
        }
      }
      break;
    }

    case 'monoline': {
      // Ultra-minimal center guide dots spaced vertically
      ctx.fillStyle = p;
      const step = 28;
      for (let py = y + 18; py < y + h - 10; py += step) {
        ctx.beginPath();
        ctx.arc(x + w * 0.5, py, 2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = alt;
      ctx.fillRect(x + 2, y + 6, w - 4, 2);
      break;
    }

    case 'measure-pro': {
      // Precision side tick ruler along both borders
      ctx.fillStyle = p;
      const step = 16;
      let idx = 0;
      for (let py = y + 8; py < y + h; py += step) {
        const tickW = idx % 4 === 0 ? 12 : idx % 2 === 0 ? 8 : 5;
        ctx.fillRect(x + 2, py, tickW, idx % 4 === 0 ? 2 : 1);
        ctx.fillRect(x + w - 2 - tickW, py, tickW, idx % 4 === 0 ? 2 : 1);
        idx++;
      }
      ctx.fillStyle = alt;
      ctx.fillRect(x + w * 0.5 - 1, y, 2, h);
      break;
    }

    // ── 和風 ──
    case 'sakura-night': {
      // Falling petal ellipses scattered reproducibly
      const count = Math.max(8, Math.min(26, Math.round((w * h) / 2200)));
      for (let i = 0; i < count; i++) {
        const px = x + 6 + seed(i * 3.1) * Math.max(4, w - 12);
        const py = y + 8 + seed(i * 7.7) * Math.max(4, h - 16);
        const r = 3 + seed(i * 5.3) * 4.5;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(seed(i * 2.9) * Math.PI);
        ctx.fillStyle = i % 3 === 0 ? alt : p;
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 1.35, r * 0.65, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      break;
    }

    case 'seigaiha': {
      // Classic concentric scalloped wave arcs
      const r = 18;
      ctx.strokeStyle = p;
      ctx.lineWidth = 1.2;
      let row = 0;
      for (let py = y + r; py < y + h + r; py += r * 0.9) {
        const offset = (row % 2) * r;
        for (let px = x - r + offset; px < x + w + r; px += r * 2) {
          ctx.beginPath();
          ctx.arc(px, py, r, Math.PI, 0);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(px, py, r * 0.56, Math.PI, 0);
          ctx.stroke();
        }
        row++;
      }
      ctx.fillStyle = alt;
      ctx.fillRect(x + 2, y + 2, w - 4, 2);
      break;
    }

    case 'asanoha': {
      // Hemp-leaf geometric diamond star lattice
      const cell = 30;
      ctx.strokeStyle = p;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let py = y; py < y + h + cell; py += cell) {
        for (let px = x; px < x + w + cell; px += cell) {
          const cx = px + cell * 0.5;
          const cy = py + cell * 0.5;
          ctx.moveTo(px, py);
          ctx.lineTo(px + cell, py + cell);
          ctx.moveTo(px + cell, py);
          ctx.lineTo(px, py + cell);
          ctx.moveTo(cx, py);
          ctx.lineTo(cx, py + cell);
          ctx.moveTo(px, cy);
          ctx.lineTo(px + cell, cy);
        }
      }
      ctx.stroke();
      ctx.fillStyle = alt;
      ctx.fillRect(x + 3, y + h * 0.5 - 1, w - 6, 2);
      break;
    }

    case 'bamboo': {
      // Vertical bamboo stalks with periodic horizontal nodes
      const cols = Math.max(2, Math.round(w / 46));
      for (let c = 0; c < cols; c++) {
        const bx = x + ((c + 0.5) / cols) * w;
        const bw = 6;
        ctx.fillStyle = p;
        ctx.fillRect(bx - bw / 2, y, bw, h);
        ctx.fillStyle = alt;
        const step = 44 + (c % 2) * 14;
        for (let ny = y + 20 + (c * 19) % 30; ny < y + h; ny += step) {
          ctx.fillRect(bx - bw * 0.9, ny, bw * 1.8, 2.5);
        }
      }
      break;
    }

    case 'torii': {
      // Shrine vermilion side pillars & subtle upper lintel bar
      const pw = Math.max(5, Math.round(w * 0.045));
      ctx.fillStyle = p;
      ctx.fillRect(x + 2, y, pw, h);
      ctx.fillRect(x + w - 2 - pw, y, pw, h);
      ctx.fillRect(x + 2, y + 10, w - 4, 6);
      ctx.fillRect(x + 8, y + 24, w - 16, 4);
      ctx.fillStyle = alt;
      ctx.fillRect(x + w * 0.5 - 8, y + 12, 16, 18);
      break;
    }

    case 'washi': {
      // Ink-wash horizontal brush strokes + delicate gold leaf flecks
      ctx.fillStyle = p;
      for (let i = 0; i < 10; i++) {
        const sy = y + seed(i * 4.3) * h;
        const sw = w * (0.45 + 0.5 * seed(i * 9.1));
        const sx = x + seed(i * 2.1) * (w - sw);
        ctx.fillRect(sx, sy, sw, 2 + seed(i * 6.5) * 6);
      }
      ctx.fillStyle = alt;
      for (let i = 0; i < 14; i++) {
        const fx = x + 4 + seed(i * 11.7) * Math.max(4, w - 8);
        const fy = y + 4 + seed(i * 13.3) * Math.max(4, h - 8);
        ctx.fillRect(fx, fy, 3, 2);
      }
      break;
    }

    // ── 奇幻 ──
    case 'starfield': {
      const count = Math.max(12, Math.min(40, Math.round((w * h) / 1400)));
      for (let i = 0; i < count; i++) {
        const sx = x + 4 + seed(i * 1.7 + 1) * Math.max(4, w - 8);
        const sy = y + 4 + seed(i * 5.9 + 2) * Math.max(4, h - 8);
        const r = seed(i * 3.3) > 0.8 ? 2.2 : 1.1;
        ctx.fillStyle = i % 4 === 0 ? alt : p;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'aurora': {
      // Sweeping diagonal translucent ribbons
      for (let i = 0; i < 3; i++) {
        const topX = x + w * (0.1 + i * 0.34);
        ctx.fillStyle = i % 2 === 0 ? p : alt;
        ctx.beginPath();
        ctx.moveTo(topX - 16, y);
        ctx.lineTo(topX + 22, y);
        ctx.quadraticCurveTo(topX + 46 - i * 18, y + h * 0.5, topX - 12, y + h);
        ctx.lineTo(topX - 42, y + h);
        ctx.quadraticCurveTo(topX + 12 - i * 18, y + h * 0.5, topX - 16, y);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }

    case 'alchemy': {
      // Concentric arcane circles & inscribed triangles centered inside the track
      const cx = x + w * 0.5;
      const cy = y + h * 0.44;
      const r = Math.max(18, Math.min(w * 0.42, h * 0.34));
      ctx.strokeStyle = p;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.78, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = alt;
      ctx.beginPath();
      for (let k = 0; k < 3; k++) {
        const a = -Math.PI / 2 + (k * Math.PI * 2) / 3;
        const px = cx + Math.cos(a) * r * 0.78;
        const py = cy + Math.sin(a) * r * 0.78;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      for (let k = 0; k < 3; k++) {
        const a = Math.PI / 2 + (k * Math.PI * 2) / 3;
        const px = cx + Math.cos(a) * r * 0.78;
        const py = cy + Math.sin(a) * r * 0.78;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
      break;
    }

    case 'crystal': {
      // Sharp angular crystal facets jutting inward from both edges
      const facets = Math.max(4, Math.floor(h / 56));
      for (let i = 0; i < facets; i++) {
        const fy = y + i * (h / facets);
        const fh = h / facets;
        const tip = 10 + seed(i * 3.7) * Math.min(28, w * 0.22);
        ctx.fillStyle = i % 2 === 0 ? p : alt;
        ctx.beginPath();
        ctx.moveTo(x, fy);
        ctx.lineTo(x + tip, fy + fh * 0.48);
        ctx.lineTo(x, fy + fh);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(x + w, fy + fh * 0.2);
        ctx.lineTo(x + w - tip * 0.9, fy + fh * 0.65);
        ctx.lineTo(x + w, fy + fh);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }

    case 'ember': {
      // Rising glowing ember specks + bottom heat fissures
      ctx.strokeStyle = p;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x + w * 0.18, y + h);
      ctx.lineTo(x + w * 0.28, y + h * 0.78);
      ctx.lineTo(x + w * 0.22, y + h * 0.62);
      ctx.moveTo(x + w * 0.76, y + h);
      ctx.lineTo(x + w * 0.66, y + h * 0.72);
      ctx.lineTo(x + w * 0.74, y + h * 0.56);
      ctx.stroke();
      for (let i = 0; i < 16; i++) {
        const ex = x + 6 + seed(i * 4.1) * Math.max(4, w - 12);
        const ey = y + h * (0.25 + 0.72 * seed(i * 8.3));
        const sz = 1.8 + seed(i * 2.3) * 2.8;
        ctx.fillStyle = i % 2 === 0 ? alt : p;
        ctx.fillRect(ex, ey, sz, sz);
      }
      break;
    }

    case 'galaxy': {
      // Elliptical stardust rings tilted diagonally
      ctx.save();
      ctx.translate(x + w * 0.5, y + h * 0.5);
      ctx.rotate(-0.42);
      ctx.strokeStyle = p;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, Math.max(18, w * 0.48), Math.max(10, h * 0.1), 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = alt;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(0, 0, Math.max(12, w * 0.34), Math.max(8, h * 0.06), 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      // Diagonal shooting dust streaks
      ctx.fillStyle = alt;
      for (let i = 0; i < 8; i++) {
        ctx.fillRect(x + seed(i * 6.1) * (w - 8), y + seed(i * 3.9) * (h - 6), 2.5, 2.5);
      }
      break;
    }

    // ── 街機 ──
    case 'retro-crt': {
      // Crisp horizontal CRT phosphor scanlines
      ctx.fillStyle = p;
      for (let py = y + 3; py < y + h; py += 6) {
        ctx.fillRect(x, py, w, 1.5);
      }
      ctx.fillStyle = alt;
      ctx.fillRect(x + 2, y + 6, 10, 2);
      ctx.fillRect(x + w - 12, y + 6, 10, 2);
      ctx.fillRect(x + 2, y + h - 8, 10, 2);
      ctx.fillRect(x + w - 12, y + h - 8, 10, 2);
      break;
    }

    case 'racing': {
      // Checkered finish band at top & bottom + racing curb stripes on edges
      const sq = 8;
      const rows = 2;
      for (let r = 0; r < rows; r++) {
        for (let px = x; px < x + w; px += sq) {
          const col = Math.floor((px - x) / sq);
          if ((r + col) % 2 === 0) {
            ctx.fillStyle = p;
            ctx.fillRect(px, y + r * sq, sq, sq);
            ctx.fillRect(px, y + h - (r + 1) * sq, sq, sq);
          }
        }
      }
      ctx.fillStyle = alt;
      for (let py = y + 20; py < y + h - 20; py += 26) {
        ctx.fillRect(x + 1, py, 4, 13);
        ctx.fillRect(x + w - 5, py, 4, 13);
      }
      break;
    }

    case 'hazard': {
      // Diagonal caution stripes inside top and bottom bands
      const bandH = 14;
      const stripe = 12;
      ctx.fillStyle = p;
      for (let d = -bandH; d < w + bandH; d += stripe * 2) {
        ctx.beginPath();
        ctx.moveTo(x + d, y);
        ctx.lineTo(x + d + stripe, y);
        ctx.lineTo(x + d + stripe - bandH, y + bandH);
        ctx.lineTo(x + d - bandH, y + bandH);
        ctx.closePath();
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(x + d, y + h - bandH);
        ctx.lineTo(x + d + stripe, y + h - bandH);
        ctx.lineTo(x + d + stripe - bandH, y + h);
        ctx.lineTo(x + d - bandH, y + h);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }

    case 'arcade-wood': {
      // Warm vertical wood-grain lines flanking the inner cabinet glass
      const sideW = Math.max(8, Math.round(w * 0.055));
      ctx.fillStyle = p;
      ctx.fillRect(x, y, sideW, h);
      ctx.fillRect(x + w - sideW, y, sideW, h);
      ctx.strokeStyle = alt;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + sideW + 2, y);
      ctx.lineTo(x + sideW + 2, y + h);
      ctx.moveTo(x + w - sideW - 2, y);
      ctx.lineTo(x + w - sideW - 2, y + h);
      ctx.stroke();
      // Subtle grain waves
      for (let i = 0; i < 6; i++) {
        const gy = y + ((i + 0.5) / 6) * h;
        ctx.fillRect(x + 2, gy, sideW - 4, 2);
        ctx.fillRect(x + w - sideW + 2, gy, sideW - 4, 2);
      }
      break;
    }

    case 'mecha': {
      // Armor plate seam lines & corner rivets
      const panelH = Math.max(48, Math.round(h / 4));
      ctx.strokeStyle = p;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let py = y + panelH; py < y + h; py += panelH) {
        ctx.moveTo(x + 3, py);
        ctx.lineTo(x + 16, py);
        ctx.lineTo(x + 22, py + 6);
        ctx.lineTo(x + w - 22, py + 6);
        ctx.lineTo(x + w - 16, py);
        ctx.lineTo(x + w - 3, py);
      }
      ctx.stroke();
      ctx.fillStyle = alt;
      for (let py = y + 10; py < y + h - 4; py += panelH) {
        ctx.beginPath();
        ctx.arc(x + 8, py, 2, 0, Math.PI * 2);
        ctx.arc(x + w - 8, py, 2, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'gold-vip': {
      // Filigree inner gold double frame & diamond center ornaments
      ctx.strokeStyle = p;
      ctx.lineWidth = 1.2;
      ctx.strokeRect(x + 6, y + 6, Math.max(0, w - 12), Math.max(0, h - 12));
      ctx.fillStyle = alt;
      const pts = [y + 18, y + h - 18];
      for (const py of pts) {
        const cx = x + w * 0.5;
        ctx.beginPath();
        ctx.moveTo(cx, py - 6);
        ctx.lineTo(cx + 8, py);
        ctx.lineTo(cx, py + 6);
        ctx.lineTo(cx - 8, py);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }

    // ── 自然 ──
    case 'deep-sea': {
      // Rising caustic bubble rings
      const count = Math.max(6, Math.min(18, Math.round((w * h) / 3000)));
      ctx.lineWidth = 1.2;
      for (let i = 0; i < count; i++) {
        const bx = x + 10 + seed(i * 4.7) * Math.max(4, w - 20);
        const by = y + 12 + seed(i * 6.3) * Math.max(4, h - 24);
        const r = 4 + seed(i * 2.1) * 9;
        ctx.strokeStyle = i % 2 === 0 ? p : alt;
        ctx.beginPath();
        ctx.arc(bx, by, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      break;
    }

    case 'rainy': {
      // Diagonal falling rain streaks
      const count = Math.max(12, Math.min(34, Math.round((w * h) / 1800)));
      ctx.lineWidth = 1.1;
      for (let i = 0; i < count; i++) {
        const rx = x + seed(i * 3.5) * w;
        const ry = y + seed(i * 8.1) * h;
        const len = 14 + seed(i * 5.2) * 20;
        ctx.strokeStyle = i % 3 === 0 ? alt : p;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - len * 0.25, ry + len);
        ctx.stroke();
      }
      break;
    }

    case 'forest': {
      // Soft floating firefly orbs & twin vine curves
      const count = Math.max(8, Math.min(20, Math.round((w * h) / 2800)));
      for (let i = 0; i < count; i++) {
        const fx = x + 8 + seed(i * 2.3 + 5) * Math.max(4, w - 16);
        const fy = y + 10 + seed(i * 9.7 + 1) * Math.max(4, h - 20);
        const r = 1.8 + seed(i * 4.4) * 3.2;
        ctx.fillStyle = p;
        ctx.beginPath();
        ctx.arc(fx, fy, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = alt;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x + 4, y);
      ctx.quadraticCurveTo(x + 14, y + h * 0.5, x + 4, y + h);
      ctx.moveTo(x + w - 4, y);
      ctx.quadraticCurveTo(x + w - 14, y + h * 0.5, x + w - 4, y + h);
      ctx.stroke();
      break;
    }

    case 'desert': {
      // Layered undulating dune curves near the lower half
      for (let i = 0; i < 4; i++) {
        const by = y + h * (0.45 + i * 0.14);
        ctx.fillStyle = i % 2 === 0 ? p : alt;
        ctx.beginPath();
        ctx.moveTo(x, by + 18);
        ctx.quadraticCurveTo(x + w * 0.35, by - 14 + i * 2, x + w * 0.72, by + 10);
        ctx.quadraticCurveTo(x + w * 0.88, by + 18, x + w, by - 4);
        ctx.lineTo(x + w, by + 26);
        ctx.lineTo(x, by + 26);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }

    case 'glacier': {
      // Crystalline ice fracture lines
      ctx.strokeStyle = p;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x + w * 0.12, y);
      ctx.lineTo(x + w * 0.32, y + h * 0.24);
      ctx.lineTo(x + w * 0.2, y + h * 0.42);
      ctx.lineTo(x + w * 0.44, y + h * 0.64);
      ctx.moveTo(x + w * 0.86, y + h * 0.08);
      ctx.lineTo(x + w * 0.64, y + h * 0.32);
      ctx.lineTo(x + w * 0.78, y + h * 0.54);
      ctx.lineTo(x + w * 0.58, y + h * 0.84);
      ctx.stroke();
      ctx.strokeStyle = alt;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + w * 0.32, y + h * 0.24);
      ctx.lineTo(x + w * 0.52, y + h * 0.28);
      ctx.moveTo(x + w * 0.64, y + h * 0.32);
      ctx.lineTo(x + w * 0.48, y + h * 0.46);
      ctx.stroke();
      break;
    }

    case 'thunder': {
      // Crisp jagged lightning bolts down the edges
      ctx.strokeStyle = p;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x + w * 0.2, y);
      ctx.lineTo(x + w * 0.1, y + h * 0.24);
      ctx.lineTo(x + w * 0.26, y + h * 0.28);
      ctx.lineTo(x + w * 0.08, y + h * 0.62);
      ctx.stroke();
      ctx.strokeStyle = alt;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x + w * 0.82, y + h * 0.14);
      ctx.lineTo(x + w * 0.92, y + h * 0.4);
      ctx.lineTo(x + w * 0.74, y + h * 0.46);
      ctx.lineTo(x + w * 0.88, y + h * 0.84);
      ctx.stroke();
      break;
    }
  }

  ctx.restore();
}

export function laneBgWithAlpha(skin: LaneSkin, alpha: number): string {
  return hexToRgba(skin.colors.bg, Math.max(0, Math.min(1, alpha)));
}

export function laneTintWithAlpha(hex: string, alpha: number): string {
  return hexToRgba(hex, Math.max(0, Math.min(1, alpha)));
}
