// M2 交付截图：无头 Chrome（SwiftShader）打开 /game.html，选英雄 → 自动操作打一整局 → 结算，按时间点截图。
// 用法: npm run dev（另开） && npx tsx tools/shots/m2_shots.ts [输出目录]
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/M2';
const W = 1600, H = 900; mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const log: string[] = [];
async function open(url: string) {
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  page.on('pageerror', e => { log.push('pageerror ' + e.message); console.log('[pageerror]', e.message); });
  page.on('console', m => { if (m.type() === 'error') { log.push('console ' + m.text()); console.log('[console]', m.text().slice(0, 200)); } });
  await page.goto(url); await page.waitForFunction(() => (window as any).__game, null, { timeout: 120000 }); await page.evaluate(() => (window as any).__game.ready);
  return page;
}
const G = (p: Page, code: string) => p.evaluate(async c => { const G = (window as any).__game; return await eval(c); }, code);
async function frames(p: Page, n: number, dt = 1 / 30) { for (let i = 0; i < n; i++) { await G(p, `G.step(${dt})`); } await G(p, 'G.idle()'); await G(p, `G.step(0.001)`); }
async function shot(p: Page, name: string, clip?: { x: number; y: number; width: number; height: number }) { await G(p, 'G.idle()'); await G(p, 'G.step(0.001)'); await p.screenshot({ path: join(OUT, name), clip }); console.log('shot', name); }
const info: Record<string, unknown> = {};

// 1) 选英雄
let p = await open('http://127.0.0.1:4230/game.html?capture=1');
await frames(p, 2); await p.mouse.click(W / 2 + 0 * 172 - 0, H / 2 - 30); // 点第 3 张卡（伊泽瑞尔，居中）
await frames(p, 2); await shot(p, '01_champ_select.png');
await p.close();

// 2) 对局（玩家伊泽瑞尔，?autoplay = 玩家也交给 AI，便于无人值守截到完整流程）
p = await open('http://127.0.0.1:4230/game.html?capture=1&champ=Ezreal&autoplay');
await frames(p, 3); await shot(p, '02_spawn_fountain.png');
// 第一波兵线交汇
await G(p, 'G.ff(68)'); await frames(p, 30);
await G(p, `(() => { const w = G.world; const m = w.units.filter(u => u.kind === 'minion' && u.alive); const x = m.reduce((s, u) => s + u.x, 0) / m.length, z = m.reduce((s, u) => s + u.z, 0) / m.length; G.cam.locked = false; G.lookAt(x, z); })()`);
await frames(p, 10); await shot(p, '03_first_wave_clash.png');
info.wave = await G(p, 'G.info()');
// 团战 + 技能特效：等到玩家附近有敌方英雄且粒子多
for (let i = 0; i < 400; i++) {
  await G(p, 'G.step(1/30)');
  const ok = await G(p, `(() => { const w = G.world, P = G.player; const n = w.champions(200).filter(c => c.alive && Math.hypot(c.x - P.x, c.z - P.z) < 900).length; return P.alive && n >= 2 && G.info().particles > 25; })()`);
  if (ok) break;
}
await G(p, 'G.cam.locked = true'); await frames(p, 6); await shot(p, '04_teamfight_skills.png');
info.fight = await G(p, 'G.info()');
// 防御塔仇恨：找一座正在打英雄的塔
for (let i = 0; i < 2400; i++) {
  await G(p, 'G.ff(0.5)');
  const t = await G(p, `(() => { const t = G.world.units.find(u => u.kind === 'turret' && u.alive && u.target && u.target.kind === 'champion' && u.sub !== 'shrine'); if (!t) return null; G.cam.locked = false; G.lookAt((t.x + t.target.x) / 2, (t.z + t.target.z) / 2); return [t.name, t.target.name]; })()`);
  if (t) { info.turret = t; break; }
}
await frames(p, 8); await shot(p, '05_turret_aggro.png');
// 战争迷雾：同一时刻开/关对比（拉远）
await G(p, `(() => { const P = G.player; G.cam.locked = false; G.cam.dist = 4200; G.lookAt(P.x + 1200, P.z + 1200); })()`);
await frames(p, 4); await shot(p, '06a_fog_on.png');
await G(p, 'G.fog(false)'); await frames(p, 2); await shot(p, '06b_fog_off.png'); await G(p, 'G.fog(true)');
await G(p, 'G.cam.dist = 2300; G.cam.locked = true'); await frames(p, 4);
// 计分板 / 商店
await G(p, 'G.scoreboard(true)'); await frames(p, 2); await shot(p, '07_scoreboard.png'); await G(p, 'G.scoreboard(false)');
await G(p, 'G.shop(true)'); await frames(p, 2); await shot(p, '08_shop.png'); await G(p, 'G.shop(false)');
// 血包
await G(p, `(() => { const r = G.world.relics.find(r => r.up) ?? G.world.relics[0]; G.cam.locked = false; G.cam.dist = 1500; G.lookAt(r.x, r.z); })()`);
await frames(p, 10); await shot(p, '09_health_relic.png'); await G(p, 'G.cam.dist = 2300; G.cam.locked = true');
// 玩家阵亡倒计时
for (let i = 0; i < 4000; i++) { await G(p, 'G.ff(0.25)'); if (await G(p, '!G.player.alive || !!G.world.winner')) break; }
await frames(p, 10); await shot(p, '10_player_dead.png');
// 建筑被推（中后期）
for (let i = 0; i < 3000; i++) { await G(p, 'G.ff(1)'); const n = await G(p, `G.world.units.filter(u => u.isStructure && !u.alive).length`); if ((n as number) >= 3 || (await G(p, '!!G.world.winner'))) break; }
// 等玩家活着且附近有敌方英雄/小兵（避免拍到阵亡后的全黑迷雾）
for (let i = 0; i < 1500; i++) { if (await G(p, `(() => { const w = G.world, P = G.player; return !!w.winner || (P.alive && w.units.filter(u => u.alive && u.team === 200 && !u.isStructure && Math.hypot(u.x - P.x, u.z - P.z) < 1100).length >= 3); })()`)) break; await G(p, 'G.ff(0.5)'); }
await G(p, 'G.cam.locked = true'); await frames(p, 20); await shot(p, '11_mid_game_push.png');
info.mid = await G(p, 'G.info()');
// 推到结算
for (let i = 0; i < 4000 && !(await G(p, '!!G.world.winner')); i++) await G(p, 'G.ff(1)');
await frames(p, 5); await p.waitForTimeout(2800); await frames(p, 3);
await shot(p, '12_end_screen.png');
info.end = await G(p, `({ winner: G.world.winner, time: G.world.time, score: [G.world.champions(100).reduce((s, c) => s + c.k, 0), G.world.champions(200).reduce((s, c) => s + c.k, 0)], player: (({ k, d, a, cs, level }) => ({ k, d, a, cs, level }))(G.player) })`);
info.vfxMissing = await G(p, 'G.vfxMissing()'); info.missing = await G(p, 'G.missing');
await browser.close();
info.log = log; writeFileSync(join(OUT, 'shots_info.json'), JSON.stringify(info, null, 1)); console.log(JSON.stringify(info, null, 1));
