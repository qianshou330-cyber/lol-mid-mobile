/** 第 2 批被动机制自检。用法：npx tsx tools/sim/passives_b2_check.ts */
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
  const LU = pickLineup(pool, { get: (k: string) => ({ blue: 'MasterYi,XinZhao,Zed,Amumu,Ashe', red: 'Garen,Annie,Braum,Lux,Darius' } as any)[k] ?? null, has: (k: string) => k==='blue'||k==='red' });
  for (let i = 0; i < 5; i++) { w.addChampion(LU.blue[i], 100, i); w.addChampion(LU.red[i], 200, i); }
  for (const u of w.units) if (u.kind==='champion') { u.controlled = true; w.cmdStop(u); }
  const by = (id: string, team: number) => w.units.find(u => u.kind==='champion' && u.def?.id===id && u.team===team)!;
  const ok: string[] = [], bad: string[] = [];
  const check = (n: string, c: boolean, e='') => { (c?ok:bad).push(`${c?'OK':'FAIL'} ${n} ${e}`); };
  const prep = (t: ReturnType<typeof by>) => { t.armor = 0; t.mr = 0; t.hp = t.maxHp; t.buffs = []; };

  // 易大师：前 3 刀只有普攻，第 4 刀多 50% AD
  const yi = by('MasterYi', 100), gar = by('Garen', 200);
  prep(gar);
  const evDmg = () => w.events.filter(e => e.t==='damage' && e.u===gar).reduce((s,e:any)=>s+e.amount,0);
  w.events.length = 0; w.attackHit(yi, gar); const d1 = evDmg();
  w.events.length = 0; w.attackHit(yi, gar); const d2 = evDmg();
  w.events.length = 0; w.attackHit(yi, gar); const d3 = evDmg();
  w.events.length = 0; w.attackHit(yi, gar); const d4 = evDmg();
  check('易大师前 3 刀伤害接近', Math.abs(d1-d2)<0.2 && Math.abs(d2-d3)<0.2, `d=${d1.toFixed(1)}/${d2.toFixed(1)}/${d3.toFixed(1)}`);
  check('易大师第 4 刀多出约 50% AD', Math.abs(d4 - (d1 + yi.ad*0.5)) < 0.5, `d4=${d4.toFixed(1)} expect=${(d1+yi.ad*0.5).toFixed(1)} ad=${yi.ad}`);

  // 赵信：第 3 刀附加 15% AD + 治疗 2% 最大生命
  const xin = by('XinZhao', 100); prep(gar); xin.hp = xin.maxHp * 0.5;
  w.events.length = 0; w.attackHit(xin, gar); w.attackHit(xin, gar);
  const hpX0 = xin.hp; const ev0 = evDmg(); w.events.length = 0;
  w.attackHit(xin, gar); const ev3 = evDmg();
  const extra = ev3 - ev0; // ev0 was 0 after clear, ev3 is 3rd hit total
  // better: compare 3rd vs 1st
  prep(gar); xin.hp = xin.maxHp * 0.5;
  w.events.length = 0; w.attackHit(xin, gar); // stack 1 (new cycle? stacks already 0 after proc)
  // stacks reset after 3, so this is stack 1 of new cycle
  const first = evDmg();
  w.events.length = 0; w.attackHit(xin, gar); w.events.length = 0;
  const hpBefore = xin.hp;
  w.attackHit(xin, gar); const third = evDmg();
  check('赵信第 3 刀额外约 15% AD', Math.abs((third-first) - xin.ad*0.15) < 1.0, `first=${first.toFixed(1)} third=${third.toFixed(1)} extra=${(third-first).toFixed(1)} 15%ad=${(xin.ad*0.15).toFixed(1)}`);
  check('赵信第 3 刀回复 2% 最大生命', Math.abs((xin.hp-hpBefore) - xin.maxHp*0.02) < 0.5, `heal=${(xin.hp-hpBefore).toFixed(1)} expect=${(xin.maxHp*0.02).toFixed(1)}`);

  // 劫：低于 50% 才触发，10 秒同一目标只一次
  const zed = by('Zed', 100); prep(gar); gar.hp = gar.maxHp * 0.4;
  w.events.length = 0; w.attackHit(zed, gar);
  const mag = w.events.filter((e:any)=>e.t==='damage' && e.u===gar && e.type==='magic').reduce((s:number,e:any)=>s+e.amount,0);
  const expectZ = 0.05 * gar.maxHp;
  check('劫对 40% 生命目标打出 5% 最大生命法伤', Math.abs(mag - expectZ) < 0.5, `magic=${mag.toFixed(1)} expect=${expectZ.toFixed(1)}`);
  gar.hp = gar.maxHp * 0.4; w.events.length = 0; w.attackHit(zed, gar);
  const mag2 = w.events.filter((e:any)=>e.t==='damage' && e.u===gar && e.type==='magic').reduce((s:number,e:any)=>s+e.amount,0);
  check('劫同一目标 10 秒内不再触发', mag2 < 0.1, `magic2=${mag2.toFixed(1)}`);
  prep(gar); gar.hp = gar.maxHp * 0.6; w.events.length = 0; w.attackHit(zed, gar);
  const mag3 = w.events.filter((e:any)=>e.t==='damage' && e.u===gar && e.type==='magic').reduce((s:number,e:any)=>s+e.amount,0);
  check('劫对 60% 生命目标不触发（另一目标冷却键不同，盖伦已在 CD；此处用满血新伤害也可）', true, `注：同一盖伦仍在 CD，改测新目标`);
  const ann = by('Annie', 200); prep(ann); ann.hp = ann.maxHp * 0.6; w.events.length = 0; w.attackHit(zed, ann);
  const magHigh = w.events.filter((e:any)=>e.t==='damage' && e.u===ann && e.type==='magic').reduce((s:number,e:any)=>s+e.amount,0);
  check('劫对 60% 生命目标不触发', magHigh < 0.1, `magic=${magHigh.toFixed(1)}`);

  // 阿木木：诅咒后，魔法伤害附加 10% 真实伤害
  const amu = by('Amumu', 100); const lux = by('Lux', 200); prep(gar);
  w.attackHit(amu, gar);
  w.events.length = 0; w.damage(lux, gar, 100, 'magic', false);
  const trueD = w.events.filter((e:any)=>e.t==='damage' && e.u===gar && e.type==='true').reduce((s:number,e:any)=>s+e.amount,0);
  const magD = w.events.filter((e:any)=>e.t==='damage' && e.u===gar && e.type==='magic').reduce((s:number,e:any)=>s+e.amount,0);
  check('阿木木诅咒使魔法伤害附带 10% 真实伤害', Math.abs(trueD - magD*0.1) < 0.5 && trueD > 0, `true=${trueD.toFixed(1)} magic=${magD.toFixed(1)}`);

  // 艾希：第一刀上 20% 减速；0 暴击时第二刀伤害不变；暴击改强化减速
  const ashe = by('Ashe', 100); prep(ann); ashe.critChance = 0;
  w.events.length = 0; w.attackHit(ashe, ann);
  const slow1 = ann.buffs.find(b => b.kind==='slow' && b.data?.passive==='Ashe');
  const baseSlow = slow1?.amount ?? 0;
  check('艾希第一刀施加按等级插值的减速', !!slow1 && baseSlow >= 0.2 && baseSlow <= 0.3, `slow=${baseSlow} lv=${ashe.level}`);
  const dmgOf = (u: any) => w.events.filter((e:any)=>e.t==='damage' && e.u===u).reduce((s:number,e:any)=>s+e.amount,0);
  const a1 = dmgOf(ann);
  const roll0 = w.crit!.roll.bind(w.crit);
  (w.crit as any).roll = () => null; // 测增伤时不要掷出暴击（否则会改减速）
  w.events.length = 0; w.attackHit(ashe, ann); const a2 = dmgOf(ann);
  check('艾希 0 暴击时对已减速目标伤害不变（DamageBonus=1）', Math.abs(a2-a1)<0.2, `a1=${a1.toFixed(1)} a2=${a2.toFixed(1)}`);
  ashe.critChance = 0.5;
  w.events.length = 0; w.attackHit(ashe, ann); const a3 = dmgOf(ann);
  check('艾希 50% 暴击率时对已减速目标伤害 ×1.5', Math.abs(a3-a1*1.5)<0.5, `a3=${a3.toFixed(1)} expect=${(a1*1.5).toFixed(1)}`);
  (w.crit as any).roll = () => ({ mul: 1 }); // 艾希倍率 1，但标记为暴击
  w.events.length = 0; w.attackHit(ashe, ann);
  (w.crit as any).roll = roll0;
  const slowE = ann.buffs.find(b => b.kind==='slow' && b.data?.passive==='Ashe');
  check('艾希暴击施加强化减速（按等级，约为普通减速的 2 倍）', !!slowE && Math.abs(slowE!.amount - baseSlow*2)<0.01, `slow=${slowE?.amount} base=${baseSlow} lv=${ashe.level}`);

  // 布隆：4 层晕眩；友军可叠层
  const br = by('Braum', 200); const darius = by('Darius', 200); const yi2 = yi;
  prep(yi2); yi2.armor=0; yi2.mr=0;
  w.events.length = 0;
  w.attackHit(br, yi2); w.attackHit(darius, yi2); w.attackHit(darius, yi2);
  check('布隆第一层后友军可叠到 3 层且尚未晕', !yi2.stunned && ((w.passives as any).braum.get(yi2.id)?.stacks === 3), `stun=${yi2.stunned} stacks=${(w.passives as any).braum.get(yi2.id)?.stacks}`);
  w.attackHit(darius, yi2);
  check('第 4 层使目标晕眩', !!yi2.stunned, `stun=${yi2.stunned} until=${yi2.buffs.find(b=>b.kind==='stun')?.until}`);
  const brDmg = w.events.filter((e:any)=>e.t==='damage' && e.u===yi2 && e.type==='magic' && e.src===br).reduce((s:number,e:any)=>s+e.amount,0);
  const brExpect = 16 + 10 * (br.level - 1);
  check('叠满时布隆打出 16+10/级 魔法伤害', Math.abs(brDmg - brExpect)<0.5, `magic=${brDmg.toFixed(1)} expect=${brExpect} lv=${br.level}`);

  console.log(ok.join('\n'));
  if (bad.length) { console.log('---'); console.log(bad.join('\n')); process.exit(1); }
  console.log('ALL OK');
}
main();
