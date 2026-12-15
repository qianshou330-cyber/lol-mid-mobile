// 峡谷手机小地图 HUD 截图（gap/rift_hud）：iPhone 16 横屏 852×393，进局后截整屏。
// 用法：PORT=4295 TAG=before FRONTPR=3 npx tsx tools/shots/rift_hud_shot.ts
import { writeFileSync, mkdirSync } from 'node:fs';
import { session, sleep } from './rift_flow_lib';
import cfg from '../../config/champions.json';

const PORT = process.env.PORT ?? '4295';
const TAG = process.env.TAG ?? 'shot';
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/rift_hud';
const FRONTPR = process.env.FRONTPR ?? '3';
const EPIC = process.env.EPIC === '1';
mkdirSync(`${OUT}/shots`, { recursive: true });
mkdirSync(`${OUT}/logs`, { recursive: true });

const CH = (cfg.champions as { id: string }[]).map(c => c.id);
const prQ = FRONTPR ? `&frontpr=${FRONTPR}` : '';
const url = `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=${CH[0]}&blue=${CH.slice(0, 5).join(',')}&red=${CH.slice(5, 10).join(',')}&seed=1&sum=default&capture${prQ}`;

const S = await session('i16l', url);
for (let i = 0; i < 4000; i++) { const ph = await S.G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 16; i++) { await S.G('(G.step(0), G.ui.idle?.())'); await sleep(250); }

const FF = Number(process.env.FF ?? 0);
if (FF > 0) { await S.G(`(() => { for (let i = 0; i < ${Math.round(FF * 30)}; i++) G.step(1 / 30); return 0; })()`); for (let i = 0; i < 16; i++) { await S.G('(G.step(0), G.ui.idle?.())'); await sleep(250); } }
const meta = await S.G(`(() => {
  const G = window.__game;
  const mm = document.querySelector('#tc-root .mh-mm');
  const cv = mm && mm.querySelector('canvas');
  const r = mm ? mm.getBoundingClientRect() : null;
  const W = G.world;
  const camps = (W.jungle && W.jungle.camps ? W.jungle.camps : []).map((c) => ({
    id: c.def.id, kind: c.def.kind, up: !!c.up, gone: !!c.gone,
    nextAt: c.nextAt, left: c.nextAt == null ? null : Math.ceil(c.nextAt - W.time),
  }));
  return {
    time: W.time, phase: G.state.phase,
    pixelRatio: G.pixelRatio, frontPR: G.frontPR, tierPixelRatio: G.tierPixelRatio,
    dpr: window.devicePixelRatio,
    mm: r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null,
    mmC: cv ? { w: cv.width, h: cv.height } : null,
    vw: [window.innerWidth, window.innerHeight],
    camps,
  };
})()`);

const fullPath = `${OUT}/shots/${TAG}_full.png`;
await S.p.screenshot({ path: fullPath, timeout: 180000 });

let epicPath: string | null = null;
if (EPIC) {
  await S.G(`(() => {
    const G = window.__game; const W = G.world;
    const d = (W.jungle && W.jungle.camps || []).find((c) => c.def.kind === 'dragon');
    if (d) { d.up = false; d.gone = false; d.nextAt = W.time + 90; }
  })()`);
  for (let i = 0; i < 8; i++) { await S.G('(G.step(0), G.ui.idle?.())'); await sleep(200); }
  epicPath = `${OUT}/shots/${TAG}_epic.png`;
  await S.p.screenshot({ path: epicPath, timeout: 180000 });
}

const info = {
  tag: TAG, port: PORT, url, frontpr_param: FRONTPR || null,
  full: fullPath, epic: epicPath, meta,
  at: new Date().toISOString(),
};
writeFileSync(`${OUT}/logs/${TAG}_meta.json`, JSON.stringify(info, null, 2));
console.log(JSON.stringify({ tag: TAG, time: meta.time, mm: meta.mm, mmC: meta.mmC, pixelRatio: meta.pixelRatio, frontPR: meta.frontPR, dpr: meta.dpr, camps: (meta.camps as any[]).filter(c => c.left != null && c.left > 0 && c.left <= 120 && !c.up), allCampsLeft: (meta.camps as any[]).map(c => [c.id, c.kind, c.up, c.left]) }, null, 2));
await S.e.b.close();
