// 广告牌定稿截图（用户 11/23 北京时间 20:47 确认：宽 308 不缩、纯岩石框、石拱在南沿，即 412af5d 状态）。
// 用法：先在本 worktree 起 Vite（127.0.0.1:4235），再
//   npx tsx tools/shots/billboard_final.ts [输出目录=/workspace/share/aram3d/billboard/final] [端口=4235]
// 默认写出 *_v2.png，再用 cp -n 拷到输出目录，不覆盖已有文件。
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync, copyFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/billboard/final';
const PORT = Number(process.argv[3] ?? 4235);
const W = 1600, H = 900;
const LOOK = { x: 5180, z: 10260, dist: 2300, pitch: 56 };
const DETAIL_SE = { x: 5850, z: 9578, dist: 1200, pitch: 56, yaw: 0 };
// 石拱近景：沿红方默认镜头方向（yaw 180、俯角 56°）拉近，距离和看向点避开前景石柱，保证「ALLIN科技」完整可见
const DETAIL_ARCH = { x: 5300, z: 10180, dist: 1900, pitch: 56, yaw: 180 };

const STAGING = join(tmpdir(), 'billboard_final_v2');
mkdirSync(STAGING, { recursive: true });
mkdirSync(OUT, { recursive: true });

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

const url = `http://127.0.0.1:${PORT}/map.html?map=map11&capture=1&billboard=final&show=sru_baron`;
console.log('open', url);
await page.goto(url, { timeout: 600000 });
await page.waitForFunction(() => (window as any).__map, null, { timeout: 600000 });
await page.evaluate(() => (window as any).__map.ready);
const info = await run(`(() => {
  M.hud(false);
  const b = M.billboard();
  const kids = b ? b.children.map((c) => ({
    name: c.name,
    pos: c.position.toArray(),
    rot: [c.rotation.x, c.rotation.y, c.rotation.z],
    userData: c.userData,
  })) : [];
  return { has: !!b, n: kids.length, kids, variant: b?.userData?.variant };
})()`);
log.push(JSON.stringify(info));
console.log('billboard', JSON.stringify(info, null, 2));

const shots = [
  { name: 'final_blue_v2.png', yaw: 0, look: LOOK, note: '蓝方默认镜头（从南往北）' },
  { name: 'final_red_v2.png', yaw: 180, look: LOOK, note: '红方默认镜头（从北往南）' },
  { name: 'final_detail_se_v2.png', yaw: DETAIL_SE.yaw, look: DETAIL_SE, note: '东南水潭岩壁牌近景' },
  { name: 'final_detail_arch_v2.png', yaw: DETAIL_ARCH.yaw, look: DETAIL_ARCH, note: '南沿石拱近景（红方镜头方向拉近，避开前景石柱）' },
];

// 第一张有时会在首帧未画完时拍到黑图，先把镜头摆好再多走两帧
await run(`M.lookAt(${LOOK.x}, ${LOOK.z}, ${LOOK.dist}, ${LOOK.pitch}, 0)`);
await run(`M.step(0)`);
await run(`M.step(0)`);

for (const s of shots) {
  await run(`M.lookAt(${s.look.x}, ${s.look.z}, ${s.look.dist}, ${s.look.pitch}, ${s.yaw})`);
  await run(`M.step(0)`);
  await run(`M.step(0)`);
  const dest = join(STAGING, s.name);
  await page.screenshot({ path: dest, type: 'png', timeout: 180000, animations: 'disabled' });
  console.log('shot', dest, s.note);
}

writeFileSync(join(STAGING, 'shots_info_v2.json'), JSON.stringify({ look: LOOK, detailSe: DETAIL_SE, detailArch: DETAIL_ARCH, info, log }, null, 2));
await browser.close();

for (const name of [...shots.map(s => s.name), 'shots_info_v2.json']) {
  const r = spawnSync('cp', ['-n', join(STAGING, name), join(OUT, name)], { encoding: 'utf8' });
  if (r.status !== 0) console.log('cp', name, r.stderr || r.stdout);
  else console.log('cp -n', name, '->', join(OUT, name), existsSync(join(OUT, name)) ? 'ok' : 'missing');
}
console.log('done', log);
