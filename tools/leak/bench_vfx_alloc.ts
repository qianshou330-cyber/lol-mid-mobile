// r3 alloc_p2 微基准：node 里真实跑 vfx/value.ts 与 vfx/runtime.ts 的 Emitter（spawn / update / write），测 JS 分配量。
// 运行：nice -n 19 node --import tsx --min-semi-space-size=256 --max-semi-space-size=256 tools/leak/bench_vfx_alloc.ts
// 做法：半空间开到 256MB，循环期间不触发 GC，用 process.memoryUsage().heapUsed 的差当分配量（循环前先 gc 一次，需要 --expose-gc）。
import * as THREE from 'three';
const J = (o: unknown) => ({ ok: true, headers: { get: () => 'application/json' }, json: async () => o });
const defs = { systems: {} as Record<string, unknown>, structures: {} };
(globalThis as any).fetch = async (u: string) => (String(u).endsWith('assets.json') ? J({ tex: {}, mesh: {}, skinned: {} }) : J(defs));
(globalThis as any).document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_v: string) {} }) };
const { curve, birth, curveInto } = await import('../../src/render/vfx/value');
const { StructureVfx } = await import('../../src/render/vfx/runtime');
const gc = (globalThis as any).gc as (() => void) | undefined;
function measure(fn: () => void): number { gc?.(); const a = process.memoryUsage().heapUsed; fn(); const b = process.memoryUsage().heapUsed; return b - a; }
const KF = { t: [0, 0.5, 1], v: [[1, 1, 1], [2, 3, 4], [0, 1, 0]], rnd: [[[0, 1], [0.5, 1.5]], null, [[0, 1], [1, 2]]] as any };
let s = 12345; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
const N = 200000; const D3 = [1, 1, 1];
const out: Record<string, number> = {};
out['value.curve（3 关键帧，3 分量）字节/次'] = measure(() => { for (let i = 0; i < N; i++) curve(KF as any, (i % 100) / 100, D3); }) / N;
out['value.birth（带 2 张概率表）字节/次'] = measure(() => { for (let i = 0; i < N; i++) birth(KF as any, (i % 100) / 100, D3, rnd); }) / N;
// 发射器：Legacy 形状 + 旋转 + 一堆 birth 字段
const raw = (c: number) => ({ constantValue: c });
const emitter = { name: 'e0', lifetime: 100, particleLifetime: { c: 0.5 }, rate: { c: 200 }, primitive: { type: 'VfxPrimitiveCameraQuad' },
  birthVelocity: KF, birthAcceleration: { c: [0, -10, 0] }, birthDrag: { c: [0.1, 0.1, 0.1] }, birthScale0: { c: [10, 10, 10] }, birthRotation0: KF, birthRotationalVelocity0: { c: [0, 0, 30] },
  birthColor: { c: [1, 1, 1, 1] }, birthUVOffset: { c: [0, 0], rnd: [[[0, 1], [0, 1]], null] }, birthUvScrollRate: { c: [0, 0] }, EmitterPosition: { c: [0, 5, 0] },
  shape: { type: 'VfxShapeLegacy', emitOffset: { c: [10, 0, 0] }, emitRotationAngles: [raw(30), raw(45)], emitRotationAxes: [[0, 1, 0], [1, 0, 0]] },
  scale0: KF, Color: { c: [1, 1, 1, 1] } };
defs.systems['s0'] = { name: 's0', emitters: [emitter] };
const anc = { pos: new THREE.Vector3(1, 2, 3) }; const follow = () => anc; // 锚点复用，不把测量搅进来
const scene = new THREE.Scene(); const sv = new StructureVfx(scene, {} as any); await sv.ready;
const inst = sv.playSystem('s0', false, { rand: rnd, untilStopped: true, follow })!;
for (let i = 0; i < 60; i++) sv.update(1 / 60); // 预热：缓冲长到稳态
const FR = 1200; // 20 秒 × 200 个/秒 = 4000 个粒子
const total = measure(() => { for (let i = 0; i < FR; i++) sv.update(1 / 60); });
out['Emitter.update+spawn+write 字节/粒子（含逐帧更新；4000 粒子）'] = total / (FR / 60 * 200);
// 同参数但不发射（rate=0）：只测逐帧更新 / 写缓冲
(emitter.rate as any).c = 0; for (let i = 0; i < 120; i++) sv.update(1 / 60);
(emitter.rate as any).c = 200; const sv2 = new StructureVfx(new THREE.Scene(), {} as any); await sv2.ready;
let n = 0; const mk = () => { const x = sv2.playSystem('s0', false, { rand: rnd, untilStopped: true, follow })!; n++; return x; };
out['playSystem 建 1 个系统（1 发射器，含首帧 update）字节/个'] = measure(() => { for (let i = 0; i < 300; i++) { const x = mk(); sv2.update(1 / 60); x.kill(); } }) / 300;
// 只测逐帧更新：先发 600 个长寿命粒子，再把 rate 改 0，测 300 帧
{ const e2 = JSON.parse(JSON.stringify(emitter)); e2.particleLifetime = { c: 1000 }; e2.lifetime = 1000; e2.rate = { c: 6000 }; defs.systems['s1'] = { name: 's1', emitters: [e2] };
  const sv3 = new StructureVfx(new THREE.Scene(), {} as any); await sv3.ready; sv3.playSystem('s1', false, { rand: rnd, untilStopped: true, follow });
  for (let i = 0; i < 6; i++) sv3.update(1 / 60); e2.rate.c = 0; for (let i = 0; i < 30; i++) sv3.update(1 / 60);
  const live = sv3.count; const FR2 = 300; const t2 = measure(() => { for (let i = 0; i < FR2; i++) sv3.update(1 / 60); });
  out['逐帧更新（仅 update+write，无发射）字节/粒子/帧（活粒子 ' + live + '）'] = t2 / (FR2 * live); }
for (const [k, v] of Object.entries(out)) console.log(k.padEnd(62), v.toFixed(1));
process.exit(0);
