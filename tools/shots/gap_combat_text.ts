// gap #1 战斗飘字录屏：大乱斗 t=70s 自动对线（玩家打出的物理伤害、敌方打到玩家的伤害），再用 world.damage 逐类演示
// Physical / Magical / True 与 Enemy* 各一组（演示调用走模拟原本的 damage()，数值照常结算）。最后截 ?combattext=0 对照。
// 用法：npx vite --config .gap_assets/vite.gap.config.mjs & npx tsx tools/shots/gap_combat_text.ts [输出目录]
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/combat_text'; mkdirSync(`${OUT}/keyframes`, { recursive: true });
const Q = 'capture=1&champ=Ezreal&map=map12&fog=0&t=70&seed=1&autoplay=1';
const R = await open(Q, '/tmp/gap_ct_frames');
const { G } = R;
const log: any[] = [];
// 记录本段时间内的 damage 事件（只读，不改模拟）
await G(`(() => { const w = G.world; const o = w.damage.bind(w); window.__dmg = []; w.damage = (s, t, raw, type, a) => { const d = o(s, t, raw, type, a); if (s === G.player || t === G.player) window.__dmg.push({ t: +w.time.toFixed(2), src: s?.name ?? s?.kind ?? null, dst: t.name ?? t.kind, type, dmg: +d.toFixed(2) }); return d; }; })()`);
R.cap('自动对线：玩家打出的伤害（PhysicalDamage 橙色 27px，左右交替飞出、先放大后缩回）', 3.0);
await R.hold(1.5); await R.snap(`${OUT}/keyframes/01_lane_player_damage.png`); await R.hold(1.5);
R.cap('敌方打到玩家身上的伤害（Enemy* 版 19px）；与玩家无关的伤害不显示', 3.0);
await R.hold(3.0);
const near = `(() => { const P = G.player; return G.world.units.filter(u => u.alive && u.team !== P.team && u.kind === 'minion').sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0]; })()`;
const hit = (type: string, mine: boolean, amt: number) => G(`(() => { const P = G.player; const m = ${near}; if (!m) return null; return ${mine} ? G.world.damage(P, m, ${amt}, '${type}') : G.world.damage(m, P, ${amt}, '${type}'); })()`);
for (const [type, name] of [['physical', 'PhysicalDamage'], ['magic', 'MagicalDamage 蓝色'], ['true', 'TrueDamage 白色']] as const) {
  R.cap(`演示：玩家造成 ${name}（连续 3 次，同一目标按 0.2s 排队）`, 1.6);
  for (let i = 0; i < 3; i++) log.push({ demo: type, mine: true, dealt: await hit(type, true, 40 + i * 7) });
  await R.hold(0.35); await R.snap(`${OUT}/keyframes/02_player_${type}.png`); await R.hold(1.25);
}
for (const [type, name] of [['physical', 'EnemyPhysicalDamage'], ['magic', 'EnemyMagicalDamage'], ['true', 'EnemyTrueDamage']] as const) {
  R.cap(`演示：敌方小兵对玩家造成 ${name}`, 1.4);
  for (let i = 0; i < 2; i++) log.push({ demo: type, mine: false, dealt: await hit(type, false, 30 + i * 5) });
  await R.hold(0.35); await R.snap(`${OUT}/keyframes/03_enemy_${type}.png`); await R.hold(1.05);
}
const dmg = await G('window.__dmg');
const r = await R.finish(`${OUT}/combat_text.mp4`);
writeFileSync(`${OUT}/combat_text.log.json`, JSON.stringify({ query: Q, demo: log, damageEvents: dmg, frames: r.frames }, null, 1));
await R.b.close();
const A = await open(Q + '&combattext=0', '/tmp/gap_ct_frames_off');
await A.hold(1.5); await A.snap(`${OUT}/keyframes/04_combattext_off.png`);
await A.b.close();
console.log('done', r.frames, 'damage events', dmg.length);
