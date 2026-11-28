import * as THREE from 'three';
import {
  SCUTTLE_SHRINE_DURATION_SEC,
  SHRINE_VISION_RADIUS,
  WARD_DURATION_SEC,
  WARD_MAX_ACTIVE,
  WARD_VISION_RADIUS,
} from '../config/constants';
import {
  RIFT_JUNGLE_CAMPS,
  RIFT_PLANT_SPOTS,
  clampToRiftArena,
  isPointOnMinionLane,
  resolveRiftBlink,
  type RiftJungleCampSpec,
  type RiftPlantKind,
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

export interface InteractiveJunglePlant {
  id: string;
  kind: RiftPlantKind;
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
  public name: string;
  public dragonElement: 'infernal' | 'mountain' | 'ocean' | 'ice' | 'elder' = 'infernal';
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
  private spawnAnimTimer = 0;
  private attackAnimTimer = 0;
  private attackToggle = 0;
  private dyingTimer = 0;
  private dyingTotal = 1.6;
  private wasAggro = false;
  private pendingAggroSfx = false;

  private readonly root: THREE.Group;
  private readonly bodyPivot: THREE.Group;
  public readonly driver: import('../assets/LolModelLoader').LolSkeletalDriver | null;
  private readonly setHitFlashFn: (amount: number) => void;
  private readonly spawnHologram: THREE.Mesh | null;
  private readonly hologramTexPath: string | null;
  private dragonAuraRing: THREE.Mesh | null = null;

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
    this.driver = vis.driver;
    this.setHitFlashFn = vis.setHitFlash;
    this.root.position.copy(this.position);
    this.root.rotation.y = this.facingYaw;
    this.root.visible = false;

    if (spec.kind === 'dragon') {
      const aura = new THREE.Mesh(
        new THREE.PlaneGeometry(5.8, 5.8),
        new THREE.MeshBasicMaterial({
          color: 0xf97316,
          map: vfxTextureBank.get('./assets/vfx/indicators/dragon_spawn_ring.webp') ?? undefined,
          transparent: true,
          opacity: 0.52,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      aura.rotation.x = -Math.PI / 2;
      aura.position.y = 0.08;
      this.root.add(aura);
      this.dragonAuraRing = aura;
    }

    // 3D Pre-spawn Pit/River Countdown Hologram Sigil for Dragon, Rift Herald, Baron, and Scuttle Crabs
    if (spec.kind === 'dragon' || spec.kind === 'baron' || spec.kind === 'herald' || spec.kind === 'crab') {
      const holoSize = spec.kind === 'baron' ? 6.8 : spec.kind === 'herald' ? 5.8 : spec.kind === 'dragon' ? 6.0 : 3.2;
      const holoColor = spec.kind === 'baron' ? 0xc084fc : spec.kind === 'herald' ? 0xa855f7 : spec.kind === 'dragon' ? 0xf97316 : 0x38bdf8;
      this.hologramTexPath =
        spec.kind === 'baron' || spec.kind === 'herald'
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
      holo.visible = spec.kind !== 'baron'; // Herald hologram shows first; Baron takes over once Herald departs
      this.spawnHologram = holo;
    } else {
      this.spawnHologram = null;
      this.hologramTexPath = null;
    }
  }

  public isDying(): boolean {
    return this.dyingTimer > 0;
  }

  private playFirstClip(candidates: string[], loop = true, speed = 1): number {
    if (!this.driver) return 0;
    for (const c of candidates) {
      if (this.driver.hasClip(c)) {
        this.driver.playClip(c, loop, speed);
        return this.driver.getClipDuration(c);
      }
    }
    return 0;
  }

  public setDragonElement(element: 'infernal' | 'mountain' | 'ocean' | 'ice' | 'elder'): void {
    if (this.campKind !== 'dragon') return;
    this.dragonElement = element;
    const meta: Record<typeof element, { label: string; color: number; scale: number }> = {
      infernal: { label: '炼狱亚龙', color: 0xf97316, scale: 1.0 },
      mountain: { label: '山脉亚龙', color: 0xd97706, scale: 1.04 },
      ocean: { label: '海洋亚龙', color: 0x10b981, scale: 1.0 },
      ice: { label: '冰霜亚龙', color: 0x38bdf8, scale: 1.02 },
      elder: { label: '远古巨龙', color: 0xfacc15, scale: 1.28 },
    };
    const m = meta[element];
    this.name = m.label;
    this.root.scale.setScalar(m.scale);
    if (this.dragonAuraRing) {
      const mat = this.dragonAuraRing.material as THREE.MeshBasicMaterial;
      mat.color.setHex(m.color);
      mat.opacity = element === 'elder' ? 0.78 : 0.54;
    }
    if (this.spawnHologram) {
      (this.spawnHologram.material as THREE.MeshBasicMaterial).color.setHex(m.color);
    }
  }

  public getRootObject(): THREE.Object3D {
    return this.root;
  }

  public getHologramObject(): THREE.Object3D | null {
    return this.spawnHologram;
  }

  public spawn(elapsedSec: number, ctx?: CombatContext): void {
    // Scale monster HP gently over match duration (authentic Wild Rift pacing; Elder Dragon is extra tanky!)
    const elderBonus = this.campKind === 'dragon' && this.dragonElement === 'elder' ? 1.55 : 1.0;
    const minuteScale = (1 + Math.min(1.1, (elapsedSec / 60) * 0.09)) * elderBonus;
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
    this.wasAggro = false;
    this.pendingAggroSfx = false;
    this.dyingTimer = 0;
    this.attackAnimTimer = 0;
    this.hitFlash = 0;
    this.setHitFlashFn(0);
    this.bodyPivot.position.set(0, 0, 0);
    this.bodyPivot.rotation.set(0, 0, 0);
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

    // Play official Riot skeletal spawn animation!
    const spawnDur = this.playFirstClip(['spawn', 'idle'], false, 1.0);
    this.spawnAnimTimer = Math.min(2.2, Math.max(0.85, spawnDur));

    // Epic birth shockwave VFX + genuine Riot Wwise spawn audio!
    if (ctx) {
      const near = ctx.isNearCamera(this.position, 38);
      if (this.campKind === 'dragon' || this.campKind === 'herald' || this.campKind === 'baron') {
        ctx.playMonsterSfx(this.campKind, 'spawn', this.position);
      } else if (near && (this.campKind === 'blue' || this.campKind === 'red')) {
        ctx.playMonsterSfx(this.campKind, 'spawn', this.position);
      }
      if (near) {
        if (this.campKind === 'dragon') {
          ctx.vfx.spawnRing(this.position, 0.8, 6.2, 0xf97316, 0.72, './assets/vfx/indicators/dragon_spawn_ring.webp');
          ctx.vfx.spawnBurst(this.position, 0xfb923c, 20, 7.5);
        } else if (this.campKind === 'herald') {
          ctx.vfx.spawnRing(this.position, 0.8, 6.4, 0xc084fc, 0.76, './assets/vfx/indicators/baron_spawn_wave.webp');
          ctx.vfx.spawnBurst(this.position, 0xa855f7, 22, 7.8);
        } else if (this.campKind === 'baron') {
          ctx.vfx.spawnRing(this.position, 0.9, 7.0, 0xc084fc, 0.78, './assets/vfx/indicators/baron_spawn_wave.webp');
          ctx.vfx.spawnBurst(this.position, 0xa855f7, 24, 8.2);
        } else if (this.campKind === 'crab') {
          ctx.vfx.spawnRing(this.position, 0.4, 3.2, 0x38bdf8, 0.52, './assets/vfx/indicators/scuttle_shrine_sigil.webp');
        }
      }
    }
  }

  public despawnPermanently(): void {
    this.alive = false;
    this.hp = 0;
    this.dyingTimer = 0;
    this.respawnTimer = 99999;
    this.root.visible = false;
    if (this.spawnHologram) this.spawnHologram.visible = false;
  }

  public markKilled(ctx?: CombatContext): void {
    this.alive = false;
    this.hp = 0;
    this.aggroTargetUid = null;
    this.aggroTimer = 0;
    this.wasAggro = false;
    this.pendingAggroSfx = false;
    this.respawnTimer = this.spec.respawnSec;
    this.hitFlash = 0;
    this.setHitFlashFn(0);

    // Trigger genuine Riot Wwise death audio + real skeletal collapse death animation!
    if (ctx) {
      ctx.playMonsterSfx(this.campKind, 'death', this.position);
    }
    const deathDur = this.playFirstClip(['death'], false, 1.0);
    if (this.driver && deathDur > 0.1) {
      this.dyingTotal = Math.min(2.2, Math.max(1.35, deathDur));
      this.dyingTimer = this.dyingTotal;
      // Keep visible while dying collapse plays out smoothly!
      this.root.visible = ctx ? ctx.isNearCamera(this.position, 38) : true;
    } else {
      this.dyingTimer = 0;
      this.root.visible = false;
    }
  }

  public notifyAttackedBy(attackerUid: string): void {
    if (!this.alive || this.returningHome) return;
    if (!this.wasAggro) {
      this.wasAggro = true;
      this.pendingAggroSfx = true;
    }
    this.aggroTargetUid = attackerUid;
    this.aggroTimer = 6.5;
    if (this.root.visible) {
      this.hitFlash = 1.0;
      this.setHitFlashFn(1.0);
    }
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
    // Epic monsters (Dragon/Herald/Baron) are immune to hard CC (stun/knockup/root) just like Wild Rift!
    if (
      (this.campKind === 'dragon' || this.campKind === 'herald' || this.campKind === 'baron') &&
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
      // Smoothly animate skeletal death collapse & sink-fade before hiding!
      if (this.dyingTimer > 0) {
        this.dyingTimer = Math.max(0, this.dyingTimer - dt);
        const nearCam = ctx.isNearCamera(this.position, 38);
        this.root.visible = nearCam && this.dyingTimer > 0;
        if (this.root.visible) {
          this.driver?.update(dt);
          if (this.dyingTimer < 0.45) {
            const sink = 1 - this.dyingTimer / 0.45;
            this.bodyPivot.position.y = -sink * 0.75;
          }
        }
        if (this.dyingTimer <= 0) {
          this.bodyPivot.position.y = 0;
          this.root.visible = false;
        }
      }

      this.respawnTimer -= dt;
      if (this.spawnHologram) {
        const nearCam = ctx.isNearCamera(this.homePos, 36);
        const allowHolo =
          this.dyingTimer <= 0 &&
          this.respawnTimer > 0 &&
          this.respawnTimer < 600 &&
          (this.campKind !== 'baron' || elapsedSec >= 95);
        this.spawnHologram.visible = nearCam && allowHolo;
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
        if (this.campKind === 'dragon' || this.campKind === 'herald' || this.campKind === 'baron' || this.campKind === 'crab') {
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
    this.spawnAnimTimer = Math.max(0, this.spawnAnimTimer - dt);
    this.attackAnimTimer = Math.max(0, this.attackAnimTimer - dt);
    this.animPhase += dt * (this.campKind === 'crab' ? 5.2 : 2.8);
    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - dt * 6.0);
      this.setHitFlashFn(this.hitFlash);
    }
    if (this.attackSwing > 0) {
      this.attackSwing = Math.max(0, this.attackSwing - dt * 4.5);
    }

    const nearCam = ctx.isNearCamera(this.position, 38);
    this.root.visible = nearCam;

    if (this.pendingAggroSfx) {
      this.pendingAggroSfx = false;
      ctx.playMonsterSfx(this.campKind, 'aggro', this.position);
      this.spawnAnimTimer = 0;
    }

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

    let isMoving = false;
    let isFleeing = false;

    if (this.returningHome) {
      this.heal(this.maxHp * 0.26 * dt);
      if (distHome <= 0.55) {
        this.position.copy(this.homePos);
        this.returningHome = false;
        this.wasAggro = false;
        this.hp = this.maxHp;
      } else {
        const dx = this.homePos.x - this.position.x;
        const dz = this.homePos.z - this.position.z;
        const step = Math.min(distHome, 5.8 * dt);
        this.position.x += (dx / distHome) * step;
        this.position.z += (dz / distHome) * step;
        this.facingYaw = Math.atan2(dx, dz);
        isMoving = true;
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
        this.wasAggro = false;
        if (distHome > 0.6 || this.hp < this.maxHp) this.returningHome = true;
      } else if (this.campKind === 'crab') {
        // Scuttle Crab flees & dashes along the river instead of fighting back!
        isFleeing = true;
        isMoving = true;
        const awayX = this.position.x - target.position.x;
        const awayZ = this.position.z - target.position.z;
        const alen = Math.hypot(awayX, awayZ) || 1;
        const spd = 4.6 * this.getMoveSpeedMultiplier();
        this.position.x += (awayX / alen) * spd * dt;
        this.position.z += (awayZ / alen) * spd * dt;
        clampToRiftArena(this.position, this.radius);
        this.facingYaw = Math.atan2(awayX, awayZ);
        if (this.attackCooldown <= 0) {
          this.attackCooldown = 3.2;
          ctx.playMonsterSfx('crab', 'dash', this.position);
          const dDur = this.playFirstClip(['dash', 'flee'], false, 1.15);
          this.attackAnimTimer = Math.min(0.85, Math.max(0.45, dDur));
        }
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
            this.attackToggle = (this.attackToggle + 1) % 2;
            const scaledAd = Math.round(this.spec.ad * (1 + Math.min(0.65, (elapsedSec / 60) * 0.05)));

            // Play genuine Riot skeletal attack clip!
            const atkClips =
              this.campKind === 'dragon' && this.attackToggle === 1
                ? ['spell1', 'attack2', 'attack1']
                : this.attackToggle === 1
                  ? ['attack2', 'attack1']
                  : ['attack1', 'attack2'];
            const atkDur = this.playFirstClip(atkClips, false, 1.08);
            this.attackAnimTimer = Math.min(this.spec.attackInterval * 0.92, Math.max(0.55, atkDur));

            if (this.campKind === 'dragon' || this.campKind === 'baron' || this.campKind === 'gromp') {
              const isGromp = this.campKind === 'gromp';
              const projColor =
                this.campKind === 'baron' ? 0xa855f7 : isGromp ? 0x4ade80 : 0xf97316;
              ctx.playMonsterSfx(
                this.campKind,
                isGromp ? 'spit' : this.campKind === 'dragon' && this.attackToggle === 1 ? 'spell' : 'attack',
                this.position,
              );
              ctx.spawnProjectile({
                team: target.team === 'blue' ? 'red' : 'blue',
                owner: this,
                origin: this.position.clone().add(new THREE.Vector3(0, isGromp ? 1.15 : 1.9, 0)),
                dirX: dx / Math.max(0.1, dist),
                dirZ: dz / Math.max(0.1, dist),
                speed: isGromp ? 15 : 17,
                maxRange: reach + 4,
                radius: isGromp ? 0.36 : 0.55,
                color: projColor,
                kind: 'homing',
                target,
                blockedByWindWall: false,
                scale: isGromp ? 0.78 : 1.2,
                onHit: (hit) => {
                  ctx.dealDamage(this, hit, scaledAd, 'magic', { skillTag: this.campKind });
                  if (nearCam) {
                    ctx.vfx.spawnBurst(hit.position, projColor, isGromp ? 6 : 8, 4.5);
                  }
                },
              });
            } else {
              ctx.dealDamage(this, target, scaledAd, 'physical', { isAutoAttack: true });
              ctx.playMonsterSfx(this.campKind, 'attack', this.position);
              if (nearCam) {
                ctx.vfx.spawnBurst(target.position, this.campKind === 'red' ? 0xf97316 : 0x38bdf8, 6, 3.6);
              }
            }
          }
        } else if (this.campKind !== 'baron' && !this.isRooted()) {
          // Move toward attacker with strict cliff-clamping AND lane-exclusion check!
          const speed = 3.5 * this.getMoveSpeedMultiplier();
          const step = Math.min(dist - reach * 0.85, speed * dt);
          if (step > 0) {
            const nextX = this.position.x + (dx / dist) * step;
            const nextZ = this.position.z + (dz / dist) * step;
            if (this.side !== 'river' && isPointOnMinionLane(nextX, nextZ, 8.0)) {
              // Hard fence: jungle monsters NEVER cross onto Top/Mid/Bot lanes!
              this.aggroTargetUid = null;
              this.wasAggro = false;
              this.returningHome = true;
            } else {
              this.position.x = nextX;
              this.position.z = nextZ;
              clampToRiftArena(this.position, this.radius);
              isMoving = true;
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
        isMoving = true;
      }
    } else if (this.hp < this.maxHp) {
      this.heal(this.maxHp * 0.08 * dt);
    }

    if (nearCam) {
      this.root.position.copy(this.position);
      this.root.rotation.y = this.facingYaw;
      if (this.driver) {
        // 6-State Official GPU Skeletal Animation State Machine!
        if (this.spawnAnimTimer <= 0 && this.attackAnimTimer <= 0) {
          if (isFleeing) {
            this.playFirstClip(['flee', 'run', 'idle'], true, 1.15);
          } else if (isMoving) {
            this.playFirstClip(['run', 'idle_aggro', 'idle'], true, 1.05);
          } else if (this.aggroTargetUid) {
            this.playFirstClip(['idle_aggro', 'idle'], true, 1.0);
          } else {
            this.playFirstClip(['idle', 'idle_aggro'], true, 1.0);
          }
        }
        this.driver.update(dt);
        this.bodyPivot.position.set(0, 0, 0);
        this.bodyPivot.rotation.set(0, 0, 0);
      } else {
        const bob = this.campKind === 'dragon' ? Math.sin(this.animPhase) * 0.16 : Math.sin(this.animPhase) * 0.05;
        this.bodyPivot.position.y = Math.max(0, bob);
        this.bodyPivot.position.z = Math.sin(this.attackSwing * Math.PI) * 0.42;
        this.bodyPivot.rotation.x = Math.sin(this.attackSwing * Math.PI) * 0.22;
      }
    }

    return {};
  }

  public dispose(): void {
    this.driver?.dispose();
    disposeObject3D(this.root);
    if (this.spawnHologram) disposeObject3D(this.spawnHologram);
  }
}

/**
 * Summoned Allied Rift Herald (v2.7.0 GPU Skeletal Animated!) unleashed via Eye of the Herald!
 * Marches down the nearest lane toward enemy turrets and performs a Void Charge headbutt
 * dealing massive True Siege Damage (1,250) to enemy towers with authentic dash_windup/dash_hit animations & Wwise audio!
 */
export class AlliedHeraldEntity implements CombatUnit {
  public readonly uid: string;
  public readonly kind = 'minion' as const;
  public readonly team: Team;
  public readonly name: string;
  public readonly radius = 1.45;
  public readonly barHeight = 3.8;
  public readonly position: THREE.Vector3;
  public facingYaw: number;
  public hp = 2600;
  public maxHp = 2600;
  public shield = 0;
  public armor = 45;
  public magicResist = 40;
  public alive = true;
  public level = 6;
  public silverBoltStacks = 0;
  public silverBoltSourceId?: string;
  public bleedStacks = 0;
  public bleedTimer = 0;
  public bleedSourceId?: string;
  public marks: Record<string, { remaining: number; sourceId: string; data?: Record<string, number> }> = {};
  public statuses: StatusEffect[] = [];

  private readonly root: THREE.Group;
  private readonly bodyPivot: THREE.Group;
  public readonly driver: import('../assets/LolModelLoader').LolSkeletalDriver | null;
  private readonly setHitFlashFn: (amount: number) => void;
  private attackCooldown = 0;
  private attackAnimTimer = 0;
  private spawnAnimTimer = 0.9;
  private dyingTimer = 0;
  private chargeWindup = 0;
  private chargingTargetUid: string | null = null;
  private animPhase = 0;
  private hitFlash = 0;
  private lifetime = 65;

  constructor(uid: string, team: Team, spawnPos: THREE.Vector3, facingYaw: number) {
    this.uid = uid;
    this.team = team;
    this.name = team === 'blue' ? '蓝方峡谷先锋' : '红方峡谷先锋';
    this.position = spawnPos.clone();
    this.facingYaw = facingYaw;
    const vis = worldModelBank.createAlliedHeraldVisual(team);
    this.root = vis.root;
    this.bodyPivot = vis.bodyPivot;
    this.driver = vis.driver;
    this.setHitFlashFn = vis.setHitFlash;
    this.root.position.copy(this.position);
    this.root.rotation.y = this.facingYaw;
    if (this.driver?.hasClip('spawn')) {
      this.driver.playClip('spawn', false, 1.15);
      this.spawnAnimTimer = Math.min(1.3, this.driver.getClipDuration('spawn'));
    }
  }

  public getRootObject(): THREE.Object3D { return this.root; }
  public isStealthed(): boolean { return false; }
  public isUntargetable(): boolean { return !this.alive; }
  public isAirborne(): boolean { return false; }
  public isStunned(): boolean { return false; }
  public isRooted(): boolean { return false; }
  public isSilenced(): boolean { return false; }
  public getMoveSpeedMultiplier(): number { return 1; }
  public getDamageReduction(): number { return 0; }
  public addStatus(_effect: Omit<StatusEffect, 'remaining'>): void {}
  public addShield(amount: number, _duration: number): void { this.shield = Math.max(this.shield, amount); }
  public heal(amount: number): void { if (this.alive) this.hp = Math.min(this.maxHp, this.hp + amount); }

  public triggerHitFlash(): void {
    if (!this.root.visible) return;
    this.hitFlash = 1.0;
    this.setHitFlashFn(1.0);
  }

  public update(dt: number, ctx: CombatContext): void {
    if (!this.alive) {
      if (this.dyingTimer > 0) {
        this.dyingTimer = Math.max(0, this.dyingTimer - dt);
        this.root.visible = ctx.isNearCamera(this.position, 38) && this.dyingTimer > 0;
        if (this.root.visible) {
          this.driver?.update(dt);
          if (this.dyingTimer < 0.45) {
            this.bodyPivot.position.y = -(1 - this.dyingTimer / 0.45) * 0.85;
          }
        }
      }
      return;
    }

    this.lifetime -= dt;
    if (this.lifetime <= 0 || this.hp <= 0) {
      this.alive = false;
      this.hitFlash = 0;
      this.setHitFlashFn(0);
      ctx.playMonsterSfx('herald', 'death', this.position);
      if (this.driver?.hasClip('death')) {
        this.driver.playClip('death', false, 1.0);
        this.dyingTimer = Math.min(2.0, Math.max(1.3, this.driver.getClipDuration('death')));
      } else {
        this.root.visible = false;
      }
      return;
    }

    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    this.attackAnimTimer = Math.max(0, this.attackAnimTimer - dt);
    this.spawnAnimTimer = Math.max(0, this.spawnAnimTimer - dt);
    this.animPhase += dt * (this.chargeWindup > 0 ? 11 : 4.2);
    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - dt * 6);
      this.setHitFlashFn(this.hitFlash);
    }

    const enemyTeam: Team = this.team === 'blue' ? 'red' : 'blue';
    const enemies = ctx.getEnemyUnits(this.team);

    // Pick closest alive enemy structure (turret/inhibitor/nexus) as primary siege goal
    let bestStruct: CombatUnit | null = null;
    let bestStructDist = Infinity;
    let nearEnemy: CombatUnit | null = null;
    let nearEnemyDist = Infinity;

    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.alive || e.isUntargetable() || e.team !== enemyTeam) continue;
      const d = this.position.distanceTo(e.position);
      if (e.kind === 'turret' || e.kind === 'inhibitor' || e.kind === 'nexus') {
        if (d < bestStructDist) {
          bestStructDist = d;
          bestStruct = e;
        }
      } else if (e.kind === 'minion' && d < 3.6 && d < nearEnemyDist) {
        nearEnemyDist = d;
        nearEnemy = e;
      }
    }

    let isMoving = false;
    // Active turret headbutt windup & Void Charge Slam!
    if (this.chargeWindup > 0) {
      this.chargeWindup -= dt;
      const tgt = enemies.find((u) => u.uid === this.chargingTargetUid && u.alive);
      if (!tgt) {
        this.chargeWindup = 0;
        this.chargingTargetUid = null;
      } else {
        const dx = tgt.position.x - this.position.x;
        const dz = tgt.position.z - this.position.z;
        this.facingYaw = Math.atan2(dx, dz);
        if (this.chargeWindup <= 0) {
          // DASH & SLAM INTO TURRET!
          const dist = Math.hypot(dx, dz) || 1;
          const stopDist = tgt.radius + this.radius + 0.35;
          if (dist > stopDist) {
            this.position.x = tgt.position.x - (dx / dist) * stopDist;
            this.position.z = tgt.position.z - (dz / dist) * stopDist;
            clampToRiftArena(this.position, this.radius);
          }
          const slamDmg = tgt.kind === 'turret' ? 1250 : 880;
          ctx.dealDamage(this, tgt, slamDmg, 'true');
          this.hp = Math.max(0, this.hp - Math.round(this.maxHp * 0.38));
          if (this.driver?.hasClip('dash_hit')) {
            this.driver.playClip('dash_hit', false, 1.0);
            this.attackAnimTimer = Math.min(1.1, this.driver.getClipDuration('dash_hit'));
          }
          ctx.playMonsterSfx('herald', 'hit', tgt.position);
          if (this.hp <= 0) {
            this.alive = false;
            ctx.playMonsterSfx('herald', 'death', this.position);
            if (this.driver?.hasClip('death')) {
              this.driver.playClip('death', false, 1.0);
              this.dyingTimer = Math.min(2.0, Math.max(1.3, this.driver.getClipDuration('death')));
            }
          }
          if (ctx.isNearCamera(this.position, 42)) {
            ctx.vfx.spawnRing(tgt.position, 0.9, 6.8, 0xc084fc, 0.68, './assets/vfx/indicators/baron_spawn_wave.webp');
            ctx.vfx.spawnBurst(tgt.position, 0xa855f7, 26, 9.5, './assets/vfx/common/spark.webp');
            ctx.vfx.spawnPopup(tgt.position, `-${slamDmg} 先锋撞击!`, 'true', true);
          }
          ctx.announce(`${this.team === 'blue' ? '我方' : '敌方'}峡谷先锋冲锋撞击防御塔，造成 ${slamDmg} 点真实拆塔伤害！`, this.team === 'blue' ? 'blue' : 'red');
          this.attackCooldown = 2.0;
          this.chargingTargetUid = null;
        }
      }
    } else if (bestStruct && bestStructDist <= 7.2 && this.hp > this.maxHp * 0.15) {
      // Initiate iconic Void Charge windup!
      this.chargeWindup = 1.05;
      this.chargingTargetUid = bestStruct.uid;
      if (this.driver?.hasClip('dash_windup')) {
        this.driver.playClip('dash_windup', false, 1.0);
      }
      ctx.playMonsterSfx('herald', 'charge', this.position);
      if (ctx.isNearCamera(this.position, 38)) {
        ctx.vfx.spawnRing(this.position, 0.5, 4.2, 0xc084fc, 0.95, './assets/vfx/indicators/baron_spawn_wave.webp');
        ctx.vfx.spawnPopup(this.position, '先锋冲锋蓄力!', 'status');
      }
    } else if (nearEnemy && this.attackCooldown <= 0) {
      // Swipe nearby minions cleanly
      this.attackCooldown = 1.35;
      ctx.dealDamage(this, nearEnemy, 125, 'physical');
      ctx.playMonsterSfx('herald', 'attack', this.position);
      if (this.driver?.hasClip('attack1')) {
        this.driver.playClip('attack1', false, 1.1);
        this.attackAnimTimer = 0.72;
      }
      if (ctx.isNearCamera(this.position, 34)) {
        ctx.vfx.spawnSlashArc(this.position, Math.sin(this.facingYaw), Math.cos(this.facingYaw), 2.8, 0xc084fc, 0.28);
      }
    } else if (bestStruct) {
      // March smoothly down the lane toward the enemy turret
      const dx = bestStruct.position.x - this.position.x;
      const dz = bestStruct.position.z - this.position.z;
      const d = Math.hypot(dx, dz) || 1;
      const speed = 5.4;
      this.position.x += (dx / d) * Math.min(d, speed * dt);
      this.position.z += (dz / d) * Math.min(d, speed * dt);
      clampToRiftArena(this.position, this.radius);
      this.facingYaw = Math.atan2(dx, dz);
      isMoving = true;
    }

    const nearCam = ctx.isNearCamera(this.position, 38);
    this.root.visible = (this.alive || this.dyingTimer > 0) && nearCam;
    if (this.root.visible) {
      this.root.position.copy(this.position);
      this.root.rotation.y = this.facingYaw;
      if (this.driver) {
        if (this.alive && this.chargeWindup <= 0 && this.spawnAnimTimer <= 0 && this.attackAnimTimer <= 0) {
          if (isMoving && this.driver.hasClip('run')) this.driver.playClip('run', true, 1.1);
          else if (this.driver.hasClip('idle_aggro')) this.driver.playClip('idle_aggro', true, 1.0);
          else if (this.driver.hasClip('idle')) this.driver.playClip('idle', true, 1.0);
        }
        this.driver.update(dt);
        this.bodyPivot.position.set(0, 0, 0);
        this.bodyPivot.rotation.set(0, 0, 0);
      } else {
        this.bodyPivot.position.y = Math.abs(Math.sin(this.animPhase)) * (this.chargeWindup > 0 ? 0.24 : 0.12);
        this.bodyPivot.rotation.x = this.chargeWindup > 0 ? -0.22 : 0.06;
      }
    }
  }

  public dispose(): void {
    this.driver?.dispose();
    disposeObject3D(this.root);
  }
}

/**
 * Manages all 17 official 3D Summoner's Rift Jungle Camps (including Rift Herald sru_herald.glb),
 * Summoned Allied Rift Heralds, River Speed/Vision Shrines, all 10 Interactive Jungle Plants,
 * and Placed Stealth Wards (sightward.glb). Disabled cleanly in ARAM mode.
 */
export class JungleManager {
  private readonly scene: THREE.Scene;
  public readonly monsters: JungleMonsterEntity[] = [];
  public readonly alliedHeralds: AlliedHeraldEntity[] = [];
  public readonly shrines: ScuttleShrine[] = [];
  public readonly wards: PlacedWardEntity[] = [];
  public readonly plants: InteractiveJunglePlant[] = [];
  private active = false;
  private wardSeq = 1;
  private heraldSeq = 1;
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
    for (let i = 0; i < RIFT_PLANT_SPOTS.length; i++) {
      const spot = RIFT_PLANT_SPOTS[i];
      const mesh = worldModelBank.createJunglePlantVisual(spot.kind);
      mesh.position.copy(spot.pos);
      this.scene.add(mesh);
      this.plants.push({
        id: spot.id,
        kind: spot.kind,
        position: spot.pos.clone(),
        active: true,
        respawnTimer: 0,
        mesh,
        phase: i * 1.45,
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

  public getAliveAlliedHeralds(): AlliedHeraldEntity[] {
    if (!this.active) return [];
    return this.alliedHeralds.filter((h) => h.alive);
  }

  /** Unleashes a summoned Allied Rift Herald (sru_herald.glb) in front of the summoner! */
  public summonAlliedHerald(owner: CombatUnit, ctx: CombatContext): AlliedHeraldEntity | null {
    if (!this.active) return null;
    const spawnPos = new THREE.Vector3(
      owner.position.x + Math.sin(owner.facingYaw) * 2.4,
      0,
      owner.position.z + Math.cos(owner.facingYaw) * 2.4,
    );
    clampToRiftArena(spawnPos, 1.45);
    const herald = new AlliedHeraldEntity(
      `allied_herald_${owner.team}_${this.heraldSeq++}`,
      owner.team,
      spawnPos,
      owner.facingYaw,
    );
    this.alliedHeralds.push(herald);
    this.scene.add(herald.getRootObject());
    if (ctx.isNearCamera(spawnPos, 42)) {
      ctx.vfx.spawnRing(spawnPos, 0.7, 5.8, 0xc084fc, 0.72, './assets/vfx/indicators/baron_spawn_wave.webp');
      ctx.vfx.spawnBurst(spawnPos, 0xa855f7, 24, 8.2, './assets/vfx/common/spark.webp');
    }
    ctx.playMonsterSfx('herald', 'spawn', spawnPos);
    ctx.announce(`${owner.team === 'blue' ? '我方' : '敌方'}召唤了峡谷先锋！先锋正朝敌方防御塔发起冲锋`, owner.team === 'blue' ? 'blue' : 'red');
    return herald;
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

  public triggerPlant(
    pl: InteractiveJunglePlant,
    actor: CombatUnit,
    allHeroes: CombatUnit[],
    ctx: CombatContext,
  ): { triggered: boolean; launchedCount?: number; revealCount?: number } {
    if (!pl.active) return { triggered: false };
    const nearCam = ctx.isNearCamera(pl.position, 36);

    if (pl.kind === 'honeyfruit') {
      const healAmt = Math.round(actor.maxHp * 0.24);
      actor.heal(healAmt);
      pl.active = false;
      pl.respawnTimer = 55;
      pl.mesh.visible = false;
      if (nearCam) {
        ctx.vfx.spawnBurst(pl.position, 0x4ade80, 14, 4.8, './assets/vfx/common/glow.webp');
        ctx.vfx.spawnPopup(actor.position, `+${healAmt} 蜜糖果实`, 'heal');
        ctx.playSfx('summoner_heal', undefined, pl.position);
      }
      return { triggered: true };
    }

    if (pl.kind === 'blastcone') {
      pl.active = false;
      pl.respawnTimer = 65;
      pl.mesh.visible = false;
      let launchedCount = 0;

      for (let k = 0; k < allHeroes.length; k++) {
        const h = allHeroes[k];
        if (!h.alive || h.isUntargetable()) continue;
        const dx = h.position.x - pl.position.x;
        const dz = h.position.z - pl.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 4.6) continue;

        let dirX = dist > 0.15 ? dx / dist : Math.sin(h.facingYaw);
        let dirZ = dist > 0.15 ? dz / dist : Math.cos(h.facingYaw);
        const norm = Math.hypot(dirX, dirZ) || 1;
        dirX /= norm;
        dirZ /= norm;

        const desiredEnd = new THREE.Vector3(
          h.position.x + dirX * 11.2,
          0,
          h.position.z + dirZ * 11.2,
        );
        const landed = resolveRiftBlink(h.position, desiredEnd, h.radius, h.team);
        h.position.copy(landed);
        h.getRootObject().position.set(landed.x, 0, landed.z);
        h.addStatus({ id: 'blastcone_hop', type: 'knockup', duration: 0.42, value: 1 });
        launchedCount++;

        if (nearCam) {
          ctx.vfx.spawnRing(landed, 0.35, 2.5, 0xfb923c, 0.42, './assets/vfx/indicators/blastcone_indicator.webp');
          ctx.vfx.spawnPopup(landed, '爆裂果实弹跳!', 'gold');
        }
      }

      if (nearCam) {
        ctx.vfx.spawnRing(pl.position, 0.5, 5.4, 0xf97316, 0.48, './assets/vfx/indicators/blastcone_indicator.webp');
        ctx.vfx.spawnBurst(pl.position, 0xfb923c, 22, 8.2, './assets/vfx/common/spark.webp');
        ctx.playSfx('skill_impact', undefined, pl.position);
      }
      return { triggered: true, launchedCount };
    }

    pl.active = false;
    pl.respawnTimer = 75;
    pl.mesh.visible = false;

    let dx = pl.position.x - actor.position.x;
    let dz = pl.position.z - actor.position.z;
    let len = Math.hypot(dx, dz);
    if (len < 0.15) {
      dx = -pl.position.x;
      dz = -pl.position.z;
      len = Math.hypot(dx, dz) || 1;
    }
    const dirX = dx / len;
    const dirZ = dz / len;

    const revealSteps = [6, 12, 18, 24];
    for (const d of revealSteps) {
      const rp = new THREE.Vector3(pl.position.x + dirX * d, 0, pl.position.z + dirZ * d);
      ctx.revealVisionArea(actor.team, rp, 10.5, 8.0);
      if (nearCam) {
        ctx.vfx.spawnRing(rp, 0.6, 5.2, 0x38bdf8, 0.72, './assets/vfx/indicators/scuttle_shrine_sigil.webp');
      }
    }

    for (const enemy of ctx.getTeamHeroes(actor.team === 'blue' ? 'red' : 'blue')) {
      if (!enemy.alive) continue;
      const ex = enemy.position.x - pl.position.x;
      const ez = enemy.position.z - pl.position.z;
      const ed = Math.hypot(ex, ez);
      if (ed <= 26 && (ex * dirX + ez * dirZ) / Math.max(0.1, ed) > 0.35) {
        ctx.revealVisionArea(actor.team, enemy.position, 6.0, 5.0);
        if (ctx.isNearCamera(enemy.position, 36)) {
          ctx.vfx.spawnPopup(enemy.position, '占卜花显形!', 'status');
        }
      }
    }

    if (nearCam) {
      ctx.vfx.spawnBurst(pl.position, 0x38bdf8, 20, 7.2, './assets/vfx/common/glow.webp');
      ctx.vfx.spawnPopup(actor.position, '占卜花朵 · 照亮视野', 'status');
      ctx.playSfx('ping_alert', undefined, pl.position);
    }
    return { triggered: true, revealCount: revealSteps.length };
  }

  public update(dt: number, elapsedSec: number, ctx: CombatContext): void {
    if (!this.active) return;

    // Wild Rift authentic Baron Pit handoff: Rift Herald retreats into Void right before Baron Nashor emerges at 135s
    const heraldCamp = this.monsters.find((m) => m.campKind === 'herald');
    if (heraldCamp && elapsedSec >= 132 && (heraldCamp.alive || heraldCamp.respawnTimer < 600)) {
      if (heraldCamp.alive && ctx.isNearCamera(heraldCamp.position, 42)) {
        ctx.vfx.spawnRing(heraldCamp.position, 0.8, 5.8, 0xc084fc, 0.7, './assets/vfx/indicators/baron_spawn_wave.webp');
      }
      heraldCamp.despawnPermanently();
    }

    let crabSpawnedThisTick = false;
    for (let i = 0; i < this.monsters.length; i++) {
      const res = this.monsters[i].update(dt, elapsedSec, ctx);
      if (res.spawnedBoss === 'dragon') {
        ctx.announce(`${this.monsters[i].name}已在下路河道龙坑降临！`, 'gold');
        ctx.playSfx('ping_alert');
      } else if (res.spawnedBoss === 'herald') {
        ctx.announce('峡谷先锋已在上路河道男爵坑现身！击杀可拾取先锋之眼撞塔', 'gold');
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

    // Update Summoned Allied Rift Heralds
    for (let i = this.alliedHeralds.length - 1; i >= 0; i--) {
      const h = this.alliedHeralds[i];
      h.update(dt, ctx);
      if (!h.alive) {
        this.scene.remove(h.getRootObject());
        h.dispose();
        this.alliedHeralds.splice(i, 1);
      }
    }

    // Update all 10 official interactive Jungle Plants
    const allHeroes = [...ctx.getTeamHeroes('blue'), ...ctx.getTeamHeroes('red')];
    for (let i = 0; i < this.plants.length; i++) {
      const pl = this.plants[i];
      if (!pl.active) {
        pl.respawnTimer -= dt;
        pl.mesh.visible = false;
        if (pl.respawnTimer <= 0) {
          pl.active = true;
          pl.respawnTimer = 0;
        }
        continue;
      }
      pl.phase += dt * 2.4;
      const nearCam = ctx.isNearCamera(pl.position, 34);
      pl.mesh.visible = nearCam;
      if (nearCam) {
        pl.mesh.position.y = Math.sin(pl.phase) * 0.06;
        pl.mesh.rotation.y += dt * (pl.kind === 'scryer' ? 0.65 : 0.42);
      }

      const localPlayer = ctx.getLocalPlayerHero();
      for (let k = 0; k < allHeroes.length; k++) {
        const h = allHeroes[k];
        if (!h.alive) continue;
        if (pl.kind === 'honeyfruit') {
          if (h.hp >= h.maxHp * 0.96) continue;
          if (h.position.distanceTo(pl.position) <= 2.15) {
            this.triggerPlant(pl, h, allHeroes, ctx);
            break;
          }
        } else {
          if (localPlayer && h.uid !== localPlayer.uid) continue;
          if (h.position.distanceTo(pl.position) <= 1.75) {
            this.triggerPlant(pl, h, allHeroes, ctx);
            break;
          }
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
    const heraldCamp = this.monsters.find((m) => m.campKind === 'herald');
    const heraldOwnsPit = Boolean(heraldCamp && (heraldCamp.alive || (heraldCamp.respawnTimer > 0 && heraldCamp.respawnTimer < 600)));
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
        m.respawnTimer > 0 && m.respawnTimer < 600 && (
          m.campKind === 'dragon'
          || m.campKind === 'herald'
          || (m.campKind === 'baron' && !heraldOwnsPit)
          || m.campKind === 'crab'
          || m.campKind === 'blue'
          || m.campKind === 'red'
        )
      ) {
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
    for (let i = 0; i < this.alliedHeralds.length; i++) {
      const h = this.alliedHeralds[i];
      if (!h.alive) continue;
      out.push({
        x: h.position.x,
        z: h.position.z,
        team: h.team,
        kind: 'monster',
        campKind: 'herald',
      });
    }
    for (let i = 0; i < this.plants.length; i++) {
      const pl = this.plants[i];
      if (!pl.active) continue;
      out.push({
        x: pl.position.x,
        z: pl.position.z,
        team: 'blue',
        kind: 'plant',
        plantKind: pl.kind,
      });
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
    for (const h of this.alliedHeralds) {
      this.scene.remove(h.getRootObject());
      h.dispose();
    }
    this.alliedHeralds.length = 0;
    for (const pl of this.plants) {
      this.scene.remove(pl.mesh);
      disposeObject3D(pl.mesh);
    }
    this.plants.length = 0;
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
