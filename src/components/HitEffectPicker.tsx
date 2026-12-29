import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Ban, ChevronRight, Pause, Play, Sparkles } from 'lucide-react';
import { paintHitFrame } from '../engine/HitArt';
import { HitEffectPainter } from '../engine/HitEffectPainter';
import { EFFECT_GROUPS, getHitEffect, HIT_EFFECTS, type HitEffect, type HitIntensity } from '../engine/HitEffects';
import { NotePainter } from '../engine/NotePainter';
import { getNoteSkin, type NoteSkin } from '../engine/NoteSkins';
import type { PlayerSettings } from '../types/game';
import { AppearanceDialog } from './AppearanceDialog';
import './HitEffectPicker.css';

const KEYS = ['D', 'F', 'J'];
const ROLES = ['main', 'accent', 'scratch'] as const;
const LEVELS = [['soft', '輕柔'], ['normal', '標準'], ['strong', '強烈']] as const;

function EffectSample({ effect }: { effect: HitEffect }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(2, 0, 0, 2, 128, 154);
    ctx.clearRect(-64, -77, 128, 96);
    paintHitFrame(ctx, effect, effect.id === 'classic' ? .27 : .39);
  }, [effect]);
  return effect.id === 'off'
    ? <Ban className="effect-disabled" aria-hidden="true" />
    : <canvas ref={ref} width="256" height="192" aria-hidden="true" />;
}

interface PreviewProps {
  effect: HitEffect;
  intensity: HitIntensity;
  skin: NoteSkin;
}

function HitPreview({ effect, intensity, skin }: PreviewProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const trigger = useRef<(lane: number) => void>(() => {});
  const [auto, setAuto] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  useEffect(() => {
    const stage = canvas.current!;
    const ctx = stage.getContext('2d');
    if (!ctx) return;
    const notes = new NotePainter(skin);
    const painter = new HitEffectPainter(effect, false);
    let w = 0;
    let h = 0;
    let frame = 0;
    let nextLane = 0;
    const cycle = 830;
    const times = [-Infinity, performance.now() - effect.duration * .28, -Infinity];
    let nextBeat = times[1] + cycle;
    let manual = false;

    const draw = (now: number) => {
      frame = 0;
      const laneWidth = w / 3;
      const deck = h < 140 ? 19 : 32;
      const judgeY = h - deck;
      const maxScale = Math.max(.32, Math.min(1.55, judgeY / 81));
      if (auto && now >= nextBeat) {
        times[nextLane] = now;
        nextLane = (nextLane + 2) % 3;
        nextBeat = now + cycle;
        manual = false;
      }
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#ff819c';
      ctx.fillRect(0, judgeY - 1, w, 2);
      let active = false;
      for (let lane = 0; lane < 3; lane++) {
        const x = laneWidth * lane;
        const color = skin.colors[ROLES[lane]];
        const age = !auto && !manual && lane === 1 ? effect.duration * .38 : Math.max(0, now - times[lane]);
        const light = Math.max(0, 1 - age / 225);
        ctx.fillStyle = color;
        ctx.globalAlpha = .03 + light * .14;
        ctx.fillRect(x + 1, 0, laneWidth - 2, judgeY);
        ctx.globalAlpha = .15 + light * .42;
        ctx.fillRect(x + 3, judgeY + 4, laneWidth - 6, deck - 6);
        ctx.globalAlpha = 1;
        if (age < effect.duration) active = true;
        painter.draw(ctx, x + laneWidth / 2, judgeY, laneWidth, age, 'P-GREAT', intensity, maxScale);
      }
      if (auto && nextBeat - now < cycle) {
        const y = judgeY - (nextBeat - now) / cycle * (judgeY + 10);
        const noteH = Math.max(8, Math.min(16, h / 11));
        notes.head(ctx, ROLES[nextLane], 'wide', laneWidth * nextLane + 6, y - noteH / 2, laneWidth - 12, noteH);
      }
      if (auto || (manual && active)) frame = requestAnimationFrame(draw);
    };
    trigger.current = lane => {
      const now = performance.now();
      if (!manual) times.fill(-Infinity);
      manual = true;
      times[lane] = now;
      nextBeat = now + 1450;
      if (!frame) frame = requestAnimationFrame(draw);
    };
    const keyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
      const lane = KEYS.findIndex(key => event.code === 'Key' + key);
      if (lane >= 0) {
        event.preventDefault();
        event.stopPropagation();
        trigger.current(lane);
      }
    };
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = stage.clientWidth;
      h = stage.clientHeight;
      stage.width = Math.round(dpr * w);
      stage.height = Math.round(dpr * h);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cancelAnimationFrame(frame);
      draw(performance.now());
    };
    const observer = new ResizeObserver(resize);
    observer.observe(stage);
    resize();
    window.addEventListener('keydown', keyDown, true);
    return () => {
      window.removeEventListener('keydown', keyDown, true);
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [auto, effect, intensity, skin]);

  return (
    <section className="skin-preview" aria-label="打擊特效預覽">
      <div className="skin-preview-bar">
        <span>點擊軌道試打</span>
        <button type="button" className="skin-action" aria-pressed={auto}
          aria-label={auto ? '暫停自動演示' : '播放自動演示'} onClick={() => setAuto(!auto)}>
          {auto ? <Pause size={14} /> : <Play size={14} />}自動演示
        </button>
      </div>
      <div className="skin-stage effect-stage">
        <canvas ref={canvas} aria-hidden="true" />
        {KEYS.map((key, i) => (
          <button type="button" key={key} aria-label={`試打 ${key}`} aria-keyshortcuts={key}
            onPointerDown={e => { if (e.button === 0) trigger.current(i); }}
            onClick={e => { if (e.detail === 0) trigger.current(i); }}>{key}</button>
        ))}
      </div>
      <div className="skin-current" aria-live="polite">
        <strong>{effect.name}</strong><span>{effect.group}</span>
      </div>
    </section>
  );
}

interface Props {
  settings: PlayerSettings;
  onChange: (settings: PlayerSettings) => void;
  compact?: boolean;
}

export function HitEffectPicker({ settings, onChange, compact }: Props) {
  const [draft, setDraft] = useState<HitIntensity | null>(null);
  const current = getHitEffect(settings.hitEffect);
  return (
    <>
      <button type="button" aria-haspopup="dialog" title={`打擊特效 · ${current.name}`}
        className={compact ? 'neon-btn effect-trigger-compact' : 'skin-trigger effect-trigger'}
        onClick={() => setDraft(settings.hitIntensity)}>
        <Sparkles size={compact ? 15 : 17} />打擊特效
        {!compact && <>
          <EffectSample effect={current} />
          <strong>{current.name}</strong>
          <ChevronRight size={15} />
        </>}
      </button>
      {draft && createPortal(
        <AppearanceDialog<HitEffect> title="打擊特效" caption="HIT FX" icon={<Sparkles size={21} />}
          kind="特效" items={HIT_EFFECTS} groups={EFFECT_GROUPS} current={current}
          controls={
            <div className="effect-intensity" role="group" aria-label="特效強度">
              <span>強度</span>
              <div className="pill-toggle">
                {LEVELS.map(([level, label]) => (
                  <button type="button" key={level} aria-pressed={draft === level}
                    className={draft === level ? 'active' : ''} onClick={() => setDraft(level)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
          }
          renderSample={item => <EffectSample effect={item} />}
          renderPreview={item => <HitPreview effect={item} intensity={draft} skin={getNoteSkin(settings.noteSkin)} />}
          onCancel={() => setDraft(null)}
          onApply={item => {
            onChange({ ...settings, hitEffect: item.id, hitIntensity: draft });
            setDraft(null);
          }} />,
        document.body
      )}
    </>
  );
}
