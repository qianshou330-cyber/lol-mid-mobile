/** 钱包存档自测（不启动浏览器、不改模拟）。用法：npx tsx tools/store/wallet_selftest.ts */
import {
  WALLET_KEY, setWalletStorage, clearSave, ensure, load, isPassthrough, hasActiveWallet,
  availableIds, owned, owns, unlock, allChampIds, priceOf, weeklyFree, isoWeek, grant, matchXp, xpToNext,
  type StorageLike,
} from '../../src/app/wallet';

class Mem implements StorageLike {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

let failed = 0;
function ok(name: string, cond: boolean, detail = '') {
  if (cond) console.log('  ok', name);
  else { console.error('  FAIL', name, detail); failed++; }
}

const mem = new Mem();
setWalletStorage(mem);

ok('passthrough seed', isPassthrough('?seed=3&lobby=1'));
ok('passthrough capture', isPassthrough('?capture=1&lobby=1'));
ok('normal lobby not passthrough', !isPassthrough('?lobby=1') && !isPassthrough(''));
ok('no save → not active', !hasActiveWallet('?lobby=1'));
ok('no save → available = all playable', availableIds(allChampIds(), '?lobby=1').length === allChampIds().length);
ok('ensure 不在 seed 下建档', ensure({ search: '?seed=1', playable: allChampIds() }) === null && load() === null);
ok('ensure 不在 capture 下建档', ensure({ search: '?capture=1', playable: allChampIds() }) === null && load() === null);

const rng = (() => { let i = 0; const seq = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]; return () => seq[i++ % seq.length]; })();
const w = ensure({ search: '', playable: allChampIds(), rng });
ok('ensure 建档', !!w && w.starter.length === 5 && w.owned.length === 5 && w.be === 0 && w.level === 1);
ok('存档键名', mem.getItem(WALLET_KEY)?.startsWith('{') === true);
ok('建档后 active', hasActiveWallet(''));
ok('seed 下即使有档也不 active', !hasActiveWallet('?seed=2'));
ok('seed 下 available 仍是全部', availableIds(allChampIds(), '?seed=2').length === allChampIds().length);
ok('正常模式 available 含送的 5 个', w!.starter.every(id => availableIds(allChampIds(), '').includes(id)));

const unowned = allChampIds().filter(id => !w!.owned.includes(id));
const cheap = unowned.sort((a, b) => priceOf(a) - priceOf(b))[0];
ok('余额不足不能解锁', unlock(cheap, '').reason === 'not-enough');
const data = load()!;
data.be = 20000; setWalletStorage(mem); // load/save via same mem; mutate then save through unlock after putting be
mem.setItem(WALLET_KEY, JSON.stringify(data));
ok('解锁英雄', unlock(cheap, '').ok === true && load()!.owned.includes(cheap) && load()!.be === 20000 - priceOf(cheap));
ok('重复解锁失败', unlock(cheap, '').reason === 'owned');

const week = isoWeek(new Date('2026-11-23T12:00:00+08:00'));
const a = weeklyFree(allChampIds(), new Date('2026-11-23T00:00:00+08:00'));
const b = weeklyFree(allChampIds(), new Date('2026-11-26T23:00:00+08:00'));
const c = weeklyFree(allChampIds(), new Date('2026-11-30T12:00:00+08:00')); // next ISO week? 23 is Mon, 30 is next Mon
ok('周免 3 个', a.length === 3);
ok('同一周结果固定', a.join() === b.join());
ok('ISO 周号', week.year === 2026 && week.week >= 47 && week.week <= 48);
ok('跨周会变（或至少函数可运行）', c.length === 3); // may or may not differ; just run

ok('短于 7 分钟不发 XP', matchXp({ winner: 100, time: 419, playerWon: true, k: 0, d: 0, a: 0 }) === 0);
const xpWin = matchXp({ winner: 100, time: 20 * 60, playerWon: true, k: 1, d: 0, a: 0 });
// 1200*0.11+6.6 = 138.6 → 139
ok('20 分钟胜 XP', xpWin === Math.round(1200 * 0.11 + 6.6));
ok('1 级升 2 级要 144 XP', xpToNext(1) === 144);

clearSave();
const w2 = ensure({ search: '', playable: allChampIds(), rng: () => 0.0 });
ok('第二份新号也是 5 个', w2!.starter.length === 5);
const g0 = grant({ winner: 100, time: 60, playerWon: true, k: 0, d: 0, a: 0 }, { search: '' });
ok('短局 grant 跳过', g0.skipped === 'too-short' && load()!.be === 0);

const g1 = grant({ winner: 100, time: 20 * 60, playerWon: true, k: 5, d: 1, a: 3 }, { now: 1_000_000, search: '' });
ok('有 XP', g1.xpGained === xpWin);
ok('首胜 50', g1.lines.some(l => l.reason === 'firstWin' && l.be === 50));
const g2 = grant({ winner: 100, time: 20 * 60, playerWon: true, k: 1, d: 0, a: 0 }, { now: 1_000_000 + 1000, search: '' });
ok('20 小时内不再首胜', !g2.lines.some(l => l.reason === 'firstWin'));
const g3 = grant({ winner: 100, time: 20 * 60, playerWon: true, k: 1, d: 0, a: 0 }, { now: 1_000_000 + 20 * 3600 * 1000, search: '' });
ok('20 小时后再次首胜', g3.lines.some(l => l.reason === 'firstWin'));

ok('passthrough 不 grant', grant({ winner: 100, time: 2000, playerWon: true, k: 0, d: 0, a: 0 }, { search: '?seed=1' }).skipped === 'passthrough-or-no-save');

if (failed) { console.error(`失败 ${failed} 项`); process.exit(1); }
console.log('全部通过');
