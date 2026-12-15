/**
 * 联机第 ② 步：便宜的模拟状态哈希（锁步联机时各端每秒对比一次；回放校验工具逐秒对比）。
 *
 * 取的字段：对局时间、胜负、随机数状态、波次；每个单位的编号 / 存活 / 坐标 / 朝向 / 血 / 蓝 / 金币 / 经验 / 等级 / 技能点 /
 * 各技能等级与冷却 / 装备 / buff 数 / 普攻计时 / 目标编号；每个弹道的编号和坐标。
 * 数字按 float64 的原始位参与（不取整），所以只要有一位不同就会变——这正是锁步需要的「完全一致」判定。
 * 算法：两路 32 位 FNV-1a（不同初值）拼成 16 位十六进制。不是密码学哈希，只用来发现分叉。
 * 只读，不改任何状态；每次约几百个数，一秒算一次的开销可以忽略。
 * gap 召唤师技能：开局参数带了非空召唤师技能装配（Summoners.hasLoadout）时，末尾追加每个英雄的两格（技能名 / 层数 / 冷却 / 充能时刻）
 * 和施放后才会出现的状态（幽灵穿人截止、净化韧性截止、治疗衰减截止）。没带或全空 → 一个数都不多算，哈希与旧版逐位相同。
 */
import type { World } from './world';

const f64 = new Float64Array(1); const u32 = new Uint32Array(f64.buffer);

export class Hasher {
  private a = 0x811c9dc5 | 0; private b = 0x050c5d1f | 0;
  private word(x: number) {
    for (let k = 0; k < 4; k++) { const byte = (x >>> (k * 8)) & 0xff; this.a = Math.imul(this.a ^ byte, 0x01000193); this.b = Math.imul(this.b ^ byte, 0x01000193); }
    this.b = Math.imul(this.b ^ (this.b >>> 15), 0x2c1b3c6d); // 第二路多搅一下，免得两路只差初值
  }
  num(v: number) { f64[0] = v; this.word(u32[0]); this.word(u32[1]); return this; }
  int(v: number) { this.word(v | 0); return this; }
  str(s: string) { this.int(s.length); for (let i = 0; i < s.length; i++) this.word(s.charCodeAt(i)); return this; }
  hex() { return (this.a >>> 0).toString(16).padStart(8, '0') + (this.b >>> 0).toString(16).padStart(8, '0'); }
}

export function stateHash(w: World): string {
  const h = new Hasher();
  h.num(w.time).int(w.winner ?? 0).int(w.rng.state).int(w.waveNo).num(w.nextWaveAt).int(w.units.length).int(w.projectiles.length);
  for (const u of w.units) {
    h.int(u.id).int(u.alive ? 1 : 0).num(u.x).num(u.z).num(u.face).num(u.hp).num(u.mp).num(u.atkTimer).int(u.buffs.length).int(u.target ? u.target.id : 0);
    if (u.kind === 'champion') {
      h.num(u.gold).num(u.xp).int(u.level).int(u.points).int(u.k).int(u.d).int(u.a).int(u.cs);
      for (const s of u.spells) h.int(s.rank).num(s.cd);
      h.int(u.items.length); for (const id of u.items) h.str(id);
    }
  }
  for (const p of w.projectiles) h.int(p.id).num(p.x).num(p.z).int(p.alive ? 1 : 0);
  const sm = w.summoners;
  if (sm && sm.hasLoadout()) for (const u of w.units) {
    if (u.kind !== 'champion') continue; const ss = sm.slots(u); h.int(u.id).int(ss.length);
    for (const s of ss) h.str(s.id).int(s.ammo).num(s.cd).num(s.rechargeAt ?? -1);
    h.num(u.ghostUntil).num(u.ai.sumTen?.until ?? 0).num(u.ai.sumHealDebuffUntil ?? 0);
  }
  const rt = w.riftTerrain; // gaps B9：只峡谷有（大乱斗一个数都不多算）
  if (rt) h.str(rt.element ?? '').num(rt.at).int(rt.applied ? 1 : 0).int(rt.cellsChanged);
  if (rt?.R.infernal) h.str('infernal'); // 第 2 阶段炼狱残留层开关：默认关时一个数都不多算
  if (rt?.fx.started) { const f = rt.fx; h.str(f.started ?? '').int(f.zones.length).int(f.cloudTicks).int(f.gates.length).num(f.gatesOpenAt).int(f.gateUses).int(f.gateInterrupts).int(f.mutated ? 1 : 0); // gaps B9 第 2 阶段：元素玩法（未生效时一个数都不多算）
    for (const [k, v] of [...f.readyAt].sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))) h.str(k).num(v);
    for (const x of f.usersForHash()) h.int(x.id).str(x.phase).int(x.gate).num(x.until); }
  return h.hex();
}
