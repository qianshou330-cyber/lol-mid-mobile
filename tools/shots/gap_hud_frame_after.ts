// 第 6 项第 2 批改后对照：与 before 同一开局（大乱斗 Ezreal seed 1；峡谷 Ezreal seed 1 role=jungle）
import { mkdirSync } from 'node:fs';
import { open } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/hud/2_frame_buffs';
mkdirSync(OUT, { recursive: true });
const A = await open('capture=1&champ=Ezreal&map=map12&fog=0&seed=1', '/tmp/gap_hud_frame_after_aram');
await A.G('G.world.cmdStop(G.player)');
await A.hold(0.5);
await A.snap(`${OUT}/after_aram.png`);
await A.b.close();
console.log('after_aram ok');
const B = await open('capture=1&champ=Ezreal&map=map11&fog=0&seed=1&role=jungle', '/tmp/gap_hud_frame_after_rift');
await B.G('G.world.cmdStop(G.player)');
await B.hold(0.5);
await B.snap(`${OUT}/after_rift.png`);
await B.b.close();
console.log('after_rift ok');
