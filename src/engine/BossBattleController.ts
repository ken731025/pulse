import type { JudgeGrade } from '../types/game';

export type BossAttackKind = 'none' | 'curtain' | 'tremble' | 'overdrive';

export interface BossProfile {
  name: string;
  accent: string;
  maxHp: number;
}

const BOSS_NAMES: readonly { minLv: number; name: string; accent: string }[] = [
  { minLv: 11, name: 'CHRONO OVERLORD', accent: '#facc15' },
  { minLv: 8, name: 'CRIMSON VALKYRIE', accent: '#fb7185' },
  { minLv: 5, name: 'NEON PHANTOM', accent: '#c084fc' },
  { minLv: 0, name: 'PULSE SENTINEL', accent: '#22d3ee' },
];

export interface BossSnapshot {
  enabled: boolean;
  name: string;
  accent: string;
  hp: number;
  maxHp: number;
  hpRatio: number;
  defeated: boolean;
  attack: BossAttackKind;
  attackLabel: string;
  lastHitMs: number;
  lastDamage: number;
  totalDamage: number;
  defeatedAtMs: number;
}

/**
 * 2027 BPM-Dynamic Boss Raid controller.
 * Turns any song into a cooperative visual battle against a BPM boss without breaking accuracy or touch safety.
 */
export class BossBattleController {
  public readonly enabled: boolean;
  public readonly name: string;
  public readonly accent: string;
  public readonly maxHp: number;

  public hp: number;
  public defeated = false;
  public defeatedAtMs = -9999;
  public lastHitMs = -9999;
  public lastDamage = 0;
  public totalDamage = 0;
  public attack: BossAttackKind = 'none';
  public attackLabel = '';
  public attackUntilMs = -9999;
  private nextAttackBar = 8;

  constructor(enabled: boolean, totalNotes: number, level: number, customTitle?: string) {
    this.enabled = Boolean(enabled);
    const tier = BOSS_NAMES.find((b) => level >= b.minLv) ?? BOSS_NAMES[BOSS_NAMES.length - 1];
    this.name = customTitle ? `${tier.name}` : tier.name;
    this.accent = tier.accent;
    // Calibrated so solid play (~75%+ hits with Fever) defeats the boss before song end.
    this.maxHp = Math.max(800, Math.round(Math.max(40, totalNotes) * 14));
    this.hp = this.maxHp;
  }

  public onJudge(
    grade: JudgeGrade,
    feverMultiplier: number,
    burstActive: boolean,
    visualNowMs: number
  ): void {
    if (!this.enabled || this.defeated) return;
    const baseDmg =
      grade === 'P-GREAT' ? 18 : grade === 'GREAT' ? 13 : grade === 'GOOD' ? 6 : 0;

    if (baseDmg <= 0) {
      // Minor boss regen pressure only (never unfair fail).
      this.hp = Math.min(this.maxHp, this.hp + 8);
      return;
    }

    const mult = 1 + (Math.max(1, feverMultiplier) - 1) * 0.25 + (burstActive ? 0.55 : 0);
    const dmg = Math.round(baseDmg * mult);
    this.hp = Math.max(0, this.hp - dmg);
    this.totalDamage += dmg;
    this.lastDamage = dmg;
    this.lastHitMs = visualNowMs;

    if (this.hp <= 0) {
      this.defeated = true;
      this.defeatedAtMs = visualNowMs;
      this.attack = 'none';
      this.attackLabel = '';
    }
  }

  public update(songTimeMs: number, bpm: number, visualNowMs: number): void {
    if (!this.enabled || this.defeated) {
      this.attack = 'none';
      this.attackLabel = '';
      return;
    }
    const barMs = (60_000 / Math.max(60, bpm)) * 4;
    const bar = Math.floor(Math.max(0, songTimeMs) / barMs) + 1;

    if (bar >= this.nextAttackBar && songTimeMs > 6000) {
      this.nextAttackBar = bar + 8;
      const cycle = Math.floor(bar / 8) % 3;
      if (cycle === 1) {
        this.attack = 'tremble';
        this.attackLabel = 'BOSS 震盪波！';
        this.attackUntilMs = visualNowMs + 2400;
      } else if (cycle === 2) {
        this.attack = 'curtain';
        this.attackLabel = '暗影簾幕！';
        this.attackUntilMs = visualNowMs + 3200;
      } else {
        this.attack = 'overdrive';
        this.attackLabel = 'BOSS 狂暴！';
        this.attackUntilMs = visualNowMs + 2800;
      }
    }

    if (this.attack !== 'none' && visualNowMs > this.attackUntilMs) {
      this.attack = 'none';
      this.attackLabel = '';
    }
  }

  public getSnapshot(): BossSnapshot {
    return {
      enabled: this.enabled,
      name: this.name,
      accent: this.accent,
      hp: this.hp,
      maxHp: this.maxHp,
      hpRatio: this.maxHp > 0 ? Math.max(0, Math.min(1, this.hp / this.maxHp)) : 0,
      defeated: this.defeated,
      attack: this.attack,
      attackLabel: this.attackLabel,
      lastHitMs: this.lastHitMs,
      lastDamage: this.lastDamage,
      totalDamage: this.totalDamage,
      defeatedAtMs: this.defeatedAtMs,
    };
  }

  public reset(): void {
    this.hp = this.maxHp;
    this.defeated = false;
    this.defeatedAtMs = -9999;
    this.lastHitMs = -9999;
    this.lastDamage = 0;
    this.totalDamage = 0;
    this.attack = 'none';
    this.attackLabel = '';
    this.attackUntilMs = -9999;
    this.nextAttackBar = 8;
  }
}
