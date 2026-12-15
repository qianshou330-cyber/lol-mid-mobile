// M5 网格粒子 / 挂接网格验收：旧(?mesh=0) | 新 并排带声录屏。
// 用法：GAP_PORT=4230 npx tsx tools/shots/m5_mesh_primitives.ts <moveto|ezreal|hextech|malphite|all> <old|new|compose>
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { open } from './gap_lib';
import { SETUP } from './m5_skill_scene';

const TMP = '/tmp/m5mesh'; mkdirSync(TMP, { recursive: true });
const OUT = process.env.OUT ?? '/workspace/share/aram3d/M5/skill_vfx/mesh_primitives';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const PORT = process.env.GAP_PORT ?? '4230';
const FONT = '/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc';
const W = 960, H = 540;
const item = process.argv[2] ?? 'all';
const mode = process.argv[3] ?? 'new';
const ALL = ['moveto', 'ezreal', 'hextech', 'malphite'] as const;
const items = item === 'all' ? [...ALL] : [item];

const qBase = (extra: string, meshOff: boolean) => `capture=1&fog=0&${extra}${meshOff ? '&mesh=0' : ''}`;

const perfJs = `(() => {
  const r = [];
  for (let i = 0; i < 30; i++) { const t = performance.now(); G.step(1/30); r.push(performance.now() - t); }
  r.sort((a, b) => a - b);
  const st = G.svfx.frameStats || {};
  return { stepMsMedian: +r[15].toFixed(2), stepMsMax: +r[29].toFixed(2), meshMs: +((st.meshMs ?? 0).toFixed(2)), mesh: st.mesh ?? 0, attached: st.attached ?? 0, systems: G.svfx.systems.length, missing: [...(G.svfx.cache.missing || [])].filter(x => /mesh|Mesh|scb|Avatar|Attached/i.test(x) || x.includes('VfxPrimitive')).slice(0, 20) };
})()`;

async function recordMoveto(meshOff: boolean, tag: string) {
  const q = qBase('champ=Ezreal&map=map12&seed=1', meshOff);
  const R = await open(q, `${TMP}/moveto_${tag}`, W, H);
  await R.G('G.svfx.ready'); await R.G("G.svfx.preloadPack('controls')");
  await R.G('G.ff(8)'); await R.G('G.world.cmdStop(G.player)');
  await R.G('(() => { const P = G.player; G.cam.locked = false; G.cam.dist = 1400; G.lookAt(P.x, P.z); })()');
  await R.flush();
  const clicks: any[] = [];
  const pts = [[720, 280], [500, 360], [640, 420]];
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = pts[i];
    await R.p.mouse.move(x, y); await R.hold(0.15);
    R.cap(`右键移动落点 Cursor_Moveto（${i + 1}/3）· movement_indicator4.scb 绿箭头 + shockwavetrail001 圆环`, 1.8);
    await R.p.mouse.down({ button: 'right' }); await R.p.mouse.up({ button: 'right' });
    await R.p.mouse.move(x + 180, y + 120);
    // 原版圈寿命 0.2s（约 6 帧）、箭头 0.4s：第 1 / 3 / 6 / 12 帧
    for (const f of [1, 3, 6, 12]) {
      const prev = f === 1 ? 0 : f === 3 ? 1 : f === 6 ? 3 : 6;
      await R.hold((f - prev) / 30);
      await R.snap(`${TMP}/moveto_${tag}_c${i}_f${f}.png`);
    }
    await R.hold(0.7);
    clicks.push(await R.G('(() => { const m = window.__gap7 && window.__gap7.moveFx; return m && m.log ? m.log.at(-1) : null; })()'));
  }
  const perf = await R.G(perfJs);
  const missing = await R.G('[...(G.svfx.cache.missing||[])]');
  const res = await R.finish(`${TMP}/moveto_${tag}.mp4`);
  writeFileSync(`${TMP}/moveto_${tag}.json`, JSON.stringify({ item: 'moveto', tag, query: q, clicks, perf, missing, frames: res.frames, mix: res.mix }, null, 1));
  await R.b.close();
  return { perf, clicks };
}

async function recordEzreal(meshOff: boolean, tag: string) {
  const q = qBase('champ=Ezreal&map=map12&seed=1', meshOff);
  const R = await open(q, `${TMP}/ezreal_${tag}`, W, H);
  await R.G('G.svfx.ready'); if (!meshOff) await R.G('G.cfx.ready');
  const info = await R.G(SETUP('Ezreal', 650));
  const segs = [
    { id: 'E', label: '伊泽瑞尔 E 奥术跃迁 · Ezreal_E_Avatar 挂接网格（身上叠层）', sec: 2.6, at: 'G.__home2(); G.__cast("E", G.__foe.x, G.__foe.z, null)', keys: [0.12, 0.35, 0.7] },
    { id: 'R', label: '伊泽瑞尔 R 命中 · Ezreal_R_tar Avatar 挂接网格', sec: 3.2, at: 'G.__home2(); G.__cast("R")', keys: [0.3, 1.15, 1.55] },
  ];
  const outSegs: any[] = [];
  for (const s of segs) {
    const a = R.n(); await R.G(s.at); R.cap(s.label, s.sec + 0.3);
    const n = Math.round((s.sec + 0.3) * 30);
    for (let i = 0; i < n; i++) await R.frame();
    outSegs.push({ id: s.id, label: s.label, a, b: R.n(), keys: s.keys, log: meshOff ? null : await R.G('G.cfx.log.splice(0).map(l => ({ t: +l.t.toFixed(3), kind: l.kind, key: l.key, system: l.system, ok: l.ok }))') });
  }
  const perf = await R.G(perfJs);
  const missing = await R.G('[...(G.svfx.cache.missing||[])]');
  const res = await R.finish(`${TMP}/ezreal_${tag}.mp4`);
  writeFileSync(`${TMP}/ezreal_${tag}.json`, JSON.stringify({ item: 'ezreal', tag, query: q, setup: info, segs: outSegs, perf, missing, frames: res.frames, mix: res.mix }, null, 1));
  await R.b.close();
  return { perf, segs: outSegs };
}

async function recordHextech(meshOff: boolean, tag: string) {
  const q = qBase('map=map11&champ=Ezreal&role=jungle&autoplay&autolevel=1&blue=Ezreal,Malphite,Annie,LeeSin,Thresh&red=Garen,Sejuani,Katarina,Vayne,Lux&seed=3', meshOff);
  const R = await open(q, `${TMP}/hextech_${tag}`, W, H);
  await R.G('G.svfx.ready'); if (!meshOff) await R.G('G.jfx && G.jfx.ready');
  await R.G('G.ff(8)');
  await R.G(`(() => {
    const J = G.world.jungle; J.dragons[100] = ['hextech','hextech','hextech','hextech']; J.soul[100] = 'hextech';
    const home = G.world.units.find(u => u.kind==='nexus' && u.team===100);
    const x = (home?home.x:400)+400, z = (home?home.z:400)+400;
    const cs = G.world.champions().filter(h => h.alive && h.team===100);
    cs.forEach((h, i) => { const a = (i/Math.max(1,cs.length))*Math.PI*2; h.x=h.px=x+Math.cos(a)*140; h.z=h.pz=z+Math.sin(a)*140; h.path=[]; h.target=null; });
    const nex = G.world.units.find(u => u.kind==='nexus' && u.team===200);
    const fx = nex?nex.x:14000, fz = nex?nex.z:14000;
    for (const h of G.world.champions().filter(h => h.team===200)) { h.x=h.px=fx; h.z=h.pz=fz; h.path=[]; }
    G.cam.locked=false; G.cam.dist=1300; G.lookAt(x, z);
  })()`);
  await R.flush();
  const hold = `(() => {
    const J = G.world.jungle; J.soul[100] = 'hextech';
    const cs = G.world.champions().filter(h => h.alive && h.team===100);
    if (!cs.length) return;
    const cx = cs.reduce((s,h)=>s+h.x,0)/cs.length, cz = cs.reduce((s,h)=>s+h.z,0)/cs.length;
    cs.forEach((h, i) => { const a = (i/Math.max(1,cs.length))*Math.PI*2; h.x=h.px=cx+Math.cos(a)*140; h.z=h.pz=cz+Math.sin(a)*140; h.path=[]; h.target=null; });
    G.lookAt(cx, cz);
  })()`;
  R.cap('海克斯龙魂 Avatar · SRE_Dragon_Hextech_Soul_Buff 挂接网格（color-hold 叠在身上）', 3.6);
  await R.hold(1.2, hold);
  await R.snap(`${TMP}/hextech_${tag}_t1.png`);
  await R.hold(1.2, hold);
  await R.snap(`${TMP}/hextech_${tag}_t2.png`);
  await R.hold(1.2, hold);
  const log = await R.G('G.jfx ? G.jfx.log.slice(-12) : []');
  const perf = await R.G(perfJs);
  const missing = await R.G('[...(G.svfx.cache.missing||[])]');
  const res = await R.finish(`${TMP}/hextech_${tag}.mp4`);
  writeFileSync(`${TMP}/hextech_${tag}.json`, JSON.stringify({ item: 'hextech', tag, query: q, log, perf, missing, frames: res.frames, mix: res.mix }, null, 1));
  await R.b.close();
  return { perf, log };
}

async function recordMalphite(meshOff: boolean, tag: string) {
  const q = qBase('champ=Malphite&map=map12&seed=1', meshOff);
  const R = await open(q, `${TMP}/malphite_${tag}`, W, H);
  await R.G('G.svfx.ready'); if (!meshOff) await R.G('G.cfx.ready');
  const info = await R.G(SETUP('Malphite', 360));
  const a = R.n();
  await R.G('G.__home2(); G.__cast("R", G.__foe.x, G.__foe.z, null)');
  R.cap('墨菲特 R 蛮横冲撞 · Malphite_R_cas_trail malphite_base_r_dustring.scb 尘圈', 3.2);
  const n = Math.round(3.5 * 30);
  for (let i = 0; i < n; i++) await R.frame();
  const segs = [{ id: 'R', label: 'Malphite R dustring', a, b: R.n(), keys: [0.2, 0.55, 1.2], log: meshOff ? null : await R.G('G.cfx.log.splice(0).map(l => ({ t: +l.t.toFixed(3), kind: l.kind, key: l.key, system: l.system, ok: l.ok }))') }];
  const perf = await R.G(perfJs);
  const missing = await R.G('[...(G.svfx.cache.missing||[])]');
  const res = await R.finish(`${TMP}/malphite_${tag}.mp4`);
  writeFileSync(`${TMP}/malphite_${tag}.json`, JSON.stringify({ item: 'malphite', tag, query: q, setup: info, segs, perf, missing, frames: res.frames, mix: res.mix }, null, 1));
  await R.b.close();
  return { perf, segs };
}

const rec = { moveto: recordMoveto, ezreal: recordEzreal, hextech: recordHextech, malphite: recordMalphite };

function compose(name: string, keys: number[], labelOld = '旧 ?mesh=0', labelNew = '新 网格粒子') {
  const o = `${TMP}/${name}_old.mp4`, n = `${TMP}/${name}_new.mp4`;
  if (!existsSync(o) || !existsSync(n)) throw new Error('缺少 ' + name + ' 旧/新视频');
  const lab = (t: string) => `drawtext=fontfile=${FONT}:text='${t}':x=16:y=h-44:fontsize=22:fontcolor=white:box=1:boxcolor=black@0.55:boxborderw=6`;
  const out = `${OUT}/${name}.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', o, '-i', n,
    '-filter_complex', `[0:v]${lab(labelOld)}[l];[1:v]${lab(labelNew)}[r];[l][r]hstack=inputs=2[v]`,
    '-map', '[v]', '-map', '1:a?', '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', out]);
  const tiles: string[] = [];
  for (const [i, sec] of keys.entries()) {
    const t = sec.toFixed(3); const pth = `${TMP}/kf_${name}_${i}.png`;
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', t, '-i', o, '-ss', t, '-i', n,
      '-filter_complex', `[0:v]${lab('旧')}[l];[1:v]${lab('新')}[r];[l][r]hstack=inputs=2`, '-frames:v', '1', pth]);
    tiles.push(pth);
  }
  if (tiles.length) execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...tiles.flatMap(x => ['-i', x]), '-filter_complex', `vstack=inputs=${tiles.length}`, `${OUT}/keyframes/${name}.jpg`]);
  console.log('composed', out);
}

if (mode === 'compose') {
  if (items.includes('moveto')) compose('moveto', [0.2, 0.3, 0.4, 1.0]); // first click ~0.15 hold then frames
  if (items.includes('ezreal')) compose('ezreal', [0.2, 0.5, 3.0, 4.4]);
  if (items.includes('hextech')) compose('hextech', [0.4, 1.2, 2.4]);
  if (items.includes('malphite')) compose('malphite', [0.25, 0.55, 1.2]);
} else {
  const meshOff = mode === 'old';
  const tag = meshOff ? 'old' : 'new';
  for (const it of items) {
    console.log('record', it, tag);
    const r = await rec[it as keyof typeof rec](meshOff, tag);
    console.log(it, tag, JSON.stringify(r.perf ?? r));
  }
}
