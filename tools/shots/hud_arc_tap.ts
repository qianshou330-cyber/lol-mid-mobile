// T-31 gap hud_arc：新布局下的真实触摸点按自测（CDP Input.dispatchTouchEvent）。用法：npx tsx tools/shots/hud_arc_tap.ts <基址> <map12|map11> [输出 json]
// 检查：①点「加点 Q」键 → Q 升到 1 级、技能点 -1 ②点比分栏 → 计分板开 / 再点关 ③镜头解锁后「回到英雄」键出现，点它 → 重新锁定 ④点原「战绩 / 锁定」键位置不触发 ⑤点金币方块 → 商店开 ⑥摇杆区按住拖动 → 英雄移动指令 ⑦普攻键 / 技能键点得到（note 日志）
import { chromium, devices } from 'playwright-core';
import { writeFileSync } from 'node:fs';
const BASE = process.argv[2] ?? 'http://127.0.0.1:4264', MAP = process.argv[3] ?? 'map12', OUT = process.argv[4];
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await b.newContext({ viewport: { width: 852, height: 393 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, userAgent: devices['iPhone 14'].userAgent, bypassCSP: true });
await ctx.addInitScript('window.__name = (f) => f;'); const p = await ctx.newPage(); const cdp = await ctx.newCDPSession(p);
await cdp.send('Emulation.setSafeAreaInsetsOverride' as any, { insets: { top: 0, right: 62, bottom: 21, left: 62 } } as any);
let id = 1; const touch = (type: string, pts: any[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(q => ({ x: q.x, y: q.y, id: q.id, radiusX: 4, radiusY: 4, force: 1 })) } as any);
const tap = async (x: number, y: number, hold = 80) => { const i = id++; await touch('touchStart', [{ x, y, id: i }]); await sleep(hold); await touch('touchEnd', []); await sleep(250); };
const ctr = (sel: string) => p.evaluate(s => { const e = document.querySelector(s) as HTMLElement | null; if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, sel) as Promise<number[] | null>;
const ev = <T>(f: () => T) => p.evaluate(f) as Promise<T>;
await p.goto(`${BASE}/game.html?map=${MAP}&seed=1&champ=Ashe&fog=0&sum=default`, { timeout: 600000 });
for (let i = 0; i < 240; i++) { if (await p.evaluate(() => document.body.dataset.phase) === 'game') break; await sleep(1000); }
await sleep(3000);
await p.evaluate(() => { const G = (window as any).__game, w = G.world, P = G.player; P.manualLevel = true; P.points = 1; for (const u of w.units) if (u.kind === 'champion' && u !== P) { u.controlled = true; w.cmdStop(u); } });
await sleep(800);
const R: Record<string, any> = {}; const ok = (k: string, v: boolean, extra?: any) => { R[k] = { ok: v, ...(extra !== undefined ? { v: extra } : {}) }; console.log((v ? '✓ ' : '✗ ') + k + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); };
// ① 加点 Q
const rk0 = await ev(() => (window as any).__game.player.spells[0].rank); const pt0 = await ev(() => (window as any).__game.player.points);
const q = await ctr('.tc-plus[data-slot="Q"]'); if (q) await tap(q[0], q[1]);
const rk1 = await ev(() => (window as any).__game.player.spells[0].rank); const pt1 = await ev(() => (window as any).__game.player.points);
ok('点「加点 Q」→ Q 升级', !!q && rk1 === rk0 + 1 && pt1 === pt0 - 1, { rank: [rk0, rk1], points: [pt0, pt1] });
// ② 点比分栏开 / 关计分板
const sc = await ctr('.mh-score'); if (sc) await tap(sc[0], sc[1]); const s1 = await ev(() => (window as any).__game.state.scoreboard); if (sc) await tap(sc[0], sc[1]); const s2 = await ev(() => (window as any).__game.state.scoreboard);
ok('点比分栏 → 计分板开，再点 → 关', !!sc && s1 === true && s2 === false, { open: s1, afterSecond: s2 });
// ③ 解锁 → 回到英雄键
const lk0 = await ev(() => (window as any).__game.cam.locked); await ev(() => { (window as any).__game.cam.locked = false; }); await sleep(600);
const fl = await ctr('.mh-follow'); const vis = await ev(() => getComputedStyle(document.querySelector('.mh-follow') as HTMLElement).display !== 'none');
if (fl && vis) await tap(fl[0], fl[1]); const lk1 = await ev(() => (window as any).__game.cam.locked);
ok('默认锁定；解锁后「回到英雄」出现，点它 → 重新锁定', lk0 === true && vis && lk1 === true, { defaultLocked: lk0, chipVisible: vis, relocked: lk1 });
// ④ 原战绩 / 锁定位置：这两个 DOM 元素不可见，点原位置（旧布局 战绩键约 x=W-U 处）不应触发任何东西
const before = await ev(() => ({ sb: (window as any).__game.state.scoreboard, lk: (window as any).__game.cam.locked }));
await tap(560, 76); await tap(610, 76); const after = await ev(() => ({ sb: (window as any).__game.state.scoreboard, lk: (window as any).__game.cam.locked }));
ok('点原「战绩 / 锁定」位置无反应', JSON.stringify(before) === JSON.stringify(after), { before, after });
// ⑤ 金币 → 商店
const gd = await ctr('.mh-gold'); if (gd) await tap(gd[0], gd[1]); const shop = await ev(() => document.getElementById('mh-shop')?.classList.contains('on') ?? false);
ok('点金币方块 → 商店打开', !!gd && shop, { shop });
if (shop) { const cl = await p.evaluate(() => { const e = document.querySelector('#mh-shop .bt.x') as HTMLElement | null; if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }); if (cl) await tap(cl[0], cl[1]); await sleep(300); }
// ⑥ 摇杆
const px0 = await ev(() => { const P = (window as any).__game.player; return [P.x, P.z]; });
{ const i = id++; await touch('touchStart', [{ x: 150, y: 270, id: i }]); await sleep(120); for (let k = 1; k <= 6; k++) { await touch('touchMove', [{ x: 150 + k * 10, y: 270, id: i }]); await sleep(80); } await sleep(500); const px1 = await ev(() => { const P = (window as any).__game.player; return [P.x, P.z, P.hasOwnProperty('order') ? 1 : 0]; }); await touch('touchEnd', []); await sleep(300);
  ok('摇杆区拖动 → 英雄移动', Math.hypot(px1[0] - px0[0], px1[1] - px0[1]) > 30, { moved: Math.round(Math.hypot(px1[0] - px0[0], px1[1] - px0[1])) }); }
// ⑦ 普攻键 / 技能键 / 回城键（点得到：note 日志里有记录）
const logN = () => ev(() => ((window as any).__touch.log as string[]).length);
for (const [nm, sel] of [['普攻', '.tc-atk'], ['Q', '.tc-skill[data-slot="Q"]'], ['W', '.tc-skill[data-slot="W"]'], ['E', '.tc-skill[data-slot="E"]'], ['R', '.tc-skill[data-slot="R"]'], ['补刀', '.tc-cs'], ['召唤师 D', '.tc-sum[data-slot="D"]'], ['召唤师 F', '.tc-sum[data-slot="F"]'], ['回城', '.tc-recall']] as const) {
  const c = await ctr(sel); const n0 = await logN(); if (c) await tap(c[0], c[1], 120); const n1 = await logN(); const last = await ev(() => { const l = (window as any).__touch.log as string[]; return l[l.length - 1] ?? ''; });
  ok(`点 ${nm} 键有响应（touch 日志 +${n1 - n0}）`, !!c && n1 > n0, last.slice(0, 60));
}
// 点圆环边缘（命中区 = 视觉圆：技能外圈暗色晕也算）：Q 键外圈上点一下
{ const q2 = await p.evaluate(() => { const e = document.querySelector('.tc-skill[data-slot="W"]') as HTMLElement; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.width / 2]; }); const n0 = await logN(); await tap(q2[0] - q2[2] * 0.9, q2[1], 120); const n1 = await logN(); ok('点技能外圈暗色晕（0.9r 处）也算命中', n1 > n0, { dn: n1 - n0 }); }
// ⑧ T-31 第二阶段：设置齿轮 → 画质 / 声音面板（WebGL 面板，手机上要真能调；默认值和 localStorage 沿用现有）
{
  const lsq0 = await ev(() => localStorage.getItem('aram3d.quality')), lsv0 = await ev(() => localStorage.getItem('aram3d.volume'));
  ok('设置默认值未被改动（进局时 localStorage 无画质 / 声音设置）', lsq0 === null && lsv0 === null, { quality: lsq0, volume: lsv0 });
  const geom = () => p.evaluate(() => {
    const G = (window as any).__game; const R = (window as any).__touch.mobile.desktopRects(); const U = G.ui; const root = document.getElementById('tc-root')!;
    const cv = (r: number[]) => { const a = U.uiToClient(r[0], r[1]), b = U.uiToClient(r[0] + r[2], r[1] + r[3]); return [a[0], a[1], b[0] - a[0], b[1] - a[1]]; };
    const dom = (sel: string) => { const e = root.querySelector(sel) as HTMLElement | null; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, shown: getComputedStyle(e).display !== 'none' }; };
    return { qp: cv(R.qp), vol: cv(R.vol), gear: dom('.mh-gear'), tabQ: dom('.mh-stab:nth-of-type(1)'), tabs: [...root.querySelectorAll('.mh-stab')].map(e => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, on: e.classList.contains('on'), shown: getComputedStyle(e).display !== 'none', t: e.textContent }; }), panelCls: root.classList.contains('panel'), ctl: (() => { const e = root.querySelector('.tc-atk') as HTMLElement; return getComputedStyle(e).visibility; })(), hit: (x: number, y: number) => 0 };
  });
  const g0 = await geom(); ok('关着时：切换键不显示、触控键可见', g0.tabs.every(t => !t.shown) && !g0.panelCls && g0.ctl === 'visible', { tabs: g0.tabs.map(t => t.shown), panel: g0.panelCls });
  const gc = await ctr('.mh-gear'); if (gc) await tap(gc[0], gc[1]);
  const g1 = await geom(); ok('点齿轮 → 画质面板开、切换键出现、触控键让位', !!gc && g1.panelCls && g1.tabs.every(t => t.shown) && g1.tabs[0].on && !g1.tabs[1].on && g1.ctl === 'hidden', { panel: g1.panelCls, tabs: g1.tabs.map(t => `${t.t}${t.on ? '*' : ''}`), ctl: g1.ctl });
  // 面板矩形在安全区内、不压齿轮 / 切换键（视觉 = 命中：面板就是 WebGL 命中矩形）
  { const W = 852, H = 393, [sl, sr, sb] = [62, 62, 21]; const r = g1.qp; const inS = r[0] >= sl && r[0] + r[2] <= W - sr && r[1] >= 0 && r[1] + r[3] <= H - sb; const ovl = [g1.gear!, ...g1.tabs].filter(d => d.x < r[0] + r[2] && d.x + d.w > r[0] && d.y < r[1] + r[3] && d.y + d.h > r[1]).length;
    ok('画质面板在安全区内且不压齿轮 / 切换键', inS && ovl === 0, { rect: r.map(v => Math.round(v)), overlaps: ovl }); }
  await p.screenshot({ path: (OUT ?? '/tmp/x.json').replace(/logs\/.*$/, `shots/p2_settings_quality_${MAP}.png`) });
  // 点「低」按钮（第 4 个：x+16+3*68+30, y+44+15；面板坐标 = 屏幕坐标换算后的矩形，宽 300 对应 g.qp[2]）
  { const [x, y, w] = g1.qp; const k = w / 300; await tap(x + (16 + 3 * 68 + 30) * k, y + (44 + 15) * k); const lq = await ev(() => localStorage.getItem('aram3d.quality'));
    ok('手机上点画质「低」→ 生效并存入 localStorage', lq === 'low', { stored: lq }); }
  const tv = g1.tabs[1]; await tap(tv.x + tv.w / 2, tv.y + tv.h / 2);
  const g2 = await geom(); ok('点「声音」切换键 → 声音面板开、画质面板关', g2.tabs[1].on && !g2.tabs[0].on && g2.panelCls, { tabs: g2.tabs.map(t => `${t.t}${t.on ? '*' : ''}`) });
  { const W = 852, H = 393, [sl, sr, sb] = [62, 62, 21]; const r = g2.vol; const inS = r[0] >= sl && r[0] + r[2] <= W - sr && r[1] >= 0 && r[1] + r[3] <= H - sb; ok('声音面板在安全区内', inS, { rect: r.map(v => Math.round(v)) }); }
  await p.screenshot({ path: (OUT ?? '/tmp/x.json').replace(/logs\/.*$/, `shots/p2_settings_volume_${MAP}.png`) });
  // 总音量滑条：点 25%；再拖到 75%（tx = x+92，宽 150，第 1 条 ry = y+50，中心 y+50+8）
  { const [x, y, w] = g2.vol; const k = w / 300; const ty = y + (50 + 8) * k, tx = x + 92 * k, tw = 150 * k;
    await tap(tx + tw * 0.25, ty); const v1 = JSON.parse((await ev(() => localStorage.getItem('aram3d.volume'))) ?? '{}').master;
    ok('手机上点声音滑条 25% → 总音量 ≈ 0.25 并存入 localStorage', Math.abs(v1 - 0.25) < 0.04, { master: v1 });
    const i = id++; await touch('touchStart', [{ x: tx + tw * 0.25, y: ty, id: i }]); await sleep(100); for (let j = 1; j <= 5; j++) { await touch('touchMove', [{ x: tx + tw * (0.25 + 0.1 * j), y: ty, id: i }]); await sleep(60); } await touch('touchEnd', []); await sleep(300);
    const v2 = JSON.parse((await ev(() => localStorage.getItem('aram3d.volume'))) ?? '{}').master; ok('拖动滑条到 75% → 总音量 ≈ 0.75', Math.abs(v2 - 0.75) < 0.04, { master: v2 }); }
  const gc2 = await ctr('.mh-gear'); if (gc2) await tap(gc2[0], gc2[1]);
  const g3 = await geom(); ok('再点齿轮 → 面板关、切换键藏、触控键恢复', !g3.panelCls && g3.tabs.every(t => !t.shown) && g3.ctl === 'visible', { panel: g3.panelCls });
  const q0 = await ctr('.tc-plus[data-slot="W"]'); void q0; const aN = await logN(); const ac = await ctr('.tc-atk'); if (ac) await tap(ac[0], ac[1], 120); ok('关面板后普攻键仍有响应', (await logN()) > aN);
}
// ⑨ T-31 hud_fix2：补刀键只选低血量敌方小兵（现有 pickLastHitTarget：射程+slack 内血量最低的小兵/野怪，不判断能否一刀击杀）；峡谷点插眼走现有 touchWard
{
  let spawned: any = null;
  for (let i = 0; i < 8; i++) {
    spawned = await ev(() => { const w = (window as any).__game.world; const n = w.units.filter((u: any) => u.kind === 'minion' && u.team !== (window as any).__game.player.team && u.alive).length; if (n < 2) w.nextWaveAt = Math.min(w.nextWaveAt, w.time); return { n, time: +w.time.toFixed(1) }; });
    if (spawned.n >= 2) break; await sleep(900);
  }
  const st = await ev(() => {
    const G = (window as any).__game, w = G.world, P = G.player;
    const mins = w.units.filter((u: any) => u.kind === 'minion' && u.team !== P.team && u.alive);
    const champs = w.units.filter((u: any) => u.kind === 'champion' && u.team !== P.team && u.alive);
    if (mins.length < 2) return { ok: false, n: mins.length };
    // 把人挪到两侧水晶中间，避免泉眼攻击立刻打死敌方小兵
    const n1 = w.nexus?.[100] ?? w.shrine?.[100], n2 = w.nexus?.[200] ?? w.shrine?.[200];
    let mx = n1 && n2 ? (n1.x + n2.x) / 2 : P.x, mz = n1 && n2 ? (n1.z + n2.z) / 2 : P.z;
    if (w.nav?.nearestWalkable) { const c = w.nav.nearestWalkable(mx, mz); if (c >= 0) { const p = w.nav.center(c); mx = p[0]; mz = p[1]; } }
    P.x = P.px = mx; P.z = P.pz = mz; w.cmdStop(P);
    const place = (u: any, dx: number, hp: number) => { u.x = u.px = mx + dx; u.z = u.pz = mz; u.hp = hp; u.maxHp = Math.max(u.maxHp || 0, 500); u.controlled = true; u.invuln = false; w.cmdStop(u); };
    const a = mins[0], b = mins[1]; place(a, 180, 20); place(b, 220, 400);
    if (champs[0]) { const c = champs[0]; c.x = c.px = mx + 140; c.z = c.pz = mz; c.controlled = true; w.cmdStop(c); }
    return { ok: true, low: a.id, high: b.id, champ: champs[0]?.id ?? null, lowHp: a.hp, highHp: b.hp, at: [Math.round(mx), Math.round(mz)] };
  });
  ok('补刀测试：附近摆了两只敌方小兵（低血 / 满血）', !!st && st.ok, { spawned, st });
  const lh = await ctr('.tc-cs'); const n0 = await logN(); if (lh) await tap(lh[0], lh[1], 120); await sleep(400);
  const after = await ev(() => { const G = (window as any).__game, P = G.player, l = (window as any).__touch.log as string[]; return { tid: P.target?.id ?? null, tkind: P.target?.kind ?? null, last: l[l.length - 1] ?? '', n: l.length }; });
  ok('点补刀键 → 只对低血量敌方小兵下普攻指令', !!lh && !!st?.ok && after.tid === st.low && after.tkind === 'minion' && after.n > n0, { target: after.tid, kind: after.tkind, want: st?.low, last: String(after.last).slice(0, 80) });
}
if (MAP === 'map11') {
  const w0 = await ev(() => { const w = (window as any).__game.world, P = (window as any).__game.player; return { wards: w.units.filter((u: any) => u.kind === 'ward' && u.alive).length, slot: w.wards?.trinketState(P)?.slot ?? null, charges: w.wards?.trinketState(P)?.charges ?? 0 }; });
  const wr = await ctr('.tc-ward[data-ward="trinket"]'); const n0 = await logN(); if (wr) await tap(wr[0], wr[1], 120); await sleep(500);
  const w1 = await ev(() => { const w = (window as any).__game.world, P = (window as any).__game.player, l = (window as any).__touch.log as string[]; return { wards: w.units.filter((u: any) => u.kind === 'ward' && u.alive).length, last: l[l.length - 1] ?? '', n: l.length, charges: w.wards?.trinketState(P)?.charges ?? 0 }; });
  ok('峡谷：点插眼键走现有饰品/守卫指令（日志含「饰品 trinket」）', !!wr && w1.n > n0 && /饰品 trinket/.test(String(w1.last)), { before: w0, after: { wards: w1.wards, charges: w1.charges, last: String(w1.last).slice(0, 80) } });
}
if (OUT) writeFileSync(OUT, JSON.stringify(R, null, 1));
const bad = Object.entries(R).filter(([, v]) => !v.ok).length; console.log(`${MAP} 失败 ${bad}/${Object.keys(R).length}`);
await b.close();
