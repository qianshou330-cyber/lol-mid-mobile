/**
 * M5.4 第 2/3 批：眼 / 扫描的原版 VFX + 原版 Wwise 事件。只读 GameEvent，不改模拟。
 * 系统路径来自 items.bin ResourceResolver / JammerDevice skin0 绑定；未绑定的放置/存续粒子不播放。
 */
import * as THREE from 'three';
import { audio } from '../audio/audio';
import type { StructureVfx } from './vfx/runtime';
import type { World, Unit, GameEvent } from '../game/sim/world';
import cfg from '../../config/wards.json';

const VFX = (cfg as any).vfx as Record<string, { key?: string }>;
const SFX = (cfg as any).sfx as Record<string, string>;
const GROUP = SFX.group || 'items_global';

type Att = { att: { stop: () => void; fadeOut?: (t: number) => void; done?: boolean }; path: string };

export class WardFx {
  ready: Promise<void>;
  private log: { t: number; ev: string; system?: string }[] = [];
  private slots = new Map<string, Att>();
  private alpha = 1;
  constructor(private svfx: StructureVfx, private ground: (x: number, z: number) => number) {
    this.ready = Promise.all([
      this.svfx.preloadPack('wards').catch(() => undefined),
      audio.loadGroup(GROUP),
    ]).then(() => undefined);
  }
  private note(ev: string, system?: string) {
    this.log.push({ t: performance.now() / 1000, ev, system });
    if (this.log.length > 200) this.log.splice(0, 60);
  }
  private ev(name: string | undefined, pos: [number, number]) {
    if (!name) return;
    const ids = audio.eventNow(GROUP, name, { pos, bus: 'sfx' });
    if (!ids.length && !audio.has(GROUP, name)) this.note('sfx-miss:' + name);
  }
  private playAt(path: string | undefined, x: number, z: number) {
    if (!path) return;
    const at = new THREE.Vector3(x, this.ground(x, z), z);
    const inst = this.svfx.playSystem(path, false, { at, ground: this.ground });
    this.note(inst ? 'play' : 'fail', path);
  }
  private attach(u: Unit, path: string | undefined, key: string, persist: boolean) {
    if (!path) return;
    const cur = this.slots.get(key);
    if (cur && !(cur.att as any).done) return;
    const ground = this.ground;
    const getA = () => this.alpha;
    const att = this.svfx.attach(path, {
      pos: (out: THREE.Vector3) => {
        if (!persist && !u.alive) return false;
        const a = getA(); const x = u.px + (u.x - u.px) * a, z = u.pz + (u.z - u.pz) * a;
        out.set(x, ground(x, z), z); return true;
      },
      yaw: () => u.face,
    }, { noRotate: true, ground: this.ground, untilStopped: persist, end: persist ? 'fade' : 'stop', fadeOut: persist ? 0.4 : undefined });
    if (!att) { this.note('fail', path); return; }
    this.slots.set(key, { att: att as any, path });
    this.note(persist ? 'attach' : 'oneshot', path);
  }
  private drop(key: string, fade = true) {
    const s = this.slots.get(key); if (!s) return;
    if (fade && s.att.fadeOut) s.att.fadeOut(0.4); else s.att.stop();
    this.slots.delete(key);
  }

  onEvent(e: GameEvent) {
    if (e.t === 'death' && e.u.kind === 'ward') {
      const typ = e.u.ai?.wardType;
      if (typ === 'control') this.playAt(VFX.controlDeath?.key, e.u.x, e.u.z);
      this.ev(typ === 'control' ? SFX.endControl : typ === 'blue' ? undefined : SFX.endYellow, [e.u.x, e.u.z]);
      this.drop(`scan:${e.u.id}`, false);
      return;
    }
    if (e.t !== 'ward') return;
    const u = e.u, owner = e.owner, typ = e.wardType;
    if (e.ev === 'place' && u) {
      if (typ === 'yellow') this.ev(SFX.placeYellow, [u.x, u.z]);
      else if (typ === 'control') this.ev(SFX.placeControl, [u.x, u.z]);
      else if (typ === 'blue') this.ev(SFX.placeBlue, [u.x, u.z]);
    }
    if (e.ev === 'farsight') {
      const x = e.x ?? u?.x ?? 0, z = e.z ?? u?.z ?? 0;
      this.playAt(VFX.farsightRing?.key, x, z);
      this.playAt(VFX.farsightAudioVfx?.key, x, z);
      this.ev(SFX.farsightCast, [x, z]);
    }
    if (e.ev === 'detect' && u) {
      this.playAt(VFX.farsightTar?.key, e.target?.x ?? u.x, e.target?.z ?? u.z);
    }
    if (e.ev === 'oracle' && owner) {
      this.ev(SFX.oracleCast, [owner.x, owner.z]);
      this.ev(SFX.oracleOn, [owner.x, owner.z]);
      this.attach(owner, VFX.oracleBuff?.key, `oracle:${owner.id}`, true);
    }
    if (e.ev === 'oracleEnd' && owner) {
      this.drop(`oracle:${owner.id}`, true);
      this.playAt(VFX.oracleDeath?.key, owner.x, owner.z);
      this.ev(SFX.oracleOff, [owner.x, owner.z]);
    }
    if (e.ev === 'oracleAlert' && owner) this.playAt(VFX.oracleAlert?.key, owner.x, owner.z);
    if (e.ev === 'disable' && u) this.attach(u, VFX.sweepWardAvatar?.key, `scan:${u.id}`, true);
    if (e.ev === 'enable' && u) this.drop(`scan:${u.id}`, true);
  }

  update(_W: World, alpha: number) { this.alpha = alpha; }
  clear() { for (const k of [...this.slots.keys()]) this.drop(k, false); this.slots.clear(); }
  get debugLog() { return this.log; }
}
