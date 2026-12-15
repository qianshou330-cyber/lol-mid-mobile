/**
 * 游戏逻辑层 · 英雄 AI（简单规则）：跟兵线走、补刀/推线、和敌方英雄换血、按技能表的 ai 提示放 QWER、残血撤退（吃血包 / 回塔下）、不越塔。
 * 每 0.2 秒思考一次（world.step 调用）。玩家英雄只在 ?autoplay 时用它。
 */
import { SLOTS, val } from './data';
import { spellInfo, canCast, tryCast } from './spells';
import { type World, type Unit, type Team, ASSUME } from './world';
import { wantHexgate, cmdUseHexgate, alliedEntrance } from './hexgates';
import type { Camp } from './jungle';
import { thinkWarding } from './wardAi';
import { botRecall } from './botRecall';
import { dhypot } from './dmath'; // 联机第 ③ 步 A：确定性数学（跨引擎位一致）

const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => dhypot(a.x - b.x, a.z - b.z);

// r3_rift_alloc：thinkChampion 的 4 个候选数组改为模块级缓冲，每次调用开头清空复用（函数不可重入、数组不外泄；内容 / 顺序与原来逐项相同）
const BUF_ENEMIES: Unit[] = [], BUF_ECHAMPS: Unit[] = [], BUF_ETURRETS: Unit[] = [], BUF_ALLYMIN: Unit[] = [];
/* r3_rift_alloc：技能循环候选缓冲与比较器（模块级复用） */
const BUF_NEAR: Unit[] = [], BUF_NEAR2: Unit[] = [];
const CMP_HP = (a: Unit, b: Unit) => a.hp - b.hp;
function lowestHpMinionNear(enemies: Unit[], u: Unit, R: number): Unit | undefined { const b2 = BUF_NEAR2; b2.length = 0; for (let k = 0; k < enemies.length; k++) { const o = enemies[k]; if (o.kind === 'minion' && dist(o, u) <= R) b2.push(o); } return b2.sort(CMP_HP)[0]; }
export function thinkChampion(w: World, u: Unit) {
  if (!u.alive || u.castLock > 0 || u.dash || u.pending) return;
  if (w.classic && u.ai.role && !thinkRole(w, u)) return;
  const T = w.time; const ai = u.ai; const hpPct = u.hp / u.maxHp; const L: string | undefined = ai.lane;
  // 已放出的可再按引爆（拉克丝 E）：圈里有敌人就引爆。撤退/技能 CD 中也可以（再按不耗蓝）。
  if (u.recast && T <= u.recast.until) {
    const z = u.recast;
    if (w.enemiesNear(u.team, z.x, z.z, z.radius).length) { tryCast(w, u, z.slot, { x: z.x, z: z.z }); return; }
  }
  // round3 sim_alloc：原来是 4 次 filter（含一个 vis 闭包），改成一趟下标循环填 4 个数组；各数组的内容和顺序与原来相同
  const enemies = BUF_ENEMIES, eChamps = BUF_ECHAMPS, eTurrets = BUF_ETURRETS, allyMinions = BUF_ALLYMIN; enemies.length = 0; eChamps.length = 0; eTurrets.length = 0; allyMinions.length = 0;
  { const us = w.units;
    for (let k = 0; k < us.length; k++) {
      const o = us[k];
      if (o.alive && o.team !== u.team && w.isVisibleTo(o, u.team) && o.kind !== 'monster' && o.kind !== 'ward') { // M5.3：野怪不走兵线；M5.4：守卫由第 4 批打野排眼处理
        enemies.push(o);
        if (o.kind === 'champion' && o.targetable) eChamps.push(o); // gap 装备：金身 / 不可选中的敌方英雄不进候选
        if (o.kind === 'turret' && o.targetable) eTurrets.push(o);
      }
      if (o.alive && o.team === u.team && o.kind === 'minion' && (!L || o.laneName === L)) allyMinions.push(o);
    } }
  const onLane = (t: Unit) => !L || t.laneName === L || t.laneName === 'base';
  const underEnemyTurret = (p: { x: number; z: number }) => { for (let k = 0; k < eTurrets.length; k++) { const t = eTurrets[k]; if (dist(t, p) < t.range + 120) return t; } return undefined; };
  const tanked = (t: Unit) => { let any = false; for (let k = 0; k < allyMinions.length; k++) if (dist(allyMinions[k], t) < t.range) { any = true; break; } return any && (t.target?.kind !== 'champion' || t.target === null); };

  // 撤退：低血量 → 有血包就去吃，否则退到己方塔后；回到 55% 或 12 秒后返回
  if (!ai.retreat && hpPct < (ai.retreatAt ?? (w.classic ? 0.4 : 0.28))) ai.retreat = T;
  if (ai.retreat && (hpPct > (w.classic ? 0.6 : 0.55) || T - ai.retreat > (w.classic ? 20 : 12))) ai.retreat = 0;
  if (ai.retreat) {
    if (hpPct < 0.5) castDefensive(w, u, eChamps);
    const relic = w.relics.filter(r => r.up && w.progress(r.x, r.z, u.team, L) < w.progress(u.x, u.z, u.team, L) + 0.05).sort((a, b) => dist(a, u) - dist(b, u))[0];
    if (relic && dist(relic, u) < 2500) { goTo(w, u, relic.x, relic.z); return; }
    const own = w.units.filter(t => t.alive && t.team === u.team && t.kind === 'turret' && t.sub !== 'shrine' && onLane(t)).sort((a, b) => w.progress(b.x, b.z, u.team, L) - w.progress(a.x, a.z, u.team, L))[0];
    const tp = own ? w.progress(own.x, own.z, u.team, L) - 0.06 * (w.laneLen / w.laneLength(L)) : 0.1; const [x, z] = w.lanePoint(tp, u.team, ai.off ?? 0, L); goTo(w, u, x, z); return;
  }

  // 第 9 项第 3 批：大乱斗传送门。只在泉水出门、往前线走时用；阈值在 config/hexgate_ai.json（推断）。
  if (!w.classic && !ai.retreat && wantHexgate(w, u)) {
    const g = alliedEntrance(w, u);
    if (g) { const r = cmdUseHexgate(w, u, g); if (r === 'channel' || r === 'walk' || r === 'busy') return; }
  }

  // 技能
  if ((ai.castAt ?? 0) <= T) for (let si = 0; si < SLOTS.length; si++) { const slot = SLOTS[si]; /* r3_rift_alloc：for-of 改下标 */
    if (!canCast(w, u, slot)) continue; const info = spellInfo(u, slot); const hint = info.cfg?.ai ?? 'enemy'; if (hint === 'none') continue;
    const R = info.cfg?.aiRange ?? Math.min(info.range, 1400);
    /* r3_rift_alloc：filter 写入复用缓冲，再按原比较器稳定排序（缓冲内容与顺序同原 filter 结果；同一英雄的技能循环不嵌套、不重入） */
    const near = BUF_NEAR; near.length = 0; for (let k = 0; k < eChamps.length; k++) { const c = eChamps[k]; if (dist(c, u) <= R + c.gameplayRadius && !underEnemyTurretUnsafe(c)) near.push(c); } near.sort(CMP_HP);
    let tgt: Unit | undefined;
    if (hint === 'enemy') tgt = near[0];
    else if (hint === 'any') tgt = near[0] ?? lowestHpMinionNear(enemies, u, R);
    else if (hint === 'combat') tgt = eChamps.find(c => dist(c, u) < 750) ? u : undefined;
    else if (hint === 'melee') tgt = u.target?.kind === 'champion' && dist(u.target, u) < 350 ? u : undefined;
    else if (hint === 'execute') { const r = info.rule; tgt = near.find(c => c.hp < val('RBaseDamage', r, info.rank, 300) + 0.75 * (u.ad - u.baseAd)); }
    else if (hint === 'swap') { // gameplay1 B10 金克丝 Q：最近的敌方英雄在机枪射程外、火箭射程内 → 换火箭；贴近或蓝少 → 换回机枪（推测的 AI 规则）
      const s = u.spells[SLOTS.indexOf(slot)]; const bonus = val('RocketBonusRange', info.rule, info.rank, 75); const base = u.range - (s.on ? bonus : 0);
      const c = eChamps.filter(o => dist(o, u) <= base + bonus + 150).sort((a, b) => dist(a, u) - dist(b, u))[0];
      if (!s.on && c && dist(c, u) > base + c.gameplayRadius && u.mp > info.cost * 4) tgt = u;
      else if (s.on && (!c || dist(c, u) <= base * 0.9 || u.mp < info.cost * 2)) tgt = u;
    }
    else if (hint === 'airborne') tgt = near.find(c => c.buffs.some(b => b.kind === 'knockup' && b.until > w.time)); // gameplay1 B10：亚索 R
    else if (hint === 'enemyGroup') tgt = near.find(c => eChamps.filter(o => dist(o, c) < 350).length >= 2 || c.hp / c.maxHp < 0.5);
    // M4 新提示（旧 5 人不用）：ally=给附近残血友军（索拉卡 W）；allyGlobal=任一友军残血（索拉卡 R）；allyFight=友军/自己在和敌方英雄交战（护盾类）；
    // lowHp=自己残血且附近有敌人（易 W）；executeDmg=按技能伤害估算能斩杀（盖伦 R / 金克丝 R）
    else if (hint === 'ally') tgt = w.units.some(o => o.alive && o.kind === 'champion' && o.team === u.team && o !== u && dist(o, u) <= R && o.hp / o.maxHp < 0.6) ? u : undefined;
    else if (hint === 'allyGlobal') tgt = w.units.some(o => o.alive && o.kind === 'champion' && o.team === u.team && o.hp / o.maxHp < 0.3 && eChamps.some(e => dist(e, o) < 1000)) ? u : undefined;
    else if (hint === 'allyFight') tgt = w.units.some(o => o.alive && o.kind === 'champion' && o.team === u.team && dist(o, u) <= R && eChamps.some(e => dist(e, o) < 700)) ? u : undefined;
    else if (hint === 'lowHp') tgt = hpPct < 0.45 && eChamps.some(c => dist(c, u) < 900) ? u : undefined;
    else if (hint === 'executeDmg') tgt = near.find(c => c.hp < estimate(w, u, info.cfg?.on?.damage, info.rule, info.rank, c));
    if (!tgt) continue;
    if (tgt === u && info.cfg?.kind === 'dash' && (hint === 'ally' || hint === 'allyFight')) { // M4：冲向需要保护的友军（布隆 W）
      const al = w.units.filter(o => o.alive && o.kind === 'champion' && o.team === u.team && o !== u && dist(o, u) <= R).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0]; if (!al) continue; tgt = al;
      const r = tryCast(w, u, slot, { x: al.x, z: al.z }); if (r) { ai.castAt = T + 0.5 + w.rng.next() * 0.6; return; } continue;
    }
    const lead = tgt === u ? 0 : Math.min(0.35, dist(tgt, u) / 2000); const vx = (tgt.x - tgt.px) * 30, vz = (tgt.z - tgt.pz) * 30;
    const r = tryCast(w, u, slot, { x: tgt.x + vx * lead, z: tgt.z + vz * lead, unit: tgt === u ? null : tgt });
    // 峡谷对线期（14 分钟前、目标血量还健康）技能消耗放慢，不再每秒都丢技能互拼；大乱斗不变
    const laning = w.classic && T < 840 && tgt !== u && tgt.kind === 'champion' && tgt.hp / tgt.maxHp > 0.5;
    if (r) { ai.castAt = T + (laning ? 3 + w.rng.next() * 3 : 0.5 + w.rng.next() * 0.6); return; }
  }
  function underEnemyTurretUnsafe(c: Unit) { const t = underEnemyTurret(c); return !!t && !tanked(t) && (hpPct < 0.9 || (w.classic && T < 840)); } // 峡谷对线期不越塔

  // 越塔保护：在敌塔射程内且塔没被小兵吸引 → 退出射程
  const tur = underEnemyTurret(u);
  if (tur && (!tanked(tur) || tur.target === u)) { const [x, z] = w.lanePoint(w.progress(tur.x, tur.z, u.team, L) - (tur.range + 220) / w.laneLength(L), u.team, ai.off ?? 0, L); goTo(w, u, x, z); return; }

  // gap 被动 #5：锤石只加拾取灵魂（安全、距离近才去捡），其它英雄 AI 不动
  if (u.def?.id === 'Thresh' && !ai.retreat && w.passives) {
    const soul = w.passives.threshNearestSoul(u);
    if (soul) {
      const d = dist(soul, u);
      const fight = eChamps.some(c => dist(c, u) < 500);
      const maxD = fight ? 300 : (w.passives.threshAiSeekRange() ?? 800);
      if (d < maxD && hpPct > 0.35 && !underEnemyTurret(soul)) { goTo(w, u, soul.x, soul.z); return; }
    }
  }

  // 普攻目标
  const myDmg = u.ad; const atkRange = (t: Unit) => u.range + (w.passives?.attackRangeBonus(u, t) ?? 0);
  const reach = u.range + 160;
  // r3_rift_alloc：filter().sort()[0] → 一趟取最小（稳定排序的第 0 个 = 键最小者里最靠前的，故用严格 <）
  let champ: Unit | undefined; for (let k = 0; k < eChamps.length; k++) { const c = eChamps[k]; if (dist(c, u) < atkRange(c) + 160 + 150 && !underEnemyTurretUnsafe(c) && (champ === undefined || c.hp < champ.hp)) champ = c; }
  // 峡谷辅助：ADC 在附近时不抢刀、不打小兵
  const sharing = w.classic && ai.role === 'support' && w.units.some(o => o.alive && o.team === u.team && o.kind === 'champion' && o.ai.role === 'bot' && dist(o, u) < 1400);
  const lastHit = sharing ? undefined : w.classic ? classicLastHit(w, u, enemies, reach) : enemies.filter(o => o.kind === 'minion' && dist(o, u) < atkRange(o) + 160 + 150 && o.hp <= w.mitigate(u, o, myDmg, 'physical') * 1.05).sort((a, b) => a.hp - b.hp)[0];
  // M5.2 峡谷：对面英雄在附近时只补最后一击（不平 A 小兵，免得补刀时普攻在冷却），对面不在就推线；大乱斗不变
  let minion: Unit | undefined, minionD = 0; for (let k = 0; k < enemies.length; k++) { const o = enemies[k]; if (o.kind === 'minion' && dist(o, u) < atkRange(o) + 160 && !sharing && (!w.classic || !eChamps.some(c => dist(c, u) < 1400))) { const d = dist(o, u); if (minion === undefined || d < minionD) { minion = o; minionD = d; } } }
  let struct: Unit | undefined; for (let k = 0; k < enemies.length; k++) { const o = enemies[k]; if (o.isStructure && o.targetable && dist(o, u) < atkRange(o) + 160 + 300 && (o.kind !== 'turret' || tanked(o))) { struct = o; break; } }
  // M5.2 峡谷对线期不对拼到死：自己血量健康且对面血量不比自己多才换血（大乱斗不变）
  const trade = champ && (w.classic ? hpPct > 0.5 && (champ.hp / champ.maxHp < (T < 840 ? Math.min(0.35, hpPct - 0.15) : hpPct - 0.15) || champ.hp < 3 * w.mitigate(u, champ, myDmg, 'physical')) : hpPct > 0.4 || champ.hp / champ.maxHp < hpPct);
  const pick = lastHit ?? (trade ? champ : undefined) ?? struct ?? minion ?? (trade ? champ : undefined);
  // 峡谷：被两个以上敌方小兵盯着、又没有可补的刀 → 往己方后撤脱离仇恨
  let aggroMin = 0; if (w.classic && !lastHit) for (let k = 0; k < enemies.length && aggroMin < 2; k++) { const o = enemies[k]; if (o.kind === 'minion' && o.target === u) aggroMin++; }
  if (w.classic && !lastHit && aggroMin >= 2) { const [x, z] = w.lanePoint(w.progress(u.x, u.z, u.team, L) - 700 / w.laneLength(L), u.team, ai.off ?? 0, L); goTo(w, u, x, z); return; }
  if (pick) { if (u.target !== pick) w.cmdAttack(u, pick); return; }
  // 峡谷补刀站位：附近有快死的敌方小兵（不在敌塔下）就走到攻击距离内等最后一击
  if (w.classic && ai.role !== 'jungle' && !sharing) {
    let soon: Unit | undefined; for (let k = 0; k < enemies.length; k++) { const o = enemies[k]; if (o.kind === 'minion' && dist(o, u) < 900 && o.hp <= w.mitigate(u, o, myDmg, 'physical') * 2.5 && !underEnemyTurret(o) && (soon === undefined || o.hp < soon.hp)) soon = o; }
    if (soon) { if (dist(soon, u) > u.range + soon.gameplayRadius) { const d = dist(soon, u) || 1, k = (d - u.range * 0.8) / d; goTo(w, u, u.x + (soon.x - u.x) * k, u.z + (soon.z - u.z) * k); } else if (u.path.length) w.cmdStop(u); return; }
  }

  // 站位：在我方兵线前沿后方，远程站得更靠后
  const front = allyMinions.length ? Math.max(...allyMinions.map(m => w.progress(m.x, m.z, u.team, L))) : ownFront(w, u, L);
  const back = (u.range > 300 ? 380 : 180) / w.laneLength(L);
  let tp = Math.max(0.12, front - back);
  if (w.classic && ai.role !== 'jungle') tp = Math.max(tp, ownFront(w, u, L) - 350 / w.laneLength(L)); // 峡谷：兵线没到时在己方最前面的塔附近等
  const et = eTurrets.filter(onLane).map(t => w.progress(t.x, t.z, u.team, L)).sort((a, b) => a - b)[0];
  if (et !== undefined && !allyMinions.some(m => eTurrets.some(t => dist(m, t) < t.range))) tp = Math.min(tp, et - (900 / w.laneLength(L)));
  const [x, z] = w.lanePoint(tp, u.team, ai.off ?? 0, L);
  if (dist({ x, z }, u) > 140) goTo(w, u, x, z);
  void ASSUME;
}
/** M5.2 峡谷最后一击：估算出手前这段时间友方小兵/塔会打掉的血量，能补到就打（自己的普攻按前摇+弹道算时间） */
function classicLastHit(w: World, u: Unit, enemies: Unit[], reach: number) {
  let best: Unit | undefined, bh = 1e9;
  for (let ei = 0; ei < enemies.length; ei++) { const o = enemies[ei]; /* r3_rift_alloc：for-of 改下标 */
    if (o.kind !== 'minion') continue; const d = dist(o, u); const range = u.range + (w.passives?.attackRangeBonus(u, o) ?? 0); if (d > range + 160 + 250) continue;
    const t = Math.max(u.atkTimer, Math.max(0, d - range - o.gameplayRadius) / Math.max(1, u.ms)) + u.windupFrac / Math.max(0.1, u.attackSpeed) + (u.missileSpeed ? Math.min(d, range) / u.missileSpeed : 0);
    let inc = 0; for (let ai = 0, wu = w.units; ai < wu.length; ai++) { const a = wu[ai]; if (a.alive && a.team === u.team && a.target === o && a !== u && (a.kind === 'minion' || a.kind === 'turret')) inc += a.ad * Math.min(1, t * a.attackSpeed) * 0.9; }
    const mine = w.mitigate(u, o, u.ad, 'physical');
    if (o.hp - inc <= mine && o.hp - inc > -mine * 0.5 && o.hp < bh) { bh = o.hp; best = o; }
  }
  return best;
}
function ownFront(w: World, u: Unit, L?: string) {
  const own = w.units.filter(t => t.alive && t.team === u.team && t.kind === 'turret' && t.sub !== 'shrine' && (!L || t.laneName === L || t.laneName === 'base'));
  return own.length ? Math.max(...own.map(t => w.progress(t.x, t.z, u.team, L))) : 0.2;
}
function goTo(w: World, u: Unit, x: number, z: number) {
  const last = u.dest; if (last && dhypot(last[0] - x, last[1] - z) < 80 && u.path.length) return;
  if (!w.nav.walkable(x, z)) { const c = w.nav.nearestWalkable(x, z); if (c < 0) return; [x, z] = w.nav.center(c); }
  w.cmdMove(u, x, z);
}
function castDefensive(w: World, u: Unit, eChamps: Unit[]) {
  for (const slot of SLOTS) {
    if (!canCast(w, u, slot)) continue; const info = spellInfo(u, slot); const c = info.cfg!;
    if (c.kind === 'buff' && (c.on?.shield || c.on?.moveSpeed || (c.on?.heal && c.allies === undefined))) { tryCast(w, u, slot, { x: u.x, z: u.z }); return; }
    if (c.kind === 'dash' && eChamps.some(e => dhypot(e.x - u.x, e.z - u.z) < 600)) {
      const own = w.shrine[u.team]; const dx = own.x - u.x, dz = own.z - u.z, d = dhypot(dx, dz) || 1; tryCast(w, u, slot, { x: u.x + dx / d * 500, z: u.z + dz / d * 500 }); return;
    }
  }
}

/** M4：按技能表估算一次伤害（含目标生命百分比部分），用于斩杀判断 */
function estimate(w: World, u: Unit, d: any, rule: any, rank: number, t: Unit) {
  if (!d) return 0; const V = (v: any) => val(v, rule, rank, 0); const hs = d.hpScale ?? 1;
  const raw = V(d.base) + V(d.ap) * u.ap + V(d.ad) * (d.adScale ?? 1) * u.ad + V(d.bonusAd) * (u.ad - u.baseAd) + V(d.targetMaxHp) * hs * t.maxHp + V(d.targetMissingHp) * hs * (t.maxHp - t.hp) + V(d.targetCurHp) * hs * t.hp;
  return w.mitigate(u, t, raw, d.type);
}

/**
 * M5.2 峡谷分路（u.ai.role = top/jungle/mid/bot/support）。返回 true = 继续走兵线逻辑（u.ai.lane 已设好），false = 本次已处理。
 *  - 上/中/下：各自兵线；辅助：下路，ADC 走远时跟上
 *  - 打野：野怪 M5.3 才做，先在己方野区营地之间巡逻；2:30 起每 60~100 秒挑一路去支援 35 秒；附近有敌方英雄就就近按兵线逻辑接战
 *  - 回城（M5.5 第 3 批，botRecall.ts）：低血 / 低蓝 / 钱够买东西且安全时回城；回不了（不安全）时血量很低还是走回泉水回复（泉水回血、顺便买装备），回满再出门
 */
export const ROLE_LANE: Record<string, string> = { top: 'top', mid: 'mid', bot: 'bot', support: 'bot', jungle: '' };
function thinkRole(w: World, u: Unit): boolean {
  const ai = u.ai; const T = w.time; const hpPct = u.hp / u.maxHp; const sh = w.shrine[u.team];
  const eNear: Unit[] = []; { const us = w.units; for (let k = 0; k < us.length; k++) { const o = us[k]; if (o.alive && o.team !== u.team && o.kind === 'champion' && w.isVisibleTo(o, u.team) && dist(o, u) < 1000) eNear.push(o); } } // r3_rift_alloc：filter 闭包 → 下标循环
  if (w.recall && botRecall(w, u)) return false; // M5.5 第 3 批：电脑回城（低血 / 低蓝 / 钱够买东西且安全；config/botRecall.json）；大乱斗 w.recall = null，不进
  if (!ai.home && T > 60 && (hpPct < 0.25 || (ai.retreat && T - ai.retreat > 8 && hpPct < 0.45))) { ai.home = true; ai.retreat = 0; }
  if (ai.home) {
    if (hpPct > 0.9 && (u.maxMp <= 0 || u.mp / u.maxMp > 0.6)) ai.home = false;
    else { if (eNear.length) castDefensive(w, u, eNear); goTo(w, u, sh.x, sh.z); return false; }
  }
  if (w.wards && thinkWarding(w, u)) return false;
  // M5.3：团队目标（大小龙 / 先锋 / 虚空幼虫 / 男爵）——集合、开打、遇到对面就打团
  if (w.jungle) { planObjectives(w, u.team); if (doObjective(w, u)) return false; }
  if (w.atakhan?.botHarvest(u)) return false; // batch2 B7：附近有长好的血玫瑰就摘（推测）
  if (ai.role === 'support') {
    ai.lane = 'bot';
    const adc = w.units.find(o => o.alive && o.team === u.team && o.kind === 'champion' && o.ai.role === 'bot');
    if (adc && !adc.ai.home && dist(adc, u) > 900 && !eNear.length) { goTo(w, u, adc.x, adc.z); return false; }
    return true;
  }
  if (ai.role !== 'jungle') { ai.lane = ROLE_LANE[ai.role] || 'mid'; return true; }
  // 打野
  if (w.jungle && ai.heraldEye) { const tur = w.jungle.heraldTarget(w, u); if (tur) { goTo(w, u, tur.x + (w.shrine[u.team].x - tur.x) * 0.12, tur.z + (w.shrine[u.team].z - tur.z) * 0.12); return false; } } // 先锋之眼：带到最近的敌方塔前放出
  if (ai.gankUntil > T) { ai.lane = ai.gankLane; return true; }
  if (w.jungle) return thinkJungler(w, u, eNear);
  if (T > 150 && T >= (ai.nextGank ?? 150)) {
    ai.nextGank = T + 60 + w.rng.next() * 40;
    const lanes = ['top', 'mid', 'bot'];
    const weak = w.units.filter(o => o.alive && o.team !== u.team && o.kind === 'champion' && o.ai.lane && lanes.includes(o.ai.lane) && o.hp / o.maxHp < 0.7);
    ai.gankLane = weak.length ? weak.sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0].ai.lane : lanes[Math.floor(w.rng.next() * 3)];
    ai.gankUntil = T + 35; ai.lane = ai.gankLane; return true;
  }
  if (eNear.length) {
    let best = 'mid', bd = 1e9; for (const n of ['top', 'mid', 'bot']) { const d = Math.abs(w.progress(u.x, u.z, u.team, n) - 0.5) * 0 + nearLane(w, n, u); if (d < bd) { bd = d; best = n; } }
    ai.lane = best; return true;
  }
  const camps = w.jungleCamps[u.team]; if (!camps?.length) { ai.lane = 'mid'; return true; }
  ai.camp = ai.camp ?? 0; const c = camps[ai.camp % camps.length];
  if (dist({ x: c[0], z: c[1] }, u) < 250) { ai.campWait = ai.campWait ?? T + 4; if (T >= ai.campWait) { ai.camp++; ai.campWait = undefined; } return false; }
  goTo(w, u, c[0], c[1]); return false;
}
function nearLane(w: World, lane: string, u: Unit) { const p = w.lanePoint(w.progress(u.x, u.z, u.team, lane), u.team, 0, lane); return dhypot(p[0] - u.x, p[1] - u.z); }

// ---------------- M5.3 打野 / 团队目标 ----------------
const EPIC_ROLES: Record<string, string[]> = { dragon: ['jungle', 'bot', 'support', 'mid'], herald: ['jungle', 'top', 'mid'], horde: ['jungle', 'top', 'mid'], baron: ['top', 'jungle', 'mid', 'bot', 'support'], atakhan: ['top', 'jungle', 'mid', 'bot', 'support'] }; // batch2 B7：厄塔汗（推测）
const EPIC_NEED: Record<string, number> = { dragon: 3, herald: 2, horde: 2, baron: 4, atakhan: 4 };
interface Plan { camp: Camp; team: Team; until: number; gatherUntil: number; started: boolean; size: number; contest: boolean }
/** 对着目标放技能（野怪 / 敌方英雄通用）：按技能表 ai 提示，跳过给友军的；对普通野怪不放大招 */
function castOn(w: World, u: Unit, tgt: Unit) {
  const T = w.time; if ((u.ai.castAt ?? 0) > T) return;
  const epic = tgt.kind === 'champion' || /dragon|baron|riftherald|horde|atakhan/.test(tgt.sub);
  for (const slot of SLOTS) {
    if (!canCast(w, u, slot)) continue; if (slot === 'R' && !epic) continue;
    const info = spellInfo(u, slot); const hint = info.cfg?.ai ?? 'enemy';
    if (hint === 'none' || hint.startsWith('ally') || hint === 'lowHp' || hint === 'execute' || hint === 'executeDmg') continue;
    const self = hint === 'combat' || hint === 'melee'; const R = info.cfg?.aiRange ?? Math.min(info.range, 1400);
    if (dist(tgt, u) > (self ? 600 : R + tgt.gameplayRadius)) continue;
    if (tryCast(w, u, slot, { x: tgt.x, z: tgt.z, unit: self ? null : tgt })) { u.ai.castAt = T + 0.5 + w.rng.next() * 0.5; return; }
  }
}
function fight(w: World, u: Unit, foes: Unit[]) {
  const t = foes.sort((a, b) => a.hp - b.hp)[0]; castOn(w, u, t); if (u.target !== t) w.cmdAttack(u, t);
}
/** 每方每 1.5 秒：决定要不要打史诗野怪 / 去争夺 */
function planObjectives(w: World, team: Team) {
  const J = w.jungle!; const T = w.time; const st = ((J as any).plan ??= { 100: { at: 0, cur: null }, 200: { at: 0, cur: null } }) as Record<Team, { at: number; cur: Plan | null }>;
  const P = st[team]; if (T < P.at) return; P.at = T + 1.5;
  const live = (p: Plan) => p.until > T && !p.camp.gone && (p.camp.up || (p.camp.nextAt ?? 1e9) - T < 25);
  if (P.cur && !live(P.cur)) { for (const c of w.champions(team)) if (c.ai.obj === P.cur) c.ai.obj = null; P.cur = null; }
  if (P.cur) return;
  const allies = w.champions(team).filter(c => c.alive && !c.ai.home); const foes = w.champions().filter(c => c.team !== team && c.alive);
  const assign = (c: Camp, members: Unit[], contest: boolean) => {
    const plan: Plan = { camp: c, team, until: T + (contest ? 40 : 80), gatherUntil: T + 18, started: contest, size: members.length, contest };
    members.forEach(m => { m.ai.obj = plan; m.ai.gankUntil = 0; }); P.cur = plan;
    J.log.push({ t: T, ev: contest ? 'contest' : 'call', team, camp: c.def.id, who: String(members.length) });
  };
  // 争夺：对面在打史诗野怪
  for (const c of J.camps) {
    if (!c.up || !['dragon', 'baron', 'herald', 'atakhan'].includes(c.def.kind) || T - c.aggroAt > 3) continue;
    const atk = c.units.some(m => m.alive && m.target?.kind === 'champion' && m.target.team !== team); if (!atk) continue;
    const p = { x: c.def.position[0], z: c.def.position[1] }; const nAtk = foes.filter(f => dist(f, p) < 1600).length;
    const mine = allies.filter(a => a.hp / a.maxHp > 0.45).sort((a, b) => dist(a, p) - dist(b, p)).slice(0, nAtk + 1);
    if (mine.length >= Math.max(2, nAtk) && mine.every(a => dist(a, p) < 7000)) { assign(c, mine, true); return; }
  }
  // 发起
  const order = ['baron', 'atakhan', 'dragon', 'herald', 'horde']; // batch2 B7
  for (const k of order) for (const c of J.camps) {
    if (c.def.kind !== k || c.gone || !(c.up || (c.nextAt !== null && c.nextAt - T < 15))) continue;
    const elder = k === 'dragon' && (c.type === 'elder' || J.elderPhase);
    const roles = elder ? EPIC_ROLES.baron : EPIC_ROLES[k]; const need = elder ? 4 : EPIC_NEED[k];
    const p = { x: c.def.position[0], z: c.def.position[1] };
    const members = allies.filter(a => roles.includes(a.ai.role) && a.hp / a.maxHp > 0.5 && !a.ai.heraldEye);
    if (members.length < need) continue;
    const adv = allies.length - foes.length;
    if (k === 'baron' && !(adv >= 1 || foes.length <= 3 || (T >= 25 * 60 && adv >= 0 && w.rng.next() < 0.3))) continue; // 推测：人数优势时打；25 分钟后人数持平也有概率逼男爵
    if (elder && adv < 0) continue;
    if (k === 'dragon' && !elder && (adv < 0 || (c.up && T - c.spawnedAt < 10 && w.rng.next() < 0.5))) continue;
    if ((k === 'herald' || k === 'horde' || k === 'atakhan') && foes.filter(f => dist(f, p) < 2500).length > members.length) continue;
    assign(c, members.sort((a, b) => dist(a, p) - dist(b, p)), false); return;
  }
}
/** 执行团队目标；true = 本次已处理 */
function doObjective(w: World, u: Unit): boolean {
  const o: Plan | null = u.ai.obj; if (!o) return false; const T = w.time; const c = o.camp;
  if (T > o.until || c.gone || (!c.up && (c.nextAt === null || c.nextAt - T > 25))) { u.ai.obj = null; return false; }
  const p = { x: c.def.position[0], z: c.def.position[1] };
  const foes = w.units.filter(f => f.alive && f.kind === 'champion' && f.team !== u.team && w.isVisibleTo(f, u.team) && dist(f, u) < 1000 && dist(f, p) < 2600);
  if (foes.length) { fight(w, u, foes); return true; }
  if (dist(u, p) > 700) { goTo(w, u, p.x, p.z); return true; }
  const mons = c.units.filter(m => m.alive && !m.ai.returning);
  if (!mons.length) { if (dist(u, p) > 450) goTo(w, u, p.x, p.z); return true; }
  if (!o.started) { // 等队友到齐（最多等到 gatherUntil）再开
    const here = w.units.filter(a => a.alive && a.kind === 'champion' && a.ai.obj === o && dist(a, p) < 900).length;
    const need = Math.min(o.size, EPIC_NEED[c.def.kind] ?? 3);
    if (here < need) {
      if (T < o.gatherUntil) { if (u.path.length) w.cmdStop(u); return true; }
      if (here < Math.max(2, need - 1)) { u.ai.obj = null; return false; } // 人没到齐（掉线/回家/阵亡）→ 放弃，不单人硬打大型野怪
    }
    o.started = true; w.jungle!.log.push({ t: T, ev: 'start', team: u.team, camp: c.def.id, who: String(here) });
  }
  const tgt = mons.sort((a, b) => dist(a, u) - dist(b, u))[0];
  castOn(w, u, tgt); if (u.target !== tgt) w.cmdAttack(u, tgt); return true;
}
/** 打野：开局按原版默认刷野路线（map11.bin Order/ChaosJunglePath）全清一轮，之后就近刷己方野区 + 河蟹，定时去抓人 */
function thinkJungler(w: World, u: Unit, eNear: Unit[]): boolean {
  const J = w.jungle!; const ai = u.ai; const T = w.time;
  if (eNear.length && eNear.some(e => dist(e, u) < 700)) { fight(w, u, eNear); return false; }
  const route: Camp[] = ai.route ??= (J.rules.path[String(u.team)] ?? []).map(L => J.camps.find(c => L === 0 ? c.def.side === u.team && c.def.key === 'owlbear' : c.def.location === L)).filter((c): c is Camp => !!c);
  let camp: Camp | undefined;
  if (!ai.firstClear) {
    ai.ri = ai.ri ?? 0;
    while (ai.ri < route.length && route[ai.ri].nextAt !== null && !route[ai.ri].up && (ai.riStarted || (route[ai.ri].nextAt ?? 0) < T)) { ai.ri++; ai.riStarted = false; } // 已清掉的营地 → 下一个
    if (ai.ri >= route.length) { ai.firstClear = T; J.log.push({ t: T, ev: 'fullclear', team: u.team, who: u.name }); ai.nextGank = T + 5; }
    else camp = route[ai.ri];
    if (camp?.up) ai.riStarted = true;
  }
  if (!camp) {
    if (T >= (ai.nextGank ?? 1e9)) { // 抓人：对面残血的路优先
      ai.nextGank = T + 70 + w.rng.next() * 50; const lanes = ['top', 'mid', 'bot'];
      const weak = w.units.filter(o => o.alive && o.team !== u.team && o.kind === 'champion' && o.ai.lane && lanes.includes(o.ai.lane) && o.hp / o.maxHp < 0.7);
      ai.gankLane = weak.length ? weak.sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0].ai.lane : lanes[Math.floor(w.rng.next() * 3)];
      ai.gankUntil = T + 30; ai.lane = ai.gankLane; J.log.push({ t: T, ev: 'gank', team: u.team, camp: ai.gankLane, who: u.name }); return true;
    }
    const up = J.camps.filter(c => c.up && (c.def.side === u.team || c.def.kind === 'crab') && c.units.some(m => m.alive));
    camp = up.sort((a, b) => dist({ x: a.def.position[0], z: a.def.position[1] }, u) - dist({ x: b.def.position[0], z: b.def.position[1] }, u))[0];
    if (!camp) { const soon = J.sideCamps(u.team).filter(c => c.nextAt !== null).sort((a, b) => (a.nextAt ?? 0) - (b.nextAt ?? 0))[0]; if (soon) goTo(w, u, soon.def.position[0], soon.def.position[1]); return false; }
  }
  const p = { x: camp.def.position[0], z: camp.def.position[1] };
  const mons = camp.units.filter(m => m.alive && !m.ai.returning);
  if (!camp.up || !mons.length) { if (dist(u, p) > 300) goTo(w, u, p.x, p.z); else if (u.path.length) w.cmdStop(u); return false; }
  if (dist(u, p) > 900) { goTo(w, u, p.x, p.z); return false; }
  // 先打在打自己的，其次血少的大怪
  const tgt = mons.find(m => m.target === u && !/mini/.test(m.sub)) ?? mons.sort((a, b) => Number(/mini/.test(a.sub)) - Number(/mini/.test(b.sub)) || dist(a, u) - dist(b, u))[0];
  castOn(w, u, tgt); if (u.target !== tgt) w.cmdAttack(u, tgt);
  return false;
}
