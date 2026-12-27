import { describe, expect, it } from 'vitest';
import { DEFAULT_KEY_BINDINGS_FLAT } from '../../types/game';
import {
  extractYouTubeVideoId,
  FEATURED_YOUTUBE_TRACKS,
  getFeaturedYouTubeCharts,
} from '../YouTubeTracks';

describe('YouTubeTracks & Space Scratch Key', () => {
  it('預設 5K+S 轉盤鍵已改為空白鍵 (Space)', () => {
    expect(DEFAULT_KEY_BINDINGS_FLAT['5k+s'].lanes[0]).toBe('Space');
    expect(DEFAULT_KEY_BINDINGS_FLAT['5k+s'].lanes.slice(1)).toEqual([
      'KeyS',
      'KeyD',
      'KeyF',
      'KeyJ',
      'KeyK',
    ]);
  });

  it('正確收錄 Croatian Rhapsody (3張4K譜)、Flower Dance (4張譜含 MASTER 4K) 與 4 首 cranky BM98 曲目 (共 15 張譜面)', () => {
    expect(FEATURED_YOUTUBE_TRACKS).toHaveLength(4);
    const charts = getFeaturedYouTubeCharts();
    expect(charts).toHaveLength(15);

    const ids = new Set(charts.map((c) => c.youtubeVideoId));
    expect(ids.has('o3kuoEMyJGI')).toBe(true);
    expect(ids.has('3ZIFNKYQj7g')).toBe(true);
    expect(ids.has('p1bRqiIX1uE')).toBe(true);
    expect(ids.has('CnrBaPQIoLA')).toBe(true);
    expect(ids.has('UUfakd1HyK0')).toBe(true);
    expect(ids.has('0EljVSI2Y94')).toBe(true);

    // 驗證 Croatian Rhapsody 三個難度全數為 4K、對準真實起音 2.92s、密度嚴格遞增且滿足 NORMAL ⊂ HARD ⊂ ANOTHER
    const crCharts = charts.filter((c) => c.youtubeVideoId === 'o3kuoEMyJGI');
    expect(crCharts).toHaveLength(3);
    expect(crCharts.map((c) => c.difficulty)).toEqual(['NORMAL', 'HARD', 'ANOTHER']);
    for (const cr of crCharts) {
      expect(cr.keyMode).toBe('4k');
      expect(cr.bpm).toBe(96);
      expect(cr.notes[0].timeMs).toBe(2_920);
    }
    expect(crCharts[0].notes.length).toBeLessThan(crCharts[1].notes.length);
    expect(crCharts[1].notes.length).toBeLessThan(crCharts[2].notes.length);

    const normalTimes = new Set(crCharts[0].notes.map((n) => n.timeMs));
    const hardTimes = new Set(crCharts[1].notes.map((n) => n.timeMs));
    const anotherTimes = new Set(crCharts[2].notes.map((n) => n.timeMs));
    for (const t of normalTimes) {
      expect(hardTimes.has(t)).toBe(true);
    }
    for (const t of hardTimes) {
      expect(anotherTimes.has(t)).toBe(true);
    }

    // 驗證 Flower Dance 前 26 秒太空對話留白、四難度遞增密度與全新 MASTER 4K 神譜結構
    const fdCharts = charts.filter((c) => c.youtubeVideoId === '3ZIFNKYQj7g');
    expect(fdCharts).toHaveLength(4);
    expect(fdCharts.map((c) => c.difficulty)).toEqual(['NORMAL', 'HARD', 'ANOTHER', 'MASTER']);
    for (const fd of fdCharts) {
      expect(fd.notes[0].timeMs).toBeGreaterThanOrEqual(26_000);
    }
    expect(fdCharts[0].notes.length).toBeLessThan(fdCharts[1].notes.length);
    expect(fdCharts[1].notes.length).toBeLessThan(fdCharts[2].notes.length);
    expect(fdCharts[2].notes.length).toBeLessThan(fdCharts[3].notes.length);

    const fdMaster = fdCharts[3];
    expect(fdMaster.keyMode).toBe('4k');
    expect(fdMaster.level).toBe(12);
    expect(fdMaster.notes[0].timeMs).toBe(26_465);
    // 確認包含長押 (Anchor LN / 句尾延音) 與雙押和弦 (Jump/Hand)
    const masterLns = fdMaster.notes.filter((n) => n.endTimeMs !== undefined);
    expect(masterLns.length).toBeGreaterThanOrEqual(40);
    const timeBuckets = new Map<number, number>();
    for (const n of fdMaster.notes) {
      timeBuckets.set(n.timeMs, (timeBuckets.get(n.timeMs) ?? 0) + 1);
    }
    const multiHits = [...timeBuckets.values()].filter((cnt) => cnt >= 2).length;
    expect(multiHits).toBeGreaterThanOrEqual(120);

    for (const c of charts) {
      expect(c.notes.length).toBeGreaterThan(100);
      const maxLane = c.keyMode === '5k+s' ? 5 : 3;
      const maxAllowedVideoMs = c.durationMs - 4000;
      for (const n of c.notes) {
        expect(n.lane).toBeGreaterThanOrEqual(0);
        expect(n.lane).toBeLessThanOrEqual(maxLane);
        // 所有音符加上 offset 後皆嚴格落於音樂實際結束（留 4 秒以上淡出緩衝）之前
        expect(n.timeMs + c.offsetMs).toBeLessThanOrEqual(maxAllowedVideoMs);
        if (n.endTimeMs !== undefined) {
          expect(n.endTimeMs + c.offsetMs).toBeLessThanOrEqual(maxAllowedVideoMs);
        }
      }
    }
  });

  it('Flower Dance 四個難度皆由 26,465ms 起音且時間點嚴格滿足 NORMAL ⊂ HARD ⊂ ANOTHER ⊂ MASTER', () => {
    const charts = getFeaturedYouTubeCharts();
    const fdCharts = charts.filter((c) => c.youtubeVideoId === '3ZIFNKYQj7g');
    expect(fdCharts).toHaveLength(4);
    expect(fdCharts.map((c) => c.difficulty)).toEqual(['NORMAL', 'HARD', 'ANOTHER', 'MASTER']);

    for (const fd of fdCharts) {
      expect(fd.notes[0].timeMs).toBe(26_465);
    }

    const [normalTimes, hardTimes, anotherTimes, masterTimes] = fdCharts.map(
      (c) => new Set(c.notes.map((n) => n.timeMs))
    );

    expect(normalTimes.size).toBeLessThan(hardTimes.size);
    expect(hardTimes.size).toBeLessThan(anotherTimes.size);
    expect(anotherTimes.size).toBeLessThan(masterTimes.size);

    for (const t of normalTimes) {
      expect(hardTimes.has(t)).toBe(true);
    }
    for (const t of hardTimes) {
      expect(anotherTimes.has(t)).toBe(true);
    }
    for (const t of anotherTimes) {
      expect(masterTimes.has(t)).toBe(true);
    }
  });

  it('4 首 cranky BM98 曲目的 8 張譜面均無同軌 < 65ms 重疊、5K+S 轉盤數量合理且所有音符落於片尾 4 秒前', () => {
    const crankyVideoIds = new Set(['p1bRqiIX1uE', 'CnrBaPQIoLA', 'UUfakd1HyK0', '0EljVSI2Y94']);
    const charts = getFeaturedYouTubeCharts();
    const crankyCharts = charts.filter(
      (c) => c.youtubeVideoId !== undefined && crankyVideoIds.has(c.youtubeVideoId)
    );
    expect(crankyCharts).toHaveLength(8);

    const scratchCharts = crankyCharts.filter((c) => c.keyMode === '5k+s');
    const fourKeyCharts = crankyCharts.filter((c) => c.keyMode === '4k');
    expect(scratchCharts).toHaveLength(4);
    expect(fourKeyCharts).toHaveLength(4);

    for (const chart of crankyCharts) {
      const maxAllowedMs = chart.durationMs - 4000;
      const byLane = new Map<number, typeof chart.notes>();

      for (const n of chart.notes) {
        expect(n.timeMs + chart.offsetMs).toBeLessThanOrEqual(maxAllowedMs);
        if (n.endTimeMs !== undefined) {
          expect(n.endTimeMs).toBeGreaterThan(n.timeMs);
          expect(n.endTimeMs + chart.offsetMs).toBeLessThanOrEqual(maxAllowedMs);
        }
        const arr = byLane.get(n.lane) ?? [];
        arr.push(n);
        byLane.set(n.lane, arr);
      }

      for (const [, laneNotes] of byLane) {
        const sorted = [...laneNotes].sort((a, b) => a.timeMs - b.timeMs);
        for (let i = 1; i < sorted.length; i++) {
          const prevEnd = sorted[i - 1].endTimeMs ?? sorted[i - 1].timeMs;
          expect(sorted[i].timeMs - prevEnd).toBeGreaterThanOrEqual(65);
        }
      }

      if (chart.keyMode === '5k+s') {
        const scratchCount = chart.notes.filter((n) => n.lane === 0).length;
        expect(scratchCount).toBeGreaterThanOrEqual(30);
        expect(scratchCount).toBeLessThanOrEqual(160);
      }
    }
  });

  it('正確從各種 YouTube 網址萃取 Video ID', () => {
    expect(
      extractYouTubeVideoId(
        'https://www.youtube.com/watch?v=p1bRqiIX1uE&list=PL1MUoSZZ71tCwrFCZuf9QTjQI4a7cdWXH&index=4'
      )
    ).toBe('p1bRqiIX1uE');
    expect(extractYouTubeVideoId('https://youtu.be/0EljVSI2Y94')).toBe('0EljVSI2Y94');
    expect(extractYouTubeVideoId('UUfakd1HyK0')).toBe('UUfakd1HyK0');
    expect(extractYouTubeVideoId('not-a-valid-youtube-link')).toBeNull();
  });
});
