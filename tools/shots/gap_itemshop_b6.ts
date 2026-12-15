// gap 局内商店 第 6 批：总览录屏 + 载入图跟随选用皮肤。HUD 分皮肤方标本地没有，只拍照记缺口。
// 用法：npx tsx tools/shots/gap_itemshop_b6.ts [输出目录] [shop|skin|both]
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { open } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/itemshop/6';
const WHICH = process.argv[3] ?? 'both';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const LAY = JSON.parse(readFileSync('config/itemshop_layout.json', 'utf8')).elements as Record<string, any>;
const SLOTS = JSON.parse(readFileSync('config/itemshop_layout.json', 'utf8')).hud.InventoryPanelDefinition.slots as string[];
const W = 1280, H = 960, S = H / 1200;
const checks: { name: string; ok: boolean; detail?: string }[] = [];
const ok = (name: string, cond: boolean, detail = '') => { checks.push({ name, ok: cond, detail }); console.log(cond ? '  ok  ' : '  FAIL', name, detail); };
const px = (x: number) => W / 2 + (x - 806) * S, py = (y: number) => H / 2 + (y - 567) * S;
const ctr = (e: any) => [px(e.pos[0] + e.size[0] / 2), py(e.pos[1] + e.size[1] / 2)] as const;
const center = (key: string) => ctr(LAY[key]);
const slotC = (i: number) => ctr(LAY[SLOTS[i]]);
const tabC = (i: number) => { const k = Object.keys(LAY).find(k => k.startsWith('ItemShop_TabButton/') && k.endsWith('_ClickRegion'))!; const c = center(k); return [c[0] + i * 215 * S, c[1]] as const; };

async function shop() {
  const R = await open('capture=1&champ=Annie&map=map12&fog=0&seed=1&billboard=0', '/tmp/gap_itemshop6_shop', W, H);
  const { G, p } = R;
  const click = async (x: number, y: number) => { await p.mouse.move(x, y); await R.frame(); await p.mouse.down(); await p.mouse.up(); await R.frame(); };
  const st = async () => JSON.parse(await G('JSON.stringify(G.itemShop.state())') as string);
  const settle = async () => { await G('G.idle()'); await R.frame(); await G('G.idle()'); await R.frame(); await G('G.idle()'); };
  const gold = async () => Math.round((await G('G.player.gold')) as number);
  const items = async () => (await G('G.player.items.join(",")')) as string;
  const pbtn = center('ItemShop_PurchaseButton/ItemShop_PurchaseButton_ClickRegion');
  const sbtn = center('ItemShop_SellButton/ItemShop_SellButton_ClickRegion');
  const ubtn = center('ItemShop_UndoButton/ItemShop_UndoButton_ClickRegion');
  const pick = async (id: string) => { await G(`G.itemShop.select(${JSON.stringify(id)})`); await settle(); await R.hold(0.3); };
  const buy = async (id: string) => { await pick(id); await click(pbtn[0], pbtn[1]); await R.hold(0.5); await settle(); };
  await G('G.ff(5)'); await G('G.player.items.length = 0'); await G('G.world.hist.clear(G.player)'); await G('G.player.gold = 20000');
  R.cap('第 6 批总览：大乱斗商店（所有物品 / 推荐 / 买卖和撤销）', 3);
  await p.keyboard.press('p'); await R.hold(0.6); await settle(); await new Promise(r => setTimeout(r, 1000)); await settle(); await R.hold(0.5);
  ok('打开商店，默认所有物品页', (await st()).open && (await st()).tab === 'all');
  await R.snap(`${OUT}/keyframes/s01_all_items.png`);
  R.cap('推荐页：安妮有 wad 里的大乱斗推荐', 3);
  await click(...tabC(0)); await R.hold(0.6); await settle(); await R.hold(0.5);
  const rec = (await st()).rec;
  ok('切到推荐页', (await st()).tab === 'rec' && rec && rec.stage === 'start', JSON.stringify(rec));
  await R.snap(`${OUT}/keyframes/s02_rec_annie.png`);
  R.cap('买长剑，再卖掉，再撤销：金币和格子恢复', 4);
  await click(...tabC(1)); await R.hold(0.5); await settle();
  const g0 = await gold(); await buy('771036');
  ok('买长剑：进背包', (await items()).includes('771036'), await items());
  await click(slotC(0)[0], slotC(0)[1]); await R.hold(0.4); await settle();
  await click(sbtn[0], sbtn[1]); await R.hold(0.5); await settle();
  ok('卖掉长剑：背包空了', (await items()) === '', await items());
  await click(ubtn[0], ubtn[1]); await R.hold(0.5); await settle();
  ok('撤销出售：长剑回来，金币回到刚买完的数', (await items()).includes('771036') && (await gold()) === g0 - 400, `${await items()} ${await gold()}`);
  await R.snap(`${OUT}/keyframes/s03_buy_sell_undo.png`);
  await p.mouse.move(40, 40); await R.frame(); await p.keyboard.press('Escape'); await R.hold(0.4); await settle();
  const res = await R.finish(`${OUT}/itemshop_b6_shop.mp4`, false); await R.b.close();
  return res;
}

async function skin() {
  const R = await open('capture=1&fog=0&lobby=1&billboard=0', '/tmp/gap_itemshop6_skin', 1280, 720);
  const { G } = R;
  const BLUE = ['Garen', 'Annie', 'Ashe', 'Lux', 'Teemo'];
  const RED = ['Darius', 'Yasuo', 'Jinx', 'Ahri', 'XinZhao'];
  await R.hold(0.5);
  await G(`G.flow.debugEnsureWallet({ be: 2000, oe: 0, owned: ${JSON.stringify(BLUE)}, level: 5, xp: 0, firstWinAt: null, skins: { Garen: [0, 10] }, selected: { Garen: 0 } })`);
  await R.hold(0.4);
  R.cap('载入图：盖伦选用默认皮肤 0，自己这张是 load_blue', 3);
  let cards = await G(`G.flow.debugPreviewLoading(${JSON.stringify(BLUE)}, ${JSON.stringify(RED)})`) as { url: string; champ: string; skin: number }[];
  await G('G.idle()'); await R.hold(0.8);
  ok('默认皮肤：玩家盖伦的载入图是 load_blue.jpg', cards[0]?.champ === 'Garen' && cards[0]?.skin === 0 && /load_blue\.jpg$/.test(cards[0]?.url), JSON.stringify(cards[0]));
  ok('红方第一人仍是 load_red（红方皮肤）', /load_red\.jpg$/.test(cards[5]?.url), JSON.stringify(cards[5]));
  await R.snap(`${OUT}/keyframes/l01_load_garen_default.png`);
  R.cap('选用海上霸主（皮肤 10）后，玩家这张改成已有的原版 load_red.jpg', 4);
  await G(`G.flow.debugEnsureWallet({ be: 2000, oe: 0, owned: ${JSON.stringify(BLUE)}, level: 5, xp: 0, skins: { Garen: [0, 10] }, selected: { Garen: 10 } })`);
  cards = await G(`G.flow.debugPreviewLoading(${JSON.stringify(BLUE)}, ${JSON.stringify(RED)})`) as { url: string; champ: string; skin: number }[];
  await G('G.idle()'); await R.hold(0.8);
  ok('选用皮肤 10：玩家盖伦的载入图是 load_red.jpg，skin=10', cards[0]?.champ === 'Garen' && cards[0]?.skin === 10 && /load_red\.jpg$/.test(cards[0]?.url), JSON.stringify(cards[0]));
  ok('蓝方队友仍是默认 load_blue（他们没有选用皮肤）', cards.slice(1, 5).every(c => /load_blue\.jpg$/.test(c.url)), JSON.stringify(cards.slice(1, 5)));
  await R.snap(`${OUT}/keyframes/l02_load_garen_skin10.png`);
  R.cap('进对局：3D 模型已跟随选用皮肤；HUD 方标本地没有分皮肤原图，仍是默认头像', 4);
  await G(`(window).__game.pick('Garen')`);
  await R.p.waitForFunction(() => (window as any).__game?.player, { timeout: 600000 });
  await G('G.idle()'); await G('G.ff(1)'); await G('G.lookAt(G.player.x, G.player.z); G.cam.dist = 1100; G.cam.pitch = 0.7;');
  await R.hold(1.0);
  const portUrl = await G(`(() => {
    const dd = G.player.def.dd.icon;
    const icons = [...(G.itemShop.ui.nodes || [])].filter(n => n.rect && n.rect.w === 84 && n.rect.h === 84 && n.url);
    const selected = (() => { try { return JSON.parse(localStorage.getItem('aram3d.wallet.v1')).selected.Garen; } catch (e) { return null; } })();
    return { dd, selected, portraits: icons.map(n => ({ url: n.url, x: n.rect.x, y: n.rect.y })) };
  })()`) as any;
  ok('进对局时仍选用盖伦皮肤 10', portUrl.selected === 10, JSON.stringify(portUrl));
  ok('HUD 84px 头像仍是 Data Dragon 默认方标（没有分皮肤原图）', Array.isArray(portUrl.portraits) && portUrl.portraits.some((n: any) => n.url === portUrl.dd && /Garen\.png/.test(n.url)), JSON.stringify(portUrl));
  await R.snap(`${OUT}/keyframes/h01_hud_garen_skin10_default_portrait.png`);
  const res = await R.finish(`${OUT}/itemshop_b6_skin.mp4`, false); await R.b.close();
  return res;
}

const frames: Record<string, number> = {};
if (WHICH !== 'skin') frames.shop = (await shop()).frames;
if (WHICH !== 'shop') frames.skin = (await skin()).frames;
const bad = checks.filter(c => !c.ok);
writeFileSync(`${OUT}/b6_ui_check.json`, JSON.stringify({ checks, frames }, null, 1));
console.log(bad.length ? `FAIL ${bad.length}` : 'UI ALL OK');
process.exit(bad.length ? 1 : 0);
