/** M5.2 峡谷无界面对局模拟（node / tsx）：Map11 上 10 个电脑按分路（上/打野/中/下/辅助）从开局打到推掉水晶，记录对局时长、推塔顺序、击杀。
 *  用法：npx tsx tools/sim/headless_rift.ts [最长分钟=60] [种子=1] [blue=Garen,LeeSin,Ahri,Jinx,Thresh] [red=…] [json=输出文件]
 *  加 nochamps 只跑小兵和建筑（检查兵线 / 塔本身有没有蓝红不对称）。
 *  阵容下标 = 分路（0 上 1 野 2 中 3 下 4 辅），不给的位置电脑按 config/roles.json 补。 */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World, type Team, type Unit } from '../../src/game/sim/world';
import { thinkChampion } from '../../src/game/sim/ai';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import { loadShop } from '../../src/game/sim/shop';
import { classicLineup, ROLES, ROLE_LABEL } from '../../src/game/roles';
import { lcg } from '../../src/game/sim/rng';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';
import { loadSummonerRules, sumSetupFromArgs, sumCastCounter } from './sumSetup'; // gap 召唤师技能 B1：sum= / sumai=（不给 = 旧行为）

const PUB = 'assets_riot/public';
(globalThis as any).fetch = async (url: string) => { const p = PUB + url; const b = fs.readFileSync(p); return { ok: true, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; };
// 联机第 ② 步：不再替换全局 Math.random；种子直接交给 World（模拟自带的 w.rng，见 src/game/sim/rng.ts）
const SEED = Number(process.argv[3] ?? 1);
Math.random = () => { throw new Error("联机第 ② 步：模拟里不该再调用 Math.random（改用 w.rng）"); };
// 峡谷阵容抽签是「开局前」的随机，不属于模拟：用同一公式的独立随机函数（不消耗 w.rng）
const lineupRnd = lcg(SEED);
const ver = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/current.json`, 'utf8')).version;
const m = JSON.parse(fs.readFileSync(`${PUB}/riot/map/map11/map.json`, 'utf8')); const nb = fs.readFileSync(`${PUB}/riot/map/map11/${m.navgrid.file}`);
const N = m.navgrid.width * m.navgrid.height; const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength);
const nav = new NavGrid(m.navgrid, new Uint16Array(ab, m.navgrid.flagsOffset, N), new Float32Array(ab, m.navgrid.heightsOffset, N));
const rules = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/map11.json`, 'utf8'));
const kv = new Map(process.argv.slice(4).map(a => a.split('=') as [string, string]));
const IL: Map<string, Map<string, number>> | null = kv.has('itemlog') ? new Map() : null; // gameplay1 B1：只在给 itemlog= 时记录
rules.summoners = kv.has('sum') ? loadSummonerRules() : JSON.parse(fs.readFileSync(`${PUB}/riot/rules/summoners.json`, 'utf8')); // M5.3b 惩戒 + 打野宠物（同 loadMapRules）；gap B1：带 sum 时并入 summoners_ext.json
const pool: ChampDef[] = champs.champions.filter(c => SPELLS[c.id] && fs.existsSync(`${PUB}/riot/rules/champions/${c.id}.json`)).map(c => {
  const dd = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/${ver}/data/zh_CN/champion/${c.id}.json`, 'utf8')).data[c.id];
  const r = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/champions/${c.id}.json`, 'utf8'));
  return { id: c.id, key: c.id.toLowerCase(), name: dd.name, dd: { ...dd, spells: dd.spells.map((s: any) => ({ ...s, image: '' })) }, rules: r, spells: SPELLS[c.id] ?? {}, ranged: dd.stats.attackrange > 300, skinRed: c.red };
});
// gaps B9：元素峡谷地形导航变化（同 loadMapRules；navdelta.json 是 Riot 派生数据，在 .gap_assets/public 下，不进 git）。rift=元素 riftat=秒 → 强制锁定（测试用）
{ const nd = [PUB, '.gap_assets/public'].map(r => `${r}/riot/map/map11/srx/navdelta.json`).find(p => fs.existsSync(p)); rules.riftTerrain = { navdelta: nd ? JSON.parse(fs.readFileSync(nd, 'utf8')) : undefined, force: kv.get('rift'), forceAt: kv.has('riftat') ? Number(kv.get('riftat')) : undefined }; }
const w = new World(nav, rules, m.placements, (maps as any).maps.map11.lanes.mid, SEED);
w.shop = await loadShop(ver, 'map11');
const LU = classicLineup(pool, (kv.get('blue') ?? '').split(','), (kv.get('red') ?? '').split(','), lineupRnd);
if (!kv.has('nochamps')) for (let i = 0; i < 5; i++) for (const [t, d] of [[100, LU.blue[i]], [200, LU.red[i]]] as [Team, ChampDef][]) { const a = w.addChampion(d, t, i); a.ai.role = ROLES[i]; a.ai.off = ROLES[i] === 'support' ? -120 : 0; }
const SUM = sumSetupFromArgs(w, kv); w.configureSummoners(SUM); const sumN = sumCastCounter(); // gap B1：不带 sum = null，什么都不做
console.log('蓝方', LU.blue.map((d, i) => `${ROLE_LABEL[ROLES[i]]}:${d.dd.title}`).join(' '), '\n红方', LU.red.map((d, i) => `${ROLE_LABEL[ROLES[i]]}:${d.dd.title}`).join(' '));
const maxMin = Number(process.argv[2] ?? 60); const dt = 1 / 30; let lastLog = 0;
const ML: any[] | null = kv.has('mvmlog') ? [] : null; let mlNext = 0; // gameplay1 B11：只在给 mvmlog= 时记录小兵追赶状态（每 60 s）
const DL: any[] | null = kv.has('dmglog') ? [] : null; const DF = (kv.get('dmgfor') ?? ':').split(':'); // gameplay1 B10：dmglog= 记录技能伤害（dmgfor=英雄:槽位）
const PL: any[] | null = kv.has('plog') ? [] : null; const PF = kv.get('pfor') ?? ''; // gameplay1 B10：plog= 记录被动事件（pfor=键前缀，如 Teemo.）
const CL: any[] | null = kv.has('castlog') ? [] : null; const CF = kv.get('castfor'); // gameplay1 B10：只在给 castlog= 时记录技能施放（castfor=英雄 只记该英雄）
const LL: any[] | null = kv.has('levellog') ? [] : null; // gameplay1 B14：只在给 levellog= 时记录升级前后的生命
const BL: any[] | null = kv.has('bountylog') ? [] : null; // gameplay1 B3：只在给 bountylog= 时记录（不影响默认输出 / 哈希）
const kills: string[] = []; const structs: { t: string; team: Team; kind: string; sub: string; lane: string; by: string }[] = [];
const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const nm = (u: Unit | null) => (u ? (u.kind === 'champion' ? u.def!.dd.title : u.name.split(' ')[0]) : '防御塔/小兵');
const t0 = Date.now(); let firstWaveMeet = -1; let cs15: Record<string, number> | null = null;
while (!w.winner && w.time < maxMin * 60) {
  w.step(dt, thinkChampion);
  if (IL && Math.round(w.time * 30) % 30 === 0) for (const c of w.champions()) { const k = `${c.team}:${c.def!.id}`; const m = IL.get(k) ?? new Map<string, number>(); for (const it of c.items) if (!m.has(it)) m.set(it, +w.time.toFixed(0)); IL.set(k, m); } // gameplay1 B1：itemlog= 每秒记一次各英雄出现过的装备（首次时刻）
  if (SUM) for (const e of w.events) sumN.on(e);
  if (DL && DL.length < 5000) for (const e of w.events) if (e.t === 'damage' && e.src?.def?.id === DF[0] && (!DF[1] || e.slot === DF[1])) DL.push({ t: +w.time.toFixed(2), src: e.src.def?.id, slot: e.slot, target: e.u.def?.id ?? e.u.kind, amount: +e.amount.toFixed(1), type: e.type, targetHpAfter: Math.round(e.u.hp), alive: e.u.alive });
  if (PL && PL.length < 5000) for (const e of w.events) if (e.t === 'passive' && e.key.startsWith(PF)) PL.push({ t: +w.time.toFixed(2), key: e.key, u: e.u.def?.id, target: e.target ? (e.target.def?.id ?? e.target.kind) : undefined, amount: e.amount !== undefined ? +e.amount.toFixed(2) : undefined, stacks: e.stacks, on: e.on });
  if (CL) for (const e of w.events) if (e.t === 'anim' && e.u.kind === 'champion' && ['Q', 'W', 'E', 'R'].includes(e.clip) && (!CF || e.u.def?.id === CF)) { const i = ['Q', 'W', 'E', 'R'].indexOf(e.clip); const s = e.u.spells[i]; CL.push({ t: +w.time.toFixed(2), u: e.u.def?.id, team: e.u.team, slot: e.clip, rank: s.rank, ammoAfter: s.ammo ?? null, maxAmmo: s.maxAmmo ?? null, cd: +s.cd.toFixed(2), rechargeIn: s.rechargeAt ? +(s.rechargeAt - w.time).toFixed(2) : null }); }
  if (LL) for (const e of w.events) if (e.t === 'level' && e.hp0 !== undefined) LL.push({ t: +w.time.toFixed(1), u: e.u.def?.id, lv: e.u.level, hp0: +e.hp0.toFixed(1), max0: +e.max0!.toFixed(1), hp1: +e.hp1!.toFixed(1), max1: +e.max1!.toFixed(1) });
  if (ML && w.time >= mlNext) { mlNext += 60; ML.push({ t: +w.time.toFixed(1), lv: { ...w.mvm.lv }, tw: JSON.parse(JSON.stringify(w.mvm.tw)) }); }
  for (const e of w.events) if (e.t === 'kill') {
    if (BL && e.victim.kind === 'champion') BL.push({ t: +w.time.toFixed(2), killer: e.killer?.def?.id ?? null, victim: e.victim.def?.id, victimStreak: e.streak ?? null, bounty: e.bounty ?? null, gold: +e.gold.toFixed(1), first: e.first });
    if (e.victim.kind === 'champion') kills.push(`${fmt(w.time)} ${nm(e.killer)}(${e.killer?.team ?? '-'}) → ${nm(e.victim)}(${e.victim.team})${e.first ? ' 一血' : ''}`);
    else if (e.victim.isStructure) structs.push({ t: fmt(w.time), team: e.victim.team, kind: e.victim.kind, sub: e.victim.sub, lane: e.victim.laneName, by: nm(e.killer) });
  }
  if (firstWaveMeet < 0 && w.events.some(e => e.t === 'damage' && e.u.kind === 'minion' && e.src?.kind === 'minion')) firstWaveMeet = w.time;
  w.events.length = 0;
  if (!cs15 && w.time >= 900) { cs15 = {}; for (const c of w.champions()) cs15[`${c.team === 100 ? '蓝' : '红'}${ROLE_LABEL[c.ai.role as keyof typeof ROLE_LABEL]}:${c.def!.id}`] = c.cs; console.log('15:00 补刀', JSON.stringify(cs15)); }
  if (w.time - lastLog >= 300) { lastLog = w.time;
    const s = (t: Team) => w.champions(t).map(c => `${c.def!.dd.title}${c.level}:${c.k}/${c.d}/${c.a} ${c.cs}cs ${Math.round(c.goldEarned)}g`).join(' | ');
    const st = (t: Team) => w.units.filter(u => u.isStructure && u.team === t && u.alive && u.sub !== 'shrine').length;
    console.log(`[${fmt(w.time)}] 小兵 ${w.units.filter(u => u.kind === 'minion' && u.alive).length} 建筑 蓝${st(100)} 红${st(200)}\n  蓝 ${s(100)}\n  红 ${s(200)}`);
  }
}
const SUB: Record<string, string> = { outer: '一塔', inner: '二塔', inhibitor: '高地塔', nexus: '门牙塔' };
const LN: Record<string, string> = { top: '上路', mid: '中路', bot: '下路', base: '基地' };
const label = (s: typeof structs[number]) => `${s.t} ${s.team === 100 ? '蓝方' : '红方'}${LN[s.lane] ?? ''}${s.kind === 'turret' ? SUB[s.sub] ?? s.sub : s.kind === 'inhibitor' ? '水晶枢纽' : '水晶'}（${s.by}）`;
if (SUM) console.error(sumN.text()); // 走 stderr：带 sum 时 stdout 与旧版逐字节可比（旧哈希只哈希 stdout）
console.log('推塔顺序：\n  ' + structs.map(label).join('\n  '));
console.log(kills.slice(0, 10).join('\n'), `\n… 共 ${kills.length} 次英雄击杀`);
// M5.3 野区
const J = w.jungle; const TN = (t?: Team) => (t === 100 ? '蓝方' : t === 200 ? '红方' : '');
const EV: Record<string, string> = { dragon: '小龙', elder: '远古龙', soul: '龙魂', baron: '男爵', herald: '峡谷先锋', grub: '虚空幼虫', herald_summon: '放出先锋', herald_charge: '先锋撞塔', fullclear: '首轮全清' };
const jlog = J ? J.log.filter(e => EV[e.ev]).map(e => `${fmt(e.t)} ${TN(e.team)}${EV[e.ev]}${e.type ? '·' + e.type : ''}${e.who && !/^\d+$/.test(e.who) ? '（' + e.who + '）' : ''}${e.camp && e.ev === 'herald_charge' ? ' → ' + e.camp : ''}`) : [];
if (J) {
  console.log('野区事件：\n  ' + jlog.join('\n  '));
  const clears = (t: Team) => J.log.filter(e => e.ev === 'clear' && e.team === t).length;
  console.log(`营地清理次数 蓝${clears(100)} 红${clears(200)}；小龙 蓝${J.dragons[100].join(',') || '-'} 红${J.dragons[200].join(',') || '-'}；龙魂 蓝${J.soul[100] ?? '-'} 红${J.soul[200] ?? '-'}；虚空幼虫 蓝${J.grubs[100]} 红${J.grubs[200]}`);
  // B7 厄塔汗（只峡谷）
  const A = w.atakhan; if (A) {
    const FZ: Record<string, string> = { voracious: '渴血', ruinous: '灭尽' }; const SZ: Record<string, string> = { top: '上', bot: '下' };
    const ag: Record<string, number> = {}; for (const e of A.log) if (e.ev === 'harvest') ag[TN(e.team)] = (ag[TN(e.team)] ?? 0) + (e.n ?? 0);
    console.log('厄塔汗：' + A.log.filter(e => e.ev !== 'harvest').map(e => e.ev === 'lock' ? `${fmt(e.t)} 锁定${SZ[e.side!] ?? ''}半区·${FZ[e.form!] ?? ''}（积分 ${e.score}）` : e.ev === 'spawn' ? `${fmt(e.t)} 生成（生命 ${e.n}）` : e.ev === 'slain' ? `${fmt(e.t)} ${TN(e.team)}击杀${e.who ? '（' + e.who + '）' : ''}` : e.ev === 'falseLife' ? `${fmt(e.t)} ${TN(e.team)}伪造生命救下${e.who}` : `${fmt(e.t)} ${e.ev}`).join('；') + `；血花瓣 蓝${A.petals[100]} 红${A.petals[200]}（摘花 ${Object.entries(ag).map(([k, v]) => k + v).join(' ') || '-'}）`);
  }
}
{ const R = w.riftTerrain; if (R) console.log(`元素地形：${R.element ? `${R.element} ${fmt(R.at)} 锁定${R.applied ? `，导航改 ${R.cellsChanged} 格（来源 ${R.R.navdelta?.elements[R.element]?.source ?? '无 navdelta'}），推出 ${R.pushed}、重算路径 ${R.repathed}` : ''}` : '未触发'}`); } // gaps B9
console.log(`首波兵交战 ${fmt(firstWaveMeet)}；结果：${w.winner ? (w.winner === 100 ? '蓝方胜' : '红方胜') : '超时未分胜负'}，对局时长 ${fmt(w.time)}（模拟耗时 ${(Date.now() - t0) / 1000}s）`);
if (kv.has('json')) fs.writeFileSync(kv.get('json')!, JSON.stringify({ seed: Number(process.argv[3] ?? 1), blue: LU.blue.map(d => d.id), red: LU.red.map(d => d.id), roles: ROLES, winner: w.winner, duration: fmt(w.time), seconds: Math.round(w.time), firstWaveMeet: fmt(firstWaveMeet), cs15,
  structures: structs.map(s => ({ ...s, label: label(s) })), kills, jungle: J ? { events: jlog, log: J.log.map(e => ({ ...e, time: fmt(e.t) })), dragons: J.dragons, soul: J.soul, grubs: J.grubs } : null, champions: w.champions().map(c => ({ id: c.def!.id, team: c.team, role: c.ai.role, level: c.level, k: c.k, d: c.d, a: c.a, cs: c.cs, jungleCs: c.ai.jungleCs ?? 0, gold: Math.round(c.goldEarned), items: c.items.length, ...(c.ai.pet ? { pet: { item: c.ai.pet.item, tier: c.ai.pet.tier, treats: c.ai.pet.treats, hits: c.ai.pet.hits, dmg: Math.round(c.ai.pet.dmg) }, summoners: w.summoners!.slots(c).map(s => ({ slot: s.slot, id: s.id, casts: s.casts, ammo: s.ammo })) } : {}) })) }, null, 1));
if (BL) fs.writeFileSync(kv.get('bountylog')!, JSON.stringify(BL, null, 1));
if (ML) fs.writeFileSync(kv.get('mvmlog')!, JSON.stringify(ML));
if (LL) fs.writeFileSync(kv.get('levellog')!, JSON.stringify(LL));
if (CL) fs.writeFileSync(kv.get('castlog')!, JSON.stringify(CL));
if (PL) fs.writeFileSync(kv.get('plog')!, JSON.stringify(PL));
if (IL) fs.writeFileSync(kv.get('itemlog')!, JSON.stringify(Object.fromEntries([...IL].map(([k, m]) => [k, Object.fromEntries(m)])), null, 1));
if (DL) fs.writeFileSync(kv.get('dmglog')!, JSON.stringify(DL));
