import type { NoteSkinId } from './NoteSkins';

// Original 96 × 28 vector designs. Rasterized once for each lane color, never
// animated independently of the note's actual position on the chart.
export function paintNoteArt(
  ctx: CanvasRenderingContext2D,
  design: Exclude<NoteSkinId, 'classic'>,
  color: string
) {
  const white = '#ffffff';
  const ink = '#11162c';
  const shine = 'rgba(255,255,255,.58)';
  const shade = 'rgba(8,10,40,.36)';
  const rect = (fill: string, x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);
  };
  const poly = (fill: string, ...p: number[]) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
    ctx.closePath();
    ctx.fill();
  };
  const oval = (fill: string, x: number, y: number, rx: number, ry = rx) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  };
  const pill = (fill: string, x: number, y: number, w: number, h: number) => {
    const r = h / 2;
    rect(fill, x + r, y, w - h, h);
    oval(fill, x + r, y + r, r);
    oval(fill, x + w - r, y + r, r);
  };
  const star = (x: number, y: number, r: number) => {
    const s = r * 0.3;
    poly(white, x, y-r, x+s, y-s, x+r, y, x+s, y+s, x, y+r, x-s, y+s, x-r, y, x-s, y-s);
  };

  switch (design) {
    case 'plasma':
      pill(color, 0, 1, 96, 26);
      pill(ink, 4, 5, 88, 18);
      pill(color, 7, 8, 82, 12);
      pill(white, 13, 12, 70, 4);
      break;
    case 'orbit':
      oval(color, 48, 14, 21, 14);
      oval(shine, 43, 9, 10, 5);
      poly(ink, 0, 19, 96, 5, 96, 12, 0, 26);
      poly(color, 0, 20, 96, 6, 96, 10, 0, 24);
      poly(white, 16, 19, 80, 9, 56, 16);
      break;
    case 'volt':
      poly(color, 0, 11, 55, 0, 47, 10, 96, 5, 88, 17, 37, 28, 45, 17, 5, 22);
      poly(white, 4, 12, 50, 4, 41, 13, 90, 8, 44, 17, 51, 9);
      break;
    case 'wave':
      pill(color, 0, 4, 96, 20);
      poly(ink, 3, 12, 29, 12, 38, 4, 48, 18, 57, 1, 68, 12, 93, 12,
        93, 16, 66, 16, 58, 9, 49, 26, 37, 11, 31, 16, 3, 16);
      oval(white, 8, 14, 4);
      oval(white, 88, 14, 4);
      break;
    case 'laser':
      rect(color, 0, 10, 96, 8);
      rect(white, 0, 13, 96, 2);
      for (const x of [6, 84]) rect(color, x, 3, 6, 22);
      poly(color, 23, 14, 48, 0, 73, 14, 48, 28);
      poly(ink, 32, 14, 48, 5, 64, 14, 48, 23);
      oval(white, 48, 14, 5);
      break;
    case 'rift':
      for (const x of [0, 48]) {
        poly(color, x, 27, x+17, 5, x+47, 0, x+30, 22);
        poly(white, x+1, 26, x+20, 10, x+43, 2);
      }
      poly(color, 34, 28, 54, 0, 62, 0, 42, 28);
      break;
    case 'prism':
      poly(color, 0, 14, 15, 2, 81, 2, 96, 14, 81, 26, 15, 26);
      poly(shine, 0, 14, 15, 2, 81, 2, 66, 14);
      poly(shade, 0, 14, 96, 14, 81, 26, 15, 26);
      poly(color, 15, 2, 67, 14, 43, 26);
      poly(white, 16, 2, 55, 2, 38, 9);
      break;
    case 'cut':
      poly(color, 0, 9, 17, 0, 79, 0, 96, 9, 48, 28);
      poly(shade, 0, 9, 96, 9, 48, 28);
      poly(color, 23, 9, 73, 9, 48, 28);
      poly(shine, 0, 9, 17, 0, 23, 9, 48, 0, 73, 9, 79, 0, 96, 9);
      poly(white, 23, 9, 41, 9, 48, 26);
      break;
    case 'nova':
      poly(color, 0, 14, 33, 8, 48, 0, 63, 8, 96, 14, 63, 20, 48, 28, 33, 20);
      star(48, 14, 13);
      star(14, 12, 6);
      star(82, 16, 6);
      break;
    case 'ice':
      for (const x of [0, 24, 48, 72]) {
        poly(color, x, 6, x+12, 0, x+24, 6, x+19, 23, x+8, 28);
        poly(shine, x, 6, x+12, 0, x+8, 28);
        poly(shade, x+8, 28, x+24, 6, x+19, 23);
      }
      break;
    case 'crown':
      poly(color, 0, 0, 27, 13, 48, 0, 69, 13, 96, 0, 87, 26, 9, 26);
      rect(shade, 8, 19, 80, 4);
      rect(shine, 11, 23, 74, 3);
      poly(white, 37, 13, 48, 4, 59, 13, 48, 22);
      break;
    case 'moon':
      pill(color, 0, 5, 96, 18);
      oval(ink, 48, 14, 22, 14);
      oval(color, 46, 14, 17, 13);
      oval(ink, 51, 10, 14, 10);
      star(55, 11, 7);
      star(13, 14, 8);
      star(83, 14, 8);
      break;
    case 'heart':
      rect(color, 0, 10, 96, 9);
      for (const x of [6, 36, 66]) {
        rect(ink, x-2, 7, 28, 15);
        rect(color, x, 7, 24, 10);
        rect(color, x+2, 1, 7, 7);
        rect(color, x+15, 1, 7, 7);
        rect(color, x+4, 17, 16, 5);
        rect(color, x+9, 22, 6, 6);
        rect(white, x+3, 6, 5, 5);
      }
      break;
    case 'alien':
      for (const x of [0, 78]) {
        rect(color, x, 7, 18, 14);
        rect(white, x, 10, 18, 4);
      }
      rect(color, 22, 10, 52, 12);
      rect(color, 29, 5, 38, 16);
      for (const x of [32, 56]) {
        rect(color, x, 0, 8, 6);
        rect(ink, x, 11, 8, 6);
        rect(color, x, 21, 8, 6);
      }
      break;
    case 'blocks':
      for (const x of [0, 24, 48, 72]) {
        const y = x % 48 === 0 ? 1 : 6;
        rect(color, x, y, 22, 21);
        rect(shine, x, y, 22, 5);
        rect(shade, x, y+16, 22, 5);
        rect(white, x+3, y+3, 5, 5);
      }
      break;
    case 'power':
      rect(color, 0, 2, 89, 24);
      rect(color, 89, 8, 7, 12);
      rect(ink, 4, 6, 81, 16);
      for (const x of [7, 27, 47, 67]) rect(color, x, 8, 15, 12);
      break;
    case 'meter':
      for (const [i, h] of [12, 20, 28, 15, 23, 16, 26, 20, 12].entries()) {
        rect(color, i*11, 28-h, 8, h);
        rect(white, i*11, 28-h, 8, 4);
      }
      break;
    case 'disk':
      rect(color, 0, 4, 96, 20);
      rect(ink, 11, 8, 74, 12);
      rect(color, 29, 0, 38, 28);
      rect(ink, 37, 0, 22, 12);
      rect(white, 49, 1, 6, 9);
      rect(white, 35, 17, 26, 11);
      rect(shade, 38, 20, 20, 3);
      break;
    case 'hazard':
      rect(color, 0, 2, 96, 24);
      for (const x of [3, 26, 49, 72]) poly(ink, x, 21, x+10, 7, x+21, 7, x+11, 21);
      rect(shine, 0, 2, 96, 4);
      break;
    case 'wings':
      poly(color, 0, 1, 35, 5, 48, 14, 61, 5, 96, 1, 80, 16, 48, 28, 16, 16);
      poly(ink, 4, 7, 36, 12, 48, 20, 60, 12, 92, 7, 48, 25);
      poly(white, 36, 3, 60, 3, 48, 17);
      break;
    case 'armor':
      poly(color, 0, 7, 7, 1, 89, 1, 96, 7, 96, 21, 89, 27, 7, 27, 0, 21);
      rect(shade, 21, 1, 54, 26);
      rect(color, 26, 6, 44, 21);
      rect(white, 26, 6, 44, 4);
      for (const x of [10, 86]) {
        oval(ink, x, 14, 6);
        oval(shine, x, 13, 3);
      }
      break;
    case 'circuit':
      rect(color, 2, 11, 92, 6);
      for (const x of [4, 60]) {
        poly(color, x, 15, x+9, 3, x+31, 3, x+31, 7, x+11, 7, x+4, 15);
        poly(color, x, 21, x+21, 21, x+28, 13, x+33, 13, x+23, 25, x, 25);
      }
      rect(color, 34, 1, 28, 26);
      rect(ink, 39, 5, 18, 18);
      rect(white, 43, 9, 10, 10);
      break;
    case 'turbo':
      for (const x of [0, 30, 60]) {
        poly(color, x, 1, x+20, 1, x+36, 14, x+20, 27, x, 27, x+16, 14);
        poly(shine, x, 1, x+20, 1, x+36, 14, x+16, 14);
      }
      break;
    case 'visor':
      poly(color, 0, 2, 96, 2, 85, 26, 11, 26);
      poly(ink, 7, 6, 89, 6, 82, 21, 14, 21);
      poly(color, 15, 9, 81, 9, 65, 18, 31, 18);
      rect(white, 33, 10, 30, 4);
      break;
    case 'taffy':
      poly(color, 0, 0, 24, 8, 24, 20, 0, 28, 5, 14);
      poly(color, 96, 0, 72, 8, 72, 20, 96, 28, 91, 14);
      pill(color, 20, 0, 56, 28);
      for (const x of [23, 40, 57]) poly(shine, x, 21, x+12, 1, x+19, 4, x+6, 26);
      break;
    case 'soda':
      for (const [x, r] of [[8, 8], [26, 11], [48, 14], [70, 11], [88, 8]]) {
        oval(color, x, 14, r);
        oval(white, x-r/3, 14-r/3, r/3);
        oval(shade, x+2, 14+r/2, r/2, 2);
      }
      break;
    case 'melon':
      pill(color, 0, 0, 96, 28);
      rect(shine, 7, 4, 82, 4);
      for (const x of [17, 32, 47, 62, 77]) oval(ink, x, 13, 2.6, 4);
      pill(white, 6, 19, 84, 6);
      pill('#39d692', 9, 23, 78, 5);
      break;
    case 'macaron':
      pill(color, 0, 1, 96, 26);
      rect(shade, 0, 9, 96, 11);
      pill('#fff6dc', 0, 12, 96, 5);
      pill(shine, 12, 3, 50, 4);
      break;
    case 'cat':
      pill(color, 0, 8, 96, 19);
      for (const x of [10, 56]) {
        oval(ink, x+15, 18, 17, 11);
        oval(color, x+15, 20, 10, 6);
        for (const dx of [5, 15, 25]) {
          oval(ink, x+dx, 9, 5);
          oval(color, x+dx, dx === 15 ? 5 : 8, 4);
        }
      }
      break;
    case 'bow':
      poly(color, 0, 5, 9, 0, 47, 11, 87, 0, 96, 5, 96, 23, 87, 28, 48, 18, 9, 28, 0, 23);
      poly(shade, 8, 10, 48, 14, 88, 10, 48, 20);
      oval(color, 48, 14, 12);
      oval(shine, 45, 10, 6);
      break;
    case 'solid':
      rect(color, 0, 1, 96, 26);
      break;
    case 'pill':
      pill(color, 0, 2, 96, 24);
      break;
    case 'frame':
      rect(color, 0, 1, 96, 26);
      rect(ink, 6, 7, 84, 14);
      break;
    case 'dot':
      rect(color, 0, 10, 96, 8);
      oval(color, 48, 14, 14);
      oval(ink, 48, 14, 6);
      break;
    case 'double':
      rect(color, 0, 3, 96, 8);
      rect(color, 0, 17, 96, 8);
      break;
    case 'down':
      poly(color, 0, 0, 48, 11, 96, 0, 96, 16, 48, 28, 0, 16);
      break;
    default: {
      const unsupported: never = design;
      return unsupported;
    }
  }
}
