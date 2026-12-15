import { BinReader, elfHash } from '../common/reader';

/** Riot .skl（骨骼）。新版（magic 0x22FD4FC3）带局部 TRS 和逆绑定 TRS；老版 r3d2sklt 带全局 3x4 矩阵。 */
export interface SklJoint {
  name: string; hash: number; parent: number;
  t: [number, number, number]; r: [number, number, number, number]; s: [number, number, number];
  /** 逆绑定矩阵（列主序 4x4） */
  inverseBind: number[];
}
export interface SklFile { format: 'new' | 'legacy'; joints: SklJoint[]; influences: number[]; assetName: string }

export function trsToMat(t: number[], q: number[], s: number[]): number[] {
  const [x, y, z, w] = q; const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
  return [
    (1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0,
    (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0,
    (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
}

export function parseSkl(b: Uint8Array): SklFile {
  const r = new BinReader(b);
  r.u32();
  const magic = r.u32();
  if (magic === 0x22fd4fc3) return parseNew(r);
  r.seek(0);
  if (r.fixedStr(8) === 'r3d2sklt') return parseLegacy(r);
  throw new Error('skl: bad magic ' + magic.toString(16));
}

function parseNew(r: BinReader): SklFile {
  r.u32(); // version
  r.u16(); // flags
  const jointCount = r.u16(), infCount = r.u32();
  const jOff = r.i32(); r.i32(); const infOff = r.i32(); r.i32(); const assetNameOff = r.i32();
  const joints: SklJoint[] = [];
  for (let i = 0; i < jointCount; i++) {
    r.seek(jOff + i * 100);
    r.u16(); r.i16(); const parent = r.i16(); r.i16(); const hash = r.u32(); r.f32();
    const t = r.vec3(), s = r.vec3(), q = r.quat();
    const it = r.vec3(), is = r.vec3(), iq = r.quat();
    const no = r.p; const name = r.cstrAt(no + r.i32());
    joints.push({ name, hash, parent, t, r: q, s, inverseBind: trsToMat(it, iq, is) });
  }
  r.seek(infOff); const influences: number[] = [];
  for (let i = 0; i < infCount; i++) influences.push(r.u16());
  return { format: 'new', joints, influences, assetName: assetNameOff > 0 ? r.cstrAt(assetNameOff) : '' };
}

function parseLegacy(r: BinReader): SklFile {
  const version = r.u32(); r.u32(); // designerId
  const n = r.u32(); const joints: SklJoint[] = []; const globals: number[][] = [];
  for (let i = 0; i < n; i++) {
    const name = r.fixedStr(32); const parent = r.i32(); r.f32();
    const m = new Array(12).fill(0).map(() => r.f32()); // 3x4 行主序
    const g = [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, m[3], m[7], m[11], 1];
    globals.push(g);
    joints.push({ name, hash: elfHash(name), parent, t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1], inverseBind: invert(g) });
  }
  // 由全局矩阵求局部 TRS
  joints.forEach((j, i) => { const l = j.parent >= 0 ? mul(invert(globals[j.parent]), globals[i]) : globals[i]; const d = decompose(l); j.t = d.t; j.r = d.q; j.s = d.s; });
  let influences: number[] = [];
  if (version >= 2) { const ni = r.u32(); for (let i = 0; i < ni; i++) influences.push(r.u32()); }
  else influences = joints.map((_, i) => i);
  return { format: 'legacy', joints, influences, assetName: '' };
}

export function mul(a: number[], b: number[]) { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let rr = 0; rr < 4; rr++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + rr] * b[c * 4 + k]; o[c * 4 + rr] = s; } return o; }
export function invert(m: number[]) {
  const inv = new Array(16); const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
  const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06; det = det ? 1 / det : 0;
  inv[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det; inv[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det; inv[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det; inv[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  inv[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det; inv[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det; inv[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det; inv[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  inv[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det; inv[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det; inv[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det; inv[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  inv[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det; inv[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det; inv[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det; inv[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return inv;
}
export function decompose(m: number[]) {
  const sx = Math.hypot(m[0], m[1], m[2]), sy = Math.hypot(m[4], m[5], m[6]), sz = Math.hypot(m[8], m[9], m[10]);
  const r00 = m[0] / sx, r10 = m[1] / sx, r20 = m[2] / sx, r01 = m[4] / sy, r11 = m[5] / sy, r21 = m[6] / sy, r02 = m[8] / sz, r12 = m[9] / sz, r22 = m[10] / sz;
  const tr = r00 + r11 + r22; let x, y, z, w;
  if (tr > 0) { const s = 0.5 / Math.sqrt(tr + 1); w = 0.25 / s; x = (r21 - r12) * s; y = (r02 - r20) * s; z = (r10 - r01) * s; }
  else if (r00 > r11 && r00 > r22) { const s = 2 * Math.sqrt(1 + r00 - r11 - r22); w = (r21 - r12) / s; x = 0.25 * s; y = (r01 + r10) / s; z = (r02 + r20) / s; }
  else if (r11 > r22) { const s = 2 * Math.sqrt(1 + r11 - r00 - r22); w = (r02 - r20) / s; x = (r01 + r10) / s; y = 0.25 * s; z = (r12 + r21) / s; }
  else { const s = 2 * Math.sqrt(1 + r22 - r00 - r11); w = (r10 - r01) / s; x = (r02 + r20) / s; y = (r12 + r21) / s; z = 0.25 * s; }
  return { t: [m[12], m[13], m[14]] as [number, number, number], q: [x, y, z, w] as [number, number, number, number], s: [sx, sy, sz] as [number, number, number] };
}
