/**
 * aram3d v7（Blender 3D 胜利演出）：冰蓝碎晶聚拢 → 金属浮雕金色牌匾 + 3D 金蓝羽翼。只峡谷手机端「胜利」用（失败页 / 大乱斗 / 桌面不走这里）。
 *   资产：/ref/wr/v7/victory_v7.glb —— tools/blender/victory_v7.py 用 Blender 4.2 headless 生成（运行时素材，不进 git，部署时随 ref/ 同步）。
 *   动画：glb 里的场景动画（R2：15 块大碎晶 0.02–0.62 s 从水晶周围升起 → 翻滚 → 拼合；金框 0.26–0.66 s 从右下方随碎晶一起合拢；羽翼 0.92–1.62 s 逐片展开），这里用 AnimationMixer.setTime(T) 按时间轴直接定格，可 seek、可逐帧录屏。
 *   之后的效果全在 Three.js：碎晶冰蓝 → 古铜（uIce）、0.90 s 交接闪光、金属扫光、羽翼呼吸微动 / 流光、宝石脉动。
 *   渲染：独立透视相机画进离屏 RT（sRGB、4×MSAA、透明底预乘），再用一块全屏面片贴回 UiLayer —— 不开第二个 WebGL 上下文、不碰游戏场景。
 * 时间轴 T（秒）：T = 0 碎晶开始喷出（gameApp 结束演出里由 outro.t 推出）；T = V7_HANDOFF 进胜利页，胜利页 VictoryFx 用 T = V7_HANDOFF + fx.t 接着走，画面连续。
 * ?v7=0 关闭（回到 7eeab14 的电脑版横幅 + 2D 牌匾 + Shader 羽翼）。
 */
import { buildEnvRTs, disposeEnvRTs } from './pmremEnv'; // r3 leakfix 候选 6
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { UiNode, type UiLayer, type Rect } from '../ui';
import { onTick } from './wrStyle';

export const V7_URL = '/ref/wr/v7/victory_v7.glb';
export const V7_ON = typeof location === 'undefined' || !/(?:^|[?&])v7=0(?:&|$)/.test(location.search);
/** 碎晶拼合 + 金框定位后，交给胜利页的时刻（T 秒） */
export const V7_HANDOFF = 0.9;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const sm = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

type Asset = { scene: THREE.Group; clip: THREE.AnimationClip };
let ASSET: Promise<Asset | null> | null = null;
/** 预载 glb（结束演出开始时调用；约 0.44 MB，gzip 约 0.17 MB） */
export function preloadVictory3d(): Promise<Asset | null> {
  if (!ASSET) ASSET = new GLTFLoader().loadAsync(V7_URL).then(g => ({ scene: g.scene, clip: new THREE.AnimationClip('Victory', -1, g.animations.flatMap(a => a.tracks)) }))
    .catch(e => { console.warn('[v7] victory_v7.glb 加载失败，回退 2D 牌匾', e); return null; });
  return ASSET;
}

// ============================== 材质 ==============================
const NOISE = 'float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }\n' +
  'float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y); }\n' +
  'float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++){ s += a * vnoise(p); p = p * 2.03 + 1.7; a *= 0.5; } return s; }\n';
const LIT_VS = 'varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying vec3 vW;\n' +
  'void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vUv = uv; gl_Position = projectionMatrix * mv; }';
/** R3 冰板（官方 f_6.6 / f_7.0）：深钴蓝宝石半透厚冰——按切面法线明暗起伏，锐利青白菲涅尔棱线 + 尖锐镜面，内部不规则发光电青冰裂脉络；闪光后整块冰淡出（只留深色内底） */
const ICE_FS = 'uniform float uIce; uniform float uFlash; uniform float uTime; uniform float uOp;\nvarying vec3 vN; varying vec3 vV; varying vec2 vUv; varying vec3 vW;\n' + NOISE + `
void main(){
  vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N; vec3 V = normalize(vV);
  float ndv = clamp(abs(dot(N, V)), 0.0, 1.0); float fr = pow(1.0 - ndv, 3.0);
  vec3 L = normalize(vec3(-0.45, 0.7, 0.55)); vec3 H = normalize(L + V);
  float sp = pow(max(dot(N, H), 0.0), 140.0); float sp2 = pow(max(dot(N, normalize(vec3(0.6, -0.3, 0.75) + V)), 0.0), 60.0);
  float facet = 0.5 + 0.5 * dot(N, normalize(vec3(-0.5, 0.6, 0.4)));
  float n = fbm(vUv * vec2(9.0, 4.0) + 3.1); float n2 = fbm(vUv * vec2(22.0, 11.0) - 1.3);
  float vein = 1.0 - smoothstep(0.0, 0.035, abs(fbm(vUv * vec2(6.0, 3.0) + vec2(n2 * 0.6, 0.0)) - 0.5));
  vec3 deep = vec3(0.004, 0.025, 0.19), mid = vec3(0.02, 0.12, 0.48);
  vec3 ice = mix(deep, mid, smoothstep(0.15, 0.95, facet) * (0.55 + 0.45 * n)) + vec3(0.45, 0.85, 1.0) * fr * 0.45 + vec3(0.85, 0.97, 1.0) * (sp * 1.6 + sp2 * 0.35) + vec3(0.25, 0.85, 1.0) * vein * 0.55;
  vec3 col = ice + vec3(0.75, 0.92, 1.0) * uFlash;
  float a = (0.62 + 0.3 * fr + 0.2 * vein) * uIce * uOp; a = min(a, 1.0);
  gl_FragColor = vec4(col * a, a);
}`;
/** 冰块正面内缘的细电青裂纹线（拼合后连成裂纹网）；闪光后消失 */
const CRACK_FS = 'uniform float uIce; uniform float uFlash; uniform float uTime; uniform float uOp;\nvarying vec3 vN; varying vec3 vV; varying vec2 vUv; varying vec3 vW;\n' + `
void main(){
  vec3 c = vec3(0.25, 0.88, 1.0) * (0.9 + 0.2 * sin(uTime * 4.0 + vW.x * 3.0)) + vec3(0.8, 0.95, 1.0) * uFlash;
  float a = (0.7 + 0.25 * k) * uIce * uOp;
  gl_FragColor = vec4(c * a, a * 0.3);
}`;
/** R3 羽翼（官方 24_victory）：柔滑的半透暗青能量羽丝——横向软羽化（中心细亮芯 + 两边雾化渐隐），根部极淡暗金，末梢渐隐，沿羽丝缓慢流光；宽雾羽（v ≥ 2）只是一层极淡的青雾。加色 */
const WING_FS = 'uniform float uTime; uniform float uOp; uniform float uGlow;\nvarying vec3 vN; varying vec3 vV; varying vec2 vUv; varying vec3 vW;\n' + NOISE + `
void main(){
  float u = vUv.x; float haze = step(1.5, vUv.y); float x = fract(vUv.y); if (vUv.y > 0.999 && vUv.y < 1.5) x = 1.0; if (vUv.y > 2.999) x = 1.0;
  float soft = pow(max(sin(3.14159 * x), 0.0), mix(1.6, 2.2, haze));
  float core = exp(-pow((x - 0.5) / 0.11, 2.0)) * (1.0 - haze);
  float flow = 0.55 + 0.45 * fbm(vec2(u * 6.0 - uTime * 0.9, vW.y * 1.5 + x * 2.0));
  vec3 teal = mix(vec3(0.03, 0.22, 0.24), vec3(0.16, 0.62, 0.60), core);
  vec3 col = mix(vec3(0.30, 0.20, 0.07), teal, smoothstep(0.0, 0.12, u));
  float along = smoothstep(0.0, 0.06, u) * (1.0 - smoothstep(0.55, 1.0, u));
  float a = mix(soft * 0.42 + core * 0.75, soft * 0.16 * (0.6 + 0.8 * flow), haze) * along * flow * uOp * (1.0 + 0.5 * uGlow);
  gl_FragColor = vec4(col * a, 0.0);
}`;
/** （R3 起羽翼不再有羽边，保留材质以兼容旧 glb） */
const RIM_FS = 'uniform float uTime; uniform float uOp; uniform float uGlow;\nvarying vec3 vN; varying vec3 vV; varying vec2 vUv; varying vec3 vW;\n' + 'void main(){ gl_FragColor = vec4(0.0); }';
const GEM_FS = 'uniform float uTime; uniform float uFlash; uniform float uOp;\nvarying vec3 vN; varying vec3 vV; varying vec2 vUv; varying vec3 vW;\n' + `
void main(){ vec3 N = normalize(vN); float fr = pow(1.0 - clamp(abs(dot(N, normalize(vV))), 0.0, 1.0), 1.6);
  float sp = pow(max(dot(N, normalize(vec3(-0.4, 0.7, 0.6) + normalize(vV))), 0.0), 50.0);
  vec3 col = vec3(0.25, 0.7, 1.0) * (0.9 + 0.35 * sin(uTime * 3.1)) + vec3(0.8, 0.95, 1.0) * (fr * 1.2 + sp * 2.0) + vec3(1.0) * uFlash;
  gl_FragColor = vec4(col * uOp, uOp); }`;
const DISP_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
/** RT（线性、预乘）→ 画面：线性 → sRGB 编码；预乘混合（加色部分 alpha = 0 直接叠加） */
const DISP_FS = `uniform sampler2D map; uniform float uOp; varying vec2 vUv;
vec3 enc(vec3 c){ c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main(){ vec4 c = texture2D(map, vUv); if (c.a < 0.002 && max(c.r, max(c.g, c.b)) < 0.002) discard; gl_FragColor = vec4(enc(c.rgb) * uOp, c.a * uOp); }`;

/** 单例舞台：模型、材质、离屏 RT、相机。结束演出（outro）和胜利页各挂一块显示面片，同一时刻只有一块在画 */
class Stage {
  scene = new THREE.Scene(); cam = new THREE.PerspectiveCamera(24, 1, 0.1, 100); root: THREE.Object3D; mixer: THREE.AnimationMixer; act: THREE.AnimationAction; dur = 1;
  rt: THREE.WebGLRenderTarget | null = null; env: THREE.Texture | null = null; envRT: THREE.WebGLRenderTarget | null = null; iceEnvRT: THREE.WebGLRenderTarget | null = null; /* r3 leakfix 候选 6：fromScene 返回的 RT 本体要存下来才能 dispose（只存 .texture 时 framebuffer / depth 永远不释放） */
  U = { uIce: { value: 1 }, uFlash: { value: 0 }, uTime: { value: 0 }, uOp: { value: 1 }, uGlow: { value: 0 } };
  sheen = { value: -9 }; gflash = { value: 0 }; aura = { value: 0 };
  iceM!: THREE.MeshPhysicalMaterial; iceEnv: THREE.Texture | null = null; splinters: THREE.InstancedMesh | null = null; spl: Float32Array = new Float32Array(0);
  wings: THREE.Object3D[] = []; feathers: { o: THREE.Object3D; side: number; i: number }[] = []; field: THREE.MeshStandardMaterial;
  constructor(a: Asset) {
    this.root = a.scene; this.scene.add(a.scene);
    const key = new THREE.DirectionalLight(0xfff1d6, 2.4); key.position.set(-3, 4, 6); this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x8fd0ff, 1.2); rim.position.set(4, -1, 3); this.scene.add(rim);
    this.scene.add(new THREE.AmbientLight(0x404858, 0.6));
    const lit = (fs: string, o: Partial<THREE.ShaderMaterialParameters>) => new THREE.ShaderMaterial({ vertexShader: LIT_VS, fragmentShader: fs, uniforms: this.U, ...o });
    void ICE_FS; // R4：冰晶改用物理材质（下面 iceM），旧 ShaderMaterial 版本保留作参照
    // R4（牵手 12-13「质感像网页 SVG」）：真 3D 水晶玻璃——MeshPhysicalMaterial（硬分面 flatShading + clearcoat + 高对比 PMREM 冰青环境反射），
    // 片元里再叠两层内部视差（乳白冰雾 + 极细不规则电青冰裂）、菲涅尔通透度（0.5–0.95，底下烟雾隐约透出）；没有任何描边几何
    const iceM = new THREE.MeshPhysicalMaterial({ color: 0x030c22, metalness: 0, roughness: 0.02, clearcoat: 1, clearcoatRoughness: 0.01, ior: 1.5, envMapIntensity: 0.8, specularIntensity: 1, // R6：漫反射压到近黑蓝（不再是被灯照亮的天蓝塑料片），亮度只来自锐利环境反射 / 菲涅尔 / 内部结晶丝 // R5：回到深海蓝 / 钴蓝色域，严控曝光 flatShading: true,
      transparent: true, premultipliedAlpha: true, depthWrite: true, side: THREE.FrontSide, emissive: 0x061c52, emissiveIntensity: 0.35 });
    iceM.onBeforeCompile = sh => { sh.uniforms.uIce = this.U.uIce; sh.uniforms.uFlash = this.U.uFlash; sh.uniforms.uTime = this.U.uTime;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOp;').replace('#include <project_vertex>', '#include <project_vertex>\nvOp = position;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vOp; uniform float uIce; uniform float uFlash; uniform float uTime;\n' + NOISE)
        .replace('#include <premultiplied_alpha_fragment>', [
          'vec3 Vd = normalize(vViewPosition); float ndv = abs(dot(normal, Vd)); float fr = pow(1.0 - ndv, 2.5);',
          'float l1 = fbm(vOp.xz * 6.0 + vOp.y * 3.0 + Vd.xy * 0.35); float l2 = fbm(vOp.xz * 14.0 + Vd.xy * 0.9 + 3.7);',
          'float fog = smoothstep(0.48, 0.85, l1); float vein = 1.0 - smoothstep(0.0, 0.028, abs(l2 - 0.5));',
          'gl_FragColor.rgb += vec3(0.02, 0.09, 0.30) * (0.6 + 0.4 * l1) + vec3(0.45, 0.75, 1.0) * fog * 0.05 + vec3(0.40, 0.92, 1.0) * vein * 0.42 + vec3(0.40, 0.75, 1.0) * fr * 0.15 + vec3(0.8, 0.95, 1.0) * uFlash;',
          'gl_FragColor.a = clamp(0.34 + 0.55 * fr + 0.08 * fog + 0.30 * vein + 0.35 * max(max(gl_FragColor.r, gl_FragColor.g), gl_FragColor.b) - 0.1, 0.30, 0.92) * uIce; // R6：正面中心 ≈ 0.32–0.52 透底，掠射角 / 高光 / 结晶丝处才不透明',
          '#include <premultiplied_alpha_fragment>'].join('\n')); };
    this.iceM = iceM;
    // 冰晶外的柔和冰青辉光（略放大的背面壳，菲涅尔渐隐，加色）——去掉剪纸般的干硬边界
    const halo = lit('uniform float uIce; uniform float uOp;\nvarying vec3 vN; varying vec3 vV; varying vec2 vUv; varying vec3 vW;\nvoid main(){ float ndv = clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0); float a = pow(1.0 - ndv, 1.6) * 0.18 * uIce * uOp; gl_FragColor = vec4(vec3(0.1, 0.55, 1.0) * a, 0.0); }',
      { transparent: true, side: THREE.BackSide, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    const ice = iceM;
    // R5：斜切侧壁（材质槽 IceEdge）= 冰晶边缘内部全反射的电青亮棱：菲涅尔 + 缓慢呼吸辉光，半加色；拼合后相邻侧壁连成立体发光裂缝网络（不是 2D 描边）
    const iceEdge = lit('uniform float uIce; uniform float uOp; uniform float uTime; uniform float uFlash;\nvarying vec3 vN; varying vec3 vV; varying vec2 vUv; varying vec3 vW;\n' + NOISE +
      'void main(){ float ndv = clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0); float n = fbm(vW.xy * 9.0 + uTime * 0.4);' +
      ' float k = smoothstep(0.35, 0.8, n); vec3 c = mix(vec3(0.11, 0.63, 1.0), vec3(0.6, 0.97, 1.0), k * 0.75 + 0.25 * pow(ndv, 3.0)) * (0.62 + 0.45 * k) * (0.9 + 0.1 * sin(uTime * 3.0 + vW.x * 4.0)) + vec3(0.8, 0.95, 1.0) * uFlash;' + // R6：45° 斜切倒角环 = 粗亮电青冰缝（#1ca0ff 外 → #98f8ff 内芯，噪波粗细起伏）
      ' float a = 0.85 * uIce * uOp; gl_FragColor = vec4(c * a, a * 0.55); }',
      { transparent: true, side: THREE.DoubleSide, depthWrite: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    const wing = lit(WING_FS, { transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    const rimM = lit(RIM_FS, { transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    const crack = lit(CRACK_FS, { transparent: true, side: THREE.DoubleSide, depthWrite: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    const gem = lit(GEM_FS, {});
    const metal = (color: number, rough: number, envI: number) => { const m = new THREE.MeshStandardMaterial({ color, metalness: 1, roughness: rough, envMapIntensity: envI });
      m.onBeforeCompile = sh => { sh.uniforms.uSheen = this.sheen; sh.uniforms.uGFlash = this.gflash;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vSx;').replace('#include <project_vertex>', '#include <project_vertex>\nvec4 swp = modelMatrix * vec4(transformed, 1.0); vSx = swp.x + swp.y * 0.45;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vSx; uniform float uSheen; uniform float uGFlash;')
          .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.rgb += vec3(1.0, 0.93, 0.75) * (exp(-pow((vSx - uSheen) / 0.16, 2.0)) * 0.9 + exp(-pow((vSx - uSheen + 0.3) / 0.05, 2.0)) * 0.4) + vec3(1.0, 0.95, 0.85) * uGFlash;'); };
      return m; };
    this.field = new THREE.MeshStandardMaterial({ color: 0x2a1c0c, metalness: 0.7, roughness: 0.55, transparent: true, opacity: 0 });
    const M: Record<string, THREE.Material> = { Gold: metal(0xc8903e, 0.3, 1.15), Bronze: metal(0x3a230c, 0.42, 0.85), Silver: metal(0x9fd8e4, 0.24, 1.2), FieldBack: this.field, Ice: ice, IceEdge: iceEdge, Crack: crack, Gem: gem, WingIce: wing, WingRim: rimM };
    a.scene.traverse((o: any) => {
      if (o.isMesh) { const nm = (o.material?.name ?? '') as string; const m = M[nm]; if (m) { o.material.dispose?.(); o.material = m; } o.frustumCulled = false;
        if (nm === 'WingIce' || nm === 'WingRim') o.renderOrder = 5; if (nm === 'FieldBack') o.renderOrder = -1;
        if (nm === 'Ice') { const h = new THREE.Mesh(o.geometry, halo); h.scale.setScalar(1.06); h.renderOrder = 6; h.frustumCulled = false; o.add(h); } }
      if (/^Wing[LR]$/.test(o.name)) this.wings.push(o);
      const f = /^Feather([LR])_(\d+)$/.exec(o.name); if (f && !o.isMesh) this.feathers.push({ o, side: f[1] === 'L' ? -1 : 1, i: +f[2] });
    });
    // 每片羽毛外面套一层枢轴（放在羽根），呼吸微动转枢轴：动画混合器在时间不变时不会重写 quaternion，直接乘在羽毛上会越转越偏
    for (const f of this.feathers) { const pv = new THREE.Object3D(); pv.name = f.o.name + '_pivot'; pv.position.copy(f.o.position); f.o.parent!.add(pv); pv.add(f.o); f.o.position.set(0, 0, 0); f.o = pv; }
    for (const w of this.wings) w.userData.base = w.quaternion.clone();
    // R4：90 枚 3D 旋转闪烁的细小玻璃微片（极细碎屑 → 小尖片），聚拢阶段从全屏四周和水晶坑高速翻滚汇向牌匾，到位即没入牌匾
    { /* R5：微片减到 40 枚，只做辅助 */ const N = 40, g = new THREE.OctahedronGeometry(1, 0); g.scale(0.42, 1.5, 0.22); const im = new THREE.InstancedMesh(g, iceM, N); im.frustumCulled = false; im.renderOrder = 2;
      let sd = 4242; const R = (a0: number, b0: number) => a0 + (b0 - a0) * ((sd = (sd * 16807) % 2147483647) / 2147483647);
      const P = new Float32Array(N * 16);
      for (let i = 0; i < N; i++) { const an = R(0, 6.2832), rr = R(1.1, 2.7); // R6：微片分散在裂坑四周 360° + 画面四角
        P.set([Math.cos(an) * rr * 1.3, -0.45 + Math.sin(an) * rr * 0.75, R(-0.4, 1.2), R(-1.45, 1.45), R(-0.45, 0.45), R(-0.02, 0.06),
          R(0.0, 0.26), 0, R(0.007, 0.028), R(-1, 1), R(-1, 1), R(-1, 1), R(8, 20), R(0.2, 0.6), 0, 0], i * 16); P[i * 16 + 7] = P[i * 16 + 6] + R(0.32, 0.46); }
      this.spl = P; this.splinters = im; this.root.add(im); }
    // R6：拼合冰晶牌匾外围一层柔和克制的冷蓝外发光气场（官方 f_7.0 / f_7.1 牌匾边缘泛出的冷蓝辉光；加色、不冲白）
    { const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, uniforms: { uA: this.aura },
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'uniform float uA; varying vec2 vUv; void main(){ vec2 q = (vUv - 0.5) * 2.0; float d = length(q * vec2(1.0, 1.05)); float g = exp(-pow((d - 0.64) / 0.09, 2.0)) * smoothstep(0.95, 0.75, d); vec3 c = vec3(0.07, 0.38, 1.0) * g * uA; gl_FragColor = vec4(c, 0.0); }' });
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(4.0, 1.9), m); pl.position.set(0, -0.02, -0.15); pl.renderOrder = -2; pl.frustumCulled = false; this.root.add(pl); }
    this.mixer = new THREE.AnimationMixer(a.scene); this.act = this.mixer.clipAction(a.clip); this.act.setLoop(THREE.LoopRepeat, Infinity); this.act.play(); this.dur = a.clip.duration;
  }
  /** 回大厅释放 GPU 资源（程序2 r3_p2 发现：整屏 4× MSAA 离屏 RT 一直驻留）：RT、PMREM 环境图、舞台全部几何 / 材质 / 贴图。
   *  只释放显存，CPU 侧对象保留——下一局再画时 three.js 自动重新上传 / 编译，render() 见 env 为空会重建环境图。 */
  releaseGpu() {
    this.rt?.dispose(); this.rt = null;
    disposeEnvRTs(this); this.env = null; this.iceEnv = null; this.scene.environment = null; // r3 leakfix 候选 6：dispose RT 本体（framebuffer / depth / GL 纹理一起释放），不再只 dispose .texture
    const mats = new Set<THREE.Material>();
    this.scene.traverse((o: any) => { o.geometry?.dispose?.(); for (const m of [o.material].flat()) if (m) mats.add(m); });
    for (const m of mats) { for (const v of Object.values(m as any)) if ((v as any)?.isTexture) (v as THREE.Texture).dispose(); m.dispose(); }
  }
  /** 把 T 时刻的画面画进 RT。rect：显示面片在界面里的矩形；(cx, cy)：牌匾中心；unit：1 单位的界面像素；pxPerUi：界面像素 → 绘制缓冲像素 */
  render(r: THREE.WebGLRenderer, T: number, rect: Rect, cx: number, cy: number, unit: number, pxPerUi: number) {
    if (!this.env) { const envS = studioEnv(), iceS = iceEnvScene(); const e = buildEnvRTs(new THREE.PMREMGenerator(r), envS, iceS); this.envRT = e.envRT; this.iceEnvRT = e.iceEnvRT; this.env = e.envRT.texture; this.iceEnv = e.iceEnvRT.texture; /* buildEnvRTs 里已 pm.dispose() */ disposeEnvScene(envS); disposeEnvScene(iceS); /* r3 gpu_fullmatch：两个临时环境场景只用来生成 PMREM，生成后立刻释放其网格 / 材质（原来每次结算泄漏 15 个几何） */ this.scene.environment = this.env; this.iceM.envMap = this.iceEnv; this.iceM.needsUpdate = true; }
    const W = Math.max(2, Math.round(rect.w * pxPerUi)), H = Math.max(2, Math.round(rect.h * pxPerUi));
    if (!this.rt || this.rt.width !== W || this.rt.height !== H) { this.rt?.dispose(); this.rt = new THREE.WebGLRenderTarget(W, H, { samples: 4, colorSpace: THREE.SRGBColorSpace, depthBuffer: true }); }
    // R2：拼合阶段（T < 1.0）用更广的视角 + 牌匾后仰，透视更明显（近大远小）；z = 0 平面的像素尺度不变，闪光时收回 24°
    this.cam.fov = 24 + 30 * (1 - sm(0.92, 1.04, T));
    const hW = rect.h / unit, d = hW / 2 / Math.tan(THREE.MathUtils.degToRad(this.cam.fov / 2));
    this.cam.aspect = rect.w / rect.h; this.cam.position.set(0, 0, d); this.cam.near = d * 0.3; this.cam.far = d * 3; this.cam.updateProjectionMatrix();
    this.root.position.set((cx - (rect.x + rect.w / 2)) / unit, -(cy - (rect.y + rect.h / 2)) / unit, 0);
    this.pose(T);
    const prevT = r.getRenderTarget(), prevC = r.getClearColor(new THREE.Color()), prevA = r.getClearAlpha(), prevAuto = r.autoClear;
    r.setRenderTarget(this.rt); r.setClearColor(0x000000, 0); r.autoClear = false; r.clear(true, true, false); r.render(this.scene, this.cam);
    r.setRenderTarget(prevT); r.setClearColor(prevC, prevA); r.autoClear = prevAuto;
    return this.rt.texture;
  }
  /** 时间轴（T 秒）：动画定格 + 程序部分 */
  pose(T: number) {
    // 直接定格动作时间（不用 mixer.setTime：LoopOnce 播完会被暂停在 0 帧 → 胜利页 1.2 s 后整块 3D 消失）；超过片长就停在最后一帧
    this.act.time = Math.min(Math.max(0, T), this.dur - 1e-4); this.mixer.update(0);
    const u = this.U; u.uTime.value = T;
    // R2：拼合后一次干脆的白青闪光（0.96 s，窄脉冲），闪光下面直接切成暗古铜「胜利」牌匾（不再慢慢褪 0.7 s）
    u.uIce.value = 1 - sm(0.93, 1.06, T);
    u.uFlash.value = 1.1 * Math.exp(-Math.pow((T - 0.97) / 0.045, 2));
    // R3：金框 0.52 s 在原位「铸形亮起」：金色辉光脉冲（0.53）+ 交接闪光（0.975）
    this.gflash.value = 0.7 * Math.exp(-Math.pow((T - 0.975) / 0.05, 2)) + 0.75 * Math.exp(-Math.pow((T - 0.535) / 0.05, 2)) * (T > 0.505 ? 1 : 0);
    // 底板：拼合中段起先做深蔚蓝冰底（补上碎晶之间的空隙），闪光后变成古铜
    const fi = u.uIce.value; this.field.opacity = Math.max(0.32 * fi * sm(0.45, 0.62, T), sm(0.9, 1.05, T)); // R6：冰阶段底板只留淡淡电青外晕，让红褐烟 / 地图真正透过冰块 // R4：冰阶段底板很淡（玻璃要通透），只从碎晶缝里透出电青背光 = 发光裂缝
    // R3：冰阶段底板是深钴蓝（缝里不再透出整圈亮白 / 亮青粗描边）；闪光后是深黑曜石色内底（略带暖铜，衬金字）
    this.field.color.setRGB(0.045 * (1 - fi) + 0.004 * fi, 0.033 * (1 - fi) + 0.02 * fi, 0.026 * (1 - fi) + 0.10 * fi); this.field.emissive.setRGB(0.03 * fi, 0.42 * fi, 0.95 * fi); // R6：缝里宽而柔的电青外晕（#1ca0ff），配合倒角环亮芯 = 双层缝隙辉光
    this.aura.value = 0; // R6 试过牌匾外冷蓝气场平面：透视下与牌匾轮廓对不上（压白下半屏 / 出现蓝色弧环），已关闭，外晕只靠冰晶 halo 壳
    // R2（官方 f_6.9–f_7.1）：拼合阶段牌匾更大（≈ 屏宽 58%）、位置更高、上沿向后仰的立体透视；闪光瞬间收成胜利页尺寸、摆正
    const as = 1 - sm(0.92, 1.04, T), tilt = (0.58 - 0.14 * sm(0.2, 0.9, T)) * as; // R3：后仰更强（上窄下宽、能看到底部厚度切面）
    // R4（官方 f_7.0）：拼合时不再死板对称正对屏幕——带一点自然的偏航 + 侧倾
    this.root.scale.setScalar(1 + 1.4 * as); this.root.rotation.set(-tilt, 0.17 * as * (1 - 0.45 * sm(0.3, 0.9, T)), 0.045 * as); this.root.position.y += 0.5 * as;
    if (this.splinters) { const P = this.spl, N = this.splinters.count, m = new THREE.Matrix4(), q = new THREE.Quaternion(), ax = new THREE.Vector3(), pos = new THREE.Vector3(), sc = new THREE.Vector3();
      for (let i = 0; i < N; i++) { const o = i * 16, t0 = P[o + 6], t1 = P[o + 7]; const k = clamp01((T - t0) / (t1 - t0)); const e = 1 - Math.pow(1 - k, 2.2);
        const on = T >= t0 && T < t1 + 0.06 ? 1 - sm(t1, t1 + 0.06, T) : 0;
        pos.set(P[o] + (P[o + 3] - P[o]) * e, P[o + 1] + (P[o + 4] - P[o + 1]) * e, P[o + 2] + (P[o + 5] - P[o + 2]) * e + 0.35 * Math.sin(Math.PI * k));
        ax.set(P[o + 9], P[o + 10], P[o + 11]).normalize(); q.setFromAxisAngle(ax, P[o + 12] * Math.max(0, T - t0) + P[o + 13] * 10);
        const s0 = P[o + 8] * on * (0.6 + 0.4 * Math.sin(Math.PI * Math.min(1, k * 1.3) * 0.5 + 0.3)); sc.set(s0, s0, s0);
        this.splinters.setMatrixAt(i, m.compose(pos, q, sc)); }
      this.splinters.instanceMatrix.needsUpdate = true; this.splinters.visible = T < 0.95; }
    u.uGlow.value = 0.8 * Math.exp(-Math.pow((T - 1.3) / 0.25, 2)); // 羽翼展开时一次增亮
    const sp = T < 1.25 ? -1 : ((T - 1.25) % 3.2) / 0.9; this.sheen.value = sp >= 0 && sp < 1 ? -2.0 + sp * 4.6 : -9; // 金属扫光：1.25 s 起每 3.2 s 斜扫一次
    // 呼吸微动（展开结束后渐入）：整翼绕根部轻摆 + 每片羽错相位小幅开合
    const b = sm(1.5, 2.0, T), Z = new THREE.Vector3(0, 0, 1), q = new THREE.Quaternion();
    for (const w of this.wings) { const s = w.name.endsWith('L') ? -1 : 1; w.quaternion.copy(w.userData.base as THREE.Quaternion).multiply(q.setFromAxisAngle(Z, s * b * 0.045 * Math.sin(T * 1.7))); const k = 1 + b * 0.018 * Math.sin(T * 1.7 + 0.6); w.scale.set(k, k, 1); }
    for (const f of this.feathers) f.o.quaternion.setFromAxisAngle(Z, f.side * b * 0.03 * Math.sin(T * 1.7 + f.i * 0.45));
  }
}
let STAGE: Stage | null = null;
/** 金属反射用的「影棚」环境：上方暖白柔光板 + 左右窄条高光 + 暗地平线 / 深色地面（金边才有明暗交替的金属感；RoomEnvironment 四面都亮，金子发白） */
/** R4：冰晶玻璃专用高对比 HDR 环境：深暗背景 + 几条极亮的白 / 冰青 / 冷蓝斜向光带 + 点状强光（翻滚切面扫过时「叮」地闪出锐利高光） */
/** r3 整局回大厅泄漏（gpu_fullmatch）：释放 PMREM 临时环境场景的网格 / 材质（这些材质不带贴图）；生成出的环境图不受影响 */
function disposeEnvScene(s: THREE.Scene) { s.traverse((o: any) => { o.geometry?.dispose?.(); for (const m of [o.material].flat()) m?.dispose?.(); }); }
function iceEnvScene() {
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec3 vP; void main(){ vec3 d = normalize(vP); vec3 c = mix(vec3(0.003, 0.008, 0.022), vec3(0.015, 0.045, 0.11), smoothstep(-0.3, 0.8, d.y)); gl_FragColor = vec4(c, 1.0); }' })));
  const strip = (w: number, h: number, c: number, i: number, p: [number, number, number], rz: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), side: THREE.DoubleSide })); m.position.set(...p); m.lookAt(0, 0, 0); m.rotateZ(rz); s.add(m); };
  strip(40, 0.9, 0xffffff, 12, [-14, 16, 22], 0.5); strip(36, 0.7, 0x9fe8ff, 8, [22, 6, 18], -0.7); strip(30, 1.2, 0x3a70e0, 2.5, [0, -14, 24], 0.2); strip(1.2, 30, 0xd8f4ff, 7, [-26, 0, 10], 0.15); // R5：更窄更锐
  for (const [x, y, z] of [[8, 20, 18], [-20, 8, 22], [16, -6, 26], [-6, -18, 20], [26, 16, 4]] as [number, number, number][]) strip(1.2, 1.2, 0xffffff, 22, [x, y, z], 0.78);
  return s;
}
function studioEnv() {
  const s = new THREE.Scene();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec3 vP; void main(){ float y = normalize(vP).y; vec3 c = mix(vec3(0.02, 0.025, 0.03), vec3(0.10, 0.12, 0.16), smoothstep(-0.2, 0.15, y)); c = mix(c, vec3(1.2, 1.05, 0.85), smoothstep(0.35, 0.9, y)); c += vec3(0.25, 0.18, 0.1) * exp(-pow((y + 0.05) / 0.08, 2.0)); gl_FragColor = vec4(c, 1.0); }' }));
  s.add(sky);
  const panel = (w: number, h: number, c: number, i: number, p: [number, number, number]) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), side: THREE.DoubleSide })); m.position.set(...p); m.lookAt(0, 0, 0); s.add(m); };
  panel(30, 8, 0xfff0d8, 3.0, [-10, 18, 20]); panel(4, 30, 0xffe2b0, 2.2, [-28, 4, 6]); panel(4, 30, 0xa8d8ff, 1.6, [28, 2, 8]); panel(20, 3, 0xffffff, 2.5, [0, -6, 30]);
  return s;
}

/** 显示面片：全屏贴 RT。T()：当前时间轴（< 0 不画）。glb 没到时计入 ui.pending（截图脚本 idle() 会等） */
/** 还挂在界面上的显示面片；最后一块摘掉（回大厅 Screen.clear → dispose，或节点脱离界面）时释放舞台显存 */
const LIVE = new Set<Victory3DView>();
const unlive = (v: Victory3DView) => { if (!LIVE.delete(v)) return; if (!LIVE.size) STAGE?.releaseGpu(); };
export class Victory3DView extends UiNode {
  mat: THREE.ShaderMaterial; mesh: THREE.Mesh; ready = false; opacity = 1;
  constructor(ui: UiLayer, public rect: Rect, public cx: number, public cy: number, public unit: number, public T: () => number, z = 4) {
    super(ui);
    this.mat = new THREE.ShaderMaterial({ vertexShader: DISP_VS, fragmentShader: DISP_FS, transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      uniforms: { map: { value: null }, uOp: { value: 1 } } });
    this.mesh = new THREE.Mesh(ui.unitPlane, this.mat); this.mesh.renderOrder = z; this.mesh.frustumCulled = false; this.mesh.visible = false;
    this.mesh.position.set(rect.x + rect.w / 2, -(rect.y + rect.h / 2), 0); this.mesh.scale.set(rect.w, rect.h, 1); this.obj.add(this.mesh);
    ui.pending++; LIVE.add(this);
    void preloadVictory3d().then(a => { if (a && !STAGE) STAGE = new Stage(a); this.ready = !!STAGE; }).finally(() => ui.pending--);
    onTick(ui, this.obj, (_dt, _t, r) => {
      const T = this.T(); const on = this.ready && !!STAGE && T >= 0 && this.opacity > 0.001; this.mesh.visible = on; if (!on || !STAGE) return;
      const px = r.getPixelRatio() * (ui.frame?.s ?? 1);
      this.mat.uniforms.map.value = STAGE.render(r, T, this.rect, this.cx, this.cy, this.unit, px); this.mat.uniforms.uOp.value = this.opacity;
    }, false, () => unlive(this));
  }
  /** 回大厅（Screen.clear）：本面片材质 + 最后一块时整个舞台的 RT / 材质 / 几何（unitPlane 是 UiLayer 共享的，不释放） */
  dispose() { this.mat.uniforms.map.value = null; this.mat.dispose(); unlive(this); }
}
/** 调试 / 录屏：glb 是否已就绪 */
export const victory3dReady = () => !!STAGE;
/** 调试 / 复测：舞台显存是否已释放（rt 为空 = 已释放），以及还挂着的显示面片数 */
export const victory3dGpu = () => ({ live: LIVE.size, rt: STAGE?.rt ? [STAGE.rt.width, STAGE.rt.height, STAGE.rt.samples] : null, env: !!STAGE?.env });
