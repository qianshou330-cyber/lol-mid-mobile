/** 装备第 4 批自检：21 件主动 + 物品栏冷却 + AI。用法：npx tsx tools/sim/items_b4_check.ts */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World, Unit } from '../../src/game/sim/world';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import { loadShop, zeroStats } from '../../src/game/sim/shop';
import { itemDv, itemHotkeys, itemSlotFromHotkey } from '../../src/game/sim/items';
import { pickLineup } from '../../src/game/lineup';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';

const PUB = 'assets_riot/public';
(globalThis as any).fetch = async (url: string) => {
  const p = PUB + url; const b = fs.readFileSync(p);
  return { ok: true, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
};

const nearly = (a: number, b: number, eps = 1e-2) => Math.abs(a - b) <= eps;
let fail = 0;
function ok(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  ok  ${name}${detail ? '  ' + detail : ''}`);
  else { console.log(`  FAIL ${name}${detail ? '  ' + detail : ''}`); fail++; }
}

function clearItems(w: World, u: Unit) {
  u.items = []; u.itemStats = zeroStats(); w.items?.reset(u); w.champStats(u, true);
}
function give(w: World, u: Unit, id: string) {
  const it = w.shop.find(s => s.id === id);
  if (!it) throw new Error(`shop missing ${id}`);
  const sh = w.shrine[u.team]; u.x = u.px = sh.x; u.z = u.pz = sh.z;
  u.gold += it.price + 1;
  if (!w.buy(u, it)) throw new Error(`buy failed ${id} gold=${u.gold} n=${u.items.length} can=${w.canShop(u)}`);
}
function evItem(w: World, id: string, key?: string) {
  return w.events.filter((e: any) => e.t === 'item' && e.id === id && (!key || e.key === key)) as any[];
}
function advance(w: World, sec: number) {
  (w as any).time += sec;
  w.items!.tick(sec);
}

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
  const LU = pickLineup(pool, { get: (k: string) => ({ blue: 'Garen,Annie,Ashe,Ezreal,Darius', red: 'Malphite,Lux,Yasuo,Soraka,Vayne' } as any)[k] ?? null, has: (k: string) => k === 'blue' || k === 'red' });
  for (let i = 0; i < 5; i++) { w.addChampion(LU.blue[i], 100, i); w.addChampion(LU.red[i], 200, i); }
  const by = (id: string, team: number) => w.units.find(u => u.kind === 'champion' && u.def?.id === id && u.team === team)!;
  const gar = by('Garen', 100), ann = by('Annie', 100), mal = by('Malphite', 200), lux = by('Lux', 200);

  const IDS = ['2420','3077','3140','2065','2522','3074','3107','3109','3139','3142','3143','3146','3152','3157','3190','3222','3748','4003','6631','6698','4004'];
  console.log('商店和键位');
  for (const id of IDS) ok(`商店收录 ${id}`, !!w.shop.find(s => s.id === id));
  ok('快捷键 1/2/3/5/6/7', itemHotkeys().join('') === '123567');
  ok('键 4 不占用槽位', itemSlotFromHotkey('4') === null && itemSlotFromHotkey('1') === 0 && itemSlotFromHotkey('7') === 5);

  console.log('wad 冷却（含大乱斗覆盖）');
  ok('兰顿大乱斗 CD=75', itemDv('3143', 'Cooldown') === 75);
  ok('钢铁烈阳大乱斗 CD=75', itemDv('3190', 'Cooldown') === 75);
  ok('中娅 CD=120 时长 2.5', itemDv('3157', 'Cooldown') === 120 && itemDv('3157', 'Duration') === 2.5);
  ok('水银饰带 CD=90', itemDv('3140', 'Cooldown') === 90);
  ok('提亚马特 CD=10，主动 0.75 AD，范围 450', itemDv('3077', 'Cooldown') === 10 && nearly(itemDv('3077', 'ActiveADRatio'), 0.75) && itemDv('3077', 'Radius') === 450);
  ok('贪欲九头蛇大乱斗主动 1.0 AD', nearly(itemDv('3074', 'ActiveADRatio'), 1));
  ok('救赎治疗 150–350，真实伤害 10% 最大生命', itemDv('3107', 'HealMin') === 150 && itemDv('3107', 'HealMax') === 350 && nearly(itemDv('3107', 'DamageToChampions'), 0.1));

  console.log('World.useItem 与冷却');
  clearItems(w, ann); give(w, ann, '3077');
  const slot = ann.items.indexOf('3077');
  ann.x = mal.x - 80; ann.z = mal.z; ann.px = ann.x; ann.pz = ann.z;
  mal.hp = mal.maxHp = 8000; mal.armor = 0; mal.mr = 0; mal.buffs = [];
  ann.ad = 100; ann.buffs = [];
  w.events.length = 0;
  const used = w.useItem(ann, slot);
  const cd = w.items!.itemCd(ann, slot);
  const maxCd = w.items!.itemMaxCd(ann, slot);
  const ev = evItem(w, '3077', 'active')[0];
  ok('第一次 useItem 成功', used === true);
  ok('使用后进入 10 秒冷却', nearly(cd, 10, 0.05) && nearly(maxCd, 10, 0.05), `cd=${cd} max=${maxCd}`);
  ok('主动打出 0.75 AD', ev && nearly(ev.amount, 75, 0.5), `amt=${ev?.amount}`);
  const used2 = w.useItem(ann, slot);
  ok('冷却中第二次 useItem 失败', used2 === false);

  console.log('中娅 / 探索者金身');
  clearItems(w, ann); give(w, ann, '3157');
  const zslot = ann.items.indexOf('3157');
  ann.hp = ann.maxHp; ann.invuln = false; ann.buffs = [];
  w.events.length = 0;
  ok('中娅 useItem 成功', w.useItem(ann, zslot) === true);
  ok('金身期间 invuln', !!ann.invuln && evItem(w, '3157', 'stasis').some(e => e.on));
  const hp0 = ann.hp;
  w.damage(mal, ann, 500, 'magic', false);
  ok('金身期间不受伤害', ann.hp === hp0 && ann.alive);
  ok('中娅用完还在物品栏', ann.items.includes('3157'));
  advance(w, 2.6);
  ok('金身结束后 invuln 解除', ann.invuln === false);

  clearItems(w, ann); give(w, ann, '2420');
  const sslot = ann.items.indexOf('2420');
  const gold0 = ann.gold;
  w.events.length = 0;
  ok('探索者护臂 useItem 成功', w.useItem(ann, sslot) === true);
  ok('探索者护臂用完即毁，不退钱', !ann.items.includes('2420') && ann.gold === gold0 && evItem(w, '2420', 'consumed').length > 0);
  ok('探索者金身生效', !!ann.invuln);
  advance(w, 2.6);
  ok('探索者金身结束', ann.invuln === false);

  console.log('水银饰带净化');
  clearItems(w, ann);
  give(w, ann, '3140');
  w.addBuff(ann, { kind: 'stun', amount: 0, until: w.time + 3, src: mal });
  w.addBuff(ann, { kind: 'knockup', amount: 0, until: w.time + 1.5, src: mal });
  w.addBuff(ann, { kind: 'slow', amount: 0.4, until: w.time + 2, src: mal });
  ok('净化前有眩晕和击飞', ann.buffs.some(b => b.kind === 'stun') && ann.buffs.some(b => b.kind === 'knockup'));
  ok('水银饰带成功', w.useItem(ann, ann.items.indexOf('3140')) === true);
  ok('净化去掉眩晕和减速，保留击飞', !ann.buffs.some(b => b.kind === 'stun' || b.kind === 'slow') && ann.buffs.some(b => b.kind === 'knockup'));

  console.log('被动分裂与主动不互相取消');
  clearItems(w, ann); give(w, ann, '3077');
  ann.buffs = []; // 上一测水银保留的击飞不能带到这里，否则硬控会拦住主动
  // 再放一个友军目标旁边的敌人：用 lux 作为分裂目标（对面）
  const mid = (a: Unit, b: Unit) => { /* park */ void a; void b; };
  void mid;
  lux.hp = lux.maxHp = 8000; lux.armor = 0; lux.mr = 0;
  mal.hp = mal.maxHp = 8000; mal.armor = 0; mal.mr = 0;
  ann.x = 0; ann.z = 0; mal.x = 80; mal.z = 0; lux.x = 80; lux.z = 60;
  ann.ad = 100; ann.critChance = 0;
  w.events.length = 0;
  w.attackHit(ann, mal);
  const cleave = evItem(w, '3077', 'cleave');
  ok('提亚马特普攻分裂打到侧边敌人（安妮远程 20% AD）', cleave.length >= 1 && nearly(cleave[0].amount, 20, 0.5), `n=${cleave.length} amt=${cleave[0]?.amount}`);
  w.events.length = 0;
  w.useItem(ann, ann.items.indexOf('3077'));
  const act = evItem(w, '3077', 'active');
  ok('主动仍能打出（与被动不取消）', act.length >= 1 && nearly(act[0].amount, 75, 0.5), `amt=${act[0]?.amount}`);

  console.log('救赎延迟 2.5 秒');
  clearItems(w, ann); give(w, ann, '3107');
  ann.buffs = [];
  gar.x = ann.x; gar.z = ann.z; gar.hp = 200; gar.maxHp = 2000; gar.buffs = [];
  mal.x = ann.x + 40; mal.z = ann.z; mal.hp = mal.maxHp = 2000;
  w.events.length = 0;
  ok('救赎 useItem 成功', w.useItem(ann, ann.items.indexOf('3107')) === true);
  ok('刚使用时还没结算', evItem(w, '3107', 'pulse').length === 0 && evItem(w, '3107', 'cast').length === 1);
  advance(w, 2.4);
  ok('2.4 秒仍未结算', evItem(w, '3107', 'pulse').length === 0);
  advance(w, 0.2);
  ok('2.5 秒后脉冲结算', evItem(w, '3107', 'pulse').length === 1);
  ok('友军被治疗', evItem(w, '3107', 'heal').some(e => e.target === gar));
  ok('敌方英雄吃到真实伤害', evItem(w, '3107', 'pulse_dmg').some(e => e.target === mal));

  console.log('AI 主动（aiConsiderActives，不改 ai.ts）');
  clearItems(w, mal);
  give(w, mal, '3157');
  mal.controlled = false;
  mal.hp = mal.maxHp * 0.20;
  mal.x = ann.x + 100; mal.z = ann.z;
  mal.invuln = false;
  w.events.length = 0;
  w.items!.aiConsiderActives(mal);
  ok('低血量且附近有敌人时 AI 使用中娅', evItem(w, '3157', 'stasis').some(e => e.on) && !!mal.invuln);
  advance(w, 2.6);

  clearItems(w, mal); give(w, mal, '3077');
  mal.controlled = false;
  mal.hp = mal.maxHp; mal.ad = 100;
  mal.x = ann.x + 80; mal.z = ann.z;
  gar.x = mal.x + 60; gar.z = mal.z;
  ann.hp = ann.maxHp = 4000; gar.hp = gar.maxHp = 4000; ann.armor = 0; gar.armor = 0;
  w.events.length = 0;
  w.items!.aiConsiderActives(mal);
  ok('附近至少 2 名敌人时 AI 使用提亚马特', evItem(w, '3077', 'active').length >= 1);

  console.log('修正第 3 批：原生质护带平坦生命');
  clearItems(w, ann); give(w, ann, '2525');
  w.champStats(ann, true);
  ann.armor = 0; ann.mr = 0; ann.buffs = [];
  const maxBefore = ann.maxHp;
  const line = maxBefore * 0.30000001192092896;
  const hpAtTrig = line + 5;
  ann.hp = hpAtTrig;
  ann.alive = true;
  w.events.length = 0;
  w.damage(mal, ann, 30, 'true', false, { proc: true });
  const life = evItem(w, '2525', 'lifeline')[0];
  const bonus = 100 + (300 - 100) * (ann.level - 1) / 17;
  const dmg = (w.events.filter((e: any) => e.t === 'damage' && e.u === ann).pop() as any)?.amount ?? 0;
  const expectHp = hpAtTrig + bonus - dmg;
  const ratioHp = (hpAtTrig / maxBefore) * (maxBefore + bonus) - dmg;
  ok('原生质触发救主', !!life && ann.alive, `ev=${!!life} level=${ann.level} hp=${ann.hp.toFixed(1)} max=${ann.maxHp.toFixed(1)} dmg=${dmg}`);
  ok('最大生命加上平坦临时生命', life && nearly(ann.maxHp, maxBefore + bonus, 1.5), `max ${maxBefore}→${ann.maxHp} expect +${bonus.toFixed(1)}`);
  ok('当前生命按同一平坦值增加（再扣本次伤害），不是按比例', life && nearly(ann.hp, expectHp, 1.5) && ann.hp > ratioHp + 20,
    `hp=${ann.hp.toFixed(1)} expect=${expectHp.toFixed(1)} ratioWould=${ratioHp.toFixed(1)}`);

  const hpKeep = maxBefore - 80; // 低于新上限，到期后应原样保留
  ann.alive = true; ann.hp = hpKeep;
  const maxAtBuff = ann.maxHp;
  advance(w, 5.1);
  ok('到期后最大生命恢复，当前生命保留', nearly(ann.maxHp, maxBefore, 1.5) && nearly(ann.hp, hpKeep, 1.5),
    `max ${maxAtBuff}→${ann.maxHp} hp=${ann.hp.toFixed(1)} kept=${hpKeep}`);

  console.log('修正第 3 批：自然回复吃重伤和振奋，不吃治疗护盾强度');
  clearItems(w, ann);
  w.champStats(ann, true);
  ann.hp = Math.min(ann.hp, ann.maxHp * 0.5);
  const regen = ann.hpRegen;
  ok('有自然生命回复', regen > 0, `hpRegen=${regen}`);
  const h1 = ann.hp;
  const raw = regen * 1;
  ann.hp = Math.min(ann.maxHp, ann.hp + w.items!.modifyHeal(ann, raw, ann, 'regen'));
  ok('无修正时自然回复原值', nearly(ann.hp - h1, raw, 1e-3), `got=${(ann.hp - h1).toFixed(4)} raw=${raw.toFixed(4)}`);

  clearItems(w, ann); give(w, ann, '3065');
  w.champStats(ann, true);
  ann.hp = Math.min(ann.maxHp * 0.5, ann.maxHp - 50);
  const raw2 = ann.hpRegen * 1;
  const h2 = ann.hp;
  const got2 = w.items!.modifyHeal(ann, raw2, ann, 'regen');
  ok('振奋使自然回复 ×1.25', nearly(got2, raw2 * 1.25, 1e-3), `got=${got2.toFixed(4)} expect=${(raw2 * 1.25).toFixed(4)}`);
  void h2;

  // 挂上重伤
  clearItems(w, mal); give(w, mal, '3076');
  clearItems(w, ann);
  w.champStats(ann, true);
  ann.hp = ann.maxHp * 0.5; ann.buffs = []; ann.mr = 0; ann.armor = 0; ann.healShieldPower = 0;
  mal.hp = mal.maxHp; mal.x = ann.x + 50; mal.z = ann.z;
  w.events.length = 0;
  w.attackHit(ann, mal); // 棘刺在墨菲特身上，安妮打他才会被挂上重伤
  const raw3 = ann.hpRegen * 1;
  const got3 = w.items!.modifyHeal(ann, raw3, ann, 'regen');
  ok('重伤使自然回复 ×0.60', nearly(got3, raw3 * 0.6, 1e-3), `got=${got3.toFixed(4)} expect=${(raw3 * 0.6).toFixed(4)}`);

  // 治疗护盾强度不应作用于自然回复
  ann.healShieldPower = 0.5;
  const got4 = w.items!.modifyHeal(ann, 100, ann, 'regen');
  const got5 = w.items!.modifyHeal(ann, 100, ann, 'spell');
  ok('自然回复不吃治疗护盾强度', nearly(got4, 60, 0.1), `regen=${got4}`); // 仍有重伤 0.6
  ok('技能治疗仍吃治疗护盾强度（再被重伤）', nearly(got5, 100 * 1.5 * 0.6, 0.1), `spell=${got5}`);
  ann.healShieldPower = 0;

  if (fail) { console.log(`FAIL ${fail}`); process.exit(1); }
  console.log('ALL OK');
}

main().catch(e => { console.error(e); process.exit(1); });
