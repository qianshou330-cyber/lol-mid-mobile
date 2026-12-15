import * as THREE from 'three';
import { Panel, Label, Icon, Button, FONT_TITLE, FONT_CJK, GOLD, TEXT, placeHoverTip, type UiLayer, type Rect } from './ui';
import type { World, Unit } from '../game/sim/world';
import { ABILITY_K } from './abilityBar';
import layout from '../../config/playerframe_layout.json';

/**
 * M5.3c 原版 PlayerBuffs 栏（只读模拟：从单位 buffs / jungle / heraldEye 取状态，不改数值）。
 * 界面结构对照 UI.wad gameplay.playerframe.bin：
 *   PlayerPositiveBuffLayout（最多 12）+ PlayerNegativeBuffLayout（最多 10），
 *   模板含 Icon / BorderPositive / BorderNegative / CooldownFX / Stacks / HitRegion，悬停出 CenterTooltip。
 * 图标是 wad 里原版 DDS 转的 png（tools/data/extract_player_buffs.py）。
 * 本批先接峡谷野区增益；其它 buff 等有图标再进栏。
 * 第 6 项第 2 批：边框改用 hudatlas 原版正/负框，格子按官方 38² / HitRegion 44×43，区域对齐 PlayerPositive/NegativeBuffRegion。
 * 冷却遮罩：原版 PlayerBuffCooldownFX（UiElementEffectCooldownData，非 Radial）。
 *   无图集，两色 mEffectColor0=(0,0,0,0) / mEffectColor1=(0,0,0,100/255)，
 *   从 12 点顺时针钟扫，剩余时间对应被遮住的扇形。
 */

const K = ABILITY_K;
const ATLAS = layout.atlas.url as string;
const ATLAS_S = layout.atlas.size[0] as number;
export const BUFF_ICON = (layout.buffs.icon.size[0] as number) * K;
export const BUFF_POS_MAX = layout.buffs.posMax as number, BUFF_NEG_MAX = layout.buffs.negMax as number;
const POS_COLS = layout.buffs.posCols as number, NEG_COLS = layout.buffs.negCols as number;
const HIT_W = (layout.buffs.hit.size[0] as number) * K;
const HIT_H = (layout.buffs.hit.size[1] as number) * K;
const REGION_H = (layout.buffs.positiveRegion.size[1] as number) * K;
function crop(uv: number[]): [number, number, number, number] {
  return [uv[0] / ATLAS_S, uv[1] / ATLAS_S, uv[2] / ATLAS_S, uv[3] / ATLAS_S];
}
function inset(el: { pos: number[] }, from: { pos: number[] }) {
  return [(el.pos[0] - from.pos[0]) * K, (el.pos[1] - from.pos[1]) * K] as [number, number];
}
const ICON = '/riot/hud/buffs';

const DRAGON_ZH: Record<string, string> = {
  fire: '炼狱', water: '海洋', earth: '山脉', air: '云霄', hextech: '海克斯科技', chemtech: '炼金科技',
};
const SOUL_ICON: Record<string, string> = {
  fire: `${ICON}/dragonsouliconinfernal.png`, water: `${ICON}/dragonsouliconocean.png`,
  earth: `${ICON}/dragonsouliconmountain.png`, air: `${ICON}/dragonsouliconcloud.png`,
  hextech: `${ICON}/dragonsouliconhextech.png`, chemtech: `${ICON}/dragonsouliconchemtech.png`,
};

/** 中文提示来自 Global.zh_CN.wad lol.stringtable（titleLeft / mainText，去掉标签；@占位符改成省略号） */
function tip(title: string, body: string) { return { title, body: clean(body) }; }
function clean(s: string) {
  return s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/?(font|healing|trueDamage|status|shield|speed|scaleAD|scaleAP|scaleLevel|unique|active|rules|mainText|titleLeft|titleRight|postScriptLeft|infoArea)[^>]*>/gi, '')
    .replace(/<[^>]+>/g, '').replace(/@[^@\s]+@/g, '…').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

const TIPS = {
  red: tip('余烬之冠', '在近期没有受到来自英雄、防御塔或史诗级野怪的伤害时，每5秒回复生命值。攻击会减速并灼烧目标，造成真实伤害。如果增益持有者被击杀，那么这个增益会转移到击杀者身上。'),
  blue: tip('洞悉之冠', '回复法力值和能量值，并且拥有技能急速。如果增益持有者被击杀，那么这个增益会转移到击杀者身上。'),
  baron: tip('纳什男爵之颂', '这个英雄的攻击力，法术强度，法力回复，以及生命回复得到了提高。附近线上小兵也会被强化。'),
  elder: tip('巨龙威势', '对敌人造成伤害时会使他们燃烧并暴露在视野内。对生命值较低的敌方英雄造成伤害时，会用龙焰将其引爆。'),
  herald: tip('先锋之眼', '唯一被动——虚空掠影：先锋之眼的持有者拥有强化回城。唯一主动——先锋的召唤：引导后召唤峡谷先锋去攻打敌方防御塔。若在时限内没有被使用，就会迷失到虚空中去。'),
  void: tip('虚空之触', '你的攻击会对建筑物施加一个持续的真实伤害，每层【虚空之触】都会提升这个伤害。在2层时，这个伤害会极大提升。'),
  soul: (ty: string) => tip(`${DRAGON_ZH[ty] ?? ty}龙魂`, '击败第 4 条元素龙后获得的龙魂。'),
  dragon: (types: string[]) => tip('巨龙赐福', types.map(t => `${DRAGON_ZH[t] ?? t}巨龙`).join('、') + `（${types.length} 层）`),
};

const NO_BUFFS: BuffView[] = []; // 只读共享空数组（applyGrid / hoveredBuff 只读）
export interface BuffView {
  id: string; icon: string; positive: boolean;
  until?: number; duration?: number; stacks?: number;
  title: string; body: string;
}

export function collectBuffs(W: World, P: Unit): BuffView[] {
  const out: BuffView[] = [];
  const t = W.time;
  for (const b of P.buffs) {
    if (b.kind !== 'monster') continue;
    const typ = String(b.data?.type ?? '');
    const left = b.until - t; if (left <= 0) continue;
    if (typ === 'red') out.push({ id: 'red', icon: `${ICON}/crestofcinders.png`, positive: true, until: b.until, duration: 120, ...TIPS.red });
    else if (typ === 'blue') out.push({ id: 'blue', icon: `${ICON}/s3_crestoftheancientgolem.png`, positive: true, until: b.until, duration: 120, ...TIPS.blue });
    else if (typ === 'baron') out.push({ id: 'baron', icon: `${ICON}/exaltedwithbaron.png`, positive: true, until: b.until, duration: 180, ...TIPS.baron });
    else if (typ === 'elder') out.push({ id: 'elder', icon: `${ICON}/dragonbuff_final.png`, positive: true, until: b.until, duration: 150, ...TIPS.elder });
  }
  const J = W.jungle;
  if (J) {
    const types = J.dragons[P.team] ?? [];
    if (types.length) out.push({ id: 'dragon', icon: `${ICON}/dragonbuff_stack.png`, positive: true, stacks: types.length, ...TIPS.dragon(types) });
    const soul = J.soul[P.team];
    if (soul) out.push({ id: 'soul', icon: SOUL_ICON[soul] ?? `${ICON}/dragonbuff_final.png`, positive: true, ...TIPS.soul(soul) });
    const g = J.grubs[P.team] ?? 0;
    if (g > 0) out.push({ id: 'void', icon: `${ICON}/touchofthevoid.png`, positive: true, stacks: g, ...TIPS.void });
  }
  const eye = P.ai?.heraldEye ?? 0;
  if (eye > t) out.push({ id: 'herald', icon: `${ICON}/riftheraldbuff.png`, positive: true, until: eye, duration: 240, ...TIPS.herald });
  if (out.length > 1) out.sort(buffOrder); // r3_aram_alloc：排序比较器 / 顺序表提到模块级；0~1 项时 sort 不比较，跳过不影响结果
  return out;
}
const BUFF_ORDER = ['red', 'blue', 'dragon', 'soul', 'elder', 'baron', 'herald', 'void'];
function buffOrder(a: BuffView, b: BuffView) { return BUFF_ORDER.indexOf(a.id) - BUFF_ORDER.indexOf(b.id); }


/**
 * 原版 UiElementEffectCooldownData 钟扫：从 12 点顺时针扫过，剩余比例 uFill 的扇形用 color1 盖住。
 * 颜色取自 playerframe uibase 的 PlayerBuffCooldownFX（alpha 100 按 0–255 字节，100/255）。
 */
const CD_VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const CD_FS = `
uniform float uFill; uniform vec4 uColor; uniform float uRadius; uniform vec2 uSize;
varying vec2 vUv;
void main(){
  // 圆角裁切，避免遮罩溢出 2px 边框（原版 FX 本身没写 radius，尺寸与图标同为 38²）
  vec2 p = (vUv - 0.5) * uSize;
  vec2 b = uSize * 0.5 - vec2(uRadius);
  vec2 q = abs(p) - b; float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRadius;
  if (d > 0.5) discard;
  // atan(x, y)：正上方为 0，顺时针为正（vUv.y=1 是屏幕上方，与 Panel 一致）
  vec2 c = vUv - 0.5;
  float a = atan(c.x, c.y);
  float t = a < 0.0 ? a + 6.28318530718 : a;
  t /= 6.28318530718;
  if (t > uFill) discard;
  gl_FragColor = uColor;
}`;

class CooldownSweep {
  mat: THREE.ShaderMaterial; mesh: THREE.Mesh; obj: THREE.Group;
  constructor(ui: UiLayer, public rect: Rect, z = 14) {
    this.obj = new THREE.Group(); (ui.parent ?? ui.root).add(this.obj);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: CD_VS, fragmentShader: CD_FS, transparent: true, depthTest: false, depthWrite: false,
      uniforms: {
        uFill: { value: 0 },
        uColor: { value: new THREE.Vector4(0, 0, 0, 100 / 255) },
        uRadius: { value: 2 },
        uSize: { value: new THREE.Vector2(rect.w, rect.h) },
      },
    });
    this.mesh = new THREE.Mesh(ui.unitPlane, this.mat); this.mesh.renderOrder = z; this.obj.add(this.mesh);
    this.layout(rect); this.obj.visible = false;
  }
  layout(r: Rect) { this.rect = r; this.mesh.scale.set(r.w, r.h, 1); this.mesh.position.set(r.x + r.w / 2, -(r.y + r.h / 2), 0); this.mat.uniforms.uSize.value.set(r.w, r.h); }
  setFill(f: number) { this.mat.uniforms.uFill.value = Math.max(0, Math.min(1, f)); }
  setVisible(v: boolean) { this.obj.visible = v; }
}

interface Cell {
  x: number; y: number;
  border: Icon; icon: Icon; cd: CooldownSweep; stacks: Label; hit: Button;
  url: string;
}
export class PlayerBuffs {
  pos: Cell[] = [];
  neg: Cell[] = [];
  tipBg!: Panel; tipTitle!: Label; tipBody!: Label;
  posX = 0; posY = 0; negX = 0; negY = 0;
  constructor(private ui: UiLayer) {}
  /** 正向 / 负向区域左上角（原版 PlayerPositiveBuffRegion / PlayerNegativeBuffRegion，已乘 K） */
  build(posX: number, posY: number, negX = 0, negY = 0) {
    this.posX = posX; this.posY = posY;
    this.negX = negX || posX; this.negY = negY || posY;
    this.pos = Array.from({ length: BUFF_POS_MAX }, () => this.cell(true));
    this.neg = Array.from({ length: BUFF_NEG_MAX }, () => this.cell(false));
    this.tipBg = new Panel(this.ui, { x: 0, y: 0, w: 280, h: 90 }, { radius: 3, alpha: 0.94, z: 40, border: GOLD });
    this.tipTitle = new Label(this.ui, 0, 0, '', { font: FONT_TITLE, size: 15, color: GOLD, z: 41, maxWidth: 260 });
    this.tipBody = new Label(this.ui, 0, 0, '', { font: FONT_CJK, size: 12, color: TEXT, z: 41, maxWidth: 260, lineHeight: 1.35 });
    this.tipBg.setVisible(false); this.tipTitle.setVisible(false); this.tipBody.setVisible(false);
    this.hideAll();
  }
  private cell(positive: boolean): Cell {
    const B = layout.buffs;
    const uv = (positive ? B.borderPositive.uv : B.borderNegative.uv) as number[];
    const br = { x: 0, y: 0, w: (B.borderPositive.size[0] as number) * K, h: (B.borderPositive.size[1] as number) * K };
    const ir = { x: 0, y: 0, w: BUFF_ICON, h: BUFF_ICON };
    const border = new Icon(this.ui, br, ATLAS, 12, { crop: crop(uv) });
    const icon = new Icon(this.ui, ir, null, 13);
    const cd = new CooldownSweep(this.ui, ir, 14);
    const stSz = (layout.fonts.HUD_CounterTiny.size as number) * K;
    const stacks = new Label(this.ui, 0, 0, '', { font: FONT_TITLE, size: stSz, color: 0xffffff, anchorX: 'right', z: 16 });
    const hit = new Button(this.ui, { x: 0, y: 0, w: HIT_W, h: HIT_H }, '', () => {}, { z: 17 });
    hit.panel.setColors(0x000000, 0x000000, 0x000000); hit.panel.mat.uniforms.uAlpha.value = 0; hit.panel.mat.uniforms.uBorderW.value = 0;
    icon.setVisible(false); border.setVisible(false); cd.setVisible(false); stacks.setVisible(false); hit.setVisible(false);
    return { x: 0, y: 0, border, icon, cd, stacks, hit, url: '' };
  }
  private hideAll() {
    for (const c of [...this.pos, ...this.neg]) { c.icon.setVisible(false); c.border.setVisible(false); c.cd.setVisible(false); c.stacks.setVisible(false); c.hit.setVisible(false); }
    this.tipBg.setVisible(false); this.tipTitle.setVisible(false); this.tipBody.setVisible(false);
  }
  private place(c: Cell, hitX: number, hitY: number) {
    const B = layout.buffs;
    const [bx, by] = inset(B.borderPositive, B.hit);
    const [ix, iy] = inset(B.icon, B.hit);
    const [sx, sy] = inset(B.stacks, B.hit);
    const bw = (B.borderPositive.size[0] as number) * K, bh = (B.borderPositive.size[1] as number) * K;
    const stSz = (layout.fonts.HUD_CounterTiny.size as number) * K;
    c.x = hitX + ix; c.y = hitY + iy;
    c.border.layout({ x: hitX + bx, y: hitY + by, w: bw, h: bh });
    c.icon.layout({ x: c.x, y: c.y, w: BUFF_ICON, h: BUFF_ICON });
    c.hit.rect = { x: hitX, y: hitY, w: HIT_W, h: HIT_H }; c.hit.panel.layout({ x: hitX, y: hitY, w: HIT_W, h: HIT_H });
    // stacks：官方右下角 21×21，锚点右，y 按字号略调
    c.stacks.move(hitX + sx + (B.stacks.size[0] as number) * K, hitY + sy + Math.max(0, ((B.stacks.size[1] as number) * K - stSz) / 2));
  }
  update(W: World, P: Unit) {
    if (!P) { this.hideAll(); return; }
    const list = collectBuffs(W, P);
    // r3_aram_alloc：没有任何 buff（大乱斗常态）时用共享空数组；有 buff 时按原写法 filter + slice
    const pos = list.length ? list.filter(b => b.positive).slice(0, BUFF_POS_MAX) : NO_BUFFS;
    const neg = list.length ? list.filter(b => !b.positive).slice(0, BUFF_NEG_MAX) : NO_BUFFS;
    this.applyGrid(this.pos, pos, this.posX, this.posY, POS_COLS, W.time);
    this.applyGrid(this.neg, neg, this.negX, this.negY, NEG_COLS, W.time);
    let hover: Cell | undefined;
    for (let i = 0; i < this.pos.length && !hover; i++) { const c = this.pos[i]; if (c.hit.hover && c.hit.visible) hover = c; }
    for (let i = 0; i < this.neg.length && !hover; i++) { const c = this.neg[i]; if (c.hit.hover && c.hit.visible) hover = c; }
    this.showTip(hover, this.hoveredBuff(hover, pos, neg), W);
  }
  private hoveredBuff(c: Cell | undefined, pos: BuffView[], neg: BuffView[]): BuffView | null {
    if (!c) return null;
    const i = this.pos.indexOf(c); if (i >= 0) return pos[i] ?? null;
    const j = this.neg.indexOf(c); return j >= 0 ? neg[j] ?? null : null;
  }
  /** 原版 LayoutStyleGrid：VerticalJustification / VerticalFillDirection 自区域底部向上排；列数见 layout.colsNote */
  private applyGrid(cells: Cell[], views: BuffView[], regionX: number, regionY: number, cols: number, now: number) {
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i], b = views[i];
      if (!b) { c.icon.setVisible(false); c.border.setVisible(false); c.cd.setVisible(false); c.stacks.setVisible(false); c.hit.setVisible(false); continue; }
      const col = i % cols, row = Math.floor(i / cols);
      const hitX = regionX + col * HIT_W;
      const hitY = regionY + REGION_H - (row + 1) * HIT_H;
      this.place(c, hitX, hitY);
      if (c.url !== b.icon) { c.url = b.icon; c.icon.setUrl(b.icon); }
      c.icon.setVisible(true); c.border.setVisible(true); c.hit.setVisible(true);
      const left = b.until != null ? Math.max(0, b.until - now) : 0;
      const tot = b.duration ?? left; const f = b.until != null && tot > 0 ? Math.min(1, left / tot) : 0;
      if (b.until != null && tot > 0 && left > 0) {
        c.cd.layout({ x: c.x, y: c.y, w: BUFF_ICON, h: BUFF_ICON }); c.cd.setFill(f); c.cd.setVisible(true);
      } else c.cd.setVisible(false);
      if (b.stacks && b.stacks > 1) { c.stacks.set(String(b.stacks)); c.stacks.setVisible(true); } else { c.stacks.set(''); c.stacks.setVisible(false); }
    }
  }
  private showTip(c: Cell | undefined, b: BuffView | null, W: World) {
    const on = !!(c && b);
    this.tipBg.setVisible(on); this.tipTitle.setVisible(on); this.tipBody.setVisible(on);
    if (!on || !c || !b) return;
    let body = b.body;
    if (b.until != null) {
      const left = Math.max(0, b.until - W.time);
      body = (body ? body + '\n' : '') + `剩余 ${left >= 10 ? Math.ceil(left) + ' 秒' : left.toFixed(1) + ' 秒'}`;
    }
    placeHoverTip(this.ui, { bg: this.tipBg, title: this.tipTitle, body: this.tipBody }, b.title, body, { x: c.x, y: c.y, w: BUFF_ICON, h: BUFF_ICON });
  }
}
