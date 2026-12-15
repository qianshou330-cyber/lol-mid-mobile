/**
 * gap/wr_ui batch1a：峡谷手机端「主菜单 / 商城精选 / 选模式 / 匹配确认」按 Interface In Game 的 Wild Rift 截图重排（牵手 12-11 14:15 批准）。
 * 只有峡谷 + 触屏横屏走这里；大乱斗 / 桌面一行不走（front.ts 里都在 this.m && this.classic 分支下调用）。
 * 参考图：/workspace/share/aram3d/gaps/wr_ui/refs/（16_main-menu / 11_featured / 08_change-mode / 17_match-found-2 抽帧；第三方截图，只用于对照，不进 git、不进包）。
 *
 * 坐标：参考图 3840×2160 按高度缩到「参考空间」698.7×393（tools/wr_ui/measure 网格目测，±2）。参考机没有刘海，我们左右各留 59 安全区：
 *   X(x) = 画布左缘 + (59 + x × 734 / 698.7) × 画布宽 / 852，Y(y) = 画布上缘 + y × 画布高 / 393，K(v) = v × min(...)。
 *   铺满整屏的底图 / 压暗 / 底栏按整块画布 fullRect 摆。命中区 ≥ 44×44。
 * 图形：图标一律程序画（内联 SVG，金色线框，自己画的，不描原图）；人物 / 英雄原画一概不画，中间用我们已有的清晰峡谷原画（不再用糊掉的裁图）。
 * 素材：排位徽章 /ref/wr/rank_*.png（GitHub TheePepS/League_Of_Legends_Assets 单张，不进 git，缺图时退回程序画的盾形）。
 * 文字全部中文。和 front.ts 的接口：H.home.start / H.mode.enter / H.lobby.rc.* 与旧页同名同结构。
 */
import { Screen, Panel, Label, Button, Icon, FONT_TITLE } from '../ui/ui';
import { champTex as champIconTex } from './champLoadTex'; // pixel_fix_v3 P2-4：大厅头像 = 英雄头像
import { FRONT_TEX, RIFT_TEX, SELECT } from './front';
import { STORE_TEX } from './store';
import { COL_TEX } from './collection';
import { load as loadWallet, ensure } from './wallet';
import { FONT_CJK_BOLD } from './frontHome';
import { stub } from './frontMobileRift';
import { WRStage, stage3d } from './wrStage3d'; // release_full P1-4：备战页已锁定英雄的 3D 全身模型
import { hexP, hex, HexPanel, MetalText, solidIcon, glow, radial, EnergyRing, Dust, metalBorder, blurInto, pageEnter, goldLine, onTick, type HexKind, type MetalOpts } from '../ui/touch/wrStyle'; // polish1：海克斯控件 / 金属字 / 立体图标 / 光效

type F = any;
const RF = '/riot/frontend/rift/';
/** 主菜单中间的清晰底图（1280×720 原画：悬崖上的峡谷）。旧主页的 /ref/home/bg_home.jpg 是从录屏裁的，发糊，不再用 */
export const WR_TEX = { homeBg: RF + 'champ-select-planning-intro.jpg', storeBg: RF + 'gameflow-background.jpg', modeBg: RF + 'gameflow-background-dark.jpg', rankIron: '/ref/wr/rank_iron_icon.png' };
export const C = { gold: 0xc8aa6e, goldHi: 0xf0e6d2, goldDim: 0x785a28, white: 0xf0f0ea, dim: 0xa09b8c, cyan: 0x0ac8b9, blue: 0x1e9fe0, dark: 0x010a13 };
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** 参考空间（698.7×393）→ 界面坐标 */
export function wrMap(f: F) {
  const fr = f.ui.fullRect(); const kx = fr.w / 852, ky = fr.h / 393, s = 734 / 698.7;
  const X = (x: number) => fr.x + (59 + x * s) * kx, Y = (y: number) => fr.y + y * ky, k = Math.min(kx * s, ky), K = (v: number) => v * k;
  const R = (x0: number, y0: number, x1: number, y1: number) => ({ x: X(x0), y: Y(y0), w: X(x1) - X(x0), h: Y(y1) - Y(y0) });
  /** 以 (cx, cy) 为中心、边长 d（参考空间）的正方形（圆形元素用这个，不受横向拉伸影响） */
  const Q = (cx: number, cy: number, d: number) => ({ x: X(cx) - K(d) / 2, y: Y(cy) - K(d) / 2, w: K(d), h: K(d) });
  /** 横向贴整块画布边缘的条（x 按画布 0–852） */
  const FX = (y0: number, y1: number) => ({ x: fr.x, y: Y(y0), w: fr.w, h: Y(y1) - Y(y0) });
  return { fr, X, Y, K, R, Q, FX, k };
}
/** 文字：给字形竖直中心 cy（参考空间）、字号；中文用方正大黑（同 frontHome.txt 的做法），拉丁用 Beaufort */
export function wt(f: F, x: number, cy: number, s: string, size: number, color: number, o: any = {}) {
  const { X, Y, K } = wrMap(f); const fs = K(size); const cjk = /[\u3000-\u9fff\uff00-\uffef]/.test(s); const font = o.font ?? (cjk ? FONT_CJK_BOLD : FONT_TITLE);
  const { font: _f, ls, ...oo } = o;
  const l = new Label(f.ui, X(x), Y(cy) - fs * 0.625, s, { size: fs, color, z: 6, ...oo, font: font === FONT_CJK_BOLD ? undefined : font });
  if (font === FONT_CJK_BOLD) { l.font = font; l.text.font = font; f.ui.sync(l.text); }
  if (ls) l.text.letterSpacing = ls;
  return l;
}
/** 改字（方正大黑的 Label 不能走 Label.set：会换回 Noto） */
export function setT(f: F, l: any, s: string) { if (l.text.text !== s) { if (/[^\x00-\u024f\u2000-\u206f]/.test(s) && !/fzdhtk|notosanscjk/.test(l.text.font ?? '')) { l.font = FONT_CJK_BOLD; l.text.font = FONT_CJK_BOLD; } l.text.text = s; f.ui.sync(l.text); } } // 空串建的 Label 默认 Beaufort（无中文）：改中文前先换方正大黑，否则 troika 去外网拉兜底字体卡住
/** 透明命中区（≥44），按下时在可见范围压一层半透明黑 140ms */
export function hitW(f: F, cx: number, cy: number, w: number, h: number, fn: () => void, name: string, snd: string | null = 'grid', round = false) {
  const { X, Y, K, k } = wrMap(f); const pw = K(w), ph = K(h), W = Math.max(44, pw), Hh = Math.max(44, ph);
  const press = new Panel(f.ui, { x: X(cx) - pw / 2, y: Y(cy) - ph / 2, w: pw, h: ph }, { radius: round ? Math.min(pw, ph) / 2 : 3 * k, top: 0, bottom: 0, border: 0, borderW: 0, alpha: 0.3, z: 30 });
  press.setVisible(false); let tm: any = 0;
  const b: any = new Button(f.ui, { x: X(cx) - W / 2, y: Y(cy) - Hh / 2, w: W, h: Hh }, '', () => { press.setVisible(true); clearTimeout(tm); tm = setTimeout(() => press.setVisible(false), 140); fn(); }, { snd, z: 31 });
  b.panel.mesh.visible = false; b._name = name; b._press = press; return b;
}
/** 描边框（polish1：四条 1px 细 Panel → 一块只画框的 HexPanel：斜切角 + 金属渐变外框 + 暗槽 + 青色内线；亮色 = 选中态，带金色外辉） */
export function box(ui: any, r: any, color: number, w: number, z: number, noGlow = false) {
  const c = ((color >> 16) & 255) * 0.3 + ((color >> 8) & 255) * 0.59 + (color & 255) * 0.11; const sel = c > 150 && !noGlow; // pixel_fix_v5：noGlow = 只亮边框、不带金色外辉 / 青色内线
  const m = Math.min(r.w, r.h); const h = hex(ui, r, sel ? 'frameSel' : 'frame', { z, bw: Math.max(1.3, w * 1.2), cut: Math.max(2.5, Math.min(8, m * 0.18)), pad: sel ? Math.max(6, Math.min(14, m * 0.3)) : 2 });
  if (!sel) metalBorder(h, color, 0.45);
  const ps = [h];
  return { ps, setVisible(v: boolean) { ps.forEach(p => p.setVisible(v)); return this; } };
}
export const P = (ui: any, r: any, top: number, bottom: number, alpha: number, z: number, o: any = {}): any => hexP(ui, r, { radius: 0, top, bottom, border: o.border ?? top, borderW: o.borderW ?? 0, alpha, z, ...o });

/** polish1：金属渐变大字（参考空间坐标，同 wt：x 锚点、cy 字形竖直中心、size 字号） */
export function mt(f: F, x: number, cy: number, s: string, size: number, o: Partial<MetalOpts> = {}) { const { X, Y, K } = wrMap(f); return new MetalText(f.ui, X(x), Y(cy), s, { ...o, size: K(size), maxW: o.maxW ? K(o.maxW) : undefined }); }
/** polish1：海克斯控件底板（参考空间矩形 x0,y0 – x1,y1） */
export function hb(f: F, x0: number, y0: number, x1: number, y1: number, kind: HexKind, o: any = {}) { const { R } = wrMap(f); return hex(f.ui, R(x0, y0, x1, y1), kind, o); }

// ---------------- 程序画的图标（64×64 视口，金色线框；自己画的，不描原图） ----------------
/** polish1：64×64 视口的金色线框图标一律经 solidIcon 升级成实心立体图标（暗金实心底 + 渐变金属线 + 高光 + 投影）；其它视口（圆环 / 装饰 / 渐变）原样 */
export const svg = (body: string, vb = '0 0 64 64', w = 128, h = 128) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${vb}" preserveAspectRatio="none" fill="none" stroke-linecap="round" stroke-linejoin="round">${vb === '0 0 64 64' ? solidIcon(body) : body}</svg>`);
const G = '#c8aa6e', GH = '#f0e6d2';
const st = (c = G, w = 4) => `stroke="${c}" stroke-width="${w}"`;
export const ICON = {
  gear: svg(`<circle cx="32" cy="32" r="9" ${st()}/><path d="M32 8v8M32 48v8M8 32h8M48 32h8M15 15l6 6M43 43l6 6M15 49l6-6M43 21l6-6" ${st(G, 5)}/><circle cx="32" cy="32" r="18" ${st(G, 4)}/>`),
  mail: svg(`<rect x="9" y="16" width="46" height="32" rx="3" ${st()}/><path d="M10 18l22 17 22-17" ${st()}/>`),
  tasks: svg(`<rect x="13" y="9" width="38" height="46" rx="3" ${st()}/><path d="M21 24l4 4 7-8M21 40l4 4 7-8M37 25h7M37 41h7" ${st(G, 3.5)}/>`),
  chat: svg(`<path d="M10 14h44v26H30l-11 9v-9h-9z" ${st()}/><path d="M20 27h24" ${st(G, 3.5)}/>`),
  friends: svg(`<circle cx="25" cy="22" r="8" ${st()}/><path d="M10 50c0-10 7-16 15-16s15 6 15 16" ${st()}/><circle cx="44" cy="24" r="6" ${st(G, 3.5)}/><path d="M42 34c7 0 12 5 12 14" ${st(G, 3.5)}/>`),
  wifi: svg(`<path d="M12 26c11-10 29-10 40 0M19 33c7-6 19-6 26 0M26 40c3-3 9-3 12 0" ${st('#3fd47a', 4.5)}/><circle cx="32" cy="46" r="2.5" fill="#3fd47a"/>`),
  battery: svg(`<rect x="12" y="22" width="36" height="20" rx="3" ${st('#3fd47a', 3.5)}/><rect x="16" y="26" width="24" height="12" fill="#3fd47a"/><path d="M52 28v8" ${st('#3fd47a', 4)}/>`),
  plus: svg(`<path d="M32 14v36M14 32h36" ${st(GH, 6)}/>`),
  back: svg(`<path d="M38 12L18 32l20 20" ${st(G, 6)}/><path d="M46 20L34 32l12 12" ${st(G, 4)}/>`),
  wish: svg(`<rect x="14" y="10" width="36" height="44" rx="3" ${st()}/><path d="M32 42c-8-5-11-9-11-13a5 5 0 0 1 11-2a5 5 0 0 1 11 2c0 4-3 8-11 13z" ${st(G, 3.5)}/>`),
  close: svg(`<path d="M18 18l28 28M46 18L18 46" ${st(G, 5)}/>`),
  search: svg(`<rect x="12" y="10" width="30" height="38" rx="3" ${st(GH, 3.5)}/><circle cx="40" cy="40" r="9" ${st(GH, 3.5)}/><path d="M47 47l7 7" ${st(GH, 4)}/>`),
  chev: svg(`<path d="M14 22l18 14 18-14" ${st(G, 6)}/>`),
  tabL: svg(`<path d="M40 16L22 32l18 16" ${st(G, 5)}/>`),
  // 主菜单底栏 6 项
  store: svg(`<ellipse cx="32" cy="18" rx="16" ry="6" ${st()}/><path d="M16 18v8c0 3 7 6 16 6s16-3 16-6v-8M16 30v8c0 3 7 6 16 6s16-3 16-6v-8M16 42v6c0 3 7 6 16 6s16-3 16-6v-6" ${st()}/>`),
  collection: svg(`<rect x="13" y="10" width="38" height="44" rx="3" ${st()}/><path d="M21 10v44" ${st()}/><path d="M30 26h14M30 34h14" ${st(G, 3.5)}/>`),
  loadout: svg(`<path d="M32 8v34M24 16l8-8 8 8M22 42h20M32 42v12" ${st()}/><path d="M14 30c0 12 8 20 18 24c10-4 18-12 18-24" ${st(G, 3.5)}/>`),
  ranking: svg(`<path d="M22 10h20v14a10 10 0 0 1-20 0z" ${st()}/><path d="M22 14H12c0 8 5 12 10 12M42 14h10c0 8-5 12-10 12M32 34v10M22 54h20M26 44h12v10H26z" ${st()}/>`),
  vault: svg(`<rect x="10" y="24" width="44" height="28" rx="3" ${st()}/><path d="M10 24c0-9 9-14 22-14s22 5 22 14M10 34h44" ${st()}/><rect x="28" y="30" width="8" height="10" rx="1" ${st(G, 3)}/>`),
  missions: svg(`<path d="M18 10h30v38a6 6 0 0 1-6 6H14a6 6 0 0 0 6-6V16a6 6 0 0 0-6-6" ${st()}/><path d="M26 24h14M26 32h14M26 40h10" ${st(G, 3.5)}/>`),
  academy: svg(`<path d="M32 6l22 13v26L32 58 10 45V19z" ${st(G, 4)} fill="rgba(10,16,24,0.85)"/><path d="M18 28l14-7 14 7-14 7z" ${st(GH, 3.2)}/><path d="M24 31v8c4 3 12 3 16 0v-8M46 28v10" ${st(GH, 3)}/>`),
  events: svg(`<path d="M32 6l22 13v26L32 58 10 45V19z" ${st(G, 4)} fill="rgba(10,16,24,0.85)"/><path d="M32 18l10 6v12l-10 6-10-6V24z" ${st(GH, 3.5)}/>`),
  // 模式图标（自己画：交叉剑 = 匹配；方屏小机器人 = 人机；盾 = 排位缺图时的退路）
  pvp: svg(`<rect x="10" y="10" width="44" height="44" rx="9" fill="#5fd3e6" ${st('#d9b86a', 4)}/><path d="M20 44L44 20M38 20h6v6M22 38l4 4M18 46l4-4" ${st('#0d3a4a', 4.5)}/>`),
  coop: svg(`<rect x="10" y="16" width="44" height="34" rx="9" fill="#5fd3e6" ${st('#d9b86a', 4)}/><path d="M32 16V8" ${st('#d9b86a', 4)}/><circle cx="32" cy="7" r="3" fill="#d9b86a"/><circle cx="24" cy="33" r="4.5" fill="#0d3a4a"/><circle cx="40" cy="33" r="4.5" fill="#0d3a4a"/>`),
  shield: svg(`<path d="M32 6l20 8v16c0 14-9 22-20 28C21 52 12 44 12 30V14z" fill="#2a2f3a" ${st('#8a8f9c', 3.5)}/><path d="M32 16v32M22 26h20" ${st('#c9ced8', 3)}/>`),
};
/** 圆环（SVG）：r 外半径（视口 100），w 线宽；glow = 青色外辉 */
export const ring = (c: string, w: number, glow = false, r = 46) => svgR(`${glow ? `<circle cx="50" cy="50" r="${r}" stroke="${c}" stroke-opacity="0.35" stroke-width="${w * 3}"/>` : ''}<circle cx="50" cy="50" r="${r}" stroke="${c}" stroke-width="${w}"/>`, '0 0 100 100');
export const svgR = (body: string, vb: string) => svg(body, vb, 512, 512); // 环类图标按 512 位图画，2x 屏放大到 ~300px 不糊
/** 金色双线框（选模式弹窗上下边、按钮边） */
const discBlue = svg(`<defs><radialGradient id="g" cx="50%" cy="40%" r="60%"><stop offset="0" stop-color="#1f4f9a"/><stop offset="0.7" stop-color="#0b2559"/><stop offset="1" stop-color="#06173a"/></radialGradient></defs><circle cx="50" cy="50" r="49" fill="url(#g)"/>`, '0 0 100 100');
const playDisc = svg(`<defs><radialGradient id="p" cx="50%" cy="38%" r="62%"><stop offset="0" stop-color="#7fe3ff"/><stop offset="0.45" stop-color="#1b8fd6"/><stop offset="1" stop-color="#0a3d7a"/></radialGradient></defs><circle cx="50" cy="50" r="49" fill="url(#p)"/><path d="M14 58c16-10 56-10 72 0" stroke="#bff3ff" stroke-opacity="0.35" stroke-width="3"/>`, '0 0 100 100');
export const icon = (f: F, r: any, url: string, z = 6, o: any = {}) => new Icon(f.ui, r, url, z, { noSkel: true, ...o });

// ---------------- polish2：进局核心流 6 页共用的渐变遮罩 / 金色括线 / 电弧环 ----------------
/** 线性渐变遮罩（dir 'v' 上→下 / 'h' 左→右；stops = [位置, 颜色, 不透明度]），配 glow(..., { additive: false }) 用：只压边缘、不整屏盖黑 */
export const linG = (dir: 'v' | 'h', stops: [number, string, number][]) => svg(`<defs><linearGradient id="l" x1="0" y1="0" x2="${dir === 'h' ? 1 : 0}" y2="${dir === 'v' ? 1 : 0}">${stops.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</linearGradient></defs><rect width="100" height="100" fill="url(#l)"/>`, '0 0 100 100', dir === 'h' ? 256 : 8, dir === 'v' ? 256 : 8);
export const fadeG = (f: F, r: any, url: string, z: number, opacity = 1) => glow(f.ui, r, url, { z, additive: false, opacity });
/** 原版页眉标题两侧的金色括线（细金线 → 内端下折 + 小菱形），左一张、右一张 flipX */
const TITLE_WING = svg(`<defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#c8aa6e" stop-opacity="0"/><stop offset="0.45" stop-color="#c8aa6e" stop-opacity="0.85"/><stop offset="1" stop-color="#f4dfa6"/></linearGradient></defs><path d="M0 9 H148 L160 21 H190" stroke="url(#g)" stroke-width="1.8"/><path d="M70 4.5 H146 L152 10.5" stroke="#c8aa6e" stroke-opacity="0.5" stroke-width="0.9"/><path d="M193 17 l5 4 -5 4 -5 -4z" fill="#f4dfa6"/>`, '0 0 200 30', 800, 120);
export function titleWings(f: F, cx: number, cy: number, halfGap: number, len: number, z = 6) {
  const { X, Y, K } = wrMap(f); const w = K(len), h = K(len * 0.15);
  return [fadeG(f, { x: X(cx - halfGap) - w, y: Y(cy) - h / 2, w, h }, TITLE_WING, z), glow(f.ui, { x: X(cx + halfGap), y: Y(cy) - h / 2, w, h }, TITLE_WING, { z, additive: false, flipX: true })];
}
/** 海克斯电弧环（feTurbulence 扰动的青白细环，两层反向慢转 = 原版匹配确认圈边缘的电光） */
const ELEC = (c: string, seed: number, wd = 2.2) => svg(`<defs><filter id="e" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.11" numOctaves="2" seed="${seed}"/><feDisplacementMap in="SourceGraphic" scale="3.4" xChannelSelector="R" yChannelSelector="G"/></filter><filter id="b" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="0.9"/></filter></defs><g filter="url(#e)"><circle cx="50" cy="50" r="46" stroke="${c}" stroke-width="${wd * 1.8}" stroke-opacity="0.55" filter="url(#b)"/><circle cx="50" cy="50" r="46" stroke="#f2ffff" stroke-width="${wd * 0.38}"/></g>`, '0 0 100 100', 768, 768);
/** 圆形场景窗：本地峡谷原画提亮（canvas filter 一次性处理），未变换 uv 裁圆 */
function sceneWindow(f: F, r: any, z: number, bright = 1.55) {
  const ic = new Icon(f.ui, r, null, z, { fit: 'cover', noSkel: true, crop: [0.02, 0.04, 0.8, 1] }); rawRound(ic);
  blurInto(ic as any, WR_TEX.storeBg, 0.6, `brightness(${bright}) saturate(1.3) contrast(1.06)`); return ic;
}

/** 顶栏货币 + 右上图标（主菜单 / 商城共用）。xs：蓝精萃图标 x、金币图标 x、+ x；right：右侧图标 [svg, x][] */
export function topBar(f: F, xs: [number, number, number], right: [string, number][], o: { net?: boolean } = {}) {
  const { Q } = wrMap(f); const W = loadWallet();
  const el: any = {};
  el.be = icon(f, Q(xs[0], 18, 13), STORE_TEX.beSmall, 6, { noSkel: false });
  el.beT = wt(f, xs[0] + 9, 18, (W?.be ?? 0).toLocaleString('en-US'), 11.5, C.white);
  el.oe = icon(f, Q(xs[1], 18, 13), COL_TEX.oe, 6, { noSkel: false });
  el.oeT = wt(f, xs[1] + 9, 18, (W?.oe ?? 0).toLocaleString('en-US'), 11.5, C.white);
  el.plus = icon(f, Q(xs[2], 18, 10), ICON.plus);
  el.right = right.map(([u, x]) => icon(f, Q(x, 18, 20), u));
  if (o.net) { el.wifi = icon(f, Q(677, 12, 13), ICON.wifi); el.bat = icon(f, Q(677, 24, 11), ICON.battery); }
  return el;
}

// ================= ① 主菜单（main-menu） =================
/**
 * polish_victory（牵手 12-11「原版的大厅效果 像素级还原 好看 海报效果」）：主菜单改回原版明亮海报风 ——
 *   底图 = Wild Rift 官方宣传海报（阿卡丽 / 布里茨 / 金克丝 / 李青 / 娑娜，/ref/wr/wr_home_poster.jpg：worktree 外的按需单张素材，不进 git，见 ASSETS_MANIFEST.md；缺图退回旧峡谷原画）
 *   不压黑：只有顶部极轻的暗渐隐 + 底栏半透明深色条；海报 9 秒一次极轻呼吸缩放（±1.2%）+ 金色阳光微尘。3D 英雄舞台撤掉（只留英雄详情 / 姿势页）。
 *   控件按 16_main-menu.png 量：左上金圈头像 + 等级小盾 + 名字 + 青色经验条；顶栏中蓝色精萃 / 橙色精萃；右上实心金图标 + 信号电量；
 *   左侧立体金宝箱「活动」+ 轻量悬浮「学院」；右缘半透明圆角好友竖条（4 个深色圆位 + 白色小三角）；右下双层鎏金圆环 + 湛蓝旋涡能量球「开始」+ 细金边深蓝模式胶囊；
 *   底栏 6 个实心淡金图标（无字），点击跳转同前。
 */
const POSTER = '/ref/wr/wr_home_poster.jpg';
const PG = `<defs><linearGradient id="pg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbf1d2"/><stop offset="0.55" stop-color="#e3cb92"/><stop offset="1" stop-color="#b89656"/></linearGradient></defs>`;
const pale = (body: string) => svg(`${PG}<g filter="none">${body}</g>`, '0 0 100 100', 160, 160);
const PF = 'fill="url(#pg)"', DK = '#3a2c12';
/** 底栏 6 个实心淡金图标（100 视口，不走 solidIcon 线框升级） */
const NAV_SOLID = {
  store: pale(`<ellipse cx="50" cy="74" rx="26" ry="9" ${PF}/><rect x="24" y="58" width="52" height="16" ${PF}/><ellipse cx="50" cy="58" rx="26" ry="9" ${PF} stroke="${DK}" stroke-width="2.5"/><rect x="24" y="42" width="52" height="16" ${PF}/><ellipse cx="50" cy="42" rx="26" ry="9" ${PF} stroke="${DK}" stroke-width="2.5"/><rect x="24" y="26" width="52" height="16" ${PF}/><ellipse cx="50" cy="26" rx="26" ry="9" fill="#fff7de" stroke="${DK}" stroke-width="2.5"/><path d="M24 34v8M76 34v8M24 50v8M76 50v8M24 66v8M76 66v8" stroke="${DK}" stroke-width="2"/>`),
  collection: pale(`<path d="M22 16h50a6 6 0 0 1 6 6v58a4 4 0 0 1-4 4H22z" ${PF}/><path d="M22 16v68" stroke="${DK}" stroke-width="5"/><path d="M50 30l5.5 11.5 12.5 1.7-9 8.8 2.2 12.5L50 58.6l-11.2 5.9 2.2-12.5-9-8.8 12.5-1.7z" fill="${DK}"/>`),
  loadout: pale(`<path d="M50 10l9 12v30l-9 10-9-10V22z" ${PF}/><path d="M26 40c0 22 10 36 24 46c14-10 24-24 24-46l-10 4c0 14-6 24-14 30c-8-6-14-16-14-30z" ${PF}/><path d="M50 22v38" stroke="${DK}" stroke-width="3"/><rect x="38" y="62" width="24" height="6" rx="2" fill="${DK}"/>`),
  ranking: pale(`<path d="M50 12l30 12v22c0 20-14 32-30 40C34 78 20 66 20 46V24z" ${PF}/><path d="M50 26l6 12 13 2-9.5 9 2.3 13L50 56l-11.8 6 2.3-13-9.5-9 13-2z" fill="${DK}"/><path d="M50 86l-8 8h16z" ${PF}/>`),
  vault: pale(`<path d="M16 22h68v12l-6 46H22l-6-46z" ${PF}/><path d="M16 34h68" stroke="${DK}" stroke-width="3.5"/><path d="M34 46l16 24 16-24" stroke="${DK}" stroke-width="6" fill="none" stroke-linejoin="round"/>`),
  missions: pale(`<path d="M30 14h46a6 6 0 0 1 6 6v6H38v52a8 8 0 0 1-8 8H24a8 8 0 0 1-8-8V70h14z" ${PF}/><path d="M38 26h44v48a8 8 0 0 1-8 8H30a8 8 0 0 0 8-8z" ${PF} stroke="${DK}" stroke-width="2.5"/><path d="M46 40h26M46 52h26M46 64h18" stroke="${DK}" stroke-width="4"/>`),
};
/** 右上 5 个实心淡金功能图标（设置 / 邮件 / 任务 / 聊天 / 好友） */
const TOP_SOLID = {
  gear: pale(`<path d="M44 10h12l2 10 8 3 8-6 8 8-6 8 3 8 10 2v12l-10 2-3 8 6 8-8 8-8-6-8 3-2 10H44l-2-10-8-3-8 6-8-8 6-8-3-8-10-2V44l10-2 3-8-6-8 8-8 8 6 8-3z" ${PF}/><circle cx="50" cy="50" r="13" fill="${DK}"/>`),
  mail: pale(`<rect x="12" y="24" width="76" height="52" rx="5" ${PF}/><path d="M14 28l36 28 36-28" stroke="${DK}" stroke-width="5" fill="none" stroke-linejoin="round"/>`),
  tasks: pale(`<path d="M22 14h56a4 4 0 0 1 4 4v66a4 4 0 0 1-4 4H22a4 4 0 0 1-4-4V18a4 4 0 0 1 4-4z" ${PF}/><rect x="36" y="8" width="28" height="12" rx="3" ${PF} stroke="${DK}" stroke-width="2.5"/><path d="M30 42l8 8 14-16M30 66l8 8 14-16" stroke="${DK}" stroke-width="5" fill="none" stroke-linejoin="round" stroke-linecap="round"/><path d="M58 46h14M58 70h14" stroke="${DK}" stroke-width="4.5"/>`),
  chat: pale(`<path d="M12 18h76a4 4 0 0 1 4 4v44a4 4 0 0 1-4 4H46L28 86V70H12a4 4 0 0 1-4-4V22a4 4 0 0 1 4-4z" ${PF}/><circle cx="32" cy="44" r="5" fill="${DK}"/><circle cx="50" cy="44" r="5" fill="${DK}"/><circle cx="68" cy="44" r="5" fill="${DK}"/>`),
  friends: pale(`<circle cx="38" cy="34" r="14" ${PF}/><path d="M12 82c0-18 12-28 26-28s26 10 26 28z" ${PF}/><circle cx="68" cy="36" r="11" ${PF}/><path d="M58 56c4-2 8-3 12-3 12 0 20 9 20 25H68c0-9-4-17-10-22z" ${PF}/>`),
};
/** 立体金宝箱（活动）：箱体渐变 + 金属包角 + 顶盖高光 + 蓝宝石锁扣 */
const CHEST = svg(`<defs><linearGradient id="cb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8a5a24"/><stop offset="1" stop-color="#3e230c"/></linearGradient><linearGradient id="cg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3c8"/><stop offset="0.45" stop-color="#e6bd62"/><stop offset="1" stop-color="#8e6424"/></linearGradient><radialGradient id="cj" cx="45%" cy="40%" r="60%"><stop offset="0" stop-color="#c9f4ff"/><stop offset="0.5" stop-color="#3aaee6"/><stop offset="1" stop-color="#0b3f78"/></radialGradient><filter id="sh" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="3" stdDeviation="2.5" flood-color="#000" flood-opacity="0.7"/></filter></defs>
<g filter="url(#sh)"><path d="M14 44h72v38a4 4 0 0 1-4 4H18a4 4 0 0 1-4-4z" fill="url(#cb)" stroke="#2a1606" stroke-width="2.5"/><path d="M14 44c0-16 14-26 36-26s36 10 36 26z" fill="url(#cb)" stroke="#2a1606" stroke-width="2.5"/>
<path d="M14 44h72v8H14z" fill="url(#cg)" stroke="#2a1606" stroke-width="2"/><path d="M22 22c-6 6-8 12-8 22h10c0-8 2-14 6-19zM78 22c6 6 8 12 8 22H76c0-8-2-14-6-19z" fill="url(#cg)" stroke="#2a1606" stroke-width="2"/>
<path d="M14 72h10v14H18a4 4 0 0 1-4-4zM86 72H76v14h6a4 4 0 0 0 4-4z" fill="url(#cg)" stroke="#2a1606" stroke-width="2"/><path d="M40 40h20v22l-10 8-10-8z" fill="url(#cg)" stroke="#2a1606" stroke-width="2"/><path d="M50 44l6 7-6 9-6-9z" fill="url(#cj)" stroke="#0a2440" stroke-width="1.2"/>
<path d="M20 30c8-7 18-10 30-10" stroke="#fff4d0" stroke-opacity="0.55" stroke-width="2.5" fill="none" stroke-linecap="round"/></g>`, '0 0 100 100', 192, 192);
/** 学院：轻量悬浮的金色学士帽（无底框） */
const ACAD = svg(`<defs><linearGradient id="ag" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3c8"/><stop offset="0.5" stop-color="#e2bd6c"/><stop offset="1" stop-color="#9a7030"/></linearGradient><filter id="sh" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="2.5" stdDeviation="2" flood-color="#000" flood-opacity="0.7"/></filter></defs>
<g filter="url(#sh)"><path d="M50 20l40 18-40 18-40-18z" fill="url(#ag)" stroke="#2a1606" stroke-width="2.5" stroke-linejoin="round"/><path d="M28 48v16c8 8 36 8 44 0V48l-22 10z" fill="url(#ag)" stroke="#2a1606" stroke-width="2.5" stroke-linejoin="round"/><path d="M84 41v22" stroke="#e2bd6c" stroke-width="3.5"/><circle cx="84" cy="66" r="4" fill="#e2bd6c" stroke="#2a1606" stroke-width="1.5"/></g>`, '0 0 100 100', 160, 160);
/** 开始键：双层鎏金圆环（粗外环 + 暗槽 + 细内环 + 刻度） */
const PLAY_RING = svg(`<defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff2c4"/><stop offset="0.3" stop-color="#e3bd6a"/><stop offset="0.55" stop-color="#8e6424"/><stop offset="0.8" stop-color="#d8ae5a"/><stop offset="1" stop-color="#6a4818"/></linearGradient><linearGradient id="rg2" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbe7b0"/><stop offset="0.5" stop-color="#9c7432"/><stop offset="1" stop-color="#e6c47a"/></linearGradient></defs>
<circle cx="100" cy="100" r="94" stroke="#1a1206" stroke-width="12"/><circle cx="100" cy="100" r="94" stroke="url(#rg)" stroke-width="9"/><circle cx="100" cy="100" r="98" stroke="#fff6d8" stroke-opacity="0.45" stroke-width="1"/>
<circle cx="100" cy="100" r="86" stroke="#0e0a04" stroke-width="5"/><circle cx="100" cy="100" r="82" stroke="url(#rg2)" stroke-width="3.5"/><circle cx="100" cy="100" r="79.5" stroke="#1a1206" stroke-width="1.5"/>`, '0 0 200 200', 512, 512);
/** 开始键内芯：湛蓝能量球（径向渐变 + 下半反光 + 淡暗纹徽标）；旋涡层另画、缓慢旋转 */
const PLAY_CORE = svg(`<defs><radialGradient id="p" cx="50%" cy="42%" r="62%"><stop offset="0" stop-color="#9fefff"/><stop offset="0.3" stop-color="#2ab4f0"/><stop offset="0.7" stop-color="#0c5cb0"/><stop offset="1" stop-color="#062a66"/></radialGradient><radialGradient id="h" cx="50%" cy="18%" r="50%"><stop offset="0" stop-color="#ffffff" stop-opacity="0.55"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient></defs>
<circle cx="100" cy="100" r="80" fill="url(#p)"/><path d="M100 48l30 17v34l-30 17-30-17V65z" stroke="#bff0ff" stroke-opacity="0.16" stroke-width="4"/><path d="M100 64l16 9v18l-16 9-16-9V73z" stroke="#bff0ff" stroke-opacity="0.12" stroke-width="3"/>
<ellipse cx="100" cy="62" rx="56" ry="30" fill="url(#h)"/><path d="M36 118c22 26 106 26 128 0" stroke="#d6f6ff" stroke-opacity="0.35" stroke-width="3"/>`, '0 0 200 200', 512, 512);
const PLAY_SWIRL = svg(`<defs><linearGradient id="s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e8fbff" stop-opacity="0.9"/><stop offset="1" stop-color="#5fd0ff" stop-opacity="0"/></linearGradient><filter id="b"><feGaussianBlur stdDeviation="2.2"/></filter></defs>
<g filter="url(#b)" stroke="url(#s)" stroke-linecap="round" fill="none"><path d="M100 30a70 70 0 0 1 66 48" stroke-width="7"/><path d="M170 100a70 70 0 0 1-48 66" stroke-width="5"/><path d="M100 170a70 70 0 0 1-66-48" stroke-width="7"/><path d="M30 100a70 70 0 0 1 48-66" stroke-width="5"/><path d="M100 52a48 48 0 0 1 40 22" stroke-width="4"/><path d="M100 148a48 48 0 0 1-40-22" stroke-width="4"/></g>`, '0 0 200 200', 512, 512);
/** 顶部极轻暗渐隐（替代整条黑底） */
const TOP_FADE = svg(`<defs><linearGradient id="t" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#02060c" stop-opacity="0.62"/><stop offset="0.6" stop-color="#02060c" stop-opacity="0.22"/><stop offset="1" stop-color="#02060c" stop-opacity="0"/></linearGradient></defs><rect width="100" height="100" fill="url(#t)"/>`, '0 0 100 100', 8, 128);
const LV_SHIELD = svg(`<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbe6ac"/><stop offset="1" stop-color="#9a7232"/></linearGradient></defs><path d="M8 10h84l-6 22c-4 12-18 20-36 24C32 52 18 44 14 32z" fill="#10161e" stroke="url(#g)" stroke-width="5" stroke-linejoin="round"/>`, '0 0 100 60', 200, 120);
const TRI = svg(`<path d="M70 20L30 50l40 30z" fill="#f2f2f2" fill-opacity="0.92"/>`, '0 0 100 100', 64, 64);
const SLOT = svg(`<defs><radialGradient id="g" cx="50%" cy="40%" r="60%"><stop offset="0" stop-color="#3a5361"/><stop offset="1" stop-color="#101e28"/></radialGradient><linearGradient id="r" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9c8452"/><stop offset="1" stop-color="#3a2c14"/></linearGradient></defs><circle cx="50" cy="50" r="45" fill="url(#g)" stroke="url(#r)" stroke-width="4"/><circle cx="50" cy="50" r="40" stroke="#000" stroke-opacity="0.6" stroke-width="2"/><path d="M50 29l13 8v15c0 9-6 15-13 18-7-3-13-9-13-18V37z" fill="#6f8a98" fill-opacity="0.32"/><circle cx="83" cy="83" r="7.5" fill="#07090b" stroke="#252c33" stroke-width="1.6"/>`, '0 0 100 100', 128, 128); // release_full P1-7：青灰底 + 淡徽记 + 右下状态小黑点（参考）
export function wrHome(f: F) {
  const ui = f.ui; const { fr, R, Q, FX, K, X, Y } = wrMap(f); const H = f.H.home = {} as any; const el: Record<string, any> = H.el = {};
  if (f.playableIds) ensure({ playable: f.playableIds() }); const W = loadWallet();
  // 底图：明亮海报铺满（cover，不压黑）；9 秒一次 ±1.2% 呼吸缩放（绕画布中心缩放整张图）；缺图 → 旧峡谷原画（景深层）
  el.bg = new Icon(ui, fr, null, -10, { fit: 'cover', noSkel: true }); el.bg.mesh.visible = false;
  ui.tex(POSTER, (t: any) => { el.bg.setTexture(t); el.bg.mesh.visible = true; }, () => { blurInto(el.bg, WR_TEX.homeBg, 2, 'saturate(1.1) brightness(1.05)', 'home'); });
  { const cx = fr.x + fr.w / 2, cy = fr.y + fr.h / 2; let t = 0;
    onTick(ui, el.bg.obj, dt => { t += dt; const s = 1.012 + 0.012 * Math.sin((t * Math.PI * 2) / 9); el.bg.obj.scale.set(s, s, 1); el.bg.obj.position.set(cx * (1 - s), -cy * (1 - s), 0); }); }
  el.sun = new Dust(ui, { x: fr.x, y: fr.y + fr.h * 0.12, w: fr.w * 0.85, h: fr.h * 0.8 }, { n: 34, z: -8, size: 5.5, opacity: 0.75, c: 0xfff4d0, c2: 0xffc65a, seed: 31 }); // 金色阳光微尘
  el.topG = glow(ui, FX(0, 62), TOP_FADE, { z: -6, additive: false, opacity: 1 });
  // 底栏：通透深色半透明条 + 顶部细金线 + 图标间淡分隔
  el.botBar = new Panel(ui, FX(351, 393 + 30), { radius: 0, top: 0x0c1520, bottom: 0x05090f, border: 0, borderW: 0, alpha: 0.8, z: -5 });
  el.botLine = new Panel(ui, { ...FX(350.4, 351.6) }, { radius: 0, top: 0xc9ad6a, bottom: 0x8a7038, border: 0, borderW: 0, alpha: 0.95, z: -4 });
  el.botLineG = glow(ui, { x: fr.x, y: Y(347), w: fr.w, h: Y(355) - Y(347) }, radial('#ffe3a0', [[0, 0.5], [0.6, 0.15], [1, 0]], 512, 16), { z: -4, opacity: 0.6 });
  el.seps = [96, 190, 284, 378, 472].map(x => new Panel(ui, { x: X(x), y: Y(360), w: Math.max(1, K(0.8)), h: Y(384) - Y(360) }, { radius: 0, top: 0x3a3a34, bottom: 0x22262a, border: 0, borderW: 0, alpha: 0.7, z: -4 }));

  // 左上：头像（金圈 + 等级小盾）+ 名字 + 青色细经验条
  el.avatar = new Icon(ui, Q(41, 32, 44), champIconTex('Jinx', 'icon'), 2, { round: true }); // pixel_fix_v3 P2-4：原版头像 = 英雄头像 + 等级角标（不是占位头盔）
  el.avRing = icon(f, Q(41, 32, 56), PLAY_RING, 3);
  el.lvBg = icon(f, { x: X(41) - K(15), y: Y(53), w: K(30), h: K(18) }, LV_SHIELD, 7);
  el.lv = wt(f, 41, 59.5, String(W?.level ?? 1), 9.5, 0xffffff, { anchorX: 'center', z: 8 });
  el.name = wt(f, 78, 19, f.name, 12.5, 0xffffff, { maxWidth: K(120), outlineWidth: '6%', outlineColor: 0x000000 });
  // pixel_fix_v5：原版经验条更粗（参考空间约 6.5 高）、暗槽 + 灰金细边、右端尖头；原来 3.6 高的细线太弱
  el.xpBg = new Panel(ui, R(76, 31.5, 179, 38), { radius: K(3.2), top: 0x05090e, bottom: 0x101820, border: 0x6a6450, borderW: 1, alpha: 0.9, z: 4 });
  const xp = clamp((W?.xp ?? 0) / Math.max(1, (W as any)?.xpNext ?? 100), 0.04, 1);
  el.xp = new Panel(ui, R(77.5, 33, 77.5 + 100 * xp, 36.5), { radius: K(1.7), top: 0x6fd2ff, bottom: 0x1676c0, border: 0, borderW: 0, alpha: 1, z: 5 });
  H.profile = hitW(f, 41, 32, 54, 54, () => {}, '头像', 'grid', true);

  // 顶栏中：货币；右：设置 / 邮件 / 任务 / 聊天 / 好友 + 网络电量
  el.top = topBar(f, [300, 362, 404], [[TOP_SOLID.gear, 478], [TOP_SOLID.mail, 516], [TOP_SOLID.tasks, 553], [TOP_SOLID.chat, 591], [TOP_SOLID.friends, 628]], { net: true });
  ['设置', '邮件', '任务', '聊天', '好友'].forEach((n, i) => hitW(f, [478, 516, 553, 591, 628][i], 18, 30, 30, n === '任务' ? () => { if (f.stage === 'home') f.showMissions(); } : () => {}, n === '任务' ? '顶栏任务' : n, n === '任务' ? 'gold' : 'grid'));
  // 任务提示条（参考图「Master Yi will be unlocked at Level 4」位置：深色半透明 + 细金边）
  el.tipBg = new Panel(ui, R(483, 31, 622, 47), { radius: K(1.5), top: 0x141a20, bottom: 0x0b0f14, border: 0x7a6436, borderW: 1, alpha: 0.82, z: 6 });
  el.tip = wt(f, 552.5, 39.3, `${Math.max(2, (W?.level ?? 1) + 1)} 级解锁更多英雄`, 8.6, 0xe6dcc4, { anchorX: 'center', z: 7 });

  // 左：活动（立体金宝箱 + 字，浮在画面上，无底框）
  el.eventsHalo = glow(ui, Q(41, 112, 46), radial('#ffd98a', [[0, 0.45], [0.5, 0.12], [1, 0]]), { z: 5, opacity: 0.8, pulse: [3.2, 0.04] });
  el.events = icon(f, Q(41, 112, 30), CHEST, 6);
  el.eventsT = wt(f, 41, 132, '活动', 8.8, 0xfff4dc, { anchorX: 'center', outlineWidth: '10%', outlineColor: 0x000000 });
  el.eventsDot = new Panel(ui, Q(54, 99, 5), { radius: K(2.5), top: 0xffd27a, bottom: 0xe0a040, border: 0, borderW: 0, alpha: 1, z: 7 });
  H.events = hitW(f, 41, 118, 34, 40, () => { if (f.stage === 'home') f.showEvent('noxian'); }, '活动', 'gold');
  // batch4b「学院」入口：改成轻量悬浮金色学士帽（小一号，不加底框）
  el.academy = icon(f, Q(41, 160, 22), ACAD, 6); el.academy.setVisible?.(false);
  el.academyT = wt(f, 41, 175, '学院', 8, 0xf2ead6, { anchorX: 'center', outlineWidth: '10%', outlineColor: 0x000000 }); el.academyT.setVisible?.(false); // pixel_fix_v3 P2-4：原版头像下只有一个活动入口，不再显示第二个竖排「学院」图标（入口热区保留）
  H.academy = hitW(f, 41, 165, 34, 40, () => { if (f.stage === 'home') f.showEvent('academy'); }, '学院', 'gold');

  // 右缘：好友 / 组队竖条（半透明圆角 + 4 个深色圆位）+ 白色小三角
  // release_full P1-7：按参考收窄（x 656 起贴右缘）、去掉厚重深色底板 → 半透明浅灰蓝玻璃条（切角 + 细亮边），圆位换成金边青灰底；左侧「◀」收起键可点（收起 / 展开竖条）
  { const r0 = R(656, 95, 699, 253); el.party = hexP(ui, { x: r0.x, y: r0.y, w: fr.x + fr.w - r0.x + K(14), h: r0.h }, { radius: 0, top: 0x9db2c6, bottom: 0x71879c, border: 0xc4d0da, borderW: 0.9, alpha: 0.2, z: 2 }); }
  el.slots = [121.7, 158, 195, 232].map(y => icon(f, Q(677, y, 29), SLOT, 3));
  el.tab = icon(f, Q(652, 175, 10), TRI, 4);
  H.friends = hitW(f, 677, 176, 40, 150, () => {}, '组队栏');
  { let open = true; const pn = [el.party, ...el.slots]; H.friendsTab = hitW(f, 650, 175, 24, 44, () => { open = !open; pn.forEach((n: any) => n.setVisible(open)); el.tab.mesh.rotation.z = open ? 0 : Math.PI; }, '收起好友栏'); }

  // 右下：当前模式胶囊（细金边深蓝）+ 开始（双层鎏金圆环 + 湛蓝旋涡能量球）
  const coop = f.wrModeKey === 'coop';
  el.modeBar = new Panel(ui, R(431, 313, 575, 340), { radius: K(13.5), top: 0x15304c, bottom: 0x0a1a2e, border: 0xb89a5c, borderW: 1.1, alpha: 0.9, z: 4 });
  el.modeIc = icon(f, Q(447, 326.5, 15), coop ? ICON.coop : ICON.pvp);
  el.modeT = wt(f, 459, 326.5, coop ? '人机对战 · 峡谷 5v5' : '匹配模式 · 峡谷 5v5', 9.6, 0xf2f6f8, { maxWidth: K(104) });
  H.modeBar = hitW(f, 500, 326.5, 140, 29, () => { if (f.stage === 'home') f.showMode(); }, '切换模式');
  el.playHalo = glow(ui, Q(629, 332, 170), radial('#38b8ff', [[0, 0.55], [0.5, 0.2], [1, 0]]), { z: 3, opacity: 0.6, pulse: [2.6, 0.04] });
  el.play = icon(f, Q(629, 332, 112), PLAY_CORE, 5);
  el.playSwirl = glow(ui, Q(629, 332, 92), PLAY_SWIRL, { z: 5.5, opacity: 0.7, rot: -0.5 });
  el.playRing = icon(f, Q(629, 332, 122), PLAY_RING, 6);
  el.playT = mt(f, 629, 333, '开始', 23, { anchorX: 'center', z: 8, ls: 0.1, pal: 'white', glow: 'rgba(60,170,255,0.85)', stroke: 0.1 });
  H.start = hitW(f, 629, 332, 104, 104, () => { if (f.stage === 'home') f.showMode(); }, '开始', 'find', true);

  // 底栏 6 个实心淡金图标（参考图只有图标，没有字）：商城 → 精选；藏品 → 英雄详情；排行 → 英雄排行榜；任务 → 任务页；其余只有外观
  const nav: [string, string, number, (() => void) | null][] = [['商城', NAV_SOLID.store, 48, () => f.showFeatured()], ['藏品', NAV_SOLID.collection, 144, () => { f.wrChampFrom = 'home'; f.showChamp(); }], ['备战', NAV_SOLID.loadout, 237, null], ['排行', NAV_SOLID.ranking, 331, () => f.showBoard()], ['背包', NAV_SOLID.vault, 425, null], ['任务', NAV_SOLID.missions, 520, () => { if (f.stage === 'home') f.showMissions(); }]];
  el.nav = nav.map(([n, u, x, fn]) => { const ic = icon(f, Q(x, 372, 21), u); hitW(f, x, 371, 44, 36, fn ?? (() => {}), n, fn ? 'gold' : 'grid'); return ic; });
  el.navDot = new Panel(ui, Q(155, 361, 5), { radius: K(2.5), top: 0xffd27a, bottom: 0xe0a040, border: 0, borderW: 0, alpha: 1, z: 7 });
}
export function buildWRHome(f: F) { const s: Screen = f.scr.home ?? (f.scr.home = new Screen(f.ui, 'f_home')); s.clear(); s.build(() => { wrHome(f); pageEnter(f.ui, s.root, 'home'); }); }

// ================= ② 商城·精选（featured） =================
/** polish2：精选卡 = 英雄套装（本地已有的英雄原画 /riot/frontend/champ/<id>/splash.jpg 裁脸部；名字 / 价格是我们自己的商品）；选中那套的原画铺满整屏（原版：大幅英雄立绘 + 左侧卡墙） */
const CHS = (id: string) => `/riot/frontend/champ/${id}/splash.jpg`, CHI = (id: string) => `/riot/frontend/champ/${id}/icon.png`;
/** pixel_fix_v3 P0-2：精选 6 格照官方 11_featured（德莱文 / 德莱厄斯套装）。卡面 = 官方卡面去字（/ref/wr/feat_tile_i.jpg，运行时素材不进 git，缺图回退英雄原画）；
 *  德莱文没有本地 3D 模型 → 主展示用官方德莱文 3D 全身站姿去 UI 底图（/ref/wr/feat_draven_bg.jpg，按参考空间 1:1 铺）；德莱厄斯套装 = 本地 darius 3D 全身模型站在同一座诺克萨斯城堡前 */
const FEAT: { t: [string, string]; id: string; crop: [number, number, number, number]; price: number; sub: string; set: string[]; tile: string; draven?: boolean; unit?: string }[] = [
  { t: ['德莱文', '典藏套装'], id: 'Darius', crop: [0.39, 0, 0.67, 0.5], price: 2077, sub: '德莱文', set: ['/ref/wr/feat_thumb_0.jpg', '/ref/wr/feat_thumb_1.jpg', '/ref/wr/feat_thumb_2.jpg'], tile: '/ref/wr/feat_tile_0.jpg', draven: true },
  { t: ['德莱厄斯', '典藏套装'], id: 'Darius', crop: [0.39, 0, 0.67, 0.5], price: 2077, sub: '德莱厄斯', set: ['Darius', 'Garen', 'XinZhao'], tile: '/ref/wr/feat_tile_1.jpg', unit: 'darius_skin0' },
  { t: ['灵魂收割者', '德莱文'], id: 'Darius', crop: [0.39, 0, 0.67, 0.5], price: 1350, sub: '德莱文', set: ['/ref/wr/feat_thumb_1.jpg', '/ref/wr/feat_thumb_0.jpg', '/ref/wr/feat_thumb_2.jpg'], tile: '/ref/wr/feat_tile_2.jpg', draven: true },
  { t: ['西部牛仔', '德莱厄斯'], id: 'Darius', crop: [0.39, 0, 0.67, 0.5], price: 1350, sub: '德莱厄斯', set: ['Darius', 'Garen', 'XinZhao'], tile: '/ref/wr/feat_tile_3.jpg', unit: 'darius_skin1' },
  { t: ['电音狂潮', '德莱文'], id: 'Darius', crop: [0.39, 0, 0.67, 0.5], price: 990, sub: '德莱文', set: ['/ref/wr/feat_thumb_2.jpg', '/ref/wr/feat_thumb_0.jpg', '/ref/wr/feat_thumb_1.jpg'], tile: '/ref/wr/feat_tile_4.jpg', draven: true },
  { t: ['诺克萨斯之手', '德莱厄斯'], id: 'Darius', crop: [0.39, 0, 0.67, 0.5], price: 790, sub: '德莱厄斯', set: ['Darius', 'Garen', 'XinZhao'], tile: '/ref/wr/feat_tile_5.jpg', unit: 'darius_skin0' },
];
const FEAT_BG = '/ref/wr/feat_draven_bg.jpg';
const FEAT_PRICE = svg(`<defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b1d22"/><stop offset="1" stop-color="#07080a"/></linearGradient><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f6e2a8"/><stop offset="0.45" stop-color="#b48a43"/><stop offset="0.7" stop-color="#6e5020"/><stop offset="1" stop-color="#e0bd70"/></linearGradient></defs><rect x="1.5" y="1.5" width="157" height="47" fill="url(#f)" fill-opacity="0.92" stroke="url(#g)" stroke-width="2.4"/><rect x="5" y="5" width="150" height="40" stroke="#c8aa6e" stroke-opacity="0.35" stroke-width="0.8"/><path d="M6 6 H154" stroke="#ffffff" stroke-opacity="0.12" stroke-width="1"/>`, '0 0 160 50', 640, 200);
const FEAT_TAG = svg(`<rect x="1" y="1" width="62" height="30" rx="2" fill="#20242a" fill-opacity="0.88" stroke="#8c8f96" stroke-opacity="0.6" stroke-width="1.2"/><path d="M14 8c-5 0-7 3-7 7v6l4 3h6l4-3v-6c0-4-2-7-7-7z" fill="#e8e8ea"/><path d="M11 15h6" stroke="#20242a" stroke-width="2"/><path d="M38 9c4 2 10 2 14 0v8c0 5-3 8-7 8s-7-3-7-8z" fill="#e8e8ea"/><circle cx="42" cy="15" r="1.4" fill="#20242a"/><circle cx="48" cy="15" r="1.4" fill="#20242a"/><path d="M42 20c2 1.5 4 1.5 6 0" stroke="#20242a" stroke-width="1.4"/>`, '0 0 64 32', 256, 128);
export function wrFeatured(f: F) {
  const ui = f.ui; const { fr, X, Y, R, Q, FX, K, k } = wrMap(f); const H = f.H.feat = {} as any; const el: Record<string, any> = H.el = {};
  let sel = H.sel = clamp(f.featSel ?? 0, 0, FEAT.length - 1); const it0 = FEAT[sel];
  // 底图：选中套装的英雄原画铺满（不整屏压黑）；只在左侧卡墙 / 顶 / 底做渐隐；9 秒 ±1% 呼吸 + 少量金尘
  el.bg0 = new Icon(ui, fr, WR_TEX.modeBg, -11, { fit: 'cover' });
  // pixel_fix_v3 P0-2：官方德莱文 3D 全身站姿底图按参考空间 1:1 铺（R(0,0,698.7,393)，与界面同一套坐标），两侧超出参考宽的条用同图暗化补齐；不再放大立绘到脸部特写
  const BG = it0.draven ? FEAT_BG : WR_TEX.storeBg;
  el.bgSide = new Icon(ui, fr, BG, -10.5, { fit: 'cover', opacity: 0.35 });
  el.bg = new Icon(ui, R(0, 0, 698.7, 393), BG, -10, { fit: it0.draven ? 'stretch' : 'cover' });
  el.bgEdgeL = fadeG(f, { x: X(0), y: fr.y, w: K(30), h: fr.h }, linG('h', [[0, '#05070a', 1], [1, '#05070a', 0]]), -9.5);
  el.bgEdgeR = fadeG(f, { x: X(698.7) - K(30), y: fr.y, w: K(30), h: fr.h }, linG('h', [[0, '#05070a', 0], [1, '#05070a', 1]]), -9.5);
  if (it0.unit) { // 德莱厄斯套装：本地 3D 全身模型（同英雄详情舞台管线），站在城堡广场中央；德莱文原图里的人物用暗化压掉
    el.hero = stage3d(f, R(360, 20, 640, 360), { unit: it0.unit, fallback: 'darius_skin0', cx: 0.5, foot: 0.95, height: 0.86, yaw: -0.25, sway: 0.08, z: -9, floor: false, back: false, ringR: 0.5, light: 'sun' });
  }
  el.leftShade = fadeG(f, { x: fr.x, y: fr.y, w: X(330) - fr.x, h: fr.h }, linG('h', [[0, '#04070b', 0.92], [0.62, '#04070b', 0.62], [1, '#04070b', 0]]), -8);
  el.topG = fadeG(f, FX(0, 70), linG('v', [[0, '#03060a', 0.7], [1, '#03060a', 0]]), -7);
  el.botG = fadeG(f, FX(250, 393), linG('v', [[0, '#03060a', 0], [1, '#03060a', 0.78]]), -7);
  el.rightG = fadeG(f, { x: X(560), y: fr.y, w: fr.x + fr.w - X(560), h: fr.h }, linG('h', [[0, '#03060a', 0], [1, '#03060a', 0.5]]), -7);
  el.dust = new Dust(ui, R(330, 40, 698, 340), { n: 16, z: -6, size: 4.5, opacity: 0.55, c: 0xfff2c8, c2: 0xffc060, seed: 11 });
  // 顶栏：‹ 商城 + 心愿单；货币；任务 / 聊天 / 好友
  el.back = icon(f, Q(26, 16, 15), ICON.back);
  el.title = mt(f, 44, 16.5, '商城', 13.5, { pal: 'white', ls: 0.08 }); // pixel_fix_v5：原版页眉 STORE 是白字、下面没有金线
  el.wish = icon(f, Q(104, 16, 15), ICON.wish);
  H.back = hitW(f, 46, 16, 60, 26, () => f.showHome(), '返回', 'quit');
  el.top = topBar(f, [416, 486, 524], [[ICON.tasks, 592], [ICON.chat, 636], [ICON.friends, 677]]);
  // 左：2 列 × 3 行精选卡（第 3 行被底栏截掉一半，同参考图）：英雄脸部原画 + 底部渐隐 + 白字两行 + 右上角「皮肤 / 表情」灰白标签；选中 = 亮金框外辉
  const cols: [number, number][] = [[19, 131], [138, 249]], rows: [number, number][] = [[41, 150], [157, 269], [276, 344]];
  el.tiles = FEAT.map((it, i) => {
    const [x0, x1] = cols[i % 2], [y0, y1] = rows[(i / 2) | 0]; const r = R(x0, y0, x1, y1);
    const back = P(ui, r, 0x0b0f14, 0x06080b, 1, 1.5);
    const img = new Icon(ui, r, it.tile, 2, { fit: 'cover' });
    const fade = fadeG(f, R(x0, y1 - 44, x1, y1), linG('v', [[0, '#000000', 0], [0.55, '#000000', 0.55], [1, '#000000', 0.85]]), 3);
    const frame = box(ui, r, i === sel ? 0xf0dca0 : 0x5a5240, i === sel ? Math.max(1.6, 2.2 * k) : 1, 4);
    const lb = it.t.map((s, j) => wt(f, x0 + 6, y1 - 23 + j * 12.5, s, 9.4, 0xf8f4ea, { z: 7, outlineWidth: '7%', outlineColor: 0x000000 }));
    const tag = i < 2 ? [icon(f, R(x1 - 27, y0 + 3, x1 - 3, y0 + 15), FEAT_TAG, 6)] : [];
    hitW(f, (x0 + x1) / 2, (y0 + Math.min(y1, 344)) / 2, x1 - x0, Math.min(y1, 344) - y0, () => pickFeat(f, i), it.t.join(''));
    return { back, img, fade, frame, lb, tag };
  });
  // 右：套装组件小头像（3 格，第 1 格亮金框）+ 套装名（白金金属字）+ 金边价格键
  el.thumbs = [[42, 80], [83, 121], [127, 162]].map(([y0, y1], j) => {
    const r = R(645, y0, 681, y1);
    return [P(ui, r, 0x0b0f14, 0x06080b, 1, 2.5), new Icon(ui, r, it0.set[j].startsWith('/') ? it0.set[j] : CHI(it0.set[j]), 3, { fit: 'cover' }), box(ui, r, j === 0 ? 0xf0dca0 : 0x5b5240, j === 0 ? Math.max(1.2, 1.8 * k) : 1, 4)];
  });
  el.search = icon(f, Q(674, 233, 13), ICON.search);
  el.sub = wt(f, 682, 252, it0.sub, 8.6, 0xd8d2c2, { anchorX: 'right', outlineWidth: '5%', outlineColor: 0x000000 });
  el.name = mt(f, 682, 272, it0.t.join(''), 14.5, { anchorX: 'right', pal: 'platinum', ls: 0.04, glow: 'rgba(0,0,0,0.75)' });
  el.priceBg = icon(f, R(568, 293, 682, 330), FEAT_PRICE, 4);
  el.priceIc = icon(f, Q(606, 311.5, 12), COL_TEX.oe, 6, { noSkel: false });
  el.price = wt(f, 616, 311.5, it0.price.toLocaleString('en-US'), 11.5, 0xf4ecd6);
  H.buy = hitW(f, 625, 311.5, 114, 37, () => f.openStore(), '购买', 'gold');
  // 底栏：通透深色条 + 顶部金线 + 选中页签（精选）= 白金金属字 + 金色 ﹀ + 下方暖光
  el.bar = fadeG(f, FX(347, 393 + 20), linG('v', [[0, '#0a0d12', 0.78], [1, '#050608', 0.95]]), 2);
  el.barLine = P(ui, FX(350.4, 351.6), 0xd2b574, 0x8a7038, 1, 3);
  el.barGlow = glow(ui, { x: X(74) - K(70), y: Y(351) - K(10), w: K(140), h: K(42) }, radial('#ffd88a', [[0, 0.45], [0.5, 0.15], [1, 0]]), { z: 2.5, opacity: 0.8 });
  el.chev = icon(f, Q(74, 354, 11), ICON.chev);
  const tabs: [string, number][] = [['精选', 74], ['英雄', 226], ['皮肤', 358], ['道具', 474], ['魄罗商店', 616]];
  el.tabs = tabs.map(([t, x], i) => { const l = i === 0 ? mt(f, x, 374, t, 12, { anchorX: 'center', pal: 'platinum', ls: 0.1 }) : wt(f, x, 374, t, 11.5, 0xa8a294, { anchorX: 'center', ls: 0.08 }); if (i) hitW(f, x, 374, 80, 34, () => f.openStore(), t, 'gold'); return l; });
  el.seps = [169, 304, 535].map(x => P(ui, R(x - 0.4, 366, x + 0.4, 382), 0x4a4434, 0x4a4434, 1, 3));
  void Y;
}
function pickFeat(f: F, i: number) { if (f.stage !== 'featured' || f.featSel === i) return; f.featSel = i; f.showFeatured(); }
export function buildWRFeatured(f: F) { const s: Screen = f.scr.featured ?? (f.scr.featured = new Screen(f.ui, 'f_featured')); s.clear(); s.build(() => { wrFeatured(f); pageEnter(f.ui, s.root, 'featured'); }); }

// ================= ③ 选模式（change-mode）：主菜单上盖一层横幅弹窗 =================
export const WR_MODE = [
  { key: 'rank', name: '排位赛', x: 140, open: false },
  { key: 'pvp', name: '匹配模式', x: 349, open: true },
  { key: 'coop', name: '人机对战', x: 559, open: true },
];
/** polish2：模式圆盘 = 深海蓝径向底 + 顶部亮白蓝高光弧 + 外圈淡蓝光晕；当前模式 = 鎏金双环 + 顶部菱形 + 左下 / 右下三角（原版 RANKED 的选中框） */
const MODE_DISC = svg(`<defs><radialGradient id="g" cx="50%" cy="46%" r="54%"><stop offset="0" stop-color="#1d3e72"/><stop offset="0.55" stop-color="#11285a"/><stop offset="0.86" stop-color="#0a1a40"/><stop offset="0.95" stop-color="#1a3a6e"/><stop offset="1" stop-color="#5a8cc8"/></radialGradient><linearGradient id="h" x1="0.2" y1="0" x2="0.6" y2="1"><stop offset="0" stop-color="#f4fbff"/><stop offset="0.35" stop-color="#8fd0ff" stop-opacity="0.75"/><stop offset="0.7" stop-color="#2d6fc0" stop-opacity="0.2"/><stop offset="1" stop-color="#7fb8ff" stop-opacity="0.55"/></linearGradient></defs><circle cx="50" cy="50" r="48" fill="url(#g)"/><circle cx="50" cy="50" r="47" stroke="url(#h)" stroke-width="2.6"/><path d="M13 36 A40 40 0 0 1 70 12" stroke="#ffffff" stroke-opacity="0.5" stroke-width="1.3"/>`, '0 0 100 100', 512, 512);
/** release_full P1-7：模式圆盘外沿金属描边（钢蓝金属环 + 上缘高光，原版圆盘不是空白灰框） */
const MODE_RIM = svg(`<defs><linearGradient id="r" x1="0.2" y1="0" x2="0.7" y2="1"><stop offset="0" stop-color="#e6f4ff"/><stop offset="0.3" stop-color="#7fa8d0"/><stop offset="0.65" stop-color="#22385a"/><stop offset="1" stop-color="#5c86b4"/></linearGradient></defs><circle cx="50" cy="50" r="47.6" stroke="url(#r)" stroke-width="1.6"/><circle cx="50" cy="50" r="45.4" stroke="#04101e" stroke-opacity="0.7" stroke-width="1"/>`, '0 0 100 100', 512, 512);
const MODE_SEL = svg(`<defs><linearGradient id="m" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff0c0"/><stop offset="0.35" stop-color="#d8b062"/><stop offset="0.62" stop-color="#7e5a20"/><stop offset="1" stop-color="#e8c77a"/></linearGradient></defs><circle cx="60" cy="60" r="49" stroke="url(#m)" stroke-width="3.4"/><circle cx="60" cy="60" r="52.6" stroke="#c8aa6e" stroke-opacity="0.45" stroke-width="0.8"/><path d="M60 2.5 l5.5 5.5 -5.5 5.5 -5.5 -5.5z" fill="#0b2a5a" stroke="url(#m)" stroke-width="1.6"/><path d="M8 82 L24 76 L19 95 Z" fill="#0d3b74" stroke="url(#m)" stroke-width="1.8"/><path d="M112 82 L96 76 L101 95 Z" fill="#0d3b74" stroke="url(#m)" stroke-width="1.8"/><path d="M13 84 L19 82 L17 89Z" fill="#7fe0ff"/><path d="M107 84 L101 82 L103 89Z" fill="#7fe0ff"/>`, '0 0 120 120', 512, 512);
export function wrMode(f: F) {
  const ui = f.ui; const { fr, Q, FX, K, X, Y } = wrMap(f); const H = f.H.mode = {} as any; const el: Record<string, any> = H.el = {};
  // 底：主菜单明亮海报模糊垫底（原版 = 大厅虚化）；缺图退回峡谷原画
  el.bg0 = new Icon(ui, fr, WR_TEX.homeBg, -11, { fit: 'cover' });
  el.bg = new Icon(ui, fr, null, -10, { fit: 'cover', noSkel: true }); blurInto(el.bg as any, POSTER, 6, 'saturate(1.05) brightness(0.62)', 'modebg');
  el.dim = hexP(ui, fr, { radius: 0, top: 0x041020, bottom: 0x020810, border: 0, borderW: 0, alpha: 0.35, z: -8 });
  // 横幅：雾蓝雪山原画 + 半透明深蓝 + 上沿满宽金线 + 下沿两端收的金线
  el.bandImg = new Icon(ui, FX(66, 327), '/riot/frontend/lobby/parties-background.jpg', 0.6, { fit: 'cover', crop: [0, 0.1, 1, 0.95] });
  el.band = hexP(ui, FX(66, 327), { radius: 0, top: 0x15262e, bottom: 0x0b171d, border: 0, borderW: 0, alpha: 0.62, z: 1 }); // release_full P1-7：原版面板 = 去饱和深青灰 + 雾山（原来饱和蓝）
  el.bandL = fadeG(f, { x: fr.x, y: Y(66), w: X(140) - fr.x, h: Y(327) - Y(66) }, linG('h', [[0, '#06101c', 0.7], [1, '#06101c', 0]]), 1.2);
  el.bandR = glow(ui, { x: X(560), y: Y(66), w: fr.x + fr.w - X(560), h: Y(327) - Y(66) }, linG('h', [[0, '#06101c', 0], [1, '#06101c', 0.7]]), { z: 1.2, additive: false });
  el.bandMist = glow(ui, { x: X(240), y: Y(170), w: X(640) - X(240), h: Y(330) - Y(170) }, radial('#7fd8e8', [[0, 0.22], [1, 0]], 256, 128), { z: 1.3, opacity: 0.8 });
  el.lineT = P(ui, FX(65.4, 66.9), 0xd2b574, 0x8a7038, 1, 2);
  el.lineB = hexP(ui, { x: X(67), y: Y(326.2), w: X(631) - X(67), h: Y(327.6) - Y(326.2) }, { radius: 0, top: 0xc9ad6a, bottom: 0x8a7038, border: 0, borderW: 0, alpha: 1, z: 2 });
  el.lineBc = icon(f, Q(559, 322, 9), ICON.chev, 3, { opacity: 0.85 });
  el.title = mt(f, 349.35, 87, '选择模式', 19, { anchorX: 'center', ls: 0.15, pal: 'white' }); // pixel_fix_v5：原版 CHANGE MODE 白字、无金线
  el.close = icon(f, Q(657, 86, 15), ICON.close);
  H.back = hitW(f, 657, 86, 30, 30, () => f.showHome(), '关闭', 'quit');
  const cur = WR_MODE.find(m => m.key === f.wrModeKey && m.open)?.key ?? 'pvp';
  el.modes = WR_MODE.map(m => {
    const o: any = {}; const on = m.key === cur;
    o.halo = glow(ui, Q(m.x, 186, on ? 190 : 165), radial('#3a9cff', [[0.5, 0], [0.62, on ? 0.5 : 0.32], [0.8, 0.08], [1, 0]]), { z: 2.5, opacity: 0.9, pulse: on ? [2.6, 0.02] : undefined });
    o.disc = icon(f, Q(m.x, 186, 143), MODE_DISC, 3); /* pixel_fix_v3 P2-2：圆盘 +5% */ // release_full P1-7：深海军蓝盘 + 亮蓝细边（原来饱和宝蓝），直径按参考 128.6 外沿微调
    o.rim = icon(f, Q(m.x, 186, 147), MODE_RIM, 3.2);
    if (on) { o.sel = icon(f, Q(m.x, 186, 160), MODE_SEL, 4.5); o.selG = glow(ui, Q(m.x, 186, 150), radial('#ffd47a', [[0.82, 0], [0.9, 0.45], [1, 0]]), { z: 4.4, opacity: 0.8 }); }
    if (m.key === 'rank') {
      o.em = new Icon(ui, Q(m.x, 184, 88), WR_TEX.rankIron, 5, {});
      o.emFb = icon(f, Q(m.x, 186, 60), ICON.shield, 4);
    } else o.em = icon(f, Q(m.x, 186, 54), m.key === 'pvp' ? ICON.pvp : ICON.coop, 5);
    o.label = mt(f, m.x, 282, m.name, 13, { anchorX: 'center', ls: 0.12, pal: m.open ? 'platinum' : 'white' });
    if (!m.open) { o.lock = wt(f, m.x, 299, '敬请期待', 8.5, 0x9a9486, { anchorX: 'center' }); o.lock.setVisible?.(false); } // pixel_fix_v3 P2-2：原版排位下没有「敬请期待」
    o.hit = hitW(f, m.x, 200, 140, 150, () => { if (m.open && f.stage === 'mode') { f.wrModeKey = m.key; f.enterParty(); } }, m.name, m.open ? 'gold' : 'grid', true);
    return o;
  });
  H.enter = el.modes[1].hit; // 截图 / 自检脚本：H.mode.enter = 匹配模式
}
export function buildWRMode(f: F) { const s: Screen = f.scr.mode ?? (f.scr.mode = new Screen(f.ui, 'f_mode')); s.clear(); s.build(() => { wrMode(f); pageEnter(f.ui, s.root, 'mode'); }); }

// ================= ④ 匹配确认（match-found-2） =================
export const WR_ACCEPT_TXT = { head: '找到对局', sub: (k?: string) => k === 'coop' ? '人机对战' : '匹配模式 · 召唤师峡谷', count: (n: number) => `已接受：${n}/10`, accept: '接受', accepted: '已接受', decline: '拒绝' };
/** 倒计时环：在 Icon 着色器后按角度裁掉（从 12 点顺时针保留 uL ∈ [0,1] 的一段），独立着色器缓存键 */
function arcCut(ic: Icon) {
  const u: any = ic.uni; u.uL = { value: 1 };
  const prev = ic.mat.onBeforeCompile;
  ic.mat.onBeforeCompile = (sh, r) => {
    prev.call(ic.mat, sh, r); sh.uniforms.uL = u.uL;
    sh.fragmentShader = 'uniform float uL;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      #ifdef USE_MAP
      { vec2 pp = vMapUv - 0.5; float a = mod(degrees(atan(pp.x, pp.y)) + 360.0, 360.0) / 360.0; if (a > uL) discard; }
      #endif`);
  };
  ic.mat.customProgramCacheKey = () => 'uiicon-wrarc';
}
const sceneDisc = (url: string) => url;
/** 圆形裁剪按未变换的 uv（Icon 自带的 round 用 vMapUv，cover 裁切后圆会变成方块） */
export function rawRound(ic: Icon) {
  const prev = ic.mat.onBeforeCompile;
  ic.mat.onBeforeCompile = (sh, r) => {
    prev.call(ic.mat, sh, r);
    sh.vertexShader = 'varying vec2 vRawUv;\n' + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n  vRawUv = uv;');
    sh.fragmentShader = 'varying vec2 vRawUv;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n  { float rr = length(vRawUv - 0.5); if (rr > 0.5) discard; diffuseColor.a *= 1.0 - smoothstep(0.49, 0.5, rr); }');
  };
  ic.mat.customProgramCacheKey = () => 'uiicon-rawround';
}
/** 接受键：两侧斜切的梯形（上宽下窄，外沿青色描边，内层深青渐变），127×36 视口 */
const BTN_TRAP = svg(`<defs><linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#21465a"/><stop offset="1" stop-color="#0a1b27"/></linearGradient></defs><path d="M2 3 H125 L113 33 H14 Z" fill="#06121a" stroke="#2a9fc0" stroke-width="2.4"/><path d="M9 7 H118 L109 29 H18 Z" fill="url(#b)" stroke="#8fe3f5" stroke-width="1"/>`, '0 0 127 36', 508, 144);
/** polish2：匹配确认的外圈金环 / 翼饰 / 接受键 / 就绪菱形 */
const ACC_OUTER = svg(`<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8a96a2"/><stop offset="0.4" stop-color="#3a444e"/><stop offset="0.7" stop-color="#1e252c"/><stop offset="1" stop-color="#6a7682"/></linearGradient></defs><circle cx="50" cy="50" r="48.2" stroke="url(#g)" stroke-width="1.8"/><circle cx="50" cy="50" r="47.0" stroke="#11161b" stroke-opacity="0.8" stroke-width="0.5"/>`, '0 0 100 100', 768, 768); // release_full P1-3：去掉顶部金菱形装饰（原版外圈只有细环）
const ACC_TRAP = svg(`<defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f8aa0"/><stop offset="0.5" stop-color="#155a6c"/><stop offset="1" stop-color="#0a2c38"/></linearGradient><linearGradient id="g" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8a6a30"/><stop offset="0.5" stop-color="#f6e0a4"/><stop offset="1" stop-color="#8a6a30"/></linearGradient></defs><path d="M2 2 H138 L124 38 H16 Z" fill="#061820" stroke="url(#g)" stroke-width="2.8"/><path d="M8.5 6 H131.5 L120 34 H20 Z" fill="url(#f)" stroke="#8ff0ff" stroke-width="1"/><path d="M11 7.5 H129" stroke="#e0fcff" stroke-opacity="0.7" stroke-width="1.3"/>`, '0 0 140 40', 560, 160);
const ACC_TRAP_DIM = svg(`<path d="M2 2 H138 L124 38 H16 Z" fill="#000" fill-opacity="0.5"/>`, '0 0 140 40', 280, 80);
const BTN_TRAP_DIM = svg(`<path d="M2 3 H125 L113 33 H14 Z" fill="#000" fill-opacity="0.45"/>`, '0 0 127 36', 254, 72);
export function wrReadyModal(f: F) {
  const ui = f.ui; const { fr, Q, R, X, Y, K, k } = wrMap(f); const H = f.H.lobby; const T = WR_ACCEPT_TXT;
  const rc: any = H.rc = {}; const z = 40;
  const gate = () => f.stage === 'ready';
  rc.dim = hexP(ui, fr, { radius: 0, top: 0x03070b, bottom: 0x03070b, border: 0, borderW: 0, alpha: 0.9, z }); // release_full P1-3：参考底下的房间页只剩约 30% 亮度（实测 0.74 只压到约 40%）
  rc.blocker = new Button(ui, fr, '', () => {}, { snd: null, z: z }); (rc.blocker as any).panel.mesh.visible = false; (rc.blocker as any)._blocker = true;
  // polish2（原版 match-found）：外圈细金双环 + 两侧鎏金翼饰；中间明亮峡谷场景圆窗（提亮原画、边缘暗角）；窗沿两层反向慢转的青白电弧 + 发光倒计时弧；10 格就绪菱形；底部金边湛青梯形「接受」
  rc.halo = glow(ui, Q(349, 188, 340), radial('#1e8fd8', [[0.5, 0], [0.66, 0.38], [0.8, 0.08], [1, 0]]), { z: z + 1, opacity: 0.9, pulse: [2.4, 0.025] });
  rc.outer = icon(f, Q(349, 188, 290), ACC_OUTER, z + 1);
  // release_full P1-3：原版 p10–p90 都没有两侧金色牛角翼 + 横线（ACC_WING 不再画）
  rc.scene = sceneWindow(f, Q(349, 188, 226), z + 1);
  rc.sceneTint = glow(ui, Q(349, 188, 227), radial('#02101a', [[0.55, 0], [0.86, 0.45], [0.985, 0.85], [1, 0]]), { z: z + 2, additive: false });
  rc.sceneSky = glow(ui, Q(349, 150, 150), radial('#bfefff', [[0, 0.22], [1, 0]]), { z: z + 2, opacity: 0.7 });
  rc.track = icon(f, Q(349, 188, 257), ring('#0b3b55', 1.5, false, 44), z + 2);
  rc.ring = new Icon(ui, Q(349, 188, 257), null, z + 3, { noSkel: true }); arcCut(rc.ring); rc.ring.setUrl(ring('#46d2ff', 1.5, true, 44));
  rc.elec1 = glow(ui, Q(349, 188, 238), ELEC('#46c8ff', 3), { z: z + 3, opacity: 0.95, rot: 0.22 });
  rc.elec2 = glow(ui, Q(349, 188, 236), ELEC('#9ff0ff', 8, 1.6), { z: z + 3, opacity: 0.75, rot: -0.15 });
  rc.rim = icon(f, Q(349, 188, 228), ring('#bfefff', 0.9, false, 49), z + 3);
  rc.dust = new Dust(ui, R(220, 70, 480, 320), { n: 22, z: z + 4, size: 4.5, opacity: 0.8 });
  rc.mode = icon(f, Q(349, 154, 46), f.wrModeKey === 'coop' ? ICON.coop : ICON.pvp, z + 4);
  rc.head = mt(f, 349, 201, T.head, 14.5, { anchorX: 'center', z: z + 5, pal: 'platinum', glow: 'rgba(0,20,30,0.85)' });
  rc.sub = wt(f, 349, 221, T.sub(f.wrModeKey), 9.5, 0xd8cca0, { anchorX: 'center', z: z + 5, outlineWidth: '5%', outlineColor: 0x02121a });
  // release_full P1-3：原版圆环里没有 10 格就绪菱形（PIP_OFF / PIP_ON 不再画），只留「已接受：n/10」文字
  rc.count = wt(f, 349, 270, T.count(0), 9.8, 0xf4f0e6, { anchorX: 'center', z: z + 5, outlineWidth: '6%', outlineColor: 0x02121a });
  // 接受键：金边湛青梯形（上宽下窄）+ 下方呼吸青光
  rc.btnGlow = glow(ui, R(262, 272, 437, 330), radial('#2ec8ff', [[0, 0.55], [0.6, 0.18], [1, 0]], 256, 96), { z: z + 4, opacity: 0.75, pulse: [1.8, 0.04] });
  rc.btnBg = icon(f, R(286, 284, 413, 318), ACC_TRAP, z + 5);
  rc.btnDimP = icon(f, R(286, 284, 413, 318), ACC_TRAP_DIM, z + 6); rc.btnDimP.setVisible(false);
  rc.btnT = wt(f, 349.5, 300.5, T.accept, 13, 0xffffff, { anchorX: 'center', z: z + 7, ls: 0.18, outlineWidth: '6%', outlineColor: 0x04303e });
  rc.btnDim = { setVisible: (v: boolean) => { rc.btnDimP.setVisible(v && f.accepted); return rc.btnDim; } };
  rc.title = { setVisible() { return rc.title; }, set() { return rc.title; } };
  const acc: any = hitW(f, 349.5, 301, 118, 32, () => { if (!f.accepted) f.accept(); }, '接受', 'gold'); acc.obj.children.forEach((c: any) => (c.renderOrder = z + 8));
  acc.label = { set: (s: string) => setT(f, rc.btnT, s), setColor() {} }; rc.accept = acc;
  // release_full P1-3：原版没有「拒绝」键 → 去掉（front.ts 仍会调 rc.decline.setVisible，留空壳；不接受则倒计时结束自动回房间，同原版）
  rc.decline = { setVisible() { return rc.decline; } };
  H.rcAll = Object.values(rc).filter((v: any) => v && typeof v.setVisible === 'function' && v !== rc.btnDimP);
  rc.setL = (L: number) => { (rc.ring.uni as any).uL.value = clamp(L, 0, 1); };
  H.rcAll.forEach((n: any) => n.setVisible(gate()));
  void X; void Y;
}
export function wrReadyTick(f: F, dt: number, left: number) {
  const H = f.H.lobby; const rc = H.rc; const t = f.rcT;
  if (!f.rcBots) f.rcBots = Array.from({ length: 9 }, () => 0.6 + Math.random() * 3.4); // 9 个电脑：0.6–4 秒内各自随机接受（单机补位，不影响对局）
  const n = (f.accepted ? 1 : 0) + f.rcBots.filter((x: number) => x <= t).length;
  setT(f, rc.count, WR_ACCEPT_TXT.count(n));
  for (let i = 0; i < 10; i++) rc['pipOn' + i]?.setVisible(i < n); // polish2：10 格就绪菱形
  rc.setL(left / SELECT.readyTime);
  rc.btnDim.setVisible(true); setT(f, rc.btnT, f.accepted ? WR_ACCEPT_TXT.accepted : WR_ACCEPT_TXT.accept);
  if (f.accepted && n >= 10) { f.acceptedAt += dt; if (f.acceptedAt > 0.8) void f.showSelect(); }
  else if (!f.accepted && left <= 0) f.showLobby('未在规定时间内接受对局');
}

// =====================================================================================
// gap/wr_ui batch1b：⑤ 选英雄（select-your-champion）+ ⑥ 备战（choose-your-loadout，stage = final）+ ⑦ 进局加载页（loading-transition 末帧）
// 和 front.ts 的接口与旧 mRiftSelectRef / mLoading 同名同结构（H.sel.ally / grid / filters / lock / timer …，H.load.cards / dash / status）。
// 英雄头像 / 原画 / 加载图一律用本地已有的（champTex / champLoadTex，assets_riot），程序不画人物；图标是自己画的 SVG。
// =====================================================================================
const SV = {
  friend: svg(`<circle cx="26" cy="22" r="9" ${st()}/><path d="M10 50c0-10 7-16 16-16s14 5 16 12" ${st()}/><path d="M46 36v16M38 44h16" ${st(G, 4)}/>`),
  chatS: svg(`<path d="M10 14h44v28H30l-12 9v-9h-8z" ${st()}/>`),
  micOff: svg(`<rect x="24" y="8" width="16" height="30" rx="8" ${st()}/><path d="M16 30c0 9 7 16 16 16s16-7 16-16M32 46v10" ${st()}/><path d="M12 12l40 40" ${st('#c8aa6e', 4)}/>`),
  spkOff: svg(`<path d="M10 26h10l14-12v36L20 38H10z" ${st()}/><path d="M42 24l14 16M56 24L42 40" ${st(G, 4)}/>`),
  grid: svg(`<path d="M12 12h12v12H12zM28 12h12v12H28zM44 12h8v12h-8zM12 28h12v12H12zM28 28h12v12H28zM44 28h8v12h-8zM12 44h12v8H12zM28 44h12v8H28zM44 44h8v8h-8z" fill="${GH}"/>`),
  up: svg(`<path d="M16 40l16-16 16 16" ${st(G, 5)}/>`), dn: svg(`<path d="M16 24l16 16 16-16" ${st(G, 5)}/>`),
  left: svg(`<path d="M40 10L18 32l22 22" ${st('#8a7f69', 3.5)}/>`), right: svg(`<path d="M24 10l22 22-22 22" ${st('#8a7f69', 3.5)}/>`),
  lock: svg(`<rect x="16" y="28" width="32" height="24" rx="3" ${st(GH, 4)}/><path d="M22 28v-6a10 10 0 0 1 20 0v6" ${st(GH, 4)}/>`),
  warn: svg(`<path d="M32 8l24 24-24 24L8 32z" ${st('#e04a3a', 4)}/><path d="M32 22v14M32 42v2" ${st('#e04a3a', 5)}/>`),
  tank: svg(`<path d="M32 8l20 8v14c0 13-9 21-20 26C21 51 12 43 12 30V16z" ${st('#a09b8c', 4)}/>`),
  carry: svg(`<path d="M14 50L46 18M40 16h8v8M18 40l6 6" ${st('#a09b8c', 4)}/><path d="M50 50L34 34" ${st('#a09b8c', 4)}/>`),
};
const LOCK_ON = svg(`<defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f8aa0"/><stop offset="0.5" stop-color="#155a6c"/><stop offset="1" stop-color="#0a2c38"/></linearGradient><linearGradient id="g" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8a6a30"/><stop offset="0.5" stop-color="#f6e0a4"/><stop offset="1" stop-color="#8a6a30"/></linearGradient></defs><path d="M2 2 H178 L162 38 H18 Z" fill="#061820" stroke="url(#g)" stroke-width="2.6"/><path d="M9 6 H171 L157 34 H23 Z" fill="url(#f)" stroke="#8ff0ff" stroke-width="1"/><path d="M12 7.5 H168" stroke="#e0fcff" stroke-opacity="0.7" stroke-width="1.3"/>`, '0 0 180 40', 720, 160);
const LOCK_OFF = svg(`<defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a3038"/><stop offset="1" stop-color="#11151a"/></linearGradient></defs><path d="M2 2 H178 L162 38 H18 Z" fill="#0a0d10" stroke="#6a5a3a" stroke-width="2.2"/><path d="M9 6 H171 L157 34 H23 Z" fill="url(#f)" stroke="#4a5560" stroke-width="1"/>`, '0 0 180 40', 720, 160);
const LOCK_TRAP = svg(`<defs><linearGradient id="l" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1d4152"/><stop offset="1" stop-color="#0a1a24"/></linearGradient></defs><path d="M2 3 H174 L160 33 H16 Z" fill="#06121a" stroke="#2a9fc0" stroke-width="2.2"/><path d="M9 7 H167 L156 29 H20 Z" fill="url(#l)" stroke="#7fd8ee" stroke-width="1"/>`, '0 0 176 36', 704, 144);
const PORTAL2 = svg(`<defs><linearGradient id="s" x1="0" y1="0" x2="0.3" y2="1"><stop offset="0" stop-color="#7c98b4"/><stop offset="0.45" stop-color="#22344a"/><stop offset="0.75" stop-color="#3a5470"/><stop offset="1" stop-color="#14202e"/></linearGradient><linearGradient id="d" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#bff4ff"/><stop offset="1" stop-color="#1e8fe0"/></linearGradient></defs><circle cx="50" cy="50" r="45" stroke="url(#s)" stroke-width="7.5"/><circle cx="50" cy="50" r="45" stroke="#0a1420" stroke-opacity="0.85" stroke-width="7.8" stroke-dasharray="0.5 8.9" stroke-linecap="butt"/><circle cx="50" cy="50" r="45" stroke="#c0d8ee" stroke-opacity="0.35" stroke-width="0.4"/><circle cx="50" cy="50" r="48.9" stroke="#9ab4cc" stroke-opacity="0.55" stroke-width="0.6"/><circle cx="50" cy="50" r="41.3" stroke="#d8f4ff" stroke-opacity="0.7" stroke-width="0.5"/>`, '0 0 100 100', 768, 768);
const CARD_GLOW = svg(`<defs><filter id="b" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2.4"/></filter></defs><rect x="8" y="8" width="84" height="84" stroke="#3fd0ff" stroke-width="3" filter="url(#b)"/>`, '0 0 100 100', 256, 512);
const PORTAL = svg(`<circle cx="50" cy="50" r="44" stroke="#2fb6ff" stroke-opacity="0.25" stroke-width="9"/><circle cx="50" cy="50" r="44" stroke="#58cfff" stroke-width="1.6"/><circle cx="50" cy="50" r="48.5" stroke="#3b5a78" stroke-width="2.5"/>`, '0 0 100 100', 512, 512);
const BIG_RING = svg(`<circle cx="50" cy="50" r="48" stroke="#3a5876" stroke-opacity="0.45" stroke-width="0.8"/><circle cx="50" cy="50" r="45" stroke="#3a5876" stroke-opacity="0.25" stroke-width="0.5"/>`, '0 0 100 100', 512, 512);
const ROLE_ZH: Record<string, string> = { top: '上路', jungle: '打野', mid: '中路', bot: '下路', support: '辅助' };

export function wrSelect(f: F, deps: { champTex: (id: string, k: any) => string; sumChoices: () => { id: string; icon: string }[]; defaultLoadout: (role: string) => string[]; loadChampion: (id: string) => Promise<any>; plainText: (s: string) => string; posIcon: (r: string, v?: string) => string }) {
  const ui = f.ui; const { fr, X, Y, K, R, Q, k, FX } = wrMap(f); const H = f.H.sel; const sel: any[] = H.selOnly = [];
  const S = <T>(n: T): T => { sel.push(n); return n; };
  new Icon(ui, fr, RIFT_TEX.darkBg, -10, { fit: 'cover', crop: [0, 0.09, 0.66, 1] });
  hexP(ui, fr, { radius: 0, top: 0x0a1424, bottom: 0x050b15, border: 0, borderW: 0, alpha: 0.88, z: -9.5 }); // release_full P1-4：原版近乎平涂的深藏青底（原 0.4 偏亮发雾）
  H.splash = new Icon(ui, fr, null, -9, { fit: 'cover', opacity: 0.08 });
  // polish2：中间蓝色背光 + 顶 / 底渐隐（release_full：背光收到很淡，保证格子下英雄名对比度）
  glow(ui, Q(349, 200, 470), radial('#1f78d0', [[0, 0.42], [0.55, 0.14], [1, 0]]), { z: -8.8, opacity: 0.22 });
  fadeG(f, FX(0, 64), linG('v', [[0, '#03070d', 0.75], [1, '#03070d', 0]]), -8.7);
  fadeG(f, FX(300, 393), linG('v', [[0, '#03070d', 0], [1, '#03070d', 0.7]]), -8.7);
  S(icon(f, Q(349, 240, 330), BIG_RING, -8, { opacity: 0.18 })); // release_full P1-4：大同心圆压到很淡
  const choices = new Map<string, string>(deps.sumChoices().map(c => [c.id, c.icon]));
  // 左：我方 5 行（行心 y 70/123/175/228/281；技能两格 x 18；头像圆 x 56 r 20；两行字 x 87）
  const rows = [70, 123, 175, 228, 281];
  H.sumIcons = [] as any[];
  H.ally = f.blue.map((st: any, i: number) => {
    const me = !st.bot, cy = rows[i];
    if (me) { S(fadeG(f, { x: fr.x, y: Y(cy - 26), w: X(165) - fr.x, h: K(52) }, linG('h', [[0, '#c9a24e', 0.26], [0.6, '#8a6a2c', 0.1], [1, '#8a6a2c', 0]]), -5)); S(P(ui, { x: X(0.5), y: Y(cy - 25), w: K(3), h: K(50) }, 0xffd451, 0xe0a82a, 1, -4)); } // release_full P1-4：原版自己那行 = 左缘亮黄竖条 + 很淡的暖色底，不再整块鎏金卡片
    // release_full P1-4：队友行原版无边框（只有行间细分隔线），不再画玻璃卡片
    const lo = me ? f.sumPick : deps.defaultLoadout(st.role);
    const d = S(new Icon(ui, Q(18, cy - 9, 16), choices.get(lo[0] ?? '') ?? null, 2)), fx = S(new Icon(ui, Q(18, cy + 9, 16), choices.get(lo[1] ?? '') ?? null, 2));
    if (me) H.sumIcons = [d, fx];
    const ring = S(icon(f, Q(56, cy, 46), ring2(me ? '#d8b25a' : '#5d6b80'), 3));
    const ic = S(new Icon(ui, Q(56, cy, 40), null, 2, { round: true })); ic.setVisible(false);
    const pos = S(new Icon(ui, Q(56, cy + 19, 13), deps.posIcon(st.role, '-blue'), 4));
    const l1 = S(wt(f, 87, cy - 8, '选择中…', 11, me ? 0xf0c860 : 0xf0ece2));
    const l2 = S(wt(f, 87, cy + 9.5, st.name, 9.2, me ? 0xe8d6a0 : 0x9a9688, { maxWidth: K(68) }));
    if (i < 4) S(fadeG(f, R(6, cy + 26.2, 156, cy + 27), linG('h', [[0, '#5a6a7e', 0.1], [0.5, '#5a6a7e', 0.75], [1, '#5a6a7e', 0.1]]), -4)); // polish2：行间细分隔线
    return { ring, ic, pos, nm: null, sub: stub(), ptr: null, champ: '', l1, l2, st };
  });
  H.enemy = f.red.map(() => ({ sub: stub() }));
  // 左下：4 个小键（加好友 / 聊天 / 麦克风 / 扬声器，只有外观）
  S(hexP(ui, R(10, 360, 153, 384), { radius: K(2), top: 0x0d141d, bottom: 0x090d13, border: 0x2f3a48, borderW: 1, alpha: 0.85, z: 2 }));
  [[SV.friend, 27], [SV.chatS, 63], [SV.micOff, 99], [SV.spkOff, 134]].forEach(([u, x]) => S(icon(f, Q(x as number, 372, 13), u as string, 4, { opacity: 0.8 })));
  // 上：标题 + 倒计时
  // polish1：标题 = 鎏金渐变字，倒计时 = 白金大数字（MetalText，set 同 Label）
  H.title = mt(f, 349.35, 11.5, '选择你的英雄！', 12.5, { anchorX: 'center', ls: 0.08, pal: 'gold' }); const ttl = H.title; H.title = { set: (s: string) => ttl.set(s), setVisible: (v: boolean) => ttl.setVisible(v) };
  H.timer = mt(f, 349.35, 30, String(SELECT.time), 19, { anchorX: 'center', pal: 'platinum', font: 'title', glow: 'rgba(90,200,255,0.55)' });
  S(glow(ui, Q(349, 21, 120), radial('#3aa8ff', [[0, 0.45], [1, 0]]), { z: 1, opacity: 0.6 }));
  S(goldLine(ui, R(300, 40.5, 398.7, 42), 6)); // polish1：标题下金线中心展开
  titleWings(f, 349.35, 13, 66, 118).forEach(S); // polish2：原版标题两侧金色括线
  S(new EnergyRing(ui, Q(349, 240, 300), { z: -8.5, a: 0x2f8fd0, b: 0x8a7240, opacity: 0.1, spin: 0.3, seg: 90 })); // release_full P1-4：能量环压淡
  sel.push(ttl, H.timer); // 最终阶段换成备战页自己的标题 / 倒计时
  H.phase = stub();
  // 筛选行（y 52）：全部 + 5 路
  const roles = ['all', 'top', 'jungle', 'mid', 'bot', 'support'] as const; const fxs = [225, 267, 308, 350, 390, 430];
  H.filters = roles.map((r, j) => {
    const cx = X(fxs[j]), cy = Y(52), B = 44; const s = K(15);
    const b: any = new Button(ui, { x: cx - B / 2, y: cy - B / 2, w: B, h: B }, '', () => f.riftFilter(r), r === 'all' ? { snd: 'grid', z: 10 } : { snd: 'grid', z: 10, skin: { normal: deps.posIcon(r), hover: deps.posIcon(r, '-hover'), pressed: deps.posIcon(r, '-blue') } });
    b.panel.mesh.visible = false; if (b.skinIcon) b.skinIcon.layout?.({ x: cx - s / 2, y: cy - s / 2, w: s, h: s });
    if (r === 'all') b.obj.add(new Icon(ui, { x: cx - s / 2, y: cy - s / 2, w: s, h: s }, SV.grid, 11, { noSkel: true }).obj);
    sel.push(b); return { b, r };
  });
  H.filterName = stub();
  // 英雄格：5 列 × 3 行（列心 x 225/286/349/411/473，行心 y 97.5/164/230，头像 48，名字在下 +32.5）
  const colX = [225, 286, 349, 411, 473], rowY = [97.5, 164, 230], CS = K(48);
  H.grid = Array.from({ length: 15 }, (_v, j) => {
    const cx = X(colX[j % 5]), cy = Y(rowY[(j / 5) | 0]), x = cx - CS / 2, y = cy - CS / 2;
    const frm = S(hexP(ui, { x: x - 1.5, y: y - 1.5, w: CS + 3, h: CS + 3 }, { radius: 1, top: 0x07101a, bottom: 0x07101a, border: 0x3c4a64, borderW: 1.4, alpha: 1, z: 0 }));
    const ic = S(new Icon(ui, { x, y, w: CS, h: CS }, null, 1));
    const bs = Math.max(44, CS); const btn: any = S(new Button(ui, { x: cx - bs / 2, y: cy - bs / 2, w: bs, h: bs }, '', () => f.riftHover(H.grid[j].id), { snd: 'grid', z: 10 })); btn.panel.mesh.visible = false;
    const nm = S(new Label(ui, cx, y + CS + K(3), '', { size: K(8.5), color: 0xe2dccd, anchorX: 'center', z: 3, outlineWidth: '10%', outlineColor: 0x02060c })); // release_full P1-4：名字提亮 + 描边，深底上高对比
    const selF = (() => { const bw = Math.max(1, K(0.9)), x0 = x - 1.5, y0 = y - 1.5, W = CS + 3; const ps = [[x0, y0, W, bw], [x0, y0 + W - bw, W, bw], [x0, y0, bw, W], [x0 + W - bw, y0, bw, W]].map(([a, b, c, d]) => new Panel(ui, { x: a, y: b, w: c, h: d }, { radius: 0, top: 0xf4f4f0, bottom: 0xf4f4f0, border: 0, borderW: 0, alpha: 1, z: 2.5 })); return { ps, setVisible(v: boolean) { ps.forEach(p => p.setVisible(v)); return this; } }; })(); selF.setVisible(false); // pixel_fix_v3 P2-7：原版选中格 = 白色细框（不是金框外辉）
    { const bs2 = K(9.5), bx = x + CS - bs2 * 0.85, by = y - bs2 * 0.15; S(new Panel(ui, { x: bx, y: by, w: bs2, h: bs2 }, { radius: K(1.6), top: 0x3a8ae0, bottom: 0x1d58b0, border: 0xa8d4ff, borderW: 0.8, alpha: 1, z: 3 })); S(new Label(ui, bx + bs2 / 2, by + bs2 * 0.12, '6', { font: FONT_TITLE, size: bs2 * 0.78, color: 0xffffff, anchorX: 'center', z: 3.5 })); } // pixel_fix_v3 P2-7：头像右上蓝色「6」熟练度角标
    return { fr: frm, ic, btn, nm, id: '', selF };
  });
  // 翻页（参考图是上下滑动；这里两个 44 键贴在网格右侧）
  const pg = (u: string, cy: number, d: number) => { const b: any = S(new Button(ui, { x: X(506) - 22, y: Y(cy) - 22, w: 44, h: 44 }, '', () => f.riftPage(d), { snd: 'grid', z: 10 })); b.panel.mesh.visible = false; const ic = icon(f, Q(506, cy, 14), u, 11); b.obj.add(ic.obj); const se = b.setEnabled.bind(b); b.setEnabled = (e: boolean) => { se(e); ic.setOpacity(e ? 1 : 0.3); return b; }; return b; };
  H.pageUp = pg(SV.up, 130, -1); H.pageDn = pg(SV.dn, 200, 1);
  // 右：英雄名（x 575，y 51）+ 分隔线 y 73 + 5 个技能圆（参考图的皮肤圆位置）+ 技能名 / 说明
  H.pickRole = S(icon(f, Q(563, 51, 14), SV.carry, 6));
  const pn = S(wt(f, 575, 51, '选择一名英雄', 11.5, 0xf0ece2, { maxWidth: K(110) })); H.pickName = { set: (s: string) => setT(f, pn, s) };
  H.pickSub = stub(); H.pickPos = stub();
  S(P(ui, R(543, 72.6, 682, 73.4), 0x5b5240, 0x5b5240, 1, 3));
  const SP: [number, number][] = [[557, 104], [607, 104], [658, 104], [557, 155], [607, 155]];
  H.spells = SP.map(([x, y], j) => {
    const rg = S(icon(f, Q(x, y, 36), ring2(j === 0 ? '#d8b25a' : '#5d6b80'), 4)); const ic = S(new Icon(ui, Q(x, y, 31), null, 3, { round: true })); ic.setVisible(false); rg.setVisible(false);
    const btn: any = S(new Button(ui, { x: X(x) - 22, y: Y(y) - 22, w: 44, h: 44 }, '', () => H.showSpell(j), { snd: 'grid', z: 10 })); btn.panel.mesh.visible = false; btn.setVisible(false);
    return { ic, rg, btn };
  });
  const tt = S(new Label(ui, X(543), Y(200) - K(11) * 0.625, '', { size: K(11), color: 0xd8d2c2, z: 6, maxWidth: K(139) })); // 技能名走 Noto：方正大黑缺字时 troika 会去外网拉兜底字体，卡住 pending
  const tb = S(new Label(ui, X(543), Y(212), '', { size: K(8.6), color: 0xc9c4b6, z: 6, maxWidth: X(682) - X(543), lineHeight: 1.45 }));
  H.spellTipTitle = tt; H.spellTipBody = tb; H.hint = [];
  H.showSpell = (j: number) => {
    const info = H.spellInfo?.[j]; if (!info) return; f.rs.hintSeen = true;
    tt.set(info.name); const body = info.body.length > 150 ? info.body.slice(0, 148) + '…' : info.body; tb.set(body);
    H.spells.forEach((s: any, q: number) => s.rg.setColor?.(q === j));
  };
  H.onPick = (id: string) => {
    H.spells.forEach((s: any) => { s.ic.setVisible(false); s.rg.setVisible(false); s.btn.setVisible(false); }); tt.set(''); tb.set(''); H.spellInfo = []; if (!id) return;
    void deps.loadChampion(id).then(d => {
      if (H !== f.H.sel || f.rs?.shown !== id) return;
      const list = [{ name: `被动：${d.passive.name}`, image: d.passive.image, body: deps.plainText(d.passive.description) }, ...d.spells.map((sp: any, q: number) => ({ name: `${'QWER'[q]}：${sp.name}`, image: sp.image, body: deps.plainText(sp.description) }))].slice(0, 5);
      H.spellInfo = list; list.forEach((sp, q) => { const s = H.spells[q]; s.ic.setUrl(sp.image); s.ic.setVisible(f.stage === 'select'); s.rg.setVisible(f.stage === 'select'); s.btn.setVisible(f.stage === 'select'); });
      H.showSpell(0);
    }).catch(() => {});
  };
  // 下：锁定（梯形键 x 261–437，y 344–379）
  const lockGlow = S(glow(ui, R(236, 326, 462, 393), radial('#2ec8ff', [[0, 0.6], [0.6, 0.18], [1, 0]], 256, 96), { z: 7.5, opacity: 0.75, pulse: [1.8, 0.04] }));
  const lockBg = S(icon(f, R(258, 343, 440, 380), LOCK_ON, 8)); // polish2：锁定 = 原版金边湛青梯形 + 下方呼吸青光（禁用 = 灰钢梯形）
  const lr = R(261, 344, 437, 379);
  H.lock = new Button(ui, { x: lr.x, y: Math.min(lr.y, fr.y + fr.h - 44), w: lr.w, h: Math.max(44, lr.h) }, '锁定', () => f.riftLock(), { snd: 'lock', size: K(13), z: 10 }); H.lock.panel.mesh.visible = false; sel.push(H.lock);
  if (H.lock.label) { H.lock.label.text.fontSize = K(14); H.lock.label.text.letterSpacing = 0.2; H.lock.label.text.outlineWidth = '6%'; H.lock.label.text.outlineColor = 0x062a44; H.lock.label.move(H.lock.label.x, lr.y + lr.h / 2 - K(14) * 0.62); }
  let lockE: boolean | null = null; const le = H.lock.setEnabled.bind(H.lock); H.lock.setEnabled = (e: boolean) => { le(e); if (lockE !== e) { lockE = e; lockBg.setUrl(e ? LOCK_ON : LOCK_OFF); lockGlow.setOpacity(e ? 0.75 : 0); } H.lock.label?.setColor(e ? 0xffffff : 0x9a9688); return H.lock; };
  // 右下：召唤师两格（x 645 / 674，y 365）；符文入口 + 基石同一行在左边（release_full P1-4）
  { const SS = K(26), x0 = X(645) - SS / 2, w = f.w; const pw = 5 * (44 + 6) + 10, ph = 2 * (44 + 18) + 34; f.mkSumPicker(x0, Y(365) - SS / 2, SS, X(674) - X(645) - SS, { x: w - pw, y: Math.max(0, f.h - 44 - 10 - ph), s: 44, cols: 5 }, false, { x: X(565.75) - K(15.5), y: Y(365) - K(15.5), s: K(31), keyX: X(612.75), keyS: K(27) }); } // release_full P1-4：符文圆键（x 565.75 ⌀31）: 基石（612.75 ⌀27）+ 两个召唤师技能（644.5 / 675 ⌀26），y 365，参考 21_select-your-champion 实测
  wrLoadout(f, deps);
  H.tick = () => wrSelTick(f, deps);
  pageEnter(ui, ui.parent ?? ui.root, 'select'); // polish1：切页入场
}
/** 圆框（头像 / 技能圆） */
function ring2(c: string) { return svg(`<circle cx="50" cy="50" r="46" stroke="${c}" stroke-width="5"/>`, '0 0 100 100', 256, 256); }
function wrSelTick(f: F, deps: any) {
  const H = f.H.sel; if (!H?.sumIcons) return;
  const key = f.sumPick.join(','); if (H.sumShown !== key) { H.sumShown = key; const m = new Map<string, string>(deps.sumChoices().map((c: any) => [c.id, c.icon])); H.sumIcons.forEach((ic: any, i: number) => ic.setUrl(m.get(f.sumPick[i]) ?? null)); }
  // 我方行第一行：选中 / 锁定的英雄名（参考图「Selecting…」→「Garen」）
  H.ally.forEach((u: any) => { const st = u.st; const c = st.locked ? st.champ : st.hover; setT(f, u.l1, st.locked ? f.hn(st.champ) : '选择中…' /* full_playtest_v4：原版未锁定一律 Selecting...，不再显示「劫…」这类英雄名 + 省略号（c 保留给头像） */ + (c ? '' : '')); u.l1.setColor(!st.bot ? 0xf0c860 : st.locked ? 0xf0ece2 : 0xb8b2a4); });
  const final = f.stage === 'final';
  if (final !== !!H.loadOn) { H.loadOn = final; H.selOnly.forEach((n: any) => n.setVisible(!final)); H.load.all.forEach((n: any) => n.setVisible(final)); if (final) H.load.fill(); }
  if (final) { H.load.timer.set(String(Math.max(0, Math.ceil(SELECT.final - f.rs.finalT)))); H.load.tick3d?.(); }
  const me = f.blue.find((s: any) => !s.bot); const cur = me ? (me.locked ? me.champ : me.hover) : '';
  H.grid?.forEach((g: any) => { const on = !final && !!g.id && g.id === cur; if (g.selF && g._selOn !== on) { g._selOn = on; g.selF.setVisible(on); } });
}

// ---------- ⑥ 备战（choose-your-loadout）：全员锁定后的 final 阶段；5 名队友原画竖卡 + 中间传送门圈、皮肤条、阵容提示 ----------
function wrLoadout(f: F, deps: any) {
  const ui = f.ui; const { fr, X, Y, K, R, Q } = wrMap(f); const H = f.H.sel; const L: any = H.load = { all: [] as any[] };
  const A = <T>(n: T): T => { L.all.push(n); return n; };
  A(hexP(ui, fr, { radius: 0, top: 0x0a1a2c, bottom: 0x05101c, border: 0, borderW: 0, alpha: 0.55, z: -8.5 }));
  A(icon(f, Q(26, 16, 15), ICON.back, 6)); A(wt(f, 44, 16.5, '更换英雄', 12.5, 0xefe9da));
  A(mt(f, 349.35, 12, '准备你的出战配置', 12, { anchorX: 'center', ls: 0.08, pal: 'gold' })); titleWings(f, 349.35, 13, 64, 118).forEach(A);
  L.timer = A(new Label(ui, X(349.35), Y(31) - K(19) * 0.625, String(SELECT.final), { font: FONT_TITLE, size: K(19), /* pixel_fix_v3 P2-11：倒计时数字加大 */ color: 0xf4f0e6, anchorX: 'center', z: 6 }));
  // polish2：原版传送门 = 明亮峡谷场景圆窗 + 厚重钢蓝金属环（分段刻痕 + 两颗蓝宝石）+ 内沿青光；脚下蓝色地光
  A(glow(ui, Q(349, 146, 330), radial('#1f86e0', [[0.4, 0.35], [0.7, 0.12], [1, 0]]), { z: -7.9, opacity: 0.9 }));
  A(sceneWindow(f, Q(349, 146, 214), -7.6, 1.35));
  A(glow(ui, Q(349, 146, 216), radial('#02101a', [[0.6, 0], [0.9, 0.4], [0.985, 0.75], [1, 0]]), { z: -7.5, additive: false }));
  A(glow(ui, Q(349, 146, 226), ring('#3fc8ff', 2.4, true, 45), { z: -7.4, opacity: 0.9, pulse: [2.6, 0.015] }));
  A(icon(f, Q(349, 146, 262), PORTAL2, -7));
  A(glow(ui, R(150, 236, 548, 300), radial('#2a90d8', [[0, 0.5], [1, 0]], 256, 64), { z: -7.8, opacity: 0.7 }));
  // 5 张竖卡：中间（自己）大，两侧小；我方顺序 = 我在中间，其余左右排开（参考图：左 2 / 中 / 右 2）
  const meI = Math.max(0, f.blue.findIndex((s: any) => !s.bot)); const order = [...f.blue.keys()].filter(i => i !== meI); const seat = [order[0], order[1], meI, order[2], order[3]];
  const CX = [112, 225, 349, 481, 592];
  L.cards = seat.map((si, j) => {
    const st = f.blue[si]; const big = j === 2; const cw = big ? 104 : 80, y0 = big ? 64 : 112, y1 = 268;
    const r = R(CX[j] - cw / 2, y0, CX[j] + cw / 2, y1);
    const img = A(new Icon(ui, r, null, -6, { fit: 'cover', crop: [0, 0.02, 1, 0.78] }));
    const cardN: any[] = [img]; cardN.push(A(box(ui, r, big ? 0x8fe4ff : j === 1 || j === 3 ? 0x2f8ab8 : 0x2f7aa0, big ? 1.8 : 1.3, -5)));
    if (j === 1 || j === 3) A(glow(ui, { x: r.x - K(8), y: r.y - K(8), w: r.w + K(16), h: r.h + K(16) }, CARD_GLOW, { z: -6.5, opacity: 0.85 })); // polish2：传送门两侧卡 = 青色光框
    cardN.push(A(hexP(ui, R(CX[j] - cw / 2, y1 - 26, CX[j] + cw / 2, y1), { radius: 0, top: 0x000000, bottom: 0x000000, border: 0, borderW: 0, alpha: 0.35, z: -5 })));
    const lo = !st.bot ? f.sumPick : deps.defaultLoadout(st.role); const ch = new Map<string, string>(deps.sumChoices().map((c: any) => [c.id, c.icon]));
    A(new Icon(ui, Q(CX[j] - 46, 286, 11), ch.get(lo[0]) ?? null, 4)); A(new Icon(ui, Q(CX[j] - 46, 299, 11), ch.get(lo[1]) ?? null, 4));
    const n1 = A(wt(f, CX[j], 288, '', 10, big ? 0xf0c860 : 0xf0ece2, { anchorX: 'center' }));
    A(wt(f, CX[j], 302, st.name, 8.8, big ? 0xe8d6a0 : 0x9a9688, { anchorX: 'center', maxWidth: K(84) }));
    return { img, n1, si, j, cardN };
  });
  // release_full P1-4：中间（自己）+ 最外两侧队友接 3D 全身模型（参考：中间 Jinx 站在传送门圆环里、两侧 Blitzcrank / Garen 模型，紧挨传送门的两张仍是卡），
  // 每个位置一个独立 WRStage（离屏渲染，同一 WebGL 上下文）；模型就绪后才藏对应竖卡，拿不到模型（缺资源 / 加载失败）就一直显示原来的高清立绘卡。
  const par = (ui as any).parent; L.stages = [] as any[];
  const SPOT: Record<number, { r: any; foot: number; height: number; yaw: number; ringR: number }> = {
    0: { r: R(8, 96, 176, 292), foot: 0.85, height: 0.7, yaw: 0.45, ringR: 0.62 },
    2: { r: R(224, 58, 474, 300), foot: 0.92, height: 0.97, /* full_playtest_v4：头顶让出标题 + 倒计时（原版头顶约 y 86） */ yaw: -0.12, ringR: 0.7 }, // pixel_fix_v3 P1-9：原版中间英雄从圆环顶延伸到名牌（约大 25%）
    4: { r: R(522, 96, 690, 292), foot: 0.85, height: 0.7, yaw: -0.45, ringR: 0.62 },
  };
  L.mount3d = () => {
    const prev = (ui as any).parent; (ui as any).parent = par;
    try {
      for (const c of L.cards) {
        const sp = SPOT[c.j]; const id = f.blue[c.si]?.champ; if (!sp || !id) continue; if (L.stages.some((s: any) => s.j === c.j && s.id === id)) continue;
        const st = (f['_wrStageLoad' + c.j] ??= new WRStage(ui)) as WRStage; const u = `${String(id).toLowerCase()}_skin0`;
        const ic = st.mount(sp.r, { unit: u, fallback: u, cx: 0.5, foot: sp.foot, height: sp.height, yaw: sp.yaw, sway: 0.1, z: c.j === 2 ? -4.6 : -4.8, ringR: sp.ringR, back: false, drag: false, pose: 'idle', a: 0x4fb8ff, b: 0xe8c46a });
        L.all.push(ic); L.stages.push({ j: c.j, id, st, ic, c, swapped: false });
      }
    } finally { (ui as any).parent = prev; }
  };
  L.tick3d = () => { for (const s of L.stages) if (!s.swapped && s.st.ready && s.st.view && s.st.disp === s.ic) { s.swapped = true; s.c.cardN.forEach((n: any) => n.setVisible(false)); } };
  // 左下：阵容提示（需要 / 过多）
  L.need = A(icon(f, Q(15, 323, 11), SV.warn, 5)); L.needT = A(wt(f, 24, 323, '需要', 9, 0xd8d2c2));
  L.needIc = A(icon(f, Q(60, 323, 11), SV.tank, 5)); L.manyT = A(wt(f, 72, 323, '过多', 9, 0xd8d2c2)); L.manyIc = A(icon(f, Q(103, 323, 11), SV.carry, 5));
  // 中下：皮肤条（左右箭头 + 三格，中间 = 当前）
  A(icon(f, Q(237, 350, 18), SV.left, 5)); A(icon(f, Q(467, 350, 18), SV.right, 5));
  const sk = [R(254, 331, 303, 368), R(306, 327, 391, 372), R(394, 331, 443, 368)];
  L.skins = sk.map((r, j) => { const ic = A(new Icon(ui, r, null, 3, { fit: 'cover', crop: j === 1 ? [0.25, 0.05, 0.75, 0.55] : [0.3, 0.05, 0.7, 0.5], opacity: j === 1 ? 1 : 0.45 })); A(box(ui, r, j === 1 ? 0xc8aa6e : 0x4a4434, j === 1 ? 1.4 : 1, 4)); if (j !== 1) A(icon(f, Q(r === sk[0] ? 278.5 : 418.5, 349.5, 13), SV.lock, 5)); return ic; });
  // 左下 4 个小键同选英雄页
  A(hexP(ui, R(10, 360, 153, 384), { radius: K(2), top: 0x0d141d, bottom: 0x090d13, border: 0x2f3a48, borderW: 1, alpha: 0.85, z: 2 }));
  [[SV.friend, 27], [SV.chatS, 63], [SV.micOff, 99], [SV.spkOff, 134]].forEach(([u, x]) => A(icon(f, Q(x as number, 372, 13), u as string, 4, { opacity: 0.8 })));
  L.fill = () => {
    L.cards.forEach((c: any) => { const st = f.blue[c.si]; const id = st.champ; if (!id) return; c.img.setUrl(deps.champTex(id, 'load_blue')); setT(f, c.n1, f.hn(id)); });
    L.stages.forEach((s: any) => { s.swapped = false; }); try { L.mount3d(); } catch (e) { console.warn('[wrLoadout] 3D 模型舞台失败，保留立绘卡', e); }
    const me = f.blue[meI]; if (me?.champ) L.skins.forEach((ic: any) => ic.setUrl(deps.champTex(me.champ, 'splash')));
    // 阵容：没有坦克 → 需要坦克；射手 ≥ 2 → 射手过多（按英雄 Data Dragon 标签）
    const tags = f.blue.map((s: any) => (f.c.pool().find((d: any) => d.id === s.champ)?.dd?.tags ?? []) as string[]);
    const tank = tags.some((t: string[]) => t.includes('Tank')), mk = tags.filter((t: string[]) => t.includes('Marksman')).length;
    [L.need, L.needT, L.needIc].forEach((n: any) => n.setVisible(!tank)); [L.manyT, L.manyIc].forEach((n: any) => n.setVisible(mk >= 2));
  };
  L.all.forEach((n: any) => n.setVisible(false));
}

/** noSkel 的小图没到之前本体是白块：先藏，贴图到了再显示（不改 ui.ts） */
function hideUntilTex(ui: any, ic: Icon) {
  if (ic.mat.map || !ic.url) return ic;
  ic.mesh.visible = false; const url = ic.url;
  ui.tex(url, () => { if (ic.url === url) ic.mesh.visible = true; });
  return ic;
}
// ---------- ⑦ 进局加载页（loading-transition 末帧）：上蓝下红各 5 张竖卡，中间一行小贴士；保留每张卡的进度条；只有英雄卡片画骨架 ----------
const TIPS = ['小兵和野怪是最稳定的金币来源，记得补刀。', '回城能回满生命值和法力值，也是买装备的好时机。', '防御塔会优先攻击打你友方英雄的敌人。', '视野很重要：进草丛前先看看小地图。'];
export function wrLoading(f: F, meI: number, deps: { champLoadTex: (id: string, skin: number) => string; selectedSkin: (id: string) => number | null; skinRed: Record<string, number>; sumChoices: () => { id: string; icon: string }[]; defaultLoadout: (role: string) => string[]; posIcon: (r: string, v?: string) => string; names: Record<string, { hero: string }> }) {
  const ui = f.ui; const { fr, X, Y, K, R, Q } = wrMap(f); const H = f.H.load = {} as any;
  const all = [...f.blue, ...f.red];
  const so = ui.skelOn; ui.skelOn = undefined; // 底图不画骨架
  hexP(ui, fr, { radius: 0, top: 0x0c2a30, bottom: 0x06141a, border: 0, borderW: 0, alpha: 1, z: -11 });
  // polish2：原版加载页底 = 明亮的峡谷河谷（提亮原画，只轻罩一层青绿 + 四周暗角）
  const bgI = new Icon(ui, fr, null, -10, { fit: 'cover', noSkel: true, crop: [0, 0.06, 0.8, 1] }); blurInto(bgI as any, RF + 'gameflow-background.jpg', 1.5, 'brightness(1.5) saturate(1.3)');
  hexP(ui, fr, { radius: 0, top: 0x0c3a3e, bottom: 0x082428, border: 0, borderW: 0, alpha: 0.18, z: -9 });
  glow(ui, fr, radial('#020c10', [[0.5, 0], [0.85, 0.35], [1, 0.6]], 256, 128), { z: -8.9, additive: false });
  ui.skelOn = so;
  const ch = new Map<string, string>(deps.sumChoices().map(c => [c.id, c.icon]));
  const XS = [75, 188, 300, 413, 524], CW = 99;
  H.cards = all.map((st: any, i: number) => {
    const row = i < 5 ? 0 : 1, x0 = XS[i % 5], y0 = row === 0 ? 8 : 211, y1 = y0 + 171; const r = R(x0, y0, x0 + CW, y1);
    const id = st.champ!; const me = !st.bot && i === meI;
    const skin = me ? (deps.selectedSkin(id) ?? 0) : (row === 0 ? 0 : (deps.skinRed[id] ?? 0)); const url = deps.champLoadTex(id, skin);
    hexP(ui, r, { radius: 0, top: 0x08121c, bottom: 0x08121c, border: 0, borderW: 0, alpha: 1, z: 0 });
    new Icon(ui, r, url, 1, { fit: 'cover' });
    hexP(ui, R(x0, y1 - 62, x0 + CW, y1), { radius: 0, top: 0x000000, bottom: 0x000000, border: 0, borderW: 0, alpha: 0.5, z: 2 });
    const so2 = ui.skelOn; ui.skelOn = undefined;
    { const bw = Math.max(1, K(0.9)), c = row === 0 ? 0x6f8fa8 : 0x8a2c34; [[r.x, r.y, r.w, bw], [r.x, r.y + r.h - bw, r.w, bw], [r.x, r.y, bw, r.h], [r.x + r.w - bw, r.y, bw, r.h]].forEach(([x, y, w, h]) => new Panel(ui, { x, y, w, h }, { radius: 0, top: c, bottom: c, border: 0, borderW: 0, alpha: 1, z: 4 })); } // pixel_fix_v3 P1-5：原版我方 = 蓝灰细边（约 2px@1080p，无外发光），敌方 = 暗红细边；box() 遇到亮色会走 frameSel 金色外辉 → 改 4 条细 Panel // release_full P1-5：原版每张卡只有细队伍色框（蓝方蓝、红方红），不再盖银 / 金段位金属框（之前它压住了队伍色） // polish2：每张卡都上厚重段位金属框（自己金、其余银；缺图 404 就只有队伍色框） // 框没到之前整张是白的（noSkel 不开骨架）→ 先藏起来 // 自己的卡：段位加载框（GitHub 单张，缺图 404 就只有蓝框）
    const cx = x0 + CW / 2;
    wt(f, cx, y0 + 119, deps.names[id]?.hero ?? id, 9.6, 0xf4f0e6, { anchorX: 'center', z: 6, maxWidth: K(95) });
    wt(f, cx, y0 + 132.5, st.name + (st.bot ? '（电脑）' : ''), 8.4, me ? 0xe0b44a : 0xb8b2a4, { anchorX: 'center', z: 6, maxWidth: K(95) });
    const lo = !st.bot ? f.sumPick : deps.defaultLoadout(st.role);
    hideUntilTex(ui, new Icon(ui, Q(x0 + 10, y0 + 161, 11), ch.get(lo[0]) ?? null, 5, { noSkel: true })); hideUntilTex(ui, new Icon(ui, Q(x0 + 22, y0 + 161, 11), ch.get(lo[1]) ?? null, 5, { noSkel: true }));
    hexP(ui, Q(cx, y0 + 158, 17), { radius: K(8.5), top: 0x0a1018, bottom: 0x0a1018, border: row === 0 ? 0x5fb0e0 : 0xd05a64, borderW: 1, alpha: 0.95, z: 5 });
    hideUntilTex(ui, new Icon(ui, Q(cx, y0 + 158, 11), deps.posIcon(st.role, row === 0 ? '-blue' : '-red'), 6, { noSkel: true }));
    new Icon(ui, Q(x0 + CW - 11, y0 + 161, 11), row === 0 ? SV.carry : SV.tank, 5, { noSkel: true, opacity: 0.7 });
    const pct = new Label(ui, X(cx), Y(y0 + 172) - K(7.5) * 0.625, '0%', { font: FONT_TITLE, size: K(7.5), color: 0xd8d2c2, anchorX: 'center', z: 6 });
    // release_full P1-5：原版卡底没有彩色进度条，只有百分比文字 → 不再画轨道 / 进度条 / 头部流光；updateLoading 仍调 bar.layout，留空壳
    const bx = X(x0 + 3), bw = X(x0 + CW - 3) - bx, by = Y(y1) - 5 - 1.5; const bar = { layout() {}, rect: { w: 0 } };
    ui.skelOn = so2;
    return { bar, pct, x: bx, y: by, w: bw, url, champ: id, skin };
  });
  const so3 = ui.skelOn; ui.skelOn = undefined;
  wt(f, 349.35, 196, TIPS[Math.floor(Math.random() * TIPS.length)], 9.2, 0xeef4f2, { anchorX: 'center', z: 6, outlineWidth: '5%', outlineColor: 0x031014 });
  titleWings(f, 349.35, 196, 104, 92); // polish2：小贴士两侧金色括线
  mt(f, 8, 196, '召唤师峡谷', 9.5, { pal: 'gold', ls: 0.08, z: 6 });
  H.dash = { mesh: { rotation: { z: 0 } } }; // 参考图没有中间转圈：只留接口
  H.status = new Label(ui, X(690), Y(196) - K(8) * 0.625, '正在加载…', { size: K(8), color: 0x9fb8b4, anchorX: 'right', z: 6 });
  ui.skelOn = so3;
}
