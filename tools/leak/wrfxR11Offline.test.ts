// r11 无资产离线单测（不依赖 assets_riot，纯 node 可直接跑）：
//   1) 回城法阵生命周期 + 强制漏事件/死亡硬对账（recall:reconcile，0 孤儿残留）+ 引导中途进出雾可见性同步 + 池守恒；
//   2) 护盾球 R11 Beta 菲涅尔外羽化（uRimEdge / rim_edge_feather=3.2、rim_fresnel_pow=3.5）、外缘补偿（radius_over_h=1.11）、球心抬高（center_over_h=0.99）与旧版 uRimEdge=0 零回归。
// 运行：npx tsx tools/leak/wrfxR11Offline.test.ts
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { WrIngameFx } from '../../src/render/wrfx';
import { fxMat } from '../../src/render/wrfx/mats';
import shieldTl from '../../src/render/wrfx/timelines/shield.json';

function makeMockWorld() {
  const recallState = new Map<number, { phase: 'cast' | 'channel' }>();
  const units: any[] = [];
  const w: any = {
    time: 0,
    units,
    projectiles: [],
    recall: {
      state: (u: any) => recallState.get(u.id) ?? null,
      setPhase: (u: any, phase: 'cast' | 'channel' | null) => {
        if (phase === null) recallState.delete(u.id);
        else recallState.set(u.id, { phase });
      },
    },
  };
  return w;
}

function makeHero(id: number, defId: string, team: number, x: number, z: number) {
  return { id, kind: 'champion', team, alive: true, x, z, def: { id: defId }, buffs: [] as any[] };
}

const root = new THREE.Group();
const cam = new THREE.PerspectiveCamera(40, 16 / 9, 10, 20000);
cam.position.set(0, 3000, 1500);
cam.lookAt(0, 0, 0);
cam.updateMatrixWorld(true);

const hidden = new Set<number>();
const fx = new WrIngameFx({
  root,
  camera: cam,
  ground: () => 0,
  meshOf: () => null,
  heightOf: () => 147.2,
  visible: (u: any) => !hidden.has(u.id),
} as any);
fx.ready.catch(() => undefined);

const w = makeMockWorld();
const lux = makeHero(1, 'Lux', 100, 1000, 1000);
const ally = makeHero(2, 'Garen', 100, 1180, 1000);
w.units.push(lux, ally);

const recallsOf = () => (fx as any).recalls as any[];
const shieldsOf = () => (fx as any).shields as any[];
const advance = (secs: number, steps = 10) => {
  const dt = secs / steps;
  for (let i = 0; i < steps; i++) {
    w.time += dt;
    fx.onStep(w);
    fx.update(w);
  }
};

// 1a) 正常回城 channel → interrupt → 溶解归还池，连续 20 轮池不增长
for (let k = 0; k < 20; k++) {
  w.recall.setPhase(lux, 'channel');
  fx.onEvent({ t: 'recall', ev: 'channel', u: lux } as any, w);
  advance(0.5, 5);
  assert.equal(recallsOf().filter(r => !r.endKind).length, 1, '正常引导应存在 1 个未收尾法阵');
  w.recall.setPhase(lux, null);
  fx.onEvent({ t: 'recall', ev: 'interrupt', u: lux } as any, w);
  advance(0.5, 10);
  assert.equal(recallsOf().length, 0, '打断溶解完毕后 recalls 应清空');
  assert.equal((fx.stats().pools as any).recall.inUse, 0, '打断溶解完毕后 inUse 应为 0');
}
assert.ok((fx.stats().pools as any).recall.created <= 2, '20 轮复用法阵池创建数应 ≤2，实测 ' + (fx.stats().pools as any).recall.created);

// 1b) 强制丢弃 interrupt 事件（孤儿对账）：模拟状态已退出 channel 但未向 wrfx 发事件 → onStep 立即 recall:reconcile 收口
{
  fx.log.length = 0;
  w.recall.setPhase(ally, 'channel');
  fx.onEvent({ t: 'recall', ev: 'channel', u: ally } as any, w);
  advance(0.4, 4);
  assert.equal(recallsOf().filter(r => r.u === ally && !r.endKind).length, 1, '丢事件前置：应有 1 个法阵');
  // 模拟直接取消回城但不发 onEvent('interrupt')
  w.recall.setPhase(ally, null);
  w.time += 1 / 30;
  fx.onStep(w);
  assert.equal(recallsOf().filter(r => r.u === ally && !r.endKind).length, 0, 'onStep 硬对账必须在同拍把孤儿法阵转入收尾');
  assert.ok(fx.log.some(e => e.kind === 'recall:reconcile' && (e as any).u === ally.id), '应记录 recall:reconcile');
  advance(0.5, 10);
  assert.equal((fx.stats().live as any).recall, 0, '对账溶解后 live.recall 应为 0');
  assert.equal((fx.stats().pools as any).recall.inUse, 0, '对账溶解后 pools.recall.inUse 应为 0');
}

// 1c) 单位引导中直接死亡且漏事件 → 硬对账立刻收尾
{
  fx.log.length = 0;
  w.recall.setPhase(ally, 'channel');
  fx.onEvent({ t: 'recall', ev: 'channel', u: ally } as any, w);
  advance(0.2, 2);
  ally.alive = false;
  w.time += 1 / 30;
  fx.onStep(w);
  assert.equal(recallsOf().filter(r => r.u === ally && !r.endKind).length, 0, '死亡未发事件时对账应立刻收口');
  advance(0.5, 10);
  assert.equal((fx.stats().pools as any).recall.inUse, 0, '死亡对账溶解后 inUse 应为 0');
  ally.alive = true;
  w.recall.setPhase(ally, null);
}

// 1d) 引导中途进雾 / 出雾 → 3D Group 可见性同步
{
  w.recall.setPhase(ally, 'channel');
  fx.onEvent({ t: 'recall', ev: 'channel', u: ally } as any, w);
  advance(0.2, 2);
  const inst = recallsOf().find(r => r.u === ally && !r.endKind);
  assert.ok(inst && inst.g.visible === true, '视野内引导应可见');
  hidden.add(ally.id);
  fx.update(w);
  assert.equal(inst.g.visible, false, '进雾后法阵组应隐藏');
  hidden.delete(ally.id);
  fx.update(w);
  assert.equal(inst.g.visible, true, '出雾后法阵组应恢复可见');
  w.recall.setPhase(ally, null);
  advance(0.5, 10);
  assert.equal((fx.stats().pools as any).recall.inUse, 0, '进出雾收尾后 inUse 应为 0');
}
console.log('PASS 1) 回城法阵生命周期、漏事件/死亡硬对账、进出雾同步与池守恒全部通过');

// 2a) 护盾 R11 参数接线与 uniform 校验（含旧材质 uRimEdge=0 零回归）
{
  const plain = fxMat({ color: [255, 200, 100], blend: 'add', fresnel: 2.2, fill: 0.02 });
  assert.equal(plain.uniforms.uRimEdge.value, 0, '默认 fxMat 的 uRimEdge 必须为 0（零回归）');

  const shieldBuff = { kind: 'shield', until: w.time + 2.5 };
  fx.onEvent({ t: 'anim', u: lux, clip: 'W' } as any, w);
  lux.buffs.push(shieldBuff);
  advance(0.2, 4);

  assert.equal(shieldsOf().length, 1, '拉克丝 W 护盾应激活 1 个护盾球');
  const s = shieldsOf()[0];
  assert.equal(s.mShell.uniforms.uFresnel.value, shieldTl.params.rim_fresnel_pow.v, 'uFresnel 应与 shield.json 同步');
  assert.equal(s.mShell.uniforms.uRimEdge.value, shieldTl.params.rim_edge_feather.v, 'uRimEdge 应与 shield.json 同步');
  assert.equal(s.mInner.uniforms.uRimEdge.value, 0, 'mInner 的 uRimEdge 应保持 0');
  const expectCy = shieldTl.params.ref_h.v * shieldTl.params.center_over_h.v;
  assert.ok(Math.abs(s.cy - expectCy) < 1e-6, '球心高度 s.cy 应等于 ref_h * center_over_h');
  assert.ok(Math.abs(shieldTl.params.center_over_h.v - 0.99) < 1e-6, 'center_over_h 应已标定为 0.99');
  assert.ok(Math.abs(shieldTl.params.radius_over_h.v - 1.11) < 1e-6, 'radius_over_h 应已联动补偿为 1.11');

  // 移除护盾 buff 后完成溶解归还池
  lux.buffs.length = 0;
  advance(0.6, 12);
  assert.equal(shieldsOf().length, 0, '护盾溶解后 shields 应清空');
  assert.equal((fx.stats().pools as any).shield.inUse, 0, '护盾溶解后 pools.shield.inUse 应归零');
}

// 2b) Beta 菲涅尔着色器公式数值校验（与 mats.ts GLSL 完全同式）
{
  const p = shieldTl.params.rim_fresnel_pow.v;
  const q = shieldTl.params.rim_edge_feather.v;
  const fill = shieldTl.params.rim_fill.v;
  const evalRim = (ndv: number, rimEdge: number) => {
    const cNdv = Math.max(0, Math.min(1, ndv));
    const f = 1 - cNdv;
    let rim = f > 1e-5 ? Math.pow(f, p) : 0;
    if (rimEdge > 0) {
      const pPeak = rimEdge / (p + rimEdge);
      const gMax = Math.max(1e-5, Math.pow(Math.max(1 - pPeak, 1e-5), p) * Math.pow(Math.max(pPeak, 1e-5), rimEdge));
      const outer = cNdv > 1e-5 ? Math.pow(cNdv, rimEdge) : 0;
      rim = Math.max(0, Math.min(1, (rim * outer) / gMax));
    }
    return fill * (1 - rim) + rim;
  };
  // 边界无 NaN 且归零到 fill
  assert.ok(Math.abs(evalRim(0, q) - fill) < 1e-9, '轮廓线 ndv=0 应柔和衰减到 fill 且无 NaN');
  assert.ok(Math.abs(evalRim(1, q) - fill) < 1e-9, '球心 ndv=1 应等于 fill 且无 NaN');
  // 峰值准确等于 1.0
  const pPeak = q / (p + q);
  assert.ok(Math.abs(evalRim(pPeak, q) - 1.0) < 1e-9, '解析峰值处 rim 必须精确等于 1.0');
  // 屏幕投影径向剖面：peak/outer 对齐官方 55.5/61.5=0.902，中心半半径保持干净
  let pkRho = 0, pkVal = -1, out50 = 1, in50 = 0;
  const N = 2000;
  const vals = new Float64Array(N + 1);
  for (let i = 0; i <= N; i++) {
    const rho = i / N;
    const ndv = Math.sqrt(Math.max(0, 1 - rho * rho));
    vals[i] = evalRim(ndv, q);
    if (vals[i] > pkVal) { pkVal = vals[i]; pkRho = rho; }
  }
  const pkIdx = Math.round(pkRho * N);
  for (let i = pkIdx; i <= N; i++) if (vals[i] < 0.5) { out50 = i / N; break; }
  for (let i = pkIdx; i >= 0; i--) if (vals[i] < 0.5) { in50 = i / N; break; }
  const ratio = pkRho / out50;
  const centerHalf = vals[N / 2];
  assert.ok(ratio >= 0.89 && ratio <= 0.92, 'peak/outer 应对齐官方 0.902（容差 0.89–0.92），实测 ' + ratio.toFixed(4));
  assert.ok(out50 - in50 >= 0.20, '环带半高宽应明显加宽（≥0.20），实测 ' + (out50 - in50).toFixed(4));
  assert.ok(centerHalf <= 0.085, '护盾半半径处内部必须干净（≤0.085，防地面发黄圆盘），实测 ' + centerHalf.toFixed(4));
  // 旧版 uRimEdge=0 完全等价于 pow(1-ndv, p)
  for (const ndv of [0.1, 0.3, 0.5, 0.8]) {
    const legacy = fill * (1 - Math.pow(1 - ndv, p)) + Math.pow(1 - ndv, p);
    assert.ok(Math.abs(evalRim(ndv, 0) - legacy) < 1e-9, 'uRimEdge=0 必须与旧版菲涅尔完全一致');
  }
  console.log('PASS 2) 护盾 R11 Beta 菲涅尔：peak=' + pkRho.toFixed(3) + ' out50=' + out50.toFixed(3) + ' peak/out=' + ratio.toFixed(3) + ' (官方 0.902) fwhm=' + (out50 - in50).toFixed(3) + ' center(0.5)=' + centerHalf.toFixed(3));
}

console.log('wrfxR11Offline: ALL PASS');
process.exit(0);
