import * as THREE from 'three';
import type { CombatUnit } from '../../types/combat';
import { HeroEntity } from '../../gameplay/HeroEntity';
import { isStructureKind, type CombatContext } from '../../gameplay/CombatContext';

export function normalizeDir(dx: number, dz: number, fallbackYaw: number): { x: number; z: number } {
  const len = Math.hypot(dx, dz);
  if (len > 0.001) return { x: dx / len, z: dz / len };
  return { x: Math.sin(fallbackYaw), z: Math.cos(fallbackYaw) };
}

export function isInsideCone(
  origin: THREE.Vector3,
  dirX: number,
  dirZ: number,
  target: THREE.Vector3,
  range: number,
  halfAngle: number,
  extraRadius = 0,
): boolean {
  const dx = target.x - origin.x;
  const dz = target.z - origin.z;
  const dist = Math.hypot(dx, dz);
  if (dist > range + extraRadius) return false;
  if (dist < 0.4) return true;
  const dot = (dx * dirX + dz * dirZ) / dist;
  return Math.acos(Math.max(-1, Math.min(1, dot))) <= halfAngle;
}

export function pointToSegmentDist(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq < 1e-6) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}

export function findBestEnemyInDirection(
  hero: HeroEntity,
  ctx: CombatContext,
  dirX: number,
  dirZ: number,
  range: number,
  preferHero = true,
  allowTurret = false,
): CombatUnit | null {
  let best: CombatUnit | null = null;
  let bestScore = -Infinity;
  for (const u of ctx.getEnemyUnits(hero.team)) {
    if (!u.alive || u.isUntargetable() || u.isStealthed()) continue;
    if (isStructureKind(u.kind)) {
      if (!allowTurret || ctx.isStructureInvulnerable(u)) continue;
    }
    const dx = u.position.x - hero.position.x;
    const dz = u.position.z - hero.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist > range + u.radius) continue;
    const align = dist > 0.05 ? (dx * dirX + dz * dirZ) / dist : 1;
    const score = (preferHero && u.kind === 'hero' ? 4 : 0) + align * 3 - dist * 0.25;
    if (score > bestScore) {
      bestScore = score;
      best = u;
    }
  }
  return best;
}

export function findLowestAllyInRange(
  hero: HeroEntity,
  ctx: CombatContext,
  range: number,
  includeSelf = true,
  maxHpRatio = 1.01,
): HeroEntity | null {
  const allies = ctx.getAlliedHeroes(hero.team) as HeroEntity[];
  let best: HeroEntity | null = null;
  let lowestRatio = maxHpRatio;
  for (const a of allies) {
    if (!a.alive) continue;
    if (!includeSelf && a.uid === hero.uid) continue;
    if (a.position.distanceTo(hero.position) > range) continue;
    const ratio = a.hp / Math.max(1, a.maxHp);
    if (ratio < lowestRatio) {
      lowestRatio = ratio;
      best = a;
    }
  }
  return best;
}

/** Pulls ANY non-structure CombatUnit smoothly toward origin (heroes via PullState; minions/monsters instant-step) */
export function pullUnitToward(
  unit: CombatUnit,
  origin: THREE.Vector3,
  stopDist: number,
  speed: number,
  ctx: CombatContext,
  onArrive?: () => void,
): void {
  if (!unit.alive || isStructureKind(unit.kind)) return;
  if (unit instanceof HeroEntity) {
    unit.applyPullToward(origin, stopDist, speed, onArrive);
    return;
  }
  const dx = origin.x - unit.position.x;
  const dz = origin.z - unit.position.z;
  const dist = Math.hypot(dx, dz);
  if (dist > stopDist) {
    const move = dist - stopDist;
    unit.position.x += (dx / dist) * move;
    unit.position.z += (dz / dist) * move;
    ctx.clampToArena(unit.position, unit.radius);
    unit.getRootObject().position.set(unit.position.x, 0, unit.position.z);
  }
  onArrive?.();
}

export function clampCastPoint(
  origin: THREE.Vector3,
  targetX: number,
  targetZ: number,
  maxRange: number,
  ctx: CombatContext,
  radius = 0.6,
): THREE.Vector3 {
  if (!Number.isFinite(targetX) || !Number.isFinite(targetZ)) {
    const fallback = origin.clone();
    ctx.clampToArena(fallback, radius);
    return fallback;
  }
  const dx = targetX - origin.x;
  const dz = targetZ - origin.z;
  const maxAbs = Math.max(Math.abs(dx), Math.abs(dz));
  if (!Number.isFinite(maxAbs)) {
    const fallback = origin.clone();
    ctx.clampToArena(fallback, radius);
    return fallback;
  }
  let nx = 0;
  let nz = 1;
  let dist = 0;
  if (maxAbs > 1e-6) {
    const sx = dx / maxAbs;
    const sz = dz / maxAbs;
    const sLen = Math.hypot(sx, sz);
    dist = maxAbs * sLen;
    if (sLen > 1e-6 && Number.isFinite(sLen)) {
      nx = sx / sLen;
      nz = sz / sLen;
    }
  }
  const clamped = !Number.isFinite(dist) || dist > maxRange ? maxRange : dist;
  const dest = new THREE.Vector3(origin.x + nx * clamped, 0, origin.z + nz * clamped);
  ctx.clampToArena(dest, radius);
  return dest;
}
