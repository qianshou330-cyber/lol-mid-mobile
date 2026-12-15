/** r3_sim_alloc：模拟层每 tick 分配测量（无浏览器，node）。
 *  两种模式（key=value 参数）：
 *   mode=measure  map=aram|rift seed=1 lineup=default|rand sec=600 win=10 [out=json]
 *       Match.step 逐 tick 推进（同浏览器：指令队列 + World.step + hist.onEvent + 每秒 stateHash），每 tick 前后读 V8 heapUsed，
 *       只累加正增量（GC 发生的那个 tick 记入 lostTicks，不计）。按 win 秒一个窗口输出：分配字节、折算 MB/s、窗口内「英雄对英雄伤害」（团战强度）。
 *   mode=profile  windows=t0,t1,...（模拟秒，窗口长 win）  out=raw.json
 *       同一局面（同种子逐 tick 确定）只在给定窗口内开 V8 sampling heap profiler（含已被 GC 回收的对象），保存原始 profile 供 alloc_report.mjs 汇总。
 *  用法：先用 esbuild 打包（build_harness.sh），再 node --expose-gc --min-semi-space-size=64 --max-semi-space-size=64 bundle.mjs mode=... */
import fs from 'node:fs';
import v8 from 'node:v8';
import { createHash } from 'node:crypto';
import inspector from 'node:inspector';
import { NavGrid } from '../../src/game/nav';
import { World, type Team } from '../../src/game/sim/world';
import { Match } from '../../src/game/sim/match';
import { thinkChampion } from '../../src/game/sim/ai';
import { SPELLS, applyAramChampDef, type ChampDef } from '../../src/game/sim/data';
import { loadShop } from '../../src/game/sim/shop';
import { pickLineup } from '../../src/game/lineup';
import { classicLineup, ROLES } from '../../src/game/roles';
import { lcg } from '../../src/game/sim/rng';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';

const kv = new Map(process.argv.slice(2).map(a => a.split('=') as [string, string]));
const MODE = kv.get('mode') ?? 'measure', MAP = kv.get('map') ?? 'aram', SEED = Number(kv.get('seed') ?? 1), LINEUP = kv.get('lineup') ?? 'default';
const SEC = Number(kv.get('sec') ?? 600), WIN = Number(kv.get('win') ?? 10), HZ = 30, dt = 1 / HZ;
const REPO = kv.get('repo') ?? process.cwd();
const PUB = REPO + '/assets_riot/public';
(globalThis as any).fetch = async (url: string) => { const b = fs.readFileSync(PUB + url); return { ok: true, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; };
Math.random = () => { throw new Error('模拟里不该调用 Math.random'); };
const MID = MAP === 'rift' ? 'map11' : 'map12';
const ver = JSON.parse(fs.readFileSync(PUB + '/riot/ddragon/current.json', 'utf8')).version;
const m = JSON.parse(fs.readFileSync(PUB + '/riot/map/' + MID + '/map.json', 'utf8')); const nb = fs.readFileSync(PUB + '/riot/map/' + MID + '/' + m.navgrid.file);
const N = m.navgrid.width * m.navgrid.height; const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength);
const nav = new NavGrid(m.navgrid, new Uint16Array(ab, m.navgrid.flagsOffset, N), new Float32Array(ab, m.navgrid.heightsOffset, N));
const rules = JSON.parse(fs.readFileSync(PUB + '/riot/rules/' + MID + '.json', 'utf8'));
if (MAP === 'rift') {
  rules.summoners = JSON.parse(fs.readFileSync(PUB + '/riot/rules/summoners.json', 'utf8'));
  const nd = [PUB, REPO + '/.gap_assets/public'].map(r => r + '/riot/map/map11/srx/navdelta.json').find(p => fs.existsSync(p)); rules.riftTerrain = { navdelta: nd ? JSON.parse(fs.readFileSync(nd, 'utf8')) : undefined };
}
const mk = (c: any): ChampDef => { const dd = JSON.parse(fs.readFileSync(PUB + '/riot/ddragon/' + ver + '/data/zh_CN/champion/' + c.id + '.json', 'utf8')).data[c.id]; const r = JSON.parse(fs.readFileSync(PUB + '/riot/rules/champions/' + c.id + '.json', 'utf8'));
  const d = { id: c.id, key: c.id.toLowerCase(), name: dd.name, dd: { ...dd, spells: dd.spells.map((s: any) => ({ ...s, image: '' })) }, rules: r, spells: SPELLS[c.id] ?? {}, ranged: dd.stats.attackrange > 300, skinRed: c.red } as ChampDef;
  return MAP === 'rift' ? d : applyAramChampDef(d); };
const pool: ChampDef[] = (champs as any).champions.filter((c: any) => SPELLS[c.id] && fs.existsSync(PUB + '/riot/rules/champions/' + c.id + '.json')).map(mk).filter((d: ChampDef) => d.rules);
const w = new World(nav, rules, m.placements, (maps as any).maps[MID].lanes.mid, SEED);
w.shop = await loadShop(ver, MAP === 'rift' ? 'map11' : undefined);
const lr = lcg(SEED * 7919 + 13);
const randPick = (n: number) => { const ps = pool.slice(); const out: ChampDef[] = []; for (let i = 0; i < n; i++) out.push(ps.splice(Math.floor(lr() * ps.length), 1)[0]); return out; };
if (MAP === 'rift') {
  const LU = LINEUP === 'rand' ? { blue: randPick(5), red: randPick(5) } : classicLineup(pool, [], [], lcg(SEED));
  for (let i = 0; i < 5; i++) for (const [t, d] of [[100, LU.blue[i]], [200, LU.red[i]]] as [Team, ChampDef][]) { const a = w.addChampion(d, t, i); a.ai.role = ROLES[i]; a.ai.off = ROLES[i] === 'support' ? -120 : 0; }
} else {
  const LU = LINEUP === 'rand' ? { blue: randPick(5), red: randPick(5) } : pickLineup(pool, { get: () => null, has: () => false });
  for (let i = 0; i < 5; i++) { const a = w.addChampion(LU.blue[i], 100, i); a.ai.off = (i - 2) * 110; const b = w.addChampion(LU.red[i], 200, i); b.ai.off = (i - 2) * 110; }
}
w.configureSummoners(null);
const M = new Match(w, { hashEvery: 30 });
const label = MAP + ' seed' + SEED + ' ' + LINEUP;
const champDmg = () => { let s = 0; for (const c of w.champions()) s += c.dmgToChamps; return s; };
const stepOnce = () => { M.step(thinkChampion); w.events.length = 0; };

if (MODE === 'measure') {
  const hu = () => v8.getHeapStatistics().used_heap_size;
  // 校准：两次读 heapUsed 本身带来的分配（每 tick 一对）
  let cal = 0; for (let i = 0; i < 2000; i++) { const a = hu(); const b = hu(); cal += b - a; } cal /= 2000;
  console.log('校准', JSON.stringify({ readOverheadBytesPerPair: +cal.toFixed(1) }));
  const wins: any[] = []; let nWin = Math.ceil(SEC / WIN);
  let wallStart = performance.now();
  for (let wi = 0; wi < nWin && !w.winner; wi++) {
    global.gc?.();
    const t0 = w.time, d0 = champDmg(); let bytes = 0, lost = 0, ticks = 0; const wall0 = performance.now();
    const end = t0 + WIN - 1e-6;
    while (!w.winner && w.time < end) { const a = hu(); stepOnce(); const b = hu(); const d = b - a - cal; if (d < -262144) lost++; else bytes += d; ticks++; /* 单 tick 读数掉 >256KB = 这一 tick 里发生了 GC，丢弃；小幅负值是 heapUsed 读数粒度噪声，照实累加 */ }
    const simSec = ticks / HZ;
    wins.push({ t0: Math.round(t0), ticks, lostTicks: lost, MB: +(bytes / 1048576).toFixed(2), MBps: +(bytes / 1048576 / simSec).toFixed(3), champDmg: Math.round(champDmg() - d0), alive: w.champions().filter(c => c.alive).length, units: w.units.filter(u => u.alive).length, wallMs: Math.round(performance.now() - wall0) });
  }
  const tot = wins.reduce((s, x) => s + x.MB, 0), ts = wins.reduce((s, x) => s + x.ticks, 0) / HZ;
  const sortedD = wins.filter(x => x.t0 >= 30).sort((a, b) => b.champDmg - a.champDmg);
  const fight = sortedD.slice(0, 6).filter(x => x.champDmg > 0).sort((a, b) => a.t0 - b.t0);
  const med = (a: number[]) => { const s = a.slice().sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN; };
  const sum = { label, seed: SEED, map: MAP, lineup: LINEUP, winSec: WIN, simSecMeasured: +ts.toFixed(1), totalMB: +tot.toFixed(2), overallMBps: +(tot / ts).toFixed(3), overallMBps_after60s: +(wins.filter(x => x.t0 >= 60).reduce((s, x) => s + x.MB, 0) / Math.max(1, wins.filter(x => x.t0 >= 60).reduce((s, x) => s + x.ticks, 0) / HZ)).toFixed(3), fightWindows: fight.map(x => x.t0), fightMedianMBps: +med(fight.map(x => x.MBps)).toFixed(3), fightMeanMBps: +(fight.reduce((s, x) => s + x.MB, 0) / Math.max(1e-9, fight.reduce((s, x) => s + x.ticks, 0) / HZ)).toFixed(3), lostTicksTotal: wins.reduce((s, x) => s + x.lostTicks, 0), wallSec: +((performance.now() - wallStart) / 1000).toFixed(1), winner: w.winner ?? null, stateDigest: createHash('sha256').update(M.hashes.map(h => h[0] + ':' + h[1]).join(',')).digest('hex').slice(0, 24) /* 逐秒 stateHash 的摘要：优化前后必须相同 */ };
  console.log('SUMMARY ' + JSON.stringify(sum));
  for (const x of wins) console.log('WIN ' + JSON.stringify(x));
  if (kv.get('out')) fs.writeFileSync(kv.get('out')!, JSON.stringify({ sum, wins }, null, 1));
} else if (MODE === 'profile') {
  const wl = (kv.get('windows') ?? '').split(',').filter(Boolean).map(Number);
  const s = new inspector.Session(); s.connect(); const post = (mm: string, p: any = {}) => new Promise<any>((res, rej) => s.post(mm, p, (e, r) => (e ? rej(e) : res(r))));
  await post('HeapProfiler.enable');
  const profiles: any[] = []; let simSec = 0;
  for (const t0 of wl) {
    while (!w.winner && w.time < t0 - 1e-6) stepOnce();
    global.gc?.();
    await post('HeapProfiler.startSampling', { samplingInterval: 2048, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    const a = w.time; const end = t0 + WIN - 1e-6; while (!w.winner && w.time < end) stepOnce(); simSec += w.time - a;
    const { profile } = await post('HeapProfiler.stopSampling'); profiles.push(profile);
  }
  fs.writeFileSync(kv.get('out')!, JSON.stringify({ label, windows: wl, win: WIN, simSec, profiles }));
  console.log('PROFILE saved', kv.get('out'), 'simSec', simSec.toFixed(1));
}
