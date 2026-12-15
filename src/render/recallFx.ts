import * as THREE from 'three';
import type { StructureVfx, SystemInstance } from './vfx/runtime';
import type { World, Unit, GameEvent } from '../game/sim/world';
/**
 * M5.5 第 2 批：峡谷回城的原版特效 + 声音（只读模拟事件 `{ t: 'recall' }`，不改模拟）。
 *  - 引导（事件 channel，起手 0.5 秒之后）：Shared/Particles/TeleportHome，跟随回城单位的脚下；持续音取该系统自带的 soundPersistent
 *    （Play_sfx_Recall_Shared_buffactivate，gameplay 银行，约 10 秒）。被打断（interrupt）时粒子 fadeOut 0.25 秒、声音 0.3 秒淡出；
 *  - 到达（事件 arrive）：引导系统 stop()，在落点播 Shared/Particles/teleportarrive + 它的 soundPersistent（Play_sfx_Recall_return）。
 * 系统定义来自 shared.cdtb.bin.json，由 tools/convert/vfx_recall.py 转成 vfx/recall 包（贴图全部来自本机 Global.wad，没有缺的）。
 * 只给玩家队伍看得见的单位播（战争迷雾里的回城声音 / 特效不播，Wiki 说回城在迷雾里本来就不可见）。
 * 不做：皮肤专属回城粒子（只做默认 TeleportHome）；动画自带的粒子 / 声音事件；强化回城（SuperRecall，男爵遗留）；回城中途放弃时的 winddown 动作（wad mNoWinddownIfCancelled = true）。
 */
export const RECALL_FX = { home: 'Shared/Particles/TeleportHome', arrive: 'Shared/Particles/teleportarrive', group: 'gameplay' };
function lcg(seed: number) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
type SoundFn = (group: string, name: string, pos: [number, number]) => number[];
export class RecallFx {
  rand = lcg(0x2ec411); ready: Promise<void>;
  private ch = new Map<Unit, { sys: SystemInstance | null; ids: number[] }>();
  log: { t: number; kind: string; system?: string; sound?: string; ok?: boolean }[] = [];
  time = 0;
  /** gap/vfx_ingame：true = 引导段的原版 TeleportHome 粒子不播（src/render/wrfx 的 WR 回城法阵接管），到达特效 / 声音不变 */
  hideFx = false;
  /** 第七轮：true = 到达段原版 teleportarrive 粒子也不播（wrfx 'wr' 模式用自己重建的到达）。默认 false：到达播原版粒子（颜色来自 wad 的 color_bluefade 查找贴图） */
  hideArrive = false;
  constructor(public svfx: StructureVfx, public ground: (x: number, z: number) => number, public snd: SoundFn, public stopSnd: (ids: number[]) => void, public seen: (u: Unit) => boolean) {
    this.ready = svfx.preloadPack('recall').then(() => undefined).catch(() => undefined);
  }
  private def(path: string) { return (this.svfx.findDef(path)?.def ?? null) as any; }
  private at(u: Unit) { const p = new THREE.Vector3(u.x, this.ground(u.x, u.z), u.z); return () => { p.set(u.x, this.ground(u.x, u.z), u.z); return { pos: p }; }; }
  private end(u: Unit, fade: boolean) { const c = this.ch.get(u); if (!c) return; if (fade) c.sys?.fadeOut(0.25); else c.sys?.stop(); this.stopSnd(c.ids); this.ch.delete(u); }
  onEvent(e: GameEvent, W: World) {
    if (e.t !== 'recall') return; this.time = W.time;
    const u = e.u;
    if (e.ev === 'channel') {
      this.end(u, true); if (!this.seen(u)) return;
      const def = this.def(RECALL_FX.home); if (!def) { this.svfx.cache.missing.add(RECALL_FX.home); this.log.push({ t: W.time, kind: 'home', system: RECALL_FX.home, ok: false }); return; }
      const sys = this.hideFx ? null : this.svfx.playSystem(RECALL_FX.home, false, { rand: this.rand, ground: this.ground, follow: this.at(u) }); // gap/vfx_ingame：hideFx = WR 回城法阵接管画面，声音照旧
      const ids = def.soundPersistent ? this.snd(RECALL_FX.group, def.soundPersistent, [u.x, u.z]) : [];
      this.ch.set(u, { sys, ids }); this.log.push({ t: W.time, kind: 'home', system: RECALL_FX.home, sound: def.soundPersistent, ok: !!sys });
    } else if (e.ev === 'interrupt') { this.end(u, true); this.log.push({ t: W.time, kind: 'interrupt' }); }
    else if (e.ev === 'arrive') {
      this.end(u, false); if (!this.seen(u)) return;
      const def = this.def(RECALL_FX.arrive); if (!def) { this.svfx.cache.missing.add(RECALL_FX.arrive); this.log.push({ t: W.time, kind: 'arrive', system: RECALL_FX.arrive, ok: false }); return; }
      const p = new THREE.Vector3(e.x, this.ground(e.x, e.z), e.z);
      const sys = this.hideArrive ? null : this.svfx.playSystem(RECALL_FX.arrive, false, { rand: this.rand, ground: this.ground, follow: () => ({ pos: p }) }); // 第五轮：wrfx 接管时到达特效（原版 teleportarrive，黄绿色粗光柱 + 地面光）也不播，由 wrfx 的蓝色到达光柱 / 法阵接管；声音照旧
      if (def.soundPersistent) this.snd(RECALL_FX.group, def.soundPersistent, [e.x, e.z]);
      this.log.push({ t: W.time, kind: 'arrive', system: RECALL_FX.arrive, sound: def.soundPersistent, ok: !!sys });
    }
  }
  clear() { for (const u of [...this.ch.keys()]) this.end(u, false); this.log.length = 0; }
}
