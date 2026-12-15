/** 普攻探针（phonefix）：每个英雄在空场里对一个木桩（敌方 Garen）下 cmdAttack，数 attack 动画事件、命中次数、木桩掉血。
 *  用法：npx tsx tools/sim/attack_probe.ts [英雄,英雄…|all] [秒=8] [seed=1]
 *  只读：不改 src；用于查「某英雄没有普攻动作 / 伤害」。不参与同种子哈希。 */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World } from '../../src/game/sim/world';
import { thinkChampion } from '../../src/game/sim/ai';
import { SPELLS, applyAramChampDef, type ChampDef } from '../../src/game/sim/data';
import { loadShop } from '../../src/game/sim/shop';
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
  return applyAramChampDef({ id: c.id, key: c.id.toLowerCase(), name: dd.name, dd: { ...dd, spells: dd.spells.map((s: any) => ({ ...s, image: '' })) }, rules: r, spells: SPELLS[c.id] ?? {}, ranged: dd.stats.attackrange > 300 } as any);
}).filter(d => d.rules);
const lane = (maps as any).maps.map12.lanes.mid;
const arg = process.argv[2] ?? 'XinZhao'; const secs = Number(process.argv[3] ?? 8); const seed = Number(process.argv[4] ?? 1);
const ids = arg === 'all' ? pool.map(d => d.id) : arg.split(',');
const dummyDef = pool.find(d => d.id === 'Garen')!;
const rows: string[] = [];
for (const id of ids) {
  const def = pool.find(d => d.id === id); if (!def) { rows.push(`${id}\t(不在可上场池)`); continue; }
  const w = new World(nav, rules, m.placements, lane, seed); w.shop = await loadShop(ver);
  const a = w.addChampion(def, 100, 0); const d = w.addChampion(dummyDef, 200, 0);
  const [bx, bz] = [a.x, a.z]; d.x = bx + 150; d.z = bz; d.maxHp = d.hp = 100000; d.armor = 0;
  for (const u of [a, d]) u.ai.off = 0;
  let anims = 0, hits = 0; const clips = new Map<string, number>();
  const origHit = w.attackHit.bind(w); (w as any).attackHit = (u: any, t: any) => { if (u === a) { hits++; if (process.env.V) { const h = t.hp; origHit(u, t); console.log(id, "hit", w.time.toFixed(2), "dmg", (h - t.hp).toFixed(1)); return; } } return origHit(u, t); };
  const noAi = (_w: any, u: any) => { if (u === a || u === d) return; thinkChampion(_w, u); };
  w.cmdAttack(a, d);
  let dealt = 0; const origDmg = w.damage.bind(w); (w as any).damage = (src: any, t: any, raw: any, type: any, isAtk?: any, o?: any) => { const h = t.hp; const r = origDmg(src, t, raw, type, isAtk, o); if (src === a && t === d) dealt += h - t.hp; return r; };
  let first = -1;
  for (let i = 0; i < secs * 30; i++) {
    w.step(1 / 30, noAi);
    if (i === 0 && process.env.AS_X) a.as = a.baseAs * Number(process.env.AS_X); // 攻速检查：第一步之后把基础攻速 ×AS_X（只在探针里改，不碰 src）
    if (a.alive && !a.target) w.cmdAttack(a, d);
    for (const e of w.events) if (e.t === 'anim' && e.u === a) { clips.set(e.clip, (clips.get(e.clip) ?? 0) + 1); if (e.clip === 'attack') { anims++; if (first < 0) first = w.time; } }
    w.events.length = 0;
  }
  rows.push(`${id}\tAA动画=${anims}\t命中=${hits}\t木桩掉血=${Math.round(dealt)}\t首次动画t=${first.toFixed(2)}\t射程=${a.range}\tas=${a.as.toFixed(3)}\twindupFrac=${a.windupFrac.toFixed(2)}\tclips=${JSON.stringify([...clips])}`);
}
console.log(rows.join('\n'));
