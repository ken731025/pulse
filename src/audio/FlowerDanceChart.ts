import type { ChartNote, DifficultyName, KeyMode, PulseChart } from '../types/chart';
import { getFlowerDanceMasterChart } from './FlowerDanceMasterChart';

const FLOWER_DANCE_VIDEO_ID = '3ZIFNKYQj7g';
const FLOWER_DANCE_BPM = 100;
const FLOWER_DANCE_DURATION_MS = 264_000; // 4:24 官方專輯完整版
/**
 * 0:00 ~ 0:26.4 為電影太空對話取樣 ("They serve the purpose... maybe we can make a deal.")
 * 第一顆招牌鋼琴音於影片 26,400ms 左右落下
 */
export const FLOWER_DANCE_PIANO_START_MS = 26_400;

/**
 * 依據 DJ OKAWARI - Flower Dance (100 BPM / 4:24) 真實鋼琴旋律重編：
 * - 嚴格遵循「低音偏左、高音偏右」的鋼琴手型（像 Deemo / Cytus 彈鋼琴手感）
 * - 0:00 ~ 0:26.4：太空對話完全留白（遊戲畫面自動顯示 PIANO INCOMING 倒數）
 * - Bars 0~7   (0:26.4 ~ 0:45.6)：招牌 8 分音符中心音擺盪鋼琴動機 (E-D-A-D-E-D-A-D) + 第 8 小節共振和弦
 * - Bars 8~23  (0:45.6 ~ 1:24.0)：主旋律 A + 輕爵士鼓點（右手鋼琴旋律線＋左手低音長押）
 * - Bars 24~39 (1:24.0 ~ 2:02.4)：主旋律 B 招牌高音震盪 (A-E-D-E / A-E-C#-E) + 弦樂長音對位
 * - Bars 40~47 (2:02.4 ~ 2:21.6)：中段靜謐純鋼琴獨白 Break
 * - Bars 48~79 (2:21.6 ~ 3:38.4)：全曲高潮華麗鋼琴瀑布與雙手和弦對位
 * - Bars 80~92 (3:38.4 ~ 4:09.6)：尾聲柔和鋼琴漸弱收尾，留 14.4 秒純淨淡出餘韻
 */
export function buildFlowerDanceNotes(
  keyMode: KeyMode,
  tier: 'normal' | 'hard' | 'another'
): ChartNote[] {
  const beatMs = 60_000 / FLOWER_DANCE_BPM; // 600ms
  const stepMs = beatMs / 4; // 150ms (16分音符)
  const measureMs = beatMs * 4; // 2400ms
  const maxPlayableMs = 250_000; // 4:10 強制收尾，確保最後 14 秒淡出不落空音符

  const notes: ChartNote[] = [];
  let seq = 0;

  // 音高 0(低音) ~ 3/4(高音) 嚴格由左至右對映軌道；5k+s 鋼琴使用 1..5，轉盤為 0
  const pitchToLane = (pitch: number): number => {
    if (keyMode === '5k+s') {
      const clamped = Math.max(0, Math.min(4, pitch));
      return clamped + 1;
    }
    // 4K 映射到 0..3，保持音高相對高低（0=最低、3=最高）
    const mapped = Math.round((Math.max(0, Math.min(4, pitch)) / 4) * 3);
    return Math.max(0, Math.min(3, mapped));
  };

  const pushPiano = (
    bar: number,
    step: number,
    pitch: number,
    holdSteps = 0
  ) => {
    const timeMs = Math.round(FLOWER_DANCE_PIANO_START_MS + bar * measureMs + step * stepMs);
    if (timeMs > maxPlayableMs) return;

    let endTimeMs: number | undefined;
    if (holdSteps > 0) {
      const rawEnd = Math.round(timeMs + holdSteps * stepMs);
      endTimeMs = Math.min(maxPlayableMs, rawEnd);
      if (endTimeMs - timeMs < 150) endTimeMs = undefined;
    }

    notes.push({
      id: `fd-${keyMode}-${tier}-${seq++}`,
      lane: pitchToLane(pitch),
      timeMs,
      endTimeMs,
    });
  };

  const pushScratch = (bar: number, step: number) => {
    if (keyMode !== '5k+s') return;
    const timeMs = Math.round(FLOWER_DANCE_PIANO_START_MS + bar * measureMs + step * stepMs);
    if (timeMs > maxPlayableMs) return;
    notes.push({
      id: `fd-scr-${tier}-${seq++}`,
      lane: 0,
      timeMs,
    });
  };

  // === 真實 Flower Dance 鋼琴樂句庫（數值 0~4 代表鋼琴音高由低到高，-1 為休止） ===

  // 1. Intro 招牌中心音擺盪 8 分動機（對應原譜 E5-D5-A5-D5-E5-D5-A4-D5 輪廓）
  const introPivotPhrase = [
    [2, -1, 1, -1, 4, -1, 1, -1, 2, -1, 1, -1, 0, -1, 1, -1],
    [2, -1, 1, -1, 4, -1, 3, -1, 2, -1, 1, -1, 0, -1, 2, -1],
    [3, -1, 2, -1, 4, -1, 2, -1, 3, -1, 1, -1, 0, -1, 1, -1],
    [2, -1, 3, -1, 4, -1, 3, -1, 2, -1, 1, -1, 0, -1, -1, -1],
  ];

  // 2. Main Theme A（經典右手抒情鋼琴旋律＋輕巧 16 分裝飾過門）
  const themeAMelody = [
    [1, -1, 2, -1, 4, -1, 3, 2, 1, -1, 2, -1, 3, -1, 2, -1],
    [4, -1, 3, -1, 2, -1, 1, 2, 0, -1, 1, -1, 2, -1, -1, -1],
    [0, -1, 2, -1, 3, -1, 4, 3, 2, -1, 1, -1, 2, -1, 0, -1],
    [1, -1, 2, 3, 4, -1, 3, -1, 2, -1, 1, -1, 0, -1, -1, -1],
  ];

  // 3. Theme B（招牌高音來回震盪：A5-E6-D6-E6 -> A5-E6-C#6-E6）
  const themeBRocking = [
    [1, -1, 4, -1, 3, -1, 4, -1, 1, -1, 4, -1, 2, -1, 4, -1],
    [1, -1, 4, 3, 2, -1, 3, 4, 2, -1, 1, -1, 0, -1, 1, -1],
    [0, -1, 3, -1, 4, -1, 3, -1, 2, -1, 4, -1, 3, -1, 2, -1],
    [1, 2, 3, 4, 3, -1, 2, -1, 1, -1, 0, -1, 2, -1, -1, -1],
  ];

  // 4. Climax 高潮華麗 16 分鋼琴流水琶音（低->高->折返瀑布）
  const climaxPianoRun = [
    [0, 1, 2, 3, 4, 3, 2, 1, 0, 2, 3, 4, 3, 2, 1, 2],
    [1, 3, 4, 3, 2, 4, 3, 2, 1, 2, 3, 4, 2, 1, 0, 1],
    [0, 1, 3, 4, 3, 2, 4, 3, 1, 2, 3, 2, 0, 1, 2, 3],
    [4, 3, 2, 1, 2, 3, 4, 2, 3, 2, 1, 0, 1, 2, 3, 4],
  ];

  // 共 93 小節（從 0:26.4 到 4:09.6）
  for (let bar = 0; bar <= 92; bar++) {
    const pIdx = bar % 4;

    // === 段落 1：Bars 0~7 (0:26.4 ~ 0:45.6) 招牌鋼琴獨奏引子 ===
    if (bar <= 7) {
      if (bar === 7) {
        // 第 8 小節：原曲經典共振鋼琴和弦收束，準備進鼓
        pushPiano(bar, 0, 0, 8);
        pushPiano(bar, 0, 4, 8);
        if (tier !== 'normal') {
          pushPiano(bar, 10, 2);
          pushPiano(bar, 12, 3);
          pushPiano(bar, 14, 4);
        }
        if (keyMode === '5k+s') pushScratch(bar, 14);
        continue;
      }

      const row = introPivotPhrase[pIdx];
      for (let s = 0; s < 16; s++) {
        const p = row[s];
        if (p < 0) continue;
        // Normal：精選 4 分骨幹與亮眼高音；Hard/Another：完整 8 分擺盪鋼琴
        if (tier === 'normal' && s % 4 !== 0 && p !== 4) continue;
        pushPiano(bar, s, p);
      }
      continue;
    }

    // === 段落 2：Bars 8~23 (0:45.6 ~ 1:24.0) 主旋律 A（鋼琴為主、重拍輕點鼓韻） ===
    if (bar >= 8 && bar <= 23) {
      const row = themeAMelody[pIdx];
      for (let s = 0; s < 16; s++) {
        const p = row[s];
        if (p < 0) continue;
        if (tier === 'normal' && s % 2 === 1) continue;
        // 拍頭低音給短長押模擬鋼琴延音踏板
        const hold = s === 0 && pIdx === 3 ? 3 : 0;
        pushPiano(bar, s, p, hold);
        // Another 在小節首拍加右手八度鋼琴雙音
        if (tier === 'another' && s === 0 && bar % 2 === 0) {
          pushPiano(bar, s, p <= 1 ? 4 : 0);
        }
      }
      // 5K+S 僅在小節過門輕柔點綴 DJ 轉盤，不搶鋼琴主角
      if (keyMode === '5k+s' && pIdx === 3) {
        pushScratch(bar, 14);
      }
      continue;
    }

    // === 段落 3：Bars 24~39 (1:24.0 ~ 2:02.4) 主旋律 B（高音震盪＋左手長押對位） ===
    if (bar >= 24 && bar <= 39) {
      const row = themeBRocking[pIdx];
      // 左手低音弦樂長押（只佔最左軌 0，右手旋律在 1..4 自由彈奏絕不打架）
      const useLeftHold = bar % 2 === 0 && (tier !== 'normal' || pIdx === 0);
      if (useLeftHold) {
        pushPiano(bar, 0, 0, 6);
      }

      for (let s = 0; s < 16; s++) {
        const p = row[s];
        if (p < 0) continue;
        if (tier === 'normal' && s % 2 === 1) continue;
        if (useLeftHold && s <= 6 && p === 0) continue;
        pushPiano(bar, s, p);
      }

      if (keyMode === '5k+s' && bar % 4 === 3) {
        pushScratch(bar, 12);
      }
      continue;
    }

    // === 段落 4：Bars 40~47 (2:02.4 ~ 2:21.6) 中段靜謐鋼琴獨白 Break ===
    if (bar >= 40 && bar <= 47) {
      pushPiano(bar, 0, pIdx, 5);
      pushPiano(bar, 6, Math.min(4, pIdx + 1));
      pushPiano(bar, 8, Math.max(0, 4 - pIdx), 4);
      if (tier !== 'normal') {
        pushPiano(bar, 14, (pIdx + 2) % 5);
      }
      if (bar === 47 && keyMode === '5k+s') {
        pushScratch(bar, 14);
      }
      continue;
    }

    // === 段落 5：Bars 48~79 (2:21.6 ~ 3:38.4) 全曲最高潮（鋼琴瀑布＋和弦大爆發） ===
    if (bar >= 48 && bar <= 79) {
      const isWaterfallBar =
        tier === 'another'
          ? bar >= 52
          : tier === 'hard'
          ? bar >= 56 && bar % 2 === 0
          : false;
      const row = isWaterfallBar ? climaxPianoRun[pIdx] : themeBRocking[pIdx];

      for (let s = 0; s < 16; s++) {
        const p = row[s];
        if (p < 0) continue;

        if (tier === 'normal') {
          if (s % 2 === 1) continue;
          pushPiano(bar, s, p);
          if (s === 0 && bar % 2 === 0) {
            pushPiano(bar, s, p <= 1 ? 4 : 0);
          }
        } else if (tier === 'hard') {
          // 保留流暢 16 分短裝飾音，手型優雅不僵硬
          if (isWaterfallBar && s % 4 === 3 && pIdx !== 3) continue;
          pushPiano(bar, s, p);
          if (s === 0 && bar % 2 === 0) {
            pushPiano(bar, s, p <= 1 ? 4 : 0);
          }
        } else {
          // Another ★9：完整華麗鋼琴 16 分瀑布＋雙手和弦
          pushPiano(bar, s, p);
          if ((s === 0 || (s === 8 && pIdx === 3)) && bar % 2 === 0) {
            pushPiano(bar, s, p <= 1 ? 4 : 0);
          }
        }
      }

      if (keyMode === '5k+s' && (pIdx === 1 || pIdx === 3)) {
        pushScratch(bar, pIdx === 3 ? 14 : 0);
      }
      continue;
    }

    // === 段落 6：Bars 80~91 (3:38.4 ~ 4:07.2) 尾聲鋼琴柔和收斂 ===
    if (bar >= 80 && bar <= 91) {
      const row = introPivotPhrase[pIdx];
      for (let s = 0; s < 16; s++) {
        const p = row[s];
        if (p < 0) continue;
        if (bar >= 86 && s % 4 !== 0) continue;
        if (tier === 'normal' && s % 4 !== 0) continue;
        const hold = bar >= 88 && s === 0 ? 4 : 0;
        pushPiano(bar, s, p, hold);
      }
      continue;
    }

    // === 段落 7：Bar 92 (4:07.2 ~ 4:09.6) 雙手鋼琴溫柔終止和弦長押 ===
    if (bar === 92) {
      pushPiano(bar, 0, 0, 12);
      pushPiano(bar, 0, 4, 12);
    }
  }

  // 排序與同軌防重疊保護
  notes.sort((a, b) => a.timeMs - b.timeMs || a.lane - b.lane);
  const cleaned: ChartNote[] = [];
  for (const n of notes) {
    const prev = cleaned[cleaned.length - 1];
    if (prev && prev.lane === n.lane && Math.abs(prev.timeMs - n.timeMs) < 55) continue;
    cleaned.push(n);
  }
  return cleaned;
}

export function getFlowerDanceCharts(savedOffsets?: Record<string, number>): PulseChart[] {
  const specs: {
    idSuffix: string;
    keyMode: KeyMode;
    tier: 'normal' | 'hard' | 'another';
    difficulty: DifficultyName;
    level: number;
    subtitle: string;
  }[] = [
    {
      idSuffix: '4k-normal',
      keyMode: '4k',
      tier: 'normal',
      difficulty: 'NORMAL',
      level: 5,
      subtitle: 'PIANO MELODY // 0:26 鋼琴主旋律',
    },
    {
      idSuffix: '5ks-hard',
      keyMode: '5k+s',
      tier: 'hard',
      difficulty: 'HARD',
      level: 7,
      subtitle: 'PIANO + JAZZ SCRATCH // 手編譜',
    },
    {
      idSuffix: '4k-another',
      keyMode: '4k',
      tier: 'another',
      difficulty: 'ANOTHER',
      level: 9,
      subtitle: 'KALEIDOSCOPE PIANO // 16分鋼琴瀑布',
    },
  ];

  return [
    ...specs.map((sp) => {
      const id = `yt-${FLOWER_DANCE_VIDEO_ID}-${sp.idSuffix}`;
      return {
        id,
        songGroupId: `yt-${FLOWER_DANCE_VIDEO_ID}`,
        title: 'Flower Dance',
        subtitle: sp.subtitle,
        artist: 'DJ OKAWARI',
        genre: 'JAZZ HIP-HOP / PIANO',
        sourceType: 'youtube' as const,
        keyMode: sp.keyMode,
        bpm: FLOWER_DANCE_BPM,
        durationMs: FLOWER_DANCE_DURATION_MS,
        difficulty: sp.difficulty,
        level: sp.level,
        offsetMs: savedOffsets?.[id] ?? 0,
        notes: buildFlowerDanceNotes(sp.keyMode, sp.tier),
        bpmEvents: [{ timeMs: 0, bpm: FLOWER_DANCE_BPM, beat: 0 }],
        bgmEvents: [],
        bgaEvents: [],
        youtubeVideoId: FLOWER_DANCE_VIDEO_ID,
        thumbnailUrl: `https://i.ytimg.com/vi/${FLOWER_DANCE_VIDEO_ID}/hqdefault.jpg`,
        coverAccent: '#f472b6',
      };
    }),
    getFlowerDanceMasterChart(savedOffsets),
  ];
}
