// M5.3 野区截图：无头 Chrome 打开 /game.html?map=map11，快进到 FF 秒，把镜头对准每个已刷新的营地拍一张。
// 用法: npx tsx tools/shots/m5_3_shots.ts [输出目录] [端口=4231] [快进秒=93] [营地正则=.] [前缀=camp] [镜头距离=1500] [额外帧=40]
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/M5/M5.3/shots'; const PORT = process.argv[3] ?? '4231'; const FF = Number(process.argv[4] ?? 93);
const RX = process.argv[5] ?? '.'; const PRE = process.argv[6] ?? 'camp'; const DIST = Number(process.argv[7] ?? 1500); const EXTRA = Number(process.argv[8] ?? 40);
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
await G(page, `G.ff(${FF})`); await frames(EXTRA);
const camps: { id: string; kind: string; x: number; z: number; units: string[] }[] = await G(page, `G.world.jungle.camps.filter(c => c.up && new RegExp(${JSON.stringify(RX)}).test(c.def.id)).map(c => { const us = c.units.filter(u => u.alive); const x = us.length ? us.reduce((s, u) => s + u.x, 0) / us.length : c.def.position[0], z = us.length ? us.reduce((s, u) => s + u.z, 0) / us.length : c.def.position[1]; return { id: c.def.id, kind: c.def.kind, x, z, units: us.map(u => u.sub + ':' + Math.round(u.hp) + '/' + Math.round(u.maxHp)) }; })`);
const info: Record<string, unknown> = { time: await G(page, 'G.world.time'), missing: await G(page, 'G.missing'), camps };
for (const c of camps) {
  const d = c.kind === 'baron' || c.kind === 'dragon' ? DIST * 1.3 : DIST;
  await G(page, `(G.cam.locked = false, G.cam.dist = ${d}${process.env.PITCH ? `, G.cam.pitch = ${process.env.PITCH}` : ""}, G.lookAt(${c.x}, ${c.z}))`); await frames(3);
  await shot(`${PRE}_${c.id.replace(/[^A-Za-z0-9]+/g, '_')}.png`);
}
writeFileSync(join(OUT, `${PRE}_log.json`), JSON.stringify({ info, log }, null, 1));
await browser.close();
