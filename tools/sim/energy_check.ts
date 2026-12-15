/** 能量系统自检。用法：npx tsx tools/sim/energy_check.ts */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World } from '../../src/game/sim/world';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import { loadShop } from '../../src/game/sim/shop';
import { pickLineup } from '../../src/game/lineup';
import { canCast, tryCast, spellInfo } from '../../src/game/sim/spells';
import { ENERGY_CAP, ENERGY_REGEN, isEnergy } from '../../src/game/sim/energy';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';

const PUB = 'assets_riot/public';
(globalThis as any).fetch = async (url: string) => { const p = PUB + url; const b = fs.readFileSync(p); return { ok: true, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + nbLimit(b)) }; };
function nbLimit(b: Buffer) { return b.byteOffset + b.byteLength; }

async function main() {
  const ver = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/current.json`, 'utf8')).version;
  const m = JSON.parse(fs.readFileSync(`${PUB}/riot/map/map12/map.json`, 'utf8')); const nb = fs.readFileSync(`${PUB}/riot/map/map12/${m.navgrid.file}`);
  const N = m.navgrid.width * m.navgrid.height; const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength);
  const nav = new NavGrid(m.navgrid, new Uint16Array(ab, m.navgrid.flagsOffset, N), new Float32Array(ab, m.navgrid.heightsOffset, N));
  const rules = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/map12.json`, 'utf8'));
  const pool: ChampDef[] = champs.champions.filter(c => SPELLS[c.id] && fs.existsSync(`${PUB}/riot/rules/champions/${c.id}.json`)).map(c => {
    const dd = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/${ver}/data/zh_CN/champion/${c.id}.json`, 'utf8')).data[c.id];
    const r = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/champions/${c.id}.json`, 'utf8'));
    return { id: c.id, key: c.id.toLowerCase(), name: dd.name, dd: { ...dd, spells: dd.spells.map((s: any) => ({ ...s, image: '' })) }, rules: r, spells: SPELLS[c.id] ?? {}, ranged: dd.stats.attackrange > 300, skinRed: c.red };
  }).filter(d => d.rules);
  const w = new World(nav, rules, m.placements, (maps as any).maps.map12.lanes.mid);
  w.shop = await loadShop(ver);
  const LU = pickLineup(pool, { get: (k: string) => ({ blue: 'LeeSin,Zed,Annie,Ashe,Garen', red: 'MasterYi,Lux,Malphite,Darius,Ezreal' } as any)[k] ?? null, has: (k: string) => k==='blue'||k==='red' });
  for (let i = 0; i < 5; i++) { w.addChampion(LU.blue[i], 100, i); w.addChampion(LU.red[i], 200, i); }
  for (const u of w.units) if (u.kind==='champion') { u.controlled = true; w.cmdStop(u); }
  const by = (id: string, team: number) => w.units.find(u => u.kind==='champion' && u.def?.id===id && u.team===team)!;
  const ok: string[] = [], bad: string[] = [];
  const check = (n: string, c: boolean, e='') => { (c?ok:bad).push(`${c?'OK':'FAIL'} ${n} ${e}`); };

  const lee = by('LeeSin', 100), zed = by('Zed', 100), ann = by('Annie', 100);
  check('李青是能量英雄', isEnergy(lee) && lee.parType==='energy', `parType=${lee.parType}`);
  check('劫是能量英雄', isEnergy(zed) && zed.parType==='energy', `parType=${zed.parType}`);
  check('安妮是法力英雄', !isEnergy(ann) && ann.parType==='mana', `parType=${ann.parType} maxMp=${ann.maxMp}`);
  check('李青上限 200', lee.maxMp === ENERGY_CAP && lee.mp === ENERGY_CAP, `max=${lee.maxMp} mp=${lee.mp}`);
  check('劫上限 200', zed.maxMp === ENERGY_CAP, `max=${zed.maxMp}`);
  check('李青每秒回复 10', Math.abs(lee.mpRegen - ENERGY_REGEN)<1e-6, `regen=${lee.mpRegen}`);
  check('劫每秒回复 10', Math.abs(zed.mpRegen - ENERGY_REGEN)<1e-6, `regen=${zed.mpRegen}`);

  // 装备法力不加到能量池
  const manaItem = w.shop.find(i => i.stats.mp > 0);
  if (manaItem) {
    const before = lee.maxMp;
    lee.items.push(manaItem.id);
    const { addStats } = await import('../../src/game/sim/shop');
    addStats(lee.itemStats, manaItem.stats);
    w.champStats(lee, true);
    check('能量英雄不吃装备法力', lee.maxMp === ENERGY_CAP && lee.maxMp === before, `item=${manaItem.name} +${manaItem.stats.mp} max=${lee.maxMp}`);
  } else check('商店里有法力装（用于上一则）', false, 'none');

  // 李青 Q 消耗 50
  lee.mp = ENERGY_CAP; for (const s of lee.spells) { if (s.rank<1) s.rank=1; s.cd=0; }
  const costQ = spellInfo(lee, 'Q').cost;
  check('李青 Q 消耗 50（与 wad / DD 一致）', costQ === 50, `cost=${costQ}`);
  zed.mp = ENERGY_CAP; for (const s of zed.spells) { if (s.rank<1) s.rank=1; s.cd=0; }
  const zq = spellInfo(zed, 'Q').cost;
  check('劫 1 级 Q 消耗 75（与 wad / DD 一致）', zq === 75, `cost=${zq} rank=${spellInfo(zed,'Q').rank}`);

  const tgt = by('MasterYi', 200);
  tgt.x = lee.x + 100; tgt.z = lee.z;
  check('李青能量足够时可施放 Q', canCast(w, lee, 'Q'), `mp=${lee.mp} cost=${costQ}`);
  const r = tryCast(w, lee, 'Q', { x: tgt.x, z: tgt.z, unit: tgt });
  check('李青 Q 扣 50 能量', r === true && Math.abs(lee.mp - (ENERGY_CAP - 50))<0.1, `ret=${r} mp=${lee.mp}`);

  lee.mp = 10;
  check('能量不足时不能施放', !canCast(w, lee, 'Q'), `mp=${lee.mp}`);

  // 回复：5 秒应回 50
  lee.mp = 100;
  const dt=1/30; for (let t=0;t<5;t+=dt) { w.step(dt); }
  check('5 秒回复约 50 能量（10/秒）', Math.abs(lee.mp - 150)<1.0, `mp=${lee.mp.toFixed(1)}`);

  console.log(ok.join('\n'));
  if (bad.length) { console.log('---'); console.log(bad.join('\n')); process.exit(1); }
  console.log('ALL OK');
}
main();
