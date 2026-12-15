// 把已落地的 clarity_hudatlas.tex 整张转成 png，供技能栏框/小格/耗蓝底/冷却径向图使用（不进 git）。
// 用法: npx tsx tools/convert/abilitybar_png.ts [输出目录]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseTexture } from '../../src/assets/formats/riot/tex';
import { decode, png } from './png_util';
const ROOT = join(import.meta.dirname, '../..');
const OUT = process.argv[2] ?? join(ROOT, '.gap_assets/public/riot/ux/lol');
mkdirSync(OUT, { recursive: true });
const t = parseTexture(new Uint8Array(readFileSync(join(ROOT, 'assets_riot/raw/assets/ux/lol/clarity_hudatlas.tex'))));
const px = decode(t);
writeFileSync(join(OUT, 'clarity_hudatlas.png'), png(px, t.width, t.height));
console.log('clarity_hudatlas.png', `${t.width}x${t.height}`);
