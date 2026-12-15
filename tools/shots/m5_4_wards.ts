// M5.4 第 2/3 批：黄/蓝饰品、控制守卫、扫描透镜录屏。1280×720 带声。不改模拟。
// 不用 autoplay：脚本摆位置并走 __game.grantTrinket / placeWard / startOracle。
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { audioT, muxAudio } from './audioMux';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/M5/M5.4';
const PORT = process.argv[3] ?? '4231';
const ONLY = process.argv[4] ?? ''; // 可选：只录其中一条，如 oracle_lens
mkdirSync(`${OUT}/screens`, { recursive: true });
const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p: Page = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.setDefaultTimeout(120000);
const log: string[] = []; const flush = () => writeFileSync(`${OUT}/video_log_wards.txt`, log.join('\n') + '\n');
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
  }
  for (const u of G.world.units) if ((u.kind==='minion' || u.kind==='ward') && u.alive) { u.ms = 0; u.path = []; u.dest = null; u.target = null; }
  G.world.updateVision();
})()`;

const FREEZE = `(() => {
  for (const h of G.world.champions()) { h.path = []; h.dest = null; h.target = null; h.ms = 0; h.windup = null; h.atkTimer = 999; h.invuln = true; }
  for (const u of G.world.units) if (u.kind==='minion') { u.ms = 0; u.path = []; u.dest = null; u.target = null; }
})()`;

async function recordClip(name: string, frames: number, setup: string, caption: string, look: string, tick: string) {
  const TMP = `/tmp/m5/v54_ward_${name}`; rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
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
      const wards = G.world.units.filter(u => u.kind==='ward').map(u => ({ id:u.id, typ:u.ai.wardType, alive:u.alive, hp:u.hp, stealthed:!!u.stealthed, disabled:!!u.ai.disabled, vis: G.world.isVisibleTo(u, 100) }));
      const ts = G.trinketState && G.trinketState();
      return { t: G.world.time, ms, vs: G.visionStats(), wards, ts };
    })()`);
    times.push(st.ms ?? 0);
    await p.screenshot({ path: `${TMP}/${String(f++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 85 });
    if (i === 0 || i === Math.floor(frames / 2) || i === frames - 1 || i === 30 || i === 90) {
      await p.screenshot({ path: `${OUT}/screens/${name}_${i}.png` });
      log.push(`[${name}] f${i} ` + JSON.stringify(st)); flush();
      console.log(name, i, JSON.stringify(st));
    }
  }
  const segs = caps.map((c, i) => ({ ...c, b: (caps[i + 1]?.a ?? f) - 1 }));
  const vf = segs.map(s => `drawtext=fontfile=${font}:text='${esc(s.text)}':x=24:y=40:fontsize=22:fontcolor=0xf0e6d2:box=1:boxcolor=0x010a13@0.6:boxborderw=10:enable='between(n,${s.a},${s.b})'`).join(',');
  const silent = `/tmp/m5/v54_ward_${name}_silent.mp4`;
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

const snap = `const snap = (x,z) => { const i = G.world.nav.nearestWalkable(x,z,40); return i>=0 ? [...G.world.nav.center(i)] : [x,z]; };`;
const CLEAR = `(() => {
  // 立刻摘掉上一镜残留的守卫单位、死亡模型和特效（不走 expire，避免再播一遍死亡 VFX）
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


const stats: any[] = [];

// 1. 黄饰品：放置（原版模型 + 放置音效），2 秒后隐身；敌方走近看不见；控制守卫揭示后普攻拆掉
if (!ONLY || ONLY === 'yellow_ward') stats.push(await recordClip(
  'yellow_ward', 300,
  `(() => {
    ${snap}
    ${CLEAR}
    const me = G.player;
    const en = G.world.champions(200).find(u => (u.def?.id||'').toLowerCase()==='katarina') || G.world.champions(200)[0];
    const [mx,mz] = snap(7600, 7200);
    me.x = me.px = mx; me.z = me.pz = mz; me.hp = me.maxHp;
    const [ex,ez] = snap(9000, 5800);
    en.x = en.px = ex; en.z = en.pz = ez; en.hp = en.maxHp; en.ms = 0;
    G.grantTrinket('yellow', me);
    const [wx,wz] = snap(8000, 6800);
    const w = G.placeWard('yellow', wx, wz, me);
    G._wEn = en.id; G._wId = w && w.id; G._wT = 0; G._wPhase = 'arm';
    G.world.updateVision();
  })()`,
  '黄饰品：原版模型与放置音效，数秒后隐身，敌方走近看不见',
  '(() => { const w = G.world.units.find(u => u.id===G._wId) || G.player; G.lookAt(w.x, w.z); })()',
  `(() => {
    ${snap}
    ${FREEZE}
    const me = G.player; const en = G.world.units.find(u => u.id===G._wEn);
    let w = G.world.units.find(u => u.id===G._wId);
    G._wT = (G._wT||0) + 1/30; const t = G._wT;
    const go = (u, p) => { const d = Math.hypot(p[0]-u.x, p[1]-u.z); const step = 480/30; if (d>6) { const k=Math.min(1,step/d); u.x+=(p[0]-u.x)*k; u.z+=(p[1]-u.z)*k; } u.px=u.x; u.pz=u.z; u.face=Math.atan2(p[1]-u.z,p[0]-u.x); u.path=[]; u.dest=null; u.ms=0; };
    if (t < 2.2) { /* 武装隐身 */ }
    else if (t < 5.5) { if (en) go(en, snap(8000, 6800)); } // 敌方走近仍看不见隐身守卫
    else if (t < 6.0) {
      if (!G._wCtrl) {
        G.grantControlWards(2, me);
        const [cx,cz] = snap(7850, 6900);
        const c = G.placeWard('control', cx, cz, me);
        G._wCtrl = c && c.id;
      }
    } else if (t >= 6.8 && w && w.alive && w.team !== me.team) {
      // 不会走到这里：黄眼是我方的。改为让敌人拆我方眼：由红方普攻（真眼已揭示）
    } else if (t >= 6.8 && w && w.alive && en) {
      if ((G._wHitAt||0) + 0.55 <= t) { G._wHitAt = t; G.world.damage(en, w, 1, 'true', true); }
    }
  })()`,
));

// 2. 控制守卫：放置原版模型/音效，真眼揭示敌方隐身黄眼，再被敌方拆掉（原版死亡特效）
if (!ONLY || ONLY === 'control_ward') stats.push(await recordClip(
  'control_ward', 300,
  `(() => {
    ${snap}
    ${CLEAR}
    const me = G.player;
    const en = G.world.champions(200).find(u => (u.def?.id||'').toLowerCase()==='katarina') || G.world.champions(200)[0];
    const [mx,mz] = snap(7600, 7200);
    me.x = me.px = mx; me.z = me.pz = mz; me.hp = me.maxHp;
    const [wx,wz] = snap(8000, 6800);
    const [ex,ez] = snap(8200, 7000);
    en.x = en.px = ex; en.z = en.pz = ez; en.hp = en.maxHp;
    // 敌方先插一颗已隐身的黄眼（放置距离须 ≤ 625）
    G.grantTrinket('yellow', en);
    const ew = G.placeWard('yellow', wx, wz, en);
    if (ew) { ew.stealthed = true; ew.ai.armedUntil = 0; }
    G.grantControlWards(2, me);
    G._wEn = en.id; G._wEnemyWard = ew && ew.id; G._wId = null; G._wT = 0; G._wHitAt = 0;
    G.world.updateVision();
  })()`,
  '控制守卫：原版模型与放置音效，真眼揭示并禁用敌方隐身守卫',
  '(() => { const w = G.world.units.find(u => u.id===G._wId) || G.world.units.find(u => u.id===G._wEnemyWard) || G.player; G.lookAt(w.x, w.z); })()',
  `(() => {
    ${snap}
    ${FREEZE}
    const me = G.player; const en = G.world.units.find(u => u.id===G._wEn);
    G._wT = (G._wT||0) + 1/30; const t = G._wT;
    if (t >= 1.2 && !G._wId) {
      const [cx,cz] = snap(7850, 6950);
      const c = G.placeWard('control', cx, cz, me);
      G._wId = c && c.id;
    }
    const c = G.world.units.find(u => u.id===G._wId);
    if (t >= 5.5 && c && c.alive && en) {
      const go = (u, p) => { const d = Math.hypot(p[0]-u.x, p[1]-u.z); const step = 500/30; if (d>6) { const k=Math.min(1,step/d); u.x+=(p[0]-u.x)*k; u.z+=(p[1]-u.z)*k; } u.px=u.x; u.pz=u.z; u.face=Math.atan2(p[1]-u.z,p[0]-u.x); u.path=[]; u.dest=null; u.ms=0; };
      go(en, [c.x, c.z]);
      if (Math.hypot(en.x-c.x, en.z-c.z) < 300 && (G._wHitAt||0) + 0.5 <= t) { G._wHitAt = t; G.world.damage(en, c, 1, 'true', true); }
    }
  })()`,
));

// 3. 远见：升到 9 级切换蓝饰，远距离放置（原版 3363_ring / OnCast + 蓝眼模型），视野穿墙
if (!ONLY || ONLY === 'farsight_ward') stats.push(await recordClip(
  'farsight_ward', 270,
  `(() => {
    ${snap}
    ${CLEAR}
    const me = G.player;
    me.level = 9;
    const [mx,mz] = snap(5000, 5000);
    me.x = me.px = mx; me.z = me.pz = mz; me.hp = me.maxHp;
    G.grantTrinket('blue', me);
    G._wT = 0; G._wId = null; G._wDst = snap(7200, 7200);
    G.world.updateVision();
  })()`,
  '远见：原版放置特效与音效，留下穿墙视野的蓝眼',
  '(() => { const w = G.world.units.find(u => u.id===G._wId); G.lookAt(w ? w.x : G.player.x, w ? w.z : G.player.z); })()',
  `(() => {
    ${snap}
    ${FREEZE}
    const me = G.player;
    G._wT = (G._wT||0) + 1/30; const t = G._wT;
    if (t >= 0.8 && !G._wId) {
      const p = G._wDst || snap(7200, 7200);
      const w = G.placeWard('blue', p[0], p[1], me);
      G._wId = w && w.id;
    }
  })()`,
));

// 4. 扫描透镜：敌方隐身黄眼，开启原版 3364_Buff 扫描，揭示并禁用守卫
if (!ONLY || ONLY === 'oracle_lens') stats.push(await recordClip(
  'oracle_lens', 300,
  `(() => {
    ${snap}
    ${CLEAR}
    const me = G.player;
    const en = G.world.champions(200).find(u => (u.def?.id||'').toLowerCase()==='katarina') || G.world.champions(200)[0];
    const [mx,mz] = snap(7400, 7400);
    me.x = me.px = mx; me.z = me.pz = mz; me.hp = me.maxHp;
    const [wx,wz] = snap(8000, 7000);
    const [ex,ez] = snap(8200, 7200);
    en.x = en.px = ex; en.z = en.pz = ez;
    G.grantTrinket('yellow', en);
    const ew = G.placeWard('yellow', wx, wz, en);
    if (ew) { ew.stealthed = true; ew.ai.armedUntil = 0; }
    G.grantTrinket('oracle', me);
    G._wEnemyWard = ew && ew.id; G._wT = 0; G._wOr = false;
    G.world.updateVision();
  })()`,
  '扫描透镜：原版 3364_Buff 特效，揭示并禁用敌方隐身守卫',
  '(() => { const w = G.world.units.find(u => u.id===G._wEnemyWard) || G.player; G.lookAt((G.player.x+w.x)/2, (G.player.z+w.z)/2); })()',
  `(() => {
    ${snap}
    ${FREEZE}
    const me = G.player;
    G._wT = (G._wT||0) + 1/30; const t = G._wT;
    if (t >= 1.0 && !G._wOr) { G._wOr = G.startOracle(me); }
    // 走近守卫，让扫描范围罩住
    const w = G.world.units.find(u => u.id===G._wEnemyWard);
    if (w && t >= 1.0 && t < 6) {
      const d = Math.hypot(w.x-me.x, w.z-me.z); const step = 380/30;
      if (d>80) { const k=Math.min(1,step/d); me.x+=(w.x-me.x)*k; me.z+=(w.z-me.z)*k; }
      me.px=me.x; me.pz=me.z; me.face=Math.atan2(w.z-me.z,w.x-me.x); me.path=[]; me.dest=null; me.ms=0;
    }
  })()`,
));

writeFileSync(`${OUT}/frame_timing_wards.json`, JSON.stringify(stats, null, 2));
log.push('frame_timing ' + JSON.stringify(stats)); flush();
await b.close();
console.log('ALL DONE', JSON.stringify(stats));
