// T-24 ② 走一遍流程录屏（逐帧截图 → ffmpeg）：登录 → 游客 → 大厅主页 → 点「开始」→ 选模式 → 返回 → 大厅主页 → 点「藏品」→ 返回大厅主页（返回用 backFromShop 回调，等同藏品页的返回键）。
// 用法：PORT=4291 OUT=<目录> npx tsx tools/lobby/rec_mode.ts   → <OUT>/flow_mode.mp4（1278×590，10fps 截帧按 30fps 播 ×1/1，H.264）
import { mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { lobbySession, sleep } from './lobby_lib';
const PORT = process.env.PORT ?? '4291', OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/lobby/02_mode';
const TMP = '/tmp/lobby_rec_mode'; rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true }); mkdirSync(OUT, { recursive: true });
const S = await lobbySession(`http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&capture=1&seed=1`);
const { p, G, step, tap, tapText, tapBtn, settle } = S; let n = 0;
const frame = async (k = 1) => { const buf = await p.screenshot({ scale: 'css' }); for (let i = 0; i < k; i++) { (await import('node:fs')).writeFileSync(`${TMP}/f${String(n++).padStart(5, '0')}.png`, buf); } };
const hold = async (sec: number) => { for (let i = 0; i < sec * 10; i++) { await step(3); await frame(3); } };
const tapMark = async (pt: [number, number] | null) => { if (!pt) return; await p.evaluate(([x, y]) => { const d = document.createElement('div'); d.id = '__tap'; d.style.cssText = `position:fixed;left:${x - 14}px;top:${y - 14}px;width:28px;height:28px;border-radius:50%;border:3px solid #ff3;z-index:99999;pointer-events:none`; document.body.appendChild(d); }, pt); await frame(9); await p.evaluate(() => document.getElementById('__tap')?.remove()); };
await G('G.ready'); await step(10); await settle(6); await hold(1.5);
let pt = await S.uiPt('F.button("游客")'); await tapMark(pt); await tapText('游客'); await settle(10); await hold(1.5);
pt = await S.uiPt('(() => { const B = G.flow.H.home.start; return { x: B.rect.x + B.rect.w / 2, y: B.rect.y + B.rect.h / 2 }; })()'); await tapMark(pt); await tapBtn('G.flow.H.home.start'); await settle(8); await hold(3);
console.log('stage mode?', await G('G.flow.stage'));
const backPt = 'G.ui.buttons.find(b => b._name === "返回" && b.obj.visible) ? (() => { const B = G.ui.buttons.find(b => b._name === "返回" && b.obj.visible); return { x: B.rect.x + B.rect.w / 2, y: B.rect.y + B.rect.h / 2 }; })() : null';
pt = await S.uiPt(backPt); await tapMark(pt); if (pt) await S.tap(...pt); await settle(8); await hold(1.5);
console.log('stage after back', await G('G.flow.stage'));
pt = await S.uiPt('(() => { const B = G.flow.H.home.start; return { x: B.rect.x + B.rect.w / 2, y: B.rect.y + B.rect.h / 2 }; })()'); await tapMark(pt); await tapBtn('G.flow.H.home.start'); await settle(8); await hold(1.5);
pt = await S.uiPt('(() => { const B = G.flow.H.mode.enter; return { x: B.rect.x + B.rect.w / 2, y: B.rect.y + B.rect.h / 2 }; })()'); await tapMark(pt); await tapBtn('G.flow.H.mode.enter'); await settle(10); await hold(3);
console.log('stage after enter', await G('G.flow.stage'));
await S.b.close();
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${TMP}/f%05d.png`, '-vf', 'scale=1278:590:flags=lanczos,format=yuv420p', '-c:v', 'libx264', '-crf', '20', '-preset', 'slow', `${OUT}/flow_mode.mp4`]);
console.log('frames', n, '→', `${OUT}/flow_mode.mp4`);
