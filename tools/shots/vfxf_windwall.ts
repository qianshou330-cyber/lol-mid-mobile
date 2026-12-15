// vfx/faithful 亚索 W 风墙试点：修前 / 修后同一镜头同一种子录屏 + 关键帧。
// 用法：GAP_PORT=4281 npx tsx tools/shots/vfxf_windwall.ts rec <标签> [额外 query，如 &vfxf=0]   → /tmp/vfxf/<标签>.mp4 + .json（关键时刻帧号）
//       GAP_PORT=4281 npx tsx tools/shots/vfxf_windwall.ts compose <修前标签> <修后标签>        → $OUT/windwall_before_after.mp4 + keyframes/
// 场景：m5_skill_scene 的 SETUP（种子 1，亚索 W 5 级，敌方安妮钉在前方 700）。只在页面里调 tryCast / 钉位置，不改模拟代码。
// 段 1：我方视角（skin0 Yasuo_W_windwall5），0.3s 施放；1.8s / 2.6s 敌方伊泽瑞尔 Q 打向亚索 → 被墙挡下（模拟 world.ts 风墙挡弹道）。
// 段 2：敌方视角（viewerTeam=200 → Yasuo_W_windwall_enemy_05）。段 3：红方皮肤 Skin1（yasuo_skin01_w_windwall5，只播视觉，不进模拟）。
// 盒子没有显卡：SwiftShader 软件渲染逐帧步进 G.step(1/30) 再截图，成片仍是 30fps 实时时间轴。
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { open } from './gap_lib';
import { SETUP } from './m5_skill_scene';
const TMP = '/tmp/vfxf'; mkdirSync(TMP, { recursive: true });
const OUT = process.env.OUT ?? '/workspace/share/aram3d/M5/skill_vfx_faithful';
const [cmd, a2, a3] = process.argv.slice(2);
const FPS = 30;
type Mark = { id: string; label: string; f: number };
if (cmd === 'rec') {
  const tag = a2, extra = a3 ?? '';
  const R = await open(`capture=1&champ=Yasuo&fog=0&seed=1${extra}`, `${TMP}/${tag}`, 1280, 720);
  await R.G('G.svfx.ready'); await R.G('G.cfx.ready');
  console.log(await R.G(SETUP('Yasuo', 700)));
  // 敌方伊泽瑞尔挪到安妮旁边（钉住），用来打 Q 撞墙
  await R.G(`(() => { const W = G.world; const ez = W.units.find(u => u.kind === 'champion' && u.team === 200 && u.def.id === 'Ezreal'); const p = G.__pins.find(q => q.u === ez); const f = G.__foe; p.x = f.x + 60; p.z = f.z + 90; ez.x = ez.px = p.x; ez.z = ez.pz = p.z; G.__ez = ez;
    G.__ezQ = () => G.__sim(() => { const me = G.player; ez.spells[0].cd = 0; ez.mp = ez.maxMp; ez.castLock = 0; ez.windup = null; return G.__SP.tryCast(W, ez, 'Q', { x: me.x, z: me.z, unit: me }); });
    G.__wallC = () => { const me = G.player; return [me.x + Math.sin(me.face) * 200, me.z + Math.cos(me.face) * 200]; };
    G.__blk = []; const W2 = W; const st = W2.step.bind(W2); W2.step = (dt, th) => { const before = W2.projectiles.filter(p => p.alive && p.owner === ez); st(dt, th); for (const p of before) if (!p.alive && W2.walls.length) G.__blk.push({ t: W2.time, x: p.x, z: p.z }); };
    return true; })()`);
  const marks: Mark[] = []; let nBlk = 0;
  const cam = async () => { await R.G(`(() => { G.__home2(); const c = G.__wallC(); G.cam.locked = false; G.cam.dist = 1250; G.lookAt(c[0], c[1] + 40); })()`); };
  const run = async (sec: number, ev: { t: number; js: string; mark?: [string, string] }[], keys: { t: number; id: string; label: string }[]) => {
    const n0 = R.n(); const n = Math.round(sec * FPS);
    for (let i = 0; i < n; i++) {
      for (const e of ev.filter(e => Math.round(e.t * FPS) === i)) { await R.G(e.js); }
      for (const k of keys.filter(k => Math.round(k.t * FPS) === i)) marks.push({ id: k.id, label: k.label, f: R.n() });
      await R.frame();
      const nb = await R.G('G.__blk.length'); if (nb > nBlk) { nBlk = nb; marks.push({ id: `k4_block${nb}`, label: '被投射物挡住', f: R.n() - 1 }); }
    }
    return [n0, R.n()];
  };
  // 段 1
  await cam(); R.cap('亚索 W 风之障壁 5 级（我方视角 skin0）· 1.8s/2.6s 敌方伊泽瑞尔 Q 撞墙', 6.0);
  const s1 = await run(6.0, [{ t: 0.3, js: 'G.__cast("W")' }, { t: 1.8, js: 'G.__ezQ()' }, { t: 2.6, js: 'G.__ezQ()' }],
    [{ t: 0.3 + 2 / 30, id: 'k1_cast', label: '施放瞬间' }, { t: 0.75, id: 'k2_grow', label: '展开中' }, { t: 1.6, id: 'k3_stable', label: '稳定' }, { t: 4.2, id: 'k5_fade', label: '消散' }]);
  const blk = await R.G('G.__blk'); console.log('blocked', blk);
  // 段 2：敌方视角
  await R.G('G.__vt = G.cfx.viewerTeam; G.cfx.viewerTeam = () => 200');
  await R.frame(); await R.frame();
  await cam(); R.cap('敌方视角（viewerTeam=200 → Yasuo_W_windwall_enemy_05）', 4.6);
  const s2 = await run(4.6, [{ t: 0.3, js: 'G.__cast("W")' }], [{ t: 1.6, id: 'k6_enemy', label: '敌方视角 稳定' }]);
  await R.G('G.cfx.viewerTeam = G.__vt');
  // 段 3：红方皮肤 Skin1（视觉直播，不进模拟）
  await cam(); R.cap('红方皮肤 Skin1：yasuo_skin01_w_windwall5（只播视觉）', 4.6);
  // 修后（champFx 有 wallRecs 且没带 vfxf=0）按 champFx.yasuoW 的新做法播：bin 移动参数从施法点推到 200、到期 stop()；修前 / vfxf=0 保持原来的 0.4 秒淡出
  const s3 = await run(4.6, [{ t: 0.3, js: `(() => { const me = G.player; const c = G.__wallC(); const f = me.face;
    if (!G.cfx.wallRecs || /vfxf=0/.test(location.search)) { G.cfx.play('Yasuo', 'Yasuo_W_windwall5', 'Wwall', G.cfx.at(c[0], c[1], 0, f), { untilStopped: true, duration: 4, end: 'fade', fadeOut: 0.4, team: 200 }); return; }
    const t0 = G.cfx.time, tm = 840 / 1200;
    const dAt = t => t <= tm ? 850 * t - 600 * t * t : 850 * tm - 600 * tm * tm + 10 * (t - tm);
    G.cfx.play('Yasuo', 'Yasuo_W_windwall5', 'Wwall', () => { const d = Math.min(200, dAt(G.cfx.time - t0)); const px = c[0] - Math.sin(f) * (200 - d), pz = c[1] - Math.cos(f) * (200 - d); return G.cfx.at(px, pz, 0, f)(); }, { untilStopped: true, duration: 4, end: 'stop', team: 200 }); })()` }], [{ t: 1.6, id: 'k7_skin1', label: '红方皮肤 稳定' }]);
  const missing = await R.G('[...G.svfx.cache.missing]');
  const log = await R.G('G.cfx.log.map(l => ({ t: +l.t.toFixed(3), kind: l.kind, key: l.key, system: l.system, sound: l.sound, ok: l.ok }))');
  const res = await R.finish(`${TMP}/${tag}.mp4`);
  writeFileSync(`${TMP}/${tag}.json`, JSON.stringify({ tag, extra, segs: { s1, s2, s3 }, marks, blk, missing, log, frames: res.frames, audioLog: res.audioLog }, null, 1));
  await R.b.close();
} else if (cmd === 'compose') {
  const A = JSON.parse(readFileSync(`${TMP}/${a2}.json`, 'utf8')), B = JSON.parse(readFileSync(`${TMP}/${a3}.json`, 'utf8'));
  mkdirSync(`${OUT}/keyframes`, { recursive: true });
  const font = '/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc';
  const lab = (t: string) => `drawtext=fontfile=${font}:text='${t}':x=16:y=h-44:fontsize=24:fontcolor=white:box=1:boxcolor=black@0.55:boxborderw=6`;
  const out = `${OUT}/windwall_before_after.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', `${TMP}/${a2}.mp4`, '-i', `${TMP}/${a3}.mp4`, '-filter_complex', `[0:v]${lab('修前 b0fb5e9')}[l];[1:v]${lab('修后 vfx/faithful')}[r];[l][r]hstack=inputs=2[v]`, '-map', '[v]', '-map', '1:a?', '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-shortest', out]);
  for (const v of [[a2, 'before'], [a3, 'after']]) execFileSync('cp', [`${TMP}/${v[0]}.mp4`, `${OUT}/windwall_${v[1]}.mp4`]);
  const picks: Mark[] = [...B.marks];
  for (const m of picks) {
    const t = (m.f / 30).toFixed(3); const p = `${OUT}/keyframes/${m.id}.jpg`;
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', t, '-i', `${TMP}/${a2}.mp4`, '-ss', t, '-i', `${TMP}/${a3}.mp4`, '-filter_complex', `[0:v]${lab('修前 ' + m.label)}[l];[1:v]${lab('修后 ' + m.label)}[r];[l][r]hstack=inputs=2`, '-frames:v', '1', '-q:v', '3', p]);
    console.log(p);
  }
}
