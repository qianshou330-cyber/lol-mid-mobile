// gap/wr_ui polish2 截图（iPhone 16 横屏 852×393，DPR 2）：进局核心流 6 页
//   游客 → 商城精选 → 返回 → 开始 → 选模式 → 房间 → 匹配确认 → 接受 → 选英雄（金克丝）→ 锁定 → 备战 → 进局加载
// 用法：PORT=4303 OUT=/workspace/share/aram3d/gaps/wr_ui/polish2/shots_after npx tsx tools/wr_ui/shot_polish2.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { phone, sleep } from '../rift_only/lib';
const PORT = process.env.PORT ?? '4303', OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/wr_ui/polish2/shots_after';
mkdirSync(OUT, { recursive: true });
const S = await phone(`http://127.0.0.1:${PORT}/game.html?s3tc=0&frontpr=2&touch=1&seed=1`);
const { p, G, tapText, tapBtn, waitFor, idle } = S; const r: any = {};
const shot = async (n: string, settle = 400) => { await idle(); await sleep(settle); await p.screenshot({ path: `${OUT}/${n}.png`, timeout: 180000 }); r['st_' + n] = await G('G.flow.stage'); console.log('shot', n, r['st_' + n]); };
await G('G.ready'); await idle();
await tapText('游客'); await waitFor("G.flow.stage === 'home'"); await idle(); await sleep(400);
await G('G.flow.showFeatured()'); await waitFor("G.flow.stage === 'featured'"); await shot('11_featured', 900);
await tapBtn('G.flow.H.feat.back'); await waitFor("G.flow.stage === 'home'"); await idle();
await tapBtn('G.flow.H.home.start'); await waitFor("G.flow.stage === 'mode'"); await shot('08_change-mode', 900);
await tapBtn('G.flow.H.mode.enter'); await waitFor("G.flow.stage === 'lobby'"); await idle();
await G('(G.flow.pos = ["fill", null], G.flow.H.lobby.paintPos2?.(), 0)'); await sleep(200);
await tapBtn('G.flow.H.lobby.big'); r.ready = await waitFor("G.flow.stage === 'ready'", 120000);
await waitFor("/已接受：[6-8]\\//.test(G.flow.H.lobby.rc.count.text.text)", 9000); await sleep(150);
await p.screenshot({ path: `${OUT}/17_match-found-2.png` }); r.count = await G('G.flow.H.lobby.rc.count.text.text');
await tapBtn('G.flow.H.lobby.rc.accept'); await waitFor("G.flow.stage === 'select' && !!G.flow.H.sel?.grid", 120000); await sleep(3500);
const ids = await G('G.flow.H.sel.grid.filter(g => g.id).map(g => g.id)') as string[]; const pick = ids.find(x => x === 'Jinx') ?? ids[0];
const c = await S.uiPt(`F.riftPos("champ", ${JSON.stringify(pick)})`); if (c) await S.tap(...c); await sleep(800);
await shot('21_select-your-champion', 600); r.pick = pick;
await G('G.flow.riftLock()'); r.final = await waitFor("G.flow.stage === 'final'", 120000); await sleep(400); await shot('09_choose-your-loadout', 300);
r.loading = await waitFor("G.flow.stage === 'loading'", 60000); await sleep(1500); await shot('15_loading-transition', 300);
r.errors = S.errors; r.notFound = [...new Set(S.notFound)]; r.blocked = S.blocked.length; await S.b.close(); console.log('res', JSON.stringify(r));
writeFileSync(`${OUT}/shots.json`, JSON.stringify(r, null, 1));
