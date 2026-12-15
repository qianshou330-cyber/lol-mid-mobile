import * as THREE from 'three';
import type { World, Unit } from '../game/sim/world';
import { GroundMesh, type HFn } from './riftVfx/aimGlow';

/**
 * r3 gap #7「操作反馈」最后一块：英雄普攻范围圈（脚下的细环）。纯表现层，只读模拟；大乱斗和峡谷共用（没触发过就不建任何对象）。
 *
 * 半径（口径）= 英雄当前攻击距离 + 己方受击半径，和 World.inRange 同一公式的「己方部分」：
 *   inRange: 目标中心距 ≤ u.range + 加成 + u.gameplayRadius + 目标.gameplayRadius；
 *   → 目标的受击圈碰到这个圈就进射程（和 turretRangeFx 画塔射程圈同一约定，也是 Wiki「Attack range」的画法）。
 *   加成 = passives.attackRangeBonus(u, null)（需要目标的被动，如凯特琳夹子，无目标时为 0）+ items.attackRangeBonus（奥术瞄准 / 疾射火炮，与目标无关）。
 * 触发（由 gameApp 传 show）：电脑 = 按 A / X 进入攻击移动选目标期间（端游原版，脚下出范围圈）；手机 = 按住普攻 / 补兵 / 推塔键期间。
 *   手机端「何时出现」未核实：静止的手游参考图 / 官方片段都没有圈，ref_video_1205 实战片段里常有细环，但录屏里「有环但没按住」和「按住但没环」的帧都有，量不出确切规律。按住才显示只是依据前者定的默认（README 有帧号对照）。
 * 外观：细环（线宽 RING.width（2.4）单位，约等于手游录屏里 2~3 px / 2560 的细线）+ 淡暖黄色，无内圈 / 无渐变填充（录屏里量不到）；颜色、不透明度是参照录屏目测定的，非 wad 读数。
 * 性能：一个 GroundMesh + 一个 ShaderMaterial，常驻复用；半径不变时每帧只改顶点高度，不新建对象；dispose() 释放几何 / 材质并摘下节点。
 * 测试钩子：根组 / mesh 名 'attackRange'，stats 只读。
 */
export const RING = { width: 2.4, opacity: 0.85, color: new THREE.Color(1.0, 0.93, 0.72), PAD: 6, STEP: 32 };

const VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv; uniform float uR, uPad, uW, uOpacity; uniform vec3 uColor;
void main() {
  vec2 p = (vUv * 2.0 - 1.0) * (uR + uPad); float d = abs(length(p) - uR);
  float a = (1.0 - smoothstep(uW * 0.5, uW * 0.5 + 1.6, d)) * uOpacity; if (a < 0.004) discard;
  gl_FragColor = vec4(uColor * a, a);
}`;

/** 什么时候出圈（gameApp 和单测共用）：对局中，且电脑在 A / X 选目标（PlayerControls.mode === 'armed'）或手机正按着普攻 / 补兵 / 推塔键（TouchHud.attackHeld）。 */
export const attackRangeShow = (phase: string, ctlMode: string, attackHeld: boolean) => phase === 'game' && (ctlMode === 'armed' || attackHeld);

/** 圈半径（游戏单位）：range + 加成 + 己方 gameplayRadius。读不到射程返回 0（调用方不画）。 */
export function attackRangeRadius(W: World, P: Unit): number {
  const bonus = (W.passives?.attackRangeBonus(P, null) ?? 0) + (W.items?.attackRangeBonus(P, P) ?? 0); // items 的第二个参数不参与计算（_t），传自己满足签名
  const r = P.range + bonus + P.gameplayRadius; return r > 0 && isFinite(r) ? r : 0;
}

export class AttackRangeFx {
  readonly root = new THREE.Group(); private g: GroundMesh; private disposed = false;
  stats = { shown: false, radius: 0, x: 0, z: 0 };
  constructor(parent: THREE.Object3D, private h: HFn) {
    this.root.name = 'attackRange'; parent.add(this.root);
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { uR: { value: 100 }, uPad: { value: RING.PAD }, uW: { value: RING.width }, uOpacity: { value: RING.opacity }, uColor: { value: RING.color } },
      transparent: true, depthWrite: false, depthTest: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, toneMapped: false });
    this.g = new GroundMesh(this.root, mat, 'attackRange', RING.STEP); this.g.mesh.renderOrder = 4;
  }
  /** 每帧：show = 输入层说该显示；view = 英雄渲染根（插值后的位置，three 坐标 X 取反；没有 = 不画）。 */
  update(W: World | null | undefined, P: Unit | null | undefined, show: boolean, view: THREE.Object3D | null | undefined) {
    if (this.disposed) return;
    if (!show || !W || !P || !P.alive || W.winner || !view || !view.visible || W.recall?.state(P)) { this.hide(); return; }
    const R = attackRangeRadius(W, P); if (!(R > 0)) { this.hide(); return; }
    const x = -view.position.x, z = view.position.z, e = R + RING.PAD; // root 在 three 坐标（X 取反），网格按 LoL 坐标
    this.g.mat.uniforms.uR.value = R; this.g.set(this.h, x, z, 0, 1, e, -e, e);
    const S = this.stats; S.shown = true; S.radius = R; S.x = x; S.z = z;
  }
  hide() { this.g.hide(); this.stats.shown = false; }
  /** 回大厅 / 换局：几何 + 材质释放、节点摘掉；之后 update 是空操作（gameApp 把引用置空，下局第一次触发再建）。 */
  dispose() {
    if (this.disposed) return; this.disposed = true; this.g.hide(); this.root.remove(this.g.mesh); this.g.geo.dispose(); this.g.mat.dispose(); this.root.parent?.remove(this.root); this.stats.shown = false;
  }
}
