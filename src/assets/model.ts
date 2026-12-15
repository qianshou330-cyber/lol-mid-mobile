/**
 * 中立中间格式（离线转换产物，运行时只读这个）。不依赖 three，也不依赖任何具体源格式。
 * 一个 unit = 一个可显示的模型（英雄皮肤 / 小兵 / 建筑），目录：
 *   unit.json   清单（骨骼、子网格、贴图、动作）
 *   mesh.bin    顶点和索引
 *   *.aclip     烘焙后的动作（等间隔帧，按关节哈希对应）
 *   ../../tex/*.ctex  贴图（BC1/BC3/RGBA8，mip 从大到小）或 *.png（lolking 来源）
 */
/** spawn：M5.3 野怪出生动作（只有野怪有）；recall / recall_loop：M5.5 英雄回城动作（动画图的 Recall clip 第一段 / 循环段，tools/convert/add_recall_clips.ts 增量加） */
export type LogicalClip = 'idle' | 'run' | 'attack' | 'Q' | 'W' | 'E' | 'R' | 'death' | 'spawn' | 'recall' | 'recall_loop';
export const CORE_CLIPS: LogicalClip[] = ['idle', 'run', 'attack', 'Q', 'W', 'E', 'R'];

export interface JointDef { name: string; hash: number; parent: number; t: number[]; r: number[]; s: number[]; inverseBind: number[] }
export interface SubmeshDef { name: string; start: number; count: number; visible: boolean; texture: string | null }
export interface ClipRef { file: string; source: string; sourceClip: string; format: string; fps: number; frames: number; duration: number; tracks: number; matched: number;
  /** 动画图里该 clip 的子网格显隐事件（如莫甘娜 R 张开翅膀）；可选，旧产物没有这个字段 */
  submeshEvents?: { frame: number; show: string[]; hide: string[] }[] }
export interface UnitManifest {
  format: 'aram3d-unit@1';
  id: string;
  source: 'riot' | 'lolking';
  kind: 'champion' | 'minion' | 'structure' | 'prop' | 'monster';
  character: string; skin: number; skinName: string;
  skinScale: number;
  vertexCount: number; indexCount: number; index32: boolean;
  layout: Record<'position' | 'normal' | 'uv' | 'joints' | 'weights' | 'index', [number, number]>; // [byteOffset, byteLength]
  joints: JointDef[];
  submeshes: SubmeshDef[];
  clips: Partial<Record<LogicalClip, ClipRef>>;
  bounds: { min: number[]; max: number[] };
  sourceFiles: string[];
  notes: string[];
}

// ---------- .aclip ----------
/**
 * 运行时解码后的动作：每帧每关节 10 个 float（t3 r4 s3），按关节哈希对应。
 * 文件格式 v2（M1）：int16 量化 + 常量通道只存一帧。
 *   头 24B：'ACLP' u32 ver=2, f32 fps, u32 frames, u32 tracks, f32 duration；u32 hashes[tracks]
 *   每个 track × 3 个通道（t, r, s）：u8 const(1=只存 1 帧) + 3B 对齐；t/s 额外 f32 min[3], f32 range[3]；
 *   随后 int16 数据：t/s 归一化到 [min, min+range] → [-32767, 32767]；r 直接乘 32767（四元数分量本就在 [-1,1]）。
 * v1（M0）是未量化的 float32，仍可读。
 */
export interface ClipData { fps: number; frameCount: number; duration: number; hashes: Uint32Array; data: Float32Array }
const ACLP = 0x504c4341; // 'ACLP'
const CH = [[0, 3], [3, 4], [7, 3]] as const; // t r s 在 10 个 float 里的 [起点, 分量数]

export function encodeClip(c: ClipData): Uint8Array {
  const n = c.hashes.length, F = c.frameCount, D = c.data; const parts: Uint8Array[] = [];
  const head = new DataView(new ArrayBuffer(24)); head.setUint32(0, ACLP, true); head.setUint32(4, 2, true); head.setFloat32(8, c.fps, true); head.setUint32(12, F, true); head.setUint32(16, n, true); head.setFloat32(20, c.duration, true);
  parts.push(new Uint8Array(head.buffer), new Uint8Array(new Uint32Array(c.hashes).buffer));
  for (let j = 0; j < n; j++) for (let ci = 0; ci < 3; ci++) {
    const [o, k] = CH[ci]; const min = Array(k).fill(Infinity), max = Array(k).fill(-Infinity);
    for (let f = 0; f < F; f++) for (let a = 0; a < k; a++) { const v = D[(f * n + j) * 10 + o + a]; min[a] = Math.min(min[a], v); max[a] = Math.max(max[a], v); }
    const isConst = max.every((v, a) => v - min[a] < (ci === 1 ? 1e-5 : 1e-4)); const frames = isConst ? 1 : F;
    const hdr = new DataView(new ArrayBuffer(ci === 1 ? 4 : 28)); hdr.setUint8(0, isConst ? 1 : 0);
    const range = max.map((v, a) => Math.max(v - min[a], 1e-9));
    if (ci !== 1) for (let a = 0; a < 3; a++) { hdr.setFloat32(4 + a * 4, min[a], true); hdr.setFloat32(16 + a * 4, range[a], true); }
    parts.push(new Uint8Array(hdr.buffer));
    const q = new Int16Array(frames * k);
    for (let f = 0; f < frames; f++) for (let a = 0; a < k; a++) {
      const v = D[(f * n + j) * 10 + o + a];
      q[f * k + a] = ci === 1 ? Math.round(Math.max(-1, Math.min(1, v)) * 32767) : Math.round((((v - min[a]) / range[a]) * 2 - 1) * 32767);
    }
    const qb = new Uint8Array(q.buffer); parts.push(qb); if (qb.length % 4) parts.push(new Uint8Array(4 - (qb.length % 4)));
  }
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let p = 0; for (const x of parts) { out.set(x, p); p += x.length; }
  return out;
}
export function decodeClip(b: ArrayBuffer): ClipData {
  const dv = new DataView(b); if (dv.getUint32(0, true) !== ACLP) throw new Error('aclip: bad magic');
  const ver = dv.getUint32(4, true);
  const fps = dv.getFloat32(8, true), F = dv.getUint32(12, true), n = dv.getUint32(16, true), duration = dv.getFloat32(20, true);
  const hashes = new Uint32Array(b.slice(24, 24 + n * 4));
  if (ver === 1) return { fps, frameCount: F, duration, hashes, data: new Float32Array(b.slice(24 + n * 4, 24 + n * 4 + F * n * 40)) };
  const D = new Float32Array(F * n * 10); let p = 24 + n * 4;
  for (let j = 0; j < n; j++) for (let ci = 0; ci < 3; ci++) {
    const [o, k] = CH[ci]; const isConst = dv.getUint8(p) === 1; const min = [0, 0, 0], range = [0, 0, 0];
    if (ci !== 1) { for (let a = 0; a < 3; a++) { min[a] = dv.getFloat32(p + 4 + a * 4, true); range[a] = dv.getFloat32(p + 16 + a * 4, true); } p += 28; } else p += 4;
    const frames = isConst ? 1 : F;
    for (let f = 0; f < F; f++) { const sf = isConst ? 0 : f;
      for (let a = 0; a < k; a++) { const q = dv.getInt16(p + (sf * k + a) * 2, true) / 32767;
        D[(f * n + j) * 10 + o + a] = ci === 1 ? q : min[a] + (q + 1) / 2 * range[a]; } }
    if (ci === 1) for (let f = 0; f < F; f++) { const i = (f * n + j) * 10 + 3; const l = Math.hypot(D[i], D[i + 1], D[i + 2], D[i + 3]) || 1; for (let a = 0; a < 4; a++) D[i + a] /= l; }
    p += frames * k * 2; p = (p + 3) & ~3;
  }
  return { fps, frameCount: F, duration, hashes, data: D };
}

// ---------- .ctex ----------
export type CtexFormat = 'BC1' | 'BC3' | 'RGBA8';
export interface CtexData { width: number; height: number; format: CtexFormat; mips: Uint8Array[] }
const CTEX = 0x58455443; const FMT: CtexFormat[] = ['BC1', 'BC3', 'RGBA8'];
export function encodeCtex(t: CtexData): Uint8Array {
  const size = 20 + t.mips.reduce((a, m) => a + 4 + ((m.length + 3) & ~3), 0); const out = new Uint8Array(size); const dv = new DataView(out.buffer);
  dv.setUint32(0, CTEX, true); dv.setUint32(4, FMT.indexOf(t.format), true); dv.setUint32(8, t.width, true); dv.setUint32(12, t.height, true); dv.setUint32(16, t.mips.length, true);
  let p = 20; for (const m of t.mips) { dv.setUint32(p, m.length, true); out.set(m, p + 4); p += 4 + ((m.length + 3) & ~3); }
  return out;
}
export function decodeCtex(b: ArrayBuffer): CtexData {
  const dv = new DataView(b); if (dv.getUint32(0, true) !== CTEX) throw new Error('ctex: bad magic');
  const format = FMT[dv.getUint32(4, true)], width = dv.getUint32(8, true), height = dv.getUint32(12, true), n = dv.getUint32(16, true);
  const mips: Uint8Array[] = []; let p = 20;
  for (let i = 0; i < n; i++) { const len = dv.getUint32(p, true); mips.push(new Uint8Array(b, p + 4, len)); p += 4 + ((len + 3) & ~3); }
  return { width, height, format, mips };
}

// ---------- 地图（map.json + map.bin + navgrid.bin） ----------
/** 地图材质（从 StaticMaterialDef 归纳出的着色类别） */
export interface MapMaterialDef {
  name: string;
  kind: 'flat' | 'alphatest' | 'blend' | 'glow' | 'deform';
  diffuse: string | null;           // ctex 相对路径
  glow?: string | null;
  tint: number[];                   // TintColor（原版 0.5 为中性）
  alphaTest: number;                // AlphaTestValue（0~1）
  doubleSided: boolean;
  blend: boolean;                   // srcAlpha / oneMinusSrcAlpha
  noFog: boolean;
  grassTint?: boolean;               // USE_GRASS_TINT_MAP（峡谷草丛：灰白草叶 × 地图草色贴图）
}
export interface MapBatch { material: number; lightmap: number; start: number; count: number; minY: number; maxY: number; center: number[]; radius: number; mesh: number[] }
export interface MapPlacement { kind: 'unit' | 'healthpack'; name: string; unit?: string; team?: number; record?: string; position: number[]; yaw: number }
export interface MapManifest {
  format: 'aram3d-map@1';
  id: string;
  source: string;
  vertexCount: number; indexCount: number;
  /** position f32x3 · uv f32x2 · lmuv u16x2(归一化) · color u8x4 · index u32 */
  layout: Record<'position' | 'uv' | 'lmuv' | 'color' | 'index', [number, number]>;
  materials: MapMaterialDef[];
  lightmaps: string[];
  batches: MapBatch[];
  placements: MapPlacement[];
  bounds: { min: number[]; max: number[] };     // 可玩区域（navgrid 范围）
  navgrid: NavGridHeader;
  /** 草色贴图（MapSkin.mGrassTintTexture），按世界 XZ 覆盖 [min, min+size]，贴图上方 = +Z */
  grassTint?: { texture: string; min: number[]; size: number };
  notes: string[];
}
/** 导航格：flags[u16] + height[f32]，行优先（z 行，x 列），单元格中心 = min + (i+0.5)*cellSize */
export interface NavGridHeader { file: string; version: string; min: number[]; max: number[]; cellSize: number; width: number; height: number; flagsOffset: number; heightsOffset: number }
export const NAV_WALL = 2, NAV_BRUSH = 1;
