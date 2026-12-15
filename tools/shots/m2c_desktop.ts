// M2c：桌面版（1280×720，无触控）前端流程截图：首页 / 大厅 / 联机房间浮层 / 匹配确认 / 选英雄 / 加载。改动前后逐像素对比用。
// ?capture 不跑主循环，脚本固定步进；Math.random 换成固定种子（机器人名字、匹配时长等每次一样）。
// 用法：npx tsx tools/shots/m2c_desktop.ts <标签> [基址]
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';
import { OUT, sleep } from './m2c_lib';
const TAG = process.argv[2] ?? 'cur'; const BASE = process.argv[3] ?? 'http://127.0.0.1:4261';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, bypassCSP: true });
await ctx.addInitScript('globalThis.__name = (f) => f; { let s = 12345; Math.random = () => ((s = (s * 16807) % 2147483647) / 2147483647); }');
const p = await ctx.newPage(); const errors: string[] = []; const blocked: string[] = [];
await p.route('**/*', r => { const u = new URL(r.request().url()); if (u.protocol === 'data:' || u.protocol === 'blob:' || u.hostname === '127.0.0.1') return r.continue(); blocked.push(r.request().url()); return r.abort(); });
p.on('pageerror', e => errors.push('pageerror: ' + e.message));
await p.goto(`${BASE}/${process.env.M2C_PAGE ?? "game.html"}?capture&seed=1`);
for (let i = 0; i < 120; i++) { if (await p.evaluate(() => (window as any).__game?.flow?.stage === 'login')) break; await sleep(1000); }
const step = async (n: number) => { for (let i = 0; i < n; i++) await p.evaluate(() => (window as any).__game.step(1 / 30)); };
const settle = async () => { for (let k = 0; k < 6; k++) { await p.evaluate(() => (window as any).__game.idle()); await step(1); await sleep(250); } };
const shot = async (n: string) => { await settle(); await p.screenshot({ path: `${OUT}/shots/desktop_${TAG}_${n}.png` }); console.log('shot', n); };
const F = (f: string) => p.evaluate(`(() => { const F = window.__game.flow; return (${f}); })()`) as Promise<any>;
await step(5); await shot('f1_login');
await F('F.guest()'); await step(5); await shot('f2_lobby');
const net = await F("F.button('联机房间')"); if (net) { await p.mouse.click(net.x, net.y); await sleep(1500); await shot('f3_room'); await p.evaluate(() => { const r = document.querySelector('.nr-root') as HTMLElement; if (r) r.style.display = 'none'; }); }
await F('F.findMatch()'); await step(30); await shot('f4_queue');
for (let i = 0; i < 400 && (await F('F.stage')) !== 'ready'; i++) await step(10);
await step(5); await shot('f5_ready');
await F('F.accept()'); for (let i = 0; i < 100 && (await F('F.stage')) !== 'select'; i++) await step(5);
await sleep(3000); await step(30); await shot('f6_select');
writeFileSync(`${OUT}/logs/desktop_front_${TAG}.json`, JSON.stringify({ base: BASE, at: new Date().toString(), errors, blocked, vp: await p.evaluate(() => document.querySelector('meta[name=viewport]')?.getAttribute('content') ?? null) }, null, 1));
console.log(JSON.stringify({ errors: errors.slice(0, 5), blocked: blocked.length }));
await b.close();
