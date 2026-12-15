// T-24 ④ 位置偏好弹窗截图：登录 → 游客 → 主页 → 选模式 → 房间（没设位置）→ 点旗底位置图标 → 弹窗（ours/role.png，默认 上路 / 中路 预填，和 ref_07 一致）
// 另存 ours/role_swap.png（点次要卡 = 互换）、role_fill.png（点第 4 张填补卡 = 设为次要）、role_any.png（勾「任何位置」）、room_after.png（保存后回房间，旗底显示所选位置），原图没有这几个状态，不进偏差表。
// 用法：PORT=4291 OUT=/workspace/share/aram3d/gaps/lobby/04_role npx tsx tools/lobby/shot_role.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { lobbySession } from './lobby_lib';
import { checkLayout } from '../shots/rift_flow_lib';
const PORT = process.env.PORT ?? '4291', OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/lobby/04_role';
mkdirSync(`${OUT}/ours`, { recursive: true }); mkdirSync(`${OUT}/logs`, { recursive: true });
const S = await lobbySession(`http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&capture=1&seed=1`);
const { p, G, step, tapText, tapBtn, settle, rects } = S;
await G('G.ready'); await step(10);
await tapText('游客'); await step(10); await settle(6);
await tapBtn('G.flow.H.home.start'); await step(10); await settle(10);
await tapBtn('G.flow.H.mode.enter'); await step(10); await settle(14);
await G('(G.flow.pos = [null, null], G.flow.H.lobby.paintPos2(), 0)'); await step(6);
await tapBtn('G.flow.H.lobby.posHit'); await step(10); await settle(10);
const open = await G('G.flow.H.lobby.pm.open');
await p.screenshot({ path: `${OUT}/ours/role.png` });
const r1 = await rects('G.flow.H.lobby.pm.el'); const lay = await checkLayout(p);
const draft0 = await G('JSON.stringify(G.flow.H.lobby.pm.draft)');
await tapBtn('G.flow.H.lobby.pm.cards[1].hit'); await step(6); await settle(6); const draft1 = await G('JSON.stringify(G.flow.H.lobby.pm.draft)'); await p.screenshot({ path: `${OUT}/ours/role_swap.png` });
await tapBtn('G.flow.H.lobby.pm.cards[3].hit'); await step(6); await settle(6); const draft2 = await G('JSON.stringify(G.flow.H.lobby.pm.draft)'); await p.screenshot({ path: `${OUT}/ours/role_fill.png` });
await tapBtn('G.flow.H.lobby.pm.checkHit'); await step(6); await settle(6); const any1 = await G('G.flow.H.lobby.pm.any'); await p.screenshot({ path: `${OUT}/ours/role_any.png` });
await tapBtn('G.flow.H.lobby.pm.checkHit'); await step(4);
await tapBtn('G.flow.H.lobby.pm.saveHit'); await step(8); await settle(8);
const pos = await G('JSON.stringify(G.flow.pos)'); const open2 = await G('G.flow.H.lobby.pm.open'); await p.screenshot({ path: `${OUT}/ours/room_after.png` });
writeFileSync(`${OUT}/logs/role_rects.json`, JSON.stringify(r1, null, 1));
writeFileSync(`${OUT}/logs/role_layout.json`, JSON.stringify({ open, draft0, draft1, draft2, any1, pos_after_save: pos, open_after_save: open2, errors: S.errors, blocked: S.blocked, layout: lay }, null, 1));
console.log({ open, draft0, draft1, draft2, any1, pos, open2 }, 'errors', S.errors.length, 'blocked', S.blocked.length, 'layout pass', lay.pass);
if (S.errors.length) console.log(S.errors.slice(0, 5));
await S.b.close();
