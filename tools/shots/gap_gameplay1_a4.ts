// gameplay1 A4：峡谷手机点选描边 改前 / 改后（iPhone 16 横屏 852×393 DPR 3）。
// 用法：PORT=4269 TAG=before|after [OUT=<目录>] npx tsx tools/shots/gap_gameplay1_a4.ts
// 流程：把一个敌方英雄放到玩家身边（演示站位）→ 真触摸（CDP touchStart/End）短按它 → 截 点选前 / 点选后 → 点空地取消 → 截。读 __gap7.selIn.selected 判断描边目标。
import { mkdirSync, writeFileSync } from 'node:fs';
import { session, sleep } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4269', TAG = process.env.TAG ?? 'after';
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/gameplay1/a_rest/a4'; mkdirSync(OUT, { recursive: true });
const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=Garen&blue=Garen,Ashe,Annie,Ezreal,Malphite&red=Darius,Ahri,Lux,Jinx,Yasuo&seed=1&sum=default&capture`);
const { p, G, e } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 12; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
const settle = async (n = 6) => { for (let i = 0; i < n; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(120); } };
const run = async (n: number) => { for (let i = 0; i < n; i++) await G('(G.step(1/30), 0)'); };
const shot = async (name: string) => { await settle(2); await p.screenshot({ timeout: 180000, scale: 'css', path: `${OUT}/a4_${TAG}_${name}.png` }); };
await run(60);
await G(`(() => { const W = G.world, P = G.player; P.x = P.px = 7400; P.z = P.pz = 7400; const D = W.champions(200).find(c => c.def?.id === 'Darius'); D.x = D.px = 7400 + 90; D.z = D.pz = 7400 - 60; D.hp = D.maxHp; })()`); await run(40); await settle(3);
const cdp = (type: string, pts: any[]) => e.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts } as any);
const sel = () => G(`(() => ({ selIn: (window.__gap7?.selIn?.selected?.name) ?? null, extras: (window.__touch?.extras?.selected?.name) ?? null }))()`);
const pos = await G(`(() => { const W = G.world; const D = W.champions(200).find(c => c.def?.id === 'Darius'); const r = window.__gap7?.screenOf?.(D); return r ?? null; })()`);
const info: any = { TAG, pos, before: await sel() };
await shot('0_none');
if (pos) {
  const x = pos[0], y = pos[1]; // 英雄中部（screenOf 已取血条高度的 0.45）
  await cdp('touchStart', [{ x, y, id: 1 }]); await run(3); await cdp('touchEnd', []); await run(4); await settle(2);
  info.tap = { x, y }; info.afterTap = await sel(); await shot('1_selected');
  await run(30); await shot('2_selected_1s');
  await cdp('touchStart', [{ x: 560, y: 120, id: 1 }]); await run(3); await cdp('touchEnd', []); await run(4); await settle(2);
  info.afterEmpty = await sel(); await shot('3_cleared');
}
writeFileSync(`${OUT}/a4_${TAG}.json`, JSON.stringify(info, null, 1)); console.log(JSON.stringify(info));
await S.e.ctx.browser()?.close().catch(() => {}); process.exit(0);
