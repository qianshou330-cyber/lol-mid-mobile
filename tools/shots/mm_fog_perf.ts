// 峡谷手机小地图迷雾耗时（rift_hud 第 8 轮）：直接调用峡谷手机小地图 draw（不依赖 HUD 的 rAF / 10fps 节流），交替 分块 / 整块
import { session, sleep } from './rift_flow_lib';
import cfg from '../../config/champions.json';
import os from 'node:os';
import fs from 'node:fs';
const CH = (cfg.champions as { id: string }[]).map(c => c.id);
const port = process.env.PORT ?? '4295';
const ROUNDS = Number(process.env.ROUNDS ?? 10), N = Number(process.env.N ?? 150);
const url = `http://127.0.0.1:${port}/game.html?touch=1&s3tc=0&map=map11&champ=${CH[0]}&blue=${CH.slice(0, 5).join(',')}&red=${CH.slice(5, 10).join(',')}&seed=1&sum=default&capture&frontpr=3&mmperf=1`;
const t0 = Date.now();
const S = await session('i16l', url);
try {
  for (let i = 0; i < 4000; i++) { const ph = await S.G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
  await S.G(`(() => { for (let i = 0; i < ${75 * 30}; i++) G.step(1 / 30); return 0; })()`);
  const load0 = os.loadavg();
  const res = await S.G(`(async () => {
    const WRmod = await import((performance.getEntriesByType('resource').map(e => e.name).find(n => n.includes('riftMinimapWR')) || '/src/ui/touch/riftMinimapWR.ts'));
    const mob = window.__touch.mobile; const v = mob.rmv; const h = mob.h; const M = h.minimap; const W = h.world(); const P = h.player();
    const g = mob.mmC.getContext('2d', { willReadFrequently: true }); const size = mob.mmC.width; const u = size / Math.max(1, mob.mm.clientWidth);
    const perf = window.__mmPerf;
    for (let i = 0; i < 200 && !(v.wr && v.wr.warp); i++) { v.draw(g, M, W, P, size, u, h.screenOf); await new Promise(r => setTimeout(r, 50)); }
    const agg = (pc) => {  // 一次连续画 ${N} 次，总耗时 / 次数 → 每次耗时（绕开 performance.now 0.1 ms 量化）
      WRmod.setFogPieces(pc); const hook = window.__mmPerf; hook.fog.length = 0; hook.frame.length = 0;
      const t = performance.now();
      for (let i = 0; i < ${N}; i++) v.draw(g, M, W, P, size, u, h.screenOf);
      g.getImageData(0, 0, size, size);  // 读回整张，逼光栅真正做完
      const total = performance.now() - t;
      const sum = a => a.reduce((x, y) => x + y, 0);
      return { total: total / ${N}, frame: sum(hook.frame) / Math.max(1, hook.frame.length), fog: sum(hook.fog) / Math.max(1, hook.fog.length), n: hook.fog.length };
    };
    const snap = (pc) => { WRmod.setFogPieces(pc); v.draw(g, M, W, P, size, u, h.screenOf); return mob.mmC.toDataURL(); };
    const img = { pieces: snap(true), block: snap(false) };
    const modinfo = { sameFlagProbe: WRmod.fogPieces(), url: performance.getEntriesByType('resource').map(e => e.name).filter(n => n.includes('riftMinimapWR')) };
    for (const pc of [true, false, false, true]) agg(pc); // 预热 JIT
    const rounds = []; const tb = performance.now();
    for (let r = 0; r < ${ROUNDS}; r++) {
      const order = r % 2 ? [false, true] : [true, false]; const out = {};
      for (const pc of order) out[pc ? 'pieces' : 'block'] = agg(pc);
      rounds.push(out);
    }
    WRmod.setFogPieces(null);
    return { wr: !!v.wr, warp: !!(v.wr && v.wr.warp), size, u, time: W.time, rounds, benchMs: performance.now() - tb, img, modinfo };
  })()`);
  const load1 = os.loadavg();
  for (const k of ['pieces', 'block']) fs.writeFileSync(`/tmp/fog_${k}.png`, Buffer.from(res.img[k].split(',')[1], 'base64'));
  delete res.img; console.log('modinfo', JSON.stringify(res.modinfo));
  fs.writeFileSync('/tmp/fogperf.json', JSON.stringify({ load0, load1, cpus: os.cpus().length, totalMs: Date.now() - t0, ...res }));
  console.log(JSON.stringify({ load0, load1, wr: res.wr, warp: res.warp, size: res.size, u: res.u, time: res.time, benchMs: res.benchMs, rounds: res.rounds }));
} finally { await S.e.b.close(); }
