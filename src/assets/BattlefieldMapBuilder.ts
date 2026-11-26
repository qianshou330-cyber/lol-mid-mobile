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
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Composites Summoner's Rift outer jungle + official SRX mid-lane + Blue/Red base stonework
 * into ONE SINGLE opaque 1536x1536 CanvasTexture (1 draw call, 0% transparent ground overdraw!).
 */
function createBakedSrGroundTexture(worldSpan: number): THREE.CanvasTexture {
  const size = 1536;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Immediate fallback fill while async images complete (<30ms)
  ctx.fillStyle = '#2b3f2e';
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  const isInline = Boolean((window as unknown as { __INLINE_ASSETS__?: unknown }).__INLINE_ASSETS__);
  if (isInline) return tex;

  const drawFeatheredTile = (
    img: HTMLImageElement,
    worldCenterX: number,
    worldCenterZ: number,
    tileWorldSize: number,
    featherRatio = 0.16,
  ) => {
    const pxSize = Math.round((tileWorldSize / worldSpan) * size);
    const tmp = document.createElement('canvas');
    tmp.width = pxSize;
    tmp.height = pxSize;
    const tctx = tmp.getContext('2d')!;
    tctx.drawImage(img, 0, 0, pxSize, pxSize);

    // Soft edge-feather mask using destination-out (erases ONLY the 4 outer border strips, leaving center 100% opaque!)
    const edge = Math.max(12, Math.round(pxSize * featherRatio));
    tctx.globalCompositeOperation = 'destination-out';
    const eraseEdge = (x0: number, y0: number, x1: number, y1: number, rx: number, ry: number, rw: number, rh: number) => {
      const g = tctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      tctx.fillStyle = g;
      tctx.fillRect(rx, ry, rw, rh);
    };
    eraseEdge(0, 0, edge, 0, 0, 0, edge, pxSize);
    eraseEdge(pxSize, 0, pxSize - edge, 0, pxSize - edge, 0, edge, pxSize);
    eraseEdge(0, 0, 0, edge, 0, 0, pxSize, edge);
    eraseEdge(0, pxSize, 0, pxSize - edge, 0, pxSize - edge, pxSize, edge);
    tctx.globalCompositeOperation = 'source-over';

    const cx = (worldCenterX / worldSpan + 0.5) * size;
    const cz = (worldCenterZ / worldSpan + 0.5) * size;
    ctx.drawImage(tmp, cx - pxSize * 0.5, cz - pxSize * 0.5);
  };

  void Promise.all([
    loadHtmlImage('./assets/world/map/sr_jungle_ground.webp'),
    loadHtmlImage('./assets/world/map/sr_midlane_ground.webp'),
    loadHtmlImage('./assets/world/map/sr_base_blue.webp'),
    loadHtmlImage('./assets/world/map/sr_base_red.webp'),
    loadHtmlImage('./assets/world/map/sr_mid_order_river.webp'),
    loadHtmlImage('./assets/world/map/sr_mid_chaos_river.webp'),
  ]).then(([jungle, mid, baseBlue, baseRed, orderIsland, chaosIsland]) => {
    // 1. Mirror-tile official Rift jungle ground (4x4 alternating flip) so outer tiles have ZERO visible seams!
    if (jungle) {
      const cell = size / 4;
      for (let gx = 0; gx < 4; gx++) {
        for (let gy = 0; gy < 4; gy++) {
          ctx.save();
          const fx = gx % 2 === 1 ? -1 : 1;
          const fy = gy % 2 === 1 ? -1 : 1;
          ctx.translate(gx * cell + (fx < 0 ? cell : 0), gy * cell + (fy < 0 ? cell : 0));
          ctx.scale(fx, fy);
          ctx.drawImage(jungle, 0, 0, cell, cell);
          ctx.restore();
        }
      }
    }

    // 2. Subtle official SRX mid-lane river/jungle moss island accents flanking the corridor
    if (orderIsland) {
      const p1 = laneToWorld(-14, -12.5);
      drawFeatheredTile(orderIsland, p1.x, p1.z, 22, 0.18);
      const p2 = laneToWorld(-14, 12.5);
      drawFeatheredTile(orderIsland, p2.x, p2.z, 22, 0.18);
    }
    if (chaosIsland) {
      const p3 = laneToWorld(14, -12.5);
      drawFeatheredTile(chaosIsland, p3.x, p3.z, 22, 0.18);
      const p4 = laneToWorld(14, 12.5);
      drawFeatheredTile(chaosIsland, p4.x, p4.z, 22, 0.18);
    }

    // 3. Official Blue & Red base stonework plates
    if (baseBlue) {
      const bp = laneToWorld(-27, 0);
      drawFeatheredTile(baseBlue, bp.x, bp.z, 32, 0.18);
    }
    if (baseRed) {
      const rp = laneToWorld(27, 0);
      drawFeatheredTile(baseRed, rp.x, rp.z, 32, 0.18);
    }

    // 4. Core official SRX hand-painted mid-lane carved stone corridor on top!
    if (mid) {
      drawFeatheredTile(mid, 0, 0, 62, 0.12);
    }

    tex.needsUpdate = true;
  });

  return tex;
}

/** Creates a lightweight GLSL flowing river shader for Summoner's Rift Mid-Lane River */
function createRiverShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uDeepColor: { value: new THREE.Color(0x0e4d64) },
      uShallowColor: { value: new THREE.Color(0x22a6b3) },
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
        vec2 flowUv = vec2(vUv.x * 16.0 - uTime * 0.55, vUv.y * 2.6);
        float w1 = wave(flowUv, uTime);
        float w2 = wave(flowUv * 1.65 + vec2(3.1, 1.7), -uTime * 0.8);
        float caustic = smoothstep(0.35, 1.15, (w1 + w2) * 0.5 + 0.5);

        float edgeY = min(vUv.y, 1.0 - vUv.y);
        float bankAlpha = smoothstep(0.0, 0.22, edgeY);
        float shoreFoam = smoothstep(0.24, 0.06, edgeY) * (0.45 + 0.55 * caustic);

        float midDist = abs(vUv.x - 0.5);
        float midFade = smoothstep(0.03, 0.16, midDist);
        float alpha = bankAlpha * mix(0.2, 0.74, midFade);

        vec3 col = mix(uDeepColor, uShallowColor, 0.35 + 0.45 * caustic);
        col = mix(col, uFoamColor, clamp(shoreFoam * 0.65 + smoothstep(0.82, 1.0, caustic) * 0.35, 0.0, 1.0));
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
    new THREE.CylinderGeometry(4.3, 4.9, 0.28, 20),
    makeMat(isAram ? 0x2a425b : 0x2c3645, { roughness: 0.62, metalness: 0.36 }),
  );
  disc.position.y = 0.14;
  disc.receiveShadow = true;

  const trim = new THREE.Mesh(
    new THREE.TorusGeometry(4.45, 0.12, 6, 24),
    makeMat(0xc8aa6e, { roughness: 0.35, metalness: 0.72 }),
  );
  trim.rotation.x = Math.PI / 2;
  trim.position.y = 0.28;

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(3.4, 4.15, 24),
    new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.3;

  pad.add(disc, trim, ring);

  // Official Riot Fountain Obelisk Tower (fountain_blue.glb / fountain_red.glb)
  const backDir = pos.x < 0 ? -1 : 1;
  const officialObelisk = worldModelBank.createFountainObeliskVisual(team);
  if (officialObelisk) {
    officialObelisk.position.set(backDir * 2.5, 0.2, -backDir * 2.5);
    officialObelisk.rotation.y = team === 'blue' ? Math.PI * 0.25 : -Math.PI * 0.75;
    pad.add(officialObelisk);
  } else {
    const obelisk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.85, 3.6, 6),
      makeMat(isAram ? 0x3b5978 : 0x45505e, { roughness: 0.65, metalness: 0.3 }),
    );
    obelisk.position.set(backDir * 2.5, 1.8, -backDir * 2.5);
    pad.add(obelisk);
  }

  return { group: pad, ring };
}

/**
 * Builds the official-textured, InstancedMesh-batched Summoner's Rift SRX Mid Lane
 * or Howling Abyss ARAM Bridge (< 14 static draw calls total for rock-solid 60 FPS!).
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
    // ===== HOWLING ABYSS (Official ARAM Bridge + Batched InstancedMesh Pillars + Poro!) =====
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

    // Main ARAM bridge deck (1 opaque draw call)
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(LANE_HALF_WIDTH * 2.15, 2.2, LANE_HALF_LENGTH * 2.25),
      makeMat(0xe2e8f0, { map: laneTex, roughness: 0.82, metalness: 0.14 }),
    );
    deck.position.set(0, -1.09, 0);
    deck.receiveShadow = true;
    laneGroup.add(deck);

    // Blue & Red ARAM base stonework plates (1 InstancedMesh = 1 draw call!)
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

    // Batched Freljord parapets, stone caps & ice rune strips (3 InstancedMeshes total!)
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

    // Batched Freljord pillars + caps + glowing ice braziers (10 each -> 3 InstancedMeshes!)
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
    // ===== SUMMONER'S RIFT SRX MID LANE (Single-Pass Baked Ground + InstancedMesh Cliffs/Trees!) =====
    const GROUND_SPAN = 148;
    const bakedGroundTex = createBakedSrGroundTexture(GROUND_SPAN);
    const groundMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(GROUND_SPAN, GROUND_SPAN),
      new THREE.MeshStandardMaterial({
        color: 0xf6f8f2,
        map: bakedGroundTex,
        roughness: 0.92,
        metalness: 0.03,
      }),
    );
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.position.y = 0.0;
    groundMesh.receiveShadow = true;
    group.add(groundMesh);

    // Animated Official-Style Summoner's Rift River crossing Mid Lane (1 draw call)
    const riverMat = createRiverShaderMaterial();
    animatedShaders.push(riverMat);
    const riverPlane = new THREE.Mesh(new THREE.PlaneGeometry(92, 7.6), riverMat);
    riverPlane.rotation.x = -Math.PI / 2;
    riverPlane.position.set(0, 0.035, 0);
    laneGroup.add(riverPlane);

    // Batched InstancedMesh Rift Cliffs, Moss Caps, Pine Trees & Rune Pillars (~8 draw calls total!)
    const segZs = [-30, -24.5, -19, -13.5, -8.5, 8.5, 13.5, 19, 24.5, 30];
    const cliffCount = segZs.length * 2;

    const cliffInst = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(2.15, 0),
      makeMat(0xffffff, { roughness: 0.92, flatShading: true }),
      cliffCount,
    );
    const subRockInst = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(1.15, 0),
      makeMat(0xffffff, { roughness: 0.94, flatShading: true }),
      cliffCount,
    );
    const mossCapInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(1.35, 1.75, 0.34, 7),
      makeMat(0x467f48, { roughness: 0.88, flatShading: true }),
      cliffCount,
    );
    cliffInst.receiveShadow = true;
    subRockInst.receiveShadow = true;
    mossCapInst.receiveShadow = true;

    const cOrderStone = new THREE.Color(0x6e7b70);
    const cChaosStone = new THREE.Color(0x5c6862);
    let cIdx = 0;
    for (const side of [-1, 1]) {
      for (const segZ of segZs) {
        const h = 1.65 + ((Math.abs(segZ) * 11) % 9) * 0.12;
        const baseX = side * (LANE_HALF_WIDTH + 2.35);

        dummy.position.set(baseX, h * 0.44, segZ);
        dummy.rotation.set(0, (segZ * 0.43) % Math.PI, 0);
        dummy.scale.set(0.95, h / 2.1, 1.38);
        dummy.updateMatrix();
        cliffInst.setMatrixAt(cIdx, dummy.matrix);
        cliffInst.setColorAt(cIdx, segZ < 0 ? cOrderStone : cChaosStone);

        dummy.position.set(baseX - side * 1.05, 0.52, segZ + 1.45);
        dummy.rotation.set(0, (segZ * 0.9) % Math.PI, 0);
        dummy.scale.set(1.0, 0.72, 1.15);
        dummy.updateMatrix();
        subRockInst.setMatrixAt(cIdx, dummy.matrix);
        subRockInst.setColorAt(cIdx, segZ < 0 ? cChaosStone : cOrderStone);

        dummy.position.set(baseX, h * 0.88, segZ);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0.92, 1, 1.32);
        dummy.updateMatrix();
        mossCapInst.setMatrixAt(cIdx, dummy.matrix);
        cIdx++;
      }
    }
    cliffInst.instanceMatrix.needsUpdate = true;
    subRockInst.instanceMatrix.needsUpdate = true;
    mossCapInst.instanceMatrix.needsUpdate = true;
    if (cliffInst.instanceColor) cliffInst.instanceColor.needsUpdate = true;
    if (subRockInst.instanceColor) subRockInst.instanceColor.needsUpdate = true;
    laneGroup.add(cliffInst, subRockInst, mossCapInst);

    // Batched Pine Trees (16 trunks + 48 foliage cones -> 2 InstancedMeshes!)
    const treeZs = [-27.5, -21, -15, -10.5, 10.5, 15, 21, 27.5];
    const treeCount = treeZs.length * 2;
    const trunkInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.2, 0.32, 1.5, 6),
      makeMat(0x4a3525, { roughness: 0.92 }),
      treeCount,
    );
    const foliageInst = new THREE.InstancedMesh(
      new THREE.ConeGeometry(1.5, 2.4, 7),
      makeMat(0xffffff, { roughness: 0.88, flatShading: true }),
      treeCount * 3,
    );
    const fCol1 = new THREE.Color(0x235432);
    const fCol2 = new THREE.Color(0x357541);
    const fCol3 = new THREE.Color(0x2a6239);

    let tIdx = 0;
    let fIdx = 0;
    for (const side of [-1, 1]) {
      for (const tz of treeZs) {
        const tx = side * (LANE_HALF_WIDTH + 4.35);
        dummy.position.set(tx, 0.75, tz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        trunkInst.setMatrixAt(tIdx++, dummy.matrix);

        // 3 stacked foliage cones per tree in one InstancedMesh
        const tiers: [number, number, number, THREE.Color][] = [
          [2.35, 1.1, 1.08, fCol1],
          [3.6, 0.84, 0.92, fCol2],
          [4.65, 0.52, 0.65, fCol3],
        ];
        for (const [py, sx, sy, col] of tiers) {
          dummy.position.set(tx, py, tz);
          dummy.rotation.set(0, fIdx * 0.7, 0);
          dummy.scale.set(sx, sy, sx);
          dummy.updateMatrix();
          foliageInst.setMatrixAt(fIdx, dummy.matrix);
          foliageInst.setColorAt(fIdx, col);
          fIdx++;
        }
      }
    }
    trunkInst.instanceMatrix.needsUpdate = true;
    foliageInst.instanceMatrix.needsUpdate = true;
    if (foliageInst.instanceColor) foliageInst.instanceColor.needsUpdate = true;
    laneGroup.add(trunkInst, foliageInst);

    // Batched Lane Rune Pillars (8 each -> 3 InstancedMeshes!)
    const runeZs = [-24, -10.4, 10.4, 24];
    const rCount = runeZs.length * 2;
    const colInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.32, 0.46, 2.6, 8),
      makeMat(0x5c665d, { roughness: 0.88 }),
      rCount,
    );
    const ringInst = new THREE.InstancedMesh(
      new THREE.TorusGeometry(0.4, 0.055, 6, 12),
      makeMat(0xc8aa6e, { roughness: 0.38, metalness: 0.65 }),
      rCount,
    );
    const gemInst = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(0.26, 0),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      rCount,
    );
    const cBlueGem = new THREE.Color(0x38bdf8);
    const cRedGem = new THREE.Color(0xef4444);

    let rIdx = 0;
    for (const side of [-1, 1]) {
      for (const pz of runeZs) {
        const px = side * (LANE_HALF_WIDTH + 0.75);
        dummy.scale.set(1, 1, 1);

        dummy.position.set(px, 1.3, pz);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        colInst.setMatrixAt(rIdx, dummy.matrix);

        dummy.position.set(px, 2.58, pz);
        dummy.rotation.set(Math.PI / 2, 0, 0);
        dummy.updateMatrix();
        ringInst.setMatrixAt(rIdx, dummy.matrix);

        dummy.position.set(px, 3.08, pz);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        gemInst.setMatrixAt(rIdx, dummy.matrix);
        gemInst.setColorAt(rIdx, pz < 0 ? cBlueGem : cRedGem);
        rIdx++;
      }
    }
    colInst.instanceMatrix.needsUpdate = true;
    ringInst.instanceMatrix.needsUpdate = true;
    gemInst.instanceMatrix.needsUpdate = true;
    if (gemInst.instanceColor) gemInst.instanceColor.needsUpdate = true;
    laneGroup.add(colInst, ringInst, gemInst);
  }

  // ===== INTERACTIVE WIND-SWAYING MID-LANE BRUSHES (1 SINGLE InstancedMesh for ALL blades!) =====
  const bladeGeo = new THREE.ConeGeometry(0.28, 1.28, 4);
  bladeGeo.scale(1.0, 1.0, 0.5);
  bladeGeo.translate(0, 0.62, 0);

  const brushSides = isAram ? [-1] : [-1, 1];
  const BLADES_PER_BRUSH = 24;
  const totalBlades = brushSides.length * BLADES_PER_BRUSH;

  const brushInst = new THREE.InstancedMesh(
    bladeGeo,
    makeMat(0xffffff, {
      roughness: 0.84,
      metalness: 0.04,
      emissive: isAram ? 0x1e3a8a : 0x0d2b15,
      emissiveIntensity: 0.22,
    }),
    totalBlades,
  );
  brushInst.castShadow = false;
  brushInst.receiveShadow = true;

  const padGeo = new THREE.CircleGeometry(2.55, 16);
  padGeo.rotateX(-Math.PI / 2);
  const padInst = new THREE.InstancedMesh(
    padGeo,
    new THREE.MeshBasicMaterial({
      color: isAram ? 0x0f2d52 : 0x13381c,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    brushSides.length,
  );

  const bColors = isAram
    ? [new THREE.Color(0x1d4ed8), new THREE.Color(0x3b82f6), new THREE.Color(0x93c5fd)]
    : [new THREE.Color(0x1c592d), new THREE.Color(0x2c7a3e), new THREE.Color(0x4ca350)];

  let bGlobalIdx = 0;
  brushSides.forEach((side, sIdx) => {
    const tCenter = side * (LANE_HALF_WIDTH - 1.15);
    const clusterWorld = laneToWorld(0, tCenter);

    dummy.position.set(tCenter, 0.05, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(0.46, 1, 1.05);
    dummy.updateMatrix();
    padInst.setMatrixAt(sIdx, dummy.matrix);

    const blades: BrushBladeInstance[] = [];
    for (let i = 0; i < BLADES_PER_BRUSH; i++) {
      const a = (i / BLADES_PER_BRUSH) * Math.PI * 2;
      const ringFactor = i < 9 ? 0.35 + (i % 3) * 0.12 : 0.72 + (i % 4) * 0.08;
      const sOff = Math.sin(a * 1.37 + i * 0.6) * 2.15 * ringFactor;
      const tOff = tCenter + Math.cos(a * 1.13 + i * 0.9) * 0.86 * ringFactor;
      const hScale = 0.72 + ((i * 7) % 6) * 0.1;
      const wScale = 0.9 + ((i * 5) % 4) * 0.16;
      const rotY = (i * 1.18) % (Math.PI * 2);
      const baseRotZ = (tOff - tCenter) * 0.24;
      const baseRotX = sOff * 0.09;

      const pos = new THREE.Vector3(tOff, 0.03, sOff);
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

      // Throttle instanced brush matrix updates to 30Hz (indistinguishable visually, 2x cheaper!)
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
          const amp = 0.08 + cluster.rustle * 0.22;
          const freq = 2.1 + cluster.rustle * 5.2;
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
