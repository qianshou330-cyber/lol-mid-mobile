/** round3 p2fix 验证脚本共用的无头工具：fetch 垫片（只读本地 assets_riot / .gap_assets）、建世界、造英雄。无浏览器、不写仓库。
 *  用法：在 <worktree> 下 node_modules/.bin/tsx tools/sim/<verify>.ts [--base=<仓库路径，默认本 worktree>] */
import fs from 'node:fs';
export const REPO = (process.argv.find(a => a.startsWith('--base=')) ?? '--base=' + process.cwd()).slice(7);
const PUBS = [REPO + '/assets_riot/public', REPO + '/.gap_assets/public'];
export const findPub = (url: string) => { for (const r of PUBS) { const p = r + url.split('?')[0]; if (fs.existsSync(p)) return p; } return null; };
(globalThis as any).fetch = async (url: string) => { const p = findPub(url); if (!p) return { ok: false, status: 404, json: async () => { throw new Error('404 ' + url); }, arrayBuffer: async () => { throw new Error('404 ' + url); } }; const b = fs.readFileSync(p); return { ok: true, status: 200, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; };
export const readJson = (rel: string) => { const p = findPub(rel); if (!p) throw new Error('缺资源 ' + rel); return JSON.parse(fs.readFileSync(p, 'utf8')); };
const { NavGrid } = await import(REPO + '/src/game/nav');
export const WorldMod = await import(REPO + '/src/game/sim/world');
const D = await import(REPO + '/src/game/sim/data');
const { loadShop } = await import(REPO + '/src/game/sim/shop');
const champsCfg = JSON.parse(fs.readFileSync(REPO + '/config/champions.json', 'utf8'));
const mapsCfg = JSON.parse(fs.readFileSync(REPO + '/config/maps.json', 'utf8'));
export const ver = readJson('/riot/ddragon/current.json').version;
const shop = await loadShop(ver);
export const DT = 1 / 30;
export function defOf(id: string) {
  const dd = readJson('/riot/ddragon/' + ver + '/data/zh_CN/champion/' + id + '.json').data[id]; const rules = readJson('/riot/rules/champions/' + id + '.json'); const c = champsCfg.champions.find((x: any) => x.id === id);
  return D.applyAramChampDef({ id, key: id.toLowerCase(), name: dd.name, dd: { ...dd, spells: dd.spells.map((s: any) => ({ ...s, image: '' })) }, rules, spells: D.SPELLS[id] ?? {}, ranged: dd.stats.attackrange > 300, skinRed: c?.red ?? 0 });
}
export function buildWorld(mapId: 'map12' | 'map11'): any {
  const m = readJson('/riot/map/' + mapId + '/map.json'); const nb = fs.readFileSync(findPub('/riot/map/' + mapId + '/' + m.navgrid.file)!); const N = m.navgrid.width * m.navgrid.height; const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength);
  const nav = new NavGrid(m.navgrid, new Uint16Array(ab, m.navgrid.flagsOffset, N).slice(), new Float32Array(ab, m.navgrid.heightsOffset, N).slice());
  const rules = readJson('/riot/rules/' + mapId + '.json'); if (mapId === 'map11') rules.summoners = readJson('/riot/rules/summoners.json');
  const w: any = new WorldMod.World(nav, rules, m.placements, mapsCfg.maps[mapId].lanes.mid, 1); w.shop = shop; return w;
}
export function place(u: any, x: number, z: number) { u.x = u.px = x; u.z = u.pz = z; u.path = []; u.dest = null; u.target = null; u.pending = null; u.windup = null; u.dash = null; }
export function addChamp(w: any, id: string, team: 100 | 200, slot: number, controlled = false) { const u = w.addChampion(defOf(id), team, slot, controlled); for (let i = 0; i < 4; i++) u.spells[i].rank = Math.max(1, u.spells[i].rank); u.hp = u.maxHp; u.mp = u.maxMp; return u; }
/** 平地空地（整块无草无墙），离所有建筑 ≥ minStruct */
export function findSafeOpen(w: any, halfX = 10, halfZ = 8, minStruct = 1900): any {
  const h = w.nav.h, cs = h.cellSize; const st = w.units.filter((u: any) => u.isStructure); let best: any = null;
  for (let cz = halfZ + 2; cz < h.height - halfZ - 2; cz += 2) for (let cx = halfX + 2; cx < h.width - halfX - 2; cx += 2) {
    let ok = true; for (let dz = -halfZ; dz <= halfZ && ok; dz++) for (let dx = -halfX; dx <= halfX; dx++) if (w.nav.flags[(cz + dz) * h.width + cx + dx] !== 0) { ok = false; break; }
    if (!ok) continue; const x = h.min[0] + (cx + 0.5) * cs, z = h.min[2] + (cz + 0.5) * cs; const d = Math.min(...st.map((s: any) => Math.hypot(s.x - x, s.z - z)), 1e9);
    if (d >= minStruct && (!best || d > best.d)) best = { cx, cz, x, z, d, cs };
  }
  if (!best && minStruct > 1500) return findSafeOpen(w, halfX, halfZ, minStruct - 100); if (!best) throw new Error('找不到安全空地'); return best;
}
export const results: { name: string; ok: boolean; detail: string }[] = [];
export const check = (name: string, ok: boolean, detail: string) => { results.push({ name, ok, detail }); console.log((ok ? 'PASS ' : 'FAIL ') + name + ' — ' + detail); };
export const finish = (title: string) => { const bad = results.filter(r => !r.ok).length; console.log('\n' + title + ': ' + (results.length - bad) + '/' + results.length + (bad ? ' FAIL ' + bad : ' ALL PASS')); process.exit(bad ? 1 : 0); };
