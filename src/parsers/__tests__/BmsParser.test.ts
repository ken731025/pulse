import { describe, expect, it } from 'vitest';
import { decodeBmsBytes, parseBmsText } from '../BmsParser';

describe('BmsParser', () => {
  it('正確解析標準 BM98 5K+S 譜面、BGM、BGA 與軌道映射', () => {
    const sample = `
#TITLE TEST RAVE 98
#ARTIST DJ PULSE
#GENRE EUROBEAT
#BPM 120
#PLAYLEVEL 6
#WAV01 kick.wav
#WAV02 synth.wav
#BMP01 bg1.bmp

#00001:01000100
#00004:01
#00016:01000000
#00011:00020000
#00012:00000200
#00015:00000002
`;
    const { chart, meta } = parseBmsText(sample);

    expect(meta.title).toBe('TEST RAVE 98');
    expect(meta.artist).toBe('DJ PULSE');
    expect(chart.bpm).toBe(120);
    expect(chart.level).toBe(6);
    expect(chart.keyMode).toBe('5k+s');

    // 120 BPM => 1 拍 = 500ms, 1 小節 = 2000ms
    expect(chart.notes).toHaveLength(4);
    expect(chart.notes[0]).toMatchObject({ lane: 0, timeMs: 0, keysoundId: '01' }); // 16 -> Scratch
    expect(chart.notes[1]).toMatchObject({ lane: 1, timeMs: 500, keysoundId: '02' }); // 11 -> K1
    expect(chart.notes[2]).toMatchObject({ lane: 2, timeMs: 1000, keysoundId: '02' }); // 12 -> K2
    expect(chart.notes[3]).toMatchObject({ lane: 5, timeMs: 1500, keysoundId: '02' }); // 15 -> K5

    expect(chart.bgmEvents).toHaveLength(2);
    expect(chart.bgmEvents[1].timeMs).toBe(1000);
    expect(chart.bgaEvents).toHaveLength(1);
    expect(chart.bgaEvents[0]).toMatchObject({ layer: 'base', assetId: '01', timeMs: 0 });
  });

  it('正確計算小節縮放 (02)、BPM 變速 (03/08) 與 STOP (09) 時間軸積分', () => {
    const sample = `
#TITLE TEMPO TEST
#BPM 120
#BPM01 240
#STOP01 48

#00002:0.5
#00011:0100
#00108:01
#00111:0100
#00209:01
#00211:0100
#00311:0100
`;
    // 小節 0 (120 BPM, scale 0.5 => 2 拍 = 1000ms)：note0 在 t=0
    // 小節 1 起始 t=1000ms，立即變速為 240 BPM (1 拍 = 250ms, 4 拍 = 1000ms)：note1 在 t=1000ms
    // 小節 2 起始 t=2000ms，立即 STOP 48/192 拍 = 1 拍 (@240 BPM = 250ms)，接著 note2 在 t=2250ms
    // 小節 3 起始 t=3250ms：note3 在 t=3250ms
    const { chart } = parseBmsText(sample);
    expect(chart.notes).toHaveLength(4);
    expect(chart.notes[0].timeMs).toBeCloseTo(0, 1);
    expect(chart.notes[1].timeMs).toBeCloseTo(1000, 1);
    expect(chart.notes[2].timeMs).toBeCloseTo(2250, 1);
    expect(chart.notes[3].timeMs).toBeCloseTo(3250, 1);
    expect(chart.bpmEvents).toHaveLength(2);
    expect(chart.bpmEvents[1].bpm).toBe(240);
  });

  it('正確解析 LNOBJ 與通道 51..56 長押音符', () => {
    const sample = `
#TITLE LONG NOTE TEST
#BPM 120
#LNOBJ ZZ
#00011:0100ZZ00
#00152:01000100
`;
    const { chart } = parseBmsText(sample);
    expect(chart.notes).toHaveLength(2);
    // LNOBJ: 0ms -> 1000ms
    expect(chart.notes[0]).toMatchObject({ lane: 1, timeMs: 0, endTimeMs: 1000 });
    // LNTYPE 1 (channel 52 -> lane 2): 小節1起始 2000ms -> 3000ms
    expect(chart.notes[1]).toMatchObject({ lane: 2, timeMs: 2000, endTimeMs: 3000 });
  });

  it('支援自動偵測並解碼 Shift-JIS 日文位元組', () => {
    // "#TITLE テスト" 的 Shift-JIS 位元組：テ(0x83 0x65) ス(0x83 0x58) ト(0x83 0x67)
    const sjisBytes = new Uint8Array([
      0x23, 0x54, 0x49, 0x54, 0x4c, 0x45, 0x20, 0x83, 0x65, 0x83, 0x58, 0x83, 0x67,
    ]);
    const decoded = decodeBmsBytes(sjisBytes.buffer);
    expect(decoded).toContain('テスト');
  });
});
