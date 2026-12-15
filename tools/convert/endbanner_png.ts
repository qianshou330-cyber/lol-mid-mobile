// gap #9 胜负横幅：把原版 EoG_Victory_VFX / EoG_Defeat_VFX 用到的贴图整张解码成 png（只解码，不改像素，不进 git）。
// 输入：.gap_assets/endbanner/（wadfetch2.py 拉的原始文件）
//   UI.wad.client      assets/ux/endofgame/{eog_base,eog_defeat_base}.tex、assets/shared/particles/{eog_base_errosion,defaultcoloroverlifetime}.tex、assets/ux/endofgame/eog_base_errosion.tex
//   UI.zh_CN.wad.client assets/ux/endofgame/en_us/{victory,defeat}.tex（中文客户端的「胜利」「失败」字样，路径名仍是 en_us）
// 输出：.gap_assets/public/riot/ux/endofgame/<原路径小写，/ → _>.png
// 用法: npx tsx tools/convert/endbanner_png.ts
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseTexture } from '../../src/assets/formats/riot/tex';
import { decode, png } from './png_util';
const ROOT = join(import.meta.dirname, '../..');
const IN0 = join(ROOT, '.gap_assets/endbanner');
const IN = existsSync(join(IN0, 'assets/ux/endofgame/eog_base.tex')) ? IN0 : '/workspace/aram3d_gap/.gap_assets/endbanner';
const OUTS = [join(ROOT, '.gap_assets/public/riot/ux/endofgame'), join(ROOT, 'assets_riot/public/riot/ux/endofgame')];
for (const OUT of OUTS) mkdirSync(OUT, { recursive: true });
const FILES: [string, string][] = [
  ['assets/ux/endofgame/eog_base.tex', 'assets/ux/endofgame/eog_base.tex'],
  ['assets/ux/endofgame/eog_defeat_base.tex', 'assets/ux/endofgame/eog_defeat_base.tex'],
  ['assets/ux/endofgame/eog_base_errosion.tex', 'assets/ux/endofgame/eog_base_errosion.tex'],
  ['assets/shared/particles/eog_base_errosion.tex', 'assets/shared/particles/eog_base_errosion.tex'],
  ['assets/shared/particles/defaultcoloroverlifetime.tex', 'assets/shared/particles/defaultcoloroverlifetime.tex'],
  ['zh/assets/ux/endofgame/en_us/victory.tex', 'assets/ux/endofgame/en_us/victory.tex'],
  ['zh/assets/ux/endofgame/en_us/defeat.tex', 'assets/ux/endofgame/en_us/defeat.tex'],
  ['assets/ux/endofgame/eog_gradientmap.tex', 'assets/ux/endofgame/eog_gradientmap.tex'],
  ['assets/ux/endofgame/eog_fb_color.tex', 'assets/ux/endofgame/eog_fb_color.tex'],
  ['assets/ux/endofgame/eog_fb_subtract.tex', 'assets/ux/endofgame/eog_fb_subtract.tex'],
  ['assets/shared/particles/eog_gradientmap_2.tex', 'assets/shared/particles/eog_gradientmap_2.tex'],
];
for (const [src, path] of FILES) {
  const t = parseTexture(new Uint8Array(readFileSync(join(IN, src)))); const px = decode(t);
  const name = path.replace(/\.tex$/, '').replace(/\//g, '_') + '.png';
  const buf = png(px.subarray(0, t.width * t.height * 4), t.width, t.height);
  for (const OUT of OUTS) writeFileSync(join(OUT, name), buf);
  console.log(name, `${t.width}x${t.height}`);
}
