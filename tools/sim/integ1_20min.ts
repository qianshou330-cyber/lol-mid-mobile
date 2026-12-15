/** integ1：20:00 虚空河蟹 + 厄塔汗同场检查（无头峡谷，同 headless_rift.ts 的开局）。
 *  用法：npx tsx tools/sim/integ1_20min.ts [结束秒=1290] [种子=1] [json=输出文件] [其余参数同 headless_rift]
 *  记录：19:50~21:30 每 10 s 厄塔汗（形态 / 半区 / 坑位 / 血量 / 目标）与两只河蟹（是否虚空 / 位置 / 血量）、相关事件、异常；不影响默认哈希（独立脚本）。 */
import { NavGrid } from '../../src/game/nav';
import fs from 'node:fs';
import { World, type Team, type Unit } from '../../src/game/sim/world';
import { thinkChampion } from '../../src/game/sim/ai';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import { loadShop } from '../../src/game/sim/shop';
import { classicLineup, ROLES, ROLE_LABEL } from '../../src/game/roles';
import { lcg } from '../../src/game/sim/rng';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';
import { loadSummonerRules, sumSetupFromArgs, sumCastCounter } from './sumSetup'; // gap 召唤师技能 B1：sum= / sumai=（不给 = 旧行为）

const PUB = 'assets_riot/public';
(globalThis as any).fetch = async (url: string) => { const p = PUB + url; const b = fs.readFileSync(p); return { ok: true, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; };
// 联机第 ② 步：不再替换全局 Math.random；种子直接交给 World（模拟自带的 w.rng，见 src/game/sim/rng.ts）
const SEED = Number(process.argv[3] ?? 1);
Math.random = () => { throw new Error("联机第 ② 步：模拟里不该再调用 Math.random（改用 w.rng）"); };
// 峡谷阵容抽签是「开局前」的随机，不属于模拟：用同一公式的独立随机函数（不消耗 w.rng）
const lineupRnd = lcg(SEED);
const ver = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/current.json`, 'utf8')).version;
const m = JSON.parse(fs.readFileSync(`${PUB}/riot/map/map11/map.json`, 'utf8')); const nb = fs.readFileSync(`${PUB}/riot/map/map11/${m.navgrid.file}`);
const N = m.navgrid.width * m.navgrid.height; const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength);
const nav = new NavGrid(m.navgrid, new Uint16Array(ab, m.navgrid.flagsOffset, N), new Float32Array(ab, m.navgrid.heightsOffset, N));
const rules = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/map11.json`, 'utf8'));
const kv = new Map(process.argv.slice(4).map(a => a.split('=') as [string, string]));
const IL: Map<string, Map<string, number>> | null = kv.has('itemlog') ? new Map() : null; // gameplay1 B1：只在给 itemlog= 时记录
rules.summoners = kv.has('sum') ? loadSummonerRules() : JSON.parse(fs.readFileSync(`${PUB}/riot/rules/summoners.json`, 'utf8')); // M5.3b 惩戒 + 打野宠物（同 loadMapRules）；gap B1：带 sum 时并入 summoners_ext.json
const pool: ChampDef[] = champs.champions.filter(c => SPELLS[c.id] && fs.existsSync(`${PUB}/riot/rules/champions/${c.id}.json`)).map(c => {
  const dd = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/${ver}/data/zh_CN/champion/${c.id}.json`, 'utf8')).data[c.id];
  const r = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/champions/${c.id}.json`, 'utf8'));
  return { id: c.id, key: c.id.toLowerCase(), name: dd.name, dd: { ...dd, spells: dd.spells.map((s: any) => ({ ...s, image: '' })) }, rules: r, spells: SPELLS[c.id] ?? {}, ranged: dd.stats.attackrange > 300, skinRed: c.red };
});
const w = new World(nav, rules, m.placements, (maps as any).maps.map11.lanes.mid, SEED);
w.shop = await loadShop(ver, 'map11');
const LU = classicLineup(pool, (kv.get('blue') ?? '').split(','), (kv.get('red') ?? '').split(','), lineupRnd);
if (!kv.has('nochamps')) for (let i = 0; i < 5; i++) for (const [t, d] of [[100, LU.blue[i]], [200, LU.red[i]]] as [Team, ChampDef][]) { const a = w.addChampion(d, t, i); a.ai.role = ROLES[i]; a.ai.off = ROLES[i] === 'support' ? -120 : 0; }
const SUM = sumSetupFromArgs(w, kv); w.configureSummoners(SUM); const sumN = sumCastCounter(); // gap B1：不带 sum = null，什么都不做
console.log('蓝方', LU.blue.map((d, i) => `${ROLE_LABEL[ROLES[i]]}:${d.dd.title}`).join(' '), '\n红方', LU.red.map((d, i) => `${ROLE_LABEL[ROLES[i]]}:${d.dd.title}`).join(' '));
const END = Number(process.argv[2] ?? 1290); const dt = 1 / 30;
const out: any = { seed: SEED, snaps: [] as any[], events: [] as any[], errors: [] as string[], lineup: { blue: LU.blue.map(d => d.id), red: LU.red.map(d => d.id) } };
const crabs = () => (w.jungle?.camps ?? []).filter(c => c.def.kind === 'crab').map(c => ({ camp: c.def.id, up: c.up, units: c.units.map(u => ({ id: u.id, alive: u.alive, voidborn: !!u.ai?.voidborn, x: Math.round(u.x), z: Math.round(u.z), hp: Math.round(u.hp), maxHp: Math.round(u.maxHp), sizeMul: u.ai?.sizeMul })) }));
const ata = () => { const A = w.atakhan; if (!A) return null; const u = A.unit; return { side: A.side, form: A.form, pos: A.pos, unit: u ? { id: u.id, alive: u.alive, name: u.name, x: Math.round(u.x), z: Math.round(u.z), hp: Math.round(u.hp), maxHp: Math.round(u.maxHp), level: u.level, target: u.target ? (u.target.def?.id ?? u.target.name) : null } : null, roses: A.roses.filter(r => r.alive).length }; };
const snap = () => { const c = crabs(); const a = ata(); const vc = c.flatMap(x => x.units).filter(u => u.alive && u.voidborn);
  const d = a?.unit && a.unit.alive ? vc.map(u => Math.round(Math.hypot(u.x - a.unit!.x, u.z - a.unit!.z))) : [];
  return { t: +w.time.toFixed(2), atakhan: a, crabs: c, voidCrabAlive: vc.length, atakhanAlive: !!a?.unit?.alive, crabToAtakhan: d, champsAlive: w.champions().filter(x => x.alive).length, plants: w.plants?.plants.filter(p => p.alive).length ?? null }; };
const seenDead = new Set<number>(); let next = 1190, at1200: any = null; const t0 = Date.now();
try {
  while (!w.winner && w.time < END) {
    w.step(dt, thinkChampion);
    for (const e of w.events as any[]) {
      if (w.time < 1180) continue;
      if ((e.t === 'atakhan' && !/^(rose|roseGrown|harvest)$/.test(e.ev)) || (e.t === 'riftFx' && /crab|void/i.test(e.ev))) out.events.push({ t: +w.time.toFixed(2), t_: e.t, ev: e.ev, u: e.u?.name, side: e.side, form: e.form });
      if (e.t === 'kill' && (e.victim?.ai?.voidborn || e.victim?.sub === 'sru_atakhan')) out.events.push({ t: +w.time.toFixed(2), t_: 'kill', victim: e.victim.name, by: e.killer?.def?.id ?? e.killer?.name ?? null });
    }
    w.events.length = 0; // 同 headless_rift.ts：每步清事件
    for (const u of w.units) if ((u.ai?.voidborn || u.sub === 'sru_atakhan') && !u.alive && !seenDead.has(u.id)) { seenDead.add(u.id); out.events.push({ t: +w.time.toFixed(2), t_: 'dead', u: u.name, id: u.id, voidborn: !!u.ai?.voidborn }); }
    for (const u of w.units) if (!Number.isFinite(u.x) || !Number.isFinite(u.z) || !Number.isFinite(u.hp)) { out.errors.push(`${w.time.toFixed(2)} 非有限数 ${u.kind} ${u.name}`); break; }
    if (!at1200 && w.time >= 1200 + 1e-6) { at1200 = snap(); out.at1200 = at1200; }
    if (w.time >= next) { out.snaps.push(snap()); next += 10; }
  }
} catch (e: any) { out.errors.push(String(e?.stack ?? e)); }
out.end = { t: +w.time.toFixed(2), winner: w.winner ?? null, ms: Date.now() - t0 };
const s = out.at1200; out.verdict = { bothAt1200: !!s && s.voidCrabAlive > 0 && s.atakhanAlive, errors: out.errors.length };
console.log(JSON.stringify({ seed: SEED, at1200: s && { atakhan: s.atakhan, voidCrabAlive: s.voidCrabAlive, crabToAtakhan: s.crabToAtakhan }, verdict: out.verdict, end: out.end, nEvents: out.events.length }));
if (kv.get('json')) fs.writeFileSync(kv.get('json')!, JSON.stringify(out, null, 1));
