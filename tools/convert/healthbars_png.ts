// gap 头顶血条：把 UI.wad assets/ux/floatinghealthbars/*.tex（6 张）+ lolfloatinginfobars 自动图集整张解码成 png（只解码，不改像素，不进 git）。
// 输入：.gap_assets/healthbars/（wadfetch2.py 从 UI.wad.client 拉下来的原始文件）；clarity_hudatlas.tex 用 assets_riot/raw 里已有的。
// 用法: npx tsx tools/convert/healthbars_png.ts [输入目录=.gap_assets/healthbars] [public 根目录=.gap_assets/public]
//   → <根>/riot/ux/floatinghealthbars/<名>.png
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { parseTexture } from '../../src/assets/formats/riot/tex';
import { decode, png } from './png_util';
const ROOT = join(import.meta.dirname, '../..');
const IN = process.argv[2] ?? join(ROOT, '.gap_assets/healthbars');
const OUT = join(process.argv[3] ?? join(ROOT, '.gap_assets/public'), 'riot/ux/floatinghealthbars'); mkdirSync(OUT, { recursive: true });
const FILES = ['champfhbfxatlas', 'fhbobjdeathfxatlas', 'fhbstructuredeathfxatlas', 'healthbaricons', 'spotlighthealthbaratlas', 'sylasultindicatorbg'].map(n => join(IN, 'assets/ux/floatinghealthbars', n + '.tex'));
FILES.push(join(IN, 'uiautoatlas/clientstates/gameplay/ux/lol/lolfloatinginfobars/atlas_0.tex'));
FILES.push(join(ROOT, 'assets_riot/raw/assets/ux/lol/clarity_hudatlas.tex')); // 底部状态栏血条 / 蓝条（playerframe/uibase PlayerResourceBars）
for (const f of FILES) {
  if (!existsSync(f)) { console.warn('缺', f); continue; }
  let t; try { t = parseTexture(new Uint8Array(readFileSync(f))); } catch (e) { console.warn('跳过（格式不支持，uibase 也没引用它）', basename(f), String(e)); continue; } const px = decode(t);
  const name = f.includes('uiautoatlas') ? 'lolfloatinginfobars_atlas_0' : basename(f, '.tex');
  writeFileSync(join(OUT, name + '.png'), png(px.subarray(0, t.width * t.height * 4), t.width, t.height)); console.log(name, `${t.width}x${t.height}`);
}
