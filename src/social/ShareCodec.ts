import type { KeyMode } from '../types/chart';
import type { ClearRank, GaugeMode } from '../types/game';

/** 幽靈戰書 URL Hash (`#vs=`) 酬載 */
export interface GhostChallengePayload {
  chartId: string;
  playerName: string;
  score: number;
  accuracy: number;
  rank: ClearRank;
  gaugeMode: GaugeMode;
  cleared: boolean;
  failProgress?: number;
  taunt: string;
  /** 長度最多 50，每格 0~100 代表該進度節點當時分數佔滿分百分比 */
  scoreBuckets: number[];
}

/** 毒譜盲盒單顆音符 */
export interface MysteryBombNote {
  lane: number;
  timeMs: number;
  endTimeMs?: number;
}

/** YouTube 惡搞毒譜盲盒 URL Hash (`#bomb=`) 酬載 */
export interface MysteryBombPayload {
  videoId: string;
  title: string;
  sender: string;
  bpm: number;
  offsetMs: number;
  keyMode: KeyMode;
  gaugeMode: GaugeMode;
  missLimit: number;
  mystery: boolean;
  notes: MysteryBombNote[];
}

// ============================================================================
// Enum 索引對照
// ============================================================================

const CLEAR_RANKS: readonly ClearRank[] = ['AAA', 'AA', 'A', 'B', 'C', 'D', 'F'];
const GAUGE_MODES: readonly GaugeMode[] = [
  'practice-nofail',
  'bm98-normal',
  'survival',
  'ex-hard',
];

function rankToIndex(rank: ClearRank): number {
  const idx = CLEAR_RANKS.indexOf(rank);
  return idx >= 0 ? idx : CLEAR_RANKS.length - 1;
}

function indexToRank(idx: number): ClearRank {
  return CLEAR_RANKS[idx] ?? 'F';
}

function gaugeModeToIndex(mode: GaugeMode): number {
  const idx = GAUGE_MODES.indexOf(mode);
  return idx >= 0 ? idx : 1;
}

function indexToGaugeMode(idx: number): GaugeMode {
  return GAUGE_MODES[idx] ?? 'bm98-normal';
}

// ============================================================================
// Base64URL 與二進位讀寫器（Node Vitest / 瀏覽器通用，零外部相依）
// ============================================================================

const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const BASE64_LOOKUP = new Int16Array(128).fill(-1);
for (let i = 0; i < BASE64_ALPHABET.length; i++) {
  BASE64_LOOKUP[BASE64_ALPHABET.charCodeAt(i)] = i;
}
// 容錯相容標準 Base64 符號
BASE64_LOOKUP['+'.charCodeAt(0)] = 62;
BASE64_LOOKUP['/'.charCodeAt(0)] = 63;

function toBase64Url(bytes: Uint8Array): string {
  let out = '';
  const len = bytes.length;
  let i = 0;
  while (i + 2 < len) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out +=
      BASE64_ALPHABET[(n >>> 18) & 63] +
      BASE64_ALPHABET[(n >>> 12) & 63] +
      BASE64_ALPHABET[(n >>> 6) & 63] +
      BASE64_ALPHABET[n & 63];
    i += 3;
  }
  const rem = len - i;
  if (rem === 1) {
    const n = bytes[i];
    out += BASE64_ALPHABET[(n >>> 2) & 63] + BASE64_ALPHABET[(n << 4) & 63];
  } else if (rem === 2) {
    const n = (bytes[i] << 8) | bytes[i + 1];
    out +=
      BASE64_ALPHABET[(n >>> 10) & 63] +
      BASE64_ALPHABET[(n >>> 4) & 63] +
      BASE64_ALPHABET[(n << 2) & 63];
  }
  return out;
}

function fromBase64Url(input: string): Uint8Array | null {
  const clean = input.replace(/=+$/g, '').trim();
  if (clean.length === 0) return new Uint8Array(0);
  const mod = clean.length % 4;
  if (mod === 1) return null;

  const outLen = Math.floor((clean.length * 3) / 4);
  const out = new Uint8Array(outLen);
  let outIdx = 0;
  let i = 0;

  while (i < clean.length) {
    const c0 = clean.charCodeAt(i);
    const c1 = clean.charCodeAt(i + 1);
    const v0 = c0 < 128 ? BASE64_LOOKUP[c0] : -1;
    const v1 = c1 < 128 ? BASE64_LOOKUP[c1] : -1;
    if (v0 < 0 || v1 < 0) return null;

    const remChars = clean.length - i;
    if (remChars === 2) {
      out[outIdx++] = (v0 << 2) | (v1 >>> 4);
      break;
    }

    const c2 = clean.charCodeAt(i + 2);
    const v2 = c2 < 128 ? BASE64_LOOKUP[c2] : -1;
    if (v2 < 0) return null;

    if (remChars === 3) {
      out[outIdx++] = (v0 << 2) | (v1 >>> 4);
      out[outIdx++] = ((v1 & 0x0f) << 4) | (v2 >>> 2);
      break;
    }

    const c3 = clean.charCodeAt(i + 3);
    const v3 = c3 < 128 ? BASE64_LOOKUP[c3] : -1;
    if (v3 < 0) return null;

    const n = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    out[outIdx++] = (n >>> 16) & 0xff;
    out[outIdx++] = (n >>> 8) & 0xff;
    out[outIdx++] = n & 0xff;
    i += 4;
  }

  return out;
}

class BinaryWriter {
  private buf: number[] = [];
  private static readonly encoder = new TextEncoder();

  writeU8(v: number): void {
    this.buf.push(v & 0xff);
  }

  writeU16(v: number): void {
    const clamped = Math.max(0, Math.min(0xffff, Math.round(v)));
    this.buf.push((clamped >>> 8) & 0xff, clamped & 0xff);
  }

  writeVarUint(value: number): void {
    let v = Math.max(0, Math.floor(value));
    while (v >= 0x80) {
      this.buf.push((v & 0x7f) | 0x80);
      v = Math.floor(v / 128);
    }
    this.buf.push(v & 0x7f);
  }

  writeVarSint(value: number): void {
    const n = Math.round(value);
    const zigzag = n >= 0 ? n * 2 : -n * 2 - 1;
    this.writeVarUint(zigzag);
  }

  writeString(str: string): void {
    const bytes = BinaryWriter.encoder.encode(str);
    this.writeVarUint(bytes.length);
    for (let i = 0; i < bytes.length; i++) {
      this.buf.push(bytes[i]);
    }
  }

  toUint8Array(): Uint8Array {
    return new Uint8Array(this.buf);
  }
}

class BinaryReader {
  private offset = 0;
  private static readonly decoder = new TextDecoder();

  constructor(private readonly data: Uint8Array) {}

  get remaining(): number {
    return this.data.length - this.offset;
  }

  readU8(): number {
    if (this.offset >= this.data.length) throw new Error('Unexpected EOF');
    return this.data[this.offset++];
  }

  readU16(): number {
    if (this.offset + 2 > this.data.length) throw new Error('Unexpected EOF');
    const hi = this.data[this.offset++];
    const lo = this.data[this.offset++];
    return (hi << 8) | lo;
  }

  readVarUint(): number {
    let result = 0;
    let multiplier = 1;
    for (let i = 0; i < 8; i++) {
      const b = this.readU8();
      result += (b & 0x7f) * multiplier;
      if ((b & 0x80) === 0) return result;
      multiplier *= 128;
    }
    throw new Error('VarUint overflow');
  }

  readVarSint(): number {
    const zigzag = this.readVarUint();
    return zigzag % 2 === 0 ? zigzag / 2 : -(zigzag + 1) / 2;
  }

  readString(): string {
    const len = this.readVarUint();
    if (len > this.remaining) throw new Error('Invalid string length');
    const slice = this.data.subarray(this.offset, this.offset + len);
    this.offset += len;
    return BinaryReader.decoder.decode(slice);
  }
}

// ============================================================================
// 跨環境壓縮層：
// - Codec 0x00: Raw (未壓縮，適合極短資料)
// - Codec 0x01: Web CompressionStream('deflate-raw') (Chrome / iOS Safari 16.4+ / Node 18+)
// - Codec 0x02: 純 JS LZSS (無 CompressionStream 時自動退回，所有環境解碼器均支援)
// ============================================================================

const CODEC_RAW = 0x00;
const CODEC_DEFLATE_RAW = 0x01;
const CODEC_LZSS = 0x02;

function hasDeflateRawStream(): boolean {
  return (
    typeof CompressionStream === 'function' &&
    typeof DecompressionStream === 'function'
  );
}

async function runTransformStream(
  bytes: Uint8Array,
  stream: TransformStream<Uint8Array, Uint8Array>
): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  const writePromise = writer.write(bytes).then(() => writer.close());
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let totalLen = 0;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        totalLen += value.length;
      }
    }
    await writePromise;
  } finally {
    reader.releaseLock();
  }

  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return out;
}

/** 輕量純 JS LZSS 壓縮（視窗 4095、長度 3..18） */
function lzssCompress(input: Uint8Array): Uint8Array {
  const out: number[] = [];
  let pos = 0;
  const len = input.length;

  while (pos < len) {
    const flagIndex = out.length;
    out.push(0);
    let flags = 0;

    for (let bit = 0; bit < 8 && pos < len; bit++) {
      let bestLen = 0;
      let bestDist = 0;
      const winStart = Math.max(0, pos - 4095);
      const maxMatch = Math.min(18, len - pos);

      if (maxMatch >= 3) {
        for (let cand = pos - 1; cand >= winStart; cand--) {
          if (
            input[cand] !== input[pos] ||
            input[cand + 1] !== input[pos + 1] ||
            input[cand + 2] !== input[pos + 2]
          ) {
            continue;
          }
          let mLen = 3;
          while (mLen < maxMatch && input[cand + mLen] === input[pos + mLen]) {
            mLen++;
          }
          if (mLen > bestLen) {
            bestLen = mLen;
            bestDist = pos - cand;
            if (bestLen === maxMatch) break;
          }
        }
      }

      if (bestLen >= 3) {
        flags |= 1 << bit;
        // 12-bit distance (1..4095) + 4-bit (length - 3) (0..15)
        const token = ((bestDist & 0xfff) << 4) | ((bestLen - 3) & 0x0f);
        out.push((token >>> 8) & 0xff, token & 0xff);
        pos += bestLen;
      } else {
        out.push(input[pos++]);
      }
    }
    out[flagIndex] = flags;
  }

  return new Uint8Array(out);
}

function lzssDecompress(input: Uint8Array): Uint8Array {
  const out: number[] = [];
  let pos = 0;
  const len = input.length;

  while (pos < len) {
    const flags = input[pos++];
    for (let bit = 0; bit < 8 && pos < len; bit++) {
      if ((flags & (1 << bit)) !== 0) {
        if (pos + 1 >= len) throw new Error('Truncated LZSS token');
        const token = (input[pos++] << 8) | input[pos++];
        const dist = token >>> 4;
        const matchLen = (token & 0x0f) + 3;
        if (dist === 0 || dist > out.length) {
          throw new Error('Invalid LZSS back-reference');
        }
        const start = out.length - dist;
        for (let i = 0; i < matchLen; i++) {
          out.push(out[start + i]);
        }
      } else {
        out.push(input[pos++]);
      }
    }
  }

  return new Uint8Array(out);
}

async function compressEnvelope(raw: Uint8Array): Promise<Uint8Array> {
  let bestCodec = CODEC_RAW;
  let bestPayload = raw;

  if (raw.length >= 24) {
    if (hasDeflateRawStream()) {
      try {
        const deflated = await runTransformStream(
          raw,
          new CompressionStream('deflate-raw') as unknown as TransformStream<Uint8Array, Uint8Array>
        );
        if (deflated.length < bestPayload.length) {
          bestCodec = CODEC_DEFLATE_RAW;
          bestPayload = deflated;
        }
      } catch {
        // 若環境不支援 deflate-raw，改走純 JS LZSS
      }
    }

    if (bestCodec === CODEC_RAW) {
      const lzss = lzssCompress(raw);
      if (lzss.length < bestPayload.length) {
        bestCodec = CODEC_LZSS;
        bestPayload = lzss;
      }
    }
  }

  const envelope = new Uint8Array(1 + bestPayload.length);
  envelope[0] = bestCodec;
  envelope.set(bestPayload, 1);
  return envelope;
}

async function decompressEnvelope(envelope: Uint8Array): Promise<Uint8Array | null> {
  if (envelope.length < 2) return null;
  const codec = envelope[0];
  const body = envelope.subarray(1);

  try {
    if (codec === CODEC_RAW) {
      return body;
    }
    if (codec === CODEC_DEFLATE_RAW) {
      if (!hasDeflateRawStream()) return null;
      return await runTransformStream(
        body,
        new DecompressionStream('deflate-raw') as unknown as TransformStream<Uint8Array, Uint8Array>
      );
    }
    if (codec === CODEC_LZSS) {
      return lzssDecompress(body);
    }
    return null;
  } catch {
    return null;
  }
}

function extractHashPayload(input: string, key: 'vs' | 'bomb'): string | null {
  if (typeof input !== 'string') return null;
  let fragment = input.trim();
  const hashIdx = fragment.indexOf('#');
  if (hashIdx >= 0) {
    fragment = fragment.slice(hashIdx + 1);
  }
  const prefix = `${key}=`;
  if (fragment.startsWith(prefix)) {
    const rest = fragment.slice(prefix.length);
    const ampIdx = rest.indexOf('&');
    return ampIdx >= 0 ? rest.slice(0, ampIdx) : rest;
  }
  // 容許複合 hash 如 #foo=1&vs=...
  const parts = fragment.split('&');
  for (const part of parts) {
    if (part.startsWith(prefix)) {
      return part.slice(prefix.length);
    }
  }
  return null;
}

// ============================================================================
// #3 幽靈戰書 (`#vs=`) 編解碼
// ============================================================================

const GHOST_MAGIC = 0x56; // 'V'
const GHOST_VERSION = 1;

export async function encodeGhostChallenge(
  payload: GhostChallengePayload
): Promise<string> {
  const writer = new BinaryWriter();
  writer.writeU8(GHOST_MAGIC);
  writer.writeU8(GHOST_VERSION);

  const hasFailProgress =
    typeof payload.failProgress === 'number' && Number.isFinite(payload.failProgress);
  const rankIdx = rankToIndex(payload.rank) & 0x07;
  const gaugeIdx = gaugeModeToIndex(payload.gaugeMode) & 0x03;
  const flags =
    (payload.cleared ? 1 : 0) |
    (hasFailProgress ? 2 : 0) |
    (rankIdx << 2) |
    (gaugeIdx << 5);
  writer.writeU8(flags);

  writer.writeVarUint(Math.max(0, Math.round(payload.score)));
  const accScaled = Math.max(0, Math.min(10000, Math.round(payload.accuracy * 100)));
  writer.writeU16(accScaled);

  if (hasFailProgress) {
    const fpScaled = Math.max(
      0,
      Math.min(10000, Math.round((payload.failProgress as number) * 100))
    );
    writer.writeU16(fpScaled);
  }

  writer.writeString(payload.chartId);
  writer.writeString(payload.playerName);
  writer.writeString(payload.taunt);

  const buckets = Array.isArray(payload.scoreBuckets)
    ? payload.scoreBuckets.slice(0, 50)
    : [];
  writer.writeU8(buckets.length);
  for (let i = 0; i < buckets.length; i++) {
    const v = Math.max(0, Math.min(100, Math.round(buckets[i])));
    writer.writeU8(v);
  }

  const envelope = await compressEnvelope(writer.toUint8Array());
  return `#vs=${toBase64Url(envelope)}`;
}

export async function decodeGhostChallenge(
  hash: string
): Promise<GhostChallengePayload | null> {
  const encoded = extractHashPayload(hash, 'vs');
  if (!encoded) return null;

  const envelope = fromBase64Url(encoded);
  if (!envelope) return null;

  const raw = await decompressEnvelope(envelope);
  if (!raw) return null;

  try {
    const reader = new BinaryReader(raw);
    const magic = reader.readU8();
    const version = reader.readU8();
    if (magic !== GHOST_MAGIC || version !== GHOST_VERSION) return null;

    const flags = reader.readU8();
    const cleared = (flags & 1) !== 0;
    const hasFailProgress = (flags & 2) !== 0;
    const rank = indexToRank((flags >>> 2) & 0x07);
    const gaugeMode = indexToGaugeMode((flags >>> 5) & 0x03);

    const score = reader.readVarUint();
    const accuracy = reader.readU16() / 100;
    const failProgress = hasFailProgress ? reader.readU16() / 100 : undefined;

    const chartId = reader.readString();
    const playerName = reader.readString();
    const taunt = reader.readString();

    const bucketCount = reader.readU8();
    if (bucketCount > 50 || bucketCount > reader.remaining) return null;
    const scoreBuckets: number[] = [];
    for (let i = 0; i < bucketCount; i++) {
      scoreBuckets.push(reader.readU8());
    }

    if (reader.remaining !== 0) return null;

    const result: GhostChallengePayload = {
      chartId,
      playerName,
      score,
      accuracy,
      rank,
      gaugeMode,
      cleared,
      taunt,
      scoreBuckets,
    };
    if (failProgress !== undefined) {
      result.failProgress = failProgress;
    }
    return result;
  } catch {
    return null;
  }
}

// ============================================================================
// #4 YouTube 惡搞毒譜盲盒 (`#bomb=`) 編解碼（Delta + 緊湊封包 + 壓縮）
// ============================================================================

const BOMB_MAGIC = 0x42; // 'B'
const BOMB_VERSION = 1;

export async function encodeMysteryBomb(
  payload: MysteryBombPayload
): Promise<string> {
  const writer = new BinaryWriter();
  writer.writeU8(BOMB_MAGIC);
  writer.writeU8(BOMB_VERSION);

  const is5k = payload.keyMode === '5k+s' ? 1 : 0;
  const gaugeIdx = gaugeModeToIndex(payload.gaugeMode) & 0x03;
  const isMystery = payload.mystery ? 1 : 0;
  const flags = is5k | (gaugeIdx << 1) | (isMystery << 3);
  writer.writeU8(flags);

  // BPM 以 0.1 精度保存（支援例如 128.5 BPM）
  writer.writeU16(Math.max(1, Math.min(65535, Math.round(payload.bpm * 10))));
  writer.writeVarSint(Math.round(payload.offsetMs));
  writer.writeVarUint(Math.max(0, Math.round(payload.missLimit)));

  writer.writeString(payload.videoId);
  writer.writeString(payload.title);
  writer.writeString(payload.sender);

  const notes = Array.isArray(payload.notes) ? payload.notes : [];
  writer.writeVarUint(notes.length);

  let prevTimeMs = 0;
  for (let i = 0; i < notes.length; i++) {
    const note = notes[i];
    const lane = Math.max(0, Math.min(7, Math.round(note.lane))) & 0x07;
    const timeMs = Math.round(note.timeMs);
    const hasEnd =
      typeof note.endTimeMs === 'number' &&
      Number.isFinite(note.endTimeMs) &&
      note.endTimeMs > timeMs;

    const deltaMs = timeMs - prevTimeMs;
    prevTimeMs = timeMs;

    // 4-bit 小 delta 內聯（0..14 ms，同押 delta=0 直接只占 1 byte）；15 代表後接 zigzag varint
    const inlineDelta = deltaMs >= 0 && deltaMs <= 14 ? deltaMs : 15;
    const ctrl = lane | (hasEnd ? 0x08 : 0) | (inlineDelta << 4);
    writer.writeU8(ctrl);

    if (inlineDelta === 15) {
      writer.writeVarSint(deltaMs);
    }
    if (hasEnd) {
      writer.writeVarUint(Math.round((note.endTimeMs as number) - timeMs));
    }
  }

  const envelope = await compressEnvelope(writer.toUint8Array());
  return `#bomb=${toBase64Url(envelope)}`;
}

export async function decodeMysteryBomb(
  hash: string
): Promise<MysteryBombPayload | null> {
  const encoded = extractHashPayload(hash, 'bomb');
  if (!encoded) return null;

  const envelope = fromBase64Url(encoded);
  if (!envelope) return null;

  const raw = await decompressEnvelope(envelope);
  if (!raw) return null;

  try {
    const reader = new BinaryReader(raw);
    const magic = reader.readU8();
    const version = reader.readU8();
    if (magic !== BOMB_MAGIC || version !== BOMB_VERSION) return null;

    const flags = reader.readU8();
    const keyMode: KeyMode = (flags & 1) !== 0 ? '5k+s' : '4k';
    const gaugeMode = indexToGaugeMode((flags >>> 1) & 0x03);
    const mystery = (flags & 0x08) !== 0;

    const bpm = reader.readU16() / 10;
    const offsetMs = reader.readVarSint();
    const missLimit = reader.readVarUint();

    const videoId = reader.readString();
    const title = reader.readString();
    const sender = reader.readString();

    const noteCount = reader.readVarUint();
    if (noteCount > 50000) return null;

    const notes: MysteryBombNote[] = [];
    let prevTimeMs = 0;

    for (let i = 0; i < noteCount; i++) {
      const ctrl = reader.readU8();
      const lane = ctrl & 0x07;
      const hasEnd = (ctrl & 0x08) !== 0;
      const inlineDelta = (ctrl >>> 4) & 0x0f;

      const deltaMs = inlineDelta === 15 ? reader.readVarSint() : inlineDelta;
      const timeMs = prevTimeMs + deltaMs;
      prevTimeMs = timeMs;

      if (hasEnd) {
        const durationMs = reader.readVarUint();
        notes.push({ lane, timeMs, endTimeMs: timeMs + durationMs });
      } else {
        notes.push({ lane, timeMs });
      }
    }

    if (reader.remaining !== 0) return null;

    return {
      videoId,
      title,
      sender,
      bpm,
      offsetMs,
      keyMode,
      gaugeMode,
      missLimit,
      mystery,
      notes,
    };
  } catch {
    return null;
  }
}
