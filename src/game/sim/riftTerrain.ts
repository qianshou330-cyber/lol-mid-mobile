/**
 * gaps B9（只峡谷）：元素峡谷地形。第 2 条元素龙（两队合计）被击杀时锁定元素（jungle.dragonSeq[2]），
 * 过渡时间（Map11.bin VisibilityFlagDefines.TransitionTime，wad 读数）结束时把该元素的导航变化写进本局导航格。
 *
 * 导航变化来源（rules.riftTerrain.navdelta，tools/convert/convert_map_layers.ts 生成，不进 git）：
 *   source = 'ngrid_overlay'：原版 NavGrid_<元素>_SEASONAL.ngrid_overlay（本地暂无，解析器待写）；
 *   source = 'navmeshmask'：第 2 阶段，CommunityDragon 寻路遮罩图按导航格取样（山脉默认用它；炼狱只在 infernal 开关打开时用 fire_layer）；
 *   source = 'projection'：退路——把变体网格投影到导航格（山脉岩石 → 墙、海洋新草丛 → 草丛），精度见 gaps/b9/phase1/README.md。
 * 加墙 / 加草丛；被元素层隐藏的旧岩壁让出的格（open）放开（推断：只加不拆会封死龙坑）。墙格高度 = 投影的岩石顶高（视野 LOS 用），放开格高度 = 周围地面。
 * 站在新墙里的单位用 nav.nearestWalkable 推到最近可走格；路径穿过新墙的单位用 nav.findPath 重算（只调用，不改移动 / 碰撞代码）。
 * 本局导航格是 World 构造时拷贝的一份（峡谷），不碰地图渲染的那份。
 * 确定性：不用随机数、不用三角 / 指数函数；状态（元素 / 触发时刻 / 已应用 / 改动格数）进 stateHash。
 */
import { NAV_WALL } from '../../assets/model';
import type { World, Team } from './world';
import { RiftElements } from './riftElements'; // 第 2 阶段：云风带 / 海克斯门 / 化学科技植物

/** wad：Map11 LevelScript dragonsToTerrainChange = 2 */
export const DRAGONS_TO_TERRAIN_CHANGE = 2;
/** wad：Map11.bin VisibilityFlagDefines.TransitionTime（秒），按 jungle.ts 的元素名；hextech / chemtech 无此字段 = 0 */
export const RIFT_TRANSITION: Record<string, number> = { fire: 8, earth: 8, water: 9, air: 4.5, hextech: 0, chemtech: 0 };

export interface NavDeltaElem { source: 'ngrid_overlay' | 'projection' | 'navmeshmask'; wall: number[]; wallTop?: number[]; brush: number[]; open?: number[]; openH?: number[] }
export interface RiftTerrainRules {
  navdelta?: { navgrid: { width: number; height: number; cellSize: number }; elements: Record<string, NavDeltaElem> };
  /** 调试 / 测试：强制在第 forceAt 秒锁定元素（?riftforce=earth&riftat=5；headless 参数 rift=earth riftat=5） */
  force?: string; forceAt?: number;
  /** 第 2 阶段：炼狱残留层开关（默认关）。开 = 炼狱用 navdelta.elements.fire_layer（navmeshmaskinfernal.png 取的格）；关 = 一格不改（德邦：墙不改）。?riftinfernal=1 */
  infernal?: boolean;
  /** 第 2 阶段：山脉导航来源，默认 = navdelta.elements.earth（遮罩图 navmeshmaskmountain.png）；'projection' = 退路 earth_projection（第 1 阶段网格投影） */
  earthNav?: 'mask' | 'projection';
}

export class RiftTerrain {
  element: string | null = null;
  at = -1; applyAt = -1; applied = false; cellsChanged = 0; pushed = 0; repathed = 0;
  /** 第 2 阶段：元素玩法（地形生效后按元素开启） */
  readonly fx: RiftElements;
  constructor(private w: World, readonly R: RiftTerrainRules = {}) { this.fx = new RiftElements(w); }

  /** jungle.ts「龙被杀」处调用（一行） */
  onDragon(dragons: Record<Team, string[]>, seq: string[]) {
    if (this.element || dragons[100].length + dragons[200].length < DRAGONS_TO_TERRAIN_CHANGE) return;
    this.lock(seq[DRAGONS_TO_TERRAIN_CHANGE] ?? seq[seq.length - 1]);
  }
  lock(el: string) {
    if (this.element) return; const w = this.w;
    this.element = el; this.at = w.time; this.applyAt = w.time + (RIFT_TRANSITION[el] ?? 0);
    w.events.push({ t: 'riftTerrain', element: el, phase: 'start', duration: RIFT_TRANSITION[el] ?? 0, cells: 0 });
  }
  step() {
    const R = this.R, w = this.w;
    if (!this.element && R.force && w.time >= (R.forceAt ?? 0)) this.lock(R.force);
    if (this.element && !this.applied && w.time >= this.applyAt) this.apply();
    if (this.applied) { if (!this.fx.started) this.fx.start(this.element!); this.fx.step(); }
  }
  private apply() {
    const w = this.w, nav = w.nav, el = this.element!; this.applied = true;
    const d = this.R.navdelta;
    const key = el === 'fire' ? (this.R.infernal ? 'fire_layer' : 'fire') : el === 'earth' && this.R.earthNav === 'projection' ? 'earth_projection' : el;
    const e = d?.elements[key] ?? (el === 'earth' ? d?.elements.earth_projection : undefined);
    if (e && d!.navgrid.width === nav.h.width && d!.navgrid.height === nav.h.height) {
      const F = nav.flags, H = nav.heights;
      e.wall.forEach((i, k) => { if (F[i] & NAV_WALL) return; F[i] = (F[i] | NAV_WALL) & ~1; H[i] = e.wallTop?.[k] ?? H[i]; this.cellsChanged++; });
      e.open?.forEach((i, k) => { if (!(F[i] & NAV_WALL)) return; F[i] &= ~NAV_WALL; H[i] = e.openH?.[k] ?? H[i]; this.cellsChanged++; }); // 被元素层换掉的旧岩壁让出的格
      for (const i of e.brush) { if ((F[i] & NAV_WALL) || (F[i] & 1)) continue; F[i] |= 1; this.cellsChanged++; }
      if (this.cellsChanged) {
        nav.rev++; // r3_wall_slide2：贴墙轮廓按 rev 重建
        this.rebuildBrushId();
        for (let _i1 = 0, _a1 = w.units; _i1 < _a1.length; _i1++) { const u = _a1[_i1];
          if (!u.alive || u.isStructure || u.kind === 'ward') continue;
          if (!nav.walkable(u.x, u.z)) { const ci = nav.nearestWalkable(u.x, u.z); if (ci >= 0) { const [x, z] = nav.center(ci); u.x = x; u.z = z; this.pushed++; } }
          if (u.path.length) {
            let ok = nav.lineWalkable(u.x, u.z, u.path[0][0], u.path[0][1]);
            for (let k = 1; ok && k < u.path.length; k++) ok = nav.lineWalkable(u.path[k - 1][0], u.path[k - 1][1], u.path[k][0], u.path[k][1]);
            if (!ok) { const t = u.path[u.path.length - 1]; const p = nav.findPath(u.x, u.z, t[0], t[1]); u.path = p ? p.slice(1) : []; if (u.dest) u.dest = u.path.length ? u.path[u.path.length - 1] : null; this.repathed++; }
          }
        }
      }
    }
    w.events.push({ t: 'riftTerrain', element: el, phase: 'applied', duration: 0, cells: this.cellsChanged });
  }
  /** 与 World 构造时同一算法（4 邻接草丛连通块编号） */
  private rebuildBrushId() {
    const nav = this.w.nav, N = nav.flags.length, W = nav.h.width, B = this.w.brushId; B.fill(-1); let rid = 0;
    for (let i = 0; i < N; i++) { if (B[i] >= 0 || !(nav.flags[i] & 1)) continue; const q = [i]; B[i] = rid;
      while (q.length) { const j = q.pop()!; for (const k of [j - 1, j + 1, j - W, j + W]) if (k >= 0 && k < N && B[k] < 0 && (nav.flags[k] & 1)) { B[k] = rid; q.push(k); } } rid++; }
  }
}
