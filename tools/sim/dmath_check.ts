/**
 * 联机第 ③ 步 A：确定性数学（src/game/sim/dmath.ts）检查。
 *  1. 精度：和 node 的 Math.* 比，统计 ulp 误差（只看误差大小，不要求位相同）
 *  2. 跨引擎：同一组输入在 node 和本机 Chrome 里算 dmath 的结果，逐位比较（必须 0 个不同）；顺带列出 Math.* 本身的不同个数作对照
 *  3. 源码规则：src/game/sim 和 src/game/nav.ts 里不许再有 Math.sin/cos/tan/asin/acos/atan/atan2/exp/expm1/log/log1p/log2/log10/pow/hypot/cbrt/sinh/cosh/tanh 和 ** 运算符
 * 用法：npx tsx tools/sim/dmath_check.ts（需要 /usr/bin/google-chrome，about:blank 里算，不开端口）
 */
import { chromium } from 'playwright-core';
import { readFileSync, readdirSync } from 'node:fs';
import { transformSync } from 'esbuild';
import * as D from '../../src/game/sim/dmath';

let fail = 0; const bad = (s: string) => { fail++; console.log('失败 ' + s); };
if (!D.dmathSelfCheck()) bad('小端自检');

// 输入发生器：两套同样的代码，在 node / Chrome 里各跑一遍
const GEN = `
  let s = 12345; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const cases = {
    sin: [(a, b) => [a * 20 - 10], (a, b) => [(a - 0.5) * 2e5], (a, b) => [(a - 0.5) * 1e-6]],
    cos: [(a, b) => [a * 20 - 10], (a, b) => [(a - 0.5) * 2e5]],
    atan2: [(a, b) => [a * 4000 - 2000, b * 4000 - 2000], (a, b) => [(a - 0.5) * 1e-3, b * 4000 - 2000], (a, b) => [a - 0.5, b - 0.5]],
    exp: [(a, b) => [a * 10 - 5], (a, b) => [a * 1400 - 700]],
    log: [(a, b) => [a * 1000 + 1e-9], (a, b) => [a * 1e-300], (a, b) => [a * 2]],
    pow: [(a, b) => [a, b * 30], (a, b) => [0.875, b * 8]],
    hypot: [(a, b) => [a * 4000 - 2000, b * 4000 - 2000]],
  };
`;
const N = 100000;
const RUN = (lib: string) => `(() => { ${GEN}
  const f64 = new Float64Array(1), u32 = new Uint32Array(f64.buffer); const out = {};
  for (const [k, gens] of Object.entries(cases)) { const bits = []; for (const g of gens) { s = 12345; for (let i = 0; i < ${N}; i++) { const args = g(r(), r()); f64[0] = ${lib}[k](...args); bits.push(u32[0], u32[1]); } } out[k] = bits; }
  return out; })()`;
const DM = { sin: D.dsin, cos: D.dcos, atan2: D.datan2, exp: D.dexp, log: D.dlog, pow: D.dpow, hypot: D.dhypot };
const MM = { sin: Math.sin, cos: Math.cos, atan2: Math.atan2, exp: Math.exp, log: Math.log, pow: Math.pow, hypot: Math.hypot };
(globalThis as any).__DM = DM; (globalThis as any).__MM = MM;
const nodeD = eval(RUN('globalThis.__DM')) as Record<string, number[]>;
const nodeM = eval(RUN('globalThis.__MM')) as Record<string, number[]>;

// 1. 精度（ulp）
const ulp = (a0: number, a1: number, b0: number, b1: number) => {
  const A = new Float64Array(new Uint32Array([a0, a1]).buffer)[0], B = new Float64Array(new Uint32Array([b0, b1]).buffer)[0];
  if (A === B || (A !== A && B !== B)) return 0; if (!isFinite(A) || !isFinite(B)) return Infinity;
  const toI = (h: number, l: number) => { const v = BigInt(h >>> 0) * 4294967296n + BigInt(l >>> 0); return h >>> 31 ? -(v & 0x7fffffffffffffffn) : v; };
  const d = toI(a1, a0) - toI(b1, b0); return Number(d < 0n ? -d : d);
};
console.log('== 1. 精度：dmath 对 node Math.* 的误差（ulp）');
for (const k of Object.keys(DM)) {
  const a = nodeD[k], b = nodeM[k]; let max = 0, same = 0, n = a.length / 2;
  for (let i = 0; i < a.length; i += 2) { const u = ulp(a[i], a[i + 1], b[i], b[i + 1]); if (u === 0) same++; if (u > max) max = u; }
  console.log(`${k.padEnd(6)} ${n} 个：与 Math 位相同 ${(same / n * 100).toFixed(2)}%，最大误差 ${max} ulp`);
  if (max > (k === 'pow' ? 32 : 4)) bad(`${k} 误差过大 ${max} ulp`);
}

// 2. 跨引擎
const js = transformSync(readFileSync('src/game/sim/dmath.ts', 'utf8'), { loader: 'ts', format: 'iife', globalName: '__D' }).code;
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader'] }); const p = await b.newPage();
await p.evaluate(js + `; window.__DM = { sin: __D.dsin, cos: __D.dcos, atan2: __D.datan2, exp: __D.dexp, log: __D.dlog, pow: __D.dpow, hypot: __D.dhypot }; window.__MM = { sin: Math.sin, cos: Math.cos, atan2: Math.atan2, exp: Math.exp, log: Math.log, pow: Math.pow, hypot: Math.hypot };`);
const chD = await p.evaluate(RUN('window.__DM')) as Record<string, number[]>;
const chM = await p.evaluate(RUN('window.__MM')) as Record<string, number[]>;
const selfC = await p.evaluate('__D.dmathSelfCheck()'); const ver = b.version(); await b.close();
if (!selfC) bad('Chrome 小端自检');
console.log(`== 2. 跨引擎：node ${process.versions.node}（V8 ${process.versions.v8}） vs Chrome ${ver}`);
for (const k of Object.keys(DM)) {
  const cnt = (x: number[], y: number[]) => { let d = 0; for (let i = 0; i < x.length; i += 2) if (x[i] !== y[i] || x[i + 1] !== y[i + 1]) d++; return d; };
  const dd = cnt(nodeD[k], chD[k]), dm = cnt(nodeM[k], chM[k]);
  console.log(`${k.padEnd(6)} ${nodeD[k].length / 2} 个输入：dmath 结果位不同 ${dd}（对照 Math.${k} 不同 ${dm}）`);
  if (dd) bad(`${k} 跨引擎不一致`);
}

// 3. 源码规则
console.log('== 3. 源码规则');
const files = [...readdirSync('src/game/sim').filter(f => f.endsWith('.ts') && f !== 'dmath.ts').map(f => 'src/game/sim/' + f), 'src/game/nav.ts'];
const RE = /Math\.(sin|cos|tan|asin|acos|atan|atan2|exp|expm1|log|log1p|log2|log10|pow|hypot|cbrt|sinh|cosh|tanh|asinh|acosh|atanh)\b/;
let hits = 0;
for (const f of files) readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
  const code = l.replace(/\/\/.*$/, '').replace(/\/\*.*?\*\//g, '').replace(/^\s*\*.*$/, '');
  if (RE.test(code) || /[\w\)\]]\s*\*\*\s*[\w\(]/.test(code)) { hits++; console.log(`  ${f}:${i + 1}: ${l.trim().slice(0, 120)}`); }
});
if (hits) bad(`源码里还有 ${hits} 处非确定函数`); else console.log(`${files.length} 个文件，0 处`);
console.log(fail ? `共 ${fail} 项失败` : '全部通过');
process.exit(fail ? 1 : 0);
