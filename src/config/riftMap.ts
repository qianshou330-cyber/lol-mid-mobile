import pako from 'pako';
import * as THREE from 'three';
import type { Team } from '../types/combat';
import type { LaneId, RoleSlotId } from '../types/game';
import type { HeroId } from '../types/hero';
import { worldToLane } from './constants';
import {
  RIFT_BRUSH_GRID_SIZE,
  RIFT_BRUSH_GRID_ZLIB_B64,
  RIFT_OFFICIAL_BRUSH_CLUSTERS,
} from './riftBrushData';
import {
  RIFT_BASE_GATES,
  RIFT_CALIBRATED_PLANTS,
} from './riftNavData';
import {
  clampToRiftNavGrid,
  findRiftPath,
  hasRiftLineOfSight,
  hitsRiftWall,
  resolveRiftBlink,
  sampleRiftSdf,
  sampleRiftSdfGradient,
  steerDirectionAroundRiftWalls,
} from './riftNavGrid';

/**
 * Full 3-Lane Summoner's Rift coordinate system:
 * Maps the complete 5x5 stitched official Riot map (sr_full_rift.webp) and
 * official minimap (sr_minimap.webp) 1:1 onto [-80, +80] x [-80, +80] world units!
 *
 * u = 0..1 (west -> east => x = -80..+80)
 * v = 0..1 (north -> south => z = -80..+80)
 * Blue Base is bottom-left (u~0.08, v~0.91); Red Base is top-right (u~0.91, v~0.08).
 */
export const RIFT_WORLD_SIZE = 160;
export const RIFT_HALF = RIFT_WORLD_SIZE * 0.5;
export const RIFT_PLAYABLE_LIMIT = RIFT_HALF - 3.6;

export function uvToRiftWorld(u: number, v: number): THREE.Vector3 {
  return new THREE.Vector3((u - 0.5) * RIFT_WORLD_SIZE, 0, (v - 0.5) * RIFT_WORLD_SIZE);
}

export function riftWorldToUv(x: number, z: number): { u: number; v: number } {
  return {
    u: x / RIFT_WORLD_SIZE + 0.5,
    v: z / RIFT_WORLD_SIZE + 0.5,
  };
}

export const RIFT_FOUNTAINS: Record<Team, THREE.Vector3> = {
  blue: uvToRiftWorld(0.042, 0.954),
  red: uvToRiftWorld(0.958, 0.046),
};

export const RIFT_NEXUS_POS: Record<Team, THREE.Vector3> = {
  blue: uvToRiftWorld(0.082, 0.906),
  red: uvToRiftWorld(0.912, 0.082),
};

/** 5 clean NavGrid-verified spawn pad positions right inside each team's 1:1 Wild Rift Fountain pool (v2.8.0 D2) */
export function getRiftHeroSpawn(team: Team, slotIndex: number): THREE.Vector3 {
  const base = RIFT_FOUNTAINS[team];
  const dir = team === 'blue' ? 1 : -1;
  // Verified NavGrid SDF >= 3.5u: slot 0 stands right on glowing pool inner rim matching IMG_9464.PNG
  const offsets: [number, number][] = [
    [dir * 0.25, -dir * 0.55],  // slot 0 (local player): SDF=4.5u, dist=0.60u
    [-dir * 1.45, -dir * 1.65], // slot 1: NW pool rim (SDF=3.5u)
    [dir * 1.75, -dir * 1.45],  // slot 2: NE pool rim (SDF=6.5u)
    [-dir * 1.45, dir * 1.15],  // slot 3: SW pool rim (SDF=3.5u)
    [dir * 1.65, dir * 1.15],   // slot 4: SE pool rim (SDF=4.5u)
  ];
  const [ox, oz] = offsets[slotIndex % offsets.length];
  return new THREE.Vector3(base.x + ox, 0, base.z + oz);
}

export interface RiftStructureSpec {
  id: string;
  team: Team;
  lane: LaneId | 'base';
  kind: 'turret' | 'inhibitor' | 'nexus';
  tier: 1 | 2 | 3 | 4 | 5;
  name: string;
  pos: THREE.Vector3;
  facingYaw: number;
  maxHp: number;
  radius: number;
  /** Structure stays invulnerable while ANY prerequisite ID is still alive (for lane push order!) */
  prereqAll?: string[];
  /** Structure unlocks once AT LEAST ONE of these IDs is destroyed (e.g. any lane Inhibitor unlocks Nexus Twin Turrets!) */
  prereqAnyDestroyed?: string[];
}

function yawBetween(from: THREE.Vector3, to: THREE.Vector3): number {
  return Math.atan2(to.x - from.x, to.z - from.z);
}

function makeTurret(
  id: string,
  team: Team,
  lane: LaneId | 'base',
  tier: 1 | 2 | 3 | 4,
  name: string,
  uv: [number, number],
  lookUv: [number, number],
  maxHp: number,
  extra?: Pick<RiftStructureSpec, 'prereqAll' | 'prereqAnyDestroyed'>,
): RiftStructureSpec {
  const pos = uvToRiftWorld(uv[0], uv[1]);
  const look = uvToRiftWorld(lookUv[0], lookUv[1]);
  return {
    id,
    team,
    lane,
    kind: 'turret',
    tier,
    name,
    pos,
    facingYaw: yawBetween(pos, look),
    maxHp,
    radius: 1.85,
    ...extra,
  };
}

function makeInhib(
  id: string,
  team: Team,
  lane: LaneId,
  name: string,
  uv: [number, number],
  lookUv: [number, number],
  prereqTurretId: string,
): RiftStructureSpec {
  const pos = uvToRiftWorld(uv[0], uv[1]);
  const look = uvToRiftWorld(lookUv[0], lookUv[1]);
  return {
    id,
    team,
    lane,
    kind: 'inhibitor',
    tier: 3,
    name,
    pos,
    facingYaw: yawBetween(pos, look),
    maxHp: 2200,
    radius: 2.05,
    prereqAll: [prereqTurretId],
  };
}

function makeNexus(team: Team): RiftStructureSpec {
  const pos = RIFT_NEXUS_POS[team];
  const opp = RIFT_NEXUS_POS[team === 'blue' ? 'red' : 'blue'];
  const prefix = team === 'blue' ? 'blue' : 'red';
  return {
    id: `${prefix}_nexus`,
    team,
    lane: 'base',
    kind: 'nexus',
    tier: 5,
    name: team === 'blue' ? '蓝方主水晶枢纽' : '红方主水晶枢纽',
    pos,
    facingYaw: yawBetween(pos, opp),
    maxHp: 3800,
    radius: 2.7,
    prereqAll: [`${prefix}_nexus_t1`, `${prefix}_nexus_t2`],
  };
}

/**
 * ALL 30 official Summoner's Rift structures (22 Turrets incl. 6 T3 Base Inhibitor Turrets + 6 Inhibitors + 2 Nexuses)
 * pixel-calibrated dead-center onto Riot's 5x5 stitched grnd_terrain painted stone sockets!
 */
export const RIFT_STRUCTURES: RiftStructureSpec[] = [
  // ===== BLUE TEAM (15 Official Structures) =====
  // Top Lane (T1 Outer -> T2 Inner -> T3 Inhibitor Turret -> Top Inhibitor)
  makeTurret('blue_top_t1', 'blue', 'top', 1, '蓝方上路一塔', [0.048, 0.278], [0.095, 0.140], 2400),
  makeTurret('blue_top_t2', 'blue', 'top', 2, '蓝方上路二塔', [0.077, 0.541], [0.048, 0.278], 2600, {
    prereqAll: ['blue_top_t1'],
  }),
  makeTurret('blue_top_t3', 'blue', 'top', 3, '蓝方上路高地塔', [0.056, 0.712], [0.077, 0.541], 2700, {
    prereqAll: ['blue_top_t2'],
  }),
  makeInhib('blue_top_inhib', 'blue', 'top', '蓝方上路水晶', [0.058, 0.764], [0.056, 0.712], 'blue_top_t3'),
  // Mid Lane
  makeTurret('blue_mid_t1', 'blue', 'mid', 1, '蓝方中路一塔', [0.384, 0.564], [0.5, 0.5], 2400),
  makeTurret('blue_mid_t2', 'blue', 'mid', 2, '蓝方中路二塔', [0.326, 0.674], [0.384, 0.564], 2600, {
    prereqAll: ['blue_mid_t1'],
  }),
  makeTurret('blue_mid_t3', 'blue', 'mid', 3, '蓝方中路高地塔', [0.231, 0.754], [0.326, 0.674], 2700, {
    prereqAll: ['blue_mid_t2'],
  }),
  makeInhib('blue_mid_inhib', 'blue', 'mid', '蓝方中路水晶', [0.197, 0.785], [0.231, 0.754], 'blue_mid_t3'),
  // Bot Lane
  makeTurret('blue_bot_t1', 'blue', 'bot', 1, '蓝方下路一塔', [0.715, 0.946], [0.855, 0.905], 2400),
  makeTurret('blue_bot_t2', 'blue', 'bot', 2, '蓝方下路二塔', [0.457, 0.904], [0.715, 0.946], 2600, {
    prereqAll: ['blue_bot_t1'],
  }),
  makeTurret('blue_bot_t3', 'blue', 'bot', 3, '蓝方下路高地塔', [0.282, 0.934], [0.457, 0.904], 2700, {
    prereqAll: ['blue_bot_t2'],
  }),
  makeInhib('blue_bot_inhib', 'blue', 'bot', '蓝方下路水晶', [0.217, 0.934], [0.282, 0.934], 'blue_bot_t3'),
  // Base Nexus Twin Turrets + Nexus
  makeTurret('blue_nexus_t1', 'blue', 'base', 4, '蓝方门牙塔·左', [0.094, 0.861], [0.197, 0.785], 2500, {
    prereqAnyDestroyed: ['blue_top_inhib', 'blue_mid_inhib', 'blue_bot_inhib'],
  }),
  makeTurret('blue_nexus_t2', 'blue', 'base', 4, '蓝方门牙塔·右', [0.125, 0.896], [0.197, 0.785], 2500, {
    prereqAnyDestroyed: ['blue_top_inhib', 'blue_mid_inhib', 'blue_bot_inhib'],
  }),
  makeNexus('blue'),

  // ===== RED TEAM (15 Official Structures) =====
  // Top Lane
  makeTurret('red_top_t1', 'red', 'top', 1, '红方上路一塔', [0.275, 0.042], [0.145, 0.092], 2400),
  makeTurret('red_top_t2', 'red', 'top', 2, '红方上路二塔', [0.533, 0.072], [0.275, 0.042], 2600, {
    prereqAll: ['red_top_t1'],
  }),
  makeTurret('red_top_t3', 'red', 'top', 3, '红方上路高地塔', [0.719, 0.055], [0.533, 0.072], 2700, {
    prereqAll: ['red_top_t2'],
  }),
  makeInhib('red_top_inhib', 'red', 'top', '红方上路水晶', [0.772, 0.056], [0.719, 0.055], 'red_top_t3'),
  // Mid Lane
  makeTurret('red_mid_t1', 'red', 'mid', 1, '红方中路一塔', [0.605, 0.418], [0.5, 0.5], 2400),
  makeTurret('red_mid_t2', 'red', 'mid', 2, '红方中路二塔', [0.662, 0.300], [0.605, 0.418], 2600, {
    prereqAll: ['red_mid_t1'],
  }),
  makeTurret('red_mid_t3', 'red', 'mid', 3, '红方中路高地塔', [0.763, 0.224], [0.662, 0.300], 2700, {
    prereqAll: ['red_mid_t2'],
  }),
  makeInhib('red_mid_inhib', 'red', 'mid', '红方中路水晶', [0.793, 0.193], [0.763, 0.224], 'red_mid_t3'),
  // Bot Lane
  makeTurret('red_bot_t1', 'red', 'bot', 1, '红方下路一塔', [0.946, 0.696], [0.905, 0.855], 2400),
  makeTurret('red_bot_t2', 'red', 'bot', 2, '红方下路二塔', [0.916, 0.438], [0.946, 0.696], 2600, {
    prereqAll: ['red_bot_t1'],
  }),
  makeTurret('red_bot_t3', 'red', 'bot', 3, '红方下路高地塔', [0.941, 0.268], [0.916, 0.438], 2700, {
    prereqAll: ['red_bot_t2'],
  }),
  makeInhib('red_bot_inhib', 'red', 'bot', '红方下路水晶', [0.940, 0.215], [0.941, 0.268], 'red_bot_t3'),
  // Base Nexus Twin Turrets + Nexus
  makeTurret('red_nexus_t1', 'red', 'base', 4, '红方门牙塔·左', [0.865, 0.092], [0.793, 0.193], 2500, {
    prereqAnyDestroyed: ['red_top_inhib', 'red_mid_inhib', 'red_bot_inhib'],
  }),
  makeTurret('red_nexus_t2', 'red', 'base', 4, '红方门牙塔·右', [0.899, 0.125], [0.793, 0.193], 2500, {
    prereqAnyDestroyed: ['red_top_inhib', 'red_mid_inhib', 'red_bot_inhib'],
  }),
  makeNexus('red'),
];

/** Exact 3-Lane Blue->Red polylines calibrated cleanly along the center of Top, Mid, and Bot lanes */
const RAW_LANE_UVS: Record<LaneId, [number, number][]> = {
  top: [
    [0.085, 0.860],
    [0.068, 0.712],
    [0.077, 0.541],
    [0.068, 0.282],
    [0.095, 0.140],
    [0.145, 0.092],
    [0.282, 0.066],
    [0.533, 0.072],
    [0.708, 0.064],
    [0.885, 0.095],
  ],
  mid: [
    [0.125, 0.868],
    [0.244, 0.744],
    [0.326, 0.674],
    [0.390, 0.574],
    [0.500, 0.500],
    [0.605, 0.418],
    [0.662, 0.300],
    [0.744, 0.246],
    [0.880, 0.115],
  ],
  bot: [
    [0.135, 0.905],
    [0.282, 0.934],
    [0.457, 0.904],
    [0.715, 0.934],
    [0.855, 0.905],
    [0.905, 0.855],
    [0.934, 0.696],
    [0.916, 0.438],
    [0.934, 0.282],
    [0.905, 0.115],
  ],
};

const BLUE_TO_RED_WAYPOINTS: Record<LaneId, THREE.Vector3[]> = {
  top: RAW_LANE_UVS.top.map(([u, v]) => uvToRiftWorld(u, v)),
  mid: RAW_LANE_UVS.mid.map(([u, v]) => uvToRiftWorld(u, v)),
  bot: RAW_LANE_UVS.bot.map(([u, v]) => uvToRiftWorld(u, v)),
};

const RED_TO_BLUE_WAYPOINTS: Record<LaneId, THREE.Vector3[]> = {
  top: [...BLUE_TO_RED_WAYPOINTS.top].reverse(),
  mid: [...BLUE_TO_RED_WAYPOINTS.mid].reverse(),
  bot: [...BLUE_TO_RED_WAYPOINTS.bot].reverse(),
};

export function getRiftLaneWaypoints(lane: LaneId, team: Team): readonly THREE.Vector3[] {
  return team === 'blue' ? BLUE_TO_RED_WAYPOINTS[lane] : RED_TO_BLUE_WAYPOINTS[lane];
}

/** Lane guidance polyline from Blue Fountain straight to the player's assigned lane front line */
export function getBlueLaneGuidancePath(lane: LaneId): THREE.Vector3[] {
  const full = BLUE_TO_RED_WAYPOINTS[lane];
  const endIdx = 4;
  return [RIFT_FOUNTAINS.blue.clone(), ...full.slice(0, endIdx + 1)];
}

/** Center clash anchor for each lane (used for arrival detection & roam targeting) */
export const RIFT_LANE_CLASH_CENTER: Record<LaneId, THREE.Vector3> = {
  top: uvToRiftWorld(0.115, 0.115),
  mid: uvToRiftWorld(0.5, 0.5),
  bot: uvToRiftWorld(0.885, 0.885),
};

export interface RiftCliffObstacle {
  x: number;
  z: number;
  radius: number;
  side: 'blue' | 'red';
  heightScale: number;
}

/** Legacy cliff reference list kept for metadata; real collision & 3D terrain use 1:1 SDF NavGrid! */
export const RIFT_JUNGLE_CLIFFS: RiftCliffObstacle[] = [];

/** All 37 authentic Riot Patch 16.23 Map11 stealth brush clusters (877 official tufts!) */
export const RIFT_BRUSH_SPOTS: { pos: THREE.Vector3; radius: number }[] = RIFT_OFFICIAL_BRUSH_CLUSTERS.map((c) => ({
  pos: new THREE.Vector3(c.x, 0, c.z),
  radius: Math.max(2.6, Math.min(5.8, c.radius)),
}));

export interface RiftBaseGateSpec {
  id: string;
  team: Team;
  pos: THREE.Vector3;
  yaw: number;
  span: number;
}

export const RIFT_BASE_GATE_SPOTS: RiftBaseGateSpec[] = RIFT_BASE_GATES.map((g) => ({
  id: g.id,
  team: g.team,
  pos: uvToRiftWorld(g.u, g.v),
  yaw: g.yaw,
  span: g.span,
}));

function pointToSegDist2D(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq < 1e-6) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}

/** Returns exact perpendicular distance from (x, z) to a specific lane's centerline polyline */
export function getDistanceToSpecificLane(lane: LaneId, x: number, z: number): number {
  let best = Infinity;
  const pts = BLUE_TO_RED_WAYPOINTS[lane];
  for (let i = 0; i < pts.length - 1; i++) {
    const d = pointToSegDist2D(x, z, pts[i].x, pts[i].z, pts[i + 1].x, pts[i + 1].z);
    if (d < best) best = d;
  }
  return best;
}

/**
 * Returns minimum Euclidean distance from (x, z) to any Top/Mid/Bot minion lane centerline.
 * Used by JungleManager to strictly fence jungle monsters inside the jungle (zero lane intrusion!).
 */
export function getMinDistanceToMinionLanes(x: number, z: number): number {
  let best = Infinity;
  const lanes: LaneId[] = ['top', 'mid', 'bot'];
  for (let l = 0; l < lanes.length; l++) {
    const d = getDistanceToSpecificLane(lanes[l], x, z);
    if (d < best) best = d;
  }
  return best;
}

export function isPointOnMinionLane(x: number, z: number, corridorHalfWidth = 7.4): boolean {
  return getMinDistanceToMinionLanes(x, z) < corridorHalfWidth;
}

/** Clamps a world position smoothly inside the full 1:1 Summoner's Rift SDF NavGrid & enforces Base Energy Gates */
export function clampToRiftArena(pos: THREE.Vector3, radius = 0.6, team?: Team): { hitWall: boolean; blockedByGate?: boolean } {
  return clampToRiftNavGrid(pos, radius, team);
}

/** True 1:1 Summoner's Rift wall-collision test against all jungle cliffs, pit walls & base fortress walls */
export function hitsRiftCliff(pos: THREE.Vector3, radius = 0.6): boolean {
  return hitsRiftWall(pos, radius);
}

export {
  findRiftPath,
  hasRiftLineOfSight,
  resolveRiftBlink,
  sampleRiftSdf,
  sampleRiftSdfGradient,
  steerDirectionAroundRiftWalls,
};

export interface RiftJungleCampSpec {
  id: string;
  kind: 'red' | 'blue' | 'crab' | 'dragon' | 'herald' | 'baron' | 'gromp' | 'wolf' | 'raptor' | 'krug';
  name: string;
  side: 'blue' | 'red' | 'river';
  pos: THREE.Vector3;
  facingYaw: number;
  maxHp: number;
  ad: number;
  attackRange: number;
  attackInterval: number;
  radius: number;
  barHeight: number;
  goldReward: number;
  xpReward: number;
  initialSpawnSec: number;
  respawnSec: number;
}

function makeCamp(
  id: string,
  kind: RiftJungleCampSpec['kind'],
  name: string,
  side: RiftJungleCampSpec['side'],
  uv: [number, number],
  lookUv: [number, number],
  stats: Omit<RiftJungleCampSpec, 'id' | 'kind' | 'name' | 'side' | 'pos' | 'facingYaw'>,
): RiftJungleCampSpec {
  const pos = uvToRiftWorld(uv[0], uv[1]);
  const look = uvToRiftWorld(lookUv[0], lookUv[1]);
  return {
    id,
    kind,
    name,
    side,
    pos,
    facingYaw: yawBetween(pos, look),
    ...stats,
  };
}

/**
 * All 17 authentic Wild Rift / Summoner's Rift Jungle Camps & River Objectives pixel-calibrated
 * dead-center inside Riot's painted jungle alcoves & river pits (verified 100% walkable on 1:1 NavGrid!):
 */
export const RIFT_JUNGLE_CAMPS: RiftJungleCampSpec[] = [
  makeCamp('blue_blue', 'blue', '蓝 Buff · 苍蓝魔像', 'blue', [0.253, 0.459], [0.34, 0.44], {
    maxHp: 1350, ad: 48, attackRange: 2.3, attackInterval: 1.35, radius: 1.15, barHeight: 3.1,
    goldReward: 110, xpReward: 140, initialSpawnSec: 3, respawnSec: 85,
  }),
  makeCamp('blue_red', 'red', '红 Buff · 绯红树怪', 'blue', [0.520, 0.728], [0.5, 0.62], {
    maxHp: 1350, ad: 52, attackRange: 2.3, attackInterval: 1.35, radius: 1.15, barHeight: 3.1,
    goldReward: 110, xpReward: 140, initialSpawnSec: 3, respawnSec: 85,
  }),
  makeCamp('red_red', 'red', '红 Buff · 绯红树怪', 'red', [0.472, 0.259], [0.5, 0.38], {
    maxHp: 1350, ad: 52, attackRange: 2.3, attackInterval: 1.35, radius: 1.15, barHeight: 3.1,
    goldReward: 110, xpReward: 140, initialSpawnSec: 3, respawnSec: 85,
  }),
  makeCamp('red_blue', 'blue', '蓝 Buff · 苍蓝魔像', 'red', [0.753, 0.528], [0.66, 0.56], {
    maxHp: 1350, ad: 48, attackRange: 2.3, attackInterval: 1.35, radius: 1.15, barHeight: 3.1,
    goldReward: 110, xpReward: 140, initialSpawnSec: 3, respawnSec: 85,
  }),
  // Classic 4 Minor Camps strictly centered inside Riot's painted jungle alcoves
  makeCamp('blue_gromp', 'gromp', '魔沼蛙', 'blue', [0.134, 0.428], [0.253, 0.459], {
    maxHp: 980, ad: 38, attackRange: 3.4, attackInterval: 1.45, radius: 0.95, barHeight: 2.35,
    goldReward: 85, xpReward: 110, initialSpawnSec: 5, respawnSec: 70,
  }),
  makeCamp('blue_wolf', 'wolf', '暗影狼', 'blue', [0.242, 0.562], [0.34, 0.56], {
    maxHp: 920, ad: 36, attackRange: 2.0, attackInterval: 1.25, radius: 0.9, barHeight: 2.1,
    goldReward: 80, xpReward: 105, initialSpawnSec: 5, respawnSec: 70,
  }),
  makeCamp('blue_raptor', 'raptor', '锋喙鸟', 'blue', [0.468, 0.640], [0.42, 0.58], {
    maxHp: 880, ad: 34, attackRange: 2.3, attackInterval: 1.25, radius: 0.85, barHeight: 2.15,
    goldReward: 80, xpReward: 100, initialSpawnSec: 5, respawnSec: 70,
  }),
  makeCamp('blue_krug', 'krug', '石甲虫', 'blue', [0.564, 0.822], [0.520, 0.728], {
    maxHp: 1040, ad: 40, attackRange: 2.1, attackInterval: 1.4, radius: 0.95, barHeight: 2.25,
    goldReward: 90, xpReward: 115, initialSpawnSec: 5, respawnSec: 70,
  }),
  makeCamp('red_gromp', 'gromp', '魔沼蛙', 'red', [0.858, 0.562], [0.753, 0.528], {
    maxHp: 980, ad: 38, attackRange: 3.4, attackInterval: 1.45, radius: 0.95, barHeight: 2.35,
    goldReward: 85, xpReward: 110, initialSpawnSec: 5, respawnSec: 70,
  }),
  makeCamp('red_wolf', 'wolf', '暗影狼', 'red', [0.747, 0.428], [0.66, 0.44], {
    maxHp: 920, ad: 36, attackRange: 2.0, attackInterval: 1.25, radius: 0.9, barHeight: 2.1,
    goldReward: 80, xpReward: 105, initialSpawnSec: 5, respawnSec: 70,
  }),
  makeCamp('red_raptor', 'raptor', '锋喙鸟', 'red', [0.530, 0.360], [0.58, 0.42], {
    maxHp: 880, ad: 34, attackRange: 2.3, attackInterval: 1.25, radius: 0.85, barHeight: 2.15,
    goldReward: 80, xpReward: 100, initialSpawnSec: 5, respawnSec: 70,
  }),
  makeCamp('red_krug', 'krug', '石甲虫', 'red', [0.441, 0.197], [0.472, 0.259], {
    maxHp: 1040, ad: 40, attackRange: 2.1, attackInterval: 1.4, radius: 0.95, barHeight: 2.25,
    goldReward: 90, xpReward: 115, initialSpawnSec: 5, respawnSec: 70,
  }),
  // River Scuttle Crabs centered cleanly inside diagonal river water (spawn at 12s!)
  makeCamp('crab_top', 'crab', '河道迅捷蟹 (上)', 'river', [0.372, 0.372], [0.43, 0.43], {
    maxHp: 850, ad: 18, attackRange: 1.8, attackInterval: 1.6, radius: 0.82, barHeight: 1.85,
    goldReward: 90, xpReward: 105, initialSpawnSec: 12, respawnSec: 65,
  }),
  makeCamp('crab_bot', 'crab', '河道迅捷蟹 (下)', 'river', [0.628, 0.628], [0.57, 0.57], {
    maxHp: 850, ad: 18, attackRange: 1.8, attackInterval: 1.6, radius: 0.82, barHeight: 1.85,
    goldReward: 90, xpReward: 105, initialSpawnSec: 12, respawnSec: 65,
  }),
  // Elemental Dragon dead-center inside painted Dragon Pit floor (spawns at 25s!)
  makeCamp('dragon', 'dragon', '元素亚龙 · 炼狱', 'river', [0.668, 0.705], [0.60, 0.63], {
    maxHp: 3400, ad: 78, attackRange: 4.5, attackInterval: 1.45, radius: 1.7, barHeight: 4.3,
    goldReward: 150, xpReward: 210, initialSpawnSec: 25, respawnSec: 90,
  }),
  // Rift Herald (sru_herald.glb) rules the upper Baron Pit early (spawns at 30s, superseded by Baron at 135s!)
  makeCamp('herald', 'herald', '峡谷先锋', 'river', [0.326, 0.282], [0.40, 0.36], {
    maxHp: 3200, ad: 72, attackRange: 3.1, attackInterval: 1.4, radius: 1.55, barHeight: 3.9,
    goldReward: 200, xpReward: 240, initialSpawnSec: 30, respawnSec: 9999,
  }),
  // Baron Nashor dead-center inside painted Baron Pit void floor (replaces Rift Herald at 135s!)
  makeCamp('baron', 'baron', '纳什男爵', 'river', [0.326, 0.282], [0.40, 0.36], {
    maxHp: 5600, ad: 118, attackRange: 5.4, attackInterval: 1.35, radius: 2.05, barHeight: 5.0,
    goldReward: 260, xpReward: 320, initialSpawnSec: 135, respawnSec: 120,
  }),
];

export type RiftPlantKind = 'honeyfruit' | 'blastcone' | 'scryer';

export interface RiftPlantSpot {
  id: string;
  kind: RiftPlantKind;
  pos: THREE.Vector3;
}

/** All 10 official interactive Summoner's Rift Jungle Plants (2 Honeyfruit + 4 Blast Cones + 4 Scryer's Blooms) */
export const RIFT_PLANT_SPOTS: RiftPlantSpot[] = RIFT_CALIBRATED_PLANTS.map((p) => ({
  id: p.id,
  kind: p.kind,
  pos: uvToRiftWorld(p.u, p.v),
}));

/** Legacy subset alias for River Honeyfruit spots */
export const RIFT_HONEYFRUIT_SPOTS: { id: string; pos: THREE.Vector3 }[] = RIFT_PLANT_SPOTS.filter(
  (p) => p.kind === 'honeyfruit',
).map((p) => ({ id: p.id, pos: p.pos }));

let decodedBrushGrid: Uint8Array | null = null;

function ensureBrushGrid(): Uint8Array {
  if (!decodedBrushGrid) {
    const bin = atob(RIFT_BRUSH_GRID_ZLIB_B64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    decodedBrushGrid = pako.inflate(bytes);
  }
  return decodedBrushGrid;
}

/**
 * O(1) pixel-exact stealth brush lookup against all 37 official Riot Map11 brush patches
 * (matching curved banana bushes, 9u Top/Bot 3-bush strips, and L-shaped tri-bushes!).
 * Returns cluster index [0..36], or -1 if outside all brushes.
 */
export function getRiftBrushIndex(pos: THREE.Vector3): number {
  const grid = ensureBrushGrid();
  const gx = Math.floor(((pos.x + RIFT_HALF) / RIFT_WORLD_SIZE) * RIFT_BRUSH_GRID_SIZE);
  const gz = Math.floor(((pos.z + RIFT_HALF) / RIFT_WORLD_SIZE) * RIFT_BRUSH_GRID_SIZE);
  if (gx < 0 || gx >= RIFT_BRUSH_GRID_SIZE || gz < 0 || gz >= RIFT_BRUSH_GRID_SIZE) return -1;
  const val = grid[gz * RIFT_BRUSH_GRID_SIZE + gx];
  return val > 0 ? val - 1 : -1;
}

const ARAM_BRUSH_BANDS: readonly { s: number; t: number }[] = [
  { s: -11.5, t: -7.1 },
  { s: -4.0, t: -7.1 },
  { s: 4.0, t: -7.1 },
  { s: 11.5, t: -7.1 },
];

/** Returns Howling Abyss (ARAM) bridge stealth brush index [0..3], or -1 if outside */
export function getAramBrushIndex(pos: THREE.Vector3): number {
  const lp = worldToLane(pos.x, pos.z);
  for (let i = 0; i < ARAM_BRUSH_BANDS.length; i++) {
    const b = ARAM_BRUSH_BANDS[i];
    if (Math.abs(lp.s - b.s) <= 2.65 && Math.abs(lp.t - b.t) <= 1.45) return i;
  }
  return -1;
}

export const LANE_LABELS: Record<LaneId, { name: string; short: string; badgeColor: string; desc: string }> = {
  top: { name: '巴龙路', short: '巴龙路', badgeColor: '#f59e0b', desc: '战士坦克单挑抗压推塔线' },
  mid: { name: '中路', short: '中路', badgeColor: '#38bdf8', desc: '法师刺客核心节奏线' },
  bot: { name: '双人路', short: '双人路', badgeColor: '#4ade80', desc: '双人射手辅助对拼线' },
};

export interface RoleMetaInfo {
  label: string;
  fullName: string;
  short: string;
  lane: LaneId;
  badgeColor: string;
  desc: string;
  iconPath: string;
  activeIconPath: string;
  mapAnchor: [number, number];
  recommendedHeroes: HeroId[];
  defaultSummoner: 'ignite' | 'heal' | 'smite';
}

export const ROLE_META: Record<RoleSlotId, RoleMetaInfo> = {
  top: {
    label: '巴龙路',
    fullName: '巴龙路 · 凯旋男爵线',
    short: '巴龙',
    lane: 'top',
    badgeColor: '#f59e0b',
    desc: '战士坦克单挑推塔 · 掌控巴龙路男爵河道',
    iconPath: './assets/ui/lobby/pos_top.png',
    activeIconPath: './assets/ui/lobby/pos_top_blue.png',
    mapAnchor: [0.16, 0.2],
    recommendedHeroes: ['darius', 'garen', 'riven', 'malphite', 'fiora', 'jax', 'nasus'],
    defaultSummoner: 'ignite',
  },
  roam: {
    label: '打野',
    fullName: '打野 · 全图野区控龙',
    short: '打野',
    lane: 'mid',
    badgeColor: '#a855f7',
    desc: '默认携带【惩戒】· 刷红蓝 Buff 游走控大小龙',
    iconPath: './assets/ui/lobby/pos_jungle.png',
    activeIconPath: './assets/ui/lobby/pos_jungle_blue.png',
    mapAnchor: [0.33, 0.56],
    recommendedHeroes: ['lee_sin', 'master_yi', 'vi', 'amumu', 'khazix', 'xin_zhao', 'jarvan_iv'],
    defaultSummoner: 'smite',
  },
  mid: {
    label: '中路',
    fullName: '中路 · 核心节奏线',
    short: '中路',
    lane: 'mid',
    badgeColor: '#38bdf8',
    desc: '刺客法师线权压制 · 快速支援上下两路与河道',
    iconPath: './assets/ui/lobby/pos_middle.png',
    activeIconPath: './assets/ui/lobby/pos_middle_blue.png',
    mapAnchor: [0.5, 0.5],
    recommendedHeroes: ['yasuo', 'zed', 'annie', 'ahri', 'akali', 'katarina', 'fizz'],
    defaultSummoner: 'ignite',
  },
  bot_adc: {
    label: '双人路',
    fullName: '双人路 · 射手主力',
    short: '双人',
    lane: 'bot',
    badgeColor: '#4ade80',
    desc: '远程高输出核心 · 携手辅助压制双人路与小龙坑',
    iconPath: './assets/ui/lobby/pos_bottom.png',
    activeIconPath: './assets/ui/lobby/pos_bottom_blue.png',
    mapAnchor: [0.82, 0.84],
    recommendedHeroes: ['ezreal', 'vayne', 'jinx', 'ashe', 'caitlyn', 'miss_fortune', 'lucian'],
    defaultSummoner: 'heal',
  },
  bot_sup: {
    label: '辅助',
    fullName: '辅助 · 游走护航',
    short: '辅助',
    lane: 'bot',
    badgeColor: '#2dd4bf',
    desc: '视野布控与保护开团 · 双人路协同推进',
    iconPath: './assets/ui/lobby/pos_utility.png',
    activeIconPath: './assets/ui/lobby/pos_utility_blue.png',
    mapAnchor: [0.69, 0.88],
    recommendedHeroes: ['lux', 'blitzcrank', 'thresh', 'leona', 'nami', 'lulu', 'soraka'],
    defaultSummoner: 'heal',
  },
};

/** Returns 3D rollout guidance path from Blue Fountain tailored to all 5 Wild Rift positions (including Jungle!) */
export function getBlueRoleGuidancePath(role: RoleSlotId): THREE.Vector3[] {
  if (role === 'roam') {
    return [
      RIFT_FOUNTAINS.blue.clone(),
      uvToRiftWorld(0.11, 0.84),
      uvToRiftWorld(0.16, 0.72),
      uvToRiftWorld(0.24, 0.58),
      uvToRiftWorld(0.255, 0.468),
    ];
  }
  return getBlueLaneGuidancePath(ROLE_META[role].lane);
}

/** Symmetric 3D rollout guidance path from EITHER Blue or Red Fountain to assigned lane / first jungle buff */
export function getTeamRoleGuidancePath(team: Team, role: RoleSlotId): THREE.Vector3[] {
  if (team === 'blue') return getBlueRoleGuidancePath(role);
  if (role === 'roam') {
    return [
      RIFT_FOUNTAINS.red.clone(),
      uvToRiftWorld(0.89, 0.16),
      uvToRiftWorld(0.84, 0.28),
      uvToRiftWorld(0.76, 0.42),
      uvToRiftWorld(0.745, 0.532),
    ];
  }
  const lane = ROLE_META[role].lane;
  const full = RED_TO_BLUE_WAYPOINTS[lane];
  return [RIFT_FOUNTAINS.red.clone(), ...full.slice(0, 5)];
}

export const AI_BOT_NAMES = [
  '疾风之刃',
  '暗影行者',
  '星穹射手',
  '圣光守护',
  '峡谷先锋',
  '暮光猎手',
  '诺克萨斯之怒',
  '德玛西亚之力',
  '冰霜指挥官',
  '龙魂掌控者',
];
