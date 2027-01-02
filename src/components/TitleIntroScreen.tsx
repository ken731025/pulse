import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Play, Sparkles } from 'lucide-react';
import { sharedAudioEngine } from '../audio/AudioEngine';
import {
  INTRO_EXIT_DURATION_MS,
  computeIntroProgress,
  drawTitleBackdrop,
} from '../engine/TitleIntroEngine';
import './TitleIntroScreen.css';

interface TitleIntroScreenProps {
  chartCount: number;
  onStart: () => void;
}

const EQ_BAR_SPECS = Array.from({ length: 18 }, (_, i) => {
  const distFromCenter = Math.abs(i - 8.5) / 8.5;
  const maxScale = Math.max(0.32, 0.96 - distFromCenter * 0.45);
  return {
    id: i,
    dur: `${(0.55 + ((i * 17) % 7) * 0.11).toFixed(2)}s`,
    delay: `${(-((i * 13) % 10) * 0.12).toFixed(2)}s`,
    max: maxScale.toFixed(2),
  };
});

export const TitleIntroScreen: React.FC<TitleIntroScreenProps> = ({
  chartCount,
  onStart,
}) => {
  const reducedMotion = useMemo(
    () =>
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches),
    []
  );

  const [ready, setReady] = useState(reducedMotion);
  const [exiting, setExiting] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const emblemRef = useRef<HTMLDivElement | null>(null);
  const logoRef = useRef<HTMLDivElement | null>(null);
  const bootFillRef = useRef<HTMLDivElement | null>(null);
  const bootPctRef = useRef<HTMLSpanElement | null>(null);
  const bootLabelRef = useRef<HTMLSpanElement | null>(null);

  const startPerfRef = useRef(0);
  const readyRef = useRef(reducedMotion);
  const exitStartPerfRef = useRef<number | null>(null);
  const completedRef = useRef(false);
  const onStartRef = useRef(onStart);
  onStartRef.current = onStart;

  const triggerStart = useCallback(() => {
    if (completedRef.current || exitStartPerfRef.current !== null) return;

    // Unlock Web Audio right inside user gesture & play arcade start chime!
    try {
      sharedAudioEngine.unlockForMobile();
      sharedAudioEngine.ensureContext();
      sharedAudioEngine.playTitleStartChime();
    } catch {
      // Pure visual fallback when Web Audio is unavailable
    }

    if (!readyRef.current) {
      readyRef.current = true;
      setReady(true);
    }

    exitStartPerfRef.current = performance.now();
    setExiting(true);

    const delay = reducedMotion ? 120 : INTRO_EXIT_DURATION_MS;
    window.setTimeout(() => {
      if (completedRef.current) return;
      completedRef.current = true;
      onStartRef.current();
    }, delay);
  }, [reducedMotion]);

  // Keyboard shortcut: Enter or Space enters the site once ready (or accelerates boot)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        triggerStart();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [triggerStart]);

  // 60-144Hz zero-shadowBlur Canvas stage animation + boot reveal timeline
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    let cssW = window.innerWidth;
    let cssH = window.innerHeight;
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cssW = Math.max(1, window.innerWidth);
      cssH = Math.max(1, window.innerHeight);
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    startPerfRef.current = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - startPerfRef.current;
      const intro = computeIntroProgress(elapsed, reducedMotion);

      if (intro.ready && !readyRef.current) {
        readyRef.current = true;
        setReady(true);
      }

      if (emblemRef.current) {
        const s = 0.72 + intro.reveal01 * 0.28;
        emblemRef.current.style.opacity = `${intro.boot01.toFixed(3)}`;
        emblemRef.current.style.transform = `scale(${s.toFixed(3)})`;
      }
      if (logoRef.current) {
        const ty = (1 - intro.reveal01) * 20;
        logoRef.current.style.opacity = `${intro.reveal01.toFixed(3)}`;
        logoRef.current.style.transform = `translate3d(0, ${ty.toFixed(1)}px, 0)`;
      }
      if (bootFillRef.current) {
        bootFillRef.current.style.width = `${intro.loadPercent}%`;
      }
      if (bootPctRef.current) {
        bootPctRef.current.textContent = `${intro.loadPercent}%`;
      }
      if (bootLabelRef.current) {
        bootLabelRef.current.textContent = intro.ready
          ? `SYSTEM READY • ${chartCount} CHARTS`
          : 'BOOTING RHYTHM ENGINE...';
      }

      const exit01 =
        exitStartPerfRef.current !== null
          ? Math.min(1, Math.max(0, (now - exitStartPerfRef.current) / INTRO_EXIT_DURATION_MS))
          : 0;

      drawTitleBackdrop(ctx, cssW, cssH, now, intro.boot01, exit01, reducedMotion);

      if (!completedRef.current) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [chartCount, reducedMotion]);

  return (
    <div className={`title-intro-root ${exiting ? 'exiting' : ''}`} data-testid="title-intro-screen">
      <canvas ref={canvasRef} className="title-intro-canvas" aria-hidden="true" />
      <div className="title-intro-scanlines" aria-hidden="true" />

      <div className="title-intro-content">
        <div ref={emblemRef} className="title-emblem-stage">
          <div className="title-eq-bars" aria-hidden="true">
            {EQ_BAR_SPECS.map((bar) => (
              <span
                key={bar.id}
                className="title-eq-bar"
                style={
                  {
                    '--eq-dur': bar.dur,
                    '--eq-delay': bar.delay,
                    '--eq-max': bar.max,
                  } as React.CSSProperties
                }
              />
            ))}
          </div>

          <div className="title-vinyl-ring" aria-hidden="true">
            <div className="title-vinyl-inner">
              <div className="title-vinyl-core">
                <div className="title-vinyl-dot" />
              </div>
            </div>
          </div>
        </div>

        <div ref={logoRef} className="title-logo-wrap">
          <span className="title-edition-pill font-display">
            <Sparkles size={13} color="#fef08a" /> 2027 ARCADE EDITION
          </span>
          <h1 className="font-display title-wordmark">PULSE</h1>
          <div className="font-display title-subtitle">
            BM98 TRIBUTE // VIDEO RHYTHM ENGINE
          </div>
        </div>

        <div className="title-boot-bar-wrap" aria-live="polite">
          <div className="title-boot-status font-display">
            <span ref={bootLabelRef}>BOOTING RHYTHM ENGINE...</span>
            <span ref={bootPctRef}>0%</span>
          </div>
          <div className="title-boot-track">
            <div ref={bootFillRef} className="title-boot-fill" />
          </div>
        </div>

        <div className="title-start-area">
          <button
            type="button"
            className={`font-display title-start-btn ${ready ? 'ready' : ''}`}
            onClick={triggerStart}
            disabled={exiting}
            aria-label="START 進入 PULSE"
          >
            <Play size={22} fill="currentColor" /> START
          </button>
          <div className={`font-display title-key-hint ${ready ? 'ready' : ''}`}>
            PRESS START • CLICK / TAP / ENTER
          </div>
        </div>
      </div>

      <footer className="title-footer-bar font-display">
        <span>5K+S &amp; 4K</span>
        <span>•</span>
        <span>ONLINE VERSUS &amp; RELAY</span>
        <span>•</span>
        <span>LYRIA 4 TRACKS</span>
      </footer>
    </div>
  );
};
