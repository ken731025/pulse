import type { PulseChart } from '../types/chart';
import type { PlayResult } from '../types/game';

export interface DanCourse {
  id: string;
  name: string;
  rankBadge: string;
  levelLabel: string;
  accent: string;
  description: string;
  preferredChartIds: readonly string[];
  rewardTitle: string;
  rewardXp: number;
}

export interface DanProgressRecord {
  courseId: string;
  cleared: boolean;
  bestAvgAccuracy: number;
  bestRemainingGauge: number;
  clearedAt: number;
}

export interface SeasonReward {
  tier: number;
  xpRequired: number;
  label: string;
  kind: 'title' | 'frame' | 'badge';
  value: string;
}

export interface Season2027State {
  xp: number;
  totalPlays: number;
  bossWins: number;
  unlockedTitles: string[];
  equippedTitle: string;
  danRecords: Record<string, DanProgressRecord>;
}

const SEASON_KEY = 'pulse_bm98_season2027_v1';

export const DAN_COURSES: readonly DanCourse[] = [
  {
    id: 'dan-1kyu',
    name: '一級 • 入門覺醒',
    rankBadge: '一級',
    levelLabel: 'LV.1 – 5',
    accent: '#34d399',
    description: '4 首連戰共用血條，熟悉 5K+S / 4K 基礎節奏與轉盤。',
    preferredChartIds: ['orig-soda-rocket', 'demo-midnight-groove', 'orig-brass-bandit', 'demo-neon-pulse-98'],
    rewardTitle: '節奏新星',
    rewardXp: 300,
  },
  {
    id: 'dan-1dan',
    name: '初段 • 街機突破',
    rankBadge: '初段',
    levelLabel: 'LV.5 – 7',
    accent: '#38bdf8',
    description: '穩住連打與長押切換，邁向正統 BM98 段位認證。',
    preferredChartIds: ['demo-neon-pulse-98', 'demo-cyber-drift', 'orig-brass-bandit', 'bms-cranky-j219-4k'],
    rewardTitle: '街機挑戰者',
    rewardXp: 520,
  },
  {
    id: 'dan-5dan',
    name: '五段 • 疾風連打',
    rankBadge: '五段',
    levelLabel: 'LV.7 – 10',
    accent: '#c084fc',
    description: '高速 BPM 與高密度切分連打，考驗耐力與穩定度。',
    preferredChartIds: ['demo-cyber-drift', 'bms-cranky-j219-5k+s', 'orig-event-horizon-180', 'yt-flower-dance-hard'],
    rewardTitle: '疾風鍵神',
    rewardXp: 800,
  },
  {
    id: 'dan-kaiden',
    name: '皆傳 • 2027 傳說',
    rankBadge: '皆傳',
    levelLabel: 'LV.9 – 13',
    accent: '#facc15',
    description: 'PULSE 最高榮譽四連戰！通關解鎖傳說金色稱號。',
    preferredChartIds: ['bms-cranky-j219-5k+s', 'orig-event-horizon-180', 'yt-flower-dance-master', 'yt-croatian'],
    rewardTitle: '2027 皆傳宗師',
    rewardXp: 1500,
  },
];

export const SEASON_2027_REWARDS: readonly SeasonReward[] = [
  { tier: 1, xpRequired: 0, label: '新手徽章', kind: 'title', value: 'PULSE 玩家' },
  { tier: 2, xpRequired: 200, label: '初試啼聲', kind: 'badge', value: 'SPARK' },
  { tier: 3, xpRequired: 450, label: '節拍獵人', kind: 'title', value: '節拍獵人' },
  { tier: 5, xpRequired: 900, label: '霓虹邊框', kind: 'frame', value: 'NEON' },
  { tier: 7, xpRequired: 1500, label: '深夜狂熱者', kind: 'title', value: '深夜狂熱者' },
  { tier: 10, xpRequired: 2400, label: 'FEVER 主宰', kind: 'title', value: 'FEVER 主宰' },
  { tier: 12, xpRequired: 3200, label: '稜鏡框', kind: 'frame', value: 'PRISM' },
  { tier: 15, xpRequired: 4500, label: '屠龍勇者', kind: 'title', value: '屠龍勇者' },
  { tier: 18, xpRequired: 6000, label: '2027 王牌', kind: 'badge', value: 'ACE27' },
  { tier: 20, xpRequired: 7500, label: '2027 音遊傳奇', kind: 'title', value: '2027 音遊傳奇' },
];

export function resolveCourseCharts(course: DanCourse, available: readonly PulseChart[]): PulseChart[] {
  const picked: PulseChart[] = [];
  const usedIds = new Set<string>();
  const usedGroups = new Set<string>();
  const targetMinLv = course.id === 'dan-kaiden' ? 9 : course.id === 'dan-5dan' ? 7 : course.id === 'dan-1dan' ? 5 : 1;

  for (const key of course.preferredChartIds) {
    const matches = available.filter(
      (c) =>
        !usedIds.has(c.id) &&
        !usedGroups.has(c.songGroupId ?? c.id) &&
        (c.id === key || c.songGroupId === key || c.id.includes(key))
    );
    if (matches.length === 0) continue;
    matches.sort((a, b) => Math.abs(a.level - targetMinLv) - Math.abs(b.level - targetMinLv));
    const found = matches[0];
    picked.push(found);
    usedIds.add(found.id);
    usedGroups.add(found.songGroupId ?? found.id);
  }
  if (picked.length < 4) {
    const sorted = [...available].sort((a, b) => Math.abs(a.level - targetMinLv) - Math.abs(b.level - targetMinLv));
    for (const c of sorted) {
      if (usedIds.has(c.id) || usedGroups.has(c.songGroupId ?? c.id)) continue;
      picked.push(c);
      usedIds.add(c.id);
      usedGroups.add(c.songGroupId ?? c.id);
      if (picked.length >= 4) break;
    }
  }
  return picked.slice(0, 4);
}

export function loadSeason2027State(): Season2027State {
  try {
    const raw = localStorage.getItem(SEASON_KEY);
    if (!raw) {
      return {
        xp: 0,
        totalPlays: 0,
        bossWins: 0,
        unlockedTitles: ['PULSE 玩家'],
        equippedTitle: 'PULSE 玩家',
        danRecords: {},
      };
    }
    const o = JSON.parse(raw) as Partial<Season2027State>;
    const titles = Array.isArray(o.unlockedTitles) && o.unlockedTitles.length > 0
      ? o.unlockedTitles.filter((t): t is string => typeof t === 'string')
      : ['PULSE 玩家'];
    return {
      xp: typeof o.xp === 'number' && Number.isFinite(o.xp) ? Math.max(0, Math.round(o.xp)) : 0,
      totalPlays: typeof o.totalPlays === 'number' ? Math.max(0, Math.round(o.totalPlays)) : 0,
      bossWins: typeof o.bossWins === 'number' ? Math.max(0, Math.round(o.bossWins)) : 0,
      unlockedTitles: titles,
      equippedTitle: typeof o.equippedTitle === 'string' && titles.includes(o.equippedTitle) ? o.equippedTitle : titles[0],
      danRecords: o.danRecords && typeof o.danRecords === 'object' ? o.danRecords : {},
    };
  } catch {
    return {
      xp: 0,
      totalPlays: 0,
      bossWins: 0,
      unlockedTitles: ['PULSE 玩家'],
      equippedTitle: 'PULSE 玩家',
      danRecords: {},
    };
  }
}

export function saveSeason2027State(state: Season2027State): void {
  try {
    localStorage.setItem(SEASON_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

export function getSeasonTierInfo(xp: number): {
  tier: number;
  currentXp: number;
  nextXp: number;
  progress01: number;
  maxed: boolean;
} {
  let current = SEASON_2027_REWARDS[0];
  let next: SeasonReward | null = null;
  for (let i = 0; i < SEASON_2027_REWARDS.length; i++) {
    const r = SEASON_2027_REWARDS[i];
    if (xp >= r.xpRequired) {
      current = r;
      next = SEASON_2027_REWARDS[i + 1] ?? null;
    }
  }
  if (!next) {
    return { tier: 20, currentXp: xp, nextXp: current.xpRequired, progress01: 1, maxed: true };
  }
  const span = Math.max(1, next.xpRequired - current.xpRequired);
  return {
    tier: current.tier,
    currentXp: xp,
    nextXp: next.xpRequired,
    progress01: Math.max(0, Math.min(1, (xp - current.xpRequired) / span)),
    maxed: false,
  };
}

export function computeSeasonXpForResult(result: PlayResult): number {
  let xp = 45;
  if (result.cleared) xp += 55;
  if (result.fullCombo) xp += 90;
  if (result.rank === 'AAA') xp += 85;
  else if (result.rank === 'AA') xp += 55;
  else if (result.rank === 'A') xp += 30;
  if ((result.maxFeverLevel ?? 1) >= 5) xp += 40;
  else if ((result.maxFeverLevel ?? 1) >= 3) xp += 20;
  if (result.bossDefeated) xp += 120;
  return xp;
}

export function applyPlayResultToSeason(
  prev: Season2027State,
  result: PlayResult
): { next: Season2027State; xpGained: number; newlyUnlocked: string[] } {
  const xpGained = computeSeasonXpForResult(result);
  const nextXp = prev.xp + xpGained;
  const titles = new Set(prev.unlockedTitles);
  const newlyUnlocked: string[] = [];

  for (const r of SEASON_2027_REWARDS) {
    if (r.kind === 'title' && nextXp >= r.xpRequired && !titles.has(r.value)) {
      titles.add(r.value);
      newlyUnlocked.push(r.value);
    }
  }

  const next: Season2027State = {
    ...prev,
    xp: nextXp,
    totalPlays: prev.totalPlays + 1,
    bossWins: prev.bossWins + (result.bossDefeated ? 1 : 0),
    unlockedTitles: Array.from(titles),
  };
  return { next, xpGained, newlyUnlocked };
}

export function recordDanCourseOutcome(
  prev: Season2027State,
  courseId: string,
  cleared: boolean,
  avgAccuracy: number,
  remainingGauge: number
): Season2027State {
  const course = DAN_COURSES.find((c) => c.id === courseId);
  const existing = prev.danRecords[courseId];
  const titles = new Set(prev.unlockedTitles);
  let bonusXp = 0;

  if (cleared && course) {
    if (!titles.has(course.rewardTitle)) {
      titles.add(course.rewardTitle);
    }
    if (!existing?.cleared) {
      bonusXp = course.rewardXp;
    }
  }

  const nextRec: DanProgressRecord = {
    courseId,
    cleared: Boolean(cleared || existing?.cleared),
    bestAvgAccuracy: Math.max(existing?.bestAvgAccuracy ?? 0, avgAccuracy),
    bestRemainingGauge: Math.max(existing?.bestRemainingGauge ?? 0, remainingGauge),
    clearedAt: cleared ? Date.now() : existing?.clearedAt ?? 0,
  };

  return {
    ...prev,
    xp: prev.xp + bonusXp,
    unlockedTitles: Array.from(titles),
    danRecords: {
      ...prev.danRecords,
      [courseId]: nextRec,
    },
  };
}
