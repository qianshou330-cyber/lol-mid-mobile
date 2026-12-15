// 第 3 批商城录屏：大厅余额、商城英雄页、解锁确认、解锁后、到账提示、首胜。
// 用法：GAP_PORT=4234 npx tsx tools/shots/gap_store.ts [输出目录]
// capture=1 下不会自动建档；截图用 debugEnsureWallet({force}) 才写测试存档。
import { mkdirSync } from 'node:fs';
import { open } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/store';
const SHOTS = `${OUT}/screens`;
mkdirSync(SHOTS, { recursive: true });

const STARTER = ['Annie', 'Ashe', 'Garen', 'Lux', 'Teemo'];
const RESULT20 = { winner: 100, time: 1200, playerWon: true, k: 5, d: 2, a: 7 };

async function click(rec: Awaited<ReturnType<typeof open>>, label: string) {
  const c = await rec.G(`G.flow.button(${JSON.stringify(label)})`);
  if (!c) throw new Error('找不到按钮 ' + label);
  await rec.p.mouse.move(c.x, c.y);
  await rec.hold(0.2);
  await rec.p.mouse.click(c.x, c.y);
  await rec.hold(0.1);
  await rec.flush();
}

// ---------- 1) 无存档 / capture=1：全部视为已拥有，不写盘（现有录屏路径） ----------
{
  const rec = await open('capture=1&fog=0&lobby=1', '/tmp/store_passthrough_frames');
  await rec.hold(1.2);
  const info = await rec.G(`({ stage: G.flow.stage, wallet: localStorage.getItem('aram3d.wallet.v1'), peek: G.flow.debugEnsureWallet ? null : null, raw: localStorage.getItem('aram3d.wallet.v1') })`);
  // 不要调用 debugEnsureWallet：这里只验证自动路径
  const raw = await rec.G(`localStorage.getItem('aram3d.wallet.v1')`);
  const stage = await rec.G(`G.flow.stage`);
  const find = await rec.G(`!!G.flow.button('寻找对局')`);
  const shop = await rec.G(`!!G.flow.button('商城')`);
  if (raw) throw new Error('capture=1 不应写存档，却发现 ' + raw);
  if (stage !== 'lobby' || !find || !shop) throw new Error(`passthrough lobby 异常 stage=${stage} find=${find} shop=${shop}`);
  await rec.snap(`${SHOTS}/00_passthrough_lobby.png`);
  rec.cap('没有存档、带 capture=1：不显示余额，全部英雄视为已拥有', 2);
  await click(rec, '商城');
  await rec.hold(0.8);
  const st = await rec.G(`G.flow.stage`);
  if (st !== 'store') throw new Error('未进入商城 ' + st);
  await rec.snap(`${SHOTS}/00_passthrough_store.png`);
  rec.cap('无存档时商城把全部英雄标成已解锁，余额显示为 —', 2);
  console.log('passthrough ok', { stage, find, shop, raw, info });
  await rec.b.close();
}

// ---------- 2) 有测试存档：余额、商城、解锁、到账 ----------
{
  const rec = await open('capture=1&fog=0&lobby=1', '/tmp/store_ui_frames');
  await rec.hold(0.8);
  rec.cap('强制建立测试存档后，大厅顶栏显示蓝色精萃余额', 2.5);
  const w = await rec.G(`G.flow.debugEnsureWallet({ be: 4500, owned: ${JSON.stringify(STARTER)}, level: 1, xp: 0, firstWinAt: null })`);
  if (!w || w.be !== 4500) throw new Error('测试存档未启用或余额不对 ' + JSON.stringify(w));
  const shown = await rec.G(`G.flow.H?.be?.text?.text ?? G.flow.H?.be ?? null`);
  console.log('lobby be label', shown);
  await rec.hold(1.5);
  await rec.snap(`${SHOTS}/01_lobby_be.png`);
  console.log('wallet', { be: w.be, owned: w.owned, level: w.level });

  rec.cap('商城英雄页：原版背景和卡片，按钮写「解锁」', 3);
  await click(rec, '商城');
  await rec.hold(1.2);
  await rec.snap(`${SHOTS}/02_store_champs.png`);

  rec.cap('用蓝色精萃解锁「德莱厄斯」的确认', 2.5);
  await rec.G(`G.flow.debugOpenUnlock('Darius')`);
  await rec.flush();
  await rec.hold(0.8);
  await rec.snap(`${SHOTS}/03_unlock_confirm.png`);

  const unlocked = await rec.G(`G.flow.debugApplyUnlock('Darius')`);
  if (!unlocked?.ok) throw new Error('解锁失败 ' + JSON.stringify(unlocked));
  await rec.flush();
  await rec.hold(0.8);
  await rec.snap(`${SHOTS}/04_unlocked.png`);
  rec.cap('解锁成功后德莱厄斯变为「已解锁」，余额扣除 225', 2);

  await click(rec, '返回');
  await rec.hold(0.8);
  await rec.snap(`${SHOTS}/05_lobby_after_unlock.png`);

  rec.cap('对局结束回到大厅：升级奖励到账提示', 3);
  const mid = await rec.G(`G.flow.debugEnsureWallet({ be: 2000, owned: ${JSON.stringify(STARTER.concat(['Darius']))}, level: 9, xp: 700, firstWinAt: Date.now() })`);
  const after = await rec.G(`G.flow.debugGrant(${JSON.stringify(RESULT20)})`);
  if (!after || after.be <= 2000 || after.level < 10) throw new Error('到账未发放 ' + JSON.stringify(after));
  await rec.flush();
  await rec.hold(1.5);
  await rec.snap(`${SHOTS}/07_grant_toast.png`);
  console.log('grant mid', { before: mid && { be: mid.be, level: mid.level, xp: mid.xp }, after: { be: after.be, level: after.level, xp: after.xp } });

  rec.cap('每日首胜 +50 蓝色精萃', 3);
  await rec.G(`G.flow.debugEnsureWallet({ be: 2000, owned: ${JSON.stringify(STARTER)}, level: 1, xp: 0, firstWinAt: null })`);
  const fw = await rec.G(`G.flow.debugGrant(${JSON.stringify(RESULT20)})`);
  if (!fw || fw.be < 2050) throw new Error('首胜未发放 ' + JSON.stringify(fw));
  await rec.flush();
  await rec.hold(1.5);
  await rec.snap(`${SHOTS}/06_first_win_toast.png`);
  console.log('first win', { be: fw.be, level: fw.level, firstWinAt: fw.firstWinAt });

  const out = `${OUT}/store_ui.mp4`;
  const mix = await rec.finish(out, true);
  console.log('video', out, mix);
  await rec.b.close();
}
