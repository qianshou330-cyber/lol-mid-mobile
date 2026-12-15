import * as THREE from 'three';
import { loadIndex } from '../assets/loader';
import type { LogicalClip, MapPlacement } from '../assets/model';
import { loadChampion, ddragonVersion } from '../data/ddragon';
import { NavGrid } from '../game/nav';
import { MapView, MAP_LIGHT, NAV_OVERLAY } from '../render/mapView';
import { UnitView } from '../render/unitView';
import { Animator } from '../render/animator';
import { hasS3TC } from '../render/textures';
import { addUnitLights } from '../render/lighting';
import { createBillboard } from '../render/billboard';
import { mapConfig } from '../game/mapConfig';
import { lineup } from '../data/roster';
import { UiLayer, Panel, Label, Button, Icon, FONT_TITLE, GOLD, TEXT_DIM, TEXT, BLUE, RED } from '../ui/ui';

/**
 * 地图浏览模式（app 层）：按地图 ID 参数化（?map=map12 默认；配置见 config/maps.json）。原版地图 + 原版布局的建筑 + 5v5 英雄与小兵静态展示 + 导航格叠加。
 * 阵容按需加载：?blue=Annie,Ashe,...&red=...（名单见 config/champions.json）。
 * 坐标：地图和单位都用 LoL 坐标；world 组 X 取反（左手系 → 右手系）。单位直接挂场景：位置 (-x, y, z)、朝向 -yaw。
 */
THREE.ColorManagement.enabled = false;
const params = new URLSearchParams(location.search);
const CAPTURE = params.has('capture');
const CFG = mapConfig(params.get('map') ?? 'map12');
const LINEUP = lineup(params);

const canvas = document.getElementById('gl') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: CAPTURE, logarithmicDepthBuffer: false });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b1520);
const camera = new THREE.PerspectiveCamera(40, 1, 30, 80000);
const world = new THREE.Group(); world.scale.set(-1, 1, 1); scene.add(world);

const LIGHTS = addUnitLights(scene);

// ---------------- 相机（标准俯视角） ----------------
const cam = { target: new THREE.Vector3(), dist: 2400, pitch: THREE.MathUtils.degToRad(56), yaw: 0 };
const toThree = (x: number, y: number, z: number) => new THREE.Vector3(-x, y, z);
function updateCamera() {
  const p = cam.pitch, d = cam.dist;
  camera.position.set(cam.target.x + Math.sin(cam.yaw) * Math.cos(p) * d, cam.target.y + Math.sin(p) * d, cam.target.z - Math.cos(cam.yaw) * Math.cos(p) * d);
  camera.up.set(0, 1, 0); if (p > 1.55) camera.up.set(Math.sin(cam.yaw), 0, -Math.cos(cam.yaw)).negate();
  camera.lookAt(cam.target);
  camera.near = Math.max(20, d / 40); camera.far = d * 30 + 60000; camera.updateProjectionMatrix();
}
function lookAt(lolX: number, lolZ: number, dist = 2400, pitchDeg = 56, yawDeg = 0) {
  cam.target.copy(toThree(lolX, nav ? nav.height(lolX, lolZ) : -180, lolZ)); cam.dist = dist; cam.pitch = THREE.MathUtils.degToRad(pitchDeg); cam.yaw = THREE.MathUtils.degToRad(yawDeg); updateCamera();
}

// ---------------- 状态 ----------------
let map: MapView; let nav: NavGrid;
const units: { view: UnitView; anim?: Animator; label: string; team: number; kind: string; place?: MapPlacement }[] = [];
const missing: string[] = [];
const state = { overlay: false, showUnits: true, view: 'overview', loading: true, fps: 0 };
const demo: { anim: Animator | null; path: [number, number][]; speed: number; pos: [number, number]; champ: string } = { anim: null, path: [], speed: 0, pos: [0, 0], champ: '' };

// ---------------- UI ----------------
const ui = new UiLayer(canvas);
let subtitle: Label, infoBody: Label, statLabel: Label, statusLabel: Label, minimap: Icon, mmFrame: Panel, mmDot: Panel;
const viewBtns: Record<string, Button> = {}; let overlayBtn: Button, unitBtn: Button;
const VIEWS: Record<string, { label: string; key: string; go: () => void }> = Object.fromEntries(Object.entries(CFG.views).map(([k, v], i) => [k, {
  label: v.label, key: `F${i + 1}`, go: () => (v.cam === 'brush' ? lookAt(BRUSH.x, BRUSH.z, 2000, 56) : lookAt(...v.cam)),
}]));
const MM = { x: 0, y: 0, s: 260 };
const BRUSH = { x: CFG.center[0], z: CFG.center[1] };
function buildUi(w: number, h: number) {
  new Panel(ui, { x: 0, y: 0, w, h: 52 }, { radius: 0, top: 0x0a1428, bottom: 0x010a13, border: 0x463714, borderW: 1, alpha: 0.95 });
  new Label(ui, 22, 10, CFG.titleEn, { font: FONT_TITLE, size: 22, color: GOLD });
  new Label(ui, 262, 15, `${CFG.mode} · 地图浏览`, { size: 17, color: TEXT });
  subtitle = new Label(ui, w - 20, 17, '', { size: 13, color: TEXT_DIM, anchorX: 'right' });
  const lp = { x: 16, y: 66, w: 236 };
  const NV = Object.keys(VIEWS).length; // 视角按钮数（嚎哭深渊 5 个、峡谷更多）
  new Panel(ui, { ...lp, h: 100 + NV * 46 + 170 - 66 });
  new Label(ui, 30, 78, '视角', { size: 13, color: TEXT_DIM });
  Object.entries(VIEWS).forEach(([k, v], i) => { viewBtns[k] = new Button(ui, { x: 28, y: 100 + i * 46, w: 212, h: 38 }, v.label, () => setView(k), { size: 15, keyHint: v.key }); });
  new Label(ui, 30, 100 + NV * 46 + 8, '调试', { size: 13, color: TEXT_DIM });
  overlayBtn = new Button(ui, { x: 28, y: 100 + NV * 46 + 30, w: 212, h: 38 }, '可走区域叠加', () => setOverlay(!state.overlay), { size: 15, keyHint: 'N' });
  unitBtn = new Button(ui, { x: 28, y: 100 + NV * 46 + 76, w: 212, h: 38 }, '显示单位', () => setUnits(!state.showUnits), { size: 15, keyHint: 'U' });
  new Button(ui, { x: 28, y: 100 + NV * 46 + 122, w: 212, h: 38 }, '← 英雄查看器（M0）', () => { location.href = '/'; }, { size: 14 });
  const rx = w - 16 - 300;
  new Panel(ui, { x: rx, y: 66, w: 300, h: 380 });
  new Label(ui, rx + 18, 80, `${CFG.title} · ${CFG.id.replace('map', 'Map')}`, { size: 20, color: GOLD });
  infoBody = new Label(ui, rx + 18, 114, '', { size: 13, color: TEXT_DIM, maxWidth: 266, lineHeight: 1.5 });
  statLabel = new Label(ui, rx + 18, 330, '', { size: 13, color: TEXT, maxWidth: 266, lineHeight: 1.5, font: undefined });
  // 小地图（离线渲染一次的俯视图）
  MM.x = w - 16 - MM.s; MM.y = h - 16 - MM.s;
  new Panel(ui, { x: MM.x - 6, y: MM.y - 6, w: MM.s + 12, h: MM.s + 12 }, { radius: 4, alpha: 0.95 });
  minimap = new Icon(ui, { x: MM.x, y: MM.y, w: MM.s, h: MM.s }, null, 3);
  mmFrame = new Panel(ui, { x: MM.x, y: MM.y, w: 10, h: 10 }, { radius: 1, top: 0xffffff, bottom: 0xffffff, border: 0xffffff, borderW: 1.5, alpha: 0.22, z: 6 });
  mmDot = new Panel(ui, { x: MM.x, y: MM.y, w: 8, h: 8 }, { radius: 4, top: BLUE, bottom: BLUE, border: 0xffffff, borderW: 1, alpha: 1, z: 7 });
  statusLabel = new Label(ui, 22, h - 30, '', { size: 12, color: TEXT_DIM });
}
function refreshButtons() {
  Object.entries(viewBtns).forEach(([k, b]) => b.setActive(state.view === k));
  overlayBtn.setActive(state.overlay); unitBtn.setActive(state.showUnits);
}
function setView(k: string) { state.view = k; VIEWS[k].go(); refreshButtons(); }
function setOverlay(on: boolean) { state.overlay = on; NAV_OVERLAY.navOverlay.value = on ? 0.6 : 0; refreshButtons(); }
function setUnits(on: boolean) { state.showUnits = on; units.forEach(u => (u.view.root.visible = on)); refreshButtons(); }

// ---------------- 场景 ----------------
async function addUnit(id: string, x: number, z: number, yaw: number, label: string, team: number, kind: string, y?: number, place?: MapPlacement) {
  try {
    const v = await UnitView.create(renderer, id);
    v.root.position.copy(toThree(x, y ?? nav.height(x, z), z)); v.root.rotation.y = -yaw;
    v.mesh.material && (v.mesh.material as THREE.Material[]).forEach(m => { (m as any).fog = false; });
    scene.add(v.root);
    const u = { view: v, label, team, kind, place } as (typeof units)[number];
    v.play('idle', { loop: true, time: Math.random() * 2 });
    units.push(u); return u;
  } catch (e) { missing.push(`${label}（${id}）`); console.warn('unit missing', id, e); return null; }
}
const facing = (dx: number, dz: number) => Math.atan2(dx, dz);
const MINIONS = ['melee', 'melee', 'melee', 'ranged', 'ranged', 'ranged', 'siege'];

async function buildScene() {
  map = await MapView.create(renderer, CFG.id); world.add(map.root);
  const billboard = await createBillboard(renderer, { mapId: CFG.id });
  if (billboard) world.add(billboard);
  const nm = map.data.manifest; nav = new NavGrid(nm.navgrid, map.data.navFlags, map.data.navHeights);
  // 草丛视角：取离地图中心最近的一簇草丛（导航格草丛标志）的中心
  { const W = nm.navgrid.width; const seen = new Uint8Array(map.data.navFlags.length); let best = 1e18;
    for (let i = 0; i < seen.length; i++) { if (seen[i] || !(map.data.navFlags[i] & 1)) continue; const q = [i]; seen[i] = 1; let sx = 0, sz = 0, c = 0;
      while (q.length) { const j = q.pop()!; const [x, z] = nav.center(j); sx += x; sz += z; c++; for (const k of [j - 1, j + 1, j - W, j + W]) if (k >= 0 && k < seen.length && !seen[k] && (map.data.navFlags[k] & 1)) { seen[k] = 1; q.push(k); } }
      const cx = sx / c, cz = sz / c; const dd = Math.hypot(cx - CFG.center[0], cz - CFG.center[1]); if (c > 20 && dd < best) { best = dd; BRUSH.x = cx; BRUSH.z = cz; } } }
  const index = new Set((await loadIndex()).map(e => e.id));
  // 1) 原版布局：塔 / 水晶枢纽 / 基地水晶 / 泉水塔 / NPC / 传送门（materials.bin 摆放，位置和朝向原样）
  const jobs: Promise<unknown>[] = [];
  const showExtra = (params.get('show') ?? '').split(',').map(x => x.trim()).filter(Boolean);
  for (const p of nm.placements) {
    if (p.kind !== 'unit' || !p.unit) continue;
    if (CFG.skipUnits.some(s => p.unit!.startsWith(s)) && !showExtra.some(s => p.unit!.startsWith(s))) continue; // 血包是粒子特效（M2 简化版）
    if (!index.has(p.unit)) { missing.push(`${p.name}（${p.unit}）`); continue; }
    const kind = /turret|inhibitor|nexus/.test(p.unit) ? 'structure' : 'prop';
    jobs.push(addUnit(p.unit, p.position[0], p.position[2], p.yaw, p.name, p.team ?? 100, kind, p.position[1], p));
  }
  // 2) 5v5 静态展示：桥中段，蓝方默认皮肤 / 红方换肤，面对面；两侧各一波小兵
  const [A, B] = CFG.lanes[CFG.showcaseLane]; const L = Math.hypot(B[0] - A[0], B[1] - A[1]); const d = [(B[0] - A[0]) / L, (B[1] - A[1]) / L], n = [-d[1], d[0]];
  const at = (t: number, off: number) => [A[0] + d[0] * L * t + n[0] * off, A[1] + d[1] * L * t + n[1] * off];
  // 阵容按需加载：只拉本局用到的英雄（Data Dragon 数据 + 单位资产）
  const champData = new Map<string, Awaited<ReturnType<typeof loadChampion>>>();
  await Promise.all([...new Set([...LINEUP.blue, ...LINEUP.red].map(c => c.id))].map(async id => { try { champData.set(id, await loadChampion(id)); } catch { missing.push(`Data Dragon：${id}`); } }));
  const side = (list: typeof LINEUP.blue, team: 100 | 200) => list.forEach((c, i) => {
    const dd = champData.get(c.id); if (!dd) return; const off = (i - (list.length - 1) / 2) * 170;
    const [x, z] = at(team === 100 ? 0.455 : 0.545, off); const f = team === 100 ? facing(d[0], d[1]) : facing(-d[0], -d[1]);
    jobs.push(addUnit(`${c.key}_skin${team === 100 ? 0 : c.red}`, x, z, f, `${team === 100 ? '蓝' : '红'} ${dd.title}`, team, 'champion').then(u => { if (u) u.anim = new Animator(u.view, dd.stats.movespeed); }));
  });
  if (CFG.showcase !== false) { side(LINEUP.blue, 100); side(LINEUP.red, 200); } // M5.1 峡谷：只看静态地图
  if (CFG.showcase !== false) MINIONS.forEach((m, i) => {
    const row = i < 3 ? 0 : i < 6 ? 1 : 2; const col = i < 6 ? (i % 3) - 1 : 0; const off = col * 110;
    const [bx, bz] = at(0.40 - row * 0.012, off), [rx, rz] = at(0.60 + row * 0.012, off);
    jobs.push(addUnit(`${CFG.minionPrefix}orderminion${m}_skin0`, bx, bz, facing(d[0], d[1]), '蓝方小兵', 100, 'minion'));
    jobs.push(addUnit(`${CFG.minionPrefix}chaosminion${m}_skin0`, rx, rz, facing(-d[0], -d[1]), '红方小兵', 200, 'minion'));
  });
  await Promise.all(jobs);
  // 3) 演示英雄：沿导航格寻路走动，验证 跑步↔待机 交叉淡入淡出 与 跑步倍率=移速/参考移速
  // 演示英雄：?demo=<英雄ID>，缺省取伊泽瑞尔（不在阵容里就取蓝方第一个）
  const want = (params.get('demo') ?? 'Ezreal').toLowerCase(); const dc = LINEUP.blue.find(c => c.key === want) ?? LINEUP.blue[0];
  const ez = dc && units.find(u => u.view.manifest.id === `${dc.key}_skin0`); const ezd = dc && champData.get(dc.id);
  if (ez?.anim && ezd) { demo.anim = ez.anim; demo.pos = [-ez.view.root.position.x, ez.view.root.position.z]; demo.speed = ezd.stats.movespeed + 25 /* 示意：带一双鞋（+25），跑步动作按 移速/基础移速 加快 */; demo.champ = ezd.title; }
  renderMinimap();
}

/** 小地图：正交相机俯视渲染一次到纹理（导航格范围） */
function renderMinimap() {
  const ng = map.data.manifest.navgrid; const rt = new THREE.WebGLRenderTarget(1024, 1024);
  const x0 = ng.min[0], x1 = ng.min[0] + ng.width * ng.cellSize, z0 = ng.min[2], z1 = ng.min[2] + ng.height * ng.cellSize;
  const S = Math.max(x1 - x0, z1 - z0); const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2; MM_W.cx = cx; MM_W.cz = cz; MM_W.S = S;
  const oc = new THREE.OrthographicCamera(-S / 2, S / 2, S / 2, -S / 2, 10, 20000);
  oc.position.set(-cx, 6000, cz); oc.up.set(0, 0, 1); oc.lookAt(-cx, 0, cz);
  const vis = units.map(u => u.view.root.visible); units.forEach(u => (u.view.root.visible = false));
  const bb = world.getObjectByName('billboard'); const bbVis = bb?.visible; if (bb) bb.visible = false; // 装饰牌不进小地图
  renderer.setRenderTarget(rt); renderer.render(scene, oc); renderer.setRenderTarget(null);
  if (bb && bbVis !== undefined) bb.visible = bbVis;
  units.forEach((u, i) => (u.view.root.visible = vis[i]));
  rt.texture.colorSpace = THREE.NoColorSpace; minimap.mat.map = rt.texture; minimap.mat.needsUpdate = true;
}
const MM_W = { cx: 0, cz: 0, S: 1 };
function lolToMinimap(x: number, z: number) { return [MM.x + ((x - MM_W.cx) / MM_W.S + 0.5) * MM.s, MM.y + (0.5 - (z - MM_W.cz) / MM_W.S) * MM.s]; }

// ---------------- 交互 ----------------
let drag: { x: number; y: number; t: THREE.Vector3 } | null = null;
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('pointerdown', e => {
  if (e.button === 2) { rightClick(e); return; }
  drag = { x: e.clientX, y: e.clientY, t: cam.target.clone() };
});
window.addEventListener('pointerup', () => (drag = null));
canvas.addEventListener('pointermove', e => {
  if (!drag) return; const k = cam.dist / canvas.clientHeight * 1.1;
  cam.target.set(drag.t.x + (e.clientX - drag.x) * k * Math.cos(cam.yaw), drag.t.y, drag.t.z + (e.clientY - drag.y) * k);
  updateCamera();
});
canvas.addEventListener('wheel', e => { cam.dist = THREE.MathUtils.clamp(cam.dist * Math.pow(1.0015, e.deltaY), 600, 20000); updateCamera(); }, { passive: true });
function groundPick(px: number, py: number) {
  const r = canvas.getBoundingClientRect(); const ndc = new THREE.Vector2(((px - r.left) / r.width) * 2 - 1, -((py - r.top) / r.height) * 2 + 1);
  const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, camera);
  // 先和 y=-185 平面求交，再用导航格高度迭代修正
  let y = -185; let hit = new THREE.Vector3();
  for (let i = 0; i < 3; i++) { const t = (y - ray.ray.origin.y) / ray.ray.direction.y; hit = ray.ray.at(t, new THREE.Vector3()); y = nav.height(-hit.x, hit.z); }
  return [-hit.x, hit.z] as [number, number];
}
function rightClick(e: PointerEvent) { const [x, z] = groundPick(e.clientX, e.clientY); moveDemo(x, z); }
function moveDemo(x: number, z: number) {
  if (!demo.anim) return false; const p = nav.findPath(demo.pos[0], demo.pos[1], x, z); if (!p) return false; demo.path = p.slice(1); return true;
}
function updateDemo(dt: number) {
  const a = demo.anim; if (!a) return;
  if (!demo.path.length) { a.setMove(0); return; }
  const [tx, tz] = demo.path[0]; const dx = tx - demo.pos[0], dz = tz - demo.pos[1]; const dist = Math.hypot(dx, dz); const step = demo.speed * dt;
  if (dist <= step) { demo.pos = [tx, tz]; demo.path.shift(); } else { demo.pos = [demo.pos[0] + dx / dist * step, demo.pos[1] + dz / dist * step]; }
  const r = a.view.root; r.position.copy(toThree(demo.pos[0], nav.height(demo.pos[0], demo.pos[1]), demo.pos[1]));
  if (dist > 1) { const target = -facing(dx, dz); let dy = target - r.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); r.rotation.y += dy * Math.min(1, dt * 12); }
  a.setMove(demo.path.length ? demo.speed : 0);
}

window.addEventListener('keydown', e => {
  const k = e.key;
  const vk = Object.entries(VIEWS).find(([, v]) => v.key === k); if (vk) { e.preventDefault(); setView(vk[0]); return; }
  if (k === 'n' || k === 'N') setOverlay(!state.overlay); else if (k === 'u' || k === 'U') setUnits(!state.showUnits);
  else if (['q', 'w', 'e', 'r'].includes(k.toLowerCase()) && demo.anim) demo.anim.cast(k.toUpperCase() as LogicalClip);
  else if (k === 'a' && demo.anim) demo.anim.cast('attack');
});

// ---------------- 主循环 ----------------
function resize() { const w = canvas.clientWidth, h = canvas.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; updateCamera(); ui.resize(w, h); }
let frames = 0, fpsT = 0;
function frame(dt: number) {
  updateDemo(dt);
  for (const u of units) { if (u.anim) u.anim.update(dt); else u.view.update(dt); }
  renderer.render(scene, camera);
  const info = renderer.info.render; const calls = info.calls, tris = info.triangles;
  // 小地图相机标记
  const [mx, my] = lolToMinimap(-cam.target.x, cam.target.z); const fw = Math.max(10, cam.dist / MM_W.S * MM.s * 0.9), fh = fw * 0.62;
  mmFrame.layout({ x: mx - fw / 2, y: my - fh / 2, w: fw, h: fh });
  if (demo.anim) { const [dx, dy] = lolToMinimap(demo.pos[0], demo.pos[1]); mmDot.layout({ x: dx - 4, y: dy - 4, w: 8, h: 8 }); }
  frames++; fpsT += dt; if (fpsT > 0.5) { state.fps = frames / fpsT; frames = 0; fpsT = 0; }
  statLabel.set(`绘制调用 ${calls} · 三角形 ${(tris / 1000).toFixed(0)}k\n${CAPTURE ? '截图模式（逐帧）' : `帧率 ${state.fps.toFixed(0)} fps`}${demo.anim ? `\n演示：${demo.champ} ${demo.anim.state === 'run' ? `跑步 ×${demo.anim.view.speed.toFixed(2)}` : demo.anim.state === 'idle' ? '待机' : demo.anim.action}` : ''}`);
  ui.render(renderer);
}
let last = performance.now();
function loop() { const now = performance.now(); frame(Math.min(0.1, (now - last) / 1000)); last = now; requestAnimationFrame(loop); }

async function main() {
  resize(); window.addEventListener('resize', resize);
  buildUi(canvas.clientWidth, canvas.clientHeight); refreshButtons();
  statusLabel.set('加载地图…');
  const ddv = await ddragonVersion();
  await buildScene();
  if (missing.length) console.warn('缺少单位', missing);
  const nm = map.data.manifest; let walk = 0, brush = 0; for (const f of map.data.navFlags) { if (!(f & 2)) walk++; if (f & 1) brush++; }
  const st = units.filter(u => u.kind === 'structure').length, pr = units.filter(u => u.kind === 'prop').length;
  infoBody.set([
    `几何：${CFG.variant}.mapgeo v${/OEGM v(\d+)/.exec(nm.source)?.[1] ?? '?'} · ${(nm.vertexCount / 1000).toFixed(0)}k 顶点 · ${(nm.indexCount / 3000).toFixed(0)}k 三角`,
    `材质 ${nm.materials.length} · 合批 ${nm.batches.length} · ${nm.lightmaps.length ? `光照贴图 ${nm.lightmaps.length} 张（1K）` : '光照烘在漫反射里'}`,
    `导航格 v${nm.navgrid.version}：${nm.navgrid.width}×${nm.navgrid.height}，${nm.navgrid.cellSize} 单位/格`,
    `可走 ${walk} 格 · 草丛 ${brush} 格`,
    `建筑 ${st}（原版摆放）· NPC/传送门 ${pr}`,
    CFG.showcase === false ? '静态地图（不摆英雄/小兵）' : `${LINEUP.blue.length}v${LINEUP.red.length}：蓝方默认 / 红方换肤 · 小兵 ${MINIONS.length * 2}`,
    missing.length ? `缺 ${missing.length} 项：${missing.slice(0, 3).join('、')}${missing.length > 3 ? ' …（详见控制台）' : ''}` : CFG.showcase === false ? '野怪/龙/男爵/先锋/守卫台：后续阶段' : '血包：粒子特效，M2 做简化版',
  ].join('\n'));
  subtitle.set(`Data Dragon ${ddv} · ${hasS3TC(renderer) ? 'S3TC' : 'BC 软解'} · 本地运行 · 非商业粉丝项目`);
  statusLabel.set(CAPTURE ? '' : `左键拖动平移 · 滚轮缩放 · 右键：${demo.champ}寻路移动 · A/Q/W/E/R 施放`);
  setView(params.get('view') ?? CFG.defaultView);
  const focus = params.get('focus'); const fu = focus && units.find(u => u.view.manifest.id === focus);
  if (fu) lookAt(-fu.view.root.position.x, fu.view.root.position.z, 1800, 56);
  state.loading = false;
  if (!CAPTURE) loop(); else frame(0);
}
const ready = main();

/** 屏幕像素射线检测地图网格（跳过广告牌）。返回 LoL 坐标和法线，便于把牌子嵌进岩壁。 */
function pick(sx: number, sy: number, opts?: { maxHits?: number }) {
  const el = renderer.domElement;
  const w = el.clientWidth || el.width, h = el.clientHeight || el.height;
  const ndc = new THREE.Vector2((sx / w) * 2 - 1, -(sy / h) * 2 + 1);
  const ray = new THREE.Raycaster();
  ray.setFromCamera(ndc, camera);
  ray.far = camera.far;
  const raw = ray.intersectObject(world, true);
  const mats = map?.data?.manifest?.materials ?? [];
  const byShort = new Map(mats.map(m => [m.name.split('/').pop()!, m]));
  const hits: Record<string, unknown>[] = [];
  for (const h of raw) {
    let o: THREE.Object3D | null = h.object;
    let skip = false;
    while (o) { if (o.name === 'billboard' || o.userData?.decorative) { skip = true; break; } o = o.parent; }
    if (skip) continue;
    const mesh = h.object as THREE.Mesh;
    const md = byShort.get(mesh.name);
    const nWorld = h.face
      ? h.face.normal.clone().transformDirection(mesh.matrixWorld).normalize()
      : (h.normal ? h.normal.clone().normalize() : null);
    const nLol = nWorld ? { x: -nWorld.x, y: nWorld.y, z: nWorld.z } : null;
    const horiz = nLol ? Math.hypot(nLol.x, nLol.z) : 0;
    const mat = mesh.material as THREE.ShaderMaterial;
    const alphaTest = (mat?.uniforms?.alphaTest?.value as number) ?? 0;
    const transparent = !!(mat?.transparent || md?.blend || (md?.kind === 'alphatest') || alphaTest > 0);
    hits.push({
      lol: { x: -h.point.x, y: h.point.y, z: h.point.z },
      nLol, yawDeg: nLol && horiz > 1e-5 ? Math.atan2(nLol.x, nLol.z) * 180 / Math.PI : null,
      pitchDeg: nLol && horiz > 1e-5 ? -Math.atan2(nLol.y, horiz) * 180 / Math.PI : null,
      tiltFromVertical: nLol ? Math.asin(Math.max(-1, Math.min(1, nLol.y))) * 180 / Math.PI : null,
      mesh: mesh.name, diffuse: md?.diffuse ?? null, matKind: md?.kind ?? null, transparent,
      uv: h.uv ? { u: h.uv.x, v: h.uv.y } : null, dist: h.distance,
    });
    if (hits.length >= (opts?.maxHits ?? 8)) break;
  }
  return hits;
}

async function setBillboard(variant?: string | null) {
  const old = world.getObjectByName('billboard');
  if (old) world.remove(old);
  const b = await createBillboard(renderer, { mapId: CFG.id, variant: variant === undefined ? undefined : variant });
  if (b) world.add(b);
  return !!b;
}

if (__DEBUG_HOOKS__) (window as any).__map = {
  ready, state, cam, units: () => units.map(u => ({ id: u.view.manifest.id, label: u.label, pos: u.view.root.position.toArray().map(Math.round), clip: u.view.clipName })),
  view: setView, mark: (k: string) => { state.view = k; refreshButtons(); }, overlay: setOverlay, showUnits: setUnits, lookAt, step: (dt: number) => frame(dt), idle: () => ui.idle(),
  hud: (on: boolean) => { ui.root.visible = on; }, billboard: () => world.getObjectByName('billboard'), pick, setBillboard,
  move: moveDemo, cast: (c: LogicalClip) => demo.anim?.cast(c), demo: () => ({ pos: demo.pos, path: demo.path.length, state: demo.anim?.state, speed: demo.anim?.view.speed, clip: demo.anim?.view.clipName }),
  light: (k: number) => { MAP_LIGHT.lightmapScale.value = k; },
  unitLight: (a: number, s: number, r: number) => { LIGHTS.ambient.intensity = a; LIGHTS.sun.intensity = s; LIGHTS.rim.intensity = r; },
  info: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, missing, s3tc: hasS3TC(renderer), textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries }),
};
void RED;
