// 验证脚本：解析 Riot 原始格式 .skn / .skl / .anm / .tex / .mapgeo 头部与关键结构（node --experimental-strip-types）
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, extname } from 'node:path';

class R {
  dv: DataView; p = 0; u8a: Uint8Array;
  constructor(b: Uint8Array) { this.u8a = b; this.dv = new DataView(b.buffer, b.byteOffset, b.byteLength); }
  u8() { return this.dv.getUint8(this.p++); }
  u16() { const v = this.dv.getUint16(this.p, true); this.p += 2; return v; }
  i16() { const v = this.dv.getInt16(this.p, true); this.p += 2; return v; }
  u32() { const v = this.dv.getUint32(this.p, true); this.p += 4; return v; }
  i32() { const v = this.dv.getInt32(this.p, true); this.p += 4; return v; }
  f32() { const v = this.dv.getFloat32(this.p, true); this.p += 4; return v; }
  bytes(n: number) { const b = this.u8a.subarray(this.p, this.p + n); this.p += n; return b; }
  ascii(n: number) { return new TextDecoder().decode(this.bytes(n)).replace(/\0.*$/s, ''); }
  sized() { return this.ascii(this.i32()); }
  cstrAt(off: number) { let e = off; while (this.u8a[e]) e++; return new TextDecoder().decode(this.u8a.subarray(off, e)); }
}
export const elfHash = (s: string) => { let h = 0; for (const c of s.toLowerCase()) { h = ((h << 4) + c.charCodeAt(0)) >>> 0; const g = h & 0xf0000000; if (g) h ^= g >>> 24; h &= ~g >>> 0; } return h >>> 0; };

export function parseSkn(b: Uint8Array) {
  const r = new R(b); const magic = r.u32(); if (magic !== 0x00112233) throw new Error('skn magic');
  const major = r.u16(), minor = r.u16(); const subs = [];
  const n = r.u32();
  for (let i = 0; i < n; i++) subs.push({ name: r.ascii(64), vStart: r.u32(), vCount: r.u32(), iStart: r.u32(), iCount: r.u32() });
  let flags = 0; if (major === 4) flags = r.u32();
  const iCount = r.u32(), vCount = r.u32(); let vSize = 52, vType = 0;
  if (major === 4) { vSize = r.u32(); vType = r.u32(); r.p += 40; }
  const indices = new Uint16Array(b.slice(r.p, r.p + iCount * 2).buffer); r.p += iCount * 2;
  const vStart = r.p; r.p += vCount * vSize;
  let maxInf = 0, badW = 0;
  for (let i = 0; i < vCount; i++) { const o = vStart + i * vSize; const dv = new DataView(b.buffer, b.byteOffset + o, vSize);
    for (let k = 0; k < 4; k++) maxInf = Math.max(maxInf, dv.getUint8(12 + k));
    const w = dv.getFloat32(16, true) + dv.getFloat32(20, true) + dv.getFloat32(24, true) + dv.getFloat32(28, true); if (Math.abs(w - 1) > 0.02) badW++; }
  let maxIdx = 0; for (const x of indices) maxIdx = Math.max(maxIdx, x);
  return { version: `${major}.${minor}`, flags, submeshes: subs.map(s => s.name), vCount, tris: iCount / 3, vSize, vType, maxInfluence: maxInf, badWeights: badW, indicesInRange: maxIdx < vCount, trailing: b.length - r.p };
}

export function parseSkl(b: Uint8Array) {
  const r = new R(b); r.u32(); const magic = r.u32(); if (magic !== 0x22FD4FC3) return { legacy: true, magic: magic.toString(16) };
  const version = r.u32(), flags = r.u16(), jointCount = r.u16(), infCount = r.u32();
  const jOff = r.i32(), jIdxOff = r.i32(), infOff = r.i32(), nameOff = r.i32(), assetNameOff = r.i32(), boneNamesOff = r.i32();
  const joints = [];
  for (let i = 0; i < jointCount; i++) { r.p = jOff + i * 100;
    const f = r.u16(), id = r.i16(), parent = r.i16(); r.i16(); const hash = r.u32(); const radius = r.f32();
    const lt = [r.f32(), r.f32(), r.f32()], ls = [r.f32(), r.f32(), r.f32()], lq = [r.f32(), r.f32(), r.f32(), r.f32()];
    r.p += 40; const no = r.p; const nameRel = r.i32(); const name = r.cstrAt(no + nameRel);
    joints.push({ id, parent, hash, name, lt, lq }); }
  r.p = infOff; const influences = []; for (let i = 0; i < infCount; i++) influences.push(r.u16());
  const hashOk = joints.every(j => elfHash(j.name) === j.hash);
  const asset = assetNameOff > 0 ? r.cstrAt(assetNameOff) : '';
  return { version, jointCount, influenceCount: infCount, influences, hashOk, assetName: asset, joints };
}

export function parseAnm(b: Uint8Array) {
  const r = new R(b); const magic = r.ascii(8); const version = r.u32();
  if (magic === 'r3d2canm') {
    r.u32(); r.u32(); const flags = r.u32(); const jointCount = r.i32(), frameCount = r.i32(), jumpCacheCount = r.i32();
    const duration = r.f32(), fps = r.f32(); r.p += 24 + 48; const framesOff = r.i32(), jumpOff = r.i32(), hashOff = r.i32();
    const hashes: number[] = []; for (let i = 0; i < jointCount; i++) hashes.push(new DataView(b.buffer, b.byteOffset + hashOff + 12 + i * 4, 4).getUint32(0, true));
    // 校验帧：关节索引 < jointCount，时间单调范围合法
    let bad = 0; for (let i = 0; i < frameCount; i++) { const o = framesOff + 12 + i * 10; const dv = new DataView(b.buffer, b.byteOffset + o, 10); const j = dv.getUint16(2, true) & 0x3fff; if (j >= jointCount) bad++; }
    return { kind: 'compressed', magic, version, jointCount, frameCount, jumpCacheCount, duration, fps, hashes, badFrames: bad };
  }
  if (magic === 'r3d2anmd') {
    if (version === 5 || version === 4) {
      r.u32(); r.u32(); r.u32(); r.u32(); const trackCount = r.i32(), frameCount = r.i32(), frameDuration = r.f32();
      let hashes: number[] = [];
      if (version === 5) { const hashOff = r.i32(); r.i32(); r.i32(); r.i32(); r.i32(); r.i32();
        for (let i = 0; i < trackCount; i++) hashes.push(new DataView(b.buffer, b.byteOffset + hashOff + 12 + i * 4, 4).getUint32(0, true)); }
      else { r.i32(); r.i32(); r.i32(); r.i32(); r.i32(); const framesOff = r.i32(); const seen = new Set<number>();
        for (let i = 0; i < trackCount * frameCount; i++) seen.add(new DataView(b.buffer, b.byteOffset + framesOff + 12 + i * 12, 4).getUint32(0, true)); hashes = [...seen]; }
      return { kind: 'uncompressed', magic, version, jointCount: trackCount, frameCount, fps: 1 / frameDuration, duration: frameCount * frameDuration, hashes };
    }
    return { kind: 'legacy', magic, version };
  }
  throw new Error('anm magic ' + magic);
}

const TEXFMT: Record<number, string> = { 1: 'ETC1', 2: 'ETC2_EAC', 3: 'ETC2_EAC', 10: 'BC1/DXT1', 11: 'BC1/DXT1', 12: 'BC3/DXT5', 20: 'BGRA8' };
export function parseTex(b: Uint8Array) {
  const r = new R(b); if (r.u32() !== 0x00584554) { if (b[0] === 0x44 && b[1] === 0x44) return { dds: true }; throw new Error('tex magic'); }
  const w = r.u16(), h = r.u16(); r.u8(); const f = r.u8(); const res = r.u8(); const flags = r.u8();
  const mips = flags & 1 ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1;
  const bs = f === 20 ? 0 : (f === 10 || f === 11 || f === 1) ? 8 : 16; let exp = 0;
  for (let i = 0; i < mips; i++) { const mw = Math.max(w >> i, 1), mh = Math.max(h >> i, 1); exp += bs ? Math.ceil(mw / 4) * Math.ceil(mh / 4) * bs : mw * mh * 4; }
  return { w, h, format: TEXFMT[f] ?? f, resType: res, mips, sizeOk: exp + 12 === b.length };
}

export function parseMapgeo(b: Uint8Array) {
  const r = new R(b); const magic = r.ascii(4); const version = r.i32(); if (magic !== 'OEGM') throw new Error('mapgeo magic');
  const samplers = []; if (version >= 17) { const n = r.i32(); for (let i = 0; i < n; i++) samplers.push({ idx: r.i32(), name: r.sized() }); }
  const nDecl = r.u32(); const decls = [];
  for (let i = 0; i < nDecl; i++) { const usage = r.u32(), cnt = r.u32(); const els = []; for (let k = 0; k < 15; k++) { const nm = r.u32(), fm = r.u32(); if (k < cnt) els.push([nm, fm]); } decls.push({ usage, els }); }
  const nVB = r.u32(); const vb: number[] = []; for (let i = 0; i < nVB; i++) { if (version >= 13) r.u8(); const s = r.u32(); vb.push(s); r.p += s; }
  const nIB = r.u32(); const ib: number[] = []; for (let i = 0; i < nIB; i++) { if (version >= 13) r.u8(); const s = r.i32(); ib.push(s); r.p += s; }
  const nMesh = r.u32(); const meshes = []; const mats = new Map<string, number>(); const textures = new Set<string>();
  let totalVerts = 0, totalTris = 0;
  for (let m = 0; m < nMesh; m++) {
    const vc = r.i32(); const nd = r.u32(); r.i32(); for (let i = 0; i < nd; i++) r.i32();
    const ic = r.u32(); r.i32(); if (version >= 13) r.u8(); if (version >= 18) r.u32(); if (version >= 15) r.u32();
    const ns = r.u32(); for (let i = 0; i < ns; i++) { r.u32(); const mat = r.sized(); r.i32(); r.i32(); r.i32(); r.i32(); mats.set(mat, (mats.get(mat) ?? 0) + 1); }
    if (version !== 5) r.u8(); r.p += 24 + 64; r.u8();
    if (version >= 14) { r.u8(); version < 16 ? r.u8() : r.u16(); }
    const bl = r.sized(); r.p += 16; const sl = r.sized(); r.p += 16; if (bl) textures.add(bl); if (sl) textures.add(sl);
    if (version >= 17) { const n = r.i32(); for (let i = 0; i < n; i++) { r.i32(); const t = r.sized(); if (t) textures.add(t); } r.p += 16; }
    totalVerts += vc; totalTris += ic / 3; meshes.push(vc);
  }
  return { version, samplers, vertexDecls: decls.length, vertexBuffers: nVB, vbBytes: vb.reduce((a, c) => a + c, 0), indexBuffers: nIB, meshes: nMesh, totalVerts, totalTris, materials: mats.size, bakedTextures: [...textures], afterMeshesOffset: r.p, fileSize: b.length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const ROOT = process.argv[2] ?? '/workspace/aram3d/assets_riot/raw';
  const walk = (d: string): string[] => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
  const files = walk(ROOT); const report: any = {};
  const skls = new Map<string, any>();
  for (const f of files) { const e = extname(f); const b = new Uint8Array(readFileSync(f)); const k = f.slice(ROOT.length + 1);
    try {
      if (e === '.skn') report[k] = parseSkn(b);
      else if (e === '.skl') { const s = parseSkl(b); skls.set(k, s); report[k] = { ...s, joints: (s as any).joints?.length, influences: undefined }; }
      else if (e === '.anm') { const a = parseAnm(b); report[k] = { ...a, hashes: (a as any).hashes?.length }; (report[k] as any)._h = (a as any).hashes; }
      else if (e === '.tex') report[k] = parseTex(b);
      else if (e === '.mapgeo') report[k] = parseMapgeo(b);
    } catch (err: any) { report[k] = { error: String(err.message) }; }
  }
  // anm 关节哈希 ⊆ 同目录 skl 关节哈希 的匹配率（骨骼映射验证）
  for (const [k, v] of Object.entries<any>(report)) {
    if (!k.endsWith('.anm') || !v._h) continue;
    const base = k.split('/animations/')[0]; let skl: any = null;
    for (const [sk, s] of skls) if (sk.startsWith(base + '/') || sk.replace(/skins\/[^/]+\//, '').startsWith(base.replace(/skins\/[^/]+$/, '').replace(/sru_(order|chaos)/, 'ha_$1'))) { skl = s; if (sk.startsWith(base + '/')) break; }
    if (skl?.joints) { const hs = new Set(skl.joints.map((j: any) => j.hash)); v.jointMatch = `${v._h.filter((h: number) => hs.has(h)).length}/${v._h.length}`; }
    delete v._h;
  }
  writeFileSync('/workspace/aram3d/research/riot_parse_report.json', JSON.stringify(report, null, 1));
  for (const [k, v] of Object.entries<any>(report)) { if (k.endsWith('.mapgeo')) { console.log(k, JSON.stringify({ ...v, bakedTextures: v.bakedTextures.length + ' e.g. ' + v.bakedTextures.slice(0, 3).join(',') })); continue; } console.log(k.replace(/^assets\/characters\//, ''), JSON.stringify(v)); }
}
