import { Panel, Label, Icon, Button, FONT_TITLE, GOLD, GOLD_DIM, TEXT, TEXT_DIM, type UiLayer, type UiNode } from './ui';
import { pickSlot, type SumPick } from '../app/sumLoadout';

/**
 * gap 召唤师技能 B7：选人界面的召唤师技能两格（D / F）+ 选择面板（同原版客户端：点一格弹出全部可选技能，
 * 选了另一格已有的技能 = 两格互换）。桌面大乱斗 / 峡谷、手机大乱斗共用；位置和尺寸由调用方给。
 */
export interface SumChoice { id: string; name: string; icon: string }
export interface SumPickerOpts {
  x: number; y: number; s: number; gap: number; choices: SumChoice[]; pick: SumPick; onChange: (p: SumPick) => void;
  /** 面板：左上角 + 每格边长 + 列数（面板在两格上方弹出，调用方保证不出屏） */
  pop: { x: number; y: number; s: number; cols: number }; z?: number; names?: boolean;
}
export class SumPicker {
  pick: SumPick; open: -1 | 0 | 1 = -1; enabled = true;
  slots: { btn: Button; ic: Icon; key: Label }[];
  private pop: UiNode[] = []; private popBtns: { btn: Button; id: string; fr: Panel }[] = []; private popTitle: Label;
  constructor(private ui: UiLayer, private o: SumPickerOpts) {
    this.pick = [o.pick[0], o.pick[1]]; const z = o.z ?? 10;
    this.slots = ([0, 1] as const).map(k => {
      const x = o.x + k * (o.s + o.gap);
      new Panel(ui, { x: x - 2, y: o.y - 2, w: o.s + 4, h: o.s + 4 }, { radius: 3, top: 0x010a13, bottom: 0x010a13, border: 0x785a28, borderW: 1.5, alpha: 1, z: z - 1 });
      const btn = new Button(ui, { x, y: o.y, w: o.s, h: o.s }, '', () => this.toggle(k), { snd: 'grid', z }); btn.panel.mesh.visible = false;
      const ic = new Icon(ui, { x, y: o.y, w: o.s, h: o.s }, null, z + 1);
      const key = new Label(ui, x + o.s - 3, o.y + o.s - 15, k === 0 ? 'D' : 'F', { font: FONT_TITLE, size: 12, color: GOLD, anchorX: 'right', z: z + 2 });
      return { btn, ic, key };
    });
    const P = o.pop, n = o.choices.length, rows = Math.ceil(n / P.cols), cell = P.s + (o.names ? 18 : 6);
    const pw = P.cols * (P.s + 6) + 10, ph = rows * cell + 34; const zp = z + 30; // 面板压在交换请求弹窗（z 30–33）之上
    // 面板打开时点面板外 = 关掉（透明的整屏按钮，只在打开时可点；同原版点空白处收起）
    const catcher = new Button(ui, ui.fullRect(), '', () => this.close(), { z: zp - 1 }); catcher.panel.mesh.visible = false; this.pop.push(catcher);
    this.pop.push(new Panel(ui, { x: P.x, y: P.y, w: pw, h: ph }, { radius: 4, top: 0x0a1428, bottom: 0x010a13, border: GOLD, borderW: 1.5, alpha: 0.97, z: zp }));
    this.pop.push(new Button(ui, { x: P.x, y: P.y, w: pw, h: ph }, '', () => {}, { z: zp })); (this.pop[this.pop.length - 1] as Button).panel.mesh.visible = false; // 面板底：点到格子之间的空隙不关
    this.popTitle = new Label(ui, P.x + pw / 2, P.y + 8, '', { size: 13, color: TEXT, anchorX: 'center', z: zp + 2 }); this.pop.push(this.popTitle);
    o.choices.forEach((c, i) => {
      const x = P.x + 8 + (i % P.cols) * (P.s + 6), y = P.y + 30 + Math.floor(i / P.cols) * cell;
      const fr = new Panel(ui, { x: x - 2, y: y - 2, w: P.s + 4, h: P.s + 4 }, { radius: 2, top: 0x010a13, bottom: 0x010a13, border: GOLD_DIM, borderW: 1, alpha: 1, z: zp + 1 });
      const ic = new Icon(ui, { x, y, w: P.s, h: P.s }, c.icon || null, zp + 2);
      const btn = new Button(ui, { x, y, w: P.s, h: P.s }, '', () => this.choose(c.id), { snd: 'grid', z: zp + 3 }); btn.panel.mesh.visible = false;
      this.pop.push(fr, ic, btn); this.popBtns.push({ btn, id: c.id, fr });
      if (o.names) this.pop.push(new Label(ui, x + P.s / 2, y + P.s + 2, c.name, { size: 12, color: TEXT_DIM, anchorX: 'center', z: zp + 2 }));
    });
    this.setPick(this.pick); this.close();
  }
  private icon(id: string) { return this.o.choices.find(c => c.id === id)?.icon ?? ''; }
  name(id: string) { return this.o.choices.find(c => c.id === id)?.name ?? id; }
  setPick(p: SumPick) { this.pick = [p[0], p[1]]; this.slots.forEach((s, k) => { const u = this.icon(p[k]); if (u) s.ic.setUrl(u); s.ic.setVisible(!!u); }); this.refreshPop(); }
  setEnabled(e: boolean) { if (this.enabled === e) return; this.enabled = e; this.slots.forEach(s => { s.btn.setEnabled(e); s.ic.setDim(!e); }); if (!e) this.close(); }
  toggle(k: 0 | 1) {
    if (!this.enabled) return; if (this.open === k) return this.close(); this.open = k; this.pop.forEach(n => n.setVisible(true));
    // 命中按「后建的优先」：面板画在交换请求弹窗之上，点击也要在它之上 → 打开时把面板的按钮挪到按钮表末尾（保持面板内部的先后）
    const mine = this.pop.filter((n): n is Button => n instanceof Button); const set = new Set<Button>(mine);
    this.ui.buttons = [...this.ui.buttons.filter(b => !set.has(b)), ...mine]; this.refreshPop();
  }
  close() { this.open = -1; this.pop.forEach(n => n.setVisible(false)); this.slots.forEach(s => s.btn.setActive(false)); }
  private refreshPop() {
    const k = this.open; if (k === -1) return; this.popTitle.set(`选择召唤师技能 ${k === 0 ? 'D' : 'F'}：${this.name(this.pick[k])}`);
    this.slots.forEach((s, i) => s.btn.setActive(i === k));
    this.popBtns.forEach(b => b.fr.setColors(0x010a13, 0x010a13, b.id === this.pick[k] ? GOLD : b.id === this.pick[1 - k] ? 0x0a96aa : GOLD_DIM));
  }
  private choose(id: string) { const k = this.open; if (k === -1 || !this.enabled) return; const p = pickSlot(this.pick, k, id); this.close(); this.setPick(p); this.o.onChange(p); }
}
