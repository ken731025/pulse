import type { ChartNote, DifficultyName, KeyMode, PulseChart } from '../types/chart';

const FLOWER_DANCE_VIDEO_ID = '3ZIFNKYQj7g';
const FLOWER_DANCE_BPM = 100;
const FLOWER_DANCE_DURATION_MS = 264_000; // 4:24 官方專輯完整版
const FLOWER_DANCE_DEFAULT_OFFSET_MS = 400;

/**
 * 依據 DJ OKAWARI - Flower Dance (100 BPM / 4:24) 的真實段落編排手工編譜：
 * - M00~M06 (0:00~0:16.8): 電影太空對話取樣，寧靜留白不落雜亂音符
 * - M07~M08 (0:16.8~0:21.6): 優雅鋼琴長押導引進場
 * - M09~M16 (0:21.6~0:40.8): 標誌性鋼琴主旋律獨奏（流暢音高階梯）
 * - M17~M32 (0:40.8~1:19.2): Jazz Hip-Hop 鼓組進場 + DJ 轉盤韻律
 * - M33~M48 (1:19.2~1:57.6): 弦樂層疊 + 左手長押右手鋼琴對位
 * - M49~M56 (1:57.6~2:16.8): 中段抒情鋼琴獨白 Break
 * - M57~M88 (2:16.8~3:33.6): 全曲最高潮（華麗 16 分鋼琴瀑布、雙押和弦、轉盤切分）
 * - M89~M102 (3:33.6~4:07.2): 尾聲回韻柔和收斂
 * - M103~M110 (4:07.2~4:24.0): 最後長押優雅收尾，留 15 秒純淨淡出餘韻
 */
export function buildFlowerDanceNotes(
  keyMode: KeyMode,
  tier: 'normal' | 'hard' | 'another'
): ChartNote[] {
  const beatMs = 60_000 / FLOWER_DANCE_BPM; // 600ms
  const stepMs = beatMs / 4; // 150ms (16分音符)
  const measureMs = beatMs * 4; // 2400ms
  const maxPlayableMs = 249_500; // 4:09.5 結束所有音符，留足片尾淡出時間

  const notes: ChartNote[] = [];
  let seq = 0;

  const pushNote = (
    measure: number,
    step: number,
    lane: number,
    holdSteps = 0
  ) => {
    const timeMs = Math.round(measure * measureMs + step * stepMs);
    if (timeMs > maxPlayableMs) return;

    let endTimeMs: number | undefined;
    if (holdSteps > 0) {
      const rawEnd = Math.round(timeMs + holdSteps * stepMs);
      endTimeMs = Math.min(maxPlayableMs, rawEnd);
      if (endTimeMs - timeMs < 150) endTimeMs = undefined;
    }

    notes.push({
      id: `fd-${keyMode}-${tier}-${seq++}`,
      lane,
      timeMs,
      endTimeMs,
    });
  };

  // 將 0..3 抽象鋼琴音高映射到對應模式的真實鍵盤軌道（5k+s 避開 0 轉盤、映射到 1..5）
  const mapPiano = (pitch0to4: number): number => {
    if (keyMode === '5k+s') {
      return (Math.abs(pitch0to4) % 5) + 1;
    }
    return Math.abs(pitch0to4) % 4;
  };

  // Flower Dance 標誌性 4 小節鋼琴樂句動機（數字為相對音高 0..4，-1 為休止）
  // 表現經典的高低跳躍與優雅流水 arpeggio 感
  const motifGentle = [
    [0, -1, 2, -1, 3, -1, 2, -1, 1, -1, 2, -1, 3, -1, -1, -1],
    [4, -1, 3, -1, 2, -1, 1, -1, 0, -1, 1, -1, 2, -1, -1, -1],
    [1, -1, 3, -1, 4, -1, 3, -1, 2, -1, 1, -1, 0, -1, -1, -1],
    [2, -1, 1, -1, 0, -1, 2, -1, 3, -1, -1, -1, 1, -1, -1, -1],
  ];

  const motifGroove = [
    [0, -1, 2, 3, -1, 2, 4, -1, 3, -1, 2, 1, -1, 2, 3, -1],
    [4, -1, 3, 2, -1, 1, 0, -1, 1, -1, 2, 3, -1, 4, 2, -1],
    [1, -1, 2, 4, -1, 3, 2, -1, 0, -1, 1, 3, -1, 2, 1, -1],
    [2, -1, 3, 1, -1, 0, 2, -1, 4, 3, 2, -1, 1, -1, 0, -1],
  ];

  const motifClimax = [
    [0, 1, 2, 3, 4, 3, 2, 1, 0, 2, 3, 4, 3, 2, 1, 2],
    [4, 3, 2, 1, 0, 1, 2, 3, 4, 2, 1, 0, 1, 2, 3, 4],
    [1, 2, 3, 4, 2, 3, 4, 3, 2, 1, 0, 2, 3, 1, 2, 0],
    [0, 2, 4, 3, 1, 3, 4, 2, 0, 1, 3, 4, 3, 2, 1, 0],
  ];

  for (let m = 0; m <= 103; m++) {
    const phraseIdx = m % 4;

    // 1. M00~M06: 電影開場太空對話，完整保留沉浸感不亂落音符
    if (m < 7) continue;

    // 2. M07~M08: 輕柔長押引導進場
    if (m === 7 || m === 8) {
      pushNote(m, 0, mapPiano(m === 7 ? 0 : 2), 6);
      pushNote(m, 8, mapPiano(m === 7 ? 3 : 1), 6);
      if (tier !== 'normal') {
        pushNote(m, 14, mapPiano(m === 7 ? 2 : 3));
      }
      continue;
    }

    // 3. M09~M16: 鋼琴主題獨奏 Intro
    if (m >= 9 && m <= 16) {
      const row = motifGentle[phraseIdx];
      for (let s = 0; s < 16; s++) {
        const p = row[s];
        if (p < 0) continue;
        // Normal 模式保留 4 分與優雅 8 分；Hard/Another 完整演奏
        if (tier === 'normal' && s % 4 !== 0 && s !== 6 && s !== 10) continue;
        const hold = s === 0 && m % 2 === 1 ? 3 : 0;
        pushNote(m, s, mapPiano(p), hold);
      }
      if (keyMode === '5k+s' && m === 16 && tier !== 'normal') {
        // 第 16 小節尾聲轉盤預告進鼓！
        pushNote(m, 12, 0);
        pushNote(m, 14, 0);
      }
      continue;
    }

    // 4. M17~M32: Jazz Hip-Hop 鼓組正式進場（Main Groove A）
    if (m >= 17 && m <= 32) {
      const row = tier === 'normal' ? motifGentle[phraseIdx] : motifGroove[phraseIdx];
      for (let s = 0; s < 16; s++) {
        const p = row[s];
        if (p >= 0) {
          if (tier === 'normal' && s % 2 === 1) continue;
          pushNote(m, s, mapPiano(p));
        }
        // 副拍和弦點綴（Another / Hard）
        if (tier === 'another' && (s === 0 || s === 8) && p >= 0) {
          pushNote(m, s, mapPiano(p + 2));
        }
      }
      // 5K+S 招牌 DJ 爵士搓盤（反拍切分與小節過門）
      if (keyMode === '5k+s') {
        if (m % 2 === 1) pushNote(m, 0, 0);
        if (m % 2 === 0) pushNote(m, 10, 0);
        if (phraseIdx === 3) pushNote(m, 14, 0);
      }
      continue;
    }

    // 5. M33~M48: 弦樂加入 + 左手長押／右手鋼琴旋律對位（Section B）
    if (m >= 33 && m <= 48) {
      const row = motifGroove[phraseIdx];
      // 每 2 小節開頭用一個優美長押代表弦樂長音，同時右手繼續彈鋼琴！
      const holdLane = m % 2 === 1 ? mapPiano(0) : mapPiano(keyMode === '5k+s' ? 4 : 3);
      if (tier !== 'normal' || m % 4 === 1) {
        pushNote(m, 0, holdLane, 6);
      }

      for (let s = 0; s < 16; s++) {
        const p = row[s];
        if (p < 0) continue;
        if (tier === 'normal' && s % 2 === 1) continue;
        const lane = mapPiano(p);
        // 避免與正在按住的弦樂長押同軌衝突
        if (s <= 6 && lane === holdLane && (tier !== 'normal' || m % 4 === 1)) {
          continue;
        }
        pushNote(m, s, lane);
      }

      if (keyMode === '5k+s' && (m % 2 === 0 || phraseIdx === 3)) {
        pushNote(m, 12, 0);
      }
      continue;
    }

    // 6. M49~M56: 中段靜謐鋼琴獨白 Break
    if (m >= 49 && m <= 56) {
      pushNote(m, 0, mapPiano(phraseIdx), 5);
      pushNote(m, 8, mapPiano(phraseIdx + 2), 4);
      if (tier !== 'normal') {
        pushNote(m, 6, mapPiano(phraseIdx + 1));
        pushNote(m, 14, mapPiano(phraseIdx + 3));
      }
      if (m === 56 && keyMode === '5k+s') {
        // 過門轉盤拉進全曲最高潮！
        pushNote(m, 12, 0);
        pushNote(m, 14, 0);
      }
      continue;
    }

    // 7. M57~M88: 全曲最高潮（Climax — 華麗鋼琴瀑布與爵士律動大爆發）
    if (m >= 57 && m <= 88) {
      const useWaterfall =
        tier === 'another' || (tier === 'hard' && m >= 65 && m % 2 === 0);
      const row = useWaterfall ? motifClimax[phraseIdx] : motifGroove[phraseIdx];

      for (let s = 0; s < 16; s++) {
        const p = row[s];
        if (p < 0) continue;

        if (tier === 'normal') {
          if (s % 2 === 1) continue;
          pushNote(m, s, mapPiano(p));
          if (s === 0 && m % 2 === 1) {
            pushNote(m, s, mapPiano(p + 2));
          }
        } else if (tier === 'hard') {
          // 保留流暢 16 分小連段但不致過度密集
          if (useWaterfall && s % 4 === 3 && m % 4 !== 3) continue;
          pushNote(m, s, mapPiano(p));
          if (s === 0 || (s === 8 && phraseIdx % 2 === 1)) {
            pushNote(m, s, mapPiano(p + 2));
          }
        } else {
          // Another ★9：完整華麗鋼琴瀑布 + 強拍雙押
          pushNote(m, s, mapPiano(p));
          if ((s === 0 || s === 8) && m % 2 === 1) {
            pushNote(m, s, mapPiano(p + 2));
          }
        }
      }

      if (keyMode === '5k+s') {
        if (m % 2 === 1) pushNote(m, 0, 0);
        if (phraseIdx === 1 || phraseIdx === 3) pushNote(m, 8, 0);
        if (phraseIdx === 3) pushNote(m, 14, 0);
      }
      continue;
    }

    // 8. M89~M102: 尾聲柔和回韻收斂
    if (m >= 89 && m <= 102) {
      const row = motifGentle[phraseIdx];
      for (let s = 0; s < 16; s++) {
        const p = row[s];
        if (p < 0) continue;
        if (m >= 97 && s % 4 !== 0) continue; // 最後幾小節越來越輕柔
        if (tier === 'normal' && s % 4 !== 0) continue;
        pushNote(m, s, mapPiano(p), s === 0 && m >= 97 ? 4 : 0);
      }
      if (keyMode === '5k+s' && m === 96) {
        pushNote(m, 12, 0);
      }
      continue;
    }

    // 9. M103 (約 4:07.2 ~ 4:09.5): 全曲最後一組雙手鋼琴收尾和弦長押
    if (m === 103) {
      pushNote(m, 0, mapPiano(0), 10);
      pushNote(m, 0, mapPiano(keyMode === '5k+s' ? 4 : 3), 10);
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
      subtitle: 'PIANO GROOVE // 專屬手編譜',
    },
    {
      idSuffix: '5ks-hard',
      keyMode: '5k+s',
      tier: 'hard',
      difficulty: 'HARD',
      level: 7,
      subtitle: 'JAZZ TURNTABLE // 專屬手編譜',
    },
    {
      idSuffix: '4k-another',
      keyMode: '4k',
      tier: 'another',
      difficulty: 'ANOTHER',
      level: 9,
      subtitle: 'KALEIDOSCOPE PIANO // 高難手編譜',
    },
  ];

  return specs.map((sp) => {
    const id = `yt-${FLOWER_DANCE_VIDEO_ID}-${sp.idSuffix}`;
    return {
      id,
      songGroupId: `yt-${FLOWER_DANCE_VIDEO_ID}`,
      title: 'Flower Dance',
      subtitle: sp.subtitle,
      artist: 'DJ OKAWARI',
      genre: 'JAZZ HIP-HOP / PIANO',
      sourceType: 'youtube',
      keyMode: sp.keyMode,
      bpm: FLOWER_DANCE_BPM,
      durationMs: FLOWER_DANCE_DURATION_MS,
      difficulty: sp.difficulty,
      level: sp.level,
      offsetMs: savedOffsets?.[id] ?? FLOWER_DANCE_DEFAULT_OFFSET_MS,
      notes: buildFlowerDanceNotes(sp.keyMode, sp.tier),
      bpmEvents: [{ timeMs: 0, bpm: FLOWER_DANCE_BPM, beat: 0 }],
      bgmEvents: [],
      bgaEvents: [],
      youtubeVideoId: FLOWER_DANCE_VIDEO_ID,
      thumbnailUrl: `https://i.ytimg.com/vi/${FLOWER_DANCE_VIDEO_ID}/hqdefault.jpg`,
      coverAccent: '#f472b6',
    };
  });
}
