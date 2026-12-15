// T-33 P-B1 峡谷手机商店截图 + DOM 布局检查（只峡谷），iPhone 16 横屏 852×393 DPR 3。
// 用法：PORT=4269 TAG=after [MAP=map11] [OUT=<目录>] npx tsx tools/shots/rift_shop.ts
// 英雄 = 盖伦（config/shop_recommend.json 的 map11 段只有 14 个英雄有推荐，盖伦在内；录屏是劫的推荐页）
// 流程：进对局（出生在泉水，开局金币）→ 开商店（推荐页）截图 → 真点「布甲」格 + 购买键（走 touchBuy → 指令队列）→ 选一件用到布甲的装备（合成树：布甲打勾、差价）→ 属性页 → 战士页 → 选背包格（出售键）→ 撤销
// 输出：<OUT>/shots/<TAG>_<MAP>_shop_{rec,tree,detail,fighter,sell}.png，<OUT>/logs/shop_<TAG>_<MAP>.json
import { mkdirSync, writeFileSync } from 'node:fs';
import cfg from '../../config/champions.json';
import { session, sleep, SAFE } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4269', TAG = process.env.TAG ?? 'after', MAP = process.env.MAP ?? 'map11';
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/rift_online/ui_pages';
const D = `${OUT}/shots`; mkdirSync(D, { recursive: true }); mkdirSync(`${OUT}/logs`, { recursive: true });
const CH = (cfg.champions as { id: string }[]).map(c => c.id);
const blue = MAP === 'map11' ? ['Garen', 'Ashe', 'Annie', 'Ezreal', 'Malphite'] : CH.slice(0, 5);
const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=${MAP}&champ=Garen&blue=${blue.join(',')}&red=${CH.slice(5, 10).join(',')}&seed=1&sum=default&capture`);
const { e, p, G, step } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 12; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
const RS = '(window.__touch.shop.rift || window.__touch.shop)';
/** DOM 检查：#rs-shop 里所有 data-act 可见元素 ≥ 44×44、在安全区内；可见文字字号 ≥ 12 */
const check = () => G(`(() => { const S = ${JSON.stringify(SAFE)}; const root = document.querySelector('#rs-shop') || document.querySelector('#mh-shop'); const out = { hit: [], safe: [], small: [], n: 0 };
  const list = root.querySelector('.list'); const lr = list ? list.getBoundingClientRect() : null;
  for (const el of root.querySelectorAll('[data-act]')) { const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue; if (lr && list.contains(el) && (r.bottom <= lr.top || r.top >= lr.bottom)) continue; out.n++; const a = el.dataset.act;
    if (r.width < 44 - 0.01 || r.height < 44 - 0.01) out.hit.push([a, Math.round(r.width), Math.round(r.height)]);
    if (r.left < S.l - 0.5 || r.right > S.w - S.r + 0.5 || r.bottom > S.h - S.b + 0.5 || r.top < S.t - 0.5) out.safe.push([a, Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]); }
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let t; while ((t = w.nextNode())) { if (!t.textContent.trim()) continue; const el = t.parentElement; const r = el.getBoundingClientRect(); if (!r.width) continue; const fs = parseFloat(getComputedStyle(el).fontSize); if (fs < 12) out.small.push([t.textContent.trim().slice(0, 12), fs]); }
  out.pass = !out.hit.length && !out.safe.length && !out.small.length; return out; })()`);
const settle = async () => { for (let i = 0; i < 6; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(150); } };
const tapAct = async (act: string) => { const q = await G(`${RS}.pos(${JSON.stringify(act)})`); if (!q || !q.vis) return null; await S.tap(q.x, q.y); await settle(); return [Math.round(q.x), Math.round(q.y)]; };
const shot = async (n: string) => { await settle(); await sleep(400); await p.screenshot({ timeout: 180000, path: `${D}/${TAG}_${MAP}_shop_${n}.png` }); return check(); };
const res: any = { port: PORT, tag: TAG, map: MAP };
await G('G.shop(true)'); await settle(); await sleep(1500);
res.gold0 = await G('G.shopHost.gold()');
res.rec = await shot('rec');
// 布甲（300，开局买得起）在防御页「基础装备」→ 真点分类 / 格子 / 购买键
res.tapFighter = await tapAct('tab:defense');
res.tapSword = await tapAct('item:1029') ?? (await G(`${RS}.act('item:1029')`), 'act');
res.tapBuy = await tapAct('buy'); await step(4); await settle();
res.owned = await G('G.shopHost.ownedIds()'); res.gold1 = await G('G.shopHost.gold()');
// 选一件用到布甲、部件最多的装备 → 合成树
const target = await G(`(() => { const R = G.shopHost.recipes(); const ids = G.shopHost.shop().map(i => i.id).filter(id => { const n = R.node(id); return n && n.from.includes('1029') && n.into.length === 0 && n.from.length >= 2; }).sort((a, b) => R.node(b).from.length - R.node(a).from.length); return ids[0] || R.node('1029').into[0]; })()`);
res.target = target;
await G(`${RS}.act('tab:rec')`); await G(`${RS}.act('item:${target}')`); await G(`${RS}.act('side:tree')`); await settle();
res.recAfter = await shot('rec_owned');
res.tree = await shot('tree');
res.tapDetail = await tapAct('side:detail'); res.detail = await shot('detail');
await tapAct('side:tree'); res.tapFighter2 = await tapAct('tab:fighter'); res.fighter = await shot('fighter');
res.tapInv = await tapAct('inv:0'); res.sell = await shot('sell');
res.tapUndo = await tapAct('undo'); await step(4); await settle(); res.ownedAfterUndo = await G('G.shopHost.ownedIds()'); res.gold2 = await G('G.shopHost.gold()');
res.log = await G(`${RS}.log || []`);
res.tapClose = await tapAct('close'); res.closed = await G('!document.querySelector("#rs-shop.on")');
res.errors = e.errors; writeFileSync(`${OUT}/logs/shop_${TAG}_${MAP}.json`, JSON.stringify(res, null, 1));
const sum = (c: any) => c && { pass: c.pass, n: c.n, hit: c.hit.slice(0, 4), safe: c.safe.slice(0, 4), small: c.small.slice(0, 4) };
console.log(JSON.stringify({ gold: [res.gold0, res.gold1, res.gold2], owned: res.owned, undo: res.ownedAfterUndo, target, log: res.log, closed: res.closed, rec: sum(res.rec), tree: sum(res.tree), detail: sum(res.detail), fighter: sum(res.fighter), sell: sum(res.sell), taps: [res.tapFighter, res.tapSword, res.tapBuy, res.tapInv, res.tapUndo, res.tapClose], errors: e.errors.slice(0, 5) }));
await e.b.close();
