// r3 alloc_p2：用 V8 采样堆分析器（node inspector）看 vfx 发射器 spawn / update 的分配大头。运行：node --import tsx tools/leak/prof_vfx_alloc.ts spawn|update|create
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

import inspector from 'node:inspector';
const sess = new inspector.Session(); sess.connect();
const post = (m: string, p?: object) => new Promise<any>((res, rej) => sess.post(m, p ?? {}, (e, r) => (e ? rej(e) : res(r))));
const raw = (c: number) => ({ constantValue: c });
const emitter: any = { name: 'e0', lifetime: 100, particleLifetime: { c: 0.5 }, rate: { c: 200 }, primitive: { type: 'VfxPrimitiveCameraQuad' },
  birthVelocity: KF, birthAcceleration: { c: [0, -10, 0] }, birthDrag: { c: [0.1, 0.1, 0.1] }, birthScale0: { c: [10, 10, 10] }, birthRotation0: KF, birthRotationalVelocity0: { c: [0, 0, 30] },
  birthColor: { c: [1, 1, 1, 1] }, birthUVOffset: { c: [0, 0], rnd: [[[0, 1], [0, 1]], null] }, birthUvScrollRate: { c: [0, 0] }, EmitterPosition: { c: [0, 5, 0] },
  shape: { type: 'VfxShapeLegacy', emitOffset: { c: [10, 0, 0] }, emitRotationAngles: [raw(30), raw(45)], emitRotationAxes: [[0, 1, 0], [1, 0, 0]] }, scale0: KF, Color: { c: [1, 1, 1, 1] } };
defs.systems['s0'] = { name: 's0', emitters: [emitter] };
const anc = { pos: new THREE.Vector3(1, 2, 3) }; const follow = () => anc;
const mode = process.argv[2] ?? 'spawn';
const sv = new StructureVfx(new THREE.Scene(), {} as any); await sv.ready;
if (mode === 'update') { emitter.particleLifetime = { c: 1000 }; emitter.rate = { c: 6000 }; }
const inst = sv.playSystem('s0', false, { rand: rnd, untilStopped: true, follow })!;
for (let i = 0; i < (mode === 'update' ? 6 : 60); i++) sv.update(1 / 60);
if (mode === 'update') { emitter.rate.c = 0; for (let i = 0; i < 30; i++) sv.update(1 / 60); }
await post('HeapProfiler.enable'); await post('HeapProfiler.startSampling', { samplingInterval: 64, includeObjectsCollectedByMinorGC: true, includeObjectsCollectedByMajorGC: true });
const FR = mode === 'update' ? 300 : 1200;
if (mode === 'create') { for (let i = 0; i < 300; i++) { const x = sv.playSystem('s0', false, { rand: rnd, untilStopped: true, follow })!; sv.update(1 / 60); x.kill(); } }
else for (let i = 0; i < FR; i++) sv.update(1 / 60);
const { profile } = await post('HeapProfiler.stopSampling');
const self = new Map<string, number>(); let tot = 0;
const walk = (n: any) => { const cf = n.callFrame; const k = cf.functionName + '@' + String(cf.url).split('/').slice(-2).join('/') + ':' + (cf.lineNumber + 1); self.set(k, (self.get(k) ?? 0) + n.selfSize); tot += n.selfSize; for (const c of n.children) walk(c); };
walk(profile.head);
console.log('mode', mode, '采样总量 KB', (tot / 1024).toFixed(0));
for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 14)) console.log(((v / tot) * 100).toFixed(1).padStart(5) + '%', (v / 1024).toFixed(0).padStart(6) + 'KB', k);
process.exit(0);
