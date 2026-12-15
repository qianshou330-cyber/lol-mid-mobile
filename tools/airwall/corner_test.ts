/** 空气墙修复 #14：凸墙角绕行测试（headless，点地走路 cmdMove）。
 *  取「墙角(外)」和「窄口」测试点 P，在 P 周围 220 处取起点 S、终点 T（夹角 ≥ 90°），要求 S、T 可走、S→T 直线被墙挡、A* 路长 ≤ 直线 × 1.8（= 绕着这个角走）。
 *  每帧记位移：路径没走完时位移 < 应走的 50% 记一帧「卡顿」；连续 ≥ 2 帧记一次「卡一下」；超时 / 提前停下也记。
 *  用法：AW_OUT=<dir> AW_MAPS=map11 npx tsx tools/airwall/corner_test.ts [每类测试点=120] → corner_<map>.json */
import fs from 'node:fs';
import { makeWorld, addHero, type MapId, type World, type Unit } from './world_kit';
import { buildProbes } from './probes';
const OUT = process.env.AW_OUT ?? '/workspace/share/aram3d/gaps/airwall/data'; fs.mkdirSync(OUT, { recursive: true });
const PER = Number(process.argv[2] ?? 120); const DT = 1 / 30;
const pathLen = (pts: number[][]) => { let L = 0; for (let k = 1; k < pts.length; k++) L += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); return L; };
function purge(w: World, u: Unit) { w.events.length = 0; w.units = w.units.filter(o => o.isStructure || o === u); w.projectiles = []; u.hp = u.maxHp; u.buffs = []; }
function place(u: Unit, x: number, z: number) { u.x = u.px = x; u.z = u.pz = z; u.path = []; u.dest = null; u.dash = null; u.target = null; u.pending = null; u.castLock = 0; u.windup = null; }
for (const map of (process.env.AW_MAPS ?? 'map11,map12').split(',') as MapId[]) {
  const { w, nav, m } = makeWorld(map); const u = addHero(w, 'Garen', map); const ms = u.moveSpeed;
  const probes = buildProbes(w, nav, map, PER, 13, m.placements).filter(p => p.cat === '墙角(外)' || p.cat === '窄口');
  const rows: any[] = [];
  for (const p of probes) for (let k = 0; k < 8; k++) for (const turn of [100, 135, -100, -135]) {
    const a = k * Math.PI / 4, b = a + turn * Math.PI / 180; const sx = p.x + Math.cos(a) * 220, sz = p.z + Math.sin(a) * 220, tx = p.x + Math.cos(b) * 220, tz = p.z + Math.sin(b) * 220;
    if (!nav.walkable(sx, sz) || !nav.walkable(tx, tz) || nav.lineWalkable(sx, sz, tx, tz)) continue;
    const plan = nav.findPath(sx, sz, tx, tz); if (!plan) continue; const L = pathLen(plan); if (L > Math.hypot(tx - sx, tz - sz) * 1.8) continue;
    purge(w, u); place(u, sx, sz); w.cmdMove(u, tx, tz);
    const T = L / ms * 1.5 + 0.5; let t = 0, slow = 0, run = 0, hitches = 0, px = u.x, pz = u.z, wallT = 0;
    while (t < T && u.path.length) { purge(w, u); w.step(DT); t += DT; const st = Math.hypot(u.x - px, u.z - pz); px = u.x; pz = u.z; if (!nav.walkable(u.x, u.z)) wallT++;
      if (u.path.length && st < 0.5 * ms * DT) { slow++; run++; if (run === 2) hitches++; } else run = 0; }
    const rem = Math.hypot(u.x - tx, u.z - tz); const flags: string[] = [];
    if (hitches) flags.push('卡一下'); if (u.path.length && rem > 60) flags.push('超时未到'); if (!u.path.length && rem > 60) flags.push('提前停下'); if (wallT) flags.push('卡进墙');
    rows.push({ cat: p.cat, px: Math.round(p.x), pz: Math.round(p.z), s: [Math.round(sx), Math.round(sz)], t: [Math.round(tx), Math.round(tz)], plan: Math.round(L), time: +t.toFixed(2), ideal: +(L / ms).toFixed(2), slow, hitches, rem: Math.round(rem), flags });
  }
  const cnt = (f: string) => rows.filter(r => r.flags.includes(f)).length;
  const sum = { n: rows.length, 卡一下: cnt('卡一下'), 超时未到: cnt('超时未到'), 提前停下: cnt('提前停下'), 卡进墙: cnt('卡进墙'), slowFrames: rows.reduce((a, r) => a + r.slow, 0), timeRatio: +(rows.reduce((a, r) => a + r.time, 0) / Math.max(1e-9, rows.reduce((a, r) => a + r.ideal, 0))).toFixed(3) };
  console.log(map, JSON.stringify(sum)); fs.writeFileSync(`${OUT}/corner_${map}.json`, JSON.stringify({ map, summary: sum, rows }));
}
