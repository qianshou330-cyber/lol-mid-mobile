// T-24 ⑥ 峡谷登录页改前 / 改后截图（iPhone 16 横屏 852×393 + ?frontpr=3）。
// 用法：PORT=4291 OUT=/workspace/share/aram3d/gaps/lobby/06_login TAG=before|after npx tsx tools/lobby/shot_login.ts
// 同时存 2796×1290（和真机图同尺寸）和 852×393（CSS 逻辑像素，按任务口径）。大乱斗登录页只在 after 时再截一张作对照。
import { mkdirSync } from 'node:fs';
import { lobbySession } from './lobby_lib';
const PORT = process.env.PORT ?? '4291', OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/lobby/06_login', TAG = process.env.TAG ?? 'after';
mkdirSync(`${OUT}/ours`, { recursive: true }); mkdirSync(`${OUT}/logs`, { recursive: true });
async function shot(map: string, name: string) {
  const S = await lobbySession(`http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=${map}&capture=1&seed=1`);
  const { p, G, step, settle } = S;
  await G('G.ready'); await step(10); await settle(10);
  const st = await G('G.flow.stage');
  const title = await G(`(() => { const out = []; G.ui.scene.traverse(o => { const t = o?.text; if (typeof t === 'string' && t.trim()) out.push(t); }); return [...new Set(out)]; })()`);
  await p.screenshot({ path: `${OUT}/ours/${name}_2796.png` });
  await p.screenshot({ path: `${OUT}/ours/${name}_852.png`, scale: 'css' });
  const info = { map, stage: st, texts: title, errors: S.errors, blocked: S.blocked };
  await S.b.close();
  return info;
}
const rift = await shot('map11', TAG === 'before' ? 'rift_before' : 'rift_after');
const aram = TAG === 'after' ? await shot('map12', 'aram_after') : null;
console.log(JSON.stringify({ rift, aram }, null, 1));
