// T-24 ① 大厅主页截图：登录 → 游客 → 大厅主页（2796×1290）+ 元素外框（logs/home_rects.json）+ 布局检查。
// 用法：PORT=4291 OUT=/workspace/share/aram3d/gaps/lobby/01_home npx tsx tools/lobby/shot_home.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { lobbySession } from './lobby_lib';
import { checkLayout } from '../shots/rift_flow_lib';
const PORT = process.env.PORT ?? '4291', OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/lobby/01_home';
mkdirSync(`${OUT}/ours`, { recursive: true }); mkdirSync(`${OUT}/logs`, { recursive: true });
const S = await lobbySession(`http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&capture=1&seed=1`);
const { p, G, step, tapText, settle, rects } = S;
await G('G.ready'); await step(10);
await tapText('游客'); await step(10); await settle(12);
const st = await G('G.flow.stage');
await p.screenshot({ path: `${OUT}/ours/home.png` });
const r = await rects('G.flow.H.home.el'); const lay = await checkLayout(p);
writeFileSync(`${OUT}/logs/home_rects.json`, JSON.stringify(r, null, 1));
writeFileSync(`${OUT}/logs/home_layout.json`, JSON.stringify({ stage: st, errors: S.errors, blocked: S.blocked, layout: lay }, null, 1));
console.log('stage', st, 'errors', S.errors.length, 'blocked', S.blocked.length, 'layout pass', lay.pass);
await S.b.close();
