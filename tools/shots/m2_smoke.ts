import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('[console]', m.type(), m.text().slice(0, 300)); });
const url = process.argv[2] ?? 'http://127.0.0.1:4230/game.html?capture=1';
await page.goto(url);
await page.waitForFunction(() => (window as any).__game, null, { timeout: 120000 });
await page.evaluate(() => (window as any).__game.ready);
const G = (c: string) => page.evaluate(async (c) => { const G = (window as any).__game; const r = await eval(c); return r; }, c);
console.log('phase', await G('G.state.phase'), await G('G.missing'));
await G('G.idle()'); await G('G.step(0.016)'); await page.screenshot({ path: '/tmp/m2/s0.png' });
if (await G('G.state.phase') === 'select') { await G('G.pick("Ezreal")'); }
await G('G.idle()'); for (let i = 0; i < 3; i++) await G('G.step(0.033)');
await page.screenshot({ path: '/tmp/m2/s1.png' });
console.log(await G('G.info()'), await G('G.vfxMissing()'), await G('G.bars()'));
await G('G.ff(75)'); for (let i = 0; i < 10; i++) await G('G.step(0.033)'); await G('G.idle()'); await G('G.step(0.033)');
await page.screenshot({ path: '/tmp/m2/s2.png' }); console.log(await G('G.info()'));
await browser.close();
