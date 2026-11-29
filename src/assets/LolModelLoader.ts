import * as THREE from 'three';
import pako from 'pako';
import { LOL_MODEL_CDN_BASES } from '../config/constants';

const MAGIC_LMESH = 604210091;
const MAGIC_LANIM = 604210092;

class BinaryReader {
  private view: DataView;
  public pos = 0;

  constructor(buffer: ArrayBuffer) {
    this.view = new DataView(buffer);
  }

  getUint8(): number {
    const v = this.view.getUint8(this.pos);
    this.pos += 1;
    return v;
  }

  getUint16(): number {
    const v = this.view.getUint16(this.pos, true);
    this.pos += 2;
    return v;
  }

  getUint32(): number {
    const v = this.view.getUint32(this.pos, true);
    this.pos += 4;
    return v;
  }

  getInt32(): number {
    const v = this.view.getInt32(this.pos, true);
    this.pos += 4;
    return v;
  }

  getFloat(): number {
    const v = this.view.getFloat32(this.pos, true);
    this.pos += 4;
    return v;
  }

  getString(): string {
    const len = this.getUint16();
    let out = '';
    for (let i = 0; i < len; i++) {
      out += String.fromCharCode(this.getUint8());
    }
    return out;
  }
}

interface LolBone {
  name: string;
  parent: number;
  baseMatrix: Float32Array;
  incrMatrix: Float32Array;
}

interface LolAnimFrame {
  pos: [number, number, number];
  rot: [number, number, number, number];
}

interface LolAnimBone {
  bone: string;
  frames: LolAnimFrame[];
}

export interface LolAnimationClip {
  name: string;
  fps: number;
  durationSec: number;
  bones: LolAnimBone[];
  lookup: Record<string, number>;
  motionMagnitude: number;
  maxFrames: number;
}

/** Row-major 4x4 SlimDX multiplication matching tengge1/lol-model-viewer exactly */
function mulSlimDX(out: Float32Array, l: Float32Array, r: Float32Array): void {
  const l0 = l[0], l1 = l[1], l2 = l[2], l3 = l[3];
  const l4 = l[4], l5 = l[5], l6 = l[6], l7 = l[7];
  const l8 = l[8], l9 = l[9], l10 = l[10], l11 = l[11];
  const l12 = l[12], l13 = l[13], l14 = l[14], l15 = l[15];

  const r0 = r[0], r1 = r[1], r2 = r[2], r3 = r[3];
  const r4 = r[4], r5 = r[5], r6 = r[6], r7 = r[7];
  const r8 = r[8], r9 = r[9], r10 = r[10], r11 = r[11];
  const r12 = r[12], r13 = r[13], r14 = r[14], r15 = r[15];

  out[0] = l0 * r0 + l1 * r4 + l2 * r8 + l3 * r12;
  out[1] = l0 * r1 + l1 * r5 + l2 * r9 + l3 * r13;
  out[2] = l0 * r2 + l1 * r6 + l2 * r10 + l3 * r14;
  out[3] = l0 * r3 + l1 * r7 + l2 * r11 + l3 * r15;

  out[4] = l4 * r0 + l5 * r4 + l6 * r8 + l7 * r12;
  out[5] = l4 * r1 + l5 * r5 + l6 * r9 + l7 * r13;
  out[6] = l4 * r2 + l5 * r6 + l6 * r10 + l7 * r14;
  out[7] = l4 * r3 + l5 * r7 + l6 * r11 + l7 * r15;

  out[8] = l8 * r0 + l9 * r4 + l10 * r8 + l11 * r12;
  out[9] = l8 * r1 + l9 * r5 + l10 * r9 + l11 * r13;
  out[10] = l8 * r2 + l9 * r6 + l10 * r10 + l11 * r14;
  out[11] = l8 * r3 + l9 * r7 + l10 * r11 + l11 * r15;

  out[12] = l12 * r0 + l13 * r4 + l14 * r8 + l15 * r12;
  out[13] = l12 * r1 + l13 * r5 + l14 * r9 + l15 * r13;
  out[14] = l12 * r2 + l13 * r6 + l14 * r10 + l15 * r14;
  out[15] = l12 * r3 + l13 * r7 + l14 * r11 + l15 * r15;
}

function transpose4(m: Float32Array): Float32Array {
  const t = new Float32Array(16);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      t[r * 4 + c] = m[c * 4 + r];
    }
  }
  return t;
}

function invert4(a: Float32Array): Float32Array {
  const out = new Float32Array(16);
  const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
  const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
  const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
  const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;

  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det) {
    out[0] = out[5] = out[10] = out[15] = 1;
    return out;
  }
  det = 1.0 / det;

  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return out;
}

function setRotationQuatSlimDX(out: Float32Array, qx: number, qy: number, qz: number, qw: number): void {
  const xx = qx * qx, yy = qy * qy, zz = qz * qz;
  const xy = qx * qy, zw = qz * qw, zx = qz * qx;
  const yw = qy * qw, yz = qy * qz, xw = qx * qw;

  out[0] = 1 - 2 * (yy + zz);
  out[1] = 2 * (xy + zw);
  out[2] = 2 * (zx - yw);
  out[3] = 0;

  out[4] = 2 * (xy - zw);
  out[5] = 1 - 2 * (zz + xx);
  out[6] = 2 * (yz + xw);
  out[7] = 0;

  out[8] = 2 * (zx + yw);
  out[9] = 2 * (yz - xw);
  out[10] = 1 - 2 * (yy + xx);
  out[11] = 0;

  out[12] = 0;
  out[13] = 0;
  out[14] = 0;
  out[15] = 1;
}

function slerpQuat(
  out: Float32Array,
  a: [number, number, number, number],
  b: [number, number, number, number],
  t: number,
): void {
  let ax = a[0], ay = a[1], az = a[2], aw = a[3];
  let bx = b[0], by = b[1], bz = b[2], bw = b[3];

  let cosom = ax * bx + ay * by + az * bz + aw * bw;
  if (cosom < 0) {
    cosom = -cosom;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }

  let s0: number;
  let s1: number;
  if (1.0 - cosom > 0.0001) {
    const omega = Math.acos(Math.min(1, cosom));
    const sinom = Math.sin(omega);
    s0 = Math.sin((1.0 - t) * omega) / sinom;
    s1 = Math.sin(t * omega) / sinom;
  } else {
    s0 = 1.0 - t;
    s1 = t;
  }

  out[0] = s0 * ax + s1 * bx;
  out[1] = s0 * ay + s1 * by;
  out[2] = s0 * az + s1 * bz;
  out[3] = s0 * aw + s1 * bw;
}

/**
 * GPU-accelerated skeletal skinning driver for parsed .lmesh + .lanim Three.js meshes.
 * Computes only ~40-60 bone matrices on CPU (<0.08ms) and uploads a tiny ~2KB RGBA Float
 * DataTexture to the GPU vertex shader (0 KB/frame vertex buffer re-upload!).
 */
export class LolSkeletalDriver {
  public readonly mesh: THREE.Mesh;
  public readonly clips: LolAnimationClip[];
  public readonly clipNames: string[];

  private readonly version: number;
  private readonly restPositions: Float32Array;
  private readonly restNormals: Float32Array;
  private readonly boneIndices: Uint8Array;
  private readonly boneWeights: Float32Array;
  private readonly numVerts: number;
  private readonly bones: LolBone[];
  private readonly boneLookup: Record<string, number>;
  private readonly transforms: Float32Array[];

  private readonly boneTexHeight: number;
  private readonly boneTexData: Float32Array<ArrayBuffer>;
  public readonly boneTex: THREE.DataTexture;

  // Scratch buffers
  private readonly rotMat = new Float32Array(16);
  private readonly transMat = new Float32Array(16);
  private readonly localMat = new Float32Array(16);
  private readonly scratchQuat = new Float32Array(4);
  private readonly identMat = new Float32Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1,
  ]);

  private currentClip: LolAnimationClip | null = null;
  private animTime = 0;
  private loop = true;
  private speed = 1;
  private finishedOneShot = false;
  private onComplete: (() => void) | null = null;

  constructor(params: {
    mesh: THREE.Mesh;
    version: number;
    restPositions: Float32Array;
    restNormals: Float32Array;
    boneIndices: Uint8Array;
    boneWeights: Float32Array;
    bones: LolBone[];
    boneLookup: Record<string, number>;
    clips: LolAnimationClip[];
  }) {
    this.mesh = params.mesh;
    this.version = params.version;
    this.restPositions = params.restPositions;
    this.restNormals = params.restNormals;
    this.boneIndices = params.boneIndices;
    this.boneWeights = params.boneWeights;
    this.numVerts = params.restPositions.length / 3;
    this.bones = params.bones;
    this.boneLookup = params.boneLookup;
    this.clips = params.clips;
    this.clipNames = params.clips.map((c) => c.name);
    this.transforms = params.bones.map(() => new Float32Array(16));

    // +1 extra row at index boneCount stores the identity matrix for out-of-range/static fallback
    this.boneTexHeight = Math.max(2, params.bones.length + 1);
    this.boneTexData = new Float32Array(this.boneTexHeight * 16);
    for (let i = 0; i < this.boneTexHeight; i++) {
      this.boneTexData.set(this.identMat, i * 16);
    }
    this.boneTex = new THREE.DataTexture(
      this.boneTexData,
      4,
      this.boneTexHeight,
      THREE.RGBAFormat,
      THREE.FloatType,
    );
    this.boneTex.minFilter = THREE.NearestFilter;
    this.boneTex.magFilter = THREE.NearestFilter;
    this.boneTex.wrapS = THREE.ClampToEdgeWrapping;
    this.boneTex.wrapT = THREE.ClampToEdgeWrapping;
    this.boneTex.generateMipmaps = false;
    this.boneTex.flipY = false;
    this.boneTex.needsUpdate = true;

    this.transMat[0] = 1;
    this.transMat[5] = 1;
    this.transMat[10] = 1;
    this.transMat[15] = 1;
  }

  public getBoneTexHeight(): number {
    return this.boneTexHeight;
  }

  public getBoneCount(): number {
    return this.bones.length;
  }

  public getCurrentClipName(): string | null {
    return this.currentClip?.name ?? null;
  }

  public getAnimTime(): number {
    return this.animTime;
  }

  public isFinished(): boolean {
    return !this.loop && this.finishedOneShot;
  }

  public getClipMotion(clipName: string): number {
    const c = this.clips.find((x) => x.name === clipName);
    return c?.motionMagnitude ?? 0;
  }

  public getClipDuration(clipName?: string): number {
    const c = clipName ? this.clips.find((x) => x.name === clipName) : this.currentClip;
    return c?.durationSec ?? 0;
  }

  public hasClip(clipName: string): boolean {
    return this.clips.some((c) => c.name === clipName);
  }

  /** Lightweight deterministic checksum of active bone matrices (used to verify live GPU skeletal motion). */
  public getBoneMatrixChecksum(): number {
    let acc = 0;
    const d = this.boneTexData;
    const n = Math.min(d.length, this.bones.length * 16);
    for (let i = 0; i < n; i += 4) {
      acc += d[i] * 1.37 + d[i + 1] * 2.11 + d[i + 2] * 0.73;
    }
    return Number(acc.toFixed(4));
  }

  public playClip(clipName: string, loop = true, speed = 1, onComplete?: () => void): boolean {
    const clip = this.clips.find((c) => c.name === clipName);
    if (!clip) return false;
    if (this.currentClip === clip && loop && this.loop) {
      this.speed = speed;
      return true;
    }
    this.currentClip = clip;
    this.animTime = 0;
    this.loop = loop;
    this.speed = speed;
    this.finishedOneShot = false;
    this.onComplete = onComplete ?? null;
    this.evaluatePose();
    return true;
  }

  public update(dt: number): void {
    const clip = this.currentClip;
    if (!clip || this.bones.length === 0) return;

    if (!this.loop && this.finishedOneShot) {
      return;
    }

    this.animTime += dt * this.speed;
    if (clip.durationSec > 0 && this.animTime >= clip.durationSec) {
      if (this.loop) {
        this.animTime = this.animTime % clip.durationSec;
      } else {
        this.animTime = clip.durationSec;
        this.finishedOneShot = true;
        this.evaluatePose();
        const cb = this.onComplete;
        this.onComplete = null;
        cb?.();
        return;
      }
    }

    this.evaluatePose();
  }

  public evaluatePose(): void {
    const clip = this.currentClip;
    if (!clip || this.bones.length === 0) return;

    const fps = clip.fps > 1 ? clip.fps : 30;
    const rawFrame = this.animTime * fps;
    const frame = Math.floor(rawFrame);
    const frac = rawFrame - frame;

    const bones = this.bones;
    const transforms = this.transforms;

    if (this.version >= 1) {
      for (let i = 0; i < bones.length; i++) {
        const b = bones[i];
        const animBoneIdx = clip.lookup[b.name];
        if (animBoneIdx !== undefined) {
          this.evalAnimBone(clip.bones[animBoneIdx], i, b.parent, frame, frac);
        } else if (b.parent !== -1 && b.parent < bones.length) {
          mulSlimDX(transforms[i], b.incrMatrix, transforms[b.parent]);
        } else {
          transforms[i].set(b.incrMatrix);
        }
      }
    } else {
      for (let i = 0; i < bones.length; i++) {
        transforms[i].set(this.identMat);
      }
      for (let i = 0; i < clip.bones.length; i++) {
        const ab = clip.bones[i];
        const boneId = this.boneLookup[ab.bone];
        if (boneId !== undefined) {
          this.evalAnimBone(ab, boneId, bones[boneId].parent, frame, frac);
        }
      }
    }

    const useIdentity = clip.fps <= 1;
    const boneData = this.boneTexData;
    for (let i = 0; i < bones.length; i++) {
      mulSlimDX(transforms[i], bones[i].baseMatrix, transforms[i]);
      boneData.set(useIdentity ? this.identMat : transforms[i], i * 16);
    }
    boneData.set(this.identMat, bones.length * 16);
    this.boneTex.needsUpdate = true;
  }

  /** Computes posed Y bounds once on model load for exact grounding & height scaling. */
  public computePoseBoundsY(): { minY: number; maxY: number } {
    const srcPos = this.restPositions;
    const bIdx = this.boneIndices;
    const bW = this.boneWeights;
    const transforms = this.transforms;
    const useIdentity = !this.currentClip || this.currentClip.fps <= 1;
    const boneCount = transforms.length;

    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < this.numVerts; i++) {
      const p3 = i * 3;
      const b4 = i * 4;
      const vx = srcPos[p3];
      const vy = srcPos[p3 + 1];
      const vz = srcPos[p3 + 2];
      let oy = 0;
      let wSum = 0;
      for (let j = 0; j < 4; j++) {
        const w = bW[b4 + j];
        if (w <= 0) continue;
        wSum += w;
        const bi = bIdx[b4 + j];
        const m = useIdentity || bi >= boneCount ? this.identMat : transforms[bi];
        oy += (vx * m[1] + vy * m[5] + vz * m[9] + m[13]) * w;
      }
      if (wSum < 0.0001) oy = vy;
      if (oy < -250 || !Number.isFinite(oy)) continue;
      if (oy < minY) minY = oy;
      if (oy > maxY) maxY = oy;
    }
    return { minY, maxY };
  }

  /**
   * One-shot CPU bake of the current skeletal pose into a standalone static BufferGeometry
   * (used by Zed's Living Shadow W/R clone so it captures Zed's live pose with zero per-frame skinning).
   */
  public bakeCurrentPoseGeometry(): THREE.BufferGeometry {
    const dstPos = new Float32Array(this.numVerts * 3);
    const dstNorm = new Float32Array(this.numVerts * 3);
    const srcPos = this.restPositions;
    const srcNorm = this.restNormals;
    const bIdx = this.boneIndices;
    const bW = this.boneWeights;
    const transforms = this.transforms;
    const useIdentity = !this.currentClip || this.currentClip.fps <= 1;
    const boneCount = transforms.length;

    for (let i = 0; i < this.numVerts; i++) {
      const p3 = i * 3;
      const b4 = i * 4;
      const vx = srcPos[p3];
      const vy = srcPos[p3 + 1];
      const vz = srcPos[p3 + 2];
      const nx = srcNorm[p3];
      const ny = srcNorm[p3 + 1];
      const nz = srcNorm[p3 + 2];

      let ox = 0, oy = 0, oz = 0;
      let onx = 0, ony = 0, onz = 0;
      let wSum = 0;
      for (let j = 0; j < 4; j++) {
        const w = bW[b4 + j];
        if (w <= 0) continue;
        wSum += w;
        const bi = bIdx[b4 + j];
        const m = useIdentity || bi >= boneCount ? this.identMat : transforms[bi];
        ox += (vx * m[0] + vy * m[4] + vz * m[8] + m[12]) * w;
        oy += (vx * m[1] + vy * m[5] + vz * m[9] + m[13]) * w;
        oz += (vx * m[2] + vy * m[6] + vz * m[10] + m[14]) * w;
        onx += (nx * m[0] + ny * m[4] + nz * m[8]) * w;
        ony += (nx * m[1] + ny * m[5] + nz * m[9]) * w;
        onz += (nx * m[2] + ny * m[6] + nz * m[10]) * w;
      }
      if (wSum < 0.0001) {
        ox = vx; oy = vy; oz = vz;
        onx = nx; ony = ny; onz = nz;
      }
      dstPos[p3] = -ox;
      dstPos[p3 + 1] = oy;
      dstPos[p3 + 2] = oz;
      dstNorm[p3] = -onx;
      dstNorm[p3 + 1] = ony;
      dstNorm[p3 + 2] = onz;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(dstPos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(dstNorm, 3));
    const idx = this.mesh.geometry.getIndex();
    if (idx) geo.setIndex(idx.clone());
    geo.userData = { shared: false };
    return geo;
  }

  public dispose(): void {
    this.boneTex.dispose();
    if (this.mesh.customDepthMaterial) {
      this.mesh.customDepthMaterial.dispose();
      this.mesh.customDepthMaterial = undefined;
    }
  }

  private evalAnimBone(
    ab: LolAnimBone,
    boneId: number,
    parent: number,
    frame: number,
    frac: number,
  ): void {
    const len = ab.frames.length;
    if (len === 0) return;

    let idx0: number;
    let idx1: number;
    let f: number;
    if (this.loop) {
      idx0 = ((frame % len) + len) % len;
      idx1 = (idx0 + 1) % len;
      f = frac;
    } else {
      idx0 = Math.min(Math.max(0, frame), len - 1);
      idx1 = Math.min(idx0 + 1, len - 1);
      f = idx0 === idx1 ? 0 : frac;
    }
    const f0 = ab.frames[idx0];
    const f1 = ab.frames[idx1];

    const px = f0.pos[0] + (f1.pos[0] - f0.pos[0]) * f;
    const py = f0.pos[1] + (f1.pos[1] - f0.pos[1]) * f;
    const pz = f0.pos[2] + (f1.pos[2] - f0.pos[2]) * f;

    slerpQuat(this.scratchQuat, f0.rot, f1.rot, f);
    setRotationQuatSlimDX(
      this.rotMat,
      this.scratchQuat[0],
      this.scratchQuat[1],
      this.scratchQuat[2],
      this.scratchQuat[3],
    );

    this.transMat[12] = px;
    this.transMat[13] = py;
    this.transMat[14] = pz;

    mulSlimDX(this.localMat, this.rotMat, this.transMat);
    if (parent !== -1 && parent < this.transforms.length) {
      mulSlimDX(this.transforms[boneId], this.localMat, this.transforms[parent]);
    } else {
      this.transforms[boneId].set(this.localMat);
    }
  }
}

export interface LoadedLolModelResult {
  root: THREE.Group;
  driver: LolSkeletalDriver;
  sourceBase: string;
}

async function fetchBinaryWithTimeout(url: string, timeoutMs: number): Promise<ArrayBuffer | null> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(url, { signal: controller.signal });
    window.clearTimeout(timer);
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') ?? '';
    if (ct.includes('text/html')) return null;
    return await res.arrayBuffer();
  } catch {
    return null;
  }
}

function loadTextureSafe(url: string): Promise<THREE.Texture | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => {
      img.onload = null;
      img.onerror = null;
      resolve(null);
    }, 6500);
    img.onload = () => {
      window.clearTimeout(timer);
      const tex = new THREE.Texture(img);
      tex.flipY = false;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      resolve(tex);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

function parseLanim(buffer: ArrayBuffer): LolAnimationClip[] {
  let r = new BinaryReader(buffer);
  const magic = r.getUint32();
  if (magic !== MAGIC_LANIM) return [];
  const version = r.getUint32();
  if (version >= 2) {
    const compressed = new Uint8Array(buffer, r.pos);
    const inflated = pako.inflate(compressed);
    r = new BinaryReader(inflated.buffer.slice(inflated.byteOffset, inflated.byteOffset + inflated.byteLength));
  }

  const numAnims = r.getUint32();
  const clips: LolAnimationClip[] = [];
  for (let a = 0; a < numAnims; a++) {
    const name = r.getString().toLowerCase();
    const fps = r.getInt32();
    const numBones = r.getUint32();
    const bones: LolAnimBone[] = [];
    const lookup: Record<string, number> = {};
    let maxFrames = 0;
    let maxRotRad = 0;
    let maxPosDelta = 0;

    for (let b = 0; b < numBones; b++) {
      const numFrames = r.getUint32();
      if (numFrames > maxFrames) maxFrames = numFrames;
      const bone = r.getString().toLowerCase();
      r.getUint32(); // flags
      const frames: LolAnimFrame[] = new Array(numFrames);
      for (let f = 0; f < numFrames; f++) {
        const pos: [number, number, number] = [r.getFloat(), r.getFloat(), r.getFloat()];
        const rot: [number, number, number, number] = [
          r.getFloat(),
          r.getFloat(),
          r.getFloat(),
          r.getFloat(),
        ];
        if (version >= 3) {
          r.getFloat();
          r.getFloat();
          r.getFloat();
        }
        frames[f] = { pos, rot };
      }
      if (numFrames >= 2) {
        const p0 = frames[0].pos;
        const r0 = frames[0].rot;
        for (let f = 1; f < numFrames; f++) {
          const rf = frames[f].rot;
          const dot = Math.min(1, Math.abs(r0[0] * rf[0] + r0[1] * rf[1] + r0[2] * rf[2] + r0[3] * rf[3]));
          const ang = 2 * Math.acos(dot);
          if (ang > maxRotRad) maxRotRad = ang;
          const pf = frames[f].pos;
          const dp = Math.hypot(pf[0] - p0[0], pf[1] - p0[1], pf[2] - p0[2]);
          if (dp > maxPosDelta) maxPosDelta = dp;
        }
      }
      lookup[bone] = b;
      bones.push({ bone, frames });
    }

    const motionMagnitude = maxRotRad + Math.min(10, maxPosDelta) * 0.02;
    const frameSpan = maxFrames > 0 ? maxFrames : (bones[0]?.frames.length ?? 1);
    const durationSec = numBones === 0 || fps <= 1 ? 1.0 : Math.max(0.1, frameSpan / fps);
    clips.push({ name, fps, durationSec, bones, lookup, motionMagnitude, maxFrames });
  }
  return clips;
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

function buildFromParsedBuffers(
  meshBuf: ArrayBuffer,
  animBuf: ArrayBuffer | null,
  tex: THREE.Texture | null,
  targetHeight: number,
  yawOffset: number,
  sourceBase: string,
): LoadedLolModelResult | null {
  const r = new BinaryReader(meshBuf);
  const magic = r.getUint32();
  if (magic !== MAGIC_LMESH) return null;

  const version = r.getUint32();
  r.getString(); // animFile
  r.getString(); // textureFile

  const numMeshes = r.getUint32();
  for (let i = 0; i < numMeshes; i++) {
    r.getString();
    r.getUint32();
    r.getUint32();
    r.getUint32();
    r.getUint32();
  }

  const numVerts = r.getUint32();
  const restPositions = new Float32Array(numVerts * 3);
  const restNormals = new Float32Array(numVerts * 3);
  const uvs = new Float32Array(numVerts * 2);
  const boneIndices = new Uint8Array(numVerts * 4);
  const boneWeights = new Float32Array(numVerts * 4);

  for (let i = 0; i < numVerts; i++) {
    const p3 = i * 3;
    const u2 = i * 2;
    const b4 = i * 4;
    restPositions[p3] = r.getFloat();
    restPositions[p3 + 1] = r.getFloat();
    restPositions[p3 + 2] = r.getFloat();
    restNormals[p3] = r.getFloat();
    restNormals[p3 + 1] = r.getFloat();
    restNormals[p3 + 2] = r.getFloat();
    uvs[u2] = r.getFloat();
    uvs[u2 + 1] = r.getFloat();
    for (let j = 0; j < 4; j++) boneIndices[b4 + j] = r.getUint8();
    for (let j = 0; j < 4; j++) boneWeights[b4 + j] = r.getFloat();
  }

  const numIndices = r.getUint32();
  const indices = new Uint16Array(numIndices);
  for (let i = 0; i < numIndices; i++) indices[i] = r.getUint16();
  for (let i = 0; i + 2 < numIndices; i += 3) {
    const tmp = indices[i + 1];
    indices[i + 1] = indices[i + 2];
    indices[i + 2] = tmp;
  }

  const numBones = r.getUint32();
  const bones: LolBone[] = [];
  const boneLookup: Record<string, number> = {};
  for (let i = 0; i < numBones; i++) {
    let name = r.getString().toLowerCase();
    const parent = r.getInt32();
    r.getFloat();
    const rawOrig = new Float32Array(16);
    for (let k = 0; k < 16; k++) rawOrig[k] = r.getFloat();

    const baseMatrix = invert4(transpose4(rawOrig));
    let incrMatrix: Float32Array;
    if (version >= 2) {
      const rawIncr = new Float32Array(16);
      for (let k = 0; k < 16; k++) rawIncr[k] = r.getFloat();
      incrMatrix = transpose4(rawIncr);
    } else {
      incrMatrix = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    }
    if (boneLookup[name] !== undefined) name = `${name}2`;
    boneLookup[name] = i;
    bones.push({ name, parent, baseMatrix, incrMatrix });
  }

  const clips = animBuf ? parseLanim(animBuf) : [];

  // Static GPU vertex attributes: uploaded ONCE on load (0 KB/frame vertex re-upload!)
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(restPositions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(restNormals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('aLolSkinIndex', new THREE.BufferAttribute(new Float32Array(boneIndices), 4));
  geometry.setAttribute('aLolSkinWeight', new THREE.BufferAttribute(boneWeights, 4));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));

  const matParams: THREE.MeshStandardMaterialParameters = {
    color: tex ? 0xffffff : 0x93c5fd,
    roughness: 0.62,
    metalness: 0.18,
    side: THREE.DoubleSide,
  };
  if (tex) matParams.map = tex;
  const material = new THREE.MeshStandardMaterial(matParams);

  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  const driver = new LolSkeletalDriver({
    mesh,
    version,
    restPositions,
    restNormals,
    boneIndices,
    boneWeights,
    bones,
    boneLookup,
    clips,
  });
  mesh.userData.lolDriver = driver;

  // Inject GPU hardware skinning + Wild Rift PBR Fresnel Rim Light into MeshStandardMaterial & customDepthMaterial
  const boneTexHeight = driver.getBoneTexHeight();
  const boneMaxIdx = driver.getBoneCount();
  const skinUniforms = {
    uLolBoneTex: { value: driver.boneTex },
    uLolBoneTexHeight: { value: boneTexHeight },
    uLolBoneMaxIdx: { value: boneMaxIdx },
  };
  const skinHeaderGlsl = `
    attribute vec4 aLolSkinIndex;
    attribute vec4 aLolSkinWeight;
    uniform sampler2D uLolBoneTex;
    uniform float uLolBoneTexHeight;
    uniform float uLolBoneMaxIdx;
    mat4 getLolBoneMatrix(float idx) {
      float ci = clamp(idx, 0.0, uLolBoneMaxIdx);
      float v = (ci + 0.5) / uLolBoneTexHeight;
      vec4 c0 = texture2D(uLolBoneTex, vec2(0.125, v));
      vec4 c1 = texture2D(uLolBoneTex, vec2(0.375, v));
      vec4 c2 = texture2D(uLolBoneTex, vec2(0.625, v));
      vec4 c3 = texture2D(uLolBoneTex, vec2(0.875, v));
      return mat4(c0, c1, c2, c3);
    }
  `;
  const skinNormalGlsl = `
    vec3 lolRestNorm = vec3(normal);
    vec3 lolSkinnedNorm = vec3(0.0);
    float lolNW = aLolSkinWeight.x + aLolSkinWeight.y + aLolSkinWeight.z + aLolSkinWeight.w;
    if (lolNW > 0.0001) {
      if (aLolSkinWeight.x > 0.0) lolSkinnedNorm += (mat3(getLolBoneMatrix(aLolSkinIndex.x)) * lolRestNorm) * aLolSkinWeight.x;
      if (aLolSkinWeight.y > 0.0) lolSkinnedNorm += (mat3(getLolBoneMatrix(aLolSkinIndex.y)) * lolRestNorm) * aLolSkinWeight.y;
      if (aLolSkinWeight.z > 0.0) lolSkinnedNorm += (mat3(getLolBoneMatrix(aLolSkinIndex.z)) * lolRestNorm) * aLolSkinWeight.z;
      if (aLolSkinWeight.w > 0.0) lolSkinnedNorm += (mat3(getLolBoneMatrix(aLolSkinIndex.w)) * lolRestNorm) * aLolSkinWeight.w;
    } else {
      lolSkinnedNorm = lolRestNorm;
    }
    vec3 objectNormal = vec3(-lolSkinnedNorm.x, lolSkinnedNorm.y, lolSkinnedNorm.z);
  `;
  const skinVertexGlsl = `
    vec4 lolRestPos = vec4(position, 1.0);
    vec3 lolSkinnedPos = vec3(0.0);
    float lolPW = aLolSkinWeight.x + aLolSkinWeight.y + aLolSkinWeight.z + aLolSkinWeight.w;
    if (lolPW > 0.0001) {
      if (aLolSkinWeight.x > 0.0) lolSkinnedPos += (getLolBoneMatrix(aLolSkinIndex.x) * lolRestPos).xyz * aLolSkinWeight.x;
      if (aLolSkinWeight.y > 0.0) lolSkinnedPos += (getLolBoneMatrix(aLolSkinIndex.y) * lolRestPos).xyz * aLolSkinWeight.y;
      if (aLolSkinWeight.z > 0.0) lolSkinnedPos += (getLolBoneMatrix(aLolSkinIndex.z) * lolRestPos).xyz * aLolSkinWeight.z;
      if (aLolSkinWeight.w > 0.0) lolSkinnedPos += (getLolBoneMatrix(aLolSkinIndex.w) * lolRestPos).xyz * aLolSkinWeight.w;
    } else {
      lolSkinnedPos = position;
    }
    vec3 transformed = vec3(-lolSkinnedPos.x, lolSkinnedPos.y, lolSkinnedPos.z);
  `;

  // Wild Rift silhouette Fresnel rim light + subtle armor specular pop in fragment shader
  const wrRimFragGlsl = `
    {
      vec3 wrN = normalize(normal);
      vec3 wrV = normalize(vViewPosition);
      float wrFresnel = pow(1.0 - clamp(abs(dot(wrN, wrV)), 0.0, 1.0), 2.75);
      float wrTopMask = clamp(wrN.y * 0.45 + 0.65, 0.25, 1.0);
      float wrLuma = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
      vec3 wrRimTint = mix(vec3(0.72, 0.86, 1.0), vec3(1.0, 0.94, 0.80), clamp(wrLuma * 1.4, 0.0, 1.0));
      gl_FragColor.rgb += wrRimTint * wrFresnel * wrTopMask * 0.24;
    }
    #include <dithering_fragment>
  `;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uLolBoneTex = skinUniforms.uLolBoneTex;
    shader.uniforms.uLolBoneTexHeight = skinUniforms.uLolBoneTexHeight;
    shader.uniforms.uLolBoneMaxIdx = skinUniforms.uLolBoneMaxIdx;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${skinHeaderGlsl}`)
      .replace('#include <beginnormal_vertex>', skinNormalGlsl)
      .replace('#include <begin_vertex>', skinVertexGlsl);
    shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>', wrRimFragGlsl);
  };
  material.customProgramCacheKey = () => 'lol_gpu_skinning_wr_rim_v2';

  const depthMat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    side: THREE.DoubleSide,
  });
  depthMat.onBeforeCompile = (shader) => {
    shader.uniforms.uLolBoneTex = skinUniforms.uLolBoneTex;
    shader.uniforms.uLolBoneTexHeight = skinUniforms.uLolBoneTexHeight;
    shader.uniforms.uLolBoneMaxIdx = skinUniforms.uLolBoneMaxIdx;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${skinHeaderGlsl}`)
      .replace('#include <begin_vertex>', skinVertexGlsl);
  };
  depthMat.customProgramCacheKey = () => 'lol_gpu_skinning_depth_v1';
  mesh.customDepthMaterial = depthMat;

  const nonStaticClips = clips.filter((c) => c.motionMagnitude >= 0.05);
  const idlePool = nonStaticClips.length > 0 ? nonStaticClips : clips;
  const idleClip =
    idlePool.find((c) => c.name === 'idle1') ??
    idlePool.find((c) => c.name === 'idle2') ??
    idlePool.find((c) => c.name.includes('idle')) ??
    idlePool[0];
  if (idleClip) {
    driver.playClip(idleClip.name, true, 1);
  }

  const { minY, maxY } = driver.computePoseBoundsY();
  const rawHeight = maxY > minY && Number.isFinite(maxY - minY) ? maxY - minY : 180;
  const scale = (targetHeight * 1.28) / Math.max(rawHeight, 1);

  const root = new THREE.Group();
  const inner = new THREE.Group();
  inner.add(mesh);
  inner.scale.setScalar(scale);
  inner.position.y = -minY * scale;
  inner.rotation.y = yawOffset;
  root.add(inner);

  return { root, driver, sourceBase };
}

/**
 * Loads an official League champion 3D mesh, texture, and skeletal animations in
 * tengge1/lol-model-viewer's .lmesh / .lanim format directly into a Three.js Group.
 * Supports optional official Riot alternate skin texture override (`overrideTextureUrl`).
 */
export async function loadLolModelFromSources(
  championKey: number,
  skinIndex: number,
  targetHeight: number,
  yawOffset = 0,
  onProgress?: (label: string) => void,
  overrideTextureUrl?: string,
): Promise<LoadedLolModelResult | null> {
  const stem = `${championKey}_${skinIndex}`;

  // Fast path: standalone single-file inline embedded official 3D champion models (CSP-proof!)
  const inlineBag = (
    window as unknown as {
      __INLINE_ASSETS__?: {
        lolModels?: Record<string, { lmeshGzB64: string; lanimB64: string; texDataUrl: string }>;
      };
    }
  ).__INLINE_ASSETS__;
  const embedded = inlineBag?.lolModels?.[stem];
  if (embedded) {
    onProgress?.(`解码内联原版 3D 骨骼模型 (${stem})...`);
    const gzBytes = new Uint8Array(base64ToArrayBuffer(embedded.lmeshGzB64));
    const meshU8 = pako.inflate(gzBytes);
    const meshBuf = meshU8.buffer.slice(meshU8.byteOffset, meshU8.byteOffset + meshU8.byteLength);
    const animBuf = embedded.lanimB64 ? base64ToArrayBuffer(embedded.lanimB64) : null;
    const tex =
      (overrideTextureUrl ? await loadTextureSafe(overrideTextureUrl) : null) ??
      (embedded.texDataUrl ? await loadTextureSafe(embedded.texDataUrl) : null);
    return buildFromParsedBuffers(meshBuf, animBuf, tex, targetHeight, yawOffset, 'inline://lol_models/');
  }

  for (const base of LOL_MODEL_CDN_BASES) {
    const timeoutMs = base.startsWith('./') ? 12000 : 14000;
    onProgress?.(`尝试加载原版模型 (${stem})...`);
    const meshBuf = await fetchBinaryWithTimeout(`${base}models/${stem}.lmesh`, timeoutMs);
    if (!meshBuf || meshBuf.byteLength < 16) continue;

    const hdr = new BinaryReader(meshBuf);
    if (hdr.getUint32() !== MAGIC_LMESH) continue;
    hdr.getUint32(); // version
    const animFile = hdr.getString();
    const textureFile = hdr.getString();

    onProgress?.(`加载骨骼动画与皮肤贴图 (${stem})...`);
    const [overrideTex, baseTex, animBuf] = await Promise.all([
      overrideTextureUrl ? loadTextureSafe(overrideTextureUrl) : Promise.resolve(null),
      textureFile && !overrideTextureUrl
        ? loadTextureSafe(`${base}textures/${championKey}/${textureFile}.png`)
        : Promise.resolve(null),
      animFile
        ? fetchBinaryWithTimeout(`${base}models/${animFile}.lanim`, base.startsWith('./') ? 18000 : 20000)
        : Promise.resolve(null),
    ]);
    const finalTex =
      overrideTex ??
      baseTex ??
      (textureFile ? await loadTextureSafe(`${base}textures/${championKey}/${textureFile}.png`) : null);

    return buildFromParsedBuffers(meshBuf, animBuf, finalTex, targetHeight, yawOffset, base);
  }

  return null;
}

export interface LolSkinnedTemplate {
  meshBuf: ArrayBuffer;
  animBuf: ArrayBuffer | null;
  tex: THREE.Texture | null;
  sourceBase: string;
}

export interface InstantiatedLolSkinned {
  root: THREE.Group;
  driver: LolSkeletalDriver;
  setHitFlash: (amount: number) => void;
}

/** Preloads raw .lmesh + .lanim + .png once so multiple jungle camps share zero-redownload templates. */
export async function preloadLolSkinnedTemplate(
  meshUrl: string,
  animUrl: string,
  texUrl: string,
): Promise<LolSkinnedTemplate | null> {
  const [meshBuf, animBuf, tex] = await Promise.all([
    fetchBinaryWithTimeout(meshUrl, 12000),
    fetchBinaryWithTimeout(animUrl, 18000),
    loadTextureSafe(texUrl),
  ]);
  if (!meshBuf || meshBuf.byteLength < 16) return null;
  return { meshBuf, animBuf, tex, sourceBase: meshUrl };
}

/** Instantiates a fresh GPU-skinned monster with its own LolSkeletalDriver & safe emissive hit-flash. */
export function instantiateLolSkinnedTemplate(
  tpl: LolSkinnedTemplate,
  targetHeight: number,
  yawOffset = 0,
): InstantiatedLolSkinned | null {
  const res = buildFromParsedBuffers(tpl.meshBuf, tpl.animBuf, tpl.tex, targetHeight, yawOffset, tpl.sourceBase);
  if (!res) return null;
  const mat = res.driver.mesh.material as THREE.MeshStandardMaterial;
  const hitColor = new THREE.Color(0xfff0cc);
  const zeroColor = new THREE.Color(0x000000);
  return {
    root: res.root,
    driver: res.driver,
    setHitFlash: (amount: number) => {
      mat.emissive.copy(amount > 0.01 ? hitColor : zeroColor);
      mat.emissiveIntensity = amount * 0.48;
    },
  };
}

