// gap/wr_ui batch3 截图（iPhone 16 横屏 852×393，DPR 2，安全区 59/59/21）：峡谷手机 计分板 / 胜利 / 对局总结
//   先 G.ff 快进 FF 秒（默认 600，让双方有击杀和装备），01 计分板（G.state.scoreboard = true）
//   02 胜利（G.wrEnd 带一份奖励直出结算；真结算时触屏层已淡出，这里手动藏 #tc-root / #ra-ban）→ 点「继续」→「你获得了」点屏幕 → MVP 投票点「继续」→ 03 对局总结
// 用法：PORT=4303 OUT=/workspace/share/aram3d/gaps/wr_ui/batch3/shots npx tsx tools/wr_ui/shot_batch3.ts
// capture 模式：页面不自己跑 rAF，G.step 推进；不改 sim（只调界面 / 调试钩子；G.ff 只在本截图页面里快进）。
import { mkdirSync, writeFileSync } from 'node:fs';
import { phone, sleep } from '../rift_only/lib';
const PORT = process.env.PORT ?? '4303', OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/wr_ui/batch3/shots', FF = Number(process.env.FF ?? 600);
mkdirSync(OUT, { recursive: true }); const res: any = {};
const S = await phone(`http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=Jinx&blue=Jinx,Garen,Ahri,LeeSin,Thresh&red=Darius,Zed,Lux,Ashe,Amumu&seed=1&sum=default&capture`);
const { p, G } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(50); }
await G(`G.ff(${FF})`); for (let i = 0; i < 30; i++) await G('(G.step(1/30), 0)');
const settle = async (n = 8) => { for (let i = 0; i < n; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(150); } };
const shot = async (n: string) => { await settle(); for (let i = 0; i < 60 && (await S.skel()) > 0; i++) await settle(2); await G('G.ui.idle(60000)'); await settle(); await sleep(800); res['skel_' + n] = await S.skel(); await p.screenshot({ path: `${OUT}/${n}.png`, timeout: 180000 }); }; // 裁图探测完才建 Icon，等骨架块全没了再截
const tap = async (x: number, y: number) => { await S.tap(x, y); await sleep(300); for (let i = 0; i < 4; i++) await G('(G.step(0), 0)'); await settle(); };
const btn = (t: string) => G(`(() => { const b = G.ui.buttons.find(b => b.obj.visible && (b.label?.text?.text ?? '') === ${JSON.stringify(t)}); return b ? G.ui.uiToClient(b.rect.x + b.rect.w / 2, b.rect.y + b.rect.h / 2) : null; })()`);
await G('(G.state.scoreboard = true, 0)'); for (let i = 0; i < 20; i++) await G('(G.step(1/30), 0)'); await sleep(1500);
await shot('01_scoreboard'); res.sbRows = await G(`document.querySelectorAll('#tc-root .mh-sb.rift-sb .rs-row').length`);
await G('(G.state.scoreboard = false, 0)'); await settle();
await G(`G.wrEnd({ xpGained: 152, beGained: 125, oeGained: 30, newLevel: 6, lines: [] })`); await settle(); await sleep(500);
await G(`(() => { for (const id of ['tc-root', 'ra-ban']) { const e = document.getElementById(id); if (e) e.style.visibility = 'hidden'; } })()`);
await shot('02_victory');
await tap(426, 281); await tap(426, 196); // 胜利「继续」→「你获得了」点屏幕
const c = await btn('继续'); res.vote = c; if (c) await tap(c[0], c[1]);
await sleep(1500); await shot('03_game-summary');
res.errors = S.errors; res.notFound = [...new Set(S.notFound)]; res.blocked = S.blocked.length;
writeFileSync(`${OUT}/shots.json`, JSON.stringify(res, null, 1)); console.log(JSON.stringify(res));
await S.b.close();
