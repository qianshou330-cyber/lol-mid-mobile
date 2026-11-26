import * as THREE from 'three';
import {
  BLUE_MINION_SPAWN,
  BLUE_TURRET_POS,
  CASTER_MINION_STATS,
  FIRST_WAVE_DELAY,
  LANE_DIR,
  LANE_PERP,
  MELEE_MINION_STATS,
  MINION_SPAWN_STAGGER,
  RED_MINION_SPAWN,
  RED_TURRET_POS,
  SIEGE_MINION_STATS,
  TURRET_STATS,
  WAVE_INTERVAL,
} from '../config/constants';
import { disposeObject3D } from '../assets/ModelLoader';
import { vfxTextureBank } from '../assets/VfxTextureBank';
import {
  worldModelBank,
  type MinionKind,
  type MinionVisualHandle,
  type TibbersVisualHandle,
  type TurretVisualHandle,
} from '../assets/WorldModelBank';
import type { CombatUnit, StatusEffect, Team } from '../types/combat';
import type { MapTheme } from '../types/game';
import type { CombatContext, LuxZoneInstance, ZedShadowInstance } from './CombatContext';

class BaseNpcUnit implements CombatUnit {
  public readonly uid: string;
  public readonly kind: 'minion' | 'turret' | 'summon';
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
    kind: 'minion' | 'turret' | 'summon';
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
    if (this.kind === 'turret') return;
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
  public readonly crystal: THREE.Object3D;
  public readonly rangeRing: THREE.Mesh;
  private readonly visual: TurretVisualHandle;
  private readonly rangeMat: THREE.MeshBasicMaterial;
  private readonly laserLine: THREE.Line;
  private readonly laserGeo: THREE.BufferGeometry;
  private damageStage: 0 | 1 | 2 | 3 = 0;

  public currentTarget: CombatUnit | null = null;
  public heroAggroOverride: CombatUnit | null = null;
  public attackCooldown = 0;
  public consecutiveHeroHits = 0;

  constructor(team: Team, scene: THREE.Scene, theme: MapTheme = 'mid') {
    const pos = team === 'blue' ? BLUE_TURRET_POS : RED_TURRET_POS;
    const visual = worldModelBank.createTurretVisual(team, theme);
    super({
      uid: `turret_${team}`,
      kind: 'turret',
      team,
      name: team === 'blue' ? '蓝方中路一塔' : '红方中路一塔',
      radius: TURRET_STATS.radius,
      barHeight: 6.3,
      maxHp: TURRET_STATS.maxHp,
      armor: TURRET_STATS.armor,
      magicResist: TURRET_STATS.magicResist,
      pos,
      root: visual.root,
    });
    this.visual = visual;
    this.crystal = visual.crystal;
    scene.add(this.root);

    // Ground attack range warning ring
    this.rangeMat = new THREE.MeshBasicMaterial({
      color: team === 'blue' ? 0x2ec46c : 0xf59e0b,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: team === 'blue' ? 0.22 : 0.36,
      depthWrite: false,
    });
    this.rangeRing = new THREE.Mesh(
      new THREE.RingGeometry(TURRET_STATS.attackRange - 0.16, TURRET_STATS.attackRange, 56),
      this.rangeMat,
    );
    this.rangeRing.rotation.x = -Math.PI / 2;
    this.rangeRing.position.set(pos.x, 0.06, pos.z);
    scene.add(this.rangeRing);

    // Red lock-on laser beam from crystal to locked target
    this.laserGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(pos.x, 5.4, pos.z),
      new THREE.Vector3(pos.x, 1.0, pos.z),
    ]);
    this.laserLine = new THREE.Line(
      this.laserGeo,
      new THREE.LineBasicMaterial({ color: 0xff2a3a, transparent: true, opacity: 0.92 }),
    );
    this.laserLine.visible = false;
    scene.add(this.laserLine);
  }

  public syncDamageVisual(ctx?: CombatContext): void {
    const ratio = this.alive ? this.hp / Math.max(1, this.maxHp) : 0;
    const nextStage: 0 | 1 | 2 | 3 =
      !this.alive || ratio <= 0 ? 3 : ratio <= 0.33 ? 2 : ratio <= 0.66 ? 1 : 0;
    if (nextStage !== this.damageStage) {
      this.damageStage = nextStage;
      this.visual.setDamageStage(nextStage);
      if (ctx) {
        ctx.vfx.spawnBurst(
          this.position.clone().add(new THREE.Vector3(0, 2.2, 0)),
          nextStage === 3 ? 0xf97316 : 0xcbd5e1,
          nextStage === 3 ? 28 : 14,
          nextStage === 3 ? 9 : 6,
          './assets/vfx/common/smoke.webp',
        );
        ctx.vfx.spawnRing(this.position, 0.8, nextStage === 3 ? 6.5 : 3.6, 0xfbbf24, 0.5);
        ctx.playSfx(nextStage === 3 ? 'kill' : 'skill_impact');
      }
    }
  }

  public forceHeroAggro(attacker: CombatUnit, ctx: CombatContext): void {
    if (!this.alive || attacker.team === this.team) return;
    if (attacker.position.distanceTo(this.position) <= TURRET_STATS.attackRange + 0.5) {
      if (this.currentTarget !== attacker) {
        this.heroAggroOverride = attacker;
        this.currentTarget = attacker;
        this.consecutiveHeroHits = 0;
        if (attacker.team === 'blue') {
          ctx.playSfx('turret_lock');
          ctx.vfx.spawnPopup(attacker.position, '防御塔锁定!', 'status');
        }
      }
    }
  }

  public update(dt: number, ctx: CombatContext): void {
    this.syncDamageVisual(ctx);
    if (!this.alive) {
      this.rangeRing.visible = false;
      this.laserLine.visible = false;
      return;
    }

    this.crystal.rotation.y += dt * 1.6;
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);

    // Validate current target
    if (
      this.currentTarget &&
      (!this.currentTarget.alive ||
        this.currentTarget.isUntargetable() ||
        this.currentTarget.isStealthed() ||
        this.currentTarget.position.distanceTo(this.position) > TURRET_STATS.attackRange + 0.5)
    ) {
      this.currentTarget = null;
      this.heroAggroOverride = null;
      this.consecutiveHeroHits = 0;
    }

    if (!this.currentTarget) {
      this.currentTarget = this.acquireTarget(ctx);
      if (this.currentTarget?.kind === 'hero' && this.currentTarget.team === 'blue') {
        ctx.playSfx('turret_lock');
      }
    }

    // Visual warning ring intensity for enemy (red) turret when player enters range
    const playerHero = ctx.getAlliedHero('blue');
    if (this.team === 'red' && playerHero && playerHero.alive) {
      const distPlayer = playerHero.position.distanceTo(this.position);
      if (this.currentTarget === playerHero) {
        this.rangeMat.color.setHex(0xef4444);
        this.rangeMat.opacity = 0.72;
      } else if (distPlayer <= TURRET_STATS.attackRange + 1.5) {
        this.rangeMat.color.setHex(0xf97316);
        this.rangeMat.opacity = 0.48;
      } else {
        this.rangeMat.color.setHex(0xf59e0b);
        this.rangeMat.opacity = 0.26;
      }
    }

    if (this.currentTarget) {
      const posArr = this.laserGeo.getAttribute('position') as THREE.BufferAttribute;
      posArr.setXYZ(0, this.position.x, 5.15, this.position.z);
      posArr.setXYZ(1, this.currentTarget.position.x, 1.15, this.currentTarget.position.z);
      posArr.needsUpdate = true;
      this.laserLine.visible = true;

      if (this.attackCooldown <= 0) {
        this.attackCooldown = TURRET_STATS.attackInterval;
        const target = this.currentTarget;
        const heatMult = target.kind === 'hero' ? Math.min(2.2, 1 + this.consecutiveHeroHits * 0.35) : 1;
        if (target.kind === 'hero') this.consecutiveHeroHits += 1;
        const dmg = Math.round(TURRET_STATS.attackDamage * heatMult);

        ctx.playSfx('turret_shot');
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
            ctx.dealDamage(this, victim, dmg, 'physical');
            ctx.vfx.spawnBurst(victim.position, this.team === 'blue' ? 0x38bdf8 : 0xef4444, 8, 5);
          },
        });
      }
    } else {
      this.laserLine.visible = false;
    }
  }

  private acquireTarget(ctx: CombatContext): CombatUnit | null {
    const inRange = ctx
      .getEnemyUnits(this.team)
      .filter(
        (u) =>
          u.alive &&
          u.kind !== 'turret' &&
          !u.isUntargetable() &&
          !u.isStealthed() &&
          u.position.distanceTo(this.position) <= TURRET_STATS.attackRange,
      );
    if (inRange.length === 0) return null;

    // Classic LoL priority: Summons (Tibbers) -> Minions (closest) -> Enemy Hero
    inRange.sort((a, b) => {
      const rank = (u: CombatUnit) => (u.kind === 'summon' ? 0 : u.kind === 'minion' ? 1 : 2);
      const rDiff = rank(a) - rank(b);
      if (rDiff !== 0) return rDiff;
      return a.position.distanceTo(this.position) - b.position.distanceTo(this.position);
    });
    return inRange[0];
  }

  public dispose(scene: THREE.Scene): void {
    scene.remove(this.root, this.rangeRing, this.laserLine);
    disposeObject3D(this.root);
    disposeObject3D(this.rangeRing);
    disposeObject3D(this.laserLine);
  }
}

export class MinionEntity extends BaseNpcUnit {
  public readonly minionKind: MinionKind;
  public readonly isCaster: boolean;
  public readonly goldReward: number;
  public readonly xpReward: number;
  private readonly visual: MinionVisualHandle;
  private readonly attackRange: number;
  private readonly attackDamage: number;
  private readonly attackInterval: number;
  private readonly moveSpeed: number;
  private attackCooldown = 0;
  private walkPhase = Math.random() * Math.PI * 2;
  private attackAnim = 0;
  private hitFlash = 0;

  constructor(uid: string, team: Team, minionKind: MinionKind, pos: THREE.Vector3) {
    const cfg =
      minionKind === 'siege'
        ? SIEGE_MINION_STATS
        : minionKind === 'caster'
          ? CASTER_MINION_STATS
          : MELEE_MINION_STATS;
    const visual = worldModelBank.createMinionVisual(team, minionKind);
    super({
      uid,
      kind: 'minion',
      team,
      name: minionKind === 'siege' ? '炮车兵' : minionKind === 'caster' ? '远程小兵' : '近战小兵',
      radius: cfg.radius,
      barHeight: minionKind === 'siege' ? 1.92 : 1.55,
      maxHp: cfg.maxHp,
      armor: minionKind === 'siege' ? 20 : minionKind === 'caster' ? 6 : 12,
      magicResist: minionKind === 'siege' ? 16 : 8,
      pos,
      root: visual.root,
    });
    this.visual = visual;
    this.minionKind = minionKind;
    this.isCaster = minionKind === 'caster';
    this.goldReward = cfg.goldReward;
    this.xpReward = cfg.xpReward;
    this.attackRange = cfg.attackRange;
    this.attackDamage = cfg.attackDamage;
    this.attackInterval = cfg.attackInterval;
    this.moveSpeed = cfg.moveSpeed;
  }

  public triggerHitFlash(): void {
    this.hitFlash = 1.0;
    this.visual.setHitFlash(1.0);
  }

  public update(dt: number, ctx: CombatContext): void {
    if (!this.alive) return;
    this.tickStatuses(dt, ctx);
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - dt * 5.5);
      this.visual.setHitFlash(this.hitFlash);
    }
    if (this.attackAnim > 0) {
      this.attackAnim = Math.max(0, this.attackAnim - dt * 4.5);
    }

    if (this.isStunned()) {
      this.root.position.set(this.position.x, this.isAirborne() ? 1.15 : 0, this.position.z);
      return;
    }

    // Zero-allocation scan over cached enemy unit list (prioritizing minions -> summons -> turret -> hero)
    const enemies = ctx.getEnemyUnits(this.team);
    let target: CombatUnit | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < enemies.length; i++) {
      const u = enemies[i];
      if (!u.alive || u.isUntargetable() || u.isStealthed()) continue;
      const dist = u.position.distanceTo(this.position);
      if (dist > 9.5 && u.kind !== 'turret') continue;
      const prio = u.kind === 'minion' ? 0 : u.kind === 'summon' ? 1 : u.kind === 'turret' ? 2.5 : 3.5;
      const score = dist + prio * 1.4;
      if (score < bestScore) {
        bestScore = score;
        target = u;
      }
    }

    let isMoving = false;
    if (target) {
      const dist = target.position.distanceTo(this.position) - target.radius;
      const dx = target.position.x - this.position.x;
      const dz = target.position.z - this.position.z;
      this.facingYaw = Math.atan2(dx, dz);

      if (dist <= this.attackRange) {
        if (this.attackCooldown <= 0) {
          this.attackCooldown = this.attackInterval;
          this.attackAnim = 1.0;
          if (this.minionKind === 'siege') {
            const siegeDmg =
              target.kind === 'turret'
                ? this.attackDamage * SIEGE_MINION_STATS.turretDamageMult
                : this.attackDamage;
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
                ctx.dealDamage(this, v, siegeDmg, 'physical', { suppressPopup: true });
                ctx.vfx.spawnBurst(v.position, this.team === 'blue' ? 0x38bdf8 : 0xf97316, 4, 3.5);
              },
            });
          } else if (this.isCaster) {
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
              onHit: (v) => ctx.dealDamage(this, v, this.attackDamage, 'physical', { suppressPopup: true }),
            });
          } else {
            ctx.dealDamage(this, target, this.attackDamage, 'physical', { suppressPopup: true });
          }
        }
      } else if (!this.isRooted()) {
        const len = Math.max(0.01, Math.hypot(dx, dz));
        const spd = this.moveSpeed * this.getMoveSpeedMultiplier();
        this.position.x += (dx / len) * spd * dt;
        this.position.z += (dz / len) * spd * dt;
        ctx.clampToArena(this.position, this.radius);
        isMoving = true;
      }
    } else if (!this.isRooted()) {
      // March cleanly down Mid Lane along LANE_DIR
      const dirSign = this.team === 'blue' ? 1 : -1;
      const spd = this.moveSpeed * this.getMoveSpeedMultiplier();
      this.position.x += LANE_DIR.x * dirSign * spd * dt;
      this.position.z += LANE_DIR.z * dirSign * spd * dt;
      this.facingYaw = Math.atan2(LANE_DIR.x * dirSign, LANE_DIR.z * dirSign);
      ctx.clampToArena(this.position, this.radius);
      isMoving = true;
    }

    // Lively locomotion bob, lean, and attack lunge on official 3D minion model
    const pivot = this.visual.bodyPivot;
    if (isMoving) {
      this.walkPhase += dt * (this.minionKind === 'siege' ? 7.5 : 11.5);
      pivot.position.y = Math.abs(Math.sin(this.walkPhase)) * (this.minionKind === 'siege' ? 0.045 : 0.085);
      pivot.rotation.z = Math.sin(this.walkPhase) * (this.minionKind === 'siege' ? 0.035 : 0.075);
    } else {
      pivot.position.y *= Math.max(0, 1 - dt * 12);
      pivot.rotation.z *= Math.max(0, 1 - dt * 12);
    }
    if (this.attackAnim > 0) {
      const swing = Math.sin(this.attackAnim * Math.PI);
      pivot.rotation.x = this.minionKind === 'melee' ? swing * 0.34 : -swing * 0.22;
      pivot.position.z = this.minionKind === 'melee' ? swing * 0.16 : -swing * 0.09;
    } else {
      pivot.rotation.x = 0;
      pivot.position.z = 0;
    }

    this.root.position.set(this.position.x, 0, this.position.z);
    this.root.rotation.y = this.facingYaw;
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

    this.tickStatuses(dt, ctx);
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    this.burnTick -= dt;

    // Burn aura around Tibbers using official Annie flame decals
    if (this.burnTick <= 0) {
      this.burnTick = 0.85;
      ctx.vfx.spawnRing(this.position, 0.9, 2.9, 0xf97316, 0.34, './assets/vfx/annie/e_circle.webp');
      ctx.vfx.spawnBurst(this.position, 0xf97316, 4, 3.2, './assets/vfx/annie/flames.webp');
      for (const e of ctx.getEnemyUnits(this.team)) {
        if (e.alive && e.kind !== 'turret' && e.position.distanceTo(this.position) <= 2.9) {
          ctx.dealDamage(this, e, 24, 'magic', { suppressPopup: true });
        }
      }
    }

    if (this.isStunned()) return;

    const enemies = ctx
      .getEnemyUnits(this.team)
      .filter((u) => u.alive && !u.isUntargetable() && !u.isStealthed())
      .sort((a, b) => {
        const ap = a.kind === 'hero' ? -6 : 0;
        const bp = b.kind === 'hero' ? -6 : 0;
        return ap + a.position.distanceTo(this.position) - (bp + b.position.distanceTo(this.position));
      });
    const target = enemies[0];
    let moving = false;
    if (target) {
      const dx = target.position.x - this.position.x;
      const dz = target.position.z - this.position.z;
      const dist = Math.hypot(dx, dz) - target.radius;
      this.facingYaw = Math.atan2(dx, dz);

      if (dist <= 2.15) {
        if (this.attackCooldown <= 0) {
          this.attackCooldown = 1.05;
          ctx.dealDamage(this, target, 68 + this.level * 6, 'magic');
          ctx.vfx.spawnBurst(target.position, 0xf97316, 8, 4.5, './assets/vfx/annie/flames.webp');
        }
      } else if (!this.isRooted()) {
        const len = Math.max(0.01, Math.hypot(dx, dz));
        const spd = 4.9 * this.getMoveSpeedMultiplier();
        this.position.x += (dx / len) * spd * dt;
        this.position.z += (dz / len) * spd * dt;
        ctx.clampToArena(this.position, this.radius);
        moving = true;
      }
    }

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

interface PendingMinionSpawn {
  delay: number;
  team: Team;
  minionKind: MinionKind;
  lateralOffset: number;
}

export class BattlefieldManager {
  private readonly scene: THREE.Scene;
  public readonly blueTurret: TurretEntity;
  public readonly redTurret: TurretEntity;
  public readonly minions: MinionEntity[] = [];
  public readonly summons: TibbersEntity[] = [];
  public readonly zedShadows: ZedShadowInstance[] = [];
  public readonly luxZones: LuxZoneInstance[] = [];

  private nextWaveTimer = FIRST_WAVE_DELAY;
  private waveNumber = 0;
  private spawnQueue: PendingMinionSpawn[] = [];
  private unitSeq = 1;

  constructor(scene: THREE.Scene, theme: MapTheme = 'mid') {
    this.scene = scene;
    this.blueTurret = new TurretEntity('blue', scene, theme);
    this.redTurret = new TurretEntity('red', scene, theme);
  }

  public getAllNpcUnits(): CombatUnit[] {
    const out: CombatUnit[] = [];
    if (this.blueTurret.alive) out.push(this.blueTurret);
    if (this.redTurret.alive) out.push(this.redTurret);
    for (const m of this.minions) if (m.alive) out.push(m);
    for (const s of this.summons) if (s.alive) out.push(s);
    return out;
  }

  public spawnTibbers(owner: CombatUnit, pos: THREE.Vector3, duration: number): void {
    // Replace existing Tibbers from same owner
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
    ctx.vfx.spawnRing(zone.position, 0.6, zone.radius + 0.6, 0xfef08a, 0.36, './assets/vfx/lux/e_ring.webp');
    ctx.vfx.spawnBurst(zone.position, 0xfde047, 16, 7, './assets/vfx/lux/e_flare.webp');
    ctx.playSfx('skill_impact');

    if (owner) {
      for (const u of ctx.getEnemyUnits(zone.team)) {
        if (u.alive && u.kind !== 'turret' && u.position.distanceTo(zone.position) <= zone.radius + u.radius) {
          ctx.dealDamage(owner, u, zone.damage, 'magic', { skillTag: 'lux_e' });
          u.marks.lux_passive = { remaining: 5.0, sourceId: owner.uid };
        }
      }
    }
    return true;
  }

  public update(dt: number, ctx: CombatContext): void {
    // 30-second minion wave scheduler
    this.nextWaveTimer -= dt;
    if (this.nextWaveTimer <= 0) {
      this.nextWaveTimer = WAVE_INTERVAL;
      this.enqueueWave();
    }

    // Drain staggered minion spawns
    for (let i = this.spawnQueue.length - 1; i >= 0; i--) {
      const item = this.spawnQueue[i];
      item.delay -= dt;
      if (item.delay <= 0) {
        const basePos = item.team === 'blue' ? BLUE_MINION_SPAWN : RED_MINION_SPAWN;
        const pos = basePos.clone().addScaledVector(LANE_PERP, item.lateralOffset);
        const m = new MinionEntity(`minion_${this.unitSeq++}`, item.team, item.minionKind, pos);
        this.scene.add(m.root);
        this.minions.push(m);
        this.spawnQueue.splice(i, 1);
      }
    }

    // Turrets
    this.blueTurret.update(dt, ctx);
    this.redTurret.update(dt, ctx);

    // Minions + simple pairwise separation so wave lines stay readable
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
    this.separateMinions();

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
        if (u.alive && u.kind !== 'turret' && u.position.distanceTo(z.position) <= z.radius) {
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
    // Authentic LoL mid-lane wave cadence: 3 Melee + (1 Siege Cannon every 3rd wave) + 3 Caster!
    const hasSiege = this.waveNumber % 3 === 0;
    const offsets = [-0.9, 0, 0.9];
    for (const team of ['blue', 'red'] as Team[]) {
      for (let i = 0; i < 3; i++) {
        this.spawnQueue.push({
          delay: i * MINION_SPAWN_STAGGER,
          team,
          minionKind: 'melee',
          lateralOffset: offsets[i],
        });
      }
      if (hasSiege) {
        this.spawnQueue.push({
          delay: 3 * MINION_SPAWN_STAGGER,
          team,
          minionKind: 'siege',
          lateralOffset: 0,
        });
      }
      const casterBaseIdx = hasSiege ? 4 : 3;
      for (let i = 0; i < 3; i++) {
        this.spawnQueue.push({
          delay: (casterBaseIdx + i) * MINION_SPAWN_STAGGER,
          team,
          minionKind: 'caster',
          lateralOffset: offsets[i],
        });
      }
    }
  }

  private separateMinions(): void {
    const n = this.minions.length;
    for (let i = 0; i < n; i++) {
      const a = this.minions[i];
      for (let j = i + 1; j < n; j++) {
        const b = this.minions[j];
        const dx = b.position.x - a.position.x;
        const dz = b.position.z - a.position.z;
        const minDist = a.radius + b.radius + 0.15;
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
        }
      }
    }
  }

  public dispose(): void {
    this.blueTurret.dispose(this.scene);
    this.redTurret.dispose(this.scene);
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
