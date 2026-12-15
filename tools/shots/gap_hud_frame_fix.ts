// 第 2 批修正：提示框换行 / 不出屏，属性读数底板。重出改后图、对照、关键帧和录像。
import { mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { open } from './gap_lib';
import { hudBarLayout, ABILITY_K, ABILITY_ICON } from '../../src/ui/abilityBar';
import { SUM_BAR_W } from '../../src/ui/summonerBar';
import pf from '../../config/playerframe_layout.json';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/hud/2_frame_buffs';
mkdirSync(`${OUT}/keyframes`, { recursive: true });

const K = ABILITY_K;
const HIT_W = (pf.buffs.hit.size[0] as number) * K;
const HIT_H = (pf.buffs.hit.size[1] as number) * K;
const REGION_H = (pf.buffs.positiveRegion.size[1] as number) * K;

function layouts(rift: boolean) {
  return hudBarLayout(1280, 720, { sumW: rift ? SUM_BAR_W : 0, recWard: rift });
}
function firstBuffCenter() {
  const L = layouts(true);
  return { x: L.buffsPosX + HIT_W / 2, y: L.buffsPosY + REGION_H - HIT_H / 2 };
}
function qCenter(rift: boolean) {
  const L = layouts(rift);
  return { x: L.qX + ABILITY_ICON / 2, y: L.qY + ABILITY_ICON / 2 };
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

// ---- 大乱斗：改后图 + 技能长说明 ----
const A = await open('capture=1&champ=Ezreal&map=map12&fog=0&seed=1', '/tmp/gap_hud_frame_fix_aram');
await A.G('G.world.cmdStop(G.player)');
A.cap('原版 HUD 外框（大乱斗）：头像框、底栏框、等级；属性读数带底板', 2);
await A.hold(2);
await A.snap(`${OUT}/after_aram.png`);
await A.snap(`${OUT}/keyframes/01_frame_aram.png`);
const qA = qCenter(false);
await A.p.mouse.move(qA.x, qA.y);
A.cap('技能提示框按底板宽度换行，不伸出屏幕', 2.5);
await A.hold(2.5);
await A.snap(`${OUT}/keyframes/08_spell_tip_aram.png`);
const aramVid = `${OUT}/_aram.mp4`;
await A.finish(aramVid, true);
await A.b.close();
console.log('aram ok');

// ---- 峡谷：改后图 + Buff 长说明 + 全栏 + 到期 ----
const B = await open('capture=1&champ=Ezreal&map=map11&fog=0&seed=1&role=jungle', '/tmp/gap_hud_frame_fix_rift');
await B.G('G.world.cmdStop(G.player)');
await B.G('G.cam.locked = true');
await B.G('G.player.xp = 140');
B.cap('原版 HUD 外框（峡谷）：头像框、等级、经验弧；属性读数带底板', 2);
await B.hold(2);
await B.snap(`${OUT}/after_rift.png`);
await B.snap(`${OUT}/keyframes/02_frame_rift.png`);

await B.G(`G.world.jungle.giveBuff(G.world, G.player, 'red', 60)`);
B.cap('Buff 栏出现余烬之冠，钟扫表示剩余时间', 2);
await B.hold(2);
await B.snap(`${OUT}/keyframes/03_buff_red.png`);

const staged = await B.G(INJECT);
console.log('staged', staged);
B.cap('全栏：红蓝、巨龙 3 层、龙魂、巨龙威势、男爵、先锋之眼、虚空之触 ×3', 2);
await B.hold(2);
await B.snap(`${OUT}/keyframes/04_buff_all.png`);

const c = firstBuffCenter();
await B.p.mouse.move(c.x, c.y);
B.cap('Buff 提示框按底板宽度换行（余烬之冠长说明），不含出屏', 2.5);
await B.hold(2.5);
await B.snap(`${OUT}/keyframes/05_buff_tooltip.png`);

B.cap('30× 加速：钟扫推进，红/蓝 buff 到期后从栏上消失', 2.2);
for (let i = 0; i < 60; i++) {
  await B.frame('G.ff(1-1/30)');
  if (i === 30) await B.p.screenshot({ path: `${OUT}/keyframes/06_buff_sweep.png`, type: 'png' });
}
await B.flush();
await B.p.mouse.move(c.x, c.y);
await B.hold(1.2);
await B.snap(`${OUT}/keyframes/07_buff_expired.png`);

const riftVid = `${OUT}/_rift.mp4`;
await B.finish(riftVid, true);
await B.b.close();
console.log('rift ok');

const list = `${OUT}/_concat.txt`;
writeFileSync(list, `file '${aramVid}'\nfile '${riftVid}'\n`);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', `${OUT}/frame_buffs.mp4`]);
console.log('concat ok');
