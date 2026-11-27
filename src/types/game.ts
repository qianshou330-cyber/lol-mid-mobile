import type { HeroId, SkillSlot } from './hero';
import type { Team } from './combat';

export type QualityLevel = 'low' | 'medium' | 'high';

export type MapTheme = 'mid' | 'aram';

export type LaneId = 'top' | 'mid' | 'bot';

export type RoleSlotId = 'top' | 'mid' | 'bot_adc' | 'bot_sup' | 'roam';

export type MatchPhase = 'select' | 'loading' | 'playing' | 'victory' | 'defeat';

export interface QualityPreset {
  label: string;
  maxDpr: number;
  shadows: boolean;
  shadowMapSize: number;
  particleBudget: number;
  antialias: boolean;
}

export type ItemCategory = 'physical' | 'magic' | 'defense' | 'boots';

export type AttackTargetMode = 'hero' | 'minion' | 'turret';

export interface ItemConfig {
  id: string;
  name: string;
  cost: number;
  category: ItemCategory;
  tier: 1 | 2;
  buildsFrom?: string[];
  ddragonItemId: string;
  localIconPath: string;
  shortStats: string;
  bonusAd?: number;
  bonusAp?: number;
  bonusHp?: number;
  bonusArmor?: number;
  bonusMr?: number;
  bonusMoveSpeed?: number;
  bonusAttackSpeed?: number;
}

export interface LockedTargetPortrait {
  uid: string;
  heroId: HeroId;
  name: string;
  hpRatio: number;
  locked: boolean;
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
  kind: 'hero' | 'turret' | 'inhibitor' | 'nexus' | 'minion';
  isPlayer?: boolean;
  heroId?: HeroId;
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

export interface TeamRosterSlot {
  uid: string;
  displayName: string;
  team: Team;
  role: RoleSlotId;
  lane: LaneId;
  heroId: HeroId;
  isHuman: boolean;
  skinId?: string;
  secondarySummoner: 'ignite' | 'heal';
}

export interface ScoreboardEntry {
  uid: string;
  displayName: string;
  heroId: HeroId;
  team: Team;
  lane: LaneId;
  role: RoleSlotId;
  isPlayer: boolean;
  level: number;
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  gold: number;
  alive: boolean;
  ownedItemIds: string[];
}

export interface HudSnapshot {
  elapsedSec: number;
  blueKills: number;
  redKills: number;
  playerKills: number;
  playerDeaths: number;
  playerAssists: number;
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
  canUseShop: boolean;
  recalling: boolean;
  recallProgress: number;
  respawnRemaining: number;
  playerHeroId: HeroId;
  enemyHeroId: HeroId;
  playerLane: LaneId;
  laneGuideActive: boolean;
  laneGuideWaypoints: { x: number; z: number }[];
  theme: MapTheme;
  passiveReady: boolean;
  skills: Record<SkillSlot, SkillHudState>;
  summoners: Record<SummonerSlot, SummonerHudState>;
  ownedItemIds: string[];
  recommendedItemIds: string[];
  lockedTargetUid: string | null;
  nearbyEnemyPortraits: LockedTargetPortrait[];
  minimapUnits: MinimapUnitDot[];
  scoreboard: ScoreboardEntry[];
  fps: number;
  quality: QualityLevel;
  winner: Team | null;
}
