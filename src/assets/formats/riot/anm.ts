import { BinReader, elfHash } from '../common/reader';

/**
 * Riot .anm 三种格式：
 *  - r3d2canm（压缩，v1-3）：每个关节每个通道一串量化关键帧，Catmull-Rom 插值
 *  - r3d2anmd v4/v5（非压缩）：逐帧调色板下标
 *  - r3d2anmd v1-3（老版）：逐帧 quat + translation，关节按名字
 * 统一输出 AnmFile：按关节哈希给出采样函数；再由 bakeAnm() 烘成等间隔帧。
 */
export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];
export interface JointPose { t: Vec3; r: Quat; s: Vec3 }
export interface AnmFile {
  kind: 'compressed' | 'uncompressed-v4' | 'uncompressed-v5' | 'legacy';
  version: number;
  duration: number;
  fps: number;
  hashes: number[];
  sample(hashIndex: number, time: number): JointPose;
}

export function decompressQuat(v0: number, v1: number, v2: number): Quat {
  const bits = BigInt(v0) | (BigInt(v1) << 16n) | (BigInt(v2) << 32n);
  const maxIndex = Number((bits >> 45n) & 3n);
  const a = Number((bits >> 30n) & 0x7fffn), b = Number((bits >> 15n) & 0x7fffn), c = Number(bits & 0x7fffn);
  const S = Math.SQRT2, IS = 1 / Math.SQRT2;
  const fa = (a / 32767) * S - IS, fb = (b / 32767) * S - IS, fc = (c / 32767) * S - IS;
  const d = Math.sqrt(Math.max(0, 1 - (fa * fa + fb * fb + fc * fc)));
  switch (maxIndex) {
    case 0: return [d, fa, fb, fc];
    case 1: return [fa, d, fb, fc];
    case 2: return [fa, fb, d, fc];
    default: return [fa, fb, fc, d];
  }
}

function normQ(q: Quat): Quat { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; }
function lerp3(a: Vec3, b: Vec3, t: number): Vec3 { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
function nlerpQ(a: Quat, b: Quat, t: number): Quat {
  const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]; const s = d < 0 ? -1 : 1;
  return normQ([a[0] + (b[0] * s - a[0]) * t, a[1] + (b[1] * s - a[1]) * t, a[2] + (b[2] * s - a[2]) * t, a[3] + (b[3] * s - a[3]) * t]);
}

export function parseAnm(b: Uint8Array): AnmFile {
  const r = new BinReader(b);
  const magic = r.fixedStr(8); const version = r.u32();
  if (magic === 'r3d2canm') return parseCompressed(r, version);
  if (magic === 'r3d2anmd') {
    if (version === 5) return parseV5(r);
    if (version === 4) return parseV4(r);
    return parseLegacy(r, version);
  }
  throw new Error('anm: bad magic ' + magic);
}

// ---------- 压缩格式 ----------
interface Key<T> { t: number; v: T }
function catmullWeights(amount: number, easeIn: number, easeOut: number) {
  const m0 = ((2 - amount) * amount - 1) * (amount * easeIn);
  const m1 = ((2 - easeOut) * amount + (easeOut - 3)) * (amount * amount) + 1;
  const m2 = ((3 - easeIn * 2 + (easeIn - 2) * amount) * amount + easeIn) * amount;
  const m3 = (amount - 1) * amount * (amount * easeOut);
  return [m0, m1, m2, m3];
}
function sampleKeys<T extends number[]>(keys: Key<T>[], ct: number, parametrized: boolean, isQuat: boolean): T {
  const n = keys.length;
  if (n === 1 || ct <= keys[0].t) return keys[0].v;
  if (ct >= keys[n - 1].t) return keys[n - 1].v;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (keys[mid].t <= ct) lo = mid; else hi = mid; }
  const p0 = keys[Math.max(lo - 1, 0)], p1 = keys[lo], p2 = keys[hi], p3 = keys[Math.min(hi + 1, n - 1)];
  const td = p2.t - p1.t;
  const amount = (ct - p1.t) / (td + 1e-6);
  let ein = 0.5, eout = 0.5;
  if (parametrized) { ein = td / (p2.t - p0.t + 1e-6); eout = td / (p3.t - p1.t + 1e-6); }
  const [m0, m1, m2, m3] = catmullWeights(amount, ein, eout);
  const out = p1.v.map((_, i) => m0 * p0.v[i] + m1 * p1.v[i] + m2 * p2.v[i] + m3 * p3.v[i]) as T;
  return (isQuat ? normQ(out as unknown as Quat) : out) as T;
}

function parseCompressed(r: BinReader, version: number): AnmFile {
  if (version < 1 || version > 3) throw new Error('canm: version ' + version);
  r.u32(); r.u32(); const flags = r.u32();
  const jointCount = r.i32(), frameCount = r.i32(); r.i32(); // jumpCacheCount
  const duration = r.f32(), fps = r.f32();
  r.p += 24; // 3 个 ErrorMetric（margin, discontinuityThreshold）
  const tMin = r.vec3(), tMax = r.vec3(), sMin = r.vec3(), sMax = r.vec3();
  const framesOff = r.i32(); r.i32(); const hashOff = r.i32();
  const hashes: number[] = [];
  r.seek(hashOff + 12); for (let i = 0; i < jointCount; i++) hashes.push(r.u32());
  const rot: Key<Quat>[][] = hashes.map(() => []), tr: Key<Vec3>[][] = hashes.map(() => []), sc: Key<Vec3>[][] = hashes.map(() => []);
  const dq = (v: number, mn: number, mx: number) => mn + (mx - mn) * (v / 65535);
  r.seek(framesOff + 12);
  for (let i = 0; i < frameCount; i++) {
    const t = r.u16(), jt = r.u16(), a = r.u16(), bb = r.u16(), c = r.u16();
    const j = jt & 0x3fff, type = jt >> 14;
    if (j >= jointCount) throw new Error('canm: joint id out of range');
    if (type === 0) {
      let q = decompressQuat(a, bb, c); const prev = rot[j][rot[j].length - 1];
      if (prev && prev.v[0] * q[0] + prev.v[1] * q[1] + prev.v[2] * q[2] + prev.v[3] * q[3] < 0) q = [-q[0], -q[1], -q[2], -q[3]];
      rot[j].push({ t, v: q });
    } else if (type === 1) tr[j].push({ t, v: [dq(a, tMin[0], tMax[0]), dq(bb, tMin[1], tMax[1]), dq(c, tMin[2], tMax[2])] });
    else if (type === 2) sc[j].push({ t, v: [dq(a, sMin[0], sMax[0]), dq(bb, sMin[1], sMax[1]), dq(c, sMin[2], sMax[2])] });
  }
  for (const arr of [rot, tr, sc]) for (const k of arr) k.sort((x, y) => x.t - y.t);
  const param = (flags & 4) !== 0; // UseKeyframeParametrization
  return {
    kind: 'compressed', version, duration, fps, hashes,
    sample(j, time) {
      const ct = Math.max(0, Math.min(65535, (time / duration) * 65535));
      return {
        r: rot[j].length ? sampleKeys(rot[j], ct, param, true) : [0, 0, 0, 1],
        t: tr[j].length ? sampleKeys(tr[j], ct, param, false) : [0, 0, 0],
        s: sc[j].length ? sampleKeys(sc[j], ct, param, false) : [1, 1, 1],
      };
    },
  };
}

// ---------- 非压缩 ----------
function paletteSampler(kind: AnmFile['kind'], version: number, frameCount: number, frameDuration: number, hashes: number[],
  vec: Vec3[], quat: Quat[], frames: Uint16Array /* [frame][track][3] = t,s,r */): AnmFile {
  const nT = hashes.length; const duration = frameCount * frameDuration;
  return {
    kind, version, duration, fps: 1 / frameDuration, hashes,
    sample(j, time) {
      const f = Math.min(frameCount - 1, Math.max(0, Math.floor(time / frameDuration)));
      const f2 = Math.min(frameCount - 1, f + 1); const a = f2 === f ? 0 : (time - f * frameDuration) / frameDuration;
      const o1 = (f * nT + j) * 3, o2 = (f2 * nT + j) * 3;
      return { t: lerp3(vec[frames[o1]], vec[frames[o2]], a), s: lerp3(vec[frames[o1 + 1]], vec[frames[o2 + 1]], a), r: nlerpQ(quat[frames[o1 + 2]], quat[frames[o2 + 2]], a) };
    },
  };
}

function parseV5(r: BinReader): AnmFile {
  r.u32(); r.u32(); r.u32(); r.u32();
  const trackCount = r.i32(), frameCount = r.i32(), frameDuration = r.f32();
  const hashOff = r.i32(); r.i32(); r.i32(); const vecOff = r.i32(), quatOff = r.i32(), framesOff = r.i32();
  const hashes: number[] = []; r.seek(hashOff + 12); for (let i = 0; i < trackCount; i++) hashes.push(r.u32());
  const vec: Vec3[] = []; r.seek(vecOff + 12); for (let i = 0; i < (quatOff - vecOff) / 12; i++) vec.push(r.vec3());
  const quat: Quat[] = []; r.seek(quatOff + 12); for (let i = 0; i < Math.floor((hashOff - quatOff) / 6); i++) quat.push(normQ(decompressQuat(r.u16(), r.u16(), r.u16())));
  const frames = new Uint16Array(frameCount * trackCount * 3); r.seek(framesOff + 12);
  for (let i = 0; i < frames.length; i++) frames[i] = r.u16();
  return paletteSampler('uncompressed-v5', 5, frameCount, frameDuration, hashes, vec, quat, frames);
}

function parseV4(r: BinReader): AnmFile {
  r.u32(); r.u32(); r.u32(); r.u32();
  const trackCount = r.i32(), frameCount = r.i32(), frameDuration = r.f32();
  r.i32(); r.i32(); r.i32(); const vecOff = r.i32(), quatOff = r.i32(), framesOff = r.i32();
  const vec: Vec3[] = []; r.seek(vecOff + 12); for (let i = 0; i < (quatOff - vecOff) / 12; i++) vec.push(r.vec3());
  const quat: Quat[] = []; r.seek(quatOff + 12); for (let i = 0; i < (framesOff - quatOff) / 16; i++) quat.push(normQ(r.quat()));
  const hashIndex = new Map<number, number>(); const hashes: number[] = [];
  const frames = new Uint16Array(frameCount * trackCount * 3); r.seek(framesOff + 12);
  // v4 每帧每条轨道自带关节哈希；按首帧出现顺序建立轨道下标
  for (let f = 0; f < frameCount; f++) for (let k = 0; k < trackCount; k++) {
    const h = r.u32(); let j = hashIndex.get(h);
    if (j === undefined) { j = hashes.length; hashIndex.set(h, j); hashes.push(h); }
    const o = (f * trackCount + j) * 3; frames[o] = r.u16(); frames[o + 1] = r.u16(); frames[o + 2] = r.u16(); r.u16();
  }
  return paletteSampler('uncompressed-v4', 4, frameCount, frameDuration, hashes, vec, quat, frames);
}

function parseLegacy(r: BinReader, version: number): AnmFile {
  r.u32(); // skeletonId
  const trackCount = r.i32(), frameCount = r.i32(), fps = r.i32();
  const hashes: number[] = []; const vec: Vec3[] = [[1, 1, 1]]; const quat: Quat[] = [];
  const frames = new Uint16Array(frameCount * trackCount * 3);
  if (frameCount * trackCount + 1 > 65535) throw new Error('legacy anm too large for u16 palette');
  for (let i = 0; i < trackCount; i++) {
    const name = r.fixedStr(32); r.u32(); hashes.push(elfHash(name));
    for (let f = 0; f < frameCount; f++) {
      quat.push(normQ(r.quat())); vec.push(r.vec3());
      const o = (f * trackCount + i) * 3; frames[o] = vec.length - 1; frames[o + 1] = 0; frames[o + 2] = quat.length - 1;
    }
  }
  return paletteSampler('legacy', version, frameCount, 1 / fps, hashes, vec, quat, frames);
}

/** 烘成等间隔帧：data[(frame*joints + j)*10] = t(3) r(4) s(3) */
export interface BakedClip { fps: number; frameCount: number; duration: number; hashes: Uint32Array; data: Float32Array }
export function bakeAnm(a: AnmFile, fps = 30): BakedClip {
  const frameCount = Math.max(2, Math.round(a.duration * fps) + 1);
  const n = a.hashes.length; const data = new Float32Array(frameCount * n * 10);
  for (let f = 0; f < frameCount; f++) {
    const time = Math.min(a.duration, f / fps);
    for (let j = 0; j < n; j++) {
      const p = a.sample(j, time); const o = (f * n + j) * 10;
      data.set(p.t, o); data.set(p.r, o + 3); data.set(p.s, o + 7);
    }
  }
  return { fps, frameCount, duration: a.duration, hashes: Uint32Array.from(a.hashes), data };
}
