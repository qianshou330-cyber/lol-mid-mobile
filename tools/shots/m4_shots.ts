// M4 交付截图：20 名新英雄各一张"放技能"截图。无头 Chrome（SwiftShader）打开 /game.html?champ=X&blue=…&red=…&autoplay，
// 快进到中期后逐帧推进，等玩家英雄在敌方英雄附近放出技能，再推进几帧（特效展开）截图。
// 用法: vite 起在 127.0.0.1:4231（另开） && npx tsx tools/shots/m4_shots.ts [输出目录] [英雄,英雄…] [端口]
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, writeFileSync, existsSync, readFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/M4';
const NEW = ['Garen', 'Yasuo', 'Lux', 'Jinx', 'MasterYi', 'Teemo', 'XinZhao', 'Ahri', 'Thresh', 'Vayne', 'LeeSin', 'Zed', 'Katarina', 'Braum', 'Morgana', 'Caitlyn', 'Sejuani', 'Amumu', 'Soraka', 'Lucian'];
// 优先截的技能（特效更直观的那个）；等 60 秒逻辑时间还没放出来就接受任意技能
const PREF: Record<string, string> = { Garen: 'E', Yasuo: 'Q', Lux: 'QR', Jinx: 'WR', MasterYi: 'Q', Teemo: 'Q', XinZhao: 'RW', Ahri: 'QE', Thresh: 'QE', Vayne: 'E', LeeSin: 'EQ', Zed: 'EQ', Katarina: 'R', Braum: 'Q', Morgana: 'Q', Caitlyn: 'Q', Sejuani: 'RW', Amumu: 'RQ', Soraka: 'E', Lucian: 'QR' };
// 施放后再推进几帧截图（快弹道要早截，慢弹道/延迟范围要晚截）
const DELAY: Record<string, number> = { Yasuo: 2, Lucian: 3, Garen: 6, Lux: 9, Thresh: 10, Morgana: 10, Soraka: 6, Caitlyn: 5, Ahri: 8, Jinx: 8, Teemo: 6, XinZhao: 3, Katarina: 8 };
const ONLY = process.argv[3] ? process.argv[3].split(',') : NEW; const PORT = process.argv[4] ?? '4231';
const W = 1600, H = 900; mkdirSync(join(OUT, 'shots', 'cand'), { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const infoPath = join(OUT, 'shots', 'shots_info.json');
const info: Record<string, unknown> = existsSync(infoPath) ? JSON.parse(readFileSync(infoPath, 'utf8')) : {};
const G = (p: Page, code: string) => p.evaluate(async c => { const G = (window as any).__game; return await eval(c); }, code);

// 同事改源码时 vite 会整页刷新，截到一半的英雄重试（最多 3 次）
async function one(hero: string) {
  const i = NEW.indexOf(hero); const ring = (k: number) => NEW[(i + k) % NEW.length];
  const blue = [hero, ring(1), ring(2), ring(3), ring(4)], red = [ring(5), ring(6), ring(7), ring(8), ring(9)];
  const log: string[] = [];
  const p = await browser.newPage({ viewport: { width: W, height: H } });
  p.on('pageerror', e => log.push('pageerror ' + e.message));
  p.on('console', m => { if (m.type() === 'error') log.push('console ' + m.text().slice(0, 300)); });
  await p.goto(`http://127.0.0.1:${PORT}/game.html?capture=1&autoplay&champ=${hero}&blue=${blue.join(',')}&red=${red.join(',')}`);
  await p.waitForFunction(() => (window as any).__game?.player, null, { timeout: 180000 }); await p.evaluate(() => (window as any).__game.ready);
  await G(p, 'G.idle()');
  await G(p, 'G.ff(240)'); // 中期：R 已学、AI 已上线交战
  let got: unknown = null; let warm = 0;
  // 平时只推进逻辑（不渲染，快）；玩家活着、敌方英雄在 1100 内、想截的技能已就绪时才逐帧渲染等它放出
  for (let f = 0; f < 2400 && !got; f++) {
    const want = f < 700 ? PREF[hero] ?? 'QWER' : 'QWER';
    const hot = await G(p, `((want) => { const P = G.player, w = G.world; if (!P.alive) return false;
      const near = w.champions().some(c => c.alive && c.team !== P.team && Math.hypot(c.x - P.x, c.z - P.z) < 1100);
      return near && P.spells.some((s, k) => want.includes('QWER'[k]) && s.rank > 0 && s.cd <= 0); })('${want}')`);
    if (!hot) { await G(p, 'G.ff(0.25)'); warm = 0; continue; }
    warm++; // 只推进逻辑时特效不老化：先渲染 ≥0.8 秒把快进期间留下的特效放完，再接受这次施放
    got = await G(p, `((want) => { const P = G.player, w = G.world; const before = P.spells.map(s => s.cd); G.step(1/30);
      const near = w.champions().filter(c => c.alive && c.team !== P.team && Math.hypot(c.x - P.x, c.z - P.z) < 1000).length;
      const i = P.spells.findIndex((s, k) => s.cd > before[k] + 0.2); if (i < 0 || near === 0 || !want.includes('QWER'[i]) || ${warm} < 24) return null; return { slot: 'QWER'[i], near, t: +w.time.toFixed(1), lock: +P.castLock.toFixed(2) }; })('${want}')`);
  }
  await G(p, 'G.cam.locked = true; G.cam.dist = 1650'); // 拉近一点，特效看得清
  // 施法前摇结束后在 4 个时间点各截一张，留粒子数最多的那张（候选都留在 shots/cand/ 方便人工换）
  const pre = Math.ceil(Math.min((got as any)?.lock ?? 0, 0.5) * 30); const base = DELAY[hero] ?? 7;
  const name = `${String(i + 1).padStart(2, '0')}_${hero}.png`; const cands: { f: string; particles: number; at: number }[] = [];
  let k = 0;
  for (const at of [pre + Math.max(2, base - 4), pre + base, pre + base + 6, pre + base + 14]) {
    for (; k < at; k++) await G(p, 'G.step(1/30)');
    await G(p, 'G.idle()'); await G(p, 'G.step(0.001)');
    const f = join(OUT, 'shots', 'cand', `${hero}_${at}.png`); await p.screenshot({ path: f });
    cands.push({ f, particles: (await G(p, 'G.info()') as any).particles, at });
  }
  const best = cands.reduce((a, b) => (b.particles > a.particles ? b : a));
  copyFileSync(best.f, join(OUT, 'shots', name));
  info[hero] = { file: name, cast: got, blue, red, particles: best.particles, frameAfterCast: best.at, vfxMissing: await G(p, 'G.vfxMissing()'), missing: await G(p, 'G.missing'), log };
  console.log(hero, JSON.stringify(info[hero]));
  writeFileSync(infoPath, JSON.stringify(info, null, 1));
  await p.close();
}
for (const hero of ONLY) {
  for (let tries = 1; tries <= 3; tries++) {
    try { await one(hero); break; } catch (e) { console.log(hero, 'retry', tries, String(e).slice(0, 120)); for (const pg of browser.contexts().flatMap(c => c.pages())) await pg.close().catch(() => {}); }
  }
}
await browser.close();
