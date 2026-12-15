// vfx/faithful 审计：把 champFx.MAP（英雄 → 技能槽 → 原版特效键）和每行注释导出成 JSON（tools/audit/vfx_fidelity.py 调用）。
// 用法：npx tsx tools/audit/dump_champfx_map.ts > map.json
import { readFileSync } from 'node:fs';
import { MAP } from '../../src/render/champFx';
const src = readFileSync(new URL('../../src/render/champFx.ts', import.meta.url), 'utf8').split('\n');
const comments: Record<string, Record<string, string>> = {};
let champ = '', inMap = false;
for (const line of src) {
  if (line.startsWith('export const MAP = {')) { inMap = true; continue; }
  if (!inMap) continue;
  if (/^};/.test(line)) break;
  const m1 = line.match(/^  (\w+): \{\s*(\/\/.*)?$/); if (m1) { champ = m1[1]; comments[champ] = { _: m1[2] ?? '' }; continue; }
  const m2 = line.match(/^    (\w+):.*?(\/\/\s*(.*))?$/); if (m2 && champ) comments[champ][m2[1]] = m2[3] ?? '';
}
process.stdout.write(JSON.stringify({ MAP, comments }));
