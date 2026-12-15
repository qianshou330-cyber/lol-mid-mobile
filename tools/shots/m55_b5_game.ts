// M5.5 第 5 批总览录屏 A 段（峡谷，正常游戏、迷雾开着、带声）：泉水回复 + 泉水激光 → 打开商店买 / 卖 → 玩家回城。B 段（电脑回城）见 m55_b3_recall.ts（FOG=1 TEAM=100）。
// 演示用的手动设置（字幕里都写了）：① 玩家血 / 蓝压到 10%，红方德莱厄斯被放到泉水塔前并每步回满血（塔每发伤害数值没改）；② 金币设为 3000；③ 玩家被传到中路再按 B 回城。
// 用法：GAP_PORT=4231 npx tsx tools/shots/m55_b5_game.ts [输出 mp4=/tmp/m55b5/partA.mp4]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { open } from './gap_lib';
const OUTF = process.argv[2] ?? '/tmp/m55b5/partA.mp4'; mkdirSync('/tmp/m55b5', { recursive: true });
const LAYJ = JSON.parse(readFileSync('config/itemshop_layout.json', 'utf8')); const LAY = LAYJ.elements as Record<string, any>; const SLOTS = LAYJ.hud.InventoryPanelDefinition.slots as string[];
const W = 1280, H = 960, S = H / 1200; const checks: { name: string; ok: boolean; detail?: string }[] = [];
const ok = (name: string, cond: boolean, detail = '') => { checks.push({ name, ok: cond, detail }); console.log(cond ? '  ok  ' : '  FAIL', name, detail); };
const px = (x: number) => W / 2 + (x - 806) * S, py = (y: number) => H / 2 + (y - 567) * S;
const ctr = (e: any) => [px(e.pos[0] + e.size[0] / 2), py(e.pos[1] + e.size[1] / 2)] as const; const center = (k: string) => ctr(LAY[k]); const slotC = (i: number) => ctr(LAY[SLOTS[i]]);
const R = await open(`capture=1&champ=Garen&map=map11&seed=5&blue=Garen,Ahri,Lux,Jinx,Thresh&red=Darius,Annie,Ashe,Caitlyn,Braum`, '/tmp/m55_b5_A', W, H); const { G, p } = R;
await G('G.svfx.ready'); await G('G.svfx.preload()'); await G('G.ffx && G.ffx.ready'); await G('G.rfx && G.rfx.ready');
await G('G.ff(3)');
const click = async (x: number, y: number) => { await p.mouse.move(x, y); await R.frame(); await p.mouse.down(); await p.mouse.up(); await R.frame(); };
const st = async () => JSON.parse((await G('JSON.stringify(G.itemShop.state())')) as string); const items = async () => (await G('G.player.items.join(",")')) as string;
const settle = async () => { await G('G.idle()'); await R.frame(); await G('G.idle()'); await R.frame(); await G('G.idle()'); };
const pbtn = center('ItemShop_PurchaseButton/ItemShop_PurchaseButton_ClickRegion'), sbtn = center('ItemShop_SellButton/ItemShop_SellButton_ClickRegion');
const buy = async (id: string) => { await G(`G.itemShop.select(${JSON.stringify(id)})`); await settle(); await R.hold(0.3); await click(pbtn[0], pbtn[1]); await R.hold(0.7); await settle(); };

// ① 泉水回复 + 激光
await G(`(() => { const W = G.world, P = G.player, sh = W.shrine[100]; const foe = W.units.find(u => u.kind === 'champion' && u.team === 200 && u.def.id === 'Darius');
  const dir = Math.atan2(W.nexus[200].z - sh.z, W.nexus[200].x - sh.x);
  globalThis.__home = [foe.x, foe.z]; P.hp = P.maxHp * 0.1; P.mp = P.maxMp * 0.1; P.x = P.px = sh.x + (P.spawn[0] - sh.x) * 0.6; P.z = P.pz = sh.z + (P.spawn[1] - sh.z) * 0.6; P.path = []; P.dest = null;
  foe.maxHp = 20000; foe.hp = 20000; const fx = sh.x + Math.cos(dir) * 650 - Math.sin(dir) * 150, fz = sh.z + Math.sin(dir) * 650 + Math.cos(dir) * 150;
  globalThis.__pin = true; const st = W.step.bind(W); W.step = (dt, th) => { st(dt, th); if (globalThis.__pin) { foe.x = foe.px = fx; foe.z = foe.pz = fz; foe.path = []; foe.dest = null; if (foe.alive) foe.hp = foe.maxHp; } };
  G.cam.locked = false; G.cam.dist = 1900; G.lookAt(sh.x + Math.cos(dir) * 300, sh.z + Math.sin(dir) * 300); globalThis.__foe = foe; })()`);
R.cap('① 泉水：我方玩家血蓝 10%（演示设定），站进泉水立刻回血回蓝；红方英雄被放到泉水塔前（演示设定）→ 原版泉水激光 + 命中特效 + 声音', 12);
const hp0 = await G('Math.round(G.player.hp / G.player.maxHp * 100)'); await R.hold(12); const hp1 = await G('Math.round(G.player.hp / G.player.maxHp * 100)');
ok('泉水回血：玩家生命百分比上升', hp1 > hp0, `${hp0}% → ${hp1}%`);
await R.snap('/tmp/m55b5/a01_fountain.png');
await G(`(() => { globalThis.__pin = false; const f = globalThis.__foe; f.maxHp = f.def.dd.stats.hp; f.x = f.px = globalThis.__home[0]; f.z = f.pz = globalThis.__home[1]; f.hp = f.maxHp; })()`);

// ② 商店
await G('G.player.items.length = 0; G.player.gold = 3000; G.cam.locked = true; G.cam.dist = 1500');
R.cap('② 按 P 打开商店（泉水范围内才能买）→ 买治疗宝珠 + 鞋子（金币设为 3000，演示设定）→ 点背包第 1 格 →「出售」→ 关闭', 18);
await p.keyboard.press('p'); await R.hold(0.6); await settle(); await new Promise(r => setTimeout(r, 1500)); await settle(); await R.hold(0.6);
await buy('1006'); await R.hold(1.5); await buy('1001'); await R.hold(1.5);
const c0 = slotC(0); await click(c0[0], c0[1]); await R.hold(0.5); await settle(); await click(sbtn[0], sbtn[1]); await R.hold(2.5); await settle();
ok('商店：买 2 件、卖 1 件，背包剩鞋子', (await items()) === '1001', await items());
await R.snap('/tmp/m55b5/a02_shop.png');
await p.keyboard.press('p'); await R.hold(2.0); await settle();
ok('商店关闭', !(await st()).open);

// ③ 玩家回城
await G(`(() => { const P = G.player, W = G.world; const [x, z] = W.lanePoint(0.5, P.team); P.x = P.px = x; P.z = P.pz = z; P.path = []; P.dest = null; P.target = null; G.cam.locked = true; G.lookAt(x, z); })()`);
await R.hold(0.8);
R.cap('③ 玩家被传到中路（演示设定）→ 按 B 回城：起手 0.5 秒 + 引导 8 秒，原版 TeleportHome 特效与声音 → 传回泉水（teleportarrive）', 17);
await p.keyboard.press('b'); await R.hold(0.5);
ok('按 B 开始回城', !!(await G('G.world.recall.state(G.player)')));
await R.snap('/tmp/m55b5/a03_recall_start.png');
await R.hold(8.7); await R.snap('/tmp/m55b5/a04_arrived.png'); await R.hold(4.5);
ok('回城到达泉水（在商店范围内）', (await G('G.world.canShop(G.player)')) === true && !(await G('G.world.recall.state(G.player)')));
const fin = await R.finish(OUTF);
writeFileSync(OUTF.replace(/\.mp4$/, '.json'), JSON.stringify({ checks, frames: fin.frames, mix: fin.mix, audio: fin.audioLog, rfx: await G('G.rfx.log'), ffx: await G('G.ffx ? G.ffx.log : null') }, null, 1));
console.log(checks.every(c => c.ok) ? 'ALL OK' : 'FAILED', checks.filter(c => !c.ok).map(c => c.name), fin.frames, 'frames'); await R.b.close();
