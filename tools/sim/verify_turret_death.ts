/**
 * r3_turret_death：塔血量归零 / 胜负已分后必须停止索敌、开火，并同帧收掉范围圈、锁定线（headless，无浏览器）。
 * 运行：cd <worktree> && REPO=$PWD node_modules/.bin/tsx tools/sim/verify_turret_death.ts
 * 每张图（map12 大乱斗 / map11 峡谷）× 每类塔（outer 外塔 / inner 内塔 / inhibitor 高地塔 / nexus 水晶枢纽塔(门牙塔)；map12 没有 inner）× 蓝红双方，4 个场景：
 *   A 前摇中击杀    塔刚起前摇时血量归零
 *   B 弹道在飞时击杀  塔弹道已发射、未命中时血量归零（规则：照常结算，推断待核实，见 README）
 *   C 胜负已分      水晶被摧毁（winner 已定，afterWin 演出期间世界仍在走）时塔还在前摇 / 弹道在飞
 *   D 边缘用例      塔死后 90 拍 + 同一拍内（击杀后、下一次 step 前）状态
 * 模拟层检查：击杀当下 target / windup 清空；之后无新弹道 / 无新攻击动画事件 / 无塔发起的新普攻。
 * 表现层检查（用真实 TurretRangeFx / TurretAttackFx + 替身的 StructureVfx，只记录 playSystem / fadeOut / stop 调用）：
 *   - 击杀同一帧：范围圈 stats.shown=false、锁定线（laser 系统）已 fadeOut、蓄力（cast）已 fadeOut；之后不再有 laser / cast / 新弹体特效；
 *   - 胜负已分：范围圈隐藏、锁定线 / 蓄力 / 飞行中弹体特效全收、不播命中特效。
 */
import fs from 'node:fs';
const REPO = process.env.REPO ?? process.cwd();
const PUBS = [REPO + '/assets_riot/public', REPO + '/.gap_assets/public'];
const findPub = (url: string) => { for (const r of PUBS) { const p = r + url.split('?')[0]; if (fs.existsSync(p)) return p; } return null; };
(globalThis as any).fetch = async (url: string) => {
  const p = findPub(url); if (!p) return { ok: false, status: 404, json: async () => { throw new Error('404 ' + url); }, arrayBuffer: async () => { throw new Error('404 ' + url); } };
  const b = fs.readFileSync(p);
  return { ok: true, status: 200, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
};
const readJson = (rel: string) => { const p = findPub(rel); if (!p) throw new Error('缺资源 ' + rel); return JSON.parse(fs.readFileSync(p, 'utf8')); };
const { NavGrid } = await import(REPO + '/src/game/nav');
const { World } = await import(REPO + '/src/game/sim/world');
const { SPELLS, applyAramChampDef } = await import(REPO + '/src/game/sim/data');
const { loadShop } = await import(REPO + '/src/game/sim/shop');
const champsCfg = JSON.parse(fs.readFileSync(REPO + '/config/champions.json', 'utf8'));
const mapsCfg = JSON.parse(fs.readFileSync(REPO + '/config/maps.json', 'utf8'));
const ver = readJson('/riot/ddragon/current.json').version;
const shop = await loadShop(ver);
const DT = 1 / 30;

function defOf(id: string) {
  const dd = readJson('/riot/ddragon/' + ver + '/data/zh_CN/champion/' + id + '.json').data[id];
  const rules = readJson('/riot/rules/champions/' + id + '.json'); const c = champsCfg.champions.find((x: any) => x.id === id);
  return applyAramChampDef({ id, key: id.toLowerCase(), name: dd.name, dd: { ...dd, spells: dd.spells.map((s: any) => ({ ...s, image: '' })) }, rules, spells: SPELLS[id] ?? {}, ranged: dd.stats.attackrange > 300, skinRed: c?.red ?? 0 });
}
function buildWorld(mapId: 'map12' | 'map11') {
  const m = readJson('/riot/map/' + mapId + '/map.json'); const nb = fs.readFileSync(findPub('/riot/map/' + mapId + '/' + m.navgrid.file)!);
  const N = m.navgrid.width * m.navgrid.height; const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength);
  const nav = new NavGrid(m.navgrid, new Uint16Array(ab, m.navgrid.flagsOffset, N).slice(), new Float32Array(ab, m.navgrid.heightsOffset, N).slice());
  const rules = readJson('/riot/rules/' + mapId + '.json'); if (mapId === 'map11') rules.summoners = readJson('/riot/rules/summoners.json');
  const w: any = new World(nav, rules, m.placements, mapsCfg.maps[mapId].lanes.mid, 1); w.shop = shop; return w;
}
function place(u: any, x: number, z: number) { u.x = u.px = x; u.z = u.pz = z; u.path = []; u.dest = null; u.target = null; u.pending = null; u.windup = null; u.dash = null; }


import * as THREE from 'three';
const { TurretRangeFx } = await import(REPO + '/src/render/turretRangeFx');
const { TurretAttackFx } = await import(REPO + '/src/render/turretAttackFx');

type R = { map: string; sub: string; team: number; id: number; scen: string; ok: boolean; why: string[]; info: any };
const out: R[] = [];

/** 替身 StructureVfx：任何系统键都能解析；记录 playSystem / fadeOut / stop */
function mockSvfx() {
  const calls: { key: string; inst: any; opts: any }[] = [];
  const keys = new Proxy({}, { get: (_t, k) => ({ system: String(k), remap: false }) });
  const spellKeys = new Proxy({}, { get: (_t, k) => ({ mMissileEffectKey: 'MISSILE', mMissileEffectPlayerKey: 'MISSILE_P', mHitEffectKey: 'HIT' }) });
  const svfx: any = {
    attackDefs: { skins: { turret_order: { keys }, turret_chaos: { keys } }, spells: spellKeys }, cache: { missing: new Set(), defs: { systems: {} } },
    playSystem(path: string, _remap: boolean, opts: any) {
      const inst: any = { path, opts, stopped: false, faded: false, done: false, Q: new THREE.Quaternion(), stop() { this.stopped = true; }, kill() { this.stopped = true; this.killed = true; this.done = true; }, fadeOut() { this.faded = true; this.stopped = true; } };
      calls.push({ key: path, inst, opts }); return inst;
    },
  };
  return { svfx, calls };
}
const isLaser = (c: any) => c.key === 'Turret_BA_LaserSight_beam';
const isCast = (c: any) => /Cas_Champ|755c76df/.test(c.key);
const isMissile = (c: any) => c.key === 'MISSILE' || c.key === 'MISSILE_P';
const isHit = (c: any) => c.key === 'HIT';

function run(mapId: 'map12' | 'map11', T0: any, scen: 'A' | 'B' | 'C'): R {
  const w = buildWorld(mapId);
  const T = w.units.find((u: any) => u.id === T0.id)!;
  const enemyTeam = T.team === 100 ? 200 : 100;
  for (const u of w.units) if (u !== T && (u.kind === 'champion' || u.kind === 'minion')) u.alive = false;
  T.prereq = []; T.prereqAny = []; T.invuln = false;
  const C = w.addChampion(defOf('Garen'), enemyTeam, 0, false);
  for (const u of w.units) if (u.kind === 'turret' && u !== T) u.alive = false; // 邻塔 / 泉水塔不干扰（也让范围圈只可能指向 T）
  const cx = 7500, cz = 7500; const ang = Math.atan2(cz - T.z, cx - T.x); let px = 0, pz = 0, found = false;
  for (let k = 0; k < 24 && !found; k++) for (const f of [0.6, 0.45, 0.3]) { const a = ang + k * Math.PI / 12; px = T.x + Math.cos(a) * T.range * f; pz = T.z + Math.sin(a) * T.range * f; if (w.nav.walkable(px, pz)) { found = true; break; } }
  place(C, px, pz); C.hp = C.maxHp = 1e7;
  const { svfx, calls } = mockSvfx(); const sounds: string[] = [];
  const tfx = new TurretAttackFx(svfx, () => null, () => 0, (n: string) => sounds.push(n)); const rfx = new TurretRangeFx(new THREE.Group(), () => 0);
  const info: any = { range: T.range, dist: Math.round(Math.hypot(C.x - T.x, C.z - T.z)), sub: T.sub, kind: T.kind };
  const why: string[] = [];
  const tick = () => { // 跟 gameApp 同序：step → 事件（anim → onWindup）→ 渲染帧（tfx.update / rfx.update）
    C.hp = C.maxHp; place(C, px, pz); w.step(DT);
    for (const e of w.events) { if (e.t === 'anim' && e.u.kind === 'turret' && e.clip === 'attack') tfx.onWindup(e.u); }
    return w.events.splice(0);
  };
  const frame = () => { tfx.update(w, 1); rfx.update(w, C, DT); };
  tick(); frame(); // 第一拍：塔可能已经起前摇（anim 事件要交给 tfx.onWindup，跟 gameApp 一致）
  let reached = false;
  for (let k = 0; k < 300; k++) {
    const ev = tick(); frame(); void ev;
    if ((scen === 'A' || scen === 'C') && T.windup) { reached = true; break; }
    if (scen === 'B' && w.projectiles.some((p: any) => p.owner === T && p.alive)) { reached = true; break; }
  }
  if (!reached) return { map: mapId, sub: T.sub, team: T.team, id: T.id, scen, ok: false, why: ['没触发到前摇/弹道（场景搭建失败）'], info };
  if (scen === 'C') { // 让弹道也在飞：再跑到有弹道（前摇结束）为止，然后宣布胜负
    for (let k = 0; k < 60 && !w.projectiles.some((p: any) => p.owner === T && p.alive); k++) { tick(); frame(); }
  }
  // 击杀 / 胜负之前的表现层基线：范围圈显示、锁定线在放
  info.before = { rangeShown: rfx.stats.shown, rangeTurret: rfx.stats.turretId, lasers: calls.filter(isLaser).length, casts: calls.filter(isCast).length, missiles: calls.filter(isMissile).length, inflight: w.projectiles.filter((p: any) => p.owner === T && p.alive).length, windup: !!T.windup, target: T.target?.name ?? null };
  if (!rfx.stats.shown) why.push('基线：击杀前范围圈没显示（场景搭建失败）');
  if (!calls.some(isLaser)) why.push('基线：击杀前没有锁定线（场景搭建失败）');
  const nCalls0 = calls.length; const firstProjId = Math.max(0, ...w.projectiles.map((p: any) => p.id));
  const inflight0 = w.projectiles.filter((p: any) => p.owner === T && p.alive);
  if (scen === 'C') { w.winner = enemyTeam as any; w.afterWin = true; w.events.push({ t: 'end', winner: enemyTeam, nexus: w.nexus[T.team] } as any); }
  else { w.damage(C, T, 1e9, 'true', true); if (T.alive) why.push('塔没死（场景搭建失败）'); }
  w.events.length = 0;
  // ---- 同一帧（击杀 / 胜负已定，下一次 step 之前）----
  if (scen !== 'C') { if (T.target) why.push('击杀当下 target 未清空'); if (T.windup) why.push('击杀当下 windup 未清空'); }
  frame();
  const lasers = calls.filter(isLaser), casts = calls.filter(isCast);
  info.sameFrame = { rangeShown: rfx.stats.shown, lasersFaded: lasers.every(c => c.inst.faded), castsFaded: casts.every(c => c.inst.faded || c.inst.stopped) };
  if (rfx.stats.shown) why.push('同帧范围圈仍显示（turretId=' + rfx.stats.turretId + '）');
  if (!lasers.every(c => c.inst.faded)) why.push('同帧锁定线没收（fadeOut 未调用）');
  if (!casts.every(c => c.inst.faded || c.inst.stopped)) why.push('同帧蓄力特效没收');
  // ---- 之后 90 拍 ----
  let newProj = 0, newAnim = 0, towerDmg = 0, tgtSet = 0, windSet = 0; const seen = new Set<number>(); let tFirst = -1; const t0 = w.time;
  let rangeShownAfter = 0;
  for (let k = 0; k < 90; k++) {
    const ev = tick(); frame();
    if (T.target) tgtSet++; if (T.windup) windSet++;
    if (rfx.stats.shown) rangeShownAfter++;
    for (const p of w.projectiles) if (p.owner === T && p.id > firstProjId && !seen.has(p.id)) { seen.add(p.id); newProj++; }
    for (const e of ev) { if (e.t === 'anim' && e.u === T) newAnim++; if (e.t === 'damage' && e.src === T) { towerDmg++; if (tFirst < 0) tFirst = +(w.time - t0).toFixed(3); } }
  }
  const after = calls.slice(nCalls0);
  const newLaser = after.filter(isLaser).length, newCast = after.filter(isCast).length, newMissile = after.filter(isMissile).length, hits = after.filter(isHit).length;
  info.after = { newProj, newAnim, towerDmgEvents: towerDmg, firstTowerDmg_s: tFirst, tgtSet, windSet, rangeShownAfter, newLaser, newCast, newMissileFx: newMissile, hitFx: hits, inflightAtKill: inflight0.length, inflightAlive: inflight0.filter((p: any) => p.alive).length };
  if (tgtSet) why.push('之后 ' + tgtSet + ' 拍 target 非空'); if (windSet) why.push('之后 ' + windSet + ' 拍 windup 非空');
  if (newProj) why.push('之后新发 ' + newProj + ' 个弹道'); if (newAnim) why.push('之后出现 ' + newAnim + ' 个攻击动画事件');
  if (rangeShownAfter) why.push('之后 ' + rangeShownAfter + ' 拍范围圈又显示');
  if (newLaser) why.push('之后又画了 ' + newLaser + ' 条锁定线'); if (newCast) why.push('之后又播了 ' + newCast + ' 个蓄力特效'); if (newMissile) why.push('之后又新播 ' + newMissile + ' 个弹体特效');
  if (scen === 'A') { if (towerDmg) why.push('前摇中被击杀，之后仍有 ' + towerDmg + ' 次塔伤害'); }
  if (scen === 'B') { // 规则：已发射的弹道照常结算（推断，待核实）
    if (towerDmg < inflight0.length) why.push('规则=已发射弹道照常结算，但飞行中 ' + inflight0.length + ' 发只结算了 ' + towerDmg);
    if (hits < 1) why.push('规则=照常结算，应播命中特效，实际 0');
  }
  if (scen === 'C') { // 胜负已分：飞行中弹道也不再结算，弹体特效收掉，不播命中
    if (towerDmg) why.push('胜负已分后仍有 ' + towerDmg + ' 次塔伤害');
    if (inflight0.some((p: any) => p.alive)) why.push('胜负已分后塔弹道仍在飞');
    if (hits) why.push('胜负已分后仍播了 ' + hits + ' 个命中特效');
    if (!calls.filter(isMissile).every(c => c.inst.faded || c.inst.stopped)) why.push('胜负已分后弹体特效没收');
  }
  return { map: mapId, sub: T.sub, team: T.team, id: T.id, scen, ok: why.length === 0, why, info };
}

for (const mapId of ['map12', 'map11'] as const) {
  const w0 = buildWorld(mapId);
  const turrets = w0.units.filter((u: any) => u.kind === 'turret' && u.sub !== 'shrine');
  const subs = [...new Set(turrets.map((u: any) => u.sub))] as string[];
  console.log('## ' + mapId + ' 塔类型：' + subs.map(s => s + '×' + turrets.filter((u: any) => u.sub === s).length).join(' ') + '；泉水塔 shrine=' + w0.units.filter((u: any) => u.sub === 'shrine').length + '（无敌，不会被打爆，不在范围内）');
  for (const sub of subs) for (const team of [100, 200]) {
    const t = turrets.find((u: any) => u.sub === sub && u.team === team); if (!t) continue;
    for (const scen of ['A', 'B', 'C'] as const) {
      const r = run(mapId, t, scen); out.push(r);
      console.log((r.ok ? 'PASS ' : 'FAIL ') + mapId + ' ' + sub + ' team' + team + ' #' + t.id + ' 场景' + scen + ' ' + JSON.stringify(r.info) + (r.why.length ? '  <- ' + r.why.join('；') : ''));
    }
  }
}
const bad = out.filter(r => !r.ok); console.log('合计 ' + (out.length - bad.length) + '/' + out.length + ' PASS');
fs.writeFileSync(process.env.OUT ?? '/tmp/turret_death_result.json', JSON.stringify(out, null, 1));
process.exit(bad.length ? 1 : 0);
