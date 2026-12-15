// gap #7 悬停 / 选中描边：原版是屏幕空间描边（UX/HUD/Globals MouseOverEffectData：颜色、粗细、模糊次数、选中颜色系数、交互脉冲），不是地面圈。
// 做法：只把被描边单位的网格（代理网格，共用几何体 / 骨骼，按原网格的子网格可见性）画进掩码缓冲（每个单位用自己的描边色），
// 可分离模糊 mMouseOverBlurPassCount 次（步长 = 粗细像素），合成时只在掩码外面画（描边在轮廓外侧），普通混合叠到屏幕上。
// 没有目标时 render() 直接返回：不建缓冲、不画任何东西（零开销）。不改 bloom.ts / vfx/。
// 参数：config/outline.json（wad 原样 + 非 wad 读数）。
import * as THREE from 'three';
import CFG from '../../config/outline.json';

export type OutlineKind = 'hover' | 'selected' | 'none';
export type OutlineRel = 'self' | 'ally' | 'enemy' | 'neutral';
export interface OutlineTarget { obj: THREE.Object3D; rel: OutlineRel }

const W = CFG.wad;
const col = (c: number[]) => { const [a, b, d] = c; return CFG.colorOrder.value === 'BGR' ? new THREE.Color(d / 255, b / 255, a / 255) : new THREE.Color(a / 255, b / 255, d / 255); };
const COLORS: Record<OutlineRel, THREE.Color> = { self: col(W.mSelfColor), ally: col(W.mAllyColor), enemy: col(W.mEnemyColor), neutral: col(W.mNeutralColor) };

const VS = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
// 9 抽头高斯（与 bloom 同一组权重），uDir = 步长（像素 / 分辨率）
const BLUR = `uniform sampler2D tSrc; uniform vec2 uDir; varying vec2 vUv;
void main() { vec4 c = texture2D(tSrc, vUv) * 0.2270270; vec2 o1 = uDir * 1.3846153, o2 = uDir * 3.2307692;
  c += (texture2D(tSrc, vUv + o1) + texture2D(tSrc, vUv - o1)) * 0.3162162; c += (texture2D(tSrc, vUv + o2) + texture2D(tSrc, vUv - o2)) * 0.0702703; gl_FragColor = c; }`;
// 合成：掩码外侧 = 模糊后的 alpha × 增益（截到 1），颜色 = 模糊颜色 / alpha（掩码里存的是预乘色）
const COMP = `uniform sampler2D tMask; uniform sampler2D tBlur; uniform float uGain; varying vec2 vUv;
void main() { float m = texture2D(tMask, vUv).a; vec4 b = texture2D(tBlur, vUv); float a = clamp(b.a * uGain, 0.0, 1.0) * (1.0 - m);
  if (a <= 0.003) discard; gl_FragColor = vec4(b.rgb / max(b.a, 1e-4), a); }`;

interface Entry { kind: Exclude<OutlineKind, 'none'>; pulseT: number }
const state = new Map<number, Entry>();
let visFn: (unitId: number) => boolean = () => true;
/** 设置描边：kind='none' 去掉这些单位的描边。同一单位同时 hover / selected 时以最后一次调用为准（调用方按「悬停优先」排） */
/** r3_aram_alloc：单个 id 的 setOutline（不用建 [id] 数组；行为同 setOutline([id], kind)） */
export function setOutlineOne(id: number, kind: OutlineKind) { if (kind === 'none') state.delete(id); else { const e = state.get(id); if (e) e.kind = kind; else state.set(id, { kind, pulseT: -1 }); } }
export function setOutline(unitIds: Iterable<number>, kind: OutlineKind) {
  for (const id of unitIds) { if (kind === 'none') state.delete(id); else { const e = state.get(id); if (e) e.kind = kind; else state.set(id, { kind, pulseT: -1 }); } }
}
/** 清掉所有描边 */
export function clearOutline() { state.clear(); }
/** 交互脉冲（右键攻击 / 点击单位时）：按 mInteractionTimes / mInteractionSizes 改粗细，-1 = 当前状态的粗细（用途按字段名推断，未核实） */
export function pulseOutline(unitId: number) { const e = state.get(unitId) ?? { kind: 'selected' as const, pulseT: 0 }; e.pulseT = 0; state.set(unitId, e); }
/** 可见性（迷雾）：返回 false 的单位不描边。默认全部可见；之后由迷雾那边调用（同 bars.setVisibilityFn） */
export function setOutlineVisibilityFn(fn: ((unitId: number) => boolean) | null) { visFn = fn ?? (() => true); }
export function outlineTargets() { return [...state.entries()].map(([id, e]) => ({ id, kind: e.kind, pulse: e.pulseT })); }

/** 审查复测 M-1：render() 里的临时量（原来每帧 new） */
const OL_V2 = new THREE.Vector2(), OL_COL = new THREE.Color();
export class OutlinePass {
  /** 最近一帧耗时（ms）。profile=true 时在前后 gl.finish()，测 GPU 实际耗时（只在测性能时开） */
  lastMs = 0; profile = false; drawn = 0;
  private rtMask: THREE.WebGLRenderTarget | null = null; private rtA: THREE.WebGLRenderTarget | null = null; private rtB: THREE.WebGLRenderTarget | null = null;
  private maskScene = new THREE.Scene(); private quadScene = new THREE.Scene(); private qcam = new THREE.Camera(); private quad: THREE.Mesh;
  private mBlur: THREE.ShaderMaterial; private mComp: THREE.ShaderMaterial;
  private mats = new Map<string, THREE.MeshBasicMaterial>(); private proxies: THREE.Mesh[] = []; private hidden: THREE.Material;
  constructor(private renderer: THREE.WebGLRenderer, private resolve: (unitId: number) => OutlineTarget | null) {
    this.mBlur = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: BLUR, uniforms: { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false });
    this.mComp = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: COMP, uniforms: { tMask: { value: null }, tBlur: { value: null }, uGain: { value: CFG.edgeGain.value } }, transparent: true, depthTest: false, depthWrite: false, blending: THREE.NormalBlending });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mBlur); this.quad.frustumCulled = false; this.quadScene.add(this.quad);
    this.hidden = new THREE.MeshBasicMaterial({ visible: false });
  }
  /** 审查复测 M-1：src 网格 → 掩码代理网格 */
  private proxyOf = new WeakMap<THREE.Object3D, THREE.Mesh>();
  /** r3_aram_alloc：先按 (颜色对象引用, 系数) 命中——COLORS 四个颜色是模块常量、从不改写；每帧每个目标不再 getHexString + 拼串。未命中走原来的字符串键（同色同系数仍共用一个材质） */
  private matBy = new Map<THREE.Color, Map<number, THREE.MeshBasicMaterial>>();
  private mat(c: THREE.Color, f: number) {
    let by = this.matBy.get(c); if (!by) { by = new Map(); this.matBy.set(c, by); }
    let m = by.get(f); if (m) return m;
    const k = c.getHexString() + f; m = this.mats.get(k);
    if (!m) { m = new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(f), depthTest: false, depthWrite: false, toneMapped: false }); this.mats.set(k, m); }
    by.set(f, m); return m;
  }
  private size(e: Entry, dt: number) {
    const base = e.kind === 'hover' ? W.mMouseOverSize : W.mSelectedSize;
    if (e.pulseT < 0) return base;
    e.pulseT += dt; const T = W.mInteractionTimes, S = W.mInteractionSizes;
    if (e.pulseT >= T[T.length - 1]) { e.pulseT = -1; return base; }
    let i = 0; while (i < T.length - 2 && e.pulseT >= T[i + 1]) i++;
    const a = S[i] < 0 ? base : S[i], b = S[i + 1] < 0 ? base : S[i + 1]; const k = (e.pulseT - T[i]) / Math.max(1e-4, T[i + 1] - T[i]);
    return a + (b - a) * k; // 关键帧之间线性插值（未核实）
  }
  private ensure(w: number, h: number) {
    if (this.rtMask && this.rtMask.width === w && this.rtMask.height === h) return;
    this.rtMask?.dispose(); this.rtA?.dispose(); this.rtB?.dispose();
    const o = { type: THREE.UnsignedByteType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.rtMask = new THREE.WebGLRenderTarget(w, h, o); this.rtA = new THREE.WebGLRenderTarget(w, h, o); this.rtB = new THREE.WebGLRenderTarget(w, h, o);
  }
  /** renderer.render(scene, camera) 之后调用；没有目标直接返回 */
  render(camera: THREE.Camera, dt = 1 / 60) {
    this.drawn = 0;
    if (!state.size) { this.lastMs = 0; return; }
    const t0 = performance.now(); const gl = this.renderer.getContext(); if (this.profile) gl.finish();
    // 代理网格：共用几何体 / 骨骼 / 世界矩阵，子网格可见性跟原材质（建筑隐藏的废墟子网格不进掩码）
    for (const p of this.proxies) p.removeFromParent(); this.proxies.length = 0;
    let maxSize = 0;
    for (const [id, e] of state) {
      if (!visFn(id)) continue; const t = this.resolve(id); if (!t || !t.obj.visible) continue;
      const sz = this.size(e, dt); maxSize = Math.max(maxSize, sz);
      const m = this.mat(COLORS[t.rel], e.kind === 'hover' ? W.mMouseOverColorFactor : W.mSelectedColorFactor);
      t.obj.updateWorldMatrix(true, true);
      t.obj.traverseVisible(o => {
        const src = o as THREE.Mesh; if (!(src as any).isMesh || (src as any).isInstancedMesh || !src.geometry) return;
        // 审查复测 M-1（audit_4 P2-3）：代理网格按 src 缓存（WeakMap，src 释放后跟着回收），不再每帧 new SkinnedMesh / Mesh + 材质数组；几何 / 骨骼变了才重建。画法与原来逐项相同
        let p = this.proxyOf.get(src); const sk = (src as any).isSkinnedMesh ? src as unknown as THREE.SkinnedMesh : null;
        if (!p || p.geometry !== src.geometry || (sk && ((p as THREE.SkinnedMesh).skeleton !== sk.skeleton || (p as THREE.SkinnedMesh).bindMode !== sk.bindMode))) {
          if (sk) { const q = new THREE.SkinnedMesh(sk.geometry, this.hidden); q.bindMode = sk.bindMode; q.bind(sk.skeleton, sk.bindMatrix); p = q; }
          else p = new THREE.Mesh(src.geometry, this.hidden);
          p.matrixAutoUpdate = false; p.matrixWorldAutoUpdate = false; p.frustumCulled = false; this.proxyOf.set(src, p);
        }
        if (Array.isArray(src.material)) { let a = p.material as THREE.Material[]; if (!Array.isArray(a) || a.length !== src.material.length) { a = new Array(src.material.length); p.material = a; } for (let i = 0; i < a.length; i++) a[i] = src.material[i].visible ? m : this.hidden; }
        else p.material = (src.material as THREE.Material).visible ? m : this.hidden;
        p.matrixWorld.copy(src.matrixWorld);
        this.maskScene.add(p); this.proxies.push(p);
      });
    }
    if (!this.proxies.length) { this.lastMs = performance.now() - t0; return; }
    const r = this.renderer; const size = r.getDrawingBufferSize(OL_V2); const w = Math.max(1, size.x), h = Math.max(1, size.y);
    this.ensure(w, h);
    const prevRT = r.getRenderTarget(), prevAuto = r.autoClear; const prevClear = r.getClearColor(OL_COL), prevAlpha = r.getClearAlpha();
    r.autoClear = false; r.setClearColor(0x000000, 0);
    r.setRenderTarget(this.rtMask); r.clear(true, false, false); r.render(this.maskScene, camera);
    // 模糊：步长 = 粗细像素 × 画布高 / 1080，做 mMouseOverBlurPassCount 次（横 + 竖为一次）
    const px = maxSize * h / CFG.sizeUnit.refHeight; let src = this.rtMask!.texture; this.quad.material = this.mBlur;
    for (let i = 0; i < Math.max(1, W.mMouseOverBlurPassCount); i++) {
      this.mBlur.uniforms.tSrc.value = src; this.mBlur.uniforms.uDir.value.set(px / w, 0); r.setRenderTarget(this.rtA); r.clear(true, false, false); r.render(this.quadScene, this.qcam);
      this.mBlur.uniforms.tSrc.value = this.rtA!.texture; this.mBlur.uniforms.uDir.value.set(0, px / h); r.setRenderTarget(this.rtB); r.clear(true, false, false); r.render(this.quadScene, this.qcam);
      src = this.rtB!.texture;
    }
    this.quad.material = this.mComp; this.mComp.uniforms.tMask.value = this.rtMask!.texture; this.mComp.uniforms.tBlur.value = src;
    r.setRenderTarget(prevRT); r.render(this.quadScene, this.qcam);
    r.autoClear = prevAuto; r.setClearColor(prevClear, prevAlpha);
    this.drawn = this.proxies.length;
    for (const p of this.proxies) p.removeFromParent(); this.proxies.length = 0;
    if (this.profile) gl.finish(); this.lastMs = performance.now() - t0;
  }
  dispose() { this.rtMask?.dispose(); this.rtA?.dispose(); this.rtB?.dispose(); this.rtMask = this.rtA = this.rtB = null; }
}
