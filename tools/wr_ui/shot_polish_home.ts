// gap/wr_ui polish_victory：明亮海报大厅（main-menu）截图（iPhone 16 横屏 852×393，DPR 2）+ 底栏 / 活动 / 开始 跳转自检
// 用法：PORT=4303 OUT=/workspace/share/aram3d/gaps/wr_ui/polish_victory npx tsx tools/wr_ui/shot_polish_home.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { phone, sleep } from '../rift_only/lib';
const PORT = process.env.PORT ?? '4303', OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/wr_ui/polish_victory';
mkdirSync(OUT, { recursive: true }); const r: any = {};
const S = await phone(`http://127.0.0.1:${PORT}/game.html?s3tc=0&frontpr=2&touch=1&seed=1`);
const { p, G, tapText, tapBtn, waitFor, idle, skel } = S;
const tapN = async (n: string) => {
  const pt = await G(`(() => { const vis = o => { for (; o; o = o.parent) if (!o.visible) return false; return true; }; const b = [...G.ui.buttons].reverse().find(b => b._name === ${JSON.stringify(n)} && vis(b.obj)); return b ? G.ui.uiToClient(b.rect.x + b.rect.w / 2, b.rect.y + b.rect.h / 2) : null; })()`);
  if (!pt) throw new Error('找不到命中区 ' + n); await S.tap(pt[0], pt[1]); await sleep(350); return pt;
};
await G('G.ready'); await idle();
await tapText('游客'); await waitFor("G.flow.stage === 'home'"); await idle(); for (let i = 0; i < 60 && (await skel()) > 0; i++) await sleep(250); await idle(); await sleep(1500);
r.poster = await G('!!G.flow.H.home.el.bg.mesh.visible && String(G.flow.H.home.el.bg.url || G.flow.H.home.el.bg.mat.map?.image?.src || "")');
r.stage3d = await G('!!(G.flow._wrStage && G.flow._wrStage.view)');
await p.screenshot({ path: `${OUT}/main-menu_new.png` });
// 跳转自检：藏品 → 英雄详情 → 返回；任务；活动；开始 → 选模式
await tapN('藏品'); r.champ = await waitFor("G.flow.stage === 'champ'"); await tapN('返回'); await waitFor("G.flow.stage === 'home'");
await tapN('任务'); r.missions = await waitFor("G.flow.stage === 'missions'"); await G('G.flow.showHome()'); await waitFor("G.flow.stage === 'home'");
await tapN('活动'); r.events = await waitFor("G.flow.stage === 'event'"); await G('G.flow.showHome()'); await waitFor("G.flow.stage === 'home'");
await tapBtn('G.flow.H.home.start'); r.mode = await waitFor("G.flow.stage === 'mode'");
r.errors = S.errors; r.notFound = [...new Set(S.notFound)]; r.blocked = S.blocked.length; await S.b.close();
writeFileSync(`${OUT}/shots_home.json`, JSON.stringify(r, null, 1)); console.log(JSON.stringify(r));
