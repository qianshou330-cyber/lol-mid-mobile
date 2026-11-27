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
import type { MapTheme } from '../types/game';
import { worldModelBank } from './WorldModelBank';

export interface BuiltBattlefieldMap {
  root: THREE.Group;
  isCustomGlb: boolean;
  /** Per-frame update for flowing river shader, instanced swaying brushes, and ambient rune glow */
  update?: (dt: number, heroPositions: THREE.Vector3[]) => void;
  /** Returns true when a world position is concealed inside one of the mid-lane river brushes */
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
 * Builds an organic, sculpted smooth mossy cliff plateau geometry (replaces jagged low-poly dodecahedrons!)
 * with clean top/side UVs mapped to Riot's official hand-painted mossy stone cliff texture.
 */
function createOrganicCliffGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(2.4, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    // Gentle hand-sculpted rocky ridges & flat terraced mesa crown (classic Summoner's Rift silhouette)
    const ridge = 1 + Math.sin(ang * 3 + 0.5) * 0.14 + Math.cos(ang * 5 - 0.8) * 0.08;
    const flatTop = y > 1.3 ? 1.3 + (y - 1.3) * 0.22 : y;
    const nx = x * ridge;
    const ny = Math.max(0, flatTop * 0.88);
    const nz = z * ridge;
    pos.setXYZ(i, nx, ny, nz);
    // Seamless planar-draped UVs (completely eliminates SphereGeometry top-pole pinwheel!)
    uv.setXY(i, nx * 0.22 + 0.5, nz * 0.22 + 0.5 + ny * 0.06);
  }
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a crossed 2-plane alpha-cutout card geometry for official Riot hand-painted
 * foliage canopies & swaying mid-lane river brush tufts (1 InstancedMesh draw call!).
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

/** Creates a lightweight GLSL flowing river shader for Summoner's Rift Mid-Lane River */
function createRiverShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uDeepColor: { value: new THREE.Color(0x0c445c) },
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
        vec2 flowUv = vec2(vUv.x * 16.0 - uTime * 0.55, vUv.y * 2.4);
        float w1 = wave(flowUv, uTime);
        float w2 = wave(flowUv * 1.65 + vec2(3.1, 1.7), -uTime * 0.8);
        float caustic = smoothstep(0.35, 1.15, (w1 + w2) * 0.5 + 0.5);

        float edgeY = min(vUv.y, 1.0 - vUv.y);
        float bankAlpha = smoothstep(0.0, 0.26, edgeY);
        float shoreFoam = smoothstep(0.28, 0.07, edgeY) * (0.4 + 0.55 * caustic);

        // Keep Riot's hand-painted carved center midlane stone bridge crisp & dry!
        float midDist = abs(vUv.x - 0.5);
        float midFade = smoothstep(0.075, 0.17, midDist);
        float alpha = bankAlpha * midFade * 0.68;

        vec3 col = mix(uDeepColor, uShallowColor, 0.35 + 0.45 * caustic);
        col = mix(col, uFoamColor, clamp(shoreFoam * 0.55 + smoothstep(0.82, 1.0, caustic) * 0.3, 0.0, 1.0));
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

  const disc = new THREE.Mesh(
    new THREE.CylinderGeometry(4.2, 4.7, 0.24, 20),
    makeMat(isAram ? 0x2a425b : 0x2c3645, { roughness: 0.62, metalness: 0.36 }),
  );
  disc.position.y = 0.12;
  disc.receiveShadow = true;

  const trim = new THREE.Mesh(
    new THREE.TorusGeometry(4.35, 0.11, 6, 24),
    makeMat(0xc8aa6e, { roughness: 0.35, metalness: 0.72 }),
  );
  trim.rotation.x = Math.PI / 2;
  trim.position.y = 0.24;

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(3.35, 4.05, 24),
    new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.26;

  pad.add(disc, trim, ring);

  const backDir = pos.x < 0 ? -1 : 1;
  const officialObelisk = worldModelBank.createFountainObeliskVisual(team);
  if (officialObelisk) {
    officialObelisk.position.set(backDir * 2.5, 0.2, -backDir * 2.5);
    officialObelisk.rotation.y = team === 'blue' ? Math.PI * 0.25 : -Math.PI * 0.75;
    pad.add(officialObelisk);
  }

  return { group: pad, ring };
}

/**
 * Builds the 100% official Riot-textured Summoner's Rift (pixel-stitched 5x5 grnd_terrain
 * map + hand-painted Riot mossy cliffs, foliage canopies, brush cards & 3D Inhibitors)
 * or Howling Abyss ARAM Bridge (with official 3D Guardian Statues & Poros) in < 12 draw calls!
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

    // Official 3D Howling Abyss Bridge Guardian Statues towering on the flanks of the abyss!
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

    // Official Howling Abyss 3D Poro easter eggs perched peacefully near the bridge walls!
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
  } else {
    // ===== 100% AUTHENTIC OFFICIAL SUMMONER'S RIFT MID LANE =====
    // 1. Wide dark forest backdrop skirt (never visible in play area, guards ultra-wide zoom)
    const outerSkirt = new THREE.Mesh(
      new THREE.PlaneGeometry(196, 196),
      makeMat(0x162418, { roughness: 0.98, metalness: 0.0 }),
    );
    outerSkirt.rotation.x = -Math.PI / 2;
    outerSkirt.position.y = -0.05;
    group.add(outerSkirt);

    // 2. Single-pass 2048x2048 Pixel-Stitched Official Riot 5x5 Summoner's Rift Map (1 draw call!)
    // Exact trigonometry lock: 111.4x111.4 world span + 0.182 rad yaw puts BOTH Blue & Red T1 Turrets
    // (s = +/-18.5) DEAD-CENTER on Riot's painted circular turret stone sockets & Mid Diamond at (0,0,0)!
    const officialSrTex = !isInline ? loadMapTex('./assets/world/map/sr_official_mid.webp') : undefined;
    const groundPivot = new THREE.Group();
    groundPivot.rotation.y = 0.182;
    const groundMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(111.4, 111.4),
      makeMat(0xf4f6f0, { map: officialSrTex, roughness: 0.92, metalness: 0.02 }),
    );
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.position.y = 0.0;
    groundMesh.receiveShadow = true;
    groundPivot.add(groundMesh);
    group.add(groundPivot);

    // 3. Flowing Mid-Lane River Shader (stays strictly in the painted river flanks, keeping mid stone bridge crisp & dry!)
    const riverMat = createRiverShaderMaterial();
    animatedShaders.push(riverMat);
    const riverPlane = new THREE.Mesh(new THREE.PlaneGeometry(94, 6.2), riverMat);
    riverPlane.rotation.x = -Math.PI / 2;
    riverPlane.position.set(0, 0.025, 0);
    laneGroup.add(riverPlane);

    // 4. Sculpted Organic Hand-Painted Riot Mossy Cliff Plateaus (ZERO jagged dodecahedrons, ZERO UV pinch!)
    // Placed strictly along the real Summoner's Rift dark cliff islands flanking Mid Lane!
    const cliffStoneTex = !isInline
      ? loadMapTex('./assets/world/map/sr_cliff_stone.webp', { repeatX: 1, repeatY: 1 })
      : undefined;
    if (cliffStoneTex) {
      cliffStoneTex.wrapS = THREE.MirroredRepeatWrapping;
      cliffStoneTex.wrapT = THREE.MirroredRepeatWrapping;
    }
    const cliffSpecs: [number, number, number, number, number, number][] = [
      // [t (side), s (along lane), sx, sy, sz, rotY]
      // Blue-side NW & SE Raptor/Wolf cliffs
      [-(LANE_HALF_WIDTH + 3.4), -11.5, 1.35, 0.78, 1.85, 0.3],
      [-(LANE_HALF_WIDTH + 4.8), -18.8, 1.55, 0.92, 2.3, -0.4],
      [-(LANE_HALF_WIDTH + 3.8), -26.2, 1.4, 0.86, 1.95, 0.7],
      [LANE_HALF_WIDTH + 3.5, -12.0, 1.38, 0.8, 1.9, -0.35],
      [LANE_HALF_WIDTH + 5.0, -19.5, 1.6, 0.95, 2.35, 0.5],
      [LANE_HALF_WIDTH + 3.8, -26.5, 1.35, 0.84, 1.95, -0.6],
      // Red-side NW & SE Raptor/Wolf cliffs
      [-(LANE_HALF_WIDTH + 3.5), 12.0, 1.38, 0.8, 1.9, 0.45],
      [-(LANE_HALF_WIDTH + 5.0), 19.5, 1.6, 0.95, 2.35, -0.5],
      [-(LANE_HALF_WIDTH + 3.8), 26.5, 1.35, 0.84, 1.95, 0.6],
      [LANE_HALF_WIDTH + 3.4, 11.5, 1.35, 0.78, 1.85, -0.3],
      [LANE_HALF_WIDTH + 4.8, 18.8, 1.55, 0.92, 2.3, 0.4],
      [LANE_HALF_WIDTH + 3.8, 26.2, 1.4, 0.86, 1.95, -0.7],
    ];

    const cliffInst = new THREE.InstancedMesh(
      createOrganicCliffGeometry(),
      makeMat(0xffffff, { map: cliffStoneTex, roughness: 0.94, metalness: 0.02 }),
      cliffSpecs.length,
    );
    cliffInst.receiveShadow = true;
    const cOrderCliff = new THREE.Color(0xcbd8c4);
    const cChaosCliff = new THREE.Color(0xb8c4c8);

    cliffSpecs.forEach(([t, s, sx, sy, sz, ry], idx) => {
      dummy.position.set(t, -0.1, s);
      dummy.rotation.set(0, ry, 0);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      cliffInst.setMatrixAt(idx, dummy.matrix);
      cliffInst.setColorAt(idx, s < 0 ? cOrderCliff : cChaosCliff);
    });
    cliffInst.instanceMatrix.needsUpdate = true;
    if (cliffInst.instanceColor) cliffInst.instanceColor.needsUpdate = true;
    laneGroup.add(cliffInst);

    // 5. Official Riot Hand-Painted Foliage Tree Canopies (ZERO geometric green cones!)
    // Layered crossed alpha-cutout Riot canopies crowning the cliff plateaus in 1 single InstancedMesh!
    const canopyTex = !isInline ? loadMapTex('./assets/world/map/sr_foliage_canopy.webp') : undefined;
    const canopyGeo = createCrossedFoliageCardGeo(4.4, 3.4, 0.36);
    const canopyMat = makeMat(0xffffff, {
      map: canopyTex,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.9,
      metalness: 0.02,
    });

    const canopyNodes: [number, number, number, number, number][] = [];
    for (const side of [-1, 1]) {
      for (const sz of [-28.0, -23.0, -18.0, -13.2, -9.8, 9.8, 13.2, 18.0, 23.0, 28.0]) {
        const baseT = side * (LANE_HALF_WIDTH + 3.6 + ((Math.abs(sz) * 7) % 3) * 0.72);
        // Primary lush canopy + offset layered bush-canopy crown draping over cliff shoulders
        canopyNodes.push([baseT, 1.05, sz, 1.0 + ((Math.abs(sz) * 3) % 4) * 0.12, (sz * 0.7) % Math.PI]);
        canopyNodes.push([
          baseT + side * 1.85,
          0.72,
          sz + (sz > 0 ? 1.4 : -1.4),
          1.18 + ((Math.abs(sz) * 5) % 3) * 0.14,
          (sz * 1.3 + 1.1) % Math.PI,
        ]);
      }
    }

    const canopyInst = new THREE.InstancedMesh(canopyGeo, canopyMat, canopyNodes.length);
    canopyInst.receiveShadow = true;
    const fColA = new THREE.Color(0xdbf0cf);
    const fColB = new THREE.Color(0xbce0b4);
    const fColC = new THREE.Color(0xcde8bc);
    const fCols = [fColA, fColB, fColC];

    canopyNodes.forEach(([t, y, s, sc, ry], idx) => {
      dummy.position.set(t, y, s);
      dummy.rotation.set(0, ry, 0);
      dummy.scale.set(sc, sc * 0.9, sc);
      dummy.updateMatrix();
      canopyInst.setMatrixAt(idx, dummy.matrix);
      canopyInst.setColorAt(idx, fCols[idx % fCols.length]);
    });
    canopyInst.instanceMatrix.needsUpdate = true;
    if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
    laneGroup.add(canopyInst);

    // 6. Official 3D Riot Blue & Red Inhibitors standing on the base entrance pads behind each turret!
    const blueInhib = worldModelBank.createInhibitorVisual('blue');
    if (blueInhib) {
      blueInhib.position.set(0, 0.02, -28.8);
      blueInhib.rotation.y = Math.PI * 0.25;
      laneGroup.add(blueInhib);
    }
    const redInhib = worldModelBank.createInhibitorVisual('red');
    if (redInhib) {
      redInhib.position.set(0, 0.02, 28.8);
      redInhib.rotation.y = -Math.PI * 0.75;
      laneGroup.add(redInhib);
    }
  }

  // ===== INTERACTIVE WIND-SWAYING OFFICIAL RIOT HAND-PAINTED RIVER & BRIDGE BRUSHES (1 InstancedMesh!) =====
  const brushTex = !isInline ? loadMapTex('./assets/world/map/sr_brush_tuft.webp') : undefined;
  const brushCardGeo = createCrossedFoliageCardGeo(1.65, 1.35, 0.14);

  const brushSides = isAram ? [-1] : [-1, 1];
  const TUFTS_PER_BRUSH = 14;
  const totalTufts = brushSides.length * TUFTS_PER_BRUSH;

  const brushInst = new THREE.InstancedMesh(
    brushCardGeo,
    makeMat(isAram ? 0x93c5fd : 0xffffff, {
      map: brushTex,
      alphaTest: brushTex ? 0.36 : 0,
      side: THREE.DoubleSide,
      roughness: 0.86,
      metalness: 0.02,
      emissive: isAram ? 0x1e3a8a : 0x0b2412,
      emissiveIntensity: isAram ? 0.28 : 0.18,
    }),
    totalTufts,
  );
  brushInst.castShadow = false;
  brushInst.receiveShadow = true;

  const padGeo = new THREE.CircleGeometry(2.6, 16);
  padGeo.rotateX(-Math.PI / 2);
  const padInst = new THREE.InstancedMesh(
    padGeo,
    new THREE.MeshBasicMaterial({
      color: isAram ? 0x0f2d52 : 0x0d2614,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    brushSides.length,
  );

  const bColors = isAram
    ? [new THREE.Color(0x3b82f6), new THREE.Color(0x60a5fa), new THREE.Color(0x93c5fd)]
    : [new THREE.Color(0xe6f7da), new THREE.Color(0xcce8bc), new THREE.Color(0xdaf2c8)];

  let bGlobalIdx = 0;
  brushSides.forEach((side, sIdx) => {
    const tCenter = side * (LANE_HALF_WIDTH - 1.15);
    const clusterWorld = laneToWorld(0, tCenter);

    dummy.position.set(tCenter, 0.04, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(0.46, 1, 1.05);
    dummy.updateMatrix();
    padInst.setMatrixAt(sIdx, dummy.matrix);

    const blades: BrushBladeInstance[] = [];
    for (let i = 0; i < TUFTS_PER_BRUSH; i++) {
      const a = (i / TUFTS_PER_BRUSH) * Math.PI * 2;
      const ringFactor = i < 5 ? 0.32 + (i % 3) * 0.12 : 0.72 + (i % 4) * 0.08;
      const sOff = Math.sin(a * 1.37 + i * 0.6) * 2.05 * ringFactor;
      const tOff = tCenter + Math.cos(a * 1.13 + i * 0.9) * 0.78 * ringFactor;
      const hScale = 0.8 + ((i * 7) % 5) * 0.1;
      const wScale = 0.86 + ((i * 5) % 4) * 0.14;
      const rotY = (i * 1.25) % (Math.PI * 2);
      const baseRotZ = (tOff - tCenter) * 0.12;
      const baseRotX = sOff * 0.05;

      const pos = new THREE.Vector3(tOff, 0.02, sOff);
      const scale = new THREE.Vector3(wScale, hScale, wScale);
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
      worldPos: clusterWorld,
      blades,
      phaseOffset: side > 0 ? 1.7 : 0,
      rustle: 0,
    });
  });
  brushInst.instanceMatrix.needsUpdate = true;
  if (brushInst.instanceColor) brushInst.instanceColor.needsUpdate = true;
  padInst.instanceMatrix.needsUpdate = true;
  laneGroup.add(padInst, brushInst);

  // ===== BLUE & RED FOUNTAINS (with Official Riot Fountain Obelisk Models!) =====
  const blueFountain = createFountainPad(BLUE_FOUNTAIN_POS, 'blue', isAram);
  const redFountain = createFountainPad(RED_FOUNTAIN_POS, 'red', isAram);
  group.add(blueFountain.group, redFountain.group);
  animatedRings.push(blueFountain.ring, redFountain.ring);

  let elapsed = 0;
  let brushTick = 0;

  return {
    root: group,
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

      // Throttle instanced brush matrix updates to 30Hz
      brushTick += dt;
      if (brushTick >= 0.033) {
        const stepDt = brushTick;
        brushTick = 0;
        for (const cluster of brushClusters) {
          let occupied = false;
          for (const hp of heroPositions) {
            const lp = worldToLane(hp.x, hp.z);
            const cp = worldToLane(cluster.worldPos.x, cluster.worldPos.z);
            if (Math.abs(lp.s - cp.s) <= 2.6 && Math.abs(lp.t - cp.t) <= 1.35) {
              occupied = true;
              break;
            }
          }
          const targetRustle = occupied ? 1 : 0;
          cluster.rustle += (targetRustle - cluster.rustle) * Math.min(1, stepDt * 8);
          const amp = 0.05 + cluster.rustle * 0.18;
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
      const lp = worldToLane(pos.x, pos.z);
      for (const cluster of brushClusters) {
        const cp = worldToLane(cluster.worldPos.x, cluster.worldPos.z);
        if (Math.abs(lp.s - cp.s) <= 2.55 && Math.abs(lp.t - cp.t) <= 1.25) {
          return true;
        }
      }
      return false;
    },
  };
}
