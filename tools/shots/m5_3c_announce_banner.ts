// M5.3c 中部击杀公告横幅对照录屏：原版图标 / 中文文案 / 左右或头顶图标样式，顺带新血条。
// 史诗野怪用已有 World.kill 触发真实 monsterKill（播报语音也走原事件）；一血用对局内击杀。
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync, copyFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { audioT, muxAudio } from './audioMux';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/M5/M5.3c/announce_banner';
const PORT = process.argv[3] ?? '4237';
const ANN = '/workspace/share/aram3d/M5/M5.3c/announcer';
mkdirSync(`${OUT}/screens`, { recursive: true });
const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p: Page = await b.newPage({ viewport: { width: 1280, height: 720 } });
const log: string[] = []; const flush = () => writeFileSync(`${OUT}/video_log.txt`, log.join('\n') + '\n');
p.on('pageerror', e => { log.push('pageerror ' + e.message); console.log('[pageerror]', e.message); });
await p.goto(`http://127.0.0.1:${PORT}/game.html?map=map11&capture=1&champ=LeeSin&role=jungle&autoplay&autolevel=1&fog=0&blue=Malphite,LeeSin,Annie,Ezreal,Thresh&red=Garen,Sejuani,Katarina,Vayne,Lux&seed=3`, { timeout: 600000 });
await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
const G = (c: string) => p.evaluate(async c => { const G = (window as any).__game; return await eval(c); }, c);
const clock = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const font = '/workspace/aram3d/assets_riot/public/riot/fonts/notosanscjk-regular.ttf';
const esc = (s: string) => s.replace(/\\/g, '\\\\\\\\').replace(/'/g, "\u2019").replace(/:/g, '\\:').replace(/%/g, '\\\\%');

async function record(name: string, body: (step: (n?: number, cam?: string) => Promise<void>, cap: (s: string) => void) => Promise<void>, extraOut?: string) {
  const TMP = `/tmp/m5/v53c_${name}`; rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
  let f = 0; const caps: { a: number; text: string }[] = [];
  const cap = (s: string) => { if (caps.at(-1)?.text !== s) { caps.push({ a: f, text: s }); log.push(`[${name}] f${f} ${s}`); console.log(name, f, s); } };
  const step = async (n = 1, cam?: string) => { for (let i = 0; i < n; i++) { if (cam && f % 10 === 0) await G(cam); await G('G.step(1/30)'); await p.screenshot({ path: `${TMP}/${String(f++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 88 }); } };
  await G('G.idle()'); await G('G.banner && G.banner.reset()'); const T0 = await audioT(G);
  await body(step, cap);
  const segs = caps.map((c, i) => ({ ...c, b: (caps[i + 1]?.a ?? f) - 1 }));
  const vf = segs.map(s => `drawtext=fontfile=${font}:text='${esc(s.text)}':x=24:y=40:fontsize=22:fontcolor=0xf0e6d2:box=1:boxcolor=0x010a13@0.6:boxborderw=10:enable='between(n,${s.a},${s.b})'`).join(',');
  const silent = `/tmp/m5/v53c_${name}_silent.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${TMP}/%05d.jpg`, '-vf', vf || 'null', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', silent]);
  const dest = `${OUT}/${name}.mp4`;
  const r = await muxAudio(G, silent, dest, T0, f);
  log.push(`[${name}] frames ${f} audio ${JSON.stringify(r)}`); flush();
  if (extraOut) { mkdirSync(extraOut.replace(/\/[^/]+$/, ''), { recursive: true }); copyFileSync(dest, extraOut); log.push(`[${name}] also ${extraOut}`); flush(); }
  return f;
}

const camOn = (kind: string) => `(() => { const c = G.world.jungle.camps.find(c => c.def.kind === '${kind}'); const u = c && c.units.find(u => u.alive); const x = u ? u.x : (c ? c.def.position[0] : G.player.x), z = u ? u.z : (c ? c.def.position[1] : G.player.z); G.cam.locked = false; G.cam.dist = 2100; G.lookAt(x, z); })()`;

async function ensureCamp(kind: string, opts: { elder?: boolean; typeHint?: string } = {}) {
  const st = await G(`(() => { const J = G.world.jungle;
    ${opts.elder ? 'J.elderPhase = true;' : kind === 'dragon' ? 'J.elderPhase = false;' : ''}
    const c = J.camps.find(c => c.def.kind === '${kind}');
    if (!c) return { ok: false, why: 'no camp' };
    if (c.up && ${opts.elder ? 'true' : 'false'} && c.type !== 'elder') { for (const u of c.units) if (u.alive) { u.alive = false; u.deadAt = G.world.time; } c.up = false; c.units = []; }
    c.gone = false; if (!c.up) c.nextAt = G.world.time;
    return { ok: true, up: c.up, type: c.type, t: G.world.time, id: c.def.id }; })()`);
  if (!st.up) await G('G.ff(1)');
  return await G(`(() => { const J = G.world.jungle; const c = J.camps.find(c => c.def.kind === '${kind}');
    const ms = (c.units || []).filter(u => u.alive);
    const team = 100;
    const k = G.world.champions().find(h => h.alive && h.team === team && h.ai.role === 'jungle') || G.player || G.world.champions().find(h => h.alive && h.team === team);
    if (!ms.length || !k) return { ok: false, why: 'no unit', up: !!c?.up, n: ms.length };
    const m = ms[0];
    const home = (t) => { const n = G.world.units.find(u => u.kind==='nexus' && u.team===t); return n ? [n.x, n.z] : (t===100 ? [400, 400] : [14000, 14000]); };
    for (const h of G.world.champions()) {
      const [x,z] = home(h.team); h.x = h.px = x; h.z = h.pz = z; h.path = []; h.target = null;
    }
    k.x = k.px = m.x + 90; k.z = k.pz = m.z + 90; k.path = []; k.target = m;
    m.target = k; m.ai.returning = false; for (const u of ms) { u.hp = Math.max(1, u.maxHp * 0.12); }
    c.aggroAt = G.world.time; G.world.damage(k, m, 1, 'true');
    return { ok: true, name: m.name, type: c.type, kind: c.def.kind, n: ms.length, killer: k.name, t: G.world.time }; })()`);
}

async function killCamp(kind: string, team: 100 | 200 = 100, steal = false) {
  return await G(`(() => { const J = G.world.jungle; const c = J.camps.find(c => c.def.kind === '${kind}');
    const ms = (c.units || []).filter(u => u.alive);
    const k = G.world.champions().find(h => h.alive && h.team === ${team} && h.ai.role === 'jungle')
      || G.world.champions().find(h => h.alive && h.team === ${team}) || G.player;
    if (!ms.length || !k) return { ok: false, why: 'no unit', n: ms.length };
    const home = (t) => { const n = G.world.units.find(u => u.kind==='nexus' && u.team===t); return n ? [n.x, n.z] : (t===100 ? [400, 400] : [14000, 14000]); };
    for (const h of G.world.champions()) { if (h === k) continue; const [x,z] = home(h.team); h.x = h.px = x; h.z = h.pz = z; h.path = []; h.target = null; }
    const m = ms[ms.length - 1];
    k.x = k.px = m.x + 90; k.z = k.pz = m.z + 90; k.path = []; k.target = m;
    ${steal ? `const foe = G.world.champions().find(h => h.alive && h.team !== ${team});
      if (foe) { for (const u of ms) { u.hp = Math.max(u.hp, u.maxHp * 0.85); G.world.damage(foe, u, Math.min(u.hp - 2, u.maxHp * 0.7), 'phys'); } }` : ''}
    for (let i = 0; i < ms.length - 1; i++) G.world.kill(ms[i], k);
    G.world.kill(ms[ms.length - 1], k);
    return { ok: true, killer: k.name, team: k.team, type: c.type, left: (c.units || []).filter(u => u.alive).length }; })()`);
}

// ---- 1. 一血（开局就做，避免快进里已经死人）----
{
  const prep = await G(`(() => {
    const k = G.player || G.world.champions().find(h => h.alive && h.team === 100);
    const v = G.world.champions().find(h => h.alive && h.team === 200);
    if (!k || !v) return { ok: false };
    const mid = { x: 8000, z: 8000 };
    const home = (t) => { const n = G.world.units.find(u => u.kind==='nexus' && u.team===t); return n ? [n.x, n.z] : (t===100 ? [400, 400] : [14000, 14000]); };
    for (const h of G.world.champions()) { if (h===k || h===v) continue; const [x,z] = home(h.team); h.x = h.px = x; h.z = h.pz = z; h.path = []; h.target = null; }
    k.x = k.px = mid.x - 80; k.z = k.pz = mid.z; k.path = []; k.target = v; k.hp = k.maxHp;
    v.x = v.px = mid.x + 80; v.z = v.pz = mid.z; v.path = []; v.target = null; v.hp = Math.max(1, v.maxHp * 0.05);
    G.cam.locked = false; G.cam.dist = 1800; G.lookAt(mid.x, mid.z);
    return { ok: true, killer: k.name, victim: v.name, t: G.world.time, first: !G.world.firstBlood };
  })()`);
  log.push('firstblood prep ' + JSON.stringify(prep)); flush();
  await record('banner_firstblood', async (step, cap) => {
    cap(`第一滴血 · ${prep.killer} 击杀 ${prep.victim} · ${clock(prep.t ?? 0)}`);
    await step(8);
    const killed = await G(`(() => { const k = G.world.champions().find(h => h.alive && h.team === 100 && h.name === '${prep.killer}') || G.player;
      const v = G.world.champions().find(h => h.alive && h.team === 200 && h.name === '${prep.victim}') || G.world.champions().find(h => h.alive && h.team === 200);
      if (!k || !v) return 'no'; G.world.kill(v, k); return 'killed first=' + G.world.firstBlood; })()`);
    log.push('firstblood ' + killed); cap(`第一滴血横幅 · ${killed}`);
    for (let i = 0; i < 30 * 4; i++) {
      const txt = await G('(G.banner && (G.banner.current || G.banner.history) || {}).text || ""');
      if (txt) cap(`第一滴血横幅「${txt}」`);
      await step(1);
      if (i === 40) await p.screenshot({ path: `${OUT}/screens/banner_firstblood.png` });
    }
  });
}

// ---- 2–6 史诗野怪 ----
const JOBS: { name: string; kind: string; label: string; elder?: boolean; team?: 100 | 200; steal?: boolean; extraOut?: string }[] = [
  { name: 'banner_dragon', kind: 'dragon', label: '元素亚龙' },
  { name: 'banner_dragon_enemy', kind: 'dragon', label: '敌方击杀亚龙', team: 200 },
  { name: 'banner_horde', kind: 'horde', label: '虚空巢虫' },
  { name: 'banner_herald', kind: 'herald', label: '峡谷先锋' },
  { name: 'banner_baron', kind: 'baron', label: '纳什男爵' },
  { name: 'banner_steal', kind: 'baron', label: '抢男爵', steal: true },
  { name: 'banner_elder', kind: 'dragon', label: '远古巨龙', elder: true, extraOut: `${ANN}/ann_elder.mp4` },
];
for (const job of JOBS) {
  const prep = await ensureCamp(job.kind, { elder: job.elder });
  log.push(`${job.name} prep ${JSON.stringify(prep)}`); flush();
  if (!prep.ok) { log.push(`${job.name} skip`); continue; }
  await record(job.name, async (step, cap) => {
    const cam = camOn(job.kind);
    await G(cam);
    cap(`${job.label} · ${prep.name || ''} · ${clock(prep.t ?? 0)}`);
    await step(24, cam);
    const killed = await killCamp(job.kind, job.team ?? 100, !!job.steal);
    log.push(`${job.name} kill ${JSON.stringify(killed)}`);
    cap(`${job.label} 倒下${job.steal ? '（抢夺）' : ''} · ${killed.killer || ''}`);
    for (let i = 0; i < 30 * 4; i++) {
      const txt = await G('(G.banner && (G.banner.current || G.banner.history) || {}).text || ""');
      if (txt) cap(`${job.label} 横幅「${txt}」`);
      await step(1, cam);
      if (i === 36) await p.screenshot({ path: `${OUT}/screens/${job.name}.png` });
    }
  }, job.extraOut);
}

// ---- 7. 双杀 / 五杀背景（预览官方贴图 + 文案，连杀在短镜头里不容易自然凑齐）----
await record('banner_multikill', async (step, cap) => {
  const staged = await G(`(() => {
    const me = G.player; const foe = G.world.champions().find(h => h.team !== me.team) || me;
    const L = me.def.dd.icon, R = foe.def.dd.icon;
    const now = G.world.time;
    const B = '/riot/hud/announce';
    G.banner.enqueue({ id: 'double', pri: 76, text: '双杀!', style: 'two', ally: true, left: { url: L, ally: true }, right: { url: R, ally: false }, bg: B + '/bg_double_blue.png' }, now);
    return { ok: true, t: now };
  })()`);
  log.push('multikill ' + JSON.stringify(staged));
  cap('双杀横幅（原版 DoubleKill 背景）');
  for (let i = 0; i < 105; i++) { await step(1); if (i === 40) await p.screenshot({ path: `${OUT}/screens/banner_double.png` }); }
  await G(`(() => { const me = G.player; const foe = G.world.champions().find(h => h.team !== me.team) || me;
    G.banner.enqueue({ id: 'penta', pri: 97, text: '五杀!', style: 'one', ally: true, top: { url: me.def.dd.icon, ally: true }, bg: '/riot/hud/announce/bg_penta_blue.png' }, G.world.time); })()`);
  cap('五杀横幅（原版 Pentakill 背景）');
  for (let i = 0; i < 105; i++) { await step(1); if (i === 40) await p.screenshot({ path: `${OUT}/screens/banner_penta.png` }); }
});

log.push('done'); flush();
console.log(log.join('\n'));
await b.close();
