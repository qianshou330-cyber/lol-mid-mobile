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

export interface BuiltBattlefieldMap {
  root: THREE.Group;
  isCustomGlb: boolean;
  /** Per-frame update for flowing river shader, swaying brushes, and ambient rune glow */
  update?: (dt: number, heroPositions: THREE.Vector3[]) => void;
  /** Returns true when a world position is concealed inside one of the mid-lane river brushes */
  isInsideBrush?: (pos: THREE.Vector3) => boolean;
}

interface BrushCluster {
  worldPos: THREE.Vector3;
  radius: number;
  blades: THREE.Object3D[];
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
  },
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    map: opts?.map,
    roughness: opts?.roughness ?? 0.85,
    metalness: opts?.metalness ?? 0.08,
    emissive: opts?.emissive ?? 0x000000,
    emissiveIntensity: opts?.emissiveIntensity ?? 0,
    transparent: opts?.transparent ?? false,
    opacity: opts?.opacity ?? 1,
  });
}

/** Creates a custom lightweight GLSL water shader for Summoner's Rift Mid-Lane River */
function createRiverShaderMaterial(isAram: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uDeepColor: { value: new THREE.Color(isAram ? 0x082f49 : 0x0e4d64) },
      uShallowColor: { value: new THREE.Color(isAram ? 0x38bdf8 : 0x22a6b3) },
      uFoamColor: { value: new THREE.Color(isAram ? 0xe0f2fe : 0xc7f9f5) },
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
        // River flows along vUv.x (perpendicular to mid lane)
        vec2 flowUv = vec2(vUv.x * 16.0 - uTime * 0.55, vUv.y * 2.6);
        float w1 = wave(flowUv, uTime);
        float w2 = wave(flowUv * 1.65 + vec2(3.1, 1.7), -uTime * 0.8);
        float caustic = smoothstep(0.35, 1.15, (w1 + w2) * 0.5 + 0.5);

        // Soft bank fade along vUv.y edges (0 and 1) and across center mid-lane road stone crossing
        float edgeY = min(vUv.y, 1.0 - vUv.y);
        float bankAlpha = smoothstep(0.0, 0.22, edgeY);
        float shoreFoam = smoothstep(0.24, 0.06, edgeY) * (0.45 + 0.55 * caustic);

        // Keep mid-lane stone center slightly shallower so official carved stone road shines through!
        float midDist = abs(vUv.x - 0.5);
        float midFade = smoothstep(0.03, 0.16, midDist);
        float alpha = bankAlpha * mix(0.22, 0.76, midFade);

        vec3 col = mix(uDeepColor, uShallowColor, 0.35 + 0.45 * caustic);
        col = mix(col, uFoamColor, clamp(shoreFoam * 0.65 + smoothstep(0.82, 1.0, caustic) * 0.35, 0.0, 1.0));

        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

let cachedSquareFeatherAlpha: THREE.CanvasTexture | null = null;
function getSquareFeatherAlpha(): THREE.CanvasTexture | undefined {
  if (cachedSquareFeatherAlpha) return cachedSquareFeatherAlpha;
  if (typeof document === 'undefined') return undefined;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  const img = ctx.createImageData(size, size);
  const smoothstep = (e0: number, e1: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };
  for (let y = 0; y < size; y++) {
    const v = y / (size - 1);
    const fy = smoothstep(0.0, 0.14, v) * smoothstep(1.0, 0.86, v);
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1);
      const fx = smoothstep(0.0, 0.14, u) * smoothstep(1.0, 0.86, u);
      const val = Math.round(fx * fy * 255);
      const i = (y * size + x) * 4;
      img.data[i] = val;
      img.data[i + 1] = val;
      img.data[i + 2] = val;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.userData = { shared: true };
  cachedSquareFeatherAlpha = tex;
  return tex;
}

/**
 * Creates a shadow-receiving, sRGB-accurate official SRX terrain tile using MeshStandardMaterial
 * plus a soft edge-feathered alphaMap so tiles blend seamlessly under Three.js ACES daylight lighting.
 */
function createFeatheredGroundPlane(
  width: number,
  height: number,
  tex: THREE.Texture,
  tint = 0xffffff,
): THREE.Mesh {
  const mat = new THREE.MeshStandardMaterial({
    color: tint,
    map: tex,
    alphaMap: getSquareFeatherAlpha(),
    transparent: true,
    depthWrite: false,
    roughness: 0.9,
    metalness: 0.04,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;
  return mesh;
}

/** Creates ornate Blue & Red Fountain Heal Platforms */
function createFountainPad(pos: THREE.Vector3, color: number, isAram: boolean): {
  group: THREE.Group;
  ring: THREE.Mesh;
} {
  const pad = new THREE.Group();
  pad.position.copy(pos);

  const disc = new THREE.Mesh(
    new THREE.CylinderGeometry(4.3, 4.9, 0.28, 24),
    makeMat(isAram ? 0x2a425b : 0x2c3645, { roughness: 0.62, metalness: 0.36 }),
  );
  disc.position.y = 0.14;
  disc.receiveShadow = true;

  const trim = new THREE.Mesh(
    new THREE.TorusGeometry(4.45, 0.12, 8, 32),
    makeMat(0xc8aa6e, { roughness: 0.35, metalness: 0.72 }),
  );
  trim.rotation.x = Math.PI / 2;
  trim.position.y = 0.28;

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(3.4, 4.15, 32),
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

  // Rear fountain obelisk statue
  const obelisk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.45, 0.85, 3.6, 6),
    makeMat(isAram ? 0x3b5978 : 0x45505e, { roughness: 0.65, metalness: 0.3 }),
  );
  const backDir = pos.x < 0 ? -1 : 1;
  obelisk.position.set(backDir * 2.5, 1.8, -backDir * 2.5);
  obelisk.castShadow = true;

  const orb = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.52, 0),
    makeMat(color, { emissive: color, emissiveIntensity: 1.6, roughness: 0.15 }),
  );
  orb.position.set(backDir * 2.5, 4.1, -backDir * 2.5);

  pad.add(disc, trim, ring, obelisk, orb);
  return { group: pad, ring };
}

/**
 * Builds the official-textured Summoner's Rift SRX Mid Lane (or Howling Abyss ARAM Bridge)
 * aligned 1-to-1 with our diagonal LANE_DIR / LANE_PERP arena constants.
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

  if (isAram) {
    // ===== HOWLING ABYSS (Official ARAM Bridge Textures) =====
    const abyssFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(180, 180),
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

    // Main ARAM bridge deck
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(LANE_HALF_WIDTH * 2.15, 2.2, LANE_HALF_LENGTH * 2.25),
      makeMat(0xe2e8f0, { map: laneTex, roughness: 0.82, metalness: 0.14 }),
    );
    deck.position.set(0, -1.09, 0);
    deck.receiveShadow = true;
    laneGroup.add(deck);

    // Blue & Red ARAM base stonework plates
    if (baseTex) {
      for (const sEnd of [-30, 30]) {
        const basePlate = createFeatheredGroundPlane(18, 18, baseTex, 0xe2e8f0);
        basePlate.position.set(0, 0.03, sEnd);
        laneGroup.add(basePlate);
      }
    }

    // Freljord carved stone parapet walls along both sides of the bridge
    const wallMat = makeMat(0x94a3b8, { map: wallTex, roughness: 0.82, metalness: 0.16 });
    const trimStoneMat = makeMat(0x64748b, { map: wallTex, roughness: 0.78, metalness: 0.2 });
    const iceRuneMat = makeMat(0x38bdf8, { emissive: 0x0284c7, emissiveIntensity: 0.7, roughness: 0.35 });
    for (const side of [-1, 1]) {
      const parapet = new THREE.Mesh(
        new THREE.BoxGeometry(1.75, 1.55, LANE_HALF_LENGTH * 2.2),
        wallMat,
      );
      parapet.position.set(side * (LANE_HALF_WIDTH + 0.9), 0.72, 0);
      parapet.castShadow = true;
      parapet.receiveShadow = true;
      laneGroup.add(parapet);

      // Chiseled frosty parapet top ledge + subtle icy glowing seam
      const ledgeCap = new THREE.Mesh(
        new THREE.BoxGeometry(1.98, 0.24, LANE_HALF_LENGTH * 2.2),
        trimStoneMat,
      );
      ledgeCap.position.set(side * (LANE_HALF_WIDTH + 0.9), 1.58, 0);
      ledgeCap.receiveShadow = true;
      const runeStrip = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 0.14, LANE_HALF_LENGTH * 2.15),
        iceRuneMat,
      );
      runeStrip.position.set(side * (LANE_HALF_WIDTH + 0.06), 1.15, 0);
      laneGroup.add(ledgeCap, runeStrip);

      // Ornate Freljord carved stone pillars & ice braziers
      for (const pz of [-24, -12, 0, 12, 24]) {
        const pillar = new THREE.Mesh(
          new THREE.BoxGeometry(1.45, 2.8, 1.45),
          wallMat,
        );
        pillar.position.set(side * (LANE_HALF_WIDTH + 1.15), 1.4, pz);
        pillar.castShadow = true;
        const cap = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.24, 1.68), trimStoneMat);
        cap.position.set(side * (LANE_HALF_WIDTH + 1.15), 2.86, pz);
        const gemColor = pz < 0 ? 0x38bdf8 : pz > 0 ? 0xf97316 : 0x7dd3fc;
        const flame = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.4, 0),
          makeMat(gemColor, { emissive: gemColor, emissiveIntensity: 1.75 }),
        );
        flame.position.set(side * (LANE_HALF_WIDTH + 1.15), 3.45, pz);
        laneGroup.add(pillar, cap, flame);
      }
    }
  } else {
    // ===== SUMMONER'S RIFT SRX MID LANE (Official Hand-Painted Riot Textures!) =====
    const jungleTex = !isInline
      ? loadMapTex('./assets/world/map/sr_jungle_ground.webp', { repeatX: 4, repeatY: 4 })
      : undefined;
    const midGroundTex = !isInline
      ? loadMapTex('./assets/world/map/sr_midlane_ground.webp')
      : undefined;
    const baseBlueTex = !isInline
      ? loadMapTex('./assets/world/map/sr_base_blue.webp')
      : undefined;
    const baseRedTex = !isInline
      ? loadMapTex('./assets/world/map/sr_base_red.webp')
      : undefined;

    // Wide Rift outer forest/jungle ground
    const outerGround = new THREE.Mesh(
      new THREE.PlaneGeometry(165, 165),
      makeMat(0xdce6d2, { map: jungleTex, roughness: 0.94, metalness: 0.03 }),
    );
    outerGround.rotation.x = -Math.PI / 2;
    outerGround.position.y = -0.02;
    outerGround.receiveShadow = true;
    group.add(outerGround);

    // Core Official SRX Mid Lane (already oriented Bottom-Left -> Top-Right diagonal!)
    if (midGroundTex) {
      // Main center tile covers [-29, +29] world X/Z with full daylight + real shadows!
      const midPlane = createFeatheredGroundPlane(60, 60, midGroundTex, 0xf6f8f2);
      midPlane.position.set(0, 0.02, 0);
      group.add(midPlane);

      // Extension base stonework plates toward Blue & Red fountains
      if (baseBlueTex) {
        const blueBase = createFeatheredGroundPlane(30, 30, baseBlueTex, 0xf2f6fa);
        const bp = laneToWorld(-27, 0);
        blueBase.position.set(bp.x, 0.028, bp.z);
        group.add(blueBase);
      }

      if (baseRedTex) {
        const redBase = createFeatheredGroundPlane(30, 30, baseRedTex, 0xf6f0f0);
        const rp = laneToWorld(27, 0);
        redBase.position.set(rp.x, 0.028, rp.z);
        group.add(redBase);
      }
    }

    // Animated Official-Style Summoner's Rift River crossing Mid Lane
    const riverMat = createRiverShaderMaterial(false);
    animatedShaders.push(riverMat);
    const riverPlane = new THREE.Mesh(new THREE.PlaneGeometry(92, 7.6), riverMat);
    riverPlane.rotation.x = -Math.PI / 2;
    riverPlane.position.set(0, 0.045, 0);
    laneGroup.add(riverPlane);

    // Sculpted Angular Rift Cliffs & Layered Pine Trees flanking +/- LANE_HALF_WIDTH (matches Vayne E wall-stun!)
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x646f64,
      roughness: 0.9,
      metalness: 0.05,
      flatShading: true,
    });
    const darkRockMat = new THREE.MeshStandardMaterial({
      color: 0x4f5a53,
      roughness: 0.92,
      metalness: 0.04,
      flatShading: true,
    });
    const mossCapMat = new THREE.MeshStandardMaterial({
      color: 0x3f7342,
      roughness: 0.86,
      metalness: 0.03,
      flatShading: true,
    });
    const treeMat1 = new THREE.MeshStandardMaterial({ color: 0x255734, roughness: 0.9, flatShading: true });
    const treeMat2 = new THREE.MeshStandardMaterial({ color: 0x367542, roughness: 0.86, flatShading: true });
    const trunkMat = makeMat(0x4a3525, { roughness: 0.92 });
    const trimMat = makeMat(0xc8aa6e, { roughness: 0.38, metalness: 0.65 });

    for (const side of [-1, 1]) {
      // Faceted low-poly Rift cliff ledges outside corridor (leaving river mouths open at |z| < 5.5)
      for (const segZ of [-30, -24.5, -19, -13.5, -8.5, 8.5, 13.5, 19, 24.5, 30]) {
        const h = 1.65 + ((Math.abs(segZ) * 11) % 9) * 0.12;
        const baseX = side * (LANE_HALF_WIDTH + 2.35);

        const cliff = new THREE.Mesh(
          new THREE.DodecahedronGeometry(2.15, 0),
          segZ < 0 ? rockMat : darkRockMat,
        );
        cliff.scale.set(0.95, h / 2.1, 1.38);
        cliff.position.set(baseX, h * 0.44, segZ);
        cliff.rotation.y = (segZ * 0.43) % Math.PI;
        cliff.castShadow = true;
        cliff.receiveShadow = true;
        laneGroup.add(cliff);

        // Secondary smaller angular boulder for organic silhouette
        const subRock = new THREE.Mesh(
          new THREE.DodecahedronGeometry(1.15, 0),
          segZ < 0 ? darkRockMat : rockMat,
        );
        subRock.scale.set(1.0, 0.72, 1.15);
        subRock.position.set(baseX - side * 1.05, 0.52, segZ + 1.45);
        subRock.rotation.y = (segZ * 0.9) % Math.PI;
        subRock.castShadow = true;
        subRock.receiveShadow = true;
        laneGroup.add(subRock);

        const mossCap = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.75, 0.34, 7), mossCapMat);
        mossCap.scale.set(0.92, 1, 1.32);
        mossCap.position.set(baseX, h * 0.88, segZ);
        mossCap.receiveShadow = true;
        laneGroup.add(mossCap);
      }

      // Lush multi-tier Rift pine trees perched atop the jungle cliffs
      for (const tz of [-27.5, -21, -15, -10.5, 10.5, 15, 21, 27.5]) {
        const tx = side * (LANE_HALF_WIDTH + 4.35);
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.32, 1.5, 6), trunkMat);
        trunk.position.set(tx, 0.75, tz);
        const f1 = new THREE.Mesh(new THREE.ConeGeometry(1.65, 2.6, 7), treeMat1);
        f1.position.set(tx, 2.35, tz);
        const f2 = new THREE.Mesh(new THREE.ConeGeometry(1.25, 2.2, 7), treeMat2);
        f2.position.set(tx, 3.6, tz);
        const f3 = new THREE.Mesh(new THREE.ConeGeometry(0.75, 1.5, 7), treeMat1);
        f3.position.set(tx, 4.65, tz);
        f1.castShadow = true;
        f2.castShadow = true;
        laneGroup.add(trunk, f1, f2, f3);
      }

      // Ornate Rift lane rune pillars (blue south / red north)
      for (const pz of [-24, -10.4, 10.4, 24]) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.46, 2.6, 8), rockMat);
        col.position.set(side * (LANE_HALF_WIDTH + 0.75), 1.3, pz);
        col.castShadow = true;
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.055, 6, 14), trimMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(side * (LANE_HALF_WIDTH + 0.75), 2.58, pz);
        const gemColor = pz < 0 ? 0x38bdf8 : 0xef4444;
        const gem = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.26, 0),
          makeMat(gemColor, { emissive: gemColor, emissiveIntensity: 1.55 }),
        );
        gem.position.set(side * (LANE_HALF_WIDTH + 0.75), 3.08, pz);
        laneGroup.add(col, ring, gem);
      }
    }
  }

  // ===== INTERACTIVE WIND-SWAYING MID-LANE BRUSHES (Organic Dense LoL River Brush Clumps!) =====
  const bladeGeo = new THREE.ConeGeometry(0.28, 1.28, 5);
  bladeGeo.scale(1.0, 1.0, 0.52);
  bladeGeo.translate(0, 0.62, 0);
  const brushMatDeep = makeMat(isAram ? 0x1d4ed8 : 0x1c592d, {
    roughness: 0.88,
    metalness: 0.04,
    emissive: isAram ? 0x1e3a8a : 0x0d2b15,
    emissiveIntensity: 0.25,
  });
  const brushMatMid = makeMat(isAram ? 0x3b82f6 : 0x2c7a3e, {
    roughness: 0.84,
    metalness: 0.04,
  });
  const brushMatTip = makeMat(isAram ? 0x93c5fd : 0x4ca350, {
    roughness: 0.8,
    metalness: 0.04,
  });
  const brushPadMat = new THREE.MeshBasicMaterial({
    color: isAram ? 0x0f2d52 : 0x13381c,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const brushSides = isAram ? [-1] : [-1, 1];
  for (const side of brushSides) {
    const tCenter = side * (LANE_HALF_WIDTH - 1.15);
    const clusterWorld = laneToWorld(0, tCenter);

    // Soft mossy oval ground patch under the brush clump
    const pad = new THREE.Mesh(new THREE.CircleGeometry(2.55, 20), brushPadMat);
    pad.rotation.x = -Math.PI / 2;
    pad.scale.set(0.46, 1.05, 1);
    pad.position.set(tCenter, 0.055, 0);
    laneGroup.add(pad);

    const blades: THREE.Object3D[] = [];
    // Dense organic 3-row oval cluster of tilted swaying grass tufts (26 blades per brush)
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2;
      const ringFactor = i < 10 ? 0.35 + (i % 3) * 0.12 : 0.72 + (i % 4) * 0.08;
      const sOff = Math.sin(a * 1.37 + i * 0.6) * 2.2 * ringFactor;
      const tOff = tCenter + Math.cos(a * 1.13 + i * 0.9) * 0.88 * ringFactor;
      const mat = i % 3 === 0 ? brushMatDeep : i % 3 === 1 ? brushMatMid : brushMatTip;
      const blade = new THREE.Mesh(bladeGeo, mat);
      blade.position.set(tOff, 0.03, sOff);
      const hScale = 0.72 + ((i * 7) % 6) * 0.1;
      const wScale = 0.9 + ((i * 5) % 4) * 0.16;
      blade.scale.set(wScale, hScale, wScale);
      blade.rotation.y = (i * 1.18) % (Math.PI * 2);
      // Slight natural outward lean from clump center
      const baseRotZ = (tOff - tCenter) * 0.24;
      const baseRotX = sOff * 0.09;
      blade.rotation.z = baseRotZ;
      blade.rotation.x = baseRotX;
      blade.userData = { baseRotZ, baseRotX };
      blade.castShadow = true;
      laneGroup.add(blade);
      blades.push(blade);
    }
    brushClusters.push({
      worldPos: clusterWorld,
      radius: 2.85,
      blades,
      phaseOffset: side > 0 ? 1.7 : 0,
      rustle: 0,
    });
  }

  // ===== BLUE & RED FOUNTAINS =====
  const blueFountain = createFountainPad(BLUE_FOUNTAIN_POS, 0x38bdf8, isAram);
  const redFountain = createFountainPad(RED_FOUNTAIN_POS, 0xef4444, isAram);
  group.add(blueFountain.group, redFountain.group);
  animatedRings.push(blueFountain.ring, redFountain.ring);

  let elapsed = 0;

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
        cluster.rustle += (targetRustle - cluster.rustle) * Math.min(1, dt * 8);
        const amp = 0.08 + cluster.rustle * 0.22;
        const freq = 2.1 + cluster.rustle * 5.2;
        for (let i = 0; i < cluster.blades.length; i++) {
          const b = cluster.blades[i];
          const baseZ = (b.userData?.baseRotZ as number) ?? 0;
          const baseX = (b.userData?.baseRotX as number) ?? 0;
          b.rotation.z = baseZ + Math.sin(elapsed * freq + cluster.phaseOffset + i * 0.55) * amp;
          b.rotation.x = baseX + Math.cos(elapsed * (freq * 0.8) + i * 0.4) * (amp * 0.6);
        }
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
