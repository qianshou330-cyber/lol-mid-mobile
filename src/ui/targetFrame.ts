/**
 * gap 第 6 项第 3 批：原版目标信息框（选中 / 悬停单位时屏幕上方出现）。
 * 布局 / UV：UI.wad lol/targetframe uibase + gameplay.targetframe.bin（config/targetframe_layout.json）。
 * 只读模拟状态，不写；复用 UnitOutlineInput 的 hover / selected，不重写点选。
 * 场景本身没有 Position / Anchor：屏幕位置见 targetFrameLayout()，标未核实。
 */
import * as THREE from 'three';
import { Icon, Label, Panel, Button, FONT_TITLE, FONT_CJK, GOLD, TEXT, placeHoverTip, type UiLayer, type Rect } from './ui';
import type { World, Unit } from '../game/sim/world';
import { collectBuffs, type BuffView } from './playerBuffs';
import layout from '../../config/targetframe_layout.json';

const SRC_W = 1600, SRC_H = 1200;
const E = (layout as any).elements as Record<string, any>;
const FONTS = (layout as any).fonts as Record<string, { size?: number; Color?: number[] }>;
const ATLAS = (layout as any).atlas.hud.url as string;
const ATLAS_S = (layout as any).atlas.hud.size[0] as number;
const BUFF = (layout as any).buffs as { posMax: number; negMax: number; cell: number[]; positiveRegion: any; negativeRegion: any; negativeGrid: { horizontalJustification?: number } };
const UNIT_ICONS = '/riot/ux/deathrecap/units';
const Z = 20;
const SCORE_H = 44; // gameApp 顶部比分底板高度（屏幕像素，不随 1600×1200 缩放）
/** 公告横幅主要区域下沿（1600×1200 源坐标，未核实）。
 *  文字 y=149，下划线底 198+57=255，默认/双杀/三杀背景底约 276–277，五杀背景底 37+291=328。
 *  目标框顶边放到其下，公告位置不动。 */
const ANNOUNCE_CLEAR_Y = 332;

function rgb(c?: number[]) { return c && c.length >= 3 ? (c[0] << 16) | (c[1] << 8) | c[2] : 0xffffff; }
function fontOf(name: string) { const f = FONTS[name]; return { size: f?.size ?? 12, color: rgb(f?.Color) }; }
function crop(uv: number[], res = ATLAS_S): [number, number, number, number] {
  return [uv[0] / res, uv[1] / res, uv[2] / res, uv[3] / res];
}

/** 屏幕坐标：水平居中，顶边在公告区域以下（并至少低于比分条）。场景无官方锚点，未核实。 */
export function targetFrameLayout(w: number, h: number) {
  const s = h / SRC_H;
  const fw = 417 * s;
  return { x: (w - fw) / 2, y: Math.max(SCORE_H, ANNOUNCE_CLEAR_Y * s), s, w: fw, h: 148 * s };
}

function el(key: string) { return E[key] ?? E['TargetFrame/' + key]; }
function local(ox: number, oy: number, s: number, pos?: number[], size?: number[]): Rect {
  const p = pos ?? [0, 0], sz = size ?? [1, 1];
  return { x: ox + p[0] * s, y: oy + p[1] * s, w: sz[0] * s, h: sz[1] * s };
}

export type ItemIconFn = (id: string) => string | null;

export function portraitOf(u: Unit): string | null {
  if (u.kind === 'champion') return (u.def?.dd?.icon as string | undefined) ?? null;
  const side = u.team === 100 ? 'blue' : 'red';
  if (u.kind === 'minion') {
    const file = ({ melee: `${side}melee`, ranged: `${side}range`, siege: `${side}mechcannon`, super: `${side}mechmelee` } as Record<string, string>)[u.sub];
    return file ? `${UNIT_ICONS}/${file}_square.png` : null;
  }
  if (u.kind === 'turret') return u.sub === 'shrine' ? `${UNIT_ICONS}/turret_purple_square.png` : `${UNIT_ICONS}/turret_${side}_square.png`;
  if (u.kind === 'inhibitor') return `${UNIT_ICONS}/inhibitor_${side}_square.png`;
  if (u.kind === 'nexus') return `${UNIT_ICONS}/nexus_${side}_square.png`;
  return null; // 野怪 / 守卫：本地没有原版 square 头像
}

function isAlly(u: Unit, me: Unit) { return u.team === me.team; }

class MeterFill {
  constructor(private icon: Icon, private full: Rect, private uv: number[]) {}
  set(ratio: number) {
    const f = Math.max(0, Math.min(1, ratio));
    const r = { ...this.full, w: Math.max(0.5, this.full.w * f) };
    const uv = this.uv;
    const u1 = uv[0] + (uv[2] - uv[0]) * f;
    this.icon.opts.crop = crop([uv[0], uv[1], u1, uv[3]]);
    this.icon.layout(r);
    this.icon.setVisible(f > 0.001);
  }
}

interface BuffCell {
  border: Icon; icon: Icon; stacks: Label; hit: Button; url: string; x: number; y: number;
}
interface ItemCell {
  bg: Icon; icon: Icon; count: Label;
}

export class TargetFrame {
  private root = new THREE.Group();
  private ox = 0; private oy = 0; private s = 1; private built = false; private bw = -1; private bh = -1;
  private chrome: Icon[] = [];
  private portrait!: Icon;
  private level!: Label;
  private hpFill!: MeterFill; private hpRed!: MeterFill;
  private hpBg!: Icon; private hpText!: Label; private hpTip!: Icon;
  private parFill!: MeterFill; private parEnergy!: MeterFill;
  private parBg!: Icon; private parText!: Label; private parTip!: Icon;
  private items: ItemCell[] = [];
  private pos: BuffCell[] = []; private neg: BuffCell[] = [];
  private statLabs: Record<string, Label> = {};
  private csIcon!: Icon; private csText!: Label;
  private kdaIcon!: Icon; private kdaText!: Label;
  private tipBg!: Panel; private tipTitle!: Label; private tipBody!: Label;
  private unit: Unit | null = null;

  constructor(private ui: UiLayer) { (ui.parent ?? ui.root).add(this.root); this.root.visible = false; }

  build(w: number, h: number) {
    const prev = this.ui.parent; this.ui.parent = this.root;
    try { this.buildInner(w, h); } finally { this.ui.parent = prev; }
    this.bw = w; this.bh = h;
    this.built = true; this.root.visible = false;
  }

  private ic(key: string, z: number, ox: number, oy: number, s: number): Icon | null {
    const e = el(key); if (!e?.uv || e.tex !== 'assets/ux/lol/clarity_hudatlas.tex') return null;
    const r = local(ox, oy, s, e.pos, e.size);
    const ic = new Icon(this.ui, r, ATLAS, Z + z, { crop: crop(e.uv, e.texRes?.[0] ?? ATLAS_S) });
    this.chrome.push(ic); return ic;
  }
  private lab(key: string, z: number, ox: number, oy: number, s: number): Label {
    const e = el(key); const f = fontOf(e?.font ?? 'HUD_StatsSmall');
    const r = local(ox, oy, s, e?.pos, e?.size);
    const center = e?.align === 1;
    const x = center ? r.x + r.w / 2 : r.x, y = r.y;
    return new Label(this.ui, x, y, '', { font: FONT_TITLE, size: Math.max(8, (f.size ?? 12) * s), color: f.color, anchorX: center ? 'center' : 'left', z: Z + z });
  }

  private buildInner(w: number, h: number) {
    const L = targetFrameLayout(w, h); this.ox = L.x; this.oy = L.y; this.s = L.s;
    const { ox, oy, s } = this;
    this.ic('TargetFrame/TargetBarFrame', 0, ox, oy, s);
    this.ic('TargetFrame/TargetBarPortraitFrame', 2, ox, oy, s);
    const port = el('TargetFrame/TargetPortrait');
    this.portrait = new Icon(this.ui, local(ox, oy, s, port.pos, port.size), null, Z + 1, { round: true, fit: 'cover' });
    this.level = this.lab('TargetFrame/TargetLevel', 4, ox, oy, s);

    this.hpBg = this.ic('TargetFrame/TargetHealthBar/TargetHP_Backdrop', 2, ox, oy, s)!;
    const hpG = el('TargetFrame/TargetHealthBar/TargetHP_BarTextureGreen');
    const hpR = el('TargetFrame/TargetHealthBar/TargetHP_BarTextureRed');
    const hpGi = new Icon(this.ui, local(ox, oy, s, hpG.pos, hpG.size), ATLAS, Z + 4, { crop: crop(hpG.uv) });
    const hpRi = new Icon(this.ui, local(ox, oy, s, hpR.pos, hpR.size), ATLAS, Z + 4, { crop: crop(hpR.uv) });
    this.hpFill = new MeterFill(hpGi, local(ox, oy, s, hpG.pos, hpG.size), hpG.uv);
    this.hpRed = new MeterFill(hpRi, local(ox, oy, s, hpR.pos, hpR.size), hpR.uv);
    this.hpText = this.lab('TargetFrame/TargetHealthBar/TargetHP_ValueText', 7, ox, oy, s);
    this.hpTip = this.ic('TargetFrame/TargetHealthBar/TargetHP_BarTip', 5, ox, oy, s)!;

    this.parBg = this.ic('TargetFrame/TargetPARBar/TargetPar_Backdrop', 2, ox, oy, s)!;
    const parB = el('TargetFrame/TargetPARBarSkins/TargetPar_BarTextureBlue');
    const parY = el('TargetFrame/TargetPARBarSkins/TargetPar_BarTextureYellow');
    const parBi = new Icon(this.ui, local(ox, oy, s, parB.pos, parB.size), ATLAS, Z + 4, { crop: crop(parB.uv) });
    const parYi = new Icon(this.ui, local(ox, oy, s, parY.pos, parY.size), ATLAS, Z + 4, { crop: crop(parY.uv) });
    this.parFill = new MeterFill(parBi, local(ox, oy, s, parB.pos, parB.size), parB.uv);
    this.parEnergy = new MeterFill(parYi, local(ox, oy, s, parY.pos, parY.size), parY.uv);
    this.parText = this.lab('TargetFrame/TargetPARBar/TargetPar_ValueText', 7, ox, oy, s);
    this.parTip = this.ic('TargetFrame/TargetPARBar/TargetPar_BarTip', 5, ox, oy, s)!;

    this.items = [];
    for (let i = 0; i < 7; i++) {
      const bg = this.ic(`TargetFrame/TargetInventory/TargetItem${i}_Backdrop`, 2, ox, oy, s)!;
      const ie = el(`TargetFrame/TargetInventory/TargetItem${i}_`);
      const icon = new Icon(this.ui, local(ox, oy, s, ie.pos, ie.size), null, Z + 3, { fit: 'cover' });
      const count = this.lab(`TargetFrame/TargetInventory/TargetItem${i}_Count`, 4, ox, oy, s);
      this.items.push({ bg, icon, count });
    }

    const mkBuff = (max: number, region: any, right: boolean): BuffCell[] => {
      const cells: BuffCell[] = [];
      const [cw, ch] = BUFF.cell;
      const cols = Math.max(1, Math.round((region.size[0] as number) / cw));
      const br = el('TargetFrame/TargetBuffTemplate/TargetBuffBorderPositive');
      const ic = el('TargetFrame/TargetBuffTemplate/TargetBuffIcon');
      const st = el('TargetFrame/TargetBuffTemplate/TargetBuffStacks');
      const dBr = [br.pos[0] - region.pos[0], br.pos[1] - region.pos[1]];
      const dIc = [ic.pos[0] - region.pos[0], ic.pos[1] - region.pos[1]];
      const dSt = [st.pos[0] - region.pos[0], st.pos[1] - region.pos[1]];
      for (let i = 0; i < max; i++) {
        const col = i % cols, row = Math.floor(i / cols);
        const cx = right ? (cols - 1 - col) * cw : col * cw;
        const cy = row * ch;
        const border = new Icon(this.ui, local(ox, oy, s, [region.pos[0] + cx + dBr[0], region.pos[1] + cy + dBr[1]], br.size), ATLAS, Z + 3, { crop: crop(br.uv) });
        const icon = new Icon(this.ui, local(ox, oy, s, [region.pos[0] + cx + dIc[0], region.pos[1] + cy + dIc[1]], ic.size), null, Z + 2, { fit: 'cover' });
        const stacks = new Label(this.ui, ox + (region.pos[0] + cx + dSt[0] + st.size[0] / 2) * s, oy + (region.pos[1] + cy + dSt[1]) * s, '', { font: FONT_TITLE, size: Math.max(8, (fontOf('HUD_CounterTiny').size) * s), color: fontOf('HUD_CounterTiny').color, anchorX: 'center', z: Z + 4 });
        const hitR = local(ox, oy, s, [region.pos[0] + cx, region.pos[1] + cy], [cw, ch]);
        const hit = new Button(this.ui, hitR, '', () => {}, { z: Z + 5, snd: null });
        hit.panel.mesh.visible = false;
        const cell: BuffCell = { border, icon, stacks, url: '', x: hitR.x, y: hitR.y, hit };
        border.setVisible(false); icon.setVisible(false); stacks.setVisible(false); hit.setVisible(false);
        cells.push(cell);
      }
      return cells;
    };
    this.pos = mkBuff(BUFF.posMax, BUFF.positiveRegion, false);
    this.neg = mkBuff(BUFF.negMax, BUFF.negativeRegion, (BUFF.negativeGrid?.horizontalJustification ?? 0) === 2);
    // 负面边框换红框贴图
    const negBr = el('TargetFrame/TargetBuffTemplate/TargetBuffBorderNegative');
    for (const c of this.neg) {
      c.border.opts.crop = crop(negBr.uv);
      c.border.layout(c.border.rect);
    }

    const statKeys = ['AD', 'AP', 'Armor', 'MR', 'AS', 'MS', 'AH', 'Crit'] as const;
    for (const k of statKeys) this.statLabs[k] = this.lab(`TargetFrame/TargetStats/Target${k}_Text`, 3, ox, oy, s);
    this.csIcon = this.ic('TargetFrame/TargetStats/Target_CS_Icon', 3, ox, oy, s)!;
    this.csText = this.lab('TargetFrame/TargetStats/Target_CS_Text', 3, ox, oy, s);
    // KDA 图标走 statspanel（缺），只画文字
    this.kdaIcon = this.ic('TargetFrame/TargetStats/Target_KDA_Icon', 3, ox, oy, s)!;
    this.kdaText = this.lab('TargetFrame/TargetStats/Target_KDA_Text', 3, ox, oy, s);

    this.tipBg = new Panel(this.ui, { x: 0, y: 0, w: 1, h: 1 }, { radius: 4, alpha: 0.94, z: 40 });
    this.tipTitle = new Label(this.ui, 0, 0, '', { font: FONT_TITLE, size: 15, color: GOLD, z: 41, maxWidth: 260 });
    this.tipBody = new Label(this.ui, 0, 0, '', { font: FONT_CJK, size: 12, color: TEXT, z: 41, maxWidth: 260, lineHeight: 1.35 });
    this.tipBg.setVisible(false); this.tipTitle.setVisible(false); this.tipBody.setVisible(false);
  }

  resize(w: number, h: number) {
    if (!this.built) return;
    if (w === this.bw && h === this.bh) return; // r3 alloc_p3：宽高没变不重建（以前每次 resize 都整组重建）
    // 先找出本框子树里的全部节点再摘：按钮里的 Panel 挂在按钮的 obj 下面，原来边遍历边 remove，按钮先被摘掉后它的 Panel 沿父链走不到 this.root，每重建一次就留下几个 Panel（节点和材质）
    const old = [...this.ui.nodes].filter(n => { for (let o: THREE.Object3D | null = n.obj; o; o = o.parent) if (o === this.root) return true; return false; }); // 审查 P1-5：ui.nodes 改 Set
    for (const n of old) { n.remove(); n.dispose(); } // r3 泄漏：resize（每次 resize / 横竖屏切换）重建时原来只 remove 不 dispose，旧 Label 的 troika 字形几何、Icon / Panel 材质和自己克隆的贴图一直留在 GPU
    this.root.clear();
    this.chrome = []; this.items = []; this.pos = []; this.neg = []; this.statLabs = {};
    this.build(w, h);
  }

  hide() { this.unit = null; this.root.visible = false; this.hideTip(); }

  private hideTip() { this.tipBg.setVisible(false); this.tipTitle.setVisible(false); this.tipBody.setVisible(false); }

  private showBuffTip(c: BuffCell) {
    const b = (c as any).buff as BuffView | undefined;
    if (!b) return;
    const left = b.until != null ? Math.max(0, b.until - (this as any)._now) : 0;
    const body = left > 0 ? `${b.body}\n剩余 ${left.toFixed(0)} 秒` : b.body;
    placeHoverTip(this.ui, { bg: this.tipBg, title: this.tipTitle, body: this.tipBody }, b.title, body, { x: c.x, y: c.y, w: 26 * this.s, h: 26 * this.s });
  }

  update(W: World, me: Unit, u: Unit | null, itemIcon?: ItemIconFn) {
    if (!this.built) return;
    (this as any)._now = W.time;
    if (!u || !u.alive) { this.hide(); return; }
    this.unit = u; this.root.visible = true;

    const url = portraitOf(u);
    if (url) { this.portrait.setUrl(url); this.portrait.setVisible(true); }
    else this.portrait.setVisible(false);

    const showLv = u.kind === 'champion' || u.kind === 'monster';
    this.level.setVisible(showLv); if (showLv) this.level.set(String(u.level));

    const ally = isAlly(u, me);
    const hpR = u.maxHp > 0 ? Math.max(0, Math.min(1, u.hp / u.maxHp)) : 0;
    this.hpFill.set(ally ? hpR : 0);
    this.hpRed.set(ally ? 0 : hpR);
    this.hpText.set(`${Math.ceil(u.hp)} / ${Math.round(u.maxHp)}`);
    this.placeTip(this.hpTip, 'TargetFrame/TargetHealthBar/TargetHP_BarTip', 'TargetFrame/TargetHealthBar/TargetHP_BarTextureGreen', hpR);

    const hasPar = u.kind === 'champion' && u.parType !== 'none' && u.maxMp > 0;
    this.parBg.setVisible(hasPar); this.parText.setVisible(hasPar); this.parTip.setVisible(hasPar);
    if (hasPar) {
      const pr = Math.max(0, Math.min(1, u.mp / u.maxMp));
      const energy = u.parType === 'energy';
      this.parFill.set(energy ? 0 : pr);
      this.parEnergy.set(energy ? pr : 0);
      this.parText.set(`${Math.floor(u.mp)} / ${Math.round(u.maxMp)}`);
      this.placeTip(this.parTip, 'TargetFrame/TargetPARBar/TargetPar_BarTip', 'TargetFrame/TargetPARBar/TargetPar_BarTextureWhite', pr);
    } else {
      this.parFill.set(0); this.parEnergy.set(0);
    }

    const champ = u.kind === 'champion';
    this.setStat('AD', Math.round(u.ad));
    this.setStat('AP', champ ? Math.round(u.ap) : null);
    this.setStat('Armor', Math.round(u.armor + (u.bonusArmor || 0) + (u.itemBonusArmor || 0)));
    this.setStat('MR', Math.round(u.mr + (u.bonusMr || 0) + (u.itemBonusMr || 0)));
    this.setStat('AS', champ || u.kind === 'minion' || u.kind === 'monster' ? u.attackSpeed.toFixed(2) : null);
    this.setStat('MS', u.kind === 'turret' || u.kind === 'inhibitor' || u.kind === 'nexus' ? null : Math.round(u.moveSpeed));
    this.setStat('AH', champ ? Math.round(u.abilityHaste) : null);
    this.setStat('Crit', champ ? `${Math.round(u.critChance * 100)}%` : null);

    const showScore = champ;
    this.csText.setVisible(showScore); this.csIcon.setVisible(showScore);
    this.kdaText.setVisible(showScore); this.kdaIcon.setVisible(showScore);
    if (showScore) { this.csText.set(String(u.cs)); this.kdaText.set(`${u.k}/${u.d}/${u.a}`); }

    for (let i = 0; i < 7; i++) {
      const it = this.items[i];
      const showSlot = champ;
      it.bg.setVisible(showSlot);
      const id = champ ? (u.items[i] ?? '') : '';
      if (id && itemIcon) {
        const ic = itemIcon(id);
        if (ic) { it.icon.setUrl(ic); it.icon.setVisible(true); } else it.icon.setVisible(false);
      } else it.icon.setVisible(false);
      it.count.setVisible(false);
    }

    const buffs = champ ? collectBuffs(W, u) : [];
    const posB = buffs.filter(b => b.positive).slice(0, BUFF.posMax);
    const negB = buffs.filter(b => !b.positive).slice(0, BUFF.negMax);
    this.applyBuffs(this.pos, posB, W.time);
    this.applyBuffs(this.neg, negB, W.time);

    // 提示：没有格子在 hover 时收起
    if (![...this.pos, ...this.neg].some(c => c.hit.hover && c.url)) this.hideTip();
  }

  private setStat(k: string, v: string | number | null) {
    const lab = this.statLabs[k]; if (!lab) return;
    if (v == null) { lab.setVisible(false); return; }
    lab.setVisible(true); lab.set(String(v));
  }

  private placeTip(tip: Icon, tipKey: string, barKey: string, ratio: number) {
    const t = el(tipKey), b = el(barKey);
    const f = Math.max(0, Math.min(1, ratio));
    const x = (b.pos[0] + b.size[0] * f) + (t.pos[0] - (b.pos[0] + b.size[0]));
    const r = local(this.ox, this.oy, this.s, [x, t.pos[1]], t.size);
    tip.layout(r); tip.setVisible(f > 0.02);
  }

  private applyBuffs(cells: BuffCell[], list: BuffView[], now: number) {
    cells.forEach((c, i) => {
      const b = list[i];
      (c as any).buff = b;
      if (!b) { c.border.setVisible(false); c.icon.setVisible(false); c.stacks.setVisible(false); c.hit.setVisible(false); c.url = ''; return; }
      if (c.url !== b.icon) { c.url = b.icon; c.icon.setUrl(b.icon); }
      c.border.setVisible(true); c.icon.setVisible(true); c.hit.setVisible(true);
      if (b.stacks && b.stacks > 1) { c.stacks.set(String(b.stacks)); c.stacks.setVisible(true); }
      else c.stacks.setVisible(false);
    });
  }
}
