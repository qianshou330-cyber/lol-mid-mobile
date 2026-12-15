// gap #8 死亡回放：把 UI.wad assets/ux/deathrecap/*.tex（6 张）整张解码成 png（只解码，不改像素，不进 git；裁切在前端按 bin UV 做）。
// 另外：来源头像用的小兵 / 防御塔 / 水晶 / 召唤水晶 / 泉水原版 hud *_square.tex（Map12.wad.client assets/characters/<单位>/hud/）→ units/<名>.png。
// 输入：.gap_assets/deathrecap/（wadfetch2.py 拉的原始文件）；输出 .gap_assets/public/riot/ux/deathrecap/<名>.png
// 用法: npx tsx tools/convert/deathrecap_png.ts
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { parseTexture } from '../../src/assets/formats/riot/tex';
import { decode, png } from './png_util';
const ROOT = join(import.meta.dirname, '../..');
const IN = join(ROOT, '.gap_assets/deathrecap/assets/ux/deathrecap'), OUT = join(ROOT, '.gap_assets/public/riot/ux/deathrecap'); mkdirSync(OUT, { recursive: true });
for (const f of readdirSync(IN).filter(f => f.endsWith('.tex'))) {
  const t = parseTexture(new Uint8Array(readFileSync(join(IN, f)))); const px = decode(t);
  writeFileSync(join(OUT, basename(f, '.tex') + '.png'), png(px.subarray(0, t.width * t.height * 4), t.width, t.height)); console.log(f, `${t.width}x${t.height}`);
}
const CH = join(ROOT, '.gap_assets/deathrecap/assets/characters'); const OU = join(OUT, 'units'); mkdirSync(OU, { recursive: true });
if (existsSync(CH)) for (const c of readdirSync(CH)) for (const f of readdirSync(join(CH, c, 'hud')).filter(f => f.endsWith('_square.tex'))) {
  const t = parseTexture(new Uint8Array(readFileSync(join(CH, c, 'hud', f)))); const px = decode(t);
  writeFileSync(join(OU, basename(f, '.tex') + '.png'), png(px.subarray(0, t.width * t.height * 4), t.width, t.height)); console.log(c, f, `${t.width}x${t.height}`);
}
