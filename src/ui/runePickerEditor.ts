import { Panel, Label, Button, FONT_TITLE, GOLD, GOLD_DIM, TEXT, TEXT_DIM, type UiLayer, type UiNode } from './ui';
import { KEYSTONES, RUNE_PATHS, PATH_ZH, PATH_COLOR, RUNE_INFO, pathSlots, type RunePage, type RunePath, type RuneInfo } from '../game/sim/runeCatalog';
import { MINORS } from '../game/sim/runeCatalog';

/**
 * 【已不在界面上使用：牵手 12-08 改成按定位选预设（src/ui/runePicker.ts）；本文件是 WR4 的逐格自定义编辑器，代码保留、不暴露，要恢复就把 front.ts 的 RunePicker 换回它】
 * gameplay1 B2 手游符文 WR4：选人界面的「符文」入口 + 选符文面板（参考英雄联盟手游：1 基石 + 主系 3 格 + 副系 1 格，无碎片）。
 * 图标一律占位：纯色圆 + 一个字（不下载任何素材）；颜色 = 所属系（基石统一米色）。未实现的符文灰色、标「未实现」，可选但无效果。
 * 只管界面状态；选好的页经 onChange 交给 FrontFlow（存 localStorage / 联机报房主），开局时由 gameApp 走 World.runes.configure。
 */
export interface RunePickerEditorOpts {
  x: number; y: number; s: number; z?: number;
  /** 当前页（null = 推荐页，跟随英雄） */
  page: RunePage | null;
  /** 当前英雄的推荐页（没有 = null） */
  recommended: () => RunePage | null;
  onChange: (p: RunePage | null) => void;
}
const FALLBACK: RunePage = { keystone: 'Electrocute', primary: 'Domination', minors: ['CheapShot', 'ChainAssault', 'EyeballCollection'], secondary: 'Precision', secMinor: 'Brutal' };
const firstImpl = (p: RunePath, slot: number) => (pathSlots(p, slot).find(r => r.impl) ?? pathSlots(p, slot)[0]).id;
const firstOfPath = (p: RunePath) => (MINORS.find(r => r.path === p && r.impl) ?? MINORS.find(r => r.path === p)!).id;
const clone = (p: RunePage): RunePage => ({ keystone: p.keystone, primary: p.primary, minors: [p.minors[0], p.minors[1], p.minors[2]] as RunePage['minors'], secondary: p.secondary, secMinor: p.secMinor });
const DARK = 0x1e2328;

/** 一个占位图标：纯色圆 + 一个字（+ 可选名字） */
class Dot {
  bg: Panel; ch: Label; name?: Label; btn: Button; tag?: Label;
  constructor(ui: UiLayer, public info: RuneInfo, x: number, y: number, s: number, z: number, onClick: () => void, names: boolean, cellW: number) {
    const col = info.impl ? PATH_COLOR[info.path] : 0x55575c;
    this.bg = new Panel(ui, { x, y, w: s, h: s }, { radius: s / 2, top: col, bottom: col, border: DARK, borderW: 2, alpha: 1, z });
    const fs = Math.max(11, Math.round(s * 0.45));
    this.ch = new Label(ui, x + s / 2, y + s / 2 - fs * 0.62, info.short, { size: fs, color: 0x10141a, anchorX: 'center', z: z + 1 });
    if (names) this.name = new Label(ui, x + s / 2, y + s + 2, info.zh, { size: 10, color: TEXT_DIM, anchorX: 'center', maxWidth: cellW, z: z + 1 });
    if (!info.impl) this.tag = new Label(ui, x + s / 2, y + s / 2 + fs * 0.45, '未实现', { size: 8, color: 0xe0e0e0, anchorX: 'center', z: z + 2 });
    this.btn = new Button(ui, { x: x - 2, y: y - 2, w: s + 4, h: s + 4 }, '', onClick, { snd: 'grid', z: z + 3 }); this.btn.panel.mesh.visible = false;
  }
  nodes(): UiNode[] { return [this.bg, this.ch, this.btn, ...(this.name ? [this.name] : []), ...(this.tag ? [this.tag] : [])]; }
  set(sel: boolean) { const col = this.info.impl ? PATH_COLOR[this.info.path] : 0x55575c; this.bg.setColors(col, col, sel ? GOLD : DARK); this.bg.mat.uniforms.uBorderW.value = sel ? 3 : 2; this.bg.mat.uniforms.uAlpha.value = sel ? 1 : 0.55; this.name?.setColor(sel ? TEXT : TEXT_DIM); }
}

export class RunePickerEditor {
  /** null = 推荐页 */
  custom: RunePage | null; open = false; enabled = true;
  private entryBg: Panel; private entryCh: Label; private entryLbl: Label; private entry: Button;
  private pop: UiNode[] = []; private dyn: UiNode[] = []; private keyDots: Dot[] = []; private desc: Label; private sub: Label;
  private priTabs = new Map<RunePath, Button>(); private secTabs: Button[] = [];
  private parent: any;
  private L!: { rx: number; ry: number; rw: number; s: number; zp: number; s2: number };
  constructor(private ui: UiLayer, private o: RunePickerEditorOpts) {
    this.custom = o.page ? clone(o.page) : null; const z = o.z ?? 10; const s = o.s; this.parent = (ui as any).parent; // 面板里动态重建的节点也挂在同一屏下
    this.entryBg = new Panel(ui, { x: o.x, y: o.y, w: s, h: s }, { radius: s / 2, top: PATH_COLOR.Keystone, bottom: PATH_COLOR.Keystone, border: 0x785a28, borderW: 2, alpha: 1, z: z - 1 });
    this.entryCh = new Label(ui, o.x + s / 2, o.y + s / 2 - s * 0.28, '', { size: Math.round(s * 0.45), color: 0x10141a, anchorX: 'center', z: z + 1 });
    this.entryLbl = new Label(ui, o.x + s / 2, o.y - 14, '符文', { size: 11, color: GOLD, anchorX: 'center', z: z + 1 });
    this.entry = new Button(ui, { x: o.x, y: o.y, w: s, h: s }, '', () => this.toggle(), { snd: 'grid', z }); this.entry.panel.mesh.visible = false;
    // ---- 面板 ----
    const F = ui.fullRect(); const W = ui.width, H = ui.height; const zp = z + 40;
    const pw = Math.min(W - 12, 780), ph = Math.min(H - 12, 400), px = (W - pw) / 2, py = (H - ph) / 2;
    const ps = Math.max(22, Math.min(40, Math.floor((ph - 250) / 4)));
    const catcher = new Button(ui, F, '', () => this.close(), { z: zp - 1 }); catcher.panel.mesh.visible = false; this.pop.push(catcher);
    this.pop.push(new Panel(ui, { x: px, y: py, w: pw, h: ph }, { radius: 4, top: 0x0a1428, bottom: 0x010a13, border: GOLD, borderW: 1.5, alpha: 0.97, z: zp }));
    const base = new Button(ui, { x: px, y: py, w: pw, h: ph }, '', () => {}, { z: zp }); base.panel.mesh.visible = false; this.pop.push(base);
    this.pop.push(new Label(ui, px + 12, py + 8, '符文（参考英雄联盟手游 7.3g · 图标为占位）', { font: FONT_TITLE, size: 14, color: GOLD, z: zp + 2 }));
    this.sub = new Label(ui, px + pw - 12, py + 10, '', { size: 12, color: TEXT_DIM, anchorX: 'right', z: zp + 2 }); this.pop.push(this.sub);
    // 左：基石 4 列
    const cw = ps + 14, ch = ps + 28, lx = px + 12, ly = py + 34;
    this.pop.push(new Label(ui, lx, ly, '基石', { size: 12, color: TEXT, z: zp + 2 }));
    KEYSTONES.forEach((k, i) => { const d = new Dot(ui, k, lx + (i % 4) * cw + 7, ly + 18 + Math.floor(i / 4) * ch, ps, zp + 2, () => this.edit(p => { p.keystone = k.id; }, k), true, cw); this.keyDots.push(d); this.pop.push(...d.nodes()); });
    const leftW = 4 * cw + 12, dy = ly + 18 + 4 * ch;
    this.desc = new Label(ui, lx, Math.min(dy, py + ph - 70), '', { size: 11, color: TEXT_DIM, maxWidth: leftW - 8, z: zp + 2 }); this.pop.push(this.desc);
    // 右：主系 / 副系
    const rx = px + leftW + 18, rw = pw - leftW - 30; let ry = py + 34;
    this.pop.push(new Label(ui, rx, ry + 4, '主系', { size: 12, color: TEXT, z: zp + 2 }));
    const tw = Math.min(70, (rw - 40) / 4 - 6);
    RUNE_PATHS.forEach((p, i) => { const b = new Button(ui, { x: rx + 40 + i * (tw + 6), y: ry, w: tw, h: 24 }, PATH_ZH[p], () => this.setPrimary(p), { snd: 'grid', size: 13, z: zp + 3 }); this.priTabs.set(p, b); this.pop.push(b); });
    ry += 30; const s2 = Math.max(20, Math.min(ps, Math.floor(rw / 11) - 14));
    this.L = { rx, ry, rw, s: ps, zp, s2 };
    // 底：推荐页 / 确定
    const bw = 96; this.pop.push(new Button(ui, { x: px + pw - 2 * bw - 20, y: py + ph - 36, w: bw, h: 28 }, '推荐页', () => this.useRecommended(), { snd: 'grid', size: 13, z: zp + 3 }));
    this.pop.push(new Button(ui, { x: px + pw - bw - 12, y: py + ph - 36, w: bw, h: 28 }, '确定', () => this.close(), { snd: 'grid', size: 13, z: zp + 3 }));
    this.sync(); this.close();
  }
  /** 当前生效的页：自选，否则推荐页（再没有 = 备用页，只用于界面显示） */
  page(): RunePage { return this.custom ?? this.o.recommended() ?? FALLBACK; }
  /** 英雄变了 / 外部改了：刷新入口和面板 */
  sync() {
    const p = this.page(); const k = RUNE_INFO[p.keystone]; this.entryCh.set(this.o.recommended() || this.custom ? k.short : '无');
    this.entryLbl.set(this.custom ? '符文·自选' : '符文·推荐');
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
    this.clearDyn(); const p = this.page(); const { rx, rw, s, zp, s2 } = this.L; let ry = this.L.ry; const ui = this.ui;
    this.sub.set(this.custom ? '自选页（本模式记住）' : this.o.recommended() ? '推荐页（随英雄，wildriftalpha，推测）' : '这个英雄没有手游推荐页（不带符文）');
    this.keyDots.forEach(d => d.set(d.info.id === p.keystone));
    this.priTabs.forEach((b, k) => b.setActive(k === p.primary));
    const cw = s + 26;
    for (let slot = 1; slot <= 3; slot++) {
      this.dyn.push(new Label(ui, rx, ry + s / 2 - 8, `第${slot}格`, { size: 11, color: TEXT_DIM, z: zp + 2 }));
      pathSlots(p.primary, slot).forEach((r, i) => { const d = new Dot(ui, r, rx + 44 + i * cw, ry, s, zp + 2, () => this.edit(q => { q.minors[slot - 1] = r.id; }, r), true, cw); d.set(p.minors[slot - 1] === r.id); this.dyn.push(...d.nodes()); });
      ry += s + 26;
    }
    this.dyn.push(new Label(ui, rx, ry + 4, '副系', { size: 12, color: TEXT, z: zp + 2 }));
    const others = RUNE_PATHS.filter(x => x !== p.primary); const tw = Math.min(70, (rw - 40) / 4 - 6);
    others.forEach((x, i) => { const b = new Button(ui, { x: rx + 40 + i * (tw + 6), y: ry, w: tw, h: 24 }, PATH_ZH[x], () => this.setSecondary(x), { snd: 'grid', size: 13, z: zp + 3 }); b.setActive(x === p.secondary); this.dyn.push(b); });
    ry += 30; const c2 = s2 + 14;
    MINORS.filter(r => r.path === p.secondary).forEach((r, i) => { const d = new Dot(ui, r, rx + (i % 11) * c2 + 4, ry + Math.floor(i / 11) * (s2 + 24), s2, zp + 2, () => this.edit(q => { q.secMinor = r.id; }, r), true, c2); d.set(p.secMinor === r.id); this.dyn.push(...d.nodes()); });
    this.raise();
  }
  private show(r: RuneInfo) { this.desc.set(`${r.zh}（${r.en}）${r.path === 'Keystone' ? '' : ' · ' + PATH_ZH[r.path as RunePath]}\n${r.desc}${r.impl ? '' : '\n本版没有实现：可选，但没有效果。'}`); }
  private edit(f: (p: RunePage) => void, r: RuneInfo) { if (!this.enabled) return; const p = clone(this.page()); f(p); this.custom = p; this.show(r); this.o.onChange(clone(p)); this.sync(); this.rebuild(); }
  private setPrimary(x: RunePath) {
    this.edit(p => { if (p.primary === x) return; p.primary = x; p.minors = [firstImpl(x, 1), firstImpl(x, 2), firstImpl(x, 3)] as RunePage['minors'];
      if (p.secondary === x) { p.secondary = RUNE_PATHS.find(y => y !== x)!; p.secMinor = firstOfPath(p.secondary); } }, { id: x, en: x, zh: PATH_ZH[x], short: '', path: x, slot: 0, impl: true, desc: '主系：选 3 个小符文（每格一个）。' });
  }
  private setSecondary(x: RunePath) { this.edit(p => { if (p.secondary === x) return; p.secondary = x; p.secMinor = firstOfPath(x); }, { id: x, en: x, zh: PATH_ZH[x], short: '', path: x, slot: 0, impl: true, desc: '副系：任选该系 1 个小符文。' }); }
  private useRecommended() { this.custom = null; this.desc.set('已改回推荐页：随所选英雄变化。'); this.o.onChange(null); this.sync(); this.rebuild(); }
}
