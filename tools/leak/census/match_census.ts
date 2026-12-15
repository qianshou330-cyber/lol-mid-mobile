// r3 alloc_p3：node 里跑一整局（headless 模拟 + 表现层特效：Vfx / StructureVfx / ChampFx / TurretAttackFx），数 three Texture / BufferGeometry 的创建次数并按创建栈聚合。
// 计数只在本脚本里 monkey-patch（Texture.prototype.mipmaps / BufferGeometry.prototype.drawRange 的 setter：构造函数里第一次赋值时计一次），src 不改。
// 环境变量 CENSUS_STOP=步数：到步数就结束这一局（整局在假环境下跑不完，见下）；CENSUS_DBG=1 每 150 步打一行进度。
// 用法：nice -n 19 npx tsx tools/leak/census/match_census.ts [局数=2] [最长分钟=40] [种子=1] [out=json 路径]
// 局与局之间按 gameApp backToLobby 的顺序收尾（removeSprite → vfx.update(1e6) → svfx.clear / cfx.clear / tfx.clear → unloadTextures / unloadPacks）。
// 与浏览器的差别（README 有）：不渲染（没有 WebGL，图片用 PNG 头读尺寸的假 Image）、不建单位模型（UnitView）、迷雾按全可见、一个模拟步 = 一帧（dt 1/30）。
import fs from 'node:fs';
const PUB = 'assets_riot/public';
const args = process.argv.slice(2); const NM = Number(args[0] ?? 2), MAXMIN = Number(args[1] ?? 40), SEED = Number(args[2] ?? 1); const OUT = args[3];
// ---- 表现层用的 Math.random 固定种子（改前 / 改后同序列；模拟本身用 w.rng，不受影响）
let rs = 987654321; Math.random = () => ((rs = (rs * 16807) % 2147483647) / 2147483647);
// ---- 打桩：fetch（读本地 assets_riot/public）、Image（读 PNG 头给宽高，异步触发 load）、location
(globalThis as any).fetch = async (url: string) => { const p = PUB + decodeURI(String(url).split('?')[0]); if (!fs.existsSync(p)) return { ok: false, status: 404, headers: { get: () => null }, json: async () => { throw new Error('404 ' + p); }, arrayBuffer: async () => new ArrayBuffer(0) };
  const b = fs.readFileSync(p); return { ok: true, status: 200, headers: { get: (k: string) => (k.toLowerCase() === 'content-type' ? (p.endsWith('.json') ? 'application/json' : 'application/octet-stream') : null) }, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; };
const pngDims = (p: string): [number, number] => { try { const fd = fs.openSync(p, 'r'); const h = Buffer.alloc(24); fs.readSync(fd, h, 0, 24, 0); fs.closeSync(fd); return [h.readUInt32BE(16), h.readUInt32BE(20)]; } catch { return [0, 0]; } };
let imgs = 0;
(globalThis as any).document = { createElementNS: () => { const L: Record<string, Function[]> = {}; const img: any = { width: 0, height: 0, addEventListener(t: string, f: Function) { (L[t] ??= []).push(f); }, removeEventListener(t: string, f: Function) { L[t] = (L[t] ?? []).filter(g => g !== f); },
  set src(v: string) { imgs++; const p = PUB + decodeURI(String(v).split('?')[0]); const ok = fs.existsSync(p); if (ok) [img.width, img.height] = pngDims(p); setTimeout(() => { for (const f of [...(L[ok ? 'load' : 'error'] ?? [])]) f.call(img, {}); }, 0); } }; return img; } };
(globalThis as any).document.createElement = () => ({ getContext: () => null }); // uvRegionAlphaRead：没有 2D 画布 → 按「不翻转」处理（浏览器里少数贴图 UV 在透明区的网格会 flipGeomV 克隆一份几何，这里数不到）
(globalThis as any).window = globalThis;
// ---- 计数
Error.stackTraceLimit = 30;
const THREE = await import('three');
type Rec = { n: number; per: number[] };
const stacks = { Texture: new Map<string, Rec>(), Geometry: new Map<string, Rec>() };
const totals = { Texture: [] as number[], Geometry: [] as number[] }; let cur = -1;
const clean = (l: string) => { const m = l.match(/\(?([^()]*\/(src|tools)\/[^():]+):(\d+):\d+\)?/); return m ? m[1].replace(/^.*\/(src|tools)\//, '$1/') + ':' + m[3] : null; };
function hit(kind: 'Texture' | 'Geometry', ctor: string) {
  if (cur < 0) return; totals[kind][cur] = (totals[kind][cur] ?? 0) + 1;
  const fr = (new Error().stack ?? '').split('\n').slice(1).map(clean).filter((x): x is string => !!x && !x.includes('tools/leak/census'));
  const key = ctor + ' @ ' + (fr.slice(0, 3).join(' <- ') || '(three 内部 / 无 src 帧)');
  const r = stacks[kind].get(key) ?? { n: 0, per: [] }; r.n++; r.per[cur] = (r.per[cur] ?? 0) + 1; stacks[kind].set(key, r);
}
const hook = (proto: any, prop: string, kind: 'Texture' | 'Geometry') => Object.defineProperty(proto, prop, { configurable: true, get() { return undefined; },
  set(v) { hit(kind, this.constructor?.name ?? '?'); Object.defineProperty(this, prop, { value: v, writable: true, configurable: true, enumerable: true }); } });
hook(THREE.Texture.prototype, 'mipmaps', 'Texture'); hook(THREE.BufferGeometry.prototype, 'drawRange', 'Geometry');
// ---- 模拟（同 tools/sim/headless.ts 的开局）
const { NavGrid } = await import('../../../src/game/nav');
const { World } = await import('../../../src/game/sim/world');
const { thinkChampion } = await import('../../../src/game/sim/ai');
const { SPELLS, applyAramChampDef, SHARED_VFX } = await import('../../../src/game/sim/data') as any;
const { loadShop } = await import('../../../src/game/sim/shop');
const champs = JSON.parse(fs.readFileSync('config/champions.json', 'utf8')); const maps = JSON.parse(fs.readFileSync('config/maps.json', 'utf8'));
const { Vfx } = await import('../../../src/render/vfx');
const { StructureVfx } = await import('../../../src/render/vfx/runtime');
const { ChampFx } = await import('../../../src/render/champFx');
const { TurretAttackFx } = await import('../../../src/render/turretAttackFx');
const ver = JSON.parse(fs.readFileSync(PUB + '/riot/ddragon/current.json', 'utf8')).version;
const m = JSON.parse(fs.readFileSync(PUB + '/riot/map/map12/map.json', 'utf8')); const nb = fs.readFileSync(PUB + '/riot/map/map12/' + m.navgrid.file);
const N = m.navgrid.width * m.navgrid.height; const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength);
const nav = new NavGrid(m.navgrid, new Uint16Array(ab, m.navgrid.flagsOffset, N), new Float32Array(ab, m.navgrid.heightsOffset, N));
const rules = JSON.parse(fs.readFileSync(PUB + '/riot/rules/map12.json', 'utf8'));
const pool = champs.champions.filter((c: any) => SPELLS[c.id] && fs.existsSync(PUB + '/riot/rules/champions/' + c.id + '.json')).map((c: any) => {
  const dd = JSON.parse(fs.readFileSync(PUB + '/riot/ddragon/' + ver + '/data/zh_CN/champion/' + c.id + '.json', 'utf8')).data[c.id];
  const r = JSON.parse(fs.readFileSync(PUB + '/riot/rules/champions/' + c.id + '.json', 'utf8'));
  return applyAramChampDef({ id: c.id, key: c.id.toLowerCase(), name: dd.name, dd: { ...dd, spells: dd.spells.map((s: any) => ({ ...s, image: '' })) }, rules: r, spells: SPELLS[c.id] ?? {}, ranged: dd.stats.attackrange > 300, skinRed: c.red });
}).filter((d: any) => d.rules);
// 阵容：测试 / ?bots= 用的 9 个 + 玩家位 Ahri（每局都一样）
const BLUE = ['Ahri', 'Annie', 'Ashe', 'Ezreal', 'Darius'], RED = ['Malphite', 'Garen', 'Yasuo', 'Lux', 'Jinx'];
const byId = (id: string) => { const d = pool.find((d: any) => d.id === id); if (!d) throw new Error('阵容里没有 ' + id); return d; };
const lane = maps.maps.map12.lanes.mid;
// ---- 表现层
const proxyR: any = new Proxy({}, { get: (_t, k) => (k === 'capabilities' ? { isWebGL2: true } : () => undefined) });
const scene = new THREE.Scene();
const vfx = new Vfx(scene); vfx.hold = () => {};
const svfx = new StructureVfx(scene, proxyR);
const ground = (x: number, z: number) => nav.height(x, z);
const tfx = new TurretAttackFx(svfx, () => null, ground, () => {});
const cfx = new ChampFx(svfx, () => null, ground, () => {}, () => 100, () => new Set<string>());
const toThree = (x: number, y: number, z: number) => new THREE.Vector3(-x, y, z);
const defs = [...BLUE, ...RED].map(byId);
{ const texs = new Set<string>(); const walk = (o: any) => { if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if ((k === 'tex' || k === 'trail') && typeof v === 'string') texs.add(v); else walk(v); } }; defs.forEach((d: any) => walk(d.spells)); walk(SHARED_VFX); vfx.preload([...texs]); }
cfx.register(pool); await cfx.ready; await (svfx as any).preload?.(); await new Promise(r => setTimeout(r, 50));
const per: any[] = [];
for (let mi = 0; mi < NM; mi++) {
  cur = mi; const t0 = Date.now();
  const w = new World(nav, rules, m.placements, lane, SEED + mi); w.shop = await loadShop(ver);
  for (let i = 0; i < 5; i++) { const a = w.addChampion(byId(BLUE[i]), 100, i); a.ai.off = (i - 2) * 110; const b = w.addChampion(byId(RED[i]), 200, i); b.ai.off = (i - 2) * 110; }
  w.configureSummoners(null); cfx.hook(w);
  const player = w.champions().find((c: any) => c.team === 100)!;
  const projSprites = new Map<number, { sp: any; trailT: number }>(); const live = new Set<number>(); const dt = 1 / 30; let steps = 0;
  const ev = { vfx: 0, cone: 0, proj: 0, trail: 0 };
  while (!w.winner && w.time < MAXMIN * 60) {
    w.step(dt, thinkChampion); steps++;
    for (const e of w.events as any[]) {
      cfx.onEvent(e);
      if (e.t === 'anim' && e.u.kind === 'turret' && e.clip === 'attack') tfx.onWindup(e.u);
      else if (e.t === 'vfx') { if (!e.s?.tex || cfx.isOld(e.s)) continue; if (e.s === SHARED_VFX.turret.hit && tfx.ownsHitAt(e.x, e.z)) continue; const f = e.follow; ev.vfx++;
        vfx.burst(e.s, toThree(e.x, nav.height(e.x, e.z), e.z), { ground: e.ground, scale: e.scale, follow: f ? () => (f.alive ? toThree(f.x, nav.height(f.x, f.z), f.z) : null) : undefined }); }
      else if (e.t === 'cone') { ev.cone++; vfx.cone(e.s, toThree(e.x, nav.height(e.x, e.z), e.z), e.face, e.angle, e.range); }
      else if (e.t === 'level' && e.u === player && SHARED_VFX.levelUp) vfx.burst(SHARED_VFX.levelUp, toThree(e.u.x, nav.height(e.u.x, e.u.z), e.u.z), { ground: true, follow: () => toThree(player.x, nav.height(player.x, player.z), player.z) });
    }
    live.clear();
    for (const p of w.projectiles as any[]) {
      live.add(p.id); let s = projSprites.get(p.id);
      if (!s) { if (!p.vfx?.tex || (p.owner.kind === 'turret' && p.owner.sub !== 'shrine') || (cfx.managed(p.owner) && cfx.isOld(p.vfx))) continue; const sp = vfx.sprite(p.vfx); if (!sp) continue; ev.proj++; s = { sp, trailT: 0 }; projSprites.set(p.id, s); }
      s.sp.position.set(-p.x, nav.height(p.x, p.z) + p.y, p.z);
      s.trailT -= dt; if (p.vfx?.trail && s.trailT <= 0) { s.trailT = 0.025; ev.trail++; vfx.trail(p.vfx.trail, s.sp.position, (p.vfx.size ?? 100) * 0.7, p.vfx); }
    }
    for (const [id, s] of projSprites) if (!live.has(id)) { vfx.removeSprite(s.sp); projSprites.delete(id); }
    tfx.update(w, 1); cfx.update(w, 1); vfx.update(dt); svfx.update(dt, dt);
    if (process.env.CENSUS_DBG && steps % 150 === 0) console.error('   step ' + steps + ' t=' + w.time.toFixed(1) + ' wall=' + ((Date.now() - t0) / 1000).toFixed(1) + ' units=' + (w.units?.length ?? '?') + ' proj=' + w.projectiles.length + ' sprites=' + projSprites.size);
    if (process.env.CENSUS_STOP && steps >= Number(process.env.CENSUS_STOP)) break; // 节点里的假环境下，战斗开始后粒子系统越积越多、逐步变慢（profile：runtime.ts update/state 占 70%，ref 与 new 同样），整局跑不完；用步数上限做同口径对比
    if (steps % 30 === 0) await new Promise(r => setImmediate(r)); // 让图片 / 网格加载回调跑
    if (steps % 1800 === 0) console.error('  局 ' + (mi + 1) + '：模拟 ' + (w.time / 60).toFixed(0) + ' 分钟，墙钟 ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s，Texture ' + (totals.Texture[mi] ?? 0) + '，Geometry ' + (totals.Geometry[mi] ?? 0) + '，活系统 ' + (svfx as any).systems.length);
  }
  // 回大厅（gameApp backToLobby 顺序）
  projSprites.forEach(s => vfx.removeSprite(s.sp)); projSprites.clear(); vfx.update(1e6); svfx.clear(); tfx.clear(); cfx.clear();
  const vt = vfx.unloadTextures(); const [pt, pm] = svfx.unloadPacks();
  per.push({ match: mi + 1, seed: SEED + mi, minutes: +(w.time / 60).toFixed(2), winner: w.winner ?? null, steps, wallS: (Date.now() - t0) / 1000, Texture: totals.Texture[mi] ?? 0, Geometry: totals.Geometry[mi] ?? 0, events: ev, unload: { vfxTex: vt, packTex: pt, packMesh: pm } });
  console.log(JSON.stringify(per[per.length - 1]));
}
const top = (k: 'Texture' | 'Geometry', n = 12) => [...stacks[k].entries()].sort((a, b) => b[1].n - a[1].n).slice(0, n).map(([key, r]) => ({ key, total: r.n, per: Array.from({ length: NM }, (_, i) => r.per[i] ?? 0) }));
const res = { per, Texture: top('Texture', 15), Geometry: top('Geometry', 15), imgs };
for (const k of ['Texture', 'Geometry'] as const) { console.log('== ' + k + ' 前几名创建栈（每局次数）'); for (const r of res[k]) console.log(r.per.join(' / ').padEnd(16), r.key); }
if (OUT) fs.writeFileSync(OUT, JSON.stringify(res, null, 1));
process.exit(0);
