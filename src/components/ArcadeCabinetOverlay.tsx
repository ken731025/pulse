import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';

export interface ArcadeCabinetOverlayHandle {
  triggerGlitch: () => void;
}

export interface ArcadeCabinetOverlayProps {
  enabled: boolean;
  coinInserted: boolean;
  onInsertCoin: () => void;
  glitchTrigger?: number;
  isDanger: boolean;
}

const CRT_POWER_ON_DURATION_MS = 680;
const VHS_GLITCH_DURATION_MS = 140;
const VHS_GLITCH_COOLDOWN_MS = 260;

/**
 * 1998 街機 CRT 機台覆蓋層（極致效能版）：
 * - 所有 @keyframes 靜態常駐於 index.css，絕不每次 render 重插 <style>
 * - VHS Glitch 僅使用 GPU transform + opacity，徹底移除全螢幕 box-shadow 與 mix-blend-mode
 * - 支援命令式 ref.triggerGlitch()，彈錯時主遊戲畫面 0 次 React 重渲染，穩鎖 60~144 FPS
 */
export const ArcadeCabinetOverlay = memo(
  forwardRef<ArcadeCabinetOverlayHandle, ArcadeCabinetOverlayProps>(
    ({ enabled, coinInserted, onInsertCoin, glitchTrigger = 0, isDanger }, ref) => {
      const [powerOnAnimating, setPowerOnAnimating] = useState(false);
      const [glitchActive, setGlitchActive] = useState(false);
      const [glitchSeed, setGlitchSeed] = useState(0);

      const prevCoinRef = useRef(coinInserted);
      const prevGlitchTriggerRef = useRef(glitchTrigger);
      const prevDangerRef = useRef(isDanger);
      const lastGlitchMsRef = useRef(0);
      const powerOnTimerRef = useRef<number | null>(null);
      const glitchTimerRef = useRef<number | null>(null);

      const triggerPowerOnAnimation = useCallback(() => {
        if (powerOnTimerRef.current !== null) {
          window.clearTimeout(powerOnTimerRef.current);
        }
        setPowerOnAnimating(true);
        powerOnTimerRef.current = window.setTimeout(() => {
          setPowerOnAnimating(false);
          powerOnTimerRef.current = null;
        }, CRT_POWER_ON_DURATION_MS);
      }, []);

      const triggerGlitchBurst = useCallback(() => {
        if (!enabled || !coinInserted) return;
        const now = performance.now();
        // 260ms 節流，避免連續漏接時反覆重啟動畫消耗效能
        if (now - lastGlitchMsRef.current < VHS_GLITCH_COOLDOWN_MS) return;
        lastGlitchMsRef.current = now;

        if (glitchTimerRef.current !== null) {
          window.clearTimeout(glitchTimerRef.current);
        }
        setGlitchSeed((s) => s + 1);
        setGlitchActive(true);
        glitchTimerRef.current = window.setTimeout(() => {
          setGlitchActive(false);
          glitchTimerRef.current = null;
        }, VHS_GLITCH_DURATION_MS);
      }, [enabled, coinInserted]);

      useImperativeHandle(
        ref,
        () => ({
          triggerGlitch: triggerGlitchBurst,
        }),
        [triggerGlitchBurst]
      );

      // 監聽投幣狀態由 false -> true，自動播放 CRT 水平白線展開開機動畫
      useEffect(() => {
        if (enabled && !prevCoinRef.current && coinInserted) {
          triggerPowerOnAnimation();
        }
        prevCoinRef.current = coinInserted;
      }, [enabled, coinInserted, triggerPowerOnAnimation]);

      // 向後相容 prop 驅動（若未用 ref 觸發）
      useEffect(() => {
        if (!enabled) {
          prevGlitchTriggerRef.current = glitchTrigger;
          return;
        }
        if (glitchTrigger !== prevGlitchTriggerRef.current && glitchTrigger > 0) {
          triggerGlitchBurst();
        }
        prevGlitchTriggerRef.current = glitchTrigger;
      }, [enabled, glitchTrigger, triggerGlitchBurst]);

      // 監聽 isDanger 狀態：進入危險時閃動一次，危險期間低頻輕量提示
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
        }, 1600);

        return () => {
          window.clearInterval(intervalId);
        };
      }, [enabled, coinInserted, isDanger, triggerGlitchBurst]);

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

      const bandTopA = 14 + ((glitchSeed * 29) % 58);
      const bandTopB = 26 + ((glitchSeed * 43) % 60);

      return (
        <>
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
                  'radial-gradient(circle at 50% 42%, rgba(12, 18, 34, 0.92) 0%, rgba(3, 5, 11, 0.98) 76%)',
              }}
            >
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
                        }}
                      />
                      <span>100 YEN // 1 PLAY</span>
                    </div>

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

          {/* 投幣後持續疊層：單層 GPU 獨立合成，零 Overdraw 堆疊、嚴格 pointerEvents: 'none' */}
          {coinInserted && (
            <div
              aria-hidden="true"
              style={{
                position: 'fixed',
                inset: 0,
                zIndex: 85,
                pointerEvents: 'none',
                overflow: 'hidden',
                contain: 'strict',
                transform: 'translateZ(0)',
              }}
            >
              {/* 合併掃描線與四邊微暗角至單層靜態 GPU 紋理，Overdraw 直接減半 */}
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  pointerEvents: 'none',
                  backgroundImage:
                    'repeating-linear-gradient(0deg, rgba(0, 0, 0, 0.14) 0px, rgba(0, 0, 0, 0.14) 1px, transparent 1px, transparent 4px), radial-gradient(ellipse at 50% 50%, transparent 66%, rgba(2, 6, 18, 0.42) 100%)',
                  border: '2px solid rgba(71, 85, 105, 0.28)',
                }}
              />

              {/* 低干擾復古角標 */}
              <div
                style={{
                  position: 'absolute',
                  bottom: '8px',
                  right: '12px',
                  pointerEvents: 'none',
                  fontFamily: "var(--font-display, 'Orbitron', monospace)",
                  fontSize: '10px',
                  letterSpacing: '0.18em',
                  color: 'rgba(148, 163, 184, 0.36)',
                }}
              >
                CRT-98 // CREDIT 01
              </div>

              {/* 危險血量（isDanger）紅色脈衝暗角警示（純 opacity GPU 合成） */}
              {isDanger && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    pointerEvents: 'none',
                    background:
                      'radial-gradient(ellipse at 50% 50%, transparent 56%, rgba(225, 29, 72, 0.24) 86%, rgba(190, 18, 60, 0.48) 100%)',
                    willChange: 'opacity',
                    animation: 'pulse-danger-vignette 0.85s ease-in-out infinite',
                  }}
                />
              )}

              {/* 純 GPU transform + opacity VHS 雜訊閃動（徹底消除 box-shadow 與 mix-blend-mode 卡頓！） */}
              {glitchActive && (
                <div
                  key={glitchSeed}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    pointerEvents: 'none',
                    contain: 'strict',
                  }}
                >
                  {/* 左側紅邊色差細條 */}
                  <div
                    style={{
                      position: 'absolute',
                      top: 0,
                      bottom: 0,
                      left: 0,
                      width: '5px',
                      background: 'rgba(255, 45, 85, 0.62)',
                      willChange: 'opacity, transform',
                      animation: `pulse-rgb-edge-flash ${VHS_GLITCH_DURATION_MS}ms linear forwards`,
                    }}
                  />
                  {/* 右側青邊色差細條 */}
                  <div
                    style={{
                      position: 'absolute',
                      top: 0,
                      bottom: 0,
                      right: 0,
                      width: '5px',
                      background: 'rgba(34, 211, 238, 0.62)',
                      willChange: 'opacity, transform',
                      animation: `pulse-rgb-edge-flash ${VHS_GLITCH_DURATION_MS}ms linear forwards`,
                    }}
                  />
                  {/* VHS 橫條雜訊帶 A（無 mix-blend-mode，純 GPU 合成） */}
                  <div
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      top: `${bandTopA}%`,
                      height: '10px',
                      background:
                        'linear-gradient(90deg, rgba(244, 63, 94, 0.34) 0%, rgba(248, 250, 252, 0.42) 38%, rgba(34, 211, 238, 0.36) 74%, rgba(244, 63, 94, 0.24) 100%)',
                      willChange: 'opacity, transform',
                      animation: `pulse-vhs-glitch-band ${VHS_GLITCH_DURATION_MS}ms linear forwards`,
                    }}
                  />
                  {/* VHS 橫條雜訊帶 B */}
                  <div
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      top: `${bandTopB}%`,
                      height: '5px',
                      background:
                        'repeating-linear-gradient(90deg, rgba(34, 211, 238, 0.42) 0px, rgba(34, 211, 238, 0.42) 18px, rgba(255, 255, 255, 0.55) 18px, rgba(255, 255, 255, 0.55) 26px, rgba(244, 63, 94, 0.38) 26px, rgba(244, 63, 94, 0.38) 42px)',
                      willChange: 'opacity, transform',
                      animation: `pulse-vhs-glitch-band ${VHS_GLITCH_DURATION_MS}ms linear forwards`,
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {/* CRT 水平白線展開開機過場 */}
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
                willChange: 'opacity',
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
                  transformOrigin: 'center center',
                  willChange: 'transform, opacity',
                  animation: `pulse-crt-beam-open ${CRT_POWER_ON_DURATION_MS}ms cubic-bezier(0.16, 1, 0.3, 1) forwards`,
                }}
              />
            </div>
          )}
        </>
      );
    }
  )
);
