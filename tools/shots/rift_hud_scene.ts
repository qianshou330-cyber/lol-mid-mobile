// 峡谷手机 HUD「对照场景」截图（gap/rift_hud 第 9 轮）：只在截图工具里摆场景，不改游戏代码 / 正常游玩路径。
// 场景按参考图 wr_minimap_ref.png 摆：
//   阵容：自己 Garen（中路）；队友（头像行顺序）Amumu / Morgana / Braum / Lux；敌方 Katarina / Lucian / Soraka / Vayne / Zed
//   （参考图英雄本地没有的用最接近的替代，替代关系见 share 里的 element_diff_r9.md）
//   金币 605；物品格显示红水晶 1028；英雄、小兵按参考图小地图上的位置摆（参考图设备像素 → 内框归一化 → 世界，走游戏同一套分片映射）
// 做法：快进 75 s → G.speed(0) 冻结逻辑（之后 G.step 只渲染、迷雾淡入，不推进模拟）→ 摆位 → W.updateVision() → 渲染若干帧 → 截图。
// 用法：PORT=4295 TAG=scene_before OUT=<目录> npx tsx tools/shots/rift_hud_scene.ts
import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
import { session, sleep } from './rift_flow_lib';

const PORT = process.env.PORT ?? '4295';
const TAG = process.env.TAG ?? 'scene';
const BARON_UP = process.env.BARON_UP === '1'; // 验证用：BARON_UP=1 时让男爵刷出来，核对小地图此时显示男爵图标（默认 0 = 参考时间点男爵未刷新）
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/rift_hud/wildrift';
mkdirSync(`${OUT}/shots`, { recursive: true });
mkdirSync(`${OUT}/logs`, { recursive: true });

// 峡谷阵容按分路排，玩家占中路（下标 2）；头像行 = 其余四人按下标顺序 → Amumu / Morgana / Braum / Lux
const BLUE = ['Amumu', 'Morgana', 'Garen', 'Braum', 'Lux'];
const RED = ['Katarina', 'Lucian', 'Soraka', 'Vayne', 'Zed'];
const url = `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=${BLUE[2]}&blue=${BLUE.join(',')}&red=${RED.join(',')}&seed=1&sum=default&capture&frontpr=3`;

// 参考图（2796×1290，DPR 3.282）上小地图内框：设备像素 x 192..620、y 17..445（428×428）
const IN = { x: 192, y: 17, s: 428 };
const CH: Record<string, [number, number]> = {
  Garen: [225.0, 51.0], Morgana: [387.8, 250.0], Amumu: [416.8, 367.5], Braum: [527.5, 421.5], Lux: [552.9, 433.7],
  Katarina: [250.3, 69.3], Lucian: [401.4, 206.6], Soraka: [559.8, 395.7], Vayne: [574.1, 417.8],
}; // 第 10 轮：按 ringfit.py（/workspace/rift_r10）对环圆心做了 ≤4 设备像素的微调（两次迭代：小地图本体改 131.65 后再对一次）
// 第 10 轮：头像环外的朝向小三角，按参考图量的角度（数学角，y 向上，度）摆英雄朝向；第 11 轮起：画面角度经 wrNormToWorld 换成世界 face（x = sin、z = cos）
const FACE: Record<string, number> = { Garen: 127, Morgana: 125, Amumu: -45, Braum: -150, Lux: -152, Katarina: -135, Lucian: -49, Soraka: 47, Vayne: 45 };
const MINIONS: [number, number][] = [
  [207.5, 260], [207.5, 270], [208, 279.5], [208, 290.5],
  [337, 299], [330, 306.5], [323.5, 313], [316.5, 320],
  [347, 429.5], [358, 429.5], [368, 429.5], [377, 429.5],
];
// 参考图河道上两个青色眼睛 = 我方守卫（推断）
const WARDS: [number, number][] = [[366, 207.5], [547.5, 350]];
const norm = ([x, y]: [number, number]) => [(x - IN.x) / IN.s, (y - IN.y) / IN.s];

// 视野：参考图上亮的地方 = 我方有视野（tools/rift_hud/ref_vision_mask.py 从参考图算出，放 share，不进 git）；没有这个文件就用游戏自己算的视野
const VMASK = process.env.VMASK ?? '/workspace/share/aram3d/gaps/rift_hud/wildrift/ref_vision_mask.json';
const vmask = existsSync(VMASK) ? JSON.parse(readFileSync(VMASK, 'utf8')) as { n: number; rows: string[] } : null;
const S = await session('i16l', url);
for (let i = 0; i < 4000; i++) { const ph = await S.G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 16; i++) { await S.G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
await S.G(`(G.ff(75), 0)`); // 只推进逻辑不渲染（比逐帧 step 快得多）
for (let i = 0; i < 6; i++) await S.G(`(G.step(1 / 30), 0)`);
const CHN = Object.fromEntries(Object.entries(CH).map(([k, v]) => [k, norm(v)]));
const MN = MINIONS.map(norm); const WN = WARDS.map(norm);
const meta = await S.G(`(async () => {
  const name = performance.getEntriesByType('resource').map(e => e.name).find(n => n.includes('riftMinimapWR'));
  const WRm = await import(name || '/src/ui/touch/riftMinimapWR.ts');
  for (let i = 0; i < 100 && !WRm.wrTraceReady(); i++) await new Promise(r => setTimeout(r, 100));
  G.speed(0);
  const W = G.world, P = G.player; const out = { placed: [], hidden: 0, missing: [], champs: W.units.filter(c => c.kind === 'champion').map(c => [c.def?.id, c.name, c.team, c === P]) };
  const put = (u, nv) => { const [x, z] = WRm.wrNormToWorld(nv[0], nv[1]); u.x = u.px = x; u.z = u.pz = z; u.path = []; u.dest = null; u.target = null; return [Math.round(x), Math.round(z)]; };
  const CHN = ${JSON.stringify(CHN)};
  // 守卫：先把一个队友挪到眼位旁边、补一个黄色饰品次数再插眼（placeWard 有距离 / 次数检查），英雄随后再摆到参考位置
  out.wards = ${JSON.stringify(WN)}.map((nv, i) => { const who = W.units.find(c => c.kind === 'champion' && c.team === P.team && c !== P && c.alive) ; if (!who) return false; const [x, z] = WRm.wrNormToWorld(nv[0], nv[1]); who.x = who.px = x + 30; who.z = who.pz = z; try { G.grantTrinket('yellow', who); } catch (e) {} const st = G.trinketState(who); if (st) { st.charges = Math.max(1, st.charges); st.placeCd = 0; } const w = G.placeWard('yellow', x, z, who); return w ? [Math.round(x), Math.round(z)] : { fail: true, st: JSON.stringify(st ?? null).slice(0, 200) }; });
  for (const [n, nv] of Object.entries(CHN)) { const u = W.units.find(c => c.kind === 'champion' && (c.def?.id === n || c.name === n)) ?? (n === ${JSON.stringify(BLUE[2])} ? P : null); if (!u) { out.missing.push(n); continue; } u.alive = true; out.placed.push([n, u.team, put(u, nv)]); const fd = (${JSON.stringify(FACE)})[n]; if (fd !== undefined) { const a = fd * Math.PI / 180, e = 0.01; const p1 = WRm.wrNormToWorld(nv[0], nv[1]), p2 = WRm.wrNormToWorld(nv[0] + e * Math.cos(a), nv[1] - e * Math.sin(a)); u.face = Math.atan2(p2[0] - p1[0], p2[1] - p1[1]); /* 第 11 轮：参考上量的是画面里的角度（x 右、y 上），经小地图反映射（含约 8°~9.5° 的底图旋转）换成世界朝向 */ } }
  // 第 5 个敌人（参考图上看不到）放到红方泉水附近的迷雾里
  const z5 = W.units.find(c => c.kind === 'champion' && (c.def?.id === ${JSON.stringify(RED[4])} || c.name === ${JSON.stringify(RED[4])})); if (z5) put(z5, [0.93, 0.07]);
  const MN = ${JSON.stringify(MN)};
  const mins = W.units.filter(m => m.kind === 'minion' && m.alive);
  const blue = mins.filter(m => m.team === P.team), red = mins.filter(m => m.team !== P.team);
  blue.forEach((m, i) => { if (i < MN.length) put(m, MN[i]); else { m.alive = false; out.hidden++; } });
  red.forEach(m => { m.alive = false; out.hidden++; }); // 参考图上没有可见的红方小兵
  out.blueMinions = Math.min(blue.length, MN.length); out.needMinions = MN.length;
  P.gold = 605;
  // 第 11 轮（德邦定）：参考截图那个时间点男爵还没刷新 → 对照场景把男爵坑设成「未刷新」（up=false、没有存活怪），小地图此时不画男爵图标；游戏里男爵刷出来、存活期间才显示
  out.baron = (W.jungle?.camps ?? []).filter(cp => cp.def.kind === 'baron').map(cp => { if (${BARON_UP}) W.jungle.spawnCamp(W, cp); else { cp.up = false; for (const m of cp.units) m.alive = false; } return [cp.def.id, cp.up, cp.units.filter(m => m.alive).length, cp.nextAt]; });
  // 第 10 轮：队友血量按参考头像行血条量（绿段 / 全长：38/47、45/47、47/47、44/47，按头像行顺序）
  for (const [n, f] of [['Amumu', 0.81], ['Morgana', 0.96], ['Braum', 1], ['Lux', 0.94]]) { const u = W.units.find(c => c.kind === 'champion' && (c.def?.id === n || c.name === n)); if (u) u.hp = u.maxHp * f; }
  W.updateVision();
  // 参考图上看得见的 4 个敌方英雄设为可见（第 5 个在迷雾里）
  for (const n of ${JSON.stringify(RED.slice(0, 4))}) { const u = W.units.find(c => c.kind === 'champion' && c.def?.id === n); if (u) u.visible[P.team] = true; }
  const VM = ${JSON.stringify(vmask)};
  if (VM) { // 按参考图改写我方视野格子（世界 → 内框归一化 → 网格）
    const fog = W.fog[P.team], ng = W.nav.h, cs = ng.cellSize * 2; let on = 0;
    for (let j = 0; j < W.fogH; j++) for (let i = 0; i < W.fogW; i++) {
      const x = ng.min[0] + (i + 0.5) * cs, z = ng.min[2] + (j + 0.5) * cs; const [nu, nv] = WRm.wrWorldToNorm(x, z);
      const gi = Math.floor(nu * VM.n), gj = Math.floor(nv * VM.n); const v = gi >= 0 && gj >= 0 && gi < VM.n && gj < VM.n && VM.rows[gj][gi] === '1';
      fog[j * W.fogW + i] = v ? 255 : 0; if (v) on++;
    }
    out.vmask = { cells: W.fogW * W.fogH, visible: on };
  }
  return out;
})()`);
for (let i = 0; i < 45; i++) { await S.G('(G.step(1 / 30), 0)'); if (i % 5 === 0) await sleep(120); }
// 物品格：参考图是红水晶 1028（推荐一键买的逻辑不改，截图工具里直接把格子换成红水晶）
const qb = await S.G(`(() => {
  const it = G.shopHost?.shop?.().find(i => i.id === '1028');
  const q = document.querySelector('#tc-root .mh-qb'); if (!q || !it) return { ok: false, it: !!it };
  q.querySelector('.mh-ic').style.backgroundImage = 'url("' + it.icon + '")'; const price = G.shopHost.plan?.(it)?.cost ?? it.price;
  q.querySelector('.v').textContent = String(price); q.classList.toggle('no', G.player.gold < price); q.dataset.item = '1028';
  return { ok: true, icon: it.icon, price };
})()`);
for (let i = 0; i < 16; i++) { await S.G('(G.step(1 / 30), G.ui.idle?.())'); await sleep(200); }
const fogHist = await S.G(`(() => { const c = window.__touch?.mobile?.h?.minimap?.fogCanvas; if (!c) return null; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const h = new Array(16).fill(0); for (let i = 3; i < d.length; i += 4) h[d[i] >> 4]++; return h; })()`);
const fullPath = `${OUT}/shots/${TAG}_full.png`;
await S.p.screenshot({ path: fullPath, timeout: 180000 });
const info = { tag: TAG, url, meta, qb, fogHist, time: await S.G('G.world.time'), at: new Date().toISOString() };
writeFileSync(`${OUT}/logs/${TAG}_meta.json`, JSON.stringify(info, null, 2));
console.log(JSON.stringify(info));
await S.e.b.close();
