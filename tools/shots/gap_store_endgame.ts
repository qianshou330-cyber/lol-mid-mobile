// 第 7 批：局末发 5–10 橙色精萃（非原版）+ 皮肤碎片到账提示。
// 对局用调试钩子直接摧毁水晶结束（不改模拟）；发放按已满 7 分钟的 20 分钟胜场计算（不满 7 分钟不发的规则仍在）。
// 碎片掷骰按 0.57 的规则强制掷中并指定奖池下标，橙萃取中间值 8，便于在一轮录屏里同时看到两项。
// 用法：GAP_PORT=4234 npx tsx tools/shots/gap_store_endgame.ts [输出目录]
import { mkdirSync } from 'node:fs';
import { open } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/store';
const SHOTS = `${OUT}/screens`;
mkdirSync(SHOTS, { recursive: true });

const STARTER = ['Garen', 'Ashe', 'Annie', 'Lux', 'Teemo'];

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

const rec = await open('capture=1&fog=0&lobby=1', '/tmp/store_endgame_frames');
await rec.hold(0.4);
const w0 = await rec.G(`G.flow.debugEnsureWallet({ be: 200, oe: 12, owned: ${JSON.stringify(STARTER)}, level: 5, xp: 0, firstWinAt: Date.now(), skinShards: [], selected: {}, skins: {} })`);
if (!w0 || w0.oe !== 12) throw new Error('测试存档橙萃应为 12，实际 ' + JSON.stringify(w0));
console.log('wallet before', { be: w0.be, oe: w0.oe, owned: w0.owned });

const pool: { champ: string; id: number; rp: number; nameZh?: string | null }[] = await rec.G(`G.flow.debugDroppable()`);
if (!pool.length) throw new Error('奖池为空');
let index = pool.findIndex(s => STARTER.includes(s.champ) && (s.rp === 520 || s.rp >= 975));
if (index < 0) index = pool.findIndex(s => STARTER.includes(s.champ));
if (index < 0) index = 0;
const picked = pool[index];
console.log('forced shard', index, picked, 'pool', pool.length);

const opts = await rec.G(`G.flow.debugSetGrantOpts({ time: 1200, drop: true, index: ${index}, oeRoll: 0.5 })`);
void opts;
rec.cap('大厅：橙色精萃余额 12。准备进入对局。', 2.4);
await rec.hold(1.2);
await rec.snap(`${SHOTS}/30_lobby_before.png`);

rec.cap('进入对局（录屏用调试钩子缩短对局，不改模拟）', 2.2);
rec.p.setDefaultTimeout(600000);
await rec.p.evaluate((id: string) => (window as any).__game.pick(id), 'Garen');
await rec.p.waitForFunction(() => (window as any).__game?.player, { timeout: 600000 });
await rec.flush();
await rec.G(`G.lookAt(G.player.x, G.player.z); G.cam.dist = 900; G.cam.pitch = 0.7; G.ff(1)`);
await rec.flush();
await rec.hold(1.6);

const team = await rec.G(`G.player.team`);
const target = team === 100 ? 200 : 100;
rec.cap('摧毁敌方水晶（调试钩子触发结束流程），进入结算', 3.2);
await rec.G(`G.destroy('nexus', ${target})`);
await until(rec, `G.state.phase === 'end'`, 500);
await rec.hold(1.8);
await rec.snap(`${SHOTS}/31_endgame_rewards.png`);
rec.cap('结算：本局奖励显示 +8 橙色精萃（非原版）和掉落的皮肤碎片名称', 4.0);
await rec.hold(2.2);

let btn = await rec.G(`G.flow.button('继续')`);
if (!btn) {
  // 结算按钮在 gameApp 的 UI 上，偶发 stage 对不上时按坐标点
  btn = { x: 640, y: 702 };
}
await rec.p.mouse.move(btn.x, btn.y);
await rec.hold(0.15);
await rec.p.mouse.click(btn.x, btn.y);
await rec.flush();
await until(rec, `G.flow.stage === 'lobby'`, 240);
await rec.hold(1.6);
await rec.snap(`${SHOTS}/32_lobby_toast.png`);
rec.cap('回到大厅：到账提示写明橙色精萃数量和皮肤碎片名称', 3.2);
await rec.hold(1.4);

const peeked = await rec.G(`({ oe: JSON.parse(localStorage.getItem('aram3d.wallet.v1')||'{}').oe, shards: JSON.parse(localStorage.getItem('aram3d.wallet.v1')||'{}').skinShards, log: JSON.parse(localStorage.getItem('aram3d.wallet.v1')||'{}').log?.slice(-1) })`);
console.log('after grant', peeked);
if (peeked.oe !== 20) throw new Error('橙萃应为 20（12+8），实际 ' + peeked.oe);
const shard = (peeked.shards ?? []).find((s: any) => s.champ === picked.champ && s.skin === picked.id);
if (!shard) throw new Error('未找到指定碎片 ' + JSON.stringify(peeked.shards));

await rec.G(`G.flow.debugOpenCollection(${JSON.stringify(picked.champ)})`);
await rec.flush();
await rec.hold(1.4);
await rec.snap(`${SHOTS}/33_collection_oe.png`);
rec.cap('藏品页：橙色精萃余额增加到 20，新碎片出现在列表里', 3.2);
await rec.hold(1.8);

const fin = await rec.finish(`${OUT}/store_endgame_reward.mp4`, true);
console.log('endgame reward done', fin?.frames, 'shard', picked, 'oe', peeked.oe);
await rec.b.close();
