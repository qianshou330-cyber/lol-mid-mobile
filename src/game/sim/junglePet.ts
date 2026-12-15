/**
 * M5.3b 打野宠物（Items/1101 焰爪猫 / 1102 风行狐 / 1103 踏苔蜥），替换 M5.3 的自定义“打野伴侣”倍率（×5 / ×0.45 / 经验 ×1.5）。
 * wad 读数（rules.summoners）：价格、进化门槛 Breakpoint1 / TotalCounters、各击杀给的零食数、惩戒 PetDPS / PetHPS 公式。
 * 非 wad 读数（config/summoners.json jungleItem，逐项 _src）：对普通野怪 +10% 伤害、受普通野怪伤害 50%、击杀大型野怪的经验/回复、宠物攻击规则、额外零食。
 * 只在峡谷创建（Summoners 的成员），不消耗随机数。
 */
import type { World, Unit } from './world';
import { SUMMONER_CFG, isEpicMonster, isLargeMonster, type Summoners } from './summoners';
import { dhypot } from './dmath'; // 联机第 ③ 步 A：确定性数学（跨引擎位一致）

export interface PetState { item: string; treats: number; bonus: number; nextBonusAt: number; tier: number; firstLarge: boolean; until: number; nextHitAt: number; hits: number; dmg: number }
const lerpLvl = (r: [number, number], lvl: number) => r[0] + (r[1] - r[0]) * Math.min(1, Math.max(0, (lvl - 1) / 17));

export class JunglePet {
  readonly C = SUMMONER_CFG.jungleItem;
  constructor(public w: World, public sys: Summoners) {}
  pet(u: Unit | null | undefined): PetState | null { return (u?.ai.pet as PetState | undefined) ?? null; }
  tier(u: Unit) { return this.pet(u)?.tier ?? 0; }
  private item(p: PetState) { return this.sys.rules.jungleItems[p.item]; }
  equip(u: Unit) {
    const id: string = this.C.byChampion?.[u.def?.id ?? ''] ?? this.C.default; const it = this.sys.rules.jungleItems[id]; if (!it) return;
    u.ai.pet = { item: id, treats: 0, bonus: 0, nextBonusAt: this.C.bonusTreat?.first ?? 150, tier: 0, firstLarge: true, until: -99, nextHitAt: 0, hits: 0, dmg: 0 } as PetState;
    if (this.C.boughtAtStart) { u.gold -= it.price; } // 开局直接买（不占物品栏：本项目物品栏只认商店表里的装备，宠物蛋单独记在 ai.pet）
  }
  /** PetDPS（wad 公式）：按等级插值 + 额外属性系数 */
  petDamage(u: Unit) {
    const calc = this.sys.rules.spells.SummonerSmite?.calculations?.PetDPS; if (!calc) return 0; const it = u.itemStats as any; let v = 0;
    for (const p of calc.parts) {
      if (p.byLevelInterp) v += lerpLvl(p.byLevelInterp, u.level);
      else if (p.stat) { const base = p.stat === 'ad' ? (p.bonus ? u.ad - u.baseAd : u.ad) : p.stat === 'ap' ? u.ap : p.stat === 'hp' ? (p.bonus ? it.hp ?? 0 : u.maxHp) : p.stat === 'armor' ? (p.bonus ? it.armor ?? 0 : u.armor) : p.stat === 'mr' ? (p.bonus ? it.mr ?? 0 : u.mr) : 0; v += base * p.coef; }
    }
    return v;
  }
  petHeal(u: Unit) {
    const calc = this.sys.rules.spells.SummonerSmite?.calculations?.PetHPS; if (!calc) return 0; let v = 0;
    for (const p of calc.parts) if (p.byLevelBreakpoints) { const b = p.byLevelBreakpoints; v += b.level1 + b.perLevel * (u.level - 1); for (const [lv, per] of b.breakpoints) if (u.level >= lv) v += per * (u.level - lv + 1); }
    return v;
  }
  private avgLevel() { const cs = this.w.champions(); return cs.length ? cs.reduce((a, c) => a + c.level, 0) / cs.length : 1; }
  step(_dt: number) {
    const w = this.w, T = w.time, P = this.C.pet ?? { radius: 650, interval: 1, extraHits: 2 };
    for (let _i1 = 0, _a1 = w.units; _i1 < _a1.length; _i1++) { const u = _a1[_i1];
      if (u.kind !== 'champion') continue; // r3_rift_alloc：宠物只给带惩戒的英雄（equip 只由 Summoners 对英雄调用）；非英雄单位的 ai 是字典模式对象，逐拍对 ~100 个单位查 ai.pet 白白分配
      const p = this.pet(u); if (!p) continue;
      if (p.tier < 2 && T >= p.nextBonusAt) { p.bonus++; p.nextBonusAt += this.C.bonusTreat?.every ?? 60; }
      if (!u.alive || T >= p.until || T < p.nextHitAt) continue;
      // 宠物：攻击 650 内所有正在打你的野怪，每秒一次，真实伤害；不能对史诗野怪致命；攻击期间回血
      // r3_rift_alloc：filter 闭包 + 结果数组每拍每个「宠物活跃」的英雄都新建 → 下标循环，只在真有目标时才建数组（条件、顺序同原版）
      let ms: Unit[] | null = null; const us = w.units, R = P.radius, ux = u.x, uz = u.z;
      for (let k = 0; k < us.length; k++) { const m = us[k]; if (m.alive && m.kind === 'monster' && !m.invuln && m.target === u && dhypot(m.x - ux, m.z - uz) < R) (ms ??= []).push(m); }
      if (!ms) continue;
      p.nextHitAt = T + P.interval; const d = this.petDamage(u);
      for (const m of ms) { const amt = isEpicMonster(m) ? Math.min(d, m.hp - 1) : d; if (amt > 0) { p.dmg += w.damage(u, m, amt, 'true', false, { proc: true, pet: true }); } }
      u.hp = Math.min(u.maxHp, u.hp + this.petHeal(u) * P.interval); p.hits++;
    }
  }
  /** World.damage：主人打到野怪 → 宠物开始/继续攻击（停手后再打 extraHits 下） */
  onDamage(src: Unit, t: Unit, pet: boolean) {
    if (pet || t.kind !== 'monster') return; const p = this.pet(src); if (!p) return; const P = this.C.pet ?? { interval: 1, extraHits: 2 };
    p.until = this.w.time + P.interval * (P.extraHits + 1);
  }
  /** Jungle.modRaw：+10% 对普通野怪（真实伤害不吃）、受普通野怪伤害 50% */
  modRaw(src: Unit, t: Unit, raw: number, type: string) {
    if (t.kind === 'monster' && type !== 'true' && !isEpicMonster(t) && this.pet(src)) raw *= 1 + (this.C.monsterDamageAmp ?? 0);
    if (src.kind === 'monster' && !isEpicMonster(src) && this.pet(t)) raw *= this.C.monsterDamageTaken ?? 1;
    return raw;
  }
  private feed(u: Unit, p: PetState, n: number) {
    const it = this.item(p); if (!it || p.tier >= 2) return; const dv = it.dataValues;
    p.treats += n; const b1 = dv.Breakpoint1 ?? 20, tot = dv.TotalCounters ?? 35;
    const tier = p.treats >= tot ? 2 : p.treats >= b1 ? 1 : 0;
    if (tier > p.tier) { p.tier = tier; this.w.events.push({ t: 'petEvolve', u, item: p.item, tier }); this.w.jungle?.log.push({ t: this.w.time, ev: 'pet', team: u.team, who: u.name, type: `${p.item} tier${tier}` }); }
  }
  /** 野怪死亡（Jungle.onKill）：零食、额外经验、0.3 秒后回复 */
  onMonsterKill(killer: Unit | null, t: Unit) {
    const p = this.pet(killer); if (!killer || !p || !isLargeMonster(t)) return; const C = this.C; const dv = this.item(p)?.dataValues ?? {};
    let n = isEpicMonster(t) ? dv.EpicKillAmount ?? 1 : dv.MonsterKillAmount ?? 1; if (p.bonus > 0) { p.bonus--; n++; }
    this.feed(killer, p, n);
    const avg = this.avgLevel(); let xp = C.largeKillXp ?? 0; if (p.firstLarge) { xp += C.firstLargeKillXp ?? 0; p.firstLarge = false; }
    const behind = avg - killer.level; if (C.catchup && behind > C.catchup.behind) xp += Math.round(behind) * C.catchup.perLevel;
    this.w.addXp(killer, xp);
    const heal = lerpLvl(C.killHeal ?? [0, 0], avg), mana = lerpLvl(C.killMana ?? [0, 0], avg), k = C.missingMul ?? 1;
    this.w.later(C.restoreDelay ?? 0.3, () => { if (!killer.alive) return;
      killer.hp = Math.min(killer.maxHp, killer.hp + heal * Math.min(1, (1 - killer.hp / killer.maxHp) * k));
      if (killer.maxMp > 0) killer.mp = Math.min(killer.maxMp, killer.mp + mana * Math.min(1, (1 - killer.mp / killer.maxMp) * k)); });
  }
  /** 英雄击杀（World.kill）：ChampKillAmount 个零食 */
  onChampionKill(killer: Unit | null) { const p = this.pet(killer); if (killer && p) this.feed(killer, p, this.item(p)?.dataValues.ChampKillAmount ?? 1); }
}
