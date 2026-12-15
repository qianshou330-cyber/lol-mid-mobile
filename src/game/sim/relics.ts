/**
 * 大乱斗血包（HA_AP_HealthRelic）。world.ts 只在构造摆放和 step() 里调用本文件。
 * 生命回复比例 / 半径 / 延迟：wad HowlingAbyssRelicAura_AOE。
 * 首刷、重生、法力按缺失生命/法力、光束打双方：Wiki https://wiki.leagueoflegends.com/en-us/Health_Relic （非 wad 读数，V8.11）。
 */
import cfgJson from '../../../config/relics.json';
import { SHARED_VFX, type VfxSprite } from './data';
import type { MapPlacement } from '../../assets/model';
import type { Relic, World, Unit } from './world';
import { dhypot } from './dmath'; // 联机第 ③ 步 A：确定性数学（跨引擎位一致）

const WAD = cfgJson.wad;
const WIKI = cfgJson.wiki;

export const RELIC_CFG = cfgJson;

export function isApHealthRelic(p: MapPlacement): boolean {
  const rec = (p.record ?? '').toLowerCase();
  const unit = (p.unit ?? '').toLowerCase();
  const name = (p.name ?? '').toLowerCase();
  if (rec.includes('ha_fb_healthrelic') || unit.includes('ha_fb_healthrelic') || name.includes('ha_fb_healthrelic')) return false;
  return rec.includes('ha_ap_healthrelic') || unit.includes('ha_ap_healthrelic');
}

/** 按沿路位置分成 inner / outer：x+z 从小到大是蓝内、蓝外、红外、红内。 */
export function classifyRelicRing(relics: Relic[]): void {
  const sorted = [...relics].sort((a, b) => (a.x + a.z) - (b.x + b.z));
  if (sorted.length !== 4) {
    // 不足 4 个时：离四件中点更近的当 outer
    const cx = relics.reduce((s, r) => s + r.x, 0) / Math.max(1, relics.length);
    const cz = relics.reduce((s, r) => s + r.z, 0) / Math.max(1, relics.length);
    const d = relics.map(r => ({ r, d: dhypot(r.x - cx, r.z - cz) }));
    d.sort((a, b) => a.d - b.d);
    const nOuter = Math.ceil(relics.length / 2);
    d.forEach((e, i) => { e.r.ring = i < nOuter ? 'outer' : 'inner'; });
    return;
  }
  sorted[0].ring = 'inner';
  sorted[1].ring = 'outer';
  sorted[2].ring = 'outer';
  sorted[3].ring = 'inner';
}

export function firstSpawnAt(ring: Relic['ring']): number {
  return ring === 'inner' ? WIKI.innerFirst : WIKI.outerFirst;
}

export function makeRelic(p: MapPlacement): Relic {
  return { x: p.position[0], z: p.position[2], availableAt: 0, up: false, ring: 'outer', beamAt: null };
}

export function finalizeRelics(relics: Relic[]): void {
  classifyRelicRing(relics);
  for (const r of relics) {
    r.availableAt = firstSpawnAt(r.ring);
    r.up = false;
    r.beamAt = null;
  }
}

function missing(cur: number, max: number) { return Math.max(0, max - cur); }

function healMissing(w: World, u: Unit, hpPct: number, manaPct: number) {
  const h0 = u.hp, m0 = u.mp;
  if (hpPct) u.hp = Math.min(u.maxHp, u.hp + missing(u.hp, u.maxHp) * hpPct);
  if (manaPct && u.parType !== 'energy' && u.parType !== 'none') u.mp = Math.min(u.maxMp, u.mp + missing(u.mp, u.maxMp) * manaPct);
  w.restoreEvt(u, h0, null, 'relic', m0);
}

/** 范围内多名英雄同时碰到时取最近的（推断，Wiki 未写）。 */
function nearestChampion(w: World, x: number, z: number, radius: number): Unit | undefined {
  let best: Unit | undefined, bestD = radius;
  for (let _i1 = 0, _a1 = w.units; _i1 < _a1.length; _i1++) { const u = _a1[_i1];
    if (u.kind !== 'champion' || !u.alive) continue;
    const d = dhypot(u.x - x, u.z - z);
    if (d < bestD) { best = u; bestD = d; }
  }
  return best;
}

export function stepRelics(w: World): void {
  if (w.classic || !w.relics.length) return;
  const T = w.time;
  const vfxPickup = SHARED_VFX.relic?.pickup as VfxSprite | undefined;
  w.relics.forEach((r, i) => {
    if (r.beamAt != null && T >= r.beamAt) {
      for (let _i2 = 0, _a2 = w.units; _i2 < _a2.length; _i2++) { const u = _a2[_i2];
        if (u.kind !== 'champion' || !u.alive) continue;
        if (dhypot(u.x - r.x, u.z - r.z) < WAD.healingRadius) {
          healMissing(w, u, WAD.missingHealthRestoreMult, WIKI.beamMissingMana);
        }
      }
      if (vfxPickup) w.events.push({ t: 'vfx', s: { ...vfxPickup, size: 520, life: 0.9 }, x: r.x, z: r.z });
      r.availableAt = T + WIKI.respawnFromBeam;
      r.beamAt = null;
    }
    if (!r.up && r.beamAt == null && T >= r.availableAt) {
      r.up = true;
      w.events.push({ t: 'relic', i, on: true });
    }
    if (!r.up) return;
    const c = nearestChampion(w, r.x, r.z, WAD.triggerRadius);
    if (!c) return;
    r.up = false;
    r.beamAt = T + WAD.aoeDelay;
    healMissing(w, c, WAD.initialContactRestoreMult, WIKI.pickupMissingMana);
    w.events.push({ t: 'relic', i, on: false });
    if (vfxPickup) w.events.push({ t: 'vfx', s: { ...vfxPickup, size: 260, life: 0.8 }, x: c.x, z: c.z, follow: c });
  });
}
