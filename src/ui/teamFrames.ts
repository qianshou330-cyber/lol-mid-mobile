/**
 * gap 第 6 项第 4 批：原版左侧队友头像栏。
 * 布局 / UV：UI.wad lol/teamframes uibase + uiframesonleft（config/teamframes_layout.json）。
 * 只读模拟状态，不写。点击 HitRegion 只设置 UnitOutlineInput.selected，不重写点选。
 * 屏幕位置见 teamFrameLayout()：源坐标 × h/1200，Anchor (0, 0.5) 未按竖直居中解释，标未核实。
 * 第 5 项收尾：接上 UltSheenFX（CooldownCompleteEffect）。
 */
import * as THREE from 'three';
import { Icon, Label, Button, FONT_TITLE, type UiLayer, type Rect } from './ui';
import { AtlasAnim } from './atlasAnim';
import type { World, Unit } from '../game/sim/world';
import layout from '../../config/teamframes_layout.json';

const SRC_H = 1200;
const E = (layout as any).elements as Record<string, any>;
const FONTS = (layout as any).fonts as Record<string, { size?: number; Color?: number[] }>;
const ATLAS = (layout as any).atlas.hud.url as string;
const ATLAS_S = (layout as any).atlas.hud.size[0] as number;
const FX_ATLAS = ((layout as any).atlas.ability.url as string) || '/riot/ux/lol/clarity_abilityatlas.png';
const FX_ATLAS_S = ((layout as any).atlas.ability.size?.[0] as number) ?? 1024;
const LEFT = (layout as any).leftRegion as { pos: number[]; size: number[]; layoutStyle?: string };
const STRIDE = ((layout as any).slotStride as number) ?? 93;
const MAX = ((layout as any).maxAllies as number) ?? 4;
const Z = 12;
const ROLE_ORDER: Record<string, number> = { top: 0, jungle: 1, mid: 2, bot: 3, support: 4 };

function rgb(c?: number[]) { return c && c.length >= 3 ? (c[0] << 16) | (c[1] << 8) | c[2] : 0xffffff; }
function fontOf(name: string) { const f = FONTS[name]; return { size: f?.size ?? 12, color: rgb(f?.Color) }; }
function crop(uv: number[], res = ATLAS_S): [number, number, number, number] {
  return [uv[0] / res, uv[1] / res, uv[2] / res, uv[3] / res];
}
function el(name: string): any {
  for (const [k, v] of Object.entries(E)) {
    if (k === name || k.endsWith('/' + name) || k.split('/').pop() === name) return v;
  }
  return null;
}
function local(ox: number, oy: number, s: number, pos?: number[], size?: number[]): Rect {
  const p = pos ?? [0, 0], sz = size ?? [1, 1];
  return { x: ox + p[0] * s, y: oy + p[1] * s, w: sz[0] * s, h: sz[1] * s };
}

/** 屏幕坐标：uiframesonleft 区域 (2, 180) 64×444，按 1600×1200 源坐标缩放。Anchor (0, 0.5) 未核实。 */
export function teamFrameLayout(w: number, h: number) {
  const s = h / SRC_H;
  return { x: LEFT.pos[0] * s, y: LEFT.pos[1] * s, s, w: LEFT.size[0] * s, h: LEFT.size[1] * s, stride: STRIDE * s };
}

class MeterFill {
  constructor(private icon: Icon, private full: Rect, private uv: number[]) {}
  private lastF = NaN; // r3_aram_alloc：比例没变就整段跳过（crop / layout / 可见性都只由 f 决定），不再每帧每条 meter 建 3 个对象
  set(ratio: number) {
    const f = Math.max(0, Math.min(1, ratio));
    if (f === this.lastF) return; this.lastF = f;
    const r = { ...this.full, w: Math.max(0.5, this.full.w * f) };
    const uv = this.uv;
    const u1 = uv[0] + (uv[2] - uv[0]) * f;
    this.icon.opts.crop = crop([uv[0], uv[1], u1, uv[3]]);
    this.icon.layout(r);
    this.icon.setVisible(f > 0.001);
  }
}

const CD_VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const CD_FS = `
uniform float uFill; uniform sampler2D uTex; uniform float uHasTex; uniform vec4 uUv;
varying vec2 vUv;
void main(){
  vec2 c = vUv - 0.5;
  float a = atan(c.x, c.y);
  float t = a < 0.0 ? a + 6.28318530718 : a;
  t /= 6.28318530718;
  if (t > uFill) discard;
  vec2 uv = mix(uUv.xy, uUv.zw, vUv);
  gl_FragColor = uHasTex > 0.5 ? texture2D(uTex, uv) : vec4(0.0, 0.26, 0.48, 0.85);
}`;

/** 原版 UiElementEffectCooldownRadialData：从 12 点顺时针扫过剩余冷却，UV 来自 TeamFrame0_UltCooldownFX。 */
class CooldownRadial {
  mat: THREE.ShaderMaterial; mesh: THREE.Mesh; obj: THREE.Group; rect: Rect;
  constructor(ui: UiLayer, rect: Rect, z: number, atlasUv?: number[]) {
    this.rect = rect;
    this.obj = new THREE.Group(); (ui.parent ?? ui.root).add(this.obj);
    const uv = atlasUv ?? [981, 278, 995, 292];
    this.mat = new THREE.ShaderMaterial({
      vertexShader: CD_VS, fragmentShader: CD_FS, transparent: true, depthTest: false, depthWrite: false,
      uniforms: {
        uFill: { value: 0 },
        uTex: { value: null },
        uHasTex: { value: 0 },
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

interface Slot {
  ox: number; oy: number;
  underlay: Icon; frame: Icon; deadUnderlay: Icon; deadFrame: Icon;
  portrait: Icon;
  hpBg: Icon; hpFill: MeterFill; hpFrame: Icon;
  parBlue: MeterFill; parYellow: MeterFill; parBlueIcon: Icon; parYellowIcon: Icon;
  ultBg: Icon; ultIcon: Icon; ultCd: CooldownRadial;
  level: Label; timer: Label;
  hit: Button;
  unit: Unit | null;
  ultUrl: string;
  ultSheen: AtlasAnim; prevUltCd: number;
}

/** r3_aram_alloc：复用缓冲，单遍收集（顺序同 units）+ 插入排序（比较器同原来；全序 id 兜底，结果与 Array.sort 相同）。调用方只在本次 update 内读取 */
const ALLY_BUF: Unit[] = [];
function allyBefore(a: Unit, b: Unit): number {
  const ra = ROLE_ORDER[a.ai?.role as string] ?? 99;
  const rb = ROLE_ORDER[b.ai?.role as string] ?? 99;
  if (ra !== rb) return ra - rb;
  return a.id - b.id;
}
function alliesOf(W: World, me: Unit): Unit[] {
  const out = ALLY_BUF; out.length = 0; const us = W.units;
  for (let i = 0; i < us.length; i++) {
    const u = us[i]; if (u.kind !== 'champion' || u.team !== me.team || u === me) continue;
    let j = out.length; out.push(u); while (j > 0 && allyBefore(out[j - 1], u) > 0) { out[j] = out[j - 1]; j--; } out[j] = u;
  }
  return out;
}

export class TeamFrames {
  private root = new THREE.Group();
  private ox = 0; private oy = 0; private s = 1; private stride = STRIDE; private built = false; private bw = -1; private bh = -1;
  private slots: Slot[] = [];
  hover: Unit | null = null;
  onSelect?: (u: Unit) => void;

  constructor(private ui: UiLayer) { (ui.parent ?? ui.root).add(this.root); }

  build(w: number, h: number) {
    const prev = this.ui.parent; this.ui.parent = this.root;
    try { this.buildInner(w, h); } finally { this.ui.parent = prev; }
    this.bw = w; this.bh = h;
    this.built = true;
  }

  private ic(name: string, zOff: number, ox: number, oy: number, s: number): Icon | null {
    const e = el(name); if (!e?.uv || e.tex !== 'assets/ux/lol/clarity_hudatlas.tex') return null;
    const r = local(ox, oy, s, e.pos, e.size);
    return new Icon(this.ui, r, ATLAS, Z + (e.layer ?? zOff), { crop: crop(e.uv, e.texRes?.[0] ?? ATLAS_S) });
  }

  private lab(name: string, ox: number, oy: number, s: number): Label {
    const e = el(name); const f = fontOf(e?.font ?? 'HUD_LevelTiny');
    const r = local(ox, oy, s, e?.pos, e?.size);
    const center = e?.align === 1;
    const x = center ? r.x + r.w / 2 : r.x;
    const y = r.y + (center ? Math.max(0, (r.h - (f.size ?? 12) * s) / 2) : 0);
    return new Label(this.ui, x, y, '', {
      font: FONT_TITLE,
      size: Math.max(6, (f.size ?? 12) * s),
      color: f.color,
      anchorX: center ? 'center' : 'left',
      z: Z + (e?.layer ?? 11),
    });
  }

  private buildInner(w: number, h: number) {
    const L = teamFrameLayout(w, h);
    this.ox = L.x; this.oy = L.y; this.s = L.s; this.stride = L.stride;
    this.slots = [];
    const hpG = el('TeamFrame0_HPBarTextureGreen');
    const parB = el('TeamFrame0_PARBarTextureBlue');
    const parY = el('TeamFrame0_PARBarTextureYellow');
    const port = el('TeamFrame0_Icon_Data');
    const ultE = el('TeamFrame0_Ult');
    const cdE = el('TeamFrame0_UltCooldownFX');
    const hitE = el('TeamFrame_HitRegion');
    for (let i = 0; i < MAX; i++) {
      const ox = this.ox, oy = this.oy + i * this.stride, s = this.s;
      const underlay = this.ic('TeamFrame0_FrameUnderlay', 1, ox, oy, s)!;
      const frame = this.ic('TeamFrame0_Frame', 7, ox, oy, s)!;
      const deadUnderlay = this.ic('TeamFrame0_FrameDeadUnderlay', 1, ox, oy, s)!;
      const deadFrame = this.ic('TeamFrame0_FrameDead', 7, ox, oy, s)!;
      const portrait = new Icon(this.ui, local(ox, oy, s, port.pos, port.size), null, Z + 2, { round: true, fit: 'cover' });
      const hpBg = this.ic('TeamFrame0_HPBackdrop', 8, ox, oy, s)!;
      const hpIcon = this.ic('TeamFrame0_HPBarTextureGreen', 9, ox, oy, s)!;
      const hpFill = new MeterFill(hpIcon, local(ox, oy, s, hpG.pos, hpG.size), hpG.uv);
      const hpFrame = this.ic('TeamFrame0_HPFrame', 10, ox, oy, s)!;
      const parBlueIcon = this.ic('TeamFrame0_PARBarTextureBlue', 9, ox, oy, s)!;
      const parYellowIcon = this.ic('TeamFrame0_PARBarTextureYellow', 9, ox, oy, s)!;
      const parBlue = new MeterFill(parBlueIcon, local(ox, oy, s, parB.pos, parB.size), parB.uv);
      const parYellow = new MeterFill(parYellowIcon, local(ox, oy, s, parY.pos, parY.size), parY.uv);
      const ultBg = this.ic('TeamFrame0_UltBg', 3, ox, oy, s)!;
      const ultIcon = new Icon(this.ui, local(ox, oy, s, ultE.pos, ultE.size), null, Z + 4, { fit: 'cover', round: true });
      const ultCd = new CooldownRadial(this.ui, local(ox, oy, s, cdE.pos, cdE.size), Z + (cdE.layer ?? 5), cdE.uv);
      const shE = el('TeamFrame0_UltSheenFX');
      const ultSheen = new AtlasAnim(this.ui, local(ox, oy, s, shE.pos, shE.size), Z + (shE.layer ?? 6), FX_ATLAS, {
        uv: shE.uv, frames: shE.frames ?? 10, fps: shE.fps ?? 30, framesPerRow: shE.framesPerRow ?? 10, atlasSize: shE.texRes?.[0] ?? FX_ATLAS_S,
      });
      const level = this.lab('TeamFrame0_Level', ox, oy, s);
      const timer = this.lab('TeamFrame0_Timer', ox, oy, s);
      const hitR = local(ox, oy, s, hitE.pos, hitE.size);
      const slot: Slot = {
        ox, oy, underlay, frame, deadUnderlay, deadFrame, portrait,
        hpBg, hpFill, hpFrame, parBlue, parYellow, parBlueIcon, parYellowIcon,
        ultBg, ultIcon, ultCd, ultSheen, level, timer, unit: null, ultUrl: '', prevUltCd: -1,
        hit: null as unknown as Button,
      };
      const hit = new Button(this.ui, hitR, '', () => { if (slot.unit) this.onSelect?.(slot.unit); }, { z: Z + 12, snd: null });
      hit.panel.mesh.visible = false;
      slot.hit = hit;
      this.hideSlot(slot, false);
      this.slots.push(slot);
    }
  }

  resize(w: number, h: number) {
    if (!this.built) return;
    if (w === this.bw && h === this.bh) return; // r3 alloc_p3：宽高没变不重建（以前每次 resize 都整组重建）
    // 先找出本框子树里的全部节点再摘：按钮里的 Panel 挂在按钮的 obj 下面，原来边遍历边 remove，按钮先被摘掉后它的 Panel 沿父链走不到 this.root，每重建一次就留下几个 Panel（节点和材质）
    const old = [...this.ui.nodes].filter(n => { for (let o: THREE.Object3D | null = n.obj; o; o = o.parent) if (o === this.root) return true; return false; }); // 审查 P1-5：ui.nodes 改 Set
    for (const n of old) { n.remove(); n.dispose(); } // r3 泄漏：resize（每次 resize / 横竖屏切换）重建时原来只 remove 不 dispose，旧 Label 的 troika 字形几何、Icon / Panel 材质和自己克隆的贴图一直留在 GPU
    for (const s of this.slots) s.ultCd.mat.dispose(); // CooldownRadial 不在 ui.nodes 里，材质自己释放（几何是共享 unitPlane）
    this.root.clear();
    this.slots = [];
    this.build(w, h);
  }

  private hideSlot(slot: Slot, vis: boolean) {
    for (const ic of [slot.underlay, slot.frame, slot.deadUnderlay, slot.deadFrame, slot.portrait, slot.hpBg, slot.hpFrame, slot.parBlueIcon, slot.parYellowIcon, slot.ultBg, slot.ultIcon]) ic.setVisible(vis);
    slot.hpFill.set(0); slot.parBlue.set(0); slot.parYellow.set(0);
    slot.ultCd.setVisible(false);
    slot.ultSheen.setVisible(false);
    slot.level.setVisible(vis); slot.timer.setVisible(false);
    slot.hit.setVisible(vis); slot.hit.setEnabled(vis);
    if (!vis) slot.unit = null;
  }

  update(W: World, me: Unit) {
    if (!this.built || !me) return;
    const allies = alliesOf(W, me);
    this.hover = null;
    for (let i = 0; i < MAX; i++) {
      const slot = this.slots[i];
      const u = allies[i];
      if (!u) { this.hideSlot(slot, false); continue; }
      slot.unit = u;
      const dead = !u.alive;
      slot.underlay.setVisible(!dead);
      slot.frame.setVisible(!dead);
      slot.deadUnderlay.setVisible(dead);
      slot.deadFrame.setVisible(dead);
      const url = (u.def?.dd?.icon as string | undefined) ?? null;
      if (url) { slot.portrait.setUrl(url); slot.portrait.setVisible(true); }
      else slot.portrait.setVisible(false);
      slot.portrait.setGray(dead);
      slot.hpBg.setVisible(true);
      slot.hpFrame.setVisible(true);
      slot.hpFill.set(u.maxHp > 0 ? u.hp / u.maxHp : 0);
      const energy = u.parType === 'energy';
      const mana = u.parType === 'mana';
      const pr = u.maxMp > 0 ? u.mp / u.maxMp : 0;
      if (mana) { slot.parYellow.set(0); slot.parBlue.set(pr); }
      else if (energy) { slot.parBlue.set(0); slot.parYellow.set(pr); }
      else { slot.parBlue.set(0); slot.parYellow.set(0); }
      const r = u.spells[3];
      const ultImg = u.def?.dd?.spells?.[3]?.image as string | undefined;
      slot.ultBg.setVisible(true);
      if (ultImg) {
        if (slot.ultUrl !== ultImg) { slot.ultUrl = ultImg; slot.ultIcon.setUrl(ultImg); }
        slot.ultIcon.setVisible(true);
        slot.ultIcon.setGray(dead || !r || r.rank <= 0);
      } else slot.ultIcon.setVisible(false);
      const onCd = !dead && r && r.rank > 0 && r.cd > 0 && r.maxCd > 0;
      slot.ultCd.setVisible(!!onCd);
      if (onCd) slot.ultCd.setFill(r.cd / r.maxCd);
      const now = W.time;
      slot.ultSheen.update(now);
      const ucd = r ? r.cd : 0;
      const learned = !!(r && r.rank > 0) && !dead;
      if (slot.prevUltCd < 0) slot.prevUltCd = ucd;
      else if (learned && slot.prevUltCd > 0 && ucd <= 0) slot.ultSheen.play(now);
      slot.prevUltCd = learned ? ucd : -1;
      slot.level.set(String(u.level));
      slot.level.setVisible(!dead);
      if (dead) {
        const left = Math.max(0, Math.ceil(u.respawnAt - W.time));
        slot.timer.set(String(left));
        slot.timer.setVisible(true);
      } else slot.timer.setVisible(false);
      slot.hit.setVisible(true); slot.hit.setEnabled(true);
      if (slot.hit.hover) this.hover = u;
    }
  }
}
