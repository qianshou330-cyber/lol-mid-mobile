// gameplay1 batch2 A6：峡谷状态飘字（护盾吸收 / 经验 / 升级）改前 / 改后截图（iPhone 16 横屏 852×393 DPR 3，只峡谷）。
// 用法：PORT=4269 TAG=after OUT=<目录> npx tsx tools/shots/gap_gameplay1_b2_a6.ts
// 场景用调试入口：敌方德莱厄斯贴到玩家身边、双方加一层护盾（W.addBuff），再用 W.damage / W.addXp 直接结算（改前改后调用完全一样；不是游戏代码）。
import { mkdirSync, writeFileSync } from 'node:fs';
import { session, sleep } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4269', TAG = process.env.TAG ?? 'after';
const OUT = process.env.OUT ?? '/tmp/gp2/a6'; mkdirSync(OUT, { recursive: true });
const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=Garen&blue=Garen,Ashe,Annie,Ezreal,Malphite&red=Darius,Ahri,Lux,Jinx,Yasuo&seed=1&sum=default&capture`);
const { p, G } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 12; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
const settle = async (n = 2) => { for (let i = 0; i < n; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(120); } };
await G('G.ff(30)'); await G('G.ff(30)'); await G('G.ff(30)');
await G(`(() => { const W = G.world, P = G.player; const D = W.champions(200).find(c => c.def?.id === 'Darius'); D.x = P.x + 140; D.z = P.z - 30; D.hp = D.maxHp = 99999; P.hp = P.maxHp = 99999; window.__D = D; return 1; })()`);
const run = async (n: number) => { for (let i = 0; i < n; i++) await G('(G.step(1/30), 0)'); };
await run(2);
const shot = async (name: string) => { await settle(); await p.screenshot({ timeout: 180000, path: `${OUT}/a6_${TAG}_${name}.png` }); };
// 场景 1 shield：双方各一层 400 护盾，玩家打德莱厄斯 3 下、德莱厄斯打玩家 3 下（前几下全被吸收，最后一下打穿）
await G(`(() => { const W = G.world, P = G.player, D = window.__D; W.addBuff(D, { kind: 'shield', amount: 400, until: W.time + 20 }); W.addBuff(P, { kind: 'shield', amount: 400, until: W.time + 20 }); })()`);
for (let k = 0; k < 3; k++) { await G(`(() => { const W = G.world, P = G.player, D = window.__D; W.damage(P, D, ${150 + 20 * k}, 'physical', true); W.damage(D, P, ${140 + 20 * k}, 'physical', true); })()`); await run(5); }
await run(2); await shot('shield');
// 场景 2 level：玩家拿一次击杀经验（够升一级）
await run(45);
const lv0 = await G(`(() => { const W = G.world, P = G.player; const req = W.rules.xpCurve.mExperienceRequiredPerLevel; const need = Math.ceil(req[P.level - 1] - P.xp) + 20; W.addXp(P, need); return [P.level, need]; })()`);
await run(6); await shot('level');
writeFileSync(`${OUT}/a6_${TAG}_info.json`, JSON.stringify({ port: PORT, tag: TAG, lv0 }, null, 1));
await S.e.ctx.browser()?.close().catch(() => {}); process.exit(0);
