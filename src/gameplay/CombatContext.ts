import * as THREE from 'three';
import type { VFXManager } from '../engine/VFXManager';
import type { CombatUnit, DamageType, Team, WindWallSegment } from '../types/combat';
import type { MapTheme, PingKind } from '../types/game';
import type { SfxName } from '../assets/AudioManager';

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
  onHit: (target: CombatUnit, hitIndex: number) => void;
  onReturn?: () => void;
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
  clampToArena(pos: THREE.Vector3, radius?: number): ArenaClampResult;
  resolveHeroObstacles(pos: THREE.Vector3, radius: number, moveX: number, moveZ: number, stepDist: number): void;
  hitsSolidObstacle(pos: THREE.Vector3, radius?: number): boolean;
  getAllUnits(): CombatUnit[];
  getEnemyUnits(team: Team): CombatUnit[];
  getTeamHeroes(team: Team): CombatUnit[];
  getEnemyHero(team: Team, near?: THREE.Vector3): CombatUnit | null;
  getAlliedHero(team: Team): CombatUnit | null;
  getAliveTurrets(team: Team): CombatUnit[];
  getAliveStructures(team: Team): CombatUnit[];
  getJungleMonsters(): CombatUnit[];
  getActivePingOrder(team: Team): ActivePingOrder | null;
  dealDamage(
    attacker: CombatUnit,
    target: CombatUnit,
    rawAmount: number,
    type: DamageType,
    opts?: { isAutoAttack?: boolean; skillTag?: string; suppressPopup?: boolean },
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
  playSfx(sfx: SfxName, customKey?: string): void;
  announce(text: string, tone?: 'gold' | 'blue' | 'red'): void;
}
