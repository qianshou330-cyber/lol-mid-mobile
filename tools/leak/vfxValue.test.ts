// r3 alloc_p2：value.ts 的 curve / table / birth 改写后与原实现（58d9e43 的原文，下面逐字抄在 old* 里）逐值相同（Object.is，含 NaN / -0）。运行：npx tsx tools/leak/vfxValue.test.ts
import assert from 'node:assert/strict';
import { curve, table, birth, type Val } from '../../src/render/vfx/value';
const A = (x: number | number[] | undefined, n: number, def: number[]): number[] => {
  if (x === undefined || x === null) return def.slice(0, n);
  const a = Array.isArray(x) ? x : [x]; const o = new Array(n); for (let i = 0; i < n; i++) o[i] = a[i] ?? a[0] ?? def[i] ?? 0; return o;
};
function oldCurve(v: Val | undefined, x: number, def: number[]): number[] {
  const n = def.length;
  if (!v) return def.slice();
  if (!v.t || !v.v || !v.v.length) return A(v.c, n, def);
  const t = v.t, vs = v.v;
  if (x <= t[0] || vs.length === 1) return A(vs[0], n, def);
  for (let i = 1; i < t.length; i++) if (x <= t[i]) {
    const k = (x - t[i - 1]) / Math.max(1e-6, t[i] - t[i - 1]); const a = A(vs[i - 1], n, def), b = A(vs[i], n, def);
    return a.map((y, j) => y + (b[j] - y) * k);
  }
  return A(vs[vs.length - 1], n, def);
}
function oldTable(tb: [number[], number[]], u: number) {
  const [ks, vs] = tb; if (!ks.length) return 1;
  if (u <= ks[0]) return vs[0];
  for (let i = 1; i < ks.length; i++) if (u <= ks[i]) { const k = (u - ks[i - 1]) / Math.max(1e-6, ks[i] - ks[i - 1]); return vs[i - 1] + (vs[i] - vs[i - 1]) * k; }
  return vs[vs.length - 1];
}
function oldBirth(v: Val | undefined, x: number, def: number[], rand = Math.random): number[] {
  const o = oldCurve(v, x, def);
  if (v?.rnd) v.rnd.forEach((tb, i) => { if (tb && i < o.length) o[i] *= oldTable(tb, rand()); });
  return o;
}
let s = 987654321; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
const pick = <T,>(a: T[]) => a[Math.floor(R() * a.length)];
const num = () => pick([0, -0, 1, 2.5, -3, 1e-7, 1e-6, NaN, 100, R(), R() * 10]);
const comp = (): number | number[] | undefined => pick([undefined, num(), [num()], [num(), num()], [num(), num(), num()], [num(), num(), num(), num()]]) as any;
const rndT = (): [number[], number[]] | null => pick([null, [[], []], [[0, 1], [num(), num()]], [[0, 0.5, 0.5, 1], [num(), num(), num(), num()]]]) as any;
const rv = (): Val | undefined => {
  const kind = pick(['none', 'c', 'kf', 'kf1', 'kfbad']); if (kind === 'none') return undefined;
  const o: Val = {}; if (R() < 0.8) o.c = comp();
  if (kind !== 'c') { const n = kind === 'kf1' ? 1 : 1 + Math.floor(R() * 4); o.t = Array.from({ length: n }, (_, i) => pick([i / n, i / n, 0.25, NaN, 1e-7 * i])); o.v = Array.from({ length: kind === 'kfbad' ? Math.max(1, n - 1) : n }, comp) as any; if (kind === 'kfbad' && R() < 0.3) o.v = []; }
  if (R() < 0.5) o.rnd = Array.from({ length: 1 + Math.floor(R() * 4) }, rndT);
  return o;
};
const same = (a: number[], b: number[], what: string) => { assert.equal(a.length, b.length, what + ' length'); for (let i = 0; i < a.length; i++) assert.ok(Object.is(a[i], b[i]), what + ' [' + i + '] ' + a[i] + ' vs ' + b[i]); };
const defs = [[1], [1, 1], [0, 0, 0], [1, 1, 1, 1], [0, 0], [0.5, 2, 3]];
let n = 0;
for (let it = 0; it < 60000; it++) {
  const v = rv(), x = pick([0, 0.3, 0.5, 1, 1.5, -1, R(), NaN]) as number, def = pick(defs);
  same(curve(v, x, def), oldCurve(v, x, def), 'curve'); n++;
  const sa = s; const o1 = oldBirth(v, x, def, R); const s1 = s; s = sa; const o2 = birth(v, x, def, R); assert.equal(s, s1, 'birth 调用 rand 的次数 / 顺序'); same(o2, o1, 'birth');
}
for (let it = 0; it < 20000; it++) { const t = rndT(); if (!t) continue; const u = pick([0, 0.5, 1, R(), NaN, -1, 2]) as number; assert.ok(Object.is(table(t, u), oldTable(t, u)), 'table'); }
console.log('PASS：curve / birth 各 60000 组随机输入（含 NaN、-0、空表、越界、缺分量），table 20000 组，与原实现逐值相同，birth 的 rand 调用次数相同');
