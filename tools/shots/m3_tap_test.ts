// 手机版 M3：只靠点按（CDP 真实触摸）从首页进对局 + 工具栏伸缩（视口高度变化）时重排。
// 用法：npx tsx tools/shots/m3_tap_test.ts <机型 iphoneTb|iphoneFs|seTb|pixel> [基址=http://127.0.0.1:4261]
//   基址含 :4261（dev）：打开 /site.html，用 __game 量界面层、跑字号 / 触控区扫描，按钮坐标存 logs/m3_pos_<机型>.json；
//   其它基址按生产包处理（没有调试入口）：按 dev 存下的坐标点（同机型、同视口、同安全区 → 同一套布局），每步截图。
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { OUT, sleep, open, setHeight, measure, makeLog, SCAN_JS, type Env } from './m3_lib';
const DEVK = process.argv[2] ?? 'iphoneTb'; const BASE = process.argv[3] ?? 'http://127.0.0.1:4261';
const DEV = /:4261\b/.test(BASE); const URL0 = DEV ? `${BASE}/site.html?seed=1` : `${BASE}/`;
const TAG = `${DEV ? 'dev' : 'prod'}_${DEVK}`; const L = makeLog(`tap_${TAG}`); const { log, check } = L;
const posFile = `${OUT}/logs/m3_pos_${DEVK}.json`; const pos: Record<string, [number, number]> = DEV ? {} : (existsSync(posFile) ? JSON.parse(readFileSync(posFile, 'utf8')) : {});
const e = await open(DEVK); const { p } = e; const H0 = e.dev.vp[1];
log(`${e.dev.note} ${URL0} 安全区覆盖 ${e.safeOk}`);
const touch = (type: string, pts: { x: number; y: number; id: number }[]) => e.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(q => ({ x: q.x, y: q.y, id: q.id, radiusX: 6, radiusY: 6, force: 1 })) } as any);
async function tap(c: [number, number]) { await touch('touchStart', [{ x: c[0], y: c[1], id: 1 }]); await sleep(80); await touch('touchEnd', []); await sleep(250); }
async function where(name: string, expr: string) {
  if (DEV) { const v: any = await p.evaluate(`(() => { const F = window.__game.flow, U = window.__game.ui; const b = ${expr}; return b ? U.uiToClient(b.x, b.y) : null; })()`); if (v) pos[name] = [Math.round(v[0]), Math.round(v[1])]; }
  return pos[name] ?? null;
}
const phase = () => p.evaluate(() => document.body.dataset.phase ?? null);
const stage = () => DEV ? p.evaluate(() => (window as any).__game?.flow?.stage ?? null) : Promise.resolve(null);
async function waitStage(st: string, sec: number, fallbackMs: number) { if (!DEV) { await sleep(fallbackMs); return true; } for (let i = 0; i < sec * 4; i++) { if ((await stage()) === st) return true; await sleep(250); } return false; }
async function step(name: string) {
  if (DEV) { await p.evaluate(() => (window as any).__game.idle()).catch(() => {}); } await sleep(700);
  await p.screenshot({ path: `${OUT}/shots/tap_${TAG}_${name}.png` });
  if (DEV) { const sc: any = await p.evaluate(SCAN_JS); const m = await measure(p); check(`${name}：字号 / 触控区`, sc.bad.length === 0, { bad: sc.bad.slice(0, 8), outside: sc.outside.slice(0, 4), ui: m.ui, stage: m.stage }); return { sc, m }; }
  log(`截图 tap_${TAG}_${name}.png phase=${await phase()}`); return null;
}
await p.goto(URL0);
for (let i = 0; i < 180; i++) { const ok = DEV ? (await stage()) === 'login' : (await phase()) === 'front'; if (ok) break; await sleep(1000); }
await sleep(DEV ? 2000 : 12000);
await step('01_home');
let c = await where('guest', "F.button('游客')"); check('「游客」按钮在可见区内', !!c && c[1] < H0, c); if (c) await tap(c);
await waitStage('lobby', 20, 5000); await sleep(1500); await step('02_lobby');
c = await where('find', "F.button('寻找对局')"); check('「寻找对局」在可见区内', !!c && c[1] < H0, c); if (c) await tap(c);
await waitStage('queue', 10, 1500); await sleep(1200); await step('03_queue');
// 工具栏伸缩：匹配中把视口拉高（工具栏收起）再改回，匹配状态保留
if (DEV && e.dev.key !== 'iphoneFs') {
  await setHeight(e, H0 + 50); await sleep(900); const a: any = await step('03b_queue_toolbar_hidden');
  await setHeight(e, H0); await sleep(900); const b: any = await step('03c_queue_toolbar_back');
  check('匹配中工具栏伸缩：按新高度重排、仍在匹配', a?.m?.ui?.h > b?.m?.ui?.h && ['queue', 'ready'].includes(b?.m?.stage), { hidden: a?.m?.ui, back: b?.m?.ui, stage: b?.m?.stage });
}
await waitStage('ready', 40, 9000); await sleep(800); await step('04_ready');
c = await where('accept', "F.button('接受！')"); check('「接受！」在可见区内', !!c && c[1] < H0, c); if (c) await tap(c);
await waitStage('select', 60, 14000); await sleep(3000); await step('05_select');
if (DEV && e.dev.key !== 'iphoneFs') {
  const before: any = await p.evaluate(() => { const F = (window as any).__game.flow; return { champ: F.draft.seats[F.meI].champ, t: F.sel.t }; });
  await setHeight(e, H0 + 50); await sleep(1200); const a: any = await step('05b_select_toolbar_hidden');
  const mid: any = await p.evaluate(() => { const F = (window as any).__game.flow; return { champ: F.draft.seats[F.meI].champ, t: F.sel.t, stage: F.stage }; });
  await setHeight(e, H0); await sleep(1200); const b: any = await step('05c_select_toolbar_back');
  check('选英雄中工具栏伸缩：按新高度重排，英雄 / 倒计时保留', a?.m?.ui?.h > b?.m?.ui?.h && mid.champ === before.champ && mid.t >= before.t && ['select', 'final'].includes(mid.stage), { before, mid, hidden: a?.m?.ui, back: b?.m?.ui });
}
c = await where('lock', "F.selPos('lock')"); check('「锁定」在可见区内', !!c && c[1] < H0, c); if (c) await tap(c);
await sleep(1500); await step('06_locked');
if (DEV) writeFileSync(posFile, JSON.stringify(pos));
await waitStage('loading', 60, 9000); await sleep(1500); await step('07_loading');
let inGame = false; for (let i = 0; i < 420; i++) { if ((await phase()) === 'game') { inGame = true; break; } await sleep(1000); }
check('只靠点按从首页进入对局', inGame, pos);
if (inGame) { await sleep(5000); await p.screenshot({ path: `${OUT}/shots/tap_${TAG}_08_game.png` }); }
const errs = e.errors.filter(s => !/api\/rooms|404|Failed to load resource/.test(s));
check('页面无脚本错误（/api/rooms 404 除外：本地没有房间服务器）', errs.length === 0, e.errors.slice(0, 8));
L.save({ pos, errors: e.errors, blocked: e.blocked.length });
const fail = L.results.filter(r => r.pass === false).length; log(`完成：${L.results.length} 项，失败 ${fail}`);
await e.b.close();
