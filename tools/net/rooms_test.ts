// 联机第 ③ 步：本地多人联机测试（wrangler dev 起的 Worker + Pages Functions，生产打包的站点）。
// 用法：npx tsx tools/net/rooms_test.ts [输出目录]   环境变量 NET_BASE（默认 http://127.0.0.1:4252）、PLAY_SEC（对局时长，默认 200）
// 可选 HOST_RELOAD_SEC=N：N 秒时房主也刷新页面（向队友要回指令表）。
// 流程：房主从大厅按钮建房 → 队友 1 用分享链接 ?room= 进 → 队友 2 从房间列表进 → 房主开始 → 选英雄（倒计时自动锁）→ 对局
//       随机右键 / QWER 打 PLAY_SEC 秒；70 秒时队友 1 断网 8 秒（同一页面重连）；120 秒时队友 2 刷新页面（重新打开分享链接）
//       最后比对三端逐秒状态哈希。只放行同源请求（含 WebSocket），其它一律拦截（= 断外网）。
import { chromium, type Page, type Browser } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE = process.env.NET_BASE ?? 'http://127.0.0.1:4252';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/deploy/3_rooms/test';
const PLAY = Number(process.env.PLAY_SEC ?? 200);
mkdirSync(`${OUT}/shots`, { recursive: true });
const t0 = Date.now(); const ts = () => `[${((Date.now() - t0) / 1000).toFixed(0)}s]`;
const lines: string[] = []; const log = (s: string) => { const l = `${ts()} ${s}`; lines.push(l); console.log(l); };
type C = { name: string; b: Browser; p: Page; errors: string[]; blocked: string[]; netlog: string[]; bad: string[] };
async function client(name: string, w = 1280, h = 720): Promise<C> {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
  const p = await b.newPage({ viewport: { width: w, height: h } });
  const c: C = { name, b, p, errors: [], blocked: [], netlog: [], bad: [] };
  const origin = new URL(BASE);
  await p.route('**/*', r => { const u = new URL(r.request().url()); if (u.protocol === 'data:' || u.protocol === 'blob:' || u.host === origin.host) return r.continue(); c.blocked.push(u.href); return r.abort(); });
  await p.routeWebSocket(/.*/, ws => { const u = new URL(ws.url()); if (u.host === origin.host) { ws.connectToServer(); return; } c.blocked.push('ws ' + ws.url()); ws.close(); });
  p.on('response', r => { if (r.status() >= 400) c.bad.push(`${r.status()} ${r.url()}`); });
  p.on('pageerror', e => c.errors.push('pageerror: ' + e.message));
  p.on('console', m => { const t = m.text(); if (t.includes('[net]')) { c.netlog.push(`${ts()} ${t}`); } if (m.type() === 'error') c.errors.push('console.error: ' + t); });
  return c;
}
const shot = (c: C, n: string) => c.p.screenshot({ path: `${OUT}/shots/${n}.png` });
const withT = <T>(pr: Promise<T>, ms = 10000) => Promise.race([pr, new Promise<T>((_r, j) => setTimeout(() => j(new Error('evaluate 超时')), ms))]);
const phase = (c: C) => withT(c.p.evaluate(() => document.body.dataset.phase ?? ''));
const net = (c: C, expr: string) => withT(c.p.evaluate(`(() => { const n = window.__net; return ${expr}; })()`) as Promise<any>);
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
async function waitFor(c: C, cond: () => Promise<boolean>, sec: number, what: string) { for (let i = 0; i < sec * 2; i++) { if (await cond().catch(() => false)) return; await sleep(500); } throw new Error(`${c.name} 等待超时：${what}`); }

const H = await client('host'); const G1 = await client('guest1', 960, 540); const G2 = await client('guest2');
const all = [H, G1, G2];
const result: any = { base: BASE, playSec: PLAY };
try {
  // 房主：大厅 → 联机房间 → 建房
  await H.p.goto(`${BASE}/?lobby`); await waitFor(H, async () => (await H.p.evaluate(() => !!document.querySelector('canvas'))), 60, '页面'); await sleep(12000);
  await shot(H, '01_lobby'); log('房主：大厅');
  await H.p.mouse.click(925, 631); await H.p.waitForSelector('#nr-name', { timeout: 15000 });
  await H.p.fill('#nr-name', '房主小明'); await sleep(1500); await shot(H, '02_net_entry'); await H.p.click('#nr-create');
  await waitFor(H, async () => !!(await net(H, 'n.code')) && (await net(H, 'n.members.length')) >= 1, 30, '建房');
  const code: string = await net(H, 'n.code'); result.code = code; log(`房主建房 ${code}`);
  // 队友 1：分享链接
  await G1.p.goto(`${BASE}/?room=${code}`); await G1.p.waitForSelector('#nr-name', { timeout: 60000 }); await sleep(3000);
  await shot(G1, '03_guest1_link_entry'); await G1.p.fill('#nr-name', '队友阿强'); await G1.p.click('#nr-join');
  await waitFor(G1, async () => (await net(G1, 'n.seat')) >= 0 && (await net(G1, 'n.members.length')) >= 2, 30, '队友 1 进房');
  log('队友 1 用分享链接进房');
  // 队友 2：大厅 → 房间列表
  await G2.p.goto(`${BASE}/?lobby`); await sleep(12000); await G2.p.mouse.click(925, 631); await G2.p.waitForSelector('#nr-name', { timeout: 15000 });
  await G2.p.fill('#nr-name', '队友小红'); await G2.p.waitForSelector(`.nr-item[data-code="${code}"] button`, { timeout: 20000 });
  await shot(G2, '04_room_list'); await G2.p.click(`.nr-item[data-code="${code}"] button`);
  await waitFor(G2, async () => (await net(G2, 'n.members.length')) >= 3, 30, '队友 2 进房'); log('队友 2 从房间列表进房');
  await sleep(1500); await shot(H, '05_room_host'); await shot(G2, '06_room_guest2');
  // 开始 → 选英雄
  await H.p.click('#nr-start'); log('房主点开始');
  await waitFor(G1, async () => (await net(G1, 'n.stage')) === 'select', 30, '进选英雄');
  await sleep(6000); await shot(H, '07_select_host'); await shot(G1, '08_select_guest1');
  await sleep(14000); await shot(G2, '09_select_guest2');
  for (const c of all) await waitFor(c, async () => (await phase(c)) === 'game' && (await net(c, 'n.stats()?.started')) === true, 180, '开局');
  log('三端都已开局');
  result.seats = await Promise.all(all.map(c => net(c, 'n.seat')));
  // SMALL_VIEW=1：开局后把三个窗口都缩小（软件渲染太慢，缩小后模拟能跑得接近实时，好测更长的对局时间）
  const VIEW: Record<string, [number, number]> = { host: [1280, 720], guest1: [960, 540], guest2: [1280, 720] };
  if (process.env.SMALL_VIEW === '1') { await sleep(4000); await shot(H, '10_match_host'); await shot(G1, '11_match_guest1'); result.shot30 = true; for (const c of all) { VIEW[c.name] = [480, 270]; await c.p.setViewportSize({ width: 480, height: 270 }); } log('窗口缩小到 480×270'); }
  // 对局：随机操作
  const start = Date.now(); let dropped = false, reloaded = false, hostReloaded = false; const HOST_RELOAD = Number(process.env.HOST_RELOAD_SEC ?? 0); const statsLog: any[] = []; let k = 0;
  while (Date.now() - start < PLAY * 1000) {
    const el = (Date.now() - start) / 1000;
    for (const c of all) {
      if (((c === G2 && reloaded) || (c === H && hostReloaded)) && (await phase(c).catch(() => '')) !== 'game') continue;
      const [w, h] = VIEW[c.name];
      const x = w * (0.25 + Math.random() * 0.5), y = h * (0.25 + Math.random() * 0.45);
      await c.p.mouse.click(x, y, { button: 'right' }).catch(() => {});
      if (Math.random() < 0.35) { await c.p.mouse.move(w * (0.3 + Math.random() * 0.4), h * (0.3 + Math.random() * 0.3)).catch(() => {}); await c.p.keyboard.press('qwer'[Math.floor(Math.random() * 4)]).catch(() => {}); }
      if (Math.random() < 0.05) await c.p.keyboard.press('Control+' + 'qwe'[Math.floor(Math.random() * 3)]).catch(() => {});
    }
    if (!dropped && el > Number(process.env.DROP_SEC ?? 70)) { dropped = true; await net(G1, 'n.drop(8000)'); log('队友 1 断网 8 秒（同一页面）'); await sleep(3000); await shot(H, '12_host_while_guest1_offline'); }
    if (!reloaded && el > Number(process.env.RELOAD_SEC ?? 120)) { reloaded = true; log('队友 2 刷新页面（重新打开分享链接）'); await G2.p.goto(`${BASE}/?room=${code}`); }
    if (HOST_RELOAD && !hostReloaded && el > HOST_RELOAD) { hostReloaded = true; log('房主刷新页面（重新打开分享链接）'); await H.p.goto(`${BASE}/?room=${code}`); }
    if (++k % 8 === 0) { const s = await Promise.all(all.map(c => net(c, 'n.stats()').catch(() => null))); statsLog.push({ t: Math.round(el), s }); log('tick ' + s.map(x => x ? `${x.tick}/${x.final}${x.bots.length ? ' bots' + x.bots : ''}` : '-').join(' | ')); }
    if (Math.abs(el - 30) < 1.2 && !result.shot30) { result.shot30 = true; await shot(H, '10_match_host'); await shot(G1, '11_match_guest1'); }
    await sleep(700);
  }
  await waitFor(G2, async () => (await phase(G2)) === 'game' && (await net(G2, 'n.stats()?.needSync')) === false, 300, '队友 2 重连追上');
  if (HOST_RELOAD) await waitFor(H, async () => (await phase(H)) === 'game' && (await net(H, 'n.stats()?.needSync')) === false, 300, '房主刷新后追上');
  await sleep(8000);
  await shot(H, '13_match_host_end'); await shot(G1, '14_match_guest1_end'); await shot(G2, '15_match_guest2_after_reload');
  // 哈希比对
  const hs: [number, string][][] = await Promise.all(all.map(c => net(c, 'n.hashes()')));
  const maps = hs.map(l => new Map(l));
  const ticks = [...maps[0].keys()].filter(t => maps.every(m => m.has(t)));
  const diff = ticks.filter(t => !maps.every(m => m.get(t) === maps[0].get(t)));
  result.hashes = { counts: hs.map(l => l.length), common: ticks.length, lastCommon: ticks[ticks.length - 1], diff: diff.slice(0, 20), diffCount: diff.length, last: hs.map(l => l[l.length - 1]) };
  result.stats = await Promise.all(all.map(c => net(c, 'n.stats()')));
  result.desyncs = await Promise.all(all.map(c => net(c, 'n.desyncs()')));
  result.statsLog = statsLog; result.playWall = Math.round((Date.now() - start) / 1000);
  log(`哈希：三端共同 ${ticks.length} 个，不同 ${diff.length} 个；各端数量 ${result.hashes.counts}`);
} catch (e) { log('脚本出错 ' + String(e)); result.error = String(e); for (const c of all) await shot(c, `err_${c.name}`).catch(() => {}); }
result.clients = all.map(c => ({ name: c.name, errors: c.errors, blocked: c.blocked, bad: c.bad, netlog: c.netlog }));
writeFileSync(`${OUT}/result.json`, JSON.stringify(result, null, 1)); writeFileSync(`${OUT}/log.txt`, lines.join('\n') + '\n');
log(`完成：错误 ${all.map(c => c.errors.length)}，外网拦截 ${all.map(c => c.blocked.length)}，4xx/5xx ${all.map(c => c.bad.length)}`);
for (const c of all) await c.b.close();
