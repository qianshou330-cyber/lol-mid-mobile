import * as THREE from 'three';
import type { UnitView } from './unitView';
/**
 * 审查 P1-2（audit_4_perf.md）：单位 / 建筑视锥判定（只读、只影响渲染层）。
 *  - 每帧 renderGame 开头调一次 beginViewCull(camera)，用当前相机（含本帧 updateCamera 前的位置，最多差一帧）算视锥；
 *  - viewOnScreen(view)：按 UnitView.init 里放大过的包围球（bounds × CULL_SPHERE_SCALE）判在不在屏；
 *    不在屏的单位 gameApp 设 view.offscreen = true：只推进动作时间，不做逐骨骼采样（进屏那一帧 update 会立刻采样）。
 *  - 渲染本身的剔除由 three 用同一个包围球做（mesh.frustumCulled = true）。
 * 模块级复用 Frustum / Matrix4 / Sphere，每帧零分配。
 */
const _frustum = new THREE.Frustum(); const _pv = new THREE.Matrix4(); const _m = new THREE.Matrix4(); const _s = new THREE.Sphere();
/** 统计（__game.perf() 只读）：上一帧在屏 / 离屏的单位视图数 */
export const cullStats = { on: 0, off: 0 };
export function beginViewCull(camera: THREE.Camera) {
  camera.updateMatrixWorld(); _pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); _frustum.setFromProjectionMatrix(_pv);
  cullStats.on = cullStats.off = 0;
}
/** root 直接挂在 scene 下（gameApp addView），世界矩阵 = root 的 TRS × mesh 本地矩阵；这里按本帧 root 位置 / 朝向 / 缩放现算，不等渲染时 updateMatrixWorld */
export function viewOnScreen(view: UnitView): boolean {
  const mesh = view.mesh; const bs = mesh?.boundingSphere; const root = view.root;
  if (!bs || !root.visible) { cullStats.off++; return false; }
  _m.compose(root.position, root.quaternion, root.scale); mesh.updateMatrix(); _m.multiply(mesh.matrix);
  _s.copy(bs).applyMatrix4(_m);
  const on = _frustum.intersectsSphere(_s); if (on) cullStats.on++; else cullStats.off++; return on;
}
