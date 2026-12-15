/** 第 1 批被动机制自检（无界面）。用法：在 /workspace/aram3d_gap 下 npx tsx tools/sim/passives_b1_check.ts */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World, type Unit } from '../../src/game/sim/world';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import { loadShop } from '../../src/game/sim/shop';
import { pickLineup } from '../../src/game/lineup';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';

const PUB = 'assets_riot/public';
(globalThis as any).fetch = async (url: string) => { const p = PUB + url; const b = fs.readFileSync(p); return { ok: true, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; };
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
const lane = (maps as any).maps.map12.lanes.mid;
async function main() {
const w = new World(nav, rules, m.placements, lane);
w.shop = await loadShop(ver); // async
const LU = pickLineup(pool, { get: (k: string) => ({ blue: 'Garen,Malphite,Yasuo,Soraka,Vayne', red: 'Sejuani,Annie,Ashe,Ezreal,Darius' } as any)[k] ?? null, has: (k: string) => k === 'blue' || k === 'red' });
for (let i = 0; i < 5; i++) { w.addChampion(LU.blue[i], 100, i); w.addChampion(LU.red[i], 200, i); }
const by = (id: string, team: number) => w.units.find(u => u.kind === 'champion' && u.def?.id === id && u.team === team)!;
const step = (sec: number, think?: (u: Unit) => void) => { const dt = 1/30; for (let t = 0; t < sec; t += dt) { w.step(dt, think ? (_w, u) => think(u) : undefined); w.events.length = 0; } };
const shieldOf = (u: Unit, who: string) => u.buffs.filter(b => b.kind === 'shield' && b.data?.passive === who).reduce((s, b) => s + b.amount, 0);
const ok: string[] = []; const bad: string[] = [];
const check = (name: string, cond: boolean, extra = '') => { (cond ? ok : bad).push(`${cond ? 'OK' : 'FAIL'} ${name} ${extra}`); };

step(0.2);
const mal = by('Malphite', 100);
check('墨菲特开局有盾', shieldOf(mal, 'Malphite') > mal.maxHp * 0.08, `shield=${shieldOf(mal,'Malphite').toFixed(1)} maxHp=${mal.maxHp.toFixed(1)}`);

const gar = by('Garen', 100);
gar.hp = gar.maxHp * 0.5;
gar.hpRegen = 0; // 关掉自然回复，只测被动
w.damage(by('Annie', 200), gar, 50, 'magic', false);
step(0.2);
const hp1 = gar.hp;
step(4);
check('盖伦 4 秒内不回复（8 秒计时未满）', gar.hp <= hp1 + 0.5, `hp ${hp1.toFixed(1)}→${gar.hp.toFixed(1)}`);
step(6);
check('盖伦 8 秒后开始回复', gar.hp > hp1 + 10, `hp ${hp1.toFixed(1)}→${gar.hp.toFixed(1)}`);

// 墨菲特挨打后盾还在或被打掉，计时重置
const sh0 = shieldOf(mal, 'Malphite');
w.damage(by('Annie', 200), mal, 30, 'magic', false);
step(0.1);
const sh1 = shieldOf(mal, 'Malphite');
check('墨菲特挨打后盾减少或破碎', sh1 < sh0 - 1 || sh1 === 0, ` ${sh0.toFixed(1)}→${sh1.toFixed(1)}`);
step(3);
const sh2 = shieldOf(mal, 'Malphite');
check('墨菲特 CD 未满不重置盾', Math.abs(sh2 - sh1) < 2 || sh2 <= sh1, `${sh1.toFixed(1)}→${sh2.toFixed(1)}`);

const yas = by('Yasuo', 100);
const st0 = (w.passives as any).yasuo.get(yas.id)?.flow ?? 0;
yas.target = null; yas.buffs = yas.buffs.filter(b => b.kind !== 'stun' && b.kind !== 'knockup' && b.kind !== 'root');
const dest = w.nav.nearestWalkable(yas.x + 6000, yas.z);
const [dx, dz] = dest >= 0 ? w.nav.center(dest) : [yas.x + 2000, yas.z];
w.cmdMove(yas, dx, dz);
step(18);
const flow = (w.passives as any).yasuo.get(yas.id)?.flow ?? 0;
check('亚索移动积攒剑意', flow > 20, `flow=${flow.toFixed(1)} (start ${st0}) moving=${w.isMoving(yas)} path=${yas.path.length}`);

const sej = by('Sejuani', 200);
step(0.1);
const oocNeed = 12; // level 1
// 把她放到一边，等脱战
sej.hp = sej.maxHp;
step(13);
check('瑟庄妮脱战后获得冰霜护甲', sej.bonusArmor >= 10, `bonusArmor=${sej.bonusArmor} on=${(w.passives as any).seju.get(sej.id)?.on}`);

const sor = by('Soraka', 100);
const ally = by('Garen', 100);
ally.hp = ally.maxHp * 0.2;
ally.alive = true;
const mid = w.nav.nearestWalkable((w.nexus[100].x + w.nexus[200].x) / 2, (w.nexus[100].z + w.nexus[200].z) / 2);
const [mx, mz] = mid >= 0 ? w.nav.center(mid) : [ally.x, ally.z];
ally.x = ally.px = mx; ally.z = ally.pz = mz; ally.path = []; ally.dest = null; ally.target = null;
sor.x = sor.px = mx - 400; sor.z = sor.pz = mz; sor.path = []; sor.target = null;
const ms0 = sor.ms;
w.cmdMove(sor, mx + 200, mz);
step(1.0);
check('索拉卡朝低血友军移动加速', sor.moveSpeed > ms0 * 1.5, `ms base=${ms0.toFixed(1)} now=${sor.moveSpeed.toFixed(1)} buff=${sor.buffs.filter(b=>b.kind==='ms').map(b=>b.amount)}`);

const vay = by('Vayne', 100);
const foe = by('Annie', 200);
foe.alive = true; foe.hp = foe.maxHp;
foe.x = foe.px = mx + 800; foe.z = foe.pz = mz; foe.path = []; foe.target = null;
vay.x = vay.px = mx + 400; vay.z = vay.pz = mz; vay.path = []; vay.target = null;
const vms0 = vay.ms;
w.cmdMove(vay, mx + 900, mz);
step(1.0);
check('薇恩朝可见敌方移动 +30 移速', Math.abs(vay.flatMs - 30) < 0.1 && vay.moveSpeed >= vms0 + 25, `flatMs=${vay.flatMs} ms=${vay.moveSpeed.toFixed(1)} vis=${w.isVisibleTo(foe, vay.team)}`);

console.log(ok.join('\n'));
if (bad.length) { console.log('---'); console.log(bad.join('\n')); process.exit(1); }
console.log('ALL OK');

}
main();
