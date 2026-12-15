// r3 alloc_p3：粒子对象池对拍。新（src/render/vfx/runtime.ts，带粒子池）与旧（tools/leak/ref58d9e43/runtime.ts = 58d9e43 原文，每个粒子新建对象）
// 跑同一个「混合场景」：同一个 StructureVfx 里 13 种发射器的系统交错开播（静止 / 跟随），中途 提前 stop / fadeOut / kill（killNow）/ clear（回大厅 unload），之后继续开播新系统，
// 让池里的粒子（来自别的发射器、带 orb / wv 的）被别的发射器复用。逐帧比较每个活系统每个发射器每个粒子的全部字段（Object.is）+ 实例化缓冲 + 拖尾条带缓冲，
// 并检查：活粒子两两不共用对象 / 数组 / 向量、没有活粒子留在池里（pooled 标记）、池确实被复用了（vfxPerf.pReuse > 0）。
// 运行：npx tsx tools/leak/vfxPoolEquiv.test.ts [nofaithful]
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
emitters.push(
  base({ name: 'trail', primitive: { type: 'VfxPrimitiveCameraTrail', mTrail: { mBirthTilingSize: { constantValue: [50, 0, 0] } } }, shape: { type: 'VfxShapeLegacy', emitOffset: { c: [0, 10, 0] } }, rate: { c: 60 }, particleLifetime: { c: 0.4 }, emitterUvScrollRate: [0.5, 0] }),
  base({ name: 'children', shape: { type: 'VfxShapeLegacy', emitOffset: { c: [0, 0, 0] } }, rate: { c: 20 }, children: { ids: [{ effectKey: 'nope_child' }] } }), // 子粒子发射器：粒子不进池（follow 闭包拿着 p）
  base({ name: 'short', shape: { type: 'VfxShapeSphere', radius: 30, flags: 1 }, rate: { c: 400 }, particleLifetime: { c: 0.1 }, birthOrbitalVelocity: undefined, worldAcceleration: undefined, lifetime: 0.5 }), // 短命高频：反复死亡 / 复用
);
for (let i = 0; i < emitters.length; i++) defs.systems['s' + i] = { name: 's' + i, emitters: [emitters[i]] };
function world(M: any) {
  const sv = new M.StructureVfx(new THREE.Scene(), {} as any); const list: { inst: any; k: number }[] = [];
  let k = 0;
  const start = (ei: number, moving: boolean) => {
    let sd = 1000 + k * 7919; const rand = () => (sd = (sd * 16807) % 2147483647) / 2147483647; const kk = k++;
    const anc = { pos: new THREE.Vector3(10 * kk, 0, 20), quat: new THREE.Quaternion() };
    const follow = moving ? () => { anc.pos.x += 3; anc.pos.z -= 1.5; anc.quat.setFromEuler(new THREE.Euler(0, (kk % 5) * 0.3 + anc.pos.x * 0.001, 0)); return anc; } : undefined;
    const inst = sv.playSystem('s' + ei, ei % 2 === 0, { rand, untilStopped: ei % 3 !== 0, ground: (x: number, z: number) => 5 + x * 0.001 + z * 0.002, follow, ...(follow ? {} : { at: new THREE.Vector3(kk, 2, 3) }) });
    list.push({ inst, k: kk }); return inst;
  };
  return { sv, list, start };
}
const num = (a: any, b: any, w: string) => assert.ok(Object.is(a, b), w + ': ' + a + ' vs ' + b);
const vecs = (a: any, b: any, w: string) => { assert.equal(!!a, !!b, w + ' presence'); if (!a) return; for (const k of ['x', 'y', 'z', 'w']) if (k in a || k in b) num(a[k], b[k], w + '.' + k); };
const arrs = (a: any, b: any, w: string) => { assert.equal(!!a, !!b, w + ' presence'); if (!a) return; assert.equal(a.length, b.length, w + ' len'); for (let i = 0; i < a.length; i++) num(a[i], b[i], w + '[' + i + ']'); };
const A = world(N), B = world(O); await A.sv.ready; await B.sv.ready;
let compared = 0, frames = 0, maxLive = 0; const reuse0 = N.vfxPerf.pReuse;
const actions: string[] = [];
for (let f = 0; f < 900; f++) {
  // 开播：每 9 帧一个，发射器和静止 / 跟随按帧号轮换
  if (f % 9 === 0) { const ei = (f / 9 * 5) % emitters.length, mv = (f / 9) % 2 === 1; A.start(ei, mv); B.start(ei, mv); }
  // 提前结束：stop / fadeOut / kill 轮流作用在「最早还活着的」系统上；f = 450 回大厅式 clear（全部 dispose）
  if (f % 23 === 11 && A.list.length) { const i = A.list.findIndex(x => !x.inst.disposed); if (i >= 0) { const op = ['stop', 'fadeOut', 'kill'][(f / 23 | 0) % 3]; (A.list[i].inst as any)[op](); (B.list[i].inst as any)[op](); actions.push(op); } }
  if (f === 450) { A.sv.clear(); B.sv.clear(); actions.push('clear'); }
  A.sv.update(1 / 60); B.sv.update(1 / 60); frames++;
  const seenP = new Set<any>(), seenSub = new Set<any>(); let live = 0;
  for (let si = 0; si < A.list.length; si++) {
    const ia = A.list[si].inst, ib = B.list[si].inst; assert.equal(ia.disposed, ib.disposed, 'f' + f + ' s' + si + ' disposed');
    for (let ej = 0; ej < ia.emitters.length; ej++) {
      const ea = ia.emitters[ej], eb = ib.emitters[ej]; const w = 'f' + f + ' s' + si + '(' + ea.e.name + ')';
      assert.equal(ea.ps.length, eb.ps.length, w + ' count'); assert.equal(ea.done, eb.done, w + ' done');
      for (let i = 0; i < ea.ps.length; i++) { const p = ea.ps[i], q = eb.ps[i]; live++;
        for (const k of ['age', 'life', 'bind', 'frame', 'cv', 'inf', 'dead', 'overlay']) num(p[k], q[k], w + ' p' + i + '.' + k);
        for (const k of ['obj', 'mat', 'view']) assert.equal(!!p[k], !!q[k], w + ' p' + i + '.' + k + ' presence');
        for (const k of ['pos', 'vel', 'acc', 'origin', 'q', 'wv']) vecs(p[k], q[k], w + ' p' + i + '.' + k);
        for (const k of ['drag', 'size', 'rot', 'rotV', 'col', 'uvOff', 'uvRate', 'uvmOff', 'uvmRate', 'orb']) arrs(p[k], q[k], w + ' p' + i + '.' + k);
        // 池子不变量：活粒子不在池里；对象、自己的数组 / 向量两两不共用（q 是只读快照，按设计可共用，不查）
        assert.ok(!p.pooled, w + ' p' + i + ' 活粒子带着 pooled 标记'); assert.ok(!seenP.has(p), w + ' p' + i + ' 同一个 P 对象出现两次'); seenP.add(p);
        for (const k of ['pos', 'vel', 'acc', 'origin', 'wv', 'drag', 'size', 'rot', 'rotV', 'col', 'uvOff', 'uvRate', 'uvmOff', 'uvmRate', 'orb']) { const o = p[k]; if (!o) continue; assert.ok(!seenSub.has(o), w + ' p' + i + '.' + k + ' 与别的活粒子共用'); seenSub.add(o); }
        compared++;
      }
      assert.equal(!!ea.geo, !!eb.geo, w + ' geo presence');
      if (ea.geo) { const n = ea.ps.length; assert.equal(ea.geo.instanceCount, eb.geo.instanceCount, w + ' instanceCount');
        for (const [k, sz] of [['iPos', 3], ['iSize', 2], ['iRot', 1], ['iColor', 4], ['iUV', 4], ['iUVm', 4], ['iAxis', 3], ['iQuat', 4], ['iMisc', 4], ['iUVa', 4]] as [string, number][]) {
          const x = ea.geo.getAttribute(k).array, y = eb.geo.getAttribute(k).array; for (let i = 0; i < n * sz; i++) num(x[i], y[i], w + ' ' + k + '[' + i + ']'); } }
      assert.equal(!!ea.stripGeo, !!eb.stripGeo, w + ' strip presence');
      if (ea.stripGeo) { const dr = ea.stripGeo.drawRange; assert.deepEqual(dr, eb.stripGeo.drawRange, w + ' strip drawRange'); assert.equal(ea.strip.visible, eb.strip.visible, w + ' strip visible');
        const nv = Math.min(ea.stripCap, (dr.count / 6 + 1) * 2);
        for (const [k, sz] of [['position', 3], ['aDir', 3], ['aSide', 1], ['aColor', 4], ['aUv', 2], ['aMisc', 2]] as [string, number][]) { const x = ea.stripGeo.getAttribute(k).array, y = eb.stripGeo.getAttribute(k).array; for (let i = 0; i < nv * sz; i++) num(x[i], y[i], w + ' strip ' + k + '[' + i + ']'); } }
    }
  }
  maxLive = Math.max(maxLive, live);
}
const reuse = N.vfxPerf.pReuse - reuse0;
assert.ok(reuse > 1000, '粒子池几乎没被复用：' + reuse);
console.log('PASS（' + (process.argv[2] ?? 'faithful') + '）：' + A.list.length + ' 个系统（' + emitters.length + ' 种发射器，静止 / 跟随交错）、' + frames + ' 帧、提前结束 ' + actions.length + ' 次（' + ['stop', 'fadeOut', 'kill', 'clear'].map(o => o + ' ' + actions.filter(a => a === o).length).join('、') + '），对拍 ' + compared + ' 个粒子帧 × 全部字段 + 实例化 / 条带缓冲逐值相同；最多同时 ' + maxLive + ' 个活粒子；池复用 ' + reuse + ' 次；活粒子无共用对象、无留在池里的');
process.exit(0);
