// T-24 像素比断言（德邦 22:48 选 A）：峡谷手机端前端页面 = min(DPR, 3)；进局后 = 画质档像素比（和 quality.tier 一致）；大乱斗前端页面 = 画质档像素比（不变）。
// AUTO=1：frontpr=auto（帧率自适应开着）：前端每页的像素比 = G.frontPR.ratio（自适应当前档），并打印降档事件；进局后仍必须 = 画质档像素比。
// 用法：[AUTO=1] PORT=4291 [Q=high] npx tsx tools/lobby/test_pr.ts   Q 给 quality= 参数（headless 手机默认起点是「低」= 1）
import { lobbySession, sleep } from './lobby_lib';
const PORT = process.env.PORT ?? '4291', Q = process.env.Q ? `&quality=${process.env.Q}` : '', AUTO = !!process.env.AUTO, FP = AUTO ? '&frontpr=auto' : '';
let fail = 0; const ok = (name: string, cond: boolean, v: any) => { console.log(cond ? 'PASS' : 'FAIL', name, JSON.stringify(v)); if (!cond) fail++; };
const canvasPR = (p: any) => p.evaluate(() => { const c = document.querySelector('canvas')!; return +(c.width / c.clientWidth).toFixed(3); }) as Promise<number>;
{
  const S = await lobbySession(`http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&${process.env.NOCAP ? "" : "capture=1&"}fog=0&seed=1${Q}${FP}`); const { p, G, step, tap, tapText, tapBtn, settle } = S;
  await G('G.ready'); await step(10); const tier = await G('G.tierPixelRatio'); let want = Math.min(3, await p.evaluate(() => devicePixelRatio));
  const chk = async (n: string) => { await step(3); if (AUTO) { await sleep(1500); want = await G('G.frontPR.ratio'); } const r = await G('G.pixelRatio'); const c = await canvasPR(p); ok(`峡谷前端 ${n}（stage ${await G('G.flow.stage')}）= ${want}`, Math.abs(r - want) < 1e-6 && Math.abs(c - want) < 0.01, { renderer: r, canvas: c, tier }); };
  await chk('登录页'); await tapText('游客'); await step(10); await settle(4); await chk('主页');
  await tapBtn('G.flow.H.home.start'); await step(10); await settle(4); await chk('选模式');
  await tapBtn('G.flow.H.mode.enter'); await step(10); await settle(4); await chk('派对房间');
  await G('(G.flow.pos = ["mid", "bot"], 0)'); await tapBtn('G.flow.H.lobby.big'); await step(60); ok('进入排队', (await G('G.flow.stage')) === 'queue', await G('G.flow.stage')); await chk('匹配中');
  for (let i = 0; i < 1500 && (await G('G.flow.stage')) !== 'ready'; i++) await step(1); await settle(2); await chk('接受弹窗');
  await tapBtn('G.flow.H.lobby.rc.accept');
  for (let i = 0; i < 1500 && !(await G('G.flow.stage === "select" && !!G.flow.H.sel?.grid')); i++) await step(1); await settle(4); await chk('选英雄');
  const pick = async (what: string, key?: any) => { const pt = await G(`G.flow.riftPos(${JSON.stringify(what)}${key === undefined ? '' : ', ' + JSON.stringify(key)})`); if (!pt) throw new Error('no ' + what); const [x, y] = await G(`G.ui.uiToClient(${pt.x}, ${pt.y})`); await tap(x, y); await step(10); };
  const role = await G('G.flow.blue.find(s => !s.bot).role'); const fi = ['all', 'top', 'jungle', 'mid', 'bot', 'support'].indexOf(role);
  await pick('filter', fi); const ids: string[] = await G('G.flow.H.sel.grid.filter(g => g.id && g.btn.enabled).map(g => g.id)'); await pick('champ', ids[0]); await step(20); await pick('lock');
  for (let i = 0; i < 6000 && (await G('G.state.phase')) !== 'game'; i++) { await step(1); if (i % 200 === 0) await sleep(20); }
  await step(5); const ph = await G('G.state.phase'); const r = await G('G.pixelRatio'), c = await canvasPR(p), t2 = await G('G.tierPixelRatio');
  ok(`进局后（phase ${ph}）= 画质档像素比 ${t2}（≠ ${want}）`, ph === 'game' && Math.abs(r - t2) < 1e-6 && Math.abs(c - t2) < 0.01 && (AUTO || r !== want), { renderer: r, canvas: c, tier: t2 });
  if (AUTO) console.log('自适应事件', JSON.stringify(await G('G.frontPR.events')), '当前档', await G('G.frontPR.ratio'));
  await S.b.close();
}
{
  const S = await lobbySession(`http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map12&capture=1&seed=1${Q}`); const { p, G, step, tapText, settle } = S;
  await G('G.ready'); await step(10); const t = await G('G.tierPixelRatio');
  for (const n of ['登录页', '大厅']) { await step(3); const r = await G('G.pixelRatio'); ok(`大乱斗前端 ${n} = 画质档 ${t}`, Math.abs(r - t) < 1e-6 && Math.abs((await canvasPR(p)) - t) < 0.01, { renderer: r }); if (n === '登录页') { await tapText('游客'); await step(20); await settle(3); } }
  await S.b.close();
}
console.log(fail ? `FAILED ${fail}` : 'ALL PASS'); process.exit(fail ? 1 : 0);
