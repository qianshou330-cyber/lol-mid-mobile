// vfx/faithful 修前 / 修后 对比（Lux / Jinx / Yasuo，普攻 + Q/W/E/R）：同种子、同镜头、同一时间轴逐帧步进。
// 修前 = ?vfxf=0（关掉本分支全部新行为 = b0fb5e9 的原版 VFX 定义运行时）；修后 = 默认。
// 用法：GAP_PORT=4281 npx tsx tools/shots/vfxf_compare3.ts rec <英雄> <before|after>     → /tmp/vfxf3/<英雄>_<模式>.mp4 + .json
//       GAP_PORT=4281 npx tsx tools/shots/vfxf_compare3.ts compose <英雄>                  → $OUT/<英雄小写>/<英雄>_before_after.mp4 + keyframes/
// 场景复用 m5_skill_scene（只在页面里钉位置、调 tryCast，不改模拟）。声音取修后一侧。每段 = 一个技能槽，画面左「修前」右「修后」。
import { writeFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { open } from './gap_lib';
import { SETUP, SEGS } from './m5_skill_scene';
const TMP = '/tmp/vfxf3'; mkdirSync(TMP, { recursive: true });
const OUT = process.env.OUT ?? '/workspace/share/aram3d/M5/skill_vfx_faithful/compare3';
const FOE: Record<string, number> = { Lux: 650, Yasuo: 380, Jinx: 650 };
const SLOTS = ['BA', 'Q', 'W', 'E', 'R'];
const LEAD = 0.4, W = 960, H = 540;
// 普攻段拉长到 4.4s（至少 2 下）；关键帧秒数（相对段起点，含 LEAD 之外的脚本时间）可用 KEY 环境变量 JSON 覆盖
const BA_SEC = 4.4;
const segsOf = (champ: string) => SLOTS.map(id => { const s = SEGS[champ].find(x => x.id === id)!; return id === 'BA' ? { ...s, sec: BA_SEC, mid: [{ t: BA_SEC - 0.4, js: 'G.__atk(false)' }] } : s; });
const [a1, a2, a3] = process.argv.slice(2);
if (a1 === 'rec') {
  const champ = a2, mode = a3; const q = `capture=1&champ=${champ}&fog=0&seed=1${mode === 'before' ? '&vfxf=0' : ''}`;
  const R = await open(q, `${TMP}/${champ}_${mode}`, W, H);
  await R.G('G.svfx.ready'); await R.G('G.cfx.ready');
  const vf = await R.G(`(async () => (await import('/src/render/vfx/runtime.ts')).VFXF)()`); console.log('VFXF =', vf);
  if ((mode === 'before') === vf) throw new Error('VFXF 与模式不符');
  const info = await R.G(SETUP(champ, FOE[champ])); console.log(champ, mode, info);
  const segs: any[] = [];
  for (const s of segsOf(champ)) {
    const a = R.n(); await R.G(s.at); R.cap(`${mode === 'before' ? '修前' : '修后'} · ${s.label}`, s.sec + LEAD);
    const n = Math.round((s.sec + LEAD) * 30); const mids = [...(s.mid ?? [])];
    for (let i = 0; i < n; i++) { for (const m of mids.filter(m => Math.round(m.t * 30) === i)) await R.G(m.js); await R.frame(); }
    const log = await R.G('G.cfx.log.splice(0).map(l => ({ t: +l.t.toFixed(3), kind: l.kind, key: l.key, system: l.system, sound: l.sound, ok: l.ok }))');
    const hp = await R.G('({ foeHp: Math.round(G.__foe.hp), allyHp: Math.round(G.__ally?.hp ?? 0), meMp: Math.round(G.player.mp) })');
    segs.push({ id: s.id, label: s.label, a, b: R.n(), keys: s.keys, log, hp }); console.log(champ, mode, s.id, R.n());
  }
  const missing = await R.G('[...G.svfx.cache.missing]');
  const res = await R.finish(`${TMP}/${champ}_${mode}.mp4`);
  writeFileSync(`${TMP}/${champ}_${mode}.json`, JSON.stringify({ champ, mode, query: q, seed: 1, setup: info, segs, frames: res.frames, missing, audioLog: res.audioLog }, null, 1));
  await R.b.close();
} else if (a1 === 'compose') {
  const champ = a2, dir = `${OUT}/${champ.toLowerCase()}`; mkdirSync(`${dir}/keyframes`, { recursive: true });
  const B = JSON.parse(readFileSync(`${TMP}/${champ}_before.json`, 'utf8')), A = JSON.parse(readFileSync(`${TMP}/${champ}_after.json`, 'utf8'));
  const font = '/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc';
  const slotName: Record<string, string> = { BA: '普攻', Q: 'Q', W: 'W', E: 'E', R: 'R' };
  const lab = (t: string) => `drawtext=fontfile=${font}:text='${t}':x=16:y=16:fontsize=28:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=6`;
  const keyOverride: Record<string, number> = process.env.KEY ? JSON.parse(process.env.KEY) : {};
  const parts: string[] = []; const tl: any[] = [];
  const keyDir = `${TMP}/kf_${champ}`; rmSync(keyDir, { recursive: true, force: true }); mkdirSync(keyDir, { recursive: true });
  for (const [i, s] of A.segs.entries()) {
    const so = B.segs[i]; if (so.a !== s.a || so.b !== s.b) throw new Error('段帧号不一致 ' + s.id);
    const ss = (s.a / 30).toFixed(3), d = ((s.b - s.a) / 30).toFixed(3), part = `${TMP}/${champ}_part_${s.id}.mp4`; parts.push(part);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', ss, '-t', d, '-i', `${TMP}/${champ}_before.mp4`, '-ss', ss, '-t', d, '-i', `${TMP}/${champ}_after.mp4`,
      '-filter_complex', `[0:v]${lab('修前 ?vfxf=0 · ' + slotName[s.id])}[l];[1:v]${lab('修后 · ' + slotName[s.id])}[r];[l][r]hstack=inputs=2[v]`, '-map', '[v]', '-map', '1:a', '-c:v', 'libx264', '-crf', '24', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', part]);
    // 关键帧：每槽修前 / 修后各一张 jpg（带标注）；keys[1] 是对准特效峰值的秒数（SEGS 标注），可用 KEY={"Q":0.7} 覆盖；同时导出该段全部 keys 到 TMP 供挑选
    const keys: number[] = s.keys ?? [0.25, 0.5, 0.75];
    const pick = keyOverride[s.id] ?? keys[1];
    for (const [j, k] of [...keys.map((k, j) => [j, k] as [number, number]), [9, pick] as [number, number]]) {
      const f = Math.max(s.a, Math.min(s.b - 1, Math.round(s.a + k * 30))), t = (f / 30).toFixed(3);
      for (const m of ['before', 'after']) {
        const p = j === 9 ? `${dir}/keyframes/${champ}_${s.id}_${m}.jpg` : `${keyDir}/${s.id}_${j}_${m}.jpg`;
        execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', t, '-i', `${TMP}/${champ}_${m}.mp4`, '-vf', lab(`${m === 'before' ? '修前 ?vfxf=0' : '修后'} · ${slotName[s.id]} · t=${k.toFixed(2)}s`), '-frames:v', '1', '-q:v', '3', p]);
      }
    }
    tl.push({ id: s.id, start: +(parts.length === 1 ? 0 : tl.reduce((x, y) => x + y.dur, 0)).toFixed(2), dur: +(Number(d)).toFixed(2), key: pick, keysAll: keys, label: s.label });
  }
  writeFileSync(`${TMP}/${champ}_list.txt`, parts.map(p => `file '${p}'`).join('\n'));
  const out = `${dir}/${champ}_before_after.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', `${TMP}/${champ}_list.txt`, '-c', 'copy', '-movflags', '+faststart', out]);
  writeFileSync(`${TMP}/${champ}_timeline.json`, JSON.stringify(tl, null, 1)); console.log(out, JSON.stringify(tl.map(t => [t.id, t.start, t.dur])));
}
