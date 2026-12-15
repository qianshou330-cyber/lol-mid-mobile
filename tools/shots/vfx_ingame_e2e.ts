// gap/vfx_ingame 端到端：生产构建（ARAM3D_RIFT=1，另开 __DEBUG_HOOKS__ 只为读 __game）+ iPhone 16 横屏视口（852×393、触屏），
// 大厅 → 真实开局（__game.pick 走 startGame 完整加载）→ 局内用触控层真实输入触发 4 类特效各 20 次 → 回大厅，反复两轮看显存。
// 用法：flock /workspace/share/aram3d/chrome.lock npx tsx tools/shots/vfx_ingame_e2e.ts [端口=4270] [输出目录]
// 只连 127.0.0.1；SwiftShader 软件渲染（本机无 GPU、8 核多人共用），帧率只做相对比较，不代表手机。
import { chromium, type Page, type CDPSession } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
const PORT = process.argv[2] ?? '4270';
const OUT = process.argv[3] ?? '/workspace/share/aram3d/gaps/vfx_1to1/ingame/e2e';
mkdirSync(OUT + '/shots', { recursive: true });
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const R: any = { port: PORT, start: new Date().toISOString(), lobby: [], games: [], checks: [] };
const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-precise-memory-info', '--js-flags=--expose-gc', '--autoplay-policy=no-user-gesture-required'] });
let p = null as unknown as Page, cdp = null as unknown as CDPSession; const errs: string[] = [];
const G = (c: string) => p.evaluate('(async () => { const G = window.__game; return ' + c + '; })()') as Promise<any>;
const touch = (type: string, x = 0, y = 0, id = 7) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id, radiusX: 6, radiusY: 6, force: 1 }] } as any);
const tap = async (x: number, y: number) => { await touch('touchStart', x, y); await sleep(60); await touch('touchEnd'); };
const drag = async (x0: number, y0: number, x1: number, y1: number, hold = 120) => { await touch('touchStart', x0, y0); await sleep(60); for (let k = 1; k <= 4; k++) { await touch('touchMove', x0 + (x1 - x0) * k / 4, y0 + (y1 - y0) * k / 4); await sleep(30); } await sleep(hold); await touch('touchEnd'); };
const rect = (sel: string) => p.evaluate('(() => { const e = document.querySelector(' + JSON.stringify(sel) + '); if (!e) return null; const r = e.getBoundingClientRect(); return r.width > 0 ? [r.left + r.width / 2, r.top + r.height / 2] : null; })()') as Promise<[number, number] | null>;
let shotN = 0; const shot = async (name: string) => { const f = OUT + '/shots/' + String(shotN++).padStart(2, '0') + '_' + name + '.jpg'; await p.screenshot({ path: f, type: 'jpeg', quality: 85 }); return f.split('/').pop(); };
const GPU = '(() => { const gc = window.gc; if (gc) { gc(); gc(); } const pf = G.perf(); const g = pf.gpu ?? null; const m = G.gl ? null : null; return { gpu: g ? { textures: g.textures.total, texReach: g.textures.reachable, texUnreach: g.textures.unreach, texByKind: g.textures.byKind, geometries: g.geometries.total, geoUnreach: g.geometries.unreach, bone: g.bone } : null, info: pf.memory ?? null, programs: pf.programs, heapMB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) }; })()';
const WR = '(() => { const w = G.wrfx; if (!w) return null; return { stats: w.stats(), decal: w.decalAudit(), log: w.log.slice() }; })()';
const check = (name: string, ok: boolean, detail: any) => { R.checks.push({ name, ok, detail }); console.log((ok ? 'PASS ' : 'FAIL ') + name, JSON.stringify(detail).slice(0, 300)); };
// 帧率：页面里 rAF 计帧（只在团战窗口开着）
const FPS_ON = 'window.__fps = { t: [], on: true }; (function f(ts) { const s = window.__fps; if (!s.on) return; s.t.push(ts); requestAnimationFrame(f); })(performance.now()); 0';
const FPS_OFF = '(() => { const s = window.__fps; s.on = false; const t = s.t; const d = []; for (let i = 1; i < t.length; i++) d.push(t[i] - t[i - 1]); d.sort((a, b) => a - b); const avg = d.reduce((a, b) => a + b, 0) / Math.max(1, d.length); const pct = q => d[Math.min(d.length - 1, Math.floor(d.length * q))]; return { frames: d.length, sec: +((t[t.length - 1] - t[0]) / 1000).toFixed(1), fps: +(1000 / avg).toFixed(1), p50ms: +pct(0.5).toFixed(1), p95ms: +pct(0.95).toFixed(1), p99ms: +pct(0.99).toFixed(1), low1pct: +(1000 / pct(0.99)).toFixed(1) }; })()';
async function openPage(extra = '') {
  const ctx = await b.newContext({ viewport: { width: 852, height: 393 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
  p = await ctx.newPage(); cdp = await ctx.newCDPSession(p);
  await p.route('**/*', r => { const u = new URL(r.request().url()); if (u.protocol === 'data:' || u.protocol === 'blob:' || u.hostname === '127.0.0.1') return r.continue(); return r.abort(); });
  await p.routeWebSocket(/.*/, () => {});
  p.on('pageerror', e => errs.push(e.message.slice(0, 200))); p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  p.on('response', r => { if (r.status() >= 400 && /\/riot\//.test(r.url())) errs.push('HTTP ' + r.status() + ' ' + r.url().replace(/^https?:\/\/[^/]+/, '')); });
  await p.goto('http://127.0.0.1:' + PORT + '/?touch=1&seed=1&lobby=1&map=map11' + extra, { timeout: 600000 });
  await p.waitForFunction(() => (window as any).__game && (window as any).__game.flow, null, { timeout: 600000 });
  await sleep(4000);
}
async function enter(champ: string) {
  const t0 = Date.now(); await G('G.pick(' + JSON.stringify(champ) + ')');
  await p.waitForFunction(() => { const G = (window as any).__game; return G.world && G.player && G.world.time > 1; }, null, { timeout: 600000 });
  await G('G.wrfx ? G.wrfx.ready : 0'); await sleep(1500);
  return { champ, loadSec: +((Date.now() - t0) / 1000).toFixed(1) };
}
async function lobby(tag: string) { await G('G.backToLobby()'); await sleep(5000); const s = await G(GPU); R.lobby.push({ tag, ...s }); console.log('lobby', tag, JSON.stringify(s).slice(0, 200)); return s; }
// 10 人团战：全部英雄拉到中路河道附近、两队对面站开，交给 AI 打；每秒回满血保证 20 次大招期间 10 人都在（只改血量 / 位置，输入与渲染全走正式路径）
const FIGHT = (cx: string, cz: string) => '(() => { const W = G.world, P = G.player; const cs = W.champions(); const cx = ' + cx + ', cz = ' + cz + '; let i = 0, j = 0; for (const u of cs) { const a = u.team === P.team; const k = a ? i++ : j++; const x = cx + (a ? -260 : 260) + ((k % 3) - 1) * 90, z = cz + (k - 2) * 110; u.x = u.px = x; u.z = u.pz = z; u.path = []; u.dest = null; } window.__heal = setInterval(() => { for (const u of W.champions()) { if (u.alive) { u.hp = u.maxHp; u.mp = u.maxMp; } } }, 1000); G.lookAt(P.x, P.z); return cs.length; })()';
const HEAL_OFF = '(clearInterval(window.__heal), 0)';
const nearestFoeScreen = '(() => { const P = G.player, W = G.world; let best = null, bd = 1e9; for (const u of W.champions()) { if (u.team === P.team || !u.alive) continue; const d = Math.hypot(u.x - P.x, u.z - P.z); if (d < bd) { bd = d; best = u; } } if (!best) return null; const a = G.worldToScreen(P.x, P.z, 0), c = G.worldToScreen(best.x, best.z, 0); return { dx: c.x - a.x, dy: c.y - a.y, d: bd }; })()';
const allyScreen = '(() => { const P = G.player, W = G.world; let best = null, bd = 1e9; for (const u of W.champions()) { if (u.team !== P.team || u === P || !u.alive) continue; const d = Math.hypot(u.x - P.x, u.z - P.z); if (d < bd) { bd = d; best = u; } } if (!best) return null; const a = G.worldToScreen(P.x, P.z, 0), c = G.worldToScreen(best.x, best.z, 0); return { dx: c.x - a.x, dy: c.y - a.y, d: bd, id: best.id }; })()';
const RESET_CD = (i: number) => '(() => { const P = G.player; P.level = 18; const s = P.spells[' + i + ']; s.rank = Math.max(s.rank, ' + i + ' === 3 ? 3 : 5); s.cd = 0; P.mp = P.maxMp; P.castLock = 0; return true; })()';
async function aim(slot: string, v: { dx: number; dy: number } | null) { const c = await rect('#tc-root .tc-skill[data-slot="' + slot + '"]'); if (!c) return false; if (!v) { await tap(c[0], c[1]); return true; } const l = Math.hypot(v.dx, v.dy) || 1; await drag(c[0], c[1], c[0] + v.dx / l * 70, c[1] + v.dy / l * 70); return true; }
const cntLog = (log: any[], k: string) => log.filter(e => e.kind === k).length;
try {
  await openPage();
  R.lobby.push({ tag: 'L0 首次进大厅', ...(await G(GPU)) }); await shot('lobby_L0');
  // 第二轮：按段跑（每段 ≤15 分钟、段间归还 chrome.lock）。E2E_ROUNDS=1 / 2 / 1,2；E2E_CONTROL=no|only|all
  const ROUNDS = (process.env.E2E_CONTROL === 'only' ? '' : (process.env.E2E_ROUNDS ?? '1,2')).split(',').filter(Boolean).map(Number);
  for (const round of ROUNDS) {
    // ---------------- 艾希：10 人团战连放 20 次 R ----------------
    const ga: any = await enter('Ashe'); ga.round = round; R.games.push(ga);
    ga.gpuIn = await G(GPU);
    const W0 = await G('(() => { const W = G.world, a = W.nexus[100], b = W.nexus[200]; return [(a.x + b.x) / 2, (a.z + b.z) / 2]; })()');
    ga.fighters = await G(FIGHT(String(W0[0]), String(W0[1])));
    await sleep(1500); await shot('r' + round + '_ashe_teamfight_start');
    await p.evaluate(FPS_ON);
    const preWr = await G('G.wrfx ? JSON.stringify(G.wrfx.stats().pools) : null');
    for (let k = 0; k < 20; k++) {
      await G(RESET_CD(3)); const v = await G(nearestFoeScreen); await aim('R', v);
      if (k === 0 || k === 10) { await sleep(450); await shot('r' + round + '_ashe_R_' + k + '_flight'); await sleep(500); await shot('r' + round + '_ashe_R_' + k + '_hit'); await sleep(700); }
      else await sleep(1650);
    }
    ga.fps = await p.evaluate(FPS_OFF);
    const wa = await G(WR); await G(HEAL_OFF);
    if (wa) {
      const lg = wa.log; const rel = lg.filter((e: any) => e.kind === 'asheR:release'); const hit = lg.filter((e: any) => e.kind === 'asheR:hit'); const gone = lg.filter((e: any) => e.kind === 'asheR:trailGone');
      ga.ashe = { casts: cntLog(lg, 'asheR:cast'), release: rel.length, hit: hit.length, end: cntLog(lg, 'asheR:end'), errFramesMax: Math.max(0, ...rel.map((e: any) => e.errFrames ?? 0)), trailGoneMs: [...new Set(gone.map((e: any) => e.after))], hitFlash: hit.filter((e: any) => e.flash).length, pools: wa.stats.pools, poolsBefore: preWr && JSON.parse(preWr), decal: wa.decal };
      // 拖尾淡出：同一条拖尾的 k 必须逐帧单调下降（不闪）
      const fades = lg.filter((e: any) => e.kind === 'asheR:trailFade'); let mono = true; for (let i = 1; i < fades.length; i++) if (fades[i].t - fades[i - 1].t < 0.25 && fades[i].k > fades[i - 1].k + 1e-3 && fades[i - 1].k > 0.05 && fades[i].k < 0.999) mono = false;
      const hf = lg.filter((e: any) => e.kind === 'hitflash'); let hmono = true; for (let i = 1; i < hf.length; i++) if (hf[i].u === hf[i - 1].u && hf[i].t - hf[i - 1].t < 0.25 && hf[i].v > hf[i - 1].v + 1e-3 && hf[i].v < 0.999) hmono = false;
      ga.ashe.trailFadeMonotonic = mono; ga.ashe.hitflashMonotonic = hmono;
    }
    ga.gpuAfterUlts = await G(GPU);
    await lobby('L' + (round * 2 - 1) + ' 第' + round + '轮艾希局后');
    // ---------------- 拉克丝：护盾 20 次 / 回城（完整 + 打断）20 次 / 推塔 ----------------
    const gl: any = await enter('Lux'); gl.round = round; R.games.push(gl);
    // 护盾：在 10 人团战里给队友套 W
    const W1 = await G('(() => { const W = G.world, a = W.nexus[100], b = W.nexus[200]; return [(a.x + b.x) / 2, (a.z + b.z) / 2]; })()');
    await G(FIGHT(String(W1[0]), String(W1[1]))); await sleep(1200);
    await p.evaluate(FPS_ON);
    for (let k = 0; k < 20; k++) { await G(RESET_CD(1)); const v = await G(allyScreen); await aim('W', v); if (k === 0) { await sleep(500); await shot('r' + round + '_lux_shield_pop'); await sleep(1100); } else await sleep(1600); }
    gl.fpsShield = await p.evaluate(FPS_OFF);
    await sleep(3500); await shot('r' + round + '_lux_shield_after'); await G(HEAL_OFF);
    let wl = await G(WR); gl.shield = wl && { on: cntLog(wl.log, 'shield:on'), pulse: cntLog(wl.log, 'shield:pulse'), off: cntLog(wl.log, 'shield:off'), free: cntLog(wl.log, 'shield:free'), live: wl.stats.live.shields, pools: wl.stats.pools.shield };
    await G('(G.wrfx && (G.wrfx.log.length = 0), 0)');
    // 回城：把拉克丝放回己方野区空地（避开团战伤害打断），触控层回城键；10 次完整 + 10 次中途摇杆打断
    await G('(() => { const W = G.world, P = G.player, n = W.nexus[P.team]; for (const u of W.champions()) if (u !== P) { u.x = u.px = n.x; u.z = u.pz = n.z; } P.x = P.px = n.x + (P.team === 100 ? 2600 : -2600); P.z = P.pz = n.z + (P.team === 100 ? 2600 : -2600); P.path = []; P.dest = null; G.lookAt(P.x, P.z); return 0; })()');
    await sleep(1500);
    const rb = await rect('#tc-root .tc-recall'); const jb = await rect('#tc-root .tc-joybase');
    gl.recallBtn = rb; gl.joyBtn = jb; const rec: any[] = [];
    for (let k = 0; k < 20; k++) {
      const full = k % 2 === 0;
      await G('(() => { const W = G.world, P = G.player, n = W.nexus[P.team]; P.x = P.px = n.x + (P.team === 100 ? 2600 : -2600); P.z = P.pz = n.z + (P.team === 100 ? 2600 : -2600); P.path = []; P.dest = null; P.hp = P.maxHp; G.lookAt(P.x, P.z); return 0; })()');
      await sleep(400);
      if (rb) await tap(rb[0], rb[1]); else await p.keyboard.press('b');
      if (full) { await sleep(2500); if (k === 0) await shot('r' + round + '_recall_channel'); await sleep(6700); if (k === 0) await shot('r' + round + '_recall_arrive'); }
      else { await sleep(2200); if (k === 1) await shot('r' + round + '_recall_before_interrupt'); const j = jb ?? [140, 300]; const nI0 = await G('G.wrfx.log.filter(e => e.kind === "recall:interrupt").length'); await drag(j[0], j[1], j[0] + 60, j[1] - 10, 300); let gotInt = true; try { await p.waitForFunction((n: number) => (window as any).__game.wrfx.log.filter((e: any) => e.kind === 'recall:interrupt').length > n, nI0, { timeout: 8000, polling: 50 }); } catch { gotInt = false; } const tI = await G('G.world.time'); await p.waitForFunction((t: number) => (window as any).__game.world.time >= t + 0.6, tI, { timeout: 60000, polling: 100 }); const res = await G('(() => { const w = G.wrfx; if (!w) return null; const s = w.stats(); let vis = 0; w.root.traverse(o => { if (o.visible && o.parent === w.root && o.userData && o.userData.kind === "recall") vis++; }); const others = w.recalls.filter(r => r.u !== G.player); const liveOthersChanneling = others.filter(r => !r.endKind && r.u && G.world.recall?.state(r.u)?.phase === "channel").length; const liveOthersDissolving = others.filter(r => !!r.endKind).length; const liveOthersOrphan = others.filter(r => !r.endKind && (!r.u || !r.u.alive || G.world.recall?.state(r.u)?.phase !== "channel")).length; const mine = w.recalls.filter(r => r.u === G.player).length; return { live: mine, liveOthers: others.length, liveOthersChanneling, liveOthersDissolving, liveOthersOrphan, inUse: s.pools.recall.inUse, visibleRecallGroups: vis }; })()'); await p.waitForFunction((t: number) => (window as any).__game.world.time >= t + 2.6, tI, { timeout: 60000, polling: 100 }); const late = await G('(() => { const w = G.wrfx; const s = w.stats(); const others = w.recalls.filter(r => r.u !== G.player); const liveOthersChanneling = others.filter(r => !r.endKind && r.u && G.world.recall?.state(r.u)?.phase === "channel").length; const liveOthersOrphan = others.filter(r => !r.endKind && (!r.u || !r.u.alive || G.world.recall?.state(r.u)?.phase !== "channel")).length; const mine = w.recalls.filter(r => r.u === G.player).length; return { live: mine, liveOthers: others.length, liveOthersChanneling, liveOthersOrphan, inUse: s.pools.recall.inUse }; })()'); rec.push({ k, gotInt, ...res, late }); if (k === 1) gl.residueShot = await shot('r' + round + '_recall_after_interrupt_700ms'); }
    }
    wl = await G(WR);
    gl.recall = wl && { channel: cntLog(wl.log, 'recall:channel'), arrive: cntLog(wl.log, 'recall:arrive'), interrupt: cntLog(wl.log, 'recall:interrupt'), reconcile: cntLog(wl.log, 'recall:reconcile'), free: cntLog(wl.log, 'recall:free'), residue: rec, pools: wl.stats.pools.recall };
    await G('(G.wrfx && (G.wrfx.log.length = 0), 0)');
    // 推塔：拉克丝走到敌方外塔下，用触控推塔键打塔；塔血量调低让 20 发塔攻击内能推掉；塔打拉克丝 = 核心峰值脉冲
    const tw = await G('(() => { const W = G.world, P = G.player; const ts = W.units.filter(u => u.kind === "turret" && u.team !== P.team && u.alive).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z)); const out = []; for (const T of ts.slice(0, 3)) out.push({ id: T.id, x: T.x, z: T.z, hp: T.maxHp }); return out; })()');
    gl.turrets = []; let shotT = false;
    for (const T of tw.slice(0, 2)) {
      await G('(() => { const W = G.world, P = G.player; const T = W.units.find(u => u.id === ' + T.id + '); for (const u of W.units) if (u.kind === "minion" && u.alive) W.kill(u, null); P.x = P.px = T.x + 380; P.z = P.pz = T.z + 380; P.path = []; P.dest = null; G.lookAt(T.x + 200, T.z + 300); T.hp = Math.min(T.hp, 900); window.__tank = setInterval(() => { P.hp = P.maxHp; }, 500); return 0; })()');
      await sleep(800);
      const tk = await rect('#tc-root [data-testid="turretKey"]'); let dead = false; const t0 = Date.now();
      while (!dead && Date.now() - t0 > -1 && Date.now() - t0 < 14000) { if (tk) await tap(tk[0], tk[1]); await sleep(1500); if (!shotT) { await shot('r' + round + '_turret_core_attack'); shotT = true; } dead = await G('!G.world.units.find(u => u.id === ' + T.id + ').alive'); }
      let forced = false; if (!dead) { await G('(() => { const W = G.world, P = G.player; const T = W.units.find(u => u.id === ' + T.id + '); W.kill(T, P); return 0; })()'); forced = true; dead = true; }
      await sleep(200); if (dead && gl.turrets.length === 0) await shot('r' + round + '_turret_core_dissolve');
      await sleep(1000); await G('(clearInterval(window.__tank), 0)');
      gl.turrets.push({ id: T.id, dead, forcedKill: forced, sec: +((Date.now() - t0) / 1000).toFixed(1) });
    }
    wl = await G(WR);
    gl.core = wl && { atk: cntLog(wl.log, 'core:atk'), die: cntLog(wl.log, 'core:die'), free: cntLog(wl.log, 'core:free'), live: wl.stats.live.cores, pools: wl.stats.pools.core, decal: wl.decal };
    gl.gpuEnd = await G(GPU);
    await lobby('L' + (round * 2) + ' 第' + round + '轮拉克丝局后');
  }
  await shot('lobby_final');
  // 对照：同一时段、同一团战设置，先 wrfx=1 再 ?wrfx=0（改前）各放 20 次艾希 R，看帧率差
  if (process.env.E2E_CONTROL !== 'no') for (const extra of ['', '&wrfx=0']) {
    await p.context().close();
    await openPage(extra); const gc: any = await enter('Ashe'); gc.control = extra ? 'wrfx=0' : 'wrfx=1';
    const W2 = await G('(() => { const W = G.world, a = W.nexus[100], b = W.nexus[200]; return [(a.x + b.x) / 2, (a.z + b.z) / 2]; })()');
    await G(FIGHT(String(W2[0]), String(W2[1]))); await sleep(1500); await p.evaluate(FPS_ON);
    for (let k = 0; k < 20; k++) { await G(RESET_CD(3)); const v = await G(nearestFoeScreen); await aim('R', v); await sleep(1650); }
    gc.fps = await p.evaluate(FPS_OFF); await G(HEAL_OFF); R.games.push(gc);
  }
} catch (e: any) { R.fatal = String(e?.stack ?? e).slice(0, 1500); console.log('FATAL', R.fatal); try { await shot('fatal'); } catch {} }
finally { R.errs = errs.slice(0, 60); R.end = new Date().toISOString(); writeFileSync(OUT + '/e2e_raw.json', JSON.stringify(R, null, 1)); await b.close(); }
console.log('e2e done', OUT);
