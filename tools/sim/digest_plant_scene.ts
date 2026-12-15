// r3 candidate4 第 6 个固定 stateDigest：峡谷植物「被打掉」脚本场景（不是自然局；德邦总管 12:2x 批准加入 run_all）。
// 场景：峡谷 seed=1 default，150 s 起把 3 名蓝方英雄摆在第一株存活植物 110 单位外一圈，每 tick 强制 target=植物直到它被打掉，并给蓝方视野；其余照常，跑 400 s。
// 建局方式、逐 tick 记录和 digest 算法与 r3_sim_swallow/trace.ts 相同（digest = M.hashes 每秒一次的 sha256 前 24 位）。
// 基线（candidate4，含 1a14c5c 植物修复）：0f0bf97d043c9010f9dba32f
// 用法：npx tsx tools/sim/digest_plant_scene.ts repo=<worktree> [out=<日志文件>]
import fs from 'node:fs';
import { createHash } from 'node:crypto';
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
const MAP: string = 'rift', SEED = 1, LINEUP: string = 'default', SEC = 400; // 固定场景，不接受其它参数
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
const nm = (u: any) => u ? `${u.kind === 'champion' ? u.def?.id : (u.name ?? u.kind)}#${u.id}(t${u.team})` : '-';
const out: string[] = [];
out.push('阵容 ' + w.champions().map(nm).join(' '));
const P: any = (w as any).plants; let logN = P ? P.log.length : 0;
const lee = w.champions().filter(c => c.def?.id === 'LeeSin');
out.push('植物系统 ' + (P ? '有' : '无') + '；李青 ' + (lee.map(nm).join(' ') || '无'));
const FORCE = true, AT = 150; let forced: any = null; // 固定场景
const rc = new Map<number, boolean>(); let tick = 0; let staleTotal = 0; const trig: any[] = [];
while (!w.winner && w.time < SEC) {
  if (FORCE && P) {
    if (!forced && w.time >= AT) { const p = P.plants.find((x: any) => x.alive); if (p) { const bl = w.champions().filter(c => c.team === 100 && c.alive).slice(0, 3); const el = w.champions().filter(c => c.team === 200 && c.alive)[0];
      bl.forEach((c, i) => { const a = i * 2.1; c.x = p.x + Math.cos(a) * 110; c.z = p.z + Math.sin(a) * 110; c.path = []; c.dash = null; }); forced = { p, bl, since: w.time };
      w.reveals.push({ team: 100, x: p.x, z: p.z, r: 900, until: 1e9 } as any);
      out.push('FORCE t=' + w.time.toFixed(3) + ' tick=' + tick + ' 目标植物 ' + p.ai.plant + ' ' + p.ai.spot + ' 攻击者 ' + bl.map(nm).join('，') + '；在其 110 单位处围成一圈，每 tick 强制 target=植物（直到被打掉）'); }
    }
    if (forced && forced.p.alive) for (const c of forced.bl) { c.target = forced.p; }
  }
  const before = new Map<number, boolean>(); for (const l of lee) before.set(l.id, !!l.recast);
  M.step(thinkChampion); tick++;
  const tt = w.time.toFixed(3);
  if (P) {
    for (; logN < P.log.length; logN++) { const e = P.log[logN]; if (e.ev === 'trigger') {
      const stale = w.units.filter((o: any) => o.target && o.target.ai?.plant && !o.target.alive);
      staleTotal += stale.length;
      trig.push(e);
      out.push(`PLANT t=${tt} tick=${tick} 打掉 ${e.type} ${e.id}；tick 末仍指向已死植物的单位 ${stale.length} 个${stale.length ? '：' + stale.map((o: any) => nm(o) + (o.windup ? '[前摇中]' : '') + '→' + nm(o.target)).join('，') : ''}`);
    } }
  }
  for (const e of w.events as any[]) {
    if (e.t === 'anim' && e.u.def?.id === 'LeeSin' && e.clip === 'Q') out.push(`LEE t=${tt} tick=${tick} ${nm(e.u)} anim:Q（本 tick 开始时 recast=${before.get(e.u.id)}）`);
    if (e.t === 'passive' && e.key === 'LeeSin.flurry') out.push(`LEE t=${tt} tick=${tick} ${nm(e.u)} flurry on=${e.on} stacks=${e.stacks}${e.amount !== undefined ? ' amount=' + (+e.amount).toFixed(1) : ''}`);
  }
  w.events.length = 0;
}
const dig = createHash('sha256').update(M.hashes.map((h: any) => h[0] + ':' + h[1]).join(',')).digest('hex').slice(0, 24);
out.push(`SUMMARY digest=${dig} ticks=${tick} end=${w.time.toFixed(2)} winner=${w.winner ?? '-'} 植物被打掉=${trig.length} tick末仍指向已死植物的单位累计=${staleTotal}`);
if (kv.get('out')) fs.writeFileSync(kv.get('out')!, out.join('\n') + '\n');
console.log(out[out.length - 1]);
