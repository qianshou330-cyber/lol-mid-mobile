/** 资产层运行时加载：只读中间格式（unit.json / mesh.bin / *.aclip / *.ctex）。手机降级目录约定和档位上限取自 render/textures（峡谷手机版 B1）。 */
import { decodeClip, decodeCtex, type ClipData, type CtexData, type LogicalClip, type UnitManifest } from './model';
import { maybeGunzip } from './gunzip';
import { loadMapParts, type MapPart } from './mapParts';
import { maxTextureSize, MOBILE_TEX_DIR } from '../render/textures'; // textures.ts 只 import type 本文件，不成环
import { NO_RIFT } from '../app/site';

export const ASSET_ROOT = '/riot';
export interface UnitIndexEntry { id: string; source: 'riot' | 'lolking'; kind: string; character: string; skin: number; skinName: string; clips: string[] }
export interface LoadedUnit {
  manifest: UnitManifest;
  positions: Float32Array; normals: Float32Array; uvs: Float32Array; joints: Uint16Array; weights: Float32Array; indices: Uint16Array | Uint32Array;
  clips: Partial<Record<LogicalClip, ClipData>>;
}
export type LoadedTexture = { kind: 'ctex'; data: CtexData } | { kind: 'image'; image: ImageBitmap };

async function bin(url: string) { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`); return maybeGunzip(await r.arrayBuffer()); } // 生产包的二进制素材是 gzip 过的（见 gunzip.ts）
async function json<T>(url: string): Promise<T> { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`); return r.json(); }

export function loadIndex() { return json<UnitIndexEntry[]>(`${ASSET_ROOT}/units/index.json`); }

const unitCache = new Map<string, Promise<LoadedUnit>>();
export function loadUnit(id: string): Promise<LoadedUnit> {
  if (!unitCache.has(id)) {
    const p = (async () => {
    const base = `${ASSET_ROOT}/units/${id}`;
    const manifest = await json<UnitManifest>(`${base}/unit.json`);
    const buf = await bin(`${base}/mesh.bin`);
    const L = manifest.layout; const sl = (k: keyof typeof L) => buf.slice(L[k][0], L[k][0] + L[k][1]);
    const clips: LoadedUnit['clips'] = {};
    await Promise.all(Object.entries(manifest.clips).map(async ([k, c]) => { clips[k as LogicalClip] = decodeClip(await bin(`${base}/${c!.file}`)); }));
    return {
      manifest, clips,
      positions: new Float32Array(sl('position')), normals: new Float32Array(sl('normal')), uvs: new Float32Array(sl('uv')),
      joints: new Uint16Array(sl('joints')), weights: new Float32Array(sl('weights')),
      indices: manifest.index32 ? new Uint32Array(sl('index')) : new Uint16Array(sl('index')),
    };
    })();
    unitCache.set(id, p);
    // r3 回大厅堆泄漏：加载失败（reject）的 Promise 不留在缓存里，否则这个 ID 之后每次 loadUnit 都直接拿到同一个失败结果、也不会重试。
    // 只删「还是这一次的 Promise」的条目，避免误删 evictUnit 之后重新发起的新加载。返回给调用方的仍是原来的 reject，行为不变。
    p.catch(() => { if (unitCache.get(id) === p) unitCache.delete(id); });
  }
  return unitCache.get(id)!;
}
/** r3 回大厅堆泄漏：unitCache 原来只增不减，每个加载过的单位的 CPU 侧解码数据（mesh 顶点 / 骨骼索引 / 全部动作）一直留在 JS 堆里。
 *  只从 unitCache 删掉这个 ID，不释放任何 GPU 资源（共享几何 / 材质 / 贴图仍由 UnitView.evictUnused 负责）。
 *  唯一调用点：UnitView.evictUnused 删 UnitView.shared 的同一分支（live 和 pending 都为 0 才进），所以不会删掉正在 init 的单位要用的数据。
 *  删掉后这个 ID 下次 loadUnit 会重新下载 + 解码（浏览器 HTTP 缓存通常命中）。 */
export function evictUnit(id: string) { return unitCache.delete(id); }

const texCache = new Map<string, Promise<LoadedTexture>>();
/**
 * 峡谷手机版 B1（INTERFACE v1.1 §3）：手机档（maxTextureSize() > 0）时开局取一次 /riot_m512/index.json，
 * 列表里的 rel 改读 /riot_m512/<rel>（构建期已去掉 > 512 的 mip），其余照旧读 /riot/<rel>。不做「先试 riot_m512 再 404 回退」。
 * index.json 取不到（站点没带降级包）→ 只记一条警告，全部照旧读 /riot/（textures.ts 运行时仍按 512 跳 mip，只是下载量不省）。
 * 桌面 maxTextureSize() = 0：不发这个请求，行为逐字不变。
 * 现有生产包（SITE 且没带峡谷，NO_RIFT）也不发：线上包里没有 riot_m512，免得手机上多一个 404；带峡谷的生产包必须同时带 riot_m512（见 MANIFEST_CHANGE.md）。
 */
let m512: Promise<Set<string>> | null = null;
function mobileTexSet(): Promise<Set<string>> {
  return (m512 ??= fetch(`/${MOBILE_TEX_DIR}/index.json`).then(async r => {
    if (!r.ok) throw new Error(`${r.status}`);
    const j = await r.json() as { max: number; files: string[] };
    return new Set(j.files);
  }).catch(e => { console.warn(`[loader] /${MOBILE_TEX_DIR}/index.json 不可用（${e?.message ?? e}），手机贴图改读全尺寸`); return new Set<string>(); }));
}
/** 贴图缓存策略：手机档 + 带峡谷的包才读 riot_m512、才在 resolve 后释放 texCache。现有生产包（NO_RIFT）手机路径必须逐字不释放（程序 2026-12-04 审 B1 拍板）。 */
export function texCacheFlags(mobile: boolean, noRift: boolean) {
  return { useM512: mobile && !noRift, release: mobile && !noRift };
}
/**
 * 测试 / 统计用（程序要求加 fetch 计数）：
 *   used / full：ctex 走降级文件 / 全尺寸的次数（按每次真正发起的下载计）
 *   calls：loadTexture 被调用总次数；unique：不同 rel 数；repeats：非该 rel 第一次的调用（= calls − unique）
 *   fetches：真正发起下载+解码的次数（缓存未命中，含释放后再次下载）
 *   hits：命中 texCache（进行中的 promise，或未释放时已完成的条目）
 *   releasedFetches：同一 rel 在第一次 fetch 之后再次发起的下载（释放后被多处二次调用才会增加）
 */
export const mobileTexStats = { used: 0, full: 0, calls: 0, unique: 0, repeats: 0, fetches: 0, hits: 0, releasedFetches: 0 };
const texSeen = new Map<string, { calls: number; fetches: number }>();
export function texCacheSize() { return texCache.size; }
export function mobileTexSnapshot() {
  const rows = [...texSeen.entries()].map(([rel, v]) => ({ rel, calls: v.calls, fetches: v.fetches })).sort((a, b) => b.fetches - a.fetches || b.calls - a.calls);
  const mobile = maxTextureSize() > 0;
  const flags = texCacheFlags(mobile, NO_RIFT);
  return { ...mobileTexStats, cacheSize: texCache.size, noRift: NO_RIFT, mobile, ...flags, topRepeats: rows.filter(r => r.calls > 1 || r.fetches > 1), topFetches: rows.filter(r => r.fetches > 1), sampleRels: rows.slice(0, 20).map(r => r.rel) };
}
if (typeof __DEBUG_HOOKS__ !== 'undefined' && __DEBUG_HOOKS__ && typeof window !== 'undefined') {
  (window as any).__loaderTex = { snapshot: mobileTexSnapshot, loadTexture, cacheSize: texCacheSize, stats: mobileTexStats };
}
export function loadTexture(rel: string): Promise<LoadedTexture> {
  mobileTexStats.calls++;
  let rec = texSeen.get(rel);
  if (!rec) { rec = { calls: 0, fetches: 0 }; texSeen.set(rel, rec); mobileTexStats.unique++; }
  else mobileTexStats.repeats++;
  rec.calls++;
  let p = texCache.get(rel);
  if (!p) {
    const mobile = maxTextureSize() > 0;
    const { useM512, release } = texCacheFlags(mobile, NO_RIFT);
    mobileTexStats.fetches++;
    rec.fetches++;
    if (rec.fetches > 1) mobileTexStats.releasedFetches++;
    p = (async () => {
      let url = `${ASSET_ROOT}/${rel}`;
      if (useM512 && rel.endsWith('.ctex')) { if ((await mobileTexSet()).has(rel)) { url = `/${MOBILE_TEX_DIR}/${rel}`; mobileTexStats.used++; } else mobileTexStats.full++; }
      if (rel.endsWith('.ctex')) return { kind: 'ctex', data: decodeCtex(await bin(url)) } as LoadedTexture;
      const blob = await (await fetch(url)).blob();
      return { kind: 'image', image: await createImageBitmap(blob, { imageOrientation: 'none' }) } as LoadedTexture;
    })();
    texCache.set(rel, p);
    // 只在 release（手机档且 !NO_RIFT）时：resolve / 失败后把条目从缓存删掉，CtexData 不常驻 JS。调用方（mapView / unitView / billboard）自己缓存 three 纹理。
    // 现有生产包（NO_RIFT）和桌面：不删，行为与改前逐字相同。释放后同一 rel 再被 loadTexture 会再走一遍下载+解码；网络层通常命中浏览器 HTTP 缓存（transferSize=0）。
    if (release) { const q = p; q.then(() => { if (texCache.get(rel) === q) texCache.delete(rel); }, () => { if (texCache.get(rel) === q) texCache.delete(rel); }); }
  } else mobileTexStats.hits++;
  return p;
}

// ---------- 地图 ----------
import type { MapManifest } from './model';
export interface LoadedMap {
  manifest: MapManifest;
  positions: Float32Array; uvs: Float32Array; lmuvs: Uint16Array; colors: Uint8Array; indices: Uint32Array;
  navFlags: Uint16Array; navHeights: Float32Array;
}
type MapManifestWithParts = MapManifest & { parts?: MapPart[] };
/** 地图加载进度（按 gzSize 累计；只有分段加载时才有），返回取消函数。界面层要接进度条时订阅这个，不需要改 mapView。 */
const mapProgress = new Set<(loaded: number, total: number, id: string) => void>();
export function onMapProgress(cb: (loaded: number, total: number, id: string) => void) { mapProgress.add(cb); return () => { mapProgress.delete(cb); }; }
/**
 * map.json 带 parts（tools/assets/map_parts.py 生成）→ 5 段并行（mapParts.ts，并发 ≤ 5、单段重试 3 次、404 不重试、不复制第二份）；
 * 没有 parts（现有大乱斗包）→ 原来的单文件 map.bin + slice，逐字不变。
 */
export async function loadMap(id = 'map12'): Promise<LoadedMap> {
  const base = `${ASSET_ROOT}/map/${id}`;
  const manifest = await json<MapManifestWithParts>(`${base}/map.json`);
  const n = manifest.navgrid.width * manifest.navgrid.height;
  if (manifest.parts?.length) {
    const [a, nav] = await Promise.all([
      loadMapParts(base, manifest.parts, { onProgress: (l, t) => mapProgress.forEach(cb => cb(l, t, id)), onRetry: (f, k, e) => console.warn(`[loader] ${id}/${f} 第 ${k} 次重试：${e}`) }),
      bin(`${base}/${manifest.navgrid.file}`),
    ]);
    return {
      manifest, positions: a.position, uvs: a.uv, lmuvs: a.lmuv, colors: a.color, indices: a.index,
      navFlags: new Uint16Array(nav.slice(0, n * 2)), navHeights: new Float32Array(nav.slice(n * 2, n * 6)),
    };
  }
  const [buf, nav] = await Promise.all([bin(`${base}/map.bin`), bin(`${base}/${manifest.navgrid.file}`)]);
  const L = manifest.layout; const sl = (k: keyof typeof L) => buf.slice(L[k][0], L[k][0] + L[k][1]);
  return {
    manifest, positions: new Float32Array(sl('position')), uvs: new Float32Array(sl('uv')), lmuvs: new Uint16Array(sl('lmuv')),
    colors: new Uint8Array(sl('color')), indices: new Uint32Array(sl('index')),
    navFlags: new Uint16Array(nav.slice(0, n * 2)), navHeights: new Float32Array(nav.slice(n * 2, n * 6)),
  };
}
