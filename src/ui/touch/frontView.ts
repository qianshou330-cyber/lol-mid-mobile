/**
 * 手机版 M2c：横屏半屏急修 + 安全区（只在触屏设备上建；桌面 gameApp 里这个对象是 null，行为不变）。
 *
 * 原因：前端流程（首页 / 大厅 / 选英雄 / 加载…）的 WebGL 界面是按「建页那一刻」的 ui.width/height 摆的（front.ts 里 const { w, h } = this），
 *   之后 window resize 只改了画布缓冲区和界面层的正交相机（gameApp resize → ui.resize），页面本身没有重排。
 *   iPhone 竖屏打开（或打开时 Safari 报的还是竖屏尺寸）→ 首页按 390×844 摆好 → 转横屏后画布已经是 844×390，
 *   界面还按 390 宽摆在左边，右边只剩清屏色 = 「只渲染左边 46%」；「游客」按钮在 y≈555，跑到屏幕外。
 *
 * 做法（界面层 UiLayer.fit：界面坐标整体缩放 + 平移，命中测试同一套换算）：
 *  1. 前端流程的界面坐标按「横屏、安全区内」算：安全区不够 MIN（大乱斗前端是按 1280×720 桌面设计的）就整体等比缩小，放进安全区居中。
 *  2. 尺寸变了：能重建的页（首页 / 大厅空闲 / 商店 / 收藏）按新尺寸重建；不能重建的页（匹配中 / 确认 / 选英雄 / 加载）按原尺寸等比放进新的安全区。
 *     竖屏时也按横屏的形状排（触屏版竖屏有「请横屏玩」的提示盖着），转回横屏刚好铺满。
 *  3. iOS 转屏后 resize 回调里量到的可能还是旧尺寸：orientationchange / visualViewport resize / ResizeObserver(画布) 之后，
 *     隔 rAF、120、400、1000 ms 再量一次；尺寸没变就什么都不做。
 * 对局里（phase ≠ front）界面坐标 = 画布 CSS 像素，和原来一样；手机 HUD 是 DOM，自己按 env(safe-area-inset-*) 留边。
 *
 * 手机版 M3（横屏铺满布局）：横屏时前端各页（首页 / 大厅 / 匹配 / 确认 / 大乱斗选英雄 / 加载）不再整体等比缩小，
 *   而是「界面坐标 = 可见安全区的 CSS 像素」（缩放 1:1），由 src/app/frontMobile.ts 按这块区域的实际宽高排一套手机版；
 *   可见区 = 画布 ∩ visualViewport（iOS 工具栏 / 地址栏伸缩后 innerHeight、visualViewport.height 会变）− env(safe-area-inset-*)。
 *   背景仍铺满整块画布（含刘海 / Home 条区域）。尺寸一变（转屏、工具栏伸缩），当前页按新尺寸重建（选英雄 / 匹配 / 加载也重建，状态保留）。
 *   峡谷自选英雄（只有 dev 有）没有手机版，仍走 M2c 的等比缩小；商城、藏品已有手机横屏布局。
 *   结算页（phase = end）：可见安全区变了就让 gameApp 重建（mobileEnd.ts）。
 */
import type { UiLayer } from '../ui';
import { installMobileFront } from './mobileFront';

export interface FrontViewHost {
  canvas: HTMLCanvasElement; ui: UiLayer;
  /** 当前是前端流程（phase === 'front'） */
  front(): boolean;
  /** FrontFlow.stage（没有前端流程时 ''） */
  stage(): string;
  canRelayout(): boolean; relayout(): void;
  /** gameApp 的 resize()：renderer.setSize / 相机 / HUD */
  resize(): void;
  /** M3：这个阶段有没有手机横屏布局（FrontFlow.mobileOk） */
  mobileStage(stage: string): boolean;
  /** M3：gameApp 的 state.phase；结算页（end）安全区变了调 endLayout 重建 */
  phase(): string; endLayout(): void;
}
type Ins = { l: number; r: number; t: number; b: number };
export type VRect = { x: number; y: number; w: number; h: number };
/** 前端流程最小界面尺寸（界面坐标）：首页只需要放下标题 + 按钮，其余页按桌面 1280×720 设计（选英雄两侧 5 个座位 + 中间面板要 ~680 高） */
const MIN: Record<string, [number, number]> = { login: [640, 560] }; const MIN_DEF: [number, number] = [1280, 680];
const RECHECK_MS = [120, 400, 1000];
/** 读 env(safe-area-inset-*)：用一个看不见的探针元素的 padding 量 */
export function readSafeInsets(): Ins {
  const d = document.createElement('div');
  d.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
  document.body.appendChild(d); const cs = getComputedStyle(d);
  const v = { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 }; d.remove(); return v;
}
/** 转屏 / 视口变化后多量几次（iOS Safari 转屏时 resize 回调里的尺寸可能还是旧的） */
export function onViewportChange(fn: () => void) {
  let timers: number[] = [];
  const kick = () => { fn(); requestAnimationFrame(() => fn()); timers.forEach(t => clearTimeout(t)); timers = RECHECK_MS.map(ms => window.setTimeout(fn, ms)); };
  window.addEventListener('resize', kick); window.addEventListener('orientationchange', kick);
  window.visualViewport?.addEventListener('resize', kick);
  (screen.orientation as any)?.addEventListener?.('change', kick);
  return kick;
}

export class FrontView {
  private ins: Ins = { l: 0, r: 0, t: 0, b: 0 }; private insDirty = true;
  private key = ''; private lastSize = ''; private gen = 0; private endKey = '';
  /** 当前前端页是按多大的界面坐标建的 */
  private lw = 0; private lh = 0;
  /** M3：当前页是按手机横屏布局建的（界面坐标 = 可见安全区，1:1） */
  mobile = false;
  /** 自测 / README：最近一次的视窗 */
  last: any = null;
  constructor(private h: FrontViewHost) {
    installMobileFront(); // M3：根背景色 / 联机浮层横屏样式（只在触屏上）
    const kick = onViewportChange(() => { this.insDirty = true; this.gen++; this.check(); });
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => kick()).observe(h.canvas);
    window.visualViewport?.addEventListener('scroll', kick); // M3：iOS 工具栏伸缩 / 页面偏移时 visualViewport.offsetTop 会变
  }
  /** 画布 CSS 尺寸变了才调 gameApp 的 resize()（它会接着调 sync） */
  private check() { const c = this.h.canvas; const k = `${c.clientWidth}x${c.clientHeight}`; if (k !== this.lastSize) { this.lastSize = k; this.h.resize(); } else this.sync(); }
  private safe(): Ins { if (this.insDirty) { this.ins = readSafeInsets(); this.insDirty = false; } return this.ins; }
  private insets(_ch: number): Ins {
    return this.safe();
  }
  /**
   * M3：画布里真正看得见的那块（画布 CSS 坐标）。visualViewport 是浏览器当前实际显示的区域：
   * iOS Safari 工具栏伸缩时 innerHeight / visualViewport.height 跟着变，画布（position:fixed; height:100%）一般也跟着变；
   * 如果画布比可见区大（例如 ?iosfill=1 把画布往上多铺一截），这里把多出来的部分扣掉，按钮和文字只排在看得见的地方。
   * 双指放大（scale > 1）时不按放大后的区域排（否则一放大就重排），按整块画布算。
   */
  visible(): VRect {
    const c = this.h.canvas; const cw = c.clientWidth, ch = c.clientHeight; const vv = window.visualViewport;
    if (!vv || vv.scale > 1.01) return { x: 0, y: 0, w: cw, h: ch };
    const r = c.getBoundingClientRect();
    const x0 = Math.max(0, vv.offsetLeft - r.left), y0 = Math.max(0, vv.offsetTop - r.top);
    const x1 = Math.min(cw, vv.offsetLeft + vv.width - r.left), y1 = Math.min(ch, vv.offsetTop + vv.height - r.top);
    return x1 - x0 > 50 && y1 - y0 > 50 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : { x: 0, y: 0, w: cw, h: ch };
  }
  /** M3：可见区 − 安全区。画布 CSS 坐标，取整 */
  safeRect(notice: boolean): VRect {
    const c = this.h.canvas; const cw = c.clientWidth, ch = c.clientHeight;
    const ins = notice ? this.insets(ch) : this.safe(); const v = this.visible();
    const x0 = Math.ceil(Math.max(v.x, ins.l)), y0 = Math.ceil(Math.max(v.y, ins.t));
    const x1 = Math.floor(Math.min(v.x + v.w, cw - ins.r)), y1 = Math.floor(Math.min(v.y + v.h, ch - ins.b));
    return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
  }
  /** M3：这个阶段在当前方向下用不用手机布局；用的话返回界面区域 */
  private mobileRect(stage: string): VRect | null {
    const c = this.h.canvas; if (c.clientWidth < c.clientHeight || !this.h.mobileStage(stage)) return null;
    return this.safeRect(true);
  }
  /**
   * M3：FrontFlow 建页之前调（FrontCtx.layoutFor）：按要建的阶段先把界面层视窗定好，页面再按 ui.width/height 排。
   * 返回 true = 这页按手机横屏布局建（界面坐标 = 可见安全区 1:1）；false = 走 M2c 的等比缩小。
   */
  prepare(stage: string): boolean {
    const { canvas, ui } = this.h; const cw = canvas.clientWidth, ch = canvas.clientHeight; if (!cw || !ch) return false;
    const r = this.mobileRect(stage);
    if (r) { this.applyMobile(cw, ch, r); return true; }
    const L = this.legacy(stage, cw, ch); this.lw = L.tw; this.lh = L.th; this.mobile = false; this.place(cw, ch, L.ins, false); this.key = '';
    return false;
  }
  private applyMobile(cw: number, ch: number, r: VRect) {
    this.h.ui.fit(cw, ch, r.w, r.h, r.x, r.y, 1); this.lw = r.w; this.lh = r.h; this.mobile = true;
    this.key = `m|${cw}x${ch}|${r.x},${r.y},${r.w},${r.h}`;
    this.last = { front: true, mobile: true, stage: this.h.stage(), cw, ch, rect: r, ins: this.ins, vis: this.visible(), logical: [r.w, r.h], s: 1, ox: r.x, oy: r.y };
  }
  /** M2c 的等比缩小：目标界面尺寸（按横屏的形状算） */
  private legacy(stage: string, cw: number, ch: number) {
    const ins = this.insets(ch);
    // 目标界面尺寸：按横屏的形状算（竖屏时把宽高对调，安全区按竖屏的上下边近似横屏的左右边，推断）
    const land = cw >= ch;
    const Sw = land ? cw - ins.l - ins.r : ch - ins.t - ins.b, Sh = land ? ch - ins.t - ins.b : cw - (ins.b - this.ins.b);
    const [mw, mh] = MIN[stage] ?? MIN_DEF; const s0 = Math.min(1, Sw / mw, Sh / mh);
    return { ins, tw: Math.round(Sw / s0), th: Math.round(Sh / s0) };
  }
  /** 放进当前方向的安全区：等比、居中 */
  private place(cw: number, ch: number, ins: Ins, rebuilt: boolean) {
    const sw = cw - ins.l - ins.r, sh = ch - ins.t - ins.b; const s = Math.min(sw / this.lw, sh / this.lh);
    const ox = ins.l + (sw - this.lw * s) / 2, oy = ins.t + (sh - this.lh * s) / 2;
    this.h.ui.fit(cw, ch, this.lw, this.lh, ox, oy, s);
    this.last = { front: true, mobile: false, stage: this.h.stage(), cw, ch, ins, logical: [this.lw, this.lh], s, ox, oy, rebuilt };
  }
  /** gameApp resize() 里代替 ui.resize(w, h)；主循环每帧也调一次（尺寸 / 阶段没变时直接返回） */
  sync() {
    const { canvas, ui } = this.h; const cw = canvas.clientWidth, ch = canvas.clientHeight; if (!cw || !ch) return;
    const front = this.h.front(); const stage = front ? this.h.stage() : '';
    if (!front) {
      const key = `${cw}x${ch}|false||${this.gen}|0`;
      if (key !== this.key || ui.frame) { ui.resize(cw, ch); this.key = key; this.mobile = false; this.last = { front, cw, ch }; }
      // M3：结算页按可见安全区排；安全区变了（转屏 / 工具栏伸缩）重建
      if (this.h.phase() === 'end') { const r = this.safeRect(false); const k = `${cw}x${ch}|${r.x},${r.y},${r.w},${r.h}`; if (k !== this.endKey) { const first = !this.endKey; this.endKey = k; if (!first) this.h.endLayout(); } }
      else this.endKey = '';
      return;
    }
    this.endKey = '';
    // M3：手机横屏布局：界面坐标 = 可见安全区；区域大小变了就让 FrontFlow 按新尺寸重建当前页（状态保留）
    const r = this.mobileRect(stage);
    if (r) {
      const key = `m|${cw}x${ch}|${r.x},${r.y},${r.w},${r.h}`; if (key === this.key && ui.frame) return;
      const rebuild = !this.mobile || r.w !== this.lw || r.h !== this.lh;
      this.applyMobile(cw, ch, r); this.last.rebuilt = rebuild;
      if (rebuild) this.h.relayout();
      return;
    }
    const mk = MIN[stage] ? stage : '';
    const key = `${cw}x${ch}|${front}|${mk}|${this.gen}|${ui.frame ? 1 : 0}`; if (key === this.key) return;
    if (!ui.frame) { this.lw = ui.width; this.lh = ui.height; } // 刚从对局回来 / 第一次：当前页是按画布 CSS 像素建的
    const L = this.legacy(stage, cw, ch);
    const rebuild = (L.tw !== this.lw || L.th !== this.lh) && this.h.canRelayout();
    if (rebuild) { this.lw = L.tw; this.lh = L.th; this.mobile = false; }
    this.place(cw, ch, L.ins, rebuild);
    if (rebuild) this.h.relayout();
    this.key = `${cw}x${ch}|${front}|${mk}|${this.gen}|1`;
  }
}
