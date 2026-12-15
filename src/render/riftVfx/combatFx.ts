// gap vfx_aim 模块 B：峡谷核心技能与打击 VFX 升级（只峡谷，gameApp 在 map11 才 new；大乱斗一个对象都不建）。
// 纯表现层：只读 W.events（anim / damage / heal）和 W.projectiles，不写模拟、不调 Math.random（扰动用本文件的哈希函数）。
// 组成（全部程序化几何 + 手写 GLSL，无外部贴图；手机端无 raymarch）：
//   1) 光束大招（拉克丝 R）：1.0 秒蓄力（地面预览线 + 手上蓄力核心）→ 0.55 秒发射（核心 / 光鞘 / 外晕三层圆柱 + 流动能量纹理）+ 冲击环；
//   2) 弹道丝带拖尾（亮度衰减 + 微扰动，闪电类英雄抖动更大）+ 命中爆发受击球 / 电弧闪光（相机朝向四边形）；
//   3) 地面裂痕 / 焦痕贴花：固定大小对象池，淡出后回收（不 new / 不 dispose，避免 GC 抖动）；
//   4) 大招 / 重击（暴击）命中：轻量屏震（只偏移渲染用相机，渲染完立即还原，不影响拾取）+ 受击高光（单位身上的叠加闪白球）。
// 参考思路：LinearAbiltyCastingThreeJS（MIT）的 BeamMaterial（核心 / 光鞘 / 外晕三层）、RibbonGeometry、BurstSphere、GroundFissures、CameraShake（重写精简，未拷贝代码 / 素材）。
import * as THREE from 'three';
import type { World, Unit, GameEvent, Projectile } from '../../game/sim/world';

type HFn = (x: number, z: number) => number;
export interface CombatFxDeps {
  scene: THREE.Scene; camera: THREE.Camera; height: HFn; visible: (x: number, z: number) => boolean;
  /** 单位身体高度（血条挂点 y，没有就 null） */
  bodyY: (u: Unit) => number | null; mobile: boolean; playerTeam: () => number;
}
const T3 = (x: number, y: number, z: number, o = new THREE.Vector3()) => o.set(-x, y, z); // LoL → three（同 gameApp.toThree）
const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

// ---------- 着色器 ----------
const NOISE = /* glsl */ `
float h1(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ return vn(p) * 0.55 + vn(p * 2.03 + 7.1) * 0.3 + vn(p * 4.1 + 3.3) * 0.15; }`;
const V_UV = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const V_BEAM = /* glsl */ `varying vec2 vUv; varying float vFacing;
void main(){ vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vec3 n = normalize(mat3(modelMatrix) * normal);
  vec3 vd = normalize(cameraPosition - wp.xyz); vFacing = abs(dot(n, vd)); gl_Position = projectionMatrix * viewMatrix * wp; }`;
/** 光束三层：uLayer 0 = 核心（中轴最亮）、1 = 光鞘（边缘亮、流动纹理）、2 = 外晕（只有边缘） */
const F_BEAM = /* glsl */ `precision highp float; varying vec2 vUv; varying float vFacing;
uniform float uTime, uLayer, uAlpha, uLen; uniform vec3 uColor, uHot; ${NOISE}
void main(){
  float along = vUv.y * uLen;
  float flow = fbm(vec2(vUv.x * 6.0, along / 180.0 - uTime * 5.0));
  float streak = pow(fbm(vec2(vUv.x * 14.0, along / 90.0 - uTime * 9.0)), 2.0);
  float rim = 1.0 - vFacing;
  float a; vec3 col;
  if (uLayer < 0.5) { a = pow(vFacing, 1.5) * (0.85 + 0.3 * streak); col = mix(uColor, uHot, 0.85); }
  else if (uLayer < 1.5) { a = (pow(rim, 1.6) * 0.9 + 0.18) * (0.55 + 0.9 * flow); col = mix(uColor, uHot, streak * 0.6); }
  else { a = pow(rim, 3.0) * 0.55 * (0.7 + 0.5 * flow); col = uColor; }
  float ends = smoothstep(0.0, 60.0, along) * smoothstep(0.0, 160.0, uLen - along);
  a *= uAlpha * ends; gl_FragColor = vec4(col * a, a);
}`;
/** 相机朝向四边形：uKind 0 = 爆发受击球（核心 + 冲击环 + 电弧刺），1 = 蓄力核心，2 = 受击高光（白色菲涅尔球），3 = 冲击环 */
const F_BURST = /* glsl */ `precision highp float; varying vec2 vUv;
uniform float uAge, uKind, uSeed, uTime; uniform vec3 uColor, uHot; ${NOISE}
void main(){
  vec2 p = vUv * 2.0 - 1.0; float r = length(p); if (r > 1.0) discard;
  float ang = atan(p.y, p.x); float a = 0.0; vec3 col = uColor;
  if (uKind < 0.5) {
    float k = 1.0 - uAge;
    float core = exp(-r * r * (10.0 + uAge * 30.0)) * k * 1.6;
    float ring = exp(-abs(r - (0.25 + uAge * 0.7)) * 26.0) * k;
    float n = vn(vec2(ang * 3.0 + uSeed * 9.0, uTime * 20.0));
    float spikes = pow(max(0.0, sin(ang * 7.0 + uSeed * 6.0) * sin(ang * 11.0 - uSeed * 3.0 + uTime * 8.0)), 6.0) * (1.0 - r) * step(0.35, n) * k * 1.4;
    a = core + ring * 0.8 + spikes; col = mix(uColor, uHot, clamp(core + spikes, 0.0, 1.0));
  } else if (uKind < 1.5) {
    float sw = fbm(vec2(ang * 2.0 + uTime * 3.0, r * 4.0 - uTime * 4.0));
    float core = exp(-r * r * 9.0) * (0.9 + 0.4 * sin(uTime * 25.0));
    float shell = exp(-abs(r - 0.55 - 0.08 * sw) * 14.0) * 0.6;
    a = (core + shell * sw) * uAge; col = mix(uColor, uHot, core);
  } else if (uKind < 2.5) {
    float k = 1.0 - uAge; float fres = smoothstep(0.2, 1.0, r) * (1.0 - smoothstep(0.85, 1.0, r));
    a = (fres * 0.9 + exp(-r * r * 4.0) * 0.45) * k * k; col = mix(uHot, vec3(1.0), 0.6);
  } else {
    float k = 1.0 - uAge; float rr = 0.15 + uAge * 0.85;
    a = exp(-abs(r - rr) * 30.0) * k * (0.7 + 0.3 * vn(vec2(ang * 5.0, uSeed))); col = mix(uColor, uHot, 0.4);
  }
  gl_FragColor = vec4(col * a, a);
}`;
/** 丝带：aT 0 = 头、1 = 尾；aS -1..1 横向 */
const V_RIB = /* glsl */ `attribute float aT; attribute float aS; varying float vT; varying float vS;
void main(){ vT = aT; vS = aS; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const F_RIB = /* glsl */ `precision highp float; varying float vT; varying float vS; uniform float uFade, uTime, uSeed; uniform vec3 uColor, uHot; ${NOISE}
void main(){
  float body = 1.0 - vS * vS; float core = pow(body, 6.0);
  float flick = 0.75 + 0.25 * vn(vec2(vT * 12.0 - uTime * 18.0, uSeed));
  float a = pow(1.0 - vT, 1.6) * (body * 0.55 + core * 0.9) * flick * uFade;
  gl_FragColor = vec4(mix(uColor, uHot, core) * a, a);
}`;
/** 地面贴花：uKind 0 = 裂痕（发光裂缝 + 焦黑），1 = 焦痕（焦黑 + 余烬） */
const F_DECAL = /* glsl */ `precision highp float; varying vec2 vUv; uniform float uAge, uKind, uSeed; uniform vec3 uColor; ${NOISE}
vec2 vor(vec2 x){ vec2 n = floor(x), f = fract(x); float d1 = 8.0, d2 = 8.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 g = vec2(float(i), float(j));
    vec2 o = vec2(h1(n + g + uSeed), h1(n + g + uSeed + 17.0)); float d = length(g + o - f);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
  return vec2(d1, d2); }
void main(){
  vec2 p = vUv * 2.0 - 1.0; float r = length(p); if (r > 1.0) discard;
  float ang = atan(p.y, p.x);
  float mask = 1.0 - smoothstep(0.45 + 0.35 * fbm(vec2(ang * 1.5 + uSeed, uSeed)), 1.0, r);
  vec2 v = vor(vec2(ang * 2.2, pow(r, 0.6) * 4.0) + uSeed);
  float crack = 1.0 - smoothstep(0.0, 0.07 + r * 0.05, v.y - v.x);
  float radial = pow(max(0.0, 1.0 - abs(sin(ang * 5.0 + fbm(p * 3.0 + uSeed) * 2.5))), 18.0) * (1.0 - smoothstep(0.2, 0.95, r));
  float cr = uKind < 0.5 ? max(crack * (1.0 - smoothstep(0.1, 0.9, r)), radial) : crack * 0.25 * (1.0 - r);
  float soot = mask * (uKind < 0.5 ? 0.55 : 0.75) * (0.7 + 0.3 * fbm(p * 5.0 + uSeed));
  float heat = clamp(1.0 - uAge * 2.2, 0.0, 1.0);                // 前 45% 时间裂缝发光
  float fade = 1.0 - smoothstep(0.55, 1.0, uAge);                 // 后 45% 整体淡出
  vec3 glow = mix(uColor, vec3(1.0, 0.95, 0.8), 0.35) * cr * heat * 2.0;
  float a = clamp(soot * 0.8 + cr * 0.6, 0.0, 1.0) * fade * mask;
  vec3 col = mix(vec3(0.04, 0.03, 0.03), glow, clamp(cr * heat * 1.5, 0.0, 1.0));
  gl_FragColor = vec4(col, a);
}`;

const COL = {
  lux: [new THREE.Color(1.0, 0.86, 0.45), new THREE.Color(1.0, 1.0, 0.92)],
  arcane: [new THREE.Color(0.35, 0.75, 1.0), new THREE.Color(0.9, 0.98, 1.0)],
  fire: [new THREE.Color(1.0, 0.45, 0.12), new THREE.Color(1.0, 0.9, 0.6)],
  frost: [new THREE.Color(0.45, 0.85, 1.0), new THREE.Color(0.92, 1.0, 1.0)],
  violet: [new THREE.Color(0.75, 0.4, 1.0), new THREE.Color(1.0, 0.88, 1.0)],
  red: [new THREE.Color(1.0, 0.25, 0.2), new THREE.Color(1.0, 0.85, 0.75)],
  white: [new THREE.Color(0.85, 0.9, 1.0), new THREE.Color(1, 1, 1)],
} as const;
type Pal = keyof typeof COL;
/** 英雄 → 配色 / 是否闪电丝带（看技能主题定的表现参数，非 wad 读数） */
const CH: Record<string, { pal: Pal; zap?: boolean }> = {
  Lux: { pal: 'lux' }, Ezreal: { pal: 'lux', zap: true }, Annie: { pal: 'fire' }, Ashe: { pal: 'frost' }, Jinx: { pal: 'violet', zap: true }, Ahri: { pal: 'violet' },
  Caitlyn: { pal: 'white' }, Morgana: { pal: 'violet' }, Zed: { pal: 'red' }, Katarina: { pal: 'red' }, Darius: { pal: 'red' }, Garen: { pal: 'lux' }, Lucian: { pal: 'white', zap: true },
  Thresh: { pal: 'arcane' }, Soraka: { pal: 'lux' }, Braum: { pal: 'frost' }, Sejuani: { pal: 'frost' }, Amumu: { pal: 'arcane' }, Teemo: { pal: 'arcane' }, Vayne: { pal: 'white' },
  Yasuo: { pal: 'arcane', zap: true }, LeeSin: { pal: 'fire' }, XinZhao: { pal: 'lux', zap: true }, Malphite: { pal: 'fire' }, MasterYi: { pal: 'lux' },
};
const palOf = (u: Unit | null | undefined) => COL[(u?.def?.id && CH[u.def.id]?.pal) || 'arcane'];

// ---------- 对象池 ----------
interface Burst { m: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>; age: number; life: number; size: number; follow: Unit | null; y: number; x: number; z: number; grow: number }
interface Decal { m: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>; age: number; life: number }
interface Trail { m: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; pts: Float32Array; n: number; id: number; fade: number; dead: boolean; w: number; zap: boolean; seed: number; lx: number; lz: number; ly: number; owner: Unit | null }
interface Beam { g: THREE.Group; layers: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>[]; preview: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>; orb: Burst | null; t: number; u: Unit | null; x: number; z: number; fx: number; fz: number; L: number; active: boolean; pal: readonly [THREE.Color, THREE.Color] }

const TRAIL_PTS = 22; const BEAM_R = [26, 62, 120];
export const LUX_R_CHARGE = 1.0, LUX_R_FIRE = 0.55; // 原版 Lux_R_mis_beam：timeBeforeFirstEmission 1s（champFx.ts 注释同）；发射段长度为表现参数（推断）

export class RiftCombatFx {
  readonly root = new THREE.Group();
  private bursts: Burst[] = []; private decals: Decal[] = []; private trails: Trail[] = []; private beams: Beam[] = [];
  private bi = 0; private di = 0; private trailOf = new Map<number, Trail>(); private time = 0; private seedN = 1;
  private shakeT = 0; private shakeOff = new THREE.Vector3(); private shaking = false;
  private planeGeo = new THREE.PlaneGeometry(1, 1);
  readonly cap: { bursts: number; decals: number; trails: number; beams: number };
  enabled = true;
  /** 第七轮：返回 true 的弹体不画通用丝带（wrfx 接管的艾希 R） */
  skipProj: ((p: Projectile) => boolean) | null = null;
  /** 第九轮：返回 true 时跳过该伤害事件的通用命中爆光 / 白闪 / 贴花（wrfx 接管的艾希 R 命中），屏幕震动保留 */
  skipHit: ((src: Unit, slot: string | undefined) => boolean) | null = null;
  stats = { bursts: 0, decals: 0, trails: 0, beams: 0, shakes: 0, flashes: 0 };
  constructor(private d: CombatFxDeps) {
    this.root.name = 'vfx_aim.combat'; d.scene.add(this.root);
    this.cap = d.mobile ? { bursts: 16, decals: 12, trails: 12, beams: 2 } : { bursts: 28, decals: 24, trails: 20, beams: 3 };
    for (let i = 0; i < this.cap.bursts; i++) {
      const mat = new THREE.ShaderMaterial({ vertexShader: V_UV, fragmentShader: F_BURST, transparent: true, depthWrite: false, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, toneMapped: false,
        uniforms: { uAge: { value: 0 }, uKind: { value: 0 }, uSeed: { value: 0 }, uTime: { value: 0 }, uColor: { value: new THREE.Color() }, uHot: { value: new THREE.Color() } } });
      const m = new THREE.Mesh(this.planeGeo, mat); m.visible = false; m.frustumCulled = false; m.renderOrder = 40; this.root.add(m);
      this.bursts.push({ m, age: 1, life: 0, size: 0, follow: null, y: 0, x: 0, z: 0, grow: 0 });
    }
    for (let i = 0; i < this.cap.decals; i++) {
      const mat = new THREE.ShaderMaterial({ vertexShader: V_UV, fragmentShader: F_DECAL, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6, toneMapped: false,
        uniforms: { uAge: { value: 0 }, uKind: { value: 0 }, uSeed: { value: 0 }, uColor: { value: new THREE.Color() } } });
      const m = new THREE.Mesh(this.planeGeo, mat); m.rotation.x = -Math.PI / 2; m.visible = false; m.renderOrder = 3; this.root.add(m);
      this.decals.push({ m, age: 1, life: 0 });
    }
    for (let i = 0; i < this.cap.trails; i++) {
      const g = new THREE.BufferGeometry(); const N = TRAIL_PTS * 2;
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3).setUsage(THREE.DynamicDrawUsage));
      const aT = new Float32Array(N), aS = new Float32Array(N); for (let k = 0; k < TRAIL_PTS; k++) { aT[k * 2] = aT[k * 2 + 1] = k / (TRAIL_PTS - 1); aS[k * 2] = -1; aS[k * 2 + 1] = 1; }
      g.setAttribute('aT', new THREE.BufferAttribute(aT, 1)); g.setAttribute('aS', new THREE.BufferAttribute(aS, 1));
      const idx: number[] = []; for (let k = 0; k < TRAIL_PTS - 1; k++) { const a = k * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } g.setIndex(idx);
      const mat = new THREE.ShaderMaterial({ vertexShader: V_RIB, fragmentShader: F_RIB, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, toneMapped: false,
        uniforms: { uFade: { value: 1 }, uTime: { value: 0 }, uSeed: { value: 0 }, uColor: { value: new THREE.Color() }, uHot: { value: new THREE.Color() } } });
      const m = new THREE.Mesh(g, mat); m.visible = false; m.frustumCulled = false; m.renderOrder = 30; this.root.add(m);
      this.trails.push({ m, pts: new Float32Array(TRAIL_PTS * 3), n: 0, id: -1, fade: 0, dead: true, w: 40, zap: false, seed: 0, lx: 0, lz: 0, ly: 0, owner: null });
    }
    for (let i = 0; i < this.cap.beams; i++) {
      const g = new THREE.Group(); g.visible = false; this.root.add(g);
      const layers = [0, 1, 2].map(L => {
        const geo = new THREE.CylinderGeometry(1, 1, 1, d.mobile ? 10 : 16, 1, true); geo.translate(0, 0.5, 0); geo.rotateX(Math.PI / 2); // 沿 +z，长度 1
        const mat = new THREE.ShaderMaterial({ vertexShader: V_BEAM, fragmentShader: F_BEAM, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, toneMapped: false,
          uniforms: { uTime: { value: 0 }, uLayer: { value: L }, uAlpha: { value: 0 }, uLen: { value: 1 }, uColor: { value: new THREE.Color() }, uHot: { value: new THREE.Color() } } });
        const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.renderOrder = 35 + L; g.add(m); return m;
      });
      const pm = new THREE.ShaderMaterial({ vertexShader: V_UV, fragmentShader: /* glsl */ `precision highp float; varying vec2 vUv; uniform float uA, uTime; uniform vec3 uColor;
        void main(){ float x = abs(vUv.x * 2.0 - 1.0); float edge = exp(-pow(abs(x - 0.92), 1.0) * 30.0); float mid = exp(-x * x * 18.0) * 0.5;
          float run = 0.6 + 0.4 * sin(vUv.y * 60.0 - uTime * 14.0); float a = (edge + mid * run) * uA * smoothstep(0.0, 0.02, vUv.y); gl_FragColor = vec4(uColor * a, a); }`,
        uniforms: { uA: { value: 0 }, uTime: { value: 0 }, uColor: { value: new THREE.Color() } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
      const pgeo = new THREE.PlaneGeometry(1, 1); pgeo.translate(0, 0.5, 0); pgeo.rotateX(-Math.PI / 2); // 平放，沿 -z → 后面用 lookAt 方向
      const preview = new THREE.Mesh(pgeo, pm); preview.frustumCulled = false; preview.visible = false; preview.renderOrder = 8; this.root.add(preview);
      this.beams.push({ g, layers, preview, orb: null, t: 0, u: null, x: 0, z: 0, fx: 0, fz: 1, L: 0, active: false, pal: COL.lux });
    }
  }
  private tmp = new THREE.Vector3(); private seen = new Set<number>(); // r3 分配：update 里的临时向量 / Set 复用（原来每帧新建）
  private seed() { return hash(this.seedN++); }

  // ---------- 生成 ----------
  burst(x: number, y: number, z: number, size: number, kind: 0 | 1 | 2 | 3, pal: readonly [THREE.Color, THREE.Color], life: number, follow: Unit | null = null): Burst {
    const b = this.bursts[this.bi]; this.bi = (this.bi + 1) % this.bursts.length; // 满了覆盖最旧的
    b.age = 0; b.life = life; b.size = size; b.follow = follow; b.x = x; b.y = y; b.z = z; b.grow = kind === 3 ? 1.6 : kind === 0 ? 0.5 : 0;
    const u = b.m.material.uniforms; u.uKind.value = kind; u.uSeed.value = this.seed(); (u.uColor.value as THREE.Color).copy(pal[0]); (u.uHot.value as THREE.Color).copy(pal[1]);
    b.m.visible = true; this.stats.bursts++; return b;
  }
  decal(x: number, z: number, r: number, kind: 0 | 1, pal: readonly [THREE.Color, THREE.Color], life = 3.2) {
    const dc = this.decals[this.di]; this.di = (this.di + 1) % this.decals.length;
    dc.age = 0; dc.life = life; const m = dc.m; const u = m.material.uniforms; u.uKind.value = kind; u.uSeed.value = this.seed() * 50; (u.uColor.value as THREE.Color).copy(pal[0]);
    T3(x, this.d.height(x, z) + 3, z, m.position); m.scale.set(r * 2, r * 2, 1); m.rotation.z = this.seed() * Math.PI * 2; m.visible = true; this.stats.decals++;
  }
  shake(amount: number) { this.shakeT = Math.min(1, Math.max(this.shakeT, amount)); this.stats.shakes++; }
  flash(u: Unit) {
    const y = this.d.bodyY(u); if (y === null) return; const r = Math.max(70, (u.radius ?? 60) * 1.9);
    this.burst(u.x, y, u.z, r * 2, 2, COL.white, 0.22, u); this.stats.flashes++;
  }
  /** 光束大招：从 (x,z) 沿 (fx,fz) 长 L；先蓄力再发射 */
  beam(u: Unit, x: number, z: number, fx: number, fz: number, L: number) {
    const b = this.beams.find(b => !b.active) ?? this.beams[0];
    b.active = true; b.t = 0; b.u = u; b.x = x; b.z = z; b.fx = fx; b.fz = fz; b.L = L; b.pal = palOf(u);
    const y0 = this.d.height(x, z);
    b.preview.position.copy(T3(x, y0 + 5, z)); b.preview.scale.set(190, 1, L);
    b.preview.lookAt(T3(x + fx * 100, y0 + 5, z + fz * 100)); b.preview.rotateY(Math.PI); // PlaneGeometry 沿 -z（rotateX(-90°) 后 +y→-z），转 180° 对准方向
    (b.preview.material.uniforms.uColor.value as THREE.Color).copy(b.pal[0]); b.preview.visible = true;
    b.orb = this.burst(x, y0 + 110, z, 150, 1, b.pal, LUX_R_CHARGE, u); this.stats.beams++;
  }

  // ---------- 事件 ----------
  onEvent(e: GameEvent) {
    if (!this.enabled) return;
    if (e.t === 'anim' && e.u.kind === 'champion' && e.clip === 'R') {
      const u = e.u; if (!this.d.visible(u.x, u.z)) return;
      if (u.def?.id === 'Lux') { const f = u.face; this.beam(u, u.x, u.z, Math.sin(f), Math.cos(f), 3400); } // 射程 3400 = LuxR mCastRange（champFx.luxRRange 同口径）
      else { const y = this.d.height(u.x, u.z); this.burst(u.x, y + 20, u.z, 520, 3, palOf(u), 0.6); }
      return;
    }
    if (e.t === 'damage' && e.src && e.src.kind === 'champion' && e.amount > 0) {
      const t = e.u; if (!this.d.visible(t.x, t.z)) return; const pal = palOf(e.src); const by = this.d.bodyY(t); const y = by === null ? this.d.height(t.x, t.z) + 90 : by;
      if (e.slot && this.skipHit?.(e.src, e.slot)) { this.shake(0.75); }
      else if (e.slot) {
        const big = e.slot === 'R';
        this.burst(t.x, y, t.z, big ? 330 : 220, 0, pal, big ? 0.5 : 0.38, t);
        if (!t.isStructure) this.decal(t.x, t.z, big ? 210 : 130, big ? 1 : 0, pal, big ? 3.6 : 2.6);
        if (big) { this.flash(t); this.shake(0.75); }
      } else if (e.atk) {
        this.burst(t.x, y, t.z, e.crit ? 200 : 120, 0, pal, e.crit ? 0.34 : 0.24, t);
        if (e.crit) { this.flash(t); this.shake(0.35); }
      }
    }
  }

  // ---------- 每帧 ----------
  update(W: World, dt: number, alpha: number) {
    this.time += dt; const cam = this.d.camera; const tmp = this.tmp; // r3 分配：tmp 向量复用（原来每帧 new 一个）
    // 爆发 / 高光 / 冲击环
    for (const b of this.bursts) {
      if (!b.m.visible) continue; b.age += dt; const k = b.age / b.life; if (k >= 1) { b.m.visible = false; b.follow = null; continue; }
      if (b.follow && b.follow.alive) { const by = this.d.bodyY(b.follow); b.x = b.follow.x; b.z = b.follow.z; if (by !== null && b.m.material.uniforms.uKind.value !== 1) b.y = by; }
      const u = b.m.material.uniforms; u.uAge.value = u.uKind.value === 1 ? Math.min(1, k * 3) : k; u.uTime.value = this.time;
      T3(b.x, b.y, b.z, b.m.position); const s = b.size * (1 + b.grow * k);
      if (u.uKind.value === 3) { b.m.quaternion.setFromAxisAngle(tmp.set(1, 0, 0), -Math.PI / 2); } else b.m.quaternion.copy(cam.quaternion);
      b.m.scale.set(s, s, 1);
    }
    // 贴花
    for (const dc of this.decals) { if (!dc.m.visible) continue; dc.age += dt; const k = dc.age / dc.life; if (k >= 1) { dc.m.visible = false; continue; } dc.m.material.uniforms.uAge.value = k; }
    // 弹道丝带
    const seen = this.seen; seen.clear();
    for (const p of W.projectiles) {
      if (!this.enabled || p.owner.kind !== 'champion' || !p.alive || this.skipProj?.(p)) continue;
      const x = p.px + (p.x - p.px) * alpha, z = p.pz + (p.z - p.pz) * alpha; if (!this.d.visible(x, z)) continue;
      seen.add(p.id); let tr = this.trailOf.get(p.id);
      if (!tr) {
        tr = this.trails.find(t => t.dead && t.id < 0) ?? this.trails.find(t => t.dead) ?? null as any; if (!tr) continue;
        if (tr.id >= 0) this.trailOf.delete(tr.id);
        const c = CH[p.owner.def?.id ?? ''] ?? { pal: 'arcane' }; const pal = COL[c.pal];
        tr.id = p.id; tr.n = 0; tr.dead = false; tr.fade = 1; tr.w = Math.max(26, Math.min(90, (p.width || 60) * 0.55)); tr.zap = !!c.zap; tr.seed = this.seed() * 10; tr.owner = p.owner;
        const u = tr.m.material.uniforms; (u.uColor.value as THREE.Color).copy(pal[0]); (u.uHot.value as THREE.Color).copy(pal[1]); u.uSeed.value = tr.seed; tr.m.visible = true; this.trailOf.set(p.id, tr); this.stats.trails++;
      }
      const y = this.d.height(x, z) + (p.y || 100); tr.lx = x; tr.lz = z; tr.ly = y;
      const P = tr.pts; const lastX = tr.n ? P[0] : 1e9, lastZ = tr.n ? P[2] : 1e9;
      // 新建丝带的首帧：把所有点先铺在弹体当前位置。否则 buildRibbon 取到的第 2 个点是槽位里的残留（全新槽位 = 世界原点），
      // 会画出一条从弹体连到旧点 / 世界原点的白色长光束（阿狸 Q 出手首帧，第六轮定位；tools/sim/combatfx_ribbon_check.ts）
      if (tr.n === 0) for (let k = 0; k < TRAIL_PTS; k++) { P[k * 3] = x; P[k * 3 + 1] = y; P[k * 3 + 2] = z; }
      if (tr.n === 0 || Math.hypot(x - lastX, z - lastZ) > 14) { P.copyWithin(3, 0, (TRAIL_PTS - 1) * 3); tr.n = Math.min(TRAIL_PTS, tr.n + 1); } // 头插入
      P[0] = x; P[1] = y; P[2] = z;
    }
    for (const tr of this.trails) {
      if (tr.dead && tr.id < 0) continue;
      if (!tr.dead && !seen.has(tr.id)) { // 弹道结束：丝带淡出 + 末端小闪光
        tr.dead = true; tr.fade = 0; /* P2-3：弹道结束丝带当帧收掉，不再 0.28 s 淡出（末端小闪光是命中点的一次性特效，保留） */ if (this.d.visible(tr.lx, tr.lz)) this.burst(tr.lx, tr.ly, tr.lz, 110, 0, palOf(tr.owner), 0.2);
      }
      if (tr.dead) { tr.fade -= dt / 0.28; if (tr.fade <= 0) { tr.m.visible = false; this.trailOf.delete(tr.id); tr.id = -1; continue; } }
      this.buildRibbon(tr);
    }
    // 光束
    for (const b of this.beams) {
      if (!b.active) continue; b.t += dt; const charge = LUX_R_CHARGE, fire = LUX_R_FIRE;
      const y0 = this.d.height(b.x, b.z) + 100;
      const pu = b.preview.material.uniforms; pu.uTime.value = this.time;
      if (b.t < charge) { pu.uA.value = 0.35 + 0.65 * (b.t / charge); b.g.visible = false; continue; }
      if (b.t >= charge && b.g.visible === false && b.t - dt < charge) { // 发射瞬间：冲击环 + 屏震
        const pal = b.pal; this.burst(b.x, y0 - 90, b.z, 640, 3, pal, 0.5); this.burst(b.x, y0, b.z, 300, 0, pal, 0.35);
        for (let k = 1; k <= 3; k++) { const s = b.L * k / 4; this.burst(b.x + b.fx * s, y0 - 90, b.z + b.fz * s, 360, 3, pal, 0.45 + k * 0.05); }
        this.shake(0.55);
      }
      const k = (b.t - charge) / fire; if (k >= 1) { b.active = false; b.g.visible = false; b.preview.visible = false; continue; }
      pu.uA.value = Math.max(0, 1 - k * 2.5);
      b.g.visible = true; b.g.position.copy(T3(b.x, y0, b.z)); b.g.lookAt(T3(b.x + b.fx * 100, y0, b.z + b.fz * 100));
      const env = Math.min(1, k * 8) * (1 - Math.pow(k, 3)); // 起亮快、尾收
      const R = BEAM_R; // 核心 / 光鞘 / 外晕半径（表现参数：拉克丝 R 宽 200 → 外晕直径 240，推断）；r3 分配：常量数组 + for 循环（原来每帧新数组 + forEach 闭包）
      for (let i = 0; i < b.layers.length; i++) { const m = b.layers[i]; const r = R[i] * (0.6 + 0.4 * env) * (i === 0 ? 1 + 0.15 * Math.sin(this.time * 40) : 1); m.scale.set(r, r, b.L); const u = m.material.uniforms; u.uAlpha.value = env * (i === 2 ? 0.8 : 1); u.uTime.value = this.time; u.uLen.value = b.L; (u.uColor.value as THREE.Color).copy(b.pal[0]); (u.uHot.value as THREE.Color).copy(b.pal[1]); }
    }
  }
  private buildRibbon(tr: Trail) {
    const pos = tr.m.geometry.getAttribute('position') as THREE.BufferAttribute; const A = pos.array as Float32Array; const P = tr.pts; const n = Math.max(2, tr.n);
    const camPos = this.d.camera.position;
    for (let k = 0; k < TRAIL_PTS; k++) {
      const i = Math.min(k, n - 1), j = Math.min(i + 1, n - 1), i0 = Math.max(0, i - 1);
      let dx = P[i0 * 3] - P[j * 3], dz = P[i0 * 3 + 2] - P[j * 3 + 2]; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
      const t = k / (TRAIL_PTS - 1); let sx = -dz, sz = dx; // 横向（地面内）
      const w = tr.w * (1 - t * 0.75);
      const amp = (tr.zap ? 26 : 7) * t * (k < n ? 1 : 0); // 微扰动：闪电类更大，越往尾越大
      const jit = (hash(k * 3.1 + tr.seed + Math.floor(this.time * 24) * 0.37) - 0.5) * 2 * amp;
      const x = P[i * 3] + sx * jit, y = P[i * 3 + 1], z = P[i * 3 + 2] + sz * jit;
      // 斜一点朝相机：横向加一点竖直分量，避免俯视角下太薄
      const ty = 0.35; const a = k * 6;
      A[a] = -(x - sx * w); A[a + 1] = y - ty * w; A[a + 2] = z - sz * w;
      A[a + 3] = -(x + sx * w); A[a + 4] = y + ty * w; A[a + 5] = z + sz * w;
    }
    void camPos; pos.needsUpdate = true;
    const u = tr.m.material.uniforms; u.uFade.value = Math.max(0, tr.fade); u.uTime.value = this.time;
  }
  /** 渲染前调用：屏震偏移相机；渲染后 restoreCamera() 还原（拾取 / 逻辑看到的仍是原相机） */
  applyShake(cam: THREE.Camera, dt: number) {
    if (this.shakeT <= 0.001) { this.shaking = false; return; }
    const tr = this.shakeT * this.shakeT, A = (this.d.mobile ? 10 : 14) * tr, f = this.time * 38;
    this.shakeOff.set((hash(Math.floor(f)) - 0.5) * 2 * A, (hash(Math.floor(f) + 91) - 0.5) * 1.2 * A, (hash(Math.floor(f) + 37) - 0.5) * 2 * A);
    cam.position.add(this.shakeOff); cam.updateMatrixWorld(); this.shaking = true;
    this.shakeT = Math.max(0, this.shakeT - dt * 2.4);
  }
  restoreCamera(cam: THREE.Camera) { if (!this.shaking) return; cam.position.sub(this.shakeOff); cam.updateMatrixWorld(); this.shaking = false; }
  active() { return { bursts: this.bursts.filter(b => b.m.visible).length, decals: this.decals.filter(d => d.m.visible).length, trails: this.trails.filter(t => t.m.visible).length, beams: this.beams.filter(b => b.active).length, cap: this.cap, total: this.stats }; }
}
