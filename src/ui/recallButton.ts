import { Panel, Label, Icon, FONT_TITLE, GOLD, TEXT, type UiLayer } from './ui';
import type { World, Unit } from '../game/sim/world';
import { RECALL_CFG } from '../game/sim/recall';

/**
 * M5.5 第 2 批：HUD 回城按钮（只在峡谷建）。图标 = 原版 Items/2001 inventoryIcon（assets/items/icons2d/teleporthome.dds，
 * tools/data/extract_recall_icon.py 转成 png）；键位字 B 取 Wiki「默认 B」（config/recall.json key）。
 * 回城中：图标上显示剩余秒数（起手 / 引导都算，文字，不是原版的施法进度条——原版进度条的图集没有提取，列在 README 缺项里）；不能回城（死亡）时变暗。
 */
export const RECALL_ICON = '/riot/hud/recall/teleporthome.png';
export const RECALL_SIZE = 34;
export class RecallButton {
  rect = { x: 0, y: 0, w: RECALL_SIZE, h: RECALL_SIZE };
  private icon!: Icon; private lbl!: Label;
  constructor(private ui: UiLayer) {}
  build(x: number, y: number) {
    this.rect = { x, y, w: RECALL_SIZE, h: RECALL_SIZE };
    new Panel(this.ui, { x: x - 2, y: y - 2, w: RECALL_SIZE + 4, h: RECALL_SIZE + 4 }, { radius: 3, border: 0x785a28, z: 2 });
    this.icon = new Icon(this.ui, this.rect, RECALL_ICON, 3);
    this.lbl = new Label(this.ui, x + RECALL_SIZE / 2, y + 8, '', { font: FONT_TITLE, size: 16, color: TEXT, anchorX: 'center', z: 6 });
    new Label(this.ui, x + 3, y + RECALL_SIZE + 2, RECALL_CFG.key.toUpperCase(), { font: FONT_TITLE, size: 12, color: GOLD, z: 6 });
    return this;
  }
  hit(px: number, py: number) { const r = this.rect; return px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h; }
  update(W: World, P: Unit) {
    const st = W.recall?.state(P) ?? null; const left = st ? Math.max(0, st.endAt - W.time) : 0;
    this.lbl.set(st ? (left >= 1 ? String(Math.ceil(left)) : left.toFixed(1)) : '');
    this.icon.setDim(!P.alive || !!st);
  }
}
