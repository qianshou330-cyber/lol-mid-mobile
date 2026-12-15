// 第六轮：阿狸 Q 去程白色长光束定位。复现 QA 06 步骤 lat0（起点 (9224,13758)，方向 (0.9979,0.0655)，靶子沿线 499 / 横偏 33）。
// 每帧记录 svfx 所有系统的所有发射器（系统名 / 发射器名 / 类型 / 贴图 / 粒子数 / 屏幕包围盒 / 最长条带屏幕长度），
// 另记弹体、riftVfx combatFx / aimGlow / efk / wrfx 的活动数；在「出手后约 0.33 秒」那一帧做二分：逐个隐藏发射器 / 根节点重渲染，
// 存图，离线用像素差找出哪一个产生了长光束。只读：不改模拟，不改游戏代码。
// 用法：npx tsx tools/shots/vfx_ahri_q.ts [端口=4275]   输出：OUT(默认 /tmp/vfx_ingame)/ahriQ/
import { chromium } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { SETUP } from './m5_skill_scene';
const port = process.argv[2] ?? '4275';
const OUT = (process.env.OUT ?? '/tmp/vfx_ingame') + '/ahriQ'; rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT, { recursive: true });
const W = 852, H = 393;
const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-precise-memory-info', '--js-flags=--expose-gc'] });
try {
  const p = await b.newPage({ viewport: { width: W, height: H } });
  await p.routeWebSocket(/.*/, () => {});
  const errs: string[] = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  await p.goto('http://127.0.0.1:' + port + '/game.html?map=map11&capture=1&champ=Ahri&fog=0&seed=5&touch=1', { timeout: 600000 });
  await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
  const G = (s: string) => p.evaluate(async s => { const G = (window as any).__game; void G; return await eval(s); }, s);
  await G('G.idle()'); await G('G.svfx.ready'); await G('G.cfx && G.cfx.ready'); await G('G.wrfx && G.wrfx.ready');
  await G(SETUP('Ahri', 800));
  // 页面里的采集函数
  await G(String.raw`(() => {
    const DX = 0.9979, DZ = 0.0655, PX = -DZ, PZ = DX;
    G.__place = (along, lat) => { const me = G.player; const q = G.__pins.find(q => q.u === G.__foe); q.x = me.x + DX * along + PX * lat; q.z = me.z + DZ * along + PZ * lat; q.u.x = q.u.px = q.x; q.u.z = q.u.pz = q.z; };
    const me = G.player; G.__home = [9224, 13758]; me.x = me.px = 9224; me.z = me.pz = 13758; me.path = []; me.dest = null; me.dash = null;
    G.cam.locked = true; G.cam.dist = G.visual().camDistRiftMobile; G.lookAt(me.x, me.z);
    G.__castQ = () => G.__cast('Q', me.x + DX * 500, me.z + DZ * 500, null);
    const scene = (() => { let o = G.svfx.systems[0]?.group ?? null; return o; })();
    G.__sceneRoot = () => { let s = G.svfx.systems[0]?.group ?? G.svfx.scene; while (s && s.parent) s = s.parent; return s; };
    G.__proj = (a) => { const v = G.worldToScreen(a.x, a.z, 100); return [Math.round(v.x), Math.round(v.y)]; };
    G.__bbox = (pts) => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [x, y] of pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return pts.length ? [Math.round(x0), Math.round(y0), Math.round(x1), Math.round(y1)] : null; };
    G.__dump = () => {
      const out = { t: +G.world.time.toFixed(3), sys: [], proj: [], other: {} };
      for (const s of G.svfx.systems) {
        if (s.disposed) continue; const nm = s.def?.path ?? s.def?.name ?? '?';
        for (const e of s.emitters) {
          if (e.done) continue; const n = e.ps.length; const row = { sys: nm.split('/').pop(), em: e.e.name, kind: e.kind, mode: e.mode, tex: (e.texPath ?? '').split('/').pop(), n, blend: e.e.blendMode, pass: e.e.pass, dir: e.e.isDirectionOriented ? 1 : 0, lo: (e.e.particleIsLocalOrientation || e.e.isLocalOrientation) ? 1 : 0 };
          const pts = []; let strip = 0;
          if (e.strip && e.strip.visible && e.stripGeo) { const pos = e.stripGeo.getAttribute('position'); const cnt = Math.floor(e.stripGeo.drawRange.count / 6) + 1; let prev = null; for (let i = 0; i < cnt; i++) { const x = pos.getX(i * 2), y = pos.getY(i * 2), z = pos.getZ(i * 2); const v = G.worldToScreen(x, z, y); pts.push([v.x, v.y]); if (prev) strip += Math.hypot(v.x - prev[0], v.y - prev[1]); prev = [v.x, v.y]; } row.strip = Math.round(strip); }
          else for (const q of e.ps) { const v = G.worldToScreen(q.pos.x, q.pos.z, q.pos.y); pts.push([v.x, v.y]); }
          row.bbox = G.__bbox(pts); if (n || row.strip) out.sys.push(row);
        }
      }
      for (const q of G.world.projectiles) if (q.alive && q.owner === G.player) out.proj.push({ x: Math.round(q.x), z: Math.round(q.z), dx: +q.dx.toFixed(4), dz: +q.dz.toFixed(4), vfx: q.vfx, scr: G.__proj(q) });
      const va = G.vfxAim ? G.vfxAim() : null;
      out.other = { combat: va?.fx?.active ? va.fx.active() : null, efk: va?.efk?.info ? { live: va.efk.info().live, played: va.efk.info().played } : null, wrfx: G.wrfx ? G.wrfx.stats().live : null };
      return out;
    };
    G.__tops = () => { const s = G.__sceneRoot(); return s ? s.children.map((c, i) => ({ i, name: c.name || c.type, vis: c.visible, kids: c.children.length })) : []; };
    return 1; })()`);
  const frames: any[] = []; const tops: any[] = [];
  const saveLog = () => { try { writeFileSync(OUT + '/ahriQ_log.json', JSON.stringify({ errs, tops, frames }, null, 1)); } catch {} };
  const shot = (name: string) => p.screenshot({ path: OUT + '/' + name + '.jpg', type: 'jpeg', quality: 92 });
  for (let i = 0; i < 3; i++) { await G('G.step(1/30)'); await G('G.idle()'); }
  // ---- 变体 A：lat0（靶子沿线 499、横偏 33） ----
  await G('G.__place(499, 33)'); await G('G.__castQ()');
  const K = 10;
  for (let i = 0; i < 32; i++) {
    await G('G.step(1/30)'); if (i % 15 === 0) await G('G.idle()');
    await shot('a_' + String(i).padStart(3, '0'));
    frames.push({ variant: 'lat0', f: i, ...(await G('G.__dump()')) });
    if (i === K) {
      // 二分：该帧全图 vs 逐个隐藏
      tops.push(...(await G('G.__tops()')));
      await shot('bis_full');
      const list: { id: string; js: string; undo: string }[] = await G(String.raw`(() => {
        const L = []; G.__bisUndo = [];
        let k = 0;
        for (const s of G.svfx.systems) { if (s.disposed) continue; for (const e of s.emitters) { if (e.done || !(e.ps.length || (e.strip && e.strip.visible))) continue; const id = 'em' + (k++) + ':' + (s.def?.path ?? '?').split('/').pop() + ':' + e.e.name; const mats = []; if (e.strip) mats.push(e.strip.material); if (e.batch) mats.push(e.batch.material); for (const q of e.ps) { if (q.mat) mats.push(q.mat); if (q.obj && q.obj.material) mats.push(q.obj.material); } G['__b_' + id] = mats; L.push({ id, js: 'G["__b_' + id + '"].forEach(m => m.visible = false)', undo: 'G["__b_' + id + '"].forEach(m => m.visible = true)' }); } }
        const root = G.__sceneRoot(); let ti = 0; if (root) root.traverse(c => { if (/^(wrfx|vfx_aim\.combat)$|^aimGlow/i.test(c.name || '')) { const i = ti++; G['__t_' + i] = c; L.push({ id: 'top' + i + ':' + c.name, js: 'G.__t_' + i + '.visible = false', undo: 'G.__t_' + i + '.visible = true' }); } });
        return L; })()`);
      for (const it of list) { await G(it.js); await G('G.step(0.00001)'); await shot('bis_' + it.id.replace(/[^A-Za-z0-9_:.-]/g, '_')); await G(it.undo); }
      await G('G.step(0.00001)');
      writeFileSync(OUT + '/bis_list.json', JSON.stringify(list.map(l => l.id), null, 1));
    }
  }
  // ---- 变体 B：lat300（靶子沿线 519、横偏 267），只记日志和少量截图 ----
  saveLog(); for (let i = 0; i < 36; i++) { await G('G.step(1/30)'); }
  await G('G.__place(519, 267)'); await G('G.__castQ()');
  for (let i = 0; i < 18; i++) {
    await G('G.step(1/30)'); if (i % 15 === 0) await G('G.idle()');
    if (i === 6 || i === 10 || i === 14) await shot('b_' + String(i).padStart(3, '0'));
    frames.push({ variant: 'lat300', f: i, ...(await G('G.__dump()')) });
  }
  saveLog();
  console.log('ahriQ frames', frames.length, 'errs', errs.length, errs.slice(0, 3));
  await p.close();
} finally { await b.close(); }
