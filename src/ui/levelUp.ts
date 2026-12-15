import { Button, type UiLayer } from './ui';
import type { World, Unit } from '../game/sim/world';

/**
 * gap #2 手动加点：技能图标上方的原版加点按钮 + Ctrl+Q/W/E/R。
 * - 键位：Map12 maps/modespecificdata/aram.bin 的 evtLevelSpell1-4 = [Ctrl][q] / [Ctrl][w] / [Ctrl][e] / [Ctrl][r]。
 * - 贴图：UI.wad playerframe/uibase LevelUp{0-3}_Button{Default,Hover,Clicked,Disabled}，clarity_hudatlas.tex 子区域（tools/convert/levelup_png.ts 裁出）。
 * - 布局：同一 uibase 里按钮 58×56 位于技能图标（Ability*_IconLoc 64×64）正上方，两者水平中心差 1px、按钮底边离图标顶边 3px；按我们 56px 的图标等比缩放（×56/64）。
 * - 规则（能不能点）用模拟里已有的 World.canRank（R 6/11/16 级，基础技能等级 ≤ ⌈等级/2⌉ 且 ≤5，大招 ≤3），加点本身是 World.rankUp（与 AI 共用；联机第 ② 步起玩家加点经指令 rank 执行）。
 * 加点音效：hudSound 按技能等级变化播 Play_sfx_hud_base_spell_levelup（键盘、按钮同一条路径）。
 */
export const LEVELUP_TEX = { normal: '/riot/ux/levelup/default.png', hover: '/riot/ux/levelup/hover.png', pressed: '/riot/ux/levelup/clicked.png', disabled: '/riot/ux/levelup/disabled.png' };
/** aram.bin evtLevelSpell1-4 */
export const LEVELUP_KEYS: Record<string, number> = { q: 0, w: 1, e: 2, r: 3 };
const K = 56 / 64; // 原版图标 64px → 我们 56px
const BTN_W = 58 * K, BTN_H = 56 * K, DX = (547 - 545) * K, GAP = (1054 - (995 + 56)) * K;

export class LevelUpButtons {
  private btns: Button[] = [];
  constructor(private ui: UiLayer, private onRank: (i: number) => void) {}
  /** slots：四个技能图标的左上角（图标 56×56）；在 scrHud.build 里调用 */
  build(slots: { x: number; y: number }[]) {
    this.btns = slots.map((s, i) => {
      const b = new Button(this.ui, { x: s.x + DX, y: s.y - GAP - BTN_H, w: BTN_W, h: BTN_H }, '', () => this.onRank(i), { skin: LEVELUP_TEX, snd: null, z: 8 });
      b.setVisible(false); return b;
    });
  }
  /** 每帧：只有手动加点、有剩余技能点、且该技能当前能升级时才显示（原版只在可加点的技能上出现按钮） */
  update(W: World, P: Unit) {
    for (let i = 0; i < this.btns.length; i++) { const b = this.btns[i]; const on = P.manualLevel && P.points > 0 && W.canRank(P, i); if (b.visible !== on) { b.setVisible(on); b.hover = false; b.refresh(); } } // r3_aram_alloc：forEach 闭包改下标循环
  }
  /** keydown：Ctrl+Q/W/E/R 加点（返回 true 表示已处理，不再当作施法） */
  key(e: KeyboardEvent, P: Unit, rank: (i: number) => void) { // 联机第 ② 步：加点改成发指令（rank 回调 → gameApp.order('rank')），这里不再直接改模拟
    if (!e.ctrlKey || e.altKey || e.metaKey) return false; const i = LEVELUP_KEYS[e.key.toLowerCase()]; if (i === undefined) return false;
    e.preventDefault(); if (P.manualLevel) rank(i); return true;
  }
}
