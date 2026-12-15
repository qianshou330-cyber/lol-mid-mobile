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

import { tryCast } from '../../src/game/sim/spells';
const ashe = pool.find(d => d.id === 'Ashe')!; const garen = pool.find(d => d.id === 'Garen')!;
for (const dist of [80, 200, 400, 520]) {
  const w = new World(nav, rules, m.placements, lane, 1); w.shop = await loadShop(ver);
  const a = w.addChampion(ashe, 100, 0); const d = w.addChampion(garen, 200, 0);
  a.level = 18; a.spells[3].rank = 3; a.spells[3].cd = 0; a.mp = a.maxMp;
  const [bx, bz] = [a.x, a.z]; d.x = bx + dist; d.z = bz; d.maxHp = d.hp = 100000; d.armor = 0;
  for (const u of [a, d]) u.ai.off = 0;
  const noAi = (_w: any, u: any) => { if (u === a || u === d) return; thinkChampion(_w, u); };
  const ok = tryCast(w, a, 'R', { x: d.x, z: d.z, unit: null });
  const seen: string[] = []; let dmg = 0;
  for (let i = 0; i < 90; i++) {
    w.step(1 / 60, noAi);
    const P = w.projectiles.filter(p => p.owner === a);
    const ev = w.events.filter(e => e.t === 'damage' && (e as any).src === a).map(e => (e as any).slot + ':' + (e as any).atk);
    const an = w.events.filter(e => e.t === 'anim' && (e as any).u === a).map(e => (e as any).clip);
    if (P.length || ev.length || an.length) seen.push('s' + i + ' t' + w.time.toFixed(3) + ' P' + P.map(p => (p as any).id + '/w' + (p as any).width + '/tr' + Math.round((p as any).travelled) + '/al' + p.alive).join(',') + (ev.length ? ' DMG[' + ev + ']' : '') + (an.length ? ' ANIM[' + an + ']' : ''));
    w.events.length = 0;
  }
  console.log('dist', dist, 'cast ok', ok); console.log(seen.slice(0, 14).join('\n'));
}
