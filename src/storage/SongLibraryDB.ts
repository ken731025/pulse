import type { StoredCustomChart } from '../types/chart';
import { clampSuddenPlusRatio } from '../engine/ChartModifiers';
import { clampOffsetMs } from '../engine/OffsetDiagnostics';
import { getNoteSkin } from '../engine/NoteSkins';
import { getLaneSkin } from '../engine/LaneSkins';
import { getHitEffect, getHitIntensity } from '../engine/HitEffects';
import { clampLaneOpacity, clampPatternOpacity } from '../engine/ThemePresets';
import {
  DEFAULT_SETTINGS,
  type BestRecord,
  type ClearRank,
  type PlayerSettings,
  type PlayResult,
} from '../types/game';

const DB_NAME = 'pulse_bm98_db';
const DB_VERSION = 1;
const STORE_RECORDS = 'records';
const STORE_CUSTOM_CHARTS = 'custom_charts';
const SETTINGS_KEY = 'pulse_bm98_settings_v2';
const LEGACY_SETTINGS_KEY = 'pulse_bm98_settings_v1';
const CHART_OFFSETS_KEY = 'pulse_chart_offsets_v1';

const RANK_ORDER: Record<ClearRank, number> = {
  AAA: 7,
  AA: 6,
  A: 5,
  B: 4,
  C: 3,
  D: 2,
  F: 1,
};

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_RECORDS)) {
        db.createObjectStore(STORE_RECORDS, { keyPath: 'chartId' });
      }
      if (!db.objectStoreNames.contains(STORE_CUSTOM_CHARTS)) {
        db.createObjectStore(STORE_CUSTOM_CHARTS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function loadSettings(): PlayerSettings {
  try {
    let raw = localStorage.getItem(SETTINGS_KEY);
    let migratedFromLegacy = false;
    if (!raw) {
      raw = localStorage.getItem(LEGACY_SETTINGS_KEY);
      migratedFromLegacy = Boolean(raw);
    }
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Omit<Partial<PlayerSettings>, 'gaugeMode'> & {
      gaugeMode?: string;
    };
    // 相容舊版 arcade-hard 自動對應至 ex-hard
    const normalizedGaugeMode =
      parsed.gaugeMode === 'arcade-hard'
        ? 'ex-hard'
        : (parsed.gaugeMode as PlayerSettings['gaugeMode'] | undefined) ?? DEFAULT_SETTINGS.gaugeMode;
    const normalizedPartyMode: PlayerSettings['partyMode'] =
      parsed.partyMode === 'solo' ||
      parsed.partyMode === 'coop-2p' ||
      parsed.partyMode === 'versus-split' ||
      parsed.partyMode === 'tabletop-180'
        ? parsed.partyMode
        : DEFAULT_SETTINGS.partyMode;

    const normalizedInstrument: PlayerSettings['harmonicInstrument'] =
      parsed.harmonicInstrument === 'off' ||
      parsed.harmonicInstrument === 'piano' ||
      parsed.harmonicInstrument === 'eurobeat' ||
      parsed.harmonicInstrument === 'chiptune'
        ? parsed.harmonicInstrument
        : DEFAULT_SETTINGS.harmonicInstrument;

    const normalizedTrackStyle: PlayerSettings['trackStyle'] =
      parsed.trackStyle === 'auto' ||
      parsed.trackStyle === 'bm98-classic' ||
      parsed.trackStyle === 'touch-wide'
        ? parsed.trackStyle
        : DEFAULT_SETTINGS.trackStyle;

    const normalizedScratchSide: PlayerSettings['scratchSide'] =
      parsed.scratchSide === 'right' || parsed.scratchSide === 'left'
        ? parsed.scratchSide
        : DEFAULT_SETTINGS.scratchSide;

    const normalizedOneHandMode: PlayerSettings['oneHandMode'] =
      parsed.oneHandMode === 'off' ||
      parsed.oneHandMode === 'left' ||
      parsed.oneHandMode === 'right'
        ? parsed.oneHandMode
        : DEFAULT_SETTINGS.oneHandMode;

    const normalizedJudgeLineOffsetPx =
      typeof parsed.judgeLineOffsetPx === 'number' && Number.isFinite(parsed.judgeLineOffsetPx)
        ? Math.max(0, Math.min(90, parsed.judgeLineOffsetPx))
        : DEFAULT_SETTINGS.judgeLineOffsetPx;

    const normalizedLaneMod: PlayerSettings['laneMod'] =
      parsed.laneMod === 'off' ||
      parsed.laneMod === 'mirror' ||
      parsed.laneMod === 'random' ||
      parsed.laneMod === 's-random'
        ? parsed.laneMod
        : DEFAULT_SETTINGS.laneMod;

    const normalizedSuddenPlusRatio = clampSuddenPlusRatio(parsed.suddenPlusRatio);

    const normalizedAutoScratch =
      typeof parsed.autoScratch === 'boolean'
        ? parsed.autoScratch
        : DEFAULT_SETTINGS.autoScratch;

    const merged: PlayerSettings = {
      ...DEFAULT_SETTINGS,
      ...parsed,
      offsetMs: clampOffsetMs(
        typeof parsed.offsetMs === 'number' ? parsed.offsetMs : DEFAULT_SETTINGS.offsetMs
      ),
      gaugeMode: normalizedGaugeMode,
      trackStyle: normalizedTrackStyle,
      noteSkin: getNoteSkin(parsed.noteSkin).id,
      laneSkin: getLaneSkin(parsed.laneSkin).id,
      laneOpacity: clampLaneOpacity(parsed.laneOpacity),
      lanePatternOpacity: clampPatternOpacity(parsed.lanePatternOpacity),
      showTimingBar:
        typeof parsed.showTimingBar === 'boolean'
          ? parsed.showTimingBar
          : DEFAULT_SETTINGS.showTimingBar,
      feverEnabled:
        typeof parsed.feverEnabled === 'boolean'
          ? parsed.feverEnabled
          : DEFAULT_SETTINGS.feverEnabled,
      feverBurstEnabled:
        typeof parsed.feverBurstEnabled === 'boolean'
          ? parsed.feverBurstEnabled
          : DEFAULT_SETTINGS.feverBurstEnabled,
      bossModeEnabled:
        typeof parsed.bossModeEnabled === 'boolean'
          ? parsed.bossModeEnabled
          : DEFAULT_SETTINGS.bossModeEnabled,
      clapModeEnabled:
        typeof parsed.clapModeEnabled === 'boolean'
          ? parsed.clapModeEnabled
          : DEFAULT_SETTINGS.clapModeEnabled,
      showOnlineOpponentView:
        typeof parsed.showOnlineOpponentView === 'boolean'
          ? parsed.showOnlineOpponentView
          : DEFAULT_SETTINGS.showOnlineOpponentView,
      hitEffect: getHitEffect(parsed.hitEffect).id,
      hitIntensity: getHitIntensity(parsed.hitIntensity),
      scratchSide: normalizedScratchSide,
      survivalMissLimit: parsed.survivalMissLimit ?? DEFAULT_SETTINGS.survivalMissLimit,
      playerName:
        typeof parsed.playerName === 'string' && parsed.playerName.trim().length > 0
          ? parsed.playerName
          : DEFAULT_SETTINGS.playerName,
      partyMode: normalizedPartyMode,
      harmonicInstrument: normalizedInstrument,
      arcadeCabinetMode:
        typeof parsed.arcadeCabinetMode === 'boolean'
          ? parsed.arcadeCabinetMode
          : DEFAULT_SETTINGS.arcadeCabinetMode,
      gyroScratchEnabled:
        typeof parsed.gyroScratchEnabled === 'boolean'
          ? parsed.gyroScratchEnabled
          : DEFAULT_SETTINGS.gyroScratchEnabled,
      wheelScratchEnabled:
        typeof parsed.wheelScratchEnabled === 'boolean'
          ? parsed.wheelScratchEnabled
          : DEFAULT_SETTINGS.wheelScratchEnabled,
      mvBridgeEnabled:
        typeof parsed.mvBridgeEnabled === 'boolean'
          ? parsed.mvBridgeEnabled
          : DEFAULT_SETTINGS.mvBridgeEnabled,
      chronoWarpEnabled:
        typeof parsed.chronoWarpEnabled === 'boolean'
          ? parsed.chronoWarpEnabled
          : DEFAULT_SETTINGS.chronoWarpEnabled,
      normalizeHiSpeed:
        typeof parsed.normalizeHiSpeed === 'boolean'
          ? parsed.normalizeHiSpeed
          : DEFAULT_SETTINGS.normalizeHiSpeed,
      judgeLineOffsetPx: normalizedJudgeLineOffsetPx,
      oneHandMode: normalizedOneHandMode,
      hapticsEnabled:
        typeof parsed.hapticsEnabled === 'boolean'
          ? parsed.hapticsEnabled
          : DEFAULT_SETTINGS.hapticsEnabled,
      laneMod: normalizedLaneMod,
      suddenPlusRatio: normalizedSuddenPlusRatio,
      autoScratch: normalizedAutoScratch,
      keyBindings: {
        '5k+s': {
          ...DEFAULT_SETTINGS.keyBindings['5k+s'],
          ...(parsed.keyBindings?.['5k+s'] ?? {}),
        },
        '4k': {
          ...DEFAULT_SETTINGS.keyBindings['4k'],
          ...(parsed.keyBindings?.['4k'] ?? {}),
        },
      },
    };
    // 從 v1 升級時將預設左 Shift 轉盤自動遷移為空白鍵 Space
    if (migratedFromLegacy && merged.keyBindings['5k+s'].lanes[0] === 'ShiftLeft') {
      merged.keyBindings['5k+s'].lanes[0] = 'Space';
      merged.keyBindings['5k+s'].scratchAlt = 'ShiftLeft';
      saveSettings(merged);
    }
    return merged;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function loadChartOffsets(): Record<string, number> {
  try {
    const raw = localStorage.getItem(CHART_OFFSETS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function saveChartOffset(chartId: string, offsetMs: number): void {
  try {
    const all = loadChartOffsets();
    all[chartId] = offsetMs;
    localStorage.setItem(CHART_OFFSETS_KEY, JSON.stringify(all));
  } catch {
    // ignore
  }
}

export function saveSettings(settings: PlayerSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // 忽略隱私模式或配額錯誤
  }
}

export async function getAllBestRecords(): Promise<Record<string, BestRecord>> {
  try {
    const db = await openDatabase();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_RECORDS, 'readonly');
      const store = tx.objectStore(STORE_RECORDS);
      const req = store.getAll();
      req.onsuccess = () => {
        const map: Record<string, BestRecord> = {};
        for (const rec of req.result as BestRecord[]) {
          map[rec.chartId] = rec;
        }
        resolve(map);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return {};
  }
}

export async function savePlayResult(result: PlayResult): Promise<BestRecord | null> {
  try {
    const db = await openDatabase();
    const existing = await new Promise<BestRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_RECORDS, 'readonly');
      const req = tx.objectStore(STORE_RECORDS).get(result.chartId);
      req.onsuccess = () => resolve(req.result as BestRecord | undefined);
      req.onerror = () => reject(req.error);
    });

    const merged: BestRecord = existing
      ? {
          chartId: result.chartId,
          bestScore: Math.max(existing.bestScore, result.score),
          bestAccuracy: Math.max(existing.bestAccuracy, result.accuracy),
          bestRank:
            RANK_ORDER[result.rank] > RANK_ORDER[existing.bestRank]
              ? result.rank
              : existing.bestRank,
          maxCombo: Math.max(existing.maxCombo, result.maxCombo),
          cleared: existing.cleared || result.cleared,
          fullCombo: existing.fullCombo || result.fullCombo,
          playCount: existing.playCount + 1,
          updatedAt: Date.now(),
        }
      : {
          chartId: result.chartId,
          bestScore: result.score,
          bestAccuracy: result.accuracy,
          bestRank: result.rank,
          maxCombo: result.maxCombo,
          cleared: result.cleared,
          fullCombo: result.fullCombo,
          playCount: 1,
          updatedAt: Date.now(),
        };

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_RECORDS, 'readwrite');
      tx.objectStore(STORE_RECORDS).put(merged);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return merged;
  } catch {
    return null;
  }
}

export async function getAllCustomCharts(): Promise<StoredCustomChart[]> {
  try {
    const db = await openDatabase();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_CUSTOM_CHARTS, 'readonly');
      const req = tx.objectStore(STORE_CUSTOM_CHARTS).getAll();
      req.onsuccess = () => resolve((req.result as StoredCustomChart[]) ?? []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveCustomChart(chart: StoredCustomChart): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CUSTOM_CHARTS, 'readwrite');
      tx.objectStore(STORE_CUSTOM_CHARTS).put(chart);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function deleteCustomChart(id: string): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CUSTOM_CHARTS, 'readwrite');
      tx.objectStore(STORE_CUSTOM_CHARTS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}
