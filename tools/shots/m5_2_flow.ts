// M5.2 峡谷前后流程：大厅（模式切换 → 峡谷）→ 选主 / 副位置 → 寻找对局 → 确认 → 峡谷自选英雄（分路筛选 / 悬停 / 锁定 / 倒计时）→ 最终阶段 → 加载 → 对局开场。
// 每个页面截图 + 整段录屏（逐帧步进，30fps = 实时）。用法：npx tsx tools/shots/m5_2_flow.ts [输出目录] [端口=4231] [录屏=1]
import { chromium } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/M5/M5.2'; const PORT = process.argv[3] ?? '4231'; const REC = (process.argv[4] ?? '1') === '1';
const SHOTS = `${OUT}/screens`, TMP = '/tmp/m5/flow_frames';
mkdirSync(SHOTS, { recursive: true }); rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const log: string[] = [];
p.on('pageerror', e => { log.push('pageerror ' + e.message); console.log('[pageerror]', e.message); });
p.on('console', m => { if (m.type() === 'error') { log.push('console ' + m.text()); console.log('[console]', m.text().slice(0, 200)); } });
async function open(q: string) { await p.goto(`http://127.0.0.1:${PORT}/game.html?capture=1&fog=0${q}`); await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready); }
const G = (c: string) => p.evaluate(async c => { const G = (window as any).__game; return await eval(c); }, c);
let f = 0; const rec = async () => { if (REC) await p.screenshot({ path: `${TMP}/${String(f++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 88 }); };
const step = async (n = 1, record = true) => { for (let i = 0; i < n; i++) { await G('G.step(1/30)'); if (record) await rec(); } };
const shot = async (name: string) => { await G('G.idle()'); await step(1); await p.screenshot({ path: `${SHOTS}/${name}.png` }); log.push(`${name}: ${await G('G.flow?.stage + " / " + G.state.phase')}`); console.log('shot', name); };
const until = async (cond: string, max = 3000) => { for (let i = 0; i < max && !(await G(cond)); i++) await step(1); };
const clickAt = async (c: { x: number; y: number } | null, what: string, hover = 8) => { if (!c) throw new Error('找不到 ' + what); await p.mouse.move(c.x, c.y); await step(hover); await p.mouse.click(c.x, c.y); await step(1); };
const button = async (t: string) => clickAt(await G(`G.flow.button(${JSON.stringify(t)})`), t);

// 1) 大乱斗大厅里的模式切换（点峡谷图标 = 带 ?lobby 载入峡谷）
await open('&map=map12&lobby=1'); await G('G.idle()'); await step(20, false); await shot('01_lobby_aram_mode_switch');
await open('&map=map11&lobby=1'); await G('localStorage.removeItem("aram3d.positions")'); await open('&map=map11&lobby=1');
await G('G.idle()'); await step(40); await shot('02_lobby_rift');
// 2) 主位置：中路；副位置：下路
await clickAt(await G(`G.flow.posBtn('primary')`), '主位置'); await G('G.idle()'); await step(20); await shot('03_position_tray');
await clickAt(await G(`G.flow.posBtn('mid')`), '中路'); await step(15);
await clickAt(await G(`G.flow.posBtn('secondary')`), '副位置'); await step(12);
await clickAt(await G(`G.flow.posBtn('bot')`), '下路'); await G('G.idle()'); await step(25); await shot('04_positions_chosen');
await button('寻找对局'); await step(60); await shot('05_queue');
await until(`G.flow.stage === 'ready'`); await step(20); await shot('06_ready_check');
await button('接受！'); await step(10);
await until(`G.flow.stage === 'select' && !!G.flow.H.sel?.grid`); await G('G.idle()'); await step(30); await shot('07_rift_select');
// 3) 选人：按分到的位置筛选 → 悬停一名英雄 → 换一名 → 锁定
const role = await G(`G.flow.blue.find(s => !s.bot).role`); const fi = ['all', 'top', 'jungle', 'mid', 'bot', 'support'].indexOf(role);
log.push('assigned role ' + role);
await clickAt(await G(`G.flow.riftPos('filter', ${fi})`), '分路筛选'); await G('G.idle()'); await step(20);
const ids: string[] = await G(`G.flow.H.sel.grid.filter(g => g.id && g.btn.enabled).map(g => g.id)`);
await clickAt(await G(`G.flow.riftPos('champ', ${JSON.stringify(ids[0])})`), ids[0]); await G('G.idle()'); await step(40); await shot('08_rift_hover');
if (ids[1]) { await clickAt(await G(`G.flow.riftPos('champ', ${JSON.stringify(ids[1])})`), ids[1]); await G('G.idle()'); await step(40); }
await clickAt(await G(`G.flow.riftPos('lock')`), '锁定'); await G('G.idle()'); await step(30); await shot('09_rift_locked');
await until(`G.flow.stage === 'final'`); await G('G.idle()'); await step(30); await shot('10_rift_final');
await until(`G.flow.stage === 'loading'`); await step(4); await G('G.idle()'); await step(30); await shot('11_rift_loading');
await until(`G.state.phase === 'game'`, 8000); await G('G.idle()'); await step(60); await shot('12_rift_game_start');
log.push('lineup ' + await G(`JSON.stringify(G.world.champions().map(c => [c.team, c.ai.role, c.def.id, c === G.player]))`));
log.push('missing ' + await G('JSON.stringify({ game: G.missing, ui: [...G.flow.ui.missing] })'));
await b.close();
if (REC) { execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${TMP}/%05d.jpg`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', `${OUT}/rift_champ_select.mp4`]); log.push(`frames ${f}`); }
writeFileSync(`${OUT}/rift_flow_log.txt`, log.join('\n') + '\n'); console.log(log.join('\n'));
