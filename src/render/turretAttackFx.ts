import * as THREE from 'three';
import type { StructureVfx, SystemInstance } from './vfx/runtime';
import type { World, Unit, Projectile } from '../game/sim/world';
import { ASSUME } from '../game/sim/world';
/**
 * M5 防御塔攻击特效（原版定义）：VFX 全部来自 Turret 皮肤 bin 的 ResourceResolver（tools/convert/vfx_def.py → defs.turretAttack），
 * 用 src/render/vfx/runtime 的 SystemInstance 跑（跟随弹体 / 光束 / 拖尾）。
 * 数据读数：法术 TurretBasicAttack/2/3/4 的 mMissileEffectKey / mHitEffectKey / startBone(joint2) / mHitBoneName(C_Buffbone_Glb_Chest_Loc)、
 * CharacterRecord 的 targetLaserEffects.beamEffectDefinition（Turret_BA_LaserSight_beam, joint2）、系统的 soundPersistentDefault / soundOnCreateDefault。
 * 推断（wad 里没有，是脚本逻辑；README 列出）：
 *  - 升温段 = 模拟的 heat（打同一英雄第 n 发 → TurretBasicAttack, 2, 3, 4；bin 的 arMaxSegments=3 对上 4 档），打小兵永远用 TurretBasicAttack；
 *  - 打英雄第 1 档用 mMissileEffectPlayerKey（{f118ff29} = Champ_01），打小兵用 mMissileEffectKey（Turret_BA）；
 *  - 蓄力 Cas_Champ_01..04（{755c76df} / Turret_BA_Cas_Champ_0n）只在打英雄时、出手前摇开始时在 joint2 播；
 *  - 蓄力音效 map11_{Order|Chaos}Turret{Champion|Minion}BasicAttack_cast 按事件名对应。
 * 只读模拟状态，不改模拟；粒子随机数用独立 LCG，不消耗模拟的 Math.random。
 */
const STAGE_SPELL = ['TurretBasicAttack', 'TurretBasicAttack2', 'TurretBasicAttack3', 'TurretBasicAttack4'];
const CAS_KEY = ['{755c76df}', 'Turret_BA_Cas_Champ_02', 'Turret_BA_Cas_Champ_03', 'Turret_BA_Cas_Champ_04'];
const LASER_KEY = 'Turret_BA_LaserSight_beam';
const SIDE = (u: Unit) => (u.team === 100 ? 'Order' : 'Chaos');

/** 升温档（0..3）：与 world.attackHit 的伤害加成同一份状态（命中时 heat += turretHeatPerShot，上限 turretHeatMax） */
export function heatStage(u: Unit, t: Unit) {
  if (t.kind !== 'champion') return 0;
  if (u.heatTarget !== t) return 0;
  return Math.min(3, Math.round(u.heat / ASSUME.turretHeatPerShot) + 1);
}
function lcg(seed: number) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

type BoneFn = (u: Unit, name: string) => THREE.Vector3 | null;
type SoundFn = (name: string | undefined, pos: [number, number]) => void;
interface Missile { p: Projectile; sys: SystemInstance | null; hit: string; target: Unit; owner: Unit; last: THREE.Vector3; h0: number; off: THREE.Vector2; d0: number; stage: number }

export class TurretAttackFx {
  rand = lcg(0x5eed7a);
  private missiles = new Map<number, Missile>();
  private lasers = new Map<Unit, { sys: SystemInstance | null; target: Unit }>();
  private wind = new Map<Unit, Unit>();
  /** r3_turret_death：各塔正在播的蓄力特效（塔死 / 胜负已分时立刻收掉） */
  private casts = new Map<Unit, SystemInstance>();
  /** 最近播过的系统/音效（调试、录像对照用） */
  log: { t: number; turret: number; kind: string; key: string; system?: string; sound?: string; stage: number }[] = [];
  alpha = 1; time = 0;
  constructor(public svfx: StructureVfx, public bone: BoneFn, public ground: (x: number, z: number) => number, public sound: SoundFn) {}

  private skin(u: Unit) {
    const S = this.svfx.attackDefs?.skins; if (!S) return null;
    // ARAM：蓝 Skin28 / 红 Skin29（与系统原生颜色一致 → 不套 assetRemappingTable）
    return S[u.team === 100 ? 'turret_order' : 'turret_chaos'];
  }
  private sysOf(u: Unit, key: string) { const k = this.skin(u)?.keys?.[key]; return k ? { path: k.system as string, remap: !!k.remap } : null; }
  private spell(name: string) { return this.svfx.attackDefs?.spells?.[name]; }
  /** 目标受击骨骼位置（LoL 坐标）；没有骨骼时退回 地面 + targetHeightAugment */
  private chest(t: Unit) {
    const b = this.bone(t, 'C_Buffbone_Glb_Chest_Loc'); if (b) return b;
    return new THREE.Vector3(t.x, this.ground(t.x, t.z) + 100, t.z);
  }
  private head(t: Unit) { return this.bone(t, 'C_Buffbone_Glb_Head_Loc') ?? this.chest(t); }
  private joint2(u: Unit) { return this.bone(u, 'joint2') ?? new THREE.Vector3(u.x, this.ground(u.x, u.z) + 520, u.z); }
  private play(u: Unit, kind: string, key: string, stage: number, opts: Parameters<StructureVfx['playSystem']>[2]) {
    const s = this.sysOf(u, key);
    if (!s) { this.svfx.cache.missing.add(`${kind}:${key}`); return null; }
    const inst = this.svfx.playSystem(s.path, s.remap, { rand: this.rand, ground: this.ground, ...opts });
    this.log.push({ t: this.time, turret: u.id, kind, key, system: s.path.split('/').pop(), stage });
    if (this.log.length > 400) this.log.splice(0, 100);
    return inst;
  }
  private snd(u: Unit, kind: string, name: string | undefined, pos: [number, number], stage: number) {
    if (!name) return; this.sound(name, pos); this.log.push({ t: this.time, turret: u.id, kind, key: 'sound', sound: name, stage });
  }
  private active(u: Unit) { return u.kind === 'turret' && u.sub !== 'shrine'; }

  /** 塔出手前摇开始（GameEvent anim/attack）：蓄力特效 + 蓄力音效 */
  onWindup(u: Unit) {
    if (!this.active(u) || !u.alive || !u.windup) return; const t = u.windup.target; this.wind.set(u, t);
    const champ = t.kind === 'champion'; const st = heatStage(u, t);
    if (champ) { const at = this.joint2(u); const cs = this.play(u, 'cast', CAS_KEY[st], st, { follow: () => ({ pos: at }) }); if (cs) { this.casts.get(u)?.fadeOut(0.05); this.casts.set(u, cs); } }
    this.snd(u, 'cast', `Play_sfx_Env_map11_${SIDE(u)}Turret${champ ? 'Champion' : 'Minion'}BasicAttack_cast`, [u.x, u.z], st);
  }
  /** 新弹体（每帧扫描 W.projectiles 时第一次见到） */
  onProjectile(p: Projectile) {
    const u = p.owner; if (!this.active(u) || !p.homing || this.missiles.has(p.id)) return;
    const t = p.homing; const champ = t.kind === 'champion'; const st = heatStage(u, t);
    const sp = this.spell(STAGE_SPELL[champ ? st : 0]) ?? {};
    const mKey: string = champ && st === 0 ? (sp.mMissileEffectPlayerKey ?? sp.mMissileEffectKey) : sp.mMissileEffectKey;
    const j = this.joint2(u);
    const m: Missile = { p, sys: null, hit: sp.mHitEffectKey, target: t, owner: u, last: j.clone(), h0: j.y, off: new THREE.Vector2(j.x - p.x, j.z - p.z), d0: Math.max(1, Math.hypot(t.x - p.x, t.z - p.z)), stage: st };
    // 弹体系统的局部 +Y = 飞行方向：数据里弹体网格（sru_chaos_turret_emote_mis 尖端 y=+8、尾巴到 y=-106；flamecone 长轴 Y）、
    // 拖尾/光晕的 EmitterPosition 都在 ±Y（-20 = 头后），火花 birthVelocity (0,-200..-1000,0) 向后，网格 birthRotation 只随机绕 Y（自转）
    const q = new THREE.Quaternion(), dir = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const pos = () => {
      const a = this.alpha; const x = p.px + (p.x - p.px) * a, z = p.pz + (p.z - p.pz) * a;
      const tt = m.target; const tc = tt.alive ? this.chest(tt) : m.last;
      const rem = Math.hypot(tc.x - x, tc.z - z); m.d0 = Math.max(m.d0, rem); const f = 1 - rem / m.d0; // 已飞比例（追踪弹的 travelled 模拟不累计）
      return new THREE.Vector3(x + m.off.x * (1 - f), m.h0 + (tc.y - m.h0) * f, z + m.off.y * (1 - f));
    };
    m.sys = this.play(u, 'missile', mKey, st, {
      untilStopped: true,
      follow: () => {
        if (!p.alive) return null;
        const v = pos(); dir.subVectors(v, m.last); if (dir.lengthSq() > 1e-4) q.setFromUnitVectors(up, dir.normalize());
        m.last.copy(v); return { pos: v, quat: q };
      },
    });
    // 初始朝向：塔 → 目标
    dir.subVectors(this.chest(t), j); if (dir.lengthSq() > 1e-4 && m.sys) { m.sys.Q.setFromUnitVectors(up, dir.normalize()); q.copy(m.sys.Q); }
    const def = m.sys ? (this.svfx.cache.defs!.systems as any)[this.sysOf(u, mKey)!.path] : null;
    this.snd(u, 'missile', def?.soundPersistent, [u.x, u.z], st);
    this.missiles.set(p.id, m); this.wind.delete(u);
  }
  private onMissileEnd(m: Missile) {
    m.sys?.kill(); // P2-3：弹体一结束立刻清空，不留已发出的粒子拖尾（命中特效是下面另起的 'hit' 系统，不受影响）
    const t = m.target; const d = Math.hypot(t.x - m.p.x, t.z - m.p.z);
    if (d > t.radius + 150 && t.alive) return; // 没打到（目标闪走/弹体失效）
    const at = t.alive ? this.chest(t) : m.last.clone(); const last = at.clone();
    const inst = this.play(m.owner, 'hit', m.hit, m.stage, { follow: () => { if (t.alive) last.copy(this.chest(t)); return { pos: last }; } });
    const s = this.sysOf(m.owner, m.hit); const def = inst && s ? (this.svfx.cache.defs!.systems as any)[s.path] : null;
    this.snd(m.owner, 'hit', def?.soundOnCreate, [t.x, t.z], m.stage);
  }

  /**
   * r3_turret_death：塔「停火」的表现层规则（只读模拟，不改模拟）。
   *  - 塔死亡（u.alive=false，模拟在血量归零那一拍已清空 target / windup）：同一帧收掉锁定线和蓄力特效（0.05 秒淡出，不再按 particleLinger 拖尾）；
   *  - 胜负已分（W.winner，水晶爆炸演出期间世界还在走）：所有塔的锁定线、蓄力、飞行中弹体的特效一并收掉，不再播命中特效；
   *  - 死塔已经发出、还在飞的弹体：模拟里照常结算（wad：弹体 behaviors 只有 CastOnMovementComplete / DestroyOnMovementComplete，没有任何和发射者死亡有关的字段；
   *    引擎对「发射者死亡」是否另有处理 bin 里查不到 → 推断，待核实），表现层跟着模拟走，弹体特效照常飞完、播命中。
   */
  update(W: World, alpha: number) {
    this.alpha = alpha; this.time = W.time; const over = !!W.winner;
    if (!over) for (const p of W.projectiles) if (p.alive && p.owner.kind === 'turret') this.onProjectile(p);
    for (const [id, m] of this.missiles) if (over || !m.p.alive || !W.projectiles.includes(m.p)) { this.missiles.delete(id); if (over) m.sys?.fadeOut(0.05); else this.onMissileEnd(m); }
    for (const [u, s] of this.casts) if (over || !u.alive || s.done) { if (!s.done) s.fadeOut(0.05); this.casts.delete(u); }
    // 锁定激光：塔有目标就从 joint2 连到目标头部（champTargetingEffect 骨骼 C_Buffbone_Glb_Head_Loc；小兵同样用头部骨骼，没有则胸口）
    for (const u of W.units) {
      if (!this.active(u)) continue;
      const t = !over && u.alive && u.target?.alive ? u.target : null; const cur = this.lasers.get(u);
      if (cur && cur.target === t) continue;
      if (cur) { if (!u.alive || over) cur.sys?.fadeOut(0.05); else cur.sys?.stop(); this.lasers.delete(u); }
      if (!t) continue;
      const j = this.joint2(u); const tgt = t;
      const sys = this.play(u, 'laser', LASER_KEY, 0, { untilStopped: true, follow: () => ({ pos: j }), target: () => (tgt.alive && u.alive && !W.winner && u.target === tgt ? this.head(tgt) : null) });
      this.lasers.set(u, { sys, target: t });
    }
  }
  /** world 的通用塔命中事件（SHARED_VFX.turret.hit）是否属于本模块接管的弹体（弹体已结束、还没处理） */
  ownsHitAt(x: number, z: number) { for (const m of this.missiles.values()) if (!m.p.alive && Math.hypot(m.target.x - x, m.target.z - z) < 1) return true; return false; }
  clear() { this.missiles.clear(); this.lasers.clear(); this.wind.clear(); this.casts.clear(); this.log.length = 0; }
}
