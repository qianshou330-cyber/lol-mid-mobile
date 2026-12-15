// T-24 ③ 组队房间 + 匹配中截图：登录 → 游客 → 大厅主页 → 开始 → 选模式 → 点徽章 → 房间（ours/room.png）→ 开始匹配 → 匹配中（ours/queue.png，计时 00:04 / 预计等候 21 秒，和原图一致）。
// 用法：PORT=4291 OUT=/workspace/share/aram3d/gaps/lobby/03_room npx tsx tools/lobby/shot_room.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { lobbySession } from './lobby_lib';
import { checkLayout } from '../shots/rift_flow_lib';
const PORT = process.env.PORT ?? '4291', OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/lobby/03_room';
mkdirSync(`${OUT}/ours`, { recursive: true }); mkdirSync(`${OUT}/logs`, { recursive: true });
const S = await lobbySession(`http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&capture=1&seed=1`);
const { p, G, step, tapText, tapBtn, settle, rects } = S;
await G('G.ready'); await step(10);
await tapText('游客'); await step(10); await settle(6);
await tapBtn('G.flow.H.home.start'); await step(10); await settle(10);
await tapBtn('G.flow.H.mode.enter'); await step(10); await settle(14);
const st1 = await G('G.flow.stage');
await G('(G.flow.pos = ["fill", null], G.flow.H.lobby.paintPos2(), 0)'); await step(12); await settle(6); // 和原图一样显示默认位置图标（任何位置）
await p.screenshot({ path: `${OUT}/ours/room.png` });
const r1 = await rects('G.flow.H.lobby.el'); const lay1 = await checkLayout(p);
// 开始匹配（点大键）
await tapBtn('G.flow.H.lobby.big'); await step(6);
const st2 = await G('G.flow.stage');
await G('(G.flow.queue.t = 4.0, G.flow.queue.dur = 21, 0)'); await step(12); await settle(8);
await G('(G.flow.queue.t = 4.0, 0)'); await step(1); await settle(4);
await p.screenshot({ path: `${OUT}/ours/queue.png` });
const r2 = await rects('G.flow.H.lobby.el'); const q = await rects('G.flow.H.lobby.q'); const lay2 = await checkLayout(p);
const qt = await G('G.flow.H.lobby.q.time.text.text + "|" + G.flow.H.lobby.q.est.text.text + "|" + G.flow.H.lobby.tip.text.text + "|" + G.flow.H.lobby.bigT.text.text');
writeFileSync(`${OUT}/logs/room_rects.json`, JSON.stringify({ room: r1, queue: { ...r2, ...Object.fromEntries(Object.entries(q).map(([k, v]) => ['q.' + k, v])) } }, null, 1));
writeFileSync(`${OUT}/logs/room_layout.json`, JSON.stringify({ stage_room: st1, stage_queue: st2, queue_text: qt, errors: S.errors, blocked: S.blocked, layout_room: lay1, layout_queue: lay2 }, null, 1));
console.log('stages', st1, st2, qt, 'errors', S.errors.length, 'blocked', S.blocked.length, 'layout pass', lay1.pass, lay2.pass);
if (S.errors.length) console.log(S.errors.slice(0, 5));
await S.b.close();
