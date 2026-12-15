/** 局内商店第 2 批自检：配方树 / 差价购买（只给玩家）/ 栏位规则 / 自动合成开关 / AI 仍按整件价。
 *  用法：npx tsx tools/sim/itemshop_b2_check.ts */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World, Unit } from '../../src/game/sim/world';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import { loadShop, zeroStats, sellRatio, sellValue, SELL_DEFAULT } from '../../src/game/sim/shop';
import { loadRecipes } from '../../src/game/sim/recipes';
import WAD from '../../config/items_wad.json';
import { pickLineup } from '../../src/game/lineup';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';

const PUB = 'assets_riot/public';
(globalThis as any).fetch = async (url: string) => {
  const p = PUB + url; const b = fs.readFileSync(p);
  return { ok: true, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
};

const nearly = (a: number, b: number, eps = 1e-3) => Math.abs(a - b) <= eps;
let fail = 0;
function ok(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  ok  ${name}${detail ? '  ' + detail : ''}`);
  else { console.log(`  FAIL ${name}${detail ? '  ' + detail : ''}`); fail++; }
}

function clearItems(w: World, u: Unit) {
  u.items = []; u.itemStats = zeroStats(); w.items?.reset(u); w.champStats(u, true);
}

async function main() {
  const ver = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/current.json`, 'utf8')).version;
  const m = JSON.parse(fs.readFileSync(`${PUB}/riot/map/map12/map.json`, 'utf8')); const nb = fs.readFileSync(`${PUB}/riot/map/map12/${m.navgrid.file}`);
  const N = m.navgrid.width * m.navgrid.height; const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength);
  const nav = new NavGrid(m.navgrid, new Uint16Array(ab, m.navgrid.flagsOffset, N), new Float32Array(ab, m.navgrid.heightsOffset, N));
  const rules = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/map12.json`, 'utf8'));
  const pool: ChampDef[] = champs.champions.filter(c => SPELLS[c.id] && fs.existsSync(`${PUB}/riot/rules/champions/${c.id}.json`)).map(c => {
    const dd = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/${ver}/data/zh_CN/champion/${c.id}.json`, 'utf8')).data[c.id];
    const r = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/champions/${c.id}.json`, 'utf8'));
    return { id: c.id, key: c.id.toLowerCase(), name: dd.name, dd: { ...dd, spells: dd.spells.map((s: any) => ({ ...s, image: '' })) }, rules: r, spells: SPELLS[c.id] ?? {}, ranged: dd.stats.attackrange > 300, skinRed: c.red };
  }).filter(d => d.rules);
  const w = new World(nav, rules, m.placements, (maps as any).maps.map12.lanes.mid);
  w.shop = await loadShop(ver); const R = await loadRecipes(ver); w.recipes = R;
  const LU = pickLineup(pool, { get: (k: string) => ({ blue: 'Garen,Annie,Ashe,Ezreal,Darius', red: 'Malphite,Lux,Yasuo,Soraka,Vayne' } as any)[k] ?? null, has: (k: string) => k === 'blue' || k === 'red' });
  for (let i = 0; i < 5; i++) { w.addChampion(LU.blue[i], 100, i); w.addChampion(LU.red[i], 200, i); }
  const u = w.units.find(x => x.kind === 'champion' && x.def?.id === 'Garen' && x.team === 100)!;
  const wad = (WAD as any).items as Record<string, any>;
  const sumStats = () => { const z = zeroStats(); for (const id of u.items) { const s = w.shop.find(x => x.id === id); if (s) for (const k of Object.keys(z) as (keyof typeof z)[]) z[k] += s.stats[k]; } return z; };
  const statsOk = () => { const a = sumStats(); return (Object.keys(a) as (keyof typeof a)[]).every(k => nearly(a[k], (u.itemStats as any)[k])); };
  const reset = (gold = 99999) => { clearItems(w, u); u.gold = gold; w.autoCombine = false; };
  const shopBy = (id: string) => w.shop.find(s => s.id === id)!;
  const byName = (n: string) => w.shop.find(s => s.name === n);

  console.log('配方数据（DD from / into / gold.base；对 wad 的 price 交叉核对）');
  let badSum = 0, withRecipe = 0, badFee = 0, noWad = 0; const sumBad: string[] = [], feeBad: string[] = [];
  for (const n of R.nodes.values()) {
    if (!n.from.length) continue; withRecipe++;
    const s = n.base + n.from.reduce((a, f) => a + (R.node(f)?.total ?? 0), 0); if (s !== n.total) { badSum++; sumBad.push(n.id); }
    const wp = wad[n.id]?.price; if (wp === undefined || wp === 0) { noWad++; continue; } if (wp !== n.base) { badFee++; feeBad.push(`${n.id}:wad${wp}/dd${n.base}`); }
  }
  ok(`DD：每件有配方的装备 total = 合成费 + Σ 部件 total（${withRecipe} 件）`, badSum === 0, sumBad.slice(0, 8).join(','));
  ok(`wad price（合成费）= DD gold.base（有 wad price 的 ${withRecipe - noWad} 件）`, badFee === 0, `不符 ${badFee}：${feeBad.slice(0, 8).join(',')}`);
  console.log(`  wad 没有 price 的配方件 ${noWad} 件（例如 3175，价格由 DD 的合成树算，不是 wad 读数）`);
  const dupFrom = [...R.nodes.values()].filter(n => new Set(n.from).size !== n.from.length).length; console.log(`  部件有重复（需要 ×2 个同一部件）的件：${dupFrom}`);
  ok('from / into 互相对得上（A.from 含 B ⇒ B.into 含 A）', [...R.nodes.values()].every(n => n.from.every(f => !R.node(f) || R.node(f)!.into.includes(n.id))));

  // 找测试目标：商店里的件，部件都在商店里（按名字），且有两个以上不同部件
  const full = w.shop.filter(s => { const n = R.node(s.id)!; return n.from.length >= 2 && n.from.every(f => byName(R.node(f)!.name)); });
  const tgt = full.find(s => R.node(s.id)!.from.length === 2 && new Set(R.node(s.id)!.from).size === 2 && R.node(s.id)!.base > 0)!; const tn = R.node(tgt.id)!;
  const [c1, c2] = tn.from.map(f => byName(R.node(f)!.name)!); const [n1, n2] = tn.from.map(f => R.node(f)!); // 注意：商店里的同名件可能是别的编号、价格不同（长剑：配方 1036=350，商店里的玉模式 771036=400），差价按配方节点的价算
  console.log(`测试目标：${tgt.id} ${tgt.name} ${tgt.price} = 合成费 ${tn.base} + ${n1.name} ${n1.total}（${n1.id}；商店里同名件 ${c1.id} 标价 ${c1.price}）+ ${n2.name} ${n2.total}（${n2.id}；商店 ${c2.id} 标价 ${c2.price}）`);

  console.log('差价计算（RecipeBook.plan）');
  ok('什么都没有：差价 = 整件价', R.plan(tgt.id, [])!.cost === tgt.price);
  ok('持有部件 1：差价 = 整件价 − 部件1 整件价', R.plan(tgt.id, [c1.id])!.cost === tgt.price - n1.total);
  ok('持有部件 1+2：差价 = 合成费', R.plan(tgt.id, [c1.id, c2.id])!.cost === tn.base);
  ok('并入的编号对得上', R.plan(tgt.id, [c1.id, c2.id, '1001'])!.consumed.sort().join() === [c1.id, c2.id].sort().join());
  ok('已持有目标本身不并入自己（可以买第二件）', R.plan(tgt.id, [tgt.id])!.cost === tgt.price && R.plan(tgt.id, [tgt.id])!.consumed.length === 0);
  // 三层：持有最底层部件，差价同样扣掉
  const deep = w.shop.find(s => { const t = R.tree(s.id)!; return t.children.some(c => c.children.length) && R.node(s.id)!.from.every(f => byName(R.node(f)!.name)) && R.tree(s.id)!.children.some(c => c.children.length && c.children.every(g => byName(g.name))); });
  if (deep) {
    const t = R.tree(deep.id)!; const mid = t.children.find(c => c.children.length && c.children.every(g => byName(g.name)))!; const leaf = byName(mid.children[0].name)!;
    console.log(`  三层：${deep.name} ← ${mid.name} ← ${leaf.name}`);
    const lf = R.node(mid.children[0].id)!; ok('三层：持有最底层部件，差价扣掉它在配方里的价', R.plan(deep.id, [leaf.id])!.cost === deep.price - lf.total);
    const midItem = byName(mid.name); const mn = R.node(mid.id)!; if (midItem) ok('三层：持有中间件，整个子树一起并入，不再向下展开', R.plan(deep.id, [midItem.id])!.cost === deep.price - mn.total && R.plan(deep.id, [midItem.id])!.consumed.length === 1);
  } else console.log('  （商店里找不到三层且部件全在商店的件，跳过）');
  // 重复部件
  const dup = w.shop.find(s => { const f = R.node(s.id)!.from; return f.length >= 2 && new Set(f).size < f.length && f.every(x => byName(R.node(x)!.name)); });
  if (dup) { const dn = R.node(R.node(dup.id)!.from[0])!; const f = byName(dn.name)!; console.log(`  重复部件：${dup.name} 需要 2 个 ${dn.name}（配方 ${dn.id}，每个 ${dn.total}；商店里的同名件 ${f.id}）`);
    ok('重复部件：持有 1 个只并入 1 个', R.plan(dup.id, [f.id])!.consumed.length === 1 && R.plan(dup.id, [f.id])!.cost === dup.price - dn.total);
    ok('重复部件：持有 2 个并入 2 个', R.plan(dup.id, [f.id, f.id])!.consumed.length === 2 && R.plan(dup.id, [f.id, f.id])!.cost === dup.price - 2 * dn.total); }
  // 同名不同编号：商店里的长剑是玉模式编号 771036，配方里的部件是 1036
  const alias = [...R.byName.entries()].find(([n, ids]) => ids.length > 1 && w.shop.some(s => s.name === n) && ids.some(i => !w.shop.some(s => s.id === i)));
  if (alias) { const inShop = w.shop.find(s => s.name === alias[0])!; const parent = [...R.nodes.values()].find(n => n.from.some(f => R.node(f)!.name === alias[0]) && w.shop.some(s => s.id === n.id));
    if (parent) ok(`同名不同编号也能并入（${alias[0]}：商店里是 ${inShop.id}，配方里是 ${parent.from.find(f => R.node(f)!.name === alias[0])}）`, R.plan(parent.id, [inShop.id])!.consumed[0] === inShop.id, ''); }

  { const j = w.shop.find(x => x.id === '771036'); if (j) ok('同名不同编号：商店里的 771036 长剑（玉变体）能并入配方里的 1036 长剑，差价按配方节点价算', R.plan('3044', [j.id])!.consumed[0] === '771036' && R.plan('3044', [j.id])!.cost === 1100 - 350); }
  console.log('World.buyRecipe（只给玩家）');
  reset(); w.buy(u, c1); const g0 = u.gold; ok('先整件买部件 1（世界原来的 buy，按商店标价）', g0 === 99999 - c1.price && u.items.join() === c1.id);
  ok('buyRecipe 买目标：返回 ok', w.buyRecipe(u, tgt) === 'ok');
  ok('金币扣的是差价', u.gold === g0 - (tgt.price - n1.total), `${g0 - u.gold} ≟ ${tgt.price - n1.total}`);
  ok('部件 1 被并入（栏里只剩目标）', u.items.join() === tgt.id);
  ok('属性 = 栏里各件属性之和（部件的属性被换掉）', statsOk());
  reset(); ok('没有部件：差价 = 整件价', (w.buyRecipe(u, tgt), 99999 - u.gold === tgt.price) && u.items.join() === tgt.id);
  reset(); w.buy(u, c1); w.buy(u, c2); const g1 = u.gold; w.buyRecipe(u, tgt); ok('两个部件都有：只付合成费，栏里只剩目标', g1 - u.gold === tn.base && u.items.join() === tgt.id && statsOk(), `付 ${g1 - u.gold}`);
  // 栏位
  reset(); for (const id of ['1001', '1001', '1001', '1001', '1001', '1001']) w.buy(u, shopBy(id)); const gF = u.gold; ok('6 格全满且没有可并入的部件：返回 full，什么都不变', w.buyRecipe(u, tgt) === 'full' && u.gold === gF && u.items.length === 6);
  reset(); for (const id of ['1001', '1001', '1001', '1001']) w.buy(u, shopBy(id)); w.buy(u, c1); w.buy(u, c2); ok('6 格全满但并入 2 个部件后有空位：可以买（栏位 6−2+1=5）', w.buyRecipe(u, tgt) === 'ok' && u.items.length === 5 && statsOk());
  reset(); for (const id of ['1001', '1001', '1001', '1001', '1001']) w.buy(u, shopBy(id)); w.buy(u, c1); ok('6 格满，并入 1 个部件：6−1+1=6 刚好', w.buyRecipe(u, tgt) === 'ok' && u.items.length === 6);
  // 金币 / 距离
  reset(); w.buy(u, c1); u.gold = tgt.price - n1.total - 1; const gb = u.gold; ok('金币差 1：返回 gold，什么都不变', w.buyRecipe(u, tgt) === 'gold' && u.gold === gb && u.items.join() === c1.id);
  u.gold = tgt.price - n1.total; ok('金币刚好等于差价：可以买（整件价买不起，差价买得起）', u.gold < tgt.price && w.buyRecipe(u, tgt) === 'ok' && u.gold === 0);
  reset(); const sx = u.x; u.x += 5000; ok('离开泉水：返回 far，什么都不变', w.buyRecipe(u, tgt) === 'far' && u.items.length === 0 && u.gold === 99999); u.x = sx;
  // 自动合成
  reset(); w.buy(u, c1); ok('自动合成默认关闭', w.autoCombine === false); u.gold = 99999; w.buyRecipe(u, c2); ok('关闭时：买齐部件不会自动合成（栏里 2 件部件）', u.items.length === 2 && u.items.includes(c1.id) && u.items.includes(c2.id));
  reset(); w.autoCombine = true; w.buy(u, c1); w.autoCombine = false;
  // 买到最后一个部件会不会自动合成：同一部件可能属于多个配方（红水晶 → 好几件），自动合成选「商店里最便宜的、只差合成费的」那件。找一对部件，使得结果恰好是目标
  let autoDone = ''; for (const cand of full) { const cn = R.node(cand.id)!; const [a, b] = cn.from.map(f => byName(R.node(f)!.name)!); if (!a || !b || a.id === b.id) continue;
    reset(); w.autoCombine = true; w.buy(u, a); const gA = u.gold; w.buyRecipe(u, b); if (u.items.join() === cand.id) { ok(`开启时：买到最后一个部件自动付合成费合成（${a.name} + ${b.name} → ${cand.name}）`, gA - u.gold === cand.price - R.node(cn.from[0])!.total, `栏 ${u.items.join()}`); autoDone = cand.id; break; } }
  w.autoCombine = false; if (!autoDone) ok('开启时：买到最后一个部件自动合成', false, '没找到可验证的组合');
  // sell 路径仍可用、属性不乱
  reset(); w.buyRecipe(u, tgt); const gs = u.gold; w.sell(u, 0); ok('买后卖出：按 sellValue 退款（无 wad 字段 = 0.7，四舍五入），属性清零', u.gold - gs === sellValue(tgt.id, tgt.price) && u.items.length === 0 && statsOk());

  console.log('AI 仍按整件价（裁定 1）');
  reset(); w.buy(u, c1); const gAi = u.gold; w.buy(u, tgt); ok('buy 不并入部件、不打折（栏里 2 件，付整件价）', u.items.length === 2 && gAi - u.gold === tgt.price);
  ok('World.aiShop / pickPurchase 源码不引用 recipes（哈希安全）', !/aiShop[^\n]*recipes|pickPurchase[^\n]*recipes/.test(fs.readFileSync('src/game/sim/world.ts', 'utf8')) && !/recipes/.test(fs.readFileSync('src/game/sim/shop.ts', 'utf8')));

  console.log(fail ? `FAIL ${fail}` : 'ALL OK'); process.exit(fail ? 1 : 0);
}
main();
