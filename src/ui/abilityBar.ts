import * as THREE from 'three';
import { Icon, Label, Panel, Button, FONT_TITLE, FONT_CJK, GOLD, placeHoverTip, type UiLayer, type Rect } from './ui';
import type { World, Unit } from '../game/sim/world';
import { spellInfo, canCast } from '../game/sim/spells';
import { SLOTS, type Slot } from '../game/sim/data';
import type { ChampionData } from '../data/ddragon';
import { AtlasAnim } from './atlasAnim';
import layout from '../../config/abilitybar_layout.json';
import pf from '../../config/playerframe_layout.json';

/**
 * gap 第 6 项第 1 批：原版技能栏（被动格、耗蓝、冷却遮罩、等级小格、提示框）。
 * 第 5 项收尾：接上 SheenFX（CooldownCompleteEffect）和 GlintFX（CooldownJumpEffect）。
 * 布局 / UV 来自 UI.wad playerframe/uibase（config/abilitybar_layout.json）。
 * 只读模拟状态；加点走已有 LevelUpButtons / World.rankUp，不改 world.ts。
 */

export const ABILITY_K = 56 / 64; // 与 src/ui/levelUp.ts 同一缩放（官方图标 64 → 现有栏 56）
export const ABILITY_ICON = 64 * ABILITY_K;
export const ABILITY_SPACE = (layout.spacing[0] as number) * ABILITY_K;
export const ABILITY_PASSIVE = (layout.passive.icon.size[0] as number) * ABILITY_K;
const ATLAS = layout.atlas.url as string;
const ATLAS_S = layout.atlas.size[0] as number;
const FX_ATLAS = (layout as any).abilityAtlas.url as string;
const FX_ATLAS_S = ((layout as any).abilityAtlas.size?.[0] as number) ?? 1024;
/** CooldownJumpEffect 触发阈值未写在 wad 里，标未核实：一次减少超过 max(0.25, 2Δt) 且仍在冷却中视为跳变。 */
const GLINT_JUMP = 0.25;
const K = ABILITY_K;
const PORTRAIT_X = 12, PORTRAIT = 84, PAD = 8; // 仅用于 qX 间距（保持第 1 批技能格不动）；头像实际尺寸走官方 124×K，见 hudBarLayout

type El = { pos?: number[]; size?: number[]; uv?: number[]; font?: string; align?: number; tex?: string };

/** 回城 / 饰品格边长与间距（与 recallButton / wardHud 一致）；血条右侧留出这块，避免重叠 */
const HUD_SLOT = 34, HUD_SLOT_GAP = 6, HUD_LEAD = 8, HUD_ITEM_GAP = 24, HUD_RES_W = 260, HUD_BAR_H = 138, HUD_BAR_BASE = 620;

export function abilityMetrics() {
  const gapPQ = 8 * K; // 官方 Passive 右缘到 Q 左缘 = 545-(489+48)=8
  const qX = PORTRAIT_X + PORTRAIT + PAD + ABILITY_PASSIVE + gapPQ;
  const afterR = qX + 3 * ABILITY_SPACE + ABILITY_ICON;
  const extraW = afterR - (112 + 3 * 66 + 56);
  const passiveX = qX - 56 * K;
  return { k: K, qX, afterR, extraW, passiveX, resX: passiveX, itemGap: HUD_ITEM_GAP };
}

/** 底栏全部坐标（相对屏幕）。gameApp 只取值，不在这里做加减。sumW = 峡谷召唤师栏宽度，recWard = 是否放回城+饰品。 */
export function hudBarLayout(w: number, h: number, opts: { sumW: number; recWard: boolean }) {
  const M = abilityMetrics();
  const SW = opts.sumW;
  const bw = HUD_BAR_BASE + SW + M.extraW, bh = HUD_BAR_H;
  const bx = w / 2 - bw / 2, by = h - bh - 8;
  const itemX = bx + M.afterR + M.itemGap + SW;
  const qX = bx + M.qX, qY = by + 12;
  // 头像 / 血蓝条坐标改走官方 playerframe 相对 Q 的位置；装备 / 回城 / qX 保持第 1 批，避免挤到小地图
  const icon = pfOff(qX, qY, pf.portrait.icon.pos, pf.portrait.icon.size);
  const hp = pfOff(qX, qY, pf.hp.pos, pf.hp.size);
  const par = pfOff(qX, qY, pf.par.pos, pf.par.size);
  const lv = pfOff(qX, qY, pf.portrait.level.pos, pf.portrait.level.size);
  const fr = pfOff(qX, qY, pf.portrait.frameDefault.pos, pf.portrait.frameDefault.size);
  const bPos = pfOff(qX, qY, pf.buffs.positiveRegion.pos, pf.buffs.positiveRegion.size);
  const bNeg = pfOff(qX, qY, pf.buffs.negativeRegion.pos, pf.buffs.negativeRegion.size);
  const resX = hp.x;
  const recY = by + 80;
  // 峡谷：回城 + 饰品 + 控制守卫（34+6+34+6+34），放在血条右侧、装备格左侧，间距与改前 380/420 关系相同（8 / 6）
  const wardBlock = HUD_SLOT + HUD_SLOT_GAP + HUD_SLOT;
  const recBlock = opts.recWard ? HUD_SLOT + HUD_SLOT_GAP + wardBlock : 0;
  const resWMax = itemX - HUD_LEAD - recBlock - (opts.recWard ? HUD_LEAD : 0) - resX;
  // 峡谷保持原来的 260 宽，右侧让给回城/饰品；大乱斗没有这两块，血条伸到装备格前
  // 官方槽宽 461，本栏峡谷仍 260（适配，见 README）
  const resW = Math.max(160, opts.recWard ? Math.min(HUD_RES_W, resWMax) : resWMax);
  const recX = opts.recWard ? resX + resW + HUD_LEAD : 0;
  const wardX = recX + HUD_SLOT + HUD_SLOT_GAP;
  const lvSize = (pf.fonts.HUD_LevelMedium.size as number) * K;
  // 适配：官方 PlayerPositiveBuffRegion 底边（1028）与 LevelUp 按钮顶（988）重叠约 40px，本栏上移以免挡住加点
  const lvTop = qY + (988 - (pf.origin as number[])[1]) * K;
  const buffShift = Math.max(0, (bPos.y + bPos.h) - (lvTop - 4));
  return {
    bx, by, bw, bh,
    portraitX: icon.x, portraitY: icon.y, portraitS: icon.w,
    qX, qY,
    afterR: bx + M.afterR,
    resX, resY: hp.y, resW, resHpH: hp.h, resMpY: par.y, resMpH: par.h,
    recX, recY, wardX,
    itemX, itemY: by + 14,
    goldX: itemX + 66, goldY: by + 108,
    btnX: itemX + 140,
    levelX: lv.x + lv.w / 2, levelY: lv.y - Math.max(0, (lvSize - lv.h) / 2), levelSize: lvSize,
    buffsPosX: bPos.x, buffsPosY: bPos.y - buffShift, buffsNegX: bNeg.x, buffsNegY: bNeg.y - buffShift,
    statsX: fr.x, statsY: fr.y - 42,
    tipY: bPos.y - 24,
  };
}

function pfOff(qX: number, qY: number, pos: number[], size: number[]) {
  const O = pf.origin as number[];
  return {
    x: qX + (pos[0] - O[0]) * K,
    y: qY + (pos[1] - O[1]) * K,
    w: size[0] * K,
    h: size[1] * K,
  };
}

function rel(origin: number[], el: El, sx: number, sy: number): Rect {
  return {
    x: sx + ((el.pos?.[0] ?? 0) - origin[0]) * K,
    y: sy + ((el.pos?.[1] ?? 0) - origin[1]) * K,
    w: (el.size?.[0] ?? 0) * K,
    h: (el.size?.[1] ?? 0) * K,
  };
}
function crop(uv: number[]): [number, number, number, number] {
  return [uv[0] / ATLAS_S, uv[1] / ATLAS_S, uv[2] / ATLAS_S, uv[3] / ATLAS_S];
}
function atlasIcon(ui: UiLayer, r: Rect, uv: number[], z: number) {
  return new Icon(ui, r, ATLAS, z, { crop: crop(uv) });
}

function fxSpec(el: any): { uv: number[]; frames: number; fps: number; framesPerRow: number; atlasSize: number } {
  return { uv: el.uv, frames: el.frames ?? 10, fps: el.fps ?? 40, framesPerRow: el.framesPerRow ?? 10, atlasSize: el.texRes?.[0] ?? FX_ATLAS_S };
}
function fxAnim(ui: UiLayer, r: Rect, z: number, el: any) {
  return new AtlasAnim(ui, r, z, FX_ATLAS, fxSpec(el));
}
function rgb(c: number[]) { return (c[0] << 16) | (c[1] << 8) | c[2]; }
function clean(s: string) {
  return s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/?[^>]+>/g, '').replace(/\{\{[^}]+\}\}/g, '…').replace(/@[^@\s]+@/g, '…').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
function cdText(cd: number) { return cd > 0 ? (cd >= 1 ? String(Math.ceil(cd)) : cd.toFixed(1)) : ''; }

const CD_VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const CD_FS = `
uniform float uFill; uniform sampler2D uTex; uniform vec4 uUv; uniform float uHasTex;
varying vec2 vUv;
void main(){
  vec2 c = vUv - 0.5;
  float a = atan(c.x, c.y);
  float t = a < 0.0 ? a + 6.28318530718 : a;
  t /= 6.28318530718;
  if (t > uFill) discard;
  // uUv：图集子区域（左下、右上，已按 Three flipY 换算），渐变取自 clarity_hudatlas Ability0_CooldownFX
  vec2 uv = mix(uUv.xy, uUv.zw, vUv);
  gl_FragColor = uHasTex > 0.5 ? texture2D(uTex, uv) : vec4(0.0, 0.26, 0.48, 0.85);
}`;

/** 原版 UiElementEffectCooldownRadialData：从 12 点顺时针扫过剩余冷却，贴图 UV 来自 uibase Ability0_CooldownFX。 */
class CooldownRadial {
  mat: THREE.ShaderMaterial; mesh: THREE.Mesh; obj: THREE.Group; rect: Rect;
  constructor(ui: UiLayer, rect: Rect, z: number, atlasUv?: number[]) {
    this.rect = rect;
    this.obj = new THREE.Group(); (ui.parent ?? ui.root).add(this.obj);
    const uv = atlasUv ?? [884, 955, 948, 1019];
    this.mat = new THREE.ShaderMaterial({
      vertexShader: CD_VS, fragmentShader: CD_FS, transparent: true, depthTest: false, depthWrite: false,
      uniforms: {
        uFill: { value: 0 },
        uTex: { value: null },
        uHasTex: { value: 0 },
        // flipY：图像 y=0 在上方，Three 纹理 y=0 在下方
        uUv: { value: new THREE.Vector4(uv[0] / ATLAS_S, 1 - uv[3] / ATLAS_S, uv[2] / ATLAS_S, 1 - uv[1] / ATLAS_S) },
      },
    });
    ui.tex(ATLAS, tex => { this.mat.uniforms.uTex.value = tex; this.mat.uniforms.uHasTex.value = 1; });
    this.mesh = new THREE.Mesh(ui.unitPlane, this.mat); this.mesh.renderOrder = z; this.obj.add(this.mesh);
    this.layout(rect); this.obj.visible = false;
  }
  layout(r: Rect) { this.rect = r; this.mesh.scale.set(r.w, r.h, 1); this.mesh.position.set(r.x + r.w / 2, -(r.y + r.h / 2), 0); }
  setFill(f: number) { this.mat.uniforms.uFill.value = Math.max(0, Math.min(1, f)); }
  setVisible(v: boolean) { this.obj.visible = v; }
}

interface SpellSlot {
  i: number; x: number; y: number; w: number; h: number;
  icon: Icon; borderA: Icon; borderU: Icon; overlay: Icon; oom: Icon;
  costBg: Icon; cost: Label; cd: CooldownRadial; cdl: Label; key: Label;
  gem: Icon; pipsE: Icon[]; pipsF: Icon[]; hit: Button;
  sheen: AtlasAnim; glint: AtlasAnim; prevCd: number;
}

interface PassiveSlot {
  x: number; y: number; w: number; h: number;
  icon: Icon; borderA: Icon; borderU: Icon; overlay: Icon; oom: Icon;
  cd: CooldownRadial; cdl: Label; hit: Button;
  sheen: AtlasAnim; glint: AtlasAnim; prevCd: number;
}

export class AbilityBar {
  slots: SpellSlot[] = [];
  passive!: PassiveSlot;
  tipBg!: Panel; tipTitle!: Label; tipBody!: Label;
  private dd: ChampionData | null = null;
  constructor(private ui: UiLayer) {}

  /** 四个技能图标左上角（56×56），给 LevelUpButtons.build 用 */
  build(qX: number, qY: number): { x: number; y: number; icon: Icon }[] {
    const A0 = layout.ability[0];
    const origin = A0.icon.pos as number[];
    this.slots = SLOTS.map((key, i) => this.mkSpell(i, key, qX + i * ABILITY_SPACE, qY, origin));
    const pOrigin = layout.passive.icon.pos as number[];
    const pr = rel(origin, layout.passive.icon, qX, qY);
    this.passive = this.mkPassive(pr, pOrigin);
    this.tipBg = new Panel(this.ui, { x: 0, y: 0, w: 280, h: 80 }, { radius: 3, alpha: 0.94, z: 40, border: GOLD });
    this.tipTitle = new Label(this.ui, 0, 0, '', { font: FONT_TITLE, size: 15, color: GOLD, z: 41, maxWidth: 260 });
    this.tipBody = new Label(this.ui, 0, 0, '', { font: FONT_CJK, size: 12, color: rgb(layout.fonts.HUD_Message.color), z: 41, maxWidth: 260, lineHeight: 1.35 });
    this.tipBg.setVisible(false); this.tipTitle.setVisible(false); this.tipBody.setVisible(false);
    return this.slots.map(s => ({ x: s.x, y: s.y, icon: s.icon }));
  }

  setChampion(dd: ChampionData) {
    this.dd = dd;
    this.slots.forEach((s, i) => { const img = dd.spells[i]?.image; if (img) s.icon.setUrl(img); });
    if (dd.passive.image) this.passive.icon.setUrl(dd.passive.image);
  }

  update(W: World, P: Unit) {
    if (!P) return;
    for (let i = 0; i < this.slots.length; i++) this.updSpell(this.slots[i], W, P, i); // r3_aram_alloc：forEach 闭包改下标循环
    this.updPassive(P);
    this.showTip(W, P);
  }

  private mkSpell(i: number, key: string, x: number, y: number, origin: number[]): SpellSlot {
    const A = layout.ability[0]; // 四格共用同一套 UV，只有位置按 spacing 平移
    const iconR = { x, y, w: ABILITY_ICON, h: ABILITY_ICON };
    const icon = new Icon(this.ui, iconR, null, 5);
    const borderA = atlasIcon(this.ui, rel(origin, A.borderAvailable, x, y), A.borderAvailable.uv, 6);
    const borderU = atlasIcon(this.ui, rel(origin, A.borderUnavailable, x, y), A.borderUnavailable.uv, 6);
    const overlay = atlasIcon(this.ui, rel(origin, A.overlayUnavailable, x, y), A.overlayUnavailable.uv, 7);
    const oom = atlasIcon(this.ui, rel(origin, A.iconOom, x, y), A.iconOom.uv, 7);
    const costBg = atlasIcon(this.ui, rel(origin, A.costBg, x, y), A.costBg.uv, 8);
    const costR = rel(origin, A.cost, x, y);
    const costSz = Math.max(8, layout.fonts.HUD_SpellCost.size * K);
    const cost = new Label(this.ui, costR.x + costR.w, costR.y, '', {
      font: FONT_TITLE, size: costSz, color: rgb(layout.fonts.HUD_SpellCost.color), anchorX: 'right', z: 9,
    });
    const cd = new CooldownRadial(this.ui, iconR, 8, A.cooldownFX.uv);
    const cdR = rel(origin, A.cooldown, x, y);
    const cdl = new Label(this.ui, cdR.x + cdR.w / 2, cdR.y + Math.max(0, (cdR.h - layout.fonts.HUD_CounterBig.size * K) / 2), '', {
      font: FONT_TITLE, size: layout.fonts.HUD_CounterBig.size * K, color: rgb(layout.fonts.HUD_CounterBig.color), anchorX: 'center', z: 10,
    });
    const keyR = rel(origin, A.hotkey, x, y);
    const keyL = new Label(this.ui, keyR.x, keyR.y, key.toUpperCase(), {
      font: FONT_TITLE, size: layout.fonts.HUD_HotKeys.size * K, color: GOLD, z: 12,
    });
    const gem = atlasIcon(this.ui, rel(origin, A.cooldownGem, x, y), A.cooldownGem.uv, 9);
    gem.setVisible(false); oom.setVisible(false); overlay.setVisible(false); borderU.setVisible(false);
    const pipRect = rel(origin, A.pipRect, x, y);
    const pipW = (A.fullPip.size[0] as number) * K, pipH = (A.fullPip.size[1] as number) * K;
    const maxPips = i === 3 ? 3 : 5;
    const pipsE: Icon[] = []; const pipsF: Icon[] = [];
    for (let k = 0; k < maxPips; k++) {
      const px = maxPips <= 1 ? pipRect.x : pipRect.x + k * (pipRect.w - pipW) / (maxPips - 1);
      const pr = { x: px, y: pipRect.y, w: pipW, h: pipH };
      pipsE.push(atlasIcon(this.ui, pr, A.emptyPip.uv, 2));
      pipsF.push(atlasIcon(this.ui, pr, A.fullPip.uv, 3));
      pipsF[k].setVisible(false);
    }
    const sheen = fxAnim(this.ui, rel(origin, A.sheenFX, x, y), 11, A.sheenFX);
    const glint = fxAnim(this.ui, rel(origin, A.glintFX, x, y), 11, A.glintFX);
    const hit = new Button(this.ui, iconR, '', () => {}, { z: 13 });
    hit.panel.setColors(0x000000, 0x000000, 0x000000); hit.panel.mat.uniforms.uAlpha.value = 0; hit.panel.mat.uniforms.uBorderW.value = 0;
    return { i, x, y, w: ABILITY_ICON, h: ABILITY_ICON, icon, borderA, borderU, overlay, oom, costBg, cost, cd, cdl, key: keyL, gem, pipsE, pipsF, hit, sheen, glint, prevCd: -1 };
  }

  private mkPassive(r: Rect, origin: number[]): PassiveSlot {
    const P = layout.passive;
    const icon = new Icon(this.ui, r, null, 5);
    const borderA = atlasIcon(this.ui, rel(origin, P.borderAvailable, r.x, r.y), P.borderAvailable.uv, 6);
    const borderU = atlasIcon(this.ui, rel(origin, P.borderUnavailable, r.x, r.y), P.borderUnavailable.uv, 6);
    const overlay = atlasIcon(this.ui, rel(origin, P.overlayUnavailable, r.x, r.y), P.overlayUnavailable.uv, 7);
    const oom = atlasIcon(this.ui, rel(origin, P.iconOom, r.x, r.y), P.iconOom.uv, 7);
    const cd = new CooldownRadial(this.ui, r, 8, P.cooldownFX.uv);
    const cdR = rel(origin, P.cooldown, r.x, r.y);
    const cdl = new Label(this.ui, cdR.x + cdR.w / 2, cdR.y, '', {
      font: FONT_TITLE, size: layout.fonts.HUD_CounterMedium.size * K, color: rgb(layout.fonts.HUD_CounterMedium.color), anchorX: 'center', z: 10,
    });
    oom.setVisible(false); overlay.setVisible(false); borderU.setVisible(false); cd.setVisible(false);
    const sheen = fxAnim(this.ui, rel(origin, P.sheenFX, r.x, r.y), 11, P.sheenFX);
    const glint = fxAnim(this.ui, rel(origin, P.glintFX, r.x, r.y), 11, P.glintFX);
    const hit = new Button(this.ui, r, '', () => {}, { z: 13 });
    hit.panel.setColors(0x000000, 0x000000, 0x000000); hit.panel.mat.uniforms.uAlpha.value = 0; hit.panel.mat.uniforms.uBorderW.value = 0;
    return { x: r.x, y: r.y, w: r.w, h: r.h, icon, borderA, borderU, overlay, oom, cd, cdl, hit, sheen, glint, prevCd: -1 };
  }

  private updSpell(s: SpellSlot, W: World, P: Unit, i: number) {
    const st = P.spells[i]; const slot = SLOTS[i] as Slot;
    const rank = st.rank;
    const ddCost = this.dd?.spells[i]?.cost;
    const cost = rank > 0 ? (spellInfo(P, slot).cost) : (ddCost?.[0] ?? 0);
    const oom = rank > 0 && cost > 0 && P.mp < cost;
    const ready = canCast(W, P, slot);
    // 未学习：原版 Desaturate + OverlayUnavailable，不再叠加 setDim（会过黑）
    s.icon.setDim(rank > 0 && !ready && st.cd <= 0 && !oom);
    s.icon.setGray(rank === 0);
    s.borderA.setVisible(rank > 0);
    s.borderU.setVisible(rank === 0);
    s.overlay.setVisible(rank === 0);
    s.oom.setVisible(oom && st.cd <= 0);
    const showCost = cost > 0;
    s.costBg.setVisible(showCost);
    s.cost.set(showCost ? String(Math.round(cost)) : '');
    const f = st.cd > 0 ? st.cd / Math.max(0.1, st.maxCd) : 0;
    if (st.cd > 0) { s.cd.setFill(f); s.cd.setVisible(true); s.gem.setVisible(true); } else { s.cd.setVisible(false); s.gem.setVisible(false); }
    s.cdl.set(cdText(st.cd));
    this.tickFx(s, st.cd, st.rank > 0, W.time);
    const n = s.pipsE.length, pe = s.pipsE, pf2 = s.pipsF;
    for (let k = 0; k < pe.length; k++) pe[k].setVisible(k < n);
    for (let k = 0; k < pf2.length; k++) pf2[k].setVisible(k < rank);
  }

  private updPassive(P: Unit) {
    // 模拟层未跟踪被动冷却，本批只显示图标；冷却数字 / 径向遮罩留作缺口
    const on = !!this.dd?.passive;
    this.passive.icon.setVisible(on);
    this.passive.borderA.setVisible(on);
    this.passive.borderU.setVisible(false);
    this.passive.overlay.setVisible(false);
    this.passive.cd.setVisible(false);
    this.passive.cdl.set('');
    void P;
  }


  /** SheenFX = 冷却完成；GlintFX = 冷却跳变（阈值见 GLINT_JUMP，未核实）。 */
  private tickFx(s: { sheen: AtlasAnim; glint: AtlasAnim; prevCd: number }, cd: number, learned: boolean, now: number) {
    s.sheen.update(now); s.glint.update(now);
    if (!learned) { s.prevCd = cd; return; }
    if (s.prevCd < 0) { s.prevCd = cd; return; } // 开局不闪
    const drop = s.prevCd - cd;
    if (s.prevCd > 0 && cd <= 0) s.sheen.play(now);
    else if (cd > 0 && drop > Math.max(GLINT_JUMP, (1 / 15))) s.glint.play(now);
    s.prevCd = cd;
  }

  private showTip(W: World, P: Unit) {
    let si: SpellSlot | undefined; for (let k = 0; k < this.slots.length; k++) { const s = this.slots[k]; if (s.hit.hover && s.hit.visible) { si = s; break; } } // r3_aram_alloc：find 闭包改循环
    const pHover = this.passive.hit.hover && this.passive.hit.visible;
    let title = '', body = '', x = 0, y = 0, w = 0, h = 0;
    if (si) {
      const i = si.i; const st = P.spells[i]; const sp = this.dd?.spells[i];
      const slot = SLOTS[i] as Slot;
      const rank = st.rank;
      const cost = rank > 0 ? spellInfo(P, slot).cost : (sp?.cost?.[0] ?? 0);
      const cdArr = sp?.cooldown ?? [];
      const cd = st.cd > 0 ? (st.maxCd || cdArr[Math.max(0, rank - 1)] || 0) : (cdArr[Math.max(0, rank - 1)] ?? 0);
      title = sp?.name ?? SLOTS[i].toUpperCase();
      const meta = [`耗蓝 ${Math.round(cost)}`, `冷却 ${cd}`];
      if (rank > 0) meta.unshift(`等级 ${rank}`);
      body = meta.join('　') + (sp?.description ? '\n' + clean(sp.description) : '');
      x = si.x; y = si.y; w = si.w; h = si.h;
    } else if (pHover && this.dd) {
      title = this.dd.passive.name;
      body = clean(this.dd.passive.description ?? '');
      x = this.passive.x; y = this.passive.y; w = this.passive.w; h = this.passive.h;
    } else {
      this.tipBg.setVisible(false); this.tipTitle.setVisible(false); this.tipBody.setVisible(false);
      void W;
      return;
    }
    placeHoverTip(this.ui, { bg: this.tipBg, title: this.tipTitle, body: this.tipBody }, title, body, { x, y, w, h });
  }
}
