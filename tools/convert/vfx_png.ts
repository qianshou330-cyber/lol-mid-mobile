// M4：把 heroes20 已拉好的原版特效贴图（skins/base/particles 的 .tex/.dds，见 vfx/index.json）解码成 png，
// 放到 M2 粒子系统读取的位置 assets_riot/public/riot/vfx/<champ>/<文件名>.png（与旧 5 人同一约定，spells.json 写 "<champ>/<文件名>"）。
// 只解码贴图（BC1/BC3/RGBA8 → RGBA → PNG），不解析 Riot VFX 系统定义。产物不进 git。
// 用法: npx tsx tools/convert/vfx_png.ts [英雄ID...]
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import { parseTexture } from '../../src/assets/formats/riot/tex';

const ROOT = join(import.meta.dirname, '../..');
const RAW = join(ROOT, 'assets_riot/raw'); const OUT = join(ROOT, 'assets_riot/public/riot/vfx');
const index = JSON.parse(readFileSync(join(OUT, 'index.json'), 'utf8'));
const only = process.argv.slice(2);

import { decode, png } from './png_util';
let n = 0, fail = 0; const list: Record<string, Record<string, string[]>> = {};
for (const [cid, e] of Object.entries<any>(index)) {
  if (only.length ? !only.includes(cid) : !e.skins['0']) continue;
  const low = cid.toLowerCase(); const s0 = e.skins['0']; if (!s0) continue; list[cid] = {};
  for (const [cat, files] of Object.entries<any[]>(s0.cats)) {
    list[cid][cat] = [];
    for (const f of files) {
      if (f.kind !== 'tex' || !f.src) continue; const stem = basename(f.src).replace(/\.[^.]+$/, ''); const dst = join(OUT, low, `${stem}.png`);
      list[cid][cat].push(`${stem} ${f.w ?? ''}x${f.h ?? ''}`);
      if (existsSync(dst)) continue;
      try {
        const raw = new Uint8Array(readFileSync(join(RAW, f.src)));
        mkdirSync(join(OUT, low), { recursive: true });
        if (f.src.endsWith('.png')) writeFileSync(dst, raw); else { const t = parseTexture(raw); writeFileSync(dst, png(decode(t), t.width, t.height)); }
        n++;
      } catch (err: any) { fail++; console.warn('FAIL', f.src, err.message); }
    }
  }
}
writeFileSync(join(RAW, '_meta', '_vfx_png_list.json'), JSON.stringify(list, null, 1));
console.log(`png 新写 ${n}，失败 ${fail}`);
