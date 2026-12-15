// T-33 镜头 B（牵手 15:31 选 B）：峡谷手机端镜头距离量尺 + 团战 / 横幅截图。iPhone 16 横屏 852×393 DPR 3。
// 用法：PORT=4269 TAG=after [DISTS=2000,1900,1800] [Q=&camscale=..] npx tsx tools/shots/rift_camb.ts
//  1) 快进 90 s，把自己放到蓝方中路外塔后方（直接改坐标，截图专用，同 rift_cam.ts）；先按当前默认镜头截 ${TAG}_camb_default.png；
//  2) DISTS 里每个距离（只通过调试入口 G.cam.dist 改，俯角保持当前值）量英雄 / 小兵在屏幕上的高度（CSS px）并截图 ${TAG}_camb_<dist>.png；
//     量法：单位模型 Box3（世界坐标，绑定姿势）；vh = 脚下点到模型顶高度这条竖线投影到屏幕的长度（「站高」），h = 8 个角投影的 y 范围（含纵深，偏大）；同时记血条（barY 处）屏幕位置。
//  3) 回到默认镜头，把双方各 3 名英雄挪到自己周围（截图专用），截团战 ${TAG}_camb_teamfight.png；再用调试 W.kill 触发一次击杀横幅，
//     记录 #ra-ban 的矩形和所有可见英雄 / 小兵血条矩形，判断是否遮挡 → ${TAG}_camb_banner.png。日志 logs/camb_${TAG}.json
import { mkdirSync, writeFileSync } from 'node:fs';
import { session, sleep } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4269', TAG = process.env.TAG ?? 'after', Q = process.env.Q ?? '';
const DISTS = (process.env.DISTS ?? '2000,1900,1800').split(',').filter(Boolean).map(Number);
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/rift_online/ui_pages'; const D = `${OUT}/shots/camb`; mkdirSync(D, { recursive: true }); mkdirSync(`${OUT}/logs`, { recursive: true });
const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=Garen&blue=Garen,Ashe,Annie,Ezreal,Malphite&red=Darius,Ahri,Lux,Jinx,Yasuo&seed=1&sum=default&capture${Q}`);
const { e, p, G } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 12; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
const settle = async (n = 8) => { for (let i = 0; i < n; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(150); } };
const shot = async (n: string) => { await settle(); await p.screenshot({ timeout: 180000, path: `${D}/${TAG}_camb_${n}.png` }); };
for (let t = 0; t < 90; t += 30) await G('G.ff(30)');
const res: any = { port: PORT, tag: TAG };
res.turret = await G(`(() => { const W = G.world; const ts = W.units.filter(u => u.kind === 'turret' && u.team === 100 && u.alive); ts.sort((a, b) => Math.hypot(a.x - 7400, a.z - 7400) - Math.hypot(b.x - 7400, b.z - 7400)); const t = ts[0]; const P = G.player; P.x = t.x - 450; P.z = t.z - 450; return [Math.round(t.x), Math.round(t.z)]; })()`);
for (let i = 0; i < 60; i++) await G('(G.step(1/30), 0)');
// 量尺要英雄和小兵都在画面中部：找最靠近地图中心（中路前线）的蓝方近战小兵，把自己放到它左下方 180（截图专用）
res.nearMelee = await G(`(() => { const W = G.world, P = G.player; const ms = W.units.filter(u => u.kind === 'minion' && u.alive && u.team === 100 && /melee/i.test(u.sub ?? u.name)); ms.sort((a, b) => Math.hypot(a.x - 7400, a.z - 7400) - Math.hypot(b.x - 7400, b.z - 7400)); const m = ms[0]; if (!m) return null; P.x = m.x - 130; P.z = m.z - 130; return [m.name, Math.round(m.x), Math.round(m.z)]; })()`);
for (let i = 0; i < 6; i++) await G('(G.step(1/30), 0)');
// 屏幕投影：按 gameApp.updateCamera 同样的公式复刻相机（FOV 40、俯角 / 距离读 G.cam），画布 CSS 尺寸读 canvas#gl
await G(`(window.__camb = (u) => { const T = G.THREE, c = document.getElementById('gl').getBoundingClientRect(); const cm = new T.PerspectiveCamera(40, c.width / c.height, 20, 1e6);
  const p = G.cam.pitch, d = G.cam.dist, t = G.cam.target; cm.position.set(t.x, t.y + Math.sin(p) * d, t.z - Math.cos(p) * d); cm.lookAt(t); cm.updateMatrixWorld(); cm.updateProjectionMatrix();
  const v = G.viewOf(u); if (!v) return null; const root = v.view.root; root.updateWorldMatrix(true, true); const b = new T.Box3().setFromObject(root); if (b.isEmpty()) return null;
  const pr = (x, y, z) => { const q = new T.Vector3(x, y, z).project(cm); return [c.left + (q.x + 1) / 2 * c.width, c.top + (1 - q.y) / 2 * c.height]; };
  let y0 = 1e9, y1 = -1e9, x0 = 1e9, x1 = -1e9; for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) { const s = pr(x, y, z); y0 = Math.min(y0, s[1]); y1 = Math.max(y1, s[1]); x0 = Math.min(x0, s[0]); x1 = Math.max(x1, s[0]); }
  const rp = root.position; const bar = pr(rp.x, rp.y + (v.barY ?? 0), rp.z); const ft = pr(rp.x, b.min.y, rp.z), hd = pr(rp.x, b.max.y, rp.z);
  return { me: u === G.player, vh: Math.round(ft[1] - hd[1]), h: Math.round(y1 - y0), w: Math.round(x1 - x0), y0: Math.round(y0), y1: Math.round(y1), cx: Math.round((x0 + x1) / 2), bar: bar.map(Math.round), name: u.name, kind: u.kind, sub: u.sub }; }, 0)`);
const measure = () => G(`(() => { const W = G.world, P = G.player; const ms = W.units.filter(u => u.kind === 'minion' && u.alive).map(u => [u, window.__camb(u)]).filter(([u, m]) => m && m.cx > 0 && m.cx < 852 && m.y0 > 0 && m.y1 < 393);
  ms.sort((a, b) => Math.hypot(a[1].cx - 426, a[1].y1 - 196) - Math.hypot(b[1].cx - 426, b[1].y1 - 196));
  const mel = ms.find(([u]) => /melee/i.test(u.name + (u.sub ?? '')));
  return { dist: Math.round(G.cam.dist), pitchDeg: Math.round(G.cam.pitch * 180 / Math.PI * 10) / 10, hero: window.__camb(P), minion: ms[0]?.[1] ?? null, melee: mel?.[1] ?? null, minionsOnScreen: ms.length }; })()`);
res.default = await measure(); await shot('default');
const def = res.default.dist; res.dists = [];
// 剪影高度：同一帧把英雄 / 最近的小兵模型临时隐藏再截一张，两张逐像素相减得到模型像素的包围盒（python 侧算，见 tools/shots/camb_sil.py）
const hide = (who: string, on: boolean) => G(`(() => { const W = G.world; const u = ${who}; const v = u && G.viewOf(u); if (v) v.view.root.children.forEach(c => (c.visible = ${!on})); return !!v; })()`);
const nearMinion = `(() => { const ms = G.world.units.filter(u => u.kind === 'minion' && u.alive).map(u => [u, window.__camb(u)]).filter(([u, m]) => m && m.cx > 0 && m.cx < 852 && m.y0 > 0 && m.y1 < 393); ms.sort((a, b) => Math.hypot(a[1].cx - 426, a[1].y1 - 196) - Math.hypot(b[1].cx - 426, b[1].y1 - 196)); return ms[0]?.[0]; })()`;
for (const d of DISTS) {
  await G(`(G.cam.dist = ${d}, 0)`); await settle(4); const m = await measure(); res.dists.push(m); await shot(String(d));
  await hide('G.player', true); await shot(`${d}_nohero`); await hide('G.player', false);
  await hide(nearMinion, true); await shot(`${d}_nominion`); await hide(nearMinion, false);
}
await G(`(G.cam.dist = ${def}, 0)`);
// 团战：双方各 3 人挪到自己周围（截图专用）
res.tf = await G(`(() => { const W = G.world, P = G.player; const al = W.champions(100).filter(c => c !== P).slice(0, 3), en = W.champions(200).slice(0, 3);
  al.forEach((c, i) => { c.x = P.x - 250 + i * 250; c.z = P.z - 200; }); en.forEach((c, i) => { c.x = P.x - 250 + i * 250; c.z = P.z + 380; }); return [...al, ...en].map(c => c.name); })()`);
for (let i = 0; i < 24; i++) await G('(G.step(1/30), 0)');
await shot('teamfight');
res.tfBars = await G(`G.world.champions(100).concat(G.world.champions(200)).filter(c => c.alive).map(c => window.__camb(c)).filter(Boolean)`);
// 击杀横幅：我方盖伦击杀离自己最远的敌人（截图专用调试 W.kill），0.6 s 后读横幅矩形
res.kill = await G(`(() => { const W = G.world, P = G.player; const en = W.champions(200).filter(c => c.alive).sort((a, b) => Math.hypot(b.x - P.x, b.z - P.z) - Math.hypot(a.x - P.x, a.z - P.z)); const v = en[en.length - 1]; W.kill(v, P); return v.name; })()`);
for (let i = 0; i < 18; i++) await G('(G.step(1/30), 0)');
res.banner = await G(`(() => { const b = document.getElementById('ra-ban'); if (!b || !b.classList.contains('on')) return null; const r = b.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; })()`);
res.bannerBars = await G(`G.world.units.filter(u => (u.kind === 'champion' || u.kind === 'minion') && u.alive).map(u => window.__camb(u)).filter(m => m && m.cx > -50 && m.cx < 900)`);
// 血条矩形（近似，按截图人工对过）：画出来的血条在 barY 投影点上方——英雄 [x−60, y−26, x+65, y−6]（含左侧等级框）、小兵 [x−25, y−14, x+25, y−6]
const barRect = (m: any) => (m.kind === 'champion' ? [m.bar[0] - 60, m.bar[1] - 26, m.bar[0] + 65, m.bar[1] - 6] : [m.bar[0] - 25, m.bar[1] - 14, m.bar[0] + 25, m.bar[1] - 6]);
if (res.banner) res.covered = res.bannerBars.map((m: any) => [m, barRect(m)]).filter(([m, r]: any) => r[2] > res.banner[0] && r[0] < res.banner[2] && r[3] > res.banner[1] && r[1] < res.banner[3]).map(([m, r]: any) => [m.name, m.kind, r]);
res.heroBar = barRect(res.bannerBars.find((m: any) => m.me) ?? { kind: "champion", bar: res.default.hero.bar });
await shot('banner');
// 对照：同一帧把横幅临时放回改前的 top:14.5%（只改这张截图的内联样式，不是游戏代码），看是否盖住自己的血条
if (res.banner) { res.bannerOld = await G(`(() => { const b = document.getElementById('ra-ban'); b.style.top = '14.5%'; const r = b.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; })()`); await shot('banner_oldpos'); await G(`(document.getElementById('ra-ban').style.top = '', 0)`); }
res.errors = e.errors; writeFileSync(`${OUT}/logs/camb_${TAG}.json`, JSON.stringify(res, null, 1)); console.log(JSON.stringify({ default: res.default, dists: res.dists, banner: res.banner, heroBar: res.heroBar, bannerOld: res.bannerOld, covered: res.covered, errors: res.errors?.slice(0, 3) }));
await e.b.close();
