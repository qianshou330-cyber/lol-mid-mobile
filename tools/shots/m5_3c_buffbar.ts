// M5.3c PlayerBuffs 栏对照录屏：先自然拿红/蓝，再接上其余野区增益，录技能栏上方图标、倒计时和层数。
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { audioT, muxAudio } from './audioMux';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/M5/M5.3c/buffbar';
const PORT = process.argv[3] ?? '4236';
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

async function record(name: string, body: (step: (n?: number) => Promise<void>, cap: (s: string) => void) => Promise<void>) {
  const TMP = `/tmp/m5/v53c_${name}`; rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
  let f = 0; const caps: { a: number; text: string }[] = [];
  const cap = (s: string) => { if (caps.at(-1)?.text !== s) { caps.push({ a: f, text: s }); log.push(`[${name}] f${f} ${s}`); console.log(name, f, s); } };
  const step = async (n = 1) => { for (let i = 0; i < n; i++) { await G('G.step(1/30)'); await p.screenshot({ path: `${TMP}/${String(f++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 88 }); } };
  await G('G.idle()'); const T0 = await audioT(G);
  await body(step, cap);
  const segs = caps.map((c, i) => ({ ...c, b: (caps[i + 1]?.a ?? f) - 1 }));
  const vf = segs.map(s => `drawtext=fontfile=${font}:text='${esc(s.text)}':x=24:y=96:fontsize=26:fontcolor=0xf0e6d2:box=1:boxcolor=0x010a13@0.6:boxborderw=10:enable='between(n,${s.a},${s.b})'`).join(',');
  const silent = `/tmp/m5/v53c_${name}_silent.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${TMP}/%05d.jpg`, '-vf', vf || 'null', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', silent]);
  const r = await muxAudio(G, silent, `${OUT}/${name}.mp4`, T0, f);
  log.push(`[${name}] frames ${f} audio ${JSON.stringify(r)}`); flush();
  return f;
}

// 快进到红蓝刷新（约 1:30）
for (let s = 0; s < 100; s++) {
  const t = await G('G.world.time');
  if (t >= 90 || await G('!!G.world.winner')) break;
  await G('G.ff(1)');
}
log.push(`ff to ${clock(await G('G.world.time'))}`); flush();

async function takeBuff(key: string, label: string) {
  const st = await G(`(() => {
    const J = G.world.jungle; const c = J.camps.find(c => c.def.kind === 'buff' && c.def.key === '${key}');
    if (!c) return { ok: false, why: 'no camp' };
    if (!c.up) { c.gone = false; c.nextAt = G.world.time; }
    return { ok: true, up: c.up, t: G.world.time, id: c.def.id };
  })()`);
  if (!st.up) await G('G.ff(1)');
  const prep = await G(`(() => {
    const J = G.world.jungle; const c = J.camps.find(c => c.def.kind === 'buff' && c.def.key === '${key}');
    const m = c && c.units.find(u => u.alive);
    const k = G.player || G.world.champions().find(h => h.alive && h.team === 100 && h.ai.role === 'jungle');
    if (!m || !k) return { ok: false };
    k.x = k.px = m.x + 80; k.z = k.pz = m.z + 80; k.path = []; k.target = m;
    m.target = k; m.ai.returning = false; m.hp = m.maxHp * 0.12; c.aggroAt = G.world.time;
    G.world.damage(k, m, 1, 'true');
    G.cam.locked = false; G.cam.dist = 1800; G.lookAt(m.x, m.z);
    return { ok: true, name: m.name, t: G.world.time, killer: k.name };
  })()`);
  log.push(`prep ${key} ${JSON.stringify(prep)}`); flush();
  return { prep, label };
}

const red = await takeBuff('red', '红 buff（余烬之冠）');
await record('buff_red', async (step, cap) => {
  cap(`${red.label} · 12% · ${clock(red.prep.t ?? 90)}`);
  for (let i = 0; i < 30 * 8; i++) {
    const has = await G(`!!G.player.buffs.some(b => b.kind==='monster' && b.data?.type==='red')`);
    const t = await G('G.world.time');
    if (has) cap(`${red.label} 拿到 · 栏上出现倒计时 · ${clock(t)}`);
    await step(1);
    if (has && i > 45) { await p.screenshot({ path: `${OUT}/screens/buff_red.png` }); break; }
    if (i === 30 * 8 - 1) await p.screenshot({ path: `${OUT}/screens/buff_red.png` });
  }
});

const blue = await takeBuff('blue', '蓝 buff（洞悉之冠）');
await record('buff_blue', async (step, cap) => {
  cap(`${blue.label} · 12% · ${clock(blue.prep.t ?? 90)}`);
  for (let i = 0; i < 30 * 8; i++) {
    const has = await G(`!!G.player.buffs.some(b => b.kind==='monster' && b.data?.type==='blue')`);
    const t = await G('G.world.time');
    if (has) cap(`${blue.label} 拿到 · 栏上出现倒计时 · ${clock(t)}`);
    await step(1);
    if (has && i > 45) { await p.screenshot({ path: `${OUT}/screens/buff_blue.png` }); break; }
    if (i === 30 * 8 - 1) await p.screenshot({ path: `${OUT}/screens/buff_blue.png` });
  }
});

// 其余增益：只在渲染/栏上接状态，不改伤害公式（giveBuff / 层数是模拟已有接口，录像用）
const staged = await G(`(() => {
  const W = G.world, P = G.player, J = W.jungle;
  J.giveBuff(W, P, 'blue', 120);
  J.giveBuff(W, P, 'baron', 180);
  J.giveBuff(W, P, 'elder', 150);
  J.dragons[P.team] = ['fire', 'chemtech', 'hextech'];
  J.soul[P.team] = 'hextech';
  J.grubs[P.team] = 3;
  P.ai.heraldEye = W.time + 240;
  W.champStats(P);
  G.cam.locked = true;
  return { t: W.time, buffs: P.buffs.filter(b => b.kind==='monster').map(b => b.data?.type), dragons: J.dragons[P.team], soul: J.soul[P.team], grubs: J.grubs[P.team], eye: P.ai.heraldEye };
})()`);
log.push(`staged ${JSON.stringify(staged)}`); flush();

await record('buff_all', async (step, cap) => {
  cap(`PlayerBuffs 全栏 · 红蓝男爵远古龙龙魂先锋虚空之触 · ${clock(staged.t ?? 0)}`);
  await step(30 * 5);
  await p.screenshot({ path: `${OUT}/screens/buff_all.png` });
  cap('红 / 蓝 / 巨龙 3 层 / 海克斯龙魂 / 巨龙威势 / 男爵之颂 / 先锋之眼 / 虚空之触 ×3');
  await step(30 * 4);
});

log.push('done'); flush();
console.log(log.join('\n'));
await b.close();
