import * as THREE from 'three';
import { vfxTextureBank } from '../assets/VfxTextureBank';
import type { CastPayload, CombatUnit } from '../types/combat';
import type { HeroEntity } from '../gameplay/HeroEntity';
import { isStructureKind, type CombatContext, type SkillWindupProfile } from '../gameplay/CombatContext';
import { pullUnitToward } from './executors/execHelpers';
import { execFiora, execJax, execMalphite, execNasus } from './executors/topExecutors';
import { execAhri, execAkali, execFizz, execKatarina } from './executors/midExecutors';
import {
  execAmumu,
  execJarvanIV,
  execKhazix,
  execMasterYi,
  execVi,
  execXinZhao,
} from './executors/jungleExecutors';
import {
  execAshe,
  execCaitlyn,
  execJinx,
  execLucian,
  execMissFortune,
} from './executors/adcExecutors';
import {
  execBlitzcrank,
  execLeona,
  execLulu,
  execNami,
  execSoraka,
  execThresh,
} from './executors/supportExecutors';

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

/** Triggers hero auto-attack including all 35 champions' empowered AA passives & Garen Q 0.14s lunge! */
export function executeAutoAttack(hero: HeroEntity, target: CombatUnit, ctx: CombatContext): void {
  if (!hero.alive || !target.alive || target.isUntargetable() || hero.isPolymorphed() || hero.isCharmed()) return;
  hero.cancelRecall();

  const dx = target.position.x - hero.position.x;
  const dz = target.position.z - hero.position.z;
  hero.facingYaw = Math.atan2(dx, dz);
  hero.attackCooldown = 1 / Math.max(0.4, hero.getAttackSpeed());

  const hidInit = hero.config.id;
  const isGarenQEmpowered = hidInit === 'garen' && hero.garenQBuffTimer > 0;
  const aaDur = Math.min(0.42, hero.attackCooldown * 0.8);
  let playedCustomAA = false;
  if (isGarenQEmpowered) {
    playedCustomAA = hero.animator?.playClipOnce('spell1', 0.45, 1.3) ?? false;
  } else if (hidInit === 'caitlyn' && (hero.getBuff('cait_headshot') > 0 || hero.getCounter('cait_aa_cnt') + 1 >= 5)) {
    playedCustomAA = hero.animator?.playClipOnce('passive', 0.42, 1.25) ?? false;
  } else if (hidInit === 'jinx' && hero.getBuff('jinx_rocket') > 0) {
    playedCustomAA = hero.animator?.playClipOnce('r_attack1', aaDur, 1.3) ?? false;
  } else if (hidInit === 'xin_zhao' && hero.getBuff('xin_q_buff') > 0 && hero.getCounter('xin_q_hits') === 1) {
    playedCustomAA = hero.animator?.playClipOnce('crit', 0.45, 1.3) ?? false;
  } else if (hidInit === 'lucian' && hero.getBuff('lucian_passive') > 0) {
    playedCustomAA = hero.animator?.playClipOnce('passive', 0.36, 1.3) ?? false;
  } else if (hidInit === 'master_yi' && hero.getCounter('yi_ds') + 1 >= 4) {
    playedCustomAA = hero.animator?.playClipOnce('passive', 0.38, 1.25) ?? false;
  } else if (hidInit === 'leona' && hero.getBuff('leona_w_active') > 0) {
    playedCustomAA = hero.animator?.playClipOnce('spell2_attack', 0.4, 1.2) ?? false;
  }
  if (!playedCustomAA) {
    hero.animator?.playOnce('attack', aaDur, 1.35);
  }

  const applyOnHitEffects = (victim: CombatUnit, garenQTriggered = false) => {
    if (!victim.alive) return;
    const baseAd = hero.getAttackDamage();
    let dmg = baseAd;
    const hid = hero.config.id;
    let isCritStrike = false;

    // Garen Q empowered silence cleave strike (Decisive Strike)
    if (hid === 'garen' && (garenQTriggered || hero.garenQBuffTimer > 0)) {
      hero.garenQBuffTimer = 0;
      dmg += 55 + hero.skillRanks.Q * 25;
      if (!isStructureKind(victim.kind)) {
        victim.addStatus({ id: 'garen_silence', type: 'silence', duration: 1.5, value: 1, sourceId: hero.uid });
        ctx.vfx.spawnPopup(victim.position, '沉默!', 'status');
      }
      ctx.vfx.spawnGroundDecal(victim.position, 2.4, 0xfde047, 0.5, './assets/vfx/garen/q_decal.webp');
      const sDir = normalizeDir(victim.position.x - hero.position.x, victim.position.z - hero.position.z, hero.facingYaw);
      ctx.vfx.spawnDirectionalHitSparks(victim.position, sDir.x, sDir.z, 0xfde047, true);
      ctx.triggerCameraShake?.(0.22, 0.16);
      ctx.playSfx('skill_impact', undefined, victim.position);
    }

    // Darius W Crippling Strike
    let isDariusW = false;
    if (hid === 'darius' && hero.dariusWBuffTimer > 0) {
      hero.dariusWBuffTimer = 0;
      isDariusW = true;
      dmg *= 1.55;
      victim.addStatus({ id: 'darius_w_slow', type: 'slow', duration: 1.25, value: 0.6 });
      ctx.vfx.spawnBurst(victim.position, 0xdc2626, 10, 5, './assets/vfx/darius/blood_splat.webp');
      ctx.playSfx('skill_impact', undefined, victim.position);
    }

    // Riven Runic Blade passive charges
    if (hid === 'riven' && hero.rivenPassiveCharges > 0) {
      hero.rivenPassiveCharges -= 1;
      dmg += 18 + hero.getAttackDamage() * 0.35;
      ctx.vfx.spawnBurst(victim.position, 0x34d399, 6, 4, './assets/vfx/riven/slash_green.webp');
    }

    // Vayne Q Tumble bonus
    if (hid === 'vayne' && hero.vayneQBuffTimer > 0) {
      hero.vayneQBuffTimer = 0;
      dmg += hero.getAttackDamage() * (0.55 + hero.skillRanks.Q * 0.08);
      ctx.vfx.spawnBurst(victim.position, 0xe2e8f0, 8, 5, './assets/vfx/vayne/e_glow.webp');
    }

    // --- 25 Expanded Champions Pre-Hit AA Modifiers ---
    let isNasusQ = false;
    if (hid === 'nasus' && hero.getBuff('nasus_q') > 0) {
      hero.setBuff('nasus_q', 0);
      isNasusQ = true;
      dmg += 35 + hero.skillRanks.Q * 22 + hero.getCounter('nasus_q_stacks');
      ctx.vfx.spawnBurst(victim.position, 0xa855f7, 12, 5.5, './assets/vfx/nasus/q_waves.webp');
      ctx.playSfx('skill_impact', undefined, victim.position);
    }

    if (hid === 'fiora' && hero.getBuff('fiora_e_charges') > 0 && hero.getCounter('fiora_e_hits') > 0) {
      const rem = hero.getCounter('fiora_e_hits');
      hero.setCounter('fiora_e_hits', rem - 1);
      if (rem === 2) {
        victim.addStatus({ id: 'fiora_e_slow', type: 'slow', duration: 1.0, value: 0.35, sourceId: hero.uid });
      } else {
        dmg *= 1.65;
        hero.setBuff('fiora_e_charges', 0);
        ctx.vfx.spawnPopup(victim.position, '必暴连刺!', 'status');
      }
    }

    let isBlitzE = false;
    if (hid === 'blitzcrank' && hero.getBuff('blitz_e') > 0) {
      hero.setBuff('blitz_e', 0);
      isBlitzE = true;
      dmg *= 1.9;
      ctx.playSfx('skill_impact', undefined, victim.position);
    }

    if (hid === 'jinx' && hero.getBuff('jinx_rocket') > 0) {
      dmg *= 1.15;
    }

    if (hid === 'ashe') {
      if (victim.statuses.some((s) => s.type === 'slow')) dmg *= 1.15;
      if (hero.getBuff('ashe_q') > 0) dmg *= 1.25;
    }

    if (hid === 'caitlyn') {
      const hs = hero.getCounter('cait_aa_cnt') + 1;
      if (hero.getBuff('cait_headshot') > 0 || hs >= 5) {
        hero.setBuff('cait_headshot', 0);
        hero.setCounter('cait_aa_cnt', 0);
        dmg *= 1.65;
        ctx.vfx.spawnBurst(victim.position, 0xfde047, 12, 5.5, './assets/vfx/caitlyn/q_shot.webp');
        ctx.vfx.spawnPopup(victim.position, '爆头!', 'status');
      } else {
        hero.setCounter('cait_aa_cnt', hs);
      }
    }

    if (hid === 'miss_fortune' && !isStructureKind(victim.kind)) {
      if (hero.heroStrings.mf_last_target !== victim.uid) {
        hero.heroStrings.mf_last_target = victim.uid;
        dmg *= 1.5;
        ctx.vfx.spawnBurst(victim.position, 0xfacc15, 8, 4.5, './assets/vfx/miss_fortune/w_blast.webp');
      }
    }

    if (hid === 'jarvan_iv' && !isStructureKind(victim.kind) && !victim.marks.j4_passive_cd) {
      victim.marks.j4_passive_cd = { remaining: 6.0, sourceId: hero.uid };
      dmg += Math.max(25, Math.round(victim.hp * 0.08));
      ctx.vfx.spawnBurst(victim.position, 0xfacc15, 10, 5, './assets/vfx/jarvan_iv/r_cracks.webp');
    }

    if (dmg >= baseAd * 1.42) {
      isCritStrike = true;
    }
    const sfxKey = isCritStrike ? 'attack_crit' : hero.config.stats.isRanged ? 'attack_ranged' : 'attack_melee';
    ctx.playSfx(sfxKey, undefined, hero.position);
    if (hero === ctx.getLocalPlayerHero()) {
      ctx.playHeroCombatVo(hero.config.id, 'attack');
    }

    const res = ctx.dealDamage(hero, victim, dmg, 'physical', { isAutoAttack: true, isCrit: isCritStrike });
    if (isDariusW && res.killed) {
      hero.cooldowns.W *= 0.45;
    }
    if (isNasusQ && res.killed) {
      const gain = victim.kind === 'hero' ? 20 : 8;
      hero.setCounter('nasus_q_stacks', hero.getCounter('nasus_q_stacks') + gain);
      ctx.vfx.spawnPopup(hero.position, `汲魂 +${gain} (${hero.getCounter('nasus_q_stacks')})`, 'gold');
    }
    if (isBlitzE && victim.alive && !isStructureKind(victim.kind)) {
      victim.addStatus({ id: 'blitz_e_ku', type: 'knockup', duration: 1.0, value: 1, sourceId: hero.uid });
      ctx.vfx.spawnBurst(victim.position, 0xfacc15, 14, 6, './assets/vfx/blitzcrank/r_lightning.webp');
      ctx.vfx.spawnPopup(victim.position, '冲天铁拳!', 'status');
    }

    // --- 25 Expanded Champions Post-Hit On-Hit Passives ---
    // Malphite W Thunderclap splash
    if (hid === 'malphite' && hero.getBuff('malphite_w') > 0 && !isStructureKind(victim.kind)) {
      const splash = 28 + hero.armor * 0.35 + hero.getAbilityPower() * 0.2;
      ctx.vfx.spawnRing(victim.position, 0.3, 2.8, 0xf59e0b, 0.28, './assets/vfx/malphite/w_shockwave.webp');
      for (const e of ctx.getEnemyUnits(hero.team)) {
        if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(victim.position) <= 2.9 + e.radius) {
          ctx.dealDamage(hero, e, splash, 'magic', { skillTag: 'malphite_w' });
        }
      }
    }

    // Jax Passive AS + W Empower + R 3rd-hit slam
    if (hid === 'jax') {
      hero.setCounter('jax_passive', Math.min(6, hero.getCounter('jax_passive') + 1));
      hero.setBuff('jax_passive_timer', 3.0);
      if (hero.getBuff('jax_w') > 0 && victim.alive) {
        hero.setBuff('jax_w', 0);
        const wDmg = 55 + hero.getAbilityPower() * 0.6 + (hero.skillRanks.W - 1) * 32;
        ctx.dealDamage(hero, victim, wDmg, 'magic', { skillTag: 'jax_w' });
        ctx.vfx.spawnBurst(victim.position, 0xfacc15, 12, 5.5, './assets/vfx/jax/e_glow.webp');
      }
      if (hero.skillRanks.R > 0 && victim.alive && !isStructureKind(victim.kind)) {
        const cnt = hero.getCounter('jax_r_hits') + 1;
        if (cnt >= 3) {
          hero.setCounter('jax_r_hits', 0);
          const rDmg = 95 + hero.getAbilityPower() * 0.65 + (hero.skillRanks.R - 1) * 45;
          ctx.dealDamage(hero, victim, rDmg, 'magic', { skillTag: 'jax_r_3rd' });
          ctx.vfx.spawnRing(victim.position, 0.3, 2.3, 0xf59e0b, 0.3, './assets/vfx/jax/e_smokering.webp');
        } else {
          hero.setCounter('jax_r_hits', cnt);
        }
      }
    }

    // Akali Assassin's Mark passive
    if (hid === 'akali' && hero.getBuff('akali_passive') > 0 && victim.alive) {
      hero.setBuff('akali_passive', 0);
      const bonus = 48 + hero.level * 8 + hero.getAbilityPower() * 0.5 + hero.getAttackDamage() * 0.35;
      ctx.dealDamage(hero, victim, bonus, 'magic', { skillTag: 'akali_passive' });
      ctx.vfx.spawnBurst(victim.position, 0x34d399, 10, 5, './assets/vfx/akali/q_swipe.webp');
    }

    // Fizz W Seastone Trident
    if (hid === 'fizz' && hero.getBuff('fizz_w') > 0 && victim.alive) {
      hero.setBuff('fizz_w', 0);
      const wDmg = 55 + hero.getAbilityPower() * 0.55 + (hero.skillRanks.W - 1) * 28;
      const wRes = ctx.dealDamage(hero, victim, wDmg, 'magic', { skillTag: 'fizz_w' });
      ctx.vfx.spawnBurst(victim.position, 0x0ea5e9, 10, 5, './assets/vfx/fizz/blast_ring.webp');
      if (wRes.killed && victim.kind === 'minion') {
        hero.cooldowns.W *= 0.4;
        hero.resource = Math.min(hero.maxResource, hero.resource + 30);
      }
    }

    // Master Yi Double Strike + Q CDR + E Wuju True Damage
    if (hid === 'master_yi') {
      if (hero.cooldowns.Q > 0) hero.cooldowns.Q = Math.max(0, hero.cooldowns.Q - 1.0);
      if (hero.getBuff('yi_e_true') > 0 && victim.alive && !isStructureKind(victim.kind)) {
        const trueBonus = 28 + hero.getAttackDamage() * 0.32 + (hero.skillRanks.E - 1) * 14;
        ctx.dealDamage(hero, victim, trueBonus, 'true', { skillTag: 'yi_e' });
      }
      const yiHits = hero.getCounter('yi_ds') + 1;
      if (yiHits >= 4 && victim.alive) {
        hero.setCounter('yi_ds', 0);
        ctx.dealDamage(hero, victim, Math.round(hero.getAttackDamage() * 0.55), 'physical', { skillTag: 'yi_double' });
        ctx.vfx.spawnBurst(victim.position, 0xfde047, 8, 5, './assets/vfx/master_yi/q_slash.webp');
      } else {
        hero.setCounter('yi_ds', yiHits);
      }
    }

    // Vi W Denting Blows 3-hit proc
    if (hid === 'vi' && victim.alive && !isStructureKind(victim.kind)) {
      const viCnt = (victim.marks.vi_w?.data?.stacks ?? 0) + 1;
      if (viCnt >= 3) {
        delete victim.marks.vi_w;
        const pctDmg = Math.max(45, Math.round(victim.maxHp * 0.065 + hero.getAttackDamage() * 0.3));
        ctx.dealDamage(hero, victim, pctDmg, 'physical', { skillTag: 'vi_w_3rd' });
        hero.setBuff('vi_w_as', 4.0);
        ctx.vfx.spawnRing(victim.position, 0.3, 2.3, 0xec4899, 0.32, './assets/vfx/vi/w_shred.webp');
        ctx.vfx.spawnPopup(victim.position, '破甲三环!', 'status');
      } else {
        victim.marks.vi_w = { remaining: 4.0, sourceId: hero.uid, data: { stacks: viCnt } };
      }
    }

    // Amumu Passive Curse on AA
    if (hid === 'amumu' && victim.alive && !isStructureKind(victim.kind)) {
      victim.marks.amumu_curse = { remaining: 3.5, sourceId: hero.uid };
    }

    // Kha'Zix Unseen Threat
    if (hid === 'khazix' && (hero.inBrush || hero.getBuff('khazix_passive') > 0) && victim.alive && !isStructureKind(victim.kind)) {
      hero.setBuff('khazix_passive', 0);
      const bonus = 35 + hero.level * 9 + hero.getAttackDamage() * 0.35;
      ctx.dealDamage(hero, victim, bonus, 'magic', { skillTag: 'khazix_passive' });
      victim.addStatus({ id: 'khazix_pass_slow', type: 'slow', duration: 2.0, value: 0.35, sourceId: hero.uid });
    }

    // Xin Zhao Passive 3rd-hit heal + Q Three Talon Strike knockup
    if (hid === 'xin_zhao') {
      const xp = hero.getCounter('xin_passive') + 1;
      if (xp >= 3) {
        hero.setCounter('xin_passive', 0);
        const healAmt = Math.round(28 + hero.level * 5 + hero.getAttackDamage() * 0.15);
        hero.heal(healAmt);
        if (victim.alive) ctx.dealDamage(hero, victim, 24 + hero.getAttackDamage() * 0.25, 'physical', { skillTag: 'xin_passive' });
      } else {
        hero.setCounter('xin_passive', xp);
      }
      if (hero.getBuff('xin_q_buff') > 0 && hero.getCounter('xin_q_hits') > 0 && victim.alive) {
        const rem = hero.getCounter('xin_q_hits');
        hero.setCounter('xin_q_hits', rem - 1);
        hero.cooldowns.W = Math.max(0, hero.cooldowns.W - 1.0);
        hero.cooldowns.E = Math.max(0, hero.cooldowns.E - 1.0);
        ctx.dealDamage(hero, victim, 26 + hero.getAttackDamage() * 0.32, 'physical', { skillTag: 'xin_q' });
        if (rem === 1 && !isStructureKind(victim.kind)) {
          hero.setBuff('xin_q_buff', 0);
          victim.addStatus({ id: 'xin_q_ku', type: 'knockup', duration: 0.85, value: 1, sourceId: hero.uid });
          ctx.vfx.spawnDirectionalHitSparks(victim.position, Math.sin(hero.facingYaw), Math.cos(hero.facingYaw), 0x60a5fa, true);
          ctx.triggerCameraShake?.(0.16, 0.12);
          ctx.vfx.spawnPopup(victim.position, '挑飞!', 'status');
        }
      }
    }

    // Jinx Q Fishbones AoE Splash
    if (hid === 'jinx' && hero.getBuff('jinx_rocket') > 0) {
      ctx.vfx.spawnRing(victim.position, 0.3, 2.7, 0xec4899, 0.28, './assets/vfx/jinx/q_ring.webp');
      for (const e of ctx.getEnemyUnits(hero.team)) {
        if (e.alive && e.uid !== victim.uid && !isStructureKind(e.kind) && e.position.distanceTo(victim.position) <= 2.7 + e.radius) {
          ctx.dealDamage(hero, e, Math.round(hero.getAttackDamage() * 0.85), 'physical', { skillTag: 'jinx_q_aoe' });
        }
      }
    }

    // Ashe Frost Shot Slow
    if (hid === 'ashe' && victim.alive && !isStructureKind(victim.kind)) {
      victim.addStatus({ id: 'ashe_frost', type: 'slow', duration: 1.8, value: 0.22, sourceId: hero.uid });
    }

    // Lucian Lightslinger Double Shot + W speed proc
    if (hid === 'lucian') {
      if (hero.getBuff('lucian_passive') > 0 && victim.alive) {
        hero.setBuff('lucian_passive', 0);
        hero.cooldowns.E = Math.max(0, hero.cooldowns.E - 1.5);
        ctx.dealDamage(hero, victim, Math.round(hero.getAttackDamage() * 0.58), 'physical', { skillTag: 'lucian_double' });
        ctx.vfx.spawnBurst(victim.position, 0xe0f2fe, 8, 5, './assets/vfx/lucian/q_beam.webp');
      }
      if (victim.marks.lucian_w) {
        hero.addStatus({ id: 'lucian_w_ms', type: 'haste', duration: 1.4, value: 0.32 });
      }
    }

    // Leona Q Shield of Daybreak Stun
    if (hid === 'leona' && hero.getBuff('leona_q') > 0 && victim.alive) {
      hero.setBuff('leona_q', 0);
      const qDmg = 45 + hero.getAbilityPower() * 0.35 + (hero.skillRanks.Q - 1) * 24;
      ctx.dealDamage(hero, victim, qDmg, 'magic', { skillTag: 'leona_q' });
      if (!isStructureKind(victim.kind)) {
        victim.addStatus({ id: 'leona_q_stun', type: 'stun', duration: 1.15, value: 1, sourceId: hero.uid });
        victim.marks.leona_sunlight = { remaining: 3.5, sourceId: hero.uid };
        ctx.vfx.spawnPopup(victim.position, '盾晕!', 'status');
      }
    }

    // Nami E Tidecaller's Blessing (works on Nami OR buffed ally!)
    if (hero.getBuff('nami_e_buff') > 0 && hero.getCounter('nami_e_charges') > 0 && victim.alive && !isStructureKind(victim.kind)) {
      hero.setCounter('nami_e_charges', hero.getCounter('nami_e_charges') - 1);
      ctx.dealDamage(hero, victim, 38 + hero.level * 5, 'magic', { skillTag: 'nami_e' });
      victim.addStatus({ id: 'nami_e_slow', type: 'slow', duration: 1.2, value: 0.3, sourceId: hero.uid });
    }

    // Lulu Passive Pix magic bolts
    if (hid === 'lulu' && victim.alive && !isStructureKind(victim.kind)) {
      ctx.dealDamage(hero, victim, 18 + hero.level * 4 + hero.getAbilityPower() * 0.15, 'magic', {
        skillTag: 'lulu_pix',
        suppressPopup: true,
      });
    }

    // Darius passive bleed
    if (hid === 'darius') {
      hero.applyDariusBleed(victim);
      ctx.vfx.spawnBurst(victim.position, 0xdc2626, 4, 3.5, './assets/vfx/darius/bleed_drop.webp');
    }

    // Zed Contempt for the Weak (<50% HP bonus magic dmg)
    if (hid === 'zed' && victim.alive && victim.hp / victim.maxHp < 0.5 && !isStructureKind(victim.kind)) {
      ctx.dealDamage(hero, victim, victim.maxHp * 0.06, 'magic', { skillTag: 'zed_passive' });
    }

    // Vayne W Silver Bolts 3-ring max-HP true damage (requires W learned!)
    if (hid === 'vayne' && hero.skillRanks.W > 0 && victim.alive && !isStructureKind(victim.kind)) {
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
    // Dedicated official AA projectile textures & shapes for all 13 ranged champions (+ Thresh chain)
    const RANGED_AA_VFX: Record<string, { tex: string; color: number; shape?: 'bolt' | 'orb' }> = {
      ezreal: { tex: './assets/vfx/ezreal/q_trail.webp', color: 0x38bdf8, shape: 'bolt' },
      annie: { tex: './assets/vfx/annie/q_flames.webp', color: 0xf97316, shape: 'orb' },
      lux: { tex: './assets/vfx/lux/q_trail.webp', color: 0xfef08a, shape: 'orb' },
      vayne: { tex: './assets/vfx/vayne/e_glow.webp', color: 0xe2e8f0, shape: 'bolt' },
      ahri: { tex: './assets/vfx/ahri/orb.webp', color: 0x60a5fa, shape: 'orb' },
      jinx: { tex: hero.getBuff('jinx_rocket') > 0 ? './assets/vfx/jinx/r_rocket.webp' : './assets/vfx/jinx/w_zap.webp', color: hero.getBuff('jinx_rocket') > 0 ? 0xf43f5e : 0xfacc15, shape: 'bolt' },
      ashe: { tex: './assets/vfx/ashe/arrow.webp', color: 0x7dd3fc, shape: 'bolt' },
      caitlyn: { tex: './assets/vfx/caitlyn/q_shot.webp', color: 0xfde047, shape: 'bolt' },
      miss_fortune: { tex: './assets/vfx/miss_fortune/w_blast.webp', color: 0xfb923c, shape: 'bolt' },
      lucian: { tex: './assets/vfx/lucian/q_beam.webp', color: 0xe0f2fe, shape: 'bolt' },
      nami: { tex: './assets/vfx/nami/w_water.webp', color: 0x2dd4bf, shape: 'orb' },
      lulu: { tex: './assets/vfx/lulu/q_trail.webp', color: 0xd946ef, shape: 'orb' },
      soraka: { tex: './assets/vfx/soraka/q_star.webp', color: 0xfef08a, shape: 'orb' },
      thresh: { tex: './assets/vfx/thresh/q_hook.webp', color: 0x34d399, shape: 'bolt' },
    };
    const aaStyle = RANGED_AA_VFX[hero.config.id] ?? {
      tex: './assets/vfx/common/hit_phys.webp',
      color: hero.config.stats.projectileColor ?? 0xfef08a,
      shape: 'bolt' as const,
    };
    ctx.spawnProjectile({
      team: hero.team,
      owner: hero,
      origin: hero.position.clone().add(new THREE.Vector3(0, 1.15, 0)),
      dirX: dir.x,
      dirZ: dir.z,
      speed: hero.config.stats.projectileSpeed ?? 23,
      maxRange: hero.getEffectiveAttackRange() + 3,
      radius: 0.4,
      color: hero.config.stats.projectileColor ?? aaStyle.color,
      kind: 'homing',
      target,
      shape: aaStyle.shape ?? 'bolt',
      scale: 0.9,
      vfxTex: aaStyle.tex,
      onHit: (victim) => applyOnHitEffects(victim),
    });
  } else {
    const MELEE_SLASH_VFX: Record<string, string> = {
      yasuo: './assets/vfx/yasuo/weapon_trail.webp',
      garen: './assets/vfx/garen/aa_slash.webp',
      riven: './assets/vfx/riven/q_slash.webp',
      zed: './assets/vfx/zed/e_slash.webp',
      darius: './assets/vfx/darius/q_spin.webp',
      fiora: './assets/vfx/fiora/q_slash.webp',
      akali: './assets/vfx/akali/q_swipe.webp',
      katarina: './assets/vfx/katarina/dagger_slash.webp',
      master_yi: './assets/vfx/master_yi/q_slash.webp',
      khazix: './assets/vfx/khazix/q_slash.webp',
      xin_zhao: './assets/vfx/xin_zhao/w_wave.webp',
    };
    const slashTex = MELEE_SLASH_VFX[hero.config.id] ?? './assets/vfx/common/hit_phys.webp';

    // Authentic Wild Rift Garen Q: snappy 0.14s forward lunge leap before golden silence cleave!
    if (isGarenQEmpowered) {
      hero.garenQBuffTimer = 0;
      const distToTarget = Math.hypot(dx, dz);
      const stopGap = hero.radius + target.radius + 0.45;
      const dir = normalizeDir(dx, dz, hero.facingYaw);
      if (distToTarget > stopGap + 0.25) {
        const lungeDist = Math.max(0.2, distToTarget - stopGap);
        const lungeDest = hero.position.clone().add(new THREE.Vector3(dir.x * lungeDist, 0, dir.z * lungeDist));
        ctx.clampToArena(lungeDest, hero.radius, hero.team);
        const lungeSpeed = Math.max(18, lungeDist / 0.14);
        ctx.playSfx('skill_dash', undefined, hero.position);
        hero.startDash(lungeDest, lungeSpeed, () => {
          if (!target.alive) return;
          ctx.vfx.spawnSlashArc(
            hero.position,
            Math.sin(hero.facingYaw),
            Math.cos(hero.facingYaw),
            3.1,
            0xfde047,
            0.26,
            slashTex,
          );
          applyOnHitEffects(target, true);
        });
        return;
      }
      ctx.vfx.spawnSlashArc(
        hero.position,
        Math.sin(hero.facingYaw),
        Math.cos(hero.facingYaw),
        3.1,
        0xfde047,
        0.26,
        slashTex,
      );
      applyOnHitEffects(target, true);
      return;
    }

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
 * Authentic Wild Rift per-skill cast windup & backswing profiles (D4).
 * Self-buffs, shields, dashes, and recasts stay 0ms (omitted) for crisp mobile responsiveness.
 * Ultimates carry `uninterruptible: true` so mid-windup CC never cancels iconic R casts.
 */
export const SKILL_WINDUP_PROFILES: Record<string, SkillWindupProfile> = {
  // Original 10
  'yasuo:Q': { windupSec: 0.15, backswingSec: 0.12 },
  'yasuo:R': { windupSec: 0.2, uninterruptible: true, label: '狂风绝息斩', requiresTarget: { range: 13.5, airborneOnly: true } },
  'lee_sin:Q': { windupSec: 0.18, backswingSec: 0.14 },
  'lee_sin:R': { windupSec: 0.22, uninterruptible: true, label: '猛龙摆尾', requiresTarget: { range: 5.2, preferHero: true } },
  'ezreal:Q': { windupSec: 0.16, backswingSec: 0.12 },
  'ezreal:W': { windupSec: 0.16, backswingSec: 0.12 },
  'ezreal:R': { windupSec: 0.55, uninterruptible: true, label: '精准弹幕 · 蓄力', clipName: 'spell4', telegraphKind: 'line', telegraphColor: 0xfbbf24, telegraphRange: 22.0 },
  'garen:R': { windupSec: 0.32, uninterruptible: true, label: '德玛西亚正义', clipName: 'spell4', requiresTarget: { range: 6.8, preferHero: true } },
  'annie:Q': { windupSec: 0.18, backswingSec: 0.14, requiresTarget: { range: 9.0, preferHero: false } },
  'annie:W': { windupSec: 0.18, backswingSec: 0.14 },
  'annie:R': { windupSec: 0.24, uninterruptible: true, label: '提伯斯之怒' },
  'lux:Q': { windupSec: 0.22, backswingSec: 0.16, clipName: 'spell1' },
  'zed:Q': { windupSec: 0.18, backswingSec: 0.12 },
  'zed:R': { windupSec: 0.2, uninterruptible: true, label: '瞬狱影杀阵', requiresTarget: { range: 9.6, heroOnly: true, preferHero: true } },
  'riven:W': { windupSec: 0.16, backswingSec: 0.12 },
  'riven:R': { windupSec: 0.18, uninterruptible: true },
  'darius:E': { windupSec: 0.22, backswingSec: 0.15, clipName: 'spell3' },
  'darius:R': { windupSec: 0.3, uninterruptible: true, label: '诺克萨斯断头台', clipName: 'spell4', requiresTarget: { range: 6.2, heroOnly: true, preferHero: true } },
  'vayne:E': { windupSec: 0.2, backswingSec: 0.14, requiresTarget: { range: 8.2, preferHero: true } },
  // Top (+4)
  'malphite:Q': { windupSec: 0.2, backswingSec: 0.14, requiresTarget: { range: 9.5, preferHero: true } },
  'malphite:E': { windupSec: 0.18, backswingSec: 0.14 },
  'malphite:R': { windupSec: 0.14, uninterruptible: true, label: '势不可挡' },
  'fiora:R': { windupSec: 0.18, uninterruptible: true, requiresTarget: { range: 7.8, heroOnly: true, preferHero: true } },
  'nasus:W': { windupSec: 0.18, backswingSec: 0.14, requiresTarget: { range: 9.2, preferHero: true } },
  'nasus:E': { windupSec: 0.2, backswingSec: 0.14 },
  // Mid (+4)
  'ahri:Q': { windupSec: 0.18, backswingSec: 0.12 },
  'ahri:E': { windupSec: 0.22, backswingSec: 0.14 },
  'akali:Q': { windupSec: 0.16, backswingSec: 0.12 },
  'akali:E': { windupSec: 0.16, backswingSec: 0.12 },
  'katarina:Q': { windupSec: 0.18, backswingSec: 0.12, requiresTarget: { range: 8.8, preferHero: true } },
  'fizz:R': { windupSec: 0.22, uninterruptible: true, label: '巨鲨强袭' },
  // Jungle (+6)
  'vi:Q': { windupSec: 0.18, backswingSec: 0.14, clipName: 'spell1_run' },
  'vi:R': { windupSec: 0.22, uninterruptible: true, label: '天霸横空烈轰', requiresTarget: { range: 10.6, heroOnly: true, preferHero: true } },
  'amumu:Q': { windupSec: 0.22, backswingSec: 0.14, clipName: 'spell1', telegraphKind: 'line', telegraphColor: 0x4ade80, telegraphRange: 11.4 },
  'amumu:R': { windupSec: 0.22, uninterruptible: true, label: '木乃伊之咒' },
  'khazix:Q': { windupSec: 0.15, backswingSec: 0.12, requiresTarget: { range: 4.6, preferHero: true } },
  'khazix:W': { windupSec: 0.18, backswingSec: 0.12 },
  'xin_zhao:W': { windupSec: 0.24, backswingSec: 0.14 },
  'xin_zhao:R': { windupSec: 0.22, uninterruptible: true, label: '新月护卫' },
  'jarvan_iv:Q': { windupSec: 0.22, backswingSec: 0.14 },
  'jarvan_iv:R': { windupSec: 0.22, uninterruptible: true, label: '天崩地裂', requiresTarget: { range: 8.8, heroOnly: true, preferHero: true } },
  // ADC (+5)
  'jinx:W': { windupSec: 0.36, backswingSec: 0.16, label: '震荡电磁波', telegraphKind: 'jinx_w', telegraphColor: 0x38bdf8, telegraphRange: 13.8 },
  'jinx:R': { windupSec: 0.42, uninterruptible: true, label: '超究极死神飞弹', telegraphKind: 'line', telegraphColor: 0xec4899, telegraphRange: 18.0 },
  'ashe:W': { windupSec: 0.2, backswingSec: 0.14 },
  'ashe:R': { windupSec: 0.28, uninterruptible: true, label: '魔法水晶箭' },
  'caitlyn:Q': { windupSec: 0.3, backswingSec: 0.16, telegraphKind: 'line', telegraphColor: 0xa78bfa, telegraphRange: 12.4 },
  'caitlyn:R': { windupSec: 0.75, uninterruptible: true, label: '让子弹飞 · 锁定', clipName: 'spell4', telegraphKind: 'caitlyn_r', telegraphColor: 0xef4444, telegraphRange: 20.0, requiresTarget: { range: 20.0, heroOnly: true, preferHero: true } },
  'miss_fortune:Q': { windupSec: 0.18, backswingSec: 0.14 },
  'miss_fortune:E': { windupSec: 0.18, backswingSec: 0.14 },
  'lucian:Q': { windupSec: 0.2, backswingSec: 0.14 },
  'lucian:W': { windupSec: 0.18, backswingSec: 0.12 },
  // Support (+6)
  'blitzcrank:Q': { windupSec: 0.24, backswingSec: 0.18, label: '机械飞爪', clipName: 'spell1', telegraphKind: 'line', telegraphColor: 0xfacc15, telegraphRange: 12.0 },
  'blitzcrank:R': { windupSec: 0.2, uninterruptible: true, label: '静电力场' },
  'thresh:Q': { windupSec: 0.34, backswingSec: 0.2, label: '死亡判决 · 甩钩', clipName: 'spell1_grab', telegraphKind: 'line', telegraphColor: 0x2dd4bf, telegraphRange: 11.6 },
  'thresh:E': { windupSec: 0.2, backswingSec: 0.14 },
  'thresh:R': { windupSec: 0.26, uninterruptible: true, label: '幽冥监牢' },
  'leona:E': { windupSec: 0.2, backswingSec: 0.14, telegraphKind: 'line', telegraphColor: 0xfb923c, telegraphRange: 10.2 },
  'leona:R': { windupSec: 0.22, uninterruptible: true, label: '日炎耀斑' },
  'nami:Q': { windupSec: 0.22, backswingSec: 0.14 },
  'nami:R': { windupSec: 0.32, uninterruptible: true, label: '怒涛之啸' },
  'lulu:Q': { windupSec: 0.18, backswingSec: 0.12 },
  'soraka:Q': { windupSec: 0.2, backswingSec: 0.14 },
  'soraka:E': { windupSec: 0.2, backswingSec: 0.14 },
  'soraka:R': { windupSec: 0.24, uninterruptible: true, label: '祈愿' },
};

/** Returns the active windup profile for a skill cast, or null for instant skills, recasts, and Yasuo EQ */
export function getSkillWindupProfile(hero: HeroEntity, payload: CastPayload): SkillWindupProfile | null {
  if (hero.recasts[payload.slot]) return null;
  if (hero.config.id === 'yasuo' && payload.slot === 'Q' && (hero.isDashing() || hero.getBuff('yasuo_e_dash') > 0)) {
    return null;
  }
  const p = SKILL_WINDUP_PROFILES[`${hero.config.id}:${payload.slot}`];
  return p && p.windupSec > 0 ? p : null;
}

/** Pre-validates target requirements before queuing a PendingSkillCast so targeted skills never burn windup on air */
export function prevalidateSkillTarget(
  hero: HeroEntity,
  payload: CastPayload,
  profile: SkillWindupProfile,
  ctx: CombatContext,
): { valid: boolean; targetUnit?: CombatUnit | null } {
  const req = profile.requiresTarget;
  if (!req) return { valid: true, targetUnit: payload.targetUnit ?? null };
  const dir = normalizeDir(payload.dirX, payload.dirZ, hero.facingYaw);
  if (req.airborneOnly) {
    const airborne = ctx
      .getEnemyUnits(hero.team)
      .find((u) => u.alive && !isStructureKind(u.kind) && u.isAirborne() && u.position.distanceTo(hero.position) <= req.range);
    return { valid: Boolean(airborne), targetUnit: airborne ?? null };
  }
  if (
    payload.targetUnit &&
    payload.targetUnit.alive &&
    !payload.targetUnit.isUntargetable() &&
    payload.targetUnit.team !== hero.team &&
    (!req.heroOnly || payload.targetUnit.kind === 'hero') &&
    payload.targetUnit.position.distanceTo(hero.position) <= req.range + payload.targetUnit.radius + 0.5
  ) {
    return { valid: true, targetUnit: payload.targetUnit };
  }
  const found = findBestEnemyInDirection(hero, ctx, dir.x, dir.z, req.range, req.preferHero ?? true, false);
  if (!found || (req.heroOnly && found.kind !== 'hero')) {
    return { valid: false, targetUnit: null };
  }
  return { valid: true, targetUnit: found };
}

/**
 * Public skill cast entrypoint: routes through deterministic PendingSkillCast windup scheduler when available
 * and `payload.skipWindup` is not set; otherwise executes `executeHeroSkillBody` immediately.
 */
export function executeHeroSkill(hero: HeroEntity, payload: CastPayload, ctx: CombatContext): boolean {
  if (!payload.skipWindup && !hero.canCastSkill(payload.slot, ctx)) return false;

  if (!payload.skipWindup && ctx.scheduleSkillWindup) {
    const profile = getSkillWindupProfile(hero, payload);
    if (profile && profile.windupSec > 0) {
      const check = prevalidateSkillTarget(hero, payload, profile, ctx);
      if (!check.valid) return false;
      const enrichedPayload: CastPayload = check.targetUnit
        ? { ...payload, targetUnit: check.targetUnit }
        : payload;
      return ctx.scheduleSkillWindup(hero, enrichedPayload, profile);
    }
  }

  return executeHeroSkillBody(hero, payload, ctx);
}

/**
 * Executes ALL 35 heroes × 4 skills (140 distinct authentic Wild Rift mechanics!).
 * Called directly by `executeHeroSkill` or by Wave 2 `GameWorld` when a queued `PendingSkillCast` finishes windup.
 */
export function executeHeroSkillBody(hero: HeroEntity, payload: CastPayload, ctx: CombatContext): boolean {
  if (!hero.alive) return false;
  if (!payload.skipWindup && !hero.canCastSkill(payload.slot, ctx)) return false;

  const slot = payload.slot;
  const cfg = hero.config.skills[slot];
  const isRecast = Boolean(hero.recasts[slot]);

  const prevResource = hero.resource;
  const prevYaw = hero.facingYaw;
  const dir = normalizeDir(payload.dirX, payload.dirZ, hero.facingYaw);
  if (cfg.indicatorType !== 'self') {
    hero.facingYaw = Math.atan2(dir.x, dir.z);
  }

  // Tentatively deduct primary cast cost (skipped if windup scheduler already reserved it; rolled back on !ok)
  if (!isRecast && !payload.skipWindup && cfg.cost > 0) {
    hero.resource = Math.max(0, hero.resource - cfg.cost);
  }

  let ok = false;
  const castAudio = { heroId: hero.config.id, slot, consumed: false };
  ctx.setAudioOrigin(hero.position);
  ctx.setActiveSkillCastAudio(castAudio);
  try {
    switch (hero.config.id) {
      // Original 10
      case 'yasuo':
        ok = execYasuo(hero, payload, dir, ctx);
        break;
      case 'lee_sin':
        ok = execLeeSin(hero, payload, dir, ctx);
        break;
      case 'ezreal':
        ok = execEzreal(hero, payload, dir, ctx);
        break;
      case 'garen':
        ok = execGaren(hero, payload, dir, ctx);
        break;
      case 'annie':
        ok = execAnnie(hero, payload, dir, ctx);
        break;
      case 'lux':
        ok = execLux(hero, payload, dir, ctx);
        break;
      case 'zed':
        ok = execZed(hero, payload, dir, ctx);
        break;
      case 'riven':
        ok = execRiven(hero, payload, dir, ctx);
        break;
      case 'darius':
        ok = execDarius(hero, payload, dir, ctx);
        break;
      case 'vayne':
        ok = execVayne(hero, payload, dir, ctx);
        break;
      // Top (+4)
      case 'malphite':
        ok = execMalphite(hero, payload, dir, ctx);
        break;
      case 'fiora':
        ok = execFiora(hero, payload, dir, ctx);
        break;
      case 'jax':
        ok = execJax(hero, payload, dir, ctx);
        break;
      case 'nasus':
        ok = execNasus(hero, payload, dir, ctx);
        break;
      // Mid (+4)
      case 'ahri':
        ok = execAhri(hero, payload, dir, ctx);
        break;
      case 'akali':
        ok = execAkali(hero, payload, dir, ctx);
        break;
      case 'katarina':
        ok = execKatarina(hero, payload, dir, ctx);
        break;
      case 'fizz':
        ok = execFizz(hero, payload, dir, ctx);
        break;
      // Jungle (+6)
      case 'master_yi':
        ok = execMasterYi(hero, payload, dir, ctx);
        break;
      case 'vi':
        ok = execVi(hero, payload, dir, ctx);
        break;
      case 'amumu':
        ok = execAmumu(hero, payload, dir, ctx);
        break;
      case 'khazix':
        ok = execKhazix(hero, payload, dir, ctx);
        break;
      case 'xin_zhao':
        ok = execXinZhao(hero, payload, dir, ctx);
        break;
      case 'jarvan_iv':
        ok = execJarvanIV(hero, payload, dir, ctx);
        break;
      // ADC (+5)
      case 'jinx':
        ok = execJinx(hero, payload, dir, ctx);
        break;
      case 'ashe':
        ok = execAshe(hero, payload, dir, ctx);
        break;
      case 'caitlyn':
        ok = execCaitlyn(hero, payload, dir, ctx);
        break;
      case 'miss_fortune':
        ok = execMissFortune(hero, payload, dir, ctx);
        break;
      case 'lucian':
        ok = execLucian(hero, payload, dir, ctx);
        break;
      // Support (+6)
      case 'blitzcrank':
        ok = execBlitzcrank(hero, payload, dir, ctx);
        break;
      case 'thresh':
        ok = execThresh(hero, payload, dir, ctx);
        break;
      case 'leona':
        ok = execLeona(hero, payload, dir, ctx);
        break;
      case 'nami':
        ok = execNami(hero, payload, dir, ctx);
        break;
      case 'lulu':
        ok = execLulu(hero, payload, dir, ctx);
        break;
      case 'soraka':
        ok = execSoraka(hero, payload, dir, ctx);
        break;
    }
  } finally {
    ctx.setActiveSkillCastAudio(null);
    ctx.setAudioOrigin(null);
  }

  if (!ok) {
    // Full transactional rollback: zero Mana/Energy burned, Recall preserved, no fake animation!
    hero.resource = prevResource;
    hero.facingYaw = prevYaw;
    return false;
  }

  // Ensure every successful Q/W/E/R cast plays its genuine champion Wwise SFX even if the executor didn't call ctx.playSfx
  if (!castAudio.consumed) {
    ctx.playHeroSkillSfx(hero.config.id, slot, slot === 'R' ? 'skill_ult' : 'skill_slash', hero.position);
  }
  if (slot === 'R' && hero === ctx.getLocalPlayerHero()) {
    ctx.playHeroCombatVo(hero.config.id, 'ult');
  }

  hero.cancelRecall();
  const profile = SKILL_WINDUP_PROFILES[`${hero.config.id}:${slot}`];
  if (!payload.skipWindup) {
    const ICONIC_CAST_WINDUPS: Record<string, { duration: number; label?: string }> = {
      'lux:R': { duration: 0.65, label: '终极闪光 · 聚能' },
      'lux:Q': { duration: 0.22 },
      'ezreal:R': { duration: 0.55, label: '精准弹幕 · 蓄力' },
      'blitzcrank:Q': { duration: 0.24, label: '机械飞爪' },
      'thresh:Q': { duration: 0.34, label: '死亡判决 · 甩钩' },
      'ahri:E': { duration: 0.22 },
      'malphite:R': { duration: 0.45, label: '势不可挡' },
      'caitlyn:R': { duration: 0.75, label: '让子弹飞 · 锁定' },
      'darius:Q': { duration: 0.62, label: '大杀四方 · 蓄力' },
      'darius:R': { duration: 0.35, label: '诺克萨斯断头台' },
      'jinx:W': { duration: 0.36 },
      'jinx:R': { duration: 0.42, label: '超究极死神飞弹' },
      'yasuo:R': { duration: 0.55, label: '狂风绝息斩' },
      'garen:R': { duration: 0.32, label: '德玛西亚正义' },
      'ashe:R': { duration: 0.28, label: '魔法水晶箭' },
      'miss_fortune:R': { duration: 1.4, label: '弹幕时间 · 扫射' },
      'katarina:R': { duration: 1.5, label: '死亡莲华 · 引导' },
      'zed:R': { duration: 0.48, label: '瞬狱影杀阵' },
      'lee_sin:R': { duration: 0.22 },
      'vi:R': { duration: 0.55, label: '天霸横空烈轰' },
    };
    const windup = !isRecast ? ICONIC_CAST_WINDUPS[`${hero.config.id}:${slot}`] : undefined;
    if (windup) {
      hero.castWindupLabel = windup.label ?? cfg.name;
      hero.castWindupTotal = windup.duration;
      hero.castWindupTimer = windup.duration;
    }
  }

  // Do NOT overwrite explicit multi-stage clips or Garen Q's sprint stance (`run_spell1`) with generic spellQ/W/E/R!
  const cid = hero.config.id;
  const skipGenericAnim =
    (cid === 'garen' && (slot === 'Q' || slot === 'E')) ||
    (cid === 'darius' && slot === 'Q') ||
    (cid === 'yasuo' && slot === 'Q') ||
    (cid === 'riven' && (slot === 'Q' || slot === 'R')) ||
    (cid === 'thresh' && slot === 'Q') ||
    (cid === 'fiora' && slot === 'W') ||
    (cid === 'jax' && slot === 'E') ||
    (cid === 'katarina' && (slot === 'W' || slot === 'R')) ||
    (cid === 'fizz' && slot === 'E') ||
    (cid === 'vi' && slot === 'Q') ||
    (cid === 'jinx' && (slot === 'W' || slot === 'R')) ||
    (cid === 'lee_sin' && slot === 'Q' && isRecast);

  if (!skipGenericAnim) {
    const animKey = slot === 'Q' ? 'spellQ' : slot === 'W' ? 'spellW' : slot === 'E' ? 'spellE' : 'spellR';
    hero.animator?.playOnce(animKey, 0.42, 1.2);
  }
  if (profile?.backswingSec && !hero.isDashing() && cfg.indicatorType !== 'self') {
    hero.backswingTimer = Math.max(hero.backswingTimer, profile.backswingSec);
  }
  if (hero.config.id === 'riven') {
    hero.rivenPassiveCharges = Math.min(3, hero.rivenPassiveCharges + 1);
  }
  return true;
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
      const isEQ = hero.isDashing() || hero.getBuff('yasuo_e_dash') > 0;

      if (isEQ) {
        // Authentic Yasuo EQ Circular Sweeping Blade Spin (360° AoE + spell1_dash clip)!
        hero.setBuff('yasuo_e_dash', 0);
        hero.animator?.playClipOnce('spell1_dash', 0.45, 1.35);
        const eqRadius = 3.6;
        const isTornadoEQ = hero.yasuoQStacks >= 2;
        if (isTornadoEQ) {
          hero.yasuoQStacks = 0;
          hero.yasuoQTimer = 0;
          ctx.playSfx('skill_wind');
          ctx.triggerCameraShake?.(0.22, 0.16);
        } else {
          ctx.playSfx('skill_slash');
        }
        ctx.vfx.spawnGroundDecal(
          hero.position,
          eqRadius,
          isTornadoEQ ? 0xbae6fd : 0x38bdf8,
          0.42,
          './assets/vfx/yasuo/wind_swirl.webp',
          { spinSpeed: 10 },
        );
        ctx.vfx.spawnRing(hero.position, 0.5, eqRadius + 0.4, isTornadoEQ ? 0xe0f2fe : 0x38bdf8, 0.36, './assets/vfx/yasuo/wind_swirl.webp');
        let hitAny = false;
        for (const u of ctx.getEnemyUnits(hero.team)) {
          if (!u.alive || u.isUntargetable() || isStructureKind(u.kind)) continue;
          if (u.position.distanceTo(hero.position) <= eqRadius + u.radius) {
            ctx.dealDamage(hero, u, isTornadoEQ ? dmg * 1.15 : dmg, 'physical', {
              skillTag: isTornadoEQ ? 'yasuo_eq3' : 'yasuo_eq',
            });
            const sd = normalizeDir(u.position.x - hero.position.x, u.position.z - hero.position.z, hero.facingYaw);
            ctx.vfx.spawnDirectionalHitSparks(u.position, sd.x, sd.z, 0x7dd3fc, isTornadoEQ);
            if (isTornadoEQ) {
              u.addStatus({ id: 'yasuo_q3_air', type: 'knockup', duration: 1.05, value: 1, sourceId: hero.uid });
              ctx.vfx.spawnPopup(u.position, 'EQ 击飞!', 'status');
            }
            hitAny = true;
          }
        }
        if (isTornadoEQ) {
          ctx.vfx.spawnPopup(hero.position, 'EQ 旋风斩!', 'status');
        } else if (hitAny) {
          hero.yasuoQStacks = Math.min(2, hero.yasuoQStacks + 1);
          hero.yasuoQTimer = 6.5;
          if (hero.yasuoQStacks === 2) {
            ctx.vfx.spawnRing(hero.position, 0.4, 2.4, 0x7dd3fc, 0.38, './assets/vfx/yasuo/wind_swirl.webp');
            ctx.vfx.spawnPopup(hero.position, '旋风就绪!', 'status');
          }
        }
        return true;
      }

      if (hero.yasuoQStacks >= 2) {
        // Q3 Whirlwind Tornado Knockup!
        hero.yasuoQStacks = 0;
        hero.yasuoQTimer = 0;
        hero.animator?.playClipOnce('spell1c', 0.45, 1.25);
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
              victim.addStatus({ id: 'yasuo_q3_air', type: 'knockup', duration: 1.05, value: 1, sourceId: hero.uid });
              ctx.vfx.spawnBurst(victim.position, 0xbae6fd, 10, 5.5, './assets/vfx/yasuo/wind_swirl.webp');
              ctx.vfx.spawnDirectionalHitSparks(victim.position, dir.x, dir.z, 0xbae6fd, true);
              ctx.vfx.spawnPopup(victim.position, '击飞!', 'status');
            }
          },
        });
      } else {
        // Linear steel thrust (Q1 -> spell1a, Q2 -> spell1b)
        hero.animator?.playClipOnce(hero.yasuoQStacks === 0 ? 'spell1a' : 'spell1b', 0.42, 1.25);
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
            ctx.vfx.spawnDirectionalHitSparks(u.position, dir.x, dir.z, 0x38bdf8, false);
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
      ctx.vfx.spawnRing(hero.position, 0.35, 2.6, 0x7dd3fc, 0.3, './assets/vfx/yasuo/wind_swirl.webp');
      ctx.spawnWindWall(hero.team, hero.position, dir.x, dir.z, 5.0 + (hero.skillRanks.W - 1) * 0.5, 3.75);
      return true;
    }

    case 'E': {
      const target = findBestEnemyInDirection(hero, ctx, dir.x, dir.z, 6.5, false, false);
      if (!target || hero.yasuoELockout.has(target.uid)) {
        // Short forward flourish if no un-marked unit in direction
        const dest = hero.position.clone().add(new THREE.Vector3(dir.x * 4.2, 0, dir.z * 4.2));
        ctx.clampToArena(dest, hero.radius);
        hero.cooldowns.E = 1.4;
        hero.setBuff('yasuo_e_dash', 0.4);
        ctx.playSfx('skill_dash');
        hero.startDash(dest, 22, () => {
          hero.setBuff('yasuo_e_dash', 0);
        });
        return true;
      }

      hero.cooldowns.E = hero.getSkillCooldown('E');
      hero.yasuoELockout.set(target.uid, 5.5);
      hero.setBuff('yasuo_e_dash', 0.45);
      const tDir = normalizeDir(target.position.x - hero.position.x, target.position.z - hero.position.z, hero.facingYaw);
      const dest = hero.position.clone().add(new THREE.Vector3(tDir.x * 5.8, 0, tDir.z * 5.8));
      ctx.clampToArena(dest, hero.radius);
      ctx.playSfx('skill_dash');
      ctx.vfx.spawnSlashArc(hero.position, tDir.x, tDir.z, 2.3, 0x22d3ee, 0.28, './assets/vfx/yasuo/weapon_trail.webp');

      const dmg = 65 + hero.getAbilityPower() * 0.6 + ad * 0.25 + (hero.skillRanks.E - 1) * 18;
      hero.startDash(dest, 24, () => {
        hero.setBuff('yasuo_e_dash', 0);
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
      ctx.triggerCameraShake?.(0.24, 0.18);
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
        hero.animator?.playClipOnce('spell1b', 0.5, 1.15);
        const dest = marked.position.clone();
        hero.startDash(dest, 28, () => {
          if (!marked.alive) return;
          delete marked.marks.lee_q;
          const missingRatio = 1 - marked.hp / marked.maxHp;
          const dmg = (65 + ad * 1.05 + (hero.skillRanks.Q - 1) * 30) * (1 + missingRatio * 0.9);
          ctx.dealDamage(hero, marked, dmg, 'physical', { skillTag: 'lee_q2' });
          ctx.vfx.spawnBurst(marked.position, 0x38bdf8, 14, 7, './assets/vfx/lee_sin/q_orb.webp');
          ctx.vfx.spawnRing(marked.position, 0.4, 2.3, 0x7dd3fc, 0.32, './assets/vfx/lee_sin/q_mark.webp');
          ctx.vfx.spawnDirectionalHitSparks(marked.position, dir.x, dir.z, 0x38bdf8, true);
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
      ctx.vfx.spawnDirectionalHitSparks(target.position, kickDir.x, kickDir.z, 0xf97316, true);
      ctx.triggerCameraShake?.(0.22, 0.16);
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
      ctx.triggerCameraShake?.(0.18, 0.14);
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
          ctx.vfx.spawnDirectionalHitSparks(victim.position, dir.x, dir.z, 0xfde047, victim.kind === 'hero');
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
      // Authentic Wild Rift Garen Q (D3): cleanse slows + 0.38 MS haste + AA reset + 4.5s empowered sprint (`run_spell1`).
      // NEVER triggers an automatic attack or cleave animation without player pressing A!
      hero.cooldowns.Q = hero.getSkillCooldown('Q');
      hero.attackCooldown = 0;
      hero.removeStatusesByType('slow');
      hero.addStatus({ id: 'garen_q_haste', type: 'haste', duration: 2.8, value: 0.38 });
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
      ctx.vfx.spawnDirectionalHitSparks(target.position, dir.x, dir.z, 0xfde047, true);
      ctx.triggerCameraShake?.(0.28, 0.22);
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
      hero.castLockTimer = Math.max(hero.castLockTimer, 0.65);
      ctx.playSfx('skill_laser');
      const range = 28.0;
      const startPos = hero.position.clone();
      const beamDirX = dir.x;
      const beamDirZ = dir.z;
      // Crisp 0.65s red telegraph beam + ground charge circle before firing Final Spark
      ctx.vfx.spawnBeam(startPos, beamDirX, beamDirZ, range, 0.4, 0xef4444, 0.65, './assets/vfx/lux/r_core.webp');
      ctx.vfx.spawnGroundDecal(startPos, 2.4, 0xfef08a, 0.65, './assets/vfx/lux/r_rainbow.webp', { spinSpeed: 3.5 });

      const dmg = 295 + ap * 1.15 + (hero.skillRanks.R - 1) * 120;
      // BUG-9 FIX: Use deterministic simulation channel instead of raw window.setTimeout
      // so Final Spark never fires on a disposed match/scene and always syncs with game ticks!
      ctx.startChannel({
        owner: hero,
        tag: 'lux_r_final_spark',
        duration: 0.65,
        tickInterval: 0.65,
        allowMove: false,
        uninterruptible: true,
        onTick: () => {},
        onEnd: (completed, c) => {
          if (!completed || !hero.alive) return;
          c.playSfx('skill_ult');
          c.vfx.spawnBeam(startPos, beamDirX, beamDirZ, range, 2.8, 0xfef08a, 0.52, './assets/vfx/lux/r_beam.webp');
          c.triggerCameraShake?.(0.26, 0.2);
          const endX = startPos.x + beamDirX * range;
          const endZ = startPos.z + beamDirZ * range;
          for (const u of c.getEnemyUnits(hero.team)) {
            if (!u.alive || isStructureKind(u.kind)) continue;
            const d = pointToSegmentDist(u.position.x, u.position.z, startPos.x, startPos.z, endX, endZ);
            if (d <= u.radius + 1.35) {
              let total = dmg;
              if (u.marks.lux_passive?.sourceId === hero.uid) {
                delete u.marks.lux_passive;
                total += 55 + ap * 0.35;
              }
              c.dealDamage(hero, u, total, 'magic', { skillTag: 'lux_r' });
              c.vfx.spawnBurst(u.position, 0xfef08a, 14, 7, './assets/vfx/lux/e_flare.webp');
              c.vfx.spawnDirectionalHitSparks(u.position, beamDirX, beamDirZ, 0xfef08a, u.kind === 'hero');
            }
          }
        },
      });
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
        hero.animator?.playClipOnce('spell4_strike', 0.48, 1.2);
        target.marks.zed_r = { remaining: 3.0, sourceId: hero.uid, data: { accum: 0 } };
        ctx.dealDamage(hero, target, ad * 0.75, 'physical', { skillTag: 'zed_r_init' });
        ctx.vfx.spawnGroundDecal(target.position, 2.3, 0xef4444, 2.9, './assets/vfx/zed/r_marker.webp', { spinSpeed: 2.2 });
        ctx.vfx.spawnRing(target.position, 2.4, 0.5, 0xef4444, 0.5, './assets/vfx/zed/ult_swirls.webp');
        ctx.vfx.spawnDirectionalHitSparks(target.position, dir.x, dir.z, 0xef4444, true);
        ctx.triggerCameraShake?.(0.18, 0.14);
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
      const ultSuffix = hero.rivenRTimer > 0 ? '_ult' : '';
      const qClip = stage === 0 ? `spell1a${ultSuffix}` : stage === 1 ? `spell1b${ultSuffix}` : `spell1c${ultSuffix}`;
      hero.animator?.playClipOnce(qClip, isThird ? 0.5 : 0.4, 1.25);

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
          ctx.triggerCameraShake?.(0.18, 0.14);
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
        hero.animator?.playClipOnce('spell4b', 0.48, 1.2);
        ctx.playSfx('skill_ult');
        ctx.triggerCameraShake?.(0.2, 0.16);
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
      hero.animator?.playClipOnce('spell4a', 0.45, 1.15);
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

      let pulledAny = false;
      for (const u of ctx.getEnemyUnits(hero.team)) {
        if (!u.alive || isStructureKind(u.kind)) continue;
        if (isInsideCone(hero.position, dir.x, dir.z, u.position, range, halfAngle, u.radius)) {
          // Smooth multi-frame Apprehend yank via PullState (no more jarring 1-frame teleport!)
          pullUnitToward(u, hero.position, 1.65, 28, ctx);
          u.addStatus({ id: 'darius_e_slow', type: 'slow', duration: 1.0, value: 0.4, sourceId: hero.uid });
          u.addStatus({ id: 'darius_e_pull', type: 'knockup', duration: 0.35, value: 1, sourceId: hero.uid });
          ctx.vfx.spawnBurst(u.position, 0xdc2626, 10, 5, './assets/vfx/darius/blood_splat.webp');
          ctx.vfx.spawnDirectionalHitSparks(u.position, -dir.x, -dir.z, 0xdc2626, true);
          pulledAny = true;
        }
      }
      if (pulledAny) {
        ctx.triggerCameraShake?.(0.14, 0.1);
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
        ctx.vfx.spawnDirectionalHitSparks(target.position, dir.x, dir.z, 0xdc2626, true);
        ctx.triggerCameraShake?.(0.28, 0.22);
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
