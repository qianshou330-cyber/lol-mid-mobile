/**
 * 装备第 0 批自检：转换抽查、空挂钩不改数值、快捷键 1/2/3/5/6/7（4 不占用）。
 * 种子哈希另行记录在 gaps/items/0/README.md。
 */
import { Items, itemDv, itemStat, itemSlotFromHotkey, itemHotkeys, wadItem } from '../../src/game/sim/items';
import type { Unit, World } from '../../src/game/sim/world';
import wadJson from '../../config/items_wad.json';

const wad = wadJson as { items: Record<string, any> };
let fail = 0;
function ok(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ok  ${name}${detail ? '  ' + detail : ''}`);
  else { console.log(`  FAIL ${name}${detail ? '  ' + detail : ''}`); fail++; }
}
function nearly(a: number, b: number, eps = 1e-6) { return Math.abs(a - b) <= eps; }

console.log('转换抽查');
ok('抽出 863 件 ItemData', Object.keys(wad.items).length === 863, `n=${Object.keys(wad.items).length}`);
ok('无尽 3031 暴击伤害 0.30', nearly(itemStat('3031', 'mFlatCritDamageMod'), 0.30000001192092896), `v=${itemStat('3031', 'mFlatCritDamageMod')}`);
ok('无尽 3031 暴击几率 0.25', nearly(itemStat('3031', 'mFlatCritChanceMod'), 0.25));
ok('无尽 3031 AD 75', itemStat('3031', 'mFlatPhysicalDamageMod') === 75);
ok('三相 3078 技能急速 15', itemStat('3078', 'mAbilityHasteMod') === 15);
ok('三相 3078 SpellbladeMultiplier 2', itemDv('3078', 'SpellbladeMultiplier') === 2);
ok('中娅 3157 clickable、冷却 120、持续 2.5', !!(wadItem('3157')?.clickable) && itemDv('3157', 'Cooldown') === 120 && itemDv('3157', 'Duration') === 2.5);
ok('死亡之舞 6333 ARAM BonusADRatio 1（默认 0.75）', itemDv('6333', 'BonusADRatio') === 1 && wadItem('6333')!.dataValues!.BonusADRatio === 0.75);
ok('长剑 1036 AD 10', itemStat('1036', 'mFlatPhysicalDamageMod') === 10);
const six = Object.values(wad.items).filter((it: any) => (it._tags ?? []).includes('sixDigit')).length;
ok('6 位编号已抽出并打标（进店过滤第 0 批不动）', six === 435, `n=${six}`);

console.log('快捷键（客户端默认，非 wad 读数）');
ok('键位 1/2/3/5/6/7', itemHotkeys().join(',') === '1,2,3,5,6,7', itemHotkeys().join(','));
ok('1→0 2→1 3→2 5→3 6→4 7→5', [itemSlotFromHotkey('1'), itemSlotFromHotkey('2'), itemSlotFromHotkey('3'), itemSlotFromHotkey('5'), itemSlotFromHotkey('6'), itemSlotFromHotkey('7')].join(',') === '0,1,2,3,4,5');
ok('4 号键不占用（留给饰品）', itemSlotFromHotkey('4') === null);
ok('q 不是物品键', itemSlotFromHotkey('q') === null);

console.log('空挂钩');
const stub = { events: [], units: [], time: 0 } as unknown as World;
const items = new Items(stub);
const emptyU = { id: 1, items: [], buffs: [], kind: 'champion', alive: false, team: 100 } as unknown as Unit;
const raw = 123.45;
ok('beforeDamage 返回原值', items.beforeDamage(null, emptyU, raw, 'physical', true) === raw);
ok('attackRangeBonus 为 0', items.attackRangeBonus(emptyU, emptyU) === 0);
ok('modifyHeal 原样返回', items.modifyHeal(emptyU, 40, null) === 40);
ok('useItem 返回 false、不发事件', items.useItem({ items: ['3031'] } as Unit, 0) === false && stub.events.length === 0);
items.aiConsiderActives(emptyU);
items.tick(1);
ok('aiConsiderActives / tick 不发事件、不写冷却', stub.events.length === 0 && items.itemCd({ id: 1, items: [] } as unknown as Unit, 0) === 0);

if (fail) { console.error(`失败 ${fail} 项`); process.exit(1); }
console.log('全部通过');
