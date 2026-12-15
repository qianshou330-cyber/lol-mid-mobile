import * as THREE from 'three';
import type { UiLayer } from '../ui/ui';
import type { FloatingTextLayer } from '../ui/floatingText';
import type { Bloom } from '../render/bloom';
import { UnitView } from '../render/unitView';
import { cullStats } from '../render/viewCull';
import type { GlContextState } from './glContext';
/**
 * 审查性能批次：只读调试钩子（测试 README 第三节 H8 / H9 / H11），挂在 __game.perf()（只在 __DEBUG_HOOKS__ 里，生产包不带）。
 * 纯读取、按需调用时才算，不进主循环、不碰模拟。
 */
export function perfHooks(d: { renderer: THREE.WebGLRenderer; ui: UiLayer; floating: FloatingTextLayer; bloom: Bloom; gl: GlContextState; scene?: THREE.Scene }) {
  installBoneCounters();
  return () => {
    const i = d.renderer.info;
    return {
      gpu: gpuStats(d.renderer, [d.scene, d.ui.scene]), // r3 回大厅泄漏（M-6）：按来源分类的 GPU 贴图 / 几何体存量 + 骨骼贴图创建 / 释放累计 + （开了 perfGpu 才有）GL 创建点统计
      memory: { geometries: i.memory.geometries, textures: i.memory.textures }, programs: i.programs?.length ?? 0, render: { calls: i.render.calls, triangles: i.render.triangles },
      uiNodes: d.ui.nodes.size, uiButtons: d.ui.buttons.length, texCache: d.ui.texCacheSize, releaseTex: typeof d.ui.releaseTex === 'function', // P1-5 / P1-6
      floating: d.floating.poolStats(), // P1-4：{ live, free, created, reused }
      bloom: d.bloom.o.enabled, // P1-1
      cull: { ...cullStats }, pose: { ...UnitView.poseStats }, // P1-2：上一帧在屏 / 离屏视图数；累计骨骼采样 / 跳过次数
      glLost: d.gl.lost, glLostCount: d.gl.count, // P1-8
      uploads: uploadStats(), // 审查复测 M-2：贴图上传追踪（__game.perfUploads.start() 之后才有数据；没开 = null）
    };
  };
}


/**
 * r3 回大厅泄漏（M-6）：GPU 存量按来源分类，只读、按需（perf() 被调用时才遍历，不进主循环）。
 * 做法：遍历 3D 场景 + HUD 场景，收集「可达」的贴图 / 几何体，按种类归类（骨骼贴图 / 图片 / 画布 / 数据 / 压缩 / 渲染目标 / 其它，图片按路径末两段）；
 * renderer.info.memory 里减去可达部分 = 「不可达估计」（unreach）：已经摘出场景、却没 dispose 的资源会堆在这里，回大厅往返每轮对比 unreach 的增量就能看出泄漏（RT / 单例预热件是常数项）。
 * 贴图按真实 GL 纹理去重（克隆共享同一张 GL 纹理）；reachable 里包含「已建但本帧没上传过」的对象，所以只看往返之间的差值，不看绝对值。
 * bone：Skeleton.computeBoneTexture / dispose 的累计次数（created - disposed = 存活骨骼贴图，应 ≈ 当前可见蒙皮单位数，往返后不增长）。
 */
const boneCnt = { created: 0, disposed: 0, installed: false };
function installBoneCounters() {
  if (boneCnt.installed) return; boneCnt.installed = true;
  const P = THREE.Skeleton.prototype as unknown as { computeBoneTexture: () => unknown; dispose: () => void; boneTexture: unknown };
  const c0 = P.computeBoneTexture, d0 = P.dispose;
  P.computeBoneTexture = function (this: { boneTexture: unknown }) { boneCnt.created++; return c0.call(this); };
  P.dispose = function (this: { boneTexture: unknown }) { if (this.boneTexture) boneCnt.disposed++; return d0.call(this); };
}
function texKind(t: THREE.Texture): string {
  const x = t as THREE.Texture & { isDataTexture?: boolean; isCanvasTexture?: boolean; isCompressedTexture?: boolean; isRenderTargetTexture?: boolean; isFramebufferTexture?: boolean; image?: { src?: string; width?: number; height?: number; dataset?: Record<string, string> } };
  if (x.isRenderTargetTexture) return 'rt'; if (x.isFramebufferTexture) return 'framebuffer';
  if (x.isCanvasTexture) return 'canvas:' + (x.image?.dataset?.tex ?? (x.image?.width ?? 0) + 'x' + (x.image?.height ?? 0));
  if (x.isCompressedTexture) return 'compressed ' + (x.image?.width ?? '?') + 'x' + (x.image?.height ?? '?');
  if (x.isDataTexture) return 'data ' + (x.image?.width ?? '?') + 'x' + (x.image?.height ?? '?');
  const s = x.image?.src; return s ? 'img:' + s.split('?')[0].split('/').slice(-2).join('/') : 'other';
}
function gpuStats(renderer: THREE.WebGLRenderer, roots: (THREE.Object3D | undefined)[]) {
  const props = (renderer as unknown as { properties: { get(o: unknown): { __webglTexture?: unknown } } }).properties;
  const glTex = new Map<unknown, string>(); const geos = new Set<THREE.BufferGeometry>(); let skinned = 0, boneTexAlive = 0; const geoType: Record<string, number> = {};
  const addTex = (t: unknown, kind?: string) => { const tt = t as THREE.Texture | null; if (!tt || !(tt as THREE.Texture).isTexture) return; const gl = props.get(tt).__webglTexture; if (!gl) return; if (!glTex.has(gl)) glTex.set(gl, kind ?? texKind(tt)); };
  const seenMat = new Set<THREE.Material>();
  for (const r of roots) r?.traverse(o => {
    const m = o as THREE.Mesh & { isSkinnedMesh?: boolean; skeleton?: THREE.Skeleton };
    if (m.geometry && !geos.has(m.geometry)) { geos.add(m.geometry); geoType[m.geometry.type] = (geoType[m.geometry.type] ?? 0) + 1; }
    if (m.isSkinnedMesh && m.skeleton) { skinned++; if (m.skeleton.boneTexture) { boneTexAlive++; addTex(m.skeleton.boneTexture, 'bone'); } }
    for (const mat of (Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) as THREE.Material[]) {
      if (seenMat.has(mat)) continue; seenMat.add(mat);
      for (const v of Object.values(mat as unknown as Record<string, unknown>)) if ((v as THREE.Texture)?.isTexture) addTex(v);
      const U = (mat as THREE.ShaderMaterial).uniforms; if (U) for (const u of Object.values(U)) if ((u?.value as THREE.Texture)?.isTexture) addTex(u.value);
    }
  });
  const kinds: Record<string, number> = {}; for (const k of glTex.values()) { const key = k.startsWith('img:') ? 'img' : k.split(' ')[0].split(':')[0]; kinds[key] = (kinds[key] ?? 0) + 1; }
  const names: Record<string, number> = {}; for (const k of glTex.values()) names[k] = (names[k] ?? 0) + 1;
  const top = Object.entries(names).sort((a, b) => b[1] - a[1]).slice(0, 16);
  const mem = renderer.info.memory;
  return {
    textures: { total: mem.textures, reachable: glTex.size, unreach: mem.textures - glTex.size, byKind: kinds, top },
    geometries: { total: mem.geometries, reachable: geos.size, unreach: mem.geometries - geos.size, byType: geoType },
    skinned: { meshes: skinned, boneTexAlive }, bone: { created: boneCnt.created, disposed: boneCnt.disposed, alive: boneCnt.created - boneCnt.disposed },
    trace: glTrace.on ? { sec: Math.round(performance.now() - glTrace.t0) / 1000, created: glTrace.created, deleted: glTrace.deleted, sites: [...glTrace.sites.entries()].sort((a, b) => b[1] - a[1]).slice(0, 24) } : null,
  };
}
/**
 * r3：GL 级创建点追踪（perfGpu.start() 之后才生效，stop() 还原；不开不碰 GL）。包一层 createTexture / deleteTexture：创建时记调用栈里 three 内部函数名（头 3 个）+ 第一个 src/ 里的 文件:行号。
 * 回大厅往返每轮：start → 一整轮 → perf().gpu.trace.sites 看「谁在创建」、created - deleted 看净增；GL 纹理 = three 的 info.memory.textures（RT 的纹理也走 createTexture）。
 */
const glTrace = { on: false, created: 0, deleted: 0, sites: new Map<string, number>(), t0: 0, orig: {} as Record<string, Function>, gl: null as (WebGLRenderingContext | WebGL2RenderingContext) | null };
function siteSig() {
  const st = (new Error().stack ?? '').split('\n').slice(2, 16);
  const fn = st.map(l => /at (?:new )?([\w$.<>]+)/.exec(l)?.[1]).filter((x): x is string => !!x && !/^(Object\.)?(createTexture|siteSig)$/.test(x)).slice(0, 3).join('<');
  const sr = st.find(l => /\/src\//.test(l)); const loc = sr ? /\/src\/([^?:)]+)(?:\?[^:)]*)?:(\d+)/.exec(sr) : null;
  return fn + ' @ ' + (loc ? loc[1] + ':' + loc[2] : '?');
}
export function perfGpu(renderer: THREE.WebGLRenderer) {
  return {
    start() {
      if (glTrace.on) return true; const gl = renderer.getContext(); const g = gl as unknown as Record<string, Function>;
      glTrace.orig = { createTexture: g.createTexture, deleteTexture: g.deleteTexture }; glTrace.gl = gl; glTrace.created = glTrace.deleted = 0; glTrace.sites.clear(); glTrace.t0 = performance.now(); glTrace.on = true;
      g.createTexture = function () { glTrace.created++; const k = siteSig(); glTrace.sites.set(k, (glTrace.sites.get(k) ?? 0) + 1); return glTrace.orig.createTexture.call(gl); };
      g.deleteTexture = function (t: unknown) { glTrace.deleted++; return glTrace.orig.deleteTexture.call(gl, t); };
      return true;
    },
    stop() { if (!glTrace.on || !glTrace.gl) return false; const g = glTrace.gl as unknown as Record<string, Function>; g.createTexture = glTrace.orig.createTexture; g.deleteTexture = glTrace.orig.deleteTexture; glTrace.on = false; return true; },
    reset() { glTrace.created = glTrace.deleted = 0; glTrace.sites.clear(); glTrace.t0 = performance.now(); },
  };
}

/**
 * 审查复测 M-2（1672052 测试报告「稳态团战 ≥512² 整图上传 9 次 / 8 秒」）：贴图上传追踪，只给测试定位残余上传用。
 * 不开就不碰任何东西；start() 时才在当前 WebGL 上下文实例上包一层 texImage2D / texSubImage2D / compressedTexImage2D / compressedTexSubImage2D（只计数、原样转调），stop() 还原。
 * 只看第 0 级 mip（GPU 生成的 mip 不走这些调用）；名字：<img> 取 src 末两段路径，<canvas> 取 dataset.tex（小地图 / 文字牌等会打标签）或「canvas WxH」，数据贴图记「data#n」（n = 当前绑定的 GL 纹理序号）。
 * 同一个 GL 纹理第 1 次 = first（首次上传，正常），之后 = repeat（重传，排查对象）。big = 宽高都 ≥ 512。
 * 用法：__game.perfUploads.start(); …跑 8 秒…; __game.perf().uploads → { total, big, bigRepeat, list: [{ name, w, h, n, repeat }] }; __game.perfUploads.stop()
 */
type UpRow = { name: string; w: number; h: number; n: number; repeat: number };
let upOn: { gl: WebGLRenderingContext | WebGL2RenderingContext; orig: Record<string, Function>; rows: Map<string, UpRow>; total: number; big: number; bigRepeat: number; t0: number } | null = null;
const glTexId = new WeakMap<WebGLTexture, number>(); const glTexUploads = new WeakMap<WebGLTexture, number>(); let glTexSeq = 0;
function srcName(o: unknown, id: number): [string, number, number] {
  const x = o as { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number; videoWidth?: number; src?: string; dataset?: Record<string, string>; tagName?: string };
  if (x && typeof x === 'object' && !ArrayBuffer.isView(x)) {
    const w = x.naturalWidth || x.videoWidth || x.width || 0, h = x.naturalHeight || x.height || 0;
    if (x.tagName === 'IMG' && x.src) return [x.src.split('?')[0].split('/').slice(-2).join('/'), w, h];
    if (x.tagName === 'CANVAS') return [x.dataset?.tex ? 'canvas:' + x.dataset.tex : 'canvas ' + w + 'x' + h, w, h];
    return [(x.tagName ?? 'bitmap').toLowerCase() + '#' + id, w, h];
  }
  return ['data#' + id, 0, 0];
}
function onUpload(fn: string, a: unknown[], bound: WebGLTexture | null) {
  const S = upOn; if (!S || a[1] !== 0) return; // 只看第 0 级
  const id = bound ? (glTexId.get(bound) ?? (glTexId.set(bound, ++glTexSeq), glTexSeq)) : 0;
  let name: string, w: number, h: number;
  if (fn === 'texImage2D' && a.length === 6) [name, w, h] = srcName(a[5], id);
  else if (fn === 'texSubImage2D' && a.length === 7) [name, w, h] = srcName(a[6], id);
  else if (fn === 'texImage2D' || fn === 'compressedTexImage2D') { [name] = srcName(fn === 'texImage2D' ? a[8] : a[6], id); w = a[3] as number; h = a[4] as number; }
  else { [name] = srcName(fn === 'texSubImage2D' ? a[8] : a[7], id); w = a[4] as number; h = a[5] as number; }
  const k = bound ? (glTexUploads.get(bound) ?? 0) + 1 : 1; if (bound) glTexUploads.set(bound, k);
  const rep = k > 1 ? 1 : 0; const key = name + '|' + w + 'x' + h;
  let r = S.rows.get(key); if (!r) { r = { name, w, h, n: 0, repeat: 0 }; S.rows.set(key, r); } r.n++; r.repeat += rep;
  S.total++; if (w >= 512 && h >= 512) { S.big++; S.bigRepeat += rep; }
}
export function perfUploads(renderer: THREE.WebGLRenderer) {
  return {
    start() {
      if (upOn) return true; const gl = renderer.getContext(); const g = gl as unknown as Record<string, Function>; const orig: Record<string, Function> = {};
      // 按纹理单元记当前绑定（three 已绑定时会跳过 bindTexture，所以要分单元记）；开追踪前已有的绑定不知道 → 记 0
      let unit = 0; const byUnit = new Map<number, WebGLTexture | null>(); orig.bindTexture = g.bindTexture; orig.activeTexture = g.activeTexture;
      g.activeTexture = function (this: unknown, u: number) { unit = u; return orig.activeTexture.call(gl, u); };
      g.bindTexture = function (this: unknown, t: number, tex: WebGLTexture | null) { if (t === gl.TEXTURE_2D) byUnit.set(unit, tex); return orig.bindTexture.call(gl, t, tex); };
      for (const fn of ['texImage2D', 'texSubImage2D', 'compressedTexImage2D', 'compressedTexSubImage2D']) {
        const f = orig[fn] = g[fn]; g[fn] = function (this: unknown, ...a: unknown[]) { if (a[0] === gl.TEXTURE_2D) onUpload(fn, a, byUnit.get(unit) ?? null); return f.apply(gl, a); };
      }
      upOn = { gl, orig, rows: new Map(), total: 0, big: 0, bigRepeat: 0, t0: performance.now() }; return true;
    },
    stop() { const S = upOn; if (!S) return false; const g = S.gl as unknown as Record<string, Function>; for (const [k, f] of Object.entries(S.orig)) g[k] = f; upOn = null; return true; },
    reset() { if (upOn) { upOn.rows.clear(); upOn.total = upOn.big = upOn.bigRepeat = 0; upOn.t0 = performance.now(); } },
  };
}
function uploadStats() {
  const S = upOn; if (!S) return null;
  return { sec: Math.round(performance.now() - S.t0) / 1000, total: S.total, big: S.big, bigRepeat: S.bigRepeat, list: [...S.rows.values()].sort((a, b) => b.w * b.h * b.n - a.w * a.h * a.n).slice(0, 40) };
}

/**
 * r3 整局回大厅泄漏（P1，gpu_fullmatch）：GPU 资源「创建点」登记，只在 perfGpu.start() 之后生效（调试包）。
 * 贴图 / 几何体构造函数里都有 this.userData = {}：在原型上装一个 userData 访问器，构造时记一次调用栈（src/ 里的前 3 帧），然后把 userData 还原成普通自有属性。
 * three 首次上传时会挂 'dispose' 监听（WebGLTextures / WebGLGeometries），dispose 时摘掉：据此维护「GL 里还活着」的集合。
 * leaks(roots)：活着但从 roots 遍历不到的（= 已摘出场景却没 dispose），按 种类 + 创建点 分组计数。
 */
const reg = { on: false, site: new WeakMap<object, string>(), live: new Map<object, 'tex' | 'geo'>() };
function srcSite() {
  const st = (new Error().stack ?? '').split('\n').slice(3);
  const fr = st.filter(l => /\/src\//.test(l) && !/perfHooks/.test(l)).slice(0, 3).map(l => { const m = /\/src\/([^?:)]+)(?:\?[^:)]*)?:(\d+)/.exec(l); return m ? m[1] + ':' + m[2] : '?'; });
  return fr.length ? fr.join(' < ') : 'three/其它';
}
function installReg() {
  if (reg.on) return; reg.on = true;
  for (const C of [THREE.Texture, THREE.BufferGeometry] as unknown as { prototype: object }[]) {
    Object.defineProperty(C.prototype, 'userData', { configurable: true, get() { return undefined; }, set(this: object, v: unknown) { reg.site.set(this, srcSite()); Object.defineProperty(this, 'userData', { value: v, writable: true, enumerable: true, configurable: true }); } });
  }
  const ED = THREE.EventDispatcher.prototype as unknown as { addEventListener: Function; removeEventListener: Function };
  const a0 = ED.addEventListener, r0 = ED.removeEventListener;
  ED.addEventListener = function (this: { isTexture?: boolean; isBufferGeometry?: boolean }, type: string, fn: Function) {
    if (type === 'dispose' && (this.isTexture || this.isBufferGeometry) && /^on(Texture|Geometry)Dispose$/.test(fn.name)) reg.live.set(this, this.isTexture ? 'tex' : 'geo');
    return a0.call(this, type, fn);
  };
  ED.removeEventListener = function (this: object, type: string, fn: Function) {
    if (type === 'dispose' && /^on(Texture|Geometry)Dispose$/.test(fn.name)) reg.live.delete(this);
    return r0.call(this, type, fn);
  };
}
function reachSets(roots: (THREE.Object3D | undefined)[]) {
  const tex = new Set<object>(), geo = new Set<object>(); const seen = new Set<THREE.Material>();
  for (const r of roots) r?.traverse(o => {
    const m = o as THREE.Mesh & { skeleton?: THREE.Skeleton };
    if (m.geometry) geo.add(m.geometry); if (m.skeleton?.boneTexture) tex.add(m.skeleton.boneTexture);
    for (const mat of (Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) as THREE.Material[]) {
      if (seen.has(mat)) continue; seen.add(mat);
      for (const v of Object.values(mat as unknown as Record<string, unknown>)) if ((v as THREE.Texture)?.isTexture) tex.add(v as object);
      const U = (mat as THREE.ShaderMaterial).uniforms; if (U) for (const u of Object.values(U)) { const v = u?.value as unknown; if ((v as THREE.Texture)?.isTexture) tex.add(v as object); else if (Array.isArray(v)) for (const x of v) if ((x as THREE.Texture)?.isTexture) tex.add(x as object); }
    }
  });
  return { tex, geo };
}
export function perfLeaks(roots: () => (THREE.Object3D | undefined)[]) {
  return {
    start() { installReg(); return reg.live.size; },
    /** 活着但遍历不到：{ tex: [[种类 @ 创建点, 个数]...], geo: [...] }；mark() 之后只看新增 */
    leaks(top = 30, onlyNew = false) {
      const R = reachSets(roots()); const g: Record<'tex' | 'geo', Map<string, number>> = { tex: new Map(), geo: new Map() }; let nTex = 0, nGeo = 0;
      for (const [o, k] of reg.live) {
        if (onlyNew && marked.has(o)) continue;
        if ((k === 'tex' ? R.tex : R.geo).has(o)) continue;
        const desc = k === 'tex' ? texKind(o as THREE.Texture).replace(/^(data|canvas:)\S*/, '$1') : (o as THREE.BufferGeometry).type;
        const key = desc + ' @ ' + (reg.site.get(o) ?? '(start 之前创建)'); g[k].set(key, (g[k].get(key) ?? 0) + 1); if (k === 'tex') nTex++; else nGeo++;
      }
      const sort = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, top);
      return { live: reg.live.size, unreachTex: nTex, unreachGeo: nGeo, tex: sort(g.tex), geo: sort(g.geo) };
    },
    mark() { marked = new WeakSet(); for (const o of reg.live.keys()) marked.add(o); return reg.live.size; },
  };
}
let marked = new WeakSet<object>();
