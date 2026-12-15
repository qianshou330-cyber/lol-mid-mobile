// 手机版 M2 后续：生产包「首页 → 进对局」分阶段计时 + 单变量对照（只读测量，不改游戏）。
// 用法：npx tsx tools/shots/m2_load_probe.ts <标签> <设备预设> [基址] [覆盖 JSON]
//   覆盖 JSON 例：'{"deviceScaleFactor":3}'、'{"userAgent":"<iPhone UA>"}'、'{"viewport":{"width":750,"height":340}}'、'{"shots":false}'
// 点按坐标复用 m2_hud/prod_flow/logs/flow_pos_<设备>.json（dev 上量的）。输出 m2_hud/followup/{logs,shots}/probe_<标签>.*
import { chromium, devices } from 'playwright-core';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
const TAG = process.argv[2] ?? 'p'; const DEV = process.argv[3] ?? 'Pixel 7 landscape'; const BASE = process.argv[4] ?? 'http://127.0.0.1:4265';
const OV = JSON.parse(process.argv[5] ?? '{}'); const SHOTS = OV.shots !== false; delete OV.shots; const POSDEV = OV.posDev ?? DEV; delete OV.posDev;
const OUT = '/workspace/share/aram3d/deploy/m2_hud/followup'; mkdirSync(`${OUT}/logs`, { recursive: true }); mkdirSync(`${OUT}/shots`, { recursive: true });
const pos = JSON.parse(readFileSync(`/workspace/share/aram3d/deploy/m2_hud/prod_flow/logs/flow_pos_${POSDEV.replace(/\s+/g, '_')}.json`, 'utf8')) as Record<string, [number, number]>;
const t0 = Date.now(); const T = () => +((Date.now() - t0) / 1000).toFixed(2); const steps: any[] = []; const lines: string[] = [];
const log = (s: string) => { const l = `[${T()}s] ${s}`; lines.push(l); console.log(l); };
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const { defaultBrowserType: _d, ...dd } = devices[DEV] as any; const opts = { ...dd, ...OV };
const ctx = await b.newContext(opts); await ctx.addInitScript('globalThis.__name = (f) => f;'); const p = await ctx.newPage(); const cdp = await ctx.newCDPSession(p);
// 页面内计时：rAF 间隔（主线程 / 合成被卡多久）、长任务、阶段切换
await ctx.addInitScript(() => {
  const w = window as any; const t0 = performance.now(); w.__probe = { gaps: [] as number[][], long: [] as number[][], phases: [] as any[], frames: 0, maxGap: 0 };
  let last = performance.now(); const raf = (t: number) => { const g = t - last; if (g > 500) w.__probe.gaps.push([Math.round(last - t0), Math.round(g)]); if (g > w.__probe.maxGap) w.__probe.maxGap = g; last = t; w.__probe.frames++; requestAnimationFrame(raf); }; requestAnimationFrame(raf);
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) if (e.duration > 200) w.__probe.long.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true }); } catch { /* */ }
  let ph = ''; setInterval(() => { const v = document.body?.dataset.phase ?? ''; if (v !== ph) { ph = v; w.__probe.phases.push([Math.round(performance.now() - t0), v]); } }, 100);
});
const blocked: string[] = []; let nReq = 0, bytes = 0; const byType: Record<string, [number, number]> = {}; const reqLog: [number, string, number][] = [];
await p.route('**/*', r => { const u = new URL(r.request().url()); if (u.protocol === 'data:' || u.protocol === 'blob:' || u.hostname === '127.0.0.1') return r.continue(); blocked.push(r.request().url()); return r.abort(); });
p.on('response', async r => { nReq++; const n = Number(r.headers()['content-length'] ?? 0); bytes += n; const ext = (new URL(r.url()).pathname.match(/\.([a-z0-9]+)$/i)?.[1] ?? '-').toLowerCase(); const e = byType[ext] ??= [0, 0]; e[0]++; e[1] += n; reqLog.push([T(), new URL(r.url()).pathname, n]); });
const errors: string[] = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
const tap = async (x: number, y: number) => { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] }); await sleep(70); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
async function step(name: string, fn: () => Promise<unknown>) { const a = T(); await fn(); const d = +(T() - a).toFixed(2); steps.push({ name, at: a, sec: d, req: nReq, mb: +(bytes / 1e6).toFixed(1) }); log(`${name}：${d}s（累计请求 ${nReq}，${(bytes / 1e6).toFixed(1)} MB）`); }
const shot = (n: string) => SHOTS ? step(`截图 ${n}`, () => p.screenshot({ path: `${OUT}/shots/probe_${TAG}_${n}.png`, timeout: 600000 })) : Promise.resolve();
const phase = () => p.evaluate(() => document.body.dataset.phase ?? '');
const env = await p.evaluate(() => ({ ua: navigator.userAgent, dpr: devicePixelRatio, vw: innerWidth, vh: innerHeight, cores: navigator.hardwareConcurrency, mem: (navigator as any).deviceMemory ?? null }));
log(`环境 ${JSON.stringify(env)} 覆盖 ${JSON.stringify(OV)}`);
await step('打开首页 goto', () => p.goto(`${BASE}/`, { timeout: 600000 }));
await step('首页等待 15s', () => sleep(15000)); await shot('01_home');
await step('点「游客」', () => tap(...pos.guest)); await step('等 5s', () => sleep(5000)); await shot('02_lobby');
await step('点「寻找对局」', () => tap(...pos.find)); await step('等 9s', () => sleep(9000)); await step('evaluate 读阶段（主线程能否响应）', phase); await shot('03_ready');
if (pos.accept) { await step('点「接受」', () => tap(...pos.accept)); } await step('等 6s', () => sleep(6000)); await shot('04_select');
await step('等 3s', () => sleep(3000)); await step('点「锁定」', () => tap(...pos.lock)); await step('等 1.5s', () => sleep(1500)); await shot('05_locked');
await step('等阶段 = game', async () => { for (let i = 0; i < 900; i++) { if (await phase() === 'game') return; await sleep(1000); } });
const inGame = await phase() === 'game'; await shot('06_ingame');
const probe = await p.evaluate(() => { const w = window as any; const gl = (document.getElementById('gl') as HTMLCanvasElement | null); return { ...w.__probe, canvas: gl ? [gl.width, gl.height] : null, quality: localStorage.getItem('aram3d.quality') }; });
const res = await p.evaluate(() => { const r = performance.getEntriesByType('resource') as PerformanceResourceTiming[]; return { n: r.length, transfer: r.reduce((s, e) => s + e.transferSize, 0), decoded: r.reduce((s, e) => s + e.decodedBodySize, 0) }; });
const out = { tag: TAG, device: DEV, override: OV, env, inGame, total: T(), steps, probe: { ...probe, gaps: probe.gaps.slice(0, 40), long: probe.long.slice(0, 60), longSum: probe.long.reduce((s: number, x: number[]) => s + x[1], 0) }, network: { responses: nReq, bytes, byType, perf: res }, errors: errors.slice(0, 20), blocked };
writeFileSync(`${OUT}/logs/probe_${TAG}.json`, JSON.stringify(out, null, 1)); writeFileSync(`${OUT}/logs/probe_${TAG}_requests.tsv`, reqLog.map(r => r.join('\t')).join('\n'));
writeFileSync(`${OUT}/logs/probe_${TAG}.log`, lines.join('\n') + '\n');
log(`完成 inGame=${inGame} 总 ${T()}s；rAF 最大间隔 ${Math.round(probe.maxGap)}ms，>0.5s 的卡顿 ${probe.gaps.length} 次；长任务合计 ${out.probe.longSum}ms；画布 ${probe.canvas}`);
await b.close();
