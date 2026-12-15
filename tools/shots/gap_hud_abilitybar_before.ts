// 技能栏第 1 批改动前对照截图（大乱斗 / 峡谷各一张）
import { mkdirSync } from 'node:fs';
import { open } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/hud/1_abilitybar';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const A = await open('capture=1&champ=Ezreal&map=map12&fog=0&seed=1', '/tmp/gap_hud_ab_before');
await A.G('G.world.cmdStop(G.player)');
await A.hold(0.4);
await A.snap(`${OUT}/before_aram.png`);
await A.b.close();
console.log('before_aram ok');
const B = await open('capture=1&champ=Ezreal&map=map11&fog=0&seed=1', '/tmp/gap_hud_ab_before_rift');
await B.G('G.world.cmdStop(G.player)');
await B.hold(0.4);
await B.snap(`${OUT}/before_rift.png`);
await B.b.close();
console.log('before_rift ok');
