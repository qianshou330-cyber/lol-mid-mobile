// T-24 ⑤ 接受对战弹窗截图：房间 → 开始匹配 → 匹配中 → 接受弹窗（ours/accept.png：已接受 3/10，环头位置同原图 → 剩余 = Lref/360）→ 点接受（ours/accept_done.png：键压暗「已接受」）
// 用法：PORT=4291 OUT=/workspace/share/aram3d/gaps/lobby/05_accept npx tsx tools/lobby/shot_accept.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { lobbySession } from './lobby_lib';
import { checkLayout } from '../shots/rift_flow_lib';
const PORT = process.env.PORT ?? '4291', OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/lobby/05_accept';
mkdirSync(`${OUT}/ours`, { recursive: true }); mkdirSync(`${OUT}/logs`, { recursive: true });
const S = await lobbySession(`http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&capture=1&seed=1`);
const { p, G, step, tapText, tapBtn, settle, rects } = S;
await G('G.ready'); await step(10);
await tapText('游客'); await step(10); await settle(6);
await tapBtn('G.flow.H.home.start'); await step(10); await settle(10);
await tapBtn('G.flow.H.mode.enter'); await step(10); await settle(14);
await G('(G.flow.pos = ["fill", null], G.flow.H.lobby.paintPos2(), 0)'); await step(6);
await tapBtn('G.flow.H.lobby.big'); await step(6);
await G('(G.flow.queue.t = G.flow.queue.dur - 0.04, 0)'); await step(3);
const st = await G('G.flow.stage');
// 复现原图状态：已接受 3/10，剩余 = 12s × Lref / 360（环头在原图的位置）
const LREF = +(process.env.LREF ?? 309.24); const readyT = 12;
await G(`(G.flow.rcBots = [0.1, 0.2, 0.3, 9, 9, 9, 9, 9, 9], G.flow.rcT = 1.0, 0)`); await step(1); await settle(10);
await G(`(G.flow.rcT = ${(readyT * (1 - LREF / 360) - 0.1).toFixed(4)}, 0)`); await step(1); await settle(4); // step(1) = +0.0333，settle 末尾 step(2) = +0.0667
const info = await G('G.flow.H.lobby.rc.count.text.text + "|" + G.flow.H.lobby.rc.btnT.text.text + "|" + G.flow.rcT');
await p.screenshot({ path: `${OUT}/ours/accept.png` });
const r1 = await rects('G.flow.H.lobby.rc'); const lay = await checkLayout(p);
await tapBtn('G.flow.H.lobby.rc.accept'); await step(6); await settle(8);
const info2 = await G('G.flow.H.lobby.rc.count.text.text + "|" + G.flow.H.lobby.rc.btnT.text.text + "|" + G.flow.accepted');
await p.screenshot({ path: `${OUT}/ours/accept_done.png` });
writeFileSync(`${OUT}/logs/accept_rects.json`, JSON.stringify(r1, null, 1));
writeFileSync(`${OUT}/logs/accept_layout.json`, JSON.stringify({ stage: st, info, info2, errors: S.errors, blocked: S.blocked, layout: lay }, null, 1));
console.log({ st, info, info2 }, 'errors', S.errors.length, 'blocked', S.blocked.length, 'layout pass', lay.pass);
if (S.errors.length) console.log(S.errors.slice(0, 5));
await S.b.close();
