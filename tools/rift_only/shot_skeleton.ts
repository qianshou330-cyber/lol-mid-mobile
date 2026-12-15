// gap/rift_only ② 骨架屏截图（852×393 横屏）：先不节流把页面脚本 / 地图 / 英雄数据加载完（停在登录页），
// 再用 CDP Network.emulateNetworkConditions 节流（关缓存）进各页：大厅主页 → 商城 → 藏品 → 选模式 → 房间 → 选英雄 → 进局加载页；
// 每页「加载中」（节流下刚进页 WAIT 毫秒）和「加载完」（取消节流、贴图全部到齐）各截一张，记录画面上的骨架块数。
// 用法：PORT=4299 OUT=/workspace/share/aram3d/gaps/rift_only/shots npx tsx tools/rift_only/shot_skeleton.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { phone, sleep } from './lib';
const PORT = process.env.PORT ?? '4299', OUT = (process.env.OUT ?? '/workspace/share/aram3d/gaps/rift_only/shots') + '/skeleton';
const KBPS = Number(process.env.KBPS ?? 40), LAT = Number(process.env.LAT ?? 400), WAIT = Number(process.env.WAIT ?? 2500);
mkdirSync(OUT, { recursive: true }); const res: any = { kbps: KBPS, latency: LAT, pages: {} };
const S = await phone(`http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&frontpr=2&seed=1`);
const { p, G, tapText, tapBtn, waitFor, idle, throttle, skel } = S;
await G('G.ready'); await idle(); res.classic = await G('G.flow.classic');
async function page(key: string, enter: () => Promise<unknown>, stage: string) {
  const r: any = res.pages[key] = {};
  await throttle(true, KBPS, LAT); const t = Date.now();
  await enter(); r.reached = await waitFor(`G.flow.stage === ${JSON.stringify(stage)}`, 60000);
  await sleep(WAIT); r.skelLoading = await skel(); r.pendingLoading = await G('G.ui.pending');
  await p.screenshot({ path: `${OUT}/${key}_1_loading.png`, timeout: 120000 }); r.tLoadingShot = Date.now() - t;
  await throttle(false); await idle(); await sleep(800);
  r.skelLoaded = await skel(); r.pendingLoaded = await G('G.ui.pending');
  await p.screenshot({ path: `${OUT}/${key}_2_loaded.png`, timeout: 120000 }); r.stage = await G('G.flow.stage');
  console.log(key, JSON.stringify(r));
}
await page('01_home', () => tapText('游客'), 'home');
await page('02_store', () => G('G.flow.openStore()'), 'store');
await G('G.flow.showHome()'); await idle();
await page('03_collection', () => G('G.flow.openCollection()'), 'collection');
await G('G.flow.showHome()'); await idle();
await page('04_mode', () => tapBtn('G.flow.H.home.start'), 'mode');
await page('05_party', () => tapBtn('G.flow.H.mode.enter'), 'lobby');
await G('(G.flow.pos = [null, null], G.flow.H.lobby.paintPos2(), 0)'); await G('(G.flow.pos = ["fill", null], G.flow.H.lobby.paintPos2(), 0)'); await sleep(300); // 位置选「填补」，否则点开始会先弹位置窗
await tapBtn('G.flow.H.lobby.big'); res.queue = await waitFor("G.flow.stage === 'ready'", 120000);
await sleep(500); await tapBtn('G.flow.H.lobby.rc.accept');
await page('06_select', () => waitFor("G.flow.stage === 'select' && !!G.flow.H.sel?.grid", 120000), 'select');
const ids = await G('G.flow.H.sel.grid.map(g => g.id)') as string[]; const pick = ids.find(x => x === 'Garen') ?? ids[0]; res.pick = pick;
const c = await S.uiPt(`F.riftPos("champ", ${JSON.stringify(pick)})`); if (c) await S.tap(...c); await sleep(600); await G('G.flow.riftLock()');
res.final = await waitFor("G.flow.stage === 'final'", 120000);
await page('07_loading', () => Promise.resolve(), 'loading');
res.errors = S.errors; res.notFound = [...new Set(S.notFound)]; res.blocked = S.blocked.length;
writeFileSync(`${OUT}/../../verify/skeleton.json`, JSON.stringify(res, null, 1)); await S.b.close();
