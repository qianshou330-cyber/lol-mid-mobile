// gameplay1 nexus_v2（德邦 12-07 插队）：峡谷水晶爆炸演出逐帧录制。按 1/30 s 步进（G.step），每 STEPS 步截一帧，确定性、不受 SwiftShader 实时帧率影响。
// 用法：PORT=4269 MODE=mobile|pc TAG=before|after [WIN=1|0] [MAP=map11|map12] [SEC=10] [FPS=15] npx tsx tools/shots/gap_gameplay1_nexus_v2.ts
//  → $OUT/<TAG>_<MODE>_<MAP>_<win|lose>/00000.jpg… + info.json（每帧 outro.t、phase、endBanner 状态）
// 胜：把敌方水晶 hp 置 0 + W.kill（同 a5b，真实结束事件）；败：把己方水晶打掉。调试入口只改血量，不改游戏代码。
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { session, sleep } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4269', MODE = process.env.MODE ?? 'mobile', TAG = process.env.TAG ?? 'after', MAP = process.env.MAP ?? 'map11';
const WIN = (process.env.WIN ?? '1') !== '0', SEC = Number(process.env.SEC ?? 10), FPS = Number(process.env.FPS ?? 15), STEPS = Math.round(30 / FPS);
const ROOT = process.env.OUT ?? '/workspace/share/aram3d/gaps/gameplay1/nexus_v2/frames';
const DIR = `${ROOT}/${TAG}_${MODE}_${MAP}_${WIN ? 'win' : 'lose'}`; rmSync(DIR, { recursive: true, force: true }); mkdirSync(DIR, { recursive: true });
const q = `map=${MAP}&champ=Garen&blue=Garen,Ashe,Annie,Ezreal,Malphite&red=Darius,Ahri,Lux,Jinx,Yasuo&seed=1&sum=default`;
let p: any, G: (c: string) => Promise<any>, close: () => Promise<void>;
if (MODE === 'mobile') {
  const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&${q}`); p = S.p; G = S.G; close = async () => { await S.e.b.close(); };
} else {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await ctx.addInitScript('globalThis.__name = (f) => f; { let s = 12345; Math.random = () => ((s = (s * 16807) % 2147483647) / 2147483647); }');
  p = await ctx.newPage();
  await p.route('**/*', (r: any) => { const u = new URL(r.request().url()); return u.protocol === 'data:' || u.protocol === 'blob:' || u.hostname === '127.0.0.1' ? r.continue() : r.abort(); });
  await p.goto(`http://127.0.0.1:${PORT}/game.html?${q}`, { timeout: 600000 }); await p.waitForFunction('!!window.__game', null, { timeout: 600000 });
  G = (c: string) => p.evaluate(`(async () => { const G = window.__game; return ${c}; })()`); close = async () => { await b.close(); };
}
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
// 停掉页面自己的 requestAnimationFrame 循环（只录屏用）：之后只有 G.step 推进，outro.t 每帧严格 +1/30
await G(`(() => { if (!window.__rafHeld) { const raf = window.requestAnimationFrame.bind(window); window.__rafHeld = true; window.requestAnimationFrame = cb => raf(t => { if (window.__rafHold) window.__rafPending = cb; else cb(t); }); } window.__rafHold = true; return 1; })()`);
await sleep(300);
for (let i = 0; i < 60; i++) await G('(G.step(1/30), 0)');
if (process.env.FOG === '0') await G('G.fog(false)'); // 只给诊断用：关迷雾
await G('G.ui.idle?.()'); await sleep(500);
const info: any[] = []; let n = 0;
const shot = async () => { const s = await G('({ ot: G.outro?.t ?? null, ph: G.state.phase, eb: G.endBanner?.state ?? null })'); info.push({ n, ...s }); await p.screenshot({ path: `${DIR}/${String(n++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 88, scale: 'css' }); };
// 先在水晶旁站 0.5 s（镜头已在水晶上：演出开头本来就会切镜头，这里让改前改后都从同一机位开始）
const kill = await G(`(() => { const W = G.world, P = G.player; const nx = W.units.find(u => u.kind === 'nexus' && (${WIN} ? u.team !== P.team : u.team === P.team)); if (!nx) return 'no nexus'; G.cam.locked = false; G.lookAt?.(nx.x, nx.z); return { x: nx.x, z: nx.z }; })()`);
for (let i = 0; i < 15; i++) await G('(G.step(1/30), 0)');
await G('G.ui.idle?.()'); await sleep(800);
for (let i = 0; i < Math.round(0.5 * FPS); i++) { await G(`(${'G.step(1/30), '.repeat(STEPS)}0)`); await shot(); }
const endInfo = await G(`(() => { const W = G.world, P = G.player; const nx = W.units.find(u => u.kind === 'nexus' && (${WIN} ? u.team !== P.team : u.team === P.team)); const killer = W.units.find(u => u.kind === 'champion' && u.team !== nx.team); nx.hp = 0; W.kill(nx, killer); return { winner: W.winner ?? null }; })()`).catch((x: any) => String(x));
for (let i = 0; i < Math.round(SEC * FPS); i++) { await G(`(${'G.step(1/30), '.repeat(STEPS)}0)`); if (i % 10 === 0) { await G('G.ui.idle?.()'); await sleep(150); } await shot(); }
writeFileSync(`${DIR}/info.json`, JSON.stringify({ PORT, MODE, MAP, WIN, FPS, killFrame: Math.round(0.5 * FPS), kill, endInfo, frames: info }, null, 0));
console.log(DIR, n, JSON.stringify(endInfo));
await close(); process.exit(0);
