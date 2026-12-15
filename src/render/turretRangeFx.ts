import * as THREE from 'three';
import type { World, Unit } from '../game/sim/world';
import { GroundMesh, mkMat, CIRCLE_FRAG, type HFn } from './riftVfx/aimGlow';

/**
 * 审查 audit_1 P1-4：防御塔攻击范围圈（只峡谷 map11，gameApp 只在峡谷 new；大乱斗不建任何对象）。纯表现层，只读模拟。
 * 每帧找离玩家最近的存活敌方防御塔（不含泉水 shrine），玩家中心离塔 < 塔射程 + SHOW_MARGIN 时画圈：
 *  - 半径 = 模拟里这座塔的 u.range（world.ts 塔选目标：dist ≤ R + 目标半径，即目标的受击圈碰到这个圈就进射程）；不硬编码数值
 *  - 复用 AimGlow 的贴地网格 + CIRCLE_FRAG（kind 1 虚线发光外环），高度用 nav.heightVis；depthTest + polygonOffset（mkMat），renderOrder 5
 *  - 越近越实（最外 SHOW_MARGIN 内渐显）；塔正锁定玩家时整圈加亮
 * SHOW_MARGIN 350 是审查建议值（手游走近敌塔出圈的距离没有 wad 读数，非 wad 读数）。颜色自定（非原版素材）。
 * 测试钩子 H3：根组 / mesh 名 'turretRange'，stats 只读。
 */
export const TURRET_RANGE = { SHOW_MARGIN: 350, FADE: 150, color: new THREE.Color(1.0, 0.26, 0.2), edge: new THREE.Color(1.0, 0.72, 0.6) };
export class TurretRangeFx {
  readonly root = new THREE.Group(); private g: GroundMesh; private t = 0;
  stats = { shown: false, turretId: -1, radius: 0, dist: 0, opacity: 0, locked: false };
  constructor(parent: THREE.Object3D, private h: HFn) {
    this.root.name = 'turretRange'; parent.add(this.root);
    this.g = new GroundMesh(this.root, mkMat(CIRCLE_FRAG, { uR: { value: 1 }, uTime: { value: 0 }, uKind: { value: 1 }, uOpacity: { value: 0 }, uColor: { value: TURRET_RANGE.color }, uEdge: { value: TURRET_RANGE.edge } }), 'turretRange');
    this.g.mesh.renderOrder = 5;
  }
  update(W: World | null | undefined, P: Unit | null | undefined, dt: number) {
    this.t += dt; const S = this.stats;
    let best: Unit | null = null, bd = Infinity;
    // r3_turret_death：胜负已分（水晶爆炸演出）时整圈关掉；塔死亡（!u.alive）下面的筛选当帧就跳过它，圈同帧换到下一座活塔或隐藏
    if (W && P && P.alive && !W.winner) for (const u of W.units) {
      if (u.kind !== 'turret' || u.sub === 'shrine' || !u.alive || u.team === P.team) continue;
      const d = Math.hypot(u.x - P.x, u.z - P.z); if (d < bd) { bd = d; best = u; }
    }
    const R = best ? best.range : 0; const M = TURRET_RANGE.SHOW_MARGIN;
    if (!best || !(R > 0) || bd >= R + M) { this.g.hide(); S.shown = false; S.turretId = -1; S.opacity = 0; return; }
    const locked = best.target === P; const op = Math.min(1, Math.max(0, (R + M - bd) / TURRET_RANGE.FADE)) * (locked ? 1 : 0.75);
    const u = this.g.mat.uniforms; u.uR.value = R; u.uTime.value = this.t; u.uOpacity.value = op;
    this.g.set(this.h, best.x, best.z, 0, 1, R + 3, -R - 3, R + 3);
    Object.assign(S, { shown: true, turretId: best.id, radius: R, dist: bd, opacity: op, locked });
  }
  hide() { this.g.hide(); this.stats.shown = false; }
}
