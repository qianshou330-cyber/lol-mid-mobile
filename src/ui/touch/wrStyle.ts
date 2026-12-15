/**
 * gap/wr_ui polish1「去网页感 · 客户端质感精修」：峡谷手机端前台 / 结算共用的海克斯游戏控件绘制模块（UiLayer 版，全部程序生成，不加任何图片素材）。
 *   HexPanel   斜切角（chamfer）+ 双层金属渐变边框（金色外框高光 / 暗角 + 暗槽 + 青色内线）+ 顶部 1px 镜面高光 + 内阴影 + 微噪点 / 斜纹暗蓝金属底板 + 可选外辉 / 流光
 *   MetalText  鎏金 / 白金线性渐变大字 + 暗描边 + 柔和暗投影（Canvas2D 按设备像素画成纹理，本地字体 FontFace，不走外网）
 *   EnergyRing 海克斯能量环（多层同心环 + 旋转刻度 / 弧段 + 彗星扫光 + 径向光晕，着色器，加色混合）
 *   Dust       漂浮光尘（THREE.Points，顶点着色器里按时间上升 / 摆动，一次绘制）
 *   SheenIcon  贴图按自身 alpha 遮罩扫过的金属反光带（牌匾 / 徽章）
 *   glow()     径向光晕 / 光翼贴图（SVG，加色混合）
 *   solidIcon  把 64×64 金色线框 SVG 图标升级成「暗金实心底 + 渐变金属描边 + 顶部高光 + 投影」的立体图标
 * 只被峡谷手机端页面调用（frontWR*.ts / riftEnd.ts）；大乱斗前台 / 桌面 / 局内一律不建这些节点，UiLayer.pre 为空，像素不变。
 */
import * as THREE from 'three';
import { cloneShared } from '../../render/texClone';
import { UiNode, Panel, shown, FONT_TITLE, type UiLayer, type Rect } from '../ui';

export const FONT_FZ = '/riot/fonts/fzdhtk.ttf';

// ============================== 海克斯 Design Tokens ==============================
/**
 * 24 页共用的一套设计变量（polish1 规范 ①）。UiLayer 是 WebGL 画的，没有 CSS 变量，这里就是 `--hex-*` 的等价物：
 * 所有 HexPanel 款式、金属字配色、光效颜色、动效曲线都从这里取，改一处全站跟着变。
 */
export const HEX_TOKENS = {
  /** 深蓝黑底色（底板上 / 下渐变、页面底） */
  bgTop: 0x1b2b3f, bgBot: 0x0a121d, bgDeep: 0x010a13, bgGlassTop: 0x1a2a3d, bgGlassBot: 0x08101a,
  /** 磨砂暗金金属边：高光 / 中间 / 暗角 */
  goldHi: 0xf2d899, goldMid: 0xc8aa6e, goldLo: 0x4e3a18, goldDim: 0x9c8452,
  /** 海克斯青蓝微光：内线 / 外辉 / 主按钮底 */
  cyanLine: 0x2a7f9c, cyanGlow: 0x34c2ff, cyanHi: 0xa8f0ff, cyanBtnTop: 0x2f9bd2, cyanBtnBot: 0x0b3a66,
  /** 描边厚度红线（UI px）：外框 ≥ 1.5、内线 1.5（iPhone 3x 屏斜边不锯齿 / 不漏缝） */
  borderMin: 1.5, borderMax: 2.6, innerLine: 1.5,
  /** 动效时长（秒）：切页 320ms，页眉金线展开 400ms，背景交叉淡入 350ms */
  pageIn: 0.32, lineIn: 0.4, bgFade: 0.35, pageShift: 12,
};
/** --hex-ease-out：统一阻尼曲线（同 cubic-bezier(0.22, 1, 0.36, 1) 的观感：快出慢停，无回弹） */
export const hexEaseOut = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 4);

// ============================== 每帧推进 ==============================
type TickFn = (dt: number, t: number, r: THREE.WebGLRenderer) => void;
interface TickEnt { obj: THREE.Object3D; fn: TickFn; always?: boolean; gone?: () => void }
/** video_pixel_1to1_v6：录屏 ?capture 逐帧步进时，界面动效按虚拟时间走（gameApp step 推进 globalThis.__uiClock），不再按截图之间的真实耗时（之前每帧都被夹到 0.1 s，切页 / 胜利入场在视频里 1–3 帧就跳完）；真机不设 __uiClock，行为不变 */
const nowMs = () => { const v = (globalThis as any).__uiClock; return typeof v === 'number' ? v * 1000 : performance.now(); };
const TICKS = new WeakMap<UiLayer, { list: TickEnt[]; disp: (r: THREE.WebGLRenderer) => void; last: number; t: number }>();
function attached(ui: UiLayer, o: THREE.Object3D | null) { for (; o; o = o.parent) if (o === ui.scene) return true; return false; }
/** 注册每帧回调：obj 脱离 UI 场景（页面重建 / 清屏）自动注销并调 gone；obj 不可见时跳过（always = 不可见也调，用于收尾）。全部注销后把钩子从 ui.pre 摘掉 */
export function onTick(ui: UiLayer, obj: THREE.Object3D, fn: TickFn, always = false, gone?: () => void) {
  let T = TICKS.get(ui);
  if (!T) {
    const st = { list: [] as TickEnt[], last: nowMs(), t: 0, disp: (r: THREE.WebGLRenderer) => {
      const now = nowMs(); const dt = Math.min(0.1, Math.max(0, (now - st.last) / 1000)); st.last = now; st.t += dt;
      st.list = st.list.filter(e => { if (attached(ui, e.obj)) return true; e.gone?.(); return false; });
      for (const e of st.list) if (e.always || shown(e.obj)) e.fn(dt, st.t, r);
      if (!st.list.length) { ui.pre = ui.pre.filter(f => f !== st.disp); TICKS.delete(ui); }
    } };
    T = st; TICKS.set(ui, st);
  }
  if (!ui.pre.includes(T.disp)) { T.last = nowMs(); ui.pre.push(T.disp); }
  T.list.push({ obj, fn, always, gone });
}
export function uiTime(ui: UiLayer) { return TICKS.get(ui)?.t ?? 0; }
const col = (c: number) => new THREE.Color(c);
const VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;

// ============================== HexPanel ==============================
const HEX_FS = `
uniform vec2 uSize; uniform float uPad; uniform float uCut; uniform vec4 uCorn;
uniform vec3 uTop; uniform vec3 uBot; uniform vec3 uHi; uniform vec3 uLo; uniform vec3 uInner; uniform vec3 uGlowC;
uniform float uBW; uniform float uAlpha; uniform float uFill; uniform float uGlow; uniform float uStripe; uniform float uTime; uniform float uSheen; uniform float uSpec; uniform float uInnerA;
varying vec2 vUv;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float sdCham(vec2 p, vec2 b, float c){
  float cc = p.x < 0.0 ? (p.y > 0.0 ? uCorn.x : uCorn.w) : (p.y > 0.0 ? uCorn.y : uCorn.z);
  c *= cc; vec2 q = abs(p); vec2 o = max(q - b, 0.0); float dIn = max(q.x - b.x, q.y - b.y);
  float dBox = length(o) > 0.0 ? length(o) : dIn;
  float dC = (q.x + q.y - (b.x + b.y - c)) * 0.70710678;
  return max(dBox, dC);
}
void main(){
  vec2 full = uSize + 2.0 * uPad; vec2 p = (vUv - 0.5) * full; vec2 b = uSize * 0.5;
  float d = sdCham(p, b, uCut); float e = -d;
  float a = 1.0 - smoothstep(-0.6, 0.6, d);
  float yy = clamp((p.y + b.y) / max(1.0, uSize.y), 0.0, 1.0);
  // 底板：暗蓝金属 = 竖向渐变 + 斜纹 + 噪点 + 上半玻璃感 + 内阴影
  vec3 base = mix(uBot, uTop, yy);
  float sd = sin((p.x + p.y) * 0.9); base += vec3(0.035, 0.045, 0.06) * smoothstep(0.82, 1.0, sd) * uStripe;
  base += (hash(floor(gl_FragCoord.xy)) - 0.5) * 0.045;
  base += vec3(0.05, 0.06, 0.075) * smoothstep(0.52, 1.0, yy);
  base *= mix(0.5, 1.0, smoothstep(0.0, 10.0, e - uBW));
  // 流光：斜向亮带周期扫过
  float sx = p.x + p.y * 0.6; float span = uSize.x + 160.0; float pos = mod(uTime * 120.0, span * 2.2) - 80.0 - b.x;
  base += vec3(0.6, 0.85, 1.0) * 0.16 * uSheen * (1.0 - smoothstep(0.0, 22.0, abs(sx - pos)));
  // 顶部 1px 镜面高光（框内侧）
  float spec = 1.0 - smoothstep(0.0, 1.1, abs(b.y - uBW - 1.1 - p.y));
  base += vec3(1.0, 0.97, 0.9) * spec * uSpec * smoothstep(b.x, b.x * 0.2, abs(p.x));
  // 外框：金属渐变（左上高光 → 右下暗角）+ 斜面（外半亮内半暗）
  float t = clamp(0.5 + 0.55 * dot(normalize(p / max(b, vec2(1.0)) + 1e-4), vec2(-0.55, 0.83)), 0.0, 1.0);
  vec3 metal = mix(uLo, uHi, t * t * (3.0 - 2.0 * t)) * mix(1.18, 0.72, clamp(e / max(uBW, 0.5), 0.0, 1.0));
  float inB = 1.0 - smoothstep(uBW - 0.5, uBW + 0.3, e);
  float groove = smoothstep(uBW - 0.3, uBW + 0.2, e) * (1.0 - smoothstep(uBW + 0.7, uBW + 1.1, e));
  float inner = smoothstep(uBW + 0.8, uBW + 1.2, e) * (1.0 - smoothstep(uBW + 2.4, uBW + 2.8, e)) * uInnerA; // 内线 1.5px（tokens.innerLine）
  vec3 c = base;
  c = mix(c, uInner * (0.85 + 0.3 * yy), inner);
  c = mix(c, vec3(0.01, 0.015, 0.02), groove * 0.85);
  c = mix(c, metal, inB);
  float ai = mix(uFill, 1.0, max(inB, max(groove * 0.85, inner)));
  float A1 = a * ai;
  // 外辉
  float g = uGlow * exp(-max(d, 0.0) / max(1.0, uPad * 0.38)) * (1.0 - smoothstep(uPad * 0.75, uPad, d)) * step(-0.6, d);
  float A = A1 + (1.0 - A1) * g;
  if (A < 0.002) discard;
  vec3 rgb = (c * A1 + uGlowC * g * (1.0 - A1)) / max(A, 1e-4);
  gl_FragColor = vec4(rgb, A * uAlpha);
}`;
export type HexKind = 'dark' | 'primary' | 'gold' | 'ghost' | 'row' | 'sel' | 'frame' | 'frameSel' | 'red' | 'glass';
interface HexStyle { top: number; bot: number; hi: number; lo: number; inner: number; glowC: number; glow: number; fill: number; stripe: number; sheen: number; spec: number; innerA: number }
export const HEX: Record<HexKind, HexStyle> = {
  dark: { top: HEX_TOKENS.bgTop, bot: HEX_TOKENS.bgBot, hi: HEX_TOKENS.goldHi, lo: HEX_TOKENS.goldLo, inner: HEX_TOKENS.cyanLine, glowC: 0x000000, glow: 0, fill: 0.94, stripe: 1, sheen: 0, spec: 0.55, innerA: 0.75 },
  glass: { top: HEX_TOKENS.bgGlassTop, bot: HEX_TOKENS.bgGlassBot, hi: 0xd9bf82, lo: 0x3e2e14, inner: 0x23667e, glowC: 0x000000, glow: 0, fill: 0.78, stripe: 1, sheen: 0, spec: 0.45, innerA: 0.6 },
  primary: { top: HEX_TOKENS.cyanBtnTop, bot: HEX_TOKENS.cyanBtnBot, hi: 0xfff1c6, lo: 0x7a5a22, inner: HEX_TOKENS.cyanHi, glowC: HEX_TOKENS.cyanGlow, glow: 0.55, fill: 1, stripe: 1, sheen: 1, spec: 0.9, innerA: 0.9 },
  gold: { top: 0x8a6a2c, bot: 0x3a2a10, hi: 0xfff4cc, lo: 0x6a4c18, inner: 0xffe39a, glowC: 0xf0c060, glow: 0.45, fill: 1, stripe: 1, sheen: 1, spec: 0.9, innerA: 0.8 },
  ghost: { top: 0x1e2a36, bot: 0x0b1118, hi: 0xf0d595, lo: 0x5e4620, inner: 0x6a5530, glowC: 0x000000, glow: 0, fill: 0.95, stripe: 1, sheen: 0, spec: 0.6, innerA: 0.7 },
  row: { top: 0x15263a, bot: 0x0a1420, hi: HEX_TOKENS.goldDim, lo: 0x2a200e, inner: 0x1d5068, glowC: 0x000000, glow: 0, fill: 0.9, stripe: 1, sheen: 0, spec: 0.4, innerA: 0.55 },
  sel: { top: 0x3a3320, bot: 0x161a1c, hi: 0xfff2c4, lo: 0x9a7a38, inner: 0x6fe6ff, glowC: 0xf0c868, glow: 0.5, fill: 0.96, stripe: 1, sheen: 0, spec: 0.8, innerA: 0.9 },
  frame: { top: 0, bot: 0, hi: 0xd9bd7c, lo: 0x4a3816, inner: 0x24607a, glowC: 0x000000, glow: 0, fill: 0, stripe: 0, sheen: 0, spec: 0, innerA: 0.7 },
  frameSel: { top: 0, bot: 0, hi: 0xfff4cc, lo: 0xb08a40, inner: 0x7ff0ff, glowC: 0xf0c868, glow: 0.6, fill: 0, stripe: 0, sheen: 0, spec: 0, innerA: 1 },
  red: { top: 0x5a1f28, bot: 0x22090e, hi: 0xf2cf8c, lo: 0x5a3416, inner: 0xff7a7a, glowC: 0xff5050, glow: 0.3, fill: 0.96, stripe: 1, sheen: 0, spec: 0.6, innerA: 0.7 },
};
export interface HexOpts { cut?: number; bw?: number; alpha?: number; z?: number; glow?: number; pad?: number; corners?: [number, number, number, number]; fill?: number; sheen?: number; top?: number; bot?: number; inner?: number; hi?: number; lo?: number }
export class HexPanel extends UiNode {
  mat: THREE.ShaderMaterial; mesh: THREE.Mesh; kind: HexKind; pad: number; active = false;
  constructor(ui: UiLayer, public rect: Rect, kind: HexKind = 'dark', public o: HexOpts = {}) {
    super(ui);
    const S = HEX[kind]; this.kind = kind; const sz = Math.min(rect.w, rect.h);
    this.pad = o.pad ?? Math.max(6, Math.min(18, sz * 0.35));
    this.mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: HEX_FS, transparent: true, depthTest: false, depthWrite: false, uniforms: {
      uSize: { value: new THREE.Vector2(rect.w, rect.h) }, uPad: { value: this.pad }, uCut: { value: o.cut ?? Math.max(3, Math.min(12, sz * 0.22)) }, uCorn: { value: new THREE.Vector4(...(o.corners ?? [1, 0, 1, 0])) },
      uTop: { value: col(o.top ?? S.top) }, uBot: { value: col(o.bot ?? S.bot) }, uHi: { value: col(o.hi ?? S.hi) }, uLo: { value: col(o.lo ?? S.lo) }, uInner: { value: col(o.inner ?? S.inner) }, uGlowC: { value: col(S.glowC) },
      uBW: { value: Math.max(HEX_TOKENS.borderMin, o.bw ?? Math.min(HEX_TOKENS.borderMax, sz * 0.05)) }, uAlpha: { value: o.alpha ?? 1 }, uFill: { value: o.fill ?? S.fill }, uGlow: { value: o.glow ?? S.glow }, uStripe: { value: S.stripe },
      uTime: { value: 0 }, uSheen: { value: o.sheen ?? S.sheen }, uSpec: { value: S.spec }, uInnerA: { value: S.innerA },
    } });
    this.mesh = new THREE.Mesh(ui.unitPlane, this.mat); this.mesh.renderOrder = o.z ?? 0; this.obj.add(this.mesh);
    this.layout(rect);
    if ((o.sheen ?? S.sheen) > 0) onTick(ui, this.obj, (_d, t) => { this.mat.uniforms.uTime.value = t; });
  }
  layout(r: Rect) { this.rect = r; const p = this.pad; this.mesh.scale.set(r.w + 2 * p, r.h + 2 * p, 1); this.mesh.position.set(r.x + r.w / 2, -(r.y + r.h / 2), 0); this.mat.uniforms.uSize.value.set(r.w, r.h); return this; }
  setKind(k: HexKind) {
    if (k === this.kind) return this; this.kind = k; const S = HEX[k], u = this.mat.uniforms, o = this.o;
    u.uTop.value.set(o.top ?? S.top); u.uBot.value.set(o.bot ?? S.bot); u.uHi.value.set(S.hi); u.uLo.value.set(S.lo); u.uInner.value.set(S.inner); u.uGlowC.value.set(S.glowC);
    u.uFill.value = o.fill ?? S.fill; u.uGlow.value = S.glow; u.uSpec.value = S.spec; u.uInnerA.value = S.innerA; u.uStripe.value = S.stripe; return this;
  }
  /** 兼容 Panel.setColors（选英雄格按状态换边色）：border 当外框高光色，暗角按它压暗 */
  setColors(top: number, bottom: number, border: number) {
    const u = this.mat.uniforms; if (this.kind !== 'frame' && this.kind !== 'frameSel') { u.uTop.value.set(top); u.uBot.value.set(bottom); }
    const c = col(border); u.uHi.value.copy(c).lerp(col(0xf6e2a8), 0.4); u.uLo.value.copy(c).multiplyScalar(0.34); return this;
  }
  setGlow(g: number, c?: number) { this.mat.uniforms.uGlow.value = g; if (c !== undefined) this.mat.uniforms.uGlowC.value.set(c); return this; }
  setAlpha(a: number) { this.mat.uniforms.uAlpha.value = a; return this; }
  /** r3 整局回大厅泄漏（gpu_fullmatch）：释放本节点材质 */
  dispose() { this.mat.dispose(); }
}
export const hex = (ui: UiLayer, r: Rect, kind: HexKind = 'dark', o: HexOpts = {}) => new HexPanel(ui, r, kind, o);

// ============================== MetalText ==============================
export type MetalPal = 'gold' | 'platinum' | 'white' | 'cyan' | 'goldDeep' | 'cream' | 'ice';
const PAL: Record<MetalPal, [number, string][]> = {
  gold: [[0, '#fffbea'], [0.38, '#f6e2a8'], [0.52, '#c8994a'], [0.62, '#b88838'], [1, '#f7dfa0']],
  goldDeep: [[0, '#fff3c8'], [0.45, '#e9c46e'], [0.55, '#a8772a'], [1, '#e8c477']],
  platinum: [[0, '#ffffff'], [0.42, '#eef3f8'], [0.55, '#9fb0c2'], [0.68, '#c9d5e2'], [1, '#f4f8fc']],
  white: [[0, '#ffffff'], [0.6, '#f4f1ea'], [1, '#d9d2c2']],
  cyan: [[0, '#f2fdff'], [0.45, '#9fe8ff'], [0.6, '#3fb2e8'], [1, '#b8f0ff']],
  cream: [[0, '#fffaf0'], [0.5, '#f6e8cc'], [1, '#e6cc98']],
  ice: [[0, '#f4fbff'], [0.45, '#d6eeff'], [1, '#8fc4ec']], // pixel_fix_v5：官方学院标题 MARAUDER ASHE 的冰蓝→白渐变 // pixel_fix_v3：官方活动标题的米白斜体衬线（NOXIAN BROTHERHOOD）
};
const FACES = new Map<string, Promise<string>>();
/** 本地字体注册成 FontFace（同一 URL 只注册一次；拿不到就退回无衬线，不卡） */
function face(url: string): Promise<string> {
  let p = FACES.get(url);
  if (!p) { const fam = 'wr_' + url.replace(/\W+/g, '_'); p = new FontFace(fam, `url(${url})`).load().then(ff => { (document as any).fonts.add(ff); return fam; }).catch(() => 'sans-serif'); FACES.set(url, p); }
  return p;
}
export interface MetalOpts { size: number; pal?: MetalPal; anchorX?: 'left' | 'center' | 'right'; z?: number; font?: 'cjk' | 'title'; ls?: number; stroke?: number; shadow?: number; glow?: string; maxW?: number; italic?: boolean }
/** 渐变金属字：Canvas2D 画「投影 → 暗描边 → 渐变填充 → 顶部细高光」，按设备像素 ×1.25 出纹理；(x, cy) = 锚点 / 字形竖直中心（UI 坐标） */
export class MetalText extends UiNode {
  mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; tex?: THREE.CanvasTexture; str = ''; w = 0; private seq = 0;
  constructor(ui: UiLayer, public x: number, public cy: number, s: string, public o: MetalOpts) {
    super(ui);
    this.mat = new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, opacity: 1 });
    this.mesh = new THREE.Mesh(ui.unitPlane, this.mat); this.mesh.renderOrder = (o.z ?? 6) + 5; this.mesh.visible = false; this.obj.add(this.mesh);
    this.set(s);
  }
  set(s: string) {
    if (s === this.str) return this; this.str = s; const seq = ++this.seq; const ui = this.ui; ui.pending++;
    const cjk = /[\u3000-\u9fff\uff00-\uffef]/.test(s); const useT = this.o.font === 'title' || (!this.o.font && !cjk);
    void Promise.all([face(FONT_FZ), useT ? face(FONT_TITLE) : Promise.resolve('')]).then(([fz, ti]) => { if (seq === this.seq) this.draw(ti ? `"${ti}", "${fz}"` : `"${fz}"`); }).finally(() => ui.pending--);
    return this;
  }
  private draw(fam: string) {
    const o = this.o, ui = this.ui; const fs = ui.frame?.s ?? 1; const sc = Math.min(4, Math.max(1.5, (globalThis.devicePixelRatio || 1) * fs * 1.25));
    const px = o.size * sc; const cv = document.createElement('canvas'); let ctx = cv.getContext('2d')!;
    const font = `${o.italic ? 'italic ' : ''}${px}px ${fam}`; ctx.font = font; (ctx as any).letterSpacing = `${(o.ls ?? 0) * px}px`;
    let tw = ctx.measureText(this.str).width; if (o.maxW && tw > o.maxW * sc) tw = o.maxW * sc;
    const padX = px * 0.28, padY = px * 0.38; cv.width = Math.ceil(tw + padX * 2); cv.height = Math.ceil(px * 1.25 + padY * 2);
    ctx = cv.getContext('2d')!; ctx.font = font; (ctx as any).letterSpacing = `${(o.ls ?? 0) * px}px`; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    const tx = padX, ty = cv.height / 2 + px * 0.04, mw = o.maxW ? o.maxW * sc : undefined;
    const fill = (st: any) => { ctx.fillStyle = st; mw ? ctx.fillText(this.str, tx, ty, mw) : ctx.fillText(this.str, tx, ty); };
    // 柔和暗投影 + 外辉
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.85)'; ctx.shadowBlur = px * 0.16 * (o.shadow ?? 1); ctx.shadowOffsetY = px * 0.06; fill('rgba(0,0,0,0.9)'); ctx.restore();
    if (o.glow) { ctx.save(); ctx.shadowColor = o.glow; ctx.shadowBlur = px * 0.35; fill(o.glow); ctx.restore(); }
    // 暗描边
    const sw = px * (o.stroke ?? 0.09); if (sw > 0) { ctx.lineJoin = 'round'; ctx.lineWidth = sw; ctx.strokeStyle = 'rgba(20,12,4,0.95)'; mw ? ctx.strokeText(this.str, tx, ty, mw) : ctx.strokeText(this.str, tx, ty); }
    // 渐变填充（按字形 em 盒竖向）
    const g = ctx.createLinearGradient(0, ty - px * 0.5, 0, ty + px * 0.5); for (const [k, c] of PAL[o.pal ?? 'gold']) g.addColorStop(k, c); fill(g);
    // 顶部细高光：只保留字形上沿（source-atop）
    ctx.save(); ctx.globalCompositeOperation = 'source-atop'; const hg = ctx.createLinearGradient(0, ty - px * 0.52, 0, ty - px * 0.2); hg.addColorStop(0, 'rgba(255,255,255,0.55)'); hg.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = hg; ctx.fillRect(0, 0, cv.width, ty - px * 0.1); ctx.restore();
    cv.dataset.tex = 'wrText:' + String(this.str).slice(0, 16); // 审查复测 M-2：上传追踪里的名字（只是 DOM 属性，不影响画面）
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.NoColorSpace; tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter;
    this.tex?.dispose(); this.tex = tex; this.mat.map = tex; this.mat.needsUpdate = true;
    const w = cv.width / sc, h = cv.height / sc; this.w = tw / sc; const ax = o.anchorX ?? 'left';
    const left = ax === 'left' ? this.x - padX / sc : ax === 'center' ? this.x - w / 2 : this.x - w + padX / sc;
    this.mesh.scale.set(w, h, 1); this.mesh.position.set(left + w / 2, -this.cy, 0); this.mesh.visible = true;
  }
  setOpacity(a: number) { this.mat.opacity = a; return this; }
  /** r3 整局回大厅泄漏（gpu_fullmatch）：Screen.clear() 时释放本节点自己画的 CanvasTexture 和材质（原来基类 dispose 为空，每局结算页的金属字贴图一直留在 GPU） */
  dispose() { this.seq++; this.tex?.dispose(); this.tex = undefined; this.mat.dispose(); }
}

// ============================== 光晕 / 光翼 ==============================
const svgData = (body: string, vb: string, w: number, h: number) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${vb}" fill="none">${body}</svg>`);
/** 径向光晕贴图：c 颜色，stops [位置, 不透明度]（中心 → 外沿） */
export const radial = (c: string, stops: [number, number][] = [[0, 0.9], [0.35, 0.45], [1, 0]], w = 256, h = 256) =>
  svgData(`<defs><radialGradient id="r" cx="50%" cy="50%" r="50%">${stops.map(([o, a]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</radialGradient></defs><rect width="100" height="100" fill="url(#r)"/>`, '0 0 100 100', w, h);
/** 光翼（一侧，朝右展开；左翼用 flip）：多层羽毛弧线 + 渐隐 */
export const WING = svgData(`<defs><linearGradient id="w" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#e9fbff" stop-opacity="1"/><stop offset="0.35" stop-color="#7fe0ff" stop-opacity="0.85"/><stop offset="1" stop-color="#2a8fd0" stop-opacity="0"/></linearGradient>
<linearGradient id="wg" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#fff2c4" stop-opacity="0.95"/><stop offset="0.5" stop-color="#e8c26a" stop-opacity="0.6"/><stop offset="1" stop-color="#c89a3a" stop-opacity="0"/></linearGradient>
<filter id="b" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="1.6"/></filter></defs>
<g filter="url(#b)" stroke-linecap="round">
<path d="M4 50 C 60 30, 120 14, 196 6" stroke="url(#w)" stroke-width="3.2"/>
<path d="M4 54 C 64 40, 128 32, 192 30" stroke="url(#wg)" stroke-width="2.6"/>
<path d="M4 58 C 60 52, 120 52, 180 56" stroke="url(#w)" stroke-width="2.2"/>
<path d="M4 62 C 54 64, 104 72, 160 84" stroke="url(#wg)" stroke-width="1.8"/>
<path d="M4 66 C 48 76, 90 90, 136 108" stroke="url(#w)" stroke-width="1.5"/></g>
<g stroke-linecap="round"><path d="M4 50 C 60 30, 120 14, 196 6" stroke="#ffffff" stroke-opacity="0.8" stroke-width="0.9"/><path d="M4 58 C 60 52, 120 52, 180 56" stroke="#dff8ff" stroke-opacity="0.6" stroke-width="0.7"/></g>`, '0 0 200 120', 800, 480);
export interface GlowOpts { z?: number; opacity?: number; additive?: boolean; flipX?: boolean; pulse?: [number, number]; rot?: number }
/** 加色混合的贴图节点（光晕 / 光翼 / 光柱）；pulse = [周期秒, 幅度] 呼吸缩放 + 透明度；rot = 每秒旋转弧度 */
export class Glow extends UiNode {
  mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial;
  constructor(ui: UiLayer, public rect: Rect, url: string, public o: GlowOpts = {}) {
    super(ui);
    this.mat = new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, opacity: o.opacity ?? 1, blending: o.additive === false ? THREE.NormalBlending : THREE.AdditiveBlending });
    this.mesh = new THREE.Mesh(ui.unitPlane, this.mat); this.mesh.renderOrder = o.z ?? 4; this.mesh.visible = false; this.obj.add(this.mesh);
    this.mesh.position.set(rect.x + rect.w / 2, -(rect.y + rect.h / 2), 0); this.mesh.scale.set(rect.w * (o.flipX ? -1 : 1), rect.h, 1);
    ui.tex(url, t => { this.mat.map = t; this.mat.needsUpdate = true; this.mesh.visible = true; });
    if (o.pulse || o.rot) onTick(ui, this.obj, (_d, t) => {
      if (o.pulse) { const [per, amp] = o.pulse; const s = 1 + amp * Math.sin((t * Math.PI * 2) / per); this.mesh.scale.set(rect.w * s * (o.flipX ? -1 : 1), rect.h * s, 1); this.mat.opacity = (o.opacity ?? 1) * (1 - amp * 1.5 + amp * 1.5 * (0.5 + 0.5 * Math.sin((t * Math.PI * 2) / per))); }
      if (o.rot) this.mesh.rotation.z = t * o.rot;
    });
  }
  setOpacity(a: number) { this.o.opacity = a; this.mat.opacity = a; return this; }
  /** r3 整局回大厅泄漏（gpu_fullmatch）：释放本节点材质（贴图是 ui 缓存的，不碰） */
  dispose() { this.mat.dispose(); }
}
export const glow = (ui: UiLayer, r: Rect, url: string, o: GlowOpts = {}) => new Glow(ui, r, url, o);

// ============================== EnergyRing ==============================
/** 能量环片元：p = 以中心为原点、半径 1 归一化的坐标；返回预乘 rgb（加色用） */
export const RING_GLSL = `
vec3 hexRing(vec2 p, float t, vec3 cA, vec3 cB, float spin, float seg){
  float r = length(p); float a = atan(p.y, p.x);
  vec3 c = vec3(0.0);
  // 外圈双线 + 光晕
  c += cA * (exp(-pow((r - 0.93) / 0.012, 2.0)) * 1.1 + exp(-pow((r - 0.93) / 0.06, 2.0)) * 0.35);
  c += cB * exp(-pow((r - 0.86) / 0.008, 2.0)) * 0.8;
  // 旋转刻度
  float tick = step(0.82, fract((a + t * 0.35 * spin) * seg / 6.2831853)) * (1.0 - smoothstep(0.004, 0.012, abs(r - 0.80)));
  c += cB * tick * 0.9;
  // 三段弧（反向旋转）
  float arc = smoothstep(0.55, 0.62, fract((a - t * 0.6 * spin) * 3.0 / 6.2831853)) * (1.0 - smoothstep(0.006, 0.016, abs(r - 0.72)));
  c += cA * arc * 1.2;
  // 彗星扫光（沿外圈）
  float ca = mod(a - t * 1.4 * spin, 6.2831853) / 6.2831853; float comet = pow(ca, 6.0) * exp(-pow((r - 0.93) / 0.03, 2.0));
  c += mix(cA, vec3(1.0), 0.5) * comet * 1.8;
  // 中心径向光
  c += cA * 0.22 * exp(-r * r * 3.2) ;
  // 六边形内圈
  vec2 q = abs(p); float hx = max(q.x * 0.866025 + q.y * 0.5, q.y);
  c += cB * (1.0 - smoothstep(0.004, 0.012, abs(hx - 0.6))) * 0.55;
  return c * (1.0 - smoothstep(0.97, 1.0, r));
}`;
const RING_FS = `uniform float uTime; uniform vec3 uA; uniform vec3 uB; uniform float uOp; uniform float uSpin; uniform float uSeg; varying vec2 vUv;
${RING_GLSL}
void main(){ vec2 p = (vUv - 0.5) * 2.0; vec3 c = hexRing(p, uTime, uA, uB, uSpin, uSeg) * uOp; float m = max(c.r, max(c.g, c.b)); if (m < 0.003) discard; gl_FragColor = vec4(c, 1.0); }`;
export class EnergyRing extends UiNode {
  mesh: THREE.Mesh; mat: THREE.ShaderMaterial;
  constructor(ui: UiLayer, rect: Rect, o: { z?: number; a?: number; b?: number; opacity?: number; spin?: number; seg?: number; tilt?: number } = {}) {
    super(ui);
    this.mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: RING_FS, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uA: { value: col(o.a ?? 0x3fc8ff) }, uB: { value: col(o.b ?? 0xe8c46a) }, uOp: { value: o.opacity ?? 1 }, uSpin: { value: o.spin ?? 1 }, uSeg: { value: o.seg ?? 48 } } });
    this.mesh = new THREE.Mesh(ui.unitPlane, this.mat); this.mesh.renderOrder = o.z ?? 4; this.obj.add(this.mesh);
    this.mesh.position.set(rect.x + rect.w / 2, -(rect.y + rect.h / 2), 0); this.mesh.scale.set(rect.w, rect.h * (o.tilt ?? 1), 1);
    onTick(ui, this.obj, (_d, t) => { this.mat.uniforms.uTime.value = t; });
  }
  /** r3 整局回大厅泄漏（gpu_fullmatch）：释放本节点材质 */
  dispose() { this.mat.dispose(); }
}

// ============================== Dust ==============================
const DUST_VS = `attribute vec4 aSeed; uniform float uTime; uniform vec4 uRect; uniform float uScale; uniform float uSize; varying float vA; varying float vTw;
void main(){
  float sp = 0.25 + aSeed.z * 0.75; float ph = fract(aSeed.y + uTime * sp * 0.07);
  float x = uRect.x + aSeed.x * uRect.z + sin(uTime * (0.6 + aSeed.w) + aSeed.w * 30.0) * uRect.z * 0.015;
  float y = uRect.y + uRect.w * (1.0 - ph);
  vA = smoothstep(0.0, 0.18, ph) * (1.0 - smoothstep(0.7, 1.0, ph)); vTw = 0.55 + 0.45 * sin(uTime * (2.0 + aSeed.w * 3.0) + aSeed.x * 40.0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(x, -y, 0.0, 1.0); gl_PointSize = uSize * uScale * (0.45 + aSeed.z * 0.9);
}`;
const DUST_FS = `uniform vec3 uC; uniform vec3 uC2; uniform float uOp; varying float vA; varying float vTw;
void main(){ vec2 q = gl_PointCoord - 0.5; float r = length(q) * 2.0; float core = exp(-r * r * 9.0); float halo = exp(-r * r * 2.5) * 0.35; float a = (core + halo) * vA * vTw * uOp; if (a < 0.004) discard; gl_FragColor = vec4(mix(uC2, uC, core) * a, 1.0); }`;
export class Dust extends UiNode {
  pts: THREE.Points; mat: THREE.ShaderMaterial;
  constructor(ui: UiLayer, rect: Rect, o: { n?: number; z?: number; size?: number; c?: number; c2?: number; opacity?: number; seed?: number } = {}) {
    super(ui);
    const n = o.n ?? 40; const g = new THREE.BufferGeometry(); const seed = new Float32Array(n * 4); let s = o.seed ?? 7;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647); // 自带确定性随机（不碰 Math.random）
    for (let i = 0; i < n * 4; i++) seed[i] = rnd();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    this.mat = new THREE.ShaderMaterial({ vertexShader: DUST_VS, fragmentShader: DUST_FS, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uRect: { value: new THREE.Vector4(rect.x, rect.y, rect.w, rect.h) }, uScale: { value: 2 }, uSize: { value: o.size ?? 7 }, uC: { value: col(o.c ?? 0xfff2c8) }, uC2: { value: col(o.c2 ?? 0x5fd0ff) }, uOp: { value: o.opacity ?? 1 } } });
    this.pts = new THREE.Points(g, this.mat); this.pts.frustumCulled = false; this.pts.renderOrder = o.z ?? 8; this.obj.add(this.pts);
    onTick(ui, this.obj, (_d, t, r) => { this.mat.uniforms.uTime.value = t; this.mat.uniforms.uScale.value = r.getPixelRatio() * (ui.frame?.s ?? 1); });
  }
  /** r3 整局回大厅泄漏（gpu_fullmatch）：释放本节点自己建的几何体和材质 */
  dispose() { this.pts.geometry.dispose(); this.mat.dispose(); }
}

// ============================== SheenIcon ==============================
const SHEEN_FS = `uniform sampler2D map; uniform float uTime; uniform float uOp; uniform vec2 uAsp; varying vec2 vUv;
void main(){ vec4 t = texture2D(map, vUv); float x = vUv.x * uAsp.x + vUv.y * 0.35; float pos = mod(uTime * 0.32, 1.9) - 0.3; float band = exp(-pow((x - pos * uAsp.x) / (0.06 * uAsp.x), 2.0)); float lum = dot(t.rgb, vec3(0.3, 0.55, 0.15));
  float a = t.a * band * (0.35 + lum) * uOp; if (a < 0.003) discard; gl_FragColor = vec4(vec3(1.0, 0.96, 0.85) * a, 1.0); }`;
/** 贴图（牌匾 / 徽章）上扫过的金属反光：只在贴图不透明处出现，加色 */
export class SheenIcon extends UiNode {
  mesh: THREE.Mesh; mat: THREE.ShaderMaterial;
  constructor(ui: UiLayer, rect: Rect, url: string, o: { z?: number; opacity?: number } = {}) {
    super(ui);
    this.mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: SHEEN_FS, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { map: { value: null }, uTime: { value: 0 }, uOp: { value: o.opacity ?? 0.9 }, uAsp: { value: new THREE.Vector2(1, 1) } } });
    this.mesh = new THREE.Mesh(ui.unitPlane, this.mat); this.mesh.renderOrder = o.z ?? 8; this.mesh.visible = false; this.obj.add(this.mesh);
    this.mesh.position.set(rect.x + rect.w / 2, -(rect.y + rect.h / 2), 0); this.mesh.scale.set(rect.w, rect.h, 1);
    ui.tex(url, t => { this.mat.uniforms.map.value = t; this.mesh.visible = true; });
    onTick(ui, this.obj, (_d, t) => { this.mat.uniforms.uTime.value = t; });
  }
  /** r3 整局回大厅泄漏（gpu_fullmatch）：释放本节点材质（贴图是 ui 缓存的，不碰） */
  dispose() { this.mat.dispose(); }
}

// ============================== 立体图标 ==============================
const GOLDS = ['#c8aa6e', '#f0e6d2', '#8a7240', '#b48a43', '#cdd6e0', '#b9b3a4', '#e8c66a', '#d9b86a', '#a09b8c', '#8a7f69'];
const closedRe = /<(rect|circle|ellipse|polygon)\b([^>]*?)\/>|<path\b([^>]*?\bd="[^"]*[zZ]\s*"[^>]*?)\/>/g;
/**
 * 64×64 线框图标 → 立体实心图标：
 *   ① 封闭形状先铺一层暗金金属渐变实心底（不描边，放最底下，不遮后面的线）
 *   ② 全部线条加一圈暗色外描（加粗 2.6）当投影 / 轮廓
 *   ③ 线条本身换成竖向金属渐变（亮金 → 暗金 → 亮金）
 *   ④ 再叠一层细白高光（上移 0.7）
 * 只动金 / 米 / 灰白色系的线条；彩色图标（模式徽章 / 网络电量 / 勾）原样返回。
 */
export function solidIcon(body: string): string {
  const hasGold = GOLDS.some(c => body.includes(`stroke="${c}"`) || body.includes(`fill="${c}"`)); if (!hasGold || body.includes('<defs>')) return body;
  const isG = (c: string) => GOLDS.includes(c);
  const fills: string[] = [];
  body.replace(closedRe, (m) => { const sc = /stroke="([^"]+)"/.exec(m)?.[1]; if (!sc || !isG(sc) || /fill="(?!none)/.test(m)) return m; fills.push(m.replace(/\s*stroke(-width|-opacity)?="[^"]*"/g, '').replace(/\/>$/, ' fill="url(#sfB)"/>')); return m; });
  const strokesOnly = body.replace(/fill="url\(#sfB\)"/g, '');
  const outline = strokesOnly.replace(/stroke="([^"]+)"\s+stroke-width="([\d.]+)"/g, (m, c, w) => (isG(c) ? `stroke="#120b03" stroke-opacity="0.92" stroke-width="${(+w + 2.6).toFixed(2)}"` : m)).replace(/fill="(#[0-9a-fA-F]{3,6})"/g, (m, c) => (isG(c) ? 'fill="#120b03"' : m));
  const main = body.replace(/stroke="([^"]+)"/g, (m, c) => (isG(c) ? `stroke="url(#${c === '#f0e6d2' || c === '#cdd6e0' ? 'sgH' : 'sgG'})"` : m)).replace(/fill="(#[0-9a-fA-F]{3,6})"/g, (m, c) => (isG(c) ? `fill="url(#${c === '#f0e6d2' || c === '#cdd6e0' ? 'sgH' : 'sgG'})"` : m));
  const hi = strokesOnly.replace(/stroke="([^"]+)"\s+stroke-width="([\d.]+)"/g, (m, c, w) => (isG(c) ? `stroke="#fffaf0" stroke-opacity="0.55" stroke-width="${Math.max(0.6, +w * 0.3).toFixed(2)}"` : 'stroke="none"')).replace(/fill="(#[0-9a-fA-F]{3,6}|url\([^)]*\)|rgba\([^)]*\))"/g, 'fill="none"');
  const defs = `<defs><linearGradient id="sgG" gradientUnits="userSpaceOnUse" x1="0" y1="6" x2="0" y2="58"><stop offset="0" stop-color="#fff4cf"/><stop offset="0.42" stop-color="#e2bd6c"/><stop offset="0.58" stop-color="#9c7230"/><stop offset="1" stop-color="#e9c97e"/></linearGradient>
<linearGradient id="sgH" gradientUnits="userSpaceOnUse" x1="0" y1="6" x2="0" y2="58"><stop offset="0" stop-color="#ffffff"/><stop offset="0.45" stop-color="#f3ead6"/><stop offset="0.6" stop-color="#b9a780"/><stop offset="1" stop-color="#f6eedc"/></linearGradient>
<linearGradient id="sfB" gradientUnits="userSpaceOnUse" x1="0" y1="6" x2="0" y2="58"><stop offset="0" stop-color="#5a4720"/><stop offset="0.5" stop-color="#2a200e"/><stop offset="1" stop-color="#3e3016"/></linearGradient></defs>`;
  return `${defs}<g transform="translate(0 1.4)" opacity="0.6">${outline}</g>${fills.join('')}${outline}${main}<g transform="translate(0 -0.7)">${hi}</g>`;
}

// ============================== 旧 Panel → 海克斯面板 ==============================
type PanelOpts = { top?: number; bottom?: number; border?: number; radius?: number; borderW?: number; alpha?: number; z?: number };
/**
 * 带描边的扁平 Panel 一律换成 HexPanel（同样的底色 / 边色 / z / 透明度，接口兼容 setColors / setVisible / layout）。
 * 圆形（radius ≥ 0.4 × 短边）、无描边、过小的块仍用原 Panel（圆形头像底、进度条、纯色压暗）。
 */
export function hexP(ui: UiLayer, r: Rect, o: PanelOpts = {}): Panel | HexPanel {
  const bw = o.borderW ?? 1.5, m = Math.min(r.w, r.h);
  if (!bw || (o.radius ?? 4) >= 0.4 * m || m < 7) return new Panel(ui, r, o);
  const h = new HexPanel(ui, r, 'dark', { top: o.top ?? 0x0a1428, bot: o.bottom ?? 0x010a13, z: o.z, fill: o.alpha ?? 0.92, bw: Math.max(HEX_TOKENS.borderMin, bw * 1.15), cut: Math.max(3, Math.min(10, m * 0.24)) });
  return h.setColors(o.top ?? 0x0a1428, o.bottom ?? 0x010a13, o.border ?? 0x785a28);
}
/** 金属感边色：把任意边色推向金色高光（太暗的边也要读得出金属框） */
export function metalBorder(h: HexPanel, border: number, gold = 0.35) {
  const c = new THREE.Color(border); const u = h.mat.uniforms; u.uHi.value.copy(c).lerp(new THREE.Color(0xf6e2a8), gold); u.uLo.value.copy(c).multiplyScalar(0.35); return h;
}

// ============================== 景深底图 ==============================
const BLUR = new Map<string, Promise<THREE.Texture | null>>();
const LAST_BG = new WeakMap<UiLayer, Map<string, THREE.Texture>>();
/** 底图做成景深虚化的氛围层（Canvas2D filter blur，降到 720 宽再糊，纹理按 URL+参数缓存）；贴图到了才显示，拿不到就保持隐藏 */
export function blurInto(ic: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; rect: Rect; obj: THREE.Object3D; setTexture: (t: THREE.Texture) => any; ui: UiLayer; opts?: any }, url: string, px = 6, filter = 'saturate(1.05) brightness(0.85)', slot = '') {
  const key = `${url}|${px}|${filter}`; let p = BLUR.get(key); const ui = ic.ui;
  if (!p) { ui.pending++; p = new Promise<THREE.Texture | null>(res => { const im = new Image(); im.src = url; im.decode().then(() => { // img.decode()：解码完才上纹理，防白闪
    const w = 720, h = Math.round((w * im.height) / im.width); const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const ctx = cv.getContext('2d')!;
    ctx.filter = `blur(${px}px) ${filter}`; ctx.drawImage(im, -px * 2, -px * 2, w + px * 4, h + px * 4);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.NoColorSpace; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; res(t); }, () => res(null)); }).finally(() => ui.pending--); BLUR.set(key, p); }
  ic.mesh.visible = false;
  // 双层交叉淡入：同一槽位上一张底图先垫在下面，新图 350ms 淡入盖上（换英雄 / 换页不闪黑也不闪白）
  const prev = slot ? LAST_BG.get(ui)?.get(slot) : undefined;
  void p.then(t => {
    if (!t) return; ic.setTexture(t); ic.mesh.visible = true; if (!slot) return;
    let m = LAST_BG.get(ui); if (!m) LAST_BG.set(ui, (m = new Map())); m.set(slot, t);
    if (!prev || prev === t) return;
    const under = new THREE.Mesh(ui.unitPlane, ic.mat.clone()); under.material.map = cloneShared(prev); under.renderOrder = ic.mesh.renderOrder - 0.01; // 审查 P1-7：不把 2796×1290 底图整张重传
    under.position.copy(ic.mesh.position); under.scale.copy(ic.mesh.scale); (under.material.map as any).repeat.copy(ic.mat.map!.repeat); (under.material.map as any).offset.copy(ic.mat.map!.offset); ic.obj.add(under);
    let k = 0; const op = ic.mat.opacity; ic.mat.opacity = 0;
    onTick(ui, ic.obj, dt => { if (k >= 1) return; k = Math.min(1, k + dt / HEX_TOKENS.bgFade); ic.mat.opacity = op * hexEaseOut(k); if (k >= 1) { under.removeFromParent(); under.material.map?.dispose(); under.material.dispose(); } });
  });
  return ic;
}

// ============================== 切页仪式感 ==============================
const LAST_PAGE = new WeakMap<UiLayer, string>();
/**
 * 切页入场（polish1 规范 ③）：页面根节点自下 12px 上移归位 + 整屏底色遮罩 0.85 → 0 淡出（= opacity 淡入的等价物，一块 Panel 一次绘制），
 * 320ms、--hex-ease-out。只改根节点 position（相当于 transform: translate3d），不碰任何阴影 / 模糊。
 * 同一页内的重建（换皮肤 / 翻页签）不重播：按页名去重。不用 View Transition（UiLayer 是 WebGL，没有 DOM 快照）。
 */
export function pageEnter(ui: UiLayer, root: THREE.Object3D, page: string) {
  if (LAST_PAGE.get(ui) === page) return; LAST_PAGE.set(ui, page);
  const fr = ui.fullRect(); const T = HEX_TOKENS.pageIn, D = HEX_TOKENS.pageShift;
  const veil = new Panel(ui, fr, { radius: 0, top: HEX_TOKENS.bgDeep, bottom: HEX_TOKENS.bgDeep, border: 0, borderW: 0, alpha: 0.85, z: 900 });
  veil.obj.removeFromParent(); root.add(veil.obj); veil.obj.position.y = 0;
  let t = 0; root.position.y = -D;
  onTick(ui, veil.obj, dt => {
    t += dt; const k = hexEaseOut(t / T); root.position.y = -D * (1 - k); veil.obj.position.y = D * (1 - k); veil.mat.uniforms.uAlpha.value = 0.85 * (1 - k);
    if (t >= T) { root.position.y = 0; veil.remove(); }
  }, true);
}
/** 页眉 / 标题下的细金线：中心向两侧展开（scale.x 0 → 1，400ms，--hex-ease-out），加色渐隐两端 */
export function goldLine(ui: UiLayer, r: Rect, z = 6, color = '#ffe2a0') {
  const g = new Glow(ui, r, radial(color, [[0, 1], [0.55, 0.45], [1, 0]], 512, 8), { z, opacity: 0.95 });
  let t = 0; g.mesh.scale.x = 0.0001;
  onTick(ui, g.obj, dt => { if (t > HEX_TOKENS.lineIn) return; t += dt; g.mesh.scale.x = Math.max(0.0001, r.w * hexEaseOut(t / HEX_TOKENS.lineIn)); });
  return g;
}
