import { paintNoteArt } from './NoteArt';
import { DEFAULT_NOTE_SKIN, type NoteRole, type NoteSkin } from './NoteSkins';

type NoteStyle = 'classic' | 'wide' | 'versus';

const CLASSIC = {
  main:    ['#ffffff', '#cbd5e1', '#475569'],
  accent:  ['#7dd3fc', '#2563eb', '#1e3a8a'],
  scratch: ['#fda4af', '#e11d48', '#881337'],
  gold:    ['#fef9c3', '#facc15', '#b45309'],
};
const WIDE = {
  main:    ['rgba(255,255,255,.16)', '#e2e8f0', '#94a3b8'],
  accent:  ['rgba(56,189,248,.22)', '#0ea5e9', '#0369a1'],
  scratch: ['rgba(244,63,94,.25)', '#f43f5e', '#9f1239'],
  gold:    ['rgba(250,204,21,.34)', '#facc15', '#b45309'],
};

function drawOriginal(
  ctx: CanvasRenderingContext2D, role: NoteRole, style: NoteStyle,
  x: number, y: number, w: number, h: number
) {
  if (style === 'classic') {
    const colors = CLASSIC[role];
    ctx.fillStyle = colors[0];
    ctx.fillRect(x, y, w, 2);
    ctx.fillStyle = colors[1];
    ctx.fillRect(x, y + 2, w, h - 4);
    ctx.fillStyle = colors[2];
    ctx.fillRect(x, y + h - 2, w, 2);
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    ctx.fillRect(x + 2, y + 1, Math.max(2, w - 4), 1);
    return;
  }
  const colors = WIDE[role];
  const versus = style === 'versus';
  if (!versus) {
    const pad = role === 'scratch' || role === 'gold' ? 2 : 1;
    ctx.fillStyle = colors[0];
    ctx.fillRect(x - pad, y - 2, w + pad * 2, h + 4);
  }
  ctx.fillStyle = colors[1];
  ctx.fillRect(x, y, w, h);
  const base = versus ? 3 : 4;
  ctx.fillStyle = colors[2];
  ctx.fillRect(x, y + h - base, w, base);
  ctx.fillStyle = 'rgba(255,255,255,.85)';
  ctx.fillRect(x + base - 1, y + 2, Math.max(2, w - (base - 1) * 2), versus ? 2.5 : 3);
}

const ROW = { main: 0, accent: 1, scratch: 2, gold: 3 };
const W = 96;
const H = 28;
const SCALE = 3;
const STRIDE = H + 2; // Transparent gutter prevents adjacent rows bleeding during scaling.

function buildSheet(skin: NoteSkin): HTMLCanvasElement | null {
  if (skin.id === 'classic' || typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = W * SCALE;
  canvas.height = STRIDE * SCALE * 4;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  for (const role of Object.keys(ROW) as NoteRole[]) {
    ctx.setTransform(SCALE, 0, 0, SCALE, 0, ROW[role] * STRIDE * SCALE);
    paintNoteArt(ctx, skin.id, skin.colors[role]);
  }
  return canvas;
}

/** The picker thumbnails draw directly into their small canvases, without allocating 37 sheets. */
export function drawSample(
  ctx: CanvasRenderingContext2D, skin: NoteSkin, role: NoteRole,
  x: number, y: number, w: number, h: number
) {
  if (skin.id === 'classic') {
    drawOriginal(ctx, role, 'classic', x, y, w, h);
    return;
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(w / W, h / H);
  paintNoteArt(ctx, skin.id, skin.colors[role]);
  ctx.restore();
}

/** One small sheet for the currently equipped design, shared by all lanes and both players. */
export class NotePainter {
  private readonly sheet: HTMLCanvasElement | null;

  constructor(readonly skin: NoteSkin = DEFAULT_NOTE_SKIN) {
    this.sheet = buildSheet(skin);
  }

  head(
    ctx: CanvasRenderingContext2D, role: NoteRole, style: NoteStyle,
    x: number, y: number, w: number, h: number
  ) {
    if (this.skin.id === 'classic') {
      drawOriginal(ctx, role, style, x, y, w, h);
      return;
    }
    if (role === 'gold') {
      ctx.fillStyle = 'rgba(250,204,21,.34)';
      ctx.fillRect(x - 1, y - 2, w + 2, h + 4);
      ctx.fillStyle = '#fff4ac';
      ctx.fillRect(x, y - 2, w, 2);
    }
    // Tablet 4K lanes can be over 12 times as wide as a head is tall. Extend
    // the sides of pictorial designs instead of flattening the central symbol.
    if (w > h * 5 && this.skin.group !== '極簡') {
      const extension = (w - h * 5) / 2;
      ctx.fillStyle = this.skin.colors[role];
      ctx.fillRect(x, y + h * .32, extension, h * .36);
      ctx.fillRect(x + w - extension, y + h * .32, extension, h * .36);
      x += extension;
      w = h * 5;
    }
    if (this.sheet) {
      ctx.drawImage(this.sheet, 0, ROW[role] * STRIDE * SCALE, W * SCALE, H * SCALE, x, y, w, h);
    } else {
      drawSample(ctx, this.skin, role, x, y, w, h);
    }
  }

  hold(
    ctx: CanvasRenderingContext2D, role: NoteRole, style: NoteStyle,
    x: number, y: number, w: number, h: number, missed: boolean
  ) {
    const classic = style === 'classic';
    if (this.skin.id !== 'classic') {
      const color = missed ? '#64748b' : this.skin.colors[role];
      const rail = Math.max(2, Math.round(w * 0.12));
      const alpha = ctx.globalAlpha;
      ctx.globalAlpha = alpha * (missed ? 0.18 : 0.35);
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
      ctx.globalAlpha = alpha * (missed ? 0.4 : 0.88);
      ctx.fillRect(x, y, rail, h);
      ctx.fillRect(x + w - rail, y, rail, h);
      ctx.fillRect(x - 1, y - 2, w + 2, classic ? 4 : 5);
      ctx.globalAlpha = alpha;
      return;
    }

    ctx.fillStyle = missed ? 'rgba(100,116,139,.4)'
      : role === 'scratch' ? 'rgba(244,63,94,.72)'
      : role === 'accent' ? classic ? 'rgba(37,99,235,.78)' : 'rgba(14,165,233,.72)'
      : 'rgba(203,213,225,.72)';
    ctx.fillRect(x, y, w, h);
    if (style === 'versus') return;
    const inset = classic ? 2 : 4;
    ctx.fillStyle = missed ? 'rgba(148,163,184,.45)'
      : role === 'scratch' ? 'rgba(253,164,175,.9)'
      : role === 'accent' ? 'rgba(125,211,252,.92)' : 'rgba(255,255,255,.92)';
    ctx.fillRect(x + inset, y, Math.max(2, w - inset * 2), h);
    ctx.fillStyle = CLASSIC[role][0];
    ctx.fillRect(x - 1, y - 3, w + 2, classic ? 4 : 5);
  }
}
