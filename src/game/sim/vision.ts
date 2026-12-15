/**
 * M5.4 峡谷视野：只给 rules.mode === 'classic'（Map11）用。
 * 大乱斗仍走 world.updateVision 旧实现，保证 headless 种子逐字节不变。
 * 墙体 LOS 是引擎算法，标「推断」（见 config/vision.json inferred）。
 * 隐身：单位 u.stealthed === true 时对敌方不可见（真眼/扫描反隐以后接）。无人置位时不改变大乱斗哈希。
 */
import type { NavGrid } from '../nav';
import type { Kind, Team, Unit } from './world';
import VISION from '../../../config/vision.json';
import { dhypot, sq } from './dmath'; // 联机第 ③ 步 A：确定性数学（跨引擎位一致）

export const VISION_CFG = VISION;
const NAV_WALL = 2;
const EYE = (VISION as { inferred: { eyeHeight: number } }).inferred.eyeHeight;

export function sightRadius(u: Unit): number {
  const s = VISION.sight;
  if (u.kind === 'ward') return u.ai?.disabled ? 0 : (u.ai?.sight ?? 0);
  if (u.kind === 'minion') return u.sub === 'super' ? s.minionSuper : s.minion;
  if (u.kind === 'monster') return /horde/i.test(u.sub) || /horde/i.test(u.name) ? s.horde : s.monster;
  return (s as Record<string, number>)[u.kind] ?? s.champion;
}

/** 导航格 DDA：墙顶高于视线则挡住。终点格本身可以是墙（看到墙面）。 */
export function hasLos(nav: NavGrid, x0: number, z0: number, x1: number, z1: number): boolean {
  LX[0] = x0; LZ[0] = z0; LX[1] = x1; LZ[1] = z1; return losCore(nav, LX, LZ, 0, 1);
}
const LX = new Float64Array(2), LZ = new Float64Array(2);

/** round3 P1-7：hasLos(nav, a.x, a.z, b.x, b.z) 的对象传参版（逐运算相同） */
export function hasLosU(nav: NavGrid, a: { x: number; z: number }, b: { x: number; z: number }): boolean {
  LX[0] = a.x; LZ[0] = a.z; LX[1] = b.x; LZ[1] = b.z; return losCore(nav, LX, LZ, 0, 1);
}

/** round3 P1-7：LOS 核心，坐标从 Float64Array 按下标读（= hasLos(nav, X[a], Z[a], X[b], Z[b])，逐运算与旧 hasLos 一致：
 *  同样的近距直通判定、同样的采样数 n、地面高度与 NavGrid.height() 同运算、cellOf/idx 同公式）。
 *  整个函数里没有带浮点参数 / 返回值的调用，热循环里不装箱 HeapNumber。 */
function losCore(nav: NavGrid, X: Float64Array, Z: Float64Array, a: number, b: number): boolean {
  const x0 = X[a], z0 = Z[a], x1 = X[b], z1 = Z[b];
  const g = nav.h, W = g.width, Hh = g.height, cs = g.cellSize, mx = g.min[0], mz = g.min[2], F = nav.flags, Hs = nav.heights;
  const dx = x1 - x0, dz = z1 - z0, dist = Math.sqrt(dx * dx + dz * dz);
  if (dist < cs * 0.25) return true;
  const n = Math.max(1, Math.ceil(dist / (cs * 0.5)));
  let h0 = 0, h1 = 0;
  for (let q = 0; q < 2; q++) {
    const px = q ? x1 : x0, pz = q ? z1 : z0;
    const fx = (px - mx) / cs - 0.5, fz = (pz - mz) / cs - 0.5;
    const gx = Math.floor(fx), gz = Math.floor(fz); let s = 0, w = 0;
    for (let k = 0; k < 4; k++) {
      const ox = k & 1, oz = k >> 1; const cx = gx + ox, cz = gz + oz;
      if (cx < 0 || cz < 0 || cx >= W || cz >= Hh) continue; const i = cz * W + cx; if (F[i] & NAV_WALL) continue;
      const wt = (ox ? fx - gx : 1 - (fx - gx)) * (oz ? fz - gz : 1 - (fz - gz)) + 1e-4; s += Hs[i] * wt; w += wt;
    }
    if (q) h1 = (w ? s / w : 0) + EYE; else h0 = (w ? s / w : 0) + EYE;
  }
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const x = x0 + dx * t, z = z0 + dz * t;
    const cx = Math.floor((x - mx) / cs), cz = Math.floor((z - mz) / cs);
    if (cx < 0 || cz < 0 || cx >= W || cz >= Hh) return false;
    const idx = cz * W + cx;
    if (F[idx] & NAV_WALL) {
      if (Hs[idx] > h0 + (h1 - h0) * t) return false;
    }
  }
  return true;
}

/** round3 P1-7：与 NavGrid.height() 逐运算一致（同邻格顺序、同 +1e-4 权重、同除法），只是不走方法调用；数值不变 */
function groundH(nav: NavGrid, x: number, z: number): number {
  const g = nav.h, W = g.width, Hh = g.height, cs = g.cellSize, F = nav.flags, Hs = nav.heights;
  const fx = (x - g.min[0]) / cs - 0.5, fz = (z - g.min[2]) / cs - 0.5;
  const x0 = Math.floor(fx), z0 = Math.floor(fz); let s = 0, w = 0;
  for (let k = 0; k < 4; k++) {
    const dx = k & 1, dz = k >> 1; const cx = x0 + dx, cz = z0 + dz;
    if (cx < 0 || cz < 0 || cx >= W || cz >= Hh) continue; const i = cz * W + cx; if (F[i] & NAV_WALL) continue;
    const wt = (dx ? fx - x0 : 1 - (fx - x0)) * (dz ? fz - z0 : 1 - (fz - z0)) + 1e-4; s += Hs[i] * wt; w += wt;
  }
  return w ? s / w : 0;
}

const GS = new Float64Array(4);
/** groundH 的无装箱版：输入 S[0]=x、S[1]=z，输出 S[2]（逐运算与 groundH 一致） */
function groundHS(nav: NavGrid, S: Float64Array): void {
  const g = nav.h, W = g.width, Hh = g.height, cs = g.cellSize, F = nav.flags, Hs = nav.heights;
  const fx = (S[0] - g.min[0]) / cs - 0.5, fz = (S[1] - g.min[2]) / cs - 0.5;
  const x0 = Math.floor(fx), z0 = Math.floor(fz); let s = 0, w = 0;
  for (let k = 0; k < 4; k++) {
    const dx = k & 1, dz = k >> 1; const cx = x0 + dx, cz = z0 + dz;
    if (cx < 0 || cz < 0 || cx >= W || cz >= Hh) continue; const i = cz * W + cx; if (F[i] & NAV_WALL) continue;
    const wt = (dx ? fx - x0 : 1 - (fx - x0)) * (dz ? fz - z0 : 1 - (fz - z0)) + 1e-4; s += Hs[i] * wt; w += wt;
  }
  S[2] = w ? s / w : 0;
}

/** hasLos 的 DDA 主循环（round3 P1-7：内联 cellOf / idx，去掉每个采样点一个元组 + 展开的分配；采样点、比较式与旧实现逐运算一致） */
function losSteps(nav: NavGrid, x0: number, z0: number, dx: number, dz: number, n: number, h0: number, h1: number): boolean {
  const g = nav.h, W = g.width, Hh = g.height, cs = g.cellSize, mx = g.min[0], mz = g.min[2], F = nav.flags, Hs = nav.heights;
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const x = x0 + dx * t, z = z0 + dz * t;
    const cx = Math.floor((x - mx) / cs), cz = Math.floor((z - mz) / cs);
    if (cx < 0 || cz < 0 || cx >= W || cz >= Hh) return false;
    const idx = cz * W + cx;
    if (F[idx] & NAV_WALL) {
      if (Hs[idx] > h0 + (h1 - h0) * t) return false;
    }
  }
  return true;
}

/** round3 P1-7：原 updateVisionRift 里每队新建的 mark 闭包提到模块级；看视者自己的地面高度 h0 每次 mark 只算一次（旧实现每个雾格都重算，值相同）。
 *  雾格判定顺序、草丛判定、LOS 采样与旧实现逐运算一致，确定性哈希不变。 */
/** r3_rift_alloc：x / z / r 三个 double 实参改经模块级 Float64Array MF 传入（非内联调用会把 double 实参装箱）；运算与原来逐项相同 */
const MF = new Float64Array(3);
function markFog(w: VisionWorld, fog: Uint8Array, region: number, skipLos: boolean) {
  const x = MF[0], z = MF[1], r = MF[2];
  if (r <= 0) return;
  const nav = w.nav, ng = nav.h; const cs = ng.cellSize * 2;
  const cx = (x - ng.min[0]) / cs, cz = (z - ng.min[2]) / cs, rr = r / cs;
  const near = ng.cellSize * 0.25, half = ng.cellSize * 0.5; let h0 = 0, h0ok = false;
  for (let j = Math.max(0, Math.floor(cz - rr)); j <= Math.min(w.fogH - 1, Math.ceil(cz + rr)); j++) {
    for (let i = Math.max(0, Math.floor(cx - rr)); i <= Math.min(w.fogW - 1, Math.ceil(cx + rr)); i++) {
      const ax = i + 0.5 - cx, az = j + 0.5 - cz;
      if (ax * ax + az * az > rr * rr) continue;
      if (!skipLos) {
        const bi = (j * 2) * ng.width + i * 2;
        const b = bi >= 0 && bi < w.brushId.length ? w.brushId[bi] : -1;
        if (b >= 0 && b !== region) continue;
        const wx = ng.min[0] + (i + 0.5) * cs, wz = ng.min[2] + (j + 0.5) * cs;
        const dx = wx - x, dz = wz - z, dist = Math.sqrt(dx * dx + dz * dz);
        if (!(dist < near)) {
          const n = Math.max(1, Math.ceil(dist / half));
          if (!h0ok) { GS[0] = x; GS[1] = z; groundHS(nav, GS); h0 = GS[2] + EYE; h0ok = true; }
          GS[0] = wx; GS[1] = wz; groundHS(nav, GS); const h1 = GS[2] + EYE;
          // losSteps 内联（参数全是 double，非内联调用会装箱 6 个 HeapNumber）；采样点与比较式逐运算一致
          const gW = ng.width, gH = ng.height, mx = ng.min[0], mz = ng.min[2], F = nav.flags, Hs = nav.heights; let ok = true;
          for (let q = 1; q < n; q++) {
            const t = q / n; const px = x + dx * t, pz = z + dz * t;
            const qx = Math.floor((px - mx) / ng.cellSize), qz = Math.floor((pz - mz) / ng.cellSize);
            if (qx < 0 || qz < 0 || qx >= gW || qz >= gH) { ok = false; break; }
            const idx = qz * gW + qx;
            if (F[idx] & NAV_WALL) { if (Hs[idx] > h0 + (h1 - h0) * t) { ok = false; break; } }
          }
          if (!ok) continue;
        }
      }
      fog[j * w.fogW + i] = 255;
    }
  }
}

export interface VisionWorld {
  time: number;
  nav: NavGrid;
  units: Unit[];
  reveals: { team: Team; x: number; z: number; r: number; until: number }[];
  brushId: Int16Array;
  fogW: number; fogH: number;
  fog: Record<Team, Uint8Array>;
  brushAt(x: number, z: number): number;
  visionMs: number;
}


/** M5.4：控制守卫（范围内且有 LOS）或扫描透镜（范围内）让单位对 team 反隐 —— round3 P1-7 起在 updateVisionRift 里按队预收集真视源后逐单位判定（条件不变），见下方循环。 */

/** round3 P1-7：updateVisionRift 每次调用的坐标快照 / 真视源缓冲（单位在本函数里不移动，快照值 = 当场读 u.x / u.z；只为避免热循环里对多形单位的浮点字段反复做多态读取而装箱） */
const VB = { ign: new Uint8Array(256), X: new Float64Array(256), Z: new Float64Array(256), src: new Int32Array(256), sight: new Float64Array(256), tsI: new Int32Array(64), tsR: new Float64Array(64), tsLos: new Uint8Array(64) };
function vbEnsure(n: number) {
  if (VB.X.length < n) { const m = Math.max(n, VB.X.length * 2); VB.X = new Float64Array(m); VB.ign = new Uint8Array(m); VB.Z = new Float64Array(m); VB.src = new Int32Array(m); VB.sight = new Float64Array(m); }
}

/** 峡谷 updateVision：墙体 LOS + 同草丛可见 + config 半径。不改伤害。 */
export function updateVisionRift(w: VisionWorld) {
  const t0 = nowMs();
  for (let k0 = 0, U0 = w.units; k0 < U0.length; k0++) { const u = U0[k0]; u.inBrush = u.alive && !u.isStructure ? w.brushAt(u.x, u.z) : -1; }
  // round3 P1-7：坐标快照（本函数不移动单位）；src 用下标表；判定顺序 / 条件与旧实现逐条一致
  const U = w.units, NU = U.length; vbEnsure(NU); const X = VB.X, Z = VB.Z, SRC = VB.src, SIGHT = VB.sight;
  const IGN = VB.ign; for (let k = 0; k < NU; k++) { const u = U[k]; X[k] = u.x; Z[k] = u.z; IGN[k] = u.ai?.ignoreLos ? 1 : 0; }
  const T = w.time;
  for (let ti = 0; ti < 2; ti++) {
    const team = (ti ? 200 : 100) as Team;
    let ns = 0; for (let k = 0; k < NU; k++) { const u = U[k]; if (u.alive && u.team === team) { SRC[ns] = k; SIGHT[ns] = sightRadius(u); ns++; } }
    const fog = w.fog[team]; fog.fill(0);
    for (let j = 0; j < ns; j++) { const sk = SRC[j]; const u = U[sk]; MF[0] = u.x; MF[1] = u.z; MF[2] = SIGHT[j]; markFog(w, fog, u.inBrush, IGN[sk] !== 0); }
    for (let ri = 0, RV = w.reveals; ri < RV.length; ri++) { const r = RV[ri]; if (r.team === team && r.until > T) { MF[0] = r.x; MF[1] = r.z; MF[2] = r.r; markFog(w, fog, w.brushAt(r.x, r.z), false); } }
    // 真视源（控制守卫 / 扫描）：与 revealedByTrueSight 同条件，本队每次只收集一遍
    let nt = 0;
    for (let k = 0; k < NU; k++) { const s = U[k];
      if (!s.alive || s.team !== team) continue;
      if (s.kind === 'ward' && s.ai?.trueSight && !s.ai?.disabled) { const r = (s.ai.sight as number) || 0; if (r > 0) { if (nt >= VB.tsI.length) { VB.tsI = growI(VB.tsI); VB.tsR = growF(VB.tsR); VB.tsLos = growU(VB.tsLos); } VB.tsI[nt] = k; VB.tsR[nt] = r; VB.tsLos[nt] = 1; nt++; } }
      if (s.kind === 'champion') { const until = (s.ai?.oracleUntil as number) ?? 0, r = (s.ai?.oracleRadius as number) ?? 0; if (until > T && r > 0) { if (nt >= VB.tsI.length) { VB.tsI = growI(VB.tsI); VB.tsR = growF(VB.tsR); VB.tsLos = growU(VB.tsLos); } VB.tsI[nt] = k; VB.tsR[nt] = r; VB.tsLos[nt] = 0; nt++; } }
    }
    const TSI = VB.tsI, TSR = VB.tsR, TSL = VB.tsLos;
    for (let k = 0; k < NU; k++) { const u = U[k];
      if (u.team === team || u.isStructure) { u.visible[team] = true; continue; }
      if (!u.alive) { u.visible[team] = false; continue; }
      const ux = X[k], uz = Z[k], uB = u.inBrush, revealed = !(T > u.revealUntil);
      let vis = false;
      for (let j = 0; j < ns; j++) { const si = SRC[j]; const sg = SIGHT[j] + 1;
        // r3_rift_alloc：轴向粗筛——|Δx| 或 |Δz| > 视野半径 + 1 时 sqrt(Δx²+Δz²) 必 > 半径（浮点舍入误差远小于 1），与原来 d > SIGHT[j] 同判；NaN 比较为 false，照常落到下面的 sqrt，行为同原版。
        const ddx = X[si] - ux; if (ddx > sg || ddx < -sg) continue;
        const ddz = Z[si] - uz; if (ddz > sg || ddz < -sg) continue;
        const d = Math.sqrt(ddx * ddx + ddz * ddz); if (d > SIGHT[j]) continue;
        const s = U[si]; const skip = IGN[si] !== 0; // IGN：本次调用开头快照的 !!ai?.ignoreLos（本函数不改 ai）
        if (!skip && uB >= 0 && s.inBrush !== uB && !revealed) continue;
        if (!skip && !losCore(w.nav, X, Z, si, k)) continue;
        vis = true; break;
      }
      if (!vis) for (let ri = 0, RV = w.reveals; ri < RV.length; ri++) { const r = RV[ri]; if (r.team === team && r.until > T && dhypot(r.x - u.x, r.z - u.z) <= r.r && hasLosU(w.nav, r, u)) { vis = true; break; } }
      let trueSight = false;
      for (let j = 0; j < nt; j++) { const si = TSI[j]; const tdx = X[si] - ux, tdz = Z[si] - uz; if (Math.sqrt(tdx * tdx + tdz * tdz) <= TSR[j] && (!TSL[j] || losCore(w.nav, X, Z, si, k))) { trueSight = true; break; } }
      if (vis && u.stealthed && !revealed && !trueSight) vis = false; // 隐身：对敌方不可见；攻击显形 / 真眼 / 扫描可反隐
      if (!vis && trueSight) vis = true;
      u.visible[team] = vis;
    }
  }
  w.visionMs = nowMs() - t0;
}

export function fogAt(w: { nav: NavGrid; fogW: number; fogH: number; fog: Record<Team, Uint8Array> }, team: Team, x: number, z: number): number {
  const ng = w.nav.h; const cs = ng.cellSize * 2;
  const i = Math.floor((x - ng.min[0]) / cs), j = Math.floor((z - ng.min[2]) / cs);
  if (i < 0 || j < 0 || i >= w.fogW || j >= w.fogH) return 0;
  return w.fog[team][j * w.fogW + i];
}

function growI(a: Int32Array) { const b = new Int32Array(a.length * 2); b.set(a); return b; }
function growF(a: Float64Array) { const b = new Float64Array(a.length * 2); b.set(a); return b; }
function growU(a: Uint8Array) { const b = new Uint8Array(a.length * 2); b.set(a); return b; }

function nowMs() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }
export type { Kind };
