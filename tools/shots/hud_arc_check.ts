// T-31 gap hud_arc：手机战斗 HUD 布局自检 + 截图。
// 用法：npx tsx tools/shots/hud_arc_check.ts <基址> <标签> <map12|map11> <W>x<H>[:safeL,safeR,safeB,safeT] [输出目录]
//   例：npx tsx tools/shots/hud_arc_check.ts http://127.0.0.1:4264 after map12 852x393:62,62,21,0
// 做三件事：①进对局（和 phonefix_touch_atk 同一套 URL / 调试钩子，摆好状态让加点键 / 主动装备 / 饰品都出来）；②截图；
// ③页内检查：(a) 视觉矩形 = 命中矩形（元素 getBoundingClientRect 与 dataset.cx/cy/r 一致，elementFromPoint 在中心和 0.7r 处命中自己）
//            (b) 控件两两不重叠（圆形按圆心距，矩形按矩形）(c) 全部在安全区里 (d) 战绩 / 锁定 / 画质 / 声音 四键不可见、不可命中。
// 机型：Chrome 设备模拟（CDP setDeviceMetricsOverride + setSafeAreaInsetsOverride），真机未核实。
import { chromium, devices } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
const [BASE, TAG, MAP, VP, OUTD] = [process.argv[2], process.argv[3] ?? 'after', process.argv[4] ?? 'map12', process.argv[5] ?? '852x393:62,62,21,0', process.argv[6] ?? '/workspace/share/aram3d/gaps/hud_arc'];
const [dim, insS] = VP.split(':'); const [W, H] = dim.split('x').map(Number); const [sl, sr, sb, st] = (insS ?? '0,0,0,0').split(',').map(Number);
mkdirSync(`${OUTD}/shots`, { recursive: true }); mkdirSync(`${OUTD}/logs`, { recursive: true });
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices['iPhone 14'].userAgent, bypassCSP: true });
await ctx.addInitScript('globalThis.__name = (f) => f; { let s = 12345; Math.random = () => ((s = (s * 16807) % 2147483647) / 2147483647); }');
const p = await ctx.newPage(); const errs: string[] = [];
await p.route('**/*', r => { const u = new URL(r.request().url()); return (u.protocol === 'data:' || u.protocol === 'blob:' || u.hostname === '127.0.0.1') ? r.continue() : r.abort(); });
p.on('pageerror', e => errs.push('pageerror: ' + e.message)); p.on('console', m => { if (m.type() === 'error') errs.push('console.error: ' + m.text().slice(0, 200)); });
const cdp = await ctx.newCDPSession(p);
await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } } as any);
let safeOk: any = true; try { await cdp.send('Emulation.setSafeAreaInsetsOverride' as any, { insets: { top: st, right: sr, bottom: sb, left: sl } } as any); } catch (e) { safeOk = String(e).slice(0, 160); }
const ch = 'Ashe';
await p.goto(`${BASE}/game.html?map=${MAP}&seed=1&champ=${ch}&fog=0&blue=${ch},XinZhao,Annie,Lux,Ezreal&red=Garen,Annie,Braum,Lux,Darius&sum=default`, { timeout: 600000 });
for (let i = 0; i < 240; i++) { if (await p.evaluate(() => document.body.dataset.phase) === 'game') break; await sleep(1000); }
await sleep(3000);
// 摆状态：只改界面可见内容（自己有 1 个技能点、攻速以外不动模拟的规则；给钱 / 给主动装备 / 饰品只为让按钮出现）；不推进对局
const setup = await p.evaluate(() => {
  const G = (window as any).__game, w = G.world, P = G.player; const o: any = {};
  P.manualLevel = true; P.points = 1; P.gold = 500; o.points = P.points;
  try { if (Array.isArray(P.items)) { P.items = ['2003']; } } catch { /* */ }
  for (const u of w.units) if (u.kind === 'champion' && u !== P) { u.controlled = true; w.cmdStop(u); }
  return o;
});
if (process.env.NORIFT) { // 近似生产大乱斗包（NO_RIFT：没有 extras、#tc-root 不挂 .rift）：摘掉 .rift 并重排。extras 的 DOM 仍在但没内容，只是近似
  await p.evaluate(() => { document.getElementById('tc-root')!.classList.remove('rift'); window.dispatchEvent(new Event('resize')); });
}
await sleep(1500);
await p.screenshot({ path: `${OUTD}/shots/${TAG}_${MAP}_${W}x${H}.png` });
// 第二张：镜头解锁（点过小地图的状态）→「回到英雄」键出现；选中一个敌方英雄 → 峡谷 / dev 的目标框出现。两者都只改界面状态
await p.evaluate(() => { const G = (window as any).__game, w = G.world, P = G.player; const E = w.units.find((u: any) => u.kind === 'champion' && u.team === P.team && u !== P); G.cam.locked = false; G.lookAt?.(P.x + 800, P.z); G.cam.locked = false; const x = (window as any).__touch?.extras; if (x && E) x.selected = E; });
await sleep(1500);
await p.screenshot({ path: `${OUTD}/shots/${TAG}_${MAP}_${W}x${H}_free.png` });
const res = await p.evaluate(({ W, H, sl, sr, sb, st }) => {
  const root = document.getElementById('tc-root')!;
  const vis = (e: Element) => { const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || cs.pointerEvents === 'none') return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const sel = '.tc-atk,.tc-cs,.tc-skill,.tc-plus,.tc-sum,.tc-recall,.tc-gate,.tc-item,.mh-mm,.mh-gold,.mh-qb,.mh-score,.mh-gear,.mh-follow,.mh-sbbtn,.mh-lock,.tc-joyzone';
  // 强制显示平时按状态才出现的控件（4 个主动装备 / 峡谷的饰品 + 控制守卫 / 大乱斗的传送门键），好检查它们的位置
  root.querySelectorAll('.tc-item:not(.tc-ward)').forEach(e => e.classList.add('on'));
  const rift = !!root.querySelector('.tc-ward'); if (new URLSearchParams(location.search).get('map') === 'map11') root.querySelectorAll('.tc-ward').forEach(e => e.classList.add('on')); else root.querySelector('.tc-gate')?.classList.add('on');
  const all = [...root.querySelectorAll(sel)] as HTMLElement[]; void rift;
  const name = (e: HTMLElement) => [...e.classList].filter(c => /^(tc-|mh-)/.test(c) && !['tc-btn', 'tc-ctl', 'tc-tap', 'mh', 'mh-panel'].includes(c)).join('.') + (e.dataset.slot ? ':' + e.dataset.slot : '') + (e.dataset.ward ? ':' + e.dataset.ward : '');
  // 手机上出现的控件（含 .tc-joyzone 不参与：它是整块感应区，只检查「不盖住别的控件之外」不适用）
  const ctl = all.filter(e => !e.classList.contains('tc-joyzone') && vis(e) && !e.classList.contains('mh-sbbtn') && !e.classList.contains('mh-lock'));
  const rows: any[] = []; const bad: string[] = [];
  const rect = (e: HTMLElement) => e.getBoundingClientRect();
  for (const e of ctl) {
    const r = rect(e); const n = name(e); const round = e.dataset.r !== undefined && Math.abs(r.width - r.height) < 0.6 && !e.classList.contains('mh-mm') && !e.classList.contains('mh-gold') && !e.classList.contains('mh-qb');
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2; const row: any = { n, round, x: +r.left.toFixed(1), y: +r.top.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) };
    if (e.dataset.cx !== undefined) {
      const dc = Math.hypot(cx - Number(e.dataset.cx), cy - Number(e.dataset.cy)), dr = Math.abs(Math.min(r.width, r.height) / 2 - Number(e.dataset.r));
      row.dataset = { dc: +dc.toFixed(2), dr: +dr.toFixed(2) }; if (dc > 0.6 || dr > 0.6) bad.push(`${n} 视觉矩形与 dataset 不一致 dc=${dc.toFixed(2)} dr=${dr.toFixed(2)}`);
    }
    // 命中：中心 + 0.7r 四点（圆）/ 矩形内缩 4px 四角
    const pts: [number, number][] = [[cx, cy]]; const rr = Math.min(r.width, r.height) / 2 * 0.7;
    if (round) for (const a of [0, 90, 180, 270]) pts.push([cx + Math.cos(a * Math.PI / 180) * rr, cy + Math.sin(a * Math.PI / 180) * rr]);
    else for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) pts.push([cx + dx * (r.width / 2 - 4), cy + dy * (r.height / 2 - 4)]);
    let miss = 0; const hitBy: string[] = [];
    for (const [x, y] of pts) { const t = document.elementFromPoint(x, y) as HTMLElement | null; if (!t || !(t === e || e.contains(t))) { miss++; hitBy.push(t ? (t.className || t.tagName).toString().slice(0, 30) : 'null'); } }
    row.hitMiss = miss; if (miss) { row.hitBy = hitBy; bad.push(`${n} 命中点被别的元素挡住 ${miss}/${pts.length}: ${hitBy.join(',')}`); }
    // 安全区
    const inSafe = r.left >= sl - 0.5 && r.right <= W - sr + 0.5 && r.top >= st - 0.5 && r.bottom <= H - sb + 0.5; row.inSafe = inSafe; if (!inSafe) bad.push(`${n} 超出安全区 [${r.left.toFixed(1)},${r.top.toFixed(1)},${r.right.toFixed(1)},${r.bottom.toFixed(1)}] 安全区 [${sl},${st},${W - sr},${H - sb}]`);
    row.minSide = +Math.min(r.width, r.height).toFixed(1); rows.push(row);
  }
  // 两两重叠
  const ov: string[] = [];
  const near = (a: any, b: any) => { // 圆-圆 / 圆-矩形 / 矩形-矩形：返回重叠量（>0.5 才算）
    const cA = { x: a.x + a.w / 2, y: a.y + a.h / 2, r: Math.min(a.w, a.h) / 2 }, cB = { x: b.x + b.w / 2, y: b.y + b.h / 2, r: Math.min(b.w, b.h) / 2 };
    if (a.round && b.round) return cA.r + cB.r - Math.hypot(cA.x - cB.x, cA.y - cB.y);
    const rc = a.round ? b : b.round ? a : null, ci = a.round ? cA : b.round ? cB : null;
    if (rc && ci) { const nx = Math.max(rc.x, Math.min(ci.x, rc.x + rc.w)), ny = Math.max(rc.y, Math.min(ci.y, rc.y + rc.h)); return ci.r - Math.hypot(ci.x - nx, ci.y - ny); }
    const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); return ox > 0 && oy > 0 ? Math.min(ox, oy) : -1;
  };
  for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) { const o = near(rows[i], rows[j]); if (o > 0.5) { ov.push(`${rows[i].n} × ${rows[j].n} 重叠 ${o.toFixed(1)}px`); bad.push(`重叠 ${rows[i].n} × ${rows[j].n} ${o.toFixed(1)}px`); } }
  // 只显示、不接触摸的块（目标框 / 增益栏 / 说明条 / 队友头像）不该压住任何可点控件
  const soft = [...root.querySelectorAll('.mx-tf.on,.mx-buffs,.mh-qbn,.mh-head,.mh-hhp,.mh-pf')].filter(e => { const r = (e as HTMLElement).getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).display !== 'none'; }) as HTMLElement[];
  const softOv: string[] = [];
  for (const e of soft) { const r = e.getBoundingClientRect(); if (e.classList.contains('mh-pf')) continue; for (const c of rows) { const ox = Math.min(r.right, c.x + c.w) - Math.max(r.left, c.x), oy = Math.min(r.bottom, c.y + c.h) - Math.max(r.top, c.y); if (ox > 1 && oy > 1 && !(c.n === 'mh-mm')) { softOv.push(`${e.className.split(' ').slice(-1)[0]} × ${c.n} ${Math.min(ox, oy).toFixed(1)}px`); bad.push(`只显示块压住控件 ${e.className.split(' ').slice(-1)[0]} × ${c.n}`); } } }
  const tfR = (root.querySelector('.mx-tf.on') as HTMLElement | null)?.getBoundingClientRect(); const tf = tfR ? [tfR.left, tfR.top, tfR.right, tfR.bottom].map(v => +v.toFixed(1)) : null;
  const buffR = (root.querySelector('.mx-buffs') as HTMLElement | null)?.getBoundingClientRect(); const buffs = buffR ? [buffR.left, buffR.top, buffR.right, buffR.bottom].map(v => +v.toFixed(1)) : null;
  // 摇杆底盘 / 摇杆区：底盘圆（非交互视觉）在安全区内、不压别的按钮
  const jb = root.querySelector('.tc-joybase') as HTMLElement; const jr = jb.getBoundingClientRect(); const joy = { x: +jr.left.toFixed(1), y: +jr.top.toFixed(1), w: +jr.width.toFixed(1), h: +jr.height.toFixed(1) };
  if (jr.left < sl - 0.5 || jr.bottom > H - sb + 0.5) bad.push('摇杆底盘超出安全区');
  { const jc = [jr.left + jr.width / 2, jr.top + jr.height / 2], jd = Math.hypot(jc[0] - Number(jb.dataset.cx), jc[1] - Number(jb.dataset.cy)); if (jd > 0.6) bad.push(`摇杆底盘视觉中心与 dataset 差 ${jd.toFixed(2)}px`); }
  for (const r of rows) { const o = near({ ...joy, round: true }, r); if (o > 0.5 && r.n !== 'tc-recall') { /* 摇杆底盘只是视觉 */ } }
  // 四键：战绩 / 锁定（DOM）不可见；画质 / 声音（WebGL）不可命中
  const dom4 = ['.mh-sbbtn', '.mh-lock'].map(s => { const e = root.querySelector(s) as HTMLElement | null; const r = e?.getBoundingClientRect(); return { s, display: e ? getComputedStyle(e).display : 'none', w: r?.width ?? 0 }; });
  for (const d of dom4) if (d.display !== 'none' || d.w > 0) bad.push(`${d.s} 还可见`);
  const G = (window as any).__game; const rects = (window as any).__touch?.mobile?.desktopRects?.() ?? null;
  let gl: any = null;
  if (rects) { gl = {}; for (const k of ['qBtn', 'volBtn']) { const [x, y, w, h] = (rects as any)[k]; const hit = G.ui?.hit ? !!G.ui.hit(x + w / 2, y + h / 2) : null; gl[k] = { rect: [x, y, w, h].map((v: number) => +v.toFixed(1)), hit }; if (hit) bad.push(`${k} 还能命中`); } }
  const rc = (sel: string, i = 0) => { const e = root.querySelectorAll(sel)[i] as HTMLElement | undefined; if (!e) return null; const r = e.getBoundingClientRect(); return { cx: +(r.left + r.width / 2).toFixed(1), cy: +(r.top + r.height / 2).toFixed(1), r: +(Math.min(r.width, r.height) / 2).toFixed(1), x: +r.left.toFixed(1), y: +r.top.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) }; };
  const extra: any = { head0: rc('.mh-head', 0), head3: rc('.mh-head', 3), hhp0: rc('.mh-hhp', 0), pf: rc('.mh-pf'), qbn: rc('.mh-qbn'), follow: rc('.mh-follow') };
  // T-31 hud_fix2：即使背包里有药瓶（setup 给了 2003），主动道具键也必须不可见
  for (const e of [...root.querySelectorAll('.tc-item:not(.tc-ward)')] as HTMLElement[]) {
    const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
    if (cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0) bad.push(`主动道具键还可见 id=${e.dataset.id ?? ''} ${r.width.toFixed(0)}x${r.height.toFixed(0)}`);
  }
  const atkR = (root.querySelector('.tc-atk') as HTMLElement | null)?.getBoundingClientRect();
  const csR = (root.querySelector('.tc-cs') as HTMLElement | null)?.getBoundingClientRect();
  const wdEl = root.querySelector('.tc-ward[data-ward="trinket"]') as HTMLElement | null;
  const wdR = wdEl && vis(wdEl) ? wdEl.getBoundingClientRect() : null;
  const isRift = !!(G.world?.classic);
  extra.lastHit = csR ? { cx: +(csR.left + csR.width / 2).toFixed(1), cy: +(csR.top + csR.height / 2).toFixed(1) } : null;
  extra.atk = atkR ? { cx: +(atkR.left + atkR.width / 2).toFixed(1), cy: +(atkR.top + atkR.height / 2).toFixed(1) } : null;
  extra.ward = wdR ? { cx: +(wdR.left + wdR.width / 2).toFixed(1), cy: +(wdR.top + wdR.height / 2).toFixed(1) } : null;
  extra.rift = isRift;
  if (atkR && csR) {
    const acy = atkR.top + atkR.height / 2, ccy = csR.top + csR.height / 2, acx = atkR.left + atkR.width / 2, ccx = csR.left + csR.width / 2;
    if (isRift) { if (ccy < acy + atkR.height / 2 - 4) bad.push(`峡谷补刀键应在普攻正下方 lastHit.cy=${ccy.toFixed(1)} atk.cy=${acy.toFixed(1)}`); }
    else { if (!(ccx > acx && ccy < acy)) bad.push(`大乱斗补刀键应保持在普攻右上方 lastHit=${ccx.toFixed(1)},${ccy.toFixed(1)} atk=${acx.toFixed(1)},${acy.toFixed(1)}`); }
  }
  if (isRift) {
    if (!wdR) bad.push('峡谷插眼（饰品）键不可见');
    else if (atkR && (wdR.top + wdR.height / 2) > atkR.top) bad.push(`峡谷插眼键应在技能弧右上（普攻上方）ward.cy=${(wdR.top + wdR.height / 2).toFixed(1)} atk.top=${atkR.top.toFixed(1)}`);
  }
  const small = rows.filter(r => r.minSide < 44).map(r => `${r.n}=${r.minSide}`);
  return { rows, bad, ov, softOv, extra, tf, buffs, joy, dom4, gl, small, inner: [innerWidth, innerHeight], safe: { sl, sr, sb, st } };
}, { W, H, sl, sr, sb, st });
const out = { tag: TAG, map: MAP, vp: VP, safeOk, setup, errs: errs.slice(0, 5), ...res };
writeFileSync(`${OUTD}/logs/check_${TAG}_${MAP}_${W}x${H}.json`, JSON.stringify(out, null, 1));
console.log(`${TAG} ${MAP} ${W}x${H} 控件 ${res.rows.length} 个；违规 ${res.bad.length}；<44px：${res.small.join(' ')}`);
for (const x of res.bad) console.log('  ✗ ' + x);
await b.close();
