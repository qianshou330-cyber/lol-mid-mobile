// gap 局内商店 第 4 批录屏 + 关键帧 + 界面自检（程序2）：推荐页（wad 的 ARAM 推荐）、左侧快速购买面板、所有物品页控件随标签显隐。
// 用法：npx vite --config .gap_assets/vite.gap.config.mjs & npx tsx tools/shots/gap_itemshop_b4.ts [输出目录]
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { open } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/itemshop/4'; mkdirSync(`${OUT}/keyframes`, { recursive: true });
const L = JSON.parse(readFileSync('config/itemshop_layout.json', 'utf8')); const LAY = L.elements as Record<string, any>; const HUD = L.hud;
const W = 1280, H = 960, S = H / 1200; const checks: { name: string; ok: boolean; detail?: string }[] = [];
const ok = (name: string, cond: boolean, detail = '') => { checks.push({ name, ok: cond, detail }); console.log(cond ? '  ok  ' : '  FAIL', name, detail); };
const px = (x: number) => W / 2 + (x - 806) * S, py = (y: number) => H / 2 + (y - 567) * S;
const ctr = (e: any) => [px(e.pos[0] + e.size[0] / 2), py(e.pos[1] + e.size[1] / 2)] as const;
const center = (key: string) => ctr(LAY[key]);
const card = (i: number) => center(`ItemShop_TabView_RecItems/Slots/ItemShop_RecItems_RecItemSlot${i}`);
const rowSlot = (i: number) => center(`ItemShop_TabView_RecItems/Slots/ItemShop_RecItems_CommonlyBuilt_Slot${i}`);
const bootsSlot = (i: number) => ctr(LAY[(HUD.BootsPanelDefinition.slots as string[]).find(k => k.endsWith(`Slot${i}`))!]);
const consSlot = (i: number) => ctr(LAY[(HUD.ConsumablesPanelDefinition.slots as string[]).find(k => k.endsWith(`Slot${i}`))!]);
const tabC = (i: number) => { const k = Object.keys(LAY).find(k => k.startsWith('ItemShop_TabButton/') && k.endsWith('_ClickRegion'))!; const c = center(k); return [c[0] + i * 215 * S, c[1]] as const; };
const statBtn = (() => { const g = Object.values<any>(HUD.statFilters)[1].button as string; const k = Object.keys(LAY).find(k => k.startsWith(g + '/') && k.endsWith('_Region'))!; return center(k); })();

const R = await open(`capture=1&champ=Annie&map=map12&fog=0&seed=1`, '/tmp/gap_itemshop4', W, H); const { G, p } = R;
await G('G.ff(5)'); await G('G.player.items.length = 0'); await G('G.world.hist.clear(G.player)'); await G('G.player.gold = 20000');
const click = async (x: number, y: number) => { await p.mouse.move(x, y); await R.frame(); await p.mouse.down(); await p.mouse.up(); await R.frame(); };
const st = async () => JSON.parse((await G('JSON.stringify(G.itemShop.state())')) as string);
const settle = async () => { await G('G.idle()'); await R.frame(); await G('G.idle()'); await R.frame(); await G('G.idle()'); };
const items = async () => (await G('G.player.items.join(",")')) as string;
const evs = async () => (await G('window.__evs.join(" ")')) as string;
const pbtn = center('ItemShop_PurchaseButton/ItemShop_PurchaseButton_ClickRegion');
const cardIds = (s: any) => (s.rec?.cards ?? []).map((c: string) => c.replace(/x\d+$/, '')).join(',');
const pickCard = async (i: number) => { const c = card(i); await click(c[0], c[1]); await R.hold(0.5); await settle(); };
const buyCard = async (i: number) => { await pickCard(i); await click(pbtn[0], pbtn[1]); await R.hold(0.7); await settle(); await R.hold(0.5); };

R.cap('局内商店 第 4 批：推荐页（数据来自 wad 的大乱斗推荐）', 2.5);
await R.hold(0.5); await G(`window.__evs = []; G.itemShop.onEvent(e => window.__evs.push(e.type + ':' + e.itemId))`);
await p.keyboard.press('p'); await R.hold(0.6); await settle(); await new Promise(r => setTimeout(r, 1500)); await settle(); await R.hold(1.0);
ok('按 P 打开商店，默认仍是「所有物品」页', (await st()).open && (await st()).tab === 'all');
ok('「所有物品」页：列表有装备、能点属性筛选', (await st()).tiles > 0);
R.cap('所有物品页没变。左边两个面板现在有内容：上面是消耗品（灰：商店里还没有，第 5 批），下面是鞋子', 4.5);
await R.snap(`${OUT}/keyframes/t01_all_items_with_quickbuy.png`);

// 1. 点「推荐」标签
R.cap('点「推荐」标签：Annie 背包是空的 → 三张卡 = wad 的起始组合（守护者法球 3112 灰：商店没有；遗失的章节 3802），下面一行是「常规配装」', 6);
await click(...tabC(0)); await R.hold(0.6); await settle(); await R.hold(0.8);
let s = await st();
ok('点推荐标签：切到推荐页', s.tab === 'rec' && s.rec.stage === 'start', JSON.stringify(s.rec));
ok('起始阶段：两张卡 3112、3802（wad 的 StartingItemBundles）', cardIds(s) === '3112,3802');
ok('常规配装一行 9 件，从神话档 6655 开始', s.rec.row.length === 9 && s.rec.row[0] === '6655');
await R.snap(`${OUT}/keyframes/t02_rec_start_annie.png`);
const sx = statBtn; await click(sx[0], sx[1]); await R.hold(0.3);
ok('推荐页里点原来「属性筛选」的位置：没有反应（所有物品页的控件已隐藏）', (await st()).statFilter === '' && (await st()).tab === 'rec');

// 2. 灰卡点不动，亮卡点选 + 购买
R.cap('点灰色的 3112：没反应（商店里没有它，不能买）；点 3802：选中，右边出详情和合成树', 5);
await pickCard(0); { const q = await st(); ok('点灰卡 3112：不选中', q.selected === null, JSON.stringify([q.selected, q.tab, q.open])); }
await pickCard(1); ok('点 3802：选中', (await st()).selected === '3802');
await R.snap(`${OUT}/keyframes/t03_rec_card_selected.png`);
const g0 = Math.round((await G('G.player.gold')) as number);
await click(pbtn[0], pbtn[1]); await R.hold(0.7); await settle(); await R.hold(0.6);
ok('点购买：买下 3802，背包有它', (await items()) === '3802', await items());
ok('界面事件 buy 发出，带 itemId=3802', (await evs()).includes('buy:3802'), await evs());
s = await st();
R.cap('买了 3802 → 推荐自动换档：背包不空了，三张卡 = 第一档（神话 6655 / 6653 / 6656）', 5);
ok('买后换档：不再是起始阶段，三张卡 = 第一档里的 6655、6653、6656', s.rec.stage === 'ranges' && cardIds(s) === '6655,6653,6656', cardIds(s));
await R.snap(`${OUT}/keyframes/t04_rec_after_first_buy.png`);

// 3. 逐档
R.cap('买 6655（三张卡的第一张，3802 是它的部件，合成后背包只剩 6655）→ 这一档完成，换下一档：鞋子 3020 / 3111 / 3158', 5);
await buyCard(0); s = await st();
ok('买了 6655：卡 = 鞋子档 3020、3111、3158', (await items()) === '6655' && cardIds(s) === '3020,3111,3158', `${await items()} / ${cardIds(s)}`);
await R.snap(`${OUT}/keyframes/t05_rec_boots_tier.png`);
R.cap('买鞋子 3020 → 下一档（成型装备数 ≤ 2）4628 / 3102 / 3165', 5);
await buyCard(0); s = await st();
ok('买了 3020：卡 = 4628、3102、3165', cardIds(s) === '4628,3102,3165', cardIds(s));
await R.snap(`${OUT}/keyframes/t06_rec_third_tier.png`);

// 4. 常规配装一行
R.cap('点「常规配装」那一行里的装备 = 选中它（可以再点购买）', 4);
const rr = rowSlot(0); await click(rr[0], rr[1]); await R.hold(0.5); await settle();
s = await st(); ok('点常规配装第 1 格：选中那件', s.selected === s.rec.row[0], `${s.selected} / ${s.rec.row[0]}`);
await R.snap(`${OUT}/keyframes/t07_rec_row_selected.png`);

// 5. 快速购买面板
R.cap('左下鞋子面板：wad 的 BootsQuickBuyData，点第 4 个 = 3006 狂战士胫甲，选中；上面的消耗品面板是灰的，点不动', 6);
const b3 = bootsSlot(3); await click(b3[0], b3[1]); await R.hold(0.5); await settle(); ok('点鞋子面板第 4 格：选中 3006', (await st()).selected === '3006', String((await st()).selected));
const c0 = consSlot(0); await click(c0[0], c0[1]); await R.hold(0.4); await settle(); ok('点灰色的消耗品 2003：选中不变（商店里没有）', (await st()).selected === '3006');
await R.snap(`${OUT}/keyframes/t08_quickbuy_boots_selected.png`);

// 6. 没有数据的英雄
R.cap('wad 里没有大乱斗推荐的英雄（例如 Garen）：推荐页是空的，不编数据', 5);
await G(`G.shopHost.champion = () => 'Garen'`); await G(`G.itemShop.setTab('all')`); await settle(); await G(`G.itemShop.setTab('rec')`); await R.hold(0.6); await settle(); await R.hold(0.6);
s = await st(); ok('Garen：空页，原因 none', s.rec.stage === 'empty' && s.rec.why === 'none' && s.rec.cards.length === 0 && s.rec.row.length === 0, JSON.stringify(s.rec));
await R.snap(`${OUT}/keyframes/t09_rec_empty_garen.png`);
await G(`G.shopHost.champion = () => 'Zed'`); await G(`G.itemShop.setTab('all')`); await settle(); await G(`G.itemShop.setTab('rec')`); await R.hold(0.6); await settle(); await R.hold(0.5);
s = await st(); ok('Zed：两条 ARAM 覆盖分不清，空页（未核实）', s.rec.stage === 'empty' && s.rec.why === 'ambiguous');
await R.snap(`${OUT}/keyframes/t10_rec_empty_zed.png`);
await G(`G.shopHost.champion = () => 'Annie'`);

// 7. 切回所有物品
R.cap('切回「所有物品」：筛选行 / 属性筛选 / 列表都回来了', 4);
await click(...tabC(1)); await R.hold(0.6); await settle(); await R.hold(0.8);
s = await st(); ok('切回所有物品页', s.tab === 'all' && s.tiles > 0 && s.rec === null);
await R.snap(`${OUT}/keyframes/t11_back_to_all_items.png`);
await click(sx[0], sx[1]); await R.hold(0.5); await settle(); { const q = await st(); ok('所有物品页里点属性筛选：有反应', q.statFilter !== '', JSON.stringify([q.statFilter, q.tab, sx])); }
await click(sx[0], sx[1]); await R.hold(0.3);
const g1 = (await G(`(() => { const R = G.shopHost.recipes(); return !!R; })()`)) as boolean; ok('配方数据可用（推荐页卡片的图标 / 名称 / 差价都靠它）', g1);
await p.keyboard.press('Escape'); await R.hold(0.5);
void g0;
const res = await R.finish(`${OUT}/itemshop_b4.mp4`, false);
await R.b.close();
const bad = checks.filter(c => !c.ok); writeFileSync(`${OUT}/b4_ui_check.json`, JSON.stringify({ checks, frames: res.frames }, null, 1));
console.log(bad.length ? `FAIL ${bad.length}` : 'UI ALL OK'); process.exit(bad.length ? 1 : 0);
