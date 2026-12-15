/**
 * 能量资源（李青、劫）。上限和每秒回复来自 wad CharacterRecord.primaryAbilityResource：
 * arType=1（能量），{726ee5cd}=200，{c4ab3550}=10。消耗由 spells.ts 读 Data Dragon cost，
 * 已与 wad SpellDataResource.mana 的首段技能一致（李青 Q/W/E 第一次 50，劫 Q 75–55、W 40–20、E 40，大招 0）。
 * 不改 spells.ts 的 go / commit。李青第二次 Q/W/E 在 wad 里是 25，当前模拟若没有独立第二次技能槽，不会扣这 25。
 */
import type { Unit } from './world';

/** wad `{726ee5cd}.baseValue` */
export const ENERGY_CAP = 200;
/** wad `{c4ab3550}.baseValue`，每秒 */
export const ENERGY_REGEN = 10;

export type ParType = 'mana' | 'energy' | 'none';

export function isEnergy(u: Unit): boolean {
  const id = u.def?.id;
  if (id === 'LeeSin' || id === 'Zed') return true;
  const p = (u.def?.dd as { partype?: string } | undefined)?.partype;
  return p === '能量' || p === 'Energy';
}

/** champStats 里调用：覆盖蓝量上限 / 回复，不吃装备的法力。 */
export function applyEnergyStats(u: Unit) {
  if (u.kind !== 'champion' || !isEnergy(u)) return false;
  u.parType = 'energy';
  u.maxMp = ENERGY_CAP;
  u.mpRegen = ENERGY_REGEN;
  return true;
}
