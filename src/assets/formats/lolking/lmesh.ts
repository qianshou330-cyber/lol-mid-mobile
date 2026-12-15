import { BinReader } from '../common/reader';

/** lolking / Zam 格式 .lmesh（tengge1/lol-model-viewer 用的格式，备用来源）。
 *  骨骼给的是全局绑定矩阵（行主序，SlimDX 行向量约定）和 v2 起的局部增量矩阵。 */
export interface LMeshFile {
  version: number; animFile: string; textureFile: string;
  meshes: { name: string; vStart: number; vCount: number; iStart: number; iCount: number }[];
  vertexCount: number; positions: Float32Array; normals: Float32Array; uvs: Float32Array;
  boneIdx: Uint8Array; weights: Float32Array; indices: Uint16Array;
  /** bind: 全局绑定矩阵（已转成列主序、列向量约定）；incr: 局部默认矩阵（同上，v<2 为单位阵） */
  bones: { name: string; parent: number; scale: number; bind: number[]; incr: number[] }[];
}

const MAGIC = 604210091;
/** 原 viewer 读入后先 transpose 再按 gl-matrix（列主序、列向量）使用，所以这里转置一次得到列主序 */
const rowVecToColMajor = (m: number[]) => [0, 1, 2, 3].flatMap(c => [0, 1, 2, 3].map(r => m[r * 4 + c]));

export function parseLMesh(b: Uint8Array): LMeshFile {
  const r = new BinReader(b);
  if (r.u32() !== MAGIC) throw new Error('lmesh: bad magic');
  const version = r.u32(); const animFile = r.str16(); const textureFile = r.str16();
  const meshes = []; const nm = r.u32();
  for (let i = 0; i < nm; i++) meshes.push({ name: r.str16().toLowerCase(), vStart: r.u32(), vCount: r.u32(), iStart: r.u32(), iCount: r.u32() });
  const nv = r.u32();
  const positions = new Float32Array(nv * 3), normals = new Float32Array(nv * 3), uvs = new Float32Array(nv * 2);
  const boneIdx = new Uint8Array(nv * 4), weights = new Float32Array(nv * 4);
  for (let i = 0; i < nv; i++) {
    for (let k = 0; k < 3; k++) positions[i * 3 + k] = r.f32();
    for (let k = 0; k < 3; k++) normals[i * 3 + k] = r.f32();
    uvs[i * 2] = r.f32(); uvs[i * 2 + 1] = r.f32();
    for (let k = 0; k < 4; k++) boneIdx[i * 4 + k] = r.u8();
    for (let k = 0; k < 4; k++) weights[i * 4 + k] = r.f32();
  }
  const ni = r.u32(); const indices = new Uint16Array(ni);
  for (let i = 0; i < ni; i++) indices[i] = r.u16();
  const nb = r.u32(); const bones = []; const seen = new Set<string>();
  for (let i = 0; i < nb; i++) {
    let name = r.str16().toLowerCase(); const parent = r.i32(); const scale = r.f32();
    const bind: number[] = []; for (let k = 0; k < 16; k++) bind.push(r.f32());
    let incr = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    if (version >= 2) { incr = []; for (let k = 0; k < 16; k++) incr.push(r.f32()); }
    if (seen.has(name)) name += '2'; seen.add(name);
    bones.push({ name, parent, scale, bind: rowVecToColMajor(bind), incr: rowVecToColMajor(incr) });
  }
  return { version, animFile, textureFile, meshes, vertexCount: nv, positions, normals, uvs, boneIdx, weights, indices, bones };
}
