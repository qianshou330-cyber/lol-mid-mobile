// gap/wr_ui batch1b 截图（iPhone 16 横屏 852×393，DPR 2）：选英雄 → 备战（final）→ 进局加载页；另截加载页节流骨架（40KB/s + 400ms）。
// 用法：PORT=4303 OUT=/workspace/share/aram3d/gaps/wr_ui/batch1b/shots npx tsx tools/wr_ui/shot_batch1b.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { phone, sleep } from '../rift_only/lib';
const PORT = process.env.PORT ?? '4303', OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/wr_ui/batch1b/shots';
mkdirSync(OUT, { recursive: true }); const res: any = {};
const U = (q: string) => `http://127.0.0.1:${PORT}/game.html?s3tc=0&frontpr=2&touch=1${q}`;
async function toSelect(S: any) {
  const { G, tapText, tapBtn, waitFor, idle } = S;
  await idle(); await tapText('游客'); await waitFor("G.flow.stage === 'home'"); await idle();
  await tapBtn('G.flow.H.home.start'); await waitFor("G.flow.stage === 'mode'"); await tapBtn('G.flow.H.mode.enter'); await waitFor("G.flow.stage === 'lobby'");
  await G('(G.flow.pos = ["fill", null], G.flow.H.lobby.paintPos2?.(), 0)'); await sleep(200);
  await tapBtn('G.flow.H.lobby.big'); await waitFor("G.flow.stage === 'ready'", 120000); await sleep(400); await tapBtn('G.flow.H.lobby.rc.accept');
  await waitFor("G.flow.stage === 'select' && !!G.flow.H.sel?.grid", 120000);
}
async function pickJinx(S: any) {
  const ids = await S.G('G.flow.H.sel.grid.filter(g => g.id).map(g => g.id)') as string[]; const pick = ids.find(x => x === 'Jinx') ?? ids.find(x => x === 'Garen') ?? ids[0];
  const c = await S.uiPt(`F.riftPos("champ", ${JSON.stringify(pick)})`); if (c) await S.tap(...c); return pick;
}
const T0 = Date.now(); const L = async (S: any, m: string) => console.log(((Date.now() - T0) / 1000).toFixed(1), m, await S.G('G.flow.stage'));
const only = (process.env.ONLY ?? 'flow,skel').split(',');
if (only.includes('flow')) {
  const S = await phone(U('&seed=1')); const { p, G, waitFor, idle } = S; const r: any = res.flow = {};
  await toSelect(S); await L(S, 'sel'); await sleep(3500); r.pick = await pickJinx(S); await L(S, 'picked'); await sleep(800); await idle(); await sleep(300);
  await L(S, 'pre-shot'); await p.screenshot({ path: `${OUT}/01_select-your-champion.png` }); await L(S, 'shot1'); r.select = await S.aramEntries();
  await G('G.flow.riftLock()'); r.final = await waitFor("G.flow.stage === 'final'", 120000); await sleep(400); await idle(); await sleep(200);
  await p.screenshot({ path: `${OUT}/02_choose-your-loadout.png` }); r.loadout = await S.aramEntries();
  r.loading = await waitFor("G.flow.stage === 'loading'", 60000); await sleep(1500); await idle(); await sleep(200);
  await p.screenshot({ path: `${OUT}/03_loading-transition.png` }); r.loadingSkel = await S.skel();
  r.pct = await G('G.flow.H.load.cards.map(c => c.pct.text.text).join(",")');
  r.errors = S.errors; r.notFound = [...new Set(S.notFound)]; r.blocked = S.blocked.length; await S.b.close(); console.log('flow', JSON.stringify(r));
}
if (only.includes('skel')) {
  const S = await phone(U('&seed=2')); const { p, G, waitFor, idle, throttle, skel } = S; const r: any = res.skel = {};
  // 缓存绕过：所有请求加 cb= 参数，从进选英雄之前就限速，才能看到未加载的图
  await S.p.route('**/*', (rt: any) => { const u = new URL(rt.request().url()); if (u.hostname !== '127.0.0.1' || !/\.(png|jpg|webp)$/.test(u.pathname)) return rt.fallback(); u.searchParams.set('cb', 'b1b'); return rt.continue({ url: u.toString() }); });
  const { tapText, tapBtn } = S;
  await idle(); await tapText('游客'); await waitFor("G.flow.stage === 'home'"); await idle();
  await tapBtn('G.flow.H.home.start'); await waitFor("G.flow.stage === 'mode'"); await tapBtn('G.flow.H.mode.enter'); await waitFor("G.flow.stage === 'lobby'");
  await G('(G.flow.pos = ["fill", null], G.flow.H.lobby.paintPos2?.(), 0)'); await sleep(200);
  await tapBtn('G.flow.H.lobby.big'); await waitFor("G.flow.stage === 'ready'", 120000); await sleep(400);
  await throttle(true, 40, 400); await tapBtn('G.flow.H.lobby.rc.accept');
  await waitFor("G.flow.stage === 'select' && !!G.flow.H.sel?.grid", 120000); await sleep(2500); r.selectLoading = await skel(); await S.p.screenshot({ path: `${OUT}/04_skeleton_select_loading.png`, timeout: 120000 });
  await throttle(false); await sleep(1500); await pickJinx(S); await G('G.flow.riftLock()'); await waitFor("G.flow.stage === 'final'", 120000);
  await throttle(true, 40, 400); await waitFor("G.flow.stage === 'loading'", 60000); await sleep(2500);
  r.loadLoading = await skel(); await p.screenshot({ path: `${OUT}/05_skeleton_loading_throttled.png`, timeout: 120000 });
  await throttle(false); await idle(); await sleep(600); r.loadLoaded = await skel(); await p.screenshot({ path: `${OUT}/05_skeleton_loading_loaded.png`, timeout: 120000 });
  r.errors = S.errors; r.notFound = [...new Set(S.notFound)]; await S.b.close(); console.log('skel', JSON.stringify(r));
}
writeFileSync(`${OUT}/shots_${only.join('_')}.json`, JSON.stringify(res, null, 1));
