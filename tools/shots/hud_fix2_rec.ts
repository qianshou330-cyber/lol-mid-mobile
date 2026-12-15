// T-31 hud_fix2：推荐栏在不同金币下的结果（峡谷 Ahri，已有多兰之戒，出装第一件是卢登的回声 6655）。
// 用法：npx tsx tools/shots/hud_fix2_rec.ts <基址> [标签=after] [输出目录]
import { chromium, devices } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
const BASE = process.argv[2] ?? 'http://127.0.0.1:4267';
const TAG = process.argv[3] ?? 'after';
const OUT = process.argv[4] ?? '/workspace/share/aram3d/gaps/hud_fix2';
mkdirSync(`${OUT}/shots`, { recursive: true }); mkdirSync(`${OUT}/logs`, { recursive: true });
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext({ viewport: { width: 852, height: 393 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices['iPhone 14'].userAgent, bypassCSP: true });
await ctx.addInitScript('globalThis.__name = (f) => f;');
const p = await ctx.newPage();
const cdp = await ctx.newCDPSession(p);
await cdp.send('Emulation.setDeviceMetricsOverride', { width: 852, height: 393, deviceScaleFactor: 2, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } } as any);
await cdp.send('Emulation.setSafeAreaInsetsOverride' as any, { insets: { top: 0, right: 62, bottom: 21, left: 62 } } as any);
await p.goto(`${BASE}/game.html?map=map11&seed=1&champ=Ahri&fog=0&sum=default`, { timeout: 600000 });
for (let i = 0; i < 240; i++) { if (await p.evaluate(() => document.body.dataset.phase) === 'game') break; await sleep(1000); }
await sleep(2500);
await p.evaluate(() => {
  const G = (window as any).__game, w = G.world, P = G.player;
  P.manualLevel = true; P.items = ['1056']; P.gold = 100;
  for (const u of w.units) if (u.kind === 'champion' && u !== P) { u.controlled = true; w.cmdStop(u); }
});
await sleep(800);
const GOLDS = [0, 100, 500, 1000, 2350, 3000];
const rows: any[] = [];
for (const g of GOLDS) {
  await p.evaluate(gold => { (window as any).__game.player.gold = gold; }, g);
  await sleep(700);
  const r = await p.evaluate(() => {
    const P = (window as any).__game.player;
    const qb = document.querySelector('.mh-qb') as HTMLElement | null;
    const qbn = document.querySelector('.mh-qbn') as HTMLElement | null;
    return {
      gold: P.gold, items: [...P.items],
      id: qb?.dataset.item ?? '',
      price: (qb?.querySelector('.v') as HTMLElement | null)?.textContent ?? '',
      name: (qbn?.querySelector('b') as HTMLElement | null)?.textContent ?? '',
      stat: (qbn?.querySelector('i') as HTMLElement | null)?.textContent ?? '',
      no: qb?.classList.contains('no') ?? false,
    };
  });
  rows.push(r);
  console.log(`gold=${g} → ${r.id} ${r.name} ${r.price} ${r.no ? '(买不起)' : '(买得起)'}`);
  if (g === 100) await p.screenshot({ path: `${OUT}/shots/${TAG}_rec_gold100_map11_852x393.png` });
}
writeFileSync(`${OUT}/logs/rec_table_${TAG}.json`, JSON.stringify({ tag: TAG, champ: 'Ahri', owned: ['1056'], rows }, null, 1));
console.log('wrote', `${OUT}/logs/rec_table_${TAG}.json`);
await b.close();
