// gap/wr_ui batch4b 截图（iPhone 16 横屏 852×393，DPR 2，安全区 59/59/21）：峡谷手机 任务 / 学院任务 / 诺克萨斯兄弟会活动任务 / 教程列表 / 教程加载页
//   主菜单底栏「任务」→ 01 任务（常规）→「挑战」页签（01b）→「常规」→ 第 3 行「目标锁定」箭头 → 04 教程列表 → 点下排第 9 个图标翻页（04b）→ 点第 1 个图标翻回
//   → 点「基础教程」卡 → 05 教程加载页（进度停在 16% 对齐参考图，截完放开）→ 自动回教程列表 → 点「目标锁定」卡 → 加载完自动回列表（04c，完成 3/9）
//   → 返回任务页（目标锁定 1/1）→ 返回主菜单 → 左侧「活动」→ 03 诺克萨斯兄弟会（任务页签）→「进度」（03b）→「总览」（03c）→ 关闭
//   → 左侧「学院」→ 02 学院任务（第 1 天）→ 点第 2 天菱形（02b）→ 点第 1 天 →「总览」（02c）→「任务」→ 关闭回主菜单。
//   全程真触摸点击（CDP touch），不直接调页面函数；唯一的注入是 G.flow.wrTLoadHold = 0.16（让加载进度停在参考图的 16%，截完删掉）。
// 用法：PORT=4303 OUT=/workspace/share/aram3d/gaps/wr_ui/batch4b/shots npx tsx tools/wr_ui/shot_batch4b.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { phone, sleep } from '../rift_only/lib';
const PORT = process.env.PORT ?? '4303', OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/wr_ui/batch4b/shots';
mkdirSync(OUT, { recursive: true }); const res: any = {};
const S = await phone(`http://127.0.0.1:${PORT}/game.html?s3tc=0&frontpr=2&touch=1&seed=1`);
const { p, G, tapText, waitFor, idle, skel } = S;
/** 按 hitW 的 _name 找当前可见的命中区并真点 */
const tapN = async (n: string) => {
  const pt = await G(`(() => { const vis = o => { for (; o; o = o.parent) if (!o.visible) return false; return true; }; const b = G.ui.buttons.find(b => b._name === ${JSON.stringify(n)} && vis(b.obj)); return b ? G.ui.uiToClient(b.rect.x + b.rect.w / 2, b.rect.y + b.rect.h / 2) : null; })()`);
  if (!pt) throw new Error('找不到命中区 ' + n); await S.tap(pt[0], pt[1]); await sleep(350); return pt;
};
const must = async (c: string, ms = 20000) => { if (!(await waitFor(c, ms))) throw new Error('等不到 ' + c); };
const shot = async (n: string) => { await idle(); for (let i = 0; i < 60 && (await skel()) > 0; i++) await sleep(250); await idle(); await sleep(500); res['skel_' + n] = await skel(); await p.screenshot({ path: `${OUT}/${n}.png`, timeout: 180000 }); res['stage_' + n] = await G('G.flow.stage'); };
await G('G.ready'); await idle();
await tapText('游客'); await must("G.flow.stage === 'home'", 120000); await idle();
// 任务
await tapN('任务'); await must("G.flow.stage === 'missions'"); await shot('01_missions'); res.misRows = await G('G.flow.H.missions.rows.map(r => r.t.text.text)');
await tapN('挑战'); await must('G.flow.wrMisTab === 1'); await shot('01b_missions-challenge');
await tapN('常规'); await must('G.flow.wrMisTab === 0');
await tapN('前往2'); await must("G.flow.stage === 'tuts'"); await shot('04_tutorials');
await tapN('图标8'); await must('G.flow.H.tuts.off === 4'); await shot('04b_tutorials-scrolled');
await tapN('图标0'); await must('G.flow.H.tuts.off === 0');
// 教程加载页：停在 16%
await G('(G.flow.wrTLoadHold = 0.16, 0)');
await tapN('基础教程'); await must("G.flow.stage === 'tload' && G.flow.wrTLoadP >= 0.16"); await shot('05_tutorial-loading'); res.tloadPct = await G('G.flow.H.tload.el.pct.text.text');
await G('(delete G.flow.wrTLoadHold, 0)'); await must("G.flow.stage === 'tuts'", 30000); res.backToTuts = true;
await tapN('目标锁定'); await must("G.flow.stage === 'tload'"); await must("G.flow.stage === 'tuts'", 30000); res.tutDone = await G('[...G.flow.wrTutDone]');
await shot('04c_tutorials-done3'); res.doneText = await G('G.flow.H.tuts.el.cN.text.text');
await tapN('返回'); await must("G.flow.stage === 'missions'"); res.misAfter = await G('G.flow.H.missions.rows[2].p.text.text');
await tapN('返回'); await must("G.flow.stage === 'home'");
// 诺克萨斯兄弟会
await tapN('活动'); await must("G.flow.stage === 'event' && G.flow.H.event.key === 'noxian'"); await shot('03_noxian-brotherhood-missions');
await tapN('进度'); await must('G.flow.H.event.tab === 1'); await shot('03b_noxian-progress');
await tapN('总览'); await must('G.flow.H.event.tab === 0'); await shot('03c_noxian-overview');
await tapN('关闭'); await must("G.flow.stage === 'home'");
// 学院
await tapN('学院'); await must("G.flow.stage === 'event' && G.flow.H.event.key === 'academy'"); await shot('02_academy-missions'); res.acadTab = await G('G.flow.H.event.tab');
await tapN('第2天'); await must('G.flow.H.event.day === 1'); await shot('02b_academy-day2');
await tapN('第1天'); await must('G.flow.H.event.day === 0');
await tapN('总览'); await must('G.flow.H.event.tab === 0'); await shot('02c_academy-overview');
await tapN('任务'); await must('G.flow.H.event.tab === 1');
await tapN('关闭'); await must("G.flow.stage === 'home'"); res.endHome = await G('G.flow.stage');
res.errors = S.errors; res.notFound = [...new Set(S.notFound)]; res.blocked = S.blocked.length;
writeFileSync(`${OUT}/shots.json`, JSON.stringify(res, null, 1)); console.log(JSON.stringify(res));
await S.b.close();
