// M5 塔攻击对照场景（m5_tower_attack.ts 和 m5_bloom.ts 共用）：钉住单位（每个模拟步后放回原位、血量回满），不改模拟代码。
/** dur 与原版录像对应片段等长（0–7s / 8–24s / 25–34s） */
export type Case = { id: string; turretTeam: 100 | 200; target: 'minion' | 'player' | 'enemyChamp'; dur: number; dist: number };
export const CASES: Case[] = [
  { id: 'minion_blue', turretTeam: 100, target: 'minion', dur: 7, dist: 1700 },
  { id: 'heat_red', turretTeam: 200, target: 'player', dur: 16, dist: 1700 },
  { id: 'champ_blue', turretTeam: 100, target: 'enemyChamp', dur: 9, dist: 1700 },
];
export const SETUP = (c: Case) => `(() => {
  const W = G.world; const tu = W.units.find(u => u.kind === 'turret' && u.team === ${c.turretTeam} && u.alive && u.sub !== 'shrine');
  const foe = ${c.turretTeam} === 100 ? 200 : 100; const ang = Math.atan2(W.nexus[foe].z - tu.z, W.nexus[foe].x - tu.x);
  const at = (d, side) => [tu.x + Math.cos(ang) * d - Math.sin(ang) * side, tu.z + Math.sin(ang) * d + Math.cos(ang) * side];
  const champs = W.units.filter(u => u.kind === 'champion');
  const pins = champs.map(u => ({ u, x: u.x, z: u.z }));
  const pin = (u, p) => { const q = pins.find(q => q.u === u); if (q) { q.x = p[0]; q.z = p[1]; q.hp = true; } else pins.push({ u, x: p[0], z: p[1], hp: true }); };
  ${c.target === 'player' ? 'pin(G.player, at(500, 0));' : ''}
  ${c.target === 'enemyChamp' ? 'pin(champs.find(u => u.team === foe), at(500, 0));' : ''}
  ${c.target === 'minion' ? `for (const [t, d, s] of [['melee', 450, -80], ['melee', 480, 90], ['ranged', 620, 0]]) { W.spawnMinion(foe, t); pin(W.units[W.units.length - 1], at(d, s)); }` : ''}
  // 每发的模拟时间：出手（弹体生成）/ 命中（attackHit），关键帧按它取
  G.__shots = []; const sp = W.spawnProjectile.bind(W), ah = W.attackHit.bind(W);
  W.spawnProjectile = (o) => { const r = sp(o); if (o.owner?.kind === 'turret') G.__shots.push({ k: 'launch', t: W.time, turret: o.owner.id, target: o.homing?.name, heat: o.owner.heat }); return r; };
  W.attackHit = (u, t) => { if (u.kind === 'turret') G.__shots.push({ k: 'hit', t: W.time, turret: u.id, target: t.name }); return ah(u, t); };
  const st = W.step.bind(W);
  W.step = (dt, th) => { st(dt, th); for (const q of pins) { q.u.x = q.x; q.u.z = q.z; q.u.path = []; q.u.dest = null; if (q.hp && q.u.alive) q.u.hp = q.u.maxHp; } };
  for (const q of pins) { q.u.x = q.x; q.u.z = q.z; q.u.px = q.x; q.u.pz = q.z; }
  G.cam.locked = false; G.cam.dist = ${c.dist}; const m = at(220, 0); G.lookAt(m[0], m[1] + 260);
  return { turret: tu.name, ang };
})()`;
