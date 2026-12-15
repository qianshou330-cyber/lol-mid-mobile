/** 原版 VFX 粒子着色器（实例化面片 + 网格粒子 + 扭曲）。输出不做色彩空间转换（与 gameApp 的 LinearSRGB 直出一致）。 */
export const QUAD_VS = /* glsl */ `
attribute vec3 iPos; attribute vec2 iSize; attribute float iRot; attribute vec4 iColor; attribute vec4 iUV; attribute vec4 iUVm;
attribute vec3 iAxis; attribute vec4 iQuat; attribute vec4 iMisc; attribute vec4 iUVa;
uniform float uMode; // 0 广告牌 1 射线(底端锚定、绕轴朝向相机) 2 速度朝向(居中) 3 任意朝向面片(四元数)
uniform float uArbUV; // vfx/faithful：VfxPrimitiveArbitraryQuad 的贴图映射 u = y + 0.5、v = 0.5 - x（与广告牌两轴互换，LTK meta-wiki）
varying vec2 vUv; varying vec2 vUvm; varying vec4 vColor; varying vec4 vMisc; varying vec2 vUva; varying float vFres;
vec3 qrot(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() {
  vec2 c = position.xy; // [-1,1]
  vec2 uv = uArbUV > 0.5 ? vec2(c.y * 0.5 + 0.5, 0.5 - c.x * 0.5) : vec2(c.x * 0.5 + 0.5, 0.5 - c.y * 0.5);
  vUv = iUV.xy + uv * iUV.zw; vUvm = iUVm.xy + uv * iUVm.zw; vColor = iColor; vMisc = iMisc; vUva = iUVa.xy + uv * iUVa.zw; vFres = 0.0;
  vec4 wp = modelMatrix * vec4(iPos, 1.0);
  vec3 camR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camU = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float s = sin(iRot), co = cos(iRot);
  vec3 p;
  float sx = length(modelMatrix[0].xyz);
  if (uMode < 0.5) {
    vec2 r = vec2(c.x * co - c.y * s, c.x * s + c.y * co) * iSize * sx;
    p = wp.xyz + camR * r.x + camU * r.y;
  } else if (uMode < 2.5) {
    vec3 ax = normalize(mat3(modelMatrix) * iAxis + 1e-6);
    vec3 toCam = normalize(cameraPosition - wp.xyz);
    vec3 side = normalize(cross(ax, toCam) + 1e-6);
    float along = uMode < 1.5 ? (c.y * 0.5 + 0.5) * 2.0 : c.y; // 射线：从粒子位置向外延伸 2*sizeY
    p = wp.xyz + side * c.x * iSize.x * sx + ax * along * iSize.y * sx;
  } else {
    vec3 lp = qrot(iQuat, vec3(c * iSize, 0.0));
    p = (modelMatrix * vec4(iPos + lp, 1.0)).xyz;
  }
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
}`;
export const MESH_VS = /* glsl */ `
uniform vec4 uUV; uniform vec4 uUVm; uniform vec4 uColor; uniform vec4 uMisc; uniform vec4 uUVa;
varying vec2 vUv; varying vec2 vUvm; varying vec4 vColor; varying vec4 vMisc; varying vec2 vUva; varying float vFres;
#ifdef VCOLOR
attribute vec4 color;
#endif
void main() {
  vUv = uUV.xy + uv * uUV.zw; vUvm = uUVm.xy + uv * uUVm.zw; vColor = uColor; vMisc = uMisc; vUva = uUVa.xy + uv * uUVa.zw;
#ifdef VCOLOR
  vColor *= color;
#endif
  vec4 mvp = modelViewMatrix * vec4(position, 1.0);
  // vfx/faithful：reflectionDefinition 的 fresnel 掠射角项（1 - |N·V|，视空间）；网格没有法线时为 0
  vec3 n = normalMatrix * normal; float nl = length(n);
  vFres = nl > 1e-5 ? 1.0 - abs(dot(n / nl, normalize(-mvp.xyz))) : 0.0;
  gl_Position = projectionMatrix * mvp;
}`;
export const MESH_SKIN_VS = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
uniform vec4 uUV; uniform vec4 uUVm; uniform vec4 uColor; uniform vec4 uMisc; uniform vec4 uUVa;
varying vec2 vUv; varying vec2 vUvm; varying vec4 vColor; varying vec4 vMisc; varying vec2 vUva; varying float vFres;
#ifdef VCOLOR
attribute vec4 color;
#endif
void main() {
  vUv = uUV.xy + uv * uUV.zw; vUvm = uUVm.xy + uv * uUVm.zw; vColor = uColor; vMisc = uMisc; vUva = uUVa.xy + uv * uUVa.zw; vFres = 0.0;
#ifdef VCOLOR
  vColor *= color;
#endif
  #include <skinbase_vertex>
  vec3 transformed = vec3(position);
  #include <skinning_vertex>
  gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
}`;
export const FS = /* glsl */ `
uniform sampler2D uTex; uniform sampler2D uMult; uniform sampler2D uColorTex; uniform sampler2D uErosion; uniform sampler2D uPalette;
uniform float uHasMult; uniform float uHasColorTex; uniform float uHasErosion; uniform float uHasPalette; uniform float uAlphaRef;
uniform vec4 uErosionCh; uniform vec2 uErosionFeather; uniform float uAlphaBlend;
uniform vec4 uPaletteMix; uniform vec3 uPaletteSel; uniform float uPaletteCount;
uniform float uLockAlpha; uniform float uFresnel; uniform vec4 uFresColor; uniform float uColorAtMult;
varying vec2 vUv; varying vec2 vUvm; varying vec4 vColor; varying vec4 vMisc; varying vec2 vUva; varying float vFres;
void main() {
  vec4 c = texture2D(uTex, vUv);
  // vfx/faithful：uvMode 2 = LockAlpha，颜色按滚动后的 UV 取，alpha 按不滚动的 UV 取（LTK meta-wiki uvMode）
  if (uLockAlpha > 0.5) c.a = texture2D(uTex, vUva).a;
  if (uHasMult > 0.5) c *= texture2D(uMult, vUvm);
  if (uHasPalette > 0.5) {
    // paletteTexture：用源色点积 palleteSrcMixColor（无 mix 时用亮度，推断）当 U，(selector.x+0.5)/paletteCount 当 V（V=0 为贴图顶行）取渐变条
    float pu = dot(c, uPaletteMix);
    if (dot(uPaletteMix, uPaletteMix) < 0.0001) pu = dot(c.rgb, vec3(0.299, 0.587, 0.114));
    float pv = (uPaletteSel.x + 0.5) / max(uPaletteCount, 1.0);
    c.rgb = texture2D(uPalette, vec2(pu, pv)).rgb;
  }
  c *= vColor;
  if (uHasColorTex > 0.5) c *= texture2D(uColorTex, uColorAtMult > 0.5 ? vUvm : vec2(vMisc.x, vMisc.y));
  // vfx/faithful：reflectionDefinition 的 fresnel 边缘项：fresnelColor × fresnel × (1-|N·V|) 叠加到颜色（文档只说「朝掠射角叠加 fresnelColor」，线性形式为推断；负值 = 边缘变淡）
  if (uFresnel != 0.0) c = clamp(c + uFresColor * uFresnel * vFres, 0.0, 1.0);
  if (uHasErosion > 0.5) {
    float e = dot(texture2D(uErosion, vUv), uErosionCh);
    c.a *= smoothstep(vMisc.z - uErosionFeather.x, vMisc.z + uErosionFeather.y, e);
  }
  if (c.a <= uAlphaRef) discard;
  if (uAlphaBlend < 0.5) c.rgb *= c.a; // 叠加混合：预乘后 One,One
  gl_FragColor = c;
}`;
/** 扭曲：用法线贴图偏移屏幕采样坐标（屏幕抓取在主渲染之后）。
 *  - 遮罩 = 法线贴图 alpha × 粒子颜色 alpha × 颜色渐变 alpha（推断，见 M5/explosions/distortion/README）：
 *    pinch 贴图中心 alpha=0 处 rgb 是无效值，必须用法线贴图自身 alpha 遮掉；主贴图（Aura_Self）alpha 不乘——
 *    冲击波法线图的偏移环在 r=0.7–1.0，正好是 Aura_Self alpha≈0 的地方，乘上后冲击波整个消失（峡谷防御塔 DistortWave 也是同一组合）。
 *  - 贴图按 D3D 约定（v 向下）制作：r>0.5 → 屏幕 +x，g>0.5 → 屏幕向下；WebGL 屏幕 uv 的 y 向上，所以 g 取反（否则 x 向内收、y 向外扩，两轴相反）。 */
export const DIST_FS = /* glsl */ `
uniform sampler2D uTex; uniform sampler2D uNormal; uniform sampler2D uColorTex; uniform sampler2D uGrab;
uniform float uHasColorTex; uniform float uStrength; uniform vec2 uRes;
varying vec2 vUv; varying vec2 vUvm; varying vec4 vColor; varying vec4 vMisc;
void main() {
  vec4 n = texture2D(uNormal, vUv);
  float m = n.a * vColor.a;
  if (uHasColorTex > 0.5) m *= texture2D(uColorTex, vec2(vMisc.x, vMisc.y)).a;
  if (m < 0.002) discard;
  vec2 off = vec2(n.r - 0.5, 0.5 - n.g) * 2.0 * uStrength * m;
  vec2 suv = gl_FragCoord.xy / uRes + off;
  gl_FragColor = vec4(texture2D(uGrab, suv).rgb, 1.0);
}`;
/** M5 塔攻击：拖尾 / 光束条带。每个顶点 = 中心点 + 切线方向 aDir + 侧向 aSide（带符号的半宽）；宽度方向 = 切线 × 指向相机 */
export const STRIP_VS = /* glsl */ `
attribute vec3 aDir; attribute float aSide; attribute vec4 aColor; attribute vec2 aUv; attribute vec2 aMisc;
varying vec2 vUv; varying vec2 vUvm; varying vec4 vColor; varying vec4 vMisc; varying vec2 vUva; varying float vFres;
void main() {
  vUv = aUv; vUvm = aUv; vColor = aColor; vMisc = vec4(aMisc, 0.0, 0.0); vUva = aUv; vFres = 0.0;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec3 d = normalize(mat3(modelMatrix) * aDir + 1e-6);
  vec3 toCam = normalize(cameraPosition - wp.xyz);
  vec3 side = normalize(cross(d, toCam) + 1e-6);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp.xyz + side * aSide, 1.0);
}`;
