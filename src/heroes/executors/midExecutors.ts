import * as THREE from 'three';
import type { CastPayload } from '../../types/combat';
import type { HeroEntity } from '../../gameplay/HeroEntity';
import { isStructureKind, type CombatContext } from '../../gameplay/CombatContext';
import { clampCastPoint, findBestEnemyInDirection, isInsideCone, normalizeDir, pointToSegmentDist } from './execHelpers';

/* =========================================================================
 * MID LANE EXECUTORS: Ahri, Akali, Katarina, Fizz
 * ========================================================================= */

export function execAhri(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ap = hero.getAbilityPower();
  const procPassive = () => {
    const n = hero.getCounter('ahri_hits') + 1;
    if (n >= 3) {
      hero.setCounter('ahri_hits', 0);
      const healAmt = Math.round(35 + hero.level * 7 + ap * 0.2);
      hero.heal(healAmt);
      if (ctx.isNearCamera(hero.position, 36)) ctx.vfx.spawnPopup(hero.position, `+${healAmt}`, 'heal');
    } else {
      hero.setCounter('ahri_hits', n);
    }
  };

  switch (payload.slot) {
    case 'Q': {
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      ctx.playSfx('skill_laser');
      const outDmg = 65 + ap * 0.55 + (hero.skillRanks.Q - 1) * 32;
      const returnDmg = 65 + ap * 0.55 + (hero.skillRanks.Q - 1) * 32;
      ctx.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 1.0, 0)),
        dirX: dir.x,
        dirZ: dir.z,
        speed: 25,
        maxRange: 10.6,
        radius: 0.9,
        color: 0x38bdf8,
        kind: 'boomerang',
        maxHits: 12,
        shape: 'orb',
        scale: 1.5,
        vfxTex: './assets/vfx/ahri/orb.webp',
        onHit: (v) => {
          const isReturn = v.marks.ahri_q_out !== undefined;
          if (!isReturn) {
            v.marks.ahri_q_out = { remaining: 1.2, sourceId: hero.uid };
            ctx.dealDamage(hero, v, outDmg, 'magic', { skillTag: 'ahri_q_out' });
          } else {
            delete v.marks.ahri_q_out;
            ctx.dealDamage(hero, v, returnDmg, 'true', { skillTag: 'ahri_q_true' });
          }
          procPassive();
          ctx.vfx.spawnBurst(v.position, isReturn ? 0xf8fafc : 0x38bdf8, 8, 4.8, './assets/vfx/ahri/blastring.webp');
        },
      });
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      hero.addStatus({ id: 'ahri_w_ms', type: 'haste', duration: 1.8, value: 0.4 });
      ctx.playSfx('skill_fire');
      ctx.vfx.spawnRing(hero.position, 0.3, 2.4, 0x7dd3fc, 0.34, './assets/vfx/ahri/r_aura.webp');
      const targets = ctx
        .getEnemyUnits(hero.team)
        .filter((u) => u.alive && !isStructureKind(u.kind) && !u.isUntargetable() && u.position.distanceTo(hero.position) <= 8.2)
        .sort((a, b) => (a.kind === 'hero' ? 0 : 1) - (b.kind === 'hero' ? 0 : 1) || a.position.distanceTo(hero.position) - b.position.distanceTo(hero.position));

      const boltDmg = 45 + ap * 0.34 + (hero.skillRanks.W - 1) * 18;
      for (let i = 0; i < 3; i++) {
        const tgt = targets[i % Math.max(1, targets.length)];
        if (!tgt) break;
        const d = normalizeDir(tgt.position.x - hero.position.x, tgt.position.z - hero.position.z, hero.facingYaw);
        ctx.spawnProjectile({
          team: hero.team,
          owner: hero,
          origin: hero.position.clone().add(new THREE.Vector3((i - 1) * 0.65, 1.15, 0)),
          dirX: d.x,
          dirZ: d.z,
          speed: 24,
          maxRange: 10,
          radius: 0.55,
          color: 0x38bdf8,
          kind: 'homing',
          target: tgt,
          shape: 'orb',
          scale: 0.9,
          vfxTex: './assets/vfx/ahri/orb.webp',
          onHit: (v) => {
            ctx.dealDamage(hero, v, i === 0 ? boltDmg : boltDmg * 0.65, 'magic', { skillTag: 'ahri_w' });
            procPassive();
          },
        });
      }
      return true;
    }

    case 'E': {
      hero.cooldowns.E = hero.getSkillCooldown('E');
      ctx.playSfx('skill_laser');
      const dmg = 75 + ap * 0.65 + (hero.skillRanks.E - 1) * 32;
      ctx.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 1.0, 0)),
        dirX: dir.x,
        dirZ: dir.z,
        speed: 25,
        maxRange: 10.4,
        radius: 0.85,
        color: 0xf472b6,
        kind: 'linear',
        maxHits: 1,
        shape: 'orb',
        scale: 1.35,
        vfxTex: './assets/vfx/ahri/e_charm.webp',
        onHit: (v) => {
          ctx.dealDamage(hero, v, dmg, 'magic', { skillTag: 'ahri_e' });
          v.addStatus({ id: 'ahri_charm', type: 'charm', duration: 1.45, value: 1, sourceId: hero.uid });
          ctx.vfx.spawnRing(v.position, 0.3, 2.5, 0xf472b6, 0.45, './assets/vfx/ahri/blastring.webp');
          ctx.vfx.spawnDirectionalHitSparks(v.position, dir.x, dir.z, 0xf472b6, true);
          ctx.vfx.spawnPopup(v.position, '魅惑!', 'status');
          procPassive();
        },
      });
      return true;
    }

    case 'R': {
      const chargesLeft = hero.recasts.R ? hero.getCounter('ahri_r_charges') : 3;
      const nextCharges = chargesLeft - 1;
      if (nextCharges > 0) {
        hero.setCounter('ahri_r_charges', nextCharges);
        hero.recasts.R = { label: `灵魄(${nextCharges})`, remaining: 9.0, tag: 'ahri_r' };
        hero.cooldowns.R = 0.6;
      } else {
        hero.setCounter('ahri_r_charges', 0);
        delete hero.recasts.R;
        hero.cooldowns.R = hero.getSkillCooldown('R');
      }
      ctx.playSfx('skill_dash');
      const dest = clampCastPoint(
        hero.position,
        hero.position.x + dir.x * 6.2,
        hero.position.z + dir.z * 6.2,
        6.4,
        ctx,
        hero.radius,
      );
      const boltDmg = 72 + ap * 0.42 + (hero.skillRanks.R - 1) * 32;
      hero.startDash(dest, 28, () => {
        ctx.vfx.spawnRing(hero.position, 0.3, 2.8, 0x60a5fa, 0.38, './assets/vfx/ahri/r_aura.webp');
        const nearby = ctx
          .getEnemyUnits(hero.team)
          .filter((u) => u.alive && !isStructureKind(u.kind) && !u.isUntargetable() && u.position.distanceTo(hero.position) <= 8.5)
          .sort((a, b) => (a.kind === 'hero' ? 0 : 1) - (b.kind === 'hero' ? 0 : 1) || a.position.distanceTo(hero.position) - b.position.distanceTo(hero.position))
          .slice(0, 3);
        for (const tgt of nearby) {
          const d = normalizeDir(tgt.position.x - hero.position.x, tgt.position.z - hero.position.z, hero.facingYaw);
          ctx.spawnProjectile({
            team: hero.team,
            owner: hero,
            origin: hero.position.clone().add(new THREE.Vector3(0, 1.1, 0)),
            dirX: d.x,
            dirZ: d.z,
            speed: 26,
            maxRange: 10.5,
            radius: 0.6,
            color: 0x60a5fa,
            kind: 'homing',
            target: tgt,
            shape: 'orb',
            vfxTex: './assets/vfx/ahri/orb.webp',
            onHit: (v) => {
              ctx.dealDamage(hero, v, boltDmg, 'magic', { skillTag: 'R' });
              procPassive();
            },
          });
        }
      });
      return true;
    }
  }
}

export function execAkali(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ap = hero.getAbilityPower();
  const ad = hero.getAttackDamage();
  switch (payload.slot) {
    case 'Q': {
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      ctx.playSfx('skill_slash');
      const range = 6.3;
      const halfAngle = Math.PI * 0.24;
      const dmg = 65 + ap * 0.62 + ad * 0.45 + (hero.skillRanks.Q - 1) * 28;
      ctx.vfx.spawnConeFlash(hero.position, dir.x, dir.z, range, halfAngle * 2, 0x34d399, 0.32, './assets/vfx/akali/q_swipe.webp');
      let hitHero = false;
      for (const e of ctx.getEnemyUnits(hero.team)) {
        if (!e.alive || isStructureKind(e.kind)) continue;
        if (isInsideCone(hero.position, dir.x, dir.z, e.position, range, halfAngle, e.radius)) {
          ctx.dealDamage(hero, e, dmg, 'magic', { skillTag: 'akali_q' });
          if (e.position.distanceTo(hero.position) >= range * 0.55) {
            e.addStatus({ id: 'akali_q_slow', type: 'slow', duration: 0.9, value: 0.45, sourceId: hero.uid });
          }
          if (e.kind === 'hero') hitHero = true;
        }
      }
      if (hitHero) {
        hero.setBuff('akali_passive', 4.5);
        hero.addStatus({ id: 'akali_pass_ms', type: 'haste', duration: 1.5, value: 0.3 });
        ctx.vfx.spawnRing(hero.position, 0.4, 3.2, 0x34d399, 0.4, './assets/vfx/akali/p_ring.webp');
      }
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      hero.resource = Math.min(hero.maxResource, hero.resource + 80);
      hero.addStatus({ id: 'akali_w_stealth', type: 'stealth', duration: 1.2, value: 1 });
      hero.addStatus({ id: 'akali_w_ms', type: 'haste', duration: 2.2, value: 0.38 });
      ctx.playSfx('skill_wind');
      ctx.vfx.spawnPopup(hero.position, '霞阵隐身!', 'status');
      ctx.spawnPersistentZone({
        owner: hero,
        tag: 'akali_shroud',
        position: hero.position.clone(),
        radius: 4.4,
        duration: 4.5,
        color: 0x34d399,
        style: 'smoke',
        vfxTex: './assets/vfx/akali/w_smoke.webp',
        tickInterval: 0.35,
        onTick: (z) => {
          if (hero.alive && hero.position.distanceTo(z.position) <= z.radius) {
            hero.addStatus({ id: 'akali_w_stealth', type: 'stealth', duration: 0.55, value: 1 });
            hero.addStatus({ id: 'akali_w_ms', type: 'haste', duration: 0.55, value: 0.32 });
          }
        },
      });
      return true;
    }

    case 'E': {
      if (hero.recasts.E) {
        const markUid = hero.heroStrings.akali_e_target;
        const tgt = ctx.getAllUnits().find((u) => u.uid === markUid && u.alive);
        delete hero.recasts.E;
        hero.cooldowns.E = hero.getSkillCooldown('E');
        if (!tgt) return false;
        ctx.playSfx('skill_dash');
        const dmg = 105 + ap * 0.72 + ad * 0.5 + (hero.skillRanks.E - 1) * 42;
        hero.startDash(tgt.position.clone(), 34, () => {
          if (tgt.alive) {
            ctx.dealDamage(hero, tgt, dmg, 'magic', { skillTag: 'akali_e2' });
            hero.setBuff('akali_passive', 4.5);
            ctx.vfx.spawnBurst(tgt.position, 0x10b981, 14, 6.5, './assets/vfx/akali/e_shuriken.webp');
          }
        });
        return true;
      }

      hero.cooldowns.E = hero.getSkillCooldown('E');
      ctx.playSfx('skill_dash');
      // Backflip opposite to aim while throwing shuriken forward!
      const backDest = clampCastPoint(
        hero.position,
        hero.position.x - dir.x * 3.4,
        hero.position.z - dir.z * 3.4,
        3.5,
        ctx,
        hero.radius,
      );
      hero.startDash(backDest, 22);
      const dmg = 60 + ap * 0.4 + ad * 0.35 + (hero.skillRanks.E - 1) * 24;
      ctx.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 1.0, 0)),
        dirX: dir.x,
        dirZ: dir.z,
        speed: 28,
        maxRange: 9.4,
        radius: 0.8,
        color: 0x10b981,
        kind: 'linear',
        maxHits: 1,
        shape: 'shuriken',
        vfxTex: './assets/vfx/akali/e_shuriken.webp',
        onHit: (v) => {
          ctx.dealDamage(hero, v, dmg, 'magic', { skillTag: 'akali_e1' });
          hero.heroStrings.akali_e_target = v.uid;
          hero.recasts.E = { label: '飞踢', remaining: 3.5, tag: 'akali_e2', targetId: v.uid };
          hero.cooldowns.E = 0.25;
          ctx.vfx.spawnRing(v.position, 0.3, 2.2, 0x10b981, 0.45, './assets/vfx/akali/e_shuriken.webp');
          ctx.vfx.spawnPopup(v.position, '隼舞标记!', 'status');
        },
      });
      return true;
    }

    case 'R': {
      if (hero.recasts.R) {
        delete hero.recasts.R;
        hero.cooldowns.R = hero.getSkillCooldown('R');
        ctx.playSfx('skill_ult');
        const startPos = hero.position.clone();
        const dest = clampCastPoint(
          hero.position,
          hero.position.x + dir.x * 8.0,
          hero.position.z + dir.z * 8.0,
          8.2,
          ctx,
          hero.radius,
        );
        ctx.vfx.spawnBeam(startPos, dir.x, dir.z, 8.0, 1.8, 0x10b981, 0.38, './assets/vfx/akali/q_swipe.webp');
        hero.startDash(dest, 36, () => {
          for (const e of ctx.getEnemyUnits(hero.team)) {
            if (!e.alive || isStructureKind(e.kind)) continue;
            if (pointToSegmentDist(e.position.x, e.position.z, startPos.x, startPos.z, dest.x, dest.z) <= 1.8 + e.radius) {
              const missingRatio = 1 - e.hp / Math.max(1, e.maxHp);
              const execDmg = (120 + ap * 0.65 + (hero.skillRanks.R - 1) * 75) * (1 + missingRatio * 1.4);
              ctx.dealDamage(hero, e, execDmg, 'magic', { skillTag: 'R' });
              ctx.vfx.spawnBurst(e.position, 0x059669, 14, 7, './assets/vfx/akali/p_ring.webp');
            }
          }
        });
        return true;
      }

      hero.recasts.R = { label: '绝杀', remaining: 7.5, tag: 'akali_r2' };
      hero.cooldowns.R = 0.8;
      ctx.playSfx('skill_ult');
      const target = findBestEnemyInDirection(hero, ctx, dir.x, dir.z, 7.6, true, false);
      const dest = target
        ? clampCastPoint(hero.position, target.position.x + dir.x * 2.2, target.position.z + dir.z * 2.2, 8.2, ctx, hero.radius)
        : clampCastPoint(hero.position, hero.position.x + dir.x * 6.5, hero.position.z + dir.z * 6.5, 7.8, ctx, hero.radius);
      const dmg = 110 + ad * 0.5 + ap * 0.45 + (hero.skillRanks.R - 1) * 60;
      hero.startDash(dest, 32, () => {
        if (target && target.alive) {
          ctx.dealDamage(hero, target, dmg, 'magic', { skillTag: 'akali_r1' });
          hero.setBuff('akali_passive', 4.5);
          ctx.vfx.spawnBurst(target.position, 0x34d399, 12, 6, './assets/vfx/akali/q_swipe.webp');
        }
      });
      return true;
    }
  }
}

export function execKatarina(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ap = hero.getAbilityPower();
  const ad = hero.getAttackDamage();
  switch (payload.slot) {
    case 'Q': {
      const target = findBestEnemyInDirection(hero, ctx, dir.x, dir.z, 8.8, true, false);
      if (!target) return false;
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      ctx.playSfx('skill_slash');
      const d = normalizeDir(target.position.x - hero.position.x, target.position.z - hero.position.z, hero.facingYaw);
      const dmg = 80 + ap * 0.5 + (hero.skillRanks.Q - 1) * 32;
      ctx.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 1.0, 0)),
        dirX: d.x,
        dirZ: d.z,
        speed: 27,
        maxRange: 10.5,
        radius: 0.7,
        color: 0xf43f5e,
        kind: 'homing',
        target,
        shape: 'shuriken',
        vfxTex: './assets/vfx/katarina/dagger_slash.webp',
        onHit: (v) => {
          ctx.dealDamage(hero, v, dmg, 'magic', { skillTag: 'katarina_q' });
          ctx.vfx.spawnGroundDecal(v.position, 2.2, 0xf43f5e, 0.7, './assets/vfx/katarina/q_crack.webp');
          ctx.vfx.spawnBurst(v.position, 0xf43f5e, 10, 5.5, './assets/vfx/katarina/dagger_slash.webp');
          // Bounce to up to 2 nearby enemies!
          const bounces = ctx
            .getEnemyUnits(hero.team)
            .filter((u) => u.alive && u.uid !== v.uid && !isStructureKind(u.kind) && u.position.distanceTo(v.position) <= 5.5)
            .slice(0, 2);
          for (const b of bounces) {
            ctx.dealDamage(hero, b, dmg * 0.85, 'magic', { skillTag: 'katarina_q_bounce' });
            ctx.vfx.spawnRing(b.position, 0.25, 1.8, 0xfb7185, 0.28, './assets/vfx/katarina/dagger_slash.webp');
          }
        },
      });
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      hero.addStatus({ id: 'kata_w_ms', type: 'haste', duration: 1.5, value: 0.5 });
      hero.setBuff('kata_w_dagger', 0.9);
      hero.animator?.playClipOnce('spell2_throw', 0.36, 1.25);
      ctx.playSfx('skill_wind');
      ctx.vfx.spawnGroundDecal(hero.position, 3.4, 0xfb7185, 0.9, './assets/vfx/katarina/q_crack.webp', { spinSpeed: 2.6 });
      ctx.vfx.spawnRing(hero.position, 0.3, 3.6, 0xfb7185, 0.9, './assets/vfx/katarina/e_ring.webp');
      return true;
    }

    case 'E': {
      hero.cooldowns.E = hero.getSkillCooldown('E');
      const target = findBestEnemyInDirection(hero, ctx, dir.x, dir.z, 8.8, true, false);
      const dest = target
        ? target.position.clone().add(new THREE.Vector3(-dir.x * 1.1, 0, -dir.z * 1.1))
        : clampCastPoint(hero.position, payload.targetX, payload.targetZ, 8.6, ctx, hero.radius);
      ctx.clampToArena(dest, hero.radius);
      ctx.playSfx('skill_dash');
      ctx.vfx.spawnBurst(hero.position, 0xe11d48, 8, 4.5, './assets/vfx/katarina/e_ring.webp');
      hero.position.copy(dest);
      hero.root.position.set(dest.x, 0, dest.z);
      hero.attackCooldown = 0;
      const dmg = 65 + ap * 0.45 + ad * 0.55 + (hero.skillRanks.E - 1) * 28;
      ctx.vfx.spawnRing(hero.position, 0.3, 3.0, 0xe11d48, 0.32, './assets/vfx/katarina/e_ring.webp');
      if (target && target.alive) {
        ctx.dealDamage(hero, target, dmg, 'magic', { skillTag: 'katarina_e' });
      }
      return true;
    }

    case 'R': {
      hero.cooldowns.R = hero.getSkillCooldown('R');
      ctx.playSfx('skill_ult');
      ctx.vfx.spawnPopup(hero.position, '死亡莲华!', 'status');
      const tickDmg = 46 + ap * 0.28 + ad * 0.24 + (hero.skillRanks.R - 1) * 22;
      hero.setBuff('kata_r_spin', 2.5);
      hero.animator?.setSpinning(true);
      ctx.startChannel({
        owner: hero,
        tag: 'katarina_r_lotus',
        duration: 2.5,
        tickInterval: 0.25,
        allowMove: true, // Authentic Wild Rift mobile Death Lotus!
        onTick: (_el, _pr, c) => {
          if (c.isNearCamera(hero.position, 40)) {
            c.vfx.spawnRing(hero.position, 1.0, 6.5, 0xf43f5e, 0.24, './assets/vfx/katarina/r_ring.webp');
          }
          const targets = c
            .getEnemyUnits(hero.team)
            .filter((u) => u.alive && !isStructureKind(u.kind) && !u.isUntargetable() && u.position.distanceTo(hero.position) <= 6.7 + u.radius)
            .sort((a, b) => (a.kind === 'hero' ? 0 : 1) - (b.kind === 'hero' ? 0 : 1) || a.position.distanceTo(hero.position) - b.position.distanceTo(hero.position))
            .slice(0, 3);
          for (const t of targets) {
            c.dealDamage(hero, t, tickDmg, 'magic', { skillTag: 'R' });
            t.addStatus({ id: 'kata_r_gw', type: 'grievous_wounds', duration: 2.5, value: 0.4, sourceId: hero.uid });
          }
        },
        onEnd: () => {
          hero.setBuff('kata_r_spin', 0);
          hero.animator?.setSpinning(false);
        },
      });
      return true;
    }
  }
}

export function execFizz(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ap = hero.getAbilityPower();
  const ad = hero.getAttackDamage();
  switch (payload.slot) {
    case 'Q': {
      const target = findBestEnemyInDirection(hero, ctx, dir.x, dir.z, 7.2, true, false);
      if (!target) return false;
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      ctx.playSfx('skill_dash');
      const d = normalizeDir(target.position.x - hero.position.x, target.position.z - hero.position.z, hero.facingYaw);
      const dest = clampCastPoint(
        hero.position,
        hero.position.x + d.x * 6.5,
        hero.position.z + d.z * 6.5,
        6.8,
        ctx,
        hero.radius,
      );
      const dmg = 55 + ad * 0.85 + ap * 0.55 + (hero.skillRanks.Q - 1) * 28;
      ctx.vfx.spawnBeam(hero.position, d.x, d.z, 6.5, 1.3, 0x38bdf8, 0.3, './assets/vfx/fizz/e_waves.webp');
      hero.startDash(dest, 28, () => {
        if (target.alive) {
          ctx.dealDamage(hero, target, dmg, 'magic', { skillTag: 'fizz_q' });
          ctx.vfx.spawnBurst(target.position, 0x38bdf8, 12, 5.5, './assets/vfx/fizz/blast_ring.webp');
        }
      });
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      hero.attackCooldown = 0;
      hero.setBuff('fizz_w', 4.5);
      ctx.playSfx('skill_slash');
      ctx.vfx.spawnRing(hero.position, 0.3, 2.2, 0x0284c7, 0.32, './assets/vfx/fizz/e_ring.webp');
      return true;
    }

    case 'E': {
      hero.cooldowns.E = hero.getSkillCooldown('E');
      ctx.playSfx('skill_dash');
      hero.addStatus({ id: 'fizz_e_untarget', type: 'untargetable', duration: 0.85, value: 1 });
      hero.setBuff('fizz_e_air', 0.85);
      hero.animator?.playClipOnce('spell3a', 0.48, 1.15);
      const dest = clampCastPoint(hero.position, payload.targetX, payload.targetZ, 6.2, ctx, hero.radius);
      ctx.vfx.spawnRing(dest, 0.4, 3.8, 0x38bdf8, 0.85, './assets/vfx/fizz/e_ring.webp');
      ctx.vfx.spawnPopup(hero.position, '古灵精怪!', 'status');
      hero.startDash(dest, 11);
      return true;
    }

    case 'R': {
      hero.cooldowns.R = hero.getSkillCooldown('R');
      ctx.playSfx('skill_ult');
      const startPos = hero.position.clone();
      ctx.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 0.85, 0)),
        dirX: dir.x,
        dirZ: dir.z,
        speed: 24,
        maxRange: 13.5,
        radius: 1.05,
        color: 0x2563eb,
        kind: 'linear',
        maxHits: 1,
        ignoreMinions: true,
        shape: 'orb',
        scale: 1.5,
        vfxTex: './assets/vfx/fizz/r_waterwave.webp',
        onHit: (v) => {
          const travel = v.position.distanceTo(startPos);
          const distScale = 1 + Math.min(0.65, travel / 16);
          const dmg = Math.round((185 + ap * 0.95 + (hero.skillRanks.R - 1) * 95) * distScale);
          v.addStatus({ id: 'fizz_r_slow', type: 'slow', duration: 1.25, value: 0.45, sourceId: hero.uid });
          ctx.vfx.spawnPopup(v.position, '巨鲨锁定!', 'status');
          // Shark erupts after 1.15s delay!
          ctx.spawnPersistentZone({
            owner: hero,
            tag: 'fizz_r_shark',
            position: v.position.clone(),
            radius: 3.9,
            duration: 1.15,
            color: 0x0ea5e9,
            style: 'ring',
            vfxTex: './assets/vfx/fizz/r_waterwave.webp',
            tickInterval: 0.35,
            onTick: (z) => {
              if (v.alive) {
                z.position.copy(v.position);
                z.mesh.position.set(v.position.x, 0.08, v.position.z);
              }
            },
            onExpire: (z, c) => {
              c.playSfx('skill_impact');
              c.vfx.spawnRing(z.position, 0.6, 4.4, 0x2563eb, 0.48, './assets/vfx/fizz/blast_ring.webp');
              c.vfx.spawnBurst(z.position, 0x38bdf8, 24, 8.5, './assets/vfx/fizz/e_waves.webp');
              for (const e of c.getEnemyUnits(hero.team)) {
                if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(z.position) <= z.radius + e.radius) {
                  c.dealDamage(hero, e, dmg, 'magic', { skillTag: 'R' });
                  e.addStatus({ id: 'fizz_r_ku', type: 'knockup', duration: 1.25, value: 1, sourceId: hero.uid });
                }
              }
            },
          });
        },
      });
      return true;
    }
  }
}
