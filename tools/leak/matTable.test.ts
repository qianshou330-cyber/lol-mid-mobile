// r3 leakfix 候选 2：材质表 evict 之后不再收新材质 + UnitView 晚到 setSubmeshes 不泄漏。运行：npx tsx tools/leak/matTable.test.ts
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { MatTable, type MatLike } from '../../src/render/matTable';
import { UnitView } from '../../src/render/unitView';

class FakeMat implements MatLike { disposed = 0; mapDisposed = 0; map = { dispose: () => { this.mapDisposed++; } }; dispose() { this.disposed++; } }
const tests: [string, () => Promise<void>][] = [];
const t = (n: string, f: () => Promise<void>) => tests.push([n, f]);
const tick = () => new Promise<void>(r => setTimeout(r, 0));

// ---------- MatTable（纯逻辑）----------
t('正常路径：同键只 make 一次，返回同一个 Promise，不 dispose', async () => {
  const tb = new MatTable<FakeMat>(); const hid = new FakeMat(); let made = 0;
  const mk = async () => { made++; return new FakeMat(); };
  const a = tb.get('k', mk, hid), b = tb.get('k', mk, hid); assert.equal(a, b); assert.equal(made, 1);
  const m = await a; await tick(); assert.equal(m.disposed, 0); assert.equal(m.mapDisposed, 0); assert.equal(tb.dead, false);
});
t('evict：表内已有材质（含贴图）各释放一次；skip 的占位材质不释放', async () => {
  const tb = new MatTable<FakeMat>(); const hid = new FakeMat();
  const m1 = await tb.get('a', async () => new FakeMat(), hid); const m2 = await tb.get('b', async () => hid, hid);
  tb.evict(hid); tb.evict(hid); await tick();
  assert.equal(m1.disposed, 1); assert.equal(m1.mapDisposed, 1); assert.equal(hid.disposed, 0); assert.equal(m2, hid); assert.equal(tb.size, 0);
});
t('evict 时还在创建中的材质：创建完立刻释放一次（贴图也释放）', async () => {
  const tb = new MatTable<FakeMat>(); const hid = new FakeMat(); let release!: () => void; const gate = new Promise<void>(r => (release = r)); const late = new FakeMat();
  const p = tb.get('slow', async () => { await gate; return late; }, hid);
  tb.evict(hid); assert.equal(late.disposed, 0); release(); assert.equal(await p, late); await tick();
  assert.equal(late.disposed, 1); assert.equal(late.mapDisposed, 1);
});
t('evict 之后晚到的 get：不调用 make、不写表、返回 fallback（不会创建没人释放的材质）', async () => {
  const tb = new MatTable<FakeMat>(); const hid = new FakeMat(); tb.evict(hid); let made = 0;
  const m = await tb.get('x', async () => { made++; return new FakeMat(); }, hid);
  assert.equal(m, hid); assert.equal(made, 0); assert.equal(tb.size, 0);
});
t('材质创建失败（reject）：evict 不抛未处理异常', async () => {
  const tb = new MatTable<FakeMat>(); const hid = new FakeMat(); const p = tb.get('bad', async () => { throw new Error('tex load fail'); }, hid); p.catch(() => undefined);
  tb.evict(hid); await tick();
});

// ---------- UnitView 实例（真 three 材质，贴图键 '' → 不走 loadTexture）----------
function fakeView(id: string, table: MatTable<THREE.Material>) {
  const uv = new UnitView() as any;
  uv.data = { manifest: { submeshes: [{ name: 'body', start: 0, count: 3, visible: true, texture: '' }, { name: 'Rubble', start: 3, count: 3, visible: false, texture: '' }] } };
  uv.sharedMats = table; uv.renderer = {}; uv.sid = id; uv.subMats = [UnitView.HIDDEN, UnitView.HIDDEN];
  return uv as UnitView & { subMats: THREE.Material[] };
}
function registerShared(id: string, table: MatTable<THREE.Material>) {
  const g = new THREE.BufferGeometry(); const log = { geoDisposed: 0 }; g.addEventListener('dispose', () => log.geoDisposed++);
  UnitView.shared.set(id, Promise.resolve({ g, mats: table })); (UnitView as any).tables.set(id, table); return log;
}
t('UnitView 正常路径：setSubmeshes 建出材质、写进共享表和 subMats；多个实例共享同一个材质', async () => {
  const table = new MatTable<THREE.Material>(); const a = fakeView('t_norm', table), b = fakeView('t_norm', table);
  await a.setSubmeshes((_n, vis) => vis); await b.setSubmeshes((_n, vis) => vis);
  assert.ok(a.subMats[0] instanceof THREE.MeshLambertMaterial); assert.equal(a.subMats[0], b.subMats[0]); assert.equal(a.subMats[1], UnitView.HIDDEN); assert.equal(table.size, 1);
});
t('UnitView：evictUnused 之后，晚到的 setSubmeshes 不再往旧表建材质（subMats 是隐藏材质、表是空的）', async () => {
  const table = new MatTable<THREE.Material>(); const id = 't_evict'; const log = registerShared(id, table);
  const v = fakeView(id, table); await v.setSubmeshes((_n, vis) => vis); const first = v.subMats[0] as THREE.Material; let firstDisposed = 0; first.addEventListener('dispose', () => firstDisposed++);
  (UnitView as any).uses.set(id, { live: 0, pending: 0 }); assert.ok(UnitView.evictUnused() >= 1); await tick();
  assert.equal(log.geoDisposed, 1); assert.equal(firstDisposed, 1); assert.equal(table.dead, true); assert.equal(UnitView.shared.has(id), false);
  const late = fakeView(id, table); await late.setSubmeshes(() => true); // 晚到：两个子网格都想显示
  assert.equal(late.subMats[0], UnitView.HIDDEN); assert.equal(late.subMats[1], UnitView.HIDDEN); assert.equal(table.size, 0);
});
t('UnitView：evictUnused 跳过还有活实例 / 还在 init 的单位，表不 dead', async () => {
  for (const [id, uses] of [['t_live', { live: 1, pending: 0 }], ['t_pend', { live: 0, pending: 1 }]] as const) {
    const table = new MatTable<THREE.Material>(); const log = registerShared(id, table); (UnitView as any).uses.set(id, { ...uses });
    UnitView.evictUnused(); await tick();
    assert.equal(table.dead, false); assert.equal(log.geoDisposed, 0); assert.equal(UnitView.shared.has(id), true);
    UnitView.shared.delete(id); (UnitView as any).tables.delete(id); (UnitView as any).uses.delete(id);
  }
});
t('UnitView：实例 dispose 之后调用 setSubmeshes → 不建材质、不写表、不改 subMats', async () => {
  const table = new MatTable<THREE.Material>(); const v = fakeView('t_disp', table); v.dispose(); await v.setSubmeshes(() => true);
  assert.equal(table.size, 0); assert.equal(v.subMats[0], UnitView.HIDDEN);
});
t('UnitView：setSubmeshes 等待期间实例被 dispose → 晚到结果不写 subMats', async () => {
  const table = new MatTable<THREE.Material>(); const v = fakeView('t_race', table); const pr = v.setSubmeshes(() => true); v.dispose(); await pr;
  assert.equal(v.subMats[0], UnitView.HIDDEN);
});

let fail = 0;
for (const [n, f] of tests) { try { await f(); console.log('ok  ', n); } catch (e) { fail++; console.log('FAIL', n, e); } }
console.log(fail ? `${fail} 个失败` : `ALL OK (${tests.length})`); if (fail) process.exit(1);
