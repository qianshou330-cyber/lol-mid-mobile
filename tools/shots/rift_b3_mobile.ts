// 峡谷手机版 B3 自测：iPhone 16 横屏（852×393 DPR3，安全区 左右 59 / 下 21 —— 推断，非 wad 读数；触屏 UA）桌面 Chrome 模拟。
// 用法：M3_OUT=<B3 目录> PORT=4265 PART=front|game|aram [SUM=SummonerHeal,SummonerSmite] [THROTTLE=1] npx tsx tools/shots/rift_b3_mobile.ts
//  front：限速下载看地图进度条 → 游客 → 大厅（峡谷）→ 寻找对局 → 接受 → 峡谷选人（手机布局）→ 悬停 / 锁定 / 召唤师两格 → 最终阶段 → 加载 → 对局 HUD；逐页扫字号 / 触控区 / 安全区
//  game：直进峡谷（?sum= 指定 D/F），测 D/F 点按 / 拖动瞄准 / 取消区、点选目标 + 目标框、增益栏（自测注入一个蓝 buff，只为截图）
//  aram：大乱斗对局（map12），和 B3 前比 DOM 控件矩形（看触控层有没有变）
// 只连 127.0.0.1；SwiftShader 软件渲染，帧率不代表手机；真机和微信未核实。
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import cfg from '../../config/champions.json';
import { DEVS, open, OUT, sleep, SCAN_JS, makeLog } from './m3_lib';
DEVS.i16l = { key: 'i16l', name: 'iPhone16_landscape', base: 'iPhone 15', vp: [852, 393], screen: [393, 852], ins: { top: 0, right: 59, bottom: 21, left: 59 }, note: 'iPhone 16 横屏 852×393 DPR3（安全区推断）' };
const PORT = process.env.PORT ?? '4265', PART = process.env.PART ?? 'game', SUM = process.env.SUM ?? 'SummonerHeal,SummonerSmite', MAP = process.env.MAP ?? (PART === 'aram' ? 'map12' : 'map11');
const TAG = process.env.TAG ?? `${PART}${PART === 'game' ? '_' + SUM.replace(/Summoner/g, '').replace(',', '_') : ''}`;
const CH = (cfg.champions as { id: string }[]).map(c => c.id);
const L = makeLog(`b3_${TAG}`); const e = await open('i16l'); const p = e.p; L.log(`${e.dev.note} 安全区覆盖 ${e.safeOk}`);
const FR = `/tmp/b3_frames_${TAG}`; rmSync(FR, { recursive: true, force: true }); mkdirSync(FR, { recursive: true }); let fn = 0;
const G = (c: string) => p.evaluate(`(async () => { const G = window.__game; return ${c}; })()`) as Promise<any>;
const step = async (n = 1, rec = true) => { for (let i = 0; i < n; i++) { await G('(G.step(1/30), 0)'); if (rec && i % 2 === 0) await p.screenshot({ path: `${FR}/${String(fn++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 80 }); } };
// 对局里：只查 DOM 触控层（字号 / 触控区）+ 触控控件是否在安全区内；画布上电脑版留下来的节点（头顶名字 / 声音画质键 84×30）是 M2 起就有的，单独记录不计入 B3
const SAFE_JS = String.raw`(() => { const vw = innerWidth, vh = innerHeight, L = 59, R = 59, B = 21; const out = []; for (const el of document.querySelectorAll('#tc-root .tc-btn, #tc-root .tc-tap, #tc-root .mh-panel, #tc-root .mh-mm, #tc-root .mx-b, #tc-root .mx-tf, #mlb')) { const st = getComputedStyle(el); if (st.display === 'none' || st.visibility === 'hidden') continue; let hid = false; for (let p = el.parentElement; p; p = p.parentElement) { const ps = getComputedStyle(p); if (ps.display === 'none' || ps.visibility === 'hidden') hid = true; } if (hid) continue; const r = el.getBoundingClientRect(); if (r.width === 0) continue; if (r.left < L - 1 || r.right > vw - R + 1 || r.bottom > vh - B + 1 || r.top < -1) out.push({ cls: String(el.className).slice(0, 40), r: [r.left, r.top, r.width, r.height].map(Math.round) }); } return out; })()`;
const shot = async (name: string, scan = true) => { await G('G.ui.idle?.()').catch(() => {}); await step(2); await p.screenshot({ path: `${OUT}/shots/${TAG}_${name}.png` }); L.log(`截图 ${name}`); if (!scan) return;
  const s = await p.evaluate(SCAN_JS) as any; const game = (await G('G.state.phase')) === 'game';
  if (!game) { L.check(`${name}：字号≥12 / 触控区≥44 / 安全区内`, s.bad.length === 0 && s.outside.length === 0, { bad: s.bad.slice(0, 8), outside: s.outside.slice(0, 8), canvas: s.canvas && { labels: s.canvas.labels, buttons: s.canvas.buttons } }); return; }
  const dom = s.bad.filter((b: any) => b.kind.startsWith('dom')); const out = await p.evaluate(SAFE_JS) as any[];
  L.check(`${name}：DOM 触控层字号≥12 / 触控区≥44，控件都在安全区内`, dom.length === 0 && out.length === 0, { dom: dom.slice(0, 8), outsideSafe: out.slice(0, 8), canvasOld: s.bad.filter((b: any) => !b.kind.startsWith('dom')).length }); };
const touch = (type: string, x = 0, y = 0, id = 7) => e.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id, radiusX: 6, radiusY: 6, force: 1 }] } as any);
const tap = async (x: number, y: number) => { await touch('touchStart', x, y); await sleep(50); await touch('touchEnd'); await step(2); };
const drag = async (x0: number, y0: number, pts: [number, number][], release = true, mid?: () => Promise<void>) => { await touch('touchStart', x0, y0); await step(1); for (const [x, y] of pts) { await touch('touchMove', x, y); await step(2); } if (mid) await mid(); if (release) { await touch('touchEnd'); await step(2); } };
const uiBtn = async (expr: string) => { const v = await G(`(() => { const F = G.flow; const b = ${expr}; return b ? G.ui.uiToClient(b.x, b.y) : null; })()`); return v as [number, number] | null; };
const rect = (sel: string) => p.evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.width, r.height, r.left, r.top]; })()`) as Promise<number[] | null>;
const insideSafe = (r: number[]) => r[4] >= 59 - 1 && r[4] + r[2] <= 852 - 59 + 1 && r[5] >= -1 && r[5] + r[3] <= 393 - 21 + 1;
const sumSt = () => G(`(() => { const W = G.world, P = G.player, S = W.summoners; const f = k => { const s = S?.get(P, k); return s ? { id: s.id, cd: Math.round(s.cd * 10) / 10, ammo: s.ammo } : null; }; return { t: Math.round(W.time * 10) / 10, x: Math.round(P.x), z: Math.round(P.z), hp: Math.round(P.hp), D: f('D'), F: f('F'), cmds: G.cmdLog().filter(c => c.type === 'summoner').map(c => ({ tick: c.tick, args: c.args })), touch: window.__touch.log.slice(-4) }; })()`);
const domRects = () => p.evaluate(String.raw`[...document.querySelectorAll('#tc-root *')].filter(x => { const s = getComputedStyle(x); return s.display !== 'none' && s.visibility !== 'hidden' && x.getBoundingClientRect().width > 0; }).map(x => { const r = x.getBoundingClientRect(); return x.className + '@' + [r.left, r.top, r.width, r.height].map(Math.round).join(','); })`) as Promise<string[]>;
const res: any = { dev: e.dev, safeOk: e.safeOk, part: PART };

if (PART === 'front') {
  if (process.env.THROTTLE !== '0') await e.cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 80, downloadThroughput: 4 * 1024 * 1024 / 8, uploadThroughput: 1024 * 1024 / 8 }); // 4 Mbps（只为看到进度条；不是真机网速）
  await p.goto(`http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=${MAP}&capture=1&seed=1`, { timeout: 600000, waitUntil: 'commit' });
  await p.waitForFunction('!!window.__game && !!window.__mapLoadBar', null, { timeout: 600000, polling: 300 }).catch(() => {});
  for (let i = 0; i < 600; i++) { const n = await p.evaluate('window.__mapLoadBar?.last?.n ?? 0') as number; if (n >= 2) break; await sleep(500); }
  await step(20); res.mapBar = await p.evaluate('({ last: window.__mapLoadBar?.last, text: document.querySelector("#mlb")?.textContent ?? null, rect: document.querySelector("#mlb")?.getBoundingClientRect().toJSON() ?? null })');
  await shot('01_login_map_progress'); L.check('地图分段下载进度条出现（顶部、安全区内）', !!res.mapBar.text, res.mapBar);
  await e.cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await G('G.ready'); await step(30); res.mapBarAfter = await p.evaluate('document.querySelector("#mlb") ? "还在" : "已收起"'); L.check('地图下完进度条收起', res.mapBarAfter === '已收起', res.mapBarAfter);
  const guest = await uiBtn('F.button("游客")'); if (!guest) throw new Error('没有 游客 按钮'); await tap(...guest); await G('G.ui.idle?.()'); await step(40); await shot('02_lobby');
  // 峡谷大厅：先点主要 / 次要位置（中路 / 上路）——点横幅下的两个位置键，再点弹出托盘里的分路
  for (const [k, pi] of [[0, 2], [1, 0]] as const) {
    const pb = await G(`(() => { const b = G.ui.buttons.find(b => b.visible && String(b.opts?.skin?.normal ?? '').includes('${k === 0 ? 'primary' : 'secondary'}')); return b ? G.ui.uiToClient(b.rect.x + b.rect.w / 2, b.rect.y + b.rect.h / 2) : null; })()`);
    if (pb) await tap(...(pb as [number, number])); else await G(`G.flow.openTray(${k})`); await step(6);
    const tb = await uiBtn(`(() => { const b = F.H.lobby.tray.btns[${pi}]; return b && { x: b.rect.x + b.rect.w / 2, y: b.rect.y + b.rect.h / 2 }; })()`); if (tb) await tap(...tb); await step(6);
  }
  await shot('02b_lobby_positions');
  const find = await uiBtn('F.button("寻找对局")'); if (!find) throw new Error('没有 寻找对局'); await tap(...find); await step(60);
  for (let i = 0; i < 1500 && (await G('G.flow.stage')) !== 'ready'; i++) await step(1, i % 10 === 0);
  await step(20); const acc = await uiBtn('F.button("接受！")'); if (acc) await tap(...acc);
  for (let i = 0; i < 3000 && !(await G('G.flow.stage === "select" && !!G.flow.H.sel?.grid')); i++) { await step(1, i % 10 === 0); if (i % 30 === 0) await sleep(50); }
  await G('G.ui.idle?.()'); await step(30); await shot('03_rift_select_mobile');
  res.selM = await G('G.flow.m'); L.check('峡谷选人走手机布局（flow.m）', res.selM === true, res.selM);
  const ids = await G('G.flow.H.sel.grid.filter(g => g.id).map(g => g.id)'); res.gridIds = ids;
  const pick = ids.find((x: string) => x !== 'Annie') ?? ids[0]; const c = await uiBtn(`F.riftPos("champ", ${JSON.stringify(pick)})`); if (c) await tap(...c); await step(20); await shot('04_rift_select_hover');
  const sp = await G(`(() => { const s = G.flow.H.sel.spells?.[0]; const b = s?.btn ?? null; return b ? G.ui.uiToClient(b.rect.x + b.rect.w / 2, b.rect.y + b.rect.h / 2) : null; })()`);
  res.spellBtn = sp; if (sp) { await tap(...(sp as [number, number])); await step(8); await shot('04b_rift_select_spell_tip');
    res.spellTip = await G(`({ title: G.flow.H.sel.spellTipTitle?.text?.text, body: String(G.flow.H.sel.spellTipBody?.text?.text ?? '').slice(0, 120), vis: !!G.flow.H.sel.spellTipBg?.obj?.visible })`);
    L.check('点技能图标出现纯文字说明（Data Dragon 名+描述）', !!(res.spellTip?.vis && res.spellTip.title), res.spellTip);
  } else L.check('点技能图标出现纯文字说明（Data Dragon 名+描述）', false, { spellBtn: null });

  const flt = await uiBtn('F.riftPos("filter", 3)'); if (flt) await tap(...flt); await step(10); await shot('05_rift_select_filter_mid');
  const fa = await uiBtn('F.riftPos("filter", 0)'); if (fa) await tap(...fa); await step(6);
  const sum = await G('(() => { const s = G.flow.H.sel.sum; const b = s?.slots?.[0]?.btn ?? null; return b ? G.ui.uiToClient(b.rect.x + b.rect.w / 2, b.rect.y + b.rect.h / 2) : null; })()');
  res.sumCell = sum; if (sum) { await tap(...(sum as [number, number])); await step(10); await shot('06_rift_select_sum_picker'); await tap(426, 20); await step(6); }
  const lk = await uiBtn('F.riftPos("lock")'); if (lk) await tap(...lk); await step(10); await shot('07_rift_select_locked');
  for (let i = 0; i < 3000 && (await G('G.flow.stage')) === 'select'; i++) await step(1, i % 6 === 0);
  await shot('08_rift_final'); for (let i = 0; i < 3000 && (await G('G.flow.stage')) !== 'loading'; i++) await step(1, i % 6 === 0);
  await step(20); await shot('09_rift_loading');
  for (let i = 0; i < 6000 && (await G('G.state.phase')) !== 'game'; i++) { await step(1, i % 15 === 0); if (i % 20 === 0) await sleep(100); }
  for (let i = 0; i < 10; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(200); } await step(10); await shot('10_rift_game_hud');
  res.loadout = await sumSt();
}
if (PART === 'game' || PART === 'aram') {
  const blue = MAP === 'map11' ? ['Ashe', 'Darius', 'Annie', 'Ezreal', 'Malphite'] : CH.slice(0, 5); // 峡谷：按分路排（上野中下辅），玩家 = 中路安妮（避开 ?champ= 被重复塞进上路的老问题）
  const sumQ = PART === 'game' ? `&sum=${SUM}&sumai=0` : '';
  await p.goto(`http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=${MAP}&champ=Annie&blue=${blue.join(',')}&red=${CH.slice(5, 10).join(',')}&seed=1&capture${sumQ}`, { timeout: 600000, waitUntil: 'commit' });
  await p.waitForFunction('!!window.__game', null, { timeout: 1500000, polling: 1000 });
  for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
  for (let i = 0; i < 12; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
  await G('G.ff(6)'); await step(6); await shot('01_hud', PART !== 'aram');
  res.type = await p.evaluate(String.raw`(() => {
    const cs = s => { const e = document.querySelector(s); return e ? parseFloat(getComputedStyle(e).fontSize) : null; };
    const rift = document.getElementById('tc-root')?.classList.contains('rift') ?? false;
    const rects = window.__touch?.mobile?.desktopRects?.() ?? null;
    return { rift, keyD: cs('.tc-sum[data-slot="D"] .tc-key'), keyF: cs('.tc-sum[data-slot="F"] .tc-key'), recall: cs('.tc-recall b') || cs('.tc-recall'), hp: cs('.mh-hp b'), mp: cs('.mh-mp b'), qBtn: rects?.qBtn ?? null, volBtn: rects?.volBtn ?? null };
  })()`);
  if (PART === 'game') L.check('峡谷：D/F 键字、回城、血条数字 ≥12px，画质/声音键高 ≥44', !!(res.type.rift && res.type.keyD >= 12 && res.type.keyF >= 12 && (res.type.recall ?? 12) >= 12 && res.type.hp >= 12 && res.type.mp >= 12 && res.type.qBtn?.[3] >= 44 && res.type.volBtn?.[3] >= 44), res.type);
  if (PART === 'aram') L.check('大乱斗 SITE：不挂 .rift，字号/键高保持原样（11 / 30）', res.type.rift === false && res.type.keyD === 11 && (res.type.recall ?? 11) === 11 && res.type.qBtn?.[3] === 30, res.type);

  res.rects = await domRects(); writeFileSync(`${OUT}/logs/b3_${TAG}_dom_rects.json`, JSON.stringify(res.rects, null, 1));
  res.extras = await G('!!window.__touch.extras'); res.cssExtras = await p.evaluate('document.getElementById("tc-style").textContent.includes(".mx-buffs")');
  if (PART === 'aram') L.log(`大乱斗：extras=${res.extras} css=${res.cssExtras}`);
  if (PART === 'game') {
    const D = await rect('.tc-sum[data-slot="D"]'), F = await rect('.tc-sum[data-slot="F"]'); res.cells = { D, F }; res.start = await sumSt();
    L.check('D/F 两格有图标且在安全区内', !!D && !!F && insideSafe(D) && insideSafe(F) && !(await p.evaluate('document.querySelector(".tc-sum.empty") !== null')), { D, F, st: res.start });
    // 走到中路一塔前（走指令队列：__touch.h.order = 触控层下指令的同一入口）
    await G('window.__touch.h.order("move", { x: 5200, z: 5600 })'); await G('G.ff(70)'); await G('window.__touch.h.order("move", { x: 6300, z: 6700 })'); await G('G.ff(30)'); await step(10);
    res.walk = await sumSt(); await shot('02_mid_lane');
    // 点选目标：画面上找最近的敌方单位投影点，短按
    const tgt = await G(`(() => { const P = G.player; const es = G.world.units.filter(u => u.alive && u.team !== P.team && u.kind !== 'ward' && G.world.isVisibleTo(u, P.team) && !u.isStructure).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z)); const u = es[0]; if (!u) return null; const s = window.__gap7.screenOf(u); return s ? { id: u.id, kind: u.kind, name: u.name, x: s.x ?? s[0], y: s.y ?? s[1], d: Math.round(Math.hypot(u.x - P.x, u.z - P.z)) } : null; })()`);
    res.tapTarget = tgt;
    if (tgt) { await tap(tgt.x, tgt.y); await step(4); res.tf = await G('window.__touch.extras.state()'); res.sel = await G('window.__touch.extras.selected?.id ?? null'); await shot('03_tap_select_target_frame');
      L.check('短按画面单位 = 选中 + 目标框', res.sel === tgt.id && !!res.tf.target, { tgt, tf: res.tf, log: await G('window.__touch.log.slice(-3)') }); }
    // 增益栏：自测注入一个蓝 buff（只为截图；不是玩家路径）
    await G('(G.world.addBuff(G.player, { kind: "monster", until: G.world.time + 90, amount: 0, data: { type: "blue" } }), G.world.addBuff(G.player, { kind: "monster", until: G.world.time + 40, amount: 0, data: { type: "red" } }), 0)'); await step(4);
    const b0 = await rect('.mx-b'); res.buff = await G('window.__touch.extras.state()'); if (b0) { await tap(b0[0], b0[1]); await step(3); }
    res.buffTip = await G('window.__touch.extras.state().tip'); await shot('04_buff_bar_tip');
    L.check('增益栏显示 + 点图标出说明', res.buff.buffs.length >= 2 && res.buffTip === true, { buff: res.buff, tip: res.buffTip, rect: b0 });
    // D：点按
    const kindOf = (k: string) => G(`(() => { const S = G.world.summoners, s = S.get(G.player, "${k}"); return s ? s.cfg.aim ?? s.rule.castType ?? s.cfg.handler : null; })()`);
    res.aimKind = { D: await kindOf('D'), F: await kindOf('F') };
    const cancel = async () => p.evaluate('(() => { const c = document.querySelector(".tc-cancel"); const r = c.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, getComputedStyle(c).display, getComputedStyle(c).opacity]; })()') as Promise<any[]>;
    // F：拖动瞄准 → 拖进取消区松手（不施放）
    const fBefore = await sumSt();
    await drag(F![0], F![1], [[F![0] - 40, F![1] - 30], [F![0] - 90, F![1] - 70]], false, async () => { await shot('05_drag_F_aim', false); });
    const cx = await cancel(); await touch('touchMove', cx[0], cx[1]); await step(3); await shot('06_drag_F_into_cancel', false); await touch('touchEnd'); await step(3);
    const fCancel = await sumSt(); L.check('F 拖进取消区松手 = 不施放', fCancel.cmds.length === fBefore.cmds.length, { before: fBefore.cmds.length, after: fCancel.cmds.length, cancelEl: cx, log: fCancel.touch });
    // F：拖向目标松手（单位目标：落点附近的单位）
    // 拖动向量 = 屏幕上「自己 → 目标」的方向，长度 = 世界距离 / 射程 × 瞄准圈半径（和 sumMove 的换算相反）；单位类挑一个射程内的，地面类朝前方 60% 射程
    const plan = await G(`(() => { const T = window.__touch, P = G.player, W = G.world, st = W.summoners.get(P, 'F'); if (!st) return null; const rng = st.rule.castRange || 400; const ps = window.__gap7.screenOf(P);
      const es = W.units.filter(u => u.alive && u !== P && !u.isStructure && W.isVisibleTo(u, P.team) && W.summoners.check(P, st, u) === null && Math.hypot(u.x - P.x, u.z - P.z) < rng).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z)); const u = es[0];
      const ts = u ? window.__gap7.screenOf(u) : null; const px = ps.x ?? ps[0], py = ps.y ?? ps[1]; let dx = -1, dy = -0.6, f = 0.6; if (ts) { dx = (ts.x ?? ts[0]) - px; dy = (ts.y ?? ts[1]) - py; f = Math.min(0.95, Math.hypot(u.x - P.x, u.z - P.z) / rng); }
      const m = Math.hypot(dx, dy) || 1; return { R: T.aimR, dx: dx / m, dy: dy / m, f, unit: u ? u.kind + ':' + u.name : null, rng }; })()`);
    res.fPlan = plan; if (plan) { const R = plan.R * plan.f; await drag(F![0], F![1], [[F![0] + plan.dx * R * 0.5, F![1] + plan.dy * R * 0.5], [F![0] + plan.dx * R, F![1] + plan.dy * R]], true); await step(4); }
    const fCast = await sumSt(); await shot('07_drag_F_release'); res.fCast = fCast;
    L.check('F 拖动松手 = 发出召唤师指令（走指令队列）', fCast.cmds.length > fCancel.cmds.length, { cmds: fCast.cmds.slice(-2), F: fCast.F, log: fCast.touch });
    // D：点按（自身 / 地面类型自动）
    await tap(D![0], D![1]); await step(4); const dCast = await sumSt(); await shot('08_tap_D');
    L.check('D 点按 = 发出召唤师指令', dCast.cmds.length > fCast.cmds.length, { cmds: dCast.cmds.slice(-2), D: dCast.D, log: dCast.touch });
    res.dCast = dCast;
  }
}
res.errors = e.errors; res.blocked = e.blocked.length; L.check('页面无报错', e.errors.length === 0, e.errors.slice(0, 5));
L.save(res);
if (fn > 10) { try { execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '15', '-i', `${FR}/%05d.jpg`, '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '28', `${OUT}/video/b3_${TAG}.mp4`]); L.log(`录像 ${fn} 帧`); } catch (x) { L.log('ffmpeg 失败 ' + String(x).slice(0, 200)); } }
rmSync(FR, { recursive: true, force: true });
await e.b.close();
