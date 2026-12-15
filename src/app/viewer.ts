import * as THREE from 'three';
import { ROSTER } from '../data/roster';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { loadIndex, type UnitIndexEntry } from '../assets/loader';
import { CORE_CLIPS, type LogicalClip } from '../assets/model';
import { loadChampion, ddragonVersion, type ChampionData } from '../data/ddragon';
import { UnitView } from '../render/unitView';
import { hasS3TC } from '../render/textures';
import { addUnitLights } from '../render/lighting';
import { UiLayer, Panel, Label, Button, Icon, FONT_TITLE, GOLD, TEXT_DIM, TEXT, BLUE, RED } from '../ui/ui';

/** M0 角色查看器（app 层）：组合 资产层 / 数据层 / 渲染层 / WebGL UI。 */
THREE.ColorManagement.enabled = false; // LoL 贴图按 gamma 空间直接显示

// 名单来自 config/champions.json（超过一屏时 M4 做分页选英雄）
const CHAMPS = ROSTER;
const MINIONS = ['melee', 'ranged', 'siege', 'super'];
const MINION_ZH: Record<string, string> = { melee: '近战', ranged: '远程', siege: '炮车', super: '超级' };
const STRUCTURES: { id: string; label: string }[] = [
  { id: 'turret_skin28', label: '蓝方防御塔' }, { id: 'turret_skin29', label: '红方防御塔' },
  { id: 'inhibitor_skin22', label: '蓝方水晶枢纽' }, { id: 'inhibitor_skin23', label: '红方水晶枢纽' },
  { id: 'nexus_skin24', label: '蓝方基地水晶' }, { id: 'nexus_skin25', label: '红方基地水晶' },
  { id: 'turret_skin31', label: '红方泉水塔' }, { id: 'turret_skin30', label: '混沌塔（skin30）' },
  { id: 'ha_ap_ordershrineturret_skin0', label: '蓝方泉水塔基座' },
];
const CLIP_ZH: Record<LogicalClip, string> = { idle: '待机', run: '跑步', attack: '普攻', Q: 'Q', W: 'W', E: 'E', R: 'R', death: '死亡', spawn: '出生', recall: '回城', recall_loop: '回城循环' };
const params = new URLSearchParams(location.search);
const CAPTURE = params.has('capture');

const canvas = document.getElementById('gl') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: CAPTURE });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x06090f);
scene.fog = new THREE.Fog(0x06090f, 3000, 9000);
const camera = new THREE.PerspectiveCamera(32, 1, 5, 20000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = !CAPTURE; controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
addUnitLights(scene); // 与 M1 地图同一套单位光照（修 M0 建筑偏暗）
const grid = new THREE.GridHelper(4000, 40, 0x2a3a4a, 0x141c26); (grid.material as THREE.Material).transparent = true; (grid.material as THREE.Material).opacity = 0.6; scene.add(grid);

const ui = new UiLayer(canvas);
type Mode = 'hero' | 'minion' | 'structure';
const state = {
  mode: 'hero' as Mode, champ: 0, red: false, source: 'riot' as 'riot' | 'lolking', clip: 'idle' as LogicalClip,
  structure: 'all', paused: false, views: [] as UnitView[], loading: false, data: null as ChampionData | null,
};
let index: UnitIndexEntry[] = [];
let ddv = '';

// ---------------- UI 构建 ----------------
const W0 = 1600;
let topBar: Panel, title: Label, subtitle: Label, leftPanel: Panel, rightPanel: Panel, animBar: Panel;
const modeBtns: Record<Mode, Button> = {} as any;
const champBtns: Button[] = []; let skinBtns: Button[] = []; let srcBtns: Button[] = [];
const clipBtns: Partial<Record<LogicalClip, Button>> = {}; let pauseBtn: Button;
const structBtns: Button[] = []; let infoTitle: Label, infoSub: Label, infoBody: Label, statLabels: Label, statValues: Label, clipInfo: Label, timeLabel: Label, statusLabel: Label;
let champIcon: Icon; let progress: Panel; let progressBg: Panel; let heroGroupLabel: Label, skinGroupLabel: Label, srcGroupLabel: Label;

function buildUi(w: number, h: number) {
  topBar = new Panel(ui, { x: 0, y: 0, w, h: 52 }, { radius: 0, top: 0x0a1428, bottom: 0x010a13, border: GOLD_DIM2(), borderW: 1, alpha: 0.95 });
  title = new Label(ui, 22, 10, 'HOWLING ABYSS 3D', { font: FONT_TITLE, size: 22, color: GOLD });
  new Label(ui, 262, 15, '极地大乱斗 · M0 资产查看器', { size: 17, color: TEXT });
  subtitle = new Label(ui, w - 20, 17, '', { size: 13, color: TEXT_DIM, anchorX: 'right' });

  const tabs: [Mode, string][] = [['hero', '英雄'], ['minion', '小兵'], ['structure', '地图 · 建筑 →']];
  leftPanel = new Panel(ui, { x: 16, y: 66, w: 292, h: h - 66 - 120 });
  tabs.forEach(([m, t], i) => { modeBtns[m] = new Button(ui, { x: 28 + i * 90, y: 78, w: i === 2 ? 88 + 0 : 84, h: 32 }, t, () => setMode(m), { size: i === 2 ? 13 : 15 }); });
  heroGroupLabel = new Label(ui, 30, 124, '选择英雄', { size: 13, color: TEXT_DIM });
  // ≤5 人：带名字的列表；更多（25 人）：5 列头像网格，避免溢出盖住下面的皮肤/来源按钮
  const grid = CHAMPS.length > 5, cols = 5, cell = 50, cgap = (268 - cols * cell) / (cols - 1);
  CHAMPS.forEach((c, i) => {
    const r = grid ? { x: 28 + (i % cols) * (cell + cgap), y: 146 + Math.floor(i / cols) * (cell + 4), w: cell, h: cell } : { x: 28, y: 146 + i * 58, w: 268, h: 52 };
    champBtns.push(new Button(ui, r, grid ? '' : c.id, () => setChamp(i), grid ? { icon: '' } : { icon: '', sub: ' ', keyHint: String(i + 1) }));
  });
  const listH = grid ? Math.ceil(CHAMPS.length / cols) * (cell + 4) - 4 + 6 : 5 * 58;
  skinGroupLabel = new Label(ui, 30, 146 + listH + 6, '皮肤（5v5 镜像：蓝方默认 / 红方换皮肤）', { size: 13, color: TEXT_DIM });
  skinBtns = [new Button(ui, { x: 28, y: 146 + listH + 28, w: 131, h: 34 }, '蓝方 · 默认', () => setRed(false), { size: 14 }),
    new Button(ui, { x: 165, y: 146 + listH + 28, w: 131, h: 34 }, '红方皮肤', () => setRed(true), { size: 14, keyHint: 'S' })];
  srcGroupLabel = new Label(ui, 30, 146 + listH + 76, '资产来源', { size: 13, color: TEXT_DIM });
  srcBtns = [new Button(ui, { x: 28, y: 146 + listH + 98, w: 131, h: 34 }, 'Riot 客户端', () => setSource('riot'), { size: 14 }),
    new Button(ui, { x: 165, y: 146 + listH + 98, w: 131, h: 34 }, 'lol-model-viewer', () => setSource('lolking'), { size: 13, keyHint: 'L' })];
  STRUCTURES.concat([{ id: 'all', label: '全部（同屏对比）' }]).forEach((s, i) => structBtns.push(new Button(ui, { x: 28, y: 124 + i * 44, w: 268, h: 38 }, s.label, () => setStructure(s.id), { size: 14 })));

  rightPanel = new Panel(ui, { x: w - 16 - 340, y: 66, w: 340, h: h - 66 - 120 });
  const rx = w - 16 - 340 + 18;
  champIcon = new Icon(ui, { x: rx, y: 82, w: 64, h: 64 }, null, 3);
  infoTitle = new Label(ui, rx + 76, 84, '', { size: 22, color: GOLD, maxWidth: 240 });
  infoSub = new Label(ui, rx + 76, 116, '', { size: 14, color: TEXT, maxWidth: 240 });
  infoBody = new Label(ui, rx, 160, '', { size: 13, color: TEXT_DIM, maxWidth: 304, lineHeight: 1.45 });
  statLabels = new Label(ui, rx, 262, '', { size: 14, color: TEXT_DIM, lineHeight: 1.6 });
  statValues = new Label(ui, rx + 110, 262, '', { size: 15, color: TEXT, font: FONT_TITLE, lineHeight: 1.49 });
  clipInfo = new Label(ui, rx, 470, '', { size: 13, color: TEXT_DIM, maxWidth: 304, lineHeight: 1.45 });

  const bw = 74, gap = 8, nb = 8; const barW = nb * bw + (nb - 1) * gap + 40; const bx = (w - barW) / 2;
  animBar = new Panel(ui, { x: bx, y: h - 108, w: barW, h: 96 }, { radius: 6 });
  [...CORE_CLIPS].forEach((c, i) => { clipBtns[c] = new Button(ui, { x: bx + 20 + i * (bw + gap), y: h - 98, w: bw, h: 52 }, CLIP_ZH[c], () => play(c), { size: c.length === 1 ? 20 : 15, font: c.length === 1 ? FONT_TITLE : undefined, keyHint: ({ idle: 'I', run: 'M', attack: 'A' } as any)[c] }); });
  pauseBtn = new Button(ui, { x: bx + 20 + 7 * (bw + gap), y: h - 98, w: bw, h: 52 }, '暂停', () => setPaused(!state.paused), { size: 15, keyHint: '␣' });
  progressBg = new Panel(ui, { x: bx + 20, y: h - 38, w: barW - 40, h: 8 }, { radius: 4, top: 0x1e2328, bottom: 0x1e2328, border: 0x3c3c41, borderW: 1, alpha: 1, z: 10 });
  progress = new Panel(ui, { x: bx + 20, y: h - 38, w: 1, h: 8 }, { radius: 4, top: BLUE, bottom: 0x005a82, border: BLUE, borderW: 0, alpha: 1, z: 11 });
  timeLabel = new Label(ui, bx + barW - 20, h - 28, '', { size: 12, color: TEXT_DIM, anchorX: 'right', font: FONT_TITLE });
  statusLabel = new Label(ui, 22, h - 30, '', { size: 12, color: TEXT_DIM });
}
function GOLD_DIM2() { return 0x463714; }

// ---------------- 场景控制 ----------------
const unitCache = new Map<string, UnitView>();
async function getView(id: string) {
  let v = unitCache.get(id);
  if (!v) { v = await UnitView.create(renderer, id); unitCache.set(id, v); }
  return v;
}
let loadSeq = 0;
async function show(ids: string[], layout: 'single' | 'row' | 'grid' = 'single') {
  const seq = ++loadSeq; state.loading = true; statusLabel.set('加载中…');
  const views = await Promise.all(ids.map(getView));
  if (seq !== loadSeq) return;
  state.views.forEach(v => v.root.removeFromParent());
  state.views = views;
  // 排布：按包围盒宽度一字排开（grid：两行，蓝方前红方后）
  const boxes = views.map(v => v.worldBox());
  if (layout === 'grid') {
    const half = views.length / 2; const colW = Math.max(...boxes.map(b => b.max.x - b.min.x)) * 1.15;
    views.forEach((v, i) => { const col = i % half, row = Math.floor(i / half); v.root.position.set((col - (half - 1) / 2) * colW, 0, row === 0 ? 90 : -90); });
  } else {
    const gap = layout === 'row' ? 0.08 : 0; let x = 0; const xs: number[] = [];
    boxes.forEach(b => { const w = b.max.x - b.min.x; xs.push(x + w / 2 - (b.min.x + b.max.x) / 2); x += w * (1 + gap); });
    views.forEach((v, i) => v.root.position.set(xs[i] - x / 2 + (boxes[i].max.x - boxes[i].min.x) * gap / 2, 0, 0));
  }
  views.forEach(v => { scene.add(v.root); v.paused = state.paused; if (!v.play(state.clip, { time: 0 })) v.play('idle'); });
  frameCamera();
  state.loading = false; statusLabel.set('');
  refreshInfo();
}
function frameCamera() {
  const box = new THREE.Box3(); state.views.forEach(v => { v.root.updateMatrixWorld(true); const b = v.worldBox(); b.translate(v.root.position); box.union(b); });
  const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const hero = state.mode === 'hero';
  const fitH = size.y * (hero ? 1.55 : 1.6), fitW = (hero ? size.x : Math.max(size.x, size.z * 1.3)) * 1.0 / (camera.aspect * (1 - 2 * 370 / Math.max(ui.width, 1000)));
  const dist = Math.max(fitH, fitW) / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const dir = new THREE.Vector3(0.18, 0.32, 1).normalize();
  controls.target.set(c.x, c.y + size.y * 0.06, c.z);
  camera.position.copy(controls.target).addScaledVector(dir, dist);
  camera.near = dist / 50; camera.far = dist * 20; camera.updateProjectionMatrix();
  grid.scale.setScalar(Math.max(1, dist / 1500)); (scene.fog as THREE.Fog).near = dist * 1.6; (scene.fog as THREE.Fog).far = dist * 5;
  controls.update();
}

function heroUnitId() {
  const c = CHAMPS[state.champ];
  return state.source === 'lolking' ? `lolking_${c.key}` : `${c.key}_skin${state.red ? c.red : 0}`;
}
async function refreshScene() {
  if (state.mode === 'hero') await show([heroUnitId()]);
  else if (state.mode === 'minion') await show([...MINIONS.map(m => `ha_orderminion${m}_skin0`), ...MINIONS.map(m => `ha_chaosminion${m}_skin0`)], 'row');
  else await show(state.structure === 'all' ? ['turret_skin28', 'inhibitor_skin22', 'nexus_skin24', 'nexus_skin25', 'inhibitor_skin23', 'turret_skin29'] : [state.structure], 'row');
}

function setMode(m: Mode) {
  // M1 起建筑在地图上按原版摆放查看（地形遮住埋在地下的部分，不再用裁剪面）
  if (m === 'structure' && !CAPTURE) { location.href = '/map.html?view=blue'; return Promise.resolve(); }
  state.mode = m; if (m !== 'hero' && !['idle', 'run', 'attack'].includes(state.clip)) state.clip = 'idle';
  if (m === 'structure') state.clip = 'idle';
  refreshButtons(); return refreshScene();
}
async function setChamp(i: number) { state.champ = i; state.data = await loadChampion(CHAMPS[i].id); refreshButtons(); return refreshScene(); }
function setRed(r: boolean) { if (state.source === 'lolking' && r) return; state.red = r; refreshButtons(); return refreshScene(); }
function setSource(s: 'riot' | 'lolking') { state.source = s; if (s === 'lolking') state.red = false; refreshButtons(); return refreshScene(); }
function setStructure(id: string) { state.structure = id; refreshButtons(); return refreshScene(); }
function play(c: LogicalClip, time = 0) {
  state.clip = c;
  state.views.forEach(v => { if (!v.play(c, { time })) v.play('idle', { time }); v.paused = state.paused; });
  refreshButtons(); refreshInfo();
}
function setPaused(p: boolean) { state.paused = p; state.views.forEach(v => (v.paused = p)); pauseBtn.label?.set(p ? '播放' : '暂停'); pauseBtn.setActive(p); }

function refreshButtons() {
  (Object.keys(modeBtns) as Mode[]).forEach(m => modeBtns[m].setActive(state.mode === m));
  const hero = state.mode === 'hero';
  [heroGroupLabel, skinGroupLabel, srcGroupLabel].forEach(l => l.setVisible(hero));
  champBtns.forEach((b, i) => { b.setVisible(hero); b.setActive(i === state.champ); });
  skinBtns.forEach((b, i) => { b.setVisible(hero); b.setActive(i === (state.red ? 1 : 0)); });
  skinBtns[1].enabled = state.source === 'riot'; skinBtns[1].refresh();
  srcBtns.forEach((b, i) => { b.setVisible(hero); b.setActive((i === 0) === (state.source === 'riot')); });
  structBtns.forEach((b, i) => { b.setVisible(state.mode === 'structure'); b.setActive((STRUCTURES[i]?.id ?? 'all') === state.structure); });
  const avail = new Set(state.views.flatMap(v => v.clipNames));
  CORE_CLIPS.forEach(c => { const b = clipBtns[c]!; b.enabled = state.mode === 'hero' ? true : ['idle', 'run', 'attack'].includes(c) && (state.mode === 'minion' || c !== 'run'); if (state.views.length && !avail.has(c)) b.enabled = false; b.setActive(state.clip === c); b.refresh(); });
}

function fmt(n: number, d = 0) { return Number.isFinite(n) ? n.toFixed(d) : '-'; }
function refreshInfo() {
  const v = state.views[0]; if (!v) return;
  if (state.mode === 'hero' && state.data) {
    const d = state.data, c = CHAMPS[state.champ], s = d.stats;
    champIcon.setVisible(true); champIcon.setUrl(d.icon);
    infoTitle.set(d.title); infoSub.set(d.name + ' · ' + d.tags.map(t => ({ Mage: '法师', Support: '辅助', Marksman: '射手', Fighter: '战士', Tank: '坦克', Assassin: '刺客' } as any)[t] ?? t).join(' / '));
    const skinNum = state.source === 'lolking' ? 0 : state.red ? c.red : 0;
    const skinName = skinNum === 0 ? '默认皮肤' : d.skins.find(k => k.num === skinNum)?.name ?? `skin${skinNum}`;
    const m = v.manifest;
    infoBody.set(`${state.red ? '红方' : '蓝方'} · ${skinName}\n来源：${m.source === 'riot' ? 'Riot 客户端（补丁 CDN · WAD）' : 'lol-model-viewer（lmesh/lanim）'}\n网格：${m.vertexCount} 顶点 · ${m.indexCount / 3} 三角 · ${m.joints.length} 关节`);
    statLabels.set('生命值\n攻击力\n攻击速度\n攻击距离\n移动速度\n护甲\n魔法抗性');
    statValues.set([`${s.hp}  +${s.hpperlevel}`, `${s.attackdamage}  +${s.attackdamageperlevel}`, `${fmt(s.attackspeed, 3)}  +${s.attackspeedperlevel}%`, `${s.attackrange}`, `${s.movespeed}`, `${s.armor}  +${s.armorperlevel}`, `${s.spellblock}  +${s.spellblockperlevel}`].join('\n'));
    CORE_CLIPS.forEach((cl, i) => { if (i >= 3) { const sp = d.spells[i - 3]; const b = clipBtns[cl]!; if (!b.icon) { b.icon = new Icon(ui, { x: b.rect.x + 4, y: b.rect.y + 4, w: 44, h: 44 }, sp.image, 12); b.obj.add(b.icon.obj); b.label?.move(b.rect.x + 61, b.rect.y + 13); } else b.icon.setUrl(sp.image); b.icon.setVisible(true); } });
  } else {
    champIcon.setVisible(false);
    CORE_CLIPS.forEach((cl, i) => { if (i >= 3) clipBtns[cl]!.icon?.setVisible(false); });
    if (state.mode === 'minion') {
      infoTitle.set('嚎哭深渊小兵'); infoSub.set('HA_Order / HA_Chaos × 4 种');
      infoBody.set('左 4 个蓝方（Order），右 4 个红方（Chaos）\n顺序：近战 / 远程 / 炮车 / 超级兵\n动作：待机 / 跑步 / 普攻');
      statLabels.set(state.views.map(x => (x.manifest.character.includes('order') ? '蓝 ' : '红 ') + MINION_ZH[MINIONS.find(m => x.manifest.character.endsWith(m))!]).join('\n'));
      statValues.set(state.views.map(x => `${x.manifest.vertexCount}v  ${x.manifest.joints.length}j`).join('\n'));
    } else {
      const st = STRUCTURES.find(s => s.id === state.structure);
      infoTitle.set(st ? st.label : '建筑对比'); infoSub.set(st ? v.manifest.skinName : '塔 · 水晶枢纽 · 基地水晶（蓝 → 红）');
      infoBody.set(state.views.map(x => `${x.manifest.id}：${x.manifest.vertexCount} 顶点，子网格 ${x.manifest.submeshes.filter(s => s.visible).length}/${x.manifest.submeshes.length} 显示`).join('\n'));
      statLabels.set(''); statValues.set('');
    }
  }
  const cr = v.manifest.clips[v.clipName ?? 'idle'];
  clipInfo.set(cr ? `当前动作：${CLIP_ZH[v.clipName!]}（${cr.sourceClip}）\n文件：${cr.source.split('/').pop()}\n格式：${cr.format} · ${fmt(cr.duration, 2)}s · 轨道匹配 ${cr.matched}/${cr.tracks}` : '');
}

// ---------------- 主循环 ----------------
function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); ui.resize(w, h);
}
let last = performance.now();
function frame(dt: number) {
  state.views.forEach(v => v.update(dt));
  const v = state.views[0];
  if (v?.clip) {
    const r = v.time / Math.max(v.clip.duration, 1e-3);
    progress.layout({ ...progressBg.rect, w: Math.max(8, progressBg.rect.w * r) });
    timeLabel.set(`${v.time.toFixed(2)} / ${v.clip.duration.toFixed(2)} s`);
  }
  controls.update();
  renderer.render(scene, camera);
  ui.render(renderer);
}
function loop() { const now = performance.now(); frame((now - last) / 1000); last = now; requestAnimationFrame(loop); }

window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (k >= '1' && k <= '5') { setMode('hero'); setChamp(Number(k) - 1); }
  else if (k === 's') setRed(!state.red); else if (k === 'l') setSource(state.source === 'riot' ? 'lolking' : 'riot');
  else if (k === 'i') play('idle'); else if (k === 'm') play('run'); else if (k === 'a') play('attack');
  else if (['q', 'w', 'e', 'r'].includes(k)) play(k.toUpperCase() as LogicalClip);
  else if (k === ' ') setPaused(!state.paused);
});

async function main() {
  resize(); window.addEventListener('resize', resize);
  buildUi(canvas.clientWidth, canvas.clientHeight);
  [index, ddv] = await Promise.all([loadIndex(), ddragonVersion()]);
  subtitle.set(`Data Dragon ${ddv} · ${hasS3TC(renderer) ? 'S3TC 硬件解码' : 'BC 软件解码'} · 本地运行 · 非商业粉丝项目`);
  CHAMPS.forEach(async (c, i) => { const d = await loadChampion(c.id); const b = champBtns[i]; b.label?.set(d.title); b.sub?.set(d.name); b.icon?.setUrl(d.icon); });
  // 红方皮肤名
  await setChamp(Number(params.get('champ') ?? 0));
  refreshButtons();
  if (!CAPTURE) loop(); else frame(0);
}
const ready = main();

// 截图/录屏用调试钩子（只在本地开发构建里有）
if (__DEBUG_HOOKS__) (window as any).__viewer = {
  ready, state, index: () => index,
  hero: async (i: number, red = false, source: 'riot' | 'lolking' = 'riot') => { state.mode = 'hero'; state.source = source; state.red = red; await setChamp(i); },
  mode: setMode, structure: setStructure, play, pause: setPaused,
  setTime: (t: number) => { state.views.forEach(v => { v.time = t; v.update(0); }); },
  step: (dt: number) => frame(dt),
  idle: () => ui.idle(),
  busy: () => state.loading || ui.pending > 0,
  orbit: (yawDeg: number) => { const off = camera.position.clone().sub(controls.target); off.applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(yawDeg)); camera.position.copy(controls.target).add(off); controls.update(); },
  info: () => ({ views: state.views.map(v => ({ id: v.manifest.id, clip: v.clipName, time: v.time, duration: v.clip?.duration, clips: v.clipNames })), s3tc: hasS3TC(renderer), gl: renderer.getContext().getParameter(renderer.getContext().VERSION), calls: renderer.info.render.calls, tris: renderer.info.render.triangles }),
};
void RED;
