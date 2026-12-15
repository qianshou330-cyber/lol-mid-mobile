/** 空气墙排查 ①：原版导航格（wad 解出的 aimesh_ngrid，raw）vs 我们的可走区域 / 碰撞，逐格对比。只读，不改 src。
 *  原版「英雄中心可站」 O = !(raw & WALL)；大乱斗另扣掉建筑动态碰撞圆（wad radius，推断：原版 Map12 导航格里没有建筑墙，碰撞走单位半径）
 *  我们   G = nav.walkable(格中心)（游戏实际用 navgrid.bin）再扣掉 world.separate() 的建筑推开圈（只推非防御塔建筑，r = 0.8R + 0.5×65）
 *  用法：npx tsx tools/airwall/static_compare.ts → /workspace/share/aram3d/gaps/airwall/data/static_<map>.json */
import fs from 'node:fs';
import { loadRaw, loadGame } from './nav_load';
import { makeWorld, addHero, type MapId } from './world_kit';
const OUT = '/workspace/share/aram3d/gaps/airwall/data'; fs.mkdirSync(OUT, { recursive: true });
const NOISE = 2; // 连通块 ≤ 2 格视为边缘噪点（记阈值）
let CHAMP_R = 65; // 实际用测试英雄（盖伦）的 radius 覆盖
const RAWF: Record<MapId, string> = { map11: 'aipath_srx_2', map12: 'aipath' };
for (const map of ['map11', 'map12'] as MapId[]) {
  const raw = loadRaw(map, RAWF[map]); const game = loadGame(map); const { w, nav } = makeWorld(map); CHAMP_R = addHero(w, 'Garen', map).radius;
  const W = raw.width, H = raw.height, N = W * H, cs = raw.cellSize;
  const cx = (i: number) => raw.min[0] + (i % W + 0.5) * cs, cz = (i: number) => raw.min[2] + (Math.floor(i / W) + 0.5) * cs;
  // 对齐校验：头一致 + 建筑 / 泉水落点
  const hdrSame = game.h.width === W && game.h.height === H && Math.abs(game.h.min[0] - raw.min[0]) < 1e-3 && Math.abs(game.h.min[2] - raw.min[2]) < 1e-3 && game.h.cellSize === cs;
  let flagSame = 0, wallSame = 0; for (let i = 0; i < N; i++) { if (raw.flags[i] === game.flags[i]) flagSame++; if ((raw.flags[i] & 2) === (game.flags[i] & 2)) wallSame++; }
  const structs = w.units.filter(u => u.isStructure && u.kind !== 'champion').map(u => ({ kind: u.kind, sub: u.sub, team: u.team, lane: u.laneName ?? '', x: u.x, z: u.z, r: u.radius }));
  const align = structs.map(s => { const i = nav.idx(...nav.cellOf(s.x, s.z)); return { ...s, cell: i, flag: raw.flags[i], struct: !!(raw.flags[i] & 4) }; });
  const shrine = w.shrine; const spawnChk = ([100, 200] as const).map(t => { const s = (shrine as any)[t]; const i = nav.idx(...nav.cellOf(s.x, s.z)); return { team: t, x: s.x, z: s.z, flag: raw.flags[i] }; });
  const O = new Uint8Array(N), G = new Uint8Array(N);
  const origStructR = map === 'map12'; // 峡谷原版导航格已含建筑墙（StructureWall bit2，flag 70）
  for (let i = 0; i < N; i++) {
    const x = cx(i), z = cz(i);
    O[i] = raw.flags[i] & 2 ? 0 : 1;
    if (O[i] && origStructR) for (const s of structs) if (s.kind !== 'turret' || s.sub !== 'shrine') { if ((x - s.x) ** 2 + (z - s.z) ** 2 < s.r * s.r) { O[i] = 0; break; } }
    G[i] = nav.walkable(x, z) ? 1 : 0;
    if (G[i]) for (const s of structs) if (s.kind !== 'turret') { const r = s.r * 0.8 + CHAMP_R * 0.5; const d = Math.hypot(x - s.x, z - s.z); if (d < r && d > 1 && nav.walkable(s.x + (x - s.x) / d * r, s.z + (z - s.z) / d * r)) { G[i] = 0; break; } } // 同 separate()：推出点可走才推
  }
  // 分类：A 空气墙（O=1,G=0）；B 穿墙（O=0,G=1）
  const cls = new Int8Array(N); for (let i = 0; i < N; i++) cls[i] = O[i] && !G[i] ? 1 : !O[i] && G[i] ? 2 : 0;
  const lab = new Int32Array(N).fill(-1); const clusters: any[] = [];
  for (let i = 0; i < N; i++) if (cls[i] && lab[i] < 0) {
    const q = [i]; lab[i] = clusters.length; const cells: number[] = [];
    while (q.length) { const j = q.pop()!; cells.push(j); const x = j % W, y = Math.floor(j / W); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const k = yy * W + xx; if (cls[k] === cls[i] && lab[k] < 0) { lab[k] = clusters.length; q.push(k); } } }
    const mx = cells.reduce((a, c) => a + cx(c), 0) / cells.length, mz = cells.reduce((a, c) => a + cz(c), 0) / cells.length;
    let near = ''; let nd = 1e9; for (const s of structs) { const d = Math.hypot(s.x - mx, s.z - mz); if (d < nd) { nd = d; near = `${s.team}${s.kind}${s.sub ? '/' + s.sub : ''}${s.lane ? '/' + s.lane : ''}`; } }
    clusters.push({ type: cls[i] === 1 ? 'airwall' : 'passwall', n: cells.length, area: cells.length * cs * cs, x: Math.round(mx), z: Math.round(mz), near, nearD: Math.round(nd), noise: cells.length <= NOISE, cells });
  }
  // 可走连通块（8 邻接、禁止切角 = 与 A* 相同） → 找孤岛（闪现 / 位移可能落进去出不来）
  const comp = new Int32Array(N).fill(-1); const comps: { n: number; x: number; z: number; id: number }[] = [];
  const open = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && G[y * W + x] === 1;
  for (let i = 0; i < N; i++) if (G[i] && comp[i] < 0) {
    const id = comps.length; const q = [i]; comp[i] = id; let n = 0, sx = 0, sz = 0;
    while (q.length) { const j = q.pop()!; n++; sx += cx(j); sz += cz(j); const x = j % W, y = Math.floor(j / W);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; if (!open(x + dx, y + dy)) continue; if (dx && dy && (!open(x + dx, y) || !open(x, y + dy))) continue; const k = (y + dy) * W + x + dx; if (comp[k] < 0) { comp[k] = id; q.push(k); } } }
    comps.push({ n, x: Math.round(sx / n), z: Math.round(sz / n), id });
  }
  comps.sort((a, b) => b.n - a.n);
  // 斜缝：两个可走格只靠一个角相连（两条直边都是墙）。A* 禁止切角，但逐帧移动只判终点，可能从缝里挤过去
  const leaks: any[] = [];
  for (let y = 0; y < H - 1; y++) for (let x = 0; x < W; x++) for (const dx of [-1, 1]) {
    const x2 = x + dx; if (x2 < 0 || x2 >= W) continue; if (open(x, y) && open(x2, y + 1) && !open(x2, y) && !open(x, y + 1)) {
      const a = comp[y * W + x], b = comp[(y + 1) * W + x2];
      leaks.push({ x: Math.round(raw.min[0] + (x + 0.5 + dx * 0.5) * cs), z: Math.round(raw.min[2] + (y + 1) * cs), cellA: y * W + x, cellB: (y + 1) * W + x2, sameComp: a === b, compA: a, compB: b });
    }
  }
  const teamOnly: any[] = []; for (let i = 0; i < N; i++) if (raw.flags[i] & (1024 | 2048)) teamOnly.push({ i, x: Math.round(cx(i)), z: Math.round(cz(i)), flag: raw.flags[i], wall: !!(raw.flags[i] & 2) });
  let transpNoWall = 0; for (let i = 0; i < N; i++) if ((raw.flags[i] & 64) && !(raw.flags[i] & 2)) transpNoWall++;
  const sum = (t: string, noise: boolean | null) => clusters.filter(c => c.type === t && (noise === null || c.noise === noise));
  const res = {
    map, champR: CHAMP_R, rawFile: `assets_riot/raw/assets/maps/navgrid/${map}/${RAWF[map]}.aimesh_ngrid`, gameFile: `assets_riot/public/riot/map/${map}/navgrid.bin`,
    header: { min: raw.min, max: raw.max, cellSize: cs, W, H, version: raw.version }, hdrSame, flagSame, wallSame, N,
    align, spawnChk, noiseThreshold: NOISE,
    totals: Object.fromEntries(['airwall', 'passwall'].map(t => [t, { cells: sum(t, null).reduce((a, c) => a + c.n, 0), clusters: sum(t, null).length, realClusters: sum(t, false).length, realCells: sum(t, false).reduce((a, c) => a + c.n, 0), noiseCells: sum(t, true).reduce((a, c) => a + c.n, 0) }])),
    clusters: clusters.map(c => ({ ...c, cells: c.cells.length > 400 ? undefined : c.cells })),
    comps: comps.slice(0, 60), compCount: comps.length, leaks, teamOnly, transpNoWall,
    O: Buffer.from(O).toString('base64'), G: Buffer.from(G).toString('base64'), comp: Buffer.from(new Uint8Array(new Int32Array(comp).map(c => c < 0 ? 255 : Math.min(254, comps.findIndex(k => k.id === c))))).toString('base64'),
  };
  fs.writeFileSync(`${OUT}/static_${map}.json`, JSON.stringify(res));
  console.log(map, 'hdrSame', hdrSame, 'flagSame', flagSame, '/', N, 'wallSame', wallSame, JSON.stringify(res.totals));
  console.log('  comps', comps.length, 'top', comps.slice(0, 8).map(c => `${c.n}@(${c.x},${c.z})`).join(' '));
  console.log('  leaks', leaks.length, 'crossComp', leaks.filter(l => !l.sameComp).length, 'teamOnly', teamOnly.length, 'teamOnlyNonWall', teamOnly.filter(t => !t.wall).length, 'transpNoWall', transpNoWall);
  for (const c of clusters.filter(c => !c.noise).sort((a, b) => b.n - a.n).slice(0, 30)) console.log('   ', c.type, c.n, `(${c.x},${c.z})`, c.near, c.nearD);
  console.log('  struct flags', align.map(a => `${a.team}${a.kind[0]}${a.sub?.[0] ?? ''}:${a.flag}`).join(' '));
  console.log('  spawn', JSON.stringify(spawnChk));
}
