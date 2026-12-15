// gap/wr_ui batch1a 截图（iPhone 16 横屏 852×393，DPR 2）：主菜单 → 商城精选 → 选模式 → 房间 → 匹配确认；另截骨架屏（节流）和 ?map=map12 大乱斗入口。
// 用法：PORT=4303 OUT=/workspace/share/aram3d/gaps/wr_ui/batch1a/shots npx tsx tools/wr_ui/shot_batch1a.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { phone, sleep } from '../rift_only/lib';
const PORT = process.env.PORT ?? '4303', OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/wr_ui/batch1a/shots';
mkdirSync(OUT, { recursive: true }); const res: any = {};
const U = (q: string) => `http://127.0.0.1:${PORT}/game.html?s3tc=0&frontpr=2&touch=1${q}`;
const only = (process.env.ONLY ?? 'flow,skel,aram').split(',');
if (only.includes('flow')) {
  const S = await phone(U('&seed=1')); const { p, G, tapText, tapBtn, waitFor, idle, aramEntries } = S; const r: any = res.flow = {};
  await G('G.ready'); await idle();
  await tapText('游客'); await waitFor("G.flow.stage === 'home'"); await idle(); await sleep(400);
  await p.screenshot({ path: `${OUT}/01_main-menu.png` }); r.home = { stage: await G('G.flow.stage'), aram: await aramEntries() };
  await G('G.flow.showFeatured()'); await waitFor("G.flow.stage === 'featured'"); await idle(); await sleep(400);
  await p.screenshot({ path: `${OUT}/02_featured.png` }); r.featured = { stage: await G('G.flow.stage'), aram: await aramEntries() };
  await tapBtn('G.flow.H.feat.back'); await waitFor("G.flow.stage === 'home'"); await idle();
  await tapBtn('G.flow.H.home.start'); await waitFor("G.flow.stage === 'mode'"); await idle(); await sleep(400);
  await p.screenshot({ path: `${OUT}/03_change-mode.png` }); r.mode = { stage: await G('G.flow.stage'), aram: await aramEntries() };
  await tapBtn('G.flow.H.mode.enter'); await waitFor("G.flow.stage === 'lobby'"); await idle();
  await G('(G.flow.pos = ["fill", null], G.flow.H.lobby.paintPos2?.(), 0)'); await sleep(300);
  await tapBtn('G.flow.H.lobby.big'); r.ready = await waitFor("G.flow.stage === 'ready'", 120000);
  await waitFor("/已接受：[4-6]\\//.test(G.flow.H.lobby.rc.count.text.text)", 8000); await idle(); await sleep(150);
  await p.screenshot({ path: `${OUT}/04_match-found-2.png` }); r.accept = { count: await G('G.flow.H.lobby.rc.count.text.text'), aram: await aramEntries() };
  await tapBtn('G.flow.H.lobby.rc.accept'); await sleep(400);
  await p.screenshot({ path: `${OUT}/04b_match-found-accepted.png` }); r.accepted = await G('G.flow.H.lobby.rc.btnT.text.text');
  r.toSelect = await waitFor("G.flow.stage === 'select'", 60000);
  r.errors = S.errors; r.notFound = [...new Set(S.notFound)]; r.blocked = S.blocked.length; await S.b.close(); console.log('flow', JSON.stringify(r));
}
if (only.includes('skel')) {
  const S = await phone(U('&seed=1')); const { p, G, tapText, waitFor, idle, throttle, skel } = S; const r: any = res.skel = {};
  await G('G.ready'); await idle();
  await throttle(true, 40, 400); await tapText('游客'); await waitFor("G.flow.stage === 'home'"); await sleep(2500);
  r.loading = await skel(); await p.screenshot({ path: `${OUT}/05_skeleton_home_loading.png`, timeout: 120000 });
  await throttle(false); await idle(); await sleep(800); r.loaded = await skel(); await p.screenshot({ path: `${OUT}/05_skeleton_home_loaded.png` });
  await throttle(true, 40, 400); await G('G.flow.showFeatured()'); await sleep(2500); r.featLoading = await skel(); await p.screenshot({ path: `${OUT}/06_skeleton_featured_loading.png`, timeout: 120000 });
  await throttle(false); await idle(); await sleep(800); r.featLoaded = await skel();
  r.errors = S.errors; r.notFound = [...new Set(S.notFound)]; await S.b.close(); console.log('skel', JSON.stringify(r));
}
if (only.includes('aram')) {
  const S = await phone(U('&map=map12')); const { p, G, tapText, idle } = S; const r: any = res.aram = {};
  await G('G.ready'); await idle(); r.classic = await G('G.flow.classic');
  await tapText('游客'); await sleep(800); await idle(); r.stage = await G('G.flow.stage');
  await p.screenshot({ path: `${OUT}/07_map12_aram_lobby.png` });
  r.errors = S.errors; await S.b.close(); console.log('aram', JSON.stringify(r));
}
writeFileSync(`${OUT}/shots.json`, JSON.stringify(res, null, 1));
