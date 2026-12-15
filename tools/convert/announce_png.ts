// M5.3c 中部公告横幅：把 UI.wad 里的 announcements/*.tex 和解码后的 announcementicons 图集，
// 按 classicbase bin 的 UV 裁成 png，放到 assets_riot/public/riot/hud/announce/（只解码 + 裁切，不改像素，不进 git）。
// 用法: npx tsx tools/convert/announce_png.ts
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { parseTexture } from '../../src/assets/formats/riot/tex';
import { decode, png } from './png_util';

const ROOT = join(import.meta.dirname, '../..');
const RAW = join(ROOT, 'assets_riot/raw');
const OUT = join(ROOT, 'assets_riot/public/riot/hud/announce');
mkdirSync(OUT, { recursive: true });

const tex = (p: string) => {
  const t = parseTexture(new Uint8Array(readFileSync(join(RAW, p))));
  return { w: t.width, h: t.height, px: decode(t) };
};
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const crop = (img: { w: number; h: number; px: Uint8Array }, uv: number[]) => {
  let [x0, y0, x1, y1] = uv.map(v => Math.round(v));
  x0 = clamp(x0, 0, img.w); x1 = clamp(x1, 0, img.w);
  y0 = clamp(y0, 0, img.h); y1 = clamp(y1, 0, img.h);
  const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
  const o = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) o.set(img.px.subarray(((y0 + y) * img.w + x0) * 4, ((y0 + y) * img.w + x0 + w) * 4), y * w * 4);
  return { w, h, px: o };
};
const save = (name: string, i: { w: number; h: number; px: Uint8Array }) => {
  writeFileSync(join(OUT, name), png(i.px, i.w, i.h));
  console.log(name, i.w + 'x' + i.h);
};

const CIRCLES = [
  'baron_circle', 'dragon_circle', 'dragon_circle_fire', 'dragon_circle_water', 'dragon_circle_earth',
  'dragon_circle_air', 'dragon_circle_hextech', 'dragon_circle_chemtech', 'sruriftherald_circle', 'sru_voidgrub_circle',
];
for (const n of CIRCLES) {
  const p = `assets/ux/announcements/${n}.tex`;
  if (!existsSync(join(RAW, p))) { console.warn('MISSING', p); continue; }
  save(`${n}.png`, tex(p));
}

const atlas = tex('assets/ux/announcements/announcementicons.tex');
save('announcementicons.png', atlas);
// UV 抄自 clientstates/.../announcementbanners/classicbase（见 _meta/announcement_banner_layout.json）
const CUTS: [string, number[]][] = [
  ['gold_ring', [0, 0, 80, 80]],
  ['glow_left_blue', [80, 0, 166, 94]],
  ['glow_left_red', [166, 0, 252, 94]],
  ['glow_right_red', [252, 0, 338, 94]],
  ['glow_right_blue', [338, 0, 424, 94]],
  ['glow_top_red', [482, 236, 576, 322]],
  ['glow_top_blue', [576, 236, 670, 322]],
  ['underline_blue', [684, 0, 1024, 57]],
  ['underline_void', [684, 57, 1024, 114]],
  ['underline_red', [684, 114, 1024, 171]],
  ['underline_ocean', [684, 171, 1024, 228]],
  ['underline_mountain', [684, 228, 1024, 285]],
  ['underline_infernal', [684, 285, 1024, 342]],
  ['underline_cloud', [684, 342, 1024, 399]],
  ['underline_gold', [0, 996, 257, 1018]],
  ['bg_penta_red', [0, 109, 439, 400]],
  ['bg_penta_blue', [0, 554, 439, 845]],
  ['bg_double_red', [313, 369, 648, 573]],
  ['bg_double_blue', [674, 371, 1010, 575]],
  ['bg_triple_blue', [670, 568, 1024, 722]],
  ['bg_triple_red', [266, 819, 623, 1025]],
  ['bg_quadra_blue', [645, 735, 1024, 880]],
  ['bg_quadra_red', [645, 880, 1024, 1024]],
];
for (const [n, uv] of CUTS) save(`${n}.png`, crop(atlas, uv));
console.log('done', OUT);
