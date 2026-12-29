import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { drawSample, NotePainter } from '../engine/NotePainter';
import type { NoteRole, NoteSkin } from '../engine/NoteSkins';
import type { KeyMode } from '../types/chart';
import type { ScratchSide } from '../types/game';

const ROLES = ['main', 'accent', 'scratch'] as const;

export function NoteSamples({ skin }: { skin: NoteSkin }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(3, 0, 0, 3, 0, 0);
    ctx.clearRect(0, 0, 150, 20);
    ROLES.forEach((role, i) => drawSample(ctx, skin, role, i * 51 + 1, 3, 46, 14));
  }, [skin]);
  return <canvas ref={ref} width="450" height="60" className="skin-samples" aria-hidden="true" />;
}

interface PreviewProps {
  skin: NoteSkin;
  keyMode: KeyMode;
  scratchSide: ScratchSide;
}

// Each event is [key number (0 = turntable), phase in the loop, hold length].
const DEMO = {
  '5k+s': [[1, .8, 0], [2, .48, .2], [3, .67, 0], [4, .21, 0], [5, .58, 0],
    [0, .38, 0], [4, .91, .15], [1, .32, 0], [3, .06, 0], [0, .86, 0], [5, .02, 0]],
  '4k': [[1, .83, 0], [2, .45, .2], [3, .66, 0], [4, .24, 0], [1, .34, 0],
    [4, .82, .15], [3, .1, 0], [2, .97, 0]],
} as const;

function drawPreview(
  ctx: CanvasRenderingContext2D, w: number, h: number,
  painter: NotePainter, mode: KeyMode, side: ScratchSide, phase: number
) {
  const five = mode === '5k+s';
  const keyW = w / (five ? 6.35 : 4);
  const scratchW = 1.35 * keyW;
  const judge = h - (h < 160 ? 22 : 32);
  const travel = Math.max(1, judge) * 1.4;
  const noteH = Math.min(h < 160 ? 11 : 16, keyW * .32);
  const roles = painter.skin.colors;
  ctx.clearRect(0, 0, w, h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 11px system-ui';

  for (let lane = five ? 0 : 1; lane <= (five ? 5 : 4); lane++) {
    const role: NoteRole = lane === 0 ? 'scratch'
      : (five ? lane % 2 === 0 : lane === 2 || lane === 3) ? 'accent' : 'main';
    const x = lane === 0 ? (side === 'left' ? 0 : w - scratchW)
      : (lane - 1) * keyW + (five && side === 'left' ? scratchW : 0);
    const width = lane === 0 ? scratchW : keyW;
    ctx.fillStyle = roles[role];
    ctx.globalAlpha = role === 'main' ? .035 : .09;
    ctx.fillRect(x, 0, width, judge);
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(193,223,255,.14)';
    ctx.fillRect(x, 0, 1, h);
    let hit = 0;
    for (const [key, offset, hold] of DEMO[mode]) {
      if (lane !== key) continue;
      const beat = (phase + offset) % 1;
      const y = judge + (beat - .74) * travel;
      const tail = y - hold * travel;
      if (tail > judge) {
        hit = Math.max(hit, 1 - (tail - judge) / travel * 17);
        continue;
      }
      if (y < -noteH) continue;
      const head = Math.min(judge, y);
      if (hold) {
        painter.hold(ctx, role, 'wide', x + 8, tail, width - 16, head - tail, false);
        if (y > judge) hit = 1;
      }
      painter.head(ctx, role, 'wide', x + 3, head - noteH / 2, width - 6, noteH);
    }
    ctx.fillStyle = roles[role];
    ctx.globalAlpha = .14 + .58 * hit;
    ctx.fillRect(x + 2, judge + 5, width - 4, h - judge - 7);
    ctx.globalAlpha = 1;
    ctx.fillStyle = hit > .5 ? '#050817' : roles[role];
    ctx.fillText(lane ? String(lane) : 'SCR', x + width / 2, (h + judge) / 2 + 1);
  }
  ctx.fillStyle = '#fb7185';
  ctx.fillRect(0, judge, w, 2);
}

export function NoteSkinPreview({ skin, keyMode, scratchSide }: PreviewProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [mode, setMode] = useState(keyMode);
  const [moving, setMoving] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const phase = useRef(0);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const painter = new NotePainter(skin);
    let width = 0;
    let height = 0;
    let frame = 0;
    let previous = performance.now();
    const draw = () => drawPreview(ctx, width, height, painter, mode, scratchSide, phase.current);
    const resize = () => {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw();
    };
    const animate = (now: number) => {
      phase.current = (phase.current + (now - previous) / 2800) % 1;
      previous = now;
      draw();
      frame = requestAnimationFrame(animate);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    if (moving) frame = requestAnimationFrame(animate);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [skin, mode, moving, scratchSide]);

  return (
    <section className="skin-preview" aria-label="掉落預覽">
      <div className="skin-preview-bar">
        <span>掉落預覽</span>
        <div className="pill-toggle" aria-label="預覽鍵數" role="group">
          {(['4k', '5k+s'] as const).map(value => (
            <button type="button" key={value} aria-pressed={mode === value}
              className={mode === value ? 'active' : ''} onClick={() => setMode(value)}>
              {value.toUpperCase()}
            </button>
          ))}
        </div>
        <button type="button" className="skin-icon" aria-label={moving ? '暫停預覽' : '播放預覽'}
          onClick={() => setMoving(!moving)}>
          {moving ? <Pause size={15} /> : <Play size={15} />}
        </button>
      </div>
      <div className="skin-stage">
        <canvas ref={ref} aria-hidden="true" />
      </div>
      <div className="skin-current" aria-live="polite">
        <strong>{skin.name}</strong><span>{skin.group}</span>
      </div>
    </section>
  );
}
