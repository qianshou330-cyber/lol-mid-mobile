import { Panel, Label, Icon, FONT_TITLE, GOLD, TEXT, type UiLayer } from './ui';
import type { World, Unit } from '../game/sim/world';

/**
 * gap 局内商店第 5 批：HUD 饰品槽（键 4）和控制守卫槽（只在峡谷建）。
 * 只读 World.wards.trinketState，点击 / 按键由 gameApp 转成 World.wards 的 placeWard / startOracle；这里不做任何放置判断。
 * 图标来自 Data Dragon 物品图（3340 / 3363 / 3364 / 2055，和商店里同一张）；没有图时留空，不画替补。
 */
export const TRINKET_ID: Record<string, string> = { yellow: '3340', blue: '3363', oracle: '3364' };
const SZ = 34;
export class WardHud {
  rt = { x: 0, y: 0, w: SZ, h: SZ }; rc = { x: 0, y: 0, w: SZ, h: SZ };
  private ti!: Icon; private ci!: Icon; private tCnt!: Label; private tCd!: Label; private cCnt!: Label; private tDim!: Panel; private aimMark!: Panel;
  private tid = ''; private cid = '';
  constructor(private ui: UiLayer) {}
  build(x: number, y: number) {
    const slot = (r: { x: number; y: number }, key: string, ox: number) => {
      r.x = ox; r.y = y;
      new Panel(this.ui, { x: ox - 2, y: y - 2, w: SZ + 4, h: SZ + 4 }, { radius: 3, border: 0x785a28, z: 2 });
      new Label(this.ui, ox + 3, y + SZ + 2, key, { font: FONT_TITLE, size: 12, color: GOLD, z: 6 });
    };
    slot(this.rt, '4', x); slot(this.rc, '控', x + SZ + 6);
    this.ti = new Icon(this.ui, this.rt, null, 3); this.ci = new Icon(this.ui, this.rc, null, 3);
    this.tDim = new Panel(this.ui, { x: this.rt.x, y: this.rt.y, w: SZ, h: 0 }, { radius: 0, top: 0, bottom: 0, border: 0, borderW: 0, alpha: 0.62, z: 7 });
    this.tCd = new Label(this.ui, this.rt.x + SZ / 2, y + 7, '', { font: FONT_TITLE, size: 16, color: GOLD, anchorX: 'center', z: 8 });
    this.tCnt = new Label(this.ui, this.rt.x + SZ - 3, y + SZ - 15, '', { font: FONT_TITLE, size: 13, color: TEXT, anchorX: 'center', z: 8 });
    this.cCnt = new Label(this.ui, this.rc.x + SZ - 3, y + SZ - 15, '', { font: FONT_TITLE, size: 13, color: TEXT, anchorX: 'center', z: 8 });
    this.aimMark = new Panel(this.ui, { x: this.rt.x - 2, y: y - 2, w: SZ * 2 + 10, h: SZ + 4 }, { radius: 3, top: 0xf0e6d2, bottom: 0xc8aa6e, border: 0xf0e6d2, borderW: 2, alpha: 0.38, z: 9 });
    this.aimMark.setVisible(false);
    return this;
  }
  hit(px: number, py: number): 'trinket' | 'control' | null {
    const h = (r: { x: number; y: number; w: number; h: number }) => px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
    return h(this.rt) ? 'trinket' : h(this.rc) ? 'control' : null;
  }
  update(W: World, P: Unit, iconOf: (id: string) => string | null, aim: 'trinket' | 'control' | null) {
    const st = W.wards?.trinketState(P); if (!st) return;
    const tid = st.slot ? TRINKET_ID[st.slot] : ''; if (tid !== this.tid) { this.tid = tid; const u = tid ? iconOf(tid) : null; this.ti.setUrl(u ?? ''); this.ti.setVisible(!!u); }
    if (this.cid !== '2055') { this.cid = '2055'; const u = iconOf('2055'); this.ci.setUrl(u ?? ''); this.ci.setVisible(!!u); }
    const cd = Math.max(st.placeCd, st.slot === 'oracle' && st.oracleUntil > W.time ? st.oracleUntil - W.time : 0);
    const noCharge = !!st.slot && st.charges < 1;
    const left = noCharge && st.rechargeAt > 0 ? Math.max(0, st.rechargeAt - W.time) : cd;
    this.tCd.set(left > 0 ? (left >= 1 ? String(Math.ceil(left)) : left.toFixed(1)) : '');
    this.tDim.layout({ x: this.rt.x, y: this.rt.y + SZ * (left > 0 ? 0 : 1), w: SZ, h: left > 0 ? SZ : 0 });
    this.tCnt.set(st.slot ? String(st.charges) : ''); this.cCnt.set(String(st.controlCharges));
    this.ti.setDim(!P.alive || noCharge); this.ci.setDim(!P.alive || st.controlCharges < 1);
    this.aimMark.setVisible(aim !== null);
    if (aim) this.aimMark.layout(aim === 'trinket' ? { x: this.rt.x - 2, y: this.rt.y - 2, w: SZ + 4, h: SZ + 4 } : { x: this.rc.x - 2, y: this.rc.y - 2, w: SZ + 4, h: SZ + 4 });
  }
}
