/** round3 P2（spec §10-18）：峡谷后门保护——敌方「召唤出的峡谷先锋」在旁也解除（Wiki Turret「Reinforced Armor」：when no enemy minions or Summoned Rift Herald are nearby；
 *  Pets, traps, and neutral monsters do not deactivate this effect；解除立即、恢复延迟 3 s）。非 wad 读数；判定半径沿用 srBackdoorRadius=1000（推断，待核实）。无浏览器。
 *  用法：cd <worktree> && node_modules/.bin/tsx tools/sim/verify_herald_backdoor.ts [--base=<仓库路径>]；--base 指向未修复代码时「先锋解除」用例应 FAIL。 */
import { buildWorld, addChamp, place, check, finish, WorldMod, DT } from './p2fix_kit';
const { Unit } = WorldMod;
const w = buildWorld('map11');
const T = w.units.find((u: any) => u.kind === 'turret' && u.team === 200 && u.targetable)!; const A = addChamp(w, 'Garen', 100, 0, false); const OUT = 3000;
place(A, T.x + OUT, T.z + OUT); T.hp = T.maxHp = 1e12;
const spawnMinion = (team: number) => { w.spawnMinion(team, 'melee'); const m = w.units[w.units.length - 1]; m.hp = m.maxHp = 1e12; return m; };
const away = (...us: any[]) => us.forEach(x => place(x, T.x + 6000 + Math.random() * 0, T.z + 6000));
// 召唤出的先锋（jungle.summonHerald 同路径，ai.herald=true）：蓝方（敌）/ 红方（己方，守塔方）
const rec = (w.jungle as any).recs.get('characters/sru_riftherald_mercenary/characterrecords/root');
const mkHerald = (team: number, summoned: boolean) => { const u = new Unit('monster', team, rec); u.sub = 'sru_riftherald_mercenary'; w.initStats(u); u.maxHp = u.hp = 1e12; u.ai = summoned ? { herald: true, turret: T, charged: true, home: [0, 0] } : { home: [0, 0] }; if (summoned) w.units.push(u); return u; }; // 中立先锋不进 w.units 的逐拍 think（jungle.think 需要营地），只在判定那一刻放进去
check('前置：峡谷世界里有先锋单位记录', !!rec, rec ? 'recs 有 sru_riftherald_mercenary' : '缺');
const enemyHerald = mkHerald(100, true), ownHerald = mkHerald(200, true), neutralHerald = mkHerald(300, false), enemyMinion = spawnMinion(100), ownMinion = spawnMinion(200);
const park = () => { away(enemyHerald, ownHerald, neutralHerald, enemyMinion, ownMinion); const i = w.units.indexOf(neutralHerald); if (i >= 0) w.units.splice(i, 1); };
const tick = (sec: number) => { for (let i = 0; i < Math.round(sec * 30); i++) { w.step(DT); w.events.length = 0; place(A, T.x + OUT, T.z + OUT); for (const h of [enemyHerald, ownHerald]) { h.hp = h.maxHp = 1e12; h.alive = true; h.target = null; h.windup = null; } } };
const hit = () => { T.hp = T.maxHp = 1e12; w.damage(A, T, 1e6, 'true'); return (1e12 - T.hp) / 1e6; };
park(); place(enemyMinion, T.x + 300, T.z); tick(0.1); const base = hit(); check('基准：敌方小兵在旁 = 不减伤', base > 0, 'base=' + base);
const rel = () => +(hit() / base).toFixed(4);
park(); tick(3.2); check('什么都不在旁，延迟已过：吃伤 20%（减伤 80%）', Math.abs(rel() - 0.2) < 1e-6, 'rel=' + rel());
place(enemyHerald, T.x + 400, T.z); check('敌方召唤先锋进入 400：立即解除', Math.abs(rel() - 1) < 1e-6, 'rel=' + rel());
tick(0.5); check('先锋仍在旁 0.5 s 后：仍解除', Math.abs(rel() - 1) < 1e-6, 'rel=' + rel());
park(); tick(0.2); check('先锋离开 0.2 s：仍在 3 s 恢复延迟内', Math.abs(rel() - 1) < 1e-6, 'rel=' + rel()); tick(2.5); check('先锋离开 2.7 s：仍未恢复', Math.abs(rel() - 1) < 1e-6, 'rel=' + rel()); tick(0.5); check('先锋离开 3.2 s：恢复 0.2', Math.abs(rel() - 0.2) < 1e-6, 'rel=' + rel());
place(enemyHerald, T.x + 999, T.z); check('敌方先锋在 999（半径 1000 内）：解除', Math.abs(rel() - 1) < 1e-6, 'rel=' + rel()); park(); tick(3.2);
place(enemyHerald, T.x + 1100, T.z); check('敌方先锋在 1100（半径外）：不解除', Math.abs(rel() - 0.2) < 1e-6, 'rel=' + rel()); park();
place(ownHerald, T.x + 300, T.z); check('守塔方自己召唤的先锋在旁：不解除', Math.abs(rel() - 0.2) < 1e-6, 'rel=' + rel()); park();
place(neutralHerald, T.x + 300, T.z); w.units.push(neutralHerald); check('野区中立先锋（非召唤、team 300）在旁：不解除', Math.abs(rel() - 0.2) < 1e-6, 'rel=' + rel()); park();
place(enemyHerald, T.x + 300, T.z); enemyHerald.alive = false; check('敌方先锋已死亡：不解除', Math.abs(rel() - 0.2) < 1e-6, 'rel=' + rel()); enemyHerald.alive = true; park();
place(enemyMinion, T.x + 300, T.z); check('回归：敌方小兵在旁仍立即解除', Math.abs(rel() - 1) < 1e-6, 'rel=' + rel()); park(); tick(3.2);
place(ownMinion, T.x + 100, T.z); check('回归：己方小兵在旁不解除', Math.abs(rel() - 0.2) < 1e-6, 'rel=' + rel()); park();
finish('verify_herald_backdoor');
