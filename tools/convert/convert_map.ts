/**
 * 地图离线转换（按地图 ID 参数化，Map12 / Map11 通用）：
 *   <变体>.mapgeo v17 + map<ID>.json（materials.bin 导出，见 tools/fetch/fetch_map.py）+ navgrid → 中间格式
 *   assets_riot/public/riot/map/map<ID>/{map.json, map.bin, navgrid.bin}
 *   贴图 → assets_riot/public/riot/tex/map<ID>__*.ctex；光照贴图丢掉 mip0（2048→1024）
 * 用法: npx tsx tools/convert/convert_map.ts [地图ID=12] [变体=base] [导航网格=aipath]（峡谷：11 base_srx aipath_srx_2）
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseMapgeo, readAttribute, ElemName } from '../../src/assets/formats/riot/mapgeo';
import { parseNavGrid } from '../../src/assets/formats/riot/navgrid';
import { parseTexture } from '../../src/assets/formats/riot/tex';
import { encodeCtex, type MapManifest, type MapMaterialDef, type MapBatch, type MapPlacement } from '../../src/assets/model';

const ROOT = join(import.meta.dirname, '../..');
const RAW = join(ROOT, 'assets_riot/raw');
const PUB = join(ROOT, 'assets_riot/public/riot');
const MID = process.argv[2] ? +process.argv[2] : 12; const VAR = process.argv[3] ?? 'base'; const NAV = process.argv[4] ?? 'aipath'; const M = `map${MID}`;
const OUT = join(PUB, `map/${M}`);
mkdirSync(OUT, { recursive: true }); mkdirSync(join(PUB, 'tex'), { recursive: true });
const rd = (p: string) => new Uint8Array(readFileSync(join(RAW, p)));
const notes: string[] = [];

// ---------- 贴图 ----------
const texDone = new Map<string, string>(); let texBytes = 0;
function rawPath(p: string) { p = p.toLowerCase(); return p.startsWith('{') ? '_hashed/' + p.slice(1, -1) + '.tex' : p; }
function convertTex(p: string, dropMips = 0): string | null {
  if (!p) return null; const rp = rawPath(p); const key = rp + '#' + dropMips;
  if (texDone.has(key)) return texDone.get(key)!;
  if (!existsSync(join(RAW, rp))) { notes.push('缺贴图 ' + p); return null; }
  const t = parseTexture(rd(rp));
  const d = Math.min(dropMips, t.mips.length - 1);
  const out = { width: Math.max(1, t.width >> d), height: Math.max(1, t.height >> d), format: t.format, mips: t.mips.slice(d) };
  const name = `${M}__` + rp.replace(/^assets\/maps\//, '').replace(/[\/]/g, '__').replace(/\.(tex|dds)$/, '') + (d ? `_${out.width}` : '') + '.ctex';
  const bin = encodeCtex(out); writeFileSync(join(PUB, 'tex', name), bin); texBytes += bin.length;
  const rel = 'tex/' + name; texDone.set(key, rel); return rel;
}

// ---------- 材质 ----------
const meta = JSON.parse(readFileSync(join(RAW, `_meta/${M}.json`), 'utf8'));
const materials: MapMaterialDef[] = []; const matIndex = new Map<string, number>();
function material(name: string): number {
  if (matIndex.has(name)) return matIndex.get(name)!;
  const def = meta.materials[name];
  let m: MapMaterialDef;
  if (!def) { notes.push('材质表里没有 ' + name); m = { name, kind: 'flat', diffuse: null, tint: [0.5, 0.5, 0.5, 1], alphaTest: 0, doubleSided: false, blend: false, noFog: false }; }
  else {
    const pass = def.techniques?.[0]?.passes?.[0] ?? {}; const shader: string = pass.shader ?? '';
    const samp = (n: string) => (def.samplerValues ?? []).find((s: any) => s.TextureName === n)?.texturePath ?? '';
    const param = (n: string) => (def.paramValues ?? []).find((p: any) => p.name === n);
    const kind: MapMaterialDef['kind'] = /Glow/.test(shader) ? 'glow' : /VertexDeform/.test(shader) ? 'deform' : /AlphaTest/.test(shader) ? 'alphatest' : 'flat';
    const at = param('AlphaTestValue');
    m = {
      name, kind,
      diffuse: convertTex(samp('DiffuseTexture')), glow: kind === 'glow' ? convertTex(samp('GlowTexture') || samp('DiffuseTexture')) : undefined,
      tint: param('TintColor')?.value ?? [0.5, 0.5, 0.5, 1],
      alphaTest: kind === 'alphatest' ? (at?.value?.[0] ?? at?.value ?? 0.3) : 0,
      doubleSided: pass.cullEnable === false || /DoubleSided/.test(shader),
      blend: !!pass.blendEnable && pass.srcColorBlendFactor === 6,
      noFog: !!(def.shaderMacros?.DISABLE_DEPTH_FOG || pass.shaderMacros?.DISABLE_DEPTH_FOG),
    };
    if (typeof m.alphaTest !== 'number') m.alphaTest = 0.3;
    // 开关缺省 = 开（cdtb 只在关掉时写 on:false）
    const gs = (def.switches ?? []).find((s: any) => s.name === 'USE_GRASS_TINT_MAP');
    if (gs && gs.on !== false && meta.grassTint) m.grassTint = true;
  }
  materials.push(m); matIndex.set(name, materials.length - 1); return materials.length - 1;
}

// ---------- 几何 ----------
const geo = parseMapgeo(rd(`data/maps/mapgeometry/${M}/${VAR}.mapgeo`));
const lightmaps: string[] = []; const lmIndex = new Map<string, number>();
function lightmap(p: string) {
  if (!p) return -1; if (lmIndex.has(p)) return lmIndex.get(p)!;
  const rel = convertTex(p, 1); if (!rel) return -1; lightmaps.push(rel); lmIndex.set(p, lightmaps.length - 1); return lightmaps.length - 1;
}
type Tri = { mat: number; lm: number; idx: number[]; mesh: number };
const groups = new Map<string, Tri>();
const P: number[] = [], UV: number[] = [], LUV: number[] = [], COL: number[] = [];
let vbase = 0; let skipped = 0; let nonIdentity = 0; const excluded = new Set<string>(); let excludedTris = 0;
// 环境层：mapgeo 的 visibility 是 8 位层掩码，bit0 = 基础层。峡谷（Map11）用其他位放元素龙地形变体（炼狱/山脉/海洋/云端/海克斯/化学…），
// 静态地图只取基础层；嚎哭深渊全部是 255，不受影响
let layerSkipped = 0, layerSkippedTris = 0; const dyn = new Set<string>(); let dynTris = 0;
for (const m of geo.meshes) {
  if (!(m.visibility & 1)) { layerSkipped++; layerSkippedTris += m.indexCount / 3; continue; }
  const pos = readAttribute(geo, m, ElemName.Position); if (!pos) { skipped++; continue; }
  const uv = readAttribute(geo, m, ElemName.Texcoord0); const luv = readAttribute(geo, m, ElemName.Texcoord7);
  const col = readAttribute(geo, m, ElemName.PrimaryColor);
  const T = m.transform; const ident = T.join(',') === '1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1';
  // 顶点已经是世界坐标；非单位矩阵的 10 个网格校验：顶点包围盒已落在 bbox 内则不再变换
  let apply = false;
  if (!ident) {
    nonIdentity++;
    let inside = 0; for (let v = 0; v < m.vertexCount; v++) { const x = pos.data[v * 3], y = pos.data[v * 3 + 1], z = pos.data[v * 3 + 2];
      if (x >= m.bbox.min[0] - 1 && x <= m.bbox.max[0] + 1 && y >= m.bbox.min[1] - 1 && y <= m.bbox.max[1] + 1 && z >= m.bbox.min[2] - 1 && z <= m.bbox.max[2] + 1) inside++; }
    apply = inside < m.vertexCount * 0.9;
  }
  const lm = luv && m.bakedLight.texture ? lightmap(m.bakedLight.texture) : -1;
  const [sx, sy] = m.bakedLight.scale, [bx, by] = m.bakedLight.bias;
  for (let v = 0; v < m.vertexCount; v++) {
    let x = pos.data[v * 3], y = pos.data[v * 3 + 1], z = pos.data[v * 3 + 2];
    if (apply) { const nx = x * T[0] + y * T[4] + z * T[8] + T[12], ny = x * T[1] + y * T[5] + z * T[9] + T[13], nz = x * T[2] + y * T[6] + z * T[10] + T[14]; x = nx; y = ny; z = nz; }
    P.push(x, y, z);
    UV.push(uv ? uv.data[v * 2] : 0, uv ? uv.data[v * 2 + 1] : 0);
    if (luv && lm >= 0) { LUV.push(Math.round(Math.min(1, Math.max(0, luv.data[v * 2] * sx + bx)) * 65535), Math.round(Math.min(1, Math.max(0, luv.data[v * 2 + 1] * sy + by)) * 65535)); }
    else LUV.push(0, 0);
    if (col) COL.push(...[0, 1, 2, 3].map(c => Math.round(col.data[v * 4 + c] * 255))); else COL.push(255, 255, 255, 255);
  }
  const ib = geo.indexBuffers[m.ibId];
  for (const pr of m.primitives) {
    // materials.bin 里没有定义的材质 = 活动模式（ARAM 大乱斗 Mayhem 舞台）的布景，经典嚎哭深渊不显示
    if (!meta.materials[pr.material]) { excluded.add(pr.material.split('/').pop()!); excludedTris += pr.indexCount / 3; continue; }
    // 峡谷：玩法指示（Indicator_Faelights = 守卫台妖精灯提示，M5.4 视野阶段再做）和元素龙地形的动态特效材质（SRX_*）不画；
    // 否则没有贴图的指示网格会按 TintColor 画成一块块青色色块
    const shader: string = meta.materials[pr.material]?.techniques?.[0]?.passes?.[0]?.shader ?? '';
    if (/Indicator_|SRX_/.test(shader)) { dyn.add(pr.material.split('/').pop()! + '(' + shader.split('/').pop() + ')'); dynTris += pr.indexCount / 3; continue; }
    const mat = material(pr.material); const key = mat + ':' + lm;
    let g = groups.get(key); if (!g) { g = { mat, lm, idx: [], mesh: m.id }; groups.set(key, g); }
    for (let i = pr.startIndex; i < pr.startIndex + pr.indexCount; i++) g.idx.push(ib[i] + vbase);
  }
  vbase += m.vertexCount;
}
const batches: MapBatch[] = []; const IDX: number[] = [];
for (const g of [...groups.values()].sort((a, b) => a.mat - b.mat || a.lm - b.lm)) {
  let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (const i of g.idx) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], P[i * 3 + k]); mx[k] = Math.max(mx[k], P[i * 3 + k]); }
  const center = mn.map((v, k) => (v + mx[k]) / 2); const radius = Math.hypot(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) / 2;
  batches.push({ material: g.mat, lightmap: g.lm, start: IDX.length, count: g.idx.length, minY: mn[1], maxY: mx[1], center, radius, mesh: [g.mesh] });
  for (const i of g.idx) IDX.push(i);
}

if (layerSkipped) notes.push(`跳过非基础层网格 ${layerSkipped} 个（${layerSkippedTris} 三角形，元素龙地形变体）`);
if (dyn.size) notes.push(`跳过玩法指示/元素地形动态特效材质 ${dyn.size} 个（${dynTris} 三角形）：${[...dyn].join(', ')}`);
if (excluded.size) notes.push(`跳过 ${excluded.size} 个未在 ${VAR}.materials.bin 定义的材质（Mayhem 活动布景，${excludedTris} 三角形）：${[...excluded].join(', ')}`);

// ---------- 导航格 ----------
const ng = parseNavGrid(rd(`assets/maps/navgrid/${M}/${NAV}.aimesh_ngrid`));
const nbin = new Uint8Array(ng.flags.byteLength + ng.heights.byteLength);
nbin.set(new Uint8Array(ng.flags.buffer, ng.flags.byteOffset, ng.flags.byteLength), 0);
nbin.set(new Uint8Array(ng.heights.buffer), ng.flags.byteLength);
writeFileSync(join(OUT, 'navgrid.bin'), nbin);
let walk = 0, brush = 0; for (const f of ng.flags) { if (!(f & 2)) walk++; if (f & 1) brush++; }

// ---------- 摆放 ----------
const placements: MapPlacement[] = [];
for (const p of meta.placements) {
  const t = p.transform; const pos = t[3].slice(0, 3);
  const yaw = Math.atan2(t[2][0], t[0][0]);  // 绕 Y 的旋转（LoL 坐标，行向量矩阵）
  if (p.kind === 'healthpack') { placements.push({ kind: 'healthpack', name: p.name, position: pos, yaw: 0 }); continue; }
  const m = /Characters\/([^/]+)\/Skins\/Skin(\d+)/i.exec(p.skin ?? ''); if (!m) continue;
  const unit = `${m[1].toLowerCase()}_skin${+m[2]}`;
  placements.push({ kind: 'unit', name: (p.record ?? '').split('/').slice(-3).join('/') + ' ' + p.name, unit, team: p.team ?? 100, record: p.record, position: pos, yaw });
}

// ---------- 写出 ----------
const parts: [keyof MapManifest['layout'], Uint8Array][] = [
  ['position', new Uint8Array(new Float32Array(P).buffer)], ['uv', new Uint8Array(new Float32Array(UV).buffer)],
  ['lmuv', new Uint8Array(new Uint16Array(LUV).buffer)], ['color', new Uint8Array(COL)], ['index', new Uint8Array(new Uint32Array(IDX).buffer)],
];
const layout: any = {}; let off = 0; for (const [k, b] of parts) { layout[k] = [off, b.length]; off += (b.length + 3) & ~3; }
const bin = new Uint8Array(off); for (const [k, b] of parts) bin.set(b, layout[k][0]);
writeFileSync(join(OUT, 'map.bin'), bin);
const manifest: MapManifest = {
  format: 'aram3d-map@1', id: M, source: `riot:data/maps/mapgeometry/${M}/${VAR}.mapgeo (OEGM v`  + geo.version + ')',
  vertexCount: P.length / 3, indexCount: IDX.length, layout, materials, lightmaps, batches, placements,
  bounds: { min: ng.min, max: ng.max },
  // 草色贴图覆盖范围取小地图同尺寸 14850（MapSkin MinimapBackground.mSize）；用草丛导航格校验过对位
  ...(meta.grassTint && materials.some(x => x.grassTint) ? { grassTint: { texture: convertTex(meta.grassTint)!, min: [0, 0], size: 14850 } } : {}),
  navgrid: { file: 'navgrid.bin', version: ng.version, min: ng.min, max: ng.max, cellSize: ng.cellSize, width: ng.width, height: ng.height, flagsOffset: 0, heightsOffset: ng.flags.byteLength },
  notes,
};
writeFileSync(join(OUT, 'map.json'), JSON.stringify(manifest, null, 1));
console.log(JSON.stringify({ meshes: geo.meshes.length, skipped, nonIdentity, verts: P.length / 3, tris: IDX.length / 3, batches: batches.length, materials: materials.length, lightmaps: lightmaps.length,
  mapBin: (bin.length / 1e6).toFixed(1) + 'MB', texMB: (texBytes / 1e6).toFixed(1), navgrid: `${ng.width}x${ng.height} walk=${walk} brush=${brush}`, placements: placements.length, notes }, null, 1));
