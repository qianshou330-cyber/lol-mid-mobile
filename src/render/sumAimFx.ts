import * as THREE from 'three';
import type { SumShape } from '../ui/summonerAim';
import { GroundMesh, mkMat, LINE_FRAG, CIRCLE_FRAG } from './riftVfx/aimGlow';

/**
 * gap 召唤师技能 B6：D/F 瞄准指示（范围圈 + 瞄准点 / 方向线）。纯显示，不碰模拟。
 * 第一次 show 才往场景里放东西（没放过召唤师技能指示的对局，场景和旧版完全一样）；颜色 / 透明度是自己定的简化样式（没有原版召唤师指示贴图），README 标「未核实」。
 * 审查 audit_1 P1-5：原来是平面 RingGeometry + depthTest:false + renderOrder 999、整组取施法者一个高度 → 坡上错位、画在墙和模型前面。
 * 现在复用 AimGlow 的贴地网格（每个顶点按 height 采样，gameApp 峡谷传 nav.heightVis）：depthTest 打开 + polygonOffset(-2,-4)（mkMat），
 * renderOrder 射程圈 5 / 方向线 6 / 落点 7；网格按 LoL 坐标建，挂在一个 X 取反的子组下（同 world3）。mesh 名 sumAim_range / sumAim_line / sumAim_dot。
 */
const GOLD = new THREE.Color(0xf0d890), GOLD_EDGE = new THREE.Color(0xfff4d0);
export class SumAimFx {
  private g: THREE.Group | null = null; private ring: GroundMesh | null = null; private line: GroundMesh | null = null; private dot: GroundMesh | null = null;
  constructor(private scene: THREE.Object3D, _toThree: (x: number, y: number, z: number) => THREE.Vector3, private height: (x: number, z: number) => number) {}
  private build() {
    const g = new THREE.Group(); g.name = 'sumAim'; g.scale.set(-1, 1, 1); g.visible = false;
    const cu = (kind: number, op: number) => ({ uR: { value: 1 }, uTime: { value: 0 }, uKind: { value: kind }, uOpacity: { value: op }, uColor: { value: GOLD }, uEdge: { value: GOLD_EDGE } });
    this.ring = new GroundMesh(g, mkMat(CIRCLE_FRAG, cu(1, 0.85)), 'sumAim_range'); this.ring.mesh.renderOrder = 5;
    this.line = new GroundMesh(g, mkMat(LINE_FRAG, { uLen: { value: 1 }, uW: { value: 14 }, uArrow: { value: 1 }, uTime: { value: 0 }, uOpacity: { value: 0.7 }, uColor: { value: GOLD }, uEdge: { value: GOLD_EDGE } }), 'sumAim_line'); this.line.mesh.renderOrder = 6;
    this.dot = new GroundMesh(g, mkMat(CIRCLE_FRAG, cu(0, 0.95)), 'sumAim_dot'); this.dot.mesh.renderOrder = 7;
    this.scene.add(g); this.g = g;
  }
  show(s: SumShape) {
    if (!this.g) this.build(); const g = this.g!; g.visible = true; const h = this.height;
    if (s.range > 0) { this.ring!.mat.uniforms.uR.value = s.range; this.ring!.set(h, s.px, s.pz, 0, 1, s.range + 3, -s.range - 3, s.range + 3); } else this.ring!.hide();
    const dx = s.ax - s.px, dz = s.az - s.pz; const L = Math.hypot(dx, dz);
    const showAim = (s.kind === 'point' || s.kind === 'dir') && L > 1;
    if (showAim) { const w = Math.max(14, s.width || 14); const u = this.line!.mat.uniforms; u.uLen.value = L; u.uW.value = w; u.uArrow.value = Math.min(40, L * 0.5); this.line!.set(h, s.px, s.pz, dx / L, dz / L, w / 2 + 4, 0, L); } else this.line!.hide();
    if (s.kind === 'point' && L > 1) { this.dot!.mat.uniforms.uR.value = 30; this.dot!.set(h, s.ax, s.az, 0, 1, 33, -33, 33); } else this.dot!.hide();
  }
  hide() { if (this.g) this.g.visible = false; }
  get visible() { return !!this.g?.visible; }
}
