// M5 胜负横幅：把程序2 未播的 10 个发射器（调色板发光 + flipbook 烟雾 + 减法混合）接上后，旧(?eog=0) | 新 并排带声录屏。
// 用法：GAP_PORT=4230 npx tsx tools/shots/m5_eog_banner.ts [victory|defeat|both] [old|new|compose]
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { open } from './gap_lib';

const TMP = '/tmp/m5eog'; mkdirSync(TMP, { recursive: true });
const OUT = process.env.OUT ?? '/workspace/share/aram3d/M5/skill_vfx/eog_banner';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const FONT = '/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc';
const W = 1280, H = 720;
const KIND = process.argv[2] ?? 'both';
const MODE = process.argv[3] ?? 'compose';
const KEYS = [0.6, 1.0, 1.5, 1.9, 2.3, 2.7, 3.0, 4.0]; // VFX 秒：压暗中 / 第一波烟雾 / 底板溶解 / 字样溶解 / 底板定格 / 常驻烟雾 / 字样尾 / 全部定格
const kinds = (KIND === 'both' ? ['victory', 'defeat'] : [KIND]) as ('victory' | 'defeat')[];

function lab(s: string) {
  return `drawtext=fontfile=${FONT}:text='${s}':x=12:y=10:fontsize=28:fontcolor=0xC8AA6E:borderw=2:bordercolor=black:expansion=none`;
}

async function record(kind: 'victory' | 'defeat', tag: 'old' | 'new') {
  const q = `capture=1&champ=Garen&map=map12&fog=0&seed=1${tag === 'old' ? '&eog=0' : ''}`;
  const R = await open(q, `${TMP}/${kind}_${tag}`, W, H);
  await R.G('G.ff(30)');
  const team = await R.G('G.player.team');
  const target = kind === 'victory' ? (team === 100 ? 200 : 100) : team;
  await R.hold(0.5, 'G.lookAt(G.player.x, G.player.z)');
  R.cap(kind === 'victory' ? '摧毁敌方水晶（录屏用调试钩子直接触发结束流程）' : '我方水晶被摧毁（录屏用调试钩子直接触发结束流程）', 3);
  await R.G(`G.destroy('nexus', ${target})`);
  const states: any[] = []; let ki = 0; let shown = false;
  for (let i = 0; i < 30 * 12; i++) {
    await R.frame();
    const st = await R.G('G.endBanner?.state ?? null');
    if (st && i % 6 === 0) states.push({ f: R.n(), t: st.t, visible: st.visible, extra: st.extra });
    if (st && !shown && st.t >= 1.2) {
      shown = true;
      const more = tag === 'old' ? '只播原来的 6 个发射器（?eog=0）' : '16 个发射器全播（调色板发光 + flipbook 烟雾）';
      R.cap(`${kind === 'victory' ? '胜利' : '失败'}横幅 EoG_${kind === 'victory' ? 'Victory' : 'Defeat'}_VFX：${more}`, 4.5);
    }
    if (st && ki < KEYS.length && st.t >= KEYS[ki]) {
      await R.snap(`${TMP}/${kind}_${tag}_t${KEYS[ki].toFixed(1)}.png`);
      ki++;
    }
    if (await R.G(`G.state.phase === 'end'`)) { R.cap('结算界面', 1.5); await R.hold(1.5); break; }
  }
  const res = await R.finish(`${TMP}/${kind}_${tag}.mp4`, true);
  writeFileSync(`${TMP}/${kind}_${tag}.json`, JSON.stringify({ kind, tag, query: q, keys: KEYS, states, frames: res.frames, plays: res.audioLog?.length, bannerSounds: (res.audioLog ?? []).filter((a: any) => /banner|announcer|victory|defeat|eog/i.test(a.url)) }, null, 1));
  console.log(kind, tag, 'done', res.frames, res.audioLog?.length); await R.b.close();
}

function compose(kind: 'victory' | 'defeat') {
  const oldV = `${TMP}/${kind}_old.mp4`, newV = `${TMP}/${kind}_new.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', oldV, '-i', newV,
    '-filter_complex', `[0:v]${lab('旧 ?eog=0')}[l];[1:v]${lab('新 16 发射器')}[r];[l][r]hstack=inputs=2[v]`,
    '-map', '[v]', '-map', '1:a', '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart',
    `${OUT}/${kind}.mp4`]);
  for (const t of KEYS) {
    const a = `${TMP}/${kind}_old_t${t.toFixed(1)}.png`, b = `${TMP}/${kind}_new_t${t.toFixed(1)}.png`;
    if (!existsSync(a) || !existsSync(b)) continue;
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', a, '-i', b,
      '-filter_complex', `[0:v]${lab('旧')}[l];[1:v]${lab('新')}[r];[l][r]hstack=inputs=2`,
      '-frames:v', '1', `${OUT}/keyframes/${kind}_t${t.toFixed(1)}.png`]);
  }
  console.log('compose', kind, 'ok');
}

for (const kind of kinds) {
  if (MODE === 'old' || MODE === 'new') await record(kind, MODE);
  else { // compose：缺哪段录哪段，再左右拼接
    if (!existsSync(`${TMP}/${kind}_old.mp4`)) await record(kind, 'old');
    if (!existsSync(`${TMP}/${kind}_new.mp4`)) await record(kind, 'new');
    compose(kind);
  }
}
