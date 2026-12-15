// gameplay1 A11：峡谷小地图阵亡己方英雄 改前 / 改后（iPhone 16 横屏 852×393）。
// 用法：PORT=4269 TAG=before|after npx tsx tools/shots/gap_gameplay1_a11.ts
// 流程：玩家和一名队友被敌方英雄击杀（W.damage 致命一击，演示用）→ 截小地图区域 + 全屏；记录死亡单位的位置是否还在死亡点。
import { mkdirSync, writeFileSync } from 'node:fs';
import { session, sleep } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4269', TAG = process.env.TAG ?? 'after';
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/gameplay1/a_rest/a11'; mkdirSync(OUT, { recursive: true });
const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=Garen&blue=Garen,Ashe,Annie,Ezreal,Malphite&red=Darius,Ahri,Lux,Jinx,Yasuo&seed=1&sum=default&capture`);
const { p, G } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 12; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
const settle = async (n = 6) => { for (let i = 0; i < n; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(120); } };
const run = async (n: number) => { for (let i = 0; i < n; i++) await G('(G.step(1/30), 0)'); };
const shot = async (name: string, clip?: any) => { await settle(2); await p.screenshot({ timeout: 180000, scale: 'css', path: `${OUT}/a11_${TAG}_${name}.png`, ...(clip ? { clip } : {}) }); };
await run(120);
await G(`(() => { const W = G.world, P = G.player; P.x = P.px = 7400; P.z = P.pz = 7400; const A = W.champions(100).find(c => c.def?.id === 'Ashe'); A.x = A.px = 9800; A.z = A.pz = 4500; })()`); await run(10); await settle(2);
await shot('0_alive');
const kill = (id: string) => G(`(() => { const W = G.world; const v = '${id}' === 'me' ? G.player : W.champions(100).find(c => c.def?.id === '${id}' && c !== G.player); const D = W.champions(200).find(c => c.def?.id === 'Darius'); W.damage(D, v, Math.ceil(v.hp) + 5, 'true', false); return { id: '${id}', alive: v.alive, x: Math.round(v.x), z: Math.round(v.z) }; })()`);
const info: any = { TAG, k1: await kill('me'), k2: await kill('Ashe') };
await run(30); await settle(3);
info.pos = await G(`(() => { const W = G.world; return W.champions(100).filter(c => !c.alive).map(c => ({ me: c === G.player, id: c.def.id, x: Math.round(c.x), z: Math.round(c.z), respawnIn: +(c.respawnAt - W.time).toFixed(1) })); })()`);
await shot('1_dead'); await shot('1_dead_minimap', { x: 0, y: 0, width: 260, height: 200 });
await run(60); await shot('2_dead_2s_minimap', { x: 0, y: 0, width: 260, height: 200 });
await G('G.ff(40)'); await settle(4); info.after = await G(`G.world.champions(100).filter(c => !c.alive).length`); await shot('3_respawned_minimap', { x: 0, y: 0, width: 260, height: 200 });
writeFileSync(`${OUT}/a11_${TAG}.json`, JSON.stringify(info, null, 1)); console.log(JSON.stringify(info));
await S.e.ctx.browser()?.close().catch(() => {}); process.exit(0);
