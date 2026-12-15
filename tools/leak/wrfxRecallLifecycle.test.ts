// r11 泄漏：wrfx 回城法阵（WrIngameFx.recalls / pools.recall）在「反复回城 / 打断 / 完成 / 被杀 / 多人同时」后是否配平。node，不开浏览器。
// 背景：第十轮拉克丝 E2E 在打断回城后偶尔读到 liveOthers=1（别的英雄的法阵还活着）。本测试把「模拟里的回城状态」当真值，逐步核对：
//   · 每一步：wrfx 里「没有收尾」的法阵数 = 模拟里 phase==='channel' 且可见的单位数（孤儿 = 0）；
//   · 结尾：把所有回城取消并走完溶解时间后，recalls=0、pools.recall.inUse=0、场景里可见的 recall 组=0；
//   · 池只增不泄：pools.recall.created 不随轮数增长。
// 运行：npx tsx tools/leak/wrfxRecallLifecycle.test.ts
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildWorld, addChamp, place, DT } from '../sim/p2fix_kit';
import { WrIngameFx } from '../../src/render/wrfx';

const w: any = buildWorld('map11');
const ids = ['Garen', 'Darius', 'Lux', 'Ashe', 'Ahri', 'Jinx', 'Thresh', 'LeeSin', 'Teemo', 'Annie'];
const champs: any[] = ids.map((id, i) => addChamp(w, id, i < 5 ? 100 : 200, i % 5, i === 0));
const me = champs[0];
champs.forEach((c, i) => place(c, 800 + (i % 5) * 220, 900 + Math.floor(i / 5) * 260)); // 己方泉水外的空地，互不打扰；不依赖 AI
const root = new THREE.Group(); const cam = new THREE.PerspectiveCamera(40, 16 / 9, 10, 20000); cam.position.set(0, 3000, 1500); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(true);
const fogged = new Set<number>(); // 引导开始那一刻不可见的单位：wrfx 按设计不建法阵（雾里不画），不算缺失
let vis = true; const hidden = new Set<number>();
const fx = new WrIngameFx({ root, camera: cam, ground: () => 0, meshOf: () => null, heightOf: () => 180, visible: (u: any) => vis && !hidden.has(u.id) } as any);
fx.ready.catch(() => undefined); // node 里没有 Image，贴图加载会失败；法阵用空贴图照样建几何 / 材质
let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
let steps = 0; let orphanMax = 0; let mismatch = 0;
const live = () => (fx.stats().live as any).recall as number;
const recallsOf = () => (fx as any).recalls as { u: any; endKind: string }[];
function tick(n = 1, updateEvery = 1) {
  for (let i = 0; i < n; i++) {
    w.step(DT); steps++;
    for (const e of w.events) { if (e.t === 'recall' && e.ev === 'channel' && (hidden.has(e.u.id) || !vis)) fogged.add(e.u.id); fx.onEvent(e, w); } w.events.length = 0; fx.onStep(w);
    if (steps % updateEvery === 0) fx.update(w);
    // 不变式：没收尾的法阵 ⇔ 模拟里在引导的可见单位
    const open = recallsOf().filter(r => !r.endKind).map(r => r.u.id).sort();
    const inCh = champs.filter(c => { const s = w.recall.state(c); return s && s.phase === 'channel'; }).map(c => c.id); for (const id of [...fogged]) if (!inCh.includes(id)) fogged.delete(id);
    const want = inCh.filter(id => !fogged.has(id)).sort();
    if (open.join() !== want.join()) { mismatch++; if (mismatch < 4) console.log('不一致 step', steps, 'wrfx', open, 'sim', want); }
    orphanMax = Math.max(orphanMax, open.filter(id => !inCh.includes(id)).length); // 孤儿 = wrfx 还在引导、模拟里已不在引导
  }
}
const secs = (s: number, ue = 1) => tick(Math.round(s / DT), ue);
const created = () => ((fx.stats().pools as any).recall.created as number);
const rows: any[] = [];
const REASONS = ['move', 'death', 'finish', 'damageEarly', 'stun', 'item', 'restart'];
for (let round = 1; round <= 8; round++) {
  const updateEvery = round % 3 === 0 ? 5 : 1; // 低帧率轮：每 5 个逻辑步才渲染一次
  for (let cyc = 0; cyc < 12; cyc++) {
    // 随机一批英雄（含玩家）同时开始回城
    const who = champs.filter(c => c.alive && (c === me || rnd() < 0.5));
    for (const c of who) { c.hp = c.maxHp; w.recall.start(c); }
    secs(0.2 + rnd() * 0.6, updateEvery); // 有的还在起手（cast），有的已进引导
    secs(rnd() * 4, updateEvery);
    for (const c of who) {
      const why = REASONS[Math.floor(rnd() * REASONS.length)];
      if (why === 'move') w.recall.onOrder(c, 'move');
      else if (why === 'death') { if (c.alive) w.kill(c, null); }
      else if (why === 'damageEarly') w.recall.onDamage(c, 50);
      else if (why === 'item') w.recall.onItem(c, 'nonexistent_item');
      else if (why === 'stun') { c.buffs.push({ kind: 'stun', until: w.time + 0.3 } as any); }
      else if (why === 'restart') { w.recall.cancel(c, 'move'); w.recall.start(c); }
      // 'finish'：什么都不做，等到 8 秒自然到达
    }
    if (rnd() < 0.3) { const c = champs[1 + Math.floor(rnd() * 9)]; hidden.add(c.id); } // 有的单位中途变成不可见（雾里）
    secs(rnd() < 0.5 ? 9 : 1.5, updateEvery); // 一半的轮次等回城走完
    hidden.clear();
    for (const c of champs) { if (!c.alive) { c.alive = true; c.hp = c.maxHp; c.deadAt = 0; } place(c, c.x, c.z); c.buffs = c.buffs.filter((b: any) => b.kind !== 'stun'); }
  }
  // 收尾：取消所有回城，走完溶解
  for (const c of champs) w.recall.cancel(c, 'move'); secs(3, 1);
  const open = recallsOf().length; const st = fx.stats() as any; let visGroups = 0; root.traverse(o => { if (o.visible && o.userData && o.userData.kind === 'recall') visGroups++; });
  rows.push({ round, steps, liveAfter: live(), inUseAfter: st.pools.recall.inUse, visibleGroups: visGroups, poolCreated: created(), orphanMax, mismatch });
  assert.equal(open, 0, '第 ' + round + ' 轮收尾后 wrfx.recalls 非空：' + JSON.stringify(recallsOf().map(r => [r.u.id, r.endKind])));
}
console.table(rows);
assert.ok(rows.every(r => r.liveAfter === 0), '收尾后仍有存活法阵');
assert.ok(rows.every(r => r.inUseAfter === 0), '收尾后池里仍有未归还的法阵');
assert.ok(rows.every(r => r.visibleGroups === 0), '收尾后场景里仍有可见的 recall 组');
assert.equal(orphanMax, 0, '出现过孤儿法阵（wrfx 里还在引导、模拟里已没有）');
assert.equal(mismatch, 0, 'wrfx 与模拟的引导状态逐步不一致 ' + mismatch + ' 次');
assert.ok(rows[rows.length - 1].poolCreated <= 12, '池创建数过多：' + rows[rows.length - 1].poolCreated);

// R11 补充 1：强制丢弃 interrupt 事件（模拟极端漏事件 / 状态直接清空）→ reconcileRecalls 必须在同拍/下帧收口，0 孤儿残留
{
  const c = champs[1];
  c.hp = c.maxHp; w.recall.start(c);
  secs(0.6, 1);
  assert.equal(recallsOf().filter(r => r.u === c && !r.endKind).length, 1, '强制丢事件前置：应已建回城法阵');
  // 取消模拟回城但不把产生的 interrupt 事件交给 fx.onEvent
  w.recall.cancel(c, 'move');
  w.events.length = 0;
  fx.onStep(w);
  fx.update(w);
  assert.equal(recallsOf().filter(r => r.u === c && !r.endKind).length, 0, '丢事件后 reconcileRecalls 必须立刻收口法阵');
  assert.ok(fx.log.some(e => e.kind === 'recall:reconcile' && (e as any).u === c.id), '应记录 recall:reconcile 日志');
  secs(1.0, 1);
  assert.equal(live(), 0, '溶解完毕后 live 应归零');
  assert.equal((fx.stats().pools as any).recall.inUse, 0, '溶解完毕后 pools.recall.inUse 应归零');
}

// R11 补充 2：引导中途进雾 / 出雾 → 3D 组可见性实时同步，取消后不残留
{
  const c = champs[2];
  c.hp = c.maxHp; w.recall.start(c);
  secs(0.6, 1);
  const inst = recallsOf().find(r => r.u === c && !r.endKind);
  assert.ok(inst && (inst as any).g.visible === true, '视野内引导应可见');
  hidden.add(c.id);
  fx.update(w);
  assert.equal((inst as any).g.visible, false, '中途进雾后法阵组应隐藏');
  hidden.delete(c.id);
  fx.update(w);
  assert.equal((inst as any).g.visible, true, '重新进入视野后法阵组应恢复可见');
  w.recall.cancel(c, 'move');
  secs(1.0, 1);
  assert.equal(live(), 0, '进出雾测试收尾后 live 应归零');
  assert.equal((fx.stats().pools as any).recall.inUse, 0, '进出雾测试收尾后 inUse 应归零');
}

console.log('wrfxRecallLifecycle: PASS');
process.exit(0);
