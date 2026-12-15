/**
 * gap 局内商店第 5 批：饮品（2003 生命药水 / 2031 复用型药水）和合剂（2138 / 2139 / 2140）。
 * 只给玩家：AI 不买（shop.ts pickPurchase 排除消耗品）、aiShop 不碰；状态表为空时 tick 什么也不做，不改任何种子的哈希。
 * 计时走 Items.tick(dt)（不用 w.later）；回复走 Items.modifyHeal(..., 'regen')（和自然回复同一路）。
 * 数值出处见 config/consumables.json（wad / 非 wad 读数逐项标注）。
 *
 * 没做（写在 gaps/itemshop/5/README.md）：2033 腐败药水、2141 帽子饮品；合剂的韧性 / 体型 / 路径 / 真伤 / 回血；
 * 合剂「购买后 5 秒内不能再买合剂」；阵亡时使用合剂；活跃的复用型药水进泉水中心提前结束。
 */
import CFG from '../../../config/consumables.json';
import WADJ from '../../../config/items_wad.json';
import type { Unit, World } from './world';

const itemDv = (id: string, name: string, dflt = 0): number => { const v = (WADJ as any).items[id]?.dataValues?.[name]; return typeof v === 'number' ? v : dflt; }; // 同 items.ts 的 itemDv（不 import 它，免得循环引用）
export const POTION_IDS = ['2003', '2031'];
export const ELIXIR_IDS = ['2138', '2139', '2140'];
export type ConsReason = 'ok' | 'limit' | 'level';

interface Pot { id: string; rate: number; left: number }
export interface ConsHost { consume(u: Unit, id: string): void; emitUsed(u: Unit, id: string): void; modifyHeal(u: Unit, a: number, kind: string): number }

export class Consumables {
  private stacks = new Map<number, Map<string, number>>();
  private charges = new Map<number, number>();
  private pot = new Map<number, { active: Pot | null; queue: Pot[] }>();
  private elx = new Map<number, { id: string; until: number }>();
  constructor(private w: World, private host: ConsHost) {}

  reset(u: Unit) { this.stacks.delete(u.id); this.charges.delete(u.id); this.pot.delete(u.id); this.elx.delete(u.id); }
  maxStack(id: string) { return id === '2003' ? CFG.potion.maxStack2003 : 1; }
  /** 这一格里有几个。没有这件返回 0；没记录过的 = 1 */
  stackOf(u: Unit, id: string) { return u.items.includes(id) ? (this.stacks.get(u.id)?.get(id) ?? 1) : 0; }
  chargesOf(u: Unit) { return u.items.includes('2031') ? (this.charges.get(u.id) ?? itemDv('2031', 'MaxCharges', 2)) : 0; }
  /** HUD 角标：2003 显示数量，2031 显示层数，其它空 */
  badge(u: Unit, id: string): string { if (id === '2003') return String(this.stackOf(u, id)); if (id === '2031') return String(this.chargesOf(u)); return ''; }
  snapStacks(u: Unit): Record<string, number> { return { ...Object.fromEntries(this.stacks.get(u.id) ?? []), _c: this.charges.get(u.id) ?? -1 }; }
  restoreStacks(u: Unit, s: Record<string, number> | undefined) {
    if (!s) return; const m = new Map<string, number>(); for (const [k, v] of Object.entries(s)) if (k !== '_c') m.set(k, v); this.stacks.set(u.id, m);
    if (s._c >= 0) this.charges.set(u.id, s._c); else this.charges.delete(u.id);
  }
  active(u: Unit) { const p = this.pot.get(u.id); return p ? { active: p.active, queued: p.queue.length } : { active: null, queued: 0 }; }
  elixirOf(u: Unit): { id: string; until: number } | null { const e = this.elx.get(u.id); return e && e.until > this.w.time ? e : null; }

  /** 买之前的限制判断（不扣钱）。非消耗品一律 ok */
  canBuy(u: Unit, id: string): ConsReason {
    if (id === '2003') { if (u.items.includes('2031')) return 'limit'; if (this.stackOf(u, id) >= this.maxStack(id)) return 'limit'; }
    else if (id === '2031') { if (u.items.includes('2003') || u.items.includes('2031')) return 'limit'; }
    else if (ELIXIR_IDS.includes(id)) { if (u.level < CFG.elixir.requiredLevel) return 'level'; }
    return 'ok';
  }
  /** 买成功之后记账：2003 已持有就叠一层（调用方不新开格），2031 记满层 */
  addOne(u: Unit, id: string) {
    if (id === '2003') { const m = this.stacks.get(u.id) ?? new Map(); m.set(id, this.stackOf(u, id) + 1); this.stacks.set(u.id, m); }
  }
  /** 新开一格之后初始化（2003 = 1 瓶，2031 = 满层） */
  onNewSlot(u: Unit, id: string) {
    if (id === '2003') { const m = this.stacks.get(u.id) ?? new Map(); m.set(id, 1); this.stacks.set(u.id, m); }
    if (id === '2031') this.charges.set(u.id, itemDv('2031', 'MaxCharges', 2));
  }
  /** 卖一瓶：叠层 > 1 只减一层，返回 true 表示格子还在 */
  sellOne(u: Unit, id: string): boolean {
    const n = this.stackOf(u, id); if (id !== '2003' || n <= 1) return false;
    this.stacks.get(u.id)!.set(id, n - 1); return true;
  }

  /** 使用药水。2003：有一瓶生效就排队；2031：要有层数。返回是否用成 */
  drink(u: Unit, id: string): boolean {
    const p = this.pot.get(u.id) ?? { active: null, queue: [] as Pot[] }; this.pot.set(u.id, p);
    const full = u.hp >= u.maxHp - 1e-6;
    if (full && !p.active) return false; // Wiki：满血时不能喝（有生效的才可以排队）
    if (id === '2031') {
      if (this.chargesOf(u) < 1 || this.w.canShop(u)) return false; // 层数；在商店 / 泉水里不能喝（未核实，见 consumables.json）
      this.charges.set(u.id, this.chargesOf(u) - 1);
    } else {
      const n = this.stackOf(u, id); if (n < 1) return false;
      if (n > 1) { this.stacks.get(u.id)!.set(id, n - 1); this.host.emitUsed(u, id); } else this.host.consume(u, id);
    }
    const dur = itemDv(id, 'PotionDuration', id === '2003' ? 15 : 12), amt = itemDv(id, 'HealAmount', id === '2003' ? 120 : 100);
    const q: Pot = { id, rate: amt / dur, left: dur };
    if (!p.active) p.active = q; else p.queue.push(q);
    return true;
  }
  /** 使用合剂（调用方随后消耗这一格）。同种刷新，不同种替换；改完重算属性 */
  drinkElixir(u: Unit, id: string) {
    const m0 = u.maxHp, h0 = u.hp;
    this.elx.set(u.id, { id, until: this.w.time + CFG.elixir.duration });
    this.w.champStats(u, true); u.hp = Math.min(u.maxHp, h0 + Math.max(0, u.maxHp - m0));
  }

  bonusHp(u: Unit) { const e = this.elixirOf(u); return e && e.id === '2138' ? CFG.elixir.iron.hp : 0; }
  bonusAd(u: Unit) { const e = this.elixirOf(u); return e && e.id === '2140' ? CFG.elixir.wrath.ad : 0; }
  bonusAp(u: Unit) { const e = this.elixirOf(u); return e && e.id === '2139' ? CFG.elixir.sorcery.ap : 0; }
  /** 每 5 秒的额外法力回复（champStats 里 /5 变成每秒） */
  bonusMpRegen5(u: Unit) { const e = this.elixirOf(u); return e && e.id === '2139' ? CFG.elixir.sorcery.mpRegen5 : 0; }

  tick(dt: number) {
    if (!this.pot.size && !this.elx.size && !this.charges.size) return;
    const now = this.w.time;
    for (const [uid, e] of [...this.elx]) {
      if (e.until > now) continue; this.elx.delete(uid);
      const u = this.w.units.find(x => x.id === uid); if (u) { const h0 = u.hp; void h0; this.w.champStats(u, true); }
    }
    for (let _i1 = 0, _a1 = this.w.units; _i1 < _a1.length; _i1++) { const u = _a1[_i1];
      if (u.kind !== 'champion') continue;
      if (this.charges.has(u.id) && u.alive && u.items.includes('2031') && this.charges.get(u.id)! < itemDv('2031', 'MaxCharges', 2) && this.w.canShop(u)) this.charges.set(u.id, itemDv('2031', 'MaxCharges', 2)); // 回商店补满（Wiki）
      const p = this.pot.get(u.id); if (!p) continue;
      if (!u.alive) { p.active = null; p.queue.length = 0; continue; }
      if (p.active && p.active.id === '2031' && !u.items.includes('2031')) { p.active = null; p.queue = p.queue.filter(x => x.id !== '2031'); } // Wiki：卖掉复用型药水，生效中的立即结束
      let left = dt;
      while (p.active && left > 0) {
        const step = Math.min(left, p.active.left); left -= step; p.active.left -= step;
        u.hp = Math.min(u.maxHp, u.hp + this.host.modifyHeal(u, p.active.rate * step, 'regen'));
        if (p.active.left <= 1e-9) p.active = p.queue.shift() ?? null;
      }
    }
  }
  /** 和 wad 对照用（自检）：这件在 wad 里有没有 HealAmount */
  static wadHeal(id: string) { return (WADJ as any).items[id]?.dataValues?.HealAmount; }
}
