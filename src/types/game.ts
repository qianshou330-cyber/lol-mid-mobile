import type { HeroId, SkillSlot } from './hero';
import type { Team } from './combat';

export type QualityLevel = 'low' | 'medium' | 'high';

export type MapTheme = 'mid' | 'aram';

export type MatchPhase = 'select' | 'loading' | 'playing' | 'victory' | 'defeat';

export interface QualityPreset {
  label: string;
  maxDpr: number;
  shadows: boolean;
  shadowMapSize: number;
  particleBudget: number;
  antialias: boolean;
}

export interface ItemConfig {
  id: string;
  name: string;
  cost: number;
  ddragonItemId: string;
  localIconPath: string;
  shortStats: string;
  bonusAd?: number;
  bonusAp?: number;
  bonusHp?: number;
  bonusArmor?: number;
  bonusMoveSpeed?: number;
  bonusAttackSpeed?: number;
}

export interface SkillHudState {
  slot: SkillSlot;
  name: string;
  rank: number;
  cooldownRemaining: number;
  cooldownTotal: number;
  cost: number;
  canCast: boolean;
  canLevelUp: boolean;
  recastActive: boolean;
  recastLabel?: string;
  badgeText?: string;
  isPassive?: boolean;
  /** Optional dynamic official icon override (e.g. Yasuo Q3 tornado, Zed W2 swap, Yasuo R grey) */
  dynamicIconPath?: string;
}

export interface MinimapUnitDot {
  x: number;
  z: number;
  team: Team;
  kind: 'hero' | 'turret' | 'minion';
}

export type SummonerSpellId = 'flash' | 'ignite' | 'heal';

export type SummonerSlot = 'D' | 'F';

export interface SummonerHudState {
  slot: SummonerSlot;
  id: SummonerSpellId;
  name: string;
  cooldownRemaining: number;
  cooldownTotal: number;
  canCast: boolean;
}

export interface HudSnapshot {
  elapsedSec: number;
  blueKills: number;
  redKills: number;
  cs: number;
  gold: number;
  level: number;
  xpRatio: number;
  skillPoints: number;
  hp: number;
  maxHp: number;
  shield: number;
  resource: number;
  maxResource: number;
  resourceType: string;
  ad: number;
  ap: number;
  moveSpeed: number;
  armor: number;
  recalling: boolean;
  recallProgress: number;
  respawnRemaining: number;
  playerHeroId: HeroId;
  enemyHeroId: HeroId;
  theme: MapTheme;
  passiveReady: boolean;
  skills: Record<SkillSlot, SkillHudState>;
  summoners: Record<SummonerSlot, SummonerHudState>;
  ownedItemIds: string[];
  minimapUnits: MinimapUnitDot[];
  fps: number;
  quality: QualityLevel;
  winner: Team | null;
}
