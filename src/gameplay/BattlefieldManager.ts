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
  TURRET_STATS,
  WAVE_INTERVAL,
} from '../config/constants';
import {
  createMinionModel,
  createTibbersModel,
  createTurretModel,
  createZedShadowModel,
} from '../assets/ProceduralModels';
import { disposeObject3D } from '../assets/ModelLoader';
import type { CombatUnit, StatusEffect, Team } from '../types/combat';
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
  public readonly crystal: THREE.Mesh;
  public readonly rangeRing: THREE.Mesh;
  private readonly rangeMat: THREE.MeshBasicMaterial;
  private readonly laserLine: THREE.Line;
  private readonly laserGeo: THREE.BufferGeometry;

  public currentTarget: CombatUnit | null = null;
  public heroAggroOverride: CombatUnit | null = null;
  public attackCooldown = 0;
  public consecutiveHeroHits = 0;

  constructor(team: Team, scene: THREE.Scene) {
    const pos = team === 'blue' ? BLUE_TURRET_POS : RED_TURRET_POS;
    const { root, crystal } = createTurretModel(team);
    super({
      uid: `turret_${team}`,
      kind: 'turret',
      team,
      name: team === 'blue' ? '蓝方中路一塔' : '红方中路一塔',
      radius: TURRET_STATS.radius,
      barHeight: 6.2,
      maxHp: TURRET_STATS.maxHp,
      armor: TURRET_STATS.armor,
      magicResist: TURRET_STATS.magicResist,
      pos,
      root,
    });
    this.crystal = crystal;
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
      new THREE.Vector3(pos.x, 5.15, pos.z),
      new THREE.Vector3(pos.x, 1.0, pos.z),
    ]);
    this.laserLine = new THREE.Line(
      this.laserGeo,
      new THREE.LineBasicMaterial({ color: 0xff2a3a, transparent: true, opacity: 0.92 }),
    );
    this.laserLine.visible = false;
    scene.add(this.laserLine);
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
  public readonly isCaster: boolean;
  public readonly goldReward: number;
  public readonly xpReward: number;
  private readonly attackRange: number;
  private readonly attackDamage: number;
  private readonly attackInterval: number;
  private readonly moveSpeed: number;
  private attackCooldown = 0;

  constructor(uid: string, team: Team, isCaster: boolean, pos: THREE.Vector3) {
    const cfg = isCaster ? CASTER_MINION_STATS : MELEE_MINION_STATS;
    const mesh = createMinionModel(team, isCaster);
    super({
      uid,
      kind: 'minion',
      team,
      name: isCaster ? '远程小兵' : '近战小兵',
      radius: cfg.radius,
      barHeight: 1.55,
      maxHp: cfg.maxHp,
      armor: isCaster ? 6 : 12,
      magicResist: 8,
      pos,
      root: mesh,
    });
    this.isCaster = isCaster;
    this.goldReward = cfg.goldReward;
    this.xpReward = cfg.xpReward;
    this.attackRange = cfg.attackRange;
    this.attackDamage = cfg.attackDamage;
    this.attackInterval = cfg.attackInterval;
    this.moveSpeed = cfg.moveSpeed;
  }

  public update(dt: number, ctx: CombatContext): void {
    if (!this.alive) return;
    this.tickStatuses(dt, ctx);
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);

    if (this.isStunned()) {
      this.root.position.set(this.position.x, this.isAirborne() ? 1.15 : 0, this.position.z);
      return;
    }

    // Acquire nearest enemy within aggro vision (9.5u), prioritizing enemy minions -> summons -> turret -> hero
    const enemies = ctx
      .getEnemyUnits(this.team)
      .filter((u) => u.alive && !u.isUntargetable() && !u.isStealthed());

    let target: CombatUnit | null = null;
    let bestScore = Infinity;
    for (const u of enemies) {
      const dist = u.position.distanceTo(this.position);
      if (dist > 9.5 && u.kind !== 'turret') continue;
      const prio = u.kind === 'minion' ? 0 : u.kind === 'summon' ? 1 : u.kind === 'turret' ? 2.5 : 3.5;
      const score = dist + prio * 1.4;
      if (score < bestScore) {
        bestScore = score;
        target = u;
      }
    }

    if (target) {
      const dist = target.position.distanceTo(this.position) - target.radius;
      const dx = target.position.x - this.position.x;
      const dz = target.position.z - this.position.z;
      this.facingYaw = Math.atan2(dx, dz);

      if (dist <= this.attackRange) {
        if (this.attackCooldown <= 0) {
          this.attackCooldown = this.attackInterval;
          if (this.isCaster) {
            ctx.spawnProjectile({
              team: this.team,
              owner: this,
              origin: this.position.clone().add(new THREE.Vector3(0, 1.0, 0)),
              dirX: dx,
              dirZ: dz,
              speed: 17,
              maxRange: 10,
              radius: 0.3,
              color: this.team === 'blue' ? 0x60a5fa : 0xf87171,
              kind: 'homing',
              target,
              shape: 'orb',
              scale: 0.6,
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
      }
    } else if (!this.isRooted()) {
      // March cleanly down Mid Lane along LANE_DIR
      const dirSign = this.team === 'blue' ? 1 : -1;
      const spd = this.moveSpeed * this.getMoveSpeedMultiplier();
      this.position.x += LANE_DIR.x * dirSign * spd * dt;
      this.position.z += LANE_DIR.z * dirSign * spd * dt;
      this.facingYaw = Math.atan2(LANE_DIR.x * dirSign, LANE_DIR.z * dirSign);
      ctx.clampToArena(this.position, this.radius);
    }

    this.root.position.set(this.position.x, 0, this.position.z);
    this.root.rotation.y = this.facingYaw;
  }
}

export class TibbersEntity extends BaseNpcUnit {
  public readonly ownerId: string;
  public remaining: number;
  private attackCooldown = 0;
  private burnTick = 0;

  constructor(uid: string, owner: CombatUnit, pos: THREE.Vector3, duration: number) {
    const mesh = createTibbersModel();
    super({
      uid,
      kind: 'summon',
      team: owner.team,
      name: '提伯斯',
      radius: 0.95,
      barHeight: 2.55,
      maxHp: 1350 + owner.level * 90,
      armor: 38,
      magicResist: 38,
      pos,
      root: mesh,
    });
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

    // Burn aura around Tibbers
    if (this.burnTick <= 0) {
      this.burnTick = 0.85;
      ctx.vfx.spawnRing(this.position, 0.8, 2.8, 0xf97316, 0.3);
      for (const e of ctx.getEnemyUnits(this.team)) {
        if (e.alive && e.kind !== 'turret' && e.position.distanceTo(this.position) <= 2.9) {
          ctx.dealDamage(this, e, 24, 'magic', { suppressPopup: true });
        }
      }
    }

    if (this.isStunned()) return;

    // Chase nearest enemy hero, else nearest enemy unit
    const enemies = ctx
      .getEnemyUnits(this.team)
      .filter((u) => u.alive && !u.isUntargetable() && !u.isStealthed())
      .sort((a, b) => {
        const ap = a.kind === 'hero' ? -6 : 0;
        const bp = b.kind === 'hero' ? -6 : 0;
        return ap + a.position.distanceTo(this.position) - (bp + b.position.distanceTo(this.position));
      });
    const target = enemies[0];
    if (target) {
      const dx = target.position.x - this.position.x;
      const dz = target.position.z - this.position.z;
      const dist = Math.hypot(dx, dz) - target.radius;
      this.facingYaw = Math.atan2(dx, dz);

      if (dist <= 2.15) {
        if (this.attackCooldown <= 0) {
          this.attackCooldown = 1.05;
          ctx.dealDamage(this, target, 68 + this.level * 6, 'magic');
          ctx.vfx.spawnBurst(target.position, 0xf97316, 6, 4);
        }
      } else if (!this.isRooted()) {
        const len = Math.max(0.01, Math.hypot(dx, dz));
        const spd = 4.9 * this.getMoveSpeedMultiplier();
        this.position.x += (dx / len) * spd * dt;
        this.position.z += (dz / len) * spd * dt;
        ctx.clampToArena(this.position, this.radius);
      }
    }

    this.root.position.set(this.position.x, 0, this.position.z);
    this.root.rotation.y = this.facingYaw;
  }
}

interface PendingMinionSpawn {
  delay: number;
  team: Team;
  isCaster: boolean;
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
  private spawnQueue: PendingMinionSpawn[] = [];
  private unitSeq = 1;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.blueTurret = new TurretEntity('blue', scene);
    this.redTurret = new TurretEntity('red', scene);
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
    const mesh = createZedShadowModel();
    mesh.position.copy(pos);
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
    const fill = new THREE.Mesh(
      new THREE.CircleGeometry(radius, 32),
      new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.25,
        depthWrite: false,
      }),
    );
    fill.rotation.x = -Math.PI / 2;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(radius - 0.2, radius, 32),
      new THREE.MeshBasicMaterial({
        color: 0xfde047,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
    );
    core.position.y = 0.7;
    g.add(fill, ring, core);
    g.position.set(pos.x, 0.08, pos.z);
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
    ctx.vfx.spawnRing(zone.position, 0.5, zone.radius + 0.5, 0xfef08a, 0.35);
    ctx.vfx.spawnBurst(zone.position, 0xfde047, 16, 7);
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
        const m = new MinionEntity(`minion_${this.unitSeq++}`, item.team, item.isCaster, pos);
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
    // 3 Melee + 3 Caster minions per team every 30s
    const offsets = [-0.9, 0, 0.9];
    for (const team of ['blue', 'red'] as Team[]) {
      for (let i = 0; i < 3; i++) {
        this.spawnQueue.push({
          delay: i * MINION_SPAWN_STAGGER,
          team,
          isCaster: false,
          lateralOffset: offsets[i],
        });
      }
      for (let i = 0; i < 3; i++) {
        this.spawnQueue.push({
          delay: (3 + i) * MINION_SPAWN_STAGGER,
          team,
          isCaster: true,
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
