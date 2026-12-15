/** r3 峡谷摇杆卡墙：蓝方英雄从出生点朝右上（世界角 50.34°，= 屏幕右上在平地上的换算角）持续推摇杆（cmdMove(..., true) → joyTarget），
 *  撞上己方水晶底座南侧的凹角后，原版 joyTarget 因「基本正对墙（切向分量 < 0.2）」返回 null，一直原地不动。
 *  判定：推着的 20 s 内，离己方水晶不超过 1500 的时段里，连续原地不动（单拍位移 < 0.5）的最长时间 < 2 s，且 20 s 内曾离水晶 > 1500（绕过去了）。
 *  r3_wall_slide2（v7，贴墙轮廓 + 导航格死角判据）改：① 里 (7140,8280)/50.34° 不再要求站住，改为要沿墙绕出去（德邦总管定：它不是死角）；新增 ⑤：两个漏判点要滑走、9 个弧墙抽样点方向一致、死角点按导航格判定为死角。
 *  方案 B' 补充：出生区（己方水晶或泉水 1500 内）单面墙沿墙滑、出生区外单面墙站住且不抖、两个抖动点不抖，见文件末尾。出生区半径 2500 后补「三路出基地」用例。
 *  另测点地走路（不带 joy）从同一出生点走向同一方向 3000 外的点：路径与终点不受影响（只打印，供前后对比）。
 *  用法：npx tsx tools/airwall/joy_concave_slide_test.ts  → 全部通过 exit 0，否则 exit 1 */
import { makeWorld, champDef } from './world_kit';
const DT = 1 / 30; const ANG = 50.34 * Math.PI / 180; let fail = 0;
for (const slot of [0, 1, 2]) {
  const { w } = makeWorld('map11', 1); let P: any;
  for (let i = 0; i <= slot; i++) P = w.addChampion(champDef('Ahri', false), 100, i, i === slot);
  const nex = w.units.find((u: any) => u.kind === 'nexus' && u.team === 100)!;
  let still = 0, maxStill = 0, far = false, stillAt: number[] | null = null;
  for (let k = 0; k < 20 * 30; k++) {
    (w.cmdMove as any)(P, Math.round(P.x + Math.cos(ANG) * 400), Math.round(P.z + Math.sin(ANG) * 400), true);
    const bx = P.x, bz = P.z; w.step(DT); w.events.length = 0;
    const dN = Math.hypot(P.x - nex.x, P.z - nex.z); if (dN > 1500) far = true;
    if (Math.hypot(P.x - bx, P.z - bz) < 0.5 && dN <= 1500) { still += DT; if (still > maxStill) { maxStill = still; stillAt = [+P.x.toFixed(1), +P.z.toFixed(1)]; } } else still = 0;
  }
  const ok = maxStill < 2 && far; if (!ok) fail++;
  console.log('slot ' + slot + ': 水晶附近最长原地不动 ' + maxStill.toFixed(2) + ' s' + (stillAt ? ' @(' + stillAt.join(',') + ')' : '') + '，绕过水晶(离水晶>1500)=' + far + ' → ' + (ok ? 'PASS' : 'FAIL'));
}
{ // 点地走路对照：不带 joy，走寻路
  const { w } = makeWorld('map11', 1); const P: any = w.addChampion(champDef('Ahri', false), 100, 0, true);
  const tx = P.x + Math.cos(ANG) * 3000, tz = P.z + Math.sin(ANG) * 3000; w.cmdMove(P, tx, tz); const p0 = JSON.stringify(P.path.map((q: any) => q.map((v: number) => Math.round(v))));
  let t = 0; while (t < 30 && P.path.length) { w.step(DT); w.events.length = 0; t += DT; }
  console.log('点地走路对照：初始路径 ' + p0 + '，' + t.toFixed(2) + ' s 后位置 (' + P.x.toFixed(1) + ',' + P.z.toFixed(1) + ')，离目标 ' + Math.hypot(P.x - tx, P.z - tz).toFixed(1));
}
// r3 方案 B 补充用例
// ① 出生区外正对单面墙仍站住（B'：1500 以外保持 B）：把阿狸放到远处单面墙前的位置，按给定世界角持续推 20 s；应与修前一样最后原地站住：结束前 10 s 位置范围 < 1（开头可能先走到墙边，所以不看全程路程）。
// ② 无来回抖动：两个 eb3d554 曾来回抖的点 (5700,7800)/50.34°、(1468,13900)/90°，持续推 20 s；
//    方向反转（相邻有效位移夹角 > 120°）≤ 3 次，且结束前 10 s 位置范围 < 1（最后停住，不来回）。
function hold(x: number, z: number, angDeg: number, secs: number) {
  const { w } = makeWorld('map11', 1); const P: any = w.addChampion(champDef('Ahri', false), 100, 0, true);
  P.x = P.px = x; P.z = P.pz = z; const a = angDeg * Math.PI / 180; const tr: number[][] = [[P.x, P.z]];
  for (let k = 0; k < secs * 30; k++) { (w.cmdMove as any)(P, Math.round(P.x + Math.cos(a) * 400), Math.round(P.z + Math.sin(a) * 400), true); w.step(DT); w.events.length = 0; tr.push([P.x, P.z]); }
  let path = 0, rev = 0, prev: number[] | null = null;
  for (let i = 1; i < tr.length; i++) { const dx = tr[i][0] - tr[i - 1][0], dz = tr[i][1] - tr[i - 1][1], d = Math.hypot(dx, dz); path += d; if (d < 0.5) continue;
    if (prev && (dx * prev[0] + dz * prev[1]) / (d * Math.hypot(prev[0], prev[1])) < -0.5) rev++; prev = [dx, dz]; }
  const tail = tr.slice(secs * 15); const rx = Math.max(...tail.map(q => q[0])) - Math.min(...tail.map(q => q[0])), rz = Math.max(...tail.map(q => q[1])) - Math.min(...tail.map(q => q[1]));
  return { path, rev, rx, rz, end: tr[tr.length - 1] };
}
for (const [x, z, ang] of [[1468, 13900, 90]]) { // r3_wall_slide2：(7140,8280)/50.34° 移到 ⑤（要滑走）
  const r = hold(x, z, ang, 20); const ok = r.rx < 1 && r.rz < 1 && r.rev <= 3; if (!ok) fail++;
  console.log('出生区外正对墙站住且不抖 (' + x + ',' + z + ')/' + ang + '°: 全程路程 ' + r.path.toFixed(1) + '，后 10 s 范围 ' + r.rx.toFixed(1) + '/' + r.rz.toFixed(1) + '，终点 (' + r.end.map(v => v.toFixed(1)).join(',') + ') → ' + (ok ? 'PASS' : 'FAIL'));
}
// ③ 出生区（离己方水晶或泉水 ≤ 1500）里正对单面墙要沿墙滑：slot1 的两个停点（修前停住 35 s / 15 s），推 10 s 要离开原点 > 300，方向反转 ≤ 3 次，且结束时已离开出生区或仍在走（结束前 1 s 位移 > 0.5 或离水晶 > 1500）。
for (const [x, z, ang] of [[1287, 1360.2, 56.9], [1343.4, 1317.3, 50.34]]) {
  const r = hold(x, z, ang, 10); const moved = Math.hypot(r.end[0] - x, r.end[1] - z); const ok = moved > 300 && r.rev <= 3; if (!ok) fail++;
  console.log('出生区单面墙沿墙滑 (' + x + ',' + z + ')/' + ang + '°: 10 s 后离原点 ' + moved.toFixed(0) + '，方向反转 ' + r.rev + ' 次，终点 (' + r.end.map(v => v.toFixed(1)).join(',') + ') → ' + (ok ? 'PASS' : 'FAIL'));
}
for (const [x, z, ang] of [[5700, 7800, 50.34], [1468, 13900, 90]]) {
  const r = hold(x, z, ang, 20); const ok = r.rev <= 3 && r.rx < 1 && r.rz < 1; if (!ok) fail++;
  console.log('两个抖动点无来回抖动 (' + x + ',' + z + ')/' + ang + '°: 方向反转 ' + r.rev + ' 次，后 10 s 范围 ' + r.rx.toFixed(1) + '/' + r.rz.toFixed(1) + '，全程路程 ' + r.path.toFixed(1) + ' → ' + (ok ? 'PASS' : 'FAIL'));
}
// ④ 出生区半径 2500：从出生点朝下路 / 中路 / 上路方向（世界角 0°–90°，每条路在各自方向 ±60° 内取几个角）持续推摇杆，
//    单英雄 slot0–4 各 60 s、pulse（推 1.5 s 松 8.5 s）240 s。判定：停点离己方水晶 ≤ 2500 的「连续 ≥ 2 拍原地不动（单拍位移 < 0.5）」段数 = 0，
//    且这段时间里方向反转（相邻有效位移夹角 > 120°）≤ 3 次。2500 以外的停点按 B 规则站住，不在本用例判定内（只打印）。
{
  const ANGS = [0, 10, 18, 25, 30, 40, 45.34, 50.34, 55, 60, 65, 70, 75, 80, 85, 90];
  const laneOf = (a: number) => a <= 25 ? '下' : a <= 60 ? '中' : '上';
  let bad = 0, runs = 0; const outside = new Set<string>();
  const run = (slot: number, ang: number, secs: number, pulse: boolean) => {
    const { w } = makeWorld('map11', 1); let P: any;
    for (let i = 0; i <= slot; i++) P = w.addChampion(champDef('Ahri', false), 100, i, i === slot);
    const nex = w.units.find((u: any) => u.kind === 'nexus' && u.team === 100)!;
    const a = ang * Math.PI / 180; let stillN = 0, stillPos: number[] = [P.x, P.z]; let inBase = 0, rev = 0, prev: number[] | null = null; const hits: string[] = [];
    for (let k = 0; k < secs * 30; k++) {
      const ph = (k / 30) % 10; const held = !pulse || ph < 1.5;
      if (held) (w.cmdMove as any)(P, Math.round(P.x + Math.cos(a) * 400), Math.round(P.z + Math.sin(a) * 400), true);
      else if (pulse && ph < 1.5 + DT) w.cmdStop(P);
      const bx = P.x, bz = P.z; w.step(DT); w.events.length = 0;
      const dx = P.x - bx, dz = P.z - bz, d = Math.hypot(dx, dz);
      if (held && d < 0.5) { if (stillN === 0) stillPos = [bx, bz]; stillN++; }
      else { if (stillN >= 2) { const dn = Math.hypot(stillPos[0] - nex.x, stillPos[1] - nex.z); if (dn <= 2500) { inBase++; hits.push((stillN / 30).toFixed(2) + 's@(' + stillPos.map(v => v.toFixed(0)).join(',') + ')'); } else outside.add('(' + stillPos.map(v => v.toFixed(0)).join(',') + ') 离水晶' + dn.toFixed(0)); } stillN = 0; }
      if (d >= 0.5) { if (prev && (dx * prev[0] + dz * prev[1]) / (d * Math.hypot(prev[0], prev[1])) < -0.5 && Math.hypot(P.x - nex.x, P.z - nex.z) <= 2500) rev++; prev = [dx, dz]; }
    }
    if (stillN >= 2) { const dn = Math.hypot(stillPos[0] - nex.x, stillPos[1] - nex.z); if (dn <= 2500) { inBase++; hits.push((stillN / 30).toFixed(2) + 's@(' + stillPos.map(v => v.toFixed(0)).join(',') + ')'); } else outside.add('(' + stillPos.map(v => v.toFixed(0)).join(',') + ') 离水晶' + dn.toFixed(0)); }
    runs++; const ok = inBase === 0 && rev <= 3; if (!ok) bad++;
    if (!ok) console.log('  ' + (pulse ? 'pulse' : 'slot' + slot) + ' ' + ang + '°(' + laneOf(ang) + '路): 出生区(离水晶≤2500)内不动段 ' + inBase + ' ' + hits.join(' ') + '，区内反转 ' + rev + ' → FAIL');
  };
  for (const ang of ANGS) { for (const slot of [0, 1, 2, 3, 4]) run(slot, ang, 60, false); run(0, ang, 240, true); }
  if (bad) fail += bad;
  console.log('三路出基地（下 0–25° / 中 30–60° / 上 65–90°，slot0–4 + pulse）：' + runs + ' 次回放，出生区(离水晶≤2500)内有连续≥2拍不动或反转>3 的 ' + bad + ' 次 → ' + (bad ? 'FAIL' : 'PASS'));
  console.log('  （只记录，不判定）2500 以外的停点：' + [...outside].join('；'));
}
// 验收的死角判据（与 gaps/r3_wall_slide2/deadscan.mjs 同）：从 (x, z) 在导航格上测地 Dijkstra（8 邻接、斜走不切墙角），路程 ≤ 400 能到、
// 格中心在摇杆 ±60° 扇区内、离 (x, z) > 50 的格存在 → 有路；否则死角。独立实现，不依赖被测代码，修前修后同一把尺子。
function gridDead(nav: any, x: number, z: number, angDeg: number) {
  const h = nav.h, W = h.width, H = h.height, cs = h.cellSize; const s = nav.cellIdx(x, z); if (s < 0) return true;
  const dx = Math.cos(angDeg * Math.PI / 180), dz = Math.sin(angDeg * Math.PI / 180); const wall = (i: number) => (nav.flags[i] & 2) !== 0;
  const dist = new Map<number, number>(); const [sx, sz] = nav.center(s); dist.set(s, Math.hypot(sx - x, sz - z)); const open = [s]; const done = new Set<number>();
  while (open.length) { let bi = 0; for (let k = 1; k < open.length; k++) if (dist.get(open[k])! < dist.get(open[bi])!) bi = k; const i = open.splice(bi, 1)[0]; if (done.has(i)) continue; done.add(i); const d = dist.get(i)!; if (d > 400) continue;
    const [cx, cz] = nav.center(i); const vx = cx - x, vz = cz - z, L = Math.hypot(vx, vz); if (L > 50 && (vx * dx + vz * dz) / L >= 0.5) return false;
    const ix = i % W, iz = (i - ix) / W;
    for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) { if (!ox && !oz) continue; const jx = ix + ox, jz = iz + oz; if (jx < 0 || jz < 0 || jx >= W || jz >= H) continue; const j = jz * W + jx; if (wall(j)) continue;
      if (ox && oz && (wall(iz * W + jx) || wall(jz * W + ix))) continue; const nd = d + (ox && oz ? cs * Math.SQRT2 : cs); if (nd <= 400 && nd < (dist.get(j) ?? Infinity)) { dist.set(j, nd); open.push(j); } } }
  return true;
}
// ⑤ r3_wall_slide2 v7：
//  a. 两个漏判点要沿墙绕出去：(7140,8280)/50.34°、(3241,4502)/55°，推 10 s：离开原点 > 300、方向反转 ≤ 1、全程没有连续 ≥ 2 拍原地不动。
//  b. 9 个弧墙抽样点（W01 W09 W15 S02 S05 S11 S20 S22 S27）各推 20 s：方向反转 ≤ 1，方向一致性 ≥ 95%，且没有原地不动段（有的话终点必须按导航格判定为死角）
//     （每拍位移与以该拍为中心 1 s 窗口净位移夹角 < 60° 的路程占比；阵亡 / 挨打前后 0.5 s 不计——单英雄可能走进敌方塔）。
//  c. 死角判据：(1468,13911)/90°（凹兜顶）按上面的 gridDead 判定为死角，推 5 s 站住不动、方向反转 0。
{
  for (const [x, z, ang] of [[7140, 8280, 50.34], [3241, 4502, 55]]) {
    const { w } = makeWorld('map11', 1); const P: any = w.addChampion(champDef('Ahri', false), 100, 0, true); P.x = P.px = x; P.z = P.pz = z; const a = ang * Math.PI / 180;
    let rev = 0, prev: number[] | null = null, still = 0, stops = 0;
    for (let k = 0; k < 10 * 30; k++) { (w.cmdMove as any)(P, Math.round(P.x + Math.cos(a) * 400), Math.round(P.z + Math.sin(a) * 400), true); const bx = P.x, bz = P.z; w.step(DT); w.events.length = 0;
      const dx = P.x - bx, dz = P.z - bz, d = Math.hypot(dx, dz); if (d < 0.5) { still++; if (still === 2) stops++; continue; } still = 0;
      if (prev && (dx * prev[0] + dz * prev[1]) / (d * Math.hypot(prev[0], prev[1])) < -0.5) rev++; prev = [dx, dz]; }
    const moved = Math.hypot(P.x - x, P.z - z); const ok = moved > 300 && rev <= 1 && stops === 0; if (!ok) fail++;
    console.log('漏判点要绕出去 (' + x + ',' + z + ')/' + ang + '°: 10 s 后离原点 ' + moved.toFixed(0) + '，方向反转 ' + rev + '，不动段 ' + stops + ' → ' + (ok ? 'PASS' : 'FAIL'));
  }
  const ARC: [string, number, number, number][] = [['W01', 5500, 800, 30], ['W09', 5400, 6200, 15], ['W15', 10700, 5600, 285], ['S02', 3089.6, 4512.8, 55], ['S05', 3330.7, 4412.5, 50.34], ['S11', 2934.7, 4562.6, 60], ['S20', 3107.9, 4514.3, 55], ['S22', 3093.2, 4510.9, 55], ['S27', 4729.9, 2041.3, 18]];
  let arcBad = 0;
  for (const [id, x, z, ang] of ARC) {
    const { w, nav } = makeWorld('map11', 1); const P: any = w.addChampion(champDef('Ahri', false), 100, 0, true); P.x = P.px = x; P.z = P.pz = z; const a = ang * Math.PI / 180;
    const tr: { x: number; z: number; bad: boolean }[] = [{ x, z, bad: false }];
    for (let k = 0; k < 20 * 30; k++) { if (P.alive) (w.cmdMove as any)(P, Math.round(P.x + Math.cos(a) * 400), Math.round(P.z + Math.sin(a) * 400), true); const hb = P.hp; w.step(DT); w.events.length = 0; tr.push({ x: P.x, z: P.z, bad: !P.alive || P.hp < hb - 1e-6 }); }
    let rev = 0, prev: number[] | null = null, ag = 0, tot = 0;
    for (let i = 1; i < tr.length; i++) { const i0 = Math.max(0, i - 15), i1 = Math.min(tr.length - 1, i + 15); let skip = false; for (let k = i0; k <= i1; k++) if (tr[k].bad) { skip = true; break; }
      const dx = tr[i].x - tr[i - 1].x, dz = tr[i].z - tr[i - 1].z, d = Math.hypot(dx, dz); if (skip) { prev = null; continue; } if (d < 0.5) continue;
      if (prev && (dx * prev[0] + dz * prev[1]) / (d * Math.hypot(prev[0], prev[1])) < -0.5) rev++; prev = [dx, dz];
      const nx = tr[i1].x - tr[i0].x, nz = tr[i1].z - tr[i0].z, net = Math.hypot(nx, nz); tot += d; if (net > 1 && (dx * nx + dz * nz) / (d * net) > 0.5) ag += d; }
    let stops = 0, still = 0, liveStops = 0; for (let i = 1; i < tr.length; i++) { if (tr[i].bad) { still = 0; continue; } if (Math.hypot(tr[i].x - tr[i - 1].x, tr[i].z - tr[i - 1].z) < 0.5) { still++; if (still === 2) { stops++; if (!gridDead(nav, tr[i].x, tr[i].z, ang)) liveStops++; } } else still = 0; }
    const endDead = stops > 0 && liveStops === 0; // 每个不动段的停点都要是死角
    const cons = tot > 0 ? ag / tot : 1; const ok = rev <= 1 && cons >= 0.95 && (stops === 0 || endDead); if (!ok) { arcBad++; fail++; }
    console.log('  弧墙 ' + id + ' (' + x + ',' + z + ')/' + ang + '°: 方向反转 ' + rev + '，一致性 ' + (cons * 100).toFixed(1) + '%，不动段 ' + stops + (stops ? (endDead ? '（停点都判定为死角）' : '（有 ' + liveStops + ' 段停点不是死角）') : '') + ' → ' + (ok ? 'PASS' : 'FAIL'));
  }
  console.log('弧墙方向一致（9 点）：FAIL ' + arcBad + ' → ' + (arcBad ? 'FAIL' : 'PASS'));
  {
    const { nav } = makeWorld('map11', 1); const dead = gridDead(nav, 1468, 13911, 90);
    const r = hold(1468, 13911, 90, 5); const ok = dead && r.path < 1 && r.rev === 0; if (!ok) fail++;
    console.log('死角判据 (1468,13911)/90°: 导航格判定死角=' + dead + '，5 s 路程 ' + r.path.toFixed(1) + '，方向反转 ' + r.rev + ' → ' + (ok ? 'PASS' : 'FAIL'));
  }
}
// ⑥ r3_wall_slide2 v8：连续位置出口。v7 的格心判据把 75 个停点里的 57 个有路的点判成死角（英雄是点碰撞，可走格内任意位置都能站，格心法少算最多半格）。
//  a. 重筛表里 5 个贴门槛的点（#1 #7 #42 #57 #65，格心法 gain 44–49、连续位置 ±60° 内能前进 97–120）：推 10 s 要走开 > 50，方向反转 ≤ 1。
//  b. 真死角（连续位置前进量 ≤ 45：#18 22.9、#46 42.5、#5 40.7、#60 26.2、#67 40.3）仍然站住：10 s 内离起点 ≤ 50，方向反转 0。
{
  const run = (x: number, z: number, ang: number) => { const { w } = makeWorld('map11', 1); const P: any = w.addChampion(champDef('Ahri', false), 100, 0, true); P.x = P.px = x; P.z = P.pz = z; const a = ang * Math.PI / 180;
    let rev = 0, prev: number[] | null = null, maxD = 0;
    for (let k = 0; k < 10 * 30; k++) { (w.cmdMove as any)(P, Math.round(P.x + Math.cos(a) * 400), Math.round(P.z + Math.sin(a) * 400), true); const bx = P.x, bz = P.z; w.step(DT); w.events.length = 0;
      maxD = Math.max(maxD, Math.hypot(P.x - x, P.z - z)); const dx = P.x - bx, dz = P.z - bz, d = Math.hypot(dx, dz); if (d < 0.5) continue; if (prev && (dx * prev[0] + dz * prev[1]) / (d * Math.hypot(prev[0], prev[1])) < -0.5) rev++; prev = [dx, dz]; }
    return { maxD, rev }; };
  for (const [id, x, z, ang] of [['#1', 13838.7, 1630, 0], ['#7', 1343.4, 13875.7, 90], ['#42', 1342.2, 13876.2, 90], ['#57', 13848, 1666.8, 0], ['#65', 13847.8, 1666.2, 0]] as [string, number, number, number][]) {
    const r = run(x, z, ang); const ok = r.maxD > 50 && r.rev <= 1; if (!ok) fail++;
    console.log('连续位置出口 ' + id + ' (' + x + ',' + z + ')/' + ang + '°: 10 s 内最远离起点 ' + r.maxD.toFixed(1) + '，方向反转 ' + r.rev + ' → ' + (ok ? 'PASS' : 'FAIL')); }
  for (const [id, x, z, ang] of [['#18', 3135, 5964.4, 55], ['#46', 5113.3, 10959.2, 60], ['#5', 5111.3, 10966.6, 65], ['#60', 3135.3, 5960.2, 55], ['#67', 11977.1, 5848.7, 18]] as [string, number, number, number][]) {
    const r = run(x, z, ang); const ok = r.maxD <= 50 && r.rev === 0; if (!ok) fail++;
    console.log('真死角仍站住 ' + id + ' (' + x + ',' + z + ')/' + ang + '°: 10 s 内最远离起点 ' + r.maxD.toFixed(1) + '，方向反转 ' + r.rev + ' → ' + (ok ? 'PASS' : 'FAIL')); }
  //  c. v8.1 / v8.2：#70（50–60° 全段都要从起点绕出兜口，不再第一步直走入兜）和凹口 (3133,5956) 的 #11 #25 #45：推 10 s 要走开 > 50，方向反转 ≤ 1。
  const runTimed = (x: number, z: number, ang: number, samples: number[]) => {
    const { w } = makeWorld('map11', 1); const P: any = w.addChampion(champDef('Ahri', false), 100, 0, true); P.x = P.px = x; P.z = P.pz = z; const a = ang * Math.PI / 180;
    let rev = 0, prev: number[] | null = null, maxD = 0;
    for (let k = 0; k < 10 * 30; k++) {
      const t0 = performance.now();
      (w.cmdMove as any)(P, Math.round(P.x + Math.cos(a) * 400), Math.round(P.z + Math.sin(a) * 400), true);
      samples.push(performance.now() - t0);
      const bx = P.x, bz = P.z; w.step(DT); w.events.length = 0;
      maxD = Math.max(maxD, Math.hypot(P.x - x, P.z - z)); const dx = P.x - bx, dz = P.z - bz, d = Math.hypot(dx, dz); if (d < 0.5) continue; if (prev && (dx * prev[0] + dz * prev[1]) / (d * Math.hypot(prev[0], prev[1])) < -0.5) rev++; prev = [dx, dz];
    }
    return { maxD, rev };
  };
  const latMs: number[] = [];
  for (let ang = 50; ang <= 60; ang++) {
    const r = runTimed(3122.5, 5957.9, ang, latMs); const ok = r.maxD > 50 && r.rev <= 1; if (!ok) fail++;
    console.log('v8.2 #70 全段 (3122.5,5957.9)/' + ang + '°: 10 s 内最远离起点 ' + r.maxD.toFixed(1) + '，方向反转 ' + r.rev + ' → ' + (ok ? 'PASS' : 'FAIL'));
  }
  for (const [id, x, z, ang] of [['#11', 3132.6, 5955.7, 55], ['#25', 3133.2, 5955.2, 55], ['#45', 3133.1, 5958.3, 55]] as [string, number, number, number][]) {
    const r = runTimed(x, z, ang, latMs); const ok = r.maxD > 50 && r.rev <= 1; if (!ok) fail++;
    console.log('v8.2 凹口出口 ' + id + ' (' + x + ',' + z + ')/' + ang + '°: 10 s 内最远离起点 ' + r.maxD.toFixed(1) + '，方向反转 ' + r.rev + ' → ' + (ok ? 'PASS' : 'FAIL'));
  }
  latMs.sort((a, b) => a - b);
  const maxMs = latMs[latMs.length - 1] ?? 0;
  const p99Us = (latMs[Math.min(latMs.length - 1, Math.floor(latMs.length * 0.99))] ?? 0) * 1000;
  const perfOk = maxMs <= 2.0 && p99Us <= 17;
  if (!perfOk) fail++;
  console.log('v8.2 joyTarget 耗时（' + latMs.length + ' 次采样）：max ' + maxMs.toFixed(3) + ' ms（≤2），p99 ' + p99Us.toFixed(1) + ' µs（≤17） → ' + (perfOk ? 'PASS' : 'FAIL'));
}
console.log(fail ? 'FAIL ' + fail : 'ALL PASS'); process.exit(fail ? 1 : 0);
