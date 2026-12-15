/**
 * B9 龙魂地形（只峡谷）：从本地 base_srx.mapgeo + base_srx.materials.bin（可见性控制器）导出元素层。
 * 不改 convert_map.ts 的产物（assets_riot/public/riot/map/map11/map.* 逐字节不动）。
 * 输出（Riot 派生素材，不进 git）：.gap_assets/public/riot/map/map11/srx/
 *   layers.json        各元素：新增网格批次、基础层要隐藏 / 要放出的索引区间、过渡时间（wad）、导航变化
 *   layer_<元素>.bin    新增网格几何（position f32 / uv f32 / color u8×4 / index u32 [/ 手机抽稀 index]）
 *   navdelta.json      各元素导航格变化（墙 / 草丛格下标）；来源 = ngrid_overlay（本地有文件时）或「网格投影」退路
 *   tex/*.ctex         变体材质贴图
 * 可见规则（推断，wad 字段语义未公开；见 gaps/b9/phase1/README.md）：
 *   网格可见 ⇔ (visibility & 当前层掩码) ≠ 0 且 控制器满足；当前层掩码 = 1（基础）| 1<<元素位（Map11.bin VisibilityFlagDefines.BitIndex）
 *   控制器 c406a533 = 元素掩码（末字节）命中；e21083b5 = 复合，op=3 → 成员任一满足则「不」满足，缺省 op → 任一满足；ec733fe2（男爵坑形态）不属元素，按现状。
 * 用法：npx tsx tools/convert/convert_map_layers.ts
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseMapgeo, readAttribute, ElemName, type MapMesh } from '../../src/assets/formats/riot/mapgeo';
import { parseTexture } from '../../src/assets/formats/riot/tex';
import { encodeCtex, type MapMaterialDef } from '../../src/assets/model';

const ROOT = join(import.meta.dirname, '../..');
const RAW = join(ROOT, 'assets_riot/raw');
const PUB = join(ROOT, 'assets_riot/public/riot');
const OUTREL = 'map/map11/srx';
const OUT = join(ROOT, '.gap_assets/public/riot', OUTREL);
mkdirSync(join(OUT, 'tex'), { recursive: true });
const rd = (p: string) => new Uint8Array(readFileSync(join(RAW, p)));
const notes: string[] = [];

// 元素：jungle.ts dragonTypes 名 → Map11.bin VisibilityFlagDefines（name / BitIndex / TransitionTime，wad 读数）
export const ELEMENTS = [
  { id: 'fire', flag: 'Fire', bit: 1, transition: 8 }, { id: 'earth', flag: 'earth', bit: 2, transition: 8 },
  { id: 'water', flag: 'Ocean', bit: 3, transition: 9 }, { id: 'air', flag: 'CLOUD', bit: 4, transition: 4.5 },
  { id: 'hextech', flag: 'Hextech', bit: 5, transition: 0 }, { id: 'chemtech', flag: 'Chemtech', bit: 6, transition: 0 },
] as const;
// 核对 wad：TransitionTime / BitIndex 必须与 _map11_bin.json 一致
{
  const mb = JSON.parse(readFileSync(join(RAW, '_meta/_map11_bin.json'), 'utf8'))['Maps/Shipping/Map11'];
  for (const e of ELEMENTS) { const d = mb.VisibilityFlagDefines.FlagDefinitions.find((f: any) => f.name === e.flag); if (!d || d.BitIndex !== e.bit || (d.TransitionTime ?? 0) !== e.transition) throw new Error('wad 不符 ' + e.flag); }
}

// ---------- materials.bin 控制器（只按条目长度切，不解全部字段） ----------
const mbin = readFileSync(join(RAW, 'data/maps/mapgeometry/map11/base_srx.materials.bin'));
const ents = new Map<number, { t: number; d: Buffer }>();
{
  let p = 4; const ver = mbin.readUInt32LE(p); p += 4;
  if (ver >= 2) { const n = mbin.readUInt32LE(p); p += 4; for (let i = 0; i < n; i++) { const l = mbin.readUInt16LE(p); p += 2 + l; } }
  const n = mbin.readUInt32LE(p); p += 4; const types: number[] = []; for (let i = 0; i < n; i++) { types.push(mbin.readUInt32LE(p)); p += 4; }
  for (const t of types) { const l = mbin.readUInt32LE(p), h = mbin.readUInt32LE(p + 4); ents.set(h, { t, d: mbin.subarray(p + 8, p + 4 + l) }); p += 4 + l; }
  if (p !== mbin.length) throw new Error('materials.bin 条目长度不闭合');
}
type Ctrl = (mask: number) => boolean;
const ctrlCache = new Map<number, Ctrl>();
function ctrl(h: number): Ctrl {
  if (!h) return () => true; if (ctrlCache.has(h)) return ctrlCache.get(h)!;
  const e = ents.get(h); let f: Ctrl;
  if (!e) { notes.push('控制器缺失 ' + h.toString(16)); f = () => true; }
  else if (e.t === 0xc406a533) { const m = e.d[e.d.length - 1]; f = mask => (mask & m) !== 0; }
  else if (e.t === 0xe21083b5) {
    const i = e.d.indexOf(Buffer.from([0x8a, 0x93, 0x44, 0x30])); const cnt = e.d.readUInt32LE(i + 10); const mem: Ctrl[] = [];
    let elemOnly = true;
    for (let k = 0; k < cnt; k++) { const mh = e.d.readUInt32LE(i + 14 + 4 * k); const me = ents.get(mh); if (!me || !(me.t === 0xc406a533 || me.t === 0xe21083b5)) elemOnly = false; mem.push(ctrl(mh)); }
    const j = e.d.indexOf(Buffer.from([0x6a, 0xf0, 0xd3, 0xc9])); const op = j >= 0 ? e.d.readUInt32LE(j + 5) : 0;
    // 成员里含男爵坑形态等非元素控制器 → 整个复合保持现状（不在本项范围）
    if (!elemOnly) f = () => true;
    else f = op === 3 ? mask => !mem.some(c => c(mask)) : mask => mem.some(c => c(mask));
  } else f = () => true; // ec733fe2 男爵坑形态 / 4275b121 等：与元素无关，保持现状
  ctrlCache.set(h, f); return f;
}
const visible = (m: MapMesh, mask: number) => (m.visibility & mask) !== 0 && ctrl(m.visibilityController)(mask);

// ---------- 几何 + 复刻 convert_map 的批次顺序（核对 map.json） ----------
const geo = parseMapgeo(rd('data/maps/mapgeometry/map11/base_srx.mapgeo'));
const meta = JSON.parse(readFileSync(join(RAW, '_meta/map11.json'), 'utf8'));
const shaderOf = (mat: string): string => meta.materials[mat]?.techniques?.[0]?.passes?.[0]?.shader ?? '';
const baseMap = JSON.parse(readFileSync(join(PUB, 'map/map11/map.json'), 'utf8'));
const matIdx = new Map<string, number>(); const bmat = (n: string) => { if (!matIdx.has(n)) matIdx.set(n, matIdx.size); return matIdx.get(n)!; };
type Seg = { mesh: number; off: number; count: number };
const groups = new Map<string, { mat: number; lm: number; n: number; segs: Seg[] }>();
const inBase = new Set<number>();
for (const m of geo.meshes) {
  if (!(m.visibility & 1)) continue;
  if (!readAttribute(geo, m, ElemName.Position)) continue;
  const lm = -1; // 峡谷 srx 没有光照贴图
  for (const pr of m.primitives) {
    if (!meta.materials[pr.material]) continue;
    if (/Indicator_|SRX_/.test(shaderOf(pr.material))) continue;
    const mat = bmat(pr.material); const key = mat + ':' + lm;
    let g = groups.get(key); if (!g) { g = { mat, lm, n: 0, segs: [] }; groups.set(key, g); }
    g.segs.push({ mesh: m.id, off: g.n, count: pr.indexCount }); g.n += pr.indexCount; inBase.add(m.id);
  }
}
const sorted = [...groups.values()].sort((a, b) => a.mat - b.mat || a.lm - b.lm);
const meshRanges = new Map<number, { batch: number; start: number; count: number }[]>();
{
  let start = 0;
  sorted.forEach((g, bi) => {
    const b = baseMap.batches[bi]; const name = baseMap.materials[b.material].name;
    if (b.start !== start || b.count !== g.n || name !== [...matIdx].find(([, i]) => i === g.mat)![0]) throw new Error(`批次 ${bi} 与 map.json 不符`);
    for (const s of g.segs) { const r = meshRanges.get(s.mesh) ?? []; r.push({ batch: bi, start: start + s.off, count: s.count }); meshRanges.set(s.mesh, r); }
    start += g.n;
  });
  if (sorted.length !== baseMap.batches.length) throw new Error('批次数不符');
}
console.log('基础层批次复刻 = map.json', sorted.length, '批');

// ---------- 贴图 / 材质 ----------
const texDone = new Map<string, string>(); let texBytes = 0;
function convertTex(p: string): string | null {
  if (!p) return null; const rp = p.toLowerCase(); if (texDone.has(rp)) return texDone.get(rp)!;
  if (!existsSync(join(RAW, rp))) { notes.push('缺贴图 ' + p); return null; }
  const t = parseTexture(rd(rp));
  const name = rp.replace(/^assets\/maps\//, '').replace(/[\/]/g, '__').replace(/\.(tex|dds)$/, '') + '.ctex';
  const bin = encodeCtex({ width: t.width, height: t.height, format: t.format, mips: t.mips }); writeFileSync(join(OUT, 'tex', name), bin); texBytes += bin.length;
  const rel = `${OUTREL}/tex/${name}`; texDone.set(rp, rel); return rel;
}
type LMat = MapMaterialDef & { geoOffset?: number };
const lmats: LMat[] = []; const lmIdx = new Map<string, number>();
function lmat(name: string): number {
  if (lmIdx.has(name)) return lmIdx.get(name)!;
  const def = meta.materials[name]; const pass = def?.techniques?.[0]?.passes?.[0] ?? {}; const shader: string = pass.shader ?? '';
  const samp = (...n: string[]) => { for (const k of n) { const s = (def?.samplerValues ?? []).find((x: any) => x.TextureName === k)?.texturePath; if (s) return s; } return ''; };
  const param = (n: string) => (def?.paramValues ?? []).find((p: any) => p.name === n);
  const dyn = /SRX_DynamicEffect/.test(shader), oceanBlend = /SRX_Blend_Ocean/.test(shader), deform = /VertexDeform/.test(shader);
  const decal = /Decal|Puddle/i.test(name);
  const kind: MapMaterialDef['kind'] = deform ? 'deform' : /AlphaTest/.test(shader) ? 'alphatest' : 'flat';
  const at = param('AlphaTestValue');
  const m: LMat = {
    name, kind, diffuse: convertTex(samp('DiffuseTexture', 'Diffuse_Texture')),
    // SRX_Blend_Ocean 的 Tint_Color 是负的增量色（着色器未公开），按中性 0.5 画（推断）
    tint: oceanBlend ? [0.5, 0.5, 0.5, 1] : (param('TintColor') ?? param('BaseTex_TintColor'))?.value ?? [0.5, 0.5, 0.5, 1],
    alphaTest: kind === 'alphatest' ? (at?.value?.[0] ?? at?.value ?? 0.3) : 0,
    doubleSided: pass.cullEnable === false || /DoubleSided/.test(shader),
    // 动态岩石按不透明画；贴花、水洼、海洋莲叶按半透明（推断）
    blend: oceanBlend || (dyn && decal) || (!dyn && !!pass.blendEnable && pass.srcColorBlendFactor === 6),
    noFog: !!(def?.shaderMacros?.DISABLE_DEPTH_FOG || pass.shaderMacros?.DISABLE_DEPTH_FOG),
  };
  if (typeof m.alphaTest !== 'number') m.alphaTest = 0.3;
  const gs = (def?.switches ?? []).find((s: any) => s.name === 'USE_GRASS_TINT_MAP');
  if (gs && gs.on !== false && meta.grassTint) m.grassTint = true;
  const off = param('Starting_Geo_Offset')?.value?.[0]; if (dyn && typeof off === 'number') m.geoOffset = off; // wad：SRX_DynamicEffect 升起起点（负 = 从地下升起）
  lmats.push(m); lmIdx.set(name, lmats.length - 1); return lmats.length - 1;
}

// ---------- 导航格 ----------
const NG = baseMap.navgrid; const NW = NG.width, NH = NG.height, CS = NG.cellSize; const N = NW * NH;
const nbuf = readFileSync(join(PUB, 'map/map11', NG.file));
const nflags = new Uint16Array(nbuf.buffer.slice(nbuf.byteOffset, nbuf.byteOffset + N * 2));
const nheights = new Float32Array(nbuf.buffer.slice(nbuf.byteOffset + NG.heightsOffset, nbuf.byteOffset + NG.heightsOffset + N * 4));
const WALL = 2, BRUSH = 1;
const ground = new Float32Array(N).fill(NaN); // 墙格的地面高度：周围 3 格内可走格高度中位数
for (let i = 0; i < N; i++) {
  if (!(nflags[i] & WALL)) { ground[i] = nheights[i]; continue; }
  const cx = i % NW, cz = (i / NW) | 0; const hs: number[] = [];
  for (let r = 1; r <= 4 && hs.length < 3; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue; const x = cx + dx, z = cz + dz; if (x < 0 || z < 0 || x >= NW || z >= NH) continue; const j = z * NW + x; if (!(nflags[j] & WALL)) hs.push(nheights[j]);
  }
  if (hs.length) { hs.sort((a, b) => a - b); ground[i] = hs[hs.length >> 1]; }
}
/** 网格投影：每格 3×3 采样点落在三角形 xz 内时取插值高度；返回 格 → 最高点高度 */
function project(meshIds: number[]): Map<number, number> {
  const top = new Map<number, number>();
  for (const id of meshIds) {
    const m = geo.meshes[id]; const pos = readAttribute(geo, m, ElemName.Position)!; const ib = geo.indexBuffers[m.ibId];
    for (const pr of m.primitives) for (let t = pr.startIndex; t < pr.startIndex + pr.indexCount; t += 3) {
      const v = [ib[t], ib[t + 1], ib[t + 2]].map(k => [pos.data[k * 3], pos.data[k * 3 + 1], pos.data[k * 3 + 2]]);
      const [a, b, c] = v; const minx = Math.min(a[0], b[0], c[0]), maxx = Math.max(a[0], b[0], c[0]), minz = Math.min(a[2], b[2], c[2]), maxz = Math.max(a[2], b[2], c[2]);
      const den = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]); if (Math.abs(den) < 1e-6) continue;
      const step = CS / 3;
      for (let sx = Math.floor((minx - NG.min[0]) / step) * step + NG.min[0] + step / 2; sx <= maxx; sx += step)
        for (let sz = Math.floor((minz - NG.min[2]) / step) * step + NG.min[2] + step / 2; sz <= maxz; sz += step) {
          const l1 = ((b[2] - c[2]) * (sx - c[0]) + (c[0] - b[0]) * (sz - c[2])) / den, l2 = ((c[2] - a[2]) * (sx - c[0]) + (a[0] - c[0]) * (sz - c[2])) / den, l3 = 1 - l1 - l2;
          if (l1 < 0 || l2 < 0 || l3 < 0) continue;
          const y = l1 * a[1] + l2 * b[1] + l3 * c[1]; const cx = Math.floor((sx - NG.min[0]) / CS), cz = Math.floor((sz - NG.min[2]) / CS);
          if (cx < 0 || cz < 0 || cx >= NW || cz >= NH) continue; const i = cz * NW + cx; const o = top.get(i); if (o === undefined || y > o) top.set(i, y);
        }
    }
  }
  return top;
}
const wallCells = (top: Map<number, number>, T: number) => { const s = new Set<number>(); for (const [i, y] of top) if (!Number.isNaN(ground[i]) && y > ground[i] + T) s.add(i); return s; };
function prf(pred: Set<number>, truth: (i: number) => boolean, region: Set<number>) {
  let tp = 0, fp = 0, fn = 0; for (const i of region) { const p = pred.has(i), t = truth(i); if (p && t) tp++; else if (p) fp++; else if (t) fn++; }
  const P = tp / Math.max(1, tp + fp), R = tp / Math.max(1, tp + fn); return { tp, fp, fn, precision: +P.toFixed(3), recall: +R.toFixed(3), f1: +(2 * P * R / Math.max(1e-9, P + R)).toFixed(3) };
}
const dilate = (s: Set<number>, r: number) => { const o = new Set<number>(); for (const i of s) { const cx = i % NW, cz = (i / NW) | 0; for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) { const x = cx + dx, z = cz + dz; if (x >= 0 && z >= 0 && x < NW && z < NH) o.add(z * NW + x); } } return o; };


// ---- 第 2 阶段：寻路遮罩图（CommunityDragon navmeshmask*.png，牵手 12/11 13:13 批准下载；tools/convert/navmask_sample.py 先按导航格取样）----
// 只认 wad 元素层有变化的地方：新墙块要贴着元素新网格的投影范围，放开块要贴着被隐藏旧网格的投影范围（各外扩 3 格）。
// 这样去掉：建筑占地（遮罩不画建筑）、地图边缘、以及 wad 里已经没有的旧版地形（如 Wiki V14.1 删掉的红方 Raptor 旁岩石）。
function maskDelta(name: string, nearNew0: Set<number>, nearOld0: Set<number>, MINC: number) {
  const mk = join(OUT, `navmask/${name}.cells.json`); if (!existsSync(mk)) return null;
  const MC = JSON.parse(readFileSync(mk, 'utf8')); const th = MC.align.threshold; const mv: number[] = MC.cells;
  if (MC.navgrid.width !== NW || MC.navgrid.height !== NH) throw new Error('遮罩取样的导航格尺寸不符');
  const isMW = (i: number) => mv[i] < th;
  const morphOpen = (src: Uint8Array) => { const er = new Uint8Array(N), out = new Uint8Array(N); // 3×3 开运算：去掉遮罩模糊边缘造成的 1 格宽毛边
    for (let z = 1; z < NH - 1; z++) for (let x = 1; x < NW - 1; x++) { let ok = 1; for (let dz = -1; dz <= 1 && ok; dz++) for (let dx = -1; dx <= 1 && ok; dx++) if (!src[(z + dz) * NW + x + dx]) ok = 0; er[z * NW + x] = ok; }
    for (let z = 1; z < NH - 1; z++) for (let x = 1; x < NW - 1; x++) { if (!er[z * NW + x]) continue; for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) out[(z + dz) * NW + x + dx] = src[(z + dz) * NW + x + dx]; }
    return out; };
  const comps = (src: Uint8Array) => { const seen = new Uint8Array(N), cl: number[][] = []; for (let i = 0; i < N; i++) { if (!src[i] || seen[i]) continue; const c = [i], st = [i]; seen[i] = 1; while (st.length) { const j = st.pop()!; for (const d of [1, -1, NW, -NW]) { const k = j + d; if (k >= 0 && k < N && src[k] && !seen[k]) { seen[k] = 1; st.push(k); c.push(k); } } } cl.push(c); } return cl; };
  const cxz = (c: number[]) => { let x = 0, z = 0; for (const i of c) { x += i % NW; z += (i / NW) | 0; } return [Math.round(NG.min[0] + (x / c.length + 0.5) * CS), Math.round(NG.min[2] + (z / c.length + 0.5) * CS)]; };
  const nearNew = dilate(nearNew0, 3), nearOld = dilate(nearOld0, 3);
  const rawW = new Uint8Array(N), rawO = new Uint8Array(N); for (let i = 0; i < N; i++) { const nw = !!(nflags[i] & WALL); if (isMW(i) && !nw) rawW[i] = 1; else if (!isMW(i) && nw) rawO[i] = 1; }
  const keptW: number[] = [], keptO: number[] = []; const dropW: any[] = [], dropO: any[] = [];
  for (const c of comps(morphOpen(rawW))) { if (c.length >= MINC && c.some(i => nearNew.has(i))) keptW.push(...c); else dropW.push({ cells: c.length, at: cxz(c) }); }
  for (const c of comps(morphOpen(rawO))) { if (c.length >= MINC && c.some(i => nearOld.has(i))) keptO.push(...c); else dropO.push({ cells: c.length, at: cxz(c) }); }
  { const G = nflags.slice(); for (const i of keptW) G[i] |= WALL; for (const i of keptO) G[i] &= ~WALL; const id = new Int32Array(N).fill(-1); const sz: number[] = []; // 放开格只留与主可走区连通的
    for (let i = 0; i < N; i++) { if (id[i] >= 0 || (G[i] & WALL)) continue; const c = sz.length; let n = 0; const st = [i]; id[i] = c; while (st.length) { const j = st.pop()!; n++; for (const d of [1, -1, NW, -NW]) { const k = j + d; if (k >= 0 && k < N && id[k] < 0 && !(G[k] & WALL)) { id[k] = c; st.push(k); } } } sz.push(n); }
    const main = sz.indexOf(Math.max(...sz)); const keep = keptO.filter(i => id[i] === main); dropO.push({ islandCells: keptO.length - keep.length }); keptO.length = 0; keptO.push(...keep); }
  keptW.sort((a, b) => a - b); keptO.sort((a, b) => a - b);
  return { keptW, keptO, dropW, dropO, isMW, MC };
}
// ---------- 各元素 ----------
const layers: any = {}; const navdelta: any = { format: 'aram3d-navdelta@1', navgrid: { width: NW, height: NH, cellSize: CS }, elements: {} };
const BASE_MASK = 1;
const baseHidden = geo.meshes.filter(m => inBase.has(m.id) && !visible(m, BASE_MASK)).map(m => m.id);
const rangesOf = (ids: number[]) => ids.flatMap(id => meshRanges.get(id) ?? []);
const calib: any = {};
let calibRegion = new Set<number>(); // 墙标定区域（基础层会被元素换掉的岩壁网格覆盖的格 + 1 格），遮罩图比较用同一区域
// 标定：基础层里「会被元素换掉的墙」（Krug / Gromp / 龙坑墙）本来就是导航墙 → 用它们选投影高度阈值；基础草丛网格 → 草丛覆盖方式
{
  const baseWallMeshes = geo.meshes.filter(m => inBase.has(m.id) && m.visibilityController && !visible(m, 1 | (1 << 2)) && m.primitives.some(p => /Krug|Gromp|Dragon_[AB]_MAT/.test(p.material))).map(m => m.id);
  const top = project(baseWallMeshes); const region = dilate(new Set(top.keys()), 1);
  calib.wall = { meshes: baseWallMeshes, region: region.size, byT: {} as any }; calibRegion = region;
  for (const T of [20, 40, 60, 80, 120, 160]) calib.wall.byT[T] = prf(wallCells(top, T), i => !!(nflags[i] & WALL), region);
  const best = Object.entries(calib.wall.byT).sort((a: any, b: any) => b[1].f1 - a[1].f1)[0]; calib.wall.T = +best[0];
  const brushMeshes = geo.meshes.filter(m => inBase.has(m.id) && visible(m, 1) && m.primitives.some(p => /VertexDeform_inst$/.test(p.material))).map(m => m.id);
  const btop = project(brushMeshes); const bcells = new Set([...btop.keys()].filter(i => !(nflags[i] & WALL)));
  const bregion = dilate(bcells, 2); calib.brush = { meshes: brushMeshes.length, byErode: {} as any };
  const erode = (s: Set<number>, r: number) => { if (!r) return s; const o = new Set<number>(); for (const i of s) { const cx = i % NW, cz = (i / NW) | 0; let ok = true; for (let dz = -r; dz <= r && ok; dz++) for (let dx = -r; dx <= r && ok; dx++) { const j = (cz + dz) * NW + cx + dx; if (!s.has(j)) ok = false; } if (ok) o.add(i); } return o; };
  for (const r of [0, 1]) calib.brush.byErode[r] = prf(erode(bcells, r), i => !!(nflags[i] & BRUSH), bregion);
  calib.brush.erode = calib.brush.byErode[1].f1 > calib.brush.byErode[0].f1 ? 1 : 0;
  (calib as any).erode = erode;
}
for (const E of ELEMENTS) {
  const mask = BASE_MASK | (1 << E.bit);
  const hide = geo.meshes.filter(m => inBase.has(m.id) && visible(m, BASE_MASK) && !visible(m, mask)).map(m => m.id);
  const show = baseHidden.filter(id => visible(geo.meshes[id], mask));
  const addIds = geo.meshes.filter(m => !inBase.has(m.id) && !visible(m, BASE_MASK) && visible(m, mask) && m.primitives.some(p => meta.materials[p.material] && !/Indicator_/.test(shaderOf(p.material)))).map(m => m.id);
  // 新增几何
  const P: number[] = [], UV: number[] = [], COL: number[] = [], IDX: number[] = [], IDXM: number[] = []; const batches: any[] = []; let vbase = 0;
  addIds.forEach((id, k) => {
    const m = geo.meshes[id]; const pos = readAttribute(geo, m, ElemName.Position)!; const uv = readAttribute(geo, m, ElemName.Texcoord0); const col = readAttribute(geo, m, ElemName.PrimaryColor);
    for (let v = 0; v < m.vertexCount; v++) { P.push(pos.data[v * 3], pos.data[v * 3 + 1], pos.data[v * 3 + 2]); UV.push(uv ? uv.data[v * 2] : 0, uv ? uv.data[v * 2 + 1] : 0); if (col) COL.push(...[0, 1, 2, 3].map(c => Math.round(col.data[v * 4 + c] * 255))); else COL.push(255, 255, 255, 255); }
    const ib = geo.indexBuffers[m.ibId];
    for (const pr of m.primitives) {
      if (!meta.materials[pr.material]) continue; const mat = lmat(pr.material); const start = IDX.length, mstart = IDXM.length;
      let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
      // 手机抽稀（只海洋层）：莲叶（WaterLily_B）每 3 个网格留 1 个，变大的草丛（VertexDeform_inst）每个草片（2 个三角形）隔一个留一个
      const lily = /WaterLily/.test(pr.material), brush = /VertexDeform_inst$/.test(pr.material);
      for (let i = pr.startIndex; i < pr.startIndex + pr.indexCount; i++) { const vi = ib[i] + vbase; IDX.push(vi); for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], P[vi * 3 + c]); mx[c] = Math.max(mx[c], P[vi * 3 + c]); } }
      if (E.id === 'water') {
        const keepMesh = !lily || k % 3 === 0;
        if (keepMesh) for (let t = pr.startIndex; t < pr.startIndex + pr.indexCount; t += 3) { if (brush && (((t - pr.startIndex) / 3) >> 1) % 2 === 1) continue; IDXM.push(ib[t] + vbase, ib[t + 1] + vbase, ib[t + 2] + vbase); }
      }
      const center = mn.map((v, c) => (v + mx[c]) / 2); const radius = Math.hypot(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) / 2;
      batches.push({ material: mat, mesh: id, start, count: IDX.length - start, ...(E.id === 'water' ? { mstart, mcount: IDXM.length - mstart } : {}), minY: mn[1], maxY: mx[1], center, radius });
    }
    vbase += m.vertexCount;
  });
  const parts: [string, Uint8Array][] = [['position', new Uint8Array(new Float32Array(P).buffer)], ['uv', new Uint8Array(new Float32Array(UV).buffer)], ['color', new Uint8Array(COL)], ['index', new Uint8Array(new Uint32Array(IDX).buffer)]];
  if (IDXM.length) parts.push(['indexMobile', new Uint8Array(new Uint32Array(IDXM).buffer)]);
  const layout: any = {}; let off = 0; for (const [k, b] of parts) { layout[k] = [off, b.length]; off += (b.length + 3) & ~3; }
  const bin = new Uint8Array(off); for (const [k, b] of parts) bin.set(b, layout[k][0]);
  const file = `layer_${E.id}.bin`; writeFileSync(join(OUT, file), bin);
  layers[E.id] = { flag: E.flag, bit: E.bit, transition: E.transition, file, layout, vertexCount: P.length / 3, tris: IDX.length / 3, trisMobile: IDXM.length ? IDXM.length / 3 : undefined,
    batches, hide: rangesOf(hide), show: rangesOf(show), meshes: { add: addIds, hide, show } };
  // 导航
  const nd: any = { source: 'projection', wall: [], brush: [], stats: {} };
  const ovl = { earth: 'navgrid_mountain_seasonal', water: 'navgrid_ocean_seasonal', fire: 'navgrid_infernal_seasonal', chemtech: 'navgrid_chemtech' } as Record<string, string>;
  if (ovl[E.id] && existsSync(join(RAW, `assets/maps/navgrid/${ovl[E.id]}.ngrid_overlay`))) notes.push(`${E.id}: 本地有 ${ovl[E.id]}.ngrid_overlay，但解析器未实现，仍用投影`);
  if (E.id === 'earth') {
    // 只投岩石 / 崖壁（贴花、龙坑地面不投）
    const wallMeshes = addIds.filter(id => !/Decal|Ground_/.test(geo.meshes[id].primitives[0].material)).concat(show);
    const top = project(wallMeshes); const cells = wallCells(top, calib.wall.T);
    // 新墙格去噪：4 邻接连通块 < MINC 格的丢掉（投影边缘毛刺）
    const MINC = 3; const raw = new Set([...cells].filter(i => !(nflags[i] & WALL))); const add: number[] = []; const seen = new Set<number>(); let dropped = 0;
    for (const c of raw) { if (seen.has(c)) continue; const comp = [c], st = [c]; seen.add(c); while (st.length) { const i = st.pop()!; for (const d of [1, -1, NW, -NW]) { const j = i + d; if (raw.has(j) && !seen.has(j)) { seen.add(j); st.push(j); comp.push(j); } } } if (comp.length >= MINC) add.push(...comp); else dropped += comp.length; }
    add.sort((a, b) => a - b);
    // 被隐藏的旧墙：旧墙投影有、新墙投影没有、且导航里是墙的格 → 可能变通（只统计，不放开，保守）
    const oldTop = wallCells(project(hide), calib.wall.T); let maybeOpen = 0; for (const i of oldTop) if ((nflags[i] & WALL) && !cells.has(i)) maybeOpen++;
    if (process.env.B9_DEBUG) for (const id of wallMeshes) { const t1 = wallCells(project([id]), calib.wall.T); const inAdd = add.filter(i => t1.has(i)); const tp = project([id]); if (inAdd.length) console.error('墙来源', id, geo.meshes[id].primitives[0].material.split('/').pop(), inAdd.length, JSON.stringify(inAdd.slice(0, 400).map(i => [i % NW, (i / NW) | 0, Math.round(tp.get(i)! - ground[i])]))); }
    nd.wall = add; nd.wallTop = add.map(i => Math.round(top.get(i)!));
    // 被换掉的旧墙（基础层岩壁网格被元素层隐藏）：旧墙投影是墙、新墙投影不是、导航里是墙 → 放开（推断；只放 ≥ MINC 格的连通块，地面高度取周围可走格中位数）
    // 只加不拆会把龙坑封死（山脉：新岩石堵住原入口、旧坑壁让出新入口），见 README
    const openRaw = new Set<number>(); for (const i of oldTop) if ((nflags[i] & WALL) && !cells.has(i) && !Number.isNaN(ground[i])) openRaw.add(i);
    const open: number[] = []; const seenO = new Set<number>(); let droppedO = 0;
    for (const c of openRaw) { if (seenO.has(c)) continue; const comp = [c], st = [c]; seenO.add(c); while (st.length) { const i = st.pop()!; for (const d of [1, -1, NW, -NW]) { const j = i + d; if (openRaw.has(j) && !seenO.has(j)) { seenO.add(j); st.push(j); comp.push(j); } } } if (comp.length >= MINC) open.push(...comp); else droppedO += comp.length; }
    nd.stats = { projectedCells: cells.size, newWallCells: add.length, droppedSpeckCells: dropped, oldWallCellsNotInNewProjection: maybeOpen, thresholdT: calib.wall.T };
    // 放开的格只留与主可走区连通的（不在崖壁里造孤岛）
    { const G = nflags.slice(); for (const i of add) G[i] |= WALL; for (const i of open) G[i] &= ~WALL; const id = new Int32Array(N).fill(-1); const sz: number[] = [];
      for (let i = 0; i < N; i++) { if (id[i] >= 0 || (G[i] & WALL)) continue; const c = sz.length; let n = 0; const st = [i]; id[i] = c; while (st.length) { const j = st.pop()!; n++; for (const d of [1, -1, NW, -NW]) { const k = j + d; if (k >= 0 && k < N && id[k] < 0 && !(G[k] & WALL)) { id[k] = c; st.push(k); } } } sz.push(n); }
      const main = sz.indexOf(Math.max(...sz)); const before = open.length; const keep = open.filter(i => id[i] === main); open.length = 0; open.push(...keep); nd.stats.openIslandDropped = before - keep.length; }
    open.sort((x, y) => x - y); nd.open = open; nd.openH = open.map(i => Math.round(ground[i] * 10) / 10); nd.stats.openCells = open.length; nd.stats.openDroppedSpeck = droppedO;
    // ---- 第 2 阶段：寻路遮罩图（CommunityDragon navmeshmaskmountain.png，牵手 12/11 13:13 批准下载）→ 有就用遮罩，投影留作退路（navdelta.elements.earth_projection）----
    const MD = maskDelta('navmeshmaskmountain', new Set(top.keys()), new Set(project(hide).keys()), MINC);
    if (MD) {
      const { keptW, keptO, dropW, dropO, isMW, MC } = MD;
      const proj = { ...nd, source: 'projection' }; navdelta.elements.earth_projection = proj; // 退路
      // 比较（同一套标定口径）：① 墙标定区域内，遮罩墙 vs 基础导航墙（投影 T=20 时 0.895 / 0.893）；② 以遮罩为参照，投影新墙 / 放开格的 precision / recall
      const PW = new Set<number>(nd.wall), MW = new Set<number>(keptW), PO = new Set<number>(nd.open), MO = new Set<number>(keptO);
      const allMaskWall = new Set<number>(); for (const i of calibRegion) if (isMW(i)) allMaskWall.add(i);
      const inter = (a: Set<number>, b: Set<number>) => [...a].filter(i => b.has(i)).length;
      const vsMask = (P: Set<number>, M: Set<number>) => { const tp = inter(P, M); const Pr = tp / Math.max(1, P.size), Rc = tp / Math.max(1, M.size); return { proj: P.size, mask: M.size, both: tp, projOnly: P.size - tp, maskOnly: M.size - tp, precision: +Pr.toFixed(3), recall: +Rc.toFixed(3) }; };
      const near1 = (P: Set<number>, M: Set<number>) => { const D1 = dilate(M, 1); return [...P].filter(i => D1.has(i)).length; };
      // 同口径的「遮罩本身精度」：山脉遮罩在标定区里画的是山脉形态（岩壁真被换了），所以另用炼狱遮罩（不改这些岩壁）在同一标定区量基础岩壁
      const infP = join(OUT, 'navmask/navmeshmaskinfernal.cells.json'); const infC = existsSync(infP) ? JSON.parse(readFileSync(infP, 'utf8')) : null;
      const infWall = new Set<number>(); if (infC) for (const i of calibRegion) if (infC.cells[i] < infC.align.threshold) infWall.add(i);
      const cmp = { align: MC.align, calibRegion: { mask: prf(allMaskWall, i => !!(nflags[i] & WALL), calibRegion), infernalMaskBaseWalls: infC ? prf(infWall, i => !!(nflags[i] & WALL), calibRegion) : null, projectionT20: calib.wall.byT[20] },
        newWall: { ...vsMask(PW, MW), projWithin1CellOfMask: near1(PW, MW), maskWithin1CellOfProj: near1(MW, PW) }, open: { ...vsMask(PO, MO), projWithin1CellOfMask: near1(PO, MO), maskWithin1CellOfProj: near1(MO, PO) },
        dropped: { wall: dropW, open: dropO } };
      nd.source = 'navmeshmask'; nd.wall = keptW; nd.wallTop = keptW.map(i => Math.round(top.get(i) ?? (ground[i] + 200))); nd.open = keptO; nd.openH = keptO.map(i => Math.round((Number.isNaN(ground[i]) ? nheights[i] : ground[i]) * 10) / 10);
      nd.stats = { newWallCells: keptW.length, openCells: keptO.length, maskVsProjection: cmp };
      notes.push(`earth: 用寻路遮罩图 navmeshmaskmountain.png（新墙 ${keptW.length} / 放开 ${keptO.length}），投影（新墙 ${proj.wall.length} / 放开 ${proj.open.length}）留在 earth_projection`);
    }
  }
  if (E.id === 'water') {
    const brushMeshes = addIds.filter(id => /VertexDeform_inst$/.test(geo.meshes[id].primitives[0].material)).concat(show.filter(id => /VertexDeform_inst$/.test(geo.meshes[id].primitives[0].material)));
    const top = project(brushMeshes); let cells = new Set([...top.keys()].filter(i => !(nflags[i] & WALL)));
    cells = (calib as any).erode(cells, calib.brush.erode);
    const add = [...cells].filter(i => !(nflags[i] & BRUSH)).sort((a, b) => a - b);
    nd.brush = add; nd.stats = { projectedCells: cells.size, newBrushCells: add.length, erode: calib.brush.erode, meshes: brushMeshes.length };
  }
  if (E.id === 'fire') { // 炼狱：遮罩只给默认关的残留层开关用 → 存成 fire_layer，riftTerrain 只在开关打开时应用（德邦：墙不改，默认关不影响任何东西）
    const MD = maskDelta('navmeshmaskinfernal', new Set(project(addIds.filter(id => !/Decal|Ground_/.test(geo.meshes[id].primitives[0].material))).keys()), new Set(project(hide).keys()), 3);
    if (MD) navdelta.elements.fire_layer = { source: 'navmeshmask', wall: MD.keptW, wallTop: MD.keptW.map(i => Math.round(ground[i] + 200)), brush: [], open: MD.keptO, openH: MD.keptO.map(i => Math.round((Number.isNaN(ground[i]) ? nheights[i] : ground[i]) * 10) / 10), stats: { newWallCells: MD.keptW.length, openCells: MD.keptO.length, align: MD.MC.align, dropped: { wall: MD.dropW, open: MD.dropO } } };
  }
  navdelta.elements[E.id] = nd;
}
// 安全：野怪 / 建筑摆放点不能被新墙盖住
const camps = JSON.parse(readFileSync(join(PUB, 'rules/map11.json'), 'utf8')).jungle.camps;
for (const [eid, nd] of Object.entries<any>(navdelta.elements)) {
  const pts: number[][] = []; for (const c of camps) { pts.push(c.position); for (const mm of c.members ?? []) pts.push(mm.position); }
  for (const p of baseMap.placements) pts.push([p.position[0], p.position[2]]);
  const bad = new Set<number>(); for (const [x, z] of pts) { const cx = Math.floor((x - NG.min[0]) / CS), cz = Math.floor((z - NG.min[2]) / CS); for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) bad.add((cz + dz) * NW + cx + dx); }
  const before = nd.wall.length; const keep = nd.wall.map((i: number, k: number) => [i, nd.wallTop?.[k]]).filter(([i]: number[]) => !bad.has(i));
  nd.wall = keep.map((x: number[]) => x[0]); if (nd.wallTop) nd.wallTop = keep.map((x: number[]) => x[1]);
  if (before !== nd.wall.length) notes.push(`${eid}: ${before - nd.wall.length} 个新墙格压到野怪 / 建筑点，已剔除`);
}
// 连通性：改后整张图可走格必须仍是一块（不能封死龙坑 / 野区）
for (const [eid, nd] of Object.entries<any>(navdelta.elements)) {
  if (!nd.wall.length && !nd.open?.length) continue;
  const G = nflags.slice(); for (const i of nd.wall) G[i] |= WALL; for (const i of nd.open ?? []) G[i] &= ~WALL;
  const id = new Int32Array(N).fill(-1); const sz: number[] = [];
  for (let i = 0; i < N; i++) { if (id[i] >= 0 || (G[i] & WALL)) continue; const c = sz.length; let n = 0; const st = [i]; id[i] = c; while (st.length) { const j = st.pop()!; n++; for (const d of [1, -1, NW, -NW]) { const k = j + d; if (k >= 0 && k < N && id[k] < 0 && !(G[k] & WALL)) { id[k] = c; st.push(k); } } } sz.push(n); }
  const base: number[] = []; { const id0 = new Int32Array(N).fill(-1); for (let i = 0; i < N; i++) { if (id0[i] >= 0 || (nflags[i] & WALL)) continue; const c = base.length; let n = 0; const st = [i]; id0[i] = c; while (st.length) { const j = st.pop()!; n++; for (const d of [1, -1, NW, -NW]) { const k = j + d; if (k >= 0 && k < N && id0[k] < 0 && !(nflags[k] & WALL)) { id0[k] = c; st.push(k); } } } base.push(n); } }
  nd.stats.components = { before: base.length, after: sz.length, sizesAfter: [...sz].sort((a, b) => b - a).slice(0, 5) };
  if (sz.length > base.length) notes.push(`${eid}: 改后可走区多出 ${sz.length - base.length} 块孤岛（${JSON.stringify(nd.stats.components)}）`);
}
const { erode: _e, ...calibOut } = calib as any; void _e;
writeFileSync(join(OUT, 'layers.json'), JSON.stringify({ format: 'aram3d-srx-layers@1', source: 'riot:data/maps/mapgeometry/map11/base_srx.mapgeo + base_srx.materials.bin（可见性控制器）', baseMask: 1,
  baseHide: rangesOf(baseHidden), baseHideMeshes: baseHidden, materials: lmats, elements: layers, grassTint: Object.fromEntries(ELEMENTS.map(e => [e.id, null])), notes }, null, 1));
writeFileSync(join(OUT, 'navdelta.json'), JSON.stringify({ ...navdelta, calibration: calibOut, notes }));
// 元素草色图：MapSkins/Default mAlternateAssets.mGrassTintTextureName（wad）
const lj = JSON.parse(readFileSync(join(OUT, 'layers.json'), 'utf8'));
const alt = JSON.parse(readFileSync(join(RAW, '_meta/_map11_bin.json'), 'utf8'))['Maps/Shipping/Map11/MapSkins/Default'].mAlternateAssets.mAlternateAssets;
for (const E of ELEMENTS) { const a = alt.find((x: any) => x.mVisibilityFlagName === E.flag); lj.grassTint[E.id] = a ? convertTex(a.mGrassTintTextureName) : null; }
writeFileSync(join(OUT, 'layers.json'), JSON.stringify(lj, null, 1));
console.log(JSON.stringify({ baseHidden, elements: Object.fromEntries(Object.entries<any>(layers).map(([k, v]) => [k, { add: v.meshes.add.length, hide: v.meshes.hide, show: v.meshes.show, tris: v.tris, trisMobile: v.trisMobile, nav: navdelta.elements[k].stats }])),
  calib: { wallT: calib.wall.T, wall: calib.wall.byT, brush: calib.brush }, texMB: (texBytes / 1e6).toFixed(1), notes }, null, 1));
