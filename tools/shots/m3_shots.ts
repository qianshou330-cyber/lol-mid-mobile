// 手机版 M3：各页面截图 + 字号 / 触控区扫描（dev，用 __game 调试入口推进流程；点按测试另见 m3_tap_test.ts）。
// 用法：npx tsx tools/shots/m3_shots.ts <标签 before|after> <机型 iphoneTb|iphoneFs|seTb|pixel|i16> [基址=http://127.0.0.1:4261] [页面=site.html] [只拍到=end]
// 页面：01 首页 / 02 大厅 / 03 联机浮层（入口）/ 03b 联机房间（成员视图，模拟数据）/ 04 匹配中 / 05 确认 / 06 选英雄 / 06b 选英雄·交换请求弹窗 / 07 选英雄·锁定 / 08 加载 / 09 结算
import { writeFileSync } from 'node:fs';
import { OUT, sleep, open, measure, makeLog, SCAN_JS } from './m3_lib';
const TAG = process.argv[2] ?? 'after'; const DEV = process.argv[3] ?? 'iphoneTb'; const BASE = process.argv[4] ?? 'http://127.0.0.1:4261'; const PAGE = process.argv[5] ?? 'site.html'; const UNTIL = process.argv[6] ?? 'end';
const e = await open(DEV); const { p } = e; const L = makeLog(`shots_${TAG}_${DEV}`); const scans: Record<string, any> = {};
L.log(`${e.dev.note} 基址 ${BASE}/${PAGE} 安全区覆盖 ${e.safeOk}`);
await p.goto(`${BASE}/${PAGE}?seed=1`);
const F = (f: string) => p.evaluate(`(() => { const F = window.__game.flow; return (${f}); })()`) as Promise<any>;
const stage = () => p.evaluate(() => (window as any).__game?.flow?.stage ?? null);
const phase = () => p.evaluate(() => (window as any).__game?.state?.phase ?? null);
const waitStage = async (s: string, sec = 60) => { for (let i = 0; i < sec * 4; i++) { if ((await stage()) === s) return true; await sleep(250); } return false; };
const settle = async (ms = 900) => { await p.evaluate(() => (window as any).__game.idle()); await sleep(ms); await p.evaluate(() => (window as any).__game.idle()); };
const shot = async (n: string) => {
  await settle(); const file = `${OUT}/shots/${TAG}_${DEV}_${n}.png`; await p.screenshot({ path: file });
  const sc = await p.evaluate(SCAN_JS) as any; const m = await measure(p); scans[n] = { scan: sc, m };
  L.check(`${n}：字号 ≥12 / 触控区 ≥44`, TAG === 'before' ? null : sc.bad.length === 0, { bad: sc.bad.slice(0, 12), nBad: sc.bad.length, canvas: sc.canvas, dom: sc.dom, outside: sc.outside.slice(0, 6), nOutside: sc.outside.length, notice: sc.notice });
  return sc;
};
for (let i = 0; i < 240; i++) { if ((await stage()) === 'login') break; await sleep(500); }
await sleep(1500); await shot('01_login');
await F('F.guest()'); await waitStage('lobby'); await sleep(800); await shot('02_lobby');
// 联机浮层：入口（房间列表取不到：本地没有房间服务器）+ 房间成员视图（用 roomUi 模块 + 模拟数据，只看排版）
const hasNet = await F('!!F.c.openNet');
if (hasNet) {
  await F('F.c.openNet()'); await sleep(1500); await shot('03_room_entry');
  await p.evaluate(async () => {
    document.querySelectorAll('.nr-root').forEach(r => ((r as HTMLElement).style.display = 'none'));
    const u: string = '/src/net/roomUi.ts'; const m: any = await import(/* @vite-ignore */ u);
    const r = new m.RoomUi({ defaultName: () => '霜原旅者', create: async () => {}, join: async () => {}, start: () => {}, leave: () => {}, close: () => {} });
    (window as any).__m3room = r;
    r.showRoom({ code: '12345', title: '霜原旅者的房间', me: 'a', host: 'a', stage: 'lobby', members: [{ cid: 'a', name: '霜原旅者', seat: 0, online: true }, { cid: 'b', name: '冰桥游侠', seat: 1, online: true }, { cid: 'c', name: '雪岭学徒', seat: 3, online: false }] });
  }).catch(err => L.log('房间视图模拟失败 ' + err));
  await sleep(800); await shot('03b_room_members');
  await p.evaluate(() => { const r = (window as any).__m3room; if (r) { r.hide(); r.root.remove(); r.mini?.remove?.(); } document.querySelectorAll('.nr-root').forEach(x => ((x as HTMLElement).style.display = 'none')); });
  // 原浮层：点返回关掉（走它自己的 close，回到大厅）
  await F("(document.querySelector('.nr-root .nr-btn:not(.gold):last-of-type'), 0)");
}
await F('F.findMatch()'); await sleep(1800); await shot('04_queue');
await waitStage('ready', 40); await sleep(600); await shot('05_ready');
await F('F.accept()'); await waitStage('select', 60); await sleep(2500); await shot('06_select');
// 交换请求弹窗：等电脑发起（最多 12 秒），拍到就拒绝
for (let i = 0; i < 48; i++) { const v = await F("!!(F.H.sel && F.H.sel.ask && F.H.sel.ask.bg.visible)"); if (v) { await shot('06b_select_trade_ask'); await F('F.answer(false)'); break; } await sleep(250); }
await F('F.lockIn()'); await sleep(1200); await shot('07_select_locked');
if (UNTIL !== 'select') {
  await waitStage('loading', 60); await sleep(1500); await shot('08_loading');
  let inGame = false; for (let i = 0; i < 300; i++) { if ((await phase()) === 'game') { inGame = true; break; } await sleep(1000); }
  L.log('进入对局 ' + inGame);
  if (inGame) {
    await sleep(3000);
    await p.evaluate(() => (window as any).__game.destroy('nexus', 200));
    let end = false; for (let i = 0; i < 90; i++) { if ((await phase()) === 'end') { end = true; break; } await sleep(1000); }
    L.log('结算页 ' + end); if (end) { await sleep(1500); await shot('09_end'); }
  }
}
L.check('页面无脚本错误（/api/rooms 除外）', TAG === 'before' ? null : e.errors.filter(s => !/api\/rooms|404|Failed to load resource/.test(s)).length === 0, e.errors.slice(0, 8));
L.save({ dev: e.dev, scans, errors: e.errors, blocked: e.blocked.length });
writeFileSync(`${OUT}/logs/scan_${TAG}_${DEV}.json`, JSON.stringify(scans, null, 1));
await e.b.close();
