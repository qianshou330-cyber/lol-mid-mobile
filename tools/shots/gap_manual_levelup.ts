// gap #2 手动加点录屏（带声）：开局 3 点手动分配（按钮悬停 / 点击、Ctrl+W / Ctrl+E）、升到 6 级出现大招按钮（Ctrl+R）、等级上限时按钮不出现；
// 最后另开 ?autolevel=1 截一张对照（玩家自动加点、不出按钮）。
// 用法：npx vite --config .gap_assets/vite.gap.config.mjs & npx tsx tools/shots/gap_manual_levelup.ts [输出目录]
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/manual_levelup'; mkdirSync(`${OUT}/keyframes`, { recursive: true });
const W = 1280, H = 720; const bx = W / 2 - 310, by = H - 138 - 8;
const btn = (i: number) => ({ x: bx + 112 + i * 66 + 28 + 2 * 56 / 64, y: by + 12 - 3 * 56 / 64 - 56 * 56 / 64 / 2 }); // 按钮中心（同 src/ui/levelUp.ts）
const R = await open('capture=1&champ=Ezreal&map=map12&fog=0&seed=1', '/tmp/gap_lvl_frames');
const { G, p } = R;
const st = () => G(`(() => { const P = G.player; return { level: P.level, points: P.points, ranks: P.spells.map(s => s.rank), manual: P.manualLevel }; })()`);
const log: any[] = []; const mark = async (k: string) => { const s = await st(); log.push({ k, frame: R.n(), ...s }); console.log(k, JSON.stringify(s)); };
await G(`(() => { const P = G.player; G.world.cmdStop(P); })()`);
await p.mouse.move(640, 300);
R.cap('开局（大乱斗 3 级）：3 个技能点未分配，可加点的技能上方出现原版加点按钮（R 要 6 级）', 2.4);
await R.hold(1.0); await mark('start'); await R.snap(`${OUT}/keyframes/01_start_3points.png`); await R.hold(1.4);
const b0 = btn(0);
R.cap('鼠标悬停 Q 的加点按钮（Hover 状态贴图）', 1.4);
await p.mouse.move(b0.x, b0.y); await R.hold(0.6); await R.snap(`${OUT}/keyframes/02_hover_q.png`); await R.hold(0.8);
R.cap('点击 → Q 升到 1 级 · Play_sfx_hud_base_spell_levelup', 1.6);
await p.mouse.down(); await R.hold(0.1); await p.mouse.up(); await R.hold(1.5); await mark('click Q');
await p.mouse.move(640, 300);
R.cap('Ctrl+W（aram.bin evtLevelSpell2）→ W 升到 1 级', 1.5);
await p.keyboard.press('Control+w'); await R.hold(1.5); await mark('ctrl+W');
R.cap('Ctrl+Q → Q 升到 2 级（3 级上限 ⌈3/2⌉=2），点数用完、按钮全部消失', 2.0);
await p.keyboard.press('Control+q'); await R.hold(2.0); await mark('ctrl+Q'); await R.snap(`${OUT}/keyframes/03_points_spent.png`);
R.cap('给经验升到 6 级：出现大招按钮（R 只能在 6/11/16 级加）', 2.4);
await G(`(() => { const w = G.world, P = G.player; const req = w.rules.xpCurve.mExperienceRequiredPerLevel; w.addXp(P, req[5 - 1] - P.xp + 1); })()`);
await R.hold(1.2); await mark('level 6'); await R.snap(`${OUT}/keyframes/04_level6_r_button.png`); await R.hold(1.2);
R.cap('Ctrl+R → R 升到 1 级', 1.6);
await p.keyboard.press('Control+r'); await R.hold(1.6); await mark('ctrl+R');
R.cap('Ctrl+Q ×2：Q 到 3 级（6 级上限 ⌈6/2⌉=3）后 Q 按钮不再出现', 2.2);
await p.keyboard.press('Control+q'); await R.hold(0.8); await p.keyboard.press('Control+q'); await R.hold(1.4); await mark('ctrl+Q x2'); await R.snap(`${OUT}/keyframes/05_q_capped.png`);
const r = await R.finish(`${OUT}/manual_levelup.mp4`);
writeFileSync(`${OUT}/manual_levelup.log.json`, JSON.stringify({ steps: log, frames: r.frames, mix: r.mix, hudSounds: r.audioLog.filter((e: any) => /\/hud\//.test(e.url)) }, null, 1));
await R.b.close();
// 对照：?autolevel=1（玩家自动加点）开局
const A = await open('capture=1&champ=Ezreal&map=map12&fog=0&seed=1&autolevel=1', '/tmp/gap_lvl_frames_auto');
await A.G('G.step(1/30)'); await A.snap(`${OUT}/keyframes/06_autolevel_start.png`);
console.log('autolevel', JSON.stringify(await A.G(`(() => { const P = G.player; return { level: P.level, points: P.points, ranks: P.spells.map(s => s.rank), manual: P.manualLevel }; })()`)));
await A.b.close();
