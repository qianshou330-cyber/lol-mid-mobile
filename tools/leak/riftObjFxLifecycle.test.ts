// r3 泄漏：RiftObjFx（峡谷镀层 turretVis / 守卫台 / 碎片）多轮「开局 → 回大厅 clear()」后几何体是否配平。node，不开浏览器。
// 统计：场景里出现过的每个 BufferGeometry 登记一次；监听 dispose 事件。每轮 clear() 之后仍未 dispose 的几何体数应为 0。
// 运行：npx tsx tools/leak/riftObjFxLifecycle.test.ts
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { RiftObjFx } from '../../src/render/riftObjFx';

const scene = new THREE.Scene();
const fx = new RiftObjFx(scene, (x, y, z) => new THREE.Vector3(-x, y, z), () => 0, () => 100);
const turrets = Array.from({ length: 18 }, (_, i) => ({ id: 100 + i, kind: 'turret', sub: 'outer', team: i < 9 ? 100 : 200, alive: true, x: i * 100, z: 0, radius: 88, ai: { plates: 5, bulwark: 1 } }));
const W: any = { classic: true, time: 0, units: turrets };
const seen = new Set<THREE.BufferGeometry>(); const live = new Set<THREE.BufferGeometry>();
const rows: any[] = [];
for (let r = 1; r <= 6; r++) {
  let created = 0;
  for (const u of turrets) { u.alive = true; u.ai.plates = 5; }
  for (let f = 0; f < 40; f++) {
    W.time = r * 100 + f * 0.05; fx.update(W);
    if (f === 10) { turrets[0].ai.plates = 4; fx.onEvent({ t: 'plate', u: turrets[0], left: 4 } as any, W); }
    if (f === 20) turrets[3].alive = false;
    scene.traverse(o => { const g = (o as THREE.Mesh).geometry; if (g && !seen.has(g)) { seen.add(g); live.add(g); created++; g.addEventListener('dispose', () => live.delete(g)); } });
  }
  const inMatch = live.size;
  fx.clear();
  scene.traverse(o => { const g = (o as THREE.Mesh).geometry; if (g && !seen.has(g)) { seen.add(g); live.add(g); created++; g.addEventListener('dispose', () => live.delete(g)); } });
  rows.push({ round: r, createdThisRound: created, liveInMatch: inMatch, liveAfterClear: live.size, sceneChildren: scene.children.length });
}
console.table(rows);
assert.ok(rows.every(x => x.liveAfterClear === 0), 'clear() 之后仍有未 dispose 的几何体');
assert.ok(rows.every(x => x.sceneChildren === 0), 'clear() 之后场景里还有 riftObjFx 节点');
assert.ok(rows.slice(1).every(x => x.createdThisRound === rows[1].createdThisRound), '每轮新建数不一致');
console.log('riftObjFxLifecycle: PASS');
