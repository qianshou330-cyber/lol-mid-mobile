// gap 召唤师技能 B7：选人界面 D/F 两格 + 选择面板 + 进局 HUD（桌面 ?capture 固定步进；手机按 m3_lib 机型模拟、真实时间）。
// 用法：npx tsx tools/shots/gap_summoner_b7.ts <desk|iphoneTb|iphoneFs|seTb|pixel|i16> <基址> <输出目录> [aram|rift] [选的技能=SummonerHeal]
// 记录：两格 / 面板的位置、点选后 sumPick 与 localStorage、开局装配（M.setup().summoners）和玩家实际两格、HUD D/F 格子是否建了。
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { open, sleep, SCAN_JS } from './m3_lib';
const [DEV = 'desk', BASE = 'http://127.0.0.1:4266', OUTD = '/tmp/b7shots', MODE = 'aram', PICK = 'SummonerHeal'] = process.argv.slice(2);
mkdirSync(OUTD, { recursive: true }); const desk = DEV === 'desk'; const tag = `${DEV}_${MODE}`;
let p: Page; let close: () => Promise<void>; const errors: string[] = []; const log: any = { dev: DEV, mode: MODE };
if (desk) {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, bypassCSP: true });
  await ctx.addInitScript('globalThis.__name = (f) => f; { let s = 12345; Math.random = () => ((s = (s * 16807) % 2147483647) / 2147483647); }');
  p = await ctx.newPage(); p.on('pageerror', e => errors.push('pageerror: ' + e.message)); close = () => b.close();
  await p.route('**/*', r => { const u = new URL(r.request().url()); return u.protocol === 'data:' || u.protocol === 'blob:' || u.hostname === '127.0.0.1' ? r.continue() : r.abort(); });
} else { const e = await open(DEV); p = e.p; close = () => e.b.close(); p.on('pageerror', x => errors.push('pageerror: ' + x.message)); }
const cap = desk ? '&capture' : '';
await p.goto(`${BASE}/game.html?seed=1${cap}${MODE === 'rift' ? '&map=map11' : ''}`);
const G = (f: string) => p.evaluate(`(() => { const G = window.__game, F = G.flow; return (${f}); })()`) as Promise<any>;
const step = async (n: number) => { if (!desk) { await sleep(n * 34); return; } for (let i = 0; i < n; i++) await p.evaluate(() => (window as any).__game.step(1 / 30)); };
const settle = async () => { for (let k = 0; k < 6; k++) { await p.evaluate(() => (window as any).__game?.idle?.()); await step(1); await sleep(250); } };
const shot = async (n: string) => { await settle(); await p.screenshot({ path: `${OUTD}/${tag}_${n}.png` }); console.log('shot', n); };
for (let i = 0; i < 240; i++) { if (await p.evaluate(() => (window as any).__game?.flow?.stage === 'login').catch(() => false)) break; await sleep(500); if (desk) await step(1).catch(() => {}); }
await p.evaluate(() => localStorage.removeItem('aram3d.summoners.aram'));
await G('F.guest()'); await step(5);
if (MODE === 'rift') { for (const [k, r] of [[0, 'mid'], [1, 'bot']] as const) { await G(`F.openTray(${k})`); await step(2); await G(`F.pickPos('${r}')`); await step(2); } }
await G('F.findMatch()');
for (let i = 0; i < 400 && (await G('F.stage')) !== 'ready'; i++) await step(10);
await G('F.accept()'); for (let i = 0; i < 400 && (await G('F.stage')) !== 'select'; i++) await step(5);
for (let i = 0; i < 40 && !(await G('!!(F.H.sel && F.H.sel.sum)')); i++) { await step(5); await sleep(250); }
await sleep(2500); await step(20); await shot('1_select');
const slot = await G('(() => { const r = F.H.sel.sum.slots[1].btn.rect, s = G.frontView ?? null; return { r, pick: F.sumPick } })()');
log.before = slot.pick; log.slotRect = slot.r;
// 画布坐标 → 页面坐标：界面层的视窗（手机按 frontView 缩放）。用 UiLayer 自己的换算：找到按钮投影后的屏幕矩形
const toScreen = async (r: any) => { const [x, y] = await G(`G.ui.uiToClient(${r.x + r.w / 2}, ${r.y + r.h / 2})`); return { x, y }; };
const clickRect = async (r: any) => { const pt = await toScreen(r); if (desk) await p.mouse.click(pt.x, pt.y); else await p.touchscreen.tap(pt.x, pt.y); await step(2); return pt; };
log.clickF = await clickRect(slot.r);
log.openAfterClick = await G('F.H.sel.sum.open');
if (log.openAfterClick !== 1) await G('F.H.sel.sum.toggle(1)'); // 点击换算不准时退回直接调用（记录在日志里）
await shot('2_picker');
if (!desk) log.scan = await p.evaluate(SCAN_JS);
const k = await G(`F.H.sel.sum.popBtns.findIndex(b => b.id === '${PICK}')`); const r2 = await G(`F.H.sel.sum.popBtns[${k}].btn.rect`);
log.openBeforePick = await G('F.H.sel.sum.open'); if (log.openBeforePick !== 1) await clickRect(slot.r); // 真实时间下电脑可能刚发来交换请求（会收起面板一次）→ 再点一下 F 打开
await clickRect(r2); log.pickedByClick = await G('F.sumPick.join()');
if (!String(log.pickedByClick).includes(PICK)) { await G(`F.H.sel.sum.choose('${PICK}')`); log.pickFallback = true; }
log.after = await G('F.sumPick'); log.stored = await p.evaluate((m) => localStorage.getItem('aram3d.summoners.' + m), MODE === 'rift' ? 'classic' : 'aram');
await shot('3_picked');
if (MODE === 'rift') await G('(() => { const id = F.H.sel.grid.find(g => g.id && g.btn.enabled)?.id; F.riftHover(id); F.riftLock(); })()'); else await G('F.lockIn()');
for (let i = 0; i < 600 && (await G('F.stage')) !== 'loading'; i++) await step(10);
let inGame = false; for (let i = 0; i < 900; i++) { if ((await G('G.state.phase')) === 'game') { inGame = true; break; } await step(2); await sleep(150); }
log.inGame = inGame;
if (inGame) {
  await step(90); await shot('4_hud');
  log.match = await G('(() => { const s = G.setup(); return { sum: s?.summoners ?? null, me: G.world.summoners?.slots(G.player).map(x => x.id) ?? [], hasLoadout: !!G.world.summoners?.hasLoadout() }; })()');
}
log.errors = errors; writeFileSync(`${OUTD}/${tag}.json`, JSON.stringify(log, null, 1)); console.log(JSON.stringify({ ...log, scan: log.scan ? { bad: log.scan.bad?.length } : undefined }).slice(0, 1500));
await close();
