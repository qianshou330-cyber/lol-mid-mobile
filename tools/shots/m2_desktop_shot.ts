// 手机版 M2：桌面版（1280×720，无触控）逐帧截图，用来和改动前的提交逐像素对比。
// ?capture 模式不跑主循环，脚本用 __game.step 固定步进，渲染结果可复现。
// 用法：npx tsx tools/shots/m2_desktop_shot.ts <标签> [基址]   输出 m2_hud/shots/desktop_<标签>_*.png、logs/desktop_<标签>.json
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
const TAG = process.argv[2] ?? 'cur'; const BASE = process.argv[3] ?? 'http://127.0.0.1:4263';
const OUT = process.env.M2_OUT ?? '/workspace/share/aram3d/deploy/m2_hud'; mkdirSync(`${OUT}/shots`, { recursive: true }); mkdirSync(`${OUT}/logs`, { recursive: true });
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, bypassCSP: true });
const p = await ctx.newPage(); const errors: string[] = []; const blocked: string[] = [];
await p.route('**/*', r => { const u = new URL(r.request().url()); if (u.protocol === 'data:' || u.protocol === 'blob:' || u.hostname === '127.0.0.1') return r.continue(); blocked.push(r.request().url()); return r.abort(); });
p.on('pageerror', e => errors.push('pageerror: ' + e.message)); p.on('console', m => { if (m.type() === 'error') errors.push('console.error: ' + m.text().slice(0, 200)); });
await p.goto(`${BASE}/game.html?champ=Ezreal&seed=1&capture`);
for (let i = 0; i < 240; i++) { if (await p.evaluate(() => (window as any).__game?.state?.phase) === 'game') break; await p.waitForTimeout(1000); }
const step = async (n: number) => { for (let i = 0; i < n; i++) await p.evaluate(() => (window as any).__game.step(1 / 30)); };
const settle = async () => { for (let k = 0; k < 6; k++) { await p.evaluate(() => (window as any).__game.idle()); await step(1); await p.waitForTimeout(300); } };
const shot = async (n: string) => { await settle(); await p.screenshot({ path: `${OUT}/shots/desktop_${TAG}_${n}.png` }); };
await step(90); await shot('01_hud');
await p.evaluate(() => (window as any).__game.scoreboard(true)); await step(2); await shot('02_scoreboard'); await p.evaluate(() => (window as any).__game.scoreboard(false));
await p.evaluate(() => (window as any).__game.shop(true)); await step(2); await shot('03_shop'); await p.evaluate(() => (window as any).__game.shop(false));
await p.mouse.click(1280 - 186 + 42, 23); await step(2); await shot('04_quality');
await p.mouse.click(1280 - 186 + 42, 23); await step(2);
await p.mouse.click(1280 - 96 + 42, 23); await step(2); await shot('05_volume');
const dom = await p.evaluate(() => ({ tcRoot: !!document.getElementById('tc-root'), tcRotate: !!document.getElementById('tc-rotate'), tcStyle: !!document.getElementById('tc-style'), m2: document.querySelectorAll('[id^=mh-],[class^=mh-]').length, viewport: document.querySelector('meta[name=viewport]')?.getAttribute('content') ?? null, touchHook: (window as any).__touch ?? null, bodyChildren: [...document.body.children].map(e => e.tagName + (e.id ? '#' + e.id : '')) }));
writeFileSync(`${OUT}/logs/desktop_${TAG}.json`, JSON.stringify({ base: BASE, at: new Date().toString(), dom, errors, blocked }, null, 1));
console.log(JSON.stringify({ dom, errors: errors.slice(0, 5), blocked: blocked.length }));
await b.close();
