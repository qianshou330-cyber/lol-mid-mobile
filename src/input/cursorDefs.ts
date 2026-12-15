/**
 * 原版鼠标指针定义（gap #7）：UI.wad `ux/hud/globals` 的 `UX/HUD/Globals/CursorConfig`（map12.bin ARAM mCursorConfig 指向它）。
 * 贴图 UI.wad `assets/ux/cursors/*.tga`，由 tools/convert/cursors_png.ts 转成 /riot/ux/cursors/<名>.png；热点 mHotSpot 原样照抄。
 * 状态名与列表下标的对应关系 bin 里没写（只有顺序），按贴图名对应，属推断，见 README「未核实」。
 *  - mSingleContextCursors[0] Hand1 (9,9) = 普通；[3] SingleTargetEnemyCannoyAttack (2,2) = 敌方不可攻击；[4] HoverShop (24,26) = 商店
 *  - mTeamContextCursors[0] = 悬停单位：HoverEnemy (2,2) / HoverFriendly (3,3) / HoverEnemy (2,2)（第三项推断为中立）
 *  - mTeamContextCursors[1] = 选目标（攻击移动 / 指向技能）：SingleTarget (23,24) / SingleTargetAlly (23,23) / SingleTargetEnemy (23,24)
 */
export type CursorState = 'normal' | 'hoverEnemy' | 'hoverFriendly' | 'cannotAttack' | 'shop' | 'target' | 'targetAlly' | 'targetEnemy';
export const CURSORS: Record<CursorState, { file: string; hot: [number, number] }> = {
  normal: { file: 'hand1', hot: [9, 9] },
  hoverEnemy: { file: 'hoverenemy', hot: [2, 2] },
  hoverFriendly: { file: 'hoverfriendly', hot: [3, 3] },
  cannotAttack: { file: 'singletargetenemycannoyattack', hot: [2, 2] },
  shop: { file: 'hovershop', hot: [24, 26] },
  target: { file: 'singletarget', hot: [23, 24] },
  targetAlly: { file: 'singletargetally', hot: [23, 23] },
  targetEnemy: { file: 'singletargetenemy', hot: [23, 24] },
};
/** 转换脚本要转的文件（CursorConfig 引用的普通版；色盲版 / TCO 版 / upscaled 版暂不用） */
export const CURSOR_FILES = ['hand1', 'hand2', 'hoverenemy', 'hoverfriendly', 'hovershop', 'singletarget', 'singletargetally', 'singletargetenemy', 'singletargetenemycannoyattack'];
export const CURSOR_URL = (f: string) => `/riot/ux/cursors/${f}.png`;
