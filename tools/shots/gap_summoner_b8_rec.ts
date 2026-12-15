// gap 召唤师技能 B8 录屏（带声）：每个召唤师技能施放一次，声音 = gameplay 银行原版事件（截图模式记日志、离线混音），特效 = summoners 包里依赖齐全的系统。
// 演示手段（不是游戏逻辑）：把一名敌方英雄挪到玩家身边当目标、施放前把冷却清零、每帧给双方回满血；施放走 W.summoners.cast（与按键同一入口）。
// 用法：GAP_PORT=4263 npx tsx tools/shots/gap_summoner_b8_rec.ts <输出目录>
import { mkdirSync, writeFileSync } from 'node:fs';
import { open, type Rec } from './gap_lib';
const OUT = process.argv[2] ?? '/tmp/b8rec'; const SUF = process.env.B8_SUFFIX ?? ''; /* B8_SUFFIX=_vfx：只重录有粒子的 3 段，文件名加后缀，不覆盖旧的 */ const ONLY = SUF ? new Set(['ignite_ghost', 'exhaust_snowball', 'teleport']) : null; mkdirSync(`${OUT}/keyframes`, { recursive: true });
const ENEMY = `G.world.units.find(u => u.kind === 'champion' && u.team !== G.player.team)`;
const HEAL = `(() => { for (const u of [G.player, ${ENEMY}]) if (u && u.alive) u.hp = u.maxHp; })()`;
const report: any = { segments: [] };
async function seg(R: Rec, name: string, cap: string, slot: 'D' | 'F', how: 'self' | 'enemy' | 'point', sec = 3, recast = false) {
  const before = await R.G('G.sumFx()?.log.length ?? 0');
  await R.G(`(() => { const P = G.player, e = ${ENEMY}; if ('${how}' === 'enemy' && Math.hypot(e.x - P.x, e.z - P.z) > 450) { e.x = e.px = P.x + 400; e.z = e.pz = P.z; } for (let i = 0; i < 4; i++) { ${HEAL}; G.step(1 / 30); } })()`);
  const r = await R.G(`(() => { const W = G.world, P = G.player, S = W.summoners, s = S.get(P, '${slot}'); if (!s) return 'no slot'; s.cd = 0; s.ammo = Math.max(s.ammo, 1);
    const e = ${ENEMY}; const t = '${how}' === 'enemy' ? e : null; const x = '${how}' === 'point' ? P.x + 300 : (t ? t.x : P.x), z = '${how}' === 'point' ? P.z + 200 : (t ? t.z : P.z);
    const n0 = W.events.length; const ok = S.cast(P, '${slot}', t, x, z); const fail = W.events.slice(n0).find(v => v.t === 'summonerFail'); return { ok, spell: s.id, tier: s.tier, fail: fail?.reason }; })()`);
  R.cap(cap, sec); await R.hold(sec * 0.5, HEAL); await R.snap(`${OUT}/keyframes/${name}${SUF}.png`); await R.hold(sec * 0.5, HEAL);
  if (recast) { await R.G(`G.world.summoners.cast(G.player, '${slot}', null)`); R.cap(cap + '（二段冲刺）', 2); await R.hold(2, HEAL); }
  const fx = await R.G(`(G.sumFx()?.log ?? []).slice(${before}).map(l => ({ system: l.system, played: l.ok }))`);
  report.segments.push({ name, cast: r, fx }); console.log(name, JSON.stringify(r), JSON.stringify(fx));
}
async function setup(R: Rec) {
  await R.G('G.ff(6)');
  await R.G(`(() => { const W = G.world, P = G.player, e = ${ENEMY}; const a = W.nexus[100], b = W.nexus[200]; const cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2;
    for (const [u, dx] of [[P, -250], [e, 250]]) { u.x = u.px = cx + dx; u.z = u.pz = cz; u.path = []; u.dest = null; u.target = null; }
    G.lookAt(cx, cz); })()`);
  await R.G(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'y' }))`);
  await R.G(`(() => { for (let i = 0; i < 10; i++) { ${HEAL}; G.step(1 / 30); } })()`); await R.flush(); // 挪位后先走几帧，让模拟视野更新（点燃 / 虚弱要求目标可见）
}
const run = async (q: string, tag: string, segs: (R: Rec) => Promise<void>) => {
  if (ONLY && !ONLY.has(tag)) return;
  const R = await open(`capture=1&champ=Ezreal&fog=0&seed=1&sumai=0&${q}`, `/tmp/b8rec_${tag}`); await setup(R);
  report.packReady = await R.G('[...(G.sumFx()?.ready ?? [])]');
  await segs(R); const f = await R.finish(`${OUT}/b8_${tag}${SUF}.mp4`, true); report[tag] = { frames: f.frames, mix: f.mix, audio: f.audioLog }; await R.b.close();
};
await run('map=map12&sum=SummonerFlash,SummonerHeal', 'flash_heal', async R => {
  await seg(R, 'flash', '闪现：Play_sfx_SummonerFlash_OnCast（原版没有闪现粒子系统）', 'D', 'point');
  await seg(R, 'heal', '治疗：Play_sfx_SummonerHeal_OnCast（原版 Shared 表没有治疗粒子系统）', 'F', 'self');
});
await run('map=map12&sum=SummonerBarrier,SummonerBoost', 'barrier_cleanse', async R => {
  await seg(R, 'barrier', '屏障：OnCast + OnBuffActivate，护盾结束 OnBuffDeactivate（无粒子系统）', 'D', 'self', 3.5);
  await seg(R, 'cleanse', '净化：Play_sfx_SummonerBoost_OnCast（无粒子系统）', 'F', 'self');
});
await run('map=map12&sum=SummonerDot,SummonerHaste', 'ignite_ghost', async R => {
  await seg(R, 'ignite', '点燃：OnHit + OnBuffActivate，结束 OnBuffDeactivate；粒子 Global_SS_Ignite / _Tick（贴图齐全才播）', 'D', 'enemy', 5.5);
  await seg(R, 'ghost', '幽灵疾步：OnCast + OnBuffActivate；粒子 Global_Haste（贴图齐全才播）', 'F', 'self', 3);
});
await run('map=map12&sum=SummonerExhaust,SummonerSnowball', 'exhaust_snowball', async R => {
  await seg(R, 'exhaust', '虚弱：OnHit + ExhaustSlow_OnBuffActivate；粒子 Global_SS_Exhaust / Global_Slow（贴图齐全才播）', 'D', 'enemy', 3.5);
  await seg(R, 'snowball', '雪球：OnCast + missilelaunch，命中 hit；粒子 Summoner_Snowball_*（贴图齐全才播）', 'F', 'enemy', 1.5, true);
});
await run('map=map11&role=top&sum=SummonerFlash,SummonerTeleport', 'teleport', async R => {
  // 传送目标：最近的己方防御塔
  await R.G(`(() => { const P = G.player; const t = G.world.units.filter(u => u.kind === 'turret' && u.team === P.team && u.alive && u.sub !== 'shrine').sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0]; window.__tpT = t.id; })()`);
  const before = await R.G('G.sumFx()?.log.length ?? 0');
  const r = await R.G(`(() => { const W = G.world, P = G.player, S = W.summoners, s = S.get(P, 'F'); s.cd = 0; const t = W.units.find(u => u.id === window.__tpT); const ok = S.cast(P, 'F', t, t.x, t.z); G.lookAt(t.x, t.z); return { ok, spell: s.id }; })()`);
  R.cap('传送：引导 buffactivate（施法者）+ marker（目标处）；粒子 Teleport_VerticalBeam（目标处）', 4); await R.hold(2, HEAL); await R.snap(`${OUT}/keyframes/teleport_channel${SUF}.png`); await R.hold(2.5, HEAL);
  R.cap('传送到达：Play_sfx_SummonerTeleport_return', 2.5); await R.hold(2.5, HEAL); await R.snap(`${OUT}/keyframes/teleport_arrive${SUF}.png`);
  const fx = await R.G(`(G.sumFx()?.log ?? []).slice(${before}).map(l => ({ system: l.system, played: l.ok }))`); report.segments.push({ name: 'teleport', cast: r, fx }); console.log('teleport', JSON.stringify(r), JSON.stringify(fx));
});
writeFileSync(`${OUT}/b8_rec_report${SUF}.json`, JSON.stringify(report, null, 1));
console.log('rec done');
