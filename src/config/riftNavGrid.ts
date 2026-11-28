import pako from 'pako';
import * as THREE from 'three';
import type { Team } from '../types/combat';
import {
  NAV_FLAG_BASE_BLUE,
  NAV_FLAG_BASE_RED,
  NAV_FLAG_GATE_BLUE,
  NAV_FLAG_GATE_RED,
  NAV_FLAG_RIVER,
  NAV_FLAG_WALL,
  RIFT_NAV_FLAGS_ZLIB_B64,
  RIFT_NAV_SDF_ZLIB_B64,
  RIFT_NAV_SIZE,
} from './riftNavData';

export {
  NAV_FLAG_BASE_BLUE,
  NAV_FLAG_BASE_RED,
  NAV_FLAG_GATE_BLUE,
  NAV_FLAG_GATE_RED,
  NAV_FLAG_RIVER,
  NAV_FLAG_WALL,
  RIFT_NAV_SIZE,
};

const WORLD_SIZE = 160;
const HALF_WORLD = WORLD_SIZE * 0.5;
const PLAYABLE_LIMIT = HALF_WORLD - 2.6;

let decodedFlags: Uint8Array | null = null;
let decodedSdf: Float32Array | null = null;

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function ensureDecoded(): { flags: Uint8Array; sdf: Float32Array } {
  if (!decodedFlags || !decodedSdf) {
    decodedFlags = pako.inflate(b64ToBytes(RIFT_NAV_FLAGS_ZLIB_B64));
    const sdfBytes = pako.inflate(b64ToBytes(RIFT_NAV_SDF_ZLIB_B64));
    const sdfView = new Int8Array(sdfBytes.buffer, sdfBytes.byteOffset, sdfBytes.byteLength);
    decodedSdf = new Float32Array(sdfView.length);
    for (let i = 0; i < sdfView.length; i++) {
      decodedSdf[i] = sdfView[i] * 0.1; // quantized in 0.1 world-unit increments
    }
  }
  return { flags: decodedFlags, sdf: decodedSdf };
}

export function getNavGridBuffers(): { flags: Uint8Array; sdf: Float32Array; size: number } {
  const { flags, sdf } = ensureDecoded();
  return { flags, sdf, size: RIFT_NAV_SIZE };
}

function worldToGridCoord(v: number): number {
  return ((v + HALF_WORLD) / WORLD_SIZE) * RIFT_NAV_SIZE - 0.5;
}

export function getNavFlagsAtWorld(x: number, z: number): number {
  const { flags } = ensureDecoded();
  const gx = Math.max(0, Math.min(RIFT_NAV_SIZE - 1, Math.floor(((x + HALF_WORLD) / WORLD_SIZE) * RIFT_NAV_SIZE)));
  const gz = Math.max(0, Math.min(RIFT_NAV_SIZE - 1, Math.floor(((z + HALF_WORLD) / WORLD_SIZE) * RIFT_NAV_SIZE)));
  return flags[gz * RIFT_NAV_SIZE + gx];
}

/**
 * Bilinear-interpolated Signed Distance Field (in world units):
 *  > 0 : inside open walkable lane / jungle / river / base
 *  < 0 : inside solid impassable cliff / pit wall / base fortress wall
 */
export function sampleRiftSdf(x: number, z: number): number {
  const { sdf } = ensureDecoded();
  const fx = Math.max(0, Math.min(RIFT_NAV_SIZE - 1.001, worldToGridCoord(x)));
  const fz = Math.max(0, Math.min(RIFT_NAV_SIZE - 1.001, worldToGridCoord(z)));
  const x0 = Math.floor(fx);
  const z0 = Math.floor(fz);
  const tx = fx - x0;
  const tz = fz - z0;
  const x1 = x0 + 1;
  const z1 = z0 + 1;
  const row0 = z0 * RIFT_NAV_SIZE;
  const row1 = z1 * RIFT_NAV_SIZE;
  const v00 = sdf[row0 + x0];
  const v10 = sdf[row0 + x1];
  const v01 = sdf[row1 + x0];
  const v11 = sdf[row1 + x1];
  const a = v00 + (v10 - v00) * tx;
  const b = v01 + (v11 - v01) * tx;
  return a + (b - a) * tz;
}

/** Unit gradient pointing away from solid walls into open walkable space */
export function sampleRiftSdfGradient(x: number, z: number, out: { x: number; z: number }): void {
  const eps = 0.65;
  const gx = sampleRiftSdf(x + eps, z) - sampleRiftSdf(x - eps, z);
  const gz = sampleRiftSdf(x, z + eps) - sampleRiftSdf(x, z - eps);
  const len = Math.hypot(gx, gz);
  if (len > 1e-4) {
    out.x = gx / len;
    out.z = gz / len;
  } else {
    // Fallback toward map center if deep inside flat wall core
    const d = Math.hypot(x, z) || 1;
    out.x = -x / d;
    out.z = -z / d;
  }
}

/** Returns true if an enemy team is blocked by the opposite team's Base Energy Gate at (x, z) */
export function isBlockedByEnemyGate(x: number, z: number, team?: Team): boolean {
  if (!team) return false;
  const fl = getNavFlagsAtWorld(x, z);
  if (team === 'red' && (fl & NAV_FLAG_GATE_BLUE) !== 0) return true;
  if (team === 'blue' && (fl & NAV_FLAG_GATE_RED) !== 0) return true;
  return false;
}

export function isWalkableForTeam(x: number, z: number, team?: Team, radius = 0.5): boolean {
  if (Math.abs(x) > PLAYABLE_LIMIT - radius || Math.abs(z) > PLAYABLE_LIMIT - radius) return false;
  if (sampleRiftSdf(x, z) < radius * 0.72) return false;
  if (isBlockedByEnemyGate(x, z, team)) return false;
  return true;
}

const tmpGrad = { x: 0, z: 0 };

/**
 * Silky-smooth 1:1 Summoner's Rift SDF wall collision & team Base Energy Gate enforcement.
 * Slides effortlessly along curved jungle cliffs, Baron/Dragon pit walls, and Base Fortress walls.
 */
export function clampToRiftNavGrid(
  pos: THREE.Vector3,
  radius = 0.6,
  team?: Team,
): { hitWall: boolean; blockedByGate: boolean } {
  let hitWall = false;
  let blockedByGate = false;

  const lim = PLAYABLE_LIMIT - radius;
  if (pos.x < -lim) { pos.x = -lim; hitWall = true; }
  else if (pos.x > lim) { pos.x = lim; hitWall = true; }
  if (pos.z < -lim) { pos.z = -lim; hitWall = true; }
  else if (pos.z > lim) { pos.z = lim; hitWall = true; }

  const minClear = Math.max(0.35, radius * 0.85);
  for (let iter = 0; iter < 4; iter++) {
    const d = sampleRiftSdf(pos.x, pos.z);
    if (d >= minClear) break;
    hitWall = true;
    sampleRiftSdfGradient(pos.x, pos.z, tmpGrad);
    const push = minClear - d + 0.04;
    pos.x += tmpGrad.x * push;
    pos.z += tmpGrad.z * push;
  }

  // Enforce team-only Base Energy Gates (allies pass freely; enemies pushed cleanly outside!)
  if (team && isBlockedByEnemyGate(pos.x, pos.z, team)) {
    blockedByGate = true;
    hitWall = true;
    // Push enemy back outward away from the defended base corner (Blue: (-80,+80), Red: (+80,-80))
    const baseCornerX = team === 'red' ? -HALF_WORLD : HALF_WORLD;
    const baseCornerZ = team === 'red' ? HALF_WORLD : -HALF_WORLD;
    const dx = pos.x - baseCornerX;
    const dz = pos.z - baseCornerZ;
    const len = Math.hypot(dx, dz) || 1;
    const nx = dx / len;
    const nz = dz / len;
    for (let step = 0; step < 8 && isBlockedByEnemyGate(pos.x, pos.z, team); step++) {
      pos.x += nx * 0.65;
      pos.z += nz * 0.65;
    }
  }

  return { hitWall, blockedByGate };
}

/**
 * True League of Legends over-the-wall Flash / Blink / Dash / Blast Cone destination resolver!
 * - If desiredEnd is walkable, teleports cleanly straight over thin/pit/base walls.
 * - If desiredEnd lands inside a wall, finds the nearest walkable point (implementing LoL's
 *   famous >50% over-the-wall pop rule so crossing past wall midpoint lands cleanly on the far side!).
 */
export function resolveRiftBlink(
  start: THREE.Vector3,
  desiredEnd: THREE.Vector3,
  radius = 0.6,
  team?: Team,
): THREE.Vector3 {
  const out = desiredEnd.clone();
  const lim = PLAYABLE_LIMIT - radius;
  out.x = Math.max(-lim, Math.min(lim, out.x));
  out.z = Math.max(-lim, Math.min(lim, out.z));

  if (isWalkableForTeam(out.x, out.z, team, radius)) {
    return out;
  }

  // Search forward (over the wall!) up to +4.8u along blink ray AND backward toward start
  const dx = out.x - start.x;
  const dz = out.z - start.z;
  const dist = Math.hypot(dx, dz);
  const dirX = dist > 0.01 ? dx / dist : 1;
  const dirZ = dist > 0.01 ? dz / dist : 0;

  let bestFwd: THREE.Vector3 | null = null;
  let bestFwdCost = Infinity;
  for (let s = 0.5; s <= 6.5; s += 0.5) {
    const cx = out.x + dirX * s;
    const cz = out.z + dirZ * s;
    if (isWalkableForTeam(cx, cz, team, radius)) {
      bestFwd = new THREE.Vector3(cx, 0, cz);
      bestFwdCost = s;
      break;
    }
  }

  let bestBack: THREE.Vector3 | null = null;
  let bestBackCost = Infinity;
  for (let s = 0.5; s <= Math.max(dist, 6.5); s += 0.5) {
    const cx = out.x - dirX * s;
    const cz = out.z - dirZ * s;
    if (isWalkableForTeam(cx, cz, team, radius)) {
      bestBack = new THREE.Vector3(cx, 0, cz);
      bestBackCost = s;
      break;
    }
  }

  // LoL >50% rule: if far side is closer (or nearly equal) than pulling back, pop cleanly OVER the wall!
  if (bestFwd && bestFwdCost <= bestBackCost + 0.8) {
    return bestFwd;
  }
  if (bestBack) {
    return bestBack;
  }

  // Spiral fallback around desiredEnd
  for (let r = 1.0; r <= 7.0; r += 1.0) {
    for (let a = 0; a < 12; a++) {
      const ang = (a / 12) * Math.PI * 2;
      const cx = out.x + Math.cos(ang) * r;
      const cz = out.z + Math.sin(ang) * r;
      if (isWalkableForTeam(cx, cz, team, radius)) {
        return new THREE.Vector3(cx, 0, cz);
      }
    }
  }
  clampToRiftNavGrid(out, radius, team);
  return out;
}

/** True 1:1 wall proximity check (used by Vayne E Condemn wall-stun, knockbacks & projectiles) */
export function hitsRiftWall(pos: THREE.Vector3, radius = 0.6): boolean {
  const lim = PLAYABLE_LIMIT - radius;
  if (Math.abs(pos.x) >= lim - 0.25 || Math.abs(pos.z) >= lim - 0.25) return true;
  return sampleRiftSdf(pos.x, pos.z) <= radius + 0.28;
}

/**
 * Steering assist for AI champions navigating jungle corridors & pit walls:
 * blends desired direction smoothly with the wall SDF tangent when approaching a cliff!
 */
export function steerDirectionAroundRiftWalls(
  pos: THREE.Vector3,
  dirX: number,
  dirZ: number,
  team?: Team,
): { x: number; z: number } {
  const probeDist = 2.4;
  const aheadX = pos.x + dirX * probeDist;
  const aheadZ = pos.z + dirZ * probeDist;
  const sdfAhead = sampleRiftSdf(aheadX, aheadZ);
  const gateBlocked = isBlockedByEnemyGate(aheadX, aheadZ, team);

  if (sdfAhead >= 1.1 && !gateBlocked) {
    return { x: dirX, z: dirZ };
  }

  sampleRiftSdfGradient(aheadX, aheadZ, tmpGrad);
  const nx = tmpGrad.x;
  const nz = tmpGrad.z;
  // Project desired direction onto tangent perpendicular to wall normal
  const dot = dirX * nx + dirZ * nz;
  if (dot >= 0 && !gateBlocked) return { x: dirX, z: dirZ };

  let sx = dirX - nx * dot + nx * 0.35;
  let sz = dirZ - nz * dot + nz * 0.35;
  const len = Math.hypot(sx, sz);
  if (len < 0.05) {
    // Choose tangent side consistently
    sx = -nz;
    sz = nx;
    return { x: sx, z: sz };
  }
  return { x: sx / len, z: sz / len };
}

/**
 * Ray-marches the 1:1 3D-sealed Rift SDF between (ax, az) and (bx, bz).
 * Returns false if any solid cliff/wall (sdf < -0.15) lies between the two points,
 * preventing lane minions from aggroing or chasing targets across jungle walls!
 */
export function hasRiftLineOfSight(ax: number, az: number, bx: number, bz: number): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const dist = Math.hypot(dx, dz);
  if (dist <= 0.8) return true;
  const steps = Math.max(2, Math.ceil(dist / 0.75));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (sampleRiftSdf(ax + dx * t, az + dz * t) < -0.15) {
      return false;
    }
  }
  return true;
}

