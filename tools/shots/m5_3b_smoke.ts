// M5.3b 冒烟：峡谷打野（李青，AI 代打）快进到第一次惩戒前后，截 HUD 召唤师技能栏 + 检查原版特效系统是否加载
// 用法：npx tsx tools/shots/m5_3b_smoke.ts [输出目录] [端口=4231]
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
const OUT = process.argv[2] ?? '/tmp/m5/m53b'; const PORT = process.argv[3] ?? '4231'; mkdirSync(OUT, { recursive: true });
const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const log: string[] = [];
p.on('pageerror', e => log.push('pageerror ' + e.message)); p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') log.push(m.type() + ' ' + m.text()); });
await p.goto(`http://127.0.0.1:${PORT}/game.html?map=map11&capture=1&champ=LeeSin&role=jungle&autoplay&autolevel=1&fog=0`, { timeout: 600000 });
await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
const G = (c: string) => p.evaluate(async c => { const G = (window as any).__game; return await eval(c); }, c);
await G('G.ff(100)');
for (let i = 0; i < 60 * 30; i++) { const n = await G(`G.world.jungle.log.filter(e => e.ev === 'smite').length`); if (n) break; await G('G.step(1/30)'); }
for (let i = 0; i < 12; i++) { await G('G.step(1/30)'); }
await p.screenshot({ path: `${OUT}/smoke_smite.png` });
log.push('time ' + await G('G.world.time'));
log.push('smite log ' + JSON.stringify(await G(`G.world.jungle.log.filter(e => e.ev === 'smite')`)));
log.push('svfx log ' + JSON.stringify(await G(`G.svfx.log.slice(-6)`)));
log.push('svfx missing ' + JSON.stringify(await G(`[...G.svfx.missing]`)));
log.push('player summoners ' + JSON.stringify(await G(`G.world.summoners.slots(G.player).map(s => ({ id: s.id, slot: s.slot, ammo: s.ammo, cd: s.cd, re: s.rechargeAt }))`)));
writeFileSync(`${OUT}/smoke_log.txt`, log.join('\n')); console.log(log.join('\n')); await b.close();
