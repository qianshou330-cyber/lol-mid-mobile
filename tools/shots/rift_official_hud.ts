// T-32 官方素材（只峡谷）：局内 HUD 截图 + 关键元素的计算样式，用来出「替换前后」对比、并核对大乱斗样式没变。
// 用法：PORT=4269 TAG=after MAP=map11|map12 [OUT=<目录>] npx tsx tools/shots/rift_official_hud.ts
// 输出：<OUT>/shots/official_assets/<TAG>_<MAP>_hud.png（852×393 CSS 像素，DPR 3 截图）、<TAG>_<MAP>_shop.png（商店面板开着）、<OUT>/logs/official_<TAG>_<MAP>.json（元素矩形 + 样式）
import { mkdirSync, writeFileSync } from 'node:fs';
import cfg from '../../config/champions.json';
import { session, sleep } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4269', TAG = process.env.TAG ?? 'after', MAP = process.env.MAP ?? 'map11';
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/rift_online/ui_flow_clone/impl';
const D = `${OUT}/shots/official_assets`; mkdirSync(D, { recursive: true }); mkdirSync(`${OUT}/logs`, { recursive: true });
const CH = (cfg.champions as { id: string }[]).map(c => c.id);
const blue = MAP === 'map11' ? ['Ashe', 'Darius', 'Annie', 'Ezreal', 'Malphite'] : CH.slice(0, 5);
const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=${MAP}&champ=Annie&blue=${blue.join(',')}&red=${CH.slice(5, 10).join(',')}&seed=1&capture`);
const { e, p, G, step } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 12; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
await G('G.ff(6)'); await step(6); await sleep(800);
const STY = String.raw`(() => { const q = s => document.querySelector(s); const out = { root: q('#tc-root')?.className };
  for (const s of ['.mh-mm', '.mh-coin', '.mh-gear', '.mh-gear svg', '.mh-score .sc i', '.mh-score .sc b.b', '.mh-score .sc b.r', '.mh-gold .v', '#mh-shop .coin']) { const el = q(s); if (!el) { out[s] = null; continue; } const c = getComputedStyle(el), b = getComputedStyle(el, '::before'), r = el.getBoundingClientRect();
    out[s] = { rect: [r.left, r.top, r.width, r.height].map(v => +v.toFixed(1)), bg: c.backgroundImage.slice(0, 160), bgSize: c.backgroundSize, bgPos: c.backgroundPosition, font: c.fontFamily, display: c.display, before: b.content }; }
  return out; })()`;
const res: any = { port: PORT, tag: TAG, map: MAP };
await p.screenshot({ timeout: 180000, path: `${D}/${TAG}_${MAP}_hud.png` }); res.hud = await p.evaluate(STY);
const shop = await p.evaluate(`(() => { const e = document.querySelector('.tc-shop'); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`) as number[] | null;
if (shop) { await S.tap(shop[0], shop[1]); await step(4); await sleep(600); await p.screenshot({ timeout: 180000, path: `${D}/${TAG}_${MAP}_shop.png` }); res.shop = await p.evaluate(STY); }
res.errors = e.errors; writeFileSync(`${OUT}/logs/official_${TAG}_${MAP}.json`, JSON.stringify(res, null, 1)); console.log(JSON.stringify(res.hud).slice(0, 1500)); await e.b.close();
