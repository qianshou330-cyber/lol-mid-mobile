// gap B7 联机能力位单测：summonersFor（带不带 NetSetup.summoners）+ parseCaps（前 16 项 / 32 字符 / 非字符串）。
// 用法：npx tsx tools/sim/net_caps_check.ts
import { summonersFor, parseCaps, CLIENT_CAPS } from '../../src/net/netCaps';
import type { NetHuman } from '../../src/net/lockstep';
let fail = 0, n = 0;
const ok = (c: boolean, name: string, extra: unknown = '') => { n++; if (!c) fail++; console.log(`${c ? 'OK  ' : 'FAIL'} ${name}${extra !== '' ? '  ' + JSON.stringify(extra) : ''}`); };
const H = (...cids: string[]): NetHuman[] => cids.map((cid, i) => ({ seat: i, cid, name: 'p' + i }));
const SUM = { loadout: { 0: ['SummonerFlash', 'SummonerDot'] as [string, string], 1: ['SummonerHeal', 'SummonerFlash'] as [string, string] }, ai: true };
const caps = (o: Record<string, unknown>) => { const m = new Map<string, Set<string>>(); for (const [k, v] of Object.entries(o)) { const s = parseCaps(v); if (s) m.set(k, s); } return m; };
const host = 'h';
// 1 全新
{ const r = summonersFor(H(host, 'a', 'b'), caps({ a: ['sum1'], b: ['sum1', 'x'] }), host, SUM); ok(!!r && r.v === 1 && r.loadout === SUM.loadout && r.ai === true, '全新：全房都报 sum1 → 带 summoners', r); }
// 2 混旧
{ const r = summonersFor(H(host, 'a', 'old'), caps({ a: ['sum1'] }), host, SUM); ok(r === undefined, '混旧：有一个没报（旧客户端） → 不带'); }
{ const r = summonersFor(H(host, 'a', 'b'), caps({ a: ['sum1'], b: ['sum0'] }), host, SUM); ok(r === undefined, '混旧：报了但没有 sum1 → 不带'); }
// 3 空表
{ ok(summonersFor(H(host, 'a'), new Map(), host, SUM) === undefined, '空表：有队友但能力表为空 → 不带'); }
{ const r = summonersFor(H(host), new Map(), host, SUM); ok(!!r, '空表：只有房主一人 → 带（房主自己按新版算）'); }
// 4 房主自己
{ const r = summonersFor(H('a', host), caps({ a: ['sum1'] }), host, SUM); ok(!!r, '房主自己：房主不在能力表里也算新版（不论座位号）'); }
{ const r = summonersFor(H(host, 'a'), caps({ a: ['sum1'] }), 'other', SUM); ok(r === undefined, '房主自己：selfCid 不是房主 cid 时房主也要报'); }
// 5 caps 含非字符串
{ const s = parseCaps(['sum1', 5, null, { a: 1 }, ['sum1']]); ok(!!s && s.size === 1 && s.has('sum1'), 'caps 含非字符串：丢掉非字符串，字符串照收', s && [...s]); }
{ const r = summonersFor(H(host, 'a'), caps({ a: [1, true, null] }), host, SUM); ok(r === undefined, 'caps 全是非字符串 → 空集合 → 不带'); }
{ ok(parseCaps('sum1') === null && parseCaps({ 0: 'sum1' }) === null && parseCaps(undefined) === null, 'caps 不是数组 → null（房主忽略，不记表）'); }
// 6 caps 为空数组
{ const s = parseCaps([]); ok(!!s && s.size === 0, 'caps 为空数组 → 空集合'); ok(summonersFor(H(host, 'a'), caps({ a: [] }), host, SUM) === undefined, 'caps 为空数组 → 不带'); }
// 上限：前 16 项、每项 32 字符
{ const raw = [...Array.from({ length: 16 }, (_, i) => 'x' + i), 'sum1']; const s = parseCaps(raw)!; ok(s.size === 16 && !s.has('sum1'), '只取前 16 项：第 17 项的 sum1 不算', s.size); }
{ const raw = Array.from({ length: 1000 }, (_, i) => 'y' + i); ok(parseCaps(raw)!.size === 16, '1000 项 → 只留 16'); }
{ const s = parseCaps(['a'.repeat(100), 'sum1' + 'z'.repeat(40)])!; ok([...s].every(x => x.length <= 32) && !s.has('sum1'), '每项截到 32 字符（截完不等于 sum1 就不算）', [...s].map(x => x.length)); }
{ const s = parseCaps([5, 'sum1'])!; ok(s.has('sum1'), '非字符串占名额但不挤掉前 16 项内的 sum1'); }
// 离开：删表后不再算
{ const m = caps({ a: ['sum1'] }); m.delete('a'); ok(summonersFor(H(host, 'a'), m, host, SUM) === undefined, '离开后删表（peer leave）→ 该 cid 重连前不算新版'); }
// 没选召唤师技能（sum 为空）
{ ok(summonersFor(H(host, 'a'), caps({ a: ['sum1'] }), host, undefined) === undefined, 'sum 为空 → 不带'); }
ok(CLIENT_CAPS.includes('sum1') && CLIENT_CAPS.length <= 16, '本客户端能力位含 sum1');
console.log(fail ? `失败 ${fail} / ${n}` : `全部通过（${n} 项）`); process.exit(fail ? 1 : 0);
