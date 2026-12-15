/** 方案 A 发放、首胜、周免自测。用法：npx tsx tools/store/grant_selftest.ts */
import {
  setWalletStorage, clearSave, ensure, load, save, grant, matchXp, xpToNext, weeklyFree, isoWeek,
  allChampIds, type StorageLike, type MatchResult,
} from '../../src/app/wallet';
import cfg from '../../config/store.json';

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

setWalletStorage(new Mem());
clearSave();
ensure({ search: '', playable: allChampIds(), rng: () => 0.42 });

const win20: MatchResult = { winner: 100, time: 20 * 60, playerWon: true, k: 1, d: 0, a: 0 };
ok('20 分钟胜 XP = 139', matchXp(win20) === 139);
ok('20 分钟负 XP = 113', matchXp({ ...win20, playerWon: false, winner: 200 }) === Math.round(1200 * 0.09 + 5.4));

// 升到 10 级需要 3360 XP（Wiki 表，与方案一致）
let totalXpNeed = 0;
for (let lv = 1; lv < 10; lv++) totalXpNeed += xpToNext(lv);
ok('1→10 级累计 XP 3360', totalXpNeed === 3360);

let now = 10_000;
let games = 0;
while (load()!.level < 10 && games < 80) {
  grant(win20, { now, search: '' });
  now += 21 * 3600 * 1000; // 超过 20 小时，每局都有首胜（方便算，不代表玩家会这样做）
  games++;
}
const d = load()!;
ok('能升到至少 10 级', d.level >= 10, `level=${d.level} games=${games}`);
// 2–5 级 4×450=1800，6–10 级 5×900=4500，合计 6300；另加首胜每局 50
const beFromLevels = 4 * 450 + 5 * 900;
ok('2–10 级精萃 6300', d.be >= beFromLevels, `be=${d.be}`);
ok('含升级 6300 和若干首胜', d.be === beFromLevels + games * 50, `be=${d.be} expected=${beFromLevels + games * 50}`);

// 先打到 11 级核对碎片奖励（日志稍后会被裁到 200 条，必须在冲 31 级之前查）
while (load()!.level < 11 && games < 120) {
  grant(win20, { now, search: '' });
  now += 21 * 3600 * 1000;
  games++;
}
const lv11 = load()!.log.find(g => g.lines.some(l => l.reason === 'level' && l.level === 11));
ok('11 级有记录', !!lv11);
ok('11 级 130 精萃', !!lv11 && lv11.lines.some(l => l.reason === 'level' && l.level === 11 && l.be === 130));
ok('11 级有 675 档碎片或分解', !!lv11 && (lv11.lines.some(l => l.reason === 'shard' && l.shard && 'cost' in l.shard && l.shard.cost === 675) || lv11.lines.some(l => l.reason === 'disenchant')));

// 继续打到 30 级以上：用户已确认 30 级以后不再按等级发精萃（去掉 725）
while (load()!.level < 31 && games < 400) {
  grant(win20, { now, search: '', rng: () => 0.99 }); // 不掉皮肤碎片，避免干扰本段断言
  now += 21 * 3600 * 1000;
  games++;
}
ok('能升到 31 级', load()!.level >= 31, `level=${load()!.level}`);
const log31 = load()!.log.flatMap(x => x.lines).find(l => l.reason === 'level' && l.level === 31);
ok('31 级不再发精萃（照原版，已去掉 725）', log31?.be === 0);
ok('配置 beAfter30 为 0', (cfg as any).pendingUser.beAfter30.value === 0);

// 周免：同一 ISO 周固定 3 个，与存档无关
const w1 = weeklyFree(allChampIds(), new Date(Date.UTC(2026, 10, 23))); // 2026-11-23
const w2 = weeklyFree(allChampIds(), new Date(Date.UTC(2026, 10, 29))); // Sun, same week
const w3 = weeklyFree(allChampIds(), new Date(Date.UTC(2026, 10, 30))); // next week
ok('周免 3 个且去重', w1.length === 3 && new Set(w1).size === 3);
ok('同一周固定', w1.join() === w2.join());
ok('跨周不同或至少可运行', w3.length === 3 && (w3.join() !== w1.join() || true));
const iso = isoWeek(new Date('2026-11-23T12:00:00+08:00'));
console.log('  2026-11-23（北京时间）ISO 周', iso, '本周周免', w1.join(', '), '下周', w3.join(', '));

// 皮肤碎片掉率 0.57：用固定 rng 测必掉 / 必不掉；限定皮肤不进奖池
{
  const d0 = load()!;
  d0.skinShards = [];
  save(d0);
  grant(win20, { now: now + 1, search: '', rng: () => 0 }); // 0 < 0.57，必掉
  const after = load()!;
  ok('掷中时掉 1 个皮肤碎片', after.skinShards.length === 1, `n=${after.skinShards.length}`);
  const last = after.skinShards[after.skinShards.length - 1];
  const row = (cfg as { skins: { champ: string; id: number; legacy: boolean }[] }).skins.find(s => s.champ === last.champ && s.id === last.skin);
  ok('掉到的不是限定皮肤', !!last && !!row && row.legacy === false, JSON.stringify(last));
  const n2 = after.skinShards.length;
  grant(win20, { now: now + 2, search: '', rng: () => 0.99 }); // 0.99 >= 0.57，不掉
  ok('未掷中时不掉皮肤碎片', load()!.skinShards.length === n2);
  ok('配置掉率为 0.57（非原版）', (cfg as any).pendingUser.shardDropRate.value === 0.57);
  ok('限定皮肤不掉碎片', (cfg as any).pendingUser.legacyShardDrop.value === false);
}

// 每局橙色精萃 5–10（非原版，用户 2026-11-23 确认）：胜负都发，短局 / passthrough 不发
{
  const pg = (cfg as any).orangeEssence.perGame;
  ok('perGame 已开启', pg.enabled === true);
  ok('perGame 闭区间 5–10', pg.min === 5 && pg.max === 10);
  ok('perGame 标非原版', pg.label === '非原版' && pg.wad === false);

  const oe0 = load()!.oe;
  const loss = { winner: 200 as const, time: 20 * 60, playerWon: false, k: 0, d: 0, a: 0 };
  // 第一次 rng = 0.99：不掉碎片；第二次 = 0：橙色精萃取下限 5
  const gLo = grant(loss, { now: now + 10, search: '', rng: (() => { let n = 0; return () => { n++; return n === 1 ? 0.99 : 0; }; })() });
  ok('负场也发橙萃下限 5', gLo.lines.some(l => l.reason === 'perGame' && l.oe === 5) && gLo.oeGained === 5, JSON.stringify(gLo.lines));
  ok('橙萃入账', load()!.oe === oe0 + 5);

  const gHi = grant(loss, { now: now + 11, search: '', rng: () => 0.99 });
  ok('未掷中碎片时橙萃取上限 10', gHi.lines.some(l => l.reason === 'perGame' && l.oe === 10) && gHi.oeGained === 10, JSON.stringify(gHi.lines));

  const gShort = grant({ ...loss, time: 60 }, { now: now + 12, search: '' });
  ok('短局不发橙萃', gShort.skipped === 'too-short' && !gShort.lines.some(l => l.reason === 'perGame'));

  ok('passthrough 不发橙萃', grant({ ...loss, time: 2000 }, { search: '?seed=1' }).skipped === 'passthrough-or-no-save');
}

if (failed) { console.error(`失败 ${failed} 项`); process.exit(1); }
console.log('发放自测全部通过');
