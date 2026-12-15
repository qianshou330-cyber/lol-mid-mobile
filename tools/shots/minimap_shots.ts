// 小地图改前/改后截图：同一种子、同一时刻（快进到固定游戏时间），拍整屏 + 裁右下角小地图。
// 用法：npx tsx tools/shots/minimap_shots.ts <标签 before|after> [端口=4230]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
const TAG = process.argv[2] ?? 'after'; const PORT = process.argv[3] ?? '4230';
const OUT = '/workspace/share/aram3d/M5/minimap/raw'; mkdirSync(OUT, { recursive: true });
const CASES = [
  { id: 'rift', q: 'map=map11&champ=Ezreal&role=bot', t: 200 },
  { id: 'aram', q: 'champ=Jinx', t: 150 },
  // 只拍改后：野怪刷新状态（82 s 小营地 8 s 后刷新 = 黄沙漏 + 秒数；305 s 元素龙已刷新 = 元素图标）
  ...(TAG === 'after' ? [{ id: 'rift_spawnsoon', q: 'map=map11&champ=Ezreal&role=bot', t: 82 }, { id: 'rift_dragon', q: 'map=map11&champ=Ezreal&role=bot', t: 305 }] : []),
];
const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const c of CASES) {
  const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
  await p.routeWebSocket(/.*/, () => {});
  p.on('pageerror', e => console.log('[pageerror]', e.message));
  p.on('console', m => { if (m.type() === 'error') console.log('[console]', m.text().slice(0, 200)); });
  await p.goto(`http://127.0.0.1:${PORT}/game.html?${c.q}&capture=1&autoplay&fog=0&seed=5`, { timeout: 600000 });
  await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
  const G = (s: string) => p.evaluate(async s => { const G = (window as any).__game; return await eval(s); }, s);
  await G('G.idle()');
  await G(`G.ff(${c.t} - G.world.time)`);
  for (let i = 0; i < 20; i++) await G('G.step(1/30)');
  await G('G.idle()');
  await p.screenshot({ path: `${OUT}/${c.id}_${TAG}_full.png` });
  const r = { x: 1600 - 380, y: 900 - 380, width: 380, height: 380 };
  await p.screenshot({ path: `${OUT}/${c.id}_${TAG}_minimap.png`, clip: r });
  console.log(c.id, TAG, 'time', await G('G.world.time.toFixed(2)'), 'champs', await G(`G.world.units.filter(u => u.kind === 'champion').map(u => u.name + '@' + Math.round(u.x) + ',' + Math.round(u.z)).join(' ')`));
  await p.close();
}
await b.close();
