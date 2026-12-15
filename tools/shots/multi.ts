// 快速核对：多英雄多动作拼图
import { createRequire } from "node:module"; const require = createRequire(import.meta.url);
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto('http://127.0.0.1:4230/?capture=1');
await page.waitForFunction(() => (window as any).__viewer);
await page.evaluate(() => (window as any).__viewer.ready);
const jobs: string[] = JSON.parse(require("node:fs").readFileSync(process.argv[2], "utf8")); const files: string[] = [];
for (const [i, js] of jobs.entries()) {
  await page.evaluate(async (code) => { const V = (window as any).__viewer; await eval(code); await V.idle(); V.step(0); }, js);
  const f = `/tmp/multi_${i}.png`; await page.screenshot({ path: f, clip: { x: 0, y: 0, width: 1600, height: 900 } }); files.push(f);
}
await browser.close();
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...files.flatMap(f => ['-i', f]), '-filter_complex', `${files.map((_, i) => `[${i}:v]scale=800:450[v${i}]`).join(';')};${files.map((_, i) => `[v${i}]`).join('')}xstack=inputs=${files.length}:layout=${files.map((_, i) => `${(i % 2) * 800}_${Math.floor(i / 2) * 450}`).join('|')}`, '/tmp/multi.png']);
