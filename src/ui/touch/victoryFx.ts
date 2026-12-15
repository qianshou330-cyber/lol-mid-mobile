/**
 * gap/wr_ui polish_victory：峡谷手机端「胜利 / 失败」演出（推倒重做，照 Wild Rift victory 参考图 + 官方动态节奏）。
 *   ① 金属盾形牌匾：Canvas2D 离屏 1024×512 一次画好（上下尖峰 / 内凹弧边 / 左右展耳轮廓；外沿亮金高光 → 鎏金斜坡 → 暗青铜沟槽 → 细金内线 → 深古铜磨砂底板 + 对称暗纹雕花）
 *      + 厚重衬线「胜利 / 失败」（思源宋体 Black 子集：深色外描边 + 3D 浮雕厚阴影 + 白金→鎏金→深琥珀立体渐变 + 顶部内高光）
 *   ② 能量羽翼 / 光柱 / 爆发冲击波：一块 THREE.ShaderMaterial（加色、depthWrite false），挂在 UiLayer 同一个场景里（不开第二个 WebGL 上下文），
 *      fbm 噪声扭曲 + 极坐标羽片方向场，左右对称 5 簇羽片从牌匾两侧向外上扬舒展，白青亮核 → 冰青 → 深海蓝；失败 = 暗红 / 绛紫 / 余烬橙破碎光翼
 *   ③ 光尘：THREE.Points（胜利缓慢上升、失败下沉飘散），一次绘制
 *   ④ 时间轴（秒）：0–0.35 中心聚能爆发 + 冲击波；0.25–0.65 牌匾 1.35→1.0 阻尼砸落、落地金青闪光；0.45–1.10 羽翼展开（uOpen 0→1），之后持续翻涌 + 每 3.2s 一次金属扫光 + 光尘；
 *      0.90–1.40「继续」键与底部奖励依次错峰淡入上浮（fadeIn）。
 * 每帧由 UiLayer.pre（wrStyle.onTick）驱动；只在峡谷手机结算 riftEnd.victory 里建，大乱斗 / 桌面 / 局内从不建。
 * 测试钩子（只给截图 / 录屏脚本用，不影响正常游玩）：globalThis.__wrEndFx = { t, seek(秒 | null) }，seek 固定时间轴到某一刻，null 恢复实时。
 */
import * as THREE from 'three';
import { UiNode, type UiLayer, type Rect } from '../ui';
import { onTick } from './wrStyle';
import { WR_SERIF_BLACK } from './wrSerifFont';
import { Victory3DView, V7_HANDOFF } from './victory3d'; // aram3d v7：Blender 3D 牌匾 / 碎晶 / 羽翼（只胜利）

const VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const easeOut3 = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);

// ============================== 能量羽翼 / 光柱 / 冲击波 ==============================
const FX_FS = `
precision highp float;
uniform vec2 uSize; uniform vec2 uC; uniform float uU; uniform float uTime; uniform float uT; uniform float uOpen; uniform float uDefeat; uniform float uAll; uniform float uWing;
varying vec2 vUv;
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y); }
float fbm(vec2 p){ float a = 0.5, s = 0.0; mat2 m = mat2(1.6, 1.2, -1.2, 1.6); for (int i = 0; i < 4; i++){ s += a * vnoise(p); p = m * p; a *= 0.5; } return s; }
// 一根羽片 / 光翎：a / r = 以翼根为原点（x 朝外、y 朝上）的极坐标；phi0 起始角，curl 随半径弯曲，tip 末梢外卷，rmax 长度，w0 根部角宽
// 返回羽片主体亮度；edge 输出两侧细亮边（晶体火焰的锋利轮廓）
float feather(float a, float r, float phi0, float curl, float tip, float rmax, float w0, out float edge){
  float L = rmax * (0.2 + 0.8 * uOpen);
  float x = clamp(r / L, 0.0, 1.0);
  float phi = phi0 + curl * r + tip * x * x * x;
  float w = w0 * (1.0 - 0.8 * x) * (0.7 + 0.6 * smoothstep(0.0, 0.25, x)) + 0.006;
  float d = (a - phi) / w;
  float env = smoothstep(0.0, 0.12, r) * (1.0 - smoothstep(L * 0.55, L, r));
  edge = exp(-pow((abs(d) - 0.85) / 0.16, 2.0)) * env;
  return exp(-d * d * 2.2) * env;
}
vec3 pal(float I, vec3 deep, vec3 mid, vec3 core){ vec3 c = mix(deep, mid, smoothstep(0.08, 0.55, I)); return mix(c, core, smoothstep(0.62, 1.25, I)); }
void main(){
  vec2 ui = vec2(vUv.x, 1.0 - vUv.y) * uSize; // 本块内 UI 坐标（y 向下）
  vec2 p = vec2(ui.x - uC.x, uC.y - ui.y) / uU;  // 以牌匾中心为原点、y 向上，单位 = uU
  float t = uTime;
  vec3 col = vec3(0.0);
  vec3 wDeep = mix(vec3(0.0, 0.06, 0.30), vec3(0.22, 0.01, 0.10), uDefeat);
  vec3 wMid  = mix(vec3(0.10, 0.40, 0.98), vec3(0.78, 0.14, 0.12), uDefeat);
  vec3 wCore = mix(vec3(0.78, 0.92, 1.0), vec3(1.0, 0.62, 0.30), uDefeat);
  vec3 bBlue = mix(vec3(0.08, 0.34, 1.0), vec3(0.55, 0.06, 0.28), uDefeat);
  vec3 bCore = mix(vec3(0.75, 0.95, 1.0), vec3(1.0, 0.55, 0.35), uDefeat);
  // ---------- 羽翼（左右对称）----------
  if (uOpen > 0.001 && uWing > 0.5) { // aram3d v7：胜利页 3D 羽翼替代时 uWing = 0（光柱 / 冲击波 / 闪光仍由这里画）
    // release_full P1-6：原版翼是细线、半透明的卷须翼，横向约 327 px（我们原来约 508）→ 翼坐标横向压 1.55 倍、纵向 1.05 倍，羽片主体减淡、留锋利细亮边
    vec2 pw = vec2(p.x * 1.55, p.y * 1.05);
    vec2 q = vec2(abs(pw.x) - 0.95, pw.y + 0.05);
    float r = length(q);
    vec2 wq = q * 1.7 + vec2(t * 0.2, -t * 0.14);
    float dist = (fbm(wq) - 0.5) * 0.42 * smoothstep(0.1, 1.4, r);
    float a = atan(q.y, q.x + 0.25) + dist;
    float br = 0.0, ed = 0.0, e;
    float sw = 0.045 * sin(t * 1.25);
    br += feather(a, r, 1.40 + sw, -0.14, -0.40, 1.45, 0.11, e) * 0.80; ed += e;
    br += feather(a, r, 1.15 - sw, -0.13, -0.45, 1.95, 0.12, e) * 1.00; ed += e;
    br += feather(a, r, 0.90 + sw * 0.7, -0.11, -0.42, 2.35, 0.12, e) * 1.10; ed += e;
    br += feather(a, r, 0.65 - sw * 0.6, -0.09, -0.36, 2.45, 0.11, e) * 1.0; ed += e;
    br += feather(a, r, 0.40 + sw * 0.5, -0.05, -0.28, 2.10, 0.10, e) * 0.85; ed += e;
    br += feather(a, r, 0.12 - sw * 0.4, 0.0, -0.20, 1.60, 0.09, e) * 0.65; ed += e * 0.8;
    br += feather(a, r, -0.36 + sw * 0.3, 0.14, 0.22, 1.10, 0.08, e) * 0.5; ed += e * 0.7;
    // 羽片内顺着半径往外流的火焰纹理 + 背后整片柔光
    float streak = fbm(vec2(r * 4.6 - t * 1.0, a * 11.0 + t * 0.12));
    float flow = 0.3 + 1.1 * streak;
    float haze = exp(-pow((a - 0.8) / 0.8, 2.0)) * smoothstep(0.0, 0.3, r) * (1.0 - smoothstep(0.6, 2.4 * (0.3 + 0.7 * uOpen), r)) * 0.2;
    // 失败：破碎（裂成块状缺口）
    float shatter = mix(1.0, smoothstep(0.36, 0.6, vnoise(q * 6.0 + vec2(0.0, -t * 0.4))), uDefeat * 0.85);
    float I = (br * flow * 0.4 + ed * 0.85 * (0.55 + 0.7 * streak)) * shatter + haze * 0.5 * (0.6 + 0.6 * streak);
    I *= smoothstep(0.0, 0.25, uOpen) * (0.88 + 0.12 * sin(t * 2.1 + r * 3.0)) * 0.8; // pixel_fix_v5：原版翼更淡更细 → 整体亮度 ×0.8
    col += pal(I, wDeep, wMid, wCore) * I;
  }
  // ---------- 背后竖向能量光柱 + 中心光 ----------
  // aram3d v7 R2（牵手 12-13）：v7（uWing = 0）胜利页去掉牌匾上方的亮蓝火焰光柱 / 背后亮白光环 / 竖直蓝白光柱，只留一团极克制的暗青光晕（官方 24_victory）
  float lg = uWing; // 1 = 旧 2D 胜利页，0 = v7
  float ay = abs(p.y);
  if (lg > 0.5 && abs(p.x) < 1.6 && p.y > -2.4 && p.y < 2.6) {
    float fl = fbm(vec2(p.x * 2.4 + t * 0.25, p.y * 1.5 - t * 1.5));
    float fl2 = fbm(vec2(p.x * 5.0 - t * 0.4, p.y * 3.2 - t * 2.3));
    float up = step(0.0, p.y);
    float xd = p.x + (fl - 0.5) * (0.18 + 0.35 * ay) ;
    float wdt = mix(0.05 + 0.04 * ay, 0.08 + 0.34 * smoothstep(0.0, 0.9, ay) * (1.0 - 0.6 * smoothstep(1.2, 2.4, ay)), up);
    float body = exp(-pow(xd / wdt, 2.0)) * exp(-ay * mix(1.9, 0.85, up)) * (0.35 + 1.25 * fl2) * mix(0.6, 1.0, up);
    float core = exp(-pow(xd / (wdt * 0.22), 2.0)) * exp(-ay * mix(2.6, 1.6, up)) * 0.55;
    float soft = exp(-pow(xd / (wdt * 3.0 + 0.2), 2.0)) * exp(-ay * 1.0) * 0.32;
    float breathe = 0.88 + 0.12 * sin(t * 2.4);
    float Ib = (body * mix(1.6, 2.6, up) + core * mix(1.0, 1.8, up) + soft * 1.4) * breathe * smoothstep(0.05, 0.35, uT);
    col += pal(Ib, bBlue * 0.45, bBlue, bCore) * Ib;
  }
  float r0 = length(p * vec2(0.62, 1.0));
  col += mix(vec3(0.02, 0.10, 0.11), bBlue * 0.42, lg) * exp(-r0 * r0 * mix(0.9, 1.6, lg)) * smoothstep(0.05, 0.5, uT);
  // aram3d v7 R3（官方 24_victory）：牌匾背后上下中心（冠徽 / 底徽处）各一团柔和克制的蓝宝石光晕（火焰状轻微翻涌，没有竖直激光柱）
  if (lg < 0.5) { float fz = fbm(vec2(p.x * 3.0, p.y * 2.2 - t * 0.8)); vec3 sapph = vec3(0.06, 0.30, 0.95);
    float gu = exp(-(pow(p.x / (0.42 + 0.25 * max(p.y - 0.6, 0.0)), 2.0) + pow((p.y - 0.78) / 0.42, 2.0))) * (0.55 + 0.6 * fz);
    float gd = exp(-(pow(p.x / 0.40, 2.0) + pow((p.y + 0.74) / 0.34, 2.0))) * (0.55 + 0.6 * fz);
    col += sapph * (gu * 0.95 + gd * 0.7) * smoothstep(0.05, 0.6, uT) * (0.92 + 0.08 * sin(t * 2.3)); }
  // ---------- 0–0.35s 聚能爆发 + 冲击波 ----------
  float rr = length(p);
  float flash = exp(-pow((uT - 0.16) / 0.11, 2.0));
  col += bCore * exp(-rr * rr * 2.2) * flash * 2.2 * lg;
  float pre = smoothstep(0.0, 0.16, uT) * (1.0 - smoothstep(0.16, 0.3, uT)); // 聚拢：外圈往中心收
  float Rin = mix(1.6, 0.1, smoothstep(0.0, 0.16, uT));
  col += bBlue * exp(-pow((rr - Rin) / 0.18, 2.0)) * pre * 0.9 * lg;
  float k = clamp((uT - 0.12) / 0.7, 0.0, 1.0);
  if (lg > 0.5 && k > 0.0 && k < 1.0) { float R = 0.2 + 3.4 * (1.0 - pow(1.0 - k, 3.0)); float ring = exp(-pow((rr - R) / (0.16 + 0.34 * k), 2.0)) * pow(1.0 - k, 2.0);
    col += mix(bCore, bBlue, k) * ring * 1.0; }
  // ---------- 0.40s 牌匾落地：金青柔光一闪（柔和光团向外化开，不画任何环线）----------
  float k2 = clamp((uT - 0.36) / 0.45, 0.0, 1.0);
  if (lg > 0.5 && k2 > 0.0 && k2 < 1.0) { float e2 = length(p * vec2(0.7, 1.25)); vec3 gc = mix(vec3(1.0, 0.86, 0.5), bCore, 0.45);
    float sp = 0.7 + 1.3 * (1.0 - pow(1.0 - k2, 2.0));
    col += gc * exp(-pow(e2 / sp, 2.0) * 2.0) * pow(1.0 - k2, 2.2) * 1.1; }
  // pixel_fix_v3 P1-14：原版牌匾后方有一道竖直蓝白光柱，从画面顶贯穿到底（细芯 + 蓝色外晕，竖向几乎不衰减）
  { float bx = p.x + (fbm(vec2(p.y * 1.2 - t * 0.9, t * 0.3)) - 0.5) * 0.05; float yfade = p.y > 0.0 ? smoothstep(1.9, 0.35, p.y) : smoothstep(0.75, 0.1, -p.y); /* full_playtest_v4：原版光柱只在牌匾上下一段、细且暗 */
    float bcore = exp(-pow(bx / 0.018, 2.0)); float bglow = exp(-pow(bx / 0.085, 2.0)); float bhalo = exp(-pow(bx / 0.26, 2.0));
    float Iv = (bcore * 0.8 + bglow * 0.38 + bhalo * 0.12) * yfade * smoothstep(0.1, 0.5, uT) * (0.9 + 0.1 * sin(t * 2.0));
    col += mix(bBlue, bCore, smoothstep(0.4, 1.4, Iv)) * Iv * lg; }
  col *= uAll;
  col = 1.0 - exp(-col * 1.15); // 柔和压高光，叠加不过曝
  if (max(col.r, max(col.g, col.b)) < 0.003) discard;
  gl_FragColor = vec4(col, 1.0);
}`;

// ============================== 光尘 ==============================
const DUST_VS = `attribute vec4 aSeed; uniform float uTime; uniform vec2 uC; uniform float uU; uniform float uScale; uniform float uDefeat; uniform float uAmt; varying float vA; varying float vTw;
void main(){
  float sp = 0.35 + aSeed.z * 0.65; float ph = fract(aSeed.y + uTime * sp * 0.085);
  float x = (aSeed.x * 2.0 - 1.0) * 3.4 * (0.35 + 0.65 * abs(aSeed.x * 2.0 - 1.0)) + sin(uTime * (0.5 + aSeed.w) + aSeed.w * 30.0) * 0.08;
  float y = mix(-1.7 + ph * 3.9, 1.9 - ph * 3.9, uDefeat);
  vA = smoothstep(0.0, 0.15, ph) * (1.0 - smoothstep(0.7, 1.0, ph)) * uAmt;
  vTw = 0.5 + 0.5 * sin(uTime * (2.2 + aSeed.w * 3.0) + aSeed.x * 40.0);
  vec2 ui = vec2(uC.x + x * uU, uC.y - y * uU);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(ui.x, -ui.y, 0.0, 1.0);
  gl_PointSize = uScale * (1.6 + aSeed.z * aSeed.z * 4.6);
}`;
const DUST_FS = `uniform vec3 uC1; uniform vec3 uC2; varying float vA; varying float vTw;
void main(){ vec2 q = gl_PointCoord - 0.5; float r = length(q) * 2.0; float core = exp(-r * r * 10.0); float halo = exp(-r * r * 2.6) * 0.4; float a = (core + halo) * vA * (0.35 + 0.65 * vTw); if (a < 0.004) discard; gl_FragColor = vec4(mix(uC2, uC1, core) * a, 1.0); }`;

// ============================== 牌匾扫光 / 落地闪光 ==============================
const SHEEN_FS = `uniform sampler2D map; uniform float uPh; uniform float uFlash; uniform float uDefeat; varying vec2 vUv;
void main(){ vec4 t = texture2D(map, vUv); float lum = dot(t.rgb, vec3(0.3, 0.55, 0.15));
  float x = vUv.x + (1.0 - vUv.y) * 0.32; float pos = -0.25 + uPh * 1.6;
  float band = exp(-pow((x - pos) / 0.045, 2.0)) + 0.45 * exp(-pow((x - pos + 0.085) / 0.014, 2.0));
  float m = pow(clamp(lum * 1.25, 0.0, 1.0), 1.7);
  vec3 sc = mix(vec3(1.0, 0.95, 0.82), vec3(1.0, 0.82, 0.78), uDefeat);
  vec3 c = sc * band * m * 1.15 * step(0.001, uPh) * step(uPh, 0.999) + mix(vec3(1.0, 0.93, 0.75), vec3(0.85, 0.97, 1.0), 0.35) * uFlash * (0.25 + m);
  float a = t.a * max(c.r, max(c.g, c.b)); if (a < 0.003) discard; gl_FragColor = vec4(c * t.a, 1.0); }`;

// ============================== 牌匾离屏绘制 ==============================
const TW = 1024, TH = 512, MX = 512;
let SERIF: Promise<string> | null = null;
export function serifFace(): Promise<string> { // polish3：结算总结页牌匾复用
  if (!SERIF) SERIF = new FontFace('wr_serif_black', `url(${WR_SERIF_BLACK})`, { weight: '900' }).load().then(ff => { (document as any).fonts.add(ff); return 'wr_serif_black'; }).catch(() => '');
  return SERIF;
}
/** 右半轮廓（x 相对中线）→ 左右镜像成闭合路径 */
type Seg = ['L', number, number] | ['Q', number, number, number, number] | ['C', number, number, number, number, number, number];
const PLATE: { start: [number, number]; segs: Seg[] } = {
  start: [0, 142],
  segs: [['L', 252, 142], ['Q', 300, 142, 322, 116], ['L', 340, 104], ['C', 374, 150, 414, 196, 408, 258], ['C', 402, 316, 382, 350, 362, 380], ['Q', 286, 360, 162, 378], ['L', 54, 400], ['L', 0, 454]],
};
function mirrorPath(ctx: CanvasRenderingContext2D, sh: { start: [number, number]; segs: Seg[] }, s = 1, cy = 280) {
  const X = (x: number) => MX + x * s, Y = (y: number) => cy + (y - cy) * s;
  ctx.beginPath(); ctx.moveTo(X(sh.start[0]), Y(sh.start[1]));
  for (const g of sh.segs) { if (g[0] === 'L') ctx.lineTo(X(g[1]), Y(g[2])); else if (g[0] === 'Q') ctx.quadraticCurveTo(X(g[1]), Y(g[2]), X(g[3]), Y(g[4])); else ctx.bezierCurveTo(X(g[1]), Y(g[2]), X(g[3]), Y(g[4]), X(g[5]), Y(g[6])); }
  // 左半：倒序镜像
  const pts: [number, number][] = [sh.start]; for (const g of sh.segs) pts.push([g[g.length - 2] as number, g[g.length - 1] as number]);
  for (let i = sh.segs.length - 1; i >= 0; i--) {
    const g = sh.segs[i], to = pts[i];
    if (g[0] === 'L') ctx.lineTo(X(-to[0]), Y(to[1]));
    else if (g[0] === 'Q') ctx.quadraticCurveTo(X(-g[1]), Y(g[2]), X(-to[0]), Y(to[1]));
    else ctx.bezierCurveTo(X(-g[3]), Y(g[4]), X(-g[1]), Y(g[2]), X(-to[0]), Y(to[1]));
  }
  ctx.closePath();
}
function poly(ctx: CanvasRenderingContext2D, pts: number[][], mirror = false) { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(MX + (mirror ? -x : x), y) : ctx.moveTo(MX + (mirror ? -x : x), y))); ctx.closePath(); }
function lg(ctx: CanvasRenderingContext2D, y0: number, y1: number, stops: [number, string][], x0 = MX, x1 = MX) { const g = ctx.createLinearGradient(x0, y0, x1, y1); for (const [k, c] of stops) g.addColorStop(k, c); return g; }

interface Pal { hi: string; rim: [number, string][]; slope: [number, string][]; groove: string; line: string; field: [string, string, string]; vign: string; crown: [string, string, string]; blade: [number, string][]; txt: [number, string][]; txtOut: string; txtExt: [string, string]; carve: [string, string] }
const WIN: Pal = {
  hi: 'rgba(255,248,220,0.95)',
  rim: [[0, '#fff3c4'], [0.3, '#f0cf82'], [0.55, '#c8963e'], [0.8, '#8a5f22'], [1, '#d9ad5c']],
  slope: [[0, '#b8893c'], [0.35, '#e7c47a'], [0.6, '#9c6c28'], [1, '#5a3a12']],
  groove: '#1e1408', line: '#d8b56a',
  field: ['#5b4625', '#3b2d17', '#1c160d'], vign: 'rgba(4,12,18,0.55)',
  crown: ['#fff0c0', '#d6aa58', '#7a5220'],
  blade: [[0, '#d6f2f2'], [0.4, '#78b4be'], [1, '#24464f']],
  txt: [[0, '#fffdf0'], [0.22, '#fff0b8'], [0.45, '#f0c86a'], [0.56, '#b77a22'], [0.72, '#d49a3e'], [1, '#ffe7a0']],
  txtOut: '#1d1105', txtExt: ['#6a4512', '#2a1805'],
  carve: ['rgba(0,0,0,0.42)', 'rgba(255,214,140,0.16)'],
};
const LOSE: Pal = {
  hi: 'rgba(235,235,240,0.9)',
  rim: [[0, '#e9e6e8'], [0.3, '#b9b2b6'], [0.55, '#7d6f74'], [0.8, '#4a3a3f'], [1, '#9a8b8f']],
  slope: [[0, '#6e5a5e'], [0.35, '#a99599'], [0.6, '#5a3a40'], [1, '#2a1418']],
  groove: '#120606', line: '#b0565a',
  field: ['#3c1c1e', '#24100f', '#0e0708'], vign: 'rgba(10,2,6,0.6)',
  crown: ['#e6e0e2', '#8e7e82', '#3e2a2e'],
  blade: [[0, '#f2e6e6'], [0.45, '#b47a7e'], [1, '#4a1e24']],
  txt: [[0, '#ffffff'], [0.25, '#e9e1e1'], [0.45, '#c9a7a2'], [0.56, '#8a2e2a'], [0.72, '#b2504a'], [1, '#f0c4b4']],
  txtOut: '#140405', txtExt: ['#4a1414', '#1a0505'],
  carve: ['rgba(0,0,0,0.45)', 'rgba(255,170,160,0.12)'],
};
/** 牌匾 + 大字画到 1024×512 画布（牌匾中心 (512, 280)）。fam = 已加载的衬线字体族名（空串 = 退回系统宋体栈） */
export function drawPlaque(win: boolean, fam: string, textOnly = false): HTMLCanvasElement { // textOnly：aram3d v7 只画「胜利」字（牌匾本体是 3D 模型）
  const P = win ? WIN : LOSE;
  const cv = document.createElement('canvas'); cv.width = TW; cv.height = TH; const ctx = cv.getContext('2d')!;
  if (!textOnly) {
  // 投影（整块牌匾的柔和暗影）
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.75)'; ctx.shadowBlur = 28; ctx.shadowOffsetY = 10; mirrorPath(ctx, PLATE); ctx.fillStyle = '#000'; ctx.fill(); ctx.restore();
  // 下方两侧银青刃片（在牌匾后）
  for (const m of [false, true]) {
    poly(ctx, [[70, 372], [124, 448], [136, 450], [180, 368]], m); ctx.fillStyle = lg(ctx, 372, 474, P.blade); ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(20,30,34,0.9)'; ctx.stroke();
    poly(ctx, [[90, 378], [128, 438], [134, 438], [140, 378]], m); ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fill();
  }
  // 上方两侧尖刺 + 中央冠峰（在牌匾后）
  for (const m of [false, true]) {
    poly(ctx, [[156, 150], [206, 84], [236, 68], [254, 150]], m); ctx.fillStyle = lg(ctx, 62, 150, [[0, P.crown[0]], [0.5, P.crown[1]], [1, P.crown[2]]]); ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = P.groove; ctx.stroke();
    poly(ctx, [[180, 146], [214, 92], [230, 80], [222, 146]], m); ctx.fillStyle = 'rgba(255,250,230,0.28)'; ctx.fill();
  }
  poly(ctx, [[-150, 150], [-96, 96], [-34, 70], [0, 40], [34, 70], [96, 96], [150, 150]]);
  ctx.fillStyle = lg(ctx, 40, 150, [[0, P.crown[0]], [0.45, P.crown[1]], [1, P.crown[2]]]); ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = P.groove; ctx.stroke();
  // 冠峰刻面：左亮右暗 + 中脊
  poly(ctx, [[0, 46], [-30, 74], [-88, 100], [-130, 146], [0, 146]]); ctx.fillStyle = 'rgba(255,252,235,0.22)'; ctx.fill();
  poly(ctx, [[0, 46], [30, 74], [88, 100], [130, 146], [0, 146]]); ctx.fillStyle = 'rgba(30,18,4,0.28)'; ctx.fill();
  ctx.beginPath(); ctx.moveTo(MX, 46); ctx.lineTo(MX, 146); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,245,210,0.55)'; ctx.stroke();
  poly(ctx, [[-70, 146], [-40, 108], [0, 92], [40, 108], [70, 146]]); ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(40,24,6,0.6)'; ctx.stroke();
  // ---- 牌匾本体：底板 ----
  mirrorPath(ctx, PLATE);
  const fg = ctx.createRadialGradient(MX, 262, 20, MX, 270, 420); fg.addColorStop(0, P.field[0]); fg.addColorStop(0.55, P.field[1]); fg.addColorStop(1, P.field[2]); ctx.fillStyle = fg; ctx.fill();
  ctx.save(); mirrorPath(ctx, PLATE); ctx.clip();
  // 磨砂噪点（固定种子）
  let s = 9; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2600; i++) { const x = MX - 420 + rnd() * 840, y = 100 + rnd() * 360; ctx.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.10)' : 'rgba(255,230,180,0.05)'; ctx.fillRect(x, y, 2, 2); }
  // 边缘青黑暗角
  const vg = ctx.createRadialGradient(MX, 270, 140, MX, 270, 440); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, P.vign); ctx.fillStyle = vg; ctx.fillRect(0, 0, TW, TH);
  // 对称暗纹雕花（内凹：上暗下亮两道）
  const carve = (draw: () => void) => { for (const [dy, c] of [[-1.6, P.carve[0]], [1.6, P.carve[1]]] as [number, string][]) { ctx.save(); ctx.translate(0, dy); ctx.strokeStyle = c; draw(); ctx.restore(); } };
  carve(() => {
    ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(MX, 272, 62, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(MX, 272, 128, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 3; for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + (i * Math.PI) / 2; ctx.beginPath(); ctx.arc(MX + Math.cos(a) * 160, 272 + Math.sin(a) * 160, 44, 0, Math.PI * 2); ctx.stroke(); }
    ctx.lineWidth = 3; for (const m of [-1, 1]) { ctx.beginPath(); ctx.moveTo(MX + m * 210, 170); ctx.bezierCurveTo(MX + m * 300, 210, MX + m * 300, 330, MX + m * 210, 370); ctx.stroke(); ctx.beginPath(); ctx.moveTo(MX + m * 250, 190); ctx.bezierCurveTo(MX + m * 330, 230, MX + m * 330, 320, MX + m * 250, 352); ctx.stroke(); }
  });
  if (!win) { // 失败：黑铁裂纹
    ctx.lineCap = 'round';
    for (let c = 0; c < 7; c++) { let x = MX - 360 + rnd() * 720, y = 130 + rnd() * 260; const dir = rnd() * Math.PI * 2;
      for (const [dy, col] of [[-1, 'rgba(0,0,0,0.6)'], [1.2, 'rgba(255,120,100,0.18)']] as [number, string][]) { let xx = x, yy = y; let d = dir; ctx.beginPath(); ctx.moveTo(xx, yy + dy); for (let k = 0; k < 6; k++) { d += (rnd() - 0.5) * 1.2; xx += Math.cos(d) * 22; yy += Math.sin(d) * 22; ctx.lineTo(xx, yy + dy); } ctx.lineWidth = dy < 0 ? 2.4 : 1.2; ctx.strokeStyle = col; ctx.stroke(); }
      x += 0; }
  }
  // ---- 多层斜切金属倒角（从宽到窄描边，clip 在轮廓内 → 每层是内侧的一条带）----
  ctx.lineJoin = 'round';
  const band = (w: number, st: string | CanvasGradient) => { mirrorPath(ctx, PLATE); ctx.lineWidth = w * 2; ctx.strokeStyle = st; ctx.stroke(); };
  band(32, P.line);                                   // 29–32 细金内线
  band(29, P.groove);                                  // 22–29 暗青铜沟槽
  band(22, lg(ctx, 104, 454, P.slope));                // 10–22 鎏金斜坡（上亮下暗）
  band(10, lg(ctx, 104, 454, P.rim));                  // 3–10 外沿亮金
  band(3, P.hi);                                       // 0–3 镜面高光
  // 斜坡左上受光、右下背光
  ctx.globalCompositeOperation = 'source-atop';
  const lit = ctx.createLinearGradient(MX - 420, 100, MX + 420, 460); lit.addColorStop(0, 'rgba(255,250,225,0.22)'); lit.addColorStop(0.5, 'rgba(0,0,0,0)'); lit.addColorStop(1, 'rgba(0,0,0,0.28)');
  ctx.fillStyle = lit; ctx.fillRect(0, 0, TW, TH); ctx.globalCompositeOperation = 'source-over';
  ctx.restore();
  // 外轮廓最外一圈暗线（让金边在亮背景上也立得住）
  mirrorPath(ctx, PLATE); ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(28,16,4,0.85)'; ctx.stroke();
  // 两侧展耳的尖角高光点
  for (const m of [-1, 1]) { const g = ctx.createRadialGradient(MX + m * 340, 106, 0, MX + m * 340, 106, 22); g.addColorStop(0, 'rgba(255,250,230,0.9)'); g.addColorStop(1, 'rgba(255,250,230,0)'); ctx.fillStyle = g; ctx.fillRect(MX + m * 340 - 24, 82, 48, 48); }
  }
  // ---- 大字 ----
  const str = win ? '胜利' : '失败';
  const fs = 160, ls = 20; const fontStack = `${fam ? `"${fam}", ` : ''}"Noto Serif CJK SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", serif`;
  ctx.font = `900 ${fs}px ${fontStack}`; (ctx as any).letterSpacing = `${ls}px`; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  const m = ctx.measureText(str); const tw = m.width - ls; const asc = m.actualBoundingBoxAscent || fs * 0.82, desc = m.actualBoundingBoxDescent || fs * 0.1;
  const tx = MX - tw / 2, ty = 268 + (asc - desc) / 2;
  const T = (fn: (x: number, y: number) => void, dx = 0, dy = 0) => fn(tx + dx, ty + dy);
  // 外阴影
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.85)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 8; ctx.fillStyle = P.txtOut; T((x, y) => ctx.fillText(str, x, y), 0, 6); ctx.restore();
  // 3D 浮雕厚度（向下挤出 7 层，由琥珀到深棕）
  for (let i = 7; i >= 1; i--) { const c = i > 3 ? P.txtExt[1] : P.txtExt[0]; ctx.lineJoin = 'round'; ctx.lineWidth = 10; ctx.strokeStyle = P.txtOut; T((x, y) => ctx.strokeText(str, x, y), 0, i); ctx.fillStyle = c; T((x, y) => ctx.fillText(str, x, y), 0, i); }
  // 粗描边：深棕外轮廓 + 暗金倒角线
  ctx.lineJoin = 'round'; ctx.lineWidth = 12; ctx.strokeStyle = P.txtOut; T((x, y) => ctx.strokeText(str, x, y));
  ctx.lineWidth = 5; ctx.strokeStyle = win ? '#8a5a1a' : '#5a2a2a'; T((x, y) => ctx.strokeText(str, x, y));
  // 立体金属渐变
  ctx.fillStyle = lg(ctx, ty - asc, ty + desc, P.txt); T((x, y) => ctx.fillText(str, x, y));
  // 顶部内高光 + 下沿内投影（只落在字形上）
  const cg = document.createElement('canvas'); cg.width = TW; cg.height = TH; const c2 = cg.getContext('2d')!;
  c2.font = ctx.font; (c2 as any).letterSpacing = `${ls}px`; c2.textBaseline = 'alphabetic'; c2.fillStyle = '#fff'; c2.fillText(str, tx, ty);
  c2.globalCompositeOperation = 'source-in';
  const hg = c2.createLinearGradient(0, ty - asc, 0, ty + desc); hg.addColorStop(0, 'rgba(255,255,255,0.75)'); hg.addColorStop(0.2, 'rgba(255,255,255,0.0)'); hg.addColorStop(0.78, 'rgba(0,0,0,0)'); hg.addColorStop(1, 'rgba(40,20,0,0.45)');
  c2.fillStyle = hg; c2.fillRect(0, 0, TW, TH);
  ctx.drawImage(cg, 0, -1.5);
  return cv;
}

// ============================== 渐入组（按钮 / 奖励） ==============================
const BASE_OP = new WeakMap<object, number>();
/** 把一组 UI 节点按 k（0→1）淡入并上浮 rise 像素：MeshBasicMaterial.opacity / ShaderMaterial uAlpha、uOp / troika Text fillOpacity */
export function fadeGroup(g: THREE.Object3D, k: number, rise: number) {
  g.position.y = -rise * (1 - k);
  g.traverse((o: any) => {
    if (o.isMesh && 'fillOpacity' in o) { o.fillOpacity = k; if ('outlineOpacity' in o) o.outlineOpacity = k; return; }
    const m = o.material as any; if (!m) return; const mats = Array.isArray(m) ? m : [m];
    for (const mt of mats) {
      const u = mt.uniforms; const key = u?.uAlpha ?? u?.uOp ?? mt;
      if (!BASE_OP.has(key)) BASE_OP.set(key, u?.uAlpha ? u.uAlpha.value : u?.uOp ? u.uOp.value : mt.opacity ?? 1);
      const b = BASE_OP.get(key)!; if (u?.uAlpha) u.uAlpha.value = b * k; else if (u?.uOp) u.uOp.value = b * k; else mt.opacity = b * k;
    }
  });
  g.visible = k > 0.001;
}

// ============================== 演出节点 ==============================
export interface VictoryFxOpts { win: boolean; cx: number; cy: number; unit: number; plateW: number; full: Rect; z?: number; /** aram3d v7：Blender 3D 牌匾 + 羽翼（胜利） */ v7?: boolean }
export class VictoryFx extends UiNode {
  t = 0; fixed: number | null = null; fades: { g: THREE.Object3D; t0: number; d: number; rise: number }[] = [];
  /** r3 victoryfx：节点已销毁（gone 已跑）。serifFace 的 promise 之后才 resolve 时不再挂纹理，直接释放新纹理 */
  private goneFx = false;
  /** r3 victoryfx：v7 暗角材质（原来是构造函数局部变量 vm，销毁时拿不到） */
  vm: THREE.ShaderMaterial | null = null;
  private hookFx: object = {};
  fx: THREE.Mesh; fxMat: THREE.ShaderMaterial; badge = new THREE.Group(); plate: THREE.Mesh; plateMat: THREE.MeshBasicMaterial; sheenMat: THREE.ShaderMaterial; dust: THREE.Points; dustMat: THREE.ShaderMaterial;
  constructor(ui: UiLayer, public o: VictoryFxOpts) {
    super(ui);
    const z = o.z ?? 3, F = o.full, def = o.win ? 0 : 1;
    // ① 能量层（铺满整块画布）
    this.fxMat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FX_FS, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uSize: { value: new THREE.Vector2(F.w, F.h) }, uC: { value: new THREE.Vector2(o.cx - F.x, o.cy - F.y) }, uU: { value: o.unit }, uTime: { value: 0 }, uT: { value: 0 }, uOpen: { value: 0 }, uDefeat: { value: def }, uAll: { value: 1 }, uWing: { value: o.v7 ? 0 : 1 } } });
    this.fx = new THREE.Mesh(ui.unitPlane, this.fxMat); this.fx.renderOrder = z; this.fx.frustumCulled = false;
    this.fx.position.set(F.x + F.w / 2, -(F.y + F.h / 2), 0); this.fx.scale.set(F.w, F.h, 1); this.obj.add(this.fx);
    // aram3d v7：3D 牌匾 / 碎晶 / 羽翼（同一时间轴：结束演出里 T 走到 V7_HANDOFF，这里从 V7_HANDOFF 接着走）；画在能量层之上、「胜利」字之下
    if (o.v7) {
      // R3：电影感暗角（官方 24_victory 背景更暗、四周更深）——普通混合的黑色径向遮罩，垫在能量层下面
      const vm = this.vm = new THREE.ShaderMaterial({ vertexShader: VS, transparent: true, depthTest: false, depthWrite: false, uniforms: { uSize: this.fxMat.uniforms.uSize, uC: this.fxMat.uniforms.uC, uT: this.fxMat.uniforms.uT },
        fragmentShader: 'uniform vec2 uSize; uniform vec2 uC; uniform float uT; varying vec2 vUv;\nvoid main(){ vec2 ui = vec2(vUv.x, 1.0 - vUv.y) * uSize; vec2 q = (ui - uC) / uSize.y; float r = length(q * vec2(0.8, 1.15));\n  float a = (0.22 + 0.55 * smoothstep(0.25, 0.95, r)) * smoothstep(0.0, 0.5, uT); gl_FragColor = vec4(0.0, 0.01, 0.02, a); }' });
      const vmesh = new THREE.Mesh(ui.unitPlane, vm); vmesh.renderOrder = z - 1; vmesh.frustumCulled = false; vmesh.position.copy(this.fx.position); vmesh.scale.copy(this.fx.scale); this.obj.add(vmesh);
      new Victory3DView(ui, F, o.cx, o.cy, o.unit, () => V7_HANDOFF + this.t, z + 1);
    }
    // ② 光尘
    const n = 64, g = new THREE.BufferGeometry(), seed = new Float32Array(n * 4); let s = o.win ? 11 : 23; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < n * 4; i++) seed[i] = rnd();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    this.dustMat = new THREE.ShaderMaterial({ vertexShader: DUST_VS, fragmentShader: DUST_FS, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uC: { value: new THREE.Vector2(o.cx, o.cy) }, uU: { value: o.unit }, uScale: { value: 2 }, uDefeat: { value: def }, uAmt: { value: 0 },
        uC1: { value: new THREE.Color(o.win ? 0xf4fdff : 0xffd2a0) }, uC2: { value: new THREE.Color(o.win ? 0x3fbfff : 0xd83a2a) } } });
    this.dust = new THREE.Points(g, this.dustMat); this.dust.frustumCulled = false; this.dust.renderOrder = z + 6; this.obj.add(this.dust);
    // ③ 牌匾（1024×512 画布 → plateW 宽；组的原点 = 牌匾中心，缩放从中心砸落）
    const pw = o.plateW, ph = pw / 2; this.badge.position.set(o.cx, -o.cy, 0); this.obj.add(this.badge);
    this.plateMat = new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, opacity: 0 });
    this.plate = new THREE.Mesh(ui.unitPlane, this.plateMat); this.plate.renderOrder = z + 3; this.plate.scale.set(pw, ph, 1); this.plate.position.set(0, (280 - 256) / 512 * ph, 0); this.plate.visible = false; this.badge.add(this.plate);
    this.sheenMat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: SHEEN_FS, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { map: { value: null }, uPh: { value: 0 }, uFlash: { value: 0 }, uDefeat: { value: def } } });
    const sheen = new THREE.Mesh(ui.unitPlane, this.sheenMat); sheen.renderOrder = z + 4; sheen.scale.copy(this.plate.scale); sheen.position.copy(this.plate.position); sheen.visible = false; this.badge.add(sheen);
    ui.pending++;
    void serifFace().then(fam => {
      const cv = drawPlaque(o.win, fam, !!o.v7); const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.NoColorSpace; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.anisotropy = 4;
      if (this.goneFx) { tex.dispose(); tex.image = null; return; } // r3 victoryfx：字体晚到、节点已销毁 → 不挂纹理，直接释放（否则这张 1024×512 画布没人释放）
      this.plateMat.map = tex; this.plateMat.needsUpdate = true; this.sheenMat.uniforms.map.value = tex; this.plate.visible = true; sheen.visible = true;
    }).finally(() => ui.pending--);
    // 测试钩子
    const hook = { seek: (v: number | null) => { this.fixed = v; } } as { t: number; seek: (v: number | null) => void }; Object.defineProperty(hook, 't', { get: () => this.t, enumerable: true }); (globalThis as any).__wrEndFx = hook;
    this.hookFx = hook;
    this.apply(0);
    onTick(ui, this.obj, (dt, _t, r) => { this.t = this.fixed ?? this.t + dt; this.dustMat.uniforms.uScale.value = r.getPixelRatio() * (ui.frame?.s ?? 1); this.apply(this.t); }, false,
      () => this.releaseFx(hook));
  }
  /** r3 victoryfx：节点脱离界面（页面重建 / 切页 / 回大厅）时释放本节点建的全部 GPU 资源。
   *  原来只 dispose 了 plateMat.map 和 dust.geometry；fxMat / vm / dustMat / sheenMat / plateMat 没 dispose，three 的 WebGLShaderCache.materialCache 以材质为强键，
   *  材质 → sheenMat.uniforms.map → 1024×512 画布纹理 一直被引用，每建一次 VictoryFx 留一张画布。 */
  private releaseFx(hook: object) {
    if (this.goneFx) return; this.goneFx = true;
    if ((globalThis as any).__wrEndFx === hook) delete (globalThis as any).__wrEndFx;
    const tex = this.plateMat.map as THREE.Texture | null; // plateMat.map 与 sheenMat.uniforms.map 是同一张纹理，只 dispose 一次
    tex?.dispose(); if (tex) tex.image = null;
    this.plateMat.map = null; this.sheenMat.uniforms.map.value = null;
    this.dust.geometry.dispose();
    this.fxMat.dispose(); this.vm?.dispose(); this.dustMat.dispose(); this.sheenMat.dispose(); this.plateMat.dispose();
  }
  /** Screen.clear() 也会调到：与 gone 走同一套释放（goneFx 保证只释放一次） */
  override dispose() { this.releaseFx(this.hookFx); }
  /** 按钮 / 奖励等节点：t0 秒开始，d 秒内淡入 + 上浮 rise 像素 */
  fadeIn(g: THREE.Object3D, t0: number, d = 0.3, rise = 6) { this.fades.push({ g, t0, d, rise }); fadeGroup(g, 0, rise); }
  apply(t: number) {
    const u = this.fxMat.uniforms; u.uTime.value = t; u.uT.value = t;
    u.uOpen.value = easeOut3((t - 0.45) / 0.65);
    // 牌匾：0.25–0.65 从 1.35 阻尼砸落到 1.0（轻微压过头再回弹定格）
    const k = clamp01((t - 0.25) / 0.4); const sc = t < 0.25 ? 1.35 : 1 + 0.35 * Math.exp(-5 * k) * Math.cos(k * Math.PI * 1.6) * (1 - clamp01((t - 0.65) / 0.3));
    if (this.o.v7) { this.badge.scale.set(1, 1, 1); this.plateMat.opacity = easeOut3((t - 0.12) / 0.4); } // aram3d v7：3D 牌匾已就位（碎晶拼合 + 金框甩入在结束演出里完成），闪光后「胜利」字浮现
    else { this.badge.scale.set(sc, sc, 1); this.plateMat.opacity = clamp01((t - 0.25) / 0.12); }
    this.sheenMat.uniforms.uFlash.value = Math.exp(-Math.pow((t - 0.4) / 0.07, 2)) * 0.9;
    // 金属扫光：1.1s 起每 3.2s 扫一次（一次 1.0s）
    const sp = t < 1.1 ? 0 : ((t - 1.1) % 3.2) / 1.0; this.sheenMat.uniforms.uPh.value = sp < 1 ? sp : 0;
    this.dustMat.uniforms.uTime.value = t + 4; this.dustMat.uniforms.uAmt.value = clamp01((t - 0.45) / 0.8);
    for (const f of this.fades) fadeGroup(f.g, easeOut3((t - f.t0) / f.d), f.rise);
  }
}
