// M2c：复现「横屏只渲染左边一截」。竖屏打开首页 → 转横屏，截图 + 量画布 / 界面层尺寸。
// 用法：npx tsx tools/shots/m2c_repro.ts <标签> [设备 iphone|pixel] [基址]
import { open, setOrient, measure, sleep, OUT, makeLog } from './m2c_lib';
const TAG = process.argv[2] ?? 'cur'; const DEV = process.argv[3] ?? 'iphone'; const BASE = process.argv[4] ?? 'http://127.0.0.1:4261';
const L = makeLog(`repro_${TAG}_${DEV}`);
const e = await open(DEV, 'portrait'); const { p } = e;
await p.goto(`${BASE}/game.html`);
for (let i = 0; i < 120; i++) { if (await p.evaluate(() => (window as any).__game?.flow?.stage === 'login')) break; await sleep(1000); }
await sleep(1500); await p.evaluate(() => (window as any).__game.idle()); await sleep(800);
L.log('safe-area 模拟: ' + JSON.stringify(e.safeOk));
L.check('竖屏首页读数', null, await measure(p)); await p.screenshot({ path: `${OUT}/shots/repro_${TAG}_${e.dev.name}_1_portrait.png` });
await setOrient(e, 'landscape'); await sleep(1500); await p.evaluate(() => (window as any).__game.idle()); await sleep(800);
const m = await measure(p); L.check('转横屏后读数', null, m);
const btn = await p.evaluate(() => (window as any).__game.flow.button('游客'));
L.check('「游客」按钮（界面层坐标）', null, btn);
await p.screenshot({ path: `${OUT}/shots/repro_${TAG}_${e.dev.name}_2_landscape.png` });
L.save({ errors: e.errors, blocked: e.blocked }); await e.b.close();
