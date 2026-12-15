import { BinReader, latin1 } from '../common/reader';

/**
 * Riot 静态网格 .scb（二进制 r3d2Mesh）/ .sco（文本 [ObjectBegin]）→ 展开后的三角形（UV 按面存，所以按角展开，不共享顶点）。
 * 只用于特效小模型（M2 自写简化粒子用），不涉及 VFX 系统定义。
 */
export interface StaticMesh { name: string; positions: Float32Array; uvs: Float32Array; colors: Uint8Array | null; materials: { name: string; start: number; count: number }[]; centralPoint: number[] }

export function parseStaticMesh(b: Uint8Array): StaticMesh {
  return latin1(b.subarray(0, 8)) === 'r3d2Mesh' ? parseScb(b) : parseSco(latin1(b));
}

function build(name: string, verts: number[][], faces: { i: number[]; mat: string; uv: number[] }[], vcol: Uint8Array | null, central: number[]): StaticMesh {
  faces = [...faces].sort((a, b) => (a.mat < b.mat ? -1 : a.mat > b.mat ? 1 : 0)); // 按材质分组
  const n = faces.length * 3; const positions = new Float32Array(n * 3), uvs = new Float32Array(n * 2); const colors = vcol ? new Uint8Array(n * 4) : null;
  const materials: StaticMesh['materials'] = [];
  faces.forEach((f, fi) => {
    if (!materials.length || materials[materials.length - 1].name !== f.mat) materials.push({ name: f.mat, start: fi * 3, count: 0 });
    materials[materials.length - 1].count += 3;
    for (let k = 0; k < 3; k++) {
      const v = verts[f.i[k]]; if (!v) throw new Error(`static mesh: 顶点下标越界 ${f.i[k]}`);
      positions.set(v, (fi * 3 + k) * 3); uvs[(fi * 3 + k) * 2] = f.uv[k * 2]; uvs[(fi * 3 + k) * 2 + 1] = f.uv[k * 2 + 1];
      if (colors && vcol) { const o = f.i[k] * 4; colors[(fi * 3 + k) * 4] = vcol[o + 2]; colors[(fi * 3 + k) * 4 + 1] = vcol[o + 1]; colors[(fi * 3 + k) * 4 + 2] = vcol[o]; colors[(fi * 3 + k) * 4 + 3] = vcol[o + 3]; }
    }
  });
  return { name, positions, uvs, colors, materials, centralPoint: central };
}

function parseScb(b: Uint8Array): StaticMesh {
  const r = new BinReader(b); r.bytes(8);
  const major = r.u16(), minor = r.u16(); if (major !== 2 && major !== 3) throw new Error(`scb: 不支持的版本 ${major}.${minor}`);
  const name = r.fixedStr(128); const vc = r.u32(), fc = r.u32(); r.u32(); r.vec3(); r.vec3(); // flags, bbox
  const hasColor = major === 3 && minor === 2 ? r.u32() === 1 : false;
  const verts: number[][] = []; for (let i = 0; i < vc; i++) verts.push(r.vec3());
  const vcol = hasColor ? r.bytes(vc * 4).slice() : null;
  const central = r.vec3();
  const faces: { i: number[]; mat: string; uv: number[] }[] = [];
  for (let i = 0; i < fc; i++) {
    const idx = [r.u32(), r.u32(), r.u32()]; const mat = r.fixedStr(64);
    const u = [r.f32(), r.f32(), r.f32()], v = [r.f32(), r.f32(), r.f32()];
    faces.push({ i: idx, mat, uv: [u[0], v[0], u[1], v[1], u[2], v[2]] });
  }
  return build(name, verts, faces, vcol, central);
}

function parseSco(text: string): StaticMesh {
  const lines = text.split(/\r?\n/).map(l => l.trim()); let i = 0; let name = ''; let central = [0, 0, 0];
  const verts: number[][] = []; const faces: { i: number[]; mat: string; uv: number[] }[] = [];
  if (!lines[0]?.startsWith('[ObjectBegin]')) throw new Error('sco: 缺 [ObjectBegin]');
  while (i < lines.length) {
    const l = lines[i++]; const [key, val] = l.split('=').map(s => s?.trim());
    if (key === 'Name') name = val; else if (key === 'CentralPoint') central = val.split(/\s+/).map(Number);
    else if (key === 'Verts') { const n = +val; for (let k = 0; k < n; k++) verts.push(lines[i++].split(/\s+/).slice(0, 3).map(Number)); }
    else if (key === 'Faces') {
      const n = +val;
      for (let k = 0; k < n; k++) {
        const t = lines[i++].split(/\s+/); // 3 i0 i1 i2 材质 u0 v0 u1 v1 u2 v2
        faces.push({ i: [+t[1], +t[2], +t[3]], mat: t[4], uv: t.slice(5, 11).map(Number) });
      }
    }
  }
  return build(name, verts, faces, null, central);
}
