// M5.3c 旧格式 troybin 身上特效录屏：小兵男爵光环、红/蓝 buff 身上。
// 先锋之眼 troybin 在当前 DATA.wad 缺失，本脚本不录（不替代）。不改模拟。
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { audioT, muxAudio } from './audioMux';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/M5/M5.3c/legacy_troybin';
const PORT = process.argv[3] ?? '4231';
mkdirSync(`${OUT}/screens`, { recursive: true });
const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p: Page = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.setDefaultTimeout(120000);
const log: string[] = []; const flush = () => writeFileSync(`${OUT}/video_log.txt`, log.join('\n') + '\n');
p.on('pageerror', e => { log.push('pageerror ' + e.message); console.log('[pageerror]', e.message); });
await p.goto(`http://127.0.0.1:${PORT}/game.html?map=map11&capture=1&champ=LeeSin&role=jungle&autoplay&autolevel=1&fog=0&blue=Malphite,LeeSin,Annie,Ezreal,Thresh&red=Garen,Sejuani,Katarina,Vayne,Lux&seed=3`, { timeout: 600000 });
await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
const G = (c: string) => p.evaluate(async c => { const G = (window as any).__game; return await eval(c); }, c);
const font = '/workspace/aram3d/assets_riot/public/riot/fonts/notosanscjk-regular.ttf';
const esc = (s: string) => s.replace(/\\/g, '\\\\\\\\').replace(/'/g, "\u2019").replace(/:/g, '\\:').replace(/%/g, '\\\\%');

const holdChamps = `(() => {
  const home = (t) => { const n = G.world.units.find(u => u.kind==='nexus' && u.team===t); return n ? [n.x, n.z] : (t===100 ? [400, 400] : [14000, 14000]); };
  for (const h of G.world.champions()) {
    const [x,z] = home(h.team);
    const ang = (h.id * 1.7);
    h.x = h.px = x + Math.cos(ang)*120; h.z = h.pz = z + Math.sin(ang)*120;
    h.path = []; h.target = null; if (h.alive) h.hp = h.maxHp;
  }
})()`;

async function recordClip(name: string, frames: number, setup: string, caption: string, look: string, tickExtra = '') {
  const TMP = `/tmp/m5/v53c_legacy_${name}`; rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
  let f = 0; const caps: { a: number; text: string }[] = [];
  const cap = (s: string) => { if (caps.at(-1)?.text !== s) caps.push({ a: f, text: s }); };
  await G(setup);
  await G(look);
  for (let i = 0; i < 6; i++) { await G(look); await G('G.step(1/30)'); }
  await G('G.idle()');
  const T0 = await audioT(G);
  cap(caption);
  for (let i = 0; i < frames; i++) {
    await G(look);
    const st = await G(`(() => {
      G.step(1/30);
      const j = G.jfx;
      const caches = [];
      if (G.svfx?.cache?.missing) caches.push(...G.svfx.cache.missing);
      if (j?.svfx?.cache?.missing) caches.push(...j.svfx.cache.missing);
      const packs = j?.svfx?.packs || G.svfx?.packs;
      return { t: G.world.time, n: j ? j.count : -1, ev: j ? j.log.slice(-6) : [], miss: [...new Set(caches)] };
    })()`);
    await p.screenshot({ path: `${TMP}/${String(f++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 85 });
    if (i === 0 || i === Math.floor(frames / 2) || i === frames - 1) {
      await p.screenshot({ path: `${OUT}/screens/${name}_${i}.png` });
      log.push(`[${name}] f${i} ` + JSON.stringify(st)); flush();
      console.log(name, i, JSON.stringify(st));
    }
  }
  const segs = caps.map((c, i) => ({ ...c, b: (caps[i + 1]?.a ?? f) - 1 }));
  const vf = segs.map(s => `drawtext=fontfile=${font}:text='${esc(s.text)}':x=24:y=40:fontsize=22:fontcolor=0xf0e6d2:box=1:boxcolor=0x010a13@0.6:boxborderw=10:enable='between(n,${s.a},${s.b})'`).join(',');
  const silent = `/tmp/m5/v53c_legacy_${name}_silent.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${TMP}/%05d.jpg`, '-vf', vf || 'null', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', silent]);
  const r2 = await muxAudio(G, silent, `${OUT}/${name}.mp4`, T0, f);
  log.push(`[${name}] frames ${f} audio ${JSON.stringify(r2)}`); flush();
  console.log('done clip', name, f);
}

await G('G.idle()');

// —— 1. 小兵男爵光环：快进出兵波，把蓝方小兵和拿男爵的打野拉到中路附近 ——
const setupMinion = `(() => {
  const home = (t) => { const n = G.world.units.find(u => u.kind==='nexus' && u.team===t); return n ? [n.x, n.z] : (t===100 ? [400, 400] : [14000, 14000]); };
  for (const h of G.world.champions()) {
    const [x,z] = home(h.team);
    const ang = (h.id * 1.7);
    h.x = h.px = x + Math.cos(ang)*120; h.z = h.pz = z + Math.sin(ang)*120;
    h.path = []; h.target = null; if (h.alive) h.hp = h.maxHp;
  }
  G.ff(90);
  for (const h of G.world.champions()) {
    const [x,z] = home(h.team);
    const ang = (h.id * 1.7);
    h.x = h.px = x + Math.cos(ang)*120; h.z = h.pz = z + Math.sin(ang)*120;
    h.path = []; h.target = null; if (h.alive) h.hp = h.maxHp;
  }
  const P = G.player || G.world.champions().find(h => h.alive && h.team===100);
  P.buffs = P.buffs.filter(b => !(b.kind==='monster' && (b.data?.type==='red' || b.data?.type==='blue' || b.data?.type==='baron' || b.data?.type==='elder')));
  G.world.jungle.giveBuff(G.world, P, 'baron', 180);
  const mins = G.world.units.filter(u => u.kind==='minion' && u.alive && u.team===P.team);
  const cx = 6500, cz = 6500;
  P.x = P.px = cx; P.z = P.pz = cz; P.path = []; P.target = null;
  mins.forEach((m, i) => {
    const ang = (i / Math.max(1, mins.length)) * Math.PI * 2;
    m.x = m.px = cx + Math.cos(ang) * 180;
    m.z = m.pz = cz + Math.sin(ang) * 180;
    m.path = []; m.target = null; if (m.alive) m.hp = m.maxHp;
  });
  return { mins: mins.length, types: mins.map(m => m.sub), t: G.world.time, baron: !!P.buffs.find(b => b.data?.type==='baron') };
})()`;
const lookMinion = `(() => {
  const P = G.player || G.world.champions().find(h => h.alive && h.team===100);
  const cx = 6500, cz = 6500;
  if (P) { P.x = P.px = cx; P.z = P.pz = cz; P.path = []; P.target = null; if (P.alive) P.hp = P.maxHp; }
  // 敌方英雄停在泉水，避免过来打架
  const home = (t) => { const n = G.world.units.find(u => u.kind==='nexus' && u.team===t); return n ? [n.x, n.z] : (t===100 ? [400, 400] : [14000, 14000]); };
  for (const h of G.world.champions()) {
    if (h === P) continue;
    const [x,z] = home(h.team);
    const ang = (h.id * 1.7);
    h.x = h.px = x + Math.cos(ang)*120; h.z = h.pz = z + Math.sin(ang)*120;
    h.path = []; h.target = null; if (h.alive) h.hp = h.maxHp;
  }
  const mins = G.world.units.filter(u => u.kind==='minion' && u.alive && u.team===100);
  mins.forEach((m, i) => {
    const ang = (i / Math.max(1, mins.length)) * Math.PI * 2;
    m.x = m.px = cx + Math.cos(ang) * 180;
    m.z = m.pz = cz + Math.sin(ang) * 180;
    m.path = []; m.target = null; if (m.alive) m.hp = m.maxHp;
  });
  G.cam.locked = false; G.cam.dist = 1400; G.lookAt(cx, cz);
})()`;
const pre = await G(setupMinion);
log.push('setup minion ' + JSON.stringify(pre)); flush();
console.log('setup minion', pre);
await recordClip('minion_baron_aura', 180, 'void 0', '旧格式 troybin · 小兵男爵光环（meleemin_shield + minionlines，半径 900）', lookMinion);

// —— 2. 红 / 蓝身上：英雄停在己方泉水 ——
const setupRB = `(() => {
  const home = (t) => { const n = G.world.units.find(u => u.kind==='nexus' && u.team===t); return n ? [n.x, n.z] : (t===100 ? [400, 400] : [14000, 14000]); };
  for (const h of G.world.champions()) {
    const [x,z] = home(h.team);
    const ang = (h.id * 1.7);
    h.x = h.px = x + Math.cos(ang)*120; h.z = h.pz = z + Math.sin(ang)*120;
    h.path = []; h.target = null; if (h.alive) h.hp = h.maxHp;
  }
  const P = G.player || G.world.champions().find(h => h.alive && h.team===100);
  P.buffs = P.buffs.filter(b => !(b.kind==='monster' && (b.data?.type==='red' || b.data?.type==='blue' || b.data?.type==='baron' || b.data?.type==='elder')));
  G.world.jungle.giveBuff(G.world, P, 'red', 120);
  const [cx,cz] = home(100);
  return { name: P.name, t: G.world.time, red: !!P.buffs.find(b => b.data?.type==='red'), x: cx, z: cz };
})()`;
const lookRB = `(() => {
  const home = (t) => { const n = G.world.units.find(u => u.kind==='nexus' && u.team===t); return n ? [n.x, n.z] : (t===100 ? [400, 400] : [14000, 14000]); };
  const P = G.player || G.world.champions().find(h => h.alive && h.team===100);
  const cx = 2800, cz = 2200;
  if (P) { P.x = P.px = cx; P.z = P.pz = cz; P.path = []; P.target = null; if (P.alive) P.hp = P.maxHp; }
  for (const h of G.world.champions()) {
    if (h === P) continue;
    const [x,z] = home(h.team);
    const ang = (h.id * 1.7);
    h.x = h.px = x + Math.cos(ang)*120; h.z = h.pz = z + Math.sin(ang)*120;
    h.path = []; h.target = null; if (h.alive) h.hp = h.maxHp;
  }
  G.cam.locked = false; G.cam.dist = 1100; G.lookAt(cx, cz);
})()`;
const pre2 = await G(setupRB);
log.push('setup red ' + JSON.stringify(pre2)); flush();
console.log('setup red', pre2);

// 前 90 帧红，后 90 帧再给蓝（同视频）
{
  const name = 'red_blue_body';
  const TMP = `/tmp/m5/v53c_legacy_${name}`; rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
  let f = 0; const caps: { a: number; text: string }[] = [];
  const cap = (s: string) => { if (caps.at(-1)?.text !== s) caps.push({ a: f, text: s }); };
  await G(lookRB);
  for (let i = 0; i < 6; i++) { await G(lookRB); await G('G.step(1/30)'); }
  await G('G.idle()');
  const T0 = await audioT(G);
  cap('旧格式 troybin · 红 buff 身上（sru_junglebuff_redbuff_health）');
  for (let i = 0; i < 180; i++) {
    if (i === 90) {
      await G(`(() => {
        const P = G.player || G.world.champions().find(h => h.alive && h.team===100);
        G.world.jungle.giveBuff(G.world, P, 'blue', 120);
      })()`);
      cap('旧格式 troybin · 加上蓝 buff 身上（sru_junglebuff_bluebuff_mana）');
    }
    await G(lookRB);
    const st = await G(`(() => {
      G.step(1/30);
      const j = G.jfx;
      const P = G.player;
      const types = (P?.buffs || []).filter(b => b.kind==='monster').map(b => b.data?.type);
      return { t: G.world.time, n: j ? j.count : -1, ev: j ? j.log.slice(-6) : [], buffs: types };
    })()`);
    await p.screenshot({ path: `${TMP}/${String(f++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 85 });
    if (i === 0 || i === 90 || i === 179) {
      await p.screenshot({ path: `${OUT}/screens/${name}_${i}.png` });
      log.push(`[${name}] f${i} ` + JSON.stringify(st)); flush();
      console.log(name, i, JSON.stringify(st));
    }
  }
  const segs = caps.map((c, i) => ({ ...c, b: (caps[i + 1]?.a ?? f) - 1 }));
  const vf = segs.map(s => `drawtext=fontfile=${font}:text='${esc(s.text)}':x=24:y=40:fontsize=22:fontcolor=0xf0e6d2:box=1:boxcolor=0x010a13@0.6:boxborderw=10:enable='between(n,${s.a},${s.b})'`).join(',');
  const silent = `/tmp/m5/v53c_legacy_${name}_silent.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${TMP}/%05d.jpg`, '-vf', vf || 'null', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', silent]);
  const r2 = await muxAudio(G, silent, `${OUT}/${name}.mp4`, T0, f);
  log.push(`[${name}] frames ${f} audio ${JSON.stringify(r2)}`); flush();
  console.log('done clip', name, f);
}

await b.close();
console.log('done all', OUT);
