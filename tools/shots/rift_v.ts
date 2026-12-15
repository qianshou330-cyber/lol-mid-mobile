// T-33 V 项截图（只峡谷），iPhone 16 横屏 852×393 DPR 3。
// 用法：PORT=4269 TAG=after V=v3 [OUT=<目录>] npx tsx tools/shots/rift_v.ts
//  v3：快进 90 s 后用调试入口 W.kill 杀 2 个队友 + 3 个敌人（截图专用，不是游戏代码），再走 3 s → 左上头像区
//  其它 V 项见下方分支
import { mkdirSync, writeFileSync } from 'node:fs';
import { session, sleep } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4269', TAG = process.env.TAG ?? 'after', V = process.env.V ?? 'v3';
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/rift_online/ui_pages'; const D = `${OUT}/shots`; mkdirSync(D, { recursive: true }); mkdirSync(`${OUT}/logs`, { recursive: true });
const Q = process.env.Q ?? '';
const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=Garen&blue=Garen,Ashe,Annie,Ezreal,Malphite&red=Darius,Ahri,Lux,Jinx,Yasuo&seed=1&sum=default&capture${Q}`);
const { e, p, G, step } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 12; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
const settle = async (n = 8) => { for (let i = 0; i < n; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(150); } };
const res: any = { port: PORT, tag: TAG, v: V };
const shot = async (n: string) => { await settle(); await p.screenshot({ timeout: 180000, path: `${D}/${TAG}_map11_${n}.png` }); };
const ff = async (sec: number) => { for (let t = 0; t < sec; t += 30) await G(`G.ff(${Math.min(30, sec - t)})`); };
/** 调试杀人：按英雄编号（def.id）找受害者 / 凶手（截图专用） */
const kill = (vid: string, kid: string) => G(`(() => { const W = G.world; const all = W.champions(100).concat(W.champions(200)); const v = all.find(c => c.def?.id === '${vid}'); const k = all.find(c => c.def?.id === '${kid}'); if (!v || !v.alive) return null; W.kill(v, k ?? null); return [v.name, k?.name]; })()`);
if (V === 'v3') {
  await ff(90);
  res.k = [await kill('Ashe', 'Darius'), await kill('Ezreal', 'Ahri'), await kill('Ahri', 'Garen'), await kill('Jinx', 'Annie'), await kill('Yasuo', 'Malphite')];
  for (let i = 0; i < 90; i++) await G('(G.step(1/30), 0)');
  await shot('v3');
  res.dead = await G(`G.world.champions(100).concat(G.world.champions(200)).filter(c => !c.alive).map(c => [c.team, c.name, Math.ceil(c.respawnAt - G.world.time)])`);
}
if (V === 'v2') { // 一血（我方盖伦杀阿狸）→ 4 s 内再杀金克丝 = 双杀 → 敌方德莱厄斯杀艾希（普通击杀，带赏金）；每条在显示后约 0.6 s 截
  const adv = async (sec: number) => { for (let t = 0; t < sec; t += 0.1) { await G('G.ff(0.1)'); await G('(G.step(0), 0)'); } await settle(4); };
  const ban = () => G(`(() => { const b = G.banner; const c = b.current; return c ? { text: c.text, style: c.style, gold: c.gold, ally: c.ally } : null; })()`);
  await ff(90);
  res.k1 = await kill('Ahri', 'Garen'); await adv(0.6); res.b1 = await ban(); await shot('v2_firstblood');
  await adv(3.2); res.k2 = await kill('Jinx', 'Garen'); await adv(0.8); res.b2 = await ban(); await shot('v2_double');
  await adv(3.2); res.k3 = await kill('Ashe', 'Darius'); await adv(0.8); res.b3 = await ban(); await shot('v2_kill');
}
if (V === 'v4') { // 快进 300 s（打野清过营地 → 有刷新倒计时）；拆蓝方 1 座、红方 2 座外塔（调试入口）；给自己男爵增益（调试入口 giveBuff，截图专用）
  await ff(300); await G(`G.destroy('turret', 100)`); await G(`G.destroy('turret', 200)`); await G(`G.destroy('turret', 200)`);
  await G(`G.world.jungle.giveBuff(G.world, G.player, 'baron', 180)`); await G('G.ff(1)');
  for (let i = 0; i < 40; i++) { await G('(G.step(1/30), 0)'); await sleep(25); }
  await shot('v4');
  res.camps = await G(`G.world.jungle.camps.filter(c => !c.up && c.nextAt != null).map(c => [c.def.id, Math.ceil(c.nextAt - G.world.time)])`);
  res.status = await G(`(() => { const s = document.querySelector('.mh-rst'); const b = document.querySelector('.mh-rbuff'); return { st: s?.textContent, stHtml: s?.innerHTML.slice(0, 200), buff: b?.style.display, buffT: b?.textContent, fps: G.ui && window.__aramPerf ? 1 : 0 }; })()`);
}
if (V === 'v1') { // 信号：命中区检查（两键各 8 个方向 ±21px）→ 贴边真点「撤退」（脚下）→ 真点「危险」→ 3 s 内真点小地图（玩家小地图位置右上 3px）；之后把信号时钟停住再截（截图慢）= 改标过去；镜头锁定状态不变
  await ff(90); await settle(4);
  res.hit = await G(`[...document.querySelectorAll('.rp-btn')].map(g => { const b = g.getBoundingClientRect(); const cx = b.left + b.width / 2, cy = b.top + b.height / 2; const h = []; for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; const e = document.elementFromPoint(cx + 21 * Math.cos(a), cy + 21 * Math.sin(a)); h.push(!!e && (e === g || g.contains(e))); } return { k: g.dataset.ping, size: [Math.round(b.width), Math.round(b.height)], c: [Math.round(cx), Math.round(cy)], hit: h }; })`);
  if (!res.hit.length) { await shot('v1'); } else { // 改前（没有信号键）只截同一场景
  const btn = (k: string) => res.hit.find((h: any) => h.k === k).c as [number, number];
  const rp = (js: string) => G(`(() => { const r = window.__touch.mobile.rp; return ${js}; })()`);
  res.lock0 = await G('window.__touch.h.camLocked()');
  const mp = await G(`(() => { const T = window.__touch, M = T.h.minimap, c = M.content; const [u, v] = M.lolToUi(7400, 7400); const r = document.querySelector('.tc-mm').getBoundingClientRect(); return [r.left + (u - c.x) / c.s * r.width, r.top + (v - c.y) / c.s * r.height]; })()`); // 小地图上河道中点
  const [rx, ry] = btn('retreat'); await S.tap(rx + 19, ry); await settle(2); res.afterRetreat = await rp('r.state'); res.armed = await rp('r.state.armed');
  await S.tap(mp[0], mp[1]); await settle(2); res.afterMinimap = await rp('r.state'); res.lock1 = await G('window.__touch.h.camLocked()');
  const [dx, dy] = btn('danger'); await S.tap(dx, dy - 19); await rp('(r.freeze = performance.now() / 1000, 0)'); await settle(3); res.afterDanger = await rp('r.state');
  res.player = await G('[Math.round(G.player.x), Math.round(G.player.z)]');
  res.dom = await G(`({ toasts: [...document.querySelectorAll('#rp-toasts .rp-t .tx')].map(e => e.textContent), ground: document.querySelectorAll('#rp-ground .rp-g').length, cmdQueue: (G.world.cmdLog?.length ?? null) })`);
  await shot('v1'); }
}
res.errors = e.errors; writeFileSync(`${OUT}/logs/v_${V}_${TAG}.json`, JSON.stringify(res, null, 1)); console.log(JSON.stringify(res).slice(0, 1500));
await e.b.close();
