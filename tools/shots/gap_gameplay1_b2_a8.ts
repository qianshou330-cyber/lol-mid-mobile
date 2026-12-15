// gameplay1 batch2 A8：峡谷自己被控提示（Disable 飘字）改前 / 改后截图（iPhone 16 横屏 852×393 DPR 3，只峡谷）。
// 用法：PORT=4269 TAG=after OUT=<目录> npx tsx tools/shots/gap_gameplay1_b2_a8.ts
// 场景用调试入口：敌方德莱厄斯贴到玩家身边，直接给玩家加 stun / knockup buff（W.addBuff，改前改后调用完全一样；不是游戏代码）。
import { mkdirSync, writeFileSync } from 'node:fs';
import { session, sleep } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4269', TAG = process.env.TAG ?? 'after';
const OUT = process.env.OUT ?? '/tmp/gp2/a8'; mkdirSync(OUT, { recursive: true });
const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=Garen&blue=Garen,Ashe,Annie,Ezreal,Malphite&red=Darius,Ahri,Lux,Jinx,Yasuo&seed=1&sum=default&capture`);
const { p, G } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 12; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
const settle = async (n = 2) => { for (let i = 0; i < n; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(120); } };
await G('G.ff(30)'); await G('G.ff(30)'); await G('G.ff(30)');
await G(`(() => { const W = G.world, P = G.player; const D = W.champions(200).find(c => c.def?.id === 'Darius'); D.x = P.x + 140; D.z = P.z - 30; D.hp = D.maxHp = 99999; P.hp = P.maxHp = 99999; window.__D = D; return 1; })()`);
const run = async (n: number) => { for (let i = 0; i < n; i++) await G('(G.step(1/30), 0)'); };
await run(40);
const shot = async (name: string) => { await settle(); await p.screenshot({ timeout: 180000, path: `${OUT}/a8_${TAG}_${name}.png` }); };
const cc = (kind: string, dur: number) => G(`(() => { const W = G.world, P = G.player; W.addBuff(P, { kind: '${kind}', until: W.time + ${dur}, amount: 0, src: window.__D }); })()`);
await cc('stun', 1.5); await run(4); await shot('stun');
await run(60); await cc('knockup', 1.0); await run(4); await shot('knockup');
await run(60); await cc('silence', 1.5); await run(4); await shot('silence');
writeFileSync(`${OUT}/a8_${TAG}_info.json`, JSON.stringify({ port: PORT, tag: TAG }, null, 1));
await S.e.ctx.browser()?.close().catch(() => {}); process.exit(0);
