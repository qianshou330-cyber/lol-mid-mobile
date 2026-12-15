// M3 前后流程：每个页面截图 + 整个流程录屏（逐帧步进，30fps = 实时）。
// 用法：npx tsx tools/shots/m3_flow.ts [输出目录]   （需 dev server 在 127.0.0.1:4230）
// 流程：登录（游客）→ 大厅 → 寻找对局 → 确认 → 选英雄（大乱斗随机分配，重随一次）→ 锁定 → 最终阶段 → 加载 → 对局 → 拆红方水晶 → 演出 → 结算 → 继续 → 大厅
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/M3';
const SHOTS = `${OUT}/screens`, TMP = '/tmp/m3_flow_frames';
mkdirSync(SHOTS, { recursive: true }); rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
async function open(q: string) {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  await p.routeWebSocket(/.*/, () => {}); // 同事在改代码：挡掉 Vite HMR，免得录到一半整页重载
  p.on('pageerror', e => console.log('[pageerror]', e.message));
  await p.goto(`http://127.0.0.1:4230/game.html?capture=1&fog=0${q}`); await p.waitForFunction(() => (window as any).__game); await p.evaluate(() => (window as any).__game.ready);
  const G = (c: string) => p.evaluate(async c => { const G = (window as any).__game; return await eval(c); }, c);
  return { p, G };
}
const pad = (n: number) => String(n).padStart(5, '0');
const log: string[] = [];

// ---------- 主流程（录屏） ----------
{
  const { p, G } = await open('&autoplay');
  let f = 0; const rec = async () => { await p.screenshot({ path: `${TMP}/${pad(f++)}.jpg`, type: 'jpeg', quality: 90 }); };
  const step = async (n = 1, record = true) => { for (let i = 0; i < n; i++) { await G('G.step(1/30)'); if (record) await rec(); } };
  const shot = async (name: string) => { await G('G.idle()'); await step(1); await p.screenshot({ path: `${SHOTS}/${name}.png` }); log.push(`${name}: ${await G('G.flow?.stage + " / " + G.state.phase')}`); };
  const until = async (cond: string, max = 3000, wait = 0) => { for (let i = 0; i < max && !(await G(cond)); i++) { await step(1); if (wait) await p.waitForTimeout(wait); } };
  const click = async (t: string) => {
    const c = await G(`G.flow.button(${JSON.stringify(t)})`); if (!c) throw new Error('找不到按钮 ' + t);
    await p.mouse.move(c.x, c.y); await step(8); await p.mouse.click(c.x, c.y); await step(1);
  };
  await G('G.idle()'); await step(45); await shot('01_login');
  await click('游客'); await G('G.idle()'); await step(45); await shot('02_lobby');
  await click('寻找对局'); await step(75); await shot('03_queue');
  await until(`G.flow.stage === 'ready'`); await step(30); await shot('04_ready_check');
  await click('接受！'); await step(10); await shot('05_ready_accepted');
  await until(`G.flow.stage === 'select' && !!G.flow.H.sel`, 3000, 30); await G('G.idle()'); await step(30); await shot('06_select');
  // 大乱斗随机分配：点原版骰子重随一次（替补席 / 交换的完整演示见 tools/shots/champselect.ts）
  const e = await G(`G.flow.selPos('dice')`); await p.mouse.move(e.x, e.y); await step(10); await p.mouse.click(e.x, e.y); await G('G.idle()'); await step(60); await shot('07_select_reroll');
  await click('锁定'); await step(60); await shot('08_select_locked');
  await until(`G.flow.stage === 'final'`); await step(45); await shot('09_select_final');
  await until(`G.flow.stage === 'loading'`); await step(4); await G('G.idle()'); await step(30); await shot('10_loading');
  await until(`G.state.phase === 'game'`, 6000, 20); await G('G.idle()'); await step(90); await shot('11_game');
  // 对局本身是 M2 的内容：录屏里快进 75 秒（画面会跳一下），再拆红方水晶看演出
  await G('G.ff(75)'); await step(120); await shot('12_game_75s');
  await G(`G.destroy('nexus', 200)`); await step(13); await p.screenshot({ path: `${SHOTS}/13_outro_cut.png` });
  await step(35); await p.screenshot({ path: `${SHOTS}/14_outro_burst.png` }); await step(90); await p.screenshot({ path: `${SHOTS}/15_outro_victory.png` });
  await until(`G.state.phase === 'end'`); await G('G.idle()'); await step(45); await shot('16_postgame');
  await click('继续'); await G('G.idle()'); await step(60); await shot('17_back_to_lobby');
  log.push('info ' + await G('JSON.stringify(G.info())'), 'missing ' + await G('JSON.stringify({ game: G.missing, ui: [...G.flow.ui.missing], vfx: G.vfxMissing(), sfx: G.sfxMissing() })'));
  await p.close();
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${TMP}/%05d.jpg`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', `${OUT}/m3_flow.mp4`]);
  log.push(`frames ${f}`);
}
// ---------- 补充截图：确认超时回大厅 ----------
{
  const { p, G } = await open('');
  const step = async (n = 1) => { for (let i = 0; i < n; i++) await G('G.step(1/30)'); };
  await step(2); await G('G.flow.guest()'); await G('G.flow.findMatch()');
  for (let i = 0; i < 400 && (await G('G.flow.stage')) !== 'ready'; i++) await step(5);
  // 不点接受：12 秒后自动回大厅
  for (let i = 0; i < 400 && (await G('G.flow.stage')) === 'ready'; i++) await step(5);
  await G('G.idle()'); await step(2); await p.screenshot({ path: `${SHOTS}/18_ready_timeout_lobby.png` });
  await p.close();
}
await b.close();
console.log(log.join('\n'));
