// 第 6 批完整流程录屏：新号 5 个英雄 → 到账 / 首胜 → 解锁英雄 → 掉碎片 → 分解得橙萃 → 升级皮肤 → 选人只显示已拥有 → 穿上皮肤进对局。
// 对局过程用发放接口模拟 20 分钟胜场（不录完整 20 分钟对战），进对局只拍穿好皮肤的开场。
// 用法：GAP_PORT=4234 npx tsx tools/shots/gap_store_flow.ts [输出目录]
import { mkdirSync } from 'node:fs';
import { open } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/store';
const SHOTS = `${OUT}/screens`;
mkdirSync(SHOTS, { recursive: true });
const WIN = { winner: 100, time: 1200, playerWon: true, k: 5, d: 2, a: 7 };
const CHEAP = ['Ashe', 'MasterYi', 'Caitlyn', 'Soraka']; // 升级只要 220 橙萃，英雄本身 225 精萃

async function click(rec: Awaited<ReturnType<typeof open>>, label: string) {
  const c = await rec.G(`G.flow.button(${JSON.stringify(label)})`);
  if (!c) throw new Error('找不到按钮 ' + label);
  await rec.p.mouse.move(c.x, c.y);
  await rec.hold(0.15);
  await rec.p.mouse.click(c.x, c.y);
  await rec.hold(0.1);
  await rec.flush();
}
async function until(rec: Awaited<ReturnType<typeof open>>, cond: string, max = 600) {
  for (let i = 0; i < max; i++) {
    if (await rec.G(cond)) return;
    await rec.hold(1 / 30);
  }
  throw new Error('超时：' + cond);
}

const rec = await open('capture=1&fog=0&lobby=1', '/tmp/store_flow_frames');
await rec.hold(0.4);
const created = await rec.G(`G.flow.debugEnsureWallet()`);
if (!created?.owned || created.owned.length !== 5) throw new Error('新号不是 5 个英雄 ' + JSON.stringify(created?.owned));
if (created.be !== 0) throw new Error('新号精萃应为 0，实际 ' + created.be);
console.log('new account', created.owned, 'be', created.be);
rec.cap('新建账号：随机获得 5 个英雄，蓝色精萃为 0', 2.8);
await rec.hold(1.2);
await rec.snap(`${SHOTS}/17_new_account_lobby.png`);

await rec.G(`G.flow.debugOpenCollection()`);
await rec.flush();
await rec.hold(1.2);
await rec.snap(`${SHOTS}/18_new_account_five.png`);
rec.cap('藏品里可见这 5 个起始英雄', 2.2);

await click(rec, '返回');
await rec.hold(0.4);
rec.cap('模拟一局 20 分钟胜场到账（首胜 50 蓝色精萃；还差一点经验才升级）', 3);
const g1 = await rec.G(`G.flow.debugGrant(${JSON.stringify(WIN)}, { drop: false })`);
console.log('grant1', g1?.last, 'be', g1?.wallet?.be, 'lv', g1?.wallet?.level);
if (g1?.wallet?.be !== 50) throw new Error('首胜后余额应为 50，实际 ' + g1?.wallet?.be);
await rec.flush();
await rec.hold(1.5);
await rec.snap(`${SHOTS}/19_first_win.png`);

rec.cap('再打一局升到 2 级，获得 450 蓝色精萃，够解锁一名 225 的英雄', 3);
const g2 = await rec.G(`G.flow.debugGrant(${JSON.stringify(WIN)}, { drop: false })`);
console.log('grant2', g2?.last, 'be', g2?.wallet?.be, 'lv', g2?.wallet?.level);
if ((g2?.wallet?.be ?? 0) < 225) throw new Error('升级后精萃不够解锁 ' + g2?.wallet?.be);
await rec.flush();
await rec.hold(1.5);
await rec.snap(`${SHOTS}/20_level2_grant.png`);

const owned: string[] = g2.wallet.owned;
let buy: string | undefined = CHEAP.find(id => !owned.includes(id));
if (!buy) buy = ['Darius', 'Garen', 'Malphite', 'Annie', 'Lux', 'Teemo', 'Amumu', 'Sejuani'].find(id => !owned.includes(id));
if (!buy) throw new Error('找不到可解锁的 225 英雄');
rec.cap(`用蓝色精萃解锁「${buy}」`, 2.5);
await click(rec, '商城');
await rec.hold(0.8);
await rec.G(`G.flow.debugOpenUnlock(${JSON.stringify(buy)})`);
await rec.flush();
await rec.hold(0.8);
await rec.snap(`${SHOTS}/21_unlock_confirm.png`);
const un = await rec.G(`G.flow.debugApplyUnlock(${JSON.stringify(buy)})`);
if (!un?.ok) throw new Error('解锁失败 ' + JSON.stringify(un));
await rec.flush();
await rec.hold(1.0);
await rec.snap(`${SHOTS}/22_unlocked_champ.png`);
console.log('unlocked', buy, 'be', (await rec.G(`JSON.parse(localStorage.getItem('aram3d.wallet.v1')||'{}').be`)));

await click(rec, '返回');
await rec.hold(0.3);

// 掉两枚碎片：一枚 1350（分解 270），一枚低费已拥有皮肤（升级 220）
const pool: { champ: string; id: number; rp: number }[] = await rec.G(`G.flow.debugDroppable()`);
const richI = pool.findIndex(s => s.rp >= 1350);
let wearChamp = CHEAP.find(id => (owned.includes(id) || id === buy) && pool.some(s => s.champ === id && s.rp === 520));
if (!wearChamp) {
  const cheapPool = pool.filter(s => s.rp === 520 && (owned.includes(s.champ) || s.champ === buy));
  wearChamp = cheapPool[0]?.champ;
}
if (richI < 0 || !wearChamp) throw new Error('奖池里没有合适的高低费碎片 ' + JSON.stringify({ pool: pool.map(s => s.champ+s.id+':'+s.rp), wearChamp, owned, buy }));
rec.cap('下一局掷中皮肤碎片（录屏按 0.57 的规则强制掷中，指定掉落以便演示）', 3);
const g3 = await rec.G(`G.flow.debugGrant(${JSON.stringify(WIN)}, { drop: true, index: ${richI} })`);
console.log('grant3 shards', g3?.wallet?.skinShards, 'last', g3?.last);
await rec.flush();
await rec.hold(1.2);
await rec.snap(`${SHOTS}/23_shard_drop.png`);

const pool2: { champ: string; id: number; rp: number }[] = await rec.G(`G.flow.debugDroppable()`);
const cheapI = pool2.findIndex(s => s.champ === wearChamp && s.rp === 520);
if (cheapI < 0) throw new Error('第二枚低费碎片不在奖池 ' + wearChamp);
const g4 = await rec.G(`G.flow.debugGrant(${JSON.stringify(WIN)}, { drop: true, index: ${cheapI} })`);
console.log('grant4 shards', g4?.wallet?.skinShards);
await rec.flush();
await rec.hold(1.0);

const shards = g4.wallet.skinShards as { champ: string; skin: number }[];
const rich = shards.find(s => pool.find(p => p.champ === s.champ && p.id === s.skin && p.rp >= 1350));
const cheap = shards.find(s => s.champ === wearChamp);
if (!rich || !cheap) throw new Error('碎片不对 ' + JSON.stringify(shards));

await rec.G(`G.flow.debugOpenCollection(${JSON.stringify(rich.champ)})`);
await rec.flush();
await rec.hold(0.8);
await rec.G(`G.flow.debugCollectionConfirm('disenchant', ${JSON.stringify(rich.champ)}, ${rich.skin})`);
await rec.flush();
await rec.hold(0.8);
await rec.snap(`${SHOTS}/24_disenchant_confirm.png`);
rec.cap('对局默认不发橙色精萃（方案未给出每局数量）。分解一枚高费碎片得到 270 橙萃。', 3.2);
const dis = await rec.G(`G.flow.debugDisenchantShard(${JSON.stringify(rich.champ)}, ${rich.skin})`);
if (!dis?.ok) throw new Error('分解失败 ' + JSON.stringify(dis));
await rec.flush();
await rec.hold(1.0);
await rec.snap(`${SHOTS}/25_after_disenchant.png`);

await rec.G(`G.flow.debugOpenCollection(${JSON.stringify(cheap.champ)})`);
await rec.flush();
await rec.hold(0.6);
await rec.G(`G.flow.debugCollectionConfirm('upgrade', ${JSON.stringify(cheap.champ)}, ${cheap.skin})`);
await rec.flush();
await rec.hold(0.8);
await rec.snap(`${SHOTS}/26_upgrade_confirm.png`);
rec.cap('用 220 橙色精萃把低费碎片升级成皮肤并自动选用', 2.8);
const up = await rec.G(`G.flow.debugUpgradeShard(${JSON.stringify(cheap.champ)}, ${cheap.skin})`);
if (!up?.ok) throw new Error('升级失败 ' + JSON.stringify(up));
await rec.flush();
await rec.hold(1.2);
await rec.snap(`${SHOTS}/27_skin_selected.png`);

await click(rec, '返回');
await rec.hold(0.4);
rec.cap('大乱斗选人：玩家只能随到已拥有或本周周免的英雄', 2.8);
await click(rec, '寻找对局');
await until(rec, `G.flow.stage === 'ready'`);
await rec.hold(0.3);
await click(rec, '接受！');
await until(rec, `G.flow.stage === 'select' && !!G.flow.draft`);
await rec.hold(1.0);
const dinfo = await rec.G(`({ champ: G.flow.draft.seats[0].champ, allowed: G.flow.draft.allowed, bots: G.flow.draft.seats.filter(s => s.bot).map(s => s.champ) })`);
console.log('select', dinfo);
if (!dinfo.allowed?.includes(dinfo.champ)) throw new Error('玩家随到未拥有英雄');
if (!dinfo.allowed?.includes(buy)) throw new Error('刚解锁的英雄应出现在可选名单');
await rec.snap(`${SHOTS}/28_select_owned.png`);

await rec.G(`G.flow.showLobby()`);
await rec.flush();
await rec.hold(0.4);
rec.cap('带着已选用的皮肤进入对局（只改玩家自己的模型）', 2.5);
rec.p.setDefaultTimeout(600000);
await rec.p.evaluate((id: string) => (window as any).__game.pick(id), wearChamp);
await rec.p.waitForFunction(() => (window as any).__game?.player, { timeout: 600000 });
await rec.flush();
const pinfo = await rec.G(`({ id: G.player?.def?.id, x: G.player?.x, z: G.player?.z })`);
console.log('ingame', pinfo, 'wear', wearChamp);
if (pinfo.id !== wearChamp) throw new Error('进对局英雄不是穿皮肤的那位 ' + pinfo.id);
await rec.G(`G.lookAt(G.player.x, G.player.z); G.cam.dist = 900; G.cam.pitch = 0.7; G.ff(1)`);
await rec.flush();
await rec.hold(2.8);
await rec.snap(`${SHOTS}/29_ingame_selected_skin.png`);

const fin = await rec.finish(`${OUT}/store_flow.mp4`, true);
console.log('flow done', fin?.frames, 'wear', wearChamp, 'buy', buy);
await rec.b.close();
