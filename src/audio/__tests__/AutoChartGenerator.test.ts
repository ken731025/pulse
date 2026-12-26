import { describe, expect, it } from 'vitest';
import { analyzePcmAndGenerateChart } from '../AutoChartGenerator';

/**
 * 產生精準 120 BPM（每 0.5 秒一次重拍脈衝）的測試 PCM 波形
 */
function buildSyntheticBeatPcm(bpm: number, durationSec: number, sampleRate = 22050): Float32Array {
  const totalSamples = Math.floor(durationSec * sampleRate);
  const pcm = new Float32Array(totalSamples);
  const beatIntervalSamples = Math.round((60 / bpm) * sampleRate);

  for (let start = beatIntervalSamples; start < totalSamples; start += beatIntervalSamples) {
    const burstLen = Math.min(Math.floor(sampleRate * 0.09), totalSamples - start);
    for (let i = 0; i < burstLen; i++) {
      const t = i / sampleRate;
      const env = Math.exp(-t * 36);
      // 110Hz 低音 Kick 脈衝
      pcm[start + i] = Math.sin(2 * Math.PI * 110 * t) * env * 0.9;
    }
  }
  return pcm;
}

describe('AutoChartGenerator', () => {
  it('能從 120 BPM 週期節拍波形偵測 BPM 並產出合理間隔的 5K+S 譜面', () => {
    const pcm = buildSyntheticBeatPcm(120, 12, 22050);
    const result = analyzePcmAndGenerateChart(pcm, 22050, '5k+s', 'NORMAL');

    expect(result.bpm).toBeGreaterThanOrEqual(115);
    expect(result.bpm).toBeLessThanOrEqual(125);
    expect(result.notes.length).toBeGreaterThanOrEqual(12);

    // 確認所有音符皆在合法軌道 0..5 範圍內
    for (const n of result.notes) {
      expect(n.lane).toBeGreaterThanOrEqual(0);
      expect(n.lane).toBeLessThanOrEqual(5);
    }
  });

  it('支援 4K 模式且所有音符限制在 0..3 軌', () => {
    const pcm = buildSyntheticBeatPcm(128, 10, 22050);
    const result = analyzePcmAndGenerateChart(pcm, 22050, '4k', 'EASY');

    expect(result.notes.length).toBeGreaterThan(5);
    for (const n of result.notes) {
      expect(n.lane).toBeGreaterThanOrEqual(0);
      expect(n.lane).toBeLessThanOrEqual(3);
    }
  });

  it('尾端靜音偵測：前 8 秒有節拍、後 6 秒完全靜音時不在靜音段產生音符', () => {
    const sampleRate = 22050;
    const activePcm = buildSyntheticBeatPcm(120, 8, sampleRate);
    const fullPcm = new Float32Array(sampleRate * 14);
    fullPcm.set(activePcm, 0);

    const result = analyzePcmAndGenerateChart(fullPcm, sampleRate, '5k+s', 'NORMAL');
    expect(result.notes.length).toBeGreaterThan(5);
    for (const n of result.notes) {
      expect(n.timeMs).toBeLessThanOrEqual(8200);
      if (n.endTimeMs !== undefined) {
        expect(n.endTimeMs).toBeLessThanOrEqual(8200);
      }
    }
  });
});
