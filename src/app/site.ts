/**
 * 部署第 ① 步：生产版开关。只有 vite.prod.config.ts 定义 __SITE__ = true；本地 dev（vite.config.ts / .gap_assets 配置）没有定义，这里为 false，行为不变。
 * 生产版只打包大乱斗（map12）素材：固定 map12、隐藏峡谷模式切换、不构造峡谷专属的 JungleAura / WardFx、不显示带 LoL 字样的标志。
 * 只影响界面 / 渲染层，不碰 src/game/sim。
 */
export const SITE: boolean = typeof __SITE__ !== 'undefined' && __SITE__;
/**
 * 峡谷手机版 B1（程序2）：生产包是否带峡谷。只有构建配置定义 __SITE_RIFT__ = true 才打开（目前 vite.prod.config.ts 没定义 → false，生产站点行为不变）。
 * NO_RIFT = 生产包且没带峡谷：固定 map12、隐藏模式切换、不构造 JungleAura / WardFx（即原来写 SITE 的那 5 处）。本地 dev 下 SITE=false → NO_RIFT=false，行为不变。
 * 手机判断不在这里：手机进峡谷时 loader.ts 按画质档（maxTextureSize() > 0）读 riot_m512 降级贴图、分段读 map.bin。
 */
export const SITE_RIFT: boolean = typeof __SITE_RIFT__ !== 'undefined' && !!__SITE_RIFT__;
export const NO_RIFT: boolean = SITE && !SITE_RIFT;
