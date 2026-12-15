/** round3 P1-5 / P1-6 校验：艾希 W（volley 扇形）/ 锤石 E（锥）的指示器参数 与 模拟层实际判定 逐项对比（不开浏览器，节点里跑真实的 SpellTargeting.update + 真实模拟层 tryCast）。
 *  用法：npx tsx tools/sim/verify_indicator_r3.ts  → 逐项打印 PASS/FAIL，最后一行汇总；有 FAIL 时退出码 1 */
import fs from 'node:fs';
import * as THREE from 'three';
import { NavGrid } from '../../src/game/nav';
import { World } from '../../src/game/sim/world';
import { SPELLS, applyAramChampDef, type ChampDef } from '../../src/game/sim/data';
import { tryCast } from '../../src/game/sim/spells';
import { pickLineup } from '../../src/game/lineup';
import { SpellTargeting, indicatorDims, simAimDims } from '../../src/input/targeting';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';

const PUB = 'assets_riot/public';
(globalThis as any).fetch = async (url: string) => { const p = PUB + url; const b = fs.readFileSync(p); return { ok: true, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; };
const ver = JSON.parse(fs.readFileSync(PUB + '/riot/ddragon/current.json', 'utf8')).version;
const m = JSON.parse(fs.readFileSync(PUB + '/riot/map/map12/map.json', 'utf8')); const nb = fs.readFileSync(PUB + '/riot/map/map12/' + m.navgrid.file);
const N = m.navgrid.width * m.navgrid.height; const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength);
const nav = new NavGrid(m.navgrid, new Uint16Array(ab, m.navgrid.flagsOffset, N), new Float32Array(ab, m.navgrid.heightsOffset, N));
const rules = JSON.parse(fs.readFileSync(PUB + '/riot/rules/map12.json', 'utf8'));
const pool: ChampDef[] = champs.champions.filter(c => SPELLS[c.id] && fs.existsSync(PUB + '/riot/rules/champions/' + c.id + '.json')).map(c => {
  const dd = JSON.parse(fs.readFileSync(PUB + '/riot/ddragon/' + ver + '/data/zh_CN/champion/' + c.id + '.json', 'utf8')).data[c.id];
  const r = JSON.parse(fs.readFileSync(PUB + '/riot/rules/champions/' + c.id + '.json', 'utf8'));
  return applyAramChampDef({ id: c.id, key: c.id.toLowerCase(), name: dd.name, dd: { ...dd, spells: dd.spells.map((s: any) => ({ ...s, image: '' })) }, rules: r, spells: SPELLS[c.id] ?? {}, ranged: dd.stats.attackrange > 300 } as any);
}).filter(d => d.rules);
const kv = new Map<string, string>([['blue', 'Ashe,Thresh,Ezreal,Annie,Garen'], ['red', 'Garen,Ahri,Ezreal,Annie,Darius']]);
const lane = (maps as any).maps.map12.lanes.mid;
const w = new World(nav, rules, m.placements, lane, 1);
const LU = pickLineup(pool, { get: (k: string) => kv.get(k) ?? null, has: (k: string) => kv.has(k) });
for (let i = 0; i < 5; i++) { w.addChampion(LU.blue[i], 100, i); w.addChampion(LU.red[i], 200, i); }
const dummy = w.champions(200)[0];
let fails = 0, total = 0;
const chk = (name: string, ok: boolean, detail: string) => { total++; if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + name.padEnd(46) + detail); };
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

// ---- 指示器：真实的 SpellTargeting.update（贴地网格的顶点就是画出来的形状），假的只有场景 / 鼠标 / 贴图包 ----
const scene = new THREE.Group(); let curP: any = null;
const tg = new SpellTargeting({ scene, svfx: { preloadPack: async () => {}, loadPack: async () => ({ texture: () => null }) } as any, world: () => w, player: () => curP, height: () => 0, ground: (px: number, py: number) => [px, py], unitAt: () => null, canCast: () => true, cast: () => {} });
await new Promise(r => setTimeout(r, 200)); // 等 targeters.json 的 fetch
function aim(P: any, slot: 'Q' | 'W' | 'E' | 'R', mx: number, mz: number) {
  curP = P; P.controlled = true; P.alive = true; tg.active = slot; tg.mouseAt(mx, mz); tg.update();
  const pool = (tg as any).pool as any[]; const out: { sc: [number, number]; ec: [number, number]; hw: number }[] = [];
  for (const d of pool) { if (!d.mesh.visible) continue; const pos = d.geo.getAttribute('position'); const n = pos.count; // 顶点 (i,j) 按 j*(na+1)+i 排：第 0 个 = (a=-hw, b=b0)，最后一个 = (a=+hw, b=b1)
    const first = [pos.getX(0), pos.getZ(0)], last = [pos.getX(n - 1), pos.getZ(n - 1)];
    const na1 = d.geo.index.getX(2); // 每个小方格的第 3 个索引 = k + na + 1：na + 1 = 一行的顶点数
    const rowEnd = [pos.getX(na1 - 1), pos.getZ(na1 - 1)]; const lastRowStart = [pos.getX(n - na1), pos.getZ(n - na1)];
    out.push({ sc: [(first[0] + rowEnd[0]) / 2, (first[1] + rowEnd[1]) / 2], ec: [(lastRowStart[0] + last[0]) / 2, (lastRowStart[1] + last[1]) / 2], hw: Math.hypot(rowEnd[0] - first[0], rowEnd[1] - first[1]) / 2 });
  }
  return { decals: out, shapes: tg.last?.shapes ?? [], dims: tg.lastDims };
}
const ashe = w.champions(100).find(c => c.def!.id === 'Ashe')!, thresh = w.champions(100).find(c => c.def!.id === 'Thresh')!;
for (const u of [ashe, thresh]) { u.spells.forEach(s => { s.rank = Math.max(1, s.rank); s.cd = 0; }); u.mp = u.maxMp = 9999; u.x = u.px = 3000; u.z = u.pz = 3000; }

// ===== P1-5 艾希 W =====
{
  const caught: any[] = []; const osp = w.spawnProjectile.bind(w); w.spawnProjectile = (o: any) => { if (o.owner === ashe) caught.push({ dx: o.dx, dz: o.dz, maxDist: o.maxDist, width: o.width }); return osp(o); };
  const ok = tryCast(w, ashe, 'W', { x: ashe.x + 1000, z: ashe.z }); for (let i = 0; i < 30; i++) w.step(1 / 30, () => {});
  w.spawnProjectile = osp;
  chk('艾希 W 模拟层发出弹道', ok === true && caught.length > 0, 'cast=' + ok + ' 弹道数=' + caught.length);
  const A = aim(ashe, 'W', ashe.x + 1000, ashe.z);
  const lines = A.decals.filter((_, i) => i % 2 === 1); // 每条线 = 本体 + 箭头两块，箭头那块的终点 = 线终点；宽 = 本体宽
  const bodies = A.decals.filter((_, i) => i % 2 === 0);
  chk('艾希 W 线条数 = 弹道数', lines.length === caught.length, lines.length + ' vs ' + caught.length);
  chk('艾希 W 弹道数 n = cfg.count', caught.length === 7, String(caught.length));
  const sw = A.dims!.width, sl = A.dims!.length;
  chk('艾希 W 指示器宽 = 弹道 width（全宽）', near(sw, caught[0].width, 1e-6) && caught.every(c => c.width === caught[0].width), 'indicator=' + sw + ' sim=' + caught[0].width);
  chk('艾希 W 指示器长 = 弹道 maxDist', near(sl, caught[0].maxDist, 1e-6), 'indicator=' + sl + ' sim=' + caught[0].maxDist);
  chk('艾希 W dims.src = sim', A.dims!.src === 'sim', A.dims!.src);
  chk('艾希 W 画出的半宽 = width/2', bodies.every(b => near(b.hw, caught[0].width / 2, 0.01)), '半宽=' + bodies.map(b => b.hw.toFixed(2)).join(','));
  // 终点：指示器线终点 vs 弹道终点（施法者 + 方向 × maxDist），逐条最近匹配
  const ends = lines.map(l => l.ec); const simEnds = caught.map(c => [ashe.x + c.dx * c.maxDist, ashe.z + c.dz * c.maxDist]);
  const errs = simEnds.map(se => Math.min(...ends.map(e => Math.hypot(e[0] - se[0], e[1] - se[1]))));
  chk('艾希 W 每条弹道终点都有指示器线对上（误差 < 1）', errs.every(e => e < 1), '最大误差=' + Math.max(...errs).toFixed(3));
  // round3 第 10 节第 14 条（策划定：艾希 W 模拟层按 wad 改成 1200、±15°，由程序在模拟层改）：指示器不写死 600 / ±20° / 宽 40，
  // 长度 = 模拟层弹道 maxDist，扇角 = 模拟层 cfg.angle × angleScale，宽 = 弹道 width。下面三条直接对照 cfg / 实际弹道，程序改完模拟层后应当继续 PASS。
  const cfgW: any = ashe.def!.spells.W; const simAimW = simAimDims(ashe, 'W', w.time)!;
  const cfgAngle = (typeof cfgW.angle === 'number' ? cfgW.angle : 40) * (cfgW.angleScale ?? 1);
  chk('艾希 W 指示器长 = 模拟层实际弹道 maxDist（跟 cfg，不写死）', caught.every(c => near(sl, c.maxDist, 1e-6)), 'indicator=' + sl + ' maxDist=' + caught[0].maxDist + ' simAim.range=' + simAimW.range);
  chk('艾希 W simAimDims.fan.angleFull = cfg.angle × angleScale', !!simAimW.fan && near(simAimW.fan.angleFull, cfgAngle, 1e-6), 'fan=' + simAimW.fan?.angleFull + ' cfg=' + cfgAngle);
  const indAng = lines.map(l => Math.atan2(l.ec[1] - ashe.z, l.ec[0] - ashe.x) * 180 / Math.PI) /* 线终点相对施法者的方向（线起点有 wad 的侧向偏移，不能用起点→终点） */.sort((a, b) => a - b);
  const indFan = indAng[indAng.length - 1] - indAng[0];
  chk('艾希 W 画出的扇角（最外侧两条线终点相对施法者的夹角）= cfg.angle × angleScale', near(indFan, cfgAngle, 0.05), '画出=' + indFan.toFixed(2) + '° cfg=' + cfgAngle + '°');
  const simAng = caught.map(c => Math.atan2(c.dz, c.dx) * 180 / Math.PI).sort((a, b) => a - b);
  chk('艾希 W 画出的扇角 = 实际弹道扇角', near(indFan, simAng[simAng.length - 1] - simAng[0], 0.05), '画出=' + indFan.toFixed(2) + '° 弹道=' + (simAng[simAng.length - 1] - simAng[0]).toFixed(2) + '°');
  console.log('     sim 弹道角(°)=' + simAng.map(a => a.toFixed(2)).join(',') + '  扇角全角=' + (simAng[simAng.length - 1] - simAng[0]).toFixed(2));
}

// ===== P1-6 锤石 E =====
{
  const sim = simAimDims(thresh, 'E', w.time)!;
  chk('锤石 E 模拟层是 cone', sim.kind === 'cone', 'kind=' + sim.kind + ' coneRange=' + sim.coneRange + ' angleFull=' + sim.angleFull);
  const A = aim(thresh, 'E', thresh.x + 1000, thresh.z);
  chk('锤石 E dims.kind = cone', A.dims!.kind === 'cone', A.dims!.kind);
  chk('锤石 E 锥全角 = 模拟 angle', near(A.dims!.angleFull, sim.angleFull!, 1e-6), 'indicator=' + A.dims!.angleFull + ' sim=' + sim.angleFull);
  chk('锤石 E 锥长 = 模拟 coneRange', near(A.dims!.length, sim.coneRange!, 1e-6), 'indicator=' + A.dims!.length + ' sim=' + sim.coneRange);
  const cone = A.decals.find(d => d.hw > 0 && Math.hypot(d.ec[0] - d.sc[0], d.ec[1] - d.sc[1]) > 1 && Math.abs(Math.hypot(d.ec[0] - d.sc[0], d.ec[1] - d.sc[1]) - sim.coneRange!) < 1 && Math.abs(d.sc[0] - thresh.x) < 0.01 && Math.abs(d.sc[1] - thresh.z) < 0.01);
  chk('锤石 E 画出锥形网格（起点在施法者、长 = 射程）', !!cone, JSON.stringify(A.shapes));
  if (cone) { const half = Math.atan2(cone.hw, Math.hypot(cone.ec[0] - cone.sc[0], cone.ec[1] - cone.sc[1])) * 180 / Math.PI; chk('锤石 E 画出的半角 = 模拟 angle/2', near(half, sim.angleFull! / 2, 0.01), half.toFixed(3) + '° vs ' + sim.angleFull! / 2 + '°'); }
  // 实测命中边界：把靶放在距离 d、偏角 θ 处放 E，看是否掉血；边界 = angle/2 + atan2(靶 gameplayRadius, d)（spells.ts case 'cone'）
  const d = 300; const r = dummy.gameplayRadius; let boundary = 0;
  for (let th = 0; th <= 90; th += 0.25) {
    thresh.spells[2].cd = 0; thresh.mp = 9999; thresh.castLock = 0; thresh.windup = null as any; const rad = th * Math.PI / 180;
    dummy.alive = true; dummy.hp = dummy.maxHp; dummy.x = dummy.px = thresh.x + Math.cos(rad) * d; dummy.z = dummy.pz = thresh.z + Math.sin(rad) * d;
    w.events.length = 0; let hit = false; tryCast(w, thresh, 'E', { x: thresh.x + 1000, z: thresh.z }); for (let i = 0; i < 12; i++) { w.step(1 / 30, () => {}); for (const e of w.events) if (e.t === 'damage' && e.src === thresh && e.u === dummy) hit = true; w.events.length = 0; } if (hit) boundary = th;
  }
  const expect = sim.angleFull! / 2 + Math.atan2(r, d) * 180 / Math.PI;
  chk('锤石 E 实测命中边界 = angle/2 + 靶半径张角', near(boundary, expect, 0.5), '实测=' + boundary + '° 期望=' + expect.toFixed(2) + '°（靶半径 ' + r + '，距 ' + d + '）');
  chk('锤石 E 指示器半角 + 靶半径张角 = 实测边界', near(A.dims!.angleFull / 2 + Math.atan2(r, d) * 180 / Math.PI, boundary, 0.5), '');
}
// ===== 艾希 W 逐级（放在锤石 E 之后，避免影响后面的实测） =====
{
  // round3 P2（spec §10-17）：艾希 W 扇面随等级变宽——模拟层配了 angleStep 时全角 = (当前等级箭数 − 1) × angleStep（1–5 级 30/35/40/45/50°）。
  // 指示器逐级对照实际弹道的最外侧夹角；依赖程序的 angleStep 提交（r3_sim5 0dd01fb / r3_fix2 07a47ce）。没合进来时 angleStep 为空，按 cfg.angle 回退，断言同样成立。
  const rank0 = ashe.spells[1].rank;
  for (let rk = 1; rk <= 5; rk++) {
    ashe.spells[1].rank = rk; ashe.spells[1].cd = 0; ashe.mp = 9999; ashe.castLock = 0; ashe.windup = null as any;
    const got: any[] = []; const osp2 = w.spawnProjectile.bind(w); w.spawnProjectile = (o: any) => { if (o.owner === ashe) got.push({ dx: o.dx, dz: o.dz, maxDist: o.maxDist }); return osp2(o); };
    for (let i = 0; i < 60; i++) w.step(1 / 30, () => {});
    tryCast(w, ashe, 'W', { x: ashe.x + 1000, z: ashe.z }); for (let i = 0; i < 30; i++) w.step(1 / 30, () => {});
    w.spawnProjectile = osp2;
    const B = aim(ashe, 'W', ashe.x + 1000, ashe.z);
    const bl = B.decals.filter((_, i) => i % 2 === 1);
    const ia = bl.map(l => Math.atan2(l.ec[1] - ashe.z, l.ec[0] - ashe.x) * 180 / Math.PI).sort((a, b) => a - b);
    const pa = got.map(c => Math.atan2(c.dz, c.dx) * 180 / Math.PI).sort((a, b) => a - b);
    const iFan = ia.length ? ia[ia.length - 1] - ia[0] : NaN, pFan = pa.length > 1 ? pa[pa.length - 1] - pa[0] : NaN;
    const cW: any = ashe.def!.spells.W; const nRank = got.length;
    const expFan = cW.angleStep !== undefined ? (nRank - 1) * cW.angleStep : (typeof cW.angle === 'number' ? cW.angle : 40) * (cW.angleScale ?? 1);
    chk('艾希 W ' + rk + ' 级 指示器扇角 = 实际弹道扇角', got.length > 1 && near(iFan, pFan, 0.05), '箭数=' + nRank + ' 指示器=' + iFan.toFixed(2) + '° 弹道=' + pFan.toFixed(2) + '° 期望=' + expFan + '° lines=' + bl.length);
    chk('艾希 W ' + rk + ' 级 弹道扇角 = ' + (cW.angleStep !== undefined ? '(箭数−1)×angleStep' : 'cfg.angle'), near(pFan, expFan, 0.05), '弹道=' + pFan.toFixed(2) + '°');
    chk('艾希 W ' + rk + ' 级 指示器长 = 弹道 maxDist', got.length > 0 && near(B.dims!.length, got[0].maxDist, 1e-6), 'indicator=' + B.dims!.length + ' maxDist=' + got[0]?.maxDist);
  }
  ashe.spells[1].rank = rank0;
}
console.log('汇总 ' + (total - fails) + '/' + total + ' PASS');
process.exit(fails ? 1 : 0);
