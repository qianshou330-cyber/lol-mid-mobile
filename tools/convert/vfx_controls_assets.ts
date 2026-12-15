// gap #7 操作反馈 vfx 包（controls）的资源转换：vfx_controls.py 列出的原版贴图 / 静态网格 → 运行时格式（和 vfx_assets.ts 同一种格式），
// 外加技能指示器的全局贴图（defs.targeterTextures）和英雄指示器贴图（targeters.json，tools/convert/targeters.py）→ png。输入 .gap_assets/controls_feedback/raw，输出 .gap_assets/public/riot/vfx/controls/（都不进 git）。
// 用法: npx tsx tools/convert/vfx_controls_assets.ts
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseTexture } from '../../src/assets/formats/riot/tex';
import { parseStaticMesh } from '../../src/assets/formats/riot/scb';
import { decode, png } from './png_util';

const ROOT = join(import.meta.dirname, '../..');
const RAW = join(ROOT, '.gap_assets/controls_feedback/raw'); const D = join(ROOT, '.gap_assets/public/riot/vfx/controls');
mkdirSync(join(D, 'tex'), { recursive: true }); mkdirSync(join(D, 'mesh'), { recursive: true });
const defs = JSON.parse(readFileSync(join(D, 'defs.json'), 'utf8'));
const assetName = (p: string) => p.toLowerCase().replace(/^assets\//, '').replace(/\//g, '__').replace(/\.[^.]+$/, '');
const rd = (p: string) => new Uint8Array(readFileSync(join(RAW, p.toLowerCase())));
const out: any = { tex: {}, mesh: {}, skinned: {}, carrier: {} }; let fail = 0;
const tgt = existsSync(join(D, 'targeters.json')) ? JSON.parse(readFileSync(join(D, 'targeters.json'), 'utf8')) : { textures: {} }; // targeters.py 拉的英雄指示器贴图
const texs = new Set<string>([...Object.keys(defs.assets.tex), ...Object.values<string>(defs.targeterTextures ?? {}), ...Object.keys(tgt.textures ?? {}).filter(k => tgt.textures[k])]);
for (const p of texs) {
  const name = `tex/${assetName(p)}.png`; out.tex[p] = name;
  if (existsSync(join(D, name))) continue;
  try { const t = parseTexture(rd(p)); writeFileSync(join(D, name), png(decode(t), t.width, t.height)); console.log('tex', p, t.width, 'x', t.height); } catch (e: any) { fail++; console.warn('FAIL tex', p, e.message); delete out.tex[p]; }
}
for (const p of Object.keys(defs.assets.scb)) {
  const name = `mesh/${assetName(p)}.pmesh`; out.mesh[p] = name;
  try {
    const m = parseStaticMesh(rd(p)); const n = m.positions.length / 3;
    const head = new Uint32Array([0x48534d50, 1, n, m.colors ? 1 : 0]);
    const parts = [new Uint8Array(head.buffer), new Uint8Array(m.positions.buffer), new Uint8Array(m.uvs.buffer), ...(m.colors ? [m.colors] : [])];
    const o = new Uint8Array(parts.reduce((a, x) => a + x.length, 0)); let k = 0; for (const x of parts) { o.set(x, k); k += x.length; }
    writeFileSync(join(D, name), o); console.log('scb', p, n);
  } catch (e: any) { fail++; console.warn('FAIL scb', p, e.message); delete out.mesh[p]; }
}
writeFileSync(join(D, 'assets.json'), JSON.stringify(out, null, 1));
console.log(`tex ${Object.keys(out.tex).length} mesh ${Object.keys(out.mesh).length} 失败 ${fail}`);
