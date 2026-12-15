// 部署第 ① 步：在本地 dev server（带 __DEBUG_HOOKS__）上跑大乱斗，记录所有 /riot/ 与 /local/ 请求，作为素材清单的「实测」部分。
// 用法：先 npx vite --config .gap_assets/vite.deploy_dev.mjs（127.0.0.1:4241），再
//   npx tsx tools/deploy/capture_requests.ts <输出目录> [场景…]   场景：front / m1…m6（缺省全跑）
// 只连 127.0.0.1：其它主机的请求一律拦截并记进 blocked。
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import cfg from '../../config/champions.json';

const PORT = Number(process.env.CAP_PORT ?? 4241);
const OUT = process.argv[2] ?? '/workspace/share/aram3d/deploy/1_assets_build/capture';
const WANT = process.argv.slice(3);
const REAL = Number(process.env.CAP_REAL ?? 120); // 每局实际跑的秒数（autoplay + speed）
mkdirSync(OUT, { recursive: true });
const CH = (cfg.champions as { id: string }[]).map(c => c.id);
const G5 = [0, 1, 2, 3, 4].map(k => CH.slice(k * 5, k * 5 + 5));
const MATCHES: Record<string, [string[], string[]]> = { m1: [G5[0], G5[1]], m2: [G5[1], G5[0]], m3: [G5[2], G5[3]], m4: [G5[3], G5[2]], m5: [G5[4], G5[0]], m6: [G5[1], G5[4]] };

async function run(name: string, body: (p: Page, G: (s: string) => Promise<any>) => Promise<void>) {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  const req = new Map<string, number>(); const blocked: string[] = []; const errors: string[] = [];
  await p.route('**/*', r => { const u = new URL(r.request().url()); if (u.hostname !== '127.0.0.1' && u.protocol !== 'data:' && u.protocol !== 'blob:') { blocked.push(r.request().url()); return r.abort(); } return r.continue(); });
  await p.routeWebSocket(/.*/, () => {});
  p.on('response', r => { const u = new URL(r.url()); if (u.hostname === '127.0.0.1') req.set(decodeURIComponent(u.pathname), r.status()); });
  p.on('requestfailed', r => { const u = new URL(r.url()); if (u.hostname === '127.0.0.1') req.set(decodeURIComponent(u.pathname), -1); });
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const G = (s: string) => p.evaluate(async s => { const G = (window as any).__game; void G; return await eval(s); }, s);
  const t0 = Date.now();
  try { await body(p, G); } catch (e) { errors.push('script: ' + String(e)); }
  // 已发起但还没结束的请求等一下
  await p.waitForTimeout(3000);
  const list = [...req.entries()].sort();
  writeFileSync(`${OUT}/${name}.json`, JSON.stringify({ scenario: name, seconds: Math.round((Date.now() - t0) / 1000), requests: list.map(([u, s]) => ({ u, s })), blocked, errors }, null, 1));
  console.log(name, 'requests', list.length, 'non200', list.filter(([, s]) => s !== 200 && s !== 304).length, 'blocked', blocked.length, 'errors', errors.length, Math.round((Date.now() - t0) / 1000) + 's');
  await b.close();
}
const wait = async (G: (s: string) => Promise<any>, cond: string, sec = 120) => { for (let i = 0; i < sec * 4; i++) { if (await G(cond).catch(() => false)) return true; await new Promise(r => setTimeout(r, 250)); } throw new Error('超时 ' + cond); };

async function front() {
  await run('front', async (p, G) => {
    await p.goto(`http://127.0.0.1:${PORT}/game.html`); await p.waitForFunction(() => (window as any).__game); await G('G.ready');
    await wait(G, 'G.flow && G.flow.stage === "login"'); await p.waitForTimeout(3000);
    await G('G.flow.guest()'); await p.waitForTimeout(3000);
    await G('G.flow.debugEnsureWallet()');
    await G('G.flow.openStore()'); await p.waitForTimeout(4000);
    await G('G.flow.showLobby()'); await G('G.flow.openCollection()'); await p.waitForTimeout(4000);
    for (const c of CH) { await G(`G.flow.debugOpenCollection(${JSON.stringify(c)})`).catch(() => {}); await p.waitForTimeout(400); }
    await G('G.flow.showLobby()'); await p.waitForTimeout(1000);
    await G('G.flow.findMatch()'); await wait(G, 'G.flow.stage === "ready"', 60); await G('G.flow.accept()');
    await wait(G, 'G.flow.stage === "select"', 60); await p.waitForTimeout(5000); await G('G.flow.lockIn()');
    await wait(G, 'G.state.phase === "game"', 300); await p.waitForTimeout(20000);
    await G('G.shop(true)'); await p.waitForTimeout(5000); await G('G.shop(false)'); await G('G.scoreboard(true)'); await p.waitForTimeout(2000); await G('G.scoreboard(false)');
    for (let i = 0; i < 4; i++) await G(`G.destroy('turret', 200, 0)`);
    await G(`G.destroy('inhibitor', 200, 0)`); await G(`G.destroy('nexus', 200, 0)`);
    await p.waitForTimeout(25000); await G('G.backToLobby()').catch(() => {}); await p.waitForTimeout(5000);
  });
}
async function match(name: string, blue: string[], red: string[]) {
  await run(name, async (p, G) => {
    await p.goto(`http://127.0.0.1:${PORT}/game.html?champ=${blue[0]}&blue=${blue.join(',')}&red=${red.join(',')}&autoplay&speed=8&seed=1`);
    await p.waitForFunction(() => (window as any).__game); await G('G.ready');
    const end = Date.now() + REAL * 1000;
    while (Date.now() < end && !(await G('G.world && G.world.winner'))) await p.waitForTimeout(2000);
    await G('G.shop(true)'); await p.waitForTimeout(4000); await G('G.shop(false)');
    if (!(await G('G.world.winner'))) { for (let i = 0; i < 4; i++) await G(`G.destroy('turret', 100, 0)`); await G(`G.destroy('inhibitor', 100, 0)`); await G(`G.destroy('nexus', 100, 0)`); }
    await p.waitForTimeout(25000);
  });
}
for (const s of WANT.length ? WANT : ['front', ...Object.keys(MATCHES)]) { if (s === 'front') await front(); else await match(s, ...MATCHES[s]); }
