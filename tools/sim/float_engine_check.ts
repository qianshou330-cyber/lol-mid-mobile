/**
 * 联机第 ② 步：浮点函数跨环境对比（node vs 本机 Chrome）。同一组 20 万个确定输入，逐个比较 Math.sin/cos/atan2/hypot/pow/exp/log/sqrt 的结果位。
 * 用法：npx tsx tools/sim/float_engine_check.ts（需要 /usr/bin/google-chrome，不开端口，about:blank 里算）
 */
import { chromium } from 'playwright-core';
const body = `(() => {
  let s = 12345; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const f64 = new Float64Array(1), u32 = new Uint32Array(f64.buffer);
  const fns = { sin: (a, b) => Math.sin(a * 20 - 10), cos: (a, b) => Math.cos(a * 20 - 10), atan2: (a, b) => Math.atan2(a * 4000 - 2000, b * 4000 - 2000), hypot: (a, b) => Math.hypot(a * 4000 - 2000, b * 4000 - 2000), pow: (a, b) => Math.pow(a, b * 30), exp: (a, b) => Math.exp(a * 10 - 5), log: (a, b) => Math.log(a * 1000 + 1e-9), sqrt: (a, b) => Math.sqrt(a * 1e6) };
  const out = {};
  for (const [k, f] of Object.entries(fns)) { s = 12345; const bits = []; for (let i = 0; i < 200000; i++) { f64[0] = f(r(), r()); bits.push(u32[0], u32[1]); } out[k] = bits; }
  return out;
})()`;
const node = eval(body) as Record<string, number[]>;
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader'] }); const p = await b.newPage();
const chrome = await p.evaluate(body) as Record<string, number[]>; const ver = b.version(); await b.close();
console.log(`node ${process.versions.node}（V8 ${process.versions.v8}） vs Chrome ${ver}`);
for (const k of Object.keys(node)) { let diff = 0; for (let i = 0; i < node[k].length; i += 2) if (node[k][i] !== chrome[k][i] || node[k][i + 1] !== chrome[k][i + 1]) diff++; console.log(`${k.padEnd(6)} 20 万个输入里结果位不同：${diff}`); }
