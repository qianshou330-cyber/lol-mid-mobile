// phonefix：赵信近战连续普攻录像（iPhone 16 横屏 852×393 DPR2 触屏模拟，逐帧步进截图 → ffmpeg）。木桩 = 红方 Garen（血量压到 2500，血条能看到连续掉）。
// 前 4.5 秒基础攻速；之后把赵信攻速 ×2（直接写 u.as，只用于演示「攻速生效」，动画速度 = max(1, as/baseAs)，伤害间隔随 as 缩短）。
// 用法：npx tsx tools/shots/phonefix_video.ts <标签 before|after> [基址] ；before 指向 master 服务器（4264）、after 指向 phonefix（4263）
import { chromium, devices } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const TAG = process.argv[2] ?? 'after'; const BASE = process.argv[3] ?? (TAG === 'before' ? 'http://127.0.0.1:4264' : 'http://127.0.0.1:4263');
const CH = process.env.PF_CH ?? 'XinZhao'; const OUT = process.env.PF_OUT ?? '/workspace/share/aram3d/gaps/phonefix'; mkdirSync(`${OUT}/video`, { recursive: true }); const TMP = `/tmp/pf_video_${TAG}_${CH}`; rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext({ viewport: { width: 852, height: 393 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices['iPhone 14'].userAgent, bypassCSP: true });
await ctx.addInitScript('globalThis.__name = (f) => f; { let s = 12345; Math.random = () => ((s = (s * 16807) % 2147483647) / 2147483647); }');
const p = await ctx.newPage(); const errs: string[] = [];
await p.route('**/*', r => { const u = new URL(r.request().url()); return (u.protocol === 'data:' || u.protocol === 'blob:' || u.hostname === '127.0.0.1') ? r.continue() : r.abort(); });
p.on('pageerror', e => errs.push(e.message));
await p.goto(`${BASE}/game.html?capture=1&map=map12&fog=0&seed=1&touch=1&champ=${CH}&blue=${CH},Ashe,Annie,Lux,Ezreal&red=Garen,Annie,Braum,Lux,Darius`, { timeout: 600000 });
await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
const G = (s: string) => p.evaluate(async s => { const G = (window as any).__game; void G; return await eval(s); }, s);
await G('G.idle()');
await G(`(() => { const w=G.world, P=G.player; const mid=(()=>{const a=w.nexus[100],b=w.nexus[200],x=(a.x+b.x)/2,z=(a.z+b.z)/2,i=w.nav.nearestWalkable(x,z);return i>=0?w.nav.center(i):[x,z];})();
  const park=(u,x,z)=>{const i=w.nav.nearestWalkable(x,z);const p=i>=0?w.nav.center(i):[x,z];u.x=u.px=p[0];u.z=u.pz=p[1];w.cmdStop(u);};
  const red=w.units.filter(u=>u.kind==='champion'&&u.team===200);
  for (const u of w.units) if (u.kind==='champion') { u.controlled=true; w.cmdStop(u); }
  for (const u of w.units) if (u.kind==='champion'&&u!==P&&u!==red[0]) park(u, mid[0]+(u.team===100?-1:1)*4000, mid[1]+3000);
  for (const u of w.units) if (u.kind==='minion') u.x=u.px=-99999;
  park(P, mid[0]-300, mid[1]); park(red[0], mid[0]-130, mid[1]); red[0].maxHp=red[0].hp=2500; red[0].armor=0; red[0].hpRegen=0; G.cam.locked=true; G.lookAt(P.x-60,P.z); window.__T=red[0]; w.cmdAttack(P, red[0]); })()`);
const log: any[] = []; const N = 30 * 9;
for (let f = 0; f < N; f++) {
  if (f === 135) await G('(() => { const P=G.player; P.as=P.baseAs*2; })()');
  await G('G.step(1/30)'); if (f % 10 === 0) await G('G.idle()');
  await p.screenshot({ path: `${TMP}/${String(f).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 88 });
  log.push(await G(`(() => { const P=G.player,T=window.__T,v=G.viewOf?G.viewOf(P):null; return { f:${f}, t:+G.world.time.toFixed(2), action:v?v.anim.action:null, ct:v?+v.view.time.toFixed(3):0, thp:Math.round(T.hp), as:+P.attackSpeed.toFixed(3) }; })()`));
}
const ass = `${TMP}.ass`; const cap = TAG === 'before' ? '改动前（master）：赵信普攻动画只有 0.27 秒，比出手时间还短' : '改动后：赵信普攻 = 出招 + 收招，连续普攻；4.5 秒后攻速 ×2';
writeFileSync(ass, `[Script Info]\nScriptType: v4.00+\nPlayResX: 852\nPlayResY: 393\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: D,Noto Sans CJK SC,20,&H00FFFFFF,&H00000000,&H80000000,1,1,2,0,8,10,10,12,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.00,0:00:09.00,D,,0,0,0,,${cap}\n`);
const out = `${OUT}/video/${CH}_attack_${TAG}.mp4`;
try { execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${TMP}/%05d.jpg`, '-vf', `ass=${ass}`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '22', out]); } catch (e) { execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${TMP}/%05d.jpg`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '22', out]); }
writeFileSync(`${OUT}/logs/video_${CH}_${TAG}.json`, JSON.stringify({ errs, log }));
const starts = log.filter((s, i) => s.action === 'attack' && (i === 0 || log[i - 1].action !== 'attack' || s.ct < log[i - 1].ct)).length;
const hp = log.map(s => s.thp); const hits1 = hp.filter((v, i) => i > 0 && v < hp[i - 1] - 5 && i < 135).length, hits2 = hp.filter((v, i) => i >= 135 && v < hp[i - 1] - 5).length;
console.log(JSON.stringify({ out, errs, attackAnimStarts: starts, hitsFirst4_5s: hits1, hitsLast4_5s: hits2, hp0: hp[0], hpEnd: hp[hp.length - 1] }));
await b.close();
