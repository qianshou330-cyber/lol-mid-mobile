import * as THREE from 'three';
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
}

function createProjectileMesh(spec: ProjectileSpec): THREE.Object3D {
  const s = spec.scale ?? 1;
  const mat = new THREE.MeshBasicMaterial({ color: spec.color });

  switch (spec.shape) {
    case 'tornado': {
      const g = new THREE.Group();
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(0.95 * s, 2.6 * s, 10, 1, true),
        new THREE.MeshBasicMaterial({
          color: spec.color,
          transparent: true,
          opacity: 0.72,
          side: THREE.DoubleSide,
        }),
      );
      cone.rotation.x = Math.PI;
      cone.position.y = 1.2;
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.8 * s, 0.12, 6, 16),
        new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.8 }),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 1.1;
      g.add(cone, ring);
      return g;
    }
    case 'shuriken': {
      const g = new THREE.Group();
      const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.95 * s, 0.08, 0.24 * s), mat);
      const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.24 * s, 0.08, 0.95 * s), mat);
      g.add(b1, b2);
      return g;
    }
    case 'crescent': {
      const mesh = new THREE.Mesh(
        new THREE.TorusGeometry(1.5 * s, 0.22 * s, 8, 20, Math.PI),
        new THREE.MeshBasicMaterial({ color: spec.color, transparent: true, opacity: 0.9 }),
      );
      mesh.rotation.x = Math.PI / 2;
      mesh.rotation.z = -Math.PI / 2;
      return mesh;
    }
    case 'wand': {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * s, 0.12 * s, 1.3 * s, 8), mat);
      mesh.rotation.z = Math.PI / 2;
      return mesh;
    }
    case 'bolt': {
      const mesh = new THREE.Mesh(new THREE.ConeGeometry(0.2 * s, 1.1 * s, 6), mat);
      mesh.rotation.x = Math.PI / 2;
      return mesh;
    }
    default: {
      return new THREE.Mesh(new THREE.SphereGeometry(0.32 * s, 10, 8), mat);
    }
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
    start.y = Math.max(0.85, start.y);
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
    });
  }

  public spawnWindWall(
    team: Team,
    origin: THREE.Vector3,
    dirX: number,
    dirZ: number,
    width: number,
    duration: number,
  ): void {
    const center = new THREE.Vector3(origin.x + dirX * 2.8, 0, origin.z + dirZ * 2.8);
    // Perpendicular vector along the wall
    const px = -dirZ;
    const pz = dirX;
    const half = width * 0.5;
    const start = new THREE.Vector3(center.x - px * half, 0, center.z - pz * half);
    const end = new THREE.Vector3(center.x + px * half, 0, center.z + pz * half);

    const group = new THREE.Group();
    const curtain = new THREE.Mesh(
      new THREE.BoxGeometry(width, 2.5, 0.24),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      }),
    );
    curtain.position.y = 1.25;
    const baseLine = new THREE.Mesh(
      new THREE.BoxGeometry(width, 0.1, 0.45),
      new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.85 }),
    );
    baseLine.position.y = 0.06;
    group.add(curtain, baseLine);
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
    // Update Wind Walls
    for (let i = this.windWalls.length - 1; i >= 0; i--) {
      const w = this.windWalls[i];
      w.remaining -= dt;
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
        // Linear projectile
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

      // Linear collision test against enemies
      if (!expired && spec.kind === 'linear') {
        const enemies = ctx.getEnemyUnits(spec.team);
        const maxHits = spec.maxHits ?? 1;
        for (const u of enemies) {
          if (!u.alive || u.isUntargetable() || p.hitIds.has(u.uid)) continue;
          if (spec.ignoreMinions && u.kind === 'minion') continue;
          if (spec.pierceChampionsOnly && u.kind !== 'hero' && u.kind !== 'turret') continue;

          const dist = Math.hypot(u.position.x - p.position.x, u.position.z - p.position.z);
          if (dist <= spec.radius + u.radius) {
            const hitIndex = p.hitIds.size;
            p.hitIds.add(u.uid);
            spec.onHit(u, hitIndex);
            if (p.hitIds.size >= maxHits) {
              expired = true;
              break;
            }
          }
        }
      }

      // Animate visual projectile
      p.mesh.position.copy(p.position);
      if (spec.shape === 'tornado' || spec.shape === 'shuriken' || spec.shape === 'wand') {
        p.mesh.rotation.y += dt * 14;
      } else {
        p.mesh.rotation.y = Math.atan2(p.dirX, p.dirZ);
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
        ctx.vfx.spawnBurst(p.position, 0x7dd3fc, 10, 5.5);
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
    obj.traverse((c) => {
      const m = c as THREE.Mesh;
      m.geometry?.dispose();
      if (Array.isArray(m.material)) m.material.forEach((x) => x.dispose());
      else m.material?.dispose();
    });
  }
}
