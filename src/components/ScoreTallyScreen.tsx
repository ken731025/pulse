import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Flame, Sparkles, Swords, Trophy } from 'lucide-react';
import { sharedAudioEngine } from '../audio/AudioEngine';
import {
  RANK_TALLY_STYLE,
  computeTallyFrame,
  getTallyPhaseMarks,
  isNewRecordResult,
  resolveTallyBanner,
} from '../engine/ScoreTallyTimeline';
import type { PlayResult } from '../types/game';
import './ScoreTallyScreen.css';

export interface DanNextStagePreview {
  courseBadge: string;
  stageNumber: number; // 1-based next stage number (2..4)
  totalStages: number;
  nextTitle: string;
  nextDifficulty: string;
  nextLevel: number;
  remainingGauge: number;
}

interface ScoreTallyScreenProps {
  result: PlayResult;
  previousBestScore?: number | null;
  danNextStage?: DanNextStagePreview | null;
  onFinish: () => void;
}

const JUDGE_META = [
  { label: 'PERFECT', color: '#fef08a' },
  { label: 'GREAT', color: '#facc15' },
  { label: 'GOOD', color: '#38bdf8' },
  { label: 'BAD', color: '#e879f9' },
  { label: 'POOR', color: '#fb7185' },
] as const;

export const ScoreTallyScreen: React.FC<ScoreTallyScreenProps> = ({
  result,
  previousBestScore = null,
  danNextStage = null,
  onFinish,
}) => {
  const banner = useMemo(() => resolveTallyBanner(result), [result]);
  const rankMeta = RANK_TALLY_STYLE[result.rank] ?? RANK_TALLY_STYLE.F;
  const isDanIntermission = Boolean(danNextStage);
  const reducedMotion = useMemo(
    () =>
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches),
    []
  );
  const isNewRecord = useMemo(
    () => isNewRecordResult(result, previousBestScore),
    [result, previousBestScore]
  );
  const scoreDelta =
    isNewRecord && typeof previousBestScore === 'number'
      ? result.score - previousBestScore
      : 0;

  const [settled, setSettled] = useState(reducedMotion);
  const [bonusesVisible, setBonusesVisible] = useState(reducedMotion);
  const settledRef = useRef(reducedMotion);
  const finishedRef = useRef(false);
  const startPerfRef = useRef(0);
  const manualSettleOffsetRef = useRef<number | null>(null);
  const lastTickAtRef = useRef(-9999);
  const stampPlayedRef = useRef(false);

  // High-frequency DOM refs for 0-re-render 60-144Hz animation
  const bannerRef = useRef<HTMLDivElement | null>(null);
  const scoreValRef = useRef<HTMLDivElement | null>(null);
  const accValRef = useRef<HTMLDivElement | null>(null);
  const comboValRef = useRef<HTMLDivElement | null>(null);
  const gaugePctRef = useRef<HTMLSpanElement | null>(null);
  const gaugeFillRef = useRef<HTMLDivElement | null>(null);
  const judgeCellRefs = useRef<(HTMLDivElement | null)[]>([]);
  const judgeNumRefs = useRef<(HTMLDivElement | null)[]>([]);
  const rankLetterRef = useRef<HTMLDivElement | null>(null);
  const shockwaveRef = useRef<HTMLDivElement | null>(null);

  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  const finishOnce = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    onFinishRef.current();
  }, []);

  const applyFrameToDom = useCallback(
    (elapsedMs: number) => {
      const f = computeTallyFrame(elapsedMs, result, {
        isDanIntermission,
        reducedMotion,
        previousBestScore,
      });

      if (bannerRef.current) {
        bannerRef.current.style.opacity = `${f.banner01.toFixed(3)}`;
        bannerRef.current.style.transform = `translate3d(${((1 - f.banner01) * -28).toFixed(1)}px, 0, 0)`;
      }
      if (scoreValRef.current) {
        scoreValRef.current.textContent = String(f.displayScore).padStart(7, '0');
      }
      if (accValRef.current) {
        accValRef.current.textContent = `${f.displayAccuracy.toFixed(2)}%`;
      }
      if (comboValRef.current) {
        comboValRef.current.textContent = `${f.displayCombo}`;
      }
      if (gaugePctRef.current) {
        gaugePctRef.current.textContent = `${Math.round(f.displayGauge)}%`;
      }
      if (gaugeFillRef.current) {
        gaugeFillRef.current.style.width = `${Math.max(0, Math.min(100, f.displayGauge)).toFixed(1)}%`;
      }

      for (let i = 0; i < 5; i++) {
        const cell = judgeCellRefs.current[i];
        if (cell) {
          const r = f.judgeReveal01[i];
          cell.style.opacity = `${(0.18 + r * 0.82).toFixed(3)}`;
          cell.style.transform = `translate3d(0, ${((1 - r) * 10).toFixed(1)}px, 0)`;
        }
        const num = judgeNumRefs.current[i];
        if (num) {
          num.textContent = `${f.judgeCounts[i]}`;
        }
      }

      if (rankLetterRef.current) {
        rankLetterRef.current.style.opacity = `${f.rankStampOpacity.toFixed(3)}`;
        rankLetterRef.current.style.transform = `scale(${f.rankStampScale.toFixed(3)})`;
      }
      if (shockwaveRef.current) {
        const sw = f.shockwave01;
        shockwaveRef.current.style.opacity =
          sw > 0 && sw < 1 ? `${((1 - sw) * 0.85).toFixed(3)}` : '0';
        shockwaveRef.current.style.transform = `scale(${(0.45 + sw * 1.95).toFixed(3)})`;
      }

      return f;
    },
    [result, isDanIntermission, reducedMotion, previousBestScore]
  );

  // Two-step skip per user preference:
  // Step 1 (while rolling/stamping): snap immediately to full settled score & stamped rank
  // Step 2 (once settled): advance immediately to ResultScreen / next Dan stage
  const handleAdvanceOrSkip = useCallback(() => {
    if (finishedRef.current) return;
    if (!settledRef.current) {
      const marks = getTallyPhaseMarks({ isDanIntermission, reducedMotion, previousBestScore });
      settledRef.current = true;
      setSettled(true);
      setBonusesVisible(true);
      manualSettleOffsetRef.current = marks.stampEndMs;
      applyFrameToDom(marks.stampEndMs);
      if (!stampPlayedRef.current) {
        stampPlayedRef.current = true;
        sharedAudioEngine.playRankStamp(result.rank, isNewRecord);
      }
      return;
    }
    finishOnce();
  }, [
    applyFrameToDom,
    finishOnce,
    isDanIntermission,
    isNewRecord,
    previousBestScore,
    reducedMotion,
    result.rank,
  ]);

  useEffect(() => {
    finishedRef.current = false;
    settledRef.current = reducedMotion;
    stampPlayedRef.current = false;
    manualSettleOffsetRef.current = null;
    lastTickAtRef.current = -9999;

    sharedAudioEngine.playTallyBanner(result.cleared, result.fullCombo);
    startPerfRef.current = performance.now();

    let rafId = 0;
    const loop = (now: number) => {
      if (finishedRef.current) return;
      // If user snapped early to settled state, wait calmly for their second click (no jarring instant jump)
      if (manualSettleOffsetRef.current !== null) {
        return;
      }

      const elapsed = now - startPerfRef.current;
      const frame = applyFrameToDom(elapsed);

      if (!reducedMotion && frame.phase === 'rolling' && now - lastTickAtRef.current >= 58) {
        lastTickAtRef.current = now;
        sharedAudioEngine.playTallyTick(frame.roll01);
      }

      if (frame.rankVisible && !stampPlayedRef.current) {
        stampPlayedRef.current = true;
        sharedAudioEngine.playRankStamp(result.rank, frame.isNewRecord);
      }

      if (frame.showBonuses && !settledRef.current) {
        setBonusesVisible(true);
      }

      if ((frame.phase === 'hold' || frame.phase === 'done') && !settledRef.current) {
        settledRef.current = true;
        setSettled(true);
      }

      if (frame.completed) {
        finishOnce();
        return;
      }
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [applyFrameToDom, finishOnce, reducedMotion, result]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') {
        e.preventDefault();
        handleAdvanceOrSkip();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleAdvanceOrSkip]);

  return (
    <div
      className="arcade-bg tally-root"
      role="button"
      tabIndex={0}
      aria-label="過場算分畫面，點擊或按空白鍵跳過"
      onClick={handleAdvanceOrSkip}
      style={
        {
          '--tally-accent': banner.accent,
          '--tally-secondary': banner.secondary,
          '--tally-glow-rgb': banner.glowRgb,
          '--rank-color': rankMeta.color,
          '--rank-glow-rgb': rankMeta.glowRgb,
        } as React.CSSProperties
      }
    >
      <div className="tally-beam-bg" aria-hidden="true">
        <div className="tally-beam-stripe b1" />
        <div className="tally-beam-stripe b2" />
      </div>

      <div className="tally-card">
        <div ref={bannerRef} className="tally-banner">
          <div>
            <h1 className="font-display tally-headline">{banner.headline}</h1>
            <div className="tally-subline">{banner.subline}</div>
          </div>
          <div className="tally-song-meta">
            <div className="tally-song-title">{result.title}</div>
            <div className="tally-song-diff font-display">
              {result.keyMode.toUpperCase()} • {result.difficulty} ★{result.level}
            </div>
          </div>
        </div>

        <div className="tally-main-grid">
          <div className="tally-metrics-col">
            <div className="tally-score-block">
              <div className="tally-score-label-row">
                <span className="tally-mini-label font-display">SCORE</span>
                <span
                  className={`tally-new-record-pill font-display ${
                    isNewRecord && bonusesVisible ? 'visible' : ''
                  }`}
                >
                  <Sparkles size={12} /> NEW RECORD +{scoreDelta.toLocaleString()}
                </span>
              </div>
              <div ref={scoreValRef} className="font-display tally-score-value">
                0000000
              </div>
            </div>

            <div className="tally-submetrics">
              <div className="tally-mini-card">
                <div className="tally-mini-label font-display">ACCURACY</div>
                <div ref={accValRef} className="font-display tally-mini-val" style={{ color: '#67e8f9' }}>
                  0.00%
                </div>
              </div>
              <div className="tally-mini-card">
                <div className="tally-mini-label font-display">
                  MAX COMBO
                  {(result.maxFeverLevel ?? 1) >= 2 && (
                    <span style={{ color: '#fef08a', marginLeft: 6 }}>
                      FEVER x{result.maxFeverLevel}
                    </span>
                  )}
                </div>
                <div ref={comboValRef} className="font-display tally-mini-val" style={{ color: '#fef08a' }}>
                  0
                </div>
              </div>
            </div>

            <div className="tally-judges">
              {JUDGE_META.map((jm, idx) => (
                <div
                  key={jm.label}
                  ref={(el) => {
                    judgeCellRefs.current[idx] = el;
                  }}
                  className="tally-judge-cell"
                >
                  <div className="tally-judge-label font-display" style={{ color: jm.color }}>
                    {jm.label}
                  </div>
                  <div
                    ref={(el) => {
                      judgeNumRefs.current[idx] = el;
                    }}
                    className="tally-judge-num font-display"
                  >
                    0
                  </div>
                </div>
              ))}
            </div>

            <div className="tally-gauge-wrap">
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#94a3b8' }}>
                <span className="font-display">GROOVE GAUGE</span>
                <span ref={gaugePctRef} className="font-display" style={{ color: '#e2e8f0', fontWeight: 700 }}>
                  0%
                </span>
              </div>
              <div className="tally-gauge-track">
                <div ref={gaugeFillRef} className="tally-gauge-fill" />
              </div>
            </div>
          </div>

          <div className="tally-rank-col">
            <div ref={shockwaveRef} className="tally-shockwave" aria-hidden="true" />
            <div style={{ fontSize: 11, color: '#94a3b8', letterSpacing: '0.16em', marginBottom: 4 }} className="font-display">
              CLEAR RANK
            </div>
            <div ref={rankLetterRef} className="font-display tally-rank-letter">
              {result.rank}
            </div>
            <div className={`tally-rank-tagline font-display ${bonusesVisible ? 'visible' : ''}`}>
              {rankMeta.tagline}
            </div>
          </div>
        </div>

        <div className={`tally-bonus-strip ${bonusesVisible ? 'visible' : ''}`}>
          {(result.seasonXpGained ?? 0) > 0 && (
            <span
              className="badge font-display"
              style={{
                background: 'rgba(56,189,248,0.2)',
                color: '#7dd3fc',
                border: '1px solid rgba(56,189,248,0.5)',
              }}
            >
              +{result.seasonXpGained} SEASON XP
            </span>
          )}
          {result.bossName && (
            <span
              className="badge font-display"
              style={{
                background: result.bossDefeated ? 'rgba(52,211,153,0.22)' : 'rgba(244,63,94,0.22)',
                color: result.bossDefeated ? '#6ee7b7' : '#fda4af',
                border: `1px solid ${result.bossDefeated ? 'rgba(52,211,153,0.55)' : 'rgba(244,63,94,0.5)'}`,
              }}
            >
              <Swords size={12} />{' '}
              {result.bossDefeated ? `${result.bossName} 討伐成功` : `${result.bossName} 殘血 ${Math.ceil((result.bossHpRemainingRatio ?? 0) * 100)}%`}
            </span>
          )}
          {(result.burstCount ?? 0) > 0 && (
            <span
              className="badge font-display"
              style={{
                background: 'rgba(232,121,249,0.2)',
                color: '#f5d0fe',
                border: '1px solid rgba(232,121,249,0.5)',
              }}
            >
              <Flame size={12} /> MV 覺醒 ×{result.burstCount}
            </span>
          )}
          {result.versusResult && (
            <span
              className="badge font-display"
              style={{
                background: 'rgba(250,204,21,0.2)',
                color: '#fef08a',
                border: '1px solid rgba(250,204,21,0.55)',
              }}
            >
              <Trophy size={12} />{' '}
              {result.versusResult.winner === 'TIE' ? '平手 TIE' : `${result.versusResult.winner} WIN!`}
            </span>
          )}
        </div>

        {danNextStage && (
          <div className="tally-dan-next">
            <span>
              <strong>{danNextStage.courseBadge}</strong> • 第 {danNextStage.stageNumber}/{danNextStage.totalStages} 曲即將登場：
              <strong>{danNextStage.nextTitle}</strong> [{danNextStage.nextDifficulty} ★{danNextStage.nextLevel}]
            </span>
            <span className="font-display">
              繼承血條 {Math.round(danNextStage.remainingGauge)}%
            </span>
          </div>
        )}

        <div className="tally-footer">
          <span>{result.artist}</span>
          <span className="tally-skip-hint">
            {settled
              ? danNextStage
                ? '點擊畫面或按 SPACE 進入下一曲'
                : '點擊畫面或按 SPACE 進入詳細結算'
              : '點擊畫面或按 SPACE 立即展開評級'}
            <ArrowRight size={14} />
          </span>
        </div>
      </div>
    </div>
  );
};
