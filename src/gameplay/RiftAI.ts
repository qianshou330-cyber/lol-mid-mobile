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
  getRiftLaneWaypoints,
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
 * - Auto-levels skills respecting Wild Rift Lv.5 Ult unlock & buys hero-tailored build trees in Fountain
 * - Follows exact Top / Mid / Bot waypoint polylines from Fountain to Enemy Nexus
 * - Uses 1:1 Summoner's Rift SDF wall-avoidance steering so laners & junglers glide cleanly around cliffs & pits
 * - Roam role dynamically ganks lanes under pressure; allies rally to defend Base
 * - Dodges incoming skillshots, respects ALL enemy turret ranges, last-hits minions,
 *   trades with full Q/W/E/R + Ignite/Heal combos, retreats & Recalls when low HP!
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

  constructor(initialLane: LaneId) {
    this.activeLane = initialLane;
  }

  public update(dt: number, ai: HeroEntity, ctx: CombatContext): void {
    this.updateDecision(dt, ai, ctx);
    if (ctx.getTheme() === 'mid' && ai.alive && !ai.recalling) {
      const mag = Math.hypot(ai.moveInputX, ai.moveInputZ);
      if (mag > 0.08) {
        const steered = steerDirectionAroundRiftWalls(
          ai.position,
          ai.moveInputX / mag,
          ai.moveInputZ / mag,
          ai.team,
        );
        ai.moveInputX = steered.x * Math.min(1, mag);
        ai.moveInputZ = steered.z * Math.min(1, mag);
      }
    }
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

    // 8. Low-HP safety retreat & Recall behind safe distance
    if (hpRatio < 0.25) {
      const safeTarget = this.findSafeRetreatAnchor(ai, ctx, ownFountain);
      const dx = safeTarget.x - ai.position.x;
      const dz = safeTarget.z - ai.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 2.2) {
        ai.moveInputX = dx / dist;
        ai.moveInputZ = dz / dist;
      } else {
        ai.moveInputX = 0;
        ai.moveInputZ = 0;
        ai.startRecall();
      }
      return;
    }

    // 9. Multi-turret safety check: NEVER dive any alive enemy turret without allied minions tanking inside its range!
    const enemyTurrets = ctx.getAliveTurrets(enemyTeam);
    for (let i = 0; i < enemyTurrets.length; i++) {
      const t = enemyTurrets[i];
      const distT = ai.position.distanceTo(t.position);
      if (distT <= TURRET_STATS.attackRange + 1.1) {
        const alliedUnits = ctx.getEnemyUnits(enemyTeam);
        let hasTankMinion = false;
        for (let k = 0; k < alliedUnits.length; k++) {
          const u = alliedUnits[k];
          if (
            u.alive &&
            (u.kind === 'minion' || u.kind === 'summon') &&
            u.position.distanceTo(t.position) <= TURRET_STATS.attackRange - 0.5
          ) {
            hasTankMinion = true;
            break;
          }
        }
        if (!hasTankMinion) {
          const awayX = ai.position.x - t.position.x;
          const awayZ = ai.position.z - t.position.z;
          const len = Math.max(0.01, Math.hypot(awayX, awayZ));
          ai.moveInputX = awayX / len;
          ai.moveInputZ = awayZ / len;
          return;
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

    // 10b. Allied AI responds to player Quick Pings (Attack / Objective Assist / Retreat!)
    if (!isAram) {
      const ping = ctx.getActivePingOrder(ai.team);
      if (ping) {
        const distPing = Math.hypot(ping.x - ai.position.x, ping.z - ai.position.z);
        if (ping.kind === 'retreat' && distPing <= 34) {
          const safeTarget = this.findSafeRetreatAnchor(ai, ctx, ownFountain);
          const dx = safeTarget.x - ai.position.x;
          const dz = safeTarget.z - ai.position.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 2.5) {
            ai.moveInputX = dx / dist;
            ai.moveInputZ = dz / dist;
            return;
          }
        } else if (
          (ping.kind === 'attack' || ping.kind === 'assist') &&
          (ai.role === 'roam' || distPing <= 46)
        ) {
          // Fight nearest enemy hero or epic monster at the pinged rally location!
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
            ai.moveInputX = (ping.x - ai.position.x) / distPing;
            ai.moveInputZ = (ping.z - ai.position.z) / distPing;
            return;
          }
        }
      }
    }

    // 10c. Jungler AI (role === 'roam'): clear own Red/Blue Buffs, Scuttle Crabs, & contest Elemental Dragon/Baron using Smite!
    if (!isAram && ai.role === 'roam' && hpRatio > 0.36) {
      const targetCamp = this.pickBestJungleCamp(ai, ctx);
      if (targetCamp) {
        const dCamp = targetCamp.position.distanceTo(ai.position);
        this.tryAiSmiteMonster(ai, targetCamp, ctx);
        if (dCamp <= 12.5) {
          this.engageTarget(ai, targetCamp, ctx, false);
          return;
        }
        const dx = targetCamp.position.x - ai.position.x;
        const dz = targetCamp.position.z - ai.position.z;
        ai.moveInputX = dx / Math.max(0.1, dCamp);
        ai.moveInputZ = dz / Math.max(0.1, dCamp);
        return;
      }
    }

    // Scan local combat neighborhood cleanly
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

    // 11. Priority: Last-hit low-HP enemy minion
    if (lastHitMinion) {
      this.engageTarget(ai, lastHitMinion, ctx, false);
      return;
    }

    // 12. Trade / teamfight nearby enemy hero
    if (nearestHero && nearestHeroDist <= 12.5) {
      this.engageTarget(ai, nearestHero, ctx, true);
      return;
    }

    // 13. Clear wave or siege vulnerable enemy turret / inhibitor / nexus
    if (nearestTarget && nearestTarget.position.distanceTo(ai.position) <= 13.5) {
      this.engageTarget(ai, nearestTarget, ctx, nearestTarget.kind === 'hero');
      return;
    }

    // 14. March along assigned lane waypoints toward enemy base!
    this.marchAlongLane(ai, ctx, isAram);
  }

  private pickBestJungleCamp(ai: HeroEntity, ctx: CombatContext): CombatUnit | null {
    const monsters = ctx.getJungleMonsters();
    let best: CombatUnit | null = null;
    let bestScore = Infinity;

    for (let i = 0; i < monsters.length; i++) {
      const m = monsters[i];
      if (!m.alive || !(m instanceof JungleMonsterEntity)) continue;
      // Don't solo Baron below Lv.9 or solo Dragon below Lv.4
      if (m.campKind === 'baron' && ai.level < 9) continue;
      if (m.campKind === 'dragon' && ai.level < 4) continue;
      // Prefer own-side Red/Blue buffs, then River Scuttle Crabs, then Dragon!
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
    // Execute monster when Smite kills it OR use early for heal if below 65% HP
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
    // Snap waypoint forward if AI is already ahead of current waypoint
    while (
      this.waypointIdx < waypoints.length - 1 &&
      ai.position.distanceTo(waypoints[this.waypointIdx]) < 6.2
    ) {
      this.waypointIdx++;
    }

    const wp = waypoints[Math.min(this.waypointIdx, waypoints.length - 1)];
    const dx = wp.x - ai.position.x;
    const dz = wp.z - ai.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 1.8) {
      ai.moveInputX = dx / dist;
      ai.moveInputZ = dz / dist;
    } else {
      ai.moveInputX = 0;
      ai.moveInputZ = 0;
    }

    // Keep AI from wandering out of lane toward dead end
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
      ai.moveInputX = nx;
      ai.moveInputZ = nz;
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
