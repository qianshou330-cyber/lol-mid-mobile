/** 空气墙排查：nav.nearestWalkable（切比雪夫环 + 扫描顺序先到先得）与真正欧氏最近可走格的偏差。
 *  它决定：点在墙里时的走路终点（含手机摇杆前方 400 的目标点）、位移技能终点、守卫 / 传送门落点等。 */
import fs from 'node:fs';
import { loadNav } from './world_kit';
import { lcg } from './probes';
const out: any = {};
for (const map of ['map11', 'map12'] as const) {
  const { nav } = loadNav(map); (nav as any).exact = map === 'map11'; // 同 World：峡谷 exact（空气墙修复 #5 之前的代码没有这个字段，不影响）
  const W = nav.h.width, H = nav.h.height; const r = lcg(5); const rows: any[] = [];
  const walk = (i: number) => !(nav.flags[i] & 2);
  // 取墙格中离可走区 ≤ 8 格的点（摇杆 400 / 冲刺终点常落在这一带）
  const cand: number[] = []; for (let i = 0; i < W * H; i++) if (!walk(i)) { const x = i % W, y = Math.floor(i / W); let near = false; for (let d = 1; d <= 8 && !near; d++) for (const [dx, dy] of [[d, 0], [-d, 0], [0, d], [0, -d]]) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H && walk(yy * W + xx)) { near = true; break; } } if (near) cand.push(i); }
  for (let k = 0; k < 4000; k++) {
    const i = cand[Math.floor(r() * cand.length)]; const [x, z] = nav.center(i); const jx = x + (r() - 0.5) * 50, jz = z + (r() - 0.5) * 50;
    const g = nav.nearestWalkable(jx, jz); if (g < 0) { rows.push({ x: Math.round(jx), z: Math.round(jz), none: true }); continue; }
    const [gx, gz] = nav.center(g); const dg = Math.hypot(gx - jx, gz - jz);
    let best = -1, bd = 1e9; const [cx, cz] = nav.cellOf(jx, jz); for (let dy = -22; dy <= 22; dy++) for (let dx = -22; dx <= 22; dx++) { const j = nav.idx(cx + dx, cz + dy); if (j < 0 || !walk(j)) continue; const [ex, ez] = nav.center(j); const d = Math.hypot(ex - jx, ez - jz); if (d < bd) { bd = d; best = j; } }
    const [bx, bz] = nav.center(best); const sideDiff = !nav.lineWalkable(gx, gz, bx, bz);
    rows.push({ x: Math.round(jx), z: Math.round(jz), ours: [Math.round(gx), Math.round(gz)], best: [Math.round(bx), Math.round(bz)], dOurs: Math.round(dg), dBest: Math.round(bd), extra: Math.round(dg - bd), apart: Math.round(Math.hypot(gx - bx, gz - bz)), sideDiff });
  }
  const ok = rows.filter(r => !r.none); const q = (a: number[], p: number) => a.sort((x, y) => x - y)[Math.floor(p * (a.length - 1))];
  const s = { n: rows.length, none: rows.length - ok.length, apartGt50: ok.filter(r => r.apart > 50).length, apartGt100: ok.filter(r => r.apart > 100).length, apartGt200: ok.filter(r => r.apart > 200).length, sideDiff: ok.filter(r => r.sideDiff).length, extraP50: q(ok.map(r => r.extra), 0.5), extraP90: q(ok.map(r => r.extra), 0.9), extraMax: q(ok.map(r => r.extra), 1), apartMax: q(ok.map(r => r.apart), 1) };
  console.log(map, JSON.stringify(s)); out[map] = { summary: s, worst: ok.sort((a, b) => b.apart - a.apart).slice(0, 40) };
}
const OUT = process.env.AW_OUT ?? '/workspace/share/aram3d/gaps/airwall/data'; fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(`${OUT}/nearest_bias.json`, JSON.stringify(out));
