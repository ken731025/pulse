import { getHitEffect, getHitIntensity, type HitEffectId, type HitIntensity } from './HitEffects';
import { getLaneSkin, type LaneSkinId } from './LaneSkins';
import { getNoteSkin, type NoteSkinId } from './NoteSkins';

export interface AppearancePreset {
  id: string;
  name: string;
  tag: string;
  noteSkin: NoteSkinId;
  laneSkin: LaneSkinId;
  hitEffect: HitEffectId;
  hitIntensity: HitIntensity;
  laneOpacity?: number;
  lanePatternOpacity?: number;
}

export const THEME_PRESETS: readonly AppearancePreset[] = [
  {
    id: 'classic-arcade',
    name: '原版街機',
    tag: '經典',
    noteSkin: 'classic',
    laneSkin: 'classic',
    hitEffect: 'classic',
    hitIntensity: 'normal',
    laneOpacity: 0.78,
    lanePatternOpacity: 1,
  },
  {
    id: 'sakura-matsuri',
    name: '夜櫻祭典',
    tag: '和風',
    noteSkin: 'crown',
    laneSkin: 'sakura-night',
    hitEffect: 'sakura',
    hitIntensity: 'normal',
    laneOpacity: 0.84,
    lanePatternOpacity: 1,
  },
  {
    id: 'cyber-pulse',
    name: '賽博電音',
    tag: '霓虹',
    noteSkin: 'plasma',
    laneSkin: 'cyber-grid',
    hitEffect: 'arc',
    hitIntensity: 'strong',
    laneOpacity: 0.82,
    lanePatternOpacity: 0.95,
  },
  {
    id: 'gold-vip-hall',
    name: '黃金殿堂',
    tag: '奢華',
    noteSkin: 'nova',
    laneSkin: 'gold-vip',
    hitEffect: 'crown',
    hitIntensity: 'strong',
    laneOpacity: 0.86,
    lanePatternOpacity: 1,
  },
  {
    id: 'obsidian-pro',
    name: '曜石競賽',
    tag: '高對比',
    noteSkin: 'solid',
    laneSkin: 'obsidian',
    hitEffect: 'target',
    hitIntensity: 'soft',
    laneOpacity: 0.92,
    lanePatternOpacity: 0.65,
  },
  {
    id: 'aurora-dream',
    name: '極光幻夢',
    tag: '奇幻',
    noteSkin: 'prism',
    laneSkin: 'aurora',
    hitEffect: 'aurora',
    hitIntensity: 'normal',
    laneOpacity: 0.8,
    lanePatternOpacity: 0.95,
  },
  {
    id: 'synth-sunset',
    name: '蒸汽浪潮',
    tag: '復古',
    noteSkin: 'orbit',
    laneSkin: 'synthwave',
    hitEffect: 'planet',
    hitIntensity: 'normal',
    laneOpacity: 0.82,
    lanePatternOpacity: 0.95,
  },
  {
    id: 'retro-pixel',
    name: '像素機台',
    tag: '街機',
    noteSkin: 'heart',
    laneSkin: 'retro-crt',
    hitEffect: 'coin',
    hitIntensity: 'normal',
    laneOpacity: 0.88,
    lanePatternOpacity: 0.9,
  },
];

const FAVORITES_KEY = 'pulse_appearance_favorites_v1';

export function clampPatternOpacity(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 1;
  return Math.max(0, Math.min(1, value));
}

export function clampLaneOpacity(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0.78;
  return Math.max(0.35, Math.min(0.96, value));
}

export function sanitizePreset(raw: unknown): AppearancePreset | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !obj.id.trim()) return null;
  if (typeof obj.name !== 'string' || !obj.name.trim()) return null;
  return {
    id: obj.id.slice(0, 48),
    name: obj.name.trim().slice(0, 18),
    tag: typeof obj.tag === 'string' && obj.tag.trim() ? obj.tag.trim().slice(0, 8) : '自訂',
    noteSkin: getNoteSkin(obj.noteSkin).id,
    laneSkin: getLaneSkin(obj.laneSkin).id,
    hitEffect: getHitEffect(obj.hitEffect).id,
    hitIntensity: getHitIntensity(obj.hitIntensity),
    laneOpacity: typeof obj.laneOpacity === 'number' ? clampLaneOpacity(obj.laneOpacity) : undefined,
    lanePatternOpacity:
      typeof obj.lanePatternOpacity === 'number'
        ? clampPatternOpacity(obj.lanePatternOpacity)
        : undefined,
  };
}

export function loadFavoritePresets(): AppearancePreset[] {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(sanitizePreset).filter((p): p is AppearancePreset => p !== null).slice(0, 12);
  } catch {
    return [];
  }
}

export function saveFavoritePresets(list: readonly AppearancePreset[]): void {
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(list.slice(0, 12)));
  } catch {
    // ignore quota / privacy errors
  }
}
