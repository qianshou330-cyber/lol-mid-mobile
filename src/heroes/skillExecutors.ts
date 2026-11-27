import * as THREE from 'three';
import { vfxTextureBank } from '../assets/VfxTextureBank';
import type { CastPayload, CombatUnit } from '../types/combat';
import type { HeroEntity } from '../gameplay/HeroEntity';
import { isStructureKind, type CombatContext } from '../gameplay/CombatContext';

function normalizeDir(dx: number, dz: number, fallbackYaw: number): { x: number; z: number } {
  const len = Math.hypot(dx, dz);
  if (len > 0.001) return { x: dx / len, z: dz / len };
  return { x: Math.sin(fallbackYaw), z: Math.cos(fallbackYaw) };
}

function isInsideCone(
  origin: THREE.Vector3,
  dirX: number,
  dirZ: number,
  target: THREE.Vector3,
  range: number,
  halfAngle: number,
  extraRadius = 0,
): boolean {
  const dx = target.x - origin.x;
  const dz = target.z - origin.z;
  const dist = Math.hypot(dx, dz);
  if (dist > range + extraRadius) return false;
  if (dist < 0.4) return true;
  const dot = (dx * dirX + dz * dirZ) / dist;
  return Math.acos(Math.max(-1, Math.min(1, dot))) <= halfAngle;
}

function pointToSegmentDist(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq < 1e-6) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}

function findBestEnemyInDirection(
  hero: HeroEntity,
  ctx: CombatContext,
  dirX: number,
  dirZ: number,
  range: number,
  preferHero = true,
  allowTurret = false,
): CombatUnit | null {
  let best: CombatUnit | null = null;
  let bestScore = -Infinity;
  for (const u of ctx.getEnemyUnits(hero.team)) {
    if (!u.alive || u.isUntargetable() || u.isStealthed()) continue;
    if (isStructureKind(u.kind)) {
      if (!allowTurret || ctx.isStructureInvulnerable(u)) continue;
    }
    const dx = u.position.x - hero.position.x;
    const dz = u.position.z - hero.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist > range + u.radius) continue;
    const align = dist > 0.05 ? (dx * dirX + dz * dirZ) / dist : 1;
    const score = (preferHero && u.kind === 'hero' ? 4 : 0) + align * 3 - dist * 0.25;
    if (score > bestScore) {
      bestScore = score;
      best = u;
    }
  }
  return best;
}

/** Triggers hero auto-attack including all empowered AA passives (Garen Q, Darius W, Vayne Q/W, Riven passive, Lux passive, Ezreal W) */
export function executeAutoAttack(hero: HeroEntity, target: CombatUnit, ctx: CombatContext): void {
  if (!hero.alive || !target.alive || target.isUntargetable()) return;
  hero.cancelRecall();

  const dx = target.position.x - hero.position.x;
  const dz = target.position.z - hero.position.z;
  hero.facingYaw = Math.atan2(dx, dz);
  hero.attackCooldown = 1 / Math.max(0.4, hero.getAttackSpeed());
  hero.animator?.playOnce('attack', Math.min(0.42, hero.attackCooldown * 0.8), 1.35);

  const applyOnHitEffects = (victim: CombatUnit) => {
    if (!victim.alive) return;
    let dmg = hero.getAttackDamage();
    const sfxKey = hero.config.stats.isRanged ? 'attack_ranged' : 'attack_melee';
    ctx.playSfx(sfxKey);

    // Garen Q empowered silence strike
    if (hero.config.id === 'garen' && hero.garenQBuffTimer > 0) {
      hero.garenQBuffTimer = 0;
      dmg += 55 + hero.skillRanks.Q * 25;
      victim.addStatus({ id: 'garen_silence', type: 'silence', duration: 1.5, value: 1 });
      ctx.vfx.spawnPopup(victim.position, '沉默!', 'status');
      ctx.vfx.spawnGroundDecal(victim.position, 2.2, 0xfde047, 0.45, './assets/vfx/garen/q_decal.webp');
      ctx.playSfx('skill_impact');
    }

    // Darius W Crippling Strike
    let isDariusW = false;
    if (hero.config.id === 'darius' && hero.dariusWBuffTimer > 0) {
      hero.dariusWBuffTimer = 0;
      isDariusW = true;
      dmg *= 1.55;
      victim.addStatus({ id: 'darius_w_slow', type: 'slow', duration: 1.25, value: 0.6 });
      ctx.vfx.spawnBurst(victim.position, 0xdc2626, 10, 5, './assets/vfx/darius/blood_splat.webp');
      ctx.playSfx('skill_impact');
    }

    // Riven Runic Blade passive charges
    if (hero.config.id === 'riven' && hero.rivenPassiveCharges > 0) {
      hero.rivenPassiveCharges -= 1;
      dmg += 18 + hero.getAttackDamage() * 0.35;
      ctx.vfx.spawnBurst(victim.position, 0x34d399, 6, 4, './assets/vfx/riven/slash_green.webp');
    }

    // Vayne Q Tumble bonus
    if (hero.config.id === 'vayne' && hero.vayneQBuffTimer > 0) {
      hero.vayneQBuffTimer = 0;
      dmg += hero.getAttackDamage() * (0.55 + hero.skillRanks.Q * 0.08);
      ctx.vfx.spawnBurst(victim.position, 0xe2e8f0, 8, 5, './assets/vfx/vayne/e_glow.webp');
    }

    const res = ctx.dealDamage(hero, victim, dmg, 'physical', { isAutoAttack: true });
    if (isDariusW && res.killed) {
      hero.cooldowns.W *= 0.45;
    }

    // Darius passive bleed
    if (hero.config.id === 'darius') {
      hero.applyDariusBleed(victim);
      ctx.vfx.spawnBurst(victim.position, 0xdc2626, 4, 3.5, './assets/vfx/darius/bleed_drop.webp');
    }

    // Zed Contempt for the Weak (<50% HP bonus magic dmg)
    if (hero.config.id === 'zed' && victim.alive && victim.hp / victim.maxHp < 0.5 && !isStructureKind(victim.kind)) {
      ctx.dealDamage(hero, victim, victim.maxHp * 0.06, 'magic', { skillTag: 'zed_passive' });
    }

    // Vayne W Silver Bolts 3-ring max-HP true damage (requires W learned!)
    if (hero.config.id === 'vayne' && hero.skillRanks.W > 0 && victim.alive && !isStructureKind(victim.kind)) {
      applyVayneSilverBolt(hero, victim, ctx);
    }

    // Detonate Ezreal W Essence Flux
    if (victim.marks.ezreal_w && victim.marks.ezreal_w.sourceId === hero.uid) {
      detonateEzrealW(hero, victim, ctx);
    }

    // Detonate Lux Illumination passive
    if (victim.marks.lux_passive && victim.marks.lux_passive.sourceId === hero.uid) {
      delete victim.marks.lux_passive;
      const bonus = 40 + hero.level * 10 + hero.getAbilityPower() * 0.3;
      ctx.dealDamage(hero, victim, bonus, 'magic', { skillTag: 'lux_passive' });
      ctx.vfx.spawnRing(victim.position, 0.3, 1.9, 0xfef08a, 0.28, './assets/vfx/lux/e_flare.webp');
    }
  };

  if (hero.config.stats.isRanged) {
    const dir = normalizeDir(dx, dz, hero.facingYaw);
    const aaTex =
      hero.config.id === 'ezreal'
        ? './assets/vfx/ezreal/q_trail.webp'
        : hero.config.id === 'annie'
          ? './assets/vfx/annie/q_flames.webp'
          : hero.config.id === 'lux'
            ? './assets/vfx/lux/q_trail.webp'
            : './assets/vfx/vayne/e_glow.webp';
    ctx.spawnProjectile({
      team: hero.team,
      owner: hero,
      origin: hero.position.clone().add(new THREE.Vector3(0, 1.15, 0)),
      dirX: dir.x,
      dirZ: dir.z,
      speed: hero.config.stats.projectileSpeed ?? 23,
      maxRange: hero.getEffectiveAttackRange() + 3,
      radius: 0.4,
      color: hero.config.stats.projectileColor ?? 0xfef08a,
      kind: 'homing',
      target,
      shape: 'bolt',
      scale: 0.9,
      vfxTex: aaTex,
      onHit: (victim) => applyOnHitEffects(victim),
    });
  } else {
    const slashTex =
      hero.config.id === 'garen'
        ? './assets/vfx/garen/aa_slash.webp'
        : hero.config.id === 'riven'
          ? './assets/vfx/riven/q_slash.webp'
          : hero.config.id === 'zed'
            ? './assets/vfx/zed/e_slash.webp'
            : hero.config.id === 'darius'
              ? './assets/vfx/darius/q_spin.webp'
              : './assets/vfx/yasuo/weapon_trail.webp';
    ctx.vfx.spawnSlashArc(
      hero.position,
      Math.sin(hero.facingYaw),
      Math.cos(hero.facingYaw),
      hero.getEffectiveAttackRange() * 0.95,
      hero.config.skills.Q.vfxColor,
      0.22,
      slashTex,
    );
    applyOnHitEffects(target);
  }
}

function applyVayneSilverBolt(vayne: HeroEntity, target: CombatUnit, ctx: CombatContext): void {
  if (target.silverBoltSourceId !== vayne.uid) {
    // Switching targets clears previous target's rings
    for (const u of ctx.getEnemyUnits(vayne.team)) {
      if (u.silverBoltSourceId === vayne.uid && u.uid !== target.uid) {
        u.silverBoltStacks = 0;
        u.silverBoltSourceId = undefined;
      }
    }
    target.silverBoltStacks = 1;
    target.silverBoltSourceId = vayne.uid;
  } else {
    target.silverBoltStacks = (target.silverBoltStacks ?? 0) + 1;
  }

  if ((target.silverBoltStacks ?? 0) >= 3) {
    target.silverBoltStacks = 0;
    const trueDmg = Math.max(55, target.maxHp * (0.095 + (vayne.skillRanks.W - 1) * 0.015));
    ctx.dealDamage(vayne, target, trueDmg, 'true', { skillTag: 'vayne_w' });
    ctx.vfx.spawnRing(target.position, 0.35, 2.7, 0x38bdf8, 0.4, './assets/vfx/vayne/silver_ring.webp');
    ctx.vfx.spawnBurst(target.position, 0xe0f2fe, 14, 6.5, './assets/vfx/common/spark.webp');
    ctx.vfx.spawnPopup(target.position, '圣银三环!', 'status');
    ctx.playSfx('skill_impact');
  } else {
    ctx.vfx.spawnGroundDecal(
      target.position,
      1.2 + (target.silverBoltStacks ?? 1) * 0.2,
      0xbae6fd,
      0.45,
      './assets/vfx/vayne/silver_ring.webp',
    );
  }
}

function detonateEzrealW(ezreal: HeroEntity, target: CombatUnit, ctx: CombatContext): void {
  delete target.marks.ezreal_w;
  const dmg = 85 + ezreal.getAttackDamage() * 0.65 + ezreal.getAbilityPower() * 0.8 + (ezreal.skillRanks.W - 1) * 40;
  ctx.dealDamage(ezreal, target, dmg, 'magic', { skillTag: 'ezreal_w_pop' });
  ezreal.resource = Math.min(ezreal.maxResource, ezreal.resource + 60);
  ctx.vfx.spawnRing(target.position, 0.45, 2.8, 0xfacc15, 0.36, './assets/vfx/ezreal/w_ring.webp');
  ctx.vfx.spawnBurst(target.position, 0xfde047, 14, 6.5, './assets/vfx/ezreal/r_glow.webp');
  ctx.playSfx('skill_impact');
}

function consumeAnnieStun(annie: HeroEntity): boolean {
  if (annie.anniePassiveStacks >= 4) {
    annie.anniePassiveStacks = 0;
    return true;
  }
  annie.anniePassiveStacks = Math.min(4, annie.anniePassiveStacks + 1);
  return false;
}

/**
 * Executes ALL 10 heroes × 4 skills (40 distinct authentic League mechanics!).
 */
export function executeHeroSkill(hero: HeroEntity, payload: CastPayload, ctx: CombatContext): boolean {
  if (!hero.canCastSkill(payload.slot, ctx)) return false;

  const slot = payload.slot;
  const cfg = hero.config.skills[slot];
  const isRecast = Boolean(hero.recasts[slot]);

  hero.cancelRecall();
  const dir = normalizeDir(payload.dirX, payload.dirZ, hero.facingYaw);
  if (cfg.indicatorType !== 'self') {
    hero.facingYaw = Math.atan2(dir.x, dir.z);
  }

  // Resource deduction (only on primary cast)
  if (!isRecast && cfg.cost > 0) {
    hero.resource = Math.max(0, hero.resource - cfg.cost);
  }

  const animKey = slot === 'Q' ? 'spellQ' : slot === 'W' ? 'spellW' : slot === 'E' ? 'spellE' : 'spellR';
  hero.animator?.playOnce(animKey, 0.42, 1.2);

  // Riven gains Runic Blade charge on any cast
  if (hero.config.id === 'riven') {
    hero.rivenPassiveCharges = Math.min(3, hero.rivenPassiveCharges + 1);
  }

  switch (hero.config.id) {
    case 'yasuo':
      return execYasuo(hero, payload, dir, ctx);
    case 'lee_sin':
      return execLeeSin(hero, payload, dir, ctx);
    case 'ezreal':
      return execEzreal(hero, payload, dir, ctx);
    case 'garen':
      return execGaren(hero, payload, dir, ctx);
    case 'annie':
      return execAnnie(hero, payload, dir, ctx);
    case 'lux':
      return execLux(hero, payload, dir, ctx);
    case 'zed':
      return execZed(hero, payload, dir, ctx);
    case 'riven':
      return execRiven(hero, payload, dir, ctx);
    case 'darius':
      return execDarius(hero, payload, dir, ctx);
    case 'vayne':
      return execVayne(hero, payload, dir, ctx);
  }
}

/* =========================================================================
 * 1. YASUO (亚索)
 * ========================================================================= */
function execYasuo(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ad = hero.getAttackDamage();
  switch (payload.slot) {
    case 'Q': {
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      const dmg = 35 + ad * 1.05 + (hero.skillRanks.Q - 1) * 25;

      if (hero.yasuoQStacks >= 2) {
        // Q3 Whirlwind Tornado Knockup!
        hero.yasuoQStacks = 0;
        hero.yasuoQTimer = 0;
        ctx.playSfx('skill_wind');
        ctx.spawnProjectile({
          team: hero.team,
          owner: hero,
          origin: hero.position.clone().add(new THREE.Vector3(0, 0.5, 0)),
          dirX: dir.x,
          dirZ: dir.z,
          speed: 17.5,
          maxRange: 13.5,
          radius: 1.45,
          color: 0x7dd3fc,
          kind: 'linear',
          maxHits: 12,
          shape: 'tornado',
          scale: 1.3,
          vfxTex: './assets/vfx/yasuo/wind_swirl.webp',
          onHit: (victim) => {
            ctx.dealDamage(hero, victim, dmg * 1.15, 'physical', { skillTag: 'yasuo_q3' });
            if (!isStructureKind(victim.kind)) {
              victim.addStatus({ id: 'yasuo_q3_air', type: 'knockup', duration: 1.05, value: 1 });
              ctx.vfx.spawnBurst(victim.position, 0xbae6fd, 10, 5.5, './assets/vfx/yasuo/wind_swirl.webp');
              ctx.vfx.spawnPopup(victim.position, '击飞!', 'status');
            }
          },
        });
      } else {
        // Linear steel thrust
        ctx.playSfx('skill_slash');
        ctx.vfx.spawnBeam(hero.position, dir.x, dir.z, 6.2, 0.9, 0x38bdf8, 0.22, './assets/vfx/yasuo/weapon_trail.webp');
        const endX = hero.position.x + dir.x * 6.2;
        const endZ = hero.position.z + dir.z * 6.2;
        let hitAny = false;
        for (const u of ctx.getEnemyUnits(hero.team)) {
          if (!u.alive || u.isUntargetable() || isStructureKind(u.kind)) continue;
          const d = pointToSegmentDist(u.position.x, u.position.z, hero.position.x, hero.position.z, endX, endZ);
          if (d <= u.radius + 0.9) {
            ctx.dealDamage(hero, u, dmg, 'physical', { skillTag: 'yasuo_q' });
            ctx.vfx.spawnBurst(u.position, 0x38bdf8, 6, 4.5, './assets/vfx/yasuo/wind_swirl.webp');
            hitAny = true;
          }
        }
        if (hitAny) {
          hero.yasuoQStacks = Math.min(2, hero.yasuoQStacks + 1);
          hero.yasuoQTimer = 6.5;
          if (hero.yasuoQStacks === 2) {
            ctx.vfx.spawnRing(hero.position, 0.4, 2.4, 0x7dd3fc, 0.38, './assets/vfx/yasuo/wind_swirl.webp');
            ctx.vfx.spawnPopup(hero.position, '旋风就绪!', 'status');
          }
        }
      }
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      ctx.playSfx('skill_wind');
      ctx.spawnWindWall(hero.team, hero.position, dir.x, dir.z, 4.8 + (hero.skillRanks.W - 1) * 0.5, 3.75);
      return true;
    }

    case 'E': {
      const target = findBestEnemyInDirection(hero, ctx, dir.x, dir.z, 6.5, false, false);
      if (!target || hero.yasuoELockout.has(target.uid)) {
        // Short forward flourish if no un-marked unit in direction
        const dest = hero.position.clone().add(new THREE.Vector3(dir.x * 4.2, 0, dir.z * 4.2));
        ctx.clampToArena(dest, hero.radius);
        hero.cooldowns.E = 1.4;
        ctx.playSfx('skill_dash');
        hero.startDash(dest, 22);
        return true;
      }

      hero.cooldowns.E = hero.getSkillCooldown('E');
      hero.yasuoELockout.set(target.uid, 5.5);
      const tDir = normalizeDir(target.position.x - hero.position.x, target.position.z - hero.position.z, hero.facingYaw);
      const dest = hero.position.clone().add(new THREE.Vector3(tDir.x * 5.8, 0, tDir.z * 5.8));
      ctx.clampToArena(dest, hero.radius);
      ctx.playSfx('skill_dash');
      ctx.vfx.spawnSlashArc(hero.position, tDir.x, tDir.z, 2.3, 0x22d3ee, 0.28, './assets/vfx/yasuo/weapon_trail.webp');

      const dmg = 65 + hero.getAbilityPower() * 0.6 + ad * 0.25 + (hero.skillRanks.E - 1) * 18;
      hero.startDash(dest, 24, () => {
        if (target.alive) {
          ctx.dealDamage(hero, target, dmg, 'magic', { skillTag: 'yasuo_e' });
          ctx.vfx.spawnBurst(target.position, 0x22d3ee, 8, 5, './assets/vfx/yasuo/wind_swirl.webp');
        }
      });
      return true;
    }

    case 'R': {
      const airborne = ctx
        .getEnemyUnits(hero.team)
        .filter((u) => u.alive && !isStructureKind(u.kind) && u.isAirborne() && u.position.distanceTo(hero.position) <= 13.5)
        .sort((a, b) => (a.kind === 'hero' ? -1 : 1) - (b.kind === 'hero' ? -1 : 1));
      const primary = airborne[0];
      if (!primary) return false;

      hero.cooldowns.R = hero.getSkillCooldown('R');
      ctx.playSfx('skill_ult');

      const blinkPos = primary.position.clone().add(new THREE.Vector3(-dir.x * 1.4, 0, -dir.z * 1.4));
      ctx.clampToArena(blinkPos, hero.radius);
      hero.position.copy(blinkPos);
      hero.addShield(140 + hero.level * 12, 2.5, 'yasuo_r_flow');

      const ultDmg = 190 + ad * 1.5 + (hero.skillRanks.R - 1) * 100;
      for (const victim of airborne) {
        if (victim.position.distanceTo(primary.position) <= 4.6) {
          victim.addStatus({ id: 'yasuo_r_suspend', type: 'knockup', duration: 1.0, value: 1 });
          ctx.dealDamage(hero, victim, ultDmg, 'physical', { skillTag: 'yasuo_r' });
          ctx.vfx.spawnSlashArc(victim.position, 1, 0, 3.0, 0x60a5fa, 0.48, './assets/vfx/yasuo/weapon_trail.webp');
          ctx.vfx.spawnSlashArc(victim.position, 0, 1, 3.0, 0xe0f2fe, 0.56, './assets/vfx/yasuo/weapon_trail.webp');
          ctx.vfx.spawnGroundDecal(victim.position, 3.4, 0x7dd3fc, 0.65, './assets/vfx/yasuo/r_blast.webp');
          ctx.vfx.spawnBurst(victim.position, 0x38bdf8, 18, 7.5, './assets/vfx/yasuo/wind_swirl.webp');
        }
      }
      ctx.vfx.spawnPopup(primary.position, '狂风绝息斩!', 'status');
      return true;
    }
  }
}

/* =========================================================================
 * 2. LEE SIN (盲僧)
 * ========================================================================= */
function execLeeSin(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ad = hero.getAttackDamage();
  switch (payload.slot) {
    case 'Q': {
      const recast = hero.recasts.Q;
      if (recast && recast.targetId) {
        const marked = ctx.getAllUnits().find((u) => u.uid === recast.targetId);
        delete hero.recasts.Q;
        hero.cooldowns.Q = hero.getSkillCooldown('Q');
        if (!marked || !marked.alive) return true;

        ctx.playSfx('skill_dash');
        const dest = marked.position.clone();
        hero.startDash(dest, 28, () => {
          if (!marked.alive) return;
          delete marked.marks.lee_q;
          const missingRatio = 1 - marked.hp / marked.maxHp;
          const dmg = (65 + ad * 1.05 + (hero.skillRanks.Q - 1) * 30) * (1 + missingRatio * 0.9);
          ctx.dealDamage(hero, marked, dmg, 'physical', { skillTag: 'lee_q2' });
          ctx.vfx.spawnBurst(marked.position, 0x38bdf8, 14, 7, './assets/vfx/lee_sin/q_orb.webp');
          ctx.vfx.spawnRing(marked.position, 0.4, 2.3, 0x7dd3fc, 0.32, './assets/vfx/lee_sin/q_mark.webp');
          ctx.playSfx('skill_impact');
        });
        return true;
      }

      // Q1 Sonic Wave
      ctx.playSfx('skill_wind');
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      const dmg = 55 + ad * 0.95 + (hero.skillRanks.Q - 1) * 28;
      ctx.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 1.0, 0)),
        dirX: dir.x,
        dirZ: dir.z,
        speed: 22,
        maxRange: 11.8,
        radius: 0.85,
        color: 0x38bdf8,
        kind: 'linear',
        maxHits: 1,
        shape: 'orb',
        scale: 1.25,
        vfxTex: './assets/vfx/lee_sin/q_orb.webp',
        onHit: (victim) => {
          ctx.dealDamage(hero, victim, dmg, 'physical', { skillTag: 'lee_q1' });
          ctx.vfx.spawnGroundDecal(victim.position, 1.85, 0x38bdf8, 1.8, './assets/vfx/lee_sin/q_mark.webp');
          if (victim.alive && !isStructureKind(victim.kind)) {
            victim.marks.lee_q = { remaining: 3.0, sourceId: hero.uid };
            hero.recasts.Q = {
              label: '回音击',
              remaining: 3.0,
              tag: 'lee_q2',
              targetId: victim.uid,
            };
          }
        },
      });
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      const dest = hero.position.clone().add(new THREE.Vector3(dir.x * 6.0, 0, dir.z * 6.0));
      ctx.clampToArena(dest, hero.radius);
      hero.addShield(105 + hero.level * 12 + (hero.skillRanks.W - 1) * 35, 2.8, 'lee_w');
      ctx.playSfx('skill_shield');
      ctx.vfx.spawnRing(hero.position, 0.5, 2.5, 0xfbbf24, 0.35, './assets/vfx/lee_sin/w_shield.webp');
      hero.startDash(dest, 24);
      return true;
    }

    case 'E': {
      hero.cooldowns.E = hero.getSkillCooldown('E');
      ctx.playSfx('skill_impact');
      ctx.vfx.spawnGroundDecal(hero.position, 4.4, 0xf97316, 0.55, './assets/vfx/lee_sin/e_dragon.webp', { spinSpeed: 0.4 });
      ctx.vfx.spawnBurst(hero.position, 0xfbbf24, 14, 6, './assets/vfx/lee_sin/r_trail.webp');
      const dmg = 85 + ad * 0.9 + (hero.skillRanks.E - 1) * 35;
      for (const enemy of ctx.getEnemyUnits(hero.team)) {
        if (enemy.alive && !isStructureKind(enemy.kind) && enemy.position.distanceTo(hero.position) <= 4.6) {
          ctx.dealDamage(hero, enemy, dmg, 'magic', { skillTag: 'lee_e' });
          enemy.addStatus({ id: 'lee_e_slow', type: 'slow', duration: 2.5, value: 0.4 });
        }
      }
      return true;
    }

    case 'R': {
      const target = findBestEnemyInDirection(hero, ctx, dir.x, dir.z, 5.2, true, false);
      if (!target) return false;
      hero.cooldowns.R = hero.getSkillCooldown('R');
      ctx.playSfx('skill_ult');

      const kickDir = normalizeDir(target.position.x - hero.position.x, target.position.z - hero.position.z, hero.facingYaw);
      const kickDmg = 185 + ad * 1.8 + (hero.skillRanks.R - 1) * 110;
      ctx.dealDamage(hero, target, kickDmg, 'physical', { skillTag: 'lee_r' });
      target.addStatus({ id: 'lee_r_air', type: 'knockup', duration: 0.85, value: 1 });
      ctx.vfx.spawnBeam(hero.position, kickDir.x, kickDir.z, 9.5, 1.45, 0xf97316, 0.36, './assets/vfx/lee_sin/r_trail.webp');
      ctx.vfx.spawnBurst(target.position, 0xef4444, 18, 8, './assets/vfx/lee_sin/r_trail.webp');
      ctx.vfx.spawnPopup(target.position, '猛龙摆尾!', 'status');

      if ('applyKnockback' in target && typeof (target as HeroEntity).applyKnockback === 'function') {
        (target as HeroEntity).applyKnockback(kickDir.x, kickDir.z, 10.5, 24, {
          onCollision: (other) => {
            ctx.dealDamage(hero, other, kickDmg * 0.75 + target.maxHp * 0.1, 'physical', {
              skillTag: 'lee_r_bowl',
            });
            other.addStatus({ id: 'lee_r_bowl_air', type: 'knockup', duration: 1.0, value: 1 });
            ctx.vfx.spawnBurst(other.position, 0xf97316, 12, 6, './assets/vfx/lee_sin/r_trail.webp');
          },
        });
      } else {
        target.position.x += kickDir.x * 8.0;
        target.position.z += kickDir.z * 8.0;
        ctx.clampToArena(target.position, target.radius);
      }
      return true;
    }
  }
}

/* =========================================================================
 * 3. EZREAL (伊泽瑞尔)
 * ========================================================================= */
function execEzreal(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ad = hero.getAttackDamage();
  const ap = hero.getAbilityPower();
  switch (payload.slot) {
    case 'Q': {
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      ctx.playSfx('attack_ranged');
      const dmg = 55 + ad * 1.25 + ap * 0.15 + (hero.skillRanks.Q - 1) * 28;
      ctx.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 1.0, 0)),
        dirX: dir.x,
        dirZ: dir.z,
        speed: 25,
        maxRange: 13.5,
        radius: 0.75,
        color: 0x38bdf8,
        kind: 'linear',
        maxHits: 1,
        shape: 'bolt',
        scale: 1.35,
        vfxTex: './assets/vfx/ezreal/q_trail.webp',
        onHit: (victim) => {
          ctx.dealDamage(hero, victim, dmg, 'physical', { skillTag: 'ezreal_q' });
          hero.cooldowns.Q = Math.max(0, hero.cooldowns.Q - 1.5);
          hero.cooldowns.W = Math.max(0, hero.cooldowns.W - 1.5);
          hero.cooldowns.E = Math.max(0, hero.cooldowns.E - 1.5);
          hero.cooldowns.R = Math.max(0, hero.cooldowns.R - 1.5);
          if (victim.marks.ezreal_w?.sourceId === hero.uid) {
            detonateEzrealW(hero, victim, ctx);
          }
        },
      });
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      ctx.playSfx('skill_shield');
      ctx.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 1.05, 0)),
        dirX: dir.x,
        dirZ: dir.z,
        speed: 21,
        maxRange: 12.2,
        radius: 1.0,
        color: 0xfacc15,
        kind: 'linear',
        maxHits: 1,
        pierceChampionsOnly: true,
        shape: 'orb',
        scale: 1.35,
        vfxTex: './assets/vfx/ezreal/w_orb.webp',
        onHit: (victim) => {
          victim.marks.ezreal_w = { remaining: 4.0, sourceId: hero.uid };
          ctx.vfx.spawnGroundDecal(victim.position, 2.0, 0xfacc15, 1.2, './assets/vfx/ezreal/w_ring.webp');
          ctx.vfx.spawnPopup(victim.position, '精华标记!', 'status');
        },
      });
      return true;
    }

    case 'E': {
      hero.cooldowns.E = hero.getSkillCooldown('E');
      ctx.playSfx('skill_dash');
      ctx.vfx.spawnBurst(hero.position, 0xfde047, 12, 6, './assets/vfx/ezreal/r_glow.webp');

      const blinkDist = Math.min(6.4, Math.hypot(payload.targetX - hero.position.x, payload.targetZ - hero.position.z));
      const useDist = payload.isSmartCast ? 6.0 : Math.max(2.0, blinkDist);
      const bx = hero.position.x + dir.x * useDist;
      const bz = hero.position.z + dir.z * useDist;
      hero.position.set(bx, 0, bz);
      ctx.clampToArena(hero.position, hero.radius);
      ctx.vfx.spawnRing(hero.position, 0.35, 2.4, 0xfde047, 0.34, './assets/vfx/ezreal/w_ring.webp');

      const enemies = ctx
        .getEnemyUnits(hero.team)
        .filter((u) => u.alive && !u.isUntargetable() && u.position.distanceTo(hero.position) <= 8.5)
        .sort((a, b) => {
          const am = a.marks.ezreal_w ? -100 : 0;
          const bm = b.marks.ezreal_w ? -100 : 0;
          return am + a.position.distanceTo(hero.position) - (bm + b.position.distanceTo(hero.position));
        });
      const boltTarget = enemies[0];
      if (boltTarget) {
        const bDmg = 85 + ad * 0.5 + ap * 0.75 + (hero.skillRanks.E - 1) * 35;
        ctx.spawnProjectile({
          team: hero.team,
          owner: hero,
          origin: hero.position.clone().add(new THREE.Vector3(0, 1.1, 0)),
          dirX: dir.x,
          dirZ: dir.z,
          speed: 24,
          maxRange: 10,
          radius: 0.5,
          color: 0xfde047,
          kind: 'homing',
          target: boltTarget,
          shape: 'orb',
          vfxTex: './assets/vfx/ezreal/r_glow.webp',
          onHit: (v) => {
            ctx.dealDamage(hero, v, bDmg, 'magic', { skillTag: 'ezreal_e' });
            if (v.marks.ezreal_w?.sourceId === hero.uid) detonateEzrealW(hero, v, ctx);
          },
        });
      }
      return true;
    }

    case 'R': {
      hero.cooldowns.R = hero.getSkillCooldown('R');
      ctx.playSfx('skill_ult');
      ctx.vfx.spawnRing(hero.position, 2.6, 0.4, 0xfbbf24, 0.45, './assets/vfx/ezreal/w_ring.webp');
      const dmg = 260 + ad * 1.0 + ap * 0.9 + (hero.skillRanks.R - 1) * 120;
      ctx.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 1.1, 0)),
        dirX: dir.x,
        dirZ: dir.z,
        speed: 24,
        maxRange: 48,
        radius: 2.0,
        color: 0xfbbf24,
        kind: 'linear',
        maxHits: 40,
        shape: 'crescent',
        scale: 1.55,
        vfxTex: './assets/vfx/ezreal/r_bow.webp',
        onHit: (victim, hitIdx) => {
          const mult = Math.max(0.5, 1 - hitIdx * 0.1);
          ctx.dealDamage(hero, victim, dmg * mult, 'magic', { skillTag: 'ezreal_r' });
          ctx.vfx.spawnBurst(victim.position, 0xfde047, 10, 6, './assets/vfx/ezreal/r_glow.webp');
          if (victim.marks.ezreal_w?.sourceId === hero.uid) detonateEzrealW(hero, victim, ctx);
        },
      });
      return true;
    }
  }
}

/* =========================================================================
 * 4. GAREN (盖伦)
 * ========================================================================= */
function execGaren(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  switch (payload.slot) {
    case 'Q': {
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      hero.removeStatusesByType('slow');
      hero.addStatus({ id: 'garen_q_haste', type: 'haste', duration: 2.6, value: 0.36 });
      hero.garenQBuffTimer = 4.5;
      ctx.playSfx('skill_shield');
      ctx.vfx.spawnRing(hero.position, 0.4, 2.5, 0xfde047, 0.35, './assets/vfx/garen/q_decal.webp');
      ctx.vfx.spawnPopup(hero.position, '致命打击!', 'status');
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      hero.addShield(110 + hero.maxHp * 0.14 + (hero.skillRanks.W - 1) * 35, 3.2, 'garen_w_sh');
      hero.addStatus({ id: 'garen_w_dr', type: 'damageReduction', duration: 3.5, value: 0.32 });
      ctx.playSfx('skill_shield');
      ctx.vfx.spawnRing(hero.position, 0.6, 2.7, 0x93c5fd, 0.4, './assets/vfx/common/ring.webp');
      return true;
    }

    case 'E': {
      if (hero.recasts.E) {
        hero.garenESpinTimer = 0;
        hero.animator?.setSpinning(false);
        delete hero.recasts.E;
        return true;
      }
      hero.cooldowns.E = hero.getSkillCooldown('E');
      hero.garenESpinTimer = 3.0;
      hero.garenESpinTick = 0;
      hero.recasts.E = { label: '停止旋转', remaining: 3.0, tag: 'garen_e_stop' };
      ctx.playSfx('skill_slash');
      ctx.vfx.spawnGroundDecal(hero.position, 3.6, 0xfde047, 0.5, './assets/vfx/garen/e_spin.webp', { spinSpeed: 7.5 });
      return true;
    }

    case 'R': {
      const target = findBestEnemyInDirection(hero, ctx, dir.x, dir.z, 6.8, true, false);
      if (!target) return false;
      hero.cooldowns.R = hero.getSkillCooldown('R');
      ctx.playSfx('skill_ult');

      const missingHp = target.maxHp - target.hp;
      const dmg = 160 + (hero.skillRanks.R - 1) * 100 + missingHp * (0.28 + (hero.skillRanks.R - 1) * 0.04);
      ctx.vfx.spawnSkySword(target.position, 0xfde047, 0.8, 'garen');
      ctx.vfx.spawnRing(target.position, 0.5, 3.8, 0xfbbf24, 0.55, './assets/vfx/garen/r_decal.webp');
      ctx.vfx.spawnBurst(target.position, 0xfef08a, 22, 8.5, './assets/vfx/common/spark.webp');
      ctx.dealDamage(hero, target, dmg, 'true', { skillTag: 'garen_r' });
      ctx.vfx.spawnPopup(target.position, '德玛西亚正义!', 'status');
      return true;
    }
  }
}

/* =========================================================================
 * 5. ANNIE (安妮)
 * ========================================================================= */
function execAnnie(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ap = hero.getAbilityPower();
  switch (payload.slot) {
    case 'Q': {
      const target =
        payload.targetUnit && payload.targetUnit.alive && payload.targetUnit.position.distanceTo(hero.position) <= 9.2
          ? payload.targetUnit
          : findBestEnemyInDirection(hero, ctx, dir.x, dir.z, 9.0, false, false);
      if (!target) return false;

      const stun = consumeAnnieStun(hero);
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      ctx.playSfx('skill_fire');
      const dmg = 85 + ap * 0.8 + (hero.skillRanks.Q - 1) * 35;

      ctx.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 1.0, 0)),
        dirX: dir.x,
        dirZ: dir.z,
        speed: 20,
        maxRange: 12,
        radius: 0.65,
        color: 0xf97316,
        kind: 'homing',
        target,
        shape: 'orb',
        scale: 1.35,
        vfxTex: './assets/vfx/annie/q_flames.webp',
        onHit: (victim) => {
          const res = ctx.dealDamage(hero, victim, dmg, 'magic', { skillTag: 'annie_q' });
          ctx.vfx.spawnBurst(victim.position, 0xf97316, 12, 6, './assets/vfx/annie/flames.webp');
          if (stun && victim.alive && !isStructureKind(victim.kind)) {
            victim.addStatus({ id: 'annie_stun', type: 'stun', duration: 1.25, value: 1 });
            ctx.vfx.spawnPopup(victim.position, '嗜火晕眩!', 'status');
          }
          if (res.killed) {
            hero.resource = Math.min(hero.maxResource, hero.resource + hero.config.skills.Q.cost);
            hero.cooldowns.Q *= 0.5;
            ctx.vfx.spawnPopup(hero.position, '返还法力', 'heal');
          }
        },
      });
      return true;
    }

    case 'W': {
      const stun = consumeAnnieStun(hero);
      hero.cooldowns.W = hero.getSkillCooldown('W');
      ctx.playSfx('skill_fire');
      const range = 7.4;
      const halfAngle = Math.PI * 0.22;
      ctx.vfx.spawnConeFlash(hero.position, dir.x, dir.z, range, halfAngle * 2, 0xf97316, 0.36, './assets/vfx/annie/w_decal.webp');
      ctx.vfx.spawnBurst(
        hero.position.clone().add(new THREE.Vector3(dir.x * 3.0, 0.4, dir.z * 3.0)),
        0xfb923c,
        12,
        6,
        './assets/vfx/annie/flames.webp',
      );

      const dmg = 90 + ap * 0.85 + (hero.skillRanks.W - 1) * 40;
      for (const u of ctx.getEnemyUnits(hero.team)) {
        if (!u.alive || isStructureKind(u.kind)) continue;
        if (isInsideCone(hero.position, dir.x, dir.z, u.position, range, halfAngle, u.radius)) {
          ctx.dealDamage(hero, u, dmg, 'magic', { skillTag: 'annie_w' });
          ctx.vfx.spawnBurst(u.position, 0xfb923c, 8, 5, './assets/vfx/annie/flames.webp');
          if (stun) {
            u.addStatus({ id: 'annie_stun', type: 'stun', duration: 1.25, value: 1 });
            ctx.vfx.spawnPopup(u.position, '嗜火晕眩!', 'status');
          }
        }
      }
      return true;
    }

    case 'E': {
      hero.anniePassiveStacks = Math.min(4, hero.anniePassiveStacks + 1);
      hero.cooldowns.E = hero.getSkillCooldown('E');
      hero.addShield(95 + ap * 0.45 + (hero.skillRanks.E - 1) * 35, 3.0, 'annie_e');
      hero.addStatus({ id: 'annie_e_haste', type: 'haste', duration: 2.5, value: 0.32 });
      hero.annieReflectTimer = 3.0;
      ctx.playSfx('skill_shield');
      ctx.vfx.spawnRing(hero.position, 0.5, 2.5, 0xf43f5e, 0.4, './assets/vfx/annie/e_circle.webp');
      return true;
    }

    case 'R': {
      const stun = consumeAnnieStun(hero);
      hero.cooldowns.R = hero.getSkillCooldown('R');
      ctx.playSfx('skill_ult');

      const dropPos = new THREE.Vector3(payload.targetX, 0, payload.targetZ);
      const dist = dropPos.distanceTo(hero.position);
      if (dist > 9.2) {
        dropPos.copy(hero.position).add(new THREE.Vector3(dir.x * 9.2, 0, dir.z * 9.2));
      }
      ctx.clampToArena(dropPos, 1.0);

      const dmg = 175 + ap * 0.9 + (hero.skillRanks.R - 1) * 95;
      ctx.vfx.spawnGroundDecal(dropPos, 3.6, 0xf97316, 0.65, './assets/vfx/annie/e_circle.webp', {
        spinSpeed: 2.2,
        pulseScale: true,
      });
      ctx.vfx.spawnRing(dropPos, 0.6, 4.1, 0xef4444, 0.45, './assets/vfx/common/shockwave.webp');
      ctx.vfx.spawnBurst(dropPos, 0xf97316, 24, 8, './assets/vfx/annie/flames.webp');
      for (const u of ctx.getEnemyUnits(hero.team)) {
        if (u.alive && !isStructureKind(u.kind) && u.position.distanceTo(dropPos) <= 3.6 + u.radius) {
          ctx.dealDamage(hero, u, dmg, 'magic', { skillTag: 'annie_r' });
          if (stun) {
            u.addStatus({ id: 'annie_stun', type: 'stun', duration: 1.35, value: 1 });
            ctx.vfx.spawnPopup(u.position, '提伯斯晕眩!', 'status');
          }
        }
      }
      ctx.spawnTibbers(hero, dropPos, 25);
      return true;
    }
  }
}

/* =========================================================================
 * 6. LUX (拉克丝)
 * ========================================================================= */
function execLux(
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
      const dmg = 85 + ap * 0.7 + (hero.skillRanks.Q - 1) * 35;
      ctx.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 1.0, 0)),
        dirX: dir.x,
        dirZ: dir.z,
        speed: 19,
        maxRange: 13.2,
        radius: 0.9,
        color: 0xfef08a,
        kind: 'linear',
        maxHits: 2, // Pierces and roots up to 2 units!
        shape: 'orb',
        scale: 1.35,
        vfxTex: './assets/vfx/lux/q_trail.webp',
        onHit: (victim) => {
          ctx.dealDamage(hero, victim, dmg, 'magic', { skillTag: 'lux_q' });
          if (!isStructureKind(victim.kind)) {
            victim.addStatus({ id: 'lux_q_root', type: 'root', duration: 1.75, value: 1 });
            victim.marks.lux_passive = { remaining: 5.0, sourceId: hero.uid };
            ctx.vfx.spawnGroundDecal(victim.position, 1.7, 0xfef08a, 1.4, './assets/vfx/lux/e_ring.webp');
            ctx.vfx.spawnPopup(victim.position, '禁锢!', 'status');
          }
        },
      });
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      ctx.playSfx('skill_shield');
      const shieldAmt = 75 + ap * 0.4 + (hero.skillRanks.W - 1) * 28;
      hero.addShield(shieldAmt, 2.5, 'lux_w_out');
      ctx.vfx.spawnRing(hero.position, 0.4, 2.3, 0xbae6fd, 0.35, './assets/vfx/lux/e_ring.webp');

      ctx.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 1.1, 0)),
        dirX: dir.x,
        dirZ: dir.z,
        speed: 20,
        maxRange: 10.0,
        radius: 0.8,
        color: 0xbae6fd,
        kind: 'boomerang',
        shape: 'wand',
        vfxTex: './assets/vfx/lux/e_flare.webp',
        onHit: () => {},
        onReturn: () => {
          if (hero.alive) {
            hero.addShield(shieldAmt * 1.15, 2.5, 'lux_w_back');
            ctx.vfx.spawnRing(hero.position, 0.4, 2.5, 0xfef08a, 0.32, './assets/vfx/lux/e_ring.webp');
            ctx.playSfx('skill_shield');
          }
        },
      });
      return true;
    }

    case 'E': {
      if (hero.recasts.E) {
        delete hero.recasts.E;
        ctx.detonateLuxZone(hero.uid);
        return true;
      }

      hero.cooldowns.E = hero.getSkillCooldown('E');
      ctx.playSfx('skill_shield');
      const dropPos = new THREE.Vector3(payload.targetX, 0, payload.targetZ);
      if (dropPos.distanceTo(hero.position) > 11.8) {
        dropPos.copy(hero.position).add(new THREE.Vector3(dir.x * 11.8, 0, dir.z * 11.8));
      }
      ctx.clampToArena(dropPos, 1.0);
      const dmg = 95 + ap * 0.8 + (hero.skillRanks.E - 1) * 40;
      ctx.spawnLuxZone(hero, dropPos, 3.6, dmg, 4.0);
      hero.recasts.E = { label: '引爆奇点', remaining: 4.0, tag: 'lux_e2' };
      return true;
    }

    case 'R': {
      hero.cooldowns.R = hero.getSkillCooldown('R');
      ctx.playSfx('skill_laser');
      const range = 28.0;
      const startPos = hero.position.clone();
      // Crisp 0.65s red telegraph beam + ground charge circle before firing Final Spark
      ctx.vfx.spawnBeam(startPos, dir.x, dir.z, range, 0.4, 0xef4444, 0.65, './assets/vfx/lux/r_core.webp');
      ctx.vfx.spawnGroundDecal(startPos, 2.4, 0xfef08a, 0.65, './assets/vfx/lux/r_rainbow.webp', { spinSpeed: 3.5 });

      const dmg = 295 + ap * 1.15 + (hero.skillRanks.R - 1) * 120;
      window.setTimeout(() => {
        if (!hero.alive) return;
        ctx.playSfx('skill_ult');
        ctx.vfx.spawnBeam(startPos, dir.x, dir.z, range, 2.8, 0xfef08a, 0.52, './assets/vfx/lux/r_beam.webp');
        const endX = startPos.x + dir.x * range;
        const endZ = startPos.z + dir.z * range;
        for (const u of ctx.getEnemyUnits(hero.team)) {
          if (!u.alive || isStructureKind(u.kind)) continue;
          const d = pointToSegmentDist(u.position.x, u.position.z, startPos.x, startPos.z, endX, endZ);
          if (d <= u.radius + 1.35) {
            let total = dmg;
            if (u.marks.lux_passive?.sourceId === hero.uid) {
              delete u.marks.lux_passive;
              total += 55 + ap * 0.35;
            }
            ctx.dealDamage(hero, u, total, 'magic', { skillTag: 'lux_r' });
            ctx.vfx.spawnBurst(u.position, 0xfef08a, 14, 7, './assets/vfx/lux/e_flare.webp');
          }
        }
      }, 650);
      return true;
    }
  }
}

/* =========================================================================
 * 7. ZED (劫)
 * ========================================================================= */
function execZed(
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
      const dmg = 78 + ad * 1.05 + (hero.skillRanks.Q - 1) * 32;
      const aimPoint = new THREE.Vector3(
        hero.position.x + dir.x * 10,
        0,
        hero.position.z + dir.z * 10,
      );

      const throwShuriken = (fromPos: THREE.Vector3, dX: number, dZ: number, mult = 1) => {
        ctx.spawnProjectile({
          team: hero.team,
          owner: hero,
          origin: fromPos.clone().add(new THREE.Vector3(0, 1.0, 0)),
          dirX: dX,
          dirZ: dZ,
          speed: 23,
          maxRange: 11.4,
          radius: 0.78,
          color: 0xef4444,
          kind: 'linear',
          maxHits: 8,
          shape: 'shuriken',
          scale: 1.15,
          vfxTex: './assets/vfx/zed/shuriken.webp',
          onHit: (victim, hitIdx) => {
            const pierceMult = hitIdx === 0 ? 1 : 0.65;
            ctx.dealDamage(hero, victim, dmg * mult * pierceMult, 'physical', { skillTag: 'zed_q' });
            ctx.vfx.spawnBurst(victim.position, 0xef4444, 6, 4.5, './assets/vfx/zed/e_slash.webp');
          },
        });
      };

      throwShuriken(hero.position, dir.x, dir.z, 1);

      // Every active Zed Shadow simultaneously mimics Q toward the same target point!
      for (const sh of ctx.getZedShadows(hero.uid)) {
        const sd = normalizeDir(aimPoint.x - sh.position.x, aimPoint.z - sh.position.z, hero.facingYaw);
        sh.mesh.rotation.y = Math.atan2(sd.x, sd.z);
        throwShuriken(sh.position, sd.x, sd.z, 0.85);
      }
      return true;
    }

    case 'W': {
      if (hero.recasts.W) {
        const sh = ctx.getZedShadows(hero.uid).find((s) => s.tag === 'W');
        delete hero.recasts.W;
        if (sh) {
          const oldHero = hero.position.clone();
          hero.position.copy(sh.position);
          sh.position.copy(oldHero);
          sh.mesh.position.copy(oldHero);
          ctx.vfx.spawnBurst(hero.position, 0xef4444, 12, 5.5, './assets/vfx/zed/ult_swirls.webp');
          ctx.playSfx('skill_dash');
        }
        return true;
      }

      hero.cooldowns.W = hero.getSkillCooldown('W');
      ctx.playSfx('skill_dash');
      const pos = new THREE.Vector3(payload.targetX, 0, payload.targetZ);
      if (pos.distanceTo(hero.position) > 8.6 || payload.isSmartCast) {
        pos.copy(hero.position).add(new THREE.Vector3(dir.x * 7.0, 0, dir.z * 7.0));
      }
      ctx.clampToArena(pos, hero.radius);
      ctx.spawnZedShadow(hero, pos, 'W', 5.0);
      ctx.vfx.spawnBurst(pos, 0xdc2626, 10, 4.5, './assets/vfx/zed/w_shadow.webp');
      hero.recasts.W = { label: '换位', remaining: 5.0, tag: 'zed_w2' };
      return true;
    }

    case 'E': {
      hero.cooldowns.E = hero.getSkillCooldown('E');
      ctx.playSfx('skill_slash');
      const dmg = 70 + ad * 0.78 + (hero.skillRanks.E - 1) * 28;

      const spinSlash = (center: THREE.Vector3, applySlow: boolean) => {
        ctx.vfx.spawnGroundDecal(center, 3.85, 0xdc2626, 0.3, './assets/vfx/zed/e_slash.webp', { spinSpeed: 10 });
        for (const u of ctx.getEnemyUnits(hero.team)) {
          if (u.alive && !isStructureKind(u.kind) && u.position.distanceTo(center) <= 4.0) {
            ctx.dealDamage(hero, u, dmg, 'physical', { skillTag: 'zed_e' });
            if (applySlow) {
              u.addStatus({ id: 'zed_e_slow', type: 'slow', duration: 1.5, value: 0.35 });
            }
          }
        }
      };

      spinSlash(hero.position, false);
      for (const sh of ctx.getZedShadows(hero.uid)) {
        spinSlash(sh.position, true);
      }
      return true;
    }

    case 'R': {
      if (hero.recasts.R) {
        const sh = ctx.getZedShadows(hero.uid).find((s) => s.tag === 'R');
        delete hero.recasts.R;
        if (sh) {
          hero.position.copy(sh.position);
          ctx.removeZedShadow(hero.uid, 'R');
          ctx.vfx.spawnBurst(hero.position, 0x991b1b, 12, 6, './assets/vfx/zed/ult_swirls.webp');
          ctx.playSfx('skill_dash');
        }
        return true;
      }

      const target = findBestEnemyInDirection(hero, ctx, dir.x, dir.z, 9.6, true, false);
      if (!target || target.kind !== 'hero') return false;

      hero.cooldowns.R = hero.getSkillCooldown('R');
      ctx.playSfx('skill_ult');

      const startPos = hero.position.clone();
      ctx.spawnZedShadow(hero, startPos, 'R', 6.0);
      hero.addStatus({ id: 'zed_r_untarget', type: 'untargetable', duration: 0.45, value: 1 });
      hero.recasts.R = { label: '瞬回影位', remaining: 6.0, tag: 'zed_r2' };

      const behind = target.position.clone().add(new THREE.Vector3(dir.x * 1.4, 0, dir.z * 1.4));
      ctx.clampToArena(behind, hero.radius);
      hero.startDash(behind, 34, () => {
        if (!target.alive) return;
        target.marks.zed_r = { remaining: 3.0, sourceId: hero.uid, data: { accum: 0 } };
        ctx.dealDamage(hero, target, ad * 0.75, 'physical', { skillTag: 'zed_r_init' });
        ctx.vfx.spawnGroundDecal(target.position, 2.3, 0xef4444, 2.9, './assets/vfx/zed/r_marker.webp', { spinSpeed: 2.2 });
        ctx.vfx.spawnRing(target.position, 2.4, 0.5, 0xef4444, 0.5, './assets/vfx/zed/ult_swirls.webp');
        ctx.vfx.spawnPopup(target.position, '死亡印记!', 'status');
      });
      return true;
    }
  }
}

/* =========================================================================
 * 8. RIVEN (锐雯)
 * ========================================================================= */
function execRiven(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  const ad = hero.getAttackDamage();
  switch (payload.slot) {
    case 'Q': {
      const stage = hero.rivenQCombo; // 0, 1, 2
      const isThird = stage >= 2;
      const dashDist = isThird ? 3.8 : 3.2;
      const dest = hero.position.clone().add(new THREE.Vector3(dir.x * dashDist, 0, dir.z * dashDist));
      ctx.clampToArena(dest, hero.radius);

      ctx.playSfx(isThird ? 'skill_impact' : 'skill_slash');
      const dmg = 45 + ad * 0.65 + (hero.skillRanks.Q - 1) * 24;
      const radius = isThird ? 3.8 : 2.9;

      if (isThird) {
        hero.rivenQCombo = 0;
        hero.rivenQComboTimer = 0;
        delete hero.recasts.Q;
        hero.cooldowns.Q = hero.getSkillCooldown('Q');
      } else {
        hero.rivenQCombo = stage + 1;
        hero.rivenQComboTimer = 4.0;
        hero.recasts.Q = {
          label: stage === 0 ? '折翼二段' : '三段击飞',
          remaining: 4.0,
          tag: `riven_q${stage + 2}`,
        };
      }

      hero.startDash(dest, 19, () => {
        if (isThird) {
          ctx.vfx.spawnGroundDecal(hero.position, radius, 0x34d399, 0.65, './assets/vfx/riven/q3_cracks.webp', { spinSpeed: 0 });
        }
        ctx.vfx.spawnRing(hero.position, 0.5, radius, 0x34d399, 0.3, './assets/vfx/riven/w_runes.webp');
        ctx.vfx.spawnSlashArc(hero.position, dir.x, dir.z, radius, 0x6ee7b7, 0.28, './assets/vfx/riven/slash_green.webp');
        for (const u of ctx.getEnemyUnits(hero.team)) {
          if (u.alive && !isStructureKind(u.kind) && u.position.distanceTo(hero.position) <= radius + u.radius * 0.5) {
            ctx.dealDamage(hero, u, isThird ? dmg * 1.2 : dmg, 'physical', { skillTag: 'riven_q' });
            if (isThird) {
              u.addStatus({ id: 'riven_q3_air', type: 'knockup', duration: 0.75, value: 1 });
              ctx.vfx.spawnPopup(u.position, '击飞!', 'status');
            }
          }
        }
      });
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      ctx.playSfx('skill_impact');
      const radius = hero.rivenRTimer > 0 ? 4.4 : 3.8;
      ctx.vfx.spawnGroundDecal(hero.position, radius, 0x6ee7b7, 0.48, './assets/vfx/riven/w_runes.webp', { spinSpeed: 2.0 });
      ctx.vfx.spawnBurst(hero.position, 0x34d399, 14, 6, './assets/vfx/riven/slash_green.webp');
      const dmg = 75 + ad * 0.95 + (hero.skillRanks.W - 1) * 32;
      for (const u of ctx.getEnemyUnits(hero.team)) {
        if (u.alive && !isStructureKind(u.kind) && u.position.distanceTo(hero.position) <= radius + u.radius * 0.5) {
          ctx.dealDamage(hero, u, dmg, 'physical', { skillTag: 'riven_w' });
          u.addStatus({ id: 'riven_w_stun', type: 'stun', duration: 0.85, value: 1 });
          ctx.vfx.spawnPopup(u.position, '晕眩!', 'status');
        }
      }
      return true;
    }

    case 'E': {
      hero.cooldowns.E = hero.getSkillCooldown('E');
      const dest = hero.position.clone().add(new THREE.Vector3(dir.x * 4.6, 0, dir.z * 4.6));
      ctx.clampToArena(dest, hero.radius);
      hero.addShield(95 + ad * 0.9 + (hero.skillRanks.E - 1) * 30, 2.0, 'riven_e');
      ctx.playSfx('skill_dash');
      ctx.vfx.spawnRing(hero.position, 0.35, 2.2, 0x10b981, 0.3, './assets/vfx/riven/w_runes.webp');
      hero.startDash(dest, 22);
      return true;
    }

    case 'R': {
      if (hero.recasts.R) {
        // R2 Wind Slash triple energy wave!
        delete hero.recasts.R;
        hero.cooldowns.R = hero.getSkillCooldown('R');
        ctx.playSfx('skill_ult');
        ctx.vfx.spawnConeFlash(hero.position, dir.x, dir.z, 11.5, Math.PI * 0.36, 0x34d399, 0.38, './assets/vfx/riven/r_wind.webp');

        const baseAngle = Math.atan2(dir.x, dir.z);
        for (const offset of [-0.22, 0, 0.22]) {
          const ang = baseAngle + offset;
          ctx.spawnProjectile({
            team: hero.team,
            owner: hero,
            origin: hero.position.clone().add(new THREE.Vector3(0, 1.0, 0)),
            dirX: Math.sin(ang),
            dirZ: Math.cos(ang),
            speed: 24,
            maxRange: 12.0,
            radius: 1.25,
            color: 0x34d399,
            kind: 'linear',
            maxHits: 10,
            shape: 'crescent',
            scale: 0.95,
            vfxTex: './assets/vfx/riven/r_wind.webp',
            onHit: (victim) => {
              const missingRatio = Math.min(1, (1 - victim.hp / victim.maxHp) * 1.35);
              const dmg = (135 + ad * 0.8 + (hero.skillRanks.R - 1) * 65) * (1 + missingRatio * 1.2);
              ctx.dealDamage(hero, victim, dmg, 'physical', { skillTag: 'riven_r2' });
            },
          });
        }
        return true;
      }

      // R1 Activate Blade of the Exile
      hero.rivenRTimer = 12.0;
      hero.recasts.R = { label: '疾风斩', remaining: 12.0, tag: 'riven_r2' };
      ctx.playSfx('skill_ult');
      ctx.vfx.spawnGroundDecal(hero.position, 3.6, 0x34d399, 0.55, './assets/vfx/riven/w_runes.webp', { spinSpeed: 2.5 });
      ctx.vfx.spawnPopup(hero.position, '放逐之锋!', 'status');
      return true;
    }
  }
}

/* =========================================================================
 * 9. DARIUS (诺克萨斯之手)
 * ========================================================================= */
function execDarius(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  switch (payload.slot) {
    case 'Q': {
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      hero.dariusQWindupTimer = 0.62;
      ctx.playSfx('skill_wind');

      // Show official crimson outer/inner axe indicator rings while moving during windup!
      const ringGroup = new THREE.Group();
      const outerTex = vfxTextureBank.get('./assets/vfx/darius/q_outer.webp');
      const outer = new THREE.Mesh(
        outerTex ? new THREE.PlaneGeometry(10.6, 10.6) : new THREE.RingGeometry(2.5, 5.2, 36),
        new THREE.MeshBasicMaterial({
          color: 0xdc2626,
          map: outerTex ?? undefined,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: outerTex ? 0.72 : 0.34,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      outer.rotation.x = -Math.PI / 2;
      const border = new THREE.Mesh(
        new THREE.RingGeometry(5.05, 5.25, 36),
        new THREE.MeshBasicMaterial({
          color: 0xfca5a5,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
        }),
      );
      border.rotation.x = -Math.PI / 2;
      const innerLine = new THREE.Mesh(
        new THREE.RingGeometry(2.42, 2.56, 32),
        new THREE.MeshBasicMaterial({
          color: 0xef4444,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.55,
          depthWrite: false,
        }),
      );
      innerLine.rotation.x = -Math.PI / 2;
      ringGroup.add(outer, border, innerLine);
      ringGroup.position.set(hero.position.x, 0.1, hero.position.z);
      ctx.scene.add(ringGroup);
      hero.dariusQWindupMesh = ringGroup;
      return true;
    }

    case 'W': {
      hero.cooldowns.W = hero.getSkillCooldown('W');
      hero.dariusWBuffTimer = 4.0;
      hero.attackCooldown = 0; // Authentic AA reset!
      ctx.playSfx('skill_slash');
      ctx.vfx.spawnRing(hero.position, 0.3, 2.1, 0xf87171, 0.28, './assets/vfx/darius/q_spin.webp');
      return true;
    }

    case 'E': {
      hero.cooldowns.E = hero.getSkillCooldown('E');
      ctx.playSfx('skill_slash');
      const range = 6.9;
      const halfAngle = Math.PI * 0.19;
      ctx.vfx.spawnConeFlash(hero.position, dir.x, dir.z, range, halfAngle * 2, 0xef4444, 0.34, './assets/vfx/darius/q_spin.webp');

      for (const u of ctx.getEnemyUnits(hero.team)) {
        if (!u.alive || isStructureKind(u.kind)) continue;
        if (isInsideCone(hero.position, dir.x, dir.z, u.position, range, halfAngle, u.radius)) {
          const pullDest = hero.position.clone().add(new THREE.Vector3(dir.x * 1.65, 0, dir.z * 1.65));
          ctx.clampToArena(pullDest, u.radius);
          u.position.copy(pullDest);
          u.getRootObject().position.set(pullDest.x, 0, pullDest.z);
          u.addStatus({ id: 'darius_e_slow', type: 'slow', duration: 1.0, value: 0.4 });
          u.addStatus({ id: 'darius_e_pull', type: 'knockup', duration: 0.35, value: 1 });
          ctx.vfx.spawnBurst(pullDest, 0xdc2626, 10, 5, './assets/vfx/darius/blood_splat.webp');
        }
      }
      return true;
    }

    case 'R': {
      const target = findBestEnemyInDirection(hero, ctx, dir.x, dir.z, 6.2, true, false);
      if (!target || target.kind !== 'hero') return false;
      hero.cooldowns.R = hero.getSkillCooldown('R');
      ctx.playSfx('skill_ult');

      const stacks = target.bleedStacks ?? 0;
      const ad = hero.getAttackDamage();
      const baseTrue = 155 + ad * 0.95 + (hero.skillRanks.R - 1) * 95;
      const totalTrue = baseTrue * (1 + stacks * 0.2);

      const leapDest = target.position.clone().add(new THREE.Vector3(-dir.x * 1.35, 0, -dir.z * 1.35));
      ctx.clampToArena(leapDest, hero.radius);
      hero.startDash(leapDest, 26, () => {
        if (!target.alive) return;
        ctx.vfx.spawnSkySword(target.position, 0xdc2626, 0.62, 'darius');
        ctx.vfx.spawnRing(target.position, 0.5, 3.8, 0x991b1b, 0.45, './assets/vfx/darius/r_swipe.webp');
        ctx.vfx.spawnBurst(target.position, 0xef4444, 24, 8, './assets/vfx/darius/blood_splat.webp');
        const res = ctx.dealDamage(hero, target, totalTrue, 'true', { skillTag: 'darius_r' });
        if (res.killed) {
          hero.cooldowns.R = 0;
          hero.dariusNoxianMightTimer = 5.0;
          ctx.vfx.spawnPopup(hero.position, '断头台刷新!', 'status');
        }
      });
      return true;
    }
  }
}

/* =========================================================================
 * 10. VAYNE (薇恩)
 * ========================================================================= */
function execVayne(
  hero: HeroEntity,
  payload: CastPayload,
  dir: { x: number; z: number },
  ctx: CombatContext,
): boolean {
  switch (payload.slot) {
    case 'Q': {
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      hero.vayneQBuffTimer = 5.0;
      hero.attackCooldown = 0; // Crisp tumble AA reset!
      ctx.playSfx('skill_dash');

      if (hero.vayneRTimer > 0) {
        hero.addStatus({ id: 'vayne_stealth', type: 'stealth', duration: 1.1, value: 1 });
        ctx.vfx.spawnBurst(hero.position, 0xc084fc, 10, 5, './assets/vfx/vayne/bats.webp');
        ctx.vfx.spawnPopup(hero.position, '隐身潜行!', 'status');
      }

      const dest = hero.position.clone().add(new THREE.Vector3(dir.x * 4.4, 0, dir.z * 4.4));
      ctx.clampToArena(dest, hero.radius);
      ctx.vfx.spawnRing(hero.position, 0.3, 1.9, 0xe2e8f0, 0.28, './assets/vfx/vayne/silver_ring.webp');
      hero.startDash(dest, 24);
      return true;
    }

    case 'W': {
      return false;
    }

    case 'E': {
      const target = findBestEnemyInDirection(hero, ctx, dir.x, dir.z, 8.2, true, false);
      if (!target) return false;

      hero.cooldowns.E = hero.getSkillCooldown('E');
      ctx.playSfx('skill_impact');
      const boltDir = normalizeDir(target.position.x - hero.position.x, target.position.z - hero.position.z, hero.facingYaw);
      const dmg = 65 + hero.getAttackDamage() * 0.6 + (hero.skillRanks.E - 1) * 30;

      ctx.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 1.05, 0)),
        dirX: boltDir.x,
        dirZ: boltDir.z,
        speed: 28,
        maxRange: 10,
        radius: 0.65,
        color: 0xc084fc,
        kind: 'homing',
        target,
        shape: 'bolt',
        scale: 1.45,
        vfxTex: './assets/vfx/vayne/e_glow.webp',
        onHit: (victim) => {
          ctx.dealDamage(hero, victim, dmg, 'physical', { skillTag: 'vayne_e' });
          applyVayneSilverBolt(hero, victim, ctx);

          const onCondemnWall = () => {
            if (!victim.alive) return;
            ctx.dealDamage(hero, victim, dmg * 1.65, 'physical', { skillTag: 'vayne_e_wall' });
            victim.addStatus({ id: 'vayne_e_stun', type: 'stun', duration: 1.5, value: 1 });
            ctx.vfx.spawnBurst(victim.position, 0xc084fc, 18, 7.5, './assets/vfx/vayne/e_glow.webp');
            ctx.vfx.spawnRing(victim.position, 0.4, 2.9, 0xfde047, 0.42, './assets/vfx/vayne/silver_ring.webp');
            ctx.vfx.spawnPopup(victim.position, '钉墙晕眩!', 'status');
            ctx.playSfx('skill_ult');
          };

          if ('applyKnockback' in victim && typeof (victim as HeroEntity).applyKnockback === 'function') {
            (victim as HeroEntity).applyKnockback(boltDir.x, boltDir.z, 6.2, 24, {
              onWallHit: onCondemnWall,
            });
          } else {
            victim.position.x += boltDir.x * 5.2;
            victim.position.z += boltDir.z * 5.2;
            const clamp = ctx.clampToArena(victim.position, victim.radius);
            if (clamp.hitWall || ctx.hitsSolidObstacle(victim.position, victim.radius)) {
              onCondemnWall();
            }
          }
        },
      });
      return true;
    }

    case 'R': {
      hero.cooldowns.R = hero.getSkillCooldown('R');
      hero.vayneRTimer = 10.0;
      hero.addStatus({ id: 'vayne_r_haste', type: 'haste', duration: 10.0, value: 0.14 });
      ctx.playSfx('skill_ult');
      ctx.vfx.spawnGroundDecal(hero.position, 3.4, 0xa855f7, 0.65, './assets/vfx/vayne/r_ground.webp');
      ctx.vfx.spawnBurst(hero.position, 0xc084fc, 14, 6, './assets/vfx/vayne/bats.webp');
      ctx.vfx.spawnPopup(hero.position, '终极时刻!', 'status');
      return true;
    }
  }
}
