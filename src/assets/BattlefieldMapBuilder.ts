import * as THREE from 'three';
import {
  BLUE_FOUNTAIN_POS,
  LANE_DIR,
  LANE_HALF_LENGTH,
  LANE_HALF_WIDTH,
  RED_FOUNTAIN_POS,
  laneToWorld,
  worldToLane,
} from '../config/constants';
import {
  RIFT_OFFICIAL_BRUSH_CLUSTERS,
  RIFT_OFFICIAL_BRUSH_TUFTS,
} from '../config/riftBrushData';
import {
  RIFT_BASE_GATE_SPOTS,
  RIFT_FOUNTAINS,
  RIFT_JUNGLE_CAMPS,
  RIFT_NEXUS_POS,
  RIFT_WORLD_SIZE,
  getAramBrushIndex,
  getRiftBrushIndex,
  sampleRiftSdf,
  uvToRiftWorld,
} from '../config/riftMap';
import {
  NAV_FLAG_BASE_BLUE,
  NAV_FLAG_BASE_RED,
  NAV_FLAG_RIVER,
  getNavFlagsAtWorld,
  getNavGridBuffers,
} from '../config/riftNavGrid';
import type { MapTheme } from '../types/game';
import { vfxTextureBank } from './VfxTextureBank';
import { worldModelBank } from './WorldModelBank';

export interface BuiltBattlefieldMap {
  root: THREE.Group;
  isCustomGlb: boolean;
  /** Per-frame update for flowing river shader, Base Energy Gates, instanced swaying brushes, and ambient rune glow */
  update?: (dt: number, heroPositions: THREE.Vector3[]) => void;
  /** Returns true when a world position is concealed inside one of the river/lane brushes */
  isInsideBrush?: (pos: THREE.Vector3) => boolean;
  /** Toggle visibility of ARAM bridge Health Relic crystal orbs when harvested / respawned */
  setAramRelicActive?: (index: number, active: boolean) => void;
}

interface BrushBladeInstance {
  index: number;
  pos: THREE.Vector3;
  scale: THREE.Vector3;
  rotY: number;
  baseRotZ: number;
  baseRotX: number;
}

interface BrushCluster {
  worldPos: THREE.Vector3;
  radius: number;
  blades: BrushBladeInstance[];
  phaseOffset: number;
  rustle: number;
  isRiver?: boolean;
}

const texLoader = new THREE.TextureLoader();

function loadMapTex(
  relPath: string,
  opts?: { repeatX?: number; repeatY?: number; rotation?: number },
): THREE.Texture {
  const tex = texLoader.load(relPath);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (opts?.repeatX || opts?.repeatY) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(opts.repeatX ?? 1, opts.repeatY ?? 1);
  } else {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  if (opts?.rotation) {
    tex.center.set(0.5, 0.5);
    tex.rotation = opts.rotation;
  }
  return tex;
}

function makeMat(
  color: THREE.ColorRepresentation,
  opts?: {
    map?: THREE.Texture;
    roughness?: number;
    metalness?: number;
    emissive?: THREE.ColorRepresentation;
    emissiveIntensity?: number;
    transparent?: boolean;
    opacity?: number;
    flatShading?: boolean;
    alphaTest?: number;
    side?: THREE.Side;
  },
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    map: opts?.map,
    roughness: opts?.roughness ?? 0.86,
    metalness: opts?.metalness ?? 0.06,
    emissive: opts?.emissive ?? 0x000000,
    emissiveIntensity: opts?.emissiveIntensity ?? 0,
    transparent: opts?.transparent ?? false,
    opacity: opts?.opacity ?? 1,
    flatShading: opts?.flatShading ?? false,
    alphaTest: opts?.alphaTest ?? 0,
    side: opts?.side ?? THREE.FrontSide,
  });
}

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const denom = edge1 - edge0;
  if (Math.abs(denom) < 1e-6) return x >= edge1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / denom));
  return t * t * (3 - 2 * t);
}

const BARON_CAMP_POS = RIFT_JUNGLE_CAMPS.find((c) => c.id === 'baron')?.pos ?? new THREE.Vector3(-27.8, 0, -34.9);
const DRAGON_CAMP_POS = RIFT_JUNGLE_CAMPS.find((c) => c.id === 'dragon')?.pos ?? new THREE.Vector3(26.9, 0, 32.8);

/**
 * Classifies any world (wx, wz) wall cell into 5 official Summoner's Rift architectural/geological biomes:
 * - x = Blue Order Demacian Base Stone Fortress Wall
 * - y = Red Chaos Noxian Base Stone Fortress Wall
 * - z = Dragon / Baron Pit Canyon Cliff Rim
 * - w = Red Jungle Warm Mossy Cliff (otherwise Blue Jungle Cool Violet-Moss Cliff)
 */
function classifyRiftWallZone(wx: number, wz: number): [number, number, number, number] {
  const flags = getNavFlagsAtWorld(wx, wz);
  const d = sampleRiftSdf(wx, wz);
  const distBlueNexus = Math.hypot(wx - RIFT_NEXUS_POS.blue.x, wz - RIFT_NEXUS_POS.blue.z);
  const distRedNexus = Math.hypot(wx - RIFT_NEXUS_POS.red.x, wz - RIFT_NEXUS_POS.red.z);
  const isBlueWall = (flags & NAV_FLAG_BASE_BLUE) !== 0 || (d < 0.4 && distBlueNexus < 42.5);
  const isRedWall = (flags & NAV_FLAG_BASE_RED) !== 0 || (d < 0.4 && distRedNexus < 42.5);
  if (isBlueWall) return [1, 0, 0, 0];
  if (isRedWall) return [0, 1, 0, 0];

  const distBaron = Math.hypot(wx - BARON_CAMP_POS.x, wz - BARON_CAMP_POS.z);
  const distDragon = Math.hypot(wx - DRAGON_CAMP_POS.x, wz - DRAGON_CAMP_POS.z);
  const pitW = Math.max(smoothstep01(17.5, 11.5, distBaron), smoothstep01(17.5, 11.5, distDragon));
  // South-East & North-East jungle sides lean warm red-moss cliff; North-West & South-West lean cool blue-violet cliff
  const redSide = smoothstep01(-10, 10, wx + wz * 0.45);
  return [0, 0, pitW, redSide * (1 - pitW)];
}

/**
 * Computes exact 1:1 Summoner's Rift 3D wall height at world (wx, wz):
 * - Walkable lanes, river, pits, jungle corridors & bases stay strictly flat at y = 0.0
 * - Every solid wall (even narrow 1.8u-wide Blue/Red Buff & Raptor crescent walls!) rises steeply
 *   to 3.05u-3.45u true 3D height — taller than champions and flush with Riot's 3.7u official Base Doors!
 */
function evaluateRiftElevation(wx: number, wz: number): number {
  const d = sampleRiftSdf(wx, wz);
  if (d >= 0) {
    return 0;
  }

  const [wOrder, wChaos, wPit] = classifyRiftWallZone(wx, wz);
  const depth = -d;
  const edgeExtra =
    Math.abs(wx) > 74 || Math.abs(wz) > 74
      ? smoothstep01(74, 80, Math.max(Math.abs(wx), Math.abs(wz))) * 1.0
      : 0;

  if (wOrder > 0.5 || wChaos > 0.5) {
    // Architectural steep stone fortress walls (3.32u) flush with Riot's 3D Base Doors
    const fortT = smoothstep01(0.0, 0.50, depth);
    const battlement = Math.min(0.24, Math.max(0, depth - 0.85) * 0.12);
    return fortT * 3.24 + battlement + edgeExtra;
  }

  // Steep sculpted 3D jungle & Dragon/Baron pit cliffs (saturates cleanly by depth=0.46u for seamless mesa tops!)
  const cliffT = smoothstep01(0.0, 0.46, depth);
  const cragRipple =
    Math.sin(wx * 0.40 + wz * 0.31) * 0.14 +
    Math.cos(wx * 0.27 - wz * 0.45) * 0.11;
  const plateau = Math.min(0.45, Math.max(0, depth - 0.9) * 0.16);
  const pitBoost = wPit * 0.22;
  return cliffT * (3.02 + pitBoost + cragRipple) + plateau + edgeExtra;
}

/**
 * Builds the unified 1:1 3D Sculpted Elevated Summoner's Rift Terrain Geometry (160x160 grid phase-locked
 * directly onto exact NavGrid SDF pixel centers -79.5..+79.5 so even 1-cell-wide fortress & jungle walls
 * receive full solid 3D mass!) with `aWallZone` (vec4) driving 5-biome official Riot facades.
 */
function createSculptedRiftTerrainGeometry(): THREE.BufferGeometry {
  const segs = 159; // 160x160 vertices -> exact 1:1 alignment with 160x160 NavGrid cell centers!
  const geo = new THREE.PlaneGeometry(RIFT_WORLD_SIZE - 1, RIFT_WORLD_SIZE - 1, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const count = pos.count;
  const half = RIFT_WORLD_SIZE * 0.5;
  const colors = new Float32Array(count * 3);
  const wallZone = new Float32Array(count * 4);

  for (let i = 0; i < count; i++) {
    let wx = pos.getX(i);
    let wz = pos.getZ(i);
    // Stretch outer perimeter vertices by 0.5u to exact [-80, +80] map edges while interior stays phase-locked at *.5
    if (wx < -half + 0.75) wx = -half;
    else if (wx > half - 0.75) wx = half;
    if (wz < -half + 0.75) wz = -half;
    else if (wz > half - 0.75) wz = half;
    pos.setX(i, wx);
    pos.setZ(i, wz);
    uv.setXY(i, (wx + half) / RIFT_WORLD_SIZE, 1 - (wz + half) / RIFT_WORLD_SIZE);

    const y = evaluateRiftElevation(wx, wz);
    pos.setY(i, y);

    const d = sampleRiftSdf(wx, wz);
    const [wOrder, wChaos, wPit, wRedJg] = classifyRiftWallZone(wx, wz);
    wallZone[i * 4] = wOrder;
    wallZone[i * 4 + 1] = wChaos;
    wallZone[i * 4 + 2] = wPit;
    wallZone[i * 4 + 3] = wRedJg;

    let r = 1.0;
    let g = 1.0;
    let b = 1.0;

    if (d >= 0) {
      // Ground contact ambient occlusion right along cliff toes so 3D walls anchor firmly to the floor
      const toeAo = 0.80 + 0.20 * smoothstep01(0.0, 1.50, d);
      r = toeAo;
      g = toeAo;
      b = toeAo;
    } else {
      const depth = -d;
      const slopeShade = depth < 0.75 ? 0.90 + 0.12 * (depth / 0.75) : 1.01;
      r = slopeShade;
      g = slopeShade * 1.01;
      b = slopeShade * 0.99;

      if (Math.hypot(wx - BARON_CAMP_POS.x, wz - BARON_CAMP_POS.z) < 15.0) {
        r *= 0.88;
        g *= 0.85;
        b *= 1.12;
      } else if (Math.hypot(wx - DRAGON_CAMP_POS.x, wz - DRAGON_CAMP_POS.z) < 15.0) {
        r *= 1.04;
        g *= 1.01;
        b *= 0.94;
      } else if (wOrder > 0.5) {
        r *= 0.96;
        g *= 1.01;
        b *= 1.06;
      } else if (wChaos > 0.5) {
        r *= 1.07;
        g *= 0.94;
        b *= 0.92;
      }
    }

    colors[i * 3] = Math.min(1.10, r);
    colors[i * 3 + 1] = Math.min(1.10, g);
    colors[i * 3 + 2] = Math.min(1.10, b);
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aWallZone', new THREE.BufferAttribute(wallZone, 4));
  pos.needsUpdate = true;
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Clean flat y=0 playable floor geometry paired with Riot's genuine official 3D `Map11 base.mapgeo`.
 * Preserves 1:1 `sr_full_rift.webp` + 8x Wild Rift micro-detail + soft wall-toe ambient occlusion across all
 * walkable lanes, river, jungle corridors & bases, while trimming out-of-bounds perimeter abyss triangles so
 * Riot's official 3D outer cliff precipices, waterfalls, arches & canyon horizon plunge cleanly below y=0!
 */
function createOfficialMapgeoFloorGeometry(): THREE.BufferGeometry {
  const segs = 159;
  const geo = new THREE.PlaneGeometry(RIFT_WORLD_SIZE - 1, RIFT_WORLD_SIZE - 1, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const count = pos.count;
  const half = RIFT_WORLD_SIZE * 0.5;
  const colors = new Float32Array(count * 3);
  const wallZone = new Float32Array(count * 4);
  const outsideAbyss = new Uint8Array(count);

  for (let i = 0; i < count; i++) {
    let wx = pos.getX(i);
    let wz = pos.getZ(i);
    if (wx < -half + 0.75) wx = -half;
    else if (wx > half - 0.75) wx = half;
    if (wz < -half + 0.75) wz = -half;
    else if (wz > half - 0.75) wz = half;
    pos.setX(i, wx);
    pos.setZ(i, wz);
    pos.setY(i, 0);
    uv.setXY(i, (wx + half) / RIFT_WORLD_SIZE, 1 - (wz + half) / RIFT_WORLD_SIZE);

    const d = sampleRiftSdf(wx, wz);
    const maxAbs = Math.max(Math.abs(wx), Math.abs(wz));
    // Mark only true outer-abyss vertices far beyond the stone parapet cliff rim (d < -4.2 & maxAbs > 74.5)
    // so solid y=0 terrain always backs the Bot/Top outer walls and alcoves with zero #162533 void cracks!
    if (d < -4.2 && maxAbs > 74.5) {
      outsideAbyss[i] = 1;
    }

    const toeAo = d >= 0 ? 0.85 + 0.15 * smoothstep01(0.0, 1.45, d) : 0.80;
    colors[i * 3] = toeAo;
    colors[i * 3 + 1] = toeAo;
    colors[i * 3 + 2] = toeAo;
  }

  // Filter out pure outer-abyss triangles beyond the cliff rim
  const srcIdx = geo.index!;
  const kept: number[] = [];
  for (let i = 0; i < srcIdx.count; i += 3) {
    const a = srcIdx.getX(i);
    const b = srcIdx.getX(i + 1);
    const c = srcIdx.getX(i + 2);
    if (outsideAbyss[a] && outsideAbyss[b] && outsideAbyss[c]) continue;
    kept.push(a, b, c);
  }
  geo.setIndex(kept);
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aWallZone', new THREE.BufferAttribute(wallZone, 4));
  pos.needsUpdate = true;
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Layer 1B: Extracts the exact smooth curved sdf = -0.14 contour via Marching Squares phase-locked onto the
 * 160x160 NavGrid cell centers (-79.5..+79.5), welding adjacent endpoints via continuous per-endpoint SDF
 * gradient normals (100% crack-free & watertight!) and strictly matching real terrain height (ZERO ghost flaps!):
 * 1) `cliffSkirtGeo`: 4-tier steep beveled 3D cliff & stone wall skirt tucked flush beneath the mesa top (castShadow=true!)
 * 2) `toeShadowGeo`: Soft grounded ambient-occlusion shadow ribbon hugging the foot of every single wall!
 */
function createRiftContourCliffAndShadow(): {
  cliffSkirtGeo: THREE.BufferGeometry;
  toeShadowGeo: THREE.BufferGeometry;
} {
  const N = 159; // 160x160 grid nodes at exact SDF pixel centers (-79.5 .. +79.5)
  const half = RIFT_WORLD_SIZE * 0.5 - 0.5;
  const step = 1.0;
  const iso = -0.10;

  const rawGrid = new Float32Array((N + 1) * (N + 1));
  for (let gz = 0; gz <= N; gz++) {
    const wz = -half + gz * step;
    for (let gx = 0; gx <= N; gx++) {
      const wx = -half + gx * step;
      rawGrid[gz * (N + 1) + gx] = sampleRiftSdf(wx, wz);
    }
  }
  // 1-pass gentle separable [1,2,1]/4 blur removes quantized 1-cell staircase teeth on 45-degree walls
  const tmpGrid = new Float32Array(rawGrid.length);
  const grid = new Float32Array(rawGrid.length);
  const stride = N + 1;
  for (let gz = 0; gz <= N; gz++) {
    const row = gz * stride;
    for (let gx = 0; gx <= N; gx++) {
      const l = rawGrid[row + Math.max(0, gx - 1)];
      const c = rawGrid[row + gx];
      const r = rawGrid[row + Math.min(N, gx + 1)];
      tmpGrid[row + gx] = (l + c * 2 + r) * 0.25;
    }
  }
  for (let gz = 0; gz <= N; gz++) {
    const r0 = Math.max(0, gz - 1) * stride;
    const r1 = gz * stride;
    const r2 = Math.min(N, gz + 1) * stride;
    for (let gx = 0; gx <= N; gx++) {
      grid[r1 + gx] = (tmpGrid[r0 + gx] + tmpGrid[r1 + gx] * 2 + tmpGrid[r2 + gx]) * 0.25;
    }
  }

  // Tight finite-difference outward normal (eps=0.30) stays accurate even on narrow 1-cell-wide walls!
  const gradNorm = (px: number, pz: number): [number, number] => {
    const gx = sampleRiftSdf(px + 0.30, pz) - sampleRiftSdf(px - 0.30, pz);
    const gz = sampleRiftSdf(px, pz + 0.30) - sampleRiftSdf(px, pz - 0.30);
    const l = Math.hypot(gx, gz) || 1;
    return [gx / l, gz / l];
  };

  const cPos: number[] = [];
  const cUv: number[] = [];
  const cZone: number[] = [];
  const cCol: number[] = [];
  const cIdx: number[] = [];
  let cVerts = 0;

  const sPos: number[] = [];
  const sAlpha: number[] = [];
  const sIdx: number[] = [];
  let sVerts = 0;

  // 4-tier watertight cliff profile: Tier 3 tucks strictly BELOW the real 160x160 terrain surface -> ZERO rim trench!
  const tiers: [number, number, number, number][] = [
    [0.28, -0.10, 0.02, 0.70],
    [0.08, 0.30, 0.30, 0.94],
    [-0.12, 0.86, 0.86, 1.02],
    [-0.44, 0.95, 0.99, 0.97],
  ];

  const evalEndpoint = (px: number, pz: number) => {
    const [nx, nz] = gradNorm(px, pz);
    const yCrest = evaluateRiftElevation(px - nx * 0.36, pz - nz * 0.36);
    const yInner = evaluateRiftElevation(px - nx * 0.56, pz - nz * 0.56);
    const h = Math.max(yCrest, yInner);
    const isThin = yInner < yCrest * 0.72;
    const z = classifyRiftWallZone(px - nx * 0.42, pz - nz * 0.42);
    const isBase = z[0] + z[1] > 0.5;
    const jitter = isBase || isThin ? 0 : Math.sin(px * 0.65 + pz * 0.58) * 0.12;
    // Continuous world-space U purely from (px, pz) so texture UVs ALSO weld seamlessly across every vertex!
    const u = (px + pz) * 0.16;
    let tintR = 1, tintG = 1, tintB = 1;
    if (Math.hypot(px - BARON_CAMP_POS.x, pz - BARON_CAMP_POS.z) < 15.5) {
      tintR = 0.88; tintG = 0.84; tintB = 1.14;
    } else if (Math.hypot(px - DRAGON_CAMP_POS.x, pz - DRAGON_CAMP_POS.z) < 15.5) {
      tintR = 1.04; tintG = 1.01; tintB = 0.94;
    }
    return { px, pz, nx, nz, h, yCrest, yInner, isThin, z, jitter, u, tintR, tintG, tintB };
  };

  const emitSegment = (ax: number, az: number, bx: number, bz: number) => {
    const mx = (ax + bx) * 0.5;
    const mz = (az + bz) * 0.5;
    if (Math.abs(mx) > 76.5 || Math.abs(mz) > 76.5) return;

    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.03) return;

    const [mnx, mnz] = gradNorm(mx, mz);
    let dx = bx - ax;
    let dz = bz - az;
    // Right-hand normal (+dz, -dx) must align with outward SDF gradient (mnx, mnz)
    if (dz * mnx - dx * mnz < 0) {
      const tx = ax; ax = bx; bx = tx;
      const tz = az; az = bz; bz = tz;
    }

    const eA = evalEndpoint(ax, az);
    const eB = evalEndpoint(bx, bz);
    // Skip shallow grazing micro-slivers where the terrain itself has no real wall height
    if (Math.max(eA.h, eB.h) < 1.35) return;

    const baseV = cVerts;
    for (let t = 0; t < tiers.length; t++) {
      const [offN, hFrac, texV, shade] = tiers[t];
      const jutScale = t === 1 || t === 2 ? 1.0 : 0.25;
      const offBaseA = t === 3 && eA.isThin ? -0.22 : offN;
      const offBaseB = t === 3 && eB.isThin ? -0.22 : offN;
      const offA = offBaseA + eA.jitter * jutScale;
      const offB = offBaseB + eB.jitter * jutScale;
      let yA = t === 0 ? -0.10 : eA.h * hFrac;
      let yB = t === 0 ? -0.10 : eB.h * hFrac;
      if (t === 3) {
        // Tuck Tier 3 cleanly 0.08u beneath the real terrain mesa top so there is ZERO raised lip or trench!
        const capA = eA.isThin ? eA.yCrest : Math.max(eA.yCrest, eA.yInner);
        const capB = eB.isThin ? eB.yCrest : Math.max(eB.yCrest, eB.yInner);
        yA = Math.max(eA.h * 0.78, Math.min(yA, capA - 0.08));
        yB = Math.max(eB.h * 0.78, Math.min(yB, capB - 0.08));
      }

      cPos.push(eA.px + eA.nx * offA, yA, eA.pz + eA.nz * offA);
      cPos.push(eB.px + eB.nx * offB, yB, eB.pz + eB.nz * offB);
      cUv.push(eA.u, texV, eB.u, texV);
      cZone.push(
        eA.z[0], eA.z[1], eA.z[2], eA.z[3],
        eB.z[0], eB.z[1], eB.z[2], eB.z[3],
      );
      cCol.push(
        shade * eA.tintR, shade * eA.tintG, shade * eA.tintB,
        shade * eB.tintR, shade * eB.tintG, shade * eB.tintB,
      );
      cVerts += 2;
    }

    for (let t = 0; t < tiers.length - 1; t++) {
      const r0 = baseV + t * 2;
      const r1 = r0 + 2;
      cIdx.push(r0, r1, r1 + 1, r0, r1 + 1, r0 + 1);
    }

    // Watertight welded ground toe contact AO shadow strip along floor y = 0.025
    const sv = sVerts;
    const innerOut = -0.06;
    const outerOut = 1.28;
    sPos.push(
      eA.px + eA.nx * innerOut, 0.025, eA.pz + eA.nz * innerOut,
      eB.px + eB.nx * innerOut, 0.025, eB.pz + eB.nz * innerOut,
      eB.px + eB.nx * outerOut, 0.025, eB.pz + eB.nz * outerOut,
      eA.px + eA.nx * outerOut, 0.025, eA.pz + eA.nz * outerOut,
    );
    sAlpha.push(0.54, 0.54, 0.0, 0.0);
    sIdx.push(sv, sv + 2, sv + 1, sv, sv + 3, sv + 2);
    sVerts += 4;
  };

  const interp = (x1: number, z1: number, v1: number, x2: number, z2: number, v2: number): [number, number] => {
    const t = Math.max(0.02, Math.min(0.98, (iso - v1) / (v2 - v1 || 1e-6)));
    return [x1 + (x2 - x1) * t, z1 + (z2 - z1) * t];
  };

  const MS_TABLE: number[][][] = [
    [],
    [[3, 2]],
    [[2, 1]],
    [[3, 1]],
    [[0, 1]],
    [[3, 0], [2, 1]],
    [[0, 2]],
    [[3, 0]],
    [[0, 3]],
    [[0, 2]],
    [[0, 1], [3, 2]],
    [[0, 1]],
    [[3, 1]],
    [[2, 1]],
    [[3, 2]],
    [],
  ];

  for (let gz = 0; gz < N; gz++) {
    const z0 = -half + gz * step;
    const z1 = z0 + step;
    const row0 = gz * (N + 1);
    const row1 = (gz + 1) * (N + 1);
    for (let gx = 0; gx < N; gx++) {
      const v0 = grid[row0 + gx];
      const v1 = grid[row0 + gx + 1];
      const v2 = grid[row1 + gx + 1];
      const v3 = grid[row1 + gx];
      const mask = (v0 < iso ? 8 : 0) | (v1 < iso ? 4 : 0) | (v2 < iso ? 2 : 0) | (v3 < iso ? 1 : 0);
      const segs = MS_TABLE[mask];
      if (!segs.length) continue;

      const x0 = -half + gx * step;
      const x1 = x0 + step;
      const edgePt = (e: number): [number, number] => {
        if (e === 0) return interp(x0, z0, v0, x1, z0, v1);
        if (e === 1) return interp(x1, z0, v1, x1, z1, v2);
        if (e === 2) return interp(x1, z1, v2, x0, z1, v3);
        return interp(x0, z1, v3, x0, z0, v0);
      };
      for (let k = 0; k < segs.length; k++) {
        const [eA, eB] = segs[k];
        const pA = edgePt(eA);
        const pB = edgePt(eB);
        emitSegment(pA[0], pA[1], pB[0], pB[1]);
      }
    }
  }

  const cliffSkirtGeo = new THREE.BufferGeometry();
  cliffSkirtGeo.setAttribute('position', new THREE.Float32BufferAttribute(cPos, 3));
  cliffSkirtGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cUv, 2));
  cliffSkirtGeo.setAttribute('aWallZone', new THREE.Float32BufferAttribute(cZone, 4));
  cliffSkirtGeo.setAttribute('color', new THREE.Float32BufferAttribute(cCol, 3));
  cliffSkirtGeo.setIndex(cIdx);
  cliffSkirtGeo.computeVertexNormals();

  const toeShadowGeo = new THREE.BufferGeometry();
  toeShadowGeo.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
  toeShadowGeo.setAttribute('aAlpha', new THREE.Float32BufferAttribute(sAlpha, 1));
  toeShadowGeo.setIndex(sIdx);

  return { cliffSkirtGeo, toeShadowGeo };
}

/**
 * Layer 2: Builds genuinely organic, asymmetrical, flat-faceted 3D sculpted rock cliff boulders & outcrops
 * from subdivided icosahedra with rock-chisel displacement, stratified box UVs (v=0 base -> v=1 moss crown),
 * and mossy-olive upward-facing vertex colors (ZERO uniform geometric hexagon hats!).
 */
function createFacetedCliffCragGeo(variant: 'buttress' | 'spire'): THREE.BufferGeometry {
  const isSpire = variant === 'spire';
  const base = new THREE.IcosahedronGeometry(isSpire ? 1.32 : 1.48, 1);
  const geo = base.index ? base.toNonIndexed() : base;
  const pos = geo.attributes.position as THREE.BufferAttribute;

  // Deterministic rock chisel displacement on sphere positions (same spatial point -> identical displacement!)
  const maxH = isSpire ? 3.55 : 3.15;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const n1 = Math.sin(x * 2.13 + y * 1.71 - z * 1.93 + (isSpire ? 1.7 : 0.3));
    const n2 = Math.cos(x * 3.41 - y * 2.27 + z * 2.83);
    const radialMul = 0.84 + 0.18 * n1 + 0.12 * n2;

    // Map [-R, +R] -> [0, maxH] with wider anchored boulder base & tapered craggy shoulder
    const hNorm = Math.max(0, Math.min(1, (y / (isSpire ? 1.32 : 1.48) + 1) * 0.5));
    const taper = isSpire ? 1.08 - hNorm * 0.62 : 1.12 - hNorm * 0.38;
    const shearX = isSpire ? hNorm * 0.36 : hNorm * 0.10;
    const shearZ = isSpire ? -hNorm * 0.22 : hNorm * 0.06;

    x = x * radialMul * taper + shearX;
    z = z * radialMul * taper + shearZ;
    // Slight stepped cliff strata shelf feel + flat grounded bottom
    y = hNorm < 0.14 ? 0.0 : hNorm * maxH + n2 * 0.14 * (1 - Math.abs(hNorm - 0.5) * 2);

    pos.setXYZ(i, x, y, z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();

  // Compute crisp stratified tri-planar UVs & mossy-crown / dark-base vertex colors per triangle facet
  const norm = geo.attributes.normal as THREE.BufferAttribute;
  const uvs = new Float32Array(pos.count * 2);
  const cols = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.abs(norm.getX(i));
    const ny = norm.getY(i);
    const nz = Math.abs(norm.getZ(i));

    const u = (nx >= nz ? z : x) * 0.26 + 0.5;
    const v = Math.max(0.04, Math.min(0.96, y / maxH));
    uvs[i * 2] = u;
    uvs[i * 2 + 1] = v;

    // Ground shadow AO near bottom + natural muted mossy olive blend on upward-facing top rock shelves
    const baseAo = 0.72 + 0.28 * smoothstep01(0.0, 0.95, y);
    const topMoss = smoothstep01(0.50, 0.88, ny);
    const r = baseAo * (1.0 - topMoss * 0.22);
    const g = baseAo * (1.0 + topMoss * 0.04);
    const b = baseAo * (1.0 - topMoss * 0.20);
    cols[i * 3] = r;
    cols[i * 3 + 1] = g;
    cols[i * 3 + 2] = b;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

/**
 * Builds a sparse BufferGeometry containing ONLY quads over actual NAV_FLAG_RIVER tiles
 * (cuts transparent water fragment shader overdraw by >90% on mobile GPUs while keeping exact 1:1 UVs!).
 */
function createMaskedRiverGeometry(): THREE.BufferGeometry {
  const { flags, size } = getNavGridBuffers();
  const block = 4; // 40x40 coarse tiles over 160x160 NavGrid
  const tiles = Math.floor(size / block);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let vCount = 0;

  const hasRiverNearTile = (tx: number, tz: number): boolean => {
    const x0 = Math.max(0, tx * block - 2);
    const x1 = Math.min(size - 1, (tx + 1) * block + 1);
    const z0 = Math.max(0, tz * block - 2);
    const z1 = Math.min(size - 1, (tz + 1) * block + 1);
    for (let z = z0; z <= z1; z++) {
      const row = z * size;
      for (let x = x0; x <= x1; x++) {
        if ((flags[row + x] & NAV_FLAG_RIVER) !== 0) return true;
      }
    }
    return false;
  };

  const half = RIFT_WORLD_SIZE * 0.5;
  for (let tz = 0; tz < tiles; tz++) {
    for (let tx = 0; tx < tiles; tx++) {
      if (!hasRiverNearTile(tx, tz)) continue;
      const u0 = tx / tiles;
      const u1 = (tx + 1) / tiles;
      const v0 = tz / tiles;
      const v1 = (tz + 1) / tiles;
      const x0 = u0 * RIFT_WORLD_SIZE - half;
      const x1 = u1 * RIFT_WORLD_SIZE - half;
      const z0 = v0 * RIFT_WORLD_SIZE - half;
      const z1 = v1 * RIFT_WORLD_SIZE - half;

      positions.push(
        x0, 0, z0,
        x1, 0, z0,
        x1, 0, z1,
        x0, 0, z1,
      );
      uvs.push(
        u0, 1 - v0,
        u1, 1 - v0,
        u1, 1 - v1,
        u0, 1 - v1,
      );
      indices.push(vCount, vCount + 2, vCount + 1, vCount, vCount + 3, vCount + 2);
      vCount += 4;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Builds a crossed 2-plane alpha-cutout card geometry for official Riot hand-painted
 * foliage canopies & swaying river/lane brush tufts (1 InstancedMesh draw call!).
 */
function createCrossedFoliageCardGeo(width: number, height: number, tilt = 0.28): THREE.BufferGeometry {
  const p1 = new THREE.PlaneGeometry(width, height);
  p1.translate(0, height * 0.45, 0);
  p1.rotateX(-tilt);

  const p2 = new THREE.PlaneGeometry(width, height);
  p2.translate(0, height * 0.45, 0);
  p2.rotateY(Math.PI * 0.52);
  p2.rotateZ(tilt * 0.8);

  const pos1 = p1.attributes.position.array as Float32Array;
  const pos2 = p2.attributes.position.array as Float32Array;
  const norm1 = p1.attributes.normal.array as Float32Array;
  const norm2 = p2.attributes.normal.array as Float32Array;
  const uv1 = p1.attributes.uv.array as Float32Array;
  const uv2 = p2.attributes.uv.array as Float32Array;
  const idx1 = p1.index!.array;
  const idx2 = p2.index!.array;

  const vOff = pos1.length / 3;
  const pos = new Float32Array(pos1.length + pos2.length);
  pos.set(pos1, 0);
  pos.set(pos2, pos1.length);

  const norm = new Float32Array(norm1.length + norm2.length);
  norm.set(norm1, 0);
  norm.set(norm2, norm1.length);

  const uv = new Float32Array(uv1.length + uv2.length);
  uv.set(uv1, 0);
  uv.set(uv2, uv1.length);

  const idx = new Uint16Array(idx1.length + idx2.length);
  idx.set(idx1, 0);
  for (let i = 0; i < idx2.length; i++) idx[idx1.length + i] = idx2[i] + vOff;

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  merged.setIndex(new THREE.BufferAttribute(idx, 1));
  p1.dispose();
  p2.dispose();
  return merged;
}

/**
 * Builds a volumetric 3-tier radiating rosette pine canopy from official Riot hand-painted
 * `sr_foliage_canopy.webp` bough fronds (wide lush leaf fan radiating outward, stem anchored at center,
 * upward-tilted sunlit normals -> lush 3D evergreen silhouette from MOBA top-down camera, ZERO black X blades!).
 */
function createLayeredPineCanopyGeo(): THREE.BufferGeometry {
  const specs: { y: number; w: number; h: number; count: number; phase: number; droop: number; shade: number }[] = [
    { y: 0.65, w: 2.35, h: 2.15, count: 4, phase: 0.0, droop: 0.34, shade: 0.74 },
    { y: 1.25, w: 1.88, h: 1.75, count: 4, phase: Math.PI * 0.25, droop: 0.28, shade: 0.94 },
    { y: 1.78, w: 1.32, h: 1.25, count: 3, phase: Math.PI * 0.12, droop: 0.20, shade: 1.14 },
  ];

  const posArr: number[] = [];
  const normArr: number[] = [];
  const uvArr: number[] = [];
  const colArr: number[] = [];
  const idxArr: number[] = [];
  let vOff = 0;

  for (const tier of specs) {
    for (let k = 0; k < tier.count; k++) {
      const ang = tier.phase + (k / tier.count) * Math.PI * 2;
      const p = new THREE.PlaneGeometry(tier.w, tier.h);
      // Stem (v=0) near center trunk, wide lush pine fan (v=1) extending outward
      p.translate(0, tier.h * 0.34, 0);
      // Rotate front face UP toward sky/camera (+Y normal) with natural outward bough droop
      p.rotateX(-Math.PI * 0.5 - tier.droop);
      p.rotateY(ang);
      p.translate(0, tier.y, 0);

      const pa = p.attributes.position.array as Float32Array;
      const na = p.attributes.normal.array as Float32Array;
      const ua = p.attributes.uv.array as Float32Array;
      const ia = p.index!.array;

      for (let i = 0; i < pa.length; i += 3) {
        posArr.push(pa[i], pa[i + 1], pa[i + 2]);
        // Bias normal strongly upward so every frond receives lush sunlit top-down illumination
        const nx = na[i] * 0.45;
        const ny = Math.max(0.75, na[i + 1]);
        const nz = na[i + 2] * 0.45;
        const nl = Math.hypot(nx, ny, nz) || 1;
        normArr.push(nx / nl, ny / nl, nz / nl);
        colArr.push(tier.shade, tier.shade * 1.03, tier.shade * 0.96);
      }
      for (let i = 0; i < ua.length; i++) uvArr.push(ua[i]);
      for (let i = 0; i < ia.length; i++) idxArr.push(ia[i] + vOff);
      vOff += pa.length / 3;
      p.dispose();
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normArr, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colArr, 3));
  geo.setIndex(idxArr);
  return geo;
}

/**
 * Generates a silky 3-pass Gaussian-feathered 160x160 1:1 DataTexture from NAV_FLAG_RIVER
 * (also keeping inner Baron & Dragon stone pit cores dry while river laps organically at their mouths!).
 */
function createRiverMaskDataTexture(): THREE.DataTexture {
  const { flags, sdf, size } = getNavGridBuffers();
  const baronCamp = RIFT_JUNGLE_CAMPS.find((c) => c.id === 'baron');
  const dragonCamp = RIFT_JUNGLE_CAMPS.find((c) => c.id === 'dragon');
  const half = RIFT_WORLD_SIZE * 0.5;

  let cur = new Float32Array(size * size);
  let nxt = new Float32Array(size * size);
  for (let z = 0; z < size; z++) {
    const wz = ((z + 0.5) / size) * RIFT_WORLD_SIZE - half;
    for (let x = 0; x < size; x++) {
      const idx = z * size + x;
      const wx = ((x + 0.5) / size) * RIFT_WORLD_SIZE - half;
      // Only water on open river floor (keep steep cliff slopes and dry Baron/Dragon pit interiors crisp!)
      let w = (flags[idx] & NAV_FLAG_RIVER) !== 0 && sdf[idx] > 0.35 ? 1.0 : 0.0;
      if (w > 0 && baronCamp && Math.hypot(wx - baronCamp.pos.x, wz - baronCamp.pos.z) < 6.4) {
        w = 0.0;
      }
      if (w > 0 && dragonCamp && Math.hypot(wx - dragonCamp.pos.x, wz - dragonCamp.pos.z) < 5.8) {
        w = 0.0;
      }
      cur[idx] = w;
    }
  }

  // 3-pass separable box blur -> silky Gaussian organic riverbanks with ZERO blocky corners!
  for (let pass = 0; pass < 3; pass++) {
    for (let z = 0; z < size; z++) {
      for (let x = 0; x < size; x++) {
        let sum = 0;
        let cnt = 0;
        for (let dz = -1; dz <= 1; dz++) {
          const nz = z + dz;
          if (nz < 0 || nz >= size) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= size) continue;
            sum += cur[nz * size + nx];
            cnt++;
          }
        }
        nxt[z * size + x] = sum / cnt;
      }
    }
    const tmp = cur;
    cur = nxt;
    nxt = tmp;
  }

  const rgba = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const v = Math.round(Math.max(0, Math.min(1, cur[i])) * 255);
    rgba[i * 4] = v;
    rgba[i * 4 + 1] = v;
    rgba[i * 4 + 2] = v;
    rgba[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(rgba, size, size, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

/** Creates a Wild Rift crystal-clear 1:1 NavGrid-masked GLSL flowing river shader with dual Voronoi caustics */
function createMaskedRiverShaderMaterial(
  maskTex: THREE.DataTexture,
  causticsTex?: THREE.Texture,
): THREE.ShaderMaterial {
  if (causticsTex) {
    causticsTex.wrapS = THREE.RepeatWrapping;
    causticsTex.wrapT = THREE.RepeatWrapping;
  }
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    uniforms: {
      uTime: { value: 0 },
      uRiverMask: { value: maskTex },
      uCausticsTex: { value: causticsTex ?? null },
      uHasCaustics: { value: causticsTex ? 1.0 : 0.0 },
      uDeepColor: { value: new THREE.Color(0x0f6d88) },
      uShallowColor: { value: new THREE.Color(0x42d6e4) },
      uFoamColor: { value: new THREE.Color(0xdcfefb) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform sampler2D uRiverMask;
      uniform sampler2D uCausticsTex;
      uniform float uHasCaustics;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uFoamColor;
      varying vec2 vUv;

      void main() {
        vec2 navUv = vec2(vUv.x, 1.0 - vUv.y);
        float mask = texture2D(uRiverMask, navUv).r;
        if (mask < 0.04) discard;

        // Smooth luminous diagonal Wild Rift river current flowing NW -> SE
        float along = (navUv.x + navUv.y) * 7.2;
        float across = (navUv.x - navUv.y) * 7.2;
        vec2 uv1 = vec2(along - uTime * 0.16, across + sin(along * 1.1 + uTime * 0.65) * 0.09);
        vec2 uv2 = vec2(along * 1.25 - uTime * 0.11 + 0.41, -across * 1.15 + uTime * 0.08);

        float caustic = 0.3;
        if (uHasCaustics > 0.5) {
          float c1 = texture2D(uCausticsTex, uv1).g;
          float c2 = texture2D(uCausticsTex, uv2).g;
          // Broad soft interwoven aqua sunlight ribbons (zero white pinprick specks!)
          caustic = clamp((c1 + c2) * 0.48 + c1 * c2 * 0.36, 0.0, 1.0);
        } else {
          caustic = 0.35 + 0.22 * sin(along * 4.0 - uTime * 1.8) * cos(across * 4.0 + uTime * 1.2);
        }

        float bankAlpha = smoothstep(0.05, 0.72, mask);
        float shallowRim = smoothstep(0.76, 0.12, mask);
        float shoreFoam = shallowRim * (0.30 + 0.36 * caustic);
        float sheen = smoothstep(0.45, 0.92, caustic) * 0.24;

        // Crystal-clear translucent Wild Rift turquoise water showing painted riverbed below
        vec3 col = mix(uDeepColor, uShallowColor, clamp(0.32 + shallowRim * 0.48 + caustic * 0.28, 0.0, 1.0));
        col = mix(col, uFoamColor, clamp(shoreFoam * 0.36 + sheen, 0.0, 0.62));
        float alpha = bankAlpha * (0.36 + 0.12 * caustic + shallowRim * 0.10);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Builds Riot's Official 3D Summoner's Rift Base Energy Gate (SRUAP_Order_BaseDoor_RG / SRUAP_Chaos_BaseDoor_RG):
 * - Official carved Demacian / Noxian stone rune sconces (basedoor_order.glb / basedoor_chaos.glb)
 * - Official dual-scrolling Riot barrier textures (basedoor_*_barrier.webp + basedoor_*_barrier_mult.webp)
 * - Official Riot ground threshold rune sigil (basedoor_order_groundglow_top/bottom.webp / basedoor_chaos_arearing.webp)
 */
function createBaseEnergyGateVisual(
  team: 'blue' | 'red',
  gateIndex: number,
  gateSpan: number,
  isInline: boolean,
  animatedShaders: THREE.ShaderMaterial[],
): THREE.Group {
  const g = new THREE.Group();
  const isBlue = team === 'blue';
  const span = Math.max(4.2, Math.min(6.4, gateSpan));

  // 1. Official Riot 3D BaseDoor Stone Rune Sconces (basedoor_order.glb / basedoor_chaos.glb)
  // Raw model sconces sit at X = +-3.4u (inner aperture ~4.85u); scale X cleanly to hug the exact 3D wall jambs!
  const officialDoor = worldModelBank.createBaseDoorVisual(team);
  if (officialDoor) {
    officialDoor.position.set(0, 0.02, 0);
    officialDoor.scale.set(span / 4.85, 1.0, 1.0);
    g.add(officialDoor);
  }

  // 2. Official Riot Scrolling Energy Barrier Curtain (dual-layer Riot official barrier + mult textures!)
  const barrierTex = !isInline
    ? loadMapTex(
        isBlue ? './assets/vfx/map/basedoor_order_barrier.webp' : './assets/vfx/map/basedoor_chaos_barrier.webp',
        { repeatX: 1, repeatY: 1 },
      )
    : undefined;
  const multTex = !isInline
    ? loadMapTex(
        isBlue ? './assets/vfx/map/basedoor_order_barrier_mult.webp' : './assets/vfx/map/basedoor_chaos_barrier_mult.webp',
        { repeatX: 1, repeatY: 1 },
      )
    : undefined;
  if (barrierTex) {
    barrierTex.wrapS = THREE.RepeatWrapping;
    barrierTex.wrapT = THREE.ClampToEdgeWrapping;
  }
  if (multTex) {
    multTex.wrapS = THREE.RepeatWrapping;
    multTex.wrapT = THREE.RepeatWrapping;
  }

  const accentHex = isBlue ? 0x38bdf8 : 0xf43f5e;
  const barrierMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(accentHex) },
      uBarrierTex: { value: barrierTex ?? null },
      uMultTex: { value: multTex ?? null },
      uHasTex: { value: barrierTex && multTex ? 1.0 : 0.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform sampler2D uBarrierTex;
      uniform sampler2D uMultTex;
      uniform float uHasTex;
      varying vec2 vUv;
      void main() {
        float edgeV = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
        float edgeH = smoothstep(0.0, 0.09, vUv.x) * smoothstep(1.0, 0.91, vUv.x);
        if (uHasTex > 0.5) {
          vec4 b1 = texture2D(uBarrierTex, vec2(vUv.x * 1.4 + uTime * 0.16, vUv.y));
          vec4 b2 = texture2D(uBarrierTex, vec2(vUv.x * 1.15 - uTime * 0.11 + 0.35, vUv.y));
          vec4 m1 = texture2D(uMultTex, vec2(vUv.x * 1.8 - uTime * 0.22, vUv.y - uTime * 0.28));
          vec3 col = (b1.rgb * 0.78 + b2.rgb * 0.45) * (0.55 + 0.75 * m1.rgb);
          float luma = max(col.r, max(col.g, col.b));
          float alpha = clamp(luma * (0.45 + 0.55 * b1.a) * edgeV * edgeH * 1.15, 0.0, 0.85);
          gl_FragColor = vec4(mix(uColor, col, 0.75) * 1.18, alpha);
        } else {
          float bands = 0.5 + 0.5 * sin(vUv.y * 16.0 - uTime * 3.0);
          gl_FragColor = vec4(uColor, edgeV * edgeH * (0.28 + 0.22 * bands));
        }
      }
    `,
  });
  animatedShaders.push(barrierMat);

  const curtain = new THREE.Mesh(new THREE.PlaneGeometry(span + 0.25, 2.55), barrierMat);
  curtain.position.set(0, 1.32, 0);
  g.add(curtain);

  // 3. Official Riot Ground Threshold Rune Glow (basedoor_order_groundglow_top/bottom or chaos_arearing)
  const floorTexPath = isBlue
    ? gateIndex % 2 === 0
      ? './assets/vfx/map/basedoor_order_groundglow_top.webp'
      : './assets/vfx/map/basedoor_order_groundglow_bottom.webp'
    : './assets/vfx/map/basedoor_chaos_arearing.webp';
  const floorTex = !isInline ? loadMapTex(floorTexPath) : undefined;
  const floorDecal = new THREE.Mesh(
    new THREE.PlaneGeometry(span + 0.55, isBlue ? 2.85 : 1.75),
    new THREE.MeshBasicMaterial({
      color: isBlue ? 0x9be7ff : 0xff7b89,
      map: floorTex,
      transparent: true,
      opacity: isBlue ? 0.78 : 0.72,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  floorDecal.rotation.x = -Math.PI / 2;
  floorDecal.position.y = 0.055;
  g.add(floorDecal);

  // 4. Twin Subtle Official Sconce Aura Glows at left & right Riot carved stone pillars
  const sconceGlowTex = !isInline
    ? loadMapTex(isBlue ? './assets/vfx/map/basedoor_order_glow.webp' : './assets/vfx/map/basedoor_chaos_glow.webp')
    : undefined;
  if (sconceGlowTex) {
    const glowMat = new THREE.MeshBasicMaterial({
      color: isBlue ? 0x7dd3fc : 0xfb7185,
      map: sconceGlowTex,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    for (const side of [-1, 1]) {
      const aura = new THREE.Mesh(new THREE.PlaneGeometry(2.35, 2.35), glowMat);
      aura.rotation.x = -Math.PI / 2;
      aura.position.set(side * (span * 0.48), 0.06, 0);
      g.add(aura);
    }
  }

  return g;
}

const shrineProceduralTexCache = new Map<string, THREE.CanvasTexture>();

function getOrCreateShrineTex(
  key: string,
  size: number,
  draw: (ctx: CanvasRenderingContext2D, s: number) => void,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture | undefined {
  const cached = shrineProceduralTexCache.get(key);
  if (cached) return cached;
  if (typeof document === 'undefined') return undefined;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.userData = { shared: true };
  tex.needsUpdate = true;
  shrineProceduralTexCache.set(key, tex);
  return tex;
}

function getShrineSandstoneTex(team: 'blue' | 'red'): THREE.CanvasTexture | undefined {
  const isBlue = team === 'blue';
  return getOrCreateShrineTex(
    `shrine_stone_${team}`,
    256,
    (ctx, s) => {
      ctx.fillStyle = isBlue ? '#d8ccb4' : '#5e4c52';
      ctx.fillRect(0, 0, s, s);
      // Warm hand-painted weathered sandstone / chaos basalt blocks
      const rows = 6;
      const cols = 6;
      const rh = s / rows;
      const cw = s / cols;
      for (let r = 0; r < rows; r++) {
        const xOff = (r % 2) * (cw * 0.5);
        for (let c = -1; c <= cols; c++) {
          const shade = ((r * 13 + c * 29) & 15) / 15;
          if (isBlue) {
            const v = Math.round(202 + shade * 24);
            ctx.fillStyle = `rgb(${v}, ${v - 11}, ${v - 28})`;
          } else {
            const v = Math.round(78 + shade * 22);
            ctx.fillStyle = `rgb(${v + 12}, ${v - 4}, ${v + 2})`;
          }
          ctx.fillRect(c * cw + xOff + 2, r * rh + 2, cw - 4, rh - 4);
        }
      }
      // Subtle mortar joints + delicate antique gold-moss edge speckles
      ctx.strokeStyle = isBlue ? 'rgba(118, 104, 80, 0.52)' : 'rgba(30, 18, 22, 0.62)';
      ctx.lineWidth = 2.5;
      for (let r = 0; r <= rows; r++) {
        ctx.beginPath();
        ctx.moveTo(0, r * rh);
        ctx.lineTo(s, r * rh);
        ctx.stroke();
      }
      ctx.fillStyle = isBlue ? 'rgba(148, 166, 128, 0.14)' : 'rgba(180, 74, 82, 0.14)';
      for (let i = 0; i < 42; i++) {
        const px = ((i * 73) % s);
        const py = ((i * 41) % s);
        ctx.fillRect(px, py, 10 + (i % 14), 6 + (i % 9));
      }
    },
    3,
    3,
  );
}

function getShrineRoofTileTex(team: 'blue' | 'red'): THREE.CanvasTexture | undefined {
  const isBlue = team === 'blue';
  return getOrCreateShrineTex(
    `shrine_roof_${team}`,
    256,
    (ctx, s) => {
      ctx.fillStyle = isBlue ? '#1c3766' : '#351520';
      ctx.fillRect(0, 0, s, s);
      const rows = 8;
      const cols = 6;
      const rh = s / rows;
      const cw = s / cols;
      for (let r = 0; r < rows; r++) {
        const xOff = (r % 2) * (cw * 0.5);
        for (let c = -1; c <= cols; c++) {
          const x = c * cw + xOff;
          const y = r * rh;
          const v = ((r * 7 + c * 19) & 7) / 7;
          const grad = ctx.createLinearGradient(x, y, x, y + rh);
          if (isBlue) {
            grad.addColorStop(0, `rgb(${Math.round(44 + v * 16)}, ${Math.round(84 + v * 22)}, ${Math.round(148 + v * 26)})`);
            grad.addColorStop(1, `rgb(${Math.round(28 + v * 10)}, ${Math.round(58 + v * 14)}, ${Math.round(108 + v * 18)})`);
          } else {
            grad.addColorStop(0, `rgb(${Math.round(92 + v * 20)}, ${Math.round(36 + v * 12)}, ${Math.round(48 + v * 14)})`);
            grad.addColorStop(1, `rgb(${Math.round(56 + v * 12)}, ${Math.round(22 + v * 8)}, ${Math.round(30 + v * 10)})`);
          }
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(x + 2, y + 1);
          ctx.lineTo(x + cw - 2, y + 1);
          ctx.lineTo(x + cw - 2, y + rh * 0.72);
          ctx.quadraticCurveTo(x + cw * 0.5, y + rh + 2, x + 2, y + rh * 0.72);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = isBlue ? 'rgba(130, 178, 238, 0.28)' : 'rgba(218, 128, 136, 0.22)';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
      }
    },
    2,
    2,
  );
}

function getShrineCanopyClothTex(team: 'blue' | 'red'): THREE.CanvasTexture | undefined {
  const isBlue = team === 'blue';
  return getOrCreateShrineTex(
    `shrine_canopy_${team}`,
    256,
    (ctx, s) => {
      const grad = ctx.createLinearGradient(0, 0, s, 0);
      if (isBlue) {
        grad.addColorStop(0.0, '#183466');
        grad.addColorStop(0.25, '#2b589c');
        grad.addColorStop(0.5, '#1d417d');
        grad.addColorStop(0.75, '#3365b0');
        grad.addColorStop(1.0, '#162f5c');
      } else {
        grad.addColorStop(0.0, '#4f1220');
        grad.addColorStop(0.25, '#862238');
        grad.addColorStop(0.5, '#611829');
        grad.addColorStop(0.75, '#992842');
        grad.addColorStop(1.0, '#45101c');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, s, s);
      // Subtle damask weave pleats + ornate antique gold border band
      ctx.strokeStyle = isBlue ? 'rgba(125, 178, 240, 0.16)' : 'rgba(244, 154, 166, 0.16)';
      ctx.lineWidth = 2;
      for (let x = 16; x < s; x += 32) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, s);
        ctx.stroke();
      }
      ctx.fillStyle = '#d4b36a';
      ctx.fillRect(0, s - 22, s, 7);
      ctx.fillRect(0, s - 10, s, 4);
    },
    1,
    1,
  );
}

/** Creates an extruded low-profile curved stone arc slab (with crisp outer/inner radii and angle span) */
function createCurvedArcSlabGeo(
  innerR: number,
  outerR: number,
  thetaStart: number,
  thetaLength: number,
  height: number,
  segments = 36,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i <= segments; i++) {
    const a = thetaStart + (i / segments) * thetaLength;
    const x = Math.cos(a) * outerR;
    const y = Math.sin(a) * outerR;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  for (let i = segments; i >= 0; i--) {
    const a = thetaStart + (i / segments) * thetaLength;
    shape.lineTo(Math.cos(a) * innerR, Math.sin(a) * innerR);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: false,
    curveSegments: 1,
  });
  // Rotate so shape XY lies flat on XZ with extrusion along +Y!
  // Note: (x, y, z) -> (x, z, -y), matching RingGeometry.rotateX(-Math.PI/2) angles identically!
  geo.rotateX(-Math.PI / 2);
  // Normalize top UVs cleanly into world-unit stone tiling
  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const uvAttr = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < posAttr.count; i++) {
    uvAttr.setXY(i, posAttr.getX(i) * 0.14 + 0.5, posAttr.getZ(i) * 0.14 + 0.5);
  }
  uvAttr.needsUpdate = true;
  return geo;
}

/**
 * Creates a clean zero-NPC ARAM Howling Abyss Fountain Heal Pad (no blocking obelisk).
 */
function createFountainPad(pos: THREE.Vector3, team: 'blue' | 'red', isAram: boolean): {
  group: THREE.Group;
  ring: THREE.Mesh;
} {
  const color = team === 'blue' ? 0x38bdf8 : 0xef4444;
  const pad = new THREE.Group();
  pad.name = `fountain_shrine_${team}`;
  pad.position.copy(pos);

  const fountainTex = vfxTextureBank.get('./assets/vfx/indicators/fountain_rune.webp')
    ?? vfxTextureBank.get('./assets/vfx/indicators/aoe_ring.webp');
  const ringDiam = isAram ? 8.6 : 8.5;
  const ring = new THREE.Mesh(
    new THREE.PlaneGeometry(ringDiam, ringDiam),
    new THREE.MeshBasicMaterial({
      color,
      map: fountainTex ?? undefined,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: isAram ? 0.72 : 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = isAram ? 0.26 : 0.085;

  if (isAram) {
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(4.4, 4.9, 0.24, 24),
      makeMat(0x2a425b, { roughness: 0.62, metalness: 0.36 }),
    );
    disc.position.y = 0.12;
    disc.receiveShadow = true;

    const trim = new THREE.Mesh(
      new THREE.TorusGeometry(4.55, 0.12, 6, 28),
      makeMat(0xc8aa6e, { roughness: 0.35, metalness: 0.72 }),
    );
    trim.rotation.x = Math.PI / 2;
    trim.position.y = 0.24;
    pad.add(disc, trim);
  }

  pad.add(ring);
  return { group: pad, ring };
}

/**
 * 1:1 Wild Rift Zero-NPC Fountain Shrine (matching IMG_9464.PNG, symmetrically mirrored for Blue Order & Red Chaos):
 * - Zero shopkeeper NPCs, zero blocking obelisks!
 * - Low-profile walkable Y stack (y=0.022..0.095 -> zero hero ankle clipping & zero z-fighting):
 *   1. `fountain_water_pool`: Sunken sapphire/crimson basin + animated GLSL caustic translucent water pool (r=4.20u)
 *   2. `fountain_stone_ring`: Submerged carved ivory stone ring (r=1.35..2.15u, 4 notched arcs + gold relief)
 *   3. `fountain_arc_steps`: 3-tier warm sandstone gold-trimmed arc steps (r=4.20..6.50u, 205° facing Nexus)
 *   4. `fountain_back_wall`: Curved temple stone wall wrapping rear 155° arc + pilasters & plinth
 *   5. `fountain_pointed_arch`: Slender curved pointed stone arch (h≈4.6u) cradling bobbing glowing crystal
 *   6. `fountain_orb_pedestal`: SW rim carved stone basin + animated swirling GLSL cyan/crimson energy orb
 *   7. `fountain_outer_cliff_decor`: Strictly outside NavGrid (r=5.6..10.5u): scalloped blue-tile roof eaves,
 *      draped royal-blue embossed canopy cloth, 6 crimson autumn maple clusters & 4 dark evergreen pines!
 */
function createWildRiftFountainShrine(
  pos: THREE.Vector3,
  team: 'blue' | 'red',
  animatedShaders: THREE.ShaderMaterial[],
  poroNodes: { obj: THREE.Object3D; baseY: number; phase: number; spin?: number }[],
  isInline: boolean,
): {
  group: THREE.Group;
  ring: THREE.Mesh;
} {
  const isBlue = team === 'blue';
  const nexusPos = RIFT_NEXUS_POS[team];
  const facingYaw = Math.atan2(nexusPos.x - pos.x, nexusPos.z - pos.z);

  const shrine = new THREE.Group();
  shrine.name = `fountain_shrine_${team}`;
  shrine.position.copy(pos);
  // Local +Z faces Nexus (NE for Blue, SW for Red); local -Z faces SW orb pedestal; local +X faces NW arch/roof/maples!
  shrine.rotation.y = facingYaw;

  const sandstoneTex = getShrineSandstoneTex(team);
  const roofTileTex = getShrineRoofTileTex(team);
  const canopyTex = getShrineCanopyClothTex(team);
  const causticsTex = !isInline ? loadMapTex('./assets/world/map/sr_river_caustics.webp', { repeatX: 1, repeatY: 1 }) : undefined;
  if (causticsTex) {
    causticsTex.wrapS = THREE.RepeatWrapping;
    causticsTex.wrapT = THREE.RepeatWrapping;
  }

  const stoneBaseHex = isBlue ? 0xddd2bc : 0x6a575d;
  const wallStoneHex = isBlue ? 0xcac5ba : 0x57484e;
  const trimStoneHex = isBlue ? 0xe6dfd0 : 0x7c686d;
  const goldHex = isBlue ? 0xd9b86c : 0xc99658;
  const energyHex = isBlue ? 0x38bdf8 : 0xf43f5e;
  const brightEnergyHex = isBlue ? 0x8beeff : 0xff9eb0;

  const goldMat = makeMat(goldHex, {
    roughness: 0.34,
    metalness: 0.72,
    emissive: isBlue ? 0x33260f : 0x381512,
    emissiveIntensity: 0.22,
  });
  const wallMat = makeMat(wallStoneHex, {
    map: sandstoneTex,
    roughness: 0.82,
    metalness: 0.08,
  });
  const trimStoneMat = makeMat(trimStoneHex, {
    map: sandstoneTex,
    roughness: 0.76,
    metalness: 0.1,
  });

  // -------------------------------------------------------------------------
  // 1. `fountain_water_pool`: Sunken dark basin (y=0.022) + glowing GLSL caustic water (y=0.052)
  // -------------------------------------------------------------------------
  const waterPoolGroup = new THREE.Group();
  waterPoolGroup.name = 'fountain_water_pool';
  shrine.add(waterPoolGroup);

  const basinMat = new THREE.MeshBasicMaterial({
    color: isBlue ? 0x072652 : 0x360814,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const basinDisc = new THREE.Mesh(new THREE.CircleGeometry(4.28, 48), basinMat);
  basinDisc.rotation.x = -Math.PI / 2;
  basinDisc.position.y = 0.022;
  basinDisc.renderOrder = 1;
  waterPoolGroup.add(basinDisc);

  const waterShaderMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uCausticsTex: { value: causticsTex ?? null },
      uHasCaustics: { value: causticsTex ? 1.0 : 0.0 },
      uEdgeColor: { value: new THREE.Color(isBlue ? 0x0a3d7a : 0x5c0b1e) },
      uMidColor: { value: new THREE.Color(isBlue ? 0x22b5f0 : 0xe63256) },
      uCoreColor: { value: new THREE.Color(isBlue ? 0xdefaff : 0xffe4d6) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D uCausticsTex;
      uniform float uHasCaustics;
      uniform vec3 uEdgeColor;
      uniform vec3 uMidColor;
      uniform vec3 uCoreColor;
      varying vec2 vUv;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float procCaustic(vec2 p, float t) {
        vec2 a = vec2(sin(p.x * 4.5 + t * 0.9), cos(p.y * 4.5 - t * 0.7));
        vec2 b = vec2(cos((p.x + p.y) * 5.2 - t * 0.8), sin((p.x - p.y) * 5.6 + t * 1.1));
        float w = abs(sin((p.x + a.y * 0.28) * 6.0 + t * 0.7) * cos((p.y + b.x * 0.28) * 6.0 - t * 0.6));
        return pow(clamp(1.0 - w, 0.0, 1.0), 2.4);
      }

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        // Swirl & radial outward ripples
        float ang = atan(p.y, p.x);
        vec2 uv1 = vUv * 2.15 + vec2(uTime * 0.045, -uTime * 0.032);
        vec2 uv2 = vec2(vUv.x * 1.75 - uTime * 0.036 + 0.37, vUv.y * 1.85 + uTime * 0.028);

        float caustic = 0.0;
        if (uHasCaustics > 0.5) {
          float c1 = texture2D(uCausticsTex, uv1).g;
          float c2 = texture2D(uCausticsTex, uv2).g;
          caustic = clamp((c1 + c2) * 0.54 + c1 * c2 * 0.65, 0.0, 1.0);
        } else {
          caustic = procCaustic(p * 1.35, uTime) * 0.82;
        }
        // Subtle organic web ridges matching IMG_9464 luminous water silk lines
        float web = procCaustic(p * 2.1, uTime * 0.85);
        caustic = clamp(caustic * 0.75 + web * 0.45, 0.0, 1.0);

        float ripple = 0.5 + 0.5 * sin(r * 16.0 - uTime * 2.4 + sin(ang * 4.0) * 0.4);
        float coreGlow = smoothstep(0.76, 0.04, r);
        float innerHot = smoothstep(0.36, 0.0, r);

        // Sparkling pinpoint highlights over pool interior
        vec2 cell = floor(vUv * 26.0);
        float rnd = hash21(cell);
        float spark = step(0.955, rnd) * (0.5 + 0.5 * sin(uTime * 4.5 + rnd * 40.0)) * smoothstep(0.92, 0.18, r);

        vec3 col = mix(uEdgeColor, uMidColor, clamp(coreGlow * 0.88 + caustic * 0.32, 0.0, 1.0));
        col = mix(col, uCoreColor, clamp(innerHot * 0.76 + pow(caustic, 1.7) * 0.52 + ripple * 0.08 * coreGlow, 0.0, 1.0));
        col += uCoreColor * (spark * 0.65 + smoothstep(0.86, 0.99, r) * 0.14);

        // Translucent over the submerged stone ring (r in 0.32..0.52) so the carved ivory ring shines cleanly through!
        float ringWindow = exp(-pow((r - 0.42) / 0.11, 2.0));
        float edgeFade = smoothstep(1.0, 0.94, r);
        float alpha = edgeFade * (0.84 - ringWindow * 0.24 + caustic * 0.10 + innerHot * 0.08);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.92));
      }
    `,
  });
  animatedShaders.push(waterShaderMat);

  const waterMesh = new THREE.Mesh(new THREE.CircleGeometry(4.22, 48), waterShaderMat);
  waterMesh.name = 'fountain_water_pool_mesh';
  waterMesh.userData.hasWaterCausticShader = true;
  waterMesh.rotation.x = -Math.PI / 2;
  waterMesh.position.y = 0.052;
  waterMesh.renderOrder = 2;
  waterPoolGroup.add(waterMesh);

  // Subtle pulsing aqua/crimson center rune halo returned for animatedRings
  const fountainTex = vfxTextureBank.get('./assets/vfx/indicators/fountain_rune.webp')
    ?? vfxTextureBank.get('./assets/vfx/indicators/aoe_ring.webp');
  const ring = new THREE.Mesh(
    new THREE.PlaneGeometry(5.2, 5.2),
    new THREE.MeshBasicMaterial({
      color: brightEnergyHex,
      map: fountainTex ?? undefined,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.056;
  ring.renderOrder = 3;
  waterPoolGroup.add(ring);

  // -------------------------------------------------------------------------
  // 2. `fountain_stone_ring`: Submerged carved ivory stone ring (r=1.35..2.15u, y=0.032)
  // -------------------------------------------------------------------------
  const stoneRingGroup = new THREE.Group();
  stoneRingGroup.name = 'fountain_stone_ring';
  shrine.add(stoneRingGroup);

  const submergedStoneMat = makeMat(isBlue ? 0xebe6da : 0x998088, {
    roughness: 0.72,
    metalness: 0.12,
    emissive: isBlue ? 0x206896 : 0x5c1828,
    emissiveIntensity: 0.38,
  });
  const notchSpan = (Math.PI * 2) / 4;
  const arcSpan = notchSpan - 0.22; // 4 crisp ~12.6° radial notches matching IMG_9464.PNG
  for (let i = 0; i < 4; i++) {
    const startA = i * notchSpan + 0.11 + Math.PI * 0.25;
    const segGeo = createCurvedArcSlabGeo(1.35, 2.15, startA, arcSpan, 0.014, 14);
    const segMesh = new THREE.Mesh(segGeo, submergedStoneMat);
    segMesh.position.y = 0.026;
    segMesh.renderOrder = 1;
    stoneRingGroup.add(segMesh);
  }
  // Thin gold relief bezel rings seated right on top of the submerged carved stone ring
  const goldReliefMat = new THREE.MeshBasicMaterial({
    color: goldHex,
    transparent: true,
    opacity: 0.78,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  for (const rBezel of [1.40, 2.10]) {
    const bezel = new THREE.Mesh(new THREE.RingGeometry(rBezel - 0.04, rBezel + 0.04, 40), goldReliefMat);
    bezel.rotation.x = -Math.PI / 2;
    bezel.position.y = 0.042;
    bezel.renderOrder = 1;
    stoneRingGroup.add(bezel);
  }

  // -------------------------------------------------------------------------
  // 3. `fountain_arc_steps`: 3-tier warm sandstone gold-trimmed arc steps (r=4.20..6.50u, 205° facing Nexus)
  //    In local Ring/Arc angle θ (rotateX(-PI/2) => (r cosθ, 0, -r sinθ)):
  //    θ = -90° points along local +Z (directly toward Nexus);
  //    θ ∈ [-237°, -32°] sweeps 205° cleanly from S-SE through SE & NE to N-NE!
  // -------------------------------------------------------------------------
  const stepsGroup = new THREE.Group();
  stepsGroup.name = 'fountain_arc_steps';
  shrine.add(stepsGroup);

  const stepArcStart = (-237 * Math.PI) / 180;
  const stepArcLen = (205 * Math.PI) / 180;
  const stepTiers: { rIn: number; rOut: number; topY: number; color: number }[] = [
    { rIn: 4.18, rOut: 4.96, topY: 0.042, color: stoneBaseHex },
    { rIn: 4.94, rOut: 5.74, topY: 0.068, color: isBlue ? 0xd5c9b0 : 0x625056 },
    { rIn: 5.72, rOut: 6.50, topY: 0.095, color: isBlue ? 0xcfc2a8 : 0x59484e },
  ];

  const stepTrimMat = makeMat(goldHex, {
    roughness: 0.3,
    metalness: 0.74,
    emissive: isBlue ? 0x423012 : 0x451714,
    emissiveIntensity: 0.26,
  });
  const stepGlowMat = new THREE.MeshBasicMaterial({
    color: energyHex,
    transparent: true,
    opacity: 0.45,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  for (let i = 0; i < stepTiers.length; i++) {
    const tier = stepTiers[i];
    const slabH = tier.topY - 0.008;
    const slabMat = makeMat(tier.color, {
      map: sandstoneTex,
      roughness: 0.84,
      metalness: 0.06,
    });
    const slabGeo = createCurvedArcSlabGeo(tier.rIn, tier.rOut, stepArcStart, stepArcLen, slabH, 38);
    const slab = new THREE.Mesh(slabGeo, slabMat);
    slab.position.y = 0.008;
    slab.receiveShadow = true;
    stepsGroup.add(slab);

    // Thin inlaid gold trim along each step riser edge
    const trimRing = new THREE.Mesh(
      new THREE.RingGeometry(tier.rIn, tier.rIn + 0.09, 40, 1, stepArcStart, stepArcLen),
      stepTrimMat,
    );
    trimRing.rotation.x = -Math.PI / 2;
    trimRing.position.y = tier.topY + 0.003;
    stepsGroup.add(trimRing);

    // Subtle aqua/crimson glowing inlay seam on inner two step edges
    if (i < 2) {
      const seam = new THREE.Mesh(
        new THREE.RingGeometry(tier.rIn + 0.09, tier.rIn + 0.16, 40, 1, stepArcStart, stepArcLen),
        stepGlowMat,
      );
      seam.rotation.x = -Math.PI / 2;
      seam.position.y = tier.topY + 0.004;
      stepsGroup.add(seam);
    }
  }
  // Outer gold curb framing Tier 3 cleanly
  const outerCurb = new THREE.Mesh(
    new THREE.RingGeometry(6.42, 6.53, 42, 1, stepArcStart, stepArcLen),
    stepTrimMat,
  );
  outerCurb.rotation.x = -Math.PI / 2;
  outerCurb.position.y = 0.098;
  stepsGroup.add(outerCurb);

  // -------------------------------------------------------------------------
  // 4. `fountain_back_wall`: Curved sculpted temple stone wall (155° rear arc r=4.35..4.95u)
  //    Spans θ ∈ [-32°, +123°] (N-NW -> W -> SW, seamlessly meeting both ends of the arc steps!)
  // -------------------------------------------------------------------------
  const backWallGroup = new THREE.Group();
  backWallGroup.name = 'fountain_back_wall';
  shrine.add(backWallGroup);

  const wallArcStart = (-32 * Math.PI) / 180;
  const wallArcLen = (155 * Math.PI) / 180;

  // Lower stone plinth foundation
  const wallBaseGeo = createCurvedArcSlabGeo(4.24, 5.08, wallArcStart, wallArcLen, 0.42, 28);
  const wallBase = new THREE.Mesh(wallBaseGeo, trimStoneMat);
  wallBase.position.y = 0.01;
  wallBase.receiveShadow = true;
  backWallGroup.add(wallBase);

  // Main curved temple parapet body
  const wallBodyGeo = createCurvedArcSlabGeo(4.36, 4.96, wallArcStart + 0.03, wallArcLen - 0.06, 1.65, 28);
  const wallBody = new THREE.Mesh(wallBodyGeo, wallMat);
  wallBody.position.y = 0.40;
  wallBody.receiveShadow = true;
  backWallGroup.add(wallBody);

  // Sculpted beveled stone top coping ledge + thin antique gold cornice strip
  const wallCapGeo = createCurvedArcSlabGeo(4.28, 5.06, wallArcStart + 0.02, wallArcLen - 0.04, 0.22, 28);
  const wallCap = new THREE.Mesh(wallCapGeo, trimStoneMat);
  wallCap.position.y = 2.02;
  backWallGroup.add(wallCap);

  const wallGoldTrimGeo = createCurvedArcSlabGeo(4.26, 4.34, wallArcStart + 0.03, wallArcLen - 0.06, 0.08, 26);
  const wallGoldTrim = new THREE.Mesh(wallGoldTrimGeo, goldMat);
  wallGoldTrim.position.y = 1.98;
  backWallGroup.add(wallGoldTrim);

  // Carved stone pilasters + N-NW cap pillar (visible just right of pointed arch in IMG_9464.PNG!)
  for (const frac of [0.02, 0.34, 0.68, 0.96]) {
    const a = wallArcStart + frac * wallArcLen;
    const px = Math.cos(a) * 4.68;
    const pz = -Math.sin(a) * 4.68;
    const isNorthPlinth = frac < 0.05;
    const pilaster = new THREE.Mesh(
      new THREE.CylinderGeometry(isNorthPlinth ? 0.58 : 0.40, isNorthPlinth ? 0.68 : 0.48, isNorthPlinth ? 2.55 : 2.28, 8),
      trimStoneMat,
    );
    pilaster.position.set(px, isNorthPlinth ? 1.28 : 1.14, pz);
    pilaster.receiveShadow = true;
    backWallGroup.add(pilaster);
    if (isNorthPlinth) {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.56, 12, 8), trimStoneMat);
      cap.scale.set(1, 0.62, 1);
      cap.position.set(px, 2.62, pz);
      backWallGroup.add(cap);
    }
  }

  // Graceful curved dark-wood decorative branches curling slightly over the left parapet edge (as in IMG_9464.PNG)
  const vineMat = makeMat(0x524034, { roughness: 0.92, metalness: 0.02 });
  const vineCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(4.95, 2.1, -0.4),
    new THREE.Vector3(4.35, 1.9, -1.5),
    new THREE.Vector3(3.95, 1.35, -2.5),
    new THREE.Vector3(3.45, 0.65, -3.25),
  ]);
  const vineMesh = new THREE.Mesh(new THREE.TubeGeometry(vineCurve, 16, 0.075, 5, false), vineMat);
  backWallGroup.add(vineMesh);

  // -------------------------------------------------------------------------
  // 5. `fountain_pointed_arch`: Slender curved pointed stone arch (h≈4.6u) cradling floating sapphire/ruby crystal
  //    Anchored at N-NW rim (local lx=+3.85, lz=+2.45 -> rises directly above/behind Garen's head in IMG_9464.PNG!)
  // -------------------------------------------------------------------------
  const archGroup = new THREE.Group();
  archGroup.name = 'fountain_pointed_arch';
  archGroup.position.set(3.85, 0, 2.45);
  // Face the arch opening gracefully toward the pool/camera
  archGroup.rotation.y = -0.58;
  shrine.add(archGroup);

  const archBase = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.82, 1.45, 8), trimStoneMat);
  archBase.position.y = 0.72;
  archGroup.add(archBase);

  // Twin graceful curved stone ribs meeting at a slender gothic pointed crest (h = 4.65u)
  const leftRibCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.62, 1.15, 0),
    new THREE.Vector3(-0.88, 2.45, 0.06),
    new THREE.Vector3(-0.56, 3.85, 0.04),
    new THREE.Vector3(0.0, 4.68, 0),
  ]);
  const rightRibCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.62, 1.15, 0),
    new THREE.Vector3(0.88, 2.45, -0.06),
    new THREE.Vector3(0.56, 3.85, -0.04),
    new THREE.Vector3(0.0, 4.68, 0),
  ]);
  const leftRib = new THREE.Mesh(new THREE.TubeGeometry(leftRibCurve, 22, 0.24, 7, false), trimStoneMat);
  const rightRib = new THREE.Mesh(new THREE.TubeGeometry(rightRibCurve, 22, 0.24, 7, false), trimStoneMat);
  const archFinial = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.62, 6), goldMat);
  archFinial.position.set(0, 4.92, 0);
  archGroup.add(leftRib, rightRib, archFinial);

  // Suspended glowing faceted Sapphire (Blue) / Ruby (Red) Crystal cradled inside the upper arch opening
  const archCrystal = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.42, 0),
    makeMat(brightEnergyHex, {
      emissive: energyHex,
      emissiveIntensity: 1.85,
      roughness: 0.12,
      metalness: 0.18,
    }),
  );
  archCrystal.scale.set(0.75, 1.42, 0.75);
  archCrystal.position.set(0, 3.38, 0);
  archGroup.add(archCrystal);
  poroNodes.push({ obj: archCrystal, baseY: 3.38, phase: isBlue ? 0.4 : 2.1, spin: 1.25 });

  const crystalHaloTex = vfxTextureBank.get('./assets/vfx/common/glow.webp');
  const crystalHalo = new THREE.Mesh(
    new THREE.PlaneGeometry(2.3, 2.3),
    new THREE.MeshBasicMaterial({
      color: energyHex,
      map: crystalHaloTex ?? undefined,
      transparent: true,
      opacity: 0.68,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  crystalHalo.position.set(0, 3.38, 0);
  archGroup.add(crystalHalo);

  // -------------------------------------------------------------------------
  // 6. `fountain_orb_pedestal`: SW rim carved stone basin + animated swirling GLSL energy orb
  //    Local (0.12, 0, -4.46) maps to world (-2.95, 0, +3.35) Blue / (+2.95, 0, -3.35) Red!
  // -------------------------------------------------------------------------
  const orbPedestalGroup = new THREE.Group();
  orbPedestalGroup.name = 'fountain_orb_pedestal';
  orbPedestalGroup.position.set(0.12, 0, -4.46);
  shrine.add(orbPedestalGroup);

  const pedPlinth = new THREE.Mesh(new THREE.CylinderGeometry(1.22, 1.44, 0.48, 20), wallMat);
  pedPlinth.position.y = 0.24;
  pedPlinth.receiveShadow = true;
  const pedRim = new THREE.Mesh(new THREE.TorusGeometry(1.24, 0.18, 8, 24), trimStoneMat);
  pedRim.rotation.x = Math.PI / 2;
  pedRim.position.y = 0.56;
  const pedGoldCollar = new THREE.Mesh(new THREE.TorusGeometry(1.06, 0.06, 6, 24), goldMat);
  pedGoldCollar.rotation.x = Math.PI / 2;
  pedGoldCollar.position.y = 0.66;
  orbPedestalGroup.add(pedPlinth, pedRim, pedGoldCollar);

  // 3 sculpted curved stone buttress prongs cradling the glowing energy orb
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.45;
    const prongCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(a) * 1.24, 0.35, Math.sin(a) * 1.24),
      new THREE.Vector3(Math.cos(a) * 1.32, 0.92, Math.sin(a) * 1.32),
      new THREE.Vector3(Math.cos(a) * 1.02, 1.38, Math.sin(a) * 1.02),
    ]);
    const prong = new THREE.Mesh(new THREE.TubeGeometry(prongCurve, 12, 0.16, 6, false), trimStoneMat);
    orbPedestalGroup.add(prong);
  }

  // Animated Swirling Cyan / Crimson Energy Orb (custom GLSL ShaderMaterial driven by animatedShaders!)
  const orbShaderMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: {
      uTime: { value: 0 },
      uBaseColor: { value: new THREE.Color(isBlue ? 0x0b75b8 : 0x99122d) },
      uSwirlColor: { value: new THREE.Color(isBlue ? 0x4df2ff : 0xff5a7a) },
      uHotColor: { value: new THREE.Color(isBlue ? 0xe0feff : 0xffe4d6) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uBaseColor;
      uniform vec3 uSwirlColor;
      uniform vec3 uHotColor;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;

      void main() {
        vec3 n = normalize(vLocalPos);
        float theta = atan(n.z, n.x);
        float phi = acos(clamp(n.y, -1.0, 1.0));
        // Twin organic swirling energy ribbons curling smoothly around the orb
        float swirl1 = sin(theta * 2.0 + phi * 4.2 - uTime * 2.1);
        float swirl2 = sin(theta * 3.0 - phi * 3.6 + uTime * 1.65);
        float band1 = smoothstep(0.15, 0.88, swirl1 * 0.5 + 0.5);
        float band2 = smoothstep(0.25, 0.92, swirl2 * 0.5 + 0.5);
        float ribbon = clamp(band1 * 0.72 + band2 * 0.48, 0.0, 1.0);

        float ndv = clamp(abs(dot(normalize(vNormalView), normalize(vViewDir))), 0.0, 1.0);
        float fresnel = pow(1.0 - ndv, 2.0);

        vec3 col = mix(uBaseColor, uSwirlColor, clamp(ribbon * 0.85 + fresnel * 0.45, 0.0, 1.0));
        col = mix(col, uHotColor, clamp(pow(ribbon, 2.4) * 0.65 + fresnel * 0.55, 0.0, 1.0));
        gl_FragColor = vec4(col * 1.18, 0.95);
      }
    `,
  });
  animatedShaders.push(orbShaderMat);

  const orbMesh = new THREE.Mesh(new THREE.SphereGeometry(0.92, 26, 20), orbShaderMat);
  orbMesh.position.y = 0.98;
  orbPedestalGroup.add(orbMesh);

  const orbGlowFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 3.4),
    new THREE.MeshBasicMaterial({
      color: energyHex,
      map: crystalHaloTex ?? undefined,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  orbGlowFloor.rotation.x = -Math.PI / 2;
  orbGlowFloor.position.y = 0.06;
  orbPedestalGroup.add(orbGlowFloor);

  // -------------------------------------------------------------------------
  // 7. `fountain_outer_cliff_decor`: Strictly outside walkable NavGrid (r=5.6..10.5u)
  //    Royal blue-slate scalloped tile roof eaves, draped royal-blue canopy cloth,
  //    6 lush crimson autumn maple tree clusters + 4 dark evergreen pines!
  // -------------------------------------------------------------------------
  const outerDecorGroup = new THREE.Group();
  outerDecorGroup.name = 'fountain_outer_cliff_decor';
  shrine.add(outerDecorGroup);

  // 7A. Steep Royal Blue-Slate Scalloped Tile Roof Eaves (far-left edge in IMG_9464.PNG)
  const roofGroup = new THREE.Group();
  roofGroup.position.set(5.25, 0.35, -6.35);
  roofGroup.rotation.y = 0.68;
  outerDecorGroup.add(roofGroup);

  const roofDeckMat = makeMat(isBlue ? 0x2a4e87 : 0x5c2434, {
    map: roofTileTex,
    roughness: 0.72,
    metalness: 0.14,
    side: THREE.DoubleSide,
  });
  const roofTrimMat = makeMat(isBlue ? 0x9c9485 : 0x594c48, { roughness: 0.82, metalness: 0.12 });
  const roofSlopeA = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.18, 5.4), roofDeckMat);
  roofSlopeA.position.set(-1.35, 2.15, 0);
  roofSlopeA.rotation.z = 0.56;
  const roofSlopeB = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.18, 5.4), roofDeckMat);
  roofSlopeB.position.set(1.35, 2.15, 0);
  roofSlopeB.rotation.z = -0.56;
  // Carved ridge beam & ornate curved antique-stone gable ribs
  const ridgeBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.20, 5.75, 8), roofTrimMat);
  ridgeBeam.rotation.x = Math.PI / 2;
  ridgeBeam.position.set(0, 3.30, 0);
  const gableFrontL = new THREE.Mesh(new THREE.BoxGeometry(4.52, 0.22, 0.28), roofTrimMat);
  gableFrontL.position.set(-1.35, 2.22, 2.65);
  gableFrontL.rotation.z = 0.56;
  const gableFrontR = new THREE.Mesh(new THREE.BoxGeometry(4.52, 0.22, 0.28), roofTrimMat);
  gableFrontR.position.set(1.35, 2.22, 2.65);
  gableFrontR.rotation.z = -0.56;
  const roofUnderWall = new THREE.Mesh(new THREE.BoxGeometry(4.8, 2.1, 4.8), wallMat);
  roofUnderWall.position.set(0, 0.95, 0);
  roofGroup.add(roofUnderWall, roofSlopeA, roofSlopeB, ridgeBeam, gableFrontL, gableFrontR);

  // 7B. Draped Royal-Blue Embossed Canopy Cloth cascading beside the upper-left wall
  const canopyGeo = new THREE.PlaneGeometry(3.4, 4.1, 14, 10);
  const cPos = canopyGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < cPos.count; i++) {
    const x = cPos.getX(i);
    const y = cPos.getY(i);
    // Gentle billowing drape + vertical pleated silk folds
    const normY = (y + 2.05) / 4.1; // 0 bottom -> 1 top
    const archCurve = Math.sin(normY * Math.PI) * 0.72 + (1 - normY) * 0.45;
    const pleat = Math.sin(x * 5.2) * 0.14 * (1 - normY * 0.5);
    cPos.setZ(i, archCurve + pleat);
  }
  canopyGeo.computeVertexNormals();
  const canopyMat = makeMat(isBlue ? 0x264d8c : 0x6b1b2e, {
    map: canopyTex,
    roughness: 0.76,
    metalness: 0.10,
    side: THREE.DoubleSide,
  });
  const canopyMesh = new THREE.Mesh(canopyGeo, canopyMat);
  canopyMesh.position.set(5.85, 2.40, -1.45);
  canopyMesh.rotation.set(-0.34, -0.78, 0.18);
  outerDecorGroup.add(canopyMesh);

  // 7C. 6 Lush Crimson Autumn Maple Tree Clusters (smooth organic leaf canopies tucked outside r=6.3..9.8u)
  const mapleColors = isBlue
    ? [0x7c1d33, 0x992842, 0x5d1426]
    : [0x8c2a1a, 0xa83c20, 0x661a22];
  const mapleMats = mapleColors.map((hex) =>
    makeMat(hex, { roughness: 0.92, metalness: 0.01 }),
  );
  const trunkMat = makeMat(0x4a3529, { roughness: 0.94, metalness: 0.0 });
  const mapleSpots: [number, number, number][] = [
    [6.6, 1.85, 1.05],   // Upper-left behind pointed arch
    [7.7, -0.95, 1.15],  // Upper-left behind canopy cloth
    [7.85, -3.25, 1.00], // Far-left framing blue-tile roof cleanly
    [2.85, -6.65, 0.95], // Mid-left clear of roof, framing lower-left cliff
    [1.8, -7.45, 1.04],  // Lower-left framing cyan orb pedestal
    [-1.2, -7.55, 0.94], // Bottom-left below orb pedestal
  ];
  const foliageGeo = new THREE.SphereGeometry(1.0, 12, 9);
  const fPos = foliageGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < fPos.count; i++) {
    const vx = fPos.getX(i);
    const vy = fPos.getY(i);
    const vz = fPos.getZ(i);
    // Organic multi-frequency autumn leaf tuft contour
    const ripple =
      1.0 +
      0.13 * Math.sin(vx * 4.5 + vy * 3.1) * Math.cos(vz * 4.2) +
      0.08 * Math.cos(vx * 7.2 - vz * 6.4);
    fPos.setXYZ(i, vx * ripple, vy * ripple, vz * ripple);
  }
  foliageGeo.computeVertexNormals();
  mapleSpots.forEach(([mx, mz, scale], idx) => {
    const tree = new THREE.Group();
    tree.position.set(mx, 0, mz);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16 * scale, 0.30 * scale, 2.0 * scale, 7), trunkMat);
    trunk.position.y = 0.95 * scale;
    tree.add(trunk);
    // Multi-lobe organic maple crown (5 overlapping layered crimson clusters)
    const lobeOffsets: [number, number, number, number][] = [
      [0, 2.15, 0, 1.15],
      [0.78, 1.82, 0.48, 0.88],
      [-0.72, 1.88, -0.45, 0.90],
      [0.22, 2.52, -0.38, 0.78],
      [-0.35, 1.68, 0.62, 0.74],
    ];
    lobeOffsets.forEach(([lx, ly, lz, lr], lIdx) => {
      const lobe = new THREE.Mesh(foliageGeo, mapleMats[(idx + lIdx) % mapleMats.length]);
      lobe.position.set(lx * scale, ly * scale, lz * scale);
      lobe.scale.set(lr * scale, lr * 0.66 * scale, lr * scale);
      lobe.rotation.set(idx * 0.5, lIdx * 1.15, 0.15);
      tree.add(lobe);
    });
    outerDecorGroup.add(tree);
  });

  // 7D. 4 Dark Blue-Green Evergreen Pines framing upper-NW cliff backdrop behind crimson maples
  const pineMatDark = makeMat(isBlue ? 0x193d4b : 0x262936, { roughness: 0.9, metalness: 0.02, flatShading: true });
  const pineMatMid = makeMat(isBlue ? 0x235261 : 0x353140, { roughness: 0.88, metalness: 0.02, flatShading: true });
  const pineSpots: [number, number, number][] = [
    [8.4, 2.1, 1.35],
    [9.6, 0.4, 1.50],
    [9.2, -2.5, 1.38],
    [7.8, 3.6, 1.18],
  ];
  pineSpots.forEach(([px, pz, scale], idx) => {
    const pine = new THREE.Group();
    pine.position.set(px, 0, pz);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16 * scale, 0.28 * scale, 1.8 * scale, 6), trunkMat);
    trunk.position.y = 0.9 * scale;
    pine.add(trunk);
    for (let t = 0; t < 3; t++) {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry((1.35 - t * 0.30) * scale, (1.85 - t * 0.22) * scale, 7),
        (t + idx) % 2 === 0 ? pineMatDark : pineMatMid,
      );
      cone.position.y = (1.8 + t * 1.05) * scale;
      cone.rotation.y = t * 0.45 + idx * 0.7;
      pine.add(cone);
    }
    outerDecorGroup.add(pine);
  });

  return { group: shrine, ring };
}

/**
 * Builds either:
 * - Full 3-Lane Official Summoner's Rift (sr_full_rift.webp 160x160 1:1 with Top/Mid/Bot lanes,
 *   diagonal river, 12 sculpted mossy jungle cliff islands + hand-painted Riot tree canopies,
 *   8 interactive river/lane brushes, and Blue/Red Fountains!) in < 10 draw calls!
 * - Howling Abyss ARAM Bridge (with official 3D Guardian Statues & Poros)
 */
export function buildOfficialBattlefieldMap(theme: MapTheme): BuiltBattlefieldMap {
  const group = new THREE.Group();
  const isAram = theme === 'aram';
  const isInline = Boolean((window as unknown as { __INLINE_ASSETS__?: unknown }).__INLINE_ASSETS__);

  const laneYaw = Math.atan2(LANE_DIR.x, LANE_DIR.z);
  const laneGroup = new THREE.Group();
  laneGroup.rotation.y = laneYaw;
  group.add(laneGroup);

  const animatedShaders: THREE.ShaderMaterial[] = [];
  const animatedRings: THREE.Mesh[] = [];
  const brushClusters: BrushCluster[] = [];
  const poroNodes: { obj: THREE.Object3D; baseY: number; phase: number; spin?: number }[] = [];

  const dummy = new THREE.Object3D();
  const brushTex = !isInline ? loadMapTex('./assets/world/map/sr_brush_tuft.webp') : undefined;
  const brushCardGeo = createCrossedFoliageCardGeo(1.65, 1.35, 0.14);

  if (isAram) {
    // ===== HOWLING ABYSS (Official ARAM Bridge + Carved Stone Walls + 3D Chains/Cutaways + Guardian Statues + Poros!) =====
    const abyssFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(160, 160),
      makeMat(0x0b1829, { roughness: 0.96, metalness: 0.05 }),
    );
    abyssFloor.rotation.x = -Math.PI / 2;
    abyssFloor.position.y = -4.2;
    group.add(abyssFloor);

    const laneTex = !isInline
      ? loadMapTex('./assets/world/map/aram_lane_ground.webp', { repeatX: 1.5, repeatY: 4.0, rotation: Math.PI / 2 })
      : undefined;
    const baseTex = !isInline
      ? loadMapTex('./assets/world/map/aram_base_ground.webp', { repeatX: 1, repeatY: 1 })
      : undefined;
    const aramStoneWallTex = !isInline
      ? loadMapTex('./assets/world/map/aram_lane_walls_stone.webp', { repeatX: 1, repeatY: 1 })
      : undefined;
    if (aramStoneWallTex) {
      aramStoneWallTex.wrapS = THREE.RepeatWrapping;
      aramStoneWallTex.wrapT = THREE.ClampToEdgeWrapping;
    }
    const aramPillarTex = !isInline
      ? loadMapTex('./assets/world/map/aram_pillar_stone.webp', { repeatX: 2, repeatY: 1 })
      : undefined;
    if (aramPillarTex) {
      aramPillarTex.wrapS = THREE.RepeatWrapping;
      aramPillarTex.wrapT = THREE.ClampToEdgeWrapping;
    }

    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(LANE_HALF_WIDTH * 2.15, 2.2, LANE_HALF_LENGTH * 2.25),
      makeMat(0xe2e8f0, { map: laneTex, roughness: 0.82, metalness: 0.14 }),
    );
    deck.position.set(0, -1.09, 0);
    deck.receiveShadow = true;
    laneGroup.add(deck);

    if (baseTex) {
      const baseGeo = new THREE.PlaneGeometry(18, 18);
      baseGeo.rotateX(-Math.PI / 2);
      const baseInst = new THREE.InstancedMesh(
        baseGeo,
        makeMat(0xe2e8f0, { map: baseTex, roughness: 0.86, metalness: 0.08 }),
        2,
      );
      baseInst.receiveShadow = true;
      [-30, 30].forEach((sEnd, i) => {
        dummy.position.set(0, 0.025, sEnd);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        baseInst.setMatrixAt(i, dummy.matrix);
      });
      baseInst.instanceMatrix.needsUpdate = true;
      laneGroup.add(baseInst);
    }

    // Build beveled architectural Freljord bridge parapet mapped cleanly onto Riot's aram_lane_walls_stone.webp!
    const bridgeLen = LANE_HALF_LENGTH * 2.2;
    const repeatU = 11.0;
    const profile: [number, number, number][] = [
      // [localX (inner->top->outer), y, v (0=base trim, 0.16..0.78=stone bricks, 0.78..1.0=carved coping)]
      [-0.96, 0.0, 0.01],
      [-0.82, 0.24, 0.16],
      [-0.78, 1.24, 0.77],
      [-0.96, 1.40, 0.86],
      [-0.80, 1.62, 0.98],
      [0.80, 1.62, 0.98],
      [0.98, 1.40, 0.86],
      [0.82, 1.24, 0.77],
      [0.88, 0.0, 0.01],
    ];
    const pPositions: number[] = [];
    const pUvs: number[] = [];
    const pIndices: number[] = [];
    const z0 = -bridgeLen * 0.5;
    const z1 = bridgeLen * 0.5;
    let pv = 0;
    for (let i = 0; i < profile.length - 1; i++) {
      const [xA, yA, vA] = profile[i];
      const [xB, yB, vB] = profile[i + 1];
      pPositions.push(xA, yA, z0, xB, yB, z0, xB, yB, z1, xA, yA, z1);
      pUvs.push(0, vA, 0, vB, repeatU, vB, repeatU, vA);
      pIndices.push(pv, pv + 2, pv + 1, pv, pv + 3, pv + 2);
      pv += 4;
    }
    const carvedParapetGeo = new THREE.BufferGeometry();
    carvedParapetGeo.setAttribute('position', new THREE.Float32BufferAttribute(pPositions, 3));
    carvedParapetGeo.setAttribute('uv', new THREE.Float32BufferAttribute(pUvs, 2));
    carvedParapetGeo.setIndex(pIndices);
    carvedParapetGeo.computeVertexNormals();

    const wallMat = makeMat(0xecf3fa, { map: aramStoneWallTex, roughness: 0.78, metalness: 0.14 });
    const parapetInst = new THREE.InstancedMesh(carvedParapetGeo, wallMat, 2);
    parapetInst.receiveShadow = true;

    [-1, 1].forEach((side, idx) => {
      dummy.position.set(side * (LANE_HALF_WIDTH + 0.96), 0, 0);
      dummy.rotation.set(0, side < 0 ? Math.PI : 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      parapetInst.setMatrixAt(idx, dummy.matrix);
    });
    parapetInst.instanceMatrix.needsUpdate = true;
    laneGroup.add(parapetInst);

    // Sculpted Octagonal Freljord Bridge Piers (official aram_pillar_stone.webp + glowing Riot rune braziers, ZERO boxes/octahedrons!)
    const pillarZList = [-24, -12, 0, 12, 24];
    const pCount = pillarZList.length * 2;
    const pillarMat = makeMat(0xe2edf8, { map: aramPillarTex, roughness: 0.74, metalness: 0.2 });
    const brazierCupMat = makeMat(0x526478, { map: aramPillarTex, roughness: 0.62, metalness: 0.42 });
    const pillarInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.68, 0.88, 2.55, 8), pillarMat, pCount);
    const brazierInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.84, 0.56, 0.36, 8), brazierCupMat, pCount);
    pillarInst.receiveShadow = true;

    const blueFlameTex = !isInline ? loadMapTex('./assets/vfx/map/basedoor_order_glow.webp') : undefined;
    const redFlameTex = !isInline ? loadMapTex('./assets/vfx/map/basedoor_chaos_glow.webp') : undefined;
    const flameCardGeo = createCrossedFoliageCardGeo(1.35, 1.45, 0.04);
    const blueFlameMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      map: blueFlameTex,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const redFlameMat = new THREE.MeshBasicMaterial({
      color: 0xfb923c,
      map: redFlameTex,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    let pIdx = 0;
    for (const side of [-1, 1]) {
      for (const pz of pillarZList) {
        const px = side * (LANE_HALF_WIDTH + 1.18);
        dummy.rotation.set(0, Math.PI / 8, 0);
        dummy.scale.set(1, 1, 1);
        dummy.position.set(px, 1.25, pz);
        dummy.updateMatrix();
        pillarInst.setMatrixAt(pIdx, dummy.matrix);

        dummy.position.set(px, 2.68, pz);
        dummy.updateMatrix();
        brazierInst.setMatrixAt(pIdx, dummy.matrix);

        const brazierFire = new THREE.Mesh(flameCardGeo, pz > 0 ? redFlameMat : blueFlameMat);
        brazierFire.position.set(px, 2.74, pz);
        laneGroup.add(brazierFire);
        pIdx++;
      }
    }
    pillarInst.instanceMatrix.needsUpdate = true;
    brazierInst.instanceMatrix.needsUpdate = true;
    laneGroup.add(pillarInst, brazierInst);

    // Official Riot 3D Giant Howling Abyss Suspension Chains (ha_chains.glb) flanking the chasm!
    for (const [s, t, yaw] of [
      [-14.0, -(LANE_HALF_WIDTH + 2.3), Math.PI * 0.5],
      [14.0, -(LANE_HALF_WIDTH + 2.3), Math.PI * 0.5],
      [-14.0, LANE_HALF_WIDTH + 2.3, -Math.PI * 0.5],
      [14.0, LANE_HALF_WIDTH + 2.3, -Math.PI * 0.5],
    ] as [number, number, number][]) {
      const chain = worldModelBank.createAramChainsVisual();
      if (chain) {
        chain.position.set(t, -1.05, s);
        chain.rotation.y = yaw;
        laneGroup.add(chain);
      }
    }

    // Official Riot 3D Bridge Under-Chasm Cutaway Rock Supports (ha_cutaway.glb)
    for (const [s, t, yaw] of [
      [-18.5, -(LANE_HALF_WIDTH + 2.05), Math.PI * 0.5],
      [-10.5, LANE_HALF_WIDTH + 2.05, -Math.PI * 0.5],
      [8.0, -(LANE_HALF_WIDTH + 2.05), Math.PI * 0.5],
      [18.5, LANE_HALF_WIDTH + 2.05, -Math.PI * 0.5],
    ] as [number, number, number][]) {
      const cut = worldModelBank.createAramCutawayVisual();
      if (cut) {
        cut.position.set(t, -2.05, s);
        cut.rotation.y = yaw;
        laneGroup.add(cut);
      }
    }

    for (const [s, t, yaw] of [
      [-14.5, -(LANE_HALF_WIDTH + 2.5), Math.PI * 0.5],
      [-4.0, LANE_HALF_WIDTH + 2.5, -Math.PI * 0.5],
      [4.0, -(LANE_HALF_WIDTH + 2.5), Math.PI * 0.5],
      [14.5, LANE_HALF_WIDTH + 2.5, -Math.PI * 0.5],
    ] as [number, number, number][]) {
      const statue = worldModelBank.createAramStatueVisual();
      if (statue) {
        statue.position.set(t, -0.5, s);
        statue.rotation.y = yaw;
        statue.scale.setScalar(1.05);
        laneGroup.add(statue);
      }
    }

    for (const [s, t, yaw, ph] of [
      [-14.5, LANE_HALF_WIDTH - 1.1, -Math.PI * 0.45, 0],
      [13.5, -(LANE_HALF_WIDTH - 1.1), Math.PI * 0.55, 1.8],
    ] as [number, number, number, number][]) {
      const poro = worldModelBank.createPoroVisual();
      if (poro) {
        poro.position.set(t, 0.02, s);
        poro.rotation.y = yaw;
        laneGroup.add(poro);
        poroNodes.push({ obj: poro, baseY: 0.02, phase: ph });
      }
    }

    // ARAM Bridge Frosted Brush
    const TUFTS = 14;
    const brushInst = new THREE.InstancedMesh(
      brushCardGeo,
      makeMat(0x93c5fd, {
        map: brushTex,
        alphaTest: brushTex ? 0.36 : 0,
        side: THREE.DoubleSide,
        roughness: 0.86,
        metalness: 0.02,
        emissive: 0x1e3a8a,
        emissiveIntensity: 0.28,
      }),
      TUFTS,
    );
    const tCenter = -(LANE_HALF_WIDTH - 1.15);
    const clusterWorld = laneToWorld(0, tCenter);
    const bColors = [new THREE.Color(0x3b82f6), new THREE.Color(0x60a5fa), new THREE.Color(0x93c5fd)];
    const blades: BrushBladeInstance[] = [];
    for (let i = 0; i < TUFTS; i++) {
      const a = (i / TUFTS) * Math.PI * 2;
      const rf = i < 5 ? 0.35 : 0.78;
      const sOff = Math.sin(a * 1.37 + i * 0.6) * 2.05 * rf;
      const tOff = tCenter + Math.cos(a * 1.13 + i * 0.9) * 0.78 * rf;
      const pos = new THREE.Vector3(tOff, 0.02, sOff);
      const scale = new THREE.Vector3(0.95, 0.92, 0.95);
      dummy.position.copy(pos);
      dummy.rotation.set(sOff * 0.04, (i * 1.25) % (Math.PI * 2), (tOff - tCenter) * 0.1);
      dummy.scale.copy(scale);
      dummy.updateMatrix();
      brushInst.setMatrixAt(i, dummy.matrix);
      brushInst.setColorAt(i, bColors[i % 3]);
      blades.push({ index: i, pos, scale, rotY: (i * 1.25) % (Math.PI * 2), baseRotZ: (tOff - tCenter) * 0.1, baseRotX: sOff * 0.04 });
    }
    brushInst.instanceMatrix.needsUpdate = true;
    if (brushInst.instanceColor) brushInst.instanceColor.needsUpdate = true;
    laneGroup.add(brushInst);
    brushClusters.push({ worldPos: clusterWorld, radius: 2.5, blades, phaseOffset: 0, rustle: 0 });

    // ARAM Official Riot Freljord Health Relic Shrines (ha_relic_halo + ha_relic_cylinder + ha_relic_spark — ZERO BoxGeometry green cross!)
    const aramRelicOrbs: THREE.Object3D[] = [];
    const relicRingTex = vfxTextureBank.get('./assets/vfx/indicators/scuttle_shrine_sigil.webp')
      ?? vfxTextureBank.get('./assets/vfx/indicators/aoe_ring.webp');
    const relicHaloTex = !isInline ? loadMapTex('./assets/vfx/map/ha_relic_halo.webp') : undefined;
    const relicCylTex = !isInline ? loadMapTex('./assets/vfx/map/ha_relic_cylinder.webp') : undefined;
    const relicSparkTex = !isInline ? loadMapTex('./assets/vfx/map/ha_relic_spark.webp') : undefined;
    if (relicCylTex) {
      relicCylTex.wrapS = THREE.RepeatWrapping;
      relicCylTex.wrapT = THREE.ClampToEdgeWrapping;
    }

    for (const [idx, sRelic] of ([-10.5, 10.5] as number[]).entries()) {
      const altar = new THREE.Group();
      altar.position.set(0, 0.04, sRelic);

      const pedestal = new THREE.Mesh(
        new THREE.CylinderGeometry(1.38, 1.62, 0.14, 16),
        makeMat(0xd2e4f4, { map: baseTex, roughness: 0.65, metalness: 0.25 }),
      );
      pedestal.position.y = 0.05;
      altar.add(pedestal);

      const glowRing = new THREE.Mesh(
        new THREE.PlaneGeometry(3.55, 3.55),
        new THREE.MeshBasicMaterial({
          color: 0x34d399,
          map: relicRingTex ?? undefined,
          transparent: true,
          opacity: 0.84,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      glowRing.rotation.x = -Math.PI / 2;
      glowRing.position.y = 0.13;
      altar.add(glowRing);
      animatedRings.push(glowRing);

      // Official Riot volumetric Health Relic aura (rising energy column + crossed official halos + spark crystal)
      const orbGroup = new THREE.Group();
      orbGroup.position.y = 1.05;

      const beamCyl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.92, 1.15, 2.25, 20, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0x6ee7b7,
          map: relicCylTex,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      beamCyl.position.y = 0.20;

      const haloMat = new THREE.MeshBasicMaterial({
        color: 0x86efac,
        map: relicHaloTex,
        transparent: true,
        opacity: 0.94,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const haloA = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 1.75), haloMat);
      const haloB = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 1.75), haloMat);
      haloB.rotation.y = Math.PI * 0.5;

      const sparkMat = new THREE.MeshBasicMaterial({
        color: 0xd1fae5,
        map: relicSparkTex,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const sparkA = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), sparkMat);
      const sparkB = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), sparkMat);
      sparkB.rotation.y = Math.PI * 0.5;

      orbGroup.add(beamCyl, haloA, haloB, sparkA, sparkB);
      altar.add(orbGroup);
      poroNodes.push({ obj: orbGroup, baseY: 0.95, phase: idx * Math.PI + 0.6 });
      aramRelicOrbs.push(orbGroup);

      laneGroup.add(altar);
    }

    const blueFountain = createFountainPad(BLUE_FOUNTAIN_POS, 'blue', true);
    const redFountain = createFountainPad(RED_FOUNTAIN_POS, 'red', true);
    group.add(blueFountain.group, redFountain.group);
    animatedRings.push(blueFountain.ring, redFountain.ring);

    return buildMapHandle(
      group,
      animatedShaders,
      animatedRings,
      poroNodes,
      brushClusters,
      brushInst,
      true,
      aramRelicOrbs,
    );
  }

  // ===== FULL 3-LANE 1:1 OFFICIAL SUMMONER'S RIFT (TRUE RIOT MAP11 3D BASE.MAPGEO + 8x MICRO-DETAIL FLOOR!) =====
  const officialMapgeo = !isInline ? worldModelBank.createOfficialMapgeoVisual() : null;
  const hasOfficialMapgeo = Boolean(officialMapgeo);

  // 1. Outer horizon backdrop: when official Map11 3D cliffs are mounted, keep only a deep canyon mist plane at y=-58
  //    far below Riot's -41u outer cliffs & waterfalls; otherwise fall back to procedural outerSkirt.
  if (hasOfficialMapgeo && officialMapgeo) {
    const abyssMistPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(420, 420),
      new THREE.MeshBasicMaterial({ color: 0x162533 }),
    );
    abyssMistPlane.rotation.x = -Math.PI / 2;
    abyssMistPlane.position.y = -58;
    group.add(abyssMistPlane);

    // v2.8.0 D2: Carve clean basin in Riot Map11's raised PC fountain dais (SR_Tile_0_3 / SR_Tile_3_0)
    // so our 1:1 Wild Rift glowing water pool, submerged stone ring, and 3-tier gold steps sit cleanly with zero clipping!
    const fountainCarveCenters = [RIFT_FOUNTAINS.blue, RIFT_FOUNTAINS.red];
    officialMapgeo.updateMatrixWorld(true);
    const vTmp = new THREE.Vector3();
    officialMapgeo.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      const mName = mesh.name || mesh.parent?.name || '';
      if (!mName.includes('SR_Tile_0_3') && !mName.includes('SR_Tile_3_0')) return;
      const srcPos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
      if (!srcPos) return;
      let needsClone = false;
      for (let i = 0; i < srcPos.count; i++) {
        vTmp.fromBufferAttribute(srcPos, i).applyMatrix4(mesh.matrixWorld);
        for (const fc of fountainCarveCenters) {
          const d = Math.hypot(vTmp.x - fc.x, vTmp.z - fc.z);
          if ((d < 8.4 && vTmp.y > -0.04 && vTmp.y < 2.2) || (d < 5.0 && vTmp.y > -0.04 && vTmp.y < 5.5)) {
            needsClone = true;
            break;
          }
        }
        if (needsClone) break;
      }
      if (!needsClone) return;
      const geo = mesh.geometry.clone();
      geo.userData = { ...(geo.userData ?? {}), shared: false };
      const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
      const invMat = mesh.matrixWorld.clone().invert();
      for (let i = 0; i < posAttr.count; i++) {
        vTmp.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld);
        let targetY = vTmp.y;
        for (const fc of fountainCarveCenters) {
          const d = Math.hypot(vTmp.x - fc.x, vTmp.z - fc.z);
          if (d < 8.4 && vTmp.y > -0.04 && (vTmp.y < 2.2 || d < 5.0)) {
            const blend = smoothstep01(6.8, 8.4, d);
            const carvedY = -0.14 * (1 - blend) + vTmp.y * blend;
            if (carvedY < targetY) targetY = carvedY;
          }
        }
        if (targetY !== vTmp.y) {
          vTmp.y = targetY;
          vTmp.applyMatrix4(invMat);
          posAttr.setXYZ(i, vTmp.x, vTmp.y, vTmp.z);
        }
      }
      posAttr.needsUpdate = true;
      geo.computeVertexNormals();
      mesh.geometry = geo;
    });

    group.add(officialMapgeo);
  } else {
    const outerTerrainTex = !isInline
      ? loadMapTex('./assets/world/map/sr_cliff_stone.webp', { repeatX: 20, repeatY: 20 })
      : undefined;
    if (outerTerrainTex) {
      outerTerrainTex.wrapS = THREE.MirroredRepeatWrapping;
      outerTerrainTex.wrapT = THREE.MirroredRepeatWrapping;
    }
    const outerSkirt = new THREE.Mesh(
      new THREE.PlaneGeometry(340, 340),
      makeMat(0x233427, { map: outerTerrainTex, roughness: 0.98, metalness: 0.0 }),
    );
    outerSkirt.rotation.x = -Math.PI / 2;
    outerSkirt.position.y = -0.18;
    group.add(outerSkirt);
  }

  // 2. Layer 1A — 160x160 1:1 Summoner's Rift Playable Floor (flat y=0 with 8x Wild Rift micro-detail when official
  //    3D Map11 base.mapgeo is active; procedural 5-biome Tri-Planar sculpted terrain as offline fallback!)
  const fullSrTex = !isInline ? loadMapTex('./assets/world/map/sr_full_rift.webp') : undefined;
  const grassDetailTex = !isInline
    ? loadMapTex('./assets/world/map/sr_detail_grass.webp', { repeatX: 1, repeatY: 1 })
    : undefined;
  const laneDetailTex = !isInline
    ? loadMapTex('./assets/world/map/sr_detail_lane_stone.webp', { repeatX: 1, repeatY: 1 })
    : undefined;
  const baseDetailTex = !isInline
    ? loadMapTex('./assets/world/map/sr_detail_base_tile.webp', { repeatX: 1, repeatY: 1 })
    : undefined;
  for (const dt of [grassDetailTex, laneDetailTex, baseDetailTex]) {
    if (dt) {
      dt.wrapS = THREE.RepeatWrapping;
      dt.wrapT = THREE.RepeatWrapping;
    }
  }
  const dragonCliffTex = !isInline
    ? loadMapTex('./assets/world/map/sr_cliff_dragon_pit.webp', { repeatX: 1, repeatY: 1 })
    : undefined;
  const blueJungleCliffTex = !isInline
    ? loadMapTex('./assets/world/map/sr_jungle_cliff_blue.webp', { repeatX: 1, repeatY: 1 })
    : undefined;
  const redJungleCliffTex = !isInline
    ? loadMapTex('./assets/world/map/sr_jungle_cliff_red.webp', { repeatX: 1, repeatY: 1 })
    : undefined;
  const orderWallFacadeTex = !isInline
    ? loadMapTex('./assets/world/map/sr_wall_order_stone.webp', { repeatX: 1, repeatY: 1 })
    : undefined;
  const chaosWallFacadeTex = !isInline
    ? loadMapTex('./assets/world/map/sr_wall_chaos_stone.webp', { repeatX: 1, repeatY: 1 })
    : undefined;

  for (const t of [dragonCliffTex, blueJungleCliffTex, redJungleCliffTex, orderWallFacadeTex, chaosWallFacadeTex]) {
    if (t) {
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.ClampToEdgeWrapping;
    }
  }

  const applyFiveBiomeWallShader = (mat: THREE.MeshStandardMaterial, isSkirt: boolean) => {
    if (!dragonCliffTex || !blueJungleCliffTex || !redJungleCliffTex || !orderWallFacadeTex || !chaosWallFacadeTex) {
      return;
    }
    const hasDetails = Boolean(!isSkirt && grassDetailTex && laneDetailTex && baseDetailTex);
    mat.customProgramCacheKey = () => (isSkirt ? 'sr-3d-cliff-skirt-5biome-v200' : 'sr-triplanar-5biome-detail-v200');
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uBlueCliffMap = { value: blueJungleCliffTex };
      shader.uniforms.uRedCliffMap = { value: redJungleCliffTex };
      shader.uniforms.uDragonCliffMap = { value: dragonCliffTex };
      shader.uniforms.uOrderWallMap = { value: orderWallFacadeTex };
      shader.uniforms.uChaosWallMap = { value: chaosWallFacadeTex };
      if (hasDetails) {
        shader.uniforms.uGrassDetailMap = { value: grassDetailTex };
        shader.uniforms.uLaneDetailMap = { value: laneDetailTex };
        shader.uniforms.uBaseDetailMap = { value: baseDetailTex };
      }

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute vec4 aWallZone;
          varying vec3 vRiftWPos;
          varying vec3 vRiftWNorm;
          varying vec4 vWallZone;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vec4 rWp = modelMatrix * vec4(transformed, 1.0);
          vRiftWPos = rWp.xyz;
          vRiftWNorm = normalize(mat3(modelMatrix) * objectNormal);
          vWallZone = aWallZone;`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform sampler2D uBlueCliffMap;
          uniform sampler2D uRedCliffMap;
          uniform sampler2D uDragonCliffMap;
          uniform sampler2D uOrderWallMap;
          uniform sampler2D uChaosWallMap;
          ${hasDetails ? 'uniform sampler2D uGrassDetailMap;\n          uniform sampler2D uLaneDetailMap;\n          uniform sampler2D uBaseDetailMap;' : ''}
          varying vec3 vRiftWPos;
          varying vec3 vRiftWNorm;
          varying vec4 vWallZone;`,
        )
        .replace(
          '#include <map_fragment>',
          isSkirt
            ? `#include <map_fragment>
          vec2 sUv = vec2(vMapUv.x, clamp(vMapUv.y, 0.02, 0.98));
          vec3 blueC = texture2D(uBlueCliffMap, sUv).rgb * 1.14;
          vec3 redC = texture2D(uRedCliffMap, sUv).rgb * 1.14;
          vec3 pitC = texture2D(uDragonCliffMap, sUv).rgb * 1.16;
          vec3 ordC = texture2D(uOrderWallMap, sUv).rgb * 1.16;
          vec3 chaC = texture2D(uChaosWallMap, sUv).rgb * 1.22;
          float wBlue = clamp(1.0 - (vWallZone.x + vWallZone.y + vWallZone.z + vWallZone.w), 0.0, 1.0);
          vec3 skirtCol = blueC * wBlue + redC * vWallZone.w + pitC * vWallZone.z + ordC * vWallZone.x + chaC * vWallZone.y;
          float rimHi = smoothstep(0.76, 0.95, sUv.y);
          skirtCol += vec3(0.06, 0.07, 0.05) * rimHi;
          diffuseColor.rgb = skirtCol;`
            : `#include <map_fragment>
          vec3 rNorm = normalize(vRiftWNorm);
          float rSlope = smoothstep(0.97, 0.68, abs(rNorm.y)) * smoothstep(0.08, 0.42, vRiftWPos.y);
          float rMesaTop = smoothstep(1.65, 2.75, vRiftWPos.y) * (1.0 - rSlope * 0.65);
          ${
            hasDetails
              ? `
          // Wild Rift 8x Ground Micro-Detail Layer (16 px/u -> 128+ px/u crisp hand-painted brushwork, 1-2 taps/px, 0 extra Draw Calls!)
          float rFlat = smoothstep(0.32, 0.02, vRiftWPos.y);
          if (rFlat > 0.01) {
            vec2 detUv = vRiftWPos.xz * 0.16;
            float greenDom = diffuseColor.g - max(diffuseColor.r, diffuseColor.b) * 0.90;
            float grassW = smoothstep(0.018, 0.11, greenDom);
            float blueBaseD = length(vRiftWPos.xz - vec2(-56.0, 56.0));
            float redBaseD = length(vRiftWPos.xz - vec2(56.0, -56.0));
            float baseW = smoothstep(42.0, 30.0, min(blueBaseD, redBaseD));
            float wGrass = grassW * (1.0 - baseW * 0.75);
            float wLane = clamp(1.0 - grassW, 0.0, 1.0) * (1.0 - baseW);
            float wBase = baseW * (1.0 - grassW * 0.25);

            vec3 detAcc = vec3(0.0);
            float detNorm = 0.0001;
            if (wGrass > 0.02) {
              detAcc += texture2D(uGrassDetailMap, detUv).rgb * wGrass;
              detNorm += wGrass;
            }
            if (wLane > 0.02) {
              detAcc += texture2D(uLaneDetailMap, detUv).rgb * wLane;
              detNorm += wLane;
            }
            if (wBase > 0.02) {
              detAcc += texture2D(uBaseDetailMap, detUv * 1.15).rgb * wBase;
              detNorm += wBase;
            }
            vec3 detSample = detAcc / detNorm;

            // Mean-preserving crisp micro-contrast around 0.5 -> sharp grass blades & beveled stone slabs without darkening!
            vec3 sharpened = diffuseColor.rgb * clamp(1.0 + (detSample - vec3(0.50)) * 1.18, 0.58, 1.52);
            // Wild Rift warm sunlit grass & ochre lane tone vitality
            vec3 wrTint = mix(vec3(1.16, 1.12, 0.98), vec3(1.12, 1.24, 0.94), grassW);
            wrTint = mix(wrTint, vec3(1.06, 1.08, 1.10), baseW);
            diffuseColor.rgb = mix(diffuseColor.rgb, sharpened * wrTint, rFlat * 0.92);
          }`
              : ''
          }
          if (rSlope > 0.01 || rMesaTop > 0.01) {
            vec2 rBlend = abs(rNorm.xz);
            rBlend /= max(0.0001, rBlend.x + rBlend.y);
            float uWX = vRiftWPos.z * 0.17;
            float uWZ = vRiftWPos.x * 0.17;
            float vStrat = clamp(vRiftWPos.y / 3.45, 0.02, 0.98);
            float wBlue = clamp(1.0 - (vWallZone.x + vWallZone.y + vWallZone.z + vWallZone.w), 0.0, 1.0);

            if (rSlope > 0.01) {
              vec3 blueC = (texture2D(uBlueCliffMap, vec2(uWX, vStrat)).rgb * rBlend.x
                          + texture2D(uBlueCliffMap, vec2(uWZ, vStrat)).rgb * rBlend.y) * 1.15;
              vec3 redC  = (texture2D(uRedCliffMap, vec2(uWX, vStrat)).rgb * rBlend.x
                          + texture2D(uRedCliffMap, vec2(uWZ, vStrat)).rgb * rBlend.y) * 1.15;
              vec3 pitC  = (texture2D(uDragonCliffMap, vec2(uWX, vStrat)).rgb * rBlend.x
                          + texture2D(uDragonCliffMap, vec2(uWZ, vStrat)).rgb * rBlend.y) * 1.18;
              vec3 ordC  = (texture2D(uOrderWallMap, vec2(uWX, vStrat)).rgb * rBlend.x
                          + texture2D(uOrderWallMap, vec2(uWZ, vStrat)).rgb * rBlend.y) * 1.16;
              vec3 chaC  = (texture2D(uChaosWallMap, vec2(uWX, vStrat)).rgb * rBlend.x
                          + texture2D(uChaosWallMap, vec2(uWZ, vStrat)).rgb * rBlend.y) * 1.22;

              vec3 wallCol = blueC * wBlue + redC * vWallZone.w + pitC * vWallZone.z + ordC * vWallZone.x + chaC * vWallZone.y;
              float crestGlow = smoothstep(2.45, 3.25, vRiftWPos.y) * smoothstep(3.85, 3.25, vRiftWPos.y);
              wallCol += vec3(0.055, 0.062, 0.048) * crestGlow;
              diffuseColor.rgb = mix(diffuseColor.rgb, wallCol, rSlope * 0.94);
            }

            if (rMesaTop > 0.01) {
              // Seamless top-of-wall stone battlement / mossy forest plateau cap (zero blurry minimap cliff smears!)
              vec2 topUv = vec2((vRiftWPos.x + vRiftWPos.z) * 0.11, 0.92);
              vec3 blueTop = texture2D(uBlueCliffMap, topUv).rgb * vec3(0.84, 0.95, 0.86);
              vec3 redTop  = texture2D(uRedCliffMap, topUv).rgb * vec3(0.90, 0.95, 0.80);
              vec3 pitTop  = texture2D(uDragonCliffMap, topUv).rgb * vec3(0.88, 0.96, 0.82);
              vec3 ordTop  = texture2D(uOrderWallMap, vec2(topUv.x, 0.84)).rgb * 1.12;
              vec3 chaTop  = texture2D(uChaosWallMap, vec2(topUv.x, 0.84)).rgb * 1.16;
              vec3 capCol  = blueTop * wBlue + redTop * vWallZone.w + pitTop * vWallZone.z + ordTop * vWallZone.x + chaTop * vWallZone.y;
              float isBaseRoof = clamp(vWallZone.x + vWallZone.y, 0.0, 1.0);
              float capMix = rMesaTop * mix(0.56, 0.68, isBaseRoof);
              diffuseColor.rgb = mix(diffuseColor.rgb, capCol, capMix);
            }
          }`,
        );
    };
  };

  const terrainMat = new THREE.MeshStandardMaterial({
    color: 0xf7f8f4,
    map: fullSrTex,
    vertexColors: true,
    roughness: 0.90,
    metalness: 0.02,
  });
  applyFiveBiomeWallShader(terrainMat, false);

  const sculptedTerrain = new THREE.Mesh(
    hasOfficialMapgeo ? createOfficialMapgeoFloorGeometry() : createSculptedRiftTerrainGeometry(),
    terrainMat,
  );
  sculptedTerrain.castShadow = !hasOfficialMapgeo;
  sculptedTerrain.receiveShadow = true;
  group.add(sculptedTerrain);

  if (!hasOfficialMapgeo) {
    // Procedural offline fallback ONLY: Marching-Squares cliff skirt + faceted rock buttresses + Gromp cave prop
    const { cliffSkirtGeo, toeShadowGeo } = createRiftContourCliffAndShadow();
    const skirtMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: blueJungleCliffTex ?? fullSrTex,
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.04,
    });
    applyFiveBiomeWallShader(skirtMat, true);
    const cliffSkirtMesh = new THREE.Mesh(cliffSkirtGeo, skirtMat);
    cliffSkirtMesh.castShadow = true;
    cliffSkirtMesh.receiveShadow = true;
    group.add(cliffSkirtMesh);

    const toeShadowMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: `
        attribute float aAlpha;
        varying float vAlpha;
        void main() {
          vAlpha = aAlpha;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying float vAlpha;
        void main() {
          gl_FragColor = vec4(0.02, 0.04, 0.06, vAlpha);
        }
      `,
    });
    const toeShadowMesh = new THREE.Mesh(toeShadowGeo, toeShadowMat);
    group.add(toeShadowMesh);

    const buttressGeo = createFacetedCliffCragGeo('buttress');
    const spireGeo = createFacetedCliffCragGeo('spire');

    type CragEntry = { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number; rx: number; rz: number; col: THREE.Color };
    const pitButtresses: CragEntry[] = [];
    const blueButtresses: CragEntry[] = [];
    const redButtresses: CragEntry[] = [];
    const pitSpires: CragEntry[] = [];
    const jungleSpires: CragEntry[] = [];

    const cragStep = 2.75;
    for (let gx = -74; gx <= 74; gx += cragStep) {
      for (let gz = -74; gz <= 74; gz += cragStep) {
        const h1 = Math.sin(gx * 17.13 + gz * 31.71) * 43758.5453;
        const f1 = h1 - Math.floor(h1);
        const h2 = Math.sin(gx * 41.37 - gz * 19.53) * 29143.2719;
        const f2 = h2 - Math.floor(h2);
        const jx = gx + (f1 - 0.5) * 1.75;
        const jz = gz + (f2 - 0.5) * 1.75;

        const sdf = sampleRiftSdf(jx, jz);
        if (sdf > -0.45 || sdf < -2.65) continue;

        const [wOrder, wChaos, wPit, wRedJg] = classifyRiftWallZone(jx, jz);
        if (wOrder > 0.5 || wChaos > 0.5) continue;

        let nearGate = false;
        for (let g = 0; g < RIFT_BASE_GATE_SPOTS.length; g++) {
          if (Math.hypot(jx - RIFT_BASE_GATE_SPOTS[g].pos.x, jz - RIFT_BASE_GATE_SPOTS[g].pos.z) < 6.0) {
            nearGate = true;
            break;
          }
        }
        if (nearGate) continue;

        const distBaron = Math.hypot(jx - BARON_CAMP_POS.x, jz - BARON_CAMP_POS.z);
        const distDragon = Math.hypot(jx - DRAGON_CAMP_POS.x, jz - DRAGON_CAMP_POS.z);
        const isPitRim = distBaron < 15.5 || distDragon < 15.5 || wPit > 0.35;

        const baseScale = isPitRim ? 0.88 + f1 * 0.36 : 0.76 + f1 * 0.38;
        const hScale = isPitRim ? 0.86 + f2 * 0.24 : 0.78 + f2 * 0.22;
        const entry: CragEntry = {
          x: jx,
          y: -0.26,
          z: jz,
          sx: baseScale * (0.86 + f2 * 0.26),
          sy: hScale,
          sz: baseScale * (0.86 + (1 - f2) * 0.26),
          ry: f1 * Math.PI * 2,
          rx: (f2 - 0.5) * 0.12,
          rz: (f1 - 0.5) * 0.12,
          col: new THREE.Color(0xffffff),
        };

        if (distBaron < 15.5) {
          entry.col.setRGB(0.84 + f2 * 0.10, 0.82 + f2 * 0.08, 1.06 + f1 * 0.10);
        } else if (distDragon < 15.5) {
          entry.col.setRGB(1.02 + f2 * 0.08, 1.00 + f2 * 0.06, 0.92 + f1 * 0.06);
        } else if (wRedJg > 0.5) {
          entry.col.setRGB(1.03 + f2 * 0.08, 0.99 + f1 * 0.06, 0.92 + f2 * 0.06);
        } else {
          entry.col.setRGB(0.92 + f2 * 0.08, 0.96 + f1 * 0.08, 1.05 + f2 * 0.08);
        }

        if (isPitRim) {
          if (f2 > 0.68 && sdf < -0.78) pitSpires.push(entry);
          else pitButtresses.push(entry);
        } else if (f2 > 0.78 && sdf < -0.92) {
          jungleSpires.push(entry);
        } else if (wRedJg > 0.5) {
          redButtresses.push(entry);
        } else {
          blueButtresses.push(entry);
        }
      }
    }

    const addCragInst = (geo: THREE.BufferGeometry, tex: THREE.Texture | undefined, list: CragEntry[]) => {
      if (!list.length) return;
      const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: tex,
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.04,
      });
      const inst = new THREE.InstancedMesh(geo, mat, list.length);
      inst.castShadow = true;
      inst.receiveShadow = true;
      list.forEach((c, idx) => {
        dummy.position.set(c.x, c.y, c.z);
        dummy.rotation.set(c.rx, c.ry, c.rz);
        dummy.scale.set(c.sx, c.sy, c.sz);
        dummy.updateMatrix();
        inst.setMatrixAt(idx, dummy.matrix);
        inst.setColorAt(idx, c.col);
      });
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      group.add(inst);
    };

    addCragInst(buttressGeo, dragonCliffTex, pitButtresses);
    addCragInst(spireGeo, dragonCliffTex, pitSpires);
    addCragInst(buttressGeo, blueJungleCliffTex, blueButtresses);
    addCragInst(buttressGeo, redJungleCliffTex, redButtresses);
    addCragInst(spireGeo, blueJungleCliffTex, jungleSpires);

    for (const gp of [
      { u: 0.118, v: 0.432, yaw: 0.35 },
      { u: 0.882, v: 0.568, yaw: -2.78 },
    ]) {
      const cave = worldModelBank.createGrompPropVisual();
      if (cave) {
        const p = uvToRiftWorld(gp.u, gp.v);
        cave.position.set(p.x, -0.05, p.z);
        cave.rotation.y = gp.yaw;
        cave.scale.setScalar(1.22);
        group.add(cave);
      }
    }
  }

  // 3. Exact 1:1 NAV_FLAG_RIVER-Masked Wild Rift Caustics River Water (sparse river-only mesh, zero midlane/base spill!)
  const riverMaskTex = createRiverMaskDataTexture();
  const riverCausticsTex = !isInline ? loadMapTex('./assets/world/map/sr_river_caustics.webp') : undefined;
  const riverMat = createMaskedRiverShaderMaterial(riverMaskTex, riverCausticsTex);
  animatedShaders.push(riverMat);
  const riverMesh = new THREE.Mesh(createMaskedRiverGeometry(), riverMat);
  riverMesh.position.y = 0.022;
  group.add(riverMesh);

  // 4. All 4 Official Riot 3D Summoner's Rift Base Energy Gates (2 Blue Order + 2 Red Chaos)
  RIFT_BASE_GATE_SPOTS.forEach((gate, gateIdx) => {
    const gateMesh = createBaseEnergyGateVisual(gate.team, gateIdx, gate.span, isInline, animatedShaders);
    gateMesh.position.set(gate.pos.x, 0, gate.pos.z);
    gateMesh.rotation.y = gate.yaw;
    group.add(gateMesh);
  });

  // 4.2 Official Riot 3D Base Victory Banners (banner_order.glb / banner_chaos.glb) on painted Base Banner sockets!
  const bannerSpecs: { team: 'blue' | 'red'; u: number; v: number; yaw: number }[] = [
    { team: 'blue', u: 0.142, v: 0.732, yaw: Math.PI * 0.25 },
    { team: 'blue', u: 0.258, v: 0.850, yaw: Math.PI * 0.25 },
    { team: 'red', u: 0.745, v: 0.128, yaw: -Math.PI * 0.75 },
    { team: 'red', u: 0.856, v: 0.242, yaw: -Math.PI * 0.75 },
  ];
  for (const bs of bannerSpecs) {
    const banner = worldModelBank.createBaseBannerVisual(bs.team);
    if (banner) {
      const p = uvToRiftWorld(bs.u, bs.v);
      banner.position.set(p.x, 0.02, p.z);
      banner.rotation.y = bs.yaw;
      group.add(banner);
    }
  }

  // 4.5 Official Riot Ground Rune Sigils for Baron Pit, Dragon Pit, and All 4 Blue/Red Buff Alcoves!
  const addGroundSigil = (
    pos: THREE.Vector3,
    size: number,
    color: number,
    texPath: string,
    opacity: number,
    spin = false,
  ) => {
    const tex = vfxTextureBank.get(texPath);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshBasicMaterial({
        color,
        map: tex ?? undefined,
        side: THREE.DoubleSide,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(pos.x, 0.045, pos.z);
    group.add(mesh);
    if (spin) animatedRings.push(mesh);
  };

  const baronCamp = RIFT_JUNGLE_CAMPS.find((c) => c.id === 'baron');
  const dragonCamp = RIFT_JUNGLE_CAMPS.find((c) => c.id === 'dragon');
  if (baronCamp) {
    addGroundSigil(baronCamp.pos, 9.6, 0xc084fc, './assets/vfx/indicators/baron_spawn_wave.webp', 0.56, true);
    addGroundSigil(baronCamp.pos, 8.2, 0xa855f7, './assets/vfx/indicators/dragon_pit_sigil.webp', 0.36, true);
  }
  if (dragonCamp) {
    addGroundSigil(dragonCamp.pos, 8.6, 0xf97316, './assets/vfx/indicators/dragon_pit_sigil.webp', 0.48, true);
  }
  for (const camp of RIFT_JUNGLE_CAMPS) {
    if (camp.kind === 'blue') {
      addGroundSigil(camp.pos, 5.4, 0x60a5fa, './assets/vfx/indicators/buff_blue_ground.webp', 0.56, true);
    } else if (camp.kind === 'red') {
      addGroundSigil(camp.pos, 5.4, 0xfb923c, './assets/vfx/indicators/buff_red_ground.webp', 0.56, true);
    }
  }

  // 5. Layer 3 — Procedural Pine Canopies (ONLY in offline fallback; official Map11 base.mapgeo already has all official 3D pines!)
  if (!hasOfficialMapgeo) {
    const canopyTex = !isInline ? loadMapTex('./assets/world/map/sr_foliage_canopy.webp') : undefined;
    const canopyGeo = createLayeredPineCanopyGeo();
    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: canopyTex,
      vertexColors: true,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.88,
      metalness: 0.02,
      emissive: 0x0b1f0e,
      emissiveIntensity: 0.22,
    });

    const canopyList: [number, number, number, number, number][] = [];
    const stepTree = 3.55;
    for (let gx = -76; gx <= 76; gx += stepTree) {
      for (let gz = -76; gz <= 76; gz += stepTree) {
        const hash = Math.sin(gx * 12.9898 + gz * 78.233) * 43758.5453;
        const frac = hash - Math.floor(hash);
        const jx = gx + (frac - 0.5) * 1.8;
        const jz = gz + (((frac * 17.3) % 1) - 0.5) * 1.8;

        const sdf = sampleRiftSdf(jx, jz);
        if (sdf > -0.68) continue;

        const fl = getNavFlagsAtWorld(jx, jz);
        if ((fl & (NAV_FLAG_BASE_BLUE | NAV_FLAG_BASE_RED)) !== 0) continue;
        if (Math.hypot(jx - RIFT_NEXUS_POS.blue.x, jz - RIFT_NEXUS_POS.blue.z) < 42.5) continue;
        if (Math.hypot(jx - RIFT_NEXUS_POS.red.x, jz - RIFT_NEXUS_POS.red.z) < 42.5) continue;

        if (baronCamp && Math.hypot(jx - baronCamp.pos.x, jz - baronCamp.pos.z) < 10.8) continue;
        if (dragonCamp && Math.hypot(jx - dragonCamp.pos.x, jz - dragonCamp.pos.z) < 10.8) continue;

        const elev = evaluateRiftElevation(jx, jz);
        const scale = 0.68 + ((frac * 7.1) % 0.36);
        const rotY = frac * Math.PI * 2;
        canopyList.push([jx, Math.max(2.6, elev - 0.14), jz, scale, rotY]);
      }
    }

    for (let s = 0; s < 22; s++) {
      const t = 0.02 + (s / 21) * 0.96;
      const sc = 1.45 + (s % 3) * 0.18;
      const pW = uvToRiftWorld(-0.025, t);
      const pE = uvToRiftWorld(1.025, t);
      const pN = uvToRiftWorld(t, -0.025);
      const pS = uvToRiftWorld(t, 1.025);
      canopyList.push([pW.x, 1.5, pW.z, sc, s * 0.85]);
      canopyList.push([pE.x, 1.5, pE.z, sc, s * 1.15]);
      canopyList.push([pN.x, 1.5, pN.z, sc, s * 1.45]);
      canopyList.push([pS.x, 1.5, pS.z, sc, s * 1.75]);

      if (s % 2 === 0) {
        const pW2 = uvToRiftWorld(-0.065, t);
        const pE2 = uvToRiftWorld(1.065, t);
        const pN2 = uvToRiftWorld(t, -0.065);
        const pS2 = uvToRiftWorld(t, 1.065);
        canopyList.push([pW2.x, 0.7, pW2.z, sc * 1.2, s * 1.2]);
        canopyList.push([pE2.x, 0.7, pE2.z, sc * 1.2, s * 1.5]);
        canopyList.push([pN2.x, 0.7, pN2.z, sc * 1.2, s * 1.8]);
        canopyList.push([pS2.x, 0.7, pS2.z, sc * 1.2, s * 2.1]);
      }
    }

    const canopyInst = new THREE.InstancedMesh(canopyGeo, canopyMat, Math.max(1, canopyList.length));
    canopyInst.receiveShadow = true;
    const fCols = [new THREE.Color(0xdaf0cd), new THREE.Color(0xbce0b4), new THREE.Color(0xcce7bb)];
    canopyList.forEach(([x, y, z, sc, ry], idx) => {
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, ry, 0);
      dummy.scale.set(sc, sc * 0.92, sc);
      dummy.updateMatrix();
      canopyInst.setMatrixAt(idx, dummy.matrix);
      canopyInst.setColorAt(idx, fCols[idx % fCols.length]);
    });
    canopyInst.instanceMatrix.needsUpdate = true;
    if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
    group.add(canopyInst);
  }

  // 6. All 877 Official Riot Map11 Brush Tufts across 37 Stealth Patches (1:1 base.mapgeo VertexDeform_inst!)
  //    Zero fake padInst circles — every tuft seats pixel-exact over the baked brush shadow with GPU wind sway!
  const riverBrushTex = !isInline ? loadMapTex('./assets/world/map/sr_brush_river_reed.webp') : undefined;
  const lushBrushGeo = createCrossedFoliageCardGeo(2.05, 1.56, 0.16);
  const brushWindUniform = { value: 0 };
  const attachBrushWind = (mat: THREE.MeshStandardMaterial) => {
    mat.customProgramCacheKey = () => 'v250_brush_wind';
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uBrushTime = brushWindUniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uBrushTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          #ifdef USE_INSTANCING
            float bwPhase = instanceMatrix[3].x * 0.42 + instanceMatrix[3].z * 0.37;
            float bwTip = clamp(transformed.y * 0.85, 0.0, 1.35);
            transformed.x += sin(uBrushTime * 2.1 + bwPhase) * 0.075 * bwTip;
            transformed.z += cos(uBrushTime * 1.7 + bwPhase * 1.15) * 0.06 * bwTip;
          #endif`,
        );
    };
  };

  const clusterIsRiver = RIFT_OFFICIAL_BRUSH_CLUSTERS.map(
    (cl) => (getNavFlagsAtWorld(cl.x, cl.z) & NAV_FLAG_RIVER) !== 0,
  );
  let totalLandTufts = 0;
  let totalRiverTufts = 0;
  for (let i = 0; i < RIFT_OFFICIAL_BRUSH_TUFTS.length; i++) {
    const cid = RIFT_OFFICIAL_BRUSH_TUFTS[i][4];
    if (clusterIsRiver[cid]) totalRiverTufts++;
    else totalLandTufts++;
  }

  const landBrushMat = makeMat(0xffffff, {
    map: brushTex,
    alphaTest: brushTex ? 0.34 : 0,
    side: THREE.DoubleSide,
    roughness: 0.84,
    metalness: 0.02,
    emissive: 0x26521b,
    emissiveIntensity: 0.38,
  });
  attachBrushWind(landBrushMat);
  const brushInst = new THREE.InstancedMesh(lushBrushGeo, landBrushMat, Math.max(1, totalLandTufts));
  brushInst.receiveShadow = true;

  let riverBrushInst: THREE.InstancedMesh | null = null;
  if (totalRiverTufts > 0) {
    const riverBrushMat = makeMat(0xffffff, {
      map: riverBrushTex ?? brushTex,
      alphaTest: 0.34,
      side: THREE.DoubleSide,
      roughness: 0.84,
      metalness: 0.02,
      emissive: 0x205446,
      emissiveIntensity: 0.4,
    });
    attachBrushWind(riverBrushMat);
    riverBrushInst = new THREE.InstancedMesh(lushBrushGeo, riverBrushMat, totalRiverTufts);
    riverBrushInst.receiveShadow = true;
  }

  const bLandCols = [new THREE.Color(0xf6ffcf), new THREE.Color(0xe0faaa), new THREE.Color(0xecffbe)];
  const bRiverCols = [new THREE.Color(0xebfff7), new THREE.Color(0xd2f8eb), new THREE.Color(0xe0fff3)];
  const clusterBlades: BrushBladeInstance[][] = RIFT_OFFICIAL_BRUSH_CLUSTERS.map(() => []);
  let bLandIdx = 0;
  let bRiverIdx = 0;

  for (let i = 0; i < RIFT_OFFICIAL_BRUSH_TUFTS.length; i++) {
    const [tx, tz, tyaw, tsc, cid] = RIFT_OFFICIAL_BRUSH_TUFTS[i];
    const isRiv = Boolean(clusterIsRiver[cid]);
    const pos = new THREE.Vector3(tx, 0.02, tz);
    const scale = new THREE.Vector3(
      tsc * (0.96 + (i % 3) * 0.07),
      tsc * (isRiv ? 1.02 : 0.94) + (i % 4) * 0.04,
      tsc * (0.96 + ((i + 1) % 3) * 0.07),
    );
    const rotY = tyaw + ((i * 1.13) % (Math.PI * 2));
    const baseRotZ = ((i % 5) - 2) * 0.028;
    const baseRotX = (((i + 2) % 5) - 2) * 0.028;
    dummy.position.copy(pos);
    dummy.rotation.set(baseRotX, rotY, baseRotZ);
    dummy.scale.copy(scale);
    dummy.updateMatrix();
    if (isRiv && riverBrushInst) {
      riverBrushInst.setMatrixAt(bRiverIdx, dummy.matrix);
      riverBrushInst.setColorAt(bRiverIdx, bRiverCols[i % 3]);
      clusterBlades[cid]?.push({ index: bRiverIdx, pos, scale, rotY, baseRotZ, baseRotX });
      bRiverIdx++;
    } else {
      brushInst.setMatrixAt(bLandIdx, dummy.matrix);
      brushInst.setColorAt(bLandIdx, bLandCols[i % 3]);
      clusterBlades[cid]?.push({ index: bLandIdx, pos, scale, rotY, baseRotZ, baseRotX });
      bLandIdx++;
    }
  }

  RIFT_OFFICIAL_BRUSH_CLUSTERS.forEach((cl, cIdx) => {
    brushClusters.push({
      worldPos: new THREE.Vector3(cl.x, 0, cl.z),
      radius: cl.radius,
      blades: clusterBlades[cIdx] ?? [],
      phaseOffset: cIdx * 0.85,
      rustle: 0,
      isRiver: clusterIsRiver[cIdx],
    });
  });

  brushInst.instanceMatrix.needsUpdate = true;
  if (brushInst.instanceColor) brushInst.instanceColor.needsUpdate = true;
  group.add(brushInst);
  if (riverBrushInst) {
    riverBrushInst.instanceMatrix.needsUpdate = true;
    if (riverBrushInst.instanceColor) riverBrushInst.instanceColor.needsUpdate = true;
    group.add(riverBrushInst);
  }

  // 6.4 Wild Rift Roadside Hand-Painted Wildflower Clusters (1 InstancedMesh draw call along grassy margins!)
  const flowerTex = !isInline ? loadMapTex('./assets/world/map/sr_wildflower_decal.webp') : undefined;
  if (flowerTex) {
    const flowerSpots: [number, number, number, number][] = [];
    for (let gx = -64; gx <= 64; gx += 7.5) {
      for (let gz = -64; gz <= 64; gz += 7.5) {
        const h1 = Math.sin(gx * 19.31 + gz * 43.17) * 43758.5453;
        const f1 = h1 - Math.floor(h1);
        const h2 = Math.cos(gx * 37.13 - gz * 23.71) * 21743.1923;
        const f2 = h2 - Math.floor(h2);
        const fx = gx + (f1 - 0.5) * 4.5;
        const fz = gz + (f2 - 0.5) * 4.5;
        const sdf = sampleRiftSdf(fx, fz);
        if (sdf < 0.55 || sdf > 2.35) continue;
        const fl = getNavFlagsAtWorld(fx, fz);
        if ((fl & (NAV_FLAG_RIVER | NAV_FLAG_BASE_BLUE | NAV_FLAG_BASE_RED)) !== 0) continue;
        if (Math.hypot(fx - RIFT_NEXUS_POS.blue.x, fz - RIFT_NEXUS_POS.blue.z) < 42) continue;
        if (Math.hypot(fx - RIFT_NEXUS_POS.red.x, fz - RIFT_NEXUS_POS.red.z) < 42) continue;
        if (f1 > 0.58) continue;
        flowerSpots.push([fx, fz, 1.45 + f2 * 0.9, f1 * Math.PI * 2]);
      }
    }
    if (flowerSpots.length > 0) {
      const fGeo = new THREE.PlaneGeometry(1, 1);
      fGeo.rotateX(-Math.PI / 2);
      const fMat = new THREE.MeshBasicMaterial({
        map: flowerTex,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      });
      const flowerInst = new THREE.InstancedMesh(fGeo, fMat, flowerSpots.length);
      flowerSpots.forEach(([fx, fz, sc, ry], idx) => {
        dummy.position.set(fx, 0.032, fz);
        dummy.rotation.set(0, ry, 0);
        dummy.scale.set(sc, 1, sc);
        dummy.updateMatrix();
        flowerInst.setMatrixAt(idx, dummy.matrix);
      });
      flowerInst.instanceMatrix.needsUpdate = true;
      group.add(flowerInst);
    }
  }

  // 6.6 Wild Rift Stone Torch Braziers along Mid/Top/Bot walls & jungle crossroads (warm orange glow, 0 point lights!)
  const brazierCandidates: [number, number][] = [
    // Midlane iconic flanking braziers (matches Wild Rift 下载_(37)!)
    [0.448, 0.452], [0.552, 0.548],
    [0.412, 0.505], [0.588, 0.495],
    [0.375, 0.562], [0.438, 0.625],
    [0.562, 0.375], [0.625, 0.438],
    [0.305, 0.652], [0.348, 0.695],
    [0.652, 0.305], [0.695, 0.348],
    // Bot & Top lane roadside wall braziers (matches Wild Rift 下载_(39) & 下载_(40)!)
    [0.500, 0.935], [0.680, 0.935], [0.935, 0.680], [0.935, 0.500],
    [0.065, 0.500], [0.065, 0.320], [0.320, 0.065], [0.500, 0.065],
    // Jungle landmark braziers near Blue/Red entrances & river shoulders (matches Wild Rift 下载_(38)!)
    [0.268, 0.495], [0.315, 0.565], [0.732, 0.505], [0.685, 0.435],
    [0.485, 0.745], [0.515, 0.255],
  ];
    const brazierCoords: THREE.Vector3[] = [];
  for (const [u, v] of brazierCandidates) {
    const p = uvToRiftWorld(u, v);
    const sdf = sampleRiftSdf(p.x, p.z);
    if (hasOfficialMapgeo ? sdf > 0.35 && sdf < 4.5 : sdf > -2.6 && sdf < 4.5) {
      brazierCoords.push(p);
    }
  }
  if (hasOfficialMapgeo) {
    // Riot's official Map11 base.mapgeo already includes sculpted stone brazier pedestals & carved fire bowls!
    // Add warm Wild Rift flickering flames & subtle orange glow halos right inside the 4 iconic midlane bowls (zero fake blocks!).
    const officialMidBowls: [number, number, number][] = [
      [-11.15, 1.85, -1.95],
      [-0.75, 1.88, -9.85],
      [10.75, 1.88, 1.35],
      [0.45, 1.85, 10.05],
    ];
    const flameTex = !isInline ? loadMapTex('./assets/vfx/map/torch_flame.webp') : undefined;
    const flameGeo = createCrossedFoliageCardGeo(1.18, 1.48, 0.08);
    const flameMat = new THREE.MeshBasicMaterial({
      color: 0xffd074,
      map: flameTex,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const glowTex = vfxTextureBank.get('./assets/vfx/common/glow.webp');
    const warmHaloGeo = new THREE.PlaneGeometry(5.8, 5.8);
    warmHaloGeo.rotateX(-Math.PI / 2);
    const warmHaloMat = new THREE.MeshBasicMaterial({
      color: 0xff9428,
      map: glowTex ?? undefined,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const haloInst = new THREE.InstancedMesh(warmHaloGeo, warmHaloMat, officialMidBowls.length);
    officialMidBowls.forEach(([bx, by, bz], idx) => {
      dummy.position.set(bx, 0.06, bz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      haloInst.setMatrixAt(idx, dummy.matrix);

      const flame = new THREE.Mesh(flameGeo, flameMat);
      flame.position.set(bx, by, bz);
      flame.rotation.y = idx * 1.1;
      group.add(flame);
      poroNodes.push({ obj: flame, baseY: by, phase: idx * 1.7 });
    });
    haloInst.instanceMatrix.needsUpdate = true;
    group.add(haloInst);
  } else if (brazierCoords.length > 0) {
    const pedGeo = new THREE.CylinderGeometry(0.52, 0.70, 1.28, 6);
    pedGeo.translate(0, 0.64, 0);
    const pedMat = makeMat(0x8a9298, {
      map: orderWallFacadeTex,
      roughness: 0.78,
      metalness: 0.16,
    });
    const pedInst = new THREE.InstancedMesh(pedGeo, pedMat, brazierCoords.length);
    pedInst.castShadow = true;
    pedInst.receiveShadow = true;

    const bowlGeo = new THREE.CylinderGeometry(0.66, 0.42, 0.38, 6);
    bowlGeo.translate(0, 1.38, 0);
    const bowlMat = makeMat(0x614c3d, {
      roughness: 0.45,
      metalness: 0.55,
      emissive: 0x8f3408,
      emissiveIntensity: 0.72,
    });
    const bowlInst = new THREE.InstancedMesh(bowlGeo, bowlMat, brazierCoords.length);

    const flameTex = !isInline ? loadMapTex('./assets/vfx/map/torch_flame.webp') : undefined;
    const flameGeo = createCrossedFoliageCardGeo(1.25, 1.55, 0.08);
    const flameMat = new THREE.MeshBasicMaterial({
      color: 0xffd074,
      map: flameTex,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const glowTex = vfxTextureBank.get('./assets/vfx/common/glow.webp');
    const warmHaloGeo = new THREE.PlaneGeometry(6.4, 6.4);
    warmHaloGeo.rotateX(-Math.PI / 2);
    const warmHaloMat = new THREE.MeshBasicMaterial({
      color: 0xff9428,
      map: glowTex ?? undefined,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const haloInst = new THREE.InstancedMesh(warmHaloGeo, warmHaloMat, brazierCoords.length);

    brazierCoords.forEach((p, idx) => {
      const baseY = Math.min(1.6, Math.max(0, evaluateRiftElevation(p.x, p.z) * 0.52));
      dummy.position.set(p.x, baseY, p.z);
      dummy.rotation.set(0, idx * 0.8, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pedInst.setMatrixAt(idx, dummy.matrix);
      bowlInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x, baseY + 0.06, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      haloInst.setMatrixAt(idx, dummy.matrix);

      const flame = new THREE.Mesh(flameGeo, flameMat);
      flame.position.set(p.x, baseY + 1.28, p.z);
      flame.rotation.y = idx * 1.1;
      group.add(flame);
      poroNodes.push({ obj: flame, baseY: baseY + 1.28, phase: idx * 1.7 });
    });
    pedInst.instanceMatrix.needsUpdate = true;
    bowlInst.instanceMatrix.needsUpdate = true;
    haloInst.instanceMatrix.needsUpdate = true;
    group.add(pedInst, bowlInst, haloInst);
  }

  // 7. v2.8.0 D2: Symmetric 1:1 Zero-NPC Wild Rift Blue & Red Fountain Shrines (matching IMG_9464.PNG)
  const blueFountain = createWildRiftFountainShrine(RIFT_FOUNTAINS.blue, 'blue', animatedShaders, poroNodes, isInline);
  const redFountain = createWildRiftFountainShrine(RIFT_FOUNTAINS.red, 'red', animatedShaders, poroNodes, isInline);
  group.add(blueFountain.group, redFountain.group);
  animatedRings.push(blueFountain.ring, redFountain.ring);

  return buildMapHandle(
    group,
    animatedShaders,
    animatedRings,
    poroNodes,
    brushClusters,
    brushInst,
    false,
    [],
    riverBrushInst,
    brushWindUniform,
  );
}

function buildMapHandle(
  root: THREE.Group,
  animatedShaders: THREE.ShaderMaterial[],
  animatedRings: THREE.Mesh[],
  poroNodes: { obj: THREE.Object3D; baseY: number; phase: number; spin?: number }[],
  brushClusters: BrushCluster[],
  brushInst: THREE.InstancedMesh,
  isAram: boolean,
  aramRelicOrbs: THREE.Object3D[] = [],
  riverBrushInst: THREE.InstancedMesh | null = null,
  brushWindUniform?: { value: number },
): BuiltBattlefieldMap {
  const dummy = new THREE.Object3D();
  let elapsed = 0;
  let brushTick = 0;

  return {
    root,
    isCustomGlb: false,
    setAramRelicActive: (index: number, active: boolean) => {
      const orb = aramRelicOrbs[index];
      if (orb) orb.visible = active;
    },
    update: (dt: number, heroPositions: THREE.Vector3[]) => {
      elapsed += dt;
      if (brushWindUniform) {
        brushWindUniform.value = elapsed;
      }
      for (const sh of animatedShaders) {
        sh.uniforms.uTime.value = elapsed;
      }
      for (const ring of animatedRings) {
        const pulse = 0.96 + Math.sin(elapsed * 2.6) * 0.04;
        ring.scale.setScalar(pulse);
      }
      for (const p of poroNodes) {
        p.obj.position.y = p.baseY + Math.abs(Math.sin(elapsed * 2.8 + p.phase)) * 0.12;
        if (p.spin) {
          p.obj.rotation.y += dt * p.spin;
        } else if (aramRelicOrbs.includes(p.obj)) {
          p.obj.rotation.y += dt * 1.4;
        }
      }

      brushTick += dt;
      if (brushTick >= 0.045) {
        const stepDt = brushTick;
        brushTick = 0;
        const occupiedClusters = new Set<number>();
        for (let h = 0; h < heroPositions.length; h++) {
          const cid = isAram ? getAramBrushIndex(heroPositions[h]) : getRiftBrushIndex(heroPositions[h]);
          if (cid >= 0) occupiedClusters.add(cid);
        }

        let touchedLand = false;
        let touchedRiver = false;
        for (let cIdx = 0; cIdx < brushClusters.length; cIdx++) {
          const cluster = brushClusters[cIdx];
          const occupied = occupiedClusters.has(cIdx);
          const wasActive = cluster.rustle > 0.008;
          // For Rift (GPU wind shader active), only update CPU matrices for actively rustled or settling clusters!
          if (!isAram && brushWindUniform && !occupied && !wasActive) continue;

          const targetRustle = occupied ? 1 : 0;
          cluster.rustle += (targetRustle - cluster.rustle) * Math.min(1, stepDt * 8);
          if (cluster.rustle < 0.008 && !occupied) cluster.rustle = 0;

          const amp = (isAram || !brushWindUniform ? 0.045 : 0) + cluster.rustle * 0.19;
          const freq = 2.0 + cluster.rustle * 5.5;
          const targetInst = cluster.isRiver && riverBrushInst ? riverBrushInst : brushInst;
          if (cluster.isRiver && riverBrushInst) touchedRiver = true;
          else touchedLand = true;

          for (let i = 0; i < cluster.blades.length; i++) {
            const b = cluster.blades[i];
            dummy.position.copy(b.pos);
            dummy.rotation.set(
              b.baseRotX + Math.cos(elapsed * (freq * 0.8) + i * 0.4) * (amp * 0.65),
              b.rotY,
              b.baseRotZ + Math.sin(elapsed * freq + cluster.phaseOffset + i * 0.55) * amp,
            );
            dummy.scale.copy(b.scale);
            dummy.updateMatrix();
            targetInst.setMatrixAt(b.index, dummy.matrix);
          }
        }
        if (touchedLand) brushInst.instanceMatrix.needsUpdate = true;
        if (touchedRiver && riverBrushInst) riverBrushInst.instanceMatrix.needsUpdate = true;
      }
    },
    isInsideBrush: (pos: THREE.Vector3): boolean => {
      return isAram ? getAramBrushIndex(pos) >= 0 : getRiftBrushIndex(pos) >= 0;
    },
  };
}
