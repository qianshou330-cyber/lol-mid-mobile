import * as THREE from 'three';
import { disposeObject3D } from '../assets/ModelLoader';
import { vfxTextureBank } from '../assets/VfxTextureBank';
import type { CombatUnit, Team, WindWallSegment } from '../types/combat';
import type { ActiveProjectileInfo, CombatContext, ProjectileSpec } from './CombatContext';

interface LiveProjectile {
  spec: ProjectileSpec;
  position: THREE.Vector3;
  prevPosition: THREE.Vector3;
  dirX: number;
  dirZ: number;
  traveled: number;
  returning: boolean;
  hitIds: Set<string>;
  mesh: THREE.Object3D;
  trailTimer: number;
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
      // Official Yasuo Q3 Tempest Tornado: layered swirling wind cone + outer vortex + ground swirl!
      const g = new THREE.Group();
      const swirlTex = vfxTextureBank.get('./assets/vfx/yasuo/wind_swirl.webp');
      const blendTex = vfxTextureBank.get('./assets/vfx/yasuo/tornado_blend.webp');

      const outerCone = new THREE.Mesh(
        new THREE.ConeGeometry(1.1 * s, 2.9 * s, 14, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0xbae6fd,
          map: swirlTex ?? undefined,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      outerCone.rotation.x = Math.PI;
      outerCone.position.y = 1.45 * s;

      const innerCyl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.65 * s, 0.25 * s, 2.5 * s, 12, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0xe0f2fe,
          map: blendTex ?? swirlTex ?? undefined,
          transparent: true,
          opacity: 0.78,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      innerCyl.position.y = 1.25 * s;

      const groundVortex = new THREE.Mesh(
        new THREE.PlaneGeometry(2.8 * s, 2.8 * s),
        new THREE.MeshBasicMaterial({
          color: 0x7dd3fc,
          map: swirlTex ?? undefined,
          alphaMap: radialAlpha,
          transparent: true,
          opacity: 0.82,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      groundVortex.rotation.x = -Math.PI / 2;
      groundVortex.position.y = 0.08;

      g.add(outerCone, innerCyl, groundVortex);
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
  return t >= -0.05 && t <= 1.05 && u >= -0.05 && u <= 1.05;
}

export class ProjectileSystem {
  private readonly scene: THREE.Scene;
  private readonly projectiles: LiveProjectile[] = [];
  private readonly windWalls: WindWallSegment[] = [];
  private wallSeq = 1;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  public getWindWalls(): readonly WindWallSegment[] {
    return this.windWalls;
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

    this.projectiles.push({
      spec,
      position: start.clone(),
      prevPosition: start.clone(),
      dirX: spec.dirX,
      dirZ: spec.dirZ,
      traveled: 0,
      returning: false,
      hitIds: new Set(),
      mesh,
      trailTimer: 0,
    });
  }

  /**
   * Spawns Yasuo's Wind Wall textured with official windwall_dust + glowing ground wind crack!
   */
  public spawnWindWall(
    team: Team,
    origin: THREE.Vector3,
    dirX: number,
    dirZ: number,
    width: number,
    duration: number,
  ): void {
    const center = new THREE.Vector3(origin.x + dirX * 2.8, 0, origin.z + dirZ * 2.8);
    const px = -dirZ;
    const pz = dirX;
    const half = width * 0.5;
    const start = new THREE.Vector3(center.x - px * half, 0, center.z - pz * half);
    const end = new THREE.Vector3(center.x + px * half, 0, center.z + pz * half);

    const dustTex = vfxTextureBank.get('./assets/vfx/yasuo/windwall_dust.webp');
    const swirlTex = vfxTextureBank.get('./assets/vfx/yasuo/wind_swirl.webp');
    const crackTex = vfxTextureBank.get('./assets/vfx/yasuo/windwall_crack.webp');
    const edgeAlpha = vfxTextureBank.getEdgeFeatherAlphaMap() ?? undefined;

    const group = new THREE.Group();
    const curtainMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      map: swirlTex ?? dustTex ?? undefined,
      alphaMap: edgeAlpha,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const curtainFront = new THREE.Mesh(new THREE.PlaneGeometry(width, 2.75), curtainMat);
    curtainFront.position.set(0, 1.38, 0.08);

    const curtainBack = new THREE.Mesh(
      new THREE.PlaneGeometry(width * 0.98, 2.5),
      new THREE.MeshBasicMaterial({
        color: 0xe0f2fe,
        map: dustTex ?? swirlTex ?? undefined,
        alphaMap: edgeAlpha,
        transparent: true,
        opacity: 0.56,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    curtainBack.position.set(0, 1.25, -0.08);

    const baseCrack = new THREE.Mesh(
      new THREE.PlaneGeometry(width * 1.12, 1.45),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        map: crackTex ?? undefined,
        alphaMap: edgeAlpha,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    baseCrack.rotation.x = -Math.PI / 2;
    baseCrack.position.y = 0.07;

    group.add(curtainFront, curtainBack, baseCrack);
    group.position.copy(center);
    group.rotation.y = Math.atan2(dirX, dirZ);
    this.scene.add(group);

    this.windWalls.push({
      id: `ww_${this.wallSeq++}`,
      team,
      center,
      start,
      end,
      normal: new THREE.Vector3(dirX, 0, dirZ),
      remaining: duration,
      mesh: group,
    });
  }

  public update(dt: number, ctx: CombatContext): void {
    // Update Wind Walls with subtle shimmering wind breath
    for (let i = this.windWalls.length - 1; i >= 0; i--) {
      const w = this.windWalls[i];
      w.remaining -= dt;
      const pulse = 0.96 + Math.sin(w.remaining * 9) * 0.05;
      w.mesh.scale.set(1, pulse, 1);
      if (w.remaining <= 0) {
        this.removeObj(w.mesh);
        this.windWalls.splice(i, 1);
      }
    }

    // Update Projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      const spec = p.spec;
      p.prevPosition.copy(p.position);

      let expired = false;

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
          if (dist <= step + tgt.radius * 0.7) {
            p.position.set(tgt.position.x, p.position.y, tgt.position.z);
            if (!this.checkWindWallBlock(p, ctx)) {
              spec.onHit(tgt, 0);
            }
            expired = true;
          } else {
            p.position.x += p.dirX * step;
            p.position.z += p.dirZ * step;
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
          expired = true;
        }
      }

      // Yasuo Wind Wall interception check
      if (!expired && spec.blockedByWindWall !== false && this.checkWindWallBlock(p, ctx)) {
        expired = true;
      }

      // Swept segment-vs-circle collision test against enemies (prevents tunneling on low-FPS mobile frames + enables boomerang Ahri Q)
      if (!expired && (spec.kind === 'linear' || spec.kind === 'boomerang')) {
        const enemies = ctx.getEnemyUnits(spec.team);
        const maxHits = spec.kind === 'boomerang' ? (spec.maxHits ?? 99) : (spec.maxHits ?? 1);
        const segX = p.position.x - p.prevPosition.x;
        const segZ = p.position.z - p.prevPosition.z;
        const segLenSq = segX * segX + segZ * segZ;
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
          if (dist <= spec.radius + u.radius) {
            const hitIndex = p.hitIds.size;
            p.hitIds.add(u.uid);
            spec.onHit(u, hitIndex);
            if (spec.kind === 'linear' && p.hitIds.size >= maxHits) {
              expired = true;
              break;
            }
          }
        }
      }

      // Animate visual projectile & cull distant off-screen projectiles cleanly
      const nearCam = ctx.isNearCamera(p.position, 30);
      p.mesh.visible = nearCam;
      p.mesh.position.copy(p.position);
      if (nearCam) {
        if (spec.shape === 'tornado' || spec.shape === 'shuriken' || spec.shape === 'wand') {
          p.mesh.rotation.y += dt * (spec.shape === 'tornado' ? 11 : 16);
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
        this.removeObj(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }
  }

  private checkWindWallBlock(p: LiveProjectile, ctx: CombatContext): boolean {
    for (const wall of this.windWalls) {
      if (wall.team === p.spec.team) continue;
      if (
        segmentsIntersect2D(
          p.prevPosition.x,
          p.prevPosition.z,
          p.position.x,
          p.position.z,
          wall.start.x,
          wall.start.z,
          wall.end.x,
          wall.end.z,
        )
      ) {
        ctx.vfx.spawnBurst(p.position, 0x7dd3fc, 10, 5.5, './assets/vfx/yasuo/wind_swirl.webp');
        ctx.vfx.spawnRing(p.position, 0.3, 1.8, 0xbae6fd, 0.28, './assets/vfx/yasuo/wind_swirl.webp');
        ctx.vfx.spawnPopup(p.position, '风墙格挡!', 'status');
        ctx.playSfx('skill_wind');
        return true;
      }
    }
    return false;
  }

  public clearAll(): void {
    for (const p of this.projectiles) this.removeObj(p.mesh);
    this.projectiles.length = 0;
    for (const w of this.windWalls) this.removeObj(w.mesh);
    this.windWalls.length = 0;
  }

  private removeObj(obj: THREE.Object3D): void {
    this.scene.remove(obj);
    disposeObject3D(obj);
  }
}
