/** gaps B9 第 1 阶段：元素地形寻路 / 草丛无界面验收（山脉新墙真的挡路、单位被推出、海洋新草丛判定生效、渲染那份导航格不被改、大乱斗不建地形）。
 *  第 2 阶段补：云端风带加速、海克斯门（指令队列 / 单向 / 双向 / 冷却 / 打断 / 不可选中）、化学科技植物强化与额外植物、炼狱不改导航。
 *  用法：npx tsx tools/sim/b9_terrain_check.ts [json=输出文件]
 *  需要 .gap_assets/public/riot/map/map11/srx/navdelta.json（tools/convert/convert_map_layers.ts 生成，不进 git）。 */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World, type Team } from '../../src/game/sim/world';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import { NAV_WALL } from '../../src/assets/model';
import { execCommand } from '../../src/game/sim/commands';
import { RIFT_EL_CFG } from '../../src/game/sim/riftElements';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';

const PUB = 'assets_riot/public';
Math.random = () => { throw new Error('模拟里不该调用 Math.random'); };
const kv = new Map(process.argv.slice(2).map(a => a.split('=') as [string, string]));
const ver = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/current.json`, 'utf8')).version;
const navOf = (id: string) => { const m = JSON.parse(fs.readFileSync(`${PUB}/riot/map/${id}/map.json`, 'utf8')); const nb = fs.readFileSync(`${PUB}/riot/map/${id}/${m.navgrid.file}`); const N = m.navgrid.width * m.navgrid.height; const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength); return { m, nav: new NavGrid(m.navgrid, new Uint16Array(ab, m.navgrid.flagsOffset, N).slice(), new Float32Array(ab, m.navgrid.heightsOffset, N).slice()) }; };
const ndPath = ['assets_riot/public', '.gap_assets/public'].map(r => `${r}/riot/map/map11/srx/navdelta.json`).find(p => fs.existsSync(p));
if (!ndPath) throw new Error('缺 navdelta.json：先跑 tools/convert/convert_map_layers.ts');
const navdelta = JSON.parse(fs.readFileSync(ndPath, 'utf8'));
const def = (id: string): ChampDef => { const dd = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/${ver}/data/zh_CN/champion/${id}.json`, 'utf8')).data[id]; const r = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/champions/${id}.json`, 'utf8')); const c = (champs as any).champions.find((x: any) => x.id === id); return { id, key: id.toLowerCase(), name: dd.name, dd: { ...dd, spells: dd.spells.map((s: any) => ({ ...s, image: '' })) }, rules: r, spells: SPELLS[id] ?? {}, ranged: dd.stats.attackrange > 300, skinRed: c?.red ?? 0 }; };
const out: any = { navdelta: ndPath, checks: [] as any[] }; let fail = 0;
const ok = (name: string, pass: boolean, info: any = {}) => { out.checks.push({ name, pass, ...info }); if (!pass) fail++; console.log(`${pass ? '✔' : '✘'} ${name} ${JSON.stringify(info)}`); };

function world(force?: string, rt: any = {}) {
  const { m, nav } = navOf('map11'); const rules = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/map11.json`, 'utf8'));
  rules.summoners = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/summoners.json`, 'utf8'));
  rules.riftTerrain = { navdelta, ...rt };
  const w = new World(nav, rules, m.placements, (maps as any).maps.map11.lanes.mid, 1);
  const A = w.addChampion(def('Garen'), 100 as Team, 0), B = w.addChampion(def('Ahri'), 200 as Team, 0);
  const C = w.addChampion(def('Lux'), 100 as Team, 1);
  return { w, nav0: nav, A, B, C, force };
}
const clusters = (cells: number[], W: number) => { const s = new Set(cells), seen = new Set<number>(), cl: number[][] = []; for (const c of cells) { if (seen.has(c)) continue; const comp = [c], st = [c]; seen.add(c); while (st.length) { const i = st.pop()!; for (const d of [1, -1, W, -W]) { const j = i + d; if (s.has(j) && !seen.has(j)) { seen.add(j); st.push(j); comp.push(j); } } } cl.push(comp); } return cl.sort((a, b) => b.length - a.length); };
const plen = (p: [number, number][] | null) => { if (!p) return -1; let L = 0; for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return Math.round(L); };
const toApply = (w: World, el: string) => { w.riftTerrain!.lock(el); const t = w.time + 10; while (!w.riftTerrain!.applied && w.time < t) w.step(1 / 30); };

// ---------- 山脉：新墙挡路 ----------
{
  const { w, nav0, A } = world(); const nav = w.nav; const W = nav.h.width;
  ok('峡谷 World 的导航格是拷贝（不与传入的同一份）', nav !== nav0 && nav.flags !== nav0.flags);
  const walls0 = nav0.flags.reduce((s, f) => s + (f & NAV_WALL ? 1 : 0), 0);
  const cl = clusters(navdelta.elements.earth.wall, W).slice(0, 6); const tests: any[] = [];
  // 每个大块：找穿过它、两端在块外可走的水平 / 竖直线段
  const delta = new Set<number>(navdelta.elements.earth.wall); // 端点（含周围 1 格）不能在新墙上
  const outside = (P: [number, number]) => { const [x, z] = nav.cellOf(...P); for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (delta.has(nav.idx(x + dx, z + dz))) return false; return true; };
  const pre: { c: number[]; P: [number, number]; Q: [number, number]; before: number; lw0: boolean }[] = [];
  for (const c of cl) {
    let sx = 0, sz = 0; for (const i of c) { sx += i % W; sz += (i / W) | 0; } const [cx, cz] = [Math.round(sx / c.length), Math.round(sz / c.length)];
    const ci = c.reduce((b, i) => Math.hypot(i % W - cx, ((i / W) | 0) - cz) < Math.hypot(b % W - cx, ((b / W) | 0) - cz) ? i : b, c[0]);
    const [mx, mz] = nav.center(ci); let found: any = null;
    for (const [dx, dz] of [[1, 0], [0, 1], [1, 1], [1, -1]]) for (let r = 100; r <= 700 && !found; r += 50) {
      const P: [number, number] = [mx - dx * r, mz - dz * r], Q: [number, number] = [mx + dx * r, mz + dz * r];
      if (nav.walkable(...P) && nav.walkable(...Q) && outside(P) && outside(Q) && nav.lineWalkable(...P, ...Q)) found = { P, Q };
    }
    if (found) pre.push({ c, ...found, before: plen(nav.findPath(found.P[0], found.P[1], found.Q[0], found.Q[1])), lw0: true });
  }
  // A 站进最大块中心
  const big = cl[0]; const [ax, az] = nav.center(big[big.length >> 1]); A.x = ax; A.z = az; A.path = []; A.dest = null;
  toApply(w, 'earth');
  ok('山脉：锁定 + 过渡 8 s（wad）后导航已改', w.riftTerrain!.applied && w.riftTerrain!.cellsChanged > 0, { cellsChanged: w.riftTerrain!.cellsChanged, at: w.riftTerrain!.at, appliedAt: +w.time.toFixed(2) });
  ok('山脉：新墙格都是墙', navdelta.elements.earth.wall.every((i: number) => nav.flags[i] & NAV_WALL));
  for (const t of pre) {
    const lw1 = nav.lineWalkable(...t.P, ...t.Q); const p = nav.findPath(...t.P, ...t.Q); const segsOk = !!p && p.every((q, k) => !k || nav.lineWalkable(...p[k - 1], ...q));
    tests.push({ cells: t.c.length, P: t.P.map(Math.round), Q: t.Q.map(Math.round), straightBefore: t.lw0, straightAfter: lw1, pathBefore: t.before, pathAfter: plen(p), pathAvoidsWalls: segsOk });
  }
  ok('山脉：穿过新岩石的直线改后被挡、寻路绕行且不穿墙', tests.length > 0 && tests.every(t => !t.straightAfter && t.pathAvoidsWalls && t.pathAfter >= t.pathBefore), { tests });
  ok('山脉：站在新墙里的英雄被推到可走格', nav.walkable(A.x, A.z), { from: [Math.round(ax), Math.round(az)], to: [Math.round(A.x), Math.round(A.z)], pushed: w.riftTerrain!.pushed });
  { const p = nav.findPath(9838, 4398, 7400, 7400); ok('山脉：龙坑（wad 营地点 9838,4398）改后仍能走到地图中央', !!p, { pathLen: plen(p) }); }
  { const N = nav.flags.length, id = new Int32Array(N).fill(-1); let comps = 0; for (let i = 0; i < N; i++) { if (id[i] >= 0 || (nav.flags[i] & NAV_WALL)) continue; const st = [i]; id[i] = comps; while (st.length) { const j = st.pop()!; for (const d of [1, -1, W, -W]) { const k = j + d; if (k >= 0 && k < N && id[k] < 0 && !(nav.flags[k] & NAV_WALL)) { id[k] = comps; st.push(k); } } } comps++; } ok('山脉：改后可走区仍连成一块（无孤岛）', comps === 1, { comps }); }
  ok('渲染用的那份导航格没被改', nav0.flags.reduce((s, f) => s + (f & NAV_WALL ? 1 : 0), 0) === walls0, { walls0 });
}
// ---------- 海洋：新草丛判定 ----------
{
  const { w, A, B } = world(); const nav = w.nav; const W = nav.h.width;
  const cl = clusters(navdelta.elements.water.brush, W); const c = cl[0];
  const inner = c.find(i => [1, -1, W, -W].every(d => c.includes(i + d))) ?? c[0]; const [bx, bz] = nav.center(inner);
  // A：在块外、距 B 300–500、直线可走（有视线）、不在草丛
  let ap: [number, number] | null = null;
  for (let r = 300; r <= 500 && !ap; r += 50) for (let k = 0; k < 16 && !ap; k++) { const a = k / 16 * 2 * Math.PI; const P: [number, number] = [bx + Math.cos(a) * r, bz + Math.sin(a) * r]; const pi = nav.idx(...nav.cellOf(...P)); if (pi >= 0 && nav.walkable(...P) && !(nav.flags[pi] & 1) && !c.includes(pi) && nav.lineWalkable(bx, bz, ...P)) ap = P; }
  if (!ap) throw new Error('找不到观察点');
  const put = () => { A.x = ap![0]; A.z = ap![1]; B.x = bx; B.z = bz; A.path = []; B.path = []; A.dest = B.dest = null; A.target = B.target = null; };
  put(); w.step(1 / 30); put(); w.step(1 / 30);
  const before = { brushAt: w.brushAt(bx, bz), visibleToBlue: B.visible[100] };
  toApply(w, 'water'); put(); w.step(1 / 30); put(); w.step(1 / 30);
  const after = { brushAt: w.brushAt(bx, bz), visibleToBlue: B.visible[100] };
  ok('海洋：锁定 + 过渡 9 s（wad）后新草丛写入', w.riftTerrain!.applied && navdelta.elements.water.brush.every((i: number) => (nav.flags[i] & 1) || (nav.flags[i] & NAV_WALL)), { cellsChanged: w.riftTerrain!.cellsChanged, appliedAt: +w.time.toFixed(2) });
  ok('海洋：新草丛有草丛编号，站进去的敌人对草外的人不可见', before.brushAt < 0 && after.brushAt >= 0 && before.visibleToBlue === true && after.visibleToBlue === false, { B: [Math.round(bx), Math.round(bz)], A: ap.map(Math.round), dist: Math.round(Math.hypot(ap[0] - bx, ap[1] - bz)), before, after });
}
// ---------- 第 2 阶段：炼狱（导航不改） ----------
{
  const { w } = world(); const f0 = w.nav.flags.slice(); toApply(w, 'fire');
  ok('炼狱：锁定 + 过渡 8 s 后导航一格不改（德邦：墙不改）', w.riftTerrain!.applied && w.riftTerrain!.cellsChanged === 0 && w.nav.flags.every((v, i) => v === f0[i]), { cellsChanged: w.riftTerrain!.cellsChanged });
}
// ---------- 第 2 阶段：寻路遮罩图（山脉默认用遮罩、投影退路；炼狱遮罩只在默认关的开关打开时用） ----------
{
  const E = navdelta.elements;
  ok('山脉：导航来源 = 寻路遮罩图 navmeshmaskmountain（投影留在 earth_projection）', E.earth?.source === 'navmeshmask' && E.earth_projection?.source === 'projection', { mask: { wall: E.earth?.wall.length, open: E.earth?.open?.length }, projection: { wall: E.earth_projection?.wall.length, open: E.earth_projection?.open?.length }, calib: E.earth?.stats?.maskVsProjection?.calibRegion });
  const { w } = world(undefined, { earthNav: 'projection' }); toApply(w, 'earth'); const pj = E.earth_projection;
  const exp = pj.wall.length + (pj.open?.length ?? 0);
  ok('山脉：earthNav=projection 退路可用（应用投影的格）', w.riftTerrain!.cellsChanged === exp && pj.wall.every((i: number) => w.nav.flags[i] & NAV_WALL), { cellsChanged: w.riftTerrain!.cellsChanged, expected: exp });
  { const { w: w2 } = world(undefined, { infernal: false }); const f0 = w2.nav.flags.slice(); toApply(w2, 'fire'); ok('炼狱：残留层开关关（默认）= 导航一格不改', w2.riftTerrain!.cellsChanged === 0 && w2.nav.flags.every((v, i) => v === f0[i])); }
  { const { w: w3 } = world(undefined, { infernal: true }); toApply(w3, 'fire'); const nav = w3.nav, W = nav.h.width, N = nav.flags.length;
    const id = new Int32Array(N).fill(-1); let comps = 0; for (let i = 0; i < N; i++) { if (id[i] >= 0 || (nav.flags[i] & NAV_WALL)) continue; const st = [i]; id[i] = comps; while (st.length) { const j = st.pop()!; for (const d of [1, -1, W, -W]) { const k = j + d; if (k >= 0 && k < N && id[k] < 0 && !(nav.flags[k] & NAV_WALL)) { id[k] = comps; st.push(k); } } } comps++; }
    const fl = E.fire_layer; ok('炼狱：开关打开 = 应用遮罩图 fire_layer，可走区仍一块、龙坑能走到中央', !!fl && w3.riftTerrain!.cellsChanged === fl.wall.length + (fl.open?.length ?? 0) && comps === 1 && !!nav.findPath(9838, 4398, 7400, 7400), { cellsChanged: w3.riftTerrain!.cellsChanged, comps }); }
}
const cmd = (w: World, u: any, type: string, args: any) => execCommand(w, u, { tick: 0, seat: 0, seq: 0, type: type as any, args });
const park = (u: any, x: number, z: number) => { u.x = u.px = x; u.z = u.pz = z; u.path = []; u.dest = null; u.target = null; };
const msBuff = (u: any) => u.buffs.find((b: any) => b.kind === 'ms' && b.data?.cloudZone);
// ---------- 第 2 阶段：云端风带 ----------
{
  const { w, A, B } = world(); const F = w.riftTerrain!.fx; const Z = RIFT_EL_CFG.cloud.zones; const zb = Z[0];
  park(A, zb.pos[0], zb.pos[1]); park(B, 13000, 13000); w.riftTerrain!.lock('air'); w.step(1 / 30); park(A, zb.pos[0], zb.pos[1]); w.step(1 / 30);
  const during = { applied: w.riftTerrain!.applied, buff: !!msBuff(A) };
  const t = w.time + 10; while (!w.riftTerrain!.applied && w.time < t) { park(A, zb.pos[0], zb.pos[1]); w.step(1 / 30); }
  const appliedAt = +w.time.toFixed(2); park(A, zb.pos[0], zb.pos[1]); w.step(1 / 30); park(A, zb.pos[0], zb.pos[1]); w.step(1 / 30);
  ok('云端：过渡 4.5 s（wad）期间风带不生效', during.applied === false && during.buff === false, during);
  ok('云端：生效后 7 条风带（wad 摆放点）、导航不改', F.zones.length === 7 && w.riftTerrain!.cellsChanged === 0, { zones: F.zones.length, appliedAt, lockedAt: +w.riftTerrain!.at.toFixed(2) });
  const cover = F.zones.map(z => { let n = 0, k = 0; for (let dz = -z.r; dz <= z.r; dz += 50) for (let dx = -z.r; dx <= z.r; dx += 50) { if (dx * dx + dz * dz > z.r * z.r) continue; n++; if (w.nav.walkable(z.x + dx, z.z + dz)) k++; } return +(k / n).toFixed(2); });
  ok('云端：每条风带圈内至少 30% 是可走格（wad 摆放点多贴着墙边，中心不一定可走）', cover.every(c => c >= 0.3), { cover, centerWalkable: F.zones.map(z => w.nav.walkable(z.x, z.z)) });
  const b1 = msBuff(A); const msOoc = A.moveSpeed; ok('云端：脱战站进蓝方蓝 buff 风带 → +35%（非 wad：Wiki）', !!b1 && Math.abs(b1.amount - 0.35) < 1e-9 && msOoc > A.ms * 1.34, { amount: b1?.amount, base: A.ms, now: Math.round(msOoc) });
  A.champAggroAt = w.time; park(A, zb.pos[0], zb.pos[1]); w.step(1 / 30); const b2 = msBuff(A);
  ok('云端：战斗中 → +20%（wad CloudZoneSpeedBuffMSInc）', !!b2 && Math.abs(b2.amount - 0.2) < 1e-9, { amount: b2?.amount });
  park(A, 7400, 7400); for (let i = 0; i < 12; i++) { park(A, 7400, 7400); w.step(1 / 30); }
  ok('云端：离开风带 0.25 s 后加速消失', !msBuff(A) && !F.zoneAt(7400, 7400), { cloudTicks: F.cloudTicks });
}
// ---------- 第 2 阶段：海克斯门 ----------
{
  const { w, A, B } = world(); const F = w.riftTerrain!.fx; const HG = RIFT_EL_CFG.hexgate;
  park(B, 13000, 13000); toApply(w, 'hextech');
  ok('海克斯：锁定后（过渡 0）生成 6 对 12 个门端、导航不改', F.gates.length === 12 && w.riftTerrain!.cellsChanged === 0, { gates: F.gates.map(g => [g.pair, Math.round(g.x), Math.round(g.z)]) });
  ok('海克斯：门端都在可走格上', F.gates.every(g => w.nav.walkable(g.x, g.z)));
  const g0 = F.gates[0]; park(A, g0.x + 100, g0.z); const r0 = cmd(w, A, 'riftgate', { gate: 0 });
  ok('海克斯：出现动画（本机 ha_hexgate_spawn.anm 3.67 s）放完前不能引导（先走过去等）', r0 === 'walk' && F.phaseOf(A) === 'walk', { r0, openAt: +F.gatesOpenAt.toFixed(2), now: +w.time.toFixed(2) });
  while (w.time < F.gatesOpenAt + 0.1) { w.step(1 / 30); } const ph = F.phaseOf(A);
  ok('海克斯：开门后走路状态自动开始引导', ph === 'channel' || ph === 'travel', { ph });
  let sawUntarget = false; const t0 = w.time; while (F.phaseOf(A) && w.time < t0 + 5) { w.step(1 / 30); if (F.isTraveling(A) && !A.targetable) sawUntarget = true; }
  const g1 = F.gates[1]; ok('海克斯：蓝方基地门 → 暗影狼门（引导 0.75 + 飞行 2.25，wad），飞行中不可选中', Math.hypot(A.x - g1.x, A.z - g1.z) < 30 && sawUntarget && A.targetable, { at: [Math.round(A.x), Math.round(A.z)], to: [Math.round(g1.x), Math.round(g1.z)], dt: +(w.time - t0).toFixed(2) });
  ok('海克斯：基地门出口端不能进（单向）', cmd(w, A, 'riftgate', { gate: 1 }) === 'denied');
  park(A, g0.x + 100, g0.z); const rcd = cmd(w, A, 'riftgate', { gate: 0 }); ok('海克斯：整对门冷却 15 s（wad OneWayCD）', rcd === 'cd' && Math.abs((F.readyAt.get(g0.pair) ?? 0) - (w.time - (w.time - t0) + HG.channel.v + HG.baseCd.v)) < 4, { rcd, readyAt: +(F.readyAt.get(g0.pair) ?? 0).toFixed(2) });
  park(B, g0.x + 100, g0.z); ok('海克斯：红方不能用蓝方基地门', cmd(w, B, 'riftgate', { gate: 0 }) === 'denied');
  // 绕坑双向门：红方从 b 端（大龙坑后）进，飞 1.5 s 到 a 端
  const pi = F.gates.findIndex(g => g.pair === 'blue_blue_baron'); const pa = F.gates[pi], pb = F.gates[pi + 1];
  park(B, pb.x + 80, pb.z); park(A, 2000, 2000); const rb = cmd(w, B, 'riftgate', { gate: pi + 1 }); let tt = -1; const t1 = w.time;
  while (F.phaseOf(B) && w.time < t1 + 5) { const was = F.isTraveling(B); w.step(1 / 30); if (was && tt < 0 && !F.phaseOf(B)) tt = w.time - t1; }
  ok('海克斯：绕坑门双向、两队可用（红方 大龙坑后 → 蓝方蓝 buff），引导 0.75 + 飞行 1.5（wad CrossPit）', rb === 'channel' && Math.hypot(B.x - pa.x, B.z - pa.z) < 30 && Math.abs(tt - 2.25) < 0.1, { rb, total: +tt.toFixed(2) });
  // 打断：受伤
  const qi = F.gates.findIndex(g => g.pair === 'red_blue_dragon'); const q = F.gates[qi]; park(A, q.x + 80, q.z); park(B, q.x + 300, q.z);
  const rq = cmd(w, A, 'riftgate', { gate: qi }); w.step(1 / 30); w.damage(B, A, 50, 'true'); w.step(1 / 30);
  ok('海克斯：引导中受伤 → 打断、整对门锁 1.5 s（非 wad：Wiki）', rq === 'channel' && !F.phaseOf(A) && Math.abs((F.readyAt.get(q.pair) ?? 0) - (w.time - 1 / 30 + HG.interruptLockout.v)) < 0.1, { rq, interrupts: F.gateInterrupts });
  // 打断：新指令（走指令队列）
  while (w.time < (F.readyAt.get(q.pair) ?? 0) + 0.05) w.step(1 / 30); park(A, q.x + 80, q.z); park(B, 13000, 13000);
  const rq2 = cmd(w, A, 'riftgate', { gate: qi }); w.step(1 / 30); cmd(w, A, 'move', { x: Math.round(q.x + 500), z: Math.round(q.z) }); w.step(1 / 30);
  ok('海克斯：引导中下移动指令 → 打断', rq2 === 'channel' && !F.phaseOf(A), { rq2, interrupts: F.gateInterrupts });
  // 控制不打断（wad mChannelIsInterruptedByDisables=false）
  while (w.time < (F.readyAt.get(q.pair) ?? 0) + 0.05) w.step(1 / 30); park(A, q.x + 80, q.z);
  const rq3 = cmd(w, A, 'riftgate', { gate: qi }); w.step(1 / 30); w.addBuff(A, { kind: 'root', until: w.time + 0.3, amount: 0 }); w.step(1 / 30);
  ok('海克斯：引导中被定身不打断（wad mChannelIsInterruptedByDisables=false）', rq3 === 'channel' && F.phaseOf(A) === 'channel', { ph: F.phaseOf(A) });
}
// ---------- 第 2 阶段：化学科技 ----------
{
  const mk = (mut: boolean) => {
    const o = world(); const { w } = o; if (mut) toApply(w, 'chemtech'); return o;
  };
  const { w, A, B, C } = mk(true); const P = w.plants!; const F = w.riftTerrain!.fx;
  ok('化学科技：锁定后植物强化、导航不改', F.mutated && !!P.mutation && w.riftTerrain!.cellsChanged === 0);
  w.step(1 / 30); w.step(1 / 30);
  const ch = P.plants.filter(p => String(p.ai.spot).startsWith('ch_'));
  ok('化学科技：额外 8 蜜糖果 + 14 净化果立即长出（坐标推断）、都在可走格', ch.filter(p => p.ai.plant === 'honey').length === 8 && ch.filter(p => p.ai.plant === 'scryer').length === 14 && ch.every(p => w.nav.walkable(p.x, p.z)), { honey: ch.filter(p => p.ai.plant === 'honey').length, scryer: ch.filter(p => p.ai.plant === 'scryer').length });
  // 爆炸果：击飞距离 ×2（与未强化同一位置对比）
  const open = (() => { const { w: w0 } = mk(false); for (let z = 3000; z <= 12000; z += 100) for (let x = 2000; x <= 11000; x += 100) { let ok2 = true; for (let d = -200; d <= 1900 && ok2; d += 25) ok2 = w0.nav.walkable(x + d, z); if (ok2) return [x, z] as [number, number]; } return [7400, 7400] as [number, number]; })();
  const blastLen = (o: ReturnType<typeof mk>) => { const P2 = o.w.plants!; const slot = P2.slots.find(s => s.type === 'blast' && s.key === 'b2o')!; const p = (P2 as any).spawn(slot, { id: 'b9test', type: 'blast', pos: open }); p.invuln = false; park(o.A, p.x + 120, p.z); park(o.B, p.x - 150, p.z); park(o.C, 2000, 2000); P2.onHit(p, o.B, true); return o.A.dash ? Math.round(Math.hypot(o.A.dash.tx - o.A.x, o.A.dash.tz - o.A.z)) : -1; };
  const L1 = blastLen(mk(false)), L2 = blastLen(mk(true));
  ok('化学科技：爆炸果击飞距离 ×2（非 wad：Wiki；落点遇墙往回找可走点）', L1 > 0 && Math.abs((L2 + 120) - 2 * (L1 + 120)) < 30, { fromPlantNormal: L1 + 120, fromPlantMutated: L2 + 120, at: open });
  // 蜜糖果：不减速、给护盾、护盾每秒 −5%
  { const o = mk(true); const A2 = o.A; park(A2, 3000, 3000); A2.hp = A2.maxHp * 0.5; (o.w.plants as any).fruits.push({ x: 3000, z: 3000, until: o.w.time + 10, id: 999 }); o.w.step(1 / 30);
    const sh = A2.buffs.find((b: any) => b.kind === 'shield' && b.data?.stim); const s0 = sh?.amount ?? 0; const slow = A2.buffs.some((b: any) => b.kind === 'slow' && b.data?.plant === 'honey');
    for (let i = 0; i < 30; i++) o.w.step(1 / 30); const s1 = sh?.amount ?? 0;
    ok('化学科技：蜜糖果不减速、给护盾（= 回血量，推断）、1 秒后约 −5%（非 wad：Wiki）', !!sh && !slow && s1 < s0 && Math.abs(s1 / s0 - 0.95) < 0.01, { shield0: Math.round(s0), after1s: Math.round(s1), slow }); }
  // 净化果：区域显形 + 锥形内己方英雄 +40% 移速 4.5 s
  { const o = mk(true); const P3 = o.w.plants!; const slot = P3.slots.find(s => s.type === 'scryer' && s.key === 'ch_s5')!; o.w.step(1 / 30); const p = P3.plants.find(x => x.ai.slot === slot.key) ?? (P3 as any).spawn(slot, slot.spots[0]); p.invuln = false;
    park(o.A, p.x - 120, p.z); park(o.C, p.x + 400, p.z); park(o.B, 13000, 13000); const r0 = o.w.reveals.length; P3.onHit(p, o.A, true);
    const bf = o.C.buffs.find((b: any) => b.kind === 'ms' && b.data?.plant === 'firelight'); const area = o.w.reveals.slice(r0).find((r: any) => r.r === RIFT_EL_CFG.chemtech.scryerAreaReveal.v);
    ok('化学科技：净化果周围显形（半径推断）+ 锥形内队友 +40% 移速 4.5 s（非 wad：Wiki）', !!area && !!bf && Math.abs(bf.amount - 0.4) < 1e-9 && Math.abs(bf.until - o.w.time - 4.5) < 0.05, { area: area && { r: area.r, until: +(area.until - o.w.time).toFixed(2) }, ms: bf?.amount }); }
}
// ---------- 大乱斗不建地形 ----------
{
  const { m, nav } = navOf('map12'); const rules = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/map12.json`, 'utf8'));
  const w = new World(nav, rules, m.placements, (maps as any).maps.map12?.lanes?.mid ?? [[0, 0], [1, 1]], 1);
  ok('大乱斗：不建 riftTerrain、导航格还是传入那一份', !w.riftTerrain && w.nav === nav);
  const u = w.units.find(x => x.kind === 'champion') ?? w.addChampion(def('Garen'), 100 as Team, 0); ok('大乱斗：riftgate 指令被拒绝（只峡谷）', execCommand(w, u, { tick: 0, seat: 0, seq: 0, type: 'riftgate', args: { gate: 0 } }) === 'denied');
}
console.log(fail ? `✘ ${fail} 项失败` : '✔ 全部通过');
if (kv.has('json')) fs.writeFileSync(kv.get('json')!, JSON.stringify(out, null, 1));
process.exit(fail ? 1 : 0);
