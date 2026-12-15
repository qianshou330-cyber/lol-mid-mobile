import * as THREE from 'three';
import { patchFogDim } from './unitView';
import type { World, Unit, GameEvent, Team } from '../game/sim/world';

/**
 * gameplay2 峡谷地图目标物表现（只峡谷；只读模拟状态和事件，不改模拟）。
 * 原版对应的粒子系统本机都没有贴图（Shared/Particles/PreSeason_Palisade_Pip、PreSeason_Turret_Shield_Break_Reward、
 * Preseason_Palisades_Resists_Stage_1..4 等，定义在 shared.cdtb.bin.json，贴图不在 assets_riot），按规矩不拉素材，
 * 这里全部是程序画的占位图形（几何 + 纯色，颜色 / 尺寸自定，推断），README / PROGRESS 列了缺的原版系统。
 * 第一次遇到峡谷对局才往场景里放东西；大乱斗（W.classic = false）update 直接返回，场景和旧版完全一样。
 *
 * B4 镀层：每座有镀层的塔（u.ai.plates，外塔 / 二塔 / 高地塔）塔脚一圈 5 块金色镀片，剩几块画几块（与小地图「5」、血条分段同一个数）；
 *   打掉一块 → 镀片减一块（不再有程序画的金色碎片：原版没有，原版对应粒子 PreSeason_Palisade_Pip 等本机贴图 / 动画缺失，见 gaps/r3_turret_debris/README.md）；堡垒层数（u.ai.bulwark）→ 塔脚金色地圈，层数越多越亮；旧版 14:00 脱落（开关默认关）→ 全部镀片一起碎。
 * B5 龙魂 / 远古龙 / 男爵（读 riftFx 事件 + 状态）：炼狱爆炸圈、海克斯连锁闪电、山脉护盾环、海洋回复环、云端风环、炼金低血绿环、
 *   远古灼烧（受害者身上紫橙火圈）、远古处决（紫白光柱）、强化回城（男爵之手持有者回城时紫色地圈）、强化炮车溅射圈、强化小兵紫色脚圈 + 体型 +30% / +15%（Wiki）。
 *   原版系统 SRX_Dragon_Soul_Infernal_Blast(_Impact)、SRU_Dragon_Hextech_Soul_Beam / _Tar、SRE_Dragon_ChemTech_Soul_Stasis_Start、SRX_Elder_Drake_Burn、
 *   SRX_Dragon_Elder_Tar1 的定义在本机 map11.bin 里，但贴图不在本机 → 占位。
 * B6 河蟹（读 shrine 事件 + W.jungle.shrines）：击杀 → 击杀方颜色的视野脉冲（扩到 900 = 神龛视野半径）；神龛 = 350 半径地面圈 + 转动的箭头，
 *   最后 5 秒淡出（原版模型 Sru_CrabWard / 神龛粒子本机没有 → 占位）；站在神龛上拿到 30% 移速的英雄脚下青色速度圈。
 *   颜色按「我方 / 敌方」（我方蓝、敌方红）；敌方神龛也画（推断：原版神龛对双方可见，未核实）。
 * gameplay2 B8 峡谷植物（读 W.plants + riftFx plant* 事件）：原版模型 SRU_Plant_Satchel / Health / Vision 本机没有 → 几何体占位；
 *   花苞 = 绿色小球，长成后按类型换色（爆炸果橙红、蜜糖果金黄、净化果青蓝）；爆炸 = 325 地圈扩散；蜜糖果 = 地上 5 个黄色小果；净化果 = 1300 花粉锥。战争迷雾里看不见就不画。
 * B16 仙灵守卫台（读 W.wards.faePadsActive() + 眼的 ai.faePad + ward/faelight 事件）：每个可用守卫台 = 地面暗色六边形底座 + 4 盏淡金小灯 + 75 吸附圈；
 *   元素化后多出的 4 个出现时有一次「点亮」动画；我方（或我方看得见的敌方）超级守卫插上 → 灯变队伍色、底座发光；我方插上时 1100 区域视野脉冲。
 *   原版模型 SRU_FaeLightWardPad / 粒子 / 音效银行（Play_sfx_SRU_FaeLightWardPad_buffactivate）本机都没有 → 占位、静音。
 */
const GOLD = 0xf2c14e, GOLD_HI = 0xffe08a;
type TurretVis = { g: THREE.Group; pips: THREE.Mesh[]; ring: THREE.Mesh; shown: number };
/** 短时 / 持续特效：obj 每帧按 k = t / life 更新；follow = 跟随单位（死了就结束）；life = Infinity 时由 keep() 决定 */
type Fx = { obj: THREE.Object3D; t: number; life: number; tick: (k: number, t: number) => void; follow?: Unit; keep?: () => boolean };
const C = { fire: 0xff6a1a, hex: 0x58e6ff, earth: 0xc79a52, water: 0x3aa8ff, air: 0xe8f4ff, chem: 0x7cff3a, elder: 0xb46bff, elderHot: 0xffb070, baron: 0xa050ff, plantBlast: 0xff7a2a, plantHoney: 0xffd23a, plantScryer: 0x4fe3ff, plantBud: 0x9be86a };

const BARON_MIN_SCALE: Record<string, number> = { melee: 1.3, siege: 1.3, super: 1.15 }; // r3_aram_alloc：原来每个强化小兵每帧 new 一个对象字面量
const PAD_C1 = new THREE.Color(), PAD_C2 = new THREE.Color();
function hasShrineMs(u: Unit) { const bs = u.buffs; for (let i = 0; i < bs.length; i++) { const b = bs[i]; if (b.kind === 'ms' && b.data?.shrine) return true; } return false; }
export class RiftObjFx {
  private root: THREE.Group | null = null;
  private turrets = new Map<Unit, TurretVis>();
  private lastT = -1;
  private mats = new Map<string, THREE.Material>();
  /** 截图脚本 / 调试读数 */
  log: { t: number; ev: string; n?: number }[] = [];
  private fx: Fx[] = [];
  private loops = new Map<string, Fx>();
  private baseScale = new Map<Unit, THREE.Vector3>();
  constructor(private scene: THREE.Object3D, private toThree: (x: number, y: number, z: number) => THREE.Vector3, private height: (x: number, z: number) => number, private myTeam: () => Team,
    /** 单位的场景根节点（强化小兵体型用；没有就不改体型） */ private viewRoot?: (u: Unit) => THREE.Object3D | null | undefined) {}

  private mat(key: string, color: number, opacity: number, additive = false, depthTest = true): THREE.Material {
    let m = this.mats.get(key);
    if (!m) { m = patchFogDim(new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, depthTest, side: THREE.DoubleSide, toneMapped: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending })); this.mats.set(key, m); } // 审查复测 M-5：镀层金片 / 堡垒金环 / 植物按塔身同口径受雾压暗（unitView.patchFogDim；关迷雾 = 原样）
    return m;
  }
  private ensureRoot() { if (!this.root) { this.root = new THREE.Group(); this.root.name = 'riftObjFx'; this.scene.add(this.root); } return this.root; }
  private note(ev: string, n?: number) { this.log.push({ t: performance.now() / 1000, ev, n }); if (this.log.length > 200) this.log.splice(0, 50); }

  // ---------------- B4 镀层 ----------------
  private turretVis(u: Unit): TurretVis {
    let v = this.turrets.get(u); if (v) return v;
    const g = new THREE.Group(); const y = this.height(u.x, u.z); g.position.copy(this.toThree(u.x, y, u.z));
    const R = Math.max(u.radius, 80) + 45; const pips: THREE.Mesh[] = [];
    // 镀片：弧形竖板（圆柱面的一段），5 块均分一圈，离地 40–190
    for (let i = 0; i < 5; i++) {
      const a0 = (i / 5) * Math.PI * 2 + 0.12; const geo = new THREE.CylinderGeometry(R, R * 1.06, 150, 10, 1, true, a0, (Math.PI * 2) / 5 - 0.24);
      const m = new THREE.Mesh(geo, this.mat('pip', GOLD, 0.82)); m.position.y = 115; m.renderOrder = 5; g.add(m); pips.push(m);
      const edge = new THREE.Mesh(new THREE.CylinderGeometry(R + 2, R * 1.06 + 2, 10, 10, 1, true, a0, (Math.PI * 2) / 5 - 0.24), this.mat('pipEdge', GOLD_HI, 0.95, true)); m.add(edge); edge.position.y = 71;
    }
    const ring = new THREE.Mesh(new THREE.RingGeometry(R + 40, R + 120, 48).rotateX(-Math.PI / 2), this.mat('bulwark' + u.id, GOLD, 0, true, false)); ring.position.y = 6; ring.renderOrder = 4; g.add(ring);
    this.ensureRoot().add(g); v = { g, pips, ring, shown: 5 }; this.turrets.set(u, v); return v;
  }
  onEvent(e: GameEvent, W: World) {
    if (!W.classic) return;
    if (e.t === 'plate') this.note('plate', e.left); // r3：原来这里 burst 12 片程序画的金色碎片（原版没有），已去掉；只留事件日志（镀片数由 stepPlates 按 u.ai.plates 显示）
    else if (e.t === 'plateFall') this.note('plateFall', e.us.length); // 同上：原来每座塔 burst 18 片，已去掉
    else if (e.t === 'riftFx') this.onRiftFx(e, W);
    else if (e.t === 'shrine') this.onShrine(e);
    else if (e.t === 'ward' && e.ev === 'faelight' && e.u && e.x !== undefined && e.z !== undefined) this.onFaelight(e.u, e.x, e.z, W);
  }
  private stepPlates(W: World) {
    for (const u of W.units) {
      if (u.kind !== 'turret') continue; const n = u.ai?.plates as number | undefined; if (n === undefined) continue;
      const v = this.turretVis(u); const show = u.alive ? n : 0;
      if (show !== v.shown) { v.pips.forEach((p, i) => (p.visible = i < show)); v.shown = show; }
      const bw = u.alive ? (u.ai.bulwark as number | undefined) ?? 0 : 0; const rm = v.ring.material as THREE.MeshBasicMaterial;
      rm.opacity = bw > 0 ? 0.18 + 0.12 * bw + 0.06 * Math.sin(W.time * 6) : 0; v.ring.visible = bw > 0;
      v.g.visible = u.alive;
    }
  }

  // ---------------- B5 通用：地圈 / 光柱 / 连线 ----------------
  private ring(r0: number, r1: number, color: number, op: number, seg = 48) { const m = new THREE.Mesh(new THREE.RingGeometry(r0, r1, seg).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false, depthTest: false, side: THREE.DoubleSide, toneMapped: false, blending: THREE.AdditiveBlending })); m.renderOrder = 7; return m; }
  private column(r: number, h: number, color: number, op: number) { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.6, h, 16, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, blending: THREE.AdditiveBlending })); m.position.y = h / 2; m.renderOrder = 7; return m; }
  private place(o: THREE.Object3D, x: number, z: number, dy = 6) { o.position.copy(this.toThree(x, this.height(x, z) + dy, z)); }
  /** r3_aram_alloc：每帧步进函数（stepPlants / stepB5 / stepShrines）原来对「已经存在」的循环特效也会拼 key、建 make 闭包（植物每株一个）甚至 new 一个 ring 再丢掉。这里先查 live，已存在就跳过；key 按 (前缀,id) 缓存，不再每帧拼串。 */
  private keyCache = new Map<string, Map<number, string>>();
  private kk(p: string, id: number) { let m = this.keyCache.get(p); if (!m) { m = new Map(); this.keyCache.set(p, m); } let k = m.get(id); if (k === undefined) { k = p + id; m.set(id, k); } return k; }
  private live(key: string) { const cur = this.loops.get(key); return !!cur && this.fx.includes(cur); }
  private addFx(f: Fx) { this.ensureRoot().add(f.obj); this.fx.push(f); return f; }
  private loop(key: string, make: () => Fx) { const cur = this.loops.get(key); if (cur && this.fx.includes(cur)) return cur; const f = this.addFx(make()); this.loops.set(key, f); return f; }
  private opa(o: THREE.Object3D, v: number) { o.traverse(c => { const m = (c as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined; if (m && 'opacity' in m) { m.userData.op0 ??= m.opacity; m.opacity = m.userData.op0 * v; } }); }
  private onRiftFx(e: Extract<GameEvent, { t: 'riftFx' }>, W: World) {
    const tg = e.target ?? e.u;
    switch (e.ev) {
      case 'fireSoul': { // 炼狱龙魂：250 范围爆炸
        const g = new THREE.Group(); const r = this.ring(20, 250, C.fire, 0.55, 64); const c = this.column(90, 260, C.fire, 0.6); g.add(r, c); this.place(g, e.x, e.z);
        this.addFx({ obj: g, t: 0, life: 0.55, tick: k => { r.scale.setScalar(0.3 + 0.7 * k); c.scale.set(1 + k, 1 - 0.6 * k, 1 + k); this.opa(g, 1 - k); } }); break;
      }
      case 'hexSoul': { // 海克斯龙魂：连锁闪电（src → 1 → 2 → …）
        const pts = [e.u, ...(e.chain ?? [])]; const g = new THREE.Group();
        for (let i = 0; i + 1 < pts.length; i++) {
          const a = pts[i], b = pts[i + 1]; const n = 7; const arr: THREE.Vector3[] = [];
          for (let j = 0; j <= n; j++) { const f = j / n; const x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f; const jit = j === 0 || j === n ? 0 : ((j * 7919 + i * 104729) % 61 - 30) * 2; arr.push(this.toThree(x + jit, this.height(x, z) + 110 + (j % 2 ? 25 : -10), z - jit)); }
          const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(arr), new THREE.LineBasicMaterial({ color: C.hex, transparent: true, opacity: 1, depthTest: false, toneMapped: false, blending: THREE.AdditiveBlending })); line.renderOrder = 8; g.add(line);
          const rr = this.ring(10, 70, C.hex, 0.8, 24); this.place(rr, b.x, b.z, 8); rr.position.sub(new THREE.Vector3()); g.add(rr);
        }
        this.addFx({ obj: g, t: 0, life: 0.45, tick: (k, t) => this.opa(g, (1 - k) * (0.6 + 0.4 * Math.abs(Math.sin(t * 40)))) }); break;
      }
      case 'earthSoul': { // 山脉龙魂：护盾到手 → 金棕色环，护盾在就一直在
        const u = e.u; const r = this.ring(95, 125, C.earth, 0.7, 6);
        this.loop('earth' + u.id, () => ({ obj: r, t: 0, life: Infinity, follow: u, keep: () => u.buffs.some(b => b.kind === 'shield' && b.data?.soul === 'earth'), tick: (_k, t) => { r.rotation.y = t * 0.8; } })); break;
      }
      case 'waterSoul': { const u = e.u; const r = this.ring(70, 100, C.water, 0.6, 32); const until = e.until ?? W.time + 4;
        this.loop('water' + u.id, () => ({ obj: r, t: 0, life: Infinity, follow: u, keep: () => W.time < until, tick: (_k, t) => { r.position.y = 6 + ((t * 120) % 160); this.opa(r, 1 - ((t * 120) % 160) / 160); } })); break; }
      case 'airSoul': { const u = e.u; const r = this.ring(80, 96, C.air, 0.5, 20); const until = e.until ?? W.time + 6;
        this.loop('air' + u.id, () => ({ obj: r, t: 0, life: Infinity, follow: u, keep: () => W.time < until, tick: (_k, t) => { r.rotation.y = -t * 5; r.scale.setScalar(1 + 0.15 * Math.sin(t * 9)); } })); break; }
      case 'elderBurn': { const u = tg; const g = new THREE.Group(); const r = this.ring(55, 110, C.elder, 0.7, 24); const c = this.column(60, 180, C.elderHot, 0.35); g.add(r, c); const until = e.until ?? W.time + 3;
        this.loop('elderBurn' + u.id, () => ({ obj: g, t: 0, life: Infinity, follow: u, keep: () => W.time < until, tick: (_k, t) => { c.scale.y = 0.8 + 0.3 * Math.abs(Math.sin(t * 13)); r.rotation.y = t * 3; } })); break; }
      case 'elderExec': { const g = new THREE.Group(); const c = this.column(120, 900, C.elder, 0.8); const c2 = this.column(50, 900, 0xffffff, 0.9); const r = this.ring(30, 300, C.elder, 0.7, 64); g.add(c, c2, r); this.place(g, e.x, e.z);
        this.addFx({ obj: g, t: 0, life: 1.0, tick: k => { r.scale.setScalar(0.4 + 0.8 * k); c.scale.set(1 - 0.7 * k, 1, 1 - 0.7 * k); this.opa(g, k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85); } }); break; }
      case 'crabVoid': { // gameplay2 B6：虚空河蟹死亡 → 1.5 秒扩散到 n（1200）再保留 3 秒（只给击杀方看：看不到就不画，推断）
        if (!W.jungle?.voidPulses.some(p => p.x === e.x && p.z === e.z && p.team === this.myTeam())) break;
        const R = e.n ?? 1200; const g = new THREE.Group(); const edge = this.ring(R - 50, R, C.baron, 0.6, 128); const disc = new THREE.Mesh(new THREE.CircleGeometry(R, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x6a2cff, transparent: true, opacity: 0.1, depthWrite: false, depthTest: false, toneMapped: false, blending: THREE.AdditiveBlending })); disc.renderOrder = 6; g.add(disc, edge); this.place(g, e.x, e.z, 4);
        const life = Math.max(1.6, (e.until ?? W.time + 4.5) - W.time);
        this.addFx({ obj: g, t: 0, life, tick: (k, t) => { const sp = Math.min(1, t / 1.5); g.scale.setScalar(0.03 + 0.97 * sp); this.opa(g, t < 1.5 ? 1 : Math.max(0, 1 - (t - 1.5) / (life - 1.5)) * 0.7); } }); break;
      }
      case 'plantBlast': { const g = new THREE.Group(); const r = this.ring(20, 325, C.plantBlast, 0.5, 48); const c = this.column(90, 260, 0xffb070, 0.5); g.add(r, c); this.place(g, e.x, e.z);
        this.addFx({ obj: g, t: 0, life: 0.6, tick: k => { r.scale.setScalar(0.2 + 0.8 * k); c.scale.set(1 + k, 1 - 0.7 * k, 1 + k); this.opa(g, 1 - k); } }); this.note('plantBlast', e.n); break; }
      case 'plantHoney': { const r = this.ring(10, 150, C.plantHoney, 0.5, 32); this.place(r, e.x, e.z); this.addFx({ obj: r, t: 0, life: 0.45, tick: k => { r.scale.setScalar(0.3 + 0.7 * k); this.opa(r, 1 - k); } }); this.note('plantHoney', e.n); break; }
      case 'plantScryer': { // 花粉锥：攻击者 → 植物方向，长 1300、半角 30°（推断）
        const a = e.until ?? 0, L = 1300, H = Math.PI / 6, N = 16; const pos: number[] = []; const y0 = this.height(e.x, e.z) + 10; const P0 = this.toThree(e.x, y0, e.z);
        for (let i = 0; i < N; i++) { const a0 = a - H + (2 * H * i) / N, a1 = a - H + (2 * H * (i + 1)) / N; const p1 = this.toThree(e.x + Math.cos(a0) * L, y0, e.z + Math.sin(a0) * L), p2 = this.toThree(e.x + Math.cos(a1) * L, y0, e.z + Math.sin(a1) * L); pos.push(P0.x, P0.y, P0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z); }
        const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: C.plantScryer, transparent: true, opacity: 0.32, depthWrite: false, depthTest: false, side: THREE.DoubleSide, toneMapped: false, blending: THREE.AdditiveBlending })); m.renderOrder = 7;
        this.addFx({ obj: m, t: 0, life: 1.2, tick: k => { this.opa(m, k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85); } }); this.note('plantScryer', e.n); break; }
      case 'fruitEat': { const r = this.ring(10, 90, C.plantHoney, 0.7, 24); this.place(r, e.x, e.z); this.addFx({ obj: r, t: 0, life: 0.35, tick: k => { r.scale.setScalar(0.4 + 0.6 * k); this.opa(r, 1 - k); } }); this.note('fruitEat'); break; }
      case 'plantSpawn': case 'plantGrow': break; // 持续表现在 stepPlants 里按 W.plants 画
      case 'crabVoidborn': break; // 持续表现在 stepB5 里按 ai.voidborn 画
      case 'siegeSplash': { const r = this.ring(20, 200, C.fire, 0.45, 40); this.place(r, e.x, e.z); this.addFx({ obj: r, t: 0, life: 0.35, tick: k => { r.scale.setScalar(0.4 + 0.6 * k); this.opa(r, 1 - k); } }); break; }
    }
    this.note(e.ev, e.n);
  }
  private stepB5(W: World) {
    // 炼金龙魂：生命 < 50% 时绿环（持续状态，没有事件）
    const J = W.jungle;
    if (J) for (const u of W.units) {
      if (u.kind !== 'champion' || !u.alive || J.soul[u.team] !== 'chemtech' || u.hp >= u.maxHp * 0.5) continue;
      if (this.live(this.kk('chem', u.id))) continue;
      const r = this.ring(85, 115, C.chem, 0.6, 32);
      this.loop('chem' + u.id, () => ({ obj: r, t: 0, life: Infinity, follow: u, keep: () => J.soul[u.team] === 'chemtech' && u.hp < u.maxHp * 0.5, tick: (_k, t) => this.opa(r, 0.6 + 0.4 * Math.sin(t * 6)) }));
    }
    // gameplay2 B6：虚空河蟹脚下紫色光圈（原版换 Voidborn 模型 / 粒子，本机没有 → 占位）
    for (const u of W.units) if (u.kind === 'monster' && u.alive && u.ai?.voidborn) {
      if (this.live(this.kk('crabVoid', u.id))) continue;
      const g = new THREE.Group(); const r = this.ring(70, 105, 0x8a3cff, 0.6, 32); const r2 = this.ring(30, 45, 0xd09bff, 0.7, 5); g.add(r, r2);
      this.loop('crabVoid' + u.id, () => ({ obj: g, t: 0, life: Infinity, follow: u, keep: () => u.alive, tick: (_k, t) => { r2.rotation.y = t * 1.5; this.opa(g, 0.7 + 0.3 * Math.sin(t * 3)); } }));
    }
    // 强化回城：男爵之手持有者回城引导中 → 紫色地圈
    const R = W.recall;
    if (R?.active) for (const u of W.units) {
      const st = u.kind === 'champion' ? R.state(u) : null;
      if (!st || !u.alive || !u.buffs.some(b => b.kind === 'monster' && b.data?.type === 'baron')) continue;
      if (this.live(this.kk('bRecall', u.id))) continue;
      const g = new THREE.Group(); const r = this.ring(120, 175, C.baron, 0.6, 48); const r2 = this.ring(60, 80, C.baron, 0.8, 6); g.add(r, r2);
      this.loop('bRecall' + u.id, () => ({ obj: g, t: 0, life: Infinity, follow: u, keep: () => R.state(u) === st, tick: (_k, t) => { r2.rotation.y = t * 2; this.opa(g, 0.7 + 0.3 * Math.sin(t * 5)); } }));
    }
    // 强化小兵体型（Wiki：近战 / 炮车 +30%、超级兵 +15%）
    for (const u of W.units) if (u.kind === 'minion' && u.alive && u.ai?.baronEmp) { // 强化小兵脚下紫色光圈（原版 Baron 强化小兵有紫色光效；占位）
      const key = this.kk('bMin', u.id); if (this.live(key)) continue; // r3_aram_alloc：已有循环特效就跳过（不再每帧 new ring + 拼 key + 建 make 闭包）
      const r = this.ring(45, 70, C.baron, 0.55, 24);
      this.loop(key, () => ({ obj: r, t: 0, life: Infinity, follow: u, keep: () => !!u.ai?.baronEmp, tick: (_k, t) => this.opa(r, 0.7 + 0.3 * Math.sin(t * 4 + u.id)) }));
    }
    if (this.viewRoot) for (const u of W.units) {
      if (u.kind !== 'minion' && !(u.kind === 'monster' && u.ai?.sizeMul)) continue; const k = u.kind === 'monster' ? u.ai.sizeMul : u.ai?.baronEmp ? BARON_MIN_SCALE[u.sub] ?? 1 : 1; // gameplay2 B6：首轮河蟹体型 0.87
      if (k === 1 && !this.baseScale.has(u)) continue; const root = this.viewRoot(u); if (!root) continue;
      if (!this.baseScale.has(u)) this.baseScale.set(u, root.scale.clone()); const b = this.baseScale.get(u)!; root.scale.copy(b).multiplyScalar(k);
      if (k === 1 || !u.alive) this.baseScale.delete(u);
    }
  }
  // ---------------- B6 河蟹神龛 ----------------
  private teamColor(team: Team) { return team === this.myTeam() ? 0x46c8ff : 0xff4a4a; }
  private onShrine(e: Extract<GameEvent, { t: 'shrine' }>) {
    const c = this.teamColor(e.team); const r = this.ring(860, 900, c, 0.5, 96); const r2 = this.ring(20, 120, c, 0.6, 40); const g = new THREE.Group(); g.add(r, r2); this.place(g, e.x, e.z);
    this.addFx({ obj: g, t: 0, life: 1.4, tick: k => { r.scale.setScalar(0.08 + 0.92 * k); r2.scale.setScalar(1 + 2 * k); this.opa(g, k < 0.1 ? k / 0.1 : 1 - (k - 0.1) / 0.9); } });
    this.note('shrine');
  }
  private stepShrines(W: World) {
    const J = W.jungle; if (!J) return;
    for (const s of J.shrines) {
      const key = 'shrine' + s.camp + ':' + s.until.toFixed(2);
      if (this.loops.has(key) && this.fx.includes(this.loops.get(key)!)) continue;
      const c = this.teamColor(s.team); const g = new THREE.Group();
      const disc = new THREE.Mesh(new THREE.CircleGeometry(350, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.14, depthWrite: false, depthTest: false, toneMapped: false, blending: THREE.AdditiveBlending })); disc.renderOrder = 6;
      const edge = this.ring(330, 350, c, 0.6, 64); g.add(disc, edge);
      const arrows = new THREE.Group(); const ag = new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(0, 40), new THREE.Vector2(26, -14), new THREE.Vector2(0, 0), new THREE.Vector2(-26, -14)])).rotateX(-Math.PI / 2);
      for (let i = 0; i < 6; i++) { const a = new THREE.Mesh(ag, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.7, depthWrite: false, depthTest: false, side: THREE.DoubleSide, toneMapped: false, blending: THREE.AdditiveBlending })); const th = i / 6 * Math.PI * 2; a.position.set(Math.cos(th) * 240, 1, Math.sin(th) * 240); a.rotation.y = -th; a.renderOrder = 7; arrows.add(a); }
      g.add(arrows); this.place(g, s.x, s.z, 4); const ref = s;
      this.loops.set(key, this.addFx({ obj: g, t: 0, life: Infinity, keep: () => J.shrines.includes(ref) && W.time < ref.until, tick: (_k, t) => { arrows.rotation.y = -t * 0.9; const left = ref.until - W.time; this.opa(g, Math.min(1, Math.max(0, left / 5)) * (0.85 + 0.15 * Math.sin(t * 3))); } }));
    }
    for (const u of W.units) {
      if (u.kind !== 'champion' || !u.alive || !hasShrineMs(u)) continue; // r3_aram_alloc：buffs.some 闭包 → 循环（每个英雄每帧）
      if (this.live(this.kk('shrineMs', u.id))) continue;
      const r = this.ring(70, 95, 0x7ff0ff, 0.7, 24);
      this.loop('shrineMs' + u.id, () => ({ obj: r, t: 0, life: Infinity, follow: u, keep: () => u.buffs.some(b => b.kind === 'ms' && b.data?.shrine), tick: (_k, t) => { r.scale.setScalar(1 + 0.25 * ((t * 3) % 1)); this.opa(r, 1 - ((t * 3) % 1)); } }));
    }
  }
  // ---------------- B16 仙灵守卫台 ----------------
  private pads = new Map<string, { g: THREE.Group; lamps: THREE.Mesh[]; base: THREE.Mesh; born: number; lit: number }>();
  private padObj(x: number, z: number) {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CircleGeometry(95, 6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x24303a, transparent: true, opacity: 0.75, depthWrite: false, toneMapped: false })); base.renderOrder = 5;
    const snap = this.ring(70, 78, 0xffe7a0, 0.35, 32); const lamps: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) { const th = i / 4 * Math.PI * 2 + Math.PI / 4; const l = new THREE.Mesh(new THREE.SphereGeometry(12, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffe7a0, transparent: true, opacity: 0.7, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false })); l.position.set(Math.cos(th) * 80, 22, Math.sin(th) * 80); lamps.push(l); g.add(l); }
    g.add(base, snap); this.place(g, x, z, 3); return { g, lamps, base };
  }
  private onFaelight(ward: Unit, x: number, z: number, W: World) {
    if (ward.team !== this.myTeam() && !W.isVisibleTo(ward, this.myTeam())) return;
    const c = this.teamColor(ward.team); const r = this.ring(1060, 1100, c, 0.45, 128); this.place(r, x, z);
    if (ward.team === this.myTeam()) this.addFx({ obj: r, t: 0, life: 1.6, tick: k => { r.scale.setScalar(0.06 + 0.94 * k); this.opa(r, k < 0.1 ? k / 0.1 : 1 - (k - 0.1) / 0.9); } });
    this.note('faelight');
  }
  private padSeen = new Set<string>();
  private stepPads(W: World, dt: number) {
    const act = W.wards?.faePadsActive() ?? []; const seen = this.padSeen; seen.clear(); const T = W.time; // r3_aram_alloc：seen 复用，不再每帧 new Set
    for (const p of act) {
      const key = p[0] + ',' + p[1]; seen.add(key); let v = this.pads.get(key);
      if (!v) { const o = this.padObj(p[0], p[1]); this.ensureRoot().add(o.g); v = { ...o, born: this.pads.size >= 8 || T > 5 ? T : -99, lit: 0 }; this.pads.set(key, v); }
      // 插在这个守卫台上的超级守卫（我方的，或我方看得见的敌方）
      let wd: Unit | undefined; { const us = W.units; for (let q = 0; q < us.length; q++) { const o = us[q]; if (o.alive && o.kind === 'ward' && o.ai.faePad && o.ai.faePad[0] === p[0] && o.ai.faePad[1] === p[1] && (o.team === this.myTeam() || W.isVisibleTo(o, this.myTeam()))) { wd = o; break; } } } // find 闭包 → 循环（同条件、取第一个）
      v.lit += ((wd ? 1 : 0) - v.lit) * Math.min(1, dt * 6);
      const col = PAD_C1.set(0xffe7a0).lerp(PAD_C2.set(wd ? this.teamColor(wd.team) : 0xffe7a0), v.lit); // 模块级临时色，col 只在本圈内使用
      const pop = v.born < 0 ? 1 : Math.min(1, (T - v.born) / 1.2); v.g.scale.setScalar(0.3 + 0.7 * pop);
      for (let i = 0; i < 4; i++) { const m = v.lamps[i].material as THREE.MeshBasicMaterial; m.color.copy(col); m.opacity = (0.55 + 0.45 * v.lit) * pop * (0.85 + 0.15 * Math.sin(T * 2 + i)); v.lamps[i].position.y = 22 + 6 * Math.sin(T * 1.5 + i * 1.7); }
      (v.base.material as THREE.MeshBasicMaterial).color.set(0x24303a).lerp(col, 0.35 * v.lit);
    }
    for (const [k, v] of this.pads) if (!seen.has(k)) { v.g.removeFromParent(); this.pads.delete(k); }
  }
  // ---------------- gameplay2 B8 峡谷植物（占位几何体） ----------------
  private stepPlants(W: World) {
    const P = W.plants; if (!P) return; const me = this.myTeam();
    for (const u of P.plants) {
      if (!u.alive) continue; const type = u.ai.plant as string;
      if (this.live(this.kk('plant', u.id))) continue;
      const f = this.loop('plant' + u.id, () => {
        const g = new THREE.Group(); const stem = new THREE.Mesh(new THREE.CylinderGeometry(6, 10, 50, 6), this.mat('plantStem', 0x3f7f2a, 1)); stem.position.y = 25; g.add(stem);
        const bud = new THREE.Mesh(new THREE.SphereGeometry(30, 12, 8), this.mat('plantBud', C.plantBud, 1)); bud.position.y = 62; bud.name = 'bud'; g.add(bud);
        const col = type === 'blast' ? C.plantBlast : type === 'honey' ? C.plantHoney : C.plantScryer;
        const head = new THREE.Mesh(type === 'scryer' ? new THREE.ConeGeometry(42, 60, 8, 1, true) : new THREE.SphereGeometry(type === 'blast' ? 46 : 40, 14, 10), this.mat('plant_' + type, col, 0.95)); head.position.y = type === 'scryer' ? 85 : 75; if (type === 'scryer') head.rotation.x = Math.PI; head.name = 'head'; g.add(head);
        const base = this.ring(50, 80, col, 0.35, 24); base.name = 'base'; g.add(base);
        return { obj: g, t: 0, life: Infinity, follow: u, keep: () => u.alive, tick: (_k, t) => {
          const grown = !u.invuln; bud.visible = !grown; head.visible = grown; base.visible = grown; g.visible = u.visible[me] !== false;
          if (grown) head.scale.setScalar(1 + 0.05 * Math.sin(t * 3)); else bud.scale.setScalar(0.6 + 0.4 * Math.min(1, 1 - (u.ai.budUntil - W.time) / 60));
        } };
      }); void f;
    }
    for (const fr of P.fruits) {
      if (this.live(this.kk('fruit', fr.id))) continue;
      this.loop('fruit' + fr.id, () => { const m = new THREE.Mesh(new THREE.SphereGeometry(16, 10, 8), this.mat('fruit', C.plantHoney, 1)); const g = new THREE.Group(); m.position.y = 16; g.add(m); this.place(g, fr.x, fr.z, 0);
        return { obj: g, t: 0, life: Infinity, keep: () => P.fruits.includes(fr), tick: (_k, t) => { m.position.y = 16 + 4 * Math.sin(t * 4 + fr.id); } }; }); // 果子不按迷雾隐藏（推断）
    }
  }
  plantStats(W: World) { const P = W.plants; return P ? { plants: P.plants.filter(p => p.alive).map(p => ({ id: p.ai.spot, type: p.ai.plant, bud: p.invuln, x: Math.round(p.x), z: Math.round(p.z) })), fruits: P.fruits.length, loops: [...this.loops.keys()].filter(k => /^(plant|fruit)/.test(k) && this.fx.includes(this.loops.get(k)!)).length } : null; }
  padStats() { return [...this.pads.entries()].map(([k, v]) => ({ k, lit: +v.lit.toFixed(2) })); }
  private stepFx(dt: number) {
    if (!this.fx.length) return;
    this.fx = this.fx.filter(f => {
      f.t += dt; const alive = f.life === Infinity ? (f.keep?.() ?? false) && (!f.follow || f.follow.alive) : f.t < f.life;
      if (!alive) { f.obj.removeFromParent(); f.obj.traverse(o => { (o as THREE.Mesh).geometry?.dispose(); }); return false; }
      if (f.follow) this.place(f.obj, f.follow.x, f.follow.z, 6);
      f.tick(f.life === Infinity ? 0 : f.t / f.life, f.t); return true;
    });
  }

  update(W: World | null) {
    if (!W || !W.classic) return;
    const dt = this.lastT < 0 ? 0 : Math.max(0, Math.min(0.1, W.time - this.lastT)); this.lastT = W.time;
    this.stepPlates(W);
    this.stepB5(W);
    this.stepShrines(W);
    this.stepPads(W, dt);
    this.stepPlants(W);
    this.stepFx(dt);
  }
  /** 调试 / 截图读数 */
  /** 截图读数：单位场景根节点的体型（x 缩放） */
  sizeOf(u: Unit) { const r = this.viewRoot?.(u); return r ? +Math.abs(r.scale.y).toFixed(3) : null; }
  stats() { return { turrets: [...this.turrets.entries()].map(([u, v]) => ({ id: u.id, sub: u.sub, team: u.team, shown: v.shown, ring: v.ring.visible })), fx: this.fx.length, loops: [...this.loops.keys()].filter(k => this.fx.includes(this.loops.get(k)!)) }; }
  clear() {
    // r3 回大厅泄漏（M-6）：守卫台（pads）只摘节点没释放几何（底座 / 吸附圈 / 4 盏灯 ×N 个台）；一次性 / 持续特效（fx：圈、柱、线、箭头）的材质也一起释放。
    // 共享材质缓存（this.mats，patchFogDim 打过补丁的）不 dispose——它们跨局复用；每个塔的堡垒金环材质（'bulwark'+id）按单位建的，随塔释放并从缓存删掉
    const own = (o: THREE.Object3D) => o.traverse(x => { const m = x as THREE.Mesh; m.geometry?.dispose(); const mt = m.material as THREE.Material | THREE.Material[] | undefined; if (mt) for (const k of Array.isArray(mt) ? mt : [mt]) if (![...this.mats.values()].includes(k)) k.dispose(); });
    for (const v of this.turrets.values()) { v.g.removeFromParent(); v.g.traverse(o => (o as THREE.Mesh).geometry?.dispose()); } this.turrets.clear();
    for (const k of [...this.mats.keys()]) if (k.startsWith('bulwark')) { this.mats.get(k)!.dispose(); this.mats.delete(k); }
    for (const v of this.pads.values()) { v.g.removeFromParent(); own(v.g); } this.pads.clear();
    for (const f of this.fx) { f.obj.removeFromParent(); own(f.obj); } this.fx = []; this.loops.clear(); this.baseScale.clear();
    this.root?.removeFromParent(); this.root = null; this.lastT = -1; this.log = [];
  }
}
