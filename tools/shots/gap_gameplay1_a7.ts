// gameplay1 A7：峡谷手机主动道具键 改前 / 改后（iPhone 16 横屏 852×393 DPR 3）。
// 用法：PORT=4269 TAG=after MAP=map11|map12 [OUT=<目录>] npx tsx tools/shots/gap_gameplay1_a7.ts
// 流程：开局在泉水里 → 用商店界面同一个入口（shopHost.tryBuy → order('buy')）买 4 件有主动的装备 → 关商店 → 玩家掉血 → 真触摸（CDP touchStart/End）点第 1 个键 → 截 用前 / +0.3 s / +2 s。
import { mkdirSync, writeFileSync } from 'node:fs';
import { session, sleep } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4269', TAG = process.env.TAG ?? 'after', MAP = process.env.MAP ?? 'map11';
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/gameplay1/compare'; mkdirSync(OUT, { recursive: true });
const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=${MAP}&champ=Garen&blue=Garen,Ashe,Annie,Ezreal,Malphite&red=Darius,Ahri,Lux,Jinx,Yasuo&seed=1&sum=default&capture`);
const { p, G, e } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 12; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
const settle = async (n = 6) => { for (let i = 0; i < n; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(120); } };
const run = async (n: number) => { for (let i = 0; i < n; i++) await G('(G.step(1/30), 0)'); };
const shot = async (name: string) => { await settle(2); await p.screenshot({ timeout: 180000, scale: 'css', path: `${OUT}/a7_${TAG}_${name}${MAP === 'map11' ? '' : '_' + MAP}.png` }); };
await run(60);
await G(`(() => { const P = G.player; P.gold = 20000; })()`);
const bought = await G(`(() => { const S = window.__touch.h.shop.shop(); const want = ['2003', '3157', '3107', '3143', '3190', '3222', '3748', '4005']; const got = []; for (const id of want) { if (got.length >= 4) break; const it = S.find(i => i.id === id); if (!it) continue; const r = window.__touch.h.shop.tryBuy(it); got.push([id, r]); } return { got, items: G.player.items.slice() }; })()`);
await run(5); await settle(4);
await G(`(() => { const P = G.player; P.x = 7400; P.z = 7400; P.hp = Math.round(P.maxHp * 0.35); })()`); await run(2); await settle(3); // 离开泉水（泉水自带回血会盖掉药水效果）
await shot('layout'); // 改后：4 个键；改前：没有键（同样持有这些装备）
const geo = await p.evaluate(`(() => {
  const out = { items: [], others: [] }; const vis = e => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' ? r : null; };
  document.querySelectorAll('#tc-root .tc-item:not(.tc-ward)').forEach(e => { const r = vis(e); if (r) out.items.push({ id: e.dataset.id, slot: e.dataset.item, x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }); });
  document.querySelectorAll('#tc-root .tc-btn, #tc-root .tc-plus, #tc-root .mh-gear, #tc-root .mh-score, #tc-root [class*=mh-]').forEach(e => { if (e.classList.contains('tc-item') && !e.classList.contains('tc-ward')) return; const r = vis(e); if (r && r.width < 200 && r.height < 200) out.others.push({ cls: e.className.toString().slice(0, 40), x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }); });
  return out; })()`) as any;
const ov: any[] = [];
for (const a of geo.items) for (const b of geo.others) { const d = Math.hypot(a.x - b.x, a.y - b.y), need = a.w / 2 + Math.min(b.w, b.h) / 2; if (d < need) ov.push({ item: a.slot, other: b.cls, d: +d.toFixed(1), need: +need.toFixed(1) }); }
const pair: any[] = []; for (let i = 0; i < geo.items.length; i++) for (let j = i + 1; j < geo.items.length; j++) { const a = geo.items[i], b = geo.items[j]; pair.push(+(Math.hypot(a.x - b.x, a.y - b.y) - (a.w + b.w) / 2).toFixed(1)); }
const info: any = { MAP, TAG, bought, geo: { items: geo.items, nOthers: geo.others.length }, overlapWithOthers: ov, itemGapPx: pair };
if (TAG === 'after' && geo.items.length) {
  const st = async () => G(`(() => { const P = G.player, W = G.world; return { t: +W.time.toFixed(2), hp: Math.round(P.hp), maxHp: Math.round(P.maxHp), items: P.items.slice(), badge0: W.items?.cons.badge(P, '2003') ?? null, x: Math.round(P.x), z: Math.round(P.z) }; })()`);
  const c = geo.items[0]; info.noTapStart = await st(); await run(30); info.noTapEnd = await st(); info.useBefore = info.noTapEnd; await shot('use_before'); // 先 1 s 不点：自然回血斜率作对照
  const cdp = (type: string, pts: any[]) => e.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts } as any);
  await cdp('touchStart', [{ x: c.x, y: c.y, id: 1 }]); await run(4); await cdp('touchEnd', []); await run(4); await shot('use_0'); info.use0 = await st();
  await run(9); await shot('use_1'); info.use1 = await st(); // ≈ +0.45 s（含按下 4 帧 + 4 帧）
  await run(60); await shot('use_2'); info.use2 = await st(); // ≈ +2.5 s
  info.tapLog = await G('(window.__touch.h.log?.slice?.(-3) ?? null)').catch(() => null);
}
writeFileSync(`${OUT}/a7_${TAG}_${MAP}.json`, JSON.stringify(info, null, 1));
console.log(JSON.stringify(info));
await S.e.ctx.browser()?.close().catch(() => {}); process.exit(0);
