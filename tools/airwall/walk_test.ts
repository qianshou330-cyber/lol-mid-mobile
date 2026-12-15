/** 空气墙排查 ②：自动化走路测试（headless，直接驱动英雄，用真实 World.step / cmdMove）。只读，不改 src。
 *  J 摇杆贴墙：每 1/30 s 一次 cmdMove(英雄前方 400)（= touchHud.joyTick），方向 = 墙法线 0/±45/±70°，跑 1.0 s
 *  C 点地走路：从测试点 cmdMove 到 600–2000 外的随机可走点，超时 = A* 路长 / 移速 × 1.3 + 1 s
 *  S 建筑穿越：从塔 / 水晶 / 召唤水晶一侧 cmdMove 到另一侧，看英雄中心离建筑中心的最近距离
 *  用法：npx tsx tools/airwall/walk_test.ts [每类测试点=60] → data/walk_<map>.json */
import fs from 'node:fs';
import { makeWorld, addHero, type MapId, type World, type Unit } from './world_kit';
import { buildProbes, catCounts, lcg, type Probe } from './probes';
import { dhypot } from '../../src/game/sim/dmath';
const OUT = process.env.AW_OUT ?? '/workspace/share/aram3d/gaps/airwall/data'; fs.mkdirSync(OUT, { recursive: true });
const PER = Number(process.argv[2] ?? 60); const DT = 1 / 30;
const pathLen = (pts: [number, number][]) => { let L = 0; for (let k = 1; k < pts.length; k++) L += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); return L; };
function purge(w: World, hero: Unit) { w.events.length = 0; w.units = w.units.filter(o => o.isStructure || o === hero); w.projectiles = []; hero.hp = hero.maxHp; hero.buffs = []; }
function place(w: World, u: Unit, x: number, z: number) { u.x = u.px = x; u.z = u.pz = z; u.path = []; u.dest = null; u.dash = null; u.target = null; u.pending = null; u.castLock = 0; u.windup = null; u.alive = true; }
const results: any = {};
for (const map of (process.env.AW_MAPS ?? 'map11,map12').split(',') as MapId[]) {
  const { w, nav, m } = makeWorld(map); const hero = addHero(w, 'Garen', map); const ms = hero.moveSpeed;
  const probes = buildProbes(w, nav, map, PER, 7, m.placements);
  const R: any = { map, hero: 'Garen', ms, probeCounts: catCounts(probes), joy: [], click: [], struct: [] };
  const inWall = () => !nav.walkable(hero.x, hero.z);
  // ---- J：摇杆贴墙 ----
  for (const p of probes) for (const deg of [0, 45, -45, 70, -70]) {
    purge(w, hero); place(w, hero, p.x, p.z);
    const a = deg * Math.PI / 180; const dx = p.nx * Math.cos(a) - p.nz * Math.sin(a), dz = p.nx * Math.sin(a) + p.nz * Math.cos(a);
    let wallT = 0, trav = 0, maxStill = 0, still = 0, px = hero.x, pz = hero.z;
    for (let k = 0; k < 30; k++) { purge(w, hero); (w.cmdMove as any)(hero, hero.x + dx * 400, hero.z + dz * 400, true); w.step(DT); /* joy = true：同峡谷手机摇杆（touchMove 在峡谷带 joy:1）；大乱斗 / 修复前的代码忽略这个参数 */ const st = Math.hypot(hero.x - px, hero.z - pz); trav += st; if (st < 0.5) { still++; maxStill = Math.max(maxStill, still); } else still = 0; px = hero.x; pz = hero.z; if (inWall()) wallT++; }
    const Dx = hero.x - p.x, Dz = hero.z - p.z; const along = Dx * dx + Dz * dz; const disp = Math.hypot(Dx, Dz);
    // 墙的切向方向上能走多远（判断「本该滑动」）：沿 dir 在切向的分量方向逐格看 3 格内是否可走
    const tx = dx - (dx * p.nx + dz * p.nz) * p.nx, tz = dz - (dx * p.nx + dz * p.nz) * p.nz; const tl = Math.hypot(tx, tz);
    let slideRoom = 0; if (tl > 1e-3) for (let s = 25; s <= 200; s += 25) { if (nav.lineWalkable(p.x, p.z, p.x + tx / tl * s, p.z + tz / tl * s)) slideRoom = s; else break; }
    const free = nav.lineWalkable(p.x, p.z, p.x + dx * 150, p.z + dz * 150);
    const flags: string[] = [];
    if (wallT) flags.push('卡进墙');
    if (deg !== 0 && slideRoom >= 150 && disp < 0.15 * ms) flags.push('贴墙不滑');
    if (free && disp < 0.3 * ms) flags.push('前方可走却走不动');
    if (along < -0.25 * ms) flags.push('反向');
    if (trav > 1.6 * ms) flags.push('绕远');
    R.joy.push({ cat: p.cat, x: Math.round(p.x), z: Math.round(p.z), deg, dir: [+dx.toFixed(3), +dz.toFixed(3)], disp: Math.round(disp), along: Math.round(along), trav: Math.round(trav), maxStill, wallT, slideRoom, free, flags });
  }
  // ---- C：点地走路 ----
  const rnd = lcg(11);
  for (const p of probes) {
    let tx = 0, tz = 0, ok = false; for (let t = 0; t < 40 && !ok; t++) { const ang = rnd() * Math.PI * 2, d = 600 + rnd() * 1400; tx = p.x + Math.cos(ang) * d; tz = p.z + Math.sin(ang) * d; ok = nav.walkable(tx, tz); }
    if (!ok) continue;
    purge(w, hero); place(w, hero, p.x, p.z); w.cmdMove(hero, tx, tz); const plan = hero.path.length ? pathLen([[p.x, p.z], ...hero.path] as any) : 0; const dest = hero.path.length ? hero.path[hero.path.length - 1] : null;
    if (!dest) { R.click.push({ cat: p.cat, x: Math.round(p.x), z: Math.round(p.z), tx: Math.round(tx), tz: Math.round(tz), flags: ['无路径'] }); continue; }
    const T = plan / ms * 1.3 + 1; let t = 0, still = 0, maxStill = 0, wallT = 0, px = hero.x, pz = hero.z, stopShort = false;
    while (t < T) { purge(w, hero); w.step(DT); t += DT; const st = Math.hypot(hero.x - px, hero.z - pz); if (st < 0.5 && hero.path.length) { still++; maxStill = Math.max(maxStill, still); } else still = 0; px = hero.x; pz = hero.z; if (inWall()) wallT++; if (!hero.path.length) break; }
    const rem = Math.hypot(hero.x - dest[0], hero.z - dest[1]); if (!hero.path.length && rem > 60) stopShort = true;
    const flags: string[] = []; if (wallT) flags.push('卡进墙'); if (hero.path.length && rem > 60) flags.push('超时未到'); if (stopShort) flags.push('提前停下'); if (maxStill >= 15) flags.push('原地卡住≥0.5s');
    R.click.push({ cat: p.cat, x: Math.round(p.x), z: Math.round(p.z), tx: Math.round(dest[0]), tz: Math.round(dest[1]), plan: Math.round(plan), t: +t.toFixed(2), T: +T.toFixed(2), rem: Math.round(rem), end: [Math.round(hero.x), Math.round(hero.z)], maxStill, flags });
  }
  // ---- S：建筑穿越 ----
  for (const s of w.units.filter(u => u.isStructure && u.sub !== 'shrine')) for (const ang of [0, 45, 90, 135]) {
    const a = ang * Math.PI / 180; const ux = Math.cos(a), uz = Math.sin(a); const D = s.radius + 350;
    const ax = s.x - ux * D, az = s.z - uz * D, bx = s.x + ux * D, bz = s.z + uz * D; if (!nav.walkable(ax, az) || !nav.walkable(bx, bz)) continue;
    purge(w, hero); place(w, hero, ax, az); w.cmdMove(hero, bx, bz); let minD = 1e9; let t = 0;
    while (t < 6 && (hero.path.length)) { purge(w, hero); w.step(DT); t += DT; minD = Math.min(minD, Math.hypot(hero.x - s.x, hero.z - s.z)); }
    const arrived = Math.hypot(hero.x - bx, hero.z - bz) < 60;
    R.struct.push({ kind: s.kind, sub: s.sub, team: s.team, lane: s.laneName ?? '', sx: Math.round(s.x), sz: Math.round(s.z), r: s.radius, ang, minD: Math.round(minD), arrived, t: +t.toFixed(2), passedThrough: map === 'map12' ? minD < s.radius * 0.9 : minD < s.radius * 0.5 }); // 峡谷：原版格子里建筑本身就是墙（flag 70），只看是否明显进入建筑中心区
  }
  const cnt = (arr: any[], f: string) => arr.filter(r => r.flags?.includes(f)).length;
  R.summary = {
    joy: { n: R.joy.length, ...Object.fromEntries(['卡进墙', '贴墙不滑', '前方可走却走不动', '反向', '绕远'].map(f => [f, cnt(R.joy, f)])) },
    click: { n: R.click.length, ...Object.fromEntries(['卡进墙', '超时未到', '提前停下', '原地卡住≥0.5s', '无路径'].map(f => [f, cnt(R.click, f)])) },
    struct: { n: R.struct.length, passedThrough: R.struct.filter((r: any) => r.passedThrough).length, byKind: Object.fromEntries(['turret', 'inhibitor', 'nexus'].map(k => [k, `${R.struct.filter((r: any) => r.kind === k && r.passedThrough).length}/${R.struct.filter((r: any) => r.kind === k).length}`])) },
  };
  console.log(map, JSON.stringify(R.probeCounts), JSON.stringify(R.summary));
  results[map] = R; fs.writeFileSync(`${OUT}/walk_${map}.json`, JSON.stringify(R));
}
