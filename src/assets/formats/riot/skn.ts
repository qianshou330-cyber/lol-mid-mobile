import { BinReader } from '../common/reader';

/** Riot .skn（蒙皮网格）。支持 v0/v1/v2/v4.x。影响下标是 skl.influences 的下标，不是关节下标。 */
export interface SknSubmesh { name: string; vStart: number; vCount: number; iStart: number; iCount: number }
export interface SknFile {
  version: string;
  submeshes: SknSubmesh[];
  vertexCount: number;
  positions: Float32Array; normals: Float32Array; uvs: Float32Array;
  influences: Uint8Array; weights: Float32Array;
  indices: Uint16Array;
  bboxMin?: number[]; bboxMax?: number[];
}

export function parseSkn(b: Uint8Array): SknFile {
  const r = new BinReader(b);
  if (r.u32() !== 0x00112233) throw new Error('skn: bad magic');
  const major = r.u16(), minor = r.u16();
  const submeshes: SknSubmesh[] = [];
  if (major > 0) {
    const n = r.u32();
    for (let i = 0; i < n; i++) submeshes.push({ name: r.fixedStr(64), vStart: r.u32(), vCount: r.u32(), iStart: r.u32(), iCount: r.u32() });
  }
  let vSize = 52, vType = 0, bboxMin: number[] | undefined, bboxMax: number[] | undefined;
  if (major === 4) r.u32(); // flags
  const iCount = r.u32(), vCount = r.u32();
  if (major === 4) {
    vSize = r.u32(); vType = r.u32();
    bboxMin = r.vec3(); bboxMax = r.vec3(); r.p += 16; // bounding sphere
  }
  if (major === 0 || submeshes.length === 0) submeshes.push({ name: 'Base', vStart: 0, vCount, iStart: 0, iCount });
  const indices = new Uint16Array(iCount);
  for (let i = 0; i < iCount; i++) indices[i] = r.u16();
  const positions = new Float32Array(vCount * 3), normals = new Float32Array(vCount * 3), uvs = new Float32Array(vCount * 2);
  const influences = new Uint8Array(vCount * 4), weights = new Float32Array(vCount * 4);
  for (let v = 0; v < vCount; v++) {
    const o = r.p;
    positions[v * 3] = r.f32(); positions[v * 3 + 1] = r.f32(); positions[v * 3 + 2] = r.f32();
    for (let k = 0; k < 4; k++) influences[v * 4 + k] = r.u8();
    for (let k = 0; k < 4; k++) weights[v * 4 + k] = r.f32();
    normals[v * 3] = r.f32(); normals[v * 3 + 1] = r.f32(); normals[v * 3 + 2] = r.f32();
    uvs[v * 2] = r.f32(); uvs[v * 2 + 1] = r.f32();
    r.p = o + vSize; // 跳过顶点色 / 切线（vType 1/2）
  }
  void vType;
  return { version: `${major}.${minor}`, submeshes, vertexCount: vCount, positions, normals, uvs, influences, weights, indices, bboxMin, bboxMax };
}
