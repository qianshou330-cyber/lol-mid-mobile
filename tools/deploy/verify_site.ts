// 部署第 ① 步：本地验证生产输出目录（不带调试入口，只用鼠标 / 键盘 / URL 参数）。
// 用法：python3 -m http.server 4242 --bind 127.0.0.1 --directory /workspace/aram3d_site &   （普通静态服务器，缺文件就是真 404，不会回退成 index.html）
//       npx tsx tools/deploy/verify_site.ts <输出目录> [front|m1…m6|champs]
// 只放行 127.0.0.1:4242（含同源 WebSocket），其它主机的请求一律拦截并记录（等于断外网）。记录每个请求的状态、控制台错误、页面异常。
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import cfg from '../../config/champions.json';

const PORT = Number(process.env.SITE_PORT ?? 4242);
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = process.argv[2] ?? '/workspace/share/aram3d/deploy/1_assets_build/verify';
const WANT = process.argv.slice(3);
mkdirSync(`${OUT}/shots`, { recursive: true });
const CH = (cfg.champions as { id: string }[]).map(c => c.id);
const G5 = [0, 1, 2, 3, 4].map(k => CH.slice(k * 5, k * 5 + 5));
const MATCHES: Record<string, [string[], string[]]> = { m1: [G5[0], G5[1]], m2: [G5[1], G5[0]], m3: [G5[2], G5[3]], m4: [G5[3], G5[2]], m5: [G5[4], G5[0]], m6: [G5[1], G5[4]] };
const W = 1280, H = 720;
const summary: any[] = [];

async function run(name: string, body: (p: Page, log: (s: string) => void) => Promise<void>) {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage({ viewport: { width: W, height: H } });
  const req: Record<string, number> = {}; const blocked: string[] = []; const errors: string[] = []; const notes: string[] = [];
  await p.route('**/*', r => { const u = new URL(r.request().url()); if (u.protocol === 'data:' || u.protocol === 'blob:' || (u.hostname === '127.0.0.1' && u.port === String(PORT))) return r.continue(); blocked.push(r.request().url()); return r.abort(); });
  // 联机第 ③ 步：同源 WebSocket（ws://127.0.0.1:PORT/ws，房间服务器）放行，其它一律拦截
  await p.routeWebSocket(/.*/, ws => { const u = new URL(ws.url()); if (u.hostname === '127.0.0.1' && u.port === String(PORT)) { ws.connectToServer(); req['ws ' + u.pathname] = 101; return; } blocked.push('ws ' + ws.url()); ws.close(); });
  p.on('response', r => { const u = new URL(r.url()); if (u.hostname === '127.0.0.1') req[decodeURIComponent(u.pathname)] = r.status(); });
  p.on('requestfailed', r => { const u = new URL(r.url()); if (u.hostname === '127.0.0.1') req[decodeURIComponent(u.pathname)] = -1; });
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`console.${m.type()}: ${m.text()}`); });
  const t0 = Date.now();
  try { await body(p, s => { notes.push(`[${Math.round((Date.now() - t0) / 1000)}s] ${s}`); console.log(name, s); }); } catch (e) { errors.push('script: ' + String(e)); }
  await p.waitForTimeout(2000);
  const bad = Object.entries(req).filter(([, s]) => s >= 400 || s < 0);
  const m512 = Object.entries(req).filter(([u]) => u.startsWith('/riot_m512/'));
  const r = { scenario: name, seconds: Math.round((Date.now() - t0) / 1000), requests: Object.keys(req).length, bad, blocked, errors, notes,
    m512: { n: m512.length, bad: m512.filter(([, st]) => st >= 400 || st < 0), index: req['/riot_m512/index.json'] ?? null } };
  writeFileSync(`${OUT}/${name}.json`, JSON.stringify({ ...r, all: req }, null, 1));
  console.log(name, 'requests', r.requests, 'bad', bad.length, 'blocked', blocked.length, 'errors', errors.length, r.seconds + 's');
  summary.push(r); await b.close();
}
const click = async (p: Page, x: number, y: number, wait = 800) => { await p.mouse.move(x, y); await p.waitForTimeout(150); await p.mouse.click(x, y); await p.waitForTimeout(wait); };
// 每张截图时顺便扫一遍页面上看得见的文字（不含 #notice 那行声明）和 title / alt / placeholder / aria-label 属性，查品牌词
const BRAND = /league|\blol\b|riot|英雄联盟|拳头/i;
const textHits: { shot: string; hits: string[] }[] = [];
const shot = async (p: Page, n: string) => {
  await p.screenshot({ path: `${OUT}/shots/${n}.png` });
  const hits = await p.evaluate(`(() => { const re = ${BRAND}; const out = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let t = w.nextNode(); t; t = w.nextNode()) { const el = t.parentElement; if (!el || el.closest('#notice')) continue; const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') continue; if (re.test(t.textContent)) out.push(t.textContent.trim().slice(0, 120)); }
    for (const el of document.querySelectorAll('[title],[alt],[placeholder],[aria-label]')) for (const a of ['title','alt','placeholder','aria-label']) { const v = el.getAttribute(a); if (v && re.test(v)) out.push(a + '=' + v.slice(0, 120)); }
    if (re.test(document.title)) out.push('document.title=' + document.title);
    return out; })()`) as string[];
  textHits.push({ shot: n, hits });
};

// 前端流程（1280×720 下的按钮位置：front.ts / store.ts / collection.ts 的布局常量）
const POS = { guest: [640, 478], store: [915, 38], col: [991, 38], back: [1208, 38], find: [710, 631] } as const;
async function front() {
  await run('front', async (p, log) => {
    await p.goto(`${BASE}/?autoplay&speed=${process.env.SITE_SPEED ?? 6}`);
    await p.waitForTimeout(15000); await shot(p, '01_home_notice'); log('首页');
    await click(p, ...POS.guest, 4000); await shot(p, '02_lobby'); log('大厅');
    await click(p, ...POS.store, 5000); await shot(p, '03_store'); await click(p, ...POS.back, 1500); log('商城');
    await click(p, ...POS.col, 5000); await shot(p, '04_collection'); await click(p, ...POS.back, 1500); log('藏品');
    await click(p, ...POS.find, 9000); await shot(p, '05_ready_check');
    // 接受按钮：确认框居中（front.ts setReadyVisible 的布局），实测 (640, 497)；锁定按钮 (640, 656)：dev 下用 flow.button / selPos 量的
    const acc = JSON.parse(process.env.ACCEPT_POS ?? '[640, 497]'); await click(p, acc[0], acc[1], 6000); log('接受');
    await shot(p, '06_champ_select');
    const lock = JSON.parse(process.env.LOCK_POS ?? '[640, 656]'); await p.waitForTimeout(4000); await click(p, lock[0], lock[1], 1000); await shot(p, '07_champ_locked'); log('锁定');
    // 等选人倒计时 + 加载
    for (let i = 0; i < 60; i++) { await p.waitForTimeout(5000); const ph = await p.evaluate(() => document.body.dataset.phase); if (ph === 'game') break; }
    log('进入对局'); await p.waitForTimeout(8000); await shot(p, '08_ingame');
    await p.keyboard.press('p'); await p.waitForTimeout(4000); await shot(p, '09_shop'); await p.keyboard.press('p'); await p.waitForTimeout(1000); log('商店');
    await p.keyboard.down('Tab'); await p.waitForTimeout(1500); await shot(p, '10_scoreboard'); await p.keyboard.up('Tab');
    const cap = Number(process.env.SITE_GAME_MIN ?? 20) * 60000; const end = Date.now() + cap; let k = 0;
    while (Date.now() < end) {
      await p.waitForTimeout(30000); k++;
      const ph = await p.evaluate(() => document.body.dataset.phase);
      if (k % 4 === 0) await shot(p, `11_ingame_${String(k).padStart(2, '0')}`);
      if (ph === 'end') { log('对局结束'); break; }
    }
    await p.waitForTimeout(12000); await shot(p, '12_end'); log('结束画面');
    await click(p, 640, 702, 6000); await shot(p, '13_back_lobby'); log('回大厅');
  });
}
async function match(name: string, blue: string[], red: string[]) {
  await run(name, async (p, log) => {
    await p.goto(`${BASE}/?champ=${blue[0]}&blue=${blue.join(',')}&red=${red.join(',')}&autoplay&speed=8`);
    for (let i = 0; i < 60; i++) { await p.waitForTimeout(3000); if ((await p.evaluate(() => document.body.dataset.phase)) === 'game') break; }
    log(`对局开始 蓝 ${blue.join(',')} / 红 ${red.join(',')}`);
    // 最多 SITE_MATCH_SEC 秒；60 秒时开商店截一张；对局打完（基地被推）就截结束画面并停
    const end = Date.now() + Number(process.env.SITE_MATCH_SEC ?? 120) * 1000; let shop = false;
    while (Date.now() < end) {
      await p.waitForTimeout(5000);
      if (!shop && Date.now() > end - Number(process.env.SITE_MATCH_SEC ?? 120) * 1000 + 60000) { shop = true; await p.keyboard.press('p'); await p.waitForTimeout(3000); await shot(p, `match_${name}_shop`); await p.keyboard.press('p'); }
      if ((await p.evaluate(() => document.body.dataset.phase)) === 'end') { log('对局结束'); await p.waitForTimeout(8000); await shot(p, `match_${name}_end`); break; }
    }
    await shot(p, `match_${name}`);
  });
}

// 可选手机场景（部署前检查项，不进默认 WANT，不改桌面断言）。用法：npx tsx tools/deploy/verify_site.ts <输出> mobile
// 带峡谷包（ARAM3D_RIFT=1）必须：/riot_m512/index.json=200、/riot_m512/ 下 4xx=0、进局成功。?touch=1 触发手机档与降级贴图路径。
async function mobile() {
  let inGame = false;
  const map = process.env.ARAM3D_RIFT === '1' ? 'map11' : 'map12';
  const blue = CH.slice(0, 5), red = CH.slice(5, 10);
  await run('mobile', async (p, log) => {
    const url = `${BASE}/?touch=1&s3tc=0&map=${map}&champ=${blue[0]}&blue=${blue.join(',')}&red=${red.join(',')}&autoplay&seed=1`;
    await p.goto(url);
    for (let i = 0; i < 120; i++) { await p.waitForTimeout(2000); if ((await p.evaluate(() => document.body.dataset.phase)) === 'game') { inGame = true; break; } }
    log(inGame ? `进入对局 map=${map}` : `未进入对局 map=${map} phase=` + await p.evaluate(() => document.body.dataset.phase));
    await shot(p, inGame ? 'mobile_ingame' : 'mobile_fail');
  });
  const r = summary[summary.length - 1];
  const checks: string[] = [];
  if (!inGame) checks.push('未进入对局');
  if (process.env.ARAM3D_RIFT === '1') {
    if (r.m512?.index !== 200) checks.push(`/riot_m512/index.json 状态 ${r.m512?.index}（要求 200）`);
    if ((r.m512?.bad ?? []).length) checks.push(`/riot_m512/ 下有 ${r.m512.bad.length} 个 4xx/失败：` + JSON.stringify(r.m512.bad.slice(0, 8)));
  }
  r.mobileChecks = checks;
  r.inGame = inGame;
  if (checks.length) { r.errors = [...(r.errors || []), ...checks.map(c => 'mobile: ' + c)]; console.log('mobile 未通过', checks); }
  else console.log('mobile 通过', { inGame, m512: r.m512 });
  return checks.length === 0;
}

let mobileOk = true;
for (const s of WANT.length ? WANT : ['front', ...Object.keys(MATCHES)]) {
  if (s === 'front') await front();
  else if (s === 'mobile') mobileOk = await mobile();
  else await match(s, ...MATCHES[s]);
}
writeFileSync(`${OUT}/summary_${Date.now()}.json`, JSON.stringify({ runs: summary, text_brand_hits: textHits, mobileOk }, null, 1));
console.log('品牌词命中', textHits.filter(t => t.hits.length).length, '张截图');
if (WANT.includes('mobile') && !mobileOk) process.exit(1);
