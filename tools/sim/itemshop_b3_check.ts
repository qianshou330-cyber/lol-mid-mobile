/** 局内商店第 3 批自检：出售系数（wad sellBackModifier / 默认 0.7）/ 出售 / 撤销栈 / 清栈事件 / AI 不卖。
 *  用法：npx tsx tools/sim/itemshop_b3_check.ts */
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
  const snap = () => JSON.stringify({ items: u.items.slice(), gold: Math.round(u.gold), st: u.itemStats });
  const reset = (gold = 99999) => { clearItems(w, u); u.gold = gold; w.autoCombine = false; w.hist.clear(u); };
  const byName = (n: string) => w.shop.find(s => s.name === n);
  const feed = () => { for (const e of w.events) w.hist.onEvent(e as any); w.events.length = 0; };

  console.log('出售系数');
  const dd = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/${ver}/data/zh_CN/item.json`, 'utf8')).data as Record<string, any>;
  ok('wad：1006 治疗宝珠 sellBackModifier = 0.4（取自 wad）', sellRatio('1006').wad && nearly(sellRatio('1006').ratio, 0.4));
  ok('wad：2141 sellBackModifier = 1.0（取自 wad）', sellRatio('2141').wad && sellRatio('2141').ratio === 1);
  const noField = w.shop.find(s => wad[s.id]?.sellBackModifier === undefined)!;
  ok(`无字段的件（${noField.name}）回退 0.7，标非 wad 读数`, !sellRatio(noField.id).wad && sellRatio(noField.id).ratio === SELL_DEFAULT && SELL_DEFAULT === 0.7);
  let n = 0, bad: string[] = [], viaWad = 0, viaDef = 0;
  for (const s of w.shop) { const g = dd[s.id]?.gold?.sell; if (g === undefined) continue; n++; if (sellRatio(s.id).wad) viaWad++; else viaDef++; if (sellValue(s.id, s.price) !== g) bad.push(`${s.id}:${s.price}→${sellValue(s.id, s.price)}/DD${g}`); }
  ok(`商店 ${w.shop.length} 件里 ${n} 件有 DD gold.sell：出售价逐件一致（wad 系数 ${viaWad} 件，默认 0.7 ${viaDef} 件）`, bad.length === 0, bad.slice(0, 6).join(' '));
  ok('3003 大天使之杖：2900 × 0.7 = 2030（旧公式 Math.floor 会得 2029）', sellValue('3003', 2900) === 2030);

  console.log('出售');
  const A = byName('长剑')!, B = w.shop.find(s => s.id === '3006') ?? w.shop.find(s => s.price > 800 && s.price < 1500)!; const H = w.shop.find(s => s.id === '1006')!;
  reset(5000); ok('w.buy（AI 路径）不记录撤销栈', w.buy(u, A) && w.hist.size(u) === 0);
  reset(5000); w.buyRecipe(u, H); const g1 = u.gold; ok('卖 1006：退 floor/round(price×0.4)，栏位空，属性回到 0', w.sell(u, 0) && u.gold - g1 === sellValue('1006', H.price) && u.items.length === 0 && JSON.stringify(u.itemStats) === JSON.stringify(zeroStats()), `price ${H.price} → ${u.gold - g1}`);
  reset(); ok('空格子 / 越界出售 false，不记栈', !w.sell(u, 0) && !w.sell(u, 9) && w.hist.size(u) === 0);
  reset(); w.buyRecipe(u, A); const sx = u.x; u.x += 5000; const gf = u.gold; ok('离开泉水不能卖，什么都不变', !w.sell(u, 0) && u.items.length === 1 && u.gold === gf); u.x = sx;

  console.log('撤销');
  reset(5000); const s0 = snap();
  w.buyRecipe(u, A); const s1 = snap(); w.buyRecipe(u, B); const s2 = snap(); w.sell(u, 0); const s3 = snap();
  ok('三步后栈深 3', w.hist.size(u) === 3 && s3 !== s2);
  let r = w.undo(u); ok('撤销卖出：背包原顺序回来（卖的是第 0 格）、金币扣回、属性对', r?.kind === 'sell' && r.id === A.id && snap() === s2, `${snap()} vs ${s2}`);
  r = w.undo(u); ok('撤销第二件买入：金币退回', r?.kind === 'buy' && r.id === B.id && snap() === s1);
  r = w.undo(u); ok('撤销第一件买入：回到起点', r?.kind === 'buy' && snap() === s0 && w.hist.size(u) === 0);
  ok('栈空再撤销 = null', w.undo(u) === null);
  // 无次数上限，严格倒序
  reset(50000); const sS = snap(); const hist: string[] = [];
  for (let i = 0; i < 20; i++) { hist.push(snap()); if (i % 3 === 2 && u.items.length) w.sell(u, u.items.length - 1); else if (u.items.length >= 6) w.sell(u, 0); else w.buyRecipe(u, i % 2 ? A : B); }
  const depth = w.hist.size(u); let seqOk = true; for (let i = depth - 1; i >= 0; i--) { if (!w.undo(u)) { seqOk = false; break; } if (snap() !== hist[i]) { seqOk = false; break; } }
  ok(`连续 ${depth} 步买卖，逐步倒序撤销，每一步都等于操作前的状态`, depth >= 15 && seqOk && snap() === sS && w.hist.size(u) === 0);
  // 差价购买（吞掉部件）的撤销
  const tgt = w.shop.find(s => { const nd = R.node(s.id); return nd && nd.from.length === 2 && new Set(nd.from).size === 2 && nd.base > 0 && nd.from.every(f => byName(R.node(f)!.name)); })!; const tn = R.node(tgt.id)!;
  const [c1, c2] = tn.from.map(f => byName(R.node(f)!.name)!);
  reset(); w.buyRecipe(u, c1); w.buyRecipe(u, c2); const sc = snap(); ok('差价合成', w.buyRecipe(u, tgt) === 'ok' && u.items.length === 1 && u.items[0] === tgt.id);
  r = w.undo(u); ok('撤销合成：件拆回两个部件、金币退回差价', r?.kind === 'buy' && snap() === sc, `${snap()} vs ${sc}`);
  // 不在商店范围：撤销返回 null，栈不丢（清栈只由事件触发）
  reset(); w.buyRecipe(u, A); const sx2 = u.x; u.x += 5000; ok('离开泉水时撤销 = null，栈暂留（清栈靠事件）', w.undo(u) === null && w.hist.size(u) === 1); u.x = sx2;

  console.log('清栈（只读事件）');
  reset(); w.step(0.05); feed(); w.buyRecipe(u, A); w.buyRecipe(u, B); ok('起步在泉水里，栈深 2', w.hist.size(u) === 2);
  w.hist.onEvent({ t: 'shop', kind: 'canShop', u, value: true }); ok('canShop = true 的事件不清栈', w.hist.size(u) === 2);
  const ai = w.units.find(x => x.kind === 'champion' && x !== u && x.team === 100)!; w.hist.onEvent({ t: 'shop', kind: 'canShop', u: ai, value: false }); ok('别人的 canShop = false 不清我的栈', w.hist.size(u) === 2);
  w.events.length = 0; u.x += 5000; w.step(0.05); const edge = w.events.filter((e: any) => e.t === 'shop' && e.u === u); ok('真实模拟：走出商店范围，world 发出 canShop=false 事件', edge.length === 1 && (edge[0] as any).value === false);
  feed(); ok('事件转给撤销栈后：栈清空', w.hist.size(u) === 0);
  u.x = sx2; w.step(0.05); feed(); ok('走回来（canShop=true）栈不会回来，撤销 = null', w.hist.size(u) === 0 && w.undo(u) === null);
  reset(); w.buyRecipe(u, A); w.hist.onEvent({ t: 'damage', u: ai, src: null, amount: 10, type: 'physical' } as any); ok('别人挨打不清我的栈', w.hist.size(u) === 1);
  w.hist.onEvent({ t: 'damage', u, src: ai, amount: 10, type: 'physical' } as any); ok('我受到伤害：清栈（进入战斗，Wiki 没给判定，未核实）', w.hist.size(u) === 0);
  reset(); w.buyRecipe(u, A); w.hist.onEvent({ t: 'damage', u: ai, src: u, amount: 10, type: 'physical' } as any); ok('我造成伤害：清栈（同上，未核实）', w.hist.size(u) === 0);

  console.log('AI / 哈希安全');
  const src = fs.readFileSync('src/game/sim/world.ts', 'utf8'); const aiBody = src.slice(src.indexOf('aiShop('), src.indexOf('aiShop(') + 1500);
  ok('aiShop 附近不调用 sell / undo / hist / buyRecipe', !/\.(sell|undo)\(|hist|buyRecipe/.test(aiBody.slice(0, aiBody.indexOf('\n  }\n') > 0 ? aiBody.indexOf('\n  }\n') : 1500)));
  ok('pickPurchase / shop.ts 不引用 hist / sell(', !/hist|\.sell\(/.test(fs.readFileSync('src/game/sim/shop.ts', 'utf8')));

  console.log(fail ? `FAIL ${fail}` : 'ALL OK'); process.exit(fail ? 1 : 0);
}
main();
