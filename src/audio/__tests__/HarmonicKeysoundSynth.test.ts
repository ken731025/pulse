import { describe, expect, it } from 'vitest';
import {
  resolveHarmonicMidi,
  type HarmonicInstrument,
} from '../HarmonicKeysoundSynth';

describe('HarmonicKeysoundSynth - resolveHarmonicMidi (零 DOM 依賴)', () => {
  const crankyTracks = [
    { id: 'yt-p1bRqiIX1uE-5k+s', bpm: 120, name: '1st Anniversary' },
    { id: 'yt-CnrBaPQIoLA-5k+s', bpm: 148, name: 'Sagittarius' },
    { id: 'yt-UUfakd1HyK0-5k+s', bpm: 170, name: '07xx1999 complete' },
    { id: 'yt-0EljVSI2Y94-5k+s', bpm: 159, name: 'Party4U' },
  ];

  it('Flower Dance (3ZIFNKYQj7g) 在 4 個小節內各軌道音高嚴格遞增且為合理 MIDI 音高', () => {
    const bpm = 100;
    const measureMs = (60_000 / bpm) * 4; // 2400ms

    for (let bar = 0; bar < 4; bar++) {
      const timeMs = bar * measureMs + 150;

      // 5k+s 模式：lane 0 (Scratch 低音根音) < lane 1 < 2 < 3 < 4 < 5
      const notes5k = [0, 1, 2, 3, 4, 5].map((lane) =>
        resolveHarmonicMidi('3ZIFNKYQj7g', bpm, timeMs, lane, '5k+s')
      );
      for (let i = 0; i < notes5k.length; i++) {
        expect(Number.isInteger(notes5k[i])).toBe(true);
        expect(notes5k[i]).toBeGreaterThanOrEqual(36);
        expect(notes5k[i]).toBeLessThanOrEqual(84);
        if (i > 0) {
          expect(notes5k[i]).toBeGreaterThan(notes5k[i - 1]);
        }
      }

      // 完整 chartId 與純 videoId 應對應到完全相同的和弦進行
      expect(
        resolveHarmonicMidi('yt-3ZIFNKYQj7g-5ks-hard', bpm, timeMs, 3, '5k+s')
      ).toBe(notes5k[3]);

      // 4k 模式：lane 0 < 1 < 2 < 3
      const notes4k = [0, 1, 2, 3].map((lane) =>
        resolveHarmonicMidi('yt-3ZIFNKYQj7g-4k-normal', bpm, timeMs, lane, '4k')
      );
      for (let i = 1; i < notes4k.length; i++) {
        expect(notes4k[i]).toBeGreaterThan(notes4k[i - 1]);
      }
    }

    // 確認 4 小節和弦進行有實際變化且第 4 小節循環回第 0 小節
    const bar0 = resolveHarmonicMidi('3ZIFNKYQj7g', bpm, 0, 1, '5k+s');
    const bar1 = resolveHarmonicMidi('3ZIFNKYQj7g', bpm, measureMs, 1, '5k+s');
    const bar2 = resolveHarmonicMidi('3ZIFNKYQj7g', bpm, measureMs * 2, 1, '5k+s');
    const bar3 = resolveHarmonicMidi('3ZIFNKYQj7g', bpm, measureMs * 3, 1, '5k+s');
    const bar4 = resolveHarmonicMidi('3ZIFNKYQj7g', bpm, measureMs * 4, 1, '5k+s');

    expect(new Set([bar0, bar1, bar2, bar3]).size).toBe(4);
    expect(bar4).toBe(bar0);
  });

  it('4 首 cranky 專屬曲目在不同小節與軌道回傳嚴格遞增且具曲目差異的 MIDI 音高', () => {
    const signatures = new Set<string>();

    for (const track of crankyTracks) {
      const measureMs = (60_000 / track.bpm) * 4;
      const barRoots: number[] = [];

      for (let bar = 0; bar < 4; bar++) {
        const t = bar * measureMs + 100;
        const notes5k = [0, 1, 2, 3, 4, 5].map((lane) =>
          resolveHarmonicMidi(track.id, track.bpm, t, lane, '5k+s')
        );
        for (let i = 1; i < notes5k.length; i++) {
          expect(notes5k[i]).toBeGreaterThan(notes5k[i - 1]);
        }

        const notes4k = [0, 1, 2, 3].map((lane) =>
          resolveHarmonicMidi(track.id, track.bpm, t, lane, '4k')
        );
        for (let i = 1; i < notes4k.length; i++) {
          expect(notes4k[i]).toBeGreaterThan(notes4k[i - 1]);
        }

        barRoots.push(notes5k[1]);
      }

      // 每首 cranky 曲的 4 小節根音進行彼此不重複
      expect(new Set(barRoots).size).toBe(4);
      signatures.add(barRoots.join(','));
    }

    // 4 首 cranky 曲目擁有各自獨立的和弦進行
    expect(signatures.size).toBe(4);
  });

  it('通用曲使用預設和諧小調進行且安全處理負時間 Lead-in 與邊界值', () => {
    const bpm = 128;
    const measureMs = (60_000 / bpm) * 4;

    for (let bar = 0; bar < 4; bar++) {
      const t = bar * measureMs + 50;
      const notes5k = [0, 1, 2, 3, 4, 5].map((lane) =>
        resolveHarmonicMidi('unknown-custom-chart', bpm, t, lane, '5k+s')
      );
      for (let i = 1; i < notes5k.length; i++) {
        expect(notes5k[i]).toBeGreaterThan(notes5k[i - 1]);
      }

      const notes4k = [0, 1, 2, 3].map((lane) =>
        resolveHarmonicMidi('unknown-custom-chart', bpm, t, lane, '4k')
      );
      for (let i = 1; i < notes4k.length; i++) {
        expect(notes4k[i]).toBeGreaterThan(notes4k[i - 1]);
      }
    }

    // 負時間 Lead-in（如 -1800ms）與非法 BPM 不應回傳 NaN 或拋錯
    const leadInMidi = resolveHarmonicMidi('unknown-custom-chart', 128, -1800, 2, '5k+s');
    expect(Number.isFinite(leadInMidi)).toBe(true);
    expect(leadInMidi).toBeGreaterThanOrEqual(40);
    expect(leadInMidi).toBeLessThanOrEqual(84);

    const fallbackBpmMidi = resolveHarmonicMidi('unknown-custom-chart', 0, 500, 1, '4k');
    expect(Number.isFinite(fallbackBpmMidi)).toBe(true);

    // 確認 HarmonicInstrument 聯集型別包含指定四種值
    const validInstruments: HarmonicInstrument[] = ['off', 'piano', 'eurobeat', 'chiptune'];
    expect(validInstruments).toHaveLength(4);
  });
});
