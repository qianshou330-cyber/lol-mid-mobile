// 只重出改后静帧、对照和受影响关键帧（不含完整录像）
import { mkdirSync } from 'node:fs';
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

const A = await open('capture=1&champ=Ezreal&map=map12&fog=0&seed=1', '/tmp/gap_hud_fix_stills_aram');
await A.G('G.world.cmdStop(G.player)');
await A.hold(0.6);
await A.snap(`${OUT}/after_aram.png`);
await A.snap(`${OUT}/keyframes/01_frame_aram.png`);
const L12 = layouts(false);
await A.p.mouse.move(L12.qX + ABILITY_ICON / 2, L12.qY + ABILITY_ICON / 2);
await A.hold(1.0);
await A.snap(`${OUT}/keyframes/08_spell_tip_aram.png`);
await A.b.close();
console.log('aram stills ok');

const B = await open('capture=1&champ=Ezreal&map=map11&fog=0&seed=1&role=jungle', '/tmp/gap_hud_fix_stills_rift');
await B.G('G.world.cmdStop(G.player)');
await B.G('G.cam.locked = true');
await B.G('G.player.xp = 140');
await B.hold(0.6);
await B.snap(`${OUT}/after_rift.png`);
await B.snap(`${OUT}/keyframes/02_frame_rift.png`);
await B.G(`(() => {
  const W = G.world, P = G.player, J = W.jungle;
  J.giveBuff(W, P, 'red', 60);
  J.giveBuff(W, P, 'blue', 60);
  J.giveBuff(W, P, 'baron', 180);
  J.giveBuff(W, P, 'elder', 150);
  J.dragons[P.team] = ['fire', 'chemtech', 'hextech'];
  J.soul[P.team] = 'hextech';
  J.grubs[P.team] = 3;
  P.ai.heraldEye = W.time + 240;
})()`);
await B.hold(0.8);
await B.snap(`${OUT}/keyframes/04_buff_all.png`);
const L11 = layouts(true);
await B.p.mouse.move(L11.buffsPosX + HIT_W / 2, L11.buffsPosY + REGION_H - HIT_H / 2);
await B.hold(1.0);
await B.snap(`${OUT}/keyframes/05_buff_tooltip.png`);
await B.b.close();
console.log('rift stills ok');
