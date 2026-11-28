export type HeroId =
  // Original 10
  | 'yasuo'
  | 'lee_sin'
  | 'ezreal'
  | 'garen'
  | 'annie'
  | 'lux'
  | 'zed'
  | 'riven'
  | 'darius'
  | 'vayne'
  // Top (+4 -> 7 total)
  | 'malphite'
  | 'fiora'
  | 'jax'
  | 'nasus'
  // Mid (+4 -> 7 total)
  | 'ahri'
  | 'akali'
  | 'katarina'
  | 'fizz'
  // Jungle (+6 -> 7 total)
  | 'master_yi'
  | 'vi'
  | 'amumu'
  | 'khazix'
  | 'xin_zhao'
  | 'jarvan_iv'
  // ADC (+5 -> 7 total)
  | 'jinx'
  | 'ashe'
  | 'caitlyn'
  | 'miss_fortune'
  | 'lucian'
  // Support (+6 -> 7 total)
  | 'blitzcrank'
  | 'thresh'
  | 'leona'
  | 'nami'
  | 'lulu'
  | 'soraka';

export type SkillSlot = 'Q' | 'W' | 'E' | 'R';

export type CastIndicatorType = 'line' | 'cone' | 'circle' | 'self' | 'target';

export type ResourceType = 'mana' | 'energy' | 'flow' | 'none';

export type HeroRole = '战士' | '刺客' | '法师' | '射手' | '坦克' | '辅助';

export type AnimationKey =
  | 'idle'
  | 'run'
  | 'attack'
  | 'spellQ'
  | 'spellW'
  | 'spellE'
  | 'spellR'
  | 'recall'
  | 'death';

export type AnimationMap = Record<AnimationKey, string[]>;

export interface SkinOption {
  id: string;
  name: string;
  /** Optional local .glb override path (e.g. ./assets/models/yasuo_project.glb) */
  glbPath?: string;
  /** Optional official Riot alternate skin texture overriding base .lmesh texture (100% GPU-skinned!) */
  texturePath?: string;
  /** Optional official Tencent skin loading card path (./assets/ui/skins/<skinId>.jpg) */
  cardPath?: string;
  /** Optional Wild Rift skin tier accent color hex */
  badgeColor?: string;
  /** Skin index in tengge1/lol-model-viewer (default 0) */
  lolSkinIndex?: number;
  /** Tencent skinloading ID (e.g. 157000 or 157002) */
  skinLoadingId?: string;
}

export interface SkillConfig {
  slot: SkillSlot;
  name: string;
  shortDesc: string;
  detailDesc: string;
  cooldown: number;
  cost: number;
  range: number;
  indicatorType: CastIndicatorType;
  /** Width for line, angle (radians) for cone, radius for circle/self */
  indicatorWidth?: number;
  indicatorRadius?: number;
  indicatorAngle?: number;
  /** Local relative override path ./assets/ui/skills/<id>_<slot>.png */
  localIconPath: string;
  /** Default Riot Data Dragon spell filename (also hydrated live via champion JSON) */
  ddragonSpellImg: string;
  /** Accent color for 3D indicator & VFX */
  vfxColor: number;
  /** Passive-only slot (e.g. Vayne W) */
  isPassive?: boolean;
}

export interface HeroStats {
  maxHp: number;
  hpPerLevel: number;
  maxResource: number;
  resourceRegen: number;
  resourceType: ResourceType;
  moveSpeed: number; // world units / sec (LoL 345 ~= 5.4 u/s)
  attackRange: number;
  attackDamage: number;
  adPerLevel: number;
  abilityPower: number;
  attackSpeed: number; // attacks per second
  armor: number;
  magicResist: number;
  isRanged: boolean;
  projectileSpeed?: number;
  projectileColor?: number;
}

export interface HeroConfig {
  id: HeroId;
  name: string;
  title: string;
  role: HeroRole;
  /** Riot Data Dragon champion key string, e.g. "Yasuo", "LeeSin" */
  ddragonId: string;
  /** Numeric Riot champion ID used by tengge1/lol-model-viewer & CommunityDragon VO */
  championKey: number;
  /** Default Tencent skinloading image ID */
  skinLoadingId: string;
  /** Primary drop-in .glb relative path */
  modelPath: string;
  /** Local override avatar path */
  avatarPath: string;
  /** Target normalized world height for imported .glb / .lmesh models */
  targetHeight: number;
  /** Optional yaw rotation offset (radians) if imported model faces non-+Z */
  modelYawOffset: number;
  /** Theme color hex string for UI & procedural fallback */
  accentColor: string;
  /** Secondary accent color hex */
  secondaryColor: string;
  stats: HeroStats;
  passive: {
    name: string;
    desc: string;
  };
  skills: Record<SkillSlot, SkillConfig>;
  animationMap: AnimationMap;
  skins?: SkinOption[];
}
