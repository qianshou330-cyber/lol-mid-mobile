// M5.3 大小龙 / 先锋 / 男爵 / 虚空幼虫截图：开局 15 秒（英雄还没进野区）把史诗营地按原版位置强制刷出来（只为展示，调试接口），每种拍一张。
// 用法: npx tsx tools/shots/m5_3_epic_shots.ts [输出目录] [端口=4231] [类型列表=fire,water,earth,air,hextech,chemtech,elder,herald,baron,horde]
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/M5/M5.3/shots'; const PORT = process.argv[3] ?? '4231';
const LIST = (process.argv[4] ?? 'fire,water,earth,air,hextech,chemtech,elder,herald,baron,horde').split(',');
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
await frames(2); await G(page, 'G.ff(15)'); await frames(5);
// 清掉营地现有单位（不结算奖励），并让它下一帧按原版位置刷新
const clear = `(c => { for (const u of c.units) if (u.alive) { u.alive = false; u.deadAt = G.world.time; G.world.events.push({ t: 'death', u }); } c.up = false; c.gone = false; c.nextAt = G.world.time; })`;
const info: Record<string, unknown> = {};
for (const ty of LIST) {
  const kind = ['herald', 'baron', 'horde'].includes(ty) ? ty : 'dragon';
  const r = await G(page, `(() => { const J = G.world.jungle; for (const c of J.camps) if (['dragon', 'herald', 'baron', 'horde'].includes(c.def.kind)) ${clear}(c), c.nextAt = 1e9;
    const c = J.camps.find(c => c.def.kind === '${kind}'); if ('${kind}' === 'dragon') { J.dragonSeq = ['${ty === 'elder' ? 'fire' : ty}', '${ty === 'elder' ? 'fire' : ty}', '${ty === 'elder' ? 'fire' : ty}']; J.elderPhase = ${ty === 'elder'}; }
    c.nextAt = G.world.time; return { id: c.def.id, pos: c.def.position }; })()`);
  await frames(2);
  const u = await G(page, `(() => { const c = G.world.jungle.camps.find(c => c.def.kind === '${kind}'); const us = c.units.filter(u => u.alive); const x = us.reduce((s, u) => s + u.x, 0) / us.length, z = us.reduce((s, u) => s + u.z, 0) / us.length;
    G.cam.locked = false; G.cam.dist = ${kind === 'horde' ? 1300 : kind === 'baron' ? 2000 : 1800}; G.lookAt(x, z); return us.map(u => [u.sub, u.name, Math.round(u.hp), Math.round(u.ad), u.level]); })()`);
  info[ty] = { camp: r, units: u };
  await frames(150); // 出生动作（原版 SpawnDurationSecs 6.5，这里拍 5 秒后）
  await shot(`epic_${ty}.png`);
}
writeFileSync(join(OUT, 'epic_log.json'), JSON.stringify({ info, missing: await G(page, 'G.missing'), log }, null, 1));
await browser.close();
