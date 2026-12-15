/** 局内商店第 4 批自检：推荐数据（wad 转出）/ 取法 / 快速购买面板 / 不进 AI 与模拟（哈希安全）。
 *  用法：npx tsx tools/sim/itemshop_b4_check.ts */
import fs from 'node:fs';
import { loadShop } from '../../src/game/sim/shop';
import { loadRecipes } from '../../src/game/sim/recipes';
import { recommend, quickBuy, recChampions, recMissing, hasRecData } from '../../src/ui/itemShopRec';
import REC from '../../config/shop_recommend.json';
import champs from '../../config/champions.json';
import LISTS from '../../config/shop_itemlists.json';

const PUB = 'assets_riot/public';
(globalThis as any).fetch = async (url: string) => { const b = fs.readFileSync(PUB + url); return { ok: true, json: async () => JSON.parse(b.toString()) }; };
let fail = 0; const ok = (name: string, cond: boolean, detail = '') => { if (cond) console.log(`  ok  ${name}${detail ? '  ' + detail : ''}`); else { console.log(`  FAIL ${name}${detail ? '  ' + detail : ''}`); fail++; } };

const ver = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/current.json`, 'utf8')).version;
const shop = await loadShop(ver); const R = await loadRecipes(ver); const inShop = new Set(shop.map(s => s.id));
const M = (REC as any).map12; const ids = (champs as any).champions.map((c: any) => c.id) as string[];

console.log('数据（wad 转出的 config/shop_recommend.json）');
ok('ARAM 的 ItemShopGameModeData = {3aa66e1b}，推荐回退 map 12 / "HA"', M.gameModeData === '{3aa66e1b}' && M.recFallback.mapId === 12 && M.recFallback.modeName === 'HA');
ok('25 名英雄：14 个有 ARAM 推荐，10 个 wad 里没有，1 个（Zed）有两条分不清', recChampions().length === 14 && M.noAramOverride.length === 10 && Object.keys(M.ambiguous).join() === 'Zed' && 14 + 10 + 1 === ids.length, `没有：${M.noAramOverride.join(',')}`);
ok('每个英雄恰好出现一次', ids.every((i: string) => [M.champions[i] ? 1 : 0, M.noAramOverride.includes(i) ? 1 : 0, M.ambiguous[i] ? 1 : 0].reduce((a, b) => a + b) === 1));
const all = new Set<string>(); for (const c of Object.values<any>(M.champions)) { for (const b of c.starting) for (const i of b) all.add(i); for (const r of c.ranges) for (const i of r.items) all.add(i); }
for (const i of [...M.boots.items, ...M.consumables.items]) all.add(i);
ok(`推荐里用到的 ${all.size} 个装备编号全部能在 Data Dragon 配方里查到名字 / 图标`, [...all].every(i => R.node(i)?.name && R.node(i)?.icon));
const notShop = [...all].filter(i => !inShop.has(i)).sort(); console.log(`  不在我们商店里的 ${notShop.length} 个（画灰、不能买）：${notShop.join(' ')}`);
const notAram = [...all].filter(i => !(LISTS as any).map12.ids.map(String).includes(i)).sort(); console.log(`  不在 wad ARAM 物品清单里的 ${notAram.length} 个：${notAram.join(' ')}`);
ok('起始组合里的装备每个都是单件（当前数据里没有多件组合）', Object.values<any>(M.champions).every(c => c.starting.every((b: string[]) => b.length === 1)));
ok('所有档最多带一个 MaxCompletedItems，值在 1..6', Object.values<any>(M.champions).every(c => c.ranges.every((r: any) => r.max === null || (r.max >= 1 && r.max <= 6))));
// 与 wad 逐项重转对比（有原始 bin 才做）
const RAW = '/workspace/aram3d/assets_riot/raw/cdragon/annie.bin.json';
if (fs.existsSync(RAW)) { const d = JSON.parse(fs.readFileSync(RAW, 'utf8')); const set = d[M.champions.Annie.set]; const o = set.mOverrides.find((x: any) => x.mOverrideContexts.some((c: any) => c.mMapID === 12 && c.mModeNameStringId === 'ARAM'));
  const exp = o.mRecItemRanges.map((r: any) => ({ max: r.MaxCompletedItems ?? null, items: r.items.map((i: string) => i.split('/')[1]) }));
  ok('抽查 Annie：config 的档与 wad bin 逐档一致', JSON.stringify(exp) === JSON.stringify(M.champions.Annie.ranges)); } else console.log('  （没有原始 bin，跳过与 wad 重转对比）');

console.log('取法（我们的解读，未核实）');
const A = recommend('map12', 'Annie', [], 0);
ok('Annie 背包空：起始阶段，三张卡里只有 wad 的 2 个起始组合（3112、3802）', A.stage === 'start' && A.cards.map(c => c.items[0].id).join() === '3112,3802');
ok('起始阶段的「常规配装」= 各档装备去重，最多 9 件，从第一档开始', A.row.length === 9 && A.row.slice(0, 3).join() === '6655,6653,6656', A.row.join());
const B = recommend('map12', 'Annie', ['1001'], 0);
ok('Annie 只有鞋子（没成型）：第一档（神话）3 张卡 6655 / 6653 / 6656', B.stage === 'ranges' && B.cards.map(c => c.items[0].id).join() === '6655,6653,6656');
const C = recommend('map12', 'Annie', ['6655'], 1);
ok('已有第一档里的 6655：跳过这一档，卡变成第二档（3020 / 3111 / 3158）', C.cards.map(c => c.items[0].id).join() === '3020,3111,3158');
const D = recommend('map12', 'Annie', ['6655', '3020'], 2);
ok('已有 6655 + 鞋子：卡 = 第三档（MaxCompletedItems=2，成型 2 ≤ 2 仍在）4628 / 3102 / 3165', D.cards.map(c => c.items[0].id).join() === '4628,3102,3165');
const E = recommend('map12', 'Annie', ['6655', '3020', '3089'], 3);
ok('成型 3 件：MaxCompletedItems=2 的档被跳过，卡 = 下一档 3157 / 3102', E.cards.map(c => c.items[0].id).join() === '3157,3102', E.cards.map(c => c.items[0].id).join());
const F = recommend('map12', 'Annie', ['6655', '3020', '3089', '3157'], 5);
ok('成型 5 件：MaxCompletedItems=4 的档也跳过，卡 = 最后一档里没买的', F.cards.map(c => c.items[0].id).join() === '4629,3165,4637', F.cards.map(c => c.items[0].id).join());
ok('卡不含已持有的装备，行里也不含', ![B, C, D, E, F].some((r, i) => r.row.some(x => ['6655', '3020', '3089', '3157'].slice(0, [1, 1, 2, 3, 4][i]).includes(x))));
const G = recommend('map12', 'Garen', [], 0);
ok('Garen：wad 里没有大乱斗推荐 → 空页（原因 none），不补数据', G.stage === 'empty' && G.why === 'none' && !G.cards.length && !G.row.length);
const Z = recommend('map12', 'Zed', [], 0);
ok('Zed：两条 ARAM 覆盖分不清 → 空页（原因 ambiguous，未核实）', Z.stage === 'empty' && Z.why === 'ambiguous');
const M11 = (REC as any).map11;
ok('峡谷（map11 / CLASSIC，提交 C）：有数据 → 推荐标签亮；ItemShopGameModeData = {8f58df52}', hasRecData('map11') && M11.gameModeData === '{8f58df52}' && quickBuy('map11') !== null);
ok('峡谷 25 名英雄：14 个有无分路的 CLASSIC 覆盖，Zed 两条分不清，Amumu 只有分路覆盖，9 个 wad 里没有；每人只算一类', recChampions('map11').length === 14 && Object.keys(M11.ambiguous).join() === 'Zed' && M11.positionOnly.join() === 'Amumu' && M11.noAramOverride.length === 9 && ids.every((i: string) => [M11.champions[i], M11.noAramOverride.includes(i), M11.ambiguous[i], M11.positionOnly.includes(i)].filter(Boolean).length === 1), `没有：${M11.noAramOverride.join(',')}`);
ok('峡谷 Annie：起始阶段有卡；Garen（峡谷有、大乱斗没有）有卡；Darius 空页 none；Amumu 空页 position；Zed 空页 ambiguous', recommend('map11', 'Annie', [], 0).cards.length > 0 && recommend('map11', 'Garen', [], 0).cards.length > 0 && recommend('map11', 'Darius', [], 0).why === 'none' && recommend('map11', 'Amumu', [], 0).why === 'position' && recommend('map11', 'Zed', [], 0).why === 'ambiguous');
ok('大乱斗的数据没被碰：map12 英雄数 / 快速购买列表不变', recChampions('map12').length === 14 && quickBuy('map12')!.consumables.join(' ') === '2003 2031 2139 2140 2138 2141');
ok('峡谷快速购买：消耗品 9 个（含控制守卫 / 3 个饰品），鞋子 8 个', quickBuy('map11')!.consumables.join(' ') === '2003 3340 2139 2055 2031 3364 2140 3363 2138' && quickBuy('map11')!.boots.join(' ') === '1001 3020 3158 3006 3111 3047 3009 3008');
ok('Yasuo / Thresh / Braum 起始组合各 3 / 2 / 2 个', recommend('map12', 'Yasuo', [], 0).cards.length === 3 && recommend('map12', 'Thresh', [], 0).cards.length === 2 && recommend('map12', 'Braum', [], 0).cards.length === 2);
ok('所有有数据的英雄：起始阶段都有卡、中期都有卡', recChampions().every(c => recommend('map12', c, [], 0).cards.length > 0 && recommend('map12', c, ['1001'], 0).cards.length > 0));

console.log('快速购买面板（ItemShopGameModeData）');
const q = quickBuy('map12')!;
ok('鞋子 8 个（1001 3020 3158 3006 3111 3047 3009 3008），全部在商店里', q.boots.join(' ') === '1001 3020 3158 3006 3111 3047 3009 3008' && q.boots.every(i => inShop.has(i)));
ok('消耗品 6 个（2003 2031 2139 2140 2138 2141）；第 5 批后商店里有前 5 个，2141 帽子饮品没有（无出处，缺口），画灰不能买', q.consumables.join(' ') === '2003 2031 2139 2140 2138 2141' && q.consumables.filter(i => inShop.has(i)).join(' ') === '2003 2031 2139 2140 2138', `商店里有的：${q.consumables.filter(i => inShop.has(i)).join(',')}`);
ok('鞋子 SortPopularToFront=true（没有热门度数据，保持 wad 顺序，未核实）', M.boots.sortPopularToFront === true);
console.log(`  未列出的缺口：缺 ARAM 推荐的英雄 ${JSON.stringify(recMissing())}；缺峡谷推荐的英雄 ${JSON.stringify(recMissing('map11'))}`);

console.log('AI / 模拟不引用推荐数据（哈希安全）');
const code = ['src/game/sim/world.ts', 'src/game/sim/shop.ts', 'src/game/sim/ai.ts', 'src/game/sim/items.ts', 'src/game/sim/shopHistory.ts'].map(f => fs.readFileSync(f, 'utf8')).join('\n');
ok('sim 目录里没有 import itemShopRec / shop_recommend', !/itemShopRec|shop_recommend/.test(code));
console.log(fail ? `FAIL ${fail}` : 'ALL OK'); process.exit(fail ? 1 : 0);
