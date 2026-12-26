import type { PulseChart, StoredCustomChart } from '../types/chart';
import { decodeBmsBytes, parseBmsText } from './BmsParser';

export interface ImportedMediaBundle {
  kind: 'bms' | 'media' | 'custom-json';
  charts?: PulseChart[];
  audioFile?: File;
  videoFile?: File;
  title?: string;
}

interface WebkitEntry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (cb: (file: File) => void, err?: (e: unknown) => void) => void;
  createReader?: () => {
    readEntries: (cb: (entries: WebkitEntry[]) => void, err?: (e: unknown) => void) => void;
  };
}

async function readEntryRecursively(entry: WebkitEntry): Promise<File[]> {
  if (entry.isFile && entry.file) {
    return new Promise((resolve) => {
      entry.file!(
        (f) => resolve([f]),
        () => resolve([])
      );
    });
  }
  if (entry.isDirectory && entry.createReader) {
    const reader = entry.createReader();
    const allEntries: WebkitEntry[] = [];
    await new Promise<void>((resolve) => {
      const readBatch = () => {
        reader.readEntries(
          (batch) => {
            if (batch.length === 0) {
              resolve();
            } else {
              allEntries.push(...batch);
              readBatch();
            }
          },
          () => resolve()
        );
      };
      readBatch();
    });
    const nested = await Promise.all(allEntries.map((child) => readEntryRecursively(child)));
    return nested.flat();
  }
  return [];
}

/**
 * 從瀏覽器拖放事件 DataTransfer 遞迴萃取出所有檔案（支援拖曳整個 BMS 資料夾）
 */
export async function extractFilesFromDataTransfer(dt: DataTransfer): Promise<File[]> {
  const items = Array.from(dt.items ?? []);
  const entries: WebkitEntry[] = [];
  for (const item of items) {
    const maybeEntry = (
      item as DataTransferItem & { webkitGetAsEntry?: () => WebkitEntry | null }
    ).webkitGetAsEntry?.();
    if (maybeEntry) entries.push(maybeEntry);
  }
  if (entries.length > 0) {
    const lists = await Promise.all(entries.map((e) => readEntryRecursively(e)));
    return lists.flat();
  }
  return Array.from(dt.files ?? []);
}

const VIDEO_EXT = /\.(mp4|webm|mov|m4v|ogv)$/i;
const AUDIO_EXT = /\.(mp3|wav|ogg|flac|m4a|aac)$/i;
const BMS_EXT = /\.(bms|bme|bml)$/i;
const JSON_EXT = /\.json$/i;

/**
 * 智慧分類與載入玩家匯入的檔案群組
 */
export async function inspectImportedFiles(files: File[]): Promise<ImportedMediaBundle | null> {
  if (files.length === 0) return null;

  const bmsFiles = files.filter((f) => BMS_EXT.test(f.name));
  const jsonFiles = files.filter((f) => JSON_EXT.test(f.name));
  const videoFiles = files.filter((f) => VIDEO_EXT.test(f.name));
  const audioFiles = files.filter((f) => AUDIO_EXT.test(f.name));

  // 1. 偵測到 BMS / BME 曲包
  if (bmsFiles.length > 0) {
    const fileMap = new Map<string, File>();
    for (const f of files) {
      fileMap.set(f.name, f);
    }
    const groupId = `bms-group-${Date.now()}`;
    const parsedCharts: PulseChart[] = [];

    for (const bmsFile of bmsFiles) {
      const buf = await bmsFile.arrayBuffer();
      const text = decodeBmsBytes(buf);
      const { chart } = parseBmsText(text, {
        fileName: bmsFile.name,
        fileMap,
        songGroupId: groupId,
      });
      if (chart.notes.length > 0) {
        parsedCharts.push(chart);
      }
    }

    parsedCharts.sort((a, b) => a.level - b.level);
    return {
      kind: 'bms',
      charts: parsedCharts,
    };
  }

  // 2. 偵測到 .pulse.json 自訂譜面
  if (jsonFiles.length > 0) {
    const raw = await jsonFiles[0].text();
    const parsed = JSON.parse(raw) as StoredCustomChart;
    const videoFile = videoFiles[0];
    const audioFile = audioFiles[0];
    const videoUrl = videoFile ? URL.createObjectURL(videoFile) : undefined;
    const audioUrl = audioFile ? URL.createObjectURL(audioFile) : videoUrl;

    const chart: PulseChart = {
      id: parsed.id || `custom-${Date.now()}`,
      title: parsed.title || 'CUSTOM CHART',
      artist: parsed.artist || 'CUSTOM CREATOR',
      genre: parsed.genre || 'CUSTOM',
      sourceType: parsed.youtubeVideoId ? 'youtube' : 'custom',
      keyMode: parsed.keyMode || '5k+s',
      bpm: parsed.bpm || 128,
      durationMs: parsed.durationMs || 60_000,
      difficulty: parsed.difficulty || 'NORMAL',
      level: parsed.level || 5,
      offsetMs: parsed.offsetMs || 0,
      notes: parsed.notes || [],
      bpmEvents: parsed.bpmEvents?.length
        ? parsed.bpmEvents
        : [{ timeMs: 0, bpm: parsed.bpm || 128, beat: 0 }],
      bgmEvents: [],
      bgaEvents: [],
      videoUrl,
      audioUrl,
      youtubeVideoId: parsed.youtubeVideoId,
      thumbnailUrl: parsed.thumbnailUrl,
      proceduralTheme: videoUrl || parsed.youtubeVideoId ? undefined : parsed.proceduralTheme ?? 'neon-rave',
      coverAccent: parsed.youtubeVideoId ? '#f472b6' : '#34d399',
    };
    return {
      kind: 'custom-json',
      charts: [chart],
      audioFile,
      videoFile,
    };
  }

  // 3. MP4 影片或 MP3 音訊匯入
  const videoFile = videoFiles[0];
  const audioFile = audioFiles[0];
  if (videoFile || audioFile) {
    const primaryName = (videoFile ?? audioFile)!.name.replace(/\.[^.]+$/, '');
    return {
      kind: 'media',
      videoFile,
      audioFile,
      title: primaryName,
    };
  }

  return null;
}

export function exportChartAsJson(chart: PulseChart): void {
  const payload: StoredCustomChart = {
    id: chart.id,
    title: chart.title,
    artist: chart.artist,
    genre: chart.genre,
    keyMode: chart.keyMode,
    bpm: chart.bpm,
    durationMs: chart.durationMs,
    difficulty: chart.difficulty,
    level: chart.level,
    offsetMs: chart.offsetMs,
    notes: chart.notes,
    bpmEvents: chart.bpmEvents,
    proceduralTheme: chart.proceduralTheme,
    youtubeVideoId: chart.youtubeVideoId,
    thumbnailUrl: chart.thumbnailUrl,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = chart.title.replace(/[^\w\u4e00-\u9fff-]+/g, '_');
  a.href = url;
  a.download = `${safeName}.pulse.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
