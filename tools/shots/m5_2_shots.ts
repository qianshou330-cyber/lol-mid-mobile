// M5.2 峡谷对局截图：无头 Chrome（SwiftShader）打开 /game.html?map=map11，玩家也交给 AI（?autoplay），快进到对线期，按三路拍对线。
// 用法: npx tsx tools/shots/m5_2_shots.ts [输出目录] [端口=4231] [快进秒=100] [前缀=lane]
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/M5/M5.2'; const PORT = process.argv[3] ?? '4231'; const FF = Number(process.argv[4] ?? 100); const PRE = process.argv[5] ?? 'lane';
const W = 1600, H = 900; mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const log: string[] = [];
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', e => { log.push('pageerror ' + e.message); console.log('[pageerror]', e.message); });
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') { log.push(m.type() + ' ' + m.text()); console.log('[console]', m.text().slice(0, 200)); } });
await page.goto(`http://127.0.0.1:${PORT}/game.html?map=map11&capture=1&champ=Ezreal&role=bot&autoplay&fog=0`);
await page.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await page.evaluate(() => (window as any).__game.ready);
const G = (p: Page, code: string) => p.evaluate(async c => { const G = (window as any).__game; return await eval(c); }, code);
async function frames(n: number, dt = 1 / 30) { for (let i = 0; i < n; i++) await G(page, `G.step(${dt})`); await G(page, 'G.idle()'); await G(page, 'G.step(0.001)'); }
async function shot(name: string) { await G(page, 'G.idle()'); await G(page, 'G.step(0.001)'); await page.screenshot({ path: join(OUT, name) }); console.log('shot', name); }
await frames(2);
await G(page, `G.ff(${FF})`); await frames(20);
const info: Record<string, unknown> = { missing: await G(page, 'G.missing') };
// 每条路：取该路双方小兵的交战中心
for (const lane of ['top', 'mid', 'bot']) {
  // 交战点：该路离敌方小兵最近的一对双方小兵的中点（没有就取该路英雄中心）
  const c = await G(page, `(() => { const w = G.world; const L = '${lane}'; const ms = w.units.filter(u => u.alive && u.kind === 'minion' && u.laneName === L);
    let best = null, bd = 1e9; for (const a of ms) if (a.team === 100) for (const b of ms) if (b.team === 200) { const d = Math.hypot(a.x - b.x, a.z - b.z); if (d < bd) { bd = d; best = [(a.x + b.x) / 2, (a.z + b.z) / 2]; } }
    if (!best) { const cs = w.champions().filter(u => u.alive && u.ai.lane === L); if (!cs.length) return null; best = [cs.reduce((s, u) => s + u.x, 0) / cs.length, cs.reduce((s, u) => s + u.z, 0) / cs.length]; }
    G.cam.locked = false; G.lookAt(best[0], best[1]); return [Math.round(best[0]), Math.round(best[1]), ms.length]; })()`);
  info[lane] = c; await frames(6); await shot(`${PRE}_${lane}.png`);
}
info.state = await G(page, `(() => { const w = G.world; return { time: w.time, minions: w.units.filter(u => u.kind === 'minion' && u.alive).length, champs: w.champions().map(c => [c.def.id, c.team, c.ai.role, c.ai.lane, Math.round(c.x), Math.round(c.z), c.level, c.cs]) }; })()`);
writeFileSync(join(OUT, `${PRE}_log.json`), JSON.stringify({ info, log }, null, 1));
await browser.close();
