// r3 gap #7 英雄普攻范围圈（src/render/attackRangeFx.ts）离线单测：node，不开浏览器。
// 覆盖：按住显示 / 松手隐藏 / 半径 = 射程口径（和真 World.inRange 同边界）/ 射程变化跟着变 / 死亡·回城·结算隐藏 / 跟随英雄 / 每帧不新建几何 / dispose 后场景为空；大乱斗（classic=false）和峡谷（classic=true）各跑一遍。
// 运行：npx tsx tools/ui/attackRangeRing.test.ts
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { World } from '../../src/game/sim/world';
import { AttackRangeFx, attackRangeRadius, RING } from '../../src/render/attackRangeFx';

type U = any;
const hero = (o: Partial<U> = {}): U => ({ kind: 'champion', alive: true, x: 1000, z: 2000, range: 650, gameplayRadius: 65, ...o });
const mkW = (classic: boolean, o: any = {}): any => ({ classic, winner: null, passives: null, items: null, recall: classic ? { state: () => null } : null, ...o });
const view = (x: number, z: number, visible = true) => { const o = new THREE.Object3D(); o.position.set(-x, 0, z); o.visible = visible; return o; }; // three 坐标 X 取反
const ringOf = (scene: THREE.Scene) => scene.getObjectByName('attackRange') as THREE.Group | undefined;
const meshOf = (scene: THREE.Scene) => scene.getObjectByProperty('type', 'Mesh') as THREE.Mesh | undefined;
const centre = (m: THREE.Mesh) => { const P = m.geometry.getAttribute('position') as THREE.BufferAttribute; let sx = 0, sz = 0; for (let i = 0; i < P.count; i++) { sx += P.getX(i); sz += P.getZ(i); } return [sx / P.count, sz / P.count]; };
let n = 0; const ok = (name: string, f: () => void) => { f(); n++; console.log('  ok', name); };

for (const classic of [false, true]) {
  console.log(classic ? '== 峡谷（classic=true）' : '== 大乱斗（classic=false）');
  const scene = new THREE.Scene(); const W = mkW(classic); const P = hero(); const v = view(P.x, P.z);
  const fx = new AttackRangeFx(scene, () => 0);
  ok('构造后场景里只有一个根组，没触发前 mesh 不可见', () => { assert.ok(ringOf(scene)); assert.equal(meshOf(scene)!.visible, false); assert.equal(fx.stats.shown, false); });
  ok('按住 → 显示，半径 = range + gameplayRadius', () => { fx.update(W, P, true, v); const m = meshOf(scene)!; assert.equal(m.visible, true); assert.equal(fx.stats.radius, 715); assert.equal((m as any).material.uniforms.uR.value, 715); });
  ok('半径和真 World.inRange 同一边界（目标受击圈刚碰到圈 = 进射程，再远 1 = 出射程）', () => {
    const R = attackRangeRadius(W, P); const T = hero({ x: P.x + R + 65, z: P.z, gameplayRadius: 65 });
    assert.equal((World.prototype as any).inRange.call(W, P, T), true); T.x += 1; assert.equal((World.prototype as any).inRange.call(W, P, T), false);
  });
  ok('圈跟随英雄（顶点中心 = LoL 坐标 (x, z)），英雄移动后圈跟着走', () => { const m = meshOf(scene)!; let [cx, cz] = centre(m); assert.ok(Math.abs(cx - P.x) < 1 && Math.abs(cz - P.z) < 1, '中心 ' + cx + ',' + cz);
    fx.update(W, P, true, view(1500, 2600)); [cx, cz] = centre(m); assert.ok(Math.abs(cx - 1500) < 1 && Math.abs(cz - 2600) < 1); });
  ok('松手 → 隐藏', () => { fx.update(W, P, false, v); assert.equal(meshOf(scene)!.visible, false); assert.equal(fx.stats.shown, false); fx.update(W, P, true, v); assert.equal(meshOf(scene)!.visible, true); });
  ok('射程变化（装备加成 / 被动）→ 圈跟着变；加成与目标无关的装备项计入', () => {
    const W2 = mkW(classic, { items: { attackRangeBonus: () => 100 }, passives: { attackRangeBonus: (_u: U, t: U) => (t ? 999 : 0) } }); // 被动无目标时为 0（凯特琳夹子）
    fx.update(W2, P, true, v); assert.equal(fx.stats.radius, 815);
    const P2 = hero({ range: 550 }); fx.update(W, P2, true, v); assert.equal(fx.stats.radius, 615);
  });
  ok('近战英雄也有圈（range 175 + 65）', () => { fx.update(W, hero({ range: 175 }), true, v); assert.equal(fx.stats.radius, 240); });
  ok('死亡 → 隐藏；复活后按住再显示', () => { const D = hero({ alive: false }); fx.update(W, D, true, v); assert.equal(meshOf(scene)!.visible, false); fx.update(W, P, true, v); assert.equal(meshOf(scene)!.visible, true); });
  ok('结算（winner）→ 隐藏', () => { fx.update(mkW(classic, { winner: 100 }), P, true, v); assert.equal(meshOf(scene)!.visible, false); });
  ok('渲染根不可见 / 没有视图 / 没有英雄 → 隐藏', () => { fx.update(W, P, true, view(P.x, P.z, false)); assert.equal(meshOf(scene)!.visible, false); fx.update(W, P, true, null); assert.equal(meshOf(scene)!.visible, false); fx.update(W, null, true, v); assert.equal(meshOf(scene)!.visible, false); });
  if (classic) ok('回城（引导中）→ 隐藏', () => { fx.update(mkW(true, { recall: { state: () => ({ phase: 'channel' }) } }), P, true, v); assert.equal(meshOf(scene)!.visible, false); });
  ok('半径不变时每帧不新建几何 / 属性数组（零分配）', () => {
    fx.update(W, P, true, v); const m = meshOf(scene)!; const g0 = m.geometry, pos0 = g0.getAttribute('position'), idx0 = g0.getIndex(); const geos = new Set<THREE.BufferGeometry>();
    for (let i = 0; i < 300; i++) { fx.update(W, P, true, view(P.x + i, P.z - i)); geos.add(meshOf(scene)!.geometry); }
    assert.equal(geos.size, 1); assert.equal(meshOf(scene)!.geometry, g0); assert.equal(g0.getAttribute('position'), pos0); assert.equal(g0.getIndex(), idx0);
  });
  ok('线宽 / 颜色 / 不透明度来自 RING 常量', () => { const u = (meshOf(scene) as any).material.uniforms; assert.equal(u.uW.value, RING.width); assert.equal(u.uOpacity.value, RING.opacity); assert.ok(u.uColor.value === RING.color); });
  ok('dispose → 场景为空、几何 / 材质触发 dispose、再 update 是空操作', () => {
    const m = meshOf(scene)!; let gd = 0, md = 0; m.geometry.addEventListener('dispose', () => gd++); (m as any).material.addEventListener('dispose', () => md++);
    fx.dispose(); assert.equal(scene.children.length, 0); assert.equal(gd, 1); assert.equal(md, 1); fx.update(W, P, true, v); assert.equal(scene.children.length, 0); fx.dispose(); assert.equal(gd, 1);
  });
}

// ---------- 触发：电脑 A / X 选目标（真 PlayerControls）+ 手机按住（TouchHud.attackHeld）----------
import { PlayerControls } from '../../src/input/playerControls';
import { readFileSync } from 'node:fs';
import { attackRangeShow } from '../../src/render/attackRangeFx';
console.log('== 触发条件');
{
  const P: U = hero({ controlled: true, team: 100, def: { id: 'Ezreal' }, path: [], dest: null, pending: null, target: null, holdPos: false });
  const W: any = { units: [P], isVisibleTo: () => true, time: 0, classic: false };
  const orders: any[] = [];
  const ctl = new PlayerControls({ world: () => W, player: () => P, team: 100, unitAt: () => null, ground: (x: number, y: number) => [x, y], uiBlock: () => false, order: ((t: any, a: any, cb?: any) => { orders.push(t); cb?.({ ok: true }); return { ok: true }; }) as any, inFlight: () => false }, { set() {} } as any);
  const key = (k: string) => ctl.key({ key: k, ctrlKey: false, altKey: false, metaKey: false, repeat: false } as any);
  const want = () => attackRangeShow('game', ctl.mode, false);
  ok('没按键 → 不显示', () => assert.equal(want(), false));
  ok('按 A → 显示；按 X 同样（aram.bin evtPlayerAttackMove = [a],[x]）', () => { key('a'); assert.equal(want(), true); ctl.cancel(); assert.equal(want(), false); key('x'); assert.equal(want(), true); });
  ok('Esc / S / 右键 / 施法键取消 → 圈消失', () => { for (const k of ['escape', 's']) { key('a'); assert.equal(want(), true); key(k); assert.equal(want(), false); } key('a'); ctl.pointerDown({ button: 2, shiftKey: false, clientX: 0, clientY: 0 } as any); assert.equal(want(), false); key('a'); key('q'); assert.equal(want(), false); });
  ok('A 后左键点地面（下达攻击移动）→ 圈消失（端游：点下去就结束选择）', () => { key('a'); assert.equal(want(), true); const h = ctl.pointerDown({ button: 0, shiftKey: false, clientX: 500, clientY: 500 } as any); assert.equal(h, true); assert.notEqual(ctl.mode, 'armed'); assert.equal(want(), false); ctl.cancel(); });
  ok('J 原地不动不出圈', () => { key('j'); assert.equal(ctl.mode, 'hold'); assert.equal(want(), false); ctl.cancel(); });
  ok('死亡后按 A 不进入选择（PlayerControls 自己挡掉）', () => { const D = hero({ alive: false, controlled: true }); const c2 = new PlayerControls({ world: () => W, player: () => D, team: 100, unitAt: () => null, ground: () => [0, 0], uiBlock: () => false, order: (() => ({ ok: true })) as any, inFlight: () => false }, { set() {} } as any); assert.equal(c2.key({ key: 'a', ctrlKey: false, altKey: false, metaKey: false } as any), false); assert.equal(c2.mode, 'none'); });
  ok('手机：按住普攻 / 补兵 / 推塔键（attackHeld）→ 显示，松手 → 不显示；不在对局页面不显示', () => { assert.equal(attackRangeShow('game', 'none', true), true); assert.equal(attackRangeShow('game', 'none', false), false); assert.equal(attackRangeShow('lobby', 'armed', true), false); assert.equal(attackRangeShow('front', 'none', true), false); });
  ok('TouchHud.attackHeld = atkHeld > 0；atkHeld 在普攻 / 补兵 / 推塔三个键按下 +1、松手 -1（源码断言）', () => {
    const s = readFileSync('src/ui/touch/touchHud.ts', 'utf8'); assert.match(s, /get attackHeld\(\): boolean \{ return this\.atkHeld > 0; \}/);
    assert.match(s, /t === this\.atk \|\| t === this\.lastHit \|\| t === this\.turretKey\) \{[\s\S]{0,260}this\.atkHeld\+\+/); assert.match(s, /this\.atkHeld = Math\.max\(0, this\.atkHeld - 1\)/);
    const g = readFileSync('src/app/gameApp.ts', 'utf8'); assert.match(g, /attackRangeShow\(state\.phase, ctl\.mode, !!touchHud\?\.attackHeld\)/); assert.match(g, /attackRangeI\?\.dispose\(\); attackRangeI = null;/);
  });
}
console.log('attackRangeRing: PASS (' + n + ' 项)');
