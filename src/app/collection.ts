/**
 * 藏品页：查看已拥有皮肤、用橙色精萃把碎片升级或分解、选用要穿的皮肤。
 * 素材来自 CDragon 原版切图（.gap_assets/public/riot/frontend/collection 与 skins）。
 * 不接真实支付，没有 RP / 充值入口。限定皮肤可在此查看，但不掉碎片、不在商城上架。
 */
import { UiLayer, Screen, Panel, Label, Button, Icon, FONT_TITLE, GOLD, GOLD_DIM, TEXT, TEXT_DIM } from '../ui/ui';
import storeCfg from '../../config/store.json';
import {
  hasActiveWallet, peek, owned, ownsSkin, upgradeShard, disenchantShard, selectSkin,
  selectedSkin, upgradeCost, disenchantOeOf, allSkinRows, skinName, type SkinRow,
} from './wallet';

const F = '/riot/frontend/';
export const COL_TEX = {
  bg: F + 'collection/background.jpg',
  lock: F + 'collection/icon-lock.png',
  legacy: F + 'skins/icon-legacy.png',
  be: F + 'currency/icon-be-150.png',
  oe: F + 'currency/orange-essence-icon.png',
  card: F + 'skins/card-background.png',
  beSmall: F + 'collection/icon-blue-essence.png',
};

type ChampRow = { id: string; nameZh: string };
const CHAMPS: ChampRow[] = (storeCfg as { champions: ChampRow[] }).champions;

export function skinArt(champ: string, skin: number): string {
  // 本批 25 款非默认皮肤与红方皮肤编号一致，用已有的原版载入图 load_red.jpg；默认皮肤用 splash.jpg。不另画。
  if (!skin) return `${F}champ/${champ}/splash.jpg`;
  return `${F}champ/${champ}/load_red.jpg`;
}

function beLabel(n: number) { return n.toLocaleString('zh-CN'); }
function champName(id: string) { return CHAMPS.find(c => c.id === id)?.nameZh ?? id; }

export function preloadCollection(ui: UiLayer) {
  for (const u of Object.values(COL_TEX)) ui.tex(u, () => {});
}

export interface CollectionApi { refresh(): void; setChamp(id: string): void; openConfirm(kind: 'upgrade' | 'disenchant', champ: string, skin: number): void; dismissConfirm(): void }

export function buildCollection(ui: UiLayer, screen: Screen, opts: {
  w: number; h: number;
  playable: string[];
  onBack: () => void;
  /** 手机横屏铺满布局（1:1 安全区），桌面不传 */
  mobile?: boolean;
}): CollectionApi {
  const { w, h } = opts;
  const mobile = !!opts.mobile;
  let pick = opts.playable[0] ?? 'Garen';
  let champPage = 0;
  let skinPage = 0;
  let confirm: { kind: 'upgrade' | 'disenchant'; champ: string; skin: number } | null = null;
  const api: CollectionApi = {
    refresh() {},
    setChamp(id) { pick = id; skinPage = 0; api.refresh(); },
    openConfirm(kind, champ, skin) { pick = champ; confirm = { kind, champ, skin }; api.refresh(); },
    dismissConfirm() { confirm = null; api.refresh(); },
  };


  const paintMobile = () => {
    const fr = ui.fullRect();
    new Icon(ui, fr, COL_TEX.bg, -10, { fit: 'cover' });
    new Panel(ui, fr, { radius: 0, top: 0x010a13, bottom: 0x010a13, border: 0, borderW: 0, alpha: 0.25, z: -9 });
    const headH = 44, champH = 44, footH = 48;
    new Panel(ui, { x: 0, y: 0, w, h: headH }, { radius: 0, top: 0x0a1428, bottom: 0x010a13, border: GOLD_DIM, borderW: 0, alpha: 0.92, z: 0 });
    new Label(ui, 10, 12, '藏品', { font: FONT_TITLE, size: 18, color: GOLD, z: 3 });
    const active = hasActiveWallet();
    const data = peek();
    new Button(ui, { x: w - 80, y: 0, w: 72, h: 44 }, '返回', opts.onBack, { snd: 'quit', size: 15, z: 10 });
    new Icon(ui, { x: w - 280, y: 8, w: 28, h: 28 }, COL_TEX.oe, 3);
    new Label(ui, w - 248, 12, active ? beLabel(data?.oe ?? 0) : '—', { font: FONT_TITLE, size: 16, color: GOLD, z: 3 });
    new Icon(ui, { x: w - 180, y: 8, w: 28, h: 28 }, COL_TEX.be, 3);
    new Label(ui, w - 148, 12, active ? beLabel(data?.be ?? 0) : '—', { font: FONT_TITLE, size: 16, color: GOLD, z: 3 });

    const playable = opts.playable.filter(id => CHAMPS.some(c => c.id === id));
    const ownChamps = new Set(active ? owned() : playable);
    const list = playable.filter(id => ownChamps.has(id)).sort((a, b) => champName(a).localeCompare(champName(b), 'zh'));
    if (!list.includes(pick) && list[0]) pick = list[0];

    const arrowW = 44;
    const chipW = 88, gap = 6;
    const inner = w - 16 - arrowW * 2;
    const per = Math.max(2, Math.floor((inner + gap) / (chipW + gap)));
    const champPages = Math.max(1, Math.ceil(list.length / per));
    if (champPage >= champPages) champPage = champPages - 1;
    const champView = list.slice(champPage * per, champPage * per + per);
    const cy = headH;
    const prevC = new Button(ui, { x: 8, y: cy, w: arrowW, h: 44 }, '‹', () => { champPage = Math.max(0, champPage - 1); rebuild(); }, { snd: 'grid', size: 22, z: 10 });
    prevC.setEnabled(champPage > 0);
    champView.forEach((id, i) => {
      const b = new Button(ui, { x: 8 + arrowW + 4 + i * (chipW + gap), y: cy, w: chipW, h: 44 }, champName(id), () => { pick = id; skinPage = 0; rebuild(); }, { snd: 'grid', size: 14, z: 10 });
      b.setActive(id === pick);
    });
    const nextC = new Button(ui, { x: w - 8 - arrowW, y: cy, w: arrowW, h: 44 }, '›', () => { champPage = Math.min(champPages - 1, champPage + 1); rebuild(); }, { snd: 'grid', size: 22, z: 10 });
    nextC.setEnabled(champPage < champPages - 1);
    if (!list.length) new Label(ui, w / 2, headH + 12, '还没有英雄', { size: 14, color: TEXT_DIM, anchorX: 'center', z: 3 });

    const top = headH + champH + 4, bottom = h - footH, availH = Math.max(80, bottom - top - 4);
    new Label(ui, 10, top, champName(pick) + ' 的皮肤', { font: FONT_TITLE, size: 16, color: TEXT, z: 3 });
    const selected = active ? (selectedSkin(pick) ?? 0) : 0;
    const rows: { skin: number; row: SkinRow | null; shard: boolean }[] = [
      { skin: 0, row: null, shard: false },
      ...allSkinRows().filter(s => s.champ === pick).map(s => ({
        skin: s.id,
        row: s,
        shard: !!(active && data?.skinShards.some(x => x.champ === pick && x.skin === s.id)),
      })),
    ];
    const cardTop = top + 20;
    const cardH = Math.min(240, availH - 22);
    const gapC = 8;
    const cols = Math.max(2, Math.floor((w - 16 + gapC) / (140 + gapC)));
    const cw = Math.floor((w - 16 - (cols - 1) * gapC) / cols);
    const skinPages = Math.max(1, Math.ceil(rows.length / cols));
    if (skinPage >= skinPages) skinPage = skinPages - 1;
    const view = rows.slice(skinPage * cols, skinPage * cols + cols);
    view.forEach((r, i) => {
      const x = 8 + i * (cw + gapC), y = cardTop;
      new Icon(ui, { x, y, w: cw, h: cardH }, COL_TEX.card, 1, { fit: 'cover' });
      const artH = Math.min(cardH - 70, cw - 12);
      new Icon(ui, { x: x + (cw - (artH * 0.85)) / 2, y: y + 6, w: artH * 0.85, h: artH }, skinArt(pick, r.skin), 2, { fit: 'cover' });
      const title = r.skin === 0 ? '默认皮肤' : (r.row?.nameZh || skinName(pick, r.skin));
      new Label(ui, x + cw / 2, y + 8 + artH, title, { size: 12, color: TEXT, anchorX: 'center', z: 3, maxWidth: cw - 8 });
      if (r.row?.legacy) {
        new Icon(ui, { x: x + 6, y: y + 6, w: 18, h: 18 }, COL_TEX.legacy, 4);
        new Label(ui, x + 28, y + 6, '限定', { size: 12, color: GOLD, z: 4 });
      }
      const have = !active || ownsSkin(pick, r.skin);
      const by = y + cardH - 48;
      if (have) {
        if (selected === r.skin) new Label(ui, x + cw / 2, by + 12, '使用中', { size: 13, color: GOLD, anchorX: 'center', z: 3 });
        else {
          const b = new Button(ui, { x: x + 8, y: by, w: cw - 16, h: 44 }, '选用', () => { selectSkin(pick, r.skin); rebuild(); }, { snd: 'gold', size: 14, z: 11 });
          if (!active) b.setEnabled(false);
        }
      } else if (r.shard && r.row) {
        const costTxt = beLabel(upgradeCost(r.row.rp));
        const half = Math.floor((cw - 20) / 2);
        const upBtn = new Button(ui, { x: x + 6, y: by, w: half, h: 44 }, `升级 ${costTxt}`, () => { confirm = { kind: 'upgrade', champ: pick, skin: r.skin }; rebuild(); }, { snd: 'gold', size: 12, z: 11 });
        upBtn.setEnabled((data?.oe ?? 0) >= upgradeCost(r.row.rp));
        new Button(ui, { x: x + 10 + half, y: by, w: half, h: 44 }, '分解', () => { confirm = { kind: 'disenchant', champ: pick, skin: r.skin }; rebuild(); }, { snd: 'quit', size: 13, z: 11 });
      } else {
        new Icon(ui, { x: x + cw / 2 - 10, y: by + 2, w: 20, h: 20 }, COL_TEX.lock, 3);
        const tip = r.row?.legacy ? '限定不上架、不掉碎片' : '对局可掉落碎片';
        new Label(ui, x + cw / 2, by + 24, tip, { size: 12, color: TEXT_DIM, anchorX: 'center', z: 3, maxWidth: cw - 8 });
      }
    });
    if (skinPages > 1) {
      const py = cardTop + Math.max(0, cardH - 44) / 2;
      const prevS = new Button(ui, { x: 0, y: py, w: 36, h: 44 }, '‹', () => { skinPage = Math.max(0, skinPage - 1); rebuild(); }, { snd: 'grid', size: 20, z: 12 });
      prevS.setEnabled(skinPage > 0);
      const nextS = new Button(ui, { x: w - 36, y: py, w: 36, h: 44 }, '›', () => { skinPage = Math.min(skinPages - 1, skinPage + 1); rebuild(); }, { snd: 'grid', size: 20, z: 12 });
      nextS.setEnabled(skinPage < skinPages - 1);
    }

    const shards = active ? (data?.skinShards ?? []) : [];
    new Label(ui, 8, h - footH + 2, shards.length ? `皮肤碎片 ${shards.length}` : '没有皮肤碎片', { size: 12, color: TEXT_DIM, z: 3 });
    const sw = Math.min(160, Math.max(120, Math.floor((w - 120) / Math.min(4, Math.max(1, shards.length))) - 6));
    shards.slice(0, Math.max(1, Math.floor((w - 16) / (sw + 6)))).forEach((s, i) => {
      const label = `${champName(s.champ)} · ${skinName(s.champ, s.skin)}`;
      new Button(ui, { x: 8 + i * (sw + 6), y: h - 46, w: sw, h: 44 }, label, () => { pick = s.champ; skinPage = 0; rebuild(); }, { snd: 'grid', size: 12, z: 10 });
    });

    if (confirm) {
      const row = skinRowOr(confirm.champ, confirm.skin);
      const cost = row ? (confirm.kind === 'upgrade' ? upgradeCost(row.rp) : disenchantOeOf(row.rp)) : 0;
      const enough = confirm.kind !== 'upgrade' || (data?.oe ?? 0) >= cost;
      new Panel(ui, { x: 0, y: 0, w, h }, { radius: 0, top: 0, bottom: 0, border: 0, borderW: 0, alpha: 0.65, z: 40 });
      const mw = Math.min(520, w - 16), mh = Math.min(200, h - 16), mx = (w - mw) / 2, my = (h - mh) / 2;
      new Panel(ui, { x: mx, y: my, w: mw, h: mh }, { radius: 6, top: 0x0a1428, bottom: 0x010a13, border: GOLD, borderW: 1.5, alpha: 0.95, z: 42 });
      const title = confirm.kind === 'upgrade'
        ? `用 ${beLabel(cost)} 橙色精萃升级「${skinName(confirm.champ, confirm.skin)}」？`
        : `分解「${skinName(confirm.champ, confirm.skin)}」碎片，得到 ${beLabel(cost)} 橙色精萃？`;
      new Label(ui, mx + mw / 2, my + 24, title, { font: FONT_TITLE, size: 16, color: TEXT, anchorX: 'center', z: 44, maxWidth: mw - 24 });
      new Button(ui, { x: mx + mw - 200, y: my + mh - 56, w: 80, h: 44 }, '取消', () => { confirm = null; rebuild(); }, { snd: 'quit', size: 15, z: 46 });
      const go = new Button(ui, { x: mx + mw - 112, y: my + mh - 56, w: 96, h: 44 }, confirm.kind === 'upgrade' ? '升级' : '分解', () => {
        if (confirm!.kind === 'upgrade') upgradeShard(confirm!.champ, confirm!.skin);
        else disenchantShard(confirm!.champ, confirm!.skin);
        confirm = null; rebuild();
      }, { snd: 'gold', size: 15, z: 46 });
      go.setEnabled(!!enough && active);
      if (confirm.kind === 'upgrade' && !enough) new Label(ui, mx + mw / 2, my + 70, '橙色精萃不足', { size: 14, color: TEXT_DIM, anchorX: 'center', z: 44 });
    }
  };

  const rebuild = () => {
    screen.clear();
    screen.build(() => {
      if (mobile) { paintMobile(); return; }
      new Icon(ui, { x: 0, y: 0, w, h }, COL_TEX.bg, -10, { fit: 'cover' });
      new Panel(ui, { x: 0, y: 0, w, h: 76 }, { radius: 0, top: 0x0a1428, bottom: 0x010a13, border: GOLD_DIM, borderW: 0, alpha: 0.92, z: 0 });
      new Label(ui, 28, 24, '藏品', { font: FONT_TITLE, size: 22, color: GOLD, z: 3 });

      const active = hasActiveWallet();
      const data = peek();
      new Icon(ui, { x: w - 520, y: 20, w: 32, h: 32 }, COL_TEX.oe, 3);
      new Label(ui, w - 482, 26, active ? beLabel(data?.oe ?? 0) : '—', { font: FONT_TITLE, size: 18, color: GOLD, z: 3 });
      new Icon(ui, { x: w - 360, y: 20, w: 32, h: 32 }, COL_TEX.be, 3);
      new Label(ui, w - 322, 26, active ? beLabel(data?.be ?? 0) : '—', { font: FONT_TITLE, size: 18, color: GOLD, z: 3 });
      new Button(ui, { x: w - 120, y: 16, w: 96, h: 44 }, '返回', opts.onBack, { snd: 'quit', size: 16, z: 10 });

      const playable = opts.playable.filter(id => CHAMPS.some(c => c.id === id));
      const ownChamps = new Set(active ? owned() : playable);
      const list = playable.filter(id => ownChamps.has(id)).sort((a, b) => champName(a).localeCompare(champName(b), 'zh'));
      if (!list.includes(pick) && list[0]) pick = list[0];

      // 左侧英雄列表
      new Label(ui, 28, 92, '已有英雄', { size: 14, color: TEXT_DIM, z: 3 });
      list.forEach((id, i) => {
        const y = 118 + i * 36;
        if (y > h - 80) return;
        const b = new Button(ui, { x: 24, y, w: 200, h: 32 }, champName(id), () => { pick = id; rebuild(); }, { snd: 'grid', size: 14, z: 10 });
        b.setActive(id === pick);
      });
      if (!list.length) new Label(ui, 124, 200, '还没有英雄', { size: 14, color: TEXT_DIM, anchorX: 'center', z: 3 });

      const x0 = 250;
      new Label(ui, x0, 92, champName(pick) + ' 的皮肤', { font: FONT_TITLE, size: 18, color: TEXT, z: 3 });
      const selected = active ? (selectedSkin(pick) ?? 0) : 0;
      const rows: { skin: number; row: SkinRow | null; shard: boolean }[] = [
        { skin: 0, row: null, shard: false },
        ...allSkinRows().filter(s => s.champ === pick).map(s => ({
          skin: s.id,
          row: s,
          shard: !!(active && data?.skinShards.some(x => x.champ === pick && x.skin === s.id)),
        })),
      ];
      const cw = 200, ch = 280, gap = 16;
      rows.forEach((r, i) => {
        const x = x0 + i * (cw + gap), y = 124;
        if (x + cw > w - 16) return;
        new Icon(ui, { x, y, w: cw, h: ch }, COL_TEX.card, 1, { fit: 'cover' });
        new Icon(ui, { x: x + 10, y: y + 10, w: cw - 20, h: 168 }, skinArt(pick, r.skin), 2, { fit: 'cover' });
        const title = r.skin === 0 ? '默认皮肤' : (r.row?.nameZh || skinName(pick, r.skin));
        new Label(ui, x + cw / 2, y + 186, title, { size: 13, color: TEXT, anchorX: 'center', z: 3 });
        if (r.row?.legacy) {
          new Icon(ui, { x: x + 8, y: y + 8, w: 22, h: 22 }, COL_TEX.legacy, 4);
          new Label(ui, x + 34, y + 10, '限定', { size: 12, color: GOLD, z: 4 });
        }
        const have = !active || ownsSkin(pick, r.skin);
        if (have) {
          if (selected === r.skin) new Label(ui, x + cw / 2, y + ch - 52, '使用中', { size: 13, color: GOLD, anchorX: 'center', z: 3 });
          else {
            const b = new Button(ui, { x: x + 16, y: y + ch - 62, w: cw - 32, h: 32 }, '选用', () => { selectSkin(pick, r.skin); rebuild(); }, { snd: 'gold', size: 14, z: 11 });
            if (!active) b.setEnabled(false);
          }
        } else if (r.shard && r.row) {
          const costTxt = beLabel(upgradeCost(r.row.rp));
          const upBtn = new Button(ui, { x: x + 12, y: y + ch - 62, w: 84, h: 32 }, `升级 ${costTxt}`, () => { confirm = { kind: 'upgrade', champ: pick, skin: r.skin }; rebuild(); }, { snd: 'gold', size: 13, z: 11 });
          upBtn.setEnabled((data?.oe ?? 0) >= upgradeCost(r.row.rp));
          new Button(ui, { x: x + 104, y: y + ch - 62, w: 84, h: 32 }, '分解', () => { confirm = { kind: 'disenchant', champ: pick, skin: r.skin }; rebuild(); }, { snd: 'quit', size: 13, z: 11 });
        } else {
          new Icon(ui, { x: x + cw / 2 - 12, y: y + ch - 62, w: 24, h: 24 }, COL_TEX.lock, 3);
          const tip = r.row?.legacy ? '限定不上架、不掉碎片' : '对局可掉落碎片';
          new Label(ui, x + cw / 2, y + ch - 36, tip, { size: 11, color: TEXT_DIM, anchorX: 'center', z: 3 });
        }
      });

      // 碎片条（未在当前英雄卡片上展示的，也列出来）
      const shards = active ? (data?.skinShards ?? []) : [];
      new Label(ui, x0, h - 70, shards.length ? `皮肤碎片 ${shards.length}` : '没有皮肤碎片', { size: 13, color: TEXT_DIM, z: 3 });
      shards.slice(0, 6).forEach((s, i) => {
        const row = allSkinRows().find(r => r.champ === s.champ && r.id === s.skin);
        const label = `${champName(s.champ)} · ${skinName(s.champ, s.skin)}`;
        new Button(ui, { x: x0 + i * 160, y: h - 48, w: 152, h: 32 }, label, () => { pick = s.champ; rebuild(); }, { snd: 'grid', size: 11, z: 10 });
        void row;
      });

      if (confirm) {
        const row = skinRowOr(confirm.champ, confirm.skin);
        const cost = row ? (confirm.kind === 'upgrade' ? upgradeCost(row.rp) : disenchantOeOf(row.rp)) : 0;
        const enough = confirm.kind !== 'upgrade' || (data?.oe ?? 0) >= cost;
        new Panel(ui, { x: 0, y: 0, w, h }, { radius: 0, top: 0, bottom: 0, border: 0, borderW: 0, alpha: 0.65, z: 40 });
        const mw = 520, mh = 240, mx = (w - mw) / 2, my = (h - mh) / 2;
        new Panel(ui, { x: mx, y: my, w: mw, h: mh }, { radius: 6, top: 0x0a1428, bottom: 0x010a13, border: GOLD, borderW: 1.5, alpha: 0.95, z: 42 });
        const title = confirm.kind === 'upgrade'
          ? `用 ${beLabel(cost)} 橙色精萃升级「${skinName(confirm.champ, confirm.skin)}」？`
          : `分解「${skinName(confirm.champ, confirm.skin)}」碎片，得到 ${beLabel(cost)} 橙色精萃？`;
        new Label(ui, mx + mw / 2, my + 40, title, { font: FONT_TITLE, size: 18, color: TEXT, anchorX: 'center', z: 44 });
        new Button(ui, { x: mx + mw - 220, y: my + mh - 64, w: 88, h: 40 }, '取消', () => { confirm = null; rebuild(); }, { snd: 'quit', size: 15, z: 46 });
        const go = new Button(ui, { x: mx + mw - 120, y: my + mh - 64, w: 96, h: 40 }, confirm.kind === 'upgrade' ? '升级' : '分解', () => {
          if (confirm!.kind === 'upgrade') upgradeShard(confirm!.champ, confirm!.skin);
          else disenchantShard(confirm!.champ, confirm!.skin);
          confirm = null; rebuild();
        }, { snd: 'gold', size: 15, z: 46 });
        go.setEnabled(!!enough && active);
        if (confirm.kind === 'upgrade' && !enough) new Label(ui, mx + mw / 2, my + 100, '橙色精萃不足', { size: 14, color: TEXT_DIM, anchorX: 'center', z: 44 });
      }
    });
  };
  api.refresh = rebuild;
  rebuild();
  return api;
}

function skinRowOr(champ: string, id: number) { return allSkinRows().find(s => s.champ === champ && s.id === id); }
