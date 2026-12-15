// M5.4 第 1 批：峡谷战争迷雾录屏（对线进草、野区迷雾、小地图），1280×720 带声。不改模拟。
// 不用 autoplay：脚本自己摆位置，避免 AI 把人拉走。
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { audioT, muxAudio } from './audioMux';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/M5/M5.4';
const PORT = process.argv[3] ?? '4231';
mkdirSync(`${OUT}/screens`, { recursive: true });
const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p: Page = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.setDefaultTimeout(120000);
const log: string[] = []; const flush = () => writeFileSync(`${OUT}/video_log.txt`, log.join('\n') + '\n');
p.on('pageerror', e => { log.push('pageerror ' + e.message); console.log('[pageerror]', e.message); });
await p.goto(`http://127.0.0.1:${PORT}/game.html?map=map11&capture=1&champ=Lucian&role=mid&autolevel=1&blue=Malphite,LeeSin,Lucian,Ezreal,Thresh&red=Garen,Sejuani,Katarina,Vayne,Lux&seed=3`, { timeout: 600000 });
await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
const G = (c: string) => p.evaluate(async c => { const G = (window as any).__game; return await eval(c); }, c);
const font = '/workspace/aram3d/assets_riot/public/riot/fonts/notosanscjk-regular.ttf';
const esc = (s: string) => s.replace(/\\/g, '\\\\\\\\').replace(/'/g, "\u2019").replace(/:/g, '\\:').replace(/%/g, '\\\\%');

const PARK = `(() => {
  const home = (t) => { const n = G.world.units.find(u => u.kind==='nexus' && u.team===t); return n ? [n.x, n.z] : (t===100 ? [400, 400] : [14000, 14000]); };
  for (const h of G.world.champions()) {
    const [x,z] = home(h.team);
    const ang = h.id * 1.7;
    h.x = h.px = x + Math.cos(ang)*160; h.z = h.pz = z + Math.sin(ang)*160;
    h.path = []; h.dest = null; h.target = null; h.ms = 0; if (h.alive) h.hp = h.maxHp;
  }
  for (const u of G.world.units) if (u.kind==='minion' && u.alive) { u.ms = 0; u.path = []; u.dest = null; u.target = null; }
  G.world.updateVision();
})()`;

const FREEZE = `(() => {
  for (const h of G.world.champions()) { h.path = []; h.dest = null; h.target = null; h.ms = 0; }
  for (const u of G.world.units) if (u.kind==='minion') { u.ms = 0; u.path = []; u.dest = null; u.target = null; }
})()`;

const MOVE = (who: string, x: string, z: string, speed: number) => `(() => {
  const u = ${who}; if (!u) return;
  const tx = ${x}, tz = ${z};
  const d = Math.hypot(tx - u.x, tz - u.z);
  const step = ${speed} / 30;
  if (d > 4) { const k = Math.min(1, step / d); u.x += (tx - u.x) * k; u.z += (tz - u.z) * k; }
  u.px = u.x; u.pz = u.z; u.face = Math.atan2(tz - u.z, tx - u.x);
  u.path = []; u.dest = null; u.target = null; u.ms = 0;
})()`;

async function recordClip(name: string, frames: number, setup: string, caption: string, look: string, tick: string) {
  const TMP = `/tmp/m5/v54_fog_${name}`; rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
  let f = 0; const caps: { a: number; text: string }[] = []; const times: number[] = [];
  const cap = (s: string) => { if (caps.at(-1)?.text !== s) caps.push({ a: f, text: s }); };
  await G(PARK);
  await G('G.fog(true)');
  await G(setup);
  await G('G.world.updateVision()');
  await G(look);
  for (let i = 0; i < 6; i++) { await G(FREEZE); await G(look); await G('G.step(1/30)'); await G(tick); await G('G.world.updateVision()'); }
  await G('G.idle()');
  const T0 = await audioT(G);
  cap(caption);
  for (let i = 0; i < frames; i++) {
    await G(look);
    const st = await G(`(() => {
      ${FREEZE}
      const t0 = performance.now();
      G.step(1/30);
      const ms = performance.now() - t0;
      ${tick}
      G.world.updateVision();
      const me = G.player;
      const en = G.world.champions(200).find(u => u.alive);
      const dbg = G.fogDebug ? G.fogDebug() : null;
      return { t: G.world.time, ms, vs: G.visionStats(), me: me && [me.x|0, me.z|0, me.inBrush], seen: !!(en && G.world.isVisibleTo(en, 100)), en: en && [en.x|0, en.z|0, en.inBrush], dbg };
    })()`);
    times.push(st.ms ?? 0);
    await p.screenshot({ path: `${TMP}/${String(f++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 85 });
    if (i === 0 || i === Math.floor(frames / 2) || i === frames - 1 || i === 30) {
      await p.screenshot({ path: `${OUT}/screens/${name}_${i}.png` });
      log.push(`[${name}] f${i} ` + JSON.stringify(st)); flush();
      console.log(name, i, JSON.stringify(st));
    }
  }
  const segs = caps.map((c, i) => ({ ...c, b: (caps[i + 1]?.a ?? f) - 1 }));
  const vf = segs.map(s => `drawtext=fontfile=${font}:text='${esc(s.text)}':x=24:y=40:fontsize=22:fontcolor=0xf0e6d2:box=1:boxcolor=0x010a13@0.6:boxborderw=10:enable='between(n,${s.a},${s.b})'`).join(',');
  const silent = `/tmp/m5/v54_fog_${name}_silent.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${TMP}/%05d.jpg`, '-vf', vf || 'null', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', silent]);
  const r2 = await muxAudio(G, silent, `${OUT}/${name}.mp4`, T0, f);
  times.sort((a, b) => a - b);
  const rec = { name, frames: f, audio: r2, frameMs: { n: times.length, median: times[Math.floor(times.length / 2)] ?? 0, p95: times[Math.min(times.length - 1, Math.floor(times.length * 0.95))] ?? 0, max: times.at(-1) ?? 0 } };
  log.push(`[${name}] ` + JSON.stringify(rec)); flush();
  console.log('done clip', JSON.stringify(rec));
  return rec;
}

await G('G.idle()');
await G('G.fog(true)');

const snap = `const snap = (x,z) => { const i = G.world.nav.nearestWalkable(x,z,40); return i>=0 ? G.world.nav.center(i) : [x,z]; };`;

const stats: any[] = [];

// 1. 对线进草：中路下侧草丛 8380,6434
stats.push(await recordClip(
  'lane_brush', 270,
  `(() => {
    ${snap}
    const me = G.player;
    const en = G.world.champions(200).find(u => (u.def?.id||'').toLowerCase()==='katarina') || G.world.champions(200)[0];
    const [mx,mz] = snap(7600, 7200);
    const [ex,ez] = snap(8000, 6800);
    me.x = me.px = mx; me.z = me.pz = mz; me.hp = me.maxHp;
    en.x = en.px = ex; en.z = en.pz = ez; en.hp = en.maxHp;
    G._fogT = 0; G._fogEn = en.id;
    G.world.updateVision();
  })()`,
  '对线进草：敌人走进草丛后从视野中消失，我方走进同一草丛后重新看见',
  'G.lookAt(G.player.x, G.player.z)',
  `(() => {
    ${snap}
    const me = G.player; const en = G.world.units.find(u => u.id===G._fogEn);
    const bush = snap(8380, 6434), mid = snap(7600, 7200), lane = snap(8000, 6800);
    G._fogT = (G._fogT||0) + 1/30; const t = G._fogT;
    const go = (u, p) => { const d = Math.hypot(p[0]-u.x, p[1]-u.z); const step = 420/30; if (d>4) { const k=Math.min(1,step/d); u.x+=(p[0]-u.x)*k; u.z+=(p[1]-u.z)*k; } u.px=u.x; u.pz=u.z; u.face=Math.atan2(p[1]-u.z,p[0]-u.x); u.path=[]; u.dest=null; u.ms=0; };
    if (t < 2.4) go(en, bush);
    else if (t < 5.4) { if (en) { en.px=en.x; en.pz=en.z; en.path=[]; en.dest=null; en.ms=0; } go(me, bush); }
    else { if (en) { en.px=en.x; en.pz=en.z; en.path=[]; en.dest=null; en.ms=0; } go(me, mid); }
  })()`,
));

// 2. 野区迷雾：从龙坑河走上到男爵河道，镜头跟着玩家
stats.push(await recordClip(
  'jungle_fog', 300,
  `(() => {
    ${snap}
    const me = G.player;
    const [x,z] = snap(9800, 4500);
    me.x = me.px = x; me.z = me.pz = z; me.hp = me.maxHp;
    G._fogDest = snap(5000, 10400);
    G.world.updateVision();
  })()`,
  '野区迷雾：可见区域清晰，未探测的野区被原版 fogofwaroverlay 遮罩',
  'G.lookAt(G.player.x, G.player.z)',
  `(() => {
    const me = G.player, p = G._fogDest; if (!me || !p) return;
    const d = Math.hypot(p[0]-me.x, p[1]-me.z); const step = 520/30;
    if (d>8) { const k=Math.min(1,step/d); me.x+=(p[0]-me.x)*k; me.z+=(p[1]-me.z)*k; }
    me.px=me.x; me.pz=me.z; me.face=Math.atan2(p[1]-me.z,p[0]-me.x); me.path=[]; me.dest=null; me.ms=0;
  })()`,
));

// 3. 小地图迷雾：从蓝方基地走到中路，小地图同步展开
stats.push(await recordClip(
  'minimap_fog', 300,
  `(() => {
    ${snap}
    const me = G.player;
    const [x,z] = snap(1150, 1150);
    me.x = me.px = x; me.z = me.pz = z; me.hp = me.maxHp;
    G._fogDest = snap(7500, 7500);
    G.world.updateVision();
  })()`,
  '小地图迷雾：与场景同一份视野缓冲，未探测区域叠加原版 overlay',
  'G.lookAt(G.player.x, G.player.z)',
  `(() => {
    const me = G.player, p = G._fogDest; if (!me || !p) return;
    const d = Math.hypot(p[0]-me.x, p[1]-me.z); const step = 620/30;
    if (d>8) { const k=Math.min(1,step/d); me.x+=(p[0]-me.x)*k; me.z+=(p[1]-me.z)*k; }
    me.px=me.x; me.pz=me.z; me.face=Math.atan2(p[1]-me.z,p[0]-me.x); me.path=[]; me.dest=null; me.ms=0;
  })()`,
));

writeFileSync(`${OUT}/frame_timing.json`, JSON.stringify(stats, null, 2));
log.push('frame_timing ' + JSON.stringify(stats)); flush();
await b.close();
console.log('ALL DONE', JSON.stringify(stats));
