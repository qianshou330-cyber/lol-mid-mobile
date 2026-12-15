// M0 交付截图：无头 Chrome（SwiftShader WebGL）打开本地 dev server（127.0.0.1:4230），通过调试钩子切换并截图。
// 用法: npm run dev（另开） && npx tsx tools/shots/m0_shots.ts [输出目录]
import { chromium, type Page } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/M0';
const FONT = join(import.meta.dirname, '../../assets_riot/public/riot/fonts/notosanscjk-regular.ttf');
const CHAMPS = ['annie', 'ashe', 'ezreal', 'darius', 'malphite'];
const CLIPS = ['idle', 'run', 'attack', 'Q', 'W', 'E', 'R'];
const CLIP_ZH: Record<string, string> = { idle: '待机', run: '跑步', attack: '普攻', Q: 'Q', W: 'W', E: 'E', R: 'R' };
const PHASES = [0.15, 0.45, 0.75];
for (const d of ['01_heroes', '02_keyframes/raw', '03_units']) mkdirSync(join(OUT, d), { recursive: true });

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const log: string[] = [];
page.on('pageerror', e => { log.push('pageerror ' + e.message); console.log('[pageerror]', e.message); });
page.on('console', m => { if (m.type() === 'error' && !m.text().includes('404')) log.push('console ' + m.text()); });
await page.goto('http://127.0.0.1:4230/?capture=1');
await page.waitForFunction(() => (window as any).__viewer);
await page.evaluate(() => (window as any).__viewer.ready);
const run = (code: string) => page.evaluate(async (c) => { const V = (window as any).__viewer; const r = await eval(c); await V.idle(); V.step(0); return r; }, code);
const shot = (p: string, clip?: { x: number; y: number; width: number; height: number }) => page.screenshot({ path: join(OUT, p), clip });

const ONLY = process.env.ONLY; // 可选：heroes | keyframes | units，只重跑某一节
const want = (k: string) => !ONLY || ONLY === k;
const info: any = { heroes: {}, units: {} };
// 1) 5 英雄 × 默认 / 红方
if (want('heroes')) for (const [i, c] of CHAMPS.entries()) {
  for (const red of [false, true]) {
    await run(`V.hero(${i}, ${red}).then(() => V.play('idle', 0.6))`);
    await shot(`01_heroes/${String(i + 1).padStart(2, '0')}_${c}_${red ? 'red' : 'default'}.png`);
    info.heroes[`${c}_${red ? 'red' : 'default'}`] = await page.evaluate(() => (window as any).__viewer.info());
  }
}
// 2) 关键帧：每个英雄 7 个动作 × 3 个时间点，Riot 和 lol-model-viewer 两种来源
const CROP = { x: 380, y: 70, width: 840, height: 700 };
if (want('keyframes')) for (const source of ['riot', 'lolking']) {
  for (const [i, c] of CHAMPS.entries()) {
    await run(`V.hero(${i}, false, '${source}')`);
    const cells: string[] = [];
    for (const clip of CLIPS) {
      const dur: number = await run(`(V.play('${clip}', 0), V.pause(true), V.info().views[0].duration)`);
      for (const ph of PHASES) {
        const t = +(dur * ph).toFixed(3);
        await run(`V.setTime(${t})`);
        const f = `02_keyframes/raw/${source}_${c}_${clip}_${Math.round(ph * 100)}.png`;
        await shot(f, CROP); cells.push(join(OUT, f));
      }
    }
    await run(`V.pause(false)`);
    // 拼图：7 列（动作）× 3 行（时间点），每格加标注
    const W = 280, H = 233; const inputs = cells.flatMap(f => ['-i', f]);
    const filters = cells.map((_, k) => { const clip = CLIPS[Math.floor(k / 3)], ph = PHASES[k % 3];
      return `[${k}:v]scale=${W}:${H},drawtext=fontfile=${FONT}:text='${CLIP_ZH[clip]} ${Math.round(ph * 100)}%':x=8:y=6:fontsize=18:fontcolor=0xC8AA6E:expansion=none[c${k}]`; });
    const layout = cells.map((_, k) => `${Math.floor(k / 3) * W}_${(k % 3) * H}`).join('|');
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', `${filters.join(';')};${cells.map((_, k) => `[c${k}]`).join('')}xstack=inputs=${cells.length}:layout=${layout}`, join(OUT, `02_keyframes/${source}_${c}_keyframes.png`)]);
    console.log('keyframes', source, c);
  }
}
// 3) 小兵 / 建筑
if (want('units')) {
await run(`V.mode('minion').then(() => V.play('idle', 0.3))`); await shot('03_units/minions_idle.png');
await run(`V.play('run', 0.3)`); await shot('03_units/minions_run.png');
await run(`V.play('attack', 0.4)`); await shot('03_units/minions_attack.png');
info.units.minions = await page.evaluate(() => (window as any).__viewer.info());
await run(`V.mode('structure').then(() => V.structure('all'))`); await shot('03_units/structures_all.png');
info.units.structures = await page.evaluate(() => (window as any).__viewer.info());
for (const id of ['turret_skin28', 'turret_skin29', 'inhibitor_skin22', 'inhibitor_skin23', 'nexus_skin24', 'nexus_skin25', 'turret_skin31', 'ha_ap_ordershrineturret_skin0']) {
  await run(`V.structure('${id}')`); await shot(`03_units/structure_${id}.png`); console.log('structure', id);
}
}
if (!ONLY) writeFileSync(join(OUT, 'shots_info.json'), JSON.stringify({ info, log }, null, 1));
await browser.close();
console.log('done', log.length ? log : 'no errors');
