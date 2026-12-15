/** 空气墙排查 ②b：闪现 / 位移技能撞墙测试（headless，真实 tryCast / flashDest）。只读，不改 src。
 *  原版规则（Wiki，非 wad 读数）：
 *   - 冲刺：大多数能穿过地形，终点要在可走区；终点在墙里 → 放到附近可走点（走过墙一半以上可落到墙后）。薇恩 Q（Tumble）受地形阻挡。
 *   - 瞬移 / 闪现（Blink）：落点在墙里 → 放到最近的可走点（同样可借墙延长）。
 *  期望（2026-12-09 德邦定）：冲刺（能过墙）/ 瞬移 / 闪现 = 半墙规则 halfWall（沿施放方向过了墙厚一半落墙后，否则墙前）；薇恩 Q = 墙前停下。
 *  inWall = 途中有帧在墙格里（能越墙的冲刺途中进墙格是正常的）；endInWall = 终点在墙里（必须 0）；tunnel = 一帧的位移线段穿过墙格（薇恩 Q 必须 0）。
 *  另记 dNearest（离目标点最近可走点）与 dTask（墙前规则）做参考。环境变量 AW_OUT 输出目录、AW_MAPS 只跑哪张图。
 *  用法：npx tsx tools/airwall/dash_test.ts [每类测试点=40] → data/dash_<map>.json */
import fs from 'node:fs';
import { makeWorld, addHero, type MapId, type World, type Unit } from './world_kit';
import { buildProbes, type Probe } from './probes';
import { tryCast } from '../../src/game/sim/spells';
import { flashDest } from '../../src/game/sim/summoners';
import { SLOTS } from '../../src/game/sim/data';
const OUT = process.env.AW_OUT ?? '/workspace/share/aram3d/gaps/airwall/data'; fs.mkdirSync(OUT, { recursive: true }); const PER = Number(process.argv[2] ?? 40); const DT = 1 / 30;
const SPELLS: [string, string, 'pass' | 'block' | 'blink'][] = [['Ezreal', 'E', 'blink'], ['Lucian', 'E', 'pass'], ['Zed', 'W', 'pass'], ['Ahri', 'R', 'pass'], ['Sejuani', 'Q', 'pass'], ['Malphite', 'R', 'pass'], ['Braum', 'W', 'pass'], ['Vayne', 'Q', 'block']];
function purge(w: World, u: Unit) { w.events.length = 0; w.units = w.units.filter(o => o.isStructure || o === u); w.projectiles = []; u.hp = u.maxHp; }
function place(u: Unit, x: number, z: number, face: number) { u.x = u.px = x; u.z = u.pz = z; u.path = []; u.dest = null; u.dash = null; u.target = null; u.pending = null; u.castLock = 0; u.windup = null; u.face = face; u.recast = null as any; }
const out: any = {};
for (const map of (process.env.AW_MAPS ?? 'map11,map12').split(',') as MapId[]) {
  const base = makeWorld(map); const nav = base.nav;
  const probes = buildProbes(base.w, nav, map, PER, 21, base.m.placements).filter(p => ['地形边缘', '窄口', '墙角(内)', '墙角(外)', '河道', '野怪营地', '草丛'].includes(p.cat));
  const nearestTo = (x: number, z: number) => { if (nav.walkable(x, z)) return [x, z]; for (let r = 10; r <= 800; r += 10) { let best: number[] | null = null, bd = 1e9; const n = Math.ceil(2 * Math.PI * r / 10); for (let k = 0; k < n; k++) { const a = k / n * 2 * Math.PI; const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; if (nav.walkable(px, pz)) { const d = r; if (d < bd) { bd = d; best = [px, pz]; } } } if (best) return best; } return [x, z]; };
  const beforeWall = (x: number, z: number, dx: number, dz: number, L: number) => { let lx = x, lz = z; for (let s = 5; s <= L; s += 5) { const px = x + dx * s, pz = z + dz * s; if (!nav.walkable(px, pz)) break; lx = px; lz = pz; } return [lx, lz]; };
  // 德邦 2026-12-09 定的规则（Wiki，非 wad 读数）：沿施放方向，目标点在墙里时，过了这堵墙厚度的一半 → 落到墙后第一个可走点，否则落到墙前最后一个可走点
  const halfWall = (x: number, z: number, dx: number, dz: number, L: number) => {
    const P = (s: number) => [x + dx * s, z + dz * s]; const [tx, tz] = P(L); if (nav.walkable(tx, tz)) return [tx, tz];
    let a = -1; for (let s = L; s >= 0; s -= 5) if (nav.walkable(...(P(s) as [number, number]))) { a = s; break; } if (a < 0) return [x, z];
    const ws = a + 5; let b = -1; for (let s = L; s <= L + (L - ws) + 5; s += 5) if (nav.walkable(...(P(s) as [number, number]))) { b = s; break; }
    if (b >= 0 && L - ws >= (b - ws) / 2) return P(b); return P(a);
  };
  // 先在开阔处量实际射程
  const open = [map === 'map11' ? [7400, 7450] : [6470, 6350]] as number[][];
  const R: any = { map, spells: {} };
  const runCast = (w: World, u: Unit, slot: string, x: number, z: number, tx: number, tz: number) => {
    purge(w, u); place(u, x, z, Math.atan2(tx - x, tz - z)); const i = SLOTS.indexOf(slot as any); const s = u.spells[i]; s.rank = Math.max(1, s.rank); s.cd = 0; (s as any).mcLeft = 0; u.mp = u.maxMp; u.level = 11;
    const r = tryCast(w, u, slot as any, { x: tx, z: tz, unit: null }); let wallT = 0, started = false, tunnel = 0; let qx = u.x, qz = u.z;
    for (let t = 0; t < 2.0; t += DT) { purge(w, u); w.step(DT); if (!nav.walkable(u.x, u.z)) wallT++; if (u.dash && !nav.lineWalkable(qx, qz, u.x, u.z)) tunnel++; qx = u.x; qz = u.z; if (u.dash) started = true; if (started && !u.dash && u.castLock <= 0) break; }
    return { r, wallT, tunnel, end: [u.x, u.z], endIn: !nav.walkable(u.x, u.z) };
  };
  for (const [cid, slot, rule] of SPELLS) {
    const { w } = makeWorld(map); const u = addHero(w, cid, map);
    const [ox, oz] = open[0]; const c0 = runCast(w, u, slot, ox, oz, ox + 3000, oz); const range = Math.hypot(c0.end[0] - ox, c0.end[1] - oz);
    const rows: any[] = [];
    for (const p of probes) for (const deg of [0, 30, -30]) {
      const a = deg * Math.PI / 180; const dx = p.nx * Math.cos(a) - p.nz * Math.sin(a), dz = p.nx * Math.sin(a) + p.nz * Math.cos(a);
      const tx = p.x + dx * range, tz = p.z + dz * range; if (nav.lineWalkable(p.x, p.z, tx, tz)) continue; // 只测路上有墙的
      const c = runCast(w, u, slot, p.x, p.z, p.x + dx * 3000, p.z + dz * 3000); if (c.r !== true) { rows.push({ cat: p.cat, x: Math.round(p.x), z: Math.round(p.z), deg, castFail: String(c.r) }); continue; }
      const exp = rule === 'block' ? beforeWall(p.x, p.z, dx, dz, range) : halfWall(p.x, p.z, dx, dz, range); const nw = nearestTo(tx, tz); const dNearest = Math.round(Math.hypot(c.end[0] - nw[0], c.end[1] - nw[1]));
      const d = Math.hypot(c.end[0] - exp[0], c.end[1] - exp[1]); const crossExp = !nav.lineWalkable(p.x, p.z, exp[0], exp[1]); const crossOurs = !nav.lineWalkable(p.x, p.z, c.end[0], c.end[1]);
      const cls = d <= 60 ? 'match' : crossExp && !crossOurs ? '应过墙未过' : !crossExp && crossOurs ? '不该过墙却过了' : '落点偏差';
      rows.push({ cat: p.cat, x: Math.round(p.x), z: Math.round(p.z), deg, dir: [+dx.toFixed(3), +dz.toFixed(3)], end: c.end.map(Math.round), exp: exp.map(Math.round), d: Math.round(d), crossExp, crossOurs, wallT: c.wallT, tunnel: c.tunnel, endIn: c.endIn, cls, dNearest, travelled: Math.round(Math.hypot(c.end[0] - p.x, c.end[1] - p.z)) });
    }
    const n = rows.filter(r => !r.castFail).length; const k = (c: string) => rows.filter(r => r.cls === c).length;
    R.spells[`${cid}.${slot}`] = { rule, range: Math.round(range), n, castFail: rows.filter(r => r.castFail).length, match: k('match'), 应过墙未过: k('应过墙未过'), 不该过墙却过了: k('不该过墙却过了'), 落点偏差: k('落点偏差'), inWall: rows.filter(r => r.wallT).length, endInWall: rows.filter(r => r.endIn).length, crossOurs: rows.filter(r => r.crossOurs).length, tunnel: rows.filter(r => r.tunnel).length, rows };
    console.log(map, cid, slot, rule, 'range', Math.round(range), JSON.stringify({ n, match: k('match'), 应过墙未过: k('应过墙未过'), 不该过墙却过了: k('不该过墙却过了'), 落点偏差: k('落点偏差'), inWall: rows.filter(r => r.wallT).length, endInWall: rows.filter(r => r.endIn).length, crossOurs: rows.filter(r => r.crossOurs).length, tunnel: rows.filter(r => r.tunnel).length, castFail: rows.filter(r => r.castFail).length }));
  }
  // 闪现：直接用游戏的 flashDest（400）
  { const { w } = makeWorld(map); const u = addHero(w, 'Garen', map); const rows: any[] = [];
    for (const p of probes) for (const deg of [0, 30, -30]) {
      const a = deg * Math.PI / 180; const dx = p.nx * Math.cos(a) - p.nz * Math.sin(a), dz = p.nx * Math.sin(a) + p.nz * Math.cos(a); const tx = p.x + dx * 400, tz = p.z + dz * 400; if (nav.lineWalkable(p.x, p.z, tx, tz)) continue;
      place(u, p.x, p.z, 0); const end = flashDest(w, u, tx, tz, 400); const en = nearestTo(tx, tz); const ew = halfWall(p.x, p.z, dx, dz, 400); const tIn0 = !nav.walkable(tx, tz); const et = tIn0 ? beforeWall(p.x, p.z, dx, dz, 400) : [tx, tz];
      const dW = Math.hypot(end[0] - ew[0], end[1] - ew[1]), dT = Math.hypot(end[0] - et[0], end[1] - et[1]);
      const tgtIn = !nav.walkable(tx, tz); const crossW = !nav.lineWalkable(p.x, p.z, ew[0], ew[1]), crossO = !nav.lineWalkable(p.x, p.z, end[0], end[1]);
      rows.push({ cat: p.cat, x: Math.round(p.x), z: Math.round(p.z), deg, dir: [+dx.toFixed(3), +dz.toFixed(3)], tgtIn, end: end.map(Math.round), expWiki: ew.map(Math.round), expTask: et.map(Math.round), dWiki: Math.round(dW), dTask: Math.round(dT), dNearest: Math.round(Math.hypot(end[0] - en[0], end[1] - en[1])), crossWiki: crossW, crossOurs: crossO, inWall: !nav.walkable(end[0], end[1]), cls: dW <= 60 ? 'match' : crossW && !crossO ? '应过墙未过' : !crossW && crossO ? '不该过墙却过了' : '落点偏差' });
    }
    const k = (c: string) => rows.filter(r => r.cls === c).length;
    R.spells['Flash'] = { rule: 'halfWall', range: 400, n: rows.length, match: k('match'), 应过墙未过: k('应过墙未过'), 不该过墙却过了: k('不该过墙却过了'), 落点偏差: k('落点偏差'), tgtInWall: rows.filter(r => r.tgtIn).length, matchTaskRule: rows.filter(r => r.dTask <= 60).length, matchNearest: rows.filter(r => r.dNearest <= 60).length, inWall: rows.filter(r => r.inWall).length, rows };
    console.log(map, 'Flash', JSON.stringify({ n: rows.length, match: k('match'), 应过墙未过: k('应过墙未过'), 不该过墙却过了: k('不该过墙却过了'), 落点偏差: k('落点偏差'), matchTaskRule: rows.filter(r => r.dTask <= 60).length, inWall: rows.filter(r => r.inWall).length }));
  }
  out[map] = R; fs.writeFileSync(`${OUT}/dash_${map}.json`, JSON.stringify(R));
}
