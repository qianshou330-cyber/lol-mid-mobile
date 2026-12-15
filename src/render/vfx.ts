import * as THREE from 'three';
import { cloneShared } from './texClone';
import type { VfxSprite } from '../game/sim/data';
import texMetaJson from '../../config/vfx_tex.json';

/**
 * 渲染层 · 简化粒子系统（M2，polish 改）：只用客户端原版特效贴图（skins/base/particles/*.png，本机 /riot/vfx/），粒子逻辑自写：
 *  - 公告板粒子（放大 + 淡出）、地面贴花（水平面，可旋转）、扇形喷射、弹道本体 + 拖尾。
 *  - 每个技能的贴图和发射参数来自 config/spells.json 的 vfx 字段（数据驱动）。不解析 Riot 的 VFX 系统定义。
 *  - polish：每张贴图的绘制方式查 config/vfx_tex.json（tools/data/vfx_texmeta.py 从原版发射器的 texDiv/numFrames/blendMode/primitive 推出）：
 *    · 图集按 [列,行] 切帧（每粒子随机一格 / 按寿命播完 / 按原版帧率播），不再把整张图集当一张图；
 *    · 混合方式按原版：加色(SRC_ALPHA,ONE) / 普通透明 / 预乘；
 *    · 原版画在拖尾/光束上的条带贴图（ribbon）沿运动方向拉成带子，不当方形公告板（方形公告板会出白色方块）；
 *    · 加色粒子在雪地上会被背景吃掉：下面垫一层同形状的暗底衬（under，缺省 0.35），淡入快、保持、再淡出。
 * 位置用 three 坐标（LoL x 取反）。
 */
interface TexMeta { frames?: [number, number]; nf?: number; anim?: 'random' | 'life' | number; blend?: 'add' | 'alpha' | 'premul'; ribbon?: boolean; opaque?: boolean }
const META = (texMetaJson as unknown as { tex: Record<string, TexMeta> }).tex;
const UNDER = 0.45; // 暗底衬缺省强度
// 清晰度：雪地上公告板粒子/弹道整体放大（原版发射器尺寸普遍比我们配的大，且有多层叠加，这里用一个系数近似）
const BILL_K = 1.3, PROJ_K = 1.25;
type Mat = THREE.SpriteMaterial | THREE.MeshBasicMaterial;
interface Anim { map: THREE.Texture; cols: number; rows: number; nf: number; mode: 'life' | number; i0: number }
interface P { own?: THREE.Texture; obj: THREE.Object3D; mat: Mat; under?: THREE.Object3D; umat?: Mat; t: number; life: number; size0: number; size1: number; aspect: number; vx: number; vy: number; vz: number; spin: number; follow?: () => THREE.Vector3 | null; alpha: number; ualpha: number; ground: boolean; anim?: Anim; trailOf?: THREE.Vector3 }
interface Ribbon { mesh: THREE.Mesh; geo: THREE.BufferGeometry; pts: { p: THREE.Vector3; t: number }[]; width: number; keep: number; last: number; until: number; follow?: () => THREE.Vector3 | null; uv: [number, number, number, number] }
const MAXPTS = 32;
/** 审查复测 M-1：拖带点向量池（丢掉的点放回来复用） */
const RIB_FREE: THREE.Vector3[] = [];
/** r3 alloc_p3：Vfx.color 的结果按精灵定义对象缓存（定义是静态配置；color / intensity 变了就重算）。调用方只把它传进材质参数（材质构造时 copy），不改它 */
const COLOR_CACHE = new WeakMap<object, { c: string | undefined; k: number | undefined; col: THREE.Color }>(); let COLOR_WHITE: THREE.Color | null = null;
/** r3 alloc_p3：burst / cone / trail 传给 add() 的出生位置只被 copy 进 obj.position，不被保留：用模块级临时向量（原来每个粒子 clone 一个） */
const _p0 = new THREE.Vector3();
/** r3 alloc_p3：序列帧克隆贴图池（每张原图一份）的上限 */
const CLONE_POOL_MAX = 64;
export class Vfx {
  root = new THREE.Group();
  private parts: P[] = [];
  private ribbons: Ribbon[] = [];
  private feeds = new WeakMap<THREE.Vector3, Map<string, Ribbon>>();
  private strips = new Map<THREE.Sprite, { child: THREE.Mesh; prev: THREE.Vector3 }>();
  private tex = new Map<string, THREE.Texture | null>();
  /** r3 回大厅泄漏：序列帧 / 条带克隆贴图改回「死亡即 dispose」。前提是原图的 GL 纹理被常驻持有（hold → renderer.initTexture(原图)，引用计数 +1），
   *  这样任何一个克隆释放都只是引用计数 -1，永远不会把共享 GL 纹理删掉（上一轮 M-2 的重传问题不复现）；gameApp 在建 Vfx 后设置 hold */
  hold: ((t: THREE.Texture) => void) | null = null; private held = new WeakSet<THREE.Texture>();
  private sprOwn = new WeakMap<THREE.Sprite, THREE.Texture[]>();
  /** r3 alloc_p3：序列帧 / 条带克隆贴图池。原来 frame() 每个序列帧粒子 / 弹道 cloneShared 一个 Texture（死亡即 dispose），一局几千个；现在粒子死亡 / 弹道移除时克隆按原图归还，
   *  下次同一张原图要克隆时取出来，把 offset / repeat / center / rotation / matrix / matrixAutoUpdate 从原图拷回（= 刚 clone 出来的状态），再照原来的流程设格子。
   *  归还不 dispose：克隆和原图共用 Source，原图被 hold 常驻 GL，克隆不 dispose 不增加任何 GL 资源（three 按 Source + 采样参数共用一个 GL 纹理）。
   *  unloadTextures（回大厅）时池里的克隆全部 dispose 并清空，代数 gen + 1；之后才归还的旧代克隆直接 dispose 不入池。每个克隆只会被 dispose 一次（见 vfxClonePool.test.ts）。 */
  private clonePool = new Map<THREE.Texture, THREE.Texture[]>(); private cloneOf = new WeakMap<THREE.Texture, { base: THREE.Texture; gen: number }>(); private gen = 0;
  /** 测量用：克隆贴图 新建 / 复用 次数 */
  cloneStats = { made: 0, reused: 0 };
  private takeClone(base: THREE.Texture): THREE.Texture {
    const t = this.clonePool.get(base)?.pop();
    if (!t) { const c = cloneShared(base); this.cloneOf.set(c, { base, gen: this.gen }); this.cloneStats.made++; return c; } // 审查 P1-7：克隆不重传共享源图
    t.offset.copy(base.offset); t.repeat.copy(base.repeat); t.center.copy(base.center); t.rotation = base.rotation; t.matrixAutoUpdate = base.matrixAutoUpdate; t.matrix.copy(base.matrix); this.cloneStats.reused++; return t;
  }
  private giveClone(t: THREE.Texture | undefined) {
    if (!t) return; const o = this.cloneOf.get(t); if (!o || o.gen !== this.gen) { t.dispose(); return; }
    let l = this.clonePool.get(o.base); if (!l) this.clonePool.set(o.base, (l = [])); if (l.length >= CLONE_POOL_MAX || l.includes(t)) { if (!l.includes(t)) t.dispose(); return; } l.push(t);
  }
  private keepBase(base: THREE.Texture) { if (this.hold && !this.held.has(base)) { this.held.add(base); this.hold(base); } }
  private loader = new THREE.TextureLoader();
  private plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private time = 0;
  missing = new Set<string>();
  /** M5.4：战争迷雾。返回 false 则该粒子本帧不画（世界坐标 x,z 为 LoL） */
  visCheck: ((x: number, z: number) => boolean) | null = null;
  constructor(scene: THREE.Scene) { scene.add(this.root); this.root.renderOrder = 5; }
  texture(path: string) {
    if (!this.tex.has(path)) {
      this.tex.set(path, null);
      this.loader.load(`/riot/vfx/${path}.png`, t => { t.colorSpace = THREE.NoColorSpace; this.tex.set(path, t); }, undefined, () => this.missing.add(path));
    }
    return this.tex.get(path) ?? null;
  }
  preload(paths: string[]) { paths.forEach(p => this.texture(p)); }
  /** r3 整局回大厅泄漏（gpu_fullmatch）：回大厅时（粒子已 update(1e6) 清空、克隆贴图已随粒子 dispose）释放原图的 GL 纹理。缓存条目和图片留着：下一局用到时 three 自动重新上传、keepBase 重新常驻
   *  （开局 preload 按本局阵容取，每局阵容不同，不释放就每局累加）。返回释放张数 */
  unloadTextures(): number {
    let n = 0;
    for (const t of this.tex.values()) { if (!t) continue; t.dispose(); this.held.delete(t); n++; }
    for (const l of this.clonePool.values()) for (const c of l) c.dispose(); this.clonePool.clear(); this.gen++; // r3 alloc_p3：克隆贴图池随原图一起释放
    return n;
  }
  static meta(path: string): TexMeta { return META[path] ?? {}; }
  /** 着色：#rrggbb × intensity（原版粒子很多是灰度贴图，靠发射器着色） */
  static color(s?: Partial<VfxSprite>) {
    if (!s) return (COLOR_WHITE ??= new THREE.Color('#ffffff').multiplyScalar(1)); // r3 alloc_p3：缓存（见 COLOR_CACHE）；数值与原来每次 new 的逐值相同
    const h = COLOR_CACHE.get(s); if (h && h.c === s.color && h.k === s.intensity) return h.col;
    const col = new THREE.Color(s.color ?? '#ffffff').multiplyScalar(s.intensity ?? 1); COLOR_CACHE.set(s, { c: s.color, k: s.intensity, col }); return col;
  }
  private static blending(m: Mat, blend: TexMeta['blend']) {
    if (blend === 'alpha') m.blending = THREE.NormalBlending;
    else if (blend === 'premul') { m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; }
    else m.blending = THREE.AdditiveBlending;
  }
  private aspect(map: THREE.Texture, path: string, frames?: [number, number]) {
    const img = map.image as { width?: number; height?: number } | undefined; if (!img?.width || !img.height) return 1;
    const a = (img.width / (frames?.[0] ?? 1)) / (img.height / (frames?.[1] ?? 1));
    return Vfx.meta(path).ribbon || a >= 2.5 || a <= 0.4 ? a : 1;
  }
  /** 序列帧图集：按原版 numFrames 取格（random=随机一格；life/帧率=逐帧播放，update 里换格）。贴图克隆共享同一份 GPU 图像 */
  private frame(map: THREE.Texture, frames: [number, number] | undefined, meta: TexMeta, anim?: VfxSprite['anim']): { map: THREE.Texture; anim?: Anim } {
    if (!frames || frames[0] * frames[1] <= 1) return { map };
    const cols = frames[0], rows = frames[1], nf = Math.min(meta.nf ?? cols * rows, cols * rows); this.keepBase(map); const t = this.takeClone(map); // r3 alloc_p3：克隆贴图池（审查 P1-7 的 cloneShared 在 takeClone 里）
    const mode = anim ?? meta.anim ?? 'random'; const i0 = Math.floor(Math.random() * nf);
    t.repeat.set(1 / cols, 1 / rows); Vfx.setCell(t, cols, rows, mode === 'random' ? i0 : 0); // 审查 P1-7：offset/repeat 只改 uvTransform，不设 needsUpdate
    return { map: t, anim: mode === 'random' ? undefined : { map: t, cols, rows, nf, mode, i0 } };
  }
  private static setCell(t: THREE.Texture, cols: number, rows: number, i: number) { t.offset.set((i % cols) / cols, 1 - (Math.floor(i / cols) + 1) / rows); }
  private add(path: string, pos: THREE.Vector3, o: Partial<P> & { ground?: boolean; color?: THREE.Color; rot?: number; frames?: [number, number]; s?: Partial<VfxSprite> }) {
    const base = this.texture(path); if (!base) return null; const meta = Vfx.meta(path);
    const frames = o.frames ?? o.s?.frames ?? meta.frames; const { map, anim } = this.frame(base, frames, meta, o.s?.anim);
    const blend = o.s?.blend ?? meta.blend ?? 'add'; const aspect = this.aspect(base, path, frames);
    const mk = (under: boolean): [THREE.Object3D, Mat] => {
      // 暗底衬：alpha = 贴图 alpha × 亮度(绿通道)，黑底贴图和带透明通道的贴图都只在图形处变暗，不出方块
      const opts: THREE.MeshBasicMaterialParameters = { map, alphaMap: under ? map : null, transparent: true, depthWrite: false, color: under ? 0x000000 : o.color ?? 0xffffff, toneMapped: false };
      let obj: THREE.Object3D, mat: Mat;
      if (o.ground) { mat = new THREE.MeshBasicMaterial(opts); const m = new THREE.Mesh(this.plane, mat); m.rotation.y = o.rot ?? 0; obj = m; }
      else { mat = new THREE.SpriteMaterial({ ...(opts as THREE.SpriteMaterialParameters), rotation: aspect !== 1 ? 0 : o.rot ?? 0 }); obj = new THREE.Sprite(mat); }
      if (under) mat.blending = THREE.NormalBlending; else Vfx.blending(mat, blend);
      obj.position.copy(pos); obj.renderOrder = under ? 9 : 10; this.root.add(obj); return [obj, mat];
    };
    const [obj, mat] = mk(false);
    const ustr = blend === 'add' ? o.s?.under ?? UNDER : 0; let under: THREE.Object3D | undefined, umat: Mat | undefined;
    if (ustr > 0) [under, umat] = mk(true);
    const p: P = { own: map !== base ? map : undefined, obj, mat, under, umat, t: 0, life: o.life ?? 0.5, size0: o.size0 ?? 100, size1: o.size1 ?? o.size0 ?? 100, aspect, vx: o.vx ?? 0, vy: o.vy ?? 0, vz: o.vz ?? 0, spin: aspect !== 1 ? 0 : o.spin ?? 0, follow: o.follow, alpha: o.alpha ?? 1, ualpha: ustr, ground: !!o.ground, anim };
    this.scale(p, p.size0); this.parts.push(p); return p;
  }
  private scale(p: P, s: number) { // r3 分配（并入 2469008）：原来 for (const o of [p.obj, p.under]) 每粒子每帧建一个数组，改成直接处理两个对象（顺序与行为不变）
    if (p.ground) p.obj.scale.set(s * p.aspect, 1, s); else p.obj.scale.set(s * p.aspect, s, 1);
    const u = p.under; if (u) { if (p.ground) u.scale.set(s * p.aspect, 1, s); else u.scale.set(s * p.aspect, s, 1); }
  }
  /** 一次性特效：公告板或地面贴花；条带贴图 + 跟随 = 沿移动轨迹拉带子（冲刺拖尾） */
  burst(s: VfxSprite, pos: THREE.Vector3, opts: { ground?: boolean; follow?: () => THREE.Vector3 | null; scale?: number } = {}) {
    const size = (s.size ?? 160) * (opts.scale ?? 1) * (opts.ground ? 1 : BILL_K); const life = s.life ?? 0.5;
    if (opts.follow && !opts.ground && Vfx.meta(s.tex).ribbon) { this.ribbon(s, size * 0.5, life, opts.follow); return; }
    if (opts.ground) { const p0 = _p0.copy(pos); p0.y += 6; this.add(s.tex, p0, { ground: true, size0: size * 0.7, size1: size, life, spin: s.spin ?? 0.6, follow: opts.follow, alpha: 0.95, color: Vfx.color(s), s }); return; }
    const n = Math.max(1, s.count ?? 1);
    for (let i = 0; i < n; i++) { const p0 = _p0.copy(pos); p0.y += 80; this.add(s.tex, p0, { size0: size * 0.6, size1: size * 1.1, life: life * (0.8 + Math.random() * 0.4), follow: opts.follow, rot: Math.random() * 6.28, spin: (Math.random() - 0.5) * 2, vy: n > 1 ? 60 : 0, color: Vfx.color(s), s }); }
  }
  /** 扇形喷射（安妮 W / 德莱厄斯 E 等） */
  cone(s: VfxSprite, origin: THREE.Vector3, face: number, angle: number, range: number) {
    const n = s.count ?? 14; const life = s.life ?? 0.5;
    for (let i = 0; i < n; i++) {
      const a = face + (Math.random() - 0.5) * angle; const sp = range / life * (0.6 + Math.random() * 0.45);
      const p0 = _p0.copy(origin); p0.y += 90;
      // LoL 朝向 atan2(dx,dz) → three 中 x 取反
      this.add(s.tex, p0, { size0: (s.size ?? 140) * 0.5 * BILL_K, size1: (s.size ?? 140) * 1.3 * BILL_K, life, vx: -Math.sin(a) * sp, vz: Math.cos(a) * sp, rot: Math.random() * 6.28, spin: (Math.random() - 0.5) * 3, color: Vfx.color(s), s });
    }
  }
  /** 拖尾：条带贴图 → 沿弹道拉带子（按弹道精灵的位置对象区分每发弹道）；其他贴图 → 小粒子 */
  trail(path: string, pos: THREE.Vector3, size: number, parent?: VfxSprite) {
    if (Vfx.meta(path).ribbon) {
      let m = this.feeds.get(pos); if (!m) { m = new Map(); this.feeds.set(pos, m); }
      let r = m.get(path); if (!r || !this.ribbons.includes(r)) { r = this.ribbon({ ...(parent ?? {}), tex: path, frames: undefined }, size * 0.55, 0) ?? undefined; if (!r) return; m.set(path, r); }
      r.pts.unshift({ p: pos.clone(), t: this.time }); if (r.pts.length > MAXPTS) r.pts.length = MAXPTS; r.last = this.time; return;
    }
    const tp = this.add(path, _p0.copy(pos), { size0: size, size1: size * 0.3, life: 0.35, alpha: 0.8, rot: Math.random() * 6.28, color: Vfx.color(parent), s: parent ? { blend: parent.blend, under: parent.under } : undefined }); if (tp) tp.trailOf = pos; // P2-3：记下是哪发弹道的拖尾，弹道结束时 killTrail 一并收掉
  }
  /** P2-3（策划第 19 条）：弹道结束时立刻收掉这发弹道已发出的拖尾（小粒子 + 条带），不等 0.35 s / 0.22 s 淡出。pos = 传给 trail() 的弹道精灵位置对象。只动带 trailOf 标记的粒子，命中爆炸 / 地面特效不受影响。 */
  killTrail(pos: THREE.Vector3) {
    let n = 0; for (const p of this.parts) if (p.trailOf === pos) { p.obj.removeFromParent(); p.mat.dispose(); p.under?.removeFromParent(); p.umat?.dispose(); this.giveClone(p.own); p.own = undefined; p.t = p.life = -1; n++; }
    if (n) this.parts = this.parts.filter(p => p.trailOf !== pos);
    const m = this.feeds.get(pos); if (m) { for (const r of m.values()) { const i = this.ribbons.indexOf(r); if (i < 0) continue; this.ribbons.splice(i, 1); for (const q of r.pts) RIB_FREE.push(q.p); r.pts.length = 0; r.mesh.removeFromParent(); r.geo.dispose(); (r.mesh.material as THREE.Material).dispose(); } this.feeds.delete(pos); }
  }
  private ribbon(s: VfxSprite, width: number, life: number, follow?: () => THREE.Vector3 | null): Ribbon | null {
    const map = this.texture(s.tex); if (!map) return null; const meta = Vfx.meta(s.tex); const fr = s.frames ?? meta.frames;
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAXPTS * 6), 3)); geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(MAXPTS * 4), 2));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAXPTS * 8), 4));
    const idx: number[] = []; for (let i = 0; i < MAXPTS - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } geo.setIndex(idx); geo.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, color: Vfx.color(s), toneMapped: false, vertexColors: true, side: THREE.DoubleSide }); Vfx.blending(mat, s.blend ?? meta.blend);
    const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 10; this.root.add(mesh);
    const uv: [number, number, number, number] = fr ? [0, 1 - 1 / fr[1], 1 / fr[0], 1] : [0, 0, 1, 1];
    const r: Ribbon = { mesh, geo, pts: [], width, keep: 0.22, last: this.time, until: this.time + life, follow, uv }; this.ribbons.push(r); return r;
  }
  /** 弹道本体：返回一个由外部移动的精灵。条带贴图（激光/光束类）改成沿飞行方向的水平长条（子网格），精灵本身透明 */
  sprite(s: VfxSprite) {
    const base = this.texture(s.tex); if (!base) return null; const meta = Vfx.meta(s.tex); const fr = s.frames ?? meta.frames; const { map } = this.frame(base, fr, meta, s.anim);
    const mat = new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, color: Vfx.color(s), toneMapped: false }); Vfx.blending(mat, s.blend ?? meta.blend);
    const sp = new THREE.Sprite(mat); sp.scale.setScalar((s.size ?? 100) * PROJ_K); sp.renderOrder = 11; this.root.add(sp);
    if (map !== base) this.sprOwn.set(sp, [map]);
    const a = this.aspect(base, s.tex, fr);
    if (a !== 1) {
      // 竖条贴图转 90° 让长边沿飞行方向；长宽比封顶 5、宽度 0.3（原版光束是很长的网格，这里只画弹道头附近一段，避免整屏白板）
      let cmap = map; if (a < 1) { this.keepBase(base); cmap = this.takeClone(base); cmap.center.set(0.5, 0.5); cmap.rotation = Math.PI / 2; if (map !== base) { cmap.offset.copy(map.offset); cmap.repeat.copy(map.repeat); } } // 审查 P1-7；r3 alloc_p3：池化克隆（原来 cloneShared(map)：map 是克隆时带着它的 offset / repeat）
      if (cmap !== map) (this.sprOwn.get(sp) ?? (this.sprOwn.set(sp, []), this.sprOwn.get(sp)!)).push(cmap); mat.opacity = 0; const cm = new THREE.MeshBasicMaterial({ map: cmap, transparent: true, depthWrite: false, color: Vfx.color(s), toneMapped: false, side: THREE.DoubleSide }); Vfx.blending(cm, s.blend ?? meta.blend);
      const child = new THREE.Mesh(this.plane, cm); child.scale.set(Math.min(5, Math.max(a, 1 / a)), 1, 0.3); child.renderOrder = 11; sp.add(child); this.strips.set(sp, { child, prev: sp.position.clone() });
    } else if ((s.blend ?? meta.blend ?? 'add') === 'add' && (s.under ?? UNDER) > 0) {
      const um = new THREE.SpriteMaterial({ map, alphaMap: map, transparent: true, depthWrite: false, color: 0x000000, opacity: (s.under ?? UNDER) * 0.8, toneMapped: false });
      const u = new THREE.Sprite(um); u.renderOrder = 10; sp.add(u);
    }
    return sp;
  }
  removeSprite(sp: THREE.Sprite) { this.killTrail(sp.position); sp.removeFromParent(); { const l = this.sprOwn.get(sp); if (l) for (let i = 0; i < l.length; i++) this.giveClone(l[i]); } // r3 alloc_p3：克隆贴图归还池（原来 dispose）
    this.sprOwn.delete(sp); sp.material.dispose(); sp.children.forEach(c => ((c as THREE.Mesh).material as THREE.Material).dispose()); this.strips.delete(sp); }
  update(dt: number) {
    this.time += dt;
    for (const p of this.parts) {
      p.t += dt; const k = Math.min(1, p.t / p.life);
      if (p.follow) { const f = p.follow(); if (f) { p.obj.position.x = f.x; p.obj.position.z = f.z; p.obj.position.y = f.y + (p.ground ? 6 : 80); } }
      p.obj.position.x += p.vx * dt; p.obj.position.y += p.vy * dt; p.obj.position.z += p.vz * dt;
      this.scale(p, p.size0 + (p.size1 - p.size0) * k);
      if (p.ground) p.obj.rotation.y += p.spin * dt; else (p.mat as THREE.SpriteMaterial).rotation += p.spin * dt;
      // 快速淡入 → 保持 → 淡出（原来是 15% 淡入后线性淡出，平均只有一半亮度）
      const fade = k < 0.1 ? k / 0.1 : k < 0.5 ? 1 : 1 - (k - 0.5) / 0.5; p.mat.opacity = Math.max(0, fade) * p.alpha;
      if (p.under && p.umat) { p.under.position.copy(p.obj.position); p.under.position.y -= 1; p.under.rotation.copy(p.obj.rotation); if (!p.ground) (p.umat as THREE.SpriteMaterial).rotation = (p.mat as THREE.SpriteMaterial).rotation; p.umat.opacity = Math.max(0, fade) * p.ualpha; }
      if (p.anim) { const a = p.anim; const i = a.mode === 'life' ? Math.min(a.nf - 1, Math.floor(k * a.nf)) : (a.i0 + Math.floor(p.t * a.mode)) % a.nf; Vfx.setCell(a.map, a.cols, a.rows, i); }
      if (this.visCheck) { const vis = this.visCheck(-p.obj.position.x, p.obj.position.z); p.obj.visible = vis; if (p.under) p.under.visible = vis; }
    }
    { // r3 分配（并入 2469008）：原来每帧 parts.filter 两次 + dead 数组 + forEach 闭包，改成原地压缩（保持原顺序，死粒子按原顺序逐个释放）；r3 alloc_p3：克隆贴图归还池（原来 dispose）
      const ps = this.parts; let w = 0;
      for (let i = 0; i < ps.length; i++) { const p = ps[i]; if (p.t >= p.life) { p.obj.removeFromParent(); p.mat.dispose(); p.under?.removeFromParent(); p.umat?.dispose(); this.giveClone(p.own); p.own = undefined; } else ps[w++] = p; }
      ps.length = w;
    } // 审查复测 M-2：序列帧克隆贴图不再 dispose——它和缓存原图共用一个 GL 纹理（three 按 Source 引用计数），最后一个克隆一释放 GL 纹理就被删掉，下次放同一个特效要把整张图集（手机 512²）重新 texImage2D。克隆只是 JS 小对象（offset/repeat），原图常驻缓存，GL 纹理跟着常驻，显存不增加
    for (const [sp, st] of this.strips) { const dx = sp.position.x - st.prev.x, dz = sp.position.z - st.prev.z; if (dx * dx + dz * dz > 0.25) { st.child.rotation.y = Math.atan2(-dz, dx); st.prev.copy(sp.position); } }
    for (const r of this.ribbons) {
      if (r.follow && this.time <= r.until) { const f = r.follow(); if (f) { const old = r.pts.length >= MAXPTS ? r.pts.pop()! : null; const q = (old ? old.p : RIB_FREE.pop() ?? new THREE.Vector3()).copy(f); q.y += 70; r.pts.unshift({ p: q, t: this.time }); r.last = this.time; } } // 审查复测 M-1：点向量复用（原来每帧 f.clone()）；超长时丢最旧点（= 原 length 截断）
      while (r.pts.length && this.time - r.pts[r.pts.length - 1].t > r.keep) RIB_FREE.push(r.pts.pop()!.p); this.buildRibbon(r); // 点按时间从新到旧排，从尾部丢过期点 = 原 filter 结果，不新建数组
    }
    { // r3 分配（并入 2469008）：ribbons 原地压缩（原来 filter(闭包) + forEach + includes），释放顺序不变
      const rs = this.ribbons; let w = 0;
      for (let i = 0; i < rs.length; i++) { const r = rs[i]; if (!r.pts.length && this.time - r.last > 0.05 && this.time > r.until) { r.mesh.removeFromParent(); r.geo.dispose(); (r.mesh.material as THREE.Material).dispose(); } else rs[w++] = r; }
      rs.length = w;
    }
  }
  /** 带子几何：点列（新→旧）沿水平面左右各展开半宽，u 沿长度 0→1，越旧越透明 */
  private buildRibbon(r: Ribbon) {
    const n = r.pts.length; if (n < 2) { r.geo.setDrawRange(0, 0); return; }
    const pos = r.geo.getAttribute('position') as THREE.BufferAttribute, uv = r.geo.getAttribute('uv') as THREE.BufferAttribute, col = r.geo.getAttribute('color') as THREE.BufferAttribute;
    const [u0, v0, u1, v1] = r.uv;
    for (let i = 0; i < n; i++) {
      const a = r.pts[Math.max(0, i - 1)].p, b = r.pts[Math.min(n - 1, i + 1)].p; let dx = b.x - a.x, dz = b.z - a.z; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
      const p = r.pts[i].p, w = r.width * 0.5 * (1 - 0.5 * i / (n - 1)); const f = 1 - i / (n - 1);
      pos.setXYZ(i * 2, p.x - dz * w, p.y, p.z + dx * w); pos.setXYZ(i * 2 + 1, p.x + dz * w, p.y, p.z - dx * w);
      const u = u0 + (u1 - u0) * (i / (n - 1)); uv.setXY(i * 2, u, v0); uv.setXY(i * 2 + 1, u, v1);
      col.setXYZW(i * 2, 1, 1, 1, f); col.setXYZW(i * 2 + 1, 1, 1, 1, f);
    }
    pos.needsUpdate = uv.needsUpdate = col.needsUpdate = true; r.geo.setDrawRange(0, (n - 1) * 6);
  }
  get count() { return this.parts.length + this.ribbons.length; }
}
