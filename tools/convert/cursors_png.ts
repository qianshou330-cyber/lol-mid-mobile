// 原版鼠标指针：UI.wad assets/ux/cursors/*.tga（UX/HUD/Globals/CursorConfig 引用的那些）→ png（不进 git）。只解码 TGA（类型 2 / 10，32 位 BGRA），不改像素。
// 先把 tga 拉到本地 raw 目录（调研用 CDN 按需拉取，只在转换时联网，运行时不联网）：
//   research/.venv/bin/python tools/fetch/wadfetch.py research/riot_cdn/game.manifest UI.wad.client get $(npx tsx tools/convert/cursors_png.ts --list) --out assets_riot/raw
// 再转换：npx tsx tools/convert/cursors_png.ts [raw 根目录=assets_riot/raw] [public 根目录=assets_riot/public]  → <public>/riot/ux/cursors/*.png
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { png } from './png_util';
import { CURSOR_FILES } from '../../src/input/cursorDefs';
const ROOT = join(import.meta.dirname, '../..');
if (process.argv[2] === '--list') { console.log(CURSOR_FILES.map(f => `assets/ux/cursors/${f}.tga`).join(' ')); process.exit(0); }
const RAW = process.argv[2] ?? join(ROOT, 'assets_riot/raw');
const OUT = join(process.argv[3] ?? join(ROOT, 'assets_riot/public'), 'riot/ux/cursors'); mkdirSync(OUT, { recursive: true });

export function decodeTga(b: Uint8Array) {
  const idLen = b[0], type = b[2], w = b[12] | b[13] << 8, h = b[14] | b[15] << 8, bpp = b[16], desc = b[17];
  if (b[1] !== 0 || (type !== 2 && type !== 10) || bpp !== 32) throw new Error(`unsupported tga type=${type} bpp=${bpp}`);
  const src = new Uint8Array(w * h * 4); let p = 18 + idLen, o = 0;
  if (type === 2) { src.set(b.subarray(p, p + w * h * 4)); }
  else while (o < src.length) {
    const c = b[p++], n = (c & 0x7f) + 1;
    if (c & 0x80) { for (let i = 0; i < n; i++) src.set(b.subarray(p, p + 4), o + i * 4); p += 4; }
    else { src.set(b.subarray(p, p + n * 4), o); p += n * 4; }
    o += n * 4;
  }
  const top = (desc & 0x20) !== 0, out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = top ? y : h - 1 - y;
    for (let x = 0; x < w; x++) { const s = (sy * w + x) * 4, d = (y * w + x) * 4; out[d] = src[s + 2]; out[d + 1] = src[s + 1]; out[d + 2] = src[s]; out[d + 3] = src[s + 3]; }
  }
  return { w, h, rgba: out };
}
for (const f of CURSOR_FILES) {
  const t = decodeTga(new Uint8Array(readFileSync(join(RAW, 'assets/ux/cursors', `${f}.tga`))));
  writeFileSync(join(OUT, `${f}.png`), png(t.rgba, t.w, t.h)); console.log(f, `${t.w}x${t.h}`);
}
