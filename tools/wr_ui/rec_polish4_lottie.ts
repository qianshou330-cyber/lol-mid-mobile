// gap/wr_ui polish4：Lottie 实机录屏（852×393@2x 实时连拍 JPEG，记时间戳，ffmpeg 按真实间隔合成 30fps）
//   A 段（capture 对局）：G.wrEnd → 胜利 → 继续 →「你获得了」物品揭晓星环 Lottie
//   B 段（前台）：游客 → 任务页（示意注入：积分 100、目标锁定教程已完成）→ 点「领取」打钩星爆 → 120 宝箱可领抖动 + 光环 → 点宝箱开箱光爆
// 用法：PORT=4303 OUT=/workspace/share/aram3d/gaps/wr_ui/polish4/rec npx tsx tools/wr_ui/rec_polish4_lottie.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { phone, sleep } from '../rift_only/lib';
const PORT = process.env.PORT ?? '4303', OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/wr_ui/polish4/rec';
mkdirSync(OUT, { recursive: true }); const log: [string, number][] = []; let seq = 0;
// 手动时钟：每张图之间 Lottie 推进 1/30 s（window.__wrLottieManual），输出就是严格 30fps
const rec = async (p: any, sec: number, tag: string, G?: any) => { const n = Math.round(sec * 30); for (let i = 0; i < n; i++) { const f = `${OUT}/f${String(seq++).padStart(4, '0')}.jpg`; if (G) await G('(window.__wrLottieStep?.(1/30), 0)'); await p.screenshot({ path: f, type: 'jpeg', quality: 85 }); log.push([f, Date.now()]); } console.log('rec', tag, seq); };
const res: any = {};
{ // A
  const S = await phone(`http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=Jinx&blue=Jinx,Garen,Ahri,LeeSin,Thresh&red=Darius,Zed,Lux,Ashe,Amumu&seed=1&sum=default&capture`);
  const { G, p } = S; await G('(window.__wrLottieManual = 1, 0)');
  for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(50); }
  await G('G.ff(60)'); for (let i = 0; i < 10; i++) await G('(G.step(1/30), 0)');
  await G(`G.wrEnd({ xpGained: 152, beGained: 125, oeGained: 30, newLevel: 6, lines: [] })`); for (let i = 0; i < 8; i++) { await G('(G.step(1/30), 0)'); await sleep(100); }
  await G(`(() => { for (const id of ['tc-root', 'ra-ban']) { const e = document.getElementById(id); if (e) e.style.visibility = 'hidden'; } })()`);
  await sleep(2500); await G('import("/src/vendor/lottie_light.min.js")').catch(() => 0); await G('G.ui.idle(20000)');
  // 预热 lottie 包后点「继续」，立刻开录
  await S.tap(426, 281); await sleep(400); const tA = Date.now(); for (let i = 0; i < 3; i++) await G('(G.step(0), 0)');
  await rec(p, 1.9, 'A', G); res.lottieA = await G('document.querySelectorAll(".wr-lottie").length'); res.errA = S.errors; await S.b.close(); log.push(['--', tA]);
}
{ // B
  const S = await phone(`http://127.0.0.1:${PORT}/game.html?s3tc=0&frontpr=2&touch=1&seed=1`);
  const { p, G, tapText, waitFor, idle } = S;
  const tapN = async (n: string) => { const pt = await G(`(() => { const vis = o => { for (; o; o = o.parent) if (!o.visible) return false; return true; }; const b = [...G.ui.buttons].reverse().find(b => b._name === ${JSON.stringify(n)} && vis(b.obj)); return b ? G.ui.uiToClient(b.rect.x + b.rect.w / 2, b.rect.y + b.rect.h / 2) : null; })()`); if (!pt) throw new Error('找不到 ' + n); await S.tap(pt[0], pt[1]); return pt; };
  await G('(window.__wrLottieManual = 1, 0)'); await G('G.ready'); await idle(); await tapText('游客'); await waitFor("G.flow.stage === 'home'", 120000); await idle();
  await G('(G.flow.wrMisPts = 100, (G.flow.wrTutDone ??= new Set([0, 1])).add(2), 0)'); await G('import("/src/vendor/lottie_light.min.js")').catch(() => 0);
  await tapN('任务'); await waitFor("G.flow.stage === 'missions'"); await idle(); await sleep(900);
  await rec(p, 0.2, 'B0', G); await tapN('领取2'); await sleep(250); await rec(p, 1.6, 'B1', G); res.pts = await G('G.flow.wrMisPts');
  await tapN('宝箱120'); await sleep(250); await rec(p, 1.9, 'B2', G); res.opened = await G('[...G.flow.wrChestOpen]');
  res.errB = S.errors; res.nf = [...new Set(S.notFound)]; await S.b.close();
}
writeFileSync(`${OUT}/log.json`, JSON.stringify({ log, res })); console.log(JSON.stringify(res));
