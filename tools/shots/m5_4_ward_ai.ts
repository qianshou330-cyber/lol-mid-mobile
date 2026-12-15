// M5.4 第 4 批：峡谷电脑插眼 / 排眼录屏。1280×720 带声。走 thinkChampion，不经商店。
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
const log: string[] = []; const flush = () => writeFileSync(`${OUT}/video_log_ward_ai.txt`, log.join('\n') + '\n');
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
    h.ai.retreat = 0; h.ai.home = 0; h.ai.wardActAt = 0;
  }
  for (const u of G.world.units) if ((u.kind==='minion' || u.kind==='ward') && u.alive) { u.ms = 0; u.path = []; u.dest = null; u.target = null; }
  G.world.updateVision();
})()`;

const CLEAR = `(() => {
  for (const u of [...G.world.units]) {
    if (u.kind !== 'ward') continue;
    u.alive = false;
    u.deadAt = (G.world.time || 0) - 10;
  }
  G.world.units = G.world.units.filter(u => u.kind !== 'ward');
  if (G.wfx && G.wfx.clear) G.wfx.clear();
  if (G.svfx && G.svfx.clear) G.svfx.clear();
  if (G.sfxClear) G.sfxClear();
})();`;

const snap = `const snap = (x,z) => { const i = G.world.nav.nearestWalkable(x,z,40); return i>=0 ? [...G.world.nav.center(i)] : [x,z]; };`;

async function recordClip(name: string, frames: number, setup: string, caption: string, look: string, tick: string) {
  const TMP = `/tmp/m5/v54_ai_${name}`; rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
  let f = 0; const caps: { a: number; text: string }[] = []; const times: number[] = [];
  const cap = (s: string) => { if (caps.at(-1)?.text !== s) caps.push({ a: f, text: s }); };
  await G(PARK);
  await G('G.fog(true)');
  await G(setup);
  await G('G.world.updateVision()');
  await G(look);
  for (let i = 0; i < 6; i++) { await G(look); await G('G.step(1/30)'); await G(tick); await G('G.world.updateVision()'); }
  await G('G.idle()');
  const T0 = await audioT(G);
  cap(caption);
  for (let i = 0; i < frames; i++) {
    await G(look);
    const st = await G(`(() => {
      const t0 = performance.now();
      G.step(1/30);
      const ms = performance.now() - t0;
      ${tick}
      G.world.updateVision();
      const wards = G.world.units.filter(u => u.kind==='ward').map(u => ({ id:u.id, typ:u.ai.wardType, team:u.team, alive:u.alive, hp:u.hp, stealthed:!!u.stealthed, disabled:!!u.ai.disabled, vis: G.world.isVisibleTo(u, 100) }));
      const bots = G.world.champions().filter(h => !h.controlled).map(h => ({ id:h.def?.id, role:h.ai.role, x:Math.round(h.x), z:Math.round(h.z), slot: G.trinketState(h)?.slot, ch: G.trinketState(h)?.charges, cc: G.trinketState(h)?.controlCharges, dest: h.dest, tgt: h.target && h.target.kind }));
      return { t: G.world.time, ms, wards, bots };
    })()`);
    times.push(st.ms ?? 0);
    await p.screenshot({ path: `${TMP}/${String(f++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 85 });
    if (i === 0 || i === Math.floor(frames / 2) || i === frames - 1 || i === 30 || i === 90 || i === 180) {
      await p.screenshot({ path: `${OUT}/screens/${name}_${i}.png` });
      log.push(`[${name}] f${i} ` + JSON.stringify(st)); flush();
      console.log(name, i, JSON.stringify(st));
    }
  }
  const segs = caps.map((c, i) => ({ ...c, b: (caps[i + 1]?.a ?? f) - 1 }));
  const vf = segs.map(s => `drawtext=fontfile=${font}:text='${esc(s.text)}':x=24:y=40:fontsize=22:fontcolor=0xf0e6d2:box=1:boxcolor=0x010a13@0.6:boxborderw=10:enable='between(n,${s.a},${s.b})'`).join(',');
  const silent = `/tmp/m5/v54_ai_${name}_silent.mp4`;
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

// 1. 电脑辅助走到龙坑西侧草并插黄眼 / 控制守卫（AI thinkWarding，不经 __game.placeWard）
if (!ONLY || ONLY === 'bot_ward') stats.push(await recordClip(
  'bot_ward', 360,
  `(() => {
    ${snap}
    ${CLEAR}
    G.world.time = 130;
    const me = G.player;
    const support = G.world.champions(100).find(u => (u.def?.id||'').toLowerCase()==='thresh') || G.world.champions(100)[0];
    const [px,pz] = snap(7200, 6200);
    me.x = me.px = px; me.z = me.pz = pz; me.ms = 0; me.invuln = true;
    const [sx,sz] = snap(7600, 5200);
    support.x = support.px = sx; support.z = support.pz = sz;
    support.ms = (support.rec && support.rec.moveSpeed) || 335;
    support.invuln = true; support.atkTimer = 0; support.windup = null;
    support.path = []; support.dest = null; support.target = null;
    support.ai.role = 'support'; support.ai.retreat = 0; support.ai.home = 0; support.ai.wardActAt = 0;
    support.level = 6; support.hp = support.maxHp; support.gold = 200;
    G.grantTrinket('yellow', support);
    G.grantControlWards(2, support);
    G.cam.dist = 1800; G.cam.locked = false;
  })()`,
  '电脑辅助走到龙坑草丛插眼（黄饰 / 控制守卫）',
  `G.lookAt(8574, 4708)`,
  ''
));

// 2. 电脑打野用扫描透镜排眼，再普攻拆掉已揭示的敌方黄眼
if (!ONLY || ONLY === 'bot_clear') stats.push(await recordClip(
  'bot_clear', 360,
  `(() => {
    ${snap}
    ${CLEAR}
    G.world.time = 150;
    const me = G.player;
    const jung = G.world.champions(100).find(u => (u.def?.id||'').toLowerCase()==='leesin') || G.world.champions(100)[0];
    const en = G.world.champions(200).find(u => (u.def?.id||'').toLowerCase()==='katarina') || G.world.champions(200)[0];
    const [px,pz] = snap(7800, 7000);
    me.x = me.px = px; me.z = me.pz = pz; me.ms = 0; me.invuln = true;
    const [jx,jz] = snap(8000, 6700);
    jung.x = jung.px = jx; jung.z = jung.pz = jz;
    jung.ms = (jung.rec && jung.rec.moveSpeed) || 345;
    jung.invuln = true; jung.atkTimer = 0; jung.windup = null;
    jung.path = []; jung.dest = null; jung.target = null;
    jung.ai.role = 'jungle'; jung.ai.retreat = 0; jung.ai.home = 0; jung.ai.wardActAt = 0; jung.ai.oracleActAt = 0;
    jung.level = 9; jung.hp = jung.maxHp;
    G.grantTrinket('oracle', jung);
    // 敌方隐身黄眼放在河道草；扫描后应被揭示并拆掉。放置者要在放置距离内。
    const [ex,ez] = snap(8500, 6600);
    en.x = en.px = ex; en.z = en.pz = ez; en.ms = 0; en.invuln = true;
    G.grantTrinket('yellow', en);
    const [wx,wz] = snap(8380, 6434);
    const w = G.placeWard('yellow', wx, wz, en);
    if (w) { w.stealthed = true; w.ai.armedUntil = 0; }
    // 放置后把卡特琳娜送回泉水，避免打野先去打英雄
    const home = G.world.units.find(u => u.kind==='nexus' && u.team===200);
    if (home) { en.x = en.px = home.x + 200; en.z = en.pz = home.z + 200; }
    en.ms = 0; en.path = []; en.dest = null; en.target = null;
    G.cam.dist = 1800; G.cam.locked = false;
  })()`,
  '电脑打野扫描排眼，并普攻拆掉已揭示的敌方守卫',
  `G.lookAt(8380, 6434)`,
  ''
));

writeFileSync(`${OUT}/frame_timing_ward_ai.json`, JSON.stringify(stats, null, 2));
console.log('ALL', JSON.stringify(stats, null, 2));
await b.close();
