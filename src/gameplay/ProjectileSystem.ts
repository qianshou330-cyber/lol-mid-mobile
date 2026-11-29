import * as THREE from 'three';
import { disposeObject3D } from '../assets/ModelLoader';
import { vfxTextureBank } from '../assets/VfxTextureBank';
import type { CombatUnit, Team, WindWallSegment } from '../types/combat';
import type { ActiveProjectileInfo, CombatContext, ProjectileSpec } from './CombatContext';

interface LiveProjectile {
  spec: ProjectileSpec;
  position: THREE.Vector3;
  prevPosition: THREE.Vector3;
  isFirstTick: boolean;
  startY: number;
  initialDist: number;
  dirX: number;
  dirZ: number;
  traveled: number;
  returning: boolean;
  hitIds: Set<string>;
  mesh: THREE.Object3D;
  tetherMesh?: THREE.Group;
  trailTimer: number;
}

interface LiveWindWall extends WindWallSegment {
  origin: THREE.Vector3;
  dirX: number;
  dirZ: number;
  width: number;
  startDist: number;
  targetDist: number;
  sweepAge: number;
  sweepDuration: number;
  maxDuration: number;
  frontMat: THREE.MeshBasicMaterial;
  backMat: THREE.MeshBasicMaterial;
  glowMat: THREE.MeshBasicMaterial;
  crackMat: THREE.MeshBasicMaterial;
  curtainGroup: THREE.Group;
}

const SHARED_BOLT_PLANE_GEO = new THREE.PlaneGeometry(0.78, 2.35);
SHARED_BOLT_PLANE_GEO.userData = { shared: true };
const SHARED_ORB_PLANE_GEO = new THREE.PlaneGeometry(1.45, 1.45);
SHARED_ORB_PLANE_GEO.userData = { shared: true };

function createBoltMesh(spec: ProjectileSpec, s: number, glowTex: THREE.Texture | null): THREE.Group {
  const g = new THREE.Group();
  const trailTex = spec.vfxTex
    ? vfxTextureBank.get(spec.vfxTex)
    : vfxTextureBank.get('./assets/vfx/ezreal/q_trail.webp');

  const ribbon = new THREE.Mesh(
    SHARED_BOLT_PLANE_GEO,
    new THREE.MeshBasicMaterial({
      color: spec.color,
      map: trailTex ?? glowTex ?? undefined,
      alphaMap: vfxTextureBank.getEdgeFeatherAlphaMap() ?? undefined,
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  ribbon.scale.set(s, s, 1);
  ribbon.rotation.x = -Math.PI / 2;
  ribbon.position.z = -0.65 * s;

  // Crossed vertical trail plane so projectile reads crisply at steep isometric angles
  const vRibbon = new THREE.Mesh(SHARED_BOLT_PLANE_GEO, ribbon.material);
  vRibbon.scale.set(s * 0.85, s, 1);
  vRibbon.rotation.x = -Math.PI / 2;
  vRibbon.rotation.y = Math.PI * 0.42;
  vRibbon.position.z = -0.55 * s;

  const tip = new THREE.Sprite(
    new THREE.SpriteMaterial({
      color: 0xffffff,
      map: glowTex ?? undefined,
      alphaMap: vfxTextureBank.getRadialAlphaMap() ?? undefined,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  tip.scale.setScalar(0.95 * s);
  tip.position.z = 0.25 * s;
  g.add(ribbon, vRibbon, tip);
  return g;
}

function createOrbMesh(spec: ProjectileSpec, s: number, glowTex: THREE.Texture | null): THREE.Group {
  const g = new THREE.Group();
  const orbTex = spec.vfxTex
    ? vfxTextureBank.get(spec.vfxTex)
    : vfxTextureBank.get('./assets/vfx/common/glow.webp');
  const radialAlpha = vfxTextureBank.getRadialAlphaMap() ?? undefined;

  // Outer official textured aura sprite
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      color: spec.color,
      map: orbTex ?? glowTex ?? undefined,
      alphaMap: radialAlpha,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  sprite.scale.setScalar(1.48 * s);

  // Hot white-core additive sprite (replaces raw SphereGeometry!)
  const core = new THREE.Sprite(
    new THREE.SpriteMaterial({
      color: 0xffffff,
      map: glowTex ?? undefined,
      alphaMap: radialAlpha,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  core.scale.setScalar(0.76 * s);

  // Ground-parallel wake ribbon for readable flight velocity
  const wake = new THREE.Mesh(
    SHARED_BOLT_PLANE_GEO,
    new THREE.MeshBasicMaterial({
      color: spec.color,
      map: orbTex ?? glowTex ?? undefined,
      alphaMap: vfxTextureBank.getEdgeFeatherAlphaMap() ?? undefined,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  wake.scale.set(0.68 * s, 0.72 * s, 1);
  wake.rotation.x = -Math.PI / 2;
  wake.position.z = -0.75 * s;

  g.add(sprite, core, wake);
  return g;
}

function createProjectileMesh(spec: ProjectileSpec): THREE.Object3D {
  const s = spec.scale ?? 1;
  const glowTex = vfxTextureBank.get('./assets/vfx/common/glow.webp');
  const radialAlpha = vfxTextureBank.getRadialAlphaMap() ?? undefined;

  switch (spec.shape) {
    case 'tornado': {
      // Official 3D Yasuo Q3 Tempest Tornado: inverted helical cone + inner core + swirling gust ring + ground dust!
      const g = new THREE.Group();
      const swirlTex = vfxTextureBank.get('./assets/vfx/yasuo/wind_swirl.webp');
      const blendTex = vfxTextureBank.get('./assets/vfx/yasuo/tornado_blend.webp');
      const mainTex = vfxTextureBank.get('./assets/vfx/yasuo/windwall_main.webp');

      // Inverted conical vortex funnel (wide top, narrow base)
      const outerCone = new THREE.Mesh(
        new THREE.CylinderGeometry(1.45 * s, 0.34 * s, 3.25 * s, 18, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0xbef2ff,
          map: mainTex ?? blendTex ?? swirlTex ?? undefined,
          transparent: true,
          opacity: 0.88,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      outerCone.position.y = 1.65 * s;

      const innerCore = new THREE.Mesh(
        new THREE.CylinderGeometry(0.86 * s, 0.22 * s, 2.9 * s, 14, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0xf0f9ff,
          map: blendTex ?? swirlTex ?? undefined,
          transparent: true,
          opacity: 0.84,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      innerCore.position.y = 1.48 * s;

      const midSpiral = new THREE.Mesh(
        new THREE.CylinderGeometry(1.72 * s, 0.72 * s, 1.55 * s, 16, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0x7dd3fc,
          map: swirlTex ?? mainTex ?? undefined,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      midSpiral.position.y = 1.85 * s;

      const groundVortex = new THREE.Mesh(
        new THREE.PlaneGeometry(3.3 * s, 3.3 * s),
        new THREE.MeshBasicMaterial({
          color: 0x7dd3fc,
          map: swirlTex ?? undefined,
          alphaMap: radialAlpha,
          transparent: true,
          opacity: 0.86,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      groundVortex.rotation.x = -Math.PI / 2;
      groundVortex.position.y = 0.08;

      g.add(outerCone, innerCore, midSpiral, groundVortex);
      return g;
    }

    case 'shuriken': {
      // Official Riot Zed / Akali spinning shuriken texture blade + luminous crimson spin ring (zero primitive Cone/Cylinder!)
      const g = new THREE.Group();
      const shuriTex = spec.vfxTex
        ? vfxTextureBank.get(spec.vfxTex)
        : vfxTextureBank.get('./assets/vfx/zed/shuriken.webp');
      const ringTex = vfxTextureBank.get('./assets/vfx/common/ring.webp');

      const blade = new THREE.Mesh(
        SHARED_ORB_PLANE_GEO,
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          map: shuriTex ?? glowTex ?? undefined,
          alphaMap: radialAlpha,
          transparent: true,
          opacity: 0.96,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      blade.scale.setScalar(1.38 * s);
      blade.rotation.x = -Math.PI / 2;

      const spinRing = new THREE.Mesh(
        SHARED_ORB_PLANE_GEO,
        new THREE.MeshBasicMaterial({
          color: spec.color,
          map: ringTex ?? glowTex ?? undefined,
          alphaMap: radialAlpha,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      spinRing.scale.setScalar(1.52 * s);
      spinRing.rotation.x = -Math.PI / 2;
      spinRing.position.y = -0.03;

      g.add(blade, spinRing);
      return g;
    }

    case 'crescent': {
      // Official Ezreal R Trueshot Barrage / Riven R2 Wind Slash crescent wave (layered official textures, zero Torus!)
      const g = new THREE.Group();
      const tex = spec.vfxTex
        ? vfxTextureBank.get(spec.vfxTex)
        : vfxTextureBank.get('./assets/vfx/ezreal/r_bow.webp');
      const glowArcTex = vfxTextureBank.get('./assets/vfx/ezreal/r_glow.webp') ?? glowTex;

      const arc = new THREE.Mesh(
        new THREE.PlaneGeometry(4.0 * s, 2.55 * s),
        new THREE.MeshBasicMaterial({
          color: spec.color,
          map: tex ?? undefined,
          alphaMap: radialAlpha,
          transparent: true,
          opacity: 0.96,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      arc.rotation.x = -Math.PI / 2;
      arc.rotation.z = Math.PI;

      const hotCore = new THREE.Mesh(
        new THREE.PlaneGeometry(3.2 * s, 1.55 * s),
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          map: glowArcTex ?? undefined,
          alphaMap: radialAlpha,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      hotCore.rotation.x = -Math.PI / 2;
      hotCore.position.y = 0.05;
      g.add(arc, hotCore);
      return g;
    }

    case 'wand': {
      // Lux W Prismatic Barrier official luminous prism flare + rotating radiant beam (zero Cylinder!)
      const g = new THREE.Group();
      const flareTex = spec.vfxTex
        ? vfxTextureBank.get(spec.vfxTex)
        : vfxTextureBank.get('./assets/vfx/lux/e_flare.webp');
      const coreTex = vfxTextureBank.get('./assets/vfx/lux/r_core.webp') ?? glowTex;

      const baton = new THREE.Mesh(
        SHARED_BOLT_PLANE_GEO,
        new THREE.MeshBasicMaterial({
          color: 0xfef08a,
          map: coreTex ?? undefined,
          alphaMap: vfxTextureBank.getEdgeFeatherAlphaMap() ?? undefined,
          transparent: true,
          opacity: 0.94,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      baton.scale.set(0.65 * s, 0.82 * s, 1);
      baton.rotation.x = -Math.PI / 2;
      baton.rotation.z = Math.PI / 2;

      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          color: spec.color,
          map: flareTex ?? glowTex ?? undefined,
          alphaMap: radialAlpha,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      halo.scale.setScalar(1.95 * s);
      g.add(baton, halo);
      return g;
    }

    case 'bolt':
      return createBoltMesh(spec, s, glowTex);

    default:
      return createOrbMesh(spec, s, glowTex);
  }
}

/** 2D line segment intersection for Yasuo Wind Wall projectile blocking */
function segmentsIntersect2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number,
): boolean {
  const cross = (ux: number, uz: number, vx: number, vz: number) => ux * vz - uz * vx;
  const rX = bx - ax;
  const rZ = bz - az;
  const sX = dx - cx;
  const sZ = dz - cz;
  const denom = cross(rX, rZ, sX, sZ);
  if (Math.abs(denom) < 1e-6) return false;
  const qpx = cx - ax;
  const qpz = cz - az;
  const t = cross(qpx, qpz, sX, sZ) / denom;
  const u = cross(qpx, qpz, rX, rZ) / denom;
  return t >= -0.08 && t <= 1.08 && u >= -0.08 && u <= 1.08;
}

/** 2D distance from point (px, pz) to line segment [ax, az] - [bx, bz] for thick capsule Wind Wall blocking */
function distPointToSegment2D(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

function createProjectileTetherMesh(color: number, width: number, texPath?: string): THREE.Group {
  const tex = vfxTextureBank.get(texPath ?? './assets/vfx/common/glow.webp') ?? vfxTextureBank.get('./assets/vfx/common/glow.webp');
  const edgeAlpha = vfxTextureBank.getEdgeFeatherAlphaMap() ?? undefined;
  const g = new THREE.Group();
  const outerMat = new THREE.MeshBasicMaterial({
    color,
    map: tex ?? undefined,
    alphaMap: edgeAlpha,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.94,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    alphaMap: edgeAlpha,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.84,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const planeGeo = new THREE.PlaneGeometry(width, 1);
  const hRibbon = new THREE.Mesh(planeGeo, outerMat);
  hRibbon.rotation.x = -Math.PI / 2;
  const vRibbon = new THREE.Mesh(planeGeo.clone(), outerMat);
  vRibbon.rotation.x = -Math.PI / 2;
  vRibbon.rotation.y = Math.PI * 0.42;
  const coreRibbon = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.34, 1), coreMat);
  coreRibbon.rotation.x = -Math.PI / 2;
  coreRibbon.position.y = 0.03;
  g.add(hRibbon, vRibbon, coreRibbon);
  return g;
}

function syncProjectileTetherMesh(
  tether: THREE.Group,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): void {
  const dx = bx - ax;
  const dz = bz - az;
  const dist = Math.hypot(dx, dz);
  tether.position.set((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5);
  tether.rotation.y = dist > 0.001 ? Math.atan2(dx, dz) : 0;
  tether.scale.set(1, 1, Math.max(0.08, dist));
}

export class ProjectileSystem {
  private readonly scene: THREE.Scene;
  private readonly projectiles: LiveProjectile[] = [];
  private readonly windWalls: LiveWindWall[] = [];
  private wallSeq = 1;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  public getWindWalls(): readonly WindWallSegment[] {
    return this.windWalls;
  }

  public getActiveTetherCount(): number {
    let count = 0;
    for (let i = 0; i < this.projectiles.length; i++) {
      if (this.projectiles[i].tetherMesh) count++;
    }
    return count;
  }

  public getActiveProjectileInfo(): ActiveProjectileInfo[] {
    return this.projectiles.map((p) => ({
      team: p.spec.team,
      position: p.position,
      dirX: p.dirX,
      dirZ: p.dirZ,
      radius: p.spec.radius,
      kind: p.spec.kind,
    }));
  }

  public spawn(spec: ProjectileSpec): void {
    const mesh = createProjectileMesh(spec);
    const start = spec.origin.clone();
    start.y = spec.shape === 'tornado' ? 0.05 : Math.max(0.85, start.y);
    mesh.position.copy(start);
    mesh.rotation.y = Math.atan2(spec.dirX, spec.dirZ);
    this.scene.add(mesh);

    // Back-extend prevPosition by 0.35u along (-dirX, -dirZ) for linear/boomerang to eliminate point-blank tunneling!
    const prevPos = start.clone();
    if (spec.kind === 'linear' || spec.kind === 'boomerang') {
      prevPos.x -= spec.dirX * 0.35;
      prevPos.z -= spec.dirZ * 0.35;
    }

    let tetherMesh: THREE.Group | undefined;
    if (spec.tether) {
      tetherMesh = createProjectileTetherMesh(spec.tether.color, spec.tether.width, spec.tether.texPath);
      syncProjectileTetherMesh(
        tetherMesh,
        spec.owner.position.x,
        1.0,
        spec.owner.position.z,
        start.x,
        start.y,
        start.z,
      );
      this.scene.add(tetherMesh);
    }

    const initDist =
      spec.kind === 'homing' && spec.target
        ? Math.max(0.5, Math.hypot(spec.target.position.x - start.x, spec.target.position.z - start.z))
        : Math.max(1, spec.maxRange);

    this.projectiles.push({
      spec,
      position: start.clone(),
      prevPosition: prevPos,
      isFirstTick: true,
      startY: start.y,
      initialDist: initDist,
      dirX: spec.dirX,
      dirZ: spec.dirZ,
      traveled: 0,
      returning: false,
      hitIds: new Set(),
      mesh,
      tetherMesh,
      trailTimer: 0,
    });
  }

  /**
   * 1:1 Wild Rift Yasuo W Wind Wall:
   * - Dual curved 3D CylinderGeometry arc curtains with real scrolling windwall_main & windwall_dust UV flow
   * - Dark NormalBlending windwall_crack ground fissure + additive cyan energy strip beneath
   * - Pushes smoothly forward from Yasuo's palm (0.6u -> 3.4u over 0.28s), sweeping incoming projectiles immediately!
   */
  public spawnWindWall(
    team: Team,
    origin: THREE.Vector3,
    dirX: number,
    dirZ: number,
    width: number,
    duration: number,
  ): void {
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;
    const startDist = 0.6;
    const targetDist = 3.4;
    const center = new THREE.Vector3(origin.x + nx * startDist, 0, origin.z + nz * startDist);
    const px = -nz;
    const pz = nx;
    const half = width * 0.5 * 0.55;
    const start = new THREE.Vector3(center.x - px * half, 0, center.z - pz * half);
    const end = new THREE.Vector3(center.x + px * half, 0, center.z + pz * half);

    const mainTex = vfxTextureBank.get('./assets/vfx/yasuo/windwall_main.webp');
    const dustTex = vfxTextureBank.get('./assets/vfx/yasuo/windwall_dust.webp');
    const swirlTex = vfxTextureBank.get('./assets/vfx/yasuo/wind_swirl.webp');
    const crackTex = vfxTextureBank.get('./assets/vfx/yasuo/windwall_crack.webp');
    const glowTex = vfxTextureBank.get('./assets/vfx/common/glow.webp');
    const edgeAlpha = vfxTextureBank.getEdgeFeatherAlphaMap() ?? undefined;

    const group = new THREE.Group();
    const curtainGroup = new THREE.Group();

    // Gentle forward-bowed 3D arc (convex toward +Z cast direction)
    const arcRadius = Math.max(4.4, width * 1.18);
    const arcAngle = Math.min(Math.PI * 0.48, width / arcRadius);

    const frontMat = new THREE.MeshBasicMaterial({
      color: 0xbaf2ff,
      map: mainTex ?? swirlTex ?? undefined,
      alphaMap: edgeAlpha,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const frontGeo = new THREE.CylinderGeometry(arcRadius, arcRadius, 2.95, 22, 1, true, -arcAngle * 0.5, arcAngle);
    const frontArc = new THREE.Mesh(frontGeo, frontMat);
    frontArc.position.set(0, 1.48, -arcRadius + 0.14);

    const backMat = new THREE.MeshBasicMaterial({
      color: 0xe0f9ff,
      map: dustTex ?? mainTex ?? undefined,
      alphaMap: edgeAlpha,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const backGeo = new THREE.CylinderGeometry(
      arcRadius * 0.96,
      arcRadius * 0.96,
      2.65,
      20,
      1,
      true,
      -arcAngle * 0.48,
      arcAngle * 0.96,
    );
    const backArc = new THREE.Mesh(backGeo, backMat);
    backArc.position.set(0, 1.35, -arcRadius * 0.96 - 0.08);

    // Upper crest rim energy ribbon so Wind Wall silhouette pops vividly from isometric MOBA camera!
    const crestGeo = new THREE.CylinderGeometry(
      arcRadius + 0.06,
      arcRadius + 0.06,
      0.55,
      20,
      1,
      true,
      -arcAngle * 0.5,
      arcAngle,
    );
    const crestArc = new THREE.Mesh(
      crestGeo,
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        map: swirlTex ?? mainTex ?? undefined,
        alphaMap: edgeAlpha,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    crestArc.position.set(0, 2.55, -(arcRadius + 0.06) + 0.14);

    curtainGroup.add(frontArc, backArc, crestArc);

    // Cyan additive floor glow strip beneath the wind fissure
    const glowMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      map: glowTex ?? undefined,
      alphaMap: edgeAlpha,
      transparent: true,
      opacity: 0.68,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const baseGlow = new THREE.Mesh(new THREE.PlaneGeometry(width * 1.18, 1.95), glowMat);
    baseGlow.rotation.x = -Math.PI / 2;
    baseGlow.position.y = 0.055;

    // Dark NormalBlending official ground wind crack fissure (MUST use NormalBlending so dark fissures render crisply!)
    const crackMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: crackTex ?? undefined,
      alphaMap: edgeAlpha,
      transparent: true,
      opacity: 0.92,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const baseCrack = new THREE.Mesh(new THREE.PlaneGeometry(width * 1.14, 1.5), crackMat);
    baseCrack.rotation.x = -Math.PI / 2;
    baseCrack.position.y = 0.075;

    group.add(curtainGroup, baseGlow, baseCrack);
    group.position.copy(center);
    group.rotation.y = Math.atan2(nx, nz);
    curtainGroup.scale.set(0.55, 0.72, 1);
    this.scene.add(group);

    this.windWalls.push({
      id: `ww_${this.wallSeq++}`,
      team,
      origin: origin.clone(),
      dirX: nx,
      dirZ: nz,
      width,
      startDist,
      targetDist,
      sweepAge: 0,
      sweepDuration: 0.28,
      maxDuration: duration,
      center,
      start,
      end,
      normal: new THREE.Vector3(nx, 0, nz),
      remaining: duration,
      mesh: group,
      frontMat,
      backMat,
      glowMat,
      crackMat,
      curtainGroup,
    });
  }

  public update(dt: number, ctx: CombatContext): void {
    // Scroll shared Wind Wall UV textures smoothly when any wind wall is active
    if (this.windWalls.length > 0) {
      const mainTex = vfxTextureBank.get('./assets/vfx/yasuo/windwall_main.webp');
      const dustTex = vfxTextureBank.get('./assets/vfx/yasuo/windwall_dust.webp');
      const swirlTex = vfxTextureBank.get('./assets/vfx/yasuo/wind_swirl.webp');
      if (mainTex) {
        mainTex.offset.y = (mainTex.offset.y - dt * 1.45) % 1;
        mainTex.offset.x = (mainTex.offset.x + dt * 0.45) % 1;
      }
      if (dustTex) {
        dustTex.offset.y = (dustTex.offset.y - dt * 2.1) % 1;
        dustTex.offset.x = (dustTex.offset.x - dt * 0.65) % 1;
      }
      if (swirlTex) {
        swirlTex.offset.x = (swirlTex.offset.x + dt * 1.3) % 1;
      }
    }

    // Update Wind Walls: forward push sweep (0.6u -> 3.4u) + shimmering height + fade-out
    for (let i = this.windWalls.length - 1; i >= 0; i--) {
      const w = this.windWalls[i];
      w.remaining -= dt;
      w.sweepAge = Math.min(w.sweepDuration, w.sweepAge + dt);
      const u = Math.min(1, w.sweepAge / Math.max(0.01, w.sweepDuration));
      const easeOut = 1 - Math.pow(1 - u, 3);
      const curDist = w.startDist + (w.targetDist - w.startDist) * easeOut;
      const curWidth = w.width * (0.52 + 0.48 * easeOut);

      w.center.set(w.origin.x + w.dirX * curDist, 0, w.origin.z + w.dirZ * curDist);
      const px = -w.dirZ;
      const pz = w.dirX;
      const half = curWidth * 0.5;
      w.start.set(w.center.x - px * half, 0, w.center.z - pz * half);
      w.end.set(w.center.x + px * half, 0, w.center.z + pz * half);
      w.mesh.position.copy(w.center);

      const pulse = 0.96 + Math.sin(w.remaining * 11) * 0.045;
      const wScale = 0.52 + 0.48 * easeOut;
      const hScale = (0.72 + 0.28 * easeOut) * pulse;
      w.curtainGroup.scale.set(wScale, hScale, 1);

      const fade = w.remaining < 0.45 ? Math.max(0, w.remaining / 0.45) : 1;
      w.frontMat.opacity = 0.92 * fade;
      w.backMat.opacity = 0.72 * fade;
      w.glowMat.opacity = 0.68 * fade;
      w.crackMat.opacity = 0.92 * fade;

      if (w.remaining <= 0) {
        this.removeObj(w.mesh);
        this.windWalls.splice(i, 1);
      }
    }

    // Update Projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      const spec = p.spec;
      if (p.isFirstTick) {
        p.isFirstTick = false;
      } else {
        p.prevPosition.copy(p.position);
      }

      let expired = false;
      let reachedMaxRange = false;

      if (spec.kind === 'homing') {
        const tgt = spec.target;
        if (!tgt || !tgt.alive || tgt.isUntargetable()) {
          expired = true;
        } else {
          const dx = tgt.position.x - p.position.x;
          const dz = tgt.position.z - p.position.z;
          const dist = Math.hypot(dx, dz);
          const step = spec.speed * dt;
          if (dist > 0.01) {
            p.dirX = dx / dist;
            p.dirZ = dz / dist;
          }
          const targetY = 1.15;
          const willReachTarget = dist <= step + tgt.radius * 0.7;
          if (willReachTarget) {
            p.position.set(tgt.position.x, targetY, tgt.position.z);
          } else {
            p.position.x += p.dirX * step;
            p.position.z += p.dirZ * step;
            const remFrac = Math.max(0, Math.min(1, (dist - step) / Math.max(0.5, p.initialDist)));
            p.position.y = targetY + (p.startY - targetY) * remFrac;
          }

          // Caitlyn R Ace in the Hole: enemy allied champion standing in the flight path intercepts the shot!
          let intercepted = false;
          if (spec.interceptableByEnemyHeroes) {
            const segX = p.position.x - p.prevPosition.x;
            const segZ = p.position.z - p.prevPosition.z;
            const segLenSq = segX * segX + segZ * segZ;
            let bestBlocker: CombatUnit | null = null;
            let bestT = Infinity;
            for (const u of ctx.getEnemyUnits(spec.team)) {
              if (!u.alive || u.kind !== 'hero' || u.uid === tgt.uid || u.isUntargetable()) continue;
              let t = 1;
              if (segLenSq > 1e-6) {
                t = Math.max(
                  0,
                  Math.min(1, ((u.position.x - p.prevPosition.x) * segX + (u.position.z - p.prevPosition.z) * segZ) / segLenSq),
                );
              }
              const cx = p.prevPosition.x + segX * t;
              const cz = p.prevPosition.z + segZ * t;
              const d = Math.hypot(u.position.x - cx, u.position.z - cz);
              if (d <= spec.radius + u.radius + 0.18 && t < bestT) {
                bestT = t;
                bestBlocker = u;
              }
            }
            if (bestBlocker) {
              intercepted = true;
              p.position.set(bestBlocker.position.x, targetY, bestBlocker.position.z);
              if (!(spec.blockedByWindWall !== false && this.checkWindWallBlock(p, ctx))) {
                ctx.vfx.spawnPopup(bestBlocker.position, '替队友挡枪!', 'status');
                ctx.vfx.spawnRing(bestBlocker.position, 0.35, 2.5, 0xfef08a, 0.36, './assets/vfx/common/shockwave.webp');
                spec.onHit(bestBlocker, 0);
              }
              expired = true;
            }
          }

          if (!intercepted && willReachTarget) {
            if (!(spec.blockedByWindWall !== false && this.checkWindWallBlock(p, ctx))) {
              spec.onHit(tgt, 0);
            }
            expired = true;
          }
        }
      } else if (spec.kind === 'boomerang') {
        const step = spec.speed * dt;
        if (!p.returning) {
          p.position.x += p.dirX * step;
          p.position.z += p.dirZ * step;
          p.traveled += step;
          if (p.traveled >= spec.maxRange) {
            p.returning = true;
            p.hitIds.clear();
          }
        } else {
          const dx = spec.owner.position.x - p.position.x;
          const dz = spec.owner.position.z - p.position.z;
          const dist = Math.hypot(dx, dz);
          if (dist <= step + 0.9 || !spec.owner.alive) {
            spec.onReturn?.();
            expired = true;
          } else {
            p.dirX = dx / dist;
            p.dirZ = dz / dist;
            p.position.x += p.dirX * step;
            p.position.z += p.dirZ * step;
          }
        }
      } else {
        const step = spec.speed * dt;
        p.position.x += p.dirX * step;
        p.position.z += p.dirZ * step;
        p.traveled += step;
        if (p.traveled >= spec.maxRange) {
          reachedMaxRange = true;
        }
      }

      // Yasuo Wind Wall interception check (respects blockedByWindWall !== false for turret shots!)
      if (!expired && spec.blockedByWindWall !== false && this.checkWindWallBlock(p, ctx)) {
        expired = true;
      }

      // Swept segment-vs-circle collision test with +0.18u edge forgiveness & smallest parametric t sorting!
      if (!expired && (spec.kind === 'linear' || spec.kind === 'boomerang')) {
        const enemies = ctx.getEnemyUnits(spec.team);
        const maxHits = spec.kind === 'boomerang' ? (spec.maxHits ?? 99) : (spec.maxHits ?? 1);
        const segX = p.position.x - p.prevPosition.x;
        const segZ = p.position.z - p.prevPosition.z;
        const segLenSq = segX * segX + segZ * segZ;
        const hitCandidates: Array<{ unit: CombatUnit; t: number }> = [];

        for (const u of enemies) {
          if (!u.alive || u.isUntargetable() || p.hitIds.has(u.uid)) continue;
          if (u.kind === 'turret' || u.kind === 'inhibitor' || u.kind === 'nexus') {
            if (ctx.isStructureInvulnerable(u)) continue;
          }
          if (spec.ignoreMinions && u.kind === 'minion') continue;
          if (spec.pierceChampionsOnly && u.kind !== 'hero' && u.kind !== 'turret' && u.kind !== 'inhibitor' && u.kind !== 'nexus') continue;

          let t = 1;
          if (segLenSq > 1e-6) {
            t = Math.max(
              0,
              Math.min(1, ((u.position.x - p.prevPosition.x) * segX + (u.position.z - p.prevPosition.z) * segZ) / segLenSq),
            );
          }
          const cx = p.prevPosition.x + segX * t;
          const cz = p.prevPosition.z + segZ * t;
          const dist = Math.hypot(u.position.x - cx, u.position.z - cz);
          if (dist <= spec.radius + u.radius + 0.18) {
            hitCandidates.push({ unit: u, t });
          }
        }

        if (hitCandidates.length > 1) {
          hitCandidates.sort((a, b) => a.t - b.t);
        }

        for (let h = 0; h < hitCandidates.length; h++) {
          const u = hitCandidates[h].unit;
          if (!u.alive || p.hitIds.has(u.uid)) continue;
          const hitIndex = p.hitIds.size;
          p.hitIds.add(u.uid);
          spec.onHit(u, hitIndex);
          if (spec.kind === 'linear' && p.hitIds.size >= maxHits) {
            expired = true;
            break;
          }
        }
      }

      if (!expired && reachedMaxRange) {
        expired = true;
      }

      // Animate visual projectile, live 3D tether ribbon & cull distant off-screen projectiles cleanly
      const nearCam = ctx.isNearCamera(p.position, 30);
      p.mesh.visible = nearCam;
      p.mesh.position.copy(p.position);
      if (p.tetherMesh) {
        p.tetherMesh.visible = nearCam || ctx.isNearCamera(spec.owner.position, 30);
        syncProjectileTetherMesh(
          p.tetherMesh,
          spec.owner.position.x,
          1.0,
          spec.owner.position.z,
          p.position.x,
          Math.max(0.85, p.position.y),
          p.position.z,
        );
      }
      if (nearCam) {
        if (spec.shape === 'tornado' || spec.shape === 'shuriken' || spec.shape === 'wand') {
          p.mesh.rotation.y += dt * (spec.shape === 'tornado' ? 12.5 : 16);
        } else {
          p.mesh.rotation.y = Math.atan2(p.dirX, p.dirZ);
        }

        p.trailTimer -= dt;
        if (p.trailTimer <= 0 && (spec.shape === 'tornado' || spec.shape === 'crescent' || (spec.scale ?? 1) >= 1.15)) {
          p.trailTimer = 0.065;
          ctx.vfx.spawnBurst(
            p.position,
            spec.color,
            1,
            1.4,
            spec.vfxTex ?? './assets/vfx/common/glow.webp',
          );
        }
      }

      if (expired) {
        spec.onExpire?.();
        this.removeObj(p.mesh);
        if (p.tetherMesh) this.removeObj(p.tetherMesh);
        this.projectiles.splice(i, 1);
      }
    }
  }

  private checkWindWallBlock(p: LiveProjectile, ctx: CombatContext): boolean {
    const capsuleHalfThick = Math.max(0.75, p.spec.radius + 0.55);
    for (const wall of this.windWalls) {
      if (wall.team === p.spec.team) continue;
      const crossed =
        segmentsIntersect2D(
          p.prevPosition.x,
          p.prevPosition.z,
          p.position.x,
          p.position.z,
          wall.start.x,
          wall.start.z,
          wall.end.x,
          wall.end.z,
        ) ||
        distPointToSegment2D(p.position.x, p.position.z, wall.start.x, wall.start.z, wall.end.x, wall.end.z) <=
          capsuleHalfThick ||
        distPointToSegment2D(p.prevPosition.x, p.prevPosition.z, wall.start.x, wall.start.z, wall.end.x, wall.end.z) <=
          capsuleHalfThick;

      if (crossed) {
        ctx.vfx.spawnBurst(p.position, 0xbae6fd, 12, 6.2, './assets/vfx/yasuo/windwall_block.webp');
        ctx.vfx.spawnRing(p.position, 0.35, 2.15, 0x7dd3fc, 0.3, './assets/vfx/yasuo/windwall_block.webp');
        ctx.vfx.spawnPopup(p.position, '风墙格挡!', 'status');
        ctx.playSfx('skill_wind', undefined, p.position);
        return true;
      }
    }
    return false;
  }

  public clearAll(): void {
    for (const p of this.projectiles) {
      this.removeObj(p.mesh);
      if (p.tetherMesh) this.removeObj(p.tetherMesh);
    }
    this.projectiles.length = 0;
    for (const w of this.windWalls) this.removeObj(w.mesh);
    this.windWalls.length = 0;
  }

  private removeObj(obj: THREE.Object3D): void {
    this.scene.remove(obj);
    disposeObject3D(obj);
  }
}
