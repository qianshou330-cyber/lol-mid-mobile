// T-24 ④⑤ 完整流程录屏（逐帧截图 → ffmpeg）：游客 → 主页 → 选模式 → 房间 → 点位置图标 → 位置弹窗（互换主/次 → 勾「任何位置」再取消 → 保存）→ 开始匹配 → 匹配中 → 接受弹窗 → 接受 → 选英雄页；
// 第二段：同样走到接受弹窗 → 点「拒绝」→ 回房间（提示「你拒绝了对局」）。两段用 ffmpeg 接成一个 mp4（两段之间不插黑场，片头字卡写明段名）。
// 用法：PORT=4291 OUT=<目录> npx tsx tools/lobby/rec_flow.ts   → <OUT>/flow_role_accept.mp4（1278×590，30fps，H.264）
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { lobbySession } from './lobby_lib';
const PORT = process.env.PORT ?? '4291', OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/lobby/04_role';
const TMP = '/tmp/lobby_rec_flow'; rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true }); mkdirSync(OUT, { recursive: true });
let n = 0; const log: string[] = [];
async function run(kind: 'accept' | 'decline') {
  const S = await lobbySession(`http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&capture=1&seed=1`);
  const { p, G, step, tapText, tapBtn, settle } = S;
  const frame = async (k = 1) => { const buf = await p.screenshot({ scale: 'css', timeout: 120000 }); for (let i = 0; i < k; i++) writeFileSync(`${TMP}/f${String(n++).padStart(5, '0')}.png`, buf); };
  const hold = async (sec: number) => { for (let i = 0; i < sec * 10; i++) { await step(3); await frame(3); } };
  const tapMark = async (pt: [number, number] | null) => { if (!pt) return; await p.evaluate(([x, y]) => { const d = document.createElement('div'); d.id = '__tap'; d.style.cssText = `position:fixed;left:${x - 14}px;top:${y - 14}px;width:28px;height:28px;border-radius:50%;border:3px solid #ff3;z-index:99999;pointer-events:none`; document.body.appendChild(d); }, pt); await frame(9); await p.evaluate(() => document.getElementById('__tap')?.remove()); };
  const bp = (path: string) => `(() => { const B = ${path}; return { x: B.rect.x + B.rect.w / 2, y: B.rect.y + B.rect.h / 2 }; })()`;
  const press = async (path: string, wait = 4) => { const pt = await S.uiPt(bp(path)); await tapMark(pt); await tapBtn(path); await settle(wait); };
  const holdUntil = async (cond: string, maxSec: number) => { for (let i = 0; i < maxSec * 10; i++) { if (await G(cond)) return true; await step(3); await frame(3); } return false; };
  await G('G.ready'); await step(10); await settle(6);
  await tapText('游客'); await settle(10);
  await tapBtn('G.flow.H.home.start'); await settle(8);
  await tapBtn('G.flow.H.mode.enter'); await settle(14); await hold(1.2);
  await G('(G.flow.pos = [null, null], G.flow.H.lobby.paintPos2(), 0)'); await step(6);
  if (kind === 'accept') {
    await press('G.flow.H.lobby.posHit', 8); await hold(1.5);                                  // 位置弹窗（默认 上路 / 中路 预填）
    await press('G.flow.H.lobby.pm.cards[1].hit', 4); await hold(1.2);                          // 点次要卡 = 与主要互换
    await press('G.flow.H.lobby.pm.cards[3].hit', 4); await hold(1.2);                          // 点第 4 张填补卡 = 设为次要
    await press('G.flow.H.lobby.pm.checkHit', 4); await hold(1.0);                              // 勾「任何位置」→ 卡片变灰
    await press('G.flow.H.lobby.pm.checkHit', 4); await hold(0.6);                              // 再点取消
    await press('G.flow.H.lobby.pm.saveHit', 8); await hold(1.5);                               // 保存 → 回房间，旗底显示所选位置
  } else { await G('(G.flow.pos = ["fill", null], G.flow.H.lobby.paintPos2(), 0)'); await step(6); await hold(0.5); }  // 第二段：直接用「填补」位置开始匹配
  await press('G.flow.H.lobby.big'); await hold(2.0);                                            // 开始匹配 → 匹配中
  log.push(kind + ' stage queue ' + await G('G.flow.stage'));
  const ok = await holdUntil("G.flow.stage === 'ready'", 40); log.push(kind + ' ready ' + ok);   // 等排到 → 接受弹窗（环按 12 秒倒数）
  await hold(2.0);
  if (kind === 'accept') {
    await press('G.flow.H.lobby.rc.accept', 4); await hold(1.5);                                 // 接受 → 键变「已接受」，电脑陆续接受
    const to = await holdUntil("G.flow.stage !== 'ready'", 20); log.push('accept → stage ' + await G('G.flow.stage') + ' ' + to); await hold(2.0);
  } else {
    await press('G.flow.H.lobby.rc.decline', 4); await hold(3.0);                                // 拒绝 → 回房间
    log.push('decline → stage ' + await G('G.flow.stage') + ' tip ' + await G('G.flow.H.lobby.tip?.text?.text ?? ""'));
  }
  log.push(kind + ' errors ' + S.errors.length + ' blocked ' + S.blocked.length);
  await S.b.close();
}
await run('accept'); await run('decline');
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${TMP}/f%05d.png`, '-vf', 'scale=1278:590:flags=lanczos,format=yuv420p', '-c:v', 'libx264', '-crf', '22', '-preset', 'slow', `${OUT}/flow_role_accept.mp4`]);
console.log(log.join('\n')); console.log('frames', n, '→', `${OUT}/flow_role_accept.mp4`);
