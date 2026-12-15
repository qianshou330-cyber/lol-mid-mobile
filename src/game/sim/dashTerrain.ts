/**
 * 空气墙修复 #3 / #4 / #6（只峡谷）：冲刺 / 瞬移 / 闪现的过墙规则。纯逻辑，不 import three；只有 World.classic 时调用，大乱斗走原逻辑（哈希不变）。
 * 规则（2026-12-09 德邦定，Wiki，非 wad 读数）：
 *  - 能越墙（pass）：沿施放方向，终点在可走区就直接到；终点在墙里时，过了「这堵墙沿施放方向厚度」的一半 → 落到墙后第一个可走点，否则落到墙前最后一个可走点；途中可以穿墙格。
 *  - 被地形挡（block）：沿施放方向走到第一堵墙前停下，途中不进墙格。
 *  - 半墙阈值 0.5：Wiki Flash / Dash（"at least halfway through the terrain"）的说法；wad 里没找到阈值 → 推断。
 */
import type { NavGrid } from '../nav';

/** 冲刺分类：没列出的一律 pass（Wiki Dash：「大多数冲刺能越过地形」）。来源都是 Wiki（非 wad 读数），见 gaps/gameplay2/PROGRESS.md */
export const DASH_TERRAIN: Record<string, 'pass' | 'block'> = {
  'Vayne.Q': 'block', // Wiki Tumble：受地形阻挡（Dash 页「terrain-bound dashes」列表）
  'Lucian.E': 'pass', 'Zed.W': 'pass', 'Ahri.R': 'pass', 'Sejuani.Q': 'pass', 'Malphite.R': 'pass', 'Braum.W': 'pass',
  'Yasuo.E': 'pass', 'XinZhao.E': 'pass', 'Caitlyn.E': 'pass', 'LeeSin.Q': 'pass', 'Amumu.Q': 'pass',
};
export const dashRule = (id: string | undefined, slot: string) => DASH_TERRAIN[`${id}.${slot}`] ?? 'pass';

const STEP = 10, FINE = 2;
/** 从 (x, z) 沿单位向量 (ux, uz) 走 L：半墙规则落点 */
export function halfWallDest(nav: NavGrid, x: number, z: number, ux: number, uz: number, L: number): [number, number] {
  const ok = (s: number) => nav.walkable(x + ux * s, z + uz * s); const P = (s: number): [number, number] => [x + ux * s, z + uz * s];
  if (ok(L)) return P(L);
  let a = -1; for (let s = L - STEP; s > -STEP; s -= STEP) { const ss = Math.max(0, s); if (ok(ss)) { a = ss; break; } }
  if (a < 0) return [x, z];
  while (a + FINE < L && ok(a + FINE)) a += FINE; // 墙前最后一个可走点（细化到 2）
  const ws = a + FINE; const lim = L + (L - ws) + FINE; // 墙后第一个可走点要在 2L - ws 以内，L 才算过了半墙
  let b = -1; for (let s = L + STEP; s <= lim + STEP; s += STEP) if (ok(s)) { b = s; break; }
  if (b >= 0) { while (b - FINE > L && ok(b - FINE)) b -= FINE; if (b <= lim) return P(b); }
  return P(a);
}
/** 被地形挡的冲刺：沿方向走到第一堵墙前（步长 5，途中不进墙格） */
export function wallFrontDest(nav: NavGrid, x: number, z: number, ux: number, uz: number, L: number): [number, number] {
  let s = 0; for (let k = 5; k <= L; k += 5) { if (!nav.walkable(x + ux * k, z + uz * k)) break; s = k; }
  if (s < L && s + 5 > L && nav.walkable(x + ux * L, z + uz * L)) s = L;
  return [x + ux * s, z + uz * s];
}
