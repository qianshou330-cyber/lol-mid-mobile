// gap 局内商店 第 2 批录屏 + 关键帧 + 界面自检（程序2）：合成树、「可合成为」、下拉列表、差价购买、栏位规则。
// 用法：npx vite --config .gap_assets/vite.gap.config.mjs & npx tsx tools/shots/gap_itemshop_b2.ts [输出目录]
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { open } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/itemshop/2'; mkdirSync(`${OUT}/keyframes`, { recursive: true });
const LAY = JSON.parse(readFileSync('config/itemshop_layout.json', 'utf8')).elements as Record<string, any>;
const W = 1280, H = 960, S = H / 1200; const checks: { name: string; ok: boolean; detail?: string }[] = [];
const ok = (name: string, cond: boolean, detail = '') => { checks.push({ name, ok: cond, detail }); console.log(cond ? '  ok  ' : '  FAIL', name, detail); };
const px = (x: number) => W / 2 + (x - 806) * S, py = (y: number) => H / 2 + (y - 567) * S;
const center = (key: string) => { const e = LAY[key]; return [px(e.pos[0] + e.size[0] / 2), py(e.pos[1] + e.size[1] / 2)] as const; };

const R = await open(`capture=1&champ=Garen&map=map12&fog=0&seed=1`, '/tmp/gap_itemshop2', W, H); const { G, p } = R;
await G('G.ff(5)'); await G('G.player.gold = 5000');
const click = async (x: number, y: number) => { await p.mouse.move(x, y); await R.frame(); await p.mouse.down(); await p.mouse.up(); await R.frame(); };
const st = async () => JSON.parse((await G('JSON.stringify(G.itemShop.state())')) as string);
const info = async () => JSON.parse((await G('JSON.stringify(G.itemShop.treeInfo())')) as string);
const tiles = async () => JSON.parse((await G('JSON.stringify(G.itemShop.treeTiles())')) as string) as { path: string; id: string; name: string; x: number; y: number; w: number; h: number; owned: boolean; cost: number }[];
const settle = async () => { await G('G.idle()'); await R.frame(); await G('G.idle()'); await R.frame(); await G('G.idle()'); };
const gold = async () => Math.round((await G('G.player.gold')) as number);
const items = async () => (await G('G.player.items.join(",")')) as string;
const pbtn = center('ItemShop_PurchaseButton/ItemShop_PurchaseButton_ClickRegion');
const pick = async (id: string) => { await G(`G.itemShop.select(${JSON.stringify(id)})`); await settle(); await R.hold(0.4); await settle(); };

R.cap('局内商店 第 2 批：合成树与差价购买', 2.5);
await R.hold(0.5); await p.keyboard.press('p'); await R.hold(0.6); await settle(); await new Promise(r => setTimeout(r, 1500)); await settle(); await R.hold(1.2);
ok('按 P 打开商店', (await st()).open);

// 1. 合成树 + 可合成为
R.cap('选中 3044 净蚀：上方「可合成为」，中间合成树（净蚀 ← 红水晶 + 长剑），价格 = 整件价（什么都没买）', 4.5);
await pick('3044'); await R.hold(1.5); await settle();
const i1 = await info(); const t1 = await tiles();
ok('3044 合成树：根 + 2 个部件（红水晶、长剑）', i1.tree.children.length === 2 && t1.length === 3, t1.map(t => t.name).join('/'));
ok('什么都没买：净价 = 整件价 1100', i1.net === 1100);
ok('合成树的每一格都画出来了（3 格）', t1.length === 3);
await R.snap(`${OUT}/keyframes/t01_tree_3044.png`);

// 2. 可合成为：红水晶有二十多种，第 7 格变成「+N 件更多装备」
R.cap('选中 1028 红水晶：能合成 20 多种装备，7 个格只放 6 个，第 7 格是「+N件更多装备」', 4);
await pick('1028'); await R.hold(1.0); await settle();
const i2 = await info(); ok('1028 红水晶「可合成为」超过 7 件', i2.into.length > 7, `${i2.into.length} 件`);
ok('1028 没有部件（合成树不画）', (await tiles()).length === 0);
await R.snap(`${OUT}/keyframes/t02_builds_into_overflow.png`);
R.cap('点「+N件更多装备」→ 展开下拉列表，鼠标放上去高亮；滚轮可以滚；点一行 → 选中那件', 6);
const ob = center('BuildsInto/ItemShop_BuildsInto_OverflowButton/ItemShop_BuildsInto_Overflow_Region');
await click(ob[0], ob[1]); await R.hold(0.6); await settle(); await R.hold(0.8);
ok('点溢出按钮展开下拉列表', (await info()).intoOpen === true);
await p.mouse.move(px(1179), py(330 + 60)); await R.hold(0.7); await R.snap(`${OUT}/keyframes/t03_droplist_open.png`);
await p.mouse.wheel(0, 100); await R.hold(0.5); await settle(); await R.hold(0.5); await R.snap(`${OUT}/keyframes/t04_droplist_scrolled.png`);
const picked = await G(`(() => { const R = G.shopHost.recipes(); const sh = G.shopHost.shop(); const names = new Set(sh.map(i=>i.name)); const l = R.intoOf('1028', n=>names.has(n.name)).slice(6).map(n=>sh.find(i=>i.name===n.name).id); return l[1]; })()`) as string;
await click(px(1179), py(330 + 60)); await R.hold(0.6); await settle(); await R.hold(0.8);
const s3 = await st(); ok('点下拉列表的一行：选中那一件、下拉列表收起', s3.selected !== '1028' && (await info()).intoOpen === false, `选中 ${s3.selected}（滚轮滚了一行时第 2 行 = ${picked}）`);
await R.snap(`${OUT}/keyframes/t05_droplist_picked.png`);

// 3. 点合成树里的部件 → 选中该部件
R.cap('回到 3044：点合成树里的「红水晶」→ 选中红水晶（可以再买它）', 3.5);
await pick('3044'); const tt = (await tiles()).find(t => t.name === '红水晶')!; await click(tt.x + tt.w / 2, tt.y + tt.h / 2); await R.hold(0.6); await settle(); await R.hold(0.8);
ok('点树里的部件选中它', (await st()).selected === '1028');
await R.snap(`${OUT}/keyframes/t06_click_component.png`);

// 4. 差价购买
await pick('3044'); const g0 = await gold();
R.cap('差价购买：先买红水晶（400）。3044 净蚀：树里红水晶打勾，价格 1100 → 700', 5);
await pick('1028'); await click(pbtn[0], pbtn[1]); await R.hold(0.8); await settle(); await R.hold(0.8);
ok('买了红水晶：金币 −400，栏里有它', (await gold()) === g0 - 400 && (await items()) === '1028', `金币 ${await gold()}`);
await pick('3044'); await R.hold(1.0); const i4 = await info(); const t4 = await tiles();
ok('持有红水晶：3044 的净价 = 1100 − 400 = 700', i4.net === 700, String(i4.net));
ok('合成树里红水晶打了勾（已持有）', t4.find(t => t.name === '红水晶')!.owned === true && t4.find(t => t.name === '长剑')!.owned === false);
const tileCost = await G(`(() => { const t = G.itemShop.tileAt('3044'); return !!t; })()`); void tileCost;
await R.snap(`${OUT}/keyframes/t07_discount_one.png`);
R.cap('再买一把长剑（商店里是 771036，标价 400；配方里的长剑 1036 是 350）→ 3044 只差合成费 350', 5);
await pick('771036'); await click(pbtn[0], pbtn[1]); await R.hold(0.8); await settle(); await R.hold(0.6);
await pick('3044'); await R.hold(1.0); const i5 = await info(); const t5 = await tiles();
ok('持有红水晶 + 长剑：3044 的净价 = 合成费 350', i5.net === 350, String(i5.net));
ok('两个部件都打了勾', t5.filter(t => t.owned).length === 2);
await R.snap(`${OUT}/keyframes/t08_discount_two.png`);
const g1 = await gold();
R.cap('点「购买」→ 付 350：红水晶和长剑并入，栏里只剩 3044 净蚀', 5);
await click(pbtn[0], pbtn[1]); await R.hold(0.8); await settle(); await R.hold(1.0);
ok('只付了合成费 350', g1 - (await gold()) === 350, `付 ${g1 - (await gold())}`);
ok('部件被并入，栏里只剩净蚀', (await items()) === '3044', await items());
await R.snap(`${OUT}/keyframes/t09_combined.png`);
ok('属性等于净蚀的属性（部件的被换掉）', await G(`(() => { const P = G.player, s = G.shopHost.shop().find(i => i.id === '3044').stats; return Math.abs(P.itemStats.ad - s.ad) < 1e-6 && Math.abs(P.itemStats.hp - s.hp) < 1e-6; })()`) === true);

// 5. 栏位规则
R.cap('栏位：6 格全满、没有可并入的部件 → 买不了（提示「装备栏已满」）', 4);
await G(`(() => { const P = G.player; P.items = []; for (let i = 0; i < 6; i++) G.world.buy(P, G.shopHost.shop().find(s => s.id === '1001')); P.gold = 5000; })()`); await R.hold(0.5);
await pick('3044'); const gF = await gold(); await click(pbtn[0], pbtn[1]); await R.hold(1.0);
ok('6 格满：买不了，金币不变', (await gold()) === gF && (await G('G.player.items.length')) === 6);
await R.snap(`${OUT}/keyframes/t10_full.png`);
R.cap('6 格全满，但其中 2 个是 3044 的部件 → 并入后有空位，可以买', 4.5);
await G(`(() => { const P = G.player; P.items = []; const sh = G.shopHost.shop(); for (const id of ['1001','1001','1001','1001','1028','771036']) G.world.buy(P, sh.find(s => s.id === id)); P.gold = 5000; })()`); await R.hold(0.5);
await pick('3044'); await R.hold(0.8); await click(pbtn[0], pbtn[1]); await R.hold(1.0); await settle(); await R.hold(0.8);
ok('6 格满、并入 2 个部件：能买（栏里 5 件）', (await G('G.player.items.length')) === 5 && (await G('G.player.items.includes("3044")')) === true, await items());
await R.snap(`${OUT}/keyframes/t11_full_but_ok.png`);
R.cap('金币刚好够差价、不够整件价：持有红水晶，金币 700 买 3044 净蚀（整件价 1100）', 4.5);
await G(`(() => { const P = G.player; P.items = []; const sh = G.shopHost.shop(); G.world.buy(P, sh.find(s => s.id === '1028')); P.gold = 700; })()`); await R.hold(0.4);
await pick('3044'); await click(pbtn[0], pbtn[1]); await R.hold(0.8); await settle(); await R.hold(0.8);
ok('金币 700 = 差价：买成了，金币 0', (await gold()) === 0 && (await items()) === '3044', `金币 ${await gold()}`);
await R.snap(`${OUT}/keyframes/t12_exact_gold.png`);
await G('G.shopHost.shop().length'); await p.keyboard.press('Escape'); await R.hold(0.5);

const res = await R.finish(`${OUT}/itemshop_b2.mp4`, false);
await R.b.close();
const bad = checks.filter(c => !c.ok); writeFileSync(`${OUT}/b2_ui_check.json`, JSON.stringify({ checks, frames: res.frames }, null, 1));
console.log(bad.length ? `FAIL ${bad.length}` : 'UI ALL OK'); process.exit(bad.length ? 1 : 0);
