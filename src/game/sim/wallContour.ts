/**
 * r3 峡谷摇杆贴墙滑（gap/r3_wall_slide2）：导航格的可走 / 不可走边界轮廓。
 * 峡谷没有原版碰撞多边形（资源里只有 navgrid.bin，即原版 AIMesh 导出的格子），所以从格子提取：
 *  1. 每个可走格与不可走格（或图外）相邻的格边 = 一条原始边界边，方向取「可走格在左手边」，首尾相接串成闭合环（鞍点按左转优先，结果确定）；
 *  2. 每个环先去掉共线点，再做 Douglas–Peucker 折线简化（容差 EPS 格），得到稳定的直线段，段法线指向可走一侧；
 *  3. 每条原始格边记下它属于哪条简化段（sideSeg），查询时从英雄附近的原始格边找到简化段，取简化段的法线 / 切线。
 * 只供摇杆贴墙滑（World.joyTarget）用；不进 stateHash；导航格改动（元素地形）后按 nav.rev 重建。
 */
import { NAV_WALL } from '../../assets/model';
import type { NavGrid } from '../nav';

/** Douglas–Peucker 容差（格）：1.25 格 = 62.5（cellSize 50）。阶梯状斜墙的台阶偏差 ≤ 0.71 格，能被压成一条直线；参数为设计值 */
export const WALL_DP_EPS = 1.25;

export class WallContour {
  /** 简化段：每段 8 个数 ax, az, bx, bz, tx, tz, nx, nz（t = 单位切向 a→b，n = 单位法线，指向可走一侧） */
  seg: Float64Array;
  segCount: number;
  /** 每个格的 4 条边（0 下 z-、1 右 x+、2 上 z+、3 左 x-）所属简化段编号；-1 = 不是边界边 */
  sideSeg: Int32Array;
  /** 每段所在环的起始段号和段数（环上的段号连续，a→b 方向 = 可走格在左手边） */
  loopStart: Int32Array; loopLen: Int32Array;
  rev: number;
  buildMs = 0;
  constructor(private nav: NavGrid) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const h = nav.h, W = h.width, H = h.height, F = nav.flags, N = W * H, VW = W + 1;
    this.rev = nav.rev;
    const wall = (cx: number, cz: number) => cx < 0 || cz < 0 || cx >= W || cz >= H || (F[cz * W + cx] & NAV_WALL) !== 0;
    // 原始边：起点顶点 → 记录（终点顶点、格、边号）。每个顶点最多 2 条出边（鞍点）
    const out0 = new Int32Array(VW * (H + 1)).fill(-1), out1 = new Int32Array(VW * (H + 1)).fill(-1);
    const eTo: number[] = [], eSide: number[] = [];
    const add = (from: number, to: number, side: number) => { const e = eTo.length; eTo.push(to); eSide.push(side); if (out0[from] < 0) out0[from] = e; else out1[from] = e; };
    for (let cz = 0; cz < H; cz++) for (let cx = 0; cx < W; cx++) {
      if (wall(cx, cz)) continue; const c = cz * W + cx;
      if (wall(cx, cz - 1)) add(cz * VW + cx, cz * VW + cx + 1, c * 4 + 0);
      if (wall(cx + 1, cz)) add(cz * VW + cx + 1, (cz + 1) * VW + cx + 1, c * 4 + 1);
      if (wall(cx, cz + 1)) add((cz + 1) * VW + cx + 1, (cz + 1) * VW + cx, c * 4 + 2);
      if (wall(cx - 1, cz)) add((cz + 1) * VW + cx, cz * VW + cx, c * 4 + 3);
    }
    const E = eTo.length, used = new Uint8Array(E), eFrom = new Int32Array(E);
    for (let v = 0; v < out0.length; v++) { if (out0[v] >= 0) eFrom[out0[v]] = v; if (out1[v] >= 0) eFrom[out1[v]] = v; }
    this.sideSeg = new Int32Array(N * 4).fill(-1);
    const segs: number[] = []; const lsA: number[] = [], llA: number[] = [];
    const vx = (v: number) => h.min[0] + (v % VW) * h.cellSize, vz = (v: number) => h.min[2] + Math.floor(v / VW) * h.cellSize;
    const eps = WALL_DP_EPS * h.cellSize;
    for (let e0 = 0; e0 < E; e0++) {
      if (used[e0]) continue;
      // 串环
      const loopE: number[] = []; let e = e0;
      while (!used[e]) {
        used[e] = 1; loopE.push(e); const v = eTo[e]; const a = out0[v], b = out1[v];
        if (b < 0 || used[b]) { e = a; if (used[a] && b >= 0 && !used[b]) e = b; continue; }
        if (used[a]) { e = b; continue; }
        // 鞍点：左转优先（入向 d，左转后的方向 = (-dz, dx)）
        const dxi = vx(v) - vx(eFrom[e]), dzi = vz(v) - vz(eFrom[e]);
        const ax = vx(eTo[a]) - vx(v), az = vz(eTo[a]) - vz(v);
        e = ax * -dzi + az * dxi > 0 ? a : b;
      }
      const n = loopE.length;
      // 拐点（去共线点）
      const corner: number[] = []; // loopE 下标，拐点 = 该边起点
      for (let k = 0; k < n; k++) {
        const ep = loopE[(k + n - 1) % n], ec = loopE[k];
        const d1x = vx(eTo[ep]) - vx(eFrom[ep]), d1z = vz(eTo[ep]) - vz(eFrom[ep]), d2x = vx(eTo[ec]) - vx(eFrom[ec]), d2z = vz(eTo[ec]) - vz(eFrom[ec]);
        if (d1x !== d2x || d1z !== d2z) corner.push(k);
      }
      if (!corner.length) continue;
      const P = corner.map(k => eFrom[loopE[k]]); const m = P.length;
      const px = P.map(vx), pz = P.map(vz);
      // 闭合环 DP：从拐点 0 和离它最远的拐点切成两段，各自 DP
      let far = 0, fd = -1; for (let k = 1; k < m; k++) { const d = (px[k] - px[0]) ** 2 + (pz[k] - pz[0]) ** 2; if (d > fd) { fd = d; far = k; } }
      const keep = new Uint8Array(m); keep[0] = 1; keep[far] = 1;
      const dp = (i0: number, i1: number) => { // i1 可以 = m（回到 0）
        const st: [number, number][] = [[i0, i1]];
        while (st.length) { const [a, b] = st.pop()!; if (b - a < 2) continue;
          const ax = px[a % m], az = pz[a % m], bx = px[b % m], bz = pz[b % m]; const lx = bx - ax, lz = bz - az, ll = Math.sqrt(lx * lx + lz * lz);
          let bi = -1, bd = eps;
          for (let k = a + 1; k < b; k++) { const qx = px[k] - ax, qz = pz[k] - az; const dd = ll > 0 ? Math.abs(qx * lz - qz * lx) / ll : Math.sqrt(qx * qx + qz * qz); if (dd > bd) { bd = dd; bi = k; } }
          if (bi >= 0) { keep[bi % m] = 1; st.push([a, bi], [bi, b]); } }
      };
      if (far > 0) { dp(0, far); dp(far, m); }
      let K: number[] = []; for (let k = 0; k < m; k++) if (keep[k]) K.push(k);
      if (K.length < 3) K = corner.map((_, k) => k); // 小环（单格柱子等）简化后退化：保留全部拐点
      // 生成简化段，并把环上的原始边映射到所在简化段
      const s0 = segs.length / 8;
      for (let j = 0; j < K.length; j++) {
        const ka = K[j], kb = K[(j + 1) % K.length];
        const ax = px[ka], az = pz[ka], bx = px[kb], bz = pz[kb]; const lx = bx - ax, lz = bz - az, ll = Math.sqrt(lx * lx + lz * lz) || 1;
        const tx = lx / ll, tz = lz / ll; segs.push(ax, az, bx, bz, tx, tz, -tz, tx); // 可走格在左手边 → 法线 = 左法线 (-tz, tx)
        const sid = s0 + j;
        const e1 = corner[ka], e2 = kb > ka || K.length === 1 ? corner[kb] : corner[kb] + n; // 原始边下标区间 [e1, e2)
        const stop = j === K.length - 1 ? corner[K[0]] + n : e2;
        for (let q = e1; q < stop; q++) this.sideSeg[eSide[loopE[q % n]]] = sid;
        lsA.push(s0); llA.push(K.length);
      }
    }
    this.seg = Float64Array.from(segs); this.segCount = segs.length / 8; this.loopStart = Int32Array.from(lsA); this.loopLen = Int32Array.from(llA);
    this.buildMs = typeof performance !== 'undefined' ? performance.now() - t0 : 0;
  }
  /** 从段 sid 上离 (x, z) 最近的点出发，沿轮廓往 sg 方向（+1 = a→b，-1 = b→a）走 len 长，返回终点；用来看「沿这条边滑出去一段以后整体往哪走」（跨过拐点 / 小台阶） */
  walk(sid: number, sg: number, x: number, z: number, len: number, out: number[]) {
    const S = this.seg; let k = sid * 8; const ax = S[k], az = S[k + 1], bx = S[k + 2], bz = S[k + 3];
    const lx = bx - ax, lz = bz - az, L2 = lx * lx + lz * lz; let t = L2 > 0 ? ((x - ax) * lx + (z - az) * lz) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
    let px = ax + lx * t, pz = az + lz * t; out[0] = px; out[1] = pz;
    let ex = sg > 0 ? bx : ax, ez = sg > 0 ? bz : az; let left = len;
    const st = this.loopStart[sid], n = this.loopLen[sid]; let cur = sid;
    for (let guard = 0; guard < n + 1; guard++) {
      const dd = Math.sqrt((ex - px) * (ex - px) + (ez - pz) * (ez - pz));
      if (dd >= left) { const f = dd > 0 ? left / dd : 0; out[2] = px + (ex - px) * f; out[3] = pz + (ez - pz) * f; return; }
      left -= dd; px = ex; pz = ez;
      cur = st + ((cur - st + (sg > 0 ? 1 : n - 1)) % n); k = cur * 8;
      ex = sg > 0 ? S[k + 2] : S[k]; ez = sg > 0 ? S[k + 3] : S[k + 1];
    }
    out[2] = px; out[3] = pz;
  }
  /** 从段 sid 上离 (x, z) 最近的点出发，沿轮廓往 sg 方向走，最多走 maxLen，每 25 取一点：第一次到达「在摇杆 (dx, dz) 两侧 60° 扇区内、离起点 > gain」的点时，
   *  返回已走的轮廓长度；走完 maxLen 都没到返回 -1。用来判断「沿这面墙往这边滑，能不能绕出去往前走」（和验收的死角判据同一个扇区 + 前进量） */
  reach(sid: number, sg: number, x: number, z: number, dx: number, dz: number, maxLen: number, gain: number): number {
    const S = this.seg; let k = sid * 8; const ax = S[k], az = S[k + 1], bx = S[k + 2], bz = S[k + 3];
    const lx = bx - ax, lz = bz - az, L2 = lx * lx + lz * lz; let t = L2 > 0 ? ((x - ax) * lx + (z - az) * lz) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
    let px = ax + lx * t, pz = az + lz * t; let ex = sg > 0 ? bx : ax, ez = sg > 0 ? bz : az; let done = 0;
    const st = this.loopStart[sid], n = this.loopLen[sid]; let cur = sid;
    const ox = px, oz = pz; // 前进量从轮廓上的起点量（DP 简化后英雄到线段可能差到 1.25 格，从英雄量会把「贴着墙横移」误算成前进）
    const good = (qx: number, qz: number) => { const vx = qx - ox, vz = qz - oz, f = vx * dx + vz * dz, v2 = vx * vx + vz * vz; return v2 > gain * gain && f > 0 && f * f >= 0.25 * v2; };
    for (let guard = 0; guard < n + 1 && done < maxLen; guard++) {
      const dd = Math.sqrt((ex - px) * (ex - px) + (ez - pz) * (ez - pz));
      for (let s = 25; s <= dd; s += 25) { if (done + s > maxLen) return -1; const f = s / dd; if (good(px + (ex - px) * f, pz + (ez - pz) * f)) return done + s; }
      done += dd; if (done > maxLen) return -1; px = ex; pz = ez; if (good(px, pz)) return done;
      cur = st + ((cur - st + (sg > 0 ? 1 : n - 1)) % n); k = cur * 8;
      ex = sg > 0 ? S[k + 2] : S[k]; ez = sg > 0 ? S[k + 3] : S[k + 1];
    }
    return -1;
  }
  private gD = new Float64Array(19 * 19); private gP = new Int32Array(19 * 19); private gC = new Uint8Array(19 * 19);
  /** 轮廓（DP 简化过）看不到出口时的兜底，判据和验收的死角扫描完全一致：从 (x, z) 在导航格上做测地 Dijkstra（8 邻接、斜走不切墙角，起点到所在格中心的距离计入），
   *  路程 ≤ lim 能到、格中心在摇杆 (dx, dz) 两侧 60° 扇区内、离 (x, z) > gain 的格就是出口；取其中沿摇杆最靠前的一格，out 写入通往它的路径第一步（下一格中心）。
   *  没有出口返回 false（死角）。只在局部 19×19 格窗口里算（lim 400 / 格 50 → 最多 8 格远） */
  gridExit(x: number, z: number, dx: number, dz: number, lim: number, gain: number, out: number[]): boolean {
    const nav = this.nav, h = nav.h, W = h.width, H = h.height, cs = h.cellSize, F = nav.flags; const s = nav.cellIdx(x, z); if (s < 0 || (F[s] & NAV_WALL)) return false;
    const R = 9, N = 19, sx = s % W, sz = (s - sx) / W; const D = this.gD, Pv = this.gP, C = this.gC; D.fill(Infinity); C.fill(0);
    const wall = (gx: number, gz: number) => gx < 0 || gz < 0 || gx >= W || gz >= H || gx < sx - R || gx > sx + R || gz < sz - R || gz > sz + R || (F[gz * W + gx] & NAV_WALL) !== 0;
    const c0 = R * N + R; const ox0 = h.min[0] + (sx + 0.5) * cs, oz0 = h.min[2] + (sz + 0.5) * cs; D[c0] = Math.sqrt((ox0 - x) * (ox0 - x) + (oz0 - z) * (oz0 - z)); Pv[c0] = -1;
    let best = -1, bv = -Infinity;
    for (;;) { let k = -1, kd = Infinity; for (let i = 0; i < N * N; i++) if (!C[i] && D[i] < kd) { kd = D[i]; k = i; } if (k < 0 || kd > lim) break; C[k] = 1;
      const lx = k % N, lz = (k - lx) / N, gx = sx + lx - R, gz = sz + lz - R; const cx = h.min[0] + (gx + 0.5) * cs - x, cz = h.min[2] + (gz + 0.5) * cs - z;
      const f = cx * dx + cz * dz, v2 = cx * cx + cz * cz; if (v2 > gain * gain && f > 0 && f * f >= 0.25 * v2 && f > bv) { bv = f; best = k; }
      for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) { if (!ox && !oz) continue; const jx = gx + ox, jz = gz + oz; if (wall(jx, jz)) continue; if (ox && oz && (wall(gx + ox, gz) || wall(gx, gz + oz))) continue;
        const j = (lz + oz) * N + lx + ox, nd = kd + (ox && oz ? cs * Math.SQRT2 : cs); if (nd < D[j]) { D[j] = nd; Pv[j] = k; } } }
    if (best < 0) return false;
    let k = best; while (Pv[k] >= 0 && Pv[k] !== c0) k = Pv[k]; // 路径上起点格之后的第一格（best 就是起点格时取它自己）
    const lx = k % N, lz = (k - lx) / N; out[0] = h.min[0] + (sx + lx - R + 0.5) * cs; out[1] = h.min[2] + (sz + lz - R + 0.5) * cs; return true;
  }
  /** (x, z) 附近 rc 格内、英雄在其可走一侧、距离 ≤ maxD 的原始格边所属简化段（去重，按距离升序）。返回 [段号, 距离] 对，写入 out */
  near(x: number, z: number, maxD: number, out: number[]): number {
    const h = this.nav.h, W = h.width, H = h.height, cs = h.cellSize, mx = h.min[0], mz = h.min[2];
    const cx = Math.floor((x - mx) / cs), cz = Math.floor((z - mz) / cs); const rc = Math.ceil(maxD / cs);
    out.length = 0;
    for (let j = cz - rc; j <= cz + rc; j++) { if (j < 0 || j >= H) continue;
      for (let i = cx - rc; i <= cx + rc; i++) { if (i < 0 || i >= W) continue; const c = j * W + i;
        for (let s = 0; s < 4; s++) { const sid = this.sideSeg[c * 4 + s]; if (sid < 0) continue;
          // 原始格边端点与法线
          let ax: number, az: number, bx: number, bz: number, nx: number, nz: number;
          const x0 = mx + i * cs, z0 = mz + j * cs, x1 = x0 + cs, z1 = z0 + cs;
          if (s === 0) { ax = x0; az = z0; bx = x1; bz = z0; nx = 0; nz = 1; } else if (s === 1) { ax = x1; az = z0; bx = x1; bz = z1; nx = -1; nz = 0; }
          else if (s === 2) { ax = x0; az = z1; bx = x1; bz = z1; nx = 0; nz = -1; } else { ax = x0; az = z0; bx = x0; bz = z1; nx = 1; nz = 0; }
          if ((x - ax) * nx + (z - az) * nz < -1) continue; // 英雄在这条格边的墙一侧（薄墙另一面）→ 不算
          const qx = x < ax ? ax : x > bx ? bx : x, qz = z < az ? az : z > bz ? bz : z; const d = Math.sqrt((x - qx) * (x - qx) + (z - qz) * (z - qz));
          if (d > maxD) continue;
          let k = 0; for (; k < out.length; k += 2) if (out[k] === sid) break;
          if (k < out.length) { if (d < out[k + 1]) out[k + 1] = d; } else out.push(sid, d);
        } } }
    // 按距离升序（插入排序，个数很少）；同距离按段号，结果确定
    for (let a = 2; a < out.length; a += 2) { const s = out[a], d = out[a + 1]; let b = a - 2; while (b >= 0 && (out[b + 1] > d || (out[b + 1] === d && out[b] > s))) { out[b + 2] = out[b]; out[b + 3] = out[b + 1]; b -= 2; } out[b + 2] = s; out[b + 3] = d; }
    return out.length / 2;
  }
}
