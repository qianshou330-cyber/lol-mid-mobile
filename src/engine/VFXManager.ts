import * as THREE from 'three';
import type { DamagePopup, DamageType } from '../types/combat';

interface TimedEffect {
  obj: THREE.Object3D;
  age: number;
  duration: number;
  update?: (t: number, dt: number) => void;
  disposeOnEnd: boolean;
}

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  gravity: number;
}

export class VFXManager {
  private readonly scene: THREE.Scene;
  private readonly timedEffects: TimedEffect[] = [];
  private readonly particles: Particle[] = [];
  private readonly popups: DamagePopup[] = [];
  private popupSeq = 1;
  private maxParticles = 130;

  private readonly particleGeo = new THREE.SphereGeometry(0.11, 6, 6);
  private readonly lockRing: THREE.Mesh;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    // Smart-cast auto-lock ground reticle under currently targeted enemy
    this.lockRing = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 1.08, 28),
      new THREE.MeshBasicMaterial({
        color: 0xf43f5e,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    this.lockRing.rotation.x = -Math.PI / 2;
    this.lockRing.position.y = 0.07;
    this.lockRing.visible = false;
    this.scene.add(this.lockRing);
  }

  public setParticleBudget(budget: number): void {
    this.maxParticles = budget;
  }

  public setTargetLockRing(pos: THREE.Vector3 | null, radius = 0.9): void {
    if (!pos) {
      this.lockRing.visible = false;
      return;
    }
    this.lockRing.visible = true;
    this.lockRing.position.set(pos.x, 0.07, pos.z);
    const s = Math.max(0.7, radius * 1.15);
    this.lockRing.scale.set(s, s, 1);
  }

  public getPopups(): readonly DamagePopup[] {
    return this.popups;
  }

  public spawnPopup(
    worldPos: THREE.Vector3,
    text: string,
    type: DamageType | 'heal' | 'gold' | 'status',
  ): void {
    this.popups.push({
      id: this.popupSeq++,
      text,
      worldPos: worldPos.clone().add(
        new THREE.Vector3((Math.random() - 0.5) * 0.8, 1.8 + Math.random() * 0.4, (Math.random() - 0.5) * 0.8),
      ),
      type,
      age: 0,
      maxAge: type === 'status' ? 1.15 : 0.9,
    });
    if (this.popups.length > 32) {
      this.popups.shift();
    }
  }

  public spawnBurst(pos: THREE.Vector3, color: number, count = 10, speed = 5.5): void {
    const allowed = Math.min(count, Math.max(0, this.maxParticles - this.particles.length));
    if (allowed <= 0) return;

    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 });
    for (let i = 0; i < allowed; i++) {
      const m = new THREE.Mesh(this.particleGeo, mat.clone());
      m.position.set(pos.x, Math.max(0.25, pos.y), pos.z);
      const ang = Math.random() * Math.PI * 2;
      const spd = (0.4 + Math.random() * 0.8) * speed;
      const vel = new THREE.Vector3(
        Math.cos(ang) * spd,
        1.8 + Math.random() * 3.8,
        Math.sin(ang) * spd,
      );
      this.scene.add(m);
      this.particles.push({
        mesh: m,
        vel,
        age: 0,
        maxAge: 0.35 + Math.random() * 0.3,
        gravity: 11,
      });
    }
    mat.dispose();
  }

  public spawnRing(
    pos: THREE.Vector3,
    startRadius: number,
    endRadius: number,
    color: number,
    duration = 0.35,
  ): void {
    const geo = new THREE.RingGeometry(0.72, 1.0, 32);
    const mat = new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(pos.x, 0.08, pos.z);
    mesh.scale.setScalar(startRadius);
    this.scene.add(mesh);

    this.timedEffects.push({
      obj: mesh,
      age: 0,
      duration,
      disposeOnEnd: true,
      update: (t) => {
        const s = startRadius + (endRadius - startRadius) * t;
        mesh.scale.setScalar(Math.max(0.05, s));
        mat.opacity = 0.85 * (1 - t);
      },
    });
  }

  public spawnConeFlash(
    origin: THREE.Vector3,
    dirX: number,
    dirZ: number,
    range: number,
    angle: number,
    color: number,
    duration = 0.3,
  ): void {
    const geo = new THREE.CircleGeometry(range, 20, -angle / 2, angle);
    const mat = new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    const yaw = Math.atan2(dirX, dirZ);
    mesh.rotation.z = yaw - Math.PI / 2;
    mesh.position.set(origin.x, 0.1, origin.z);
    this.scene.add(mesh);

    this.timedEffects.push({
      obj: mesh,
      age: 0,
      duration,
      disposeOnEnd: true,
      update: (t) => {
        mat.opacity = 0.65 * (1 - t);
      },
    });
  }

  public spawnBeam(
    origin: THREE.Vector3,
    dirX: number,
    dirZ: number,
    length: number,
    width: number,
    color: number,
    duration = 0.45,
  ): void {
    const geo = new THREE.BoxGeometry(width, 0.35, length);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    const yaw = Math.atan2(dirX, dirZ);
    mesh.position.set(
      origin.x + dirX * (length * 0.5),
      0.85,
      origin.z + dirZ * (length * 0.5),
    );
    mesh.rotation.y = yaw;
    this.scene.add(mesh);

    this.timedEffects.push({
      obj: mesh,
      age: 0,
      duration,
      disposeOnEnd: true,
      update: (t) => {
        mat.opacity = 0.92 * (1 - t);
        const wScale = 1 + t * 0.35;
        mesh.scale.set(wScale, 1 - t * 0.4, 1);
      },
    });
  }

  public spawnSkySword(targetPos: THREE.Vector3, color: number, duration = 0.7): void {
    const group = new THREE.Group();
    const blade = new THREE.Mesh(
      new THREE.ConeGeometry(0.65, 5.2, 4),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92 }),
    );
    blade.rotation.x = Math.PI;
    blade.position.y = 2.8;
    const cross = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 0.35, 0.35),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.92 }),
    );
    cross.position.y = 5.1;
    group.add(blade, cross);
    group.position.set(targetPos.x, 7.0, targetPos.z);
    this.scene.add(group);

    this.timedEffects.push({
      obj: group,
      age: 0,
      duration,
      disposeOnEnd: true,
      update: (t) => {
        const drop = Math.min(1, t * 3.2);
        group.position.y = 7.0 * (1 - drop) + 0.1;
        const fade = t > 0.6 ? 1 - (t - 0.6) / 0.4 : 1;
        group.traverse((c) => {
          const m = (c as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
          if (m) m.opacity = 0.92 * fade;
        });
      },
    });
  }

  public spawnSlashArc(
    origin: THREE.Vector3,
    dirX: number,
    dirZ: number,
    radius: number,
    color: number,
    duration = 0.24,
  ): void {
    const geo = new THREE.RingGeometry(radius * 0.52, radius, 20, 1, -Math.PI * 0.45, Math.PI * 0.9);
    const mat = new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = Math.atan2(dirX, dirZ) - Math.PI / 2;
    mesh.position.set(origin.x, 0.9, origin.z);
    this.scene.add(mesh);

    this.timedEffects.push({
      obj: mesh,
      age: 0,
      duration,
      disposeOnEnd: true,
      update: (t) => {
        mesh.scale.setScalar(0.85 + t * 0.45);
        mat.opacity = 0.88 * (1 - t);
      },
    });
  }

  public addCustomTimedEffect(
    obj: THREE.Object3D,
    duration: number,
    update?: (t: number, dt: number) => void,
  ): void {
    this.scene.add(obj);
    this.timedEffects.push({ obj, age: 0, duration, update, disposeOnEnd: true });
  }

  public update(dt: number): void {
    if (this.lockRing.visible) {
      this.lockRing.rotation.z += dt * 1.8;
    }

    for (let i = this.timedEffects.length - 1; i >= 0; i--) {
      const fx = this.timedEffects[i];
      fx.age += dt;
      const t = Math.min(1, fx.age / Math.max(fx.duration, 0.01));
      fx.update?.(t, dt);
      if (fx.age >= fx.duration) {
        this.scene.remove(fx.obj);
        if (fx.disposeOnEnd) {
          fx.obj.traverse((c) => {
            const m = c as THREE.Mesh;
            m.geometry?.dispose();
            if (Array.isArray(m.material)) m.material.forEach((x) => x.dispose());
            else m.material?.dispose();
          });
        }
        this.timedEffects.splice(i, 1);
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.mesh.position.y < 0.08) {
        p.mesh.position.y = 0.08;
        p.vel.y *= -0.35;
      }
      const life = 1 - p.age / p.maxAge;
      p.mesh.scale.setScalar(Math.max(0.05, life));
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, life);
      if (p.age >= p.maxAge) {
        this.scene.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
      }
    }

    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.age += dt;
      pop.worldPos.y += dt * 1.65;
      if (pop.age >= pop.maxAge) {
        this.popups.splice(i, 1);
      }
    }
  }
}
