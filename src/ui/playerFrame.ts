import * as THREE from 'three';
import { Icon, Label, Panel, FONT_CJK, TEXT, type UiLayer, type Rect } from './ui';
import type { World, Unit } from '../game/sim/world';
import { ABILITY_K } from './abilityBar';
import layout from '../../config/playerframe_layout.json';

/**
 * gap 第 6 项第 2 批：原版 HUD 外框（HUDCenterFrame、头像框、等级框、经验弧）。
 * UV / 尺寸来自 UI.wad playerframe uibase + clarity_hudatlas；只读模拟（经验条读 P.xp）。
 * 头像图 官方 124，与技能栏同一 K=56/64。
 */

const K = ABILITY_K;
const ATLAS = layout.atlas.url as string;
const ATLAS_S = layout.atlas.size[0] as number;
const ORIGIN = layout.origin as number[];

export function pfRel(qX: number, qY: number, pos: number[], size: number[]): Rect {
  return {
    x: qX + (pos[0] - ORIGIN[0]) * K,
    y: qY + (pos[1] - ORIGIN[1]) * K,
    w: size[0] * K,
    h: size[1] * K,
  };
}

function crop(uv: number[]): [number, number, number, number] {
  return [uv[0] / ATLAS_S, uv[1] / ATLAS_S, uv[2] / ATLAS_S, uv[3] / ATLAS_S];
}
function atlasIcon(ui: UiLayer, r: Rect, uv: number[], z: number) {
  return new Icon(ui, r, ATLAS, z, { crop: crop(uv) });
}

/**
 * 原版 PlayerExp_BarTexture（UiElementEffectFillPercentageData）。
 * 填充轴向 uibase 未写，按峡谷经验弧自下而上实现，标未核实。
 * 纹理 UV 来自 hudatlas；uFill=1 显示整段弧。
 */
const EXP_VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const EXP_FS = `
uniform float uFill; uniform sampler2D uTex; uniform vec4 uUv; uniform float uHasTex;
varying vec2 vUv;
void main(){
  if (vUv.y > uFill) discard;
  vec2 uv = mix(uUv.xy, uUv.zw, vUv);
  gl_FragColor = uHasTex > 0.5 ? texture2D(uTex, uv) : vec4(0.0);
}
`;

class ExpFill {
  mat: THREE.ShaderMaterial; mesh: THREE.Mesh; obj: THREE.Group;
  constructor(ui: UiLayer, r: Rect, uv: number[], z: number) {
    this.obj = new THREE.Group(); (ui.parent ?? ui.root).add(this.obj);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: EXP_VS, fragmentShader: EXP_FS, transparent: true, depthTest: false, depthWrite: false,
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
    this.mesh.scale.set(r.w, r.h, 1); this.mesh.position.set(r.x + r.w / 2, -(r.y + r.h / 2), 0);
  }
  setFill(f: number) { this.mat.uniforms.uFill.value = Math.max(0, Math.min(1, f)); }
}

export class PlayerFrame {
  private exp!: ExpFill;
  constructor(private ui: UiLayer) {}

  /** 只画外框 / 经验弧；头像 Icon 与等级 Label 仍由 gameApp 按 L 挂接 */
  build(qX: number, qY: number) {
    const P = layout.portrait;
    const center = pfRel(qX, qY, layout.centerFrame.pos, layout.centerFrame.size);
    const under = pfRel(qX, qY, P.underlay.pos, P.underlay.size);
    const frame = pfRel(qX, qY, P.frameDefault.pos, P.frameDefault.size);
    const expR = pfRel(qX, qY, P.expBackdrop.pos, P.expBackdrop.size);
    atlasIcon(this.ui, center, layout.centerFrame.uv, 1);
    atlasIcon(this.ui, under, P.underlay.uv, 2);
    atlasIcon(this.ui, expR, P.expBackdrop.uv, 4);
    this.exp = new ExpFill(this.ui, expR, P.expFill.uv, 5);
    atlasIcon(this.ui, frame, P.frameDefault.uv, 6);
  }

  update(W: World, P: Unit) {
    if (!P || !this.exp) return;
    this.exp.setFill(xpFill(W, P));
  }
}

/** 经验条比例：rules.xpCurve.mExperienceRequiredPerLevel 为累计阈值（world.addXp 同一读法）。 */
export function xpFill(W: World, P: Unit): number {
  if (P.level >= 18) return 1;
  const req = W.rules.xpCurve.mExperienceRequiredPerLevel;
  const prev = P.level <= 1 ? 0 : (req[P.level - 2] ?? 0);
  const next = req[P.level - 1];
  if (next == null || next <= prev) return 0;
  return Math.max(0, Math.min(1, (P.xp - prev) / (next - prev)));
}

/** 属性读数：半透明底 + 描边，避免压在地图上看不清。官方此处是 statspanel，本地缺图，此底为适配。 */
export function buildStatsReadout(ui: UiLayer, L: { statsX: number; statsY: number; buffsPosX: number }) {
  const padX = 6, padY = 4, lineH = 11 * 1.2, lines = 4;
  const gap = 8;
  const maxBox = Math.max(88, L.buffsPosX - L.statsX - gap);
  const textW = Math.min(120, maxBox - padX * 2);
  const w = textW + padX * 2, h = lineH * lines + padY * 2;
  const bg = new Panel(ui, { x: L.statsX - padX, y: L.statsY - padY, w, h }, {
    radius: 3, alpha: 0.78, z: 7, top: 0x0a0a12, bottom: 0x07070c, border: 0x000000, borderW: 0,
  });
  const label = new Label(ui, L.statsX, L.statsY, '', {
    font: FONT_CJK, size: 11, color: TEXT, lineHeight: 1.2, maxWidth: textW, z: 8,
    outlineWidth: '14%', outlineColor: 0x000000,
  });
  return { bg, label, width: w, height: h };
}

/** 底板跟着文字实际排版变高/变宽，避免最后一行漏在底外。 */
export function fitStatsReadout(bg: Panel, label: Label) {
  const padX = 6, padY = 4;
  const sz = label.blockSize();
  if (!sz || sz.h < 8) return;
  bg.layout({ x: label.x - padX, y: label.y - padY, w: sz.w + padX * 2, h: sz.h + padY * 2 });
}
