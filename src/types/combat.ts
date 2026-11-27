import type * as THREE from 'three';
import type { SkillSlot } from './hero';

export type Team = 'blue' | 'red';

export type DamageType = 'physical' | 'magic' | 'true';

export type UnitKind = 'hero' | 'minion' | 'turret' | 'inhibitor' | 'nexus' | 'summon' | 'monster';

export type StatusEffectType =
  | 'stun'
  | 'root'
  | 'slow'
  | 'silence'
  | 'knockup'
  | 'shield'
  | 'stealth'
  | 'haste'
  | 'damageReduction'
  | 'untargetable'
  | 'grievous_wounds'
  | 'mark'
  | 'polymorph'
  | 'dodge'
  | 'parry'
  | 'charm';

export interface StatusEffect {
  id: string;
  type: StatusEffectType;
  duration: number;
  remaining: number;
  /** Magnitude: slow ratio (0-1), shield amount, haste ratio, or mark value */
  value: number;
  sourceId?: string;
  tag?: string;
}

export interface CombatUnit {
  readonly uid: string;
  readonly kind: UnitKind;
  readonly team: Team;
  /** True for neutral jungle monsters (attackable by both Blue and Red heroes) */
  readonly isNeutral?: boolean;
  readonly name: string;
  readonly radius: number;
  readonly barHeight: number;
  position: THREE.Vector3;
  facingYaw: number;
  hp: number;
  maxHp: number;
  shield: number;
  armor: number;
  magicResist: number;
  alive: boolean;
  level: number;
  /** Used for Vayne W 3-ring passive */
  silverBoltStacks?: number;
  silverBoltSourceId?: string;
  /** Used for Darius 5-stack Hemorrhage */
  bleedStacks?: number;
  bleedTimer?: number;
  bleedSourceId?: string;
  /** Marks: Lee Sin Q, Ezreal W, Lux Passive, Zed R, Akali E, Leona Passive, Caitlyn Headshot, etc. */
  marks: Record<string, { remaining: number; sourceId: string; data?: Record<string, number> }>;
  statuses: StatusEffect[];
  isStealthed(): boolean;
  isUntargetable(): boolean;
  isAirborne(): boolean;
  isStunned(): boolean;
  isRooted(): boolean;
  isSilenced(): boolean;
  isPolymorphed?(): boolean;
  isDodging?(): boolean;
  isParrying?(): boolean;
  isCharmed?(): boolean;
  getMoveSpeedMultiplier(): number;
  getDamageReduction(): number;
  addStatus(effect: Omit<StatusEffect, 'remaining'>): void;
  addShield(amount: number, duration: number, id?: string): void;
  heal(amount: number): void;
  getRootObject(): THREE.Object3D;
}

export interface CastPayload {
  slot: SkillSlot;
  /** Normalized horizontal direction vector */
  dirX: number;
  dirZ: number;
  /** Target world landing point (for circle / blink / line target) */
  targetX: number;
  targetZ: number;
  /** Explicitly smart-locked target unit if quick-tapped */
  targetUnit?: CombatUnit | null;
  isSmartCast: boolean;
}

export interface WindWallSegment {
  id: string;
  team: Team;
  center: THREE.Vector3;
  start: THREE.Vector3;
  end: THREE.Vector3;
  normal: THREE.Vector3;
  remaining: number;
  mesh: THREE.Object3D;
}

export interface DamagePopup {
  id: number;
  text: string;
  worldPos: THREE.Vector3;
  type: DamageType | 'heal' | 'gold' | 'status';
  isCrit?: boolean;
  age: number;
  maxAge: number;
}
