/**
 * M5.4 迷雾显示层：挂接在 gameApp，集中处理可见度贴图、原版 overlay、小地图遮罩、
 * 血条 / 描边 / 飘字 / 公告 / 特效根节点按可见性隐藏。不改模拟、不碰 vfx/runtime.ts。
 */
import * as THREE from 'three';
import { loadTexture } from '../assets/loader';
import { toThreeTexture } from './textures';
import { FOG } from './mapView';
import { setVisibilityFn } from '../ui/bars';
import { setOutlineVisibilityFn } from './outline';
import { fogAt, VISION_CFG } from '../game/sim/vision';
import type { World, Unit, Team } from '../game/sim/world';
import type { Minimap } from '../ui/minimap';
import type { FloatingTextLayer } from '../ui/floatingText';
import type { AnnouncementBanner } from '../ui/announcementBanner';
import type { Vfx } from './vfx';

export type FogHooks = {
  world: () => World;
  team: () => Team;
  fogOn: () => boolean;
  minimap: Minimap;
  floating?: FloatingTextLayer;
  banner?: AnnouncementBanner | null;
  vfx?: Vfx;
  fxSystems?: () => { moving?: boolean; P?: THREE.Vector3; group: THREE.Object3D; distGroup?: THREE.Object3D; noFog?: boolean }[];
};

let hooks: FogHooks | null = null;
let fogTex: THREE.DataTexture | null = null;
let fogF: Float32Array | null = null;
/**
 * 审查 audit_1 A-P1-3 / A-P1-4（只峡谷：gameApp 设 fogLook.rift = true；大乱斗 false → 逐字节同原来）。
 * soft：上传前对时间平滑后的可见度做 2 遍 3-tap [1,2,1]/4 可分离模糊（横 + 竖各 2 次，边缘夹取），消除 100 单位格子的硬边锯齿；
 *       临时缓冲 blurA / blurB 跟贴图一起按尺寸预分配，每帧不 new。只改显示贴图，fogF（小地图 / 判定）不变；单位显隐仍按模拟二值格。
 * k：地面渐变速度 dt × k（原 6 ≈ 0.17 s，峡谷 10，审查建议）。fogSize：迷雾贴图真实覆盖尺寸 (fogW, fogH) × cellSize × 2（A-P1-4）。
 */
export const fogLook = { rift: false, k: 10, passes: 2 };
let blurA: Float32Array | null = null, blurB: Float32Array | null = null;
function blur3(src: Float32Array, dst: Float32Array, w: number, h: number, horiz: boolean) {
  if (horiz) for (let z = 0; z < h; z++) { const o = z * w; for (let x = 0; x < w; x++) { const l = src[o + (x > 0 ? x - 1 : 0)], r = src[o + (x < w - 1 ? x + 1 : w - 1)]; dst[o + x] = (l + 2 * src[o + x] + r) * 0.25; } }
  else for (let z = 0; z < h; z++) { const u = (z > 0 ? z - 1 : 0) * w, dn = (z < h - 1 ? z + 1 : h - 1) * w, o = z * w; for (let x = 0; x < w; x++) dst[o + x] = (src[u + x] + 2 * src[o + x] + src[dn + x]) * 0.25; }
}
const _wp = new THREE.Vector3();
const mmCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
const overlayImg: { canvas: HTMLCanvasElement; w: number; h: number } | null | { pending: true } = null as any;
let overlayPixels: { data: Uint8ClampedArray; w: number; h: number } | null = null;

export function playerCanSee(u: Unit): boolean {
  if (!hooks) return true;
  return !hooks.fogOn() || hooks.world().isVisibleTo(u, hooks.team());
}

/** 元素龙类型 → 原版 srx overlay 文件名。远古龙没有独立 overlay，沿用上一条元素龙的（推断）。 */
const ELEMENTAL_OVERLAY: Record<string, string> = {
  fire: 'fogofwaroverlay_srx_infernal.png',
  earth: 'fogofwaroverlay_srx_mountain.png',
  water: 'fogofwaroverlay_srx_ocean.png',
  air: 'fogofwaroverlay_srx_cloud.png',
  hextech: 'fogofwaroverlay_srx_hextech.png',
  chemtech: 'fogofwaroverlay_srx_chemtech.png',
};

let overlayRenderer: THREE.WebGLRenderer | null = null;
let overlayMapId = '';
let overlayFile = '';
let overlayPending = '';

export async function loadFogOverlay(renderer: THREE.WebGLRenderer, mapId: string, file = 'fogofwaroverlay.png') {
  overlayRenderer = renderer;
  overlayMapId = mapId;
  overlayFile = file;
  FOG.edgeTintPoint.value = VISION_CFG.wad.edgeTintPoint;
  FOG.fadeStart.value = Math.abs(VISION_CFG.wad.fadeStart);
  FOG.fadeFinish.value = Math.abs(VISION_CFG.wad.fadeFinish);
  try {
    const t = await loadTexture(`map/${mapId}/${file}`);
    const tex = toThreeTexture(renderer, t);
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.colorSpace = THREE.NoColorSpace;
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    const oldOverlay = FOG.fogOverlay.value; FOG.fogOverlay.value = tex; if (oldOverlay && oldOverlay !== tex) oldOverlay.dispose(); // r3 回大厅泄漏（审计 P2-7）：换图（元素龙换 overlay / 新一局回到基础图）释放旧图；toThreeTexture 每次都是新 GL 纹理
    FOG.hasOverlay.value = 1;
    // 小地图用同一张 png
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = `/riot/map/${mapId}/${file}`;
    });
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext('2d')!; g.drawImage(img, 0, 0);
    overlayPixels = { data: g.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height };
    if (typeof window !== 'undefined') (window as any).__fogOverlay = { mapId, file };
  } catch (e) {
    console.warn('[fog] overlay 贴图拿不到', mapId, e);
    FOG.hasOverlay.value = 0;
    overlayPixels = null;
  }
}



/** 第一条元素龙被击杀后，换成「下一条」元素龙的 FoW overlay（推断：Default.mAlternateAssets；wad 无切换时刻）。远古龙阶段沿用最后一条元素龙贴图。 */
export function syncElementalFogOverlay(W: World) {
  if (!overlayRenderer || overlayMapId !== 'map11' || !W.classic || !W.jungle) return;
  const J = W.jungle;
  // 审查复测 M-1：原来每帧 [...a, ...b].filter() 新建两个数组；这里只数个数、记最后一个非远古（= 原 all[all.length - 1]，蓝方在前红方在后）
  let nAll = 0; let lastTy: (typeof J.dragons)[100][number] | undefined;
  for (const ty of J.dragons[100]) if (ty !== 'elder') { nAll++; lastTy = ty; }
  for (const ty of J.dragons[200]) if (ty !== 'elder') { nAll++; lastTy = ty; }
  let file = 'fogofwaroverlay.png';
  if (nAll >= 1) {
    let typ = J.nextDragonType();
    if (typ === 'elder') typ = lastTy!;
    if (typ && ELEMENTAL_OVERLAY[typ]) file = ELEMENTAL_OVERLAY[typ];
  }
  if (file === overlayFile || file === overlayPending) return;
  overlayPending = file;
  const r = overlayRenderer, mapId = overlayMapId;
  void loadFogOverlay(r, mapId, file).then(() => { if (overlayPending === file) overlayPending = ''; }).catch(() => { overlayPending = ''; });
}

/**
 * 审查 P1-4：按 id 找单位（代替每条飘字 / 特效每帧 world().units.find 线性查找）。复用一张 Map，World 换了、W.time 变了（sim 走了一步）
 * 或 units 数量变了（出生 / 清理尸体）才重建，一帧最多重建几次。结果与 units.find（取第一个同 id 的）相同。
 */
const unitById = new Map<number, Unit>(); let ubW: World | null = null, ubT = NaN, ubN = -1;
function findUnit(W: World, id: number): Unit | undefined {
  if (W !== ubW || W.time !== ubT || W.units.length !== ubN) { unitById.clear(); for (const u of W.units) if (!unitById.has(u.id)) unitById.set(u.id, u); ubW = W; ubT = W.time; ubN = W.units.length; }
  return unitById.get(id);
}
export function bindFogDisplay(h: FogHooks) {
  hooks = h;
  const vis = (u: Unit) => playerCanSee(u);
  setVisibilityFn(id => {
    const u = findUnit(h.world(), id);
    return !u || vis(u);
  });
  setOutlineVisibilityFn(id => {
    const u = findUnit(h.world(), id);
    return !u || vis(u);
  });
  if (h.banner) h.banner.see = vis;
  if (h.floating) {
    h.floating.canShow = key => {
      if (typeof key === 'number') {
        const u = findUnit(h.world(), key);
        if (u) return vis(u);
      }
      return true;
    };
  }
  if (h.vfx) {
    h.vfx.visCheck = (x, z) => {
      if (!h.fogOn()) return true;
      return fogAt(h.world(), h.team(), x, z) > 0;
    };
  }
  h.minimap.fogCanvas = null;
}

/** 把队伍视野网格缓入 fogTex，并更新小地图遮罩。返回本帧贴图更新耗时（ms）。 */
export function updateFogDisplay(dt: number): number {
  if (!hooks) return 0;
  const t0 = performance.now();
  const W = hooks.world(); const team = hooks.team();
  const src = W.fog[team]; const w = W.fogW, h = W.fogH;
  if (!fogTex || fogTex.image.width !== w || fogTex.image.height !== h) {
    fogF = new Float32Array(w * h).fill(1);
    fogTex = new THREE.DataTexture(new Uint8Array(w * h * 4), w, h, THREE.RGBAFormat);
    fogTex.magFilter = fogTex.minFilter = THREE.LinearFilter;
    fogTex.needsUpdate = true;
    FOG.fogTex.value = fogTex;
    if (fogLook.rift) { blurA = new Float32Array(w * h); blurB = new Float32Array(w * h); const cs = W.nav.h.cellSize * 2; FOG.fogSize.value.set(w * cs, h * cs); }
  }
  const d = fogTex.image.data as Uint8Array; const k = Math.min(1, dt * 6);
  const F = fogF!;
  if (!hooks.fogOn()) { for (let i = 0; i < w * h; i++) { F[i] = 1; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 255; d[i * 4 + 3] = 255; } }
  else if (fogLook.rift && blurA && blurB) {
    const kr = Math.min(1, dt * fogLook.k);
    for (let i = 0; i < w * h; i++) F[i] += ((src[i] ? 1 : 0) - F[i]) * kr;
    let s: Float32Array = F; for (let p = 0; p < fogLook.passes; p++) { blur3(s, blurA, w, h, true); blur3(blurA, blurB, w, h, false); s = blurB; }
    for (let i = 0; i < w * h; i++) { const v = s[i] * 255; d[i * 4] = v; d[i * 4 + 1] = v; d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
  }
  else { for (let i = 0; i < w * h; i++) { F[i] += ((src[i] ? 1 : 0) - F[i]) * k; const v = F[i] * 255; d[i * 4] = v; d[i * 4 + 1] = v; d[i * 4 + 2] = v; d[i * 4 + 3] = 255; } }
  fogTex.needsUpdate = true;
  updateMinimapFog(W, F, w, h);
  hideFxRoots();
  syncElementalFogOverlay(W);
  return performance.now() - t0;
}


/**
 * 桌面性能：小地图迷雾遮罩只在小地图要重画时才算（原来每帧都算 192×192 双线性采样 + putImageData，小地图本身 33ms 才画一次）。
 * minimapFogInterval 由画质档设置（毫秒，与 gameApp 的小地图重画间隔一致）；ImageData 复用，不再每次新建。
 */
export const fogPerf = { minimapFogInterval: 33 };
let mmFogLast = -1e9; let mmImg: ImageData | null = null;
function updateMinimapFog(W: World, F: Float32Array, fw: number, fh: number) {
  if (!hooks || !mmCanvas) return;
  const mm = hooks.minimap;
  if (!hooks.fogOn()) { mm.fogCanvas = null; mmFogLast = -1e9; return; }
  const now = performance.now(); if (mm.fogCanvas === mmCanvas && now - mmFogLast < fogPerf.minimapFogInterval) return; mmFogLast = now;
  const M = mm.data?.maps[mm.mapId];
  const S = 192; // 小地图内容区分辨率（铺到 283×283 时够用）
  if (mmCanvas.width !== S || mmCanvas.height !== S) { mmCanvas.width = S; mmCanvas.height = S; }
  const g = mmCanvas.getContext('2d')!;
  if (!mmImg || mmImg.width !== S) mmImg = g.createImageData(S, S);
  const img = mmImg;
  const px = img.data;
  const ng = W.nav.h;
  const cs = ng.cellSize * 2;
  const ov = overlayPixels;
  // 按小地图底图范围采样（与图标同一套 w2c）；v=0 是北（高 z）
  const x0 = M ? M.x0 : ng.min[0], z0 = M ? M.z0 : ng.min[2];
  const x1 = M ? M.x1 : ng.min[0] + ng.width * ng.cellSize, z1 = M ? M.z1 : ng.min[2] + ng.height * ng.cellSize;
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const wx = x0 + (i + 0.5) / S * (x1 - x0);
    const wz = z1 - (j + 0.5) / S * (z1 - z0);
    const fx = (wx - ng.min[0]) / cs, fz = (wz - ng.min[2]) / cs;
    const x = Math.max(0, Math.min(fw - 1.001, fx)), z = Math.max(0, Math.min(fh - 1.001, fz));
    const xA = Math.floor(x), zA = Math.floor(z), tx = x - xA, tz = z - zA;
    // 四个相邻格（与原来的 at() 同样的夹取，内联掉每像素的闭包）
    const i0 = Math.min(fw - 1, Math.max(0, xA)), i1 = Math.min(fw - 1, Math.max(0, xA + 1)), r0 = Math.min(fh - 1, Math.max(0, zA)) * fw, r1 = Math.min(fh - 1, Math.max(0, zA + 1)) * fw;
    const vis = F[r0 + i0] * (1 - tx) * (1 - tz) + F[r0 + i1] * tx * (1 - tz) + F[r1 + i0] * (1 - tx) * tz + F[r1 + i1] * tx * tz;
    const o = (j * S + i) * 4;
    if (vis >= 0.995) { px[o] = px[o + 1] = px[o + 2] = px[o + 3] = 0; continue; }
    const unseen = 1 - vis;
    let r = 6, g0 = 6, b = 24, a = 110;
    if (ov) {
      const u = (wx - ng.min[0]) / (ng.width * ng.cellSize), v = (wz - ng.min[2]) / (ng.height * ng.cellSize);
      const ox = Math.min(ov.w - 1, Math.max(0, Math.floor(u * ov.w)));
      const oy = Math.min(ov.h - 1, Math.max(0, Math.floor((1 - v) * ov.h))); // png 原点在左上，导航格 v=0 在南
      const p = (oy * ov.w + ox) * 4;
      r = ov.data[p]; g0 = ov.data[p + 1]; b = ov.data[p + 2]; a = ov.data[p + 3];
    }
    px[o] = r; px[o + 1] = g0; px[o + 2] = b; px[o + 3] = Math.round(a * unseen);
  }
  g.putImageData(img, 0, 0);
  mm.fogCanvas = mmCanvas;
}

function hideFxRoots() {
  const list = hooks?.fxSystems?.() ?? [];
  if (!hooks?.fogOn()) { for (const s of list) { s.group.visible = true; if (s.distGroup) s.distGroup.visible = true; } return; }
  const W = hooks.world(), team = hooks.team();
  for (const s of list) {
    if (s.noFog) { s.group.visible = true; if (s.distGroup) s.distGroup.visible = true; continue; } // nexus_v2：峡谷水晶爆炸不进迷雾
    let lx: number, lz: number;
    if (s.moving && s.P) { lx = s.P.x; lz = s.P.z; } // 跟随型：组在原点，锚点 P 是 LoL 坐标
    else { s.group.getWorldPosition(_wp); lx = -_wp.x; lz = _wp.z; }
    const vis = fogAt(W, team, lx, lz) > 0;
    s.group.visible = vis;
    if (s.distGroup) s.distGroup.visible = vis;
  }
}

export function fogSample(x: number, z: number): number {
  if (!hooks) return 1;
  if (!hooks.fogOn()) return 1;
  return fogAt(hooks.world(), hooks.team(), x, z);
}
