// 第 6 项第 3 批：折行对比。商店选现行商店里描述最长的装备（2512 猎魔人弩箭；两图都有。3869 星界据守字符串表更长但不进商店），公告选最长中文（海克斯科技亚龙击杀）。
// 改前：GAP_PORT=4236（临时 worktree a473fd4）；改后：默认 4233（当前 1507593+）。
import { mkdirSync } from 'node:fs';
import { open } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/hud/3_target/wrap_compare';
const TAG = process.argv[3] ?? 'after'; // before | after
mkdirSync(OUT, { recursive: true });

// 3869 星界据守字符串表更长，但不进现行商店（Lane/GoldPer/Vision 过滤 + 辅助任务件）。
const ITEM = '2512';
const ITEM_NAME = '猎魔人弩箭';
const BANNER = '我方队伍已经击杀了海克斯科技亚龙！';

const R = await open('capture=1&champ=Ezreal&map=map11&fog=0&seed=1&role=jungle', `/tmp/gap_hud_wrap_${TAG}`);
const { G, p } = R;
await G('G.world.cmdStop(G.player)');
await G('G.player.gold = 20000');
await G('G.ff(2)');
await G('G.world.cmdStop(G.player)');

// —— 商店提示框 ——
await G('G.shop(true)');
await R.hold(0.4);
// 等 tips 载入
for (let i = 0; i < 60; i++) {
  const ok = await G(`!!G.itemShop && G.itemShop.tip(${JSON.stringify(ITEM)})`) as boolean;
  if (ok) break;
  await R.hold(0.1);
}
await G(`G.itemShop.select(${JSON.stringify(ITEM)})`);
await R.hold(0.8);
const tip = await G(`(() => { const t = G.itemShop.tip(${JSON.stringify(ITEM)}); return t ? { name: t.name, brief: t.brief, n: (t.text||'').length, text: t.text } : null; })()`);
console.log('tip', TAG, tip);
await R.snap(`${OUT}/${TAG}_shop_${ITEM}.png`);
// 描述区可滚动：把最长被动段滚进视野再截一张（折行对比主要看这一段）
for (let i = 0; i < 24; i++) {
  await G(`(() => { const b = G.itemShop.detailBounds(); G.itemShop.wheel(b.x + b.w/2, b.y + b.h/2, 200); })()`);
  if (i % 4 === 3) await R.hold(0.05);
}
await R.hold(0.3);
await R.snap(`${OUT}/${TAG}_shop_${ITEM}_scrolled.png`);

// —— 公告横幅 ——
await G('G.shop(false)');
await R.hold(0.2);
await G(`G.banner.enqueue({ id: 'wrap-hextech', pri: 99, text: ${JSON.stringify(BANNER)}, style: 'two', ally: true }, G.world.time)`);
// 横幅 update 在 step 里，等进 hold 再截
await R.hold(0.5);
const cur = await G(`G.banner.current && G.banner.current.text`);
console.log('banner', TAG, cur);
await R.snap(`${OUT}/${TAG}_banner_hextech.png`);

await R.b.close();
console.log('wrap_compare', TAG, 'ok', ITEM_NAME, BANNER);
