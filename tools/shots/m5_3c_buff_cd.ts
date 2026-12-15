// M5.3c PlayerBuffs 原版钟扫冷却遮罩录屏。不改模拟伤害；为看清整圈钟扫，画面 1 帧对应 1 秒模拟（字幕标明 30×）。
// 英雄停在己方泉水，避免走进敌塔 1600 距离把先锋之眼自动放掉。
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { audioT, muxAudio } from './audioMux';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/M5/M5.3c/buffbar';
const PORT = process.argv[3] ?? '4231';
mkdirSync(`${OUT}/screens`, { recursive: true });
const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p: Page = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.setDefaultTimeout(120000);
const log: string[] = []; const flush = () => writeFileSync(`${OUT}/clock_log.txt`, log.join('\n') + '\n');
p.on('pageerror', e => { log.push('pageerror ' + e.message); console.log('[pageerror]', e.message); });
await p.goto(`http://127.0.0.1:${PORT}/game.html?map=map11&capture=1&champ=LeeSin&role=jungle&autoplay&autolevel=1&fog=0&blue=Malphite,LeeSin,Annie,Ezreal,Thresh&red=Garen,Sejuani,Katarina,Vayne,Lux&seed=3`, { timeout: 600000 });
await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
const G = (c: string) => p.evaluate(async c => { const G = (window as any).__game; return await eval(c); }, c);
const font = '/workspace/aram3d/assets_riot/public/riot/fonts/notosanscjk-regular.ttf';
const esc = (s: string) => s.replace(/\\/g, '\\\\\\\\').replace(/'/g, "\u2019").replace(/:/g, '\\:').replace(/%/g, '\\\\%');

const TMP = `/tmp/m5/v53c_buff_clocksweep`; rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
let f = 0; const caps: { a: number; text: string }[] = [];
const cap = (s: string) => { if (caps.at(-1)?.text !== s) { caps.push({ a: f, text: s }); log.push(`[clock] f${f} ${s}`); console.log('clock', f, s); } };

// 双方停在己方水晶/泉水；ff 推进逻辑不渲染，step 只在截图前画一帧
const holdFn = `(() => {
  const home = (t) => { const n = G.world.units.find(u => u.kind==='nexus' && u.team===t); return n ? [n.x, n.z] : (t===100 ? [400, 400] : [14000, 14000]); };
  for (const h of G.world.champions()) {
    const [x,z] = home(h.team);
    const ang = (h.id * 1.7);
    h.x = h.px = x + Math.cos(ang)*120; h.z = h.pz = z + Math.sin(ang)*120;
    h.path = []; h.target = null; if (h.alive) h.hp = h.maxHp;
  }
  const [cx,cz] = home(100);
  G.cam.locked = false; G.cam.dist = 1600; G.lookAt(cx, cz);
})()`;

await G('G.idle()'); const T0 = await audioT(G);
const r = await G(`(() => {
  const P = G.player || G.world.champions().find(h => h.alive && h.team===100);
  const T = G.world.time;
  P.buffs = P.buffs.filter(b => !(b.kind==='monster' && (b.data?.type==='red' || b.data?.type==='blue' || b.data?.type==='baron' || b.data?.type==='elder')));
  G.world.jungle.giveBuff(G.world, P, 'red', 120);
  G.world.jungle.giveBuff(G.world, P, 'baron', 180);
  P.ai.heraldEye = T + 240;
  return { name: P.name, t: T, red: P.buffs.find(b=>b.data?.type==='red')?.until, baron: P.buffs.find(b=>b.data?.type==='baron')?.until, eye: P.ai.heraldEye };
})()`);
log.push('buffs ' + JSON.stringify(r)); flush();
await G(holdFn);
// 先画几帧并等图标贴图，避免栏上只剩灰块
for (let i = 0; i < 8; i++) { await G(holdFn); await G('G.step(1/30)'); }
await G('G.idle()');
await new Promise(res => setTimeout(res, 2500));
await G('G.idle()');
await G(holdFn);
await G('G.step(0.001)');

cap('PlayerBuffs 钟扫 · 红 120s / 男爵 180s / 先锋之眼 240s · 30× 时间（只为看清整圈，对局仍 30Hz）');

const totalSimSec = 185;
const frames = totalSimSec; // 1 画面帧 = 1 秒模拟
const batch = `(() => {
  const G = window.__game;
  const hold = () => {
    const home = (t) => { const n = G.world.units.find(u => u.kind==='nexus' && u.team===t); return n ? [n.x, n.z] : (t===100 ? [400, 400] : [14000, 14000]); };
    for (const h of G.world.champions()) {
      const [x,z] = home(h.team);
      const ang = (h.id * 1.7);
      h.x = h.px = x + Math.cos(ang)*120; h.z = h.pz = z + Math.sin(ang)*120;
      h.path = []; h.target = null; if (h.alive) h.hp = h.maxHp;
    }
    const [cx,cz] = home(100);
    G.cam.locked = false; G.cam.dist = 1600; G.lookAt(cx, cz);
  };
  hold();
  G.ff(1);
  hold();
  G.step(1/30);
  hold();
  const P = G.player;
  const red = P?.buffs?.find(b => b.kind==='monster' && b.data?.type==='red');
  const baron = P?.buffs?.find(b => b.kind==='monster' && b.data?.type==='baron');
  return { t: G.world.time, eye: P?.ai?.heraldEye ?? 0, red: red ? red.until - G.world.time : 0, baron: baron ? baron.until - G.world.time : 0 };
})()`;

for (let i = 0; i < frames; i++) {
  const st = await G(batch);
  await p.screenshot({ path: `${TMP}/${String(f++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 85 });
  if (i === 0 || i === 60 || i === 90 || i === 120 || i === 180) {
    await p.screenshot({ path: `${OUT}/screens/buff_clocksweep_${i}.png` });
    log.push(`shot i=${i} ` + JSON.stringify(st)); flush();
  }
  if (i === 60) {
    await p.screenshot({ path: `${OUT}/screens/buff_clocksweep.png` });
    cap('红 buff 过半（60/120），男爵 / 先锋之眼仍在扫');
  }
  if (i === 120) cap('红 buff 到期，男爵 / 先锋之眼继续扫');
  if (i === 180) cap('男爵到期，先锋之眼继续扫');
  if (i % 30 === 0) { log.push(`frame ${i}/${frames} ` + JSON.stringify(st)); flush(); console.log('frame', i, '/', frames, JSON.stringify(st)); }
}

const segs = caps.map((c, i) => ({ ...c, b: (caps[i + 1]?.a ?? f) - 1 }));
const vf = segs.map(s => `drawtext=fontfile=${font}:text='${esc(s.text)}':x=24:y=40:fontsize=22:fontcolor=0xf0e6d2:box=1:boxcolor=0x010a13@0.6:boxborderw=10:enable='between(n,${s.a},${s.b})'`).join(',');
const silent = `/tmp/m5/v53c_buff_clocksweep_silent.mp4`;
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${TMP}/%05d.jpg`, '-vf', vf || 'null', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', silent]);
const r2 = await muxAudio(G, silent, `${OUT}/buff_clocksweep.mp4`, T0, f);
log.push(`[clock] frames ${f} audio ${JSON.stringify(r2)}`); flush();
await b.close();
console.log('done', OUT, f);
