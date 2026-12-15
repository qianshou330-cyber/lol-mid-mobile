import * as THREE from 'three';
import { keepDstAlpha } from '../vfx/runtime';
/**
 * gap/vfx_ingame：WR 风格特效材质（全部 ShaderMaterial，按层复用，每个实例只改 uniforms，不新建材质）。
 *  - 'add'  ：高明度核心层，AdditiveBlending（发光体）；
 *  - 'dark' ：低透明暗色托底层，NormalBlending（AlphaBlend），垫在发光层下面，避免叠加层在亮地面上发灰；
 *  - 消散一律走噪点溶解（uErode 0→1：噪声值 < uErode 的像素丢弃，溶解边缘再加一道亮边），不整体改透明度；
 *  - decal = 贴地层：polygonOffset（factor -2 / units -4）防 Z-fighting，不写深度。
 * 峡谷画布是 alpha:true 的预乘合成，叠加层要保持目标 alpha（vfx/runtime keepDstAlpha，T-33 同口径）。
 */
let NOISE: THREE.DataTexture | null = null;
/** 64×64 平铺值噪声（两层八度，确定性 LCG 种子），溶解用 */
export function noiseTex(): THREE.DataTexture {
  if (NOISE) return NOISE;
  const N = 64, d = new Uint8Array(N * N * 4); let s = 0x9e3779b9 >>> 0; const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const g = (n: number) => { const a = new Float32Array(n * n); for (let i = 0; i < a.length; i++) a[i] = rnd(); return a; };
  const g8 = g(8), g16 = g(16);
  const samp = (a: Float32Array, n: number, x: number, y: number) => { const fx = x * n, fy = y * n, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0; const A = (i: number, j: number) => a[((j + n) % n) * n + ((i + n) % n)]; const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty); return (A(x0, y0) * (1 - sx) + A(x0 + 1, y0) * sx) * (1 - sy) + (A(x0, y0 + 1) * (1 - sx) + A(x0 + 1, y0 + 1) * sx) * sy; };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const v = samp(g8, 8, x / N, y / N) * 0.65 + samp(g16, 16, x / N, y / N) * 0.35; const i = (y * N + x) * 4; d[i] = d[i + 1] = d[i + 2] = Math.round(v * 255); d[i + 3] = 255; }
  NOISE = new THREE.DataTexture(d, N, N, THREE.RGBAFormat); NOISE.wrapS = NOISE.wrapT = THREE.RepeatWrapping; NOISE.magFilter = THREE.LinearFilter; NOISE.minFilter = THREE.LinearFilter; NOISE.needsUpdate = true;
  return NOISE;
}
const VS = `
varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vLocal;
#include <common>
void main() {
  vUv = uv; vLocal = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const FS = `
uniform sampler2D uMap; uniform float uHasMap; uniform sampler2D uNoise;
uniform vec3 uColor; uniform float uAlpha; uniform float uErode; uniform float uEdge; uniform vec3 uEdgeColor;
uniform float uFresnel; uniform float uFill; uniform float uNoiseRep; uniform vec2 uNoiseOff;
uniform vec4 uUvXf; uniform float uThin; uniform float uRot; uniform float uLumAlpha; uniform float uTrail; uniform float uTrailSoft;
uniform float uTexCol; uniform float uMask; uniform float uRimEdge;
varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vLocal;
void main() {
  vec2 uv = vUv;
  if (uRot != 0.0) { vec2 c = uv - 0.5; float s = sin(uRot), co = cos(uRot); uv = vec2(co * c.x - s * c.y, s * c.x + co * c.y) + 0.5; }
  if (uThin > 1.0) { vec2 c = uv - 0.5; float r = length(c); float rr = 0.33 + (r - 0.33) * uThin; uv = 0.5 + c * (rr / max(r, 1e-4)); } // 径向变窄：环带中心半径 0.33（uv 单位）不动，带宽 ÷uThin
  uv = uv * uUvXf.xy + uUvXf.zw;
  float a = uAlpha; vec3 col = uColor;
  if (uHasMap > 0.5) { vec4 t = texture2D(uMap, uv); float lum = max(t.r, max(t.g, t.b)); a *= mix(t.a, lum, uLumAlpha); col *= mix(vec3(1.0), t.rgb, uTexCol); } // 第七轮：uTexCol>0 时贴图 RGB 也参与着色（碎石 / 烟的明暗纹理）；之前只用贴图的 alpha，颜色是平色
  if (uMask > 0.0) { float rm = length(vLocal.xy) * 2.0; a *= 1.0 - smoothstep(uMask, 1.0, rm); } // 第七轮：软圆形遮罩（面片局部坐标，半径 0..1），去掉图集格子被裁出的直边
  if (uFresnel > 0.0) {
    float ndv = clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0);
    float f = 1.0 - ndv;
    float rim = f > 1e-5 ? pow(f, uFresnel) : 0.0;
    if (uRimEdge > 0.0) {
      float pPeak = uRimEdge / (uFresnel + uRimEdge);
      float gMax = max(1e-5, pow(max(1.0 - pPeak, 1e-5), uFresnel) * pow(max(pPeak, 1e-5), uRimEdge));
      float outer = ndv > 1e-5 ? pow(ndv, uRimEdge) : 0.0;
      rim = clamp(rim * outer / gMax, 0.0, 1.0);
    }
    a *= mix(uFill, 1.0, rim);
  }
  if (uTrail > 0.0) { float along = vUv.x; float across = abs(vUv.y - 0.5) * 2.0; float core = exp(-across * across * 12.0); float glow = pow(1.0 - across, mix(2.0, 0.7, uTrailSoft)); a *= mix(along * along, pow(along, 0.85), uTrailSoft) * min(1.0, mix(0.5, 0.95, uTrailSoft) * glow + 0.6 * core); col = mix(col, vec3(1.0), core * along * mix(0.2, 0.03, uTrailSoft)); } // 拖尾横截面：白芯 + 青色软边；尾端二次衰减
  if (uErode > 0.0) {
    float n = texture2D(uNoise, vUv * uNoiseRep + uNoiseOff).r;
    if (n < uErode) discard;
    float e = 1.0 - smoothstep(uErode, uErode + uEdge, n);
    col += uEdgeColor * e;
  }
  if (a <= 0.002) discard;
  gl_FragColor = vec4(col * a, a);
}`;
export type Blend = 'add' | 'dark';
export interface FxOpts { map?: THREE.Texture | null; color: number[]; blend: Blend; decal?: boolean; fresnel?: number; fill?: number; rimEdge?: number; lumAlpha?: number; texCol?: number; mask?: number; trail?: boolean; side?: THREE.Side; depthTest?: boolean; thin?: number }
export type FxMat = THREE.ShaderMaterial & { uniforms: Record<string, THREE.IUniform<any>> };
/** 颜色按 0–255 的 sRGB 量化值给（直接来自录屏像素均值），这里换成线性 */
/** 第九轮：调试用逐层隐藏。?wrhide=burst.mStar,shield（组名.材质名；只写组名则整组）。材质 visible=false → three 不画。默认空集合，不影响正常表现。 */
const HIDE = new Set((typeof location !== 'undefined' ? (new URLSearchParams(location.search).get('wrhide') ?? '') : '').split(',').filter(Boolean));
export function fxHidden(name: string): boolean { return HIDE.has(name); }
export function fxTag(group: string, mats: Record<string, THREE.Material>) { if (!HIDE.size) return; for (const k of Object.keys(mats)) if (HIDE.has(group) || HIDE.has(group + '.' + k)) mats[k].visible = false; }
export function rgb255(c: number[]): THREE.Color { return new THREE.Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace); }
export function fxMat(o: FxOpts): FxMat {
  const m = new THREE.ShaderMaterial({
    vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, depthTest: o.depthTest ?? true, side: o.side ?? THREE.DoubleSide,
    uniforms: {
      uMap: { value: o.map ?? null }, uHasMap: { value: o.map ? 1 : 0 }, uNoise: { value: noiseTex() },
      uColor: { value: rgb255(o.color) }, uAlpha: { value: 1 }, uErode: { value: 0 }, uEdge: { value: 0.08 }, uEdgeColor: { value: new THREE.Color(0, 0, 0) },
      uFresnel: { value: o.fresnel ?? 0 }, uFill: { value: o.fill ?? 0 }, uRimEdge: { value: o.rimEdge ?? 0 }, uNoiseRep: { value: 2 }, uNoiseOff: { value: new THREE.Vector2() },
      uUvXf: { value: new THREE.Vector4(1, 1, 0, 0) }, uThin: { value: o.thin ?? 1 }, uRot: { value: 0 }, uLumAlpha: { value: o.lumAlpha ?? 1 }, uTrail: { value: o.trail ? 1 : 0 }, uTrailSoft: { value: 0 }, uTexCol: { value: o.texCol ?? 0 }, uMask: { value: o.mask ?? 0 },
    },
  }) as FxMat;
  if (o.blend === 'add') { m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneFactor; m.blendEquation = THREE.AddEquation; keepDstAlpha(m); }
  else { m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.blendEquation = THREE.AddEquation; }
  if (o.decal) { m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4; }
  m.userData.wrfx = { blend: o.blend, decal: !!o.decal };
  return m;
}
/** 实例独立的 uniforms：同一模板材质 clone 一次（池里建实例时调用一次，之后只改值） */
export function cloneMat(m: FxMat): FxMat { const c = m.clone() as FxMat; c.userData = { ...m.userData }; if (m.blending === THREE.CustomBlending) { c.blendSrcAlpha = m.blendSrcAlpha; c.blendDstAlpha = m.blendDstAlpha; c.blendEquationAlpha = m.blendEquationAlpha; } return c; }
