import * as THREE from 'three';
import type { StructureVfx } from './vfx/runtime';
import type { GameEvent, Unit, World } from '../game/sim/world';
import { SUMMONER_CFG } from '../game/sim/summoners';

/**
 * M5.3b 召唤师技能特效：走 src/render/vfx 运行时播原版 VfxSystemDefinitionData（tools/convert/vfx_def.py 的 smite 段导出）。
 *   惩戒命中：Shared/Particles/SS_BaseSmite（跟随目标）；二次升级（原始惩戒）后再叠宠物的 Items/110x/Particles/110x_SmiteChild；
 *   宠物进化：Items/110x/Particles/110x_SmiteUpgrade（跟随打野）。路径在 config/summoners.json spells.*.vfx（{pet} = 宠物物品号）。
 * gap B8：其余召唤师技能的原版粒子（数据包 /riot/vfx/summoners/，tools/convert/vfx_summoners.py 从 Shared 解析表导出，只存 .gap_assets）。
 *   只播依赖贴图 / 网格齐全的系统（defs.ready），缺图的系统不播、不拿别的图凑；闪现 / 治疗 / 屏障 / 净化原版 Shared 表里没有粒子系统，不做。
 *   系统 ↔ 时机按系统名对应（推断，见 B8/README）。持续型用 active 每帧读模拟状态（只读），buff / 标记 / 引导结束就收尾。
 * 只读模拟事件和状态；粒子随机数用独立 LCG，不消耗模拟的 Math.random。不改 runtime.ts。
 */
function lcg(seed: number) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
const SP = 'Shared/Particles/';
const Y = new THREE.Vector3(0, 1, 0);
export class SummonerFx {
  rand = lcg(0x5e1173); log: { t: number; system: string; ok: boolean }[] = [];
  /** gap B8：summoners 包里依赖齐全、可以播的系统 */
  ready = new Set<string>(); packReady: Promise<void>;
  private W: World | null = null; private dotLeft = new Map<Unit, number>();
  constructor(public svfx: StructureVfx, public ground: (x: number, z: number) => number, public myTeam: () => number | undefined = () => undefined) {
    this.packReady = svfx.loadPack('summoners').then(c => { for (const s of ((c.defs as any)?.ready ?? []) as string[]) this.ready.add(s); }).catch(() => { /* 包缺失（未导出）：只播惩戒 */ });
  }
  private at(u: Unit, h = 0) { const p = new THREE.Vector3(u.x, this.ground(u.x, u.z) + h, u.z); return () => { if (u.alive) p.set(u.x, this.ground(u.x, u.z) + h, u.z); return { pos: p }; }; }
  private play(path: string | undefined, u: Unit, pet: string) {
    if (!path) return; const sys = path.replace(/\{pet\}/g, pet);
    const inst = this.svfx.playSystem(sys, false, { follow: this.at(u), rand: this.rand, ground: this.ground });
    this.log.push({ t: performance.now() / 1000, system: sys, ok: !!inst }); if (this.log.length > 200) this.log.splice(0, 50);
  }
  /** gap B8：播 summoners 包里的系统（不在 ready 里的跳过并记日志）；active 给了就是持续型 */
  private sys(name: string, follow: () => { pos: THREE.Vector3; quat?: THREE.Quaternion } | null, active?: () => boolean) {
    const path = SP + name; let ok = false;
    if (this.ready.has(path)) ok = !!this.svfx.playSystem(path, false, { follow, rand: this.rand, ground: this.ground, ...(active ? { untilStopped: true, active } : {}) });
    this.log.push({ t: performance.now() / 1000, system: path, ok }); if (this.log.length > 200) this.log.splice(0, 50);
  }
  private spot(x: number, z: number) { const p = new THREE.Vector3(x, this.ground(x, z), z); return () => ({ pos: p }); }
  private buffOn(u: Unit, spell: string, kind?: string) { const W = this.W; return () => !!W && u.alive && u.buffs.some(b => b.data?.summoner === spell && b.until > W.time && (!kind || b.kind === kind)); }
  onEvent(e: GameEvent, W: World | null = this.W) {
    this.W = W;
    if (e.t === 'summoner') {
      const v = SUMMONER_CFG.spells[e.spell]?.vfx; const tg = e.target; const u = e.u;
      if (v && tg) { const pet = u.ai.pet?.item ?? ''; this.play(v.hit, tg, pet); if (e.tier >= 2 && pet) this.play(v.hitPrimal, tg, pet); }
      const S = W?.summoners;
      switch (e.spell) {
        case 'SummonerDot': if (tg && S) { this.dotLeft.set(tg, Infinity); this.sys('Global_SS_Ignite', this.at(tg), () => tg.alive && S.dots.some(d => d.t === tg && d.left > 0)); } break;
        case 'SummonerExhaust': if (tg) {
          this.sys('Global_SS_Exhaust', this.at(tg), () => tg.alive && !!W && ((tg.ai.sumExhaust as { until: number } | undefined)?.until ?? 0) > W.time);
          this.sys('Global_Slow', this.at(tg), this.buffOn(tg, 'SummonerExhaust', 'slow'));
        } break;
        case 'SummonerHaste': this.sys('Global_Haste', this.at(u), this.buffOn(u, 'SummonerHaste')); break;
        case 'SummonerSnowball': if (e.tier === 0 && W) {
          const p = [...W.projectiles].reverse().find(q => q.owner === u && q.alive && q.noWall); if (!p) break;
          const pos = new THREE.Vector3(), quat = new THREE.Quaternion().setFromAxisAngle(Y, Math.atan2(p.dx, p.dz));
          const mine = this.myTeam(); this.sys(mine === undefined || mine === u.team ? 'Summoner_Snowball_Mis' : 'Summoner_Snowball_Mis_Enemy',
            () => (p.alive ? { pos: pos.set(p.x, this.ground(p.x, p.z) + (p.y || 100), p.z), quat } : null), () => p.alive);
        } else if (e.tier === 1) this.sys('Summoner_Snowball_Dash_Cast', this.at(u)); break;
      }
    } else if (e.t === 'summonerFx') {
      const u = e.u, t = e.target, S = W?.summoners; if (!S) return;
      if (e.spell === 'SummonerSnowball') {
        if (e.ev === 'hit' && t) { this.sys('Summoner_Snowball_Explosion', this.spot(t.x, t.z)); this.sys('Summoner_Snowball_Tagged', this.at(t), () => t.alive && S.marks.get(u)?.t === t && S.marks.get(u)?.phase === 'mark'); }
        else if (e.ev === 'dash' && t) { this.sys('Summoner_Snowball_Tag_Activation', this.at(t)); this.sys('Summoner_Snowball_Dash', this.at(u), () => u.alive && S.marks.get(u)?.phase === 'dash'); }
        else if (e.ev === 'arrive') this.sys('Summoner_Snowball_Dash_Arrival', this.at(u));
      } else if (e.spell === 'SummonerTeleport' || e.spell === 'S12_SummonerTeleportUpgrade') {
        if (e.ev === 'channel') {
          this.sys('Teleport_Charge', this.at(u), () => u.alive && S.tps.get(u)?.phase === 'channel');
          this.sys('Teleport_Active', this.at(u), () => u.alive && S.tps.get(u)?.phase === 'channel');
          this.sys('Teleport_VerticalBeam', this.spot(e.x, e.z), () => S.tps.has(u));
        } else if (e.ev === 'travel') {
          const mine = this.myTeam(); this.sys(mine === undefined || mine === u.team ? 'Teleport_Travel_Unit_Ally' : 'Teleport_Travel_Unit_Enemy', this.at(u), () => u.alive && S.tps.get(u)?.phase === 'travel');
        } else if (e.ev === 'arrive') this.sys('Teleport_Arrival', this.spot(u.x, u.z));
        else if (e.ev === 'upgrade') this.sys('SummonerTeleportUpgrade_transform', this.at(u));
      }
    } else if (e.t === 'petEvolve') {
      const v = SUMMONER_CFG.spells.SummonerSmite?.vfx; this.play(v?.evolve, e.u, e.item);
    }
  }
  /** 每帧：点燃每跳（模拟 dots[].left 减少）播 Global_SS_Ignite_Tick */
  update(W: World | null) {
    this.W = W; const S = W?.summoners; if (!S || !this.dotLeft.size) return;
    for (const [t, last] of [...this.dotLeft]) {
      const d = S.dots.find(x => x.t === t); if (!d || !t.alive) { this.dotLeft.delete(t); continue; }
      if (d.left < last && last !== Infinity) this.sys('Global_SS_Ignite_Tick', this.at(t));
      this.dotLeft.set(t, d.left);
    }
  }
  clear() { this.dotLeft.clear(); }
}
