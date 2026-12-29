import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, Columns4 } from 'lucide-react';
import { drawLaneGroupSurface, drawLaneJudgeBar, drawLaneSample, type LaneColumnLike } from '../engine/LanePainter';
import { getLaneSkin, LANE_GROUPS, LANE_SKINS, type LaneSkin } from '../engine/LaneSkins';
import { NotePainter } from '../engine/NotePainter';
import { getNoteSkin, type NoteRole, type NoteSkin } from '../engine/NoteSkins';
import type { KeyMode } from '../types/chart';
import type { PlayerSettings, ScratchSide } from '../types/game';
import { AppearanceDialog } from './AppearanceDialog';
import './LaneSkinPicker.css';

function LaneSample({ skin }: { skin: LaneSkin }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    drawLaneSample(ctx, skin, 96, 68);
  }, [skin]);
  return <canvas ref={ref} width={192} height={136} aria-hidden="true" />;
}

interface PreviewProps {
  skin: LaneSkin;
  noteSkin: NoteSkin;
  keyMode: KeyMode;
  scratchSide: ScratchSide;
  laneOpacity: number;
}

const DEMO_NOTES: { lane: number; phase: number; len?: number }[] = [
  { lane: 0, phase: 0.14 },
  { lane: 2, phase: 0.28 },
  { lane: 1, phase: 0.44, len: 0.19 },
  { lane: 3, phase: 0.56 },
  { lane: 0, phase: 0.72 },
  { lane: 4, phase: 0.86 },
  { lane: 5, phase: 0.36 },
];

function LaneSkinPreview({ skin, noteSkin, keyMode: initialMode, scratchSide, laneOpacity }: PreviewProps) {
  const [mode, setMode] = useState<KeyMode>(initialMode);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const stage = canvas.current;
    if (!stage) return;
    const ctx = stage.getContext('2d');
    if (!ctx) return;
    const notes = new NotePainter(noteSkin);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let w = 0;
    let h = 0;
    let frame = 0;

    const draw = (now: number) => {
      frame = 0;
      ctx.clearRect(0, 0, w, h);
      const padX = Math.max(14, Math.round(w * 0.1));
      const padY = h < 120 ? 4 : Math.max(8, Math.round(h * 0.045));
      const deckH = h < 120 ? 15 : Math.max(20, Math.min(34, Math.round(h * 0.12)));
      const trackTop = padY;
      const trackH = Math.max(28, h - padY * 2 - deckH);
      const judgeY = trackTop + trackH;
      const totalH = trackH + deckH;
      const grpW = Math.max(120, w - padX * 2);
      const grp = { x: padX, w: grpW, side: 'left' as const };

      const cols: LaneColumnLike[] = [];
      if (mode === '5k+s') {
        const scratchW = Math.round(grpW * 0.21);
        const keyW = (grpW - scratchW) / 5;
        const specs = [
          { w: keyW, isScratch: false, isBlueKey: false },
          { w: keyW, isScratch: false, isBlueKey: true },
          { w: keyW, isScratch: false, isBlueKey: false },
          { w: keyW, isScratch: false, isBlueKey: true },
          { w: keyW, isScratch: false, isBlueKey: false },
        ];
        const ordered = scratchSide === 'right'
          ? [...specs, { w: scratchW, isScratch: true, isBlueKey: false }]
          : [{ w: scratchW, isScratch: true, isBlueKey: false }, ...specs];
        let cx = grp.x;
        for (const s of ordered) {
          cols.push({ x: cx, width: s.w, isScratch: s.isScratch, isBlueKey: s.isBlueKey, side: 'left' });
          cx += s.w;
        }
      } else {
        const keyW = grpW / 4;
        for (let i = 0; i < 4; i++) {
          cols.push({
            x: grp.x + i * keyW,
            width: keyW,
            isScratch: false,
            isBlueKey: i === 1 || i === 2,
            side: 'left',
          });
        }
      }

      drawLaneGroupSurface(ctx, skin, grp, cols, trackTop, trackH, totalH, Math.max(0.75, laneOpacity), false);

      // Subtle measure & beat lines scrolling smoothly
      const t = reduced ? 0.32 : (now * 0.00028) % 1;
      ctx.strokeStyle = skin.colors.measureLine;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      const m1 = trackTop + ((t + 0.15) % 1) * trackH;
      const m2 = trackTop + ((t + 0.65) % 1) * trackH;
      ctx.moveTo(grp.x + 1, m1);
      ctx.lineTo(grp.x + grp.w - 1, m1);
      ctx.moveTo(grp.x + 1, m2);
      ctx.lineTo(grp.x + grp.w - 1, m2);
      ctx.stroke();

      ctx.strokeStyle = skin.colors.beatLine;
      ctx.lineWidth = 1;
      ctx.beginPath();
      const b1 = trackTop + ((t + 0.4) % 1) * trackH;
      const b2 = trackTop + ((t + 0.9) % 1) * trackH;
      ctx.moveTo(grp.x + 1, b1);
      ctx.lineTo(grp.x + grp.w - 1, b1);
      ctx.moveTo(grp.x + 1, b2);
      ctx.lineTo(grp.x + grp.w - 1, b2);
      ctx.stroke();

      // Subtle animated key beam pulse on one lane
      const pulseLane = reduced ? 1 : Math.floor((now / 460) % cols.length);
      const pl = cols[pulseLane];
      const beamFade = reduced ? 0.32 : Math.max(0.12, 0.46 * (1 - ((now % 460) / 460)));
      const rgb = pl.isScratch
        ? skin.colors.beamScratch
        : pl.isBlueKey
        ? skin.colors.beamAccent
        : skin.colors.beamMain;
      const beamH = Math.min(trackH * 0.72, 160);
      ctx.fillStyle = `rgba(${rgb}, ${(beamFade * 0.3).toFixed(3)})`;
      ctx.fillRect(pl.x + 1, judgeY - beamH, pl.width - 2, beamH * 0.55);
      ctx.fillStyle = `rgba(${rgb}, ${(beamFade * 0.72).toFixed(3)})`;
      ctx.fillRect(pl.x + 1, judgeY - beamH * 0.45, pl.width - 2, beamH * 0.45);

      drawLaneJudgeBar(ctx, skin, grp.x, grp.w, judgeY, false);

      // Draw a few sample notes using the currently equipped note skin so players see the combo
      const noteH = Math.max(9, Math.min(14, Math.round(trackH * 0.055)));
      ctx.save();
      ctx.beginPath();
      ctx.rect(grp.x, trackTop, grp.w, trackH + 4);
      ctx.clip();
      for (const n of DEMO_NOTES) {
        if (n.lane >= cols.length) continue;
        const col = cols[n.lane];
        const role: NoteRole = col.isScratch ? 'scratch' : col.isBlueKey ? 'accent' : 'main';
        const p = (n.phase + t) % 1;
        const hy = trackTop + p * trackH;
        if (n.len) {
          const lh = n.len * trackH;
          notes.hold(ctx, role, 'wide', col.x + 6, hy - lh, col.width - 12, lh, false);
        }
        notes.head(ctx, role, 'wide', col.x + 3, hy - noteH / 2, col.width - 6, noteH);
      }
      ctx.restore();

      // Compact themed key deck below judge bar
      for (let i = 0; i < cols.length; i++) {
        const col = cols[i];
        const active = i === pulseLane;
        const pad = 2;
        const kr = col.isScratch
          ? skin.colors.beamScratch
          : col.isBlueKey
          ? skin.colors.beamAccent
          : skin.colors.beamMain;
        ctx.fillStyle = active ? `rgba(${kr}, 0.72)` : `rgba(${kr}, 0.16)`;
        ctx.fillRect(col.x + pad, judgeY + 4, Math.max(4, col.width - pad * 2), deckH - 8);
        ctx.strokeStyle = active ? '#ffffff' : `rgba(${kr}, 0.45)`;
        ctx.lineWidth = 1;
        ctx.strokeRect(col.x + pad, judgeY + 4, Math.max(4, col.width - pad * 2), deckH - 8);
      }

      if (!reduced) frame = requestAnimationFrame(draw);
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
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [skin, noteSkin, mode, scratchSide, laneOpacity]);

  return (
    <section className="skin-preview" aria-label="軌道皮膚預覽">
      <div className="skin-preview-bar">
        <span>即時預覽</span>
        <div className="pill-toggle" role="group" aria-label="預覽按鍵模式">
          {(['4k', '5k+s'] as const).map((m) => (
            <button
              type="button"
              key={m}
              className={mode === m ? 'active' : ''}
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
            >
              {m.toUpperCase()}
            </button>
          ))}
        </div>
      </div>
      <div className="lane-preview-stage">
        <canvas ref={canvas} aria-hidden="true" />
      </div>
      <div className="skin-current" aria-live="polite">
        <strong>{skin.name}</strong>
        <span>{skin.group}</span>
      </div>
    </section>
  );
}

interface Props {
  settings: PlayerSettings;
  onChange: (next: PlayerSettings) => void;
  keyMode?: KeyMode;
  compact?: boolean;
}

export function LaneSkinPicker({ settings, onChange, keyMode, compact }: Props) {
  const [open, setOpen] = useState(false);
  const current = getLaneSkin(settings.laneSkin);
  const noteSkin = getNoteSkin(settings.noteSkin);
  const mode =
    settings.partyMode === 'tabletop-180' || settings.partyMode === 'versus-split'
      ? '4k'
      : keyMode ?? settings.keyMode;

  return (
    <>
      <button
        type="button"
        className={compact ? 'neon-btn lane-trigger-compact' : 'skin-trigger lane-trigger'}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        title={`軌道皮膚 · ${current.name}`}
      >
        <Columns4 size={compact ? 15 : 17} />
        軌道皮膚
        {!compact && (
          <>
            <LaneSample skin={current} />
            <strong>{current.name}</strong>
            <ChevronRight size={15} />
          </>
        )}
      </button>
      {open &&
        createPortal(
          <AppearanceDialog<LaneSkin>
            title="軌道皮膚"
            caption="LANE SKINS"
            icon={<Columns4 size={22} />}
            kind="軌道"
            current={current}
            items={LANE_SKINS}
            groups={LANE_GROUPS}
            renderPreview={(skin) => (
              <LaneSkinPreview
                skin={skin}
                noteSkin={noteSkin}
                keyMode={mode}
                scratchSide={settings.scratchSide}
                laneOpacity={settings.laneOpacity}
              />
            )}
            renderSample={(skin) => <LaneSample skin={skin} />}
            onCancel={() => setOpen(false)}
            onApply={({ id }) => {
              onChange({ ...settings, laneSkin: id });
              setOpen(false);
            }}
          />,
          document.body
        )}
    </>
  );
}
