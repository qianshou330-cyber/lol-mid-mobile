// M5.5 第 3 批：峡谷电脑回城录屏。两种模式（同一套页面参数，模拟是确定的）：
//   SCOUT=1 [MIN=12]      ：快进整局，列出所有电脑回城（开始时间 / 谁 / 原因 / 到达 / 到达后买了什么）→ /tmp/m55b3/scout.json
//   LIVE=1 [N=3] [TAIL=5]：同一页里一边快进一边等「还没录过的电脑开始回城」，一开始就接着逐帧录（镜头跟着它）到 到达 + TAIL；中途被打断 / 自己取消的那段丢掉重等。
//                         每段单独混声（原版回城音）+ 事件日志 → /tmp/m55b3/take<k>.mp4 / .json（模拟在不同页面里不能按秒数复现，所以不能先侦察再定点录）
// 玩家 = 蓝方拉克丝，放在泉水角落不动；其余 9 个全是电脑（原样跑，不钉住）。fog=0（看得见全图）。
// 用法：npx tsx tools/shots/m55_b3_recall.ts [端口=4231]
import { chromium } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { audioT, muxAudio } from './audioMux';
const PORT = process.argv[2] ?? '4231';
const TMP = process.env.OUTDIR ?? '/tmp/m55b3'; const VW = Number(process.env.VW ?? 1280), VH = Number(process.env.VH ?? 720); const FOG = process.env.FOG === '1'; const TEAM = process.env.TEAM ? Number(process.env.TEAM) : 0;
mkdirSync(TMP, { recursive: true });
const URL = `http://127.0.0.1:${PORT}/game.html?map=map11&capture=1&champ=Lux${FOG ? '' : '&fog=0'}&seed=5&blue=Garen,Ahri,Lux,Jinx,Thresh&red=Darius,Annie,Ashe,Caitlyn,Braum`;
const SETUP = `(() => {
  const W = G.world; const P = G.player; const n = W.nexus[P.team];
  P.x = P.px = n.x - 300; P.z = P.pz = n.z; P.path = []; P.dest = null; P.target = null;
  globalThis.__rl = []; const st = W.step.bind(W); const nm = u => (u.team === 100 ? '蓝' : '红') + u.def.dd.title;
  const items = u => u.items.map(id => (W.shop.find(i => i.id === id) || { name: id }).name);
  W.step = (dt, th) => { const before = new Map(W.champions().map(u => [u, { n: u.items.length, g: u.gold, hp: u.hp / u.maxHp, mp: u.maxMp ? u.mp / u.maxMp : -1 }]));
    st(dt, th);
    for (const e of W.events) if (e.t === 'recall' && e.u !== P) { const b = before.get(e.u) || {}; globalThis.__rl.push({ t: +W.time.toFixed(3), ev: e.ev, reason: e.reason, who: nm(e.u), team: e.u.team, id: e.u.def.id, role: e.u.ai.role, why: e.u.ai.rc && e.u.ai.rc.why, gold: Math.round(b.g || 0), hp: +(b.hp || 0).toFixed(2), mp: +(b.mp || 0).toFixed(2), items: items(e.u), x: Math.round(e.x), z: Math.round(e.z) }); }
    for (const u of W.champions()) { const b = before.get(u); if (b && u.items.length > b.n && W.canShop(u) && u !== P) globalThis.__rl.push({ t: +W.time.toFixed(3), ev: 'buy', who: nm(u), team: u.team, id: u.def.id, gold: Math.round(b.g), spent: Math.round(b.g - u.gold), items: items(u), last: items(u).slice(b.n) }); } };
  return { player: [P.x, P.z] };
})()`;
const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: VW, height: VH } });
await p.routeWebSocket(/.*/, () => {});
const errs: string[] = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
await p.goto(URL, { timeout: 600000 });
await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
const G = (s: string) => p.evaluate(async s => { const G = (window as any).__game; return await eval(s); }, s);
await G('G.idle()'); await G('G.svfx.ready'); await G('G.svfx.preload()'); await G('G.rfx && G.rfx.ready');
await G(SETUP);
if (process.env.SCOUT) {
  const MIN = Number(process.env.MIN ?? 12); for (let s = 0; s < MIN * 60; s += 10) await G('G.ff(10)');
  const log = await G('globalThis.__rl'); writeFileSync(`${TMP}/scout.json`, JSON.stringify(log, null, 1));
  for (const e of log.filter((e: any) => e.ev === 'start' || e.ev === 'buy')) console.log(e.t.toFixed(1), e.ev, e.who, e.why ?? '', 'gold', e.gold, e.ev === 'buy' ? `spent ${e.spent} ${e.last}` : `hp ${e.hp} mp ${e.mp} items ${e.items.length}`);
  console.log('errs', errs.length, errs.slice(0, 3)); await b.close(); process.exit(0);
}
const N = Number(process.env.N ?? 3), TAIL = Number(process.env.TAIL ?? 5); const done = new Set<string>(); let k = 0, guard = 0;
while (k < N && guard++ < 40) {
  // 逐步快进（静音）直到出现一个新的电脑回城开始
  const found: any = await G(`(() => { const seen = ${JSON.stringify([...done])}; const n0 = globalThis.__rl.length; for (let i = 0; i < 30 * 60; i++) { G.ff(1/30); const e = globalThis.__rl.slice(n0).find(e => e.ev === 'start' && (!${TEAM} || e.team === ${TEAM}) && !seen.includes(e.team + e.id)); if (e) return e; } return null; })()`);
  if (!found) continue;
  const key = found.team + found.id; const NAME = `take${k + 1}`; const dir = `${TMP}/${NAME}`; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  await G(`(() => { const u = G.world.champions().find(c => c.team === ${found.team} && c.def.id === '${found.id}'); globalThis.__tgt = u; G.cam.locked = false; G.cam.dist = 1500; G.lookAt(u.x, u.z); })()`); // 不锁定：锁定时每帧会把镜头拉回玩家
  const t0 = await audioT(G); let f = 0, arrivedAt = -1, bad = '';
  for (let i = 0; i < 30 * 16 && !bad; i++) {
    await G('(() => { const u = globalThis.__tgt; G.lookAt(u.x, u.z); G.step(1/30); })()');
    await p.screenshot({ path: `${dir}/${String(f++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 90 });
    if (i % 5 === 0) {
      const ev: any[] = await G(`globalThis.__rl.filter(e => e.id === '${found.id}' && e.team === ${found.team} && e.t >= ${found.t - 0.05})`);
      if (ev.some(e => e.ev === 'interrupt')) bad = 'interrupt';
      if (arrivedAt < 0 && ev.some(e => e.ev === 'arrive')) arrivedAt = i;
    }
    if (arrivedAt >= 0 && i >= arrivedAt + 30 * TAIL) break;
  }
  if (bad || arrivedAt < 0) { console.log(NAME, found.who, '丢弃：', bad || '没到达'); done.add(key + '#x'); continue; }
  const vid = `${dir}.silent.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${dir}/%05d.jpg`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', vid]);
  const r = await muxAudio(G, vid, `${TMP}/${NAME}.mp4`, t0, f);
  writeFileSync(`${TMP}/${NAME}.json`, JSON.stringify({ start: found.t, bot: found.who, why: found.why, frames: f, log: (await G('globalThis.__rl')).filter((e: any) => e.t >= found.t - 0.05 && e.id === found.id && e.team === found.team),
    rfx: await G('G.rfx ? G.rfx.log.filter(e => e.t >= ' + (found.t - 0.05) + ') : null'), missing: await G('[...G.svfx.missing]'), sfxMissing: await G('[...window.__audio.missing]'), errs, mix: r.mix }, null, 1));
  console.log(NAME, found.who, found.why, 'start', found.t, f, 'frames; errs', errs.length); done.add(key); k++;
}
await b.close();
