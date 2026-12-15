// gap #2 手动加点：从原版 clarity_hudatlas.tex（assets_riot/raw，小地图转换时已拉好）裁出加点按钮四种状态，写 png（不进 git）。
// 区域来自 UI.wad clientstates/gameplay/ux/lol/playerframe/uibase：Player_Frame_Root/LevelUp/LevelUp0_Button/LevelUp0_Button{Default,Hover,Clicked,Disabled}
//   的 TextureData.mTextureUV（1024×1024 源分辨率；四个技能的按钮共用同一组 UV，只有位置不同）。只解码 + 裁切，不改像素。
// 用法: npx tsx tools/convert/levelup_png.ts [public 根目录=assets_riot/public]  → <根>/riot/ux/levelup/*.png
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseTexture } from '../../src/assets/formats/riot/tex';
import { decode, png } from './png_util';
const ROOT = join(import.meta.dirname, '../..');
const OUT = join(process.argv[2] ?? join(ROOT, 'assets_riot/public'), 'riot/ux/levelup'); mkdirSync(OUT, { recursive: true });
export const LEVELUP_UV: Record<string, [number, number, number, number]> = {
  default: [482, 197, 540, 253], hover: [541, 197, 599, 253], clicked: [599, 197, 657, 253], disabled: [657, 197, 715, 253],
};
const t = parseTexture(new Uint8Array(readFileSync(join(ROOT, 'assets_riot/raw/assets/ux/lol/clarity_hudatlas.tex')))); const px = decode(t);
for (const [k, [x0, y0, x1, y1]] of Object.entries(LEVELUP_UV)) {
  const w = x1 - x0, h = y1 - y0, o = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) o.set(px.subarray(((y0 + y) * t.width + x0) * 4, ((y0 + y) * t.width + x1) * 4), y * w * 4);
  writeFileSync(join(OUT, `${k}.png`), png(o, w, h)); console.log(k, `${w}x${h}`);
}
