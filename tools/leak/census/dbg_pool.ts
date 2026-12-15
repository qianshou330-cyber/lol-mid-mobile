import * as THREE from 'three';
const J = (o: unknown) => ({ ok: true, headers: { get: () => 'application/json' }, json: async () => o });
const defs = { systems: {} as Record<string, unknown>, structures: {} };
(globalThis as any).fetch = async (u: string) => (String(u).endsWith('assets.json') ? J({ tex: {}, mesh: {}, skinned: {} }) : J(defs));
(globalThis as any).document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_v: string) {} }) };
const { StructureVfx, vfxPerf } = await import('../../../src/render/vfx/runtime');
const gc = (globalThis as any).gc;
function measure(fn: () => void): number { gc(); const a = process.memoryUsage().heapUsed; fn(); return process.memoryUsage().heapUsed - a; }
let s = 12345; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
const variant = process.argv[2] ?? 'full';
const e: any = { name: 'e0', lifetime: 1000, particleLifetime: { c: 0.5 }, rate: { c: 200 }, primitive: { type: 'VfxPrimitiveCameraQuad' } };
if (variant === 'full') Object.assign(e, { birthVelocity: { c: [1, 2, 3] }, birthColor: { c: [1, 1, 1, 1] }, shape: { type: 'VfxShapeLegacy', emitOffset: { c: [10, 0, 0] } } });
const KF = { t: [0, 0.5, 1], v: [[1, 1, 1], [2, 3, 4], [0, 1, 0]], rnd: [[[0, 1], [0.5, 1.5]], null, [[0, 1], [1, 2]]] as any };
const raw = (c: number) => ({ constantValue: c });
const parts: Record<string, any> = { vel: { birthVelocity: KF }, rot: { birthRotation0: KF }, scale0: { scale0: KF }, orb: { birthOrbitalVelocity: { c: [0, 10, 0] } }, shape: { shape: { type: 'VfxShapeLegacy', emitOffset: { c: [10, 0, 0] }, emitRotationAngles: [raw(30), raw(45)], emitRotationAxes: [[0, 1, 0], [1, 0, 0]] } }, uv: { birthUVOffset: { c: [0, 0], rnd: [[[0, 1], [0, 1]], null] } } };
if (parts[variant]) Object.assign(e, parts[variant]);
if (variant === 'bench') Object.assign(e, { birthVelocity: KF, birthAcceleration: { c: [0, -10, 0] }, birthDrag: { c: [0.1, 0.1, 0.1] }, birthScale0: { c: [10, 10, 10] }, birthRotation0: KF, birthRotationalVelocity0: { c: [0, 0, 30] },
  birthColor: { c: [1, 1, 1, 1] }, birthUVOffset: { c: [0, 0], rnd: [[[0, 1], [0, 1]], null] }, birthUvScrollRate: { c: [0, 0] }, EmitterPosition: { c: [0, 5, 0] }, birthOrbitalVelocity: { c: [0, 10, 0] },
  shape: { type: 'VfxShapeLegacy', emitOffset: { c: [10, 0, 0] }, emitRotationAngles: [raw(30), raw(45)], emitRotationAxes: [[0, 1, 0], [1, 0, 0]] }, scale0: KF, Color: { c: [1, 1, 1, 1] } });
if (variant.startsWith('bench-')) { Object.assign(e, { birthVelocity: KF, birthAcceleration: { c: [0, -10, 0] }, birthDrag: { c: [0.1, 0.1, 0.1] }, birthScale0: { c: [10, 10, 10] }, birthRotation0: KF, birthRotationalVelocity0: { c: [0, 0, 30] },
  birthColor: { c: [1, 1, 1, 1] }, birthUVOffset: { c: [0, 0], rnd: [[[0, 1], [0, 1]], null] }, birthUvScrollRate: { c: [0, 0] }, EmitterPosition: { c: [0, 5, 0] }, birthOrbitalVelocity: { c: [0, 10, 0] },
  shape: { type: 'VfxShapeLegacy', emitOffset: { c: [10, 0, 0] }, emitRotationAngles: [raw(30), raw(45)], emitRotationAxes: [[0, 1, 0], [1, 0, 0]] }, scale0: KF, Color: { c: [1, 1, 1, 1] } }); delete e[variant.slice(6)]; }
if (variant === 'nocolor') Object.assign(e, { Color: { c: [1, 1, 1, 1] } });
if (variant === 'acc') Object.assign(e, { birthAcceleration: { c: [0, -10, 0] }, birthDrag: { c: [0.1, 0.1, 0.1] } });
if (variant === 'ep') Object.assign(e, { EmitterPosition: { c: [0, 5, 0] } });
defs.systems['s0'] = { name: 's0', emitters: [e] };
const sv = new StructureVfx(new THREE.Scene(), {} as any); await sv.ready; const anc = { pos: new THREE.Vector3() }; sv.playSystem('s0', false, { rand: rnd, untilStopped: true, follow: () => anc });
for (let i = 0; i < 120; i++) sv.update(1 / 60);
const t0 = vfxPerf.pTake, r0 = vfxPerf.pReuse; const FR = 1200;
const b = measure(() => { for (let i = 0; i < FR; i++) sv.update(1 / 60); });
console.log(variant, 'bytes/particle', (b / (FR / 60 * 200)).toFixed(1), 'take', vfxPerf.pTake - t0, 'reuse', vfxPerf.pReuse - r0);
const b2 = measure(() => { for (let i = 0; i < FR; i++) sv.update(0); });
console.log('update(0) only bytes/frame', (b2 / FR).toFixed(1));
process.exit(0);
