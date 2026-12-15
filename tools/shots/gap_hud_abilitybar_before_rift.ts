// 在 039cb81（当前 master）上截峡谷开局对照图。用法：GAP_PORT=4236 npx tsx tools/shots/gap_hud_abilitybar_before_rift.ts
import { mkdirSync } from 'node:fs';
import { open } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/hud/1_abilitybar';
mkdirSync(OUT, { recursive: true });
const B = await open('capture=1&champ=Ezreal&map=map11&fog=0&seed=1&role=jungle', '/tmp/gap_hud_ab_before_rift');
await B.G('G.world.cmdStop(G.player)');
await B.hold(0.5);
const info = await B.G(`(() => { const P = G.player; const S = G.world.summoners; const slots = ['d','f'].map(s => { const st = S?.get(P, s); return st ? { id: st.id, slot: st.slot } : null; }); return { classic: G.world.classic, role: P.ai.role, slots, mp: Math.round(P.mp) }; })()`);
console.log('before_rift state', JSON.stringify(info));
await B.snap(`${OUT}/before_rift.png`);
await B.b.close();
console.log('before_rift ok');
