// 桌面性能：画质面板截图 + 自动选档 / 手动切档 / localStorage 检查（生产构建，无调试入口）
import { chromium } from 'playwright-core';
const PORT = Number(process.env.SITE_PORT ?? 4269); const OUT = process.argv[2] ?? '/tmp';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const logs: string[] = []; p.on('console', m => logs.push(m.type() + ': ' + m.text())); p.on('pageerror', e => logs.push('pageerror: ' + e.message));
await p.goto(`http://127.0.0.1:${PORT}/?champ=Ahri&autoplay&fps`);
for (let i = 0; i < 120; i++) { await p.waitForTimeout(2000); if ((await p.evaluate(() => document.body.dataset.phase)) === 'game') break; }
await p.waitForTimeout(12000);
const ov = async () => p.evaluate(() => [...document.querySelectorAll('div')].map(d => d.textContent ?? '').find(t => t.includes('draw calls')) ?? '');
console.log('自动档 overlay:', JSON.stringify(await ov()));
await p.mouse.click(1136, 23); await p.waitForTimeout(1500); await p.screenshot({ path: `${OUT}/panel_auto.png` });
await p.mouse.click(1280 - 312 + 16 + 68 + 30, 44 + 44 + 15); await p.waitForTimeout(2500); // 点「高」
await p.screenshot({ path: `${OUT}/panel_high.png` });
console.log('选高后 overlay:', JSON.stringify(await ov()), 'localStorage:', await p.evaluate(() => JSON.stringify({ q: localStorage.getItem('aram3d.quality'), auto: localStorage.getItem('aram3d.quality.auto'), fps: localStorage.getItem('aram3d.showFps') })));
console.log('logs', logs.filter(l => !l.startsWith('log')).slice(0, 20));
await b.close();
