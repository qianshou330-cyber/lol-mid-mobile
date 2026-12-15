/**
 * gameplay2 B8：峡谷植物（爆炸果 Blast Cone / 蜜糖果 Honeyfruit / 净化果 Scryer's Bloom）。纯逻辑，不 import three；只在 World.classic 创建，大乱斗没有。
 *
 * 数值来源：
 *  - wad（Shared/Spells，本机 map11 / shared 已导出，见 gaps/gameplay1/rift/wad_objects.txt）：
 *    PlantSpawnData mEffectAmount = [60, 30, 150, …] → 花苞 60 秒、果子留地 30 秒、果子散开半径 150（第三个数的含义是推断）；
 *    PlantHealthPack = [0.06, 5, 2, 0.035, 8, 6, 0.25, −0.35] → 6% 最大法力、5 个果子、3.5% 最大生命、减速 35% × 0.25 秒（2 / 8 / 6 的含义没标签，没用）；
 *    PlantSatchelAreaCheck = [900, 1100, 325, …] → 爆炸半径 325、击飞距离 900（Wiki 也写 325 / 900「估计」）。
 *  - 非 wad 读数（Wiki「Plant」页，2026-12-09 访问）：1 点生命、只能被普攻打掉且不算击杀；蜜糖果回复 max(3.5% 最大生命, 14–116 按等级)；
 *    净化果花粉往攻击者朝向的锥形飞，敌方英雄显形 3 秒、非英雄 12 秒；首刷 / 重刷时间（见 PLANT_WIKI）；每个河道半区最多 2 个蜜糖果、每个象限最多 1 个净化果。
 *  - 推断：刷新点坐标（config/rift_plants.json，本机没有点位数据）、14–116 按等级线性、击飞飞行 1 秒、花粉锥长 1300 / 半角 30°、
 *    果子拾取半径 40 + 英雄半径的一半、5 个果子扇形间隔 0.8 弧度、蜜糖果随时间往线上扩展的节奏、爆炸果不击飞史诗野怪 / 建筑 / 守卫。
 *  - 没做：V26.01 15:00 新增的净化果点位、河蟹吃果子、爆炸果落点指示器；云端 / 炼狱 / 海洋峡谷的额外植物。
 *  - gaps B9 第 2 阶段：化学科技峡谷强化（mutate()，只在 riftElements 锁定化学科技后调用；没调用时所有分支与原来逐字相同）。数值出处见 config/rift_elements.json chemtech。
 */
import { type World, Unit, type Team } from './world';
import type { UnitRecord } from './data';
import { SimRng } from './rng';
import { dhypot, datan2, dcos, dsin } from './dmath';
import cfg from '../../../config/rift_plants.json';

export type PlantType = 'blast' | 'honey' | 'scryer';
export const PLANT_WAD = { bud: 60, fruitLife: 30, fruitSpread: 150, honeyMana: 0.06, fruits: 5, honeyHpPct: 0.035, honeySlow: 0.35, honeySlowDur: 0.25, blastR: 325, blastDist: 900 };
export const PLANT_WIKI = {
  honeyFlat: [14, 116], champReveal: 3, otherReveal: 12, radius: 80,
  first: { blastInner: [75, 85], blastOuter: [540, 570], honey: [360, 390], scryer: [180, 210] } as Record<string, [number, number]>,
  respawn: { blastInner: [300, 420], blastOuter: [330, 390], honey: [330, 420], scryer: [300, 390] } as Record<string, [number, number]>,
  maxHoneyPerHalf: 2,
};
export const PLANT_GUESS = { airTime: 1, coneLen: 1300, coneHalf: Math.PI / 6, pickR: 40, honeyOrderAt: [0, 900, 1500] };

type Spot = { id: string; type: PlantType; pos: [number, number]; q?: number; ring?: string; h?: string; order?: number; side?: boolean };
type Slot = { key: string; type: PlantType; spots: Spot[]; nextAt: number | null; timing: string };
export interface Fruit { x: number; z: number; until: number; id: number }

const rec = (): UnitRecord => ({ hp: 1, hpRegen: 0, ad: 0, armor: 0, mr: 0, moveSpeed: 0, range: 0, attackSpeed: 0.625, attackSpeedRatio: 0.625, attackCastTime: null, attackCastOffset: 0,
  gold: 0, xp: 0, radius: PLANT_WIKI.radius, healthBarHeight: 60, selectionHeight: 60, tags: 'Plant' } as UnitRecord);

export class Plants {
  readonly rng: SimRng; // 独立随机数（不动 w.rng 的序列）
  slots: Slot[] = [];
  plants: Unit[] = [];
  fruits: Fruit[] = [];
  private fid = 0;
  /** 显形：跟着单位走的小视野（每帧挪位置） */
  private tags: { u: Unit; rv: { team: Team; x: number; z: number; r: number; until: number } }[] = [];
  log: { t: number; ev: string; type?: PlantType; id?: string; n?: number }[] = [];
  /** gaps B9 第 2 阶段：化学科技强化配置（null = 普通植物） */
  mutation: any = null;
  constructor(public w: World) {
    this.rng = new SimRng(0x5eed + 7919);
    const snap = (p: [number, number]): [number, number] => { if (w.nav.walkable(p[0], p[1])) return p; const i = w.nav.nearestWalkable(p[0], p[1], 20); if (i < 0) return p; const c = w.nav.center(i); return [c[0], c[1]]; };
    const mk = (type: PlantType, s: any): Spot => ({ ...s, type, pos: snap(s.pos) });
    for (const s of (cfg as any).blast) this.slots.push({ key: s.id, type: 'blast', spots: [mk('blast', s)], nextAt: this.rand(PLANT_WIKI.first[s.ring === 'inner' ? 'blastInner' : 'blastOuter']), timing: s.ring === 'inner' ? 'blastInner' : 'blastOuter' });
    for (const h of ['top', 'bot']) this.slots.push({ key: 'honey_' + h, type: 'honey', spots: (cfg as any).honey.filter((s: any) => s.h === h).map((s: any) => mk('honey', s)), nextAt: this.rand(PLANT_WIKI.first.honey), timing: 'honey' });
    for (const q of [1, 2, 3, 4]) this.slots.push({ key: 'scryer_q' + q, type: 'scryer', spots: (cfg as any).scryer.filter((s: any) => s.q === q).map((s: any) => mk('scryer', s)), nextAt: this.rand(PLANT_WIKI.first.scryer), timing: 'scryer' });
  }
  private rand(r: [number, number]) { return r[0] + (r[1] - r[0]) * this.rng.next(); }
  /** gaps B9 第 2 阶段：化学科技峡谷——植物强化 + 额外蜜糖果 / 净化果（每个点一个槽，各自重刷，坐标推断） */
  mutate(c: any) {
    if (this.mutation) return; this.mutation = c; const w = this.w;
    const snap = (p: [number, number]): [number, number] => { if (w.nav.walkable(p[0], p[1])) return p; const i = w.nav.nearestWalkable(p[0], p[1], 20); if (i < 0) return p; const q = w.nav.center(i); return [q[0], q[1]]; };
    for (const type of ['honey', 'scryer'] as PlantType[]) for (const s of c[type]) this.slots.push({ key: s.id, type, spots: [{ id: s.id, type, pos: snap(s.pos) }], nextAt: w.time + c.extraFirstAt.v, timing: type });
    for (const p of this.plants) if (p.alive) w.events.push({ t: 'riftFx', ev: 'plantGrow', u: p, x: p.x, z: p.z }); // 现有植物换成强化外观（显示层按 mutation 选色）
  }
  private alivePlants(slot: Slot) { return this.plants.filter(p => p.alive && p.ai.slot === slot.key); }
  private spawn(slot: Slot, spot: Spot) {
    const w = this.w; const u = new Unit('monster', 300 as Team, rec());
    u.name = spot.type === 'blast' ? '爆炸果' : spot.type === 'honey' ? '蜜糖果' : '净化果'; u.sub = 'plant_' + spot.type;
    u.x = u.px = spot.pos[0]; u.z = u.pz = spot.pos[1]; u.face = 0; w.initStats(u); u.maxHp = u.hp = 1; u.ms = 0; u.radius = PLANT_WIKI.radius;
    u.ai = { plant: spot.type, slot: slot.key, spot: spot.id, budUntil: w.time + PLANT_WAD.bud }; u.invuln = true;
    w.units.push(u); this.plants.push(u);
    w.events.push({ t: 'riftFx', ev: 'plantSpawn', u, x: u.x, z: u.z, until: u.ai.budUntil });
    this.log.push({ t: w.time, ev: 'spawn', type: spot.type, id: spot.id });
    return u;
  }
  /** 选刷新点：爆炸果固定；蜜糖果按时间可用的点里挑没被占的（离坑近的先开放）；净化果首次在靠边路的点，之后两点随机 */
  private pickSpot(slot: Slot): Spot | null {
    const used = new Set(this.alivePlants(slot).map(p => p.ai.spot));
    let c = slot.spots.filter(s => !used.has(s.id));
    if (slot.type === 'honey') { const T = this.w.time; const maxO = PLANT_GUESS.honeyOrderAt.filter(t => T >= t).length - 1; c = c.filter(s => (s.order ?? 0) <= maxO); }
    if (slot.type === 'scryer' && !slot.spots.some(s => (s as any).used)) { const side = c.find(s => s.side); if (side) return side; }
    if (!c.length) return null; return c[Math.floor(this.rng.next() * c.length)];
  }
  step(dt: number) {
    const w = this.w; const T = w.time;
    for (const slot of this.slots) {
      if (slot.nextAt === null || T < slot.nextAt) continue;
      const cap = slot.type === 'honey' && !slot.key.startsWith('ch_') ? PLANT_WIKI.maxHoneyPerHalf : 1; const n = this.alivePlants(slot).length; // ch_ = 化学科技额外点（一点一槽）
      if (n >= cap) { slot.nextAt = null; continue; }
      const sp = this.pickSpot(slot); if (sp) { (sp as any).used = true; this.spawn(slot, sp); }
      // 蜜糖果：没被拿走前计时继续，到点可能再刷一个（每半区最多 2）；其它：被打掉后才开始计时
      slot.nextAt = slot.type === 'honey' && n + 1 < cap ? T + this.rand(PLANT_WIKI.respawn.honey) : null;
    }
    for (const p of this.plants) if (p.alive && p.invuln && T >= p.ai.budUntil) { p.invuln = false; w.events.push({ t: 'riftFx', ev: 'plantGrow', u: p, x: p.x, z: p.z }); }
    if (this.mutation) for (const u of w.units) if (u.kind === 'champion') for (const b of u.buffs) if (b.kind === 'shield' && b.data?.stim) { b.amount -= b.amount * this.mutation.honeyShieldDecay.v * dt; if (b.amount < 1) b.until = T; } // 化学科技蜜糖果护盾：总量每秒 −5%（非 wad：Wiki）
    // 果子：英雄走上去就吃
    if (this.fruits.length) {
      this.fruits = this.fruits.filter(f => {
        if (T > f.until) return false;
        const c = w.units.find(o => o.kind === 'champion' && o.alive && dhypot(o.x - f.x, o.z - f.z) <= PLANT_GUESS.pickR + o.gameplayRadius * 0.5); // round3 P2：radius→gameplayRadius；0.5 系数无出处，待核实（spec 第10节第9条）
        if (!c) return true; this.eat(c, f); return false;
      });
    }
    if (this.tags.length) this.tags = this.tags.filter(t => { if (t.rv.until <= T || !t.u.alive) { t.rv.until = Math.min(t.rv.until, T); return false; } t.rv.x = t.u.x; t.rv.z = t.u.z; return true; });
    this.plants = this.plants.filter(p => p.alive);
  }
  private eat(c: Unit, f: Fruit) {
    const w = this.w; const k = Math.max(0, Math.min(1, (c.level - 1) / 17)); const flat = PLANT_WIKI.honeyFlat[0] + (PLANT_WIKI.honeyFlat[1] - PLANT_WIKI.honeyFlat[0]) * k;
    const h0 = c.hp, m0 = c.mp; const heal = Math.max(PLANT_WAD.honeyHpPct * c.maxHp, flat);
    c.hp = Math.min(c.maxHp, c.hp + (w.items ? w.items.modifyHeal(c, heal, c, 'regen') : heal)); c.mp = Math.min(c.maxMp, c.mp + PLANT_WAD.honeyMana * c.maxMp);
    if (!this.mutation) w.addBuff(c, { kind: 'slow', until: w.time + PLANT_WAD.honeySlowDur, amount: PLANT_WAD.honeySlow, data: { plant: 'honey' } });
    else w.addBuff(c, { kind: 'shield', until: 1e9, amount: heal, data: { plant: 'honey', stim: true } }); // 化学科技：不减速（非 wad：Wiki）+ 护盾 = 回血量（推断）
    w.events.push({ t: 'riftFx', ev: 'fruitEat', u: c, x: f.x, z: f.z, n: f.id });
    this.log.push({ t: w.time, ev: 'eat', n: Math.round(c.hp - h0 + (c.mp - m0) * 0) });
  }
  /** World.damage：植物只吃普攻（技能不触发，Wiki「can be attacked」）；打掉即触发，不算击杀 */
  onHit(p: Unit, src: Unit | null, isAttack: boolean) {
    if (!isAttack || !src || !p.alive || p.invuln) return 0;
    const w = this.w; p.hp = 0; p.alive = false; p.deadAt = w.time;
    // 不发 death 事件（不算击杀，也没有模型要播死亡动作）
    for (const o of w.units) if (o.target === p) { o.target = null; o.windup = null; }
    const type = p.ai.plant as PlantType; this.log.push({ t: w.time, ev: 'trigger', type, id: p.ai.spot });
    const slot = this.slots.find(s => s.key === p.ai.slot)!; const tk = slot.timing;
    if (slot.nextAt === null) slot.nextAt = w.time + this.rand(PLANT_WIKI.respawn[tk]);
    if (type === 'blast') this.blast(p, src); else if (type === 'honey') this.honey(p, src); else this.scryer(p, src);
    return 1;
  }
  private blast(p: Unit, src: Unit) {
    const w = this.w; const T = w.time; const R = PLANT_WAD.blastR; let n = 0; const D = PLANT_WAD.blastDist * (this.mutation ? this.mutation.blastDistMult.v : 1); // 化学科技：击飞距离 ×2（非 wad：Wiki）
    for (let _i1 = 0, _a1 = w.units; _i1 < _a1.length; _i1++) { const u = _a1[_i1];
      if (!u.alive || u === p || u.isStructure || u.kind === 'ward' || u.ai?.plant || (u.kind === 'monster' && u.moveSpeed <= 0) || dhypot(u.x - p.x, u.z - p.z)  > R + u.gameplayRadius * 0.5) continue; // round3 P2：radius→gameplayRadius；0.5 系数无出处，待核实（spec 第10节第9条）
      if (u.kind === 'monster' && (u.ai?.camp?.def?.kind === 'baron' || u.ai?.camp?.def?.kind === 'dragon' || u.ai?.camp?.def?.kind === 'herald')) continue;
      let dx = u.x - p.x, dz = u.z - p.z; let d = dhypot(dx, dz); if (d < 1) { dx = u.x - src.x; dz = u.z - src.z; d = dhypot(dx, dz); if (d < 1) { dx = 1; dz = 0; d = 1; } }
      dx /= d; dz /= d; let tx = p.x + dx * D, tz = p.z + dz * D;
      if (!w.nav.walkable(tx, tz)) { // 落点在墙里：沿方向往回找第一个可走点（可以越过地形，Wiki）
        let ok = false; for (let s = D; s >= 0; s -= 10) { const x = p.x + dx * s, z = p.z + dz * s; if (w.nav.walkable(x, z)) { tx = x; tz = z; ok = true; break; } }
        if (!ok) { tx = u.x; tz = u.z; }
      }
      const L = dhypot(tx - u.x, tz - u.z); if (L < 1) continue;
      u.windup = null; u.path = []; u.dest = null; if (u.kind !== 'champion') u.target = null;
      w.addBuff(u, { kind: 'knockup', until: T + PLANT_GUESS.airTime, amount: 0, src, data: { plant: 'blast' } }); // addBuff 的击飞会清 dash → 先挂再设
      u.dash = { tx, tz, speed: L / PLANT_GUESS.airTime, free: true }; n++;
    }
    w.events.push({ t: 'riftFx', ev: 'plantBlast', u: p, target: src, x: p.x, z: p.z, n });
  }
  private honey(p: Unit, src: Unit) {
    const w = this.w; const T = w.time; const N = PLANT_WAD.fruits; const base = datan2(p.z - src.z, p.x - src.x); // 落在背离攻击者的一侧（推断）
    for (let i = 0; i < N; i++) {
      const a = base + (i - (N - 1) / 2) * 0.8; let x = p.x + dcos(a) * PLANT_WAD.fruitSpread, z = p.z + dsin(a) * PLANT_WAD.fruitSpread;
      if (!w.nav.walkable(x, z)) { x = p.x + dcos(a) * 60; z = p.z + dsin(a) * 60; if (!w.nav.walkable(x, z)) { x = p.x; z = p.z; } }
      this.fruits.push({ x, z, until: T + PLANT_WAD.fruitLife, id: ++this.fid });
    }
    w.events.push({ t: 'riftFx', ev: 'plantHoney', u: p, target: src, x: p.x, z: p.z, n: N, until: T + PLANT_WAD.fruitLife });
  }
  private scryer(p: Unit, src: Unit) {
    const w = this.w; const T = w.time; const a = datan2(p.z - src.z, p.x - src.x); let n = 0; // 攻击者朝向 = 攻击者 → 植物（推断）
    for (let _i2 = 0, _a2 = w.units; _i2 < _a2.length; _i2++) { const u = _a2[_i2];
      if (!u.alive || u.team === src.team || (u.team as number) === 300 || u.isStructure) continue;
      const dx = u.x - p.x, dz = u.z - p.z; const d = dhypot(dx, dz); if (d > PLANT_GUESS.coneLen) continue;
      let da = Math.abs(datan2(dz, dx) - a); if (da > Math.PI) da = 2 * Math.PI - da; if (d > 60 && da > PLANT_GUESS.coneHalf) continue;
      const dur = u.kind === 'champion' ? PLANT_WIKI.champReveal : PLANT_WIKI.otherReveal;
      const rv = { team: src.team, x: u.x, z: u.z, r: 60, until: T + dur }; w.reveals.push(rv); this.tags.push({ u, rv });
      u.revealUntil = Math.max(u.revealUntil, T + dur); n++;
    }
    if (this.mutation) n += this.firelight(p, src, a);
    w.events.push({ t: 'riftFx', ev: 'plantScryer', u: p, target: src, x: p.x, z: p.z, n, until: a });
  }
  /** gaps B9 第 2 阶段：化学科技净化果——周围区域显形（半径推断）、被显形的守卫生命降到 1、锥形内的己方英雄 +40% 移速 4.5 秒（非 wad：Wiki） */
  private firelight(p: Unit, src: Unit, a: number) {
    const w = this.w, T = w.time, M = this.mutation; let n = 0;
    w.reveals.push({ team: src.team, x: p.x, z: p.z, r: M.scryerAreaReveal.v, until: T + M.scryerAreaRevealDur.v });
    for (let _i3 = 0, _a3 = w.units; _i3 < _a3.length; _i3++) { const u = _a3[_i3];
      if (!u.alive) continue; const dx = u.x - p.x, dz = u.z - p.z; const d = dhypot(dx, dz);
      let da = Math.abs(datan2(dz, dx) - a); if (da > Math.PI) da = 2 * Math.PI - da; const inCone = d <= PLANT_GUESS.coneLen && (d <= 60 || da <= PLANT_GUESS.coneHalf);
      if (u.kind === 'ward' && u.team !== src.team && (inCone || d <= M.scryerAreaReveal.v) && u.hp > M.scryerWardHp.v) { u.hp = M.scryerWardHp.v; n++; }
      if (u.kind === 'champion' && u.team === src.team && inCone) { w.addBuff(u, { kind: 'ms', until: T + M.scryerMsDur.v, amount: M.scryerMs.v, data: { plant: 'firelight' } }); n++; }
    }
    return n;
  }
}
