import type {
  BgaEvent,
  BgmEvent,
  BpmEvent,
  ChartNote,
  DifficultyName,
  PulseChart,
} from '../types/chart';

export interface BmsParseMetadata {
  title: string;
  subtitle: string;
  artist: string;
  genre: string;
  bpm: number;
  playLevel: number;
  difficulty: DifficultyName;
  lnObj?: string;
  wavMap: Map<string, string>;
  bmpMap: Map<string, string>;
  extBpmMap: Map<string, number>;
  stopMap: Map<string, number>;
}

interface RawTimelineEvent {
  measure: number;
  fraction: number; // 0 <= fraction < 1
  type: 'bpm' | 'stop' | 'bgm' | 'bga' | 'note' | 'ln';
  priority: number; // 排序用：bpm/stop 優先於同位置的 note
  channel: string;
  value: string;
  lane?: number;
  bgaLayer?: 'base' | 'overlay' | 'poor';
}

const LANE_CHANNEL_MAP: Record<string, number> = {
  '16': 0, // Scratch (轉盤)
  '11': 1, // Key 1
  '12': 2, // Key 2
  '13': 3, // Key 3
  '14': 4, // Key 4
  '15': 5, // Key 5
  // 7K .bme 相容適配：壓縮對映到 Key 4 / Key 5 確保可玩
  '18': 4,
  '19': 5,
};

const LN_CHANNEL_MAP: Record<string, number> = {
  '56': 0,
  '51': 1,
  '52': 2,
  '53': 3,
  '54': 4,
  '55': 5,
  '58': 4,
  '59': 5,
};

/**
 * 自動偵測 UTF-8 或經典日文 Shift-JIS 編碼並解碼成文字
 */
export function decodeBmsBytes(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  // UTF-8 BOM
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder('shift-jis').decode(bytes);
    } catch {
      return new TextDecoder('utf-8').decode(bytes);
    }
  }
}

function difficultyFromNumber(val: number, playLevel: number): DifficultyName {
  if (val === 1) return 'EASY';
  if (val === 2) return 'NORMAL';
  if (val === 3) return 'HARD';
  if (val >= 4) return 'ANOTHER';
  if (playLevel <= 4) return 'EASY';
  if (playLevel <= 7) return 'NORMAL';
  if (playLevel <= 10) return 'HARD';
  return 'ANOTHER';
}

/**
 * 解析經典 BM98 `.bms` / `.bme` 文字內容為統一的 `PulseChart`
 */
export function parseBmsText(
  content: string,
  options?: {
    id?: string;
    fileName?: string;
    fileMap?: Map<string, File>;
    songGroupId?: string;
  }
): { chart: PulseChart; meta: BmsParseMetadata } {
  const meta: BmsParseMetadata = {
    title: options?.fileName?.replace(/\.(bms|bme|bml)$/i, '') || 'UNTITLED BMS',
    subtitle: '',
    artist: 'UNKNOWN ARTIST',
    genre: 'BM98 BMS',
    bpm: 130,
    playLevel: 5,
    difficulty: 'NORMAL',
    wavMap: new Map(),
    bmpMap: new Map(),
    extBpmMap: new Map(),
    stopMap: new Map(),
  };

  let rawDifficultyNum = 0;
  const measureScales = new Map<number, number>();
  const rawEvents: RawTimelineEvent[] = [];
  let maxMeasure = 0;

  const lines = content.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line.startsWith('#')) continue;

    // 1. 檢查 Main Data Field: #XXXCC:DATA
    const dataMatch = /^#(\d{3})([0-9A-Za-z]{2}):(.*)$/.exec(line);
    if (dataMatch) {
      const measure = parseInt(dataMatch[1], 10);
      const channel = dataMatch[2].toUpperCase();
      const body = dataMatch[3].trim();
      if (measure > maxMeasure) maxMeasure = measure;

      // 02 通道：小節長度倍率 (浮點數)
      if (channel === '02') {
        const scale = parseFloat(body);
        if (!Number.isNaN(scale) && scale > 0) {
          measureScales.set(measure, scale);
        }
        continue;
      }

      // 其餘通道皆為成對 2 字元陣列
      const count = Math.floor(body.length / 2);
      if (count <= 0) continue;

      for (let i = 0; i < count; i++) {
        const token = body.slice(i * 2, i * 2 + 2).toUpperCase();
        if (token === '00') continue;
        const fraction = i / count;

        if (channel === '03') {
          rawEvents.push({
            measure,
            fraction,
            type: 'bpm',
            priority: 0,
            channel,
            value: token,
          });
        } else if (channel === '08') {
          rawEvents.push({
            measure,
            fraction,
            type: 'bpm',
            priority: 0,
            channel,
            value: token,
          });
        } else if (channel === '09') {
          rawEvents.push({
            measure,
            fraction,
            type: 'stop',
            priority: 1,
            channel,
            value: token,
          });
        } else if (channel === '01') {
          rawEvents.push({
            measure,
            fraction,
            type: 'bgm',
            priority: 2,
            channel,
            value: token,
          });
        } else if (channel === '04' || channel === '06' || channel === '07') {
          rawEvents.push({
            measure,
            fraction,
            type: 'bga',
            priority: 2,
            channel,
            value: token,
            bgaLayer: channel === '04' ? 'base' : channel === '06' ? 'poor' : 'overlay',
          });
        } else if (channel in LANE_CHANNEL_MAP) {
          rawEvents.push({
            measure,
            fraction,
            type: 'note',
            priority: 3,
            channel,
            value: token,
            lane: LANE_CHANNEL_MAP[channel],
          });
        } else if (channel in LN_CHANNEL_MAP) {
          rawEvents.push({
            measure,
            fraction,
            type: 'ln',
            priority: 3,
            channel,
            value: token,
            lane: LN_CHANNEL_MAP[channel],
          });
        }
      }
      continue;
    }

    // 2. Header 解析
    const headerMatch = /^#([A-Za-z0-9]+)(?:\s+(.*))?$/.exec(line);
    if (!headerMatch) continue;
    const key = headerMatch[1].toUpperCase();
    const val = (headerMatch[2] ?? '').trim();

    if (key === 'TITLE') meta.title = val || meta.title;
    else if (key === 'SUBTITLE') meta.subtitle = val;
    else if (key === 'ARTIST') meta.artist = val || meta.artist;
    else if (key === 'GENRE') meta.genre = val || meta.genre;
    else if (key === 'BPM') {
      const parsed = parseFloat(val);
      if (!Number.isNaN(parsed) && parsed > 0) meta.bpm = parsed;
    } else if (key === 'PLAYLEVEL') {
      const lv = parseInt(val, 10);
      if (!Number.isNaN(lv) && lv > 0) meta.playLevel = Math.min(12, lv);
    } else if (key === 'DIFFICULTY') {
      const d = parseInt(val, 10);
      if (!Number.isNaN(d)) rawDifficultyNum = d;
    } else if (key === 'LNOBJ') {
      meta.lnObj = val.toUpperCase();
    } else if (key.startsWith('WAV') && key.length === 5) {
      meta.wavMap.set(key.slice(3), val);
    } else if (key.startsWith('BMP') && key.length === 5) {
      meta.bmpMap.set(key.slice(3), val);
    } else if (key.startsWith('BPM') && key.length === 5) {
      const parsed = parseFloat(val);
      if (!Number.isNaN(parsed) && parsed > 0) {
        meta.extBpmMap.set(key.slice(3), parsed);
      }
    } else if (key.startsWith('STOP') && key.length === 6) {
      const parsed = parseFloat(val);
      if (!Number.isNaN(parsed) && parsed > 0) {
        meta.stopMap.set(key.slice(4), parsed);
      }
    }
  }

  meta.difficulty = difficultyFromNumber(rawDifficultyNum, meta.playLevel);

  // 將小節與小節內分數換算成累計拍數 (beat，4 拍 = 1 標準小節)
  const measureStartBeats: number[] = new Array(maxMeasure + 2).fill(0);
  for (let m = 0; m <= maxMeasure; m++) {
    const scale = measureScales.get(m) ?? 1.0;
    measureStartBeats[m + 1] = measureStartBeats[m] + 4 * scale;
  }

  const getBeatPos = (measure: number, fraction: number): number => {
    const scale = measureScales.get(measure) ?? 1.0;
    return measureStartBeats[measure] + fraction * 4 * scale;
  };

  // 依拍點位置與優先權排序所有事件
  rawEvents.sort((a, b) => {
    const beatDiff = getBeatPos(a.measure, a.fraction) - getBeatPos(b.measure, b.fraction);
    if (Math.abs(beatDiff) > 1e-9) return beatDiff;
    return a.priority - b.priority;
  });

  // 時間軸精準積分
  let currentBpm = meta.bpm;
  let currentBeat = 0;
  let currentTimeMs = 0;

  const bpmEvents: BpmEvent[] = [{ timeMs: 0, bpm: currentBpm, beat: 0 }];
  const bgmEvents: BgmEvent[] = [];
  const bgaEvents: BgaEvent[] = [];
  const notes: ChartNote[] = [];

  // 用於追蹤 LNTYPE 1 (通道 51..56) 的開啟狀態與 LNOBJ 最後音符
  const openLnByLane = new Map<number, ChartNote>();
  const lastNoteByLane = new Map<number, ChartNote>();

  let noteIdSeq = 0;

  for (const ev of rawEvents) {
    const targetBeat = getBeatPos(ev.measure, ev.fraction);
    const deltaBeats = targetBeat - currentBeat;
    if (deltaBeats > 0) {
      currentTimeMs += deltaBeats * (60_000 / currentBpm);
      currentBeat = targetBeat;
    }

    const roundedMs = Math.round(currentTimeMs * 100) / 100;

    if (ev.type === 'bpm') {
      const nextBpm =
        ev.channel === '03'
          ? parseInt(ev.value, 16)
          : meta.extBpmMap.get(ev.value) ?? currentBpm;
      if (nextBpm > 0 && nextBpm !== currentBpm) {
        currentBpm = nextBpm;
        bpmEvents.push({ timeMs: roundedMs, bpm: currentBpm, beat: currentBeat });
      }
    } else if (ev.type === 'stop') {
      const stopVal = meta.stopMap.get(ev.value);
      if (stopVal && stopVal > 0) {
        // BMS 規範：STOP 數值以 192 分音符為單位（1 標準小節 = 192）
        const stopBeats = (stopVal / 192) * 4;
        currentTimeMs += stopBeats * (60_000 / currentBpm);
      }
    } else if (ev.type === 'bgm') {
      bgmEvents.push({ timeMs: roundedMs, keysoundId: ev.value });
    } else if (ev.type === 'bga' && ev.bgaLayer) {
      bgaEvents.push({ timeMs: roundedMs, layer: ev.bgaLayer, assetId: ev.value });
    } else if (ev.type === 'note' && ev.lane !== undefined) {
      // 若匹配 #LNOBJ，將該軌前一個音符延展為長押
      if (meta.lnObj && ev.value === meta.lnObj) {
        const prev = lastNoteByLane.get(ev.lane);
        if (prev && roundedMs > prev.timeMs) {
          prev.endTimeMs = roundedMs;
        }
        continue;
      }

      const note: ChartNote = {
        id: `bms-n-${noteIdSeq++}`,
        lane: ev.lane,
        timeMs: roundedMs,
        keysoundId: ev.value,
      };
      notes.push(note);
      lastNoteByLane.set(ev.lane, note);
    } else if (ev.type === 'ln' && ev.lane !== undefined) {
      const existing = openLnByLane.get(ev.lane);
      if (!existing) {
        const lnNote: ChartNote = {
          id: `bms-ln-${noteIdSeq++}`,
          lane: ev.lane,
          timeMs: roundedMs,
          endTimeMs: roundedMs + 100,
          keysoundId: ev.value,
        };
        notes.push(lnNote);
        openLnByLane.set(ev.lane, lnNote);
      } else {
        existing.endTimeMs = Math.max(existing.timeMs + 50, roundedMs);
        openLnByLane.delete(ev.lane);
      }
    }
  }

  // 計算整曲時長（最後一個音符或 BGM 再加 2500ms 尾韻）
  let lastEventMs = currentTimeMs;
  for (const n of notes) {
    lastEventMs = Math.max(lastEventMs, n.endTimeMs ?? n.timeMs);
  }
  for (const bgm of bgmEvents) {
    lastEventMs = Math.max(lastEventMs, bgm.timeMs);
  }
  const durationMs = Math.max(10_000, Math.round(lastEventMs + 2600));

  // 配對曲包資料夾內的音效與 BGA 圖片/影片檔案
  const bmsAudioFiles = new Map<string, File>();
  const bmsBgaFiles = new Map<string, File>();
  let firstVideoUrl: string | undefined;

  if (options?.fileMap) {
    const exactLookup = new Map<string, File>();
    const stemLookup = new Map<string, File>();

    for (const [name, file] of options.fileMap.entries()) {
      const lower = name.toLowerCase();
      exactLookup.set(lower, file);
      const stem = lower.replace(/\.[^.]+$/, '');
      if (!stemLookup.has(stem)) {
        stemLookup.set(stem, file);
      }
    }

    const resolveAsset = (declaredName: string): File | undefined => {
      const base = declaredName.split(/[\\/]/).pop()?.toLowerCase() ?? '';
      if (!base) return undefined;
      return exactLookup.get(base) ?? stemLookup.get(base.replace(/\.[^.]+$/, ''));
    };

    for (const [id, fname] of meta.wavMap.entries()) {
      const found = resolveAsset(fname);
      if (found) bmsAudioFiles.set(id, found);
    }

    for (const [id, fname] of meta.bmpMap.entries()) {
      const found = resolveAsset(fname);
      if (found) {
        bmsBgaFiles.set(id, found);
        if (!firstVideoUrl && /\.(mp4|webm|mov|m4v)$/i.test(found.name)) {
          firstVideoUrl = URL.createObjectURL(found);
        }
      }
    }
  }

  const chart: PulseChart = {
    id: options?.id ?? `bms-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    songGroupId: options?.songGroupId,
    title: meta.title,
    subtitle: meta.subtitle || undefined,
    artist: meta.artist,
    genre: meta.genre,
    sourceType: 'bms',
    keyMode: '5k+s',
    bpm: Math.round(meta.bpm * 10) / 10,
    durationMs,
    difficulty: meta.difficulty,
    level: meta.playLevel,
    offsetMs: 0,
    notes,
    bpmEvents,
    bgmEvents,
    bgaEvents,
    videoUrl: firstVideoUrl,
    bmsAudioFiles,
    bmsBgaFiles,
    proceduralTheme: bmsBgaFiles.size === 0 ? 'neon-rave' : undefined,
    coverAccent: '#facc15',
  };

  return { chart, meta };
}
