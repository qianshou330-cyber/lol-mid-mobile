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

const SQRT3 = Math.sqrt(3);
const GRAZE_C = Math.cos(1e-4);
const GRAZE_S = Math.sin(1e-4);
const makeLut = (stepDeg: number) => {
  const n = Math.round(360 / stepDeg);
  const c = new Float64Array(n), s = new Float64Array(n);
  const rad = stepDeg * Math.PI / 180;
  for (let i = 0; i < n; i++) { c[i] = Math.cos(i * rad); s[i] = Math.sin(i * rad); }
  return { n, c, s };
};
const LUT_COARSE = makeLut(2);
const LUT_FINE = makeLut(0.5);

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
  private gH = new Int32Array(19 * 19); private gHI = new Int32Array(19 * 19);
  /** 轮廓（DP 简化过）看不到出口时的兜底，判据和验收的死角扫描完全一致：从 (x, z) 在导航格上做测地 Dijkstra（8 邻接、斜走不切墙角，起点到所在格中心的距离计入），
   *  路程 ≤ lim 能到、格中心在摇杆 (dx, dz) 两侧 60° 扇区内、离 (x, z) > gain 的格就是出口；取其中沿摇杆最靠前的一格，out 写入通往它的路径第一步（下一格中心）。
   *  没有出口返回 false（死角）。只在局部 19×19 格窗口里算（lim 400 / 格 50 → 最多 8 格远；零分配二叉堆优化） */
  gridExit(x: number, z: number, dx: number, dz: number, lim: number, gain: number, out: number[]): boolean {
    const nav = this.nav, h = nav.h, W = h.width, H = h.height, cs = h.cellSize, mx = h.min[0], mz = h.min[2], F = nav.flags;
    const s = nav.cellIdx(x, z); if (s < 0 || (F[s] & NAV_WALL)) return false;
    const R = 9, N = 19, NN = N * N, sx = s % W, sz = (s - sx) / W;
    const xMin = sx - R > 0 ? sx - R : 0, xMax = sx + R < W - 1 ? sx + R : W - 1;
    const zMin = sz - R > 0 ? sz - R : 0, zMax = sz + R < H - 1 ? sz + R : H - 1;
    const D = this.gD, Pv = this.gP, C = this.gC, Hp = this.gH, HI = this.gHI;
    D.fill(Infinity); C.fill(0); HI.fill(-1);
    const c0 = R * N + R;
    const ox0 = mx + (sx + 0.5) * cs, oz0 = mz + (sz + 0.5) * cs;
    const d0 = Math.sqrt((ox0 - x) * (ox0 - x) + (oz0 - z) * (oz0 - z));
    if (d0 > lim) return false;
    D[c0] = d0; Pv[c0] = -1;
    Hp[0] = c0; HI[c0] = 0; let hLen = 1;
    const g2 = gain * gain, diag = cs * Math.SQRT2;
    let best = -1, bv = -Infinity;
    while (hLen > 0) {
      const k = Hp[0], kd = D[k];
      hLen--;
      if (hLen > 0) {
        const last = Hp[hLen]; Hp[0] = last; HI[last] = 0;
        let idx = 0;
        for (;;) {
          const l = (idx << 1) + 1, r = l + 1;
          let sm = idx;
          if (l < hLen && D[Hp[l]] < D[Hp[sm]]) sm = l;
          if (r < hLen && D[Hp[r]] < D[Hp[sm]]) sm = r;
          if (sm === idx) break;
          const tmp = Hp[idx]; Hp[idx] = Hp[sm]; HI[Hp[idx]] = idx; Hp[sm] = tmp; HI[tmp] = sm;
          idx = sm;
        }
      }
      HI[k] = -1;
      if (kd > lim) break;
      C[k] = 1;
      const lx = k % N, lz = (k - lx) / N, gx = sx + lx - R, gz = sz + lz - R;
      const cx = mx + (gx + 0.5) * cs - x, cz = mz + (gz + 0.5) * cs - z;
      const f = cx * dx + cz * dz, v2 = cx * cx + cz * cz;
      if (v2 > g2 && f > 0 && f * f >= 0.25 * v2 && f > bv) { bv = f; best = k; }
      for (let oz = -1; oz <= 1; oz++) {
        const jz = gz + oz;
        if (jz < zMin || jz > zMax) continue;
        const rowJ = jz * W, rowG = gz * W;
        for (let ox = -1; ox <= 1; ox++) {
          if (!ox && !oz) continue;
          const jx = gx + ox;
          if (jx < xMin || jx > xMax || (F[rowJ + jx] & NAV_WALL) !== 0) continue;
          if (ox && oz && ((F[rowG + jx] & NAV_WALL) !== 0 || (F[rowJ + gx] & NAV_WALL) !== 0)) continue;
          const j = (lz + oz) * N + lx + ox;
          if (C[j]) continue;
          const nd = kd + (ox && oz ? diag : cs);
          if (nd < D[j] && nd <= lim) {
            D[j] = nd; Pv[j] = k;
            let idx = HI[j];
            if (idx < 0) { idx = hLen++; Hp[idx] = j; HI[j] = idx; }
            while (idx > 0) {
              const p = (idx - 1) >> 1;
              if (D[Hp[p]] <= nd) break;
              Hp[idx] = Hp[p]; HI[Hp[idx]] = idx; Hp[p] = j; HI[j] = p;
              idx = p;
            }
          }
        }
      }
    }
    if (best < 0 || best >= NN) return false;
    const blx = best % N, blz = (best - blx) / N;
    this.cxX = mx + (sx + blx - R + 0.5) * cs;
    this.cxZ = mz + (sz + blz - R + 0.5) * cs;
    let k = best; while (Pv[k] >= 0 && Pv[k] !== c0) k = Pv[k]; // 路径上起点格之后的第一格（best 就是起点格时取它自己）
    const lx = k % N, lz = (k - lx) / N; out[0] = mx + (sx + lx - R + 0.5) * cs; out[1] = mz + (sz + lz - R + 0.5) * cs; return true;
  }
  // ---- v8 / v8.2：连续位置出口（gridExit 的补充；解析 DDA + 可达剪枝 + 出口格预筛 + 角度包络裁剪 + 三角查找表）----
  private cvX = new Float64Array(400); private cvZ = new Float64Array(400); private cvD = new Float64Array(400); private cvP = new Int32Array(400); private cvC = new Uint8Array(400); private cvF = new Uint8Array(400);
  private bfsQ = new Uint16Array(19 * 19); private bfsV = new Uint8Array(19 * 19);
  private exX0 = new Float64Array(19 * 19); private exZ0 = new Float64Array(19 * 19);
  private ceBest = -1; private ceBf = -Infinity; private ceBl = Infinity; private ceBpx = 0; private ceBpz = 0;
  // evalExitRay 循环不变量（挂在实例字段上，使 evalExitRay 仅接受 (rx, rz) 两参数，供 V8 TurboFan 完全内联）
  private erPass = 0; private erK = 0; private erDk = 0; private erRem = 0; private erCap = 0;
  private erPx0 = 0; private erPz0 = 0; private erU0x = 0; private erU0z = 0; private erF0 = 0; private erW0 = 0; private erU2 = 0;
  private erG2 = 0; private erDx = 0; private erDz = 0;
  private erXMin = 0; private erXMax = 0; private erZMin = 0; private erZMax = 0;
  /** contExit 选中的出口点（供 World 记下来，后面几拍直接朝它走） */
  cxX = 0; cxZ = 0;
  /** 线段 (ax,az)→(bx,bz) 经过的导航格是否全可走（DDA；正好穿过格角时两个邻格也必须可走 = 保守）。英雄是点碰撞，可走格内任意位置都能站，所以只看经过的格 */
  segClear(ax: number, az: number, bx: number, bz: number): boolean {
    const h = this.nav.h, W = h.width, H = h.height, cs = h.cellSize, mx = h.min[0], mz = h.min[2], F = this.nav.flags;
    let cx = Math.floor((ax - mx) / cs), cz = Math.floor((az - mz) / cs);
    const ex = Math.floor((bx - mx) / cs), ez = Math.floor((bz - mz) / cs);
    if (cx < 0 || cz < 0 || cx >= W || cz >= H || (F[cz * W + cx] & NAV_WALL) !== 0) return false;
    const dx = bx - ax, dz = bz - az, sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
    const adx = dx < 0 ? -dx : dx, adz = dz < 0 ? -dz : dz;
    const tdx = adx > 0 ? cs / adx : Infinity, tdz = adz > 0 ? cs / adz : Infinity;
    let tx = adx > 0 ? (dx > 0 ? (cx + 1) * cs + mx - ax : ax - (cx * cs + mx)) / adx : Infinity;
    let tz = adz > 0 ? (dz > 0 ? (cz + 1) * cs + mz - az : az - (cz * cs + mz)) / adz : Infinity;
    for (let g = 0; (cx !== ex || cz !== ez) && g < 200; g++) {
      if (Math.abs(tx - tz) < 1e-12) {
        const nx = cx + sx, nz = cz + sz;
        if (nx < 0 || nx >= W || (F[cz * W + nx] & NAV_WALL) !== 0) return false;
        if (nz < 0 || nz >= H || (F[nz * W + cx] & NAV_WALL) !== 0) return false;
        cx = nx; cz = nz; tx += tdx; tz += tdz;
      } else if (tx < tz) { cx += sx; tx += tdx; } else { cz += sz; tz += tdz; }
      if (cx < 0 || cz < 0 || cx >= W || cz >= H || (F[cz * W + cx] & NAV_WALL) !== 0) return false;
    }
    return true;
  }
  /** 射线 (px0,pz0) + t*(rx,rz) 在局部窗口内的最大无墙前进距离（Amanatides–Woo 网格 DDA，保守不切墙角，结果 ≤ maxT，零闭包分配） */
  private rayWallDist(px0: number, pz0: number, rx: number, rz: number, maxT: number, xMin: number, xMax: number, zMin: number, zMax: number): number {
    const h = this.nav.h, W = h.width, cs = h.cellSize, mx = h.min[0], mz = h.min[2], F = this.nav.flags;
    let cx = Math.floor((px0 - mx) / cs), cz = Math.floor((pz0 - mz) / cs);
    if (cx < xMin || cz < zMin || cx > xMax || cz > zMax || (F[cz * W + cx] & NAV_WALL) !== 0) return 0;
    const stx = rx > 0 ? 1 : -1, stz = rz > 0 ? 1 : -1;
    const ax = rx < 0 ? -rx : rx, az = rz < 0 ? -rz : rz;
    const tdx = ax > 1e-12 ? cs / ax : Infinity, tdz = az > 1e-12 ? cs / az : Infinity;
    let tx = ax > 1e-12 ? (rx > 0 ? (cx + 1) * cs + mx - px0 : px0 - (cx * cs + mx)) / ax : Infinity;
    let tz = az > 1e-12 ? (rz > 0 ? (cz + 1) * cs + mz - pz0 : pz0 - (cz * cs + mz)) / az : Infinity;
    for (let g = 0; g < 64; g++) {
      const tNext = tx < tz ? tx : tz;
      if (tNext >= maxT) return maxT;
      if (Math.abs(tx - tz) < 1e-12) {
        const nx = cx + stx, nz = cz + stz;
        if (nx < xMin || nx > xMax || nz < zMin || nz > zMax ||
            (F[cz * W + nx] & NAV_WALL) !== 0 || (F[nz * W + cx] & NAV_WALL) !== 0 || (F[nz * W + nx] & NAV_WALL) !== 0) {
          return tNext > 1e-4 ? tNext - 1e-4 : 0;
        }
        cx = nx; cz = nz; tx += tdx; tz += tdz;
      } else if (tx < tz) {
        cx += stx;
        if (cx < xMin || cx > xMax || (F[cz * W + cx] & NAV_WALL) !== 0) return tNext > 1e-4 ? tNext - 1e-4 : 0;
        tx += tdx;
      } else {
        cz += stz;
        if (cz < zMin || cz > zMax || (F[cz * W + cx] & NAV_WALL) !== 0) return tNext > 1e-4 ? tNext - 1e-4 : 0;
        tz += tdz;
      }
    }
    return maxT;
  }
  /** 19×19 局部窗口 4 邻接连通分量 BFS（~1.5 µs），供 cgraph 凹角剪枝与 contExit 出口格预筛共用 */
  private runWindowBfs(sx: number, sz: number): number {
    const h = this.nav.h, W = h.width, H = h.height, F = this.nav.flags;
    const R = 9, N = 19;
    const xMin = sx - R > 0 ? sx - R : 0, xMax = sx + R < W - 1 ? sx + R : W - 1;
    const zMin = sz - R > 0 ? sz - R : 0, zMax = sz + R < H - 1 ? sz + R : H - 1;
    const V = this.bfsV, Q = this.bfsQ; V.fill(0);
    const c0 = R * N + R; V[c0] = 1; Q[0] = c0; let qh = 0, qt = 1;
    while (qh < qt) {
      const u = Q[qh++]; const lx = u % N, lz = (u - lx) / N, gx = sx + lx - R, gz = sz + lz - R;
      if (lx > 0 && !V[u - 1] && gx - 1 >= xMin && (F[gz * W + gx - 1] & NAV_WALL) === 0) { V[u - 1] = 1; Q[qt++] = u - 1; }
      if (lx + 1 < N && !V[u + 1] && gx + 1 <= xMax && (F[gz * W + gx + 1] & NAV_WALL) === 0) { V[u + 1] = 1; Q[qt++] = u + 1; }
      if (lz > 0 && !V[u - N] && gz - 1 >= zMin && (F[(gz - 1) * W + gx] & NAV_WALL) === 0) { V[u - N] = 1; Q[qt++] = u - N; }
      if (lz + 1 < N && !V[u + N] && gz + 1 <= zMax && (F[(gz + 1) * W + gx] & NAV_WALL) === 0) { V[u + N] = 1; Q[qt++] = u + N; }
    }
    return qt;
  }
  /** 可见图：X/Z[0] = 起点（真实位置），其后 = 窗口（19×19 格）内与起点 4 邻接连通、离起点 ≤ lim+5 的凹顶点（只含 1 格墙的格角，向自由空间一侧偏 2；离起点 < 1 的跳过）；
   *  hasT 时再追加目标点 (tx, tz) 做最后一个节点。Dijkstra 填 D（路程）/ P（上一个节点）。返回节点数 */
  private cgraph(x: number, z: number, lim: number, hasT: boolean, tx: number, tz: number, reuseBfs = false): number {
    const nav = this.nav, h = nav.h, W = h.width, H = h.height, cs = h.cellSize, mx = h.min[0], mz = h.min[2], F = nav.flags;
    const s = nav.cellIdx(x, z); if (s < 0 || (F[s] & NAV_WALL)) return 0;
    const R = 9, N = 19, sx = s % W, sz = (s - sx) / W;
    const xMin = sx - R > 0 ? sx - R : 0, xMax = sx + R < W - 1 ? sx + R : W - 1;
    const zMin = sz - R > 0 ? sz - R : 0, zMax = sz + R < H - 1 ? sz + R : H - 1;
    if (!reuseBfs) this.runWindowBfs(sx, sz);
    const V = this.bfsV;
    const X = this.cvX, Z = this.cvZ, D = this.cvD, P = this.cvP, C = this.cvC; let n = 1; X[0] = x; Z[0] = z; D[0] = 0; P[0] = -1; C[0] = 0;
    const EPS = 2, lim2 = (lim + 5) * (lim + 5);
    for (let j = sz - R + 1; j <= sz + R && n < 398; j++) for (let i = sx - R + 1; i <= sx + R && n < 398; i++) {
      const i0 = i - 1, j0 = j - 1;
      const a = i0 < xMin || j0 < zMin || i0 > xMax || j0 > zMax || (F[j0 * W + i0] & NAV_WALL) !== 0;
      const b = i < xMin || j0 < zMin || i > xMax || j0 > zMax || (F[j0 * W + i] & NAV_WALL) !== 0;
      const c = i0 < xMin || j < zMin || i0 > xMax || j > zMax || (F[j * W + i0] & NAV_WALL) !== 0;
      const d = i < xMin || j < zMin || i > xMax || j > zMax || (F[j * W + i] & NAV_WALL) !== 0;
      const cnt = (a ? 1 : 0) + (b ? 1 : 0) + (c ? 1 : 0) + (d ? 1 : 0); if (cnt !== 1) continue;
      const ci = (a || c ? i : i0) - sx + R, cj = (a || b ? j : j0) - sz + R;
      if (ci < 0 || ci >= N || cj < 0 || cj >= N || !V[cj * N + ci]) continue;
      const px = mx + i * cs, pz = mz + j * cs; if ((px - x) * (px - x) + (pz - z) * (pz - z) > lim2) continue;
      const vx = px + (a || c ? EPS : -EPS), vz = pz + (a || b ? EPS : -EPS); if ((vx - x) * (vx - x) + (vz - z) * (vz - z) < 1) continue;
      X[n] = vx; Z[n] = vz; D[n] = Infinity; P[n] = -1; C[n] = 0; n++;
    }
    if (hasT) { X[n] = tx; Z[n] = tz; D[n] = Infinity; P[n] = -1; C[n] = 0; n++; }
    for (;;) { let k = -1, kd = Infinity; for (let i = 0; i < n; i++) if (!C[i] && D[i] < kd) { kd = D[i]; k = i; } if (k < 0 || kd > lim) break; C[k] = 1;
      const xk = X[k], zk = Z[k], rem = lim - kd;
      for (let j = 1; j < n; j++) {
        if (C[j]) continue;
        const dj = D[j], bound = dj < lim ? dj - kd : rem;
        if (bound <= 0) continue;
        const ex = X[j] - xk, ez = Z[j] - zk, d2 = ex * ex + ez * ez;
        if (d2 >= bound * bound) continue;
        const nd = kd + Math.sqrt(d2);
        if (nd < dj && nd <= lim && this.segClear(xk, zk, X[j], Z[j])) { D[j] = nd; P[j] = k; }
      } }
    return n;
  }
  /** v8.2：单条射线的解析扇区/圆外求交 + 网格 DDA 评估（仅 (rx, rz) 两参，供 V8 TurboFan 完全内联） */
  private evalExitRay(rx: number, rz: number): void {
    const dx = this.erDx, dz = this.erDz, f0 = this.erF0, w0 = this.erW0, pass = this.erPass, dk = this.erDk, rem = this.erRem;
    const rd = rx * dx + rz * dz, rw = -rx * dz + rz * dx;
    let lo = 0, hi = pass === 0 ? (this.ceBl - dk < rem ? this.ceBl - dk : rem) : (this.erCap - dk < rem ? this.erCap - dk : rem);
    if (hi <= 1e-6) return;
    if (rd > 1e-12) { const t = (1e-6 - f0) / rd; if (t > lo) lo = t; }
    else if (rd < -1e-12) { const t = (1e-6 - f0) / rd; if (t < hi) hi = t; }
    else if (f0 < 1e-6) return;
    if (lo > hi) return;
    const a1 = SQRT3 * rd - rw, b1 = SQRT3 * f0 - w0;
    if (a1 > 1e-12) { const t = -b1 / a1; if (t > lo) lo = t; }
    else if (a1 < -1e-12) { const t = -b1 / a1; if (t < hi) hi = t; }
    else if (b1 < -1e-9) return;
    if (lo > hi) return;
    const a2 = SQRT3 * rd + rw, b2 = SQRT3 * f0 + w0;
    if (a2 > 1e-12) { const t = -b2 / a2; if (t > lo) lo = t; }
    else if (a2 < -1e-12) { const t = -b2 / a2; if (t < hi) hi = t; }
    else if (b2 < -1e-9) return;
    if (lo > hi) return;
    if (pass === 0) { if (dk + lo >= this.ceBl) return; }
    else { const fMax = f0 + (rd >= 0 ? rd * hi : rd * lo); if (fMax <= this.ceBf) return; }
    const B = this.erU0x * rx + this.erU0z * rz, C = this.erU2 - this.erG2, disc = B * B - C;
    let s1a = 1, s1b = 0, s2a = 1, s2b = 0;
    if (disc <= 0) { s1a = lo; s1b = hi; }
    else {
      const sq = Math.sqrt(disc), r1 = -B - sq, r2 = -B + sq;
      const h1 = hi < r1 - 1e-6 ? hi : r1 - 1e-6;
      if (lo <= h1) { s1a = lo; s1b = h1; }
      const l2 = lo > r2 + 1e-6 ? lo : r2 + 1e-6;
      if (l2 <= hi) { s2a = l2; s2b = hi; }
    }
    const ok1 = s1a <= s1b, ok2 = s2a <= s2b;
    if (!ok1 && !ok2) return;
    const px0 = this.erPx0, pz0 = this.erPz0;
    if (pass === 0) {
      const tOpt = ok1 ? s1a : s2a;
      if (dk + tOpt >= this.ceBl) return;
      const tw = this.rayWallDist(px0, pz0, rx, rz, tOpt, this.erXMin, this.erXMax, this.erZMin, this.erZMax);
      if (tw >= tOpt - 1e-7) { this.ceBl = dk + tOpt; this.ceBest = this.erK; this.ceBpx = px0 + rx * tOpt; this.ceBpz = pz0 + rz * tOpt; }
    } else {
      const need = ok2 ? s2b : s1b;
      const tw = this.rayWallDist(px0, pz0, rx, rz, need, this.erXMin, this.erXMax, this.erZMin, this.erZMax);
      if (ok1 && s1a <= tw) {
        const tb = s1b < tw ? s1b : tw;
        const tOpt = rd >= 0 ? tb : s1a;
        const f = f0 + rd * tOpt;
        if (f > this.ceBf) { this.ceBf = f; this.ceBest = this.erK; this.ceBpx = px0 + rx * tOpt; this.ceBpz = pz0 + rz * tOpt; }
      }
      if (ok2 && s2a <= tw) {
        const tb = s2b < tw ? s2b : tw;
        const tOpt = rd >= 0 ? tb : s2a;
        const f = f0 + rd * tOpt;
        if (f > this.ceBf) { this.ceBf = f; this.ceBest = this.erK; this.ceBpx = px0 + rx * tOpt; this.ceBpz = pz0 + rz * tOpt; }
      }
    }
  }
  /** v8.2：对已建好的可见图跑一次解析 DDA 出口搜索，按候选出口格包围盒精确裁剪每个顶点的射线角度区间 */
  private contExitRun(n: number, nEx: number, sx: number, sz: number, x: number, z: number, dx: number, dz: number, lim: number, gain: number, out: number[], fine: boolean): boolean {
    const h = this.nav.h, W = h.width, H = h.height, cs = h.cellSize;
    const R = 9;
    this.erXMin = sx - R > 0 ? sx - R : 0; this.erXMax = sx + R < W - 1 ? sx + R : W - 1;
    this.erZMin = sz - R > 0 ? sz - R : 0; this.erZMax = sz + R < H - 1 ? sz + R : H - 1;
    this.erDx = dx; this.erDz = dz; this.erG2 = gain * gain;
    const X = this.cvX, Z = this.cvZ, D = this.cvD, P = this.cvP, FW = this.cvF, EX0 = this.exX0, EZ0 = this.exZ0;
    const lut = fine ? LUT_FINE : LUT_COARSE;
    const lN = lut.n, lC = lut.c, lS = lut.s;
    const stepRad = (2 * Math.PI) / lN;
    const invStep = lN / (2 * Math.PI);
    const TWO_PI = 2 * Math.PI;
    this.ceBest = -1; this.ceBf = -Infinity; this.ceBl = Infinity; this.ceBpx = 0; this.ceBpz = 0;
    for (let fwd = 1; fwd >= 0 && this.ceBest < 0; fwd--) {
      this.ceBl = Infinity;
      for (let pass = 0; pass < 2; pass++) {
        if (pass === 1) { if (this.ceBest < 0) break; this.ceBf = -Infinity; this.ceBest = -1; }
        this.erPass = pass;
        this.erCap = pass === 0 ? Infinity : 2 * this.ceBl + 40;
        for (let k = 0; k < n; k++) {
          const dk = D[k];
          if (!(dk <= lim) || (fwd ? !FW[k] : FW[k] !== 0)) continue;
          if (pass === 0 && dk >= this.ceBl) continue;
          const rem = lim - dk;
          if (rem <= 1e-6) continue;
          const px0 = X[k], pz0 = Z[k], u0x = px0 - x, u0z = pz0 - z;
          const f0 = u0x * dx + u0z * dz, w0 = -u0x * dz + u0z * dx;
          if (-f0 > rem || (w0 - SQRT3 * f0) * 0.5 > rem || (-w0 - SQRT3 * f0) * 0.5 > rem) continue;
          // 找出距离顶点 k 不超过 rem 的所有候选出口格的包围盒 [bx0,bx1]×[bz0,bz1]
          const rem2 = rem * rem;
          let bx0 = Infinity, bx1 = -Infinity, bz0 = Infinity, bz1 = -Infinity;
          for (let e = 0; e < nEx; e++) {
            const c0x = EX0[e], c1x = c0x + cs, c0z = EZ0[e], c1z = c0z + cs;
            const dcx = px0 < c0x ? c0x - px0 : px0 > c1x ? px0 - c1x : 0;
            const dcz = pz0 < c0z ? c0z - pz0 : pz0 > c1z ? pz0 - c1z : 0;
            if (dcx * dcx + dcz * dcz > rem2) continue;
            if (c0x < bx0) bx0 = c0x;
            if (c1x > bx1) bx1 = c1x;
            if (c0z < bz0) bz0 = c0z;
            if (c1z > bz1) bz1 = c1z;
          }
          if (bx0 > bx1) continue;
          this.erK = k; this.erDk = dk; this.erRem = rem;
          this.erPx0 = px0; this.erPz0 = pz0; this.erU0x = u0x; this.erU0z = u0z;
          this.erF0 = f0; this.erW0 = w0; this.erU2 = u0x * u0x + u0z * u0z;
          let aStart = 0, aCount = lN, aRef = 0, minDa = -Math.PI, maxDa = Math.PI, clipped = false;
          if (px0 < bx0 || px0 > bx1 || pz0 < bz0 || pz0 > bz1) {
            clipped = true;
            aRef = Math.atan2(0.5 * (bz0 + bz1) - pz0, 0.5 * (bx0 + bx1) - px0);
            minDa = Infinity; maxDa = -Infinity;
            for (let ci = 0; ci < 4; ci++) {
              const qx = (ci & 1) ? bx1 : bx0, qz = (ci & 2) ? bz1 : bz0;
              let da = Math.atan2(qz - pz0, qx - px0) - aRef;
              if (da > Math.PI) da -= TWO_PI; else if (da <= -Math.PI) da += TWO_PI;
              if (da < minDa) minDa = da;
              if (da > maxDa) maxDa = da;
            }
            const loAng = aRef + minDa - stepRad, hiAng = aRef + maxDa + stepRad;
            const i0 = Math.floor(loAng * invStep), i1 = Math.ceil(hiAng * invStep);
            const span = i1 - i0 + 1;
            if (span < lN) { aStart = ((i0 % lN) + lN) % lN; aCount = span; }
          }
          const skipCoarse = fine && pass === 0;
          for (let s = 0; s < aCount; s++) {
            const a = (aStart + s) % lN;
            if (skipCoarse && (a & 3) === 0) continue;
            this.evalExitRay(lC[a], lS[a]);
          }
          // 细档额外向角度包络内且距顶点 < rem 的可达凹角补射 ±1e-4 临界擦边射线，避免极窄细缝漏检
          if (fine) {
            for (let j = 1; j < n; j++) {
              if (j === k || !(D[j] <= lim)) continue;
              const vx = X[j] - px0, vz = Z[j] - pz0, v2 = vx * vx + vz * vz;
              if (v2 < 1 || v2 > rem2) continue;
              if (clipped) {
                let da = Math.atan2(vz, vx) - aRef;
                if (da > Math.PI) da -= TWO_PI; else if (da <= -Math.PI) da += TWO_PI;
                if (da < minDa - stepRad || da > maxDa + stepRad) continue;
              }
              const vl = Math.sqrt(v2), ux = vx / vl, uz = vz / vl;
              this.evalExitRay(ux, uz);
              this.evalExitRay(ux * GRAZE_C - uz * GRAZE_S, uz * GRAZE_C + ux * GRAZE_S);
              this.evalExitRay(ux * GRAZE_C + uz * GRAZE_S, uz * GRAZE_C - ux * GRAZE_S);
            }
          }
        }
      }
    }
    if (this.ceBest < 0) return false;
    let k = this.ceBest; while (P[k] > 0) k = P[k];
    if (this.ceBest === 0) { out[0] = this.ceBpx; out[1] = this.ceBpz; } else { out[0] = X[k]; out[1] = Z[k]; }
    this.cxX = this.ceBpx; this.cxZ = this.ceBpz; return true;
  }
  /** v8.1 / v8.2：先做 4 邻接 BFS 筛选窗口内与 ±60° 扇区 + 距离 > gain 有交集的可达格，无候选格直接 <10 µs 判死角；
   *  有候选格时只建一次可见图，按候选格包围盒裁剪射线角宽跑粗（2°）/ 细（0.5° + 临界擦边射线）解析 DDA */
  contExit(x: number, z: number, dx: number, dz: number, lim: number, gain: number, out: number[]): boolean {
    const nav = this.nav, h = nav.h, W = h.width, cs = h.cellSize, mx = h.min[0], mz = h.min[2], F = nav.flags;
    const s = nav.cellIdx(x, z); if (s < 0 || (F[s] & NAV_WALL)) return false;
    const R = 9, N = 19, sx = s % W, sz = (s - sx) / W;
    const qt = this.runWindowBfs(sx, sz);
    const Q = this.bfsQ, EX0 = this.exX0, EZ0 = this.exZ0;
    const a1 = SQRT3 * dx + dz, b1 = SQRT3 * dz - dx;
    const a2 = SQRT3 * dx - dz, b2 = SQRT3 * dz + dx;
    const g2 = gain * gain, lim2 = lim * lim;
    let nEx = 0;
    for (let i = 0; i < qt; i++) {
      const u = Q[i], lx = u % N, lz = (u - lx) / N, gx = sx + lx - R, gz = sz + lz - R;
      const x0 = mx + gx * cs, z0 = mz + gz * cs;
      const rx0 = x0 - x, rx1 = rx0 + cs, rz0 = z0 - z, rz1 = rz0 + cs;
      const dmx = rx0 > 0 ? rx0 : rx1 < 0 ? -rx1 : 0;
      const dmz = rz0 > 0 ? rz0 : rz1 < 0 ? -rz1 : 0;
      if (dmx * dmx + dmz * dmz > lim2) continue;
      const fx = Math.abs(rx0) > Math.abs(rx1) ? rx0 : rx1;
      const fz = Math.abs(rz0) > Math.abs(rz1) ? rz0 : rz1;
      if (fx * fx + fz * fz <= g2) continue;
      if ((dx > 0 ? dx * rx1 : dx * rx0) + (dz > 0 ? dz * rz1 : dz * rz0) <= 0) continue;
      if ((a1 > 0 ? a1 * rx1 : a1 * rx0) + (b1 > 0 ? b1 * rz1 : b1 * rz0) < -1e-9) continue;
      if ((a2 > 0 ? a2 * rx1 : a2 * rx0) + (b2 > 0 ? b2 * rz1 : b2 * rz0) < -1e-9) continue;
      EX0[nEx] = x0; EZ0[nEx] = z0; nEx++;
    }
    if (nEx === 0) return false;
    const n = this.cgraph(x, z, lim, false, 0, 0, true); if (!n) return false;
    const X = this.cvX, Z = this.cvZ, D = this.cvD, P = this.cvP, FW = this.cvF;
    for (let k = 0; k < n; k++) {
      if (k === 0) { FW[k] = 1; continue; }
      if (!(D[k] <= lim)) { FW[k] = 0; continue; }
      let q = k; while (P[q] > 0) q = P[q];
      const ex = X[q] - x, ez = Z[q] - z;
      FW[k] = ex * dx + ez * dz >= -0.1 * Math.sqrt(ex * ex + ez * ez) ? 1 : 0;
    }
    if (this.contExitRun(n, nEx, sx, sz, x, z, dx, dz, lim, gain, out, false)) return true;
    return this.contExitRun(n, nEx, sx, sz, x, z, dx, dz, lim, Math.max(gain, 50), out, true);
  }
  /** v8：已经选定出口点 (tx, tz) 后，每拍从英雄当前位置重算到它的最短路（可见图），out 写入第一步；够不着（> lim 或被挡）返回 false */
  pathTo(x: number, z: number, tx: number, tz: number, lim: number, out: number[]): boolean {
    if (this.segClear(x, z, tx, tz)) { out[0] = tx; out[1] = tz; return true; }
    const n = this.cgraph(x, z, lim, true, tx, tz); if (!n) return false; const D = this.cvD, P = this.cvP, X = this.cvX, Z = this.cvZ;
    let k = n - 1; if (!(D[k] <= lim)) return false; while (P[k] > 0) k = P[k]; out[0] = X[k]; out[1] = Z[k]; return true;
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
