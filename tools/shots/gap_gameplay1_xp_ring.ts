// gameplay1 xp_ring：英雄头顶血条左边的等级圈 + 经验进度环（只峡谷）改前 / 改后截图 + 录屏（iPhone 16 横屏 852×393 DPR 3）。
// 用法：PORT=4269 TAG=after OUT=<目录> [VIDEO=1] npx tsx tools/shots/gap_gameplay1_xp_ring.ts
// 场景用调试入口（不是游戏代码）：用 W.addXp 给玩家 / 一个敌方英雄加经验（和击杀 / 补兵给经验走同一个函数），敌方英雄挪到玩家旁边方便同屏看。
// 注意：vite 必须能提供 .gap_assets/public 里的原版图集（floatinghealthbars/*.png 等），否则头顶血条贴图拿到的是 index.html，血条 / 技能图标整块不画（见 README「头顶血条不显示的原因」）。
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { session, sleep } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4269', TAG = process.env.TAG ?? 'after', VIDEO = process.env.VIDEO === '1';
const OUT = process.env.OUT ?? '/tmp/xr/out'; mkdirSync(OUT, { recursive: true });
const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=Garen&blue=Garen,Ashe,Annie,Ezreal,Malphite&red=Darius,Ahri,Lux,Jinx,Yasuo&seed=1&sum=default&capture`);
const { p, G } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 12; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
const settle = async (n = 3) => { for (let i = 0; i < n; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(150); } };
const run = async (n: number) => { for (let i = 0; i < n; i++) await G('(G.step(1/30), 0)'); };
const shot = async (name: string) => { await settle(); await p.screenshot({ timeout: 180000, path: `${OUT}/xr_${TAG}_${name}.png` }); };
await G('G.ff(30)'); await G('G.ff(30)'); await G('G.ff(30)');
const info: any = { port: PORT, tag: TAG };
// 同屏放一个敌方英雄（达瑞斯）在玩家右前方 260；两人都定住
info.setup = await G(`(() => { const W = G.world, P = G.player; const E = W.champions(200).find(c => c.def.id === 'Darius'); P.path = []; P.dest = null; P.target = null; E.x = E.px = P.x + 230; E.z = E.pz = P.z - 150; E.path = []; E.dest = null; E.target = null; W.cmdStop?.(P); return { P: [Math.round(P.x), Math.round(P.z), P.level, Math.round(P.xp)], E: [Math.round(E.x), Math.round(E.z), E.level, Math.round(E.xp)] }; })()`);
const hold = `(() => { const W = G.world, P = G.player; const E = W.champions(200).find(c => c.def.id === 'Darius'); for (const u of [P, E]) { u.path = []; u.dest = null; u.target = null; } E.x = E.px = P.x + 230; E.z = E.pz = P.z - 150; return 0; })()`;
await G(hold); await run(6); await shot('idle');
// 玩家 +100 经验（1 级需 280），敌方 +200：未升级，看进度
info.xp = await G(`(() => { const W = G.world, P = G.player; const E = W.champions(200).find(c => c.def.id === 'Darius'); W.addXp(P, 100); W.addXp(E, 200); return { P: [P.level, Math.round(P.xp)], E: [E.level, Math.round(E.xp)] }; })()`);
await run(8); await G(hold); await shot('xp');
// 玩家再 +260：1 → 2 级，满环清空重来
info.up = await G(`(() => { const W = G.world, P = G.player; const lv = P.level; W.addXp(P, 260); return { before: lv, after: P.level, xp: Math.round(P.xp) }; })()`);
await run(8); await G(hold); await shot('levelup');
if (VIDEO) { // 录屏：每帧 +经验，一直涨过满、升级、清空重来（玩家 2 → 3 级），逐帧截屏（工程上是 30 逻辑帧 / 秒推进，截 15 帧 / 秒）
  const FR = '/tmp/xr/frames'; rmSync(FR, { recursive: true, force: true }); mkdirSync(FR, { recursive: true }); let n = 0; const levels: number[] = [];
  const start = await G('(() => { const P = G.player; return { lv: P.level, xp: Math.round(P.xp) }; })()'); info.videoStart = start;
  for (let i = 0; i < 150; i++) {
    await G(`(() => { const W = G.world, P = G.player; if (${i} % 2 === 0) W.addXp(P, ${process.env.XPSTEP ?? 6}); return 0; })()`); await G('(G.step(1/30), 0)'); await G('(G.step(1/30), 0)'); await G(hold);
    await G('(G.step(0), G.ui.idle?.())'); await sleep(60);
    levels.push(await G('G.player.level'));
    await p.screenshot({ timeout: 180000, type: 'jpeg', quality: 88, path: `${FR}/${String(n++).padStart(5, '0')}.jpg` });
  }
  info.videoLevels = levels.filter((v, i) => i === 0 || v !== levels[i - 1]).map((v) => v);
  info.videoFrames = n;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '15', '-i', `${FR}/%05d.jpg`, '-vf', 'scale=1704:786:flags=lanczos', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '26', `${OUT}/xr_${TAG}_xp_fill_levelup.mp4`]);
  rmSync(FR, { recursive: true, force: true });
}
// 满级（18）外观：给玩家灌足经验到 18 级，看满级时的圈（推测：整圈实心亮色）
info.max = await G(`(() => { const W = G.world, P = G.player; W.addXp(P, 300000); return { level: P.level, xp: Math.round(P.xp) }; })()`);
await run(8); await G(hold); await shot('maxlevel');
writeFileSync(`${OUT}/xr_${TAG}_info.json`, JSON.stringify(info, null, 1));
await S.e.ctx.browser()?.close().catch(() => {}); process.exit(0);
