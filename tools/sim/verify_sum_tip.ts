/** round3 P2：召唤师技能失败提示（射程外 = 「目标太远」）。无浏览器。
 *  用法：cd <worktree> && node_modules/.bin/tsx <本文件> [--base=<仓库路径>]；--base 指向旧代码（01e7c48）时射程外用例应 FAIL。 */
import fs from 'node:fs';
const REPO = (process.argv.find(a => a.startsWith('--base=')) ?? '--base=/workspace/aram3d_r3_touch').slice(7);
const PUBS = [REPO + '/assets_riot/public', REPO + '/.gap_assets/public'];
const findPub = (url: string) => { for (const r of PUBS) { const p = r + url.split('?')[0]; if (fs.existsSync(p)) return p; } return null; };
(globalThis as any).fetch = async (url: string) => { const p = findPub(url); if (!p) return { ok: false, status: 404, json: async () => { throw new Error('404 ' + url); }, arrayBuffer: async () => { throw new Error('404'); } }; const b = fs.readFileSync(p); return { ok: true, status: 200, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; };
const readJson = (rel: string) => { for (const r of PUBS) { const p = r + rel; if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8')); } throw new Error('缺 ' + rel); };
const { NavGrid } = await import(REPO + '/src/game/nav');
const { World } = await import(REPO + '/src/game/sim/world');
const { SPELLS, applyAramChampDef } = await import(REPO + '/src/game/sim/data');
const { mergeSummonerRules } = await import(REPO + '/src/game/sim/summoners');
const aim = await import(REPO + '/src/ui/summonerAim');
const tt = await import(REPO + '/src/ui/touch/touchTargets');
const { loadShop } = await import(REPO + '/src/game/sim/shop');
const champsCfg = JSON.parse(fs.readFileSync(REPO + '/config/champions.json', 'utf8'));
const mapsCfg = JSON.parse(fs.readFileSync(REPO + '/config/maps.json', 'utf8'));
const ver = readJson('/riot/ddragon/current.json').version; const shop = await loadShop(ver);
const DT = 1 / 30;
function defOf(id: string) { const dd = readJson('/riot/ddragon/' + ver + '/data/zh_CN/champion/' + id + '.json').data[id]; const rules = readJson('/riot/rules/champions/' + id + '.json'); const c = champsCfg.champions.find((x: any) => x.id === id);
  return applyAramChampDef({ id, key: id.toLowerCase(), name: dd.name, dd: { ...dd, spells: dd.spells.map((s: any) => ({ ...s, image: '' })) }, rules, spells: SPELLS[id] ?? {}, ranged: dd.stats.attackrange > 300, skinRed: c?.red ?? 0 }); }
/** 峡谷世界（classic，Summoners 在构造时建好） */
function riftWorld(loadout: [string | null, string | null]) {
  const m = readJson('/riot/map/map11/map.json'); const nb = fs.readFileSync(findPub('/riot/map/map11/' + m.navgrid.file)!); const N = m.navgrid.width * m.navgrid.height; const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength);
  const nav = new NavGrid(m.navgrid, new Uint16Array(ab, m.navgrid.flagsOffset, N).slice(), new Float32Array(ab, m.navgrid.heightsOffset, N).slice());
  const rules = readJson('/riot/rules/map11.json'); rules.summoners = mergeSummonerRules(readJson('/riot/rules/summoners.json'), readJson('/riot/rules/summoners_ext.json'));
  const w: any = new World(nav, rules, m.placements, mapsCfg.maps.map11.lanes.mid, 1); w.shop = shop;
  const P = w.addChampion(defOf('Garen'), 100, 0, true);
  const lo: any = {}; lo[0] = loadout; w.configureSummoners({ loadout: lo, ai: false });
  return { w, P };
}
function place(u: any, x: number, z: number) { u.x = u.px = x; u.z = u.pz = z; u.path = []; u.dest = null; u.target = null; u.pending = null; u.windup = null; u.dash = null; }
const results: { name: string; ok: boolean; detail: string }[] = [];
const check = (name: string, ok: boolean, detail: string) => { results.push({ name, ok, detail }); console.log((ok ? 'PASS ' : 'FAIL ') + name + ' — ' + detail); };
const yn = (b: boolean) => (b ? '可选中/可放' : '不可');

/** 一个用例：施法者 P 在空旷处，目标 T 在距离 d 处。返回 {input 选中?, sim 可放?} */
function scenario(spell: string, kind: 'champ' | 'minion', d: number) {
  const { w, P } = riftWorld([spell, null]);
  // 找空旷平地
  const h = w.nav.h; let open: any = null; const st = w.units.filter((u: any) => u.isStructure);
  for (let cz = 20; cz < h.height - 20 && !open; cz += 6) for (let cx = 20; cx < h.width - 20; cx += 6) { let ok = true; for (let dz = -4; dz <= 4 && ok; dz++) for (let dx = -14; dx <= 14; dx++) if (w.nav.flags[(cz + dz) * h.width + cx + dx] & 1) { ok = false; break; } if (ok) { open = { x: h.min[0] + (cx + 0.5) * h.cellSize, z: h.min[2] + (cz + 0.5) * h.cellSize }; break; } }
  place(P, open.x, open.z);
  let T: any;
  if (kind === 'champ') T = w.addChampion(defOf('Ashe'), 200, 0, true);
  else { w.spawnMinion(200, 'melee'); T = w.units[w.units.length - 1]; }
  place(T, open.x + d, open.z);
  w.step(DT); // 让 Summoners 装配、半径就位
  place(P, open.x, open.z); place(T, open.x + d, open.z); P.visible = { 100: true, 200: true }; T.visible = { 100: true, 200: true };
  for (const u of w.units) if (u !== P && u !== T && !u.isStructure) u.alive = false; // 清掉其它单位，避免干扰选目标
  const S = w.summoners; const s = S.get(P, 'D'); if (!s) throw new Error('没有装配 ' + spell);

  return { w, P, T, S, s, open };
}
const { touchSummoner } = await import(REPO + '/src/ui/touch/touchCommands');
const { execCommand } = await import(REPO + '/src/game/sim/commands');
const hasWhy = typeof (aim as any).sumFailWhy === 'function';
const tipOf = (w: any, P: any, s: any, tgt: any) => aim.sumFailTip(s, hasWhy ? (aim as any).sumFailWhy(w, P, s, tgt) : w.summoners.check(P, s, tgt));
/** 走真实触控入口 touchSummoner：host.tip 收到的就是玩家看到的提示 */
const viaTouch = (w: any, P: any, tgt: any) => { const tips: string[] = []; const h: any = { world: () => w, player: () => P, tip: (s: string) => tips.push(s), order: (t: string, a: any) => execCommand(w, P, { tick: 0, seat: 0, seq: 0, type: t as any, args: a }), spellFail() {}, recall() {}, toggleShop() {}, toggleCamLock() {} }; const ok = touchSummoner(h, 'D', tgt); return { ok, tips }; };
for (const [spell, label, kind] of [['SummonerDot', '点燃', 'champ'], ['SummonerExhaust', '虚弱', 'champ'], ['SummonerSmite', '惩戒', 'minion']] as [string, string, 'champ' | 'minion'][]) {
  const probe = scenario(spell, kind, 300); const bb = !!probe.s.rule.castRangeUseBoundingBoxes;
  const edge = probe.s.rule.castRange + (bb ? probe.P.gameplayRadius + probe.T.gameplayRadius : 0);
  { const { w, P, T, s } = scenario(spell, kind, edge + 10); const auto = aim.sumAutoTarget(w, P, s, null);
    const t1 = tipOf(w, P, s, auto); check(label + ' 边缘外 10：点按（自动选人 = null）提示 = 目标太远', auto === null && t1 === '目标太远', 'auto=' + auto + ' tip=' + t1);
    const sp = aim.sumPick(w, P, s, 'unit', T.x, T.z, null, 350); const t2 = tipOf(w, P, s, sp.target); check(label + ' 边缘外 10：拖到目标上松手提示 = 目标太远', sp.target === null && t2 === '目标太远', 'tip=' + t2);
    const r = viaTouch(w, P, auto); check(label + ' 边缘外 10：touchSummoner 真实入口 host.tip = 目标太远，且没放出去', !r.ok && r.tips.length === 1 && r.tips[0] === '目标太远' && s.cd === 0, JSON.stringify(r) + ' cd=' + s.cd); }
  { const { w, P, T, s } = scenario(spell, kind, edge - 10); const auto = aim.sumAutoTarget(w, P, s, null); const r = viaTouch(w, P, auto); check(label + ' 边缘内 10：放得出去、没有提示', auto === T && r.ok && r.tips.length === 0 && s.cd > 0, JSON.stringify(r)); }
  { const { w, P, T, s } = scenario(spell, kind, 5000); const auto = aim.sumAutoTarget(w, P, s, null); const t = tipOf(w, P, s, auto); const exp = spell === 'SummonerSmite' ? '需要指向野怪或敌方小兵' : '需要指向可见的敌方英雄'; check(label + ' 目标在一屏之外（5000）：仍提示「需要指向…」', t === exp, 'tip=' + t); void T; }
  { const { w, P, T, s } = scenario(spell, kind, 300); T.alive = false; const t = tipOf(w, P, s, null); const exp = spell === 'SummonerSmite' ? '需要指向野怪或敌方小兵' : '需要指向可见的敌方英雄'; check(label + ' 附近没有可选目标：提示「需要指向…」不变', t === exp, 'tip=' + t); }
  { const { w, P, s } = scenario(spell, kind, 300); s.cd = 30; s.ammo = 0; const t = tipOf(w, P, s, null); check(label + ' 冷却中：提示「冷却中」不变', /冷却中$/.test(t), 'tip=' + t); }
  { const { w, P, T, s } = scenario(spell, kind, edge + 10); T.visible = { 100: false, 200: true }; const t = tipOf(w, P, s, null); const exp = spell === 'SummonerSmite' ? '需要指向野怪或敌方小兵' : '需要指向可见的敌方英雄'; check(label + ' 射程外且不可见：提示「需要指向…」', t === exp, 'tip=' + t); }
}
const bad = results.filter(r => !r.ok).length; console.log('汇总：' + (results.length - bad) + '/' + results.length + ' 通过'); process.exit(bad ? 1 : 0);
