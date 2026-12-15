import * as THREE from 'three';
import { ASSET_ROOT, loadTexture } from '../assets/loader';
import type { MapMaterialDef } from '../assets/model';
import { toThreeTexture } from './textures';
import { maybeGunzip } from '../assets/gunzip';
import { MapView, VS, FS, MAP_LIGHT, NAV_OVERLAY, FOG } from './mapView';
import type { World } from '../game/sim/world';

/**
 * gaps B9：元素峡谷地形显示层（只峡谷）。数据 = tools/convert/convert_map_layers.ts 输出的 /riot/map/map11/srx/（Riot 派生素材，不进 git）。
 * - 开局：按 wad 可见性规则把「基础态不可见」的网格从基础层里藏掉（mesh 141 / 271 / 294 / 431：海洋龙坑地面、海洋草丛、山脉蛤蟆岩壁）。
 * - 只加载本局会出现的那个元素（jungle.dragonSeq[2]）的层；手机用抽稀索引（海洋层）。
 * - 模拟锁定元素（riftTerrain 'start'）后，过渡时间（wad TransitionTime）内：SRX_DynamicEffect 岩石按 Starting_Geo_Offset（wad）从地下升起，
 *   其余新网格（草丛、莲叶、坑底）自下而上长出（推断）；过半时藏掉被替换的基础网格、放出该元素的基础网格。
 * 基础层只改它的索引（被藏的三角形写成退化三角形，原值留底可还原），不改 MapView 的构建流程。
 */
interface Range { batch: number; start: number; count: number }
interface LayerBatch { material: number; mesh: number; start: number; count: number; mstart?: number; mcount?: number; minY: number; maxY: number; center: number[]; radius: number }
interface LayerDef { flag: string; bit: number; transition: number; file: string; layout: Record<string, [number, number]>; vertexCount: number; tris: number; trisMobile?: number; batches: LayerBatch[]; hide: Range[]; show: Range[] }
interface LayersJson { baseHide: Range[]; materials: (MapMaterialDef & { geoOffset?: number })[]; elements: Record<string, LayerDef> }

const ease = (p: number) => p * p * (3 - 2 * p);
/** 第 1 阶段开山脉 / 海洋；第 2 阶段开云端（龙坑地面）/ 海克斯 / 化学科技（龙坑墙换皮 + 装饰）。
 *  炼狱：墙不改（德邦）；wad 残留的炼狱层（3 网格 4993 三角形，藏龙坑 18 / 447 / 470）做成开关，默认关：?riftinfernal=1 或 __riftTerrain.setInfernal(true) */
export const RIFT_LAYERS_ENABLED = new Set(['earth', 'water', 'air', 'hextech', 'chemtech']);

export class RiftTerrainView {
  readonly root = new THREE.Group();
  private orig = new Map<number, Uint32Array>(); // 基础层 start → 原索引
  private hidden = new Set<number>();
  private layer: { el: string; def: LayerDef; meshes: { m: THREE.Mesh; b: LayerBatch; geo?: number }[]; dispose: () => Promise<void> } | null = null;
  private loading: Promise<void> | null = null; private loadingEl = '';
  private w: World | null = null; private shownP = -1; private swapped = false;
  tris = { desktop: 0, mobile: 0, used: 0 };
  /** 炼狱残留层开关（默认关） */
  infernal = false;

  private constructor(private renderer: THREE.WebGLRenderer, private map: MapView, private L: LayersJson, public mobile: boolean) { map.root.add(this.root); }

  static async create(renderer: THREE.WebGLRenderer, map: MapView, mobile: boolean) {
    try {
      const r = await fetch(`${ASSET_ROOT}/map/map11/srx/layers.json`); if (!r.ok) throw new Error(String(r.status));
      const v = new RiftTerrainView(renderer, map, await r.json(), mobile); v.setRanges(v.L.baseHide, true); return v;
    } catch (e) { console.warn('[riftTerrain] 没有元素层数据（.gap_assets/public/riot/map/map11/srx/）', e); return null; }
  }

  /** 基础层区间：hide=true 写成退化三角形，false 还原 */
  private setRanges(rs: Range[], hide: boolean) {
    const I = this.map.data.indices; const touched = new Set<number>();
    for (const r of rs) {
      if (hide) { if (this.hidden.has(r.start)) continue; if (!this.orig.has(r.start)) this.orig.set(r.start, I.slice(r.start, r.start + r.count)); I.fill(I[r.start], r.start, r.start + r.count); this.hidden.add(r.start); }
      else { if (!this.hidden.has(r.start)) continue; I.set(this.orig.get(r.start)!, r.start); this.hidden.delete(r.start); }
      touched.add(r.batch);
    }
    for (const b of touched) { const a = this.map.meshes[b]?.geometry.index; if (a) a.needsUpdate = true; }
  }

  /** 预载本局元素的层（只这一个） */
  preload(el: string) {
    if (this.layer?.el === el) return Promise.resolve(); if (this.loading && this.loadingEl === el) return this.loading;
    const def = this.L.elements[el]; if (!def || !def.batches.length || (!RIFT_LAYERS_ENABLED.has(el) && !(el === 'fire' && this.infernal) && !this.forced)) return Promise.resolve();
    this.loadingEl = el;
    return (this.loading = (async () => {
      const res = await fetch(`${ASSET_ROOT}/map/map11/srx/${def.file}`); if (!res.ok) throw new Error(`HTTP ${res.status}`); const buf = await maybeGunzip(await res.arrayBuffer()); // release_full：生产包（slim_assets.py）可能把 layer_*.bin 预 gzip，按魔数兼容解压；dev 读原文件原样返回
      const sl = (k: string) => buf.slice(def.layout[k][0], def.layout[k][0] + def.layout[k][1]);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(sl('position')), 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(sl('uv')), 2));
      geo.setAttribute('lmuv', new THREE.BufferAttribute(new Uint16Array(def.vertexCount * 2), 2, true));
      geo.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(sl('color')), 4, true));
      const idx = new Uint32Array(sl('index')); const useMobile = this.mobile && !!def.layout.indexMobile; const idxM = useMobile ? new Uint32Array(sl('indexMobile')) : null;
      const texCache = new Map<string, Promise<THREE.Texture>>();
      const tex = (rel: string) => { if (!texCache.has(rel)) texCache.set(rel, loadTexture(rel).then(t => toThreeTexture(this.renderer, t))); return texCache.get(rel)!; };
      const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); white.needsUpdate = true;
      // r3 回大厅泄漏（M-6）：这一层自己建的贴图（toThreeTexture 每次都是新 GL 纹理）/ 白图 / ShaderMaterial / 基础几何，随层一起释放（clear / 载入被丢弃时）
      const disposeOwn = async () => { for (const p of texCache.values()) { try { (await p).dispose(); } catch { /* 贴图没拿到 */ } } white.dispose(); for (const m of mats.values()) m.dispose(); geo.dispose(); };
      const mf = this.map.data.manifest as any; const gt = mf.grassTint ? await tex(mf.grassTint.texture) : null;
      const grassRect = new THREE.Vector3(mf.grassTint?.min[0] ?? 0, mf.grassTint?.min[1] ?? 0, mf.grassTint?.size ?? 1);
      const mats = new Map<number, THREE.ShaderMaterial>();
      const mat = async (i: number) => {
        if (mats.has(i)) return mats.get(i)!; const md = this.L.materials[i]; const map = md.diffuse ? await tex(md.diffuse).catch(() => null) : null;
        const m = new THREE.ShaderMaterial({
          vertexShader: VS, fragmentShader: FS,
          uniforms: {
            map: { value: map ?? white }, hasMap: { value: !!map }, lightmap: { value: white }, hasLightmap: { value: false },
            tint: { value: new THREE.Vector4(...md.tint) }, alphaTest: { value: md.kind === 'alphatest' ? md.alphaTest || 0.3 : 0 },
            glow: { value: md.kind === 'glow' }, baked: { value: true }, grass: { value: !!(gt && md.grassTint) }, grassTex: { value: gt ?? white }, grassRect: { value: grassRect }, blend: { value: md.blend || md.kind === 'glow' },
            lightmapScale: MAP_LIGHT.lightmapScale, noLightmap: MAP_LIGHT.noLightmap, ...NAV_OVERLAY, ...FOG,
          },
          transparent: md.blend || md.kind === 'glow', depthWrite: !(md.blend || md.kind === 'glow'),
          blending: md.kind === 'glow' ? THREE.AdditiveBlending : THREE.NormalBlending,
          side: md.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
        });
        mats.set(i, m); return m;
      };
      const meshes: { m: THREE.Mesh; b: LayerBatch }[] = []; let td = 0, tm = 0;
      for (const b of def.batches) {
        const a = idxM && b.mcount !== undefined ? idxM.subarray(b.mstart!, b.mstart! + b.mcount) : idx.subarray(b.start, b.start + b.count);
        td += b.count / 3; tm += (b.mcount ?? b.count) / 3; if (!a.length) continue;
        const g = new THREE.BufferGeometry(); for (const k of Object.keys(geo.attributes)) g.setAttribute(k, geo.getAttribute(k));
        g.setIndex(new THREE.BufferAttribute(a, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(...b.center), b.radius + 500);
        const md = this.L.materials[b.material]; const m = new THREE.Mesh(g, await mat(b.material));
        m.name = 'rift_' + el + '_' + md.name.split('/').pop(); m.renderOrder = md.blend ? 1 : 0; m.visible = false; m.matrixAutoUpdate = true;
        this.root.add(m); meshes.push({ m, b });
      }
      if (this.loadingEl !== el) { for (const { m } of meshes) { this.root.remove(m); m.geometry.dispose(); } void disposeOwn(); return; } // 第 2 阶段：载入途中元素已换（预载的 dragonSeq[2] ≠ 强制锁定的元素）→ 丢掉，不覆盖新层
      this.tris = { desktop: td, mobile: tm, used: useMobile ? tm : td };
      this.layer = { el, def, meshes, dispose: disposeOwn };
    })());
  }

  /** p = 过渡进度 0..1（0 = 未出现）；noHide = 不藏被替换的基础网格（截图对比「重叠」用） */
  setProgress(p: number, noHide = false) {
    const L = this.layer; if (!L) return; this.shownP = p; const e = ease(Math.min(1, Math.max(0, p)));
    for (const { m, b } of L.meshes) {
      m.visible = p > 0; const off = this.L.materials[b.material].geoOffset;
      if (off !== undefined) { m.scale.y = 1; m.position.y = off * (1 - e); }
      else { m.scale.y = Math.max(0.001, e); m.position.y = b.minY * (1 - e); }
    }
    const swap = p >= 0.5 && !noHide;
    if (swap !== this.swapped) { this.swapped = swap; this.setRanges(L.def.hide, swap); this.setRanges(L.def.show, !swap); }
  }

  private released: World | null = null;
  /** 回大厅：释放这一层（几何 / 贴图 / 材质），同一个 World 之后不再重新载入；下一局换新 World 时照常 */
  release() { this.released = this.w; this.forced = null; this.clear(); }
  private clear() {
    if (this.layer) { this.setProgress(0); for (const { m } of this.layer.meshes) { this.root.remove(m); m.geometry.dispose(); } void this.layer.dispose(); }
    this.layer = null; this.loading = null; this.loadingEl = ''; this.swapped = false; this.shownP = -1;
  }

  /** 每帧：跟模拟的 riftTerrain 状态走 */
  update(W: World) {
    if (W === this.released) return;
    if (W !== this.w) { this.clear(); this.w = W; this.forced = null; this.released = null; }
    if (this.forced) return;
    const J = W.jungle, R = W.riftTerrain; if (!J || !R) return;
    const el = R.element ?? J.dragonSeq[2]; if (!el) return;
    if (this.layer?.el !== el) { if (this.layer) this.clear(); void this.preload(el); return; }
    if (!R.element) { if (this.shownP !== 0) this.setProgress(0); return; }
    const d = R.applyAt - R.at; const p = d > 0 ? (W.time - R.at) / d : 1; if (p !== this.shownP) this.setProgress(Math.min(1, p));
  }

  private forced: string | null = null;
  /** 调试 / 截图（__DEBUG_HOOKS__）：直接显示某元素层，p = 进度，noHide = 不藏被替换网格；el = null 回到跟模拟 */
  async preview(el: string | null, p = 1, noHide = false) {
    if (!el) { this.forced = null; this.clear(); return; }
    this.forced = el; if (this.layer?.el !== el) { this.clear(); this.forced = el; await this.preload(el); }
    this.setProgress(0); this.setProgress(p, noHide); return { tris: this.tris, meshes: this.layer?.meshes.length ?? 0 };
  }
  /** 调试 / 测帧（__DEBUG_HOOKS__）：切换手机抽稀索引（重新载入当前层） */
  async setMobile(b: boolean) { if (b === this.mobile) return this.tris; this.mobile = b; const el = this.layer?.el, p = this.shownP, f = this.forced; this.clear(); this.forced = f; if (el) { await this.preload(el); this.setProgress(Math.max(0, p)); } return this.tris; }
  /** 炼狱残留层开关：关 = 收起已显示的炼狱层、还原被藏的基础网格；开 = 下一帧按模拟状态载入 */
  setInfernal(on: boolean) { this.infernal = on; if (!on && this.layer?.el === 'fire' && !this.forced) this.clear(); return this.infernal; }
  stats() { return { infernal: this.infernal, el: this.layer?.el ?? null, p: this.shownP, swapped: this.swapped, hiddenRanges: this.hidden.size, tris: this.tris, mobile: this.mobile }; }
}
