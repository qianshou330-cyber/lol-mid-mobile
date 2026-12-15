// gameplay1 峡谷地图玩法组（R1–R5）改前 / 改后截图 + 读数（iPhone 16 横屏 852×393）。
// 用法：PORT=4268|4269 TAG=before|after SCENE=plating|soul|elder|baron|crab|faelight|rolequest [OUT=<目录>] npx tsx tools/shots/gap_gameplay1_rift.ts
// 布景只改坐标 / 血量 / 时间 / 营地刷新时刻（调试入口，不是游戏代码）；玩家普攻 / 插眼走指令队列（M.queue.submit，与触控同一条路）。
import { mkdirSync, writeFileSync } from 'node:fs';
import { session, sleep } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4269', TAG = process.env.TAG ?? 'after', SCENE = process.env.SCENE ?? 'plating';
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/gameplay1/rift/shots'; mkdirSync(OUT, { recursive: true });
const url = `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=Garen&blue=Garen,LeeSin,Ahri,Jinx,Braum&red=Darius,XinZhao,Lux,Caitlyn,Soraka&seed=1&sum=default&capture`;
const S = await session('i16l', url); const { p, G } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 12; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
await G(SCENE === 'rolequest' ? 'G.ff(8)' : 'G.ff(85)');
const run = async (n: number) => { for (let i = 0; i < n; i++) await G('(G.step(1/30), 0)'); };
const shot = async (k: string) => { for (let i = 0; i < 8; i++) { await G('(G.step(0), 0)'); await sleep(400); } return p.screenshot({ timeout: 180000, path: `${OUT}/rift_${SCENE}_${TAG}_${k}.png` }); };
const SEAT = '(P.team === 100 ? P.slot : 5 + P.slot)';
const PRE = `const W = G.world, P = G.player, J = W.jungle, M = G.match; const put = (u, x, z) => { u.x = u.px = x; u.z = u.pz = z; u.path = []; u.dest = null; u.target = null; };
  const enemy = (i) => W.champions(200)[i]; const dummy = (d) => { const D = enemy(0); put(D, P.x + d, P.z); D.hp = D.maxHp = 5000; D.buffs = [{ kind: 'stun', until: W.time + 120, amount: 0 }]; D.armor = 0; D.mr = 0; return D; };`;
const cmd = (t: string, a: string) => G(`(() => { const M = G.match, P = G.player; return M.queue.submit(${SEAT}, '${t}', ${a}); })()`);
const info: Record<string, unknown> = { port: PORT, tag: TAG, scene: SCENE, url };
if (SCENE === 'plating') {
  info.setup = await G(`(() => { ${PRE} const t = W.units.find(u => u.kind === 'turret' && u.team === 200 && u.sub === 'outer' && u.laneName === 'mid') ?? W.units.filter(u => u.kind === 'turret' && u.team === 200 && u.laneName === 'mid').sort((a, b) => (a.x - b.x))[0]; put(P, t.x - 420, t.z + 420); P.invuln = true; window.__T = t; const g0 = P.gold;
    let n = 0; while (t.hp > t.maxHp * 0.5 && n++ < 500) W.damage(P, t, 150, 'true'); return { turret: t.name, sub: t.sub, g0: Math.round(g0), hp: Math.round(t.hp), max: t.maxHp }; })()`);
  await run(20); await G(`(G.cam.locked = false, G.cam.dist = 2600, G.lookAt(window.__T.x - 250, window.__T.z + 250), 0)`); await run(4); info.screen = await G(`({ t: G.worldToScreen(window.__T.x, window.__T.z, 0), cam: { locked: G.cam.locked, dist: G.cam.dist }, bars: G.bars() })`); await shot('turret');
  info.after = await G(`(() => { const t = window.__T, P = G.player; return { plates: t.ai.plates ?? null, bulwark: t.ai.bulwark ?? null, armor: t.armor, bonusArmor: t.bonusArmor, gold: Math.round(P.gold), hpPct: +(t.hp / t.maxHp).toFixed(3) }; })()`);
}
if (SCENE === 'soul') {
  info.setup = await G(`(() => { ${PRE} J.dragons[100] = ['hextech','hextech','hextech','hextech']; J.soul[100] = 'hextech'; W.champStats(P); put(P, 7400, 7000); P.invuln = true; const D = dummy(250); const E = enemy(1); put(E, D.x + 300, D.z); E.hp = E.maxHp = 5000; E.buffs = [{ kind: 'stun', until: W.time + 120, amount: 0 }]; window.__D = D; window.__E = E; return { as: +P.as.toFixed(3) }; })()`);
  info.cmd = await cmd('attack', '{ target: window.__D.id }');
  await run(75); await shot('chain');
  info.after = await G(`(() => { const D = window.__D, E = window.__E, P = G.player; return { as: +P.as.toFixed(3), dummyLost: Math.round(D.maxHp - D.hp), dummySlow: D.buffs.filter(b => b.kind === 'slow').map(b => +(+b.amount).toFixed(3)), secondLost: Math.round(E.maxHp - E.hp), secondSlow: E.buffs.filter(b => b.kind === 'slow').map(b => +(+b.amount).toFixed(3)) }; })()`);
}
if (SCENE === 'elder') {
  info.setup = await G(`(() => { ${PRE} W.time = 2100; J.giveBuff(W, P, 'elder', 150); put(P, 7400, 7000); P.invuln = true; const D = dummy(200); window.__D = D; return 1; })()`);
  info.cmd = await cmd('attack', '{ target: window.__D.id }');
  await run(12); await cmd('stop', '{}'); const d0 = await G('Math.round(window.__D.maxHp - window.__D.hp)');
  await run(95); await shot('burn');
  info.after = await G(`(() => { const D = window.__D; return { afterFirstHit: ${d0}, lostTotal: Math.round(D.maxHp - D.hp) }; })()`);
}
if (SCENE === 'baron') {
  info.setup = await G(`(() => { ${PRE} W.time = 1800; const c = J.camps.find(c => c.def.kind === 'baron'); c.nextAt = W.time; J.step(W, 1/30); const b = c.units.find(u => u.alive); put(P, b.x + 300, b.z); P.invuln = true; const ad0 = P.ad, ap0 = P.ap; W.damage(P, b, 1e8, 'true'); W.champStats(P); return { ad0: +ad0.toFixed(1), ap0: +ap0.toFixed(1), baronAlive: b.alive }; })()`);
  info.lane = await G(`(() => { const W = G.world, P = G.player; const m = W.units.filter(u => u.alive && u.kind === 'minion' && u.team === 100 && u.laneName === 'mid').sort((a, b) => b.laneIdx - a.laneIdx)[0]; if (m) { P.x = P.px = m.x - 1000; P.z = P.pz = m.z + 1000; P.path = []; P.dest = null; } return !!m; })()`);
  await run(30); await shot('aura');
  info.after = await G(`(() => { const P = G.player, W = G.world; const b = P.buffs.find(x => x.kind === 'monster' && x.data?.type === 'baron'); const fake = { kind: 'minion', sub: 'melee', team: 100, x: P.x + 1200, z: P.z, alive: true, buffs: [] }; const E = W.champions(200)[0];
    return { ad: +P.ad.toFixed(1), ap: +P.ap.toFixed(1), buff: b ? { ...b.data, left: +(b.until - W.time).toFixed(1) } : null, minionRawFromChamp100_at1200: W.jungle.modRaw ? W.jungle.modRaw(W, E, fake, 100) : null, recallMul: W.jungle.recallMul ? W.jungle.recallMul(P) : null }; })()`);
}
if (SCENE === 'crab') {
  info.setup = await G(`(() => { ${PRE} W.time = 200; const c = J.camps.find(c => c.def.kind === 'crab'); c.nextAt = W.time; J.step(W, 1/30); const b = c.units.find(u => u.alive); put(P, b.x + 150, b.z); W.damage(P, b, 1e7, 'true'); put(P, c.def.position[0] + 100, c.def.position[1]); return { pos: c.def.position, crabAlive: b.alive }; })()`);
  await run(30); await shot('shrine');
  info.after = await G(`(() => { const P = G.player, W = G.world; return { ms: Math.round(P.ms), msBuffs: P.buffs.filter(b => b.kind === 'ms').map(b => b.amount), shrines: W.jungle.shrines ?? null, reveals: (W.reveals ?? []).filter(r => r.team === 100).map(r => ({ x: Math.round(r.x), z: Math.round(r.z), r: r.r ?? r.radius, left: +(r.until - W.time).toFixed(1) })) }; })()`);
}
if (SCENE === 'faelight') {
  info.setup = await G(`(() => { ${PRE} W.time = 300; const env = ${JSON.stringify(process.env.PAD ?? null)}; const act = W.wards.faePadsActive ? W.wards.faePadsActive() : []; const pad = env ? env.split(',').map(Number) : act.slice().sort((a, b) => Math.hypot(a[0] - P.x, a[1] - P.z) - Math.hypot(b[0] - P.x, b[1] - P.z))[0]; window.__PAD = pad; const pads = act.length; put(P, pad[0] + 350, pad[1]); G.grantTrinket('yellow'); const s = G.trinketState(); return { pads, pad, trinket: s }; })()`);
  info.cmd = await cmd('ward', '{ x: window.__PAD[0] + 170, z: window.__PAD[1] }');
  await run(30); await shot('superward');
  info.after = await G(`(() => { const W = G.world; return { wards: W.units.filter(u => u.kind === 'ward' && u.team === 100 && u.alive).map(u => ({ x: Math.round(u.x), z: Math.round(u.z), sight: u.ai.sight ?? u.sight ?? null, pad: u.ai.faePad ?? null })), reveals: (W.reveals ?? []).filter(r => r.team === 100).map(r => ({ x: Math.round(r.x), z: Math.round(r.z), r: r.r ?? r.radius, left: +(r.until - W.time).toFixed(1) })) }; })()`);
}
if (SCENE === 'rolequest') {
  await G('G.ff(240)'); await run(10); await shot('t250');
  info.after = await G(`(() => { const W = G.world; return W.champions().map(c => ({ team: c.team, name: c.name, role: c.ai.role, lv: c.level, rq: c.ai.rq ? { pts: +(+c.ai.rq.pts).toFixed(1), done: c.ai.rq.done ?? null } : null, gold: Math.round(c.goldEarned) })); })()`);
}
writeFileSync(`${OUT}/rift_${SCENE}_${TAG}_info.json`, JSON.stringify(info, null, 1));
console.log(JSON.stringify(info));
await S.e.ctx.browser()?.close().catch(() => {}); process.exit(0);
