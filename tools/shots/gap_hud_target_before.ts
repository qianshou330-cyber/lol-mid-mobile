// 第 6 项第 3 批改动前：当前 master 1507593，尚无目标框。大乱斗 / 峡谷同一开局。
import { mkdirSync } from 'node:fs';
import { open } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/hud/3_target';
mkdirSync(OUT, { recursive: true });
const A = await open('capture=1&champ=Ezreal&map=map12&fog=0&seed=1', '/tmp/gap_hud_target_before_aram');
await A.G('G.world.cmdStop(G.player)');
await A.hold(0.4);
await A.snap(`${OUT}/before_aram.png`);
await A.b.close();
console.log('before_aram ok');
const B = await open('capture=1&champ=Ezreal&map=map11&fog=0&seed=1&role=jungle', '/tmp/gap_hud_target_before_rift');
await B.G('G.world.cmdStop(G.player)');
await B.hold(0.4);
await B.snap(`${OUT}/before_rift.png`);
await B.b.close();
console.log('before_rift ok');
