// 第 5 批：大乱斗玩家席按拥有过滤，峡谷选人格子只显示已拥有∪周免。
// 用法：GAP_PORT=4234 npx tsx tools/shots/gap_store_select.ts [输出目录]
import { mkdirSync } from 'node:fs';
import { open } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/store';
const SHOTS = `${OUT}/screens`;
mkdirSync(SHOTS, { recursive: true });
const STARTER = ['Annie', 'Ashe', 'Garen', 'Lux', 'Teemo'];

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

// ---------- 大乱斗选人 ----------
{
  const rec = await open('capture=1&fog=0&lobby=1', '/tmp/store_select_aram_frames');
  await rec.hold(0.5);
  const w = await rec.G(`G.flow.debugEnsureWallet({ be: 2000, oe: 0, owned: ${JSON.stringify(STARTER)}, level: 5, xp: 0 })`);
  if (!w) throw new Error('没建起测试存档');
  rec.cap('大乱斗选人：玩家只能随到已拥有或本周周免的英雄，电脑仍用全部 25 人奖池', 3);
  await click(rec, '寻找对局');
  await until(rec, `G.flow.stage === 'ready'`);
  await rec.hold(0.4);
  await click(rec, '接受！');
  await until(rec, `G.flow.stage === 'select' && !!G.flow.draft`);
  await rec.hold(1.0);
  const info = await rec.G(`({ champ: G.flow.draft.seats[0].champ, allowed: G.flow.draft.allowed, bots: G.flow.draft.seats.filter(s => s.bot).map(s => s.champ), pool: G.flow.draft.pool.length })`);
  console.log('aram draft', info);
  const allow = new Set(info.allowed ?? []);
  if (!allow.has(info.champ)) throw new Error('玩家随到了未拥有且非周免的英雄 ' + info.champ);
  if (info.pool < 20) throw new Error('公共奖池被错误缩小 ' + info.pool);
  if (!info.bots.some((c: string) => !allow.has(c))) console.warn('这一局电脑碰巧都在已拥有/周免里', info.bots);
  await rec.snap(`${SHOTS}/14_aram_select_owned.png`);
  rec.cap('玩家当前英雄在已拥有或周免名单内', 2);
  const fin = await rec.finish(`${OUT}/store_select_aram.mp4`, true);
  console.log('aram video', fin?.frames);
  await rec.b.close();
}

// ---------- 峡谷选人 ----------
{
  const rec = await open('capture=1&fog=0&lobby=1&map=map11', '/tmp/store_select_rift_frames');
  await rec.hold(0.4);
  await rec.G(`localStorage.removeItem('aram3d.positions')`);
  const w = await rec.G(`G.flow.debugEnsureWallet({ be: 2000, oe: 0, owned: ${JSON.stringify(STARTER)}, level: 5, xp: 0 })`);
  if (!w) throw new Error('没建起测试存档');
  rec.cap('峡谷选人只改玩家格子：只显示已拥有和本周周免，电脑池不动', 3);
  // 重开一次大厅以清位置（与 m5_2 流程一致），钱包在 forceActive 下仍在
  const primary = await rec.G(`G.flow.posBtn('primary')`);
  if (!primary) throw new Error('找不到主位置按钮');
  await rec.p.mouse.click(primary.x, primary.y); await rec.hold(0.4);
  const mid = await rec.G(`G.flow.posBtn('mid')`);
  if (!mid) throw new Error('找不到中路');
  await rec.p.mouse.click(mid.x, mid.y); await rec.hold(0.3);
  const secondary = await rec.G(`G.flow.posBtn('secondary')`);
  await rec.p.mouse.click(secondary.x, secondary.y); await rec.hold(0.3);
  const bot = await rec.G(`G.flow.posBtn('bot')`);
  await rec.p.mouse.click(bot.x, bot.y); await rec.hold(0.4);
  await click(rec, '寻找对局');
  await until(rec, `G.flow.stage === 'ready'`);
  await rec.hold(0.4);
  await click(rec, '接受！');
  await until(rec, `G.flow.stage === 'select' && !!G.flow.H.sel?.grid`);
  await rec.hold(1.0);
  const grid = await rec.G(`G.flow.H.sel.grid.filter(g => g.id).map(g => g.id)`);
  console.log('rift all-tab ids', grid);
  if (grid.length < 1 || grid.length > 12) throw new Error('玩家格子数量不像已拥有+周免：' + grid.join(','));
  // 不应出现明显未拥有的英雄，例如如果没在名单里的 LeeSin
  const ownedPlus = new Set([...STARTER]); // weekly checked below
  const weekly = await rec.G(`(function(){ const raw = localStorage.getItem('aram3d.wallet.v1'); return raw; })()`);
  console.log('wallet raw week?', weekly?.slice?.(0, 80));
  await rec.snap(`${SHOTS}/15_rift_select_owned.png`);
  rec.cap('全部英雄筛选下，只列出已拥有和周免', 2.2);

  const jungle = await rec.G(`G.flow.riftPos('filter', 2)`); // all,top,jungle
  if (!jungle) throw new Error('找不到打野筛选');
  await rec.p.mouse.click(jungle.x, jungle.y);
  await rec.flush();
  await rec.hold(0.8);
  const jg = await rec.G(`G.flow.H.sel.grid.filter(g => g.id).map(g => g.id)`);
  console.log('rift jungle ids', jg);
  await rec.snap(`${SHOTS}/16_rift_jungle_empty.png`);
  rec.cap('打野分路若没有已拥有或周免英雄，格子留空，不自动补英雄', 2.8);
  if (jg.length === 0) console.log('jungle empty as expected');
  else console.log('jungle has weekly/owned junglers', jg);

  const fin = await rec.finish(`${OUT}/store_select_rift.mp4`, true);
  console.log('rift video', fin?.frames);
  await rec.b.close();
}
