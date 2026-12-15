// phonefix：用真实触摸事件（CDP Input.dispatchTouchEvent）按「普攻」键，检查英雄是否出普攻动作、木桩是否掉血。实时运行（非截图步进）。
// 用法：npx tsx tools/shots/phonefix_touch_atk.ts <英雄,…> [map=map12] [基址=http://127.0.0.1:4263] [标签] ；机型 iPhone 16 横屏 852×393 DPR3（Chrome 设备模拟，真机未核实）
import { chromium, devices } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
const ids = (process.argv[2] ?? 'XinZhao').split(','); const MAPID = process.argv[3] ?? 'map12'; const BASE = process.argv[4] ?? 'http://127.0.0.1:4263'; const TAG = process.argv[5] ?? '';
const OUT = process.env.PF_OUT ?? '/workspace/share/aram3d/gaps/phonefix'; mkdirSync(`${OUT}/shots`, { recursive: true }); mkdirSync(`${OUT}/logs`, { recursive: true });
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const all: any[] = [];
for (const id of ids) {
  const ctx = await b.newContext({ viewport: { width: 852, height: 393 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: devices['iPhone 14'].userAgent, bypassCSP: true });
  const p = await ctx.newPage(); const errs: string[] = [];
  await p.route('**/*', r => { const u = new URL(r.request().url()); return (u.protocol === 'data:' || u.protocol === 'blob:' || u.hostname === '127.0.0.1') ? r.continue() : r.abort(); });
  p.on('pageerror', e => errs.push('pageerror: ' + e.message)); p.on('console', m => { if (m.type() === 'error') errs.push('console.error: ' + m.text().slice(0, 200)); });
  const cdp = await ctx.newCDPSession(p);
  const touch = (type: string, pts: any[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(q => ({ x: q.x, y: q.y, id: q.id, radiusX: 6, radiusY: 6, force: 1 })) } as any);
  const ctr = (sel: string) => p.evaluate(s => { const e = document.querySelector(s) as HTMLElement | null; return e ? [Number(e.dataset.cx), Number(e.dataset.cy), Number(e.dataset.r)] : null; }, sel) as Promise<number[] | null>;
  const other = id === 'Garen' ? 'Darius' : 'Garen';
  await p.goto(`${BASE}/game.html?map=${MAPID}&seed=1&champ=${id}&fog=0&blue=${id},Ashe,Annie,Lux,Ezreal&red=${other},Annie,Braum,Lux,Darius${process.env.PF_Q ? '&' + process.env.PF_Q : ''}`, { timeout: 600000 });
  for (let i = 0; i < 240; i++) { if (await p.evaluate(() => document.body.dataset.phase) === 'game') break; await sleep(1000); }
  await sleep(4000);
  await p.evaluate((d) => { (window as any).__D = d; const G = (window as any).__game, w = G.world, P = G.player; const red = w.units.filter((u: any) => u.kind === 'champion' && u.team === 200);
    for (const u of red.slice(1)) { u.x = u.px = u.x + 6000; } for (const u of w.units) if (u.kind === 'minion') u.x = u.px = -99999;
    const a = w.nexus[100], b = w.nexus[200], mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, ii = w.nav.nearestWalkable(mx, mz), mc = ii >= 0 ? w.nav.center(ii) : [mx, mz]; P.x = P.px = mc[0] - 300; P.z = P.pz = mc[1]; w.cmdStop(P); G.lookAt(P.x, P.z);
    const D = Number((window as any).__D ?? 120); const T = red[0]; T.x = T.px = P.x + D; T.z = T.pz = P.z; T.maxHp = T.hp = 200000; T.armor = 0; T.controlled = true; w.cmdStop(T);
    for (const u of w.units) if (u.kind === 'champion' && u !== P) { u.controlled = true; w.cmdStop(u); } (window as any).__T = T; }, Number(process.env.PF_DIST ?? 120));
  await sleep(500);
  const ab = await ctr('.tc-atk'); const tc = await p.evaluate(() => !!document.getElementById('tc-root'));
  const samples: any[] = []; const sample = () => p.evaluate(() => { const G = (window as any).__game, P = G.player, T = (window as any).__T, v = G.viewOf(P); return { wall: Math.round(performance.now()), t: +G.world.time.toFixed(2), action: v.anim.action, clip: v.view.clipName, ct: +v.view.time.toFixed(3), px: Math.round(P.x), tx: Math.round(T.x), thp: Math.round(T.hp), tgt: P.target ? P.target.id : null, note: document.querySelector('.tc-note')?.textContent ?? null }; });
  const s0 = await sample();
  await touch('touchStart', [{ x: ab![0], y: ab![1], id: 3 }]);
  for (let i = 0; i < 40; i++) { await sleep(100); samples.push(await sample()); if (i === 6) await p.screenshot({ path: `${OUT}/shots/touchatk${TAG}_${MAPID}_${id}.png` }); }
  await touch('touchEnd', []);
  const last = samples[samples.length - 1]; const anims = samples.filter((s, i) => s.action === 'attack' && (i === 0 || samples[i - 1].action !== 'attack' || s.ct < samples[i - 1].ct)).length; const hits = new Set(samples.map(s => s.thp)).size - 1;
  const r = { id, touchLayer: tc, attackBtn: ab, hp0: s0.thp, hp1: last.thp, dealt: s0.thp - last.thp, attackAnimStarts: anims, hpSteps: hits, closedTo: Math.abs(last.tx - last.px), errs: errs.slice(0, 4) }; all.push(r); console.log(JSON.stringify(r));
  writeFileSync(`${OUT}/logs/touchatk${TAG}_${MAPID}_${id}.json`, JSON.stringify({ r, samples }));
  await ctx.close();
}
await b.close();
