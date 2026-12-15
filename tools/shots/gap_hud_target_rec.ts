// 第 6 项第 3 批：目标框录像 + 关键帧。大乱斗：英雄（悬停 / 选中）、小兵、塔；峡谷：野怪（悬停 / 选中）、塔。
// 用法：npx tsx tools/shots/gap_hud_target_rec.ts [输出目录]
import { mkdirSync } from 'node:fs';
import { open, type Rec } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/hud/3_target';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const HEAL = '(() => { const P = G.player; if (P.alive) P.hp = P.maxHp; })()'; // 演示：每帧给自己回满血（代码里没有这段逻辑）
const near = (cond: string) => `G.world.units.filter(u => u.alive && u !== G.player && G.world.isVisibleTo(u, G.player.team) && (${cond})).sort((a, b) => Math.hypot(a.x - G.player.x, a.z - G.player.z) - Math.hypot(b.x - G.player.x, b.z - G.player.z))`;
async function hoverOn(R: Rec, cond: string): Promise<number | null> {
  const ids: number[] = await R.G(`${near(cond)}.slice(0, 8).map(u => u.id)`);
  for (const id of ids) {
    const U = `G.world.units.find(u => u.id === ${id})`;
    await R.G(`(() => { const u = ${U}; G.lookAt(u.x, u.z); })()`); await R.G(HEAL + ';G.step(1/30)');
    for (let k = 0; k < 6; k++) { const sc = await R.G(`(() => { const u = ${U}; return u ? window.__gap7.screenOf(u) : null; })()`); if (!sc) break; await R.p.mouse.move(sc[0], sc[1]); await R.G(HEAL + ';G.step(1/30)'); if (await R.G(`window.__gap7.selIn.hover?.id === ${id}`)) return id; }
  }
  return null;
}
async function follow(R: Rec, id: number, n: number) { for (let i = 0; i < n; i++) { const sc = await R.G(`(() => { const u = G.world.units.find(u => u.id === ${id}); return u ? window.__gap7.screenOf(u) : null; })()`); if (sc) await R.p.mouse.move(sc[0], sc[1]); await R.frame(HEAL); } }
const log: any[] = [];
async function seg(R: Rec, cond: string, name: string, cap: string, select = false) {
  const id = await hoverOn(R, cond); if (id === null) { console.log('缺', name); log.push({ name, missing: true }); return; }
  R.cap(cap, 1.8); await follow(R, id, 18); await R.snap(`${OUT}/keyframes/${name}.png`);
  const info = await R.G(`(() => { const u = G.world.units.find(u => u.id === ${id}); return { id: u.id, kind: u.kind, sub: u.sub, team: u.team, name: u.name }; })()`); log.push({ name, ...info }); console.log(name, JSON.stringify(info));
  await follow(R, id, 24);
  if (select) { await R.p.mouse.down(); await R.p.mouse.up(); await R.p.mouse.move(1150, 200); R.cap(cap.replace('悬停', '左键选中') + '（指针已挪开）', 1.6); await R.hold(0.5, HEAL); await R.snap(`${OUT}/keyframes/${name}_selected.png`); await R.hold(1.0, HEAL); }
}
// 大乱斗
{
  const R = await open('capture=1&champ=Ezreal&map=map12&fog=0&seed=1', '/tmp/gap_tf_rec_aram');
  await R.G('window.dispatchEvent(new KeyboardEvent("keydown", { key: "y" }))');
  await R.p.mouse.move(1150, 200); R.cap('没有目标：目标框隐藏', 1.2); await R.hold(1.0, HEAL); await R.snap(`${OUT}/keyframes/a0_none.png`);
  await seg(R, "u.kind === 'champion' && u.team === G.player.team", 'a1_ally_champion', '悬停友方英雄：绿血条、蓝条、属性、7 格装备', true);
  await R.G('G.ff(66)');
  for (let i = 0; i < 60; i++) { const d = await R.G(`(() => { const m = ${near("u.kind === 'minion' && u.team !== G.player.team")}[0]; if (!m) return 1e9; G.world.cmdMove(G.player, m.x, m.z); return Math.hypot(m.x - G.player.x, m.z - G.player.z); })()`); if (d < 800) break; await R.G('G.ff(0.25)'); }
  await R.G('G.world.cmdStop(G.player)');
  await seg(R, "u.kind === 'minion' && u.team !== G.player.team", 'a2_enemy_minion', '悬停敌方小兵：红血条，无装备 / 补刀 / 战绩', true);
  await seg(R, "u.kind === 'minion' && u.team === G.player.team", 'a3_ally_minion', '悬停友方小兵：绿血条');
  await seg(R, "u.kind === 'turret'", 'a4_turret', '悬停防御塔：血量数字，不显示镀层');
  await seg(R, "u.kind === 'champion' && u.team !== G.player.team", 'a5_enemy_champion', '悬停敌方英雄：红血条');
  await R.finish(`${OUT}/target_aram.mp4`, false); await R.b.close();
}
// 峡谷
{
  const R = await open('capture=1&champ=Ezreal&map=map11&fog=0&seed=1&role=jungle', '/tmp/gap_tf_rec_rift');
  await R.G('window.dispatchEvent(new KeyboardEvent("keydown", { key: "y" }))');
  await R.G('G.ff(92)');
  // 走到最近的野怪营地
  for (let i = 0; i < 120; i++) { const d = await R.G(`(() => { const m = G.world.units.filter(u => u.alive && u.kind === 'monster').sort((a, b) => Math.hypot(a.x - G.player.x, a.z - G.player.z) - Math.hypot(b.x - G.player.x, b.z - G.player.z))[0]; if (!m) return 1e9; G.world.cmdMove(G.player, m.x, m.z); return Math.hypot(m.x - G.player.x, m.z - G.player.z); })()`); if (d < 700) break; await R.G('G.ff(0.25)'); }
  await R.G('G.world.cmdStop(G.player)');
  await seg(R, "u.kind === 'monster' && /blue|red/i.test(u.sub || u.name)", 'r1_monster_large', '峡谷：悬停野怪（buff 怪）：头像缺口留空', true);
  await seg(R, "u.kind === 'monster'", 'r2_monster', '峡谷：悬停野怪');
  await seg(R, "u.kind === 'champion' && u.team === G.player.team", 'r3_ally_champion', '峡谷：悬停友方英雄');
  await R.finish(`${OUT}/target_rift.mp4`, false); await R.b.close();
}
import { writeFileSync } from 'node:fs';
writeFileSync(`${OUT}/target_rec.log.json`, JSON.stringify(log, null, 1));
console.log('rec done');
