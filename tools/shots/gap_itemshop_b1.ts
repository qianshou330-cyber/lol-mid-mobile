// gap 局内商店 第 1 批录屏 + 关键帧 + 界面自检（程序2）：原版版面的商店窗口、标签、搜索、属性筛选、分组网格、装备详情（wad 数值）、购买路径、界面事件。
// 用法：npx vite --config .gap_assets/vite.gap.config.mjs & npx tsx tools/shots/gap_itemshop_b1.ts [输出目录]
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { open } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/itemshop/1'; mkdirSync(`${OUT}/keyframes`, { recursive: true });
const LAY = JSON.parse(readFileSync('config/itemshop_layout.json', 'utf8')).elements as Record<string, any>;
const W = 1280, H = 960, S = H / 1200; const checks: { name: string; ok: boolean; detail?: string }[] = [];
const ok = (name: string, cond: boolean, detail = '') => { checks.push({ name, ok: cond, detail }); console.log(cond ? '  ok  ' : '  FAIL', name, detail); };
const px = (x: number) => W / 2 + (x - 806) * S, py = (y: number) => H / 2 + (y - 567) * S;
const center = (key: string) => { const e = LAY[key]; return [px(e.pos[0] + e.size[0] / 2), py(e.pos[1] + e.size[1] / 2)] as const; };

const R = await open(`capture=1&champ=Garen&map=map12&fog=0&seed=1`, '/tmp/gap_itemshop1', W, H); const { G, p } = R;
await G('G.ff(5)'); await G('G.player.gold = 1200');
await G('window.__ev = []; G.itemShop.onEvent(e => window.__ev.push(e))');
const evs = async () => (await G('JSON.stringify(window.__ev)').then(s => JSON.parse(s as string))) as { type: string; itemId: string | null }[];
const click = async (x: number, y: number) => { await p.mouse.move(x, y); await R.frame(); await p.mouse.down(); await p.mouse.up(); await R.frame(); };
const st = async () => JSON.parse((await G('JSON.stringify(G.itemShop.state())')) as string);
const settle = async () => { await G('G.idle()'); await R.frame(); await G('G.idle()'); };

R.cap('局内商店（原版版面）：按 P 打开', 2.5);
await R.hold(0.5); await p.keyboard.press('p'); await R.hold(0.5); await settle(); await new Promise(r => setTimeout(r, 1200)); await settle(); await R.hold(1.5);
ok('按 P 打开商店', (await st()).open); ok('打开时发出 open 事件', (await evs()).some(e => e.type === 'open'));
await R.snap(`${OUT}/keyframes/s01_open.png`);

// 悬停 + 点击一件装备 → 详情
const rows = await G(`G.itemShop.filtered().map(i => i.id + ':' + i.price).join(',')`) as string; void rows;
R.cap('悬停高亮 → 点击装备：右侧详情用 wad 数值（图标 / 名称 / 价格 / 属性 / 被动）', 4);
const t1 = await G(`(() => { const t = G.itemShop.tileAt('3157'); return t ? [t.x + t.w / 2, t.y + t.h / 2] : null; })()`);
await G(`G.itemShop.setQuery('')`);
// 3157 在列表较靠后：滚到可见
for (let i = 0; i < 12 && !(await G(`!!G.itemShop.tileAt('3157')`)); i++) { await p.mouse.move(px(600), py(600)); await p.mouse.wheel(0, 100); await R.hold(0.15); }
const c3157 = await G(`(() => { const t = G.itemShop.tileAt('3157'); return t ? [t.x + t.w / 2, t.y + t.h / 2] : null; })()`) as number[] | null; void t1;
ok('滚轮能把 3157 中娅沙漏滚进可见区', !!c3157);
await p.mouse.move(c3157![0], c3157![1]); await R.hold(0.8); await R.snap(`${OUT}/keyframes/s02_hover.png`);
await click(c3157![0], c3157![1]); await R.hold(1.0); await settle(); await R.hold(1.2);
ok('点击选中 3157', (await st()).selected === '3157');
await R.snap(`${OUT}/keyframes/s03_details_3157.png`);

// 金币不足 → insufficient 事件；够了再买 → buy 事件
R.cap('金币 1200 买 3250 的中娅沙漏 → 「金币不足」（界面事件 insufficient）', 3);
const pbtn = center('ItemShop_PurchaseButton/ItemShop_PurchaseButton_ClickRegion');
await click(pbtn[0], pbtn[1]); await R.hold(1.5); await R.snap(`${OUT}/keyframes/s04_insufficient.png`);
const e1 = await evs(); ok('金币不足时发出 insufficient（带 itemId）', e1.some(e => e.type === 'insufficient' && e.itemId === '3157'));
ok('金币不足时没有真买', (await G('G.player.items.length')) === 0);
await G('G.player.gold = 5000'); await R.hold(0.6);
R.cap('金币 5000：点「购买」→ 买下，物品栏出现图标（界面事件 buy）', 3);
await click(pbtn[0], pbtn[1]); await R.hold(1.0); await settle(); await R.hold(1.2);
const e2 = await evs(); ok('购买成功发出 buy（带 itemId）', e2.some(e => e.type === 'buy' && e.itemId === '3157'));
ok('玩家真的有了 3157，金币 5000-3250', (await G('G.player.items.includes("3157")')) === true && Math.round(await G('G.player.gold') as number) === 1750 + 0, String(await G('G.player.gold')));
await R.snap(`${OUT}/keyframes/s05_bought.png`);

// 属性筛选（生命值）
R.cap('左列属性筛选：点「生命值」→ 只列出有生命值类别的装备', 3.5);
const hb = center('ItemShop_TabView_AllItems/statfilters/HealthBtn/Health_Region');
const nAll = (await st()).shown; await click(hb[0], hb[1]); await R.hold(0.6); await settle(); await R.hold(1.2);
const sHp = await st(); ok('生命值筛选后件数变少且不为 0', sHp.shown > 0 && sHp.shown < nAll, `${nAll} → ${sHp.shown}`);
await R.snap(`${OUT}/keyframes/s06_filter_health.png`);
await click(hb[0], hb[1]); await R.hold(0.4); ok('再点一次取消筛选', (await st()).statFilter === '');

// 搜索（输入法文字走屏幕外 input）
R.cap('搜索：点搜索栏输入「靴」→ 结果；在搜索框里按 P 不会关商店', 4);
const sbc = [px(283 + 315), py(272)] as const; await click(sbc[0], sbc[1]);
await p.keyboard.type('p'); await R.hold(0.3); ok('搜索框里按 P 只是输入字符，不开关商店', (await st()).open && (await st()).query === 'p');
await p.keyboard.press('Backspace'); await p.keyboard.insertText('靴'); await R.hold(0.6); await settle(); await R.hold(1.2);
const sq = await st(); ok('输入「靴」得到结果', sq.query === '靴' && sq.shown > 0, `${sq.shown} 件`);
ok('搜索结果都含「靴」', await G(`G.itemShop.filtered().every(i => i.name.includes('靴'))`) === true);
await R.snap(`${OUT}/keyframes/s07_search.png`);
await p.keyboard.press('Escape'); await R.hold(0.4); ok('Esc 清空搜索（不关商店）', (await st()).query === '' && (await st()).open);
await p.keyboard.press('Escape'); await R.hold(0.3);

// 反转分组顺序
R.cap('右上「反转」：分组顺序倒过来', 2.5);
const ib = center('ItemShop_TabView_AllItems/filter/ItemShop_InvertButton/ItemShop_InvertButton_Region'); await click(ib[0], ib[1]); await R.hold(0.6); await settle(); await R.hold(1.0);
ok('反转分组', (await st()).invert === true); await R.snap(`${OUT}/keyframes/s08_inverted.png`); await click(ib[0], ib[1]); await R.hold(0.3);

// 双击买（买一件便宜的）+ 离泉水买不了
R.cap('离开泉水后点购买 → 提示「只能在泉水附近或阵亡时购买」，不会买', 3.5);
await G('G.itemShop.select("1038")'); const evBefore = (await evs()).length; await G(`(() => { const P = G.player; P.__x = [P.x, P.z]; const e = G.world.units.find(u => u.team !== P.team && u.kind !== 'champion'); P.x = P.px = e.x; P.z = P.pz = e.z; })()`); await R.hold(0.5);
const cnt0 = await G('G.player.items.length'); await click(pbtn[0], pbtn[1]); await R.hold(1.0);
ok('离开泉水后不能买（件数不变）', (await G('G.player.items.length')) === cnt0);
ok('离开泉水后「购买」按钮置灰（界面只问 canShop）', await G('G.shopHost.canShop()') === false);
await R.snap(`${OUT}/keyframes/s09_far.png`);
ok('离开泉水买不了不发 buy / insufficient 事件', (await evs()).length === evBefore);
await G(`(() => { const P = G.player; P.x = P.px = P.__x[0]; P.z = P.pz = P.__x[1]; })()`); await R.hold(0.5);

// 关闭
R.cap('点右上角 × 关闭（界面事件 close）；Esc / P 也可以', 3);
const cb = center('ItemShop_CloseButton/ItemShop_CloseButton_ClickRegion'); await click(cb[0], cb[1]); await R.hold(1.0);
ok('点 × 关闭商店', !(await st()).open); ok('关闭发出 close 事件', (await evs()).some(e => e.type === 'close'));
await R.hold(0.5); await R.snap(`${OUT}/keyframes/s10_closed.png`);
await p.keyboard.press('p'); await R.hold(0.4); ok('再按 P 重新打开', (await st()).open); await p.keyboard.press('Escape'); await R.hold(0.3); ok('Esc 关闭', !(await st()).open);

const ev = await evs(); console.log('events', JSON.stringify(ev));
const res = await R.finish(`${OUT}/itemshop_b1.mp4`, false);
writeFileSync(`${OUT}/b1_ui_check.json`, JSON.stringify({ checks, events: ev, frames: res.frames }, null, 1));
await R.b.close();

// 峡谷：3175 灵能使之靴（大乱斗商店里没有它，所以另开一局峡谷看）
const R2 = await open(`capture=1&champ=Garen&map=map11&fog=0&seed=1&billboard=0`, '/tmp/gap_itemshop1b', W, H); const G2 = R2.G;
await G2('G.ff(5)'); await G2('G.player.gold = 5000'); await G2('G.shop(true)'); await R2.frame(); await G2('G.idle()'); await new Promise(r => setTimeout(r, 1200));
await G2(`G.itemShop.setQuery('灵能使之靴')`); await G2('G.itemShop.select("3175")'); await R2.frame(); await G2('G.idle()'); await R2.frame(); await G2('G.idle()');
const s2 = JSON.parse((await G2('JSON.stringify(G.itemShop.state())')) as string); ok('峡谷商店里能搜到并选中 3175', s2.selected === '3175' && s2.shown >= 1);
await R2.snap(`${OUT}/keyframes/s11_rift_3175.png`);
await R2.b.close();
const bad = checks.filter(c => !c.ok); writeFileSync(`${OUT}/b1_ui_check.json`, JSON.stringify({ checks, events: ev, frames: res.frames }, null, 1));
console.log(bad.length ? `FAIL ${bad.length}` : 'UI ALL OK'); process.exit(bad.length ? 1 : 0);
