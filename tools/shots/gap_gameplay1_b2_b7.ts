// gameplay1 batch2 B7：厄塔汗（只峡谷）改前 / 改后截图（iPhone 16 横屏 852×393 DPR 3）。
// 用法：PORT=4269 TAG=after OUT=<目录> npx tsx tools/shots/gap_gameplay1_b2_b7.ts   （FORM=ruinous|voracious，默认 ruinous）
// 场景用调试入口（不是游戏代码）：玩家站到上路坑位旁；改后版直接调 W.atakhan 的 lock / spawn（跳过 14:00 / 20:00 等待），
// 再用 W.damage 让玩家打死厄塔汗、打掉一朵长好的玫瑰。改前版没有 W.atakhan，只拍同一位置。
import { mkdirSync, writeFileSync } from 'node:fs';
import { session, sleep } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4269', TAG = process.env.TAG ?? 'after', FORM = process.env.FORM ?? 'ruinous';
const OUT = process.env.OUT ?? '/tmp/gp2/b7'; mkdirSync(OUT, { recursive: true });
const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=Garen&blue=Garen,Ashe,Annie,Ezreal,Malphite&red=Darius,Ahri,Lux,Jinx,Yasuo&seed=1&sum=default&capture`);
const { p, G } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 12; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
const settle = async (n = 3) => { for (let i = 0; i < n; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(150); } };
const run = async (n: number) => { for (let i = 0; i < n; i++) await G('(G.step(1/30), 0)'); };
const shot = async (name: string) => { await settle(); await p.screenshot({ timeout: 180000, path: `${OUT}/b7_${TAG}_${name}.png` }); };
await G('G.ff(30)'); await G('G.ff(30)');
// 玩家站到坑位旁（上路河道口，推测坑位），让坑位落在画面中下部
const PIT = [3250, 11300];
const tp = `(() => { const W = G.world, P = G.player; const x = ${PIT[0]} - 250, z = ${PIT[1]} + 450; P.x = P.px = x; P.z = P.pz = z; P.path = []; P.dest = null; P.target = null; P.ai.hold = true; return [W.nav.walkable(x, z), W.nav.walkable(${PIT[0]}, ${PIT[1]})]; })()`;
const info: any = { port: PORT, tag: TAG, form: FORM };
info.walk = await G(tp); await run(40); await G(tp); await run(4);
const has = await G('!!G.world.atakhan');
info.has = has;
if (!has) { await shot('pit'); }
else {
  info.spawn = await G(`(() => { const A = G.world.atakhan; A.score.top = ${FORM === 'ruinous' ? 1e6 : 1}; A.score.bot = 0; A.lock(); A.spawn(); const u = A.unit; return { side: A.side, form: A.form, hp: Math.round(u.maxHp), x: u.x, z: u.z }; })()`);
  await G(tp); await run(8); await shot('spawn');
  // 形态：让厄塔汗进战斗，等到第一次形态技能（灭尽收缩圆环 / 渴血吸血圈），截在中途
  await G(`(() => { const A = G.world.atakhan, P = G.player; A.unit.target = P; A.unit.ai.aggro = true; P.invuln = true; })()`);
  let k = 0; for (; k < 900; k++) { await G('(() => { const A = G.world.atakhan; A.unit.target = G.player; A.unit.ai.returning = false; G.step(1/30); return 0; })()'); const hits = await G('(G.world.atakhan.unit.ai.cs?.formHits ?? 0)'); if (hits >= 3) break; }
  info.formStep = k; await G(tp); await shot('form');
  // 击杀奖励：玩家打死厄塔汗
  info.kill = await G(`(() => { const W = G.world, A = W.atakhan, P = G.player; P.invuln = false; const inv0 = A.unit.invuln; A.unit.invuln = false; A.unit.ai.returning = false; W.damage(P, A.unit, 1e7, 'true'); return { alive: A.unit.alive, slainBy: A.slainBy, petals: A.petals, crown: A.crown, peaceful: A.peaceful, falseLife: P.ai.atkFalseLife, ad: P.ad, ap: P.ap, roses: A.roses.length, inv0 }; })()`);
  await run(20); await shot('reward');
  // 血玫瑰：等 30 秒长好，打掉最近的一朵
  await G('G.ff(31)'); await G(tp); await run(4);
  info.rose = await G(`(() => { const W = G.world, A = W.atakhan, P = G.player; const r = A.roses.filter(o => o.alive && !o.invuln).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z)); const before = A.petals[P.team]; const xp0 = P.xp; const t = r[0]; if (t) W.damage(P, t, 10, 'true'); return { grown: r.length, large: t?.ai.large, before, after: A.petals[P.team], xpGain: P.xp - xp0, ad: P.ad, ap: P.ap }; })()`);
  await run(10); await shot('rose');
}
writeFileSync(`${OUT}/b7_${TAG}_info.json`, JSON.stringify(info, null, 1));
await S.e.ctx.browser()?.close().catch(() => {}); process.exit(0);
