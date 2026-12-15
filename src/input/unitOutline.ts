// gap #7 悬停 / 选中描边的输入：鼠标下的单位 = hover，左键点中的单位 = selected，右键攻击单位 = 交互脉冲（mInteraction*）。
// 只调用 src/render/outline.ts 的 setOutline / pulseOutline / clearOutline；渲染在 gameApp 的一处挂接（OutlinePass.render）。
import type { World, Unit } from '../game/sim/world';
import { setOutlineOne, pulseOutline, clearOutline } from '../render/outline';
import CFG from '../../config/outline.json';

export interface UnitOutlineDeps { world: () => World; player: () => Unit; team: number; unitAt: (px: number, py: number) => Unit | null; mouse: () => [number, number]; uiBlock?: () => boolean }
const PULSE = CFG.wad.mInteractionTimes[CFG.wad.mInteractionTimes.length - 1];

export class UnitOutlineInput {
  hover: Unit | null = null; selected: Unit | null = null;
  private pulses = new Map<number, number>(); private shown = new Set<number>();
  private want = new Map<number, 'hover' | 'selected'>(); private shown2 = new Set<number>(); // r3_aram_alloc：update 的 want / shown 复用，不再每帧 new Map + new Set
  constructor(private d: UnitOutlineDeps) {}
  private ok(u: Unit | null): u is Unit { return !!u && u.alive && this.d.world().isVisibleTo(u, this.d.team as any); }
  /** 左键：点中单位 = 选中，点地面 = 取消选中（未核实：原版点地面是否取消选中）。不吃事件（拖镜头照常） */
  pointerDown(e: PointerEvent) { if (e.button !== 0) return; const [x, y] = [e.clientX, e.clientY]; this.selected = this.d.unitAt(x, y); }
  /** 右键攻击某单位：交互脉冲 */
  attacked(u: Unit) { if (!CFG.interactionOnAttack.value) return; this.pulses.set(u.id, this.d.world().time); pulseOutline(u.id); }
  update() {
    const ms = this.d.mouse(), mx = ms[0], my = ms[1]; const W = this.d.world();
    this.hover = this.d.uiBlock?.() ? null : this.d.unitAt(mx, my);
    if (this.selected && !this.selected.alive) this.selected = null;
    const want = this.want; want.clear();
    for (const [id, t] of this.pulses) { if (W.time - t > PULSE + 0.05) this.pulses.delete(id); else want.set(id, 'selected'); }
    if (this.ok(this.selected)) want.set(this.selected.id, 'selected');
    if (this.ok(this.hover)) want.set(this.hover.id, 'hover'); // 悬停优先
    for (const id of this.shown) if (!want.has(id)) setOutlineOne(id, 'none');
    for (const [id, k] of want) setOutlineOne(id, k);
    const nx = this.shown2; nx.clear(); for (const id of want.keys()) nx.add(id); this.shown2 = this.shown; this.shown = nx;
  }
  clear() { this.hover = this.selected = null; this.pulses.clear(); this.shown.clear(); clearOutline(); }
}
