import type { ShopItem } from '../../game/sim/shop';
import type { BuyResult } from '../itemShop';
import { recommend } from '../itemShopRec';
import { touchShop, touchBuy, touchSell, touchUndo, type TouchCmdHost } from './touchCommands';
import { RiftShop } from './riftShop';

/**
 * 手机版 M2：商店（只在触屏设备上建；DOM 自己画，图标复用包里已有的 Data Dragon 装备图）。
 * 电脑版商店（src/ui/itemShop.ts，原版版面）按屏幕高度 / 1200 缩放，手机横屏只有 ~0.33 倍，格子 19 px 点不中，所以手机上换成这一版：
 *   顶栏：金币、撤销、关闭（×）；左：分类（推荐 / 全部 / 攻击 / 法术 / 防御 / 鞋子 / 消耗）；中：装备格子（44 px 图标，手指上下拖动滚动）；
 *   右：选中装备的价格（差价，同电脑版 plan）/ 属性 / 合成部件 + 「购买」；下面背包 6 格，点一格再点「出售」。
 * 买 / 卖 / 撤销都走 touchCommands → 电脑版同一个 ItemShopHost（判断都在 world 里），界面自己不判断能不能买。
 * 分类按 Data Dragon tags 分（推断，原版手游分类没有数据）；推荐页取法同电脑版（itemShopRec.recommend）。
 */
export interface MobileShopHost extends TouchCmdHost { shopOpen(): boolean; phase(): string }
const TABS: [string, string, string[]][] = [
  ['rec', '推荐', []], ['all', '全部', []],
  ['atk', '攻击', ['Damage', 'CriticalStrike', 'AttackSpeed', 'LifeSteal', 'ArmorPenetration', 'OnHit']],
  ['mag', '法术', ['SpellDamage', 'Mana', 'ManaRegen', 'MagicPenetration', 'CooldownReduction', 'AbilityHaste']],
  ['def', '防御', ['Health', 'Armor', 'SpellBlock', 'HealthRegen']],
  ['boot', '鞋子', ['Boots']], ['cons', '消耗', ['Consumable', 'Trinket', 'Vision']],
];
export const STAT: [keyof ShopItem['stats'], string, number, string][] = [['ad', '攻击力', 1, ''], ['ap', '法术强度', 1, ''], ['hp', '生命值', 1, ''], ['mp', '法力值', 1, ''], ['armor', '护甲', 1, ''], ['mr', '魔抗', 1, ''], ['as', '攻击速度', 100, '%'], ['crit', '暴击几率', 100, '%'], ['lifesteal', '生命偷取', 100, '%'], ['ms', '移动速度', 1, ''], ['msPct', '移动速度', 100, '%'], ['hpRegen', '生命回复', 1, '']];
const WHY: Record<string, string> = { far: '只能在泉水附近或阵亡时购买', full: '装备栏已满', gold: '金币不足', limit: '已达持有上限（同类药水只能带一种 / 已装备该饰品）', level: '等级不够（需要 9 级）' };
const el = (tag: string, cls: string, parent: HTMLElement, html = '') => { const e = document.createElement(tag); e.className = cls; if (html) e.innerHTML = html; parent.appendChild(e); return e; };

export class MobileShop {
  root: HTMLElement; private grid: HTMLElement; private list: HTMLElement; private bar: HTMLElement; private dt: HTMLElement; private tabs: HTMLElement; private goldV: HTMLElement; private msgE: HTMLElement; private undoB: HTMLElement;
  tab = 'rec'; sel: string | null = null; selInv: number | null = null; scroll = 0; private maxScroll = 0; private key = ''; private open = false; private msgUntil = 0;
  /** 自测：最近的动作 */
  log: string[] = [];
  private drag: { id: number; y0: number; s0: number; moved: boolean; t: HTMLElement | null; inList: boolean } | null = null;
  constructor(private h: MobileShopHost) {
    const r = this.root = el('div', '', document.body); r.id = 'mh-shop';
    const hd = el('div', 'hd', r); el('h2', '', hd, '商店'); const g = el('div', 'gold', hd, '<span class="coin"></span><span class="v">0</span>'); this.goldV = g.querySelector('.v') as HTMLElement;
    this.msgE = el('div', 'msg', hd); this.undoB = el('div', 'bt', hd, '撤销'); this.undoB.dataset.act = 'undo'; const x = el('div', 'bt x', hd, '×'); x.dataset.act = 'close';
    const bd = el('div', 'bd', r); this.tabs = el('div', 'tabs', bd);
    for (const [k, n] of TABS) { const t = el('div', 'tab', this.tabs, n); t.dataset.act = 'tab:' + k; }
    this.list = el('div', 'list', bd); this.grid = el('div', 'grid', this.list); this.bar = el('div', 'bar', this.list); this.dt = el('div', 'dt', bd);
    r.addEventListener('pointerdown', e => { e.preventDefault(); if (this.drag) return; try { r.setPointerCapture(e.pointerId); } catch { /* 合成事件 */ } const tg = e.target as HTMLElement; this.drag = { id: e.pointerId, y0: e.clientY, s0: this.scroll, moved: false, t: tg.closest('[data-act]') as HTMLElement | null, inList: this.list.contains(tg) }; });
    r.addEventListener('pointermove', e => { const d = this.drag; if (!d || d.id !== e.pointerId) return; const dy = e.clientY - d.y0; if (Math.abs(dy) > 8) d.moved = true; if (d.moved && d.inList) this.setScroll(d.s0 - dy); });
    const up = (e: PointerEvent, cancel: boolean) => { const d = this.drag; if (!d || d.id !== e.pointerId) return; this.drag = null; if (cancel || d.moved || !d.t) return; const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-act]'); if (hit === d.t) this.act(d.t.dataset.act!); };
    r.addEventListener('pointerup', e => up(e, false)); r.addEventListener('pointercancel', e => up(e, true));
    const tick = () => { this.update(); requestAnimationFrame(tick); }; requestAnimationFrame(tick);
  }
  private setScroll(v: number) { this.scroll = Math.max(0, Math.min(this.maxScroll, v)); this.grid.style.transform = `translateY(${-this.scroll}px)`; this.syncBar(); }
  private syncBar() { const H = this.list.clientHeight, T = this.grid.scrollHeight; this.maxScroll = Math.max(0, T - H); if (this.maxScroll <= 0) { this.bar.style.display = 'none'; return; } const bh = Math.max(24, H * H / T); Object.assign(this.bar.style, { display: 'block', height: `${bh}px`, top: `${(H - bh) * this.scroll / this.maxScroll}px` }); }
  private msg(s: string) { this.msgE.textContent = s; this.msgUntil = performance.now() + 2500; }
  private note(s: string) { this.log.push(s); if (this.log.length > 100) this.log.shift(); }
  private item(id: string) { return this.h.shop.shop().find(i => i.id === id) ?? null; }
  private price(it: ShopItem) { return this.h.shop.plan?.(it)?.cost ?? it.price; }
  /** 点按动作（自测也直接调这个名字对应的按钮） */
  act(a: string) {
    const [k, v] = a.split(':');
    if (k === 'close') { touchShop(this.h); this.note('关闭'); return; }
    if (k === 'tab') { this.tab = v; this.setScroll(0); this.key = ''; return; }
    if (k === 'item' || k === 'part') { this.sel = v; this.selInv = null; this.key = ''; return; }
    if (k === 'inv') { const i = Number(v); this.selInv = this.selInv === i ? null : i; const id = this.h.shop.ownedIds()[i]; if (id && this.selInv !== null) this.sel = id; this.key = ''; return; }
    if (k === 'buy') { const it = this.sel ? this.item(this.sel) : null; if (!it) return; const r: BuyResult = touchBuy(this.h, it); this.note(`购买 ${it.id} → ${r}`); this.msg(r === 'ok' ? `已购买 ${it.name}` : WHY[r] ?? r); this.key = ''; return; }
    if (k === 'sell') { if (this.selInv === null) return; const id = touchSell(this.h, this.selInv); this.note(`出售 ${this.selInv} → ${id}`); this.msg(id ? `已出售 ${this.item(id)?.name ?? id}` : '只能在泉水附近或阵亡时出售'); this.selInv = null; this.key = ''; return; }
    if (k === 'undo') { const r = touchUndo(this.h); this.note(`撤销 → ${r ? r.kind + ':' + r.id : null}`); if (r) this.msg(`已撤销${r.kind === 'buy' ? '购买' : '出售'}`); this.key = ''; return; }
  }
  private ids(): { title: string; ids: string[] }[] {
    const S = this.h.shop, items = S.shop();
    if (this.tab === 'rec') {
      const R = S.recipes?.() ?? null; const done = R ? S.ownedIds().filter(id => { const n = R.node(id); return !!n && n.from.length > 0 && n.into.length === 0; }).length : 0;
      const r = recommend(S.mapId(), S.champion?.() ?? '', S.ownedIds(), done); const has = (id: string) => items.some(i => i.id === id);
      const out = [{ title: r.stage === 'start' ? '起始装备' : '推荐', ids: [...new Set(r.cards.flatMap(c => c.items.map(i => i.id)))].filter(has) }, { title: '常规配装', ids: r.row.filter(has) }].filter(s => s.ids.length);
      return out.length ? out : [{ title: '这个英雄没有推荐数据，请看「全部」', ids: [] }];
    }
    const tags = TABS.find(t => t[0] === this.tab)?.[2] ?? [];
    const pick = items.filter(i => !tags.length || i.tags.some(t => tags.includes(t))).sort((a, b) => a.price - b.price);
    const by = (d: (n: number) => boolean) => pick.filter(i => d(i.depth ?? 1)).map(i => i.id);
    return [{ title: '基础', ids: by(n => n <= 1) }, { title: '进阶', ids: by(n => n === 2) }, { title: '成装', ids: by(n => n >= 3) }].filter(s => s.ids.length);
  }
  private render() {
    const S = this.h.shop, gold = Math.floor(S.gold()), owned = S.ownedIds(); const own = new Set(owned);
    this.goldV.textContent = String(gold);
    this.tabs.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', (t as HTMLElement).dataset.act === 'tab:' + this.tab));
    const secs = this.ids(); if (!this.sel) this.sel = secs.find(s => s.ids.length)?.ids[0] ?? null;
    this.grid.innerHTML = secs.map(s => `<div class="sec">${s.title}</div>` + s.ids.map(id => { const it = this.item(id)!; const p = this.price(it); return `<div class="tile${id === this.sel ? ' sel' : ''}${own.has(id) ? ' own' : ''}${gold < p ? ' poor' : ''}" data-act="item:${id}"><div class="ic" style="background-image:url('${it.icon}')"></div><div class="pr">${p}</div></div>`; }).join('')).join('');
    this.undoB.classList.toggle('dis', !(S.canUndo?.() ?? false));
    const it = this.sel ? this.item(this.sel) : null; const can = S.canShop();
    let html = '';
    if (it) {
      const p = this.price(it); const st = STAT.filter(([k]) => it.stats[k]).map(([k, n, m, u]) => `+${Math.round(it.stats[k] * m * 10) / 10}${u} ${n}`).join('\n');
      const R = S.recipes?.() ?? null; const node = R?.node(it.id); const plan = S.plan?.(it); const used = new Set(plan?.consumed ?? []);
      const parts = (node?.from ?? []).map(f => { const pi = this.item(f) ?? null; const icon = pi?.icon ?? R?.node(f)?.icon ?? ''; return `<i class="${used.has(f) ? 'own' : ''}" style="background-image:url('${icon}')" ${pi ? `data-act="part:${f}"` : ''}></i>`; }).join('');
      html += `<div class="top"><div class="ic" style="background-image:url('${it.icon}')"></div><div><div class="nm">${it.name}</div><div class="pr">${p}${p !== it.price ? `（总价 ${it.price}）` : ''}</div></div></div>`;
      html += `<div class="st">${st || '（没有基础属性）'}</div>${parts ? `<div class="parts">${parts}</div>` : ''}`;
      html += `<div class="bt buy${!can || gold < p ? ' dis' : ''}" data-act="buy">购买 ${p}</div>`;
    } else html += '<div class="st">选一件装备</div>';
    html += `<div class="inv">${[0, 1, 2, 3, 4, 5].map(i => { const id = owned[i]; const ic = id ? this.item(id)?.icon ?? '' : ''; return `<div class="sl${this.selInv === i ? ' sel' : ''}" ${id ? `data-act="inv:${i}"` : ''} style="background-image:${ic ? `url('${ic}')` : 'none'}"></div>`; }).join('')}</div>`;
    html += `<div class="row"><div class="bt${this.selInv === null || !can ? ' dis' : ''}" data-act="sell" style="flex:1">出售</div></div>`;
    if (!can) html += '<div class="st" style="flex:none;color:#ffd36b">只能在泉水附近或阵亡时购买 / 出售</div>';
    this.dt.innerHTML = html;
    requestAnimationFrame(() => this.setScroll(this.scroll));
  }
  /** T-33 P-B1：峡谷用录屏版面（riftShop.ts），#mh-shop 保持隐藏；大乱斗不经过这里 */
  rift: RiftShop | null = null;
  update() {
    if (this.h.shop.mapId() === 'map11') { (this.rift ??= new RiftShop(this.h)).update(); return; }
    const on = this.h.phase() === 'game' && this.h.shopOpen();
    if (on !== this.open) { this.open = on; this.root.classList.toggle('on', on); this.h.shopSfx(on ? 'open' : 'close'); this.key = ''; if (!on) { this.drag = null; this.selInv = null; } }
    if (!on) return;
    if (this.msgUntil && performance.now() > this.msgUntil) { this.msgUntil = 0; this.msgE.textContent = ''; }
    const S = this.h.shop; const k = `${this.tab}|${Math.floor(S.gold())}|${S.ownedIds().join(',')}|${this.sel}|${this.selInv}|${S.canShop()}|${S.canUndo?.() ?? false}`;
    if (k !== this.key) { this.key = k; this.render(); }
  }
  /** 自测：格子 / 按钮的屏幕坐标 */
  pos(act: string) { const e = this.root.querySelector(`[data-act="${act}"]`) as HTMLElement | null; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, vis: r.bottom > 0 && r.top < innerHeight }; }
}
