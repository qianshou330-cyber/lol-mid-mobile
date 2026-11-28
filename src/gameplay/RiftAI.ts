import * as THREE from 'three';
import {
  FOUNTAIN_HEAL_RADIUS,
  LANE_DIR,
  SUMMONER_SMITE_COOLDOWN,
  SUMMONER_SMITE_RANGE,
  TURRET_STATS,
  getSmiteMonsterDamage,
} from '../config/constants';
import { getRecommendedNextItems, ITEM_BY_ID } from '../config/items';
import {
  RIFT_LANE_CLASH_CENTER,
  RIFT_NEXUS_POS,
  findRiftPath,
  getRiftLaneWaypoints,
  hasRiftLineOfSight,
  steerDirectionAroundRiftWalls,
} from '../config/riftMap';
import { executeAutoAttack, executeHeroSkill } from '../heroes/skillExecutors';
import type { CombatUnit, Team } from '../types/combat';
import type { LaneId } from '../types/game';
import type { SkillSlot } from '../types/hero';
import { isStructureKind, type CombatContext } from './CombatContext';
import type { HeroEntity } from './HeroEntity';
import { JungleMonsterEntity } from './JungleManager';

const LANES: LaneId[] = ['top', 'mid', 'bot'];

/**
 * Full 5v5 3-Lane AI Controller supporting BOTH Blue AI Teammates and Red AI Opponents
 * (plus 1-lane ARAM mode):
 * - v2.6.0 Zero-Stuck NavGrid A* Pathfinding + 0.55s displacement stuck-recovery watchdog
 * - v2.6.0 Strict 4-State Minion-First Turret Siege Machine:
 *     1) Immediate exit if turret locks onto AI (drops aggro cleanly)
 *     2) Smooth hold outside turret range (attackRange + 2.2u) while waiting for allied minions
 *     3) Enter & focus-siege turret ONLY after healthy allied minions enter turret range
 *     4) Suppress non-execute hero pokes under enemy turret + instant retreat when last tanking minion dies
 * - Auto-levels skills respecting Wild Rift Lv.5 Ult unlock & buys hero-tailored build trees in Fountain
 * - Roam/Jungler AI clears camps, contests Dragon/Baron with Smite & responds to team pings
 */
export class RiftAIController {
  private decisionCooldown = Math.random() * 0.4;
  private dodgeTimer = 0;
  private dodgeDirX = 0;
  private dodgeDirZ = 0;
  private strafeSign = Math.random() < 0.5 ? 1 : -1;
  private strafeFlipTimer = 1.6 + Math.random() * 1.8;
  private activeLane: LaneId;
  private roamTimer = 8 + Math.random() * 6;
  private waypointIdx = 1;
  private shopCheckTimer = 0.8;

  // v2.6.0 A* navigation cache & anti-stuck watchdog
  private navPath: THREE.Vector3[] = [];
  private navGoalX = Number.NaN;
  private navGoalZ = Number.NaN;
  private navReplanTimer = 0;
  private stuckTimer = 0;
  private lastCheckX = Number.NaN;
  private lastCheckZ = Number.NaN;
  private unstuckImpulseTimer = 0;
  private unstuckDirX = 0;
  private unstuckDirZ = 0;

  constructor(initialLane: LaneId) {
    this.activeLane = initialLane;
  }

  public update(dt: number, ai: HeroEntity, ctx: CombatContext): void {
    this.navReplanTimer = Math.max(0, this.navReplanTimer - dt);
    this.updateDecision(dt, ai, ctx);

    if (ctx.getTheme() === 'mid' && ai.alive && !ai.recalling) {
      const mag = Math.hypot(ai.moveInputX, ai.moveInputZ);
      if (mag > 0.08) {
        // Stuck-detection watchdog: if AI intends to move but barely displaced over 0.55s, force A* replan + perpendicular slip
        if (!Number.isFinite(this.lastCheckX)) {
          this.lastCheckX = ai.position.x;
          this.lastCheckZ = ai.position.z;
          this.stuckTimer = 0;
        } else if (!ai.isStunned() && !ai.isRooted() && !ai.isAirborne()) {
          this.stuckTimer += dt;
          if (this.stuckTimer >= 0.55) {
            const moved = Math.hypot(ai.position.x - this.lastCheckX, ai.position.z - this.lastCheckZ);
            this.lastCheckX = ai.position.x;
            this.lastCheckZ = ai.position.z;
            this.stuckTimer = 0;
            if (moved < 0.38) {
              this.navPath.length = 0;
              this.navReplanTimer = 0;
              this.navGoalX = Number.NaN;
              const nx = ai.moveInputX / mag;
              const nz = ai.moveInputZ / mag;
              const side = this.strafeSign;
              this.unstuckDirX = -nz * side * 0.85 - nx * 0.52;
              this.unstuckDirZ = nx * side * 0.85 - nz * 0.52;
              this.unstuckImpulseTimer = 0.35;
              this.strafeSign *= -1;
            }
          }
        }

        if (this.unstuckImpulseTimer > 0) {
          this.unstuckImpulseTimer -= dt;
          ai.moveInputX = this.unstuckDirX;
          ai.moveInputZ = this.unstuckDirZ;
        }

        const curMag = Math.hypot(ai.moveInputX, ai.moveInputZ);
        if (curMag > 0.08) {
          const steered = steerDirectionAroundRiftWalls(
            ai.position,
            ai.moveInputX / curMag,
            ai.moveInputZ / curMag,
            ai.team,
          );
          ai.moveInputX = steered.x * Math.min(1, curMag);
          ai.moveInputZ = steered.z * Math.min(1, curMag);
        }
      } else {
        this.stuckTimer = 0;
        this.lastCheckX = ai.position.x;
        this.lastCheckZ = ai.position.z;
      }
    }
  }

  /**
   * Steers AI cleanly toward world destination (destX, destZ) using direct LOS when open
   * and 80x80 NavGrid A* pathfinding when blocked by jungle cliffs, pits, or Base walls!
   */
  private moveToward(ai: HeroEntity, destX: number, destZ: number, ctx: CombatContext): void {
    const dx = destX - ai.position.x;
    const dz = destZ - ai.position.z;
    const directDist = Math.hypot(dx, dz);
    if (directDist <= 0.35) {
      ai.moveInputX = 0;
      ai.moveInputZ = 0;
      return;
    }

    if (ctx.getTheme() !== 'mid' || hasRiftLineOfSight(ai.position.x, ai.position.z, destX, destZ, ai.team, 0.5)) {
      this.navPath.length = 0;
      ai.moveInputX = dx / directDist;
      ai.moveInputZ = dz / directDist;
      return;
    }

    const goalMoved =
      !Number.isFinite(this.navGoalX) || Math.hypot(destX - this.navGoalX, destZ - this.navGoalZ) > 3.2;
    if (this.navPath.length === 0 || (goalMoved && this.navReplanTimer <= 0)) {
      this.navPath = findRiftPath(ai.position, new THREE.Vector3(destX, 0, destZ), ai.team);
      this.navGoalX = destX;
      this.navGoalZ = destZ;
      this.navReplanTimer = 0.55;
    }

    while (this.navPath.length > 1 && ai.position.distanceTo(this.navPath[0]) < 2.2) {
      this.navPath.shift();
    }

    const nextPt = this.navPath[0];
    if (nextPt) {
      const ndx = nextPt.x - ai.position.x;
      const ndz = nextPt.z - ai.position.z;
      const nDist = Math.hypot(ndx, ndz);
      if (nDist > 0.15) {
        ai.moveInputX = ndx / nDist;
        ai.moveInputZ = ndz / nDist;
        return;
      }
    }
    ai.moveInputX = dx / directDist;
    ai.moveInputZ = dz / directDist;
  }

  /**
   * Returns true iff at least one healthy allied minion/summon is safely tanking inside `turret`'s
   * attack range so AI can enter and siege without taking turret fire.
   */
  private hasHealthyMinionsTanking(turret: CombatUnit, aiTeam: Team, ctx: CombatContext): boolean {
    const enemyTeam: Team = aiTeam === 'blue' ? 'red' : 'blue';
    // ctx.getEnemyUnits(enemyTeam) returns all alive units belonging to aiTeam
    const alliedUnits = ctx.getEnemyUnits(enemyTeam);
    let insideCount = 0;
    let hasHealthyTank = false;
    const tankRadius = TURRET_STATS.attackRange - 0.35;
    for (let k = 0; k < alliedUnits.length; k++) {
      const u = alliedUnits[k];
      if (!u.alive || (u.kind !== 'minion' && u.kind !== 'summon')) continue;
      if (u.position.distanceTo(turret.position) <= tankRadius) {
        insideCount++;
        const minSafeHp = u.maxHp >= 750 ? 130 : 160;
        if (u.hp >= minSafeHp) {
          hasHealthyTank = true;
        }
      }
    }
    return insideCount >= 2 || hasHealthyTank;
  }

  /** Returns the alive enemy turret if `pos` lies within `TURRET_STATS.attackRange + margin` */
  private findThreateningEnemyTurret(
    pos: THREE.Vector3,
    enemyTeam: Team,
    ctx: CombatContext,
    margin: number,
  ): CombatUnit | null {
    const enemyTurrets = ctx.getAliveTurrets(enemyTeam);
    const limit = TURRET_STATS.attackRange + margin;
    let closest: CombatUnit | null = null;
    let closestDist = Infinity;
    for (let i = 0; i < enemyTurrets.length; i++) {
      const t = enemyTurrets[i];
      const d = pos.distanceTo(t.position);
      if (d <= limit && d < closestDist) {
        closest = t;
        closestDist = d;
      }
    }
    return closest;
  }

  private updateDecision(dt: number, ai: HeroEntity, ctx: CombatContext): void {
    const ownFountain = ctx.getFountainPosition(ai.team);

    // 1. Auto-spend skill points (even while dead) respecting Wild Rift Lv.5 Ult gating
    if (ai.skillPoints > 0) {
      const order: SkillSlot[] = ['R', 'Q', 'E', 'W'];
      for (const s of order) {
        if (ai.upgradeSkill(s)) break;
      }
    }

    // 2. Auto-buy hero-tailored recommended items ONLY in Fountain or while respawning!
    this.shopCheckTimer -= dt;
    if (this.shopCheckTimer <= 0) {
      this.shopCheckTimer = 1.8;
      const canShop = !ai.alive || ai.position.distanceTo(ownFountain) <= FOUNTAIN_HEAL_RADIUS + 4.5;
      if (canShop) {
        const recs = getRecommendedNextItems(ai.config.id, ai.ownedItemIds, ai.gold);
        for (const id of recs) {
          const it = ITEM_BY_ID.get(id);
          if (it && ai.buyItem(it).ok) break;
        }
      }
    }

    if (!ai.alive) {
      ai.moveInputX = 0;
      ai.moveInputZ = 0;
      this.waypointIdx = 1;
      this.navPath.length = 0;
      this.stuckTimer = 0;
      return;
    }

    const enemyTeam: Team = ai.team === 'blue' ? 'red' : 'blue';
    const isAram = ctx.getTheme() === 'aram';

    this.decisionCooldown = Math.max(0, this.decisionCooldown - dt);
    this.strafeFlipTimer -= dt;
    if (this.strafeFlipTimer <= 0) {
      this.strafeFlipTimer = 1.7 + Math.random() * 1.6;
      this.strafeSign *= -1;
    }

    // 3. Roam role periodically selects which lane to reinforce
    if (!isAram && ai.role === 'roam') {
      this.roamTimer -= dt;
      if (this.roamTimer <= 0) {
        this.roamTimer = 14 + Math.random() * 8;
        this.activeLane = this.pickBestRoamLane(ai, ctx, enemyTeam);
        this.syncClosestWaypoint(ai);
      }
    } else {
      this.activeLane = ai.assignedLane;
    }

    const hpRatio = ai.hp / Math.max(1, ai.maxHp);

    // 4. Rest briefly inside own Fountain until healthy
    if (ai.position.distanceTo(ownFountain) <= 7.5 && hpRatio < 0.92) {
      ai.moveInputX = 0;
      ai.moveInputZ = 0;
      return;
    }

    // 5. Continue active Recall channel
    if (ai.recalling) {
      ai.moveInputX = 0;
      ai.moveInputZ = 0;
      if (hpRatio > 0.85) ai.cancelRecall();
      return;
    }

    // 6. Active dodge maneuver against incoming linear skillshots
    if (this.dodgeTimer > 0) {
      this.dodgeTimer -= dt;
      ai.moveInputX = this.dodgeDirX;
      ai.moveInputZ = this.dodgeDirZ;
      return;
    }

    const threat = this.findIncomingSkillshot(ai, ctx);
    if (threat) {
      const side = Math.random() < 0.5 ? 1 : -1;
      this.dodgeDirX = -threat.dirZ * side;
      this.dodgeDirZ = threat.dirX * side;
      this.dodgeTimer = 0.38;
      ai.moveInputX = this.dodgeDirX;
      ai.moveInputZ = this.dodgeDirZ;
      if (ai.config.id === 'yasuo' && ai.canCastSkill('W', ctx)) {
        executeHeroSkill(
          ai,
          {
            slot: 'W',
            dirX: -threat.dirX,
            dirZ: -threat.dirZ,
            targetX: ai.position.x - threat.dirX * 3,
            targetZ: ai.position.z - threat.dirZ * 3,
            isSmartCast: false,
          },
          ctx,
        );
      }
      return;
    }

    // 7. Defensive Heal summoner spell when low HP in combat
    if (
      hpRatio < 0.36 &&
      ai.summonerSpells.D === 'heal' &&
      ai.summonerCooldowns.D <= 0
    ) {
      const nearbyHostile = ctx.getEnemyHero(ai.team, ai.position);
      if (nearbyHostile && ctx.isUnitVisibleToTeam(nearbyHostile, ai.team) && nearbyHostile.position.distanceTo(ai.position) < 11) {
        this.castAiHeal(ai, ctx);
      }
    }

    // 7b. Smart Support AI: proactively heal / shield / giant-grow wounded allies (and Soraka global R!)
    if (this.decisionCooldown <= 0) {
      if (this.trySupportAllyAid(ai, ctx)) {
        this.decisionCooldown = 0.7;
      }
    }

    // 8. Low-HP safety retreat & Recall behind safe distance (using A* pathing!)
    if (hpRatio < 0.25) {
      const safeTarget = this.findSafeRetreatAnchor(ai, ctx, ownFountain);
      const dist = ai.position.distanceTo(safeTarget);
      if (dist > 2.2) {
        this.moveToward(ai, safeTarget.x, safeTarget.z, ctx);
      } else {
        ai.moveInputX = 0;
        ai.moveInputZ = 0;
        ai.startRecall();
      }
      return;
    }

    // 9. Strict 4-State Minion-First Turret Safety & Siege Controller (BOTH Allied & Enemy AI!)
    //    State A: Direct turret aggro -> IMMEDIATELY step out past attackRange + 1.8u to drop aggro!
    //    State B: Inside turret range without healthy allied minions tanking -> IMMEDIATELY exit!
    //    State C: Waiting smoothly outside turret (attackRange + 1.35..3.4u) when no minions tank -> hold or farm minions!
    //    State D: Healthy minions tanking inside turret range -> step in & focus-siege turret cleanly!
    const enemyTurrets = ctx.getAliveTurrets(enemyTeam);
    let waitingTurret: CombatUnit | null = null;
    let siegableTurret: CombatUnit | null = null;
    let insideEnemyTurret: CombatUnit | null = null;

    for (let i = 0; i < enemyTurrets.length; i++) {
      const t = enemyTurrets[i];
      const distT = ai.position.distanceTo(t.position);
      const targetedByThisTurret = ctx.getTurretCurrentTarget(t.uid) === ai;
      const hasMinions = this.hasHealthyMinionsTanking(t, ai.team, ctx);

      // State A: Turret is directly locking onto this AI -> ALWAYS retreat out of range to reset aggro!
      if (targetedByThisTurret && distT <= TURRET_STATS.attackRange + 2.0) {
        const awayX = ai.position.x - t.position.x;
        const awayZ = ai.position.z - t.position.z;
        const len = Math.max(0.01, Math.hypot(awayX, awayZ));
        ai.moveInputX = awayX / len;
        ai.moveInputZ = awayZ / len;
        return;
      }

      // State B: Inside turret range without healthy allied minions tanking -> step cleanly outside!
      if (distT <= TURRET_STATS.attackRange + 1.25 && !hasMinions) {
        const awayX = ai.position.x - t.position.x;
        const awayZ = ai.position.z - t.position.z;
        const len = Math.max(0.01, Math.hypot(awayX, awayZ));
        ai.moveInputX = awayX / len;
        ai.moveInputZ = awayZ / len;
        return;
      }

      if (distT <= TURRET_STATS.attackRange + ai.radius + 0.5) {
        insideEnemyTurret = t;
      }

      // Track closest nearby enemy turret for smooth minion-first wait vs siege
      if (distT <= TURRET_STATS.attackRange + 4.8 && !ctx.isStructureInvulnerable(t)) {
        if (hasMinions && !targetedByThisTurret) {
          if (!siegableTurret || distT < ai.position.distanceTo(siegableTurret.position)) {
            siegableTurret = t;
          }
        } else if (!hasMinions && distT <= TURRET_STATS.attackRange + 3.4) {
          if (!waitingTurret || distT < ai.position.distanceTo(waitingTurret.position)) {
            waitingTurret = t;
          }
        }
      }
    }

    // 10. Base defense instinct: if own Nexus is threatened by an enemy nearby, rally back to defend!
    if (!isAram) {
      const ownNexusPos = RIFT_NEXUS_POS[ai.team];
      const enemyNearBase = ctx
        .getEnemyUnits(ai.team)
        .find(
          (u) =>
            u.alive &&
            (u.kind === 'hero' || u.kind === 'minion') &&
            ctx.isUnitVisibleToTeam(u, ai.team) &&
            u.position.distanceTo(ownNexusPos) <= 18,
        );
      if (enemyNearBase && ai.position.distanceTo(ownNexusPos) <= 54) {
        this.engageTarget(ai, enemyNearBase, ctx, enemyNearBase.kind === 'hero');
        return;
      }
    }

    // 10b. Allied AI responds to player Quick Pings (Attack / Objective Assist / Retreat!) with A* navigation
    if (!isAram) {
      const ping = ctx.getActivePingOrder(ai.team);
      if (ping) {
        const distPing = Math.hypot(ping.x - ai.position.x, ping.z - ai.position.z);
        if (ping.kind === 'retreat' && distPing <= 34) {
          const safeTarget = this.findSafeRetreatAnchor(ai, ctx, ownFountain);
          if (ai.position.distanceTo(safeTarget) > 2.5) {
            this.moveToward(ai, safeTarget.x, safeTarget.z, ctx);
            return;
          }
        } else if (
          (ping.kind === 'attack' || ping.kind === 'assist') &&
          (ai.role === 'roam' || distPing <= 46)
        ) {
          const rallyMonster = ctx
            .getJungleMonsters()
            .find((m) => m.alive && Math.hypot(m.position.x - ping.x, m.position.z - ping.z) <= 12);
          const rallyEnemy = ctx
            .getTeamHeroes(enemyTeam)
            .find(
              (h) =>
                h.alive &&
                !h.isStealthed() &&
                ctx.isUnitVisibleToTeam(h, ai.team) &&
                Math.hypot(h.position.x - ping.x, h.position.z - ping.z) <= 14,
            );
          if (rallyEnemy && rallyEnemy.position.distanceTo(ai.position) <= 14) {
            this.engageTarget(ai, rallyEnemy, ctx, true);
            return;
          }
          if (rallyMonster && rallyMonster.position.distanceTo(ai.position) <= 13) {
            this.tryAiSmiteMonster(ai, rallyMonster, ctx);
            this.engageTarget(ai, rallyMonster, ctx, false);
            return;
          }
          if (distPing > 4.5) {
            this.moveToward(ai, ping.x, ping.z, ctx);
            return;
          }
        }
      }
    }

    // 10c. Jungler AI (role === 'roam'): clear own Red/Blue Buffs, Scuttle Crabs & Dragon/Baron using A* + Smite!
    if (!isAram && ai.role === 'roam' && hpRatio > 0.36) {
      const targetCamp = this.pickBestJungleCamp(ai, ctx);
      if (targetCamp) {
        const dCamp = targetCamp.position.distanceTo(ai.position);
        this.tryAiSmiteMonster(ai, targetCamp, ctx);
        if (
          dCamp <= 11.5 &&
          hasRiftLineOfSight(ai.position.x, ai.position.z, targetCamp.position.x, targetCamp.position.z, ai.team, 0.3)
        ) {
          this.engageTarget(ai, targetCamp, ctx, false);
          return;
        }
        this.moveToward(ai, targetCamp.position.x, targetCamp.position.z, ctx);
        return;
      }
    }

    // Scan local combat neighborhood cleanly (rejecting targets behind solid jungle walls!)
    const enemies = ctx.getEnemyUnits(ai.team);
    let lastHitMinion: CombatUnit | null = null;
    let nearestHero: CombatUnit | null = null;
    let nearestHeroDist = Infinity;
    let nearestTarget: CombatUnit | null = null;
    let nearestTargetScore = Infinity;

    const aaReach = ai.getEffectiveAttackRange() + 4.2;
    const lastHitDmg = ai.getAttackDamage() * 1.45;

    for (let i = 0; i < enemies.length; i++) {
      const u = enemies[i];
      if (!u.alive || u.isUntargetable() || u.isStealthed() || !ctx.isUnitVisibleToTeam(u, ai.team)) continue;
      if (u.kind === 'monster' && ai.role !== 'roam') continue;
      if (isStructureKind(u.kind) && ctx.isStructureInvulnerable(u)) continue;

      const d = u.position.distanceTo(ai.position);
      if (d > 15.5) continue;

      // Prevent laners from locking onto enemies behind solid jungle rock walls and face-planting cliffs!
      if (!isAram && !hasRiftLineOfSight(ai.position.x, ai.position.z, u.position.x, u.position.z, ai.team, -0.1)) {
        continue;
      }

      // Never walk into an un-tanked enemy turret to chase a minion or turret!
      if (u.kind === 'turret' && !this.hasHealthyMinionsTanking(u, ai.team, ctx)) {
        continue;
      }
      const guardTurret = this.findThreateningEnemyTurret(u.position, enemyTeam, ctx, -0.2);
      if (guardTurret && !this.hasHealthyMinionsTanking(guardTurret, ai.team, ctx)) {
        // Can still poke with long-range AA from outside turret range, otherwise skip!
        if (ai.position.distanceTo(u.position) > ai.getEffectiveAttackRange() + u.radius) {
          continue;
        }
      }

      if (u.kind === 'minion' && u.hp <= lastHitDmg && d <= aaReach) {
        if (!lastHitMinion || u.hp < lastHitMinion.hp) lastHitMinion = u;
      }
      if (u.kind === 'hero' && d < nearestHeroDist) {
        nearestHeroDist = d;
        nearestHero = u;
      }

      const prio =
        u.kind === 'minion' ? 0 : u.kind === 'summon' ? 0.5 : isStructureKind(u.kind) ? 1.0 : 1.6;
      const score = d + prio * 1.8;
      if (score < nearestTargetScore) {
        nearestTargetScore = score;
        nearestTarget = u;
      }
    }

    // 11. State D (Minions Inside Enemy Turret!): Focus-siege the enemy turret cleanly without drawing hero aggro!
    if (siegableTurret) {
      const canFinishHero =
        nearestHero &&
        nearestHeroDist <= ai.getEffectiveAttackRange() + nearestHero.radius + 1.5 &&
        nearestHero.hp / Math.max(1, nearestHero.maxHp) < 0.22 &&
        hpRatio > 0.48;
      if (canFinishHero && nearestHero) {
        this.engageTarget(ai, nearestHero, ctx, true);
      } else {
        this.engageTarget(ai, siegableTurret, ctx, false);
      }
      return;
    }

    // 12. Priority: Last-hit low-HP enemy minion
    if (lastHitMinion) {
      this.engageTarget(ai, lastHitMinion, ctx, false);
      return;
    }

    // 13. Trade / teamfight nearby enemy hero (NEVER draw enemy turret aggro with non-execute poke while inside turret!)
    if (nearestHero && nearestHeroDist <= 12.5) {
      const wouldDrawTurretAggro =
        Boolean(insideEnemyTurret) &&
        !(nearestHero.hp / Math.max(1, nearestHero.maxHp) < 0.22 && hpRatio > 0.48);
      if (!wouldDrawTurretAggro) {
        this.engageTarget(ai, nearestHero, ctx, true);
        return;
      }
    }

    // 14. Clear wave or siege vulnerable inhibitor / nexus / tanked turret
    if (nearestTarget && nearestTarget.position.distanceTo(ai.position) <= 13.5) {
      this.engageTarget(ai, nearestTarget, ctx, nearestTarget.kind === 'hero');
      return;
    }

    // 15. State C (Waiting Outside Un-Tanked Enemy Turret!): Hold calmly at attackRange + 2.3u until allied minions enter!
    if (waitingTurret) {
      const distW = ai.position.distanceTo(waitingTurret.position);
      const holdMin = TURRET_STATS.attackRange + 1.85;
      const holdMax = TURRET_STATS.attackRange + 2.85;
      if (distW < holdMin) {
        const ax = ai.position.x - waitingTurret.position.x;
        const az = ai.position.z - waitingTurret.position.z;
        const len = Math.max(0.01, Math.hypot(ax, az));
        ai.moveInputX = ax / len;
        ai.moveInputZ = az / len;
      } else if (distW <= holdMax) {
        // Calmly hold position outside turret ring waiting for allied minion wave!
        ai.moveInputX = 0;
        ai.moveInputZ = 0;
      } else {
        // Gently step up to the edge of the waiting ring
        this.moveToward(ai, waitingTurret.position.x, waitingTurret.position.z, ctx);
      }
      return;
    }

    // 16. March along assigned lane waypoints toward enemy base (with A* around obstacles)!
    this.marchAlongLane(ai, ctx, isAram);
  }

  private pickBestJungleCamp(ai: HeroEntity, ctx: CombatContext): CombatUnit | null {
    const monsters = ctx.getJungleMonsters();
    let best: CombatUnit | null = null;
    let bestScore = Infinity;

    for (let i = 0; i < monsters.length; i++) {
      const m = monsters[i];
      if (!m.alive || !(m instanceof JungleMonsterEntity)) continue;
      if (m.campKind === 'baron' && ai.level < 9) continue;
      if (m.campKind === 'dragon' && ai.level < 4) continue;
      const isEnemyJungle = m.side !== 'river' && m.side !== ai.team;
      if (isEnemyJungle) continue;

      const d = m.position.distanceTo(ai.position);
      const priorityBias =
        m.campKind === 'dragon' ? -14 : m.campKind === 'red' || m.campKind === 'blue' ? -8 : 0;
      const score = d + priorityBias;
      if (score < bestScore) {
        bestScore = score;
        best = m;
      }
    }
    return best;
  }

  private tryAiSmiteMonster(ai: HeroEntity, monster: CombatUnit, ctx: CombatContext): void {
    if (ai.summonerSpells.D !== 'smite' || ai.summonerCooldowns.D > 0.05) return;
    const d = monster.position.distanceTo(ai.position);
    if (d > SUMMONER_SMITE_RANGE + monster.radius) return;
    const smiteDmg = getSmiteMonsterDamage(ai.level);
    if (monster.hp <= smiteDmg * 1.05 || ai.hp / Math.max(1, ai.maxHp) < 0.65) {
      ai.summonerCooldowns.D = SUMMONER_SMITE_COOLDOWN;
      ai.heal(Math.round(ai.maxHp * 0.12));
      ctx.dealDamage(ai, monster, smiteDmg, 'true', { skillTag: 'summoner_smite' });
      if (ctx.isNearCamera(monster.position, 32)) {
        ctx.vfx.spawnRing(monster.position, 0.4, 3.0, 0xfacc15, 0.38);
        ctx.playSfx('summoner_smite', undefined, monster.position);
      }
    }
  }

  private marchAlongLane(ai: HeroEntity, ctx: CombatContext, isAram: boolean): void {
    if (isAram) {
      const dirSign = ai.team === 'blue' ? 1 : -1;
      const anchorX = -LANE_DIR.x * dirSign * 4.5;
      const anchorZ = -LANE_DIR.z * dirSign * 4.5;
      const dx = anchorX - ai.position.x;
      const dz = anchorZ - ai.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 2.5) {
        ai.moveInputX = dx / dist;
        ai.moveInputZ = dz / dist;
      } else {
        ai.moveInputX = 0;
        ai.moveInputZ = 0;
      }
      return;
    }

    const waypoints = getRiftLaneWaypoints(this.activeLane, ai.team);
    while (
      this.waypointIdx < waypoints.length - 1 &&
      ai.position.distanceTo(waypoints[this.waypointIdx]) < 6.2
    ) {
      this.waypointIdx++;
    }

    const wp = waypoints[Math.min(this.waypointIdx, waypoints.length - 1)];
    const dist = ai.position.distanceTo(wp);
    if (dist > 1.8) {
      this.moveToward(ai, wp.x, wp.z, ctx);
    } else {
      ai.moveInputX = 0;
      ai.moveInputZ = 0;
    }

    if (this.waypointIdx === waypoints.length - 1 && dist < 5) {
      const enemyNexus = ctx
        .getAliveStructures(ai.team === 'blue' ? 'red' : 'blue')
        .find((s) => s.kind === 'nexus');
      if (enemyNexus) {
        this.engageTarget(ai, enemyNexus, ctx, false);
      }
    }
  }

  private syncClosestWaypoint(ai: HeroEntity): void {
    const waypoints = getRiftLaneWaypoints(this.activeLane, ai.team);
    let bestIdx = 1;
    let bestDist = Infinity;
    for (let i = 1; i < waypoints.length; i++) {
      const d = ai.position.distanceTo(waypoints[i]);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    this.waypointIdx = Math.min(waypoints.length - 1, bestIdx + 1);
  }

  private pickBestRoamLane(ai: HeroEntity, ctx: CombatContext, enemyTeam: Team): LaneId {
    const enemyHeroes = ctx.getTeamHeroes(enemyTeam).filter((h) => h.alive && ctx.isUnitVisibleToTeam(h, ai.team));
    let bestLane: LaneId = 'mid';
    let bestScore = -Infinity;
    for (const lane of LANES) {
      const center = RIFT_LANE_CLASH_CENTER[lane];
      let score = 0;
      for (const eh of enemyHeroes) {
        if (eh.position.distanceTo(center) < 28) score += 2;
      }
      score -= ai.position.distanceTo(center) * 0.025;
      score += Math.random() * 1.2;
      if (score > bestScore) {
        bestScore = score;
        bestLane = lane;
      }
    }
    return bestLane;
  }

  private findSafeRetreatAnchor(ai: HeroEntity, ctx: CombatContext, ownFountain: THREE.Vector3): THREE.Vector3 {
    const alliedTurrets = ctx.getAliveTurrets(ai.team);
    let best: THREE.Vector3 = ownFountain;
    let bestDist = ai.position.distanceTo(ownFountain);
    for (const t of alliedTurrets) {
      // Only retreat to an allied turret that is closer to own fountain than we are
      if (t.position.distanceTo(ownFountain) < ai.position.distanceTo(ownFountain)) {
        const d = ai.position.distanceTo(t.position);
        if (d < bestDist) {
          bestDist = d;
          // Stand slightly behind the allied turret toward own fountain
          const toF = ownFountain.clone().sub(t.position).normalize();
          best = t.position.clone().addScaledVector(toF, 4.5);
        }
      }
    }
    return best;
  }

  private castAiHeal(ai: HeroEntity, ctx: CombatContext): void {
    ai.summonerCooldowns.D = 75;
    const healAmt = Math.round(115 + ai.level * 18);
    ai.heal(healAmt);
    ai.addStatus({ id: 'summoner_heal_haste', type: 'haste', duration: 1.6, value: 0.32 });
    if (ctx.isNearCamera(ai.position)) {
      ctx.vfx.spawnRing(ai.position, 0.5, 3.2, 0x4ade80, 0.45);
      ctx.vfx.spawnPopup(ai.position, `+${healAmt}`, 'heal');
    }
  }

  private castAiIgnite(ai: HeroEntity, target: HeroEntity, ctx: CombatContext): void {
    ai.summonerCooldowns.D = 60;
    const totalDmg = 90 + ai.level * 22;
    target.igniteTimer = 5.0;
    target.igniteTickAcc = 0.05;
    target.igniteTickDamage = Math.round(totalDmg / 5);
    target.igniteSourceId = ai.uid;
    target.addStatus({ id: 'grievous_wounds', type: 'grievous_wounds', duration: 5.0, value: 0.4 });
    if (ctx.isNearCamera(target.position)) {
      ctx.vfx.spawnBurst(target.position, 0xf97316, 12, 5.5, './assets/vfx/annie/flames.webp');
      ctx.vfx.spawnPopup(target.position, '引燃!', 'status');
    }
  }

  private trySupportAllyAid(ai: HeroEntity, ctx: CombatContext): boolean {
    const id = ai.config.id;
    const allies = ctx.getAlliedHeroes(ai.team);
    if (allies.length === 0) return false;

    // Soraka Global R Wish when ANY ally across the whole Rift drops below 45% HP!
    if (id === 'soraka' && ai.canCastSkill('R', ctx)) {
      const critical = allies.find((a) => a.hp / Math.max(1, a.maxHp) < 0.45);
      if (critical) {
        return executeHeroSkill(
          ai,
          { slot: 'R', dirX: 0, dirZ: 1, targetX: ai.position.x, targetZ: ai.position.z, isSmartCast: true },
          ctx,
        );
      }
    }

    const woundedNearby = allies
      .filter((a) => a.uid !== ai.uid && a.position.distanceTo(ai.position) <= 9.6 && a.hp / Math.max(1, a.maxHp) < 0.72)
      .sort((a, b) => a.hp / Math.max(1, a.maxHp) - b.hp / Math.max(1, b.maxHp))[0];
    if (!woundedNearby) return false;

    const dx = woundedNearby.position.x - ai.position.x;
    const dz = woundedNearby.position.z - ai.position.z;
    const dist = Math.max(0.01, Math.hypot(dx, dz));
    const castOnAlly = (slot: SkillSlot) =>
      ai.canCastSkill(slot, ctx) &&
      executeHeroSkill(
        ai,
        {
          slot,
          dirX: dx / dist,
          dirZ: dz / dist,
          targetX: woundedNearby.position.x,
          targetZ: woundedNearby.position.z,
          isSmartCast: true,
        },
        ctx,
      );

    if (id === 'soraka' && castOnAlly('W')) return true;
    if (id === 'nami' && (castOnAlly('W') || castOnAlly('E'))) return true;
    if (id === 'lulu') {
      if (woundedNearby.hp / Math.max(1, woundedNearby.maxHp) < 0.45 && castOnAlly('R')) return true;
      if (castOnAlly('E')) return true;
    }
    if (id === 'thresh' && castOnAlly('W')) return true;
    if (id === 'lux' && castOnAlly('W')) return true;
    return false;
  }

  private engageTarget(
    ai: HeroEntity,
    target: CombatUnit,
    ctx: CombatContext,
    useFullCombo: boolean,
  ): void {
    const dx = target.position.x - ai.position.x;
    const dz = target.position.z - ai.position.z;
    const dist = Math.hypot(dx, dz);
    const nx = dist > 0.01 ? dx / dist : 1;
    const nz = dist > 0.01 ? dz / dist : 0;

    // Offensive Ignite finisher against low enemy hero
    if (
      useFullCombo &&
      target.kind === 'hero' &&
      ai.summonerSpells.D === 'ignite' &&
      ai.summonerCooldowns.D <= 0 &&
      dist <= 7.8 &&
      target.hp / Math.max(1, target.maxHp) < 0.42
    ) {
      this.castAiIgnite(ai, target as HeroEntity, ctx);
    }

    // Cast skills opportunistically
    if (useFullCombo && this.decisionCooldown <= 0 && !isStructureKind(target.kind)) {
      const slots: SkillSlot[] =
        target.hp / Math.max(1, target.maxHp) < 0.5 ? ['R', 'Q', 'E', 'W'] : ['Q', 'W', 'E', 'R'];
      for (const slot of slots) {
        if (!ai.canCastSkill(slot, ctx)) continue;
        const skill = ai.config.skills[slot];
        if (
          slot === 'R' &&
          (ai.config.id === 'garen' ||
            ai.config.id === 'darius' ||
            ai.config.id === 'caitlyn' ||
            ai.config.id === 'jinx') &&
          target.hp / Math.max(1, target.maxHp) > 0.48
        ) {
          continue;
        }
        if (slot === 'R' && (ai.config.id === 'soraka' || ai.config.id === 'lulu')) {
          continue; // Reserved for ally protection in trySupportAllyAid
        }
        const effectiveRange = Math.max(skill.range, 3.2);
        if (dist <= effectiveRange + 0.5) {
          const ok = executeHeroSkill(
            ai,
            {
              slot,
              dirX: nx,
              dirZ: nz,
              targetX: target.position.x,
              targetZ: target.position.z,
              targetUnit: target,
              isSmartCast: false,
            },
            ctx,
          );
          if (ok) {
            this.decisionCooldown = 0.62;
            break;
          }
        }
      }
    }

    // Auto-attack & orb-walk kiting
    const aaRange = ai.getEffectiveAttackRange() + target.radius;
    if (dist <= aaRange) {
      if (ai.attackCooldown <= 0) {
        executeAutoAttack(ai, target, ctx);
      }
      if (ai.config.stats.isRanged && dist < aaRange * 0.62 && !isStructureKind(target.kind)) {
        ai.moveInputX = -nx * 0.72 + -nz * this.strafeSign * 0.48;
        ai.moveInputZ = -nz * 0.72 + nx * this.strafeSign * 0.48;
      } else if (!isStructureKind(target.kind)) {
        ai.moveInputX = -nz * this.strafeSign * 0.42;
        ai.moveInputZ = nx * this.strafeSign * 0.42;
      } else {
        ai.moveInputX = 0;
        ai.moveInputZ = 0;
      }
    } else {
      this.moveToward(ai, target.position.x, target.position.z, ctx);
    }
  }

  private findIncomingSkillshot(ai: HeroEntity, ctx: CombatContext) {
    const projs = ctx.getActiveProjectiles();
    for (let i = 0; i < projs.length; i++) {
      const p = projs[i];
      if (p.team === ai.team || p.kind !== 'linear') continue;
      const toX = ai.position.x - p.position.x;
      const toZ = ai.position.z - p.position.z;
      const dist = Math.hypot(toX, toZ);
      if (dist > 10.5 || dist < 0.6) continue;
      const forwardDot = toX * p.dirX + toZ * p.dirZ;
      if (forwardDot <= 0) continue;
      const perp = Math.abs(toX * -p.dirZ + toZ * p.dirX);
      if (perp <= p.radius + ai.radius + 0.85) {
        return p;
      }
    }
    return null;
  }
}
