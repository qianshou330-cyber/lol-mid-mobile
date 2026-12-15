// 手机收尾：截图 + 字号/触控区扫描。用法：
//   M3_OUT=... npx tsx tools/shots/mobile_polish.ts <before|after> <机型> [基址] [页面=site.html]
// 机型：iphoneFs(844×390) seFs(667×375) pixelFs(915×412) androidSm(640×360) portrait(390×844 竖屏，只拍遮罩)
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium, devices, type BrowserContext, type Page } from 'playwright-core';
import { SCAN_JS, sleep, measure } from './m3_lib';

const TAG = process.argv[2] ?? 'after';
const DEV = process.argv[3] ?? 'iphoneFs';
const BASE = process.argv[4] ?? 'http://127.0.0.1:4263';
const PAGE = process.argv[5] ?? 'site.html';
const ONLY = process.argv[6] ?? 'all'; // all | front（只拍大厅/商城/藏品/房间，不进对局）
const OUT = process.env.M3_OUT ?? '/workspace/share/aram3d/gaps/mobile_polish';
mkdirSync(`${OUT}/shots`, { recursive: true });
mkdirSync(`${OUT}/logs`, { recursive: true });
mkdirSync(`${OUT}/compare`, { recursive: true });

type Ins = { top: number; right: number; bottom: number; left: number };
type Dev = { key: string; name: string; base: string; vp: [number, number]; screen: [number, number]; ins: Ins; portrait?: boolean; note: string };
const DEVS: Record<string, Dev> = {
  iphoneFs: { key: 'iphoneFs', name: 'iPhone14_844x390', base: 'iPhone 14', vp: [844, 390], screen: [390, 844], ins: { top: 0, right: 47, bottom: 21, left: 47 }, note: 'iPhone 14 横屏 844×390' },
  seFs: { key: 'seFs', name: 'iPhoneSE_667x375', base: 'iPhone SE (3rd gen)', vp: [667, 375], screen: [375, 667], ins: { top: 0, right: 0, bottom: 0, left: 0 }, note: 'iPhone SE 横屏 667×375' },
  pixelFs: { key: 'pixelFs', name: 'Pixel7_915x412', base: 'Pixel 7', vp: [915, 412], screen: [412, 915], ins: { top: 0, right: 0, bottom: 0, left: 24 }, note: 'Pixel 7 横屏 915×412' },
  androidSm: { key: 'androidSm', name: 'Android_640x360', base: 'Pixel 5', vp: [640, 360], screen: [360, 640], ins: { top: 0, right: 0, bottom: 0, left: 0 }, note: '小屏安卓 横屏 640×360' },
  portrait: { key: 'portrait', name: 'iPhone14_portrait_390x844', base: 'iPhone 14', vp: [390, 844], screen: [390, 844], ins: { top: 47, right: 0, bottom: 34, left: 0 }, portrait: true, note: 'iPhone 14 竖屏 390×844（请横屏玩）' },
};

async function open(devKey: string) {
  const dev = DEVS[devKey]; if (!dev) throw new Error('unknown dev ' + devKey);
  const d = devices[dev.base] as any; if (!d) throw new Error('no device ' + dev.base);
  const { defaultBrowserType: _d, viewport: _v, screen: _s, ...dd } = d;
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const [w, h] = dev.vp;
  const ctx: BrowserContext = await b.newContext({ ...dd, viewport: { width: w, height: h }, screen: { width: dev.screen[0], height: dev.screen[1] }, bypassCSP: true });
  await ctx.addInitScript('globalThis.__name = (f) => f; { let s = 12345; Math.random = () => ((s = (s * 16807) % 2147483647) / 2147483647); }');
  const p = await ctx.newPage();
  const errors: string[] = []; const blocked: string[] = [];
  await p.route('**/*', r => { const u = new URL(r.request().url()); if (u.protocol === 'data:' || u.protocol === 'blob:' || u.hostname === '127.0.0.1') return r.continue(); blocked.push(r.request().url()); return r.abort(); });
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error') errors.push('console.error: ' + m.text().slice(0, 300)); });
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: d.deviceScaleFactor, mobile: true, screenOrientation: dev.portrait ? { type: 'portraitPrimary', angle: 0 } : { type: 'landscapePrimary', angle: 90 } } as any);
  let safeOk: boolean | string = true;
  try { await cdp.send('Emulation.setSafeAreaInsetsOverride' as any, { insets: dev.ins } as any); } catch (err) { safeOk = String(err).slice(0, 200); }
  return { b, ctx, p, cdp, dev, errors, blocked, safeOk };
}

const crop = async (p: Page, sel: string, file: string) => {
  const loc = p.locator(sel).first();
  if (await loc.count() && await loc.isVisible()) { await loc.screenshot({ path: file }); return true; }
  return false;
};

const fontScan = async (p: Page) => p.evaluate(() => {
  const items: any[] = [];
  const vis = (el: Element) => {
    const st = getComputedStyle(el); if (st.display === 'none' || st.visibility === 'hidden' || +st.opacity === 0) return false;
    const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0;
  };
  const push = (sel: string, label: string) => {
    for (const el of document.querySelectorAll(sel)) {
      if (!vis(el)) continue;
      const st = getComputedStyle(el); const r = el.getBoundingClientRect();
      items.push({ label, sel, text: (el.textContent || '').trim().slice(0, 20), font: parseFloat(st.fontSize), w: +r.width.toFixed(1), h: +r.height.toFixed(1) });
    }
  };
  push('.mh-score .cs, .mh-score span.cs, .mh-score', '顶栏/补刀区');
  push('.tc-cs, .tc-small:not(.tc-recall):not(.tc-gate)', '补刀键');
  push('.tc-skill .tc-key', 'QWER键字');
  push('.tc-sum .tc-key', '召唤师键字');
  push('.tc-recall b, .tc-gate b', '回城/传送');
  push('#tc-rotate', '竖屏提示');
  const rot = document.getElementById('tc-rotate');
  return {
    items,
    rotate: rot ? { display: getComputedStyle(rot).display, text: (rot.textContent || '').trim() } : null,
    inner: [innerWidth, innerHeight],
  };
});

const e = await open(DEV);
const { p } = e;
const t0 = Date.now();
const log = (s: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${s}`);
const scans: Record<string, any> = {};
log(`${e.dev.note} ${TAG} ${BASE}/${PAGE} 安全区覆盖 ${e.safeOk}`);

const F = (f: string) => p.evaluate(`(() => { const F = window.__game.flow; return (${f}); })()`) as Promise<any>;
const stage = () => p.evaluate(() => (window as any).__game?.flow?.stage ?? null);
const phase = () => p.evaluate(() => (window as any).__game?.state?.phase ?? null);
const waitStage = async (s: string, sec = 60) => { for (let i = 0; i < sec * 4; i++) { if ((await stage()) === s) return true; await sleep(250); } return false; };
const settle = async (ms = 800) => { try { await p.evaluate(() => (window as any).__game?.idle?.()); } catch { /* */ } await sleep(ms); try { await p.evaluate(() => (window as any).__game?.idle?.()); } catch { /* */ } };
const shot = async (n: string) => {
  await settle();
  const file = `${OUT}/shots/${TAG}_${DEV}_${n}.png`;
  await p.screenshot({ path: file });
  const sc = await p.evaluate(SCAN_JS) as any;
  const m = await measure(p);
  const fonts = await fontScan(p);
  scans[n] = { scan: sc, m, fonts, file };
  log(`shot ${n} bad=${sc.bad.length} outside=${sc.outside.length} ${file}`);
  return { sc, fonts };
};

if (e.dev.portrait) {
  await p.goto(`${BASE}/${PAGE}?seed=1`);
  for (let i = 0; i < 120; i++) { if ((await stage()) === 'login') break; await sleep(500); }
  await sleep(1200);
  const { fonts } = await shot('portrait_login');
  log('竖屏提示 ' + JSON.stringify(fonts.rotate));
} else {
  // —— 大厅 / 商城 / 藏品 / 联机房间 ——
  await p.goto(`${BASE}/${PAGE}?seed=1`);
  for (let i = 0; i < 120; i++) { if ((await stage()) === 'login') break; await sleep(500); }
  await sleep(800);
  await F('F.guest()'); await waitStage('lobby'); await sleep(600);
  await F(`F.debugEnsureWallet({ be: 50000, oe: 2200, owned: ['Garen','Ashe','Ezreal','Annie','Lux'], skinShards: [{ champ: 'Ezreal', skin: 1 }, { champ: 'Ashe', skin: 1 }], skins: { Ezreal: [0, 1] }, selected: { Ezreal: 0 } })`);
  await waitStage('lobby'); await sleep(500);
  await shot('02_lobby');

  await F('F.openStore()'); await waitStage('store', 20); await sleep(700);
  await shot('10_store');
  await F(`F.storeApi && F.storeApi.setFilter && (F.storeApi.filter, 0)`);
  // 皮肤标签（若有）
  await p.evaluate(() => {
    const F = (window as any).__game?.flow;
    const api = F?.storeApi;
    if (api && typeof api.refresh === 'function') {
      // 点「皮肤」按钮：找 UI 按钮较难，走调试若无则忽略
    }
  });

  await F('F.openCollection()'); await waitStage('collection', 20); await sleep(700);
  await shot('11_collection');

  await F('F.showLobby()'); await waitStage('lobby', 20); await sleep(400);
  const hasNet = await F('!!F.c.openNet');
  if (hasNet) {
    await F('F.c.openNet()'); await sleep(1200);
    await shot('03_room_entry');
    await p.evaluate(async () => {
      document.querySelectorAll('.nr-root').forEach(r => ((r as HTMLElement).style.display = 'none'));
      const u = '/src/net/roomUi.ts';
      const m: any = await import(/* @vite-ignore */ u);
      const r = new m.RoomUi({ defaultName: () => '霜原旅者', create: async () => {}, join: async () => {}, start: () => {}, leave: () => {}, close: () => {} });
      (window as any).__m3room = r;
      r.showRoom({ code: '12345', title: '霜原旅者的房间', me: 'a', host: 'a', stage: 'lobby', members: [{ cid: 'a', name: '霜原旅者', seat: 0, online: true }, { cid: 'b', name: '冰桥游侠', seat: 1, online: true }, { cid: 'c', name: '雪岭学徒', seat: 3, online: false }] });
    }).catch(err => log('房间视图模拟失败 ' + err));
    await sleep(600);
    await shot('03b_room_members');
    await p.evaluate(() => { const r = (window as any).__m3room; if (r) { r.hide(); r.root.remove(); r.mini?.remove?.(); } document.querySelectorAll('.nr-root').forEach(x => ((x as HTMLElement).style.display = 'none')); });
  }

  if (ONLY === 'front') { writeFileSync(`${OUT}/logs/scan_${TAG}_${DEV}.json`, JSON.stringify({ dev: e.dev, scans, errors: e.errors, blocked: e.blocked.length, safeOk: e.safeOk, at: new Date().toString(), only: ONLY }, null, 1)); log('done front-only errors=' + e.errors.length); await e.b.close(); process.exit(0); }
  // —— 对局 HUD + 结算（跳过选人，直接进对局）——
  await p.goto(`${BASE}/${PAGE}?seed=1&champ=Ezreal`);
  let inGame = false;
  for (let i = 0; i < 180; i++) { if ((await phase()) === 'game') { inGame = true; break; } await sleep(500); }
  log('进入对局 ' + inGame);
  if (inGame) {
    await sleep(2500);
    await shot('hud');
    const fs = await fontScan(p);
    scans.hud_fonts = fs;
    log('HUD 字号 ' + JSON.stringify(fs.items));
    await crop(p, '.tc-cs, .tc-small:not(.tc-recall):not(.tc-gate)', `${OUT}/shots/${TAG}_${DEV}_hud_csbtn.png`);
    // 技能键区：包一层 QWER
    const skills = p.locator('.tc-skill');
    const nSk = await skills.count();
    if (nSk) {
      const box = await skills.first().boundingBox();
      const last = await skills.nth(nSk - 1).boundingBox();
      if (box && last) {
        const x = Math.max(0, Math.min(box.x, last.x) - 8);
        const y = Math.max(0, Math.min(box.y, last.y) - 8);
        const w = Math.max(box.x + box.width, last.x + last.width) - x + 8;
        const h = Math.max(box.y + box.height, last.y + last.height) - y + 8;
        await p.screenshot({ path: `${OUT}/shots/${TAG}_${DEV}_hud_qwer.png`, clip: { x, y, width: w, height: h } });
      }
    }
    await crop(p, '.mh-score', `${OUT}/shots/${TAG}_${DEV}_hud_score.png`);
    await p.evaluate(() => (window as any).__game.destroy('nexus', 200));
    let end = false;
    for (let i = 0; i < 90; i++) { if ((await phase()) === 'end') { end = true; break; } await sleep(1000); }
    log('结算页 ' + end);
    if (end) { await sleep(1500); await shot('09_end'); }
  }
}

writeFileSync(`${OUT}/logs/scan_${TAG}_${DEV}.json`, JSON.stringify({ dev: e.dev, scans, errors: e.errors, blocked: e.blocked.length, safeOk: e.safeOk, at: new Date().toString() }, null, 1));
log('done errors=' + e.errors.length);
await e.b.close();
