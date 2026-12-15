/** 装备第 5 批自检：深渊面具体光环，冰霜之心共用查询。用法：npx tsx tools/sim/items_b5_check.ts */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World, Unit } from '../../src/game/sim/world';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import { loadShop, zeroStats } from '../../src/game/sim/shop';
import { itemDv } from '../../src/game/sim/items';
import { pickLineup } from '../../src/game/lineup';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';

const PUB = 'assets_riot/public';
(globalThis as any).fetch = async (url: string) => {
  const p = PUB + url; const b = fs.readFileSync(p);
  return { ok: true, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
};

const nearly = (a: number, b: number, eps = 1e-2) => Math.abs(a - b) <= eps;
let fail = 0;
function ok(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  ok  ${name}${detail ? '  ' + detail : ''}`);
  else { console.log(`  FAIL ${name}${detail ? '  ' + detail : ''}`); fail++; }
}

function clearItems(w: World, u: Unit) {
  u.items = []; u.itemStats = zeroStats(); w.items?.reset(u); w.champStats(u, true);
}
function give(w: World, u: Unit, id: string) {
  const it = w.shop.find(s => s.id === id);
  if (!it) throw new Error(`shop missing ${id}`);
  const sh = w.shrine[u.team]; u.x = u.px = sh.x; u.z = u.pz = sh.z;
  u.gold += it.price + 1;
  if (!w.buy(u, it)) throw new Error(`buy failed ${id} gold=${u.gold} n=${u.items.length} can=${w.canShop(u)}`);
}
function evItem(w: World, id: string, key?: string) {
  return w.events.filter((e: any) => e.t === 'item' && e.id === id && (!key || e.key === key)) as any[];
}
function advance(w: World, sec: number) {
  (w as any).time += sec;
  w.items!.tick(sec);
}
function place(a: Unit, b: Unit, dist: number) {
  a.x = a.px = 0; a.z = a.pz = 0;
  b.x = b.px = dist; b.z = b.pz = 0;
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
  w.shop = await loadShop(ver);
  const LU = pickLineup(pool, { get: (k: string) => ({ blue: 'Garen,Annie,Ashe,Ezreal,Darius', red: 'Malphite,Lux,Yasuo,Soraka,Vayne' } as any)[k] ?? null, has: (k: string) => k === 'blue' || k === 'red' });
  for (let i = 0; i < 5; i++) { w.addChampion(LU.blue[i], 100, i); w.addChampion(LU.red[i], 200, i); }
  const by = (id: string, team: number) => w.units.find(u => u.kind === 'champion' && u.def?.id === id && u.team === team)!;
  const gar = by('Garen', 100), ann = by('Annie', 100), mal = by('Malphite', 200);

  console.log('商店和 wad');
  ok('商店收录 8020 深渊面具', !!w.shop.find(s => s.id === '8020'));
  ok('商店收录 3110 冰霜之心', !!w.shop.find(s => s.id === '3110'));
  ok('深渊面具 Radius=700，DamageAmp≈0.12', itemDv('8020', 'Radius') === 700 && nearly(itemDv('8020', 'DamageAmp'), 0.12, 1e-6));
  ok('冰心 AuraRadius=700，ASPDSlow=-0.20', itemDv('3110', 'AuraRadius') === 700 && nearly(itemDv('3110', 'ASPDSlow'), -0.2));

  console.log('深渊面具：走进/走出范围');
  for (const u of [ann, mal, gar]) clearItems(w, u);
  give(w, ann, '8020');
  place(ann, mal, 200);
  mal.mr = 0; mal.armor = 0; mal.hp = mal.maxHp = 8000; mal.buffs = [];
  ann.mr = 0; w.events.length = 0;
  advance(w, 0.05);
  const enter = evItem(w, '8020', 'aura').filter(e => e.on && e.target === mal);
  ok('走进范围发出光环事件', enter.length >= 1, `n=${enter.length}`);
  w.events.length = 0;
  // proc:true 跳过大乱斗造成/承受系数，只看 12% 增伤本身
  const inMagic = w.damage(ann, mal, 100, 'magic', false, { proc: true });
  ok('范围内 100 魔法打成 112', nearly(inMagic, 112), `dmg=${inMagic}`);
  ok('增伤发出 amp 事件', evItem(w, '8020', 'amp').some((e: any) => nearly(e.amount, 12)), `ev=${JSON.stringify(evItem(w,'8020','amp').map((e:any)=>({amt:e.amount})))}`);
  w.events.length = 0;
  const inPhys = w.damage(ann, mal, 100, 'physical', false, { proc: true });
  ok('范围内物理不受损毁', nearly(inPhys, 100), `dmg=${inPhys}`);
  w.events.length = 0;
  const inTrue = w.damage(ann, mal, 100, 'true', false, { proc: true });
  ok('范围内真实伤害不受损毁', nearly(inTrue, 100), `dmg=${inTrue}`);

  place(ann, mal, 800);
  w.events.length = 0;
  advance(w, 0.05);
  const leave = evItem(w, '8020', 'aura').filter(e => e.on === false && e.target === mal);
  ok('走出范围发出光环结束事件', leave.length >= 1, `n=${leave.length}`);
  w.events.length = 0;
  const outMagic = w.damage(ann, mal, 100, 'magic', false, { proc: true });
  ok('走出范围后 100 魔法仍是 100', nearly(outMagic, 100), `dmg=${outMagic}`);
  ok('走出后不再发 amp', evItem(w, '8020', 'amp').length === 0);

  console.log('深渊面具：不叠层、只对敌方英雄');
  place(ann, mal, 200);
  give(w, gar, '8020');
  gar.x = gar.px = 50; gar.z = gar.pz = 0;
  w.events.length = 0;
  const stacked = w.damage(ann, mal, 100, 'magic', false, { proc: true });
  ok('两个深渊面具仍是 112，不叠成 124', nearly(stacked, 112), `dmg=${stacked}`);
  // 小兵不应被光环增伤
  const minion = w.units.find(u => u.kind === 'minion' && u.team === 200 && u.alive);
  if (minion) {
    minion.mr = 0; minion.hp = minion.maxHp = 5000;
    place(ann, minion as Unit, 200);
    w.events.length = 0;
    const md = w.damage(ann, minion, 100, 'magic', false, { proc: true });
    ok('光环不增加对小兵的魔法伤害', nearly(md, 100), `dmg=${md}`);
    place(ann, mal, 200);
  } else {
    ok('光环不增加对小兵的魔法伤害（本局没有红方小兵，跳过）', true);
  }

  console.log('冰霜之心：共用 auraTargets，走进/走出');
  clearItems(w, ann); clearItems(w, gar); clearItems(w, mal);
  give(w, mal, '3110');
  place(mal, ann, 200);
  advance(w, 0.05);
  const asl = ann.buffs.find(b => b.kind === 'asSlow' && b.data?.item === '3110');
  ok('冰心附近敌方英雄被减 20% 攻速', !!asl && nearly(asl!.amount, 0.2), `amt=${asl?.amount}`);
  const near = w.items!.auraTargets(mal, itemDv('3110', 'AuraRadius', 700), 'enemyChamp');
  ok('共用查询能找到范围内的安妮', near.includes(ann), `n=${near.length}`);
  place(mal, ann, 800);
  advance(w, 0.05);
  const farSlow = ann.buffs.find(b => b.kind === 'asSlow' && b.data?.item === '3110' && b.until > w.time);
  ok('走出冰心范围后不再刷新攻速减缓', !farSlow);
  const far = w.items!.auraTargets(mal, itemDv('3110', 'AuraRadius', 700), 'enemyChamp');
  ok('走出后共用查询不再包含安妮', !far.includes(ann), `n=${far.length}`);

  console.log('冰霜之心：两个持有者取并集、不叠层');
  const lux = by('Lux', 200);
  clearItems(w, lux); clearItems(w, mal); clearItems(w, ann); clearItems(w, gar);
  give(w, mal, '3110');
  give(w, lux, '3110');
  mal.x = mal.px = 0; mal.z = mal.pz = 0;
  lux.x = lux.px = 1200; lux.z = lux.pz = 0;
  // 安妮只在墨菲特范围内
  ann.x = ann.px = 200; ann.z = ann.pz = 0;
  // 盖伦只在拉克丝范围内
  gar.x = gar.px = 1000; gar.z = gar.pz = 0;
  advance(w, 0.05);
  const aSlow = ann.buffs.filter(b => b.kind === 'asSlow' && b.data?.item === '3110');
  const gSlow = gar.buffs.filter(b => b.kind === 'asSlow' && b.data?.item === '3110');
  ok('只靠近其中一个冰心的英雄仍被减速', aSlow.length === 1 && gSlow.length === 1);
  // 两边都覆盖时不叠两层
  ann.x = ann.px = 0; ann.z = ann.pz = 0;
  mal.x = mal.px = 100; lux.x = lux.px = -100;
  advance(w, 0.05);
  const both = ann.buffs.filter(b => b.kind === 'asSlow' && b.data?.item === '3110' && b.until > w.time);
  ok('同时处于两个冰心范围时 asSlow 仍只一层 20%', both.length === 1 && nearly(both[0].amount, 0.2), `n=${both.length} amt=${both[0]?.amount}`);

  console.log('修正第 4 批：硬控期间主动装备');
  clearItems(w, ann); clearItems(w, mal);
  give(w, ann, '3077');
  const tiamat = ann.items.indexOf('3077');
  place(ann, mal, 80);
  mal.hp = mal.maxHp = 8000; mal.armor = 0; mal.buffs = [];
  ann.buffs = [];
  ok('无控制时能用提亚马特', w.useItem(ann, tiamat) === true);
  advance(w, 11);
  w.applyCc(mal, ann, { type: 'stun', amount: 0, duration: 2 });
  ok('眩晕中不能用提亚马特', w.useItem(ann, tiamat) === false);
  ann.buffs = [];
  w.applyCc(mal, ann, { type: 'knockup', amount: 0, duration: 2 });
  ok('击飞中不能用提亚马特', w.useItem(ann, tiamat) === false);
  ann.buffs = [];
  w.applyCc(mal, ann, { type: 'silence', amount: 0, duration: 2 });
  ok('沉默中仍能用提亚马特', w.useItem(ann, tiamat) === true);
  advance(w, 11);
  ann.buffs = [];
  w.applyCc(mal, ann, { type: 'root', amount: 0, duration: 2 });
  ok('定身中仍能用提亚马特', w.useItem(ann, tiamat) === true);
  advance(w, 11);
  clearItems(w, ann); give(w, ann, '3140');
  const qss = ann.items.indexOf('3140');
  ann.buffs = [];
  w.applyCc(mal, ann, { type: 'stun', amount: 0, duration: 2 });
  ok('眩晕中仍能用水银饰带', w.useItem(ann, qss) === true);
  ok('水银饰带清掉眩晕', !ann.buffs.some(b => b.kind === 'stun'));

  console.log('修正第 4 批：金身后面电脑放开目标');
  clearItems(w, mal); clearItems(w, ann); clearItems(w, gar);
  give(w, mal, '3157');
  mal.controlled = false; gar.controlled = false;
  mal.hp = mal.maxHp; mal.buffs = []; mal.invuln = false;
  place(ann, mal, 100);
  gar.x = gar.px = mal.x - 80; gar.z = gar.pz = mal.z;
  gar.target = mal; gar.windup = null; gar.pending = null; gar.castLock = 0; gar.buffs = [];
  const zslot = mal.items.indexOf('3157');
  ok('中娅开启成功', w.useItem(mal, zslot) === true && !!mal.invuln && !mal.targetable);
  ok('金身刚开时仍可能还挂着旧目标', gar.target === mal);
  w.step(1 / 30);
  ok('一步之后电脑放开金身目标', gar.target !== mal, `target=${gar.target?.def?.id ?? 'null'}`);

  if (fail) { console.log(`FAILED ${fail}`); process.exit(1); }
  console.log('ALL OK');
}

main().catch(e => { console.error(e); process.exit(1); });
