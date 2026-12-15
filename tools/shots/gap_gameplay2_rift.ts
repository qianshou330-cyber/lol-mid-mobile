// gameplay2 峡谷玩法补缺（B4 / B5 / B6 / B8 / B16）改前 / 改后截图 + 读数（iPhone 16 横屏 852×393，SwiftShader）。
// 用法：PORT=4296|4297 TAG=before|after SCENE=<场景> [OUT=<目录>] npx tsx tools/shots/gap_gameplay2_rift.ts
// 布景只改坐标 / 血量 / 时间（调试入口，不是游戏代码）；改前端口（4326508）没有 ofx / 新事件，读数里对应字段为 null。
import { mkdirSync, writeFileSync } from 'node:fs';
import { session, sleep } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4297', TAG = process.env.TAG ?? 'after', SCENE = process.env.SCENE ?? 'plating';
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/gameplay2/shots'; mkdirSync(OUT, { recursive: true });
const url = `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=Garen&blue=Garen,LeeSin,Ahri,Jinx,Braum&red=Darius,XinZhao,Lux,Caitlyn,Soraka&seed=1&sum=default&capture`;
const S = await session('i16l', url); const { p, G } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 12; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
await G('G.ff(85)');
const run = async (n: number) => { for (let i = 0; i < n; i++) await G('(G.step(1/30), 0)'); };
const shot = async (k: string) => { for (let i = 0; i < 6; i++) { await G('(G.step(0), 0)'); await sleep(300); } return p.screenshot({ timeout: 180000, path: `${OUT}/${SCENE}_${TAG}_${k}.png` }); };
const PRE = `const W = G.world, P = G.player, J = W.jungle, M = G.match; const put = (u, x, z) => { u.x = u.px = x; u.z = u.pz = z; u.path = []; u.dest = null; u.target = null; };
  const enemy = (i) => W.champions(200)[i]; const look = (x, z, d) => { G.cam.locked = false; G.cam.dist = d; G.lookAt(x, z); };`;
const info: Record<string, unknown> = { port: PORT, tag: TAG, scene: SCENE, url };
const ofxStats = `(G.ofx ? G.ofx.stats() : null)`;
if (SCENE === 'plating' || SCENE === 'inner') {
  const sub = SCENE === 'plating' ? 'outer' : 'inner';
  info.setup = await G(`(() => { ${PRE} const t = W.units.filter(u => u.kind === 'turret' && u.team === 200 && u.sub === '${sub}' && u.laneName === 'mid')[0]; for (const o of t.prereq ?? []) { if (o.alive) W.kill(o, P); } put(P, t.x - 380, t.z + 380); P.invuln = true; window.__T = t; const g0 = P.gold;
    let n = 0; while (t.hp > t.maxHp * 0.55 && n++ < 2000) W.damage(P, t, 60, 'true'); return { turret: t.name, sub: t.sub, g0: Math.round(g0), hp: Math.round(t.hp), max: t.maxHp, plates: t.ai.plates ?? null }; })()`);
  await G(`(() => { ${PRE} look(window.__T.x - 150, window.__T.z + 150, 1900); return 0; })()`); await run(2); await shot('break');
  await run(40); await shot('settled');
  info.after = await G(`(() => { const t = window.__T, P = G.player; return { plates: t.ai.plates ?? null, bulwark: t.ai.bulwark ?? null, bonusArmor: t.bonusArmor, gold: Math.round(P.gold), hpPct: +(t.hp / t.maxHp).toFixed(3), ofx: ${ofxStats}, ofxLog: G.ofx ? G.ofx.log : null }; })()`);
}
if (SCENE === 'platefall') {
  info.setup = await G(`(() => { ${PRE} if (W.plating && 'fallAt' in W.plating) W.plating.fallAt = 840; const t = W.units.filter(u => u.kind === 'turret' && u.team === 200 && u.sub === 'outer' && u.laneName === 'mid')[0]; window.__T = t; put(P, t.x - 380, t.z + 380); P.invuln = true; W.time = 839; return { fallAt: W.plating?.fallAt ?? null, plates: t.ai.plates ?? null }; })()`);
  await G(`(() => { ${PRE} look(window.__T.x - 150, window.__T.z + 150, 1900); return 0; })()`); await run(40); await shot('fall');
  info.after = await G(`(() => { const W = G.world; return { time: +W.time.toFixed(2), plates: W.units.filter(u => u.kind === 'turret' && u.ai.plates !== undefined).map(u => u.ai.plates), ofxLog: G.ofx ? G.ofx.log : null, announcer: (G.announcer?.log ?? null) }; })()`);
}
if (SCENE === 'soul') {
  // 蓝方玩家（Garen）在中路河道打红方 3 个英雄：依次换龙魂触发
  info.setup = await G(`(() => { ${PRE} const X = 7400, Z = 7400; for (const c of W.champions()) put(c, c.team === 100 ? 1500 : 13000, c.team === 100 ? 1500 : 13000); put(P, X - 250, Z); P.invuln = true;
    for (let i = 0; i < 3; i++) { const e = enemy(i); put(e, X + i * 160, Z + (i % 2 ? 140 : -60)); e.invuln = false; } window.__E = [enemy(0), enemy(1), enemy(2)]; return { X, Z, soulApi: !!J?.soul }; })()`);
  await G(`(() => { ${PRE} look(7400, 7400, 1500); return 0; })()`);
  const fire = async (soul: string, pre = '') => G(`(() => { ${PRE} J.soul[100] = '${soul}'; P.ai.fireSoulCd = 0; P.ai.hexSoulCd = 0; P.ai.oceanHot = undefined; ${pre} W.damage(P, window.__E[0], 30, 'physical'); return W.events.filter(e => e.t === 'riftFx').map(e => e.ev + ':' + (e.n ?? '')); })()`);
  info.fire = await fire('fire'); await run(3); await shot('fire');
  await run(25); info.hex = await fire('hextech'); await run(2); await shot('hex');
  await run(25); info.water = await fire('water'); await run(20); await shot('water');
  info.earth = await G(`(() => { ${PRE} J.soul[100] = 'earth'; P.ai.soulHurtAt = -99; return 0; })()`); await run(4); info.earthShield = await G(`G.player.buffs.some(b => b.kind === 'shield' && b.data?.soul === 'earth')`); await shot('earth');
  info.chem = await G(`(() => { ${PRE} P.buffs = P.buffs.filter(b => b.data?.soul !== 'earth'); J.soul[100] = 'chemtech'; P.hp = P.maxHp * 0.4; return 0; })()`); await run(6); await shot('chem');
  info.air = await G(`(() => { ${PRE} J.soul[100] = 'air'; P.ai.airSoulCd = 0; J.onCast(W, P, 'R'); return W.events.filter(e => e.t === 'riftFx').map(e => e.ev); })()`); await run(10); await shot('air');
  info.after = await G(`({ ofx: ${ofxStats}, ofxLog: G.ofx ? G.ofx.log : null })`);
}
if (SCENE === 'elder') {
  info.setup = await G(`(() => { ${PRE} const X = 7400, Z = 7400; for (const c of W.champions()) put(c, c.team === 100 ? 1500 : 13000, c.team === 100 ? 1500 : 13000); put(P, X - 250, Z); P.invuln = true; J.soul[100] = null;
    for (let i = 0; i < 2; i++) { const e = enemy(i); put(e, X + i * 220, Z + i * 120); } window.__E = [enemy(0), enemy(1)]; J.giveBuff(W, P, 'elder', 150); return { elder: P.buffs.some(b => b.data?.type === 'elder') }; })()`);
  await G(`(() => { ${PRE} look(7450, 7450, 1400); return 0; })()`);
  info.burn = await G(`(() => { ${PRE} const e = window.__E[0]; e.hp = e.maxHp; e.ai.elderBurnCd = 0; W.damage(P, e, 30, 'physical'); return { ev: W.events.filter(x => x.t === 'riftFx').map(x => x.ev), hp: Math.round(e.hp) }; })()`); await run(30); await shot('burn');
  info.exec = await G(`(() => { ${PRE} const e = window.__E[1]; e.hp = e.maxHp * 0.15; e.ai.elderBurnCd = 99999; W.damage(P, e, 1, 'true'); return { ev: W.events.filter(x => x.t === 'riftFx').map(x => x.ev), alive: e.alive, hp: e.hp }; })()`); await run(5); await shot('exec');
  info.after = await G(`({ ofx: ${ofxStats}, ofxLog: G.ofx ? G.ofx.log : null })`);
}
if (SCENE === 'baron') {
  info.setup = await G(`(() => { ${PRE} W.time = 1500; const all = W.units.filter(u => u.kind === 'minion' && u.team === 100 && u.alive); const m = all.filter(u => u.sub === 'melee').sort((a, b) => Math.abs(a.x - a.z) - Math.abs(b.x - b.z))[0] ?? all[0]; const ms = m ? all.filter(u => Math.hypot(u.x - m.x, u.z - m.z) < 900) : []; if (!m) return { minions: 0 };
    for (const c of W.champions()) put(c, c.team === 100 ? 1500 : 13000, c.team === 100 ? 1500 : 13000); put(P, m.x - 250, m.z + 250); P.invuln = true; window.__M = m;
    J.giveBuff(W, P, 'baron', 180, { ad: 19, ap: 32, k: 0.25, dr: 0.54 }); W.champStats(P); return { minions: ms.length, melee: m.sub, r0: ms.map(u => u.sub + ':' + u.range) }; })()`);
  await G(`(() => { ${PRE} look(window.__M.x, window.__M.z, 1500); return 0; })()`); await run(20); await shot('minions');
  info.minions = await G(`(() => { const W = G.world; return W.units.filter(u => u.kind === 'minion' && u.team === 100 && u.alive && Math.hypot(u.x - window.__M.x, u.z - window.__M.z) < 1200).map(u => ({ sub: u.sub, range: u.range, emp: !!u.ai.baronEmp, minMs: Math.round(u.minMs ?? 0), scale: G.ofx?.sizeOf ? G.ofx.sizeOf(u) : null })); })()`);
  info.recall = await G(`(() => { ${PRE} for (const c of W.champions()) if (c !== P) put(c, c.team === 100 ? 1500 : 13000, c.team === 100 ? 1500 : 13000); P.target = null; const r = W.recall ? W.recall.start(P) : 'none'; const st = W.recall?.state(P); return { r, dur: st ? +(st.endAt - st.startAt).toFixed(2) : null }; })()`);
  await G(`(() => { ${PRE} look(P.x, P.z, 1200); return 0; })()`); await run(45); await shot('recall');
  info.after = await G(`({ ofx: ${ofxStats}, ofxLog: G.ofx ? G.ofx.log : null })`);
}
if (SCENE === 'crab') {
  // B6：蓝方玩家杀河蟹 → 视野脉冲 + 神龛；然后站上神龛拿移速
  info.setup = await G(`(() => { ${PRE} const c = J.camps.find(c => c.def.kind === 'crab'); window.__C = c; for (const o of W.champions()) put(o, o.team === 100 ? 1500 : 13000, o.team === 100 ? 1500 : 13000);
    if (W.time < (c.def.first ?? 200)) W.time = c.def.first ?? 200; return { camp: c.def.id, pos: c.def.position, first: c.def.first }; })()`);
  await run(30);
  info.kill = await G(`(() => { ${PRE} const c = window.__C; const cu = c.units.find(u => u.alive); if (!cu) return { crab: null }; put(P, cu.x - 200, cu.z); P.invuln = true; P.ai.dealtAt = -99; W.damage(P, cu, 1e6, 'true');
    return { crabDead: !cu.alive, shrines: J.shrines.map(s => ({ team: s.team, x: s.x, z: s.z, left: +(s.until - W.time).toFixed(1) })), reveal: W.reveals.filter(r => r.team === 100 && r.r === 900).length }; })()`);
  await G(`(() => { ${PRE} const [x, z] = window.__C.def.position; look(x, z, 1700); return 0; })()`); await run(12); await shot('kill');
  await G(`(() => { ${PRE} const [x, z] = window.__C.def.position; put(P, x + 120, z); P.ai.dealtAt = -99; return 0; })()`); await run(60); await shot('shrine');
  info.after = await G(`(() => { ${PRE} return { ms: P.buffs.filter(b => b.kind === 'ms').map(b => ({ amount: b.amount, shrine: !!b.data?.shrine })), shrines: J.shrines.length, ofx: ${ofxStats}, ofxLog: G.ofx ? G.ofx.log : null }; })()`);
}
if (SCENE === 'pads') {
  // B16：开局 8 个守卫台 → 蓝方插饰品眼到守卫台旁 200（吸附成超级守卫）→ 第二条小龙后多 4 个
  info.setup = await G(`(() => { ${PRE} for (const o of W.champions()) put(o, o.team === 100 ? 1500 : 13000, o.team === 100 ? 1500 : 13000);
    const act = W.wards.faePadsActive(); const pad = act.slice().sort((a, b) => (a[0] + a[1]) - (b[0] + b[1]))[0]; window.__P = pad; put(P, pad[0] - 250, pad[1]); P.invuln = true;
    return { all: W.faePads.length, active: act.length, pad }; })()`);
  await G(`(() => { ${PRE} look(window.__P[0], window.__P[1], 1300); return 0; })()`); await run(20); await shot('empty');
  info.place = await G(`(() => { ${PRE} const s = W.wards.trinketState(P); s.slot = 'yellow'; s.charges = Math.max(1, s.charges); s.placeCd = 0; const pad = window.__P; const wd = W.wards.placeWard(P, 'yellow', pad[0] + 150, pad[1] + 100);
    return wd ? { at: [Math.round(wd.x), Math.round(wd.z)], faePad: wd.ai.faePad ?? null, sight: wd.ai.sight, regionReveal: W.reveals.filter(r => r.r === 1100).length } : null; })()`);
  await run(8); await shot('ward'); await run(40); await shot('ward_settled');
  info.late = await G(`(() => { ${PRE} J.dragons[100] = ['fire']; J.dragons[200] = ['water']; const act = W.wards.faePadsActive(); const late = act.find(p => [[12963, 5903], [5295, 13022], [9270, 2148], [2337, 9714]].some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 50)); window.__L = late; look(late[0], late[1], 1300); return { active: act.length, late }; })()`);
  await run(40); await shot('late');
  info.after = await G(`({ pads: G.ofx?.padStats ? G.ofx.padStats() : null, ofxLog: G.ofx ? G.ofx.log : null })`);
}
if (SCENE === 'crabbody') {
  // B6 剩余：首轮河蟹（体型 0.87 / 155 移速）→ 打一下逃跑 → 20:00 虚空化 → 击杀虚空视野
  info.setup = await G(`(() => { ${PRE} const c = J.camps.find(c => c.def.kind === 'crab'); window.__C = c; for (const o of W.champions()) put(o, o.team === 100 ? 1500 : 13000, o.team === 100 ? 1500 : 13000);
    if (W.time < (c.def.first ?? 175)) W.time = c.def.first ?? 175; return { camp: c.def.id, pos: c.def.position }; })()`);
  await run(30);
  info.spawn = await G(`(() => { ${PRE} const cu = window.__C.units.find(u => u.alive); window.__U = cu; put(P, cu.x - 260, cu.z); P.invuln = true; return { hp: Math.round(cu.maxHp), ms: cu.ms, moveSpeed: Math.round(cu.moveSpeed), size: cu.ai.sizeMul ?? null, first: cu.ai.firstCrab ?? null, viewSize: G.ofx?.sizeOf ? G.ofx.sizeOf(cu) : null }; })()`);
  await G(`(() => { ${PRE} look(window.__U.x, window.__U.z, 1200); return 0; })()`); await run(10); await shot('first');
  info.hit = await G(`(() => { ${PRE} const cu = window.__U; const x0 = cu.x, z0 = cu.z; W.damage(P, cu, 20, 'physical'); window.__X = [x0, z0]; return { ms: cu.ms, fleeFrom: cu.ai.fleeFrom ? cu.ai.fleeFrom.name : null }; })()`);
  await run(45); info.fled = await G(`(() => { const cu = window.__U, P = G.player; return { moved: Math.round(Math.hypot(cu.x - window.__X[0], cu.z - window.__X[1])), distFromP: Math.round(Math.hypot(cu.x - P.x, cu.z - P.z)), moveSpeed: Math.round(cu.moveSpeed) }; })()`); await shot('flee');
  info.void = await G(`(() => { ${PRE} W.time = 1201; return 0; })()`); await run(10);
  info.voidState = await G(`(() => { const cu = window.__U; return { alive: cu.alive, voidborn: cu.ai.voidborn ?? null, size: cu.ai.sizeMul ?? null, viewSize: G.ofx?.sizeOf ? G.ofx.sizeOf(cu) : null }; })()`);
  await G(`(() => { ${PRE} look(window.__U.x, window.__U.z, 1200); return 0; })()`); await shot('voidborn');
  info.kill = await G(`(() => { ${PRE} const cu = window.__U; put(P, cu.x - 200, cu.z); W.damage(P, cu, 1e6, 'true'); return { dead: !cu.alive, pulses: J.voidPulses ? J.voidPulses.length : null }; })()`);
  await G(`(() => { ${PRE} look(window.__U.x, window.__U.z, 2600); return 0; })()`); await run(30); await shot('voidkill');
  info.after = await G(`({ ofx: ${ofxStats}, ofxLog: G.ofx ? G.ofx.log : null, reveals: G.world.reveals.map(r => ({ team: r.team, r: Math.round(r.r) })) })`);
}
if (SCENE === 'plants') {
  // B8：植物。1:26 内圈爆炸果花苞 → 7:00 三种都长成 → 打蜜糖果（5 个果子）→ 打爆炸果（击飞）→ 打净化果（花粉锥显形）
  const PS = `(G.ofx && G.ofx.plantStats ? G.ofx.plantStats(G.world) : null)`;
  const near = (type: string, x: number, z: number) => `(W.plants ? W.plants.plants.filter(u => u.alive && u.ai.plant === '${type}').sort((a, b) => Math.hypot(a.x - ${x}, a.z - ${z}) - Math.hypot(b.x - ${x}, b.z - ${z}))[0] : null)`;
  info.setup = await G(`(() => { ${PRE} for (const o of W.champions()) put(o, o.team === 100 ? 1500 : 13000, o.team === 100 ? 1500 : 13000); P.invuln = true; if (W.time < 86) W.time = 86; return { time: W.time, hasPlants: !!W.plants }; })()`);
  await run(10);
  info.bud = await G(`(() => { ${PRE} const b = ${near('blast', 4950, 8300)}; window.__B = b; const x = b ? b.x : 4950, z = b ? b.z : 8300; put(P, x - 250, z - 150); look(x, z, 1100); return { plants: ${PS}, b: b ? { spot: b.ai.spot, invuln: b.invuln } : null }; })()`);
  await run(5); await shot('bud');
  await G(`(() => { ${PRE} W.time = 420; return 0; })()`); await run(5); await G(`(() => { ${PRE} W.time += 61; return 0; })()`); await run(5);
  info.grown = await G(`(() => { ${PRE} const h = ${near('honey', 5200, 9300)}; window.__H = h; const x = h ? h.x : 5200, z = h ? h.z : 9300; put(P, x - 200, z); look(x, z, 1100); return { time: +W.time.toFixed(1), plants: ${PS}, h: h ? { spot: h.ai.spot, invuln: h.invuln } : null }; })()`);
  await run(5); await shot('grown');
  info.honey = await G(`(() => { ${PRE} const h = window.__H; const hp0 = P.hp; if (h) W.damage(P, h, 5, 'physical', true); return { alive: h ? h.alive : null, fruits: W.plants ? W.plants.fruits.map(f => [Math.round(f.x), Math.round(f.z)]) : null }; })()`);
  await run(10); await shot('honey');
  info.blast = await G(`(() => { ${PRE} const b = window.__B; if (!b) return null; const e = enemy(0); put(P, b.x - 200, b.z - 100); put(e, b.x + 120, b.z + 60); e.invuln = true; look(b.x + 300, b.z, 1600); const p0 = [Math.round(P.x), Math.round(P.z)]; W.damage(P, b, 5, 'physical', true); return { alive: b.alive, pDash: P.dash ? [Math.round(P.dash.tx), Math.round(P.dash.tz)] : null, eDash: e.dash ? [Math.round(e.dash.tx), Math.round(e.dash.tz)] : null, p0 }; })()`);
  await run(12); await shot('blast');
  await run(40); info.blastEnd = await G(`(() => { const P = G.player; return { p: [Math.round(P.x), Math.round(P.z)] }; })()`);
  info.scryer = await G(`(() => { ${PRE} const s = ${near('scryer', 6000, 8300)}; if (!s) return null; window.__S = s; const e = enemy(1); P.dash = null; P.buffs = []; put(P, s.x - 220, s.z); put(e, s.x + 700, s.z + 80); e.invuln = true; look(s.x + 400, s.z, 2400); const v0 = e.visible[100]; W.damage(P, s, 5, 'physical', true); return { spot: s.ai.spot, alive: s.alive, enemyVisibleBefore: v0, reveals: W.reveals.filter(r => r.team === 100).length }; })()`);
  await run(8); info.scryerAfter = await G(`(() => { const W = G.world; return { enemyVisible: W.champions(200)[1].visible[100], reveals: W.reveals.filter(r => r.team === 100 && r.r === 60).map(r => +(r.until - W.time).toFixed(2)) }; })()`); await shot('scryer');
  info.after = await G(`({ plants: ${PS}, ofx: ${ofxStats}, ofxLog: G.ofx ? G.ofx.log : null })`);
}
writeFileSync(`${OUT}/${SCENE}_${TAG}_info.json`, JSON.stringify(info, null, 1));
console.log(JSON.stringify(info).slice(0, 3000));
await S.e.ctx.browser()?.close().catch(() => {}); process.exit(0);
