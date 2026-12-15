// M5 建筑爆炸：把 vfx_def.py 列出的原版依赖资源转成运行时格式（产物在 assets_riot/public/riot/，不进 git）
//   贴图 .tex → vfx/structures/tex/<原路径去 assets/、/→__>.png
//   静态网格 .scb → vfx/structures/mesh/<同上>.pmesh（格式见 convert_vfx.ts）
//   蒙皮网格 .skn+.skl+.anm → units/vfxmesh_<skn 文件名>_<anm 文件名>/（unit.json + mesh.bin + death.aclip，UnitView 可直接加载）
// 用法: npx tsx tools/convert/vfx_assets.ts（英雄技能特效：VFX_PACK=champions，读/写 vfx/champions/）
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { parseTexture } from '../../src/assets/formats/riot/tex';
import { parseStaticMesh } from '../../src/assets/formats/riot/scb';
import { parseSkn } from '../../src/assets/formats/riot/skn';
import { parseSkl, invert } from '../../src/assets/formats/riot/skl';
import { parseAnm, bakeAnm } from '../../src/assets/formats/riot/anm';
import { encodeClip, type UnitManifest, type JointDef } from '../../src/assets/model';
import { decode, png } from './png_util';

const ROOT = join(import.meta.dirname, '../..');
const RAW = join(ROOT, 'assets_riot/raw'); const PUB = join(ROOT, 'assets_riot/public/riot');
const PACK = process.env.VFX_PACK ?? 'structures'; const D = join(PUB, 'vfx', PACK); mkdirSync(join(D, 'tex'), { recursive: true }); mkdirSync(join(D, 'mesh'), { recursive: true });
const defs = JSON.parse(readFileSync(join(D, 'defs.json'), 'utf8'));
export const assetName = (p: string) => p.toLowerCase().replace(/^assets\//, '').replace(/\//g, '__').replace(/\.[^.]+$/, '');
const rd = (p: string) => new Uint8Array(readFileSync(join(RAW, p.toLowerCase())));
const out: any = { tex: {}, mesh: {}, skinned: {} }; let fail = 0;
for (const p of Object.keys(defs.assets.tex)) {
  const name = `tex/${assetName(p)}.png`; out.tex[p] = name;
  if (existsSync(join(D, name))) continue;
  try { const t = parseTexture(rd(p)); writeFileSync(join(D, name), png(decode(t), t.width, t.height)); } catch (e: any) { fail++; console.warn('FAIL tex', p, e.message); delete out.tex[p]; }
}
for (const p of Object.keys(defs.assets.scb)) {
  const name = `mesh/${assetName(p)}.pmesh`; out.mesh[p] = name;
  try {
    const m = parseStaticMesh(rd(p)); const n = m.positions.length / 3;
    const head = new Uint32Array([0x48534d50, 1, n, m.colors ? 1 : 0]);
    const parts = [new Uint8Array(head.buffer), new Uint8Array(m.positions.buffer), new Uint8Array(m.uvs.buffer), ...(m.colors ? [m.colors] : [])];
    const o = new Uint8Array(parts.reduce((a, x) => a + x.length, 0)); let k = 0; for (const x of parts) { o.set(x, k); k += x.length; }
    writeFileSync(join(D, name), o);
  } catch (e: any) { fail++; console.warn('FAIL scb', p, e.message); delete out.mesh[p]; }
}
out.carrier = {};
for (const s of defs.assets.skinned as { skn: string; skl: string; anm: string }[]) {
  // 没有动作的蒙皮网格（例：拉克丝 W 弹体 ball3 = lux_base_w_shield_test.skn，贴图是空的 empty32）只是子粒子的「载体」：
  // 导出骨骼绑定姿势的关节位置，运行时子粒子（childParticleSetDefinition.boneToSpawnAt）挂在这些关节上
  if (!s.anm) {
    try { const skl = parseSkl(rd(s.skl)); const joints: Record<string, number[]> = {};
      for (const j of skl.joints) { const g = invert(j.inverseBind); joints[j.name] = [g[12], g[13], g[14]].map(v => +v.toFixed(3)); }
      out.carrier[s.skn] = { skl: s.skl, joints }; console.log('carrier', s.skn, Object.keys(joints).join(','));
    } catch (e: any) { fail++; console.warn('FAIL carrier', s.skn, e.message); }
    continue;
  }
  const id = `vfxmesh_${basename(s.skn).replace(/\.skn$/, '')}_${basename(s.anm).replace(/\.anm$/, '')}`.toLowerCase(); const dir = join(PUB, 'units', id); mkdirSync(dir, { recursive: true });
  try {
    const skl = parseSkl(rd(s.skl)); const skn = parseSkn(rd(s.skn));
    const j16 = new Uint16Array(skn.vertexCount * 4); for (let i = 0; i < j16.length; i++) j16[i] = skl.influences[skn.influences[i]] ?? 0;
    const arrs = [skn.positions, skn.normals, skn.uvs, j16, skn.weights, skn.indices]; const names = ['position', 'normal', 'uv', 'joints', 'weights', 'index'];
    const layout: any = {}; let off = 0; const chunks: Uint8Array[] = [];
    arrs.forEach((a, i) => { const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); layout[names[i]] = [off, b.byteLength]; chunks.push(b); off += b.byteLength; const pad = (4 - (off % 4)) % 4; if (pad) { chunks.push(new Uint8Array(pad)); off += pad; } });
    const mb = new Uint8Array(off); let q = 0; for (const c of chunks) { mb.set(c, q); q += c.length; } writeFileSync(join(dir, 'mesh.bin'), mb);
    const anm = parseAnm(rd(s.anm)); const baked = bakeAnm(anm, 30); writeFileSync(join(dir, 'death.aclip'), encodeClip(baked));
    const joints: JointDef[] = skl.joints.map(j => ({ name: j.name, hash: j.hash, parent: j.parent, t: j.t, r: j.r, s: j.s, inverseBind: j.inverseBind }));
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < skn.positions.length; i++) { mn[i % 3] = Math.min(mn[i % 3], skn.positions[i]); mx[i % 3] = Math.max(mx[i % 3], skn.positions[i]); }
    const m: UnitManifest = { format: 'aram3d-unit@1', id, source: 'riot', kind: 'vfx', character: id, skin: 0, skinName: '', skinScale: 1, vertexCount: skn.vertexCount, indexCount: skn.indices.length, index32: false, layout,
      joints, submeshes: skn.submeshes.map(x => ({ name: x.name, start: x.iStart, count: x.iCount, visible: true, texture: null })),
      clips: { death: { file: 'death.aclip', source: s.anm, sourceClip: 'vfx', format: anm.kind, fps: 30, frames: baked.frameCount, duration: anm.duration, tracks: anm.hashes.length, matched: anm.hashes.filter(h => joints.some(j => j.hash === h)).length } as any },
      bounds: { min: mn, max: mx }, sourceFiles: [s.skn, s.skl, s.anm], notes: [] } as any;
    writeFileSync(join(dir, 'unit.json'), JSON.stringify(m)); out.skinned[`${s.skn}|${s.anm}`] = id;
    console.log('skinned', id, skn.vertexCount, 'v', anm.duration.toFixed(2), 's', m.clips.death!.matched, '/', anm.hashes.length);
  } catch (e: any) { fail++; console.warn('FAIL skinned', s.skn, e.message); }
}
writeFileSync(join(D, 'assets.json'), JSON.stringify(out, null, 1));
console.log(`tex ${Object.keys(out.tex).length} mesh ${Object.keys(out.mesh).length} skinned ${Object.keys(out.skinned).length} 失败 ${fail}`);
