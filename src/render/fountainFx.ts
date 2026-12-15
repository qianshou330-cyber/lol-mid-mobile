import * as THREE from 'three';
import type { StructureVfx, SystemInstance } from './vfx/runtime';
import type { World, Unit, GameEvent } from '../game/sim/world';
/**
 * M5.5 第 1 批：峡谷泉水激光（只在 Map11；只读模拟状态，不改模拟）。VFX 全部是 DATA.wad 里的旧格式 .troybin（用户已批准），
 * 由 tools/convert/vfx_fountain.py 转成 vfx/fountain 包；声音事件名取自 troybin 的 SoundOnCreate / SoundPersistent。
 * 数据读数（wad）：
 *  - 塔 CharacterRecord（SRUAP_Turret_Order5 / SRUAP_MageCrystal）targetLaserEffects.beamEffectDefinition：
 *    蓝 DATA/Particles/Order_Spawn_Turret_beam.troy、红 Chaos_Spawn_Turret_beam，骨骼 joint2 —— 塔有目标时挂着的光束；
 *  - 法术 OrderTurretShrineBasicAttack：mHitEffectName OrderTurretFire_tar.troy、mAfterEffectName Order_Turret_Beam_tar.troy，mHitBoneName C_BUFFBONE_GLB_CENTER_LOC；
 *    ChaosTurretShrineBasicAttack：命中 / 之后都是 Chaos_Turret_Beam_tar.troy；
 *  - 这两个法术没有 mMissileSpeed（瞬发），所以没有飞行弹体，只有光束 + 命中点特效。
 * 推断（wad 里没有，README 列出）：
 *  - 光束落点用命中骨骼 C_BUFFBONE_GLB_CENTER_LOC（targetLaserEffects 没写目标骨骼）；
 *  - 红方 mHitEffectName 与 mAfterEffectName 是同一个文件，只播一次（播两次会叠成两倍亮度）；
 *  - 命中点特效 = 模拟里 shrine 的普攻伤害事件（damage, atk）发出的时刻。
 * 声音：SoundOnCreate（cast）在光束建立时播一次，SoundPersistent（hit，Wwise 里是循环）在光束持续期间循环，光束结束时停。
 * 蓝方命中系统 OrderTurretFire_tar 的 SoundOnCreate = Play_sfx_Env_TurretChampionBasicAttack_hit（buildings 银行）。红方命中系统 troybin 里没有声音，就不播。
 */
const D = 'DATA/Particles/';
const SIDE: Record<number, { beam: string; hit: string[] }> = {
  100: { beam: D + 'order_spawn_turret_beam', hit: [D + 'orderturretfire_tar', D + 'order_turret_beam_tar'] },
  200: { beam: D + 'chaos_spawn_turret_beam', hit: [D + 'chaos_turret_beam_tar'] },
};
const HIT_BONE = 'C_Buffbone_Glb_Center_Loc';
const grp = (n: string) => (/_Bloom_/.test(n) ? 'env_map11_bloom' : 'buildings');
function lcg(seed: number) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

type BoneFn = (u: Unit, name: string) => THREE.Vector3 | null;
type SoundFn = (group: string, name: string, pos: [number, number]) => number[];
export class FountainFx {
  rand = lcg(0x6f0a17);
  ready: Promise<void>;
  private beams = new Map<Unit, { sys: SystemInstance | null; target: Unit; ids: number[] }>();
  /** 播过的系统 / 声音（调试、录像对照用） */
  log: { t: number; shrine: number; kind: string; system?: string; sound?: string }[] = [];
  time = 0;
  constructor(public svfx: StructureVfx, public bone: BoneFn, public ground: (x: number, z: number) => number, public snd: SoundFn, public stopSnd: (ids: number[]) => void) {
    this.ready = svfx.preloadPack('fountain').then(() => undefined).catch(() => undefined);
  }
  private joint2(u: Unit) { return this.bone(u, 'joint2') ?? new THREE.Vector3(u.x, this.ground(u.x, u.z) + 520, u.z); }
  private center(t: Unit) { return this.bone(t, HIT_BONE) ?? new THREE.Vector3(t.x, this.ground(t.x, t.z) + 100, t.z); }
  private sound(u: Unit, kind: string, name: string | null | undefined, pos: [number, number]) {
    if (!name) return [];
    const ids = this.snd(grp(name), name, pos); this.log.push({ t: this.time, shrine: u.id, kind, sound: name }); return ids;
  }
  private def(path: string) { return (this.svfx.findDef(path)?.def ?? null) as any; }
  private endBeam(u: Unit) { const c = this.beams.get(u); if (!c) return; c.sys?.stop(); this.stopSnd(c.ids); this.beams.delete(u); }

  update(W: World, _alpha: number) {
    this.time = W.time;
    if (!W.classic) { if (this.beams.size) this.clear(); return; }
    for (const team of [100, 200] as const) {
      const u = W.shrine[team]; if (!u) continue;
      // 塔有目标就从 joint2 连到目标（targetLaserEffects）
      const t = u.alive && u.target?.alive ? u.target : null; const cur = this.beams.get(u);
      if (cur && cur.target === t) continue;
      if (cur) this.endBeam(u);
      if (!t) continue;
      const path = SIDE[team].beam; const def = this.def(path); if (!def) { this.svfx.cache.missing.add(path); continue; }
      const j = this.joint2(u); const tgt = t;
      const sys = this.svfx.playSystem(path, false, { rand: this.rand, ground: this.ground, untilStopped: true, follow: () => ({ pos: j }), target: () => (tgt.alive && u.target === tgt ? this.center(tgt) : null) });
      this.log.push({ t: this.time, shrine: u.id, kind: 'laser', system: path.split('/').pop() });
      const at: [number, number] = [u.x, u.z];
      const ids = [...this.sound(u, 'laserCast', def.soundOnCreate, at), ...this.sound(u, 'laserLoop', def.soundPersistent, at)];
      this.beams.set(u, { sys, target: t, ids });
    }
  }
  /** 塔普攻伤害事件 → 命中点特效 + 命中系统自带的声音 */
  onEvent(e: GameEvent, W: World) {
    if (e.t !== 'damage' || !e.atk || !W.classic || !e.src || e.src.sub !== 'shrine' || e.src.kind !== 'turret') return;
    const u = e.src, t = e.u; const hits = SIDE[u.team]?.hit; if (!hits) return;
    const last = this.center(t).clone();
    for (const path of hits) {
      const def = this.def(path); if (!def) { this.svfx.cache.missing.add(path); continue; }
      this.svfx.playSystem(path, false, { rand: this.rand, ground: this.ground, follow: () => { if (t.alive) last.copy(this.center(t)); return { pos: last }; } });
      this.log.push({ t: this.time, shrine: u.id, kind: 'hit', system: path.split('/').pop() });
      this.sound(u, 'hit', def.soundOnCreate, [t.x, t.z]);
    }
  }
  clear() { for (const u of [...this.beams.keys()]) this.endBeam(u); this.log.length = 0; }
}
