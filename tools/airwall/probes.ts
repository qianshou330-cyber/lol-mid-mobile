// 测试点分类：地形边缘 / 墙角 / 窄口 / 草丛 / 河道 / 野怪营地 / 建筑附近 / 泉水与基地出口
import type { World } from './world_kit';
import type { NavGrid } from '../../src/game/nav';
export interface Probe { cat: string; i: number; x: number; z: number; nx: number; nz: number }
export function lcg(s: number) { return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
export function buildProbes(w: World, nav: NavGrid, map: string, perCat: number, seed = 7, placements: any[] = []): Probe[] {
  const W = nav.h.width, H = nav.h.height, cs = nav.h.cellSize;
  const wall = (x: number, y: number) => x < 0 || y < 0 || x >= W || y >= H || !!(nav.flags[y * W + x] & 2);
  const out: Record<string, Probe[]> = {};
  const structs = w.units.filter(u => u.isStructure);
  const campPts: [number, number][] = placements.filter(p => p.kind === 'unit' && p.team === 300 && /SRU_/i.test(p.name)).map(p => [p.position[0], p.position[2]]);
  const shr = [100, 200].map(t => (w.shrine as any)[t]).filter(Boolean);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    if (wall(x, y)) continue; const i = y * W + x; const [px, pz] = nav.center(i);
    let nx = 0, nz = 0, nw = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if ((dx || dy) && wall(x + dx, y + dy)) { const d = Math.hypot(dx, dy); nx += dx / d / d; nz += dy / d / d; nw++; }
    const edge8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]].some(([dx, dy]) => wall(x + dx, y + dy));
    const nl = Math.hypot(nx, nz); const p = (cat: string) => (out[cat] ??= []).push({ cat, i, x: px, z: pz, nx: nl ? nx / nl : 1, nz: nl ? nz / nl : 0 });
    // 窄口：某一轴向两侧 4 格内都有墙
    let narrow = false; for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) { let a = 0, b = 0; for (let k = 1; k <= 4; k++) { if (!a && wall(x + dx * k, y + dy * k)) a = k; if (!b && wall(x - dx * k, y - dy * k)) b = k; } if (a && b && a + b <= 6) narrow = true; }
    if (narrow && nw) p('窄口');
    if (!edge8) continue;
    p('地形边缘');
    const orth = [wall(x + 1, y), wall(x - 1, y), wall(x, y + 1), wall(x, y - 1)];
    if ((orth[0] || orth[1]) && (orth[2] || orth[3])) p('墙角(内)'); else if (!orth.some(Boolean)) p('墙角(外)');
    if (nav.flags[i] & 1 || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => nav.flags[(y + dy) * W + x + dx] & 1)) p('草丛');
    if (map === 'map11' && Math.abs(px + pz - 14800) < 1000 && Math.abs(px - pz) < 9500) p('河道');
    if (campPts.some(([cx, cz]) => Math.hypot(cx - px, cz - pz) < 650)) p('野怪营地');
    if (structs.some(s => s.sub !== 'shrine' && Math.hypot(s.x - px, s.z - pz) < 450 + s.radius)) p('塔和水晶附近');
    if (shr.some((s: any) => Math.hypot(s.x - px, s.z - pz) < 2400)) p('泉水和基地出口');
  }
  const r = lcg(seed); const res: Probe[] = [];
  for (const [cat, arr] of Object.entries(out)) { const a = [...arr]; for (let k = 0; k < Math.min(perCat, a.length); k++) { const j = k + Math.floor(r() * (a.length - k)); [a[k], a[j]] = [a[j], a[k]]; res.push(a[k]); } }
  return res;
}
export function catCounts(ps: Probe[]) { const c: Record<string, number> = {}; for (const p of ps) c[p.cat] = (c[p.cat] ?? 0) + 1; return c; }
