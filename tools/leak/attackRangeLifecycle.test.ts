// r3 泄漏：AttackRangeFx（英雄普攻范围圈）多轮「开局 → 触发若干帧 → 回大厅 dispose()」后几何 / 材质是否配平。node，不开浏览器。
// 统计：场景里出现过的每个 BufferGeometry / Material 登记一次，监听 dispose；每轮 dispose() 之后仍未释放的数应为 0，场景子节点为 0；
// 一局里只新建 1 个几何 + 1 个材质（射程变化时 GroundMesh 自己换网格尺寸，会先 geo.dispose() 释放旧缓冲，同一个几何对象继续用）。
// 模拟 gameApp 的用法：第一次触发才 new；射程中途变化（半径变 → 网格尺寸变 → 旧几何要释放）；回大厅 dispose 并置空，下局再建。
// 运行：npx tsx tools/leak/attackRangeLifecycle.test.ts
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AttackRangeFx } from '../../src/render/attackRangeFx';

const scene = new THREE.Scene();
const W: any = { classic: true, winner: null, passives: null, items: null, recall: { state: () => null } };
const P: any = { kind: 'champion', alive: true, x: 3000, z: 3000, range: 650, gameplayRadius: 65 };
const geos = new Set<THREE.BufferGeometry>(), mats = new Set<THREE.Material>(); const liveG = new Set<THREE.BufferGeometry>(), liveM = new Set<THREE.Material>();
const scan = () => scene.traverse(o => {
  const m = o as THREE.Mesh; const g = m.geometry, mt = m.material as THREE.Material | undefined;
  if (g && !geos.has(g)) { geos.add(g); liveG.add(g); g.addEventListener('dispose', () => { liveG.delete(g); gDisp++; }); }
  if (mt && !mats.has(mt)) { mats.add(mt); liveM.add(mt); mt.addEventListener('dispose', () => { liveM.delete(mt); mDisp++; }); }
});
// three 的 BufferAttribute 没有 dispose 事件；换尺寸时 GroundMesh 会 geo.dispose() 后重新 setAttribute，这里只数 geometry 对象本身（同一对象反复 dispose 不重复登记）
let gDisp = 0, mDisp = 0; const rows: any[] = []; let fx: AttackRangeFx | null = null;
for (let r = 1; r <= 8; r++) {
  const g0 = geos.size, m0 = mats.size; fx = new AttackRangeFx(scene, () => 0);
  for (let f = 0; f < 60; f++) {
    P.range = f < 20 ? 650 : f < 40 ? 800 : 175; // 射程变化（装备 / 英雄不同）→ 半径变
    fx.update(W, P, f % 15 < 10, new THREE.Object3D().translateX(-P.x - f).translateZ(P.z + f)); scan();
  }
  const inMatch = { geo: geos.size - g0, mat: mats.size - m0, children: scene.children.length };
  const gd0 = gDisp, md0 = mDisp; fx.dispose(); fx = null; scan(); const gdDelta = gDisp - gd0, mdDelta = mDisp - md0;
  rows.push({ round: r, newGeoThisMatch: inMatch.geo, newMatThisMatch: inMatch.mat, childrenInMatch: inMatch.children, disposeEvtGeo: gdDelta, disposeEvtMat: mdDelta, liveGeoAfterDispose: liveG.size, liveMatAfterDispose: liveM.size, sceneChildren: scene.children.length });
}
console.table(rows);
assert.ok(rows.every(x => x.liveGeoAfterDispose === 0 && x.liveMatAfterDispose === 0), 'dispose() 之后仍有未释放的几何 / 材质');
assert.ok(rows.every(x => x.sceneChildren === 0), 'dispose() 之后场景里还有范围圈节点');
assert.ok(rows.every(x => x.newGeoThisMatch === 1 && x.newMatThisMatch === 1 && x.childrenInMatch === 1), '一局里应该只新建 1 个几何 + 1 个材质、1 个根组（常驻复用，射程变化只重设网格）');
assert.ok(rows.every(x => x.disposeEvtGeo >= 1 && x.disposeEvtMat === 1), 'dispose() 没有触发几何 / 材质的 dispose');
console.log('attackRangeLifecycle: PASS');
