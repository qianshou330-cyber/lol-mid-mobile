// P2-3 离线单测：弹体系统 kill() 后同一帧活粒子数 = 0、group 摘出场景、挂载网格数 0；stop() 对照仍留拖尾；旧版精灵拖尾 killTrail。
// 运行：cd /workspace/aram3d_audit_p2 && npx tsx tools/vfx/verify_proj_kill.ts
import * as THREE from 'three';
import { SystemInstance, StructureVfx } from '../../src/render/vfx/runtime';
import { Vfx } from '../../src/render/vfx';
let ok = 0, bad = 0; const T = (n: string, c: boolean, extra = '') => { (c ? ok++ : bad++); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? '  ' + extra : '')); };

// 最小的发射器定义：不需要贴图（kind quad，没贴图时不画、但粒子照样模拟），untilStopped 一直发射，粒子寿命 3 秒、particleLinger 2 秒
const def = () => ({ emitters: [{ name: 'e0', rate: { c: [60] }, particleLifetime: { c: [3] }, particleLinger: 2, lifetime: 100, primitive: {} }, { name: 'e1', rate: { c: [40] }, particleLifetime: { c: [3] }, particleLinger: 2, lifetime: 100, primitive: {} }] });
const owner: any = { cache: { texture: () => null, mesh: () => null, missing: new Set(), defs: { systems: {} } }, renderer: null, root: new THREE.Group(), frameStats: { meshMs: 0, mesh: 0, attached: 0 }, systems: [] };
function mk() {
  const root = new THREE.Group(); owner.root = root;
  const s = new SystemInstance(owner, owner.cache, def() as any, false, 'game', { untilStopped: true, rand: (() => { let x = 1; return () => (x = (x * 16807) % 2147483647) / 2147483647; })(), follow: () => ({ pos: new THREE.Vector3(1, 2, 3) }) } as any);
  root.add(s.group); return { s, root };
}
function step(s: SystemInstance, n: number) { for (let i = 0; i < n; i++) s.update(1 / 30); }

{ // A. stop() 对照：发出的粒子还在（拖尾）
  const { s } = mk(); step(s, 20); const before = s.count; s.stop(); step(s, 1);
  T('A1 对照：stop() 之后下一帧粒子还在（旧行为）', before > 0 && s.count > 0, 'before=' + before + ' after1=' + s.count);
}
{ // B. kill()：同一帧为 0
  const { s, root } = mk(); step(s, 20); const before = s.count;
  s.kill();
  T('B1 kill() 之前有活粒子', before > 0, 'count=' + before);
  T('B2 kill() 同一帧 count = 0', s.count === 0);
  T('B3 kill() 后 disposed、done、stopped', s.disposed && s.done && s.stopped);
  T('B4 group 已摘出场景', s.group.parent === null && root.children.length === 0);
  step(s, 5); T('B5 kill() 之后继续 update 不会复活', s.count === 0 && s.group.parent === null);
  s.kill(); T('B6 kill() 幂等', s.count === 0);
}
{ // C. kill() 在 stop() 之后调（turretAttackFx / champFx 的实际顺序之一）
  const { s } = mk(); step(s, 10); s.stop(); s.kill(); T('C1 stop() 后 kill() 仍是 0', s.count === 0 && s.disposed);
}
{ // D. 走 StructureVfx.update：kill 的系统在同一次 update 里被压缩出 systems，且别的系统不受影响
  const sv: any = Object.create(StructureVfx.prototype); sv.frameStats = { meshMs: 0, mesh: 0, attached: 0 };
  const a = mk().s, b = mk().s; sv.systems = [a, b]; step(a, 15); step(b, 15);
  const nb = b.count; a.kill(); sv.update(1 / 30);
  T('D1 StructureVfx.update 后被 kill 的系统已移出列表', sv.systems.length === 1 && sv.systems[0] === b);
  T('D2 其它系统（非弹道）不受影响，仍在发射 / 淡出', !b.disposed && b.count > 0, 'before=' + nb + ' after=' + b.count);
  // E. 非弹道系统照旧：fadeOut 仍走淡出，不会被一帧收掉
  b.fadeOut(0.25); sv.update(1 / 30); T('E1 fadeOut 的系统下一帧仍在淡出（没被一帧收掉）', !b.disposed && b.fade > 0 && b.fade < 1, 'fade=' + b.fade.toFixed(3));
}

{ // F. 旧版精灵拖尾（vfx.trail）：killTrail(pos) 只收这发弹道的拖尾粒子和条带，别的弹道 / 非拖尾粒子不动
  const v: any = Object.create(Vfx.prototype); const removed: string[] = [];
  const part = (name: string, trailOf?: THREE.Vector3) => ({ name, trailOf, t: 0, life: 0.35, obj: { removeFromParent() { removed.push(name); } }, mat: { dispose() {} } });
  const posA = new THREE.Vector3(), posB = new THREE.Vector3();
  v.parts = [part('trailA1', posA), part('trailA2', posA), part('trailB', posB), part('burst')];
  const rib = (name: string) => ({ pts: [{ p: new THREE.Vector3(), t: 0 }], mesh: { removeFromParent() { removed.push(name); }, material: { dispose() {} } }, geo: { dispose() {} } });
  const rA = rib('ribA'), rB = rib('ribB'); v.ribbons = [rA, rB]; v.feeds = new WeakMap(); v.feeds.set(posA, new Map([['x', rA]])); v.feeds.set(posB, new Map([['x', rB]]));
  v.killTrail(posA);
  T('F1 killTrail：这发弹道的 2 个拖尾粒子当场移除', removed.includes('trailA1') && removed.includes('trailA2') && v.parts.length === 2);
  T('F2 killTrail：别的弹道拖尾和非拖尾粒子（命中爆炸）不动', v.parts.map((p: any) => p.name).join() === 'trailB,burst' && !removed.includes('trailB') && !removed.includes('burst'));
  T('F3 killTrail：这发弹道的条带当场移除，别的条带保留', removed.includes('ribA') && !removed.includes('ribB') && v.ribbons.length === 1 && v.ribbons[0] === rB);
  v.killTrail(posA); T('F4 killTrail 幂等', v.parts.length === 2 && v.ribbons.length === 1);
}
console.log(ok + ' PASS / ' + bad + ' FAIL'); process.exit(bad ? 1 : 0);
