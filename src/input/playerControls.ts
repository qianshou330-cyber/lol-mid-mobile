import type { World, Unit } from '../game/sim/world';
import CFG from '../../config/controls.json';
import type { GameCursor } from './cursor';
import { q, type CmdArgs, type CmdType, type CmdResult } from '../game/sim/commands';

/**
 * 玩家操作（gap #7）：攻击移动、原地不动、原版指针状态。只在输入层给玩家下指令，不改模拟。
 * 联机第 ② 步：指令经 deps.order 进指令队列（move / attack 带 am=1、hold），由队列在 tick 开头执行（commands.ts）；
 * 单机延迟 0 时立即执行、回调同步触发，行为和改造前逐条相同。以后联机有延迟时，指令在路上（inFlight）期间不重复下单。
 *
 * 键位：Map12 maps/modespecificdata/aram.bin
 *  - evtPlayerAttackMove = [a],[x]：进入攻击移动选择（之后左键选地点或目标；右键 / Esc / S 取消）
 *  - evtPlayerAttackMoveClick = [Shift][Button 2]：直接以鼠标位置作为选择点
 *  - evtPlayerHoldPosition = [j]：原地不动（注意原版 aram.bin 绑的是 J，不是 H；H 是 evtPlayerPingAreaIsWarded）
 *  - evtPlayerStopPosition = [s]：停止（gameApp 原有）
 *
 * 攻击移动规则（League Wiki「Basic attack / Attack-move」与 V5.9「Attack Move on Cursor」，默认开启；常量见 config/controls.json）：
 *  - 左键点到敌方单位：直接攻击它（同普通攻击指令，不扫描）。
 *  - 点地面：先按「指针附近」规则找——离点击点 ≤ cursorRadius(250)，且离英雄 ≤ 攻击距离 + rangeSlack(50) 的敌人里离点击点最近的；
 *    找不到就取英雄索敌范围（acquisitionRange，英雄 bin 读数）内离英雄最近的；都没有就走向点击点，途中持续扫描（离英雄最近）。
 *  - 目标死亡 / 丢失视野后继续走向原地点并重新扫描；到达后结束。玩家另下指令（右键、S、小地图右键、施法）即取消。
 * 原地不动（规则见 README，部分未核实）：J 按下即停止一切移动和攻击；按住期间不自动索敌（Wiki：按住 hold 键暂时关闭自动攻击）；
 *  松开后保持原地，只攻击进入攻击距离的敌人，不追击（目标离开攻击距离就放掉）；任何新的移动 / 攻击指令解除。
 */
type Mode = 'none' | 'armed' | 'amove' | 'hold';
export interface ControlDeps {
  world: () => World; player: () => Unit; team: number;
  unitAt: (px: number, py: number, enemyOnly: boolean) => Unit | null;
  ground: (px: number, py: number) => [number, number];
  /** 指针在界面面板上（如商店打开）时显示普通指针 */
  uiBlock: () => boolean;
  /** 联机第 ② 步：发指令（gameApp.order）；cb 在指令执行后调用（单机立即执行时同步调用） */
  order: <T extends CmdType>(type: T, args: CmdArgs[T], cb?: (r: CmdResult) => void) => CmdResult;
  /** 本机还有没执行的指令（单机恒为 false） */
  inFlight: () => boolean;
}
const ACQ = (CFG as any).acquisitionRange as Record<string, number>; const AMC = (CFG as any).attackMoveOnCursor as { cursorRadius: number; rangeSlack: number };

export class PlayerControls {
  mode: Mode = 'none';
  private dest: [number, number] | null = null; private myDest: unknown = null; private myTarget: Unit | null = null; private holdKey = false; private moving = false;
  private mouse: [number, number] = [0, 0];
  constructor(private d: ControlDeps, private cursor: GameCursor) {}

  acquisition(u: Unit) { return ACQ[(u.def?.id ?? '').toLowerCase()] ?? u.range; }
  private enemies(W: World, P: Unit) { return W.units.filter(u => u.alive && u.team !== P.team && u.targetable !== false && (!u.isStructure || u.targetable) && !u.invuln && W.isVisibleTo(u, P.team as any)); }
  private holdSent = false;
  // 原来是 W.cmdAttack / W.cmdMove 后立刻记下 P.target / P.dest；现在在指令执行后的回调里记（单机同步，时机相同）
  private attack(_W: World, P: Unit, t: Unit) { this.moving = false; this.d.order('attack', { target: t.id, am: 1 }, () => { this.myTarget = P.target; }); }
  private move(_W: World, P: Unit, x: number, z: number) { this.myTarget = null; this.moving = true; this.d.order('move', { x: q(x), z: q(z), am: 1 }, () => { this.myDest = P.dest; }); }
  cancel() { const P = this.d.player(); if (P && (P.holdPos || this.holdSent)) { this.holdSent = false; this.d.order('hold', { on: false }); } /* 原来直接 P.holdPos = false；只在确实处于原地不动时才发指令，免得每次右键都多一条 */ if (this.mode !== 'none') { this.mode = 'none'; this.dest = null; this.myTarget = null; this.myDest = null; this.moving = false; this.refresh(); } }

  /** keydown：返回 true 表示已处理（gameApp 不再继续） */
  key(e: KeyboardEvent): boolean {
    const k = e.key.toLowerCase(); if (e.ctrlKey || e.altKey || e.metaKey) return false; const P = this.d.player(); if (!P.alive || !P.controlled) return false;
    if (k === 'a' || k === 'x') { this.mode = 'armed'; this.refresh(); return true; }
    if (k === 'j') { if (!e.repeat) { this.holdSent = true; this.d.order('hold', { on: true }); this.mode = 'hold'; this.holdKey = true; this.dest = null; this.myTarget = null; this.refresh(); } return true; }
    if (k === 's' || k === 'escape') { if (this.mode === 'armed' || k === 's') this.cancel(); return false; } // S 照旧交给 gameApp 停止
    if (['q', 'w', 'e', 'r'].includes(k) && this.mode !== 'hold') this.cancel(); // 施法取消攻击移动（未核实）
    return false;
  }
  keyup(e: KeyboardEvent) { if (e.key.toLowerCase() === 'j') this.holdKey = false; }

  /** pointerdown（不含小地图）：返回 true 表示已处理 */
  pointerDown(e: PointerEvent): boolean {
    const P = this.d.player(); if (!P.alive || !P.controlled) return false;
    if (e.button === 2 && e.shiftKey) { this.attackMoveAt(e.clientX, e.clientY); return true; } // evtPlayerAttackMoveClick
    if (e.button === 2) { this.cancel(); return false; } // 普通右键：交给 gameApp 原有的移动 / 攻击
    if (e.button === 0 && this.mode === 'armed') { this.attackMoveAt(e.clientX, e.clientY); return true; }
    return false;
  }
  attackMoveAt(px: number, py: number) {
    const W = this.d.world(), P = this.d.player();
    const hit = this.d.unitAt(px, py, true);
    if (hit && hit.targetable !== false && (!hit.isStructure || hit.targetable)) { this.attack(W, P, hit); this.mode = 'none'; this.refresh(); return; } // 选中目标：直接攻击
    const [x, z] = this.d.ground(px, py); this.dest = [x, z]; this.mode = 'amove';
    const es = this.enemies(W, P);
    const near = es.filter(u => Math.hypot(u.x - x, u.z - z) <= AMC.cursorRadius && Math.hypot(u.x - P.x, u.z - P.z) <= P.range + P.gameplayRadius + u.gameplayRadius + AMC.rangeSlack) // round3 P2（策划签字 spec_1to1.md §10-8）：与普攻边缘距同公式 range + 己 gameplayRadius + 目标 gameplayRadius，去掉 0.5 系数，rangeSlack 照旧
      .sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
    const t = near ?? this.scan(W, P, es);
    if (t) this.attack(W, P, t); else this.move(W, P, x, z);
    this.refresh();
  }
  private scan(W: World, P: Unit, es = this.enemies(W, P)) {
    const A = this.acquisition(P);
    return es.filter(u => Math.hypot(u.x - P.x, u.z - P.z) <= A + u.gameplayRadius).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0] ?? null;
  }

  /** 每帧（HUD 更新处）调用：推进攻击移动 / 原地不动，更新指针 */
  update() {
    const W = this.d.world(), P = this.d.player(); if (!W || !P) return;
    if (!P.alive || !P.controlled) { if (this.mode !== 'none') this.cancel(); }
    // 玩家另下了指令（gameApp 的右键 / 小地图 / 施法）→ 取消
    if (this.d.inFlight()) { this.refresh(); return; } // 自己的指令还没执行：不判断、不重复下单（单机不会发生）
    if (this.mode === 'amove' || this.mode === 'hold') {
      const foreign = P.pending || (P.target && P.target !== this.myTarget) || (P.dest && P.dest !== this.myDest);
      if (foreign) this.cancel();
    }
    if (this.mode === 'amove' && this.dest) {
      if (!P.target) {
        const t = this.scan(W, P);
        if (t) this.attack(W, P, t);
        else if (!this.moving) this.move(W, P, this.dest[0], this.dest[1]); // 打完 / 丢目标 → 继续走向原地点
        else if (!P.dest && !P.path.length) this.cancel(); // 到达
      }
    }
    if (this.mode === 'hold') {
      if (!P.target && !this.holdKey) { const t = this.enemies(W, P).filter(u => W.inRange(P, u)).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0]; if (t) this.attack(W, P, t); }
    }
    this.refresh();
  }
  mouseAt(px: number, py: number) { this.mouse = [px, py]; }
  /** 指针状态：选目标模式用 SingleTarget 系列；平时悬停敌方 / 友方 */
  private refresh() {
    const P = this.d.player(); if (!P) return;
    if (this.d.uiBlock()) { this.cursor.set('normal'); return; }
    const u = this.d.unitAt(this.mouse[0], this.mouse[1], false); const enemy = u && u.team !== P.team ? u : null; const ally = u && u.team === P.team && u !== P ? u : null;
    const targetable = enemy && enemy.targetable !== false && (!enemy.isStructure || enemy.targetable);
    if (this.mode === 'armed') this.cursor.set(enemy ? (targetable ? 'targetEnemy' : 'cannotAttack') : ally ? 'targetAlly' : 'target');
    else this.cursor.set(enemy ? (targetable ? 'hoverEnemy' : 'cannotAttack') : ally ? 'hoverFriendly' : 'normal');
  }
}
