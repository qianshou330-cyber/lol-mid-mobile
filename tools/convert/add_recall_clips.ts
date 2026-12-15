// M5.5 第 2 批：给已转好的英雄 unit.json 增量加「回城」动作（不重转模型 / 贴图）。
// 来源：每个英雄皮肤的动画图 mClipDataMap 里的 `Recall` clip（回城法术 Items/Spells/Recall 的 mAnimationLoopName = recall）；
// Atomic 直接取；Sequencer 按名单：第一段 → recall（播一次），最后一段若文件名带 recall → recall_loop（循环），例如 锤石 [Recall_Windup, Recall_Loop]；
// 阿木木 [Taunt, Idle1] 这类末段是待机的，只有 recall = Taunt，播完回到待机。
// 动画图里没有 Recall、文件不在 assets_riot/raw、或只覆盖不到 60% 骨骼时，如实记入 unit.json notes，不拿别的动作替代。
// 动画自带的声音 / 粒子事件（例如 Ahri_Emote_Recall_Fox）是皮肤专属粒子，不在本批，只在报告里数一下。
// 用法: npx tsx tools/convert/add_recall_clips.ts [过滤词]    产物在 assets_riot/public/riot/units（不进 git）
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { parseAnm, bakeAnm } from '../../src/assets/formats/riot/anm';
import { encodeClip, type UnitManifest, type ClipRef } from '../../src/assets/model';
import { resolveClip, clipKey, type Graph } from './animgraph';

const ROOT = join(import.meta.dirname, '../..'); const RAW = join(ROOT, 'assets_riot/raw'); const UNITS = join(ROOT, 'assets_riot/public/riot/units');
const rd = (p: string) => new Uint8Array(readFileSync(join(RAW, p.toLowerCase())));
const has = (p: string) => !!p && existsSync(join(RAW, p.toLowerCase()));
const tc = new Map<string, number>();
const tracks = (f: string) => { if (!tc.has(f)) { try { tc.set(f, parseAnm(rd(f)).hashes.length); } catch { tc.set(f, 0); } } return tc.get(f)!; };
const filt = process.argv[2]; const rep: any[] = [];
function bakeTo(meta: any, m: UnitManifest, key: 'recall' | 'recall_loop', r: { clip: string; file: string }, notes: string[], row: any) {
  const anm = parseAnm(rd(r.file)); const jh = new Set(m.joints.map(j => j.hash)); const matched = anm.hashes.filter(h => jh.has(h)).length;
  if (matched < 0.6 * m.joints.length) { notes.push(`recall: ${key} 指向 ${basename(r.file)}，但只覆盖 ${matched}/${m.joints.length} 根骨骼，不可用`); row[key] = '骨骼不匹配'; return; }
  const baked = bakeAnm(anm, 30); writeFileSync(join(UNITS, meta.id, key + '.aclip'), encodeClip(baked));
  m.clips[key] = { file: key + '.aclip', source: r.file, sourceClip: r.clip, format: anm.kind + (anm.kind === 'compressed' ? ` v${anm.version}` : ''), fps: 30, frames: baked.frameCount, duration: anm.duration, tracks: anm.hashes.length, matched } as ClipRef;
  row[key] = `${basename(r.file)} ${anm.duration.toFixed(2)}s`;
}
for (const f of readdirSync(join(RAW, '_meta')).filter(f => /_skin\d+\.json$/.test(f) && !f.startsWith('_'))) {
  const meta = JSON.parse(readFileSync(join(RAW, '_meta', f), 'utf8')); if (meta.kind !== 'champion' || (filt && !meta.id.includes(filt))) continue;
  const up = join(UNITS, meta.id, 'unit.json'); if (!existsSync(up)) continue;
  const m: UnitManifest = JSON.parse(readFileSync(up, 'utf8')); const notes = m.notes.filter(n => !n.startsWith('recall:'));
  const g: Graph = meta.graph_raw ?? {}; const row: any = { id: meta.id };
  delete m.clips.recall; delete m.clips.recall_loop;
  const k = clipKey(g, 'Recall'); const c = k ? g[k] : null;
  if (!c) { notes.push('recall: 动画图里没有 Recall'); row.status = '无'; }
  else {
    // Sequencer：按名单顺序播，第一段 = recall（播一次）；最后一段文件名带 recall 才当作循环段 recall_loop（否则是 idle 一类，播完回到待机）。其余中间段不接。
    const segs: string[] = c.__type === 'SequencerClipData' ? (c.mClipNameList ?? []) : [k!];
    const rs = segs.map(n => resolveClip(g, n, 'attack', tracks));
    row.segments = rs.map(r => (r ? basename(r.file) : null));
    const first = rs[0]; const last = rs.length >= 2 ? rs[rs.length - 1] : null;
    if (!first) { notes.push('recall: Recall 的第一段解析不到文件'); row.status = '无文件'; }
    else if (!has(first.file)) { notes.push(`recall: 缺 ${first.file}`); row.status = '缺文件'; }
    else {
      bakeTo(meta, m, 'recall', first, notes, row); row.status = row.recall && !/不匹配/.test(row.recall) ? 'ok' : '骨骼不匹配';
      if (last && last.file !== first.file && /recall/i.test(basename(last.file)) && has(last.file)) bakeTo(meta, m, 'recall_loop', last, notes, row);
      if (rs.length > 2) notes.push(`recall: Recall 有 ${rs.length} 段，只接第一段和（带 recall 的）最后一段，中间段不接`);
      const atomic = g[first.clip.split('→').pop()!]; row.events = Object.values<any>(atomic?.mEventDataMap ?? {}).map(e => e?.__type).filter(Boolean);
    }
  }
  m.notes = notes; writeFileSync(up, JSON.stringify(m)); rep.push(row);
  console.log(row.id.padEnd(16), String(row.status).padEnd(8), String(row.recall ?? '').padEnd(40), String(row.recall_loop ?? ''), (row.events ?? []).length ? `[事件 ${row.events.length}]` : '');
}
writeFileSync(join(UNITS, '_recall_clips_report.json'), JSON.stringify(rep, null, 1));
