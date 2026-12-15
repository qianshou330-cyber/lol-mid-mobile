// 调试：列出每个英雄皮肤的 7 个核心动作解析结果（新规则），旧 unit.json 有的话一起对比。用法: npx tsx tools/convert/probe_graph.ts [过滤词]
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { parseAnm } from '../../src/assets/formats/riot/anm';
import { resolveLogical } from './animgraph';
import { CORE_CLIPS } from '../../src/assets/model';
const ROOT = join(import.meta.dirname, '../..'); const RAW = join(ROOT, 'assets_riot/raw');
const cfg = JSON.parse(readFileSync(join(ROOT, 'config/champions.json'), 'utf8')).champions as any[];
const tc = new Map<string, number>();
const tracks = (f: string) => { if (!tc.has(f)) { try { tc.set(f, parseAnm(new Uint8Array(readFileSync(join(RAW, f)))).hashes.length); } catch { tc.set(f, 0); } } return tc.get(f)!; };
const filt = process.argv[2];
for (const f of readdirSync(join(RAW, '_meta')).filter(f => /_skin\d+\.json$/.test(f) && !f.startsWith('_'))) {
  const meta = JSON.parse(readFileSync(join(RAW, '_meta', f), 'utf8')); if (meta.kind !== 'champion' || (filt && !meta.id.includes(filt))) continue;
  const ov = cfg.find(c => c.id.toLowerCase() === meta.char)?.clips ?? {};
  const old = existsSync(join(ROOT, 'assets_riot/public/riot/units', meta.id, 'unit.json')) ? JSON.parse(readFileSync(join(ROOT, 'assets_riot/public/riot/units', meta.id, 'unit.json'), 'utf8')).clips : null;
  for (const lc of CORE_CLIPS) {
    const r = resolveLogical(meta.graph_raw ?? {}, lc, tracks, ov[lc]);
    const o = old?.[lc]?.source; const diff = old ? (o === r?.file ? '' : `  ≠ 旧 ${o ? basename(o) : '无'}`) : '';
    console.log(meta.id.padEnd(16), lc.padEnd(6), r ? `${basename(r.file).padEnd(40)} ${r.clip}  [${r.how}] ${has(r.file) ? '' : '缺文件'}` : '—— 无', diff);
  }
}
function has(f: string) { return existsSync(join(RAW, f)); }
