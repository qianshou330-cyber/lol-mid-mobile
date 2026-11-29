import * as THREE from 'three';
import type { CastPayload } from '../../types/combat';
import type { HeroEntity } from '../../gameplay/HeroEntity';
import { isStructureKind, type CombatContext } from '../../gameplay/CombatContext';
import { clampCastPoint, findBestEnemyInDirection, isInsideCone, normalizeDir } from './execHelpers';

/* =========================================================================
 * ADC EXECUTORS: Jinx, Ashe, Caitlyn, Miss Fortune, Lucian
 * ========================================================================= */

export function execJinx(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ad = hero.getAttackDamage();
  switch (payload.slot) {
    case 'Q': {
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      if (hero.getBuff('jinx_rocket') > 0) {
        hero.setBuff('jinx_rocket', 0);
        ctx.vfx.spawnPopup(hero.position, '切回机枪!', 'status');
      } else {
        hero.setBuff('jinx_rocket', 6.5);
        ctx.vfx.spawnRing(hero.position, 0.3, 2.5, 0xec4899, 0.36, './assets/vfx/jinx/q_ring.webp');
        ctx.vfx.spawnPopup(hero.position, '鱼骨头火箭炮!', 'status');
      }
      ctx.playSfx('skill_impact');
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      ctx.playSfx('skill_laser');
      hero.animator?.playClipOnce(hero.getBuff('jinx_rocket') > 0 ? 'r_spell2' : 'spell2', 0.42, 1.2);
      ctx.vfx.spawnBeam(hero.position, dir.x, dir.z, 13.8, 0.34, 0x38bdf8, 0.24, './assets/vfx/jinx/w_zap.webp');
      const dmg = 65 + ad * 1.45 + (hero.skillRanks.W - 1) * 38;
      ctx.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 1.0, 0)),
        dirX: dir.x,
        dirZ: dir.z,
        speed: 31,
        maxRange: 13.8,
        radius: 0.78,
        color: 0x38bdf8,
        kind: 'linear',
        maxHits: 1,
        shape: 'bolt',
        scale: 1.45,
        vfxTex: './assets/vfx/jinx/w_zap.webp',
        onHit: (v) => {
          ctx.dealDamage(hero, v, dmg, 'physical', { skillTag: 'jinx_w' });
          v.addStatus({ id: 'jinx_w_slow', type: 'slow', duration: 2.0, value: 0.45, sourceId: hero.uid });
          ctx.vfx.spawnBurst(v.position, 0x38bdf8, 12, 5.5, './assets/vfx/jinx/w_zap.webp');
          ctx.vfx.spawnDirectionalHitSparks(v.position, dir.x, dir.z, 0x38bdf8, true);
        },
      });
      return true;
    }

    case 'E': {
      hero.cooldowns.E = hero.getSkillCooldown('E');
      const center = clampCastPoint(hero.position, payload.targetX, payload.targetZ, 8.8, ctx, 0.8);
      ctx.playSfx('skill_impact');
      const perpX = -dir.z;
      const perpZ = dir.x;
      const dmg = 80 + hero.getAbilityPower() * 0.8 + (hero.skillRanks.E - 1) * 35;
      for (const off of [-1.45, 0, 1.45]) {
        const p = new THREE.Vector3(center.x + perpX * off, 0, center.z + perpZ * off);
        ctx.clampToArena(p, 0.6);
        ctx.spawnPersistentZone({
          owner: hero,
          tag: 'jinx_e_chomper',
          position: p,
          radius: 1.25,
          duration: 4.8,
          color: 0xf97316,
          style: 'trap',
          vfxTex: './assets/vfx/jinx/e_trap.webp',
          trapRadius: 1.35,
          trapArmedDelay: 0.45,
          onTrapTrigger: (z, victim, c) => {
            c.dealDamage(hero, victim, dmg, 'magic', { skillTag: 'jinx_e' });
            victim.addStatus({ id: 'jinx_e_root', type: 'root', duration: 1.5, value: 1, sourceId: hero.uid });
            c.vfx.spawnRing(z.position, 0.3, 2.4, 0xf97316, 0.36, './assets/vfx/jinx/e_trap.webp');
            c.vfx.spawnBurst(z.position, 0xf97316, 16, 6.5);
            c.vfx.spawnPopup(victim.position, '手雷禁锢!', 'status');
          },
        });
      }
      return true;
    }

    case 'R': {
      hero.cooldowns.R = hero.getSkillCooldown('R');
      hero.animator?.playClipOnce(hero.getBuff('jinx_rocket') > 0 ? 'r_spell4' : 'spell4', 0.5, 1.15);
      ctx.playSfx('skill_ult');
      ctx.vfx.spawnPopup(hero.position, '超究极死神飞弹!', 'status');
      ctx.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 1.15, 0)),
        dirX: dir.x,
        dirZ: dir.z,
        speed: 30,
        maxRange: 36,
        radius: 1.25,
        color: 0xec4899,
        kind: 'linear',
        maxHits: 1,
        ignoreMinions: true,
        shape: 'bolt',
        scale: 2.3,
        vfxTex: './assets/vfx/jinx/r_rocket.webp',
        onHit: (v) => {
          ctx.playSfx('skill_impact');
          ctx.vfx.spawnRing(v.position, 0.7, 5.4, 0xec4899, 0.55, './assets/vfx/jinx/r_rocket.webp');
          ctx.vfx.spawnBurst(v.position, 0xf472b6, 28, 9.5, './assets/vfx/jinx/q_ring.webp');
          ctx.vfx.spawnDirectionalHitSparks(v.position, dir.x, dir.z, 0xec4899, true);
          ctx.triggerCameraShake?.(0.26, 0.18);
          for (const e of ctx.getEnemyUnits(hero.team)) {
            if (!e.alive || isStructureKind(e.kind)) continue;
            if (e.position.distanceTo(v.position) <= 5.0 + e.radius) {
              const missingHp = Math.max(0, e.maxHp - e.hp);
              const base = 210 + ad * 1.35 + (hero.skillRanks.R - 1) * 105 + missingHp * 0.26;
              ctx.dealDamage(hero, e, e.uid === v.uid ? base : base * 0.75, 'physical', { skillTag: 'R' });
            }
          }
        },
      });
      return true;
    }
  }
}

export function execAshe(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ad = hero.getAttackDamage();
  switch (payload.slot) {
    case 'Q': {
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      hero.setBuff('ashe_q', 5.0);
      ctx.playSfx('skill_wind');
      ctx.vfx.spawnRing(hero.position, 0.3, 2.5, 0x7dd3fc, 0.38, './assets/vfx/ashe/q_star.webp');
      ctx.vfx.spawnPopup(hero.position, '射手专注!', 'status');
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      ctx.playSfx('attack_ranged');
      const dmg = 55 + ad * 1.05 + (hero.skillRanks.W - 1) * 26;
      const baseYaw = Math.atan2(dir.x, dir.z);
      const hitSet = new Set<string>();
      for (let i = -3; i <= 3; i++) {
        const yaw = baseYaw + i * 0.11;
        ctx.spawnProjectile({
          team: hero.team,
          owner: hero,
          origin: hero.position.clone().add(new THREE.Vector3(0, 1.0, 0)),
          dirX: Math.sin(yaw),
          dirZ: Math.cos(yaw),
          speed: 28,
          maxRange: 11.4,
          radius: 0.55,
          color: 0x38bdf8,
          kind: 'linear',
          maxHits: 1,
          shape: 'bolt',
          vfxTex: './assets/vfx/ashe/arrow.webp',
          onHit: (v) => {
            if (hitSet.has(v.uid)) return;
            hitSet.add(v.uid);
            ctx.dealDamage(hero, v, dmg, 'physical', { skillTag: 'ashe_w' });
            v.addStatus({ id: 'ashe_frost', type: 'slow', duration: 2.0, value: 0.28, sourceId: hero.uid });
          },
        });
      }
      return true;
    }

    case 'E': {
      hero.cooldowns.E = hero.getSkillCooldown('E');
      ctx.playSfx('skill_wind');
      const target = clampCastPoint(hero.position, payload.targetX, payload.targetZ, 24.0, ctx, 0.5);
      // Reveal vision at midpoint & destination for 5.5s!
      const mid = hero.position.clone().lerp(target, 0.5);
      ctx.revealVisionArea(hero.team, mid, 12, 4.0);
      ctx.revealVisionArea(hero.team, target, 16, 5.5);
      ctx.vfx.spawnBeam(hero.position, dir.x, dir.z, hero.position.distanceTo(target), 1.4, 0xbae6fd, 0.55, './assets/vfx/ashe/r_trail.webp');
      ctx.vfx.spawnRing(target, 0.6, 7.5, 0xbae6fd, 0.9, './assets/vfx/ashe/q_star.webp');
      ctx.vfx.spawnPopup(hero.position, '鹰击照亮迷雾!', 'status');
      return true;
    }

    case 'R': {
      hero.cooldowns.R = hero.getSkillCooldown('R');
      ctx.playSfx('skill_ult');
      const start = hero.position.clone();
      const dmg = 190 + hero.getAbilityPower() * 0.9 + ad * 0.65 + (hero.skillRanks.R - 1) * 105;
      ctx.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 1.1, 0)),
        dirX: dir.x,
        dirZ: dir.z,
        speed: 27,
        maxRange: 38,
        radius: 1.2,
        color: 0x0ea5e9,
        kind: 'linear',
        maxHits: 1,
        ignoreMinions: true,
        shape: 'bolt',
        scale: 2.2,
        vfxTex: './assets/vfx/ashe/r_ice.webp',
        onHit: (v) => {
          const dist = v.position.distanceTo(start);
          const stunDur = Math.min(2.8, 1.1 + dist * 0.085);
          ctx.playSfx('skill_impact');
          ctx.dealDamage(hero, v, dmg, 'magic', { skillTag: 'R' });
          v.addStatus({ id: 'ashe_r_stun', type: 'stun', duration: stunDur, value: 1, sourceId: hero.uid });
          ctx.vfx.spawnRing(v.position, 0.6, 4.4, 0x38bdf8, 0.52, './assets/vfx/ashe/r_ice.webp');
          ctx.vfx.spawnBurst(v.position, 0x7dd3fc, 22, 8, './assets/vfx/ashe/q_star.webp');
          ctx.vfx.spawnDirectionalHitSparks(v.position, dir.x, dir.z, 0x38bdf8, true);
          ctx.triggerCameraShake?.(0.24, 0.18);
          ctx.vfx.spawnPopup(v.position, `水晶箭晕眩 ${stunDur.toFixed(1)}s!`, 'status');
        },
      });
      return true;
    }
  }
}

export function execCaitlyn(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ad = hero.getAttackDamage();
  switch (payload.slot) {
    case 'Q': {
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      ctx.playSfx('skill_laser');
      const baseDmg = 70 + ad * 1.35 + (hero.skillRanks.Q - 1) * 38;
      ctx.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 1.0, 0)),
        dirX: dir.x,
        dirZ: dir.z,
        speed: 31,
        maxRange: 12.4,
        radius: 0.95,
        color: 0xa78bfa,
        kind: 'linear',
        maxHits: 8,
        shape: 'bolt',
        scale: 1.6,
        vfxTex: './assets/vfx/caitlyn/q_shot.webp',
        onHit: (v, idx) => {
          ctx.dealDamage(hero, v, idx === 0 ? baseDmg : baseDmg * 0.68, 'physical', { skillTag: 'caitlyn_q' });
          ctx.vfx.spawnBurst(v.position, 0xa78bfa, 8, 5, './assets/vfx/caitlyn/q_shot.webp');
        },
      });
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      const pos = clampCastPoint(hero.position, payload.targetX, payload.targetZ, 8.4, ctx, 0.6);
      ctx.playSfx('skill_impact');
      ctx.spawnPersistentZone({
        owner: hero,
        tag: 'cait_trap',
        position: pos,
        radius: 1.4,
        duration: 14.0,
        color: 0xf59e0b,
        style: 'trap',
        vfxTex: './assets/vfx/caitlyn/w_trap.webp',
        trapRadius: 1.5,
        trapArmedDelay: 0.45,
        onTrapTrigger: (z, victim, c) => {
          victim.addStatus({ id: 'cait_w_root', type: 'root', duration: 1.5, value: 1, sourceId: hero.uid });
          hero.setBuff('cait_headshot', 4.5);
          c.vfx.spawnRing(z.position, 0.3, 2.4, 0xf59e0b, 0.38, './assets/vfx/caitlyn/w_ring.webp');
          c.vfx.spawnPopup(victim.position, '踩夹禁锢 · 爆头就绪!', 'status');
        },
      });
      return true;
    }

    case 'E': {
      hero.cooldowns.E = hero.getSkillCooldown('E');
      ctx.playSfx('skill_dash');
      // Recoil backward!
      const backDest = clampCastPoint(
        hero.position,
        hero.position.x - dir.x * 4.4,
        hero.position.z - dir.z * 4.4,
        4.6,
        ctx,
        hero.radius,
      );
      hero.startDash(backDest, 24);
      const dmg = 70 + hero.getAbilityPower() * 0.7 + (hero.skillRanks.E - 1) * 30;
      ctx.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 1.0, 0)),
        dirX: dir.x,
        dirZ: dir.z,
        speed: 26,
        maxRange: 8.6,
        radius: 0.9,
        color: 0xc084fc,
        kind: 'linear',
        maxHits: 1,
        shape: 'bolt',
        vfxTex: './assets/vfx/caitlyn/q_shot.webp',
        onHit: (v) => {
          ctx.dealDamage(hero, v, dmg, 'magic', { skillTag: 'caitlyn_e' });
          v.addStatus({ id: 'cait_e_slow', type: 'slow', duration: 1.2, value: 0.45, sourceId: hero.uid });
          hero.setBuff('cait_headshot', 4.5);
          ctx.vfx.spawnPopup(v.position, '绳网减速 · 爆头!', 'status');
        },
      });
      return true;
    }

    case 'R': {
      const preferredTarget =
        payload.targetUnit &&
        payload.targetUnit.alive &&
        payload.targetUnit.kind === 'hero' &&
        payload.targetUnit.team !== hero.team &&
        payload.targetUnit.position.distanceTo(hero.position) <= 20.5 + payload.targetUnit.radius
          ? payload.targetUnit
          : findBestEnemyInDirection(hero, ctx, dir.x, dir.z, 20.0, true, false);
      const target = preferredTarget;
      if (!target || target.kind !== 'hero') return false;
      hero.cooldowns.R = hero.getSkillCooldown('R');
      ctx.playSfx('skill_ult');
      const d = normalizeDir(target.position.x - hero.position.x, target.position.z - hero.position.z, hero.facingYaw);
      hero.facingYaw = Math.atan2(d.x, d.z);
      ctx.vfx.spawnGroundDecal(target.position, 2.8, 0xef4444, 0.85, './assets/vfx/caitlyn/r_lock.webp', { spinSpeed: 2.2 });
      ctx.vfx.spawnDynamicTether(hero, target, 0xef4444, 0.22, 0.65, './assets/vfx/caitlyn/q_shot.webp');
      ctx.vfx.spawnPopup(target.position, '红线狙击锁定!', 'status');
      const dmg = 265 + ad * 1.85 + (hero.skillRanks.R - 1) * 140;
      ctx.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 1.1, 0)),
        dirX: d.x,
        dirZ: d.z,
        speed: 36,
        maxRange: 25,
        radius: 0.85,
        color: 0xef4444,
        kind: 'homing',
        target,
        interceptableByEnemyHeroes: true,
        shape: 'bolt',
        scale: 1.9,
        vfxTex: './assets/vfx/caitlyn/q_shot.webp',
        onHit: (v) => {
          ctx.playSfx('skill_impact');
          ctx.dealDamage(hero, v, dmg, 'physical', { skillTag: 'R' });
          ctx.vfx.spawnBurst(v.position, 0xef4444, 20, 8, './assets/vfx/caitlyn/r_lock.webp');
          ctx.vfx.spawnDirectionalHitSparks(v.position, d.x, d.z, 0xef4444, true);
          ctx.triggerCameraShake?.(0.24, 0.18);
        },
      });
      return true;
    }
  }
}

export function execMissFortune(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ad = hero.getAttackDamage();
  switch (payload.slot) {
    case 'Q': {
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      ctx.playSfx('attack_ranged');
      const dmg = 65 + ad * 1.1 + (hero.skillRanks.Q - 1) * 32;
      ctx.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 1.0, 0)),
        dirX: dir.x,
        dirZ: dir.z,
        speed: 29,
        maxRange: 9.0,
        radius: 0.8,
        color: 0xf97316,
        kind: 'linear',
        maxHits: 1,
        shape: 'bolt',
        vfxTex: './assets/vfx/miss_fortune/w_blast.webp',
        onHit: (v) => {
          ctx.dealDamage(hero, v, dmg, 'physical', { skillTag: 'mf_q1' });
          // Bounce behind first target for guaranteed 160% crit!
          const behind = ctx
            .getEnemyUnits(hero.team)
            .filter(
              (u) =>
                u.alive &&
                u.uid !== v.uid &&
                !isStructureKind(u.kind) &&
                isInsideCone(v.position, dir.x, dir.z, u.position, 6.2, Math.PI * 0.28, u.radius),
            )
            .sort((a, b) => (a.kind === 'hero' ? 0 : 1) - (b.kind === 'hero' ? 0 : 1) || a.position.distanceTo(v.position) - b.position.distanceTo(v.position))[0];
          if (behind) {
            ctx.dealDamage(hero, behind, Math.round(dmg * 1.6), 'physical', { skillTag: 'Q' });
            ctx.vfx.spawnBurst(behind.position, 0xfacc15, 14, 6, './assets/vfx/miss_fortune/w_blast.webp');
            ctx.vfx.spawnPopup(behind.position, '弹射暴击!', 'status');
          }
        },
      });
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      hero.setBuff('mf_w', 4.5);
      hero.addStatus({ id: 'mf_w_ms', type: 'haste', duration: 4.5, value: 0.4 });
      ctx.playSfx('skill_wind');
      ctx.vfx.spawnRing(hero.position, 0.3, 2.5, 0xfacc15, 0.38, './assets/vfx/miss_fortune/w_blast.webp');
      return true;
    }

    case 'E': {
      hero.cooldowns.E = hero.getSkillCooldown('E');
      const pos = clampCastPoint(hero.position, payload.targetX, payload.targetZ, 10.5, ctx, 0.6);
      ctx.playSfx('skill_fire');
      const tickDmg = 28 + hero.getAbilityPower() * 0.26 + (hero.skillRanks.E - 1) * 12;
      ctx.spawnPersistentZone({
        owner: hero,
        tag: 'mf_e_rain',
        position: pos,
        radius: 3.9,
        duration: 2.4,
        color: 0xfb7185,
        style: 'ring',
        vfxTex: './assets/vfx/miss_fortune/e_zone.webp',
        tickInterval: 0.45,
        onTick: (z, c) => {
          if (c.isNearCamera(z.position, 40)) {
            c.vfx.spawnRing(z.position, 0.6, 3.8, 0xfb7185, 0.34, './assets/vfx/miss_fortune/e_ring.webp');
            c.vfx.spawnBurst(z.position, 0xfb7185, 6, 4.5);
          }
          for (const e of c.getEnemyUnits(hero.team)) {
            if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(z.position) <= z.radius + e.radius) {
              c.dealDamage(hero, e, tickDmg, 'magic', { skillTag: 'mf_e', suppressPopup: true });
              e.addStatus({ id: 'mf_e_slow', type: 'slow', duration: 0.7, value: 0.45, sourceId: hero.uid });
            }
          }
        },
      });
      return true;
    }

    case 'R': {
      hero.cooldowns.R = hero.getSkillCooldown('R');
      hero.facingYaw = Math.atan2(dir.x, dir.z);
      ctx.playSfx('skill_ult');
      ctx.vfx.spawnPopup(hero.position, '弹幕时间!', 'status');
      const waveDmg = 48 + ad * 0.62 + (hero.skillRanks.R - 1) * 24;
      ctx.startChannel({
        owner: hero,
        tag: 'mf_r_barrage',
        duration: 2.4,
        tickInterval: 0.3,
        allowMove: false,
        onTick: (_e, _p, c) => {
          c.playSfx('attack_ranged');
          c.vfx.spawnConeFlash(hero.position, dir.x, dir.z, 13.0, Math.PI * 0.36, 0xef4444, 0.26, './assets/vfx/miss_fortune/r_cone.webp');
          for (const e of c.getEnemyUnits(hero.team)) {
            if (!e.alive || isStructureKind(e.kind)) continue;
            if (isInsideCone(hero.position, dir.x, dir.z, e.position, 13.0, Math.PI * 0.19, e.radius)) {
              c.dealDamage(hero, e, waveDmg, 'physical', { skillTag: 'R' });
            }
          }
        },
      });
      return true;
    }
  }
}

export function execLucian(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ad = hero.getAttackDamage();
  // Every Lucian spell primes Lightslinger double-shot!
  const primeLightslinger = () => hero.setBuff('lucian_passive', 4.0);
  switch (payload.slot) {
    case 'Q': {
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      primeLightslinger();
      ctx.playSfx('skill_laser');
      const dmg = 85 + ad * 1.05 + (hero.skillRanks.Q - 1) * 35;
      ctx.vfx.spawnBeam(hero.position, dir.x, dir.z, 10.0, 1.25, 0xe0f2fe, 0.34, './assets/vfx/lucian/q_beam.webp');
      for (const e of ctx.getEnemyUnits(hero.team)) {
        if (!e.alive || isStructureKind(e.kind)) continue;
        const rx = e.position.x - hero.position.x;
        const rz = e.position.z - hero.position.z;
        const proj = rx * dir.x + rz * dir.z;
        const perp = Math.abs(rx * -dir.z + rz * dir.x);
        if (proj >= 0 && proj <= 10.2 + e.radius && perp <= 1.25 + e.radius) {
          ctx.dealDamage(hero, e, dmg, 'physical', { skillTag: 'lucian_q' });
          ctx.vfx.spawnBurst(e.position, 0xe0f2fe, 8, 4.5, './assets/vfx/lucian/q_ring.webp');
        }
      }
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      primeLightslinger();
      ctx.playSfx('skill_laser');
      const dmg = 70 + hero.getAbilityPower() * 0.8 + (hero.skillRanks.W - 1) * 32;
      ctx.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 1.0, 0)),
        dirX: dir.x,
        dirZ: dir.z,
        speed: 27,
        maxRange: 10.4,
        radius: 0.9,
        color: 0x38bdf8,
        kind: 'linear',
        maxHits: 1,
        shape: 'orb',
        vfxTex: './assets/vfx/lucian/w_star.webp',
        onHit: (v) => {
          ctx.vfx.spawnGroundDecal(v.position, 3.2, 0x38bdf8, 0.65, './assets/vfx/lucian/w_star.webp');
          ctx.vfx.spawnRing(v.position, 0.4, 3.2, 0x38bdf8, 0.36, './assets/vfx/lucian/q_ring.webp');
          for (const e of ctx.getEnemyUnits(hero.team)) {
            if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(v.position) <= 3.1 + e.radius) {
              ctx.dealDamage(hero, e, dmg, 'magic', { skillTag: 'lucian_w' });
              e.marks.lucian_w = { remaining: 5.0, sourceId: hero.uid };
            }
          }
        },
      });
      return true;
    }

    case 'E': {
      hero.cooldowns.E = hero.getSkillCooldown('E');
      primeLightslinger();
      hero.attackCooldown = 0;
      ctx.playSfx('skill_dash');
      const dest = clampCastPoint(
        hero.position,
        hero.position.x + dir.x * 5.0,
        hero.position.z + dir.z * 5.0,
        5.2,
        ctx,
        hero.radius,
      );
      ctx.vfx.spawnRing(hero.position, 0.3, 2.0, 0x7dd3fc, 0.3, './assets/vfx/lucian/e_dash.webp');
      hero.startDash(dest, 28);
      return true;
    }

    case 'R': {
      hero.cooldowns.R = hero.getSkillCooldown('R');
      primeLightslinger();
      hero.setBuff('lucian_r_cull', 2.5);
      ctx.playSfx('skill_ult');
      ctx.vfx.spawnPopup(hero.position, '圣枪洗礼!', 'status');
      const shotDmg = 40 + ad * 0.38 + (hero.skillRanks.R - 1) * 18;
      ctx.startChannel({
        owner: hero,
        tag: 'lucian_r_culling',
        duration: 2.5,
        tickInterval: 0.2,
        allowMove: true,
        onTick: (_e, _p, c) => {
          c.spawnProjectile({
            team: hero.team,
            owner: hero,
            origin: hero.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.4, 1.0, (Math.random() - 0.5) * 0.4)),
            dirX: dir.x,
            dirZ: dir.z,
            speed: 33,
            maxRange: 13.5,
            radius: 0.65,
            color: 0xf8fafc,
            kind: 'linear',
            maxHits: 1,
            shape: 'bolt',
            vfxTex: './assets/vfx/lucian/q_beam.webp',
            onHit: (v) => {
              c.dealDamage(hero, v, v.kind === 'minion' ? shotDmg * 1.5 : shotDmg, 'physical', {
                skillTag: 'R',
                suppressPopup: false,
              });
            },
          });
        },
        onEnd: () => {
          hero.setBuff('lucian_r_cull', 0);
        },
      });
      return true;
    }
  }
}
