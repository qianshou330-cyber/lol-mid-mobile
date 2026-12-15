// gap/wr_ui polish5 截图：排行榜 / 教程列表 / 教程加载 3 页（流程同 shot_polish4）
// 用法：PORT=4303 OUT=/workspace/share/aram3d/gaps/wr_ui/polish4/shots_after npx tsx tools/wr_ui/shot_polish5.ts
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
await tapN('排行'); await must("G.flow.stage === 'board'"); await shot('06_champion-leaderboard');
await tapN('返回'); await must("G.flow.stage === 'home'");
await tapN('任务'); await must("G.flow.stage === 'missions'");
await tapN('前往2'); await must("G.flow.stage === 'tuts'"); res.cur = await G('G.flow.H.tuts.cards.map(c => [c.i, !!c.curFr])'); await shot('23_tutorials');
await G('(G.flow.wrTLoadHold = 0.16, 0)');
await tapN('基础教程'); await must("G.flow.stage === 'tload' && G.flow.wrTLoadP >= 0.16"); await shot('22_tutorial-loading');
res.errors = S.errors; res.notFound = [...new Set(S.notFound)]; res.blocked = S.blocked.length;
writeFileSync(`${OUT}/shots5.json`, JSON.stringify(res, null, 1)); console.log(JSON.stringify(res));
await S.b.close();
