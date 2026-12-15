// r3 alloc_p2：unitView 绑定姿态 rest / 逆绑定矩阵改成「同单位 ID 共用」后，数值与原来每实例各自 clone 的逐值相同（真实 ahri_skin0）。素材不在时跳过。运行：npx tsx tools/leak/unitViewRest.test.ts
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
const manifest = JSON.parse(readFileSync(resolve(ROOT, 'units', ID, 'unit.json'), 'utf8')).manifest ?? JSON.parse(readFileSync(resolve(ROOT, 'units', ID, 'unit.json'), 'utf8'));
const joints = (manifest.joints ?? JSON.parse(readFileSync(resolve(ROOT, 'units', ID, 'unit.json'), 'utf8')).joints) as { t: number[]; r: number[]; s: number[]; inverseBind: number[] }[];
// 原实现（58d9e43）：每个骨骼 clone 位置 / 四元数（normalize 之后）/ 缩放；sample 逐个写进 Float32Array
const oldRest = joints.map(j => { const b = new THREE.Bone(); b.position.fromArray(j.t); b.quaternion.fromArray(j.r).normalize(); b.scale.fromArray(j.s); return { p: b.position.clone(), q: b.quaternion.clone(), s: b.scale.clone() }; });
const oldOut = new Float32Array(joints.length * 10); oldRest.forEach((r, i) => { const o = i * 10; oldOut[o] = r.p.x; oldOut[o + 1] = r.p.y; oldOut[o + 2] = r.p.z; oldOut[o + 3] = r.q.x; oldOut[o + 4] = r.q.y; oldOut[o + 5] = r.q.z; oldOut[o + 6] = r.q.w; oldOut[o + 7] = r.s.x; oldOut[o + 8] = r.s.y; oldOut[o + 9] = r.s.z; });
const a = await UnitView.create(renderer, ID, 'hero'); const b = await UnitView.create(renderer, ID, 'hero');
assert.equal((a as any).rest, (b as any).rest, '同 ID 两个实例共用同一份 rest');
const fakeClip = { hashes: new Uint32Array(0), frameCount: 1, fps: 30, data: new Float32Array(0) } as any;
for (const v of [a, b]) { const out = new Float32Array(joints.length * 10); (v as any).sample(fakeClip, new Int32Array(0), 0, out); assert.equal(out.length, oldOut.length); for (let i = 0; i < out.length; i++) assert.ok(Object.is(out[i], oldOut[i]), 'rest[' + i + '] ' + out[i] + ' vs ' + oldOut[i]); }
const sa = a.mesh.skeleton, sb = b.mesh.skeleton; assert.equal(sa.boneInverses, sb.boneInverses, '逆绑定矩阵数组共用'); assert.equal(sa.bones.length, joints.length);
joints.forEach((j, i) => { const m = new THREE.Matrix4().fromArray(j.inverseBind); for (let k = 0; k < 16; k++) assert.ok(Object.is(sa.boneInverses[i].elements[k], m.elements[k]), 'inverse ' + i + '.' + k); });
assert.notEqual(sa, sb); assert.notEqual(sa.bones[0], sb.bones[0], '骨骼仍是每实例独立');
sa.bones[0].position.set(9, 9, 9); const out2 = new Float32Array(joints.length * 10); (b as any).sample(fakeClip, new Int32Array(0), 0, out2); assert.ok(Object.is(out2[0], oldOut[0]), '改一个实例的骨骼不影响别的实例 / rest');
a.dispose(); b.dispose(); assert.equal(UnitView.evictUnused(), 1); assert.equal((UnitView as any).skel.has(ID), false, 'evict 之后骨架缓存一起释放');
console.log('ALL OK（真实 ' + ID + '：' + joints.length + ' 骨骼，rest / 逆绑定矩阵与原实现逐值相同，实例间骨骼互相独立，evict 同步释放）');
