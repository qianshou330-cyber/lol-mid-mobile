// r3 leakfix 候选 6：PMREM 环境图 RT 本体要被 dispose。运行：npx tsx tools/leak/pmremEnv.test.ts
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildEnvRTs, disposeEnvRTs, type PmremLike } from '../../src/ui/touch/pmremEnv';

function fakePm(opts: { failOn?: number } = {}) {
  const log = { calls: 0, pmDisposed: 0, rts: [] as THREE.WebGLRenderTarget[], rtDisposed: [] as number[], texDisposed: [] as number[] };
  const pm: PmremLike = {
    fromScene() {
      const i = log.calls++; if (opts.failOn === i) throw new Error('fromScene boom');
      const rt = new THREE.WebGLRenderTarget(768, 1024); log.rtDisposed[i] = 0; log.texDisposed[i] = 0;
      rt.addEventListener('dispose', () => log.rtDisposed[i]++); rt.texture.addEventListener('dispose', () => log.texDisposed[i]++);
      log.rts.push(rt); return rt;
    },
    dispose() { log.pmDisposed++; },
  };
  return { pm, log };
}
const tests: [string, () => void][] = [];
const t = (n: string, f: () => void) => tests.push([n, f]);
const sc = () => new THREE.Scene();

t('buildEnvRTs：同一个 pm 生成两张、返回两个不同的 RT，pm.dispose() 恰好一次，RT 此时还没被释放', () => {
  const { pm, log } = fakePm(); const h = buildEnvRTs(pm, sc(), sc());
  assert.equal(log.calls, 2); assert.equal(log.pmDisposed, 1); assert.notEqual(h.envRT, h.iceEnvRT); assert.equal(h.envRT, log.rts[0]); assert.equal(h.iceEnvRT, log.rts[1]);
  assert.deepEqual(log.rtDisposed, [0, 0]);
});
t('disposeEnvRTs：两个 RT 本体各触发一次 dispose（three 据此删 framebuffer / depth / GL 纹理），句柄置空', () => {
  const { pm, log } = fakePm(); const h: any = buildEnvRTs(pm, sc(), sc()); disposeEnvRTs(h);
  assert.deepEqual(log.rtDisposed, [1, 1]); assert.equal(h.envRT, null); assert.equal(h.iceEnvRT, null);
});
t('重复 disposeEnvRTs 不会二次释放', () => {
  const { pm, log } = fakePm(); const h: any = buildEnvRTs(pm, sc(), sc()); disposeEnvRTs(h); disposeEnvRTs(h); assert.deepEqual(log.rtDisposed, [1, 1]);
});
t('改前写法（只 dispose .texture）：RT 本体的 dispose 事件永远不触发——这就是泄漏（对照）', () => {
  const { pm, log } = fakePm(); const a = pm.fromScene(sc()), b = pm.fromScene(sc()); a.texture.dispose(); b.texture.dispose();
  assert.deepEqual(log.rtDisposed, [0, 0]); assert.deepEqual(log.texDisposed, [1, 1]);
});
t('第二次 fromScene 抛错：第一个 RT 被释放，pm 仍然 dispose 一次，错误向上抛', () => {
  const { pm, log } = fakePm({ failOn: 1 }); assert.throws(() => buildEnvRTs(pm, sc(), sc()), /boom/);
  assert.deepEqual(log.rtDisposed, [1]); assert.equal(log.pmDisposed, 1);
});
t('第一次 fromScene 抛错：没有 RT 可释放，pm 仍然 dispose 一次', () => {
  const { pm, log } = fakePm({ failOn: 0 }); assert.throws(() => buildEnvRTs(pm, sc(), sc()), /boom/); assert.equal(log.pmDisposed, 1); assert.equal(log.rts.length, 0);
});
t('释放后重新建（下一局 render 见 env 为空会重建）：得到全新的两个 RT', () => {
  const { pm, log } = fakePm(); const h: any = buildEnvRTs(pm, sc(), sc()); const old = [h.envRT, h.iceEnvRT]; disposeEnvRTs(h);
  const h2 = buildEnvRTs(pm, sc(), sc()); assert.ok(!old.includes(h2.envRT) && !old.includes(h2.iceEnvRT)); assert.deepEqual(log.rtDisposed.slice(0, 2), [1, 1]); assert.deepEqual(log.rtDisposed.slice(2), [0, 0]);
});

let fail = 0;
for (const [n, f] of tests) { try { f(); console.log('ok  ', n); } catch (e) { fail++; console.log('FAIL', n, e); } }
console.log(fail ? `${fail} 个失败` : `ALL OK (${tests.length})`); if (fail) process.exit(1);
