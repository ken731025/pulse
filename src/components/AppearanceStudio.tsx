import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Ban,
  BookmarkPlus,
  Check,
  ChevronRight,
  Columns4,
  Dices,
  Layers3,
  Palette,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { paintHitFrame } from '../engine/HitArt';
import { HitEffectPainter } from '../engine/HitEffectPainter';
import { EFFECT_GROUPS, getHitEffect, HIT_EFFECTS, type HitEffect, type HitIntensity } from '../engine/HitEffects';
import { drawLaneGroupSurface, drawLaneJudgeBar, drawLaneSample, type LaneColumnLike } from '../engine/LanePainter';
import { getLaneSkin, LANE_GROUPS, LANE_SKINS, type LaneSkin } from '../engine/LaneSkins';
import { NotePainter } from '../engine/NotePainter';
import { getNoteSkin, NOTE_SKINS, SKIN_GROUPS, type NoteRole, type NoteSkin } from '../engine/NoteSkins';
import {
  clampLaneOpacity,
  clampPatternOpacity,
  loadFavoritePresets,
  saveFavoritePresets,
  THEME_PRESETS,
  type AppearancePreset,
} from '../engine/ThemePresets';
import type { KeyMode } from '../types/chart';
import type { PlayerSettings, ScratchSide } from '../types/game';
import { NoteSamples } from './NoteSkinPreview';
import './NoteSkinPicker.css';
import './AppearanceStudio.css';

type StudioTab = 'presets' | 'notes' | 'lanes' | 'effects';
const INTENSITY_LEVELS = [['soft', '輕柔'], ['normal', '標準'], ['strong', '強烈']] as const;

interface DraftState {
  noteSkin: NoteSkin;
  laneSkin: LaneSkin;
  hitEffect: HitEffect;
  hitIntensity: HitIntensity;
  laneOpacity: number;
  lanePatternOpacity: number;
}

function LaneThumb({ skin, patternOpacity }: { skin: LaneSkin; patternOpacity: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    drawLaneSample(ctx, skin, 96, 68, patternOpacity);
  }, [skin, patternOpacity]);
  return <canvas ref={ref} className="studio-lane-thumb" width={192} height={136} aria-hidden="true" />;
}

function FxThumb({ effect }: { effect: HitEffect }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(2, 0, 0, 2, 128, 154);
    ctx.clearRect(-64, -77, 128, 96);
    paintHitFrame(ctx, effect, effect.id === 'classic' ? 0.27 : 0.39);
  }, [effect]);
  return effect.id === 'off'
    ? <Ban size={28} style={{ height: 56, color: '#8096b7' }} aria-hidden="true" />
    : <canvas ref={ref} className="studio-fx-thumb" width={256} height={192} aria-hidden="true" />;
}

interface CombinedPreviewProps {
  draft: DraftState;
  keyMode: KeyMode;
  scratchSide: ScratchSide;
  onDraftChange: (patch: Partial<DraftState>) => void;
}

function CombinedPreview({ draft, keyMode: initialMode, scratchSide, onDraftChange }: CombinedPreviewProps) {
  const [mode, setMode] = useState<KeyMode>(initialMode);
  const [brightBg, setBrightBg] = useState(false);
  const [auto, setAuto] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const triggerRef = useRef<(lane: number) => void>(() => {});

  useEffect(() => {
    const stage = canvasRef.current;
    if (!stage) return;
    const ctx = stage.getContext('2d');
    if (!ctx) return;
    const notePainter = new NotePainter(draft.noteSkin);
    const fxPainter = new HitEffectPainter(draft.hitEffect, false);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let w = 0;
    let h = 0;
    let frame = 0;
    const laneCount = mode === '5k+s' ? 6 : 4;
    const hitTimes = Array<number>(laneCount).fill(-Infinity);
    let lastBeatSlot = -1;

    const demoOrder = mode === '5k+s' ? [0, 2, 1, 3, 5, 4, 2, 0] : [0, 1, 2, 3, 1, 2];

    const buildCols = () => {
      const padX = Math.max(10, Math.round(w * 0.08));
      const padY = h < 120 ? 4 : Math.max(8, Math.round(h * 0.04));
      const deckH = h < 120 ? 15 : Math.max(20, Math.min(32, Math.round(h * 0.12)));
      const trackTop = padY;
      const trackH = Math.max(30, h - padY * 2 - deckH);
      const grpW = Math.max(110, w - padX * 2);
      const cols: LaneColumnLike[] = [];
      if (mode === '5k+s') {
        const scratchW = Math.round(grpW * 0.21);
        const keyW = (grpW - scratchW) / 5;
        const keys = [
          { w: keyW, isScratch: false, isBlueKey: false },
          { w: keyW, isScratch: false, isBlueKey: true },
          { w: keyW, isScratch: false, isBlueKey: false },
          { w: keyW, isScratch: false, isBlueKey: true },
          { w: keyW, isScratch: false, isBlueKey: false },
        ];
        const ordered = scratchSide === 'right'
          ? [...keys, { w: scratchW, isScratch: true, isBlueKey: false }]
          : [{ w: scratchW, isScratch: true, isBlueKey: false }, ...keys];
        let cx = padX;
        for (const s of ordered) {
          cols.push({ x: cx, width: s.w, isScratch: s.isScratch, isBlueKey: s.isBlueKey, side: 'left' });
          cx += s.w;
        }
      } else {
        const keyW = grpW / 4;
        for (let i = 0; i < 4; i++) {
          cols.push({
            x: padX + i * keyW,
            width: keyW,
            isScratch: false,
            isBlueKey: i === 1 || i === 2,
            side: 'left',
          });
        }
      }
      return { grp: { x: padX, w: grpW, side: 'left' as const }, cols, trackTop, trackH, deckH };
    };

    const draw = (now: number) => {
      frame = 0;
      ctx.clearRect(0, 0, w, h);
      const { grp, cols, trackTop, trackH, deckH } = buildCols();
      const judgeY = trackTop + trackH;
      const totalH = trackH + deckH;
      const c = draft.laneSkin.colors;

      drawLaneGroupSurface(
        ctx,
        draft.laneSkin,
        grp,
        cols,
        trackTop,
        trackH,
        totalH,
        draft.laneOpacity,
        false,
        draft.lanePatternOpacity
      );

      // Scrolling measure & beat lines
      const t = reduced || !auto ? 0.32 : (now * 0.00032) % 1;
      ctx.strokeStyle = c.measureLine;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      const m1 = trackTop + ((t + 0.2) % 1) * trackH;
      const m2 = trackTop + ((t + 0.7) % 1) * trackH;
      ctx.moveTo(grp.x + 1, m1);
      ctx.lineTo(grp.x + grp.w - 1, m1);
      ctx.moveTo(grp.x + 1, m2);
      ctx.lineTo(grp.x + grp.w - 1, m2);
      ctx.stroke();

      // Auto-trigger hit effects on beat so all 3 layers are seen together immediately
      const beatMs = 520;
      if (auto) {
        const slot = Math.floor(now / beatMs);
        if (slot !== lastBeatSlot) {
          lastBeatSlot = slot;
          const idx = demoOrder[slot % demoOrder.length];
          if (idx < cols.length) hitTimes[idx] = now;
        }
      }

      let anyActive = false;
      for (let i = 0; i < cols.length; i++) {
        const col = cols[i];
        const age = Math.max(0, now - hitTimes[i]);
        const active = age < 220 ? 1 - age / 220 : 0;
        if (age < draft.hitEffect.duration) anyActive = true;
        if (active > 0.02) {
          const rgb = col.isScratch ? c.beamScratch : col.isBlueKey ? c.beamAccent : c.beamMain;
          const bh = Math.min(trackH * 0.65, 130);
          ctx.fillStyle = `rgba(${rgb}, ${(active * 0.36).toFixed(3)})`;
          ctx.fillRect(col.x + 1, judgeY - bh, col.width - 2, bh);
        }
      }

      drawLaneJudgeBar(ctx, draft.laneSkin, grp.x, grp.w, judgeY, false);

      // Hit effects right under incoming notes (exact same stacking as gameplay)
      const maxFxScale = Math.max(0.32, Math.min(1.25, trackH / 92));
      for (let i = 0; i < cols.length; i++) {
        const age = reduced && !auto && i === 1 ? draft.hitEffect.duration * 0.36 : now - hitTimes[i];
        if (age >= 0 && age < draft.hitEffect.duration) {
          fxPainter.draw(
            ctx,
            cols[i].x + cols[i].width / 2,
            judgeY,
            cols[i].width,
            age,
            'P-GREAT',
            draft.hitIntensity,
            maxFxScale
          );
        }
      }

      // Falling demo notes & holds
      const noteH = Math.max(8, Math.min(14, Math.round(trackH * 0.06)));
      ctx.save();
      ctx.beginPath();
      ctx.rect(grp.x, trackTop, grp.w, trackH + 4);
      ctx.clip();
      for (let k = 0; k < demoOrder.length; k++) {
        const idx = demoOrder[k];
        if (idx >= cols.length) continue;
        const col = cols[idx];
        const role: NoteRole = col.isScratch ? 'scratch' : col.isBlueKey ? 'accent' : 'main';
        const p = (t + k / demoOrder.length) % 1;
        const ny = trackTop + p * trackH;
        if (k === 2) {
          const len = trackH * 0.22;
          notePainter.hold(ctx, role, 'wide', col.x + 6, ny - len, col.width - 12, len, false);
        }
        notePainter.head(ctx, role, 'wide', col.x + 3, ny - noteH / 2, col.width - 6, noteH);
      }
      ctx.restore();

      // Themed key deck below judge bar
      for (let i = 0; i < cols.length; i++) {
        const col = cols[i];
        const age = now - hitTimes[i];
        const pressed = age >= 0 && age < 180;
        const rgb = col.isScratch ? c.beamScratch : col.isBlueKey ? c.beamAccent : c.beamMain;
        ctx.fillStyle = pressed ? `rgba(${rgb}, 0.85)` : `rgba(${rgb}, 0.18)`;
        ctx.fillRect(col.x + 2, judgeY + 3, Math.max(4, col.width - 4), Math.max(6, deckH - 6));
        ctx.strokeStyle = pressed ? '#ffffff' : c.border;
        ctx.lineWidth = 1;
        ctx.strokeRect(col.x + 2, judgeY + 3, Math.max(4, col.width - 4), Math.max(6, deckH - 6));
      }

      if (auto || anyActive) frame = requestAnimationFrame(draw);
    };

    triggerRef.current = (lane: number) => {
      const idx = Math.max(0, Math.min(laneCount - 1, lane));
      hitTimes[idx] = performance.now();
      if (!frame) frame = requestAnimationFrame(draw);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const idx = ['KeyD', 'KeyF', 'KeyJ', 'KeyK'].indexOf(e.code);
      if (idx >= 0) {
        triggerRef.current(idx % laneCount);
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

    const ro = new ResizeObserver(resize);
    ro.observe(stage);
    resize();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      ro.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [draft, mode, scratchSide, auto]);

  const hitBtnCount = mode === '5k+s' ? 6 : 4;

  return (
    <section className="skin-preview" aria-label="外觀合體即時預覽">
      <div className="skin-preview-bar" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <div className="studio-preview-controls">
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
          <button
            type="button"
            className="studio-mini-btn"
            aria-pressed={brightBg}
            onClick={() => setBrightBg(!brightBg)}
            title="模擬高亮度 MV 背景下的讀譜對比"
          >
            <Sun size={12} /> 亮背景
          </button>
          <button
            type="button"
            className="studio-mini-btn"
            aria-pressed={auto}
            onClick={() => setAuto(!auto)}
            title="切換自動演示"
          >
            {auto ? <Pause size={12} /> : <Play size={12} />}
          </button>
        </div>
      </div>

      <div className={`studio-stage${brightBg ? ' is-bright-bg' : ''}`}>
        <canvas ref={canvasRef} aria-hidden="true" />
        <div className="studio-hit-zones" aria-label="點擊試打軌道">
          {Array.from({ length: hitBtnCount }, (_, i) => (
            <button
              type="button"
              key={i}
              aria-label={`試打第 ${i + 1} 軌`}
              onPointerDown={(e) => {
                if (e.button === 0) triggerRef.current(i);
              }}
            />
          ))}
        </div>
      </div>

      <div className="studio-sliders">
        <label>
          <span>軌道不透明度 <strong>{Math.round(draft.laneOpacity * 100)}%</strong></span>
          <input
            type="range"
            className="slider-neon"
            min={35}
            max={96}
            step={1}
            value={Math.round(draft.laneOpacity * 100)}
            onChange={(e) => onDraftChange({ laneOpacity: clampLaneOpacity(Number(e.target.value) / 100) })}
          />
        </label>
        <label>
          <span>花紋濃度 <strong>{Math.round(draft.lanePatternOpacity * 100)}%</strong></span>
          <input
            type="range"
            className="slider-neon"
            min={0}
            max={100}
            step={5}
            value={Math.round(draft.lanePatternOpacity * 100)}
            onChange={(e) =>
              onDraftChange({ lanePatternOpacity: clampPatternOpacity(Number(e.target.value) / 100) })
            }
          />
        </label>
      </div>

      <div className="studio-current-line">
        <span>音符 <strong>{draft.noteSkin.name}</strong></span>
        <span>軌道 <strong>{draft.laneSkin.name}</strong></span>
        <span>特效 <strong>{draft.hitEffect.name}</strong></span>
      </div>
    </section>
  );
}

interface DialogProps {
  settings: PlayerSettings;
  keyMode: KeyMode;
  initialTab: StudioTab;
  onCancel: () => void;
  onApply: (next: PlayerSettings) => void;
}

function StudioDialog({ settings, keyMode, initialTab, onCancel, onApply }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<StudioTab>(initialTab);
  const [noteFilter, setNoteFilter] = useState('全部');
  const [laneFilter, setLaneFilter] = useState('全部');
  const [fxFilter, setFxFilter] = useState('全部');
  const [favName, setFavName] = useState('');
  const [favorites, setFavorites] = useState<AppearancePreset[]>(() => loadFavoritePresets());

  const [draft, setDraft] = useState<DraftState>({
    noteSkin: getNoteSkin(settings.noteSkin),
    laneSkin: getLaneSkin(settings.laneSkin),
    hitEffect: getHitEffect(settings.hitEffect),
    hitIntensity: settings.hitIntensity,
    laneOpacity: clampLaneOpacity(settings.laneOpacity),
    lanePatternOpacity: clampPatternOpacity(settings.lanePatternOpacity),
  });

  useLayoutEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);

  const patchDraft = (patch: Partial<DraftState>) => setDraft((prev) => ({ ...prev, ...patch }));

  const applyPreset = (preset: AppearancePreset) => {
    setDraft((prev) => ({
      noteSkin: getNoteSkin(preset.noteSkin),
      laneSkin: getLaneSkin(preset.laneSkin),
      hitEffect: getHitEffect(preset.hitEffect),
      hitIntensity: preset.hitIntensity,
      laneOpacity: preset.laneOpacity ?? prev.laneOpacity,
      lanePatternOpacity: preset.lanePatternOpacity ?? prev.lanePatternOpacity,
    }));
  };

  const isPresetActive = (p: AppearancePreset) =>
    p.noteSkin === draft.noteSkin.id &&
    p.laneSkin === draft.laneSkin.id &&
    p.hitEffect === draft.hitEffect.id &&
    p.hitIntensity === draft.hitIntensity;

  const handleSaveFavorite = () => {
    const label = favName.trim() || `${draft.laneSkin.name} × ${draft.noteSkin.name}`.slice(0, 16);
    const created: AppearancePreset = {
      id: `fav-${Date.now()}`,
      name: label,
      tag: '收藏',
      noteSkin: draft.noteSkin.id,
      laneSkin: draft.laneSkin.id,
      hitEffect: draft.hitEffect.id,
      hitIntensity: draft.hitIntensity,
      laneOpacity: draft.laneOpacity,
      lanePatternOpacity: draft.lanePatternOpacity,
    };
    const next = [created, ...favorites].slice(0, 12);
    setFavorites(next);
    saveFavoritePresets(next);
    setFavName('');
  };

  const handleDeleteFavorite = (id: string) => {
    const next = favorites.filter((p) => p.id !== id);
    setFavorites(next);
    saveFavoritePresets(next);
  };

  const handleRandomize = () => {
    const rand = <T,>(arr: readonly T[]) => arr[Math.floor(Math.random() * arr.length)];
    if (tab === 'notes') {
      patchDraft({ noteSkin: rand(NOTE_SKINS) });
    } else if (tab === 'lanes') {
      patchDraft({ laneSkin: rand(LANE_SKINS) });
    } else if (tab === 'effects') {
      const pool = HIT_EFFECTS.filter((e) => e.id !== 'off');
      patchDraft({ hitEffect: rand(pool) });
    } else {
      const fxPool = HIT_EFFECTS.filter((e) => e.id !== 'off');
      setDraft((prev) => ({
        ...prev,
        noteSkin: rand(NOTE_SKINS),
        laneSkin: rand(LANE_SKINS),
        hitEffect: rand(fxPool),
      }));
    }
  };

  const handleReset = () => {
    applyPreset(THEME_PRESETS[0]);
  };

  const visibleNotes = noteFilter === '全部' ? NOTE_SKINS : NOTE_SKINS.filter((s) => s.group === noteFilter);
  const visibleLanes = laneFilter === '全部' ? LANE_SKINS : LANE_SKINS.filter((s) => s.group === laneFilter);
  const visibleFx = fxFilter === '全部' ? HIT_EFFECTS : HIT_EFFECTS.filter((e) => e.group === fxFilter);

  return (
    <dialog
      className="skin-dialog studio-dialog"
      ref={ref}
      aria-label="外觀工坊"
      onCancel={onCancel}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="skin-panel">
        <header className="skin-header studio-header">
          <Palette size={21} />
          <h2>外觀工坊</h2>
          <div className="studio-tabs" role="tablist" aria-label="外觀分類">
            {(
              [
                ['presets', '套裝', Palette],
                ['notes', '音符', Layers3],
                ['lanes', '軌道', Columns4],
                ['effects', '特效', Sparkles],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                type="button"
                role="tab"
                key={id}
                aria-selected={tab === id}
                onClick={() => setTab(id)}
              >
                <Icon size={13} /> {label}
              </button>
            ))}
          </div>
          <button type="button" className="skin-icon" aria-label="關閉外觀工坊" onClick={onCancel}>
            <X size={20} />
          </button>
        </header>

        <div className="skin-content">
          <CombinedPreview
            draft={draft}
            keyMode={keyMode}
            scratchSide={settings.scratchSide}
            onDraftChange={patchDraft}
          />

          <div className="skin-browser">
            {tab === 'presets' && (
              <div className="studio-presets-wrap">
                <div className="studio-fav-bar">
                  <input
                    type="text"
                    maxLength={16}
                    value={favName}
                    placeholder="輸入名稱收藏目前搭配..."
                    onChange={(e) => setFavName(e.target.value)}
                  />
                  <button type="button" className="neon-btn" style={{ padding: '7px 12px', fontSize: 12 }} onClick={handleSaveFavorite}>
                    <BookmarkPlus size={14} /> 收藏
                  </button>
                </div>

                {favorites.length > 0 && (
                  <>
                    <div style={{ fontSize: 11.5, color: '#94a3b8', fontWeight: 700 }}>
                      我的收藏（{favorites.length}/12）
                    </div>
                    <div className="studio-preset-grid">
                      {favorites.map((p) => {
                        const n = getNoteSkin(p.noteSkin);
                        const l = getLaneSkin(p.laneSkin);
                        const f = getHitEffect(p.hitEffect);
                        return (
                          <div
                            key={p.id}
                            role="button"
                            tabIndex={0}
                            className={`studio-preset-card${isPresetActive(p) ? ' is-active' : ''}`}
                            onClick={() => applyPreset(p)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') applyPreset(p);
                            }}
                          >
                            <button
                              type="button"
                              className="studio-del-btn"
                              aria-label={`刪除收藏 ${p.name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteFavorite(p.id);
                              }}
                            >
                              <Trash2 size={12} />
                            </button>
                            <div className="studio-preset-head" style={{ paddingRight: 24 }}>
                              <strong>{p.name}</strong>
                              <span>{p.tag}</span>
                            </div>
                            <div className="studio-preset-swatches">
                              <i style={{ background: l.colors.bg, borderColor: l.colors.border }} />
                              <i style={{ background: n.colors.main }} />
                              <i style={{ background: n.colors.accent }} />
                              <i style={{ background: f.primary }} />
                            </div>
                            <div className="studio-preset-meta">
                              {l.name} · {n.name} · {f.name}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}

                <div style={{ fontSize: 11.5, color: '#94a3b8', fontWeight: 700 }}>
                  精選主題套裝
                </div>
                <div className="studio-preset-grid">
                  {THEME_PRESETS.map((p) => {
                    const n = getNoteSkin(p.noteSkin);
                    const l = getLaneSkin(p.laneSkin);
                    const f = getHitEffect(p.hitEffect);
                    return (
                      <button
                        type="button"
                        key={p.id}
                        className={`studio-preset-card${isPresetActive(p) ? ' is-active' : ''}`}
                        onClick={() => applyPreset(p)}
                      >
                        <div className="studio-preset-head">
                          <strong>{p.name}</strong>
                          <span>{p.tag}</span>
                        </div>
                        <div className="studio-preset-swatches">
                          <i style={{ background: l.colors.bg, borderColor: l.colors.border }} />
                          <i style={{ background: n.colors.main }} />
                          <i style={{ background: n.colors.accent }} />
                          <i style={{ background: f.primary }} />
                        </div>
                        <div className="studio-preset-meta">
                          {l.name} · {n.name} · {f.name}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {tab === 'notes' && (
              <>
                <div className="skin-filters" role="group" aria-label="篩選音符系列">
                  {(['全部', ...SKIN_GROUPS] as const).map((g) => (
                    <button type="button" key={g} aria-pressed={noteFilter === g} onClick={() => setNoteFilter(g)}>
                      {g}{g === '全部' && <small>{NOTE_SKINS.length}</small>}
                    </button>
                  ))}
                </div>
                <div className="skin-grid" role="radiogroup" aria-label="選擇音符皮膚">
                  {visibleNotes.map((item) => (
                    <label key={item.id} className={`skin-tile${draft.noteSkin === item ? ' is-selected' : ''}`}>
                      <input
                        type="radio"
                        name="studio-note"
                        checked={draft.noteSkin === item}
                        value={item.id}
                        onChange={() => patchDraft({ noteSkin: item })}
                        aria-label={item.name}
                      />
                      <NoteSamples skin={item} />
                      <span>{item.name}</span>
                      {draft.noteSkin === item && <Check className="skin-check" size={15} strokeWidth={3} />}
                      {settings.noteSkin === item.id && <small>使用中</small>}
                    </label>
                  ))}
                </div>
              </>
            )}

            {tab === 'lanes' && (
              <>
                <div className="skin-filters" role="group" aria-label="篩選軌道系列">
                  {(['全部', ...LANE_GROUPS] as const).map((g) => (
                    <button type="button" key={g} aria-pressed={laneFilter === g} onClick={() => setLaneFilter(g)}>
                      {g}{g === '全部' && <small>{LANE_SKINS.length}</small>}
                    </button>
                  ))}
                </div>
                <div className="skin-grid" role="radiogroup" aria-label="選擇軌道皮膚">
                  {visibleLanes.map((item) => (
                    <label key={item.id} className={`skin-tile${draft.laneSkin === item ? ' is-selected' : ''}`}>
                      <input
                        type="radio"
                        name="studio-lane"
                        checked={draft.laneSkin === item}
                        value={item.id}
                        onChange={() => patchDraft({ laneSkin: item })}
                        aria-label={item.name}
                      />
                      <LaneThumb skin={item} patternOpacity={draft.lanePatternOpacity} />
                      <span>{item.name}</span>
                      {draft.laneSkin === item && <Check className="skin-check" size={15} strokeWidth={3} />}
                      {settings.laneSkin === item.id && <small>使用中</small>}
                    </label>
                  ))}
                </div>
              </>
            )}

            {tab === 'effects' && (
              <>
                <div className="studio-intensity-row">
                  <span>特效強度</span>
                  <div className="pill-toggle" role="group" aria-label="特效強度">
                    {INTENSITY_LEVELS.map(([level, label]) => (
                      <button
                        type="button"
                        key={level}
                        className={draft.hitIntensity === level ? 'active' : ''}
                        aria-pressed={draft.hitIntensity === level}
                        onClick={() => patchDraft({ hitIntensity: level })}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="skin-filters" role="group" aria-label="篩選特效系列">
                  {(['全部', ...EFFECT_GROUPS] as const).map((g) => (
                    <button type="button" key={g} aria-pressed={fxFilter === g} onClick={() => setFxFilter(g)}>
                      {g}{g === '全部' && <small>{HIT_EFFECTS.length}</small>}
                    </button>
                  ))}
                </div>
                <div className="skin-grid" role="radiogroup" aria-label="選擇打擊特效">
                  {visibleFx.map((item) => (
                    <label key={item.id} className={`skin-tile${draft.hitEffect === item ? ' is-selected' : ''}`}>
                      <input
                        type="radio"
                        name="studio-fx"
                        checked={draft.hitEffect === item}
                        value={item.id}
                        onChange={() => patchDraft({ hitEffect: item })}
                        aria-label={item.name}
                      />
                      <FxThumb effect={item} />
                      <span>{item.name}</span>
                      {draft.hitEffect === item && <Check className="skin-check" size={15} strokeWidth={3} />}
                      {settings.hitEffect === item.id && <small>使用中</small>}
                    </label>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        <footer className="skin-footer">
          <button type="button" className="skin-action" onClick={handleReset}>
            <RotateCcw size={15} />原版
          </button>
          <button type="button" className="skin-action" onClick={handleRandomize}>
            <Dices size={16} />{tab === 'presets' ? '隨機搭' : '隨機試'}
          </button>
          <button type="button" className="neon-btn neon-btn-ghost" onClick={onCancel}>
            取消
          </button>
          <button
            type="button"
            className="neon-btn neon-btn-primary"
            onClick={() =>
              onApply({
                ...settings,
                noteSkin: draft.noteSkin.id,
                laneSkin: draft.laneSkin.id,
                hitEffect: draft.hitEffect.id,
                hitIntensity: draft.hitIntensity,
                laneOpacity: draft.laneOpacity,
                lanePatternOpacity: draft.lanePatternOpacity,
              })
            }
          >
            <Check size={16} strokeWidth={3} />套用外觀
          </button>
        </footer>
      </div>
    </dialog>
  );
}

interface Props {
  settings: PlayerSettings;
  onChange: (next: PlayerSettings) => void;
  keyMode?: KeyMode;
  compact?: boolean;
  initialTab?: StudioTab;
}

export function AppearanceStudio({ settings, onChange, keyMode, compact, initialTab = 'presets' }: Props) {
  const [open, setOpen] = useState(false);
  const noteSkin = getNoteSkin(settings.noteSkin);
  const laneSkin = getLaneSkin(settings.laneSkin);
  const hitEffect = getHitEffect(settings.hitEffect);
  const mode =
    settings.partyMode === 'tabletop-180' || settings.partyMode === 'versus-split'
      ? '4k'
      : keyMode ?? settings.keyMode;

  return (
    <>
      <button
        type="button"
        className={compact ? 'neon-btn studio-trigger-compact' : 'studio-trigger'}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        title={`外觀工坊 · ${laneSkin.name} / ${noteSkin.name} / ${hitEffect.name}`}
      >
        <Palette size={compact ? 15 : 18} color="#67e8f9" />
        {compact ? (
          '外觀'
        ) : (
          <>
            <span className="studio-trigger-meta">
              <span>外觀工坊（套裝 / 音符 / 軌道 / 特效）</span>
              <small>
                {laneSkin.name} · {noteSkin.name} · {hitEffect.name}
              </small>
            </span>
            <ChevronRight size={16} />
          </>
        )}
      </button>
      {open &&
        createPortal(
          <StudioDialog
            settings={settings}
            keyMode={mode}
            initialTab={initialTab}
            onCancel={() => setOpen(false)}
            onApply={(next) => {
              onChange(next);
              setOpen(false);
            }}
          />,
          document.body
        )}
    </>
  );
}
