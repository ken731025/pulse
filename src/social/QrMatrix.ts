/**
 * 零外部相依標準 QR Code (ISO/IEC 18004) 矩陣產生器
 * 支援 Byte Mode (UTF-8)、Error Correction Level L、自動選擇 Version 1 ~ 14（最多 458 bytes）
 * 完整實作：GF(256) Reed-Solomon、Finder / Alignment / Timing Pattern、8 種 Mask 最佳化、Format & Version BCH 資訊
 */

interface QrVersionSpec {
  version: number;
  size: number;
  ecPerBlock: number;
  g1Blocks: number;
  g1Data: number;
  g2Blocks: number;
  g2Data: number;
  alignCenters: readonly number[];
}

/** ISO/IEC 18004 Version 1 ~ 14, Error Correction Level L */
const QR_SPECS_L: readonly QrVersionSpec[] = [
  { version: 1,  size: 21, ecPerBlock: 7,  g1Blocks: 1, g1Data: 19,  g2Blocks: 0, g2Data: 0,   alignCenters: [] },
  { version: 2,  size: 25, ecPerBlock: 10, g1Blocks: 1, g1Data: 34,  g2Blocks: 0, g2Data: 0,   alignCenters: [6, 18] },
  { version: 3,  size: 29, ecPerBlock: 15, g1Blocks: 1, g1Data: 55,  g2Blocks: 0, g2Data: 0,   alignCenters: [6, 22] },
  { version: 4,  size: 33, ecPerBlock: 20, g1Blocks: 1, g1Data: 80,  g2Blocks: 0, g2Data: 0,   alignCenters: [6, 26] },
  { version: 5,  size: 37, ecPerBlock: 26, g1Blocks: 1, g1Data: 108, g2Blocks: 0, g2Data: 0,   alignCenters: [6, 30] },
  { version: 6,  size: 41, ecPerBlock: 18, g1Blocks: 2, g1Data: 68,  g2Blocks: 0, g2Data: 0,   alignCenters: [6, 34] },
  { version: 7,  size: 45, ecPerBlock: 20, g1Blocks: 2, g1Data: 78,  g2Blocks: 0, g2Data: 0,   alignCenters: [6, 22, 38] },
  { version: 8,  size: 49, ecPerBlock: 24, g1Blocks: 2, g1Data: 97,  g2Blocks: 0, g2Data: 0,   alignCenters: [6, 24, 42] },
  { version: 9,  size: 53, ecPerBlock: 30, g1Blocks: 2, g1Data: 116, g2Blocks: 0, g2Data: 0,   alignCenters: [6, 26, 46] },
  { version: 10, size: 57, ecPerBlock: 18, g1Blocks: 2, g1Data: 68,  g2Blocks: 2, g2Data: 69,  alignCenters: [6, 28, 50] },
  { version: 11, size: 61, ecPerBlock: 20, g1Blocks: 4, g1Data: 81,  g2Blocks: 0, g2Data: 0,   alignCenters: [6, 30, 54] },
  { version: 12, size: 65, ecPerBlock: 24, g1Blocks: 2, g1Data: 92,  g2Blocks: 2, g2Data: 93,  alignCenters: [6, 32, 58] },
  { version: 13, size: 69, ecPerBlock: 26, g1Blocks: 4, g1Data: 107, g2Blocks: 0, g2Data: 0,   alignCenters: [6, 34, 62] },
  { version: 14, size: 73, ecPerBlock: 30, g1Blocks: 3, g1Data: 115, g2Blocks: 1, g2Data: 116, alignCenters: [6, 26, 46, 66] },
];

// ============================================================================
// GF(256) 與 Reed-Solomon 糾錯編碼
// ============================================================================

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) {
      x ^= 0x11d; // x^8 + x^4 + x^3 + x^2 + 1
    }
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

const rsGeneratorCache = new Map<number, Uint8Array>();

function getRsGenerator(degree: number): Uint8Array {
  const cached = rsGeneratorCache.get(degree);
  if (cached) return cached;

  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  rsGeneratorCache.set(degree, poly);
  return poly;
}

function computeRsRemainder(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = getRsGenerator(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

// ============================================================================
// 資料位元流與交錯 (Byte Mode)
// ============================================================================

function selectSpec(byteLength: number): QrVersionSpec {
  for (const spec of QR_SPECS_L) {
    const totalDataCodewords = spec.g1Blocks * spec.g1Data + spec.g2Blocks * spec.g2Data;
    const countBits = spec.version <= 9 ? 8 : 16;
    const neededBits = 4 + countBits + byteLength * 8;
    if (neededBits <= totalDataCodewords * 8) {
      return spec;
    }
  }
  throw new RangeError(
    `QR Code 資料長度超過 Version 14 Level L 上限 (${byteLength} bytes > 458 bytes)`
  );
}

function appendBits(bits: number[], value: number, bitLength: number): void {
  for (let i = bitLength - 1; i >= 0; i--) {
    bits.push((value >>> i) & 1);
  }
}

function buildFinalCodewords(utf8Bytes: Uint8Array, spec: QrVersionSpec): Uint8Array {
  const totalDataCodewords = spec.g1Blocks * spec.g1Data + spec.g2Blocks * spec.g2Data;
  const totalDataBits = totalDataCodewords * 8;
  const bits: number[] = [];

  // Mode indicator: Byte Mode (0100)
  appendBits(bits, 0b0100, 4);
  // Character count indicator: V1-9 為 8 bits，V10-14 為 16 bits
  appendBits(bits, utf8Bytes.length, spec.version <= 9 ? 8 : 16);
  // Payload bytes
  for (let i = 0; i < utf8Bytes.length; i++) {
    appendBits(bits, utf8Bytes[i], 8);
  }
  // Terminator (最多 4 個 0)
  const terminatorLen = Math.min(4, totalDataBits - bits.length);
  for (let i = 0; i < terminatorLen; i++) bits.push(0);
  // 補 0 至位元組邊界
  while (bits.length % 8 !== 0) bits.push(0);

  // 轉成位元組並補上 0xEC / 0x11
  const dataCodewords = new Uint8Array(totalDataCodewords);
  const byteCount = bits.length / 8;
  for (let i = 0; i < byteCount; i++) {
    let b = 0;
    for (let j = 0; j < 8; j++) {
      b = (b << 1) | bits[i * 8 + j];
    }
    dataCodewords[i] = b;
  }
  let padToggle = true;
  for (let i = byteCount; i < totalDataCodewords; i++) {
    dataCodewords[i] = padToggle ? 0xec : 0x11;
    padToggle = !padToggle;
  }

  // 分塊與計算 Reed-Solomon EC
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;

  for (let b = 0; b < spec.g1Blocks; b++) {
    const slice = dataCodewords.subarray(offset, offset + spec.g1Data);
    dataBlocks.push(slice);
    ecBlocks.push(computeRsRemainder(slice, spec.ecPerBlock));
    offset += spec.g1Data;
  }
  for (let b = 0; b < spec.g2Blocks; b++) {
    const slice = dataCodewords.subarray(offset, offset + spec.g2Data);
    dataBlocks.push(slice);
    ecBlocks.push(computeRsRemainder(slice, spec.ecPerBlock));
    offset += spec.g2Data;
  }

  // 交錯合併資料碼字與糾錯碼字
  const totalBlocks = spec.g1Blocks + spec.g2Blocks;
  const maxDataLen = Math.max(spec.g1Data, spec.g2Data);
  const result = new Uint8Array(totalDataCodewords + totalBlocks * spec.ecPerBlock);
  let outIdx = 0;

  for (let i = 0; i < maxDataLen; i++) {
    for (let b = 0; b < dataBlocks.length; b++) {
      if (i < dataBlocks[b].length) {
        result[outIdx++] = dataBlocks[b][i];
      }
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < ecBlocks.length; b++) {
      result[outIdx++] = ecBlocks[b][i];
    }
  }
  return result;
}

// ============================================================================
// 矩陣建置：功能圖樣、Zigzag 佈局、Mask 評分、Format & Version BCH
// ============================================================================

function computeFormatBits(maskPattern: number): number {
  // EC Level L = 01
  const data = (0b01 << 3) | (maskPattern & 0b111);
  let rem = data << 10;
  const poly = 0x537;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) {
      rem ^= poly << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version: number): number {
  let rem = version << 12;
  const poly = 0x1f25;
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) {
      rem ^= poly << (i - 12);
    }
  }
  return (version << 12) | rem;
}

function placeFinderPattern(
  modules: boolean[][],
  isFunction: boolean[][],
  top: number,
  left: number,
  size: number
): void {
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = top + dr;
      const c = left + dc;
      if (r < 0 || r >= size || c < 0 || c >= size) continue;
      const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
      const inInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
      modules[r][c] = inOuter && (onBorder || inInner);
      isFunction[r][c] = true;
    }
  }
}

function placeAlignmentPattern(
  modules: boolean[][],
  isFunction: boolean[][],
  centerR: number,
  centerC: number
): void {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const r = centerR + dr;
      const c = centerC + dc;
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      modules[r][c] = dist === 0 || dist === 2;
      isFunction[r][c] = true;
    }
  }
}

function writeFormatInfo(modules: boolean[][], size: number, maskPattern: number): void {
  const formatBits = computeFormatBits(maskPattern);
  const bit = (idx: number): boolean => ((formatBits >>> idx) & 1) === 1;

  // 左上尋像圖形周邊（bit 14 -> bit 0）
  for (let i = 0; i <= 5; i++) modules[8][i] = bit(14 - i);
  modules[8][7] = bit(8);
  modules[8][8] = bit(7);
  modules[7][8] = bit(6);
  for (let i = 0; i <= 5; i++) modules[5 - i][8] = bit(5 - i);

  // 左下與右上尋像圖形周邊
  for (let i = 0; i <= 6; i++) modules[size - 1 - i][8] = bit(14 - i);
  for (let i = 0; i <= 7; i++) modules[8][size - 8 + i] = bit(7 - i);
}

function writeVersionInfo(modules: boolean[][], isFunction: boolean[][], spec: QrVersionSpec): void {
  if (spec.version < 7) return;
  const bits = computeVersionBits(spec.version);
  for (let i = 0; i < 18; i++) {
    const val = ((bits >>> i) & 1) === 1;
    const a = Math.floor(i / 3);
    const b = spec.size - 11 + (i % 3);
    // 左下 3x6
    modules[b][a] = val;
    isFunction[b][a] = true;
    // 右上 6x3
    modules[a][b] = val;
    isFunction[a][b] = true;
  }
}

function shouldMask(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function evaluatePenalty(modules: boolean[][]): number {
  const size = modules.length;
  let penalty = 0;

  // N1: 水平與垂直連續同色 >= 5
  for (let r = 0; r < size; r++) {
    let runColor = modules[r][0];
    let runLen = 1;
    for (let c = 1; c < size; c++) {
      if (modules[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < size; c++) {
    let runColor = modules[0][c];
    let runLen = 1;
    for (let r = 1; r < size; r++) {
      if (modules[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // N2: 2x2 同色方塊
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const color = modules[r][c];
      if (
        modules[r][c + 1] === color &&
        modules[r + 1][c] === color &&
        modules[r + 1][c + 1] === color
      ) {
        penalty += 3;
      }
    }
  }

  // N3: 類尋像圖形 (1:1:3:1:1 + 4 空白)
  const checkFinderLike = (line: boolean[]): number => {
    let count = 0;
    for (let i = 0; i <= line.length - 11; i++) {
      const p1 =
        line[i] && !line[i + 1] && line[i + 2] && line[i + 3] && line[i + 4] && !line[i + 5] && line[i + 6] &&
        !line[i + 7] && !line[i + 8] && !line[i + 9] && !line[i + 10];
      const p2 =
        !line[i] && !line[i + 1] && !line[i + 2] && !line[i + 3] &&
        line[i + 4] && !line[i + 5] && line[i + 6] && line[i + 7] && line[i + 8] && !line[i + 9] && line[i + 10];
      if (p1 || p2) count += 40;
    }
    return count;
  };
  for (let r = 0; r < size; r++) {
    penalty += checkFinderLike(modules[r]);
  }
  const colBuf = new Array<boolean>(size);
  for (let c = 0; c < size; c++) {
    for (let r = 0; r < size; r++) colBuf[r] = modules[r][c];
    penalty += checkFinderLike(colBuf);
  }

  // N4: 黑格比例偏離 50%
  let darkCount = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) darkCount++;
    }
  }
  const total = size * size;
  const k = Math.floor(Math.abs(darkCount * 20 - total * 10) / total);
  penalty += k * 10;

  return penalty;
}

/**
 * 產生標準可掃描 QR Code 二維布林矩陣（true = 黑格，false = 白格）
 */
export function generateQrMatrix(text: string): boolean[][] {
  const utf8Bytes = new TextEncoder().encode(text);
  const spec = selectSpec(utf8Bytes.length);
  const size = spec.size;

  const baseModules: boolean[][] = Array.from({ length: size }, () =>
    new Array<boolean>(size).fill(false)
  );
  const isFunction: boolean[][] = Array.from({ length: size }, () =>
    new Array<boolean>(size).fill(false)
  );

  // 1. 尋像圖形 + 分隔白邊
  placeFinderPattern(baseModules, isFunction, 0, 0, size);
  placeFinderPattern(baseModules, isFunction, 0, size - 7, size);
  placeFinderPattern(baseModules, isFunction, size - 7, 0, size);

  // 2. 校正圖形 (Alignment Patterns)
  const centers = spec.alignCenters;
  for (let i = 0; i < centers.length; i++) {
    for (let j = 0; j < centers.length; j++) {
      const isTopLeft = i === 0 && j === 0;
      const isTopRight = i === 0 && j === centers.length - 1;
      const isBottomLeft = i === centers.length - 1 && j === 0;
      if (isTopLeft || isTopRight || isBottomLeft) continue;
      placeAlignmentPattern(baseModules, isFunction, centers[i], centers[j]);
    }
  }

  // 3. 時序圖形 (Timing Patterns)
  for (let i = 8; i < size - 8; i++) {
    const dark = i % 2 === 0;
    if (!isFunction[6][i]) {
      baseModules[6][i] = dark;
      isFunction[6][i] = true;
    }
    if (!isFunction[i][6]) {
      baseModules[i][6] = dark;
      isFunction[i][6] = true;
    }
  }

  // 4. 固定黑點 (Dark Module) 與 Format Info 保留區
  baseModules[size - 8][8] = true;
  isFunction[size - 8][8] = true;

  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      isFunction[8][i] = true;
      isFunction[i][8] = true;
    }
  }
  for (let i = size - 8; i < size; i++) {
    isFunction[8][i] = true;
    isFunction[i][8] = true;
  }

  // 5. Version Info (Version >= 7)
  writeVersionInfo(baseModules, isFunction, spec);

  // 6. 產生最終碼字並依 Zigzag 順序填入資料區
  const codewords = buildFinalCodewords(utf8Bytes, spec);
  const totalBits = codewords.length * 8;
  let bitIndex = 0;
  let goingUp = true;

  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5; // 跳過垂直時序線
    for (let step = 0; step < size; step++) {
      const r = goingUp ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = rightCol - dc;
        if (isFunction[r][c]) continue;
        let bit = false;
        if (bitIndex < totalBits) {
          const byteVal = codewords[bitIndex >>> 3];
          bit = ((byteVal >>> (7 - (bitIndex & 7))) & 1) === 1;
          bitIndex++;
        }
        baseModules[r][c] = bit;
      }
    }
    goingUp = !goingUp;
  }

  // 7. 評估 8 種 Mask，選出懲罰分數最低者
  let bestMatrix: boolean[][] | null = null;
  let bestPenalty = Number.POSITIVE_INFINITY;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = baseModules.map((row, r) =>
      row.map((val, c) => (isFunction[r][c] ? val : shouldMask(mask, r, c) ? !val : val))
    );
    writeFormatInfo(candidate, size, mask);
    const penalty = evaluatePenalty(candidate);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMatrix = candidate;
    }
  }

  return bestMatrix!;
}

/**
 * 將 QR Code 繪製至 Canvas 2D Context（自動包含標準 Quiet Zone 靜默邊框以利手機掃描）
 */
export function drawQrToCanvas(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  darkColor = '#111111',
  lightColor = '#ffffff'
): void {
  const matrix = generateQrMatrix(text);
  const count = matrix.length;
  const quietZone = 2;
  const totalModules = count + quietZone * 2;
  const cellSize = size / totalModules;

  ctx.save();
  ctx.fillStyle = lightColor;
  ctx.fillRect(x, y, size, size);

  ctx.fillStyle = darkColor;
  for (let r = 0; r < count; r++) {
    const y0 = Math.floor(y + (r + quietZone) * cellSize);
    const y1 = Math.ceil(y + (r + quietZone + 1) * cellSize);
    const h = Math.max(1, y1 - y0);
    for (let c = 0; c < count; c++) {
      if (!matrix[r][c]) continue;
      const x0 = Math.floor(x + (c + quietZone) * cellSize);
      const x1 = Math.ceil(x + (c + quietZone + 1) * cellSize);
      const w = Math.max(1, x1 - x0);
      ctx.fillRect(x0, y0, w, h);
    }
  }
  ctx.restore();
}
