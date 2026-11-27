import * as THREE from 'three';
import type { Team } from '../types/combat';
import type { LaneId, RoleSlotId } from '../types/game';
import type { HeroId } from '../types/hero';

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

/** 5 clean spawn pad positions right inside each team's Fountain */
export function getRiftHeroSpawn(team: Team, slotIndex: number): THREE.Vector3 {
  const base = RIFT_FOUNTAINS[team];
  const dir = team === 'blue' ? 1 : -1;
  // Neat fan arc just in front of Fountain Obelisk facing out toward Nexus
  const offsets: [number, number][] = [
    [dir * 2.2, -dir * 2.2],
    [dir * 0.6, -dir * 3.1],
    [dir * 3.1, -dir * 0.6],
    [dir * 1.4, -dir * 0.8],
    [dir * 0.8, -dir * 1.4],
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
  tier: 1 | 2 | 4,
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
 * All 24 official Summoner's Rift structures (16 Turrets + 6 Inhibitors + 2 Nexuses)
 * pixel-calibrated directly onto Riot's 5x5 stitched grnd_terrain painted stone sockets!
 */
export const RIFT_STRUCTURES: RiftStructureSpec[] = [
  // ===== BLUE TEAM (12 Structures) =====
  // Top Lane
  makeTurret('blue_top_t1', 'blue', 'top', 1, '蓝方上路一塔', [0.072, 0.305], [0.095, 0.145], 2400),
  makeTurret('blue_top_t2', 'blue', 'top', 2, '蓝方上路二塔', [0.088, 0.556], [0.072, 0.305], 2600, {
    prereqAll: ['blue_top_t1'],
  }),
  makeInhib('blue_top_inhib', 'blue', 'top', '蓝方上路水晶', [0.056, 0.764], [0.088, 0.556], 'blue_top_t2'),
  // Mid Lane
  makeTurret('blue_mid_t1', 'blue', 'mid', 1, '蓝方中路一塔', [0.386, 0.566], [0.5, 0.5], 2400),
  makeTurret('blue_mid_t2', 'blue', 'mid', 2, '蓝方中路二塔', [0.302, 0.726], [0.386, 0.566], 2600, {
    prereqAll: ['blue_mid_t1'],
  }),
  makeInhib('blue_mid_inhib', 'blue', 'mid', '蓝方中路水晶', [0.197, 0.785], [0.302, 0.726], 'blue_mid_t2'),
  // Bot Lane
  makeTurret('blue_bot_t1', 'blue', 'bot', 1, '蓝方下路一塔', [0.715, 0.935], [0.855, 0.9], 2400),
  makeTurret('blue_bot_t2', 'blue', 'bot', 2, '蓝方下路二塔', [0.428, 0.916], [0.715, 0.935], 2600, {
    prereqAll: ['blue_bot_t1'],
  }),
  makeInhib('blue_bot_inhib', 'blue', 'bot', '蓝方下路水晶', [0.217, 0.935], [0.428, 0.916], 'blue_bot_t2'),
  // Base Nexus Twin Turrets + Nexus (pixel-calibrated dead-center on painted dark sockets!)
  makeTurret('blue_nexus_t1', 'blue', 'base', 4, '蓝方门牙塔·左', [0.095, 0.861], [0.197, 0.785], 2500, {
    prereqAnyDestroyed: ['blue_top_inhib', 'blue_mid_inhib', 'blue_bot_inhib'],
  }),
  makeTurret('blue_nexus_t2', 'blue', 'base', 4, '蓝方门牙塔·右', [0.126, 0.896], [0.197, 0.785], 2500, {
    prereqAnyDestroyed: ['blue_top_inhib', 'blue_mid_inhib', 'blue_bot_inhib'],
  }),
  makeNexus('blue'),

  // ===== RED TEAM (12 Structures) =====
  // Top Lane
  makeTurret('red_top_t1', 'red', 'top', 1, '红方上路一塔', [0.285, 0.062], [0.145, 0.095], 2400),
  makeTurret('red_top_t2', 'red', 'top', 2, '红方上路二塔', [0.558, 0.074], [0.285, 0.062], 2600, {
    prereqAll: ['red_top_t1'],
  }),
  makeInhib('red_top_inhib', 'red', 'top', '红方上路水晶', [0.768, 0.056], [0.558, 0.074], 'red_top_t2'),
  // Mid Lane
  makeTurret('red_mid_t1', 'red', 'mid', 1, '红方中路一塔', [0.614, 0.434], [0.5, 0.5], 2400),
  makeTurret('red_mid_t2', 'red', 'mid', 2, '红方中路二塔', [0.692, 0.27], [0.614, 0.434], 2600, {
    prereqAll: ['red_mid_t1'],
  }),
  makeInhib('red_mid_inhib', 'red', 'mid', '红方中路水晶', [0.791, 0.194], [0.692, 0.27], 'red_mid_t2'),
  // Bot Lane
  makeTurret('red_bot_t1', 'red', 'bot', 1, '红方下路一塔', [0.928, 0.692], [0.905, 0.85], 2400),
  makeTurret('red_bot_t2', 'red', 'bot', 2, '红方下路二塔', [0.916, 0.436], [0.928, 0.692], 2600, {
    prereqAll: ['red_bot_t1'],
  }),
  makeInhib('red_bot_inhib', 'red', 'bot', '红方下路水晶', [0.936, 0.218], [0.916, 0.436], 'red_bot_t2'),
  // Base Nexus Twin Turrets + Nexus
  makeTurret('red_nexus_t1', 'red', 'base', 4, '红方门牙塔·左', [0.864, 0.094], [0.791, 0.194], 2500, {
    prereqAnyDestroyed: ['red_top_inhib', 'red_mid_inhib', 'red_bot_inhib'],
  }),
  makeTurret('red_nexus_t2', 'red', 'base', 4, '红方门牙塔·右', [0.896, 0.126], [0.791, 0.194], 2500, {
    prereqAnyDestroyed: ['red_top_inhib', 'red_mid_inhib', 'red_bot_inhib'],
  }),
  makeNexus('red'),
];

/** Exact 3-Lane Blue->Red polylines calibrated cleanly along the center of Top, Mid, and Bot lanes */
const RAW_LANE_UVS: Record<LaneId, [number, number][]> = {
  top: [
    [0.095, 0.86],
    [0.077, 0.728],
    [0.075, 0.556],
    [0.072, 0.305],
    [0.095, 0.145],
    [0.145, 0.095],
    [0.285, 0.068],
    [0.558, 0.074],
    [0.768, 0.062],
    [0.885, 0.095],
  ],
  mid: [
    [0.125, 0.868],
    [0.222, 0.778],
    [0.315, 0.7],
    [0.395, 0.585],
    [0.5, 0.5],
    [0.605, 0.415],
    [0.685, 0.295],
    [0.79, 0.194],
    [0.88, 0.115],
  ],
  bot: [
    [0.135, 0.905],
    [0.27, 0.916],
    [0.435, 0.922],
    [0.715, 0.93],
    [0.855, 0.9],
    [0.905, 0.85],
    [0.925, 0.692],
    [0.922, 0.436],
    [0.93, 0.225],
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
  // Guide from Fountain -> Base exit -> T2 -> T1 -> Midpoint of lane!
  const endIdx = lane === 'mid' ? 4 : 4;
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

/**
 * 12 solid mossy cliff islands strictly inside the dark unwalkable Summoner's Rift jungle walls:
 * Provides both smooth circle-sliding wall collision (plus Vayne E wall-stun!) and 1:1 visual cliffs/trees!
 */
const RAW_CLIFFS: [number, number, number, 'blue' | 'red', number][] = [
  // NW Blue Jungle cliffs (between Top & Mid, south of river)
  [0.18, 0.435, 0.034, 'blue', 0.95],
  [0.295, 0.545, 0.030, 'blue', 0.85],
  [0.185, 0.605, 0.034, 'blue', 0.92],
  // North Red Jungle cliffs (between Top & Mid, north of river)
  [0.455, 0.215, 0.034, 'red', 1.0],
  [0.555, 0.23, 0.032, 'red', 0.92],
  [0.565, 0.325, 0.028, 'red', 0.84],
  // SE Blue Jungle cliffs (between Mid & Bot, south of river)
  [0.435, 0.675, 0.028, 'blue', 0.84],
  [0.445, 0.78, 0.034, 'blue', 0.95],
  [0.585, 0.775, 0.034, 'blue', 0.92],
  // East Red Jungle cliffs (between Mid & Bot, north of river)
  [0.705, 0.455, 0.030, 'red', 0.9],
  [0.82, 0.435, 0.032, 'red', 0.88],
  [0.815, 0.595, 0.034, 'red', 0.94],
];

export const RIFT_JUNGLE_CLIFFS: RiftCliffObstacle[] = RAW_CLIFFS.map(([u, v, rUv, side, heightScale]) => {
  const p = uvToRiftWorld(u, v);
  return { x: p.x, z: p.z, radius: rUv * RIFT_WORLD_SIZE, side, heightScale };
});

/** 8 authentic Summoner's Rift river & lane stealth brush clusters */
export const RIFT_BRUSH_SPOTS: { pos: THREE.Vector3; radius: number }[] = [
  { pos: uvToRiftWorld(0.442, 0.442), radius: 2.6 }, // Mid NW River Brush
  { pos: uvToRiftWorld(0.558, 0.558), radius: 2.6 }, // Mid SE River Brush
  { pos: uvToRiftWorld(0.185, 0.165), radius: 2.8 }, // Top River Mouth Brush
  { pos: uvToRiftWorld(0.095, 0.105), radius: 2.8 }, // Top Lane Bend Brush
  { pos: uvToRiftWorld(0.815, 0.835), radius: 2.8 }, // Bot River Mouth Brush
  { pos: uvToRiftWorld(0.905, 0.895), radius: 2.8 }, // Bot Lane Bend Brush
  { pos: uvToRiftWorld(0.285, 0.365), radius: 2.3 }, // Top River Pixel Brush
  { pos: uvToRiftWorld(0.715, 0.635), radius: 2.3 }, // Bot River Pixel Brush
];

function pointToSegDist2D(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq < 1e-6) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}

/**
 * Returns minimum Euclidean distance from (x, z) to any Top/Mid/Bot minion lane centerline.
 * Used by JungleManager to strictly fence jungle monsters inside the jungle (zero lane intrusion!).
 */
export function getMinDistanceToMinionLanes(x: number, z: number): number {
  let best = Infinity;
  const lanes: LaneId[] = ['top', 'mid', 'bot'];
  for (let l = 0; l < lanes.length; l++) {
    const pts = BLUE_TO_RED_WAYPOINTS[lanes[l]];
    for (let i = 0; i < pts.length - 1; i++) {
      const d = pointToSegDist2D(x, z, pts[i].x, pts[i].z, pts[i + 1].x, pts[i + 1].z);
      if (d < best) best = d;
    }
  }
  return best;
}

export function isPointOnMinionLane(x: number, z: number, corridorHalfWidth = 7.8): boolean {
  return getMinDistanceToMinionLanes(x, z) < corridorHalfWidth;
}

/** Clamps a world position smoothly inside the full 3-lane Rift perimeter and slides cleanly around jungle cliffs */
export function clampToRiftArena(pos: THREE.Vector3, radius = 0.6): { hitWall: boolean } {
  let hitWall = false;
  const lim = RIFT_PLAYABLE_LIMIT - radius;
  if (pos.x < -lim) {
    pos.x = -lim;
    hitWall = true;
  } else if (pos.x > lim) {
    pos.x = lim;
    hitWall = true;
  }
  if (pos.z < -lim) {
    pos.z = -lim;
    hitWall = true;
  } else if (pos.z > lim) {
    pos.z = lim;
    hitWall = true;
  }

  for (let i = 0; i < RIFT_JUNGLE_CLIFFS.length; i++) {
    const c = RIFT_JUNGLE_CLIFFS[i];
    const dx = pos.x - c.x;
    const dz = pos.z - c.z;
    const minDist = c.radius + radius;
    const distSq = dx * dx + dz * dz;
    if (distSq < minDist * minDist) {
      const dist = Math.sqrt(distSq);
      if (dist > 0.001) {
        pos.x = c.x + (dx / dist) * minDist;
        pos.z = c.z + (dz / dist) * minDist;
      } else {
        pos.x = c.x + minDist;
      }
      hitWall = true;
    }
  }
  return { hitWall };
}

export function hitsRiftCliff(pos: THREE.Vector3, radius = 0.6): boolean {
  const lim = RIFT_PLAYABLE_LIMIT - radius;
  if (Math.abs(pos.x) >= lim - 0.1 || Math.abs(pos.z) >= lim - 0.1) return true;
  for (let i = 0; i < RIFT_JUNGLE_CLIFFS.length; i++) {
    const c = RIFT_JUNGLE_CLIFFS[i];
    const dx = pos.x - c.x;
    const dz = pos.z - c.z;
    const minDist = c.radius + radius + 0.2;
    if (dx * dx + dz * dz <= minDist * minDist) return true;
  }
  return false;
}

export interface RiftJungleCampSpec {
  id: string;
  kind: 'red' | 'blue' | 'crab' | 'dragon' | 'baron' | 'gromp' | 'wolf' | 'raptor' | 'krug';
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
 * All 16 authentic Wild Rift / Summoner's Rift Jungle Camps & River Objectives pixel-calibrated
 * strictly inside Riot's painted jungle alcoves & river pits (verified >= 11.5 world units clear
 * of all 3 minion lanes & clear of all 12 jungle cliffs!):
 * - Buffs spawn at 3s; Minor camps at 5s; Scuttle Crabs at 12s; Elemental Dragon at 25s; Baron Nashor at 65s!
 */
export const RIFT_JUNGLE_CAMPS: RiftJungleCampSpec[] = [
  makeCamp('blue_blue', 'blue', '蓝 Buff · 苍蓝魔像', 'blue', [0.262, 0.478], [0.34, 0.44], {
    maxHp: 1350, ad: 48, attackRange: 2.3, attackInterval: 1.35, radius: 1.15, barHeight: 3.1,
    goldReward: 110, xpReward: 140, initialSpawnSec: 3, respawnSec: 85,
  }),
  makeCamp('blue_red', 'red', '红 Buff · 绯红树怪', 'blue', [0.522, 0.720], [0.5, 0.62], {
    maxHp: 1350, ad: 52, attackRange: 2.3, attackInterval: 1.35, radius: 1.15, barHeight: 3.1,
    goldReward: 110, xpReward: 140, initialSpawnSec: 3, respawnSec: 85,
  }),
  makeCamp('red_red', 'red', '红 Buff · 绯红树怪', 'red', [0.478, 0.280], [0.5, 0.38], {
    maxHp: 1350, ad: 52, attackRange: 2.3, attackInterval: 1.35, radius: 1.15, barHeight: 3.1,
    goldReward: 110, xpReward: 140, initialSpawnSec: 3, respawnSec: 85,
  }),
  makeCamp('red_blue', 'blue', '蓝 Buff · 苍蓝魔像', 'red', [0.738, 0.522], [0.66, 0.56], {
    maxHp: 1350, ad: 48, attackRange: 2.3, attackInterval: 1.35, radius: 1.15, barHeight: 3.1,
    goldReward: 110, xpReward: 140, initialSpawnSec: 3, respawnSec: 85,
  }),
  // Classic 4 Minor Camps strictly tucked inside painted jungle alcoves (100% clear of Top/Mid/Bot lanes!)
  makeCamp('blue_gromp', 'gromp', '魔沼蛙', 'blue', [0.165, 0.522], [0.262, 0.478], {
    maxHp: 980, ad: 38, attackRange: 3.4, attackInterval: 1.45, radius: 0.95, barHeight: 2.35,
    goldReward: 85, xpReward: 110, initialSpawnSec: 5, respawnSec: 70,
  }),
  makeCamp('blue_wolf', 'wolf', '暗影狼', 'blue', [0.258, 0.612], [0.34, 0.56], {
    maxHp: 920, ad: 36, attackRange: 2.0, attackInterval: 1.25, radius: 0.9, barHeight: 2.1,
    goldReward: 80, xpReward: 105, initialSpawnSec: 5, respawnSec: 70,
  }),
  makeCamp('blue_raptor', 'raptor', '锋喙鸟', 'blue', [0.486, 0.630], [0.44, 0.58], {
    maxHp: 880, ad: 34, attackRange: 2.3, attackInterval: 1.25, radius: 0.85, barHeight: 2.15,
    goldReward: 80, xpReward: 100, initialSpawnSec: 5, respawnSec: 70,
  }),
  makeCamp('blue_krug', 'krug', '石甲虫', 'blue', [0.556, 0.848], [0.522, 0.720], {
    maxHp: 1040, ad: 40, attackRange: 2.1, attackInterval: 1.4, radius: 0.95, barHeight: 2.25,
    goldReward: 90, xpReward: 115, initialSpawnSec: 5, respawnSec: 70,
  }),
  makeCamp('red_gromp', 'gromp', '魔沼蛙', 'red', [0.835, 0.478], [0.738, 0.522], {
    maxHp: 980, ad: 38, attackRange: 3.4, attackInterval: 1.45, radius: 0.95, barHeight: 2.35,
    goldReward: 85, xpReward: 110, initialSpawnSec: 5, respawnSec: 70,
  }),
  makeCamp('red_wolf', 'wolf', '暗影狼', 'red', [0.742, 0.388], [0.66, 0.44], {
    maxHp: 920, ad: 36, attackRange: 2.0, attackInterval: 1.25, radius: 0.9, barHeight: 2.1,
    goldReward: 80, xpReward: 105, initialSpawnSec: 5, respawnSec: 70,
  }),
  makeCamp('red_raptor', 'raptor', '锋喙鸟', 'red', [0.514, 0.370], [0.56, 0.42], {
    maxHp: 880, ad: 34, attackRange: 2.3, attackInterval: 1.25, radius: 0.85, barHeight: 2.15,
    goldReward: 80, xpReward: 100, initialSpawnSec: 5, respawnSec: 70,
  }),
  makeCamp('red_krug', 'krug', '石甲虫', 'red', [0.444, 0.152], [0.478, 0.280], {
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
  makeCamp('dragon', 'dragon', '元素亚龙 · 炼狱', 'river', [0.678, 0.708], [0.60, 0.63], {
    maxHp: 3400, ad: 78, attackRange: 4.5, attackInterval: 1.45, radius: 1.7, barHeight: 4.3,
    goldReward: 150, xpReward: 210, initialSpawnSec: 25, respawnSec: 90,
  }),
  // Baron Nashor dead-center inside painted Baron Pit void floor (spawns at 65s!)
  makeCamp('baron', 'baron', '纳什男爵', 'river', [0.320, 0.275], [0.40, 0.36], {
    maxHp: 5600, ad: 118, attackRange: 5.4, attackInterval: 1.35, radius: 2.05, barHeight: 5.0,
    goldReward: 260, xpReward: 320, initialSpawnSec: 65, respawnSec: 120,
  }),
];

/** 2 classic River Honeyfruit (蜜糖果实) spots — walk close to harvest instant HP & Mana recovery! */
export const RIFT_HONEYFRUIT_SPOTS: { id: string; pos: THREE.Vector3 }[] = [
  { id: 'fruit_top', pos: uvToRiftWorld(0.315, 0.395) },
  { id: 'fruit_bot', pos: uvToRiftWorld(0.685, 0.605) },
];

/** Returns the index [0..7] of the stealth brush containing `pos`, or -1 if outside all brushes */
export function getRiftBrushIndex(pos: THREE.Vector3): number {
  for (let i = 0; i < RIFT_BRUSH_SPOTS.length; i++) {
    const b = RIFT_BRUSH_SPOTS[i];
    const dx = pos.x - b.pos.x;
    const dz = pos.z - b.pos.z;
    if (dx * dx + dz * dz <= b.radius * b.radius) return i;
  }
  return -1;
}

export const LANE_LABELS: Record<LaneId, { name: string; short: string; badgeColor: string; desc: string }> = {
  top: { name: '上路', short: '上单', badgeColor: '#f59e0b', desc: '单人战士抗压推塔线' },
  mid: { name: '中路', short: '中单', badgeColor: '#38bdf8', desc: '法师刺客核心节奏线' },
  bot: { name: '下路', short: '下路', badgeColor: '#4ade80', desc: '双人射手辅助对拼线' },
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
    label: '单人路',
    fullName: '单人路 · 凯旋男爵线',
    short: '上',
    lane: 'top',
    badgeColor: '#f59e0b',
    desc: '战士坦克单挑推塔 · 掌控上路男爵河道',
    iconPath: './assets/ui/lobby/pos_top.png',
    activeIconPath: './assets/ui/lobby/pos_top_blue.png',
    mapAnchor: [0.16, 0.2],
    recommendedHeroes: ['darius', 'garen', 'riven', 'malphite', 'fiora', 'jax', 'nasus'],
    defaultSummoner: 'ignite',
  },
  roam: {
    label: '打野',
    fullName: '打野 · 全图野区控龙',
    short: '野',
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
    short: '中',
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
    short: '下',
    lane: 'bot',
    badgeColor: '#4ade80',
    desc: '远程高输出核心 · 携手辅助压制下路与小龙坑',
    iconPath: './assets/ui/lobby/pos_bottom.png',
    activeIconPath: './assets/ui/lobby/pos_bottom_blue.png',
    mapAnchor: [0.82, 0.84],
    recommendedHeroes: ['ezreal', 'vayne', 'jinx', 'ashe', 'caitlyn', 'miss_fortune', 'lucian'],
    defaultSummoner: 'heal',
  },
  bot_sup: {
    label: '辅助',
    fullName: '辅助 · 游走护航',
    short: '辅',
    lane: 'bot',
    badgeColor: '#2dd4bf',
    desc: '视野布控与保护开团 · 下路双人协同推进',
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
