// 本批修好后的峡谷开局截图（与 before 同一开局：Ezreal 种子 1、role=jungle）
import { mkdirSync } from 'node:fs';
import { open } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/hud/1_abilitybar';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const B = await open('capture=1&champ=Ezreal&map=map11&fog=0&seed=1&role=jungle', '/tmp/gap_hud_ab_rift_after');
await B.G('G.world.cmdStop(G.player)');
await B.hold(0.5);
const info = await B.G(`(() => { const P = G.player; const S = G.world.summoners; const slots = ['d','f'].map(s => { const st = S?.get(P, s); return st ? { id: st.id, slot: st.slot } : null; }); return { classic: G.world.classic, role: P.ai.role, slots }; })()`);
console.log('after_rift state', JSON.stringify(info));
await B.snap(`${OUT}/after_rift.png`);
await B.snap(`${OUT}/keyframes/08_rift.png`);
await B.b.close();
console.log('after_rift ok');
