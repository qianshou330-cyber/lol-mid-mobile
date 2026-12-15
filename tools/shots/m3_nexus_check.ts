// 核对水晶废墟坑里的碎块：逐段看原版 Death 动作（关掉特效和字样），并用 UV 渐变材质找出碎块用的是贴图哪一块。
// 用法：npx tsx tools/shots/m3_nexus_check.ts [输出目录]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/M3/nexus_death/核对_废墟碎块';
mkdirSync(`${OUT}/raw`, { recursive: true });
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const T = [0, 2.25, 3.5, 4.1, 4.25, 4.5, 5.0, 6.0, 7.0, 8.03];
for (const [team, tag] of [[200, 'red'], [100, 'blue']] as const) {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); await p.routeWebSocket(/.*/, () => {});
  p.on('pageerror', e => console.log('[pageerror]', e.message));
  await p.goto('http://127.0.0.1:4230/game.html?capture=1&champ=Ezreal&autoplay&fog=0'); await p.waitForFunction(() => (window as any).__game); await p.evaluate(() => (window as any).__game.ready);
  const G = (c: string) => p.evaluate(async c => { const G = (window as any).__game; return await eval(c); }, c);
  await G('G.ff(3)'); await G('G.idle()');
  await G(`G.destroy('nexus', ${team})`); for (let i = 0; i < 30 * 7.5; i++) await G('G.step(1/30)');
  await G(`G.peek(); G.sfxClear(); G.lookNexus(${team})`);
  for (const t of T) { await G(`(() => { const v = G.view('nexus', ${team}); v.paused = true; v.time = ${t}; v.update(0); })()`); await G('G.step(1/30)'); await p.screenshot({ path: `${OUT}/raw/${tag}_t${t.toFixed(2).padStart(5, '0')}.png` }); }
  console.log(tag, '子网格显隐', await G(`JSON.stringify(G.view('nexus', ${team}).submeshNames().map((n, i) => n + '=' + G.view('nexus', ${team}).subMats[i].visible))`));
  await G(`(() => { const T = G.THREE; const n = 256; const d = new Uint8Array(n * n * 4); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const o = (y * n + x) * 4; d[o] = x; d[o + 1] = y; d[o + 3] = 255; } const t = new T.DataTexture(d, n, n); t.needsUpdate = true; const v = G.view('nexus', ${team}); v.subMats[v.submeshNames().indexOf('Khai_destroyed')] = new T.MeshBasicMaterial({ map: t }); })()`);
  await G('G.step(1/30)'); await p.screenshot({ path: `${OUT}/raw/${tag}_uv.png` });
  await p.close();
}
await b.close();
