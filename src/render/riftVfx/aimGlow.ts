// gap vfx_aim 模块 A：峡谷技能瞄准指示器（GLSL 发光版）。只在峡谷（map11）由 gameApp 创建；大乱斗不 new 任何对象。
// 纯表现层：形状（起点 / 方向 / 宽度 / 长度 / 半径）全部来自 SpellTargeting 已经算好的原版 targeter 数值（targeters.json），这里只负责画。
// 网格：贴地网格（每帧按 nav 高度采样，同 targeting.ts 的 Decal），着色器手写：发光边界 + 柔和填充 + 沿施法方向流动的箭纹 / 圆圈脉冲 + 中心准星。
// 参考思路：LinearAbiltyCastingThreeJS（MIT）的 AimIndicator / ZoneIndicator（只参考做法，代码重写，没有拷贝素材）。
import * as THREE from 'three';

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

/** 直线：vUv.x 横向 0..1，vUv.y 沿施法方向 0..1 */
export const LINE_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uLen, uW, uArrow, uTime, uOpacity;
uniform vec3 uColor, uEdge;
void main() {
  float along = vUv.y * uLen;
  float hw = uW * 0.5;
  float across = abs(vUv.x * 2.0 - 1.0) * hw;            // 离中线的距离（游戏单位）
  float tip = uLen - uArrow;
  float allow = along < tip ? hw * 0.78 : hw * (1.0 - (along - tip) / max(uArrow, 1.0)); // 箭身略窄、箭头收尖
  float d = allow - across;                              // 到边界的距离
  if (d < -1.0) discard;
  float edge = smoothstep(-1.0, 1.5, d) * (1.0 - smoothstep(2.0, 9.0, d));  // 亮边
  float inner = smoothstep(0.0, 1.0, d) * exp(-d / (hw * 0.5)) * 0.42;     // 边内发光
  float fill = smoothstep(0.0, 2.0, d) * 0.11;
  // 方向流动箭纹（V 形，沿施法方向滚动）
  float k = (along + across * 0.9) / max(uW * 0.9, 40.0) - uTime * 1.7;
  float c = fract(k);
  float chev = smoothstep(0.0, 0.06, c) * (1.0 - smoothstep(0.10, 0.34, c)) * smoothstep(0.0, 3.0, d) * (along < tip ? 1.0 : 0.25);
  // 箭头尖端高亮 + 末端扫光
  float tipGlow = along > tip ? 0.35 * smoothstep(0.0, 4.0, d) : 0.0;
  float sweep = exp(-abs(fract(uTime * 0.55) * uLen - along) / 60.0) * 0.35 * smoothstep(0.0, 3.0, d);
  float startFade = smoothstep(0.0, 70.0, along);
  float a = (edge + inner + fill + chev * 0.45 + tipGlow + sweep) * startFade * uOpacity;
  vec3 col = mix(uColor, uEdge, clamp(edge + tipGlow + chev * 0.4, 0.0, 1.0));
  gl_FragColor = vec4(col * a, a);
}`;

/** 圆：vUv ∈ [0,1]² 映射到 [-1,1]²；uKind 0 = AoE 落点，1 = 最大施法距离圈 */
export const CIRCLE_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uR, uTime, uKind, uOpacity;
uniform vec3 uColor, uEdge;
void main() {
  vec2 p = (vUv * 2.0 - 1.0) * (uR + 3.0) / uR; float r = length(p); // 网格四周多留 3 单位给外发光
  float dU = (1.0 - r) * uR;                             // 到外圈距离（单位）
  if (dU < -2.0) discard;
  float rim = smoothstep(-2.0, 1.0, dU) * (1.0 - smoothstep(2.0, uKind > 0.5 ? 6.0 : 9.0, dU));
  float a; vec3 col;
  if (uKind < 0.5) {
    float glow = smoothstep(0.0, 1.0, dU) * exp(-dU / max(uR * 0.2, 12.0)) * 0.5;
    float fill = smoothstep(0.0, 2.0, dU) * 0.11;
    float pr = fract(uTime * 0.9);                         // 向内收缩的脉冲环
    float pulse = exp(-abs(r - (1.0 - pr * 0.85)) * uR / 5.0) * (1.0 - pr) * 0.7;
    float arm = min(abs(p.x), abs(p.y)) * uR;              // 中心准星
    float cross = (1.0 - smoothstep(1.5, 3.0, arm)) * smoothstep(0.06, 0.09, r) * (1.0 - smoothstep(0.22, 0.26, r));
    float dot = 1.0 - smoothstep(0.025, 0.04, r);
    float breathe = 0.85 + 0.15 * sin(uTime * 6.0);
    a = (rim * breathe + glow + fill + pulse + (cross + dot) * 0.9) * uOpacity;
    col = mix(uColor, uEdge, clamp(rim + cross + dot, 0.0, 1.0));
  } else {
    float ang = atan(p.y, p.x) / 6.2831853;
    float dash = 0.55 + 0.45 * step(0.35, fract(ang * 64.0 + uTime * 0.6));
    float glow = smoothstep(0.0, 1.0, dU) * exp(-dU / 30.0) * 0.28;
    a = (rim * dash * 0.8 + glow + smoothstep(0.0, 2.0, dU) * 0.025) * uOpacity;
    col = mix(uColor, uEdge, rim);
  }
  gl_FragColor = vec4(col * a, a);
}`;

export type HFn = (x: number, z: number) => number;
/** 审查 audit_1 P1-2：LIFT 6 → 10（配合 nav.heightVis，覆盖贴墙剩下约 3.5% 被地面吃掉的格子） */
const STEP = 48, LIFT = 10;

/** 贴地网格（局部 a 沿右、b 沿前），uv = (a01, b01) */
export class GroundMesh {
  mesh: THREE.Mesh; geo = new THREE.BufferGeometry(); private n = 0;
  constructor(parent: THREE.Object3D, public mat: THREE.ShaderMaterial, name = 'aimGlow', public step = STEP) {
    this.mesh = new THREE.Mesh(this.geo, mat); this.mesh.name = name; this.mesh.renderOrder = 6; this.mesh.frustumCulled = false; this.mesh.visible = false; parent.add(this.mesh);
  }
  set(h: HFn, cx: number, cz: number, fx: number, fz: number, hw: number, b0: number, b1: number) {
    const rx = fz, rz = -fx;
    const na = Math.max(2, Math.ceil(hw * 2 / this.step)), nb = Math.max(2, Math.ceil((b1 - b0) / this.step)); const N = (na + 1) * (nb + 1);
    if (N !== this.n) {
      if (this.n) this.geo.dispose(); // r3 glbuf（草案）：换网格尺寸前先释放旧 position/uv/index 的 GL buffer（setAttribute/setIndex 换新对象后旧的没人删）
      this.n = N; this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3)); this.geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(N * 2), 2));
      const idx: number[] = []; for (let j = 0; j < nb; j++) for (let i = 0; i < na; i++) { const k = j * (na + 1) + i; idx.push(k, k + 1, k + na + 1, k + 1, k + na + 2, k + na + 1); }
      this.geo.setIndex(idx);
    }
    const P = this.geo.getAttribute('position') as THREE.BufferAttribute, U = this.geo.getAttribute('uv') as THREE.BufferAttribute;
    for (let j = 0; j <= nb; j++) for (let i = 0; i <= na; i++) {
      const a01 = i / na, b01 = j / nb; const a = -hw + a01 * hw * 2, b = b0 + b01 * (b1 - b0);
      const x = cx + rx * a + fx * b, z = cz + rz * a + fz * b; const k = j * (na + 1) + i;
      P.setXYZ(k, x, h(x, z) + LIFT, z); U.setXY(k, a01, b01);
    }
    P.needsUpdate = true; U.needsUpdate = true; this.geo.computeBoundingSphere(); this.mesh.visible = true; // A-P2-5：包围球跟着形状走（透明排序不互闪）
  }
  hide() { this.mesh.visible = false; }
}

export const mkMat = (frag: string, u: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({
  vertexShader: VERT, fragmentShader: frag, uniforms: u, transparent: true, depthWrite: false, depthTest: true,
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, // 预乘 alpha：亮边不被地面颜色吃掉
  side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, toneMapped: false,
});

export const AIM_COLORS = { self: new THREE.Color(0.32, 0.78, 1.0), edge: new THREE.Color(0.85, 0.97, 1.0), range: new THREE.Color(0.45, 0.72, 0.95) };

/** 每帧：begin() → line()/circle() 若干 → end()（没用到的隐藏） */
export class AimGlow {
  private lines: GroundMesh[] = []; private circles: GroundMesh[] = []; private nl = 0; private nc = 0; private t = 0;
  stats = { lines: 0, circles: 0, verts: 0 };
  constructor(private parent: THREE.Object3D, private h: HFn) {}
  private time() { return this.t; }
  /** 动画时钟走渲染 dt（录屏逐帧步进时也平滑） */
  tick(dt: number) { this.t += dt; }
  begin() { this.nl = 0; this.nc = 0; }
  /** 起点 (sx,sz)、单位方向 (fx,fz)、宽度 w、长度 len、箭头长度 arrow（游戏单位，LoL 坐标） */
  line(sx: number, sz: number, fx: number, fz: number, w: number, len: number, arrow: number) {
    let g = this.lines[this.nl];
    if (!g) { g = new GroundMesh(this.parent, mkMat(LINE_FRAG, { uLen: { value: 1 }, uW: { value: 1 }, uArrow: { value: 1 }, uTime: { value: 0 }, uOpacity: { value: 1 }, uColor: { value: AIM_COLORS.self }, uEdge: { value: AIM_COLORS.edge } }), 'aimGlow_line'); this.lines.push(g); }
    this.nl++; const u = g.mat.uniforms; u.uLen.value = len; u.uW.value = w; u.uArrow.value = Math.min(arrow, len * 0.5); u.uTime.value = this.time();
    g.set(this.h, sx, sz, fx, fz, w / 2 + 4, 0, len);
  }
  /** kind：aoe = 落点范围（准星 + 脉冲），range = 最大施法距离圈（虚线发光外环） */
  circle(cx: number, cz: number, r: number, kind: 'aoe' | 'range') {
    let g = this.circles[this.nc];
    if (!g) { g = new GroundMesh(this.parent, mkMat(CIRCLE_FRAG, { uR: { value: 1 }, uTime: { value: 0 }, uKind: { value: 0 }, uOpacity: { value: 1 }, uColor: { value: AIM_COLORS.self }, uEdge: { value: AIM_COLORS.edge } }), 'aimGlow_circle'); this.circles.push(g); }
    this.nc++; const u = g.mat.uniforms; u.uR.value = r; u.uKind.value = kind === 'range' ? 1 : 0; u.uTime.value = this.time(); u.uColor.value = kind === 'range' ? AIM_COLORS.range : AIM_COLORS.self;
    g.mesh.renderOrder = kind === 'range' ? 5 : 7;
    g.set(this.h, cx, cz, 0, 1, r + 3, -r - 3, r + 3);
  }
  end() {
    for (let i = this.nl; i < this.lines.length; i++) this.lines[i].hide();
    for (let i = this.nc; i < this.circles.length; i++) this.circles[i].hide();
    // r3 分配：原来每次 end() 建 3 个数组 + 1 个新 stats 对象；改成两个循环求和、原地改 stats（读数口径不变）
    let v = 0; for (let i = 0; i < this.nl; i++) v += (this.lines[i].geo.getAttribute('position')?.count ?? 0); for (let i = 0; i < this.nc; i++) v += (this.circles[i].geo.getAttribute('position')?.count ?? 0);
    const st = this.stats; st.lines = this.nl; st.circles = this.nc; st.verts = v;
  }
  hide() { this.begin(); this.end(); }
}
