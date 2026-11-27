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
  RIFT_BRUSH_SPOTS,
  RIFT_FOUNTAINS,
  RIFT_JUNGLE_CAMPS,
  RIFT_JUNGLE_CLIFFS,
  RIFT_WORLD_SIZE,
  uvToRiftWorld,
} from '../config/riftMap';
import type { MapTheme } from '../types/game';
import { vfxTextureBank } from './VfxTextureBank';
import { worldModelBank } from './WorldModelBank';

export interface BuiltBattlefieldMap {
  root: THREE.Group;
  isCustomGlb: boolean;
  /** Per-frame update for flowing river shader, instanced swaying brushes, and ambient rune glow */
  update?: (dt: number, heroPositions: THREE.Vector3[]) => void;
  /** Returns true when a world position is concealed inside one of the river/lane brushes */
  isInsideBrush?: (pos: THREE.Vector3) => boolean;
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

/**
 * Builds an organic, sculpted smooth mossy cliff plateau geometry with seamless planar-draped UVs
 * (zero top-pole pinch!) mapped to Riot's official hand-painted mossy stone cliff texture.
 */
function createOrganicCliffGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1.0, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    const ridge = 1 + Math.sin(ang * 3 + 0.5) * 0.1 + Math.cos(ang * 5 - 0.8) * 0.06;
    const flatTop = y > 0.55 ? 0.55 + (y - 0.55) * 0.2 : y;
    const nx = x * ridge;
    const ny = Math.max(0, flatTop * 1.15);
    const nz = z * ridge;
    pos.setXYZ(i, nx, ny, nz);
    uv.setXY(i, nx * 0.45 + 0.5, nz * 0.45 + 0.5 + ny * 0.1);
  }
  uv.needsUpdate = true;
  geo.computeVertexNormals();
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

/** Creates a lightweight GLSL flowing river shader for Summoner's Rift Diagonal River */
function createRiverShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uDeepColor: { value: new THREE.Color(0x0b435c) },
      uShallowColor: { value: new THREE.Color(0x1e90a8) },
      uFoamColor: { value: new THREE.Color(0xc7f9f5) },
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
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uFoamColor;
      varying vec2 vUv;

      float wave(vec2 p, float t) {
        return sin(p.x * 3.2 + t * 1.4) * 0.5 +
               cos(p.y * 4.5 - t * 1.1) * 0.35 +
               sin((p.x + p.y) * 2.6 + t * 0.9) * 0.25;
      }

      void main() {
        vec2 flowUv = vec2(vUv.x * 22.0 - uTime * 0.55, vUv.y * 2.4);
        float w1 = wave(flowUv, uTime);
        float w2 = wave(flowUv * 1.65 + vec2(3.1, 1.7), -uTime * 0.8);
        float caustic = smoothstep(0.35, 1.15, (w1 + w2) * 0.5 + 0.5);

        float edgeY = min(vUv.y, 1.0 - vUv.y);
        float bankAlpha = smoothstep(0.0, 0.28, edgeY);
        float endFade = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
        float shoreFoam = smoothstep(0.30, 0.08, edgeY) * (0.38 + 0.5 * caustic);

        // Keep Riot's hand-painted carved center midlane stone bridge crisp & dry!
        float midDist = abs(vUv.x - 0.5);
        float midFade = smoothstep(0.06, 0.13, midDist);
        float alpha = bankAlpha * endFade * midFade * 0.52;

        vec3 col = mix(uDeepColor, uShallowColor, 0.35 + 0.45 * caustic);
        col = mix(col, uFoamColor, clamp(shoreFoam * 0.5 + smoothstep(0.84, 1.0, caustic) * 0.25, 0.0, 1.0));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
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
    // ===== HOWLING ABYSS (Official ARAM Bridge + Guardian Statues + Snow Turrets + Poros!) =====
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
    const wallTex = !isInline
      ? loadMapTex('./assets/world/map/aram_lane_walls.webp', { repeatX: 7, repeatY: 1 })
      : undefined;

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

    const wallMat = makeMat(0xdce8f5, { map: wallTex, roughness: 0.8, metalness: 0.14 });
    const trimStoneMat = makeMat(0xb4c7dc, { map: wallTex, roughness: 0.76, metalness: 0.18 });
    const iceRuneMat = makeMat(0x38bdf8, { emissive: 0x0284c7, emissiveIntensity: 0.7, roughness: 0.35 });

    const parapetInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.75, 1.55, LANE_HALF_LENGTH * 2.2),
      wallMat,
      2,
    );
    const ledgeInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.98, 0.24, LANE_HALF_LENGTH * 2.2),
      trimStoneMat,
      2,
    );
    const runeInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.12, 0.14, LANE_HALF_LENGTH * 2.15),
      iceRuneMat,
      2,
    );
    parapetInst.receiveShadow = true;
    ledgeInst.receiveShadow = true;

    [-1, 1].forEach((side, idx) => {
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.position.set(side * (LANE_HALF_WIDTH + 0.9), 0.72, 0);
      dummy.updateMatrix();
      parapetInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(side * (LANE_HALF_WIDTH + 0.9), 1.58, 0);
      dummy.updateMatrix();
      ledgeInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(side * (LANE_HALF_WIDTH + 0.06), 1.15, 0);
      dummy.updateMatrix();
      runeInst.setMatrixAt(idx, dummy.matrix);
    });
    parapetInst.instanceMatrix.needsUpdate = true;
    ledgeInst.instanceMatrix.needsUpdate = true;
    runeInst.instanceMatrix.needsUpdate = true;
    laneGroup.add(parapetInst, ledgeInst, runeInst);

    const pillarZList = [-24, -12, 0, 12, 24];
    const pCount = pillarZList.length * 2;
    const pillarInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.45, 2.8, 1.45), wallMat, pCount);
    const capInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.68, 0.24, 1.68), trimStoneMat, pCount);
    const flameInst = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(0.4, 0),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      pCount,
    );
    const cBlue = new THREE.Color(0x38bdf8);
    const cRed = new THREE.Color(0xf97316);
    const cMid = new THREE.Color(0x7dd3fc);

    let pIdx = 0;
    for (const side of [-1, 1]) {
      for (const pz of pillarZList) {
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.position.set(side * (LANE_HALF_WIDTH + 1.15), 1.4, pz);
        dummy.updateMatrix();
        pillarInst.setMatrixAt(pIdx, dummy.matrix);

        dummy.position.set(side * (LANE_HALF_WIDTH + 1.15), 2.86, pz);
        dummy.updateMatrix();
        capInst.setMatrixAt(pIdx, dummy.matrix);

        dummy.position.set(side * (LANE_HALF_WIDTH + 1.15), 3.45, pz);
        dummy.updateMatrix();
        flameInst.setMatrixAt(pIdx, dummy.matrix);
        flameInst.setColorAt(pIdx, pz < 0 ? cBlue : pz > 0 ? cRed : cMid);
        pIdx++;
      }
    }
    pillarInst.instanceMatrix.needsUpdate = true;
    capInst.instanceMatrix.needsUpdate = true;
    flameInst.instanceMatrix.needsUpdate = true;
    if (flameInst.instanceColor) flameInst.instanceColor.needsUpdate = true;
    laneGroup.add(pillarInst, capInst, flameInst);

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

    const blueFountain = createFountainPad(BLUE_FOUNTAIN_POS, 'blue', true);
    const redFountain = createFountainPad(RED_FOUNTAIN_POS, 'red', true);
    group.add(blueFountain.group, redFountain.group);
    animatedRings.push(blueFountain.ring, redFountain.ring);

    return buildMapHandle(group, animatedShaders, animatedRings, poroNodes, brushClusters, brushInst, true);
  }

  // ===== FULL 3-LANE OFFICIAL SUMMONER'S RIFT (5v5 TOP / MID / BOT + RIVER + JUNGLE!) =====
  // 1. Seamless textured outer canyon & forest valley skirt (eliminates flat green void beyond map edges!)
  const cliffStoneTex = !isInline
    ? loadMapTex('./assets/world/map/sr_cliff_stone.webp', { repeatX: 1, repeatY: 1 })
    : undefined;
  if (cliffStoneTex) {
    cliffStoneTex.wrapS = THREE.MirroredRepeatWrapping;
    cliffStoneTex.wrapT = THREE.MirroredRepeatWrapping;
  }
  const outerTerrainTex = !isInline
    ? loadMapTex('./assets/world/map/sr_cliff_stone.webp', { repeatX: 20, repeatY: 20 })
    : undefined;
  if (outerTerrainTex) {
    outerTerrainTex.wrapS = THREE.MirroredRepeatWrapping;
    outerTerrainTex.wrapT = THREE.MirroredRepeatWrapping;
  }
  const outerSkirt = new THREE.Mesh(
    new THREE.PlaneGeometry(320, 320),
    makeMat(0x283929, { map: outerTerrainTex, roughness: 0.98, metalness: 0.0 }),
  );
  outerSkirt.rotation.x = -Math.PI / 2;
  outerSkirt.position.y = -0.07;
  group.add(outerSkirt);

  // 2. Single-pass 2560x2560 Pixel-Stitched Full 5x5 Official Riot Summoner's Rift (160x160, 1 draw call!)
  // 1:1 aligned with sr_minimap.webp AND all 24 official structures in src/config/riftMap.ts!
  const fullSrTex = !isInline ? loadMapTex('./assets/world/map/sr_full_rift.webp') : undefined;
  const groundMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(RIFT_WORLD_SIZE, RIFT_WORLD_SIZE),
    makeMat(0xf4f6f0, { map: fullSrTex, roughness: 0.92, metalness: 0.02 }),
  );
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.y = 0.0;
  groundMesh.receiveShadow = true;
  group.add(groundMesh);

  // 3. Flowing Diagonal River Shader stretching from Baron River Mouth through Mid to Dragon River Mouth
  const riverMat = createRiverShaderMaterial();
  animatedShaders.push(riverMat);
  const riverPlane = new THREE.Mesh(new THREE.PlaneGeometry(132, 9.5), riverMat);
  riverPlane.rotation.x = -Math.PI / 2;
  riverPlane.position.set(0, 0.028, 0);
  // Runs along diagonal NW -> SE (perpendicular to LANE_DIR)
  const riverPivot = new THREE.Group();
  riverPivot.rotation.y = -Math.PI * 0.25;
  riverPivot.add(riverPlane);
  group.add(riverPivot);

  // 4. Sculpted Organic Hand-Painted Riot Mossy Cliffs:
  //    (a) 12 Interior Jungle Cliffs (1:1 collision + visual)
  //    (b) Continuous 3D Outer Perimeter Mountain Canyon Rim framing ALL 4 map edges & corners
  //    (c) Sculpted U-Shaped Baron Pit & Dragon Pit Rim Outcrops (opening toward diagonal river!)
  interface CliffSpecItem {
    x: number;
    z: number;
    sx: number;
    sy: number;
    sz: number;
    ry: number;
    tint: number;
  }
  const cliffItems: CliffSpecItem[] = [];

  // (a) 12 Interior Jungle Cliffs
  RIFT_JUNGLE_CLIFFS.forEach((c, idx) => {
    cliffItems.push({
      x: c.x,
      z: c.z,
      sx: c.radius * 0.95,
      sy: 2.35 * c.heightScale,
      sz: c.radius * 0.95,
      ry: idx * 0.85,
      tint: c.side === 'blue' ? 0xc9d7c2 : 0xb6c3c7,
    });
  });

  // (b) Continuous Unbroken 3D Outer Perimeter Mountain Canyon Wall framing ALL 4 map borders & corners
  const outerCliffUvs: [number, number, number, number, number][] = [];
  // Generate dense overlapping border boulders every 0.055 UV (~8.8u apart, radius 6.6..7.8u => 100% continuous!)
  for (let i = 0; i <= 16; i++) {
    const t = 0.04 + (i / 16) * 0.92;
    const alt = i % 2 === 0;
    const r = alt ? 7.4 : 6.6;
    const h = alt ? 3.05 : 2.65;
    // West border (outside Top lane + behind Blue Fountain)
    outerCliffUvs.push([-0.012, t, r, h, alt ? 0x889e86 : 0x94aa90]);
    // North border (outside Top lane + behind Red Fountain)
    outerCliffUvs.push([t, -0.012, r, h, alt ? 0x869a8a : 0x92a692]);
    // East border (outside Bot lane + behind Red Fountain)
    outerCliffUvs.push([1.012, t, r, h, alt ? 0x8b9ba0 : 0x96a79b]);
    // South border (outside Bot lane + behind Blue Fountain)
    outerCliffUvs.push([t, 1.012, r, h, alt ? 0x889e86 : 0x94aa90]);
  }
  // Lush corner mountain clusters covering NW, SE, SW (Blue Fountain backdrop), and NE (Red Fountain backdrop)
  outerCliffUvs.push(
    [0.012, 0.012, 8.8, 3.3, 0x7b907c], [0.052, 0.012, 6.8, 2.7, 0x869c84], [0.012, 0.052, 6.8, 2.7, 0x869c84],
    [0.988, 0.988, 8.8, 3.3, 0x7b907c], [0.948, 0.988, 6.8, 2.7, 0x869c84], [0.988, 0.948, 6.8, 2.7, 0x869c84],
    [-0.018, 1.018, 9.2, 3.3, 0x728690], [1.018, -0.018, 9.2, 3.3, 0x768090],
  );
  outerCliffUvs.forEach(([u, v, rad, h, tint], i) => {
    const p = uvToRiftWorld(u, v);
    cliffItems.push({ x: p.x, z: p.z, sx: rad, sy: h, sz: rad * 0.92, ry: i * 1.13, tint });
  });

  // (c) Sculpted U-Shaped Baron Pit & Dragon Pit Rim Cliffs (opening cleanly toward river!)
  const baronCamp = RIFT_JUNGLE_CAMPS.find((c) => c.id === 'baron');
  if (baronCamp) {
    // Baron Pit opens SE (+x, +z => angle +PI/4). Back horseshoe spans NW arc [0.68*PI .. 1.82*PI]
    for (let i = 0; i < 7; i++) {
      const ang = Math.PI * (0.72 + (i / 6) * 1.06);
      const r = 6.35;
      cliffItems.push({
        x: baronCamp.pos.x + Math.cos(ang) * r,
        z: baronCamp.pos.z + Math.sin(ang) * r,
        sx: 2.35 + (i % 2) * 0.35,
        sy: 2.35 + (i === 3 ? 0.55 : 0),
        sz: 2.25,
        ry: ang + 0.5,
        tint: 0x9b8db8, // subtle void-infused Baron pit basalt
      });
    }
  }
  const dragonCamp = RIFT_JUNGLE_CAMPS.find((c) => c.id === 'dragon');
  if (dragonCamp) {
    // Dragon Pit opens NW (-x, -z => angle -3*PI/4). Back horseshoe spans SE arc [-0.28*PI .. +0.78*PI]
    for (let i = 0; i < 7; i++) {
      const ang = Math.PI * (-0.28 + (i / 6) * 1.06);
      const r = 6.15;
      cliffItems.push({
        x: dragonCamp.pos.x + Math.cos(ang) * r,
        z: dragonCamp.pos.z + Math.sin(ang) * r,
        sx: 2.25 + (i % 2) * 0.35,
        sy: 2.2 + (i === 3 ? 0.45 : 0),
        sz: 2.15,
        ry: ang + 0.4,
        tint: 0xb7b59e, // warm elemental canyon stone
      });
    }
  }

  const cliffInst = new THREE.InstancedMesh(
    createOrganicCliffGeometry(),
    makeMat(0xffffff, { map: cliffStoneTex, roughness: 0.94, metalness: 0.02 }),
    cliffItems.length,
  );
  cliffInst.receiveShadow = true;
  const tmpColor = new THREE.Color();
  cliffItems.forEach((c, idx) => {
    dummy.position.set(c.x, -0.08, c.z);
    dummy.rotation.set(0, c.ry, 0);
    dummy.scale.set(c.sx, c.sy, c.sz);
    dummy.updateMatrix();
    cliffInst.setMatrixAt(idx, dummy.matrix);
    tmpColor.setHex(c.tint);
    cliffInst.setColorAt(idx, tmpColor);
  });
  cliffInst.instanceMatrix.needsUpdate = true;
  if (cliffInst.instanceColor) cliffInst.instanceColor.needsUpdate = true;
  group.add(cliffInst);

  // 4.5 Official Riot Ground Rune Sigils for Baron Pit, Dragon Pit, and All 4 Blue/Red Buff Alcoves!
  const addGroundSigil = (pos: THREE.Vector3, size: number, color: number, texPath: string, opacity: number, spin = false) => {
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

  if (baronCamp) {
    // Seamless swirling Void Baron Pit sigil (darkstarmode ring + outer purple dragon-rune aura)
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

  // 5. Official Riot Hand-Painted Foliage Tree Canopies crowning every jungle cliff & dense outer forest rim!
  const canopyTex = !isInline ? loadMapTex('./assets/world/map/sr_foliage_canopy.webp') : undefined;
  const canopyGeo = createCrossedFoliageCardGeo(4.8, 3.6, 0.34);
  const canopyMat = makeMat(0xffffff, {
    map: canopyTex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.9,
    metalness: 0.02,
  });

  const canopyList: [number, number, number, number, number][] = [];
  // Crown each of the 12 jungle cliff islands with 3 overlapping hand-painted Riot canopies
  RIFT_JUNGLE_CLIFFS.forEach((c, idx) => {
    canopyList.push([c.x, 1.35 * c.heightScale, c.z, 1.15, idx * 0.9]);
    canopyList.push([c.x + c.radius * 0.38, 1.05 * c.heightScale, c.z - c.radius * 0.32, 0.95, idx * 1.4 + 0.7]);
    canopyList.push([c.x - c.radius * 0.36, 1.0 * c.heightScale, c.z + c.radius * 0.34, 0.98, idx * 2.1 + 1.5]);
  });
  // Crown every outer canyon cliff & deep forest rim (2 dense overlapping canopies per outer rock!)
  outerCliffUvs.forEach(([u, v, _rad, h], i) => {
    const p = uvToRiftWorld(u, v);
    canopyList.push([p.x, h * 0.58, p.z, 1.55 + (i % 3) * 0.18, i * 0.75]);
    canopyList.push([
      p.x + Math.cos(i * 1.7) * 3.1,
      h * 0.35,
      p.z + Math.sin(i * 1.7) * 3.1,
      1.32 + (i % 2) * 0.2,
      i * 1.35 + 0.6,
    ]);
  });
  // Extra deep forest trees beyond the cliffs so camera panning near Top/Bot edges sees continuous woods!
  for (let s = 0; s < 14; s++) {
    const t = 0.05 + (s / 13) * 0.9;
    const pW = uvToRiftWorld(-0.045, t);
    const pE = uvToRiftWorld(1.045, t);
    const pN = uvToRiftWorld(t, -0.045);
    const pS = uvToRiftWorld(t, 1.045);
    canopyList.push([pW.x, 0.45, pW.z, 1.85, s * 0.9]);
    canopyList.push([pE.x, 0.45, pE.z, 1.85, s * 1.1]);
    canopyList.push([pN.x, 0.45, pN.z, 1.85, s * 1.3]);
    canopyList.push([pS.x, 0.45, pS.z, 1.85, s * 1.5]);
  }

  const canopyInst = new THREE.InstancedMesh(canopyGeo, canopyMat, canopyList.length);
  canopyInst.receiveShadow = true;
  const fCols = [new THREE.Color(0xdbf0cf), new THREE.Color(0xbce0b4), new THREE.Color(0xcde8bc)];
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

  // 6. Interactive Wind-Swaying Official Riot Hand-Painted Brushes across Top, Mid & Bot Rivers! (1 InstancedMesh)
  const TUFTS_PER_SPOT = 10;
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
      opacity: 0.42,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    RIFT_BRUSH_SPOTS.length,
  );

  const bColors = [new THREE.Color(0xe6f7da), new THREE.Color(0xcce8bc), new THREE.Color(0xdaf2c8)];
  let bGlobalIdx = 0;

  RIFT_BRUSH_SPOTS.forEach((spot, sIdx) => {
    dummy.position.set(spot.pos.x, 0.04, spot.pos.z);
    dummy.rotation.set(0, sIdx * 0.7, 0);
    dummy.scale.set(spot.radius / 2.5, 1, spot.radius / 2.5);
    dummy.updateMatrix();
    padInst.setMatrixAt(sIdx, dummy.matrix);

    const blades: BrushBladeInstance[] = [];
    for (let i = 0; i < TUFTS_PER_SPOT; i++) {
      const a = (i / TUFTS_PER_SPOT) * Math.PI * 2;
      const rf = i < 4 ? 0.32 + (i % 2) * 0.14 : 0.72 + (i % 3) * 0.08;
      const ox = Math.cos(a + i * 0.4) * (spot.radius * 0.65) * rf;
      const oz = Math.sin(a + i * 0.5) * (spot.radius * 0.65) * rf;
      const pos = new THREE.Vector3(spot.pos.x + ox, 0.02, spot.pos.z + oz);
      const scale = new THREE.Vector3(0.95 + (i % 3) * 0.1, 0.85 + (i % 4) * 0.08, 0.95 + (i % 3) * 0.1);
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

  // 7. Blue & Red Fountains (with Official Riot Fountain Obelisk Models!)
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
): BuiltBattlefieldMap {
  const dummy = new THREE.Object3D();
  let elapsed = 0;
  let brushTick = 0;

  return {
    root,
    isCustomGlb: false,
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
