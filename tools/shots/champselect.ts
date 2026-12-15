// 极地大乱斗选英雄（随机分配 / 重随 / 替补席 / 交换）：关键截图 + 全流程录屏（逐帧步进，30fps = 实时）。
// 用法：npx tsx tools/shots/champselect.ts [输出目录] [seed] [带音轨 mp4 路径]   （需 dev server 在 127.0.0.1:4230）
// 带音轨：截图模式下声音只记日志，录完用 tools/audio/mix.py 按日志离线混原版 ogg 再合进视频（tools/shots/audioMux.ts）
import { chromium } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { audioT, muxAudio } from './audioMux';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/polish/champselect';
const SEED = Number(process.argv[3] ?? 7);
const AUDIO_OUT = process.argv[4];
const SHOTS = `${OUT}/screens`, TMP = '/tmp/champselect_frames';
mkdirSync(SHOTS, { recursive: true }); rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.routeWebSocket(/.*/, () => {}); // 另一个 executor 在改代码：挡掉 Vite HMR
p.on('pageerror', e => console.log('[pageerror]', e.message));
await p.goto(`http://127.0.0.1:4230/game.html?capture=1&fog=0&autoplay&seed=${SEED}`);
await p.waitForFunction(() => (window as any).__game); await p.evaluate(() => (window as any).__game.ready);
const G = (c: string) => p.evaluate(async c => { const G = (window as any).__game; return await eval(c); }, c);
await G(`localStorage.removeItem('aram3d.rerollPoints')`); // 每次从满 2 个重随点开始
const log: string[] = [];
let f = 0; const pad = (n: number) => String(n).padStart(5, '0');
const rec = async () => { await p.screenshot({ path: `${TMP}/${pad(f++)}.jpg`, type: 'jpeg', quality: 90 }); };
const step = async (n = 1, record = true) => { for (let i = 0; i < n; i++) { await G('G.step(1/30)'); if (record) await rec(); } };
const shot = async (name: string) => { await G('G.idle()'); await step(1); await p.screenshot({ path: `${SHOTS}/${name}.png` }); log.push(`${name}: t=${(await G('G.flow.sel.t')).toFixed(1)} ${await G('G.flow.stage')}`); };
const until = async (cond: string, max = 3000) => { for (let i = 0; i < max && !(await G(cond)); i++) await step(1); return !!(await G(cond)); };
const clickAt = async (what: string, i = 0) => {
  const c = await G(`G.flow.selPos(${JSON.stringify(what)}, ${i})`); if (!c || !c.enabled) throw new Error(`控件不可用 ${what} ${i}`);
  await p.mouse.move(c.x, c.y); await step(6); await p.mouse.click(c.x, c.y); await step(1);
};
const me = () => G('G.flow.draft.seats[0].champ');
// 前面的流程不录：游客 → 寻找对局 → 接受
await G('G.flow.guest()'); await step(2, false); await G('G.flow.findMatch()');
for (let i = 0; i < 400 && (await G('G.flow.stage')) !== 'ready'; i++) await step(5, false);
await G('G.flow.accept()');
for (let i = 0; i < 600 && ((await G('G.flow.stage')) !== 'select' || !(await G('!!G.flow.H.sel'))); i++) { await step(1, false); await p.waitForTimeout(20); }
await G('G.idle()');
// 1. 随机分配
const T0 = await audioT(G);
await step(40); await shot('01_random_assigned');
// 2. 玩家掷骰子重随
const before = await me(); await clickAt('dice'); await step(8); await shot('02_reroll_dice'); await step(30);
log.push(`玩家重随：${before} → ${await me()}`);
// 3. 替补席：优先拿电脑队友重随掉的英雄，没有就拿回自己原来的
await step(30);
const bench: string[] = await G('G.flow.draft.bench[0].slice()');
let k = bench.findIndex(id => id !== before); if (k < 0) k = 0;
const b0 = await me(); await clickAt('bench', k); await step(20); await shot('03_bench_take');
log.push(`替补席：${b0} → ${await me()}（席位 ${k}，替补席 ${JSON.stringify(bench)}）`);
await step(30);
// 4. 和电脑队友交换：挑一个当前偏好上愿意换的队友（录屏脚本为了演示「接受」才这样挑）
const ti: number = await G(`(() => { const D = G.flow.draft, m = D.seats[0].champ; const c = [1,2,3,4].filter(i => D.canTrade(0, i)); const ok = c.filter(i => D.seats[i].taste[m] >= D.seats[i].taste[D.seats[i].champ] - 0.05); return (ok[0] ?? c[0]) ?? -1; })()`);
if (ti > 0) {
  const t0 = await me(); await clickAt('trade', ti); await step(10); await shot('04_trade_request');
  await until(`!G.flow.draft.pendingOf(0)`, 300); await step(10); await shot('05_trade_result');
  log.push(`玩家向队友 ${ti} 请求交换：${t0} → ${await me()}`);
} else log.push('没有可交换的队友');
// 5. 电脑向玩家发起交换：等自然发生（最多到第 20 秒），没有就用调试钩子让一个队友发起（README 里说明）
let forced = false;
if (!(await until(`(() => { const p = G.flow.draft.pendingOf(0); return !!p && p.to === 0; })() || G.flow.sel.t > 20`, 900)) || !(await G(`(() => { const p = G.flow.draft.pendingOf(0); return !!p && p.to === 0; })()`))) {
  forced = true; await G(`(() => { const D = G.flow.draft; const i = [1,2,3,4].find(i => D.canTrade(i, 0)); if (i) D.requestTrade(i, 0); })()`);
}
await step(15); await shot('06_bot_asks_trade');
if (await G(`!!G.flow.draft.pendingOf(0)`)) { const t1 = await me(); await clickAt('accept'); await step(20); await shot('07_bot_trade_accepted'); log.push(`电脑请求交换（${forced ? '调试钩子触发' : '自然发生'}），玩家接受：${t1} → ${await me()}`); }
// 6. 锁定 → 等电脑都锁定 → 最终阶段 → 加载
await step(20); await clickAt('lock'); await step(20); await shot('08_locked');
await until(`G.flow.stage === 'final'`); await step(30); await shot('09_final');
await until(`G.flow.stage === 'loading'`); await step(4); await G('G.idle()'); await step(40); await shot('10_loading');
await until(`G.state.phase === 'game'`, 6000); await G('G.idle()'); await step(45); await shot('11_game');
// 事件统计
const ev = await G(`JSON.stringify(G.flow.draft.events.map(e => ({ t: +e.t.toFixed(2), kind: e.kind, seat: e.seat, other: e.other, champ: e.champ, champ2: e.champ2 })))`);
writeFileSync(`${OUT}/draft_events_seed${SEED}.json`, ev);
const fin = await G(`JSON.stringify({ seats: G.flow.draft.seats.map(s => ({ name: s.name, team: s.team, champ: s.champ, credits: s.credits })), bench: G.flow.draft.bench, missing: [...G.flow.ui.missing] })`);
writeFileSync(`${OUT}/draft_final_seed${SEED}.json`, fin);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${TMP}/%05d.jpg`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', `${OUT}/champselect.mp4`]);
if (AUDIO_OUT) log.push('audio ' + JSON.stringify(await muxAudio(G, `${OUT}/champselect.mp4`, AUDIO_OUT, T0, f)));
await b.close();
log.push(`frames ${f}`, `final ${fin}`);
console.log(log.join('\n'));
