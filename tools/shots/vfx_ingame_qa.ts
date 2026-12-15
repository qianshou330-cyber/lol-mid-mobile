// gap/vfx_ingame QA：连续 20 次触发不泄漏 / 不重复创建；艾希 R 出手误差、命中隐藏弹头、拖尾独立淡出、受击闪白、命中方向；贴地层 polygonOffset。
// 用法：flock /workspace/share/aram3d/chrome.lock npx tsx tools/shots/vfx_ingame_qa.ts [端口=4270] → /tmp/vfx_ingame/qa.json
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';
import { SETUP } from './m5_skill_scene';
const port = process.argv[2] ?? '4270';
const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-precise-memory-info', '--js-flags=--expose-gc'] });
const out: any = {};
const SNAP = '(() => { const gc = window.gc; if (gc) { gc(); gc(); } const m = G.renderer.info.memory; return { wr: G.wrfx ? G.wrfx.stats() : null, geo: m.geometries, tex: m.textures, progs: G.renderer.info.programs?.length ?? -1, heapMB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(2), children: G.wrfx ? G.wrfx.root.children.length : -1 }; })()';
async function page(champ: string, extra = '') {
  const p = await b.newPage({ viewport: { width: 960, height: 540 } });
  await p.routeWebSocket(/.*/, () => {});
  const errs: string[] = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://127.0.0.1:' + port + '/game.html?map=map11&capture=1&champ=' + champ + '&fog=0&seed=5&touch=1' + extra, { timeout: 600000 });
  await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
  const G = (s: string) => p.evaluate(async s => { const G = (window as any).__game; void G; return await eval(s); }, s);
  await G('G.idle()'); await G('G.svfx.ready'); await G('G.cfx && G.cfx.ready'); await G('G.wrfx && G.wrfx.ready');
  return { p, G, errs };
}
const steps = async (G: any, n: number) => { for (let i = 0; i < n; i++) await G('G.step(1/30)'); };
try {
  { // 艾希 R ×20
    const { p, G, errs } = await page('Ashe'); await G(SETUP('Ashe', 800)); await steps(G, 3);
    const it: any[] = []; const ev: any[] = [];
    for (let k = 0; k < 20; k++) {
      await G('G.__home2(); G.__cast("R")'); await steps(G, 40);
      const log = await G('(() => { const l = G.wrfx.log.slice(); G.wrfx.log.length = 0; return l; })()'); ev.push(log);
      it.push(await G(SNAP));
    }
    out.asheR = { it, ev: ev.map(l => l.filter((e: any) => e.kind !== 'asheR:trailFade' && e.kind !== 'hitflash')), hitflash: ev.map(l => l.filter((e: any) => e.kind === 'hitflash')), trailFade: ev[0].filter((e: any) => e.kind === 'asheR:trailFade'), projDirs: await G('null'), decal: await G('G.wrfx.decalAudit()'), errs };
    await p.close();
  }
  { // 拉克丝 W ×20
    const { p, G, errs } = await page('Lux'); await G(SETUP('Lux', 650)); await steps(G, 3);
    const it: any[] = []; const ev: any[] = [];
    for (let k = 0; k < 20; k++) { await G('G.__home2(); G.__cast("W", G.__ally.x, G.__ally.z, null)'); await steps(G, 45); ev.push(await G('(() => { const l = G.wrfx.log.filter(e => e.kind.startsWith("shield") || e.kind.startsWith("luxW")); G.wrfx.log.length = 0; return l; })()')); it.push(await G(SNAP)); }
    await steps(G, 150); ev.push(await G('G.wrfx.log.filter(e => e.kind.startsWith("shield"))')); it.push(await G(SNAP));
    out.shield = { it, ev, decal: await G('G.wrfx.decalAudit()'), errs };
    // 回城 ×20（19 次引导中打断 + 最后 1 次完整到达）
    const it2: any[] = []; const ev2: any[] = [];
    await G('G.__home2()');
    for (let k = 0; k < 20; k++) {
      await p.keyboard.press('b'); await steps(G, k === 19 ? 290 : 36);
      if (k < 19) { await G('G.world.cmdMove(G.player, G.player.x + 60, G.player.z)'); await steps(G, 12); await G('G.__home2()'); }
      ev2.push(await G('(() => { const l = G.wrfx.log.filter(e => e.kind.startsWith("recall")); G.wrfx.log.length = 0; return l; })()')); it2.push(await G(SNAP));
    }
    out.recall = { it: it2, ev: ev2, errs };
    out.cores = await G('(() => ({ live: G.wrfx.stats().live.cores, turrets: G.world.units.filter(u => u.kind === "turret" && u.alive).length }))()');
    await p.close();
  }
  { // 对照：?wrfx=0 下同样 20 次拉克丝 W，看几何体增长是不是原版粒子（cfx）自己的
    const { p, G } = await page('Lux', '&wrfx=0'); await G(SETUP('Lux', 650)); await steps(G, 3);
    const it: any[] = [];
    for (let k = 0; k < 20; k++) { await G('G.__home2(); G.__cast("W", G.__ally.x, G.__ally.z, null)'); await steps(G, 45); it.push(await G(SNAP)); }
    await steps(G, 150); it.push(await G(SNAP));
    out.shieldControlBefore = { it };
    await p.close();
  }
} finally { await b.close(); }
writeFileSync('/tmp/vfx_ingame/qa.json', JSON.stringify(out, null, 1));
console.log('qa done', JSON.stringify({ a: out.asheR?.it?.at(-1), s: out.shield?.it?.at(-1), r: out.recall?.it?.at(-1), c: out.cores }));
