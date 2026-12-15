// gameplay2 B8 补充：手机补刀键 / 普攻键自动选目标会不会选中峡谷植物 —— 改前 / 改后实测（iPhone 16 横屏 852×393，CDP 真触摸）。
// 用法：PORT=4296|4297 TAG=before|after [OUT=<目录>] npx tsx tools/shots/gap_gameplay2_autotarget.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { session, sleep } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4297', TAG = process.env.TAG ?? 'after';
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/gameplay2/B8_plants/autotarget'; mkdirSync(OUT, { recursive: true });
const url = `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=Garen&blue=Garen,LeeSin,Ahri,Jinx,Braum&red=Darius,XinZhao,Lux,Caitlyn,Soraka&seed=1&sum=default&capture`;
const S = await session('i16l', url); const { p, G, e } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 12; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
const run = async (n: number) => { for (let i = 0; i < n; i++) await G('(G.step(1/30), 0)'); };
const info: Record<string, unknown> = { port: PORT, tag: TAG };
const btn = async (sel: string) => G(`(() => { const b = document.querySelector('${sel}'); if (!b) return null; const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`) as Promise<[number, number] | null>;
const touch = async (type: 'touchStart' | 'touchEnd', x = 0, y = 0) => { await e.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] } as any); };
const press = async (sel: string) => { const c = await btn(sel); if (!c) throw new Error('no ' + sel); await touch('touchStart', c[0], c[1]); await sleep(60); await touch('touchEnd'); await sleep(60); };
const tlog = async () => G('(window.__touch ? window.__touch.log.slice(-6) : null)');
const STATE = `(() => { const W = G.world, P = G.player; const d = u => Math.round(Math.hypot(u.x - P.x, u.z - P.z)); return { target: P.target ? P.target.kind + ':' + (P.target.ai?.plant ? 'plant_' + P.target.ai.plant : P.target.sub || P.target.name) : null, selected: window.__touch?.extras?.selected ? (window.__touch.extras.selected.ai?.plant ? 'plant' : window.__touch.extras.selected.kind) : null, plant: window.__PL ? { alive: window.__PL.alive, hp: window.__PL.hp, d: d(window.__PL) } : null, near: W.units.filter(u => u.alive && u.team !== P.team && (u.kind === 'minion' || u.kind === 'monster') && d(u) < 600).map(u => (u.ai?.plant ? 'plant_' + u.ai.plant : u.kind + ':' + u.sub) + '@' + d(u) + ' hp' + Math.round(u.hp) + (W.isVisibleTo(u, P.team) ? '' : ' 不可见')).slice(0, 8) }; })()`;
// 布景：7:00 以后植物已长成；把玩家放到离玩家基地最近的一个已长成植物旁，再把附近一个中立 / 敌方小兵或野怪放到植物旁边
info.setup = await G(`(() => { const W = G.world, P = G.player; if (W.time < 480) G.ff(480 - W.time + 1); for (let i = 0; i < 5; i++) W.step ? 0 : 0;
  const pl = W.plants ? W.plants.plants.filter(u => u.alive && !u.invuln).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0] : null; window.__PL = pl;
  if (!pl) return { noPlant: true, time: W.time };
  const put = (u, x, z) => { u.x = u.px = x; u.z = u.pz = z; u.path = []; u.dest = null; u.target = null; u.windup = null; };
  // 找一个别的小兵 / 野怪（非植物、活着），搬到植物旁边
  const mob = W.units.filter(u => u.alive && !u.ai?.plant && u.team !== P.team && (u.kind === 'minion' || (u.kind === 'monster' && u.moveSpeed > 0))).sort((a, b) => Math.hypot(a.x - pl.x, a.z - pl.z) - Math.hypot(b.x - pl.x, b.z - pl.z))[0];
  window.__MOB = mob; P.invuln = true;
  // 以植物为中心找一个可走、不在草丛的方向：玩家和另一个单位分开放，且都看得见
  const dirs = []; for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; dirs.push([Math.cos(a), Math.sin(a)]); }
  const ok = (x, z) => W.nav.walkable(x, z) && W.brushAt(x, z) < 0;
  let pd = dirs.find(([x, z]) => ok(pl.x + x * 110, pl.z + z * 110)) ?? [1, 0]; put(P, pl.x + pd[0] * 110, pl.z + pd[1] * 110);
  let md = dirs.find(([x, z]) => ok(pl.x + x * 130, pl.z + z * 130) && (x * pd[0] + z * pd[1]) < 0.3) ?? [0, 1]; if (mob) put(mob, pl.x + md[0] * 130, pl.z + md[1] * 130);
  G.cam.locked = true; G.lookAt(pl.x, pl.z); return { time: +W.time.toFixed(1), plant: pl.ai.plant, mob: mob ? mob.kind + ':' + mob.sub : null }; })()`);
await run(3);
info.layout = await G(`(() => { const P = G.player, pl = window.__PL; const s = G.worldToScreen(pl.x, pl.z, 60); return { plantScreen: s, btns: { atk: !!document.querySelector('.tc-atk'), cs: !!document.querySelector('.tc-cs') } }; })()`);
const shot = async (k: string) => { for (let i = 0; i < 4; i++) { await G('(G.step(0), 0)'); await sleep(250); } await p.screenshot({ timeout: 180000, path: `${OUT}/autotarget_${TAG}_${k}.png` }); };
info.before = await G(STATE); await shot('setup');
// 1) 补刀键
await press('.tc-cs'); await run(1); info.lastHit = await G(STATE); info.lastHitLog = await tlog(); await shot('lasthit');
await G(`(() => { const P = G.player; P.target = null; P.windup = null; return 0; })()`); await run(2);
// 2) 普攻键
await press('.tc-atk'); await run(1); info.attack = await G(STATE); info.attackLog = await tlog(); await shot('attack');
await G(`(() => { const P = G.player; P.target = null; P.windup = null; return 0; })()`); await run(2);
// 3) 手点植物 → 普攻键
const ps = await G(`(() => { const s = G.worldToScreen(window.__PL.x, window.__PL.z, 60); return [s.x ?? s[0], s.y ?? s[1]]; })()`) as [number, number];
info.tapAt = ps;
await p.touchscreen.tap(ps[0], ps[1]); await sleep(150); await run(2);
info.tapped = await G(STATE); info.tapLog = await tlog(); await shot('tap');
await press('.tc-atk');
const killLog: unknown[] = []; for (let k = 0; k < 8; k++) { await run(15); killLog.push(await G(`(() => { const P = G.player, pl = window.__PL; return { f: ${(k + 1) * 15}, alive: pl.alive, target: P.target ? (P.target.ai?.plant ? 'plant' : P.target.sub) : null, d: Math.round(Math.hypot(pl.x - P.x, pl.z - P.z)) }; })()`)); }
info.tapAttackTrace = killLog; info.tapAttack = await G(STATE); info.tapAttackLog = await tlog(); await shot('tap_attack');
// 4) 绕开点选：直接把 extras.selected 设成植物（模拟「已手点选中」）→ 普攻键应打植物
await G(`(() => { const P = G.player; P.target = null; P.windup = null; if (window.__touch?.extras) window.__touch.extras.selected = window.__PL; return 0; })()`); await run(2);
info.forcedSel = await G(STATE);
await press('.tc-atk'); await run(30); info.forcedSelAttack = await G(STATE); info.forcedSelLog = await tlog(); await shot('forcedsel_attack');
writeFileSync(`${OUT}/autotarget_${TAG}_info.json`, JSON.stringify(info, null, 1));
console.log(JSON.stringify(info).slice(0, 4000));
await S.e.ctx.browser()?.close().catch(() => {}); process.exit(0);
