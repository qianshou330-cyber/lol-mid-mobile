// gap B8：召唤师技能粒子包（.gap_assets/public/riot/vfx/summoners）的贴图 / 网格转运行时格式。
// 与 vfx_assets.ts 同一套转换（tex → png、scb → pmesh），只是读写都在 .gap_assets（原文件先找只读的 assets_riot/raw，再找 .gap_assets/summoners/vfx_raw），不写 assets_riot。
// 缺原文件的贴图 / 网格不写进 assets.json；summonerFx 只播放依赖齐全的系统（defs.ready）。
// 用法: npx tsx tools/convert/vfx_assets_gap.ts
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseTexture } from '../../src/assets/formats/riot/tex';
import { parseStaticMesh } from '../../src/assets/formats/riot/scb';
import { decode, png } from './png_util';

const ROOT = join(import.meta.dirname, '../..');
const RAWS = ['/workspace/aram3d/assets_riot/raw', join(ROOT, '.gap_assets/summoners/vfx_raw')];
const D = join(ROOT, '.gap_assets/public/riot/vfx/summoners'); mkdirSync(join(D, 'tex'), { recursive: true }); mkdirSync(join(D, 'mesh'), { recursive: true });
const defs = JSON.parse(readFileSync(join(D, 'defs.json'), 'utf8'));
const assetName = (p: string) => p.toLowerCase().replace(/^assets\//, '').replace(/\//g, '__').replace(/\.[^.]+$/, '');
const find = (p: string) => RAWS.map(r => join(r, p.toLowerCase())).find(f => existsSync(f));
const out: any = { tex: {}, mesh: {}, skinned: {}, carrier: {} }; let fail = 0, skip = 0;
for (const p of Object.keys(defs.assets.tex)) {
  const f = find(p); if (!f) { skip++; continue; }
  const name = `tex/${assetName(p)}.png`;
  try { if (!existsSync(join(D, name))) { const t = parseTexture(new Uint8Array(readFileSync(f))); writeFileSync(join(D, name), png(decode(t), t.width, t.height)); } out.tex[p] = name; }
  catch (e: any) { fail++; console.warn('FAIL tex', p, e.message); }
}
for (const p of Object.keys(defs.assets.scb)) {
  const f = find(p); if (!f) { skip++; continue; }
  const name = `mesh/${assetName(p)}.pmesh`;
  try {
    const m = parseStaticMesh(new Uint8Array(readFileSync(f))); const n = m.positions.length / 3;
    const head = new Uint32Array([0x48534d50, 1, n, m.colors ? 1 : 0]);
    const parts = [new Uint8Array(head.buffer), new Uint8Array(m.positions.buffer), new Uint8Array(m.uvs.buffer), ...(m.colors ? [m.colors] : [])];
    const o = new Uint8Array(parts.reduce((a, x) => a + x.length, 0)); let k = 0; for (const x of parts) { o.set(x, k); k += x.length; }
    writeFileSync(join(D, name), o); out.mesh[p] = name;
  } catch (e: any) { fail++; console.warn('FAIL scb', p, e.message); }
}
// 依赖齐全（所有贴图 / 网格都转成功）的系统才进 ready，运行时只播这些，缺图的系统不拿白块凑
const ok = new Set([...Object.keys(out.tex), ...Object.keys(out.mesh)]);
defs.ready = Object.keys(defs.systems).filter(s => {
  const deps = [...JSON.stringify(defs.systems[s]).matchAll(/"(assets\/[^"]+\.(?:tex|scb|dds))"/gi)].map(m => m[1].toLowerCase());
  return deps.every(d => ok.has(d));
});
writeFileSync(join(D, 'defs.json'), JSON.stringify(defs, null, 1));
writeFileSync(join(D, 'assets.json'), JSON.stringify(out, null, 1));
console.log(`tex ${Object.keys(out.tex).length}/${Object.keys(defs.assets.tex).length} mesh ${Object.keys(out.mesh).length}/${Object.keys(defs.assets.scb).length} 缺原文件 ${skip} 失败 ${fail}`);
console.log('ready', defs.ready.length, '/', Object.keys(defs.systems).length, defs.ready.map((s: string) => s.split('/').pop()).join(', '));
