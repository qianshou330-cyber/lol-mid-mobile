// gameplay1 A1：峡谷手机伤害飘字 改前 / 改后截图（iPhone 16 横屏 852×393 DPR 3，只峡谷）。
// 用法：PORT=4269 TAG=after [OUT=<目录>] npx tsx tools/shots/gap_gameplay1_a1.ts
// 场景用调试入口把敌方德莱厄斯贴到玩家身边（只改坐标），再用 W.damage 直接结算几组伤害（改前改后事件完全一样；不是游戏代码）。
import { mkdirSync, writeFileSync } from 'node:fs';
import { session, sleep } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4269', TAG = process.env.TAG ?? 'after';
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/gameplay1/compare'; mkdirSync(OUT, { recursive: true });
const Q = process.env.Q ?? '';
const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=Garen&blue=Garen,Ashe,Annie,Ezreal,Malphite&red=Darius,Ahri,Lux,Jinx,Yasuo&seed=1&sum=default&capture${Q}`);
const { p, G } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 12; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
const settle = async (n = 6) => { for (let i = 0; i < n; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(120); } };
const ff = async (sec: number) => { for (let t = 0; t < sec; t += 30) await G(`G.ff(${Math.min(30, sec - t)})`); };
await ff(90);
// 贴身：敌方德莱厄斯放到玩家右前方 140 单位，血量拉满（只为连续吃伤害）
await G(`(() => { const W = G.world, P = G.player; const D = W.champions(200).find(c => c.def?.id === 'Darius'); D.x = P.x + 140; D.z = P.z - 30; D.hp = D.maxHp = 99999; P.hp = P.maxHp = 99999; window.__D = D; return 1; })()`);
await G('(G.step(1/30), 0)'); await G('(G.step(1/30), 0)');
const hit = (who: 'p2d' | 'd2p', amt: number, type: string, atk: boolean, crit: boolean) => G(`(() => { const W = G.world, P = G.player, D = window.__D; const [s, t] = '${who}' === 'p2d' ? [P, D] : [D, P]; W.damage(s, t, ${amt}, '${type}', ${atk}, ${crit} ? { crit: true } : undefined); })()`);
const run = async (n: number) => { for (let i = 0; i < n; i++) await G('(G.step(1/30), 0)'); };
const shot = async (name: string) => { await p.screenshot({ timeout: 180000, path: `${OUT}/a1_${TAG}_${name}.png` }); };
const frames = async (name: string) => { // 停住时钟前先把画面推到「最拥挤」时刻
  await settle(2); await shot(name);
};
// 场景 1 burst：一秒内 6 次普攻 + 2 次技能 + 1 次真伤 + 敌方 8 次打在玩家身上（改前每次一个飘字，叠成一团）
for (let k = 0; k < 8; k++) {
  await hit('p2d', 62 + k, 'physical', true, false); if (k % 3 === 1) await hit('p2d', 118 + k, 'magic', false, false); if (k === 5) await hit('p2d', 40, 'true', false, false);
  await hit('d2p', 31 + k, 'physical', true, false); if (k % 4 === 2) await hit('d2p', 55, 'magic', false, false);
  await run(4);
}
await run(2); await frames('burst');
// 场景 2 crit：我方暴击（物理 / 魔法）+ 敌方暴击打到我身上
await run(40); await G(`(() => { const P = G.player, D = window.__D; D.x = P.x + 140; D.z = P.z - 30; })()`); await run(1); await settle(1);
await hit('p2d', 214, 'physical', true, true); await run(3); await hit('d2p', 188, 'physical', true, true); await run(3); await hit('p2d', 96, 'physical', true, false); await run(2); await hit('p2d', 302, 'magic', false, true); await run(4);
await frames('crit');
const info = await G(`({ n: G.combatFx?.layer?.count?.() ?? null })`).catch(() => null);
writeFileSync(`${OUT}/a1_${TAG}_info.json`, JSON.stringify({ port: PORT, tag: TAG, info }, null, 1));
await S.e.ctx.browser()?.close().catch(() => {}); process.exit(0);
