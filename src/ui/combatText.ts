import type { Unit } from '../game/sim/world';
import { FT_TYPES, type FloatingTextLayer, type FtType, type FtIcon } from './floatingText';
import FT from '../../config/floating_text.json';
const SHOW_MIN = (FT as any).showMin as Record<string, number>;
const DIS_TEXT = (FT as any).disableText as Record<string, string>; // gameplay1 A8
const MR = (FT as any).mobileRift as { merge: number; max: number; own: { critScale: number }; taken: { size: number; yFrac: number; startX: number; vx: [number, number]; vy: [number, number]; forceY: number; critScale: number } };
/** 手机峡谷：打到玩家身上的伤害挂在「血条高度 × yFrac」（gameApp 的 damage 分支用它算 yLow） */
export const RIFT_MOBILE_TAKEN_YFRAC = MR.taken.yFrac;

/**
 * gap #1 战斗飘字：模拟的 damage 事件 → 原版 UX/FloatingText/Types 的 PhysicalDamage / MagicalDamage / TrueDamage（玩家打出）
 * 与 EnemyPhysicalDamage / EnemyMagicalDamage / EnemyTrueDamage（敌方打到玩家身上，对应关系为推断，见 README）。
 * 参数见 config/floating_text.json；渲染走与金币飘字共用的 FloatingTextLayer。只做表现，不改模拟、不改伤害数值（显示时四舍五入取整）。
 * gameplay1 A1（只峡谷）：
 *  - rift：模拟 damage 事件带 crit 时改用 wad 的 *DamageCritical 类型（字样 + 放大 1.75 倍；criticon 图标本机没有，没做）。sim 没有「强化（Enhanced）」伤害字段，*DamageEnhanced 没接。
 *  - mobile（touch + 峡谷）：同目标同类型 0.45 s 内合并成一个数；打到玩家身上的挂点降到身体中段并横向偏出（不压自己血条），字号 22；每类最多 6 条。参数在 config/floating_text.json mobileRift（推断 / 设计值，真机未核实）。
 * Heal / ManaHeal：world 的 heal / manaHeal 事件（只有吸血、技能治疗、血包发，自然回复和泉水不发）；回复量 ≥ showMin（20，非 wad 读数）才显示，
 * 只显示玩家自己被回复的、以及玩家给友方的治疗。
 * gameplay1 A6（只峡谷，rift=true 才出）：Absorbed（护盾吸收，damage 事件的 abs；与伤害同样只看与玩家相关的）。Experience「+N经验值」/ Level「升级！」飘字已在 gameplay1 xp_ring 关掉（改头顶等级圈 + 经验环）。Invulnerable 的 wad 格式在 config/floating_text.json `_未接类型`，本机 stringtable 没有文字 key，没接。
 * gameplay1 A8（只峡谷）：玩家自己新吃到 晕眩 / 击飞 / 束缚 / 沉默 / 致盲 时，头顶出 Disable 类型飘字（文字 = stringtable buff 名称，见 disableText；用法推测，未核实）。
 */
const KIND: Record<string, string> = { physical: 'PhysicalDamage', magic: 'MagicalDamage', true: 'TrueDamage' };

export class CombatText {
  enabled = true;
  /** gameplay1 A1：峡谷才开暴击样式；手机峡谷才开合并 / 位置调整。默认都关 = 大乱斗 / 桌面行为不变 */
  rift = false; mobile = false;
  private mtypes = new Map<string, FtType>();
  /** 暴击图标（criticon*.tex，CommunityDragon 下载，assets_ref/public/ref/gameplay1/floatingtext，不进 git；加载失败 = 只有字样）：wad 图标 36×36，偏移 (3.6, −2) */
  private critIcon: Record<string, boolean> = {};
  private iconFor(name: string): FtIcon | undefined {
    const f = name.includes('Magical') ? 'criticonmagic' : name.includes('True') ? 'criticontrue' : 'criticon'; const url = `/ref/gameplay1/floatingtext/${f}.png`;
    if (this.critIcon[f] === undefined) { this.critIcon[f] = false; const im = new Image(); im.onload = () => { this.critIcon[f] = true; this.mtypes.clear(); this.itypes.clear(); }; im.src = url; }
    return this.critIcon[f] ? { url, w: 36, h: 36, ox: 3.6, oy: -2, additive: true } : undefined;
  }
  private itypes = new Map<string, FtType>();
  private styled(name: string): FtType | undefined {
    const b = FT_TYPES[name]; if (!b || !name.endsWith('Critical')) return b;
    const ic = this.iconFor(name); if (!ic) return b; let t = this.itypes.get(name); if (!t) { t = { ...b, icon: ic }; this.itypes.set(name, t); } return t;
  }
  /** 手机峡谷类型：在原版类型上改 merge / max；打到玩家身上的另改字号 / 初速 / 偏移 */
  private mobileType(name: string, taken: boolean): FtType | undefined {
    const k = name + (taken ? '#t' : ''); let t = this.mtypes.get(k); if (t) return t;
    const b = this.styled(name); if (!b) return undefined;
    const crit = name.endsWith('Critical');
    t = { ...b, merge: MR.merge, max: MR.max, combinable: false };
    if (taken) { t.size = MR.taken.size; t.startX = MR.taken.startX; t.vx = MR.taken.vx; t.vy = MR.taken.vy; t.forceY = MR.taken.forceY; t.startY = 0; t.forceX = 0; if (crit) t.scale = MR.taken.critScale; }
    else if (crit) t.scale = MR.own.critScale;
    t.stagger = Math.round(t.size * (t.scale ?? 1) * 1.0);
    this.mtypes.set(k, t); return t;
  }
  constructor(private layer: FloatingTextLayer, private player: () => Unit | null) {}
  /** 只显示与玩家相关的：玩家造成的伤害，或敌方单位对玩家造成的伤害 */
  onDamage(e: { u: Unit; amount: number; type: string; src: Unit | null; crit?: boolean; abs?: number }, y: number, now: number, yLow = y) {
    const p = this.player(); if (!this.enabled || !p) return;
    const n = Math.round(e.amount); if (!KIND[e.type]) return;
    let name: string;
    if (e.src === p && e.u !== p) name = KIND[e.type];
    else if (e.u === p && e.src && e.src.team !== p.team) name = 'Enemy' + KIND[e.type];
    else return;
    if (this.rift && e.abs && e.abs >= 1) { const a = FT_TYPES.Absorbed; if (a) this.layer.push('Absorbed', a, Math.round(e.abs), e.u.x, e.u.z, y, now, e.u.id, e.u); } // gameplay1 A6
    if (n < 1) return;
    if (this.rift && e.crit) name += 'Critical';
    const taken = e.u === p;
    const t = this.mobile ? this.mobileType(name, taken) : this.styled(name); if (!t) return;
    this.layer.push(name, t, n, e.u.x, e.u.z, this.mobile && taken ? yLow : y, now, e.u.id);
  }
  /** gameplay1 A8：每帧看玩家 buff 列表（只读），新出现的控制 buff 出一次提示（同一 buff 对象刷新时长不重复出） */
  private ccSeen = new WeakSet<object>(); private disTypes = new Map<string, FtType>();
  onTick(now: number, y: number) {
    const p = this.player(); if (!this.enabled || !this.rift || !p || !p.alive) return;
    for (const b of p.buffs) {
      const txt = DIS_TEXT[b.kind]; if (typeof txt !== 'string' || this.ccSeen.has(b)) continue; this.ccSeen.add(b);
      if (b.until <= now) continue;
      let t = this.disTypes.get(b.kind); if (!t) { const base = FT_TYPES.Disable; if (!base) return; t = { ...base, format: txt }; this.disTypes.set(b.kind, t); }
      this.layer.push('Disable', t, 1, p.x, p.z, y, now, p.id);
    }
  }
  onHeal(e: { u: Unit; amount: number; src: Unit | null }, y: number, now: number) { this.restore('Heal', e.u, e.amount, e.src, y, now); }
  onManaHeal(e: { u: Unit; amount: number }, y: number, now: number) { this.restore('ManaHeal', e.u, e.amount, null, y, now); }
  private restore(name: string, u: Unit, amount: number, src: Unit | null, y: number, now: number) {
    const p = this.player(); if (!this.enabled || !p) return;
    if (u !== p && src !== p) return;
    const n = Math.round(amount); if (n < (SHOW_MIN[name] ?? 20)) return;
    const t = FT_TYPES[name]; if (t) this.layer.push(name, t, n, u.x, u.z, y, now, u.id);
  }
}
