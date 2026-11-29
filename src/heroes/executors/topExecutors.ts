import * as THREE from 'three';
import type { CastPayload } from '../../types/combat';
import type { HeroEntity } from '../../gameplay/HeroEntity';
import { isStructureKind, type CombatContext } from '../../gameplay/CombatContext';
import { clampCastPoint, findBestEnemyInDirection, normalizeDir } from './execHelpers';

/* =========================================================================
 * TOP LANE EXECUTORS: Malphite, Fiora, Jax, Nasus
 * ========================================================================= */

export function execMalphite(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ap = hero.getAbilityPower();
  switch (payload.slot) {
    case 'Q': {
      const target = findBestEnemyInDirection(hero, ctx, dir.x, dir.z, 9.5, true, false);
      if (!target) return false;
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      ctx.playSfx('skill_impact');
      const d = normalizeDir(target.position.x - hero.position.x, target.position.z - hero.position.z, hero.facingYaw);
      const dmg = 75 + ap * 0.65 + (hero.skillRanks.Q - 1) * 40;
      ctx.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 0.55, 0)),
        dirX: d.x,
        dirZ: d.z,
        speed: 22,
        maxRange: 12,
        radius: 0.75,
        color: 0xd97706,
        kind: 'homing',
        target,
        shape: 'orb',
        scale: 1.45,
        vfxTex: './assets/vfx/malphite/q_trail.webp',
        onHit: (v) => {
          ctx.dealDamage(hero, v, dmg, 'magic', { skillTag: 'malphite_q' });
          v.addStatus({ id: 'malph_q_slow', type: 'slow', duration: 2.5, value: 0.28, sourceId: hero.uid });
          hero.addStatus({ id: 'malph_q_haste', type: 'haste', duration: 2.5, value: 0.28, sourceId: hero.uid });
          ctx.vfx.spawnBurst(v.position, 0xf59e0b, 10, 5.2, './assets/vfx/malphite/w_shockwave.webp');
        },
      });
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      hero.setBuff('malphite_w', 5.0);
      hero.attackCooldown = 0;
      hero.recomputeStats(false);
      hero.addStatus({ id: 'malph_w_dr', type: 'damageReduction', duration: 5.0, value: 0.22 });
      ctx.playSfx('skill_shield');
      ctx.vfx.spawnRing(hero.position, 0.4, 2.8, 0xf59e0b, 0.42, './assets/vfx/malphite/shield_circle.webp');
      ctx.vfx.spawnPopup(hero.position, '雷霆岩甲!', 'status');
      return true;
    }

    case 'E': {
      hero.cooldowns.E = hero.getSkillCooldown('E');
      ctx.playSfx('skill_impact');
      const dmg = 65 + ap * 0.55 + hero.armor * 0.5 + (hero.skillRanks.E - 1) * 32;
      ctx.vfx.spawnGroundDecal(hero.position, 4.7, 0xd97706, 0.85, './assets/vfx/malphite/ground_crack.webp');
      ctx.vfx.spawnRing(hero.position, 0.5, 4.8, 0xf59e0b, 0.42, './assets/vfx/malphite/w_shockwave.webp');
      ctx.vfx.spawnBurst(hero.position, 0xd97706, 16, 6.2, './assets/vfx/malphite/w_shockwave.webp');
      for (const e of ctx.getEnemyUnits(hero.team)) {
        if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(hero.position) <= 4.7 + e.radius) {
          ctx.dealDamage(hero, e, dmg, 'magic', { skillTag: 'malphite_e' });
          e.addStatus({ id: 'malph_e_slow', type: 'slow', duration: 2.2, value: 0.3, sourceId: hero.uid });
        }
      }
      return true;
    }

    case 'R': {
      hero.cooldowns.R = hero.getSkillCooldown('R');
      ctx.playSfx('skill_ult');
      const dest = clampCastPoint(hero.position, payload.targetX, payload.targetZ, 13.5, ctx, hero.radius);
      const dmg = 210 + ap * 0.9 + (hero.skillRanks.R - 1) * 110;
      hero.addStatus({ id: 'malph_r_unstop', type: 'damageReduction', duration: 0.9, value: 0.5 });
      ctx.vfx.spawnRing(dest, 0.6, 4.3, 0xf97316, 0.48, './assets/vfx/indicators/aoe_ring.webp');
      hero.startDash(dest, 34, () => {
        ctx.playSfx('skill_impact');
        ctx.vfx.spawnGroundDecal(hero.position, 5.0, 0xf97316, 1.35, './assets/vfx/malphite/ground_crack.webp');
        ctx.vfx.spawnRing(hero.position, 0.6, 4.8, 0xf97316, 0.52, './assets/vfx/malphite/w_shockwave.webp');
        ctx.vfx.spawnBurst(hero.position, 0xf59e0b, 26, 9.0, './assets/vfx/malphite/w_shockwave.webp');
        ctx.triggerCameraShake?.(0.28, 0.22);
        let hitCount = 0;
        for (const e of ctx.getEnemyUnits(hero.team)) {
          if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(hero.position) <= 4.4 + e.radius) {
            ctx.dealDamage(hero, e, dmg, 'magic', { skillTag: 'R' });
            e.addStatus({ id: 'malph_r_ku', type: 'knockup', duration: 1.5, value: 1, sourceId: hero.uid });
            if (e.kind === 'hero') hitCount++;
          }
        }
        if (hitCount > 0) ctx.vfx.spawnPopup(hero.position, `势不可挡 ×${hitCount}!`, 'status');
      });
      return true;
    }
  }
}

export function execFiora(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ad = hero.getAttackDamage();
  switch (payload.slot) {
    case 'Q': {
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      ctx.playSfx('skill_dash');
      const dest = clampCastPoint(
        hero.position,
        hero.position.x + dir.x * 5.4,
        hero.position.z + dir.z * 5.4,
        5.6,
        ctx,
        hero.radius,
      );
      const dmg = 70 + ad * 0.95 + (hero.skillRanks.Q - 1) * 28;
      ctx.vfx.spawnSlashArc(hero.position, dir.x, dir.z, 3.6, 0xf472b6, 0.28, './assets/vfx/fiora/q_slash.webp');
      hero.startDash(dest, 27, () => {
        // Strict Fiora Q priority: nearest alive enemy champion within 3.9u + radius BEFORE minions/structures!
        const enemies = ctx.getEnemyUnits(hero.team);
        let bestHero: (typeof enemies)[number] | null = null;
        let bestHeroDist = Infinity;
        let bestOther: (typeof enemies)[number] | null = null;
        let bestOtherDist = Infinity;
        for (const u of enemies) {
          if (!u.alive || u.isUntargetable() || u.isStealthed()) continue;
          if (isStructureKind(u.kind) && ctx.isStructureInvulnerable(u)) continue;
          const dist = u.position.distanceTo(hero.position);
          if (dist > 3.9 + u.radius) continue;
          if (u.kind === 'hero') {
            if (dist < bestHeroDist) {
              bestHeroDist = dist;
              bestHero = u;
            }
          } else if (dist < bestOtherDist) {
            bestOtherDist = dist;
            bestOther = u;
          }
        }
        const victim = bestHero ?? bestOther;
        if (victim) {
          hero.animator?.playClipOnce('spell1_attack', 0.38, 1.3);
          const strikeDir = normalizeDir(victim.position.x - hero.position.x, victim.position.z - hero.position.z, hero.facingYaw);
          hero.facingYaw = Math.atan2(strikeDir.x, strikeDir.z);
          ctx.dealDamage(hero, victim, dmg, 'physical', { skillTag: 'fiora_q' });
          hero.cooldowns.Q *= 0.55;
          ctx.vfx.spawnBurst(victim.position, 0xf472b6, 10, 5.5, './assets/vfx/fiora/vital_hit.webp');
          ctx.vfx.spawnDirectionalHitSparks(victim.position, strikeDir.x, strikeDir.z, 0xf472b6, victim.kind === 'hero');
          if (victim.kind === 'hero') {
            // Vital true damage + heal + speed burst!
            const vitalTrue = Math.round(victim.maxHp * 0.045 + ad * 0.25);
            const healAmt = Math.round(35 + hero.level * 6);
            ctx.dealDamage(hero, victim, vitalTrue, 'true', { skillTag: 'fiora_vital' });
            hero.heal(healAmt);
            hero.addStatus({ id: 'fiora_vital_ms', type: 'haste', duration: 1.5, value: 0.28 });
            ctx.vfx.spawnRing(victim.position, 0.3, 2.2, 0xfacc15, 0.36, './assets/vfx/fiora/vital_hit.webp');
            ctx.vfx.spawnPopup(victim.position, '击破破绽!', 'status');
          }
        }
      });
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      hero.facingYaw = Math.atan2(dir.x, dir.z);
      hero.castLockTimer = Math.max(hero.castLockTimer, 0.75);
      // BUG-10 FIX: Persist locked cast aim vector so the 0.75s Riposte thrust always matches the beam telegraph!
      hero.setCounter('fiora_w_dx', dir.x);
      hero.setCounter('fiora_w_dz', dir.z);
      hero.addStatus({ id: 'fiora_w_parry', type: 'parry', duration: 0.75, value: 1 });
      hero.setBuff('fiora_w_active', 0.75);
      hero.setBuff('fiora_parried', 0);
      hero.animator?.playClipOnce('spell2_in', 0.38, 1.15);
      ctx.playSfx('skill_shield');
      ctx.vfx.spawnBeam(hero.position, dir.x, dir.z, 6.2, 1.35, 0x38bdf8, 0.75, './assets/vfx/fiora/w_riposte.webp');
      ctx.vfx.spawnRing(hero.position, 0.3, 2.4, 0x38bdf8, 0.75, './assets/vfx/fiora/w_riposte.webp');
      ctx.vfx.spawnPopup(hero.position, '心眼招架!', 'status');
      return true;
    }

    case 'E': {
      hero.cooldowns.E = hero.getSkillCooldown('E');
      hero.attackCooldown = 0;
      hero.setBuff('fiora_e_charges', 4.5);
      hero.setCounter('fiora_e_hits', 2);
      ctx.playSfx('skill_slash');
      ctx.vfx.spawnSlashArc(hero.position, dir.x, dir.z, 2.8, 0xfb7185, 0.3, './assets/vfx/fiora/q_slash.webp');
      ctx.vfx.spawnRing(hero.position, 0.3, 2.2, 0xfb7185, 0.32, './assets/vfx/fiora/vital_hit.webp');
      return true;
    }

    case 'R': {
      const target = findBestEnemyInDirection(hero, ctx, dir.x, dir.z, 7.8, true, false);
      if (!target || target.kind !== 'hero') return false;
      hero.cooldowns.R = hero.getSkillCooldown('R');
      ctx.playSfx('skill_ult');
      hero.addStatus({ id: 'fiora_r_ms', type: 'haste', duration: 4.5, value: 0.35 });
      const trueBurst = Math.round(target.maxHp * (0.14 + (hero.skillRanks.R - 1) * 0.03) + ad * 0.65);
      ctx.dealDamage(hero, target, trueBurst, 'true', { skillTag: 'R' });
      ctx.vfx.spawnRing(target.position, 0.5, 4.5, 0x4ade80, 0.52, './assets/vfx/fiora/r_healzone.webp');
      ctx.vfx.spawnPopup(target.position, '无双挑战!', 'status');

      // Victory Heal Zone lasting 4.5s!
      ctx.spawnPersistentZone({
        owner: hero,
        tag: 'fiora_r_heal',
        position: target.position.clone(),
        radius: 4.8,
        duration: 4.5,
        color: 0x4ade80,
        style: 'heal_ring',
        vfxTex: './assets/vfx/fiora/r_healzone.webp',
        tickInterval: 0.65,
        onTick: (z, c) => {
          const healTick = Math.round(48 + hero.level * 10 + ad * 0.25);
          for (const ally of c.getAlliedHeroes(hero.team)) {
            if (ally.position.distanceTo(z.position) <= z.radius + ally.radius) {
              ally.heal(healTick);
              if (c.isNearCamera(ally.position, 36)) {
                c.vfx.spawnPopup(ally.position, `+${healTick}`, 'heal');
              }
            }
          }
        },
      });
      return true;
    }
  }
}

export function execJax(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ad = hero.getAttackDamage();
  const ap = hero.getAbilityPower();
  switch (payload.slot) {
    case 'Q': {
      const target = findBestEnemyInDirection(hero, ctx, dir.x, dir.z, 8.8, true, false);
      const dest = target
        ? target.position.clone().add(new THREE.Vector3(-dir.x * 1.15, 0, -dir.z * 1.15))
        : clampCastPoint(hero.position, hero.position.x + dir.x * 7.2, hero.position.z + dir.z * 7.2, 8.6, ctx, hero.radius);
      ctx.clampToArena(dest, hero.radius);
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      ctx.playSfx('skill_dash');
      const dmg = 75 + ad * 0.95 + ap * 0.5 + (hero.skillRanks.Q - 1) * 35;
      ctx.vfx.spawnBeam(hero.position, dir.x, dir.z, hero.position.distanceTo(dest), 1.1, 0xc084fc, 0.28, './assets/vfx/jax/q_trail.webp');
      hero.startDash(dest, 30, () => {
        if (target && target.alive) {
          ctx.dealDamage(hero, target, dmg, 'physical', { skillTag: 'jax_q' });
          ctx.vfx.spawnBurst(target.position, 0xc084fc, 12, 5.5, './assets/vfx/jax/e_glow.webp');
          ctx.playSfx('skill_impact');
        }
      });
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      hero.attackCooldown = 0;
      hero.setBuff('jax_w', 5.0);
      ctx.playSfx('skill_slash');
      ctx.vfx.spawnRing(hero.position, 0.3, 2.1, 0xfacc15, 0.32, './assets/vfx/jax/e_glow.webp');
      return true;
    }

    case 'E': {
      if (hero.recasts.E && hero.getBuff('jax_e_active') > 0) {
        // Early recast -> immediately expire & stun!
        hero.setBuff('jax_e_active', 0.01);
        return true;
      }
      hero.cooldowns.E = hero.getSkillCooldown('E');
      hero.setBuff('jax_e_active', 2.0);
      hero.addStatus({ id: 'jax_e_dodge', type: 'dodge', duration: 2.0, value: 1 });
      hero.addStatus({ id: 'jax_e_dr', type: 'damageReduction', duration: 2.0, value: 0.25 });
      hero.recasts.E = { label: '震晕', remaining: 2.0, tag: 'jax_e_pop' };
      hero.animator?.playClipOnce('spell3', 0.48, 1.1);
      ctx.playSfx('skill_wind');
      ctx.vfx.spawnGroundDecal(hero.position, 3.6, 0x818cf8, 2.0, './assets/vfx/jax/e_smokering.webp', { spinSpeed: 4.5 });
      ctx.vfx.spawnRing(hero.position, 0.4, 3.6, 0x818cf8, 0.48, './assets/vfx/jax/e_dome.webp');
      ctx.vfx.spawnPopup(hero.position, '反击风暴!', 'status');
      return true;
    }

    case 'R': {
      hero.cooldowns.R = hero.getSkillCooldown('R');
      hero.setBuff('jax_r', 8.0);
      hero.recomputeStats(false);
      hero.addStatus({ id: 'jax_r_dr', type: 'damageReduction', duration: 8.0, value: 0.2 });
      ctx.playSfx('skill_ult');
      const dmg = 135 + ap * 0.8 + ad * 0.4 + (hero.skillRanks.R - 1) * 70;
      ctx.vfx.spawnRing(hero.position, 0.5, 4.8, 0xf59e0b, 0.48, './assets/vfx/jax/e_dome.webp');
      ctx.vfx.spawnBurst(hero.position, 0xfacc15, 18, 7, './assets/vfx/jax/e_glow.webp');
      for (const e of ctx.getEnemyUnits(hero.team)) {
        if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(hero.position) <= 4.7 + e.radius) {
          ctx.dealDamage(hero, e, dmg, 'magic', { skillTag: 'R' });
        }
      }
      ctx.vfx.spawnPopup(hero.position, '宗师之威!', 'status');
      return true;
    }
  }
}

export function execNasus(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ap = hero.getAbilityPower();
  switch (payload.slot) {
    case 'Q': {
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      hero.attackCooldown = 0;
      hero.setBuff('nasus_q', 6.0);
      ctx.playSfx('skill_slash');
      ctx.vfx.spawnRing(hero.position, 0.3, 2.2, 0xa855f7, 0.32, './assets/vfx/nasus/q_waves.webp');
      return true;
    }

    case 'W': {
      const target = findBestEnemyInDirection(hero, ctx, dir.x, dir.z, 9.2, true, false);
      if (!target) return false;
      hero.cooldowns.W = hero.getSkillCooldown('W');
      target.addStatus({ id: 'nasus_w_slow', type: 'slow', duration: 3.5, value: 0.55, sourceId: hero.uid });
      ctx.playSfx('skill_impact');
      ctx.vfx.spawnGroundDecal(target.position, 2.4, 0x7c3aed, 1.2, './assets/vfx/nasus/e_rune.webp', { spinSpeed: 1.5 });
      ctx.vfx.spawnRing(target.position, 0.4, 2.6, 0x7c3aed, 0.42, './assets/vfx/nasus/q_waves.webp');
      ctx.vfx.spawnPopup(target.position, '枯萎减速!', 'status');
      return true;
    }

    case 'E': {
      hero.cooldowns.E = hero.getSkillCooldown('E');
      const pos = clampCastPoint(hero.position, payload.targetX, payload.targetZ, 8.6, ctx, 0.5);
      ctx.playSfx('skill_fire');
      const initDmg = 70 + ap * 0.6 + (hero.skillRanks.E - 1) * 32;
      const tickDmg = 26 + ap * 0.22 + (hero.skillRanks.E - 1) * 12;
      ctx.vfx.spawnRing(pos, 0.5, 4.1, 0xc084fc, 0.42, './assets/vfx/nasus/e_rune.webp');
      ctx.vfx.spawnBurst(pos, 0xc084fc, 14, 6, './assets/vfx/nasus/e_beam.webp');
      for (const e of ctx.getEnemyUnits(hero.team)) {
        if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(pos) <= 4.1 + e.radius) {
          ctx.dealDamage(hero, e, initDmg, 'magic', { skillTag: 'nasus_e' });
        }
      }
      ctx.spawnPersistentZone({
        owner: hero,
        tag: 'nasus_e_fire',
        position: pos,
        radius: 4.0,
        duration: 4.0,
        color: 0xa855f7,
        style: 'ring',
        vfxTex: './assets/vfx/nasus/e_rune.webp',
        tickInterval: 0.7,
        onTick: (z, c) => {
          for (const e of c.getEnemyUnits(hero.team)) {
            if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(z.position) <= z.radius + e.radius) {
              c.dealDamage(hero, e, tickDmg, 'magic', { skillTag: 'nasus_e_dot', suppressPopup: true });
            }
          }
        },
      });
      return true;
    }

    case 'R': {
      hero.cooldowns.R = hero.getSkillCooldown('R');
      const bonusHp = 350 + (hero.skillRanks.R - 1) * 150;
      hero.tempBonusMaxHp = bonusHp;
      hero.setBuff('nasus_r', 10.0);
      hero.recomputeStats(false);
      hero.heal(bonusHp);
      ctx.playSfx('skill_ult');
      ctx.vfx.spawnRing(hero.position, 0.6, 5.2, 0xfacc15, 0.55, './assets/vfx/nasus/r_rune.webp');
      ctx.vfx.spawnPopup(hero.position, `死神降临 +${bonusHp}血!`, 'status');

      ctx.startChannel({
        owner: hero,
        tag: 'nasus_r_burn',
        duration: 10.0,
        tickInterval: 0.75,
        allowMove: true,
        uninterruptible: true,
        onTick: (_e, _p, c) => {
          if (c.isNearCamera(hero.position, 38)) {
            c.vfx.spawnRing(hero.position, 1.5, 4.6, 0xfacc15, 0.35, './assets/vfx/nasus/r_rune.webp');
          }
          for (const e of c.getEnemyUnits(hero.team)) {
            if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(hero.position) <= 4.7 + e.radius) {
              const burn = Math.max(25, Math.round(e.maxHp * 0.032 + ap * 0.12));
              c.dealDamage(hero, e, burn, 'magic', { skillTag: 'nasus_r_aura', suppressPopup: true });
            }
          }
        },
      });
      return true;
    }
  }
}
