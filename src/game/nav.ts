/**
 * 游戏逻辑层：导航格查询与网格 A*（8 邻接，禁止切墙角）。不依赖 three，坐标为 LoL 世界坐标（x, z）。
 */
import { NAV_WALL, type NavGridHeader } from '../assets/model';
import { dhypot } from './sim/dmath'; // 联机第 ③ 步 A：确定性数学（跨引擎位一致）

export class NavGrid {
  constructor(public h: NavGridHeader, public flags: Uint16Array, public heights: Float32Array) {}
  /** 空气墙修复 #5（只峡谷）：World 在 classic 模式下置 true → nearestWalkable 取真正的欧氏最近可走格；大乱斗保持 false（旧的切比雪夫环先到先得，哈希不变） */
  exact = false;
  /** r3_wall_slide2：导航格改动计数（元素地形改格子时 +1），供 World 的贴墙轮廓判断要不要重建；不进 stateHash */
  rev = 0;
  /** round3 P1-7：findPath 复用的缓冲（不参与任何计算结果） */
  private pf: { g: Float32Array; from: Int32Array; closed: Uint8Array; hk: number[]; hi: number[] } | null = null;
  cellOf(x: number, z: number) { return [Math.floor((x - this.h.min[0]) / this.h.cellSize), Math.floor((z - this.h.min[2]) / this.h.cellSize)] as const; }
  idx(cx: number, cz: number) { return cx < 0 || cz < 0 || cx >= this.h.width || cz >= this.h.height ? -1 : cz * this.h.width + cx; }
  center(i: number) { const cx = i % this.h.width, cz = Math.floor(i / this.h.width); return [this.h.min[0] + (cx + 0.5) * this.h.cellSize, this.h.min[2] + (cz + 0.5) * this.h.cellSize] as const; }
  /** round3 P1-7：idx(...cellOf(x, z)) 的内联版（同公式，不建元组 / 不展开），返回格下标或 -1 */
  cellIdx(x: number, z: number) { const h = this.h; const cx = Math.floor((x - h.min[0]) / h.cellSize), cz = Math.floor((z - h.min[2]) / h.cellSize); return cx < 0 || cz < 0 || cx >= h.width || cz >= h.height ? -1 : cz * h.width + cx; }
  walkable(x: number, z: number) { const i = this.cellIdx(x, z); return i >= 0 && !(this.flags[i] & NAV_WALL); }
  brush(x: number, z: number) { const i = this.cellIdx(x, z); return i >= 0 && !!(this.flags[i] & 1); }
  /** 地面高度：双线性插值可走格的中心高度 */
  height(x: number, z: number) {
    const fx = (x - this.h.min[0]) / this.h.cellSize - 0.5, fz = (z - this.h.min[2]) / this.h.cellSize - 0.5;
    const x0 = Math.floor(fx), z0 = Math.floor(fz); let s = 0, w = 0;
    for (let k = 0; k < 4; k++) { const dx = k & 1, dz = k >> 1; const i = this.idx(x0 + dx, z0 + dz); if (i < 0 || (this.flags[i] & NAV_WALL)) continue; const wt = (dx ? fx - x0 : 1 - (fx - x0)) * (dz ? fz - z0 : 1 - (fz - z0)) + 1e-4; s += this.heights[i] * wt; w += wt; } // 审查 round3：去掉每次 5 个小数组分配，邻格顺序不变（哈希不变）
    return w ? s / w : 0;
  }
  /**
   * 审查 audit_1 P1-2：只给表现层（指示器 / 射程圈 / 脚底圈 / 召唤师落点）用的地面高度。height() 一字不改（模拟 / 联机锁步用，改了会变确定性哈希）。
   * 和 height() 的唯一区别：4 个邻格全是墙（height 返回 0）时，改取离 (x, z) 欧氏最近的可走格中心高度（向外最多 maxR 圈），避免贴墙顶点掉到 y = 0 / 在河道边翘起。
   * 不进模拟：只用普通 Math（src/game/sim 之外），也不读写任何模拟状态。
   */
  heightVis(x: number, z: number, maxR = 8) {
    const fx = (x - this.h.min[0]) / this.h.cellSize - 0.5, fz = (z - this.h.min[2]) / this.h.cellSize - 0.5;
    const x0 = Math.floor(fx), z0 = Math.floor(fz); let s = 0, w = 0;
    for (let k = 0; k < 4; k++) { const dx = k & 1, dz = k >> 1; const i = this.idx(x0 + dx, z0 + dz); if (i < 0 || (this.flags[i] & NAV_WALL)) continue; const wt = (dx ? fx - x0 : 1 - (fx - x0)) * (dz ? fz - z0 : 1 - (fz - z0)) + 1e-4; s += this.heights[i] * wt; w += wt; }
    if (w) return s / w;
    const cx = Math.floor((x - this.h.min[0]) / this.h.cellSize), cz = Math.floor((z - this.h.min[2]) / this.h.cellSize); const cs = this.h.cellSize;
    let best = -1, bd = Infinity;
    for (let r = 0; r <= maxR; r++) {
      if (best >= 0 && (r - 1) * cs > Math.sqrt(bd)) break; // 第 r 圈格心至少 (r - 0.5)·cs 远，再远不可能更近
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue; const i = this.idx(cx + dx, cz + dz); if (i < 0 || (this.flags[i] & NAV_WALL)) continue;
        const ex = this.h.min[0] + (cx + dx + 0.5) * cs - x, ez = this.h.min[2] + (cz + dz + 0.5) * cs - z; const d = ex * ex + ez * ez; if (d < bd) { bd = d; best = i; }
      }
    }
    return best >= 0 ? this.heights[best] : 0;
  }
  /** 最近可走格。exact（峡谷）时取格心离 (x, z) 欧氏最近的可走格；距离差 ≤ 1 算同距离，同距离先看能不能从 (fx, fz)（来路 / 目标方向）直线走到，再看离它近（空气墙修复 #5） */
  nearestWalkable(x: number, z: number, maxR = 20, fx?: number, fz?: number) {
    const [cx, cz] = this.cellOf(x, z);
    if (this.exact) return this.nearestExact(x, z, cx, cz, maxR, fx, fz);
    for (let r = 0; r <= maxR; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue; const i = this.idx(cx + dx, cz + dz); if (i >= 0 && !(this.flags[i] & NAV_WALL)) return i;
    }
    return -1;
  }
  private nearestExact(x: number, z: number, cx: number, cz: number, maxR: number, fx?: number, fz?: number) {
    const cs = this.h.cellSize, EPS = 1; const hasF = fx !== undefined && fz !== undefined;
    let best = -1, bd = Infinity, bSide = 1, bf = Infinity;
    const consider = (i: number) => {
      if (i < 0 || (this.flags[i] & NAV_WALL)) return; const [ex, ez] = this.center(i); const d = dhypot(ex - x, ez - z);
      if (d > bd + EPS) return;
      if (d < bd - EPS || !hasF) { if (d < bd - EPS || (!hasF && d < bd)) { best = i; bd = d; if (hasF) { bSide = this.lineWalkable(fx!, fz!, ex, ez) ? 0 : 1; bf = dhypot(ex - fx!, ez - fz!); } } return; }
      const side = this.lineWalkable(fx!, fz!, ex, ez) ? 0 : 1, f = dhypot(ex - fx!, ez - fz!);
      if (side < bSide || (side === bSide && f < bf)) { best = i; bd = Math.min(bd, d); bSide = side; bf = f; }
    };
    for (let r = 0; r <= maxR; r++) {
      if (best >= 0 && (r - 1) * cs > bd + EPS) break; // 第 r 圈格心离 (x, z) 至少 (r - 0.5)·cs，再远不可能更近
      if (r === 0) { consider(this.idx(cx, cz)); continue; }
      for (let d = -r; d <= r; d++) { consider(this.idx(cx + d, cz - r)); consider(this.idx(cx + d, cz + r)); }
      for (let d = -r + 1; d <= r - 1; d++) { consider(this.idx(cx - r, cz + d)); consider(this.idx(cx + r, cz + d)); }
    }
    return best;
  }
  /** A* 寻路，返回 LoL 坐标路点（已做视线拉直） */
  findPath(sx: number, sz: number, tx: number, tz: number): [number, number][] | null {
    const s = this.exact ? this.nearestWalkable(sx, sz, 20, tx, tz) : this.nearestWalkable(sx, sz), t = this.exact ? this.nearestWalkable(tx, tz, 20, sx, sz) : this.nearestWalkable(tx, tz); if (s < 0 || t < 0) return null;
    // round3 P1-7：g / from / closed 与二叉堆缓冲按导航格复用（每次只 fill 复位），堆改成「键数组 + 下标数组」并行存放，push / pop 的比较与交换顺序和旧的元组堆逐步一致（出堆顺序不变，哈希不变）
    const W = this.h.width, H = this.h.height, N = W * H; const F = this.flags;
    if (!this.pf || this.pf.g.length !== N) this.pf = { g: new Float32Array(N), from: new Int32Array(N), closed: new Uint8Array(N), hk: [], hi: [] };
    const { g, from, closed, hk, hi } = this.pf; g.fill(Infinity); from.fill(-1); closed.fill(0); let hn = 0;
    const tcx = t % W, tcz = Math.floor(t / W);
    g[s] = 0;
    { const dx0 = Math.abs(s % W - tcx), dz0 = Math.abs(Math.floor(s / W) - tcz); hk[0] = Math.max(dx0, dz0) + 0.4142 * Math.min(dx0, dz0); hi[0] = s; hn = 1; }
    while (hn) {
      // pop
      const i = hi[0]; hn--;
      if (hn) { hk[0] = hk[hn]; hi[0] = hi[hn]; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < hn && hk[l] < hk[m]) m = l; if (r < hn && hk[r] < hk[m]) m = r; if (m === k) break; const tk = hk[m]; hk[m] = hk[k]; hk[k] = tk; const ti = hi[m]; hi[m] = hi[k]; hi[k] = ti; k = m; } }
      if (closed[i]) continue; closed[i] = 1; if (i === t) break;
      const cx = i % W, cz = Math.floor(i / W);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue; const jx = cx + dx, jz = cz + dz; const j = jx < 0 || jz < 0 || jx >= W || jz >= H ? -1 : jz * W + jx; if (j < 0 || (F[j] & NAV_WALL) || closed[j]) continue;
        if (dx && dz) { const a = this.idx(cx + dx, cz), b = this.idx(cx, cz + dz); if (a < 0 || (F[a] & NAV_WALL) || b < 0 || (F[b] & NAV_WALL)) continue; }
        const ng = g[i] + (dx && dz ? Math.SQRT2 : 1);
        if (ng < g[j]) { g[j] = ng; from[j] = i;
          // push(ng + hf(j), j)
          const hdx = Math.abs(j % W - tcx), hdz = Math.abs(Math.floor(j / W) - tcz); let k = hn++; hk[k] = ng + (Math.max(hdx, hdz) + 0.4142 * Math.min(hdx, hdz)); hi[k] = j;
          while (k > 0) { const p = (k - 1) >> 1; if (hk[p] <= hk[k]) break; const tk = hk[p]; hk[p] = hk[k]; hk[k] = tk; const ti = hi[p]; hi[p] = hi[k]; hi[k] = ti; k = p; }
        }
      }
    }
    if (!closed[t]) return null;
    const cells: number[] = []; for (let i = t; i >= 0; i = from[i]) cells.push(i); cells.reverse();
    // 视线拉直
    const pts: [number, number][] = [[sx, sz]]; let k = 0;
    while (k < cells.length - 1) { let j = cells.length - 1; const [ax, az] = pts[pts.length - 1]; while (j > k + 1 && !this.lineWalkable(ax, az, ...this.center(cells[j]))) j--; pts.push([...this.center(cells[j])] as [number, number]); k = j; }
    pts[pts.length - 1] = this.walkable(tx, tz) ? [tx, tz] : pts[pts.length - 1];
    return pts;
  }
  lineWalkable(ax: number, az: number, bx: number, bz: number) {
    const L = dhypot(bx - ax, bz - az); const n = Math.ceil(L / (this.h.cellSize * 0.4));
    const h = this.h, W = h.width, H = h.height, cs = h.cellSize, mx = h.min[0], mz = h.min[2], F = this.flags; // round3 P1-7：walkable() 内联（同公式），采样点不再经方法调用传参
    for (let i = 0; i <= n; i++) { const t = n ? i / n : 0; const x = ax + (bx - ax) * t, z = az + (bz - az) * t; const cx = Math.floor((x - mx) / cs), cz = Math.floor((z - mz) / cs); if (cx < 0 || cz < 0 || cx >= W || cz >= H || (F[cz * W + cx] & NAV_WALL)) return false; }
    return true;
  }
}
