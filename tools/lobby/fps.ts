// T-24 帧率对比（headless Chrome + SwiftShader，**非真机**）：前端页面（主页 / 选模式 / 派对房间）和进局后各测 SEC 秒的 rAF 帧间隔。
// FRONTPR=3（默认，固定像素比 3，= 自适应前）| auto（帧率自适应）：前端页面 URL 带 frontpr=…；auto 时每页先等自适应稳定（连续 5 秒没有新降档，最多 40 秒）再测，并记录降档事件 / 最终档位。
// 用法：FRONTPR=auto PORT=4291 TAG=before|after ROUNDS=2 SEC=12 OUT=<目录> npx tsx tools/lobby/fps.ts   → <OUT>/fps_<TAG>.json
// 指标：平均帧率 = 帧数 / 总时长；1% low = 1000 / 最慢 1%（至少 1 帧）帧间隔的平均值。同时记录画布像素比（canvas.width / clientWidth）。
import { mkdirSync, writeFileSync } from 'node:fs';
import { lobbySession, sleep } from './lobby_lib';
const PORT = process.env.PORT ?? '4291', TAG = process.env.TAG ?? 'before', ROUNDS = +(process.env.ROUNDS ?? 2), SEC = +(process.env.SEC ?? 12);
const FRONTPR = process.env.FRONTPR ?? '3';
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/lobby/logs'; mkdirSync(OUT, { recursive: true });
const stats = (dts: number[]) => { const s = [...dts].sort((a, b) => b - a); const n = Math.max(1, Math.floor(s.length * 0.01)); const worst = s.slice(0, n).reduce((a, b) => a + b, 0) / n; const tot = dts.reduce((a, b) => a + b, 0); return { frames: dts.length, avg_fps: +(dts.length * 1000 / tot).toFixed(2), low1_fps: +(1000 / worst).toFixed(2), worst_ms: +s[0].toFixed(1) }; };
const measure = (p: any) => p.evaluate((sec: number) => new Promise<number[]>(res => { const t: number[] = []; const end = performance.now() + sec * 1000; const f = (now: number) => { t.push(now); if (now < end) requestAnimationFrame(f); else res(t.slice(1).map((v, i) => v - t[i])); }; requestAnimationFrame(f); }), SEC) as Promise<number[]>;
const ratio = (p: any) => p.evaluate(() => { const c = document.querySelector('canvas')!; return +(c.width / c.clientWidth).toFixed(3); }) as Promise<number>;
const out: any = { tag: TAG, sec: SEC, rounds: [], note: 'headless Chrome + SwiftShader（CPU 软渲染），非真机' };
for (let r = 0; r < ROUNDS; r++) {
  const rd: any = { round: r + 1 };
  { // 前端页面：主页 → 选模式 → 派对房间
    const S = await lobbySession(`http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&seed=1&frontpr=${FRONTPR}${process.env.Q ? "&quality=" + process.env.Q : ""}`); const { p, G, tapText, tapBtn, settle } = S;
    const adapt = async () => { if (FRONTPR !== 'auto') return; let n = -1, since = Date.now(); const t0 = Date.now(); while (Date.now() - t0 < 40000) { const k = await G('G.frontPR.events.length'); if (k !== n) { n = k; since = Date.now(); } if (Date.now() - since > 5000) break; await sleep(500); } };
    await G('G.ready'); await sleep(1500); await tapText('游客'); await sleep(2500); await settle(4); await adapt();
    for (const [name, go] of [['home', async () => {}], ['mode', async () => { await tapBtn('G.flow.H.home.start'); }], ['party', async () => { await tapBtn('G.flow.H.mode.enter'); }]] as const) {
      await go(); await sleep(2500); await settle(4); await adapt(); const stg = await G('G.flow.stage'); const pr = await ratio(p); const d = await measure(p); rd[name] = { stage: stg, pixel_ratio: pr, ...stats(d) }; if (FRONTPR === 'auto') { const fp = await G('G.frontPR'); rd[name].final_ratio = fp.ratio; rd[name].events = fp.events; rd[name].front_t = +fp.t.toFixed(1); }
    }
    await S.b.close();
  }
  { // 进局后（峡谷 map11，直接开局）
    const S = await lobbySession(`http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=Ezreal&seed=1&fog=0${process.env.Q ? "&quality=" + process.env.Q : ""}`); const { p, G } = S;
    for (let i = 0; i < 600 && (await G('G.state.phase')) !== 'game'; i++) await sleep(200);
    await sleep(4000); const pr = await ratio(p); const d = await measure(p); rd.ingame = { phase: await G('G.state.phase'), pixel_ratio: pr, ...stats(d) };
    await S.b.close();
  }
  out.rounds.push(rd); console.log(JSON.stringify(rd));
}
writeFileSync(`${OUT}/fps_${TAG}.json`, JSON.stringify(out, null, 1));
