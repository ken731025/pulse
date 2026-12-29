import { formatActiveModBadges } from '../engine/ChartModifiers';
import type { PlayResult } from '../types/game';
import { drawQrToCanvas } from './QrMatrix';

export interface ReceiptOptions {
  playerName: string;
  taunt?: string;
  challengeUrl?: string;
  coopBlameText?: string;
}

export interface RoastTitleResult {
  title: string;
  subtitle: string;
  stampText: string;
}

const RECEIPT_WIDTH = 720;
const RECEIPT_HEIGHT = 1280;

const FONT_MONO =
  '"JetBrains Mono", "Cascadia Mono", "SFMono-Regular", Consolas, "Courier New", "Noto Sans TC", monospace';
const FONT_SANS =
  '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", system-ui, -apple-system, sans-serif';

/**
 * 依據成績與判定習慣自動頒發復古電玩店毒舌稱號
 */
export function getRoastTitle(result: PlayResult): RoastTitleResult {
  const badPoor = result.counts.BAD + result.counts.POOR;
  const totalNotes = Math.max(1, result.totalNotes);
  const badRatio = badPoor / totalNotes;

  if (result.fullCombo && result.counts['P-GREAT'] === result.totalNotes && result.totalNotes > 0) {
    return {
      title: '人形節拍器（外掛嫌疑）',
      subtitle: '店員已報警調閱機台監視器',
      stampText: 'ALL PERFECT',
    };
  }

  if (result.fullCombo && Math.abs(result.avgDeltaMs) <= 8) {
    return {
      title: '極致節拍機器',
      subtitle: '你的手指是不是裝了石英震盪器？',
      stampText: 'FULL COMBO',
    };
  }

  if (result.fullCombo) {
    return {
      title: '手汗全連魔人',
      subtitle: '鍵盤都被你按到冒煙還不斷康',
      stampText: 'FULL COMBO',
    };
  }

  if (
    result.failedOut &&
    typeof result.failProgress === 'number' &&
    result.failProgress >= 85
  ) {
    const pct = Math.min(99, Math.round(result.failProgress));
    return {
      title: `${pct}% 關門心碎戰士`,
      subtitle: '終點就在眼前，手卻先下班了',
      stampText: 'HEARTBREAK',
    };
  }

  if (
    result.failedOut &&
    typeof result.failProgress === 'number' &&
    result.failProgress <= 30
  ) {
    return {
      title: '開局秒躺慈善家',
      subtitle: '感謝贊助 1998 電玩店電費',
      stampText: 'KO EARLY',
    };
  }

  if (badPoor >= 20 || badRatio >= 0.22) {
    return {
      title: '手殘罰金大戶',
      subtitle: '這張收據的罰款夠再投十道幣',
      stampText: result.cleared ? 'SURVIVED' : 'PENALTY MAX',
    };
  }

  if (
    result.avgDeltaMs <= -14 ||
    (result.fastCount >= 12 && result.fastCount > result.slowCount * 1.75)
  ) {
    return {
      title: '搶拍急驚風',
      subtitle: '音符還沒掉下來你就已經按完了',
      stampText: result.cleared ? 'TOO FAST' : 'RUSH FAIL',
    };
  }

  if (
    result.avgDeltaMs >= 14 ||
    (result.slowCount >= 12 && result.slowCount > result.fastCount * 1.75)
  ) {
    return {
      title: '慢半拍樹懶手',
      subtitle: '腦袋已經按了，手指還在塞車中',
      stampText: result.cleared ? 'TOO SLOW' : 'LAG FAIL',
    };
  }

  if (result.cleared && result.gaugeMode === 'ex-hard') {
    return {
      title: '抖 M 紅血生存狂',
      subtitle: '在斷頭台上跳探戈還能活著出來',
      stampText: 'EX CLEAR',
    };
  }

  if (result.cleared && result.rank === 'AAA') {
    return {
      title: '街機廳投幣惡霸',
      subtitle: '後面排隊的路人已經默默走開',
      stampText: 'AAA CLEAR',
    };
  }

  if (result.cleared && (result.finalGauge <= 82 || result.rank === 'C' || result.rank === 'D')) {
    return {
      title: '貼地飛行奇蹟生還者',
      subtitle: '血條比月底的錢包還薄居然過了',
      stampText: 'BARELY OK',
    };
  }

  if (!result.cleared) {
    return {
      title: '投幣續關 VIP 盤子',
      subtitle: '老闆最喜歡看你再來一局的表情',
      stampText: 'STAGE FAIL',
    };
  }

  return {
    title: '1998 夜市機台常客',
    subtitle: '手感穩健，距離稱霸機台只差一步',
    stampText: 'CLEARED',
  };
}

function formatDateTime1998(timestamp: number): string {
  const d = new Date(timestamp || Date.now());
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}…`;
}

function drawDashedLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y: number,
  x2: number,
  color = '#6b6356'
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.restore();
}

function drawReceiptPaper(
  ctx: CanvasRenderingContext2D,
  left: number,
  top: number,
  width: number,
  height: number
): void {
  const toothW = 16;
  const toothH = 11;
  const teeth = Math.floor(width / toothW);
  const actualToothW = width / teeth;

  ctx.save();
  // 收據陰影
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 12;

  ctx.beginPath();
  ctx.moveTo(left, top + toothH);
  // 頂部鋸齒邊
  for (let i = 0; i < teeth; i++) {
    const xMid = left + (i + 0.5) * actualToothW;
    const xEnd = left + (i + 1) * actualToothW;
    ctx.lineTo(xMid, top);
    ctx.lineTo(xEnd, top + toothH);
  }
  // 右側邊緣
  ctx.lineTo(left + width, top + height - toothH);
  // 底部鋸齒邊
  for (let i = teeth - 1; i >= 0; i--) {
    const xMid = left + (i + 0.5) * actualToothW;
    const xStart = left + i * actualToothW;
    ctx.lineTo(xMid, top + height);
    ctx.lineTo(xStart, top + height - toothH);
  }
  ctx.closePath();

  const paperGrad = ctx.createLinearGradient(left, top, left, top + height);
  paperGrad.addColorStop(0, '#f8f3e6');
  paperGrad.addColorStop(0.55, '#f4ecd8');
  paperGrad.addColorStop(1, '#ece2c8');
  ctx.fillStyle = paperGrad;
  ctx.fill();
  ctx.restore();

  // 細微感熱紙條紋與折痕紋理
  ctx.save();
  ctx.fillStyle = 'rgba(70, 56, 36, 0.035)';
  for (let y = top + 20; y < top + height - 20; y += 6) {
    ctx.fillRect(left + 4, y, width - 8, 1);
  }
  // 折紙中線微光
  const foldY = top + height * 0.48;
  const foldGrad = ctx.createLinearGradient(left, foldY - 12, left, foldY + 12);
  foldGrad.addColorStop(0, 'rgba(0,0,0,0)');
  foldGrad.addColorStop(0.5, 'rgba(92,74,46,0.06)');
  foldGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = foldGrad;
  ctx.fillRect(left + 2, foldY - 12, width - 4, 24);
  ctx.restore();
}

function drawEcgGraph(
  ctx: CanvasRenderingContext2D,
  result: PlayResult,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  ctx.save();

  // 外框與淺底
  ctx.fillStyle = '#ebe2cb';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#3d372f';
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, w, h);

  // 心電圖格線
  ctx.strokeStyle = 'rgba(61, 55, 47, 0.14)';
  ctx.lineWidth = 1;
  for (let gx = x + 40; gx < x + w; gx += 40) {
    ctx.beginPath();
    ctx.moveTo(gx, y);
    ctx.lineTo(gx, y + h);
    ctx.stroke();
  }
  for (let gy = y + h / 4; gy < y + h; gy += h / 4) {
    ctx.beginPath();
    ctx.moveTo(x, gy);
    ctx.lineTo(x + w, gy);
    ctx.stroke();
  }

  // 80% 通關基準線（bm98-normal）
  if (result.gaugeMode === 'bm98-normal') {
    const lineY = y + h - (80 / 100) * h;
    ctx.save();
    ctx.strokeStyle = '#b63b2e';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(x, lineY);
    ctx.lineTo(x + w, lineY);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#b63b2e';
    ctx.font = `bold 14px ${FONT_MONO}`;
    ctx.textAlign = 'right';
    ctx.fillText('CLEAR 80%', x + w - 6, lineY - 4);
  }

  // 整理心電圖點位（自動相容 0~1 與 0~100 兩種 progress 尺度）
  const rawPoints =
    result.gaugeHistory && result.gaugeHistory.length >= 2
      ? result.gaugeHistory
      : [
          { progress: 0, value: result.gaugeMode === 'bm98-normal' ? 22 : 100 },
          { progress: 100, value: Math.max(0, Math.min(100, result.finalGauge)) },
        ];

  let maxRawProgress = 0;
  for (let i = 0; i < rawPoints.length; i++) {
    const p = rawPoints[i].progress;
    if (Number.isFinite(p) && p > maxRawProgress) {
      maxRawProgress = p;
    }
  }
  const progressScale = maxRawProgress <= 1.001 ? 100 : 1;
  const points = rawPoints.map((pt) => ({
    progress: Math.max(0, Math.min(100, pt.progress * progressScale)),
    value: pt.value,
  }));

  const toPx = (p: number) => x + (Math.max(0, Math.min(100, p)) / 100) * w;
  const toPy = (v: number) => y + h - (Math.max(0, Math.min(100, v)) / 100) * (h - 8) - 4;

  // 下方面積淡填色
  ctx.beginPath();
  ctx.moveTo(toPx(points[0].progress), y + h);
  for (let i = 0; i < points.length; i++) {
    ctx.lineTo(toPx(points[i].progress), toPy(points[i].value));
  }
  ctx.lineTo(toPx(points[points.length - 1].progress), y + h);
  ctx.closePath();
  ctx.fillStyle = result.cleared
    ? 'rgba(34, 110, 74, 0.18)'
    : 'rgba(182, 59, 46, 0.18)';
  ctx.fill();

  // 主折線
  ctx.beginPath();
  for (let i = 0; i < points.length; i++) {
    const px = toPx(points[i].progress);
    const py = toPy(points[i].value);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.strokeStyle = result.cleared ? '#1b5e3c' : '#9c251b';
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // 若關門，在斷點處標記紅叉與 FLATLINE（統一以 0~100 百分比繪製與標示）
  if (result.failedOut) {
    const last = points[points.length - 1];
    const failPct =
      typeof result.failProgress === 'number' && Number.isFinite(result.failProgress)
        ? Math.max(0, Math.min(100, result.failProgress))
        : last.progress;
    const fx = toPx(failPct);
    const fy = toPy(last.value);
    ctx.strokeStyle = '#c41e1e';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(fx - 7, fy - 7);
    ctx.lineTo(fx + 7, fy + 7);
    ctx.moveTo(fx + 7, fy - 7);
    ctx.lineTo(fx - 7, fy + 7);
    ctx.stroke();

    ctx.fillStyle = '#c41e1e';
    ctx.font = `bold 14px ${FONT_MONO}`;
    ctx.textAlign = fx > x + w - 120 ? 'right' : 'left';
    const labelX = fx > x + w - 120 ? fx - 10 : fx + 10;
    ctx.fillText(
      `FLATLINE ${Math.round(failPct)}%`,
      labelX,
      Math.max(y + 18, Math.min(y + h - 8, fy - 4))
    );
  }

  // 左上標籤
  ctx.fillStyle = '#2d2924';
  ctx.font = `bold 14px ${FONT_MONO}`;
  ctx.textAlign = 'left';
  ctx.fillText(
    `ECG // ${result.gaugeMode.toUpperCase()} (${Math.round(result.finalGauge)}%)`,
    x + 8,
    y + 18
  );

  ctx.restore();
}

function drawFallbackBarcode(
  ctx: CanvasRenderingContext2D,
  seedText: string,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  ctx.save();
  ctx.fillStyle = '#1d1b18';
  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bars = 56;
  const unit = w / (bars * 1.5);
  let cursor = x;
  for (let i = 0; i < bars; i++) {
    hash = Math.imul(hash ^ (i + 31), 1103515245) + 12345;
    const thick = ((hash >>> 16) & 3) === 0 ? 2 : 1;
    const bw = unit * thick;
    if (cursor + bw > x + w) break;
    ctx.fillRect(cursor, y, bw, h);
    cursor += bw + unit * (((hash >>> 20) & 1) ? 1.2 : 0.7);
  }
  ctx.restore();
}

/**
 * 將 9:16（720x1280）復古 1998 感熱紙毒舌收據繪製到指定 Canvas
 */
export function renderReceiptToCanvas(
  canvas: HTMLCanvasElement,
  result: PlayResult,
  options: ReceiptOptions
): void {
  canvas.width = RECEIPT_WIDTH;
  canvas.height = RECEIPT_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('無法取得 Canvas 2D Context');
  }

  // 1. 深色復古街機桌面背景
  const bgGrad = ctx.createLinearGradient(0, 0, RECEIPT_WIDTH, RECEIPT_HEIGHT);
  bgGrad.addColorStop(0, '#14161f');
  bgGrad.addColorStop(0.5, '#1d1b26');
  bgGrad.addColorStop(1, '#101218');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, RECEIPT_WIDTH, RECEIPT_HEIGHT);

  // 背景細微點陣網格
  ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
  for (let gx = 16; gx < RECEIPT_WIDTH; gx += 24) {
    for (let gy = 16; gy < RECEIPT_HEIGHT; gy += 24) {
      ctx.fillRect(gx, gy, 2, 2);
    }
  }

  // 2. 鋸齒感熱紙收據主體
  const paperX = 44;
  const paperY = 30;
  const paperW = RECEIPT_WIDTH - 88; // 632
  const paperH = RECEIPT_HEIGHT - 60; // 1220
  drawReceiptPaper(ctx, paperX, paperY, paperW, paperH);

  const innerLeft = paperX + 34;
  const innerRight = paperX + paperW - 34;
  const innerW = innerRight - innerLeft;
  const centerX = RECEIPT_WIDTH / 2;
  const ink = '#1e1b18';
  const mutedInk = '#5a5347';

  let y = paperY + 62;

  // 3. PULSE ARCADE 1998 標頭
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.font = `900 40px ${FONT_MONO}`;
  ctx.fillText('PULSE ARCADE 1998', centerX, y);
  y += 28;

  ctx.fillStyle = mutedInk;
  ctx.font = `bold 16px ${FONT_MONO}`;
  ctx.fillText('BM98 RHYTHM TERMINAL #04  •  1 CREDIT = NT$10', centerX, y);
  y += 24;

  const receiptNo = Math.abs(Math.floor((result.playedAt || Date.now()) / 1000) % 999999)
    .toString()
    .padStart(6, '0');
  ctx.font = `15px ${FONT_MONO}`;
  ctx.fillText(
    `DATE ${formatDateTime1998(result.playedAt)}   NO.#${receiptNo}`,
    centerX,
    y
  );
  y += 20;
  drawDashedLine(ctx, innerLeft, y, innerRight);
  y += 32;

  // 4. 玩家、曲目資訊與斜蓋印章
  const playerName = (options.playerName || 'GUEST-98').trim() || 'GUEST-98';
  const roast = getRoastTitle(result);

  ctx.textAlign = 'left';
  ctx.fillStyle = mutedInk;
  ctx.font = `bold 15px ${FONT_MONO}`;
  ctx.fillText(`PLAYER: ${playerName.toUpperCase()}`, innerLeft, y);

  ctx.textAlign = 'right';
  ctx.fillText(
    `${result.keyMode.toUpperCase()} / ${result.difficulty} LV.${result.level}`,
    innerRight,
    y
  );
  y += 34;

  ctx.textAlign = 'left';
  ctx.fillStyle = ink;
  ctx.font = `900 28px ${FONT_SANS}`;
  ctx.fillText(truncateText(ctx, result.title || 'UNKNOWN TRACK', innerW - 145), innerLeft, y);
  y += 24;

  ctx.fillStyle = mutedInk;
  const modBadges = formatActiveModBadges(result.activeMods);
  ctx.font = `17px ${FONT_SANS}`;
  ctx.fillText(
    truncateText(
      ctx,
      modBadges.length > 0
        ? `by ${result.artist || 'UNKNOWN'}  [${modBadges.join(' • ')}]`
        : `by ${result.artist || 'UNKNOWN'}`,
      innerW - 145
    ),
    innerLeft,
    y
  );

  // 右上復古結果印章
  ctx.save();
  ctx.translate(innerRight - 66, y - 16);
  ctx.rotate(-0.14);
  const stampColor = result.cleared ? '#1e6b43' : '#b8291e';
  ctx.strokeStyle = stampColor;
  ctx.lineWidth = 4;
  ctx.strokeRect(-68, -28, 136, 56);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(-62, -22, 124, 44);
  ctx.fillStyle = stampColor;
  ctx.textAlign = 'center';
  ctx.font = `900 18px ${FONT_MONO}`;
  ctx.fillText(
    result.activeMods?.autoScratch && result.cleared ? 'ASSIST CLR' : roast.stampText,
    0,
    -2
  );
  ctx.font = `bold 16px ${FONT_MONO}`;
  ctx.fillText(`RANK ${result.rank}`, 0, 17);
  ctx.restore();

  y += 26;

  // 5. 毒舌稱號黑底反白條
  const badgeH = 74;
  ctx.fillStyle = '#1e1b18';
  ctx.fillRect(innerLeft, y, innerW, badgeH);
  ctx.fillStyle = '#f8f3e6';
  ctx.textAlign = 'center';
  ctx.font = `900 26px ${FONT_SANS}`;
  ctx.fillText(`【${roast.title}】`, centerX, y + 34);
  ctx.fillStyle = '#d9cfb8';
  ctx.font = `16px ${FONT_SANS}`;
  ctx.fillText(truncateText(ctx, roast.subtitle, innerW - 24), centerX, y + 60);
  y += badgeH + 18;

  // 選填：玩家毒舌挑釁語或雙人甩鍋文字
  const extraComment = options.coopBlameText?.trim() || options.taunt?.trim();
  if (extraComment) {
    ctx.fillStyle = '#e8dec6';
    ctx.fillRect(innerLeft, y, innerW, 42);
    ctx.strokeStyle = '#8b7f6c';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(innerLeft, y, innerW, 42);
    ctx.fillStyle = '#2d261e';
    ctx.textAlign = 'center';
    ctx.font = `bold 17px ${FONT_SANS}`;
    const prefix = options.coopBlameText?.trim() ? '⚡ ' : '💬 ';
    ctx.fillText(truncateText(ctx, `${prefix}${extraComment}`, innerW - 24), centerX, y + 27);
    y += 56;
  }

  drawDashedLine(ctx, innerLeft, y, innerRight);
  y += 26;

  // 6. 商品化判定明細表
  ctx.fillStyle = mutedInk;
  ctx.font = `bold 15px ${FONT_MONO}`;
  ctx.textAlign = 'left';
  ctx.fillText('ITEM / JUDGE', innerLeft, y);
  ctx.textAlign = 'center';
  ctx.fillText('QTY', innerLeft + innerW * 0.63, y);
  ctx.textAlign = 'right';
  ctx.fillText('PENALTY', innerRight, y);
  y += 14;
  drawDashedLine(ctx, innerLeft, y, innerRight, '#a89f8e');
  y += 28;

  const items: { label: string; qty: number; feePerUnit: number }[] = [
    { label: 'P-GREAT  (神準免罰)', qty: result.counts['P-GREAT'], feePerUnit: 0 },
    { label: 'GREAT    (小偏稅金)', qty: result.counts.GREAT, feePerUnit: 1 },
    { label: 'GOOD     (摸魚加收)', qty: result.counts.GOOD, feePerUnit: 5 },
    { label: 'BAD      (手滑罰鍰)', qty: result.counts.BAD, feePerUnit: 15 },
    { label: 'POOR     (空氣揮棒)', qty: result.counts.POOR, feePerUnit: 30 },
  ];

  let totalPenaltyNtd = 0;
  ctx.font = `bold 19px ${FONT_MONO}`;
  for (const item of items) {
    const fee = item.qty * item.feePerUnit;
    totalPenaltyNtd += fee;

    ctx.fillStyle = item.feePerUnit >= 15 && item.qty > 0 ? '#9c251b' : ink;
    ctx.textAlign = 'left';
    ctx.fillText(item.label, innerLeft, y);
    ctx.textAlign = 'center';
    ctx.fillText(`x${String(item.qty).padStart(4, ' ')}`, innerLeft + innerW * 0.63, y);
    ctx.textAlign = 'right';
    ctx.fillText(fee === 0 ? 'NT$   0' : `NT$${String(fee).padStart(4, ' ')}`, innerRight, y);
    y += 30;
  }

  y += 2;
  drawDashedLine(ctx, innerLeft, y, innerRight);
  y += 32;

  // 7. 總分 / 準確率 / 罰金合計 / FAST-SLOW
  ctx.fillStyle = ink;
  ctx.font = `900 32px ${FONT_MONO}`;
  ctx.textAlign = 'left';
  ctx.fillText('SCORE', innerLeft, y);
  ctx.textAlign = 'right';
  ctx.fillText(result.score.toLocaleString('en-US').padStart(7, '0'), innerRight, y);
  y += 32;

  ctx.font = `bold 20px ${FONT_MONO}`;
  ctx.textAlign = 'left';
  ctx.fillText(`ACC ${result.accuracy.toFixed(2)}%   MAX COMBO ${result.maxCombo}`, innerLeft, y);
  ctx.textAlign = 'right';
  ctx.fillStyle = totalPenaltyNtd > 0 ? '#9c251b' : '#1b5e3c';
  ctx.fillText(`罰金 NT$${totalPenaltyNtd}`, innerRight, y);
  y += 28;

  ctx.fillStyle = mutedInk;
  ctx.font = `bold 16px ${FONT_MONO}`;
  ctx.textAlign = 'left';
  const sign = result.avgDeltaMs >= 0 ? '+' : '';
  ctx.fillText(
    `FAST ${result.fastCount}  /  SLOW ${result.slowCount}  /  AVG ${sign}${result.avgDeltaMs.toFixed(1)}ms`,
    innerLeft,
    y
  );
  y += 22;

  // 8. 心電圖 gaugeHistory 折線圖
  const ecgH = 144;
  drawEcgGraph(ctx, result, innerLeft, y, innerW, ecgH);
  y += ecgH + 22;

  drawDashedLine(ctx, innerLeft, y, innerRight);
  y += 20;

  // 9. 底部可掃描 QR Code 區塊（或無連結時顯示復古條碼）
  const bottomLimit = paperY + paperH - 36;
  const remainH = bottomLimit - y;
  const challengeUrl = options.challengeUrl?.trim();

  if (challengeUrl) {
    const qrSize = Math.min(204, Math.max(150, remainH - 28));
    const qrX = innerLeft;
    const qrY = y + Math.max(0, Math.floor((remainH - qrSize) / 2) - 4);

    // QR 外框
    ctx.strokeStyle = '#1e1b18';
    ctx.lineWidth = 2;
    ctx.strokeRect(qrX - 4, qrY - 4, qrSize + 8, qrSize + 8);
    drawQrToCanvas(ctx, challengeUrl, qrX, qrY, qrSize, '#111111', '#ffffff');

    // 右側說明文字
    const textX = qrX + qrSize + 24;
    const textW = innerRight - textX;
    ctx.textAlign = 'left';

    ctx.fillStyle = ink;
    ctx.font = `900 24px ${FONT_SANS}`;
    ctx.fillText('掃碼接下幽靈戰書', textX, qrY + 34);

    ctx.fillStyle = '#9c251b';
    ctx.font = `bold 16px ${FONT_MONO}`;
    ctx.fillText('SCAN QR TO DUEL GHOST', textX, qrY + 60);

    ctx.fillStyle = mutedInk;
    ctx.font = `16px ${FONT_SANS}`;
    ctx.fillText(truncateText(ctx, `挑戰者：${playerName}`, textW), textX, qrY + 96);
    ctx.fillText(
      truncateText(ctx, `門檻分數：${result.score.toLocaleString('en-US')}`, textW),
      textX,
      qrY + 124
    );
    ctx.fillText(truncateText(ctx, '不服來戰，贏了免罰金！', textW), textX, qrY + 154);

    ctx.fillStyle = ink;
    ctx.font = `bold 14px ${FONT_MONO}`;
    ctx.fillText('** PULSE-98 VERIFIED **', textX, qrY + qrSize - 6);
  } else {
    const barH = Math.min(82, Math.max(48, remainH - 60));
    drawFallbackBarcode(
      ctx,
      `${result.chartId}-${result.score}-${result.playedAt}`,
      innerLeft + 24,
      y + 12,
      innerW - 48,
      barH
    );
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.font = `bold 18px ${FONT_MONO}`;
    ctx.fillText('*** THANK YOU FOR INSERTING COIN ***', centerX, y + barH + 44);
    ctx.fillStyle = mutedInk;
    ctx.font = `14px ${FONT_MONO}`;
    ctx.fillText('NO REFUND FOR BROKEN COMBO • PULSE ARCADE', centerX, y + barH + 68);
  }
}

function createReceiptCanvas(
  result: PlayResult,
  options: ReceiptOptions
): HTMLCanvasElement {
  if (typeof document === 'undefined') {
    throw new Error('ReceiptGenerator 需要瀏覽器 Canvas 環境');
  }
  const canvas = document.createElement('canvas');
  renderReceiptToCanvas(canvas, result, options);
  return canvas;
}

/**
 * 產生 9:16 復古感熱紙毒舌收據 PNG Data URL
 */
export function generateReceiptDataUrl(
  result: PlayResult,
  options: ReceiptOptions
): string {
  const canvas = createReceiptCanvas(result, options);
  return canvas.toDataURL('image/png');
}

/**
 * 產生 9:16 復古感熱紙毒舌收據 PNG Blob
 */
export async function generateReceiptBlob(
  result: PlayResult,
  options: ReceiptOptions
): Promise<Blob> {
  const canvas = createReceiptCanvas(result, options);
  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error('無法將收據 Canvas 轉成 PNG Blob'));
      }
    }, 'image/png');
  });
}

function makeReceiptFileName(result: PlayResult, playerName: string): string {
  const safe = `${playerName || 'guest'}-${result.title || 'pulse'}`
    .replace(/[^a-zA-Z0-9\u4e00-\u9fff_-]+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 42);
  return `pulse-receipt-${safe || '1998'}.png`;
}

/**
 * 將收據 PNG 複製到系統剪貼簿（桌機支援）
 */
export async function copyReceiptToClipboard(
  result: PlayResult,
  options: ReceiptOptions
): Promise<boolean> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard ||
    typeof navigator.clipboard.write !== 'function' ||
    typeof ClipboardItem === 'undefined'
  ) {
    return false;
  }
  try {
    const blob = await generateReceiptBlob(result, options);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return true;
  } catch {
    return false;
  }
}

/**
 * 分享或下載收據 PNG：
 * - iPhone / 行動端優先使用 Web Share API (`navigator.share({ files })`)
 * - 桌機支援下載 PNG，或透過 `preferredAction: 'copy'` 複製圖片至剪貼簿
 */
export async function shareOrDownloadReceipt(
  result: PlayResult,
  options: ReceiptOptions & { preferredAction?: 'auto' | 'download' | 'copy' }
): Promise<'shared' | 'copied' | 'downloaded' | 'cancelled'> {
  const blob = await generateReceiptBlob(result, options);
  const fileName = makeReceiptFileName(result, options.playerName);
  const action = options.preferredAction ?? 'auto';

  if (action === 'copy') {
    if (
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.write === 'function' &&
      typeof ClipboardItem !== 'undefined'
    ) {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      return 'copied';
    }
  }

  // iPhone / 行動裝置優先 Web Share API 檔案分享
  if (
    action === 'auto' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof File === 'function'
  ) {
    const file = new File([blob], fileName, { type: 'image/png' });
    const shareData: ShareData = {
      files: [file],
      title: `PULSE 1998 毒舌收據 - ${result.title}`,
      text: options.taunt || `${options.playerName} 拿到了 ${result.rank} (${result.score})，敢不敢來戰？`,
    };
    const canShareFiles =
      typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : false;
    if (canShareFiles) {
      try {
        await navigator.share(shareData);
        return 'shared';
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return 'cancelled';
        }
        // 其他分享錯誤退回下載 PNG
      }
    }
  }

  // 桌機預設下載 PNG
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return 'downloaded';
}
