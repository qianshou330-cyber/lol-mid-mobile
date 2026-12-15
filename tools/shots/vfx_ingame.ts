// gap/vfx_ingame：局内 4 类特效（回城 / 塔核心 / 护盾球 / 大招弹道）官方｜改前｜改后 对照录屏。
// 逐帧步进（G.step(1/30)），同一 seed、同一脚本，分别以 ?wrfx=0（改前 = 15808bb 原有表现）和默认（改后）各录一遍。
// 用法：flock /workspace/share/aram3d/chrome.lock npx tsx tools/shots/vfx_ingame.ts <recall|turret|shield|asheR|all> <before|after> [端口=4270]
// 输出：/tmp/vfx_ingame/<场景>_<模式>/00000.jpg… + <场景>_<模式>.json（逐帧特效日志 / QA 读数）
import { chromium } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { SETUP } from './m5_skill_scene';
const [scn, mode, port = '4270'] = process.argv.slice(2);
const OUT = process.env.OUT ?? '/tmp/vfx_ingame'; mkdirSync(OUT, { recursive: true });
const W = 960, H = 540;
type Scene = { champ: string; sec: number; setup: string; acts: Record<number, string>; extra?: string };
const PIN_ALL = (cam: string) => '(() => { const W = G.world; const P = G.player; const pins = [];' +
  ' const pin = (u, x, z) => { u.x = u.px = x; u.z = u.pz = z; u.path = []; u.dest = null; u.target = null; pins.push({ u, x, z }); };' +
  ' for (const u of W.champions()) { if (u === P) continue; const n = W.nexus[u.team]; pin(u, n.x + (u.team === 100 ? -300 : 300), n.z); }' +
  ' const st = W.step.bind(W); W.step = (dt, th) => { for (const q of pins) q.u.target = null; st(dt, th); for (const q of pins) { q.u.x = q.x; q.u.z = q.z; q.u.path = []; q.u.dest = null; q.u.hp = q.u.maxHp; } W.units.forEach(u => { if (u.kind === "minion" && u.alive) W.kill(u, null); }); };' +
  cam + ' })()';
const SCENES: Record<string, Scene> = {
  recall: { champ: 'Lux', sec: 9.6, setup: PIN_ALL('const [mx, mz] = W.lanePoint(0.5, 100); P.x = P.px = mx; P.z = P.pz = mz; P.path = []; P.dest = null; G.cam.locked = true; G.cam.dist = G.visual().camDistRiftMobile; G.lookAt(P.x, P.z); return { p: [P.x, P.z] };'), acts: { 6: 'KEY:b' } },
  turret: { champ: 'Lux', sec: 5, setup: PIN_ALL('const T = W.units.filter(u => u.kind === "turret" && u.team === 100 && u.alive).sort((a, b) => Math.hypot(b.x - W.nexus[100].x, b.z - W.nexus[100].z) - Math.hypot(a.x - W.nexus[100].x, a.z - W.nexus[100].z))[0]; P.x = P.px = T.x + 330; P.z = P.pz = T.z + 120; P.path = []; G.cam.locked = false; G.cam.dist = G.visual().camDistRiftMobile; G.lookAt(T.x, T.z + 450); G.__turret = T; return { turret: T.name, p: [T.x, T.z] };'), acts: { 45: 'G.world.kill(G.__turret, null)' } }, // 第二轮：1.5s 处摧毁塔，录核心爆炸
  // 第三轮：塔核取消深度测试后，核心光团会不会盖在塔前面的单位身上——玩家站在塔正前方（离镜头更近的一侧）、镜头中心拉近塔
  turretfront: { champ: 'Lux', sec: 2, setup: PIN_ALL('const T = W.units.filter(u => u.kind === "turret" && u.team === 100 && u.alive).sort((a, b) => Math.hypot(b.x - W.nexus[100].x, b.z - W.nexus[100].z) - Math.hypot(a.x - W.nexus[100].x, a.z - W.nexus[100].z))[0]; P.x = P.px = T.x + 20; P.z = P.pz = T.z + 200; P.path = []; G.cam.locked = false; G.cam.dist = G.visual().camDistRiftMobile; G.lookAt(T.x, T.z + 120); /* 第五轮：玩家改站塔后方（远离镜头一侧）T.z+200，离线投影算出此时玩家身体屏幕范围盖住核心（原来 T.z-150 时玩家在画面下方、与核心不重叠） */ G.__turret = T; return { turret: T.name, p: [T.x, T.z] };'), acts: {} },
  // 第七轮：塔前单位遮挡验证——frame 0 沿相机射线反算站位，让玩家身体在屏幕上盖住塔核心像素；第 8 帧摧毁塔。离线对比：玩家身体块内像素在爆炸前后应不变（trace 里 occ 给出核心像素和站位）
  turretocc: { champ: 'Lux', sec: 2.2, setup: PIN_ALL('const T = W.units.filter(u => u.kind === "turret" && u.team === 100 && u.alive).sort((a, b) => Math.hypot(b.x - W.nexus[100].x, b.z - W.nexus[100].z) - Math.hypot(a.x - W.nexus[100].x, a.z - W.nexus[100].z))[0]; P.path = []; G.cam.locked = false; G.cam.dist = G.visual().camDistRiftMobile; G.lookAt(T.x, T.z + 120); G.__turret = T; G.__occPlace = () => { const P = G.player, T = G.__turret; const v = G.viewOf(T); const b = (v.view ?? v).worldBox(); const H = b.max.y - b.min.y; const cy = b.min.y + 0.8 * H; const c = G.worldToScreen(T.x, T.z, cy); const t0 = G.worldToScreen(T.x, T.z, 0); const hp = G.viewOf(P); const pb = (hp.view ?? hp).worldBox(); const PH = Math.max(120, pb.max.y - pb.min.y); let best = null; for (let dz = -900; dz <= -120; dz += 10) for (let dx = -400; dx <= 400; dx += 10) { const x = T.x + dx, z = T.z + dz; const a = G.worldToScreen(x, z, 0), e = G.worldToScreen(x, z, PH); const vx = e.x - a.x, vy = e.y - a.y, L2 = vx * vx + vy * vy || 1; let t = ((c.x - a.x) * vx + (c.y - a.y) * vy) / L2; const inb = t >= 0.25 && t <= 0.85; t = Math.max(0, Math.min(1, t)); const d = Math.hypot(a.x + vx * t - c.x, a.y + vy * t - c.y) + (inb ? 0 : 200) + (a.y > t0.y ? 0 : 400); if (!best || d < best.d) best = { d, x, z, t, a, e, dz }; } P.x = P.px = best.x; P.z = P.pz = best.z; P.path = []; P.dest = null; G.__occInfo = { core: c, turretGround: t0, turretH: H, coreY: cy, playerH: PH, best }; }; return { turret: T.name, p: [T.x, T.z] };'), acts: { 0: 'G.__occPlace()', 8: 'G.world.kill(G.__turret, null)' } },
  // 第九轮：站地面的英雄永远盖不到核心像素（核心在塔高 0.8H=661，英雄身高 202 → 屏幕上差 ~150px）。所以只在显示上把英雄抬高（root.position.y 的 setter 记下游戏每帧写入的地面高度，getter 返回地面 + lift），
  // 搜索（dx, dz<0 靠近镜头一侧, lift）让英雄身体中点投影到核心像素上；英雄在核心与镜头之间，核心应该被挡住（深度测试）。frame0 放置，第 8 帧摧毁塔。录两遍：默认 / ?wrhide=core（无 wrfx 核心的基准）。
  turretocc2: { champ: 'Lux', sec: 0.6, setup: PIN_ALL('const T = W.units.filter(u => u.kind === "turret" && u.team === 100 && u.alive).sort((a, b) => Math.hypot(b.x - W.nexus[100].x, b.z - W.nexus[100].z) - Math.hypot(a.x - W.nexus[100].x, a.z - W.nexus[100].z))[0]; P.path = []; G.cam.locked = false; G.cam.dist = G.visual().camDistRiftMobile; G.lookAt(T.x, T.z + 120); G.__turret = T; G.__occPlace = () => { const P = G.player, T = G.__turret; const v = G.viewOf(T); const b = (v.view ?? v).worldBox(); const H = b.max.y - b.min.y; const cy = b.min.y + 0.8 * H; const c = G.worldToScreen(T.x, T.z, cy); const hp = G.viewOf(P); const hv = hp.view ?? hp; const pb = hv.worldBox(); const PH = Math.max(120, pb.max.y - pb.min.y); let best = null; for (let dz = -700; dz <= -100; dz += 20) for (let dx = -300; dx <= 300; dx += 10) for (let L = 0; L <= 900; L += 25) { const x = T.x + dx, z = T.z + dz; const s = G.worldToScreen(x, z, L + PH / 2); const d = Math.hypot(s.x - c.x, s.y - c.y) + L * 0.02; if (!best || d < best.d) best = { d, x, z, L, s }; } P.x = P.px = best.x; P.z = P.pz = best.z; P.path = []; P.dest = null; const pos = hv.root.position; let gy = pos.y; Object.defineProperty(pos, "y", { configurable: true, get() { return gy + best.L; }, set(v) { gy = v; } }); G.__occInfo = { core: c, coreWorldY: cy, turretH: H, playerH: PH, best }; }; return { turret: T.name, p: [T.x, T.z] };'), acts: { 0: 'G.__occPlace()', 8: 'G.world.kill(G.__turret, null)' } },
  shield: { champ: 'Lux', sec: 3.6, setup: SETUP('Lux', 650), acts: { 3: 'G.__home2(); G.__cast("W", G.__ally.x, G.__ally.z, null)' }, extra: 'G.cam.dist = G.visual().camDistRiftMobile; G.lookAt(G.__home[0], G.__home[1])' },
  asheR: { champ: 'Ashe', sec: 2.6, setup: SETUP('Ashe', 800), acts: { 3: 'G.__home2(); G.__cast("R")' }, extra: 'G.cam.dist = G.visual().camDistRiftMobile; { const f = G.__foe, h = G.__home; G.lookAt(h[0] * 0.45 + f.x * 0.55, h[1] * 0.45 + f.z * 0.55); }' },
  // 第十轮：命中点在画面中央（镜头直接对准被命中的敌人），量命中半径时不被画面顶边截断
  asheRmid: { champ: 'Ashe', sec: 2.6, setup: SETUP('Ashe', 800), acts: { 3: 'G.__home2(); G.__cast("R")' }, extra: 'G.cam.dist = G.visual().camDistRiftMobile; { const f = G.__foe, h = G.__home; G.lookAt(f.x, f.z); }' },
};
const list = scn === 'all' ? Object.keys(SCENES) : [scn];
const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-precise-memory-info', '--js-flags=--expose-gc'] });
try {
  for (const id of list) {
    const S = SCENES[id]; const dir = OUT + '/' + id + '_' + mode + (process.env.DIR_SUFFIX ?? ''); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
    const p = await b.newPage({ viewport: { width: W, height: H } });
    await p.routeWebSocket(/.*/, () => {});
    const errs: string[] = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
    const q = 'map=map11&capture=1&champ=' + S.champ + '&fog=0&seed=5&touch=1' + (mode === 'before' ? '&wrfx=0' : '') + (process.env.EXTRA_Q ?? ''); // 第七轮：EXTRA_Q="&wrarrive=wr" 等额外 URL 参数
    await p.goto('http://127.0.0.1:' + port + '/game.html?' + q, { timeout: 600000 });
    await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
    const G = (s: string) => p.evaluate(async s => { const G = (window as any).__game; void G; return await eval(s); }, s);
    await G('G.idle()'); await G('G.svfx.ready'); await G('G.cfx && G.cfx.ready'); await G('G.rfx && G.rfx.ready'); await G('G.wrfx && G.wrfx.ready');
    const info = await G(S.setup); if (S.extra) await G(S.extra);
    for (let i = 0; i < 3; i++) { await G('G.step(1/30)'); await G('G.idle()'); }
    const n = Math.round(S.sec * 30); const ft: number[] = []; const trace: any[] = [];
    for (let i = 0; i < n; i++) {
      const a = S.acts[i]; if (a) { if (a.startsWith('KEY:')) await p.keyboard.press(a.slice(4)); else await G(a); }
      const t = Date.now(); await G('G.step(1/30)'); ft.push(Date.now() - t);
      if (i % 15 === 0) await G('G.idle()');
      await p.screenshot({ path: dir + '/' + String(i).padStart(5, '0') + '.jpg', type: 'jpeg', quality: 92 });
      trace.push(await G('(() => { const P = G.player, W = G.world; const ws = (u) => u ? G.worldToScreen(u.x, u.z, 0) : null; const hpx = (u) => { const v = u && G.viewOf(u); if (!v) return null; const b = (v.view ?? v).worldBox(); const H = b.max.y - b.min.y; const y0 = b.min.y; const a = G.worldToScreen(u.x, u.z, 0), c = G.worldToScreen(u.x, u.z, H); const e = G.worldToScreen(u.x + 100, u.z, 0); return { H: +H.toFixed(1), y0: +y0.toFixed(1), px: +Math.hypot(a.x - c.x, a.y - c.y).toFixed(1), pxPer100: +Math.hypot(a.x - e.x, a.y - e.y).toFixed(2) }; }; const T = G.__turret; return { t: +W.time.toFixed(3), p: ws(P), foe: ws(G.__foe), ally: ws(G.__ally), turret: ws(T), turretTop: T ? G.worldToScreen(T.x, T.z, 600) : null, pTop: P ? G.worldToScreen(P.x, P.z, 180) : null, wr: G.wrfx ? G.wrfx.stats() : null, hp: hpx(P), hfoe: hpx(G.__foe), hally: hpx(G.__ally), hT: hpx(T), sv: G.svfx.systems.filter(s => !s.disposed).map(s => ((s.def && s.def.path) || "?").split("/").pop() + ":" + s.emitters.filter(e => !e.done && (e.ps.length || (e.strip && e.strip.visible))).length), efkLive: (G.vfxAim().efk && G.vfxAim().efk.info().live) || 0 }; })()'));
    }
    const res = { scene: id, mode, q, info, frames: n, errs, ftMedian: ft.sort((a, c) => a - c)[ft.length >> 1], log: await G('G.wrfx ? G.wrfx.log.slice() : null'), cfx: await G('G.cfx ? G.cfx.log.slice(-80).map(l => ({ t: +l.t.toFixed(3), kind: l.kind, key: l.key, system: l.system })) : null'), rfx: await G('G.rfx ? G.rfx.log.slice() : null'), wrfxStats: await G('G.wrfx ? G.wrfx.stats() : null'), efk: await G('G.vfxAim && G.vfxAim().efk ? G.vfxAim().efk.info() : null'), bars: await G('G.bars()'), occ: await G('G.__occInfo ?? null'), trace };
    writeFileSync(dir + '.json', JSON.stringify(res, null, 1));
    console.log(id, mode, 'frames', n, 'ft', res.ftMedian, 'errs', errs.length, errs.slice(0, 3));
    await p.close();
  }
} finally { await b.close(); }

