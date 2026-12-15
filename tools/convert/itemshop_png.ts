// gap 局内商店（itemshop 第 0 批）：把 UI.wad 的商店图集 .tex 整张解码成 png（只解码，不改像素，不进 git；裁切在前端按 bin UV 做）。
// 输入：.gap_assets/itemshop/assets/ux/itemshop/*.tex、assets/ux/lol/itemshophud-default.tex（tools/fetch/wadfetch.py 拉的原始文件）
// 输出：.gap_assets/public/riot/ux/itemshop/<名>.png
// 用法: npx tsx tools/convert/itemshop_png.ts
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { parseTexture } from '../../src/assets/formats/riot/tex';
import { decode, png } from './png_util';
const ROOT = join(import.meta.dirname, '../..');
const OUT = join(ROOT, '.gap_assets/public/riot/ux/itemshop'); mkdirSync(OUT, { recursive: true });
const IN = [join(ROOT, '.gap_assets/itemshop/assets/ux/itemshop'), join(ROOT, '.gap_assets/itemshop/assets/ux/lol')];
for (const d of IN) {
  if (!existsSync(d)) continue;
  for (const f of readdirSync(d).filter(f => f.endsWith('.tex'))) {
    const t = parseTexture(new Uint8Array(readFileSync(join(d, f)))); const px = decode(t);
    writeFileSync(join(OUT, basename(f, '.tex') + '.png'), png(px.subarray(0, t.width * t.height * 4), t.width, t.height)); console.log(f, `${t.width}x${t.height}`);
  }
}
