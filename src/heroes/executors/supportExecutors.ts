import * as THREE from 'three';
import type { CastPayload } from '../../types/combat';
import { HeroEntity } from '../../gameplay/HeroEntity';
import { isStructureKind, type CombatContext } from '../../gameplay/CombatContext';
import {
  clampCastPoint,
  findBestEnemyInDirection,
  findLowestAllyInRange,
  normalizeDir,
  pointToSegmentDist,
  pullUnitToward,
} from './execHelpers';

/* =========================================================================
 * SUPPORT EXECUTORS: Blitzcrank, Thresh, Leona, Nami, Lulu, Soraka
 * ========================================================================= */

export function execBlitzcrank(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ap = hero.getAbilityPower();
  switch (payload.slot) {
    case 'Q': {
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      ctx.playSfx('skill_laser');
      const dmg = 105 + ap * 0.85 + (hero.skillRanks.Q - 1) * 45;
      ctx.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 1.0, 0)),
        dirX: dir.x,
        dirZ: dir.z,
        speed: 29,
        maxRange: 12.0,
        radius: 0.9,
        color: 0xfacc15,
        kind: 'linear',
        maxHits: 1,
        shape: 'bolt',
        scale: 1.85,
        vfxTex: './assets/vfx/blitzcrank/q_cone.webp',
        tether: {
          color: 0xfacc15,
          width: 0.42,
          texPath: './assets/vfx/blitzcrank/r_lightning.webp',
          holdOnHitSec: 0.45,
        },
        onHit: (v) => {
          ctx.playSfx('skill_impact');
          ctx.dealDamage(hero, v, dmg, 'magic', { skillTag: 'blitz_q' });
          v.addStatus({ id: 'blitz_q_stun', type: 'stun', duration: 0.85, value: 1, sourceId: hero.uid });
          // Live golden grab tether during pull back to Blitzcrank's face!
          ctx.vfx.spawnDynamicTether(hero, v, 0xfacc15, 0.48, 0.48, './assets/vfx/blitzcrank/r_lightning.webp');
          ctx.vfx.spawnDirectionalHitSparks(v.position, dir.x, dir.z, 0xfacc15, true);
          ctx.triggerCameraShake?.(0.18, 0.14);
          pullUnitToward(v, hero.position, 1.55, 34, ctx, () => {
            ctx.vfx.spawnRing(v.position, 0.4, 2.5, 0xfacc15, 0.36, './assets/vfx/blitzcrank/r_ring.webp');
          });
          ctx.vfx.spawnPopup(v.position, '神钩拉回!', 'status');
        },
      });
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      hero.setBuff('blitz_w', 4.0);
      hero.addStatus({ id: 'blitz_w_ms', type: 'haste', duration: 4.0, value: 0.5 });
      ctx.playSfx('skill_wind');
      ctx.vfx.spawnRing(hero.position, 0.3, 2.6, 0x38bdf8, 0.38, './assets/vfx/blitzcrank/p_shield.webp');
      return true;
    }

    case 'E': {
      hero.cooldowns.E = hero.getSkillCooldown('E');
      hero.attackCooldown = 0;
      hero.setBuff('blitz_e', 5.0);
      ctx.playSfx('skill_slash');
      ctx.vfx.spawnRing(hero.position, 0.3, 2.2, 0xf59e0b, 0.32, './assets/vfx/blitzcrank/r_lightning.webp');
      return true;
    }

    case 'R': {
      hero.cooldowns.R = hero.getSkillCooldown('R');
      ctx.playSfx('skill_ult');
      const dmg = 225 + ap * 0.95 + (hero.skillRanks.R - 1) * 105;
      ctx.vfx.spawnGroundDecal(hero.position, 6.4, 0x60a5fa, 0.75, './assets/vfx/blitzcrank/r_ring.webp', { spinSpeed: 2.0 });
      ctx.vfx.spawnRing(hero.position, 0.7, 6.4, 0x60a5fa, 0.52, './assets/vfx/blitzcrank/r_ring.webp');
      ctx.vfx.spawnBurst(hero.position, 0x38bdf8, 26, 9, './assets/vfx/blitzcrank/r_lightning.webp');
      ctx.triggerCameraShake?.(0.22, 0.16);
      for (const e of ctx.getEnemyUnits(hero.team)) {
        if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(hero.position) <= 6.3 + e.radius) {
          // Authentic Static Field: instantly destroys ALL enemy shields!
          if (e instanceof HeroEntity && e.shield > 0) {
            e.removeStatusesByType('shield');
            ctx.vfx.spawnPopup(e.position, '破盾!', 'status');
          }
          ctx.dealDamage(hero, e, dmg, 'magic', { skillTag: 'R' });
          e.addStatus({ id: 'blitz_r_sil', type: 'silence', duration: 1.0, value: 1, sourceId: hero.uid });
        }
      }
      ctx.vfx.spawnPopup(hero.position, '静电力场!', 'status');
      return true;
    }
  }
}

export function execThresh(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ap = hero.getAbilityPower();
  switch (payload.slot) {
    case 'Q': {
      if (hero.recasts.Q) {
        const uid = hero.heroStrings.thresh_q_target;
        const tgt = ctx.getAllUnits().find((u) => u.uid === uid && u.alive);
        delete hero.recasts.Q;
        hero.cooldowns.Q = hero.getSkillCooldown('Q') * 0.75;
        if (!tgt) return false;
        ctx.playSfx('skill_dash');
        hero.animator?.playClipOnce('spell1_dash', 0.55, 1.15);
        ctx.vfx.spawnDynamicTether(hero, tgt, 0x2dd4bf, 0.36, 0.55, './assets/vfx/thresh/q_hook.webp');
        const toTarget = normalizeDir(tgt.position.x - hero.position.x, tgt.position.z - hero.position.z, hero.facingYaw);
        const dest = tgt.position.clone().add(new THREE.Vector3(-toTarget.x * 1.15, 0, -toTarget.z * 1.15));
        ctx.clampToArena(dest, hero.radius);
        hero.startDash(dest, 32);
        return true;
      }

      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      hero.animator?.playClipOnce('spell1_grab', 0.45, 1.15);
      ctx.playSfx('skill_laser');
      const dmg = 95 + ap * 0.65 + (hero.skillRanks.Q - 1) * 40;
      ctx.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 1.0, 0)),
        dirX: dir.x,
        dirZ: dir.z,
        speed: 26,
        maxRange: 11.6,
        radius: 0.85,
        color: 0x2dd4bf,
        kind: 'linear',
        maxHits: 1,
        shape: 'bolt',
        scale: 1.65,
        vfxTex: './assets/vfx/thresh/q_hook.webp',
        tether: {
          color: 0x2dd4bf,
          width: 0.36,
          texPath: './assets/vfx/thresh/q_hook.webp',
          holdOnHitSec: 0.65,
        },
        onHit: (v) => {
          ctx.playSfx('skill_impact');
          hero.animator?.playClipOnce('spell1_pull1', 0.55, 1.1);
          ctx.dealDamage(hero, v, dmg, 'magic', { skillTag: 'thresh_q' });
          v.addStatus({ id: 'thresh_q_stun', type: 'stun', duration: 1.4, value: 1, sourceId: hero.uid });
          // Live spectral chain tether + tug victim partway toward Thresh + open 3s Death Leap recast!
          ctx.vfx.spawnDynamicTether(hero, v, 0x2dd4bf, 0.38, 1.35, './assets/vfx/thresh/q_hook.webp');
          ctx.vfx.spawnDirectionalHitSparks(v.position, dir.x, dir.z, 0x2dd4bf, true);
          ctx.triggerCameraShake?.(0.15, 0.12);
          pullUnitToward(v, hero.position, Math.max(2.0, v.position.distanceTo(hero.position) - 3.6), 16, ctx);
          hero.heroStrings.thresh_q_target = v.uid;
          hero.recasts.Q = { label: '飞近', remaining: 3.0, tag: 'thresh_q2', targetId: v.uid };
          hero.cooldowns.Q = 0.25;
          ctx.vfx.spawnRing(v.position, 0.3, 2.4, 0x2dd4bf, 0.4, './assets/vfx/thresh/w_lantern.webp');
          ctx.vfx.spawnPopup(v.position, '死亡判决!', 'status');
        },
      });
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      const pos = clampCastPoint(hero.position, payload.targetX, payload.targetZ, 9.2, ctx, 0.6);
      const shieldAmt = Math.round(115 + ap * 0.65 + hero.getCounter('thresh_souls') * 3 + (hero.skillRanks.W - 1) * 40);
      ctx.playSfx('skill_shield');
      ctx.vfx.spawnGroundDecal(pos, 4.0, 0x5eead4, 2.2, './assets/vfx/thresh/w_lantern.webp', { spinSpeed: 1.6 });
      ctx.vfx.spawnRing(pos, 0.5, 4.2, 0x5eead4, 0.55, './assets/vfx/thresh/w_lantern.webp');
      // Shield Thresh + every allied hero near the lantern!
      hero.addShield(shieldAmt, 4.0, 'thresh_w_shield');
      for (const ally of ctx.getAlliedHeroes(hero.team)) {
        if (ally.uid === hero.uid) continue;
        if (ally.position.distanceTo(pos) <= 5.5 || ally.position.distanceTo(hero.position) <= 5.5) {
          ally.addShield(shieldAmt, 4.0, 'thresh_w_shield');
          ally.addStatus({ id: 'thresh_w_ms', type: 'haste', duration: 2.0, value: 0.28, sourceId: hero.uid });
          ctx.vfx.spawnPopup(ally.position, `灯笼护盾 +${shieldAmt}`, 'status');
        }
      }
      return true;
    }

    case 'E': {
      hero.cooldowns.E = hero.getSkillCooldown('E');
      ctx.playSfx('skill_slash');
      const start = hero.position.clone().add(new THREE.Vector3(-dir.x * 2.8, 0, -dir.z * 2.8));
      const end = hero.position.clone().add(new THREE.Vector3(dir.x * 5.6, 0, dir.z * 5.6));
      ctx.vfx.spawnBeam(start, dir.x, dir.z, 8.4, 2.8, 0x14b8a6, 0.36, './assets/vfx/thresh/e_flay.webp');
      const dmg = 75 + ap * 0.55 + (hero.skillRanks.E - 1) * 32;
      for (const e of ctx.getEnemyUnits(hero.team)) {
        if (!e.alive || isStructureKind(e.kind)) continue;
        if (pointToSegmentDist(e.position.x, e.position.z, start.x, start.z, end.x, end.z) <= 2.2 + e.radius) {
          ctx.dealDamage(hero, e, dmg, 'magic', { skillTag: 'thresh_e' });
          e.addStatus({ id: 'thresh_e_slow', type: 'slow', duration: 1.5, value: 0.45, sourceId: hero.uid });
          if (e instanceof HeroEntity) {
            e.applyKnockback(dir.x, dir.z, 2.8, 18);
          }
        }
      }
      return true;
    }

    case 'R': {
      hero.cooldowns.R = hero.getSkillCooldown('R');
      ctx.playSfx('skill_ult');
      const dmg = 220 + ap * 0.9 + (hero.skillRanks.R - 1) * 110;
      ctx.vfx.spawnRing(hero.position, 0.8, 5.4, 0x0d9488, 0.55, './assets/vfx/thresh/r_cracks.webp');
      ctx.vfx.spawnPopup(hero.position, '幽冥监牢!', 'status');
      const hitWalls = new Set<string>();
      ctx.spawnPersistentZone({
        owner: hero,
        tag: 'thresh_r_box',
        position: hero.position.clone(),
        radius: 5.0,
        duration: 4.0,
        color: 0x14b8a6,
        style: 'ring',
        vfxTex: './assets/vfx/thresh/r_cracks.webp',
        tickInterval: 0.25,
        onTick: (z, c) => {
          for (const e of c.getEnemyUnits(hero.team)) {
            if (!e.alive || isStructureKind(e.kind) || hitWalls.has(e.uid)) continue;
            const d = e.position.distanceTo(z.position);
            if (d >= z.radius - 1.5 && d <= z.radius + 1.0) {
              hitWalls.add(e.uid);
              c.dealDamage(hero, e, dmg, 'magic', { skillTag: 'R' });
              e.addStatus({ id: 'thresh_r_slow', type: 'slow', duration: 2.0, value: 0.7, sourceId: hero.uid });
              c.vfx.spawnBurst(e.position, 0x2dd4bf, 14, 6, './assets/vfx/thresh/w_lantern.webp');
            }
          }
        },
      });
      return true;
    }
  }
}

export function execLeona(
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
      hero.setBuff('leona_q', 5.0);
      ctx.playSfx('skill_slash');
      ctx.vfx.spawnRing(hero.position, 0.3, 2.2, 0xfde047, 0.32, './assets/vfx/leona/solar_wave.webp');
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      hero.setBuff('leona_w_active', 2.5);
      hero.addStatus({ id: 'leona_w_dr', type: 'damageReduction', duration: 3.0, value: 0.38 });
      hero.addShield(Math.round(80 + hero.armor * 0.7), 2.8, 'leona_w_shield');
      ctx.playSfx('skill_shield');
      ctx.vfx.spawnGroundDecal(hero.position, 3.0, 0xf59e0b, 2.5, './assets/vfx/leona/w_shield.webp', { spinSpeed: 1.5 });
      ctx.vfx.spawnRing(hero.position, 0.4, 3.0, 0xf59e0b, 0.45, './assets/vfx/leona/solar_wave.webp');
      ctx.vfx.spawnPopup(hero.position, '日蚀护体!', 'status');
      return true;
    }

    case 'E': {
      hero.cooldowns.E = hero.getSkillCooldown('E');
      ctx.playSfx('skill_laser');
      const dmg = 75 + ap * 0.55 + (hero.skillRanks.E - 1) * 32;
      let lastHeroHit: HeroEntity | null = null;
      ctx.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 1.0, 0)),
        dirX: dir.x,
        dirZ: dir.z,
        speed: 34,
        maxRange: 10.2,
        radius: 0.95,
        color: 0xfb923c,
        kind: 'linear',
        maxHits: 12,
        shape: 'bolt',
        scale: 1.6,
        vfxTex: './assets/vfx/leona/solar_wave.webp',
        tether: {
          color: 0xfb923c,
          width: 0.42,
          texPath: './assets/vfx/leona/solar_wave.webp',
        },
        onHit: (e) => {
          ctx.dealDamage(hero, e, dmg, 'magic', { skillTag: 'leona_e' });
          e.marks.leona_sunlight = { remaining: 3.5, sourceId: hero.uid };
          ctx.vfx.spawnDirectionalHitSparks(e.position, dir.x, dir.z, 0xfb923c, e instanceof HeroEntity);
          if (e instanceof HeroEntity) {
            lastHeroHit = e;
            e.addStatus({ id: 'leona_e_root', type: 'root', duration: 0.75, value: 1, sourceId: hero.uid });
          }
        },
        onExpire: () => {
          if (lastHeroHit && lastHeroHit.alive && hero.alive) {
            const tgt = lastHeroHit;
            const toTgt = normalizeDir(tgt.position.x - hero.position.x, tgt.position.z - hero.position.z, hero.facingYaw);
            const dest = tgt.position.clone().add(new THREE.Vector3(-toTgt.x * 1.1, 0, -toTgt.z * 1.1));
            ctx.clampToArena(dest, hero.radius);
            ctx.vfx.spawnDynamicTether(hero, tgt, 0xfb923c, 0.44, 0.38, './assets/vfx/leona/solar_wave.webp');
            ctx.playSfx('skill_dash');
            hero.startDash(dest, 36);
            ctx.vfx.spawnPopup(tgt.position, '天顶定身!', 'status');
          }
        },
      });
      return true;
    }

    case 'R': {
      hero.cooldowns.R = hero.getSkillCooldown('R');
      const pos = clampCastPoint(hero.position, payload.targetX, payload.targetZ, 13.0, ctx, 0.6);
      ctx.playSfx('skill_ult');
      const dmg = 175 + ap * 0.85 + (hero.skillRanks.R - 1) * 90;
      // Authentic 0.45s Solar Flare warning telegraph before blazing impact!
      ctx.vfx.spawnGroundDecal(pos, 4.2, 0xfacc15, 0.48, './assets/vfx/leona/r_outer.webp', { spinSpeed: 2.2 });
      ctx.vfx.spawnGroundDecal(pos, 2.45, 0xfef08a, 0.48, './assets/vfx/leona/r_inner.webp', { spinSpeed: -2.8 });
      ctx.spawnPersistentZone({
        owner: hero,
        tag: 'leona_r_telegraph',
        position: pos,
        radius: 4.1,
        duration: 0.45,
        color: 0xfacc15,
        style: 'ring',
        vfxTex: './assets/vfx/leona/r_outer.webp',
        onExpire: (z, c) => {
          c.playSfx('skill_impact');
          c.vfx.spawnGroundDecal(z.position, 4.2, 0xfacc15, 0.7, './assets/vfx/leona/r_outer.webp', { spinSpeed: 1.8 });
          c.vfx.spawnGroundDecal(z.position, 2.5, 0xfef08a, 0.7, './assets/vfx/leona/r_inner.webp', { spinSpeed: -2.2 });
          c.vfx.spawnRing(z.position, 0.5, 4.5, 0xfacc15, 0.58, './assets/vfx/leona/solar_wave.webp');
          c.vfx.spawnBurst(z.position, 0xfde047, 26, 9.0, './assets/vfx/leona/solar_wave.webp');
          c.triggerCameraShake?.(0.26, 0.2);
          for (const e of c.getEnemyUnits(hero.team)) {
            if (!e.alive || isStructureKind(e.kind)) continue;
            const dist = e.position.distanceTo(z.position);
            if (dist <= 4.1 + e.radius) {
              c.dealDamage(hero, e, dmg, 'magic', { skillTag: 'R' });
              e.marks.leona_sunlight = { remaining: 4.0, sourceId: hero.uid };
              if (dist <= 2.45 + e.radius) {
                e.addStatus({ id: 'leona_r_stun', type: 'stun', duration: 1.6, value: 1, sourceId: hero.uid });
                c.vfx.spawnPopup(e.position, '日炎强晕!', 'status');
              } else {
                e.addStatus({ id: 'leona_r_slow', type: 'slow', duration: 1.6, value: 0.6, sourceId: hero.uid });
              }
            }
          }
        },
      });
      return true;
    }
  }
}

export function execNami(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ap = hero.getAbilityPower();
  const grantTide = (ally: HeroEntity, mult = 1) => {
    ally.addStatus({ id: 'nami_passive_ms', type: 'haste', duration: 1.8 * mult, value: 0.28 * mult, sourceId: hero.uid });
  };
  switch (payload.slot) {
    case 'Q': {
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      const pos = clampCastPoint(hero.position, payload.targetX, payload.targetZ, 10.2, ctx, 0.6);
      ctx.playSfx('skill_wind');
      const dmg = 85 + ap * 0.62 + (hero.skillRanks.Q - 1) * 40;
      // 0.55s parabolic bubble lob + landing ring telegraph!
      ctx.vfx.spawnParabolicLob(hero.position, pos, 3.8, 0.55, 0x22d3ee, './assets/vfx/nami/q_bubble.webp');
      ctx.spawnPersistentZone({
        owner: hero,
        tag: 'nami_q_telegraph',
        position: pos,
        radius: 2.8,
        duration: 0.55,
        color: 0x22d3ee,
        style: 'ring',
        vfxTex: './assets/vfx/nami/q_bubble.webp',
        onExpire: (z, c) => {
          c.playSfx('skill_impact');
          c.vfx.spawnGroundDecal(z.position, 2.8, 0x22d3ee, 1.1, './assets/vfx/nami/q_bubble.webp', { spinSpeed: 1.6 });
          c.vfx.spawnRing(z.position, 0.4, 2.9, 0x22d3ee, 0.52, './assets/vfx/nami/e_splash.webp');
          c.vfx.spawnBurst(z.position, 0x67e8f9, 16, 6, './assets/vfx/nami/r_wave.webp');
          c.triggerCameraShake?.(0.14, 0.12);
          for (const e of c.getEnemyUnits(hero.team)) {
            if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(z.position) <= 2.8 + e.radius) {
              c.dealDamage(hero, e, dmg, 'magic', { skillTag: 'nami_q' });
              e.addStatus({ id: 'nami_q_bubble', type: 'knockup', duration: 1.5, value: 1, sourceId: hero.uid });
              c.vfx.spawnPopup(e.position, '水泡悬空!', 'status');
            }
          }
        },
      });
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      ctx.playSfx('summoner_heal');
      const healAmt = Math.round(95 + ap * 0.45 + (hero.skillRanks.W - 1) * 35);
      const dmgAmt = 80 + ap * 0.58 + (hero.skillRanks.W - 1) * 32;
      const ally = findLowestAllyInRange(hero, ctx, 9.6, true) ?? hero;
      ally.heal(healAmt);
      grantTide(ally);
      ctx.vfx.spawnRing(ally.position, 0.3, 2.6, 0x4ade80, 0.4, './assets/vfx/nami/w_water.webp');
      ctx.vfx.spawnPopup(ally.position, `+${healAmt}`, 'heal');
      // Bounce wave to nearest enemy hero within 8.5 units of healed ally!
      const enemy = ctx
        .getEnemyUnits(hero.team)
        .filter((u) => u.alive && !isStructureKind(u.kind) && u.position.distanceTo(ally.position) <= 8.5)
        .sort((a, b) => (a.kind === 'hero' ? 0 : 1) - (b.kind === 'hero' ? 0 : 1) || a.position.distanceTo(ally.position) - b.position.distanceTo(ally.position))[0];
      if (enemy) {
        ctx.dealDamage(hero, enemy, dmgAmt, 'magic', { skillTag: 'nami_w' });
        ctx.vfx.spawnRing(enemy.position, 0.3, 2.2, 0x22d3ee, 0.35, './assets/vfx/nami/e_splash.webp');
      }
      return true;
    }

    case 'E': {
      hero.cooldowns.E = hero.getSkillCooldown('E');
      ctx.playSfx('skill_shield');
      const ally = findLowestAllyInRange(hero, ctx, 9.2, false) ?? hero;
      for (const tgt of ally === hero ? [hero] : [hero, ally]) {
        tgt.setBuff('nami_e_buff', 6.0);
        tgt.setCounter('nami_e_charges', 3);
        grantTide(tgt);
        ctx.vfx.spawnRing(tgt.position, 0.3, 2.2, 0x38bdf8, 0.36, './assets/vfx/nami/e_splash.webp');
      }
      ctx.vfx.spawnPopup(ally.position, '唤潮之佑!', 'status');
      return true;
    }

    case 'R': {
      hero.cooldowns.R = hero.getSkillCooldown('R');
      ctx.playSfx('skill_ult');
      ctx.vfx.spawnPopup(hero.position, '怒涛之啸!', 'status');
      const dmg = 175 + ap * 0.72 + (hero.skillRanks.R - 1) * 90;
      ctx.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 0.85, 0)),
        dirX: dir.x,
        dirZ: dir.z,
        speed: 19,
        maxRange: 18.5,
        radius: 2.5,
        color: 0x06b6d4,
        kind: 'linear',
        maxHits: 12,
        shape: 'crescent',
        scale: 3.1,
        vfxTex: './assets/vfx/nami/w_water.webp',
        onHit: (v) => {
          ctx.dealDamage(hero, v, dmg, 'magic', { skillTag: 'R' });
          v.addStatus({ id: 'nami_r_ku', type: 'knockup', duration: 0.9, value: 1, sourceId: hero.uid });
          v.addStatus({ id: 'nami_r_slow', type: 'slow', duration: 2.6, value: 0.55, sourceId: hero.uid });
          ctx.vfx.spawnBurst(v.position, 0x22d3ee, 14, 6.5, './assets/vfx/nami/r_wave.webp');
        },
      });
      // Boost allies in the wave path!
      for (const ally of ctx.getAlliedHeroes(hero.team)) {
        if (ally.position.distanceTo(hero.position) <= 14) {
          grantTide(ally as HeroEntity, 1.5);
        }
      }
      return true;
    }
  }
}

export function execLulu(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ap = hero.getAbilityPower();
  switch (payload.slot) {
    case 'Q': {
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      ctx.playSfx('skill_laser');
      const dmg = 78 + ap * 0.6 + (hero.skillRanks.Q - 1) * 35;
      const perpX = -dir.z;
      const perpZ = dir.x;
      const hitSet = new Set<string>();
      for (const off of [-0.65, 0.65]) {
        ctx.spawnProjectile({
          team: hero.team,
          owner: hero,
          origin: hero.position.clone().add(new THREE.Vector3(perpX * off, 1.0, perpZ * off)),
          dirX: dir.x,
          dirZ: dir.z,
          speed: 27,
          maxRange: 10.8,
          radius: 0.72,
          color: 0xe879f9,
          kind: 'linear',
          maxHits: 6,
          shape: 'bolt',
          vfxTex: './assets/vfx/lulu/q_trail.webp',
          onHit: (v) => {
            if (hitSet.has(v.uid)) return;
            hitSet.add(v.uid);
            ctx.dealDamage(hero, v, dmg, 'magic', { skillTag: 'lulu_q' });
            v.addStatus({ id: 'lulu_q_slow', type: 'slow', duration: 2.0, value: 0.55, sourceId: hero.uid });
          },
        });
      }
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      const enemyHero = findBestEnemyInDirection(hero, ctx, dir.x, dir.z, 9.0, true, false);
      if (enemyHero && enemyHero.kind === 'hero') {
        // Polymorph enemy assassin!
        enemyHero.addStatus({ id: 'lulu_polymorph', type: 'polymorph', duration: 1.75, value: 1, sourceId: hero.uid });
        ctx.playSfx('skill_impact');
        ctx.vfx.spawnRing(enemyHero.position, 0.3, 2.5, 0xe879f9, 0.45, './assets/vfx/lulu/e_star.webp');
        ctx.vfx.spawnPopup(enemyHero.position, '变羊术!', 'status');
        return true;
      }
      // Otherwise Whimsy haste + AS buff to nearest ally or self!
      const ally = findLowestAllyInRange(hero, ctx, 9.2, true) ?? hero;
      ally.addStatus({ id: 'lulu_w_ms', type: 'haste', duration: 3.5, value: 0.35, sourceId: hero.uid });
      ally.setBuff('lulu_w_buff', 3.5);
      ctx.playSfx('skill_wind');
      ctx.vfx.spawnRing(ally.position, 0.3, 2.5, 0xf472b6, 0.4, './assets/vfx/lulu/e_star.webp');
      ctx.vfx.spawnPopup(ally.position, '奇思加速!', 'status');
      return true;
    }

    case 'E': {
      hero.cooldowns.E = hero.getSkillCooldown('E');
      const injuredAlly = findLowestAllyInRange(hero, ctx, 9.0, true, 0.88);
      if (injuredAlly) {
        const shieldAmt = Math.round(115 + ap * 0.65 + (hero.skillRanks.E - 1) * 42);
        injuredAlly.addShield(shieldAmt, 4.0, 'lulu_e_shield');
        ctx.playSfx('skill_shield');
        ctx.vfx.spawnRing(injuredAlly.position, 0.3, 2.6, 0xc084fc, 0.4, './assets/vfx/lulu/r_ring.webp');
        ctx.vfx.spawnPopup(injuredAlly.position, `皮克斯盾 +${shieldAmt}`, 'status');
        return true;
      }
      const enemy = findBestEnemyInDirection(hero, ctx, dir.x, dir.z, 8.8, true, false);
      if (enemy) {
        const dmg = 85 + ap * 0.6 + (hero.skillRanks.E - 1) * 35;
        ctx.dealDamage(hero, enemy, dmg, 'magic', { skillTag: 'lulu_e' });
        ctx.vfx.spawnBurst(enemy.position, 0xc084fc, 12, 5.5, './assets/vfx/lulu/e_star.webp');
        ctx.playSfx('skill_laser');
        return true;
      }
      const selfShield = Math.round(115 + ap * 0.65 + (hero.skillRanks.E - 1) * 42);
      hero.addShield(selfShield, 4.0, 'lulu_e_shield');
      ctx.playSfx('skill_shield');
      return true;
    }

    case 'R': {
      hero.cooldowns.R = hero.getSkillCooldown('R');
      const ally = findLowestAllyInRange(hero, ctx, 10.8, true) ?? hero;
      const bonusHp = Math.round(320 + ap * 0.55 + (hero.skillRanks.R - 1) * 145);
      ally.tempBonusMaxHp = Math.max(ally.tempBonusMaxHp, bonusHp);
      ally.setBuff('lulu_r_grow', 6.0);
      ally.recomputeStats(false);
      ally.heal(bonusHp);
      ctx.playSfx('skill_ult');
      ctx.vfx.spawnGroundDecal(ally.position, 4.5, 0xa855f7, 1.4, './assets/vfx/lulu/r_runes.webp', { spinSpeed: 1.5 });
      ctx.vfx.spawnRing(ally.position, 0.5, 4.8, 0xa855f7, 0.55, './assets/vfx/lulu/r_ring.webp');
      ctx.vfx.spawnBurst(ally.position, 0xe879f9, 24, 8, './assets/vfx/lulu/e_star.webp');
      ctx.vfx.spawnPopup(ally.position, `狂野生长 +${bonusHp}血!`, 'heal');
      // Knock up nearby enemies around the giant ally!
      for (const e of ctx.getEnemyUnits(hero.team)) {
        if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(ally.position) <= 4.3 + e.radius) {
          e.addStatus({ id: 'lulu_r_ku', type: 'knockup', duration: 1.0, value: 1, sourceId: hero.uid });
          e.addStatus({ id: 'lulu_r_slow', type: 'slow', duration: 2.5, value: 0.4, sourceId: hero.uid });
        }
      }
      return true;
    }
  }
}

export function execSoraka(
  hero: HeroEntity,
  payload: CastPayload,
  _dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ap = hero.getAbilityPower();
  switch (payload.slot) {
    case 'Q': {
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      const pos = clampCastPoint(hero.position, payload.targetX, payload.targetZ, 10.4, ctx, 0.6);
      ctx.playSfx('skill_wind');
      const dmg = 80 + ap * 0.55 + (hero.skillRanks.Q - 1) * 35;
      // 0.42s falling star parabolic lob + landing ring telegraph!
      ctx.vfx.spawnParabolicLob(
        hero.position.clone().add(new THREE.Vector3(0, 4.5, 0)),
        pos,
        2.2,
        0.42,
        0xfde047,
        './assets/vfx/soraka/q_star.webp',
      );
      ctx.spawnPersistentZone({
        owner: hero,
        tag: 'soraka_q_telegraph',
        position: pos,
        radius: 2.9,
        duration: 0.42,
        color: 0xfde047,
        style: 'ring',
        vfxTex: './assets/vfx/soraka/q_star.webp',
        onExpire: (z, c) => {
          c.playSfx('skill_fire');
          c.vfx.spawnGroundDecal(z.position, 3.0, 0xfde047, 0.65, './assets/vfx/soraka/q_star.webp', { spinSpeed: 2.2 });
          c.vfx.spawnRing(z.position, 0.4, 3.0, 0xc084fc, 0.45, './assets/vfx/soraka/q_wave.webp');
          c.vfx.spawnBurst(z.position, 0xfde047, 14, 5.5, './assets/vfx/soraka/q_star.webp');
          let hitHero = false;
          for (const e of c.getEnemyUnits(hero.team)) {
            if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(z.position) <= 2.9 + e.radius) {
              c.dealDamage(hero, e, dmg, 'magic', { skillTag: 'soraka_q' });
              e.addStatus({ id: 'soraka_q_slow', type: 'slow', duration: 1.6, value: 0.35, sourceId: hero.uid });
              if (e.kind === 'hero') hitHero = true;
            }
          }
          if (hitHero && hero.alive) {
            hero.setBuff('soraka_q_regen', 3.5);
            hero.addStatus({ id: 'soraka_q_ms', type: 'haste', duration: 2.5, value: 0.25 });
            c.vfx.spawnPopup(hero.position, '活力焕发!', 'heal');
          }
        },
      });
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      const ally = findLowestAllyInRange(hero, ctx, 9.2, false) ?? hero;
      const isSelf = ally.uid === hero.uid;
      const healAmt = Math.round((isSelf ? 90 : 165) + ap * 0.68 + (hero.skillRanks.W - 1) * 45);
      ally.heal(healAmt);
      if (!isSelf && hero.getBuff('soraka_q_regen') > 0) {
        ally.setBuff('soraka_q_regen', 2.5);
      }
      ctx.playSfx('summoner_heal');
      ctx.vfx.spawnRing(ally.position, 0.4, 2.8, 0x4ade80, 0.44, './assets/vfx/soraka/e_ring.webp');
      ctx.vfx.spawnBurst(ally.position, 0x86efac, 14, 5, './assets/vfx/soraka/q_star.webp');
      ctx.vfx.spawnPopup(ally.position, `+${healAmt} 星之灌注`, 'heal');
      return true;
    }

    case 'E': {
      hero.cooldowns.E = hero.getSkillCooldown('E');
      const pos = clampCastPoint(hero.position, payload.targetX, payload.targetZ, 10.5, ctx, 0.6);
      ctx.playSfx('skill_laser');
      const initDmg = 65 + ap * 0.5 + (hero.skillRanks.E - 1) * 30;
      for (const e of ctx.getEnemyUnits(hero.team)) {
        if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(pos) <= 3.4 + e.radius) {
          ctx.dealDamage(hero, e, initDmg, 'magic', { skillTag: 'soraka_e1' });
          e.addStatus({ id: 'soraka_e_sil', type: 'silence', duration: 0.8, value: 1, sourceId: hero.uid });
        }
      }
      ctx.spawnPersistentZone({
        owner: hero,
        tag: 'soraka_e_equinox',
        position: pos,
        radius: 3.4,
        duration: 1.6,
        color: 0xa855f7,
        style: 'ring',
        vfxTex: './assets/vfx/soraka/e_rune.webp',
        tickInterval: 0.4,
        onTick: (z, c) => {
          for (const e of c.getEnemyUnits(hero.team)) {
            if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(z.position) <= z.radius + e.radius) {
              e.addStatus({ id: 'soraka_e_sil', type: 'silence', duration: 0.5, value: 1, sourceId: hero.uid });
            }
          }
        },
        onExpire: (z, c) => {
          c.vfx.spawnRing(z.position, 0.4, 3.6, 0xc084fc, 0.42, './assets/vfx/soraka/e_ring.webp');
          for (const e of c.getEnemyUnits(hero.team)) {
            if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(z.position) <= z.radius + e.radius) {
              c.dealDamage(hero, e, initDmg * 1.15, 'magic', { skillTag: 'soraka_e2' });
              e.addStatus({ id: 'soraka_e_root', type: 'root', duration: 1.5, value: 1, sourceId: hero.uid });
              c.vfx.spawnPopup(e.position, '星界禁锢!', 'status');
            }
          }
        },
      });
      return true;
    }

    case 'R': {
      hero.cooldowns.R = hero.getSkillCooldown('R');
      ctx.playSfx('summoner_heal');
      ctx.playSfx('skill_ult');
      const baseHeal = 225 + ap * 0.65 + (hero.skillRanks.R - 1) * 115;
      const allies = ctx.getAlliedHeroes(hero.team);
      for (const ally of allies) {
        const lowBonus = ally.hp / Math.max(1, ally.maxHp) < 0.4 ? 1.5 : 1.0;
        const healAmt = Math.round(baseHeal * lowBonus);
        ally.heal(healAmt);
        ctx.vfx.spawnGroundDecal(ally.position, 3.6, 0xfde047, 0.9, './assets/vfx/soraka/e_rune.webp', { spinSpeed: 1.6 });
        ctx.vfx.spawnRing(ally.position, 0.5, 3.8, 0xfde047, 0.58, './assets/vfx/soraka/e_ring.webp');
        ctx.vfx.spawnBurst(ally.position, 0x4ade80, 18, 6.5, './assets/vfx/soraka/q_star.webp');
        ctx.vfx.spawnPopup(ally.position, `+${healAmt} 祈愿!`, 'heal');
      }
      ctx.announce(`${hero.name} 施放全图【祈愿】！全队 ${allies.length} 人瞬间恢复巨额生命`, hero.team);
      return true;
    }
  }
}
