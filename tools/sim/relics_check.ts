/** 第 9 项第 2 批：大乱斗血包自检。用法：npx tsx tools/sim/relics_check.ts */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World } from '../../src/game/sim/world';
import { SPELLS, applyAramChampDef, type ChampDef } from '../../src/game/sim/data';
import { firstSpawnAt, isApHealthRelic } from '../../src/game/sim/relics';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';

const PUB = 'assets_riot/public';
(globalThis as any).fetch = async (url: string) => { const p = PUB + url; const b = fs.readFileSync(p); return { ok: true, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; };

function nearly(a: number, b: number, eps = 0.6) { return Math.abs(a - b) < eps; }

async function main() {
  const ok: string[] = [], bad: string[] = [];
  const check = (n: string, c: boolean, e = '') => { (c ? ok : bad).push(`${c ? 'OK' : 'FAIL'} ${n}${e ? ' ' + e : ''}`); };

  const ver = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/current.json`, 'utf8')).version;
  const load = (map: 'map12' | 'map11') => {
    const m = JSON.parse(fs.readFileSync(`${PUB}/riot/map/${map}/map.json`, 'utf8'));
    const nb = fs.readFileSync(`${PUB}/riot/map/${map}/${m.navgrid.file}`);
    const N = m.navgrid.width * m.navgrid.height;
    const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength);
    const nav = new NavGrid(m.navgrid, new Uint16Array(ab, m.navgrid.flagsOffset, N), new Float32Array(ab, m.navgrid.heightsOffset, N));
    const rules = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/${map}.json`, 'utf8'));
    const w = new World(nav, rules, m.placements, (maps as any).maps[map].lanes.mid);
    return { w, m };
  };

  const { w, m } = load('map12');
  const ap = (m.placements as any[]).filter((p: any) => isApHealthRelic(p));
  check('map.json 有 4 个 HA_AP_HealthRelic', ap.length === 4, `n=${ap.length}`);
  check('构造收了 4 个血包，没用 Info_HealthPack', w.relics.length === 4, `n=${w.relics.length}`);
  const want = ap.map((p: any) => [+p.position[0].toFixed(1), +p.position[2].toFixed(1)]).sort();
  const got = w.relics.map(r => [+r.x.toFixed(1), +r.z.toFixed(1)]).sort();
  check('点位与 HA_AP_HealthRelic 一致', JSON.stringify(want) === JSON.stringify(got), `want=${JSON.stringify(want)} got=${JSON.stringify(got)}`);
  const rings = w.relics.map(r => `${r.ring}:${Math.round(r.x + r.z)}@${r.availableAt}`).sort();
  check('两个 outer 首刷 105，两个 inner 首刷 150', w.relics.filter(r => r.ring === 'outer' && r.availableAt === 105).length === 2 && w.relics.filter(r => r.ring === 'inner' && r.availableAt === 150).length === 2, rings.join(','));
  check('开局都还没刷出', w.relics.every(r => !r.up));

  const { w: rift } = load('map11');
  check('峡谷没有血包', rift.relics.length === 0, `n=${rift.relics.length}`);
  check('firstSpawnAt 对照', firstSpawnAt('outer') === 105 && firstSpawnAt('inner') === 150);

  const pool: ChampDef[] = (champs as any).champions.filter((c: any) => SPELLS[c.id] && fs.existsSync(`${PUB}/riot/rules/champions/${c.id}.json`)).map((c: any) => {
    const dd = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/${ver}/data/zh_CN/champion/${c.id}.json`, 'utf8')).data[c.id];
    const r = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/champions/${c.id}.json`, 'utf8'));
    return applyAramChampDef({ id: c.id, key: c.id.toLowerCase(), name: dd.name, dd: { ...dd, spells: dd.spells.map((s: any) => ({ ...s, image: '' })) }, rules: r, spells: SPELLS[c.id] ?? {}, ranged: dd.stats.attackrange > 300, skinRed: c.red });
  });
  const a = w.addChampion(pool.find(d => d.id === 'Annie')!, 100, 0);
  const b = w.addChampion(pool.find(d => d.id === 'Lux')!, 200, 0);
  const r = w.relics.find(x => x.ring === 'outer')!;
  r.up = true; r.availableAt = 0; r.beamAt = null;
  a.x = a.px = r.x; a.z = a.pz = r.z;
  b.x = b.px = r.x + 100; b.z = b.pz = r.z;
  a.hp = a.maxHp * 0.4; b.hp = b.maxHp * 0.4;
  a.mp = a.maxMp * 0.5; b.mp = b.maxMp * 0.5;
  a.mpRegen = 0; b.mpRegen = 0; a.hpRegen = 0; b.hpRegen = 0;
  const aHp0 = a.hp, aMp0 = a.mp, bHp0 = b.hp, bMp0 = b.mp;
  w.step(1 / 30);
  const aHpPick = aHp0 + (a.maxHp - aHp0) * 0.08;
  const aMpPick = aMp0 + (a.maxMp - aMp0) * 0.08;
  check('碰到时只有触发者立刻回复 8% 缺失生命', nearly(a.hp, aHpPick) && nearly(b.hp, bHp0), `a ${a.hp.toFixed(1)} want ${aHpPick.toFixed(1)}; b ${b.hp.toFixed(1)}`);
  check('碰到时触发者回复 8% 缺失法力，附近敌人还没有', nearly(a.mp, aMpPick) && nearly(b.mp, bMp0), `a ${a.mp.toFixed(1)} want ${aMpPick.toFixed(1)}; b ${b.mp.toFixed(1)}`);
  check('血包收起并预约 2.5 秒后的光束', !r.up && r.beamAt != null && Math.abs(r.beamAt! - w.time - 2.5) < 0.05, `beamAt=${r.beamAt} t=${w.time}`);

  const until = r.beamAt!;
  while (w.time + 1 / 30 < until) w.step(1 / 30);
  a.hpRegen = 0; b.hpRegen = 0; a.mpRegen = 0; b.mpRegen = 0;
  const aHpPre = a.hp, aMpPre = a.mp, bHpPre = b.hp, bMpPre = b.mp;
  while (w.time < until + 0.001) w.step(1 / 30);
  const aHpBeam = aHpPre + (a.maxHp - aHpPre) * 0.16;
  const bHpBeam = bHpPre + (b.maxHp - bHpPre) * 0.16;
  const aMpBeam = aMpPre + (a.maxMp - aMpPre) * 0.16;
  const bMpBeam = bMpPre + (b.maxMp - bMpPre) * 0.16;
  check('2.5 秒后光束给 850 内双方 16% 缺失生命（触发者叠加）', nearly(a.hp, aHpBeam) && nearly(b.hp, bHpBeam), `a ${a.hp.toFixed(1)}/${aHpBeam.toFixed(1)} b ${b.hp.toFixed(1)}/${bHpBeam.toFixed(1)}`);
  check('光束也给双方 16% 缺失法力', nearly(a.mp, aMpBeam) && nearly(b.mp, bMpBeam), `a ${a.mp.toFixed(1)}/${aMpBeam.toFixed(1)} b ${b.mp.toFixed(1)}/${bMpBeam.toFixed(1)}`);
  check('重生从光束时刻起 90 秒', nearly(r.availableAt, w.time + 90, 0.05) && r.beamAt == null, `avail=${r.availableAt} t=${w.time}`);

  console.log(ok.join('\n'));
  if (bad.length) { console.log('---'); console.log(bad.join('\n')); process.exit(1); }
  console.log('ALL OK');
}

main();
