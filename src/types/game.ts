import type { HarmonicInstrument } from '../audio/HarmonicKeysoundSynth';
import type { CoopBlameReport, PartyMode } from '../engine/CoopPartyManager';
import type { OnlineStanding } from '../online/OnlineProtocol';
import { DEFAULT_NOTE_SKIN, type NoteSkinId } from '../engine/NoteSkins';
import { DEFAULT_LANE_SKIN, type LaneSkinId } from '../engine/LaneSkins';
import { DEFAULT_HIT_EFFECT, type HitEffectId, type HitIntensity } from '../engine/HitEffects';
import type { KeyMode, LayoutMode } from './chart';

export type { HarmonicInstrument, PartyMode, CoopBlameReport };

export interface VersusResult {
  p1Score: number;
  p2Score: number;
  p1Accuracy: number;
  p2Accuracy: number;
  winner: 'P1' | 'P2' | 'TIE';
}

export type JudgeGrade = 'P-GREAT' | 'GREAT' | 'GOOD' | 'BAD' | 'POOR';
export type ClearRank = 'AAA' | 'AA' | 'A' | 'B' | 'C' | 'D' | 'F';
export type GaugeMode = 'practice-nofail' | 'bm98-normal' | 'survival' | 'ex-hard';
export type JudgeTimingPreset = 'relaxed' | 'arcade';
export type FailReason = 'MISS_LIMIT' | 'GAUGE_ZERO';
export type TrackStyle = 'auto' | 'bm98-classic' | 'touch-wide';
export type ResolvedTrackStyle = 'bm98-classic' | 'touch-wide';
export type ScratchSide = 'right' | 'left';
export type OneHandMode = 'off' | 'left' | 'right';
export type LaneMod = 'off' | 'mirror' | 'random' | 's-random';

export interface ActiveModSummary {
  laneMod: LaneMod;
  suddenPlusRatio: number; // 0 ~ 0.65
  autoScratch: boolean;
  lanePermutation?: number[];
  feverEnabled?: boolean;
}

export interface DropHitSummary {
  totalDrops: number;
  perfectDrops: number;
  maxPerfectDrops: number;
  hitDrops: number;
  autoDrops: number;
}

export interface SafeAreaInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface KeyBindings {
  '5k+s': {
    scratchAlt: string; // 額外轉盤輔助鍵，例如 KeyZ 或 Tab
    lanes: [string, string, string, string, string, string]; // [Scratch, K1, K2, K3, K4, K5]
  };
  '4k': {
    lanes: [string, string, string, string]; // [K1, K2, K3, K4]
  };
}

export interface PlayerSettings {
  layoutMode: LayoutMode;
  keyMode: KeyMode;
  hiSpeed: number;          // 1.0 ~ 6.0
  offsetMs: number;         // -200 ~ +200 ms (正值=音符較晚判定/往後移)
  masterVolume: number;     // 0 ~ 1
  hitsoundVolume: number;   // 0 ~ 1
  enableHitsound: boolean;  // 非 BMS 模式下啟用打擊音效
  videoBrightness: number;  // 0.25 ~ 1.0
  hideVideo: boolean;       // 隱藏影片專注模式（不斷音，直向全高／橫向置中軌道）
  trackStyle: TrackStyle;   // 軌道視覺風格（auto: 電腦經典窄軌 / 觸控寬鍵；或手動強制）
  noteSkin: NoteSkinId;     // 掉落音符的外觀，獨立於軌道寬度與譜面
  laneSkin: LaneSkinId;     // 軌道背景、框線、分隔線與判定光條外觀
  hitEffect: HitEffectId;
  hitIntensity: HitIntensity;
  scratchSide: ScratchSide; // 轉盤位置（right: 經典 BM98 右側轉盤 / left: IIDX 左側轉盤）
  laneWidthScale: number;   // 軌道與按鍵寬度倍率 (0.7 ~ 1.4)
  laneOpacity: number;      // 0.35 ~ 0.95
  lanePatternOpacity: number; // 0 ~ 1 軌道背景花紋濃度
  gaugeMode: GaugeMode;
  judgePreset: JudgeTimingPreset; // 'relaxed' (±50ms PERFECT) | 'arcade' (±22ms)
  survivalMissLimit: number; // SURVIVAL 模式容許失誤次數 (5 / 10 / 15 / 20)
  showFastSlow: boolean;
  showTimingBar: boolean;   // 判定線附近即時 FAST/SLOW 誤差條
  feverEnabled: boolean;    // DJMAX 風格 Auto-Fever 連擊倍率系統 (x2..x5)
  feverBurstEnabled: boolean; // MAX FEVER x5 時可觸發 MV 覺醒爆發大招 (純視聽，不影響分數)
  bossModeEnabled: boolean;   // BPM 動態 BOSS 戰討伐模式
  clapModeEnabled: boolean;   // 麥克風拍手同樂模式
  showOnlineOpponentView: boolean; // 2人連線對戰時是否顯示對手即時畫面（預設關閉）
  keyBindings: KeyBindings;
  playerName: string;
  partyMode: PartyMode;
  harmonicInstrument: HarmonicInstrument;
  arcadeCabinetMode: boolean;
  gyroScratchEnabled: boolean;
  wheelScratchEnabled: boolean;
  mvBridgeEnabled: boolean;
  chronoWarpEnabled: boolean;
  normalizeHiSpeed: boolean;
  judgeLineOffsetPx: number; // 0 ~ 90 px
  oneHandMode: OneHandMode;
  hapticsEnabled: boolean;
  laneMod: LaneMod;          // BM98 譜面軌道改裝：off / mirror / random / s-random
  suddenPlusRatio: number;   // Sudden+ 上方軌道簾幕遮蔽比例 (0 ~ 0.65)
  autoScratch: boolean;      // 5K+S 自動轉盤輔助（標記為 ASSIST）
}

export const DEFAULT_KEY_BINDINGS_FLAT: KeyBindings = {
  '5k+s': {
    scratchAlt: 'ShiftLeft',
    lanes: ['Space', 'KeyS', 'KeyD', 'KeyF', 'KeyJ', 'KeyK'],
  },
  '4k': {
    lanes: ['KeyD', 'KeyF', 'KeyJ', 'KeyK'],
  },
};

export const CLASSIC_BM98_KEY_BINDINGS: KeyBindings = {
  '5k+s': {
    scratchAlt: 'ShiftLeft',
    lanes: ['Space', 'KeyZ', 'KeyS', 'KeyX', 'KeyD', 'KeyC'],
  },
  '4k': {
    lanes: ['KeyD', 'KeyF', 'KeyJ', 'KeyK'],
  },
};

export const DEFAULT_SETTINGS: PlayerSettings = {
  layoutMode: 'split-center',
  keyMode: '5k+s',
  hiSpeed: 2.4,
  offsetMs: 0,
  masterVolume: 0.85,
  hitsoundVolume: 0.55,
  enableHitsound: true,
  videoBrightness: 0.85,
  hideVideo: false,
  trackStyle: 'auto',
  noteSkin: DEFAULT_NOTE_SKIN.id,
  laneSkin: DEFAULT_LANE_SKIN.id,
  hitEffect: DEFAULT_HIT_EFFECT.id,
  hitIntensity: 'normal',
  scratchSide: 'right',
  laneWidthScale: 1.0,
  laneOpacity: 0.78,
  lanePatternOpacity: 1.0,
  gaugeMode: 'bm98-normal',
  judgePreset: 'relaxed',
  survivalMissLimit: 15,
  showFastSlow: true,
  showTimingBar: true,
  feverEnabled: true,
  feverBurstEnabled: true,
  bossModeEnabled: false,
  clapModeEnabled: false,
  showOnlineOpponentView: false,
  keyBindings: DEFAULT_KEY_BINDINGS_FLAT,
  playerName: 'PLAYER',
  partyMode: 'solo',
  harmonicInstrument: 'off',
  arcadeCabinetMode: false,
  gyroScratchEnabled: false,
  wheelScratchEnabled: true,
  mvBridgeEnabled: true,
  chronoWarpEnabled: true,
  normalizeHiSpeed: true,
  judgeLineOffsetPx: 0,
  oneHandMode: 'off',
  hapticsEnabled: true,
  laneMod: 'off',
  suddenPlusRatio: 0,
  autoScratch: false,
};

export interface JudgeCounts {
  'P-GREAT': number;
  GREAT: number;
  GOOD: number;
  BAD: number;
  POOR: number;
}

export interface JudgeEvent {
  grade: JudgeGrade;
  lane: number;
  deltaMs: number; // 負數=FAST(太早)，正數=SLOW(太晚)
  timestampMs: number;
  isLongEnd?: boolean;
}

export interface PlayResult {
  chartId: string;
  title: string;
  artist: string;
  keyMode: KeyMode;
  difficulty: string;
  level: number;
  score: number;         // 最高 1,000,000
  exScore: number;       // P-GREAT*2 + GREAT*1
  maxExScore: number;
  accuracy: number;      // 0 ~ 100%
  maxCombo: number;
  maxBaseCombo?: number;
  feverEnabled?: boolean;
  maxFeverLevel?: 1 | 2 | 3 | 4 | 5;
  feverTriggerCount?: number;
  burstCount?: number;
  bossDefeated?: boolean;
  bossHpRemainingRatio?: number;
  bossName?: string;
  danCourseId?: string;
  danStageIndex?: number;
  danCourseCleared?: boolean;
  seasonXpGained?: number;
  totalNotes: number;
  counts: JudgeCounts;
  fastCount: number;
  slowCount: number;
  avgDeltaMs: number;
  deltaStdDevMs?: number;
  hitDeltas?: number[];
  finalGauge: number;
  gaugeMode: GaugeMode;
  failedOut: boolean;
  failReason?: FailReason;
  missLimit?: number;
  failProgress?: number; // 關門時達成進度 0~100
  cleared: boolean;
  fullCombo: boolean;
  rank: ClearRank;
  gaugeHistory: { progress: number; value: number }[];
  scoreBuckets?: number[];
  coopReport?: CoopBlameReport;
  versusResult?: VersusResult;
  onlineStandings?: OnlineStanding[];
  activeMods?: ActiveModSummary;
  dropHitSummary?: DropHitSummary;
  playedAt: number;
}

export interface BestRecord {
  chartId: string;
  bestScore: number;
  bestAccuracy: number;
  bestRank: ClearRank;
  maxCombo: number;
  cleared: boolean;
  fullCombo: boolean;
  playCount: number;
  updatedAt: number;
}

export function formatKeyCode(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'ShiftLeft') return 'L-SHIFT';
  if (code === 'ShiftRight') return 'R-SHIFT';
  if (code === 'Space') return 'SPACE';
  if (code === 'ControlLeft') return 'L-CTRL';
  if (code === 'AltLeft') return 'L-ALT';
  if (code === 'Semicolon') return ';';
  if (code === 'Comma') return ',';
  if (code === 'Period') return '.';
  if (code === 'Slash') return '/';
  return code.toUpperCase();
}
