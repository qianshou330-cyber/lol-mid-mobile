// 手机版 M1 触控自测（playwright 设备模拟 + CDP Input.dispatchTouchEvent 真实触摸事件；读 window.__game 的模拟状态做判定）。
// 用法：npx tsx tools/shots/m1_touch_test.ts <场景> [设备] [基址]（M2 回归：基址 http://127.0.0.1:4263，M1_OUT 指到 m2_hud）
//   场景：func（大乱斗功能）| rift（峡谷：回城 / 召唤师键）| portrait（竖屏提示）| desktop（桌面无触控层）| flow（从首页一路进对局打几分钟，可对生产包）
//   基址默认 http://127.0.0.1:4261（dev，需 __DEBUG_HOOKS__）；flow 可指向生产包静态服务器。
// 只连 127.0.0.1，其它主机一律拦截。输出：/workspace/share/aram3d/deploy/m1_touch/{shots,logs}/
import { chromium, devices, type Page, type CDPSession } from 'playwright-core';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';

const SCN = process.argv[2] ?? 'func'; const DEV = process.argv[3] ?? 'Pixel 7 landscape'; const BASE = process.argv[4] ?? 'http://127.0.0.1:4261';
const OUT = process.env.M1_OUT ?? '/workspace/share/aram3d/deploy/m1_touch'; mkdirSync(`${OUT}/shots`, { recursive: true }); mkdirSync(`${OUT}/logs`, { recursive: true });
const TAG = `${SCN}_${DEV.replace(/\s+/g, '_')}${process.env.M1_TAG ? '_' + process.env.M1_TAG : ''}`;
const results: { item: string; pass: boolean | null; evidence: any }[] = []; const lines: string[] = []; const errors: string[] = []; const blocked: string[] = [];
const t0 = Date.now(); const log = (s: string) => { const l = `[${((Date.now() - t0) / 1000).toFixed(1)}s] ${s}`; lines.push(l); console.log(l); };
const check = (item: string, pass: boolean | null, evidence: any) => { results.push({ item, pass, evidence }); log(`${pass === null ? '— ' : pass ? '通过' : '失败'} ${item} ${JSON.stringify(evidence)}`); };
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const desk = SCN === 'desktop';
const { defaultBrowserType: _d, ...dd } = (desk ? { viewport: { width: 1280, height: 720 } } : devices[DEV]) as any;
const ctx = await b.newContext({ ...dd, bypassCSP: /:(4261|4263)\b/.test(BASE) }); // dev 的 CSP 只放行 4230/4231/4235 的 HMR websocket；dev 自测时绕开 CSP，生产包不绕
const p = await ctx.newPage();
await p.route('**/*', r => { const u = new URL(r.request().url()); if (u.protocol === 'data:' || u.protocol === 'blob:' || u.hostname === '127.0.0.1') return r.continue(); blocked.push(r.request().url()); return r.abort(); });
p.on('pageerror', e => errors.push('pageerror: ' + e.message));
p.on('console', m => { if (m.type() === 'error') errors.push('console.error: ' + m.text().slice(0, 300)); });
p.on('response', r => { if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`); });
const cdp: CDPSession = await ctx.newCDPSession(p);
type Pt = { x: number; y: number; id: number };
const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', pts: Pt[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(q => ({ x: q.x, y: q.y, id: q.id, radiusX: 6, radiusY: 6, force: 1 })) });
const tap = async (x: number, y: number, hold = 70) => { await touch('touchStart', [{ x, y, id: 1 }]); await sleep(hold); await touch('touchEnd', []); await sleep(120); };
const shot = async (n: string) => { await p.screenshot({ path: `${OUT}/shots/${TAG}_${n}.png` }); log(`截图 ${TAG}_${n}.png`); };
const ctr = (sel: string) => p.evaluate(s => { const e = document.querySelector(s) as HTMLElement | null; return e ? [Number(e.dataset.cx), Number(e.dataset.cy), Number(e.dataset.r)] : null; }, sel) as Promise<[number, number, number] | null>;
const st = () => p.evaluate(() => {
  const g = (window as any).__game, P = g.player, W = g.world, T = (window as any).__gap7?.tgt;
  return { t: +W.time.toFixed(2), x: Math.round(P.x), z: Math.round(P.z), hp: Math.round(P.hp), mp: Math.round(P.mp), lvl: P.level, pts: P.points, ranks: P.spells.map((s: any) => s.rank), cds: P.spells.map((s: any) => +s.cd.toFixed(2)),
    target: P.target ? { kind: P.target.kind, id: P.target.id, name: P.target.name, hp: Math.round(P.target.hp) } : null, dest: P.dest ? P.dest.map(Math.round) : null, alive: P.alive, shop: g.state.shopOpen, ind: T?.active ?? null, shapes: T?.last?.shapes ?? null,
    recall: W.recall?.state(P)?.phase ?? null, gate: W.hexgates?.users.get(P.id)?.phase ?? null, phase: g.state.phase, scale: visualViewport?.scale ?? 1, iw: innerWidth };
});
const unitHp = (id: number) => p.evaluate(i => { const u = (window as any).__game.world.units.find((u: any) => u.id === i); return u ? { alive: u.alive, hp: Math.round(u.hp) } : null; }, id);
const scr = (x: number, z: number) => p.evaluate(([a, c]) => (window as any).__game.worldToScreen(a, c, 0), [x, z]) as Promise<{ x: number; y: number }>;
const nearestEnemy = (kinds: string[]) => p.evaluate(k => { const g = (window as any).__game, P = g.player, W = g.world; const es = W.units.filter((u: any) => u.alive && u.team !== P.team && k.includes(u.kind) && W.isVisibleTo(u, P.team)); es.sort((a: any, b: any) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z)); const u = es[0]; return u ? { id: u.id, kind: u.kind, x: u.x, z: u.z, d: Math.round(Math.hypot(u.x - P.x, u.z - P.z)) } : null; }, kinds);
const waitPhase = async (ph: string, sec: number) => { for (let i = 0; i < sec; i++) { const v = await p.evaluate(() => document.body.dataset.phase); if (v === ph) return true; await sleep(1000); } return false; };
const speed = (s: number) => p.evaluate(v => (window as any).__game.speed(v), s);
/** 拖动：从 a 开始，分 n 步移到 b，按住 hold 毫秒（另一根手指 other 保持不动一起发） */
async function drag(a: [number, number], bb: [number, number], id: number, n = 6, other: Pt[] = []) {
  await touch('touchStart', [...other, { x: a[0], y: a[1], id }]); await sleep(60);
  for (let i = 1; i <= n; i++) { await touch('touchMove', [...other, { x: a[0] + (bb[0] - a[0]) * i / n, y: a[1] + (bb[1] - a[1]) * i / n, id }]); await sleep(40); }
}
async function dirTo(x: number, z: number): Promise<[number, number]> { const g = await st(); const a = await scr(g.x, g.z), c = await scr(x, z); const L = Math.hypot(c.x - a.x, c.y - a.y) || 1; return [(c.x - a.x) / L, (c.y - a.y) / L]; }

async function enterGame(q: string) {
  await p.goto(`${BASE}/game.html?${q}`); const ok = await waitPhase('game', 180); log(`进入对局 ${ok} (${q})`); await sleep(4000); return ok;
}

async function func() {
  if (!await enterGame('champ=Ezreal&seed=1')) { check('进入对局', false, {}); return; }
  check('触控层已挂载', await p.evaluate(() => !!document.getElementById('tc-root') && getComputedStyle(document.getElementById('tc-root')!).display === 'block'), { ua: (await p.evaluate(() => navigator.userAgent)).slice(0, 60) });
  await shot('01_ingame');
  let s = await st(); log('开局 ' + JSON.stringify(s));
  // 加点
  for (const k of ['Q', 'W', 'E']) { const c = await ctr(`.tc-plus[data-slot=${k}]`); if (c) await tap(c[0], c[1]); }
  const s1 = await st(); check('「+」加点 Q/W/E', s1.ranks[0] > 0 && s1.ranks[1] > 0 && s1.ranks[2] > 0, { before: s.ranks, after: s1.ranks, pts: s1.pts });
  // 摇杆：往屏幕右边推 1.5 秒
  const jh = (await ctr('.tc-joybase'))!;
  await drag([jh[0], jh[1]], [jh[0] + jh[2] * 0.9, jh[1]], 2); await sleep(1500);
  const sm = await st(); await shot('02_joystick'); await touch('touchEnd', []); await sleep(400); const s2 = await st(); const a0 = await scr(s1.x, s1.z), a1 = await scr(sm.x, sm.z); // 同一时刻的镜头下比较（镜头跟随英雄）
  check('摇杆移动（向右推 → 屏幕上向右走）', Math.hypot(sm.x - s1.x, sm.z - s1.z) > 60 && a1.x - a0.x > 20, { from: [s1.x, s1.z], to: [sm.x, sm.z], screenDx: Math.round(a1.x - a0.x), screenDy: Math.round(a1.y - a0.y) });
  check('摇杆松开 → 停下', !s2.dest || (Math.hypot(s2.x - sm.x, s2.z - sm.z) < 200), { dest: s2.dest });
  // 双击 / 双指缩放
  const W0 = s2.iw; await tap(W0 / 2, 40, 40); await sleep(60); await tap(W0 / 2, 40, 40); await sleep(500);
  await touch('touchStart', [{ x: W0 / 2 - 30, y: 60, id: 7 }, { x: W0 / 2 + 30, y: 60, id: 8 }]); for (let i = 1; i <= 6; i++) { await touch('touchMove', [{ x: W0 / 2 - 30 - i * 25, y: 60, id: 7 }, { x: W0 / 2 + 30 + i * 25, y: 60, id: 8 }]); await sleep(40); } await touch('touchEnd', []); await sleep(500);
  const sz = await st(); check('双击、双指张开都不缩放', sz.scale === 1 && sz.iw === W0, { scale: sz.scale, innerWidth: sz.iw });
  const cmP = p.evaluate(`new Promise(res => { let n = 0, prevented = 0; window.addEventListener('contextmenu', e => { n++; if (e.defaultPrevented) prevented++; }); setTimeout(() => res({ n, prevented, sel: String(getSelection()) }), 1800); })`) as Promise<any>;
  // (长按在 evaluate 里等的同时发)
  await touch('touchStart', [{ x: W0 / 2, y: 80, id: 9 }]); await sleep(1200); await touch('touchEnd', []); const cm = await cmP;
  check('长按：没有菜单、没有选中文字', (cm.n === cm.prevented) && !cm.sel, cm);
  const nx = await p.evaluate(() => { const g = (window as any).__game; const n = g.world.nexus[g.player.team === 100 ? 200 : 100]; return [n.x, n.z]; }) as [number, number];
  const jc = (await ctr('.tc-joybase'))!, ab = (await ctr('.tc-atk'))!; let dir = await dirTo(nx[0], nx[1]);
  // Q 拖动瞄准（朝敌方方向）→ 施放
  const qb = (await ctr('.tc-skill[data-slot=Q]'))!;
  const sq0 = await st(); await drag([qb[0], qb[1]], [qb[0] + dir[0] * 80, qb[1] + dir[1] * 80], 4); await sleep(500); const sq1 = await st(); await shot('03_aim_Q');
  await touch('touchEnd', []); await sleep(500); const sq2 = await st();
  check('技能拖动瞄准：地面出原版指示器', sq1.ind === 'Q' && !!sq1.shapes?.length, { ind: sq1.ind, shapes: sq1.shapes });
  check('技能拖动松手：施放并进入冷却', sq0.cds[0] <= 0 && sq2.cds[0] > 0, { cdBefore: sq0.cds[0], cdAfter: sq2.cds[0], mp: [sq0.mp, sq2.mp] });
  // W 先拖出指示器，再拖到取消区 → 不施放
  const wb = (await ctr('.tc-skill[data-slot=W]'))!;
  const sw0 = await st(); await drag([wb[0], wb[1]], [wb[0] + dir[0] * 60, wb[1] + dir[1] * 60], 5); await sleep(300); const swa = await st();
  const cc = await p.evaluate(() => { const r = document.querySelector('.tc-cancel')!.getBoundingClientRect(); return [(r.left + r.right) / 2, (r.top + r.bottom) / 2, r.width]; });
  const w1 = [wb[0] + dir[0] * 60, wb[1] + dir[1] * 60];
  for (let i = 1; i <= 6; i++) { await touch('touchMove', [{ x: w1[0] + (cc[0] - w1[0]) * i / 6, y: w1[1] + (cc[1] - w1[1]) * i / 6, id: 5 }]); await sleep(40); }
  await sleep(300); const hot = await p.evaluate(() => document.querySelector('.tc-cancel')!.classList.contains('hot')); const swb = await st(); await shot('04_cancel_zone');
  await touch('touchEnd', []); await sleep(500); const sw1 = await st();
  check('拖到取消区松手：不施放', swa.ind === 'W' && hot && swb.ind === null && sw0.cds[1] <= 0 && sw1.cds[1] === sw0.cds[1] && sw1.mp >= sw0.mp, { indBeforeCancel: swa.ind, cancelHot: hot, indInCancel: swb.ind, cdBefore: sw0.cds[1], cdAfter: sw1.cds[1], mp: [sw0.mp, sw1.mp] });
  // 两指：左手摇杆往敌方推着走，右手同时拖 W 瞄准，松手施放
  const J: Pt = { x: jc[0] + dir[0] * jc[2] * 0.9, y: jc[1] + dir[1] * jc[2] * 0.9, id: 2 };
  await touch('touchStart', [{ x: jc[0], y: jc[1], id: 2 }]); await sleep(40); await touch('touchMove', [J]); await sleep(600);
  const m0 = await st(); await drag([wb[0], wb[1]], [wb[0] + dir[0] * 70, wb[1] + dir[1] * 70], 6, 6, [J]); await sleep(800); const m1 = await st(); await shot('05_two_finger');
  await touch('touchEnd', []); await sleep(500); const m2 = await st();
  check('两指同时：摇杆走着、同时拖 W 瞄准，松手施放', Math.hypot(m1.x - m0.x, m1.z - m0.z) > 30 && m1.ind === 'W' && m2.cds[1] > 0, { movedWhileAiming: Math.round(Math.hypot(m1.x - m0.x, m1.z - m0.z)), indDuring: m1.ind, wCdAfter: m2.cds[1] });
  // 点按自动施放 E（附近没敌人：朝面向闪）
  const eb = (await ctr('.tc-skill[data-slot=E]'))!; const se0 = await st(); await tap(eb[0], eb[1]); await sleep(500); const se1 = await st();
  check('点按技能：自动施放（E）', se0.cds[2] <= 0 && se1.cds[2] > 0, { cdBefore: se0.cds[2], cdAfter: se1.cds[2], pos: [[se0.x, se0.z], [se1.x, se1.z]] });
  // 商店
  const sb = (await ctr('.tc-shop'))!; await tap(sb[0], sb[1]); await sleep(1500); const ss1 = await st(); await shot('06_shop'); const sx = await p.evaluate(() => { const e = document.querySelector('#mh-shop.on [data-act=close]'); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }) as [number, number] | null; if (sx) await tap(sx[0], sx[1]); else await tap(sb[0], sb[1]); await sleep(600); const ss2 = await st(); // M2：手机商店盖住整屏，用商店右上角 × 关
  check('商店键：打开 / 关闭', ss1.shop === true && ss2.shop === false, { open: ss1.shop, closedAfterSecondTap: !ss2.shop });
  // 回城：大乱斗没有回城（recall.ts：!w.classic → 'off'），按钮置灰、按下无效果
  const rb = (await ctr('.tc-recall'))!; await tap(rb[0], rb[1]); await sleep(300); const sr = await st();
  check('回城键（大乱斗）：原版无回城，按下无效果', sr.recall === null, { recall: sr.recall });
  // 走回泉水附近，试传送门键
  const home = await p.evaluate(() => { const P = (window as any).__game.player; return P.spawn ?? [P.x, P.z]; }) as [number, number];
  let hd = await dirTo(home[0], home[1]); await speed(2); await drag([jc[0], jc[1]], [jc[0] + hd[0] * jc[2] * 0.9, jc[1] + hd[1] * jc[2] * 0.9], 2);
  for (let i = 0; i < 20; i++) { await sleep(500); if (await p.evaluate(() => document.querySelector('.tc-gate')?.classList.contains('on'))) break; }
  await touch('touchEnd', []); await speed(1);
  const gOn = await p.evaluate(() => document.querySelector('.tc-gate')?.classList.contains('on'));
  if (gOn) {
    const gc = (await ctr('.tc-gate'))!; const sg0 = await st(); await tap(gc[0], gc[1]); await speed(3); let gs = null as any; const seen = new Set<string>();
    for (let i = 0; i < 40; i++) { await sleep(400); gs = await st(); if (gs.gate) seen.add(gs.gate); if (gs.gate === 'travel') break; }
    for (let i = 0; i < 30; i++) { await sleep(400); const q = await st(); if (!q.gate) { gs = q; break; } } await speed(1);
    check('传送门键：泉水出门走同一个 cmdUseHexgate', seen.has('travel') && Math.hypot(gs.x - sg0.x, gs.z - sg0.z) > 1500, { phases: [...seen], from: [sg0.x, sg0.z], to: [gs.x, gs.z] });
  } else check('传送门键：泉水出门走同一个 cmdUseHexgate', false, { visible: gOn });
  // 摇杆走向敌方，直到附近有敌方小兵 / 英雄
  await speed(3); let met = null as any; dir = await dirTo(nx[0], nx[1]);
  await drag([jc[0], jc[1]], [jc[0] + dir[0] * jc[2] * 0.9, jc[1] + dir[1] * jc[2] * 0.9], 2);
  for (let i = 0; i < 120; i++) {
    await sleep(500); met = await nearestEnemy(['minion', 'champion']); if (met && met.d < 1400) break;
    if (i % 6 === 5) { dir = await dirTo(nx[0], nx[1]); await touch('touchMove', [{ x: jc[0] + dir[0] * jc[2] * 0.9, y: jc[1] + dir[1] * jc[2] * 0.9, id: 2 }]); }
  }
  await touch('touchEnd', []); await speed(1); await sleep(300); s = await st(); log('走到前线 ' + JSON.stringify({ pos: [s.x, s.z], t: s.t, enemy: met }));
  await shot('07_frontline');
  // 再打一会儿：摇杆 + 普攻 + 技能轮流，凑够 2–3 分钟游戏时间
  const lb = (await ctr('.tc-small:not(.tc-recall):not(.tc-gate):not(.tc-shop)'))!; const atk: any[] = [], lh: any[] = [];
  await speed(2); const tEnd = Math.max(150, (await st()).t + 60); let k = 0;
  while ((await st()).t < tEnd && (await st()).phase === 'game') {
    k++; const q = await st(); if (!q.alive) { await sleep(1000); continue; }
    const en = await nearestEnemy(['champion', 'minion']);
    const own = await p.evaluate(() => { const P = (window as any).__game.player; return P.hp / P.maxHp; });
    if (own < 0.35) { hd = await dirTo(home[0], home[1]); await drag([jc[0], jc[1]], [jc[0] + hd[0] * jc[2] * 0.9, jc[1] + hd[1] * jc[2] * 0.9], 2); await sleep(2500); await touch('touchEnd', []); continue; }
    if (en && en.d < 700) {
      // 普攻键按住：记下选中的目标和它前后的血量
      await touch('touchStart', [{ x: ab[0], y: ab[1], id: 3 }]); await sleep(300); const sa = await st(); await sleep(1500); await touch('touchEnd', []);
      if (sa.target) { const af = await unitHp(sa.target.id); atk.push({ t: sa.t, target: sa.target, after: af }); }
      const mm = await nearestEnemy(['minion']);
      if (mm && mm.d < 600) { await tap(lb[0], lb[1]); const sl = await st(); lh.push({ t: sl.t, nearestMinion: mm, target: sl.target }); } for (const sl2 of ['Q', 'W', 'E', 'R']) { const c = (await ctr(`.tc-skill[data-slot=${sl2}]`))!; const pl = await ctr(`.tc-plus[data-slot=${sl2}]`); if (pl && await p.evaluate(s3 => document.querySelector(`.tc-plus[data-slot=${s3}]`)!.classList.contains('on'), sl2)) await tap(pl[0], pl[1]); await tap(c[0], c[1]); } }
    else { const d2 = await dirTo(nx[0], nx[1]); await drag([jc[0], jc[1]], [jc[0] + d2[0] * jc[2] * 0.9, jc[1] + d2[1] * jc[2] * 0.9], 2); await sleep(2000); await touch('touchEnd', []); }
    if (k % 15 === 0) await shot(`09_play_${String(k).padStart(2, '0')}`);
  }
  const hitOk = atk.filter(a => a.after && (!a.after.alive || a.after.hp < a.target.hp));
  check('普攻键：按住选中敌人并打到（目标掉血 / 死亡）', hitOk.length > 0, { holds: atk.length, hits: hitOk.length, samples: hitOk.slice(0, 3) });
  check('补刀键：范围内有小兵就打小兵', lh.length ? lh.some(x => x.target?.kind === 'minion') : null, { taps: lh.length, samples: lh.slice(0, 3) });
  await speed(1); const sf = await st(); log('打完 ' + JSON.stringify(sf)); await shot('10_end_of_test');
  check('对局开头 2–3 分钟（游戏时间 ≥ 150 秒）', sf.t >= 150, { gameTime: sf.t, level: sf.lvl, alive: sf.alive });
}

async function rift() {
  if (!await enterGame('map=map11&champ=Ezreal&role=jungle&seed=1')) { check('进入峡谷对局', false, {}); return; }
  await shot('01_rift'); const s0 = await st();
  const sum = await p.evaluate(() => [...document.querySelectorAll('.tc-sum')].map(e => ({ slot: (e as HTMLElement).dataset.slot, icon: (e as HTMLElement).style.backgroundImage.slice(0, 80), empty: e.classList.contains('empty') })));
  check('召唤师键：峡谷打野位显示惩戒图标', sum.some(x => !x.empty && x.icon.includes('url')), sum);
  const fc = (await ctr('.tc-sum[data-slot=F]'))!; await tap(fc[0], fc[1]); await sleep(300);
  const tl = await p.evaluate(() => (window as any).__touch.log.slice(-3)); check('召唤师键点按：附近没有野怪 → 不施放（走 Summoners.cast 校验）', tl.some((x: string) => x.includes('召唤师 F → false')), tl);
  const jc = (await ctr('.tc-joybase'))!; await speed(2); await drag([jc[0], jc[1]], [jc[0], jc[1] - jc[2] * 0.9], 2); await sleep(3000); await touch('touchEnd', []); await sleep(500);
  const s1 = await st(); log('走出泉水 ' + JSON.stringify([s1.x, s1.z]));
  await p.evaluate(`(() => { const R = window.__game.world.recall; const c = R.cancel.bind(R); window.__rc = []; R.cancel = (u, why) => { window.__rc.push(why + '@' + window.__game.world.time.toFixed(2)); return c(u, why); }; })()`);
  const rb = (await ctr('.tc-recall'))!; await tap(rb[0], rb[1]); await sleep(400); const s2 = await st(); await shot('02_recall');
  let s3 = s2; for (let i = 0; i < 240; i++) { await sleep(500); s3 = await st(); if (!s3.recall) break; } // 按游戏时间等（峡谷在软件渲染下很慢），最多 2 分钟
  log('回城后 ' + JSON.stringify({ t0: s2.t, t1: s3.t, recall: s3.recall, pos: [s3.x, s3.z] }));
  log('回城打断记录 ' + JSON.stringify(await p.evaluate(`window.__rc`)));
  check('回城键（峡谷）：开始回城并回到泉水', s2.recall !== null && !s3.recall && Math.hypot(s3.x - s0.x, s3.z - s0.z) < Math.hypot(s1.x - s0.x, s1.z - s0.z) - 300, { state: s2.recall, start: [s0.x, s0.z], walked: [s1.x, s1.z], after: [s3.x, s3.z] });
  await speed(1); await shot('03_after_recall');
}

async function portrait() {
  await p.goto(`${BASE}/${/:(4261|4263)\b/.test(BASE) ? 'game.html' : ''}`); await sleep(10000);
  const vis = await p.evaluate(() => { const e = document.getElementById('tc-rotate'); return e ? getComputedStyle(e).display : 'none'; }); await shot('portrait');
  check('竖屏提示「请把手机横过来」', vis === 'flex', { display: vis, vp: await p.evaluate(() => [innerWidth, innerHeight]) });
}

async function desktop() {
  if (/:(4261|4263)\b/.test(BASE)) await enterGame('champ=Ezreal&seed=1'); else { await p.goto(`${BASE}/`); await sleep(15000); log('生产包首页（桌面视口，前端流程）'); }
  const r = await p.evaluate(() => ({ root: !!document.getElementById('tc-root'), rotate: !!document.getElementById('tc-rotate'), style: !!document.getElementById('tc-style'), vp: (document.querySelector('meta[name=viewport]') as HTMLMetaElement | null)?.content ?? null, coarse: matchMedia('(pointer: coarse)').matches, mtp: navigator.maxTouchPoints, touchHook: (window as any).__touch ?? null }));
  await shot('desktop'); check('桌面：没有触控层 / 样式 / viewport 改动', !r.root && !r.rotate && !r.style && r.touchHook === null, r);
}

/** 从首页一路进对局（只用触摸点按画布），再用触控层打几分钟。坐标：dev 下用 __game.flow 量，并存成 json 给生产包复用 */
async function flow() {
  const [innerW, innerH] = await p.evaluate(() => [innerWidth, innerHeight]);
  const dev = /:(4261|4263)\b/.test(BASE); const posFile = `${OUT}/logs/flow_pos_${DEV.replace(/\s+/g, '_')}.json`; const pos: Record<string, [number, number]> = dev ? {} : (existsSync(posFile) ? JSON.parse(readFileSync(posFile, 'utf8')) : {});
  const find = async (name: string, fn: string) => { if (dev) { const v = await p.evaluate(f => { const F = (window as any).__game.flow; return eval(f); }, fn); if (v) pos[name] = [Math.round(v.x), Math.round(v.y)]; } return pos[name]; };
  await p.goto(`${BASE}/${dev ? 'game.html' : ''}`); await sleep(15000); await shot('f01_home'); log('首页');
  let c = await find('guest', "F.button('游客')"); if (!c) { check('首页游客按钮', false, {}); return; } await tap(...c); await sleep(5000); await shot('f02_lobby');
  c = await find('find', "F.button('寻找对局')"); if (!c) { check('大厅寻找对局', false, {}); return; } await tap(...c); await sleep(9000); await shot('f03_ready');
  c = await find('accept', "F.button('接受！')"); if (c) { await tap(...c); } await sleep(6000); await shot('f04_select');
  c = await find('lock', "F.selPos('lock')"); await sleep(3000); if (c) await tap(...c); await sleep(1500); await shot('f05_locked'); log('选英雄锁定');
  if (dev) writeFileSync(posFile, JSON.stringify(pos));
  const ok = await waitPhase('game', 300); log('进入对局 ' + ok); check('从首页进入对局', ok, pos); if (!ok) return;
  await sleep(5000); await shot('f06_ingame');
  const has = await p.evaluate(() => getComputedStyle(document.getElementById('tc-root')!).display); check('生产 / dev 包里有触控层', has === 'block', { display: has });
  const jc = (await ctr('.tc-joybase'))!, ab = (await ctr('.tc-atk'))!;
  for (const k of ['Q', 'W', 'E']) { const pl = await ctr(`.tc-plus[data-slot=${k}]`); if (pl) await tap(pl[0], pl[1]); }
  const end = Date.now() + Number(process.env.M1_FLOW_SEC ?? 180) * 1000; let k = 0; const cdSeen: string[] = [];
  while (Date.now() < end) {
    k++; // 往右上推（大乱斗蓝方往右上是敌方），然后普攻 + 技能
    await drag([jc[0], jc[1]], [jc[0] + jc[2] * 0.65, jc[1] - jc[2] * 0.65], 2); await sleep(3000); await touch('touchEnd', []);
    await touch('touchStart', [{ x: ab[0], y: ab[1], id: 3 }]); await sleep(1500); await touch('touchEnd', []);
    for (const sl of ['Q', 'W', 'E', 'R']) { const pl = await p.evaluate(s3 => document.querySelector(`.tc-plus[data-slot=${s3}]`)!.classList.contains('on'), sl); if (pl) { const q = (await ctr(`.tc-plus[data-slot=${sl}]`))!; await tap(q[0], q[1]); } const c2 = (await ctr(`.tc-skill[data-slot=${sl}]`))!; await tap(c2[0], c2[1]); }
    const cds = await p.evaluate(() => [...document.querySelectorAll('.tc-skill .tc-cdt')].map(e => e.textContent)); if (cds.some(x => x)) cdSeen.push(`${k}:${cds.join(',')}`);
    if (k % 6 === 0) await shot(`f07_play_${String(k).padStart(2, '0')}`);
    if (await p.evaluate(() => document.body.dataset.phase) !== 'game') break;
  }
  await shot('f08_after'); check('触控施放后按钮上出现冷却秒数（DOM 读数，生产包无调试入口）', cdSeen.length > 0, cdSeen.slice(0, 6));
  // M2：手机 HUD 的金币框开商店、× 关；「战绩」开计分板、点一下关（只读 DOM，生产包也能跑）
  if (await p.evaluate(() => !!document.querySelector('#tc-root .mh-gold'))) {
    const rc = (sel: string) => p.evaluate(s2 => { const e = document.querySelector(s2); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, sel) as Promise<[number, number] | null>; // 按元素矩形取中心（手机 HUD 元素没有 data-cx）
    const g = (await rc('#tc-root .mh-gold'))!; await tap(g[0], g[1]); await sleep(1500); const so = await p.evaluate(() => getComputedStyle(document.getElementById('mh-shop')!).display); await shot('f09_m2_shop');
    const x = (await rc('#mh-shop [data-act=close]'))!; await tap(x[0], x[1]); await sleep(800); const sc = await p.evaluate(() => getComputedStyle(document.getElementById('mh-shop')!).display);
    const sb = (await rc('#tc-root .mh-sbbtn'))!; await tap(sb[0], sb[1]); await sleep(800); const b1 = await p.evaluate(() => getComputedStyle(document.querySelector('#tc-root .mh-sb')!).display); await shot('f10_m2_scoreboard');
    await tap(innerW / 2, innerH / 2); await sleep(800); const b2 = await p.evaluate(() => getComputedStyle(document.querySelector('#tc-root .mh-sb')!).display); await shot('f11_m2_hud');
    check('M2 手机 HUD：金币框开商店、× 关；「战绩」开计分板、点一下关', so === 'flex' && sc === 'none' && b1 === 'block' && b2 === 'none', { shopOpen: so, shopClosed: sc, sbOpen: b1, sbClosed: b2 });
  }
}

try { await ({ func, rift, portrait, desktop, flow } as Record<string, () => Promise<void>>)[SCN](); } catch (e) { errors.push('script: ' + String((e as Error).stack ?? e)); }
const errs = errors.filter(x => !/favicon/.test(x));
check('控制台没有报错 / 404 / 外网请求', errs.length === 0 && blocked.length === 0, { errors: errs.slice(0, 20), blocked: blocked.slice(0, 10) });
writeFileSync(`${OUT}/logs/${TAG}.json`, JSON.stringify({ scenario: SCN, device: DEV, base: BASE, at: new Date().toString(), results, errors: errs, blocked, log: lines }, null, 1));
writeFileSync(`${OUT}/logs/${TAG}.log`, lines.join('\n') + '\n');
console.log('RESULT', TAG, results.filter(r => r.pass === false).length ? 'HAS_FAIL' : 'ALL_PASS');
await b.close();
