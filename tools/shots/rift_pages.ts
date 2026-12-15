// T-33 新页面截图（只峡谷）：计分板 / 结算对局总结，iPhone 16 横屏 852×393。
// 用法：PORT=4269 TAG=after [FF=600] [MAP=map11] [ONLY=sb] [OUT=<目录>] npx tsx tools/shots/rift_pages.ts
// 输出：<OUT>/shots/<TAG>_<MAP>_scoreboard.png、<TAG>_<MAP>_end.png（DPR 3）、<OUT>/logs/pages_<TAG>_<MAP>.json（布局检查：命中区 ≥ 44 / 安全区 / 字号 ≥ 12）
import { mkdirSync, writeFileSync } from 'node:fs';
import cfg from '../../config/champions.json';
import { session, sleep, checkLayout } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4269', TAG = process.env.TAG ?? 'after', MAP = process.env.MAP ?? 'map11', FF = +(process.env.FF ?? 600);
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/rift_online/ui_pages';
const D = `${OUT}/shots`; mkdirSync(D, { recursive: true }); mkdirSync(`${OUT}/logs`, { recursive: true });
const CH = (cfg.champions as { id: string }[]).map(c => c.id);
const blue = MAP === 'map11' ? ['Ashe', 'Darius', 'Annie', 'Ezreal', 'Malphite'] : CH.slice(0, 5);
const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=${MAP}&champ=Annie&blue=${blue.join(',')}&red=${CH.slice(5, 10).join(',')}&seed=1&sum=default&capture`);
const { e, p, G, step } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 12; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
const t0 = Date.now(); for (let t = 0; t < FF; t += 60) await G('G.ff(60)'); console.log('ff', FF, 's in', Date.now() - t0, 'ms');
await step(6); await sleep(800);
const res: any = { port: PORT, tag: TAG, map: MAP, ff: FF };
await G('G.scoreboard(true)'); await step(4); await sleep(1200);
await p.screenshot({ timeout: 180000, path: `${D}/${TAG}_${MAP}_scoreboard.png` }); res.scoreboard = await checkLayout(p);
await G('G.scoreboard(false)'); await step(2);
if (process.env.ONLY === 'sb') { res.errors = e.errors; writeFileSync(`${OUT}/logs/pages_${TAG}_${MAP}_sb.json`, JSON.stringify(res, null, 1)); console.log(JSON.stringify({ sb: res.scoreboard.pass, errors: e.errors.slice(0, 5) })); await e.b.close(); process.exit(0); }
await G(`G.destroy('nexus', ${process.env.LOSE ? 100 : 200})`); // LOSE=1：拆自己（蓝方）水晶 → 失败页（TAG 建议用 lose）
let outroSteps = 0; for (let i = 0; i < 900; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); outroSteps = i + 1; if (ph === 'end') break; if (i % 30 === 0) await sleep(30); }
res.outroSec = +(outroSteps / 30).toFixed(2); // 摧毁水晶 → 进结算第 1 步的演出时长（每步 1/30 s）
for (let i = 0; i < 16; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
res.phase = await G('G.state.phase');
// 结算三步：胜利 → MVP 投票 → 对局总结（点「继续」翻页）
const tapLabel = async (t: string) => { const pt = await S.uiPt(`(() => { const on = o => { for (; o; o = o.parent) { if (!o.visible) return false; if (o === G.ui.root) return true; } return false; }; const b = G.ui.buttons.find(b => b.label && b.label.text.text === ${JSON.stringify(t)} && on(b.obj)); return b ? { x: b.rect.x + b.rect.w / 2, y: b.rect.y + b.rect.h / 2 } : null; })()`); if (pt) await S.tap(pt[0], pt[1]); return pt; };
const shot = async (n: string) => { for (let i = 0; i < 10; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(250); } await p.screenshot({ timeout: 180000, path: `${D}/${TAG}_${MAP}_${n}.png` }); return checkLayout(p); };
res.victory = await shot('victory'); res.tap1 = await tapLabel('继续'); await sleep(300);
res.vote = await shot('vote');
// 投票页点一个赞（第一个队友），再截一张看选中态
res.tapLike = await tapLabel('赞'); await sleep(200); res.voteLiked = await shot('vote_liked');
res.tap2 = await tapLabel('继续'); await sleep(300);
res.end = await shot('end');
res.errors = e.errors; writeFileSync(`${OUT}/logs/pages_${TAG}_${MAP}.json`, JSON.stringify(res, null, 1));
console.log(JSON.stringify({ phase: res.phase, outroSec: res.outroSec, sb: { pass: res.scoreboard.pass, hit: res.scoreboard.hit, smallText: res.scoreboard.smallText.length, outText: res.scoreboard.outText.length }, victory: res.victory.pass, vote: res.vote.pass, taps: [res.tap1, res.tapLike, res.tap2], end: { pass: res.end.pass, hit: res.end.hit, safe: res.end.safeBtn, smallText: res.end.smallText.slice(0, 5), outText: res.end.outText.slice(0, 5) }, errors: e.errors.slice(0, 5) }));
await e.b.close();
