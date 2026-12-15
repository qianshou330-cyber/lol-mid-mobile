// r3 alloc_p2：发射器 spawn / update / write 改写前后对拍。新（src/render/vfx/runtime.ts）与旧（tools/leak/ref58d9e43，58d9e43 原文）用同一份定义、同一个确定性 rand、同样的帧序列，
// 逐帧比较每个粒子的全部字段（Object.is）和实例化缓冲里写出的值。运行：npx tsx tools/leak/vfxSpawnEquiv.test.ts [nofaithful]（nofaithful = ?vfxf=0 路径）
import assert from 'node:assert/strict';
if (process.argv[2] === 'nofaithful') (globalThis as any).location = { search: '?vfxf=0' };
const J = (o: unknown) => ({ ok: true, headers: { get: () => 'application/json' }, json: async () => o });
const defs: any = { systems: {}, structures: {} };
(globalThis as any).fetch = async (u: string) => (String(u).endsWith('assets.json') ? J({ tex: {}, mesh: {}, skinned: {} }) : J(defs));
(globalThis as any).document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_v: string) {} }) };
const THREE = await import('three');
const N = await import('../../src/render/vfx/runtime');
const O = await import('./ref58d9e43/runtime');
const KF = (a: number, b: number) => ({ t: [0, 0.5, 1], v: [[a, a, a], [b, b + 1, b + 2], [0, a, 0]], rnd: [[[0, 1], [0.5, 1.5]], null, [[0, 1], [1, 2]]] });
const raw = (c: number) => ({ constantValue: c });
const base = (over: Record<string, unknown>) => ({ name: 'e', lifetime: 100, particleLifetime: { c: 0.6 }, rate: { c: 300 }, primitive: { type: 'VfxPrimitiveCameraQuad' },
  birthVelocity: KF(5, 40), birthAcceleration: { c: [0, -10, 0], rnd: [[[0, 1], [0.8, 1.2]], null, null] }, birthDrag: { c: [0.1, 0, 0.3] }, birthScale0: { c: [10, 12, 14], rnd: [[[0, 1], [1, 2]], null, null] }, birthRotation0: KF(10, 30),
  birthRotationalVelocity0: { c: [0, 0, 30] }, birthColor: { c: [1, 0.5, 1, 1] }, birthUVOffset: { c: [0, 0], rnd: [[[0, 1], [0, 1]], null] }, birthUvScrollRate: { c: [0.1, 0], rnd: [null, [[0, 1], [0, 2]]] },
  EmitterPosition: { c: [3, 5, 7], rnd: [[[0, 1], [0, 1]], null, null] }, scale0: KF(1, 2), Color: { c: [1, 1, 1, 1] }, birthOrbitalVelocity: { c: [0, 20, 0] }, bindWeight: { c: [0.5] },
  textureMult: { birthUVOffsetMult: { c: [0.1, 0.2], rnd: [[[0, 1], [0, 1]], null] }, birthUvScrollRateMult: { c: [0.3, 0.4] }, texDivMult: [2, 2] }, colorLookUpTypeY: 3, colorLookUpOffsets: [0, 0.25], isRandomStartFrame: true, numFrames: 8, texDiv: [4, 2], particleLinger: 0.2, ...over });
const emitters = [
  base({ name: 'legacy', shape: { type: 'VfxShapeLegacy', emitOffset: { c: [10, 0, 5], rnd: [[[0, 1], [0, 1]], null, null] }, emitRotationAngles: [raw(30), { constantValue: 45, dynamics: { probabilityTables: [{ keyTimes: [0, 1], keyValues: [0.5, 1.5] }] } }], emitRotationAxes: [[0, 1, 0], [1, 0, 0]] } }),
  base({ name: 'noshape', shape: undefined, isUniformScale: true }),
  base({ name: 'box_in', shape: { type: 'VfxShapeBox', size: [50, 60, 70], flags: 1 } }),
  base({ name: 'box_surf', shape: { type: 'VfxShapeBox', size: [50, 60, 70] } }),
  base({ name: 'cyl', shape: { type: 'VfxShapeCylinder', radius: 80, height: 40, flags: 1 } }),
  base({ name: 'cyl_surf', shape: { type: 'VfxShapeCylinder', radius: 80, height: 40, flags: 2 }, isGroundLayer: true }),
  base({ name: 'sph', shape: { type: 'VfxShapeSphere', radius: 90, flags: 1 } }),
  base({ name: 'sph_surf', shape: { type: 'VfxShapeSphere', radius: 90, flags: 0 }, particleLifetime: undefined }),
  base({ name: 'dir', shape: { type: 'VfxShapeLegacy', emitOffset: { c: [1, 2, 3] } }, isDirectionOriented: true, directionVelocityScale: { c: 0.1 }, worldAcceleration: { c: [0, -5, 0] } }),
  base({ name: 'unnamed', shape: { type: 'ee39916f', emitOffset: [4, 5, 6] }, isSingleParticle: true, rate: { c: 5 } }),
  base({ name: 'unnamed2', shape: { type: 'ee39916f', emitOffset: { c: [1, 1, 1] } }, fields: { fieldDragDefinitions: [{ radius: raw(100), strength: raw(0.5) }] } }),
];
function run(M: any, moving: boolean, emIdx: number) {
  defs.systems['s'] = { name: 's', emitters: [JSON.parse(JSON.stringify(emitters[emIdx]))] };
  let sd = 424242 + emIdx; const rand = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  const sv = new M.StructureVfx(new THREE.Scene(), {} as any); const anc = { pos: new THREE.Vector3(10, 0, 20), quat: new THREE.Quaternion() };
  const follow = moving ? () => { anc.pos.x += 3; anc.pos.z -= 1.5; anc.quat.setFromEuler(new THREE.Euler(0, Math.floor(sd % 7) * 0.3, 0)); return anc; } : undefined;
  return { sv, getInst: async () => { await sv.ready; return sv.playSystem('s', emIdx % 2 === 0, { rand, untilStopped: true, ground: (x: number, z: number) => 5 + x * 0.001 + z * 0.002, follow, ...(follow ? {} : { at: new THREE.Vector3(1, 2, 3) }) }); } };
}
const num = (a: any, b: any, w: string) => assert.ok(Object.is(a, b), w + ': ' + a + ' vs ' + b);
const vecs = (a: any, b: any, w: string) => { assert.equal(!!a, !!b, w + ' presence'); if (!a) return; for (const k of ['x', 'y', 'z', 'w']) if (k in a || k in b) num(a[k], b[k], w + '.' + k); };
const arrs = (a: any, b: any, w: string) => { assert.equal(!!a, !!b, w + ' presence'); if (!a) return; assert.equal(a.length, b.length, w + ' len'); for (let i = 0; i < a.length; i++) num(a[i], b[i], w + '[' + i + ']'); };
let compared = 0;
for (const moving of [false, true]) for (let ei = 0; ei < emitters.length; ei++) {
  const a = run(N, moving, ei), b = run(O, moving, ei); const ia: any = await a.getInst(), ib: any = await b.getInst();
  for (let f = 0; f < 150; f++) {
    a.sv.update(1 / 60); b.sv.update(1 / 60);
    const ea = ia.emitters[0], eb = ib.emitters[0]; const w = (moving ? 'moving ' : 'static ') + emitters[ei].name + ' f' + f;
    assert.equal(ea.ps.length, eb.ps.length, w + ' count');
    for (let i = 0; i < ea.ps.length; i++) { const p = ea.ps[i], q = eb.ps[i];
      for (const k of ['age', 'life', 'bind', 'frame', 'cv', 'inf']) num(p[k], q[k], w + ' p' + i + '.' + k);
      for (const k of ['pos', 'vel', 'acc', 'origin', 'q', 'wv']) vecs(p[k], q[k], w + ' p' + i + '.' + k);
      for (const k of ['drag', 'size', 'rot', 'rotV', 'col', 'uvOff', 'uvRate', 'uvmOff', 'uvmRate', 'orb']) arrs(p[k], q[k], w + ' p' + i + '.' + k);
      compared++;
    }
    if (ea.geo) { assert.ok(eb.geo, w + ' geo'); const n = ea.ps.length; assert.equal(ea.geo.instanceCount, eb.geo.instanceCount, w + ' instanceCount');
      for (const [k, sz] of [['iPos', 3], ['iSize', 2], ['iRot', 1], ['iColor', 4], ['iUV', 4], ['iUVm', 4], ['iAxis', 3], ['iQuat', 4], ['iMisc', 4], ['iUVa', 4]] as [string, number][]) {
        const x = ea.geo.getAttribute(k).array, y = eb.geo.getAttribute(k).array; for (let i = 0; i < n * sz; i++) num(x[i], y[i], w + ' ' + k + '[' + i + ']'); } }
  }
  ia.kill(); ib.kill();
}
console.log('PASS（' + (process.argv[2] ?? 'faithful') + '）：11 种发射器 × 静止 / 跟随，各 150 帧，共对拍 ' + compared + ' 个粒子 × 全部字段 + 实例化缓冲，新旧逐值相同（rand 序列逐次一致）');
process.exit(0);
