/**
 * 局内商店界面（gap 局内商店 第 1 批，程序2）。
 * 版面：config/itemshop_layout.json（tools/convert/itemshop_layout.py 从 wad 的 ItemShop UI bin 转出，源画布 1600×1200，坐标全部来自原版）。
 * 贴图：原版 itemshop 图集（.gap_assets/public/riot/ux/itemshop/*.png，tools/convert/itemshop_png.ts）；装备图标 / 名称 / 价格沿用 loadShop 的 Data Dragon 数据，
 *       提示文本来自原版模板 + wad 数值（itemShopTip.ts）。
 * 职责边界（程序 M5.5 裁定）：这里只画界面，"能不能买"一律问 host.tryBuy / host.canShop，自己不判断；不碰模拟层，不改哈希。
 * 界面事件（程序裁定 3：音效由程序在 M5.5 接）：open / close / buy / sell / undo / insufficient，都带 itemId；用 onEvent 订阅，不进模拟。
 * 唯一的 DOM 元素：屏幕外一个 <input>，只为接收中文输入法（搜索框），不显示、不进布局。
 */
import { Button, Icon, Label, Panel, FONT_TITLE, type Rect, type UiLayer, type Screen } from './ui';
import type * as THREE from 'three'; // r3 泄漏：drop() 的类型用
import type { ShopItem } from '../game/sim/shop';
import type { RecipeBook, Plan, TreeNode } from '../game/sim/recipes';
import { renderTip, type TipData, type TipOut } from './itemShopTip';
import LAYOUT from '../../config/itemshop_layout.json';
import WAD from '../../config/items_wad.json';
import { recommend, quickBuy, hasRecData, type RecResult } from './itemShopRec';

export type ItemShopEventType = 'open' | 'close' | 'buy' | 'sell' | 'undo' | 'insufficient';
export interface ItemShopEvent { type: ItemShopEventType; itemId: string | null }
export type BuyResult = 'ok' | 'far' | 'full' | 'gold' | 'limit' | 'level';
export interface ItemShopHost {
  shop(): ShopItem[]; mapId(): string;
  ownedIds(): string[]; gold(): number; canShop(): boolean;
  /** 买：先判断 canShop / 栏位 / 金币，通过才真买；失败返回原因，提示由 host 负责 */
  tryBuy(it: ShopItem): BuyResult;
  /** 关闭商店（× 按钮）：由 host 统一改状态（输入屏蔽等），再回调 setOpen(false) */
  close(): void;
  /** 第 2 批：合成配方（没有就不画合成树、按整件价） */
  recipes?(): RecipeBook | null;
  /** 差价购买的方案：价格 / 被并入的已持有件。界面只显示，真正购买仍走 tryBuy。 */
  plan?(it: ShopItem): Plan | null;
  /** 第 3 批：卖掉背包第 idx 格（canShop / 退款都在 world 里判断）；成功返回被卖的装备编号，失败 null，提示由 host 负责 */
  sell?(idx: number): string | null;
  /** 第 3 批：撤销最近一笔买 / 卖；成功返回被撤销的那件，没有可撤销的 null */
  undo?(): { kind: 'buy' | 'sell'; id: string } | null;
  /** 撤销栈里有没有东西、而且现在还在商店范围内（决定撤销按钮是否可点） */
  canUndo?(): boolean;
  /** 第 4 批：玩家英雄编号（推荐页按英雄取 wad 的 ARAM 推荐；没有就空页） */
  champion?(): string;
}

const E = (LAYOUT as any).elements as Record<string, any>; const HUD = (LAYOUT as any).hud; const FONTS = (LAYOUT as any).fonts as Record<string, any>; const STR = (LAYOUT as any).strings as Record<string, string>;
const WI = (WAD as any).items as Record<string, any>;
const BASE = '/riot/ux/itemshop'; const CX = 806, CY = 567, ZB = 60;
const KEYS = Object.keys(E);
const el = (k: string) => (E[k] ?? E[KEYS.find(x => x.endsWith('/' + k)) ?? '']) as any | undefined;
const texOf = (e: any) => (e?.tex && !/clarity_/.test(e.tex) ? `${BASE}/${String(e.tex).split('/').pop()!.replace(/\.tex$/, '.png')}` : null);
const rgb = (c: number[]) => (c[0] << 16) | (c[1] << 8) | c[2];
/** 在某个按钮组下按后缀找子元素：keyOf('ItemShop_SellButton', '_ButtonHover') */
const childKeys = (grp: string) => KEYS.filter(k => k.startsWith(grp + '/') || k.includes('/' + grp + '/'));
const sub = (grp: string, suffix: string) => { const k = childKeys(grp).find(k => k.endsWith(suffix)); return k ? E[k] : undefined; };

interface Tile { cell: Rect; item: ShopItem; hover: Icon; sel: Icon; cost: Label; btn: Button; objs: { remove(): void }[] }
interface Row { kind: 'head' | 'items'; text?: string; items?: ShopItem[]; h: number }
const TAB_ORDER: ('rec' | 'all' | 'sets')[] = ['rec', 'all', 'sets'];

export class ItemShopUI {
  open = false; private built = false; private s = 1;
  private nodes: { remove(): void }[] = []; private dyn: { remove(): void }[] = []; private tr: { remove(): void }[] = [];
  private intoOpen = false; private intoScroll = 0; private treeCells: { path: string; id: string; name: string; x: number; y: number; w: number; h: number; owned: boolean; cost: number }[] = []; private tiles: Tile[] = [];
  private listeners: ((e: ItemShopEvent) => void)[] = [];
  private tips: TipData | null = null; private tipsTried = false;
  private items: ShopItem[] = []; private byId = new Map<string, ShopItem>();
  private tab: 'rec' | 'all' | 'sets' = 'all'; private statFilter = ''; private invert = false; private query = '';
  private selected: string | null = null; private selInv: number | null = null; private sellBtn: Btn | null = null; private undoBtn: Btn | null = null; private scrollRow = 0; private rows: Row[] = [];
  private tipCache = new Map<string, TipOut | null>();
  private goldLabel!: Label; private goldDemo = -1;
  private searchLabel!: Label; private searchHint!: Label; private searchFocus = false; private input!: HTMLInputElement;
  private detail: { icon: Icon; title: Label; cost: Label; gold: Icon; brief: Label; body: Label; buy: Btn; empty: Label } | null = null; private bodyScroll = 0; private bodyMax = 0;
  private slotIcons: Icon[] = []; private tabBtns: Btn[] = []; private statBtns: { key: string; b: Button; set(): void }[] = [];
  private lastClick = { id: '', t: 0 };
  private rec: { remove(): void }[] = []; private qb: { remove(): void }[] = []; private allNodes: { remove(): void }[] = []; private recState: RecResult | null = null;
  W = 1; H = 1;

  constructor(private ui: UiLayer, private scr: Screen, private host: ItemShopHost) {}
  onEvent(cb: (e: ItemShopEvent) => void) { this.listeners.push(cb); return () => { this.listeners = this.listeners.filter(f => f !== cb); }; }
  private emit(type: ItemShopEventType, itemId: string | null) { const e = { type, itemId }; for (const f of this.listeners) f(e); }

  // ---- 坐标换算 ----
  private X(x: number) { return this.W / 2 + (x - CX) * this.s; } private Y(y: number) { return this.H / 2 + (y - CY) * this.s; }
  private R(e: any, dx = 0, dy = 0): Rect { return { x: this.X(e.pos[0] + dx), y: this.Y(e.pos[1] + dy), w: e.size[0] * this.s, h: e.size[1] * this.s }; }
  private Z(e: any, add = 0) { return ZB + (e?.layer ?? 0) * 0.004 + add; }
  private fontOf(name: string | undefined) { const f = name ? FONTS[name] : null; return { size: (f?.size ?? 14) * this.s * 1.08, color: f ? rgb(f.Color) : 0xf0e6d2, title: !!f && /Beaufort/.test(name!) }; }
  /** 装备图标：贴图拿到了才显示（DD 图里没有的装备，例如 3175，留空，不画替代图） */
  private setIcon(ic: Icon, url: string, vis = true) {
    const a = ic as any; if (a.itemUrl === url && !a.noTex) { ic.setVisible(vis && this.open); return; }
    a.itemUrl = url; a.noTex = true; ic.setVisible(false);
    this.ui.tex(url, () => { if (a.itemUrl !== url) return; a.noTex = false; ic.setUrl(url); ic.setVisible(vis && this.open); });
  }
  private sink: { remove(): void }[] | null = null; // 合成树 / 可合成为 单独一组，列表重绘不会带走它们
  private mk<T extends { remove(): void }>(n: T): T { (this.sink ?? this.nodes).push(n); return n; }
  private mkD<T extends { remove(): void }>(n: T): T { (this.sink ?? this.dyn).push(n); return n; }
  private icon(e: any, extra: { dx?: number; dy?: number; opacity?: number; dim?: boolean } = {}, dynamic = false): Icon | null {
    if (!e?.uv || !texOf(e)) return null;
    const ic = new Icon(this.ui, this.R(e, extra.dx, extra.dy), texOf(e), this.Z(e), { crop: [e.uv[0] / e.texRes[0], e.uv[1] / e.texRes[1], e.uv[2] / e.texRes[0], e.uv[3] / e.texRes[1]], opacity: extra.opacity });
    if (extra.dim) ic.setDim(true); (dynamic ? this.mkD : this.mk).call(this, ic); return ic;
  }
  private label(e: any, text: string, opts: { color?: number; anchor?: 'left' | 'center' | 'right'; dx?: number; dy?: number; maxWidth?: number; z?: number; size?: number } = {}, dynamic = false) {
    const f = this.fontOf(e.font); const r = this.R(e, opts.dx, opts.dy); const anc = opts.anchor ?? 'left';
    const x = anc === 'center' ? r.x + r.w / 2 : anc === 'right' ? r.x + r.w : r.x;
    const l = new Label(this.ui, x, r.y, text, { size: opts.size ?? f.size, color: opts.color ?? f.color, font: f.title ? FONT_TITLE : undefined, anchorX: anc, maxWidth: opts.maxWidth, z: opts.z ?? this.Z(e) });
    (dynamic ? this.mkD : this.mk).call(this, l); return l;
  }
  private hit(e: any, onClick: () => void, dx = 0, dy = 0, dynamic = false): Button {
    const b = new Button(this.ui, this.R(e, dx, dy), '', onClick, { z: ZB + 3, snd: null }); b.panel.mesh.visible = false; (dynamic ? this.mkD : this.mk).call(this, b); return b;
  }

  // ---- 数据 ----
  private loadTips() {
    if (this.tipsTried) return; this.tipsTried = true;
    fetch(`/riot/itemshop/tips.zh_CN.json`).then(r => (r.ok ? r.json() : null)).then(j => { if (j?.items) { this.tips = j; this.tipCache.clear(); this.renderDetail(); } }).catch(() => {});
  }
  tip(id: string): TipOut | null {
    if (!this.tips) return null; if (this.tipCache.has(id)) return this.tipCache.get(id)!;
    const it = this.byId.get(id); const out = renderTip(id, this.tips, WI[id], { price: it?.price ?? WI[id]?.price ?? 0, aram: this.host.mapId() === 'map12' }); this.tipCache.set(id, out); return out;
  }
  /** 差价（没有配方数据就是整件价）。列表、详情、购买判断都用它 */
  netPrice(it: ShopItem) { return this.host.plan?.(it)?.cost ?? it.price; }
  private groupOf(id: string): number { return WI[id]?.epicness ?? 0; }
  private wadCats(id: string): string[] { return WI[id]?.categories ?? []; }
  /** 搜索 / 属性筛选后的列表 */
  filtered(): ShopItem[] {
    let l = this.items; const q = this.query.trim().toLowerCase();
    if (this.statFilter) { const cats: string[] = HUD.statFilters[this.statFilter]?.categories ?? []; l = l.filter(i => this.wadCats(i.id).some(c => cats.includes(c))); }
    if (q) l = l.filter(i => i.name.toLowerCase().includes(q) || i.id === q);
    return l;
  }
  private buildRows() {
    const l = this.filtered(); const rows: Row[] = [];
    if (this.query.trim()) {
      rows.push({ kind: 'head', text: `${STR.shop_results}（${l.length}）`, h: 31 });
      for (let i = 0; i < l.length; i += 10) rows.push({ kind: 'items', items: l.slice(i, i + 10), h: 76 });
    } else {
      const groups = (HUD.groups as { epicness: number[]; name: string }[]).slice(); if (this.invert) groups.reverse();
      for (const g of groups) {
        const gi = l.filter(i => g.epicness.includes(this.groupOf(i.id))).sort((a, b) => a.price - b.price || a.name.localeCompare(b.name));
        if (!gi.length) continue; rows.push({ kind: 'head', text: STR[g.name] ?? g.name, h: 31 });
        for (let i = 0; i < gi.length; i += 10) rows.push({ kind: 'items', items: gi.slice(i, i + 10), h: 76 });
      }
    }
    this.rows = rows; this.scrollRow = Math.min(this.scrollRow, Math.max(0, rows.length - 1));
  }

  /** r3 泄漏：商店重建（resize / 横竖屏切换的 build、列表重绘）原来只 remove 不 dispose。摘掉 n 及其子树里的 UI 节点（按钮里的面板 / 文字 / 图标）并释放它们自己的 GPU 资源，口径同 Screen.clear() */
  private drop(n: { remove(): void; obj?: THREE.Object3D }) {
    const root = (n as any).obj as THREE.Object3D | undefined;
    if (root) for (const c of [...this.ui.nodes]) for (let o: THREE.Object3D | null = c.obj; o; o = o.parent) if (o === root) { this.ui.nodes.delete(c); c.dispose(); break; }
    n.remove();
  }
  // ---- 构建 ----
  build(w: number, h: number) {
    this.stale = null;
    this.W = w; this.H = h; this.s = h / 1200; this.items = this.host.shop(); this.byId = new Map(this.items.map(i => [i.id, i]));
    for (const n of [...this.nodes, ...this.dyn, ...this.tr, ...this.rec, ...this.qb]) this.drop(n); this.nodes = []; this.dyn = []; this.tr = []; this.rec = []; this.qb = []; this.allNodes = []; this.tiles = []; this.tabBtns = []; this.statBtns = []; this.slotIcons = [];
    this.scr.build(() => this.buildStatic());
    this.built = true; this.loadTips(); this.buildRows(); this.renderList(); this.renderDetail(); this.setVisible(this.open);
  }
  private setVisible(v: boolean) { for (const n of [...this.nodes, ...this.dyn, ...this.tr, ...this.rec, ...this.qb]) if (!(n as any).noTex) (n as any).setVisible?.(v); this.syncTabView(); if (v) { this.renderList(); this.renderDetail(); this.refreshInv(); this.syncTabs(); this.syncStat(); } }

  private buildStatic() {
    const s = this.s;
    // 吞掉面板范围内的点击（不让指令落到世界层）
    const ib = el('Backdrop/ItemShop_BackdropFrame_InputBlockRegion'); if (ib) { const b = this.hit(ib, () => {}); b.panel.mesh.renderOrder = ZB; }
    for (const k of Object.keys(E).filter(k => k.startsWith('Backdrop/'))) this.icon(E[k]);
    // 关闭按钮
    const cb = sub('ItemShop_CloseButton', '_ButtonDefault'); const ch = sub('ItemShop_CloseButton', '_ButtonHover'); const cd = sub('ItemShop_CloseButton', '_ClickRegion');
    const ci = this.icon(cb); const chi = this.icon(ch); chi?.setVisible(false);
    const cbtn = this.hit(cd, () => this.host.close()); cbtn.refresh = () => { chi?.setVisible(this.open && cbtn.hover); ci?.setVisible(this.open && !cbtn.hover); };
    // 标签
    const tabNames: Record<string, string> = { rec: STR.shop_tab_recommended, all: STR.shop_tab_allitems, sets: STR.shop_tab_itemsets };
    const t0 = sub('ItemShop_TabButton', '_TabButton_Default') ?? sub('ItemShop_TabButton', '_Default'); const tt = sub('ItemShop_TabButton', '_Text'); const tsel = sub('ItemShop_TabButton', '_Selected'); const tcr = sub('ItemShop_TabButton', '_ClickRegion');
    TAB_ORDER.forEach((id, i) => {
      const dx = i * 215; const ic = this.icon(t0, { dx }); const sl = this.icon(tsel, { dx }); const enabled = id === 'all' || (id === 'rec' && hasRecData(this.host.mapId()));
      const lab = this.label(tt, tabNames[id], { anchor: 'center', dx: dx - 0, color: enabled ? undefined : 0x5b5a56, z: this.Z(tt) });
      const b = this.hit(tcr, () => { if (enabled) this.setTab(id); }, dx); b.setEnabled(enabled);
      this.tabBtns.push({ id, ic, sl, lab, b, enabled, refresh: () => {} });
    });
    // 搜索栏
    const sb = (n: string) => sub('ItemShop_SearchBar', n);
    this.icon(sb('_BarLeft')); this.icon(sb('_BarRight')); this.icon(sb('_BarStretch')); this.icon(sb('_SearchIcon'));
    this.searchHint = this.label(sb('_Default_Text'), STR['{1a76d9809a}'] ?? '', { color: 0x7d786a });
    this.searchLabel = this.label(E['ItemShop_SearchBar/ItemShop_SearchBar_Text'], '', {}); this.searchLabel.setVisible(false);
    const clearIc = this.icon(sb('_ClearIcon')); clearIc?.setVisible(false); (this as any).clearIc = clearIc;
    const sr = { pos: [283, 254], size: [630, 36] }; this.hit(sr, () => this.focusSearch(true)); this.hit({ pos: [884, 258], size: [24, 24] }, () => { this.setQuery(''); }).refresh = () => {};
    this.makeInput();
    // 筛选行：全部 / 热门 / 类型（类型和热门无数据，只画不可用）、反转
    const a0 = this.nodes.length; // 第 4 批：从这里到属性筛选结束，是「所有物品」页独有的控件，切到推荐页时整体隐藏
    this.label(el('ItemShop_Filter_TierLabel'), STR.shop_filter_tier_label); this.label(el('ItemShop_Filter_TypeLabel'), STR.shop_filter_type_label);
    this.label(el('ItemShop_Filter_PopularLabel'), STR.shop_filter_popular_label, { color: 0x5b5a56 });
    const allIc = this.icon(sub('ItemShop_AllButton', '_IconDefault')); const allH = this.icon(sub('ItemShop_AllButton', '_IconHover')); allH?.setVisible(false); const allU = this.icon(sub('ItemShop_AllButton', '_Underline'));
    const allB = this.hit(sub('ItemShop_AllButton', '_Region'), () => { this.statFilter = ''; this.setQuery(''); this.syncStat(); this.rebuild(); });
    allB.refresh = () => { allH?.setVisible(this.open && allB.hover); allIc?.setVisible(this.open && !allB.hover); };
    this.icon(sub('ItemShop_PopularButton', '_MarkDisabled')); this.icon(sub('ItemShop_PopularButton', '_Underline'), { opacity: 0.3 });
    for (const g of ['Attack', 'Assassin', 'Marksman', 'Magic', 'Defense', 'Utility']) {
      const gk = Object.keys(E).filter(k => /filter\/ItemShop_(\w+)Button\//.test(k) && k.includes(`/ItemShop_${g}Button/`));
      const dis = gk.map(k => E[k]).find(e => /IconDisabled$/.test(Object.keys(E).find(kk => E[kk] === e) ?? '')); const def = gk.map(k => E[k]).find((_, i) => /IconDefault$/.test(gk[i]));
      this.icon(def ?? dis, { opacity: 0.35 });
    }
    const iv = (n: string) => sub('ItemShop_InvertButton', n); const ivD = this.icon(iv('_Default')); const ivH = this.icon(iv('_Hover')); ivH?.setVisible(false);
    const ivb = this.hit(iv('_Region'), () => { this.invert = !this.invert; this.scrollRow = 0; this.rebuild(); }); ivb.refresh = () => { ivH?.setVisible(this.open && ivb.hover); ivD?.setVisible(this.open && !ivb.hover); };
    // 属性筛选（左列）
    for (const n of Object.keys(E).filter(k => k.startsWith('ItemShop_TabView_AllItems/statfilters/ItemShop_StatFilters_'))) this.icon(E[n]);
    for (const [key, def] of Object.entries<any>(HUD.statFilters)) {
      const g = def.button as string; const f = (suf: string) => sub(g, suf);
      const dI = this.icon(f('_Default')), hI = this.icon(f('_Hover')), sI = this.icon(f('_Selected')), shI = this.icon(f('_SelectionHighlight')), hhI = this.icon(f('_HoverHighlight'));
      const b = this.hit(f('_Region'), () => { this.statFilter = this.statFilter === key || key === 'DisableStatFilters' ? '' : key; this.scrollRow = 0; this.syncStat(); this.rebuild(); });
      const set = () => { const vis = this.open, on = this.statFilter === key; sI?.setVisible(vis && on); shI?.setVisible(vis && on); dI?.setVisible(vis && !on && !b.hover); hI?.setVisible(vis && !on && b.hover); hhI?.setVisible(vis && b.hover); };
      b.refresh = set; this.statBtns.push({ key, b, set }); set();
    }
    this.allNodes = this.nodes.slice(a0);
    // 滚动条
    const sl = sub('ItemShop_TabView_AllItems/scrolling/ItemShop_AllItems_Slider', '_Slider') ?? E['ItemShop_TabView_AllItems/scrolling/ItemShop_AllItems_Slider/ItemShop_AllItems_Slider_Slider'];
    (this as any).sliderE = sl;
    // 详情栏
    const d = (n: string) => E['ItemShop_ItemDetails/' + n] ?? E['ItemShop_ItemDetails/ItemShop_ItemDetails_ViewPane/' + n];
    const ic = new Icon(this.ui, this.R(d('ItemShop_ItemDescription_ItemIcon')), null, this.Z(d('ItemShop_ItemDescription_ItemIcon'))); this.mk(ic);
    const title = this.label(d('ItemShop_ItemDescription_TitleText'), '', { maxWidth: 226 * s });
    const gold = this.icon(d('ItemShop_ItemDescription_GoldIcon'))!; const cost = this.label(d('ItemShop_ItemDescription_CostText'), '');
    const bodyE = d('ItemShop_ItemDescription_Body'); const bf = this.fontOf(bodyE.font);
    const brief = new Label(this.ui, this.X(941), this.Y(748), '', { size: bf.size, color: 0xa09b8c, z: this.Z(bodyE) }); this.mk(brief);
    const body = new Label(this.ui, this.X(941), this.Y(748), '', { size: bf.size, color: bf.color, maxWidth: 371 * s, z: this.Z(bodyE), lineHeight: 1.3 }); this.mk(body);
    const empty = this.label(d('ItemShop_ItemDescription_Body'), '', { color: 0x7d786a });
    // 购买按钮
    const pbG = 'ItemShop_PurchaseButton'; const pb = this.mkBtn(pbG, '_Default', '_Hover', '_Clicked', '_Disabled', STR.shop_purchase, () => this.buySelected());
    this.detail = { icon: ic, title, cost, gold, brief, body, buy: pb, empty };
    // 出售 / 撤销（第 3 批）：只调 host.sell / host.undo，能不能卖由 host（world）判断
    const sellB = this.sellBtn = this.mkBtn('ItemShop_SellButton', '_ButtonDefault', '_ButtonHover', '_ButtonClicked', '_ButtonDisabled', STR.shop_sell, () => this.sellSelected()); sellB.b.setEnabled(false); sellB.refresh();
    const undoB = this.undoBtn = this.mkBtn('ItemShop_UndoButton', '_ButtonDefault', '_ButtonHover', '_ButtonClicked', '_ButtonDisabled', STR.shop_undo, () => this.undoLast()); undoB.b.setEnabled(false); undoB.refresh();
    // 页脚金币
    this.icon(E['Footer/ItemShop_Footer_GoldIcon']); this.goldLabel = this.label(E['Footer/ItemShop_Footer_GoldText'], '0', { maxWidth: 120 * s });
    // 左侧三个面板（打开态底图 + 固定位置）
    for (const [pn, grp] of [['ItemShop_ConsumablesPanel', 'ItemShop_ConsumablesPanel'], ['ItemShop_BootsPanel', 'ItemShop_BootsPanel'], ['ItemShop_Inventory_Panel', 'ItemShop_Inventory_Panel']] as const) {
      this.icon(E[`${grp}/${pn}_Opened`]);
      const pd = Object.keys(E).find(k => k.startsWith(grp + '/') && /_Default$/.test(k) && /Pin/.test(k)); if (pd) this.icon(E[pd]);
    }
    this.slotIcons = (HUD.InventoryPanelDefinition.slots as string[]).map(k => { const e = E[k]; const fr = el('ItemShop_ItemPageTemplate/ItemShop_ItemPageTemplate_Item_FrameInventory'); this.icon(fr, { dx: e.pos[0] - fr.pos[0] - 0, dy: e.pos[1] - fr.pos[1] - 0 }); const x = new Icon(this.ui, this.R(e), null, ZB + 1.4); this.mk(x); x.setVisible(false); return x; });
    for (let i = 0; i < 7; i++) { const e = E[HUD.InventoryPanelDefinition.slots[i]]; this.hit(e, () => { const id = this.host.ownedIds()[i]; if (id) this.select(id, i); }); }
  }
  private mkBtn(grp: string, d: string, h: string, c: string, dis: string, text: string, onClick: () => void): Btn {
    const region = sub(grp, '_ClickRegion'); const di = this.icon(sub(grp, d)), hi = this.icon(sub(grp, h)), ci = this.icon(sub(grp, c)), xi = this.icon(sub(grp, dis));
    const texts = childKeys(grp).filter(k => E[k].type === 'UiElementTextData').map(k => ({ k, e: E[k] })); const tx = (re: RegExp) => texts.find(t => re.test(t.k))?.e;
    const tD = tx(/_Text$/), tH = tx(/(HoverText|TextHover)$/), tX = tx(/(DisabledText|TextDisabled)$/), tC = tx(/(ClickedText|TextClicked)$/);
    const mkT = (e: any) => (e ? this.label(e, text, { anchor: 'center' }) : null); const lD = mkT(tD), lH = mkT(tH), lX = mkT(tX), lC = mkT(tC);
    const b = this.hit(region, onClick); const o: Btn = { b, refresh: () => {} };
    o.refresh = () => { const vis = this.open, en = b.enabled, hv = b.hover; di?.setVisible(vis && en && !hv); hi?.setVisible(vis && en && hv); ci?.setVisible(false); xi?.setVisible(vis && !en); lD?.setVisible(vis && en && !hv); lH?.setVisible(vis && en && hv); lX?.setVisible(vis && !en); lC?.setVisible(false); };
    b.refresh = o.refresh; o.refresh(); return o;
  }
  private makeInput() {
    if (this.input) return;
    const i = this.input = document.createElement('input'); i.type = 'text'; i.autocomplete = 'off'; i.spellcheck = false; i.setAttribute('aria-hidden', 'true'); i.tabIndex = -1;
    i.style.cssText = 'position:fixed;left:-1000px;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
    document.body.appendChild(i);
    i.addEventListener('input', () => this.setQuery(i.value, false));
    i.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') { if (this.query) this.setQuery(''); else this.focusSearch(false); } else if (e.key === 'Enter') this.focusSearch(false); });
    i.addEventListener('blur', () => { this.searchFocus = false; this.syncSearch(); });
  }
  private focusSearch(on: boolean) { this.searchFocus = on; if (on) this.input.focus(); else this.input.blur(); this.syncSearch(); }
  setQuery(q: string, syncInput = true) {
    this.query = q; if (syncInput && this.input) this.input.value = q; this.scrollRow = 0; this.syncSearch(); this.rebuild();
  }
  private syncSearch() {
    if (!this.searchLabel) return; const show = this.query.length > 0 || this.searchFocus;
    this.searchLabel.set(this.query + (this.searchFocus && ((performance.now() / 500) | 0) % 2 === 0 ? '|' : '')); this.searchLabel.setVisible(show && this.open); this.searchHint.setVisible(!show && this.open); (this as any).clearIc?.setVisible(this.query.length > 0 && this.open);
  }
  private syncTabs() { for (const t of this.tabBtns) { const on = t.id === this.tab; t.sl?.setVisible(on); t.lab.setColor(t.enabled ? (on ? 0xffffff : 0xc8aa6e) : 0x5b5a56); t.b.refresh(); } }
  private syncStat() { for (const b of this.statBtns) b.set(); }

  // ---- 列表 ----
  private rebuild() { this.buildRows(); this.renderList(); }
  private renderList() { this.renderGrid(); this.renderRec(); this.renderQuick(); }
  private renderGrid() {
    for (const n of this.dyn) this.drop(n); this.dyn = []; this.tiles = [];
    if (!this.built || !this.open || this.tab !== 'all') return;
    const top = 343, bot = 888, s = this.s; let y = 350; const x0 = 337; const tmpl = (n: string) => el('ItemShop_ItemPageTemplate/ItemShop_ItemPageTemplate_' + n);
    const hdr = el('ItemShop_TabView_AllItems/ItemShop_AllItems_ViewPane/ItemShop_AllItems_HeaderText');
    const fr = tmpl('Item_Frame'), ic = tmpl('Item_Icon'), hv = tmpl('Item_HoverMajor'), se = tmpl('Item_SelectedMajor'), ct = tmpl('Item_CostText');
    let last = this.scrollRow;
    for (let r = this.scrollRow; r < this.rows.length; r++) {
      const row = this.rows[r]; if (y + row.h > bot + 0.1 && r > this.scrollRow) break; last = r;
      if (row.kind === 'head') { this.label({ ...hdr, pos: [hdr.pos[0], y] }, row.text!, {}, true); y += row.h; continue; }
      row.items!.forEach((it, c) => {
        const cx = x0 + c * 57, cy = y; const cell = { x: this.X(cx), y: this.Y(cy), w: 57 * s, h: 76 * s }; const objs: any[] = [];
        const dx = cx - 337, dy = cy - 381;
        this.icon(fr, { dx, dy }, true);
        const pic = new Icon(this.ui, this.R(ic, dx, dy), null, this.Z(ic)); this.mkD(pic); this.setIcon(pic, it.icon);
        const net = this.netPrice(it); const can = this.host.gold() >= net;
        pic.setDim(false); if (!can) pic.setGray(true);
        const hover = this.icon(hv, { dx, dy }, true)!; hover?.setVisible(false); const sel = this.icon(se, { dx, dy }, true)!; sel?.setVisible(this.selected === it.id);
        const cost = this.label(ct, String(net), { anchor: 'center', dx, dy, color: can ? undefined : 0x8a8574 }, true);
        const btn = this.hit({ pos: [cx, cy], size: [57, 76] }, () => this.clickItem(it), 0, 0, true);
        btn.refresh = () => { hover?.setVisible(this.open && btn.hover && this.selected !== it.id); };
        this.tiles.push({ cell, item: it, hover, sel, cost, btn, objs });
      });
      y += row.h;
    }
    // 滚动条
    const sl = (this as any).sliderE; if (sl && this.rows.length > 1) {
      const total = this.rows.length; const trackH = 536; const th = Math.max(24, Math.min(trackH, trackH * (last - this.scrollRow + 1) / total)); const ty = 352 + (trackH - th) * (this.scrollRow / Math.max(1, total - (last - this.scrollRow + 1)));
      const bar = new Icon(this.ui, { x: this.X(sl.pos[0]), y: this.Y(ty), w: sl.size[0] * s, h: th * s }, texOf(sl), this.Z(sl), { crop: [sl.uv[0] / sl.texRes[0], sl.uv[1] / sl.texRes[1], sl.uv[2] / sl.texRes[0], sl.uv[3] / sl.texRes[1]] }); this.mkD(bar);
    }

  }
  scroll(dy: number) { const n = Math.sign(dy); const max = Math.max(0, this.rows.length - 1); const nx = Math.max(0, Math.min(max, this.scrollRow + n * 2)); if (nx !== this.scrollRow) { this.scrollRow = nx; this.renderList(); } }
  /** 滚轮：指针在详情正文区域内滚正文，在列表内滚列表；返回是否吃掉 */
  wheel(px: number, py: number, dy: number): boolean {
    if (!this.open) return false; const s = this.s; if (this.wheelInto(px, py, dy)) return true;
    if (px >= this.X(925) && px <= this.X(1338) && py >= this.Y(742) && py <= this.Y(943)) { this.bodyScroll = Math.max(0, Math.min(this.bodyMax, this.bodyScroll + Math.sign(dy) * 24 * s)); this.layoutBody(); return true; }
    if (px >= this.X(274) && px <= this.X(923) && py >= this.Y(343) && py <= this.Y(888)) { if (this.tab === 'all') this.scroll(dy); return true; }
    return px >= this.X(261) && px <= this.X(1352) && py >= this.Y(175) && py <= this.Y(959);
  }

  // ---- 选择 / 购买 ----
  select(id: string | null, inv: number | null = null) { this.selected = id; this.selInv = inv; this.bodyScroll = 0; this.intoOpen = false; for (const t of this.tiles) { t.sel.setVisible(t.item.id === id); t.hover.setVisible(false); } this.renderDetail(); this.renderRec(); }
  get selectedId() { return this.selected; }
  private clickItem(it: ShopItem) {
    const now = performance.now(); const dbl = this.lastClick.id === it.id && now - this.lastClick.t < 400; this.lastClick = { id: it.id, t: now };
    this.select(it.id); if (dbl) this.buy(it);
  }
  /** 卖掉选中的背包格 */
  sellSelected() {
    if (this.selInv == null || !this.host.sell) return null;
    const id = this.host.sell(this.selInv); if (!id) return null;
    this.emit('sell', id); this.selInv = null; this.afterTrade(); return id;
  }
  /** 撤销最近一笔买 / 卖 */
  undoLast() {
    const r = this.host.undo?.(); if (!r) return null;
    this.emit('undo', r.id); this.selInv = null; this.afterTrade(); return r;
  }
  private afterTrade() { (this as any).lastOwned = this.host.ownedIds().join(); this.refreshInv(); this.renderList(); this.renderDetail(); this.syncTradeBtns(); }
  private syncTradeBtns() {
    const ids = this.host.ownedIds(); const near = this.host.canShop();
    if (this.selInv != null && !ids[this.selInv]) this.selInv = null;
    if (this.sellBtn) { this.sellBtn.b.setEnabled(this.selInv != null && !!this.host.sell && near); this.sellBtn.refresh(); }
    if (this.undoBtn) { this.undoBtn.b.setEnabled(!!this.host.canUndo?.() && near); this.undoBtn.refresh(); }
  }
  private buySelected() { const it = this.selected ? this.byId.get(this.selected) : null; if (it) this.buy(it); }
  buy(it: ShopItem) {
    const r = this.host.tryBuy(it);
    if (r === 'ok') { this.emit('buy', it.id); this.refreshInv(); this.renderList(); this.renderDetail(); } else if (r === 'gold') this.emit('insufficient', it.id);
    return r;
  }
  private renderDetail() {
    const d = this.detail; if (!d || !this.built) return; const it = this.selected ? this.byId.get(this.selected) : null; const show = this.open;
    d.empty.set(this.tab === 'all' ? '' : ''); d.empty.setVisible(false);
    if (!it) { d.icon.setVisible(false); this.renderTree(); } d.title.setVisible(show && !!it); d.cost.setVisible(show && !!it); d.gold.setVisible(show && !!it); d.body.setVisible(show && !!it); d.brief.setVisible(show && !!it);
    d.buy.b.setEnabled(!!it); d.buy.refresh(); if (!it) return;
    this.setIcon(d.icon, it.icon, show); const t = this.tip(it.id);
    d.title.set(t?.name ?? it.name); d.cost.set(String(this.netPrice(it)));
    d.brief.set(t?.brief ?? ''); d.body.set(t ? t.text : '（提示文本未载入）'); d.body.text.styleRanges = t ? Object.fromEntries(Object.entries(t.ranges).map(([k, c]) => [k, { color: c }])) : null;
    this.ui.sync(d.body.text); d.body.text.sync(() => this.layoutBody()); this.layoutBody();
    this.renderTree();
  }
  private layoutBody() {
    const d = this.detail; if (!d) return; const s = this.s; const top = this.Y(748); const hasBrief = !!d.brief.text.text; const bh = hasBrief ? d.brief.text.fontSize * 1.6 : 0;
    const yB = top - this.bodyScroll, yT = top + bh - this.bodyScroll; d.brief.move(this.X(941), yB); d.body.move(this.X(941), yT);
    const viewTop = this.Y(748), viewBot = this.Y(938);
    // clipRect 是文字局部坐标（原点在文字左上角，向下为负）
    d.body.text.clipRect = [-8, -(viewBot - yT), 380 * s, -(viewTop - yT)]; d.brief.text.clipRect = [-8, -(viewBot - yB), 380 * s, -(viewTop - yB)];
    const tb = d.body.text.textRenderInfo?.blockBounds; this.bodyMax = tb ? Math.max(0, (tb[3] - tb[1]) + bh - (viewBot - viewTop)) : 0;
  }
  refreshInv() {
    const ids = this.host.ownedIds();
    this.slotIcons.forEach((ic, i) => { const it = ids[i] ? this.byId.get(ids[i]) : null; if (it) this.setIcon(ic, it.icon, true); else { (ic as any).itemUrl = ''; ic.setVisible(false); } });
  }

  // ---- 推荐页 / 快速购买面板（第 4 批） ----
  /** 「所有物品」页独有的控件：只在 all 页显示（推荐页不显示筛选行 / 属性筛选） */
  private syncTabView() {
    const show = this.open && this.tab === 'all';
    for (const n of this.allNodes) if (!(n as any).noTex) (n as any).setVisible?.(show);
    if (show) { this.syncStat(); for (const n of this.allNodes) (n as any).refresh?.(); }
  }
  /** 已成型装备数（配方里有部件、且不再合成别的）。定义是我们的，未核实，见 itemShopRec.ts */
  private completedCount(): number {
    const R = this.host.recipes?.() ?? null; if (!R) return 0;
    return this.host.ownedIds().filter(id => { const n = R.node(id); return !!n && n.from.length > 0 && n.into.length === 0; }).length;
  }
  /** 推荐项的显示信息：商店里有的按商店（可买）；商店里没有的（被过滤，例如 3112）按配方数据画灰、不能点 */
  private recInfo(id: string): { name: string; icon: string; price: number; shop: ShopItem | null } | null {
    const sh = this.byId.get(id); if (sh) return { name: sh.name, icon: sh.icon, price: this.netPrice(sh), shop: sh };
    const n = this.host.recipes?.()?.node(id); return n ? { name: n.name, icon: n.icon, price: n.total, shop: null } : null;
  }
  private renderRec() {
    for (const n of this.rec) this.drop(n); this.rec = [];
    this.recState = null; if (!this.built || !this.open || this.tab !== 'rec') return;
    const champ = this.host.champion?.() ?? ''; const r = this.recState = recommend(this.host.mapId(), champ, this.host.ownedIds(), this.completedCount());
    const s = this.s; const save = this.sink; this.sink = this.rec;
    try {
      const hd = (k: string, text: string) => { const e = el(k); if (e) this.label(e, text, { color: undefined }, true); };
      hd('ItemShop_TabView_RecItems/ItemShop_RecItems_SuggestedItems_HeaderText', STR.shop_recitems_suggesteditems_label);
      if (r.cards.length) {
        const slotE = (i: number) => el(`ItemShop_TabView_RecItems/Slots/ItemShop_RecItems_RecItemSlot${i}`); const cd = (n: string) => el(`ItemShop_TabView_RecItems/CardElements/ItemShop_RecItems_${n}`);
        r.cards.forEach((card, i) => {
          const dx = slotE(i).pos[0] - slotE(0).pos[0]; const first = card.items[0]; const info = this.recInfo(first.id); if (!info) return;
          const sel = this.selected === first.id && !!info.shop; const can = !!info.shop && this.host.gold() >= info.price; const mythic = (WI[first.id]?.epicness ?? 0) === 6;
          this.icon(cd('Card_Default'), { dx }, true); if (sel) this.icon(cd(mythic ? 'Card_M_Selected' : 'Card_NM_Selected'), { dx }, true);
          if (card.items.length > 1) { // 起始组合里有两种以上装备：用原版的组合卡版式（当前 ARAM 数据里没有这种，保留给以后）
            this.icon(cd('BundleItem_Frame'), { dx }, true);
            card.items.slice(0, 2).forEach((b, k) => { const bi = this.recInfo(b.id); const pe = cd(k ? 'BundleItem_Secondary_Icon' : 'BundleItem_Primary_Icon'); if (!bi || !pe) return; const pic = new Icon(this.ui, this.R(pe, dx), null, this.Z(pe)); this.mkD(pic); this.setIcon(pic, bi.icon); if (b.n > 1) this.label(cd(k ? 'BundleItem_Secondary_CountText' : 'BundleItem_Primary_CountText'), String(b.n), { anchor: 'center', dx }, true); });
          } else {
            const pe = cd('Item_Icon'); const pic = new Icon(this.ui, this.R(pe, dx), null, this.Z(pe)); this.mkD(pic); this.setIcon(pic, info.icon); if (!can) pic.setGray(true);
            this.icon(cd(mythic ? 'Item_FrameMythic' : 'Item_Frame'), { dx }, true); if (!info.shop) this.icon(cd('Item_Unpurchaseable'), { dx }, true);
          }
          this.label(cd('NameText'), info.name, { anchor: 'center', dx, maxWidth: 170 * s }, true);
          const brief = info.shop ? this.tip(first.id)?.brief : ''; if (brief) this.label(cd('BriefText'), brief, { anchor: 'center', dx, maxWidth: 170 * s }, true);
          this.label(cd(info.shop ? 'CostText' : 'CostTextUnpurchaseable'), String(info.price), { anchor: 'center', dx, color: can || !info.shop ? undefined : 0x8a8574 }, true);
          if (info.shop) this.hit(cd('ClickRegion'), () => this.clickItem(info.shop!), dx, 0, true);
        });
      } else {
        const e = el('ItemShop_TabView_RecItems/CardElements/ItemShop_RecItems_AdviceEmptyText');
        const md = this.host.mapId() === 'map11' ? '峡谷' : '大乱斗';
        const msg = r.why === 'ambiguous' ? `（wad 里该英雄有两条${md}推荐，分不清用哪条：未核实）` : r.why === 'position' ? '（wad 里该英雄只有分路推荐，没有通用的一条：不替玩家挑分路）' : r.why === 'done' ? '（推荐的档都已走完）' : `（wad 里没有该英雄的${md}推荐数据）`;
        if (e) this.label({ ...e, pos: [297, 520], size: [600, 20] }, msg, { color: 0x7d786a }, true);
      }
      if (r.row.length) {
        hd('ItemShop_TabView_RecItems/ItemShop_RecItems_CommonlyBuilt_HeaderText', STR.shop_recitems_commonlybuilt_label);
        const kl = el('ItemShop_TabView_RecItems/ItemShop_RecItems_KeyLine_CommonlyBuilt'); if (kl) this.icon(kl, {}, true);
        const fr = el('ItemShop_ItemPageTemplate/ItemShop_ItemPageTemplate_Item_Frame'); const cost = el('ItemShop_ItemPageTemplate/ItemShop_ItemPageTemplate_Item_CostText');
        r.row.forEach((id, i) => {
          const e = el(`ItemShop_TabView_RecItems/Slots/ItemShop_RecItems_CommonlyBuilt_Slot${i}`); const info = this.recInfo(id); if (!e || !info) return;
          const can = !!info.shop && this.host.gold() >= info.price; const k = e.size[0] / 40;
          const pic = new Icon(this.ui, this.R(e), null, ZB + 1.4); this.mkD(pic); this.setIcon(pic, info.icon); if (!can) pic.setGray(true);
          if (fr?.uv) { const f = new Icon(this.ui, { x: this.X(e.pos[0] - 2 * k), y: this.Y(e.pos[1] - 2 * k), w: 44 * k * s, h: 44 * k * s }, texOf(fr), this.Z(fr), { crop: [fr.uv[0] / fr.texRes[0], fr.uv[1] / fr.texRes[1], fr.uv[2] / fr.texRes[0], fr.uv[3] / fr.texRes[1]] }); this.mkD(f); }
          if (cost) this.label({ ...cost, pos: [e.pos[0] + e.size[0] / 2 - cost.size[0] / 2, e.pos[1] + e.size[1] + 4] }, String(info.price), { anchor: 'center', color: can || !info.shop ? undefined : 0x8a8574 }, true);
          if (info.shop) this.hit(e, () => this.clickItem(info.shop!), 0, 0, true);
        });
      }
    } finally { this.sink = save; }
  }
  /** 左侧两个快速购买面板：当前地图模式（Map12 ARAM / Map11 CLASSIC）的 ConsumablesQuickBuyData / BootsQuickBuyData（wad 读数）。商店里没有的（2141 帽子饮品）画灰、不能点 */
  private renderQuick() {
    for (const n of this.qb) this.drop(n); this.qb = [];
    if (!this.built || !this.open) return; const q = quickBuy(this.host.mapId()); if (!q) return;
    const save = this.sink; this.sink = this.qb;
    try {
      const fr = el('ItemShop_ItemPageTemplate/ItemShop_ItemPageTemplate_Item_Frame');
      const put = (slotKey: string, id: string) => {
        const e = E[slotKey]; const info = this.recInfo(id); if (!e || !info) return;
        const can = !!info.shop && this.host.gold() >= info.price;
        if (fr) this.icon(fr, { dx: e.pos[0] - fr.pos[0], dy: e.pos[1] - fr.pos[1] }, true);
        const pic = new Icon(this.ui, this.R(e), null, ZB + 1.4); this.mkD(pic); this.setIcon(pic, info.icon); if (!can) pic.setGray(true);
        if (info.shop) this.hit(e, () => this.clickItem(info.shop!), 0, 0, true);
      };
      (HUD.ConsumablesPanelDefinition.slots as string[]).slice().sort((a, b) => Number(a.match(/Slot(\d+)/)![1]) - Number(b.match(/Slot(\d+)/)![1])).forEach((k, i) => { if (q.consumables[i]) put(k, q.consumables[i]); });
      (HUD.BootsPanelDefinition.slots as string[]).slice().sort((a, b) => Number(a.match(/Slot(\d+)/)![1]) - Number(b.match(/Slot(\d+)/)![1])).forEach((k, i) => { if (q.boots[i]) put(k, q.boots[i]); });
    } finally { this.sink = save; }
  }

  // ---- 合成树 / 可合成为（第 2 批） ----
  /** 商店里同名的那件（树里的部件编号可能不在商店，例如 1036 长剑在商店里是同名的另一个编号） */
  private shopByName(name: string) { return this.items.find(i => i.name === name) ?? null; }
  private renderTree() {
    for (const n of this.tr) this.drop(n); this.tr = []; this.treeCells = [];
    const R = this.host.recipes?.() ?? null; const it = this.selected ? this.byId.get(this.selected) ?? null : null;
    if (!this.built || !this.open || !R || !it) { this.intoOpen = false; return; }
    this.sink = this.tr;
    try { this.drawTree(it, R); this.drawInto(it, R); } finally { this.sink = null; }
  }
  private drawTree(it: ShopItem, R: RecipeBook) {
    const root = R.tree(it.id); if (!root || !root.children.length) return; const plan = this.host.plan?.(it) ?? null;
    const reg = el('ItemShop_ItemDetails/ItemShop_BuildTreeDisplayRegion'); const [rx, ry] = reg.pos as number[]; const [rw, rh] = reg.size as number[];
    // 版面（间距是自己定的，原版的建造树排版算法在客户端代码里，不在 wad：非 wad 读数）
    const width = (n: TreeNode): number => (n.children.length ? Math.max(1, n.children.reduce((a, c) => a + width(c), 0)) : 1);
    const depth = (n: TreeNode): number => 1 + (n.children.length ? Math.max(...n.children.map(depth)) : 0);
    const units = width(root); const levels = depth(root); const pitchX = Math.min(57, rw / units); const pitchY = levels > 1 ? Math.min(100, (rh - 76) / (levels - 1)) : 0;
    const fr = el('ItemShop_ItemPageTemplate/ItemShop_ItemPageTemplate_Item_Frame'), ic = el('ItemShop_ItemPageTemplate/ItemShop_ItemPageTemplate_Item_Icon'), fh = el('ItemShop_ItemPageTemplate/ItemShop_ItemPageTemplate_Item_FrameHover');
    const ct = el('ItemShop_ItemPageTemplate/ItemShop_ItemPageTemplate_Item_CostText'), pu = el('ItemShop_ItemPageTemplate/ItemShop_ItemPageTemplate_Item_Purchased');
    const lv = el('ItemShop_ItemDetails/ItemShop_BuildTreeLine_Vertical');
    const line = (x: number, y: number, w: number, h: number) => { const c = lv.uv, t = lv.texRes; const i = new Icon(this.ui, { x: this.X(x), y: this.Y(y), w: w * this.s, h: h * this.s }, texOf(lv), this.Z(lv), { crop: [c[0] / t[0], c[1] / t[1], c[2] / t[0], c[3] / t[1]] }); this.mkD(i); };
    const cx0 = rx + rw / 2; const cellTop = (lvl: number) => ry + lvl * pitchY;
    const costOf = (n: TreeNode): number => { if (plan?.owned.has(n.path)) return 0; const rn = R.node(n.id)!; return n.children.length ? rn.base + n.children.reduce((a, c) => a + costOf(c), 0) : rn.total; };
    const place = (n: TreeNode, left: number, lvl: number, dim: boolean): number => { // 返回该节点中心 x
      const w = width(n); const cx = left + (w * pitchX) / 2; let cl = left; const kids: number[] = [];
      const owned = !!plan?.owned.has(n.path); const y0 = cellTop(lvl);
      for (const c of n.children) { kids.push(place(c, cl, lvl + 1, dim || owned)); cl += width(c) * pitchX; }
      const cellX = cx - 28.5; const dx = cellX - 337, dy = y0 - 381; // 模板 cell 原点 (337,381)，框在 cell 内 +6
      this.icon(fr, { dx, dy }, true); const pic = new Icon(this.ui, this.R(ic, dx, dy), null, this.Z(ic)); this.mkD(pic); const rn = R.node(n.id)!; this.setIcon(pic, rn.icon); if (dim) pic.setGray(true);
      const hv = this.icon(fh, { dx, dy }, true); hv?.setVisible(false);
      if (owned) this.icon(pu, { dx, dy }, true);
      const price = lvl === 0 ? plan?.cost ?? n.total : costOf(n); this.treeCells.push({ path: n.path, id: n.id, name: n.name, x: this.X(cellX), y: this.Y(y0), w: 57 * this.s, h: 76 * this.s, owned, cost: price });
      if (!owned && !dim) this.label(ct, String(price), { anchor: 'center', dx, dy }, true);
      const target = lvl > 0 ? this.shopByName(n.name) : null;
      const b = this.hit({ pos: [cellX, y0], size: [57, 76] }, () => { if (target) this.select(target.id); }, 0, 0, true); b.refresh = () => hv?.setVisible(this.open && b.hover && !!target);
      if (n.children.length) { // 连线：父亲下方一根竖线，横线跨过所有孩子，每个孩子上方一根竖线
        const yb = y0 + 70, yt = cellTop(lvl + 1) + 6, ym = (yb + yt) / 2;
        line(cx - 1, yb, 2, ym - yb); line(Math.min(...kids) - 1, ym - 1, Math.max(...kids) - Math.min(...kids) + 2, 2); for (const k of kids) line(k - 1, ym, 2, yt - ym);
      }
      return cx;
    };
    place(root, cx0 - (units * pitchX) / 2, 0, false);
  }
  /** 「可合成为」：最多 7 格；超过 7 个时第 7 格换成「+N件更多装备」，点开下拉列表 */
  private drawInto(it: ShopItem, R: RecipeBook) {
    const names = new Set(this.items.map(i => i.name)); const l = R.intoOf(it.id, n => names.has(n.name)).map(n => this.shopByName(n.name)!).filter(Boolean);
    this.label(el('BuildsInto/ItemShop_BuildsInto_Label'), STR.shop_buildsinto_label, {}, true);
    const es = Object.keys(E).filter(k => k.startsWith('BuildsInto/ItemShop_BuildsInto_EmptyStates/')); const slotE = (i: number) => E[`BuildsInto/ItemShop_BuildsInto_Slot${i + 1}`];
    const fr = el('BuildsInto/ItemShop_BuildsInto_Droplist/ItemShop_BuildsIntoDroplistItem_Frame'), fh = el('BuildsInto/ItemShop_BuildsInto_Droplist/ItemShop_BuildsIntoDroplistItem_FrameHover');
    const over = l.length > 7; const shown = over ? l.slice(0, 6) : l;
    for (let i = 0; i < 7; i++) {
      const e = slotE(i); if (i < shown.length) {
        const sh = shown[i]; this.icon(fr, { dx: e.pos[0] - 2 - fr.pos[0], dy: e.pos[1] - 2 - fr.pos[1] }, true);
        const pic = new Icon(this.ui, this.R(e), null, this.Z({ layer: 105 })); this.mkD(pic); this.setIcon(pic, sh.icon); // Slot 在 wad 里没写 layer，用下拉列表图标的 105
        const hv = this.icon(fh, { dx: e.pos[0] - fh.pos[0], dy: e.pos[1] - fh.pos[1] }, true); hv?.setVisible(false);
        const b = this.hit(e, () => this.select(sh.id), 0, 0, true); b.refresh = () => hv?.setVisible(this.open && b.hover);
      } else if (!(over && i === 6)) { const k = es.find(k => k.endsWith('EmptyState' + (i + 1))); if (k) this.icon(E[k], {}, true); }
    }
    if (!over) { this.intoOpen = false; return; }
    const g = 'BuildsInto/ItemShop_BuildsInto_OverflowButton/ItemShop_BuildsInto_Overflow_'; const d0 = this.icon(E[g + 'Default'], {}, true), h0 = this.icon(E[g + 'Hover'], {}, true); h0?.setVisible(false);
    const txt = (STR.itemshop_more_text ?? '+@NUM_ITEMS@件更多装备').replace('@NUM_ITEMS@', String(l.length - 6)); const lt = this.label(E[g + 'Text'], txt, { anchor: 'center', maxWidth: 40 * this.s, size: this.fontOf(E[g + 'Text'].font).size * 0.62 }, true);
    const ob = this.hit(E[g + 'Region'], () => { this.intoOpen = !this.intoOpen; this.intoScroll = 0; this.renderTree(); }, 0, 0, true); ob.refresh = () => { h0?.setVisible(this.open && ob.hover); d0?.setVisible(this.open && !ob.hover); }; void lt;
    if (!this.intoOpen) return;
    const rest = l.slice(6); const rows = Math.min(5, rest.length); const bx = 1023, by = 278, bw = 313, bh = 43 + rows * 60 - 0; // 下拉背板在 wad 里没有贴图，用半透明深色板代替（尺寸 313×103 是单行的，多行按行高 60 累加：非 wad 读数）
    const pan = new Panel(this.ui, { x: this.X(bx), y: this.Y(by), w: bw * this.s, h: bh * this.s }, { radius: 4, top: 0x0b1118, bottom: 0x070b10, border: 0x6b5a33, borderW: 1, alpha: 0.97, z: this.Z({ layer: 90 }) }); this.mkD(pan);
    const rowE = (n: string) => E['BuildsInto/ItemShop_BuildsInto_Droplist/ItemShop_BuildsIntoDroplist' + n] ?? E['BuildsInto/ItemShop_BuildsInto_Droplist/ItemShop_BuildsIntoDroplistItem_' + n];
    const hov = rowE('Item_Hover'), nm = rowE('Item_NameText'), pc = rowE('Item_Purchased'), ico = rowE('Item_Icon');
    const owned = new Set(this.host.ownedIds());
    rest.slice(this.intoScroll, this.intoScroll + 5).forEach((sh, k) => {
      const dy = k * 60;
      this.icon(fr, { dx: 0, dy }, true); const pic = new Icon(this.ui, this.R(ico, 0, dy), null, this.Z(ico)); this.mkD(pic); this.setIcon(pic, sh.icon);
      const hh = this.icon(hov, { dy }, true); hh?.setVisible(false);
      this.label(nm, sh.name, { dy, maxWidth: 192 * this.s }, true);
      if (owned.has(sh.id)) this.icon(pc, { dx: 0, dy }, true);
      const b = this.hit({ pos: [1037, 300 + dy], size: [285, 60] }, () => { this.intoOpen = false; this.select(sh.id); }, 0, 0, true); b.refresh = () => hh?.setVisible(this.open && b.hover);
    });
  }
  /** 下拉列表的滚轮；返回是否吃掉 */
  private wheelInto(px: number, py: number, dy: number): boolean {
    if (!this.intoOpen || px < this.X(1023) || px > this.X(1336) || py < this.Y(278) || py > this.Y(640)) return false;
    const R = this.host.recipes?.(); const it = this.selected ? this.byId.get(this.selected) : null; if (!R || !it) return true;
    const n = R.intoOf(it.id, x => this.items.some(i => i.name === x.name)).length - 6; const mx = Math.max(0, n - 5); const nx = Math.max(0, Math.min(mx, this.intoScroll + Math.sign(dy)));
    if (nx !== this.intoScroll) { this.intoScroll = nx; this.renderTree(); } return true;
  }
  /** 状态快照用：当前选中件的合成信息（自检 / 录屏） */
  treeInfo() { const R = this.host.recipes?.(); const it = this.selected ? this.byId.get(this.selected) : null; if (!R || !it) return null; const t = R.tree(it.id); const names = new Set(this.items.map(i => i.name)); const into = R.intoOf(it.id, n => names.has(n.name)); return { id: it.id, net: this.netPrice(it), tree: t, into: into.map(n => n.id), intoOpen: this.intoOpen }; }
  /** 合成树各格的屏幕位置（自检 / 录屏用） */
  treeTiles() { return this.treeCells.slice(); }
  toggleInto(on?: boolean) { this.intoOpen = on ?? !this.intoOpen; this.intoScroll = 0; this.renderTree(); }

  // ---- 开关 / 帧更新 ----
  /** r3 alloc_p3（gameApp.resize 分发）：宽高没变跳过；商店关着只记下尺寸，打开时再重建（以前每次 resize 都整店重建，关着也建，约占每次 HUD 重建图标的 2/3） */
  resize(w: number, h: number) {
    if (!this.built) return; // 还没建过：首次由 buildShopItems 在资源加载后建
    if (w === this.W && h === this.H && !this.stale) return;
    if (!this.open) { this.stale = { w, h }; return; }
    this.build(w, h);
  }
  private stale: { w: number; h: number } | null = null;
  setOpen(on: boolean) {
    if (this.open === on) return; this.open = on; if (!this.built) return;
    if (on && this.stale) { const st = this.stale; this.build(st.w, st.h); } else this.setVisible(on); // build 末尾按 open 设可见并重绘列表（同 setVisible(true)）
    if (!on) { this.focusSearch(false); this.input?.blur(); }
    this.emit(on ? 'open' : 'close', this.selected);
  }
  toggle() { this.setOpen(!this.open); }
  update() {
    if (!this.open) return; const g = Math.floor(this.host.gold());
    if (g !== this.goldDemo) { this.goldDemo = g; if (this.tab === 'rec') this.renderRec(); this.goldLabel.set(String(g)); for (const t of this.tiles) { const can = g >= this.netPrice(t.item); t.cost.setColor(can ? this.fontOf(el('ItemShop_ItemPageTemplate/ItemShop_ItemPageTemplate_Item_CostText').font).color : 0x8a8574); } }
    if (this.searchFocus) this.syncSearch();
    this.syncTradeBtns();
    if (this.detail && this.selected) { const it = this.byId.get(this.selected); this.detail.buy.b.setEnabled(!!it && this.host.canShop()); this.detail.buy.refresh(); }
    const ids = this.host.ownedIds(); if (ids.join() !== (this as any).lastOwned) { (this as any).lastOwned = ids.join(); this.refreshInv(); this.renderList(); this.renderDetail(); }
  }
  /** 状态快照（自检 / 录屏用） */
  state() { return { open: this.open, tab: this.tab, rec: this.recState ? { stage: this.recState.stage, why: this.recState.why ?? null, cards: this.recState.cards.map(c => c.items.map(i => `${i.id}x${i.n}`).join('+')), row: this.recState.row } : null, selected: this.selected, selInv: this.selInv, sellEnabled: !!this.sellBtn?.b.enabled, undoEnabled: !!this.undoBtn?.b.enabled, query: this.query, statFilter: this.statFilter, invert: this.invert, rows: this.rows.length, tiles: this.tiles.length, shown: this.filtered().length, scrollRow: this.scrollRow }; }
  setTab(t: 'rec' | 'all' | 'sets') { if (this.tab === t) return; this.tab = t; this.syncTabs(); this.syncTabView(); this.renderList(); }
  setStatFilter(k: string) { this.statFilter = k; this.scrollRow = 0; this.syncStat(); this.rebuild(); }
  tileAt(id: string) { return this.tiles.find(t => t.item.id === id)?.cell ?? null; }
  /** 详情栏当前位置（自检用） */
  detailBounds() { const s = this.s; return { x: this.X(925), y: this.Y(742), w: 413 * s, h: 201 * s }; }
}
interface Btn { b: Button; refresh(): void; id?: string; ic?: any; sl?: any; lab?: any; enabled?: boolean }
