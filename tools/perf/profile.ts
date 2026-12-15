// 桌面性能：用 CDP Profiler 采样主线程 CPU，按函数汇总自身耗时 / 包含耗时（看 JS 里到底谁在花时间）。
// 用法：SITE_PORT=4260 FIGHT_T=62 SECS=10 npx tsx tools/perf/profile.ts <结果 json> [open|fight]
// 建议配合不压缩的打包（tools/perf/build_iter.sh 加 MINIFY=0）保留函数名。
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';
import cfg from '../../config/champions.json';
const PORT = Number(process.env.SITE_PORT ?? 4260);
const CH = (cfg.champions as { id: string }[]).map(c => c.id);
const BLUE = CH.slice(0, 5), RED = CH.slice(5, 10);
const sc = process.argv[3] ?? 'open';
const T = sc === 'fight' ? `&t=${process.env.FIGHT_T ?? 62}` : '';
const url = `http://127.0.0.1:${PORT}/?champ=${BLUE[0]}&blue=${BLUE.join(',')}&red=${RED.join(',')}&autoplay&seed=1&perf&fps${T}${process.env.EXTRA ?? ''}`;
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto(url);
for (let i = 0; i < 120; i++) { await p.waitForTimeout(2000); if ((await p.evaluate(() => document.body.dataset.phase)) === 'game') break; }
await p.waitForTimeout(Number(process.env.WARM ?? 3) * 1000);
const cdp = await p.context().newCDPSession(p);
await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start');
await p.waitForTimeout(Number(process.env.SECS ?? 10) * 1000);
const { profile } = await cdp.send('Profiler.stop') as any;
await b.close();
const nodes = new Map<number, any>(); for (const n of profile.nodes) nodes.set(n.id, n);
const parent = new Map<number, number>(); for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
const dt: number[] = profile.timeDeltas; const total = (profile.endTime - profile.startTime) / 1000;
const key = (n: any) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber + 1}`;
const self = new Map<string, number>(), incl = new Map<string, number>();
profile.samples.forEach((id: number, i: number) => {
  const ms = (dt[i + 1] ?? dt[i] ?? 0) / 1000; let n = nodes.get(id); self.set(key(n), (self.get(key(n)) ?? 0) + ms);
  const seen = new Set<string>(); let cur: number | undefined = id; while (cur !== undefined) { const k = key(nodes.get(cur)); if (!seen.has(k)) { seen.add(k); incl.set(k, (incl.get(k) ?? 0) + ms); } cur = parent.get(cur); }
});
const top = (m: Map<string, number>, k = 60) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, k).map(([f, ms]) => ({ f, ms: Math.round(ms), pct: +(ms / total * 100).toFixed(1) }));
const out = { url, totalMs: total, self: top(self), incl: top(incl, 120) };
writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
console.log('total', Math.round(total), 'ms');
console.log('SELF'); for (const r of out.self.slice(0, 35)) console.log(r.pct + '%', r.f);
console.log('INCL'); for (const r of out.incl.slice(0, 70)) console.log(r.pct + '%', r.f);
