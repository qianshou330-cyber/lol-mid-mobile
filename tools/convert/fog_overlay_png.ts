// M5.4：把地图 FogOfWarProperties.MutatorToTextureMap 里的 fogofwaroverlay.tex 解码成 png
// （只解码，不改像素，不进 git）。默认解 map11 Base 覆盖层，供峡谷战争迷雾渲染 / 小地图遮罩使用。
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseTexture } from '../../src/assets/formats/riot/tex';
import { decode, png } from './png_util';

const ROOT = join(import.meta.dirname, '../..');
const FILES: { raw: string; out: string }[] = [
  { raw: 'assets/maps/info/map11/fogofwaroverlay.tex', out: 'assets_riot/public/riot/map/map11/fogofwaroverlay.png' },
  { raw: 'assets/maps/info/map11/fogofwaroverlay_srx_infernal.tex', out: 'assets_riot/public/riot/map/map11/fogofwaroverlay_srx_infernal.png' },
  { raw: 'assets/maps/info/map11/fogofwaroverlay_srx_mountain.tex', out: 'assets_riot/public/riot/map/map11/fogofwaroverlay_srx_mountain.png' },
  { raw: 'assets/maps/info/map11/fogofwaroverlay_srx_ocean.tex', out: 'assets_riot/public/riot/map/map11/fogofwaroverlay_srx_ocean.png' },
  { raw: 'assets/maps/info/map11/fogofwaroverlay_srx_cloud.tex', out: 'assets_riot/public/riot/map/map11/fogofwaroverlay_srx_cloud.png' },
  { raw: 'assets/maps/info/map11/fogofwaroverlay_srx_hextech.tex', out: 'assets_riot/public/riot/map/map11/fogofwaroverlay_srx_hextech.png' },
  { raw: 'assets/maps/info/map11/fogofwaroverlay_srx_chemtech.tex', out: 'assets_riot/public/riot/map/map11/fogofwaroverlay_srx_chemtech.png' },
  { raw: 'assets/maps/info/map12/fogofwaroverlay.tex', out: 'assets_riot/public/riot/map/map12/fogofwaroverlay.png' },
];

for (const f of FILES) {
  const src = join(ROOT, 'assets_riot/raw', f.raw);
  if (!existsSync(src)) { console.warn('MISSING', f.raw); continue; }
  const t = parseTexture(new Uint8Array(readFileSync(src)));
  const px = decode(t);
  const dest = join(ROOT, f.out);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, png(px, t.width, t.height));
  // 统计一下通道，方便写着色器（不改像素）
  let aMin = 255, aMax = 0, rSum = 0, gSum = 0, bSum = 0, aSum = 0, n = t.width * t.height;
  for (let i = 0; i < px.length; i += 4) {
    rSum += px[i]; gSum += px[i + 1]; bSum += px[i + 2]; aSum += px[i + 3];
    if (px[i + 3] < aMin) aMin = px[i + 3];
    if (px[i + 3] > aMax) aMax = px[i + 3];
  }
  console.log(f.out, `${t.width}x${t.height}`, t.format,
    `rgba avg ${(rSum / n).toFixed(1)},${(gSum / n).toFixed(1)},${(bSum / n).toFixed(1)},${(aSum / n).toFixed(1)}`,
    `alpha ${aMin}..${aMax}`);
}
