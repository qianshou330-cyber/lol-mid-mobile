// 生成 config/controls.json 里的 acquisitionRange：读 assets_riot/raw/cdragon/<名>.bin.json 的 Characters/<名>/CharacterRecords/Root.acquisitionRange。
// 用法：npx tsx tools/convert/acquisition_range.ts   （只改 acquisitionRange 一项，其余字段保留）
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
const ROOT = join(import.meta.dirname, '../..'); const DIR = join(ROOT, 'assets_riot/raw/cdragon'); const CFG = join(ROOT, 'config/controls.json');
const cfg = JSON.parse(readFileSync(CFG, 'utf8')); const acq: Record<string, number> = {};
for (const f of readdirSync(DIR).filter(f => /^[a-z]+\.bin\.json$/.test(f)).sort()) {
  const n = f.replace('.bin.json', ''); const d = JSON.parse(readFileSync(join(DIR, f), 'utf8'));
  const k = Object.keys(d).find(k => k.toLowerCase() === `characters/${n}/characterrecords/root`); const v = k && d[k]?.acquisitionRange;
  if (typeof v === 'number') acq[n] = v; // 只有英雄 bin 带这个字段（小兵 / 建筑 bin 文件名带下划线，已被过滤）
}
cfg.acquisitionRange = acq; writeFileSync(CFG, JSON.stringify(cfg, null, 1) + '\n'); console.log(acq);
