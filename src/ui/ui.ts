import * as THREE from 'three';
import { Text, GlyphsGeometry, configureTextBuilder } from 'troika-three-text';
import { Skel, skelTick } from './skeleton';
import { cloneShared } from '../render/texClone';

/**
 * WebGL 原生 UI 层：独立的正交相机场景，叠在 3D 画面之后再画一遍（不用任何 HTML 元素）。
 *  - 坐标：左上角原点、像素单位，y 向下（内部转换成正交相机坐标）
 *  - 文字：troika-three-text（SDF），中文 Noto Sans CJK，数字/标题 Beaufort
 *  - 命中测试：按 z 从高到低检查可交互元素的矩形
 */
export const FONT_CJK = '/riot/fonts/notosanscjk-regular.ttf';
export const FONT_TITLE = '/riot/fonts/beaufortforlol-bold.otf';
/**
 * 不联网：troika 遇到当前字体里没有的字符时，会去 jsDelivr 拉 unicode-font-resolver 的字体数据（被 CSP 挡住后整行字都不显示）。
 * 所以 Beaufort（只有拉丁字符）的标签一旦含中文等非拉丁字符，就整行改用 Noto Sans CJK；默认字体也设成 CJK。
 * 各 html 另外用 CSP 挡掉了所有外部连接。
 */
configureTextBuilder({ defaultFontURL: FONT_CJK });
/** r3 glbuf（草案）：troika 0.53 的 GlyphsGeometry.updateAttributeData 在字数变化时先 setAttribute 换新属性、再 this.dispose()；dispose 只遍历 geometry.attributes（已是新属性），旧的 aTroikaGlyphBounds / aTroikaGlyphIndex（/Color）的 GL buffer 没人删（three 的 WebGLAttributes 以属性对象为键）。这里在替换 / 删除之前先 dispose 一次，让旧属性的 buffer 随事件释放；几何体会在下一次渲染时自动重新登记并重传，与 troika 自己那次 dispose 的效果一样。 */
{ const P = (GlyphsGeometry as any).prototype; if (!P.__glbufFix) { P.__glbufFix = true; const orig = P.updateAttributeData; P.updateAttributeData = function (this: THREE.BufferGeometry, name: string, arr: ArrayLike<number> | null, size: number) { const a = this.getAttribute(name) as THREE.BufferAttribute | undefined; if (a && (!arr || a.array.length !== arr.length)) this.dispose(); return orig.call(this, name, arr, size); }; } }
const NON_LATIN = /[^\u0000-\u024f\u2000-\u206f]/;
export const GOLD = 0xc8aa6e, GOLD_DIM = 0x785a28, BLUE = 0x0ac8b9, TEXT = 0xf0e6d2, TEXT_DIM = 0xa09b8c, RED = 0xe84057;

const panelVS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const panelFS = `
uniform vec2 uSize; uniform vec3 uTop; uniform vec3 uBottom; uniform vec3 uBorder; uniform float uRadius; uniform float uBorderW; uniform float uAlpha; uniform float uGlow;
varying vec2 vUv;
float sdRound(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q,0.0)) + min(max(q.x,q.y),0.0) - r; }
void main(){
  vec2 p = (vUv - 0.5) * uSize; float d = sdRound(p, uSize*0.5, uRadius);
  if (d > 0.5) discard;
  vec3 fill = mix(uBottom, uTop, vUv.y);
  float edge = smoothstep(-uBorderW-0.75, -uBorderW+0.25, d);
  vec3 col = mix(fill, uBorder, edge);
  col += uGlow * uBorder * smoothstep(-14.0, 0.0, d) * 0.35;
  float a = (1.0 - smoothstep(-0.5, 0.5, d)) * uAlpha;
  gl_FragColor = vec4(col, a);
}`;

/** 节点及所有父节点都可见 */
export function shown(o: THREE.Object3D | null) { for (; o; o = o.parent) if (!o.visible) return false; return true; }

/**
 * 场景/屏幕（M2 起）：一组 UI 节点，可整体显示/隐藏；按钮命中测试只认可见屏幕。
 * 用法：screen.build(() => { new Panel(...); new Button(...); })。UiLayer.show(name) 切换（加载 / 选英雄 / 对局 HUD / 结算；M2b 的登录 / 大厅 / 匹配复用）。
 */
export class Screen {
  readonly root = new THREE.Group();
  constructor(public ui: UiLayer, public name: string) { ui.root.add(this.root); ui.screens.set(name, this); }
  build<T>(fn: () => T): T { const prev = this.ui.parent; this.ui.parent = this.root; try { return fn(); } finally { this.ui.parent = prev; } }
  get visible() { return this.root.visible; }
  setVisible(v: boolean) { this.root.visible = v; return this; }
  /** 审查 P1-5：清屏时把本屏子树里的 UI 节点从 ui.nodes 摘掉并释放（troika 文字几何 / 面板材质 / 图标材质与自己克隆的贴图），再摘场景 */
  clear() {
    const ui = this.ui, root = this.root;
    for (const n of ui.nodes) for (let o: THREE.Object3D | null = n.obj; o; o = o.parent) if (o === root) { ui.nodes.delete(n); n.dispose(); break; }
    this.root.clear(); this.ui.buttons = this.ui.buttons.filter(b => { for (let o: THREE.Object3D | null = b.obj; o; o = o.parent) if (o === this.root) return false; return !!b.obj.parent; }); }
}

export interface Rect { x: number; y: number; w: number; h: number }
export abstract class UiNode {
  readonly obj = new THREE.Group();
  visible = true;
  constructor(public ui: UiLayer) { (ui.parent ?? ui.root).add(this.obj); ui.nodes.add(this); }
  setVisible(v: boolean) { this.visible = v; this.obj.visible = v; return this; }
  /** 摘掉节点。按钮还要从 UiLayer.buttons 摘掉，否则脱离场景的旧按钮仍会被点中（gap 商店第 4 批发现） */
  remove() { this.obj.removeFromParent(); this.ui.nodes.delete(this); const bs = this.ui.buttons; if (bs.length && (this as any) instanceof Button) this.ui.buttons = bs.filter(b => b !== (this as any)); }
  /** 审查 P1-5：释放本节点自己建的 GPU 资源（不摘场景、不碰共享缓存贴图）。Screen.clear() 调用；子类按需覆盖 */
  dispose() {}
}

export class Panel extends UiNode {
  mat: THREE.ShaderMaterial; mesh: THREE.Mesh;
  constructor(ui: UiLayer, public rect: Rect, opts: { top?: number; bottom?: number; border?: number; radius?: number; borderW?: number; alpha?: number; z?: number } = {}) {
    super(ui);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: panelVS, fragmentShader: panelFS, transparent: true, depthTest: false, depthWrite: false,
      uniforms: {
        uSize: { value: new THREE.Vector2(rect.w, rect.h) }, uTop: { value: new THREE.Color(opts.top ?? 0x0a1428) }, uBottom: { value: new THREE.Color(opts.bottom ?? 0x010a13) },
        uBorder: { value: new THREE.Color(opts.border ?? GOLD_DIM) }, uRadius: { value: opts.radius ?? 4 }, uBorderW: { value: opts.borderW ?? 1.5 }, uAlpha: { value: opts.alpha ?? 0.92 }, uGlow: { value: 0 },
      },
    });
    this.mesh = new THREE.Mesh(ui.unitPlane, this.mat); this.mesh.renderOrder = opts.z ?? 0; this.obj.add(this.mesh);
    this.layout(rect);
  }
  layout(r: Rect) { this.rect = r; this.mesh.scale.set(r.w, r.h, 1); this.mesh.position.set(r.x + r.w / 2, -(r.y + r.h / 2), 0); this.mat.uniforms.uSize.value.set(r.w, r.h); }
  setColors(top: number, bottom: number, border: number) { this.mat.uniforms.uTop.value.set(top); this.mat.uniforms.uBottom.value.set(bottom); this.mat.uniforms.uBorder.value.set(border); }
  dispose() { this.mat.dispose(); } // 审查 P1-5（unitPlane 几何是 UiLayer 共享的，不释放）
}

export class Label extends UiNode {
  text: any; font: string;
  constructor(ui: UiLayer, public x: number, public y: number, str: string, opts: { size?: number; color?: number; font?: string; anchorX?: 'left' | 'center' | 'right'; maxWidth?: number; overflowWrap?: 'normal' | 'break-word'; outlineWidth?: number | string; outlineColor?: number; z?: number; lineHeight?: number } = {}) {
    super(ui);
    const t = this.text = new Text();
    this.font = opts.font ?? FONT_CJK; t.font = this.font; t.fontSize = opts.size ?? 14; t.color = opts.color ?? TEXT; t.anchorX = opts.anchorX ?? 'left'; t.anchorY = 'top';
    if (opts.maxWidth) {
      t.maxWidth = opts.maxWidth;
      // 中文没有空格，默认 break-word 才能按 maxWidth 折行
      t.overflowWrap = opts.overflowWrap ?? 'break-word';
    }
    t.lineHeight = opts.lineHeight ?? 1.25;
    if (opts.outlineWidth != null) t.outlineWidth = opts.outlineWidth;
    if (opts.outlineColor != null) t.outlineColor = opts.outlineColor;
    t.renderOrder = (opts.z ?? 0) + 5; (t.material as THREE.Material).depthTest = false;
    t.position.set(x, -y, 0); this.obj.add(t);
    this.set(str);
  }
  set(str: string) {
    if (this.text.text !== str) { this.text.font = this.font !== FONT_CJK && NON_LATIN.test(str) ? FONT_CJK : this.font; this.text.text = str; this.ui.sync(this.text); }
    return this;
  }
  setColor(c: number) { this.text.color = c; return this; }
  /** 审查 P1-5：troika 每个 Text 独立的 GlyphsGeometry。
   *  r3 泄漏：troika 的 Text.dispose 只放几何，材质不放。每个 Label 的材质都是自己的：基础材质 _defaultMaterial 是 Text 第一次读 material 时 defaultMaterial.clone() 出来的，
   *  派生材质（text.material 返回的那个，开描边时还有一层 Object.create 的描边材质）也是按这个 Text 单独建的；本文件从不给 text.material 赋共享材质。
   *  释放基础材质时 troika 自己挂的监听会连带释放派生材质，派生材质再连带描边材质（troika-three-text Text.material getter）；只调 text.material.dispose() 会留下基础材质，开描边时它还是数组 */
  dispose() { this.text.dispose?.(); (this.text._defaultMaterial as THREE.Material | undefined)?.dispose(); }
  move(x: number, y: number) { this.x = x; this.y = y; this.text.position.set(x, -y, 0); }
  /** 同步完成后的排版包围盒（像素）；尚未就绪则返回 null */
  blockSize(): { w: number; h: number } | null {
    const b = this.text.textRenderInfo?.blockBounds as number[] | undefined;
    if (!b) return null;
    return { w: Math.max(0, b[2] - b[0]), h: Math.max(0, b[3] - b[1]) };
  }
}

const TIP_W = 280, TIP_PAD = 10, TIP_GAP = 6, TIP_MARGIN = 8;

function estimateWrapH(text: string, maxW: number, fontSize: number, lineHeight: number) {
  const cpl = Math.max(1, Math.floor(maxW / fontSize));
  let lines = 0;
  for (const para of text.split('\n')) lines += Math.max(1, Math.ceil([...(para || ' ')].length / cpl));
  return lines * fontSize * lineHeight;
}

/** 悬停提示：正文按底板宽度换行，高度随排版变化，靠近屏幕边缘时不上/不下/不右出屏。 */
export function placeHoverTip(ui: UiLayer, tip: { bg: Panel; title: Label; body: Label }, title: string, body: string, anchor: Rect) {
  const innerW = TIP_W - TIP_PAD * 2;
  tip.title.set(title); tip.body.set(body);
  const titleH = tip.title.blockSize()?.h || 18;
  const bodyH = tip.body.blockSize()?.h || estimateWrapH(body, innerW, tip.body.text.fontSize ?? 12, tip.body.text.lineHeight ?? 1.35);
  const th = TIP_PAD + titleH + TIP_GAP + bodyH + TIP_PAD;
  const sw = ui.width, sh = ui.height;
  let tx = anchor.x, ty = anchor.y - th - TIP_MARGIN;
  if (ty < TIP_MARGIN) ty = anchor.y + anchor.h + TIP_MARGIN;
  if (ty + th > sh - TIP_MARGIN) ty = Math.max(TIP_MARGIN, sh - TIP_MARGIN - th);
  if (tx + TIP_W > sw - TIP_MARGIN) tx = Math.max(TIP_MARGIN, sw - TIP_MARGIN - TIP_W);
  if (tx < TIP_MARGIN) tx = TIP_MARGIN;
  tip.bg.layout({ x: tx, y: ty, w: TIP_W, h: th });
  tip.title.move(tx + TIP_PAD, ty + TIP_PAD);
  tip.body.move(tx + TIP_PAD, ty + TIP_PAD + titleH + TIP_GAP);
  tip.bg.setVisible(true); tip.title.setVisible(true); tip.body.setVisible(true);
}

export type Fit = 'stretch' | 'cover' | 'contain';
/** 贴图节点：图标 / 背景图 / 按钮切图 / 视频（video 元素只作纹理源，不进 DOM）。fit=cover 等比铺满裁切；gray=去色；round=圆形裁切 */
export class Icon extends UiNode {
  mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; url = '';
  /** 审查 P1-5：mat.map 是本节点自己 clone 出来的（cover / contain / crop），dispose 时可以释放；stretch 直接用共享缓存贴图，绝不释放 */
  private ownMap = false;
  /** r3 alloc_p3：cover / contain / crop 的克隆改从 ui.iconTex 按（源图 + 偏移 / 缩放）共享取用；视频和尺寸未知的图仍走上面 ownMap 自己克隆 */
  private ent: IconTexEntry | null = null; private gone = false;
  /** gap/rift_only ②：贴图没到之前的骨架块（只在 ui.skelOn() 为真时建；见 skeleton.ts） */
  skel?: Skel;
  uni = { uGray: { value: 0 }, uRound: { value: 0 } };
  video?: HTMLVideoElement;
  constructor(ui: UiLayer, public rect: Rect, url: string | null, z = 2, public opts: { fit?: Fit; round?: boolean; opacity?: number; gray?: boolean; crop?: [number, number, number, number]; noSkel?: boolean } = {}) {
    super(ui);
    this.mat = new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, color: 0xffffff, opacity: opts.opacity ?? 1 });
    this.uni.uRound.value = opts.round ? 1 : 0; this.uni.uGray.value = opts.gray ? 1 : 0;
    this.mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, this.uni);
      sh.fragmentShader = 'uniform float uGray; uniform float uRound;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        #ifdef USE_MAP
        if (uRound > 0.5) { float rr = length(vMapUv - 0.5); if (rr > 0.5) discard; diffuseColor.a *= 1.0 - smoothstep(0.48, 0.5, rr); }
        #endif
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)) * 0.8), uGray);`);
    };
    this.mat.customProgramCacheKey = () => 'uiicon';
    this.mesh = new THREE.Mesh(ui.unitPlane, this.mat); this.mesh.renderOrder = z; this.obj.add(this.mesh);
    this.layout(rect);
    if (url) this.setUrl(url); else this.mesh.visible = false; // video_pixel_1to1_v6：没给图的 Icon（选人页 H.splash 等）不再画一整块白（之前选人页整屏叠 8% 白雾）；setTexture 时再显示
  }
  layout(r: Rect) { this.rect = r; this.mesh.scale.set(r.w, r.h, 1); this.mesh.position.set(r.x + r.w / 2, -(r.y + r.h / 2), 0); this.skel?.layout(r); this.applyFit(); return this; }
  setUrl(url: string) {
    if (url === this.url && this.mat.map) return this; this.url = url;
    if (!this.mat.map && !this.ui.skelOn?.()) this.mesh.visible = false; // full_playtest_v4：没开骨架时，贴图到之前不画本体（没贴图的 MeshBasicMaterial 是一整块白，页面切换首帧闪白 / 灰方块）
    if (!this.mat.map && this.ui.skelOn?.()) this.skelStart(); // gap/rift_only ②
    if (!this.mat.map && !this.skel) this.mesh.visible = false; // full_playtest_v4：noSkel 的图标同样不先画白块：先开骨架；贴图已缓存 / 已失败时下面的回调同步关掉（不会闪）
    this.ui.tex(url, tex => { if (this.url !== url) return; this.setTexture(tex); }, () => { if (this.url === url) { this.skelStop(); if (!this.mat.map) this.mesh.visible = false; } });
    return this;
  }
  /** 骨架开 / 关：开着时本体网格不画（没贴图的 MeshBasicMaterial 是一块白），贴图到了或加载失败就关（失败时同以前） */
  skelStart() {
    if (this.skel || this.opts.noSkel) return this; const fr = this.ui.fullRect();
    this.skel = new Skel(this.obj, this.ui.unitPlane, this.rect, this.mesh.renderOrder, !!this.opts.round, this.rect.w * this.rect.h >= 0.5 * fr.w * fr.h); this.mesh.visible = false; return this;
  }
  skelStop() { if (!this.skel) return this; this.skel.remove(); this.skel = undefined; this.mesh.visible = !!this.mat.map; return this; } // video_pixel_1to1_v6：贴图加载失败 / 超时也不露白块（选人页召唤师技能 D/F 白方块），保持透明
  setTexture(tex: THREE.Texture) {
    if (this.gone) return this; // r3 alloc_p3：已释放的节点（重建前发出的贴图加载回调晚到）不再取克隆，否则共享表里的引用永远还不回来
    this.skelStop(); this.mesh.visible = true;
    const fit = this.opts.fit ?? 'stretch';
    // 审查 P1-7：不再设 map.needsUpdate（stretch 时那是共享缓存贴图，每次都会整张重传；克隆用 cloneShared 不动源图版本）。贴图首次上传由 TextureLoader / CanvasTexture 自己置位
    const prev = this.ownMap ? this.mat.map : null; const own = !(fit === 'stretch' && !this.opts.crop);
    const prevEnt = this.ent; const fk = own && !(tex as any).isVideoTexture ? this.fitOf(tex) : null;
    if (fk) { // r3 alloc_p3：同源图同裁切参数的图标共用一张克隆（HUD 重建 / 商店列表重绘时新节点直接拿回旧的，不再每个节点 clone 一张）
      this.ent = prevEnt && prevEnt.src === tex && prevEnt.key === fk.key ? prevEnt : this.ui.iconTex.acquire(tex, fk.key, t => Icon.put(t, fk.v));
      this.mat.map = this.ent.tex; this.ownMap = false;
    } else { this.ent = null; this.mat.map = own ? cloneShared(tex) : tex; this.ownMap = own; }
    if (prevEnt && prevEnt !== this.ent) this.ui.iconTex.release(prevEnt);
    if (prev && prev !== this.mat.map) prev.dispose(); // 换图时释放上一张自己的克隆（克隆按引用计数共享 GL 纹理，不影响原图）
    this.mat.needsUpdate = true; this.applyFit(); return this;
  }
  /** 视频纹理（排队循环动画）：静音循环播放，video 元素不挂到页面上 */
  setVideo(url: string) {
    const v = this.video = document.createElement('video'); v.src = url; v.muted = true; v.loop = true; v.playsInline = true; v.crossOrigin = 'anonymous'; v.preload = 'auto';
    void v.play().catch(() => {});
    const t = new THREE.VideoTexture(v); t.colorSpace = THREE.NoColorSpace; t.minFilter = THREE.LinearFilter; this.url = url;
    // 第一帧解码出来之前保留原来的静态图（例如排队面板的 static_queue_delay_bg），避免黑块
    const on = () => { if (this.url === url) this.setTexture(t); };
    if (v.readyState >= 2) on(); else v.addEventListener('loadeddata', on, { once: true });
    return this;
  }
  /** cover / contain / crop 的 [repeat.x, repeat.y, offset.x, offset.y]（源图尺寸未知 = null，同以前不改）。key 就是这 4 个数，相同即贴图状态相同 */
  private fitOf(t: THREE.Texture): { v: number[]; key: string } | null {
    const fit = this.opts.fit ?? 'stretch'; const cr = this.opts.crop; if (fit === 'stretch' && !cr) return null;
    const img: any = t.image; const iw = img?.videoWidth || img?.width, ih = img?.videoHeight || img?.height; if (!iw || !ih) return null;
    // crop = 源图里的子区域 [x0, y0, x1, y1]（0~1，左上为原点），例如去掉客户端背景图里留给侧栏的暗色区域
    const [x0, y0, x1, y1] = cr ?? [0, 0, 1, 1]; const cw = x1 - x0, ch = y1 - y0;
    const ra = fit === 'cover' ? (this.rect.w / this.rect.h) / ((iw * cw) / (ih * ch)) : 1;
    const v = ra > 1 ? [cw, ch / ra, x0, 1 - y1 + (ch - ch / ra) / 2] : [cw * ra, ch, x0 + (cw - cw * ra) / 2, 1 - y1];
    return { v, key: v[0] + ',' + v[1] + ',' + v[2] + ',' + v[3] };
  }
  private static put(t: THREE.Texture, v: number[]) { t.repeat.set(v[0], v[1]); t.offset.set(v[2], v[3]); }
  private applyFit() {
    const t = this.mat?.map; if (!t) return; const f = this.fitOf(t); if (!f) return;
    // 审查 P1-7：repeat / offset 只进 uvTransform（matrixAutoUpdate，渲染时自动 updateMatrix），不需要 needsUpdate 重传源图
    const e = this.ent; if (!e || t !== e.tex) { Icon.put(t, f.v); return; } // 自己克隆的（视频）/ 外部换过的 map：同以前直接改
    if (e.key === f.key) return;
    // 共享克隆换参数（MeterFill 改裁切、cover 图标改宽高比）：只有自己在用就原地改，否则换一张（不动别人的）
    if (this.ui.iconTex.rekey(e, f.key)) { Icon.put(t, f.v); return; }
    this.ent = this.ui.iconTex.acquire(e.src, f.key, n => Icon.put(n, f.v)); this.mat.map = this.ent.tex; this.ui.iconTex.release(e);
  }
  setDim(d: boolean) { this.mat.color.setScalar(d ? 0.45 : 1); return this; }
  setGray(g: boolean) { this.uni.uGray.value = g ? 1 : 0; return this; }
  setOpacity(a: number) { this.mat.opacity = a; return this; }
  dispose() { if (this.video) { this.video.pause(); this.video.removeAttribute('src'); this.video.load(); } this.skel?.remove(); this.skel = undefined; if (this.ownMap && this.mat.map) this.mat.map.dispose(); this.ownMap = false; if (this.ent) { this.ui.iconTex.release(this.ent); this.ent = null; } this.gone = true; this.mat.dispose(); } // 审查 P1-5：材质 + 自己克隆的贴图
}

export class Button extends UiNode {
  panel: Panel; label?: Label; icon?: Icon; sub?: Label; skinIcon?: Icon;
  active = false; hover = false; enabled = true;
  constructor(ui: UiLayer, public rect: Rect, text: string, public onClick: () => void, public opts: { icon?: string; size?: number; font?: string; z?: number; sub?: string; keyHint?: string; color?: number; skin?: { normal: string; hover?: string; pressed?: string; disabled?: string }; snd?: string | null; drag?: (x: number, y: number) => void } = {}) {
    super(ui);
    const z = opts.z ?? 10;
    this.panel = new Panel(ui, rect, { radius: 3, z }); this.obj.add(this.panel.obj);
    if (opts.skin) { this.panel.mesh.visible = false; this.skinIcon = new Icon(ui, rect, opts.skin.normal, z); this.obj.add(this.skinIcon.obj); Object.values(opts.skin).forEach(u => u && ui.tex(u, () => {})); }
    if (opts.icon !== undefined) {
      const s = rect.h - 8; this.icon = new Icon(ui, { x: rect.x + 4, y: rect.y + 4, w: s, h: s }, opts.icon || null, z + 1); this.obj.add(this.icon.obj);
      if (text) { this.label = new Label(ui, rect.x + s + 12, rect.y + rect.h / 2 - (opts.sub ? 17 : 9), text, { size: opts.size ?? 15, font: opts.font, z: z + 2 }); this.obj.add(this.label.obj); }
      if (opts.sub) { this.sub = new Label(ui, rect.x + s + 12, rect.y + rect.h / 2 + 2, opts.sub, { size: 12, color: TEXT_DIM, z: z + 2 }); this.obj.add(this.sub.obj); }
    } else if (text) {
      const size = opts.size ?? 15;
      this.label = new Label(ui, rect.x + rect.w / 2, rect.y + rect.h / 2 - size * 0.62, text, { size, font: opts.font, anchorX: 'center', z: z + 2 }); this.obj.add(this.label.obj);
    }
    if (opts.keyHint) { const k = new Label(ui, rect.x + rect.w - 5, rect.y + rect.h - 17, opts.keyHint, { size: 12, font: FONT_TITLE, color: GOLD, anchorX: 'right', z: z + 3 }); this.obj.add(k.obj); }
    ui.buttons.push(this); this.refresh();
  }
  setActive(a: boolean) { this.active = a; this.refresh(); return this; }
  refresh() {
    const p = this.panel; const sk = this.opts.skin;
    if (sk && this.skinIcon) {
      this.skinIcon.setUrl(!this.enabled ? sk.disabled ?? sk.normal : this.active ? sk.pressed ?? sk.hover ?? sk.normal : this.hover ? sk.hover ?? sk.normal : sk.normal);
      this.skinIcon.setGray(!this.enabled && !sk.disabled);
      this.label?.setColor(this.enabled ? (this.hover ? 0xffffff : this.opts.color ?? 0xf0e6d2) : 0x5b5a56); return;
    }
    if (!this.enabled) p.setColors(0x0a0f17, 0x05080c, 0x2a2a2a);
    else if (this.active) p.setColors(0x1e3a4a, 0x0a1e28, GOLD);
    else if (this.hover) p.setColors(0x1a2a3a, 0x0a141e, 0xc8aa6e);
    else p.setColors(0x0f1a26, 0x050b12, GOLD_DIM);
    p.mat.uniforms.uGlow.value = this.active ? 1 : this.hover ? 0.5 : 0;
    this.label?.setColor(this.enabled ? (this.active ? 0xf0e6d2 : 0xcdbe91) : 0x5b5a56);
    this.icon?.setDim(!this.enabled);
  }
  contains(px: number, py: number) { const r = this.rect; return shown(this.obj) && this.enabled && px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h; }
  setEnabled(e: boolean) { if (this.enabled !== e) { this.enabled = e; this.refresh(); } return this; }
}

/** 审查 P1-6：整屏底图（/ref/** 下文件名含 bg_ 或以 header 开头、客户端结算 postgame/background）：按 1:1 左右显示，不生成 mip 链（省约 1/3 显存） */
export const FULLSCREEN_TEX = /^\/ref\/(?:[^?#]*\/)?(?:[^/]*(?:^|_)bg_[^/]*|bg_[^/]*|header[^/]*)$|\/frontend\/postgame\/background\.[a-z]+$/i;
/** 审查 P1-6：进局时释放的前端流程贴图（大厅 / 房间 / 选位 / 匹配确认 / 模式 / 主页 / 王者风格前端页 / 结算头图 / 客户端结算底图）。
 *  只列前端专用目录：/ref/hud、/ref/pages/{shop,sb,status,ping,vote}、/ref/gameplay1 等对局里还在用的不放（放了也只是多传一次，但会重复加载） */
export const LOBBY_TEX = /^\/ref\/(?:room|role|lobby|home|accept|mode|wr|pages\/end)\/|^\/riot\/frontend\/postgame\/background\./;
/** r3 alloc_p3：Icon 的克隆贴图共享表（源图 → 偏移 / 缩放 key → 克隆）。引用数归零先放进 idle，下一次 UiLayer.render 再 dispose，
 *  这样 HUD 重建 / 商店列表重绘（先释放旧节点、再建新节点、同一帧内）能直接拿回同一张克隆，不再每次新建 Texture。
 *  克隆用 cloneShared（共享源图 GL 纹理，按引用计数），dispose 克隆不影响源图和别的克隆 */
export interface IconTexEntry { tex: THREE.Texture; src: THREE.Texture; key: string; refs: number }
export class IconTexCache {
  private bySrc = new Map<THREE.Texture, Map<string, IconTexEntry>>();
  private idle = new Set<IconTexEntry>();
  /** 只读统计：新建克隆 / 复用 / 原地改参数 / 释放 */
  stats = { clones: 0, reused: 0, rekeyed: 0, disposed: 0 };
  get size() { let n = 0; for (const m of this.bySrc.values()) n += m.size; return n; }
  get idleSize() { return this.idle.size; }
  acquire(src: THREE.Texture, key: string, init: (t: THREE.Texture) => void): IconTexEntry {
    let m = this.bySrc.get(src); const e0 = m?.get(key);
    if (e0) { e0.refs++; this.idle.delete(e0); this.stats.reused++; return e0; }
    const tex = cloneShared(src); init(tex); const e: IconTexEntry = { tex, src, key, refs: 1 };
    if (!m) this.bySrc.set(src, m = new Map()); m.set(key, e); this.stats.clones++; return e;
  }
  release(e: IconTexEntry) { if (e.refs > 0 && --e.refs === 0) this.idle.add(e); }
  /** 只有一个引用时原地改 key（调用方随后改贴图参数），返回 true。新 key 已有别的克隆时本条目不登记（只归这一个图标，释放时照常 dispose），
   *  免得血条之类每帧改裁切的图标在“和别人相同 / 不同”之间来回切时反复新建克隆 */
  rekey(e: IconTexEntry, key: string): boolean {
    if (e.refs !== 1) return false; const m = this.bySrc.get(e.src);
    if (m && m.get(e.key) === e) m.delete(e.key);
    e.key = key; if (m && !m.has(key)) m.set(key, e); this.stats.rekeyed++; return true;
  }
  /** 释放引用数为 0 的克隆（UiLayer.render 每帧调；平时 idle 为空，开销只是一次 size 判断） */
  flush() {
    if (!this.idle.size) return;
    for (const e of this.idle) { if (e.refs) continue; const m = this.bySrc.get(e.src); if (m?.get(e.key) === e) { m.delete(e.key); if (!m.size) this.bySrc.delete(e.src); } e.tex.dispose(); this.stats.disposed++; }
    this.idle.clear();
  }
}

export class UiLayer {
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(0, 1, 0, -1, -100, 100);
  root = new THREE.Group();
  unitPlane = new THREE.PlaneGeometry(1, 1);
  texLoader = new THREE.TextureLoader();
  private texCache = new Map<string, { tex?: THREE.Texture; cbs: ((t: THREE.Texture) => void)[]; errs: (() => void)[]; failed?: boolean }>();
  /** 只读统计（__game.perf()）：贴图缓存条目数 */
  get texCacheSize() { return this.texCache.size; }
  /**
   * 审查 P1-6：释放缓存里 URL 匹配的贴图（字符串 = 前缀；正则 = test）：tex.dispose() 释放显存并从缓存删掉，返回释放张数。
   * 还在加载 / 加载失败的条目不动。仍挂着这张图的节点下次渲染会自动重新上传（three 对已 dispose 的贴图重新初始化），新节点按 URL 重新加载。
   */
  releaseTex(match: string | RegExp): number {
    let n = 0;
    for (const [url, e] of this.texCache) { if (!e.tex || !(typeof match === 'string' ? url.startsWith(match) : match.test(url))) continue; e.tex.dispose(); this.texCache.delete(url); n++; }
    return n;
  }
  /** r3 整局回大厅泄漏（gpu_fullmatch）：记下当前缓存里的 URL（第一次开局前调用一次 = 前台 / 大厅自己的图）；unloadSince 回大厅时把这之后加载的（局内英雄 / 技能 / 装备 / 结算图标等，每局阵容不同会一直累加）的 GPU 纹理释放 */
  texMark(): Set<string> { return new Set(this.texCache.keys()); }
  /** 只 dispose（释放 GL 纹理），缓存条目和图片留着：还挂着它的常驻节点（局内 HUD 等）下次渲染时 three 自动重新上传，下次回大厅再释放，读数每局一致。返回释放张数 */
  unloadSince(mark: Set<string>): number {
    let n = 0;
    for (const [url, e] of this.texCache) { if (mark.has(url) || !e.tex) continue; e.tex.dispose(); n++; }
    return n;
  }
  /** 贴图缓存：同一 URL 只加载一次；加载中的计入 pending（截图前 idle() 等它们） */
  tex(url: string, cb: (t: THREE.Texture) => void, onErr?: () => void) {
    let e = this.texCache.get(url);
    if (e?.tex) { cb(e.tex); return; }
    if (e?.failed) { onErr?.(); return; }
    if (e) { e.cbs.push(cb); if (onErr) e.errs.push(onErr); return; }
    e = { cbs: [cb], errs: onErr ? [onErr] : [] }; this.texCache.set(url, e); this.pending++;
    const done = () => { this.pending--; };
    this.texLoader.load(url, t => { t.colorSpace = THREE.NoColorSpace; if (FULLSCREEN_TEX.test(url)) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; } /* 审查 P1-6 */ e!.tex = t; e!.cbs.forEach(f => f(t)); e!.cbs = []; e!.errs = []; done(); }, undefined, () => { console.warn('[ui] 贴图拿不到', url); this.missing.add(url); e!.failed = true; e!.errs.forEach(f => f()); e!.errs = []; done(); });
  }
  /** gap/rift_only ②：骨架屏开关（gameApp 只给峡谷 + 触屏 + 前端流程装；不装 = 不建骨架，行为同以前） */
  skelOn?: () => boolean;
  missing = new Set<string>();
  /** 审查 P1-5：Set（remove O(1)；Screen.clear 会摘掉并释放本屏节点） */
  nodes = new Set<UiNode>();
  /** r3 alloc_p3：图标克隆贴图共享表（见 IconTexCache） */
  iconTex = new IconTexCache();
  buttons: Button[] = [];
  /** 音效钩子（audio 层挂上）：按钮点击 / 悬停；任意按下（浏览器要求手势后才能出声） */
  onSound?: (b: Button, kind: 'click' | 'hover') => void; onPointer?: () => void;
  private dragging: Button | null = null;
  pending = 0;
  width = 1; height = 1;
  parent: THREE.Object3D | null = null;
  screens = new Map<string, Screen>();
  /** 只显示指定屏幕（其它屏幕隐藏；不属于任何屏幕的节点不受影响） */
  show(...names: string[]) { for (const [n, s] of this.screens) s.setVisible(names.includes(n)); }
  constructor(private canvas: HTMLCanvasElement) {
    this.scene.add(this.root);
    canvas.addEventListener('pointermove', e => this.onMove(e));
    canvas.addEventListener('pointerdown', e => this.onDown(e), { capture: true });
    window.addEventListener('pointerup', () => (this.dragging = null));
  }
  resize(w: number, h: number) { this.frame = null; this.width = w; this.height = h; this.camera.left = 0; this.camera.top = 0; this.camera.right = w; this.camera.bottom = -h; this.camera.updateProjectionMatrix(); }
  /**
   * 手机版 M2c：界面坐标 ≠ 画布 CSS 像素时的视窗（只有触屏的前端流程用；桌面和对局里 frame = null，走上面的 resize，行为不变）。
   * 界面坐标 (0,0)–(lw,lh) 缩放 s 倍后放在画布 (ox, oy) 处（安全区里居中）；cw×ch = 画布 CSS 尺寸，画布其余部分照常清屏。
   */
  frame: { ox: number; oy: number; s: number; cw: number; ch: number } | null = null;
  fit(cw: number, ch: number, lw: number, lh: number, ox: number, oy: number, s: number) {
    this.frame = { ox, oy, s, cw, ch }; this.width = lw; this.height = lh;
    const c = this.camera; c.left = -ox / s; c.right = (cw - ox) / s; c.top = oy / s; c.bottom = -(ch - oy) / s; c.updateProjectionMatrix();
  }
  /** 整块画布在界面坐标里的矩形（背景铺满用；frame = null 时就是 (0,0,width,height)） */
  fullRect(): Rect { const f = this.frame; return f ? { x: -f.ox / f.s, y: -f.oy / f.s, w: f.cw / f.s, h: f.ch / f.s } : { x: 0, y: 0, w: this.width, h: this.height }; }
  /** 屏幕坐标（clientX/Y）→ 界面坐标 */
  clientToUi(x: number, y: number): [number, number] {
    const r = this.canvas.getBoundingClientRect(); const f = this.frame;
    if (f) return [(x - r.left - f.ox) / f.s, (y - r.top - f.oy) / f.s];
    return [(x - r.left) * (this.width / r.width), (y - r.top) * (this.height / r.height)];
  }
  /** 界面坐标 → 屏幕坐标（自测脚本点按用） */
  uiToClient(x: number, y: number): [number, number] {
    const r = this.canvas.getBoundingClientRect(); const f = this.frame;
    if (f) return [r.left + f.ox + x * f.s, r.top + f.oy + y * f.s];
    return [r.left + x * (r.width / this.width), r.top + y * (r.height / this.height)];
  }
  sync(t: any) { if (!t._needsSync) return; this.pending++; let done = false; t.sync(() => { if (!done) { done = true; this.pending--; } }); }
  /** 等所有字体和图标就绪（截图用） */
  async idle(timeoutMs = 20000) { const t0 = performance.now(); while (this.pending > 0 && performance.now() - t0 < timeoutMs) await new Promise(r => setTimeout(r, 50)); return this.pending === 0; }
  private toUi(e: PointerEvent) { return this.clientToUi(e.clientX, e.clientY); }
  hit(px: number, py: number) { for (let i = this.buttons.length - 1; i >= 0; i--) if (this.buttons[i].contains(px, py)) return this.buttons[i]; return null; }
  /** UI 命中优先：命中按钮时吞掉事件，世界层（OrbitControls）收不到 */
  private onDown(e: PointerEvent) {
    this.onPointer?.(); const [x, y] = this.toUi(e); const b = this.hit(x, y);
    if (b) { e.stopImmediatePropagation(); e.preventDefault(); if (b.opts.drag) { this.dragging = b; b.opts.drag(x, y); } this.onSound?.(b, 'click'); b.onClick(); }
  }
  private onMove(e: PointerEvent) {
    const [x, y] = this.toUi(e); if (this.dragging) { this.dragging.opts.drag?.(x, y); return; }
    const b = this.hit(x, y); for (const bt of this.buttons) { const h = bt === b; if (bt.hover !== h) { bt.hover = h; if (shown(bt.obj)) { bt.refresh(); if (h) this.onSound?.(bt, 'hover'); } } } this.canvas.style.cursor = b ? 'pointer' : 'default';
  }
  /** wr_ui polish1：每帧画 UI 前的钩子（峡谷手机端 3D 英雄舞台渲染到离屏纹理、流光粒子推进）；空数组 = 行为不变（大乱斗 / 桌面 / 对局内从不注册） */
  pre: ((r: THREE.WebGLRenderer) => void)[] = [];
  render(renderer: THREE.WebGLRenderer) { this.iconTex.flush(); if (this.pre.length) for (const f of this.pre.slice()) f(renderer); if (this.skelOn) skelTick(renderer); renderer.autoClear = false; renderer.clearDepth(); renderer.render(this.scene, this.camera); renderer.autoClear = true; }
}
