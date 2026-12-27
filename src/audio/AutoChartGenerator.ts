import type { ChartNote, DifficultyName, KeyMode, PulseChart } from '../types/chart';

export interface AutoChartOptions {
  title: string;
  artist?: string;
  keyMode: KeyMode;
  difficulty: DifficultyName;
  videoUrl?: string;
  audioUrl?: string;
}

export interface AutoChartAnalysisResult {
  bpm: number;
  offsetMs: number;
  notes: ChartNote[];
}

interface OnsetPeak {
  timeMs: number;
  strength: number;
  lowRatio: number; // 低頻占比（0~1），高代表 Kick/Bass
}

const DIFFICULTY_PRESETS: Record<
  DifficultyName,
  {
    minGapMs: number;
    thresholdMultiplier: number;
    chordChance: number;
    scratchChance: number;
    longNoteChance: number;
    level: number;
  }
> = {
  EASY: {
    minGapMs: 320,
    thresholdMultiplier: 1.55,
    chordChance: 0.04,
    scratchChance: 0.14,
    longNoteChance: 0.08,
    level: 3,
  },
  NORMAL: {
    minGapMs: 195,
    thresholdMultiplier: 1.32,
    chordChance: 0.14,
    scratchChance: 0.22,
    longNoteChance: 0.1,
    level: 6,
  },
  HARD: {
    minGapMs: 125,
    thresholdMultiplier: 1.15,
    chordChance: 0.25,
    scratchChance: 0.28,
    longNoteChance: 0.08,
    level: 9,
  },
  ANOTHER: {
    minGapMs: 95,
    thresholdMultiplier: 1.05,
    chordChance: 0.34,
    scratchChance: 0.32,
    longNoteChance: 0.06,
    level: 11,
  },
  MASTER: {
    minGapMs: 82,
    thresholdMultiplier: 1.0,
    chordChance: 0.38,
    scratchChance: 0.35,
    longNoteChance: 0.08,
    level: 12,
  },
};

/**
 * 純 PCM 起音偵測 + 自相關 BPM 估算 + 智慧軌道分配
 * 獨立於 DOM，方便於單元測試與 Worker 中執行
 */
export function analyzePcmAndGenerateChart(
  channelData: Float32Array,
  sampleRate: number,
  keyMode: KeyMode,
  difficulty: DifficultyName
): AutoChartAnalysisResult {
  const preset = DIFFICULTY_PRESETS[difficulty];
  const frameSize = 1024;
  const hopSize = 512;
  const hopMs = (hopSize / sampleRate) * 1000;
  const frameCount = Math.max(0, Math.floor((channelData.length - frameSize) / hopSize));

  if (frameCount < 10) {
    return { bpm: 120, offsetMs: 0, notes: [] };
  }

  // 一階低通濾波分離低頻 (< ~260Hz) 與全頻能量
  const alpha = Math.min(0.99, (2 * Math.PI * 260) / (sampleRate + 2 * Math.PI * 260));
  const fullEnergy = new Float32Array(frameCount);
  const lowEnergy = new Float32Array(frameCount);
  const flux = new Float32Array(frameCount);

  let lpState = 0;
  for (let f = 0; f < frameCount; f++) {
    const start = f * hopSize;
    let eFull = 0;
    let eLow = 0;
    for (let i = 0; i < frameSize; i++) {
      const sample = channelData[start + i];
      lpState = lpState + alpha * (sample - lpState);
      eFull += sample * sample;
      eLow += lpState * lpState;
    }
    fullEnergy[f] = Math.sqrt(eFull / frameSize);
    lowEnergy[f] = Math.sqrt(eLow / frameSize);
    if (f > 0) {
      const diff = fullEnergy[f] - fullEnergy[f - 1];
      const lowDiff = lowEnergy[f] - lowEnergy[f - 1];
      flux[f] = Math.max(0, diff * 0.7 + lowDiff * 0.6);
    }
  }

  // 估算主 BPM（使用起音包絡線自相關，範圍 80 ~ 180 BPM）
  const bpm = estimateBpmFromFlux(flux, hopMs);

  // 尾端靜音偵測：由最後一幀往前找音樂實際結束點，避免片尾黑畫面／淡出還繼續落音符
  let maxFullEnergy = 0;
  for (let f = 0; f < frameCount; f++) {
    if (fullEnergy[f] > maxFullEnergy) maxFullEnergy = fullEnergy[f];
  }
  const silenceThreshold = maxFullEnergy * 0.04;
  let lastAudibleFrame = frameCount - 1;
  while (lastAudibleFrame > 0 && fullEnergy[lastAudibleFrame] < silenceThreshold) {
    lastAudibleFrame--;
  }
  const totalAudioMs = (channelData.length / sampleRate) * 1000;
  const effectiveMusicEndMs = Math.min(
    totalAudioMs - 800,
    lastAudibleFrame * hopMs
  );

  // 局部動態門檻峰值偵測 (Adaptive Peak Picking)
  const windowFrames = Math.max(6, Math.round(350 / hopMs));
  const peaks: OnsetPeak[] = [];
  let maxFlux = 0;
  for (let f = 0; f < frameCount; f++) {
    if (flux[f] > maxFlux) maxFlux = flux[f];
  }
  const minAbsoluteFlux = maxFlux * 0.09;

  for (let f = 2; f < frameCount - 2; f++) {
    const val = flux[f];
    if (val < minAbsoluteFlux) continue;
    // 局部最大值檢查
    if (val < flux[f - 1] || val < flux[f + 1] || val < flux[f - 2] || val < flux[f + 2]) {
      continue;
    }

    const wStart = Math.max(0, f - windowFrames);
    const wEnd = Math.min(frameCount - 1, f + windowFrames);
    let sum = 0;
    for (let k = wStart; k <= wEnd; k++) sum += flux[k];
    const localMean = sum / (wEnd - wStart + 1);

    if (val > localMean * preset.thresholdMultiplier) {
      const timeMs = Math.round(f * hopMs);
      const lowRatio = fullEnergy[f] > 1e-6 ? Math.min(1, lowEnergy[f] / fullEnergy[f]) : 0.5;
      peaks.push({
        timeMs,
        strength: val / Math.max(localMean, 1e-6),
        lowRatio,
      });
    }
  }

  // 依據最小間隔與能量強度篩選並分配軌道
  const notes: ChartNote[] = [];
  let lastAcceptedMs = -9999;
  let lastMainLane = keyMode === '5k+s' ? 3 : 1;
  let lastScratchMs = -9999;
  let direction = 1;

  for (let i = 0; i < peaks.length; i++) {
    const peak = peaks[i];
    // 避免開頭 400ms 內突襲，且音樂淡出結束後不再落音符
    if (peak.timeMs < 400 || peak.timeMs > effectiveMusicEndMs) continue;
    if (peak.timeMs - lastAcceptedMs < preset.minGapMs) continue;

    lastAcceptedMs = peak.timeMs;

    if (keyMode === '5k+s') {
      const strongLow = peak.lowRatio > 0.65 && peak.strength > 2.2;
      const canScratch = peak.timeMs - lastScratchMs > Math.max(520, preset.minGapMs * 2.5);

      if (strongLow && canScratch && (i % 4 === 0 || peak.strength > 3.1 * (1 - preset.scratchChance))) {
        lastScratchMs = peak.timeMs;
        notes.push({
          id: `auto-5ks-${notes.length}`,
          lane: 0,
          timeMs: peak.timeMs,
        });
        // 強重拍可搭配一個鍵盤音符形成經典轉盤+鍵
        if (peak.strength > 2.8 && preset.chordChance > 0.12) {
          notes.push({
            id: `auto-5ks-${notes.length}`,
            lane: lastMainLane,
            timeMs: peak.timeMs,
          });
        }
        continue;
      }

      // 依能量與流暢走位移動於 1..5 軌
      let nextLane = lastMainLane + direction;
      if (nextLane > 5 || nextLane < 1) {
        direction *= -1;
        nextLane = lastMainLane + direction;
      }
      // 根據強度微調跳躍感但避免卡手
      if (peak.strength > 2.6) {
        nextLane = ((nextLane + 1) % 5) + 1;
      }
      lastMainLane = nextLane;

      // 若下個音符距離夠遠，有機率轉為長押音符
      const nextPeak = peaks[i + 1];
      const gapToNext = nextPeak ? nextPeak.timeMs - peak.timeMs : 0;
      const makeLong =
        gapToNext > 750 &&
        gapToNext < 2600 &&
        i % Math.max(4, Math.round(1 / preset.longNoteChance)) === 0;

      const rawEnd = makeLong ? Math.round(peak.timeMs + Math.min(gapToNext * 0.65, 1100)) : undefined;
      const clampedEnd =
        rawEnd !== undefined && rawEnd <= effectiveMusicEndMs
          ? rawEnd
          : rawEnd !== undefined && effectiveMusicEndMs - peak.timeMs >= 160
          ? Math.round(effectiveMusicEndMs)
          : undefined;

      notes.push({
        id: `auto-5ks-${notes.length}`,
        lane: nextLane,
        timeMs: peak.timeMs,
        endTimeMs: clampedEnd,
      });

      // 強音節拍加入雙押
      if (!makeLong && peak.strength > 2.4 && i % Math.max(3, Math.round(1 / preset.chordChance)) === 0) {
        const secondLane = ((nextLane + 1) % 5) + 1;
        notes.push({
          id: `auto-5ks-${notes.length}`,
          lane: secondLane,
          timeMs: peak.timeMs,
        });
      }
    } else {
      // 4K 軌道 (0..3)：左右手交替平衡流暢
      let nextLane = lastMainLane + direction;
      if (nextLane > 3 || nextLane < 0) {
        direction *= -1;
        nextLane = lastMainLane + direction;
      }
      if (peak.strength > 2.6 && nextLane === lastMainLane) {
        nextLane = (nextLane + 1) % 4;
      }
      lastMainLane = nextLane;

      const nextPeak = peaks[i + 1];
      const gapToNext = nextPeak ? nextPeak.timeMs - peak.timeMs : 0;
      const makeLong =
        gapToNext > 750 &&
        gapToNext < 2600 &&
        i % Math.max(5, Math.round(1 / preset.longNoteChance)) === 0;

      const rawEnd4k = makeLong ? Math.round(peak.timeMs + Math.min(gapToNext * 0.65, 1100)) : undefined;
      const clampedEnd4k =
        rawEnd4k !== undefined && rawEnd4k <= effectiveMusicEndMs
          ? rawEnd4k
          : rawEnd4k !== undefined && effectiveMusicEndMs - peak.timeMs >= 160
          ? Math.round(effectiveMusicEndMs)
          : undefined;

      notes.push({
        id: `auto-4k-${notes.length}`,
        lane: nextLane,
        timeMs: peak.timeMs,
        endTimeMs: clampedEnd4k,
      });

      if (!makeLong && peak.strength > 2.4 && i % Math.max(3, Math.round(1 / preset.chordChance)) === 0) {
        const secondLane = (nextLane + 2) % 4;
        notes.push({
          id: `auto-4k-${notes.length}`,
          lane: secondLane,
          timeMs: peak.timeMs,
        });
      }
    }
  }

  return {
    bpm,
    offsetMs: peaks.length > 0 ? peaks[0].timeMs % Math.round(60_000 / bpm) : 0,
    notes,
  };
}

function estimateBpmFromFlux(flux: Float32Array, hopMs: number): number {
  const minBpm = 80;
  const maxBpm = 180;
  const minLag = Math.max(1, Math.round(60_000 / maxBpm / hopMs));
  const maxLag = Math.min(flux.length - 1, Math.round(60_000 / minBpm / hopMs));

  let bestLag = Math.round(60_000 / 128 / hopMs);
  let bestScore = -1;

  // 取前最多 45 秒分析即可兼具準確與速度
  const limit = Math.min(flux.length, Math.round(45_000 / hopMs));

  for (let lag = minLag; lag <= maxLag; lag++) {
    let score = 0;
    for (let i = 0; i < limit - lag; i++) {
      score += flux[i] * flux[i + lag];
    }
    // 稍微偏向常見 110~155 BPM 區間避免倍頻誤判
    const candidateBpm = 60_000 / (lag * hopMs);
    const weight = candidateBpm >= 105 && candidateBpm <= 160 ? 1.08 : 1.0;
    if (score * weight > bestScore) {
      bestScore = score * weight;
      bestLag = lag;
    }
  }

  const rawBpm = 60_000 / (bestLag * hopMs);
  return Math.max(70, Math.min(200, Math.round(rawBpm)));
}

export function generateChartFromAudioBuffer(
  buffer: AudioBuffer,
  options: AutoChartOptions
): PulseChart {
  // 混合成單聲道進行起音分析
  const length = buffer.length;
  const mono = new Float32Array(length);
  const numCh = buffer.numberOfChannels;
  for (let ch = 0; ch < numCh; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      mono[i] += data[i] / numCh;
    }
  }

  const analysis = analyzePcmAndGenerateChart(
    mono,
    buffer.sampleRate,
    options.keyMode,
    options.difficulty
  );

  const preset = DIFFICULTY_PRESETS[options.difficulty];

  return {
    id: `media-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: options.title,
    artist: options.artist ?? 'LOCAL MEDIA',
    genre: 'AUTO-GENERATED',
    sourceType: 'media',
    keyMode: options.keyMode,
    bpm: analysis.bpm,
    durationMs: Math.round(buffer.duration * 1000),
    difficulty: options.difficulty,
    level: preset.level,
    offsetMs: analysis.offsetMs,
    notes: analysis.notes,
    bpmEvents: [{ timeMs: 0, bpm: analysis.bpm, beat: 0 }],
    bgmEvents: [],
    bgaEvents: [],
    videoUrl: options.videoUrl,
    audioUrl: options.audioUrl,
    proceduralTheme: options.videoUrl ? undefined : 'neon-rave',
    coverAccent: '#38bdf8',
  };
}
