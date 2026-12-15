// r3 leakfix 候选 1 + 3：addViewCore 生命周期单测（纯 node，不依赖 three / DOM）。运行：npx tsx tools/leak/addViewCore.test.ts
import assert from 'node:assert/strict';
import { addViewCore, type ViewTable } from '../../src/app/addViewCore';

class FakeView { disposed = 0; inScene = false; dispose() { this.disposed++; this.inScene = false; } }
interface U { id: number }
interface V { u: U; view: FakeView }
function table() { const m = new Map<number, V>(); return Object.assign(m, {}) as Map<number, V> & ViewTable<V>; }
let gen = 0;
function run(u: U, o: { build?: (v: FakeView) => V; afterSet?: (t: V) => void; views?: Map<number, V>; create?: () => Promise<FakeView>; gen0?: number } = {}) {
  const views = o.views ?? table(); const errors: unknown[] = []; const made: FakeView[] = [];
  const p = addViewCore<U, FakeView, V>({
    u, gen: o.gen0 ?? gen, curGen: () => gen, views,
    create: o.create ?? (async () => { const v = new FakeView(); made.push(v); return v; }),
    build: o.build ?? (view => { view.inScene = true; return { u, view }; }),
    afterSet: o.afterSet, onError: e => errors.push(e),
  });
  return { p, views, errors, made };
}
const tests: [string, () => Promise<void>][] = [];
const t = (n: string, f: () => Promise<void>) => tests.push([n, f]);

t('正常路径：登记进 views、不 dispose、afterSet 被调用', async () => {
  let after = 0; const r = run({ id: 1 }, { afterSet: () => after++ }); const v = await r.p;
  assert.ok(v); assert.equal(r.views.get(1), v); assert.equal(v!.view.disposed, 0); assert.equal(v!.view.inScene, true); assert.equal(after, 1); assert.equal(r.errors.length, 0);
});
t('build 抛错（scene.add / worldBox / Animator）→ view 被 dispose 一次、不入表、onError 一次', async () => {
  const r = run({ id: 2 }, { build: view => { view.inScene = true; throw new Error('worldBox boom'); } }); const v = await r.p;
  assert.equal(v, null); assert.equal(r.views.size, 0); assert.equal(r.made[0].disposed, 1); assert.equal(r.made[0].inScene, false); assert.equal(r.errors.length, 1);
});
t('views.set 之后 afterSet（syncView）抛错 → 从 views 摘掉并 dispose 一次，不重复释放', async () => {
  const r = run({ id: 3 }, { afterSet: () => { throw new Error('syncView boom'); } }); const v = await r.p;
  assert.equal(v, null); assert.equal(r.views.has(3), false); assert.equal(r.made[0].disposed, 1); assert.equal(r.errors.length, 1);
});
t('afterSet 抛错时只摘自己登记的条目：表里已被换成别的视图则不动它', async () => {
  const r = run({ id: 4 }, { afterSet: t0 => { const other: V = { u: { id: 4 }, view: new FakeView() }; r.views.set(4, other); throw new Error('x'); } }); await r.p;
  assert.ok(r.views.get(4)); assert.equal(r.views.get(4)!.view.disposed, 0); assert.equal(r.made[0].disposed, 1);
});
t('create 本身抛错：没有 view，不 dispose，onError 一次，不入表', async () => {
  const r = run({ id: 5 }, { create: async () => { throw new Error('load fail'); } }); const v = await r.p;
  assert.equal(v, null); assert.equal(r.views.size, 0); assert.equal(r.errors.length, 1);
});
t('回大厅后才加载完（代数变了）：dispose 一次，不入表，不报错', async () => {
  const r = run({ id: 6 }, { gen0: gen - 1 }); const v = await r.p;
  assert.equal(v, null); assert.equal(r.views.size, 0); assert.equal(r.made[0].disposed, 1); assert.equal(r.errors.length, 0);
});
t('dispose 自己抛错：不死循环，onError 收到，不再二次 dispose', async () => {
  let calls = 0; const bad = new FakeView(); bad.dispose = () => { calls++; throw new Error('dispose boom'); };
  const r = run({ id: 7 }, { create: async () => bad, build: () => { throw new Error('b'); } }); const v = await r.p;
  assert.equal(v, null); assert.equal(calls, 1); assert.equal(r.errors.length, 2);
});

t('候选 3：同一个 Unit 重复 addView → 丢弃新的（dispose 一次），旧的原样保留、不 dispose', async () => {
  const u = { id: 10 }; const views = table(); const old: V = { u, view: new FakeView() }; views.set(10, old);
  const r = run(u, { views }); const v = await r.p;
  assert.equal(v, null); assert.equal(views.get(10), old); assert.equal(old.view.disposed, 0); assert.equal(r.made[0].disposed, 1); assert.equal(r.errors.length, 0);
});
t('候选 3：不同 Unit 同 id（上一局残留）→ 旧的 dispose 一次并被新的接替', async () => {
  const views = table(); const old: V = { u: { id: 11 }, view: new FakeView() }; views.set(11, old);
  const r = run({ id: 11 }, { views }); const v = await r.p;
  assert.ok(v); assert.equal(views.get(11), v); assert.equal(old.view.disposed, 1); assert.equal(v!.view.disposed, 0);
});
t('候选 3：同一个 Unit 并发两次 addView → 只留一个，另一个被 dispose 一次', async () => {
  const u = { id: 12 }; const views = table();
  const a = run(u, { views }), b = run(u, { views }); const [va, vb] = await Promise.all([a.p, b.p]);
  assert.equal([va, vb].filter(Boolean).length, 1); assert.equal(views.size, 1);
  const kept = (va ?? vb)!; const dropped = (va ? b : a).made[0];
  assert.equal(kept.view.disposed, 0); assert.equal(dropped.disposed, 1);
});
t('候选 3：build 抛错时，已被替换掉的旧视图不会被二次 dispose，表里不留脏条目', async () => {
  const views = table(); const old: V = { u: { id: 13 }, view: new FakeView() }; views.set(13, old);
  const r = run({ id: 13 }, { views, build: () => { throw new Error('b'); } }); await r.p;
  assert.equal(views.has(13), false); assert.equal(old.view.disposed, 1); assert.equal(r.made[0].disposed, 1);
});

let fail = 0;
for (const [n, f] of tests) { try { await f(); console.log('ok  ', n); } catch (e) { fail++; console.log('FAIL', n, e); } }
console.log(fail ? `${fail} 个失败` : `ALL OK (${tests.length})`); if (fail) process.exit(1);
