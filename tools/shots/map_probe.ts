// 调试：截一张地图图。用法: npx tsx tools/shots/map_probe.ts out.png "<js 表达式（可用 M=__map）>" [宽 高]
import { chromium } from 'playwright-core';
const [out, code = '0', w = '1280', h = '720'] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h } });
page.on('response', r => { if (r.status() >= 400) console.log('[404]', r.url()); });
page.on('pageerror', e => console.log('[pageerror]', e.message));
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('[console]', m.text().slice(0, 300)); });
const t0 = Date.now();
await page.goto('http://127.0.0.1:4230/map.html?capture=1');
await page.waitForFunction(() => (window as any).__map, null, { timeout: 120000 });
await page.evaluate(() => (window as any).__map.ready);
console.log('ready', Date.now() - t0, 'ms');
const r = await page.evaluate(async (c) => { const M = (window as any).__map; const v = await eval(c); await M.idle(); M.step(0); return { v, info: M.info() }; }, code);
console.log(JSON.stringify(r).slice(0, 1500));
await page.screenshot({ path: out });
console.log('shot', Date.now() - t0, 'ms');
await browser.close();
