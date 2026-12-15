// M5.4 第 5 批：草丛移动原版音效、元素龙 FoW overlay。1280×720 带声。
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { audioT, muxAudio } from './audioMux';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/M5/M5.4';
const PORT = process.argv[3] ?? '4231';
const ONLY = process.argv[4] ?? '';
mkdirSync(`${OUT}/screens`, { recursive: true });
const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p: Page = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.setDefaultTimeout(120000);
const log: string[] = []; const flush = () => writeFileSync(`${OUT}/video_log_batch5.txt`, log.join('\n') + '\n');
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
    h.path = []; h.dest = null; h.target = null; h.ms = 0; h.windup = null; h.atkTimer = 999; h.invuln = true;
    if (h.alive) h.hp = h.maxHp;
    h.ai.retreat = 0; h.ai.home = 0;
  }
  for (const u of G.world.units) if (u.kind==='minion' && u.alive) { u.ms = 0; u.path = []; u.dest = null; u.target = null; }
  G.world.updateVision();
})()`;

const snap = `const snap = (x,z) => { const i = G.world.nav.nearestWalkable(x,z,40); return i>=0 ? [...G.world.nav.center(i)] : [x,z]; };`;

async function recordClip(name: string, frames: number, setup: string, look: string, tick: string, capFn: (i: number, st: any) => string) {
  const TMP = `/tmp/m5/v54_b5_${name}`; rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
  let f = 0; const caps: { a: number; text: string }[] = []; const times: number[] = [];
  const cap = (s: string) => { if (s && caps.at(-1)?.text !== s) caps.push({ a: f, text: s }); };
  await G(PARK);
  await G('G.fog(true)');
  await G(setup);
  await G('G.world.updateVision()');
  await G(look);
  for (let i = 0; i < 6; i++) { await G(look); await G('G.step(1/30)'); await G(tick); await G('G.world.updateVision()'); }
  await G('G.idle()');
  const T0 = await audioT(G);
  for (let i = 0; i < frames; i++) {
    if (name === 'elemental_fog' && i === 90) {
      const info = await G(`(() => {
        const J = G.world.jungle; if (!J) return null;
        const typ = J.dragonSeq[0] || 'fire';
        J.dragons[100].push(typ);
        return { killed: typ, next: J.nextDragonType(), seq: J.dragonSeq };
      })()`);
      log.push('[elemental_fog] swap ' + JSON.stringify(info)); flush();
      console.log('elemental swap', JSON.stringify(info));
    }
    await G(look);
    const st = await G(`(() => {
      const t0 = performance.now();
      G.step(1/30);
      const ms = performance.now() - t0;
      ${tick}
      G.world.updateVision();
      const me = G.player;
      return {
        t: G.world.time, ms,
        x: Math.round(me.x), z: Math.round(me.z),
        inBrush: me.inBrush,
        overlay: window.__fogOverlay || null,
        nextDragon: G.world.jungle && G.world.jungle.nextDragonType(),
        killed: G.world.jungle && (G.world.jungle.dragons[100].length + G.world.jungle.dragons[200].length),
        seq: G.world.jungle && G.world.jungle.dragonSeq,
      };
    })()`);
    times.push(st.ms ?? 0);
    cap(capFn(i, st));
    await p.screenshot({ path: `${TMP}/${String(f++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 85 });
    if (i === 0 || i === Math.floor(frames / 2) || i === frames - 1 || i === 30 || i === 90 || i === 150) {
      await p.screenshot({ path: `${OUT}/screens/${name}_${i}.png` });
      log.push(`[${name}] f${i} ` + JSON.stringify(st)); flush();
      console.log(name, i, JSON.stringify(st));
    }
  }
  const segs = caps.map((c, i) => ({ ...c, b: (caps[i + 1]?.a ?? f) - 1 }));
  const vf = segs.map(s => `drawtext=fontfile=${font}:text='${esc(s.text)}':x=24:y=40:fontsize=22:fontcolor=0xf0e6d2:box=1:boxcolor=0x010a13@0.6:boxborderw=10:enable='between(n,${s.a},${s.b})'`).join(',');
  const silent = `/tmp/m5/v54_b5_${name}_silent.mp4`;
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
const stats: any[] = [];

// 1. 走过河道草丛：播原版 Brush_OnMovement / Brush_movement。默认地图没有进出粒子，不另做。
if (!ONLY || ONLY === 'brush_sfx') stats.push(await recordClip(
  'brush_sfx', 300,
  `(() => {
    ${snap}
    const me = G.player;
    // 从河道西南草外侧走进 mid_river_sw 草丛再走出
    const [x,z] = snap(6200, 8600);
    me.x = me.px = x; me.z = me.pz = z;
    me.ms = (me.rec && me.rec.moveSpeed) || 335;
    me.invuln = true; me.atkTimer = 999; me.path = []; me.dest = null; me.target = null;
    me.ai.waypoints = [snap(6534, 8334), snap(7000, 8000), snap(6534, 8334), snap(6200, 8600)];
    me.ai.wp = 0;
    G.world.cmdMove(me, me.ai.waypoints[0][0], me.ai.waypoints[0][1]);
    G.cam.dist = 1600; G.cam.locked = false;
  })()`,
  `G.lookAt(G.player.x, G.player.z)`,
  `(() => {
    const me = G.player;
    const wps = me.ai.waypoints || [];
    if (me.path.length === 0 && wps.length) {
      me.ai.wp = (me.ai.wp || 0) + 1;
      if (me.ai.wp < wps.length) {
        const [x,z] = wps[me.ai.wp];
        me.ms = (me.rec && me.rec.moveSpeed) || 335;
        G.world.cmdMove(me, x, z);
      }
    }
  })()`,
  (_i, st) => st.inBrush >= 0 ? '走过草丛：原版 Brush_OnMovement / Brush_movement（无进出粒子）' : '走向河道草丛（原版移动音效，默认地图没有进出粒子）'
));

// 2. 第一条元素龙被击杀后，换成「下一条」元素龙的 FoW overlay（推断）。远古龙没有独立贴图。
if (!ONLY || ONLY === 'elemental_fog') stats.push(await recordClip(
  'elemental_fog', 300,
  `(() => {
    ${snap}
    const me = G.player;
    // 人在蓝方泉水，镜头看男爵坑一带：大半画面在迷雾里，overlay 染色才看得清
    const [x,z] = snap(500, 500);
    me.x = me.px = x; me.z = me.pz = z;
    me.ms = 0; me.invuln = true; me.path = []; me.dest = null;
    G.cam.dist = 2400; G.cam.locked = false;
    // 先保证默认 overlay
  })()`,
  `G.lookAt(6200, 10300)`,
  '',
  (i, st) => {
    const file = st.overlay?.file || 'fogofwaroverlay.png';
    const next = st.nextDragon;
    if (i === 90 && !st.killed) {
      // fire the swap from node at frame 90 via a side channel — actually do it here? capFn can't mutate.
    }
    if (st.killed >= 1) return `第一条元素龙已击杀，overlay 换成下一条（${next} / ${file}，推断）`;
    return `默认 FoW overlay（${file}）。击杀第一条元素龙后切换`;
  }
));

writeFileSync(`${OUT}/frame_timing_batch5.json`, JSON.stringify(stats, null, 2));
console.log('ALL', JSON.stringify(stats, null, 2));
await b.close();
