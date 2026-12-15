// gap/wr_ui polish4 截图（iPhone 16 横屏 852×393，DPR 2）：英雄 + 任务 / 教程 9 页
//   主菜单「藏品」→ 03 阿木木详情 → 下一个 → 05 布隆详情 → 上一个 → 皮肤1 → 姿势 → 激进 → 07 姿势 → 返回×2 →「排行」→ 06 排行榜 → 返回
//   →「任务」→ 18 任务 →「前往2」→ 23 教程列表 → 基础教程（进度停 16%）→ 22 教程加载 → 回列表 → 返回×2 →「活动」→ 19 诺克萨斯兄弟会 → 关闭 →「学院」→ 02 学院任务
// 用法：PORT=4303 OUT=/workspace/share/aram3d/gaps/wr_ui/polish4/shots_after npx tsx tools/wr_ui/shot_polish4.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { phone, sleep } from '../rift_only/lib';
const PORT = process.env.PORT ?? '4303', OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/wr_ui/polish4/shots_after';
mkdirSync(OUT, { recursive: true }); const res: any = {};
const S = await phone(`http://127.0.0.1:${PORT}/game.html?s3tc=0&frontpr=2&touch=1&seed=1`);
const { p, G, tapText, waitFor, idle, skel } = S;
const tapN = async (n: string) => {
  const pt = await G(`(() => { const vis = o => { for (; o; o = o.parent) if (!o.visible) return false; return true; }; const b = [...G.ui.buttons].reverse().find(b => b._name === ${JSON.stringify(n)} && vis(b.obj)); return b ? G.ui.uiToClient(b.rect.x + b.rect.w / 2, b.rect.y + b.rect.h / 2) : null; })()`);
  if (!pt) throw new Error('找不到命中区 ' + n); await S.tap(pt[0], pt[1]); await sleep(350); return pt;
};
const must = async (c: string, ms = 20000) => { if (!(await waitFor(c, ms))) throw new Error('等不到 ' + c); };
const waitStage = async () => { const has = await G('!!G.flow._wrStage && !!G.flow._wrStage.disp'); if (!has) return 'no-stage'; const ok = await waitFor('!!G.flow._wrStage.view && G.flow._wrStage.ready && !G.flow._wrStage.loading && G.flow._wrStage.disp?.mesh.visible', 90000); return ok ? await G('G.flow._wrStage.unit') : 'timeout'; };
const shot = async (n: string, stage = false) => { await idle(); for (let i = 0; i < 60 && (await skel()) > 0; i++) await sleep(250); if (stage) res['stage3d_' + n] = await waitStage(); await idle(); await sleep(stage ? 1500 : 700); res['skel_' + n] = await skel(); await p.screenshot({ path: `${OUT}/${n}.png`, timeout: 180000 }); console.log('shot', n); };
await G('G.ready'); await idle();
await tapText('游客'); await must("G.flow.stage === 'home'", 120000); await idle();
await tapN('藏品'); await must("G.flow.stage === 'champ' && !!G.flow.H.champ.dd"); await shot('03_amumu-champion', true);
await tapN('下一个英雄'); await must("G.flow.wrChamp === 'Braum' && !!G.flow.H.champ.dd"); await shot('05_braum-champion', true);
await tapN('上一个英雄'); await must("G.flow.wrChamp === 'Amumu' && !!G.flow.H.champ.dd");
await tapN('皮肤1'); await must('G.flow.H.champ.skin === 1'); await tapN('姿势'); await must("G.flow.stage === 'pose'"); await tapN('激进'); await must('G.flow.wrPoseSel === 1');
await shot('07_champion-pose', true);
await tapN('返回'); await must("G.flow.stage === 'champ'"); await tapN('返回'); await must("G.flow.stage === 'home'");
await tapN('排行'); await must("G.flow.stage === 'board'"); await shot('06_champion-leaderboard');
await tapN('返回'); await must("G.flow.stage === 'home'");
await tapN('任务'); await must("G.flow.stage === 'missions'"); await shot('18_missions');
await tapN('前往2'); await must("G.flow.stage === 'tuts'"); await shot('23_tutorials');
await G('(G.flow.wrTLoadHold = 0.16, 0)');
await tapN('基础教程'); await must("G.flow.stage === 'tload' && G.flow.wrTLoadP >= 0.16"); await shot('22_tutorial-loading');
await G('(delete G.flow.wrTLoadHold, 0)'); await must("G.flow.stage === 'tuts'", 30000);
await tapN('返回'); await must("G.flow.stage === 'missions'"); await tapN('返回'); await must("G.flow.stage === 'home'");
await tapN('活动'); await must("G.flow.stage === 'event' && G.flow.H.event.key === 'noxian'"); await shot('19_noxian-brotherhood-missions');
await tapN('关闭'); await must("G.flow.stage === 'home'");
await tapN('学院'); await must("G.flow.stage === 'event' && G.flow.H.event.key === 'academy'"); await shot('02_academy-missions');
res.errors = S.errors; res.notFound = [...new Set(S.notFound)]; res.blocked = S.blocked.length;
writeFileSync(`${OUT}/shots.json`, JSON.stringify(res, null, 1)); console.log(JSON.stringify(res));
await S.b.close();
