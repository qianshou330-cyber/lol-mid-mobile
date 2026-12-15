// gameplay1 A3：峡谷手机死亡界面 改前 / 改后（iPhone 16 横屏 852×393 DPR 3）。
// 用法：PORT=4269 TAG=before|after [OUT=<目录>] npx tsx tools/shots/gap_gameplay1_a3.ts
// 流程：开局快进 → 敌方英雄 / 兵 / 塔各对玩家造成伤害（W.damage，只为演示死亡回顾的数据；物理 / 魔法 / 真实各一些）→ 最后一击致死 → 截 阵亡当帧、+2 s、（改后）点面板展开、复活后。
import { mkdirSync, writeFileSync } from 'node:fs';
import { session, sleep } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4269', TAG = process.env.TAG ?? 'after';
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/gameplay1/a_rest/a3'; mkdirSync(OUT, { recursive: true });
const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=Garen&blue=Garen,Ashe,Annie,Ezreal,Malphite&red=Darius,Ahri,Lux,Jinx,Yasuo&seed=1&sum=default&capture`);
const { p, G, e } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 12; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
const settle = async (n = 6) => { for (let i = 0; i < n; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(120); } };
const run = async (n: number) => { for (let i = 0; i < n; i++) await G('(G.step(1/30), 0)'); };
const shot = async (name: string) => { await settle(2); await p.screenshot({ timeout: 180000, scale: 'css', path: `${OUT}/a3_${TAG}_${name}.png` }); };
await run(60);
await G(`(() => { const W = G.world, P = G.player; P.x = 7400; P.z = 7400; P.px = 7400; P.pz = 7400; })()`); await run(2);
const info: any = { TAG };
const hit = (id: string, amt: number, type: string, atk: boolean) => G(`(() => { const W = G.world, P = G.player; const D = W.champions(200).find(c => c.def?.id === '${id}'); if (!D) return 'none'; W.damage(D, P, ${amt}, '${type}', ${atk}); return P.hp; })()`);
info.pre = await G(`({ hp: G.player.hp, maxHp: G.player.maxHp, alive: G.player.alive })`);
await hit('Darius', 160, 'physical', true); await run(6); await hit('Ahri', 210, 'magic', false); await run(6); await hit('Lux', 180, 'magic', false); await run(6);
await hit('Jinx', 140, 'physical', true); await run(6); await hit('Darius', 120, 'true', false); await run(6);
await G(`(() => { const W = G.world, P = G.player; const D = W.champions(200).find(c => c.def?.id === 'Ahri'); W.damage(D, P, Math.ceil(P.hp) + 5, 'magic', false); })()`); await run(3); await settle(3);
info.dead = await G(`({ alive: G.player.alive, respawnIn: +(G.player.respawnAt - G.world.time).toFixed(1), snap: !!G.recap?.log?.snap })`);
await shot('dead_0');
await run(60); await shot('dead_2s');
if (TAG === 'after') {
  const r = await p.evaluate(`(() => { const e = document.querySelector('#rd-card'); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + 20, w: b.width, h: b.height, l: b.left, t: b.top }; })()`) as any;
  info.card = r;
  if (r) { const cdp = (type: string, pts: any[]) => e.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts } as any); await cdp('touchStart', [{ x: r.x, y: r.y, id: 1 }]); await run(2); await cdp('touchEnd', []); await run(4); await shot('dead_detail'); info.card2 = await p.evaluate(`(() => { const b = document.querySelector('#rd-card').getBoundingClientRect(); return { w: b.width, h: b.height, l: b.left, t: b.top }; })()`); }
}
await G('G.ff(Math.max(0, G.player.respawnAt - G.world.time) + 0.5)'); await settle(4); await shot('respawned');
info.after = await G(`({ alive: G.player.alive, card: !!document.querySelector('#rd-card.on') })`);
writeFileSync(`${OUT}/a3_${TAG}.json`, JSON.stringify(info, null, 1)); console.log(JSON.stringify(info));
await S.e.ctx.browser()?.close().catch(() => {}); process.exit(0);
