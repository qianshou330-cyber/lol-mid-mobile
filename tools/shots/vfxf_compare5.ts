// T-21 第三批（vfx/faithful2）修前 / 修后对比：12 位英雄普攻暴击命中 + 阿狸 W 移速 Ahri_Q_Speed + 艾希 Q 出手 + 赵信 R 出手。
// 修前 = ?vfxf=0（= master 行为：这些槽「未接」）；修后 = 默认。同种子、同镜头、同一时间轴逐帧步进；场景复用 m5_skill_scene 的 SETUP（只钉位置 / 调 tryCast，不改模拟代码）。
// 李青暴击段：录屏页面里把 G.player.critChance 设成 1（只在录屏页里改单位属性，src/game 不改；两侧相同，模拟逐帧一致）。
// 用法：GAP_PORT=4282 npx tsx tools/shots/vfxf_compare5.ts rec <英雄> <before|after>；compose <英雄>
import { writeFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { open } from './gap_lib';
import { SETUP, type Seg } from './m5_skill_scene';
const TMP = '/tmp/vfxf5'; mkdirSync(TMP, { recursive: true });
const OUT = process.env.OUT ?? '/workspace/share/aram3d/M5/skill_vfx_faithful/compare5';
const MELEE = new Set(['Darius', 'Malphite', 'XinZhao', 'Braum', 'Amumu', 'Yasuo']);
const FOE: Record<string, number> = new Proxy({}, { get: (_t, k: string) => (MELEE.has(k) ? 380 : 650) });
const LEAD = 0.4, W = 960, H = 540;
const crit = (sec: number) => Array.from({ length: Math.floor(sec / 0.3) }, (_, i) => ({ t: i * 0.3, js: 'G.player.critChance = 1' }));
const CRITKEY: Record<string, string> = { Annie: 'Annie_BA_crit_tar', Ezreal: 'Ezreal_BA_crit_tar', Darius: 'Darius_BA_Crit', Malphite: 'Malphite_BA_tar_crit_01', Yasuo: 'Yasuo_BA_Crit_hit_01', Lux: 'Lux_BA_tar_crit', XinZhao: 'XinZhao_BA_Crit_Tar', Vayne: 'Vayne_BA_crit_tar', Braum: 'Braum_BA_hit_crit_tar', Caitlyn: 'Caitlyn_BA_Crit_tar', Amumu: 'Amumu_BA_tar_crit', Soraka: 'Soraka_BA_crit_tar' };
const critSeg = (c: string): Seg => ({ id: 'CRIT', label: `${c} 普攻暴击命中（${CRITKEY[c]}；录屏页 critChance=1）`, sec: 3.6, keys: [0.5, 0.9, 2.1], at: 'G.player.critChance = 1; G.__home2(); G.__atk(true)', mid: [...crit(3.0), { t: 3.0, js: 'G.__atk(false)' }] });
const SEGS4: Record<string, Seg[]> = {
  Ahri: [{ id: 'W', label: '阿狸 W 狐火（移速期间 Ahri_Q_Speed @ C_Buffbone_Glb_Center_Loc）', sec: 3.6, keys: [0.4, 1.0, 2.0], at: 'G.__home2(); G.__cast("W")' }],
  Ashe: [{ id: 'Q', label: '艾希 Q 射手的专注（出手 Ashe_Q_Buf_attack @ C_Buffbone_GLB_Layout_Loc，Spell1 动画事件）', sec: 3.0, keys: [0.2, 0.5, 1.0], at: 'G.__home2(); G.__cast("Q")' }],
  XinZhao: [critSeg('XinZhao'), { id: 'R', label: '赵信 R 新月守卫（出手 XinZhao_R_Cas @ C_Buffbone_GLB_Layout_Loc，Spell4 动画事件）', sec: 3.4, keys: [0.2, 0.6, 1.2], at: 'G.__home2(); G.__cast("R")' }],
  ...Object.fromEntries(Object.keys(CRITKEY).filter(c => c !== 'XinZhao').map(c => [c, [critSeg(c)]])),
};
const [a1, a2, a3] = process.argv.slice(2);
if (a1 === 'rec') {
  const champ = a2, mode = a3; const q = `capture=1&champ=${champ}&fog=0&seed=1${mode === 'before' ? '&vfxf=0' : ''}`;
  const R = await open(q, `${TMP}/${champ}_${mode}`, W, H);
  await R.G('G.svfx.ready'); await R.G('G.cfx.ready');
  const vf = await R.G(`(async () => (await import('/src/render/vfx/runtime.ts')).VFXF)()`); console.log('VFXF =', vf);
  if ((mode === 'before') === vf) throw new Error('VFXF 与模式不符');
  const info = await R.G(SETUP(champ, FOE[champ])); console.log(champ, mode, info);
  const segs: any[] = [];
  for (const s of SEGS4[champ]) {
    const a = R.n(); const t0 = await R.G('G.world.time'); await R.G(s.at); R.cap(`${mode === 'before' ? '修前' : '修后'} · ${s.label}`, s.sec + LEAD);
    const n = Math.round((s.sec + LEAD) * 30); const mids = [...(s.mid ?? [])];
    for (let i = 0; i < n; i++) { for (const m of mids.filter(m => Math.round(m.t * 30) === i)) await R.G(m.js); await R.frame(); }
    const log = await R.G('G.cfx.log.splice(0).map(l => ({ t: +l.t.toFixed(3), kind: l.kind, key: l.key, system: l.system, sound: l.sound, ok: l.ok }))');
    const trig = log.find((l: any) => /attackCritHit|buff:ms|faithfulQcas|faithfulRcas/.test(l.kind)); if (mode === 'after' && trig) { const rel = Math.max(0.15, trig.t - t0); s.keys = [Math.max(0.05, +(rel - 0.3).toFixed(2)), +rel.toFixed(2), +(rel + 0.5).toFixed(2)]; }
    const hp = await R.G('({ foeHp: Math.round(G.__foe.hp), meMp: Math.round(G.player.mp), crits: 0 })');
    segs.push({ id: s.id, label: s.label, a, b: R.n(), keys: s.keys, log, hp, trig: trig ?? null, t0 }); console.log(champ, mode, s.id, R.n(), JSON.stringify(log.filter((l: any) => /faithful|Crit|buff:ms/.test(l.kind))));
  }
  const missing = await R.G('[...G.svfx.cache.missing]');
  const res = await R.finish(`${TMP}/${champ}_${mode}.mp4`);
  writeFileSync(`${TMP}/${champ}_${mode}.json`, JSON.stringify({ champ, mode, query: q, seed: 1, setup: info, segs, frames: res.frames, missing, audioLog: res.audioLog }, null, 1));
  await R.b.close();
} else if (a1 === 'compose') {
  const champ = a2, dir = `${OUT}/${champ.toLowerCase()}`; mkdirSync(`${dir}/keyframes`, { recursive: true });
  const B = JSON.parse(readFileSync(`${TMP}/${champ}_before.json`, 'utf8')), A = JSON.parse(readFileSync(`${TMP}/${champ}_after.json`, 'utf8'));
  const font = '/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc';
  const slotName: Record<string, string> = { CRIT: '普攻暴击', W: 'W', Q: 'Q', R: 'R' };
  const lab = (t: string) => `drawtext=fontfile=${font}:text='${t}':x=16:y=16:fontsize=28:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=6`;
  const keyOverride: Record<string, number> = process.env.KEY ? JSON.parse(process.env.KEY) : {};
  const parts: string[] = []; const tl: any[] = [];
  for (const [i, s] of A.segs.entries()) {
    const so = B.segs[i]; if (so.a !== s.a || so.b !== s.b) throw new Error('段帧号不一致 ' + s.id);
    const ss = (s.a / 30).toFixed(3), d = ((s.b - s.a) / 30).toFixed(3), part = `${TMP}/${champ}_part_${s.id}.mp4`; parts.push(part);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', ss, '-t', d, '-i', `${TMP}/${champ}_before.mp4`, '-ss', ss, '-t', d, '-i', `${TMP}/${champ}_after.mp4`,
      '-filter_complex', `[0:v]${lab('修前 ?vfxf=0（未接） · ' + slotName[s.id])}[l];[1:v]${lab('修后 · ' + slotName[s.id])}[r];[l][r]hstack=inputs=2[v]`, '-map', '[v]', '-map', '1:a', '-c:v', 'libx264', '-crf', '24', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', part]);
    const keys: number[] = s.keys; const pick = keyOverride[s.id] ?? keys[1];
    for (const [j, k] of keys.map((k, j) => [j, k] as [number, number])) {
      const f = Math.max(s.a, Math.min(s.b - 1, Math.round(s.a + k * 30))), t = (f / 30).toFixed(3);
      for (const m of ['before', 'after']) {
        const p = `${dir}/keyframes/${champ}_${s.id}_${j}_${m}.jpg`;
        execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', t, '-i', `${TMP}/${champ}_${m}.mp4`, '-vf', lab(`${m === 'before' ? '修前 ?vfxf=0' : '修后'} · ${slotName[s.id]} · t=${k.toFixed(2)}s`), '-frames:v', '1', '-q:v', '3', p]);
      }
    }
    tl.push({ id: s.id, start: +tl.reduce((x, y) => x + y.dur, 0).toFixed(2), dur: +(Number(d)).toFixed(2), key: pick, keysAll: keys, label: s.label });
  }
  writeFileSync(`${TMP}/${champ}_list.txt`, parts.map(p => `file '${p}'`).join('\n'));
  const out = `${dir}/${champ}_before_after.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', `${TMP}/${champ}_list.txt`, '-c', 'copy', '-movflags', '+faststart', out]);
  writeFileSync(`${dir}/${champ}_timeline.json`, JSON.stringify(tl, null, 1)); console.log(out, JSON.stringify(tl.map(t => [t.id, t.start, t.dur])));
}
