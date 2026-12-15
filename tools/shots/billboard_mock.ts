// 大龙坑广告牌效果图：无头 Chrome 打开本机 map.html（默认镜头 2300 / 56°），
// 三种框样式或角度各截蓝方（yaw 0，从南往北）和红方（yaw 180，从北往南）各一张。
// 用法：先在本 worktree 起 Vite（127.0.0.1:4235），再
//   npx tsx tools/shots/billboard_mock.ts [输出目录=/workspace/share/aram3d/billboard/mockups] [端口=4235]
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/billboard/mockups';
const PORT = Number(process.argv[3] ?? 4235);
const W = 1600, H = 900;
const VARIANTS = [
  { key: 'stone', file: '01_stone', title: '方案 A  石框 · 金属包边 · 黑底直贴' },
  { key: 'wood', file: '02_wood', title: '方案 B  木框 · 金属包边 · 黑底直贴' },
  { key: 'glow', file: '03_glow', title: '方案 C  石框 · 白字微光 · 朝向更偏河道' },
];
// 常规默认镜头（与 gameApp 开局一致：距离 2300、俯角 56°）。
// 看向点取牌面与男爵、坑口之间，保证截图里能看到入口。
const LOOK = { x: 5180, z: 10260, dist: 2300, pitch: 56 };
const FONT = join(import.meta.dirname, '../../assets_riot/public/riot/fonts/notosanscjk-regular.ttf');

mkdirSync(join(OUT, 'raw'), { recursive: true });

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  timeout: 600000,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const log: string[] = [];
page.on('pageerror', e => { log.push('pageerror ' + e.message); console.log('[pageerror]', e.message); });
page.on('console', m => { if (m.type() === 'error') log.push('console ' + m.text()); });

const run = (code: string) => page.evaluate(async (c) => {
  const M = (window as any).__map;
  const r = await eval(c);
  await M.idle();
  M.step(0);
  return r;
}, code);

const shots: { variant: string; side: string; path: string; info: any }[] = [];

for (const v of VARIANTS) {
  const url = `http://127.0.0.1:${PORT}/map.html?map=map11&capture=1&billboard=${v.key}&show=sru_baron`;
  console.log('open', url);
  await page.goto(url, { timeout: 600000 });
  await page.waitForFunction(() => (window as any).__map, null, { timeout: 600000 });
  await page.evaluate(() => (window as any).__map.ready);
  const info = await run(`(() => { M.hud(false); const b = M.billboard(); return { has: !!b, pos: b ? b.position.toArray() : null, variant: b?.userData?.variant, units: M.units().filter(u => /baron/i.test(u.id) || /baron/i.test(u.label || '')).map(u => u.id) }; })()`);
  log.push(`${v.key} ${JSON.stringify(info)}`);
  console.log(v.key, info);

  for (const side of [
    { id: 'blue', yaw: 0, label: '蓝方视角（默认镜头，从南往北）' },
    { id: 'red', yaw: 180, label: '红方视角（默认镜头距离/俯角，从北往南）' },
  ]) {
    await run(`M.lookAt(${LOOK.x}, ${LOOK.z}, ${LOOK.dist}, ${LOOK.pitch}, ${side.yaw})`);
    // 再等一帧让相机与贴图就绪
    await run(`M.step(0)`);
    const dest = join(OUT, `${v.file}_${side.id}.png`);
    await page.screenshot({ path: dest, type: 'png', timeout: 180000, animations: 'disabled' });
    // 带中文标注的交付图
    const labeled = join(OUT, `${v.file}_${side.id}_labeled.png`);
    if (existsSync(FONT)) {
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', dest,
        '-vf', `drawtext=fontfile=${FONT}:text='${v.title}  ·  ${side.label}':x=24:y=20:fontsize=28:fontcolor=0xC8AA6E:borderw=3:bordercolor=black:expansion=none`,
        labeled]);
    }
    shots.push({ variant: v.key, side: side.id, path: dest, info });
    console.log('shot', dest);
  }
}

// 总览拼图：3 行（方案）× 2 列（蓝/红）
const cells = VARIANTS.flatMap(v => [`${v.file}_blue_labeled.png`, `${v.file}_red_labeled.png`].map(f => join(OUT, f)));
const have = cells.every(existsSync);
if (have) {
  const cw = 960, ch = 540;
  const inputs = cells.flatMap(f => ['-i', f]);
  const filters = cells.map((_, i) => `[${i}:v]scale=${cw}:${ch}[c${i}]`).join(';');
  const stack = `${cells.map((_, i) => `[c${i}]`).join('')}xstack=inputs=${cells.length}:layout=0_0|${cw}_0|0_${ch}|${cw}_${ch}|0_${ch * 2}|${cw}_${ch * 2}:fill=black`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', `${filters};${stack}`, join(OUT, '00_overview.png')]);
  console.log('overview', join(OUT, '00_overview.png'));
} else {
  log.push('overview skipped, missing labeled files');
}

writeFileSync(join(OUT, 'shots_info.json'), JSON.stringify({ look: LOOK, shots, log }, null, 2));
await browser.close();
console.log('done', log.length ? log : 'no errors');
