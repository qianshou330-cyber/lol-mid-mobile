import * as THREE from 'three';
import CFG from '../../config/bloom.json';
/**
 * M5 选择性泛光：只把特效层（roots：Vfx.root、StructureFx.root、StructureVfx 各系统组）用同一相机画进半精度离屏缓冲（黑底、HalfFloat，叠加可超过 1），
 * 亮度阈值（soft knee）→ 逐级降采样 + 可分离高斯模糊（mips 级）→ 按 radius 加权求和 × strength，加法混合叠回屏幕。
 * 地图/英雄/建筑不画进缓冲，所以不会整体变亮变糊。已知取舍：特效缓冲不做场景深度遮挡（粒子本身不写深度，被建筑挡住的光晕会透出一点）。
 * 开关：config/bloom.json enabled（2026-11-16 起为 true）给出初值；进局后由画质档 QTier.bloom 决定（桌面三档开、手机三档关，见 gameApp onApply / applyBloomTier）。
 * URL ?bloom=1 强开、?bloom=0 强关（优先于画质档）；?bloomThr/bloomStr/bloomRad/bloomRes 覆盖 config/bloom.json。
 */
export interface BloomOpts { enabled: boolean; threshold: number; strength: number; radius: number; resolution: number; mips: number; clamp: number }
export function bloomOpts(params: URLSearchParams): BloomOpts {
  const n = (k: string, d: number) => { const v = params.get(k); return v !== null && v !== '' && isFinite(+v) ? +v : d; };
  const b = params.get('bloom');
  return { enabled: b === null ? !!CFG.enabled : b === '1' || b === 'true', threshold: n('bloomThr', CFG.threshold), strength: n('bloomStr', CFG.strength), radius: n('bloomRad', CFG.radius), resolution: n('bloomRes', CFG.resolution), mips: Math.max(1, Math.min(6, Math.round(n('bloomMips', CFG.mips)))), clamp: n('bloomClamp', (CFG as any).clamp ?? 0) };
}
/** 审查 P1-1：按画质档设泛光开关。URL 显式 ?bloom=1/true 强开、?bloom=0/false 强关；没写 = 跟档位（t.bloom） */
export function applyBloomTier(o: BloomOpts, tierBloom: boolean, params: URLSearchParams) {
  const b = params.get('bloom'); o.enabled = b === '1' || b === 'true' ? true : b === '0' || b === 'false' ? false : tierBloom;
}
const TK = ['t0', 't1', 't2', 't3', 't4', 't5'];
const VS = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const THR = `uniform sampler2D tSrc; uniform float uThr; uniform float uClamp; varying vec2 vUv;
void main() { vec3 c = texture2D(tSrc, vUv).rgb; float m0 = max(c.r, max(c.g, c.b)); if (uClamp > 0.0 && m0 > uClamp) c *= uClamp / m0; float l = max(c.r, max(c.g, c.b)); float k = uThr * 0.5;
  float s = clamp(l - uThr + k, 0.0, 2.0 * k); s = s * s / (4.0 * k + 1e-5); float w = max(s, l - uThr) / max(l, 1e-5); gl_FragColor = vec4(c * w, 1.0); }`;
const BLUR = `uniform sampler2D tSrc; uniform vec2 uDir; varying vec2 vUv;
void main() { vec3 c = texture2D(tSrc, vUv).rgb * 0.2270270; vec2 o1 = uDir * 1.3846153, o2 = uDir * 3.2307692;
  c += (texture2D(tSrc, vUv + o1).rgb + texture2D(tSrc, vUv - o1).rgb) * 0.3162162; c += (texture2D(tSrc, vUv + o2).rgb + texture2D(tSrc, vUv - o2).rgb) * 0.0702703; gl_FragColor = vec4(c, 1.0); }`;
const COMP = `uniform sampler2D t0; uniform sampler2D t1; uniform sampler2D t2; uniform sampler2D t3; uniform sampler2D t4; uniform sampler2D t5; uniform float w[6]; uniform float uStr; varying vec2 vUv;
void main() { vec3 c = texture2D(t0, vUv).rgb * w[0] + texture2D(t1, vUv).rgb * w[1] + texture2D(t2, vUv).rgb * w[2] + texture2D(t3, vUv).rgb * w[3] + texture2D(t4, vUv).rgb * w[4] + texture2D(t5, vUv).rgb * w[5];
  gl_FragColor = vec4(c * uStr, 1.0); }`;
export class Bloom {
  private fx: THREE.WebGLRenderTarget; private a: THREE.WebGLRenderTarget[] = []; private b: THREE.WebGLRenderTarget[] = [];
  private quad: THREE.Mesh; private scene = new THREE.Scene(); private cam = new THREE.Camera();
  private mThr: THREE.ShaderMaterial; private mBlur: THREE.ShaderMaterial; private mComp: THREE.ShaderMaterial;
  private w = 0; private h = 0;
  /** r3 alloc_p3：render() / size() 每帧原来 new 的 Color / Vector2，以及权重的 ws 数组 + reduce 闭包 + map 新数组，改成实例级复用（数值逐值相同，见 tools/leak/bloomEquiv.test.ts） */
  private _cc = new THREE.Color(); private _sz = new THREE.Vector2(); private _ws = [0, 0, 0, 0, 0, 0];
  /** 最近一帧泛光耗时（ms，CPU 侧提交 + gl.finish 不计；性能对比用页面整体帧时间） */
  constructor(public renderer: THREE.WebGLRenderer, public o: BloomOpts) {
    const rt = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.fx = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    for (let i = 0; i < 6; i++) { this.a.push(rt()); this.b.push(rt()); }
    this.mThr = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: THR, uniforms: { tSrc: { value: null }, uThr: { value: o.threshold }, uClamp: { value: o.clamp } }, depthTest: false, depthWrite: false });
    this.mBlur = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: BLUR, uniforms: { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false });
    const cu: Record<string, THREE.IUniform> = { w: { value: [0, 0, 0, 0, 0, 0] }, uStr: { value: o.strength } }; for (let i = 0; i < 6; i++) cu['t' + i] = { value: null };
    this.mComp = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: COMP, uniforms: cu, depthTest: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mThr); this.quad.frustumCulled = false; this.scene.add(this.quad);
  }
  private size() {
    const v = this.renderer.getDrawingBufferSize(this._sz); if (v.x === this.w && v.y === this.h) return; this.w = v.x; this.h = v.y;
    const r = this.o.resolution; this.fx.setSize(Math.max(1, Math.round(v.x * r)), Math.max(1, Math.round(v.y * r)));
    for (let i = 0; i < 6; i++) { const s = r / (1 << i); const W = Math.max(1, Math.round(v.x * s)), H = Math.max(1, Math.round(v.y * s)); this.a[i].setSize(W, H); this.b[i].setSize(W, H); }
  }
  private pass(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) { this.quad.material = m; this.renderer.setRenderTarget(to); this.renderer.render(this.scene, this.cam); }
  /** 主场景画完之后调用：roots = 特效层根节点 */
  render(camera: THREE.Camera, roots: THREE.Object3D[]) {
    if (!this.o.enabled) return; const R = this.renderer; this.size();
    const prevT = R.getRenderTarget(), prevAC = R.autoClear, cc = R.getClearColor(this._cc), ca = R.getClearAlpha();
    R.autoClear = false; R.setRenderTarget(this.fx); R.setClearColor(0x000000, 1); R.clear(true, true, false);
    for (const r of roots) if (r.visible && r.parent) R.render(r, camera);
    this.mThr.uniforms.tSrc.value = this.fx.texture; this.mThr.uniforms.uThr.value = this.o.threshold; this.mThr.uniforms.uClamp.value = this.o.clamp; this.pass(this.mThr, this.a[0]);
    const n = this.o.mips;
    for (let i = 0; i < n; i++) {
      const src = i === 0 ? this.a[0] : this.a[i - 1];
      if (i > 0) { this.mBlur.uniforms.tSrc.value = src.texture; this.mBlur.uniforms.uDir.value.set(0, 0); this.pass(this.mBlur, this.a[i]); } // 降采样（线性过滤）
      this.mBlur.uniforms.tSrc.value = this.a[i].texture; this.mBlur.uniforms.uDir.value.set(1 / this.a[i].width, 0); this.pass(this.mBlur, this.b[i]);
      this.mBlur.uniforms.tSrc.value = this.b[i].texture; this.mBlur.uniforms.uDir.value.set(0, 1 / this.a[i].height); this.pass(this.mBlur, this.a[i]);
    }
    // radius：0 = 只用最细一级，1 = 各级平均（Unreal 风格 lerp(f, 1.2-f, radius)）
    const ws = this._ws, tu = this.mComp.uniforms; for (let i = 0; i < 6; i++) { const f = 1 - i / Math.max(1, n - 1) * 0.8; ws[i] = i < n ? f + (1.2 - f - f) * this.o.radius : 0; tu[TK[i]].value = this.a[Math.min(i, n - 1)].texture; } // TK：原来每帧 't' + i 拼字符串
    let sum = 0; for (let i = 0; i < 6; i++) sum = sum + ws[i]; sum = sum || 1; const wv = tu.w.value as number[], mn = Math.min(n, 3); for (let i = 0; i < 6; i++) wv[i] = ws[i] / sum * mn; // 与原 reduce((x, y) => x + y, 0) || 1、map(x => x / sum * Math.min(n, 3)) 同运算顺序；w 的数组原地改（three 每帧照样整组上传）
    this.mComp.uniforms.uStr.value = this.o.strength; this.pass(this.mComp, prevT);
    R.setClearColor(cc, ca); R.autoClear = prevAC;
  }
  dispose() { this.fx.dispose(); this.a.forEach(t => t.dispose()); this.b.forEach(t => t.dispose()); }
}
