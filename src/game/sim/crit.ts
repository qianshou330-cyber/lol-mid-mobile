/**
 * 暴击系统。暴击率 = 英雄基础值（Data Dragon stats.crit / critperlevel，通常为 0）+ 装备 FlatCritChanceMod。
 * 暴击伤害倍率取 wad CharacterRecord.critDamageMultiplier（多数 2.0；艾希 1.0，暴击不加伤）。
 * 无尽之刃等装备的暴击伤害加成（mFlatCritDamageMod）在 damageMul 里与英雄基础倍率加法叠加（Wiki，非 wad 读数）。
 * 亚索被动：几率 × CritChanceMultiplier（本版 wad 为 1.0），伤害 × CritDamageMod（0.95），超出 100% 的几率转 AD。
 */
import { dv, wadOf, extraOf } from './passives';
import type { Unit, World } from './world';

export class Crit {
  constructor(readonly w: World) {}

  /** 在 champStats 算完基础攻击力和 critChance 之后调用。亚索在这里处理翻倍 / 超限转 AD。 */
  applyStats(u: Unit) {
    if (u.kind !== 'champion' || !u.def) return;
    if (u.def.id !== 'Yasuo') return;
    const mul = dv('Yasuo', 'CritChanceMultiplier', 1);
    let c = (u.critChance || 0) * mul;
    if (c > 1) {
      const excess = c - 1;
      // wad YasuoCritToAD = 50：按 excess * 50 处理（20% 超出 → 10 AD，即每 1% 超出 0.5 AD）。未核实。
      u.ad += excess * dv('Yasuo', 'YasuoCritToAD', 50);
      c = 1;
    }
    u.critChance = c;
    void extraOf;
  }

  chance(u: Unit) { return u.kind === 'champion' ? Math.max(0, u.critChance || 0) : 0; }

  /** 打出暴击时，普攻 raw 要乘的倍率（2 = 200% 伤害）。 */
  damageMul(u: Unit) {
    const rec = u.def ? wadOf(u.def.id)?.critDamageMultiplier : undefined;
    let m = (rec ?? 2) + (u.critDamageBonus || 0); // gap 装备 #1：无尽 +0.30，加法（Wiki 200%→230%）
    if (u.def?.id === 'Yasuo') m *= dv('Yasuo', 'CritDamageMod', 0.95); // (基础+装备)×0.95，顺序未核实
    return m;
  }

  /**
   * 对一次普攻掷骰。几率为 0 时不掷骰（不消耗 w.rng，避免无暴击时搅乱种子）。
   * 防御塔 / 建筑不暴击；小兵和野怪作为攻击者默认几率为 0。
   */
  roll(u: Unit, t: Unit): { mul: number } | null {
    if (u.kind !== 'champion' || t.isStructure) return null;
    const c = this.chance(u);
    if (c <= 0) return null;
    if (this.w.rng.next() >= Math.min(1, c)) return null;
    return { mul: this.damageMul(u) };
  }
}
