import * as THREE from 'three';
import {
  SCUTTLE_SHRINE_DURATION_SEC,
  SHRINE_VISION_RADIUS,
  WARD_DURATION_SEC,
  WARD_MAX_ACTIVE,
  WARD_VISION_RADIUS,
} from '../config/constants';
import {
  RIFT_HONEYFRUIT_SPOTS,
  RIFT_JUNGLE_CAMPS,
  clampToRiftArena,
  isPointOnMinionLane,
  type RiftJungleCampSpec,
} from '../config/riftMap';
import { worldModelBank } from '../assets/WorldModelBank';
import { vfxTextureBank } from '../assets/VfxTextureBank';
import { disposeObject3D } from '../assets/ModelLoader';
import type { CombatUnit, StatusEffect, Team } from '../types/combat';
import type { JungleCampKind, MinimapUnitDot, MinimapVisionCircle } from '../types/game';
import type { CombatContext } from './CombatContext';

export interface ScuttleShrine {
  id: string;
  team: Team;
  position: THREE.Vector3;
  remaining: number;
  mesh: THREE.Mesh;
}

export interface PlacedWardEntity {
  id: string;
  ownerUid: string;
  team: Team;
  position: THREE.Vector3;
  remaining: number;
  visionRadius: number;
  mesh: THREE.Group;
}

export interface HoneyfruitPlant {
  id: string;
  position: THREE.Vector3;
  active: boolean;
  respawnTimer: number;
  mesh: THREE.Group;
  phase: number;
}

/**
 * Neutral Jungle Monster Entity (Red/Blue Buff, Gromp, Wolf, Raptor, Krug, Scuttle Crab, Elemental Dragon, Baron Nashor)
 * backed 100% by official Riot 3D GLBs with:
 * - Strict camp leash + cliff clamping + hard Top/Mid/Bot lane-exclusion fence (zero lane intrusion!)
 * - 3D pre-spawn pit countdown hologram sigil for Dragon, Baron & River Scuttle Crabs
 * - Authentic NW-SE diagonal river patrol for Scuttle Crabs
 */
export class JungleMonsterEntity implements CombatUnit {
  public readonly uid: string;
  public readonly kind = 'monster' as const;
  public readonly team: Team = 'red';
  public readonly isNeutral = true;
  public readonly campKind: JungleCampKind;
  public readonly side: 'blue' | 'red' | 'river';
  public readonly name: string;
  public readonly radius: number;
  public readonly barHeight: number;
  public readonly spec: RiftJungleCampSpec;

  public readonly homePos: THREE.Vector3;
  public readonly position: THREE.Vector3;
  public facingYaw: number;
  public hp: number;
  public maxHp: number;
  public shield = 0;
  public armor = 26;
  public magicResist = 26;
  public alive = false;
  public level = 1;

  public silverBoltStacks = 0;
  public silverBoltSourceId?: string;
  public bleedStacks = 0;
  public bleedTimer = 0;
  public bleedSourceId?: string;
  public marks: Record<string, { remaining: number; sourceId: string; data?: Record<string, number> }> = {};
  public statuses: StatusEffect[] = [];

  public respawnTimer: number;
  public aggroTargetUid: string | null = null;
  public aggroTimer = 0;
  public attackCooldown = 0;
  public hitFlash = 0;
  private animPhase = Math.random() * Math.PI * 2;
  private attackSwing = 0;
  private returningHome = false;

  private readonly root: THREE.Group;
  private readonly bodyPivot: THREE.Group;
  private readonly setHitFlashFn: (amount: number) => void;
  private readonly spawnHologram: THREE.Mesh | null;
  private readonly hologramTexPath: string | null;

  constructor(spec: RiftJungleCampSpec) {
    this.spec = spec;
    this.uid = `jungle_${spec.id}`;
    this.campKind = spec.kind;
    this.side = spec.side;
    this.name = spec.name;
    this.radius = spec.radius;
    this.barHeight = spec.barHeight;
    this.homePos = spec.pos.clone();
    this.position = spec.pos.clone();
    this.facingYaw = spec.facingYaw;
    this.maxHp = spec.maxHp;
    this.hp = spec.maxHp;
    this.respawnTimer = spec.initialSpawnSec;

    const vis = worldModelBank.createJungleMonsterVisual(spec.kind);
    this.root = vis.root;
    this.bodyPivot = vis.bodyPivot;
    this.setHitFlashFn = vis.setHitFlash;
    this.root.position.copy(this.position);
    this.root.rotation.y = this.facingYaw;
    this.root.visible = false;

    // 3D Pre-spawn Pit/River Countdown Hologram Sigil for Dragon, Baron, and Scuttle Crabs
    if (spec.kind === 'dragon' || spec.kind === 'baron' || spec.kind === 'crab') {
      const holoSize = spec.kind === 'baron' ? 6.8 : spec.kind === 'dragon' ? 6.0 : 3.2;
      const holoColor = spec.kind === 'baron' ? 0xc084fc : spec.kind === 'dragon' ? 0xf97316 : 0x38bdf8;
      this.hologramTexPath =
        spec.kind === 'baron'
          ? './assets/vfx/indicators/baron_spawn_wave.webp'
          : spec.kind === 'dragon'
            ? './assets/vfx/indicators/dragon_spawn_ring.webp'
            : './assets/vfx/indicators/scuttle_shrine_sigil.webp';
      const holo = new THREE.Mesh(
        new THREE.PlaneGeometry(holoSize, holoSize),
        new THREE.MeshBasicMaterial({
          color: holoColor,
          map: vfxTextureBank.get(this.hologramTexPath) ?? undefined,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.62,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      holo.rotation.x = -Math.PI / 2;
      holo.position.set(this.homePos.x, 0.085, this.homePos.z);
      holo.visible = true;
      this.spawnHologram = holo;
    } else {
      this.spawnHologram = null;
      this.hologramTexPath = null;
    }
  }

  public getRootObject(): THREE.Object3D {
    return this.root;
  }

  public getHologramObject(): THREE.Object3D | null {
    return this.spawnHologram;
  }

  public spawn(elapsedSec: number, ctx?: CombatContext): void {
    // Scale monster HP gently over match duration (authentic Wild Rift pacing)
    const minuteScale = 1 + Math.min(1.1, (elapsedSec / 60) * 0.09);
    this.maxHp = Math.round(this.spec.maxHp * minuteScale);
    this.hp = this.maxHp;
    this.level = Math.max(1, Math.min(15, 1 + Math.floor(elapsedSec / 65)));
    this.position.copy(this.homePos);
    this.facingYaw = this.spec.facingYaw;
    this.alive = true;
    this.respawnTimer = 0;
    this.aggroTargetUid = null;
    this.aggroTimer = 0;
    this.returningHome = false;
    this.statuses = [];
    this.marks = {};
    this.silverBoltStacks = 0;
    this.bleedStacks = 0;
    this.root.position.copy(this.position);
    this.root.rotation.y = this.facingYaw;
    this.root.visible = ctx ? ctx.isNearCamera(this.position, 36) : true;
    if (this.spawnHologram) {
      this.spawnHologram.visible = false;
    }
    // Epic birth shockwave VFX if near camera
    if (ctx && ctx.isNearCamera(this.position, 38)) {
      if (this.campKind === 'dragon') {
        ctx.vfx.spawnRing(this.position, 0.8, 6.2, 0xf97316, 0.72, './assets/vfx/indicators/dragon_spawn_ring.webp');
        ctx.vfx.spawnBurst(this.position, 0xfb923c, 20, 7.5);
      } else if (this.campKind === 'baron') {
        ctx.vfx.spawnRing(this.position, 0.9, 7.0, 0xc084fc, 0.78, './assets/vfx/indicators/baron_spawn_wave.webp');
        ctx.vfx.spawnBurst(this.position, 0xa855f7, 24, 8.2);
      } else if (this.campKind === 'crab') {
        ctx.vfx.spawnRing(this.position, 0.4, 3.2, 0x38bdf8, 0.52, './assets/vfx/indicators/scuttle_shrine_sigil.webp');
      }
    }
  }

  public markKilled(): void {
    this.alive = false;
    this.hp = 0;
    this.aggroTargetUid = null;
    this.aggroTimer = 0;
    this.respawnTimer = this.spec.respawnSec;
    this.root.visible = false;
  }

  public notifyAttackedBy(attackerUid: string): void {
    if (!this.alive || this.returningHome) return;
    this.aggroTargetUid = attackerUid;
    this.aggroTimer = 6.5;
    this.hitFlash = 1.0;
  }

  public isStealthed(): boolean { return false; }
  public isUntargetable(): boolean { return !this.alive; }
  public isAirborne(): boolean { return this.statuses.some((s) => s.type === 'knockup'); }
  public isStunned(): boolean { return this.statuses.some((s) => s.type === 'stun' || s.type === 'knockup'); }
  public isRooted(): boolean { return this.statuses.some((s) => s.type === 'root'); }
  public isSilenced(): boolean { return false; }

  public getMoveSpeedMultiplier(): number {
    let maxSlow = 0;
    for (const st of this.statuses) {
      if (st.type === 'slow') maxSlow = Math.max(maxSlow, st.value);
    }
    return Math.max(0.35, 1 - maxSlow);
  }

  public getDamageReduction(): number { return 0; }

  public addStatus(effect: Omit<StatusEffect, 'remaining'>): void {
    // Epic monsters (Dragon/Baron) are immune to hard CC (stun/knockup/root) just like Wild Rift!
    if (
      (this.campKind === 'dragon' || this.campKind === 'baron') &&
      (effect.type === 'stun' || effect.type === 'knockup' || effect.type === 'root')
    ) {
      return;
    }
    const idx = this.statuses.findIndex((s) => s.id === effect.id);
    const full: StatusEffect = { ...effect, remaining: effect.duration };
    if (idx >= 0) this.statuses[idx] = full;
    else this.statuses.push(full);
  }

  public addShield(amount: number, duration: number, id = 'shield'): void {
    this.addStatus({ id, type: 'shield', duration, value: amount });
  }

  public heal(amount: number): void {
    if (!this.alive || amount <= 0) return;
    this.hp = Math.min(this.maxHp, this.hp + amount);
  }

  public update(dt: number, elapsedSec: number, ctx: CombatContext): { spawnedBoss?: JungleCampKind } {
    if (!this.alive) {
      this.respawnTimer -= dt;
      if (this.spawnHologram) {
        const nearCam = ctx.isNearCamera(this.homePos, 36);
        this.spawnHologram.visible = nearCam && this.respawnTimer > 0;
        if (this.spawnHologram.visible) {
          const mat = this.spawnHologram.material as THREE.MeshBasicMaterial;
          if (!mat.map && this.hologramTexPath) {
            const tex = vfxTextureBank.get(this.hologramTexPath);
            if (tex) {
              mat.map = tex;
              mat.needsUpdate = true;
            }
          }
          this.spawnHologram.rotation.z += dt * (this.respawnTimer < 6 ? 2.4 : 0.9);
          const pulse = 0.88 + 0.14 * Math.sin(elapsedSec * (this.respawnTimer < 6 ? 7 : 2.5));
          this.spawnHologram.scale.set(pulse, pulse, 1);
          mat.opacity = this.respawnTimer < 6 ? 0.85 : 0.56;
        }
      }
      if (this.respawnTimer <= 0) {
        this.spawn(elapsedSec, ctx);
        if (this.campKind === 'dragon' || this.campKind === 'baron' || this.campKind === 'crab') {
          return { spawnedBoss: this.campKind };
        }
      }
      return {};
    }

    // Status decay
    for (let i = this.statuses.length - 1; i >= 0; i--) {
      this.statuses[i].remaining -= dt;
      if (this.statuses[i].remaining <= 0) this.statuses.splice(i, 1);
    }
    for (const [k, m] of Object.entries(this.marks)) {
      m.remaining -= dt;
      if (m.remaining <= 0) delete this.marks[k];
    }

    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    this.animPhase += dt * (this.campKind === 'crab' ? 5.2 : 2.8);
    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - dt * 5.2);
      this.setHitFlashFn(this.hitFlash);
    }
    if (this.attackSwing > 0) {
      this.attackSwing = Math.max(0, this.attackSwing - dt * 4.5);
    }

    const nearCam = ctx.isNearCamera(this.position, 36);
    this.root.visible = nearCam;

    const distHome = this.position.distanceTo(this.homePos);
    // Strict Wild Rift camp leash radii: monsters stay inside their painted alcoves/pits and NEVER walk onto lanes!
    const maxLeash =
      this.campKind === 'baron'
        ? 0.5
        : this.campKind === 'dragon'
          ? 5.0
          : this.campKind === 'crab'
            ? 6.4
            : 5.6;

    if (this.returningHome) {
      this.heal(this.maxHp * 0.26 * dt);
      if (distHome <= 0.55) {
        this.position.copy(this.homePos);
        this.returningHome = false;
        this.hp = this.maxHp;
      } else {
        const dx = this.homePos.x - this.position.x;
        const dz = this.homePos.z - this.position.z;
        const step = Math.min(distHome, 5.8 * dt);
        this.position.x += (dx / distHome) * step;
        this.position.z += (dz / distHome) * step;
        this.facingYaw = Math.atan2(dx, dz);
      }
    } else if (this.aggroTargetUid && !this.isStunned()) {
      this.aggroTimer -= dt;
      const target = ctx.getAllUnits().find((u) => u.uid === this.aggroTargetUid && u.alive && !u.isUntargetable());
      const targetInLane = target && this.side !== 'river' && isPointOnMinionLane(target.position.x, target.position.z, 7.6);
      if (
        !target
        || this.aggroTimer <= 0
        || distHome > maxLeash
        || target.position.distanceTo(this.homePos) > maxLeash + 3.2
        || targetInLane
      ) {
        this.aggroTargetUid = null;
        if (distHome > 0.6 || this.hp < this.maxHp) this.returningHome = true;
      } else {
        const dx = target.position.x - this.position.x;
        const dz = target.position.z - this.position.z;
        const dist = Math.hypot(dx, dz);
        this.facingYaw = Math.atan2(dx, dz);

        const reach = this.spec.attackRange + target.radius;
        if (dist <= reach) {
          if (this.attackCooldown <= 0) {
            this.attackCooldown = this.spec.attackInterval;
            this.attackSwing = 1.0;
            const scaledAd = Math.round(this.spec.ad * (1 + Math.min(0.65, (elapsedSec / 60) * 0.05)));
            if (this.campKind === 'dragon' || this.campKind === 'baron') {
              // Ranged fire/void bolt against attacker
              ctx.spawnProjectile({
                team: target.team === 'blue' ? 'red' : 'blue',
                owner: this,
                origin: this.position.clone().add(new THREE.Vector3(0, 1.9, 0)),
                dirX: dx / Math.max(0.1, dist),
                dirZ: dz / Math.max(0.1, dist),
                speed: 17,
                maxRange: reach + 4,
                radius: 0.55,
                color: this.campKind === 'baron' ? 0xa855f7 : 0xf97316,
                kind: 'homing',
                target,
                blockedByWindWall: false,
                scale: 1.2,
                onHit: (hit) => {
                  ctx.dealDamage(this, hit, scaledAd, 'magic', { skillTag: this.campKind });
                  if (nearCam) {
                    ctx.vfx.spawnBurst(hit.position, this.campKind === 'baron' ? 0xa855f7 : 0xf97316, 8, 4.5);
                  }
                },
              });
            } else {
              ctx.dealDamage(this, target, scaledAd, 'physical', { isAutoAttack: true });
              if (nearCam) {
                ctx.playSfx('attack_melee', undefined, this.position);
                ctx.vfx.spawnBurst(target.position, this.campKind === 'red' ? 0xf97316 : 0x38bdf8, 6, 3.6);
              }
            }
          }
        } else if (this.campKind !== 'baron' && !this.isRooted()) {
          // Move toward attacker with strict cliff-clamping AND lane-exclusion check!
          const speed = (this.campKind === 'crab' ? 4.2 : 3.5) * this.getMoveSpeedMultiplier();
          const step = Math.min(dist - reach * 0.85, speed * dt);
          if (step > 0) {
            const nextX = this.position.x + (dx / dist) * step;
            const nextZ = this.position.z + (dz / dist) * step;
            if (this.side !== 'river' && isPointOnMinionLane(nextX, nextZ, 8.0)) {
              // Hard fence: jungle monsters NEVER cross onto Top/Mid/Bot lanes!
              this.aggroTargetUid = null;
              this.returningHome = true;
            } else {
              this.position.x = nextX;
              this.position.z = nextZ;
              clampToRiftArena(this.position, this.radius);
            }
          }
        }
      }
    } else if (this.campKind === 'crab') {
      // Authentic NW-SE diagonal river water patrol (along (+x, +z) river centerline!)
      const patrolOffset = Math.sin(this.animPhase * 0.22) * 3.4;
      const targetX = this.homePos.x + patrolOffset * 0.707;
      const targetZ = this.homePos.z + patrolOffset * 0.707;
      const dx = targetX - this.position.x;
      const dz = targetZ - this.position.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.08) {
        this.position.x += (dx / d) * Math.min(d, 2.2 * dt);
        this.position.z += (dz / d) * Math.min(d, 2.2 * dt);
        clampToRiftArena(this.position, this.radius);
        this.facingYaw = Math.atan2(dx, dz);
      }
    } else if (this.hp < this.maxHp) {
      this.heal(this.maxHp * 0.08 * dt);
    }

    if (nearCam) {
      this.root.position.copy(this.position);
      this.root.rotation.y = this.facingYaw;
      const bob = this.campKind === 'dragon' ? Math.sin(this.animPhase) * 0.16 : Math.sin(this.animPhase) * 0.05;
      this.bodyPivot.position.y = Math.max(0, bob);
      this.bodyPivot.position.z = Math.sin(this.attackSwing * Math.PI) * 0.42;
      this.bodyPivot.rotation.x = Math.sin(this.attackSwing * Math.PI) * 0.22;
    }

    return {};
  }

  public dispose(): void {
    disposeObject3D(this.root);
    if (this.spawnHologram) disposeObject3D(this.spawnHologram);
  }
}

/**
 * Manages all 16 official 3D Summoner's Rift Jungle Camps, River Speed/Vision Shrines,
 * River Honeyfruit plants, and Placed Stealth Wards (sightward.glb). Disabled cleanly in ARAM mode.
 */
export class JungleManager {
  private readonly scene: THREE.Scene;
  public readonly monsters: JungleMonsterEntity[] = [];
  public readonly shrines: ScuttleShrine[] = [];
  public readonly wards: PlacedWardEntity[] = [];
  public readonly honeyfruits: HoneyfruitPlant[] = [];
  private active = false;
  private wardSeq = 1;
  private announcedCrabWave = false;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  public initForTheme(enabled: boolean): void {
    this.clear();
    this.active = enabled;
    this.announcedCrabWave = false;
    if (!enabled) return;
    for (const spec of RIFT_JUNGLE_CAMPS) {
      const m = new JungleMonsterEntity(spec);
      this.monsters.push(m);
      this.scene.add(m.getRootObject());
      const holo = m.getHologramObject();
      if (holo) this.scene.add(holo);
    }
    for (let i = 0; i < RIFT_HONEYFRUIT_SPOTS.length; i++) {
      const spot = RIFT_HONEYFRUIT_SPOTS[i];
      const mesh = worldModelBank.createHoneyfruitVisual();
      if (!mesh) continue;
      mesh.position.copy(spot.pos);
      this.scene.add(mesh);
      this.honeyfruits.push({
        id: spot.id,
        position: spot.pos.clone(),
        active: true,
        respawnTimer: 0,
        mesh,
        phase: i * 1.7,
      });
    }
  }

  public getAliveMonsters(): JungleMonsterEntity[] {
    if (!this.active) return [];
    const out: JungleMonsterEntity[] = [];
    for (let i = 0; i < this.monsters.length; i++) {
      if (this.monsters[i].alive) out.push(this.monsters[i]);
    }
    return out;
  }

  public spawnScuttleShrine(team: Team, pos: THREE.Vector3): void {
    const color = team === 'blue' ? 0x38bdf8 : 0xf43f5e;
    const tex = vfxTextureBank.get('./assets/vfx/indicators/scuttle_shrine_sigil.webp')
      ?? vfxTextureBank.get('./assets/vfx/indicators/aoe_ring.webp');
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(4.4, 4.4),
      new THREE.MeshBasicMaterial({
        color,
        map: tex ?? undefined,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(pos.x, 0.065, pos.z);
    this.scene.add(mesh);
    this.shrines.push({
      id: `shrine_${Date.now()}_${Math.random()}`,
      team,
      position: pos.clone(),
      remaining: SCUTTLE_SHRINE_DURATION_SEC,
      mesh,
    });
  }

  public placeWard(ownerUid: string, team: Team, pos: THREE.Vector3): PlacedWardEntity {
    // Enforce Wild Rift max 2 active wards per owner (replace oldest)
    const owned = this.wards.filter((w) => w.ownerUid === ownerUid);
    if (owned.length >= WARD_MAX_ACTIVE) {
      const oldest = owned[0];
      this.removeWard(oldest);
    }
    const mesh = worldModelBank.createWardVisual(team, WARD_VISION_RADIUS);
    mesh.position.set(pos.x, 0, pos.z);
    this.scene.add(mesh);
    const ward: PlacedWardEntity = {
      id: `ward_${this.wardSeq++}`,
      ownerUid,
      team,
      position: new THREE.Vector3(pos.x, 0, pos.z),
      remaining: WARD_DURATION_SEC,
      visionRadius: WARD_VISION_RADIUS,
      mesh,
    };
    this.wards.push(ward);
    return ward;
  }

  private removeWard(w: PlacedWardEntity): void {
    const idx = this.wards.indexOf(w);
    if (idx >= 0) this.wards.splice(idx, 1);
    this.scene.remove(w.mesh);
    disposeObject3D(w.mesh);
  }

  public update(dt: number, elapsedSec: number, ctx: CombatContext): void {
    if (!this.active) return;

    let crabSpawnedThisTick = false;
    for (let i = 0; i < this.monsters.length; i++) {
      const res = this.monsters[i].update(dt, elapsedSec, ctx);
      if (res.spawnedBoss === 'dragon') {
        ctx.announce('元素亚龙（炼狱）已在下路河道龙坑降临！', 'gold');
        ctx.playSfx('ping_alert');
      } else if (res.spawnedBoss === 'baron') {
        ctx.announce('纳什男爵已在上路河道男爵坑苏醒！击杀获大龙推进增益', 'gold');
        ctx.playSfx('ping_alert');
      } else if (res.spawnedBoss === 'crab') {
        crabSpawnedThisTick = true;
      }
    }
    if (crabSpawnedThisTick) {
      if (!this.announcedCrabWave) {
        this.announcedCrabWave = true;
        ctx.announce('上下河道迅捷蟹已刷新！击杀可获河道加速圣坛与视野', 'blue');
        ctx.playSfx('ping_alert');
      }
    }

    // Update interactive River Honeyfruit (蜜糖果实) plants
    const allHeroes = [...ctx.getTeamHeroes('blue'), ...ctx.getTeamHeroes('red')];
    for (let i = 0; i < this.honeyfruits.length; i++) {
      const hf = this.honeyfruits[i];
      if (!hf.active) {
        hf.respawnTimer -= dt;
        hf.mesh.visible = false;
        if (hf.respawnTimer <= 0) {
          hf.active = true;
          hf.respawnTimer = 0;
        }
        continue;
      }
      hf.phase += dt * 2.4;
      const nearCam = ctx.isNearCamera(hf.position, 32);
      hf.mesh.visible = nearCam;
      if (nearCam) {
        hf.mesh.position.y = Math.sin(hf.phase) * 0.06;
        hf.mesh.rotation.y += dt * 0.45;
      }
      // Hero walks close to harvest instant HP & Mana recovery!
      for (let k = 0; k < allHeroes.length; k++) {
        const h = allHeroes[k];
        if (!h.alive || h.hp >= h.maxHp * 0.96) continue;
        if (h.position.distanceTo(hf.position) <= 2.1) {
          const healAmt = Math.round(h.maxHp * 0.24);
          h.heal(healAmt);
          hf.active = false;
          hf.respawnTimer = 55;
          hf.mesh.visible = false;
          if (nearCam) {
            ctx.vfx.spawnBurst(hf.position, 0x4ade80, 12, 4.6, './assets/vfx/common/glow.webp');
            ctx.vfx.spawnPopup(h.position, `+${healAmt} 蜜糖果实`, 'heal');
            ctx.playSfx('summoner_heal', undefined, hf.position);
          }
          break;
        }
      }
    }

    // Update River Scuttle Shrines
    for (let i = this.shrines.length - 1; i >= 0; i--) {
      const s = this.shrines[i];
      s.remaining -= dt;
      s.mesh.visible = ctx.isNearCamera(s.position, 32);
      if (s.mesh.visible) {
        s.mesh.rotation.z += dt * 1.2;
      }
      if (s.remaining <= 0) {
        this.scene.remove(s.mesh);
        disposeObject3D(s.mesh);
        this.shrines.splice(i, 1);
      }
    }

    // Update Placed Stealth Wards
    for (let i = this.wards.length - 1; i >= 0; i--) {
      const w = this.wards[i];
      w.remaining -= dt;
      w.mesh.visible = w.team === 'blue' && ctx.isNearCamera(w.position, 32);
      if (w.remaining <= 0) {
        this.removeWard(w);
      }
    }
  }

  /** Returns active Blue-team vision circles contributed by Wards & Scuttle Shrines */
  public collectTeamVisionCircles(team: Team, out: MinimapVisionCircle[]): void {
    if (!this.active) return;
    for (let i = 0; i < this.wards.length; i++) {
      const w = this.wards[i];
      if (w.team === team) {
        out.push({ x: w.position.x, z: w.position.z, radius: w.visionRadius });
      }
    }
    for (let i = 0; i < this.shrines.length; i++) {
      const s = this.shrines[i];
      if (s.team === team) {
        out.push({ x: s.position.x, z: s.position.z, radius: SHRINE_VISION_RADIUS });
      }
    }
  }

  public isPointInAlliedShrine(team: Team, pos: THREE.Vector3): boolean {
    for (let i = 0; i < this.shrines.length; i++) {
      const s = this.shrines[i];
      if (s.team === team && s.position.distanceTo(pos) <= 3.6) return true;
    }
    return false;
  }

  public collectMinimapDots(out: MinimapUnitDot[]): void {
    if (!this.active) return;
    for (let i = 0; i < this.monsters.length; i++) {
      const m = this.monsters[i];
      if (m.alive) {
        out.push({
          x: m.position.x,
          z: m.position.z,
          team: 'red',
          kind: 'monster',
          campKind: m.campKind,
        });
      } else if (
        m.campKind === 'dragon'
        || m.campKind === 'baron'
        || m.campKind === 'crab'
        || m.campKind === 'blue'
        || m.campKind === 'red'
      ) {
        // Show live pre-spawn / respawn countdown marker on minimap for epic objectives, crabs & buffs!
        out.push({
          x: m.homePos.x,
          z: m.homePos.z,
          team: 'red',
          kind: 'monster',
          campKind: m.campKind,
          respawnSec: Math.max(1, Math.ceil(m.respawnTimer)),
        });
      }
    }
    for (let i = 0; i < this.wards.length; i++) {
      const w = this.wards[i];
      if (w.team !== 'blue') continue;
      out.push({
        x: w.position.x,
        z: w.position.z,
        team: 'blue',
        kind: 'ward',
      });
    }
  }

  public clear(): void {
    for (const m of this.monsters) {
      this.scene.remove(m.getRootObject());
      const holo = m.getHologramObject();
      if (holo) this.scene.remove(holo);
      m.dispose();
    }
    this.monsters.length = 0;
    for (const hf of this.honeyfruits) {
      this.scene.remove(hf.mesh);
      disposeObject3D(hf.mesh);
    }
    this.honeyfruits.length = 0;
    for (const s of this.shrines) {
      this.scene.remove(s.mesh);
      disposeObject3D(s.mesh);
    }
    this.shrines.length = 0;
    for (const w of this.wards) {
      this.scene.remove(w.mesh);
      disposeObject3D(w.mesh);
    }
    this.wards.length = 0;
  }
}
