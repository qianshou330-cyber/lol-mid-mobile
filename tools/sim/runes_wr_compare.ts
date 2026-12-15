/** gameplay1 B2 手游符文 WR5：基石改前 / 改后对照（同一套场景，端游版 5200a97 与手游版都能跑）。
 *  用法：npx tsx tools/sim/runes_wr_compare.ts > out.json   （在哪个版本的工作区跑就测哪个版本）
 *  场景：攻击者只带一个基石（无小符文 / 碎片），其他人用不起作用的页；目标 = 0 双抗、20000 血、不回血的木桩；1 级 / 11 级各测一次。 */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World, type Team, type Unit } from '../../src/game/sim/world';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import { loadShop } from '../../src/game/sim/shop';
import { classicLineup, ROLES } from '../../src/game/roles';
import { lcg } from '../../src/game/sim/rng';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';
const PUB = 'assets_riot/public';
const WR = fs.existsSync('src/game/sim/runeCatalog.ts');
(globalThis as any).fetch = async (url: string) => { const b = fs.readFileSync(PUB + url); return { ok: true, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; };
const ver = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/current.json`, 'utf8')).version;
const m = JSON.parse(fs.readFileSync(`${PUB}/riot/map/map11/map.json`, 'utf8')); const nb = fs.readFileSync(`${PUB}/riot/map/map11/${m.navgrid.file}`);
const N = m.navgrid.width * m.navgrid.height; const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength);
const nav = new NavGrid(m.navgrid, new Uint16Array(ab, m.navgrid.flagsOffset, N), new Float32Array(ab, m.navgrid.heightsOffset, N));
const pool: ChampDef[] = champs.champions.filter((c: any) => SPELLS[c.id] && fs.existsSync(`${PUB}/riot/rules/champions/${c.id}.json`)).map((c: any) => {
  const dd = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/${ver}/data/zh_CN/champion/${c.id}.json`, 'utf8')).data[c.id];
  const r = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/champions/${c.id}.json`, 'utf8'));
  return { id: c.id, name: dd.name, title: dd.title, ranged: (r.record?.range ?? 125) > 300, dd, rules: r } as unknown as ChampDef;
});
const OLD_ID: Record<string, string> = { Grasp: 'GraspOfTheUndying', Aery: 'SummonAery', Empowerment: 'PressTheAttack', IceOverlord: 'Aftershock' };
let OLDPAGES: any = null;
async function mkWorld(att: string, key: string) {
  const rules = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/map11.json`, 'utf8')); rules.summoners = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/summoners.json`, 'utf8'));
  const w = new World(nav, rules, m.placements, (maps as any).maps.map11.lanes.mid, 1); w.shop = await loadShop(ver, 'map11');
  const LU = classicLineup(pool, 'Garen,LeeSin,Ahri,Jinx,Braum'.split(','), 'Darius,XinZhao,Lux,Caitlyn,Soraka'.split(','), lcg(1));
  for (let i = 0; i < 5; i++) for (const [t, d] of [[100, LU.blue[i]], [200, LU.red[i]]] as [Team, ChampDef][]) { const a = w.addChampion(d, t, i); a.ai.role = ROLES[i]; a.ai.think = false; }
  if (WR) { const inert = { keystone: 'Electrocute', primary: 'Sorcery', minors: ['Botanist', 'Transcendence', 'IxtaliSeedjar'], secondary: 'Domination', secMinor: 'ZombieWard' }; // 只剩超然（技能急速，这些场景不受影响）
    const pages: Record<number, any> = {}; for (const u of w.champions()) pages[(u.team === 100 ? 0 : 5) + u.slot] = u.def!.id === att ? { ...inert, keystone: key } : inert; (w.runes as any).configure({ pages }); }
  else { OLDPAGES ??= ((await import('../../config/runes.json' as any)) as any).default.pages; for (const u of w.champions()) OLDPAGES[u.def!.id] = { keystone: u.def!.id === att ? (OLD_ID[key] ?? key) : 'None', minors: [], shards: [], adaptive: 'ad' }; (w.runes as any).minorsOff = true; }
  for (const u of w.champions()) w.champStats(u, false);
  return w;
}
const at = (u: Unit, x: number, z: number) => { u.x = u.px = x; u.z = u.pz = z; u.path = []; u.dest = null; u.target = null; };
const byId = (w: World, id: string) => w.champions().find(u => u.def?.id === id)!;
function dummy(d: Unit, near: Unit, dx = 150) { at(d, near.x + dx, near.z); d.maxHp = d.hp = 20000; d.armor = 0; d.mr = 0; d.buffs = []; d.hpRegen = 0; }
function run(w: World, sec: number) { const W: any = w; const n = Math.max(1, Math.round(sec * 30)); for (let i = 0; i < n; i++) { w.time += 1 / 30; const due = W.timers.filter((t: any) => t.at <= w.time); W.timers = W.timers.filter((t: any) => t.at > w.time); for (const t of due) t.fn(); w.runes!.step(1 / 30); } }
function lvl(w: World, u: Unit, L: number) { u.level = L; w.champStats(u, false); u.hpRegen = 0; }
const r1 = (v: number) => Math.round(v * 10) / 10;
type Res = Record<string, number | string>;
const S: Record<string, { att: string; vic: string; f: (w: World, a: Unit, t: Unit) => Res }> = {
  Electrocute: { att: 'Ahri', vic: 'Darius', f: (w, a, t) => { const h = t.hp; for (const s of ['Q', 'W', 'E']) { w.damage(a, t, 10, 'magic', false, { slot: s }); run(w, 0.3); } run(w, 0.5); return { 额外伤害: r1(h - t.hp - 30) }; } },
  DarkHarvest: { att: 'Ahri', vic: 'Darius', f: (w, a, t) => { t.hp = 8000; const h = t.hp; w.damage(a, t, 10, 'magic', false, { slot: 'Q' }); run(w, 0.5); return { '额外伤害（目标 40%）': r1(h - t.hp - 10) }; } },
  LethalTempo: { att: 'Jinx', vic: 'Darius', f: (w, a, t) => { const as0 = a.as; const h = t.hp; let n = 0; for (let i = 0; i < 7; i++) { w.damage(a, t, 10, 'physical', true); n += 10; run(w, 0.4); } return { '满层攻速 +%': r1((a.as - as0) / as0 * 100), '7 下普攻额外伤害': r1(h - t.hp - n) }; } },
  FleetFootwork: { att: 'Jinx', vic: 'Darius', f: (w, a, t) => { let heal = 0, k = 0; for (; k < 60 && !heal; k++) { a.hp = a.maxHp * 0.5; const h = a.hp; w.damage(a, t, 10, 'physical', true); heal = a.hp - h; run(w, 0.4); } return { 回复: r1(heal), '第几下普攻触发（不走动）': k }; } },
  Conqueror: { att: 'Garen', vic: 'Darius', f: (w, a, t) => { const ad0 = a.ad; for (let i = 0; i < 6; i++) { run(w, 0.3); w.damage(a, t, 10, 'physical', true); } const dad = a.ad - ad0; a.hp = a.maxHp * 0.5; const h = a.hp; w.damage(a, t, 100, 'physical', true); return { '满层 +AD': r1(dad), '满层打 100 回血': r1(a.hp - h) }; } },
  Grasp: { att: 'Garen', vic: 'Darius', f: (w, a, t) => { const mh = a.maxHp; for (let i = 0; i < 5; i++) { w.damage(a, t, 1, 'physical', false); run(w, 1); } a.hp = a.maxHp * 0.5; const h = t.hp, ha = a.hp; w.damage(a, t, 10, 'physical', true); run(w, 0.1); return { 额外伤害: r1(h - t.hp - 10), 回复: r1(a.hp - ha), '永久生命 +': r1(a.maxHp - mh) }; } },
  Aery: { att: 'Soraka', vic: 'Garen', f: (w, a, t) => { const h = t.hp; w.damage(a, t, 10, 'magic', true); run(w, 1.2); return { 额外伤害: r1(h - t.hp - 10) }; } },
  ArcaneComet: { att: 'Lux', vic: 'Garen', f: (w, a, t) => { const h = t.hp; w.damage(a, t, 10, 'magic', false, { slot: 'Q' }); run(w, 1.5); return { 额外伤害: r1(h - t.hp - 10) }; } },
  PhaseRush: { att: 'XinZhao', vic: 'Garen', f: (w, a, t) => { const ms0 = a.moveSpeed; for (const s of ['Q', 'W', 'E']) { w.damage(a, t, 10, 'physical', false, { slot: s }); run(w, 0.3); } return { '移速 +%': r1((a.moveSpeed - ms0) / ms0 * 100) }; } },
  Empowerment: { att: 'Jinx', vic: 'Darius', f: (w, a, t) => { const d: number[] = []; for (let i = 0; i < 4; i++) { const h = t.hp; w.damage(a, t, 100, 'physical', true); run(w, 0.4); d.push(h - t.hp); } return { '第 3 下额外伤害': r1(d[2] - 100), '第 4 下增伤 %': r1(d[3] - 100) }; } },
  IceOverlord: { att: 'Braum', vic: 'Darius', f: (w, a, t) => { const ar0 = a.armor; const h = t.hp; w.addBuff(t, { kind: 'stun', amount: 0, until: w.time + 0.5, src: a } as any); run(w, 0.05); const dar = a.armor - ar0; run(w, 3.5); return { '定身后 +护甲': r1(dar), 爆炸伤害: r1(h - t.hp) }; } },
  Guardian: { att: 'Braum', vic: 'Darius', f: (w, a, t) => { const j = byId(w, 'Jinx'); at(j, a.x + 200, a.z); j.maxHp = j.hp = 20000; j.armor = 0; j.mr = 0; run(w, 0.05); const h = j.hp; w.damage(t, j, 300, 'true', false); return { '友军受 300 时护盾吸收': r1(300 - (h - j.hp)) }; } },
  FirstStrike: { att: 'Ahri', vic: 'Lux', f: (w, a, t) => { const g = a.gold, h = t.hp; w.damage(a, t, 100, 'magic', false, { slot: 'Q' }); run(w, 3.5); return { '先手 100 伤害的额外伤害': r1(h - t.hp - 100), 金币: r1(a.gold - g) }; } },
};
(async () => {
  const out: any = { version: WR ? '手游 7.3g（当前工作区）' : '端游 5200a97', rows: {} };
  for (const [k, s] of Object.entries(S)) {
    if (!WR && (k === 'Guardian' || k === 'FirstStrike')) { out.rows[k] = null; continue; }
    out.rows[k] = {};
    for (const L of [1, 11]) { const w = await mkWorld(s.att, k); w.time = 100; const a = byId(w, s.att), t = byId(w, s.vic); at(a, 7000, 7000); lvl(w, a, L); lvl(w, t, 1); dummy(t, a); run(w, 0.05); out.rows[k][L] = s.f(w, a, t); }
  }
  console.log(JSON.stringify(out, null, 1));
})();
