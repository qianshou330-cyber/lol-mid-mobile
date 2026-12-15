// gap/rift_only ② 加载过程录像（≤10 秒）：登录页就绪后节流（40KB/s、400ms）→ 点「游客」进大厅主页（骨架+扫光）→ 3.5 秒后放开网速（贴图陆续出现）→ 再节流进商城（骨架）→ 放开。
// 本机没有 playwright 自带的 ffmpeg（不下载）→ 用 CDP Page.startScreencast 收 jpeg 帧（带时间戳），系统 ffmpeg 按时间戳拼成 mp4（可变帧率 → 30fps）。
// 用法：PORT=4299 OUT=/workspace/share/aram3d/gaps/rift_only npx tsx tools/rift_only/rec_skeleton.ts
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { phone, sleep } from './lib';
const PORT = process.env.PORT ?? '4299', OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/rift_only', TMP = '/tmp/rift_only_vid';
rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
const S = await phone(`http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&frontpr=2&seed=1`, {});
const { G, tapText, waitFor, idle, throttle, cdp } = S;
await G('G.ready'); await idle(); await sleep(500);
const frames: { f: string; t: number }[] = []; let n = 0;
cdp.on('Page.screencastFrame', (e: any) => { const f = `${TMP}/f${String(n++).padStart(5, '0')}.jpg`; writeFileSync(f, Buffer.from(e.data, 'base64')); frames.push({ f, t: e.metadata.timestamp }); void cdp.send('Page.screencastFrameAck', { sessionId: e.sessionId }); });
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 85, maxWidth: 1704, maxHeight: 786, everyNthFrame: 1 }); const start = 0;
await throttle(true, 40, 400); await tapText('游客'); await waitFor("G.flow.stage === 'home'"); await sleep(3500);
await throttle(false); await sleep(2000);
await throttle(true, 40, 400); await G('G.flow.openStore()'); await sleep(2500);
await throttle(false); await sleep(1500);
await cdp.send('Page.stopScreencast'); await S.b.close();
const t0 = frames[0].t, list = frames.map((x, i) => `file '${x.f}'\nduration ${Math.max(0.01, ((frames[i + 1]?.t ?? x.t + 0.1) - x.t)).toFixed(3)}`).join('\n') + `\nfile '${frames[frames.length - 1].f}'\n`;
writeFileSync(`${TMP}/list.txt`, list); const span = frames[frames.length - 1].t - t0;
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', `${TMP}/list.txt`, '-t', '10', '-vf', 'fps=30,scale=1704:786:flags=lanczos,format=yuv420p', '-c:v', 'libx264', '-crf', '26', '-preset', 'slow', '-an', `${OUT}/skeleton_loading.mp4`]);
console.log('frames', frames.length, 'span', span.toFixed(2), '→', `${OUT}/skeleton_loading.mp4`);
