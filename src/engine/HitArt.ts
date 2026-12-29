import type { HitEffect } from './HitEffects';
import type { JudgeGrade } from '../types/game';

const TAU = Math.PI * 2;
const WHITE = '#fff';
const DARK = '#0c102c';
const RAINBOW = ['#ff749d', '#a395ff', '#5bdaff', '#6effba', '#ffe877', '#ffa05e'];
const { sin, cos, abs, pow } = Math;

// Original vector artwork. The origin is the exact hit point, with 80 units
// above the judgement line, 20 below and 64 on either side.
export function paintHitFrame(
  ctx: CanvasRenderingContext2D, effect: HitEffect, t: number, grade: JudgeGrade = 'P-GREAT'
) {
  if (effect.id === 'off' || t < 0 || t >= 1) return;
  const a = effect.primary;
  const b = effect.secondary;
  const k = 1 - pow(1 - t, 3);
  const y = -4 - k * 29;
  const size = Math.min(1, .26 + t * 4) * (1 - .3 * t * t);
  const alpha = ctx.globalAlpha;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // The original square sparks retain the judgement palette and a ballistic arc.
  if (effect.id === 'classic') {
    const count = grade === 'P-GREAT' ? 12 : grade === 'GREAT' ? 8 : 5;
    const main = grade === 'GREAT' ? '#facc15' : grade === 'GOOD' ? '#38bdf8' : a;
    const glow = grade === 'GREAT' ? '#f59e0b' : grade === 'GOOD' ? '#0284c7' : b;
    for (let i = 0; i < count; i++) {
      const age = t * (1 + (i % 4) * .21);
      if (age >= 1) continue;
      const dx = sin(i * 8.5) * (11 + 44 * age);
      const dy = -(59 + cos(i * 7.3) * 35) * age + 30 * age * age;
      const r = (3 + i % 4) * (1 - age);
      ctx.globalAlpha = alpha * (1 - age);
      ctx.fillStyle = i % 2 ? main : glow;
      ctx.fillRect(dx - r, dy - r, 2 * r, 2 * r);
    }
    ctx.restore();
    return;
  }

  const fade = alpha * Math.min(1, (1 - t) * 1.85);
  function opacity(value = 1) { ctx.globalAlpha = fade * value; }
  function box(color: string, x: number, y: number, w: number, h: number) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }
  function oval(color: string, x: number, y: number, rx: number, ry = rx, angle = 0, stroke = 0) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, angle, 0, TAU);
    if (stroke) {
      ctx.strokeStyle = color;
      ctx.lineWidth = stroke;
      ctx.stroke();
    } else {
      ctx.fillStyle = color;
      ctx.fill();
    }
  }
  function path(color: string, width: number, ...coords: number[]) {
    ctx.beginPath();
    ctx.moveTo(coords[0], coords[1]);
    for (let i = 2; i < coords.length; i += 2) ctx.lineTo(coords[i], coords[i + 1]);
    if (width) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    } else {
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    }
  }
  function star(color: string, x: number, y: number, r: number, points = 4, angle = 0) {
    ctx.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const u = angle - Math.PI / 2 + i * Math.PI / points;
      const radius = i % 2 === 0 ? r : r * (points === 4 ? .23 : .5);
      ctx.lineTo(x + cos(u) * radius, y + sin(u) * radius);
    }
    ctx.fillStyle = color;
    ctx.fill();
  }
  function glints() {
    for (let i = 0; i < 8; i++) {
      const dx = (i % 2 ? 1 : -1) * (21 + (i * 13 % 33)) * k;
      star(i % 3 ? WHITE : a, dx, -(10 + i * 23 % 65) * k, 4 + 2 * sin(i + t * 12));
    }
  }

  // A short contact flare anchors moving designs to the struck lane.
  opacity(.42 * (1 - t));
  oval(b, 0, -1, 36 * (1 - t), 6);
  opacity();
  oval(WHITE, 0, -1, 23 * (1 - t), 2.4 * (1 - t));

  switch (effect.id) {
    case 'nova':
      for (let i = 0; i < 13; i++) {
        const u = Math.PI * i / 12;
        const r = (i % 2 ? 42 : 60) * k;
        const x = cos(u) * r;
        const dy = -sin(u) * r;
        path(i % 2 ? b : a, 0, x, dy, x * .2 - 5, dy * .22, 0, 4, x * .2 + 5, dy * .22);
      }
      star(WHITE, 0, -11, 24 * (1 - t));
      oval(WHITE, 0, -4, 44 * k, 15 * k, 0, 2);
      break;
    case 'sonar':
      for (let i = 0; i < 4; i++) {
        const p = (t + i * .25) % 1;
        opacity(1 - p * .78);
        oval(i % 2 ? a : b, 0, -4 - 54 * p, 54 * (1 - p * .68), 11 - p * 6, 0, 4 - 2 * p);
      }
      opacity();
      star(WHITE, 0, -12, 11);
      break;
    case 'laser':
      for (let i = -2; i <= 2; i++) {
        const x = i * (13 + 10 * k);
        const top = -(74 - 9 * abs(i)) * k;
        opacity(.29);
        path(i % 2 ? b : a, 0, i * 4, 2, x - 10, top, x + 10, top);
        opacity();
        path(i % 2 ? b : a, 4, i * 4, 1, x, top);
        path(WHITE, 1.5, i * 4, 0, x, top);
      }
      break;
    case 'arc':
      for (let i = -1; i <= 1; i++) {
        const j = sin(Math.floor(t * 14) + i) * 7;
        const bolt = [0, 1, 16 * i + j, -24 * k, 7 * i - 8, -21 * k,
          i * 32 + 7, -50 * k, i * 25 - j, -46 * k, i * 49 + j, -(74 - abs(i) * 14) * k];
        opacity(.35);
        path(b, 10, ...bolt);
        opacity();
        path(a, 4, ...bolt);
        path(WHITE, 1.7, ...bolt);
      }
      break;
    case 'aurora':
      for (let i = 0; i < 5; i++) {
        const line: number[] = [];
        for (let j = 0; j <= 20; j++) {
          const p = j / 20;
          line.push(sin(p * 5 + i * .67 - t * 8) * 41 * p, -72 * k * p);
        }
        opacity(.25);
        path(i % 2 ? a : b, 10, ...line);
        opacity();
        path(i % 2 ? a : b, 2.5, ...line);
      }
      break;
    case 'vortex':
      for (let i = 0; i < 5; i++) {
        const spiral: number[] = [];
        for (let j = 0; j <= 16; j++) {
          const u = TAU * i / 5 + 7 * t + j * .18;
          spiral.push(cos(u) * j * 3.4 * k, y + sin(u) * j * 2.45 * k);
        }
        path(i % 2 ? a : b, 4, ...spiral);
        oval(WHITE, spiral[32], spiral[33], 2.7);
      }
      star(WHITE, 0, y, 12);
      break;
    case 'planet':
      glints();
      oval(b, 0, y, 23 * size);
      oval(a, -4 * size, y - 4 * size, 18 * size);
      oval(WHITE, -10 * size, y - 10 * size, 6 * size, 3 * size, -.45);
      oval(WHITE, 0, y, 48 * size, 8 * size, -.45 + t * .5, 3);
      break;
    case 'meteor':
      for (let i = 0; i < 7; i++) {
        const p = (t + i * .27) % 1;
        const x = -51 + i * 13 + p * 19;
        const dy = -68 * p;
        path(i % 2 ? a : b, 0, x - 16, dy + 35 * p, x - 4, dy, x + 4, dy);
        star(WHITE, x, dy, 6, 4, .42);
      }
      break;
    case 'gravity':
      for (let i = 0; i < 16; i++) {
        const u = TAU * i / 16 + t * 3;
        const r = (1 - ((t + i * .35) % 1)) * 32 + 21;
        path(i % 2 ? a : b, 2.5, cos(u) * r, y + sin(u) * r * .76,
          cos(u + .28) * r * .85, y + sin(u + .28) * r * .64,
          cos(u + .68) * r * .65, y + sin(u + .68) * r * .53);
      }
      oval(b, 0, y, 22 * size);
      oval(WHITE, 0, y, 19 * size);
      oval('#050716', 0, y, 16 * size);
      break;
    case 'stars': {
      const coords = [-48, -23, -34, -49, -13, -34, -1, -68, 16, -37, 47, -48, 32, -8, -13, -34];
      for (let i = 1; i < coords.length; i += 2) coords[i] *= k;
      path(b, 2, ...coords);
      for (let i = 0; i < coords.length; i += 2) {
        star(i % 4 ? WHITE : a, coords[i], coords[i + 1], 7 + 3 * sin(i + t * 11));
      }
      break;
    }
    case 'moon':
      glints();
      oval(a, 0, y, size * 25);
      oval(DARK, size * 10, y - size * 6, size * 22);
      star(WHITE, 11, y - 4, 12, 4, t);
      star(b, 23, y - 16, 5);
      break;
    case 'warp':
      for (let i = 0; i < 4; i++) {
        const p = (t + i * .25) % 1;
        const r = 5 + p * 51;
        opacity(1 - p * .6);
        path(i % 2 ? b : a, 1 + p * 4, -r, y, 0, y - r * .67, r, y, 0, y + r * .67, -r, y);
      }
      break;
    case 'flame':
      for (let i = -3; i <= 3; i++) {
        const x = 11 * i;
        const top = -(67 - abs(i) * 12 + 8 * sin(i * 5 + t * 12)) * k;
        const tip = x + 9 * sin(t * 15 + i);
        path(b, 0, x - 10, -6, tip, top, x + 10, -6);
        oval(b, x, -7, 10, 8);
        path(a, 0, x - 8, 0, tip, top * .67, x + 8, 0);
      }
      oval(WHITE, 0, -5, 22, 4);
      break;
    case 'splash':
      for (let i = -4; i <= 4; i++) {
        const x = i * 13 * k;
        const dy = -(76 - 11 * abs(i)) * sin(t * 2.45);
        path(b, 0, x * .22 - 6, 0, x * .6, dy * .77, x, dy, x * .22 + 6, 0);
        oval(a, x, dy, 3, 6, i * .38);
        oval(WHITE, x - 1, dy - 2, 1.6);
      }
      oval(a, 0, 0, 51 * k, 8 * k, 0, 3);
      break;
    case 'snow':
      glints();
      for (let i = 0; i < 6; i++) {
        ctx.save();
        ctx.translate(0, y);
        ctx.rotate(i * TAU / 6 + t * .9);
        ctx.scale(size, size);
        path(b, 4, 0, 0, 0, -30);
        path(a, 3, -8, -26, 0, -17, 8, -26);
        path(WHITE, 2, -5, -15, 0, -10, 5, -15);
        ctx.restore();
      }
      break;
    case 'sakura':
      for (let i = 0; i < 10; i++) {
        const u = i * 2.4 + t;
        const x = cos(u) * (i % 2 ? 46 : 28) * k;
        const dy = y + sin(u) * 31 * k;
        oval(i % 2 ? b : a, x, dy, 5, 10, u - 1.2);
        oval(WHITE, x + 1, dy, 1.5, 5, u - 1.2);
      }
      for (let i = 0; i < 5; i++) {
        oval(a, cos(i * TAU / 5) * 10, y + sin(i * TAU / 5) * 10, 10, 6, i * TAU / 5);
      }
      oval('#ffd36e', 0, y, 5);
      break;
    case 'leaves':
      for (let i = 0; i < 6; i++) {
        const u = t * 3 + i * 1.35;
        ctx.save();
        ctx.translate(cos(u) * 44 * k, -(9 + 10 * i) * k);
        ctx.rotate(u + t * 4);
        path(i % 2 ? a : b, 0, 0, -13, 4, -4, 11, -8, 8, 0, 13, 1, 0, 10, -13, 1, -8, 0, -11, -8, -4, -4);
        path(WHITE, 1.4, 0, -5, 0, 14);
        ctx.restore();
      }
      break;
    case 'butterfly':
      glints();
      for (const dir of [-1, 1]) {
        ctx.save();
        ctx.translate(0, y);
        ctx.scale(dir * (.65 + .32 * cos(t * 19)) * size, size);
        oval(a, 18, -10, 23, 12, -.65);
        oval(b, 13, 10, 15, 9, .48);
        oval(WHITE, 24, -14, 9, 4, -.65);
        path(WHITE, 2, 0, -5, 7, -20);
        ctx.restore();
      }
      oval(WHITE, 0, y, 3, 14);
      break;
    case 'heart':
    case 'ghost': {
      const heart = effect.id === 'heart';
      const rows = heart
        ? ['01100110', '11111111', '11111111', '11111111', '01111110', '00111100', '00011000']
        : ['00111100', '01111110', '11111111', '11011011', '11011011', '11111111', '10100101'];
      for (let i = -1; i <= 1; i++) {
        const cell = (i ? 2.6 : 5) * size;
        const x = i * 48 * k;
        const top = y - cell * 3.5 + (i ? sin(t * 6 + i) * 13 : 0);
        for (let j = 0; j < rows.length; j++) {
          for (let px = 0; px < 8; px++) {
            if (rows[j][px] === '1') {
              box(i ? b : a, x + (px - 4) * cell, top + j * cell, cell + .4, cell + .4);
            }
          }
        }
        if (heart) box(WHITE, x - 2.9 * cell, top + cell, 1.5 * cell, cell);
      }
      break;
    }
    case 'coin':
      glints();
      for (let i = -1; i <= 1; i++) {
        ctx.save();
        ctx.translate(i * 40 * k, y - (i ? 0 : 13));
        ctx.scale(size * (.56 + .44 * abs(cos(t * 8 + i))), size);
        box(b, -12, -20, 24, 40);
        box(b, -17, -14, 34, 28);
        box(a, -9, -16, 18, 32);
        box(a, -13, -10, 26, 20);
        box(b, -3, -9, 7, 18);
        box(WHITE, -7, -13, 7, 5);
        ctx.restore();
      }
      break;
    case 'glitch':
      for (let i = 0; i < 15; i++) {
        const x = 25 * sin(i * 19 + Math.floor(t * 16));
        const width = 18 + i * 31 % 51;
        box(i % 2 ? a : b, x - width / 2, -i * k * 5, width, i % 3 ? 3 : 6);
        if (i % 3 === 0) box(WHITE, x - 8, 1 - i * k * 5, 21, 3);
      }
      break;
    case 'blocks':
      for (let i = 0; i < 17; i++) {
        const x = sin(i * 5) * 50 * k;
        const top = -(13 + i * 17 % 61) * k;
        const w = 5 + i % 5 * 2;
        box(i % 2 ? a : b, x - w / 2, top, w, w);
        box(WHITE, x - w / 2, top, w, 2);
      }
      break;
    case 'cross':
      for (let i = -1; i <= 1; i++) {
        const x = i * 42 * k;
        const cy = y + i * 13;
        const p = (i ? 1.9 : 3.8) * size;
        for (let s = 1; s <= 3; s++) {
          const color = s === 1 ? WHITE : s === 2 ? a : b;
          const d = p * (9 - 2 * s);
          box(color, x - s * p, cy - d, s * p * 2, 2 * d);
          box(color, x - d, cy - s * p, 2 * d, s * p * 2);
        }
        star(WHITE, x, cy, p * 6);
      }
      break;
    case 'fireworks':
      for (let i = 0; i < 18; i++) {
        const u = TAU * i / 18;
        const r = (i % 2 ? 38 : 50) * k;
        const x = cos(u) * r;
        const dy = sin(u) * r * .73;
        const top = y - 6 + t * t * 17;
        for (let j = 0; j < 4; j++) {
          const f = 1 - .15 * j;
          oval(i % 3 ? a : b, x * f, top + dy * f + t * t * (4 - j), 2.7 - j * .52);
        }
      }
      break;
    case 'confetti':
      for (let i = 0; i < 23; i++) {
        const x = sin(i * 1.71) * 53 * k;
        const top = -(22 + i * 17 % 53) * sin(t * 2.65);
        ctx.save();
        ctx.translate(x, top);
        ctx.rotate(i * 2 + t * (i % 2 ? 7 : -9));
        box(RAINBOW[i % 6], -2.5, -5, 5, 10);
        ctx.restore();
      }
      break;
    case 'balloons':
      for (let i = -1; i <= 1; i++) {
        const x = i * 35 * k + sin(t * 5) * 4;
        const cy = y - (i ? 0 : 19 * k);
        path(WHITE, 1.5, x, cy, x + 4, cy + 18, x - 3, cy + 28);
        oval(i === 1 ? '#ffdf73' : i ? a : b, x, cy, 12 * size, 15 * size);
        oval(WHITE, x - 4, cy - 5, 2, 4, .45);
      }
      break;
    case 'bubbles':
      for (let i = 0; i < 9; i++) {
        const x = cos(i * 2.7 + t) * 47 * k;
        const top = -(10 + i * 17 % 57) * k;
        const r = (6 + i * 5 % 10) * size;
        oval(i % 2 ? a : b, x, top, r, r, 0, 2.4);
        oval(WHITE, x - r * .38, top - r * .38, r * .22);
      }
      break;
    case 'crown':
      glints();
      ctx.translate(0, y);
      ctx.scale(size, size);
      path(a, 0, -37, -16, -16, -3, 0, -23, 16, -3, 37, -16, 28, 13, -28, 13);
      box(b, -28, 14, 56, 6);
      for (const i of [-1, 0, 1]) oval(WHITE, i * 37, i ? -16 : -23, 4);
      path(b, 0, 0, -8, 7, 0, 0, 9, -7, 0);
      break;
    case 'stardust':
      for (let i = -3; i <= 3; i++) {
        const x = i * 17 * k;
        const top = -(26 + ((i + 3) * 17 % 42)) * k;
        star(i % 2 ? a : b, x, top, (i ? 11 : 18) * size, 5, i + t * 5);
        star(WHITE, x, top, 5);
      }
      break;
    case 'meter':
      for (let i = -5; i <= 5; i++) {
        const bars = Math.floor((4 + 6 * abs(sin(t * 7 + i * .62))) * size);
        for (let j = 0; j < bars; j++) {
          box(j === bars - 1 ? WHITE : j > 3 ? a : b, i * 9 - 3, -j * 6 - 7, 7, 4.5);
        }
      }
      break;
    case 'vinyl':
      glints();
      oval(DARK, 0, y, 26 * size);
      for (const r of [17, 21, 26]) oval(r === 26 ? a : b, 0, y, r * size, r * size, 0, 2);
      oval(a, 0, y, 10 * size);
      oval(DARK, 0, y, 3);
      for (let i = 0; i < 2; i++) {
        const u = t * 7 + i * Math.PI;
        path(WHITE, 3, cos(u) * 14 * size, y + sin(u) * 14 * size,
          cos(u) * 24 * size, y + sin(u) * 24 * size);
      }
      break;
    case 'music':
      glints();
      for (let i = -1; i <= 1; i++) {
        ctx.save();
        ctx.translate(i * k * 40, y + (i ? 5 : -11));
        ctx.rotate(i * .35 + .2 * sin(t * 8));
        const color = i ? b : a;
        oval(color, -5, 10, 9, 6, -.4);
        path(color, 4, 2, 8, 2, -17);
        path(color, 0, 1, -18, 15, -12, 13, -5, 1, -11);
        ctx.restore();
      }
      break;
    case 'wave':
      for (let i = 0; i < 3; i++) {
        const line: number[] = [];
        for (let j = -29; j <= 29; j++) {
          line.push(j * 2 * size, y + sin(j * .44 - t * 12 + i) * (29 - abs(j)) * size);
        }
        path(i === 0 ? WHITE : i === 1 ? b : a, 2.8, ...line);
      }
      break;
    case 'target':
      oval(a, 0, y, 23 * size, 23 * size, 0, 3);
      oval(WHITE, 0, y, 6);
      for (let i = 0; i < 4; i++) {
        ctx.save();
        ctx.translate(0, y);
        ctx.rotate(i * TAU / 4 + 1.5 * k);
        const d = 40 - k * 14;
        path(b, 4, -9, -d, 0, -d, 0, -d + 9);
        path(a, 3, 0, -8, 0, -17);
        ctx.restore();
      }
      break;
    case 'arrows':
      for (let i = 0; i < 3; i++) {
        const top = -k * (30 + i * 20);
        path(i === 1 ? a : b, 0, -34, top + 16, 0, top, 34, top + 16,
          34, top + 27, 0, top + 11, -34, top + 27);
        path(WHITE, 1.5, -33, top + 16, 0, top, 33, top + 16);
      }
      break;
    default: {
      const unknown: never = effect;
      return unknown;
    }
  }
  ctx.restore();
}
