// polish：25 名英雄技能特效"改前/改后"对比截图。固定机位、固定时刻、固定随机种子：
//   打开 /game.html?capture&champ=X&blue=X,…&red=…&fog=0，开局 0.5 秒后把玩家英雄和一名敌方英雄摆到嚎哭深渊雪地同一位置，
//   其他单位全部定身；Q/W/E/R 依次：复位位置/冷却 → Math.random 换成固定种子 → 对敌方英雄施放 → 推进到 前摇结束+AT 秒 → 截图（裁掉 HUD）。
//   每名英雄 4 张拼成 2×2：<out>/<NN>_<英雄>.png。
// 用法: npx tsx tools/shots/vfx_compare.ts <before|after 目录> [英雄,…] [端口=4231]
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/polish/vfx/before';
const ALL: string[] = JSON.parse(readFileSync(new URL('../../config/champions.json', import.meta.url), 'utf8')).champions.map((c: any) => c.id);
const ONLY = process.argv[3] ? process.argv[3].split(',') : ALL; const PORT = process.argv[4] ?? '4231';
const SLOTS = (process.env.SLOTS ?? 'QWER').split(''); // 调试：只拍部分技能（不拼图）
const AT = 0.3; // 前摇结束后多少秒截图（所有英雄、所有技能同一时刻）
// 舞台：蓝方一塔外侧的雪地（LoL 坐标），敌方英雄在施法者正前方 450
const ST = (process.env.STAGE ?? '3200,3700').split(',').map(Number);
const STAGE = { x: ST[0], z: ST[1], enemyDx: 250, enemyDz: 250 };
const W = 1280, H = 720; const CLIP = { x: 240, y: 90, width: 800, height: 470 };
mkdirSync(join(OUT, 'parts'), { recursive: true });
const launch = () => chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let browser = await launch();
const G = (p: Page, code: string) => p.evaluate(async c => { const G = (window as any).__game; return await eval(c); }, code);

async function one(hero: string) {
  const i = ALL.indexOf(hero); const others = ALL.filter(h => h !== hero);
  const enemy = others[(i * 7) % others.length] === hero ? others[0] : others[(i * 7) % others.length];
  const blue = [hero, ...others.filter(h => h !== enemy).slice(0, 4)], red = [enemy, ...others.filter(h => h !== enemy && !blue.includes(h)).slice(0, 4)];
  const p = await browser.newPage({ viewport: { width: W, height: H } }); const log: string[] = [];
  p.on('pageerror', e => log.push('pageerror ' + e.message));
  await p.goto(`http://127.0.0.1:${PORT}/game.html?capture=1&fog=0&champ=${hero}&blue=${blue.join(',')}&red=${red.join(',')}`);
  await p.waitForFunction(() => (window as any).__game?.player, null, { timeout: 180000 }); await p.evaluate(() => (window as any).__game.ready);
  await G(p, `(async () => { G.idle(); G.fog(false); G.ff(0.5); window.__S = await import('/src/game/sim/spells.ts');
    const w = G.world, P = G.player; const E = w.champions().find(c => c.team !== P.team && c.def.id === '${enemy}');
    window.__E = E; window.__freeze = () => { for (const u of w.units) if (u !== P && u.alive && !u.isStructure) { u.buffs = u.buffs.filter(b => b.kind !== 'stun' || b.until < 1e8); u.buffs.push({ kind: 'stun', until: 1e9, amount: 0 }); u.path = []; u.target = null; } };
    for (const u of w.champions()) w.addXp(u, w.rules.xpCurve.mExperienceRequiredPerLevel[9], true);
    ${process.env.PRE ?? ''}
    G.cam.locked = false; G.cam.dist = 1500; G.lookAt(${STAGE.x + STAGE.enemyDx / 2}, ${STAGE.z + STAGE.enemyDz / 2}); return true; })()`);
  const parts: string[] = [];
  for (const slot of SLOTS) {
    // 复位：位置、血蓝、冷却、清掉残留特效时间（先空跑 3 秒让上一个技能的特效放完）
    for (let k = 0; k < 90; k++) await G(p, 'G.step(1/30)');
    const info = await G(p, `(() => { const w = G.world, P = G.player, E = window.__E; window.__freeze();
      const place = (u, x, z) => { u.x = u.px = x; u.z = u.pz = z; u.path = []; u.dest = null; u.dash = null; u.target = null; u.pending = null; u.castLock = 0; u.windup = null; if (!u.alive) { u.alive = true; } u.hp = u.maxHp; u.mp = u.maxMp; };
      place(P, ${STAGE.x}, ${STAGE.z}); place(E, ${STAGE.x + STAGE.enemyDx}, ${STAGE.z + STAGE.enemyDz}); P.buffs = []; E.buffs = E.buffs.filter(b => b.kind === 'stun' && b.until > 1e8);
      G.ff(1 / 30); place(P, ${STAGE.x}, ${STAGE.z}); place(E, ${STAGE.x + STAGE.enemyDx}, ${STAGE.z + STAGE.enemyDz}); // 推进一帧刷新视野（单位目标技能要求可见）
      E.visible[P.team] = true; // 舞台可能挨着草丛：强制可见（只为截图）
      P.spells.forEach(s => (s.cd = 0)); P.face = Math.atan2(E.x - P.x, E.z - P.z);
      let s = 12345; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
      const ok = window.__S.tryCast(w, P, '${slot}', { x: E.x, z: E.z, unit: E }); return { ok, lock: P.castLock }; })()`) as any;
    const frames = Math.round(((info?.lock ?? 0) + AT) * 30);
    for (let k = 0; k < frames; k++) await G(p, 'G.step(1/30)');
    await G(p, 'G.idle(); G.step(0.0001)');
    const f = join(OUT, 'parts', `${hero}_${slot}.png`); await p.screenshot({ path: f, clip: CLIP }); parts.push(f);
    log.push(`${slot}:${JSON.stringify(info)}`);
  }
  if (SLOTS.length < 4) { console.log(hero, log.join(' ')); await p.close(); return; }
  const name = `${String(i + 1).padStart(2, '0')}_${hero}.png`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...parts.flatMap(f => ['-i', f]), '-filter_complex',
    parts.map((_, k) => `[${k}]drawtext=text='${'QWER'[k]}':x=12:y=10:fontsize=36:fontcolor=white:borderw=3:bordercolor=black[t${k}]`).join(';') + `;[t0][t1][t2][t3]xstack=inputs=4:layout=0_0|w0_0|0_h0|w0_h0`, join(OUT, name)]);
  console.log(hero, 'vs', enemy, log.join(' '), 'vfxMissing', JSON.stringify(await G(p, 'G.vfxMissing()')));
  await p.close();
}
for (const hero of ONLY) {
  for (let tries = 1; tries <= 3; tries++) { try { await one(hero); break; } catch (e) { console.log(hero, 'retry', tries, String(e).slice(0, 200)); if (!browser.isConnected()) browser = await launch(); } }
}
await browser.close();
