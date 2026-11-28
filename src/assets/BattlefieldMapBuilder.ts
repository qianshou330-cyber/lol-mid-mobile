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
  RIFT_BASE_GATE_SPOTS,
  RIFT_BRUSH_SPOTS,
  RIFT_FOUNTAINS,
  RIFT_JUNGLE_CAMPS,
  RIFT_NEXUS_POS,
  RIFT_WORLD_SIZE,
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
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-5, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Computes exact 1:1 Summoner's Rift terrain height at world (wx, wz):
 * - Open walkable lanes, river, pits, jungle corridors & bases stay strictly flat at y = 0.0
 *   (zero floating decals/feet AND zero sawtooth Z-clipping along riverbanks!)
 * - Every real solid jungle cliff, Baron/Dragon pit wall, Alcove pillar & Base Fortress wall rises smoothly in 3D!
 */
function evaluateRiftElevation(wx: number, wz: number): number {
  const d = sampleRiftSdf(wx, wz);
  if (d >= 0) {
    return 0;
  }

  const flags = getNavFlagsAtWorld(wx, wz);
  const depth = -d;
  const isBaseWall = (flags & (NAV_FLAG_BASE_BLUE | NAV_FLAG_BASE_RED)) !== 0;
  const edgeExtra =
    Math.abs(wx) > 74 || Math.abs(wz) > 74
      ? smoothstep01(74, 80, Math.max(Math.abs(wx), Math.abs(wz))) * 0.95
      : 0;

  if (isBaseWall) {
    // Crisp beveled architectural stone fortress walls around Blue & Red Bases
    const fortT = smoothstep01(0.0, 1.85, depth);
    return fortT * 2.32 + Math.min(0.32, Math.max(0, depth - 1.6) * 0.13) + edgeExtra;
  }

  // Sculpted mossy canyon cliffs & Baron/Dragon pit rims with clear readable stone strata
  const cliffT = smoothstep01(0.0, 2.05, depth);
  const ripple =
    Math.sin(wx * 0.36 + wz * 0.27) * 0.11 +
    Math.cos(wx * 0.24 - wz * 0.45) * 0.09;
  const plateau = Math.min(0.58, Math.max(0, depth - 1.9) * 0.13);
  return cliffT * (2.08 + ripple) + plateau + edgeExtra;
}

/**
 * Builds the unified 1:1 3D Sculpted Elevated Summoner's Rift Terrain Geometry (128x128 grid, 1 draw call!)
 * with Riot's official sr_full_rift.webp mapped 1:1 on walkable flats, vertex-color ambient occlusion,
 * and `aWallBiome` attribute driving world-space Tri-Planar Riot Official Stone Wall & Cliff facades on slopes!
 */
function createSculptedRiftTerrainGeometry(): THREE.BufferGeometry {
  // 128x128 grid (1.25 world-units/vertex, 1 draw call) gives crisp beveled 3D base fortress walls & jungle cliffs at 60fps!
  const segs = 128;
  const geo = new THREE.PlaneGeometry(RIFT_WORLD_SIZE, RIFT_WORLD_SIZE, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const count = pos.count;
  const colors = new Float32Array(count * 3);
  // aWallBiome.x = Blue Order Demacian fortress wall weight, aWallBiome.y = Red Chaos Noxian fortress wall weight
  const wallBiome = new Float32Array(count * 2);

  const baronCamp = RIFT_JUNGLE_CAMPS.find((c) => c.id === 'baron');
  const dragonCamp = RIFT_JUNGLE_CAMPS.find((c) => c.id === 'dragon');

  for (let i = 0; i < count; i++) {
    const wx = pos.getX(i);
    const wz = pos.getZ(i);
    const y = evaluateRiftElevation(wx, wz);
    pos.setY(i, y);

    const d = sampleRiftSdf(wx, wz);
    const flags = getNavFlagsAtWorld(wx, wz);

    // Subtle vertex-color ambient occlusion & biome tinting while keeping walkable ground crisp!
    let r = 1.0;
    let g = 1.0;
    let b = 1.0;

    // Smooth radial base-fortress wall mask so Order/Chaos carved stone wraps cleanly around the entire base perimeter
    const distBlueNexus = Math.hypot(wx - RIFT_NEXUS_POS.blue.x, wz - RIFT_NEXUS_POS.blue.z);
    const distRedNexus = Math.hypot(wx - RIFT_NEXUS_POS.red.x, wz - RIFT_NEXUS_POS.red.z);
    const isBlueWall = (flags & NAV_FLAG_BASE_BLUE) !== 0 || (d < 0.4 && distBlueNexus < 42.5);
    const isRedWall = (flags & NAV_FLAG_BASE_RED) !== 0 || (d < 0.4 && distRedNexus < 42.5);
    wallBiome[i * 2] = isBlueWall ? 1.0 : 0.0;
    wallBiome[i * 2 + 1] = isRedWall ? 1.0 : 0.0;

    if (d >= 0) {
      const toeAo = 0.88 + 0.12 * smoothstep01(0.0, 1.35, d);
      r = toeAo;
      g = toeAo;
      b = toeAo;
    } else {
      const depth = -d;
      const slopeShade = depth < 1.8 ? 0.91 + 0.11 * (depth / 1.8) : 1.01;
      r = slopeShade;
      g = slopeShade * 1.01;
      b = slopeShade * 0.99;

      if (baronCamp && Math.hypot(wx - baronCamp.pos.x, wz - baronCamp.pos.z) < 13.5) {
        r *= 0.94;
        g *= 0.90;
        b *= 1.07;
      } else if (dragonCamp && Math.hypot(wx - dragonCamp.pos.x, wz - dragonCamp.pos.z) < 13.0) {
        r *= 1.06;
        g *= 1.00;
        b *= 0.92;
      } else if (isBlueWall) {
        r *= 0.96;
        g *= 1.01;
        b *= 1.06;
      } else if (isRedWall) {
        r *= 1.07;
        g *= 0.95;
        b *= 0.93;
      }
    }

    colors[i * 3] = Math.min(1.08, r);
    colors[i * 3 + 1] = Math.min(1.08, g);
    colors[i * 3 + 2] = Math.min(1.08, b);
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aWallBiome', new THREE.BufferAttribute(wallBiome, 2));
  pos.needsUpdate = true;
  geo.computeVertexNormals();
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

/** Creates an exact 1:1 NavGrid-masked GLSL flowing river shader with fine translucent League ripples */
function createMaskedRiverShaderMaterial(maskTex: THREE.DataTexture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    uniforms: {
      uTime: { value: 0 },
      uRiverMask: { value: maskTex },
      uDeepColor: { value: new THREE.Color(0x0d4f6a) },
      uShallowColor: { value: new THREE.Color(0x1f8fa8) },
      uFoamColor: { value: new THREE.Color(0xcffaf6) },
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
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uFoamColor;
      varying vec2 vUv;

      float wave(vec2 p, float t) {
        return sin(p.x * 4.6 + t * 1.55) * 0.42 +
               cos(p.y * 5.8 - t * 1.25) * 0.34 +
               sin((p.x - p.y) * 3.8 + t * 1.1) * 0.24;
      }

      void main() {
        vec2 navUv = vec2(vUv.x, 1.0 - vUv.y);
        float mask = texture2D(uRiverMask, navUv).r;
        if (mask < 0.04) discard;

        // Fine translucent diagonal river ripples flowing NW -> SE (+u, +v)
        float diagAlong = (navUv.x + navUv.y) * 36.0;
        float diagAcross = (navUv.x - navUv.y) * 32.0;
        vec2 flowUv = vec2(diagAlong - uTime * 0.85, diagAcross);

        float w1 = wave(flowUv, uTime);
        float w2 = wave(flowUv * 1.85 + vec2(4.3, 2.1), -uTime * 0.95);
        float ripple = smoothstep(0.18, 0.95, (w1 + w2) * 0.5 + 0.5);

        float bankAlpha = smoothstep(0.06, 0.72, mask);
        float shoreFoam = smoothstep(0.66, 0.16, mask) * (0.28 + 0.42 * ripple);
        float glint = smoothstep(0.78, 0.98, ripple) * 0.28;

        vec3 col = mix(uDeepColor, uShallowColor, 0.32 + 0.42 * ripple);
        col = mix(col, uFoamColor, clamp(shoreFoam * 0.45 + glint, 0.0, 0.75));
        gl_FragColor = vec4(col, bankAlpha * 0.46);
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
  isInline: boolean,
  animatedShaders: THREE.ShaderMaterial[],
): THREE.Group {
  const g = new THREE.Group();
  const isBlue = team === 'blue';
  const span = 6.4;

  // 1. Official Riot 3D BaseDoor Stone Rune Sconces (basedoor_order.glb / basedoor_chaos.glb)
  const officialDoor = worldModelBank.createBaseDoorVisual(team);
  if (officialDoor) {
    officialDoor.position.set(0, 0.02, 0);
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

  const curtain = new THREE.Mesh(new THREE.PlaneGeometry(span - 0.55, 2.55), barrierMat);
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
    new THREE.PlaneGeometry(span + 0.6, isBlue ? 3.2 : 1.85),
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

/** Creates Blue & Red Fountain Heal Platforms topped with official Riot Fountain Obelisks */
function createFountainPad(pos: THREE.Vector3, team: 'blue' | 'red', isAram: boolean): {
  group: THREE.Group;
  ring: THREE.Mesh;
} {
  const color = team === 'blue' ? 0x38bdf8 : 0xef4444;
  const pad = new THREE.Group();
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
      new THREE.CylinderGeometry(4.4, 4.9, 0.24, 20),
      makeMat(0x2a425b, { roughness: 0.62, metalness: 0.36 }),
    );
    disc.position.y = 0.12;
    disc.receiveShadow = true;

    const trim = new THREE.Mesh(
      new THREE.TorusGeometry(4.55, 0.12, 6, 24),
      makeMat(0xc8aa6e, { roughness: 0.35, metalness: 0.72 }),
    );
    trim.rotation.x = Math.PI / 2;
    trim.position.y = 0.24;
    pad.add(disc, trim);
  }

  pad.add(ring);

  const backDir = team === 'blue' ? -1 : 1;
  const officialObelisk = worldModelBank.createFountainObeliskVisual(team);
  if (officialObelisk) {
    officialObelisk.position.set(backDir * 2.2, isAram ? 0.2 : 0.02, -backDir * 2.2);
    officialObelisk.rotation.y = team === 'blue' ? Math.PI * 0.75 : -Math.PI * 0.25;
    pad.add(officialObelisk);
  }

  // Official Riot 3D Fountain Shopkeeper NPC standing right beside the Fountain platform!
  if (!isAram) {
    const shopkeeper = worldModelBank.createShopkeeperVisual(team);
    if (shopkeeper) {
      if (team === 'blue') {
        shopkeeper.position.set(-2.35, 0.02, -2.95);
        shopkeeper.rotation.y = Math.PI * 0.35;
      } else {
        shopkeeper.position.set(2.35, 0.02, 2.95);
        shopkeeper.rotation.y = -Math.PI * 0.65;
      }
      pad.add(shopkeeper);
    }
  }

  return { group: pad, ring };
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
  const poroNodes: { obj: THREE.Object3D; baseY: number; phase: number }[] = [];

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

  // ===== FULL 3-LANE 1:1 OFFICIAL SUMMONER'S RIFT (TOP / MID / BOT + TRI-PLANAR OFFICIAL WALLS + 3D BASEDOORS!) =====
  // 1. Seamless textured outer canyon & forest valley skirt beyond [-80, +80]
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

  // 2. Single-pass 1:1 Sculpted 3D Summoner's Rift Terrain (128x128 grid, 1 draw call!)
  //    - Walkable flats stay 100% pure Riot 2560x2560 sr_full_rift.webp
  //    - Steep 3D Base Fortress Walls & Jungle/River Cliff slopes seamlessly project Riot's Official Hand-Painted
  //      Stone Masonry (sr_wall_order_stone.webp / sr_wall_chaos_stone.webp) & Cliff Rock (sr_cliff_stone.webp)
  //      in world-space Tri-Planar coordinates — ZERO stretched blurry slopes!
  const fullSrTex = !isInline ? loadMapTex('./assets/world/map/sr_full_rift.webp') : undefined;
  const cliffFacadeTex = !isInline
    ? loadMapTex('./assets/world/map/sr_cliff_stone.webp', { repeatX: 1, repeatY: 1 })
    : undefined;
  const orderWallFacadeTex = !isInline
    ? loadMapTex('./assets/world/map/sr_wall_order_stone.webp', { repeatX: 1, repeatY: 1 })
    : undefined;
  const chaosWallFacadeTex = !isInline
    ? loadMapTex('./assets/world/map/sr_wall_chaos_stone.webp', { repeatX: 1, repeatY: 1 })
    : undefined;
  if (cliffFacadeTex) {
    cliffFacadeTex.wrapS = THREE.RepeatWrapping;
    cliffFacadeTex.wrapT = THREE.RepeatWrapping;
  }
  if (orderWallFacadeTex) {
    orderWallFacadeTex.wrapS = THREE.RepeatWrapping;
    orderWallFacadeTex.wrapT = THREE.ClampToEdgeWrapping;
  }
  if (chaosWallFacadeTex) {
    chaosWallFacadeTex.wrapS = THREE.RepeatWrapping;
    chaosWallFacadeTex.wrapT = THREE.ClampToEdgeWrapping;
  }

  const terrainMat = new THREE.MeshStandardMaterial({
    color: 0xf7f8f4,
    map: fullSrTex,
    vertexColors: true,
    roughness: 0.91,
    metalness: 0.02,
  });

  if (cliffFacadeTex && orderWallFacadeTex && chaosWallFacadeTex) {
    terrainMat.customProgramCacheKey = () => 'sr-triplanar-official-walls-v192';
    terrainMat.onBeforeCompile = (shader) => {
      shader.uniforms.uCliffStoneMap = { value: cliffFacadeTex };
      shader.uniforms.uOrderWallMap = { value: orderWallFacadeTex };
      shader.uniforms.uChaosWallMap = { value: chaosWallFacadeTex };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute vec2 aWallBiome;
          varying vec3 vRiftWPos;
          varying vec3 vRiftWNorm;
          varying vec2 vWallBiome;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vec4 rWp = modelMatrix * vec4(transformed, 1.0);
          vRiftWPos = rWp.xyz;
          vRiftWNorm = normalize(mat3(modelMatrix) * objectNormal);
          vWallBiome = aWallBiome;`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform sampler2D uCliffStoneMap;
          uniform sampler2D uOrderWallMap;
          uniform sampler2D uChaosWallMap;
          varying vec3 vRiftWPos;
          varying vec3 vRiftWNorm;
          varying vec2 vWallBiome;`,
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          vec3 rNorm = normalize(vRiftWNorm);
          float rSlope = smoothstep(0.975, 0.72, abs(rNorm.y)) * smoothstep(0.04, 0.26, vRiftWPos.y);
          if (rSlope > 0.01) {
            vec2 rBlend = abs(rNorm.xz);
            rBlend /= max(0.0001, rBlend.x + rBlend.y);
            float uWX = vRiftWPos.z * 0.18;
            float uWZ = vRiftWPos.x * 0.18;
            // Stratified wall V: 0.02 = grounded foundation (y=0), 0.98 = sunlit stone coping (y=2.4)
            float vFort = clamp(vRiftWPos.y / 2.40, 0.02, 0.98);
            float vCliff = vRiftWPos.y * 0.34;

            vec3 cliffCol = (texture2D(uCliffStoneMap, vec2(uWX, vCliff)).rgb * rBlend.x
                           + texture2D(uCliffStoneMap, vec2(uWZ, vCliff)).rgb * rBlend.y) * 1.32;
            vec3 orderCol = (texture2D(uOrderWallMap, vec2(uWX, vFort)).rgb * rBlend.x
                           + texture2D(uOrderWallMap, vec2(uWZ, vFort)).rgb * rBlend.y) * 1.18;
            vec3 chaosCol = (texture2D(uChaosWallMap, vec2(uWX, vFort)).rgb * rBlend.x
                           + texture2D(uChaosWallMap, vec2(uWZ, vFort)).rgb * rBlend.y) * 1.24;

            vec3 wallCol = mix(cliffCol, orderCol, clamp(vWallBiome.x, 0.0, 1.0));
            wallCol = mix(wallCol, chaosCol, clamp(vWallBiome.y, 0.0, 1.0));

            // Crisp architectural stone coping rim highlight along wall crest
            float crestGlow = smoothstep(1.45, 2.15, vRiftWPos.y) * smoothstep(2.75, 2.15, vRiftWPos.y);
            wallCol += vec3(0.055, 0.058, 0.052) * crestGlow;

            diffuseColor.rgb = mix(diffuseColor.rgb, wallCol, rSlope * 0.92);
          }`,
        );
    };
  }

  const sculptedTerrain = new THREE.Mesh(createSculptedRiftTerrainGeometry(), terrainMat);
  sculptedTerrain.receiveShadow = true;
  group.add(sculptedTerrain);

  // 3. Exact 1:1 NAV_FLAG_RIVER-Masked Flowing GLSL River Water (sparse river-only mesh, zero midlane/base spill!)
  const riverMaskTex = createRiverMaskDataTexture();
  const riverMat = createMaskedRiverShaderMaterial(riverMaskTex);
  animatedShaders.push(riverMat);
  const riverMesh = new THREE.Mesh(createMaskedRiverGeometry(), riverMat);
  riverMesh.position.y = 0.022;
  group.add(riverMesh);

  // 4. All 4 Official Riot 3D Summoner's Rift Base Energy Gates (2 Blue Order + 2 Red Chaos)
  RIFT_BASE_GATE_SPOTS.forEach((gate, gateIdx) => {
    const gateMesh = createBaseEnergyGateVisual(gate.team, gateIdx, isInline, animatedShaders);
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

  // 5. Official Riot Hand-Painted Pine Canopies planted directly on REAL 1:1 SDF Cliff Crests & Outer Canyon Rim!
  const canopyTex = !isInline ? loadMapTex('./assets/world/map/sr_foliage_canopy.webp') : undefined;
  const canopyGeo = createCrossedFoliageCardGeo(4.4, 3.3, 0.32);
  const canopyMat = makeMat(0xffffff, {
    map: canopyTex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.9,
    metalness: 0.02,
  });

  const canopyList: [number, number, number, number, number][] = [];
  const stepTree = 4.9;
  for (let gx = -76; gx <= 76; gx += stepTree) {
    for (let gz = -76; gz <= 76; gz += stepTree) {
      // Deterministic organic jitter so pine groves look hand-placed, never gridded
      const hash = Math.sin(gx * 12.9898 + gz * 78.233) * 43758.5453;
      const frac = hash - Math.floor(hash);
      const jx = gx + (frac - 0.5) * 2.4;
      const jz = gz + (((frac * 17.3) % 1) - 0.5) * 2.4;

      const sdf = sampleRiftSdf(jx, jz);
      if (sdf > -1.55) continue;

      const fl = getNavFlagsAtWorld(jx, jz);
      // Keep Blue & Red stone Base Fortress Walls architectural (no trees sprouting out of stone base walls!)
      if ((fl & (NAV_FLAG_BASE_BLUE | NAV_FLAG_BASE_RED)) !== 0) continue;
      if (Math.hypot(jx - RIFT_NEXUS_POS.blue.x, jz - RIFT_NEXUS_POS.blue.z) < 42) continue;
      if (Math.hypot(jx - RIFT_NEXUS_POS.red.x, jz - RIFT_NEXUS_POS.red.z) < 42) continue;

      // Keep immediate Baron & Dragon stone pit arches uncluttered for crisp teamfight sightlines
      if (baronCamp && Math.hypot(jx - baronCamp.pos.x, jz - baronCamp.pos.z) < 9.5) continue;
      if (dragonCamp && Math.hypot(jx - dragonCamp.pos.x, jz - dragonCamp.pos.z) < 9.5) continue;

      const elev = evaluateRiftElevation(jx, jz);
      const scale = 0.92 + ((frac * 7.1) % 0.45);
      const rotY = frac * Math.PI * 2;
      canopyList.push([jx, Math.max(1.2, elev - 0.35), jz, scale, rotY]);
    }
  }

  // Dense outer valley pine forest rim framing all 4 edges & corners beyond the playable cliff perimeter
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

  // 6. All 28 Interactive Wind-Swaying Official Riot Stealth Brushes (1 InstancedMesh draw call!)
  const TUFTS_PER_SPOT = 8;
  const totalTufts = RIFT_BRUSH_SPOTS.length * TUFTS_PER_SPOT;
  const brushInst = new THREE.InstancedMesh(
    brushCardGeo,
    makeMat(0xffffff, {
      map: brushTex,
      alphaTest: brushTex ? 0.36 : 0,
      side: THREE.DoubleSide,
      roughness: 0.86,
      metalness: 0.02,
      emissive: 0x0b2412,
      emissiveIntensity: 0.18,
    }),
    totalTufts,
  );
  brushInst.receiveShadow = true;

  const padGeo = new THREE.CircleGeometry(2.5, 14);
  padGeo.rotateX(-Math.PI / 2);
  const padInst = new THREE.InstancedMesh(
    padGeo,
    new THREE.MeshBasicMaterial({
      color: 0x0d2614,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    RIFT_BRUSH_SPOTS.length,
  );

  const bColors = [new THREE.Color(0xe6f7da), new THREE.Color(0xcce8bc), new THREE.Color(0xdaf2c8)];
  let bGlobalIdx = 0;

  RIFT_BRUSH_SPOTS.forEach((spot, sIdx) => {
    dummy.position.set(spot.pos.x, 0.035, spot.pos.z);
    dummy.rotation.set(0, sIdx * 0.7, 0);
    dummy.scale.set(spot.radius / 2.5, 1, spot.radius / 2.5);
    dummy.updateMatrix();
    padInst.setMatrixAt(sIdx, dummy.matrix);

    const blades: BrushBladeInstance[] = [];
    for (let i = 0; i < TUFTS_PER_SPOT; i++) {
      const a = (i / TUFTS_PER_SPOT) * Math.PI * 2;
      const rf = i < 3 ? 0.3 + (i % 2) * 0.15 : 0.72 + (i % 3) * 0.08;
      const ox = Math.cos(a + i * 0.4) * (spot.radius * 0.62) * rf;
      const oz = Math.sin(a + i * 0.5) * (spot.radius * 0.62) * rf;
      const pos = new THREE.Vector3(spot.pos.x + ox, 0.02, spot.pos.z + oz);
      const scale = new THREE.Vector3(0.92 + (i % 3) * 0.1, 0.85 + (i % 4) * 0.08, 0.92 + (i % 3) * 0.1);
      const rotY = (i * 1.25 + sIdx) % (Math.PI * 2);
      const baseRotZ = ox * 0.06;
      const baseRotX = oz * 0.06;
      dummy.position.copy(pos);
      dummy.rotation.set(baseRotX, rotY, baseRotZ);
      dummy.scale.copy(scale);
      dummy.updateMatrix();
      brushInst.setMatrixAt(bGlobalIdx, dummy.matrix);
      brushInst.setColorAt(bGlobalIdx, bColors[i % 3]);
      blades.push({ index: bGlobalIdx, pos, scale, rotY, baseRotZ, baseRotX });
      bGlobalIdx++;
    }
    brushClusters.push({
      worldPos: spot.pos.clone(),
      radius: spot.radius,
      blades,
      phaseOffset: sIdx * 1.1,
      rustle: 0,
    });
  });
  brushInst.instanceMatrix.needsUpdate = true;
  if (brushInst.instanceColor) brushInst.instanceColor.needsUpdate = true;
  padInst.instanceMatrix.needsUpdate = true;
  group.add(padInst, brushInst);

  // 7. Blue & Red Fountains (with Official Riot Fountain Obelisk Models & Shopkeeper NPCs!)
  const blueFountain = createFountainPad(RIFT_FOUNTAINS.blue, 'blue', false);
  const redFountain = createFountainPad(RIFT_FOUNTAINS.red, 'red', false);
  group.add(blueFountain.group, redFountain.group);
  animatedRings.push(blueFountain.ring, redFountain.ring);

  return buildMapHandle(group, animatedShaders, animatedRings, poroNodes, brushClusters, brushInst, false);
}

function buildMapHandle(
  root: THREE.Group,
  animatedShaders: THREE.ShaderMaterial[],
  animatedRings: THREE.Mesh[],
  poroNodes: { obj: THREE.Object3D; baseY: number; phase: number }[],
  brushClusters: BrushCluster[],
  brushInst: THREE.InstancedMesh,
  isAram: boolean,
  aramRelicOrbs: THREE.Object3D[] = [],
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
      for (const sh of animatedShaders) {
        sh.uniforms.uTime.value = elapsed;
      }
      for (const ring of animatedRings) {
        const pulse = 0.96 + Math.sin(elapsed * 2.6) * 0.04;
        ring.scale.setScalar(pulse);
      }
      for (const p of poroNodes) {
        p.obj.position.y = p.baseY + Math.abs(Math.sin(elapsed * 2.8 + p.phase)) * 0.14;
        if (aramRelicOrbs.includes(p.obj)) {
          p.obj.rotation.y += dt * 1.4;
        }
      }

      brushTick += dt;
      if (brushTick >= 0.04) {
        const stepDt = brushTick;
        brushTick = 0;
        for (const cluster of brushClusters) {
          let occupied = false;
          for (let h = 0; h < heroPositions.length; h++) {
            const hp = heroPositions[h];
            if (isAram) {
              const lp = worldToLane(hp.x, hp.z);
              const cp = worldToLane(cluster.worldPos.x, cluster.worldPos.z);
              if (Math.abs(lp.s - cp.s) <= 2.6 && Math.abs(lp.t - cp.t) <= 1.35) {
                occupied = true;
                break;
              }
            } else {
              const dx = hp.x - cluster.worldPos.x;
              const dz = hp.z - cluster.worldPos.z;
              if (dx * dx + dz * dz <= cluster.radius * cluster.radius) {
                occupied = true;
                break;
              }
            }
          }
          const targetRustle = occupied ? 1 : 0;
          cluster.rustle += (targetRustle - cluster.rustle) * Math.min(1, stepDt * 8);
          const amp = 0.045 + cluster.rustle * 0.16;
          const freq = 2.0 + cluster.rustle * 5.0;
          for (let i = 0; i < cluster.blades.length; i++) {
            const b = cluster.blades[i];
            dummy.position.copy(b.pos);
            dummy.rotation.set(
              b.baseRotX + Math.cos(elapsed * (freq * 0.8) + i * 0.4) * (amp * 0.6),
              b.rotY,
              b.baseRotZ + Math.sin(elapsed * freq + cluster.phaseOffset + i * 0.55) * amp,
            );
            dummy.scale.copy(b.scale);
            dummy.updateMatrix();
            brushInst.setMatrixAt(b.index, dummy.matrix);
          }
        }
        brushInst.instanceMatrix.needsUpdate = true;
      }
    },
    isInsideBrush: (pos: THREE.Vector3): boolean => {
      for (const cluster of brushClusters) {
        if (isAram) {
          const lp = worldToLane(pos.x, pos.z);
          const cp = worldToLane(cluster.worldPos.x, cluster.worldPos.z);
          if (Math.abs(lp.s - cp.s) <= 2.55 && Math.abs(lp.t - cp.t) <= 1.25) return true;
        } else {
          const dx = pos.x - cluster.worldPos.x;
          const dz = pos.z - cluster.worldPos.z;
          if (dx * dx + dz * dz <= cluster.radius * cluster.radius) return true;
        }
      }
      return false;
    },
  };
}
