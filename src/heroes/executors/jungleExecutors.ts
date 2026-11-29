import * as THREE from 'three';
import type { CastPayload } from '../../types/combat';
import type { HeroEntity } from '../../gameplay/HeroEntity';
import { isStructureKind, type CombatContext } from '../../gameplay/CombatContext';
import { clampCastPoint, findBestEnemyInDirection, isInsideCone, normalizeDir, pointToSegmentDist } from './execHelpers';

/* =========================================================================
 * JUNGLE EXECUTORS: Master Yi, Vi, Amumu, Kha'Zix, Xin Zhao, Jarvan IV
 * ========================================================================= */

export function execMasterYi(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ad = hero.getAttackDamage();
  switch (payload.slot) {
    case 'Q': {
      const mainTarget = findBestEnemyInDirection(hero, ctx, dir.x, dir.z, 8.6, true, false);
      if (!mainTarget) return false;
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      ctx.playSfx('skill_slash');
      hero.addStatus({ id: 'yi_q_untarget', type: 'untargetable', duration: 0.55, value: 1 });
      const hits = [
        mainTarget,
        ...ctx
          .getEnemyUnits(hero.team)
          .filter((u) => u.alive && u.uid !== mainTarget.uid && !isStructureKind(u.kind) && u.position.distanceTo(mainTarget.position) <= 6.2)
          .slice(0, 3),
      ];
      const dmg = 85 + ad * 0.95 + (hero.skillRanks.Q - 1) * 35;
      let idx = 0;
      ctx.startChannel({
        owner: hero,
        tag: 'yi_q_alpha',
        duration: 0.52,
        tickInterval: 0.13,
        allowMove: false,
        uninterruptible: true,
        onTick: (_e, _p, c) => {
          const tgt = hits[idx % hits.length];
          idx++;
          if (tgt && tgt.alive) {
            c.dealDamage(hero, tgt, idx <= hits.length ? dmg : dmg * 0.25, 'physical', { skillTag: 'yi_q' });
            c.vfx.spawnBurst(tgt.position, 0xfde047, 10, 6, './assets/vfx/master_yi/q_slash.webp');
            c.vfx.spawnRing(tgt.position, 0.3, 2.2, 0xfacc15, 0.26, './assets/vfx/master_yi/q_slash.webp');
          }
        },
        onEnd: (_ok, c) => {
          hero.removeStatusesByType('untargetable');
          if (mainTarget.alive) {
            const land = mainTarget.position.clone().add(new THREE.Vector3(-dir.x * 1.2, 0, -dir.z * 1.2));
            c.clampToArena(land, hero.radius);
            hero.position.copy(land);
            hero.root.position.set(land.x, 0, land.z);
          }
        },
      });
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      hero.setBuff('yi_w_channel', 2.2);
      hero.addStatus({ id: 'yi_w_dr', type: 'damageReduction', duration: 2.2, value: 0.55 });
      ctx.playSfx('skill_shield');
      ctx.vfx.spawnGroundDecal(hero.position, 2.6, 0x4ade80, 2.2, './assets/vfx/master_yi/w_heal.webp', { spinSpeed: 1.8 });
      ctx.vfx.spawnRing(hero.position, 0.4, 2.8, 0x4ade80, 0.55, './assets/vfx/master_yi/w_heal.webp');
      ctx.vfx.spawnPopup(hero.position, '冥想回血!', 'heal');
      return true;
    }

    case 'E': {
      hero.cooldowns.E = hero.getSkillCooldown('E');
      hero.setBuff('yi_e_true', 5.0);
      ctx.playSfx('skill_slash');
      ctx.vfx.spawnRing(hero.position, 0.3, 2.2, 0xf97316, 0.35, './assets/vfx/master_yi/e_beam.webp');
      ctx.vfx.spawnPopup(hero.position, '无极真伤!', 'status');
      return true;
    }

    case 'R': {
      hero.cooldowns.R = hero.getSkillCooldown('R');
      hero.setBuff('yi_r', 7.0);
      hero.removeStatusesByType('slow');
      hero.addStatus({ id: 'yi_r_haste', type: 'haste', duration: 7.0, value: 0.38 });
      ctx.playSfx('skill_ult');
      ctx.vfx.spawnRing(hero.position, 0.5, 4.2, 0xfacc15, 0.52, './assets/vfx/master_yi/r_ring.webp');
      ctx.vfx.spawnPopup(hero.position, '高原血统!', 'status');
      return true;
    }
  }
}

export function execVi(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ad = hero.getAttackDamage();
  const grantPassiveShield = () => {
    if (hero.getBuff('vi_passive_cd') <= 0) {
      hero.setBuff('vi_passive_cd', 9.0);
      hero.addShield(Math.round(hero.maxHp * 0.12), 3.5, 'vi_blast_shield');
    }
  };
  switch (payload.slot) {
    case 'Q': {
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      ctx.playSfx('skill_dash');
      hero.animator?.playClipOnce('spell1', 0.48, 1.2);
      const start = hero.position.clone();
      const dest = clampCastPoint(hero.position, hero.position.x + dir.x * 8.4, hero.position.z + dir.z * 8.4, 8.6, ctx, hero.radius);
      const dmg = 105 + ad * 1.15 + (hero.skillRanks.Q - 1) * 42;
      ctx.vfx.spawnBeam(start, dir.x, dir.z, 8.2, 1.5, 0xec4899, 0.34, './assets/vfx/vi/q_shockwave.webp');
      const hitNonHeroIds = new Set<string>();
      let stoppedOnChamp = false;

      hero.startDash(
        dest,
        30,
        () => {
          if (stoppedOnChamp) return;
          for (const e of ctx.getEnemyUnits(hero.team)) {
            if (!e.alive || isStructureKind(e.kind) || e.isUntargetable() || hitNonHeroIds.has(e.uid)) continue;
            if (e.position.distanceTo(hero.position) <= 1.65 + e.radius) {
              ctx.dealDamage(hero, e, dmg, 'physical', { skillTag: 'vi_q' });
              e.addStatus({ id: 'vi_q_ku', type: 'knockup', duration: 0.75, value: 1, sourceId: hero.uid });
              grantPassiveShield();
              ctx.vfx.spawnBurst(e.position, 0xec4899, 12, 6, './assets/vfx/vi/q_shockwave.webp');
              ctx.vfx.spawnDirectionalHitSparks(e.position, dir.x, dir.z, 0xec4899, e.kind === 'hero');
            }
          }
        },
        (pos) => {
          // Punch through minions/monsters and stop immediately on first enemy champion!
          for (const e of ctx.getEnemyUnits(hero.team)) {
            if (!e.alive || isStructureKind(e.kind) || e.isUntargetable()) continue;
            const d = e.position.distanceTo(pos);
            if (e.kind === 'hero') {
              if (d <= 1.45 + e.radius) {
                stoppedOnChamp = true;
                ctx.playSfx('skill_impact');
                ctx.dealDamage(hero, e, dmg, 'physical', { skillTag: 'vi_q' });
                e.addStatus({ id: 'vi_q_ku', type: 'knockup', duration: 0.85, value: 1, sourceId: hero.uid });
                grantPassiveShield();
                ctx.vfx.spawnBurst(e.position, 0xec4899, 16, 7.2, './assets/vfx/vi/q_shockwave.webp');
                ctx.vfx.spawnDirectionalHitSparks(e.position, dir.x, dir.z, 0xec4899, true);
                ctx.vfx.spawnPopup(e.position, '强能冲拳!', 'status');
                ctx.triggerCameraShake?.(0.24, 0.16);
                return true;
              }
            } else if (!hitNonHeroIds.has(e.uid) && d <= 1.55 + e.radius) {
              hitNonHeroIds.add(e.uid);
              ctx.dealDamage(hero, e, dmg * 0.75, 'physical', { skillTag: 'vi_q' });
              e.addStatus({ id: 'vi_q_ku', type: 'knockup', duration: 0.55, value: 1, sourceId: hero.uid });
              ctx.vfx.spawnBurst(e.position, 0xec4899, 8, 5, './assets/vfx/vi/q_shockwave.webp');
            }
          }
          return false;
        },
      );
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      hero.addShield(Math.round(90 + hero.maxHp * 0.11 + (hero.skillRanks.W - 1) * 35), 3.5, 'vi_w_shield');
      hero.addStatus({ id: 'vi_w_ms', type: 'haste', duration: 3.0, value: 0.35 });
      hero.setBuff('vi_w_as', 4.0);
      ctx.playSfx('skill_shield');
      ctx.vfx.spawnRing(hero.position, 0.4, 2.8, 0x38bdf8, 0.38, './assets/vfx/vi/p_shield.webp');
      return true;
    }

    case 'E': {
      hero.cooldowns.E = hero.getSkillCooldown('E');
      hero.attackCooldown = 0;
      ctx.playSfx('skill_impact');
      const dmg = 70 + ad * 1.05 + (hero.skillRanks.E - 1) * 30;
      ctx.vfx.spawnConeFlash(hero.position, dir.x, dir.z, 5.8, Math.PI * 0.4, 0xf472b6, 0.34, './assets/vfx/vi/q_shockwave.webp');
      for (const e of ctx.getEnemyUnits(hero.team)) {
        if (!e.alive || isStructureKind(e.kind)) continue;
        if (isInsideCone(hero.position, dir.x, dir.z, e.position, 5.8, Math.PI * 0.22, e.radius)) {
          ctx.dealDamage(hero, e, dmg, 'physical', { skillTag: 'vi_e' });
          grantPassiveShield();
        }
      }
      return true;
    }

    case 'R': {
      const target = findBestEnemyInDirection(hero, ctx, dir.x, dir.z, 10.6, true, false);
      if (!target || target.kind !== 'hero') return false;
      hero.cooldowns.R = hero.getSkillCooldown('R');
      ctx.playSfx('skill_ult');
      hero.addStatus({ id: 'vi_r_dr', type: 'damageReduction', duration: 1.0, value: 0.45 });
      hero.setBuff('vi_r_dash', 1.2);
      const dmg = 185 + ad * 1.15 + (hero.skillRanks.R - 1) * 95;
      ctx.vfx.spawnPopup(target.position, '天霸锁头!', 'status');
      hero.startDash(target.position.clone(), 30, () => {
        hero.setBuff('vi_r_dash', 0);
        if (!target.alive) return;
        hero.animator?.playClipOnce('spell4_hit', 0.75, 1.15);
        ctx.playSfx('skill_impact');
        ctx.dealDamage(hero, target, dmg, 'physical', { skillTag: 'R' });
        target.addStatus({ id: 'vi_r_ku', type: 'knockup', duration: 1.35, value: 1, sourceId: hero.uid });
        grantPassiveShield();
        ctx.vfx.spawnGroundDecal(target.position, 4.2, 0xf43f5e, 1.15, './assets/vfx/vi/r_crack.webp');
        ctx.vfx.spawnRing(target.position, 0.5, 4.0, 0xf43f5e, 0.48, './assets/vfx/vi/w_shred.webp');
        ctx.vfx.spawnBurst(target.position, 0xec4899, 22, 8, './assets/vfx/vi/q_shockwave.webp');
        ctx.vfx.spawnDirectionalHitSparks(target.position, dir.x, dir.z, 0xf43f5e, true);
        ctx.triggerCameraShake?.(0.28, 0.22);
      });
      return true;
    }
  }
}

export function execAmumu(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ap = hero.getAbilityPower();
  switch (payload.slot) {
    case 'Q': {
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      ctx.playSfx('skill_dash');
      const dmg = 85 + ap * 0.72 + (hero.skillRanks.Q - 1) * 35;
      ctx.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 0.9, 0)),
        dirX: dir.x,
        dirZ: dir.z,
        speed: 27,
        maxRange: 11.4,
        radius: 0.85,
        color: 0x4ade80,
        kind: 'linear',
        maxHits: 1,
        shape: 'bolt',
        scale: 1.4,
        vfxTex: './assets/vfx/amumu/q_bandage.webp',
        tether: {
          color: 0x4ade80,
          width: 0.36,
          texPath: './assets/vfx/amumu/q_bandage.webp',
          holdOnHitSec: 0.45,
        },
        onHit: (v) => {
          ctx.playSfx('skill_impact');
          ctx.dealDamage(hero, v, dmg, 'magic', { skillTag: 'amumu_q' });
          v.addStatus({ id: 'amumu_q_stun', type: 'stun', duration: 1.1, value: 1, sourceId: hero.uid });
          v.marks.amumu_curse = { remaining: 3.5, sourceId: hero.uid };
          const pullTo = v.position.clone().add(new THREE.Vector3(-dir.x * 1.1, 0, -dir.z * 1.1));
          ctx.clampToArena(pullTo, hero.radius);
          ctx.vfx.spawnDynamicTether(hero, v, 0x4ade80, 0.4, 0.48, './assets/vfx/amumu/q_bandage.webp');
          ctx.vfx.spawnDirectionalHitSparks(v.position, dir.x, dir.z, 0x4ade80, true);
          ctx.triggerCameraShake?.(0.16, 0.12);
          hero.startDash(pullTo, 34);
          ctx.vfx.spawnBurst(v.position, 0x4ade80, 14, 6, './assets/vfx/amumu/q_bandage.webp');
        },
      });
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      ctx.playSfx('skill_wind');
      ctx.startChannel({
        owner: hero,
        tag: 'amumu_w_despair',
        duration: 5.0,
        tickInterval: 0.55,
        allowMove: true,
        uninterruptible: true,
        onTick: (_e, _p, c) => {
          if (c.isNearCamera(hero.position, 38)) {
            c.vfx.spawnRing(hero.position, 0.6, 4.5, 0x38bdf8, 0.35, './assets/vfx/amumu/w_ring.webp');
          }
          for (const e of c.getEnemyUnits(hero.team)) {
            if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(hero.position) <= 4.6 + e.radius) {
              const dmg = Math.round(16 + e.maxHp * 0.02 + ap * 0.1 + (hero.skillRanks.W - 1) * 8);
              c.dealDamage(hero, e, dmg, 'magic', { skillTag: 'amumu_w', suppressPopup: true });
            }
          }
        },
      });
      return true;
    }

    case 'E': {
      hero.cooldowns.E = hero.getSkillCooldown('E');
      hero.addStatus({ id: 'amumu_e_dr', type: 'damageReduction', duration: 2.5, value: 0.2 });
      ctx.playSfx('skill_impact');
      const dmg = 75 + ap * 0.55 + (hero.skillRanks.E - 1) * 32;
      ctx.vfx.spawnRing(hero.position, 0.4, 4.4, 0x22c55e, 0.36, './assets/vfx/amumu/w_ring.webp');
      for (const e of ctx.getEnemyUnits(hero.team)) {
        if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(hero.position) <= 4.4 + e.radius) {
          ctx.dealDamage(hero, e, dmg, 'magic', { skillTag: 'amumu_e' });
        }
      }
      return true;
    }

    case 'R': {
      hero.cooldowns.R = hero.getSkillCooldown('R');
      ctx.playSfx('skill_ult');
      const dmg = 175 + ap * 0.85 + (hero.skillRanks.R - 1) * 90;
      ctx.vfx.spawnGroundDecal(hero.position, 6.6, 0xfacc15, 1.4, './assets/vfx/amumu/r_ringfire.webp', { spinSpeed: 1.4 });
      ctx.vfx.spawnRing(hero.position, 0.8, 6.8, 0x4ade80, 0.62, './assets/vfx/amumu/r_twirl.webp');
      ctx.vfx.spawnBurst(hero.position, 0x4ade80, 26, 9, './assets/vfx/amumu/r_ringfire.webp');
      ctx.triggerCameraShake?.(0.24, 0.18);
      let hit = 0;
      for (const e of ctx.getEnemyUnits(hero.team)) {
        if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(hero.position) <= 6.6 + e.radius) {
          ctx.dealDamage(hero, e, dmg, 'magic', { skillTag: 'R' });
          e.addStatus({ id: 'amumu_r_stun', type: 'stun', duration: 1.65, value: 1, sourceId: hero.uid });
          e.marks.amumu_curse = { remaining: 4.5, sourceId: hero.uid };
          if (e.kind === 'hero') hit++;
        }
      }
      ctx.vfx.spawnPopup(hero.position, hit > 0 ? `木乃伊之咒 ×${hit}!` : '木乃伊之咒!', 'status');
      return true;
    }
  }
}

export function execKhazix(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ad = hero.getAttackDamage();
  switch (payload.slot) {
    case 'Q': {
      const target = findBestEnemyInDirection(hero, ctx, dir.x, dir.z, 4.6, true, false);
      if (!target) return false;
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      // Check Isolation: no allied unit of target within 4.8 units!
      const isolated = !ctx
        .getAllUnits()
        .some(
          (u) =>
            u.alive &&
            u.uid !== target.uid &&
            u.team === target.team &&
            !isStructureKind(u.kind) &&
            u.position.distanceTo(target.position) <= 4.8,
        );
      let dmg = 78 + ad * 1.05 + (hero.skillRanks.Q - 1) * 32;
      if (isolated) {
        dmg *= 1.75;
        hero.cooldowns.Q *= 0.6;
      }
      ctx.playSfx('skill_slash');
      ctx.dealDamage(hero, target, dmg, 'physical', { skillTag: isolated ? 'khazix_q_iso' : 'khazix_q' });
      ctx.vfx.spawnSlashArc(hero.position, dir.x, dir.z, 3.2, isolated ? 0xc084fc : 0x9333ea, 0.28, './assets/vfx/khazix/q_slash.webp');
      ctx.vfx.spawnBurst(target.position, isolated ? 0xc084fc : 0x9333ea, isolated ? 18 : 10, 6.5, './assets/vfx/khazix/q_slash.webp');
      if (isolated) {
        ctx.vfx.spawnRing(target.position, 0.4, 2.6, 0xc084fc, 0.48, './assets/vfx/khazix/q_iso.webp');
        ctx.vfx.spawnPopup(target.position, '孤立无援!', 'status');
      }
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      ctx.playSfx('skill_wind');
      const dmg = 70 + ad * 0.85 + (hero.skillRanks.W - 1) * 30;
      const baseYaw = Math.atan2(dir.x, dir.z);
      for (const offset of [-0.22, 0, 0.22]) {
        const yaw = baseYaw + offset;
        ctx.spawnProjectile({
          team: hero.team,
          owner: hero,
          origin: hero.position.clone().add(new THREE.Vector3(0, 0.95, 0)),
          dirX: Math.sin(yaw),
          dirZ: Math.cos(yaw),
          speed: 25,
          maxRange: 9.8,
          radius: 0.7,
          color: 0xc084fc,
          kind: 'linear',
          maxHits: 1,
          shape: 'bolt',
          vfxTex: './assets/vfx/khazix/q_slash.webp',
          onHit: (v) => {
            ctx.dealDamage(hero, v, dmg, 'physical', { skillTag: 'khazix_w' });
            v.addStatus({ id: 'khazix_w_slow', type: 'slow', duration: 1.8, value: 0.45, sourceId: hero.uid });
            if (v.position.distanceTo(hero.position) <= 4.5) {
              const healAmt = Math.round(55 + hero.level * 10);
              hero.heal(healAmt);
              ctx.vfx.spawnPopup(hero.position, `+${healAmt}`, 'heal');
            }
          },
        });
      }
      return true;
    }

    case 'E': {
      hero.cooldowns.E = hero.getSkillCooldown('E');
      ctx.playSfx('skill_dash');
      const dest = clampCastPoint(hero.position, payload.targetX, payload.targetZ, 9.5, ctx, hero.radius);
      const dmg = 85 + ad * 0.65 + (hero.skillRanks.E - 1) * 32;
      hero.startDash(dest, 28, () => {
        ctx.vfx.spawnRing(hero.position, 0.4, 3.4, 0x9333ea, 0.38, './assets/vfx/khazix/e_leap.webp');
        for (const e of ctx.getEnemyUnits(hero.team)) {
          if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(hero.position) <= 3.1 + e.radius) {
            ctx.dealDamage(hero, e, dmg, 'physical', { skillTag: 'khazix_e' });
          }
        }
      });
      return true;
    }

    case 'R': {
      const charges = hero.recasts.R ? hero.getCounter('khazix_r_charges') : 2;
      if (charges > 1) {
        hero.setCounter('khazix_r_charges', 1);
        hero.recasts.R = { label: '二次隐身', remaining: 9.0, tag: 'khazix_r2' };
        hero.cooldowns.R = 1.6;
      } else {
        hero.setCounter('khazix_r_charges', 0);
        delete hero.recasts.R;
        hero.cooldowns.R = hero.getSkillCooldown('R');
      }
      hero.addStatus({ id: 'khazix_r_stealth', type: 'stealth', duration: 1.45, value: 1 });
      hero.addStatus({ id: 'khazix_r_ms', type: 'haste', duration: 1.6, value: 0.45 });
      hero.setBuff('khazix_passive', 5.0);
      ctx.playSfx('skill_wind');
      ctx.vfx.spawnRing(hero.position, 0.3, 2.8, 0x7e22ce, 0.42, './assets/vfx/khazix/p_ring.webp');
      ctx.vfx.spawnBurst(hero.position, 0x7e22ce, 16, 6, './assets/vfx/khazix/q_slash.webp');
      ctx.vfx.spawnPopup(hero.position, '虚空隐身!', 'status');
      return true;
    }
  }
}

export function execXinZhao(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ad = hero.getAttackDamage();
  switch (payload.slot) {
    case 'Q': {
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      hero.attackCooldown = 0;
      hero.setBuff('xin_q_buff', 5.5);
      hero.setCounter('xin_q_hits', 3);
      ctx.playSfx('skill_slash');
      ctx.vfx.spawnRing(hero.position, 0.3, 2.2, 0x60a5fa, 0.34, './assets/vfx/xin_zhao/q_glow.webp');
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      ctx.playSfx('skill_slash');
      const slashDmg = 45 + ad * 0.5 + (hero.skillRanks.W - 1) * 18;
      const thrustDmg = 85 + ad * 0.95 + (hero.skillRanks.W - 1) * 35;
      ctx.vfx.spawnConeFlash(hero.position, dir.x, dir.z, 4.6, Math.PI * 0.5, 0x60a5fa, 0.28, './assets/vfx/xin_zhao/w_wave.webp');
      ctx.vfx.spawnBeam(hero.position, dir.x, dir.z, 9.6, 1.35, 0x38bdf8, 0.36, './assets/vfx/xin_zhao/w_wave.webp');
      for (const e of ctx.getEnemyUnits(hero.team)) {
        if (!e.alive || isStructureKind(e.kind)) continue;
        if (isInsideCone(hero.position, dir.x, dir.z, e.position, 4.6, Math.PI * 0.28, e.radius)) {
          ctx.dealDamage(hero, e, slashDmg, 'physical', { skillTag: 'xin_w1' });
        }
        const rx = e.position.x - hero.position.x;
        const rz = e.position.z - hero.position.z;
        const proj = rx * dir.x + rz * dir.z;
        const perp = Math.abs(rx * -dir.z + rz * dir.x);
        if (proj >= 0 && proj <= 9.8 + e.radius && perp <= 1.25 + e.radius) {
          ctx.dealDamage(hero, e, thrustDmg, 'physical', { skillTag: 'xin_w2' });
          e.addStatus({ id: 'xin_w_slow', type: 'slow', duration: 1.5, value: 0.45, sourceId: hero.uid });
        }
      }
      return true;
    }

    case 'E': {
      const target = findBestEnemyInDirection(hero, ctx, dir.x, dir.z, 8.6, true, false);
      if (!target) return false;
      hero.cooldowns.E = hero.getSkillCooldown('E');
      hero.setBuff('xin_e_as', 4.5);
      ctx.playSfx('skill_dash');
      const dmg = 65 + hero.getAbilityPower() * 0.6 + (hero.skillRanks.E - 1) * 28;
      const dest = target.position.clone().add(new THREE.Vector3(-dir.x * 1.15, 0, -dir.z * 1.15));
      ctx.clampToArena(dest, hero.radius);
      hero.startDash(dest, 32, () => {
        ctx.vfx.spawnGroundDecal(hero.position, 3.2, 0xfacc15, 0.75, './assets/vfx/xin_zhao/e_crack.webp');
        ctx.vfx.spawnRing(hero.position, 0.4, 3.2, 0xfacc15, 0.35, './assets/vfx/xin_zhao/q_glow.webp');
        for (const e of ctx.getEnemyUnits(hero.team)) {
          if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(hero.position) <= 3.2 + e.radius) {
            ctx.dealDamage(hero, e, dmg, 'magic', { skillTag: 'xin_e' });
            e.addStatus({ id: 'xin_e_slow', type: 'slow', duration: 0.8, value: 0.3, sourceId: hero.uid });
          }
        }
      });
      return true;
    }

    case 'R': {
      hero.cooldowns.R = hero.getSkillCooldown('R');
      hero.addStatus({ id: 'xin_r_guard', type: 'damageReduction', duration: 4.0, value: 0.45 });
      ctx.playSfx('skill_ult');
      ctx.vfx.spawnGroundDecal(hero.position, 5.6, 0x93c5fd, 1.4, './assets/vfx/xin_zhao/r_ring.webp', { spinSpeed: 1.2 });
      ctx.vfx.spawnRing(hero.position, 0.6, 5.8, 0x93c5fd, 0.55, './assets/vfx/xin_zhao/r_ring.webp');
      ctx.vfx.spawnPopup(hero.position, '新月护卫!', 'status');
      for (const e of ctx.getEnemyUnits(hero.team)) {
        if (!e.alive || isStructureKind(e.kind)) continue;
        const dist = e.position.distanceTo(hero.position);
        if (dist <= 5.6 + e.radius) {
          const dmg = 115 + ad * 0.9 + Math.round(e.hp * 0.12) + (hero.skillRanks.R - 1) * 65;
          ctx.dealDamage(hero, e, dmg, 'physical', { skillTag: 'R' });
          const push = normalizeDir(e.position.x - hero.position.x, e.position.z - hero.position.z, hero.facingYaw);
          if ('applyKnockback' in e && typeof (e as HeroEntity).applyKnockback === 'function') {
            (e as HeroEntity).applyKnockback(push.x, push.z, 4.8, 22);
          }
        }
      }
      return true;
    }
  }
}

export function execJarvanIV(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ad = hero.getAttackDamage();
  switch (payload.slot) {
    case 'Q': {
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      ctx.playSfx('skill_slash');
      const start = hero.position.clone();
      const end = new THREE.Vector3(start.x + dir.x * 8.6, 0, start.z + dir.z * 8.6);
      ctx.vfx.spawnBeam(start, dir.x, dir.z, 8.6, 1.4, 0xfacc15, 0.34, './assets/vfx/jarvan_iv/w_shield.webp');
      const dmg = 90 + ad * 1.15 + (hero.skillRanks.Q - 1) * 38;

      // Check authentic EQ Flag-and-Drag combo!
      const flags = ctx.getPersistentZones(hero.uid, 'j4_flag');
      const hitFlag = flags.find(
        (z) => pointToSegmentDist(z.position.x, z.position.z, start.x, start.z, end.x, end.z) <= 2.2,
      );

      for (const e of ctx.getEnemyUnits(hero.team)) {
        if (!e.alive || isStructureKind(e.kind)) continue;
        if (pointToSegmentDist(e.position.x, e.position.z, start.x, start.z, end.x, end.z) <= 1.45 + e.radius) {
          ctx.dealDamage(hero, e, dmg, 'physical', { skillTag: 'j4_q' });
        }
      }

      if (hitFlag) {
        ctx.playSfx('skill_dash');
        ctx.vfx.spawnPopup(hero.position, 'EQ 巨龙挑飞!', 'status');
        const flagPos = hitFlag.position.clone();
        ctx.clampToArena(flagPos, hero.radius);
        hero.startDash(flagPos, 32, () => {
          ctx.vfx.spawnRing(flagPos, 0.5, 3.6, 0xf59e0b, 0.42, './assets/vfx/jarvan_iv/r_cracks.webp');
          for (const e of ctx.getEnemyUnits(hero.team)) {
            if (!e.alive || isStructureKind(e.kind)) continue;
            if (pointToSegmentDist(e.position.x, e.position.z, start.x, start.z, flagPos.x, flagPos.z) <= 2.3 + e.radius) {
              e.addStatus({ id: 'j4_eq_ku', type: 'knockup', duration: 1.05, value: 1, sourceId: hero.uid });
            }
          }
        });
      }
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      ctx.playSfx('skill_shield');
      let enemyHeroCount = 0;
      for (const e of ctx.getEnemyUnits(hero.team)) {
        if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(hero.position) <= 5.6 + e.radius) {
          e.addStatus({ id: 'j4_w_slow', type: 'slow', duration: 2.0, value: 0.35, sourceId: hero.uid });
          if (e.kind === 'hero') enemyHeroCount++;
        }
      }
      const shieldAmt = Math.round(95 + (hero.skillRanks.W - 1) * 35 + hero.maxHp * 0.04 * Math.max(1, enemyHeroCount));
      hero.addShield(shieldAmt, 4.0, 'j4_w_shield');
      ctx.vfx.spawnRing(hero.position, 0.5, 5.5, 0xfde047, 0.42, './assets/vfx/jarvan_iv/w_shield.webp');
      return true;
    }

    case 'E': {
      hero.cooldowns.E = hero.getSkillCooldown('E');
      const pos = clampCastPoint(hero.position, payload.targetX, payload.targetZ, 8.8, ctx, 0.6);
      ctx.playSfx('skill_impact');
      const dmg = 75 + hero.getAbilityPower() * 0.75 + (hero.skillRanks.E - 1) * 32;
      ctx.vfx.spawnRing(pos, 0.4, 2.8, 0xf59e0b, 0.38, './assets/vfx/jarvan_iv/r_cracks.webp');
      for (const e of ctx.getEnemyUnits(hero.team)) {
        if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(pos) <= 2.6 + e.radius) {
          ctx.dealDamage(hero, e, dmg, 'magic', { skillTag: 'j4_e' });
        }
      }
      ctx.spawnPersistentZone({
        owner: hero,
        tag: 'j4_flag',
        position: pos,
        radius: 5.0,
        duration: 7.0,
        color: 0xfacc15,
        style: 'banner',
        vfxTex: './assets/vfx/jarvan_iv/w_shield.webp',
        tickInterval: 0.8,
        onTick: (z, c) => {
          for (const ally of c.getAlliedHeroes(hero.team)) {
            if (ally.position.distanceTo(z.position) <= z.radius + 2.5) {
              (ally as HeroEntity).setBuff('j4_e_as', 1.2);
            }
          }
        },
      });
      return true;
    }

    case 'R': {
      const target = findBestEnemyInDirection(hero, ctx, dir.x, dir.z, 8.8, true, false);
      if (!target || target.kind !== 'hero') return false;
      hero.cooldowns.R = hero.getSkillCooldown('R');
      ctx.playSfx('skill_ult');
      const dmg = 215 + ad * 1.45 + (hero.skillRanks.R - 1) * 115;
      const arenaCenter = target.position.clone();
      ctx.clampToArena(arenaCenter, 2.5);
      hero.startDash(arenaCenter, 30, () => {
        ctx.playSfx('skill_impact');
        ctx.vfx.spawnRing(arenaCenter, 0.6, 5.2, 0xd97706, 0.55, './assets/vfx/jarvan_iv/r_cracks.webp');
        ctx.vfx.spawnBurst(arenaCenter, 0xf59e0b, 26, 9, './assets/vfx/jarvan_iv/r_cracks.webp');
        ctx.vfx.spawnPopup(arenaCenter, '天崩地裂!', 'status');
        ctx.triggerCameraShake?.(0.26, 0.2);
        for (const e of ctx.getEnemyUnits(hero.team)) {
          if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(arenaCenter) <= 4.4 + e.radius) {
            ctx.dealDamage(hero, e, dmg, 'physical', { skillTag: 'R' });
          }
        }
        // 3D Stone Crater Wall trapping enemies for 3.5s!
        ctx.spawnPersistentZone({
          owner: hero,
          tag: 'j4_r_cataclysm',
          position: arenaCenter,
          radius: 4.5,
          duration: 3.5,
          color: 0xd97706,
          style: 'stone_ring',
          vfxTex: './assets/vfx/jarvan_iv/r_cracks.webp',
          blocksEnemies: true,
        });
      });
      return true;
    }
  }
}
