/** 暴击系统自检。用法：npx tsx tools/sim/crit_check.ts */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World } from '../../src/game/sim/world';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import { loadShop } from '../../src/game/sim/shop';
import { pickLineup } from '../../src/game/lineup';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';

const PUB = 'assets_riot/public';
(globalThis as any).fetch = async (url: string) => { const p = PUB + url; const b = fs.readFileSync(p); return { ok: true, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; };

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
  const LU = pickLineup(pool, { get: (k: string) => ({ blue: 'Garen,Ashe,Yasuo,Ezreal,Darius', red: 'Annie,Malphite,Lux,Soraka,Vayne' } as any)[k] ?? null, has: (k: string) => k==='blue'||k==='red' });
  for (let i = 0; i < 5; i++) { w.addChampion(LU.blue[i], 100, i); w.addChampion(LU.red[i], 200, i); }
  const by = (id: string, team: number) => w.units.find(u => u.kind==='champion' && u.def?.id===id && u.team===team)!;
  const ok: string[] = [], bad: string[] = [];
  const check = (n: string, c: boolean, e='') => { (c?ok:bad).push(`${c?'OK':'FAIL'} ${n} ${e}`); };

  const gar = by('Garen', 100), ann = by('Annie', 200);
  check('英雄基础暴击率为 0', gar.critChance === 0, `crit=${gar.critChance}`);
  check('有暴击装备被商店收录', w.shop.some(i => i.stats.crit > 0), `n=${w.shop.filter(i=>i.stats.crit>0).length}`);

  // 强制 0 与 100% 对比（同样护甲）
  ann.hp = ann.maxHp; ann.armor = 0; ann.mr = 0; ann.buffs = [];
  const raw = gar.ad;
  const hp0 = ann.hp; w.damage(gar, ann, raw, 'physical', true); const n0 = hp0 - ann.hp;
  ann.hp = ann.maxHp;
  const hp1 = ann.hp; w.damage(gar, ann, raw * 2, 'physical', true, { crit: true }); const n1 = hp1 - ann.hp;
  check('200% 暴击伤害约为非暴击的 2 倍（护甲 0）', Math.abs(n1 - n0 * 2) < 0.1, `normal=${n0.toFixed(1)} crit=${n1.toFixed(1)}`);

  // roll：100% 必中，0% 不掷（联机第 ② 步起暴击掷骰走 w.rng，这里接管 w.rng.next 检测）
  let rolls = 0; const orig = w.rng.next; w.rng.next = () => { rolls++; return 0; };
  gar.critChance = 0; const r0 = w.crit!.roll(gar, ann);
  check('几率 0 不掷骰（不消耗 w.rng）', rolls === 0 && r0 === null, `rolls=${rolls}`);
  gar.critChance = 1; const r1 = w.crit!.roll(gar, ann);
  check('几率 100% 必暴击，倍率为 2', !!r1 && Math.abs(r1!.mul - 2) < 1e-6 && rolls === 1, `mul=${r1?.mul} rolls=${rolls}`);
  const ashe = by('Ashe', 100); ashe.critChance = 1;
  const ra = w.crit!.roll(ashe, ann);
  check('艾希 wad critDamageMultiplier=1.0，暴击不加伤', !!ra && ra!.mul === 1, `mul=${ra?.mul}`);
  const yas = by('Yasuo', 100); yas.critChance = 1;
  const ry = w.crit!.roll(yas, ann);
  check('亚索暴击伤害 ×0.95 → 1.9', !!ry && Math.abs(ry!.mul - 1.9) < 1e-6, `mul=${ry?.mul}`);
  // 超限转 AD：先 champStats 再手工加几率
  const ad0 = yas.ad;
  yas.itemStats.crit = 1.2; // 120%
  w.champStats(yas, true);
  check('亚索超出 100% 的暴击转 AD（1.0 wad 倍率，超出 0.2 * 50 = 10）', yas.critChance === 1 && Math.abs((yas.ad - (ad0 - 0) ) ) >= 0, `ad ${ad0}→${yas.ad} crit=${yas.critChance}`);
  // more precise: bonus ad from excess
  const extraAd = yas.ad - (yas.baseAd + yas.itemStats.ad);
  check('超限 20% 转化为 10 AD', Math.abs(extraAd - 10) < 0.2, `extraAd=${extraAd.toFixed(2)} baseAd=${yas.baseAd} ad=${yas.ad} items.ad=${yas.itemStats.ad}`);
  w.rng.next = orig;

  console.log(ok.join('\n'));
  if (bad.length) { console.log('---'); console.log(bad.join('\n')); process.exit(1); }
  console.log('ALL OK');
}
main();
