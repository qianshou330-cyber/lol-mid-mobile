// gap/wr_ui batch4a 截图（iPhone 16 横屏 852×393，DPR 2，安全区 59/59/21）：峡谷手机 英雄详情（阿木木 / 布隆）/ 英雄姿势 / 英雄排行榜
//   主菜单底栏「藏品」→ 01 阿木木详情 → 点技能 Q 弹说明（01b）→ 收起 → 右箭头 → 02 布隆详情 → 左箭头回阿木木 → 点小皮肤图选「法老阿木木」→ 右侧「姿势」→ 点「激进」→ 03 姿势
//   → 返回 → 返回主菜单 → 底栏「排行」→ 04 排行榜 → 点「坦克」页签（04b）→ 点第一行进详情 → 返回回排行榜（核对来回跳转）。全程真触摸点击（CDP touch），不直接调页面函数。
// 用法：PORT=4303 OUT=/workspace/share/aram3d/gaps/wr_ui/batch4a/shots npx tsx tools/wr_ui/shot_batch4a.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { phone, sleep } from '../rift_only/lib';
const PORT = process.env.PORT ?? '4303', OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/wr_ui/batch4a/shots';
mkdirSync(OUT, { recursive: true }); const res: any = {};
const S = await phone(`http://127.0.0.1:${PORT}/game.html?s3tc=0&frontpr=2&touch=1&seed=1`);
const { p, G, tapText, waitFor, idle, skel } = S;
/** 按 hitW 的 _name 找当前可见的命中区并真点 */
const tapN = async (n: string) => {
  const pt = await G(`(() => { const vis = o => { for (; o; o = o.parent) if (!o.visible) return false; return true; }; const b = G.ui.buttons.find(b => b._name === ${JSON.stringify(n)} && vis(b.obj)); return b ? G.ui.uiToClient(b.rect.x + b.rect.w / 2, b.rect.y + b.rect.h / 2) : null; })()`);
  if (!pt) throw new Error('找不到命中区 ' + n); await S.tap(pt[0], pt[1]); await sleep(350); return pt;
};
const shot = async (n: string) => { await idle(); for (let i = 0; i < 60 && (await skel()) > 0; i++) await sleep(250); await idle(); await sleep(500); res['skel_' + n] = await skel(); await p.screenshot({ path: `${OUT}/${n}.png`, timeout: 180000 }); res['stage_' + n] = await G('G.flow.stage'); };
await G('G.ready'); await idle();
await tapText('游客'); await waitFor("G.flow.stage === 'home'"); await idle();
await tapN('藏品'); await waitFor("G.flow.stage === 'champ' && !!G.flow.H.champ.dd"); res.champ1 = await G('G.flow.wrChamp');
await shot('01_amumu-champion');
await tapN('技能1'); await waitFor('G.flow.wrAbil === 1'); await shot('01b_amumu-ability-tip'); await tapN('技能1');
await tapN('下一个英雄'); await waitFor("G.flow.wrChamp === 'Braum' && !!G.flow.H.champ.dd"); res.champ2 = await G('G.flow.wrChamp');
await shot('02_braum-champion');
await tapN('上一个英雄'); await waitFor("G.flow.wrChamp === 'Amumu' && !!G.flow.H.champ.dd");
await tapN('皮肤1'); await waitFor('G.flow.H.champ.skin === 1'); await shot('02b_amumu-skin1');
await tapN('姿势'); await waitFor("G.flow.stage === 'pose'"); await tapN('激进'); await waitFor('G.flow.wrPoseSel === 1');
await shot('03_champion-pose');
await tapN('返回'); await waitFor("G.flow.stage === 'champ'"); await tapN('返回'); await waitFor("G.flow.stage === 'home'"); res.backHome = await G('G.flow.stage');
await tapN('排行'); await waitFor("G.flow.stage === 'board'");
await shot('04_champion-leaderboard'); res.rows = await G('G.flow.H.board.rows.map(r => r.id)');
await tapN('坦克'); await waitFor('G.flow.wrBoardTab === 2'); await shot('04b_leaderboard-tank'); res.tankRows = await G('G.flow.H.board.rows.map(r => r.id)');
const first = res.tankRows[0]; await G('0');
await tapN(await G(`G.flow.H.board.rows[0].nm.text.text`)); await waitFor(`G.flow.stage === 'champ' && G.flow.wrChamp === ${JSON.stringify(first)}`); res.rowToChamp = await G('G.flow.wrChamp');
await tapN('返回'); res.backToBoard = await waitFor("G.flow.stage === 'board'", 8000);
res.errors = S.errors; res.notFound = [...new Set(S.notFound)]; res.blocked = S.blocked.length;
writeFileSync(`${OUT}/shots.json`, JSON.stringify(res, null, 1)); console.log(JSON.stringify(res));
await S.b.close();
