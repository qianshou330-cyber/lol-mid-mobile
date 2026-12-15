/** 皮肤碎片升级 / 分解 / 选用自测。用法：npx tsx tools/store/skin_selftest.ts */
import {
  setWalletStorage, clearSave, ensure, load, save, upgradeCost, disenchantOeOf,
  upgradeShard, disenchantShard, selectSkin, ownsSkin, selectedSkin, allChampIds,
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

ok('升级费用 975-300=675', upgradeCost(975) === 675);
ok('升级费用 520-300=220', upgradeCost(520) === 220);
ok('分解 975 的 20%=195', disenchantOeOf(975) === 195);
ok('分解 520 的 20%=104', disenchantOeOf(520) === 104);
ok('分解 750 的 20%=150', disenchantOeOf(750) === 150);

setWalletStorage(new Mem());
clearSave();
ensure({ search: '', playable: allChampIds(), rng: () => 0.1 });
const d0 = load()!;
d0.oe = 1000;
d0.owned = ['Garen', 'Yasuo'];
d0.skins = { Garen: [0], Yasuo: [0] };
d0.skinShards = [
  { kind: 'skin', champ: 'Garen', skin: 10 },
  { kind: 'skin', champ: 'Yasuo', skin: 1 },
];
save(d0);

ok('有碎片但尚未拥有该皮肤', !ownsSkin('Garen', 10, ''));
const up = upgradeShard('Garen', 10, '');
ok('升级成功', up.ok === true && up.oe === 450, JSON.stringify(up)); // 750-300=450, Garen 10 is 750 RP
ok('余额扣除', load()!.oe === 1000 - 450, `oe=${load()!.oe}`);
ok('碎片已消耗', !load()!.skinShards.some(s => s.champ === 'Garen' && s.skin === 10));
ok('已拥有该皮肤', ownsSkin('Garen', 10, ''));
ok('升级后自动选用', selectedSkin('Garen', '') === 10);

ok('重复升级失败', upgradeShard('Garen', 10, '').ok === false);
ok('没有碎片不能升级', upgradeShard('Ashe', 2, '').reason === 'no-shard');

const poor = load()!;
poor.oe = 10;
save(poor);
ok('橙萃不足不能升级', upgradeShard('Yasuo', 1, '').reason === 'not-enough');
poor.oe = 2000; save(poor);

const dis = disenchantShard('Yasuo', 1, '');
ok('分解成功', dis.ok === true && dis.oe === 195, JSON.stringify(dis)); // Yasuo High Noon 975
ok('分解得到橙萃', load()!.oe === 2000 + 195, `oe=${load()!.oe}`);
ok('分解后碎片消失', !load()!.skinShards.some(s => s.champ === 'Yasuo'));

ok('选用默认皮肤', selectSkin('Garen', 0, '').ok);
ok('当前是默认', selectedSkin('Garen', '') === 0);
ok('再选用已拥有皮肤', selectSkin('Garen', 10, '').ok && selectedSkin('Garen', '') === 10);
ok('不能选用没有的皮肤', selectSkin('Yasuo', 1, '').ok === false);

if (failed) { console.error(`失败 ${failed} 项`); process.exit(1); }
console.log('皮肤自测全部通过');
