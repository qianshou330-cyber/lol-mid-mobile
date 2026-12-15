/** 关店后悬停按钮会重画：复现 / 验证。
 *  步骤：打开商店 → 鼠标停在「购买」按钮上 → 不挪鼠标直接关店 → 再把鼠标移开。
 *  修复前：移开时「购买」默认态图标会重新出现。修复后：关着的商店节点保持隐藏。
 *  用法：npx tsx tools/shots/gap_ui_button_hover.ts [输出目录]
 */
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { open } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/ui_button_fix';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const L = JSON.parse(readFileSync('config/itemshop_layout.json', 'utf8'));
const LAY = L.elements as Record<string, any>;
const W = 1280, H = 960, S = H / 1200;
const px = (x: number) => W / 2 + (x - 806) * S, py = (y: number) => H / 2 + (y - 567) * S;
const pbtnE = LAY['ItemShop_PurchaseButton/ItemShop_PurchaseButton_ClickRegion'];
const pbtn = [px(pbtnE.pos[0] + pbtnE.size[0] / 2), py(pbtnE.pos[1] + pbtnE.size[1] / 2)] as const;

const VIS = `(() => {
  const s = G.itemShop;
  const all = [...(s.nodes||[]), ...(s.dyn||[]), ...(s.tr||[]), ...(s.rec||[]), ...(s.qb||[])];
  return all.filter(n => n.visible).map(n => ({
    typ: n.constructor?.name, url: n.url || (n.text && n.text.text) || '',
    x: n.rect ? Math.round(n.rect.x) : Math.round(n.x||0), y: n.rect ? Math.round(n.rect.y) : Math.round(n.y||0)
  }));
})()`;

const R = await open(`capture=1&champ=Annie&map=map12&fog=0&seed=1&billboard=0`, '/tmp/gap_ui_button_hover', W, H);
const { G, p } = R;
const settle = async () => { await G('G.idle()'); await R.frame(); await G('G.idle()'); await R.frame(); await G('G.idle()'); };
await G('G.ff(5)'); await G('G.player.gold = 20000');
R.cap('打开商店，选一件装备，鼠标停在「购买」按钮上', 3);
await p.keyboard.press('p'); await R.hold(0.6); await settle(); await new Promise(r => setTimeout(r, 800)); await settle();
await G("G.itemShop.select('1038')"); await R.hold(0.4); await settle();
await p.mouse.move(pbtn[0], pbtn[1]); await R.hold(0.5); await settle();
await R.snap(`${OUT}/keyframes/01_shop_open_hover_buy.png`);
const openVis = await G(VIS) as any[];
const openSt = JSON.parse(await G('JSON.stringify(G.itemShop.state())') as string);

R.cap('不挪鼠标，直接关店（G.shop(false)）', 2);
await G('G.shop(false)'); await R.hold(0.4); await settle();
await R.snap(`${OUT}/keyframes/02_closed_still_hovering.png`);
const closedStill = await G(VIS) as any[];

R.cap('把鼠标移开到屏幕角落：修复后商店按钮不应重新出现', 3);
await p.mouse.move(40, 40); await R.hold(0.6); await settle();
await R.snap(`${OUT}/keyframes/03_closed_mouse_left.png`);
const closedLeft = await G(VIS) as any[];

const leftover = closedLeft.filter((n: any) => n.typ !== 'Button'); // Button 本身 panel 已关掉，只关心被 refresh 重新显示的 Icon/Label
const report = { open: openSt, visibleOpen: openVis.length, visibleClosedStillHover: closedStill.length, visibleClosedMouseLeft: closedLeft.length, leftover };
writeFileSync(`${OUT}/hover_check.json`, JSON.stringify(report, null, 1));
console.log('visible: open', openVis.length, 'closed-still-hover', closedStill.length, 'closed-mouse-left', closedLeft.length);
if (leftover.length) console.log('LEFTOVER', JSON.stringify(leftover.slice(0, 12), null, 1));

const res = await R.finish(`${OUT}/hover_leave_after_close.mp4`, false); await R.b.close();
const ok = leftover.length === 0 && closedStill.length === 0;
console.log(ok ? 'UI ALL OK' : `FAIL leftover=${leftover.length}`);
process.exit(ok ? 0 : 1);
