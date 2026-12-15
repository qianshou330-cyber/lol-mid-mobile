// phonefix：普攻检查（浏览器）。让指定英雄对一个木桩普攻，逐帧读 UnitView 的动作（clipName / 动画时间）、木桩血量，并截图。
// 用法：npx tsx tools/shots/phonefix_attack.ts <英雄|all> <dev|mobile|desktop> [map=map12|map11] [基址=http://127.0.0.1:4263] [标签]
// mobile = iPhone 16 横屏 852×393 DPR3 触屏（Chrome 设备模拟，WebKit 不可用）；desktop = 1280×720。只连 127.0.0.1。
import { chromium, devices } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
const ARG = process.argv[2] ?? 'XinZhao'; const MODE = process.argv[3] ?? 'desktop'; const MAPID = process.argv[4] ?? 'map12'; const BASE = process.argv[5] ?? 'http://127.0.0.1:4263'; const TAG = process.argv[6] ?? '';
const OUT = process.env.PF_OUT ?? '/workspace/share/aram3d/gaps/phonefix'; mkdirSync(`${OUT}/shots`, { recursive: true }); mkdirSync(`${OUT}/logs`, { recursive: true });
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const ids = ARG === 'all' ? ['Annie','Ashe','Ezreal','Darius','Malphite','Garen','Yasuo','Lux','Jinx','MasterYi','Teemo','XinZhao','Ahri','Thresh','Vayne','LeeSin','Zed','Katarina','Braum','Morgana','Caitlyn','Sejuani','Amumu','Soraka','Lucian'] : ARG.split(',');
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const rows: any[] = [];
for (const id of ids) {
  const ctxOpts: any = MODE === 'desktop' ? { viewport: { width: 1280, height: 720 } } : { viewport: { width: 852, height: 393 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: devices['iPhone 14'].userAgent };
  const ctx = await b.newContext({ ...ctxOpts, bypassCSP: true }); const p = await ctx.newPage(); const errs: string[] = [];
  await p.route('**/*', r => { const u = new URL(r.request().url()); return (u.protocol === 'data:' || u.protocol === 'blob:' || u.hostname === '127.0.0.1') ? r.continue() : r.abort(); });
  p.on('pageerror', e => errs.push('pageerror: ' + e.message)); p.on('console', m => { if (m.type() === 'error') errs.push('console.error: ' + m.text().slice(0, 200)); });
  const other = id === 'Garen' ? 'Darius' : 'Garen';
  const q = `capture=1&map=${MAPID}&fog=0&seed=1&champ=${id}&blue=${id},Ashe,Annie,Lux,Ezreal&red=${other},Annie,Braum,Lux,Darius${process.env.PF_Q ? '&' + process.env.PF_Q : ''}`;
  await p.goto(`${BASE}/game.html?${q}`, { timeout: 600000 });
  await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
  const G = (s: string) => p.evaluate(async s => { const G = (window as any).__game; void G; return await eval(s); }, s);
  await G('G.idle()');
  // 场景：玩家英雄和木桩（红方第一个）放到中路，其余单位停好并挪远，木桩血量调大
  await G(`(() => { const w=G.world, P=G.player; G.cam.locked=true;
    const mid=(()=>{const a=w.nexus[100],b=w.nexus[200],x=(a.x+b.x)/2,z=(a.z+b.z)/2,i=w.nav.nearestWalkable(x,z);return i>=0?w.nav.center(i):[x,z];})();
    const park=(u,x,z)=>{const i=w.nav.nearestWalkable(x,z);const p=i>=0?w.nav.center(i):[x,z];u.x=u.px=p[0];u.z=u.pz=p[1];w.cmdStop(u);};
    const red=w.units.filter(u=>u.kind==='champion'&&u.team===200);
    for (const u of w.units) if (u.kind==='champion') { u.controlled=true; w.cmdStop(u); }
    for (const u of w.units) if (u.kind==='champion'&&u!==P&&u!==red[0]) park(u, mid[0]+(u.team===100?-1:1)*4000, mid[1]+3000);
    for (const u of w.units) if (u.kind==='minion') { u.x=u.px=-99999; }
    park(P, mid[0]-300, mid[1]); park(red[0], mid[0]-150, mid[1]);
    red[0].maxHp=red[0].hp=200000; red[0].armor=0; P.level=1; G.lookAt(P.x,P.z); window.__T=red[0]; })()`);
  await G('G.idle()'); await G('G.step(1/30)');
  const info = await G(`(() => { const P=G.player,T=window.__T,v=G.viewOf(P); return { id:P.def.id, clips:v.view.clipNames, range:P.range, dist:Math.hypot(P.x-T.x,P.z-T.z), camScale:G.camScale, camDist:G.cam.dist }; })()`);
  await G(`G.world.cmdAttack(G.player, window.__T)`);
  const samples: any[] = []; let shots = 0;
  const nFrames = 150; // 5 秒（逻辑步长 1/30）
  for (let f = 0; f < nFrames; f++) {
    await G('G.step(1/30)');
    const s = await G(`(() => { const P=G.player,T=window.__T,v=G.viewOf(P); return { t:+G.world.time.toFixed(2), state:v.anim.state, action:v.anim.action, clip:v.view.clipName, ct:+v.view.time.toFixed(3), thp:Math.round(T.hp), windup:!!P.windup, tgt:!!P.target }; })()`);
    samples.push(s);
    if ((f === 3 || f === 8 || f === 12 || f === 20 || f === 50) ) { await G('G.idle()'); await p.screenshot({ path: `${OUT}/shots/atk${TAG}_${MODE}_${MAPID}_${id}_f${String(f).padStart(3, '0')}.png` }); shots++; }
  }
  const attackFrames = samples.filter(s => s.action === 'attack').length; const clipSwitches = samples.filter((s, i) => s.action === 'attack' && (i === 0 || samples[i - 1].action !== 'attack' || s.ct < samples[i - 1].ct)).length;
  const hp0 = 200000, hp1 = samples[samples.length - 1].thp; const hits = samples.filter((s, i) => i > 0 && s.thp < samples[i - 1].thp - 5).length; const swing = samples.filter(s => s.action === 'attack').reduce((m, s) => Math.max(m, s.ct), 0);
  rows.push({ id, mode: MODE, map: MAPID, info, attackFrames, attackStarts: clipSwitches, hpDrops: hits, dealt: hp0 - hp1, maxClipTime: swing, errs: errs.slice(0, 3) });
  writeFileSync(`${OUT}/logs/atk${TAG}_${MODE}_${MAPID}_${id}.json`, JSON.stringify({ info, samples }, null, 0));
  console.log(JSON.stringify(rows[rows.length - 1]));
  await ctx.close();
}
writeFileSync(`${OUT}/logs/atk_table${TAG}_${MODE}_${MAPID}_${ARG === 'all' ? 'all' : ARG.replace(/,/g, '+')}.json`, JSON.stringify(rows, null, 1));
await b.close();
