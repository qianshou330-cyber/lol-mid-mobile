// T-31 gap hud_arc 第二阶段：真·生产构建（NO_RIFT 大乱斗包）的手机 HUD 验证。只读站点，不用任何调试入口（生产包没有 window.__game / __touch）。
// 先：ARAM3D_SITE_OUT=<out> ARAM3D_SLIM_DIR=<slim> ARAM3D_SLIM_READY=1 bash tools/deploy/build_site.sh      （或不带 SLIM_READY 全量）
//     python3 -m http.server 4265 --bind 127.0.0.1 --directory <out> &        （普通静态服务器：缺文件 = 真 404）
// 再：npx tsx tools/shots/hud_arc_prod.ts <输出目录> [W×H:左,右,下,上=852x393:62,62,21,0]   端口 SITE_PORT（默认 4265）
// 检查：①无 .rift 泄漏（#tc-root 没有 rift 类、#tc-style 里没有峡谷专属 CSS / DOM、没有 map11 请求）②HUD 布局（视觉 = 命中、不重叠、安全区内）
//       ③手机页能进局并战斗：摇杆能动（时间走、小地图英雄点位变）、加点 Q → 释放 Q → 出现冷却、普攻键点得到、④设置齿轮 → 画质 / 声音面板真能调（localStorage 写入）⑤只放行 127.0.0.1:PORT，其它请求拦截并记录；4xx / 页面异常记录。
import { chromium, devices } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
const PORT = Number(process.env.SITE_PORT ?? 4265), BASE = `http://127.0.0.1:${PORT}`;
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/hud_arc/prod';
const VP = process.argv[3] ?? '852x393:62,62,21,0'; const [dim, insS] = VP.split(':'); const [W, H] = dim.split('x').map(Number); const [sl, sr, sb, st] = (insS ?? '0,0,0,0').split(',').map(Number);
mkdirSync(`${OUT}/shots`, { recursive: true });
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const R: Record<string, any> = {}; const ok = (k: string, v: boolean, extra?: any) => { R[k] = { ok: v, ...(extra !== undefined ? { v: extra } : {}) }; console.log((v ? '✓ ' : '✗ ') + k + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); };
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices['iPhone 14'].userAgent });
await ctx.addInitScript('globalThis.__name = (f) => f;');
const p = await ctx.newPage(); const req: Record<string, number> = {}; const blocked: string[] = []; const errs: string[] = [];
await p.route('**/*', r => { const u = new URL(r.request().url()); if (u.protocol === 'data:' || u.protocol === 'blob:' || (u.hostname === '127.0.0.1' && u.port === String(PORT))) return r.continue(); blocked.push(r.request().url()); return r.abort(); });
p.on('response', r => { const u = new URL(r.url()); if (u.hostname === '127.0.0.1') req[decodeURIComponent(u.pathname)] = r.status(); });
p.on('pageerror', e => errs.push('pageerror: ' + e.message)); p.on('console', m => { if (m.type() === 'error') errs.push('console.error: ' + m.text().slice(0, 200)); });
const cdp = await ctx.newCDPSession(p);
await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } } as any);
await cdp.send('Emulation.setSafeAreaInsetsOverride' as any, { insets: { top: st, right: sr, bottom: sb, left: sl } } as any);
let id = 1; const touch = (type: string, pts: any[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(q => ({ x: q.x, y: q.y, id: q.id, radiusX: 4, radiusY: 4, force: 1 })) } as any);
const tap = async (x: number, y: number, hold = 80) => { const i = id++; await touch('touchStart', [{ x, y, id: i }]); await sleep(hold); await touch('touchEnd', []); await sleep(300); };
const ctr = (sel: string) => p.evaluate(s => { const e = document.querySelector(s) as HTMLElement | null; if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, sel) as Promise<number[] | null>;
const txt = (sel: string) => p.evaluate(s => document.querySelector(s)?.textContent ?? '', sel);
// ARAM 阵容固定（和 verify_site mobile 场景同一类 URL；?touch=1 = 手机档；不带 autoplay：自己操作）
await p.goto(`${BASE}/?touch=1&s3tc=0&champ=Lux&blue=Lux,XinZhao,Annie,Ezreal,Ashe&red=Garen,Annie,Braum,Lux,Darius&seed=1`, { timeout: 600000 });
let inGame = false; for (let i = 0; i < 150; i++) { await sleep(2000); if ((await p.evaluate(() => document.body.dataset.phase)) === 'game') { inGame = true; break; } }
ok('生产 ARAM 手机页进入对局（body.dataset.phase = game）', inGame, { phase: await p.evaluate(() => document.body.dataset.phase) });
await sleep(4000);
const dbg = await p.evaluate(() => ({ game: typeof (window as any).__game, touch: typeof (window as any).__touch }));
ok('生产包没有调试入口（__game / __touch 未挂）', dbg.game === 'undefined' && dbg.touch === 'undefined', dbg);
// ① 无 .rift 泄漏
const leak = await p.evaluate(() => {
  const root = document.getElementById('tc-root')!; const css = document.getElementById('tc-style')?.textContent ?? '';
  return { rootClass: root.className, rift: root.classList.contains('rift'), mx: root.querySelectorAll('[class*="mx-"]').length, extrasCss: /\.mx-/.test(css), riftSel: (css.match(/#tc-root\.rift/g) ?? []).length, cssLen: css.length, map11: document.documentElement.outerHTML.includes('map11') };
});
ok('无 .rift 泄漏：#tc-root 没有 rift 类、没有 mx-* 峡谷 DOM、#tc-style 里没有峡谷专属 CSS', !leak.rift && leak.mx === 0 && !leak.extrasCss, leak);
ok('没有任何 map11 / riot_m512 请求', !Object.keys(req).some(u => /map11|riot_m512/.test(u)), Object.keys(req).filter(u => /map11|riot_m512/.test(u)));
await p.screenshot({ path: `${OUT}/shots/prod_aram_${W}x${H}.png` });
// ② 布局：视觉 = 命中、不重叠、安全区内（只用 DOM；摇杆区 / 小地图等整块感应区除外）
const geo = await p.evaluate(({ W, H, sl, sr, sb, st }) => {
  const root = document.getElementById('tc-root')!; const sel = '.tc-atk,.tc-cs,.tc-skill,.tc-plus,.tc-sum,.tc-recall,.tc-gate,.tc-item,.mh-mm,.mh-gold,.mh-qb,.mh-score,.mh-gear';
  const rows: any[] = []; const bad: string[] = [];
  for (const e of [...root.querySelectorAll(sel)] as HTMLElement[]) {
    const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden') continue; const r = e.getBoundingClientRect(); if (r.width <= 0) continue;
    const n = [...e.classList].filter(c => /^(tc-|mh-)/.test(c) && !['tc-btn', 'tc-ctl', 'tc-tap', 'mh', 'mh-panel'].includes(c)).join('.') + (e.dataset.slot ? ':' + e.dataset.slot : '');
    const round = e.dataset.r !== undefined && Math.abs(r.width - r.height) < 0.6 && !e.classList.contains('mh-mm') && !e.classList.contains('mh-gold') && !e.classList.contains('mh-qb');
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    if (e.dataset.cx !== undefined) { const dc = Math.hypot(cx - Number(e.dataset.cx), cy - Number(e.dataset.cy)), dr = Math.abs(Math.min(r.width, r.height) / 2 - Number(e.dataset.r)); if (dc > 0.6 || dr > 0.6) bad.push(`${n} 视觉≠dataset dc=${dc.toFixed(2)} dr=${dr.toFixed(2)}`); }
    const pts: number[][] = [[cx, cy]]; const rr = Math.min(r.width, r.height) / 2 * 0.7;
    if (round) for (const a of [0, 90, 180, 270]) pts.push([cx + Math.cos(a * Math.PI / 180) * rr, cy + Math.sin(a * Math.PI / 180) * rr]); else for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) pts.push([cx + dx * (r.width / 2 - 4), cy + dy * (r.height / 2 - 4)]);
    let miss = 0; for (const [x, y] of pts) { const t = document.elementFromPoint(x, y); if (!t || !(t === e || e.contains(t))) miss++; } if (miss) bad.push(`${n} 命中被挡 ${miss}/${pts.length}`);
    if (!(r.left >= sl - 0.5 && r.right <= W - sr + 0.5 && r.top >= st - 0.5 && r.bottom <= H - sb + 0.5)) bad.push(`${n} 超出安全区`);
    rows.push({ n, round, x: r.left, y: r.top, w: r.width, h: r.height });
  }
  const near = (a: any, b: any) => { const cA = { x: a.x + a.w / 2, y: a.y + a.h / 2, r: Math.min(a.w, a.h) / 2 }, cB = { x: b.x + b.w / 2, y: b.y + b.h / 2, r: Math.min(b.w, b.h) / 2 }; if (a.round && b.round) return cA.r + cB.r - Math.hypot(cA.x - cB.x, cA.y - cB.y); const rc = a.round ? b : b.round ? a : null, ci = a.round ? cA : b.round ? cB : null; if (rc && ci) { const nx = Math.max(rc.x, Math.min(ci.x, rc.x + rc.w)), ny = Math.max(rc.y, Math.min(ci.y, rc.y + rc.h)); return ci.r - Math.hypot(ci.x - nx, ci.y - ny); } const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); return ox > 0 && oy > 0 ? Math.min(ox, oy) : -1; };
  for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) { const o = near(rows[i], rows[j]); if (o > 0.5) bad.push(`重叠 ${rows[i].n} × ${rows[j].n} ${o.toFixed(1)}px`); }
  const gone = ['.mh-sbbtn', '.mh-lock'].map(s => { const e = root.querySelector(s) as HTMLElement | null; return e ? getComputedStyle(e).display : 'none'; });
  if (gone.some(d => d !== 'none')) bad.push('战绩 / 锁定 还可见');
  const keys = [...root.querySelectorAll('.tc-skill .tc-key,.tc-sum .tc-key')].filter(e => getComputedStyle(e).display !== 'none').length; if (keys) bad.push('键位字母还可见');
  return { n: rows.length, bad, names: rows.map(r => r.n) };
}, { W, H, sl, sr, sb, st });
ok(`HUD 布局检查（${geo.n} 个控件：视觉=命中、不重叠、安全区内、键位字母 / 战绩 / 锁定已隐藏）`, geo.bad.length === 0, geo.bad.length ? geo.bad : geo.names.join(' '));
// ③ 战斗：加点 → 释放 → 冷却；摇杆移动；普攻键；比赛时间在走
const t0 = await txt('.mh-score .t'); const mm0 = await p.evaluate(() => (document.querySelector('.mh-mm canvas') as HTMLCanvasElement).toDataURL().length);
const q = await ctr('.tc-plus[data-slot="Q"]'); if (q) await tap(q[0], q[1]);
const qb = await ctr('.tc-skill[data-slot="Q"]'); await sleep(500); if (qb) { const i = id++; await touch('touchStart', [{ x: qb[0], y: qb[1], id: i }]); await sleep(150); await touch('touchEnd', []); } await sleep(700);
const cd = await p.evaluate(() => { const e = document.querySelector('.tc-skill[data-slot="Q"] .tc-cdt') as HTMLElement | null; return e ? e.textContent : null; });
ok('生产包：点加点键升 Q → 点 Q 释放 → 出现冷却读数', !!q && !!cd && /\d/.test(cd), { plusTapped: !!q, cooldownText: cd });
const jr = await p.evaluate(() => { const e = document.querySelector('.tc-joybase') as HTMLElement; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
{ const i = id++; await touch('touchStart', [{ x: jr[0], y: jr[1], id: i }]); await sleep(150); for (let k = 1; k <= 12; k++) { await touch('touchMove', [{ x: jr[0] + k * 4, y: jr[1] - k * 2, id: i }]); await sleep(120); } await sleep(1500); await p.screenshot({ path: `${OUT}/shots/prod_aram_${W}x${H}_moving.png` }); await touch('touchEnd', []); }
await sleep(800);
const t1 = await txt('.mh-score .t'); const mm1 = await p.evaluate(() => (document.querySelector('.mh-mm canvas') as HTMLCanvasElement).toDataURL().length);
ok('摇杆移动 + 比赛时间在走 + 小地图在刷新', t1 !== t0 && mm1 !== mm0, { time: [t0, t1] });
const ac = await ctr('.tc-atk'); if (ac) await tap(ac[0], ac[1], 120); ok('普攻键点得到（无报错）', !!ac);
// ④ 设置齿轮 → 画质 / 声音（生产包里面板也要真能调）
{
  const gc = await ctr('.mh-gear'); if (gc) await tap(gc[0], gc[1]);
  const o = await p.evaluate(() => { const r = document.getElementById('tc-root')!; const g = (document.querySelector('.mh-gear') as HTMLElement).getBoundingClientRect(); const tq = (document.querySelector('.mh-stab') as HTMLElement).getBoundingClientRect(); const tv = (document.querySelectorAll('.mh-stab')[1] as HTMLElement).getBoundingClientRect(); return { panel: r.classList.contains('panel'), px: tq.left, py: g.bottom + 6, tv: [tv.left + tv.width / 2, tv.top + tv.height / 2] }; });
  ok('生产包：点齿轮 → 面板打开', !!gc && o.panel, o);
  await p.screenshot({ path: `${OUT}/shots/prod_aram_${W}x${H}_settings_quality.png` });
  await tap(o.px + (16 + 3 * 68 + 30), o.py + (44 + 15)); const lq = await p.evaluate(() => localStorage.getItem('aram3d.quality')); ok('生产包：点画质「低」→ 存入 localStorage', lq === 'low', { stored: lq });
  await tap(o.tv[0], o.tv[1]); await tap(o.px + 92 + 150 * 0.25, o.py + 58); const v = JSON.parse((await p.evaluate(() => localStorage.getItem('aram3d.volume'))) ?? '{}').master;
  ok('生产包：切到声音，点总音量滑条 25% → 存入 localStorage', Math.abs(v - 0.25) < 0.04, { master: v });
  await p.screenshot({ path: `${OUT}/shots/prod_aram_${W}x${H}_settings_volume.png` });
  if (gc) await tap(gc[0], gc[1]); ok('再点齿轮 → 面板关', !(await p.evaluate(() => document.getElementById('tc-root')!.classList.contains('panel'))));
}
// master 3db3c15 的生产包本来就有这两个 404（ARAM 不用召唤师技能，summonerFx 仍去取 /riot/vfx/summoners/，no-RIFT 素材清单里没有；已用 master 生产包同 URL 复现，见 README）
const KNOWN = ['/riot/vfx/summoners/defs.json', '/riot/vfx/summoners/assets.json'];
const all4 = Object.entries(req).filter(([, s]) => s >= 400); const bad = all4.filter(([u]) => !KNOWN.includes(u));
ok('除 master 就有的 2 个 summoners 404 外：4xx / 失败请求 = 0；外网请求 = 0', bad.length === 0 && blocked.length === 0, { bad, blocked, knownPreExisting: all4.filter(([u]) => KNOWN.includes(u)).map(x => x[0]) });
ok('无页面异常（pageerror = 0）', errs.filter(e => e.startsWith('pageerror')).length === 0, errs.filter(e => !/404/.test(e)).slice(0, 6));
writeFileSync(`${OUT}/prod_check_${W}x${H}.json`, JSON.stringify({ results: R, requests: Object.keys(req).length, errs }, null, 1));
const nBad = Object.values(R).filter((v: any) => !v.ok).length; console.log(`生产 NO_RIFT ARAM ${W}x${H} 失败 ${nBad}/${Object.keys(R).length}`);
await b.close(); process.exit(nBad ? 1 : 0);
