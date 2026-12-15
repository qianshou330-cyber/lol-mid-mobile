// T-24 ② 选模式截图：登录 → 游客 → 大厅主页 → 开始 → 选模式（2796×1290）+ 元素外框 + 布局检查。
// 用法：PORT=4291 OUT=/workspace/share/aram3d/gaps/lobby/02_mode npx tsx tools/lobby/shot_mode.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { lobbySession } from './lobby_lib';
import { checkLayout } from '../shots/rift_flow_lib';
const PORT = process.env.PORT ?? '4291', OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/lobby/02_mode';
mkdirSync(`${OUT}/ours`, { recursive: true }); mkdirSync(`${OUT}/logs`, { recursive: true });
const S = await lobbySession(`http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&capture=1&seed=1`);
const { p, G, step, tapText, tapBtn, settle, rects } = S;
await G('G.ready'); await step(10);
await tapText('游客'); await step(10); await settle(6);
await tapBtn('G.flow.H.home.start'); await step(10); await settle(12);
const st = await G('G.flow.stage');
await p.screenshot({ path: `${OUT}/ours/mode.png` });
const r = await rects('G.flow.H.mode.el'); const lay = await checkLayout(p);
writeFileSync(`${OUT}/logs/mode_rects.json`, JSON.stringify(r, null, 1));
writeFileSync(`${OUT}/logs/mode_layout.json`, JSON.stringify({ stage: st, errors: S.errors, blocked: S.blocked, layout: lay }, null, 1));
console.log('stage', st, 'errors', S.errors.length, 'blocked', S.blocked.length, 'layout pass', lay.pass);
await S.b.close();
