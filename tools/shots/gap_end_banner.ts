// gap #9 胜负横幅录屏 + 关键帧：开局快进 30 秒 → 直接摧毁敌方（胜利）/ 我方（失败）水晶 → 结束演出（慢放 + 镜头）→ 原版胜负横幅 → 结算界面。
// 演示需要：G.destroy('nexus', 队伍) 只为直接触发结束流程（录屏用调试钩子，不是游戏逻辑）。
// 用法：npx vite --config .gap_assets/vite.gap.config.mjs & npx tsx tools/shots/gap_end_banner.ts [输出目录] [victory|defeat|both]
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { open } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/end_banner'; mkdirSync(`${OUT}/keyframes`, { recursive: true });
const MODE = process.argv[3] ?? 'both';
const KEYS = [0.6, 1.5, 1.9, 2.3, 3.0, 4.0]; // VFX 时间（秒）：压暗中 / 底板溶解中 / 字样溶解中 / 底板定格 / 字样溶解尾 / 全部定格
const log: any = existsSync(`${OUT}/end_banner.log.json`) ? JSON.parse(readFileSync(`${OUT}/end_banner.log.json`, 'utf8')) : {};
for (const kind of (MODE === 'both' ? ['victory', 'defeat'] : [MODE])) {
  const R = await open(`capture=1&champ=Garen&map=map12&fog=0&seed=1`, `/tmp/gap_eb_${kind}`); const { G } = R;
  await G('G.ff(30)');
  const team = await G('G.player.team'); const target = kind === 'victory' ? (team === 100 ? 200 : 100) : team;
  await R.hold(1, 'G.lookAt(G.player.x, G.player.z)');
  R.cap(kind === 'victory' ? '摧毁敌方水晶（录屏用调试钩子直接触发结束流程）' : '我方水晶被摧毁（录屏用调试钩子直接触发结束流程）', 3);
  await G(`G.destroy('nexus', ${target})`);
  const states: any[] = []; let ki = 0; let shown = false;
  for (let i = 0; i < 30 * 10; i++) {
    await R.frame();
    const st = await G('G.endBanner?.state ?? null'); if (st && i % 6 === 0) states.push({ f: R.n(), ...st, skipped: undefined });
    if (st && !shown && st.t >= 1.2) { shown = true; R.cap(`原版${kind === 'victory' ? '胜利' : '失败'}横幅：EoG_${kind === 'victory' ? 'Victory' : 'Defeat'}_VFX（底板 / 字样溶解出现 + 全屏压暗；同时播原版 ${kind === 'victory' ? 'Victory' : 'Defeat'}_Banner 音效 + 播音员）`, 4.5); }
    if (st && ki < KEYS.length && st.t >= KEYS[ki]) { await R.snap(`${OUT}/keyframes/${kind}_t${KEYS[ki].toFixed(1)}.png`); ki++; }
    if (await G(`G.state.phase === 'end'`)) { R.cap('结算界面（本项目原有）', 2); await R.hold(2); break; }
  }
  const res = await R.finish(`${OUT}/end_banner_${kind}.mp4`, true);
  log[kind] = { skipped: (await G('G.endBanner?.state?.skipped ?? null')), states, frames: res.frames, plays: res.audioLog?.length,
    bannerSounds: (res.audioLog ?? []).filter((a: any) => /banner|announcer|victory|defeat|eog/i.test(a.url)) };
  writeFileSync(`${OUT}/end_banner.log.json`, JSON.stringify(log, null, 1));
  console.log(kind, 'done', res.frames, res.audioLog?.length); await R.b.close();
}
if (MODE === 'both') {
  writeFileSync('/tmp/gap_eb_list.txt', `file '${OUT}/end_banner_victory.mp4'\nfile '${OUT}/end_banner_defeat.mp4'\n`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', '/tmp/gap_eb_list.txt', '-c', 'copy', `${OUT}/end_banner.mp4`]); console.log('concat ok');
}
