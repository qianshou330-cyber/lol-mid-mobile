// r3 alloc_p3 微基准：同一份脚本分别在 5223549（改前，alloc_p3/wt_base）和 gap/r3_alloc_p3（改后）里跑，测 JS 分配量。
// 运行：nice -n 19 node --expose-gc --import tsx --min-semi-space-size=256 --max-semi-space-size=256 tools/leak/bench_p3_alloc.ts
// 做法同 bench_vfx_alloc.ts：半空间开到 256MB、循环期间不触发 GC，heapUsed 的差当分配量（循环前 gc 一次）。
import * as THREE from 'three';
const J = (o: unknown) => ({ ok: true, headers: { get: () => 'application/json' }, json: async () => o });
const defs = { systems: {} as Record<string, unknown>, structures: {} };
(globalThis as any).fetch = async (u: string) => (String(u).endsWith('assets.json') ? J({ tex: {}, mesh: {}, skinned: {} }) : J(defs));
(globalThis as any).document = { createElementNS: () => { const L: Record<string, Function[]> = {}; const img: any = { width: 128, height: 128, addEventListener(t: string, f: Function) { (L[t] ??= []).push(f); }, removeEventListener() {}, set src(_v: string) { setTimeout(() => { for (const f of L.load ?? []) f.call(img, {}); }, 0); } }; return img; } };
const { StructureVfx } = await import('../../src/render/vfx/runtime');
const { Vfx } = await import('../../src/render/vfx');
const { Bloom } = await import('../../src/render/bloom');
const gc = (globalThis as any).gc as (() => void) | undefined; if (!gc) throw new Error('要 --expose-gc');
function measure(fn: () => void): number { gc!(); const a = process.memoryUsage().heapUsed; fn(); const b = process.memoryUsage().heapUsed; return b - a; }
let s = 12345; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
const KF = { t: [0, 0.5, 1], v: [[1, 1, 1], [2, 3, 4], [0, 1, 0]], rnd: [[[0, 1], [0.5, 1.5]], null, [[0, 1], [1, 2]]] as any };
const raw = (c: number) => ({ constantValue: c });
const emitter = { name: 'e0', lifetime: 1000, particleLifetime: { c: 0.5 }, rate: { c: 200 }, primitive: { type: 'VfxPrimitiveCameraQuad' },
  birthVelocity: KF, birthAcceleration: { c: [0, -10, 0] }, birthDrag: { c: [0.1, 0.1, 0.1] }, birthScale0: { c: [10, 10, 10] }, birthRotation0: KF, birthRotationalVelocity0: { c: [0, 0, 30] },
  birthColor: { c: [1, 1, 1, 1] }, birthUVOffset: { c: [0, 0], rnd: [[[0, 1], [0, 1]], null] }, birthUvScrollRate: { c: [0, 0] }, EmitterPosition: { c: [0, 5, 0] }, birthOrbitalVelocity: { c: [0, 10, 0] },
  shape: { type: 'VfxShapeLegacy', emitOffset: { c: [10, 0, 0] }, emitRotationAngles: [raw(30), raw(45)], emitRotationAxes: [[0, 1, 0], [1, 0, 0]] }, scale0: KF, Color: { c: [1, 1, 1, 1] } };
defs.systems['s0'] = { name: 's0', emitters: [emitter] };
const out: Record<string, number> = {};
// 1) 粒子：200 个/秒、寿命 0.5 秒的稳态（活粒子约 100，持续出生 / 死亡），每粒子一生的分配（spawn + 30 帧 update/write + 死亡）
{ const anc = { pos: new THREE.Vector3(1, 2, 3) }; const follow = () => anc;
  const sv = new StructureVfx(new THREE.Scene(), {} as any); await sv.ready; sv.playSystem('s0', false, { rand: rnd, untilStopped: true, follow });
  for (let i = 0; i < 120; i++) sv.update(1 / 60); const FR = 1200;
  out['粒子 spawn+一生的 update/write+死亡 字节/粒子（4000 个）'] = measure(() => { for (let i = 0; i < FR; i++) sv.update(1 / 60); }) / (FR / 60 * 200); }
// 2) vfx.ts 旧精灵：序列帧贴图（2×2 random）的公告板 burst（每个 3 粒子），寿命 0.4 s，逐帧 update；含暗底衬
const v = new Vfx(new THREE.Scene()); v.hold = () => {}; const TEX = 'annie/annie_base_fireshapes_00', TEX2 = 'teemo/teemo_base_w_leaf';
v.preload([TEX, TEX2, 'annie/annie_base_q_radgrad']); await new Promise(r => setTimeout(r, 20));
const spr = { tex: TEX, size: 120, color: '#ff8040', intensity: 1.5, life: 0.4, count: 3 } as any; const pos = new THREE.Vector3(10, 0, 20);
for (let i = 0; i < 120; i++) { if (i % 2 === 0) v.burst(spr, pos); v.update(1 / 60); }
{ const FR = 1200; out['vfx.ts burst 序列帧粒子 字节/粒子（含它一生的 update）'] = measure(() => { for (let i = 0; i < FR; i++) { if (i % 2 === 0) v.burst(spr, pos); v.update(1 / 60); } }) / (FR / 2 * 3); }
// 3) vfx.ts 弹道：sprite()（序列帧 + 暗底衬）建 → 20 帧 → removeSprite
{ const ps = { tex: TEX, size: 100, color: '#ffffff', intensity: 1.2 } as any; for (let i = 0; i < 50; i++) { const sp = v.sprite(ps)!; v.update(1 / 60); v.removeSprite(sp); }
  const K = 2000; out['vfx.ts sprite()+removeSprite 字节/发（序列帧 + 底衬）'] = measure(() => { for (let i = 0; i < K; i++) { const sp = v.sprite(ps)!; v.update(1 / 60); v.removeSprite(sp); } }) / K; }
// 4) bloom.render 每帧（mips 5，假渲染器：只记调用不画）
{ const fr: any = { autoClear: true, getDrawingBufferSize: (x: any) => x.set(1280, 720), getRenderTarget: () => null, setRenderTarget() {}, getClearColor: (c: any) => c.set(0, 0, 0), getClearAlpha: () => 1, setClearColor() {}, clear() {}, render() {} };
  const b = new Bloom(fr, { enabled: true, threshold: 0.6, strength: 0.9, radius: 0.4, resolution: 0.5, mips: 5, clamp: 0 }); const roots = [new THREE.Group()]; const cam = new THREE.PerspectiveCamera();
  for (let i = 0; i < 100; i++) b.render(cam, roots); const K = 20000; out['bloom.render 字节/帧'] = measure(() => { for (let i = 0; i < K; i++) b.render(cam, roots); }) / K; }
for (const [k, x] of Object.entries(out)) console.log(k.padEnd(52), x.toFixed(1));
process.exit(0);
