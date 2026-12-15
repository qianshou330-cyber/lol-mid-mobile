// M5 英雄技能特效 旧｜新 对照录屏：同一 ?seed=、同一脚本，分别以 ?fx=old 和默认（原版定义）各录一遍整条时间线（带原版声音），
// 再按段切开左右拼接（声音取新特效那一侧：原版音效 = GameSound 的 audio_map 事件 + 系统自带 soundOnCreate）。
// 用法：GAP_PORT=4230 npx tsx tools/shots/m5_skill_vfx.ts <Lux|Yasuo|Jinx|Garen|Darius|Annie|Ezreal|Ashe|Malphite|MasterYi|Soraka|Ahri|Teemo|Caitlyn|Vayne|Thresh|Morgana|Braum|Lucian|XinZhao|LeeSin|Zed|Katarina|Sejuani|Amumu> <old|new>   → /tmp/m5sk/<英雄>_<模式>.mp4 + .json（各段起止帧）
//       GAP_PORT=4230 npx tsx tools/shots/m5_skill_vfx.ts compose <英雄>             → $OUT/<英雄>_<段>.mp4 + keyframes/
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { open } from './gap_lib';
import { SETUP, SEGS } from './m5_skill_scene';
const TMP = '/tmp/m5sk'; mkdirSync(TMP, { recursive: true });
const OUT = process.env.OUT ?? '/workspace/share/aram3d/M5/skill_vfx';
const SEED = Number(process.env.SEED ?? 1);
const FOE: Record<string, number> = { Lux: 650, Yasuo: 380, Jinx: 650, Garen: 300, Darius: 360, Annie: 650, Ezreal: 650, Ashe: 650, Malphite: 360, MasterYi: 300, Soraka: 650, Ahri: 480, Teemo: 500, Caitlyn: 700, Vayne: 380, Thresh: 450, Morgana: 620, Braum: 500, Lucian: 650, XinZhao: 360, LeeSin: 520, Zed: 550, Katarina: 500, Sejuani: 550, Amumu: 350 };
const LEAD = 0.4;
const [a1, a2] = process.argv.slice(2);
if (a1 !== 'compose') {
  const champ = a1, mode = a2; const q = `capture=1&champ=${champ}&fog=0&seed=${SEED}${mode === 'old' ? '&fx=old' : ''}`;
  const R = await open(q, `${TMP}/${champ}_${mode}`, 960, 540);
  await R.G('G.svfx.ready'); if (mode !== 'old') await R.G('G.cfx.ready');
  const info = await R.G(SETUP(champ, FOE[champ])); console.log(champ, mode, info);
  const only = process.env.ONLY; const list = only ? SEGS[champ].filter(s => s.id === only) : SEGS[champ];
  const segs: any[] = []; const ft: number[] = [];
  for (const s of list) {
    const a = R.n(); await R.G(s.at); R.cap(s.label, s.sec + LEAD);
    const n = Math.round((s.sec + LEAD) * 30); const mids = [...(s.mid ?? [])];
    for (let i = 0; i < n; i++) {
      for (const m of mids.filter(m => Math.round(m.t * 30) === i)) await R.G(m.js);
      const t = Date.now(); await R.frame(); ft.push(Date.now() - t);
    }
    segs.push({ id: s.id, label: s.label, a, b: R.n(), log: mode === 'old' ? null : await R.G('G.cfx.log.splice(0).map(l => ({ t: +l.t.toFixed(3), kind: l.kind, key: l.key, system: l.system, sound: l.sound, ok: l.ok }))') });
    console.log(champ, mode, s.id, R.n());
  }
  // 帧耗时（swiftshader 软件渲染，仅作新旧相对比较）：G.step(1/30) 纯渲染+模拟耗时，按段取中位数
  const perf = await R.G(`(() => { const r = []; for (let i = 0; i < 30; i++) { const t = performance.now(); G.step(1/30); r.push(performance.now() - t); } r.sort((a, b) => a - b); return { stepMsMedian: +r[15].toFixed(1), particles: G.svfx.systems.length }; })()`);
  const missing = mode === 'old' ? [] : await R.G('[...G.svfx.cache.missing]');
  const res = await R.finish(`${TMP}/${champ}_${mode}.mp4`);
  writeFileSync(`${TMP}/${champ}_${mode}.json`, JSON.stringify({ champ, mode, query: q, seed: SEED, setup: info, segs, perf, frames: res.frames, missing, mix: res.mix, audioLog: res.audioLog }, null, 1));
  await R.b.close();
} else {
  const champ = a2; const o = JSON.parse(readFileSync(`${TMP}/${champ}_old.json`, 'utf8')), n = JSON.parse(readFileSync(`${TMP}/${champ}_new.json`, 'utf8'));
  mkdirSync(`${OUT}/keyframes`, { recursive: true });
  const font = '/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc';
  const lab = (t: string) => `drawtext=fontfile=${font}:text='${t}':x=16:y=h-44:fontsize=24:fontcolor=white:box=1:boxcolor=black@0.55:boxborderw=6`;
  for (const [i, s] of n.segs.entries()) {
    const so = o.segs[i]; if (so.a !== s.a || so.b !== s.b) throw new Error('段帧号不一致 ' + s.id);
    const ss = (s.a / 30).toFixed(3), d = ((s.b - s.a) / 30).toFixed(3); const out = `${OUT}/${champ}_${s.id}.mp4`;
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', ss, '-t', d, '-i', `${TMP}/${champ}_old.mp4`, '-ss', ss, '-t', d, '-i', `${TMP}/${champ}_new.mp4`,
      '-filter_complex', `[0:v]${lab('旧 ?fx=old')}[l];[1:v]${lab('新 原版 VFX 定义')}[r];[l][r]hstack=inputs=2[v]`, '-map', '[v]', '-map', '1:a', '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out]);
    // 关键帧：优先用 SEGS 上标注的秒数（对准特效峰值；JSON 里没有 keys），否则 25% / 45% / 70%
    const keySecs = SEGS[champ].find(x => x.id === s.id)?.keys;
    const picks = (keySecs && keySecs.length ? keySecs.map(sec => Math.round(s.a + sec * 30)) : [0.25, 0.45, 0.7].map(k => Math.round(s.a + (s.b - s.a) * k)))
      .map(f => Math.max(s.a, Math.min(s.b - 1, f)));
    const tiles = picks.map(f => {
      const t = (f / 30).toFixed(3); const p = `${TMP}/kf_${champ}_${s.id}_${f}.png`;
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', t, '-i', `${TMP}/${champ}_old.mp4`, '-ss', t, '-i', `${TMP}/${champ}_new.mp4`, '-filter_complex', `[0:v]${lab('旧')}[l];[1:v]${lab('新')}[r];[l][r]hstack=inputs=2`, '-frames:v', '1', p]); return p;
    });
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...tiles.flatMap(t => ['-i', t]), '-filter_complex', `vstack=inputs=${tiles.length}`, `${OUT}/keyframes/${champ}_${s.id}.jpg`]);
    console.log(out);
  }
}
