/** 商店过滤提交自检（gap 局内商店 · 过滤）：6 位编号可疑件 + 裁定 5（1006 / 3057 / 3114 / 4646）。
 *  依据：config/shop_itemlists.json（wad 的 Map12 ARAM / Map11 CLASSIC 模式的 itemLists 并集）。
 *  用法：npx tsx tools/sim/itemshop_filter_check.ts */
import fs from 'node:fs';
import { loadShop } from '../../src/game/sim/shop';
import LISTS from '../../config/shop_itemlists.json';
import WAD from '../../config/items_wad.json';
const PUB = 'assets_riot/public';
(globalThis as any).fetch = async (url: string) => { const b = fs.readFileSync(PUB + url); return { ok: true, json: async () => JSON.parse(b.toString()) }; };
let fail = 0; const ok = (n: string, c: boolean, d = '') => { console.log(`  ${c ? 'ok  ' : 'FAIL'} ${n}${d ? '  ' + d : ''}`); if (!c) fail++; };
const ver = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/current.json`, 'utf8')).version;
const dd = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/${ver}/data/zh_CN/item.json`, 'utf8')).data as Record<string, any>;
const wad = (WAD as any).items as Record<string, any>;
const L12 = new Set((LISTS as any).map12.ids as string[]), L11 = new Set((LISTS as any).map11.ids as string[]);
const a = await loadShop(ver, 'map12'), r = await loadShop(ver, 'map11'); const A = new Set(a.map(i => i.id)), Rr = new Set(r.map(i => i.id));
console.log(`件数：大乱斗 222 → ${a.length}，峡谷 172 → ${r.length}（过滤之前的数是前一提交 4836110 实测）`);
ok('大乱斗 179 件（收紧前 220，去掉不在 wad ARAM 清单里的 41 件，保留 6 件 771 基础件）', a.length === 179, String(a.length)); ok('峡谷 185 件（不变）', r.length === 185, String(r.length));
ok('2141 帽子饮品、2033 腐败药水不进商店（无出处，缺口）', !A.has('2141') && !Rr.has('2141') && !A.has('2033') && !Rr.has('2033'));
ok('控制守卫 / 3 个饰品只在峡谷', ['2055', '3340', '3363', '3364'].every(i => Rr.has(i) && !A.has(i)));
console.log('依据清单');
ok('wad 的 ARAM 物品清单 233 件、CLASSIC 265 件', L12.size === 233 && L11.size === 265, `${L12.size} / ${L11.size}`);
console.log('7 件可疑的 6 位编号');
for (const id of ['994403', '124011', '126697', '123430', '223069', '226668', '228002']) {
  const inL = L12.has(id), inShop = A.has(id);
  if (id === '126697') ok(`${id} ${dd[id].name}：在 wad 的 ARAM 清单里（共享清单 {4270bd82}：126697 / 4004 / 4003）→ 保留`, inL && inShop);
  else ok(`${id} ${dd[id].name}：不在 wad 的 ARAM 清单里 → 不进商店`, !inL && !inShop, `maps=${Object.keys(dd[id].maps).filter(k => dd[id].maps[k])}`);
}
console.log('裁定 5 的 4 件（DD stats 为空 / GoldPer 标签）');
for (const id of ['1006', '3057', '3114', '4646']) {
  ok(`${id} ${dd[id].name}：wad 清单 ARAM=${L12.has(id)} CLASSIC=${L11.has(id)}，wad inStore=${wad[id].inStore}，wad stats ${Object.keys(wad[id].stats ?? {}).length} 项 → 大乱斗 / 峡谷商店都收`, L12.has(id) && L11.has(id) && wad[id].inStore === true && A.has(id) && Rr.has(id));
}
console.log('规则');
const KEEP = ['771036', '771042', '771051', '771054', '771055', '771056'];
ok('大乱斗商店里 6 位编号的件，要么在 ARAM 清单里，要么是裁定保留的 6 件 771 基础件', a.filter(i => i.id.length >= 6).every(i => L12.has(i.id) || KEEP.includes(i.id)));
ok('峡谷商店里没有 6 位编号（不变）', r.every(i => i.id.length < 6));
ok('3057 耀光仍在，同名玉变体 773057 不在', A.has('3057') && !A.has('773057'));
ok('GoldPer 标签的件只放行 4646（其它仍排除）', a.concat(r).filter(i => i.tags.includes('GoldPer')).every(i => i.id === '4646'));
console.log('收紧：47 件不在 ARAM 清单里的去留');
ok('6 件 771 基础件仍在大乱斗商店，且都不在峡谷商店', KEEP.every(id => A.has(id) && !Rr.has(id)), KEEP.filter(id => !A.has(id)).join(',') || '');
ok('商店里不在 ARAM 清单中的件正好是这 6 件', a.filter(i => !L12.has(i.id)).map(i => i.id).sort().join() === KEEP.slice().sort().join(), a.filter(i => !L12.has(i.id)).map(i => i.id).join(','));
const DROP = ['3039','771080','773001','773005','773010','773022','773023','773024','773026','773028','773041','773047','773050','773052','773056','773060','773063','773068','773069','773084','773098','773101','773105','773107','773109','773114','773128','773138','773141','773144','773145','773152','773172','773173','773174','773178','773206','773207','773209','773222','773512'];
ok('41 件不在清单里的（3039 + 771080 + 39 件 773xxx）都不进商店', DROP.length === 41 && DROP.every(id => !A.has(id) && !Rr.has(id)), DROP.filter(id => A.has(id)).join(',') || '');
ok('3039 阿塔玛的清算不进商店（只在 KIWI 清单 {3272f8d3}，不在 ARAM 的 5 份 itemLists）', !A.has('3039') && !L12.has('3039'));
ok('3117 疾行之靴仍不进商店（在 ARAM 清单里，但 wad 无 inStore 字段、DD purchasable/inStore=false；同功能可购入的是 3009 轻灵之靴）', L12.has('3117') && !A.has('3117') && A.has('3009') && wad['3009'].inStore === true && !('inStore' in (wad['3117'] ?? {})) && dd['3117'].gold.purchasable === false && dd['3117'].inStore === false);
console.log(`未处理（不在清单里的件）：大乱斗 ${a.filter(i => !L12.has(i.id)).length} 件（应为 6），峡谷 ${r.filter(i => !L11.has(i.id)).length} 件`);
console.log(fail ? `FAIL ${fail}` : 'ALL OK'); process.exit(fail ? 1 : 0);
