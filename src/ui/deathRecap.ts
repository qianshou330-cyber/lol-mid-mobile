/** gap #8 死亡回放（原版 DeathRecap）。
 *  布局 / 贴图：UI.wad clientstates/gameplay/ux/deathrecap/uibase 的 DeathRecap 场景（Overview + DeathRecapCondensed + DRDetailed，SourceResolution 1600×1200，
 *  Anchor (0.5, 0) = 顶部居中，IgnoreGlobalScale → 按屏幕高度缩放）→ config/deathrecap_layout.json（tools/convert/deathrecap_layout.py 生成）。
 *  贴图：assets/ux/deathrecap/*.tex + 小兵 / 防御塔 / 水晶的原版 hud *_square.tex（解码成 png，不进 git）。
 *  文案：Global.zh_CN.wad lol.stringtable 原 key（ui_deathrecap_*）。伤害类型颜色：HudColorData mDeathRecap*DamageColor（BGR→RGB）。
 *  数据：只读模拟事件（damage / kill / death / respawn / anim）和玩家 buffs，不改任何数值。
 *  时间窗口：原版「从进入战斗开始」，wad 里没有读到数值；按 Wiki「Combat status」：受到 / 造成伤害或控制后 5 秒内算战斗中 → 断档超过 5 秒就重新开始记（非 wad 读数，config/deathrecap.json）。
 */
import * as THREE from 'three';
import { Label, Icon, Button, UiNode, FONT_TITLE, type UiLayer, type Screen } from './ui';
import type { World, Unit, GameEvent } from '../game/sim/world';
import L from '../../config/deathrecap_layout.json';
import CFG from '../../config/deathrecap.json';

const SRC_H = 1200, SRC_CX = 800, BASE = '/riot/ux/deathrecap';
const ATLAS = `${BASE}/deathrecapatlas.png`;
const E = (L as any).elements as Record<string, any>;
const F = (L as any).fonts as Record<string, { size?: number | null; Color?: number[] }>;
const STR = (L as any).strings as Record<string, string | null>;
const DC = (L as any).damageColors as Record<'Physical' | 'Magic' | 'True', number[][]>;
export const TYPES = ['physical', 'magic', 'true'] as const; export type DType = typeof TYPES[number];
export const TCOL: Record<DType, number> = { physical: rgb(DC.Physical[0]), magic: rgb(DC.Magic[0]), true: rgb(DC.True[0]) };
export const SLOTS = ['Q', 'W', 'E', 'R'] as const;
const ALPHA = CFG.sceneAlpha.value; // wad SceneTransitionIn endAlpha 210，但原版截图是不透明的（见 config/deathrecap.json sceneAlpha）
function rgb(c: number[]) { return (c[0] << 16) | (c[1] << 8) | c[2]; }
export const s_ = (k: string) => STR[k] ?? '';
const el = (k: string) => E['DeathRecap/' + k];

/** 一条伤害（只读事件抄下来） */
export interface DrHit { t: number; src: Unit | null; amount: number; type: DType; atk: boolean; proc: boolean; ability: string }
/** 一个伤害来源（小兵按原版合成一个来源；其他按单位） */
export interface DrSource { key: string; unit: Unit | null; minions: boolean; total: number; byType: Record<DType, number>; abilities: { id: string; total: number; byType: Record<DType, number> }[]; killer: boolean }
export interface DrSnapshot { at: number; start: number; fight: number; loc: number; total: number; byType: Record<DType, number>; sources: DrSource[]; hits: number }

const HARD_CC = new Set(CFG.lossOfControlKinds.value as string[]);
const MINION_ICON: Record<string, [string, string]> = { melee: ['bluemelee_square', 'redmelee_square'], ranged: ['bluerange_square', 'redrange_square'], siege: ['bluemechcannon_square', 'redmechcannon_square'], super: ['bluemechmelee_square', 'redmechmelee_square'] };

/** 来源头像：英雄 = Data Dragon 头像；小兵 / 塔 / 水晶 / 泉水 = 原版 hud *_square（蓝方 100 用 blue，红方 200 用 red；泉水只有 chaosturretshrine 的 purple） */
export function portraitOf(src: DrSource) {
  const u = src.unit;
  if (!u) return `${BASE}/unknowndamage.png`;
  const side = u.team === 100 ? 0 : 1;
  if (u.kind === 'champion') return u.def?.dd?.icon as string;
  if (src.minions) return `${BASE}/units/${MINION_ICON.melee[side]}.png`; // 原版把所有小兵合成一个来源（Wiki）；合成后的头像用近战小兵（未核实）
  if (u.kind === 'turret') return u.sub === 'shrine' ? `${BASE}/units/turret_purple_square.png` : `${BASE}/units/turret_${side ? 'red' : 'blue'}_square.png`;
  if (u.kind === 'inhibitor') return `${BASE}/units/inhibitor_${side ? 'red' : 'blue'}_square.png`;
  if (u.kind === 'nexus') return `${BASE}/units/nexus_${side ? 'red' : 'blue'}_square.png`;
  return `${BASE}/unknowndamage.png`; // 野怪等：没有拉到对应 hud 头像（未核实）
}
export function abilityIcon(src: DrSource, id: string) {
  if (id === 'basic') return `${BASE}/autoattack.png`;
  const i = SLOTS.indexOf(id as any); const sp = src.unit?.def?.dd?.spells?.[i];
  if (i >= 0 && sp?.image) return sp.image as string;
  return `${BASE}/unknowndamage.png`;
}
const zero = (): Record<DType, number> => ({ physical: 0, magic: 0, true: 0 });

/** 收集：只读事件，按原版「进入战斗」窗口记玩家受到的伤害 */
export class DeathRecapLog {
  hits: DrHit[] = []; start = -1; lastCombat = -99; loc = 0; private lastT = -1;
  private lastCast = new Map<Unit, { slot: string; t: number }>();
  killer: Unit | null = null; snap: DrSnapshot | null = null;
  reset() { this.hits = []; this.start = -1; this.lastCombat = -99; this.loc = 0; this.lastT = -1; this.lastCast.clear(); this.killer = null; this.snap = null; }
  private combat(now: number) {
    if (now - this.lastCombat > CFG.combatTimeout.value || this.start < 0) { this.start = now; this.hits = []; this.loc = 0; }
    this.lastCombat = now;
  }
  onEvents(events: GameEvent[], W: World, me: Unit) {
    const now = W.time; let died = false;
    for (const e of events) {
      if (e.t === 'anim' && e.clip !== 'attack' && e.u.kind === 'champion') this.lastCast.set(e.u, { slot: e.clip, t: now });
      else if (e.t === 'damage') {
        if (e.u === me) {
          if (e.src && e.src.team === me.team && e.src !== me) continue;
          this.combat(now);
          const type = (TYPES as readonly string[]).includes(e.type) ? e.type as DType : 'true';
          // 技能归属：事件里没有技能字段（world.ts 的伤害事件只有 atk / proc），非普攻伤害按「这个英雄在本次战斗里最近一次施放的技能」归（推断，未核实），没有就归「未知」
          let ability = 'unknown';
          if (e.atk) ability = 'basic';
          else if (e.slot) ability = e.slot; // 技能伤害事件自带技能槽（spells.ts 透传 ctx.slot）——优先用
          else if (!e.proc && e.src?.kind === 'champion') { const c = this.lastCast.get(e.src); if (c && c.t >= this.start - CFG.castLookback.value) ability = c.slot; } // 没有 slot（buff 附带伤害、强化普攻追加等）：按最近一次施法推断（未核实）
          this.hits.push({ t: now, src: e.src, amount: e.amount, type, atk: !!e.atk, proc: !!e.proc, ability });
        } else if (e.src === me && e.u.team !== me.team && e.amount > 0) this.combat(now);
      } else if (e.t === 'kill' && e.victim === me) this.killer = e.killer;
      else if (e.t === 'death' && e.u === me) died = true; // 同一帧里 death 先于 kill 入队：等这批事件读完（拿到击杀者）再出快照
      else if (e.t === 'respawn' && e.u === me) { this.snap = null; this.killer = null; this.hits = []; this.start = -1; this.loc = 0; }
    }
    if (died) this.snap = this.build(now);
  }
  /** 每帧：控制时长（玩家身上的硬控 buff 累计，种类见 config）+ 敌方给的控制也算进入战斗 */
  update(W: World, me: Unit) {
    const now = W.time; const dt = this.lastT < 0 ? 0 : Math.max(0, now - this.lastT); this.lastT = now;
    if (!me.alive) return;
    const cc = me.buffs.some(b => HARD_CC.has(b.kind) && (!b.src || b.src.team !== me.team));
    if (cc) { this.combat(now); this.loc += dt; }
  }
  build(now: number): DrSnapshot {
    const srcs = new Map<string, DrSource>(); const byType = zero(); let total = 0;
    for (const h of this.hits) {
      const minion = h.src?.kind === 'minion';
      const key = !h.src ? 'unknown' : minion ? `minions${h.src.team}` : `u${h.src.id}`;
      let s = srcs.get(key); if (!s) srcs.set(key, s = { key, unit: h.src, minions: minion, total: 0, byType: zero(), abilities: [], killer: false });
      s.total += h.amount; s.byType[h.type] += h.amount; byType[h.type] += h.amount; total += h.amount;
      let a = s.abilities.find(x => x.id === h.ability); if (!a) s.abilities.push(a = { id: h.ability, total: 0, byType: zero() });
      a.total += h.amount; a.byType[h.type] += h.amount;
    }
    const k = this.killer; for (const s of srcs.values()) { s.killer = !!k && (s.unit === k || (s.minions && k.kind === 'minion' && k.team === s.unit?.team)); s.abilities.sort((a, b) => b.total - a.total); }
    const sources = [...srcs.values()].sort((a, b) => b.total - a.total).slice(0, CFG.maxSources.value);
    return { at: now, start: this.start < 0 ? now : this.start, fight: this.start < 0 ? 0 : now - this.start, loc: this.loc, total, byType, sources, hits: this.hits.length };
  }
}

/** 原版 UiElementEffectArcFillData：圆形贴图按角度裁一段（起点 12 点方向、顺时针，未核实） */
class ArcFill extends UiNode {
  mat: THREE.ShaderMaterial; mesh: THREE.Mesh;
  constructor(ui: UiLayer, z: number, crop: number[], color: number) {
    super(ui);
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false,
      uniforms: { map: { value: null }, uCrop: { value: new THREE.Vector4(...crop) }, uA: { value: new THREE.Vector2(0, 0) }, uColor: { value: new THREE.Color(color) }, uAlpha: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform sampler2D map; uniform vec4 uCrop; uniform vec2 uA; uniform vec3 uColor; uniform float uAlpha; varying vec2 vUv;
        void main(){ vec2 p = vUv - 0.5; float a = atan(p.x, p.y) / 6.2831853; a = a < 0.0 ? a + 1.0 : a; a = 1.0 - a; // 12 点起、顺时针
          if (a < uA.x || a > uA.y) discard;
          vec2 uv = vec2(mix(uCrop.x, uCrop.z, vUv.x), 1.0 - mix(uCrop.y, uCrop.w, 1.0 - vUv.y));
          vec4 c = texture2D(map, uv); gl_FragColor = vec4(c.rgb * uColor, c.a * uAlpha); }`,
    });
    this.mesh = new THREE.Mesh(ui.unitPlane, this.mat); this.mesh.renderOrder = z; this.obj.add(this.mesh);
    ui.tex(ATLAS, t => { this.mat.uniforms.map.value = t; });
  }
  layout(x: number, y: number, w: number, h: number) { this.mesh.scale.set(w, h, 1); this.mesh.position.set(x + w / 2, -(y + h / 2), 0); }
  arc(a0: number, a1: number) { this.mat.uniforms.uA.value.set(a0, a1); }
  setOpacity(a: number) { this.mat.uniforms.uAlpha.value = a; }
}

type Node = { setVisible(v: boolean): unknown; setOpacity?(a: number): unknown; text?: any };
const crop = (e: any) => e?.uv && e?.texRes ? [e.uv[0] / e.texRes[0], e.uv[1] / e.texRes[1], e.uv[2] / e.texRes[0], e.uv[3] / e.texRes[1]] as [number, number, number, number] : undefined;
const zOf = (e: any) => 12 + (e?.layer ?? 0) * 0.2;

/** 面板：默认显示原版「精简」视图（Overview + Condensed），点面板切换「详细」视图（DRDetailed），和原版 MenuToggle 一样 */
export class DeathRecapPanel {
  readonly log = new DeathRecapLog();
  detailed = false; private w = 1280; private h = 720; private s = 0.6;
  private nodes: Node[] = []; private dyn: Node[] = []; private shownSnap: DrSnapshot | null = null; private toggle: Button | null = null;
  /** 录屏 / README 用 */
  last: DrSnapshot | null = null;
  /** screen：节点挂在哪个屏幕下（对局 HUD），切到结算等屏幕时一起隐藏 */
  constructor(private ui: UiLayer, private screen?: Screen) {}
  private X(x: number) { return this.w / 2 + (x - SRC_CX) * this.s; }
  private Y(y: number) { return y * this.s; }
  build(w: number, h: number) { this.w = w; this.h = h; this.s = h / SRC_H; this.clearNodes(); if (this.shownSnap) this.draw(this.shownSnap); }
  resize(w: number, h: number) { this.build(w, h); }
  reset() { this.log.reset(); this.shownSnap = null; this.last = null; this.detailed = false; this.clearNodes(); }
  onEvents(events: GameEvent[], W: World, me: Unit) { this.log.onEvents(events, W, me); }
  update(W: World, me: Unit) {
    this.log.update(W, me);
    const snap = me.alive ? null : this.log.snap;
    if (snap !== this.shownSnap) { this.shownSnap = snap; this.last = snap ?? this.last; this.clearNodes(); if (snap) this.draw(snap); }
  }
  setDetailed(d: boolean) { if (this.detailed === d) return; this.detailed = d; if (this.shownSnap) { this.clearNodes(); this.draw(this.shownSnap); } }
  get visible() { return !!this.shownSnap; }
  /** r3 泄漏：面板重建（resize / 换快照 / 切详细视图 / reset）原来只 remove 不 dispose，旧节点的字形几何和材质留在 GPU */
  private drop(n: { remove?: () => void; obj?: THREE.Object3D }) {
    const root = n.obj;
    if (root) for (const c of [...this.ui.nodes]) for (let o: THREE.Object3D | null = c.obj; o; o = o.parent) if (o === root) { this.ui.nodes.delete(c); c.dispose(); break; }
    n.remove?.();
  }
  private clearNodes() { for (const n of [...this.nodes, ...this.dyn]) this.drop(n as any); this.nodes = []; this.dyn = []; if (this.toggle) { this.drop(this.toggle); this.ui.buttons = this.ui.buttons.filter(b => b !== this.toggle); this.toggle = null; } }
  private icon(key: string, url: string | null, opts: { dx?: number; dy?: number; tint?: number; round?: boolean; w?: number; h?: number } = {}) {
    const e = el(key); if (!e?.pos) return null;
    const r = { x: this.X(e.pos[0] + (opts.dx ?? 0)), y: this.Y(e.pos[1] + (opts.dy ?? 0)), w: (opts.w ?? e.size[0]) * this.s, h: (opts.h ?? e.size[1]) * this.s };
    const c = url === ATLAS ? crop(e) : undefined;
    const ic = new Icon(this.ui, r, url, zOf(e), { crop: c, round: opts.round, fit: opts.round ? 'cover' : undefined });
    if (opts.tint !== undefined) ic.mat.color.setHex(opts.tint);
    ic.setOpacity(ALPHA); this.nodes.push(ic); return ic;
  }
  private text(key: string, str: string, opts: { dx?: number; dy?: number; color?: number; fontKey?: string } = {}) {
    const e = el(key); if (!e?.pos) return null;
    const f = F[opts.fontKey ?? e.font] ?? {}; const fs = (f.size ?? CFG.fontSizeFallback.value) * CFG.fontScale.value; const size = fs * this.s;
    const align = e.alignH === 2 ? 'right' : e.alignH === 1 ? 'center' : 'left';
    const x0 = e.pos[0] + (opts.dx ?? 0); const x = align === 'right' ? x0 + e.size[0] : align === 'center' ? x0 + e.size[0] / 2 : x0;
    const yy = e.pos[1] + (opts.dy ?? 0) + (e.size[1] - fs) / 2; // 文字框内竖直居中（原版 TextAlignmentVertical 没写，未核实）
    const lb = new Label(this.ui, this.X(x), this.Y(yy), str, { font: FONT_TITLE, size, color: opts.color ?? (f.Color ? rgb(f.Color) : 0xcccccc), anchorX: align, z: zOf(e) });
    lb.text.fillOpacity = ALPHA; this.nodes.push(lb); return lb;
  }
  /** 原版 AtlasData3SliceV：上 / 中 / 下三段，中段竖向拉伸（TextureUs 横向范围、TextureVs 四个 v、TopBottomHeights 上下段显示高度） */
  private slice3(key: string, extraH: number) {
    const e = el(key); if (!e?.sliceUs) return;
    const [u0, u1] = e.sliceUs, [v0, v1, v2, v3] = e.sliceVs, [th, bh] = e.sliceTB, [W, H] = e.texRes;
    const x = this.X(e.pos[0]), y = this.Y(e.pos[1]), w = e.size[0] * this.s, h = (e.size[1] + extraH) * this.s;
    const parts: [number, number, number, number][] = [[v0, v1, 0, th * this.s], [v1, v2, th * this.s, h - bh * this.s], [v2, v3, h - bh * this.s, h]];
    for (const [a, b, py0, py1] of parts) { const ic = new Icon(this.ui, { x, y: y + py0, w, h: py1 - py0 }, ATLAS, zOf(e), { crop: [u0 / W, a / H, u1 / W, b / H] }); ic.setOpacity(ALPHA); this.nodes.push(ic); }
  }
  private draw(d: DrSnapshot) { if (this.screen) this.screen.build(() => this.render(d)); else this.render(d); }
  private render(d: DrSnapshot) {
    const fmt = (n: number) => String(Math.round(n));
    const secs = (n: number) => s_('ui_deathrecap_durationsecs').replace('@Value2@', n.toFixed(2)); // 「@Value2@秒」；两位小数照 Wiki 9.14 原版截图（6.44s / 1.45s）
    // Overview：饼图（物理 / 魔法 / 真实按顺序首尾相接）、总伤害、伤害类型占比、战斗时长、控制时长
    this.icon('Overview/DeathRecap_DamageRadialFrame_Bg', ATLAS);
    const tot = d.total || 1; let a = 0;
    for (const [k, t] of [['Physical', 'physical'], ['Magic', 'magic'], ['True', 'true']] as const) {
      const e = el(`Overview/DeathRecap_DamageRadial_${k}`); const f = d.byType[t] / tot;
      const arc = new ArcFill(this.ui, zOf(e), crop(e)!, TCOL[t]); arc.layout(this.X(e.pos[0]), this.Y(e.pos[1]), e.size[0] * this.s, e.size[1] * this.s); arc.arc(a, a + f); arc.setOpacity(ALPHA); a += f; this.nodes.push(arc);
    }
    this.icon('Overview/DeathRecap_DamageRadialFrame_InnerRing', ATLAS); this.icon('Overview/DeathRecap_DamageRadialFrame_OuterRing', ATLAS);
    this.text('Overview/DeathRecap_DamageRadialValueText', fmt(d.total));
    { // DamageByTypeValueText：原版用 HTML 样式表（UX/Fonts/CSS/StyleSheet）给三种伤害上色，格式照 Wiki 9.14 原版截图「32% / 66% / 2%」（百分比上伤害色、斜杠白色）
      const parts = TYPES.map(t => `${Math.round(d.byType[t] / tot * 100)}%`); const str = parts.join(' / ');
      const lb = this.text('Overview/DeathRecap_DamageByTypeValueText', str);
      if (lb) { const cr: Record<number, number> = {}; let i = 0; parts.forEach((p, k) => { cr[i] = TCOL[TYPES[k]]; i += p.length; if (k < 2) { cr[i] = 0xffffff; i += 3; } }); lb.text.colorRanges = cr; }
    }
    this.icon('Overview/DeathRecap_FightLengthIcon', ATLAS); this.text('Overview/DeathRecap_FightLengthValueText', secs(d.fight)); // 原版只显示数值（Wiki 9.14 截图），「战斗时长」是悬停提示
    this.icon('Overview/DeathRecap_LossOfControlIcon', ATLAS); this.text('Overview/DeathRecap_LossOfControlValueText', secs(d.loc)); // 同上，「控制时长」是悬停提示
    if (!this.detailed) {
      this.icon('DeathRecapCondensed/DeathRecapCondensed_Backdrop', ATLAS);
      d.sources.slice(0, 5).forEach((src, i) => {
        this.icon(`DeathRecapCondensed/DeathRecapCondensed_Damager${i}_Portrait`, portraitOf(src), { round: true });
        if (src.killer) this.icon(`DeathRecapCondensed/DeathRecapCondensed_Damager${i}_KillerIcon`, ATLAS);
      });
      this.text('DeathRecapCondensed/DeathRecapCondensed_ClickForMoreText', s_('ui_deathrecap_viewmore'));
      this.icon('DeathRecap_MenuToggle/DeathRecap_MenuToggle_ExpandIcon', ATLAS);
    } else {
      const rows = Math.max(1, Math.min(d.sources.length, CFG.maxSources.value)); const RH = el('DRDetailed/DRDetailedFrame/DRDetailedDamagersLayout/DRDetailedDamagersLayoutRegion').size[1];
      this.slice3('DRDetailed/DRDetailedFrame/DRDetailed_Backdrop', (rows - 1) * RH);
      const legend: [string, DType][] = [['Physical', 'physical'], ['Magic', 'magic'], ['True', 'true']];
      for (const [k, t] of legend) {
        this.text(`DRDetailed/DRDetailed_DamageLegendTitleText_${k}`, s_(`ui_deathrecap_damagetype_${t}`));
        this.icon(`DRDetailed/DRDetailed_DamageLegendIcon_${k}`, ATLAS, { tint: TCOL[t] });
        this.text(`DRDetailed/DRDetailed_DamageLegendValueText_${k}`, fmt(d.byType[t]));
      }
      const max = Math.max(1, ...d.sources.map(s => s.total)); const P = 'DRDetailed/DRDetailedDamager/';
      d.sources.slice(0, rows).forEach((src, i) => {
        const dy = i * RH;
        this.icon(P + 'DRDetailedDamager_HorizontalDivider', ATLAS, { dy });
        this.icon(P + 'DRDetailedDamager_Portrait', portraitOf(src), { dy, round: true });
        if (src.killer) this.icon(P + 'DRDetailedDamager_KillerIcon', ATLAS, { dy });
        if (src.unit?.kind === 'champion') this.text(P + 'DRDetailedDamager_KDAText', `${src.unit.k}/${src.unit.d}/${src.unit.a}`, { dy });
        // 伤害条：三段（物理 / 魔法 / 真实）首尾相接，整条长度 = 这个来源的伤害 / 最大来源的伤害（比例口径未核实）
        const me = el(P + 'DRDetailedDamager_MeterLayout/DRDetailedDamager_MeterRegion'); let x = 0;
        for (const [k, t] of legend) {
          const wSeg = me.size[0] * (src.byType[t] / max); if (wSeg < 0.5) continue;
          this.icon(P + `DRDetailedDamager_MeterLayout/DRDamager_Meter/DRDamager_Meter${k}`, ATLAS, { dx: x, dy, w: wSeg, tint: TCOL[t] }); x += wSeg;
        }
        this.text(P + 'DRDetailedDamager_MeterLayout/DRDetailedDamager_DamageText', fmt(src.total), { dx: x - me.size[0] + el(P + 'DRDetailedDamager_MeterLayout/DRDetailedDamager_SpacerRegion').size[0], dy });
        // 技能：横向排列，按伤害从高到低（原版 LayoutStyleHorizontalList，间距取 DRDetailedDamager_SpellRegion 宽 31）
        const SW = el('DRDetailed/DRDetailedDamageSpell/DRDetailedDamager_SpellRegion').size[0]; const S = 'DRDetailed/DRDetailedDamageSpell/';
        src.abilities.slice(0, CFG.maxAbilities.value).forEach((ab, j) => {
          const dx = j * SW;
          this.icon(S + 'DRDetailedDamager_SpellIcon', abilityIcon(src, ab.id), { dx, dy });
          const hk = (SLOTS as readonly string[]).includes(ab.id) ? s_(`ui_deathrecap_hotkey_${ab.id.toLowerCase()}`) : '';
          if (hk) this.text(S + 'DRDetailedDamager_SpellHotKeyText', hk, { dx, dy });
          this.text(S + 'DRDetailedDamager_SpellDamageText', s_('game_hud_deathrecap_damageformat_default').replace('@Damage@', fmt(ab.total)) || fmt(ab.total), { dx, dy });
        });
      });
      this.icon('DeathRecap_MenuToggle/DeathRecap_MenuToggle_CollapseIcon', ATLAS);
    }
    // 原版 MenuToggle 的点击区（DeathRecap_MenuToggle_HitArea）：透明按钮，点击切换精简 / 详细
    const hit = el('DeathRecap_MenuToggle/DeathRecap_MenuToggle_HitArea');
    this.toggle = new Button(this.ui, { x: this.X(hit.pos[0]), y: this.Y(hit.pos[1]), w: hit.size[0] * this.s, h: hit.size[1] * this.s }, '', () => this.setDetailed(!this.detailed), { z: 11 });
    this.toggle.panel.mesh.visible = false;
  }
}
