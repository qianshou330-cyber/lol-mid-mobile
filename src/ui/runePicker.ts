import { Panel, Label, Button, Icon, FONT_TITLE, GOLD, TEXT, TEXT_DIM, type UiLayer, type UiNode } from './ui';
import { PATH_ZH, PATH_COLOR, RUNE_INFO, type RunePage, type RuneInfo } from '../game/sim/runeCatalog';
import { RUNE_CLASSES, CLASS_ZH, presetPage, classOfPage, type RuneClass } from '../game/sim/runePresets';

/**
 * gameplay1 B2 手游符文：选人界面的「符文」入口 + 选预设面板（牵手 12-08：「射手推荐符文 战士推荐符文 法师推荐符文 系统自动组合搭配好」）。
 * 6 个定位（射手 / 战士 / 法师 / 坦克 / 刺客 / 辅助）各一页配好的符文（1 基石 + 主系 3 格 + 副系 1 格，手游 7.3g，无碎片），玩家点一下就选好；
 * 不点 = 自动按所选英雄的定位用对应预设（推荐）。逐格自定义编辑器已拿掉（代码留在 runePickerEditor.ts，不暴露）。
 * 图标一律占位：纯色圆 + 一个字（不下载任何素材）；颜色 = 所属系（基石统一米色）。
 * 只管界面状态；选好的页经 onChange 交给 FrontFlow（存 localStorage / 联机报房主），开局时由 gameApp 走 World.runes.configure。
 */
export interface RunePickerOpts {
  x: number; y: number; s: number; z?: number;
  /** 当前页（null = 推荐 = 跟随英雄定位） */
  page: RunePage | null;
  /** 当前英雄的推荐页（没有 = null） */
  recommended: () => RunePage | null;
  onChange: (p: RunePage | null) => void;
  /** release_full P1-4：峡谷手机（frontWR 选英雄 / 备战）按手游原版单行横排「符文圆键 : 基石符文 + 两个召唤师技能」——
   *  入口 (x, y, s) 画成金边暗底圆键（符文页图标），右边三点分隔，再右边 keyX 处画基石符文圆（直径 keyS，点它同样打开面板）；不写「符文·推荐」字。不传 = 原样 */
  wr?: { keyX: number; keyS: number };
}
const RUNE_GLYPH = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 64 64" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M32 12v30M25 20h14M27 42h10l-5 9z" stroke="#e6cf96" stroke-width="4.5"/><path d="M15 26a17 17 0 0 1 8-10M49 38a17 17 0 0 1-8 10" stroke="#e6cf96" stroke-width="3.6"/><path d="m12 21 3 6 6-2M52 43l-3-6-6 2" stroke="#e6cf96" stroke-width="3.6"/></svg>');
const FALLBACK: RunePage = presetPage('Marksman');
const clone = (p: RunePage): RunePage => ({ keystone: p.keystone, primary: p.primary, minors: [p.minors[0], p.minors[1], p.minors[2]] as RunePage['minors'], secondary: p.secondary, secMinor: p.secMinor });
const DARK = 0x1e2328;

/** 一个占位图标：纯色圆 + 一个字（+ 名字） */
class Dot {
  bg: Panel; ch: Label; name?: Label; btn: Button;
  constructor(ui: UiLayer, public info: RuneInfo, x: number, y: number, s: number, z: number, onClick: () => void, cellW: number) {
    const col = PATH_COLOR[info.path];
    this.bg = new Panel(ui, { x, y, w: s, h: s }, { radius: s / 2, top: col, bottom: col, border: DARK, borderW: 2, alpha: 1, z });
    const fs = Math.max(11, Math.round(s * 0.45));
    this.ch = new Label(ui, x + s / 2, y + s / 2 - fs * 0.62, info.short, { size: fs, color: 0x10141a, anchorX: 'center', z: z + 1 });
    this.name = new Label(ui, x + s / 2, y + s + 2, info.zh, { size: 10, color: TEXT, anchorX: 'center', maxWidth: cellW, z: z + 1 });
    this.btn = new Button(ui, { x: x - 2, y: y - 2, w: s + 4, h: s + 4 }, '', onClick, { snd: 'grid', z: z + 3 }); this.btn.panel.mesh.visible = false;
  }
  nodes(): UiNode[] { return [this.bg, this.ch, this.btn, ...(this.name ? [this.name] : [])]; }
}

export class RunePicker {
  /** null = 推荐（跟随英雄定位） */
  custom: RunePage | null; open = false; enabled = true;
  private entryBg: Panel; private entryCh: Label; private entryLbl: Label; private entry: Button;
  private pop: UiNode[] = []; private dyn: UiNode[] = []; private desc: Label; private sub: Label;
  private cards = new Map<RuneClass, Button>(); private recBtn!: Button;
  private parent: any; private wrHide = false; private keyIc: Icon | null = null; private keyBg: Panel | null = null; private keyUrl = '';
  private L!: { dx: number; dy: number; dw: number; s: number; zp: number };
  constructor(private ui: UiLayer, private o: RunePickerOpts) {
    this.custom = o.page ? clone(o.page) : null; const z = o.z ?? 10; const s = o.s; this.parent = (ui as any).parent; // 面板里动态重建的节点也挂在同一屏下
    this.entryBg = new Panel(ui, { x: o.x, y: o.y, w: s, h: s }, { radius: s / 2, top: PATH_COLOR.Keystone, bottom: PATH_COLOR.Keystone, border: 0x785a28, borderW: 2, alpha: 1, z: z - 1 });
    this.entryCh = new Label(ui, o.x + s / 2, o.y + s / 2 - s * 0.28, '', { size: Math.round(s * 0.45), color: 0x10141a, anchorX: 'center', z: z + 1 });
    this.entryLbl = new Label(ui, o.x + s / 2, o.y - 14, '符文', { size: 11, color: GOLD, anchorX: 'center', z: z + 1 });
    this.entry = new Button(ui, { x: o.x, y: o.y, w: s, h: s }, '', () => this.toggle(), { snd: 'grid', z }); this.entry.panel.mesh.visible = false;
    if (o.wr) { // release_full P1-4：手游单行横排
      const W = o.wr, cy = o.y + s / 2, ks = W.keyS;
      this.entryBg.setColors?.(0x0d151d, 0x05090e, 0xb39257); new Icon(ui, { x: o.x + s * 0.2, y: o.y + s * 0.2, w: s * 0.6, h: s * 0.6 }, RUNE_GLYPH, z + 1, { noSkel: true });
      const dx = o.x + s + (W.keyX - ks / 2 - o.x - s) / 2, dr = Math.max(1.2, s * 0.045); for (const k of [-1, 0, 1]) new Panel(ui, { x: dx - dr, y: cy + k * s * 0.15 - dr, w: 2 * dr, h: 2 * dr }, { radius: dr, top: 0x8c8f96, bottom: 0x6c6f76, border: 0, borderW: 0, alpha: 0.9, z });
      this.keyBg = new Panel(ui, { x: W.keyX - ks / 2, y: cy - ks / 2, w: ks, h: ks }, { radius: ks / 2, top: 0xe2702e, bottom: 0x6e1a0a, border: 0xd9b45c, borderW: 1.5, alpha: 1, z: z - 1 });
      // pixel_fix_v5：基石圆里放原版基石图标（/ref/wr/runes/<id>.png，运行时素材不进 git），贴图到了才显示并藏掉「节」这类占位单字；缺图仍是橙底单字
      this.keyIc = new Icon(ui, { x: W.keyX - ks * 0.47, y: cy - ks * 0.47, w: ks * 0.94, h: ks * 0.94 }, null, z + 1, { noSkel: true, fit: 'contain' }); this.keyIc.mesh.visible = false;
      this.entryCh.move(W.keyX, cy - ks * 0.29); this.entryCh.text.fontSize = Math.round(ks * 0.5); this.entryCh.setColor(0xfff1d2); this.entryLbl.setVisible(false); this.wrHide = true;
      const kb = new Button(ui, { x: W.keyX - Math.max(44, ks) / 2, y: cy - Math.max(44, ks) / 2, w: Math.max(44, ks), h: Math.max(44, ks) }, '', () => this.toggle(), { snd: 'grid', z }); kb.panel.mesh.visible = false;
    }
    // ---- 面板 ----
    const F = ui.fullRect(); const W = ui.width, H = ui.height; const zp = z + 40;
    const pw = Math.min(W - 12, 780), ph = Math.min(H - 12, 330), px = (W - pw) / 2, py = (H - ph) / 2;
    const catcher = new Button(ui, F, '', () => this.close(), { z: zp - 1 }); catcher.panel.mesh.visible = false; this.pop.push(catcher);
    this.pop.push(new Panel(ui, { x: px, y: py, w: pw, h: ph }, { radius: 4, top: 0x0a1428, bottom: 0x010a13, border: GOLD, borderW: 1.5, alpha: 0.97, z: zp }));
    const base = new Button(ui, { x: px, y: py, w: pw, h: ph }, '', () => {}, { z: zp }); base.panel.mesh.visible = false; this.pop.push(base);
    this.pop.push(new Label(ui, px + 12, py + 8, '符文：按定位选一套（参考英雄联盟手游 7.3g · 图标为占位）', { font: FONT_TITLE, size: 14, color: GOLD, z: zp + 2 }));
    this.sub = new Label(ui, px + 12, py + 30, '', { size: 12, color: TEXT_DIM, maxWidth: pw - 24, z: zp + 2 }); this.pop.push(this.sub);
    // 左：6 个定位（2 列 × 3 行）；右：所选定位的符文清单
    const cw = 150, chh = 56, lx = px + 12, ly = py + 56;
    RUNE_CLASSES.forEach((c, i) => {
      const x = lx + (i % 2) * (cw + 8), y = ly + Math.floor(i / 2) * (chh + 8);
      const b = new Button(ui, { x, y, w: cw, h: chh }, '', () => this.pick(c), { snd: 'grid', z: zp + 3 }); this.cards.set(c, b); this.pop.push(b);
      this.pop.push(new Label(ui, x + 12, y + 8, CLASS_ZH[c], { font: FONT_TITLE, size: 18, color: TEXT, z: zp + 5 }));
      const k = RUNE_INFO[presetPage(c).keystone]; this.pop.push(new Label(ui, x + 12, y + 32, k.zh, { size: 12, color: TEXT_DIM, z: zp + 5 }));
      const dot = new Panel(ui, { x: x + cw - 38, y: y + 12, w: 28, h: 28 }, { radius: 14, top: PATH_COLOR.Keystone, bottom: PATH_COLOR.Keystone, border: DARK, borderW: 2, alpha: 1, z: zp + 5 }); this.pop.push(dot);
      this.pop.push(new Label(ui, x + cw - 24, y + 12 + 14 - 6.5, k.short, { size: 13, color: 0x10141a, anchorX: 'center', z: zp + 6 }));
    });
    const dx = lx + 2 * (cw + 8) + 10, dw = px + pw - dx - 12; this.L = { dx, dy: py + 56, dw, s: Math.max(26, Math.min(36, Math.floor(dw / 5.2) - 10)), zp };
    this.desc = new Label(ui, dx, py + ph - 76, '', { size: 11, color: TEXT_DIM, maxWidth: dw, z: zp + 2 }); this.pop.push(this.desc);
    // 底：跟随英雄 / 确定
    this.recBtn = new Button(ui, { x: px + pw - 2 * 130 - 20, y: py + ph - 36, w: 130, h: 28 }, '按英雄自动', () => this.useRecommended(), { snd: 'grid', size: 13, z: zp + 3 }); this.pop.push(this.recBtn);
    this.pop.push(new Button(ui, { x: px + pw - 96 - 12, y: py + ph - 36, w: 96, h: 28 }, '确定', () => this.close(), { snd: 'grid', size: 13, z: zp + 3 }));
    this.sync(); this.close();
  }
  /** 当前生效的页：自选定位，否则英雄定位的预设（再没有 = 备用页，只用于界面显示） */
  page(): RunePage { return this.custom ?? this.o.recommended() ?? FALLBACK; }
  private cls(): RuneClass | null { return classOfPage(this.page()); }
  /** 英雄变了 / 外部改了：刷新入口和面板 */
  sync() {
    const p = this.page(); const k = RUNE_INFO[p.keystone]; this.entryCh.set(this.o.recommended() || this.custom ? k.short : '无');
    if (this.keyIc) { const has = !!(this.o.recommended() || this.custom); const url = has ? `/ref/wr/runes/${p.keystone}.png` : ''; if (url !== this.keyUrl) { this.keyUrl = url; const ic = this.keyIc; ic.mesh.visible = false; this.entryCh.setVisible(true); this.keyBg?.setColors?.(0xe2702e, 0x6e1a0a, 0xd9b45c);
      if (url) this.ui.tex(url, () => { if (this.keyUrl !== url) return; ic.setUrl(url); ic.mesh.visible = true; this.entryCh.setVisible(false); this.keyBg?.setColors?.(0x10161e, 0x06090d, 0xb39257); }); } }
    const c = this.cls(); this.entryLbl.set(this.wrHide ? '' : this.custom ? `符文·${c ? CLASS_ZH[c] : '自选'}` : '符文·推荐');
    if (this.open) this.rebuild();
  }
  setEnabled(e: boolean) { if (this.enabled === e) return; this.enabled = e; this.entry.setEnabled(e); if (!e) this.close(); }
  toggle() { if (!this.enabled) return; if (this.open) return this.close(); this.open = true; this.pop.forEach(n => n.setVisible(true)); this.rebuild(); }
  close() { this.open = false; this.pop.forEach(n => n.setVisible(false)); this.clearDyn(); }
  private clearDyn() { for (const n of this.dyn) n.remove(); this.dyn = []; }
  private raise() { const mine = [...this.pop, ...this.dyn].filter((n): n is Button => n instanceof Button); const set = new Set<Button>(mine); this.ui.buttons = [...this.ui.buttons.filter(b => !set.has(b)), ...mine]; }
  private rebuild() {
    const prevParent = (this.ui as any).parent; (this.ui as any).parent = this.parent; try { this.rebuildIn(); } finally { (this.ui as any).parent = prevParent; }
  }
  private rebuildIn() {
    this.clearDyn(); const p = this.page(); const c = this.cls(); const { dx, dy, dw, s, zp } = this.L; const ui = this.ui; const rec = this.o.recommended(); const rc = classOfPage(rec);
    this.sub.set(this.custom ? `已选：${c ? CLASS_ZH[c] : '自选'}预设（本模式记住；想跟英雄走点「按英雄自动」）` : rec ? `按英雄自动：${rc ? CLASS_ZH[rc] : ''}预设（wildriftalpha，推测）；点左边任意定位可以换` : '这个英雄没有定位预设（不带符文）');
    this.cards.forEach((b, k) => b.setActive(k === c));
    this.recBtn.setActive(!this.custom);
    // 右：清单
    this.dyn.push(new Label(ui, dx, dy - 4, `${c ? CLASS_ZH[c] : ''}预设`, { font: FONT_TITLE, size: 15, color: GOLD, z: zp + 2 }));
    const cell = Math.floor(dw / 4); let y = dy + 24;
    this.dyn.push(new Label(ui, dx, y + s / 2 - 7, '基石', { size: 11, color: TEXT_DIM, z: zp + 2 }));
    this.dot(RUNE_INFO[p.keystone], dx + 44, y, s, cell); y += s + 22;
    this.dyn.push(new Label(ui, dx, y + s / 2 - 7, `主系·${PATH_ZH[p.primary]}`, { size: 11, color: TEXT_DIM, z: zp + 2 }));
    p.minors.forEach((id, i) => this.dot(RUNE_INFO[id], dx + 44 + i * cell + 40, y, s, cell)); y += s + 22;
    this.dyn.push(new Label(ui, dx, y + s / 2 - 7, `副系·${PATH_ZH[p.secondary]}`, { size: 11, color: TEXT_DIM, z: zp + 2 }));
    this.dot(RUNE_INFO[p.secMinor], dx + 44 + 40, y, s, cell);
    this.raise();
  }
  private dot(r: RuneInfo, x: number, y: number, s: number, cell: number) { const d = new Dot(this.ui, r, x, y, s, this.L.zp + 2, () => this.show(r), cell); this.dyn.push(...d.nodes()); }
  private show(r: RuneInfo) { this.desc.set(`${r.zh}（${r.en}）${r.path === 'Keystone' ? '' : ' · ' + PATH_ZH[r.path as keyof typeof PATH_ZH]}\n${r.desc}`); }
  private pick(c: RuneClass) { if (!this.enabled) return; this.custom = presetPage(c); this.desc.set(''); this.o.onChange(clone(this.custom)); this.sync(); this.rebuild(); }
  private useRecommended() { this.custom = null; this.desc.set(''); this.o.onChange(null); this.sync(); this.rebuild(); }
}
