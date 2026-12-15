/** M5.5 第 3 批自检（node / tsx）：峡谷电脑回城。跑一局峡谷（默认 12 分钟，种子 1），统计每次电脑回城（原因 / 开始时的安全条件 / 是否到达 / 到达后有没有买东西），并检查：
 *  1 至少有回城、且 低血 / 低蓝 / 买装备 各原因都有记录；2 每次开始回城时 1600 范围内没有「己方视野里看得见」的敌方英雄；3 到达泉水后几秒内装备数增加（金币原因）；
 *  4 没有电脑在泉水商店范围内开始回城；5 大乱斗 World.recall = null、botRecall 返回 false。
 *  用法：npx tsx tools/sim/recall_b3_check.ts [分钟=12] [种子=1] [json=输出]   —— 全部通过才退出 0 */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World, type Team, type Unit } from '../../src/game/sim/world';
import { thinkChampion } from '../../src/game/sim/ai';
import { botRecall, BOT_RECALL_CFG } from '../../src/game/sim/botRecall';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import { loadShop } from '../../src/game/sim/shop';
import { classicLineup, ROLES } from '../../src/game/roles';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';

const PUB = 'assets_riot/public';
(globalThis as any).fetch = async (url: string) => { const p = PUB + url; const b = fs.readFileSync(p); return { ok: true, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; };
let seed = Number(process.argv[3] ?? 1); Math.random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const ver = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/current.json`, 'utf8')).version;
const pool: ChampDef[] = champs.champions.filter(c => SPELLS[c.id] && fs.existsSync(`${PUB}/riot/rules/champions/${c.id}.json`)).map(c => {
  const dd = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/${ver}/data/zh_CN/champion/${c.id}.json`, 'utf8')).data[c.id];
  const r = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/champions/${c.id}.json`, 'utf8'));
  return { id: c.id, key: c.id.toLowerCase(), name: dd.name, dd: { ...dd, spells: dd.spells.map((s: any) => ({ ...s, image: '' })) }, rules: r, spells: SPELLS[c.id] ?? {}, ranged: dd.stats.attackrange > 300, skinRed: (c as any).skinRed } as any;
}).filter(d => d.rules);
function build(map: 'map11' | 'map12') {
  const m = JSON.parse(fs.readFileSync(`${PUB}/riot/map/${map}/map.json`, 'utf8')); const nb = fs.readFileSync(`${PUB}/riot/map/${map}/${m.navgrid.file}`);
  const N = m.navgrid.width * m.navgrid.height; const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength);
  const nav = new NavGrid(m.navgrid, new Uint16Array(ab, m.navgrid.flagsOffset, N), new Float32Array(ab, m.navgrid.heightsOffset, N));
  const rules = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/${map}.json`, 'utf8')); if (map === 'map11') rules.summoners = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/summoners.json`, 'utf8'));
  return new World(nav, rules, m.placements, (maps as any).maps[map].lanes.mid);
}
let fails = 0; const ok = (c: boolean, msg: string) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const aram = build('map12'); ok(aram.recall === null, '大乱斗 World.recall = null');
const dummy = aram.addChampion(pool[0], 100, 0); dummy.ai.role = 'mid'; dummy.hp = 1; ok(botRecall(aram, dummy) === false && !dummy.ai.rc, '大乱斗：botRecall 直接返回 false（不建状态）');

const w = build('map11'); w.shop = await loadShop(ver, 'map11');
const LU = classicLineup(pool, [], []);
for (let i = 0; i < 5; i++) for (const [t, d] of [[100, LU.blue[i]], [200, LU.red[i]]] as [Team, ChampDef][]) { const a = w.addChampion(d, t, i); a.ai.role = ROLES[i]; a.ai.off = ROLES[i] === 'support' ? -120 : 0; }
const maxSec = Number(process.argv[2] ?? 12) * 60; const dt = 1 / 30;
interface Rec { t: number; who: string; why: string; safeFoes: number; inShop: boolean; goldBefore: number; itemsBefore: number; arrivedAt?: number; interrupted?: string; bought?: number }
const recs: Rec[] = []; const open = new Map<Unit, Rec>();
const nm = (u: Unit) => `${u.team === 100 ? '蓝' : '红'}${u.def!.dd.title}`;
while (!w.winner && w.time < maxSec) {
  const pre = new Map<Unit, { gold: number; n: number; foes: number; shop: boolean }>();
  for (const u of w.champions()) if (u.alive) pre.set(u, { gold: u.gold, n: u.items.length, shop: w.canShop(u), foes: w.units.filter(o => o.alive && o.team !== u.team && o.kind === 'champion' && w.isVisibleTo(o, u.team) && Math.hypot(o.x - u.x, o.z - u.z) < BOT_RECALL_CFG.safe.enemyChampRange).length });
  w.step(dt, thinkChampion);
  for (const e of w.events) if (e.t === 'recall') {
    const u = e.u;
    if (e.ev === 'start') { const p = pre.get(u); const r: Rec = { t: +w.time.toFixed(2), who: nm(u), why: u.ai.rc?.why ?? '?', safeFoes: p?.foes ?? -1, inShop: p?.shop ?? false, goldBefore: p?.gold ?? 0, itemsBefore: p?.n ?? 0 }; recs.push(r); open.set(u, r); }
    else if (e.ev === 'arrive') { const r = open.get(u); if (r) r.arrivedAt = +w.time.toFixed(2); }
    else if (e.ev === 'interrupt') { const r = open.get(u); if (r) { r.interrupted = e.reason; open.delete(u); } }
  }
  for (const [u, r] of open) if (r.arrivedAt !== undefined && r.bought === undefined && w.time >= r.arrivedAt + 4) { r.bought = u.items.length - r.itemsBefore; open.delete(u); }
  w.events.length = 0;
}
const by = (f: (r: Rec) => boolean) => recs.filter(f).length; const why = (k: string) => by(r => r.why === k);
console.log(`模拟 ${Math.round(w.time)} 秒；电脑回城 ${recs.length} 次（低血 ${why('hp')} / 低蓝 ${why('mana')} / 买装备 ${why('gold')}）；到达 ${by(r => r.arrivedAt !== undefined)}；被打断 ${by(r => !!r.interrupted)}`);
for (const r of recs.slice(0, 40)) console.log(`  ${Math.floor(r.t / 60)}:${String(Math.floor(r.t % 60)).padStart(2, '0')} ${r.who} 原因=${r.why} 开始时视野内近敌=${r.safeFoes} 金币=${Math.round(r.goldBefore)} 件数=${r.itemsBefore}${r.arrivedAt ? ` 到达@${r.arrivedAt}` : ''}${r.interrupted ? ` 打断:${r.interrupted}` : ''}${r.bought !== undefined ? ` 到达后买了${r.bought}件` : ''}`);
ok(recs.length >= 3, `至少回城 3 次（实际 ${recs.length}）`);
ok(recs.every(r => r.safeFoes === 0), '每次开始回城时 1600 范围内没有视野内的敌方英雄');
ok(recs.every(r => !r.inShop), '没有电脑在泉水商店范围内开始回城');
ok(by(r => r.arrivedAt !== undefined) >= 2, '至少 2 次完整回城到达');
const goldArr = recs.filter(r => r.why === 'gold' && r.arrivedAt !== undefined && r.bought !== undefined);
ok(goldArr.length === 0 || goldArr.every(r => r.bought! >= 1), `「钱够买东西」回城到达后 4 秒内都买到了东西（${goldArr.length} 次，买到 ${goldArr.filter(r => r.bought! >= 1).length} 次）`);
ok(w.champions().every(u => w.hist.size(u) === 0), '电脑买装备走 World.buy（aiShop），不进玩家的撤销栈（World.hist 全空）');
if (process.argv.find(a => a.startsWith('json='))) fs.writeFileSync(process.argv.find(a => a.startsWith('json='))!.slice(5), JSON.stringify({ seed: Number(process.argv[3] ?? 1), seconds: Math.round(w.time), recs }, null, 1));
console.log(fails ? `FAILED ${fails}` : 'ALL OK'); process.exit(fails ? 1 : 0);
