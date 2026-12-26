import { describe, expect, it } from 'vitest';
import type { PlayResult } from '../../types/game';
import { drawQrToCanvas, generateQrMatrix } from '../QrMatrix';
import { getRoastTitle } from '../ReceiptGenerator';
import {
  decodeGhostChallenge,
  decodeMysteryBomb,
  encodeGhostChallenge,
  encodeMysteryBomb,
  type GhostChallengePayload,
  type MysteryBombNote,
  type MysteryBombPayload,
} from '../ShareCodec';

function assertFinderPattern(matrix: boolean[][], top: number, left: number): void {
  for (let r = 0; r < 7; r++) {
    for (let c = 0; c < 7; c++) {
      const onOuterBorder = r === 0 || r === 6 || c === 0 || c === 6;
      const inCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
      const expected = onOuterBorder || inCenter;
      expect(matrix[top + r][left + c]).toBe(expected);
    }
  }
}

describe('QrMatrix', () => {
  it('產生合法方陣、三個尋像圖形、分隔白邊、時序線與固定黑點', () => {
    const matrix = generateQrMatrix('https://pulse.app/#vs=demo123');
    const size = matrix.length;

    expect(size).toBeGreaterThanOrEqual(21);
    expect((size - 17) % 4).toBe(0);
    for (const row of matrix) {
      expect(row.length).toBe(size);
    }

    // 左上、右上、左下 7x7 尋像圖形
    assertFinderPattern(matrix, 0, 0);
    assertFinderPattern(matrix, 0, size - 7);
    assertFinderPattern(matrix, size - 7, 0);

    // 尋像圖形外側白色分隔線
    for (let i = 0; i < 8; i++) {
      expect(matrix[7][i]).toBe(false);
      expect(matrix[i][7]).toBe(false);
      expect(matrix[7][size - 1 - i]).toBe(false);
      expect(matrix[size - 8][i]).toBe(false);
    }

    // 時序圖形 (row 6 & col 6 黑白交替)
    for (let i = 8; i < size - 8; i++) {
      const expectedDark = i % 2 === 0;
      expect(matrix[6][i]).toBe(expectedDark);
      expect(matrix[i][6]).toBe(expectedDark);
    }

    // ISO/IEC 18004 固定黑點 (size - 8, 8)
    expect(matrix[size - 8][8]).toBe(true);
  });

  it('自動升級 Version 1 ~ 14 以容納短文字與 ~400 字元長 URL', () => {
    const shortQr = generateQrMatrix('PULSE98');
    expect(shortQr.length).toBe(21); // Version 1

    const longUrl = `https://pulse-arcade.example.com/play#vs=${'A'.repeat(360)}`;
    expect(longUrl.length).toBe(401);
    const longQr = generateQrMatrix(longUrl);
    const version = (longQr.length - 17) / 4;

    expect(version).toBeGreaterThanOrEqual(12);
    expect(version).toBeLessThanOrEqual(14);
    assertFinderPattern(longQr, 0, 0);
    assertFinderPattern(longQr, 0, longQr.length - 7);
    assertFinderPattern(longQr, longQr.length - 7, 0);

    // 驗證 Alignment Pattern (Version 14 含中心 [6, 26, 46, 66] -> (26, 26) 必為 5x5 校正圖形)
    if (version === 14) {
      expect(longQr[26][26]).toBe(true);
      expect(longQr[25][26]).toBe(false);
      expect(longQr[24][26]).toBe(true);
    }
  });

  it('支援 UTF-8 中文字串並在超過 Version 14 容量時拋出 RangeError', () => {
    const zhQr = generateQrMatrix('PULSE 1998 毒舌收據戰書');
    expect((zhQr.length - 17) % 4).toBe(0);
    assertFinderPattern(zhQr, 0, 0);

    expect(() => generateQrMatrix('X'.repeat(460))).toThrow(RangeError);
  });

  it('drawQrToCanvas 正確呼叫 Canvas 2D 繪製背景與暗格', () => {
    const fillRectCalls: [number, number, number, number][] = [];
    const fillStyles: string[] = [];
    const mockCtx = {
      save: () => {},
      restore: () => {},
      set fillStyle(val: string) {
        fillStyles.push(val);
      },
      fillRect: (x: number, y: number, w: number, h: number) => {
        fillRectCalls.push([x, y, w, h]);
      },
    } as unknown as CanvasRenderingContext2D;

    drawQrToCanvas(mockCtx, 'https://pulse.app/#vs=test', 10, 20, 200, '#000', '#fff');

    expect(fillStyles[0]).toBe('#fff');
    expect(fillStyles[1]).toBe('#000');
    expect(fillRectCalls[0]).toEqual([10, 20, 200, 200]);
    expect(fillRectCalls.length).toBeGreaterThan(50);
  });

  it('驗證 QR Format Info、Unmask、Zigzag 位元流與 UTF-8 Byte Mode 內容可精準還原', () => {
    const sample = 'https://pulse.app/#vs=Hello98';
    const matrix = generateQrMatrix(sample);
    const size = matrix.length; // 25 (Version 2, 1 block: 34 data + 10 EC)
    expect(size).toBe(25);

    // 1. 讀取左上 Format Info 15 bits 並還原 XOR 0x5412
    const fmtBits: number[] = [];
    for (let i = 0; i <= 5; i++) fmtBits.push(matrix[8][i] ? 1 : 0);
    fmtBits.push(matrix[8][7] ? 1 : 0);
    fmtBits.push(matrix[8][8] ? 1 : 0);
    fmtBits.push(matrix[7][8] ? 1 : 0);
    for (let i = 5; i >= 0; i--) fmtBits.push(matrix[i][8] ? 1 : 0);
    let rawFmt = 0;
    for (const b of fmtBits) rawFmt = (rawFmt << 1) | b;
    const unmaskedFmt = rawFmt ^ 0x5412;
    const ecLevel = (unmaskedFmt >>> 13) & 0b11;
    const mask = (unmaskedFmt >>> 10) & 0b111;
    expect(ecLevel).toBe(0b01); // Error Correction Level L

    // 2. 驗證第二份 Format Info 與第一份完全一致
    const fmtBits2: number[] = [];
    for (let i = 0; i <= 6; i++) fmtBits2.push(matrix[size - 1 - i][8] ? 1 : 0);
    for (let i = 0; i <= 7; i++) fmtBits2.push(matrix[8][size - 8 + i] ? 1 : 0);
    let rawFmt2 = 0;
    for (const b of fmtBits2) rawFmt2 = (rawFmt2 << 1) | b;
    expect(rawFmt2).toBe(rawFmt);

    // 3. 標記功能區並依 Zigzag 反向解讀位元流與解除 Mask
    const isFunc = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
    const markRect = (r0: number, c0: number, r1: number, c1: number) => {
      for (let r = Math.max(0, r0); r <= Math.min(size - 1, r1); r++) {
        for (let c = Math.max(0, c0); c <= Math.min(size - 1, c1); c++) {
          isFunc[r][c] = true;
        }
      }
    };
    markRect(0, 0, 8, 8);
    markRect(0, size - 8, 8, size - 1);
    markRect(size - 8, 0, size - 1, 8);
    markRect(16, 16, 20, 20); // V2 Alignment center (18, 18)
    for (let i = 0; i < size; i++) {
      isFunc[6][i] = true;
      isFunc[i][6] = true;
    }

    const maskBit = (r: number, c: number): boolean => {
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
    };

    const bits: number[] = [];
    let goingUp = true;
    for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
      if (rightCol === 6) rightCol = 5;
      for (let step = 0; step < size; step++) {
        const r = goingUp ? size - 1 - step : step;
        for (let dc = 0; dc < 2; dc++) {
          const c = rightCol - dc;
          if (isFunc[r][c]) continue;
          const v = matrix[r][c] !== maskBit(r, c);
          bits.push(v ? 1 : 0);
        }
      }
      goingUp = !goingUp;
    }

    const readBits = (start: number, len: number): number => {
      let v = 0;
      for (let i = 0; i < len; i++) v = (v << 1) | bits[start + i];
      return v;
    };

    expect(readBits(0, 4)).toBe(0b0100); // Byte Mode
    const byteLen = readBits(4, 8);
    expect(byteLen).toBe(sample.length);
    const decodedBytes = new Uint8Array(byteLen);
    for (let i = 0; i < byteLen; i++) {
      decodedBytes[i] = readBits(12 + i * 8, 8);
    }
    expect(new TextDecoder().decode(decodedBytes)).toBe(sample);

    // 4. 驗證 RS(44, 34) 多項式在 GF(256) 的 10 個 syndrome 全為 0
    const codewords = new Uint8Array(44);
    for (let i = 0; i < 44; i++) codewords[i] = readBits(i * 8, 8);
    const exp = new Uint8Array(512);
    const log = new Uint8Array(256);
    let x = 1;
    for (let i = 0; i < 255; i++) {
      exp[i] = x;
      log[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) exp[i] = exp[i - 255];
    const mul = (a: number, b: number) => (a === 0 || b === 0 ? 0 : exp[log[a] + log[b]]);
    for (let rootIdx = 0; rootIdx < 10; rootIdx++) {
      let syndrome = 0;
      const root = exp[rootIdx];
      for (let i = 0; i < codewords.length; i++) {
        syndrome = mul(syndrome, root) ^ codewords[i];
      }
      expect(syndrome).toBe(0);
    }
  });
});

describe('ShareCodec - 幽靈戰書 (#vs=)', () => {
  it('精準往返編解碼（含中文、小數準確率、failProgress 與 50 格 scoreBuckets）', async () => {
    const buckets = Array.from({ length: 50 }, (_, i) => Math.min(100, i * 2));
    const payload: GhostChallengePayload = {
      chartId: 'builtin-neon-rave-another',
      playerName: '夜市阿豪98',
      score: 874520,
      accuracy: 93.47,
      rank: 'A',
      gaugeMode: 'ex-hard',
      cleared: false,
      failProgress: 97.65,
      taunt: '98% 關門心碎，你敢接我這單嗎？',
      scoreBuckets: buckets,
    };

    const hash = await encodeGhostChallenge(payload);
    expect(hash.startsWith('#vs=')).toBe(true);
    // 短到可以輕鬆塞進 QR Code
    expect(hash.length).toBeLessThan(260);

    const decoded = await decodeGhostChallenge(hash);
    expect(decoded).toEqual(payload);

    // 完整 URL 也應能正確解碼
    const fromFullUrl = await decodeGhostChallenge(`https://pulse.arcade.tw/play${hash}`);
    expect(fromFullUrl).toEqual(payload);

    // 確認此完整連結可直接生成標準 QR Code
    const qr = generateQrMatrix(`https://pulse.arcade.tw/play${hash}`);
    expect(qr.length).toBeLessThanOrEqual(73);
  });

  it('通關無 failProgress 時正確往返且保留 undefined', async () => {
    const payload: GhostChallengePayload = {
      chartId: 'bms-cyber-drift-hard',
      playerName: 'PULSE_PRO',
      score: 998500,
      accuracy: 99.85,
      rank: 'AAA',
      gaugeMode: 'bm98-normal',
      cleared: true,
      taunt: '極致節拍機器路過',
      scoreBuckets: [2, 15, 34, 52, 71, 88, 99],
    };

    const hash = await encodeGhostChallenge(payload);
    const decoded = await decodeGhostChallenge(hash);
    expect(decoded).toEqual(payload);
    expect(decoded?.failProgress).toBeUndefined();
  });

  it('對無效或損毀的 #vs= 字串安全回傳 null', async () => {
    expect(await decodeGhostChallenge('')).toBeNull();
    expect(await decodeGhostChallenge('#bomb=abc')).toBeNull();
    expect(await decodeGhostChallenge('#vs=!!!invalid!!!')).toBeNull();
    expect(await decodeGhostChallenge('#vs=AAAA')).toBeNull();
  });
});

describe('ShareCodec - YouTube 惡搞毒譜盲盒 (#bomb=)', () => {
  it('完整精準還原 320 顆單鍵＋同時押＋長押音符且壓縮長度合理', async () => {
    const notes: MysteryBombNote[] = [];
    let t = 1200;
    for (let i = 0; i < 320; i++) {
      // 每 8 顆塞一組雙押（delta=0），每 5 顆塞一顆長押（endTimeMs）
      if (i > 0 && i % 8 !== 0) {
        t += i % 3 === 0 ? 125 : 250;
      }
      const lane = i % 6; // 5k+s: 0..5
      if (i % 5 === 0) {
        notes.push({ lane, timeMs: t, endTimeMs: t + 375 });
      } else {
        notes.push({ lane, timeMs: t });
      }
    }

    const payload: MysteryBombPayload = {
      videoId: 'dQw4w9WgXcQ',
      title: '絕對不會放棄你（超毒 5K+S 特製版）',
      sender: '損友小王',
      bpm: 113.5,
      offsetMs: -45,
      keyMode: '5k+s',
      gaugeMode: 'survival',
      missLimit: 10,
      mystery: true,
      notes,
    };

    const hash = await encodeMysteryBomb(payload);
    expect(hash.startsWith('#bomb=')).toBe(true);
    // 320 顆混合音符經 Delta + 壓縮後應遠短於一般 URL 上限
    expect(hash.length).toBeLessThan(1200);

    const decoded = await decodeMysteryBomb(hash);
    expect(decoded).not.toBeNull();
    expect(decoded).toEqual(payload);
    expect(decoded?.notes.length).toBe(320);

    // 確認單鍵與長押屬性逐顆吻合
    expect(decoded?.notes[0]).toEqual(notes[0]);
    expect(decoded?.notes[0].endTimeMs).toBe(notes[0].endTimeMs);
    expect(decoded?.notes[1].endTimeMs).toBeUndefined();
    expect(decoded?.notes[319]).toEqual(notes[319]);
  });

  it('支援 4k 模式、正值 offsetMs 與完整 URL 解析，損毀資料回傳 null', async () => {
    const payload: MysteryBombPayload = {
      videoId: '9bZkp7q19f0',
      title: 'Gangnam Toxic Mix',
      sender: 'DJ-98',
      bpm: 132,
      offsetMs: 120,
      keyMode: '4k',
      gaugeMode: 'practice-nofail',
      missLimit: 0,
      mystery: false,
      notes: [
        { lane: 0, timeMs: 500 },
        { lane: 3, timeMs: 500, endTimeMs: 950 },
        { lane: 1, timeMs: 1250 },
      ],
    };

    const hash = await encodeMysteryBomb(payload);
    const decoded = await decodeMysteryBomb(`https://pulse.app/index.html${hash}`);
    expect(decoded).toEqual(payload);

    expect(await decodeMysteryBomb('#vs=abcdef')).toBeNull();
    expect(await decodeMysteryBomb('#bomb=not_valid_data')).toBeNull();
  });

  it('在無 CompressionStream 的環境自動退回純 JS LZSS 壓縮且與現代環境完全互通', async () => {
    const notes: MysteryBombNote[] = Array.from({ length: 120 }, (_, i) => ({
      lane: i % 4,
      timeMs: 1000 + i * 200,
      ...(i % 6 === 0 ? { endTimeMs: 1000 + i * 200 + 300 } : {}),
    }));
    const payload: MysteryBombPayload = {
      videoId: 'abcDEF12345',
      title: 'Fallback LZSS Test',
      sender: 'LegacyBrowser',
      bpm: 150,
      offsetMs: 0,
      keyMode: '4k',
      gaugeMode: 'bm98-normal',
      missLimit: 15,
      mystery: true,
      notes,
    };

    const origCS = globalThis.CompressionStream;
    const origDS = globalThis.DecompressionStream;
    let hashWithoutStream = '';
    try {
      // 模擬舊環境無 CompressionStream / DecompressionStream
      (globalThis as unknown as Record<string, unknown>).CompressionStream = undefined;
      (globalThis as unknown as Record<string, unknown>).DecompressionStream = undefined;
      hashWithoutStream = await encodeMysteryBomb(payload);
      expect(hashWithoutStream.startsWith('#bomb=')).toBe(true);
      const decodedLegacy = await decodeMysteryBomb(hashWithoutStream);
      expect(decodedLegacy).toEqual(payload);
    } finally {
      (globalThis as unknown as Record<string, unknown>).CompressionStream = origCS;
      (globalThis as unknown as Record<string, unknown>).DecompressionStream = origDS;
    }

    // 還原 CompressionStream 後，現代瀏覽器一樣可以解開 LZSS 連結
    const decodedModern = await decodeMysteryBomb(hashWithoutStream);
    expect(decodedModern).toEqual(payload);
  });
});

describe('ReceiptGenerator - 毒舌稱號判定', () => {
  const baseResult: PlayResult = {
    chartId: 'test-1',
    title: 'Midnight Groove',
    artist: 'PULSE Sound Team',
    keyMode: '5k+s',
    difficulty: 'HARD',
    level: 9,
    score: 860000,
    exScore: 500,
    maxExScore: 600,
    accuracy: 88.5,
    maxCombo: 120,
    totalNotes: 300,
    counts: {
      'P-GREAT': 200,
      GREAT: 60,
      GOOD: 25,
      BAD: 10,
      POOR: 5,
    },
    fastCount: 25,
    slowCount: 20,
    avgDeltaMs: -3.2,
    finalGauge: 88,
    gaugeMode: 'bm98-normal',
    failedOut: false,
    cleared: true,
    fullCombo: false,
    rank: 'A',
    gaugeHistory: [
      { progress: 0, value: 22 },
      { progress: 100, value: 88 },
    ],
    playedAt: 1700000000000,
  };

  it('能依據成績頒發對應毒舌稱號', () => {
    expect(
      getRoastTitle({
        ...baseResult,
        fullCombo: true,
        avgDeltaMs: 2.1,
      }).title
    ).toBe('極致節拍機器');

    expect(
      getRoastTitle({
        ...baseResult,
        cleared: false,
        failedOut: true,
        failProgress: 98.2,
      }).title
    ).toBe('98% 關門心碎戰士');

    expect(
      getRoastTitle({
        ...baseResult,
        avgDeltaMs: -22.5,
        fastCount: 65,
        slowCount: 10,
      }).title
    ).toBe('搶拍急驚風');

    expect(
      getRoastTitle({
        ...baseResult,
        counts: { 'P-GREAT': 120, GREAT: 60, GOOD: 40, BAD: 35, POOR: 45 },
      }).title
    ).toBe('手殘罰金大戶');
  });
});
