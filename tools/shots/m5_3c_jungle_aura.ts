// M5.3c 男爵 / 元素亚龙 / 龙魂 / 远古龙光环对照录屏。只读模拟状态挂原版 VFX；顺带补录「己方抢到了纳什男爵!」横幅。
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync, copyFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { audioT, muxAudio } from './audioMux';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/M5/M5.3c/jungle_aura';
const PORT = process.argv[3] ?? '4238';
const BANNER = '/workspace/share/aram3d/M5/M5.3c/announce_banner';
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
  const step = async (n = 1, hold?: string) => { for (let i = 0; i < n; i++) { if (hold) await G(hold); await G('G.step(1/30)'); if (hold) await G(hold); await p.screenshot({ path: `${TMP}/${String(f++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 88 }); } };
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

const park = `(() => {
  const home = (t) => { const n = G.world.units.find(u => u.kind==='nexus' && u.team===t); return n ? [n.x, n.z] : (t===100 ? [400, 400] : [14000, 14000]); };
  for (const h of G.world.champions()) { const [x,z] = home(h.team); h.x = h.px = x; h.z = h.pz = z; h.path = []; h.target = null; h.hp = h.maxHp; }
})()`;
const gatherBody = (team: number, x: string, z: string, r = 200) => `
  const cs = G.world.champions().filter(h => h.alive && h.team === ${team});
  cs.forEach((h, i) => { const a = (i / Math.max(1, cs.length)) * Math.PI * 2; h.x = h.px = ${x} + Math.cos(a)*${r}; h.z = h.pz = ${z} + Math.sin(a)*${r}; h.path = []; h.target = null; });
`;
const gather = (team: number, x: string, z: string, r = 200) => `(() => { ${gatherBody(team, x, z, r)} })()`;
const camAt = (x: string, z: string, dist = 2000) => `(() => { G.cam.locked = false; G.cam.dist = ${dist}; G.lookAt(${x}, ${z}); })()`;
/** 每帧把蓝方钉在 (x,z) 周围并看过去，红方赶回泉水，避免 thinkChampion 走掉 */
const holdAt = (x: string, z: string, r = 140, dist = 1300) => `(() => {
  const cs = G.world.champions().filter(h => h.alive && h.team === 100);
  cs.forEach((h, i) => { const a = (i / Math.max(1, cs.length)) * Math.PI * 2; h.x = h.px = ${x} + Math.cos(a)*${r}; h.z = h.pz = ${z} + Math.sin(a)*${r}; h.path = []; h.target = null; });
  const nex = G.world.units.find(u => u.kind==='nexus' && u.team===200);
  const fx = nex ? nex.x : 14000, fz = nex ? nex.z : 14000;
  for (const h of G.world.champions().filter(h => h.team === 200)) { h.x = h.px = fx; h.z = h.pz = fz; h.path = []; h.target = null; }
  G.cam.locked = false; G.cam.dist = ${dist}; G.lookAt(${x}, ${z});
})()`;
const info = `(() => ({ t: G.world.time, jfx: G.jfx && G.jfx.count, miss: (G.svfx && G.svfx.cache && [...(G.svfx.cache.missing||[])].slice(-8)) || (G.svfx && G.svfx.missing) || [], log: (G.jfx && G.jfx.log && G.jfx.log.slice(-6)) || [] }))()`;

async function ensureCamp(kind: string, opts: { elder?: boolean } = {}) {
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
    const k = G.world.champions().find(h => h.alive && h.team === 100 && h.ai.role === 'jungle') || G.player || G.world.champions().find(h => h.alive && h.team === 100);
    if (!ms.length || !k) return { ok: false, why: 'no unit', up: !!c?.up, n: ms.length, type: c && c.type };
    return { ok: true, name: ms[0].name, type: c.type, kind: c.def.kind, n: ms.length, x: ms[0].x, z: ms[0].z, t: G.world.time }; })()`);
}

async function stealBaron() {
  return await G(`(() => {
    const J = G.world.jungle; const c = J.camps.find(c => c.def.kind === 'baron');
    const ms = (c.units || []).filter(u => u.alive);
    const k = G.world.champions().find(h => h.alive && h.team === 100 && h.ai.role === 'jungle') || G.player;
    const foe = G.world.champions().find(h => h.alive && h.team === 200);
    if (!ms.length || !k || !foe) return { ok: false, why: 'no unit', n: ms.length };
    const home = (t) => { const n = G.world.units.find(u => u.kind==='nexus' && u.team===t); return n ? [n.x, n.z] : (t===100 ? [400, 400] : [14000, 14000]); };
    for (const h of G.world.champions()) { if (h === k && false) continue; const [x,z] = home(h.team); h.x = h.px = x; h.z = h.pz = z; h.path = []; h.target = null; }
    const m = ms[ms.length - 1];
    k.x = k.px = m.x + 90; k.z = k.pz = m.z + 90; k.path = []; k.target = m;
    for (const u of ms) { u.hp = Math.max(u.hp, u.maxHp * 0.85); G.world.damage(foe, u, Math.min(u.hp - 2, u.maxHp * 0.7), 'phys'); }
    for (let i = 0; i < ms.length - 1; i++) G.world.kill(ms[i], k);
    G.world.kill(ms[ms.length - 1], k);
    const blu = G.world.champions().filter(h => h.team === 100 && h.alive);
    blu.forEach((h, i) => { const a = (i / blu.length) * Math.PI * 2; h.x = h.px = m.x + Math.cos(a)*280; h.z = h.pz = m.z + Math.sin(a)*280; h.path = []; h.target = null; });
    const [fx, fz] = home(200); foe.x = foe.px = fx; foe.z = foe.pz = fz;
    G.cam.locked = false; G.cam.dist = 1800; G.lookAt(m.x, m.z);
    const has = blu.map(h => ({ name: h.name, baron: h.buffs.some(b => b.kind==='monster' && b.data?.type==='baron') }));
    return { ok: true, killer: k.name, team: k.team, type: c.type, left: (c.units || []).filter(u => u.alive).length, has, x: m.x, z: m.z };
  })()`);
}

const clearAuraState = `(() => { const J = G.world.jungle; J.dragons[100] = []; J.dragons[200] = []; J.soul[100] = null; J.soul[200] = null;
  for (const h of G.world.champions()) h.buffs = h.buffs.filter(b => !(b.kind==='monster' && (b.data?.type==='baron' || b.data?.type==='elder')));
})()`;

// ---- 0. 探活 ----
{
  const st = await G(`(() => ({ ready: !!G.jfx, pack: !!(G.svfx && G.svfx.packs && G.svfx.packs.get && G.svfx.packs.get('jungle')), count: G.jfx && G.jfx.count, t: G.world && G.world.time }))()`);
  log.push('probe ' + JSON.stringify(st)); flush();
  console.log('probe', st);
}

// ---- 1. 我方抢男爵：横幅 + 全队光环 ----
{
  const camp = await ensureCamp('baron');
  log.push('baron camp ' + JSON.stringify(camp)); flush();
  await record('aura_baron', async (step, cap) => {
    const r = await stealBaron();
    log.push('stealBaron ' + JSON.stringify(r)); flush();
    cap(`我方抢下纳什男爵 · ${r.killer ?? ''} 补刀 · ${clock(camp.t ?? 0)}`);
    for (let i = 0; i < 30 * 6; i++) {
      const txt = await G('(G.banner && (G.banner.current || G.banner.history) || {}).text || ""');
      const n = await G('G.jfx ? G.jfx.count : -1');
      if (txt) cap(`横幅「${txt}」 · 男爵光环 ×${n}`);
      await step(1, holdAt('G.world.jungle.camps.find(c=>c.def.kind===\'baron\').def.position[0]', 'G.world.jungle.camps.find(c=>c.def.kind===\'baron\').def.position[1]', 280, 1800));
      if (i === 45) await p.screenshot({ path: `${OUT}/screens/aura_baron.png` });
    }
    const after = await G(info);
    log.push('baron after ' + JSON.stringify(after)); flush();
  }, `${BANNER}/banner_steal_ally.mp4`);
}

// ---- 2. 元素亚龙层数光环（经典四系）----
{
  await G(park); await G(clearAuraState);
  const mid = await G(`(() => { const x=8000,z=8000; ${gatherBody(100, 'x', 'z', 140)} G.cam.locked=false; G.cam.dist=1300; G.lookAt(x,z); return {x,z}; })()`);
  const TYPES: { ty: string; zh: string }[] = [
    { ty: 'fire', zh: '炼狱亚龙' }, { ty: 'water', zh: '海洋亚龙' }, { ty: 'earth', zh: '山脉亚龙' }, { ty: 'air', zh: '云端亚龙' },
  ];
  await record('aura_drake', async (step, cap) => {
    for (const { ty, zh } of TYPES) {
      await G(`(() => { const J = G.world.jungle; J.dragons[100] = ['${ty}']; J.soul[100] = null; })()`);
      cap(`元素亚龙层数光环 · ${zh}（SRX_Drake_Buf）`);
      for (let i = 0; i < 30 * 2.5; i++) await step(1, holdAt('8000', '8000', 140, 1300));
      if (ty === 'fire') await p.screenshot({ path: `${OUT}/screens/aura_drake_infernal.png` });
      if (ty === 'air') await p.screenshot({ path: `${OUT}/screens/aura_drake_cloud.png` });
    }
    await G(`(() => { const J = G.world.jungle; J.dragons[100] = ['fire','water','earth']; J.soul[100] = null; })()`);
    cap('三层元素光环同在（炼狱 / 海洋 / 山脉）');
    for (let i = 0; i < 30 * 3; i++) await step(1, holdAt('8000', '8000', 140, 1300));
    await p.screenshot({ path: `${OUT}/screens/aura_drake_stacks.png` });
    const after = await G(info);
    log.push('drake after ' + JSON.stringify(after)); flush();
  });
}

// ---- 3. 龙魂 ----
{
  await G(park); await G(clearAuraState);
  await G(`(() => { const x=8000,z=8000; ${gatherBody(100, 'x', 'z', 140)} G.cam.locked=false; G.cam.dist=1300; G.lookAt(x,z); })()`);
  await record('aura_soul', async (step, cap) => {
    await G(`(() => { const J = G.world.jungle; J.dragons[100] = ['fire','water','earth','fire']; J.soul[100] = 'fire'; })()`);
    cap('经典四系龙魂：本包无持久 Soul_Buff，沿用炼狱 Drake_Buf');
    for (let i = 0; i < 30 * 3; i++) await step(1, holdAt('8000', '8000', 140, 1300));
    await p.screenshot({ path: `${OUT}/screens/aura_soul_infernal.png` });

    await G(`(() => { const J = G.world.jungle; J.dragons[100] = ['hextech','hextech','hextech','hextech']; J.soul[100] = 'hextech'; })()`);
    cap('海克斯科技龙魂 · SRE_Dragon_Hextech_Soul_Buff（层数无 Drake_Buf）');
    for (let i = 0; i < 30 * 4; i++) await step(1, holdAt('8000', '8000', 140, 1300));
    await p.screenshot({ path: `${OUT}/screens/aura_soul_hextech.png` });

    await G(`(() => { const J = G.world.jungle; J.dragons[100] = ['chemtech','chemtech','chemtech','chemtech']; J.soul[100] = 'chemtech'; })()`);
    cap('炼金科技龙魂 · Soul_Buff + 获得时 Persistent');
    for (let i = 0; i < 30 * 5; i++) await step(1, holdAt('8000', '8000', 140, 1300));
    await p.screenshot({ path: `${OUT}/screens/aura_soul_chemtech.png` });
    const after = await G(info);
    log.push('soul after ' + JSON.stringify(after)); flush();
  });
}

// ---- 4. 远古龙 ----
{
  await G(park); await G(clearAuraState);
  const camp = await ensureCamp('dragon', { elder: true });
  log.push('elder camp ' + JSON.stringify(camp)); flush();
  await record('aura_elder', async (step, cap) => {
    const r = await G(`(() => {
      const J = G.world.jungle; const c = J.camps.find(c => c.def.kind === 'dragon');
      const ms = (c.units || []).filter(u => u.alive);
      const k = G.world.champions().find(h => h.alive && h.team === 100 && h.ai.role === 'jungle') || G.player;
      if (!ms.length || !k) return { ok: false, why: 'no unit', n: ms.length, type: c && c.type };
      const home = (t) => { const n = G.world.units.find(u => u.kind==='nexus' && u.team===t); return n ? [n.x, n.z] : (t===100 ? [400, 400] : [14000, 14000]); };
      for (const h of G.world.champions()) { const [x,z] = home(h.team); h.x = h.px = x; h.z = h.pz = z; h.path = []; h.target = null; }
      const m = ms[ms.length - 1];
      k.x = k.px = m.x + 90; k.z = k.pz = m.z + 90;
      for (let i = 0; i < ms.length - 1; i++) G.world.kill(ms[i], k);
      G.world.kill(ms[ms.length - 1], k);
      const blu = G.world.champions().filter(h => h.team === 100 && h.alive);
      blu.forEach((h, i) => { const a = (i / blu.length) * Math.PI * 2; h.x = h.px = m.x + Math.cos(a)*260; h.z = h.pz = m.z + Math.sin(a)*260; h.path = []; h.target = null; });
      G.cam.locked = false; G.cam.dist = 1700; G.lookAt(m.x, m.z);
      const has = blu.map(h => ({ name: h.name, elder: h.buffs.some(b => b.kind==='monster' && b.data?.type==='elder') }));
      return { ok: true, killer: k.name, type: c.type, has, x: m.x, z: m.z };
    })()`);
    log.push('elder kill ' + JSON.stringify(r)); flush();
    cap(`远古巨龙光环 · ${r.killer ?? ''} 击杀 · Flames_Buff + 激活`);
    for (let i = 0; i < 30 * 6; i++) {
      const txt = await G('(G.banner && (G.banner.current || G.banner.history) || {}).text || ""');
      const n = await G('G.jfx ? G.jfx.count : -1');
      if (txt) cap(`横幅「${txt}」 · 远古龙光环 ×${n}`);
      await step(1, holdAt('G.world.jungle.camps.find(c=>c.def.kind===\'dragon\').def.position[0]', 'G.world.jungle.camps.find(c=>c.def.kind===\'dragon\').def.position[1]', 260, 1700));
      if (i === 45) await p.screenshot({ path: `${OUT}/screens/aura_elder.png` });
    }
    const after = await G(info);
    log.push('elder after ' + JSON.stringify(after)); flush();
  });
}

await b.close();
flush();
console.log('done', OUT);
