// 正式转换步骤（post-convert，和 add_recall_clips.ts 同一类：在已转好的 unit.json 上增量改，不重转模型 / 贴图）。
// 把「Sequencer 型普攻」的各段接成一个 attack 动作（赵信：Attack1_Hit 0.27s + Attack1_Settle 1.57s = 57 帧 1.87s）。
// 原因：animgraph.ts 对 Sequencer 只取第一段，赵信普攻只剩 9 帧（0.27s，短于模拟里的前摇 0.34s），之后回待机；原版是「出招 + 收招」两段连着播。
// 只改表现层动作（unit.json 的 attack 条目 + attack.aclip），不碰模拟。25 个可上场英雄里只有赵信是这种结构（tools/convert/probe_attack_chain.ts 全列了）。
// 注意：只接概率最高的那条变体（Attack1_BASE）；赵信另两个变体（Attack2_BASE / Attack3_BASE，原版随机 35/30/35）没有接。
// **重跑 convert.ts 会把 attack 改回只有第一段，之后必须再跑本步骤**（同 add_recall_clips.ts）。
//
// 用法:
//   npx tsx tools/convert/attack_chain.ts            默认 = apply：写进 assets_riot/public/riot/units/<id>/（manifest 实际使用的路径；assets_riot 不进 git）
//   npx tsx tools/convert/attack_chain.ts --stage [目录]   只写到 .gap_assets/phonefix_units（不动 assets_riot，dev 覆盖服务器用）
//   npx tsx tools/convert/attack_chain.ts --restore  从备份恢复原文件（等价于 gaps/phonefix/restore_attack_chain.sh）
//   可加 --ch=xinzhao,… 指定英雄（默认 xinzhao）
// 幂等：产物是确定性的；目标文件 md5 已等于产物就不写；首次覆盖前把原 unit.json / attack.aclip 备份到 .gap_assets/backup_attack_chain/<id>/（已有备份不再覆盖，保证备份永远是原始文件）；
// 覆盖前后 md5 记在 .gap_assets/backup_attack_chain/log.json。
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, basename } from 'node:path';
import { parseAnm, bakeAnm } from '../../src/assets/formats/riot/anm';
import { encodeClip, type UnitManifest, type ClipRef } from '../../src/assets/model';
import { clipKey } from './animgraph';
const ROOT = join(import.meta.dirname, '../..'); const RAW = join(ROOT, 'assets_riot/raw'); const UNITS = join(ROOT, 'assets_riot/public/riot/units');
const argv = process.argv.slice(2); const STAGE = argv.includes('--stage'); const RESTORE = argv.includes('--restore');
const pos = argv.filter(a => !a.startsWith('--')); const CH = (argv.find(a => a.startsWith('--ch='))?.slice(5) ?? 'xinzhao').split(',');
const OUT = STAGE ? (pos[0] ?? join(ROOT, '.gap_assets/phonefix_units')) : UNITS; const BK = join(ROOT, '.gap_assets/backup_attack_chain'); const LOG = join(BK, 'log.json');
const md5 = (b: Uint8Array | string) => createHash('md5').update(b).digest('hex'); const md5f = (f: string) => (existsSync(f) ? md5(readFileSync(f)) : null);
const rd = (p: string) => new Uint8Array(readFileSync(join(RAW, p.toLowerCase())));
const fileOf = (g: any, name: string): string | null => { const k = clipKey(g, name); const f = k && g[k]?.mAnimationResourceData?.mAnimationFilePath; return f ? String(f).toLowerCase() : null; };
const FILES = ['unit.json', 'attack.aclip'];
const log: any = existsSync(LOG) ? JSON.parse(readFileSync(LOG, 'utf8')) : { entries: [] };
if (RESTORE) {
  for (const ch of CH) for (const skin of [0, 1]) {
    const id = `${ch}_skin${skin}`; const b = join(BK, id); if (!existsSync(join(b, 'unit.json'))) continue;
    for (const f of FILES) { const src = join(b, f); if (existsSync(src)) copyFileSync(src, join(UNITS, id, f)); }
    console.log(id, '已恢复', Object.fromEntries(FILES.map(f => [f, md5f(join(UNITS, id, f))])));
    log.entries.push({ at: new Date().toString(), id, action: 'restore', md5: Object.fromEntries(FILES.map(f => [f, md5f(join(UNITS, id, f))])) });
  }
  mkdirSync(BK, { recursive: true }); writeFileSync(LOG, JSON.stringify(log, null, 1)); process.exit(0);
}
for (const ch of CH) for (const skin of [0, 1]) {
  const id = `${ch}_skin${skin}`; const mp = join(RAW, '_meta', id + '.json'); const up = join(UNITS, id, 'unit.json'); if (!existsSync(mp) || !existsSync(up)) continue;
  const meta = JSON.parse(readFileSync(mp, 'utf8')); const g = meta.graph_raw; const m: UnitManifest = JSON.parse(readFileSync(up, 'utf8'));
  // Attack1 = Selector → 概率最高的一项（并列取第一个）→ Sequencer [Hit, Settle]（和 animgraph.ts 选到的同一条）
  const sel = g[clipKey(g, 'Attack1')!]; const pairs: any[] = (sel.mSelectorPairDataList ?? []).map((p: any, i: number) => ({ p, i })).sort((a: any, b: any) => (b.p.mProbability ?? 0) - (a.p.mProbability ?? 0) || a.i - b.i);
  const seq = g[clipKey(g, pairs[0].p.mClipName)!]; const names: string[] = seq.mClipNameList ?? []; if (names.length < 2) { console.log(id, '不是两段以上的 Sequencer，跳过'); continue; }
  const files = names.map(n => fileOf(g, n)); if (files.some(f => !f || !existsSync(join(RAW, f)))) { console.log(id, '缺文件', files); continue; }
  const jh = m.joints.map(j => j.hash); const a0 = parseAnm(rd(files[0]!));
  const baked = files.map(f => bakeAnm(parseAnm(rd(f!)), 30)); const parsed = files.map(f => parseAnm(rd(f!)));
  // 目标骨骼 = 第一段的轨道顺序；后面几段按 hash 对应，缺的轨道沿用上一段最后一帧
  const hashes = Uint32Array.from(a0.hashes); const n = hashes.length;
  let total = 0; for (const b of baked) total += b.frameCount; const data = new Float32Array(total * n * 10); let f0 = 0; let prevLast: Float32Array | null = null; const miss: number[] = [];
  baked.forEach((b, si) => {
    const idx = new Map<number, number>(); b.hashes.forEach((h, i) => idx.set(h, i));
    for (let f = 0; f < b.frameCount; f++) for (let j = 0; j < n; j++) {
      const src = idx.get(hashes[j]); const o = ((f0 + f) * n + j) * 10;
      if (src !== undefined) data.set(b.data.subarray((f * b.hashes.length + src) * 10, (f * b.hashes.length + src) * 10 + 10), o);
      else if (prevLast) { data.set(prevLast.subarray(j * 10, j * 10 + 10), o); if (f === 0) miss.push(j); }
    }
    prevLast = data.slice((f0 + b.frameCount - 1) * n * 10, (f0 + b.frameCount) * n * 10); f0 += b.frameCount;
  });
  const duration = (total - 1) / 30; // 帧是按 1/30s 逐帧烘的（相邻两段的交界帧各留一帧），时长 = (帧数-1)/30，和 bakeAnm 一致
  const clip = { fps: 30, frameCount: total, duration, hashes, data };
  const aclip = encodeClip(clip);
  const matched = [...hashes].filter(h => jh.includes(h)).length;
  m.clips.attack = { ...(m.clips.attack as ClipRef), file: 'attack.aclip', source: files.join(' + '), sourceClip: `Attack1→${pairs[0].p.mClipName}→${names.join('+')}`, frames: total, duration, tracks: n, matched, chain: files.map((f, i) => ({ file: basename(f!), duration: parsed[i].duration })) } as any;
  m.notes = [...m.notes.filter(x => !x.startsWith('attack:')), `attack: phonefix 把 Sequencer 的 ${names.length} 段（${files.map(f => basename(f!)).join(' + ')}）接成一个动作；只取概率最高的一条变体，另两条变体（Attack2/3_BASE）未接`];
  const unitJson = JSON.stringify(m); const dir = join(OUT, id); mkdirSync(dir, { recursive: true });
  const before = Object.fromEntries(FILES.map(f => [f, md5f(join(dir, f))])); const after = { 'unit.json': md5(unitJson), 'attack.aclip': md5(aclip) };
  const same = before['unit.json'] === after['unit.json'] && before['attack.aclip'] === after['attack.aclip'];
  if (!STAGE && !same) { // 备份原始文件（只备份一次，已有备份不覆盖）
    const b = join(BK, id); if (!existsSync(join(b, 'unit.json'))) { mkdirSync(b, { recursive: true }); for (const f of FILES) if (existsSync(join(dir, f))) copyFileSync(join(dir, f), join(b, f)); }
  }
  if (!same) { writeFileSync(join(dir, 'attack.aclip'), aclip); writeFileSync(join(dir, 'unit.json'), unitJson); }
  const rec = { at: new Date().toString(), id, action: STAGE ? 'stage' : 'apply', changed: !same, dir, before, after, frames: total, duration };
  if (!STAGE) { mkdirSync(BK, { recursive: true }); log.entries.push(rec); writeFileSync(LOG, JSON.stringify(log, null, 1)); }
  console.log(id, same ? '已是目标内容（幂等，未写）' : '已写入', `帧 ${total}`, `时长 ${duration.toFixed(2)}s`, `轨道 ${n}`, `匹配骨骼 ${matched}/${m.joints.length}`, `后段缺轨道 ${miss.length}`, '\n   md5 前', JSON.stringify(before), '\n   md5 后', JSON.stringify(after), '→', dir);
}
