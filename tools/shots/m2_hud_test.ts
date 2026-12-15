// 手机版 M2（手机 HUD）自测：playwright 设备模拟 + CDP Input.dispatchTouchEvent 真实触摸事件；判定读 window.__game / window.__touch（dev 调试入口）。
// 用法：npx tsx tools/shots/m2_hud_test.ts <场景> [设备] [基址]
//   场景：hud（大乱斗：布局 / 不重叠 / 字号、计分板、镜头锁定 + 拖动 + 小地图、画质 / 声音面板、商店滚动 / 买 / 撤销 / 卖 / 关、一键买、装备主动）
//         rift（峡谷：饰品眼点按 / 拖动、控制守卫、扫描透镜）
//   基址默认 http://127.0.0.1:4263（dev）。只连 127.0.0.1，其它主机一律拦截。输出：/workspace/share/aram3d/deploy/m2_hud/{shots,logs}/
import { chromium, devices, type CDPSession } from 'playwright-core';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';

const SCN = process.argv[2] ?? 'hud'; const DEV = process.argv[3] ?? 'Pixel 7 landscape'; const BASE = process.argv[4] ?? 'http://127.0.0.1:4263';
const OUT = process.env.M2_OUT ?? '/workspace/share/aram3d/deploy/m2_hud'; mkdirSync(`${OUT}/shots`, { recursive: true }); mkdirSync(`${OUT}/logs`, { recursive: true });
const TAG = `${SCN}_${DEV.replace(/\s+/g, '_')}${process.env.M2_TAG ? '_' + process.env.M2_TAG : ''}`;
const results: { item: string; pass: boolean | null; evidence: any }[] = []; const lines: string[] = []; const errors: string[] = []; const blocked: string[] = [];
const t0 = Date.now(); const log = (s: string) => { const l = `[${((Date.now() - t0) / 1000).toFixed(1)}s] ${s}`; lines.push(l); console.log(l); };
const check = (item: string, pass: boolean | null, evidence: any) => { results.push({ item, pass, evidence }); log(`${pass === null ? '— ' : pass ? '通过' : '失败'} ${item} ${JSON.stringify(evidence)}`); };
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const { defaultBrowserType: _d, ...dd } = devices[DEV] as any;
const ctx = await b.newContext({ ...dd, bypassCSP: true }); // dev 的 CSP 只放行别的端口的 HMR websocket；dev 自测时绕开 CSP
await ctx.addInitScript('globalThis.__name = (f) => f;'); // tsx(esbuild keepNames) 往 evaluate 的函数里塞 __name，页面里补一个空实现
const p = await ctx.newPage();
await p.route('**/*', r => { const u = new URL(r.request().url()); if (u.protocol === 'data:' || u.protocol === 'blob:' || u.hostname === '127.0.0.1') return r.continue(); blocked.push(r.request().url()); return r.abort(); });
p.on('pageerror', e => errors.push('pageerror: ' + e.message));
p.on('console', m => { if (m.type() === 'error') errors.push('console.error: ' + m.text().slice(0, 300)); });
p.on('response', r => { if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`); });
const cdp: CDPSession = await ctx.newCDPSession(p);
type Pt = { x: number; y: number; id: number };
const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', pts: Pt[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(q => ({ x: q.x, y: q.y, id: q.id, radiusX: 6, radiusY: 6, force: 1 })) });
const tap = async (x: number, y: number, hold = 70) => { await touch('touchStart', [{ x, y, id: 1 }]); await sleep(hold); await touch('touchEnd', []); await sleep(150); };
async function drag(a: [number, number], bb: [number, number], id: number, n = 6, hold = true) {
  await touch('touchStart', [{ x: a[0], y: a[1], id }]); await sleep(60);
  for (let i = 1; i <= n; i++) { await touch('touchMove', [{ x: a[0] + (bb[0] - a[0]) * i / n, y: a[1] + (bb[1] - a[1]) * i / n, id }]); await sleep(40); }
  if (!hold) { await sleep(100); await touch('touchEnd', []); await sleep(200); }
}
const shot = async (n: string) => { await p.screenshot({ path: `${OUT}/shots/${TAG}_${n}.png` }); log(`截图 ${TAG}_${n}.png`); };
const ctr = (sel: string) => p.evaluate(s => { const e = document.querySelector(s) as HTMLElement | null; if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.width / 2]; }, sel) as Promise<[number, number, number] | null>;
const G = <T>(f: string) => p.evaluate(`(() => { const g = window.__game, P = g.player, W = g.world, T = window.__touch; return (${f}); })()`) as Promise<T>;
const speed = (s: number) => p.evaluate(v => (window as any).__game.speed(v), s);
const waitPhase = async (ph: string, sec: number) => { for (let i = 0; i < sec; i++) { const v = await p.evaluate(() => document.body.dataset.phase); if (v === ph) return true; await sleep(1000); } return false; };
async function enterGame(q: string) { await p.goto(`${BASE}/game.html?${q}`); const ok = await waitPhase('game', 240); log(`进入对局 ${ok} (${q})`); await sleep(5000); return ok; }

/** 屏幕上所有可见的 HUD / 触控元素（client px），用来查重叠和字号 */
const layoutDump = () => p.evaluate(() => {
  const vis = (e: Element) => { const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false; let a: Element | null = e; while (a) { const c = getComputedStyle(a); if (c.display === 'none' || c.visibility === 'hidden') return false; a = a.parentElement; } const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const out: { name: string; x: number; y: number; w: number; h: number; round: boolean; pe: string }[] = [];
  const name = (e: Element) => (e.className as string).split(' ').filter(c => c && c !== 'mh' && c !== 'tc-btn' && c !== 'tc-ctl' && c !== 'tc-tap' && c !== 'on').join('.') + ((e as HTMLElement).dataset.slot ? ':' + (e as HTMLElement).dataset.slot : '') + ((e as HTMLElement).dataset.ward ? ':' + (e as HTMLElement).dataset.ward : '') + ((e as HTMLElement).dataset.id ? ':' + (e as HTMLElement).dataset.id : '');
  for (const e of document.querySelectorAll('#tc-root .mh, #tc-root .tc-btn, #tc-root .tc-plus, #tc-root .tc-joybase')) {
    if (!vis(e) || e.classList.contains('mh-dt') || e.classList.contains('mh-lv') || e.classList.contains('mh-sb') || e.classList.contains('mh-hhp')) continue; // 阵亡秒数 / 等级角标是按设计叠在头像上的；计分板是弹出面板
    const r = e.getBoundingClientRect(); out.push({ name: name(e), x: r.left, y: r.top, w: r.width, h: r.height, round: getComputedStyle(e).borderRadius.startsWith('50%'), pe: getComputedStyle(e).pointerEvents });
  }
  const d = (window as any).__touch.mobile.desktopRects(); for (const k of ['qBtn', 'volBtn']) { const [x, y, w, h] = d[k]; out.push({ name: 'WebGL:' + k, x, y, w, h, round: false, pe: 'auto' }); }
  const fonts: { name: string; px: number; text: string }[] = [];
  for (const e of document.querySelectorAll('#tc-root *')) { if (!vis(e)) continue; const t = [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim(); if (!t) continue; fonts.push({ name: name(e) || e.tagName, px: parseFloat(getComputedStyle(e).fontSize), text: t.slice(0, 16) }); }
  return { els: out, fonts, vw: innerWidth, vh: innerHeight, desk: d };
});
function overlaps(els: { name: string; x: number; y: number; w: number; h: number; round: boolean }[], allow: (a: string, b: string) => boolean) {
  const bad: string[] = [];
  const hit = (a: typeof els[0], c: typeof els[0]) => {
    if (a.round && c.round) { const ra = a.w / 2, rc = c.w / 2; return Math.hypot(a.x + ra - c.x - rc, a.y + a.h / 2 - c.y - c.h / 2) < ra + rc - 0.5; }
    if (a.round || c.round) { const [ci, rr] = a.round ? [a, c] : [c, a]; const r = ci.w / 2, cx = ci.x + r, cy = ci.y + ci.h / 2; const nx = Math.max(rr.x, Math.min(cx, rr.x + rr.w)), ny = Math.max(rr.y, Math.min(cy, rr.y + rr.h)); return Math.hypot(cx - nx, cy - ny) < r - 0.5; }
    return a.x < c.x + c.w - 0.5 && c.x < a.x + a.w - 0.5 && a.y < c.y + c.h - 0.5 && c.y < a.y + a.h - 0.5;
  };
  for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) if (!allow(els[i].name, els[j].name) && hit(els[i], els[j])) bad.push(`${els[i].name} × ${els[j].name}`);
  const off = els.filter(e => e.x < -0.5 || e.y < -0.5).map(e => e.name); return { bad, off };
}
/** 允许的叠放：技能键左上角的「+」本来就叠在技能键上；摇杆底座画在摇杆区里 */
const ALLOW = (a: string, b: string) => { const pair = [a, b].sort().join('|'); return /tc-plus:(\w).*\|tc-skill:\1|tc-skill:(\w).*\|tc-plus:\2/.test(pair) || /tc-plus:(\w)\|.*tc-skill:\1/.test(pair) || (a.includes('tc-plus') && b.includes('tc-skill') && a.split(':')[1] === b.split(':')[1]) || (b.includes('tc-plus') && a.includes('tc-skill') && a.split(':')[1] === b.split(':')[1]) || a.includes('tc-joyzone') || b.includes('tc-joyzone'); };

async function layoutCheck(tag: string) {
  const L = await layoutDump(); const o = overlaps(L.els, ALLOW);
  check(`[${tag}] 手机 HUD 元素互不重叠（DOM 按钮 / 面板 + 挪过来的 WebGL 画质 / 声音按钮，共 ${L.els.length} 个）`, o.bad.length === 0 && o.off.length === 0, { overlaps: o.bad, offscreen: o.off, viewport: [L.vw, L.vh] });
  const minF = Math.min(...L.fonts.map(f => f.px)); check(`[${tag}] HUD 文字字号 ≥ 11 px（推断的可读下限）`, minF >= 11, { min: minF, smallest: L.fonts.sort((a, c) => a.px - c.px).slice(0, 5) });
  writeFileSync(`${OUT}/logs/${TAG}_layout_${tag}.json`, JSON.stringify(L, null, 1)); return L;
}

async function hud() {
  if (!await enterGame('champ=Ezreal&seed=1')) { check('进入对局', false, {}); return; }
  await speed(0.25);
  const s0 = await G<any>(`({ items: P.items.slice(), gold: Math.floor(P.gold), hidden: T.mobile.desktopRects().hiddenNodes, root: getComputedStyle(document.getElementById('tc-root')).display })`);
  check('手机 HUD 已挂载、电脑版 HUD 已藏（挪进隐藏组的节点数）', s0.root === 'block' && s0.hidden > 50, s0);
  await shot('01_hud'); const L = await layoutCheck('开局');
  // 元素位置：小地图左上、比分栏右上、不压技能轮盘
  const R = await G<any>('T.mobile.rects'); const sk = await ctr('.tc-skill[data-slot=R]');
  check('小地图在左上，不压技能轮盘；比分栏在右上', R.minimap[0] < L.vw * 0.2 && R.minimap[1] < L.vh * 0.1 && R.score[0] + R.score[2] > L.vw * 0.9 && R.score[1] < L.vh * 0.1 && !!sk && sk[0] - sk[2] > R.minimap[0] + R.minimap[2], { minimap: R.minimap, score: R.score, skillR: sk });
  // 顶部 HUD 内容和模拟一致
  const sc = await p.evaluate(() => [...document.querySelectorAll('#tc-root .mh-score span')].map(e => e.textContent));
  const sim = await G<any>(`({ kb: W.champions(100).reduce((s, c) => s + c.k, 0), kr: W.champions(200).reduce((s, c) => s + c.k, 0), t: W.time, k: P.k + '/' + P.d + '/' + P.a, cs: P.cs, hp: Math.ceil(P.hp), mhp: Math.round(P.maxHp), lv: P.level, gold: Math.floor(P.gold) })`);
  const hpT = await p.evaluate(() => document.querySelector('#tc-root .mh-hp b')!.textContent); const lvT = await p.evaluate(() => document.querySelector('#tc-root .mh-lv')!.textContent); const gT = await p.evaluate(() => document.querySelector('#tc-root .mh-gold .v')!.textContent);
  check('顶栏 / 头像读数和模拟一致（比分、时间、KDA、补刀、血量、等级、金币）', sc[0] === String(sim.kb) && sc[2] === String(sim.kr) && sc[4] === sim.k && sc[5] === `补刀 ${sim.cs}` && Math.abs(Number(hpT!.split(' / ')[0]) - sim.hp) <= 30 && lvT === String(sim.lv) && Math.abs(Number(gT) - sim.gold) <= 20, { dom: { score: sc, hp: hpT, lv: lvT, gold: gT }, sim });
  // 头顶血条：锚点在顶部 HUD 块里的不画（读血条数量前后对比没意义，这里读 coversBar 对比分栏中心的判定）
  const cov = await G<any>(`(() => { const r = T.mobile.rects.score; return { score: T.mobile.coversBar(r[0] + r[2] / 2, r[1] + 10), center: T.mobile.coversBar(innerWidth / 2, innerHeight / 2) }; })()`);
  check('头顶血条：比分栏位置的血条不画，屏幕中间照常画', cov.score === true && cov.center === false, cov);

  // ---- 一键买（推荐页第一件）----
  const qb0 = await G<any>(`({ item: document.querySelector('#tc-root .mh-qb').dataset.item, items: P.items.slice(), gold: Math.floor(P.gold), can: W.canShop(P) })`);
  const qc = (await ctr('#tc-root .mh-qb'))!; await tap(qc[0], qc[1]); await sleep(500);
  const qb1 = await G<any>(`({ items: P.items.slice(), gold: Math.floor(P.gold) })`);
  check('金币行「一键买」：买下推荐页第一件（走 ItemShopHost.tryBuy）', !!qb0.item && qb1.items.includes(qb0.item) && qb1.gold < qb0.gold, { rec: qb0.item, before: qb0, after: qb1 });

  // ---- 计分板 ----
  const sbb = (await ctr('#tc-root .mh-sbbtn'))!; await tap(sbb[0], sbb[1]); await sleep(700);
  const sb1 = await G<any>(`({ state: g.state.scoreboard, dom: getComputedStyle(document.querySelector('#tc-root .mh-sb')).display, rows: document.querySelectorAll('#tc-root .mh-sb tr:not(.sep)').length, ctlHidden: getComputedStyle(document.querySelector('.tc-atk')).visibility })`);
  await shot('02_scoreboard'); const Lsb = await p.evaluate(() => { const r = document.querySelector('#tc-root .mh-sb')!.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom, innerWidth, innerHeight]; });
  const sf = await p.evaluate(() => Math.min(...[...document.querySelectorAll('#tc-root .mh-sb td, #tc-root .mh-sb h3, #tc-root .mh-sb .stats')].map(e => parseFloat(getComputedStyle(e).fontSize))));
  await tap(L.vw / 2, L.vh / 2); await sleep(700); const sb2 = await G<any>(`({ state: g.state.scoreboard, dom: getComputedStyle(document.querySelector('#tc-root .mh-sb')).display })`);
  check('计分板：点「战绩」打开（10 行、在屏幕内、字号 ≥ 11、触控键暂隐），点面板关闭', sb1.state && sb1.dom === 'block' && sb1.rows === 10 && Lsb[0] >= 0 && Lsb[1] >= 0 && Lsb[2] <= Lsb[4] && Lsb[3] <= Lsb[5] && sf >= 11 && sb1.ctlHidden === 'hidden' && !sb2.state && sb2.dom === 'none', { open: sb1, rect: Lsb, minFont: sf, closed: sb2 });

  // ---- 镜头锁定 / 解锁 + 拖动平移 + 小地图 ----
  const lk = (await ctr('#tc-root .mh-lock'))!; const c0 = await G<any>(`({ locked: g.cam.locked, t: [g.cam.target.x, g.cam.target.z] })`);
  await tap(lk[0], lk[1]); await sleep(400); const c1 = await G<any>(`({ locked: g.cam.locked, t: [g.cam.target.x, g.cam.target.z], txt: document.querySelector('#tc-root .mh-lock').textContent })`);
  await drag([L.vw * 0.55, L.vh * 0.5], [L.vw * 0.55 - 120, L.vh * 0.5 + 40], 4, 6, false); await sleep(400); const c2 = await G<any>(`({ locked: g.cam.locked, t: [g.cam.target.x, g.cam.target.z] })`);
  await shot('03_camera_free');
  const mm = R.minimap; await tap(mm[0] + mm[2] * 0.75, mm[1] + mm[3] * 0.25); await sleep(500); const c3 = await G<any>(`({ locked: g.cam.locked, t: [g.cam.target.x, g.cam.target.z] })`);
  await tap(lk[0], lk[1]); await sleep(800); const c4 = await G<any>(`({ locked: g.cam.locked, t: [g.cam.target.x, g.cam.target.z], txt: document.querySelector('#tc-root .mh-lock').textContent })`);
  const dd = (a: number[], c: number[]) => Math.round(Math.hypot(a[0] - c[0], a[1] - c[1]));
  check('镜头锁定键：点一下解锁（按钮变「自由」）', c0.locked === true && c1.locked === false && c1.txt === '自由', { before: c0, after: c1 });
  check('镜头解锁后空白处拖动 = 平移镜头', dd(c1.t, c2.t) > 50, { moved: dd(c1.t, c2.t), from: c1.t, to: c2.t });
  check('小地图点按：镜头跳过去（同电脑版小地图左键）', dd(c2.t, c3.t) > 1000 && !c3.locked, { moved: dd(c2.t, c3.t), to: c3.t });
  check('再点锁定键：重新锁定（按钮变「锁定」）', c4.locked === true && c4.txt === '锁定', c4);

  // ---- 画质面板（电脑版 WebGL 按钮，挪到右上第二行）----
  const D = L.desk; const qbR = D.qBtn; const q0 = await p.evaluate(() => localStorage.getItem('aram3d.quality'));
  await tap(qbR[0] + qbR[2] / 2, qbR[1] + qbR[3] / 2); await sleep(700); const pan = await p.evaluate(() => document.getElementById('tc-root')!.classList.contains('panel'));
  await shot('04_quality_panel'); const Lq = await layoutDump();
  const qp = (await G<any>('T.mobile.desktopRects()')).qp; const visDom = Lq.els.filter(e => !e.name.startsWith('WebGL'));
  const ovq = visDom.filter(e => e.x < qp[0] + qp[2] && qp[0] < e.x + e.w && e.y < qp[1] + qp[3] && qp[1] < e.y + e.h).map(e => e.name);
  await tap(qp[0] + 16 + 3 * 68 + 30, qp[1] + 44 + 15); await sleep(800); const q1 = await p.evaluate(() => localStorage.getItem('aram3d.quality'));
  await tap(qp[0] + 16 + 0 * 68 + 30, qp[1] + 44 + 15); await sleep(800); const q2 = await p.evaluate(() => localStorage.getItem('aram3d.quality'));
  await tap(qbR[0] + qbR[2] / 2, qbR[1] + qbR[3] / 2); await sleep(600); const pan2 = await p.evaluate(() => document.getElementById('tc-root')!.classList.contains('panel'));
  check('画质按钮（原功能）：点开面板，面板不压任何可见的手机 HUD 元素，点「低」/「自动」生效，再点关闭', pan && ovq.length === 0 && qp[0] >= 0 && qp[1] + qp[3] <= Lq.vh && q1 === 'low' && q2 === 'auto' && !pan2, { panelRect: qp, overlapsVisible: ovq, quality: [q0, q1, q2], closed: !pan2 });
  // 声音面板：拖总音量滑条
  const vbR = D.volBtn; await tap(vbR[0] + vbR[2] / 2, vbR[1] + vbR[3] / 2); await sleep(600); const vp = (await G<any>('T.mobile.desktopRects()')).vol; await shot('05_volume_panel');
  const ls0 = await p.evaluate(() => JSON.stringify(localStorage)); await tap(vp[0] + 92 + 150 * 0.3, vp[1] + 50 + 8); await sleep(500); const ls1 = await p.evaluate(() => JSON.stringify(localStorage));
  await tap(vbR[0] + vbR[2] / 2, vbR[1] + vbR[3] / 2); await sleep(500); const pan3 = await p.evaluate(() => document.getElementById('tc-root')!.classList.contains('panel'));
  check('声音按钮（原功能）：面板挪过来后点滑条仍按原坐标生效（设置写进 localStorage），再点关闭', ls0 !== ls1 && !pan3, { changed: ls0 !== ls1, closed: !pan3, panelRect: vp });

  // ---- 商店：开、分类、滚动、买、撤销、卖、关 ----
  await p.evaluate(() => { (window as any).__game.player.gold += 6000; }); // 测试用：dev 调试入口加金币（只为能买得起主动装备）
  const gb = (await ctr('#tc-root .mh-gold'))!; await tap(gb[0], gb[1]); await sleep(1200);
  const so = await G<any>(`({ shop: g.state.shopOpen, dom: getComputedStyle(document.getElementById('mh-shop')).display, webglShop: g.itemShop.state().open })`); await shot('06_shop_rec');
  const pos = (a: string) => p.evaluate(x => (window as any).__touch.shop.pos(x), a) as Promise<any>;
  const ta = await pos('tab:all'); await tap(ta.x, ta.y); await sleep(500);
  const tile = await p.evaluate(() => document.querySelectorAll('#mh-shop .tile').length); const tileR = await pos(await p.evaluate(() => (document.querySelector('#mh-shop .tile') as HTMLElement).dataset.act!));
  const sh = await G<any>(`({ max: (() => { const l = document.querySelector('#mh-shop .list'), gr = document.querySelector('#mh-shop .grid'); return gr.scrollHeight - l.clientHeight; })(), s: T.shop.scroll })`);
  const lr = await p.evaluate(() => { const r = document.querySelector('#mh-shop .list')!.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; });
  await drag([lr[0] + lr[2] / 2, lr[1] + lr[3] * 0.8], [lr[0] + lr[2] / 2, lr[1] + lr[3] * 0.2], 9, 8, false); await sleep(400); const sh2 = await G<any>('T.shop.scroll');
  await shot('07_shop_scrolled');
  check('商店：手机版全屏打开（电脑版商店不开），格子 ≥ 44 px，手指上下拖动能滚动', so.shop && so.dom === 'flex' && !so.webglShop && tileR.w >= 44 && tile > 20 && sh.max > 0 && sh2 > 0, { open: so, tiles: tile, tileSize: [tileR.w, tileR.h], scrollMax: sh.max, scrolledTo: sh2 });
  // 买主动装备：大乱斗商店里第一件有主动的
  const want = await G<string | null>(`(() => { const ids = ['3157', '3143', '3142', '3074', '3077', '3152', '3190', '3222', '3140', '6631']; const sh = g.shopHost.shop(); return ids.find(i => sh.some(s => s.id === i)) ?? null; })()`);
  async function buy(id: string) {
    for (const tb of ['tab:all', 'tab:cons']) { const t = await pos(tb); await tap(t.x, t.y); await sleep(400); let it = await pos('item:' + id); if (!it) continue;
      const inView = (q: any) => q.y > lr[1] + q.h / 2 && q.y < lr[1] + lr[3] - q.h / 2;
      for (let k = 0; k < 40 && !inView(it); k++) { const up = it.y > lr[1] + lr[3] / 2; await drag([lr[0] + lr[2] / 2, lr[1] + lr[3] * (up ? 0.9 : 0.1)], [lr[0] + lr[2] / 2, lr[1] + lr[3] * (up ? 0.1 : 0.9)], 9, 8, false); await sleep(250); it = await pos('item:' + id); }
      if (!inView(it)) { log(`商店里 ${id} 滚不到可见区`); return false; }
      await tap(it.x, it.y); await sleep(400); const sel = await G<string>('T.shop.sel'); if (sel !== id) log(`点格子选中了 ${sel}，不是 ${id}`); const bb = await pos('buy'); await tap(bb.x, bb.y); await sleep(600); return true; }
    return false;
  }
  const g0 = await G<any>(`({ gold: Math.floor(P.gold), items: P.items.slice() })`);
  if (want) await buy(want); await buy('2003'); await sleep(300);
  const g1 = await G<any>(`({ gold: Math.floor(P.gold), items: P.items.slice(), log: T.shop.log.slice(-4) })`); await shot('08_shop_bought');
  check(`商店购买：点格子 → 「购买」（${want} 主动装备 + 2003 药水）`, !!want && g1.items.includes(want) && g1.items.includes('2003') && g1.gold < g0.gold, { before: g0, after: g1 });
  const ub = await pos('undo'); await tap(ub.x, ub.y); await sleep(500); const g2 = await G<any>(`({ gold: Math.floor(P.gold), items: P.items.slice() })`);
  check('商店撤销：最近一笔（药水）退回', !g2.items.includes('2003') && g2.gold > g1.gold, { before: g1.items, after: g2.items, gold: [g1.gold, g2.gold] });
  await buy('2003'); const idx = await G<number>(`P.items.indexOf('2003')`); const iv = await pos(`inv:${idx}`); await tap(iv.x, iv.y); await sleep(300); const sl = await pos('sell'); await tap(sl.x, sl.y); await sleep(500);
  const g3 = await G<any>(`({ gold: Math.floor(P.gold), items: P.items.slice() })`);
  check('商店出售：点背包格 → 「出售」', idx >= 0 && !g3.items.includes('2003'), { soldSlot: idx, after: g3.items });
  await buy('2003'); const xb = await pos('close'); await tap(xb.x, xb.y); await sleep(700); const sc2 = await G<any>(`({ shop: g.state.shopOpen, dom: getComputedStyle(document.getElementById('mh-shop')).display, items: P.items.slice() })`);
  check('商店关闭（×）', !sc2.shop && sc2.dom === 'none', sc2);

  // ---- 装备主动（右侧一列）----
  await sleep(500); await shot('09_item_buttons'); const L2 = await layoutCheck('有主动装备');
  const btns = await p.evaluate(() => [...document.querySelectorAll('#tc-root .tc-item.on:not(.tc-ward)')].map(e => ({ slot: (e as HTMLElement).dataset.item, id: (e as HTMLElement).dataset.id })));
  check('有主动的装备出现按钮（药水 + 主动装备），没主动的不出现', btns.some(x => x.id === '2003') && (!want || btns.some(x => x.id === want)) && btns.length === sc2.items.filter((i: string) => ['2003', want].includes(i)).length, { buttons: btns, items: sc2.items });
  await G(`(P.hp = P.maxHp * 0.5, 0)`);
  const pb = (await ctr(`#tc-root .tc-item.on[data-id="2003"]`))!; const pot0 = await G<any>(`({ hp: Math.round(P.hp), stack: W.items.cons.stackOf(P, '2003'), active: W.items.cons.active(P).active })`);
  await tap(pb[0], pb[1]); await sleep(600); const pot1 = await G<any>(`({ hp: Math.round(P.hp), stack: W.items.cons.stackOf(P, '2003'), active: W.items.cons.active(P).active, cd: W.items.itemCd(P, P.items.indexOf('2003')), log: T.log.slice(-2) })`);
  check('装备主动：点药水 → 喝下（层数 -1 或进入生效）', pot1.stack < pot0.stack, { before: pot0, after: pot1 });
  if (want) {
    const zb = (await ctr(`#tc-root .tc-item.on[data-id="${want}"]`))!; const z0 = await G<any>(`({ cd: W.items.itemCd(P, P.items.indexOf('${want}')), inv: !!P.invuln })`);
    await tap(zb[0], zb[1]); await sleep(500); const z1 = await G<any>(`({ cd: W.items.itemCd(P, P.items.indexOf('${want}')), inv: !!P.invuln, log: T.log.slice(-2) })`);
    await sleep(800); await shot('10_item_cooldown'); const cdt = await p.evaluate(w => document.querySelector(`#tc-root .tc-item.on[data-id="${w}"] .tc-cdt`)?.textContent, want);
    check(`装备主动：点 ${want} → 进入冷却，按钮上显示冷却秒数`, z0.cd <= 0 && z1.cd > 0 && !!cdt, { before: z0, after: z1, buttonCd: cdt });
  } else check('装备主动：主动装备', false, { reason: '商店里没有候选主动装备' });
  // 阵亡：死亡回放 / 目标信息框在手机上不画，顶部不压队友头像（测试用 dev 入口直接击杀）
  await G(`(W.kill(P, null), 0)`); await sleep(2500); await shot('11_dead'); const Ld = await layoutCheck('阵亡');
  const dr = await G<any>(`({ alive: P.alive, recap: g.recap.visible })`);
  check('阵亡时：死亡回放不画（手机上 1600×1200 缩放后字太小且压顶部头像），阵亡倒计时照常', !dr.alive && dr.recap === false, { ...dr, els: Ld.els.length });
  await speed(1);
}

async function rift() {
  if (!await enterGame('map=map11&champ=Ezreal&role=jungle&seed=1')) { check('进入峡谷对局', false, {}); return; }
  await speed(0.25); await shot('01_rift_hud'); await layoutCheck('峡谷开局');
  let ts = await G<any>('W.wards.trinketState(P)'); if (!ts.slot) { await G(`g.grantTrinket('yellow')`); ts = await G<any>('W.wards.trinketState(P)'); log('测试用：dev 调试入口给黄色饰品 ' + JSON.stringify(ts)); }
  await G(`g.grantControlWards(2)`); await sleep(800);
  await shot('02_rift_wards'); await layoutCheck('峡谷饰品键');
  const wv = await p.evaluate(() => [...document.querySelectorAll('#tc-root .tc-ward')].map(e => ({ k: (e as HTMLElement).dataset.ward, on: e.classList.contains('on'), badge: e.querySelector('.tc-badge')?.textContent })));
  check('峡谷：饰品 / 控制守卫键显示（带层数）', wv.every(x => x.on), wv);
  const wards = () => G<number>(`W.units.filter(u => u.kind === 'ward' && u.alive && u.owner === P).length || W.units.filter(u => u.kind === 'ward' && u.alive && u.team === P.team).length`);
  const tb = (await ctr('#tc-root .tc-ward[data-ward=trinket]'))!; const n0 = await wards(); const t0s = await G<any>('W.wards.trinketState(P)');
  await tap(tb[0], tb[1]); await sleep(600); const n1 = await wards(); const t1s = await G<any>('W.wards.trinketState(P)');
  check('饰品（眼）点按：放在脚下（层数 -1，场上多一个眼）', t1s.charges < t0s.charges && n1 > n0, { charges: [t0s.charges, t1s.charges], wards: [n0, n1], log: await G('T.log.slice(-2)') });
  const cb = (await ctr('#tc-root .tc-ward[data-ward=control]'))!; const c0 = await G<any>('W.wards.trinketState(P).controlCharges');
  const P0 = await G<any>('[P.x, P.z]'); await drag([cb[0], cb[1]], [cb[0] - 90, cb[1] - 60], 7, 6, true); await sleep(300); await shot('03_rift_control_aim'); await touch('touchEnd', []); await sleep(600);
  const c1 = await G<any>('W.wards.trinketState(P).controlCharges'); const last = await G<any>(`(() => { const ws = W.units.filter(u => u.kind === 'ward' && u.alive); const u = ws[ws.length - 1]; return u ? [Math.round(u.x), Math.round(u.z)] : null; })()`);
  check('控制守卫拖动瞄准：放在拖动方向上（层数 -1，落点离英雄 > 200）', c1 < c0 && !!last && Math.hypot(last[0] - P0[0], last[1] - P0[1]) > 200, { charges: [c0, c1], hero: P0, ward: last });
  // 取消：拖到取消区
  const cc = await p.evaluate(() => { const r = document.querySelector('.tc-cancel')!.getBoundingClientRect(); return [(r.left + r.right) / 2, (r.top + r.bottom) / 2]; });
  const c2 = await G<any>('W.wards.trinketState(P).controlCharges'); await drag([cb[0], cb[1]], [cb[0] - 60, cb[1] - 60], 4, 4, true); // 同一根手指 id 4 一路拖到取消区
  const cc2 = await p.evaluate(() => { const r = document.querySelector('.tc-cancel')!.getBoundingClientRect(); return [(r.left + r.right) / 2, (r.top + r.bottom) / 2]; }); void cc;
  for (let i = 1; i <= 6; i++) { await touch('touchMove', [{ x: cb[0] - 60 + (cc2[0] - cb[0] + 60) * i / 6, y: cb[1] - 60 + (cc2[1] - cb[1] + 60) * i / 6, id: 4 }]); await sleep(40); }
  await sleep(200); const hot = await p.evaluate(() => document.querySelector('.tc-cancel')!.classList.contains('hot')); await touch('touchEnd', []); await sleep(500); const c3 = await G<any>('W.wards.trinketState(P).controlCharges');
  check('控制守卫拖到取消区：不放', hot && c3 === c2, { hot, charges: [c2, c3] });
  await G(`g.swapTrinket('oracle')`); await sleep(1500); const o0 = await G<any>('W.wards.trinketState(P)');
  const tb2 = (await ctr('#tc-root .tc-ward[data-ward=trinket]'))!; await tap(tb2[0], tb2[1]); await sleep(600); const o1 = await G<any>('W.wards.trinketState(P)');
  await shot('04_rift_oracle');
  check('饰品换成扫描透镜后点按：开扫描（同 4 键 startOracle）', o0.slot === 'oracle' && o1.oracleUntil > o0.oracleUntil, { before: { slot: o0.slot, until: o0.oracleUntil, charges: o0.charges }, after: { until: o1.oracleUntil, charges: o1.charges }, log: await G('T.log.slice(-2)') });
  await speed(1);
}

/** ?fps 帧率框：触屏挪到头像 / 血条下方，不压小地图和任何 HUD 元素；桌面（DEV = Desktop Chrome）保持左上 6,34 */
async function fps() {
  if (!await enterGame('champ=Ezreal&seed=1&fps')) { check('进入对局', false, {}); return; }
  await sleep(1500); await shot('fps');
  const r = await p.evaluate(() => { const e = document.querySelector('.perf-fps') as HTMLElement | null; if (!e) return null; const b = e.getBoundingClientRect(); return { rect: [b.left, b.top, b.width, b.height], left: getComputedStyle(e).left, top: getComputedStyle(e).top, text: e.textContent, touch: !!document.getElementById('tc-root') }; });
  if (!r) { check('?fps 帧率框存在', false, {}); return; }
  if (!r.touch) { check('桌面：?fps 帧率框位置不变（左 6px、上 34px）', r.left === '6px' && r.top === '34px', r); return; }
  const L = await layoutDump(); const [x, y, w, h] = r.rect;
  const hit = L.els.filter(e => x < e.x + e.w && e.x < x + w && y < e.y + e.h && e.y < y + h).map(e => e.name);
  check('触屏：?fps 帧率框不压小地图、不压任何手机 HUD 元素 / 触控键', hit.length === 0 && y + h <= L.vh && x + w <= L.vw, { fps: r, overlaps: hit });
}

try { await ({ hud, rift, fps } as Record<string, () => Promise<void>>)[SCN](); } catch (e) { errors.push('script: ' + String((e as Error).stack ?? e)); }
const errs = errors.filter(x => !/favicon/.test(x));
check('控制台没有报错 / 404 / 外网请求', errs.length === 0 && blocked.length === 0, { errors: errs.slice(0, 20), blocked: blocked.slice(0, 10) });
writeFileSync(`${OUT}/logs/${TAG}.json`, JSON.stringify({ scenario: SCN, device: DEV, base: BASE, at: new Date().toString(), results, errors: errs, blocked, log: lines }, null, 1));
writeFileSync(`${OUT}/logs/${TAG}.log`, lines.join('\n') + '\n');
console.log('RESULT', TAG, results.filter(r => r.pass === false).length ? 'HAS_FAIL' : 'ALL_PASS');
await b.close(); void readFileSync;
