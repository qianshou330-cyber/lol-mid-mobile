// phonefix：手机视角前后对比 + 拾取 / 视野框读数。iPhone 16 横屏 852×393 DPR3 触屏（Chrome 设备模拟，真机未核实）。
// 用法：npx tsx tools/shots/phonefix_cam.ts <标签 before|after> [map=map12|map11] [基址=http://127.0.0.1:4263]
//   before = ?camscale=1（和改动前手机端相同：dist 2300）；after = 默认（手机 dist 1150）。
import { chromium, devices } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
const TAG = process.argv[2] ?? 'after'; const MAPID = process.argv[3] ?? 'map12'; const BASE = process.argv[4] ?? 'http://127.0.0.1:4263';
const OUT = process.env.PF_OUT ?? '/workspace/share/aram3d/gaps/phonefix'; mkdirSync(`${OUT}/shots`, { recursive: true }); mkdirSync(`${OUT}/logs`, { recursive: true });
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const DESK = process.env.PF_DESKTOP === '1'; // 桌面 1280×720：只拍 desktop_<标签>_*.png，给 m3_pixdiff.py 对比 master 与 phonefix（桌面必须逐像素不变）
const ctx = await b.newContext(DESK ? { viewport: { width: 1280, height: 720 }, bypassCSP: true } : { viewport: { width: 852, height: 393 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: devices['iPhone 14'].userAgent, bypassCSP: true });
await ctx.addInitScript('globalThis.__name = (f) => f; { let s = 12345; Math.random = () => ((s = (s * 16807) % 2147483647) / 2147483647); }');
const p = await ctx.newPage(); const errs: string[] = [];
await p.route('**/*', r => { const u = new URL(r.request().url()); return (u.protocol === 'data:' || u.protocol === 'blob:' || u.hostname === '127.0.0.1') ? r.continue() : r.abort(); });
p.on('pageerror', e => errs.push('pageerror: ' + e.message));
const q = `capture=1&map=${MAPID}&seed=1&champ=Garen&blue=Garen,Ashe,Annie,Lux,Darius&red=XinZhao,Zed,Braum,Ahri,Vayne${TAG === 'before' ? '&camscale=1' : ''}${DESK && TAG === 'pf' ? '&camscale=0.5' : ''}`; // 桌面带 camscale 也应被忽略（桌面永远 2300）
await p.goto(`${BASE}/game.html?${q}`, { timeout: 600000 });
await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
const G = (s: string) => p.evaluate(async s => { const G = (window as any).__game; void G; return await eval(s); }, s);
const settle = async (n = 6) => { for (let i = 0; i < n; i++) { await G('G.idle()'); await G('G.step(1/30)'); await sleep(150); } };
await settle(); const res: any = { tag: TAG, map: MAPID, camScale: await G('G.camScale'), camDist: await G('G.cam.dist'), errs };
await p.screenshot({ path: DESK ? `${OUT}/desktop_${TAG}_1_spawn.png` : `${OUT}/shots/cam_${TAG}_${MAPID}_1_spawn.png` });
// 场景 2：5v5 凑在中路（红方第一个离玩家 300 远），关迷雾，镜头跟随玩家
await G(`(() => { G.fog(false); const w=G.world, P=G.player;
  const mid=(()=>{const a=w.nexus[100],b=w.nexus[200],x=(a.x+b.x)/2,z=(a.z+b.z)/2,i=w.nav.nearestWalkable(x,z);return i>=0?w.nav.center(i):[x,z];})();
  const park=(u,x,z)=>{const i=w.nav.nearestWalkable(x,z);const p=i>=0?w.nav.center(i):[x,z];u.x=u.px=p[0];u.z=u.pz=p[1];w.cmdStop(u);};
  const bl=w.units.filter(u=>u.kind==='champion'&&u.team===100), rd=w.units.filter(u=>u.kind==='champion'&&u.team===200);
  for (const u of w.units) if (u.kind==='champion') { u.controlled=true; w.cmdStop(u); }
  const off=[[0,0],[-200,-250],[-250,200],[-420,0],[-150,420]]; bl.forEach((u,i)=>park(u,mid[0]+off[i][0],mid[1]+off[i][1]));
  const roff=[[300,0],[500,-250],[450,220],[700,60],[380,420]]; rd.forEach((u,i)=>park(u,mid[0]+roff[i][0],mid[1]+roff[i][1]));
  G.cam.locked=true; G.lookAt(P.x,P.z); })()`);
await settle(10);
await p.screenshot({ path: DESK ? `${OUT}/desktop_${TAG}_2_fight.png` : `${OUT}/shots/cam_${TAG}_${MAPID}_2_fight.png` });
// 拾取：把若干地面点投到屏幕再用 groundPick 拾回，误差（游戏单位）；单位：投到屏幕再 unitAtScreen
if (!DESK) res.pick = await G(`(() => { const P=G.player, rows=[]; const pts=[[0,0],[300,0],[-300,0],[0,300],[0,-300],[500,300],[-500,-300]];
  for (const [dx,dz] of pts) { const x=P.x+dx,z=P.z+dz, s=G.worldToScreen(x,z,0), g=G.groundPick(s.x,s.y); const inView=s.x>0&&s.x<innerWidth&&s.y>0&&s.y<innerHeight; rows.push({dx,dz,screen:[Math.round(s.x),Math.round(s.y)],inView,err:+Math.hypot(g[0]-x,g[1]-z).toFixed(2)}); }
  const units=[]; for (const u of G.world.units) if (u.kind==='champion'&&u.alive) { const v=G.viewOf(u); const s=G.worldToScreen(u.x,u.z,v.barY*0.45); const inView=s.x>0&&s.x<innerWidth&&s.y>0&&s.y<innerHeight; const hit=G.unitAtScreen(s.x,s.y,false); units.push({id:u.def.id,team:u.team,inView,screen:[Math.round(s.x),Math.round(s.y)],picked:hit?hit.def?.id??hit.kind:null,ok:hit===u}); }
  return { ground: rows, units }; })()`);
if (!DESK) { res.footprint = await G('G.footprint()'); res.nearFar = await G('(() => { const c = G.cam; return { target: [c.target.x, c.target.y, c.target.z].map(Math.round), pitchDeg: +(c.pitch * 180 / Math.PI).toFixed(1) }; })()'); }
await G('G.fog(true)'); await settle(8); await p.screenshot({ path: DESK ? `${OUT}/desktop_${TAG}_3_fog.png` : `${OUT}/shots/cam_${TAG}_${MAPID}_3_fog.png` });
writeFileSync(`${OUT}/logs/${DESK ? 'desktop' : 'cam'}_${TAG}_${MAPID}.json`, JSON.stringify(res, null, 1)); console.log(JSON.stringify(res).slice(0, 1500));
await b.close();
