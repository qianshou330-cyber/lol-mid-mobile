import { hudSound } from '../../audio/hudSound'; // gameplay1 A2
import * as THREE from 'three';
import { RiftStatus } from './riftStatus';
import { RiftMinimapView, WR } from './riftMinimap'; // gap/rift_hud：峡谷小地图手游样式
import { wrNormToWorld, wrTraceReady, wrWorldToNormTo } from './riftMinimapWR';
import { RiftPing } from './riftPing';
import { RiftTopHud } from './riftTopHud'; // release_full P0-2 / P1-2
const MM_DRAW = 131.65; // 峡谷手机小地图本体边长（CSS，参考图黑边实测，见 tools/rift_hud/border_measure.py）
import { RiftSettings } from './riftSettings';
import type { Quality } from '../../render/quality';
import type { PerfMon } from '../../render/perf';
import type { World, Unit } from '../../game/sim/world';
import type { Minimap } from '../minimap';
import type { ShopItem } from '../../game/sim/shop';
import { recommend, nextAffordable } from '../itemShopRec';
import CFG from '../../../config/touch_controls.json';
import { STAT } from './mobileShop';
import { riftScoreboardHtml } from './riftScoreboard'; // T-33 P-A2：峡谷计分板（参考图版）
import { touchShop, touchScoreboard, touchCamLock, touchMinimapLook, touchBuy, type TouchCmdHost } from './touchCommands';

/**
 * 手机版 M2：对局 HUD（触屏设备才建；DOM 自己画，不用参考图、不引入新素材。头像 / 装备图标复用包里已有的 Data Dragon 图）。
 * 布局（横屏，尺寸见 config/touch_controls.json 的 hud 段，全部「推断」）：
 *   左上：小地图（复用现有小地图 canvas：底图 / 图标 / 迷雾 / 镜头框，只是换个地方画）；点按 / 拖动 = 镜头看那里（同电脑版小地图左键，会解锁镜头）
 *   小地图右边：自己的头像 + 等级 + 血条 / 蓝条（带数字）+ 阵亡倒计时；再右边 4 个队友头像（血条 / 阵亡倒计时）
 *   小地图下面：金币 + 商店键、推荐装备一键买（取法同电脑版商店推荐页，src/ui/itemShopRec.ts）
 *   右上：比分 / 时间 / 自己的 KDA / 补刀；下面一行：计分板、镜头锁定（DOM），再右边是电脑版的「画质」「声音」按钮（WebGL，原样挪过来）
 *   计分板：屏幕中间的面板（10 人：等级 / KDA / 补刀 / 装备），点任意处关
 * 只读模拟状态；按键都走 touchCommands.ts。
 * 电脑版 WebGL HUD：adoptDesktopHud() 把 buildHud 建的、手机版已经替代的节点挪进一个隐藏的组（不删、不改它们的逻辑），
 * 留下：头顶血条、飘字、击杀横幅、死亡回放、阵亡文字、提示文字、画质 / 声音按钮和面板（后几样挪到手机布局的位置）。
 */
const C = (CFG as any).hud;
const ARC = (CFG as any).arc;
/** T-31：参考空间（819×378）→ 屏幕的比例。ky = 高度比；kx = 宽度比（窄屏压缩 x）；ks = 尺寸比（窄屏时 ≤ kx×1.08，保证 E / R 不相碰）。852×393 与 926×428 下三者相等（参考图 2.167:1，iPhone 16 系 2.168:1）。 */
export function arcScale(W: number, H: number) { const ky = H / ARC.ref[1], kx = Math.min(ky, W / ARC.ref[0]); return { kx, ky, ks: Math.min(ky, kx * 1.08) }; }
export interface MobileHudHost extends TouchCmdHost {
  phase(): string;
  minimap: Minimap;
  scoreboardOpen(): boolean;
  camLocked(): boolean;
  /** 打开中的 WebGL 设置面板（画质 / 声音） */
  panelOpen(): boolean;
  /** T-33 V1：峡谷信号地面标记投影（touchHud 宿主本来就有） */
  screenOf?(x: number, z: number): { x: number; y: number };
}
/** gameApp 接线时交过来的电脑版 HUD 节点（只挪位置 / 藏起来，不改功能） */
export interface DesktopHud {
  root: THREE.Object3D; created: THREE.Object3D[]; keep: THREE.Object3D[];
  qBtn: any; volBtn: any; qp: { nodes: any[]; shown: boolean }; vol: { nodes: any[]; shown: boolean }; tip: any; dead: any;
  /** T-33 P-B2：峡谷设置页直接调原来的设置对象（不经 WebGL 面板） */
  quality?: Quality; perf?: PerfMon;
}
const el = (tag: string, cls: string, parent: HTMLElement, html = '') => { const e = document.createElement(tag); e.className = cls; if (html) e.innerHTML = html; parent.appendChild(e); return e; };
const GEAR_SVG = ''; // 齿轮图在 art.ts（合图 gear）
/** r3_aram_alloc：fmt 的按秒记忆版（每帧调一次，原来每帧 4 个字符串；输出只取决于 floor(t/60) 与 floor(t%60)） */
let fcM = NaN, fcS = NaN, fcStr = '';
const fmtC = (t: number) => { const m = Math.floor(t / 60), s = Math.floor(t % 60); if (m !== fcM || s !== fcS) { fcM = m; fcS = s; fcStr = fmt(t); } return fcStr; };
const fmt = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
/** 把 WebGL 节点整体平移 (dx, dy)：组平移 + 按钮命中矩形平移 + 拖动回调坐标换回原坐标系（滑条按原坐标算），只改摆放 */
function shiftNode(n: any, dx: number, dy: number) {
  n.obj.position.set(dx, -dy, 0);
  if (n.rect && typeof n.contains === 'function') {
    const b = (n.__base ??= { ...n.rect }); n.rect = { ...b, x: b.x + dx, y: b.y + dy };
    if (n.opts?.drag) { const d0 = (n.__drag ??= n.opts.drag); n.opts.drag = (x: number, y: number) => d0(x - dx, y - dy); }
  }
}
const baseX = (n: any) => (n.__base ?? n.rect).x, baseY = (n: any) => (n.__base ?? n.rect).y;

export class MobileHud {
  private mm: HTMLElement; private mmC: HTMLCanvasElement; private mmT = 0; private rmv: RiftMinimapView | null = null;
  /** r3 分配：峡谷/电脑小地图叠加层（riftPing / riftStatus.drawMinimap）的 toPx——原来每次刷新建 1~2 个闭包 + 每个点 1~2 个数组；改成成员箭头函数 + 复用元组（调用点都是 const [a,b]=toPx(...) 立刻解构）。 */
  private mmP: [number, number] = [0, 0]; private mmM!: Minimap; private mmCt = { x: 0, s: 1, y: 0 }; private mmCw = 0; private mmCh = 0; private mmBw = 0; private mmWr = false;
  private mmN: [number, number] = [0, 0]; // r3_candidate2：wrWorldToNormTo 的复用输出元组（原来每点 wrWorldToNorm 新建 [0,0] 元组 + 解构）
  private mmToPx = (x: number, z: number): [number, number] => { const o = this.mmP; if (this.mmWr) { const n = this.mmN; wrWorldToNormTo(x, z, n); const bw = this.mmBw, w = this.mmCw; o[0] = bw + n[0] * (w - 2 * bw); o[1] = bw + n[1] * (w - 2 * bw); } else { const [u, v] = this.mmM.lolToUi(x, z); const c = this.mmCt; o[0] = (u - c.x) / c.s * this.mmCw; o[1] = (v - c.y) / c.s * this.mmCh; } return o; };
  private pf: HTMLElement; private lv: HTMLElement; private pdt: HTMLElement; private hp: HTMLElement; private mp: HTMLElement;
  private heads: { e: HTMLElement; hp: HTMLElement; dt: HTMLElement; url: string; st: string; sa: boolean; sh: number; sr: number }[] = [];
  /** T-33 V3：峡谷敌方死亡小头像行（队友头像下面另起一行，只放死了的敌人；录屏 kf_t0100_00）。只在 .map11 时创建 */
  private eheads: { e: HTMLElement; dt: HTMLElement; url: string; t: string }[] = []; private ehLay: { x: number; y: number; r: number; step: number; fs: number } | null = null;
  private gold: HTMLElement; private qb: HTMLElement; private qbn: HTMLElement; private follow: HTMLElement; private score: HTMLElement; private sbBtn: HTMLElement; private lockBtn: HTMLElement; private sb: HTMLElement;
  private gear!: HTMLElement; private tabQ!: HTMLElement; private tabV!: HTMLElement; private sc!: { b: HTMLElement; r: HTMLElement; t: HTMLElement; k: HTMLElement; cs: HTMLElement };
  private st = new Map<HTMLElement, string>(); private qbItem: ShopItem | null = null; private qbT = 0; private sbT = 0; private sbSafe: { l: number; r: number; t: number; b: number; W: number; H: number } | null = null;
  private dh: DesktopHud | null = null; private hidden: THREE.Group | null = null;
  /** 自测 / README：最近一次布局的矩形（client px） */
  rects: Record<string, [number, number, number, number]> = {};
  constructor(private root: HTMLElement, private h: MobileHudHost, private tap: (e: HTMLElement, fn: () => void) => void) {
    this.mm = el('div', 'mh mh-mm tc-mm', root); this.mmC = el('canvas', '', this.mm) as HTMLCanvasElement;
    this.pf = el('div', 'mh mh-pf', root); this.lv = el('div', 'mh mh-lv', root); this.pdt = el('div', 'mh mh-dt mh-pdt', root);
    root.classList.add('arc'); if (ARC.hideSelfBars) root.classList.add('arc-nobars'); if (ARC.hideActiveItems) root.classList.add('arc-noitems'); // T-31：参考图没有自己的头像血蓝条（头顶血条承担），可用 config arc.hideSelfBars 关掉
    this.hp = el('div', 'mh mh-bar mh-hp', root, '<i></i><b></b>'); this.mp = el('div', 'mh mh-bar mh-mp', root, '<i></i><b></b>');
    for (let i = 0; i < 4; i++) this.heads.push({ e: el('div', 'mh mh-head', root), hp: el('div', 'mh mh-hhp', root, '<i></i>'), dt: el('div', 'mh mh-dt', root), url: '', st: '', sa: false, sh: NaN, sr: 0 });
    this.gold = el('div', 'mh mh-panel mh-gold tc-tap tc-shop', root, '<span class="mh-coin"></span><span class="v">0</span>');
    this.qb = el('div', 'mh mh-panel mh-qb tc-tap', root, '<span class="mh-ic"></span><span class="v"></span>');
    this.qbn = el('div', 'mh mh-qbn', root, '<b></b><i></i>'); // 参考图：推荐装备图标右边的「名称 + 一行属性」说明条（只显示，不接触摸）
    this.score = el('div', 'mh mh-panel mh-score', root, '<div class="sl"><div class="sc"><b class="b">0</b><i></i><b class="r">0</b></div><em class="t">00:00</em></div><div class="sr"><div class="sk"><span class="sh"></span><span class="k">0/0/0</span></div><em class="cs">0</em></div>'); // 两行：比分 + 时间 / 盾牌 + KDA + 补刀（参考图顶栏；金币 / 延迟参考图有、本游戏没有对应数据，不造）
    const sq = (c: string) => this.score.querySelector(c) as HTMLElement; this.sc = { b: sq('.b'), r: sq('.r'), t: sq('.t'), k: sq('.k'), cs: sq('.cs') };
    this.sbBtn = el('div', 'mh mh-btn tc-tap mh-sbbtn', root, '战绩'); this.lockBtn = el('div', 'mh mh-btn tc-tap mh-lock', root, '锁定');
    if (ARC.hideSettingsBtns) { this.sbBtn.classList.add('mh-gone'); this.lockBtn.classList.add('mh-gone'); } // T-31：战绩 / 锁定键藏掉（元素留着，update 照旧写文字；不布局、不占命中）
    this.follow = el('div', 'mh mh-btn tc-tap mh-follow', root, '回到英雄'); // 镜头被解锁（点小地图 / 拖动）后才出现；点它 = 重新锁定（原来的「锁定」键的作用）
    this.sb = el('div', 'mh mh-panel mh-sb tc-tap', root);
    // T-31 第二阶段：设置齿轮（头像条下面）。点它 = 打开 画质 / 声音 面板（WebGL 面板，原来的设置、默认值和 localStorage 不动）；再点 = 关；打开后右边出现 画质 | 声音 两个切换键
    this.gear = el('div', 'mh mh-gear tc-tap', root, GEAR_SVG); this.tabQ = el('div', 'mh mh-btn tc-tap mh-stab', root, '画质'); this.tabV = el('div', 'mh mh-btn tc-tap mh-stab', root, '声音');
    if (!ARC.keyLetters) root.classList.add('arc-nokeys');
    tap(this.gear, () => (this.root.classList.contains('map11') ? (hudSound.riftPlay('buttonClick'), this.riftSettings()) : this.settings(this.panelNow() ? null : 'q'))); tap(this.tabQ, () => this.settings('q')); tap(this.tabV, () => this.settings('v')); // T-33 P-B2：峡谷 = 整屏设置页（riftSettings.ts），大乱斗照旧 画质 / 声音 面板
    tap(this.gold, () => touchShop(this.h));
    tap(this.qb, () => { if (this.qbItem) touchBuy(this.h, this.qbItem); });
    tap(this.sbBtn, () => touchScoreboard(this.h, !this.h.scoreboardOpen()));
    tap(this.sb, () => { if (this.h.scoreboardOpen()) hudSound.riftPlay('buttonClick'); touchScoreboard(this.h, false); });
    tap(this.lockBtn, () => touchCamLock(this.h));
    tap(this.follow, () => { if (!this.h.camLocked()) touchCamLock(this.h); });
    this.score.classList.add('tc-tap'); tap(this.score, () => touchScoreboard(this.h, !this.h.scoreboardOpen())); // 战绩键藏掉后：点比分栏 = 开 / 关计分板
  }

  /** 设置面板：which = 'q' 画质 / 'v' 声音 / null 关。同一时间只开一个（和电脑版画质 / 声音两个按钮的互斥一致）；只调面板自己的 set()，不碰设置值 */
  private settings(which: 'q' | 'v' | null) {
    const d = this.dh as any; if (!d) return; d.qp.set?.(which === 'q'); d.vol.set?.(which === 'v');
    this.root.classList.toggle('panel', this.h.panelOpen()); this.tabQ.classList.toggle('on', which === 'q'); this.tabV.classList.toggle('on', which === 'v'); this.gear.classList.toggle('on', which !== null);
  }
  rset: RiftSettings | null = null;
  /** T-33 V4：峡谷小地图数字 + 右上状态条 / 增益图标（riftStatus.ts），只 .map11 */
  /** release_full P0-2 / P1-2：峡谷顶部中间状态栏 + 右上菜单 / 聊天 + 右侧 3 颗信号圆键（riftTopHud.ts），只 .map11 */
  top: RiftTopHud | null = null; private topLay: [number, number, { l: number; r: number; t: number; b: number }, number] | null = null;
  rst: RiftStatus | null = null; private fmV = 12; rp: RiftPing | null = null; private rpLay: [number, number, number, number, number] | null = null; private rpKey: [number, number] | undefined = undefined; private mmSkip = false;
  private riftSettings() { const d = this.dh; (this.rset ??= new RiftSettings({ quality: d?.quality, perf: d?.perf, onClose: () => this.gear.classList.remove('on') })).show(true); this.gear.classList.add('on'); }
  private panelNow() { return !!(this.dh && (this.dh.qp.shown || this.dh.vol.shown)); }

  // ---------------- 电脑版 HUD：藏起来 / 挪位置 ----------------
  adoptDesktopHud(d: DesktopHud) {
    this.dh = d; const g = this.hidden = new THREE.Group(); g.name = 'desktopHudHiddenOnTouch'; g.visible = false; d.root.add(g);
    const keep = new Set(d.keep); for (const o of d.created) if (!keep.has(o) && o.parent === d.root) g.add(o);
    if (ARC.hideSettingsBtns) { g.add((d.qBtn as any).obj, (d.volBtn as any).obj); } // T-31：画质 / 声音按钮挪进隐藏组（不命中、不显示）；面板和设置照旧（画质自动档、声音默认开，存 localStorage）
    this.placeDesktop();
  }
  /** 电脑版留下来的节点挪到手机布局的位置（只改摆放） */
  private placeDesktop() {
    const d = this.dh; if (!d || !this.lay) return; const L = this.lay;
    const bw = 84, gap = 4, bh = L.row2H; const qx = L.right - bw * 2 - gap, y = L.row2Y; // 画质 / 声音：右上第二行最右边（高度 row2H：峡谷 44，大乱斗 30）
    const placeBtn = (btn: any, x: number) => {
      const b = (btn.__base ??= { ...btn.rect }); // 原 84×30
      shiftNode(btn, x - b.x, y - b.y);
      btn.rect = { ...btn.rect, h: bh }; // 命中矩形跟视觉一起加高；顶边不动，往下长，不挤顶栏 / 安全区
      btn.panel?.layout({ x: b.x, y: b.y, w: b.w, h: bh });
      const sz = btn.opts?.size ?? 13; btn.label?.move(b.x + b.w / 2, b.y + bh / 2 - sz * 0.62);
    };
    placeBtn(d.qBtn, qx); placeBtn(d.volBtn, qx + bw + gap);
    const pane = (p: { nodes: any[] }) => { const n0 = p.nodes[0]; const px = L.panelX, py = L.panelY; const dx = px - baseX(n0), dy = py - baseY(n0); p.nodes.forEach(n => shiftNode(n, dx, dy)); };
    pane(d.qp); pane(d.vol); // 面板：按钮下面、右对齐；打开时触控键暂时隐藏（不重叠）
    if (d.tip) { d.tip.__x ??= d.tip.x; d.tip.__y ??= d.tip.y; d.tip.obj.position.set(L.W / 2 - d.tip.__x, -(L.H * 0.62 - d.tip.__y), 0); }
    if (d.dead) { d.dead.__x ??= d.dead.x; d.dead.__y ??= d.dead.y; d.dead.obj.position.set(L.W / 2 - d.dead.__x, -(L.H * 0.24 - d.dead.__y), 0); }
  }
  /**
   * 头顶血条和顶部 HUD：手机 HUD 是 DOM，盖在 WebGL 上面；血条锚点落在顶部 HUD 块（小地图 / 头像 / 队友 / 比分栏 / 右上按钮）里的就不画，
   * 免得血条碎片从 HUD 缝里露出来、和比分栏叠在一起。血条框按锚点左右 ±70、上 35 下 15 px 估（推断，bars.ts 不动）。gameApp 的血条循环调这个。
   */
  coversBar(sx: number, sy: number) {
    for (const r of this.barBlock) if (sx + 70 > r[0] && sx - 70 < r[0] + r[2] && sy + 15 > r[1] && sy - 35 < r[1] + r[3]) return true;
    return false;
  }
  private barBlock: [number, number, number, number][] = [];
  /** WebGL 留下来的按钮的屏幕矩形（自测用） */
  desktopRects() { const d = this.dh; if (!d) return null; const r = (b: any) => [b.rect.x + (b.contains ? 0 : b.obj.position.x), b.rect.y - (b.contains ? 0 : b.obj.position.y), b.rect.w, b.rect.h]; return { qBtn: r(d.qBtn), volBtn: r(d.volBtn), qp: r(d.qp.nodes[0]), vol: r(d.vol.nodes[0]), hiddenNodes: this.hidden?.children.length ?? 0 }; }

  // ---------------- 布局 ----------------
  private lay: { W: number; H: number; right: number; row2Y: number; row2H: number; joyTop: number; panelX: number; panelY: number } | null = null;
  private box(e: HTMLElement, x: number, y: number, w: number, hh: number, name?: string) {
    Object.assign(e.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${hh}px` }); e.dataset.cx = String(x + w / 2); e.dataset.cy = String(y + hh / 2); e.dataset.r = String(Math.min(w, hh) / 2);
    if (name) this.rects[name] = [Math.round(x), Math.round(y), Math.round(w), Math.round(hh)];
  }
  /** 返回摇杆区顶边（金币行下面） */
  layout(W: number, H: number, s: { l: number; r: number; t: number; b: number }, u: number) {
    const rift = this.root.classList.contains('rift'); // B3c：只在 !NO_RIFT 下抬字号；现网大乱斗不挂 .rift
    const fontMin = rift ? Math.max(12, C.fontMin) : C.fontMin;
    const g = arcScale(W, H), k = g.ks;
    // T-31（gap hud_arc）：左上一组按参考图（目测估计，config arc 段）：小地图 + 右边 4 个队友头像 + 小地图下面一条「金币 / 推荐装备 / 说明」
    const wr = this.root.classList.contains('map11'), kw = Math.min(W / 852, H / 393); // gap/rift_hud 第 4 轮：峡谷小地图贴左上，位置 / 边长按手游参考图（852×393 下 x 57.9、y 4.6、边长 131.6 CSS px）；大乱斗不动
    const x0 = wr ? Math.max(57.9 * kw, s.l - 1.1) : Math.max(ARC.mm[0] * g.kx, s.l + 4), y0 = wr ? Math.max(4.6 * kw, s.t) : Math.max(ARC.mm[1] * g.ky, s.t + 2), mm = wr ? Math.round(131.6 * kw) : Math.round(ARC.mm[2] * k);
    const mmD = wr ? MM_DRAW * kw : mm; /* 第 10 轮：黑边单独测出参考小地图右 / 下边线比我方各靠里约 0.33 / 0.67（我方 131.6 取整成 132）→ 只把小地图本体画成 MM_DRAW，其余排版仍按 mm */ this.box(this.mm, x0, y0, mmD, mmD, 'minimap'); const dpr = Math.min(this.root.classList.contains('map11') ? 3 : 2, window.devicePixelRatio || 1); this.mmC.width = Math.round(mmD * dpr); this.mmC.height = Math.round(mmD * dpr); this.mmT = 0;
    const fm = Math.max(fontMin, Math.round(11 * k)), fb = Math.max(C.fontMain, Math.round(12 * k)); this.fmV = fm;
    // 自己：参考图只有小地图左下角一个小头像徽标（血蓝条在头顶）；等级 / 血蓝条 / 复活倒计时数字这里不排（CSS 藏掉）
    const br = ARC.selfBadge[2] * k, bcx = x0 + (ARC.selfBadge[0] - ARC.mm[0]) * k, bcy = y0 + (ARC.selfBadge[1] - ARC.mm[1]) * k;
    this.box(this.pf, bcx - br, bcy - br, 2 * br, 2 * br, 'portrait');
    // 队友：4 个小头像 + 头像下一条血
    const hd = wr ? { ...ARC.heads, x: 56 + (206.1 - 57.9) / k, y: 4 + (12.4 - 4.6) / k, r: 8.2 / k, step: 27.2 / k, barH: 2 / k } /* 第 9 轮：头像半径 8.7 → 8.2（参考图头像本体 8.2，外面一圈黑环 + 蓝环画在框外） */ : ARC.heads, hr = hd.r * k, ht = Math.max(s.t, y0 + (hd.y - ARC.mm[1]) * k - hr), hb = wr ? Math.max(2, Math.round(hd.barH * k)) : Math.max(3, Math.round(hd.barH * k)); const hx0 = x0 + (hd.x - ARC.mm[0]) * k - hr;
    this.heads.forEach((c, i) => { const hx = hx0 + i * hd.step * k; this.box(c.e, hx, ht, 2 * hr, 2 * hr); this.box(c.hp, wr ? hx + hr - 7.85 : hx, ht + 2 * hr + (wr ? 2.1 * k - 0.33 : 1), wr ? 15.7 : 2 * hr, wr ? hb + 0.33 : hb); /* 第 10 轮：参考血条上缘再高 0.33、高 +0.33 */ /* 第 9 轮：峡谷血条宽 15.7、在头像下 2.1 CSS（参考图） */ this.box(c.dt, hx, ht, 2 * hr, 2 * hr); c.dt.style.fontSize = `${fm}px`; });
    const hl = hx0 + 3 * hd.step * k + 2 * hr; this.rects.team = [hx0, ht, hl - hx0, 2 * hr + 1 + hb];
    const er = hr * 0.85; this.ehLay = { x: hx0 + hr - er, y: ht + hr + 27 * k - er, r: er, step: hd.step * k, fs: fm }; this.eheads.forEach((c, i) => this.ehBox(c, i)); // V3：敌方死亡行中心比队友行低 27、半径 0.85 倍（参考空间，录屏目测；让出队友的红秒数，底下不压齿轮）
    // 金币（点 = 商店）+ 推荐装备（点 = 买）+ 说明条
    /* gap/rift_hud：峡谷按手游参考图量值（金币框 / 物品格约 37.5×37.8、间隔 5.8、距小地图 4.3 CSS px；数值是除以 k≈1.04 后的参考空间值）；大乱斗不动 */ const sh = wr ? { ...ARC.shop, dy: 4.3 / k, h: 37.8 / k, goldW: 37.5 / k, itemW: 37.5 / k, gap: 5.7 / k } : ARC.shop, sy = y0 + mm + sh.dy * k, shh = Math.round(sh.h * k), gw = Math.round(sh.goldW * k), qw = Math.round(sh.itemW * k), gp = Math.max(2, Math.round(sh.gap * k));
    const gx = wr ? Math.max(x0 - 0.6, s.l + 0.7) /* round3 P2（spec §10-12 R3-V-Q-7 / A22）：金币框（左缘 = gx - 0.7）不出安全区；s.l = 0 时与原来一致 */ : x0, qx = wr ? gx + 37.5 + 5.8 : x0 + gw + gp; // 第 9 轮：峡谷按参考图金币框左缘比小地图左 0.6、物品格紧跟其后 5.8（不取整）
    // 第 10 轮：按参考边线逐条量（CSS）：金币框 57.28..94.45 × 140.77..177.94（比原来左右各收 0.3、上移 0.3、矮 0.6）；物品格 100.55..137.72 × 139.85..177.64（左扩 0.6、上移 1.2、高 +0.3）
    if (wr) { this.box(this.gold, gx - 0.7, sy - 0.3, 39.2, shh + 0.07, 'gold'); this.box(this.qb, qx - 0.6, sy - 1.2, 38.1, shh + 0.3, 'quickbuy'); } /* 数值按截图里实际边线位置迭代过一次（细边框在 3x 屏上会取整到整设备像素） */ else this.box(this.gold, gx, sy, gw, shh, 'gold');
    this.gold.style.fontSize = `${fm}px`;
    if (!wr) this.box(this.qb, qx, sy, qw, shh, 'quickbuy'); this.qb.style.fontSize = `${fm}px`; const ic = this.qb.querySelector('.mh-ic') as HTMLElement; const isz = Math.max(16, Math.round(shh - fm - 7)); Object.assign(ic.style, { width: `${isz}px`, height: `${isz}px` });
    const nx = x0 + gw + gp + qw + 2, nw = Math.round(sh.nameW * k); if (wr) this.box(this.qbn, qx - 0.6 + 38.1, sy - 1.2, 78, shh + 0.3, 'quickbuyName'); else this.box(this.qbn, nx, sy, nw, shh, 'quickbuyName'); this.qbn.classList.toggle('wr-off', false); /* pixel_fix_v3 P1-11：现行原版（用户 12-04 参考）物品格右边有「推荐物品名称 + 一行属性」横向名片（例：红水晶 +150 生命），峡谷也显示，紧贴物品格右缘 */ (this.qbn.querySelector('b') as HTMLElement).style.fontSize = `${fm + 1}px`; (this.qbn.querySelector('i') as HTMLElement).style.fontSize = `${fm}px`;
    // 右上：比分 / 时间 / KDA 一条（点它 = 计分板）；原来第二行的 战绩 / 锁定 / 画质 / 声音 四个键都藏掉了
    const sc = ARC.score, sw = Math.round((sc.right - sc.left) * g.kx), right = wr ? Math.min(W - (ARC.ref[0] - sc.right) * g.kx, W - s.r) /* round3 §10-15（策划 16:40）：峡谷比分栏按 A16 回到 x 600–758，不再为菜单键左移 70；只钳在右安全区内 */ : Math.min(W - (ARC.ref[0] - sc.right) * g.kx, W - s.r), sTop = Math.max(s.t, sc.top * g.ky), rh = Math.round(sc.h * k);
    this.box(this.score, right - sw, sTop, sw, rh, 'score'); this.score.classList.toggle('narrow', sw < 150); // 窄屏（667）放不下「补刀 N」：藏掉补刀数，比分 / 时间 / KDA 保留
    this.score.style.fontSize = `${Math.max(fontMin, Math.round(11 * k))}px`;
    this.rst?.layout(this.rects.score, Math.max(12, fm));
    this.topLay = [W, H, s, kw]; this.top?.layout(W, H, s, kw);
    // 设置齿轮：队友头像条下面（以头像条起点为基准），右边是切换键 + 面板
    const gr = wr ? 11.45 * kw : Math.round(ARC.gear[2] * k), gcx = wr ? x0 + mm + 15.8 * kw : Math.round(hx0 + hr + (ARC.gear[0] - hd.x) * k), gcy = wr ? y0 + 64.9 * kw : Math.round(y0 + (ARC.gear[1] - ARC.mm[1]) * k); // 峡谷：齿轮圆直径 23（参考图 75 设备像素），圆心在小地图右缘 +15.8、顶 +64.9
    this.box(this.gear, gcx - gr, gcy - gr, 2 * gr, 2 * gr, 'gear'); const tw = Math.round(ARC.gear[3] * k);
    const rgr = wr ? gr : Math.round(ARC.gear[2] * k), rgx = wr ? gcx + 8 * kw : Math.round(hx0 + hr + (ARC.gear[0] - hd.x) * k), rgy = wr ? gcy : Math.round(y0 + (ARC.gear[1] - ARC.mm[1]) * k); /* 峡谷：德邦第 4 轮后定——第一颗（撤退）不放参考图圆键位（齿轮下 26.5），往下挪到齿轮与它的 ≥44 圆形点击区不重叠：riftPing 以 rgy 为基准放在 +1 个步长处，所以 rgy 传齿轮圆心，撤退圆心 = 齿轮圆心 + 步长 ≥ 46（点击区各半径 22）；第二颗（危险）再往下一个步长 ≥ 46；第 6 轮：两颗一起右移 8 CSS，点击圆（半径 22）离开小地图右缘（原来压进约 6.2），小地图整块可点 */ this.rpLay = [rgx, rgy, rgr, fm, H]; this.rpKey = wr ? [gcx, gcy + 26.5 * kw] : undefined; /* 第 10 轮：撤退圆钮画到参考键位（齿轮正下 26.5），命中圆留原位 */ this.rp?.layout((e, x, y, w, h, n) => this.box(e, x, y, w, h, n), rgx, rgy, rgr, fm, H, this.rpKey); // V1：信号键排在齿轮下面（只 .map11 有 rp）
    this.box(this.tabQ, gcx + gr + 4, gcy - gr, tw, 2 * gr, 'tabQ'); this.box(this.tabV, gcx + gr + 4 + tw + 4, gcy - gr, tw, 2 * gr, 'tabV'); this.tabQ.style.fontSize = this.tabV.style.fontSize = `${fm + 1}px`;
    const panelX = Math.min(gcx + gr + 4, W - s.r - 300), panelY = Math.min(gcy + gr + 6, H - s.b - 214);
    const row2Y = sTop + rh + 4, bh = rift ? 44 : 30;
    this.box(this.follow, x0 + mm + 4 * k, y0 + mm - 34, 64, 34, 'follow'); this.follow.style.fontSize = `${fm + 1}px`;
    // 计分板
    const riftSb = this.root.classList.contains('map11'); this.sb.classList.toggle('rift-sb', riftSb); this.sbSafe = { l: s.l, r: s.r, t: s.t, b: s.b, W, H };
    if (riftSb) this.box(this.sb, 0, 0, W, H, 'scoreboard'); // T-33 P-A2：峡谷计分板照参考图铺满整屏（内容按安全区排，riftScoreboard.ts）
    else { const sbw = Math.min(W - s.l - s.r - 20, 660), sbh = Math.min(H - s.t - s.b - 16, 360); this.box(this.sb, (W - sbw) / 2, Math.max(s.t + 8, (H - sbh) / 2), sbw, sbh, 'scoreboard'); }
    this.lay = { W, H, right, row2Y, row2H: bh, joyTop: sy + shh + 6, panelX, panelY }; this.placeDesktop();
    const R = this.rects; this.barBlock = [[x0, y0, nx + nw - x0, sy + shh - y0], [hx0, ht, hl - hx0, 2 * hr + 1 + hb], [right - sw, sTop, sw, rh]];
    // ?fps 帧率框（src/render/perf.ts，桌面在左上 6,34）：触屏挪到头像下方；只设 CSS 变量，规则在 mobileStyle.ts（只在触屏注入）
    const fx = hx0, fy = ht + 2 * hr + hb + 8; this.rects.fpsAnchor = [fx, fy, 0, 0]; void R;
    document.documentElement.style.setProperty('--mh-fps-x', `${fx}px`); document.documentElement.style.setProperty('--mh-fps-y', `${fy}px`);
    return { joyTop: sy + shh + 6, right, row2Y, row2H: bh, scoreBottom: sTop + rh };
  }

  // ---------------- 每帧：只读模拟状态 ----------------
  /** r3_aram_alloc：set 的免闭包版——同一份 e.__m 记录，值变了返回 true（调用方自己做原来 f(v) 里的事） */
  private chg(e: HTMLElement, k: string, v: string) { const m = (e as any).__m ??= {}; if (m[k] === v) return false; m[k] = v; return true; }
  private scKey = { b: NaN, r: NaN, t: '', k: NaN, d: NaN, a: NaN, cs: NaN };
  /** 血 / 蓝条：按取整后的 (a, b) 数值比较（原来是拼 "a/b" 字符串比较，等价），变了才改宽度与文字 */
  private barSet(e: HTMLElement, a: number, b: number) {
    const ra = Math.round(a) + 0, rb = Math.round(b) + 0; const m = (e as any).__bar ??= { a: 0, b: 0, init: false };
    if (m.init && Object.is(m.a, ra) && Object.is(m.b, rb)) return; m.init = true; m.a = ra; m.b = rb;
    (e.firstChild as HTMLElement).style.width = `${b > 0 ? Math.max(0, Math.min(100, a / b * 100)) : 0}%`; (e.lastChild as HTMLElement).textContent = `${Math.ceil(a)} / ${Math.round(b)}`;
  }
  private set(e: HTMLElement, k: string, v: string, f: (v: string) => void) { const key = k; const m = (e as any).__m ??= {}; if (m[key] === v) return; m[key] = v; f(v); }
  /** 小地图坐标（client px）→ 世界坐标 */
  mmWorld(cx: number, cy: number): [number, number] | null {
    const r = this.mm.getBoundingClientRect(); if (r.width <= 0) return null; const c = this.h.minimap.content; if (!c.s) return null;
    const fx = Math.max(0, Math.min(1, (cx - r.left) / r.width)), fy = Math.max(0, Math.min(1, (cy - r.top) / r.height));
    // 第 5 步：峡谷手机 + 手游描图底图已加载 → 与图标同一个仿射的逆变换（内框 = 去掉 0.67 CSS 描边）
    if (this.root.classList.contains('map11') && wrTraceReady()) {
      const bi = WR.border / r.width, bj = WR.border / r.height;
      return wrNormToWorld((fx - bi) / (1 - 2 * bi), (fy - bj) / (1 - 2 * bj));
    }
    return this.h.minimap.uiToLol(c.x + fx * c.s, c.y + fy * c.s);
  }
  mmLook(cx: number, cy: number, down = false) {
    const w = this.mmWorld(cx, cy); if (down) this.mmSkip = !!(w && this.rp?.minimapTap(w[0], w[1])); // V1：信号键亮着时点小地图 = 改标信号位置（这一下按住拖动也不挪镜头）
    if (w && !this.mmSkip) touchMinimapLook(this.h, w[0], w[1]); return w;
  }
  private ehBox(c: { e: HTMLElement; dt: HTMLElement }, i: number) { const L = this.ehLay; if (!L) return; const x = L.x + i * L.step; this.box(c.e, x, L.y, 2 * L.r, 2 * L.r); this.box(c.dt, x, L.y, 2 * L.r, 2 * L.r); c.dt.style.fontSize = `${L.fs}px`; }
  /** V3：死了的敌方英雄按复活时间先后排一行（灰头像 + 红色复活倒计时），活着的不显示；只读 Unit.alive / respawnAt */
  private enemyDead(W: World, P: Unit) {
    if (!this.root.classList.contains('map11')) return;
    if (!this.eheads.length) for (let i = 0; i < 5; i++) { const c = { e: el('div', 'mh mh-ehead', this.root), dt: el('div', 'mh mh-dt mh-edt', this.root), url: '', t: '' }; this.eheads.push(c); this.ehBox(c, i); }
    const dead = W.champions(P.team === 100 ? 200 : 100).filter(c => !c.alive).sort((a, b) => a.respawnAt - b.respawnAt);
    this.eheads.forEach((k, i) => {
      const a = dead[i]; const vis = a ? '' : 'none'; if (k.e.style.display !== vis) k.e.style.display = k.dt.style.display = vis; if (!a) return;
      const url = a.def?.dd.icon ?? ''; if (url !== k.url) { k.url = url; k.e.style.backgroundImage = url ? `url("${url}")` : ''; }
      const t = String(Math.max(0, Math.ceil(a.respawnAt - W.time))); if (t !== k.t) { k.t = t; k.dt.textContent = t; }
    });
  }
  update(W: World, P: Unit, now: number) {
    // 小地图：从现有小地图 canvas 取内容区（底图 + 图标 + 迷雾 + 镜头框），按 hud.minimapFps 刷新
    const M = this.h.minimap; if (M.ready && now - this.mmT > 1000 / C.minimapFps) {
      this.mmT = now; const r = M.rect, c = M.content; const k = M.canvas.width / Math.max(1, r.w); const g = this.mmC.getContext('2d');
      if (g && k > 0 && this.root.classList.contains('map11')) { (this.rmv ??= new RiftMinimapView()).draw(g, M, W, P, this.mmC.width, this.mmC.width / Math.max(1, this.mm.clientWidth), this.h.camLocked?.() ? undefined : this.h.screenOf); } // 第 9 轮：参考图镜头锁定在英雄身上时小地图不画镜头框（推断）；自由镜头仍画
      else if (g && k > 0) { g.clearRect(0, 0, this.mmC.width, this.mmC.height); g.drawImage(M.canvas, (c.x - r.x) * k, (c.y - r.y) * k, c.s * k, c.s * k, 0, 0, this.mmC.width, this.mmC.height); }
      if (g && k > 0 && this.rst && !this.root.classList.contains('map11')) { const C2 = this.mmC; /* 牵手：峡谷手机小地图去掉营地倒计时数字，只显示营地图标（riftMinimap.ts） */ this.mmM = M; this.mmCt = c; this.mmCw = C2.width; this.mmCh = C2.height; this.mmWr = false; this.rst.drawMinimap(g, W, this.mmToPx, C2.width / Math.max(1, this.mm.clientWidth), C2.width, 13 * M.k * C2.width / Math.max(1, c.s)); }
      if (g && k > 0 && this.rp) { const C2 = this.mmC; const wrOn = this.root.classList.contains('map11') && !!this.rmv?.wrActive(); const bw = WR.border * C2.width / Math.max(1, this.mm.clientWidth); this.mmM = M; this.mmCt = c; this.mmCw = C2.width; this.mmCh = C2.height; this.mmBw = bw; this.mmWr = wrOn; this.rp.drawMinimap(g, this.mmToPx, C2.width / Math.max(1, this.mm.clientWidth), C2.width); } // off = 电脑版小字倒计时的位置（营地下方 13 原版单位）
    }
    const icon = P.def?.dd.icon ?? ''; if (this.chg(this.pf, 'u', icon)) this.pf.style.backgroundImage = icon ? `url("${icon}")` : '';
    { const v = String(P.level); if (this.chg(this.lv, 't', v)) this.lv.textContent = v; }
    { const v = String(!P.alive); if (this.chg(this.pf, 'd', v)) this.pf.classList.toggle('dead', v === 'true'); }
    { const v = P.alive ? '' : String(Math.max(0, Math.ceil(P.respawnAt - W.time))); if (this.chg(this.pdt, 't', v)) this.pdt.textContent = v; }
    this.barSet(this.hp, P.hp, P.maxHp); this.barSet(this.mp, P.mp, P.maxMp); { const v = String(P.parType === 'energy'); if (this.chg(this.mp, 'e', v)) this.mp.classList.toggle('en', v === 'true'); } this.mp.style.visibility = P.maxMp > 0 ? '' : 'hidden';
    // r3_aram_alloc：队友头像——单遍取同队英雄（顺序同 W.champions(team).filter(≠P)），不建数组 / 闭包；刷新键由模板串改为 (alive, hp 档, 倒计时) 三个数值比较（等价）
    { let hi = 0; const us = W.units, nh = this.heads.length;
      for (let ui = 0; ui < us.length && hi < nh; ui++) {
        const a = us[ui]; if (a.kind !== 'champion' || a.team !== P.team || a === P) continue;
        const k = this.heads[hi++]; k.e.style.display = k.hp.style.display = k.dt.style.display = '';
        const url = a.def?.dd.icon ?? ''; if (url !== k.url) { k.url = url; k.e.style.backgroundImage = url ? `url("${url}")` : ''; }
        const h50 = Math.round(a.hp / Math.max(1, a.maxHp) * 50), rr = a.alive ? 0 : Math.ceil(a.respawnAt - W.time);
        if (k.sh === h50 && k.sa === a.alive && k.sr === rr) continue; k.sh = h50; k.sa = a.alive; k.sr = rr;
        k.e.classList.toggle('dead', !a.alive); k.hp.classList.toggle('dead', !a.alive); (k.hp.firstChild as HTMLElement).style.width = `${a.alive ? a.hp / Math.max(1, a.maxHp) * 100 : 0}%`; k.dt.textContent = a.alive ? '' : String(Math.max(0, Math.ceil(a.respawnAt - W.time)));
      }
      for (; hi < nh; hi++) { const k = this.heads[hi]; k.e.style.display = k.hp.style.display = k.dt.style.display = 'none'; }
    }
    this.enemyDead(W, P);
    if (this.root.classList.contains('map11')) { if (!this.rst) { this.rst = new RiftStatus(this.root, this.dh?.perf); if (this.rects.score) this.rst.layout(this.rects.score, Math.max(12, this.fmV)); } this.rst.update(W, P); }
    if (this.root.classList.contains('map11')) { if (!this.top) { this.top = new RiftTopHud(this.root, { signal: k => this.rp?.signal(k), menu: () => { hudSound.riftPlay('buttonClick'); this.riftSettings(); } }, this.tap); if (this.topLay) this.top.layout(...this.topLay); } this.top.update(W, P); }
    if (this.root.classList.contains('map11') && this.h.screenOf) { if (!this.rp) { this.rp = new RiftPing(this.root, { screenOf: this.h.screenOf.bind(this.h) }, this.tap); const L = this.rpLay; if (L) this.rp.layout((e, x, y, w, h, n) => this.box(e, x, y, w, h, n), ...L, this.rpKey); } this.rp.update(W, P); }
    { const v = String(Math.floor(P.gold)); if (this.chg(this.gold, 'g', v)) (this.gold.querySelector('.v') as HTMLElement).textContent = v; }
    if (now - this.qbT > 500) { this.qbT = now; this.quickBuy(P); }
    let kb = 0, kr = 0; { const us = W.units; for (let i = 0; i < us.length; i++) { const c = us[i]; if (c.kind !== 'champion') continue; if (c.team === 100) kb += c.k; else if (c.team === 200) kr += c.k; } } // r3_aram_alloc：两次 champions().reduce → 单遍求和（加法顺序同原来，都是整数）
    const b = P.team === 100 ? kb : kr, r = P.team === 100 ? kr : kb;
    { const sk = this.scKey, ts = fmtC(W.time); if (sk.b !== b || sk.r !== r || sk.t !== ts || sk.k !== P.k || sk.d !== P.d || sk.a !== P.a || sk.cs !== P.cs) { sk.b = b; sk.r = r; sk.t = ts; sk.k = P.k; sk.d = P.d; sk.a = P.a; sk.cs = P.cs; const c = this.sc; c.b.textContent = String(b); c.r.textContent = String(r); c.t.textContent = fmt(W.time); c.k.textContent = `${P.k}/${P.d}/${P.a}`; c.cs.textContent = `补刀 ${P.cs}`; } }
    const locked = this.h.camLocked(); { const v = String(locked); if (this.chg(this.follow, 'f', v)) this.follow.style.display = locked ? 'none' : ''; if (this.chg(this.lockBtn, 'l', v)) { this.lockBtn.classList.toggle('on', locked); this.lockBtn.textContent = locked ? '锁定' : '自由'; } }
    const sbOn = this.h.scoreboardOpen(); if (this.chg(this.sb, 'o', String(sbOn))) { this.sb.classList.toggle('on', sbOn); this.sbBtn.classList.toggle('on', sbOn); this.root.classList.toggle('sb', sbOn); }
    if (sbOn && now - this.sbT > 500) { this.sbT = now; this.scoreboard(W, P); }
    const pn = this.h.panelOpen(); this.root.classList.toggle('panel', pn);
    if (this.gear) { this.gear.classList.toggle('on', pn); const dq = !!this.dh?.qp.shown, dv = !!this.dh?.vol.shown; this.tabQ.classList.toggle('on', dq); this.tabV.classList.toggle('on', dv); }
  }
  /** 推荐一键买：电脑版商店推荐页同一套取法（itemShopRec.recommend），取第一张卡里第一件还没有、商店里有的 */
  private quickBuy(P: Unit) {
    const S = this.h.shop; const items = S.shop(); const R = S.recipes?.() ?? null;
    const done = R ? S.ownedIds().filter(id => { const n = R.node(id); return !!n && n.from.length > 0 && n.into.length === 0; }).length : 0;
    const rec = recommend(S.mapId(), S.champion?.() ?? '', S.ownedIds(), done);
    const ids0 = [...rec.cards.flatMap(c => c.items.map(i => i.id)), ...rec.row]; const ids = ids0.length || S.mapId() !== 'map11' ? ids0 : ['1028', '1036', '1001', '1052']; const own = new Set(P.items); // pixel_fix_v3 P1-11：峡谷没有出装数据的英雄（如金克丝）推荐条原来整格空着；原版开局推荐「红水晶 +150 生命」→ 兜底给通用基础件（红水晶 / 长剑 / 鞋子 / 增幅典籍）
    // 不直接用成品：按当前金币在配方树里选买得起的部件（差价用商店已有的 plan）
    const goals = ids.filter(id => !own.has(id));
    const nid = nextAffordable(goals, P.gold, items, R, id => { const it = items.find(i => i.id === id); return it ? (S.plan?.(it) ?? null) : null; });
    const it = (nid ? items.find(i => i.id === nid) : undefined) ?? null; this.qbItem = it;
    const price = it ? (S.plan?.(it)?.cost ?? it.price) : 0;
    this.set(this.qb, 'i', it ? `${it.id}|${price}|${P.gold >= price}` : '', () => {
      (this.qb.querySelector('.mh-ic') as HTMLElement).style.backgroundImage = it ? `url("${it.icon}")` : ''; (this.qb.querySelector('.v') as HTMLElement).textContent = it ? String(price) : '—';
      const st = it ? STAT.filter(([k]) => it.stats[k] > 0).slice(0, 1).map(([k, nm, mul, suf]) => `+${Math.round(it.stats[k] * mul)}${suf} ${nm.replace(/值$/, '').replace('法术强度', '法强').replace('攻击力', '攻击').replace('攻击速度', '攻速').replace('暴击几率', '暴击').replace('生命偷取', '吸血').replace('生命回复', '回血').replace('移动速度', '移速')}`)[0] ?? '' : '';
      (this.qbn.querySelector('b') as HTMLElement).textContent = it ? it.name : ''; (this.qbn.querySelector('i') as HTMLElement).textContent = st; this.qbn.style.visibility = it ? '' : 'hidden';
      this.qb.classList.toggle('no', !it || P.gold < price); this.qb.dataset.item = it?.id ?? '';
    });
  }
  private scoreboard(W: World, P: Unit) {
    const items = this.h.shop.shop(); const ic = (id: string) => items.find(i => i.id === id)?.icon ?? '';
    if (this.root.classList.contains('map11') && this.sbSafe) { // T-33 P-A2：峡谷走参考图版（.map11 晚于首次排版挂上时在这里补框）
      const q = this.sbSafe; if (!this.sb.classList.contains('rift-sb')) { this.sb.classList.add('rift-sb'); this.box(this.sb, 0, 0, q.W, q.H, 'scoreboard'); }
      const html = riftScoreboardHtml(W, P, ic, q, q.W, q.H); if ((this.sb as any).__html !== html) { (this.sb as any).__html = html; this.sb.innerHTML = html; } return;
    }
    const row = (c: Unit) => `<tr class="${c === P ? 'me' : ''}"><td><span class="ic" style="background-image:url('${c.def?.dd.icon ?? ''}')"></span></td><td class="${c.team === P.team ? 'bl' : 'rd'}">${c.name}${c === P ? '（你）' : ''}</td><td>Lv${c.level}</td><td>${c.k} / ${c.d} / ${c.a}</td><td class="dim">补刀 ${c.cs}</td><td>${[0, 1, 2, 3, 4, 5].map(k => `<span class="ic" style="background-image:${c.items[k] ? `url('${ic(c.items[k])}')` : 'none'}"></span>`).join(' ')}</td><td class="rd">${c.alive ? '' : Math.ceil(c.respawnAt - W.time) + 's'}</td></tr>`;
    const mine = W.champions(P.team), them = W.champions(P.team === 100 ? 200 : 100);
    const html = `<h3>计分板 · ${fmt(W.time)}（点任意处关闭）</h3><table>${mine.map(row).join('')}<tr class="sep"><td colspan="7"></td></tr>${them.map(row).join('')}</table><div class="stats">攻击 ${Math.round(P.ad)} · 法强 ${Math.round(P.ap)} · 护甲 ${Math.round(P.armor)} · 魔抗 ${Math.round(P.mr)} · 攻速 ${P.attackSpeed.toFixed(2)} · 移速 ${Math.round(P.moveSpeed)}</div>`;
    if ((this.sb as any).__html !== html) { (this.sb as any).__html = html; this.sb.innerHTML = html; }
  }
}
