// gap #7 操作反馈录屏 + 关键帧：右键移动落点（原版 Cursor_Moveto）+ 技能指示器（原版 mTargeterDefinitions，现有 25 个英雄的 QWER）。
// 演示需要：开局把四个技能都点到 1 级、蓝加满（只为能按出指示器，代码里不存在这段逻辑）；
// basePosition 2（目标单位）的技能把鼠标放到最近的友方英雄身上（unitAt 不分敌我，只为让指示器有落点）。
// 自身技能（Self / SelfAoe）按原版直接施放、没有指示器：只记日志不按键（免得放出去改变场面）。
// 用法：npx vite --config .gap_assets/vite.gap.config.mjs & npx tsx tools/shots/gap_controls_feedback.ts [输出目录] [m|c|mc] [英雄,英雄…]
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { open } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/controls_feedback'; mkdirSync(`${OUT}/keyframes`, { recursive: true });
const SESS = process.argv[3] ?? 'mc';
const ALL = (JSON.parse(readFileSync('config/champions.json', 'utf8')).champions as { id: string }[]).map(c => c.id);
const CH = process.argv[4] ? process.argv[4].split(',') : ALL;
const ZH: Record<string, string> = { Range: '射程圈', Line: '直线', Aoe: '范围圈', Cone: '锥形', Wall: '墙' };
const prep = async (G: any) => { await G('G.ff(20)'); await G("(() => { const P = G.player; P.spells.forEach(s => { s.rank = Math.max(1, s.rank); s.cd = 0; }); P.mp = P.maxMp; })()"); await G('G.world.cmdStop(G.player)'); await G('G.lookAt(G.player.x, G.player.z)'); };
const parts: string[] = [];
if (SESS.includes('m')) {
  const log: any[] = [];
  const R = await open('capture=1&champ=Ezreal&map=map12&fog=0&seed=1', '/tmp/gap_cf_m'); const { G, p } = R;
  await prep(G);
  const pts = [[820, 300], [470, 420], [700, 520]];
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = pts[i]; await p.mouse.move(x, y); await R.hold(0.2);
    R.cap(`右键点地面：原版 Shared/Particles/Cursor_Moveto（${i + 1}/3）`, 1.6);
    await p.mouse.down({ button: 'right' }); await p.mouse.up({ button: 'right' }); await p.mouse.move(x + 170, y + 140); // 指针挪开，免得盖住落点
    for (const [k, f] of [[0, 1], [1, 3], [2, 6]] as const) { await R.hold((f - (k === 0 ? 0 : k === 1 ? 1 : 3)) / 30); if (i < 2) await R.snap(`${OUT}/keyframes/m${i}${k + 1}_moveto_f${f}.png`); } // 原版圈 particleLifetime 0.2s、箭头 0.4s：按帧取（第 1 / 3 / 6 帧）
    await R.hold(0.9); log.push(await G('window.__gap7.moveFx.log.at(-1)'));
  }
  await G('G.world.cmdStop(G.player)');
  writeFileSync(`${OUT}/moveto.log.json`, JSON.stringify(log, null, 1));
  await R.finish('/tmp/gap_cf_m.mp4', false); await R.b.close(); parts.push('/tmp/gap_cf_m.mp4');
}
if (SESS.includes('c')) {
  const log: any[] = existsSync(`${OUT}/indicators.log.json`) && process.argv[4] ? JSON.parse(readFileSync(`${OUT}/indicators.log.json`, 'utf8')) : [];
  for (const c of CH) {
    const R = await open(`capture=1&champ=${c}&map=map12&fog=0&seed=1`, `/tmp/gap_cf_${c}`); const { G, p } = R;
    await prep(G); await R.hold(0.1);
    for (const slot of ['Q', 'W', 'E', 'R']) {
      const want = await G(`window.__gap7.tgt.wantsIndicator('${slot}')`);
      const sp = await G(`(() => { const s = window.__gap7.tgt.spell('${slot}'); return s ? { targeting: s.targeting, types: s.targeters.map(t => t.type) } : null; })()`);
      if (!want) { log.push({ champ: c, slot, indicator: false, ...sp }); continue; }
      const bp2 = await G(`window.__gap7.tgt.spell('${slot}').targeters.some(t => t.startLocator?.basePosition === 2 || t.endLocator?.basePosition === 2 || t.centerLocator?.basePosition === 2)`);
      let mx = 880, my = 230;
      if (bp2) { const s = await G(`(() => { const P = G.player; const u = G.world.units.filter(u => u.alive && u.kind === 'champion' && u !== P && u.team === P.team).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0]; return u ? window.__gap7.screenOf(u) : null; })()`); if (s) [mx, my] = s; }
      await p.mouse.move(mx, my); await R.hold(0.05);
      await p.keyboard.press(slot.toLowerCase()); await R.hold(0.1);
      const last = await G('window.__gap7.tgt.last');
      R.cap(`${c} ${slot}：${(sp?.types ?? []).filter((t: string) => t !== 'Minimap').map((t: string) => ZH[t] ?? t).join(' + ')}（原版 TargeterDefinition）`, 0.9);
      await R.hold(0.3); await R.snap(`${OUT}/keyframes/c_${c}_${slot}.png`); await R.hold(0.5);
      log.push({ champ: c, slot, indicator: true, ...sp, drawn: last?.shapes ?? [], mouse: [Math.round(mx), Math.round(my)], bp2 });
      await p.keyboard.press('Escape'); await R.hold(0.05);
    }
    await R.finish(`/tmp/gap_cf_${c}.mp4`, false); await R.b.close(); parts.push(`/tmp/gap_cf_${c}.mp4`);
    writeFileSync(`${OUT}/indicators.log.json`, JSON.stringify(log, null, 1)); console.log(c, 'done');
  }
}
if (!process.argv[4] && parts.length) {
  const all = ['/tmp/gap_cf_m.mp4', ...ALL.map(c => `/tmp/gap_cf_${c}.mp4`)].filter(f => existsSync(f)); // 只重录一段时也拼全片
  writeFileSync('/tmp/gap_cf_list.txt', all.map(f => `file '${f}'`).join('\n') + '\n');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', '/tmp/gap_cf_list.txt', '-c', 'copy', `${OUT}/controls_feedback.mp4`]);
  console.log('video', `${OUT}/controls_feedback.mp4`);
}
