/** 空气墙排查 ③：问题点局内截图（自己起的 vite 127.0.0.1:4299；桌面 1280×720，SwiftShader，fog=0，capture）。
 *  只用调试入口摆位置 / 施放（不改游戏代码）；标注（起点 / 我们的落点 / 原版期望）由 annotate.py 画。
 *  用法：PORT=4299 npx tsx tools/airwall/shots.ts → /workspace/share/aram3d/gaps/airwall/shots/<id>_ingame_raw.png + shots.json */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const PORT = process.env.PORT ?? '4299'; const OUT = process.env.AW_SHOTS ?? '/workspace/share/aram3d/gaps/airwall/shots'; fs.mkdirSync(OUT, { recursive: true });
const issues = JSON.parse(fs.readFileSync(process.env.AW_ISSUES ?? '/workspace/share/aram3d/gaps/airwall/data/issues.json', 'utf8'));
const jobs: any[] = []; for (const i of issues) for (const k of ['shot', 'shot2']) if (i[k]) jobs.push({ id: i.id + (k === 'shot2' ? 'b' : ''), ...i[k] });
const groups = new Map<string, any[]>(); for (const j of jobs) { const g = `${j.map}|${j.champ}`; if (!groups.has(g)) groups.set(g, []); groups.get(g)!.push(j); }
const prev = fs.existsSync(`${OUT}/shots.json`) ? JSON.parse(fs.readFileSync(`${OUT}/shots.json`, 'utf8')) : {}; const meta: any = prev;
const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const [g, js] of groups) {
  if (process.env.ONLY && !js.some(j => process.env.ONLY!.split(',').includes(j.id))) continue;
  const [map, champ] = g.split('|'); const flash = js.some(j => j.kind === 'flash');
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  await p.route('**/*', r => { const u = new URL(r.request().url()); if (u.protocol === 'data:' || u.protocol === 'blob:' || u.hostname === '127.0.0.1') return r.continue(); return r.abort(); });
  p.on('pageerror', e => console.log('[pageerror]', e.message));
  const url = `http://127.0.0.1:${PORT}/game.html?capture=1&fog=0&seed=1&map=${map}&champ=${champ}${flash ? '&sum=SummonerFlash,SummonerHeal' : ''}`;
  console.log('open', url); await p.goto(url, { timeout: 600000 });
  await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
  const G = (s: string) => p.evaluate(async s => { const G = (window as any).__game; void G; return await eval(s); }, s);
  for (let i = 0; i < 600; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await new Promise(r => setTimeout(r, 100)); }
  await G('G.idle()');
  await G(`(async () => { window.__S = await import('/src/game/sim/spells.ts'); return 1; })()`);
  const PRE = `const W = G.world, P = G.player; const put = (u, x, z) => { u.x = u.px = x; u.z = u.pz = z; u.path = []; u.dest = null; u.target = null; u.pending = null; u.dash = null; u.castLock = 0; u.windup = null; };
    const park = () => { for (const c of W.champions()) if (c !== P) put(c, c.spawn[0], c.spawn[1]); W.units = W.units.filter(u => u === P || u.kind !== 'minion'); P.hp = P.maxHp; P.invuln = true; };`;
  for (const j of js) {
    if (process.env.ONLY && !process.env.ONLY.split(',').includes(j.id)) continue;
    await G(`(() => { ${PRE} park(); put(P, ${j.x}, ${j.z}); P.level = 11; G.cam.locked = false; G.cam.dist = ${j.dist ?? 1500}; G.lookAt(${j.look[0]}, ${j.look[1]}); return 0; })()`);
    for (let k = 0; k < 3; k++) await G(`(() => { ${PRE} park(); G.step(1/30); return 0; })()`);
    const start = [j.x, j.z]; const trail: number[][] = [[j.x, j.z]]; let castR: any = null;
    if (j.kind === 'dash') castR = await G(`(() => { ${PRE} const i = ['Q','W','E','R'].indexOf('${j.slot}'); const s = P.spells[i]; s.rank = Math.max(1, s.rank); s.cd = 0; s.mcLeft = 0; P.mp = P.maxMp; P.face = Math.atan2(${j.dir[0]}, ${j.dir[1]}); return window.__S.tryCast(W, P, '${j.slot}', { x: P.x + ${j.dir[0]} * 3000, z: P.z + ${j.dir[1]} * 3000, unit: null }); })()`);
    if (j.kind === 'flash') castR = await G(`(async () => { ${PRE} const S = await import('/src/game/sim/summoners.ts'); const [x, z] = S.flashDest(W, P, P.x + ${j.dir[0]} * 400, P.z + ${j.dir[1]} * 400, 400); put(P, x, z); return 'flashDest'; })()`); // 本机 sum= 参数在这个 HEAD 下没装上闪现 → 直接调游戏的 flashDest 落位（与闪现 handler 同一个函数）
    if (j.kind === 'walk') await G(`(() => { ${PRE} W.cmdMove(P, ${j.tx}, ${j.tz}); return 0; })()`);
    for (let f = 0; f < j.frames; f++) {
      const pos = await G(`(() => { ${PRE} park(); ${j.kind === 'joy' ? `W.cmdMove(P, P.x + ${j.dir[0]} * 400, P.z + ${j.dir[1]} * 400, true);` : ''} G.step(1/30); return [P.x, P.z]; })()`);
      trail.push(pos);
    }
    await G(`(() => { ${PRE} G.lookAt(${j.look[0]}, ${j.look[1]}); G.step(0); return 0; })()`); await G('G.idle()'); await G('G.step(0)');
    const raw = `${OUT}/${j.id}_ingame_raw.png`; await p.screenshot({ path: raw });
    const end = trail[trail.length - 1];
    const proj = async (pts: number[][]) => G(`(${JSON.stringify(pts)}).map(([x, z]) => { const s = G.worldToScreen(x, z, 0); return [s.x, s.y]; })`);
    meta[j.id] = { ...j, start, end: end.map(Math.round), castR, trailWorld: trail.map(t => t.map(Math.round)), startS: (await proj([start]))[0], endS: (await proj([end]))[0], trailS: await proj(trail), marksS: await proj((j.marks ?? []).map((m: any) => [m.x, m.z])), url };
    console.log(j.id, j.kind, 'cast', castR, 'start', start.map(Math.round), 'end', end.map(Math.round));
    fs.writeFileSync(`${OUT}/shots.json`, JSON.stringify(meta, null, 1));
  }
  await p.close();
}
await b.close();
