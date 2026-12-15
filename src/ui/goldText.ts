import type * as THREE from 'three';
import { type UiLayer, type Screen } from './ui';
import { FloatingTextLayer, FT_TYPES } from './floatingText';

/**
 * 原版 UX/FloatingText/Types/Gold 飘字（见 /workspace/share/aram3d/M5/gold_text/gold_assets_inventory.md）。
 * 只做表现，不改模拟。参数除合并窗口外均来自 wad；颜色字节顺序与合并窗口见文件头注释。
 *
 * gap #1：渲染改由通用飘字层 src/ui/floatingText.ts 完成，Gold 是 config/floating_text.json 里的一种类型（参数与原来逐项相同，行为不变）。
 * GoldFloater 保留原来的接口；layer 也给战斗飘字（src/ui/combatText.ts）共用，update / clear 一起处理。
 *
 * 颜色：bin 存 BGRA，按对照解释为 RGB(253,210,46) / 描边 RGB(70,54,0)（推断，清单已标明）。
 * 合并：类型带 combinableNumberFormat，但未写合并窗口；实现为仍处于 decayDelay（0.7s）内的已有飘字与新获得合并，并刷新计时。
 * 运动轴向：wad 未写 Y 的正方向。若速度 300 与力 550 同向朝上，0.7s 时位移约 385px，720p 画面里淡出时已飞出视野。
 * 对照原版「在单位上方升起并淡出、不飞出屏幕」，把 continualForceY 当作与初速相反的重力（初速向上、力向下）。此项为推断。
 */
export const GOLD = FT_TYPES.Gold;
export const FONT_GOLD = GOLD.font;
/** 原版 zh_cn 用 FZDHTK；金币格式是 +数字，一般走 Spiegel-Bold。有非拉丁字符时用它，不改用其它字体顶替。 */
export const FONT_GOLD_CJK = GOLD.fontCjk!;

export class GoldFloater {
  readonly layer: FloatingTextLayer;
  constructor(ui: UiLayer, screen: Screen) {
    // 预热 Spiegel-Bold，避免第一帧文字还没 SDF 好
    this.layer = new FloatingTextLayer(ui, screen, [{ font: FONT_GOLD, size: GOLD.size }]);
  }
  /** 玩家自己获得金币时调用。同一段 decayDelay 内的多次获得合并成一个数字。 */
  push(amount: number, x: number, z: number, y: number, now: number) { this.layer.push('Gold', GOLD, amount, x, z, y, now); }
  update(now: number, camera: THREE.Camera, width: number, height: number) { this.layer.update(now, camera, width, height); }
  clear() { this.layer.clear(); }
}
