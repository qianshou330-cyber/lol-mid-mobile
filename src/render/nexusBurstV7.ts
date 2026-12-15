/**
 * aram3d v7：峡谷水晶爆炸的 Wild Rift 手游风格追加粒子（叠在原版电脑端水晶爆炸系统上，只峡谷）。
 * 对照官方录像 gaps/ref_video_1205（被拆后约 3.7 s 火球 → 0.4 s 后暖棕红翻滚烟环向外扩 → 冰蓝碎晶与星火向四周高速飞溅 → 碎晶聚成牌匾）：
 *   ① 冲击波地面光环（金 → 棕，0.7 s 外扩）
 *   ② 暖棕红翻滚烟环：72 团体积感烟（程序 fbm 噪声 + 顶光明暗 + 初期内部炽红余烬），快速外扩后慢慢翻滚上升、旋转、变淡；面片朝镜头
 *   ③ 冰蓝水晶碎片：40 块多面体（实例化），高速飞溅 + 重力 + 自旋 + 落地滑停，菲涅尔冰光，泛光（bloom）
 *   ④ 绯红碎瓣：18 片（官方烟里那些红色晶瓣），慢速外飘
 *   ⑤ 星火：90 颗金白火花，抛物线 + 阻力，加色发光
 * 全部是「时间 → 位置」的解析式，在顶点着色器里算（无逐帧 CPU 粒子更新，可 seek，录屏逐帧确定）。
 * 时间 t = 起爆后秒数（gameApp 结束演出里由 outro.t 推出，起爆 = 被拆后 NEXUS_BOOM 秒）。?v7=0 不建。
 */
import * as THREE from 'three';

const NOISE = 'float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }\n' +
  'float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y); }\n' +
  'float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++){ s += a * vnoise(p); p = p * 2.03 + 1.7; a *= 0.5; } return s; }\n';
let seed = 20261213; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const R = (a: number, b: number) => a + (b - a) * rnd();

// ---------- ② 烟环 ----------
const SMOKE_VS = `uniform float uT; attribute vec4 aP; attribute vec4 aS; varying vec2 vUv; varying float vA; varying float vK; varying float vSeed; varying float vHeat; varying float aHeat;
void main(){
  float age = uT - aP.z; float life = aS.z; float k = clamp(age / life, 0.0, 1.0); float alive = step(0.0, age) * step(age, life);
  float e = 1.0 - pow(1.0 - clamp(age / 0.75, 0.0, 1.0), 3.0);
  float r = mix(aP.y * 0.18, aP.y, e) + max(age - 0.75, 0.0) * 22.0;
  float ang = aP.x + age * 0.10 * (fract(aP.w * 7.0) - 0.5);
  vec3 c = vec3(cos(ang) * r, 30.0 + aS.w * (0.15 + 0.85 * e) + max(age - 0.6, 0.0) * 28.0, sin(ang) * r);
  float size = mix(aS.x * 0.35, aS.x, e) * (1.0 + 0.12 * max(age - 0.75, 0.0)) * alive;
  vec4 mv = modelViewMatrix * vec4(c, 1.0);
  float rot = aP.w * 6.2832 + age * (fract(aP.w * 13.0) - 0.5) * 0.9; float cs = cos(rot), sn = sin(rot);
  mv.xy += mat2(cs, sn, -sn, cs) * position.xy * size;
  gl_Position = projectionMatrix * mv;
  vUv = uv; vK = k; vSeed = aP.w; vA = alive * smoothstep(0.0, 0.07, age) * (1.0 - smoothstep(0.5, 1.0, k)); aHeat = mix(0.2, 1.0, aS.y); vHeat = mix(1.0 - smoothstep(0.0, 0.45, age), 0.6 * (1.0 - smoothstep(0.25, 0.9, k)) * smoothstep(0.0, 0.2, age), aS.y);
}`;
const SMOKE_FS = 'uniform float uOp; uniform float uT; varying vec2 vUv; varying float vA; varying float vK; varying float vSeed; varying float vHeat; varying float aHeat;\n' + NOISE + `
void main(){
  vec2 q = vUv - 0.5; float d = length(q) * 2.0;
  float n = fbm(vUv * 2.6 + vSeed * 17.0 + vec2(0.0, -vK * 0.8)); float n2 = fbm(vUv * 5.5 - vSeed * 9.0 + vec2(vK * 0.5, 0.0));
  float mask = smoothstep(1.0, 0.45, d + (n - 0.5) * 0.85 + (n2 - 0.5) * 0.25);
  if (mask < 0.01) discard;
  float sh = clamp(0.5 + q.y * 0.9 + (n - 0.5) * 0.9 + (n2 - 0.5) * 0.35, 0.0, 1.0);
  vec3 dark = vec3(0.17, 0.115, 0.08), mid = vec3(0.34, 0.245, 0.17), lit = vec3(0.54, 0.42, 0.31); // R3：官方 r_5.6 暖深土棕（不偏死黑、不偏橙） // R2：更暗更红的棕（官方 r_5.6 / r_6.0）
  vec3 col = mix(dark, mid, smoothstep(0.15, 0.6, sh)); col = mix(col, lit, smoothstep(0.62, 0.95, sh) * 0.7);
  col += vec3(0.80, 0.05, 0.07) * vHeat * pow(n2, 1.6) * 0.9 * aHeat + vec3(0.42, 0.02, 0.04) * vHeat * 0.35 * aHeat; // 只有内圈有绯红 // 暗红内核（不再炽白）
  gl_FragColor = vec4(col, min(1.0, mask * vA * uOp * (0.86 + 0.24 * n)));
}`;
// ---------- ③④ 晶块（实例化，解析抛体 + 自旋 + 落地滑停）----------
const SHARD_VS = `uniform float uT; uniform float uG; attribute vec4 aV; attribute vec4 aR; attribute vec4 aZ;
varying vec3 vN; varying vec3 vV; varying float vA; varying float vHot;
vec3 rotA(vec3 p, vec3 ax, float a){ return p * cos(a) + cross(ax, p) * sin(a) + ax * dot(ax, p) * (1.0 - cos(a)); }
void main(){
  float age = uT - aV.w; float alive = step(0.0, age) * step(age, aZ.y);
  float t = max(age, 0.0); float drag = 1.4;
  vec2 h = aV.xz * (1.0 - exp(-drag * t)) / drag;
  float y = aZ.z + aV.y * t - 0.5 * uG * t * t;
  float tl = (aV.y + sqrt(max(aV.y * aV.y + 2.0 * uG * aZ.z, 0.0))) / uG; // 落地时刻
  float landed = step(tl, t); y = max(y, 6.0);
  float spinT = mix(t, tl + (t - tl) * 0.15, landed);
  vec3 ax = normalize(aR.xyz); float ang = aR.w * spinT;
  vec3 p = rotA(position * aZ.x, ax, ang);
  vec3 c = vec3(h.x, y, h.y);
  vec4 mv = modelViewMatrix * vec4(c + p, 1.0);
  vN = normalize(normalMatrix * rotA(normal, ax, ang)); vV = normalize(-mv.xyz);
  vA = alive * smoothstep(0.0, 0.08, age) * (1.0 - smoothstep(aZ.y * 0.6, aZ.y, age)); vHot = 0.0;
  gl_Position = projectionMatrix * mv * alive;
}`;
const SHARD_FS = 'uniform vec3 uDeep; uniform vec3 uLite; uniform float uOp; varying vec3 vN; varying vec3 vV; varying float vA; varying float vHot;\n' + `
void main(){ if (vA < 0.01) discard; vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N; float ndv = abs(dot(N, normalize(vV))); float fr = pow(1.0 - ndv, 2.0);
  float sp = pow(max(dot(N, normalize(vec3(-0.3, 0.8, 0.5) + normalize(vV))), 0.0), 40.0);
  // R2：官方碎冰从第一帧起就是克制的半透明冰蓝（不加色、不过曝成白菱形）：普通混合，面心透、边缘亮一点
  vec3 col = mix(uDeep, uLite, 0.30 + 0.55 * fr) + vec3(0.55, 0.85, 1.0) * sp * 0.22;
  gl_FragColor = vec4(col, vA * uOp * (0.30 + 0.34 * fr)); }`;
// ---------- ⑤ 星火 ----------
const SPARK_VS = `uniform float uT; uniform float uPx; attribute vec4 aV; attribute vec4 aZ; varying float vA; varying float vC;
void main(){ float age = uT - aV.w; float alive = step(0.0, age) * step(age, aZ.y); float t = max(age, 0.0);
  float drag = 2.2; vec3 v = aV.xyz; vec3 p = v * (1.0 - exp(-drag * t)) / drag; p.y += aZ.z - 0.5 * 900.0 * t * t; p.y = max(p.y, 8.0);
  vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
  float k = age / aZ.y; vA = alive * (1.0 - k * k); vC = aZ.w;
  gl_PointSize = uPx * aZ.x * (1.0 - 0.5 * k) * 900.0 / max(1.0, -mv.z) * alive; }`;
const SPARK_FS = `uniform float uOp; varying float vA; varying float vC;
void main(){ vec2 q = gl_PointCoord - 0.5; float r = length(q) * 2.0; float a = (exp(-r * r * 9.0) + exp(-r * r * 2.5) * 0.35) * vA * uOp; if (a < 0.004) discard;
  vec3 c = mix(vec3(0.9, 0.42, 0.14), vec3(1.0, 0.78, 0.5), exp(-r * r * 9.0)); c = mix(c, vec3(0.4, 0.75, 0.95), vC); gl_FragColor = vec4(c * a * 0.7, 1.0); }`;
// ---------- ① 冲击波 ----------
const RING_FS = 'uniform float uT; uniform float uOp; varying vec2 vUv;\n' + NOISE + `
void main(){ vec2 q = (vUv - 0.5) * 2.0; float r = length(q); float k = clamp(uT / 0.75, 0.0, 1.0); float R = 0.06 + 0.94 * (1.0 - pow(1.0 - k, 2.6));
  float n = fbm(vec2(atan(q.y, q.x) * 3.0, r * 4.0));
  float ring = exp(-pow((r - R) / (0.025 + 0.07 * k), 2.0)) * (0.6 + 0.6 * n) * pow(1.0 - k, 1.4);
  float core = exp(-r * r * 30.0) * exp(-uT * 6.0) * 0.35; // R2：去掉起爆白芯
  float crater = exp(-r * r * 160.0) * smoothstep(0.0, 0.2, uT) * (1.0 - smoothstep(2.6, 4.0, uT)) * (0.7 + 0.3 * n); // R3：亮绯红水晶裂坑
  vec3 c = (mix(vec3(0.45, 0.28, 0.16), vec3(0.3, 0.14, 0.08), k) * ring * 0.18 + vec3(0.95, 0.08, 0.12) * crater * 0.9); // R5：去掉金黄地面光环 / 白芯，只留暗暖冲击余波 + 绯红裂坑
  float a = max(c.r, max(c.g, c.b)) * uOp; if (a < 0.003) discard; gl_FragColor = vec4(c * uOp, 1.0); }`;
const RING_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';

export class NexusBurstV7 {
  root = new THREE.Group(); glow = new THREE.Group(); smoke = new THREE.Group();
  private mats: THREE.ShaderMaterial[] = []; private geos: THREE.BufferGeometry[] = [];
  constructor(scene: THREE.Scene, pos: THREE.Vector3, opts: { scale?: number } = {}) {
    seed = 20261213; const S = opts.scale ?? 1;
    this.root.position.copy(pos); this.root.scale.setScalar(S); this.root.add(this.smoke, this.glow); scene.add(this.root); this.root.visible = false;
    const U = (o: Record<string, THREE.IUniform>) => ({ uT: { value: -1 }, uOp: { value: 1 }, ...o });
    const mat = (p: THREE.ShaderMaterialParameters) => { const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, ...p }); this.mats.push(m); return m; };
    // ① 冲击波（地面）
    { const g = new THREE.PlaneGeometry(3400, 3400).rotateX(-Math.PI / 2); this.geos.push(g);
      const m = new THREE.Mesh(g, mat({ vertexShader: RING_VS, fragmentShader: RING_FS, uniforms: U({}), blending: THREE.AdditiveBlending })); m.position.y = 12; m.renderOrder = 30; m.frustumCulled = false; this.glow.add(m); }
    // ② 烟环
    { const N = 104, base = new THREE.PlaneGeometry(1, 1); const g = new THREE.InstancedBufferGeometry(); g.index = base.index; g.setAttribute('position', base.getAttribute('position')); g.setAttribute('uv', base.getAttribute('uv')); g.instanceCount = N;
      const aP = new Float32Array(N * 4), aS = new Float32Array(N * 4);
      for (let i = 0; i < N; i++) { const ring = i < 84; const a = (i / 84) * Math.PI * 2 + R(-0.1, 0.1); // R2：更厚更满的环（两圈半径交错）+ 20 团暗红内核
        aP.set([ring ? a : R(0, 6.283), ring ? (i % 2 ? R(250, 360) : R(360, 470)) : R(60, 220), ring ? R(0.02, 0.18) : R(0.0, 0.25), rnd()], i * 4);
        aS.set([ring ? R(280, 420) : R(220, 330), ring ? 0 : 1, ring ? R(3.2, 4.2) : R(2.4, 3.2), ring ? R(30, 170) : R(40, 140)], i * 4); }
      g.setAttribute('aP', new THREE.InstancedBufferAttribute(aP, 4)); g.setAttribute('aS', new THREE.InstancedBufferAttribute(aS, 4)); this.geos.push(g, base);
      const m = new THREE.Mesh(g, mat({ vertexShader: SMOKE_VS, fragmentShader: SMOKE_FS, uniforms: U({}), blending: THREE.NormalBlending })); m.frustumCulled = false; m.renderOrder = 31; this.smoke.add(m); }
    // ③ 冰蓝晶块 / ④ 绯红碎瓣
    const shards = (n: number, deep: number, lite: number, spd: [number, number], up: [number, number], life: [number, number], size: [number, number], delay: [number, number], grav: number, ro: number) => {
      const base = new THREE.OctahedronGeometry(1, 0); base.scale(0.55, 1.35, 0.4); const g = new THREE.InstancedBufferGeometry(); g.index = base.index; g.setAttribute('position', base.getAttribute('position')); g.setAttribute('normal', base.getAttribute('normal')); g.instanceCount = n;
      const aV = new Float32Array(n * 4), aR = new Float32Array(n * 4), aZ = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { const a = R(0, Math.PI * 2), s = R(spd[0], spd[1]); aV.set([Math.cos(a) * s, R(up[0], up[1]), Math.sin(a) * s, R(delay[0], delay[1])], i * 4);
        aR.set([R(-1, 1), R(-1, 1), R(-1, 1), R(6, 16) * (rnd() < 0.5 ? -1 : 1)], i * 4); aZ.set([R(size[0], size[1]), R(life[0], life[1]), R(120, 260), 0], i * 4); }
      g.setAttribute('aV', new THREE.InstancedBufferAttribute(aV, 4)); g.setAttribute('aR', new THREE.InstancedBufferAttribute(aR, 4)); g.setAttribute('aZ', new THREE.InstancedBufferAttribute(aZ, 4)); this.geos.push(g, base);
      const m = new THREE.Mesh(g, mat({ vertexShader: SHARD_VS, fragmentShader: SHARD_FS, side: THREE.DoubleSide, blending: THREE.NormalBlending,
        uniforms: U({ uG: { value: grav }, uDeep: { value: new THREE.Color(deep) }, uLite: { value: new THREE.Color(lite) } }) })); m.frustumCulled = false; m.renderOrder = ro; return m; };
    // R3：官方 r_5.6 爆炸阶段一块蓝晶都没有（冰晶只在聚拢阶段从水晶坑升起，见 victory3d），这里不再建冰晶
    if (0) this.glow.add(shards(16, 0x0a3a9a, 0x7cc4f0, [500, 1500], [500, 1300], [1.6, 2.6], [44, 86], [0.0, 0.08], 2600, 33));
    this.smoke.add(shards(30, 0x7a0612, 0xff2234, [180, 650], [220, 600], [2.2, 3.2], [20, 40], [0.1, 0.45], 700, 32)); // 绯红碎瓣
    // ⑤ 星火
    { const n = 50, g = new THREE.BufferGeometry(); const aV = new Float32Array(n * 4), aZ = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { const a = R(0, Math.PI * 2), s = R(900, 2600); aV.set([Math.cos(a) * s, R(300, 1800), Math.sin(a) * s, R(0, 0.1)], i * 4); aZ.set([R(5, 13), R(0.7, 1.5), R(150, 300), rnd() < 0.3 ? 1 : 0], i * 4); }
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('aV', new THREE.BufferAttribute(aV, 4)); g.setAttribute('aZ', new THREE.BufferAttribute(aZ, 4)); this.geos.push(g);
      const m = new THREE.Points(g, mat({ vertexShader: SPARK_VS, fragmentShader: SPARK_FS, uniforms: U({ uPx: { value: 1 } }), blending: THREE.AdditiveBlending })); m.frustumCulled = false; m.renderOrder = 34; this.glow.add(m); }
  }
  /** t = 起爆后秒数（< 0 不显示）；px = 渲染像素比；fade = 整体淡出（进结算后 1 → 0） */
  update(t: number, px: number, fade = 1) {
    this.root.visible = t >= 0 && fade > 0.001 && t < 6;
    for (const m of this.mats) { m.uniforms.uT.value = t; m.uniforms.uOp.value = fade; if (m.uniforms.uPx) m.uniforms.uPx.value = px; }
  }
  dispose() { this.root.removeFromParent(); for (const m of this.mats) m.dispose(); for (const g of this.geos) g.dispose(); }
}
