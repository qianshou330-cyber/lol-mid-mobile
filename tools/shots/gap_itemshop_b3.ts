// gap 局内商店 第 3 批录屏 + 关键帧 + 界面自检（程序2）：出售、撤销、清栈、界面事件 sell / undo。
// 用法：npx vite --config .gap_assets/vite.gap.config.mjs & npx tsx tools/shots/gap_itemshop_b3.ts [输出目录]
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { open } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/itemshop/3'; mkdirSync(`${OUT}/keyframes`, { recursive: true });
const LAY = JSON.parse(readFileSync('config/itemshop_layout.json', 'utf8')).elements as Record<string, any>;
const SLOTS = JSON.parse(readFileSync('config/itemshop_layout.json', 'utf8')).hud.InventoryPanelDefinition.slots as string[];
const W = 1280, H = 960, S = H / 1200; const checks: { name: string; ok: boolean; detail?: string }[] = [];
const ok = (name: string, cond: boolean, detail = '') => { checks.push({ name, ok: cond, detail }); console.log(cond ? '  ok  ' : '  FAIL', name, detail); };
const px = (x: number) => W / 2 + (x - 806) * S, py = (y: number) => H / 2 + (y - 567) * S;
const ctr = (e: any) => [px(e.pos[0] + e.size[0] / 2), py(e.pos[1] + e.size[1] / 2)] as const;
const center = (key: string) => ctr(LAY[key]);
const slotC = (i: number) => ctr(LAY[SLOTS[i]]);

const R = await open(`capture=1&champ=Garen&map=map12&fog=0&seed=1`, '/tmp/gap_itemshop3', W, H); const { G, p } = R;
await G('G.ff(5)'); await G('G.player.items.length = 0'); await G('G.player.gold = 5000');
const click = async (x: number, y: number) => { await p.mouse.move(x, y); await R.frame(); await p.mouse.down(); await p.mouse.up(); await R.frame(); };
const st = async () => JSON.parse((await G('JSON.stringify(G.itemShop.state())')) as string);
const settle = async () => { await G('G.idle()'); await R.frame(); await G('G.idle()'); await R.frame(); await G('G.idle()'); };
const gold = async () => Math.round((await G('G.player.gold')) as number);
const items = async () => (await G('G.player.items.join(",")')) as string;
const depth = async () => (await G('G.world.hist.size(G.player)')) as number;
const evs = async () => (await G('window.__evs.join(" ")')) as string;
const pbtn = center('ItemShop_PurchaseButton/ItemShop_PurchaseButton_ClickRegion');
const sbtn = center('ItemShop_SellButton/ItemShop_SellButton_ClickRegion'); const ubtn = center('ItemShop_UndoButton/ItemShop_UndoButton_ClickRegion');
const pick = async (id: string) => { await G(`G.itemShop.select(${JSON.stringify(id)})`); await settle(); await R.hold(0.4); await settle(); };
const buy = async (id: string) => { await pick(id); await click(pbtn[0], pbtn[1]); await R.hold(0.5); await settle(); };
const sellSlot = async (i: number) => { const c = slotC(i); await click(c[0], c[1]); await R.hold(0.5); await settle(); await click(sbtn[0], sbtn[1]); await R.hold(0.6); await settle(); };
const undo = async () => { await click(ubtn[0], ubtn[1]); await R.hold(0.6); await settle(); };
const price = (id: string) => G(`G.shopHost.shop().find(s => s.id === ${JSON.stringify(id)}).price`) as Promise<number>;

R.cap('局内商店 第 3 批：出售与撤销', 2.5);
await R.hold(0.5); await G(`window.__evs = []; G.itemShop.onEvent(e => window.__evs.push(e.type + ':' + e.itemId))`);
await p.keyboard.press('p'); await R.hold(0.6); await settle(); await new Promise(r => setTimeout(r, 1500)); await settle(); await R.hold(1.0);
ok('按 P 打开商店', (await st()).open);
ok('开店时没东西可撤销、没选背包格：出售 / 撤销按钮都是灰的', !(await st()).sellEnabled && !(await st()).undoEnabled);

// 1. 买 1006（wad sellBackModifier 0.4）和 1001（无字段 → 0.7）
const g0 = await gold();
R.cap('先买 1006 治疗宝珠（300，wad 出售系数 0.4）和 1001 鞋子（300，wad 没有该字段，用 0.7）。买入后「撤销」亮起', 5);
await buy('1006'); await buy('1001');
ok('买了两件：背包 1006,1001，撤销栈深 2', (await items()) === '1006,1001' && (await depth()) === 2, `${await items()} / 栈 ${await depth()}`);
ok('撤销按钮亮起', (await st()).undoEnabled === true);
await R.snap(`${OUT}/keyframes/t01_bought_undo_lit.png`);

// 2. 选背包第 0 格 → 出售亮起 → 卖
R.cap('点背包第 1 格（1006）→「出售」亮起；点出售 → 退 300 × 0.4 = 120 金币', 5.5);
const c0 = slotC(0); await click(c0[0], c0[1]); await R.hold(0.6); await settle(); await R.hold(0.6);
ok('点背包格后：选中 1006、出售按钮亮起', (await st()).selected === '1006' && (await st()).selInv === 0 && (await st()).sellEnabled === true);
await R.snap(`${OUT}/keyframes/t02_slot_selected_sell_lit.png`);
const gb = await gold(); await click(sbtn[0], sbtn[1]); await R.hold(0.8); await settle(); await R.hold(0.8);
ok('卖 1006：退 120（wad 0.4），背包只剩鞋子', (await gold()) - gb === 120 && (await items()) === '1001', `+${(await gold()) - gb}`);
ok('界面事件 sell 发出，带 itemId=1006', (await evs()).includes('sell:1006'), await evs());
ok('卖完出售按钮重新变灰（没选中格）', (await st()).sellEnabled === false);
await R.snap(`${OUT}/keyframes/t03_sold_1006.png`);

// 3. 撤销卖出：回到原来的第 0 格
R.cap('点「撤销」：1006 回到背包第 1 格（原顺序），金币扣回 120', 5);
const gc = await gold(); await undo();
ok('撤销卖出：1006,1001 原顺序，金币 −120', (await items()) === '1006,1001' && gc - (await gold()) === 120, `${await items()} / −${gc - (await gold())}`);
ok('界面事件 undo 发出，带 itemId=1006', (await evs()).includes('undo:1006'), await evs());
await R.snap(`${OUT}/keyframes/t04_undo_sell.png`);

// 4. 卖鞋子（0.7）后全部倒序撤销到起点
R.cap('卖背包第 2 格鞋子：300 × 0.7 = 210。然后连点「撤销」：卖出 → 买鞋子 → 买宝珠，倒序回到起点', 7);
const gs = await gold(); await sellSlot(1);
ok('卖 1001：退 210（无字段 0.7）', (await gold()) - gs === 210 && (await items()) === '1006', `+${(await gold()) - gs}`);
await R.snap(`${OUT}/keyframes/t05_sold_boots_070.png`);
await undo(); ok('撤销 1：鞋子回来', (await items()) === '1006,1001');
await undo(); ok('撤销 2：撤销买鞋子，退 300', (await items()) === '1006');
await undo(); ok('撤销 3：撤销买宝珠，回到起点：金币等于开头、背包空', (await items()) === '' && (await gold()) === g0, `金币 ${await gold()} / 起点 ${g0}`);
ok('栈空：撤销按钮变灰', (await st()).undoEnabled === false && (await depth()) === 0);
await R.snap(`${OUT}/keyframes/t06_undo_to_start.png`);

// 5. 合成后卖出 + 撤销合成
R.cap('合成：红水晶 + 长剑 → 3044 净蚀（差价 350）。卖净蚀退 1100 × 0.7 = 770；撤销卖出，再撤销合成 → 两个部件拆回来', 8);
await buy('1028'); await buy('771036'); await buy('3044');
ok('合成完：背包只有 3044', (await items()) === '3044', await items());
const gm = await gold(); await sellSlot(0);
ok('卖 3044：退 770（1100 × 0.7，和 Data Dragon gold.sell 一致）', (await gold()) - gm === 770, `+${(await gold()) - gm}`);
await R.snap(`${OUT}/keyframes/t07_sold_3044.png`);
await undo(); ok('撤销卖出：3044 回来', (await items()) === '3044');
const gp = await gold(); await undo();
ok('撤销合成：红水晶 + 长剑拆回，退回 350 差价', (await items()) === '1028,771036' && (await gold()) - gp === 350, `${await items()} +${(await gold()) - gp}`);
await R.snap(`${OUT}/keyframes/t08_undo_combine.png`);

// 6. 清栈：离开商店范围
R.cap('清栈：栈里有操作时，英雄走出商店范围（canShop 变 false）→ 世界发出事件 → 撤销栈清空，走回来也撤销不了', 7);
await undo(); await undo(); await undo(); await G('G.player.gold = 5000'); await buy('1001'); await buy('1006');
ok('栈里有 2 笔', (await depth()) === 2);
await G('G.player.x += 4000'); await G('G.ff(0.3)'); await settle(); await R.hold(0.6);
ok('走出商店范围：撤销栈清空', (await depth()) === 0, `栈 ${await depth()}`);
ok('此时出售 / 撤销都是灰的', !(await st()).sellEnabled && !(await st()).undoEnabled);
await R.snap(`${OUT}/keyframes/t09_left_range_cleared.png`);
await G('G.player.x -= 4000'); await G('G.ff(0.3)'); await settle(); await R.hold(0.6);
ok('走回来：撤销仍不可用（栈不会恢复）', (await depth()) === 0 && !(await st()).undoEnabled);
const gx = await gold(); await sellSlot(0); ok('走回来后能正常出售（canShop 又为 true）：卖鞋子 +210，新栈深 1', (await gold()) - gx === 210 && (await depth()) === 1, `+${(await gold()) - gx} 栈 ${await depth()}`);
await R.snap(`${OUT}/keyframes/t10_back_in_range.png`);

// 7. 清栈：受到伤害 / 使用主动
R.cap('清栈：受到伤害（进入战斗，Wiki 没给判定，未核实）→ 栈清空', 5);
await G('G.player.items.length = 0'); await G('G.world.hist.clear(G.player)'); await G('G.player.gold = 5000'); await buy('1001'); ok('栈深 1', (await depth()) === 1);
await G(`(() => { const e = G.world.units.find(x => x.kind === 'champion' && x.team !== 100); G.world.damage(e, G.player, 5, 'true'); })()`); await G('G.ff(0.05)'); await settle(); await R.hold(0.6);
ok('英雄受到伤害：撤销栈清空，撤销灰', (await depth()) === 0 && !(await st()).undoEnabled);
await R.snap(`${OUT}/keyframes/t11_damage_cleared.png`);
R.cap('清栈：使用主动装备（Wiki：已使用的装备不能撤销）。关商店，按 1 用沙漏，再开商店 → 撤销是灰的', 8);
await G('G.player.items.length = 0'); await G('G.world.hist.clear(G.player)'); await G('G.player.gold = 9000'); console.log('  .. 买沙漏'); await buy('3157'); ok('买了沙漏 3157', (await items()) === '3157', await items());
ok('买沙漏后栈深 1', (await depth()) === 1);
console.log('  .. 关店按 1'); await p.keyboard.press('Escape'); await R.hold(0.5); await p.keyboard.press('1'); console.log('  .. 已按 1'); await R.hold(0.6); await G('G.ff(0.1)'); await R.hold(0.8);
console.log('  .. 重开店'); ok('用了沙漏：撤销栈清空', (await depth()) === 0, `栈 ${await depth()}`);
await p.keyboard.press('p'); await R.hold(0.8); await settle(); await R.hold(1.0);
ok('重新打开商店：撤销灰', !(await st()).undoEnabled);
await R.snap(`${OUT}/keyframes/t12_active_used_cleared.png`);

ok('事件日志按顺序含 buy/sell/undo', /buy:1006/.test(await evs()) && /sell:1006/.test(await evs()) && /undo:1006/.test(await evs()), await evs());
await p.keyboard.press('Escape'); await R.hold(0.5);
const res = await R.finish(`${OUT}/itemshop_b3.mp4`, false);
await R.b.close();
const bad = checks.filter(c => !c.ok); writeFileSync(`${OUT}/b3_ui_check.json`, JSON.stringify({ checks, frames: res.frames }, null, 1));
console.log(bad.length ? `FAIL ${bad.length}` : 'UI ALL OK'); process.exit(bad.length ? 1 : 0);
