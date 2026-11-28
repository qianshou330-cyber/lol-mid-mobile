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

export type BootEnchantId = 'stasis' | 'quicksilver' | 'protobelt';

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
  /** Wild Rift v2.2.0 extended combat stats */
  bonusCritChance?: number; // 0..1 (e.g. 0.25 = 25%)
  bonusCritDamage?: number; // additive multiplier bonus (e.g. 0.30 -> 205% crit dmg)
  bonusArmorPen?: number; // flat armor penetration
  bonusMagicPen?: number; // flat magic penetration
  bonusLifesteal?: number; // 0..1 lifesteal/omnivamp ratio
  bonusAbilityHaste?: number; // Wild Rift Ability Haste: CD = base / (1 + haste/100)
  /** Boot Enchantment / Active Item capability (Zhonya Stasis / Quicksilver / Protobelt) */
  enchantId?: BootEnchantId;
  enchantName?: string;
  enchantCooldownSec?: number;
  enchantDesc?: string;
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

export type JungleCampKind =
  | 'red'
  | 'blue'
  | 'crab'
  | 'dragon'
  | 'herald'
  | 'baron'
  | 'gromp'
  | 'wolf'
  | 'raptor'
  | 'krug';

export type PingKind = 'attack' | 'retreat' | 'omw' | 'assist';

export interface MinimapVisionCircle {
  x: number;
  z: number;
  radius: number;
}

export interface MinimapPingRipple {
  id: number;
  kind: PingKind;
  x: number;
  z: number;
  age: number;
  duration: number;
}

export interface MinimapUnitDot {
  x: number;
  z: number;
  team: Team;
  kind: 'hero' | 'turret' | 'inhibitor' | 'nexus' | 'minion' | 'monster' | 'ward' | 'plant';
  isPlayer?: boolean;
  heroId?: HeroId;
  campKind?: JungleCampKind;
  plantKind?: 'honeyfruit' | 'blastcone' | 'scryer';
  dead?: boolean;
  /** Remaining respawn countdown seconds for unspawned jungle camps & epic objectives */
  respawnSec?: number;
}

export type SecondarySummonerId = 'ignite' | 'heal' | 'smite';

export type SummonerSpellId = 'flash' | SecondarySummonerId;

export type SummonerSlot = 'D' | 'F';

export interface SummonerHudState {
  slot: SummonerSlot;
  id: SummonerSpellId;
  name: string;
  cooldownRemaining: number;
  cooldownTotal: number;
  canCast: boolean;
}

export type KeystoneId = 'conqueror' | 'electrocute' | 'lethal_tempo' | 'grasp';

export interface QuickChatMessage {
  id: number;
  senderName: string;
  team: Team;
  text: string;
  timestamp: number;
}

export interface SurrenderVoteState {
  active: boolean;
  team: Team;
  yesCount: number;
  noCount: number;
  needed: number;
  remainingSec: number;
  localVoted: boolean;
}

export interface TeamRosterSlot {
  uid: string;
  displayName: string;
  team: Team;
  role: RoleSlotId;
  lane: LaneId;
  heroId: HeroId;
  isHuman: boolean;
  peerId?: string;
  skinId?: string;
  secondarySummoner: SecondarySummonerId;
  keystoneId?: KeystoneId;
}

export interface ScoreboardEntry {
  uid: string;
  displayName: string;
  heroId: HeroId;
  team: Team;
  lane: LaneId;
  role: RoleSlotId;
  isPlayer: boolean;
  isHuman?: boolean;
  isOfflineBot?: boolean;
  level: number;
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  gold: number;
  damageDealt: number;
  damageTaken: number;
  turretDamage: number;
  alive: boolean;
  ownedItemIds: string[];
  secondarySummoner?: SummonerSpellId;
  mvpBadge?: 'MVP' | 'SVP';
  scoreRating?: number;
}

export interface HudSnapshot {
  elapsedSec: number;
  blueKills: number;
  redKills: number;
  blueDragons: number;
  redDragons: number;
  localTeam: Team;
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
  critChance?: number;
  abilityHaste?: number;
  lifesteal?: number;
  canUseShop: boolean;
  hasRedBuff: boolean;
  hasBlueBuff: boolean;
  hasBaronBuff: boolean;
  hasElderBuff?: boolean;
  hasHeraldEye?: boolean;
  heraldEyeRemaining?: number;
  inStealthBrush: boolean;
  enchant?: {
    id: BootEnchantId;
    name: string;
    iconPath: string;
    cooldownRemaining: number;
    cooldownTotal: number;
    canCast: boolean;
  } | null;
  castWindup?: { label: string; progress: number } | null;
  nextDragonElement?: 'infernal' | 'mountain' | 'ocean' | 'ice' | 'elder';
  blueDragonElements?: ('infernal' | 'mountain' | 'ocean' | 'ice')[];
  redDragonElements?: ('infernal' | 'mountain' | 'ocean' | 'ice')[];
  blueSoul?: 'infernal' | 'mountain' | 'ocean' | 'ice' | null;
  redSoul?: 'infernal' | 'mountain' | 'ocean' | 'ice' | null;
  deathRecap?: {
    totalDamage: number;
    physicalPct: number;
    magicPct: number;
    truePct: number;
    killerName: string;
    sources: { name: string; heroId?: HeroId; physical: number; magic: number; trueDmg: number; total: number }[];
  } | null;
  wardCharges: number;
  wardCooldownRemaining: number;
  wardCooldownTotal: number;
  recalling: boolean;
  recallProgress: number;
  respawnRemaining: number;
  playerHeroId: HeroId;
  enemyHeroId: HeroId;
  playerLane: LaneId;
  playerRole: RoleSlotId;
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
  visionSources: MinimapVisionCircle[];
  minimapPings: MinimapPingRipple[];
  cameraFocus: { x: number; z: number };
  scoreboard: ScoreboardEntry[];
  fps: number;
  quality: QualityLevel;
  winner: Team | null;
  isMultiplayer?: boolean;
  netPingMs?: number | null;
  quickChats?: QuickChatMessage[];
  surrenderVote?: SurrenderVoteState | null;
  allyMonitors?: {
    uid: string;
    heroId: HeroId;
    hpRatio: number;
    ultReady: boolean;
    alive: boolean;
    respawnSec: number;
  }[];
  lockedTargetInfo?: {
    uid: string;
    name: string;
    heroId: HeroId;
    level: number;
    hp: number;
    maxHp: number;
    shield: number;
  } | null;
  keystoneId?: KeystoneId;
  smiteDamage?: number;
  statusIcons?: HudStatusIcon[];
}

export interface HudStatusIcon {
  id: string;
  kind: 'passive' | 'keystone' | 'item' | 'buff';
  iconPath: string;
  badgeText?: string;
  /** 0..1 cooldown veil ratio (0 = ready, 1 = just triggered) */
  cooldownRatio?: number;
  accent?: 'gold' | 'red' | 'blue' | 'baron' | 'elder' | 'brush' | 'dragon' | 'rune';
  title: string;
  desc: string;
}
