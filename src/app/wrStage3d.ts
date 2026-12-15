/**
 * gap/wr_ui polish1：峡谷手机端「3D 英雄舞台」——大厅主菜单 / 英雄详情 / 英雄姿势页的主角改成真 3D 模型（不再用暗化 2D 原画糊底）。
 * 复用只读的 UnitView（src/render/unitView.ts，同对局里的英雄模型 / 烘焙待机动作；几何体与贴图按单位共享缓存），不改 src/game。
 *   - 独立小场景：三点打光（暖色主光 + 冷色补光 + 青色背光）+ 菲涅尔轮廓光（只加在舞台克隆材质上，不动共享材质）
 *     + 脚下海克斯能量环 / 地面光斑 / 接触阴影 + 身后城邦氛围光晕 + 漂浮光尘
 *   - 渲到离屏纹理（WebGLRenderTarget，MSAA 4），在 UiLayer 里当普通贴图节点按 z 序摆（背景之上、按钮之下），所以页面其它控件照旧
 *   - 待机：烘焙 idle 循环 + 呼吸（微缩放）+ 缓慢左右微转；拖动舞台区域可转身
 *   - 切页 / 离开：显示节点脱离场景 → 每帧回调自动注销 → 下一帧释放离屏纹理、摘掉模型（同一个 WebGL 上下文，不另建 canvas）
 * 只在峡谷 + 触屏横屏的前台页面调用（frontWR.ts / frontWR4.ts），大乱斗 / 桌面 / 局内一律不建。
 */
import * as THREE from 'three';
import { Icon, Button, shown, type UiLayer, type Rect } from '../ui/ui';
import { UnitView } from '../render/unitView';
import { onTick, RING_GLSL } from '../ui/touch/wrStyle';

type F = any;
const RIM_KEY = 'wrstage-rim';
/** 舞台用的克隆材质：在 Lambert 光照后加菲涅尔轮廓光（青色）+ 轻微提亮暗部（客户端展示模型的观感） */
function rimMat(m: THREE.Material, rim: THREE.Color): THREE.Material {
  if (!(m as any).isMeshLambertMaterial) return m;
  const c = (m as THREE.MeshLambertMaterial).clone();
  c.onBeforeCompile = sh => {
    sh.uniforms.uRimC = { value: rim };
    sh.fragmentShader = 'uniform vec3 uRimC;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', `
      { vec3 nn = normalize(normal); vec3 vv = normalize(vViewPosition); float fr = pow(1.0 - clamp(abs(dot(nn, vv)), 0.0, 1.0), 2.6);
        float up = clamp(nn.y * 0.5 + 0.5, 0.0, 1.0);
        outgoingLight = outgoingLight * 1.06 + uRimC * fr * (0.55 + 0.6 * up) + diffuseColor.rgb * 0.04; }
      #include <opaque_fragment>`);
  };
  c.customProgramCacheKey = () => RIM_KEY;
  return c;
}
const FLOOR_FS = `uniform float uTime; uniform vec3 uA; uniform vec3 uB; varying vec2 vUv;
${RING_GLSL}
float hexGrid(vec2 p){ p *= 9.0; vec2 r = vec2(1.0, 1.7320508); vec2 h = r * 0.5; vec2 a = mod(p, r) - h; vec2 b = mod(p - h, r) - h; vec2 g = dot(a, a) < dot(b, b) ? a : b; vec2 q = abs(g); return max(q.x * 0.866025 + q.y * 0.5, q.y); }
void main(){
  vec2 p = (vUv - 0.5) * 2.0; float r = length(p);
  vec3 c = hexRing(p * 1.04, uTime, uA, uB, 1.0, 60.0) * 0.9;
  float hg = hexGrid(p); c += uA * (1.0 - smoothstep(0.43, 0.47, hg)) * 0.0 + uA * smoothstep(0.44, 0.5, hg) * 0.10 * (1.0 - smoothstep(0.2, 0.95, r));
  c += mix(uA, vec3(1.0), 0.3) * 0.32 * exp(-r * r * 9.0);   // 脚下光斑（地面倒影）
  float pulse = fract(uTime * 0.35); c += uA * 0.5 * exp(-pow((r - pulse) / 0.025, 2.0)) * (1.0 - pulse);   // 扩散脉冲环
  c *= 1.0 - smoothstep(0.9, 1.0, r);
  gl_FragColor = vec4(c, 1.0);
}`;
const SHADOW_FS = `varying vec2 vUv; void main(){ float r = length((vUv - 0.5) * 2.0); float a = 0.75 * exp(-r * r * 4.0); gl_FragColor = vec4(0.0, 0.0, 0.0, a); }`;
const BACK_FS = `uniform vec3 uA; uniform vec3 uB; uniform float uTime; varying vec2 vUv;
void main(){ vec2 p = (vUv - 0.5) * 2.0; float r = length(p * vec2(1.0, 0.8));
  vec3 c = uA * 0.42 * exp(-r * r * 2.6) + uB * 0.3 * exp(-r * r * 6.0) * (0.85 + 0.15 * sin(uTime * 1.3));
  float beam = exp(-pow(p.x / 0.16, 2.0)) * smoothstep(-1.0, 0.2, p.y) * (1.0 - smoothstep(0.2, 1.0, p.y)); c += mix(uA, vec3(1.0), 0.4) * beam * 0.22;
  c *= 1.0 - smoothstep(0.55, 1.0, r); gl_FragColor = vec4(c, 1.0); }`;
const DUST_VS = `attribute vec4 aSeed; uniform float uTime; uniform float uPx; varying float vA; varying float vG;
void main(){ float ph = fract(aSeed.y + uTime * (0.05 + aSeed.z * 0.06)); vec3 p = vec3((aSeed.x - 0.5) * 2.4, ph * 2.2, (aSeed.w - 0.5) * 1.2);
  p.x += sin(uTime * 0.8 + aSeed.w * 20.0) * 0.06; vA = smoothstep(0.0, 0.2, ph) * (1.0 - smoothstep(0.65, 1.0, ph)); vG = step(0.5, fract(aSeed.x * 7.0));
  vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = uPx * (2.0 + aSeed.z * 4.0) * (3.0 / -mv.z); }`;
const DUST_FS = `uniform vec3 uA; uniform vec3 uB; varying float vA; varying float vG; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; float a = (exp(-r * r * 8.0) + 0.3 * exp(-r * r * 2.0)) * vA; if (a < 0.004) discard; gl_FragColor = vec4(mix(mix(uA, uB, vG), vec3(1.0), 0.45) * a, 1.0); }`;
const ADD = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor } as const;
const VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;

export interface StageOpts {
  /** 单位 ID（assets_riot/public/riot/units/<id>）；拿不到时退回 fallback */
  unit: string; fallback?: string;
  /** 模型在舞台矩形里的水平位置（0–1）与脚底高度（0–1，自上而下）、身高占矩形高的比例 */
  cx?: number; foot?: number; height?: number;
  /** 默认朝向（弧度，0 = 正对镜头）与左右微转幅度 */
  yaw?: number; sway?: number;
  /** 能量环主色 / 副色、轮廓光色 */
  a?: number; b?: number; rim?: number;
  /** 'idle' 待机；'aggressive' 待机里每 4.5 秒做一次普攻动作 */
  pose?: 'idle' | 'aggressive';
  z?: number; drag?: boolean; floor?: boolean; back?: boolean;
  /** pixel_fix_v3：false = 不画脚下能量环（只留地面接触阴影；官方英雄展示页只有投影、没有发光环） */
  ring?: boolean;
  /** 脚下能量环半径（身高的倍数） */
  ringR?: number;
  /** polish4：主题打光（'sun' 暖沙金阳光 / 'ice' 冷白冰光），缺省 = 原海克斯蓝金 */
  light?: 'sun' | 'ice';
}
/** 打光主题：[天光, 地光, 强度, 主光, 强度, 补光, 强度, 轮廓光, 强度] */
const LIGHTS: Record<string, [number, number, number, number, number, number, number, number, number]> = {
  hex: [0xbcd4ff, 0x2a3240, 1.5, 0xfff0d8, 2.5, 0x7fb0ff, 0.95, 0x7fe6ff, 2.4],
  sun: [0xffe8c4, 0x6a4a24, 1.75, 0xffdca0, 3.1, 0xffc890, 0.8, 0xffd27a, 2.6],
  ice: [0xdcefff, 0x2c4058, 1.8, 0xf2f8ff, 2.9, 0x9cc8ff, 1.0, 0x9fe4ff, 2.8],
};
export class WRStage {
  scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(26, 1, 1, 20000);
  rt: THREE.WebGLRenderTarget | null = null; view: UnitView | null = null; unit = ''; loading = '';
  floor: THREE.Mesh; shadow: THREE.Mesh; back: THREE.Mesh; dust: THREE.Points; heroRoot = new THREE.Group(); rimC = new THREE.Color(0x58d0ff);
  o: StageOpts = { unit: '' }; disp: Icon | null = null; yawDrag = 0; dragX: number | null = null; t = 0; nextAtk = 3; h = 300; ready = false;
  uA = { value: new THREE.Color(0x3fc8ff) }; uB = { value: new THREE.Color(0xe8c46a) }; uT = { value: 0 }; uPx = { value: 2 };
  L!: { hemi: THREE.HemisphereLight; key: THREE.DirectionalLight; fill: THREE.DirectionalLight; back: THREE.DirectionalLight };
  constructor(public ui: UiLayer) {
    const L = this.L = { hemi: new THREE.HemisphereLight(0xbcd4ff, 0x2a3240, 1.5), key: new THREE.DirectionalLight(0xfff0d8, 2.5), fill: new THREE.DirectionalLight(0x7fb0ff, 0.95), back: new THREE.DirectionalLight(0x7fe6ff, 2.4) };
    L.key.position.set(-0.6, 0.9, 0.85); L.fill.position.set(0.9, 0.3, 0.6); L.back.position.set(0.2, 0.8, -1.0);
    Object.values(L).forEach(l => this.scene.add(l));
    const U = { uTime: this.uT, uA: this.uA, uB: this.uB };
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FLOOR_FS, uniforms: U, depthTest: true, ...ADD }));
    this.floor.rotation.x = -Math.PI / 2; this.floor.renderOrder = 1;
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: SHADOW_FS, transparent: true, depthWrite: false, depthTest: true }));
    this.shadow.rotation.x = -Math.PI / 2; this.shadow.renderOrder = 2;
    this.back = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: BACK_FS, uniforms: U, depthTest: true, ...ADD })); this.back.renderOrder = 0;
    const n = 110, g = new THREE.BufferGeometry(), seed = new Float32Array(n * 4); let s = 11; for (let i = 0; i < n * 4; i++) seed[i] = (s = (s * 16807) % 2147483647) / 2147483647;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    this.dust = new THREE.Points(g, new THREE.ShaderMaterial({ vertexShader: DUST_VS, fragmentShader: DUST_FS, uniforms: { uTime: this.uT, uA: this.uA, uB: this.uB, uPx: this.uPx }, depthTest: true, ...ADD })); this.dust.frustumCulled = false; this.dust.renderOrder = 5;
    this.scene.add(this.back, this.floor, this.shadow, this.heroRoot, this.dust);
    window.addEventListener('pointerup', () => { this.dragX = null; });
    WRStage.all.add(this);
  }
  /** r3 回大厅泄漏 round2：所有舞台实例（备战页 / 加载页 / 结算 MVP 投票页各自 new，数量有限、本来就常驻）。gameApp.backToLobby 在 UnitView.evictUnused 之前调 freeAll，
   *  否则舞台要等下一帧 ui.pre 里的 onTick 发现节点被摘才释放模型 → 这局 MVP 投票页 5 个队友模型的共享几何 / 贴图赶不上本轮 evict */
  static all = new Set<WRStage>();
  static freeAll() { for (const s of WRStage.all) s.free(); }
  /** rimMat 每次 load 为每个子网格克隆一份材质（贴图共享），换模型 / 释放时要 dispose，否则 program 引用计数和渲染器材质属性一直留着 */
  private rims: THREE.Material[] = [];
  private dropRims() { for (const m of this.rims) m.dispose(); this.rims = []; }
  static of(f: F): WRStage { return (f._wrStage ??= new WRStage(f.ui)); }
  /** 在 rect（UI 坐标）建显示节点并（必要时）换模型；页面每次重建都调一次，模型不重复加载 */
  mount(rect: Rect, o: StageOpts) {
    const ui = this.ui; this.o = o;
    this.uA.value.set(o.a ?? 0x3fc8ff); this.uB.value.set(o.b ?? 0xe8c46a); this.rimC.set(o.rim ?? 0x58d0ff);
    { const T = LIGHTS[o.light ?? 'hex'], L = this.L; L.hemi.color.set(T[0]); L.hemi.groundColor.set(T[1]); L.hemi.intensity = T[2]; L.key.color.set(T[3]); L.key.intensity = T[4]; L.fill.color.set(T[5]); L.fill.intensity = T[6]; L.back.color.set(T[7]); L.back.intensity = T[8]; }
    const ic = this.disp = new Icon(ui, rect, null, o.z ?? -4, { noSkel: true }); ic.mesh.visible = false;
    ic.mat.blending = THREE.CustomBlending; ic.mat.blendSrc = THREE.OneFactor; ic.mat.blendDst = THREE.OneMinusSrcAlphaFactor; ic.mat.blendSrcAlpha = THREE.OneFactor; ic.mat.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    (ic as any)._stage = this;
    if (o.drag !== false) { const b = new Button(ui, rect, '', () => {}, { snd: null, z: -1, drag: (x: number) => { if (this.dragX != null) this.yawDrag += (x - this.dragX) * 0.012; this.dragX = x; } }); b.panel.mesh.visible = false; (b as any)._name = '3D舞台'; }
    this.floor.visible = o.floor !== false && o.ring !== false; this.shadow.visible = o.floor !== false;
    let hid = 0;
    onTick(ui, ic.obj, (dt, _t, r) => { hid = 0; this.frame(ic, rect, dt, r); });
    // 页面还在但整屏被藏（进对局 / 切到别的屏）超过 1.5 秒：先释放离屏纹理和模型；节点被摘掉（页面重建 / 清屏）：立刻释放
    onTick(ui, ic.obj, dt => { if (!shown(ic.obj)) { hid += dt; if (hid > 1.5 && this.disp === ic && this.rt) this.free(); } }, true, () => this.release(ic));
    return ic;
  }
  private async load(unit: string, fb?: string) {
    this.loading = unit; this.ui.pending++;
    try {
      let v: UnitView | null = null; let id = unit;
      for (const u of [unit, fb].filter(Boolean) as string[]) { try { v = await UnitView.create(this.rend!, u); id = u; break; } catch { /* 下一个 */ } }
      // r3 回大厅泄漏 round2：加载途中被 free()（页面摘掉 / 藏起超过 1.5 秒）或换了别的英雄 → 新建的实例没人接手。原来直接 return：UnitView 的 live 计数永远 +1，
      // 这个英雄的共享几何 / 材质贴图从此 evictUnused 不掉（每局随机队友 → 每局累加）。这里释放掉
      if (this.loading !== unit || !v) { v?.dispose(); return; }
      this.view?.dispose(); this.heroRoot.clear(); this.dropRims(); this.view = v; this.unit = unit; this.ready = false;
      { const ms = v.subMats.map(m => rimMat(m, this.rimC)); this.rims = ms.filter((m, i) => m !== v.subMats[i]); (v.mesh as any).material = ms; }
      v.play('idle', { loop: true }); this.heroRoot.add(v.root); void id;
      // 量身高：manifest 包围盒（skinScale 已乘进 root）
      const b = v.worldBox(); this.h = Math.max(60, b.max.y - Math.max(0, b.min.y)); this.ready = true; this.nextAtk = 5;
    } finally { this.ui.pending--; if (this.loading === unit) this.loading = ''; }
  }
  rend: THREE.WebGLRenderer | null = null;
  private frame(ic: Icon, rect: Rect, dt: number, r: THREE.WebGLRenderer) {
    this.rend = r;
    if (this.o.unit && this.unit !== this.o.unit && this.loading !== this.o.unit) void this.load(this.o.unit, this.o.fallback);
    const pr = r.getPixelRatio() * (this.ui.frame?.s ?? 1); const W = Math.max(2, Math.min(2048, Math.round(rect.w * pr))), H = Math.max(2, Math.min(2048, Math.round(rect.h * pr)));
    if (!this.rt || this.rt.width !== W || this.rt.height !== H) { this.rt?.dispose(); this.rt = new THREE.WebGLRenderTarget(W, H, { samples: 4, depthBuffer: true }); this.rt.texture.colorSpace = THREE.NoColorSpace; }
    if (ic.mat.map !== this.rt.texture) { ic.mat.map = this.rt.texture; ic.mat.needsUpdate = true; }
    this.t += dt; this.uT.value = this.t; this.uPx.value = pr;
    const v = this.view; const o = this.o;
    if (v && this.ready) {
      v.update(dt);
      if (o.pose === 'aggressive') { this.nextAtk -= dt; if (this.nextAtk <= 0 && v.clipName === 'idle') { v.play('attack', { loop: false, fade: 0.15 }) || v.play('Q', { loop: false, fade: 0.15 }); this.nextAtk = 6; } else if (v.clipName !== 'idle' && v.finished) v.play('idle', { loop: true, fade: 0.25 }); }
      const br = 1 + 0.008 * Math.sin(this.t * 2.1);
      this.heroRoot.scale.set(1, br, 1);
      this.heroRoot.rotation.y = (o.yaw ?? 0) + Math.sin(this.t * 0.45) * (o.sway ?? 0.16) + this.yawDrag;
    }
    // 相机：按身高把脚放在 foot、身高占 height
    const h = this.h, asp = W / H; const cam = this.camera; cam.aspect = asp; const fov = 26; cam.fov = fov;
    const frac = o.height ?? 0.62; const viewH = h / frac; const dist = (viewH / 2) / Math.tan((fov * Math.PI) / 360);
    const foot = o.foot ?? 0.86, cx = o.cx ?? 0.5;
    const eyeY = h * 0.55; cam.position.set(0, eyeY + dist * 0.12, dist); cam.lookAt(0, eyeY, 0); cam.updateMatrixWorld();
    // 视口偏移：让原点（脚底）落到矩形 (cx, foot)
    cam.updateProjectionMatrix();
    const pFoot = new THREE.Vector3(0, 0, 0).project(cam); const wantX = cx * 2 - 1, wantY = 1 - foot * 2;
    cam.projectionMatrix.elements[8] += pFoot.x - wantX; cam.projectionMatrix.elements[9] += pFoot.y - wantY; cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    const R = h * (o.ringR ?? 0.72); this.floor.scale.set(R * 2, R * 2, 1); this.floor.position.set(0, 1, 0);
    this.shadow.scale.set(h * 0.9, h * 0.5, 1); this.shadow.position.set(0, 2, 0);
    this.back.scale.set(h * 1.5, h * 1.5, 1); this.back.position.set(0, h * 0.55, -h * 0.6); this.back.visible = o.back !== false;
    this.dust.scale.setScalar(h * 0.75); this.dust.position.set(0, 0, 0);
    // 渲到离屏纹理
    const prevT = r.getRenderTarget(), prevC = r.getClearColor(new THREE.Color()), prevA = r.getClearAlpha(), prevAuto = r.autoClear;
    r.setRenderTarget(this.rt); r.setClearColor(0x000000, 0); r.autoClear = true; r.clear(); r.render(this.scene, cam);
    r.setRenderTarget(prevT); r.setClearColor(prevC, prevA); r.autoClear = prevAuto;
    if (v && this.ready) ic.mesh.visible = true;
  }
  /** 显示节点不在了：释放离屏纹理、摘模型（共享几何 / 贴图留在 UnitView 缓存里，下次进页面秒出） */
  private release(ic: Icon) { if (this.disp !== ic) return; this.disp = null; queueMicrotask(() => { if (!this.disp) this.free(); }); }
  free() { this.rt?.dispose(); this.rt = null; if (this.disp) { this.disp.mat.map = null; this.disp.mesh.visible = false; } this.view?.dispose(); this.heroRoot.clear(); this.dropRims(); this.view = null; this.unit = ''; this.loading = ''; this.yawDrag = 0; }
}
/** 方便调用：f = FrontFlow */
export const stage3d = (f: F, rect: Rect, o: StageOpts) => WRStage.of(f).mount(rect, o);
