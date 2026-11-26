import { BLUE_TURRET_POS, LANE_DIR, RED_TURRET_POS, TURRET_STATS } from '../config/constants';
import { executeAutoAttack, executeHeroSkill } from '../heroes/skillExecutors';
import type { CombatUnit } from '../types/combat';
import type { SkillSlot } from '../types/hero';
import type { CombatContext } from './CombatContext';
import type { HeroEntity } from './HeroEntity';

/**
 * Mid-Lane opponent AI operating identically across all 10 heroes:
 * 1) Dodges incoming linear skillshots laterally
 * 2) Retreats behind Red Turret & channels Recall when low HP (<24%)
 * 3) Last-hits low-HP blue minions for gold & XP
 * 4) Harasses & trades with hero-appropriate Q/W/E/R combos while respecting Blue Turret safety
 */
export class EnemyAI {
  private decisionCooldown = 0;
  private dodgeTimer = 0;
  private dodgeDirX = 0;
  private dodgeDirZ = 0;
  private strafeSign = 1;
  private strafeFlipTimer = 2.5;

  public update(dt: number, ai: HeroEntity, ctx: CombatContext): void {
    if (!ai.alive) {
      ai.moveInputX = 0;
      ai.moveInputZ = 0;
      return;
    }

    // Auto-spend skill points
    if (ai.skillPoints > 0) {
      const order: SkillSlot[] = ['R', 'Q', 'E', 'W'];
      for (const s of order) {
        if (ai.upgradeSkill(s)) break;
      }
    }

    this.decisionCooldown = Math.max(0, this.decisionCooldown - dt);
    this.strafeFlipTimer -= dt;
    if (this.strafeFlipTimer <= 0) {
      this.strafeFlipTimer = 1.8 + Math.random() * 1.8;
      this.strafeSign *= -1;
    }

    // 1. Continue active recall if safe behind Red Turret
    const hpRatio = ai.hp / ai.maxHp;
    const distRedTurret = ai.position.distanceTo(RED_TURRET_POS);
    if (ai.recalling) {
      ai.moveInputX = 0;
      ai.moveInputZ = 0;
      if (hpRatio > 0.85) ai.cancelRecall();
      return;
    }

    // 2. Active dodge maneuver against incoming player skillshots
    if (this.dodgeTimer > 0) {
      this.dodgeTimer -= dt;
      ai.moveInputX = this.dodgeDirX;
      ai.moveInputZ = this.dodgeDirZ;
      return;
    }

    const threat = this.findIncomingSkillshot(ai, ctx);
    if (threat) {
      // Sidestep perpendicular to projectile velocity
      const side = Math.random() < 0.5 ? 1 : -1;
      this.dodgeDirX = -threat.dirZ * side;
      this.dodgeDirZ = threat.dirX * side;
      this.dodgeTimer = 0.42;
      ai.moveInputX = this.dodgeDirX;
      ai.moveInputZ = this.dodgeDirZ;
      // Yasuo AI tries to Wind Wall incoming skillshots!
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

    // 3. Low HP safety retreat & Recall under/behind Red Turret
    if (hpRatio < 0.24) {
      const safeSpotX = RED_TURRET_POS.x + LANE_DIR.x * 5.2;
      const safeSpotZ = RED_TURRET_POS.z + LANE_DIR.z * 5.2;
      const dx = safeSpotX - ai.position.x;
      const dz = safeSpotZ - ai.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 1.5) {
        ai.moveInputX = dx / dist;
        ai.moveInputZ = dz / dist;
      } else {
        ai.moveInputX = 0;
        ai.moveInputZ = 0;
        ai.startRecall();
      }
      return;
    }

    // 4. Blue Turret safety check: never dive Blue Turret without allied Red minions tanking
    const distBlueTurret = ai.position.distanceTo(BLUE_TURRET_POS);
    const alliedMinionsInBlueTurret = ctx
      .getAllUnits()
      .some(
        (u) =>
          u.alive &&
          u.team === ai.team &&
          u.kind === 'minion' &&
          u.position.distanceTo(BLUE_TURRET_POS) <= TURRET_STATS.attackRange - 0.5,
      );
    if (distBlueTurret <= TURRET_STATS.attackRange + 1.0 && !alliedMinionsInBlueTurret) {
      // Back off toward Red Turret
      ai.moveInputX = LANE_DIR.x;
      ai.moveInputZ = LANE_DIR.z;
      return;
    }

    const player = ctx.getEnemyHero(ai.team);
    const enemyMinions = ctx
      .getEnemyUnits(ai.team)
      .filter((u) => u.alive && u.kind === 'minion')
      .sort((a, b) => a.hp - b.hp);

    // 5. Priority: Last-hit low HP blue minion in comfortable range
    const lastHitMinion = enemyMinions.find(
      (m) => m.hp <= ai.getAttackDamage() * 1.45 && m.position.distanceTo(ai.position) <= ai.getEffectiveAttackRange() + 4.5,
    );
    if (lastHitMinion) {
      this.engageTarget(ai, lastHitMinion, ctx, false);
      return;
    }

    // 6. Combat trading vs Player Hero if within mid-lane engagement radius
    if (player && player.alive && !player.isStealthed() && !player.isUntargetable()) {
      const distPlayer = player.position.distanceTo(ai.position);
      if (distPlayer <= 14.5) {
        this.engageTarget(ai, player, ctx, true);
        return;
      }
    }

    // 7. Push nearest enemy minion or hold lane position slightly ahead of Red Turret
    const nearestEnemy = ctx
      .getEnemyUnits(ai.team)
      .filter((u) => u.alive && !u.isStealthed() && !u.isUntargetable())
      .sort((a, b) => a.position.distanceTo(ai.position) - b.position.distanceTo(ai.position))[0];

    if (nearestEnemy && nearestEnemy.position.distanceTo(ai.position) <= 13) {
      this.engageTarget(ai, nearestEnemy, ctx, nearestEnemy.kind === 'hero');
      return;
    }

    // Hold forward mid-lane anchor near river / red side
    const guardX = RED_TURRET_POS.x - LANE_DIR.x * 9.5;
    const guardZ = RED_TURRET_POS.z - LANE_DIR.z * 9.5;
    const gdx = guardX - ai.position.x;
    const gdz = guardZ - ai.position.z;
    const gDist = Math.hypot(gdx, gdz);
    if (gDist > 1.8 && distRedTurret < 26) {
      ai.moveInputX = gdx / gDist;
      ai.moveInputZ = gdz / gDist;
    } else {
      ai.moveInputX = 0;
      ai.moveInputZ = 0;
    }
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
    const nx = dist > 0.01 ? dx / dist : -LANE_DIR.x;
    const nz = dist > 0.01 ? dz / dist : -LANE_DIR.z;

    // Cast skills opportunistically
    if (useFullCombo && this.decisionCooldown <= 0) {
      const slots: SkillSlot[] =
        target.hp / target.maxHp < 0.5 ? ['R', 'Q', 'E', 'W'] : ['Q', 'W', 'E', 'R'];
      for (const slot of slots) {
        if (!ai.canCastSkill(slot, ctx)) continue;
        const skill = ai.config.skills[slot];
        // Don't waste R on high HP enemy unless Zed/Riven/Vayne/Annie/Lux
        if (
          slot === 'R' &&
          (ai.config.id === 'garen' || ai.config.id === 'darius') &&
          target.hp / target.maxHp > 0.48
        ) {
          continue;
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
            this.decisionCooldown = 0.55;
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
      // Subtle lateral kite/strafe for ranged champions or while AA on cooldown
      if (ai.config.stats.isRanged && dist < aaRange * 0.62) {
        // Kite backward slightly
        ai.moveInputX = -nx * 0.75 + -nz * this.strafeSign * 0.5;
        ai.moveInputZ = -nz * 0.75 + nx * this.strafeSign * 0.5;
      } else {
        ai.moveInputX = -nz * this.strafeSign * 0.45;
        ai.moveInputZ = nx * this.strafeSign * 0.45;
      }
    } else {
      // Approach target
      ai.moveInputX = nx;
      ai.moveInputZ = nz;
    }
  }

  private findIncomingSkillshot(ai: HeroEntity, ctx: CombatContext) {
    for (const p of ctx.getActiveProjectiles()) {
      if (p.team === ai.team || p.kind !== 'linear') continue;
      const toX = ai.position.x - p.position.x;
      const toZ = ai.position.z - p.position.z;
      const dist = Math.hypot(toX, toZ);
      if (dist > 11 || dist < 0.6) continue;
      const forwardDot = toX * p.dirX + toZ * p.dirZ;
      if (forwardDot <= 0) continue; // Moving away
      // Perpendicular distance from projectile ray to AI center
      const perp = Math.abs(toX * -p.dirZ + toZ * p.dirX);
      if (perp <= p.radius + ai.radius + 0.85) {
        return p;
      }
    }
    return null;
  }
}
