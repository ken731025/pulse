import type { ChartNote, DifficultyName, KeyMode, PulseChart } from '../types/chart';
import { CRANKY_REAL_TRACKS, getCrankyRealChart } from './CrankyRealCharts';
import { getCroatianRhapsodyCharts } from './CroatianRhapsodyChart';
import { getFlowerDanceCharts } from './FlowerDanceChart';

export interface YouTubeTrackBlueprint {
  videoId: string;
  title: string;
  subtitle: string;
  artist: string;
  genre: string;
  bpm: number;
  /** 影片開場起音預估偏移（ms），玩家亦可在遊戲中即時微調並自動記住 */
  defaultOffsetMs: number;
  /** 實際 YouTube 影片總長（ms） */
  durationMs: number;
  /** 片尾音樂淡出／無音符緩衝（ms），最後一顆音符必於 durationMs - tailMarginMs 前落地 */
  tailMarginMs: number;
  coverAccent: string;
  style: 'latin-disco' | 'dutch-trance' | 'trance-pop' | 'rave';
  levels: Record<KeyMode, { difficulty: DifficultyName; level: number }>;
}

/**
 * 經典 BM98 精選收錄（cranky 傳奇名曲 4 首，皆經 STFT SuperFlux 實測真實波形片長與起音對拍）
 */
export const FEATURED_YOUTUBE_TRACKS: YouTubeTrackBlueprint[] = [
  {
    videoId: 'p1bRqiIX1uE',
    title: '1st Anniversary',
    subtitle: CRANKY_REAL_TRACKS['p1bRqiIX1uE'].subtitle,
    artist: 'cranky',
    genre: 'LATIN DISCO',
    bpm: 120,
    defaultOffsetMs: 0,
    durationMs: CRANKY_REAL_TRACKS['p1bRqiIX1uE'].durationMs,
    tailMarginMs: 4200,
    coverAccent: '#fb923c',
    style: 'latin-disco',
    levels: {
      '5k+s': { difficulty: 'NORMAL', level: 5 },
      '4k': { difficulty: 'NORMAL', level: 4 },
    },
  },
  {
    videoId: 'CnrBaPQIoLA',
    title: 'Sagittarius',
    subtitle: CRANKY_REAL_TRACKS['CnrBaPQIoLA'].subtitle,
    artist: 'cranky',
    genre: 'DUTCH TRANCE',
    bpm: 148,
    defaultOffsetMs: 0,
    durationMs: CRANKY_REAL_TRACKS['CnrBaPQIoLA'].durationMs,
    tailMarginMs: 4050,
    coverAccent: '#38bdf8',
    style: 'dutch-trance',
    levels: {
      '5k+s': { difficulty: 'HARD', level: 8 },
      '4k': { difficulty: 'HARD', level: 7 },
    },
  },
  {
    videoId: 'UUfakd1HyK0',
    title: '07xx1999 complete',
    subtitle: CRANKY_REAL_TRACKS['UUfakd1HyK0'].subtitle,
    artist: 'cranky with Queen P.A.L',
    genre: 'TRANCE POP',
    bpm: 170,
    defaultOffsetMs: 0,
    durationMs: CRANKY_REAL_TRACKS['UUfakd1HyK0'].durationMs,
    tailMarginMs: 4400,
    coverAccent: '#e879f9',
    style: 'trance-pop',
    levels: {
      '5k+s': { difficulty: 'ANOTHER', level: 10 },
      '4k': { difficulty: 'HARD', level: 8 },
    },
  },
  {
    videoId: '0EljVSI2Y94',
    title: 'Party4U "NanTa Clause mix"',
    subtitle: CRANKY_REAL_TRACKS['0EljVSI2Y94'].subtitle,
    artist: 'cranky',
    genre: 'RAVE',
    bpm: 159,
    defaultOffsetMs: 0,
    durationMs: CRANKY_REAL_TRACKS['0EljVSI2Y94'].durationMs,
    tailMarginMs: 4050,
    coverAccent: '#f43f5e',
    style: 'rave',
    levels: {
      '5k+s': { difficulty: 'HARD', level: 9 },
      '4k': { difficulty: 'HARD', level: 7 },
    },
  },
];

/**
 * 依據不同曲風（Latin Disco / Dutch Trance / TrancePop / Rave）與精準 BPM 生成富有段落起伏與 BM98 手感的譜面
 * 所有音符（含長押尾端）皆嚴格落在 (durationMs - offsetMs - tailMarginMs) 內，確保音樂結束前自然收尾
 */
export function buildRhythmicYouTubeNotes(
  seedKey: string,
  bpm: number,
  durationMs: number,
  keyMode: KeyMode,
  style: YouTubeTrackBlueprint['style'],
  level: number,
  offsetMs = 3200,
  tailMarginMs = 4500
): ChartNote[] {
  const stepMs = 60_000 / bpm / 4; // 16分音符毫秒
  const playableEndMs = Math.max(10_000, durationMs - Math.max(0, offsetMs) - tailMarginMs);
  const totalMeasures = Math.floor(playableEndMs / (stepMs * 16));
  const notes: ChartNote[] = [];
  let seq = 0;

  // 各曲風專屬 16 步旋律與轉盤樂句
  const motifs: Record<
    YouTubeTrackBlueprint['style'],
    {
      verse: number[];
      chorus: number[];
      scratch: number[];
      chords: number[];
    }
  > = {
    'latin-disco': {
      // 拉丁迪斯可切分律動
      verse: [1, -1, -1, 3, -1, 2, 4, -1, 5, -1, 3, -1, 2, -1, 4, -1],
      chorus: [1, -1, 2, 3, -1, 5, 4, -1, 3, 2, 1, -1, 4, -1, 5, 3],
      scratch: [0, 6, 12, 14],
      chords: [0, 8],
    },
    'dutch-trance': {
      // 荷蘭勸世 16 分分解和弦與階梯
      verse: [1, -1, 3, -1, 2, -1, 4, -1, 3, -1, 5, -1, 4, -1, 2, -1],
      chorus: [1, 2, 3, 4, 5, 4, 3, 2, 1, 3, 5, 3, 2, 4, 5, 4],
      scratch: [0, 8, 12],
      chords: [0, 4, 8, 12],
    },
    'trance-pop': {
      // 170 BPM 高速流行迷幻跑鍵
      verse: [2, -1, 4, -1, 5, -1, 3, 2, 1, -1, 3, -1, 4, 5, 3, -1],
      chorus: [1, 3, 2, 4, 3, 5, 4, 2, 1, 2, 4, 5, 3, 4, 2, 1],
      scratch: [0, 4, 10, 14],
      chords: [0, 6, 12],
    },
    rave: {
      // 90s Rave 狂歡連打＋招牌搓盤
      verse: [1, -1, 5, -1, 3, -1, 2, 4, 1, -1, 4, -1, 5, 3, 2, -1],
      chorus: [1, 2, 3, 2, 4, 5, 4, 3, 2, 1, 3, 5, 4, 3, 2, 5],
      scratch: [0, 2, 8, 12, 14],
      chords: [0, 4, 8, 12],
    },
  };

  const motif = motifs[style];

  for (let m = 0; m < totalMeasures; m++) {
    const progress = m / Math.max(1, totalMeasures);
    // 經典電音結構：Intro -> Build -> Drop1 -> Break -> Build2 -> Final Drop -> Outro
    const isIntro = progress < 0.1;
    const isBreak = progress >= 0.45 && progress < 0.56;
    const isOutro = progress >= 0.92;
    const isChorus =
      (progress >= 0.22 && progress < 0.45) || (progress >= 0.62 && progress < 0.92);

    const pattern = isChorus ? motif.chorus : motif.verse;

    for (let step = 0; step < 16; step++) {
      const timeMs = Math.round((m * 16 + step) * stepMs);

      // Intro / Outro 保持舒緩四拍或八拍
      if (isIntro || isOutro) {
        if (step % 4 === 0) {
          const lane =
            keyMode === '5k+s' ? ((m + step / 4) % 5) + 1 : (m + step / 4) % 4;
          notes.push({
            id: `${seedKey}-${seq++}`,
            lane,
            timeMs,
          });
        }
        continue;
      }

      // Break 段落主打長押與情緒鋪陳
      if (isBreak) {
        if (step === 0 || step === 8) {
          const lane =
            keyMode === '5k+s'
              ? ((m * 2 + (step === 8 ? 3 : 1)) % 5) + 1
              : (m + step / 8) % 4;
          notes.push({
            id: `${seedKey}-${seq++}`,
            lane,
            timeMs,
            endTimeMs: Math.round(timeMs + stepMs * 6),
          });
        }
        if (keyMode === '5k+s' && step === 14 && m % 2 === 1) {
          notes.push({ id: `${seedKey}-${seq++}`, lane: 0, timeMs });
        }
        continue;
      }

      // 5K+S 轉盤音符（BLANK / SPACE 空白鍵）
      if (keyMode === '5k+s' && motif.scratch.includes(step)) {
        const scratchActive =
          isChorus || (step === 0 && m % 2 === 0) || (style === 'rave' && step === 12);
        if (scratchActive) {
          notes.push({
            id: `${seedKey}-${seq++}`,
            lane: 0,
            timeMs,
          });
        }
      }

      const rawLane = pattern[step];
      if (rawLane < 0) continue;

      // 依據星級調節 16 分細碎音符出現率
      if (step % 2 === 1 && level < 7 && !isChorus) continue;
      if (step % 2 === 1 && level < 5) continue;

      // 每 4 小節做小幅移位避免單調重複
      const shift = Math.floor(m / 4) % 2 === 1 ? 1 : 0;

      if (keyMode === '5k+s') {
        const lane = ((rawLane - 1 + shift) % 5) + 1;
        const makeLong = !isChorus && step === 0 && m % 4 === 3;
        notes.push({
          id: `${seedKey}-${seq++}`,
          lane,
          timeMs,
          endTimeMs: makeLong ? Math.round(timeMs + stepMs * 3.5) : undefined,
        });

        // 副歌重拍雙押和弦
        if (isChorus && level >= 7 && motif.chords.includes(step) && m % 2 === 0) {
          const chordLane = ((lane + 1) % 5) + 1;
          notes.push({
            id: `${seedKey}-${seq++}`,
            lane: chordLane,
            timeMs,
          });
        }
      } else {
        const lane = (rawLane - 1 + shift) % 4;
        const makeLong = !isChorus && step === 0 && m % 4 === 3;
        notes.push({
          id: `${seedKey}-${seq++}`,
          lane,
          timeMs,
          endTimeMs: makeLong ? Math.round(timeMs + stepMs * 3.5) : undefined,
        });

        if (isChorus && level >= 6 && step === 0 && m % 2 === 0) {
          notes.push({
            id: `${seedKey}-${seq++}`,
            lane: (lane + 2) % 4,
            timeMs,
          });
        }
      }
    }
  }

  // 排序、嚴格裁切至 playableEndMs 內並去除同軌重疊
  notes.sort((a, b) => a.timeMs - b.timeMs || a.lane - b.lane);
  const cleaned: ChartNote[] = [];
  for (const n of notes) {
    if (n.timeMs > playableEndMs) continue;
    let endTimeMs = n.endTimeMs;
    if (endTimeMs !== undefined && endTimeMs > playableEndMs) {
      endTimeMs = playableEndMs - n.timeMs >= 140 ? Math.round(playableEndMs) : undefined;
    }
    const prev = cleaned[cleaned.length - 1];
    if (prev && prev.lane === n.lane && Math.abs(prev.timeMs - n.timeMs) < 40) continue;
    cleaned.push({ ...n, endTimeMs });
  }
  return cleaned;
}

export function getFeaturedYouTubeCharts(savedOffsets?: Record<string, number>): PulseChart[] {
  const charts: PulseChart[] = [
    ...getCroatianRhapsodyCharts(savedOffsets),
    ...getFlowerDanceCharts(savedOffsets),
  ];
  for (const bp of FEATURED_YOUTUBE_TRACKS) {
    for (const keyMode of ['5k+s', '4k'] as KeyMode[]) {
      const realChart = getCrankyRealChart(bp.videoId, keyMode, savedOffsets);
      if (realChart) {
        charts.push(realChart);
        continue;
      }

      const id = `yt-${bp.videoId}-${keyMode}`;
      const lv = bp.levels[keyMode];
      const offsetMs = savedOffsets?.[id] ?? bp.defaultOffsetMs;
      charts.push({
        id,
        songGroupId: `yt-${bp.videoId}`,
        title: bp.title,
        subtitle: bp.subtitle,
        artist: bp.artist,
        genre: bp.genre,
        sourceType: 'youtube',
        keyMode,
        bpm: bp.bpm,
        durationMs: bp.durationMs,
        difficulty: lv.difficulty,
        level: lv.level,
        offsetMs,
        notes: buildRhythmicYouTubeNotes(
          id,
          bp.bpm,
          bp.durationMs,
          keyMode,
          bp.style,
          lv.level,
          offsetMs,
          bp.tailMarginMs
        ),
        bpmEvents: [{ timeMs: 0, bpm: bp.bpm, beat: 0 }],
        bgmEvents: [],
        bgaEvents: [],
        youtubeVideoId: bp.videoId,
        thumbnailUrl: `https://i.ytimg.com/vi/${bp.videoId}/hqdefault.jpg`,
        coverAccent: bp.coverAccent,
      });
    }
  }
  return charts;
}

/**
 * 從任意 YouTube 網址萃取出 11 碼 Video ID
 */
export function extractYouTubeVideoId(urlOrId: string): string | null {
  const trimmed = urlOrId.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed);
    if (u.hostname.includes('youtu.be')) {
      const id = u.pathname.replace(/^\//, '').slice(0, 11);
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    const v = u.searchParams.get('v');
    if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
    const embedMatch = /\/(?:embed|shorts)\/([a-zA-Z0-9_-]{11})/.exec(u.pathname);
    if (embedMatch) return embedMatch[1];
  } catch {
    // fallback regex
    const m = /(?:v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/.exec(trimmed);
    if (m) return m[1];
  }
  return null;
}

export function createCustomYouTubeChart(params: {
  videoId: string;
  title: string;
  artist?: string;
  bpm: number;
  durationSec?: number;
  keyMode: KeyMode;
  difficulty: DifficultyName;
}): PulseChart {
  const levelMap: Record<DifficultyName, number> = {
    EASY: 4,
    NORMAL: 6,
    HARD: 8,
    ANOTHER: 10,
    MASTER: 12,
  };
  const level = levelMap[params.difficulty];
  const durationMs = Math.round((params.durationSec ?? 150) * 1000);
  const id = `yt-custom-${params.videoId}-${params.keyMode}-${Date.now()}`;
  const style: YouTubeTrackBlueprint['style'] =
    params.bpm >= 165
      ? 'trance-pop'
      : params.bpm >= 150
      ? 'rave'
      : params.bpm >= 135
      ? 'dutch-trance'
      : 'latin-disco';

  return {
    id,
    songGroupId: `yt-${params.videoId}`,
    title: params.title,
    artist: params.artist || 'YOUTUBE MV',
    genre: 'YOUTUBE',
    sourceType: 'youtube',
    keyMode: params.keyMode,
    bpm: params.bpm,
    durationMs,
    difficulty: params.difficulty,
    level,
    offsetMs: 1000,
    notes: buildRhythmicYouTubeNotes(
      id,
      params.bpm,
      durationMs,
      params.keyMode,
      style,
      level,
      1000,
      3500
    ),
    bpmEvents: [{ timeMs: 0, bpm: params.bpm, beat: 0 }],
    bgmEvents: [],
    bgaEvents: [],
    youtubeVideoId: params.videoId,
    thumbnailUrl: `https://i.ytimg.com/vi/${params.videoId}/hqdefault.jpg`,
    coverAccent: '#ef4444',
  };
}
