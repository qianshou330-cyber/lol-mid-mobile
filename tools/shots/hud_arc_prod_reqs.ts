// T-31：只记录生产包进局过程里 4xx 的请求（用来比较 master 生产包和 gap/hud_arc 生产包有没有新增 404）。用法：SITE_PORT=4266 npx tsx tools/shots/hud_arc_prod_reqs.ts
import { chromium, devices } from 'playwright-core';
const PORT = Number(process.env.SITE_PORT ?? 4265);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext({ viewport: { width: 852, height: 393 }, isMobile: true, hasTouch: true, userAgent: devices['iPhone 14'].userAgent }); const p = await ctx.newPage(); const bad: Record<string, number> = {}; let n = 0;
p.on('response', r => { n++; if (r.status() >= 400) bad[new URL(r.url()).pathname] = r.status(); });
await p.goto(`http://127.0.0.1:${PORT}/?touch=1&s3tc=0&champ=Lux&blue=Lux,XinZhao,Annie,Ezreal,Ashe&red=Garen,Annie,Braum,Lux,Darius&seed=1`);
for (let i = 0; i < 150; i++) { await new Promise(r => setTimeout(r, 2000)); if ((await p.evaluate(() => document.body.dataset.phase)) === 'game') break; }
await new Promise(r => setTimeout(r, 4000)); console.log(JSON.stringify({ port: PORT, requests: n, bad })); await b.close();
