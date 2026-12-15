// gap #7 补缺口：Caitlyn R（射程 3500）的射程圈在默认镜头里出了屏幕，这里把镜头拉远（只为录屏能看到整圈，游戏里没有这个镜头距离）再按一次 R。
// 用法：npx tsx tools/shots/gap_controls_patch_far.ts [输出目录]
import { mkdirSync } from 'node:fs';
import { open } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/controls_feedback/patches'; mkdirSync(`${OUT}/keyframes`, { recursive: true });
const R = await open('capture=1&champ=Caitlyn&map=map12&fog=0&seed=1', '/tmp/gap_cfp_far'); const { G, p } = R;
await G('G.ff(20)'); await G("(() => { const P = G.player; P.spells.forEach(s => { s.rank = Math.max(1, s.rank); s.cd = 0; }); P.mp = P.maxMp; })()"); await G('G.world.cmdStop(G.player)');
await G('(G.cam.locked = false, G.cam.dist = 9000, G.lookAt(G.player.x, G.player.z))');
await p.mouse.move(900, 250); await R.hold(0.2);
await p.keyboard.press('r'); await R.hold(0.1);
const last = await G('window.__gap7.tgt.last'); console.log(JSON.stringify(last));
R.cap('Caitlyn R：射程圈 3500（非 wad 读数补的 targeter；镜头拉远只为录屏看到整圈）', 2.4);
await R.hold(1.2); await R.snap(`${OUT}/keyframes/c_Caitlyn_R_far.png`); await R.hold(1.2);
await p.keyboard.press('Escape');
await R.finish('/tmp/gap_cf_Caitlyn_far.mp4', false); await R.b.close();
