import * as THREE from 'three';
import type { QualityLevel, QualityPreset } from '../types/game';

/**
 * Mid-lane coordinate convention:
 * Classic diagonal Summoner's Rift mid lane running from Blue (bottom-left: -X, +Z)
 * to Red (top-right: +X, -Z).
 * Normalized lane vector LANE_DIR = normalize(1, 0, -1).
 * Lateral perpendicular vector LANE_PERP = normalize(1, 0, 1).
 */
export const SQRT1_2 = Math.SQRT1_2;
export const LANE_DIR = new THREE.Vector3(SQRT1_2, 0, -SQRT1_2);
export const LANE_PERP = new THREE.Vector3(SQRT1_2, 0, SQRT1_2);

export const LANE_HALF_LENGTH = 36; // total length 72 units along mid lane
export const LANE_HALF_WIDTH = 9.2; // solid corridor walls at +/- 9.2 lateral units (for Vayne E!)

/** Convert lane coordinates (s along blue->red, t lateral) into world X,Z */
export function laneToWorld(s: number, t = 0): THREE.Vector3 {
  return new THREE.Vector3(
    s * LANE_DIR.x + t * LANE_PERP.x,
    0,
    s * LANE_DIR.z + t * LANE_PERP.z,
  );
}

/** Project world (x, z) into lane coordinates { s: blue->red, t: lateral } */
export function worldToLane(x: number, z: number): { s: number; t: number } {
  return {
    s: x * LANE_DIR.x + z * LANE_DIR.z,
    t: x * LANE_PERP.x + z * LANE_PERP.z,
  };
}

// Strategic mid-lane anchors
export const BLUE_FOUNTAIN_POS = laneToWorld(-32.5, 0);
export const RED_FOUNTAIN_POS = laneToWorld(32.5, 0);

export const BLUE_HERO_SPAWN = laneToWorld(-29.5, 0);
export const RED_HERO_SPAWN = laneToWorld(29.5, 0);

export const BLUE_TURRET_POS = laneToWorld(-18.5, 0);
export const RED_TURRET_POS = laneToWorld(18.5, 0);

export const BLUE_MINION_SPAWN = laneToWorld(-26.5, 0);
export const RED_MINION_SPAWN = laneToWorld(26.5, 0);

// Battlefield tuning
export const FIRST_WAVE_DELAY = 1.2; // first wave marches right away, then every 30s!
export const WAVE_INTERVAL = 30.0; // exact 30s wave interval per spec
export const MINION_SPAWN_STAGGER = 0.55; // spacing between individual minions in a wave

export const TURRET_STATS = {
  maxHp: 3200,
  attackRange: 9.8,
  attackDamage: 185,
  armorPenRatio: 0.3, // Authentic LoL/Wild Rift 30% turret armor penetration
  attackInterval: 1.15,
  armor: 45,
  magicResist: 45,
  radius: 1.85,
  projectileSpeed: 23,
};

/** Authentic Wild Rift tiered turret base damage: Outer T1 = 185, Inner T2 = 215, Inhibitor T3 / Nexus T4 = 245 */
export function getTurretBaseDamage(tier: number): number {
  if (tier >= 3) return 245;
  if (tier === 2) return 215;
  return TURRET_STATS.attackDamage;
}

export const MELEE_MINION_STATS = {
  maxHp: 465,
  attackDamage: 16,
  attackRange: 1.8,
  attackInterval: 1.1,
  moveSpeed: 3.4,
  radius: 0.58,
  goldReward: 21,
  xpReward: 60,
};

export const CASTER_MINION_STATS = {
  maxHp: 295,
  attackDamage: 24,
  attackRange: 5.8,
  attackInterval: 1.35,
  moveSpeed: 3.4,
  radius: 0.5,
  goldReward: 14,
  xpReward: 38,
};

export const SIEGE_MINION_STATS = {
  maxHp: 820,
  attackDamage: 38,
  attackRange: 4.8,
  attackInterval: 1.05,
  moveSpeed: 3.4,
  radius: 0.72,
  goldReward: 60,
  xpReward: 93,
  turretDamageMult: 1.35,
};

export const SUPER_MINION_BASE_STATS = {
  maxHp: 1380,
  attackDamage: 74,
  attackRange: 2.0,
  attackInterval: 1.0,
  moveSpeed: 3.65,
  radius: 0.82,
  goldReward: 85,
  xpReward: 110,
  turretDamageMult: 1.45,
};

/**
 * Authentic Wild Rift Siege (Cannon) Minion cadence:
 *  - 0:00 ~ 1:30 (Waves 1-2): No siege minions yet (early laning phase)
 *  - 1:30 ~ 7:00 (Wave 3+):   Every 3rd wave spawns a Siege Minion
 *  - 7:00 ~ 12:00 (Midgame):  Every 2nd wave spawns a Siege Minion
 *  - 12:00+ (Lategame push):  Every wave spawns a Siege Minion
 */
export function shouldWaveSpawnSiege(waveNumber: number, elapsedSec: number): boolean {
  if (elapsedSec < 85 && waveNumber < 3) return false;
  if (elapsedSec >= 720) return true;
  if (elapsedSec >= 420) return waveNumber % 2 === 0;
  return waveNumber >= 3 && waveNumber % 3 === 0;
}

/**
 * Authentic Wild Rift Minion Time-Scaling Curve:
 *  - 0:00 ~ 2:00: Base stats (tier 0)
 *  - From 2:00 onward: +1 upgrade tier every 90 seconds (up to 12 tiers) scaling HP, AD & Armor
 *  - From 10:00 onward: +12% lane march move speed for decisive late-game wave pushing
 */
export function getMinionScaledStats(
  kind: 'melee' | 'caster' | 'siege' | 'super',
  elapsedSec: number,
): {
  maxHp: number;
  attackDamage: number;
  armor: number;
  magicResist: number;
  moveSpeed: number;
  attackRange: number;
  attackInterval: number;
  radius: number;
  goldReward: number;
  xpReward: number;
  turretDamageMult: number;
} {
  const tier = elapsedSec < 120 ? 0 : Math.min(12, Math.floor((elapsedSec - 120) / 90) + 1);
  const speedMult = elapsedSec >= 600 ? 1.12 : 1.0;

  if (kind === 'super') {
    const b = SUPER_MINION_BASE_STATS;
    return {
      ...b,
      maxHp: Math.round(b.maxHp + tier * 140),
      attackDamage: Math.round(b.attackDamage + tier * 8.0),
      armor: Math.round(35 + tier * 2.5),
      magicResist: Math.round(25 + tier * 1.5),
      moveSpeed: Number((b.moveSpeed * speedMult).toFixed(2)),
    };
  }
  if (kind === 'siege') {
    const b = SIEGE_MINION_STATS;
    return {
      ...b,
      maxHp: Math.round(b.maxHp + tier * 95),
      attackDamage: Math.round(b.attackDamage + tier * 5.5),
      armor: Math.round(20 + tier * 2.0),
      magicResist: Math.round(16 + tier * 1.2),
      moveSpeed: Number((b.moveSpeed * speedMult).toFixed(2)),
    };
  }
  if (kind === 'caster') {
    const b = CASTER_MINION_STATS;
    return {
      ...b,
      maxHp: Math.round(b.maxHp + tier * 28),
      attackDamage: Math.round(b.attackDamage + tier * 4.0),
      armor: Math.round(6 + tier * 1.0),
      magicResist: Math.round(8 + tier * 0.8),
      moveSpeed: Number((b.moveSpeed * speedMult).toFixed(2)),
      turretDamageMult: 1.0,
    };
  }
  const b = MELEE_MINION_STATS;
  return {
    ...b,
    maxHp: Math.round(b.maxHp + tier * 48),
    attackDamage: Math.round(b.attackDamage + tier * 2.5),
    armor: Math.round(12 + tier * 1.5),
    magicResist: Math.round(8 + tier * 0.8),
    moveSpeed: Number((b.moveSpeed * speedMult).toFixed(2)),
    turretDamageMult: 1.0,
  };
}

export const RECALL_DURATION = 4.0;
export const FOUNTAIN_HEAL_RADIUS = 5.4;
export const FOUNTAIN_LASER_RADIUS = 6.8;
export const FOUNTAIN_LASER_DPS = 1000;

export const TURRET_PLATING_END_SEC = 420; // First 7 minutes: outer turret plating active
export const TURRET_PLATE_GOLD = 125; // +125G per turret plate destroyed
export const TURRET_BACKDOOR_DR = 0.66; // 66% damage reduction when no enemy minions near turret
export const INHIBITOR_RESPAWN_SEC = 180; // Destroyed lane Inhibitor respawns after 3 minutes

export const HERO_KILL_GOLD = 300;
export const HERO_KILL_XP = 220;
export const FIRST_BLOOD_BONUS = 100;
export const ASSIST_WINDOW_SEC = 10.0;
export const ASSIST_GOLD_POOL = 150;
export const MULTIKILL_WINDOW_SEC = 10.0;
export const PASSIVE_GOLD_PER_SEC = 3.2; // Wild Rift faster mobile gold tempo

export const MAX_LEVEL = 15; // Authentic Wild Rift 15-level cap (Ult unlocks Lv.5, 9, 13)

/** Fast Wild Rift XP curve: ~40s to Lv.2, ~2m to Lv.5 Ultimate unlock */
export function xpForNextLevel(level: number): number {
  return 135 + (level - 1) * 85;
}

/** Authentic Wild Rift dynamic respawn duration scaling from 7s early to 38s late game */
export function getRespawnDuration(level: number, elapsedSec: number): number {
  const mins = elapsedSec / 60;
  return Math.round(Math.max(7, Math.min(38, 6.5 + level * 1.45 + mins * 1.15)));
}

// ===== Phase 2: Wild Rift Jungle, Smite, Vision & Fog of War Constants =====
export const SUMMONER_SMITE_COOLDOWN = 22;
export const SUMMONER_SMITE_RANGE = 9.0;

export function getSmiteMonsterDamage(level: number): number {
  return 450 + level * 45;
}

export function getSmiteHeroDamage(level: number): number {
  return 85 + level * 12;
}

export const WARD_COOLDOWN_SEC = 35;
export const WARD_DURATION_SEC = 90;
export const WARD_MAX_CHARGES = 2;
export const WARD_MAX_ACTIVE = 2;
export const WARD_PLACE_RANGE = 6.5;

export const HERO_VISION_RADIUS = 16.5;
export const MINION_VISION_RADIUS = 9.5;
export const STRUCTURE_VISION_RADIUS = 14.5;
export const WARD_VISION_RADIUS = 13.5;
export const SHRINE_VISION_RADIUS = 11.5;

export const JUNGLE_BUFF_DURATION_SEC = 90;
export const BARON_BUFF_DURATION_SEC = 90;
export const SCUTTLE_SHRINE_DURATION_SEC = 60;
export const BRUSH_REVEAL_ON_ATTACK_SEC = 1.5;

export const QUALITY_PRESETS: Record<QualityLevel, QualityPreset> = {
  low: {
    label: '低',
    maxDpr: 1.0,
    shadows: false,
    shadowMapSize: 512,
    particleBudget: 56,
    antialias: false,
  },
  medium: {
    label: '中',
    maxDpr: 1.25,
    shadows: true,
    shadowMapSize: 512,
    particleBudget: 110,
    antialias: false,
  },
  high: {
    label: '高',
    maxDpr: 1.5,
    shadows: true,
    shadowMapSize: 1024,
    particleBudget: 180,
    antialias: true,
  },
};

export const LOL_MODEL_CDN_BASES = [
  './assets/lol_models/',
  'https://cdn.jsdelivr.net/gh/tengge1/lol-model-viewer@master/LOLModelViewer/LOLModelViewer/resource/',
  'https://tengge1.github.io/lol-model-viewer/LOLModelViewer/LOLModelViewer/resource/',
];

export const TENCENT_CDN_BASE = 'https://game.gtimg.cn/images/lol/act/img';
export const CDRAGON_ZH_VO_BASE =
  'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/zh_cn/v1/champion-choose-vo';
