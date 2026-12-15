// 装备第 0 批：框架无机制效果，录物品栏快捷键 1/2/3/5/6/7 和已购买的图标。
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/items/0';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const q = 'capture=1&map=map12&fog=0&seed=1&champ=Annie';
const R = await open(q, '/tmp/gap_items_b0_frames');
const { G } = R;

await G(`(() => { G.cam.locked=false; G.cam.dist=1200; G.lookAt(G.player.x, G.player.z); })()`);

const bought = await G(`(() => {
  const w = G.world, u = G.player;
  u.gold += 20000;
  const want = ['1036','3057','3031','3078','3157','3020'];
  const got = [];
  for (const id of want) {
    const it = w.shop.find(s => s.id === id);
    if (it && w.buy(u, it)) got.push({ id, name: it.name, price: it.price });
  }
  return { items: u.items.slice(), got, gold: u.gold, nShop: w.shop.length };
})()`);

R.cap('装备第 0 批框架：物品栏快捷键 1/2/3/5/6/7（4 号键留给饰品），点图标也可。主动和被动都还没生效。', 3.4);
await R.hold(1.4);
await R.snap(`${OUT}/keyframes/01_item_bar.png`);
await R.snap(`${OUT}/item_bar.png`);

R.cap('按下 1 号键调用 useItem（第 0 批空实现，不改模拟、没有特效）', 2.8);
await G(`G.world.useItem(G.player, 0)`);
await R.hold(1.2);
await R.snap(`${OUT}/keyframes/02_useitem_noop.png`);

R.cap('物品冷却走装备模块自己的 tick，不用世界定时器。本批没有开始的冷却。', 2.6);
await R.hold(1.0);
await R.snap(`${OUT}/keyframes/03_bar_still.png`);

const r = await R.finish(`${OUT}/items_b0.mp4`, true);
writeFileSync(`${OUT}/items_b0.log.json`, JSON.stringify({ bought, frames: r.frames }, null, 1));
await R.b.close();
console.log('done', r.frames, JSON.stringify(bought));
