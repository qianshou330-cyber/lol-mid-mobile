// gaps B9 第 1 阶段：山脉 / 海洋 改前改后截图 + 隐藏规则对比 + 海洋层手机抽稀测帧（iPhone 16 横屏 852×393 DPR3，SwiftShader）。
// 用法：PORT=4268|4269 TAG=before|after [OUT=目录] npx tsx tools/shots/b9_rift_terrain.ts
// before = 基线 300da66（没有元素层）；after = gap/b9（__riftTerrain.preview 直接显示元素层，不跑到第 2 条龙）。只改相机 / 单位坐标（调试入口）。
import { mkdirSync, writeFileSync } from 'node:fs';
import { session, sleep } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4269', TAG = process.env.TAG ?? 'after';
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/b9/phase1/shots'; mkdirSync(OUT, { recursive: true });
const url = `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=Garen&blue=Garen,LeeSin,Ahri,Jinx,Braum&red=Darius,XinZhao,Lux,Caitlyn,Soraka&seed=1&capture`;
const S = await session('i16l', url); const { p, G } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 12; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
await G('G.ff(20)');
// 单位挪回泉水、关迷雾、停模拟（SPEED 0），只拍地形
await G(`(() => { const W = G.world; for (const u of W.units) if (!u.isStructure && u.alive) { const b = u.team === 100 ? 600 : 14000; u.x = u.px = b; u.z = u.pz = b; u.path = []; u.dest = null; } G.fog(false); G.speed(0); return 0; })()`);
const settle = async () => { for (let i = 0; i < 6; i++) { await G('(G.step(0), 0)'); await sleep(300); } };
const look = (x: number, z: number, d: number) => G(`(() => { G.cam.locked = false; G.cam.dist = ${d}; G.lookAt(${x}, ${z}); return 0; })()`);
const shot = async (k: string) => { await settle(); await p.screenshot({ timeout: 180000, path: `${OUT}/${k}_${TAG}.png` }); };
const info: any = { port: PORT, tag: TAG, url, hasView: await G('!!window.__riftTerrain') };
// 场景：坐标取 navdelta 最大的几块（山脉新岩石 / 海洋新草丛）；d = 相机距离
const SC = [
  { k: 'earth_pit', el: 'earth', x: 10150, z: 4650, d: 1500 }, { k: 'earth_raptor', el: 'earth', x: 8050, z: 5150, d: 1300 },
  { k: 'earth_blue', el: 'earth', x: 3400, z: 8300, d: 1300 }, { k: 'earth_redkrug', el: 'earth', x: 7300, z: 11800, d: 1300 },
  { k: 'water_brush', el: 'water', x: 6750, z: 10000, d: 1300 }, { k: 'water_pit', el: 'water', x: 10500, z: 4500, d: 1500 },
  { k: 'water_bot', el: 'water', x: 8050, z: 4850, d: 1300 },
];
info.base = await G('(G.step(0), G.info())');
for (const s of SC) {
  await look(s.x, s.z, s.d);
  if (info.hasView) await p.evaluate(`window.__riftTerrain.preview(null)`);
  await shot(`${s.k}_0base`);
  if (!info.hasView) continue;
  info[s.k] = { preview: await p.evaluate(`window.__riftTerrain.preview('${s.el}', 1, true)`) }; await shot(`${s.k}_1overlap`); // 隐藏规则对比：新层 + 不藏旧网格
  await p.evaluate(`window.__riftTerrain.preview('${s.el}', 1, false)`); await shot(`${s.k}_2final`); info[s.k].final = await G('(G.step(0), G.info())');
  await p.evaluate(`window.__riftTerrain.preview('${s.el}', 0.35, false)`); await shot(`${s.k}_3rising`);
}
// 海洋层测帧：同一机位（全图偏海洋），手机抽稀索引 vs 完整索引；每档预热后连续渲染 90 帧取平均
if (info.hasView && process.env.PERF !== '0') {
  const fps = async (label: string): Promise<Record<string, unknown>> => { for (let i = 0; i < 20; i++) await G('(G.step(0), 0)'); return p.evaluate(`(async () => { const G = window.__game; const t0 = performance.now(); for (let i = 0; i < 90; i++) { G.step(0); await new Promise(r => requestAnimationFrame(r)); } const ms = (performance.now() - t0) / 90; const inf = G.info(); return { label: '${label}', msPerFrame: +ms.toFixed(1), fps: +(1000 / ms).toFixed(1), tris: inf.tris, calls: inf.calls, pixelRatio: G.pixelRatio, vw: innerWidth, vh: innerHeight }; })()`); };
  info.perf = [];
  const ROUNDS = Number(process.env.ROUNDS ?? 3); // 软件渲染波动大：三档交替跑 ROUNDS 轮
  for (let round = 0; round < ROUNDS; round++) for (const [x, z, d, nm] of [[8400, 4700, 1800, '下河道 + 龙坑'], [6900, 9900, 1800, '上半区草丛']] as [number, number, number, string][]) {
    await look(x, z, d);
    await p.evaluate(`window.__riftTerrain.preview(null)`); info.perf.push({ round, cam: nm, ...(await fps('基础（无海洋层）')) });
    await p.evaluate(`window.__riftTerrain.setMobile(false)`); await p.evaluate(`window.__riftTerrain.preview('water', 1)`); info.perf.push({ round, cam: nm, layerTris: await p.evaluate('window.__riftTerrain.stats().tris'), ...(await fps('海洋层 完整')) });
    await p.evaluate(`window.__riftTerrain.setMobile(true)`); await p.evaluate(`window.__riftTerrain.preview('water', 1)`); info.perf.push({ round, cam: nm, layerTris: await p.evaluate('window.__riftTerrain.stats().tris'), ...(await fps('海洋层 手机抽稀')) });
    if (nm === '上半区草丛' && round === 0) { await p.evaluate(`window.__riftTerrain.setMobile(false)`); await p.evaluate(`window.__riftTerrain.preview('water', 1)`); await shot('perf_water_full'); await p.evaluate(`window.__riftTerrain.setMobile(true)`); await p.evaluate(`window.__riftTerrain.preview('water', 1)`); await shot('perf_water_mobile'); }
  }
  info.stats = await p.evaluate('window.__riftTerrain.stats()');
}
writeFileSync(`${OUT}/info_${TAG}.json`, JSON.stringify(info, null, 1)); console.log(JSON.stringify(info).slice(0, 3000));
await S.e.b.close(); process.exit(0);
