import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  Download,
  Ghost,
  Headphones,
  Home,
  Image as ImageIcon,
  Link2,
  Printer,
  RotateCcw,
  Share2,
  Trophy,
  Users,
} from 'lucide-react';
import { sharedAudioEngine } from '../audio/AudioEngine';
import { formatActiveModBadges } from '../engine/ChartModifiers';
import { analyzeTimingDeltas } from '../engine/OffsetDiagnostics';
import {
  copyReceiptToClipboard,
  generateReceiptDataUrl,
  getRoastTitle,
  shareOrDownloadReceipt,
  type ReceiptOptions,
} from '../social/ReceiptGenerator';
import { encodeGhostChallenge, type GhostChallengePayload } from '../social/ShareCodec';
import type { BestRecord, PlayResult } from '../types/game';

interface ResultScreenProps {
  result: PlayResult;
  bestRecord?: BestRecord | null;
  playerName?: string;
  currentOffsetMs?: number;
  onApplyOffsetMs?: (nextOffsetMs: number) => void;
  onOpenOffsetCalibrator?: () => void;
  onUpdatePlayerName?: (name: string) => void;
  activeGhost?: GhostChallengePayload | null;
  onOnlineRematch?: () => void;
  onRetry: () => void;
  onBackToSelect: () => void;
}

const RANK_STYLE: Record<string, { color: string; glow: string }> = {
  AAA: { color: '#fef08a', glow: 'rgba(250, 204, 21, 0.7)' },
  AA: { color: '#38bdf8', glow: 'rgba(56, 189, 248, 0.65)' },
  A: { color: '#34d399', glow: 'rgba(52, 211, 153, 0.6)' },
  B: { color: '#a78bfa', glow: 'rgba(167, 139, 250, 0.55)' },
  C: { color: '#fb923c', glow: 'rgba(251, 146, 60, 0.5)' },
  D: { color: '#f87171', glow: 'rgba(248, 113, 113, 0.45)' },
  F: { color: '#94a3b8', glow: 'rgba(148, 163, 184, 0.3)' },
};

const QUICK_TAUNTS = [
  '這譜面我單手都過，敢不敢來戰？',
  '這點手速就想贏我？回去再練十年！',
  '連我都打成這樣，換你上場試試看！',
  '1998 街機傳奇在此，不服來掃碼！',
];

export const ResultScreen: React.FC<ResultScreenProps> = ({
  result,
  bestRecord,
  playerName = 'PLAYER',
  currentOffsetMs = 0,
  onApplyOffsetMs,
  onOpenOffsetCalibrator,
  onUpdatePlayerName,
  activeGhost,
  onOnlineRematch,
  onRetry,
  onBackToSelect,
}) => {
  const rankMeta = RANK_STYLE[result.rank] ?? RANK_STYLE.F;
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  // 每次進入結算頁都從最頂端開始顯示分數與評級；並支援按 R 快速重開本曲
  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [result.playedAt, result.chartId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'KeyR' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      e.preventDefault();
      onRetry();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onRetry]);
  const roast = useMemo(() => getRoastTitle(result), [result]);
  // 鎖定進入結算時的原始 Offset，避免套用建議值後重複疊加計算
  const [playedOffsetMs] = useState<number>(currentOffsetMs);
  const [appliedOffsetMs, setAppliedOffsetMs] = useState<number | null>(null);

  const timingDiag = useMemo(
    () => analyzeTimingDeltas(result.hitDeltas ?? [], playedOffsetMs, 8),
    [result.hitDeltas, playedOffsetMs]
  );

  // 散佈尺取樣最多 220 個點，保持畫面俐落清晰
  const scatterDots = useMemo(() => {
    const raw = result.hitDeltas ?? [];
    if (raw.length <= 220) return raw;
    const step = raw.length / 220;
    const sampled: number[] = [];
    for (let i = 0; i < 220; i++) {
      sampled.push(raw[Math.floor(i * step)]);
    }
    return sampled;
  }, [result.hitDeltas]);

  const [receiptName, setReceiptName] = useState(playerName || 'PLAYER');
  const [tauntText, setTauntText] = useState(
    result.cleared
      ? '這譜面我單手都過，敢不敢來戰？'
      : '這首超毒！我倒在半路了，換你幫我報仇！'
  );
  const [receiptDataUrl, setReceiptDataUrl] = useState<string>('');
  const [challengeUrl, setChallengeUrl] = useState<string>('');
  const [receiptBusy, setReceiptBusy] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string>('');

  const showFeedback = (msg: string) => {
    setShareFeedback(msg);
    window.setTimeout(() => setShareFeedback(''), 3200);
  };

  const buildGhostChallengeUrl = async (name: string, taunt: string): Promise<string> => {
    const hash = await encodeGhostChallenge({
      chartId: result.chartId,
      playerName: name.trim() || 'PLAYER',
      score: result.score,
      accuracy: result.accuracy,
      rank: result.rank,
      gaugeMode: result.gaugeMode,
      cleared: result.cleared,
      failProgress: result.failedOut ? result.failProgress : undefined,
      taunt: taunt.trim() || '敢不敢來挑戰我的紀錄？',
      scoreBuckets:
        result.scoreBuckets && result.scoreBuckets.length > 0
          ? result.scoreBuckets
          : [Math.min(100, Math.round((result.score / 1_000_000) * 100))],
    });
    return `${window.location.origin}${window.location.pathname}${hash}`;
  };

  const buildReceiptOptions = (url: string): ReceiptOptions => ({
    playerName: receiptName.trim() || 'PLAYER',
    taunt: tauntText.trim() || undefined,
    challengeUrl: url,
    coopBlameText: result.coopReport?.headline,
  });

  const handlePrintReceipt = async () => {
    setReceiptBusy(true);
    try {
      sharedAudioEngine.ensureContext();
      sharedAudioEngine.playReceiptPrint();
      const trimmedName = receiptName.trim() || 'PLAYER';
      if (trimmedName !== playerName) {
        onUpdatePlayerName?.(trimmedName);
      }
      const url = await buildGhostChallengeUrl(trimmedName, tauntText);
      setChallengeUrl(url);
      const dataUrl = generateReceiptDataUrl(result, buildReceiptOptions(url));
      setReceiptDataUrl(dataUrl);
      showFeedback('1998 毒舌街機收據列印完成！');
    } catch (err) {
      console.error(err);
      showFeedback('收據產生失敗，請稍後再試');
    } finally {
      setReceiptBusy(false);
    }
  };

  const handleShareOrDownload = async () => {
    try {
      const url = await buildGhostChallengeUrl(receiptName, tauntText);
      setChallengeUrl(url);
      const action = await shareOrDownloadReceipt(result, {
        ...buildReceiptOptions(url),
        preferredAction: 'auto',
      });
      if (action === 'shared') showFeedback('已開啟系統分享選單！');
      else if (action === 'downloaded') showFeedback('已下載 9:16 毒舌收據 PNG！');
      else if (action === 'copied') showFeedback('已複製收據圖片至剪貼簿！');
    } catch {
      showFeedback('分享或下載失敗，請嘗試長按圖片儲存');
    }
  };

  const handleCopyImage = async () => {
    const url = await buildGhostChallengeUrl(receiptName, tauntText);
    setChallengeUrl(url);
    const ok = await copyReceiptToClipboard(result, buildReceiptOptions(url));
    showFeedback(ok ? '已複製收據 PNG 至剪貼簿，可直接貼上給朋友！' : '此瀏覽器不支援直接複製圖片，請改用下載 PNG');
  };

  const handleCopyChallengeLink = async () => {
    try {
      const url = await buildGhostChallengeUrl(receiptName, tauntText);
      setChallengeUrl(url);
      await navigator.clipboard.writeText(url);
      showFeedback('已複製幽靈戰書連結 (#vs=...)，快傳給朋友下戰帖！');
    } catch {
      showFeedback('剪貼簿複製失敗，請手動複製下方戰書網址');
    }
  };

  const ghostMatchesThisChart = Boolean(activeGhost && activeGhost.chartId === result.chartId);
  const ghostDiffFinal = activeGhost ? result.score - activeGhost.score : 0;

  // 建立 Groove Graph 折線路徑
  const graphW = 460;
  const graphH = 120;
  const pts =
    result.gaugeHistory.length > 1
      ? result.gaugeHistory
          .map((p) => {
            const x = p.progress * graphW;
            const y = graphH - (p.value / 100) * graphH;
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(' ')
      : `0,${graphH - (result.finalGauge / 100) * graphH} ${graphW},${graphH - (result.finalGauge / 100) * graphH}`;

  const judgeRows = [
    { label: 'PERFECT', value: result.counts['P-GREAT'], color: '#fef08a' },
    { label: 'GREAT', value: result.counts.GREAT, color: '#facc15' },
    { label: 'GOOD', value: result.counts.GOOD, color: '#38bdf8' },
    { label: 'BAD', value: result.counts.BAD, color: '#e879f9' },
    { label: 'POOR', value: result.counts.POOR, color: '#fb7185' },
  ];

  return (
    <div
      ref={scrollContainerRef}
      className="arcade-bg"
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'flex-start',
        paddingTop: 'max(18px, calc(env(safe-area-inset-top, 0px) + 12px))',
        paddingBottom: 'max(24px, calc(env(safe-area-inset-bottom, 0px) + 16px))',
        paddingLeft: 'max(14px, env(safe-area-inset-left, 0px))',
        paddingRight: 'max(14px, env(safe-area-inset-right, 0px))',
        overflowY: 'auto',
        overflowX: 'hidden',
        overscrollBehaviorY: 'contain',
        WebkitOverflowScrolling: 'touch',
      }}
    >
      <div
        className="glass-panel"
        style={{
          width: 'min(980px, 100%)',
          margin: 'auto 0',
          flexShrink: 0,
          borderRadius: 20,
          padding: 'clamp(16px, 4vw, 28px)',
          position: 'relative',
          zIndex: 1,
        }}
      >
        {/* 頂部結果橫幅 */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            borderBottom: '1px solid rgba(148,163,184,0.18)',
            paddingBottom: 18,
            marginBottom: 22,
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
              <span
                className="font-display"
                style={{
                  fontSize: 13,
                  padding: '3px 10px',
                  borderRadius: 99,
                  background: result.cleared
                    ? 'rgba(52, 211, 153, 0.2)'
                    : 'rgba(244, 63, 94, 0.2)',
                  color: result.cleared ? '#34d399' : '#fb7185',
                  border: `1px solid ${result.cleared ? '#34d399' : '#fb7185'}`,
                }}
              >
                {result.failedOut
                  ? `TRACK CLOSED AT ${Math.round(result.failProgress ?? 0)}%`
                  : result.activeMods?.autoScratch && result.cleared
                  ? 'ASSIST CLEAR (AUTO-S)'
                  : result.fullCombo
                  ? 'FULL COMBO !!'
                  : result.cleared
                  ? result.gaugeMode === 'ex-hard'
                    ? 'EX-HARD CLEAR !!'
                    : result.gaugeMode === 'survival'
                    ? 'SURVIVAL CLEAR !'
                    : 'STAGE CLEAR'
                  : 'STAGE FAILED'}
              </span>
              <span className="badge" style={{ background: 'rgba(56,189,248,0.16)', color: '#7dd3fc' }}>
                {result.keyMode.toUpperCase()} / {result.difficulty} Lv.{result.level}
              </span>
              <span
                className="badge"
                style={{
                  background:
                    result.gaugeMode === 'ex-hard' || result.gaugeMode === 'survival'
                      ? 'rgba(244,63,94,0.22)'
                      : 'rgba(148,163,184,0.18)',
                  color:
                    result.gaugeMode === 'ex-hard' || result.gaugeMode === 'survival'
                      ? '#fda4af'
                      : '#cbd5e1',
                }}
              >
                {result.gaugeMode === 'survival'
                  ? `SURVIVAL (${result.missLimit ?? 15} MISS)`
                  : result.gaugeMode === 'ex-hard'
                  ? 'EX-HARD'
                  : result.gaugeMode === 'practice-nofail'
                  ? 'PRACTICE'
                  : 'BM98 NORMAL'}
              </span>
              {formatActiveModBadges(result.activeMods).map((tag) => (
                <span
                  key={tag}
                  className="badge font-display"
                  style={{
                    background: tag.startsWith('SUD+')
                      ? 'rgba(74, 222, 128, 0.2)'
                      : tag === 'AUTO-S'
                      ? 'rgba(250, 204, 21, 0.24)'
                      : 'rgba(168, 85, 247, 0.26)',
                    color: tag.startsWith('SUD+')
                      ? '#4ade80'
                      : tag === 'AUTO-S'
                      ? '#fde047'
                      : '#e9d5ff',
                  }}
                >
                  {tag}
                </span>
              ))}
            </div>
            <h1 className="font-display" style={{ margin: 0, fontSize: 28 }}>
              {result.title}
            </h1>
            <div style={{ color: '#94a3b8', fontSize: 14, marginTop: 2 }}>{result.artist}</div>
            {(result.activeMods?.lanePermutation ||
              result.activeMods?.autoScratch ||
              result.bossName ||
              typeof result.danCourseCleared === 'boolean' ||
              (result.burstCount ?? 0) > 0 ||
              (result.seasonXpGained ?? 0) > 0 ||
              (result.dropHitSummary && result.dropHitSummary.totalDrops > 0)) && (
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 6, fontSize: 12, alignItems: 'center' }}>
                {result.bossName && (
                  <span
                    className="badge font-display"
                    style={{
                      background: result.bossDefeated ? 'rgba(52, 211, 153, 0.22)' : 'rgba(244, 63, 94, 0.22)',
                      color: result.bossDefeated ? '#6ee7b7' : '#fda4af',
                      border: `1px solid ${result.bossDefeated ? 'rgba(52,211,153,0.6)' : 'rgba(244,63,94,0.5)'}`,
                    }}
                  >
                    ⚔ {result.bossDefeated ? `${result.bossName} 討伐成功` : `${result.bossName} 殘血 ${Math.ceil((result.bossHpRemainingRatio ?? 0) * 100)}%`}
                  </span>
                )}
                {typeof result.danCourseCleared === 'boolean' && (
                  <span
                    className="badge font-display"
                    style={{
                      background: result.danCourseCleared ? 'rgba(250, 204, 21, 0.25)' : 'rgba(244, 63, 94, 0.22)',
                      color: result.danCourseCleared ? '#fef08a' : '#fda4af',
                      border: `1px solid ${result.danCourseCleared ? '#facc15' : '#f43f5e'}`,
                    }}
                  >
                    {result.danCourseCleared ? '🏆 段位認定合格！' : '段位挑戰未過'}
                  </span>
                )}
                {(result.burstCount ?? 0) > 0 && (
                  <span
                    className="badge font-display"
                    style={{
                      background: 'rgba(232, 121, 249, 0.2)',
                      color: '#f5d0fe',
                      border: '1px solid rgba(232, 121, 249, 0.5)',
                    }}
                  >
                    ✨ MV 覺醒 ×{result.burstCount}
                  </span>
                )}
                {(result.seasonXpGained ?? 0) > 0 && (
                  <span
                    className="badge font-display"
                    style={{
                      background: 'rgba(56, 189, 248, 0.2)',
                      color: '#7dd3fc',
                      border: '1px solid rgba(56, 189, 248, 0.5)',
                    }}
                  >
                    +{result.seasonXpGained} XP
                  </span>
                )}
                {result.dropHitSummary && result.dropHitSummary.totalDrops > 0 && (
                  <span
                    className="badge font-display"
                    style={{
                      background: 'rgba(250, 204, 21, 0.2)',
                      color: '#fef08a',
                      border: '1px solid rgba(250, 204, 21, 0.5)',
                    }}
                  >
                    ⚡ 完美引爆 {result.dropHitSummary.perfectDrops}/{result.dropHitSummary.totalDrops}
                    {result.dropHitSummary.maxPerfectDrops > 0
                      ? ` (MAX ×${result.dropHitSummary.maxPerfectDrops})`
                      : ''}
                    {result.dropHitSummary.autoDrops > 0
                      ? ` • AUTO ×${result.dropHitSummary.autoDrops}`
                      : ''}
                  </span>
                )}
                {result.activeMods?.lanePermutation && (
                  <span style={{ color: '#d8b4fe' }}>
                    RANDOM 軌道排列：{result.activeMods.lanePermutation.join('-')}
                  </span>
                )}
                {result.activeMods?.autoScratch && (
                  <span style={{ color: '#fde047' }}>
                    AUTO-SCRATCH 輔助模式：本次成績未覆寫正式最佳紀錄
                  </span>
                )}
              </div>
            )}
          </div>

          {/* 巨大評級字母 */}
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 11, color: '#94a3b8', letterSpacing: '0.12em' }}>CLEAR RANK</div>
            <div
              className="font-display"
              style={{
                fontSize: 72,
                lineHeight: 0.95,
                fontWeight: 900,
                color: rankMeta.color,
                textShadow: `0 0 28px ${rankMeta.glow}`,
              }}
            >
              {result.rank}
            </div>
          </div>
        </div>

        {/* #3 幽靈戰書對戰結果橫幅 */}
        {ghostMatchesThisChart && activeGhost && (
          <div
            style={{
              marginBottom: 16,
              padding: '12px 16px',
              borderRadius: 14,
              background:
                ghostDiffFinal >= 0
                  ? 'linear-gradient(135deg, rgba(16,185,129,0.22), rgba(15,23,42,0.88))'
                  : 'linear-gradient(135deg, rgba(244,63,94,0.22), rgba(15,23,42,0.88))',
              border: `1.5px solid ${ghostDiffFinal >= 0 ? 'rgba(52,211,153,0.6)' : 'rgba(244,63,94,0.6)'}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Ghost size={22} color={ghostDiffFinal >= 0 ? '#34d399' : '#fb7185'} />
              <div>
                <div className="font-display" style={{ fontSize: 15, fontWeight: 800, color: ghostDiffFinal >= 0 ? '#6ee7b7' : '#fda4af' }}>
                  {ghostDiffFinal >= 0
                    ? `幽靈討伐成功！你擊敗了 ${activeGhost.playerName} (+${ghostDiffFinal.toLocaleString()} 分)`
                    : `惜敗給 ${activeGhost.playerName} 的幽靈（落後 ${Math.abs(ghostDiffFinal).toLocaleString()} 分）`}
                </div>
                <div style={{ fontSize: 12, color: '#cbd5e1', marginTop: 2 }}>
                  對手紀錄：{activeGhost.rank} • {activeGhost.score.toLocaleString()}（{activeGhost.accuracy.toFixed(1)}%）—「{activeGhost.taunt}」
                </div>
              </div>
            </div>
          </div>
        )}

        {/* #5 2P 協力戰犯報告橫幅 */}
        {result.coopReport && (
          <div
            style={{
              marginBottom: 18,
              padding: '16px 18px',
              borderRadius: 14,
              background: 'linear-gradient(135deg, rgba(244,63,94,0.2), rgba(56,189,248,0.14))',
              border: '1.5px solid rgba(251, 113, 133, 0.58)',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Users size={20} color="#fb7185" />
                <span className="font-display" style={{ fontSize: 14, fontWeight: 800, color: '#fda4af' }}>
                  2P CO-OP BLAME REPORT // 雙人協力戰犯鑑定
                </span>
              </div>
              <span
                className="badge"
                style={{
                  background:
                    result.coopReport.culprit === 'TIE'
                      ? 'rgba(56,189,248,0.24)'
                      : 'rgba(244,63,94,0.28)',
                  color: result.coopReport.culprit === 'TIE' ? '#7dd3fc' : '#fecdd3',
                }}
              >
                {result.coopReport.culprit === 'TIE'
                  ? '平手無戰犯'
                  : `頭號戰犯：${result.coopReport.culprit}`}
              </span>
            </div>

            <div style={{ fontSize: 18, fontWeight: 800, color: '#fff' }}>
              {result.coopReport.headline}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: 'rgba(15,23,42,0.78)',
                  border: `1px solid ${
                    result.coopReport.culprit === 'P1' ? 'rgba(244,63,94,0.7)' : 'rgba(56,189,248,0.35)'
                  }`,
                }}
              >
                <div className="font-display" style={{ fontSize: 12, color: '#38bdf8', fontWeight: 800 }}>
                  P1（左半邊）{result.coopReport.culprit === 'P1' ? '🔥 頭號戰犯' : ''}
                </div>
                <div style={{ fontSize: 13, color: '#e2e8f0', marginTop: 4 }}>
                  PERFECT <strong>{result.coopReport.p1Perfects}</strong> • 命中 <strong>{result.coopReport.p1Hits}</strong> • 失誤 <strong style={{ color: '#fb7185' }}>{result.coopReport.p1Misses}</strong>
                </div>
              </div>
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: 'rgba(15,23,42,0.78)',
                  border: `1px solid ${
                    result.coopReport.culprit === 'P2' ? 'rgba(244,63,94,0.7)' : 'rgba(244,114,182,0.35)'
                  }`,
                }}
              >
                <div className="font-display" style={{ fontSize: 12, color: '#f472b6', fontWeight: 800 }}>
                  P2（右半邊）{result.coopReport.culprit === 'P2' ? '🔥 頭號戰犯' : ''}
                </div>
                <div style={{ fontSize: 13, color: '#e2e8f0', marginTop: 4 }}>
                  PERFECT <strong>{result.coopReport.p2Perfects}</strong> • 命中 <strong>{result.coopReport.p2Hits}</strong> • 失誤 <strong style={{ color: '#fb7185' }}>{result.coopReport.p2Misses}</strong>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 2–8 人即時連線對戰排行榜 */}
        {result.onlineStandings && result.onlineStandings.length > 0 && (
          <div
            style={{
              marginBottom: 18,
              padding: '16px 18px',
              borderRadius: 14,
              background: 'linear-gradient(135deg, rgba(6,78,59,0.28), rgba(14,116,144,0.22), rgba(15,23,42,0.9))',
              border: '1.5px solid rgba(52, 211, 153, 0.65)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Users size={24} color="#34d399" />
              <div>
                <div className="font-display" style={{ fontSize: 11.5, color: '#6ee7b7', letterSpacing: '0.12em' }}>
                  ONLINE MULTIPLAYER STANDINGS // {result.onlineStandings.length} PLAYERS
                </div>
                <div className="font-display" style={{ fontSize: 20, fontWeight: 900, color: '#fff' }}>
                  {result.onlineStandings[0].name} 奪得冠軍！
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {result.onlineStandings.map((s) => (
                <div
                  key={s.playerId}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '38px 14px minmax(0, 1fr) 92px 68px 58px',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 12px',
                    borderRadius: 10,
                    background: s.isSelf ? 'rgba(34,211,238,0.16)' : 'rgba(15,23,42,0.78)',
                    border: `1px solid ${s.placement === 1 ? '#facc15' : s.isSelf ? '#22d3ee' : 'rgba(148,163,184,0.22)'}`,
                    fontSize: 13,
                  }}
                >
                  <strong className="font-display" style={{ color: s.placement === 1 ? '#facc15' : '#94a3b8' }}>
                    #{s.placement}
                  </strong>
                  <span style={{ width: 10, height: 10, borderRadius: '50%', background: s.color }} />
                  <span style={{ fontWeight: 700, color: '#f8fafc', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {s.name}
                    {s.isSelf ? '（你）' : ''}
                    {s.isDisconnected ? ' · 離線' : s.failedOut ? ' · K.O.' : ''}
                  </span>
                  <span className="font-display" style={{ textAlign: 'right', color: '#f8fafc' }}>
                    {s.score.toLocaleString()}
                  </span>
                  <span style={{ textAlign: 'right', color: '#cbd5e1', fontSize: 12 }}>
                    {s.accuracy.toFixed(1)}%
                  </span>
                  <span className="font-display" style={{ textAlign: 'right', color: s.placement === 1 ? '#facc15' : '#67e8f9', fontSize: 12 }}>
                    {s.rank}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* #5 2P PK 勝負獎盃橫幅 */}
        {result.versusResult && !result.onlineStandings && (
          <div
            style={{
              marginBottom: 18,
              padding: '16px 18px',
              borderRadius: 14,
              background: 'linear-gradient(135deg, rgba(250,204,21,0.22), rgba(56,189,248,0.16), rgba(244,63,94,0.18))',
              border: '1.5px solid rgba(250, 204, 21, 0.65)',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Trophy size={26} color="#facc15" />
                <div>
                  <div className="font-display" style={{ fontSize: 12, color: '#fde047', letterSpacing: '0.12em' }}>
                    2P VERSUS DUEL RESULT
                  </div>
                  <div className="font-display" style={{ fontSize: 22, fontWeight: 900, color: '#fff' }}>
                    {result.versusResult.winner === 'TIE'
                      ? '平手對決 // DRAW!'
                      : `${result.versusResult.winner} 獲得勝利 // WINNER!`}
                  </div>
                </div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 12,
                  background: 'rgba(15,23,42,0.82)',
                  border: `1.5px solid ${
                    result.versusResult.winner === 'P1' ? '#facc15' : 'rgba(56,189,248,0.35)'
                  }`,
                }}
              >
                <div className="font-display" style={{ fontSize: 12, color: '#38bdf8', fontWeight: 800 }}>
                  PLAYER 1 {result.versusResult.winner === 'P1' ? '👑 CHAMPION' : ''}
                </div>
                <div className="font-display" style={{ fontSize: 24, color: '#f8fafc', marginTop: 4 }}>
                  {result.versusResult.p1Score.toLocaleString()}
                </div>
                <div style={{ fontSize: 12, color: '#94a3b8' }}>
                  準確率：{result.versusResult.p1Accuracy.toFixed(2)}%
                </div>
              </div>

              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 12,
                  background: 'rgba(15,23,42,0.82)',
                  border: `1.5px solid ${
                    result.versusResult.winner === 'P2' ? '#facc15' : 'rgba(244,63,94,0.35)'
                  }`,
                }}
              >
                <div className="font-display" style={{ fontSize: 12, color: '#fb7185', fontWeight: 800 }}>
                  PLAYER 2 {result.versusResult.winner === 'P2' ? '👑 CHAMPION' : ''}
                </div>
                <div className="font-display" style={{ fontSize: 24, color: '#f8fafc', marginTop: 4 }}>
                  {result.versusResult.p2Score.toLocaleString()}
                </div>
                <div style={{ fontSize: 12, color: '#94a3b8' }}>
                  準確率：{result.versusResult.p2Accuracy.toFixed(2)}%
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 主統計區域 */}
        <div className="result-grid">
          {/* 左：分數與判定明細 */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 12,
              }}
            >
              <div
                style={{
                  padding: 14,
                  borderRadius: 12,
                  background: 'rgba(15,23,42,0.75)',
                  border: '1px solid rgba(56,189,248,0.2)',
                }}
              >
                <div style={{ fontSize: 11, color: '#94a3b8' }}>TOTAL SCORE</div>
                <div className="font-display" style={{ fontSize: 26, color: '#f8fafc', marginTop: 4 }}>
                  {result.score.toLocaleString()}
                </div>
                {bestRecord && (
                  <div style={{ fontSize: 11, color: '#38bdf8', marginTop: 2 }}>
                    BEST: {bestRecord.bestScore.toLocaleString()}
                  </div>
                )}
              </div>

              <div
                style={{
                  padding: 14,
                  borderRadius: 12,
                  background: 'rgba(15,23,42,0.75)',
                  border: '1px solid rgba(250,204,21,0.2)',
                }}
              >
                <div style={{ fontSize: 11, color: '#94a3b8' }}>ACCURACY / MAX COMBO</div>
                <div className="font-display" style={{ fontSize: 24, color: '#facc15', marginTop: 4 }}>
                  {result.accuracy.toFixed(2)}%
                </div>
                <div style={{ fontSize: 12, color: '#cbd5e1', marginTop: 2 }}>
                  MAX COMBO: <strong>{result.maxCombo}</strong> / {result.totalNotes}
                </div>
                {result.feverEnabled && (result.maxFeverLevel ?? 1) >= 2 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                    <span
                      className="badge font-display"
                      style={{
                        background: (result.maxFeverLevel ?? 1) >= 5 ? 'rgba(250,204,21,0.22)' : 'rgba(34,211,238,0.2)',
                        color: (result.maxFeverLevel ?? 1) >= 5 ? '#fef08a' : '#67e8f9',
                        border: `1px solid ${(result.maxFeverLevel ?? 1) >= 5 ? 'rgba(250,204,21,0.6)' : 'rgba(34,211,238,0.5)'}`,
                      }}
                    >
                      FEVER x{result.maxFeverLevel} MAX
                    </span>
                    <span style={{ fontSize: 10.5, color: '#94a3b8' }}>
                      BASE STREAK: {result.maxBaseCombo ?? 0} / {result.totalNotes}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* 判定分佈條 */}
            <div
              style={{
                padding: 16,
                borderRadius: 12,
                background: 'rgba(15,23,42,0.75)',
                border: '1px solid rgba(148,163,184,0.16)',
                display: 'flex',
                flexDirection: 'column',
                gap: 9,
              }}
            >
              {judgeRows.map((row) => {
                const ratio = result.totalNotes > 0 ? (row.value / result.totalNotes) * 100 : 0;
                return (
                  <div key={row.label} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span
                      className="font-display"
                      style={{ width: 82, fontSize: 12, color: row.color, fontWeight: 700 }}
                    >
                      {row.label}
                    </span>
                    <div
                      style={{
                        flex: 1,
                        height: 8,
                        borderRadius: 99,
                        background: 'rgba(30,41,59,0.9)',
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          width: `${Math.min(100, ratio)}%`,
                          height: '100%',
                          background: row.color,
                          boxShadow: `0 0 10px ${row.color}`,
                        }}
                      />
                    </div>
                    <span className="font-display" style={{ width: 46, textAlign: 'right', fontSize: 13 }}>
                      {row.value}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 右：Groove Gauge 血條走勢圖 & 時序分析 */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div
              style={{
                padding: 16,
                borderRadius: 12,
                background: 'rgba(15,23,42,0.75)',
                border: '1px solid rgba(148,163,184,0.16)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
                <span className="font-display" style={{ fontSize: 12, color: '#94a3b8' }}>
                  GROOVE GAUGE TRANSITION
                </span>
                <span
                  className="font-display"
                  style={{
                    fontSize: 13,
                    color: result.finalGauge >= 80 ? '#34d399' : '#fb7185',
                  }}
                >
                  FINAL {result.finalGauge}%
                </span>
              </div>

              <svg
                viewBox={`0 0 ${graphW} ${graphH}`}
                style={{ width: '100%', height: 135, display: 'block', overflow: 'visible' }}
              >
                {/* 80% 過關基準紅線 */}
                <line
                  x1={0}
                  y1={graphH * 0.2}
                  x2={graphW}
                  y2={graphH * 0.2}
                  stroke="#f43f5e"
                  strokeDasharray="5 4"
                  strokeWidth={1.5}
                />
                <text x={graphW - 62} y={graphH * 0.2 - 4} fill="#fda4af" fontSize={10}>
                  CLEAR 80%
                </text>

                {/* 50% 中線 */}
                <line
                  x1={0}
                  y1={graphH * 0.5}
                  x2={graphW}
                  y2={graphH * 0.5}
                  stroke="rgba(148,163,184,0.2)"
                  strokeWidth={1}
                />

                <polyline
                  fill="none"
                  stroke={result.cleared ? '#22d3ee' : '#fb7185'}
                  strokeWidth={2.8}
                  points={pts}
                  style={{ filter: 'drop-shadow(0 0 6px rgba(34,211,238,0.6))' }}
                />
              </svg>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: 10,
              }}
            >
              <div
                style={{
                  padding: 12,
                  borderRadius: 12,
                  background: 'rgba(15,23,42,0.75)',
                  border: '1px solid rgba(56,189,248,0.2)',
                  textAlign: 'center',
                }}
              >
                <div style={{ fontSize: 11, color: '#38bdf8' }}>FAST (太早)</div>
                <div className="font-display" style={{ fontSize: 20, marginTop: 4 }}>
                  {result.fastCount}
                </div>
              </div>
              <div
                style={{
                  padding: 12,
                  borderRadius: 12,
                  background: 'rgba(15,23,42,0.75)',
                  border: '1px solid rgba(244,63,94,0.2)',
                  textAlign: 'center',
                }}
              >
                <div style={{ fontSize: 11, color: '#fb7185' }}>SLOW (太晚)</div>
                <div className="font-display" style={{ fontSize: 20, marginTop: 4 }}>
                  {result.slowCount}
                </div>
              </div>
              <div
                style={{
                  padding: 12,
                  borderRadius: 12,
                  background: 'rgba(15,23,42,0.75)',
                  border: '1px solid rgba(148,163,184,0.2)',
                  textAlign: 'center',
                }}
              >
                <div style={{ fontSize: 11, color: '#94a3b8' }}>EX SCORE</div>
                <div className="font-display" style={{ fontSize: 18, marginTop: 4, color: '#fde047' }}>
                  {result.exScore} / {result.maxExScore}
                </div>
              </div>
            </div>

            {/* 🎧 節奏體檢：耳機慢半拍 vs 自己甩 Beat 診斷卡片 */}
            <div
              style={{
                padding: 14,
                borderRadius: 14,
                background: 'rgba(15, 23, 42, 0.86)',
                border: `1.5px solid ${timingDiag.accentColor}55`,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                <span
                  className="badge"
                  style={{
                    background: `${timingDiag.accentColor}24`,
                    color: timingDiag.accentColor,
                    fontSize: 11,
                  }}
                >
                  <Activity size={12} /> {timingDiag.badgeText}
                </span>
                <span style={{ fontSize: 11.5, color: '#cbd5e1' }}>
                  平均 <strong style={{ color: '#facc15' }}>{result.avgDeltaMs >= 0 ? `+${result.avgDeltaMs}` : result.avgDeltaMs}ms</strong>
                  {typeof result.deltaStdDevMs === 'number' && (result.hitDeltas?.length ?? 0) > 0 && (
                    <>
                      {' '}• 穩定度 <strong style={{ color: result.deltaStdDevMs <= 38 ? '#34d399' : '#fb7185' }}>±{result.deltaStdDevMs}ms</strong>
                    </>
                  )}
                </span>
              </div>

              <div style={{ fontSize: 13.5, fontWeight: 800, color: '#f8fafc', lineHeight: 1.4 }}>
                {timingDiag.headline}
              </div>

              {/* SVG 命中偏移散佈尺 (-165ms FAST ← 0 → +165ms SLOW) */}
              {scatterDots.length > 0 && (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: '#94a3b8', marginBottom: 3 }}>
                    <span>FAST -165ms</span>
                    <span style={{ color: '#34d399' }}>PERFECT ±35ms</span>
                    <span>SLOW +165ms</span>
                  </div>
                  <svg
                    viewBox="0 0 330 28"
                    style={{
                      width: '100%',
                      height: 28,
                      display: 'block',
                      borderRadius: 8,
                      background: 'rgba(2, 6, 23, 0.92)',
                      border: '1px solid rgba(148,163,184,0.2)',
                    }}
                  >
                    {/* ±35ms PERFECT 綠色區域 */}
                    <rect x={130} y={0} width={70} height={28} fill="rgba(52, 211, 153, 0.16)" />
                    {/* 0ms 中線 */}
                    <line x1={165} y1={0} x2={165} y2={28} stroke="#34d399" strokeWidth={1.5} />
                    {/* 所有命中散佈點 */}
                    {scatterDots.map((d, idx) => {
                      const cx = Math.max(4, Math.min(326, 165 + d));
                      const cy = 6 + (idx % 5) * 4;
                      const fill =
                        Math.abs(d) <= 35 ? '#34d399' : d > 0 ? '#fb7185' : '#38bdf8';
                      return <circle key={idx} cx={cx} cy={cy} r={2.2} fill={fill} opacity={0.78} />;
                    })}
                    {/* 平均偏移黃色指針 */}
                    {timingDiag.verdict !== 'insufficient' && (
                      <line
                        x1={Math.max(4, Math.min(326, 165 + timingDiag.meanMs))}
                        y1={1}
                        x2={Math.max(4, Math.min(326, 165 + timingDiag.meanMs))}
                        y2={27}
                        stroke="#facc15"
                        strokeWidth={2.5}
                      />
                    )}
                  </svg>
                </div>
              )}

              <div style={{ fontSize: 11.5, color: '#94a3b8', lineHeight: 1.45 }}>
                {timingDiag.detail}
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                {timingDiag.canAutoApply && onApplyOffsetMs && (
                  <button
                    className={`neon-btn ${appliedOffsetMs !== null ? '' : 'neon-btn-primary'}`}
                    style={{ padding: '6px 12px', fontSize: 12 }}
                    disabled={appliedOffsetMs === timingDiag.suggestedOffsetMs}
                    onClick={() => {
                      onApplyOffsetMs(timingDiag.suggestedOffsetMs);
                      setAppliedOffsetMs(timingDiag.suggestedOffsetMs);
                    }}
                  >
                    <Check size={14} />
                    {appliedOffsetMs === timingDiag.suggestedOffsetMs
                      ? `已套用 ${timingDiag.suggestedOffsetMs >= 0 ? `+${timingDiag.suggestedOffsetMs}` : timingDiag.suggestedOffsetMs}ms（重玩即生效）`
                      : `一鍵補償 Offset（${playedOffsetMs >= 0 ? `+${playedOffsetMs}` : playedOffsetMs} → ${timingDiag.suggestedOffsetMs >= 0 ? `+${timingDiag.suggestedOffsetMs}` : timingDiag.suggestedOffsetMs}ms）`}
                  </button>
                )}
                {onOpenOffsetCalibrator && (
                  <button
                    className="neon-btn neon-btn-ghost"
                    style={{ padding: '6px 11px', fontSize: 12 }}
                    onClick={onOpenOffsetCalibrator}
                  >
                    <Headphones size={13} /> 藍牙校正實驗室
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* #3 列印 1998 毒舌街機收據 & 幽靈戰書專區 */}
        <div
          style={{
            marginTop: 22,
            padding: 18,
            borderRadius: 16,
            background: 'linear-gradient(135deg, rgba(15,23,42,0.86), rgba(30,27,75,0.68))',
            border: '1.5px solid rgba(250, 204, 21, 0.35)',
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Printer size={18} color="#facc15" />
              <span className="font-display" style={{ fontSize: 15, fontWeight: 800, color: '#fef08a' }}>
                1998 毒舌街機收據 & 幽靈戰書 (#vs= QR)
              </span>
            </div>
            <span className="badge" style={{ background: 'rgba(250,204,21,0.18)', color: '#fde047' }}>
              稱號：{roast.title}
            </span>
          </div>

          <div style={{ fontSize: 12.5, color: '#cbd5e1' }}>
            「{roast.subtitle}」— 印出 9:16 復古感熱紙毒舌收據並內嵌你的幽靈分數曲線 QR Code，朋友掃碼即可即時跟你的紀錄競速！
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(150px, 0.65fr) 1.35fr', gap: 10 }}>
            <label style={{ fontSize: 12 }}>
              <div style={{ color: '#94a3b8', marginBottom: 4 }}>收據署名暱稱</div>
              <input
                type="text"
                maxLength={20}
                value={receiptName}
                onChange={(e) => {
                  setReceiptName(e.target.value);
                  setChallengeUrl('');
                }}
                placeholder="PLAYER"
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: '#0f172a',
                  border: '1px solid rgba(148,163,184,0.32)',
                  color: '#f8fafc',
                  fontSize: 13,
                }}
              />
            </label>
            <label style={{ fontSize: 12 }}>
              <div style={{ color: '#94a3b8', marginBottom: 4 }}>給對手的挑釁嗆聲台詞</div>
              <input
                type="text"
                maxLength={60}
                value={tauntText}
                onChange={(e) => {
                  setTauntText(e.target.value);
                  setChallengeUrl('');
                }}
                placeholder="輸入一句欠揍的挑釁台詞..."
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: '#0f172a',
                  border: '1px solid rgba(148,163,184,0.32)',
                  color: '#f8fafc',
                  fontSize: 13,
                }}
              />
            </label>
          </div>

          {/* 快速嗆聲範本 */}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {QUICK_TAUNTS.map((qt) => (
              <button
                key={qt}
                type="button"
                className="neon-btn neon-btn-ghost"
                style={{ padding: '4px 9px', fontSize: 11 }}
                onClick={() => {
                  setTauntText(qt);
                  setChallengeUrl('');
                }}
              >
                {qt}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              className="neon-btn neon-btn-primary"
              style={{ padding: '10px 18px', fontSize: 14 }}
              disabled={receiptBusy}
              onClick={() => void handlePrintReceipt()}
            >
              <Printer size={16} /> {receiptBusy ? '正在列印收據...' : '列印毒舌收據 & 產生幽靈戰書'}
            </button>
            <button
              className="neon-btn neon-btn-ghost"
              style={{ padding: '10px 14px', fontSize: 13 }}
              onClick={() => void handleCopyChallengeLink()}
            >
              <Link2 size={15} /> 直接複製幽靈戰書連結 (#vs=...)
            </button>
            {shareFeedback && (
              <span style={{ fontSize: 12, color: '#34d399', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Check size={14} /> {shareFeedback}
              </span>
            )}
          </div>

          {receiptDataUrl && (
            <div
              style={{
                display: 'flex',
                gap: 18,
                flexWrap: 'wrap',
                alignItems: 'flex-start',
                paddingTop: 10,
                borderTop: '1px solid rgba(148,163,184,0.18)',
              }}
            >
              <div
                style={{
                  width: 240,
                  borderRadius: 10,
                  overflow: 'hidden',
                  boxShadow: '0 14px 36px rgba(0,0,0,0.65)',
                  border: '1px solid rgba(250,204,21,0.35)',
                  flexShrink: 0,
                }}
              >
                <img
                  src={receiptDataUrl}
                  alt="1998 毒舌街機收據預覽"
                  style={{ width: '100%', height: 'auto', display: 'block' }}
                />
              </div>

              <div style={{ flex: 1, minWidth: 230, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="font-display" style={{ fontSize: 13, color: '#fef08a', fontWeight: 700 }}>
                  RECEIPT READY // 9:16 感熱紙已出紙
                </div>
                <div style={{ fontSize: 12, color: '#94a3b8', lineHeight: 1.55 }}>
                  底部已內建你的幽靈戰書 QR Code！發到 IG 限動、Line 或 Discord，朋友掃碼就會直接挑戰你的分數與陣亡點！
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <button
                    className="neon-btn neon-btn-primary"
                    onClick={() => void handleShareOrDownload()}
                  >
                    <Share2 size={15} /> <Download size={15} /> 分享 / 下載收據 PNG
                  </button>
                  <button
                    className="neon-btn"
                    onClick={() => void handleCopyImage()}
                  >
                    <ImageIcon size={15} /> 複製收據圖片到剪貼簿
                  </button>
                  <button
                    className="neon-btn neon-btn-ghost"
                    onClick={() => void handleCopyChallengeLink()}
                  >
                    <Copy size={15} /> 複製幽靈戰書連結 (#vs=...)
                  </button>
                </div>

                {challengeUrl && (
                  <input
                    readOnly
                    value={challengeUrl}
                    onFocus={(e) => e.currentTarget.select()}
                    style={{
                      width: '100%',
                      padding: '6px 8px',
                      borderRadius: 8,
                      background: '#020617',
                      border: '1px solid rgba(56,189,248,0.28)',
                      color: '#7dd3fc',
                      fontSize: 11,
                    }}
                  />
                )}
              </div>
            </div>
          )}
        </div>

        {/* 底部操作按鈕 */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'flex-end',
            gap: 12,
            marginTop: 24,
            paddingTop: 18,
            borderTop: '1px solid rgba(148,163,184,0.16)',
          }}
        >
          <button className="neon-btn neon-btn-ghost" onClick={onBackToSelect}>
            <Home size={16} /> 返回選歌大廳
          </button>
          {onOnlineRematch ? (
            <button className="neon-btn neon-btn-primary" onClick={onOnlineRematch}>
              <Users size={16} /> 返回房間再戰
            </button>
          ) : (
            <button className="neon-btn neon-btn-primary" onClick={onRetry}>
              <RotateCcw size={16} /> 再挑戰一次 (R)
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
