// gameplay1 batch2 B15：峡谷友军角色任务完成 → 队伍消息 改前 / 改后截图（iPhone 16 横屏 852×393 DPR 3，只峡谷）。
// 用法：PORT=4269 TAG=after OUT=<目录> npx tsx tools/shots/gap_gameplay1_b2_b15.ts
// 场景用调试入口：直接让友军上路（玩家自己）和友军中路完成任务（调 W.roleQuest 的 complete，改前改后调用相同；不是游戏代码）。
import { mkdirSync, writeFileSync } from 'node:fs';
import { session, sleep } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4269', TAG = process.env.TAG ?? 'after';
const OUT = process.env.OUT ?? '/tmp/gp2/b15'; mkdirSync(OUT, { recursive: true });
const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=Garen&blue=Garen,Ashe,Annie,Ezreal,Malphite&red=Darius,Ahri,Lux,Jinx,Yasuo&seed=1&sum=default&capture`);
const { p, G } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 12; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
const settle = async (n = 3) => { for (let i = 0; i < n; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(150); } };
await G('G.ff(30)'); await G('G.ff(30)'); await G('G.ff(30)');
const run = async (n: number) => { for (let i = 0; i < n; i++) await G('(G.step(1/30), 0)'); };
const info = await G(`(() => { const W = G.world, P = G.player; const RQ = W.roleQuest; if (!RQ) return 'no roleQuest'; const mid = W.champions(P.team).find(c => c.ai.role === 'mid'); RQ.complete(P); if (mid && mid !== P) RQ.complete(mid); return [P.ai.role, P.def?.id, mid?.def?.id, P.level, P.ai.levelCap]; })()`);
await run(6); await settle(); await p.screenshot({ timeout: 180000, path: `${OUT}/b15_${TAG}_complete.png` });
writeFileSync(`${OUT}/b15_${TAG}_info.json`, JSON.stringify({ port: PORT, tag: TAG, info }, null, 1));
await S.e.ctx.browser()?.close().catch(() => {}); process.exit(0);
