// integ1：峡谷手机截图（iPhone 16 横屏 852×393 DPR3，同 rift_flow_lib 的 i16l）。
//  A 02:00 小地图：镀层数字（敌方中路外塔打到 50% → 剩 3、上路外塔打到 15% → 剩 1，其余 5）+ 己方阵亡图标 + 厄塔汗未出现无图标
//  B 19:50 小地图：厄塔汗已锁定半区但未刷出 → 无图标；14:00 镀层脱落后塔上 0 块 → 不写数字
//  C 20:05 小地图：厄塔汗刷出且存活 → 有营地图标；虚空河蟹
//  L 英雄头顶等级圈（A 时刻整屏 + 头顶局部裁图）
// 用法：PORT=4298 OUT=/workspace/share/aram3d/gaps/integ1/shots npx tsx tools/shots/integ1_rift_shots.ts
import { writeFileSync, mkdirSync } from 'node:fs';
import { session, sleep } from './rift_flow_lib';
import cfg from '../../config/champions.json';
const PORT = process.env.PORT ?? '4298'; const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/integ1/shots'; mkdirSync(OUT, { recursive: true });
const CH = (cfg.champions as { id: string }[]).map(c => c.id);
const url = `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=${CH[0]}&blue=${CH.slice(0, 5).join(',')}&red=${CH.slice(5, 10).join(',')}&seed=1&sum=default&capture&frontpr=3`;
const S = await session('i16l', url);
for (let i = 0; i < 4000; i++) { const ph = await S.G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
const idle = async (n = 12) => { for (let i = 0; i < n; i++) { await S.G('(G.step(1/30), G.ui.idle?.())'); await sleep(200); } };
await idle(16);
const META = `(() => { const G = window.__game; const W = G.world; const P = G.player; const mm = document.querySelector('#tc-root .mh-mm'); const r = mm ? mm.getBoundingClientRect() : null;
  const tw = W.units.filter(u => u.kind === 'turret' && u.alive && ['outer','inner','inhibitor'].includes(u.sub)).map(u => ({ team: u.team, sub: u.sub, lane: u.lane ?? null, plates: u.ai?.plates ?? null, hp: Math.round(u.hp / u.maxHp * 100) }));
  const A = W.atakhan; const ac = (W.jungle?.camps ?? []).filter(c => c.def.kind === 'atakhan').map(c => ({ up: c.up, alive: c.units.some(m => m.alive) }));
  const crabs = (W.jungle?.camps ?? []).filter(c => c.def.kind === 'crab').flatMap(c => c.units.map(u => ({ alive: u.alive, voidborn: !!u.ai?.voidborn })));
  const dead = W.units.filter(u => u.kind === 'champion' && !u.alive && u.team === P.team).map(u => ({ id: u.def?.id, x: Math.round(u.x), z: Math.round(u.z) }));
  return { time: +W.time.toFixed(2), mm: r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null, turrets: tw, atakhan: A ? { side: A.side, form: A.form, unit: !!A.unit, alive: !!A.unit?.alive, camps: ac } : null, crabs, deadAllies: dead, player: { id: P.def?.id, level: P.level, xp: P.xp } }; })()`;
const shot = async (tag: string) => { const m = await S.G(META); await S.p.screenshot({ path: `${OUT}/${tag}_full.png`, timeout: 180000 });
  if (m.mm) await S.p.screenshot({ path: `${OUT}/${tag}_minimap.png`, clip: { x: Math.max(0, m.mm.x - 4), y: Math.max(0, m.mm.y - 4), width: m.mm.w + 8, height: m.mm.h + 8 }, timeout: 180000 });
  writeFileSync(`${OUT}/${tag}_meta.json`, JSON.stringify(m, null, 1)); console.log(tag, JSON.stringify({ time: m.time, atakhan: m.atakhan, dead: m.deadAllies, plates: m.turrets.filter((t: any) => t.team !== 100).map((t: any) => `${t.sub}:${t.plates}`).join(' ') })); return m; };
// A：02:00
await S.G('(G.ff(120), 0)');
await S.G(`(() => { const W = window.__game.world; const P = window.__game.player;
  const en = W.units.filter(u => u.kind === 'turret' && u.alive && u.team !== P.team && u.sub === 'outer');
  const pick = (re) => en.find(u => re.test(u.name ?? '') || re.test(u.lane ?? '')) ;
  const [a, b] = [en.sort((x, y) => x.x - y.x)[0], en.sort((x, y) => x.z - y.z)[0]]; // 推断：随便挑两座敌方外塔
  const dmg = (t, f) => { const d = t.hp - t.maxHp * f; if (d > 0) W.damage(P, t, d, 'true'); };
  dmg(a, 0.5); if (b !== a) dmg(b, 0.15);
  const ally = W.units.find(u => u.kind === 'champion' && u.team === P.team && u !== P && u.alive); if (ally) W.kill(ally, null); return 0; })()`);
await idle(10);
await S.G(`(() => { const G = window.__game; const P = G.player; G.lookAt?.(P.x, P.z); return 0; })()`); await idle(6);
const A = await shot('A_0200');
// 等级圈：玩家头顶局部
const hp = await S.G(`(() => { const G = window.__game; const P = G.player; const s = G.worldToScreen(P.x, P.z, 330); return s; })()`);
if (hp) await S.p.screenshot({ path: `${OUT}/L_levelring_crop.png`, clip: { x: Math.max(0, hp.x - 110), y: Math.max(0, hp.y - 60), width: 220, height: 120 }, timeout: 180000 });
console.log('levelring anchor', JSON.stringify(hp), 'level', A.player.level);
// B：19:50
await S.G('(G.ff(1190 - G.world.time), 0)'); await idle(10);
await S.G(`(() => { const W = window.__game.world; const P = window.__game.player; const ally = W.units.find(u => u.kind === 'champion' && u.team === P.team && u !== P && u.alive); if (ally) W.kill(ally, null); return 0; })()`); await idle(6);
await shot('B_1950');
// C：20:05
await S.G('(G.ff(1205 - G.world.time), 0)'); await idle(10);
await shot('C_2005');
await S.e.b.close();
