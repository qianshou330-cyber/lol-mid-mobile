// 技能特效素材离线转换（只转贴图和小模型，不解析 Riot VFX 系统定义）：
//   assets_riot/raw/_meta/_vfx_<champ>.json（fetch_vfx.py 产出）→ assets_riot/public/riot/vfx/<champ>/<皮肤目录>/*.ctex|*.png|*.pmesh
//   + assets_riot/public/riot/vfx/index.json（按英雄 / 皮肤 / 普攻·Q·W·E·R 列清单和体积）。产物不进 git。
// 用法: npx tsx tools/convert/convert_vfx.ts [英雄ID...]
// .pmesh：'PMSH' u32 ver=1, u32 vertCount, u32 hasColor；f32 position[3n]，f32 uv[2n]，(hasColor) u8 rgba[4n]。三角形按角展开、无索引。
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, basename } from 'node:path';
import { parseTexture } from '../../src/assets/formats/riot/tex';
import { parseStaticMesh } from '../../src/assets/formats/riot/scb';
import { encodeCtex } from '../../src/assets/model';

const ROOT = join(import.meta.dirname, '../..');
const RAW = join(ROOT, 'assets_riot/raw'); const OUT = join(ROOT, 'assets_riot/public/riot/vfx');
const cfg = JSON.parse(readFileSync(join(ROOT, 'config/champions.json'), 'utf8')).champions as { id: string; red: number }[];
const only = process.argv.slice(2);
const idxPath = join(OUT, 'index.json');
const index: Record<string, any> = existsSync(idxPath) ? JSON.parse(readFileSync(idxPath, 'utf8')) : {};
let fails = 0;
for (const ch of cfg) {
  if (only.length && !only.includes(ch.id)) continue;
  const metaPath = join(RAW, '_meta', `_vfx_${ch.id.toLowerCase()}.json`); if (!existsSync(metaPath)) continue;
  const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
  const entry: any = { skins: {}, unclassified: meta.unclassified };
  for (const [skin, s] of Object.entries<any>(meta.skins)) {
    const dir = join(OUT, ch.id.toLowerCase(), s.dir); mkdirSync(dir, { recursive: true });
    const cats: any = {};
    for (const [cat, files] of Object.entries<any[]>(s.files)) {
      cats[cat] = [];
      for (const f of files) {
        if (!f.ok) { cats[cat].push({ src: f.path, error: '拉取失败' }); continue; }
        const raw = new Uint8Array(readFileSync(join(RAW, f.path))); const stem = basename(f.path).replace(/\.[^.]+$/, '');
        try {
          if (/\.(scb|sco)$/.test(f.path)) {
            const m = parseStaticMesh(raw); const n = m.positions.length / 3;
            const head = new Uint32Array([0x48534d50, 1, n, m.colors ? 1 : 0]);
            const parts = [new Uint8Array(head.buffer), new Uint8Array(m.positions.buffer), new Uint8Array(m.uvs.buffer), ...(m.colors ? [m.colors] : [])];
            const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
            const name = `${stem}.pmesh`; writeFileSync(join(dir, name), out);
            cats[cat].push({ src: f.path, out: `vfx/${ch.id.toLowerCase()}/${s.dir}/${name}`, kind: 'model', tris: n / 3, materials: m.materials, bytes: out.length });
          } else if (f.path.endsWith('.png')) {
            const name = `${stem}.png`; writeFileSync(join(dir, name), raw);
            cats[cat].push({ src: f.path, out: `vfx/${ch.id.toLowerCase()}/${s.dir}/${name}`, kind: 'tex', format: 'png', bytes: raw.length });
          } else {
            const t = parseTexture(raw); const enc = encodeCtex(t); const name = `${stem}.ctex`; writeFileSync(join(dir, name), enc);
            cats[cat].push({ src: f.path, out: `vfx/${ch.id.toLowerCase()}/${s.dir}/${name}`, kind: 'tex', w: t.width, h: t.height, format: t.format, bytes: enc.length });
          }
        } catch (e: any) { fails++; cats[cat].push({ src: f.path, error: String(e.message) }); console.warn('  FAIL', f.path, e.message); }
      }
    }
    entry.skins[skin] = { dir: s.dir, cats };
  }
  index[ch.id] = entry;
  const sum = (k: string) => Object.values<any>(entry.skins).reduce((a, s: any) => a + Object.values<any[]>(s.cats).flat().filter((x: any) => x.kind === k).length, 0);
  console.log('OK', ch.id, '贴图', sum('tex'), '模型', sum('model'));
}
mkdirSync(OUT, { recursive: true }); writeFileSync(idxPath, JSON.stringify(index, null, 1));
const du = (d: string): number => readdirSync(d).reduce((a, f) => { const p = join(d, f); const s = statSync(p); return a + (s.isDirectory() ? du(p) : s.size); }, 0);
console.log(`# vfx 产物 ${(du(OUT) / 1e6).toFixed(1)} MB，失败 ${fails}`);
