// 第 6 项第 2 批：外框 + Buff 栏录像与关键帧
import { mkdirSync, copyFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { open } from './gap_lib';
import { hudBarLayout, ABILITY_K } from '../../src/ui/abilityBar';
import { SUM_BAR_W } from '../../src/ui/summonerBar';
import pf from '../../config/playerframe_layout.json';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/hud/2_frame_buffs';
mkdirSync(`${OUT}/keyframes`, { recursive: true });

const K = ABILITY_K;
const HIT_W = (pf.buffs.hit.size[0] as number) * K;
const HIT_H = (pf.buffs.hit.size[1] as number) * K;
const REGION_H = (pf.buffs.positiveRegion.size[1] as number) * K;

function firstBuffCenter() {
  const L = hudBarLayout(1280, 720, { sumW: SUM_BAR_W, recWard: true });
  return { x: L.buffsPosX + HIT_W / 2, y: L.buffsPosY + REGION_H - HIT_H / 2 };
}

const INJECT = `(() => {
  const W = G.world, P = G.player, J = W.jungle;
  if (!J) return { ok: false };
  J.giveBuff(W, P, 'red', 60);
  J.giveBuff(W, P, 'blue', 60);
  J.giveBuff(W, P, 'baron', 180);
  J.giveBuff(W, P, 'elder', 150);
  J.dragons[P.team] = ['fire', 'chemtech', 'hextech'];
  J.soul[P.team] = 'hextech';
  J.grubs[P.team] = 3;
  P.ai.heraldEye = W.time + 240;
  return { ok: true, t: W.time };
})()`;

const A = await open('capture=1&champ=Ezreal&map=map12&fog=0&seed=1', '/tmp/gap_hud_frame_vid_aram');
await A.G('G.world.cmdStop(G.player)');
A.cap('原版 HUD 外框（大乱斗）：头像框、底栏框、等级', 3);
await A.hold(3);
await A.snap(`${OUT}/keyframes/01_frame_aram.png`);
const aramVid = `${OUT}/_aram.mp4`;
await A.finish(aramVid, true);
await A.b.close();
console.log('aram clip ok');

const B = await open('capture=1&champ=Ezreal&map=map11&fog=0&seed=1&role=jungle', '/tmp/gap_hud_frame_vid_rift');
await B.G('G.world.cmdStop(G.player)');
await B.G('G.cam.locked = true');
// 让经验弧看得见：峡谷 1 级阈值 280，填一半（只改展示用的当前经验，不改曲线）
await B.G('G.player.xp = 140');
B.cap('原版 HUD 外框（峡谷）：头像框 124×K、等级、经验弧', 2.5);
await B.hold(2.5);
await B.snap(`${OUT}/keyframes/02_frame_rift.png`);

await B.G(`G.world.jungle.giveBuff(G.world, G.player, 'red', 120)`);
B.cap('Buff 栏出现余烬之冠，钟扫表示剩余时间', 2.5);
await B.hold(2.5);
await B.snap(`${OUT}/keyframes/03_buff_red.png`);

const staged = await B.G(INJECT);
console.log('staged', staged);
B.cap('全栏：红蓝、巨龙 3 层、龙魂、巨龙威势、男爵、先锋之眼、虚空之触 ×3', 3);
await B.hold(3);
await B.snap(`${OUT}/keyframes/04_buff_all.png`);

const c = firstBuffCenter();
await B.p.mouse.move(c.x, c.y);
B.cap('悬停提示框（含剩余时间）', 3);
await B.hold(3);
await B.snap(`${OUT}/keyframes/05_buff_tooltip.png`);

B.cap('30× 加速：钟扫推进，红/蓝 buff 到期后从栏上消失', 2.2);
for (let i = 0; i < 60; i++) {
  await B.frame('G.ff(1-1/30)');
  if (i === 30) await B.p.screenshot({ path: `${OUT}/keyframes/06_buff_sweep.png`, type: 'png' });
}
await B.flush();
await B.p.mouse.move(c.x, c.y);
await B.hold(1.5);
await B.snap(`${OUT}/keyframes/07_buff_expired.png`);

const riftVid = `${OUT}/_rift.mp4`;
await B.finish(riftVid, true);
await B.b.close();
console.log('rift clip ok');

const list = `${OUT}/_concat.txt`;
writeFileSync(list, `file '${aramVid}'\nfile '${riftVid}'\n`);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', `${OUT}/frame_buffs.mp4`]);
console.log('concat ok', `${OUT}/frame_buffs.mp4`);
