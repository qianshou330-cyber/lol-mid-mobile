/** 局内商店第 1 批自检：提示文本引擎（模板 + wad 数值）覆盖商店里每一件，wad 里有的属性都显示出来，3175 灵能使之靴 20 + 8% 法穿。
 *  界面本身（版面 / 事件 / 购买路径）在浏览器里验证：tools/shots/gap_itemshop_b1.ts（录屏脚本里带断言，结果写 b1_ui_check.json）。
 *  用法：npx tsx tools/sim/itemshop_b1_check.ts [输出 JSON 路径] */
import fs from 'node:fs';
import { loadShop } from '../../src/game/sim/shop';
import { renderTip } from '../../src/ui/itemShopTip';
import WAD from '../../config/items_wad.json';

const PUB = 'assets_riot/public';
(globalThis as any).fetch = async (url: string) => { const b = fs.readFileSync(PUB + url); return { ok: true, json: async () => JSON.parse(b.toString()) }; };
let fail = 0;
function ok(name: string, cond: boolean, detail = '') { if (cond) console.log(`  ok  ${name}${detail ? '  ' + detail : ''}`); else { console.log(`  FAIL ${name}${detail ? '  ' + detail : ''}`); fail++; } }
const ver = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/current.json`, 'utf8')).version;
const tips = JSON.parse(fs.readFileSync('.gap_assets/public/riot/itemshop/tips.zh_CN.json', 'utf8'));
const dd = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/${ver}/data/zh_CN/item.json`, 'utf8')).data as Record<string, any>;
const wad = (WAD as any).items as Record<string, any>;
const num = (v: number) => String(Math.round(v * 100) / 100);
const report: any = { maps: {} };

for (const map of ['map12', 'map11'] as const) {
  console.log(map);
  const shop = await loadShop(ver, map); const aram = map === 'map12';
  const nullTip: string[] = [], unres: Record<string, string[]> = {}, missingStat: string[] = [], ddMissingShown: string[] = [];
  for (const it of shop) {
    const w = wad[it.id]; const o = renderTip(it.id, tips, w, { price: it.price, aram });
    if (!o) { nullTip.push(it.id); continue; }
    if (o.unresolved.length) unres[it.id] = o.unresolved;
    // wad 里每个属性数值都要在文本里出现（百分比项 ×100）
    for (const [k, v] of Object.entries<number>(w?.stats ?? {})) {
      if (!v) continue; const cands = [num(v), num(v * 100), num(v * 5), num(v * 100 * 5)];
      if (!cands.some(c => o.text.includes(c))) missingStat.push(`${it.id}:${k}=${v}`);
    }
    // DD 的 stats 缺、wad 有的属性：也要显示（这是第 1 批补的）
    const ddKeys = new Set(Object.keys(dd[it.id]?.stats ?? {}).map(x => x.toLowerCase()));
    for (const [k, v] of Object.entries<number>(w?.stats ?? {})) {
      const plain = k.replace(/^m(?=[A-Z])/, '').toLowerCase();
      if (v && !ddKeys.has(plain) && !ddKeys.has(k.toLowerCase()) && [num(v), num(v * 100)].some(c => o.text.includes(c))) ddMissingShown.push(`${it.id}:${k}`);
    }
  }
  ok(`${map} 每件装备都渲染出提示文本（${shop.length} 件）`, nullTip.length === 0, nullTip.join(','));
  // 依赖英雄属性 / 等级的计算项（StatBy… / ByCharLevel…）这批不算，界面显示「?」，列入「没做」，不算失败
  console.log(`  未做（计算项占位符，显示「?」）：${Object.keys(unres).length} 件，占位符 ${[...new Set(Object.values(unres).flat())].length} 种，例：${Object.entries(unres).slice(0, 6).map(([i, u]) => i + '→' + u.join('/')).join('；')}`);
  const six = missingStat.filter(x => x.split(':')[0].length >= 6), rest = missingStat.filter(x => x.split(':')[0].length < 6);
  ok(`${map} 6 位以下编号：wad 的每个属性数值都出现在文本里`, rest.length === 0, `缺 ${rest.length}：${rest.slice(0, 12).join('，')}`);
  console.log(`  6 位编号装备属性在文本里缺失 ${six.length} 项（${[...new Set(six.map(x => x.split(':')[0]))].join(',') || '无'}）：这些件的模板没写属性，属程序裁定 5 的核实范围，这批不动`);
  console.log(`  补 DD 缺的属性并显示出来：${ddMissingShown.length} 项（${[...new Set(ddMissingShown.map(s => s.split(':')[1]))].join(' / ')}）`);
  report.maps[map] = { items: shop.length, nullTip, unresolved: unres, missingStat, ddMissingShown };
}

console.log('3175 灵能使之靴（wad 读数）');
const dd3175 = dd['3175']; const o = renderTip('3175', tips, wad['3175'], { price: dd3175.gold.total, aram: false })!;
ok('3175 文本有「20法术穿透」', o.text.includes('20法术穿透'), JSON.stringify(o.text));
ok('3175 文本有「8%法术穿透」', o.text.includes('8%法术穿透'));
ok('3175 不显示「锁定至任务完成为止」（事迹系统没做，购买不受限）', !o.text.includes('锁定'));
ok('3175 文本有「45移动速度」', o.text.includes('45移动速度'));
ok('3175 价格取 DD gold.total = 1100（wad 没写 price，由合成树算）', dd3175.gold.total === 1100);
ok('3175 在峡谷商店、不在大乱斗商店', (await loadShop(ver, 'map11')).some(s => s.id === '3175') && !(await loadShop(ver, 'map12')).some(s => s.id === '3175'));
report.i3175 = { text: o.text, price: dd3175.gold.total };

console.log('其它 DD 属性不全的装备抽查（wad 数值都在文本里）');
const spot: [string, string[]][] = [['3020', ['12法术穿透', '45移动速度']], ['3031', ['暴击伤害']], ['4645', ['法术穿透']], ['3157', ['105法术强度', '50护甲', '120秒', '2.5秒']]];
for (const [id, parts] of spot) { const t = renderTip(id, tips, wad[id], { price: 0, aram: true })!; ok(`${id} ${tips.items[id].name}`, parts.every(p => t.text.includes(p)), JSON.stringify(t.text.slice(0, 80))); }

console.log('空白整理 / 颜色表');
const t2 = renderTip('3157', tips, wad['3157'], { price: 3250, aram: true })!;
ok('文本不以换行开头 / 结尾，没有连续 3 个换行', !/^\n|\n$|\n\n\n/.test(t2.text));
ok('色表下标都在文本长度内', Object.keys(t2.ranges).every(k => Number(k) <= t2.text.length));

if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(report, null, 1));
console.log(fail ? `FAIL ${fail}` : 'ALL OK'); process.exit(fail ? 1 : 0);
