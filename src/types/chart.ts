export type KeyMode = '5k+s' | '4k';
export type LayoutMode = 'classic-left' | 'split-center';
export type DifficultyName = 'EASY' | 'NORMAL' | 'HARD' | 'ANOTHER' | 'MASTER';
export type SourceType = 'builtin' | 'youtube' | 'media' | 'bms' | 'custom';
export type ProceduralTheme = 'neon-rave' | 'cyber-drift' | 'midnight-groove';

export interface ChartNote {
  id: string;
  /**
   * 5k+s: 0 = Scratch (轉盤), 1..5 = Key 1..5 (白藍白藍白)
   * 4k:   0..3 = Key 1..4
   */
  lane: number;
  timeMs: number;
  endTimeMs?: number;
  keysoundId?: string;
  /** 「一拍炸場｜DROP HIT」副歌引爆音符標記（隨 Mod 軌道重排一併保留） */
  isDropHit?: boolean;
}

export interface BpmEvent {
  timeMs: number;
  bpm: number;
  beat: number;
}

export interface BgmEvent {
  timeMs: number;
  keysoundId: string;
}

export interface BgaEvent {
  timeMs: number;
  layer: 'base' | 'overlay' | 'poor';
  assetId: string;
}

export interface PulseChart {
  id: string;
  title: string;
  subtitle?: string;
  artist: string;
  genre?: string;
  sourceType: SourceType;
  keyMode: KeyMode;
  bpm: number;
  durationMs: number;
  difficulty: DifficultyName;
  level: number;
  offsetMs: number;
  notes: ChartNote[];
  bpmEvents: BpmEvent[];
  bgmEvents: BgmEvent[];
  bgaEvents: BgaEvent[];
  proceduralTheme?: ProceduralTheme;
  /** 本機影片/音訊 ObjectURL 或預覽圖 */
  videoUrl?: string;
  audioUrl?: string;
  /** YouTube 影片 ID（於中間影片區透過官方 IFrame API 同步播放） */
  youtubeVideoId?: string;
  thumbnailUrl?: string;
  coverAccent?: string;
  /** BMS 解析後附帶的資源對照表（檔案物件，用於按需解碼） */
  bmsAudioFiles?: Map<string, File>;
  bmsBgaFiles?: Map<string, File>;
  /** 曲包所屬群組 ID（用於將同一首歌的不同模式/難度歸類） */
  songGroupId?: string;
  /** 「一拍炸場｜DROP HIT」引爆小節編號（從 1 起算，4/4 拍） */
  dropBars?: number[];
  /** 首次引爆教學提示文字（例如新手曲顯示「等圓圈合起來再按」） */
  dropTutorialHint?: string;
  /** 引爆 MAX 完美時疊加的高八度和弦 MIDI 音高（依曲目調性配置） */
  dropChordMidi?: number[];
}

/** 序列化儲存至 IndexedDB 或匯出 .pulse.json 的可儲存版本 */
export interface StoredCustomChart {
  id: string;
  title: string;
  artist: string;
  genre?: string;
  keyMode: KeyMode;
  bpm: number;
  durationMs: number;
  difficulty: DifficultyName;
  level: number;
  offsetMs: number;
  notes: ChartNote[];
  bpmEvents: BpmEvent[];
  proceduralTheme?: ProceduralTheme;
  youtubeVideoId?: string;
  thumbnailUrl?: string;
  createdAt: number;
  updatedAt: number;
}
