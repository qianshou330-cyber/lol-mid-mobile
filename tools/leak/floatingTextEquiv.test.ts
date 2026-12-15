// r3 alloc_p2：floatingText.ts 去闭包（find / findIndex / splice）后与 58d9e43 原版对拍：同一串随机 push / update，逐步比较存活条目（类型、金额、文字、t0、栈、可见性）和池统计。运行：npx tsx tools/leak/floatingTextEquiv.test.ts
import assert from 'node:assert/strict';
import * as THREE from 'three';
(globalThis as any).document = (globalThis as any).document ?? { createElement: () => ({ getContext: () => null, style: {} }), createElementNS: () => ({ addEventListener() {}, set src(_v: string) {} }) };
const N = await import('../../src/ui/floatingText');
const O = await import('./ref58d9e43/floatingText');
const mk = (M: any) => { const ui = { sync() {} } as any; const root = new THREE.Group(); const screen = { root, build: (f: () => void) => f() } as any; return new M.FloatingTextLayer(ui, screen); };
const types = Object.keys(N.FT_TYPES).filter(k => !N.FT_TYPES[k].icon); // 带图标的类型要真 UI 层（Icon），不在这里测
const A = mk(N), B = mk(O); const cam = new THREE.PerspectiveCamera(40, 1, 1, 10000); cam.position.set(0, 500, 500); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
let s = 20261215; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
let now = 0; let checks = 0;
const snap = (L: any) => L.items.map((it: any) => [it.tname, it.key, it.amount, it.t0, it.born, it.stack, it.vx, it.vy, it.group.visible, it.main.text, it.shadow.text].join('|')).join(';') + ' # ' + JSON.stringify(L.poolStats());
for (let step = 0; step < 4000; step++) {
  const burst = 1 + Math.floor(R() * 4);
  for (let k = 0; k < burst; k++) { const tn = types[Math.floor(R() * types.length)]; const amt = Math.floor(R() * 400) - 40; const key = Math.floor(R() * 5); const x = R() * 100, z = R() * 100;
    A.push(tn, N.FT_TYPES[tn], amt, x, z, 50, now, key); B.push(tn, O.FT_TYPES[tn], amt, x, z, 50, now, key); }
  now += R() * 0.12;
  if (step % 3 === 0) { A.update(now, cam, 800, 600); B.update(now, cam, 800, 600); }
  if (step % 700 === 699) { A.clear(); B.clear(); }
  assert.equal(snap(A), snap(B), 'step ' + step); checks++;
}
console.log('PASS：4000 步随机 push / update / clear，' + types.length + ' 种飘字类型，存活条目与池统计每步逐项相同（' + checks + ' 次比较）；最终池统计 ' + JSON.stringify(A.poolStats()));
process.exit(0);
