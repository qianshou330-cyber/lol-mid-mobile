import * as THREE from 'three';
import type { VFXManager } from '../engine/VFXManager';
import type { CastPayload, CombatUnit, DamageType, Team, WindWallSegment } from '../types/combat';
import type { MapTheme, PingKind } from '../types/game';
import type { SfxName } from '../assets/AudioManager';

declare module '../types/combat' {
  interface CastPayload {
    /** When true, windup was already scheduled & completed by GameWorld; execute skill body immediately */
    skipWindup?: boolean;
  }
}

export interface SkillWindupProfile {
  windupSec: number;
  backswingSec?: number;
  allowMove?: boolean;
  uninterruptible?: boolean;
  label?: string;
  clipName?: string;
  telegraphKind?: 'caitlyn_r' | 'jinx_w' | 'line' | 'ring' | 'none';
  telegraphColor?: number;
  telegraphRange?: number;
  requiresTarget?: {
    range: number;
    heroOnly?: boolean;
    preferHero?: boolean;
    airborneOnly?: boolean;
  };
}

export interface ActivePingOrder {
  kind: PingKind;
  x: number;
  z: number;
  remaining: number;
}

export interface ProjectileSpec {
  id?: string;
  team: Team;
  owner: CombatUnit;
  origin: THREE.Vector3;
  dirX: number;
  dirZ: number;
  speed: number;
  maxRange: number;
  radius: number;
  color: number;
  kind: 'linear' | 'homing' | 'boomerang';
  target?: CombatUnit | null;
  maxHits?: number;
  pierceChampionsOnly?: boolean;
  ignoreMinions?: boolean;
  blockedByWindWall?: boolean;
  scale?: number;
  shape?: 'orb' | 'bolt' | 'tornado' | 'shuriken' | 'crescent' | 'wand';
  /** Official Riot VFX texture path (e.g. ./assets/vfx/annie/q_flames.webp) */
  vfxTex?: string;
  /** Optional live 3D tether ribbon drawn from owner to projectile during flight */
  tether?: {
    color: number;
    width: number;
    texPath?: string;
    holdOnHitSec?: number;
  };
  /** When true on a homing projectile, an enemy ally champion stepping in path body-blocks the shot (Caitlyn R) */
  interceptableByEnemyHeroes?: boolean;
  onHit: (target: CombatUnit, hitIndex: number) => void;
  onReturn?: () => void;
  onExpire?: () => void;
}

export interface ActiveProjectileInfo {
  team: Team;
  position: THREE.Vector3;
  dirX: number;
  dirZ: number;
  radius: number;
  kind: 'linear' | 'homing' | 'boomerang';
}

export interface ZedShadowInstance {
  id: string;
  ownerId: string;
  team: Team;
  tag: 'W' | 'R';
  position: THREE.Vector3;
  remaining: number;
  mesh: THREE.Group;
}

export interface LuxZoneInstance {
  id: string;
  ownerId: string;
  team: Team;
  position: THREE.Vector3;
  radius: number;
  damage: number;
  remaining: number;
  mesh: THREE.Group;
}

export interface PersistentZoneInstance {
  id: string;
  ownerId: string;
  team: Team;
  tag: string;
  position: THREE.Vector3;
  radius: number;
  remaining: number;
  duration: number;
  tickInterval: number;
  tickAcc: number;
  color: number;
  /** When true, creates a 3D ring barrier (e.g. Jarvan IV R Cataclysm) trapping enemies inside radius */
  blocksEnemies?: boolean;
  /** When set, arms a trap that triggers once on first enemy hero entering trapRadius */
  trapRadius?: number;
  trapArmedDelay?: number;
  age: number;
  mesh: THREE.Group;
  onTick?: (zone: PersistentZoneInstance, ctx: CombatContext) => void;
  onTrapTrigger?: (zone: PersistentZoneInstance, victim: CombatUnit, ctx: CombatContext) => void;
  onExpire?: (zone: PersistentZoneInstance, ctx: CombatContext) => void;
}

export interface PersistentZoneSpec {
  owner: CombatUnit;
  tag: string;
  position: THREE.Vector3;
  radius: number;
  duration: number;
  color: number;
  tickInterval?: number;
  style?: 'ring' | 'smoke' | 'stone_ring' | 'trap' | 'banner' | 'heal_ring';
  /** Official Riot ground decal VFX texture path */
  vfxTex?: string;
  blocksEnemies?: boolean;
  trapRadius?: number;
  trapArmedDelay?: number;
  onTick?: (zone: PersistentZoneInstance, ctx: CombatContext) => void;
  onTrapTrigger?: (zone: PersistentZoneInstance, victim: CombatUnit, ctx: CombatContext) => void;
  onExpire?: (zone: PersistentZoneInstance, ctx: CombatContext) => void;
}

export interface ActiveChannelSpec {
  owner: CombatUnit;
  tag: string;
  duration: number;
  tickInterval: number;
  allowMove?: boolean;
  uninterruptible?: boolean;
  onTick: (elapsed: number, progress: number, ctx: CombatContext) => void;
  onEnd?: (completed: boolean, ctx: CombatContext) => void;
}

export interface ArenaClampResult {
  hitWall: boolean;
}

export function isStructureKind(kind: CombatUnit['kind']): boolean {
  return kind === 'turret' || kind === 'inhibitor' || kind === 'nexus';
}

export interface CombatContext {
  readonly scene: THREE.Scene;
  readonly vfx: VFXManager;
  getTheme(): MapTheme;
  getFountainPosition(team: Team): THREE.Vector3;
  isNearCamera(pos: THREE.Vector3, radius?: number): boolean;
  isStructureInvulnerable(unit: CombatUnit): boolean;
  clampToArena(pos: THREE.Vector3, radius?: number, team?: Team): ArenaClampResult;
  resolveHeroObstacles(
    pos: THREE.Vector3,
    radius: number,
    moveX: number,
    moveZ: number,
    stepDist: number,
    team?: Team,
  ): void;
  resolveBlinkDestination(start: THREE.Vector3, desiredEnd: THREE.Vector3, radius?: number, team?: Team): THREE.Vector3;
  hitsSolidObstacle(pos: THREE.Vector3, radius?: number): boolean;
  getAllUnits(): CombatUnit[];
  getEnemyUnits(team: Team): CombatUnit[];
  getTeamHeroes(team: Team): CombatUnit[];
  getAlliedHeroes(team: Team): CombatUnit[];
  getEnemyHero(team: Team, near?: THREE.Vector3): CombatUnit | null;
  getAlliedHero(team: Team): CombatUnit | null;
  getLocalPlayerHero(): CombatUnit | null;
  getAliveTurrets(team: Team): CombatUnit[];
  getTurretCurrentTarget(turretUid: string): CombatUnit | null;
  getAliveStructures(team: Team): CombatUnit[];
  getJungleMonsters(): CombatUnit[];
  getActivePingOrder(team: Team): ActivePingOrder | null;
  isUnitVisibleToTeam(unit: CombatUnit, observerTeam: Team): boolean;
  dealDamage(
    attacker: CombatUnit,
    target: CombatUnit,
    rawAmount: number,
    type: DamageType,
    opts?: {
      isAutoAttack?: boolean;
      isCrit?: boolean;
      isTurretShot?: boolean;
      hasCustomImpactVfx?: boolean;
      skillTag?: string;
      suppressPopup?: boolean;
    },
  ): { dealt: number; killed: boolean };
  spawnProjectile(spec: ProjectileSpec): void;
  getActiveProjectiles(): ActiveProjectileInfo[];
  spawnWindWall(
    team: Team,
    origin: THREE.Vector3,
    dirX: number,
    dirZ: number,
    width: number,
    duration: number,
  ): void;
  getWindWalls(): readonly WindWallSegment[];
  spawnZedShadow(owner: CombatUnit, pos: THREE.Vector3, tag: 'W' | 'R', duration: number): ZedShadowInstance;
  getZedShadows(ownerId: string): ZedShadowInstance[];
  removeZedShadow(ownerId: string, tag: 'W' | 'R'): void;
  spawnLuxZone(owner: CombatUnit, pos: THREE.Vector3, radius: number, damage: number, duration: number): void;
  detonateLuxZone(ownerId: string): boolean;
  spawnTibbers(owner: CombatUnit, pos: THREE.Vector3, duration: number): void;
  spawnPersistentZone(spec: PersistentZoneSpec): PersistentZoneInstance;
  getPersistentZones(ownerId?: string, tag?: string): PersistentZoneInstance[];
  startChannel(spec: ActiveChannelSpec): void;
  revealVisionArea(team: Team, pos: THREE.Vector3, radius: number, duration: number): void;
  setAudioOrigin(pos: THREE.Vector3 | null): void;
  setActiveSkillCastAudio(info: { heroId: string; slot: 'Q' | 'W' | 'E' | 'R'; consumed: boolean } | null): void;
  playSfx(sfx: SfxName, customKey?: string, worldPos?: THREE.Vector3): void;
  playMonsterSfx(
    campKind: import('../types/game').JungleCampKind,
    event: import('../assets/AudioManager').MonsterSfxEvent,
    worldPos?: THREE.Vector3,
  ): boolean;
  playHeroSkillSfx(
    heroId: string,
    slot: 'Q' | 'W' | 'E' | 'R',
    fallbackSfx: SfxName,
    worldPos?: THREE.Vector3,
  ): boolean;
  playHeroCombatVo(heroId: string, kind: import('../assets/AudioManager').HeroCombatVoKind): void;
  playAnnouncer(key: import('../assets/AudioManager').AnnouncerKey): void;
  announce(text: string, tone?: 'gold' | 'blue' | 'red', iconPath?: string): void;
  /** Optional subtle camera micro-shake for heavy skill & ult impacts (wired in Wave 2 GameWorld) */
  triggerCameraShake?(intensity: number, durationSec: number): void;
  /** Optional deterministic PendingSkillCast windup hook (wired in Wave 2 GameWorld) */
  scheduleSkillWindup?(hero: CombatUnit, payload: CastPayload, profile: SkillWindupProfile): boolean;
}
