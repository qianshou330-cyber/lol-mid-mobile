// gap/wr_ui polish_victory：胜利 / 失败演出截图 + 录屏帧（iPhone 16 横屏 852×393，DPR 2 → 1704×786）
//   capture 模式快进 600 秒 → G.wrEnd(奖励, lose) 直出峡谷结算胜利 / 失败页 → 用测试钩子 __wrEndFx.seek(t) 把演出时间轴固定在精确时刻，G.step(0) 画一帧再截图
// 用法：PORT=4303 OUT=/workspace/share/aram3d/gaps/wr_ui/polish_victory MODE=stills|video|defeat|all [FPS=30 DUR=6] npx tsx tools/wr_ui/shot_polish_victory.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { phone, sleep } from '../rift_only/lib';
const PORT = process.env.PORT ?? '4303', OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/wr_ui/polish_victory', MODE = process.env.MODE ?? 'stills';
const FPS = Number(process.env.FPS ?? 30), DUR = Number(process.env.DUR ?? 6);
mkdirSync(OUT, { recursive: true });
const S = await phone(`http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=Jinx&blue=Jinx,Garen,Ahri,LeeSin,Thresh&red=Darius,Zed,Lux,Ashe,Amumu&seed=1&sum=default&capture`);
const { p, G } = S; const r: any = { mode: MODE };
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(50); }
await G('G.ff(600)'); for (let i = 0; i < 30; i++) await G('(G.step(1/30), 0)');
await G(`G.wrEnd({ xpGained: 152, beGained: 125, oeGained: 30, newLevel: 6, lines: [] }, ${MODE === 'defeat'})`);
await G(`(() => { for (const id of ['tc-root', 'ra-ban']) { const e = document.getElementById(id); if (e) e.style.visibility = 'hidden'; } })()`);
for (let i = 0; i < 10; i++) { await G('(G.step(1/30), 0)'); await sleep(100); }
await G('G.ui.idle(60000)'); await G('__wrEndFx.seek(3)'); for (let i = 0; i < 6; i++) { await G('(G.step(1/30), 0)'); await sleep(200); }
r.hook = await G('typeof __wrEndFx');
const at = async (t: number, path: string) => { await G(`(__wrEndFx.seek(${t}), G.step(0), G.step(0), 0)`); await p.screenshot({ path }); };
const stills = async (lose: boolean) => { const ts = (process.env.TS ?? '0.1,0.2,0.3,0.5,0.8,1.0,1.2,2.2,2.5,4.5').split(',').map(Number); for (const t of ts) await at(t, `${OUT}/${lose ? 'defeat' : 'victory'}_t${t.toFixed(2)}.png`); };
const video = async () => { const dir = `${OUT}/frames`; mkdirSync(dir, { recursive: true }); const n = Math.round(FPS * DUR); const t0 = Date.now(); for (let i = 0; i < n; i++) await at(i / FPS, `${dir}/f${String(i).padStart(4, '0')}.png`); r.frames = n; r.ms = Date.now() - t0; };
if (MODE === 'stills' || MODE === 'defeat') await stills(MODE === 'defeat');
else if (MODE === 'video') await video();
else if (MODE === 'all') { // 胜利：录屏帧 + 关键帧；然后同一页切到失败再拍关键帧
  await video(); await stills(false);
  await G(`G.wrEnd({ xpGained: 152, beGained: 125, oeGained: 30, newLevel: 6, lines: [] }, true)`); for (let i = 0; i < 6; i++) { await G('(G.step(1/30), 0)'); await sleep(150); } await G('G.ui.idle(60000)');
  await stills(true);
}
r.errors = S.errors; r.notFound = [...new Set(S.notFound)]; r.blocked = S.blocked.length; await S.b.close();
writeFileSync(`${OUT}/shots_${MODE}.json`, JSON.stringify(r, null, 1)); console.log(JSON.stringify(r));
