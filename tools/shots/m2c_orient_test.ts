// 手机版 M2c 自测：横屏半屏急修 + 安全区。Chrome 设备模拟（WebKit 缺系统库，见 README）+ CDP 安全区模拟 + CDP 真实触摸点按。
// 用法：npx tsx tools/shots/m2c_orient_test.ts <设备 iphone|iphoneTb|pixel> [基址] [标签]
//   基址含 4261（dev）时打开 /site.html（和生产版同一个页面壳，含底部声明），可读 window.__game 量界面层；按钮坐标存到 logs/pos_<设备>.json；
//   其它基址按生产包处理（没有调试入口）：只量 DOM / 画布，按钮坐标用 dev 存下的那份（同设备、同视口、同安全区 → 同一套布局）。
// 场景：S1 直接横屏打开 → 转竖屏 → 转回横屏；S2 竖屏打开 → 转横屏 → 一路点到对局（大厅 / 联机房间浮层 / 匹配 / 确认 / 选英雄（中途转屏）/ 加载 / 对局 HUD（中途转屏））
import { open, setOrient, sleep, OUT, makeLog, type Env } from './m2c_lib';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
const DEVK = process.argv[2] ?? 'iphone'; const BASE = process.argv[3] ?? 'http://127.0.0.1:4261'; const TAG0 = process.argv[4] ?? '';
const DEV = /:4261\b/.test(BASE); const URL0 = DEV ? `${BASE}/site.html` : `${BASE}/`;
const TAG = `${DEV ? 'dev' : 'prod'}_${DEVK}${TAG0 ? '_' + TAG0 : ''}`;
const L = makeLog(`orient_${TAG}`); const { log, check } = L;
const posFile = `${OUT}/logs/pos_${DEVK}.json`; const pos: Record<string, [number, number]> = DEV ? {} : (existsSync(posFile) ? JSON.parse(readFileSync(posFile, 'utf8')) : {});
const allErr: string[] = [];

/** 页面里的检查：画布 = 视口、绘图缓冲区和 CSS 尺寸同比例；安全区；界面层（dev）/ DOM 节点是否都在安全区里 */
const PAGE_CHECK = `(() => {
  const c = document.getElementById('gl'); const gl = c.getContext('webgl2') || c.getContext('webgl');
  const d = document.createElement('div'); d.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
  document.body.appendChild(d); const cs = getComputedStyle(d); const ins = { t: parseFloat(cs.paddingTop), r: parseFloat(cs.paddingRight), b: parseFloat(cs.paddingBottom), l: parseFloat(cs.paddingLeft) }; d.remove();
  const W = innerWidth, H = innerHeight; const safe = [ins.l, ins.t, W - ins.r, H - ins.b];
  const cr = c.getBoundingClientRect(); const k = c.width / c.clientWidth;
  const canvas = { inner: [W, H], client: [c.clientWidth, c.clientHeight], rect: [cr.left, cr.top, cr.width, cr.height], buffer: [c.width, c.height], dbuf: gl ? [gl.drawingBufferWidth, gl.drawingBufferHeight] : null, k: +k.toFixed(4), dpr: devicePixelRatio };
  const canvasOk = c.clientWidth === W && c.clientHeight === H && cr.left === 0 && cr.top === 0 && (!gl || (gl.drawingBufferWidth === c.width && gl.drawingBufferHeight === c.height)) && Math.abs(c.height - c.clientHeight * k) <= 1 && k > 0.5;
  const out = (r) => r[0] < safe[0] - 1 || r[1] < safe[1] - 1 || r[2] > safe[2] + 1 || r[3] > safe[3] + 1;
  const vis = (e) => { for (let x = e; x && x !== document.documentElement; x = x.parentElement) { const s = getComputedStyle(x); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false; } const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  // DOM：手机 HUD 按钮 / 面板、联机浮层、底部声明
  const dom = []; const domBad = [];
  for (const e of document.querySelectorAll('#tc-root .tc-btn, #tc-root .mh, #tc-root .tc-plus.on, .nr-box, .nr-mini, #notice, .ms-root .ms-panel')) { if (!vis(e)) continue; let r = e.getBoundingClientRect();
    if (e.id === 'notice') { const rg = document.createRange(); rg.selectNodeContents(e); r = rg.getBoundingClientRect(); } /* 声明是全宽的块、文字居中：量文字本身 */ const it = { sel: (e.id ? '#' + e.id : '') + '.' + [...e.classList].slice(0, 3).join('.'), r: [r.left, r.top, r.right, r.bottom].map(Math.round) }; dom.push(it); if (out([r.left, r.top, r.right, r.bottom])) domBad.push(it); }
  // 界面层（WebGL，只有 dev 有 __game）：可见的文字和按钮
  let ui = null; const g = window.__game;
  if (g && g.ui) {
    const U = g.ui, T = g.THREE, cam = U.camera; U.scene.updateMatrixWorld(true);
    const inScene = (o) => { while (o.parent) o = o.parent; return o === U.scene; };
    const shown = (o) => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
    const proj = (b) => { const a = new T.Vector3(b.min.x, b.min.y, 0).project(cam), z = new T.Vector3(b.max.x, b.max.y, 0).project(cam); const X = v => cr.left + (v.x + 1) / 2 * cr.width, Y = v => cr.top + (1 - v.y) / 2 * cr.height; return [Math.min(X(a), X(z)), Math.min(Y(a), Y(z)), Math.max(X(a), X(z)), Math.max(Y(a), Y(z))]; };
    const items = []; const bad = []; const off = [];
    for (const n of U.nodes) {
      if (!inScene(n.obj) || !shown(n.obj)) continue;
      const isBtn = U.buttons.includes(n); const isLbl = !!n.text && typeof n.text.text === 'string';
      if (!isBtn && !isLbl) continue; if (isLbl && !n.text.text.trim()) continue;
      if (isLbl && n.text.material && n.text.material.opacity === 0) continue;
      const box = new T.Box3().setFromObject(isLbl ? n.text : n.obj); if (box.isEmpty()) continue;
      const r = proj(box); const it = { k: isBtn ? 'btn' : 'txt', t: isBtn ? (n.label?.text?.text ?? '') : n.text.text.slice(0, 24), r: r.map(Math.round) };
      if (r[2] <= 0 || r[3] <= 0 || r[0] >= W || r[1] >= H) { off.push(it); continue; } /* 整个在屏幕外 = 跟着 3D 单位走的头顶名字被视野切掉（看不见），只记录 */
      items.push(it); if (out(r)) bad.push(it);
    }
    ui = { frame: U.frame, logical: [U.width, U.height], n: items.length, bad, offscreen: off, fv: g.frontView?.last ?? null };
  }
  const rot = document.getElementById('tc-rotate'); const rotate = rot ? getComputedStyle(rot).display : null;
  return { phase: document.body.dataset.phase ?? null, stage: g?.flow?.stage ?? null, ins, safe, canvas, canvasOk, domN: dom.length, domBad, ui, rotate };
})()`;
async function verify(e: Env, name: string, opts: { portrait?: boolean } = {}) {
  await sleep(600); if (DEV) await e.p.evaluate(() => (window as any).__game.idle()).catch(() => {}); await sleep(300);
  const r: any = await e.p.evaluate(PAGE_CHECK);
  // 竖屏：触屏版整页盖着「请把手机横过来」，只查画布和提示；横屏：画布 + DOM + 界面层都要在安全区里
  const ok = r.canvasOk && (opts.portrait ? r.rotate === 'flex' : (r.domBad.length === 0 && (!r.ui || r.ui.bad.length === 0) && (r.rotate === null || r.rotate === 'none')));
  check(`${name}：画布=视口 ${r.canvasOk}，${opts.portrait ? '（竖屏被提示层盖住，越界只记录不判）' : ''}DOM 越界 ${r.domBad.length}/${r.domN}，界面层越界 ${r.ui ? r.ui.bad.length + '/' + r.ui.n : '（生产包无调试入口）'}${opts.portrait ? '，竖屏提示 ' + r.rotate : ''}`, ok, { phase: r.phase, stage: r.stage, ins: r.ins, canvas: r.canvas, domBad: r.domBad, uiBad: r.ui?.bad, frame: r.ui?.frame, logical: r.ui?.logical, fv: r.ui?.fv });
  const f = `orient_${TAG}_${name}.png`; await e.p.screenshot({ path: `${OUT}/shots/${f}` }); log('截图 shots/' + f);
  return r;
}
const touch = (e: Env, type: string, pts: { x: number; y: number; id: number }[]) => e.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(q => ({ x: q.x, y: q.y, id: q.id, radiusX: 6, radiusY: 6, force: 1 })) } as any);
async function tap(e: Env, x: number, y: number) { await touch(e, 'touchStart', [{ x, y, id: 1 }]); await sleep(80); await touch(e, 'touchEnd', []); await sleep(200); }
/** dev：按钮的屏幕坐标（界面坐标经 ui.uiToClient 换算）并存下来；生产包：读 dev 存的 */
async function where(e: Env, name: string, expr: string) {
  if (DEV) { const v: any = await e.p.evaluate(`(() => { const F = window.__game.flow, U = window.__game.ui; const b = ${expr}; return b ? U.uiToClient(b.x, b.y) : null; })()`); if (v) pos[name] = [Math.round(v[0]), Math.round(v[1])]; }
  return pos[name] ?? null;
}
const phase = (e: Env) => e.p.evaluate(() => document.body.dataset.phase ?? null);
const stage = (e: Env) => DEV ? e.p.evaluate(() => (window as any).__game?.flow?.stage ?? null) : Promise.resolve(null);
async function waitHome(e: Env) {
  for (let i = 0; i < 180; i++) { const ok = DEV ? (await stage(e)) === 'login' : (await phase(e)) === 'front'; if (ok) break; await sleep(1000); }
  await sleep(DEV ? 2000 : 12000); // 生产包没有调试入口：多等一会儿让贴图 / 字体就绪
}
async function waitStage(e: Env, st: string, sec: number, fallbackMs: number) { if (!DEV) { await sleep(fallbackMs); return true; } for (let i = 0; i < sec * 4; i++) { if ((await stage(e)) === st) return true; await sleep(250); } return false; }

// ---------- S1：直接横屏打开 → 竖屏 → 横屏 ----------
{
  const e = await open(DEVK, 'landscape'); log(`S1 ${e.dev.name} 横屏 ${e.dev.landscape} 安全区模拟 ${JSON.stringify(e.safeOk)} 基址 ${URL0}`);
  await e.p.goto(URL0); await waitHome(e);
  await verify(e, 'S1a_landscape_open_home');
  await setOrient(e, 'portrait'); await sleep(1500); await verify(e, 'S1b_to_portrait', { portrait: true });
  await setOrient(e, 'landscape'); await sleep(1500); await verify(e, 'S1c_back_to_landscape_home');
  allErr.push(...e.errors); await e.b.close();
}
// ---------- S2：竖屏打开 → 横屏 → 点到对局 ----------
{
  const e = await open(DEVK, 'portrait'); log(`S2 ${e.dev.name} 竖屏 ${e.dev.portrait} 打开`);
  await e.p.goto(URL0); await waitHome(e);
  await verify(e, 'S2a_portrait_open', { portrait: true });
  await setOrient(e, 'landscape'); await sleep(1500); await verify(e, 'S2b_rotated_home');
  let c = await where(e, 'guest', "F.button('游客')"); check('首页「游客」按钮在屏幕内', !!c && c[1] < e.dev.landscape[1], c);
  if (c) { await tap(e, ...c); await sleep(DEV ? 2500 : 6000); }
  await verify(e, 'S3_lobby');
  c = await where(e, 'net', "F.button('联机房间')");
  if (c) {
    await tap(e, ...c); await sleep(2500); const r = await verify(e, 'S4_room_overlay');
    check('联机房间浮层已打开（只看布局，不连服务器）', r.domN > 0 && (await e.p.evaluate(() => getComputedStyle(document.querySelector('.nr-root') as Element).display !== 'none')), {});
    const back = await e.p.evaluate(() => { const b = [...document.querySelectorAll('.nr-root button')].find(x => x.textContent === '返回') as HTMLElement | undefined; if (!b) return null; const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    if (back) { await tap(e, back[0], back[1]); await sleep(800); }
    check('联机浮层「返回」关闭', await e.p.evaluate(() => getComputedStyle(document.querySelector('.nr-root') as Element).display === 'none'), back);
  } else check('大厅「联机房间」按钮', false, null);
  c = await where(e, 'find', "F.button('寻找对局')"); if (!c) { check('大厅「寻找对局」', false, null); } else { await tap(e, ...c); await sleep(1500); await verify(e, 'S5a_queue'); }
  await waitStage(e, 'ready', 20, 8000); await sleep(800); await verify(e, 'S5b_ready_check');
  c = await where(e, 'accept', "F.button('接受！')"); if (c) await tap(e, ...c);
  const sel = await waitStage(e, 'select', 30, 5000); await sleep(DEV ? 3000 : 3000); check('进入选英雄', sel, {});
  await verify(e, 'S6a_select');
  await setOrient(e, 'portrait'); await sleep(1200); await verify(e, 'S6b_select_portrait', { portrait: true });
  await setOrient(e, 'landscape'); await sleep(1200); await verify(e, 'S6c_select_back_landscape');
  c = await where(e, 'lock', "F.selPos('lock')"); if (c) await tap(e, ...c); await sleep(1500);
  await verify(e, 'S6d_locked');
  if (DEV) writeFileSync(posFile, JSON.stringify(pos));
  await waitStage(e, 'loading', 40, 9000); await sleep(1500); await verify(e, 'S7_loading');
  let inGame = false; for (let i = 0; i < 420; i++) { if ((await phase(e)) === 'game') { inGame = true; break; } await sleep(1000); }
  check('只靠点按从首页进入对局', inGame, pos); 
  if (inGame) {
    await sleep(6000); await verify(e, 'S8a_hud');
    await setOrient(e, 'portrait'); await sleep(1500); await verify(e, 'S8b_hud_portrait', { portrait: true });
    await setOrient(e, 'landscape'); await sleep(2000); await verify(e, 'S8c_hud_back_landscape');
    // 转屏后摇杆还能用：按住摇杆区往右上推 1.5 秒
    const j = await e.p.evaluate(() => { const b = document.querySelector('.tc-joybase') as HTMLElement; const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    const p0 = DEV ? await e.p.evaluate(() => { const P = (window as any).__game.player; return [P.x, P.z]; }) : null;
    await touch(e, 'touchStart', [{ x: j[0], y: j[1], id: 3 }]); for (let i = 1; i <= 6; i++) { await touch(e, 'touchMove', [{ x: j[0] + i * 8, y: j[1] - i * 6, id: 3 }]); await sleep(40); } await sleep(1500); await touch(e, 'touchEnd', []);
    const p1 = DEV ? await e.p.evaluate(() => { const P = (window as any).__game.player; return [P.x, P.z]; }) : null;
    check('转屏后摇杆移动', DEV ? Math.hypot(p1![0] - p0![0], p1![1] - p0![1]) > 50 : null, { p0, p1, joy: j });
    await e.p.screenshot({ path: `${OUT}/shots/orient_${TAG}_S8d_after_joystick.png` });
  }
  allErr.push(...e.errors); await e.b.close();
}
const errs = allErr.filter(s => !/api\/rooms|404|Failed to load resource/.test(s));
check('页面无脚本错误（/api/rooms 404 除外：本地没有房间服务器）', errs.length === 0, allErr.slice(0, 10));
L.save({ pos, errors: allErr });
const fail = L.results.filter(r => r.pass === false).length; log(`完成：${L.results.length} 项，失败 ${fail}`);
