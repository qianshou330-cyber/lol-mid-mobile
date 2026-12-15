// 大乱斗商店收紧：截图确认 6 件 771 基础件仍在商店。
// 用法：npx tsx tools/shots/gap_itemshop_tighten.ts [输出目录]
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/itemshop/tighten';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const KEEP = ['771036', '771042', '771051', '771054', '771055', '771056'];
const DROP_SAMPLE = ['3039', '771080', '773001', '773026', '773047', '773206'];
const W = 1280, H = 960;
const checks: { name: string; ok: boolean; detail?: string }[] = [];
const ok = (name: string, cond: boolean, detail = '') => { checks.push({ name, ok: cond, detail }); console.log(cond ? '  ok  ' : '  FAIL', name, detail); };

const R = await open('capture=1&champ=Annie&map=map12&fog=0&seed=1&billboard=0', '/tmp/gap_itemshop_tighten', W, H);
const { G, p } = R;
const settle = async () => { await G('G.idle()'); await R.frame(); await G('G.idle()'); await R.frame(); await G('G.idle()'); };
await G('G.ff(5)'); await G('G.player.items.length = 0'); await G('G.world.hist.clear(G.player)'); await G('G.player.gold = 20000');
R.cap('收紧后的大乱斗商店：所有物品页（按价格，基础件在前几排）', 3);
await p.keyboard.press('p'); await R.hold(0.6); await settle(); await new Promise(r => setTimeout(r, 800)); await settle(); await R.hold(0.4);
const st0 = JSON.parse(await G('JSON.stringify(G.itemShop.state())') as string);
ok('打开商店', !!st0.open, JSON.stringify(st0));
const shop = await G('G.world.shop.map(i => i.id + ":" + i.name + ":" + i.price)') as string[];
const ids = new Set(shop.map(s => s.split(':')[0]));
ok('商店 179 件', shop.length === 179, String(shop.length));
for (const id of KEEP) {
  const row = shop.find(s => s.startsWith(id + ':'));
  ok(`${id} 仍在商店`, !!row, row || '');
}
for (const id of DROP_SAMPLE) ok(`${id} 已不在商店`, !ids.has(id));
ok('3117 不在商店，3009 在', !ids.has('3117') && ids.has('3009'));
await R.snap(`${OUT}/keyframes/s01_all_items.png`);
await R.snap(`${OUT}/shop_basics.png`);

const search = async (q: string, file: string, cap: string) => {
  R.cap(cap, 2);
  await G(`G.itemShop.setQuery(${JSON.stringify(q)})`);
  await settle(); await R.hold(0.5);
  const st = JSON.parse(await G('JSON.stringify(G.itemShop.state())') as string);
  await R.snap(`${OUT}/keyframes/${file}`);
  return st;
};
const sSword = await search('长剑', 's02_search_long_sword.png', '搜索「长剑」：771036 还在');
ok('搜索长剑有结果', sSword.shown >= 1, JSON.stringify(sSword));
await G('G.itemShop.select("771036")'); await settle(); await R.hold(0.3);
await R.snap(`${OUT}/keyframes/s03_select_771036.png`);
const sDag = await search('短剑', 's04_search_dagger.png', '搜索「短剑」：771042 还在');
ok('搜索短剑有结果', sDag.shown >= 1, JSON.stringify(sDag));
const sGlove = await search('格斗手套', 's05_search_gloves.png', '搜索「格斗手套」：771051 还在');
ok('搜索格斗手套有结果', sGlove.shown >= 1, JSON.stringify(sGlove));
const sDoran = await search('多兰', 's06_search_doran.png', '搜索「多兰」：多兰之盾 / 之刃 / 之戒三件都在');
ok('搜索多兰至少 3 件', sDoran.shown >= 3, JSON.stringify(sDoran));
await G('G.itemShop.setQuery("")'); await settle();
await p.mouse.move(40, 40); await R.frame();
const res = await R.finish(`${OUT}/itemshop_tighten.mp4`, false);
await R.b.close();
const fail = checks.filter(c => !c.ok).length;
writeFileSync(`${OUT}/tighten_check.json`, JSON.stringify({ ok: fail === 0, fail, shopCount: shop.length, keep: KEEP.map(id => shop.find(s => s.startsWith(id + ':'))), checks }, null, 2));
console.log(fail ? `FAIL ${fail}` : 'ALL OK', 'frames', res.frames);
process.exit(fail ? 1 : 0);
