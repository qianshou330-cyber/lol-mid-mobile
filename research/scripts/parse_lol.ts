// 验证脚本：解析 lolking/Zam 格式 .lmesh / .lanim（node --experimental-strip-types 运行）
import { readFileSync, existsSync, readdirSync, writeFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { join } from 'node:path';

const RES = process.argv[2] ?? '/workspace/aram3d/research/lol-model-viewer/LOLModelViewer/LOLModelViewer/resource';

class R {
  dv: DataView; p = 0;
  constructor(buf: Uint8Array) { this.dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength); }
  u8() { return this.dv.getUint8(this.p++); }
  u16() { const v = this.dv.getUint16(this.p, true); this.p += 2; return v; }
  u32() { const v = this.dv.getUint32(this.p, true); this.p += 4; return v; }
  i32() { const v = this.dv.getInt32(this.p, true); this.p += 4; return v; }
  f32() { const v = this.dv.getFloat32(this.p, true); this.p += 4; return v; }
  str() { const n = this.u16(); let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(this.u8()); return s; }
  get left() { return this.dv.byteLength - this.p; }
}

export interface LMesh {
  version: number; animFile: string; textureFile: string;
  meshes: { name: string; vStart: number; vCount: number; iStart: number; iCount: number }[];
  numVerts: number; positions: Float32Array; normals: Float32Array; uvs: Float32Array;
  boneIdx: Uint8Array; weights: Float32Array; indices: Uint16Array;
  bones: { name: string; parent: number; scale: number; orig: number[]; incr: number[] | null }[];
  trailing: number;
}

export function parseLMesh(buf: Uint8Array): LMesh {
  const r = new R(buf);
  const magic = r.u32(); if (magic !== 604210091) throw new Error('bad lmesh magic ' + magic);
  const version = r.u32(); const animFile = r.str(); const textureFile = r.str();
  const nm = r.u32(); const meshes = [];
  for (let i = 0; i < nm; i++) meshes.push({ name: r.str().toLowerCase(), vStart: r.u32(), vCount: r.u32(), iStart: r.u32(), iCount: r.u32() });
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
  const nb = r.u32(); const bones = [];
  for (let i = 0; i < nb; i++) {
    const name = r.str().toLowerCase(); const parent = r.i32(); const scale = r.f32();
    const orig: number[] = []; for (let k = 0; k < 16; k++) orig.push(r.f32());
    let incr: number[] | null = null;
    if (version >= 2) { incr = []; for (let k = 0; k < 16; k++) incr.push(r.f32()); }
    bones.push({ name, parent, scale, orig, incr });
  }
  return { version, animFile, textureFile, meshes, numVerts: nv, positions, normals, uvs, boneIdx, weights, indices, bones, trailing: r.left };
}

export interface LAnim {
  version: number; compressed: boolean;
  anims: { name: string; fps: number; tracks: { bone: string; flags: number; frames: number }[]; frames: number; durationMs: number }[];
  trailing: number;
}

export function parseLAnim(buf: Uint8Array): LAnim {
  let r = new R(buf);
  const magic = r.u32(); if (magic !== 604210092) throw new Error('bad lanim magic ' + magic);
  const version = r.u32(); let compressed = false;
  if (version >= 2) { r = new R(new Uint8Array(inflateSync(buf.subarray(r.p)))); compressed = true; }
  const na = r.u32(); const anims = [];
  for (let a = 0; a < na; a++) {
    const name = r.str().toLowerCase(); const fps = r.i32(); const nb = r.u32(); const tracks = [];
    for (let b = 0; b < nb; b++) {
      const nf = r.u32(); const bone = r.str().toLowerCase(); const flags = r.u32();
      r.p += nf * (version >= 3 ? 40 : 28);
      tracks.push({ bone, flags, frames: nf });
    }
    const frames = tracks[0]?.frames ?? 0;
    anims.push({ name, fps, tracks, frames, durationMs: nb === 0 || fps <= 1 ? 1000 : Math.floor(1000 * frames / fps) });
  }
  return { version, compressed, anims, trailing: r.left };
}

// 动作分类：按实际文件里的动画名映射 idle/run/attack/Q/W/E/R
export function classify(names: string[]) {
  const has = (re: RegExp) => names.filter(n => re.test(n));
  return {
    idle: has(/^idle\d*(_|$)|^idle\d*$/),
    run: has(/^run(\d|_|$)/),
    attack: has(/^attack\d*(_|$)/),
    Q: has(/^spell1/), W: has(/^spell2/), E: has(/^spell3/), R: has(/^spell4/),
    death: has(/^death/),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const files = readdirSync(join(RES, 'models')).filter(f => f.endsWith('.lmesh')).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const out: any[] = [];
  for (const f of files) {
    const key = f.replace('.lmesh', ''); const [champ] = [key.replace(/_\d+$/, '')];
    const entry: any = { key, champ };
    try {
      const mb = readFileSync(join(RES, 'models', f)); const m = parseLMesh(mb);
      entry.mesh = { version: m.version, animFile: m.animFile, textureFile: m.textureFile, submeshes: m.meshes.map(s => s.name), verts: m.numVerts, tris: m.indices.length / 3, bones: m.bones.length, trailing: m.trailing, bytes: mb.length };
      const texPath = join(RES, 'textures', champ, m.textureFile + '.png');
      entry.texture = { file: `${champ}/${m.textureFile}.png`, exists: existsSync(texPath) };
      // 权重和校验
      let bad = 0; for (let i = 0; i < m.numVerts; i++) { const s = m.weights[i*4]+m.weights[i*4+1]+m.weights[i*4+2]+m.weights[i*4+3]; if (Math.abs(s-1) > 0.02) bad++; }
      entry.mesh.badWeightVerts = bad;
      let maxBone = 0; for (const b of m.boneIdx) maxBone = Math.max(maxBone, b); entry.mesh.maxBoneIndex = maxBone;
      const ap = join(RES, 'models', (m.animFile || key) + '.lanim');
      if (existsSync(ap)) {
        const ab = readFileSync(ap); const a = parseLAnim(ab);
        const names = a.anims.map(x => x.name);
        const boneSet = new Set(m.bones.map(b => b.name));
        entry.anim = { file: m.animFile, version: a.version, compressed: a.compressed, count: a.anims.length, trailing: a.trailing, bytes: ab.length,
          list: a.anims.map(x => ({ name: x.name, fps: x.fps, frames: x.frames, ms: x.durationMs, tracks: x.tracks.length, unmatched: x.tracks.filter(t => !boneSet.has(t.bone)).length })) };
        entry.cls = classify(names);
      } else entry.anim = null;
    } catch (e: any) { entry.error = String(e.message ?? e); }
    out.push(entry);
  }
  writeFileSync('/workspace/aram3d/research/inventory.json', JSON.stringify(out, null, 1));
  for (const e of out) {
    if (e.error) { console.log(e.key, 'ERROR', e.error); continue; }
    const c = e.cls ?? {};
    const flag = (k: string) => (c[k]?.length ? 'Y' : '-');
    console.log(e.key.padEnd(24), `v${e.mesh.version}`, `tri=${e.mesh.tris}`.padEnd(10), `bones=${e.mesh.bones}`.padEnd(9), `tex=${e.texture.exists ? 'Y' : 'N'}`, `anim=${e.anim ? 'v' + e.anim.version + '/' + e.anim.count : 'NONE'}`,
      ['idle','run','attack','Q','W','E','R'].map(k => k + ':' + flag(k)).join(' '), `trail=${e.mesh.trailing}/${e.anim?.trailing}`);
  }
}
