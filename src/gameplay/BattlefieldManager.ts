import * as THREE from 'three';
import {
  BLUE_MINION_SPAWN,
  BLUE_TURRET_POS,
  FIRST_WAVE_DELAY,
  INHIBITOR_RESPAWN_SEC,
  LANE_DIR,
  LANE_PERP,
  MINION_SPAWN_STAGGER,
  RED_MINION_SPAWN,
  RED_TURRET_POS,
  TURRET_PLATING_END_SEC,
  TURRET_STATS,
  WAVE_INTERVAL,
  getMinionScaledStats,
  getTurretBaseDamage,
  shouldWaveSpawnSiege,
} from '../config/constants';
import {
  RIFT_STRUCTURES,
  getDistanceToSpecificLane,
  getRiftLaneWaypoints,
  hasRiftLineOfSight,
  steerDirectionAroundRiftWalls,
  type RiftStructureSpec,
} from '../config/riftMap';
import { disposeObject3D } from '../assets/ModelLoader';
import { vfxTextureBank } from '../assets/VfxTextureBank';
import {
  worldModelBank,
  type MinionKind,
  type MinionVisualHandle,
  type TibbersVisualHandle,
  type TurretVisualHandle,
} from '../assets/WorldModelBank';
import type { CombatUnit, StatusEffect, Team, UnitKind } from '../types/combat';
import type { LaneId, MapTheme } from '../types/game';
import { isStructureKind, type CombatContext, type LuxZoneInstance, type ZedShadowInstance } from './CombatContext';

const MAX_MINIONS_PER_LANE_TEAM = 10;

class BaseNpcUnit implements CombatUnit {
  public readonly uid: string;
  public readonly kind: UnitKind;
  public readonly team: Team;
  public readonly name: string;
  public readonly radius: number;
  public readonly barHeight: number;
  public readonly root: THREE.Group;

  public position = new THREE.Vector3();
  public facingYaw = 0;
  public hp: number;
  public maxHp: number;
  public shield = 0;
  public armor: number;
  public magicResist: number;
  public alive = true;
  public level = 1;

  public silverBoltStacks = 0;
  public silverBoltSourceId?: string;
  public bleedStacks = 0;
  public bleedTimer = 0;
  public bleedSourceId?: string;
  public marks: Record<string, { remaining: number; sourceId: string; data?: Record<string, number> }> = {};
  public statuses: StatusEffect[] = [];

  constructor(opts: {
    uid: string;
    kind: UnitKind;
    team: Team;
    name: string;
    radius: number;
    barHeight: number;
    maxHp: number;
    armor: number;
    magicResist: number;
    pos: THREE.Vector3;
    root: THREE.Group;
  }) {
    this.uid = opts.uid;
    this.kind = opts.kind;
    this.team = opts.team;
    this.name = opts.name;
    this.radius = opts.radius;
    this.barHeight = opts.barHeight;
    this.maxHp = opts.maxHp;
    this.hp = opts.maxHp;
    this.armor = opts.armor;
    this.magicResist = opts.magicResist;
    this.position.copy(opts.pos);
    this.root = opts.root;
    this.root.position.copy(opts.pos);
  }

  public getRootObject(): THREE.Object3D {
    return this.root;
  }

  public isStealthed(): boolean {
    return false;
  }

  public isUntargetable(): boolean {
    return false;
  }

  public isAirborne(): boolean {
    return this.statuses.some((s) => s.type === 'knockup');
  }

  public isStunned(): boolean {
    return this.statuses.some((s) => s.type === 'stun' || s.type === 'knockup');
  }

  public isRooted(): boolean {
    return this.statuses.some((s) => s.type === 'root');
  }

  public isSilenced(): boolean {
    return this.statuses.some((s) => s.type === 'silence');
  }

  public getMoveSpeedMultiplier(): number {
    let slow = 0;
    for (const s of this.statuses) {
      if (s.type === 'slow') slow = Math.max(slow, s.value);
    }
    return Math.max(0.25, 1 - slow);
  }

  public getDamageReduction(): number {
    return 0;
  }

  public addStatus(effect: Omit<StatusEffect, 'remaining'>): void {
    if (isStructureKind(this.kind)) return;
    const idx = this.statuses.findIndex((s) => s.id === effect.id);
    const full: StatusEffect = { ...effect, remaining: effect.duration };
    if (idx >= 0) this.statuses[idx] = full;
    else this.statuses.push(full);
  }

  public addShield(amount: number, duration: number, id = 'shield'): void {
    this.addStatus({ id, type: 'shield', duration, value: amount });
  }

  public heal(amount: number): void {
    if (!this.alive) return;
    this.hp = Math.min(this.maxHp, this.hp + amount);
  }

  public tickStatuses(dt: number, ctx: CombatContext): void {
    for (let i = this.statuses.length - 1; i >= 0; i--) {
      this.statuses[i].remaining -= dt;
      if (this.statuses[i].remaining <= 0) this.statuses.splice(i, 1);
    }
    for (const [k, m] of Object.entries(this.marks)) {
      m.remaining -= dt;
      if (m.remaining <= 0) delete this.marks[k];
    }
    if (this.bleedStacks > 0) {
      this.bleedTimer -= dt;
      const darius = ctx.getAllUnits().find((u) => u.uid === this.bleedSourceId);
      if (darius && Math.floor((this.bleedTimer + dt) * 1.2) !== Math.floor(this.bleedTimer * 1.2)) {
        ctx.dealDamage(darius, this, this.bleedStacks * 8, 'physical', { suppressPopup: true });
      }
      if (this.bleedTimer <= 0) this.bleedStacks = 0;
    }
  }
}

export class TurretEntity extends BaseNpcUnit {
  public readonly lane: LaneId | 'base';
  public readonly tier: number;
  public readonly prereqAll?: string[];
  public readonly prereqAnyDestroyed?: string[];
  public readonly crystal: THREE.Object3D;
  public readonly rangeRing: THREE.Mesh;
  private readonly visual: TurretVisualHandle;
  private readonly rangeMat: THREE.MeshBasicMaterial;
  private readonly laserLine: THREE.Line;
  private readonly laserGeo: THREE.BufferGeometry;
  private damageStage: 0 | 1 | 2 | 3 = 0;
  private hitFlash = 0;

  public currentTarget: CombatUnit | null = null;
  public heroAggroOverride: CombatUnit | null = null;
  public attackCooldown = 0;
  public consecutiveHeroHits = 0;
  public platesRemaining = 5;
  public backdoorPopupCooldown = 0;

  constructor(spec: RiftStructureSpec, scene: THREE.Scene, theme: MapTheme = 'mid') {
    const visual = worldModelBank.createTurretVisual(spec.team, theme, spec.facingYaw);
    super({
      uid: spec.id,
      kind: 'turret',
      team: spec.team,
      name: spec.name,
      radius: spec.radius,
      barHeight: 6.3,
      maxHp: spec.maxHp,
      armor: TURRET_STATS.armor,
      magicResist: TURRET_STATS.magicResist,
      pos: spec.pos,
      root: visual.root,
    });
    this.lane = spec.lane;
    this.tier = spec.tier;
    this.platesRemaining = spec.tier === 1 ? 5 : 0;
    this.prereqAll = spec.prereqAll;
    this.prereqAnyDestroyed = spec.prereqAnyDestroyed;
    this.visual = visual;
    this.crystal = visual.crystal;
    scene.add(this.root);

    const turretCautionTex = vfxTextureBank.get('./assets/vfx/indicators/turret_caution.webp');
    this.rangeMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      map: turretCautionTex ?? undefined,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });
    const rangeDiam = TURRET_STATS.attackRange * 2.02;
    this.rangeRing = new THREE.Mesh(new THREE.PlaneGeometry(rangeDiam, rangeDiam), this.rangeMat);
    this.rangeRing.rotation.x = -Math.PI / 2;
    this.rangeRing.position.set(spec.pos.x, 0.06, spec.pos.z);
    // v2.5.0 Option A: Turret rings hidden by default (allied always hidden; enemy shown only when player enters range!)
    this.rangeRing.visible = false;
    scene.add(this.rangeRing);

    this.laserGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(spec.pos.x, 5.4, spec.pos.z),
      new THREE.Vector3(spec.pos.x, 1.0, spec.pos.z),
    ]);
    this.laserLine = new THREE.Line(
      this.laserGeo,
      new THREE.LineBasicMaterial({ color: 0xff2a3a, transparent: true, opacity: 0.92 }),
    );
    this.laserLine.visible = false;
    scene.add(this.laserLine);
  }

  public triggerHitFlash(): void {
    if (!this.root.visible) return;
    this.hitFlash = 1.0;
    this.visual.setHitFlash(1.0);
  }

  public getHitFlash(): number {
    return this.hitFlash;
  }

  public syncRangeRingVisibility(localPlayer: CombatUnit | null, ctx: CombatContext, nearCam: boolean): void {
    if (!this.alive || !nearCam || !localPlayer || !localPlayer.alive || this.team === localPlayer.team) {
      this.rangeRing.visible = false;
      return;
    }
    const distPlayer = localPlayer.position.distanceTo(this.position);
    const inRange = distPlayer <= TURRET_STATS.attackRange + localPlayer.radius;
    const isTargetingPlayer = this.currentTarget === localPlayer;
    if (!inRange && !isTargetingPlayer) {
      this.rangeRing.visible = false;
      return;
    }
    this.rangeRing.visible = true;
    const hasTankMinion =
      !isTargetingPlayer &&
      ctx
        .getEnemyUnits(this.team)
        .some(
          (u) =>
            u.alive &&
            (u.kind === 'minion' || u.kind === 'summon') &&
            u.position.distanceTo(this.position) <= TURRET_STATS.attackRange + u.radius,
        );
    if (isTargetingPlayer || !hasTankMinion) {
      this.rangeMat.color.setHex(0xef4444);
      this.rangeMat.opacity = 0.74;
    } else {
      this.rangeMat.color.setHex(0xf59e0b);
      this.rangeMat.opacity = 0.56;
    }
  }

  public syncDamageVisual(ctx?: CombatContext): void {
    const ratio = this.alive ? this.hp / Math.max(1, this.maxHp) : 0;
    const nextStage: 0 | 1 | 2 | 3 =
      !this.alive || ratio <= 0 ? 3 : ratio <= 0.33 ? 2 : ratio <= 0.66 ? 1 : 0;
    if (nextStage !== this.damageStage) {
      this.damageStage = nextStage;
      this.visual.setDamageStage(nextStage);
      if (ctx && ctx.isNearCamera(this.position, 48)) {
        ctx.vfx.spawnBurst(
          this.position.clone().add(new THREE.Vector3(0, 2.2, 0)),
          nextStage === 3 ? 0xf97316 : 0xcbd5e1,
          nextStage === 3 ? 24 : 12,
          nextStage === 3 ? 9 : 6,
          './assets/vfx/common/smoke.webp',
        );
        ctx.vfx.spawnRing(this.position, 0.8, nextStage === 3 ? 6.5 : 3.6, 0xfbbf24, 0.5);
        ctx.playSfx(nextStage === 3 ? 'kill' : 'skill_impact', undefined, this.position);
      }
    }
  }

  public forceHeroAggro(attacker: CombatUnit, ctx: CombatContext): void {
    if (!this.alive || attacker.team === this.team) return;
    if (attacker.position.distanceTo(this.position) <= TURRET_STATS.attackRange + attacker.radius + 0.35) {
      if (this.currentTarget !== attacker) {
        this.heroAggroOverride = attacker;
        this.currentTarget = attacker;
        this.consecutiveHeroHits = 0;
        // Immediate tower retaliation windup when enemy dives / damages ally under turret
        this.attackCooldown = Math.min(this.attackCooldown, 0.22);
        const localPlayer = ctx.getLocalPlayerHero();
        if (localPlayer && attacker.uid === localPlayer.uid && ctx.isNearCamera(this.position)) {
          ctx.playSfx('turret_lock', undefined, this.position);
          ctx.vfx.spawnPopup(attacker.position, '防御塔锁定!', 'status');
        }
      }
    }
  }

  public update(dt: number, ctx: CombatContext): void {
    this.syncDamageVisual(ctx);
    if (this.backdoorPopupCooldown > 0) {
      this.backdoorPopupCooldown = Math.max(0, this.backdoorPopupCooldown - dt);
    }
    const nearCam = ctx.isNearCamera(this.position, 31);
    this.root.visible = nearCam;

    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - dt * 9.5);
      this.visual.setHitFlash(this.hitFlash);
    }

    if (!this.alive) {
      this.rangeRing.visible = false;
      this.laserLine.visible = false;
      return;
    }

    if (nearCam) this.crystal.rotation.y += dt * 1.6;
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);

    // Turret True Sight: stealthed champions stay targeted; include target radius to match ground range ring 1:1
    if (
      this.currentTarget &&
      (!this.currentTarget.alive ||
        this.currentTarget.isUntargetable() ||
        this.currentTarget.position.distanceTo(this.position) >
          TURRET_STATS.attackRange + this.currentTarget.radius + 0.35)
    ) {
      this.currentTarget = null;
      this.heroAggroOverride = null;
      this.consecutiveHeroHits = 0;
    }

    const localPlayer = ctx.getLocalPlayerHero();
    if (!this.currentTarget) {
      const acquired = this.acquireTarget(ctx);
      if (acquired) {
        this.currentTarget = acquired;
        if (acquired.kind === 'hero') {
          this.attackCooldown = Math.min(this.attackCooldown, 0.22);
        }
        if (localPlayer && acquired.uid === localPlayer.uid && nearCam) {
          ctx.playSfx('turret_lock', undefined, this.position);
        }
      }
    }

    this.syncRangeRingVisibility(localPlayer, ctx, nearCam);

    if (this.currentTarget) {
      if (nearCam) {
        const posArr = this.laserGeo.getAttribute('position') as THREE.BufferAttribute;
        posArr.setXYZ(0, this.position.x, 5.15, this.position.z);
        posArr.setXYZ(1, this.currentTarget.position.x, 1.15, this.currentTarget.position.z);
        posArr.needsUpdate = true;
        this.laserLine.visible = true;
      } else {
        this.laserLine.visible = false;
      }

      if (this.attackCooldown <= 0) {
        this.attackCooldown = TURRET_STATS.attackInterval;
        const target = this.currentTarget;
        const baseDmg = getTurretBaseDamage(this.tier);
        const heatMult = target.kind === 'hero' ? Math.min(2.2, 1 + this.consecutiveHeroHits * 0.4) : 1;
        if (target.kind === 'hero') this.consecutiveHeroHits += 1;
        const dmg = Math.round(baseDmg * heatMult);

        if (nearCam) {
          ctx.playSfx('turret_shot', undefined, this.position);
          ctx.spawnProjectile({
            team: this.team,
            owner: this,
            origin: new THREE.Vector3(this.position.x, 5.15, this.position.z),
            dirX: 0,
            dirZ: 0,
            speed: TURRET_STATS.projectileSpeed,
            maxRange: 25,
            radius: 0.55,
            color: this.team === 'blue' ? 0x38bdf8 : 0xff3b30,
            kind: 'homing',
            target,
            blockedByWindWall: false,
            shape: 'orb',
            scale: 1.45,
            onHit: (victim) => {
              ctx.dealDamage(this, victim, dmg, 'physical', { isTurretShot: true });
            },
          });
        } else {
          // Fast off-screen resolution (identical DPS, zero off-screen projectile mesh overhead!)
          ctx.dealDamage(this, target, dmg, 'physical', { suppressPopup: true, isTurretShot: true });
        }
      }
    } else {
      this.laserLine.visible = false;
    }
  }

  private acquireTarget(ctx: CombatContext): CombatUnit | null {
    const enemies = ctx.getEnemyUnits(this.team);
    let best: CombatUnit | null = null;
    let bestRank = 99;
    let bestDist = Infinity;
    for (let i = 0; i < enemies.length; i++) {
      const u = enemies[i];
      // Turret True Sight: intentionally ignores isStealthed() and brush concealment!
      if (!u.alive || isStructureKind(u.kind) || u.kind === 'monster' || u.isUntargetable()) continue;
      const d = u.position.distanceTo(this.position);
      if (d > TURRET_STATS.attackRange + u.radius) continue;
      const r = u.kind === 'summon' ? 0 : u.kind === 'minion' ? 1 : 2;
      if (r < bestRank || (r === bestRank && d < bestDist)) {
        bestRank = r;
        bestDist = d;
        best = u;
      }
    }
    return best;
  }

  public dispose(scene: THREE.Scene): void {
    scene.remove(this.root, this.rangeRing, this.laserLine);
    disposeObject3D(this.root);
    disposeObject3D(this.rangeRing);
    disposeObject3D(this.laserLine);
  }
}

/** Destroyable Official 3D Inhibitor (水晶抑制器) or Nexus Core (主水晶枢纽) */
export class CoreStructureEntity extends BaseNpcUnit {
  public readonly lane: LaneId | 'base';
  public readonly tier: number;
  public readonly prereqAll?: string[];
  public readonly prereqAnyDestroyed?: string[];
  public readonly crystal: THREE.Object3D;
  private readonly intactGroup: THREE.Group;
  private readonly destroyedGroup: THREE.Group;
  private readonly shieldRing: THREE.Mesh;
  private readonly setHitFlashFn: (amount: number) => void;
  private readonly crystalBaseScale: THREE.Vector3;
  private hitFlash = 0;
  public respawnTimer = 0;
  public justRespawned = false;
  public backdoorPopupCooldown = 0;
  private preDetonateActive = false;
  private preDetonateElapsed = 0;
  private shattered = false;

  constructor(spec: RiftStructureSpec, scene: THREE.Scene) {
    const vis =
      spec.kind === 'nexus'
        ? worldModelBank.createNexusVisual(spec.team)
        : worldModelBank.createInhibitorVisual(spec.team);
    vis.root.rotation.y = spec.facingYaw;
    super({
      uid: spec.id,
      kind: spec.kind,
      team: spec.team,
      name: spec.name,
      radius: spec.radius,
      barHeight: spec.kind === 'nexus' ? 6.4 : 4.2,
      maxHp: spec.maxHp,
      armor: spec.kind === 'nexus' ? 30 : 22,
      magicResist: spec.kind === 'nexus' ? 30 : 22,
      pos: spec.pos,
      root: vis.root,
    });
    this.lane = spec.lane;
    this.tier = spec.tier;
    this.prereqAll = spec.prereqAll;
    this.prereqAnyDestroyed = spec.prereqAnyDestroyed;
    this.crystal = vis.crystal;
    this.crystalBaseScale = vis.crystal.scale.clone();
    this.intactGroup = vis.intactGroup;
    this.destroyedGroup = vis.destroyedGroup;
    this.setHitFlashFn = vis.setHitFlash;
    scene.add(this.root);

    const inhibTex = vfxTextureBank.get('./assets/vfx/indicators/aoe_ring.webp');
    const inhibDiam = (spec.radius + 0.65) * 2;
    this.shieldRing = new THREE.Mesh(
      new THREE.PlaneGeometry(inhibDiam, inhibDiam),
      new THREE.MeshBasicMaterial({
        color: spec.team === 'blue' ? 0x38bdf8 : 0xf43f5e,
        map: inhibTex ?? undefined,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.52,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.shieldRing.rotation.x = -Math.PI / 2;
    this.shieldRing.position.set(spec.pos.x, 0.08, spec.pos.z);
    scene.add(this.shieldRing);
  }

  public triggerHitFlash(): void {
    if (!this.root.visible) return;
    this.hitFlash = 1.0;
    this.setHitFlashFn(1.0);
  }

  public getHitFlash(): number {
    return this.hitFlash;
  }

  /** Starts violent pre-explosion Nexus overload & singularity collapse right before shattering into official Destroyed.obj ruins */
  public beginNexusPreDetonate(): void {
    this.preDetonateActive = true;
    this.preDetonateElapsed = 0;
    this.shattered = false;
    this.intactGroup.position.set(0, 0, 0);
    this.intactGroup.scale.set(1, 1, 1);
    this.crystal.scale.copy(this.crystalBaseScale);
    this.crystal.position.y = this.kind === 'nexus' ? 2.65 : 1.72;
    this.intactGroup.visible = true;
    this.destroyedGroup.visible = false;
    this.shieldRing.visible = false;
  }

  /** Swaps intact Nexus/Inhibitor into official Riot Destroyed.obj crater ruins */
  public shatterIntoRuins(): void {
    this.preDetonateActive = false;
    this.shattered = true;
    this.intactGroup.position.set(0, 0, 0);
    this.intactGroup.scale.set(1, 1, 1);
    this.crystal.scale.copy(this.crystalBaseScale);
    this.setHitFlashFn(0);
    this.intactGroup.visible = false;
    this.destroyedGroup.visible = true;
    this.shieldRing.visible = false;
  }

  public syncVisualStateFromAlive(): void {
    if (this.alive) {
      this.preDetonateActive = false;
      this.shattered = false;
      this.intactGroup.position.set(0, 0, 0);
      this.intactGroup.scale.set(1, 1, 1);
      this.crystal.scale.copy(this.crystalBaseScale);
      this.crystal.position.y = this.kind === 'nexus' ? 2.65 : 1.72;
      this.setHitFlashFn(0);
      this.intactGroup.visible = true;
      this.destroyedGroup.visible = false;
    } else if (!this.preDetonateActive) {
      this.shatterIntoRuins();
    }
  }

  public markDestroyed(): void {
    this.alive = false;
    this.hp = 0;
    if (this.kind === 'inhibitor') {
      this.respawnTimer = INHIBITOR_RESPAWN_SEC;
      this.shatterIntoRuins();
    } else {
      this.beginNexusPreDetonate();
    }
  }

  public update(dt: number, ctx: CombatContext): void {
    this.justRespawned = false;
    if (this.backdoorPopupCooldown > 0) {
      this.backdoorPopupCooldown = Math.max(0, this.backdoorPopupCooldown - dt);
    }
    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - dt * 9.5);
      this.setHitFlashFn(this.hitFlash);
    }

    if (!this.alive && this.kind === 'inhibitor' && this.respawnTimer > 0) {
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0) {
        this.respawnTimer = 0;
        this.alive = true;
        this.hp = this.maxHp;
        this.justRespawned = true;
        this.syncVisualStateFromAlive();
        if (ctx.isNearCamera(this.position, 40)) {
          ctx.vfx.spawnRing(this.position, 0.6, 5.2, this.team === 'blue' ? 0x38bdf8 : 0xf43f5e, 0.6);
        }
      }
    }

    const nearCam = ctx.isNearCamera(this.position, 46);
    this.root.visible = nearCam;
    this.shieldRing.visible = nearCam && this.alive;

    if (this.preDetonateActive && !this.shattered) {
      this.preDetonateElapsed += dt;
      const t = this.preDetonateElapsed;
      // 0.00s -> 1.15s: Clamped crystal levitation + violent overload jitter, rapid spin & emissive ramp
      const overloadT = Math.min(1, t / 1.15);
      const collapseT = Math.min(1, Math.max(0, (t - 1.15) / 0.40));
      const collapseEase = collapseT * collapseT;

      const jitter = Math.min(0.44, 0.06 + overloadT * 0.34 + collapseEase * 0.14);
      this.intactGroup.position.set(
        (Math.random() - 0.5) * jitter,
        Math.sin(t * 46) * jitter * 0.32,
        (Math.random() - 0.5) * jitter,
      );

      // Clamped crystal levitation (peaks cleanly at y=3.47u, never runs away!) then snaps toward singularity core (y=2.75u)
      const peakRiseY = 2.65 + 0.82 * (1 - (1 - overloadT) * (1 - overloadT));
      this.crystal.position.y = peakRiseY + (2.75 - peakRiseY) * collapseEase;

      // Spin accelerates from 4.5 -> 26 rad/s during overload and spikes to 44 rad/s during collapse
      this.crystal.rotation.y += dt * (4.5 + overloadT * 21.5 + collapseEase * 18.0);

      // Rapid singularity inward scale-collapse (1.15s -> 1.55s) right before shattering into Destroyed.obj ruins
      const crystalScaleMult = 1.0 + overloadT * 0.12 - collapseEase * 0.78;
      this.crystal.scale.copy(this.crystalBaseScale).multiplyScalar(Math.max(0.28, crystalScaleMult));
      const baseCollapseScale = 1.0 - collapseEase * 0.18;
      this.intactGroup.scale.set(baseCollapseScale, 1.0 - collapseEase * 0.12, baseCollapseScale);

      // Pulsing white-hot emissive overload across the Nexus crown
      const emissiveOverload = Math.min(1.0, overloadT * 0.82 + collapseEase * 0.35 + Math.sin(t * 32) * 0.14);
      this.setHitFlashFn(Math.max(0, emissiveOverload));
      return;
    }

    if (!this.alive) return;
    if (nearCam) {
      this.crystal.rotation.y += dt * (this.kind === 'nexus' ? 1.8 : 1.3);
      this.crystal.position.y = (this.kind === 'nexus' ? 2.65 : 1.72) + Math.sin(performance.now() * 0.003) * 0.14;
      const invuln = ctx.isStructureInvulnerable(this);
      (this.shieldRing.material as THREE.MeshBasicMaterial).opacity = invuln ? 0.52 : 0.16;
    }
  }

  public dispose(scene: THREE.Scene): void {
    scene.remove(this.root, this.shieldRing);
    disposeObject3D(this.root);
    disposeObject3D(this.shieldRing);
  }
}

export class MinionEntity extends BaseNpcUnit {
  public readonly lane: LaneId;
  public readonly minionKind: MinionKind;
  public readonly isCaster: boolean;
  public readonly goldReward: number;
  public readonly xpReward: number;
  private readonly visual: MinionVisualHandle;
  private readonly attackRange: number;
  private readonly attackDamage: number;
  private readonly attackInterval: number;
  private readonly moveSpeed: number;
  private readonly turretDamageMult: number;
  private readonly waypoints: readonly THREE.Vector3[] | null;
  private waypointIdx = 0;
  private attackCooldown = 0;
  private walkPhase = Math.random() * Math.PI * 2;
  private attackAnim = 0;
  private hitFlash = 0;
  private aggroOverrideTarget: CombatUnit | null = null;
  private aggroOverrideTimer = 0;
  public fogHidden = false;
  public baronEmpowered = false;

  public override getDamageReduction(): number {
    const base = super.getDamageReduction();
    return this.baronEmpowered ? Math.min(0.75, base + 0.3) : base;
  }

  constructor(
    uid: string,
    team: Team,
    lane: LaneId,
    minionKind: MinionKind,
    pos: THREE.Vector3,
    waypoints: readonly THREE.Vector3[] | null,
    elapsedSec = 0,
  ) {
    const cfg = getMinionScaledStats(minionKind, elapsedSec);
    const visual = worldModelBank.createMinionVisual(team, minionKind);
    super({
      uid,
      kind: 'minion',
      team,
      name:
        minionKind === 'super'
          ? '超级兵'
          : minionKind === 'siege'
            ? '炮车兵'
            : minionKind === 'caster'
              ? '远程小兵'
              : '近战小兵',
      radius: cfg.radius,
      barHeight: minionKind === 'super' ? 2.2 : minionKind === 'siege' ? 1.92 : 1.55,
      maxHp: cfg.maxHp,
      armor: cfg.armor,
      magicResist: minionKind === 'super' ? 25 : minionKind === 'siege' ? 16 : 8,
      pos,
      root: visual.root,
    });
    this.lane = lane;
    this.visual = visual;
    this.minionKind = minionKind;
    this.isCaster = minionKind === 'caster';
    this.goldReward = cfg.goldReward;
    this.xpReward = cfg.xpReward;
    this.attackRange = cfg.attackRange;
    this.attackDamage = cfg.attackDamage;
    this.attackInterval = cfg.attackInterval;
    this.moveSpeed = cfg.moveSpeed;
    this.turretDamageMult = cfg.turretDamageMult;
    this.waypoints = waypoints;
    this.waypointIdx = waypoints && waypoints.length > 1 ? 1 : 0;
  }

  public triggerHitFlash(): void {
    if (!this.root.visible) return;
    this.hitFlash = 1.0;
    this.visual.setHitFlash(1.0);
  }

  public getHitFlash(): number {
    return this.hitFlash;
  }

  public setChampionAggro(attacker: CombatUnit): void {
    this.aggroOverrideTarget = attacker;
    this.aggroOverrideTimer = 2.5;
  }

  public update(dt: number, ctx: CombatContext): void {
    if (!this.alive) return;
    const isRift = ctx.getTheme() === 'mid';
    const nearCam = !this.fogHidden && ctx.isNearCamera(this.position, 28);
    this.root.visible = nearCam;

    this.tickStatuses(dt, ctx);
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    if (this.aggroOverrideTimer > 0) {
      this.aggroOverrideTimer -= dt;
      if (
        this.aggroOverrideTimer <= 0 ||
        !this.aggroOverrideTarget?.alive ||
        this.aggroOverrideTarget.isStealthed() ||
        !ctx.isUnitVisibleToTeam(this.aggroOverrideTarget, this.team)
      ) {
        this.aggroOverrideTarget = null;
        this.aggroOverrideTimer = 0;
      }
    }
    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - dt * 6.5);
      // Always write back decay (even if minion just left camera frustum) so emissive NEVER stays stuck white!
      this.visual.setHitFlash(this.hitFlash);
    }
    if (this.attackAnim > 0) {
      this.attackAnim = Math.max(0, this.attackAnim - dt * 4.5);
    }

    if (this.isStunned()) {
      this.root.position.set(this.position.x, this.isAirborne() ? 1.15 : 0, this.position.z);
      return;
    }

    // Advance waypoint index whenever we reach the current lane bend/anchor
    if (this.waypoints && this.waypointIdx < this.waypoints.length - 1) {
      const wp = this.waypoints[this.waypointIdx];
      const dSq = (wp.x - this.position.x) ** 2 + (wp.z - this.position.z) ** 2;
      if (dSq < 18) {
        this.waypointIdx++;
      }
    }

    // 4-Layer Minion Anti-Wall / Anti-Jungle Defense:
    // Layer 1: If minion drifted > 7.4u away from its own lane corridor, drop target and leash straight back to lane!
    const selfOffLane = isRift ? getDistanceToSpecificLane(this.lane, this.position.x, this.position.z) : 0;
    const mustLeashBack = isRift && selfOffLane > 7.4;

    // Zero-allocation scan over enemy unit list (LOS + lane-corridor leash + symmetric brush stealth!)
    let target: CombatUnit | null = null;
    if (!mustLeashBack) {
      if (
        this.aggroOverrideTarget &&
        this.aggroOverrideTarget.alive &&
        !this.aggroOverrideTarget.isStealthed() &&
        !this.aggroOverrideTarget.isUntargetable() &&
        ctx.isUnitVisibleToTeam(this.aggroOverrideTarget, this.team) &&
        this.aggroOverrideTarget.position.distanceTo(this.position) <= 9.5 &&
        (!isRift ||
          (getDistanceToSpecificLane(this.lane, this.aggroOverrideTarget.position.x, this.aggroOverrideTarget.position.z) <= 7.8 &&
            hasRiftLineOfSight(
              this.position.x,
              this.position.z,
              this.aggroOverrideTarget.position.x,
              this.aggroOverrideTarget.position.z,
            )))
      ) {
        target = this.aggroOverrideTarget;
      } else {
        const enemies = ctx.getEnemyUnits(this.team);
        let bestScore = Infinity;
        for (let i = 0; i < enemies.length; i++) {
          const u = enemies[i];
          if (
            !u.alive ||
            u.kind === 'monster' ||
            u.isUntargetable() ||
            u.isStealthed() ||
            !ctx.isUnitVisibleToTeam(u, this.team)
          ) {
            continue;
          }
          if (isStructureKind(u.kind) && ctx.isStructureInvulnerable(u)) continue;
          const dx = u.position.x - this.position.x;
          const dz = u.position.z - this.position.z;
          const distSq = dx * dx + dz * dz;
          const aggroR = isStructureKind(u.kind) ? 13.5 : 9.2;
          if (distSq > aggroR * aggroR) continue;
          // Layer 2 & 3: Never aggro through 3D walls or chase heroes into jungle!
          if (isRift) {
            if (u.kind !== 'minion' && !isStructureKind(u.kind)) {
              if (getDistanceToSpecificLane(this.lane, u.position.x, u.position.z) > 7.8) continue;
            }
            if (!hasRiftLineOfSight(this.position.x, this.position.z, u.position.x, u.position.z)) continue;
          }
          const dist = Math.sqrt(distSq);
          const prio =
            u.kind === 'minion' ? 0 : u.kind === 'summon' ? 1 : isStructureKind(u.kind) ? 2.2 : 3.4;
          const score = dist + prio * 1.4;
          if (score < bestScore) {
            bestScore = score;
            target = u;
          }
        }
      }
    }

    let isMoving = false;
    if (target) {
      const dx = target.position.x - this.position.x;
      const dz = target.position.z - this.position.z;
      const dist = Math.hypot(dx, dz) - target.radius;
      this.facingYaw = Math.atan2(dx, dz);

      if (dist <= this.attackRange) {
        if (this.attackCooldown <= 0) {
          this.attackCooldown = this.attackInterval;
          this.attackAnim = 1.0;
          const isStruct = isStructureKind(target.kind);
          const baseDmg = isStruct ? this.attackDamage * this.turretDamageMult : this.attackDamage;
          const dmg = this.baronEmpowered ? Math.round(baseDmg * 1.45) : Math.round(baseDmg);

          if (this.minionKind === 'siege' && nearCam) {
            ctx.spawnProjectile({
              team: this.team,
              owner: this,
              origin: new THREE.Vector3(this.position.x, 1.15, this.position.z),
              dirX: dx,
              dirZ: dz,
              speed: 19,
              maxRange: 10,
              radius: 0.42,
              color: this.team === 'blue' ? 0x38bdf8 : 0xf97316,
              kind: 'homing',
              target,
              shape: 'orb',
              scale: 0.92,
              vfxTex: './assets/vfx/common/glow.webp',
              onHit: (v) => {
                ctx.dealDamage(this, v, dmg, 'physical', { suppressPopup: true });
                if (ctx.isNearCamera(v.position)) {
                  ctx.vfx.spawnBurst(v.position, this.team === 'blue' ? 0x38bdf8 : 0xf97316, 4, 3.5);
                }
              },
            });
          } else if (this.isCaster && nearCam) {
            ctx.spawnProjectile({
              team: this.team,
              owner: this,
              origin: new THREE.Vector3(this.position.x, 1.0, this.position.z),
              dirX: dx,
              dirZ: dz,
              speed: 17,
              maxRange: 10,
              radius: 0.3,
              color: this.team === 'blue' ? 0x60a5fa : 0xf87171,
              kind: 'homing',
              target,
              shape: 'orb',
              scale: 0.55,
              vfxTex: './assets/vfx/common/glow.webp',
              onHit: (v) => ctx.dealDamage(this, v, dmg, 'physical', { suppressPopup: true }),
            });
          } else {
            ctx.dealDamage(this, target, dmg, 'physical', { suppressPopup: true });
          }
        }
      } else if (!this.isRooted()) {
        const len = Math.max(0.01, Math.hypot(dx, dz));
        const spd = this.moveSpeed * this.getMoveSpeedMultiplier();
        let mvX = dx / len;
        let mvZ = dz / len;
        if (isRift) {
          const steered = steerDirectionAroundRiftWalls(this.position, mvX, mvZ, this.team);
          mvX = steered.x;
          mvZ = steered.z;
        }
        this.position.x += mvX * spd * dt;
        this.position.z += mvZ * spd * dt;
        ctx.clampToArena(this.position, this.radius, this.team);
        isMoving = true;
      }
    } else if (!this.isRooted()) {
      const spd = this.moveSpeed * this.getMoveSpeedMultiplier();
      if (this.waypoints && this.waypoints.length > 0) {
        const wp = this.waypoints[Math.min(this.waypointIdx, this.waypoints.length - 1)];
        const dx = wp.x - this.position.x;
        const dz = wp.z - this.position.z;
        const len = Math.max(0.01, Math.hypot(dx, dz));
        let mvX = dx / len;
        let mvZ = dz / len;
        if (isRift) {
          const steered = steerDirectionAroundRiftWalls(this.position, mvX, mvZ, this.team);
          mvX = steered.x;
          mvZ = steered.z;
        }
        this.position.x += mvX * spd * dt;
        this.position.z += mvZ * spd * dt;
        this.facingYaw = Math.atan2(mvX, mvZ);
      } else {
        const dirSign = this.team === 'blue' ? 1 : -1;
        this.position.x += LANE_DIR.x * dirSign * spd * dt;
        this.position.z += LANE_DIR.z * dirSign * spd * dt;
        this.facingYaw = Math.atan2(LANE_DIR.x * dirSign, LANE_DIR.z * dirSign);
      }
      ctx.clampToArena(this.position, this.radius, this.team);
      isMoving = true;
    }

    if (nearCam) {
      const pivot = this.visual.bodyPivot;
      if (isMoving) {
        this.walkPhase += dt * (this.minionKind === 'siege' || this.minionKind === 'super' ? 7.5 : 11.5);
        pivot.position.y = Math.abs(Math.sin(this.walkPhase)) * (this.minionKind === 'siege' ? 0.045 : 0.085);
        pivot.rotation.z = Math.sin(this.walkPhase) * (this.minionKind === 'siege' ? 0.035 : 0.075);
      } else {
        pivot.position.y *= Math.max(0, 1 - dt * 12);
        pivot.rotation.z *= Math.max(0, 1 - dt * 12);
      }
      if (this.attackAnim > 0) {
        const swing = Math.sin(this.attackAnim * Math.PI);
        pivot.rotation.x = this.minionKind === 'melee' || this.minionKind === 'super' ? swing * 0.34 : -swing * 0.22;
        pivot.position.z = this.minionKind === 'melee' || this.minionKind === 'super' ? swing * 0.16 : -swing * 0.09;
      } else {
        pivot.rotation.x = 0;
        pivot.position.z = 0;
      }
      this.root.position.set(this.position.x, 0, this.position.z);
      this.root.rotation.y = this.facingYaw;
    }
  }
}

export class TibbersEntity extends BaseNpcUnit {
  public readonly ownerId: string;
  public remaining: number;
  private readonly visual: TibbersVisualHandle;
  private attackCooldown = 0;
  private burnTick = 0;
  private stompPhase = 0;

  constructor(uid: string, owner: CombatUnit, pos: THREE.Vector3, duration: number) {
    const visual = worldModelBank.createTibbersVisual();
    super({
      uid,
      kind: 'summon',
      team: owner.team,
      name: '提伯斯',
      radius: 0.95,
      barHeight: 2.65,
      maxHp: 1350 + owner.level * 90,
      armor: 38,
      magicResist: 38,
      pos,
      root: visual.root,
    });
    this.visual = visual;
    this.ownerId = owner.uid;
    this.remaining = duration;
  }

  public update(dt: number, ctx: CombatContext): void {
    if (!this.alive) return;
    this.remaining -= dt;
    if (this.remaining <= 0) {
      this.alive = false;
      return;
    }

    const nearCam = ctx.isNearCamera(this.position, 42);
    this.root.visible = nearCam;

    this.tickStatuses(dt, ctx);
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    this.burnTick -= dt;

    if (this.burnTick <= 0) {
      this.burnTick = 0.85;
      if (nearCam) {
        ctx.vfx.spawnRing(this.position, 0.9, 2.9, 0xf97316, 0.34, './assets/vfx/annie/e_circle.webp');
        ctx.vfx.spawnBurst(this.position, 0xf97316, 4, 3.2, './assets/vfx/annie/flames.webp');
      }
      for (const e of ctx.getEnemyUnits(this.team)) {
        if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(this.position) <= 2.9) {
          ctx.dealDamage(this, e, 24, 'magic', { suppressPopup: true });
        }
      }
    }

    if (this.isStunned()) return;

    const enemies = ctx
      .getEnemyUnits(this.team)
      .filter(
        (u) =>
          u.alive &&
          !u.isUntargetable() &&
          !u.isStealthed() &&
          ctx.isUnitVisibleToTeam(u, this.team) &&
          !(isStructureKind(u.kind) && ctx.isStructureInvulnerable(u)),
      )
      .sort((a, b) => {
        const ap = a.kind === 'hero' ? -6 : 0;
        const bp = b.kind === 'hero' ? -6 : 0;
        return ap + a.position.distanceTo(this.position) - (bp + b.position.distanceTo(this.position));
      });
    const target = enemies[0];
    let moving = false;
    if (target && target.position.distanceTo(this.position) < 22) {
      const dx = target.position.x - this.position.x;
      const dz = target.position.z - this.position.z;
      const dist = Math.hypot(dx, dz) - target.radius;
      this.facingYaw = Math.atan2(dx, dz);

      if (dist <= 2.15) {
        if (this.attackCooldown <= 0) {
          this.attackCooldown = 1.05;
          ctx.dealDamage(this, target, 68 + this.level * 6, 'magic');
          if (nearCam) {
            ctx.vfx.spawnBurst(target.position, 0xf97316, 8, 4.5, './assets/vfx/annie/flames.webp');
          }
        }
      } else if (!this.isRooted()) {
        const len = Math.max(0.01, Math.hypot(dx, dz));
        const spd = 4.9 * this.getMoveSpeedMultiplier();
        this.position.x += (dx / len) * spd * dt;
        this.position.z += (dz / len) * spd * dt;
        ctx.clampToArena(this.position, this.radius, this.team);
        moving = true;
      }
    }

    if (nearCam) {
      if (moving) {
        this.stompPhase += dt * 9.5;
        this.visual.bodyPivot.position.y = Math.abs(Math.sin(this.stompPhase)) * 0.14;
        this.visual.bodyPivot.rotation.z = Math.sin(this.stompPhase) * 0.08;
      } else {
        this.visual.bodyPivot.position.y *= Math.max(0, 1 - dt * 10);
        this.visual.bodyPivot.rotation.z *= Math.max(0, 1 - dt * 10);
      }
      this.root.position.set(this.position.x, 0, this.position.z);
      this.root.rotation.y = this.facingYaw;
    }
  }
}

interface PendingMinionSpawn {
  delay: number;
  team: Team;
  lane: LaneId;
  minionKind: MinionKind;
  lateralOffset: number;
}

export type StructureUnit = TurretEntity | CoreStructureEntity;

export class BattlefieldManager {
  private readonly scene: THREE.Scene;
  private readonly theme: MapTheme;
  public readonly turrets: TurretEntity[] = [];
  public readonly coreStructures: CoreStructureEntity[] = [];
  public readonly structureById = new Map<string, StructureUnit>();
  public readonly minions: MinionEntity[] = [];
  public readonly summons: TibbersEntity[] = [];
  public readonly zedShadows: ZedShadowInstance[] = [];
  public readonly luxZones: LuxZoneInstance[] = [];

  private nextWaveTimer = FIRST_WAVE_DELAY + 1.0;
  private waveNumber = 0;
  private elapsedSec = 0;
  private spawnQueue: PendingMinionSpawn[] = [];
  private unitSeq = 1;

  constructor(scene: THREE.Scene, theme: MapTheme = 'mid') {
    this.scene = scene;
    this.theme = theme;

    if (theme === 'aram') {
      const aramSpecs: RiftStructureSpec[] = [
        {
          id: 'turret_blue',
          team: 'blue',
          lane: 'mid',
          kind: 'turret',
          tier: 1,
          name: '蓝方守护塔',
          pos: BLUE_TURRET_POS.clone(),
          facingYaw: Math.PI * 0.75,
          maxHp: TURRET_STATS.maxHp,
          radius: TURRET_STATS.radius,
        },
        {
          id: 'turret_red',
          team: 'red',
          lane: 'mid',
          kind: 'turret',
          tier: 1,
          name: '红方守护塔',
          pos: RED_TURRET_POS.clone(),
          facingYaw: -Math.PI * 0.25,
          maxHp: TURRET_STATS.maxHp,
          radius: TURRET_STATS.radius,
        },
      ];
      for (const spec of aramSpecs) {
        const t = new TurretEntity(spec, scene, theme);
        this.turrets.push(t);
        this.structureById.set(spec.id, t);
      }
    } else {
      for (const spec of RIFT_STRUCTURES) {
        if (spec.kind === 'turret') {
          const t = new TurretEntity(spec, scene, theme);
          this.turrets.push(t);
          this.structureById.set(spec.id, t);
        } else {
          const c = new CoreStructureEntity(spec, scene);
          this.coreStructures.push(c);
          this.structureById.set(spec.id, c);
        }
      }
    }
  }

  public getAllStructures(): StructureUnit[] {
    return [...this.turrets, ...this.coreStructures];
  }

  public isStructureInvulnerable(unit: CombatUnit): boolean {
    const struct = this.structureById.get(unit.uid);
    if (!struct) return false;
    if (struct.prereqAll && struct.prereqAll.length > 0) {
      for (const pid of struct.prereqAll) {
        const pre = this.structureById.get(pid);
        if (pre && pre.alive) return true;
      }
    }
    if (struct.prereqAnyDestroyed && struct.prereqAnyDestroyed.length > 0) {
      const anyDown = struct.prereqAnyDestroyed.some((pid) => {
        const pre = this.structureById.get(pid);
        return pre && !pre.alive;
      });
      if (!anyDown) return true;
    }
    return false;
  }

  public isEnemyNexusDestroyed(team: Team): boolean {
    if (this.theme === 'aram') {
      const t = this.structureById.get(team === 'blue' ? 'turret_blue' : 'turret_red');
      return t ? !t.alive : false;
    }
    const nexus = this.structureById.get(`${team}_nexus`);
    return nexus ? !nexus.alive : false;
  }

  public isLaneInhibitorDown(team: Team, lane: LaneId): boolean {
    if (this.theme === 'aram') return false;
    const inhib = this.structureById.get(`${team}_${lane}_inhib`);
    return inhib ? !inhib.alive : false;
  }

  public forceTurretHeroAggro(attacker: CombatUnit, victimTeam: Team, ctx: CombatContext): void {
    for (let i = 0; i < this.turrets.length; i++) {
      const t = this.turrets[i];
      if (t.alive && t.team === victimTeam) {
        t.forceHeroAggro(attacker, ctx);
      }
    }
  }

  /** Authentic lane minion hero-protection aggro when an enemy hero attacks an allied hero */
  public forceMinionHeroAggro(attacker: CombatUnit, victimPos: THREE.Vector3, victimTeam: Team): void {
    const rSq = 7.8 * 7.8;
    for (let i = 0; i < this.minions.length; i++) {
      const m = this.minions[i];
      if (!m.alive || m.team !== victimTeam) continue;
      const dx = m.position.x - victimPos.x;
      const dz = m.position.z - victimPos.z;
      if (dx * dx + dz * dz <= rSq) {
        m.setChampionAggro(attacker);
      }
    }
  }

  /** Wild Rift Backdoor Protection: true when no opposing minions or summons are within turret attack range */
  public hasBackdoorProtection(structure: CombatUnit): boolean {
    if (!isStructureKind(structure.kind)) return false;
    const rangeSq = (TURRET_STATS.attackRange + 2.2) ** 2;
    for (let i = 0; i < this.minions.length; i++) {
      const m = this.minions[i];
      if (!m.alive || m.team === structure.team) continue;
      const dx = m.position.x - structure.position.x;
      const dz = m.position.z - structure.position.z;
      if (dx * dx + dz * dz <= rangeSq) return false;
    }
    for (let i = 0; i < this.summons.length; i++) {
      const s = this.summons[i];
      if (!s.alive || s.team === structure.team) continue;
      const dx = s.position.x - structure.position.x;
      const dz = s.position.z - structure.position.z;
      if (dx * dx + dz * dz <= rangeSq) return false;
    }
    return true;
  }

  /** Checks how many Tier-1 outer turret plates shattered on HP drop during first 7 minutes (5 plates @ 80/60/40/20/0%) */
  public consumeTurretPlates(turret: TurretEntity, elapsedSec: number): number {
    if (turret.tier !== 1 || turret.platesRemaining <= 0 || elapsedSec > TURRET_PLATING_END_SEC) {
      return 0;
    }
    const hpRatio = Math.max(0, turret.hp / Math.max(1, turret.maxHp));
    const expectedRemaining = Math.ceil(hpRatio * 5);
    if (expectedRemaining < turret.platesRemaining) {
      const broken = turret.platesRemaining - expectedRemaining;
      turret.platesRemaining = expectedRemaining;
      return broken;
    }
    return 0;
  }

  public markStructureDestroyed(unit: CombatUnit): void {
    const st = this.structureById.get(unit.uid);
    if (st instanceof CoreStructureEntity) {
      st.markDestroyed();
    } else {
      unit.alive = false;
    }
  }

  public consumeRespawnedInhibitors(): CoreStructureEntity[] {
    const out: CoreStructureEntity[] = [];
    for (let i = 0; i < this.coreStructures.length; i++) {
      const c = this.coreStructures[i];
      if (c.justRespawned) {
        c.justRespawned = false;
        out.push(c);
      }
    }
    return out;
  }

  public syncAllTurretVisuals(ctx: CombatContext): void {
    for (let i = 0; i < this.turrets.length; i++) {
      this.turrets[i].syncDamageVisual(ctx);
    }
  }

  public getAllNpcUnits(): CombatUnit[] {
    const out: CombatUnit[] = [];
    for (let i = 0; i < this.turrets.length; i++) {
      if (this.turrets[i].alive) out.push(this.turrets[i]);
    }
    for (let i = 0; i < this.coreStructures.length; i++) {
      if (this.coreStructures[i].alive) out.push(this.coreStructures[i]);
    }
    for (let i = 0; i < this.minions.length; i++) {
      if (this.minions[i].alive) out.push(this.minions[i]);
    }
    for (let i = 0; i < this.summons.length; i++) {
      if (this.summons[i].alive) out.push(this.summons[i]);
    }
    return out;
  }

  public spawnTibbers(owner: CombatUnit, pos: THREE.Vector3, duration: number): void {
    for (let i = this.summons.length - 1; i >= 0; i--) {
      if (this.summons[i].ownerId === owner.uid) {
        this.scene.remove(this.summons[i].root);
        disposeObject3D(this.summons[i].root);
        this.summons.splice(i, 1);
      }
    }
    const bear = new TibbersEntity(`tibbers_${this.unitSeq++}`, owner, pos, duration);
    bear.level = owner.level;
    this.scene.add(bear.root);
    this.summons.push(bear);
  }

  public spawnZedShadow(
    owner: CombatUnit,
    pos: THREE.Vector3,
    tag: 'W' | 'R',
    duration: number,
  ): ZedShadowInstance {
    this.removeZedShadow(owner.uid, tag);
    const mesh = worldModelBank.createZedShadowVisual(owner);
    mesh.position.copy(pos);
    mesh.rotation.y = owner.facingYaw;
    this.scene.add(mesh);
    const inst: ZedShadowInstance = {
      id: `shadow_${this.unitSeq++}`,
      ownerId: owner.uid,
      team: owner.team,
      tag,
      position: pos.clone(),
      remaining: duration,
      mesh,
    };
    this.zedShadows.push(inst);
    return inst;
  }

  public removeZedShadow(ownerId: string, tag: 'W' | 'R'): void {
    for (let i = this.zedShadows.length - 1; i >= 0; i--) {
      const sh = this.zedShadows[i];
      if (sh.ownerId === ownerId && sh.tag === tag) {
        this.scene.remove(sh.mesh);
        disposeObject3D(sh.mesh);
        this.zedShadows.splice(i, 1);
      }
    }
  }

  public spawnLuxZone(
    owner: CombatUnit,
    pos: THREE.Vector3,
    radius: number,
    damage: number,
    duration: number,
  ): void {
    const g = new THREE.Group();
    const indTex = vfxTextureBank.get('./assets/vfx/lux/e_indicator.webp');
    const ringTex = vfxTextureBank.get('./assets/vfx/lux/e_ring.webp');
    const flareTex = vfxTextureBank.get('./assets/vfx/lux/e_flare.webp');

    const fill = new THREE.Mesh(
      new THREE.PlaneGeometry(radius * 2.1, radius * 2.1),
      new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        map: indTex ?? undefined,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: indTex ? 0.72 : 0.25,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    fill.rotation.x = -Math.PI / 2;

    const ring = new THREE.Mesh(
      new THREE.PlaneGeometry(radius * 2.15, radius * 2.15),
      new THREE.MeshBasicMaterial({
        color: 0xfde047,
        map: ringTex ?? undefined,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: ringTex ? 0.92 : 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.02;

    const core = new THREE.Sprite(
      new THREE.SpriteMaterial({
        color: 0xfef9c3,
        map: flareTex ?? vfxTextureBank.get('./assets/vfx/common/glow.webp') ?? undefined,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    core.position.y = 0.75;
    core.scale.setScalar(2.1);

    g.add(fill, ring, core);
    g.position.set(pos.x, 0.09, pos.z);
    this.scene.add(g);

    this.luxZones.push({
      id: `lux_e_${this.unitSeq++}`,
      ownerId: owner.uid,
      team: owner.team,
      position: pos.clone(),
      radius,
      damage,
      remaining: duration,
      mesh: g,
    });
  }

  public detonateLuxZone(ownerId: string, ctx: CombatContext): boolean {
    const idx = this.luxZones.findIndex((z) => z.ownerId === ownerId);
    if (idx < 0) return false;
    const zone = this.luxZones[idx];
    this.luxZones.splice(idx, 1);
    this.scene.remove(zone.mesh);
    disposeObject3D(zone.mesh);

    const owner = ctx.getAllUnits().find((u) => u.uid === ownerId);
    if (ctx.isNearCamera(zone.position)) {
      ctx.vfx.spawnRing(zone.position, 0.6, zone.radius + 0.6, 0xfef08a, 0.36, './assets/vfx/lux/e_ring.webp');
      ctx.vfx.spawnBurst(zone.position, 0xfde047, 16, 7, './assets/vfx/lux/e_flare.webp');
      ctx.playSfx('skill_impact');
    }

    if (owner) {
      for (const u of ctx.getEnemyUnits(zone.team)) {
        if (u.alive && !isStructureKind(u.kind) && u.position.distanceTo(zone.position) <= zone.radius + u.radius) {
          ctx.dealDamage(owner, u, zone.damage, 'magic', { skillTag: 'lux_e' });
          u.marks.lux_passive = { remaining: 5.0, sourceId: owner.uid };
        }
      }
    }
    return true;
  }

  public update(dt: number, ctx: CombatContext, matchElapsedSec?: number): void {
    this.elapsedSec = matchElapsedSec !== undefined ? matchElapsedSec : this.elapsedSec + dt;
    // 30-second 3-lane minion wave scheduler
    this.nextWaveTimer -= dt;
    if (this.nextWaveTimer <= 0) {
      this.nextWaveTimer = WAVE_INTERVAL;
      this.enqueueWave();
      if (this.waveNumber === 1) {
        ctx.playAnnouncer('minions_spawned');
      }
    }

    // Drain staggered minion spawns
    for (let i = this.spawnQueue.length - 1; i >= 0; i--) {
      const item = this.spawnQueue[i];
      item.delay -= dt;
      if (item.delay <= 0) {
        this.spawnQueue.splice(i, 1);
        const countInLane = this.minions.filter(
          (m) => m.alive && m.team === item.team && m.lane === item.lane,
        ).length;
        if (countInLane >= MAX_MINIONS_PER_LANE_TEAM) continue;

        let spawnPos: THREE.Vector3;
        let waypoints: readonly THREE.Vector3[] | null = null;
        if (this.theme === 'aram') {
          const basePos = item.team === 'blue' ? BLUE_MINION_SPAWN : RED_MINION_SPAWN;
          spawnPos = basePos.clone().addScaledVector(LANE_PERP, item.lateralOffset);
        } else {
          waypoints = getRiftLaneWaypoints(item.lane, item.team);
          const p0 = waypoints[0];
          const p1 = waypoints[1];
          const dx = p1.x - p0.x;
          const dz = p1.z - p0.z;
          const len = Math.max(0.01, Math.hypot(dx, dz));
          const perpX = -dz / len;
          const perpZ = dx / len;
          spawnPos = new THREE.Vector3(
            p0.x + perpX * item.lateralOffset,
            0,
            p0.z + perpZ * item.lateralOffset,
          );
          ctx.clampToArena(spawnPos, 0.65, item.team);
        }

        const m = new MinionEntity(
          `minion_${this.unitSeq++}`,
          item.team,
          item.lane,
          item.minionKind,
          spawnPos,
          waypoints,
          this.elapsedSec,
        );
        this.scene.add(m.root);
        this.minions.push(m);
      }
    }

    // Structures
    for (let i = 0; i < this.turrets.length; i++) {
      this.turrets[i].update(dt, ctx);
    }
    for (let i = 0; i < this.coreStructures.length; i++) {
      this.coreStructures[i].update(dt, ctx);
    }

    // Minions
    for (let i = this.minions.length - 1; i >= 0; i--) {
      const m = this.minions[i];
      if (!m.alive) {
        this.scene.remove(m.root);
        disposeObject3D(m.root);
        this.minions.splice(i, 1);
        continue;
      }
      m.update(dt, ctx);
    }
    this.separateMinions(ctx);

    // Summons (Tibbers)
    for (let i = this.summons.length - 1; i >= 0; i--) {
      const s = this.summons[i];
      s.update(dt, ctx);
      if (!s.alive) {
        this.scene.remove(s.root);
        disposeObject3D(s.root);
        this.summons.splice(i, 1);
      }
    }

    // Zed Shadows
    for (let i = this.zedShadows.length - 1; i >= 0; i--) {
      const sh = this.zedShadows[i];
      sh.remaining -= dt;
      if (sh.remaining <= 0) {
        this.scene.remove(sh.mesh);
        disposeObject3D(sh.mesh);
        this.zedShadows.splice(i, 1);
      }
    }

    // Lux E Slow Zones
    for (let i = this.luxZones.length - 1; i >= 0; i--) {
      const z = this.luxZones[i];
      z.remaining -= dt;
      z.mesh.rotation.y += dt * 1.15;
      for (const u of ctx.getEnemyUnits(z.team)) {
        if (u.alive && !isStructureKind(u.kind) && u.position.distanceTo(z.position) <= z.radius) {
          u.addStatus({ id: 'lux_e_slow', type: 'slow', duration: 0.35, value: 0.35 });
        }
      }
      if (z.remaining <= 0) {
        this.detonateLuxZone(z.ownerId, ctx);
      }
    }
  }

  private enqueueWave(): void {
    this.waveNumber++;
    const hasSiege = shouldWaveSpawnSiege(this.waveNumber, this.elapsedSec);
    const lanes: LaneId[] = this.theme === 'aram' ? ['mid'] : ['top', 'mid', 'bot'];
    // Balanced wave size for smooth 3-lane 60fps: 2 melee + 2 caster + siege/super (3+3 in ARAM)
    const meleeCount = this.theme === 'aram' ? 3 : 2;
    const casterCount = this.theme === 'aram' ? 3 : 2;
    const offsets = [-0.85, 0.85, 0];

    for (const lane of lanes) {
      for (const team of ['blue', 'red'] as Team[]) {
        const enemyTeam: Team = team === 'blue' ? 'red' : 'blue';
        const hasSuper = this.isLaneInhibitorDown(enemyTeam, lane);
        let idx = 0;

        if (hasSuper) {
          this.spawnQueue.push({
            delay: idx++ * MINION_SPAWN_STAGGER,
            team,
            lane,
            minionKind: 'super',
            lateralOffset: 0,
          });
        }
        for (let i = 0; i < meleeCount; i++) {
          this.spawnQueue.push({
            delay: idx++ * MINION_SPAWN_STAGGER,
            team,
            lane,
            minionKind: 'melee',
            lateralOffset: offsets[i],
          });
        }
        if (hasSiege && !hasSuper) {
          this.spawnQueue.push({
            delay: idx++ * MINION_SPAWN_STAGGER,
            team,
            lane,
            minionKind: 'siege',
            lateralOffset: 0,
          });
        }
        for (let i = 0; i < casterCount; i++) {
          this.spawnQueue.push({
            delay: idx++ * MINION_SPAWN_STAGGER,
            team,
            lane,
            minionKind: 'caster',
            lateralOffset: offsets[i],
          });
        }
      }
    }
  }

  /** Layer 4 anti-wall defense: after crowd separation, re-clamp every displaced minion against 3D walls! */
  private separateMinions(ctx: CombatContext): void {
    const n = this.minions.length;
    for (let i = 0; i < n; i++) {
      const a = this.minions[i];
      let aMoved = false;
      for (let j = i + 1; j < n; j++) {
        const b = this.minions[j];
        if (a.lane !== b.lane) continue;
        const dx = b.position.x - a.position.x;
        const dz = b.position.z - a.position.z;
        const minDist = a.radius + b.radius + 0.16;
        const distSq = dx * dx + dz * dz;
        if (distSq > 0.0001 && distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq);
          const push = (minDist - dist) * 0.35;
          const nx = dx / dist;
          const nz = dz / dist;
          a.position.x -= nx * push;
          a.position.z -= nz * push;
          b.position.x += nx * push;
          b.position.z += nz * push;
          aMoved = true;
          ctx.clampToArena(b.position, b.radius, b.team);
        }
      }
      if (aMoved) {
        ctx.clampToArena(a.position, a.radius, a.team);
      }
    }
  }

  public spawnTestMinion(
    team: Team,
    lane: LaneId,
    pos: THREE.Vector3,
    kind: 'melee' | 'caster' | 'siege' = 'melee',
  ): MinionEntity {
    const waypoints = getRiftLaneWaypoints(lane, team);
    const m = new MinionEntity(
      `minion_${this.unitSeq++}`,
      team,
      lane,
      kind,
      pos.clone(),
      waypoints,
      this.elapsedSec,
    );
    this.scene.add(m.root);
    this.minions.push(m);
    return m;
  }

  public dispose(): void {
    for (const t of this.turrets) t.dispose(this.scene);
    this.turrets.length = 0;
    for (const c of this.coreStructures) c.dispose(this.scene);
    this.coreStructures.length = 0;
    this.structureById.clear();

    for (const m of this.minions) {
      this.scene.remove(m.root);
      disposeObject3D(m.root);
    }
    this.minions.length = 0;
    for (const s of this.summons) {
      this.scene.remove(s.root);
      disposeObject3D(s.root);
    }
    this.summons.length = 0;
    for (const sh of this.zedShadows) {
      this.scene.remove(sh.mesh);
      disposeObject3D(sh.mesh);
    }
    this.zedShadows.length = 0;
    for (const z of this.luxZones) {
      this.scene.remove(z.mesh);
      disposeObject3D(z.mesh);
    }
    this.luxZones.length = 0;
  }
}
