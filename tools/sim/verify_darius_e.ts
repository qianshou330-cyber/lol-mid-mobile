/** round3 P2：德莱厄斯 E（Apprehend，DariusAxeGrabCone）离线命中测试——锥角、射程、拉拽、减速，对 wad（assets_riot/raw/cdragon/darius.bin.json + rules/champions/Darius.json）。无浏览器。
 *  背景：测试 probe_r3.ts 的 R3-S-CONE 对德莱厄斯 E 判不出（lo 点未命中），原因见下面「探针判法复现」用例：E 没有伤害，只有拉拽 + 1 s 减速，探针循环每拍 place() 把目标放回原位（会清掉拉拽 dash），
 *  又在 60 拍（2 s）后才读 buffs.length——减速 1 s 已过期，所以任何点都读成「未命中」。
 *  用法：cd <worktree> && node_modules/.bin/tsx tools/sim/verify_darius_e.ts [--base=<仓库路径>] */
import fs from 'node:fs';
import { REPO, buildWorld, addChamp, place, findSafeOpen, DT, check, finish, readJson } from './p2fix_kit';
const { tryCast } = await import(REPO + '/src/game/sim/spells');
const deg = (r: number) => r * 180 / Math.PI;
// ---- wad 读数 ----
const bin = JSON.parse(fs.readFileSync(REPO + '/assets_riot/raw/cdragon/darius.bin.json', 'utf8'));
const sp = bin['Characters/Darius/Spells/DariusAxeGrabConeAbility/DariusAxeGrabCone'].mSpell; const tg = sp.mClientData.mTargeterDefinitions[0];
const WAD = { coneAngleDegrees: tg.coneAngleDegrees as number, targeterRange: tg.coneRange as number, castRange: sp.castRange[0] as number, castConeDistance: sp.castConeDistance as number, castConeAngle: sp.castConeAngle as number, castTime: sp.mCastTime as number, slowPct: sp.DataValues.find((d: any) => d.name === 'SlowPercent').values[0] as number, slowDur: sp.DataValues.find((d: any) => d.name === 'SlowDuration').values[0] as number };
console.log('wad', JSON.stringify(WAD));
const rule = readJson('/riot/rules/champions/Darius.json').spells.E; const cfg = JSON.parse(fs.readFileSync(REPO + '/config/spells.json', 'utf8')).Darius.E;
check('规则层读到的 E 与 wad 一致（castConeAngle / castRange / castTime / 减速）', rule.castConeAngle === WAD.castConeAngle && rule.castRange[0] === WAD.castRange && rule.castTime === WAD.castTime && rule.dataValues.SlowPercent[0] === WAD.slowPct && rule.dataValues.SlowDuration[0] === WAD.slowDur, JSON.stringify({ castConeAngle: rule.castConeAngle, castRange: rule.castRange[0], castTime: rule.castTime, slow: rule.dataValues.SlowPercent[0] + '%/' + rule.dataValues.SlowDuration[0] + 's' }));
check('配置：全角 = wad castConeAngle × 2（wad 25 = 半角；Wiki Apprehend ANGLE 50°）', cfg.angle === 'castConeAngle' && cfg.angleScale === 2 && WAD.castConeAngle * 2 === 50, 'cfg.angleScale=' + cfg.angleScale + ' → 全角 ' + WAD.castConeAngle * cfg.angleScale + '°');
// ---- 无头试射：施法者在空地原点朝 +x，目标 Garen 在 (fx,fz)；不 re-pin（place 会清 dash）；在施法后 0.5 s 读：被拉动 or 带减速 ----
const w0 = buildWorld('map12'); const O = findSafeOpen(w0, 8, 6); console.log('空地原点 map12', Math.round(O.x), Math.round(O.z));
function shot(fx: number, fz: number, o: { ally?: boolean; readAt?: number; repin?: boolean; ticks?: number } = {}) {
  const w = buildWorld('map12'); const a = addChamp(w, 'Darius', 100, 0, true); const t = addChamp(w, 'Garen', o.ally ? 100 : 200, 1, false);
  place(a, O.x, O.z); a.face = 0; place(t, O.x + fx, O.z + fz); const b0 = t.buffs.length; let n = 0; const orig = w.damage.bind(w); w.damage = (s: any, tt: any, ...r: any[]) => { if (tt === t && s === a) n++; return orig(s, tt, ...r); };
  a.spells[2].cd = 0; a.mp = a.maxMp; const ok = tryCast(w, a, 'E', { x: O.x + 1000, z: O.z }); const N = Math.round((o.ticks ?? 15)); let slowAt = -1, d0 = Math.hypot(fx, fz), dMin = d0;
  for (let k = 0; k < N; k++) { w.step(DT); w.events.length = 0; if (o.repin) place(t, O.x + fx, O.z + fz); dMin = Math.min(dMin, Math.hypot(t.x - a.x, t.z - a.z)); if (slowAt < 0 && t.buffs.length > b0) slowAt = +(w.time).toFixed(2); }
  const hit = dMin < d0 - 1 || t.buffs.length > b0 || slowAt >= 0;
  return { ok: String(ok), hit, dEnd: +Math.hypot(t.x - a.x, t.z - a.z).toFixed(1), dMin: +dMin.toFixed(1), slowAt, buffs: t.buffs.length - b0, dmg: n, t };
}
const bnd = (fn: (v: number) => boolean, lo: number, hi: number) => { if (!fn(lo)) return null; if (fn(hi)) return Infinity; while (hi - lo > 1) { const m = Math.round((lo + hi) / 2); if (fn(m)) lo = m; else hi = m; } return lo; };
const GR = 65; // 英雄 gameplayRadius（Garen；标准英雄 65）
const base = shot(385, 0); console.log('0° 385', JSON.stringify({ ...base, t: undefined }));
check('正前方 385：命中——被拉近 + 带减速 + 无伤害（E 本身不造成伤害）', base.hit && base.buffs >= 1 && base.dmg === 0, JSON.stringify({ dEnd: base.dEnd, buffs: base.buffs, slowAt: base.slowAt, dmg: base.dmg }));
check('命中时刻 = 起手 + castTime 0.25 s（±1 拍）', base.slowAt > 0 && Math.abs(base.slowAt - WAD.castTime) <= DT + 1e-6, 'slowAt=' + base.slowAt);
check('拉拽：目标朝施法者移动到剩余 25% 距离（配置 pull.distance=0.75；wad 无该字段，见 README「推断」）', Math.abs(base.dEnd - 385 * 0.25) < 3, 'dEnd=' + base.dEnd + '（预期 ' + 385 * 0.25 + '）');
// 角度边界（半径 r 处，单位 0.1°）
const results: any = {};
for (const r of [200, 385, 500]) {
  const a = bnd(v => { const x = v / 10 * Math.PI / 180; return shot(r * Math.cos(x), r * Math.sin(x)).hit; }, 0, 900); const deg1 = a == null || a === Infinity ? null : a / 10;
  const exp = WAD.castConeAngle + deg(Math.atan2(GR, r)); results['angle@' + r] = { measured: deg1, expected: +exp.toFixed(2) };
  check('角度边界 @r=' + r + ' = wad 半角 25° + atan(65/r)（目标半径）', deg1 != null && Math.abs(deg1 - exp) <= 0.5, '实测 ' + deg1 + '° / 预期 ' + exp.toFixed(2) + '°');
}
const rng = bnd(v => shot(v, 0).hit, 100, 900); results.range = rng;
check('射程边界（正前方）= wad castRange(castConeDistance) ' + WAD.castConeDistance + ' + 目标半径 65 = ' + (WAD.castConeDistance + GR) + '（±2）', rng != null && Math.abs(rng - (WAD.castConeDistance + GR)) <= 2, '实测 ' + rng);
check('友军在锥内：不拉不减速', !shot(385, 0, { ally: true }).hit, JSON.stringify({ hit: shot(385, 0, { ally: true }).hit }));
check('身后 385：不命中', !shot(-385, 0).hit, 'hit=' + shot(-385, 0).hit);
check('侧面 90° 385：不命中', !shot(0, 385).hit, 'hit=' + shot(0, 385).hit);
// 减速读数
{ const w = buildWorld('map12'); const a = addChamp(w, 'Darius', 100, 0, true); const t = addChamp(w, 'Garen', 200, 1, false); place(a, O.x, O.z); a.face = 0; place(t, O.x + 300, O.z); const b0 = t.buffs.length; a.spells[2].cd = 0; a.mp = a.maxMp; tryCast(w, a, 'E', { x: O.x + 1000, z: O.z });
  let seen = -1, gone = -1; for (let k = 0; k < 90; k++) { w.step(DT); w.events.length = 0; if (seen < 0 && t.buffs.length > b0) seen = w.time; if (seen >= 0 && gone < 0 && t.buffs.length <= b0) gone = w.time; }
  const bf = t.buffs[t.buffs.length - 1]; check('减速持续 ' + WAD.slowDur + ' s（带上 wad 的 1 s）', seen > 0 && gone > 0 && Math.abs((gone - seen) - WAD.slowDur) <= 2 * DT + 1e-6, '生效 ' + seen.toFixed(2) + ' → 消失 ' + gone.toFixed(2) + ' s；buff=' + JSON.stringify(bf ?? null).slice(0, 80)); }
// 探针判法复现：re-pin + 2 s 末读 buffs → 必然读成「未命中」（这是测试探针的问题，不是技能问题）
const probeStyle = shot(385, 0, { repin: true, ticks: 60 });
const probeRead = probeStyle.buffs > 0 || probeStyle.dmg > 0; // 探针原判法：damage>0 或 2 s 末 buffs 增加
check('【复现测试探针的判法】每拍 place() 把目标放回 + 2 s 末读 buffs / 伤害：读成未命中，但同一发技能确实生效过（slowAt>0）——探针判法问题，不是技能问题', !probeRead && probeStyle.slowAt > 0, JSON.stringify({ probeRead, slowAt: probeStyle.slowAt, buffsAt2s: probeStyle.buffs, dmg: probeStyle.dmg }));
// 指示器取值（SpellTargeting.lastDims）
try {
  const { SpellTargeting } = await import(REPO + '/src/input/targeting'); const w = buildWorld('map12'); const P = addChamp(w, 'Darius', 100, 0, true); place(P, O.x, O.z);
  const svfx = { preloadPack: async () => {}, loadPack: async () => ({ texture: () => null }) } as any;
  const T: any = new SpellTargeting({ scene: { add() {} } as any, svfx, world: () => w, player: () => P, height: () => 0, ground: (px: number, py: number) => [px, py] as [number, number], unitAt: () => null, canCast: () => true, cast: () => {} });
  await new Promise(r => setTimeout(r, 30)); T.mouseAt(O.x + 800, O.z); T.key({ shiftKey: false, ctrlKey: false, altKey: false, metaKey: false }, 'E'); T.update(); const d = T.lastDims ? { ...T.lastDims } : null; T.cancel();
  check('指示器：锥 全角 50°、长 550（与模拟层同一组字段，零差）', !!d && d.kind === 'cone' && Math.abs(d.angleFull - 50) < 1e-6 && Math.abs(d.length - WAD.castConeDistance) < 1e-6, JSON.stringify(d));
} catch (e: any) { check('指示器 lastDims', false, String(e?.message ?? e).slice(0, 200)); }
fs.writeFileSync(process.env.OUT_JSON ?? '/tmp/verify_darius_e.json', JSON.stringify({ wad: WAD, origin_map12: [Math.round(O.x), Math.round(O.z)], sweeps: results }, null, 1));
finish('verify_darius_e');
