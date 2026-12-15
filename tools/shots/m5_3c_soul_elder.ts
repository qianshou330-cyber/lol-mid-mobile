// 补录龙魂 / 远古龙：新开一局，快进到小龙在场或补刷，把蓝方层数接到 3，坑边真实 monsterKill 收下第 4 条（龙魂音）和远古龙。
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { audioT, muxAudio } from './audioMux';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/M5/M5.3c/announcer';
const PORT = process.argv[3] ?? '4235';
mkdirSync(`${OUT}/screens`, { recursive: true });
const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p: Page = await b.newPage({ viewport: { width: 1280, height: 720 } });
const log: string[] = []; const flush = () => writeFileSync(`${OUT}/soul_elder_log.txt`, log.join('\n') + '\n');
p.on('pageerror', e => { log.push('pageerror ' + e.message); console.log('[pageerror]', e.message); });
await p.goto(`http://127.0.0.1:${PORT}/game.html?map=map11&capture=1&champ=Sejuani&role=jungle&autoplay&autolevel=1&fog=0&blue=Malphite,Sejuani,Annie,Ezreal,Thresh&red=Garen,LeeSin,Katarina,Vayne,Lux&seed=7`, { timeout: 600000 });
await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
const G = (c: string) => p.evaluate(async c => { const G = (window as any).__game; return await eval(c); }, c);
const clock = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const font = '/workspace/aram3d/assets_riot/public/riot/fonts/notosanscjk-regular.ttf';
const esc = (s: string) => s.replace(/\\/g, '\\\\\\\\').replace(/'/g, "\u2019").replace(/:/g, '\\:').replace(/%/g, '\\\\%');
async function record(name: string, body: (step: (n?: number, cam?: string) => Promise<void>, cap: (s: string) => void) => Promise<void>) {
  const TMP = `/tmp/m5/v53c_${name}`; rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
  let f = 0; const caps: { a: number; text: string }[] = [];
  const cap = (s: string) => { if (caps.at(-1)?.text !== s) { caps.push({ a: f, text: s }); log.push(`[${name}] f${f} ${s}`); console.log(name, f, s); } };
  const step = async (n = 1, cam?: string) => { for (let i = 0; i < n; i++) { if (cam && f % 10 === 0) await G(cam); await G('G.step(1/30)'); await p.screenshot({ path: `${TMP}/${String(f++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 88 }); } };
  await G('G.idle()'); const T0 = await audioT(G); const a0 = await G('window.__announcer.log.length'); const l0 = await G('window.__audio.log.length');
  await body(step, cap);
  const segs = caps.map((c, i) => ({ ...c, b: (caps[i + 1]?.a ?? f) - 1 }));
  const vf = segs.map(s => `drawtext=fontfile=${font}:text='${esc(s.text)}':x=24:y=96:fontsize=26:fontcolor=0xf0e6d2:box=1:boxcolor=0x010a13@0.6:boxborderw=10:enable='between(n,${s.a},${s.b})'`).join(',');
  const silent = `/tmp/m5/v53c_${name}_silent.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${TMP}/%05d.jpg`, '-vf', vf || 'null', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', silent]);
  const r = await muxAudio(G, silent, `${OUT}/${name}.mp4`, T0, f);
  log.push(`[${name}] frames ${f} audio ${JSON.stringify(r)}`);
  log.push(`[${name}] 播报 ${JSON.stringify(await G(`window.__announcer.log.slice(${a0}).map(l => l.name)`))}`);
  log.push(`[${name}] 公告音 ${JSON.stringify(await G(`(() => { const A = window.__audio; const rev = url => { const m = /audio\\/([^/]+)\\/(\\d+)\\.ogg/.exec(url); if (!m) return url; const ev = A.groups.get(m[1])?.__v?.events || {}; for (const [n, v] of Object.entries(ev)) if (JSON.stringify(v).includes('"w":' + m[2] + ',') || JSON.stringify(v).includes('"w":' + m[2] + '}')) return m[1] + ':' + n; return url; };
    return A.log.slice(${l0}).filter(l => l.k === 'play').map(l => rev(l.url)).filter(s => /reverb|Soul|Announcer/i.test(s)); })()`))}`); flush();
  return f;
}
const camOn = () => `(() => { const c = G.world.jungle.camps.find(c => c.def.kind === 'dragon'); const u = c.units.find(u => u.alive); const x = u ? u.x : c.def.position[0], z = u ? u.z : c.def.position[1]; G.cam.locked = false; G.cam.dist = 2100; G.lookAt(x, z); })()`;
async function ensureDragon(elder: boolean) {
  const st = await G(`(() => { const J = G.world.jungle;
    if (${elder}) J.elderPhase = true; else { if (J.dragons[100].length < 3) J.dragons[100] = (J.dragonSeq ?? ['fire', 'earth', 'water']).slice(0, 3); J.elderPhase = false; J.soul[100] = null; }
    const c = J.camps.find(c => c.def.kind === 'dragon');
    if (c.up && ${elder} && c.type !== 'elder') { for (const u of c.units) if (u.alive) { u.alive = false; u.deadAt = G.world.time; } c.up = false; c.units = []; }
    if (!c.up) { c.gone = false; c.nextAt = G.world.time; }
    return { up: c.up, type: c.type, t: G.world.time }; })()`);
  if (!st.up) await G('G.ff(1)');
  return await G(`(() => { const J = G.world.jungle; const c = J.camps.find(c => c.def.kind === 'dragon'); const m = c.units.find(u => u.alive);
    const k = G.world.champions().find(h => h.alive && h.team === 100 && h.ai.role === 'jungle') || G.world.champions().find(h => h.alive && h.team === 100);
    if (!m || !k) return { ok: false };
    const hs = G.world.champions().filter(h => h.alive);
    hs.slice(0, 6).forEach((h, i) => { const a = i * Math.PI / 3; h.x = h.px = m.x + Math.cos(a) * 220; h.z = h.pz = m.z + Math.sin(a) * 220; h.path = []; h.target = m; });
    m.target = k; m.ai.returning = false; m.hp = m.maxHp * 0.12; c.aggroAt = G.world.time;
    G.world.damage(k, m, 1, 'true'); // 挂上仇恨，避免回窝
    return { ok: true, name: m.name, type: c.type, stacks: J.dragons[100].slice(), killer: k.name, t: G.world.time }; })()`);
}
for (const [key, label, elder] of [['soul', '龙魂（第 4 条元素龙）', false], ['elder', '远古巨龙', true]] as const) {
  if (key === 'soul') {
    // 先快进到 5 分钟附近，小龙通常已刷
    for (let s = 0; s < 8 * 60; s++) {
      const up = await G(`!!G.world.jungle.camps.find(c => c.def.kind==='dragon' && c.up)`);
      if (up || await G('!!G.world.winner')) break;
      await G('G.ff(1)');
    }
  }
  const prep = await ensureDragon(elder);
  log.push(`== ${key} prep ${JSON.stringify(prep)} ${clock(await G('G.world.time'))}`); flush();
  if (!prep.ok) { log.push(`${key} 没有龙，跳过`); continue; }
  await record(`ann_${key}`, async (step, cap) => {
    const aStart = await G('window.__announcer.log.length');
    await G(camOn());
    cap(`${label} · 12% · ${clock(prep.t)}`);
    await step(30, camOn()); // 先录 1 秒场面
    const killed = await G(`(() => { const c = G.world.jungle.camps.find(c => c.def.kind==='dragon'); const m = c.units.find(u => u.alive); const k = G.world.champions().find(h => h.alive && h.team===100 && h.ai.role==='jungle') || G.world.champions().find(h => h.alive && h.team===100);
      if (!m || !k) return 'no'; G.world.kill(m, k); return 'killed by '+k.name+' soul='+(G.world.jungle.soul[100]||'')+' type='+c.type; })()`);
    log.push(`${key} ${killed}`);
    cap(`${label} 倒下（蓝·${prep.killer} 收下） · ${killed}`);
    for (let i = 0; i < 30 * 6; i++) {
      const a = await G(`window.__announcer.log.slice(${aStart}).at(-1)?.name ?? ''`);
      cap(`${label} 倒下（蓝·${prep.killer} 收下） · 播报 ${a ? a.replace('Play_vo_Announcer_', '') : '—'}`);
      await step(1, camOn());
      if (i === 45) await p.screenshot({ path: `${OUT}/screens/${key}_kill.png` });
    }
  });
}
log.push('done missing ' + JSON.stringify(await G('[...window.__audio.missing]'))); flush();
console.log(log.join('\n'));
await b.close();
