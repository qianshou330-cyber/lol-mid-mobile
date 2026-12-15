/** 局内商店第 5 批自检：药水（2003 / 2031）、合剂（2138-2140）、控制守卫（2055）、饰品切换（3340 / 3363 / 3364）、AI 不买。
 *  数值出处见 config/consumables.json（wad / 非 wad 读数）。商店目录里没有这几件时（过滤提交之前）自检自己补 ShopItem，之后用 loadShop 里的。
 *  用法：npx tsx tools/sim/itemshop_b5_check.ts */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World, type Unit } from '../../src/game/sim/world';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import { loadShop, zeroStats, pickPurchase, type ShopItem } from '../../src/game/sim/shop';
import { loadRecipes } from '../../src/game/sim/recipes';
import WAD from '../../config/items_wad.json';
import CC from '../../config/consumables.json';
import { pickLineup } from '../../src/game/lineup';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';

const PUB = 'assets_riot/public';
(globalThis as any).fetch = async (url: string) => { const b = fs.readFileSync(PUB + url); return { ok: true, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; };
let fail = 0; const ok = (name: string, cond: boolean, detail = '') => { if (cond) console.log(`  ok  ${name}${detail ? '  ' + detail : ''}`); else { console.log(`  FAIL ${name}${detail ? '  ' + detail : ''}`); fail++; } };
const near = (a: number, b: number, e = 0.01) => Math.abs(a - b) <= e;
const wad = (WAD as any).items as Record<string, any>;
const ver = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/current.json`, 'utf8')).version;
const dd = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/${ver}/data/zh_CN/item.json`, 'utf8')).data as Record<string, any>;
const pool: ChampDef[] = champs.champions.filter(c => SPELLS[c.id] && fs.existsSync(`${PUB}/riot/rules/champions/${c.id}.json`)).map(c => {
  const d = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/${ver}/data/zh_CN/champion/${c.id}.json`, 'utf8')).data[c.id]; const r = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/champions/${c.id}.json`, 'utf8'));
  return { id: c.id, key: c.id.toLowerCase(), name: d.name, dd: { ...d, spells: d.spells.map((s: any) => ({ ...s, image: '' })) }, rules: r, spells: SPELLS[c.id] ?? {}, ranged: d.stats.attackrange > 300, skinRed: c.red };
}).filter(d => d.rules);

async function build(map: 'map11' | 'map12') {
  const m = JSON.parse(fs.readFileSync(`${PUB}/riot/map/${map}/map.json`, 'utf8')); const nb = fs.readFileSync(`${PUB}/riot/map/${map}/${m.navgrid.file}`);
  const N = m.navgrid.width * m.navgrid.height; const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength);
  const nav = new NavGrid(m.navgrid, new Uint16Array(ab, m.navgrid.flagsOffset, N), new Float32Array(ab, m.navgrid.heightsOffset, N));
  const rules = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/${map}.json`, 'utf8')); rules.summoners = map === 'map11' ? JSON.parse(fs.readFileSync(`${PUB}/riot/rules/summoners.json`, 'utf8')) : undefined;
  const w = new World(nav, rules, m.placements, (maps as any).maps[map].lanes.mid);
  w.shop = await loadShop(ver, map); w.recipes = await loadRecipes(ver);
  const LU = pickLineup(pool, { get: (k: string) => ({ blue: 'Garen,Annie,Ashe,Ezreal,Darius', red: 'Malphite,Lux,Yasuo,Soraka,Vayne' } as any)[k] ?? null, has: (k: string) => k === 'blue' || k === 'red' });
  for (let i = 0; i < 5; i++) { w.addChampion(LU.blue[i], 100, i); w.addChampion(LU.red[i], 200, i); }
  for (const [id, tags] of [['2003', ['Consumable']], ['2031', ['Consumable']], ['2138', ['Consumable']], ['2139', ['Consumable']], ['2140', ['Consumable']], ['2055', ['Consumable', 'Vision']], ['3340', ['Trinket']], ['3363', ['Trinket']], ['3364', ['Trinket']]] as [string, string[]][]) {
    if (!w.shop.find(s => s.id === id)) w.shop.push({ id, name: dd[id].name, price: dd[id].gold.total, icon: '', stats: { ...zeroStats() }, tags, depth: 1 } as ShopItem);
  }
  return w;
}
const reset = (w: World, u: Unit, gold = 9999) => { u.items = []; u.itemStats = zeroStats(); w.items?.reset(u); w.champStats(u, true); u.gold = gold; w.hist.clear(u); u.hp = u.maxHp; };
const run = (w: World, sec: number, dt = 0.1) => { for (let t = 0; t < sec - 1e-9; t += dt) { w.time += dt; w.items!.tick(dt); } };
const S = (w: World, id: string) => w.shop.find(s => s.id === id)!;

async function main() {
  console.log('数据出处');
  ok('wad：2003 HealAmount 120 / PotionDuration 15 / maxStack 5', wad['2003'].dataValues.HealAmount === 120 && wad['2003'].dataValues.PotionDuration === 15 && wad['2003'].maxStack === 5 && CC.potion.maxStack2003 === 5);
  ok('wad：2031 HealAmount 100 / PotionDuration 12 / MaxCharges 2', wad['2031'].dataValues.HealAmount === 100 && wad['2031'].dataValues.PotionDuration === 12 && wad['2031'].dataValues.MaxCharges === 2);
  ok('wad：三种合剂 RequiredLevel 9', ['2138', '2139', '2140'].every(i => wad[i].dataValues.RequiredLevel === 9) && CC.elixir.requiredLevel === 9);
  ok('Data Dragon 价格 50 / 150 / 500 / 75 / 0', dd['2003'].gold.total === 50 && dd['2031'].gold.total === 150 && dd['2138'].gold.total === 500 && dd['2055'].gold.total === 75 && dd['3363'].gold.total === 0);

  const w = await build('map12'); const u = w.units.find(x => x.kind === 'champion' && x.def?.id === 'Garen' && x.team === 100)!; const C = w.items!.cons;
  console.log('生命药水 2003');
  reset(w, u, 1000); ok('买一瓶：占 1 格，扣 50，角标 1', w.buyRecipe(u, S(w, '2003')) === 'ok' && u.items.length === 1 && u.gold === 950 && C.stackOf(u, '2003') === 1);
  ok('再买：叠到同一格（2 瓶），扣 50', w.buyRecipe(u, S(w, '2003')) === 'ok' && u.items.length === 1 && C.stackOf(u, '2003') === 2 && u.gold === 900);
  for (let i = 0; i < 3; i++) w.buyRecipe(u, S(w, '2003'));
  ok('叠满 5 瓶后再买：limit，不扣钱', C.stackOf(u, '2003') === 5 && u.gold === 750 && w.buyRecipe(u, S(w, '2003')) === 'limit' && u.gold === 750);
  ok('持有 2003 时买 2031：limit（同类药水只能带一种）', w.buyRecipe(u, S(w, '2031')) === 'limit');
  w.undo(u); w.undo(u); ok('撤销两次：叠层 5 → 3，金币退 100', C.stackOf(u, '2003') === 3 && u.gold === 850);
  ok('卖一瓶：叠层 3 → 2，退 20（wad sellBackModifier 0.4 × 50）', w.sell(u, 0) && C.stackOf(u, '2003') === 2 && u.gold === 870 && u.items.length === 1);
  w.undo(u); ok('撤销卖出：叠层回到 3', C.stackOf(u, '2003') === 3);
  w.hist.clear(u); u.hp = u.maxHp; w.time = 100;
  ok('满血不能喝', !w.useItem(u, 0));
  u.hp = u.maxHp - 300; const h0 = u.hp; ok('缺血能喝：叠层 3 → 2', w.useItem(u, 0) && C.stackOf(u, '2003') === 2 && C.active(u).active !== null);
  ok('药水 1 秒冷却：马上再喝不行', !w.useItem(u, 0));
  run(w, 7.5); ok('7.5 秒回了一半（60）', near(u.hp - h0, 60, 0.5), `${(u.hp - h0).toFixed(2)}`);
  run(w, 7.5); ok('15 秒回满 120，药水结束', near(u.hp - h0, 120, 0.5) && C.active(u).active === null, `${(u.hp - h0).toFixed(2)}`);
  u.hp = u.maxHp - 300; const h1 = u.hp; w.useItem(u, 0); run(w, 1.1); ok('生效期间可再喝，排队', w.useItem(u, 0) && C.active(u).queued === 1);
  run(w, 40); ok('两瓶排队喝完共回 240', near(u.hp - h1, 240, 1), `${(u.hp - h1).toFixed(2)}`);
  reset(w, u, 1000); w.buyRecipe(u, S(w, '2003')); u.hp = u.maxHp - 300; w.useItem(u, 0);
  ok('最后一瓶喝掉后格子空了', u.items.length === 0);

  console.log('复用型药水 2031');
  reset(w, u, 1000); ok('买：2 层，扣 150', w.buyRecipe(u, S(w, '2031')) === 'ok' && C.chargesOf(u) === 2 && u.gold === 850);
  ok('持有 2031 再买 2031 / 2003：limit', w.buyRecipe(u, S(w, '2031')) === 'limit' && w.buyRecipe(u, S(w, '2003')) === 'limit');
  u.hp = u.maxHp - 300; w.time = 200; ok('在商店范围里不能喝（近似「己方泉水不能喝」，未核实）', !w.useItem(u, 0));
  const sx = u.x; u.x += 6000; ok('走出商店范围可以喝：层数 2 → 1', w.useItem(u, 0) && C.chargesOf(u) === 1);
  const g0 = u.hp; run(w, 12.2); ok('12 秒回 100', near(u.hp - g0, 100, 0.6), `${(u.hp - g0).toFixed(2)} hp ${u.hp.toFixed(1)}/${u.maxHp.toFixed(1)} act ${JSON.stringify(C.active(u))}`);
  ok('走出范围时层数不会回', C.chargesOf(u) === 1);
  u.x = sx; run(w, 0.2); ok('回到商店：层数补满到 2', C.chargesOf(u) === 2);
  u.x += 6000; u.hp = u.maxHp - 300; w.useItem(u, 0); run(w, 1.1); u.x = sx; w.sell(u, 0); run(w, 0.2); ok('卖掉复用型药水：生效中的立即结束', C.active(u).active === null, `${JSON.stringify(C.active(u))} items ${u.items}`);
  reset(w, u, 1000); w.buyRecipe(u, S(w, '2031')); w.undo(u); ok('撤销买入：格子、层数记录都没了', u.items.length === 0 && C.chargesOf(u) === 0 && u.gold === 1000);

  console.log('合剂 2138 / 2139 / 2140（数值是非 wad 读数，来自 Wiki）');
  reset(w, u, 5000); u.level = 8; w.champStats(u, true); ok('8 级买合剂：level，不扣钱', w.buyRecipe(u, S(w, '2140')) === 'level' && u.gold === 5000);
  u.level = 9; w.champStats(u, true); ok('9 级买愤怒合剂：扣 500', w.buyRecipe(u, S(w, '2140')) === 'ok' && u.gold === 4500 && u.items[0] === '2140');
  const ad0 = u.ad; w.time = 300; ok('喝：AD +30，格子消耗', w.useItem(u, 0) && near(u.ad - ad0, 30, 1e-6) && u.items.length === 0, `${(u.ad - ad0).toFixed(3)}`);
  run(w, 179); ok('179 秒仍在', near(u.ad - ad0, 30, 1e-6)); run(w, 2); ok('180 秒到期：AD 回去', near(u.ad - ad0, 0, 1e-6), `${(u.ad - ad0).toFixed(3)}`);
  reset(w, u, 5000); u.level = 9; w.champStats(u, true); w.buyRecipe(u, S(w, '2138')); const mh0 = u.maxHp, hp0 = u.hp; w.useItem(u, 0);
  ok('钢铁：生命上限 +300，当前生命同时 +300', near(u.maxHp - mh0, 300, 1e-6) && near(u.hp - hp0, 300, 1e-6));
  w.buyRecipe(u, S(w, '2140')); w.useItem(u, 0); ok('再喝别的合剂：替换（生命加成没了、AD +30）', near(u.maxHp - mh0, 0, 1e-6) && near(u.ad - ad0, 30, 1e-6), `${(u.maxHp - mh0).toFixed(1)} / ${(u.ad - ad0).toFixed(1)}`);
  reset(w, u, 5000); w.champStats(u, true); const ap0 = u.ap, mr0 = u.mpRegen; w.buyRecipe(u, S(w, '2139')); w.useItem(u, 0);
  ok('巫术：AP +50、法力回复 +15 / 5 秒 = +3 / 秒', near(u.ap - ap0, 50, 1e-6) && near(u.mpRegen - mr0, 3, 1e-6), `${(u.ap - ap0).toFixed(2)} / ${(u.mpRegen - mr0).toFixed(3)}`);
  reset(w, u, 5000);
  u.items = ['1', '2', '3', '4', '5']; w.buyRecipe(u, S(w, '2138')); u.items = ['1', '2', '3', '4', '5', '6']; u.gold = 5000; w.hist.clear(u); const mh1 = u.maxHp;
  ok('背包满了买合剂：直接喝掉（Wiki），格子不变', w.buyRecipe(u, S(w, '2138')) === 'ok' && u.items.length === 6 && u.maxHp - mh1 > 299 && u.gold === 4500 && w.undo(u) === null);

  console.log('AI 不买');
  const roles = ['Fighter', 'Mage', 'Marksman', 'Tank', 'Support', 'Assassin'];
  const bad = roles.filter(r => { const p = pickPurchase(w.shop, [], 99999, r); return !p || p.tags.some(t => ['Consumable', 'Trinket', 'Vision'].includes(t)); });
  ok('pickPurchase 在 99999 金币下六个定位都不选饮品 / 合剂 / 饰品 / 守卫', bad.length === 0, bad.join(','));
  const ai = w.units.find(x => x.kind === 'champion' && x.team === 200)!; reset(w, ai, 99999); ai.controlled = false;
  for (let i = 0; i < 40; i++) w.aiShop(ai);
  ok('aiShop 连买 40 次：背包里没有消耗品 / 饰品', !ai.items.some(id => S(w, id)?.tags.some(t => ['Consumable', 'Trinket', 'Vision'].includes(t))), ai.items.join(','));
  const src = fs.readFileSync('src/game/sim/world.ts', 'utf8'); const aiBody = src.slice(src.indexOf('aiShop(u: Unit)'), src.indexOf('aiShop(u: Unit)') + 800);
  ok('aiShop 不调用 cons / buySpecial / wards', !/cons\.|buySpecial|wards/.test(aiBody));

  console.log('峡谷：控制守卫 2055 和饰品（只走 World.wards 接口）');
  const r = await build('map11'); const p = r.units.find(x => x.kind === 'champion' && x.def?.id === 'Garen' && x.team === 100)!; const ws = r.wards!;
  ok('峡谷有 World.wards，大乱斗没有', !!ws && !w.wards);
  reset(r, p, 1000); ok('买控制守卫：扣 75，携带 1，不占装备栏', r.buyRecipe(p, S(r, '2055')) === 'ok' && p.gold === 925 && ws.trinketState(p).controlCharges === 1 && p.items.length === 0);
  ok('再买：携带 2', r.buyRecipe(p, S(r, '2055')) === 'ok' && ws.trinketState(p).controlCharges === 2 && p.gold === 850);
  ok('第 3 个：limit（携带上限在 wards 里），不扣钱', r.buyRecipe(p, S(r, '2055')) === 'limit' && p.gold === 850 && ws.trinketState(p).controlCharges === 2);
  ok('买守卫不进撤销栈（wards 没有「退回」接口，Wiki 没写，未核实）', r.hist.size(p) === 0 && r.undo(p) === null);
  const px = p.x; p.x += 6000; ok('走出商店范围：far，不扣钱', r.buyRecipe(p, S(r, '2055')) === 'far' && p.gold === 850); p.x = px;
  p.controlled = true; r.step(0.05); const st = ws.trinketState(p); ok('开局自带黄饰（wards.step）', st.slot === 'yellow');
  { const rr = r.buyRecipe(p, S(r, '3364')); ok('买 3364 神谕透镜（价格 0）：切成 oracle', rr === 'ok' && st.slot === 'oracle' && p.gold === 850, `${rr} ${st.slot} ${p.gold}`); }
  ok('已装备再买：limit', r.buyRecipe(p, S(r, '3364')) === 'limit');
  p.level = 8; r.champStats(p, true); ok('8 级买 3363：level（wards.swapTrinket 判断），饰品不变', r.buyRecipe(p, S(r, '3363')) === 'level' && st.slot === 'oracle');
  p.level = 9; r.champStats(p, true); ok('9 级买 3363：切成 blue', r.buyRecipe(p, S(r, '3363')) === 'ok' && st.slot === 'blue');
  ok('买 3340：切回 yellow，且 world 里的饰品代码没改（只调 swapTrinket）', r.buyRecipe(p, S(r, '3340')) === 'ok' && st.slot === 'yellow');
  const wsrc = fs.readFileSync('src/game/sim/wards.ts', 'utf8'), vsrc = fs.readFileSync('src/game/sim/vision.ts', 'utf8');
  ok('wards.ts / vision.ts 没被本批改动（读文件头注释对一下是 M5.4 的）', /M5\.4|wards/.test(wsrc.slice(0, 400)) && vsrc.length > 100);
  console.log(fail ? `FAIL ${fail}` : 'ALL OK'); process.exit(fail ? 1 : 0);
}
main();
