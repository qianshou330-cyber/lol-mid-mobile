// 英雄批量截图（heroes20）：无头 Chrome（SwiftShader）打开本地 dev server，用查看器调试钩子切换英雄/皮肤/动作。
// 用法: npx vite --host 127.0.0.1 --port 4231 --strictPort（另开）&& npx tsx tools/shots/heroes_shots.ts [输出目录] [英雄ID...]
//   环境变量 PORT（默认 4231）、ONLY=heroes|keyframes|overview。每个英雄：默认/红方全屏截图 + 7 动作 × 3 时间点关键帧拼图；最后一张总览拼图。
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/heroes20';
const ROOT = join(import.meta.dirname, '../..');
const ROSTER = JSON.parse(readFileSync(join(ROOT, 'config/champions.json'), 'utf8')).champions as { id: string; red: number }[];
const pick = process.argv.slice(3);
const LIST = ROSTER.map((c, i) => ({ ...c, i })).filter(c => pick.length ? pick.includes(c.id) : true);
const PORT = process.env.PORT ?? '4231';
const FONT = join(ROOT, 'assets_riot/public/riot/fonts/notosanscjk-regular.ttf');
const CLIPS = ['idle', 'run', 'attack', 'Q', 'W', 'E', 'R'];
const CLIP_ZH: Record<string, string> = { idle: '待机', run: '跑步', attack: '普攻', Q: 'Q', W: 'W', E: 'E', R: 'R' };
const PHASES = [0.15, 0.45, 0.75];
const ONLY = process.env.ONLY; const want = (k: string) => !ONLY || ONLY === k;
for (const d of ['01_heroes', '02_keyframes/raw']) mkdirSync(join(OUT, d), { recursive: true });

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const log: string[] = [];
page.on('pageerror', e => { log.push('pageerror ' + e.message); console.log('[pageerror]', e.message); });
page.on('console', m => { if (m.type() === 'error' && !m.text().includes('404')) log.push('console ' + m.text()); });
await page.goto(`http://127.0.0.1:${PORT}/?capture=1`);
await page.waitForFunction(() => (window as any).__viewer, null, { timeout: 120000 });
await page.evaluate(() => (window as any).__viewer.ready);
const run = (code: string) => page.evaluate(async (c) => { const V = (window as any).__viewer; const r = await eval(c); await V.idle(); V.step(0); return r; }, code);
const shot = (p: string, clip?: { x: number; y: number; width: number; height: number }) => page.screenshot({ path: join(OUT, p), clip });
const name = (c: { id: string; i: number }) => `${String(c.i + 1).padStart(2, '0')}_${c.id.toLowerCase()}`;
const infoPath = join(OUT, 'shots_info.json');
const info: any = existsSync(infoPath) ? JSON.parse(readFileSync(infoPath, 'utf8')) : { heroes: {}, log: [] };

if (want('heroes')) for (const c of LIST) for (const red of [false, true]) {
  await run(`V.hero(${c.i}, ${red}).then(() => V.play('idle', 0.6))`);
  await shot(`01_heroes/${name(c)}_${red ? 'red' : 'default'}.png`);
  info.heroes[`${c.id}_${red ? 'red' : 'default'}`] = await page.evaluate(() => (window as any).__viewer.info());
  console.log('hero', c.id, red ? 'red' : 'default');
}
const CROP = { x: 380, y: 70, width: 840, height: 700 };
if (want('keyframes')) for (const c of LIST) for (const red of [false, true]) {
  await run(`V.hero(${c.i}, ${red})`);
  const cells: string[] = []; const labels: string[] = [];
  const have: string[] = await page.evaluate(() => (window as any).__viewer.info().views[0].clips);
  for (const clip of CLIPS) {
    if (!have.includes(clip)) { for (const ph of PHASES) { cells.push(''); labels.push(`${CLIP_ZH[clip]} 原版无此动作`); } continue; }
    const dur: number = await run(`(V.play('${clip}', 0), V.pause(true), V.info().views[0].duration)`);
    for (const ph of PHASES) {
      await run(`V.setTime(${+(dur * ph).toFixed(3)})`);
      const f = `02_keyframes/raw/${name(c)}_${red ? 'red' : 'default'}_${clip}_${Math.round(ph * 100)}.png`;
      await shot(f, CROP); cells.push(join(OUT, f)); labels.push(`${CLIP_ZH[clip]} ${Math.round(ph * 100)}%`);
    }
  }
  await run(`V.pause(false)`);
  const W = 280, H = 233;
  const inputs = cells.flatMap(f => f ? ['-i', f] : ['-f', 'lavfi', '-i', `color=c=0x101418:s=${CROP.width}x${CROP.height}:d=1`]);
  const filters = cells.map((_, k) => `[${k}:v]scale=${W}:${H},drawtext=fontfile=${FONT}:text='${labels[k]}':x=8:y=6:fontsize=18:fontcolor=0xC8AA6E:expansion=none[c${k}]`);
  const layout = cells.map((_, k) => `${Math.floor(k / 3) * W}_${(k % 3) * H}`).join('|');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', `${filters.join(';')};${cells.map((_, k) => `[c${k}]`).join('')}xstack=inputs=${cells.length}:layout=${layout}`, '-frames:v', '1', join(OUT, `02_keyframes/${name(c)}_${red ? 'red' : 'default'}_keyframes.png`)]);
  console.log('keyframes', c.id, red ? 'red' : 'default');
}
// 总览：5 列 × 4 行，每格左默认、右红方（从 01_heroes 裁中间人物区域）
if (want('overview')) {
  const cells = LIST.flatMap(c => ['default', 'red'].map(s => join(OUT, `01_heroes/${name(c)}_${s}.png`)));
  const CW = 230, CH = 300; const inputs = cells.flatMap(f => ['-i', f]);
  const filters = cells.map((_, k) => { const c = LIST[Math.floor(k / 2)]; const s = k % 2 ? `红 skin${c.red}` : '默认';
    return `[${k}:v]crop=600:780:500:60,scale=${CW}:${CH},drawtext=fontfile=${FONT}:text='${c.id} ${s}':x=6:y=6:fontsize=17:fontcolor=0xC8AA6E:expansion=none[c${k}]`; });
  const layout = cells.map((_, k) => `${(k % 10) * CW}_${Math.floor(k / 10) * CH}`).join('|');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', `${filters.join(';')};${cells.map((_, k) => `[c${k}]`).join('')}xstack=inputs=${cells.length}:layout=${layout}`, '-frames:v', '1', join(OUT, '00_overview_20.png')]);
  console.log('overview');
}
info.log = [...(info.log ?? []), ...log];
writeFileSync(infoPath, JSON.stringify(info, null, 1));
await browser.close();
console.log('done', log.length ? log : 'no errors');
