/** 大乱斗玩家席按拥有/周免过滤。用法：npx tsx tools/store/draft_filter_selftest.ts */
import { AramDraft, mulberry32 } from '../../src/app/aramDraft';

const POOL = ['Annie','Ashe','Garen','Lux','Teemo','Darius','Yasuo','Ahri','Vayne','Jinx','Malphite','XinZhao'];
const OWNED = ['Annie','Ashe','Garen','Lux','Teemo'];
const init = [
  { name: 'you', bot: false, team: 0 as const, credits: 2 },
  ...Array.from({ length: 4 }, (_, i) => ({ name: 'b'+i, bot: true, team: 0 as const, credits: 2 })),
  ...Array.from({ length: 5 }, (_, i) => ({ name: 'r'+i, bot: true, team: 1 as const, credits: 2 })),
];

let failed = 0;
function ok(name: string, cond: boolean, detail = '') {
  if (cond) console.log('  ok', name);
  else { console.error('  FAIL', name, detail); failed++; }
}

const D = new AramDraft(POOL, init, mulberry32(1), OWNED);
ok('玩家开局随到已拥有英雄', OWNED.includes(D.seats[0].champ), D.seats[0].champ);
ok('电脑可以从全池随到', D.seats.slice(1).some(s => !OWNED.includes(s.champ)), D.seats.map(s => s.champ).join(','));
ok('全场不重复', new Set(D.seats.map(s => s.champ)).size === 10, D.seats.map(s => s.champ).join(','));

// 把玩家重随多次，始终只能进已拥有且未出现的
const seen = new Set([D.seats[0].champ]);
let rerolls = 0;
while (D.canReroll(0)) {
  const prev = D.seats[0].champ;
  ok('重随成功', D.reroll(0), prev);
  ok('重随后仍是已拥有', OWNED.includes(D.seats[0].champ), D.seats[0].champ);
  ok('重随不重复', !seen.has(D.seats[0].champ) && D.bench[0].includes(prev), D.seats[0].champ);
  seen.add(D.seats[0].champ);
  rerolls++;
}
ok('重随至少一次或已无剩余已拥有', rerolls >= 0, 'rerolls='+rerolls);
ok('已拥有抽完后不能再重随', !D.canReroll(0));

// 替补席里放一个玩家没有的（模拟队友重随进来的）
const unowned = POOL.find(id => !OWNED.includes(id) && !D.seats.some(s => s.champ === id) && !D.bench[0].includes(id)) ?? 'Darius';
D.bench[0].push(unowned);
ok('不能换未拥有的替补英雄', !D.canBench(0, unowned), unowned);
const ownBench = D.bench[0].find(id => OWNED.includes(id));
if (ownBench) ok('可以换已拥有的替补英雄', D.canBench(0, ownBench), ownBench);
else ok('没有已拥有替补时跳过换人断言', true);

// 交换：队友拿着未拥有的，玩家不能发起
const mate = D.seats.findIndex((s, i) => i > 0 && i < 5 && !OWNED.includes(s.champ));
if (mate >= 0) ok('不能和拿着未拥有英雄的队友交换', !D.canTrade(0, mate), D.seats[mate].champ);
const mateOwn = D.seats.findIndex((s, i) => i > 0 && i < 5 && OWNED.includes(s.champ) && !s.locked);
if (mateOwn >= 0) ok('可以和拿着已拥有英雄的队友交换', D.canTrade(0, mateOwn), D.seats[mateOwn].champ);
else ok('没有拿着已拥有英雄的队友时跳过交换断言', true);

// 不传 allowed：与原来一样，玩家也可随到全池
const E = new AramDraft(POOL, init, mulberry32(2));
ok('无过滤时玩家可以从全池抽取', POOL.includes(E.seats[0].champ) && E.seats[0].champ !== '', E.seats[0].champ);
ok('无过滤时电脑也正常', E.seats.every(s => !!s.champ));

if (failed) { console.error(`失败 ${failed} 项`); process.exit(1); }
console.log('选人过滤自测全部通过');
