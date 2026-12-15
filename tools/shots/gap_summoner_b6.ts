// gap 召唤师技能 B6 截图（桌面 D/F 键 + 手机 D/F 点按 / 拖动）。dev server 带 __DEBUG_HOOKS__，?capture 定帧，手动 step。
// 用法：npx tsx tools/shots/gap_summoner_b6.ts <desk|iphoneFs|pixelFs|seFs|androidSm> <基址> <输出目录> [sum 参数=SummonerFlash,SummonerSnowball]
// 桌面：HUD 两格 → 按住 D（闪现范围指示）→ 松开（放出 + 冷却）→ 按住 F（雪球方向线）→ Esc 取消 → 点按 F（扔出）→ 命中标记倒计时（cd = 1e9 占位显示剩余秒）
// 手机：HUD → 点 D（闪现朝自动落点）→ 拖 F（雪球方向线）→ 拖进取消圈松手（取消）→ 拖 D（范围指示）松手放
import { chromium, devices } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import cfg from '../../config/champions.json';
import { DEVS, open } from './m3_lib';
const [MODE = 'desk', BASE = 'http://127.0.0.1:4264', OUT = '/tmp/b6shots', SUM = 'SummonerFlash,SummonerSnowball'] = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });
const CH = (cfg.champions as { id: string }[]).map(c => c.id);
const url = `${BASE}/game.html?champ=${CH[0]}&blue=${CH.slice(0, 5).join(',')}&red=${CH.slice(5, 10).join(',')}&seed=1&capture&sum=${SUM}&sumai=0`;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const log: Record<string, unknown> = { url, mode: MODE }; const errs: string[] = [];
let p: import('playwright-core').Page, cleanup = async () => {}, cdp: any = null;
if (MODE === 'desk') {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', timeout: 600000, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  p = await b.newPage({ viewport: { width: 1280, height: 720 } }); cleanup = () => b.close();
  await p.addInitScript('globalThis.__name = (f) => f;'); await p.addInitScript(() => { let s = 12345; Math.random = () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296); localStorage.clear(); });
} else { const e = await open(MODE); p = e.p; cdp = e.cdp; cleanup = () => e.b.close(); e.errors.length = 0; p.on('pageerror', x => errs.push(x.message)); log.device = DEVS[MODE].note; }
p.on('pageerror', e => errs.push(e.message));
await p.goto(url, { timeout: 600000, waitUntil: 'commit' });
await p.waitForFunction(() => !!(window as any).__game, null, { timeout: 1500000, polling: 1000 });
for (let i = 0; i < 2000; i++) { const ph = await p.evaluate(() => { const G = (window as any).__game; G.step(1 / 30); return G.state.phase; }); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 40; i++) { await p.evaluate(async () => { const G = (window as any).__game; G.step(0); await G.idle?.(); }); await sleep(400); }
const step = async (n = 3) => { await p.evaluate(async (n) => { const G = (window as any).__game; for (let i = 0; i < n; i++) G.step(1 / 30); await G.idle?.(); G.step(0); await G.idle?.(); }, n); await sleep(150); };
const ff = (s: number) => p.evaluate((s) => (window as any).__game.ff(s), s);
const st = () => p.evaluate(() => { const G = (window as any).__game; const P = G.player, W = G.world; const S = W.summoners; const f = (k: string) => { const s = S?.get(P, k); return s ? { id: s.id, cd: Math.round(s.cd * 100) / 100, tier: s.tier } : null; };
  return { t: Math.round(W.time * 100) / 100, x: Math.round(P.x), z: Math.round(P.z), D: f('D'), F: f('F'), cmds: G.cmdLog().filter((c: any) => c.type === 'summoner').map((c: any) => ({ tick: c.tick, seat: c.seat, args: c.args })), indicator: !!G.svfx && undefined }; });
const shot = async (n: string) => { await step(2); await p.screenshot({ path: `${OUT}/${MODE}_${n}.png` }); };
await ff(6); await step(4); log.start = await st();
// 玩家出生在泉水，朝地图中心有空地；画面点：屏幕中心偏右上的地面
const vp = p.viewportSize()!; const aimPt: [number, number] = [vp.width * 0.62, vp.height * 0.42]; const aimPt2: [number, number] = [vp.width * 0.40, vp.height * 0.40];
if (MODE === 'desk') {
  await shot('01_hud_two_cells');
  await p.mouse.move(...aimPt); await p.keyboard.down('d'); await step(2); await shot('02_hold_D_flash_indicator'); log.holdD = await st();
  await p.keyboard.up('d'); await step(3); await shot('03_released_D_flash_cast'); log.afterFlash = await st();
  await p.mouse.move(...aimPt2); await p.keyboard.down('f'); await step(2); await shot('04_hold_F_snowball_line');
  await p.keyboard.press('Escape'); await p.keyboard.up('f'); await step(2); await shot('05_escape_cancels'); log.afterEsc = await st();
  await p.keyboard.down('f'); await step(1); await p.keyboard.up('f'); await step(3); await shot('06_F_tap_cast'); log.afterF = await st();
} else {
  const rect = async (sel: string) => p.evaluate((s) => { const r = document.querySelector(s)!.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.width]; }, sel) as Promise<number[]>;
  const touch = (type: string, x?: number, y?: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 7, radiusX: 6, radiusY: 6, force: 1 }] });
  await shot('01_hud_two_cells'); const d = await rect('.tc-sum[data-slot="D"]'), f = await rect('.tc-sum[data-slot="F"]'); log.cells = { D: d, F: f };
  await touch('touchStart', d[0], d[1]); await sleep(60); await touch('touchEnd'); await step(3); await shot('02_tap_D_flash'); log.afterTapD = await st();
  await ff(1); await step(2);
  await touch('touchStart', f[0], f[1]); await sleep(60); await touch('touchMove', f[0] - 70, f[1] - 40); await sleep(80); await shot('03_drag_F_snowball_line'); log.dragF = await st();
  const cx = await p.evaluate(() => { const c = document.querySelector('.tc-cancel') as HTMLElement | null; if (!c) return null; const r = c.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  if (cx) { await touch('touchMove', cx[0], cx[1]); await sleep(80); await shot('04_drag_into_cancel'); }
  await touch('touchEnd'); await step(2); log.afterCancel = await st();
  await touch('touchStart', f[0], f[1]); await sleep(60); await touch('touchMove', f[0] - 70, f[1] - 40); await sleep(80); await touch('touchEnd'); await step(3); await shot('05_drag_release_F_cast'); log.afterDragF = await st();
}
log.errors = errs; writeFileSync(`${OUT}/${MODE}_log.json`, JSON.stringify(log, null, 1)); console.log(JSON.stringify(log).slice(0, 1500));
await cleanup();
