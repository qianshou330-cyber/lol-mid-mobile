/** 无界面对局模拟（node / tsx）：10 个 AI 从开局打到推掉水晶，打印过程摘要。用来验证规则与 AI 能把一局打完。
 *  用法：npx tsx tools/sim/headless.ts [最长分钟=40] [种子] [blue=Garen,Ahri,…] [red=…] [json=输出文件]
 *  M4：阵容可选任意可上场英雄（与对局 ?blue=&red= 相同规则，src/game/lineup.ts）；不给时保持 M2 的前 5 人。 */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World, type Team } from '../../src/game/sim/world';
import { thinkChampion } from '../../src/game/sim/ai';
import { SPELLS, applyAramChampDef, type ChampDef } from '../../src/game/sim/data';
import { loadShop } from '../../src/game/sim/shop';
import { pickLineup } from '../../src/game/lineup';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';
import { loadSummonerRules, sumSetupFromArgs, sumCastCounter } from './sumSetup'; // gap 召唤师技能 B1：sum= / sumai=（不给 = 旧行为）

const PUB = 'assets_riot/public';
(globalThis as any).fetch = async (url: string) => { const p = PUB + url; const b = fs.readFileSync(p); return { ok: true, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; };
// 联机第 ② 步：不再替换全局 Math.random；种子直接交给 World（模拟自带的 w.rng，见 src/game/sim/rng.ts）
const SEED = Number(process.argv[3] ?? 1);
Math.random = () => { throw new Error("联机第 ② 步：模拟里不该再调用 Math.random（改用 w.rng）"); };

const ver = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/current.json`, 'utf8')).version;
const m = JSON.parse(fs.readFileSync(`${PUB}/riot/map/map12/map.json`, 'utf8')); const nb = fs.readFileSync(`${PUB}/riot/map/map12/${m.navgrid.file}`);
const N = m.navgrid.width * m.navgrid.height; const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength);
const nav = new NavGrid(m.navgrid, new Uint16Array(ab, m.navgrid.flagsOffset, N), new Float32Array(ab, m.navgrid.heightsOffset, N));
const rules = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/map12.json`, 'utf8'));
const kv = new Map(process.argv.slice(4).map(a => a.split('=') as [string, string]));
const IL: Map<string, Map<string, number>> | null = kv.has('itemlog') ? new Map() : null; // gameplay1 B1：只在给 itemlog= 时记录
const pool: ChampDef[] = champs.champions.filter(c => SPELLS[c.id] && fs.existsSync(`${PUB}/riot/rules/champions/${c.id}.json`)).map(c => {
  const dd = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/${ver}/data/zh_CN/champion/${c.id}.json`, 'utf8')).data[c.id];
  const r = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/champions/${c.id}.json`, 'utf8'));
  return applyAramChampDef({ id: c.id, key: c.id.toLowerCase(), name: dd.name, dd: { ...dd, spells: dd.spells.map((s: any) => ({ ...s, image: '' })) }, rules: r, spells: SPELLS[c.id] ?? {}, ranged: dd.stats.attackrange > 300, skinRed: c.red });
}).filter(d => d.rules);
const lane = (maps as any).maps.map12.lanes.mid;
const w = new World(nav, rules, m.placements, lane, SEED);
w.shop = await loadShop(ver);
const LU = pickLineup(pool, { get: (k: string) => kv.get(k) ?? null, has: (k: string) => kv.has(k) });
for (let i = 0; i < 5; i++) { const a = w.addChampion(LU.blue[i], 100, i); a.ai.off = (i - 2) * 110; const b = w.addChampion(LU.red[i], 200, i); b.ai.off = (i - 2) * 110; }
const SUM = kv.has('sum') ? (w.rules.summoners = loadSummonerRules(), sumSetupFromArgs(w, kv)) : null; w.configureSummoners(SUM); const sumN = sumCastCounter(); // gap B1
const casts: Record<string, number> = {}; const spellDmg: Record<string, number> = {};
// polish：对英雄伤害拆成 普攻 / 技能（含普攻强化的额外伤害），平衡分析用
const atkDmg = new Map<object, number>(); const origDamage = w.damage.bind(w);
w.damage = ((src, t, raw, type, isAttack = false, opts?) => { const before = src?.dmgToChamps ?? 0; const r = origDamage(src, t, raw, type, isAttack, opts); if (src && isAttack && src.kind === 'champion' && t.kind === 'champion') atkDmg.set(src, (atkDmg.get(src) ?? 0) + src.dmgToChamps - before); return r; }) as typeof w.damage; // gap 被动 #3：透传 opts.slot，否则技能被动在无头模拟里不会触发
const ML: any[] | null = kv.has('mvmlog') ? [] : null; let mlNext = 0; // gameplay1 B11：只在给 mvmlog= 时记录小兵追赶状态（每 60 s）
const DL: any[] | null = kv.has('dmglog') ? [] : null; const DF = (kv.get('dmgfor') ?? ':').split(':'); // gameplay1 B10：dmglog= 记录技能伤害（dmgfor=英雄:槽位）
const PL: any[] | null = kv.has('plog') ? [] : null; const PF = kv.get('pfor') ?? ''; // gameplay1 B10：plog= 记录被动事件（pfor=键前缀，如 Teemo.）
const CL: any[] | null = kv.has('castlog') ? [] : null; const CF = kv.get('castfor'); // gameplay1 B10：只在给 castlog= 时记录技能施放（castfor=英雄 只记该英雄）
const LL: any[] | null = kv.has('levellog') ? [] : null; // gameplay1 B14：只在给 levellog= 时记录升级前后的生命
const BL: any[] | null = kv.has('bountylog') ? [] : null; // gameplay1 B3：只在给 bountylog= 时记录（不影响默认输出 / 哈希）
const maxMin = Number(process.argv[2] ?? 40); const dt = 1 / 30; let lastLog = 0; const kills: string[] = [];
const t0 = Date.now();
while (!w.winner && w.time < maxMin * 60) {
  w.step(dt, thinkChampion);
  if (IL && Math.round(w.time * 30) % 30 === 0) for (const c of w.champions()) { const k = `${c.team}:${c.def!.id}`; const m = IL.get(k) ?? new Map<string, number>(); for (const it of c.items) if (!m.has(it)) m.set(it, +w.time.toFixed(0)); IL.set(k, m); } // gameplay1 B1：itemlog= 每秒记一次各英雄出现过的装备（首次时刻）
  for (const e of w.events) if (e.t === 'anim' && e.u.kind === 'champion' && e.clip !== 'attack') { const k = `${e.u.def!.id}.${e.clip}`; casts[k] = (casts[k] ?? 0) + 1; }
  if (SUM) for (const e of w.events) sumN.on(e);
  if (DL && DL.length < 5000) for (const e of w.events) if (e.t === 'damage' && e.src?.def?.id === DF[0] && (!DF[1] || e.slot === DF[1])) DL.push({ t: +w.time.toFixed(2), src: e.src.def?.id, slot: e.slot, target: e.u.def?.id ?? e.u.kind, amount: +e.amount.toFixed(1), type: e.type, targetHpAfter: Math.round(e.u.hp), alive: e.u.alive });
  if (PL && PL.length < 5000) for (const e of w.events) if (e.t === 'passive' && e.key.startsWith(PF)) PL.push({ t: +w.time.toFixed(2), key: e.key, u: e.u.def?.id, target: e.target ? (e.target.def?.id ?? e.target.kind) : undefined, amount: e.amount !== undefined ? +e.amount.toFixed(2) : undefined, stacks: e.stacks, on: e.on });
  if (CL) for (const e of w.events) if (e.t === 'anim' && e.u.kind === 'champion' && ['Q', 'W', 'E', 'R'].includes(e.clip) && (!CF || e.u.def?.id === CF)) { const i = ['Q', 'W', 'E', 'R'].indexOf(e.clip); const s = e.u.spells[i]; CL.push({ t: +w.time.toFixed(2), u: e.u.def?.id, team: e.u.team, slot: e.clip, rank: s.rank, ammoAfter: s.ammo ?? null, maxAmmo: s.maxAmmo ?? null, cd: +s.cd.toFixed(2), rechargeIn: s.rechargeAt ? +(s.rechargeAt - w.time).toFixed(2) : null }); }
  if (LL) for (const e of w.events) if (e.t === 'level' && e.hp0 !== undefined) LL.push({ t: +w.time.toFixed(1), u: e.u.def?.id, lv: e.u.level, hp0: +e.hp0.toFixed(1), max0: +e.max0!.toFixed(1), hp1: +e.hp1!.toFixed(1), max1: +e.max1!.toFixed(1) });
  if (ML && w.time >= mlNext) { mlNext += 60; ML.push({ t: +w.time.toFixed(1), lv: { ...w.mvm.lv }, tw: JSON.parse(JSON.stringify(w.mvm.tw)) }); }
  for (const e of w.events) if (e.t === 'kill' && BL && e.victim.kind === 'champion') BL.push({ t: +w.time.toFixed(2), killer: e.killer?.def?.id ?? null, victim: e.victim.def?.id, victimStreak: e.streak ?? null, bounty: e.bounty ?? null, gold: +e.gold.toFixed(1), first: e.first });
  for (const e of w.events) if (e.t === 'kill') kills.push(`${(w.time / 60).toFixed(1)}m ${e.killer?.name ?? '?'}(${e.killer?.team}) → ${e.victim.name ?? e.victim.kind}(${e.victim.team})${e.first ? ' 一血' : ''}`);
  w.events.length = 0;
  if (w.time - lastLog >= 120) { lastLog = w.time;
    const s = (t: Team) => w.champions(t).map(c => `${c.name}${c.level}:${c.k}/${c.d}/${c.a} ${c.cs}cs ${Math.round(c.gold)}g ${c.items.length}件`).join(' | ');
    const st = (t: Team) => w.units.filter(u => u.isStructure && u.team === t && u.alive).length;
    console.log(`[${(w.time / 60).toFixed(0)}m] 小兵 ${w.units.filter(u => u.kind === 'minion' && u.alive).length} 建筑 蓝${st(100)} 红${st(200)}\n  蓝 ${s(100)}\n  红 ${s(200)}`);
    w.units = w.units.filter(u => u.alive || u.kind !== 'minion' || w.time - u.deadAt < 5);
  }
}
if (SUM) console.error(sumN.text()); // 走 stderr：带 sum 时 stdout 与旧版逐字节可比（旧哈希只哈希 stdout）
console.log(kills.slice(0, 12).join('\n'), `\n… 共 ${kills.length} 条击杀记录`);
console.log(`结果：${w.winner ? (w.winner === 100 ? '蓝方胜' : '红方胜') : '超时未分胜负'}，用时 ${(w.time / 60).toFixed(1)} 分钟（模拟耗时 ${(Date.now() - t0) / 1000}s）`);
if (kv.has('json')) {
  const champsOut = w.champions().map(c => ({ id: c.def!.id, team: c.team, level: c.level, k: c.k, d: c.d, a: c.a, cs: c.cs, gold: Math.round(c.goldEarned), dmgToChamps: Math.round(c.dmgToChamps), atkDmg: Math.round(atkDmg.get(c) ?? 0), items: c.items.length, casts: Object.fromEntries(['Q', 'W', 'E', 'R'].map(s => [s, casts[`${c.def!.id}.${s}`] ?? 0])) }));
  fs.writeFileSync(kv.get('json')!, JSON.stringify({ seed: Number(process.argv[3] ?? 1), blue: LU.blue.map(d => d.id), red: LU.red.map(d => d.id), winner: w.winner, minutes: +(w.time / 60).toFixed(1), kills: kills.length, champions: champsOut }, null, 1));
}
if (BL) fs.writeFileSync(kv.get('bountylog')!, JSON.stringify(BL, null, 1));
if (ML) fs.writeFileSync(kv.get('mvmlog')!, JSON.stringify(ML));
if (LL) fs.writeFileSync(kv.get('levellog')!, JSON.stringify(LL));
if (CL) fs.writeFileSync(kv.get('castlog')!, JSON.stringify(CL));
if (PL) fs.writeFileSync(kv.get('plog')!, JSON.stringify(PL));
if (IL) fs.writeFileSync(kv.get('itemlog')!, JSON.stringify(Object.fromEntries([...IL].map(([k, m]) => [k, Object.fromEntries(m)])), null, 1));
if (DL) fs.writeFileSync(kv.get('dmglog')!, JSON.stringify(DL));
