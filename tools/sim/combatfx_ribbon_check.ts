/** 弹道丝带首帧自检：新建丝带的第一帧不能连到「上一次用过的槽位残留点 / 世界原点」，否则会画出一条白色长光束（阿狸 Q 出手首帧，第六轮定位）。
 *  用法：npx tsx tools/sim/combatfx_ribbon_check.ts
 *  做法：造一个不带 WebGL 的 RiftCombatFx，先让一发弹体飞到远处并结束（槽位里留下旧点），再在另一处新建弹体，
 *  检查创建首帧 ribbon 顶点的最大延伸（只看 XZ）≤ 一个宽度级别，而不是几千～上万单位。 */
import * as THREE from 'three';
import { RiftCombatFx } from '../../src/render/riftVfx/combatFx';
let fails = 0; const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const scene = new THREE.Scene(); const camera = new THREE.PerspectiveCamera(30, 2, 10, 20000);
const fx = new RiftCombatFx({ scene, camera, height: () => 0, visible: () => true, bodyY: () => 100, mobile: true, playerTeam: () => 0 } as any);
const owner: any = { kind: 'champion', def: { id: 'Ahri' }, alive: true, x: 0, z: 0 };
const proj = (id: number, x: number, z: number, alive = true): any => ({ id, owner, alive, px: x, pz: z, x, z, y: 100, width: 80 });
const W: any = { projectiles: [] };
const ribbonExtent = () => { const tr = (fx as any).trails.find((t: any) => t.m.visible); if (!tr) return -1; const A = tr.m.geometry.getAttribute('position').array as Float32Array; let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let k = 0; k < A.length; k += 3) { a = Math.min(a, A[k]); b = Math.max(b, A[k]); c = Math.min(c, A[k + 2]); d = Math.max(d, A[k + 2]); } return Math.hypot(b - a, d - c); };
// 1) 第一发：飞几帧后结束，槽位里留下 (3000, 4000) 附近的旧点
for (let i = 0; i < 6; i++) { W.projectiles = [proj(1, 3000 + i * 30, 4000)]; fx.update(W, 1 / 30, 1); }
W.projectiles = []; for (let i = 0; i < 12; i++) fx.update(W, 1 / 30, 1);
// 2) 第二发：在远处 (9224, 13758) 新建，只看创建首帧
W.projectiles = [proj(2, 9224, 13758)]; fx.update(W, 1 / 30, 1);
const e1 = ribbonExtent(); ok(e1 >= 0 && e1 < 400, '复用槽位的新丝带首帧最大延伸 ' + e1.toFixed(0) + ' < 400（修前约 ' + Math.hypot(9224 - 3150, 13758 - 4000).toFixed(0) + '）');
// 3) 全新槽位（零初始）同样不能连到世界原点
const fx2 = new RiftCombatFx({ scene: new THREE.Scene(), camera, height: () => 0, visible: () => true, bodyY: () => 100, mobile: true, playerTeam: () => 0 } as any);
W.projectiles = [proj(3, 9224, 13758)]; fx2.update(W, 1 / 30, 1);
const tr2 = (fx2 as any).trails.find((t: any) => t.m.visible); const A2 = tr2.m.geometry.getAttribute('position').array as Float32Array;
let m2 = 0; for (let k = 0; k < A2.length; k += 3) m2 = Math.max(m2, Math.hypot(-A2[k] - 9224, A2[k + 2] - 13758));
ok(m2 < 400, '全新槽位首帧离弹体最远顶点 ' + m2.toFixed(0) + ' < 400（修前 = 到世界原点 ≈ ' + Math.hypot(9224, 13758).toFixed(0) + '）');
// 4) 飞行中丝带长度仍随飞行变长（修复不能把拖尾缩没）
for (let i = 1; i <= 10; i++) { W.projectiles = [proj(3, 9224 + i * 40, 13758)]; fx2.update(W, 1 / 30, 1); }
const A3 = tr2.m.geometry.getAttribute('position').array as Float32Array; let mx = 0; for (let k = 0; k < A3.length; k += 3) mx = Math.max(mx, Math.hypot(-A3[k] - (9224 + 400), A3[k + 2] - 13758));
ok(mx > 150 && mx < 700, '飞行 10 帧后丝带长度 ' + mx.toFixed(0) + ' 在 150–700 之间');
console.log(fails ? 'FAILED ' + fails : 'ALL OK'); process.exit(fails ? 1 : 0);
