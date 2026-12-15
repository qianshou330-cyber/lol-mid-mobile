/**
 * 客户端商城页（英雄标签）和到账提示。素材来自 CDragon 原版切图（.gap_assets/public/riot/frontend/）。
 * 按钮写「解锁」，不写「购买」。没有充值或 RP 入口。
 */
import { UiLayer, Screen, Panel, Label, Button, Icon, FONT_TITLE, GOLD, GOLD_DIM, TEXT, TEXT_DIM } from '../ui/ui';
import { audio } from '../audio/audio';
import storeCfg from '../../config/store.json';
import { hasActiveWallet, owned, unlock, peek, weeklyFree, allChampIds, type GrantSummary, type SkinShard } from './wallet';
import { listedSkinRows, skinName, upgradeCost, ownsSkin } from './wallet';
import { skinArt } from './collection';

const F = '/riot/frontend/';
export const STORE_TEX = {
  bg: F + 'store/background.png',
  card: F + 'store/bg-product-card.png',
  modal: F + 'store/bg-modal.jpg',
  close: F + 'store/close.png',
  be: F + 'currency/icon-be-150.png',
  beSmall: F + 'collection/icon-blue-essence.png',
  lock: F + 'collection/icon-lock.png',
  toast: F + 'toast/toast-blue-essence.png',
  toastSfx: F + 'toast/sfx-eog-ui-exp-burst.ogg',
  colBg: F + 'collection/background.jpg',
  oe: F + 'currency/orange-essence-icon.png',
  hextech: F + 'store/hextechmagicbg.png',
};

type ChampRow = { id: string; nameZh: string; be: number };

const CHAMPS: ChampRow[] = (storeCfg as { champions: ChampRow[] }).champions;

export function champIcon(id: string) { return `${F}champ/${id}/icon.png`; }

export function preloadStore(ui: UiLayer) {
  for (const u of Object.values(STORE_TEX)) {
    if (u.endsWith('.png') || u.endsWith('.jpg')) ui.tex(u, () => {});
  }
}

export type StoreFilter = 'all' | 'owned' | 'unowned';

export interface StoreApi {
  refresh(): void;
  setFilter(f: StoreFilter): void;
  openConfirm(id: string): void;
  dismissConfirm(): void;
  filter: StoreFilter;
}

function beLabel(n: number) { return n.toLocaleString('zh-CN'); }

/** 商城英雄页。皮肤标签本批只留位。 */
export function buildStore(ui: UiLayer, screen: Screen, opts: {
  w: number; h: number;
  playable: string[];
  onBack: () => void;
  /** 手机横屏铺满布局（1:1 安全区），桌面不传 */
  mobile?: boolean;
}): StoreApi {
  const { w, h } = opts;
  const mobile = !!opts.mobile;
  let filter: StoreFilter = 'all';
  let confirm: string | null = null;
  let page = 0;
  let tab: 'hero' | 'skin' = 'hero';
  const api: StoreApi = {
    filter,
    refresh() {},
    setFilter(f) { filter = f; api.filter = f; page = 0; api.refresh(); },
    openConfirm(id) { confirm = id; api.refresh(); },
    dismissConfirm() { confirm = null; api.refresh(); },
  };


  const paintMobile = () => {
    const fr = ui.fullRect();
    new Icon(ui, fr, STORE_TEX.bg, -10, { fit: 'cover' });
    new Panel(ui, fr, { radius: 0, top: 0x010a13, bottom: 0x010a13, border: 0, borderW: 0, alpha: 0.35, z: -9 });
    const headH = 44, footH = 48;
    new Panel(ui, { x: 0, y: 0, w, h: headH }, { radius: 0, top: 0x0a1428, bottom: 0x010a13, border: GOLD_DIM, borderW: 0, alpha: 0.92, z: 0 });
    new Label(ui, 10, 12, '商城', { font: FONT_TITLE, size: 18, color: GOLD, z: 3 });
    const heroBtn = new Button(ui, { x: 68, y: 0, w: 64, h: 44 }, '英雄', () => { tab = 'hero'; page = 0; confirm = null; rebuild(); }, { size: 15, z: 10 });
    heroBtn.setActive(tab === 'hero');
    const skinBtn = new Button(ui, { x: 134, y: 0, w: 64, h: 44 }, '皮肤', () => { tab = 'skin'; page = 0; confirm = null; rebuild(); }, { size: 15, z: 10 });
    skinBtn.setActive(tab === 'skin');
    const active = hasActiveWallet();
    const data = peek();
    const be = active ? (data?.be ?? 0) : 0;
    new Button(ui, { x: w - 80, y: 0, w: 72, h: 44 }, '返回', opts.onBack, { snd: 'quit', size: 15, z: 10 });
    new Icon(ui, { x: w - 172, y: 8, w: 28, h: 28 }, STORE_TEX.be, 3);
    new Label(ui, w - 140, 12, active ? beLabel(be) : '—', { font: FONT_TITLE, size: 16, color: GOLD, z: 3 });

    const paintPager = (pages: number, y: number) => {
      if (pages <= 1) return;
      new Label(ui, w / 2, y + 14, `${page + 1} / ${pages}`, { size: 13, color: TEXT_DIM, anchorX: 'center', z: 3 });
      const prev = new Button(ui, { x: w / 2 - 170, y, w: 88, h: 44 }, '上一页', () => { page = Math.max(0, page - 1); rebuild(); }, { snd: 'grid', size: 14, z: 10 });
      prev.setEnabled(page > 0);
      const next = new Button(ui, { x: w / 2 + 82, y, w: 88, h: 44 }, '下一页', () => { page = Math.min(pages - 1, page + 1); rebuild(); }, { snd: 'grid', size: 14, z: 10 });
      next.setEnabled(page < pages - 1);
    };

    if (tab === 'skin') {
      new Label(ui, 10, headH + 6, '在售皮肤用碎片和橙色精萃在藏品里升级，不能用蓝色精萃直接解锁。限定皮肤不上架。', { size: 12, color: TEXT_DIM, z: 3, maxWidth: w - 20 });
      const top = headH + 26, bottom = h - footH, availH = Math.max(80, bottom - top - 4);
      const listed = listedSkinRows();
      const gap = 8, rowsPerPage = availH >= 300 ? 2 : 1; // 手机横屏高度通常不够两行（44px 解锁按钮）
      const ch = Math.min(210, Math.floor((availH - (rowsPerPage - 1) * gap) / rowsPerPage));
      const cols = Math.max(3, Math.floor((w - 16 + gap) / (112 + gap)));
      const cw = Math.floor((w - 16 - (cols - 1) * gap) / cols);
      const perPage = cols * rowsPerPage;
      const pages = Math.max(1, Math.ceil(listed.length / perPage));
      if (page >= pages) page = pages - 1;
      const view = listed.slice(page * perPage, page * perPage + perPage);
      const gx0 = 8, gy0 = top;
      view.forEach((c, i) => {
        const col = i % cols, row = Math.floor(i / cols);
        const x = gx0 + col * (cw + gap), y = gy0 + row * (ch + gap);
        new Icon(ui, { x, y, w: cw, h: ch }, STORE_TEX.card, 1, { fit: 'cover' });
        const ih = Math.min(ch - 52, cw - 16);
        new Icon(ui, { x: x + (cw - ih) / 2, y: y + 6, w: ih, h: ih }, skinArt(c.champ, c.id), 2, { fit: 'cover' });
        new Label(ui, x + cw / 2, y + 8 + ih, c.nameZh || skinName(c.champ, c.id), { size: 12, color: TEXT, anchorX: 'center', z: 3, maxWidth: cw - 8 });
        const have = !active || ownsSkin(c.champ, c.id);
        const hasShard = !!(active && data?.skinShards.some(s => s.champ === c.champ && s.skin === c.id));
        const st = have ? '已解锁' : hasShard ? `藏品升级 ${upgradeCost(c.rp)} 橙萃` : '对局可掉落碎片';
        new Label(ui, x + cw / 2, y + ch - 18, st, { size: 12, color: have || hasShard ? GOLD : TEXT_DIM, anchorX: 'center', z: 3, maxWidth: cw - 8 });
      });
      paintPager(pages, h - footH);
      return;
    }

    const filters: [StoreFilter, string][] = [['all', '全部'], ['owned', '已有英雄'], ['unowned', '未解锁的英雄']];
    const fw = Math.min(130, Math.floor((w - 24) / 3));
    filters.forEach(([id, name], i) => {
      const b = new Button(ui, { x: 8 + i * (fw + 4), y: headH, w: fw, h: 44 }, name, () => api.setFilter(id), { snd: 'grid', size: 14, z: 10 });
      b.setActive(filter === id);
    });
    const playable = opts.playable.filter(id => CHAMPS.some(c => c.id === id));
    const own = new Set(active ? owned() : playable);
    const free = new Set(active ? weeklyFree(playable) : []);
    let rows = CHAMPS.filter(c => playable.includes(c.id));
    if (filter === 'owned') rows = rows.filter(c => own.has(c.id));
    if (filter === 'unowned') rows = rows.filter(c => !own.has(c.id));
    rows = rows.slice().sort((a, b) => a.be - b.be || a.nameZh.localeCompare(b.nameZh, 'zh'));
    const top = headH + 44, bottom = h - footH, availH = Math.max(80, bottom - top - 4);
    const gap = 8, rowsPerPage = availH >= 300 ? 2 : 1; // 手机横屏高度通常不够两行（44px 解锁按钮）
    const ch = Math.min(200, Math.floor((availH - (rowsPerPage - 1) * gap) / rowsPerPage));
    const cols = Math.max(3, Math.floor((w - 16 + gap) / (100 + gap)));
    const cw = Math.floor((w - 16 - (cols - 1) * gap) / cols);
    const perPage = cols * rowsPerPage;
    const pages = Math.max(1, Math.ceil(rows.length / perPage));
    if (page >= pages) page = pages - 1;
    const view = rows.slice(page * perPage, page * perPage + perPage);
    const gx0 = 8, gy0 = top;
    view.forEach((c, i) => {
      const col = i % cols, row = Math.floor(i / cols);
      const x = gx0 + col * (cw + gap), y = gy0 + row * (ch + gap);
      new Icon(ui, { x, y, w: cw, h: ch }, STORE_TEX.card, 1, { fit: 'cover' });
      const btnH = own.has(c.id) ? 0 : 44;
      const ic = Math.min(72, Math.max(36, ch - 12 - 16 - (free.has(c.id) && !own.has(c.id) ? 14 : 0) - 16 - btnH));
      new Icon(ui, { x: x + (cw - ic) / 2, y: y + 6, w: ic, h: ic }, champIcon(c.id), 2);
      new Label(ui, x + cw / 2, y + 8 + ic, c.nameZh, { font: FONT_TITLE, size: 13, color: TEXT, anchorX: 'center', z: 3, maxWidth: cw - 6 });
      if (own.has(c.id)) {
        new Label(ui, x + cw / 2, y + ch - 18, '已解锁', { size: 13, color: GOLD, anchorX: 'center', z: 3 });
      } else {
        let py = y + 10 + ic + 16;
        if (free.has(c.id)) {
          new Label(ui, x + cw / 2, py, '免费英雄轮换', { size: 12, color: GOLD, anchorX: 'center', z: 3 });
          py += 14;
        }
        new Icon(ui, { x: x + cw / 2 - 30, y: py, w: 14, h: 14 }, STORE_TEX.beSmall, 3);
        new Label(ui, x + cw / 2 - 12, py, beLabel(c.be), { size: 13, color: TEXT, z: 3 });
        const btn = new Button(ui, { x: x + 6, y: y + ch - 46, w: cw - 12, h: 44 }, '解锁', () => { confirm = c.id; rebuild(); }, { snd: 'gold', size: 14, z: 11 });
        if (!active || (data?.be ?? 0) < c.be) btn.setEnabled(false);
      }
    });
    if (!rows.length) new Label(ui, w / 2, (top + bottom) / 2, '没有符合筛选的英雄', { size: 16, color: TEXT_DIM, anchorX: 'center', z: 3 });
    paintPager(pages, h - footH);

    if (confirm) {
      const c = CHAMPS.find(x => x.id === confirm);
      if (c) {
        new Panel(ui, { x: 0, y: 0, w, h }, { radius: 0, top: 0x000000, bottom: 0x000000, border: 0, borderW: 0, alpha: 0.65, z: 40 });
        const mw = Math.min(520, w - 16), mh = Math.min(240, h - 16), mx = (w - mw) / 2, my = (h - mh) / 2;
        new Icon(ui, { x: mx, y: my, w: mw, h: mh }, STORE_TEX.modal, 41, { fit: 'cover' });
        new Panel(ui, { x: mx, y: my, w: mw, h: mh }, { radius: 6, top: 0x0a1428, bottom: 0x010a13, border: GOLD, borderW: 1.5, alpha: 0.88, z: 42 });
        new Label(ui, mx + mw / 2, my + 16, '用蓝色精萃解锁', { font: FONT_TITLE, size: 18, color: GOLD, anchorX: 'center', z: 44 });
        new Icon(ui, { x: mx + 16, y: my + 56, w: 56, h: 56 }, champIcon(c.id), 44);
        new Label(ui, mx + 84, my + 60, `「${c.nameZh}」？`, { font: FONT_TITLE, size: 18, color: TEXT, z: 44, maxWidth: mw - 110 });
        new Icon(ui, { x: mx + 84, y: my + 92, w: 20, h: 20 }, STORE_TEX.beSmall, 44);
        new Label(ui, mx + 110, my + 92, beLabel(c.be) + ' 蓝色精萃', { size: 15, color: TEXT, z: 44 });
        const enough = active && (peek()?.be ?? 0) >= c.be;
        new Button(ui, { x: mx + mw - 200, y: my + mh - 52, w: 80, h: 44 }, '取消', () => { confirm = null; rebuild(); }, { snd: 'quit', size: 15, z: 46 });
        const go = new Button(ui, { x: mx + mw - 112, y: my + mh - 52, w: 96, h: 44 }, '解锁', () => {
          unlock(c.id);
          confirm = null;
          rebuild();
        }, { snd: 'gold', size: 15, z: 46 });
        go.setEnabled(!!enough);
        new Button(ui, { x: mx + mw - 48, y: my + 4, w: 44, h: 44 }, '', () => { confirm = null; rebuild(); }, { snd: 'quit', z: 46, skin: { normal: STORE_TEX.close } });
      }
    }
  };

  const rebuild = () => {
    screen.clear();
    screen.build(() => {
      if (mobile) { paintMobile(); return; }
      new Icon(ui, { x: 0, y: 0, w, h }, STORE_TEX.bg, -10, { fit: 'cover' });
      new Panel(ui, { x: 0, y: 0, w, h }, { radius: 0, top: 0x010a13, bottom: 0x010a13, border: 0, borderW: 0, alpha: 0.35, z: -9 });
      new Panel(ui, { x: 0, y: 0, w, h: 76 }, { radius: 0, top: 0x0a1428, bottom: 0x010a13, border: GOLD_DIM, borderW: 0, alpha: 0.92, z: 0 });
      new Label(ui, 28, 24, '商城', { font: FONT_TITLE, size: 22, color: GOLD, z: 3 });
      const heroBtn = new Button(ui, { x: 120, y: 18, w: 88, h: 40 }, '英雄', () => { tab = 'hero'; page = 0; confirm = null; rebuild(); }, { size: 15, z: 10 });
      heroBtn.setActive(tab === 'hero');
      const skinBtn = new Button(ui, { x: 216, y: 18, w: 88, h: 40 }, '皮肤', () => { tab = 'skin'; page = 0; confirm = null; rebuild(); }, { size: 15, z: 10 });
      skinBtn.setActive(tab === 'skin');

      const active = hasActiveWallet();
      const data = peek();
      const be = active ? (data?.be ?? 0) : 0;
      new Icon(ui, { x: w - 360, y: 20, w: 36, h: 36 }, STORE_TEX.be, 3);
      new Label(ui, w - 318, 26, active ? beLabel(be) : '—', { font: FONT_TITLE, size: 20, color: GOLD, z: 3 });
      new Button(ui, { x: w - 120, y: 16, w: 96, h: 44 }, '返回', opts.onBack, { snd: 'quit', size: 16, z: 10 });

      if (tab === 'skin') {
        new Label(ui, 28, 96, '在售皮肤用碎片和橙色精萃在藏品里升级，不能用蓝色精萃直接解锁。限定皮肤不上架。', { size: 13, color: TEXT_DIM, z: 3 });
        const listed = listedSkinRows();
        const cols = 5, rowsPerPage = 2, perPage = cols * rowsPerPage;
        const pages = Math.max(1, Math.ceil(listed.length / perPage));
        if (page >= pages) page = pages - 1;
        const view = listed.slice(page * perPage, page * perPage + perPage);
        const cw = 200, ch = 230, gap = 16;
        const gridW = cols * cw + (cols - 1) * gap;
        const gx0 = (w - gridW) / 2, gy0 = 130;
        const data = peek();
        view.forEach((c, i) => {
          const col = i % cols, row = Math.floor(i / cols);
          const x = gx0 + col * (cw + gap), y = gy0 + row * (ch + gap);
          new Icon(ui, { x, y, w: cw, h: ch }, STORE_TEX.card, 1, { fit: 'cover' });
          new Icon(ui, { x: x + 16, y: y + 10, w: cw - 32, h: 120 }, skinArt(c.champ, c.id), 2, { fit: 'cover' });
          new Label(ui, x + cw / 2, y + 136, c.nameZh || skinName(c.champ, c.id), { font: FONT_TITLE, size: 14, color: TEXT, anchorX: 'center', z: 3 });
          const champ = CHAMPS.find(x => x.id === c.champ);
          new Label(ui, x + cw / 2, y + 156, champ?.nameZh ?? c.champ, { size: 12, color: TEXT_DIM, anchorX: 'center', z: 3 });
          const have = !active || ownsSkin(c.champ, c.id);
          const hasShard = !!(active && data?.skinShards.some(s => s.champ === c.champ && s.skin === c.id));
          if (have) new Label(ui, x + cw / 2, y + 180, '已解锁', { size: 13, color: GOLD, anchorX: 'center', z: 3 });
          else if (hasShard) new Label(ui, x + cw / 2, y + 180, `藏品升级 ${upgradeCost(c.rp)} 橙萃`, { size: 12, color: GOLD, anchorX: 'center', z: 3 });
          else new Label(ui, x + cw / 2, y + 180, '对局可掉落碎片', { size: 12, color: TEXT_DIM, anchorX: 'center', z: 3 });
        });
        if (pages > 1) {
          new Label(ui, w / 2, h - 40, `${page + 1} / ${pages}`, { size: 14, color: TEXT_DIM, anchorX: 'center', z: 3 });
          const prev = new Button(ui, { x: w / 2 - 160, y: h - 52, w: 88, h: 36 }, '上一页', () => { page = Math.max(0, page - 1); rebuild(); }, { snd: 'grid', size: 14, z: 10 });
          prev.setEnabled(page > 0);
          const next = new Button(ui, { x: w / 2 + 72, y: h - 52, w: 88, h: 36 }, '下一页', () => { page = Math.min(pages - 1, page + 1); rebuild(); }, { snd: 'grid', size: 14, z: 10 });
          next.setEnabled(page < pages - 1);
        }
        return;
      }

            const filters: [StoreFilter, string][] = [
        ['all', '全部'],
        ['owned', '已有英雄'],
        ['unowned', '未解锁的英雄'],
      ];
      filters.forEach(([id, name], i) => {
        const b = new Button(ui, { x: 28 + i * 140, y: 92, w: 128, h: 36 }, name, () => api.setFilter(id), { snd: 'grid', size: 14, z: 10 });
        b.setActive(filter === id);
      });

      const playable = opts.playable.filter(id => CHAMPS.some(c => c.id === id));
      const own = new Set(active ? owned() : playable);
      const free = new Set(active ? weeklyFree(playable) : []);
      let rows = CHAMPS.filter(c => playable.includes(c.id));
      if (filter === 'owned') rows = rows.filter(c => own.has(c.id));
      if (filter === 'unowned') rows = rows.filter(c => !own.has(c.id));
      rows = rows.slice().sort((a, b) => a.be - b.be || a.nameZh.localeCompare(b.nameZh, 'zh'));

      const cols = 6, rowsPerPage = 2, perPage = cols * rowsPerPage;
      const pages = Math.max(1, Math.ceil(rows.length / perPage));
      if (page >= pages) page = pages - 1;
      const view = rows.slice(page * perPage, page * perPage + perPage);
      const cw = 170, ch = 200, gap = 16;
      const gridW = cols * cw + (cols - 1) * gap;
      const gx0 = (w - gridW) / 2, gy0 = 148;
      view.forEach((c, i) => {
        const col = i % cols, row = Math.floor(i / cols);
        const x = gx0 + col * (cw + gap), y = gy0 + row * (ch + gap);
        new Icon(ui, { x, y, w: cw, h: ch }, STORE_TEX.card, 1, { fit: 'cover' });
        new Icon(ui, { x: x + 41, y: y + 8, w: 88, h: 88 }, champIcon(c.id), 2);
        new Label(ui, x + cw / 2, y + 100, c.nameZh, { font: FONT_TITLE, size: 16, color: TEXT, anchorX: 'center', z: 3 });
        if (own.has(c.id)) {
          new Label(ui, x + cw / 2, y + 128, '已解锁', { size: 14, color: GOLD, anchorX: 'center', z: 3 });
        } else {
          let py = 124;
          if (free.has(c.id)) {
            new Label(ui, x + cw / 2, y + 122, '免费英雄轮换', { size: 12, color: GOLD, anchorX: 'center', z: 3 });
            py = 140;
          }
          new Icon(ui, { x: x + cw / 2 - 32, y: y + py, w: 18, h: 18 }, STORE_TEX.beSmall, 3);
          new Label(ui, x + cw / 2 - 10, y + py + 1, beLabel(c.be), { size: 14, color: TEXT, z: 3 });
          const btn = new Button(ui, { x: x + 16, y: y + ch - 38, w: cw - 32, h: 32 }, '解锁', () => { confirm = c.id; rebuild(); }, { snd: 'gold', size: 14, z: 11 });
          if (!active || (data?.be ?? 0) < c.be) btn.setEnabled(false);
        }
      });
      if (!rows.length) new Label(ui, w / 2, h / 2, '没有符合筛选的英雄', { size: 16, color: TEXT_DIM, anchorX: 'center', z: 3 });
      if (pages > 1) {
        new Label(ui, w / 2, h - 40, `${page + 1} / ${pages}`, { size: 14, color: TEXT_DIM, anchorX: 'center', z: 3 });
        const prev = new Button(ui, { x: w / 2 - 160, y: h - 52, w: 88, h: 36 }, '上一页', () => { page = Math.max(0, page - 1); rebuild(); }, { snd: 'grid', size: 14, z: 10 });
        prev.setEnabled(page > 0);
        const next = new Button(ui, { x: w / 2 + 72, y: h - 52, w: 88, h: 36 }, '下一页', () => { page = Math.min(pages - 1, page + 1); rebuild(); }, { snd: 'grid', size: 14, z: 10 });
        next.setEnabled(page < pages - 1);
      }

      if (confirm) {
        const c = CHAMPS.find(x => x.id === confirm);
        if (c) {
          new Panel(ui, { x: 0, y: 0, w, h }, { radius: 0, top: 0x000000, bottom: 0x000000, border: 0, borderW: 0, alpha: 0.65, z: 40 });
          const mw = 520, mh = 280, mx = (w - mw) / 2, my = (h - mh) / 2;
          new Icon(ui, { x: mx, y: my, w: mw, h: mh }, STORE_TEX.modal, 41, { fit: 'cover' });
          new Panel(ui, { x: mx, y: my, w: mw, h: mh }, { radius: 6, top: 0x0a1428, bottom: 0x010a13, border: GOLD, borderW: 1.5, alpha: 0.88, z: 42 });
          new Label(ui, mx + mw / 2, my + 28, '用蓝色精萃解锁', { font: FONT_TITLE, size: 20, color: GOLD, anchorX: 'center', z: 44 });
          new Icon(ui, { x: mx + 40, y: my + 80, w: 72, h: 72 }, champIcon(c.id), 44);
          new Label(ui, mx + 130, my + 88, `「${c.nameZh}」？`, { font: FONT_TITLE, size: 22, color: TEXT, z: 44 });
          new Icon(ui, { x: mx + 130, y: my + 128, w: 24, h: 24 }, STORE_TEX.beSmall, 44);
          new Label(ui, mx + 160, my + 130, beLabel(c.be) + ' 蓝色精萃', { size: 16, color: TEXT, z: 44 });
          const enough = active && (peek()?.be ?? 0) >= c.be;
          new Button(ui, { x: mx + mw - 220, y: my + mh - 64, w: 88, h: 40 }, '取消', () => { confirm = null; rebuild(); }, { snd: 'quit', size: 15, z: 46 });
          const go = new Button(ui, { x: mx + mw - 120, y: my + mh - 64, w: 96, h: 40 }, '解锁', () => {
            const r = unlock(c.id);
            confirm = null;
            rebuild();
            if (!r.ok) { /* 余额变化时按钮已置灰 */ }
          }, { snd: 'gold', size: 15, z: 46 });
          go.setEnabled(!!enough);
          new Button(ui, { x: mx + mw - 44, y: my + 12, w: 32, h: 32 }, '', () => { confirm = null; rebuild(); }, { snd: 'quit', z: 46, skin: { normal: STORE_TEX.close } });
        }
      }
    });
  };
  api.refresh = rebuild;
  rebuild();
  return api;
}

/** 藏品页占位（完整查看器在第 4 批）。 */
export function buildCollectionPlaceholder(ui: UiLayer, screen: Screen, w: number, h: number, onBack: () => void) {
  screen.clear();
  screen.build(() => {
    new Icon(ui, { x: 0, y: 0, w, h }, STORE_TEX.colBg, -10, { fit: 'cover' });
    new Panel(ui, { x: 0, y: 0, w, h: 76 }, { radius: 0, top: 0x0a1428, bottom: 0x010a13, border: GOLD_DIM, borderW: 0, alpha: 0.92, z: 0 });
    new Label(ui, 28, 24, '藏品', { font: FONT_TITLE, size: 22, color: GOLD, z: 3 });
    new Button(ui, { x: w - 120, y: 16, w: 96, h: 44 }, '返回', onBack, { snd: 'quit', size: 16, z: 10 });
    new Label(ui, w / 2, h / 2 - 10, '皮肤查看器将在后续批次完成', { font: FONT_TITLE, size: 22, color: TEXT, anchorX: 'center', z: 3 });
    new Label(ui, w / 2, h / 2 + 28, '现在可以在商城里用蓝色精萃解锁英雄', { size: 15, color: TEXT_DIM, anchorX: 'center', z: 3 });
  });
}

export interface ToastHandle { root: { setVisible(v: boolean): void }; age: number }

function champNameZh(id: string): string {
  return CHAMPS.find(c => c.id === id)?.nameZh ?? id;
}

export function skinShardLabel(s: SkinShard): string {
  const skin = skinName(s.champ, s.skin);
  const champ = champNameZh(s.champ);
  if (skin.includes(champ)) return `「${skin}」`;
  return `「${skin}」（${champ}）`;
}

export interface ToastReward {
  be?: number;
  oe?: number;
  shards?: SkinShard[];
}

export function toastLines(r: ToastReward): { icon: string; text: string }[] {
  const lines: { icon: string; text: string }[] = [];
  if (r.be && r.be > 0) lines.push({ icon: STORE_TEX.be, text: `+${beLabel(r.be)}  蓝色精萃` });
  if (r.oe && r.oe > 0) lines.push({ icon: STORE_TEX.oe, text: `+${beLabel(r.oe)}  橙色精萃（非原版）` });
  for (const s of r.shards ?? []) {
    if (s.kind !== 'skin') continue;
    lines.push({ icon: skinArt(s.champ, s.skin), text: `获得皮肤碎片：${skinShardLabel(s)}` });
  }
  return lines;
}

export function toastRewardFromGrant(g: GrantSummary): ToastReward {
  const shards = g.lines
    .map(l => l.shard)
    .filter((s): s is SkinShard => !!s && s.kind === 'skin');
  return { be: g.beGained, oe: g.oeGained, shards };
}

/** 回大厅时的到账提示。用原版 toast 底图和音效，可同时写蓝色精萃、橙色精萃和皮肤碎片名称。 */
export function mountEssenceToast(ui: UiLayer, parent: Screen, w: number, amount: number | ToastReward): void {
  const r: ToastReward = typeof amount === 'number' ? { be: amount } : amount;
  const lines = toastLines(r);
  if (!lines.length) return;
  parent.build(() => {
    const tw = 440, lineH = 36, th = Math.max(90, 24 + lines.length * lineH), x = (w - tw) / 2, y = 88;
    new Icon(ui, { x, y, w: tw, h: th }, STORE_TEX.toast, 50, { fit: 'cover' });
    lines.forEach((ln, i) => {
      const ly = y + 12 + i * lineH;
      new Icon(ui, { x: x + 24, y: ly, w: 32, h: 32 }, ln.icon, 51, { fit: 'cover' });
      new Label(ui, x + 68, ly + 6, ln.text, { font: FONT_TITLE, size: lines.length > 1 ? 16 : 22, color: GOLD, z: 52 });
    });
  });
  audio.play(STORE_TEX.toastSfx, { bus: 'ui', db: -2 });
}

/**
 * 结算界面的本局奖励卡（在已有 screen.build 之后再调，会往同一屏追加）。
 * 素材：原版商城弹窗底、海克斯科技底、橙色精萃图标、皮肤原版切图。
 */
export function mountEndRewards(ui: UiLayer, parent: Screen, w: number, _h: number, g: GrantSummary): void {
  const r = toastRewardFromGrant(g);
  const lines = toastLines(r);
  if (!lines.length) return;
  parent.build(() => {
    const cw = 360, pad = 12, lineH = 36, ch = 40 + lines.length * lineH + 16;
    const x = 16, y = 24;
    new Icon(ui, { x, y, w: cw, h: ch }, STORE_TEX.modal, 20, { fit: 'cover' });
    new Icon(ui, { x, y, w: cw, h: ch }, STORE_TEX.hextech, 21, { fit: 'cover' });
    new Panel(ui, { x, y, w: cw, h: ch }, { radius: 6, top: 0x0a1428, bottom: 0x010a13, border: GOLD, borderW: 1.5, alpha: 0.82, z: 22 });
    new Label(ui, x + cw / 2, y + 10, '本局奖励', { font: FONT_TITLE, size: 16, color: GOLD, anchorX: 'center', z: 24 });
    lines.forEach((ln, i) => {
      const ly = y + 36 + i * lineH;
      new Icon(ui, { x: x + pad, y: ly, w: 32, h: 32 }, ln.icon, 24, { fit: 'cover' });
      new Label(ui, x + pad + 40, ly + 6, ln.text, { size: 13, color: GOLD, z: 25 });
    });
  });
  audio.play(STORE_TEX.toastSfx, { bus: 'ui', db: -2 });
}

/** 大厅顶栏用的余额文案。passthrough 时不显示数字。 */
export function lobbyEssenceText(): string {
  if (!hasActiveWallet()) return '';
  return beLabel(peek()?.be ?? 0);
}

export { CHAMPS, allChampIds };
