// r3 leakfix 候选 2：用真实单位（本地素材 assets_riot/public/riot/units/ahri_skin0）把 UnitView.create → dispose → evictUnused 整条正常加载流程跑一遍（fetch 读本地文件）。
// 素材不在时跳过（退出码 0，打印 SKIP）。运行：npx tsx tools/leak/unitViewFlow.test.ts
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';

const ROOT = resolve(import.meta.dirname, '../../assets_riot/public/riot');
const ID = 'ahri_skin0';
if (!existsSync(resolve(ROOT, 'units', ID, 'unit.json'))) { console.log('SKIP：本地没有', ID, '素材'); process.exit(0); }
(globalThis as any).fetch = async (url: string) => {
  const f = resolve(ROOT, url.replace(/^\/riot\//, '')); if (!existsSync(f)) return { ok: false, status: 404 } as any;
  const buf = readFileSync(f); const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
  return { ok: true, status: 200, arrayBuffer: async () => ab, json: async () => JSON.parse(buf.toString('utf8')) } as any;
};
const { UnitView } = await import('../../src/render/unitView');
const renderer = { extensions: { has: () => true } } as unknown as THREE.WebGLRenderer;
const tick = () => new Promise<void>(r => setTimeout(r, 0));

const a = await UnitView.create(renderer, ID, 'hero'); const b = await UnitView.create(renderer, ID, 'hero');
const uses = (UnitView as any).uses.get(ID);
assert.deepEqual({ live: uses.live, pending: uses.pending }, { live: 2, pending: 0 });
const sh = await UnitView.shared.get(ID)!;
const maps = a.subMats.filter(m => (m as THREE.MeshLambertMaterial).map).map(m => (m as THREE.MeshLambertMaterial).map!);
assert.ok(maps.length >= 1, '应有带贴图的材质'); assert.equal(a.subMats.length, b.subMats.length); assert.ok(a.subMats.every((m, i) => m === b.subMats[i]), '两个实例共享同一批材质');
let geo = 0; sh.g.addEventListener('dispose', () => geo++); let texDisposed = 0; maps.forEach(t => t.addEventListener('dispose', () => texDisposed++));
// 还有活实例：不 evict
assert.equal(UnitView.evictUnused(), 0); a.dispose(); assert.equal(UnitView.evictUnused(), 0); assert.equal(geo, 0); assert.equal(sh.mats.dead, false);
// 最后一个实例 dispose 后 evict：几何 + 材质贴图各释放一次，表 dead
b.dispose(); assert.equal(UnitView.evictUnused(), 1); await tick(); await tick();
assert.equal(geo, 1); assert.equal(texDisposed, maps.length); assert.equal(sh.mats.dead, true); assert.equal(UnitView.shared.has(ID), false);
// 晚到：已 dispose 的实例再要材质 → 什么都不建
const before = sh.mats.size; await b.setSubmeshes(() => true); assert.equal(sh.mats.size, before); assert.equal(sh.mats.size, 0);
// 下一局同 ID 重新创建：走全新的共享条目，一切正常
const c = await UnitView.create(renderer, ID, 'hero'); const sh2 = await UnitView.shared.get(ID)!;
assert.notEqual(sh2, sh); assert.equal(sh2.mats.dead, false); assert.ok(c.subMats.some(m => m instanceof THREE.MeshLambertMaterial && m.map));
c.dispose(); assert.equal(UnitView.evictUnused(), 1);
console.log('ALL OK（真实 ' + ID + '：create ×2 → 共享 → dispose → evict → 晚到 setSubmeshes → 重新 create）');
