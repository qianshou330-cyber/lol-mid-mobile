// T-33：大乱斗结束演出 + 结算页像素对比（BASE 端口 = 改前，FLOW 端口 = 改后）。逐帧步进（&capture），同 seed、同随机数，手机 852×393 与电脑 1280×720 各一组。
// 用法：BASE=4268 FLOW=4269 OUT=<目录> [MS3TC=1（手机组不加 s3tc=0；加了以后 CPU 解码贴图异步到位，同一版本连拍两次也差约 1100 像素）] npx tsx tools/shots/aram_outro_pixdiff.ts → <OUT>/outro/{base,after}_{m,d}_{t10,t25,t40,end}.png + 控制台 JSON（每张 diff_px）
import { chromium, devices } from 'playwright-core';
import { mkdirSync } from 'node:fs'; import { execFileSync } from 'node:child_process';
const BASE = process.env.BASE ?? '4268', FLOW = process.env.FLOW ?? '4269', OUT = process.env.OUT!; const D = `${OUT}/outro`; mkdirSync(D, { recursive: true });
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const { defaultBrowserType: _d, viewport: _v, screen: _s, ...dd } = devices['iPhone 15'] as any;
const names: string[] = [];
for (const [tag, port] of [['base', BASE], ['after', FLOW]] as const) for (const mob of [true, false]) {
  const ctx = await b.newContext({ ...(mob ? dd : {}), viewport: mob ? { width: 852, height: 393 } : { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await ctx.addInitScript('globalThis.__name = (f) => f; { let s = 12345; Math.random = () => ((s = (s * 16807) % 2147483647) / 2147483647); } { let t = 0; performance.now = () => (t += 16); Date.now = () => 1700000000000 + performance.now(); }');
  const p = await ctx.newPage(); await p.route('**/*', r => { const u = new URL(r.request().url()); return u.hostname === '127.0.0.1' || u.protocol !== 'http:' ? r.continue() : r.abort(); });
  await p.goto(`http://127.0.0.1:${port}/game.html?map=map12&champ=Garen&blue=Garen,Ashe,Annie,Ezreal,Malphite&red=Darius,Ahri,Lux,Jinx,Yasuo&seed=1&sum=default&capture${mob ? '&touch=1' + (process.env.MS3TC === '1' ? '' : '&s3tc=0') : ''}`, { timeout: 300000 });
  await p.waitForFunction(() => (window as any).__game?.state?.phase === 'game', null, { timeout: 600000, polling: 500 });
  await p.evaluate(() => { const G = (window as any).__game; for (let i = 0; i < 30; i++) G.step(1 / 30); G.destroy('nexus', 200); });
  for (const [n, T] of [['t10', 1.0], ['t25', 2.5], ['t40', 4.0], ['end', 99]] as const) {
    await p.evaluate((T) => { const G = (window as any).__game; let k = 0; while (k++ < 600 && (T === 99 ? G.state.phase !== 'end' : (G.outro?.t ?? 0) < T)) G.step(1 / 30); if (T === 99) for (let i = 0; i < 30; i++) G.step(1 / 30); }, T);
    const f = `${tag}_${mob ? 'm' : 'd'}_${n}.png`; await p.screenshot({ path: `${D}/${f}` }); if (tag === 'base') names.push(f.slice(5));
  }
  await ctx.close();
}
await b.close();
console.log(execFileSync('python3', ['-c', `import json\nfrom PIL import Image, ImageChops\nr={}\nfor n in ${JSON.stringify(names)}:\n  a=Image.open('${D}/base_'+n).convert('RGB'); c=Image.open('${D}/after_'+n).convert('RGB'); d=ImageChops.difference(a,c).convert('L').point(lambda v: 255 if v else 0); r[n]=sum(1 for v in d.get_flattened_data() if v)\nprint(json.dumps(r)); print('大乱斗结束演出 / 结算页 像素差异合计 =', sum(r.values()))`]).toString());
