// 离线转换（动作图解析在 animgraph.ts）：assets_riot/raw（Riot 原始文件）+ lol-model-viewer 资源 → assets_riot/public/riot/（中间格式）
// 用法: npx tsx tools/convert/convert.ts      产物和原始文件都不进 git
// 转换后的增量步骤（都在已转好的 units 上改，重跑 convert.ts 后要再跑）：add_recall_clips.ts（回城动作）、attack_chain.ts（赵信普攻接成 出招+收招 两段；npm run convert:attack）
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync, copyFileSync, statSync } from 'node:fs';
import { join, basename } from 'node:path';
import { inflateSync } from 'node:zlib';
import { parseSkn } from '../../src/assets/formats/riot/skn';
import { parseSkl, invert, mul, decompose } from '../../src/assets/formats/riot/skl';
import { parseAnm, bakeAnm } from '../../src/assets/formats/riot/anm';
import { parseTexture } from '../../src/assets/formats/riot/tex';
import { parseLMesh } from '../../src/assets/formats/lolking/lmesh';
import { parseLAnim } from '../../src/assets/formats/lolking/lanim';
import { elfHash } from '../../src/assets/formats/common/reader';
import { encodeClip, encodeCtex, CORE_CLIPS, type UnitManifest, type LogicalClip, type ClipRef, type JointDef, type SubmeshDef } from '../../src/assets/model';

const ROOT = join(import.meta.dirname, '../..');
const RAW = join(ROOT, 'assets_riot/raw');
const OUT = join(ROOT, 'assets_riot/public/riot');
const LOLKING = join(ROOT, 'research/lol-model-viewer/LOLModelViewer/LOLModelViewer/resource');
mkdirSync(join(OUT, 'tex'), { recursive: true });
const report: any[] = [];

const rd = (p: string) => new Uint8Array(readFileSync(join(RAW, p.toLowerCase())));
const has = (p: string) => !!p && existsSync(join(RAW, p.toLowerCase()));

function writeMesh(dir: string, positions: Float32Array, normals: Float32Array, uvs: Float32Array, joints: Uint16Array, weights: Float32Array, indices: Uint16Array | Uint32Array) {
  const parts = [positions, normals, uvs, joints, weights, indices];
  const names = ['position', 'normal', 'uv', 'joints', 'weights', 'index'] as const;
  const layout: any = {}; let off = 0; const chunks: Uint8Array[] = [];
  parts.forEach((a, i) => { const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); layout[names[i]] = [off, b.byteLength]; chunks.push(b); off += b.byteLength; const pad = (4 - (off % 4)) % 4; if (pad) { chunks.push(new Uint8Array(pad)); off += pad; } });
  const out = new Uint8Array(off); let p = 0; for (const c of chunks) { out.set(c, p); p += c.length; }
  writeFileSync(join(dir, 'mesh.bin'), out);
  return layout as UnitManifest['layout'];
}
/** 包围盒只统计可见子网格（建筑的破损部件藏在地下，不能算进去） */
function bounds(pos: Float32Array, indices?: ArrayLike<number>, subs?: SubmeshDef[]) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const add = (v: number) => { for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], pos[v * 3 + k]); max[k] = Math.max(max[k], pos[v * 3 + k]); } };
  if (indices && subs) { for (const s of subs) if (s.visible) for (let i = s.start; i < s.start + s.count; i++) add(indices[i]); }
  else for (let v = 0; v < pos.length / 3; v++) add(v);
  return { min, max };
}
const texCache = new Map<string, string>();
function convertTex(path: string): string | null {
  if (!path) return null; path = path.toLowerCase();
  if (texCache.has(path)) return texCache.get(path)!;
  if (!has(path)) { console.warn('  缺贴图', path); return null; }
  const t = parseTexture(rd(path));
  const name = path.replace(/^assets\/characters\//, '').replace(/\//g, '__').replace(/\.(tex|dds)$/, '') + '.ctex';
  writeFileSync(join(OUT, 'tex', name), encodeCtex(t));
  const rel = 'tex/' + name; texCache.set(path, rel); return rel;
}

// ---------- 动作图解析：逻辑动作 → anm 文件（规则见 animgraph.ts / docs/04_英雄20.md） ----------
import { resolveLogical, resolveLogicalLegacy, type Graph } from './animgraph';
const CLIP_OVERRIDE: Record<string, Partial<Record<LogicalClip, string>>> = Object.fromEntries((JSON.parse(readFileSync(join(import.meta.dirname, '../../config/champions.json'), 'utf8')).champions as { id: string; clips?: any }[]).map(c => [c.id.toLowerCase(), c.clips ?? {}]));
const trackCache = new Map<string, number>();
const trackCount = (f: string) => { if (!trackCache.has(f)) { try { trackCache.set(f, has(f) ? parseAnm(rd(f)).hashes.length : 0); } catch { trackCache.set(f, 0); } } return trackCache.get(f)!; };

function riotUnit(meta: any) {
  const id = meta.id as string; const dir = join(OUT, 'units', id); mkdirSync(dir, { recursive: true });
  const notes: string[] = []; const sourceFiles: string[] = [];
  const skl = parseSkl(rd(meta.skl)); sourceFiles.push(meta.skl);
  const skn = parseSkn(rd(meta.skn)); sourceFiles.push(meta.skn);
  const joints16 = new Uint16Array(skn.vertexCount * 4);
  for (let i = 0; i < joints16.length; i++) { const inf = skn.influences[i]; const j = skl.influences[inf]; joints16[i] = j ?? 0; if (j === undefined && skn.weights[i] > 0) notes.push('影响下标越界'); }
  const layout = writeMesh(dir, skn.positions, skn.normals, skn.uvs, joints16, skn.weights, skn.indices);
  const hide = new Set(String(meta.hide || '').split(/[,\s]+/).map((s: string) => s.trim().toLowerCase()).filter(Boolean));
  const baseTex = convertTex(meta.texture); if (meta.texture) sourceFiles.push(meta.texture);
  const ovr = new Map<string, string | null>();
  for (const o of meta.overrides ?? []) if (o.texture) { ovr.set(String(o.submesh).toLowerCase(), convertTex(o.texture)); sourceFiles.push(o.texture); }
  const submeshes: SubmeshDef[] = skn.submeshes.map(s => ({ name: s.name, start: s.iStart, count: s.iCount, visible: !hide.has(s.name.toLowerCase()), texture: ovr.get(s.name.toLowerCase()) ?? baseTex }));
  const joints: JointDef[] = skl.joints.map(j => ({ name: j.name, hash: j.hash, parent: j.parent, t: j.t, r: j.r, s: j.s, inverseBind: j.inverseBind }));
  const jointHashes = new Set(joints.map(j => j.hash));
  const clips: Partial<Record<LogicalClip, ClipRef>> = {};
  const g: Graph = meta.graph_raw ?? {};
  const allFiles = [...new Set(Object.values<any>(meta.clips ?? {}).flatMap(c => c.files))] as string[];
  for (const lc of [...CORE_CLIPS, 'death', ...(meta.kind === 'monster' ? ['spawn'] : [])] as LogicalClip[]) {
    // 英雄用 v2 规则（M0 的 5 个英雄结果与旧规则逐个核对一致）；小兵/建筑/道具保持 M0/M1 旧规则不变
    const res = meta.kind === 'champion' ? resolveLogical(g, lc, trackCount, CLIP_OVERRIDE[meta.char]?.[lc]) : resolveLogicalLegacy(g, lc, meta.kind === 'monster');
    if (!res) { if (meta.kind === 'champion' && lc !== 'death') notes.push(`${lc}: 动画图里没有对应动作`); continue; }
    if (!has(res.file)) { notes.push(`${lc}: 缺 ${res.file}`); continue; }
    const anm = parseAnm(rd(res.file));
    const matchedN = anm.hashes.filter(h => jointHashes.has(h)).length;
    // heroes20：只覆盖少数骨骼的片段（易 E 的 masteryi_spell3 是旧骨骼残留，24/90，叠到待机上也会错位）不输出，如实记为缺动作。
    // 旧 5 个英雄覆盖率都 ≥ 0.9，不触发。
    if (meta.kind === 'champion' && matchedN < 0.6 * joints.length) { notes.push(`${lc}: 动画图指向 ${basename(res.file)}，但只覆盖 ${matchedN}/${joints.length} 根骨骼（旧骨骼残留），不可用`); continue; }
    const baked = bakeAnm(anm, 30);
    const fname = `${lc}.aclip`; writeFileSync(join(dir, fname), encodeClip(baked));
    clips[lc] = { file: fname, source: res.file, sourceClip: res.clip, format: anm.kind + (anm.kind === 'compressed' ? ` v${anm.version}` : ''), fps: 30, frames: baked.frameCount, duration: anm.duration, tracks: anm.hashes.length, matched: anm.hashes.filter(h => jointHashes.has(h)).length } as ClipRef;
    const atomic = g[res.clip.split('→').pop()!];
    const evs = Object.values<any>(atomic?.mEventDataMap ?? {}).filter(e => e?.__type === 'SubmeshVisibilityEventData')
      .map(e => ({ frame: Number(e.mStartFrame ?? 0), show: (e.mShowSubmeshList ?? []) as string[], hide: (e.mHideSubmeshList ?? []) as string[] }));
    if (evs.length) clips[lc]!.submeshEvents = evs;
    sourceFiles.push(res.file);
  }
  void allFiles;
  const m: UnitManifest = {
    format: 'aram3d-unit@1', id, source: 'riot', kind: meta.kind, character: meta.char, skin: meta.skin, skinName: meta.name ?? '', skinScale: Number(meta.skinScale) || 1,
    vertexCount: skn.vertexCount, indexCount: skn.indices.length, index32: false, layout, joints, submeshes, clips, bounds: bounds(skn.positions, skn.indices, submeshes), sourceFiles: [...new Set(sourceFiles)], notes: [...new Set(notes)],
  };
  writeFileSync(join(dir, 'unit.json'), JSON.stringify(m));
  return m;
}

// ---------- lolking 备用来源 ----------
const LOLKING_KEYS: Record<string, number> = Object.fromEntries((JSON.parse(readFileSync(join(import.meta.dirname, '../../config/champions.json'), 'utf8')).champions as { id: string; lolking?: number }[])
  .filter(c => c.lolking).map(c => [c.id.toLowerCase(), c.lolking!]));
const LK_RX: Record<LogicalClip, RegExp[]> = {
  idle: [/^idle1$/, /^idle\d*$/, /^idle/], run: [/^run$/, /^run\d*$/, /^run/], attack: [/^attack1$/, /^attack\d*$/, /^attack/],
  Q: [/^spell1$/, /^spell1/], W: [/^spell2$/, /^spell2/], E: [/^spell3$/, /^spell3/], R: [/^spell4$/, /^spell4/], death: [/^death$/, /^death/],
  spawn: [], recall: [], recall_loop: [],
};
function lolkingUnit(char: string) {
  const key = LOLKING_KEYS[char]; const id = `lolking_${char}`; const dir = join(OUT, 'units', id); mkdirSync(dir, { recursive: true });
  const meshPath = join(LOLKING, 'models', `${key}_0.lmesh`);
  const lm = parseLMesh(new Uint8Array(readFileSync(meshPath)));
  const animPath = join(LOLKING, 'models', `${lm.animFile || key + '_0'}.lanim`);
  const la = parseLAnim(new Uint8Array(readFileSync(animPath)), d => new Uint8Array(inflateSync(d)));
  const joints16 = Uint16Array.from(lm.boneIdx);
  const layout = writeMesh(dir, lm.positions, lm.normals, lm.uvs, joints16, lm.weights, lm.indices);
  const pngSrc = join(LOLKING, 'textures', String(key), lm.textureFile + '.png');
  let tex: string | null = null;
  if (existsSync(pngSrc)) { tex = `tex/lolking_${key}_${lm.textureFile}.png`; copyFileSync(pngSrc, join(OUT, tex)); }
  const joints: JointDef[] = lm.bones.map(b => {
    const local = b.parent >= 0 ? mul(invert(lm.bones[b.parent].bind), b.bind) : b.bind;
    const rest = lm.version >= 2 ? decompose(b.incr) : decompose(local);
    return { name: b.name, hash: elfHash(b.name), parent: b.parent, t: rest.t, r: rest.q, s: rest.s, inverseBind: invert(b.bind) };
  });
  const nameToHash = (n: string) => elfHash(n);
  const clips: Partial<Record<LogicalClip, ClipRef>> = {};
  for (const lc of [...CORE_CLIPS, 'death'] as LogicalClip[]) {
    let c = null; for (const rx of LK_RX[lc]) { c = la.clips.find(x => rx.test(x.name)); if (c) break; }
    if (!c || !c.tracks.length) continue;
    const n = c.tracks.length, fc = c.frameCount, fps = c.fps > 1 ? c.fps : 30;
    const data = new Float32Array(fc * n * 10);
    for (let f = 0; f < fc; f++) c.tracks.forEach((t, j) => {
      const ff = Math.min(f, t.pos.length / 3 - 1); const o = (f * n + j) * 10;
      data.set(t.pos.subarray(ff * 3, ff * 3 + 3), o); data.set(t.rot.subarray(ff * 4, ff * 4 + 4), o + 3);
      if (t.scl) data.set(t.scl.subarray(ff * 3, ff * 3 + 3), o + 7); else data.set([1, 1, 1], o + 7);
    });
    const hashes = Uint32Array.from(c.tracks.map(t => nameToHash(t.bone)));
    writeFileSync(join(dir, `${lc}.aclip`), encodeClip({ fps, frameCount: fc, duration: fc / fps, hashes, data }));
    const jh = new Set(joints.map(j => j.hash));
    clips[lc] = { file: `${lc}.aclip`, source: basename(animPath), sourceClip: c.name, format: `lanim v${la.version}`, fps, frames: fc, duration: fc / fps, tracks: n, matched: [...hashes].filter(h => jh.has(h)).length };
  }
  const m: UnitManifest = {
    format: 'aram3d-unit@1', id, source: 'lolking', kind: 'champion', character: char, skin: 0, skinName: 'lol-model-viewer', skinScale: 1,
    vertexCount: lm.vertexCount, indexCount: lm.indices.length, index32: false, layout, joints,
    submeshes: lm.meshes.map(s => ({ name: s.name, start: s.iStart, count: s.iCount, visible: true, texture: tex })), clips, bounds: bounds(lm.positions),
    sourceFiles: [basename(meshPath), basename(animPath), tex ? basename(pngSrc) : ''].filter(Boolean), notes: tex ? [] : ['缺贴图 ' + pngSrc],
  };
  writeFileSync(join(dir, 'unit.json'), JSON.stringify(m));
  return m;
}

// ---------- 主流程 ----------
// M5.3：ONLY=正则 时只重转匹配的单位（index.json 里其余条目保留原样）
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const metas = readdirSync(join(RAW, '_meta')).filter(f => f.endsWith('.json') && !f.startsWith('_') && (!ONLY || ONLY.test(f))).map(f => JSON.parse(readFileSync(join(RAW, '_meta', f), 'utf8')));
const index: any[] = ONLY && existsSync(join(OUT, 'units/index.json')) ? JSON.parse(readFileSync(join(OUT, 'units/index.json'), 'utf8')).filter((e: any) => !metas.some(m => m.id === e.id)) : [];
for (const meta of metas) {
  try {
    const m = riotUnit(meta);
    index.push({ id: m.id, source: m.source, kind: m.kind, character: m.character, skin: m.skin, skinName: m.skinName, clips: Object.keys(m.clips) });
    report.push({ id: m.id, verts: m.vertexCount, tris: m.indexCount / 3, joints: m.joints.length, submeshes: m.submeshes.map(s => (s.visible ? '' : '-') + s.name).join(','), clips: Object.fromEntries(Object.entries(m.clips).map(([k, v]) => [k, `${v!.sourceClip}|${basename(v!.source)}|${v!.format}|${v!.matched}/${v!.tracks}`])), notes: m.notes });
    console.log('OK', m.id, m.vertexCount, 'v', Object.keys(m.clips).join(','), m.notes.length ? m.notes : '');
  } catch (e: any) { console.error('FAIL', meta.id, e.stack); report.push({ id: meta.id, error: String(e.message) }); }
}
for (const c of ONLY ? [] : Object.keys(LOLKING_KEYS)) {
  try { const m = lolkingUnit(c); index.push({ id: m.id, source: m.source, kind: m.kind, character: m.character, skin: 0, skinName: m.skinName, clips: Object.keys(m.clips) });
    report.push({ id: m.id, verts: m.vertexCount, joints: m.joints.length, clips: Object.fromEntries(Object.entries(m.clips).map(([k, v]) => [k, `${v!.sourceClip}|${v!.format}|${v!.matched}/${v!.tracks}`])) });
    console.log('OK', m.id, Object.keys(m.clips).join(','));
  } catch (e: any) { console.error('FAIL lolking', c, e.stack); }
}
writeFileSync(join(OUT, 'units/index.json'), JSON.stringify(index, null, 1));
writeFileSync(join(ROOT, ONLY ? 'assets_riot/convert_report_only.json' : 'assets_riot/convert_report.json'), JSON.stringify(report, null, 1));
const du = (d: string): number => readdirSync(d).reduce((a, f) => { const p = join(d, f); const s = statSync(p); return a + (s.isDirectory() ? du(p) : s.size); }, 0);
console.log(`# units ${index.length}, 产物 ${(du(OUT) / 1e6).toFixed(1)} MB (含字体/ddragon)`);
