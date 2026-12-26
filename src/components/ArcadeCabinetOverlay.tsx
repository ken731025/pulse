import React, { useEffect, useRef, useState } from 'react';

export interface ArcadeCabinetOverlayProps {
  enabled: boolean;
  coinInserted: boolean;
  onInsertCoin: () => void;
  glitchTrigger: number;
  isDanger: boolean;
}

const CRT_POWER_ON_DURATION_MS = 680;
const VHS_GLITCH_DURATION_MS = 140;

const OVERLAY_STYLES = `
@keyframes pulse-crt-blink {
  0%, 48% { opacity: 1; text-shadow: 0 0 14px rgba(250, 204, 21, 0.9), 0 0 28px rgba(251, 146, 60, 0.55); }
  50%, 96% { opacity: 0.28; text-shadow: 0 0 4px rgba(250, 204, 21, 0.3); }
  100% { opacity: 1; }
}

@keyframes pulse-crt-beam-open {
  0% {
    opacity: 1;
    transform: scaleX(0.02) scaleY(0.006);
    filter: brightness(2.6);
  }
  34% {
    opacity: 1;
    transform: scaleX(1) scaleY(0.008);
    filter: brightness(2.2);
  }
  72% {
    opacity: 0.92;
    transform: scaleX(1) scaleY(1);
    filter: brightness(1.35);
  }
  100% {
    opacity: 0;
    transform: scaleX(1.02) scaleY(1.02);
    filter: brightness(1);
  }
}

@keyframes pulse-crt-flash-bg {
  0% { opacity: 0.96; }
  45% { opacity: 0.85; }
  100% { opacity: 0; }
}

@keyframes pulse-vhs-glitch-band {
  0% {
    opacity: 0.92;
    transform: translate3d(-4px, 0, 0) skewX(-2deg);
  }
  35% {
    opacity: 0.85;
    transform: translate3d(5px, -2px, 0) skewX(2.5deg);
  }
  70% {
    opacity: 0.78;
    transform: translate3d(-3px, 1px, 0) skewX(-1.5deg);
  }
  100% {
    opacity: 0;
    transform: translate3d(0, 0, 0) skewX(0deg);
  }
}

@keyframes pulse-rgb-aberration {
  0% {
    opacity: 0.88;
    box-shadow: inset 6px 0 0 rgba(255, 45, 85, 0.42), inset -6px 0 0 rgba(34, 211, 238, 0.44);
  }
  50% {
    opacity: 0.75;
    box-shadow: inset -5px 0 0 rgba(255, 45, 85, 0.36), inset 5px 0 0 rgba(34, 211, 238, 0.4);
  }
  100% {
    opacity: 0;
    box-shadow: inset 0 0 0 rgba(255, 45, 85, 0), inset 0 0 0 rgba(34, 211, 238, 0);
  }
}

@keyframes pulse-danger-vignette {
  0%, 100% {
    opacity: 0.42;
  }
  50% {
    opacity: 0.78;
  }
}
`;

export const ArcadeCabinetOverlay: React.FC<ArcadeCabinetOverlayProps> = ({
  enabled,
  coinInserted,
  onInsertCoin,
  glitchTrigger,
  isDanger,
}) => {
  const [powerOnAnimating, setPowerOnAnimating] = useState(false);
  const [glitchActive, setGlitchActive] = useState(false);
  const [glitchSeed, setGlitchSeed] = useState(0);

  const prevCoinRef = useRef(coinInserted);
  const prevGlitchTriggerRef = useRef(glitchTrigger);
  const prevDangerRef = useRef(isDanger);
  const powerOnTimerRef = useRef<number | null>(null);
  const glitchTimerRef = useRef<number | null>(null);

  const triggerPowerOnAnimation = () => {
    if (powerOnTimerRef.current !== null) {
      window.clearTimeout(powerOnTimerRef.current);
    }
    setPowerOnAnimating(true);
    powerOnTimerRef.current = window.setTimeout(() => {
      setPowerOnAnimating(false);
      powerOnTimerRef.current = null;
    }, CRT_POWER_ON_DURATION_MS);
  };

  const triggerGlitchBurst = () => {
    if (glitchTimerRef.current !== null) {
      window.clearTimeout(glitchTimerRef.current);
    }
    setGlitchSeed((s) => s + 1);
    setGlitchActive(true);
    glitchTimerRef.current = window.setTimeout(() => {
      setGlitchActive(false);
      glitchTimerRef.current = null;
    }, VHS_GLITCH_DURATION_MS);
  };

  // 監聽投幣狀態由 false -> true，自動播放 CRT 水平白線展開開機動畫
  useEffect(() => {
    if (enabled && !prevCoinRef.current && coinInserted) {
      triggerPowerOnAnimation();
    }
    prevCoinRef.current = coinInserted;
  }, [enabled, coinInserted]);

  // 監聽 glitchTrigger 變化：觸發 140ms VHS 橫條雜訊與 RGB 色差閃動
  useEffect(() => {
    if (!enabled) {
      prevGlitchTriggerRef.current = glitchTrigger;
      return;
    }
    if (glitchTrigger !== prevGlitchTriggerRef.current && glitchTrigger > 0) {
      triggerGlitchBurst();
    }
    prevGlitchTriggerRef.current = glitchTrigger;
  }, [enabled, glitchTrigger]);

  // 監聽 isDanger 狀態：進入危險時立即閃動，並於危險期間週期性觸發 140ms VHS 色差干擾
  useEffect(() => {
    if (!enabled || !coinInserted) {
      prevDangerRef.current = isDanger;
      return;
    }
    if (isDanger && !prevDangerRef.current) {
      triggerGlitchBurst();
    }
    prevDangerRef.current = isDanger;

    if (!isDanger) return;
    const intervalId = window.setInterval(() => {
      triggerGlitchBurst();
    }, 1150);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [enabled, coinInserted, isDanger]);

  // 清理計時器
  useEffect(() => {
    return () => {
      if (powerOnTimerRef.current !== null) {
        window.clearTimeout(powerOnTimerRef.current);
      }
      if (glitchTimerRef.current !== null) {
        window.clearTimeout(glitchTimerRef.current);
      }
    };
  }, []);

  if (!enabled) return null;

  const handleInsertCoinClick = () => {
    triggerPowerOnAnimation();
    onInsertCoin();
  };

  // 根據 glitchSeed 計算雜訊橫條位置，讓每次閃動位置自然跳動
  const bandTopA = 14 + ((glitchSeed * 29) % 58);
  const bandTopB = 26 + ((glitchSeed * 43) % 60);

  return (
    <>
      <style>{OVERLAY_STYLES}</style>

      {/* 未投幣待機畫面：復古 1998 街機金屬外框與閃爍 INSERT COIN [0/1] 按鈕 */}
      {!coinInserted && (
        <div
          role="dialog"
          aria-label="1998 Arcade Cabinet Coin Slot"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 90,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
            background:
              'radial-gradient(circle at 50% 42%, rgba(12, 18, 34, 0.86) 0%, rgba(3, 5, 11, 0.96) 76%)',
            backdropFilter: 'blur(4px)',
          }}
        >
          {/* 1998 街機金屬拉絲機台外框 */}
          <div
            style={{
              position: 'relative',
              width: 'min(540px, 94vw)',
              borderRadius: '18px',
              padding: '14px',
              background:
                'linear-gradient(155deg, #3a4152 0%, #1d2230 28%, #10141e 65%, #2b3242 100%)',
              boxShadow:
                '0 28px 80px rgba(0, 0, 0, 0.85), inset 0 2px 1px rgba(255, 255, 255, 0.22), inset 0 -3px 8px rgba(0, 0, 0, 0.7)',
              border: '2px solid rgba(148, 163, 184, 0.35)',
            }}
          >
            {/* 四角金屬螺絲 */}
            {[
              { top: 10, left: 10 },
              { top: 10, right: 10 },
              { bottom: 10, left: 10 },
              { bottom: 10, right: 10 },
            ].map((pos, idx) => (
              <span
                key={idx}
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  ...pos,
                  width: '10px',
                  height: '10px',
                  borderRadius: '50%',
                  background:
                    'radial-gradient(circle at 35% 35%, #cbd5e1 0%, #475569 55%, #0f172a 100%)',
                  boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.45), 0 1px 2px rgba(0,0,0,0.8)',
                }}
              />
            ))}

            {/* 內嵌 CRT 玻璃螢幕凹槽 */}
            <div
              style={{
                position: 'relative',
                borderRadius: '12px',
                padding: '32px 24px 28px',
                overflow: 'hidden',
                background:
                  'radial-gradient(ellipse at 50% 45%, #0c1728 0%, #050912 68%, #020308 100%)',
                border: '3px solid #090c14',
                boxShadow:
                  'inset 0 0 42px rgba(0, 0, 0, 0.92), inset 0 0 18px rgba(34, 211, 238, 0.14)',
                textAlign: 'center',
              }}
            >
              {/* 待機 CRT 掃描線 */}
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  inset: 0,
                  pointerEvents: 'none',
                  backgroundImage:
                    'repeating-linear-gradient(0deg, rgba(0, 0, 0, 0.28) 0px, rgba(0, 0, 0, 0.28) 1px, transparent 1px, transparent 3px)',
                  opacity: 0.65,
                }}
              />

              <div
                style={{
                  position: 'relative',
                  zIndex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '16px',
                }}
              >
                <div
                  style={{
                    fontFamily: "var(--font-display, 'Orbitron', monospace)",
                    fontSize: '11px',
                    letterSpacing: '0.26em',
                    color: '#38bdf8',
                    textTransform: 'uppercase',
                    opacity: 0.88,
                  }}
                >
                  PULSE // 1998 CRT CABINET MODE
                </div>

                <div
                  style={{
                    fontFamily: "var(--font-display, 'Orbitron', monospace)",
                    fontSize: 'clamp(22px, 4.5vw, 30px)',
                    fontWeight: 800,
                    letterSpacing: '0.14em',
                    color: '#f8fafc',
                    textShadow:
                      '0 0 18px rgba(56, 189, 248, 0.65), 0 0 36px rgba(34, 211, 238, 0.28)',
                  }}
                >
                  BEATMANIA 98 TRIBUTE
                </div>

                {/* 復古投幣孔圖示 */}
                <div
                  aria-hidden="true"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '12px',
                    padding: '6px 14px',
                    borderRadius: '8px',
                    background: 'rgba(15, 23, 42, 0.88)',
                    border: '1px solid rgba(148, 163, 184, 0.28)',
                    fontFamily: "var(--font-display, 'Orbitron', monospace)",
                    fontSize: '11px',
                    letterSpacing: '0.16em',
                    color: '#94a3b8',
                  }}
                >
                  <span
                    style={{
                      display: 'inline-block',
                      width: '6px',
                      height: '20px',
                      borderRadius: '2px',
                      background: '#020617',
                      border: '1px solid rgba(250, 204, 21, 0.65)',
                      boxShadow: 'inset 0 0 6px rgba(250, 204, 21, 0.35)',
                    }}
                  />
                  <span>100 YEN // 1 PLAY</span>
                </div>

                {/* 閃爍 INSERT COIN [0/1] 按鈕 */}
                <button
                  type="button"
                  onClick={handleInsertCoinClick}
                  style={{
                    marginTop: '6px',
                    cursor: 'pointer',
                    padding: '14px 30px',
                    borderRadius: '10px',
                    border: '2px solid rgba(250, 204, 21, 0.82)',
                    background:
                      'linear-gradient(180deg, rgba(250, 204, 21, 0.22) 0%, rgba(234, 88, 12, 0.22) 100%)',
                    color: '#fef08a',
                    fontFamily: "var(--font-display, 'Orbitron', monospace)",
                    fontSize: 'clamp(15px, 3.2vw, 19px)',
                    fontWeight: 800,
                    letterSpacing: '0.18em',
                    boxShadow:
                      '0 0 24px rgba(250, 204, 21, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.3)',
                    animation: 'pulse-crt-blink 1.15s steps(2, end) infinite',
                  }}
                >
                  INSERT COIN [0/1]
                </button>

                <div
                  style={{
                    marginTop: '4px',
                    fontSize: '12px',
                    letterSpacing: '0.1em',
                    color: '#64748b',
                    fontFamily: "var(--font-ui, 'Rajdhani', sans-serif)",
                  }}
                >
                  CREDIT 00 — 點擊投幣啟動 1998 CRT 映像管
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 投幣後持續疊層：嚴格 pointerEvents: 'none'，絕不阻擋 YouTube 廣告略過與軌道觸控 */}
      {coinInserted && (
        <div
          aria-hidden="true"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 85,
            pointerEvents: 'none',
            overflow: 'hidden',
          }}
        >
          {/* 1. 精巧 CRT 掃描線層 */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              pointerEvents: 'none',
              backgroundImage:
                'repeating-linear-gradient(0deg, rgba(0, 0, 0, 0.22) 0px, rgba(0, 0, 0, 0.22) 1px, transparent 1px, transparent 3px)',
              opacity: 0.42,
            }}
          />

          {/* 2. CRT 弧面微暗角與低調金屬框內緣陰影 */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              pointerEvents: 'none',
              background:
                'radial-gradient(ellipse at 50% 50%, transparent 62%, rgba(2, 6, 18, 0.34) 88%, rgba(0, 0, 0, 0.62) 100%)',
              boxShadow:
                'inset 0 0 0 3px rgba(71, 85, 105, 0.32), inset 0 0 28px rgba(0, 0, 0, 0.55)',
            }}
          />

          {/* 3. 低干擾復古角標（僅純視覺裝飾） */}
          <div
            style={{
              position: 'absolute',
              bottom: '8px',
              right: '12px',
              pointerEvents: 'none',
              fontFamily: "var(--font-display, 'Orbitron', monospace)",
              fontSize: '10px',
              letterSpacing: '0.18em',
              color: 'rgba(148, 163, 184, 0.38)',
              textShadow: '0 0 6px rgba(34, 211, 238, 0.25)',
            }}
          >
            CRT-98 // CREDIT 01
          </div>

          {/* 4. 危險血量（isDanger）紅色脈衝暗角警示 */}
          {isDanger && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                pointerEvents: 'none',
                background:
                  'radial-gradient(ellipse at 50% 50%, transparent 52%, rgba(225, 29, 72, 0.26) 86%, rgba(190, 18, 60, 0.52) 100%)',
                animation: 'pulse-danger-vignette 0.85s ease-in-out infinite',
              }}
            />
          )}

          {/* 5. 140ms VHS 橫條雜訊與 RGB 色差閃動 */}
          {glitchActive && (
            <div
              key={glitchSeed}
              style={{
                position: 'absolute',
                inset: 0,
                pointerEvents: 'none',
                animation: `pulse-rgb-aberration ${VHS_GLITCH_DURATION_MS}ms linear forwards`,
              }}
            >
              {/* VHS 橫條雜訊帶 A */}
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  top: `${bandTopA}%`,
                  height: '14px',
                  pointerEvents: 'none',
                  background:
                    'linear-gradient(90deg, rgba(244, 63, 94, 0.42) 0%, rgba(248, 250, 252, 0.55) 35%, rgba(34, 211, 238, 0.46) 72%, rgba(244, 63, 94, 0.3) 100%)',
                  mixBlendMode: 'screen',
                  animation: `pulse-vhs-glitch-band ${VHS_GLITCH_DURATION_MS}ms steps(3, end) forwards`,
                }}
              />
              {/* VHS 橫條雜訊帶 B */}
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  top: `${bandTopB}%`,
                  height: '7px',
                  pointerEvents: 'none',
                  background:
                    'repeating-linear-gradient(90deg, rgba(34, 211, 238, 0.55) 0px, rgba(34, 211, 238, 0.55) 18px, rgba(255, 255, 255, 0.72) 18px, rgba(255, 255, 255, 0.72) 26px, rgba(244, 63, 94, 0.5) 26px, rgba(244, 63, 94, 0.5) 42px)',
                  mixBlendMode: 'screen',
                  animation: `pulse-vhs-glitch-band ${VHS_GLITCH_DURATION_MS}ms steps(4, end) forwards`,
                }}
              />
            </div>
          )}
        </div>
      )}

      {/* CRT 水平白線展開開機過場（固定 pointerEvents: 'none'，不阻礙操作） */}
      {powerOnAnimating && (
        <div
          aria-hidden="true"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 95,
            pointerEvents: 'none',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: '#02040a',
            animation: `pulse-crt-flash-bg ${CRT_POWER_ON_DURATION_MS}ms ease-out forwards`,
          }}
        >
          <div
            style={{
              width: '100%',
              height: '100%',
              pointerEvents: 'none',
              background:
                'radial-gradient(ellipse at 50% 50%, #ffffff 0%, #bae6fd 35%, rgba(56, 189, 248, 0.75) 75%, rgba(15, 23, 42, 0.2) 100%)',
              boxShadow: '0 0 42px rgba(224, 242, 254, 0.95)',
              transformOrigin: 'center center',
              animation: `pulse-crt-beam-open ${CRT_POWER_ON_DURATION_MS}ms cubic-bezier(0.16, 1, 0.3, 1) forwards`,
            }}
          />
        </div>
      )}
    </>
  );
};
