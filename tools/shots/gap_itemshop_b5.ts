// gap 局内商店 第 5 批录屏 + 关键帧 + 界面自检（程序2）：饮品 / 合剂（大乱斗）、控制守卫 / 饰品槽（峡谷）。
// 用法：npx vite --config .gap_assets/vite.gap.config.mjs & npx tsx tools/shots/gap_itemshop_b5.ts [输出目录] [aram|rift|both]
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { open } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/itemshop/5'; const WHICH = process.argv[3] ?? 'both'; mkdirSync(`${OUT}/keyframes`, { recursive: true });
const L = JSON.parse(readFileSync('config/itemshop_layout.json', 'utf8')); const LAY = L.elements as Record<string, any>; const HUD = L.hud;
const sumSrc = readFileSync('src/ui/summonerBar.ts', 'utf8'); const SUM_ICON = +/SUM_ICON = (\d+)/.exec(sumSrc)![1], SUM_GAP = +/SUM_GAP = (\d+)/.exec(sumSrc)![1]; const SUM_BAR_W = 8 + 2 * SUM_ICON + SUM_GAP + 12;
const W = 1280, H = 960, S = H / 1200; const checks: { name: string; ok: boolean; detail?: string }[] = [];
const ok = (name: string, cond: boolean, detail = '') => { checks.push({ name, ok: cond, detail }); console.log(cond ? '  ok  ' : '  FAIL', name, detail); };
const px = (x: number) => W / 2 + (x - 806) * S, py = (y: number) => H / 2 + (y - 567) * S;
const ctr = (e: any) => [px(e.pos[0] + e.size[0] / 2), py(e.pos[1] + e.size[1] / 2)] as const;
const consSlot = (i: number) => ctr(LAY[(HUD.ConsumablesPanelDefinition.slots as string[]).find(k => k.endsWith(`Slot${i}`))!]);
const pbtn = ctr(LAY['ItemShop_PurchaseButton/ItemShop_PurchaseButton_ClickRegion']);
const bx = W / 2 - (620 + SUM_BAR_W) / 2, by = H - 138 - 8; // gameApp 的 HUD 底栏（Map11 有召唤师技能栏，宽 +SUM_BAR_W）
const rtC = [bx + 420 + 17, by + 80 + 17] as const, rcC = [bx + 460 + 17, by + 80 + 17] as const; // wardHud 的两个槽中心（gameApp.ts: build(bx + 420, by + 80)，槽 34 宽、间隔 6）

async function session(map: 'map12' | 'map11') {
  const R = await open(`capture=1&champ=Annie&map=${map}&fog=0&seed=1&billboard=0`, `/tmp/gap_itemshop5_${map}`, W, H); const { G, p } = R;
  const st = async () => JSON.parse((await G('JSON.stringify(G.itemShop.state())')) as string);
  const settle = async () => { await G('G.idle()'); await R.frame(); await G('G.idle()'); await R.frame(); await G('G.idle()'); };
  const click = async (x: number, y: number) => { await p.mouse.move(x, y); await R.frame(); await p.mouse.down(); await p.mouse.up(); await R.frame(); };
  const items = async () => (await G('G.player.items.join(",")')) as string; const gold = async () => Math.round((await G('G.player.gold')) as number);
  const evs = async () => (await G('window.__evs.join(" ")')) as string;
  await G('G.ff(5)'); await G('G.player.items.length = 0'); await G('G.world.hist.clear(G.player)'); await G('G.player.gold = 20000');
  await R.hold(0.5); await G(`window.__evs = []; G.itemShop.onEvent(e => window.__evs.push(e.type + ':' + e.itemId))`);
  const openShop = async () => { await p.keyboard.press('p'); await R.hold(0.6); await settle(); await new Promise(r => setTimeout(r, 1200)); await settle(); await R.hold(0.6); };
  const closeShop = async () => { await p.mouse.move(W / 2 + 300, 90); await R.frame(); await p.keyboard.press('Escape'); // 先把鼠标挪出按钮（商店关着时按钮的悬停态 refresh 会把默认态图标重新显示出来：界面既有问题，见 README 缺口）
    await R.hold(0.5); await settle(); };
  const buyBtn = async () => { await click(pbtn[0], pbtn[1]); await R.hold(0.5); await settle(); };
  const pick = async (id: string) => { await G(`G.itemShop.select('${id}')`); await R.hold(0.4); await settle(); };
  return { R, G, p, st, settle, click, items, gold, evs, openShop, closeShop, buyBtn, pick };
}

async function aram() {
  const s = await session('map12'); const { R, G, p, st, click, items, gold, evs, openShop, closeShop, buyBtn, settle } = s;
  ok('大乱斗没有 World.wards：HUD 不建饰品槽', (await G('G.world.wards === null')) === true);
  R.cap('第 5 批：饮品和合剂（大乱斗）。左边的消耗品面板现在能点了', 3);
  await openShop(); await R.snap(`${OUT}/keyframes/a01_shop_consumables_panel_live.png`);
  const consSlot0 = consSlot(0);
  R.cap('点消耗品面板第 1 格 = 生命药水 2003（50 金）→ 选中 → 点购买，连买 3 次', 5);
  await click(consSlot0[0], consSlot0[1]); await R.hold(0.5); await settle(); ok('点面板里的 2003：选中', (await st()).selected === '2003', String((await st()).selected));
  for (let i = 0; i < 3; i++) await buyBtn();
  const stk = (await G('G.world.items.cons.stackOf(G.player, "2003")')) as number;
  ok('买 3 次：背包只占 1 格，叠层 3，金币 19850', (await items()) === '2003' && stk === 3 && (await gold()) === 19850, `${await items()} ×${stk} 金币 ${await gold()}`);
  ok('界面事件 buy:2003 发出 3 次', (await evs()).split(' ').filter(e => e === 'buy:2003').length === 3, await evs());
  await R.snap(`${OUT}/keyframes/a02_bought_three_potions.png`);
  R.cap('再点复用型药水 2031 → 购买：只能带一种药水，被拒绝，不扣钱（Wiki：Limited to 1 type of Potion）', 5);
  const consSlot1 = consSlot(1); await click(consSlot1[0], consSlot1[1]); await R.hold(0.4); await settle();
  const g0 = await gold(); await buyBtn(); ok('持有 2003 时买 2031：被拒，金币不变，背包不变', (await gold()) === g0 && (await items()) === '2003');
  await R.snap(`${OUT}/keyframes/a03_one_potion_type.png`);
  await closeShop();
  R.cap('关掉商店，把 Annie 打残，按 1 喝药：4 / 0.5 秒，15 秒共 120', 5);
  await G('G.player.hp = G.player.maxHp - 250'); const hp0 = (await G('G.player.hp')) as number; await R.hold(0.3);
  await p.keyboard.press('1'); await R.hold(0.5); await settle();
  ok('按 1 喝药：叠层 3 → 2，药水生效', ((await G('G.world.items.cons.stackOf(G.player, "2003")')) as number) === 2 && ((await G('G.world.items.cons.active(G.player).active !== null')) as boolean));
  await R.hold(3); const hp1 = (await G('G.player.hp')) as number;
  ok('3.5 秒回血约 28（120 / 15 × 3.5，含自然回复）', hp1 - hp0 > 24 && hp1 - hp0 < 40, `${(hp1 - hp0).toFixed(1)}`);
  await R.snap(`${OUT}/keyframes/a04_drinking.png`);
  await p.keyboard.press('1'); await R.hold(0.3); ok('药水在生效时再喝：排队（叠层 2 → 1）', ((await G('G.world.items.cons.active(G.player).queued')) as number) === 1);
  R.cap('合剂：9 级才能买。先到 9 级，买愤怒合剂 2140（500 金），按 2 喝：AD +30，180 秒', 6);
  await G('G.player.level = 9; G.world.champStats(G.player, true)'); await openShop();
  const consSlot3 = consSlot(3); await click(consSlot3[0], consSlot3[1]); await R.hold(0.4); await settle(); await buyBtn();
  ok('9 级买愤怒合剂：背包里第 2 格', (await items()) === '2003,2140', await items()); await closeShop();
  const ad0 = (await G('G.player.ad')) as number; await p.keyboard.press('2'); await R.hold(0.6); await settle();
  const ad1 = (await G('G.player.ad')) as number; ok('按 2 喝合剂：AD +30，格子消耗', Math.abs(ad1 - ad0 - 30) < 1e-6 && (await items()) === '2003', `${(ad1 - ad0).toFixed(2)} ${await items()}`);
  await R.snap(`${OUT}/keyframes/a05_elixir_wrath.png`);
  await G('G.ff(181)'); await R.hold(0.3); const ad2 = (await G('G.player.ad')) as number; ok('180 秒后合剂到期，AD 回去', Math.abs(ad2 - ad0) < 1e-6, `${(ad2 - ad0).toFixed(2)}`);
  const res = await R.finish(`${OUT}/itemshop_b5_aram.mp4`, false); await R.b.close();
  return res;
}

async function rift() {
  const s = await session('map11'); const { R, G, p, st, click, items, gold, evs, openShop, closeShop, buyBtn, pick, settle } = s;
  const cs = async () => JSON.parse((await G('JSON.stringify(G.world.wards.trinketState(G.player))')) as string);
  const wards = async (typ?: string) => (await G(`G.world.units.filter(u => u.kind === 'ward' && u.team === 100 && u.alive${typ ? ` && u.ai.wardType === '${typ}'` : ''}).length`)) as number;
  ok('峡谷有 World.wards，开局自带黄饰', (await G('G.world.wards !== null')) === true && (await cs()).slot === 'yellow');
  R.cap('峡谷：HUD 底栏多了两个格：左 = 饰品（键 4），右 = 控制守卫（点击使用）。角标是层数', 5);
  await R.hold(0.5); await R.snap(`${OUT}/keyframes/r01_hud_trinket_slots.png`);
  await G(`window.__evs = []; G.itemShop.onEvent(e => window.__evs.push(e.type + ':' + e.itemId))`);
  R.cap('商店里选控制守卫 2055（75 金）→ 购买：不占 6 格，只加携带数（上限 2）', 5);
  await openShop(); await pick('2055'); const g0 = await gold(); await buyBtn();
  ok('买控制守卫：金币 −75，背包不变，携带 1，界面事件 buy:2055', (await gold()) === g0 - 75 && (await items()) === '' && (await cs()).controlCharges === 1 && (await evs()).includes('buy:2055'), `${await gold()} ${(await cs()).controlCharges}`);
  await buyBtn(); ok('再买一个：携带 2', (await cs()).controlCharges === 2);
  const g1 = await gold(); await buyBtn(); ok('第 3 个：被拒（携带上限在 wards 里），不扣钱', (await gold()) === g1 && (await cs()).controlCharges === 2);
  await R.snap(`${OUT}/keyframes/r02_shop_control_ward.png`);
  await closeShop();
  R.cap('按 4（饰品）：进入瞄准态（格子亮边），鼠标点地面 = 在鼠标处放黄眼（超出 625 取在边缘）', 6);
  const w0 = await wards('yellow'); await p.keyboard.press('4'); await R.hold(0.4); await settle(); await p.mouse.move(W / 2 + 120, H / 2 + 60); await R.hold(0.3);
  await R.snap(`${OUT}/keyframes/r03_aim_trinket.png`);
  await p.mouse.down(); await p.mouse.up(); await R.hold(0.6); await settle();
  ok('按 4 + 点地面：放下一个黄眼，层数 2 → 1', (await wards('yellow')) === w0 + 1 && (await cs()).charges === 1, `${await wards('yellow')} 层 ${(await cs()).charges}`);
  R.cap('点右边的控制守卫格 → 点地面：放下控制守卫，携带 2 → 1', 6);
  await G('G.world.wards.trinketState(G.player).controlPlaceCd = 0'); await click(rcC[0], rcC[1]); await R.hold(0.3); await p.mouse.move(W / 2 - 100, H / 2 + 80); await R.hold(0.3);
  await p.mouse.down(); await p.mouse.up(); await R.hold(0.6); await settle();
  ok('点控制守卫格 + 点地面：放下控制守卫，携带 1', (await wards('control')) === 1 && (await cs()).controlCharges === 1, `${await wards('control')} ${(await cs()).controlCharges}`);
  await R.snap(`${OUT}/keyframes/r04_ward_placed.png`);
  R.cap('饰品切换：商店里点 3364 神谕透镜（价格 0）→ 切换；按 4 直接开始 8 秒扫描', 6);
  await openShop(); await pick('3364'); const g2 = await gold(); await buyBtn();
  ok('买 3364：饰品变成 oracle，不花钱，界面事件 buy:3364', (await cs()).slot === 'oracle' && (await gold()) === g2 && (await evs()).includes('buy:3364'), `${(await cs()).slot}`);
  await pick('3363'); await buyBtn(); ok('Annie 不到 9 级买 3363 远见改造：被拒，饰品不变', (await cs()).slot === 'oracle');
  await R.snap(`${OUT}/keyframes/r05_trinket_oracle.png`);
  await closeShop(); await p.keyboard.press('4'); await R.hold(0.5); await settle();
  ok('按 4：扫描开始（oracleUntil 在未来），层数 −1', (await cs()).oracleUntil > ((await G('G.world.time')) as number) && (await cs()).charges === 1, JSON.stringify([(await cs()).oracleUntil, (await cs()).charges]));
  await R.snap(`${OUT}/keyframes/r06_oracle_started.png`);
  R.cap('9 级后买 3363 远见改造 → 饰品变蓝眼；再买 3340 切回黄眼', 5);
  await G('G.player.level = 9; G.world.champStats(G.player, true)'); await openShop(); await pick('3363'); await buyBtn();
  ok('9 级买 3363：饰品变成 blue', (await cs()).slot === 'blue');
  await R.snap(`${OUT}/keyframes/r07_trinket_blue.png`);
  await pick('3340'); await buyBtn(); ok('买 3340：切回 yellow', (await cs()).slot === 'yellow');
  await closeShop();
  const res = await R.finish(`${OUT}/itemshop_b5_rift.mp4`, false); await R.b.close();
  return res;
}

const frames: Record<string, number> = {};
if (WHICH !== 'rift') frames.aram = (await aram()).frames;
if (WHICH !== 'aram') frames.rift = (await rift()).frames;
const bad = checks.filter(c => !c.ok); writeFileSync(`${OUT}/b5_ui_check.json`, JSON.stringify({ checks, frames }, null, 1));
console.log(bad.length ? `FAIL ${bad.length}` : 'UI ALL OK'); process.exit(bad.length ? 1 : 0);
