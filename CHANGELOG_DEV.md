# 开发者技术更新与修复记录（Developer Changelog）

> **仓库维护规范**：本仓库实行**双更新日志 + 实测截图制度**。每次功能迭代、Bug 修复或资源同步推送前，必须将自动化/实机验收截图压缩保存至 `docs/releases/vX.Y.Z/*.jpg`，并同步更新且嵌入以下两份文档：
> - 面向程序员：[CHANGELOG_DEV.md](./CHANGELOG_DEV.md)（架构变更、文件清单、根因分析、渲染/协议/性能细节、自动化验收数据与修复前后对比/技术实测截图）
> - 面向玩家：[PATCH_NOTES_PLAYER.md](./PATCH_NOTES_PLAYER.md)（通俗易懂的版本公告，每次明确分栏写清「新增了什么 / 改进了什么 / 修复了什么」并附实机效果图，不含代码术语）

---

## [v2.8.0] - 2026-11-29
**主题：全链路 9 大系统旗舰级精修与手感/演出跃升（M0 全出血 `#070e1a` 与 59px 灵动岛安全区统一 / M1 零黑屏 4 阶段真数据预载器 / M2 全流程自由分路选择与 P2P 实时换路 / M3 选人英雄头像 1:1 复刻 / M4 21 屏 S1–S14 像素级打磨 / M5 全 35 英雄死亡骨骼动作 + 315/315 零静止 `.lanim` + 盖伦 Q 与三层 A 键铁律 + 前摇取消退蓝与 12 技能手感升级 / M6 竖屏 90° 自动横屏与移动端静默全屏 / M7 官方 4.5s 水晶爆炸全屏后处理电影演出 / M8 零 NPC 1:1 手游泉水与全图远程秒买）**

### 1. Modules 0–8 Architectural & Implementation Overview
- **Module 0 — Full-Bleed `#070e1a` Base & 59px Dynamic Island Safe-Area Unification**：
  - `index.html`、`public/manifest.json`、`src/styles/main.css`：全站 `html / body / #app / #hero-select-layer / manifest.json / theme-color` 统一底色 `#070e1a`，所有 9 个 `#hero-select-layer` 阶段强制 `padding: 0 !important; gap: 0 !important;` 消除顶部/四周深色留边；引入非循环 `--raw-safe-*` → `--safe-*` → `--hud-safe-left/right` 体系，全站消除 `#hud-layer` 覆写 `--safe-left/right` 导致的 59px Dynamic Island 安全区失效，并实现 4 视口（`852×393+59px Island`、`667×375`、`1280×720`、`393×852` 虚拟横屏）全链路 0px 溢出。
- **Module 1 — Zero-Black-Flash 4-Stage Boot Preloader (`D7`)**：
  - `src/assets/BootPreloader.ts` [NEW]、`index.html`、`src/main.ts`、`src/styles/main.css`：HTML 首帧 `0ms` 内联全出血 `#boot-splash-overlay` 彻底根治冷启动黑屏闪烁；真实执行 4 阶段加权预载（Stage 1 `local-manifest.json` 校验 → Stage 2 `19` 张大厅/客户端/魔女主题图 → Stage 3 `35` 英雄头像 + `8` 符文/召唤师图标 → Stage 4 `12` 条大厅核心音频，合计 `74/74` 资产经 `hasLocalAsset()` 过滤实现零 404）；支持 `?verify=1` `getBootState()` / `previewBootSplash(pct)`。
- **Module 2 — End-to-End Role Selection, Persistence & 2-Tab P2P Sync (`D7`, `ROLE-1`~`4`)**：
  - `src/ui/WildRiftRoleEmblems.ts` [NEW]：统一封装 5 路手游矢量纹章（`'white' | 'gold' | 'bronze' | 'muted' | 'active'`，每 `(role, variant)` 独立渐变 ID 防 SVG ID 冲突）及全息大小龙纹章；
  - `src/config/playerProfile.ts`、`src/net/protocol.ts`、`src/net/HostRoomAuthority.ts`、`src/net/RoomClient.ts`、`src/ui/HeroSelectUI.ts`：持久化 `rolePrefOrder` 与 `rolePrefAny`，`create_room / join_room` 透传 `preferredRole` 根治房主硬编码中路，新增原子协议 `set_seat_role` 与占用冲突保护；联机房间全 10 席位支持点击矢量分路标展开内联 5 路切换条并实时双端同步；离线位置偏好支持单击立即升首选 + Pointer 拖拽排序 + 跨刷新持久化；修复组队房间横幅分路标贴近 V 尾折线（`ROLE-3`，四分辨率实测占比 `0.549–0.866 < 0.88`）与匹配中点击分路弹出轻量 `#wr27-party-toast`（`ROLE-4`）。
- **Module 3 — Draft Champion Avatars 1:1 Overhaul (`A1`–`A8`)**：
  - `src/ui/HeroSelectUI.ts`、`src/styles/main.css`：抽离离线与联机共用 `buildWildRiftHeroTile()`；修正 `.hero-grid.draft-grid` `grid-auto-rows: max-content` 使全部 35 格严格 1:1 正方形（`max|w-h| = 0px`）；移除人脸 `.wr-cs-tile-pip` 徽章；推荐英雄改用左上角翠绿斜三角 + 纯白点赞 SVG；选定英雄保持方框并叠加 82% 淡金内环与四角 L 形准星；队友已选英雄灰阶置暗；己方居中位于 5 席第 3 位（index `2`）且预选前隐藏召唤师技能、选定后展示；底部锁定键升级为内联矢量金翼梯形 SVG（`S8`）。
- **Module 4 — 21-Screen Visual Polish (`S1`–`S14`)**：
  - `src/ui/WildRiftClientModals.ts`、`src/ui/HeroSelectUI.ts`、`src/ui/HUDManager.ts`、`src/styles/main.css`：覆盖欢迎礼金克丝破框构图（`S1`）、大厅菱形等级文字回正与贴靠右侧抽屉的带尖角状态气泡（`S2`）、新增好友严格三列布局与香槟金单色矢量图标（`S3`）、模式选择静止金色括号弧与慢旋刻度分离（`S4`）、位置偏好 3D 铜金立体分路徽章（`S5`）、组队房间极简顶栏与锚定二维码下拉（`S6`）、数字键盘比例精修（`S7`）、VS 载入 59px 安全走廊与纯白矢量路线图（`S9`）、局内 HUD 小地图旁严格双键 + 快捷语移至右上（`S10`）、波罗表情贴合 Ping 条左侧零碰撞（`S11`、`gap=14px`）、EOG1 雕花金属矢量铭牌与光翼（`S12`）、EOG2 金色 V 领与双层金翼（`S13`）、以及 EOG3 全屏战绩表升级提示改入 Flex 流数学根治第 5 行遮挡（4 视口 `interArea = 0`）+ 中轴 5 枚矢量纹章 + 雕花 MVP/SVP 盾牌 + 全单色 SVG 零 Emoji（`S14`）。
- **Module 5 — 35-Hero Skeletal Death, `.lanim` Audit, Garen Q / 3-Tier A-Key & 12 Skill Feel Upgrades (`D3`–`D5`)**：
  - `src/assets/LolModelLoader.ts`、`src/heroes/animHelper.ts`、`src/engine/AnimationController.ts`、`src/gameplay/HeroEntity.ts`、`src/gameplay/CombatContext.ts`、`src/engine/VFXManager.ts`、`src/gameplay/ProjectileSystem.ts`、`src/heroes/skillExecutors.ts`、`src/heroes/executors/*.ts`、`src/gameplay/GameWorld.ts`：
    - `parseLanim()` 计算 `motionMagnitude` 过滤 18 条静止轨道，`HERO_ANIM_OVERRIDES` 覆盖全 35 英雄实现 **315/315 零静止帧映射**（卡兹克 `idle2`、锤石 `spell1_grab`、锐雯 `spell4a`、卢锡安 `spell4_0`、盖伦 `spell3_0`、赵信 `crit` 等），非循环 `evalAnimBone` 帧索引钳制彻底根治死亡末帧回弹站立；
    - 根治 3 项叠加死亡 Bug（击杀前锁存可见性 + 尸体迷雾可见 + Guest 端同步倒地），实现 倒地动画 → 1.0s 地面停留 → 0.65s 下沉淡出完整生命周期；己方阵亡启用 `#canvas-root.dead-spectate`（`saturate(0.26) contrast(0.95) brightness(0.9)`），支持阵亡期间拖动小地图观战并在松手后保持镜头、复活自动恢复；
    - 盖伦 Q（`D3`）严格改为净减速+加速+重置普攻+4.5s `run_spell1` 冲刺态（绝不偷刀），按下 A 键在 `4.0u` 内触发 `0.14s` 突进挥砍（`spell1` + 沉默 + 地面裂纹 + 火花震屏）；重构 `executeHeroAutoAttack` 严格三层优先级铁律（默认 `'nearest'`、支持 `'low_hp'` 与头像锁敌，射程内无英雄时即使推摇杆也立即平 A 小兵/野怪/防御塔）；
    - 确定性帧同步 `PendingSkillCast` 前摇调度器（零 `setTimeout`）：普通技能前摇被硬控打断自动取消并全额退蓝清 CD，大招 `uninterruptible: true` 不可打断；完成 12 项核心技能手感升级（凯特琳 R 0.75s 红线瞄准 + 敌方队友挡枪、机器人/锤石/阿木木 Q 动态 3D 绳索连接、亚索 EQ 零前摇 360° 旋风斩、蕾欧娜 R 延迟落日、娜美/索拉卡 Q 抛物线落点环、德莱厄斯 E 平滑多帧拉回、菲奥娜 Q 英雄优先、蔚 Q 撞英雄停顿、盖伦 E 四转 `-25%` 破甲）。
- **Module 6 — Auto-Landscape 90° CW Virtual Stage & Mobile-Only Fullscreen (`D1`)**：
  - `src/ui/ViewportStage.ts` [NEW]、`src/ui/OrientationGuard.ts` [DELETED]、`src/input/TouchInputManager.ts`、`src/input/DesktopInputManager.ts`、`src/ui/MinimapOverlay.ts`、`src/ui/ChampionStage3D.ts`、`src/engine/RenderEngine.ts`、`src/ui/OverheadBarsOverlay.ts`、`src/ui/HUDManager.ts`、`src/styles/main.css`：彻底移除 `#orientation-overlay`；竖屏视口自动激活 `html.virtual-landscape` 90° 顺时针全出血舞台并将 19 处视口 `@media` 与 89 处 `vw/vh/dvh` 统一迁移为 `@container stage (...)` 与 `cqw/cqh`；全输入链路接入精确逆矩阵坐标变换（`toStagePoint` / `toStageRect`），实测 `393×852` 竖屏下真实点按大厅/房间、左摇杆横屏右移、小地图正向拖看红水晶、技能拖至取消区 100% 精准；仅触控移动端尝试静默全屏与横屏锁定，桌面端永不请求全屏。
- **Module 7 — Official 4.5s Nexus Explosion Cinematic & On-Demand PostFX (`D6`)**：
  - `src/engine/NexusPostFXPass.ts` [NEW]、`src/engine/NexusExplosionCinematic.ts`、`src/engine/RenderEngine.ts`、`src/gameplay/BattlefieldManager.ts`、`src/gameplay/GameWorld.ts`、`src/ui/HUDManager.ts`：新增按需全屏 WebGL 后处理通道（默认 `active=false, renderTarget=null`，正常 5V5 零额外 DrawCall 与零显存开销；线性空间渲染并严格衔接 `#include <tonemapping_fragment>` + `#include <colorspace_fragment>` 零色偏）；4.50s 电影级三段演出涵盖 18 条平滑 3D 螺旋气流丝带 + 48 颗双螺旋吸尘粒子 + 引力漩涡扭曲 + 12-tap Vogel 圆盘散景景深 + `0.06s` 顿帧 + 双层全屏玻璃折射冲击波（`distort_shockwave.png`）+ 36 块官方 3D 碎晶飞溅 + 镜头 FOV 冲击（`41°→49.7°→42°`）+ 浅景深废墟胜负徽章；`t >= 1.65s` 支持点屏跳过与自动结束立即释放 `WebGLRenderTarget`（`hasRenderTarget === false`）。
- **Module 8 — 1:1 Zero-NPC Wild Rift Fountain, Remote Global Shop & AI Parity (`D2`)**：
  - `src/assets/BattlefieldMapBuilder.ts`、`src/assets/WorldModelBank.ts`、`src/config/riftMap.ts`、`src/gameplay/RiftAI.ts`、`src/gameplay/GameWorld.ts`、`src/ui/HUDManager.ts`、`src/ui/OverheadBarsOverlay.ts`、`public/assets/local-manifest.json`（`v2.8.0`, `1,483` 文件）、`public/sw.js`（`rift-moba-assets-v22`）：清零全部商店老头 NPC 与阻挡石碑，1:1 复刻蓝/红对称手游泉水圣坛（7 个命名子组 + GLSL 焦散水池 + 3 层金边弧阶 + 尖顶水晶拱门 + 能量球台座 + 外缘瓦屋/蓝绸/红枫松柏）并在 `sr_official_mapgeo.glb` 克隆几何上平滑下凹原 PC 高台消除穿模；解耦 `canHeroUseShop`（全图存活/阵亡及 P2P Guest 均可远程买装）与 `isPlayerInFountain`；快捷出装栏升级为精确 1 金币阈值自动弹出/自动隐藏（`399G→0 卡`，`400G/550G→自动弹出 2 张展开可买卡`），对线可买时头顶等级标左侧亮起圆形金色远程购物车标；9 名 AI 同步支持全图远程购装。

### 2. Wave 4 & Wave 5 Root-Cause Bug Fixes（端到端真机模拟、对抗审计与视觉 1:1 审查拦截并根治的深层缺陷）
| 编号 | 暴露问题 | 根本原因（Root Cause） | 精准修复方案（涉及文件） | 验收结果 |
| :--- | :--- | :--- | :--- | :--- |
| **BUG-W4-1** | 冷启动预载偶发 `failedCount: 4–6` 且低帧率/后台页签下进度条卡在 `53%` 拖至 `6s` 超时 | `onManifestReady` 在 Stage 2 前立即触发同步 WebGL `RenderEngine` 初始化与 `coven_all.mp4` 争抢主线程与 HTTP/1.1 连接池，使前 6 张图命中 `3000ms` 定时；`startDisplayLoop` 按 `rAF` 帧数而非真实 `dt` 插值；`waitForSmoothCompletion` 无后台页签定时器兜底 | 先完成 Stage 2–4 全量预载再回调 `onManifestReady`、`img.onload` 立即完成并异步 `decode()` + 超时兜底检查 `img.complete && naturalWidth > 0`、进度插值改为真实 `dt` 指数平滑、补齐后台页签安全定时器（`src/assets/BootPreloader.ts`） | 冷启动稳定 **`74/74` 零失败**、耗时降至 **`~1.1–2.8s`**、`0` HTTP 404，重载持久化验证通过 |
| **BUG-W4-2** | 35 英雄 `.lanim` 全量审计出现 2 名英雄加载回退静止（`297/315`, `missingDeath: 2`） | `LolModelLoader.ts:1017/1035` 对本地相对路径 `.lmesh`/`.lanim` 设置了过短的 `1800ms / 2500ms` 超时，而锤石（`5.1 MB`）、亚索（`3.9 MB`）等大体积 `.lanim` 并发加载时易被误中止返回 `animBuf = null` | 将本地 `.lmesh` / `.lanim` 及模板加载超时提升至 `12000ms / 18000ms`（`src/assets/LolModelLoader.ts`） | 全 35 英雄稳定 **`315/315` 零静止帧**、**`0` 缺失死亡动作** |
| **BUG-W4-3** | 蓝/红 1:1 手游泉水发光水池被 `sr_official_mapgeo.glb` 原 PC 端高台石阶斜切遮挡一半，且外缘低面红枫球略显生硬并轻触蓝瓦屋顶 | `sr_official_mapgeo.glb` 角落块 `SR_Tile_0_3` 与 `SR_Tile_3_0` 在泉水坐标内包含 `y = 0.33u–1.76u` 的旧版抬高石台；外缘枫树使用 `flatShading` 低分面二十面体且 `[4.6, -5.85]` 邻近屋檐 | 运行期仅对 `SR_Tile_0_3`/`SR_Tile_3_0` 克隆几何执行平滑盆地下凹雕刻（`d<=6.8u -> y=-0.14`，`6.8..8.4u` 平滑过渡），不改动二进制 `.glb`；红枫升级为平滑法线有机叶簇球体并微调坐标完全避让蓝瓦屋顶（`src/assets/BattlefieldMapBuilder.ts`） | 蓝/红双泉水发光水池、浸水石环与三层金边石阶 **100% 完整无穿模**，屋檐与红枫层次自然 |
| **BUG-W4-4** | 水晶爆炸 `0.75s/1.42s` 螺旋气流丝带偏粗白、且 `1.72s` 全屏白闪略遮挡 36 块飞溅晶碎 | `TubeGeometry` 半径 `0.095–0.14` + `12` 采样点 + 高不透明度 `0.95` 使丝带偏粗硬；Stage 1 闪白衰减窗 `0.34s` 在 `1.72s` 仍有 `uFlash=0.40` | 丝带升级为 `24` 曲线采样 / `56` 管段 / `0.042–0.064` 纤细半透阵营光带；收紧顿帧后闪白衰减至 `0.21s`（`t=1.72s` 时 `uFlash=0.138`）并柔和火球曝光（`src/engine/NexusExplosionCinematic.ts`、`src/gameplay/GameWorld.ts`） | `0.75s / 1.42s` 呈现丝滑涡旋与黑洞吸积，`1.72s` 36 块碎晶与全屏玻璃折射冲击波清晰锐利 |
| **BUG-W4-5** | 小地图拖动在合成/取消指针事件下抛出 `NotFoundError: setPointerCapture` | `MinimapOverlay.ts:255` 直接调用 `canvas.setPointerCapture(e.pointerId)` 缺少异常保护 | 补齐 `try / catch` 保护与 `TouchInputManager` / `HUDManager` 保持一致（`src/ui/MinimapOverlay.ts`） | 竖屏虚拟横屏与阵亡观战小地图拖动零异常、`consoleErrors === 0` |
| **BUG-W5-1** | 竖屏 `393×852` 虚拟横屏注入真实 iPhone 灵动岛安全区（`--raw-safe-top: 59px`）时，选人第 3 席/返回键/大厅头像/局内商店被灵动岛遮挡 `15–25px` | `src/styles/main.css:25-30` 对 `html.virtual-landscape` 误用了逆时针（`-90°`）安全区映射，而 `#app` 实际为顺时针 `+90°` 旋转（物理顶 59px 灵动岛对应舞台左侧 `--safe-left`，物理底 34px 白条对应舞台右侧 `--safe-right`） | 修正 `html.virtual-landscape` 为严格 `+90°` CW 映射（`--safe-top: var(--raw-safe-right); --safe-right: var(--raw-safe-bottom); --safe-bottom: var(--raw-safe-left); --safe-left: var(--raw-safe-top);`），并在 Suite 1 补齐竖屏 `393×852` 硬件安全区自动化断言（`src/styles/main.css`） | 竖屏注入 `59px/34px` 实测 `--safe-left=59px, --safe-right=34px`，大厅头像 `69px`、选人第 3 席/返回键 `59px`、局内商店 `67px`/快捷卡 `110px` 全部 **`>= 59px` 零遮挡** |
| **BUG-W5-2** | 启动加载进度条 `.boot-progress-fill` 视觉宽度滞后/停在 `2%`，与右侧 `68%` 文本脱节 | `src/styles/main.css:20250` 保留了冗余 `transition: width 0.08s linear;`，与 `BootPreloader.ts` 60fps 真实 `dt` 指数平滑冲突导致显隐瞬间 CSS 过渡卡在起始帧 | 将 `.boot-progress-fill` 改为 `transition: none;`，在 Suite 1 新增 `previewBootSplash(68)` 进度条填充占比 `±3%` 断言，并重导压缩 `docs/releases/v2.8.0/01_boot_splash_fullbleed.jpg`（`src/styles/main.css`） | 实测 `previewBootSplash(68)` 填充条 **`481/710px = 67.8%`** 与 `68%` 精准一致，截图视觉复核通过 |
| **BUG-W5-3** | Wave 5 防御性加固与边角微瑕收口（7 项） | 联机 `set_seat_role` 校验前写 `preferredRoles`、联机聊天未转义、Map11 雕刻克隆几何继承 `shared: true`、`NexusPostFXPass` 异步纹理回调缺 `disposed` 守卫、早点胜负徽章未即时释放 PostFX RT、前摇 IEEE-754 边界 1-tick 滑动、复活首帧 `16ms` 可见性闪动及池化隐藏快捷卡残留类/盖伦 E 调试字段名 | 逐项精准收口：`HostRoomAuthority.ts`（`VALID_ROLE_SET` + 卫兵后写入）、`HeroSelectUI.ts`（`escapeHtmlAttr` 转义聊天）、`BattlefieldMapBuilder.ts`（克隆几何 `shared: false`）、`NexusPostFXPass.ts`（`disposed` 释放异步纹理）、`GameWorld.ts`（`notifyCrestUserInteracted` 即时 `disposeNexusPostFX()`、`pc.remaining > 1e-4`、`stacks ?? hits`）、`HeroEntity.ts`（`resetDeathVisualOnly` 即时恢复 `root.visible`）、`HUDManager.ts`（隐藏池化卡同步移除 `.expanded/.affordable/.wr28-qb-enter`） | 全 4 套 CDP 零回归、Suite 2 显式断言 `shockTexLoaded === true` 且 `garenEHits = 7` |
| **BUG-W5-4** | `online_room` 与 `online_draft` 在竖屏 `393×852`（59px 灵动岛 / 34px 底部条）及物理横屏 `852×393`（59/59px）下蓝方 5 枚 `.or-role-btn`、聊天发送/开战键及 5 枚 `.wr27-cs-slot` 侵入硬件安全区 | `src/styles/main.css` 桌面与移动端 `@container stage (max-height: 440px)` 中的 `.wr-custom-teams.or-teams`、`.wr-right-social-drawer.or-chat-panel`、`.wr-room-root.wr-custom-room-1to1`、`.wr-cs-header` 与 `.wr-cs-body.draft-body` 遗漏或覆写了 `var(--safe-left)` / `var(--safe-right)` | 统一补齐 `var(--safe-left)` / `var(--safe-right)` / `var(--safe-top)` / `var(--safe-bottom)`，侧栏网格列扩展为 `calc(186px + var(--safe-right))` / `calc(264px + var(--safe-right))` 保持全出血底色且零挤压输入框（`src/styles/main.css`） | 竖屏 `393×852`（59/34px）与横屏 `852×393`（59/59px）实测 `online_room`（`minRoleTop/Left=70px`, `send/start<=818/793px`）与 `online_draft`（`minSlot=59px`, `back/sum<=818/793px`）**全 0 违规** |
| **BUG-W5-5** | 远端 P2P 好友昵称（如 `'" onload=z=1 "'`、`'<b id=tx>G</b>'`）在 `online_room` / `online_draft` / `onlineToast` / VS 载入与局内战绩表中未转义存在零点击 XSS 风险；`join_room` / 构造器缺 `VALID_ROLE_SET` 对称校验 | `HeroSelectUI.ts` 仅转义了 `room_chat` 而遗漏 `seat.displayName` / `occSeat.displayName` / `onlineToast` 等模板插值，`escapeHtmlAttr` 未转义单引号 `'`；`main.ts:505` 与 `HUDManager.ts` 亦直接插值 `displayName`；`HostRoomAuthority.ts` 未过滤昵称标签字符且构造器/`join_room` 未校验 `VALID_ROLE_SET` | 扩展 `escapeHtmlAttr` 覆盖 `'` (`&#39;`) 并全量转义 `HeroSelectUI.ts` / `main.ts` / `HUDManager.ts` 所有用户与远端文本插值；`HostRoomAuthority.ts` 纵深过滤 `<>"'` 字符并在构造器与 `join_room` 对齐 `VALID_ROLE_SET.has(...)` | 2-Tab P2P 实测注入 `'" onload=z=1 "'`、`'<b id=tx>G</b>'`、占用提示、`<img onerror>` 聊天与 VS 载入均 **`window.z === undefined`、`#tx === null`、0 DOM 注入** |
| **BUG-W5-6** | 首胜升级（`leveledUp=true`）在 `t=2.85s` 点击 `#btn-crest-continue` 时 Stage 2 升级庆典被瞬间跳过且下一帧 PostFX RenderTarget 僵尸重建；非移动前摇技能在释放当帧（`t=0.22s`）仍滑动 `+0.08–0.16u`；P2P 敌方真人迷雾复活首帧短闪 | `#btn-crest-continue` 替换 `innerHTML` 脱离 DOM 且未调用 `e.stopPropagation()`，事件冒泡至 `#hud-layer` 触发 tap-skip；`cancelAutoDashboard()` 未置 `this.active = false` 致下一帧 `updateCameraAndPostFX()` 重建 FBO；`HeroEntity.update()` 先扣 `castLockTimer` 再判移动且 `isCastLocked()` 阈值 `0.001` 与 `1e-4` 不一致；`resetDeathVisualOnly()` 以 `isHuman \|\| !fogHidden` 忽略敌方真人迷雾 | `HUDManager.ts` 为 `#btn-crest-continue` / `#btn-lvlup-skip` 添加 `e.stopPropagation()` 并在 `#hud-layer` 校验 `target.isConnected`；`NexusExplosionCinematic.cancelAutoDashboard()` 立即置 `this.active = false` + `clearPostFX()`（保留 3D 冒烟废墟）；`HeroEntity.ts` 统一 `isCastLocked() > 1e-4`、扣减前捕获 `wasCastLocked` 并收紧 `root.visible = !this.fogHidden` | 首胜点击 `#btn-crest-continue` 稳定进入 `#btn-lvlup-skip` 且 `t=2.85→2.87→3.07s` 持续 `hasRenderTarget=false`；`lux:Q`（`0.02/0.01s`）与 `ahri:E` 释放帧严格 `x=0`、次帧立即取消后摇；2 轮复活 0 不可见帧且敌方迷雾复活 `rootVisible=false` |
| **BUG-W5-7** | 受损/伪造 P2P 房主经 WebRTC 信道向 Guest 下发畸形 `room_state` / `error` / `match_launch` / `host_state` 时，存在多处客户端零点击及一步点击 HTML/属性注入与原型链崩溃风险（`st.roomCode`、`seats[].seatIndex`、`seat.role`、`seat.team`、`seat.secondarySummoner`、`onlineError`、二维码房号、`match_launch.roster[].team/heroId/keystoneId`、`host_state.surrenderVote`、`host_state.heroes[]` 数值战绩、`showAnnouncement`、`elDeathRecap`、头顶暴击/金币 `pop.text`） | WebRTC `JSON.parse()` 在运行期会擦除 TypeScript `number`/联合类型约束：`RoomClient.ts` 入口未清洗 `roomCode`、`seatIndex`、`chat` 数组与 `match_launch.roster[]`；`GameWorld.applyRemoteWorldSnapshot()` 直接拷贝 `surrenderVote` / `heroes[]` / 实体与事件未做有限数值与枚举强转；`HeroSelectUI.ts`、`WildRiftClientModals.ts`、`WildRiftRoleEmblems.ts`、`AssetManager.ts`、`HUDManager.ts`、`OverheadBarsOverlay.ts`、`main.ts`、`heroRegistry.ts` 及 `HostRoomAuthority.ts` 存在未转义插值、未强转计数或原型键（`'constructor'`）查表缺口 | 入口 + 渲染端全链路双层纵深清零：`RoomClient.ts` 对 `pong`/`room_state`/`error`/`match_launch`/`host_state`/`peer_presence` 逐字段强转清洗（`normalizeRoomCode6`、有限整数 `seatIndex`、自有属性校验 `HERO_REGISTRY`/`KEYSTONE_BY_ID`、`Array.isArray` 守卫与白名单枚举）；`GameWorld.applyRemoteWorldSnapshot()` 对 `surrenderVote`、`heroes[]`、`structures`、`monsters`、`minions`、`events`（含 `style`/`tone`/`chat`）全量 `safeNum/safeInt` 强转与 `ITEM_BY_ID` 校验；`HeroSelectUI.ts` / `WildRiftClientModals.ts` / `WildRiftRoleEmblems.ts` / `AssetManager.ts` / `main.ts` / `HUDManager.ts` / `OverheadBarsOverlay.ts` 全量 `escapeHtml`、`safeSeatIndex`、`safeInt` 数值强转及安全 DOM（`createElement` + `textContent` + `replaceChildren`）重构，同步补齐 `getHeroConfig()` 自有属性校验、`HostRoomAuthority.ts` 入参校验、离线好友侧栏转义与 `forcedProgression` 预览隔离 | Live 2-Tab WebRTC 使用真实可执行 1×1 GIF (`onload`) 全量实测受损房主伪造 `room_state(room/draft)`（含 `seatIndex`/`chat=null`/`heroId='constructor'`）、二维码、`error`、`match_launch`（含 `roster[].team`/`keystoneId='constructor'` 打开路线地图）、非法/合法 `iconPath` `announce` 与同屏 `gold` 飘字、`surrenderVote.yesCount` 及 `heroes[0].k/lvl`（局内战绩表 + EOG 结算）：**全部零 XSS、零属性逃逸、零非法 `<img>`、零崩溃、零控制台与 HTTP 报错** |
| **BUG-W5-8** | 同会话内点击「再来一场」（`#btn-end-again`）开启第 2 局及后续对局时，经验值与蓝色晶石永久冻结 `+0`（不累计新对局进度），且连第 2 局**失败**也错误重播第 1 局的 Stage 2「升级！2」庆典 | `HUDManager.show()` / `hide()` 未清空 `pendingProgression`，且 `showNexusAnimatedCrest()` 无视 `pendingProgressionConsumed` 直接复用第 1 局缓存结果并把 `pendingProgressionConsumed` 重置为 `false`，导致 `applyMatchProgression()` 在第 2 局起永不再执行 | 在 `HUDManager.show()` 与 `hide()` 重置 `pendingProgression = null; pendingProgressionConsumed = false;`；`showNexusAnimatedCrest()` 仅在 `!this.pendingProgressionConsumed` 时复用缓存（且 `?verify=1` `forcedProgression` 不污染 `pendingProgression`）；`showMatchEnd()` 消费后同步置 `this.pendingProgression = null; this.pendingProgressionConsumed = true;`（`src/ui/HUDManager.ts`） | 同会话免刷新 3 连局实测：第 1 局胜（Lv.1→Lv.2 `xp=10, 622`）→「再来一场」第 2 局负（真实累计 `+48 XP / +16 晶石 → xp=58, 638`，直达结算零假升级）→「再来一场」第 3 局胜（真实触发 Lv.3 升级庆典 `lvlNum=3, xp=46, 714`） |
| **BUG-W5-9** | 恶意 P2P 客机（Guest）可通过 WebRTC `'ctrl'` 信道伪造 `guest_cmd.uid` 劫持房主或任意英雄（买卖房主装备致永久扣金、操控房主走位、冒充房主队内发言），且下发 `JSON.stringify(null)`、`cmd: null`、非法技能槽位 `slot: 'INVALID_SLOT'` 或非法信号 `pingKind: 'bad_kind'` 会触发房主未捕获 `TypeError` 崩溃或播报 `"undefined"` | `RoomClient.handleHostInboundFromGuest` 与 `HostRoomAuthority.handleClientMessage` 缺少非空对象守卫；`HostRoomAuthority` 转发 `guest_cmd` 未门禁 `this.phase === 'playing'` 与 `msg.cmd` 对象合法性，且直接透传不可信 `msg.uid` 而未绑定 `fromPeerId` 权威席位；`GameWorld.applyRemotePlayerCommand` 直接解引用 `cmd.kind` 且未校验枚举槽位/信号类型与有限数值字段 | 三层纵深收口：`RoomClient.ts`（`handleHostInboundFromGuest` 增 `if (!msg \|\| typeof msg !== 'object') return;`，`handleServerToClientMessage` 的 `guest_cmd` 分支门禁 `this.authority && msg.cmd && typeof msg.cmd === 'object'`）；`HostRoomAuthority.ts`（入口非空对象守卫、`ping` 时间戳有限数清洗、`guest_cmd` 门禁 `this.phase === 'playing'` + `msg.cmd` 对象校验 + 经 `this.seats.find((s) => s.peerId === fromPeerId)` 强制覆写权威 `uid: seat.uid`）；`GameWorld.ts`（`applyRemotePlayerCommand` 增 `cmd` 对象守卫、`safeNum` 有限数清洗及 `move`/`move_target`/`attack`/`skill`/`summoner`/`upgrade`/`buy`/`sell`/`lock_target`/`ping`/`quick_chat`/`surrender_vote`/`enchant` 全量运行期枚举与边界校验） | Live 2-Tab WebRTC 恶意 Guest -> Host 实测：`JSON.stringify(null)` 0 房主 `pageerror`；伪造 `uid: hostUid` 发送买/卖长剑、`move_target(0,0)` 与 `quick_chat` 房主稳守 `500G`、`items=[]`、`posDelta=0.00u`、发言归属客机席位零冒充；发送 `cmd: null`、`slot: 'INVALID_SLOT'`、`pingKind: 'bad_kind'` 0 房主异常且 `#hud-announcer` 零 `"undefined"` |
| **BUG-W5-10** | 恶意 P2P 客机（Guest）可通过发送有限但未归一/无边界的 Wire 方向与坐标向量实施三类联机作弊与权威坐标毒化：① `summoner` 闪现传入 `dirX=24, dirZ=-24` 可在 1 级单帧跨图闪现 `190u` 直达敌方泉水，ARAM 传入 `1e308` 致 `hero.position` 永久 `(NaN, 0, NaN)`；② `skill` 传入 `dirX=1e308, dirZ=1e308, isQuickTap=false` 经 `resolveAimTarget` 溢出至 `Infinity` 并在 `clampCastPoint` 中 `Infinity / Infinity = NaN`，致卡特琳娜 E / 卡兹克 E / 菲兹 E / 墨菲特 R 等 13+ 英雄权威坐标永久 `NaN`；③ `move` 传入 `(1, 1)` 获永久 `√2 ≈ 1.414×`（`+41.4%`）斜向移速外挂，且 `move_target`/`ping`/`enchant` 缺少 `[-120, 120]` 边界与防溢出归一 | `GameWorld.applyRemotePlayerCommand()` 仅对 `dirX`/`dirZ`/`dx`/`dz`/`x`/`z` 做了 `Number.isFinite` 校验而未执行防溢出单位向量归一、单位圆长度钳制与地图边界限制；`executeSummonerSpell()` 闪现分支直接计算 `hero.position + dir * blinkDist` 未纵深归一；`execHelpers.ts:clampCastPoint()` 直接计算 `dx / Math.hypot(dx, dz)` 在大有限值或非有限值下产生 `Infinity / Infinity = NaN` | 两文件精准纵深收口：`src/gameplay/GameWorld.ts`（`applyRemotePlayerCommand` 新增 `maxAbs` 预缩放防溢出 `normalizeWireDir` 覆盖 `skill`/`summoner`/`enchant`，`move` 钳制至欧氏单位圆 `Math.hypot(dx, dz) <= 1`，`move_target`/`ping` 钳制有限坐标至 `[-120, 120]`；`executeSummonerSpell` 闪现分支内置防溢出 `maxAbs` 归一与结构碰撞回退向量）；`src/heroes/executors/execHelpers.ts`（`clampCastPoint` 新增非有限入参守卫与 `maxAbs` 缩放防 `Infinity / Infinity = NaN` 纵深保护） | Live 2-Tab WebRTC 实测：Guest 闪现 `(24, -24)` 严格归一位移 **`7.159u <= 11.5u`**（`cdF=74.9`, 房主 `0.00u`）；斜向移动 `(1, 1)` 对比正交 `(1, 0)` 移速比 **`1.061`**（`∈ [0.90, 1.12]`，绝无 `1.414×`）；卡特琳娜 E `(1e308, 1e308)` + `move_target/ping (1e308)` 坐标稳守有限边界 `(-47, 63.5)` 且房主 `0` 异常 |

### 3. Four-Suite CDP Matrix, Static Invariants & Release Gates — 100% PASS
- **生产构建与静态门禁**：`npx tsc --noEmit && npm run build` 退出码 `0`；`DIST_ABS_ASSET_LEAKS === 0`；`esbuild` CSS `0` warnings；`@media` 仅保留 `@media (pointer: fine)`；`env(safe-area-*)` 仅在 `:root`；`vw/vh/dvh` 仅在 `:root`；`public/assets/local-manifest.json` `v2.8.0`（`1,483` 资产）；`public/sw.js` `rift-moba-assets-v22`；仓库内零 `.agents/` 残留。
- **Suite 1（`verify_v280_full_21screen_and_boot_audit.mjs`）**：**92/92 PASS**（冷启动 `74/74` 零失败零 404 + `previewBootSplash(68)` 进度条填充 **`67.8%`** 视觉对齐、`393×852` 竖屏自动横屏真实点击/左摇杆 `vec=(1,0)`/小地图正向拖看/技能取消 + 硬件 `--raw-safe-top: 59px` 灵动岛全链路零遮挡、桌面端永不请求全屏、全 9 阶段 `padding=0` + `59px` 灵动岛避让、离线单击升首选+拖拽排序+刷新持久化、`ROLE-3` 四视口 `<0.88`、`ROLE-4` 匹配中 toast、2-Tab P2P 实时换路与联机选人、`online_room` & `online_draft` 竖屏 `393×852`（59/34px）+ 横屏 `852×393`（59/59px）零安全区违规、2-Tab P2P 双向安全防护含可执行 1×1 GIF 实测受损房主伪造 `room_state(room/draft)` 含 `seatIndex`/`chat=null`/`heroId='constructor'`、`error`、`match_launch` 含 `roster[].team`/`keystoneId='constructor'` 路线图、`host_state` 播报/飘字/`surrenderVote`/`heroes[0].k/lvl` 局内战绩表与 EOG 全 0 注入，以及恶意 Guest -> Host `JSON.stringify(null)` / 伪造 `uid: hostUid` 买/卖/移动/发言零劫持 / `cmd: null` & `INVALID_SLOT` & `bad_kind` ping 0 房主异常无 `"undefined"` / `BUG-W5-10` 闪现 `(24,-24)` 归一 `<=11.5u` & 斜向移动 `(1,1)` 单位圆钳制 & 卡特琳娜 E `1e308` + `move_target`/`ping` `1e308` 有限边界零 `NaN` 零异常、35 英雄方框 `max|w-h|=0px`、S1–S14 全检含 EOG3 四视口 `interArea=0`）。
- **Suite 2（`verify_v280_combat_fountain_and_nexus_cinematic.mjs`）**：**71/71 PASS**（蓝/红泉水 `shopkeeperCount=0, obeliskCount=0`, 7 子组齐全, 开局距泉水 `0.604u`, 中路河道 `399G->0 卡 / 550G->2 展开卡 + 远程购物车标`, 点击秒买加属性并自动隐藏, 9/9 AI 远程买装；35 英雄 **`315/315`** 非静止 `.lanim` + 死亡末帧钳制 + 1s 停留 + 下沉淡出 + 2 轮连续复活 0 不可见帧 + 敌方迷雾复活零泄露 + 阵亡灰屏 `saturate(0.26)` + 阵亡拖动小地图保持 + 复活清灰；盖伦 Q `run_spell1` 零偷刀 + 突进沉默 + 三层 A 键铁律；前摇硬控打断退蓝清 CD + `lux:Q`/`ahri:E` 释放当帧严格零前滑次帧取消后摇 + 12 技能全检（`garenEHits=7`）+ `v261Audit('audit_all_35_champions_skills')` 100% PASS；水晶爆炸 `0.75s / 1.42s / 1.72s`（显式断言 `shockTexLoaded === true`）`/ 2.85s`（首胜保留 Stage 2 升级庆典且永久释放 RT + 同会话「再来一场」3 连局真进度累计与 Lv.3 升级验证）`/ 4.65s` 与点屏跳过立即销毁 `WebGLRenderTarget`）。
- **Suite 3（`verify_v271_portal_role_reveal.mjs`，100% 未修改）**：**454/454 PASS**；
- **Suite 4（`verify_v270_master_audit.mjs`，仅 L393–401 对齐 D2 远程快捷购装）**：**100% PASS**；
- **全 4 套洁净门禁**：`consoleErrors === 0`、`httpErrors === 0`、无残留后台 Chrome 进程。

| 全出血零黑屏 4 阶段启动加载（`74/74` 资产零 404） | 竖屏 `393×852` 自动 90° 全出血横屏（零转屏遮罩） |
| :---: | :---: |
| ![全出血4阶段启动预载实拍](./docs/releases/v2.8.0/01_boot_splash_fullbleed.jpg) | ![竖屏自动90度横屏大厅实拍](./docs/releases/v2.8.0/02_portrait_auto_landscape.jpg) |

| 联机 2-Tab P2P 房间点击分路标内联 5 路实时换路 | 选人界面 1:1 正方形英雄池 + 59px 灵动岛避让 + 居中己方席位 |
| :---: | :---: |
| ![联机房间内联5路切换实拍](./docs/releases/v2.8.0/03_online_room_role_picker.jpg) | ![选人界面空选1比1正方形头像实拍](./docs/releases/v2.8.0/04_draft_empty_avatars_1to1.jpg) |

| 选人已选态：方框 + 82% 淡金内环 + 四角准星 + 矢量金翼锁定 | VS 载入界面：59px 灵动岛安全走廊与远程秒买提示 |
| :---: | :---: |
| ![选人已选方框金环与金翼锁定实拍](./docs/releases/v2.8.0/05_draft_picked_ring_lock.jpg) | ![VS载入安全走廊实拍](./docs/releases/v2.8.0/06_vs_loading_island_corridors.jpg) |

| 1:1 零 NPC 蓝方手游泉水：焦散水池 + 浸水石环 + 尖顶水晶拱门 + 红枫瓦屋 | 对称 1:1 红方混沌泉水：猩红水池 + 黑金三层石阶 + 红宝石球 |
| :---: | :---: |
| ![蓝方1比1手游泉水实拍](./docs/releases/v2.8.0/07_fountain_blue_zero_npc.jpg) | ![红方1比1手游泉水实拍](./docs/releases/v2.8.0/08_fountain_red_symmetry.jpg) |

| 中路河道 `550G` 远程秒买：左上自动弹出 2 张可买卡 + 头顶远程购物车标 | 全 35 英雄真实 `.lanim` 倒地动作（零回弹、血条瞬隐） |
| :---: | :---: |
| ![中路河道远程自动快捷买装实拍](./docs/releases/v2.8.0/09_mid_river_remote_quickbuy.jpg) | ![35英雄真实死亡倒地动画实拍](./docs/releases/v2.8.0/10_enemy_death_anim_35heroes.jpg) |

| 己方阵亡平滑灰屏观战（支持拖动小地图观战与阵亡远程购装） | 水晶爆炸 `t=1.42s`：18 条螺旋气流 + 引力漩涡 + 散景景深 + 色散 |
| :---: | :---: |
| ![己方阵亡灰屏观战实拍](./docs/releases/v2.8.0/11_dead_grayscale_spectate.jpg) | ![水晶爆炸1.42s引力漩涡塌缩实拍](./docs/releases/v2.8.0/12_nexus_swirl_collapse_142s.jpg) |

| 水晶爆炸 `t=1.72s`：36 块 3D 碎晶 + 全屏液态玻璃折射冲击波 | 赛后 10 人战绩表：第 5 行零遮挡 + 纯白矢量分路中轴 + 雕花 MVP/SVP |
| :---: | :---: |
| ![水晶爆炸1.72s碎晶与全屏折射冲击波实拍](./docs/releases/v2.8.0/13_nexus_supernova_shockwave_172s.jpg) | ![赛后10人战绩表零遮挡实拍](./docs/releases/v2.8.0/14_eog3_scoreboard_zero_overlap.jpg) |

---

## [v2.7.1] - 2026-11-29
**主题：「进入对战传送门」(`IMG_9450.PNG`) &「3D 峡谷分路揭示」(`IMG_9451.PNG`) 1:1 电影级精修：纯 Pillow 斜墙保真去静态硬光柱 + 2× 锐化超分洁净底图管线、同心 120 刻度传送门与 60fps 连续扫光弧底蓝金按钮、精确 16:9 全出血烟雾羽化舞台与 8 地标校准、官方高清盾标 + 5 枚纯白矢量纹章、4 秒锁定分路揭示与上下游称呼/随机补位/返回房间一致性收口**

### 1. Root-Cause Bug Fixes（基于 `v2.7.0` (`535333f`) 实机审计发现的 6 项根因缺陷）
| 编号 | 暴露问题 | 根本原因（Root Cause） | 精准修复方案（涉及文件） | 验收结果 |
| :--- | :--- | :--- | :--- | :--- |
| **BUG-P1** | 「进入对战传送门」外圈刻度环整体偏移飘移至视口右下角 | `<svg class="wr27-mf-outer-ticks">` 挂载于含底部「拒绝」按钮的非正方形 `.wr-mf-portal-shell`，且 CSS 同时设置 `transform: translate(-50%, -50%)` 与 `@keyframes wr27SlowSpin`（关键帧 `transform: rotate(...)` 覆盖了位移变换） | 移入正方形 `.wr-mf-portal` 内部并改用 `inset: -16%; width: 132%; height: 132%; transform: none; transform-origin: 50% 50%`，绘制 120 道径向细刻度 + 单条 `r=103.5` 同心细金外环并移除重复 `.wr-mf-gold-outer`，遮罩层新增 `overflow: hidden`（`src/ui/HeroSelectUI.ts`、`src/styles/main.css`） | 三分辨率（`852×393` / `667×375` / `1280×720`）静止及旋转 600ms 后圆心偏差均为 **`0.00px`**（`< 1.5px`），零水平/垂直溢出 |
| **BUG-P2** | 传送门圆环「接受」按钮上方裸露白色 `"9s"` 倒计时文字 | 全站 `main.css` 仅存在 `#loading-overlay .sr-only`，缺少全局 `.sr-only` 无障碍隐藏工具类，导致 `#wr-mf-sec.sr-only` 渲染为可见文本 | 扩展为全局 `.sr-only, #loading-overlay .sr-only`（`1×1px`, `clip-path: inset(50%)`, `pointer-events: none`）（`src/styles/main.css`） | 三分辨率 `#wr-mf-sec` 包围盒实测 `1×1px`，画面零裸文字泄露 |
| **BUG-P3** | 手机端传送门被旧响应式规则压小至 `260px`，接受按钮梯形底边超出圆弧、且 330ms 后文案从 `已接受：` 跳变为 `已确认：` | `main.css:9992` 旧 `@media (max-width: 820px), (max-height: 450px)` 将 `.wr-mf-portal` 锁死为 `min(260px, 72dvh)`；按钮使用平底 `clip-path: polygon` 伸出圆外；`syncMatchFoundRingDom()` 硬编码 `已确认：` | 以高优先级 `.wr-mf-portal.wr27-mf-portal` 锁定 `min(430px, 76dvh, 76vw)`；引入 `border-radius: 50%; overflow: hidden` 正圆内胆 `.wr27-mf-inner-clip` 包裹 `scale(1.06)` 背景图与内嵌 SVG 皇家蓝金框梯形按钮；统一文案为 `已接受：`（`src/ui/HeroSelectUI.ts`、`src/styles/main.css`） | 三分辨率直径精准命中 `298.7px / 285.0px / 430.0px`；接受按钮 100% 沿数学圆弧无缝裁剪，运行期文案稳定保持 `已接受：` |
| **BUG-R1** | 3D 峡谷分路揭示出现明显矩形黑框、蓝水晶偏移 14%、双人路飘出地图悬崖、且顶部倒计时细条居中横穿屏幕 | 旧 `.wr27-role-map-box` 混用 `width`/`aspect-ratio`/`max-height` + `object-fit: contain` 在 `852×393` 产生 `32.6px` 水平坐标漂移；旧 `viewBox="0 0 100 100" preserveAspectRatio="none"` 造成纵向线宽失真；`.wr-timer-track.thin` 优先级盖过 `.wr27-role-timer-track` 导致在 flex 居中容器内落于 `y=50%` | 锁定精确 16:9 全出血舞台 `--wr-stage-w: max(108vw, 217dvh)` + `height: calc(var(--wr-stage-w) * 0.5625)` + `object-fit: fill` + 烟雾径向羽化遮罩；升级 `viewBox="0 0 1600 900"` 与实测 8 地标像素真值；加固 `.wr-timer-track.thin.wr27-role-timer-track { position: absolute !important; top: 0 !important; }`（`src/ui/HeroSelectUI.ts`、`src/styles/main.css`） | 三分辨率舞台长宽比恒为 `1.7778`，4 边 100% 全出血零黑框，顶部进度光丝稳固贴顶 `top=0.0px, h=2.0px`，5 分路全部精准钉在路面跑道中心 |
| **BUG-R2** | 桌面端 `1280×720` 下分路横标内边距固定像素偏窄轻触金盾右缘；且 `bot_adc` 左翻横标遮挡相邻 `bot_sup` 队友盾标纹章与小龙坑全息、`roam` 横标在 `667×375` 轻触 `mid` 盾标顶缘 | `.wr27-pin-callout` 固定 `padding-left: 34px` 小于桌面端放大后金盾半宽（`40px`）；`HeroSelectUI.ts:4523` 对 `bot_adc` 误开 `flip-left` 横跨间距仅 `5.7%` 的 `bot_sup`；`roam` 横标默认行高与偏移略压近 `mid` 顶部 | 横标宽度/内边距/字号改为随 `--wr-stage-w` 等比缩放并收紧 `line-height: 1.15`；仅对 `bot_sup` 启用 `flip-left` 使 `bot_adc` 向右展开至留白暗雾区（移除废弃 `bot_adc` `flip-left` 覆盖）；微调 `roam` 横标 `top: -2%`（`src/ui/HeroSelectUI.ts`、`src/styles/main.css`） | 全 5 路 × 3 分辨率（15 组合）CDP 自动断言横标文字 100% 避让自身金盾且 **0 遮挡**任意队友盾标上半纹章区与小龙坑全息 |
| **BUG-D1** | 位置偏好勾选「任何位置」未生效、且随机分路撞车次选位置后重开弹窗出现重复分路卡；选人页左上「‹ 分路」会退回锁定揭示动画；跨局不经「‹ 房间」直入 `enterDraftPhase()` 会残留搜索/推荐筛选/技能浮层状态，且搜索框 `value` 未做 HTML 属性转义 | `enterRoleSelectPhase()` 未读取 `this.rolePrefAny`；`openRolePref()` 直接拼接 `[playerRole, preferredSecondaryRole, ...]` 未去重；`#btn-back-lobby` 在 5V5 分支调用 `enterRoleSelectPhase()`；`enterDraftPhase()` 漏清 5 项瞬态筛选字段；`value="${...}"` 直接插值未转义 `"` | `enterRoleSelectPhase()` 对 `rolePrefAny === true` 执行 `[0.26, 0.22, 0.19, 0.17, 0.16]` 真实加权随机分配并同步基石符文与无重复 10 人阵容；`openRolePref()` 引入 `safeSecondary` 去重保护；`#btn-back-lobby` 统一改为 `‹ 房间` 返回 `room`；`enterDraftPhase()` 入口清零 5 项瞬态选人 UI 状态；新增 `escapeHtmlAttr` 转义 `#wr27-draft-search-input` 与 `#wr27-pfs-search-input`（`src/ui/HeroSelectUI.ts`） | 15 轮实测随机命中全部 5 条分路（`[top, bot_adc, mid, bot_sup, roam]`），每轮 5 蓝 5 红 10 英雄零重复；重开偏好弹窗保持 5 路唯一；跨局直入选人零脏状态；`a"b` 双引号转义实测通过 |

### 2. Module 1–4 Architectural & Asset Changes
- **Module 1 — Clean 3D Rift Map Pipeline, Manifest & SW**：
  - `scripts/polish-v271-role-map-clean.py` [NEW]：纯 Python 3 + Pillow（零 `numpy/scipy/cv2` 依赖）4-Pass 算法处理 `public/assets/ui/client/pos_map_south.png`（保留原图）：顶部天空辉光衰减 → 沿巴龙路外侧斜城墙切线（`slope_dydx = -3.65`）连续宽度平滑剥离蓝水晶上方静态竖直硬光柱并平滑融入底座自然晶光 → 微缝羽化 → Lanczos 2× 超分至 `1024×576` + `UnsharpMask(radius=1.2, percent=65, threshold=3)` 导出 `public/assets/ui/client/pos_map_south_clean.webp`（**`48.6 KB`**，重开解码 WebP 自检 `sky_beam_mean_lum = 81.77 < 125`、`nexus_crystal_peak_lum = 253.80 > 210`）；
  - 同步重建压缩排序清单 `public/assets/local-manifest.json`（`version: "v2.7.1"`, `count: 1483`）并将 `public/sw.js` 缓存键升级至 `rift-moba-assets-v21`。
- **Module 2 — Match Found Portal 1:1 Polish (`IMG_9450.PNG`)**：
  - `src/ui/HeroSelectUI.ts` & `src/styles/main.css`：新增 `requestAnimationFrame` 60fps 连续倒计时光弧扫光（`transition: none` 消除冗余 80ms CSS 滞后、含 `#wr27MfGrad` 皇家蓝→电光青→冰白渐变与 `#wr27MfGlow` 滤镜，在 `clearTimers()` 精准注销）、`syncMatchFoundRingDom()` 增加 `!this.matchAcceptedFlash` 保护防止接受瞬间弧线回跳、接受瞬间 `.wr27-mf-burst-ring` 青金爆发波纹、移除底部「拒绝」并在遮罩右上角放置低饱和极淡 `✕`（`#btn-decline-match.wr27-mf-close-x`，点击同步重置 `matchAcceptedFlash = false`，遮罩采用纯透明度 `@keyframes wr27OverlayFadeIn` 消除入场 `scale` 位移）。
- **Module 3 — 3D Rift Role Reveal 1:1 Overhaul (`IMG_9451.PNG`)**：
  - `src/ui/HeroSelectUI.ts` & `src/styles/main.css`：严格排位锁定 4 秒纯演出（移除 `#btn-confirm-role` / `.wr27-role-corner-confirm` / `.wr27-role-tip-inline` 及 `[data-pick-role]` 监听，顶部 2px 光丝 4s 线性推进并自动进入选人）；
  - 启用官方高清盾标 `pos_pin_me.png`（尖锋锚点 `-88.8%`，58% 纹章）与 `pos_pin.png`（尖锋锚点 `-84.4%`，40% 纹章）+ 5 枚高对比纯白手游矢量纹章（`ROLE_CREST_WHITE_SVG`），保留 `.wr27-teardrop-pin` / `.active` 类名兼容旧回归测试；
  - 精确校准 8 处坐标（蓝水晶 `29.1,63.0`、巴龙路 `33.5,30.0`、打野 `39.0,42.0`、中路 `48.2,46.5`、辅助 `58.5,62.6`、双人路 `64.2,62.6`、大龙坑 `43.2,34.5`、小龙坑 `54.6,51.8`），分层绘制蓝水晶旋转法阵、3 条纤细激光束（打野采用贴地青/金符文环不拉穿树粗线）、3 条贴地透视箭头跑道、紫/青全息大小龙矢量纹章（`HOLO_BARON_CREST_SVG` / `HOLO_DRAGON_CREST_SVG`）与上升光柱、以及 0.9s 揭示编排动效与左实右透无边框横标（仅 `bot_sup` 左翻，`bot_adc` 右展，15 组合零遮挡队友盾标）。
- **Module 4 — Downstream Consistency & Unified Lane Naming**：
  - `src/ui/WildRiftClientModals.ts`、`src/config/riftMap.ts`、`src/ui/HeroSelectUI.ts`、`src/main.ts`：全端统一分路称呼为 **`巴龙路 / 打野 / 中路 / 双人路 / 辅助`**（覆盖 `WR_ROLE_LABEL_CN`、`LANE_LABELS`、`ROLE_META`、位置偏好弹窗、房间按钮提示与 `pos_fill.png`「任何位置」态、选人槽位/筛选条/空提示、活动抽屉与载入提示），严格保留英雄职业枚举 `HeroRole`（`'射手'`）与艾希称号 `'寒冰射手'` 不变；
  - 扩展 `?verify=1` 钩子 `jumpClientScreen(screenId, role?)`（同时兼容 `'role_reveal:<role>'`，默认 `roleCountdownSec = 4`）并暴露只读 `getClientVerifyState()`。

### 3. Build, Static Audit & Multi-Viewport CDP Verification — 100% PASS
- **Build & Static Leak Audit**：`npx tsc --noEmit && npm run build` 退出码 `0`；`DIST_ABS_ASSET_LEAKS === 0`；
- **专项三分辨率严格 CDP 验收（`verify_v271_portal_role_reveal.mjs`）**：**454/454 项断言全部 PASS**（覆盖 `852×393`、`667×375`、`1280×720`；传送门外环旋转偏差 `0.00px`、60fps 无滞后逐帧 `rAF` 连续扫光实测通过、全部 5 条分路 × 3 分辨率 15 组合全出血无黑框零溢出且 0 遮挡任意队友盾标上半纹章区、4 秒自动跳转选人实测 `4.04s`、`enterDraftPhase()` 跨局脏状态自动重置、搜索框双引号属性安全转义、`‹ 房间` 直返房间、15 轮「任何位置」真实随机命中全部 5 条分路且阵容零重复）；
- **全量回归总验收（`verify_v270_master_audit.mjs`）**：**100% PASS**（全部 21 屏 + 4 项手机/下路修复 + 10 种野怪 GPU 真骨骼 + 40 条官方 Wwise 音效 + 2 端 WebRTC P2P 开黑）；
- **洁净门禁**：`consoleErrors === 0`、`httpErrors === 0`、无残留后台 Chrome 进程。

| 进入对战传送门（`852×393` 1:1）：120 细刻度零偏移 + 弧底蓝金接受 | 进入对战传送门（`1280×720` 桌面端 1:1）：全分辨率居中无溢出 |
| :---: | :---: |
| ![进入对战传送门手机端实拍](./docs/releases/v2.7.1/01_match_found_portal_852.jpg) | ![进入对战传送门桌面端实拍](./docs/releases/v2.7.1/02_match_found_portal_1280.jpg) |

| 3D 峡谷分路揭示 · 巴龙路（`852×393` 1:1）：全出血洁净底图 + 官方金盾 | 3D 峡谷分路揭示 · 打野（`852×393` 1:1）：贴地符文环不穿树 + 零遮挡中路盾标 |
| :---: | :---: |
| ![3D分路揭示巴龙路实拍](./docs/releases/v2.7.1/03_role_reveal_baron_852.jpg) | ![3D分路揭示打野实拍](./docs/releases/v2.7.1/04_role_reveal_jungle_852.jpg) |

| 3D 峡谷分路揭示 · 中路（`852×393` 1:1）：斜向金光跑道与全息龙坑 | 3D 峡谷分路揭示 · 辅助（`852×393` 1:1）：左翻无边框横标与下路跑道 |
| :---: | :---: |
| ![3D分路揭示中路实拍](./docs/releases/v2.7.1/05_role_reveal_mid_852.jpg) | ![3D分路揭示辅助实拍](./docs/releases/v2.7.1/06_role_reveal_support_852.jpg) |

| 3D 峡谷分路揭示 · 双人路（`852×393` 1:1）：右展横标零遮挡辅助盾标与小龙坑 | 3D 峡谷分路揭示 · 桌面端（`1280×720` 1:1）：等比横标零重叠全出血 |
| :---: | :---: |
| ![3D分路揭示双人路实拍](./docs/releases/v2.7.1/07_role_reveal_duo_852.jpg) | ![3D分路揭示桌面端实拍](./docs/releases/v2.7.1/08_role_reveal_desktop_1280.jpg) |

| 位置偏好弹窗称呼统一（`巴龙路等级1 / 双人路等级1` + 任何位置真实随机） | 选人界面上下游一致（左上 `‹ 房间` 直返房间 + 统一 `巴龙路` 标签） |
| :---: | :---: |
| ![位置偏好统一称呼实拍](./docs/releases/v2.7.1/09_role_pref_unified_852.jpg) | ![选人界面返回房间与统一称呼实拍](./docs/releases/v2.7.1/10_draft_back_room_852.jpg) |

---

## [v2.7.0] - 2026-11-28
**主题：21 屏 1:1 英雄联盟手游全链路 UI 重构（欢迎礼 / 好友抽屉与状态菜单 / 独立模式选择 / 3 阶位置偏好 / 实时可扫房间二维码 & 3×4 触控数字键盘 / 96 刻度接受传送门 / 3D 分路揭示 / 选人 5 列图鉴 / 载入路线地图 / 3 态局内 HUD / 3 阶段结算与升级庆典）+ 全 10 种野怪 Riot Patch 16.23 真 GPU 骨骼动画（74 条零静止帧动作）& 40 条官方 Wwise 音轨 + 真机手游端 & 下路 4 大缺陷根治**

### 1. Plan 1 — Real-iPhone Mobile & Bot Lane 4 Critical Root-Cause Bug Fixes (`IMG_2249` / `IMG_2250`)
| 编号 | 暴露问题 | 根本原因（Root Cause） | 精准修复方案（涉及文件） | 验收结果 |
| :--- | :--- | :--- | :--- | :--- |
| **BUG-M1** | 手机竖屏进入对局后旋转为横屏，英雄与小兵头顶血条整体向左侧偏移，人物移至屏幕右半边时血条仍卡在旧竖屏宽度的投影区域 | `RenderEngine.ts` 与 `OverheadBarsOverlay.ts` 仅监听 `window.resize`，在 iOS Safari / 真机旋转时依赖 `window.innerWidth` 滞后更新，未订阅容器 `ResizeObserver`、`orientationchange` 延迟帧及 `visualViewport.resize` | 改为容器尺寸优先（`clientWidth/clientHeight`）并挂载 `ResizeObserver` + `orientationchange`（含 `120ms/350ms` 延迟补校准）+ `visualViewport.resize` + 渲染前 O(1) `camera.aspect` 自检，暴露 `getViewportSize()`（`src/engine/RenderEngine.ts`、`src/ui/OverheadBarsOverlay.ts`） | `393×852 -> 852×393` 动态旋转后视口精确同步 `852×393`，主英雄头顶血条精确居中 `cx=426px`（偏差 `0px`） |
| **BUG-M2** | 蓝色近战小兵偶发变为“永久纯白无贴图模型” | 小兵移出摄像机视距（`nearCam=false`）时 `MinionEntity.update()` 跳过 `hitFlash` 衰减写回，若此前刚好在离开镜头前触发受击高亮，或处于不可见状态触发 `triggerHitFlash()`，材质 `emissive` 永久停留在白色高位 | 在 `triggerHitFlash()` 入口增加 `if (!this.root.visible) return;`，移除 `hitFlash` 衰减段上的 `nearCam` 门禁，spawn 时显式清零 `emissiveIntensity = 0`，将受击泛白降为自然暖光 `0xfff0cc * 0.48`（`src/gameplay/BattlefieldManager.ts`、`src/assets/WorldModelBank.ts`） | 镜头停在中路并步进 22s 触发下/上路离屏兵线交火后审计 `24/24` 存活小兵，`stuckWhiteCount === 0`、`maxEmissive === 0` |
| **BUG-M3** | 下路弯道及红/蓝草丛附近存在大片隐形空气墙，英雄走到草丛边缘即被无故卡停 | `scripts/sync-v260-clean-navgrid.py` 从官方 3D `sr_official_mapgeo.glb` 烘焙 NavGrid 时，将贴墙草丛底部低矮装饰石沿与下路外弯边缘误判为不可通行峭壁，导致下路 427 格与 87 个官方草丛采样点被封死 | 重写 NavGrid 烘焙过滤规则：仅高于地面阈值的真实山体岩壁写入阻挡，并对 37 处官方草丛区域及下路弯道执行安全畅通验证，重新生成 `src/config/riftNavData.ts`（`18,687` 可通行格、`1` 个全连通域、`4/4` 基地门、`17/17` 野怪营地 `min SDF=1.50`、**`37/37` 官方草丛 100% 可通行**） | 下路草丛与弯道全程零空气墙，实拍流畅走位进草隐身 |
| **BUG-M4** | 下路最外侧城墙边缘与草地之间露出一条深青黑色虚空裂隙（`#162533`） | `BattlefieldMapBuilder.ts` 外沿裁切逻辑 `outsideAbyss` 阈值过近，将紧贴下路石墙脚下的地图底面网格提前裁掉 | 收紧 `outsideAbyss` 裁切门限至 `d < -4.2 && maxAbs > 74.5`（`src/assets/BattlefieldMapBuilder.ts`） | 下路外弯石墙与草地严丝合缝，实拍零黑缝零穿帮 |

### 2. Plan 2 — All 10 Jungle Monster Species Genuine Riot GPU Skeletal Animations + 40 Official Wwise Audio Tracks
- **`scripts/sync-v270-jungle-anims-audio.py` [NEW]**：
  - 从官方 Riot Patch 16.23 CommunityDragon 资产管线拉取全 10 种召唤师峡谷野怪（`blue, red, gromp, wolf, raptor, krug, crab, dragon, herald, baron`）原始 `.skl` / `.skn` / `.anm`（支持 `r3d2anmd v5` 与 `r3d2canm v1` 曲线解码），100% 骨骼哈希对齐并导出为 `public/assets/world/monsters/<kind>.{lmesh,lanim,png}`（共 30 个轻量化骨骼与贴图资产，总计 **74 条骨骼动画片段**）；
  - 自动化审计拦截并修复了 Riot 原始 `sru_blue_idle_normal.anm` 与 `krug_idle_normal.anm` 属于静止休眠石像帧（`0` 运动骨骼）的问题，切换为实时呼吸待机动作（`sru_blue_idle_aggro.anm` `25/64` 运动骨骼、`krug_idle_aggro.anm` `28/46` 运动骨骼），实现 **74/74 条动画零静止帧**；
  - 从官方 Wwise `.bnk` / `.wpk` 声库解析并转码 **40 条** 原生野怪音轨至 `public/assets/audio/monsters/*.mp3`（每物种均涵盖 `attack / hit / aggro / death`，另含 `blue/red/dragon/herald/baron` 专属 `spawn`、`gromp_spit`、`crab_dash`、`dragon_fireball`、`herald_charge` 等特性音效）。
- **GPU 骨骼状态机与音画联动接入**：
  - `src/assets/LolModelLoader.ts` & `src/assets/WorldModelBank.ts`：新增 `preloadMonsterModels()` / `createMonsterVisual()` 接入 `LolSkeletalDriver` GPU `DataTexture` 蒙皮，并输出 `getBoneMatrixChecksum()` 实时动画校验接口；
  - `src/gameplay/JungleManager.ts` & `src/assets/AudioManager.ts` & `src/gameplay/CombatContext.ts` & `src/net/protocol.ts` & `src/gameplay/GameWorld.ts`：
    - 全 17 个野区营地 + 己方召唤峡谷先锋均升级为 6 态骨骼动作状态机（`spawn -> idle -> idle_aggro -> run/flee -> attack1/attack2/dash_windup/dash_hit -> death`），死亡时完整播放真实倒地动画后再淡出；
    - 普攻挥击、受击、拉仇恨、诞生、击杀与召唤先锋全事件直连 `AudioManager.playMonsterSfx()` 立体声定位播放，并移除 `GameWorld.ts` 中重复的旧版 Boss 吼叫占位触发；
    - 10 物种实测骨骼数：`blue(64) / red(69) / gromp(82) / wolf(61) / raptor(48) / krug(46) / crab(66) / dragon(106) / herald(76) / baron(131)`，Allied Herald `76` 骨骼。

### 3. Plan 3 — Complete 21-Screen 1:1 Wild Rift Client, HUD & 3-Stage EOG UI Overhaul (`IMG_9433` ~ `IMG_9471`)
- **`src/ui/QrCodeGenerator.ts` [NEW]**：零外部依赖纯 TypeScript ISO/IEC 18004 二维码（Versions 1–6，ECC-L，GF(256) Reed-Solomon 纠错）矢量 SVG 生成器，为真实 6 位联机房号生成可手机扫码直连的 `?room=XXXXXX` 二维码。
- **`src/ui/WildRiftClientModals.ts` [NEW]**：1:1 复刻 Wild Rift 锐利深靛底（`#0c1624`）+ `1.5px #c8aa6e` 细金边弹窗组件库：新手英雄欢迎礼横幅（`IMG_9433`）、右侧滑出好友抽屉 + 4 档在线状态金边气泡（`IMG_9441`）、新增好友双栏搜索弹窗（`IMG_9440`）、3 阶位置偏好排序弹窗（`IMG_9443`）、房间 6 位码 + 实时二维码下拉面板（`IMG_9445`）、3×4 触控数字键盘（`IMG_9446`）与载入路线地图浮层（`IMG_9462`）。
- **`src/config/playerProfile.ts`**：持久化扩展 `riotTag`、`welcomeClaimed`、`onlineStatus`、`customStatusText`、`level`、`xp`、`blueMotes`、`riftPathProgress`、`champScores` 与 `friendsList`，新增 `claimWelcomeGift()` / `updateOnlineStatus()` / `addFriendToProfile()` / `applyMatchProgression()`。
- **`src/ui/HeroSelectUI.ts`**：
  - 新增全屏巨神峰罗盘模式选择页 `phase = 'mode_select'`（`IMG_9448`）；
  - 重构组队大厅/匹配中/在线 P2P 房间（`IMG_9445/9449/9443/9446`），常驻右侧 24% 好友栏并直连实时二维码与 3×4 触控数字键盘进房；
  - 升级 96 刻度「进入对战」接受传送门（`IMG_9450`）、85% 满屏 3D 峡谷分路揭示（`IMG_9451`）与 5 列选人英雄池 + 图标筛选条/搜索 + 右侧 3+2 圆形技能珠 + 飞翼锁定按钮（`IMG_9453/9455`），完整保留黄色精粹 CDK、35 英雄 3D 皮肤试穿、魔女 2021 动态视频壁纸与 6 位码零中继 WebRTC P2P 联机。
- **`index.html` & `src/main.ts`**：升级 5V5 VS 载入屏（`IMG_9461/9462`），新增本机玩家银金顶冠与个人加载百分比、中轴峡谷小贴士、左侧路线地图开关、右侧翻牌统计与全队加油按钮。
- **`src/ui/HUDManager.ts` & `src/ui/OverheadBarsOverlay.ts` & `src/styles/main.css`**：
  - **3 态局内手游 HUD（`IMG_9464/9465/9466`）**：泉水内快捷买装自动展开为含装备名+绿色属性+价格的推荐卡，离泉水自动折叠为单枚 `38×38` 精简图标；泉水内主英雄头顶等级标动态切换为金色购物车徽章（`.oh-level-badge.fountain-cart`）；小地图右侧紧贴双键 `[⚙/🔇]`；右上角波罗表情泡；防御塔头顶数值血量与护盾标识；技能外圈浮动蓝色圆形 `⌃` 升级珠；
  - **3 阶段赛后结算流（`IMG_9467 -> IMG_9471 -> IMG_9470`）**：Stage 1 辐射能量线 `胜 利 / 失 败` 徽章 + 底部 4 栏成长条（经验/英雄分/蓝色晶石/峡谷之路）；Stage 2 皇家蓝竖旗对称双翼 `升级！` 金环庆典；Stage 3 全屏 10 人 5V5 战绩表（中轴 5 分路对齐脊线、6 格真实出装、双召唤师技能、可点击点赞 `👍`、`MVP`/`SVP` 盾标、装备/输出视图切换、升级横幅与战绩长图导出）；
  - 同步更新 `public/assets/local-manifest.json`（`v2.7.0`, `1,482` 资产）与 `public/sw.js`（`rift-moba-assets-v20`）。

### 4. Master End-to-End CDP Audit (`verify_v270_master_audit.mjs`) — 100% PASS
- **Build & Static Audit**：`npx tsc --noEmit && npm run build` 退出码 `0`；`DIST_ABS_ASSET_LEAKS: 0`；
- **全量 CDP 自动化验收（`0` Console Error、`0` HTTP 4xx/5xx Error）**：
  1. **21 屏 1:1 界面与多分辨率零溢出**：`852×393`（21 屏全覆盖）、`667×375`（iPhone SE 结算页）、`1280×720`（桌面端大厅）全部水平溢出 `0px`；
  2. **真机手游 & 下路 4 大缺陷验收**：`393×852 -> 852×393` 动态旋转后头顶血条 `cx=426px` 精准居中；22s 离屏兵线交火 `24/24` 小兵 `stuckWhiteCount=0`；下路 `37/37` 官方草丛可通行且外墙零黑缝；
  3. **10 种野怪 GPU 骨骼动画 + 40 条 Riot Wwise 音频**：10/10 物种全部挂载真实 GPU 骨骼（46–131 骨骼，7–9 片段），74/74 片段零静止帧；蓝 Buff 实时骨骼校验和变化 `558.1347 -> 761.7665`；击杀切换 `death` 骨骼动画；召唤峡谷先锋 76 骨骼生效；`40/40` 原生 Wwise 野怪音轨解码缓存，`played=32 / fallback=0`；
  4. **2 端 WebRTC P2P 好友开黑 + 实时扫码 + 3×4 触控键盘回归**：Tab 1 创建真实 6 位 P2P 房号并渲染可扫 SVG 二维码（`pathLen=3930`），Tab 2 通过 3×4 触控数字键盘输入 6 位码成功直连同步 2 名真人玩家。

| 欢迎礼横幅（`IMG_9433` 1:1）：金克丝霓虹涂鸦与领奖按钮 | 首页好友抽屉 + 4 档在线状态菜单（`IMG_9441` 1:1） |
| :---: | :---: |
| ![欢迎礼横幅实拍](./docs/releases/v2.7.0/01_welcome_banner.jpg) | ![好友抽屉与在线状态菜单实拍](./docs/releases/v2.7.0/02_home_friends_status.jpg) |

| 新增好友双栏弹窗（`IMG_9440` 1:1）：Riot ID 搜索与推荐玩家 | 全屏巨神峰模式选择页（`IMG_9448` 1:1）：金环罗盘与左侧模式轨 |
| :---: | :---: |
| ![新增好友弹窗实拍](./docs/releases/v2.7.0/03_add_friends_modal.jpg) | ![独立全屏模式选择页实拍](./docs/releases/v2.7.0/04_mode_select_fullscreen.jpg) |

| 3 阶位置偏好弹窗（`IMG_9443` 1:1）：偏好/次要/填补分路卡片 | 组队大厅实时可扫二维码下拉（`IMG_9445` 1:1）：6 位房号直连 |
| :---: | :---: |
| ![位置偏好弹窗实拍](./docs/releases/v2.7.0/05_role_preference_modal.jpg) | ![房间代码与扫码二维码实拍](./docs/releases/v2.7.0/06_party_room_qr_code.jpg) |

| 3×4 触控数字房间号键盘（`IMG_9446` 1:1）：大按钮退格与确认 | 匹配等候中大厅（`IMG_9449` 1:1）：计时顶拱与常驻好友侧栏 |
| :---: | :---: |
| ![3x4触控数字键盘实拍](./docs/releases/v2.7.0/07_room_code_numpad.jpg) | ![匹配等候大厅实拍](./docs/releases/v2.7.0/08_party_room_queueing.jpg) |

| 进入对战 96 刻度能量传送门（`IMG_9450` 1:1） | 85% 满屏 3D 峡谷分路揭示（`IMG_9451` 1:1） |
| :---: | :---: |
| ![进入对战传送门实拍](./docs/releases/v2.7.0/09_match_found_portal.jpg) | ![3D峡谷分路揭示实拍](./docs/releases/v2.7.0/10_role_reveal_3d_map.jpg) |

| 选人界面 5 列图鉴与 3+2 技能珠（`IMG_9455` 1:1） | VS 载入卡片（`IMG_9461` 1:1）：本机银金顶冠、进度%与小贴士 |
| :---: | :---: |
| ![选人锁定界面实拍](./docs/releases/v2.7.0/11_champ_select_picked.jpg) | ![VS载入10人卡片实拍](./docs/releases/v2.7.0/12_vs_loading_cards.jpg) |

| VS 载入路线地图浮层（`IMG_9462` 1:1）：分路位置与大小龙坐标 | 局内泉水 HUD（`IMG_9464` 1:1）：展开推荐装、头顶购物车、竖转横零偏移 |
| :---: | :---: |
| ![VS载入路线地图浮层实拍](./docs/releases/v2.7.0/13_vs_loading_route_map.jpg) | ![局内泉水HUD实拍](./docs/releases/v2.7.0/14_ingame_fountain_hud.jpg) |

| 局内对线 HUD（`IMG_9465/9466` 1:1）：单枚精简出装、波罗表情、零卡白小兵 | 下路草丛空气墙 & 外墙黑缝根治实拍（`BUG-M3/M4` + 塔数值血条） |
| :---: | :---: |
| ![局内对线HUD实拍](./docs/releases/v2.7.0/15_ingame_lane_hud_rotated.jpg) | ![下路草丛与外墙修复实拍](./docs/releases/v2.7.0/16_botlane_fixed_brushes_wall.jpg) |

| 蓝 Buff 真 GPU 骨骼呼吸动作实拍（10 野怪 74 动作 + 40 条官方 Wwise 音效） | 结算阶段 1（`IMG_9467` 1:1）：胜利徽章与底部 4 栏成长进度条 |
| :---: | :---: |
| ![野怪真骨骼动画实拍](./docs/releases/v2.7.0/17_jungle_monsters_animated.jpg) | ![结算阶段1胜利徽章与成长条实拍](./docs/releases/v2.7.0/18_eog_victory_crest.jpg) |

| 结算阶段 2（`IMG_9471` 1:1）：对称双翼皇家蓝竖旗升级庆典 | 结算阶段 3（`IMG_9470` 1:1）：全屏 10 人 5V5 战绩表、点赞与 MVP/SVP |
| :---: | :---: |
| ![结算阶段2升级庆典实拍](./docs/releases/v2.7.0/19_eog_levelup_medallion.jpg) | ![结算阶段3十人战绩表实拍](./docs/releases/v2.7.0/20_eog_10p_scoreboard.jpg) |

---

## [v2.6.1] - 2026-11-28
**主题：黄色精粹透明自动抠图图标零黑边全端替换 + 主基地 4 座野区能量门 1:1 精确墙柱坐标校准 + 全流程端到端模拟自查（发现并根治 11 项实战 Bug、全 35 英雄 × 175 技能命中 100% 验收、2 端 WebRTC P2P 好友开黑实测）**

### 1. Yellow Essence (`黄色精粹`) Auto-Cutout Transparent Icon Pipeline (Zero Black Edge)
- **`scripts/sync-v261-yellow-essence-icon.py` [NEW] & `public/assets/ui/lobby/yellow_essence.png` [NEW]**：
  - 从玩家提供原图执行自动背景剥离与边缘反污染（HSV 暖金/琥珀色度权重 + 多连通分量保留主晶石与 4 枚环绕碎晶 + 2px 外沿暗色毛边清除 + 紧贴包围盒 `bbox=(89,17,221,219)` 等比缩放居中），导出 `128×128 RGBA` 透明 PNG（`10,372 bytes`，像素审计 `dark_fringe_px === 0`、`border_opaque_px === 0`）；
- **`src/ui/HeroSelectUI.ts` & `src/config/skinEconomy.ts` & `src/styles/main.css`**：
  - 大厅顶栏余额、右侧 `精粹CDK` 快捷入口、黄色精粹 CDK 兑换中心、皮肤商城全卡片价签、英雄图鉴与选人界面皮肤胶囊全面切换为 `yellow_essence.png` 透明抠图图标（`.wr-ye-ico` / `.wr-ye-ico-sm` / `.wr-ye-ico-promo`），统一玩家可见货币命名为 **「黄色精粹」**，同时完整兼容本地存档 `yellowDiamonds` 字段与全部既有首发/签名 CDK；
  - 修复 `.wr-store-skin-media img` 后代选择器误命中锁标内 `14×14` 图标将其撑满卡片的 CSS 优先级冲突（改为直系子选择器 `.wr-store-skin-media > img` 并锁定 `.wr-ye-ico.wr-ye-ico-sm` 尺寸）；
- **`public/assets/local-manifest.json` (`v2.6.1`, `1,416` 资产) & `public/sw.js` (`rift-moba-assets-v19`)**。

### 2. Exact 1:1 Base Energy Gate Coordinates (Zero Shift, Zero Chewed Wall, Zero Rotation Inversion)
- **`scripts/sync-v260-clean-navgrid.py` & `src/config/riftNavData.ts`**：
  - 基于未雕刻的 `320×320`（`0.5u` 精度）官方 3D `sr_official_mapgeo.glb` 原始基地城墙柱脚实测 4 座主基地野区出入口精确几何中点、倾角与净宽：
    - `blue_gate_top`: `u: 0.1641, v: 0.6734, yaw: 3.1416, span: 5.00`
    - `blue_gate_bot`: `u: 0.3109, v: 0.8187, yaw: 1.7895, span: 4.61`
    - `red_gate_top`: `u: 0.6813, v: 0.1562, yaw: -1.4601, span: 4.53`
    - `red_gate_bot`: `u: 0.8281, v: 0.2969, yaw: -0.1107, span: 4.53`
  - 移除此前会啃穿红方下路基地石墙的圆形 `carve_super_disk(x, z, 3.0)`，替换为严格沿门法线与净宽定向雕刻的 `carve_gate_corridor(g)`；修正 Three.js Y 轴逆旋转符号（`lx = dx*cy - dz*sy; lz = dx*sy + dz*cy`），加入 4 门墙柱锚定自检断言，重新生成 `riftNavData.ts`（`18,461` 可通行格、`1` 个全连通可行走区域、`0` 浮空空气墙、`18` 蓝门格 / `16` 红门格、最小野怪营地 SDF `1.50`）；
- **`src/config/riftMap.ts` & `src/assets/BattlefieldMapBuilder.ts`**：
  - `RiftBaseGateSpec` 新增 `span` 实测门宽字段，`createBaseEnergyGateVisual()` 按 `span / 4.85` 精确贴合官方 3D `baseDoor` 石门、光幕与地面法阵，零移位零穿模。

### 3. 全流程端到端模拟自查：发现并根治的 11 项实战 Bug（问题 · 根因 · 修复 · 决策理由）
| 编号 | 暴露问题 | 根因分析 | 解决方案（涉及文件） | 为什么要这么解决 |
| :--- | :--- | :--- | :--- | :--- |
| **BUG-1** | 4 座主基地野区能量门整体偏入基地内院 `3.5u~6.2u`，红方下门石墙被挖缺，门碰撞角与 3D 渲染反向 | 旧门坐标系靠估算、圆形 `carve_super_disk` 半径 `3.0u` 啃穿相邻石墙，且 Python 脚本使用反转的 `cos(-yaw)/sin(-yaw)` | 从 `320×320` 原始 3D 城墙柱脚实测 4 门精确坐标/倾角/净宽；改为定向矩形 `carve_gate_corridor` 并修正旋转符号（`sync-v260-clean-navgrid.py`、`riftNavData.ts`、`riftMap.ts`、`BattlefieldMapBuilder.ts`） | 必须让 3D 墙柱、能量光幕与 NavGrid 碰撞门格源自同一份实测真值，才能彻底杜绝“视觉门与空气门错位” |
| **BUG-2** | 敌方英雄贴敌方能量门会被径向推入侧面墙角卡死；且从兵线绕进敌方基地后可反向“瞬移穿门逃出” | `clampToRiftNavGrid()` 以泉水点 `(-80, +80)` 径向推斥而非沿门法线推斥，且未区分内外侧符号与英雄半径 | 预计算 `PRECOMPUTED_GATES`，转换到门局部 `(lx, lz)` 保留 `sideSign = lz >= 0 ? 1 : -1` 沿法线精准双向阻挡并复核 SDF（`src/config/riftNavGrid.ts`） | 沿门局部法线推回且保持所在侧符号，既能实现英雄联盟官方“友军自由进出、敌军内外双向皆禁”规则，又绝不会把角色挤进两侧墙柱卡死 |
| **BUG-3** | 右键点地板、普攻自动贴步、联机远程点击移动与提伯斯召唤物可绕过敌方基地能量门 | `GameWorld.ts`（3 处）与 `BattlefieldManager.ts`（`SummonEntity`）调用 `clampToArena()` 时遗漏 `team` 参数 | 全部补传 `hero.team` / `this.team`（`src/gameplay/GameWorld.ts`、`src/gameplay/BattlefieldManager.ts`） | 碰撞边界函数只有拿到阵营信息才能触发能量门单向通行校验，统一补全所有移动入口可消除一切偷门漏洞 |
| **BUG-4** | 桌面端快捷施法无光标点时盲朝面朝方向放空；手动拖拽/鼠标指向特定敌人时仍误锁自动索敌的最近目标 | `handleDesktopSkillCast()` 在 `worldPoint === null` 时未回退到 `smartTarget`；`resolveAimTarget()` 忽略手动瞄准落点附近单位 | 新增 `findUnitNearPoint()` 并在手动拖拽/鼠标指向时优先锁定落点附近敌人，无光标点时回退智能目标（`src/gameplay/GameWorld.ts`） | 团战中玩家刻意拖动技能切后排时必须尊重瞄准落点，否则会频发“明明指着残血 ADC 却打在脚边前排坦克身上”的致命手操失误 |
| **BUG-5** | 联机自定义 5v5 红方好友可隔草丛/战争迷雾锁敌；且英雄被击飞或开启中娅金身期间仍能普攻 | `findSmartTarget()` 仅对 `localTeam` 校验 `fogHidden`；`triggerPlayerAutoAttack` / `executeHeroAutoAttack` 仅判断 `isStunned()` | 索敌统一改用蓝红双向对称 `isUnitVisibleToTeam(u, hero.team)`，同时在 `updateFogAndVision()` 零帧同步 `inBrushIndex`；普攻补齐 `!hero.isAirborne() && !hero.isInStasis()`（`src/gameplay/GameWorld.ts`） | 联机对战必须对蓝红双阵营执行完全对称的视野与控制法则，否则红方好友将获得“透视草丛”优势，击飞/金身期间偷 A 也会破坏竞技公平 |
| **BUG-6** | 好友联机房真人退房转 AI 后仍残留真人皮肤；选人界面切换英雄未带 `skinId` 时串用上一位英雄的皮肤 ID | `HostRoomAuthority.ts` `resetSeatToBot()` 漏置 `skinId = 'classic'`；`update_pick` 切英雄时未重置默认皮肤 | 退房转人机强制归零 `seat.skinId = 'classic'`，切换新英雄且未传 `skinId` 时自动重置 `'classic'`（`src/net/HostRoomAuthority.ts`） | 防止跨英雄无效皮肤 ID 导致 3D 模型或原画回退异常，并守住“全人机默认经典皮肤”约定 |
| **BUG-7** | 同浏览器刷新主标签页后开第二页或复制标签页加入 6 位 P2P 好友房，提示“未找到房间” | `playerProfile.ts` `resolveTabClientId()` 在主标签页刷新触发 `pagehide` 清除 `ACTIVE_PRIMARY_KEY` 后，因命中 `sessionStorage` 缓存提前 return 未重启心跳，导致第二页撞用同一 `clientId` 被 `MqttWssSignal` 当自发消息静默丢弃 | 只要无其他活跃标签页持有主心跳即重新拉起心跳；若检测到撞 ID（含 Chrome 复制标签页）自动铸造独立 `peerId`，并保护 `localStorage` 原主 ID 不被副页覆盖（`src/config/playerProfile.ts`） | 玩家常在同一浏览器双开标签页测试开黑房或分享链接，确保任意刷新/双开/复制标签页均拥有独立 P2P 身份才能让 6 位房号秒连不翻车 |
| **BUG-8** | 皮肤商城卡片右下角锁标内的 `14×14` 黄色精粹图标被撑大至占满整张皮肤卡面 | `.wr-store-skin-media img` 后代选择器优先级高于 `.wr-ye-ico-sm`，将锁标内 `<img>` 强制拉伸为 `width: 100%; height: 100%` | 改为直系子选择器 `.wr-store-skin-media > img` 并为 `.wr-ye-ico.wr-ye-ico-sm` 锁定 `14px × 14px` 与 `object-fit: contain`（`src/styles/main.css`） | 精确限定卡片封面图选择器并提升小图标自身隔离度，彻底杜绝后续任意容器内嵌图标被外层封面规则污染 |
| **BUG-9** | 拉克丝 R「终极闪光」是全 35 英雄中唯一使用原生 `window.setTimeout(..., 650)` 的技能，脱离游戏仿真时钟且退局/重开后仍可能误触发 | 延迟伤害回调挂在浏览器宏任务队列上，不受暂停、步进仿真与 `cleanupMatch()` 管控 | 改为 `ctx.startChannel` 不可打断确定性蓄力通道（`duration: 0.65`, `uninterruptible: true`, `allowMove: false`）（`src/heroes/skillExecutors.ts`） | 所有技能计时必须由 `GameWorld` 统一驱动与销毁，既彻底消除退局/换局后的悬空回调崩溃风险，又保证大招命中时机帧级确定 |
| **BUG-10** | 菲奥娜 W「劳伦特心眼刀」在 `0.75s` 招架结束时的反刺方向可能偏离施法瞬间画出的蓝色激光预告 | `HeroEntity.ts` 在 `fiora_w_active` 结束时读取实时的 `this.facingYaw`，若招架期间玩家输入移动或自动转向即导致反刺判定打偏 | 施法瞬间写入锁定向量 `fiora_w_dx / fiora_w_dz` 并清零当前移动输入，结束反刺严格沿锁定向量判定（`src/heroes/executors/topExecutors.ts`、`src/gameplay/HeroEntity.ts`） | 招架反刺属于高风险高回报关键技能，伤害判定必须与玩家看到的视觉激光 1:1 重合才符合动作游戏“所见即所中”原则 |
| **BUG-11** | 对局结算弹窗顶部「全员数据·MVP (10人)」按钮被下方 `VICTORY` 徽章金冠轻微遮挡 | `.eog-banner-wrap` 使用了 `-18px` 负上边距叠加 `.eog-helmet-crest` `-12px` 负顶距 | 将 `.eog-banner-wrap` 调整为正间距 `14px auto 4px`（紧凑横屏 `8px auto 2px`）并微调徽章顶距 `-6px`（`src/styles/main.css`） | 在不挤压 10 人数据表与按钮空间的前提下留出清晰层次呼吸感，确保桌面端与手机横屏结算页零遮挡 |

### 4. End-to-End Automated Playthrough Audit (`verify_v261_full_playthrough_audit.mjs`)
- **Build & Static Audit**：`tsc --noEmit && vite build` 零错误；`DIST_ABS_ASSET_LEAKS: 0`；
- **6 大流程全量 CDP 验收 100% PASS（`0` HTTP Error、`0` Console Error）**：
  1. **黄色精粹透明抠图 + CDK + 商城**：大厅 2 处、CDK 弹窗 3 处、皮肤商城 39 处 `img.wr-ye-ico` 全数加载 `128×128 RGBA` 透明底，`maxSmW: 14, maxSmH: 14`，CLI 现铸签名码与新手码连兑至 `576` 精粹并成功解锁 3D 史诗皮肤；
  2. **2 端真实 WebRTC P2P 好友开黑**：桌面端房主（`1280×720`）创建 6 位房号 + 刷新后与手机端好友（`852×393`）自动隔离独立 `peerId`，通过 WebRTC `p2p_direct` 直连进房、联机选人切换英雄自动重置经典皮肤、全人机经典皮肤、双端 12.1s 同步载入 5v5 峡谷并实时同步移动端红方镜像操作与位移；
  3. **主基地 4 座野区能量门 12/12 双向校验**：蓝上/蓝下/红上/红下 4 门「友军自由进出 + 敌军外侧阻挡 + 敌军内侧阻挡」12 项全过，3D 近景实拍门柱完全严丝合缝；
  4. **全图 16 段跨区 A\* 无空气墙实走**：覆盖蓝红全野区 6 营地、大小龙坑、河道、上中下三路及双基地，16/16 长距离实走零卡墙；
  5. **全 35 英雄 × 5 战斗动作（普攻 + Q/W/E/R）= 175/175 实机命中审计**：含拉克丝 R、拉克丝 E2 引爆、锐雯 R2 疾风斩、菲奥娜 W 反刺、菲兹 R 巨鲨与亚索 R 击飞大招全数命中生效，`0` 失败、`0` NaN；
  6. **完整单局生命周期 + BUG-4/5 实战回归**：泉水买/卖装备、手动瞄准切目标、击飞/金身禁普攻、蓝红双向草丛隐身、按正统防偷家顺序击破中路 T1→T2→T3→水晶→双门牙塔→主水晶核爆并进入零遮挡 `VICTORY` 结算面板。

| 大厅首页黄色精粹抠图实拍：顶栏余额与右侧「精粹CDK」零黑边零方框 | 黄色精粹 CDK 兑换中心：新手码 + 服主签名码实时到账与明细记录 |
| :---: | :---: |
| ![大厅首页黄色精粹零黑边实拍](./docs/releases/v2.6.1/01_lobby_home_yellow_essence.jpg) | ![黄色精粹CDK兑换中心实拍](./docs/releases/v2.6.1/02_cdk_modal_yellow_essence.jpg) |

| 黄色精粹皮肤商城：全 39 处 `14px` 精粹图标清晰无溢出、史诗皮肤解锁同步 | 2 端好友 WebRTC P2P 联机选人：6 位房号秒连、源计划亚索锁定待好友 |
| :---: | :---: |
| ![黄色精粹皮肤商城实拍](./docs/releases/v2.6.1/03_store_yellow_essence.jpg) | ![2端P2P好友联机选人实拍](./docs/releases/v2.6.1/04_p2p_friends_room_draft.jpg) |

| 手机横屏 852×393 红方好友 P2P 镜像实战：劫出泉水实时直连同步 | 蓝方主基地野区能量门 3D 实拍：石门与能量光幕 1:1 居中紧贴两侧石柱 |
| :---: | :---: |
| ![手机端红方好友P2P同步实战](./docs/releases/v2.6.1/05_p2p_friends_mobile_ingame.jpg) | ![蓝方基地野区能量门精确对齐3D实拍](./docs/releases/v2.6.1/06_blue_base_gate_exact_3d.jpg) |

| 红方主基地野区能量门 3D 实拍：敌方亚索被精准阻挡在红门光幕外沿 | 完整单局胜利结算实拍：防偷家链推水晶核爆胜利、徽章与页签零重叠 |
| :---: | :---: |
| ![红方基地野区能量门精确对齐3D实拍](./docs/releases/v2.6.1/07_red_base_gate_exact_3d.jpg) | ![完整单局胜利结算弹窗实拍](./docs/releases/v2.6.1/08_match_end_victory_lifecycle.jpg) |

| 技术对比（NavGrid 修复前 vs 修复后）：4 座基地能量门彻底对齐石墙豁口、红下石墙零啃缺 |  |
| :---: | :---: |
| ![4座基地能量门NavGrid修复前后技术对比](./docs/releases/v2.6.1/09_dev_base_gates_before_after.jpg) |  |

---

## [v2.6.0] - 2026-11-28
**主题：全图空气墙清零与 3D 真岩壁 NavGrid 重构 + 双端 AI A\* 防卡墙与 4 态“兵进塔再拆塔”状态机 + 默认原始经典皮肤 & 黄钻皮肤商城与离线签名 CDK 兑换体系 + 稳 60fps+ 全链路性能优化 + 手机多指虚拟摇杆永不消失根治 & ModelViewer.lol 资产管线评估**

### 1. Zero Air-Walls Pure-3D NavGrid & 80×80 A\* Pathfinding
- **`scripts/sync-v260-clean-navgrid.py` [NEW] & `src/config/riftNavData.ts` & `package.json` (`sync-v260-navgrid`)**：
  - 彻底弃用易产生“隐形肥边”的旧版 2D 小地图脏底图，改由真实 3D 地形网格 `sr_official_mapgeo.glb` 提取竖直阻挡岩壁（`y ∈ [1.15, 4.80]` 且 `|ny| < 0.72`），结合连通分量过滤消除全部 `<= 28` 格浮空碎点空气墙，精确保留 37 处草丛内腔、17 处野怪营地与 4 座精准基地能量门（`18` 蓝门格 / `18` 红门格）；
  - 产出 `18,473 / 25,600` 可通行格，全图在 `sdf >= 0.72` 英雄实际净空下收敛为 **`1` 个全连通可行走区域**（彻底打通此前被空气墙完全封死的红方蓝 Buff / 魔沼蛙 / 三狼 236 格野区）、**`0` 处浮空碎点空气墙**；
- **`src/config/riftNavGrid.ts` & `src/config/riftMap.ts`**：
  - 新增 80×80 等效网格 8 向 **A\* 寻路器 `findRiftPath(start, goal, team)`** 与视线拉直（String-Pulling），并升级 `hasRiftLineOfSight()` 支持敌方基地能量门阻挡感知。

### 2. Dual-Team AI Anti-Stuck Navigation & 4-State Minion-First Turret Siege
- **`src/gameplay/CombatContext.ts` & `src/gameplay/GameWorld.ts`**：
  - 在 `CombatContext` 暴露 `getTurretCurrentTarget(turretUid: string): CombatUnit | null`，供蓝红双端 AI 实时获知防御塔当前锁敌目标；新增 `verifyV260Showcase()` 自动化验收钩子；
- **`src/gameplay/RiftAI.ts` & `src/gameplay/BattlefieldManager.ts`**：
  - **A\* 导航 + 卡死自愈**：`moveToward()` 在存在岩壁阻挡时自动调用 `findRiftPath()` 绕行；内置 `0.55s` 位移停滞看门狗（实际位移 `< 0.35u` 立即刷新路径并注入法线垂直滑脱），同时在索敌扫描中强制校验 `hasRiftLineOfSight()` 杜绝隔墙顶墙；
  - **蓝红双端统一 4 态“兵进塔再拆塔”状态机**：
    1. 塔锁自己（`getTurretCurrentTarget(t.uid) === ai`）立即撤出 `attackRange + 1.8u` 重置塔仇恨；
    2. 无健康己方小兵在塔内抗伤时，平稳待机于 `attackRange + 2.2u` 塔外等兵线或清理敌兵，消除塔边反复进出抽搐；
    3. `hasHealthyMinionsTanking()` 为真时自动推入塔圈专注点塔（身处塔内禁止非斩杀摸敌方英雄招惹塔仇恨）；
    4. 抗塔小兵阵亡或残血低于阈值时 `1.2s` 内迅速撤出塔圈；
  - 在 `BattlefieldManager` 新增 `spawnTestMinion(team, lane, pos, kind)` 供确定性攻防验收测试调用。

### 3. Classic-Default Skins, Yellow Diamond (黄钻) Lock & Offline-Signed CDK Economy
- **`src/config/playerProfile.ts`**：
  - 在 `lol_mid_mobile_profile_v2` 持久化 `yellowDiamonds`（默认 `0`）、`unlockedSkins[]`（默认 `[]`）与 `redeemedCdks[]`（单设备永久防重）；
- **`src/config/skinEconomy.ts` [NEW] & `scripts/generate-cdk.mjs` [NEW] & `package.json` (`generate-cdk`)**：
  - 全 35 英雄默认仅拥有 `'classic'` 原始经典皮肤，全部 **19 款非原皮统一上锁**（15 款官方炫彩/重绘 `188` 黄钻，4 款独立 3D 史诗皮肤 `388` 黄钻）；
  - 实现纯前端零服务器 **双轨离线加密 CDK 引擎**：内置纯同步 SHA-256 校验 8 枚带盐哈希首发礼包 CDK（Track A），同时支持离线验签 `WR26-<TIER><R2>-<R4>-<SIGN4>` 格式服主发码（Track B，可通过 `npm run generate-cdk -- --amount <100|188|388|688|1888|5000> --count <N>` 无限铸造）；
- **`src/ui/HeroSelectUI.ts` & `src/main.ts` & `src/styles/main.css`**：
  - 大厅顶栏接入实时黄钻余额（`#wr-yellow-diamond-count`）与 `+` 直达「黄钻 CDK 兑换中心」，右侧入口接入「黄钻CDK」，商城全面升级为「黄钻皮肤商城」（按全部/3D史诗/炫彩/未解锁筛选，支持一键黄钻解锁与 3D 试穿）；
  - 英雄图鉴、单人选人与联机选人皮肤胶囊对未解锁皮肤显示 `🔒` 与黄钻价签，支持 3D 实时试穿并弹出内联「黄钻解锁 / CDK 兑黄钻 / 切回经典」条；选人锁定与超时自动锁定均阻止未解锁皮肤入局，且 `main.ts` `startMatchFlow()` 实装二次强校验与全人机强制 `'classic'` 原皮。

### 4. 60fps+ Smoothness & Anti-Stutter Pipeline
- **`src/assets/WorldModelBank.ts` & `src/engine/RenderEngine.ts`**：
  - 关闭 248,402 三角面静态 `sr_official_mapgeo.glb` 的 `castShadow = false`（完整保留官方烘焙地形阴影与墙脚 AO，动态阴影专供英雄/防御塔/小兵/野怪）；
  - `renderer.shadowMap.autoUpdate = false` 配合 `shadowStride` 调度 + **Frame-Time Governor v2**（`1.2s` 滑动帧窗，DPR 下限 `0.72` 并动态调节阴影步频与粒子预算）+ `prewarmShaders()` 进场预编译着色器与 `getRenderTelemetry()` 遥测；
- **`src/gameplay/HeroEntity.ts` & `src/gameplay/GameWorld.ts` & `src/engine/VFXManager.ts`**：
  - `HeroEntity` 缓存 `stealthMaterials[]` 与 `lastVisualOpacity` 脏检，稳态行走期间 **0 次 `root.traverse()`**（保留 `lmesh` GPU 蒙皮零克隆约束），并引入按镜头距离分层的 `60Hz / 30Hz / 跳过` 骨骼动画 LOD；
  - `GameWorld` 复用 `tmpCamFocusVec / tmpVisionPosVec` 零 GC 临时向量并将 `updateFogAndVision()` 节流至 `15Hz`（插眼/验收强制 `visionDirty` 即刻刷新）；`VFXManager` 复用共享 `sharedUnitRing` 几何体；
- **`src/ui/MinimapOverlay.ts` & `src/ui/HUDManager.ts`**：
  - 小地图战争迷雾改为预烘焙 `64×64` 离屏径向羽化图章 `visionStampCanvas` + `10Hz` 重绘；
  - `#hud-ally-monitors`、`#hud-target-bar`、`#hud-buff-strip`、`#hud-quick-buy`、`#hud-portrait-locks` 全面改为 **持久 DOM 对象池原地更新**，彻底消除战斗期间 `innerHTML` 暴力销毁重建导致的布局抖动与触摸断流；
- **`public/sw.js` (`rift-moba-assets-v18`) & `public/assets/local-manifest.json` (`v2.6.0`)**。

### 5. Virtual Joystick Disappearance & Multi-Touch Conflict Root-Cause Fix
- **`src/input/TouchInputManager.ts`**：
  - 建立基于原生 `TouchEvent` 的物理触点池对账机制（`activeTouches`），当移动端浏览器在多指交互/边缘滑动时误派发 `pointercancel` 时，只要对应物理手指仍按在屏幕上即自动无缝切入触控回退跟踪（`moveFallbackTouchId` / `pointerCancelRecoveredCount`），绝不隐藏摇杆或清零移动向量；
  - 以精确可点击控件选择器 `EXACT_CONTROL_SELECTOR` 替代粗粒度 `.hud-interactive` 拦截；扩大左半屏摇杆响应区至 `x < 0.52w && y > 0.16h`；接入 `setPointerCapture`、窗口失焦/尺寸切换/超时僵尸指针自愈看门狗与移动端常驻淡雅摇杆指引，暴露 `getDiagnostics()`；
- **`src/ui/HUDManager.ts` & `src/styles/main.css`**：
  - 为 `#hud-layer` 与全部 HUD 按钮声明 `touch-action: none`；饰品眼/附魔/先锋/成就/信号/状态标/快捷买装/锁敌头像统一采用多指安全 `pointerdown (preventDefault + stopPropagation)` + 合成 `click` 兜底；
  - `#hud-quick-buy` / `#hud-portrait-locks` / `#hud-buff-strip` 容器自身设为 `pointer-events: none`（仅内部胶囊按钮为 `auto`），消除回城/金币足够买装时容器遮挡左手摇杆的死区；顺手修复手机横屏下 `.hud-announcer` 长文本被动提示左缘微裁问题。

### Root-Cause Bug Fixes
1. **红方蓝 Buff / 魔沼蛙 / 三狼整片野区及 35+ 路中浮空空气墙阻挡行走**：
   - **Root Cause**：旧 NavGrid 融合了 2D 脏底图并将低矮岩块/树冠压成实心墙，在英雄 `sdf >= 0.72` 净空下将全图切割为 35 个孤立碎片并残留 167 格路中浮空空气墙。
   - **Fix**：`sync-v260-clean-navgrid.py` 改为纯 3D 竖直阻挡岩壁提取 + 连通分量去噪，全图收敛为 `1` 个连通区域与 `0` 碎点。
2. **敌我 AI 遇到龙坑/野区弧墙卡死，且无兵越塔/抗塔小兵死后不撤**：
   - **Root Cause**：旧 `RiftAI` 缺全局 A\* 寻路、缺墙体视线过滤与停滞自愈，且推塔逻辑不感知 `turret.currentTarget`、无塔外待机缓冲。
   - **Fix**：接入 80×80 A\* 寻路 + `0.55s` 停滞脱困 + LOS 索敌校验 + 4 态推塔与塔仇恨秒撤状态机。
3. **团战掉帧与手机端帧率波动**：
   - **Root Cause**：24.8 万面静态 `mapgeo` 开启 `castShadow = true` 吞噬 40%+ GPU 阴影预算；10 英雄每帧递归 `traverse`；视野 60Hz 全量重建 + 小地图每 2 帧 40+ 次 `createRadialGradient` + HUD 高频 `innerHTML` 重排。
   - **Fix**：全链路 8 项 GPU/CPU/DOM 优化 + Frame-Time Governor v2 + `prewarmShaders()`。
4. **手机走位到特定区域或同时按饰品眼/状态标/快捷买装时虚拟摇杆自动消失或锁死**：
   - **Root Cause**：部分 HUD 按钮缺少 `touch-action: none` 与 `pointerdown.preventDefault()` 引发系统手势 `pointercancel` 直接销毁摇杆；`#hud-quick-buy` 等容器 `.hud-interactive` 挡住左手区；`innerHTML` 销毁正在按下的按钮；缺少 `TouchEvent` 物理触点对账与僵尸指针回收。
   - **Fix**：物理触点对账无缝承接 `pointercancel` + 持久 HUD DOM 池 + 容器 `pointer-events: none` + 全量多指安全事件与看门狗回收。

### Verification & Test Screenshots (`verify_v260_all.mjs`)
- **Build & Static Audit**：`tsc --noEmit && vite build` 零错误；`DIST_ABS_ASSET_LEAKS: 0`；
- **Headless Chrome CDP 全量验收 100% PASS（`0` HTTP Error、`0` Console Error）**：
  - **皮肤经济 & 离线 CDK**：CLI 现场铸造 `WR26-...` 388◆ 签名码 -> 初始 `0◆` -> 非法码拦截 -> 首发码 `RIFT-VIP-188A` 兑 `+188◆` -> 防重拦截 -> 签名码兑 `+388◆` 至 `576◆`（2 条记录）-> 商城默认 `19/19` 上锁 -> 解锁 3D 史诗 `388◆` + 炫彩 `188◆` 后 `2 owned / 17 locked / 0◆` -> 余额不足拦截 -> 刷新持久化验证 -> 图鉴 3D 试穿锁标与解锁条 -> 选人锁定拦截未解锁皮肤；
  - **空气墙清零**：5/5 关键路径实走全过（`red_bluebuff_to_mid: 0.71u`、`red_gromp_to_wolves: 1.02u`、`mid_banana_to_river: 0.64u`、`blue_gate_ally_pass: 0.43u`、`blue_gate_enemy_block: blocked @ 6.7u`）；
  - **双端 AI 防卡死 + 4 态推塔**：全图 9 名 AI 14s 游走 `0` 卡死（位移 `62.03u ~ 109.14u`）；Phase 1 无兵时蓝红双端 AI 稳守塔外（`12.52u / 12.49u`, `tookTurretHit: false`）；Phase 2 小兵进塔后双端 AI 步入 `4.15u / 3.81u` 分别打出 `317 / 382` 塔伤；Phase 3 清兵后 1.2s 内双端 AI 迅速撤至 `10.63u / 10.53u`；
  - **60fps+ 性能遥测**：`mapgeoMeshCount: 61, mapgeoCastShadowCount: 0`、`stealthTraverseDelta30Frames: 0`、`shadowAutoUpdate: false`、`shadowStride: 2`、`calls: 51`、`buffSameNode: true, allySameNode: true`；
  - **852×393 手机多指摇杆压测**：`qbPtr=none, hud=none, ward=none`；左手拖动（`0.872, -0.49`）期间同时点按普攻/Q/饰品眼/状态标保持连续激活；注入模拟 `pointercancel` 后自动无缝切入物理触点跟踪（`pointerCancelRecoveredCount: 1, moveFallbackTouchId: 101, vec=(0.7, -0.714)`）；松手归零且淡雅指引常驻、零僵尸锁死。

| 黄钻 CDK 兑换中心：首发礼包码与 CLI 离线签名码实时到账与记录 | 黄钻皮肤商城：全 19 款非原皮默认上锁，解锁史诗/炫彩状态同步 |
| :---: | :---: |
| ![黄钻CDK兑换中心实测](./docs/releases/v2.6.0/01_lobby_yellow_diamonds_cdk.jpg) | ![黄钻皮肤商城实测](./docs/releases/v2.6.0/02_store_locked_and_unlocked.jpg) |

| 英雄图鉴未解锁皮肤 3D 试穿：锁头价签 + 内联黄钻解锁/CDK 引导条 | 红方蓝 Buff 野区实走验收：源计划亚索畅行原封锁野区符文中心 |
| :---: | :---: |
| ![英雄图鉴未解锁皮肤3D试穿](./docs/releases/v2.6.0/03_gallery_locked_skin_tryon.jpg) | ![红方蓝Buff空气墙清零实拍](./docs/releases/v2.6.0/04_red_jungle_airwall_cleared.jpg) |

| AI 4 态推塔 Phase 1（无兵）：我方 AI 诺手稳守敌塔外待机不硬扛 | AI 4 态推塔 Phase 2（兵进塔）：小兵抗激光，我方 AI 进塔猛拆并闪白掉血 |
| :---: | :---: |
| ![AI无兵塔外平稳待机实拍](./docs/releases/v2.6.0/05_ai_wait_outside_turret.jpg) | ![AI随兵进塔拆塔实拍](./docs/releases/v2.6.0/06_ai_siege_with_minions.jpg) |

| 852×393 手机多指压测：同按普攻/插眼/状态标并抵御 pointercancel 摇杆常亮 | NavGrid 空气墙修复前后对比：35 碎块 + 167 碎点 -> 1 连通全图 0 碎点 |
| :---: | :---: |
| ![手机横屏多指虚拟摇杆实测](./docs/releases/v2.6.0/07_mobile_852_joystick_multitouch.jpg) | ![NavGrid空气墙清零前后对比](./docs/releases/v2.6.0/08_dev_airwalls_before_after_navgrid.jpg) |

---

## [v2.5.0] - 2026-11-28
**主题：10 项全量核心修复与 1:1 官方级体验升级 —— 1:1 对齐手游载入页 + 877 株 Riot 官方 Map11 3D 草丛与双向草丛隐身 + 防御塔范围圈默认隐藏（仅进敌塔显圈）+ 3D 地形融合防小兵穿墙进野区 + 死亡期间技能正常冷却 + 防御塔真视锁敌与真实塔伤 + 炮车出兵节奏与小兵随时间成长 + 移除野怪自动连线 + 58 张官方高清 VFX 替换 1D LUT & 亚索 W 弧形 3D 风墙/3D 旋风重构 + 统一打击反馈总线（英雄/防御塔受击闪白与火花 + 35 英雄专属普攻弹道）**

### 1. 1:1 Wild Rift Loading Screen & Official Summoner Icons
- **`scripts/sync-v250-official-brushes-and-icons.py` [NEW] & `package.json` (`sync-v250-assets`) & `public/assets/local-manifest.json` (`v2.5.0`, `1,415` 项) & `public/sw.js` (`rift-moba-assets-v17`)**：
  - 自托管 10 枚 Riot 官方召唤师头像 `public/assets/ui/profile/icon_00.webp` ~ `icon_09.webp`；
- **`index.html` & `src/main.ts` & `src/styles/main.css`**：
  - 移除旧版中央 VS 徽章分隔条（`.wr-vs-center-divider`），保留纯净留白间距 + 左侧边缘圆形定位徽标（`.wr-vs-side-badge`）与明亮云雾峡谷底图 `sr_parties_bg.jpg`；
  - 10 张高瘦英雄原画卡（5 蓝上 + 5 红下，皮肤金框 + 本机玩家卡顶部金色流光与 `#e8d068` 金色玩家名），底部三段式标准信息行 `[双召唤师技能] | [圆形官方头像 + summoner_icon_ring.png] | [无框发光基石符文]`，底部全宽 3px 冰蓝加载条与右缘实时百分比 `#loading-pct-label`（`17% → 100%`）；全量适配 `1280×720`、`852×393`、`667×375`。

### 2. 877 Official Riot Map11 3D Brush Tufts (37 Clusters) & Bidirectional Brush Stealth
- **`scripts/sync-v250-official-brushes-and-icons.py` & `src/config/riftBrushData.ts` [NEW] & `src/config/riftMap.ts` & `src/assets/BattlefieldMapBuilder.ts`**：
  - 从 Riot Patch 16.23 `Map11 base.mapgeo` 原始 `sru_brush` 网格逐株提取全部 **877 株官方草丛坐标**并聚类为 **37 处标准峡谷草丛区块**（导出 `RIFT_BRUSH_SPOTS` 与 `160×160` zlib+base64 O(1) 像素精确查询表 `getRiftBrushIndex` + `getAramBrushIndex`）；
  - 删除程序化深绿脚垫 `padInst`，将全部 877 株官方草丛合批装配至 2 组 `InstancedMesh`（GPU 顶点风动摇曳 + O(1) 英雄进草摇动反馈），100% 精准覆盖地表烘焙阴影，零裸露黑影；
- **`src/gameplay/GameWorld.ts` & `src/gameplay/HeroEntity.ts` & `src/gameplay/RiftAI.ts` & `src/gameplay/CombatContext.ts` & `src/ui/OverheadBarsOverlay.ts`**：
  - 建立蓝红对称视野与草丛占用集（`teamVisionCircles` / `teamVisionBrushes` + `isUnitVisibleToTeam`），进草后敌方 AI / 小兵 / 召唤物立即脱战丢失仇恨，己方放眼或同草即刻反隐；
  - `HeroEntity.updateStealthVisual()` 直接在现有材质上调整 `m.transparent / m.opacity = 0.46`（**严禁 `.clone()` / `needsUpdate = true`，100% 完整保留 v2.4.0 `lmesh` GPU 硬件骨骼蒙皮着色器**），头顶渲染青蓝 `草丛隐身` 状态芯片（`.oh-status-chip.stealth`）。

### 3. Turret Range Ring Visibility (Option A) & True-Sight Turret Combat Rework
- **`src/gameplay/BattlefieldManager.ts` & `src/gameplay/ProjectileSystem.ts` & `src/gameplay/GameWorld.ts`**：
  - **防御塔攻击范围圈默认隐藏（`syncRangeRingVisibility`）**：友方防御塔范围圈始终隐藏；敌方防御塔仅在存活本地玩家踏入 `TURRET_STATS.attackRange + localPlayer.radius` 范围内或被该塔锁定时亮起（有小兵抗塔呈琥珀色，锁定玩家/无小兵呈猩红警示），走出范围立即熄灭；
  - **防御塔索敌与真实伤害全链路修复**：
    - 索敌半径纳入目标碰撞体积 `u.radius`；
    - 防御塔具备官方 **True Sight 真视**（无视草丛隐身与隐身技能，进塔必锁）；
    - 首次锁定越塔英雄时立即将开火前摇压至 `<= 0.22s`，不再发呆；
    - 修复 `ProjectileSystem.ts` L520 缺失 `blockedByWindWall !== false` 判断导致敌方炮弹被亚索风墙吞掉的缺陷；
    - 炮弹由塔尖 `y = 5.15` 精确俯冲至目标中心 `y = 1.15`，按一塔/二塔/高地门牙分层基础伤害（`185 / 215 / 245`）+ `30%` 护甲穿透 + 递增连击加成，完整护盾吸收时弹出 `护盾 -xxx` 提示。

### 4. 3D-Mapgeo-Fused Sealed NavGrid, 4-Layer Anti-Wall Minions & Siege/Time-Scaling Curve
- **`src/config/riftNavData.ts` & `src/config/riftNavGrid.ts` & `src/config/riftMap.ts` & `src/gameplay/BattlefieldManager.ts`**：
  - 融合 Riot `Map11 base.mapgeo` 3D 岩壁投影与 `r = 0.95u` 草丛内腔雕刻重建 `160×160` 封闭 NavGrid & SDF（`16,013/25,600` 可通行格，封堵全部 3,040 处旧岩壁渗漏点）；新增 `hasRiftLineOfSight()` 与 `getDistanceToSpecificLane()`；
  - 实装小兵 4 层防穿墙/防进野区护栏：分路脱战牵引阈值（`> 7.4u` 强制折返兵线）、墙体视线遮挡检测（隔墙绝不追击野区目标）、兵线走廊索敌约束（`<= 7.8u`）、墙面切向转向与 `separateMinions(ctx)` 分离推挤后二次合法性回夹；
- **`src/config/constants.ts` & `src/gameplay/BattlefieldManager.ts`**：
  - 新增 `shouldWaveSpawnSiege(waveNumber, elapsedSec)`：第 1~2 波无炮车，`1:30–7:00` 每 3 波 1 辆，`7:00–12:00` 每 2 波 1 辆，`12:00+` 每波必出炮车；
  - 新增 `getMinionScaledStats(kind, elapsedSec)`：从 `2:00` 起每 `90s` 提升 1 阶（最高 12 阶）同步成长血量、攻击与双抗，`10:00+` 全兵线移速 `+12%`。

### 5. Official VFX Replacement (58 Textures), 1:1 Yasuo W Wind Wall + 3D Tornado & Unified Combat Impact Bus
- **`scripts/sync-v250-official-brushes-and-icons.py` & `public/assets/vfx/*/*.webp` & `src/assets/VfxTextureBank.ts`**：
  - 全面替换 52 张误抓取的 1D LUT 渐变条纹与 6 张新增通用/风墙贴图（共 58 张官版高清 WebP：`common/hit_{phys,magic,turret}.webp`、`yasuo/windwall_{main,dust,crack,block}.webp` 等，滚动画布贴图启用 `THREE.RepeatWrapping`）；
- **`src/gameplay/ProjectileSystem.ts` & `src/heroes/skillExecutors.ts`**：
  - **亚索 W「风之障壁」1:1 重构**：双层曲面 3D `CylinderGeometry` 弧形气墙 + UV 高速向上滚动 `windwall_main.webp / windwall_dust.webp` + `NormalBlending` 地面裂隙 `windwall_crack.webp`（底层辅以青光溢流）+ `0.28s` 由 `0.6u → 3.4u` 向前推展 + 宽胶囊段防漏穿透判定 + 挡弹爆发 `windwall_block.webp` 与 `风墙格挡!` 飘字；同步将亚索 Q3 升级为旋转 3D 锥形龙卷风；
- **`src/engine/VFXManager.ts` & `src/assets/WorldModelBank.ts` & `src/gameplay/HeroEntity.ts` & `src/gameplay/GameWorld.ts` & `src/heroes/{skillExecutors,executors/*}.ts`**：
  - 新增统一战斗打击反馈总线 `VFXManager.spawnCombatImpact()`，接入 `GameWorld.dealDamage()`（按物伤/法伤/真伤/暴击/塔伤区分官方火花与冲击波，并对高频 DoT 做 `90ms` 单目标防刷屏节流）；
  - 为 `TurretEntity`、`CoreStructureEntity`（水晶/高地水晶）与 `HeroEntity` 实装高辨识度受击闪白（`TurretVisualHandle.setHitFlash()` / 英雄 `0.09s` / `0.55` 发光强度）；
  - 为全部 13 位远程及近战英雄配置专属普攻弹道与命中贴图，彻底清除跨英雄借用 `yasuo/weapon_trail.webp` 与 `yasuo/r_blast.webp`。

### Root-Cause Bug Fixes
1. **阵亡倒计时期间所有技能、附魔与基石符文冷却完全冻结**：
   - **Root Cause**：`HeroEntity.update()` 在推进 `cooldowns` / `recasts` / `enchantCooldown` / `electrocuteCd` / `graspCd` 之前先执行了 `if (!this.alive) return;`。
   - **Fix**：将所有技能与符文/附魔冷却递减移至 `if (!this.alive)` 早退判断之前。
2. **进入野区靠近野怪时人物与野怪之间自动拉出一根细线**：
   - **Root Cause**：`GameWorld.ts` 即使未手动锁敌，也把自动普攻候选野怪传入了 `vfx.updateTargetAimLine()`。
   - **Fix**：仅当玩家显式点选敌方英雄锁敌头像（`lockedTargetUid` 指向敌方英雄）时才绘制锁敌指示线；靠近野怪或小兵绝不拉线。
3. **小兵被野区边缘英雄拉仇恨后直接穿墙钻进野区**：
   - **Root Cause**：旧 NavGrid 未与 Map11 3D 岩壁融合，且小兵追击目标未检测墙体视线与偏离兵线距离，`separateMinions()` 相互挤压后未回夹。
   - **Fix**：3D 岩壁融合 NavGrid + 4 层小兵护栏 + `separateMinions(ctx)` 二次回夹。
4. **敌方进塔不打或炮弹打到英雄无伤害**：
   - **Root Cause**：索敌未计入 `u.radius`、缺真视、初始攻速间隔过长、且 `ProjectileSystem.ts` L520 缺少 `blockedByWindWall !== false` 导致炮弹被风墙误挡、且炮弹高度停留在 `y=5.15`。
   - **Fix**：补齐真视、碰撞体积半径、缩短首枪前摇、放行不可被风墙格挡弹道并启用高空俯冲落点。

### Verification & Test Screenshots (`verify_v250_all10_fixes.mjs`)
- **Build & Static Audit**：`tsc --noEmit && vite build` 零报错；`DIST_ABS_ASSET_LEAKS: 0`；1D 色彩 LUT 残留 `0`；
- **Headless Chrome CDP 全 10 项断言 100% PASS（`0` HTTP Error、`0` Console Error）**：
  - **Item 1（1:1 载入页）**：`1280×720` / `852×393` / `667×375` 三端 `cardCount: 10`、`overlaps: []`、`clipped: []`、`brokenImgs: []`（62 张图全加载）、`profileIconCount: 10`、`ringCount: 10`、`centerDividers: 0`、`pctLabel: "17%"`；
  - **Item 2（877 株草丛+双向隐身）**：`clusterCount: 37`、`inBrush: true`、`brushConcealedFromEnemy: true`、`visibleToRed: false`、`enemyHiddenInBrush: true`、`enemyRevealedByWard: true`、`stealthChipText: "草丛隐身"`、`hasSkinCompile: true`（GPU 蒙皮零破坏）；
  - **Item 3 & 6（塔圈隐藏 + 真视塔伤）**：己方/中路塔圈可见数均 `0`；进敌塔瞬间显红圈（`ringVisibleInside: true`）、真视穿透隐身与风墙造成 `151` 真实塔伤并触发英雄受击闪白（`0.09s`），离塔立即灭圈（`ringVisibleAfterLeaving: false`）；
  - **Item 4（小兵防穿墙压测）**：`peakMinions: 24`、`minSdf: 1.11`、`maxOffLane: 1.43`、`wallViolations: 0`；
  - **Item 5（死亡冷却）**：阵亡推进 `3.0s` 后 `Q/W/E/R/enchant/electrocute/grasp` 全部精确递减 `3.00s`；
  - **Item 7（炮车与成长）**：`w1/w2=false`、`w3/w6=true`、`w15=false, w16=true`、`w25/w26=true`；近战兵血量 `465→513→609→801`、10:00+ 移速 `3.4→3.81`（+12%）；
  - **Item 8（无野怪细线）**：`aimLineNearMonster: false`、`aimLineHeroLocked: true`；
  - **Item 9（亚索 W 风墙 + 3D 旋风）**：推展 `0.60u → 3.40u`，连挡 3 发技能 `hitsThroughWall: 0`、`hp: 620 → 620`；
  - **Item 10（统一打击反馈）**：敌方英雄受击闪白 `0.09s`、防御塔受击闪白 `1.0` + 碎石火花与暴击特效全部验证通过。

| 1:1 对齐手游载入页（桌面 `1280×720`：去中线 VS、10 张高清皮肤卡、官方圆形头像+金环、底部冰蓝进度条与 `17%`） | 1:1 对齐手游载入页（手机横屏 `852×393`：全屏零裁剪、零重叠、本机玩家金色高亮名字） |
| :---: | :---: |
| ![1比1手游载入页桌面端](./docs/releases/v2.5.0/01_loading_1to1_desktop.jpg) | ![1比1手游载入页手机横屏852](./docs/releases/v2.5.0/02_loading_1to1_mobile_852.jpg) |

| 877 株 Riot 官方 3D 草丛 + 双向草丛隐身实测（亚索半透隐匿 + 头顶青蓝「草丛隐身」芯片，草外盖伦完全无视野） | 上路经典三连官图 3D 草丛实拍（100% 精准覆盖地表阴影、随风自然摇摆，彻底告别黑色空影） |
| :---: | :---: |
| ![官方3D草丛与双向草丛隐身实测](./docs/releases/v2.5.0/03_official_brush_stealth_mid.jpg) | ![上路三连官方3D草丛实拍](./docs/releases/v2.5.0/04_top_lane_official_brushes.jpg) |

| 防御塔范围圈智能显现 + 真视锁敌与真实塔伤实测（进敌塔瞬间亮红圈 + 激光锁敌 + 俯冲塔弹 + 151 点真实塔伤与受击闪白） | 野区零自动细线实测（贴近蓝 Buff 苍蓝魔像绝不拉出烦人细线，且周边野区草丛全部换装官方 3D 草丛） |
| :---: | :---: |
| ![敌方防御塔进圈显红圈与真实塔伤](./docs/releases/v2.5.0/05_turret_dive_ring_and_damage.jpg) | ![野区贴近蓝Buff零自动细线](./docs/releases/v2.5.0/06_jungle_zero_tether.jpg) |

| 亚索 W「风之障壁」1:1 重构 + Q3 3D 龙卷风（曲面流动风幕 + 地面裂隙 + 向前推展 + 连挡 3 发技能「风墙格挡!」） | 统一战斗打击反馈总线实测（暴击 123!! 斩击星芒 + 法伤/真伤官方火花 + 英雄受击瞬间高亮闪白） |
| :---: | :---: |
| ![亚索W曲面3D风墙格挡与3D龙卷风](./docs/releases/v2.5.0/07_yasuo_windwall_3d_tornado.jpg) | ![统一战斗打击反馈与英雄受击闪白](./docs/releases/v2.5.0/08_unified_combat_impacts.jpg) |

---

## [v2.4.0] - 2026-11-28
**主题：P0 紧急修复局内英雄仅阴影动本体僵直 Bug + 真·Riot Patch 16.23 官方 3D 召唤师峡谷全图 `Map11 base.mapgeo`（87 张官方手绘区块贴图 · 17 视锥分块 · 6 张 RGBA WebP 图集）实装 + 1:1 对齐参考图手机横屏极简 HUD + 官方方格被动/符文/装备/Buff 图标栏**

### Official Riot 3D `Map11 base.mapgeo` Compiler & Spatially-Culled Scene Pipeline
- **`scripts/sync-v240-official-mapgeo.py` [NEW] & `package.json` (`sync-v240-map`) & `public/assets/local-manifest.json` (`v2.4.0`, `1,400` 项) & `public/sw.js` (`rift-moba-assets-v16`)**：
  - 完整解析 Riot Patch 16.23 `Map11.wad.client` 中的官方原生 3D 召唤师峡谷模型 `data/maps/mapgeometry/map11/base.mapgeo`（`OEGM` v15，1,262 网格，Layer 1 基础图层 117/117 材质零漏配对 `base.materials.bin.json`）；
  - 剔除 `sru_brush`（保留我们交互摇摆的 3D 草丛）与 `grnd_terrain_*`（保留我们平齐 `y = 0` 的 `sr_full_rift.webp` + 8× 微细节地表与透底焦散河道），完整保留全部 **87 张官方 3D 岩壁/野区孤岛/高低地石墙/小龙大龙坑洞窟/外围悬崖瀑布松林与远景云海地平线（`bk_distant_horizon_a`）**（`248,402` 三角面）；
  - 将全部 87 张 `[0, 1]` 无越界官方手绘 `.png` 贴图执行柔和手游暖阳提亮与真 1-bit Alpha 锐化裁切，附带 4px 边缘延伸防 Mipmap 渗色，合批打包进 **6 张 `1536×1536` RGBA WebP 超级图集**（合计仅 `1.25 MB`）；
  - 精确标定 Riot Map11 → 峡谷坐标刚体映射（`X0=406.6, Z0=221.0, SPAN=14128.5, FLOOR_Y=43.8`），对蓝红高地底座执行平滑 `-0.53u` 落地校准消除高地踏空/脚踝穿模，修正 Z 镜像三角绕序与法线，并按 **`4×4` 空间视锥裁剪网格 + 独立 `SR_Horizon` 节点（17 空间分块、`uint16` 索引、`UNSIGNED_SHORT` 归一化 UV、`EXT_texture_webp` 内嵌）** 编译输出单一自托管文件 `public/assets/world/sr_official_mapgeo.glb`（`11.94 MB`）；
  - 同步自托管 5 张官方元素龙/远古龙状态方标至 `public/assets/ui/buffs/dragon_{infernal,mountain,ocean,ice,elder}.png`。
- **`src/assets/WorldModelBank.ts` & `src/assets/BattlefieldMapBuilder.ts`**：
  - 预加载并实例化 `sr_official_mapgeo.glb`（16 个空间分块开启 `frustumCulled = true` 自动剔除约 80%–85% 视野外几何与阴影；`SR_Horizon` 禁用阴影投射）；
  - 启用官方 3D `Map11` 时，自动关闭所有程序化假土墙高度场、`cliffSkirtMesh`、锥体巨岩、程序化松树冠、`outerSkirt` 平面方片与程序化六棱石火盆，改用 `createOfficialMapgeoFloorGeometry()` 精确裁除外围深渊角并把中路 4 团动态火焰与暖橙光晕精准安放进 Riot 官方 3D 雕花石火盆盆心，同时保留离线兜底路径。

### 1:1 Wild Rift Mobile HUD & Official Square Status Icon Tray
- **`src/types/game.ts` & `src/gameplay/GameWorld.ts`**：
  - `HudSnapshot` 新增结构化 `statusIcons: HudStatusIcon[]`、`keystoneId` 与随等级成长的惩戒真伤 `smiteDamage`（`getSmiteMonsterDamage(p.level)`）；
  - 实时透出 **英雄被动（含亚索 Q / 安妮嗜火 / 诺手血怒层数）+ 基石符文（征服者 / 电刑 / 致命节奏 / 不灭之握，含层数与冷却遮罩）+ 核心装备/主动附魔效果 + 红/蓝/元素龙/龙魂/远古龙/男爵/草丛隐匿** 全套官方方格状态数据；
  - `__RIFT_VERIFY__` 新增 `getHeroAnimDiagnostics()` 与 `v240Showcase()` 支持自动化验证 GPU 蒙皮着色器键与帧间像素运动差分。
- **`src/ui/HUDManager.ts` & `src/input/TouchInputManager.ts` & `src/styles/main.css` & `src/assets/AssetManager.ts`**：
  - 桌面端与手机端统一升级 `#hud-buff-strip` 为纯官方方格小图标列（`.status-icon-tile`，带冷却暗幕、右下角数字角标与点击轻提示）；
  - 手机横屏极简模式（`#hud-layer.hud-wr-minimal`）1:1 对齐官方手游参考图重构：
    - **左上角**：`96×96` 小地图 + 右侧紧邻圆形设置齿轮 `#btn-settings`（画质与静音收纳进设置弹窗）+ 下方金币与快捷买装方格；
    - **右上角**：彻底去框极简两列半透信息（`0 VS 0 / 00:00` \| `0/0/0 / FPS` \| 退出图标）；
    - **右缘**：保留 3 枚无框半透战术信号（进攻/撤退/路上，长按拖拽唤出 4 向轮盘）+ **黄色饰品眼 (`#btn-ward`) 上移悬停于信号栏正下方**（顶部中央黑底菱形充能标 `1`）；
    - **底栏黄金动线**：左下角常驻极淡双环摇杆指引（`.joystick-base.idle-guide`，触摸即无感跟随）→ 底中左独立蓝色圆形 **回城键 (`#btn-recall`)** → 底正中官方方格 **被动/符文/装备/Buff 图标列** → 底中右 **水平并排召唤师技能 D（惩戒顶标 `1` + 底标真实伤害 `495..1000`）与 F（闪现）** → 右下角大青蓝普攻键 + 紧贴的 **纯图标补兵/推塔键（去汉字）** + 平滑 `Q/W/E/R` 外弧。

### Root-Cause Bug Fixes
1. **【P0】进入对局后全部 35 位英雄人物静止不动（T-Pose），仅地面阴影正常奔跑放技能**：
   - **Root Cause**：`src/gameplay/HeroEntity.ts` 的 `attachModel()`（原 L402）对 `LolModelLoader` 创建的英雄材质执行了 `m.clone()`。Three.js `Material.clone()` 不会复制 `onBeforeCompile` 与 `customProgramCacheKey`，导致可见主材质丢失 `aLolSkinIndex/aLolSkinWeight` + `uLolBoneTex` GPU 硬件蒙皮及菲涅尔缘光着色器；而阴影用的 `mesh.customDepthMaterial` 未被克隆，造成“阴影正常动、人物僵直”。
   - **Fix**：`HeroEntity.attachModel()` 对 `loaded.kind === 'lmesh'` 专属材质直接复用不克隆；其余需克隆材质分支显式拷贝 `cloned.onBeforeCompile = m.onBeforeCompile; cloned.customProgramCacheKey = m.customProgramCacheKey;`。
2. **启动并发请求下黄色饰品眼 (`#ward-icon-img`) 偶发回退到外部不可达 CDN 导致破图**：
   - **Root Cause**：`AssetManager.ts` 的 `getWardIconCandidates()` 仍残留外部 `ddragon` 兜底 URL，且 HTML 未预置本地 `src`。
   - **Fix**：改为 100% 纯自托管 `./assets/ui/skills/ward.png`，并在 `#ward-icon-img` / `#recall-icon-img` 上直接内联本地 `src` 属性。
3. **手机横屏 `852×393` 与 `667×375` 同时亮起 7 枚状态方标时左端与独立回城键轻微擦边**：
   - **Root Cause**：初版 7×24px 状态栏居中在 `left: 48%` 触及 `left: 33%` 的回城键右缘。
   - **Fix**：微调回城键至 `30.5%`（SE `27.5%`）、状态栏至 `49.5%`（`22px` / SE `19px`）并上移锁敌头像，实现双分辨率 7 标满载 `collisions: []` 零碰撞。

### Verification & Test Screenshots (`verify_v240_mapgeo_anim_wrhud.mjs`)
- **Build & Subpath**：`tsc --noEmit && vite build` 零报错，`dist/` 零 `/assets/` 绝对根路径泄漏（`CLEAN_SUBPATH_URLS`）；
- **Headless Chrome CDP 全量断言 100% PASS（Desktop `1280×720` + Mobile `852×393` + SE `667×375`，`0` HTTP 404、`0` Console Error）**：
  - GPU 蒙皮与本体运动验证：`hasSkinCompile: true`（`lol_gpu_skinning_wr_rim_v2` 完整保留）、`hasDepthMat: true`、英雄本体裁剪区 `0.35s` 帧间像素运动差分 **`67.37%`**（本体与阴影 100% 同步动作）；
  - 真·官方 3D 峡谷验证：`officialMapgeoMounted: true`（`/assets/world/sr_official_mapgeo.glb` + `/assets/ui/buffs/dragon_infernal.png` 均 `HTTP 200`）；
  - 双移动端 HUD 几何验收：`MOB852` 与 `MOB667` 均通过 `statusTiles: 7`、`dfHorizontal: true`、`wardAboveR: true`、`gearBesideMap: true`、`pingCount: 3`、`minionTextHidden: true`、`turretTextHidden: true`、`wardIconOk: true`、`collisions: []`。

| 手机横屏 `852×393` 1:1 手游极简 HUD + 真·官方 3D 峡谷中路对线（水平惩戒/闪现 + 7 枚官方方格状态标 + 悬停饰品眼 + 去框顶栏 + 常驻摇杆指引） | P0 英雄动画修复实测：亚索全速疾跑（本体、长刀与阴影 100% 同步流畅，帧间本体像素运动差分 `67.37%`）+ 4 座官方雕花石火盆燃焰 |
| :---: | :---: |
| ![手机横屏852对齐官方参考图极简HUD](./docs/releases/v2.4.0/01_mobile_852_1to1_reference_match.jpg) | ![修复局内英雄动画本体与阴影同步](./docs/releases/v2.4.0/02_hero_anim_fixed_body_and_shadow.jpg) |

| 真·Riot 官方 3D `Map11 base.mapgeo` 地图外围悬崖实景（立体石垛、苍松与深邃峡谷悬渊，彻底告别平面重复边缘） | 真·Riot 官方 3D 野区与小龙坑实景（官方手绘雕塑苔岩壁、落叶、苍松与透底焦散河道，彻底告别占位假土墙） |
| :---: | :---: |
| ![官方3D地图外围悬崖边缘](./docs/releases/v2.4.0/03_official_mapgeo_outer_cliff_edge.jpg) | ![官方3D野区岩壁与小龙坑](./docs/releases/v2.4.0/04_official_mapgeo_jungle_walls_dragon_pit.jpg) |

| 小屏手机 `667×375` 实机验收（7 枚方格状态标、独立回城、水平惩戒/闪现、右缘饰品眼与三键轮盘全屏零重叠） | 桌面端 `1280×720` 全景实测（真·官方 3D 峡谷对决 + 保留经典底栏并升级官方方格被动/符文/装备/Buff 状态栏） |
| :---: | :---: |
| ![小屏667手机横屏零重叠HUD](./docs/releases/v2.4.0/05_mobile_667_se_compact_hud_icons.jpg) | ![桌面端1280官方3D峡谷全景](./docs/releases/v2.4.0/06_desktop_1280_official_rift_full_view.jpg) |

---

## [v2.3.0] - 2026-11-28
**主题：19 款官方 Riot 3D 换装皮肤（含 4 款 Patch 16.23 真 `.skl+.skn -> .lmesh v2` 全新建模皮肤 + 15 款同 UV 官方炫彩/经典重绘 + 腾讯官版皮肤载入卡片）+ 全 35 英雄 Wild Rift PBR 菲涅尔轮廓缘光 + 全 20 位缺失回城骨骼动画补齐 + 元素峡谷（四系亚龙 / 三龙永久龙魂 / 远古巨龙 15% 血量斩杀）+ 死亡回放（Death Recap）+ 4 向拖拽智能信号轮盘 + 7 级成就亮狗牌 + 技能前摇引导条**

### Official Riot 3D Alternate Skins Pipeline & Wild Rift PBR Fresnel Rim Shader
- **`scripts/sync-v230-skins.py` [NEW] & `package.json` (`sync-v230-skins`) & `public/assets/local-manifest.json` (`v2.3.0`, `1,394` 项) & `public/sw.js` (`rift-moba-assets-v15`)**：
  - **4 款全新 3D 建模史诗/经典皮肤（Riot Patch 16.23 WAD 原始 `.skl v0 (0x22FD4FC3)` + `.skn` → 数学精确 `.lmesh v2`）**：完整解析皮肤独立骨骼层级、`localBind (incrMatrix)`、`inverseBind (baseMatrix)` 与 `influences[]` 蒙皮映射表（矩阵校验误差 `0.000000`），原生复用对应英雄的完整 `.lanim` 骨骼动画库（按骨骼名绑定，附加披风/剑鞘/护目镜骨骼自动继承父级实时变换）：
    - `源计划：风 亚索`（`157_2.lmesh`, 4,990v, 118 joints + `yasuo_skin02_tx_cm.png` + `ui/skins/157002.jpg`）
    - `冲击之刃 劫`（`238_1.lmesh`, 4,282v, 84 joints + `zed_stormninja_tx_cm.png` + `ui/skins/238001.jpg`）
    - `游侠法师 拉克丝`（`99_2.lmesh`, 5,150v, 79 joints + `lux_spellthief_tx_cm.png` + `ui/skins/99002.jpg`）
    - `猎天使魔女 薇恩`（`67_2.lmesh`, 5,195v, 82 joints + `vayne_victorian_tx_cm.png` + `ui/skins/67002.jpg`）
  - **15 款官方 Riot 同 UV 炫彩与经典皮肤贴图**（0 额外网格开销，100% 完整骨骼动画，覆盖全部 5 条分路共 12 位英雄）：盖伦（浴血先锋 / 皇家近卫）、德莱厄斯（暗金将军 / 烈风将军）、墨菲特（三叶草）、菲兹（黄刚玉之心 / 蓝宝石之心）、卡特琳娜（赏金猎人）、艾希（极地女神 / 丛林侠盗）、卢锡安（斗气全开 / 杀意绽放）、布里茨（铁锈斑斑 / 炎之斗魂 / 雷之气势）；
  - **Wild Rift 角色 PBR 菲涅尔轮廓缘光（`src/assets/LolModelLoader.ts`, `src/assets/ModelLoader.ts`, `src/types/hero.ts`）**：升级全 35 英雄 GPU 硬件蒙皮 `MeshStandardMaterial`（`roughness: 0.62`, `metalness: 0.18`），在 `onBeforeCompile` (`lol_gpu_skinning_wr_rim_v2`) 注入视角相关 Fresnel Rim Light（暖金+天青柔和轮廓边缘提亮），同时新增 `overrideTextureUrl` 支持任意同 UV 皮肤贴图零重建切换；
  - **皮肤切换 UI + 腾讯官版 VS 载入皮肤卡片（`src/ui/HeroSelectUI.ts`, `src/main.ts`, `src/heroes/{heroRegistry,topHeroes,midHeroes,adcHeroes,supportHeroes}.ts`）**：英雄图鉴 3D 展台、单机选人界面、联机选人界面与 3D 弹窗均加入 `.wr-skin-strip` 皮肤胶囊条（英雄头像左上角标注金色 `1皮/2皮/3皮` 徽标），点击实时热重载 3D 舞台官模并通过 P2P `update_pick.skinId` 同步给好友；VS 载入页自动渲染皮肤专属原画卡（`cardPath`）、金色边框与皮肤名徽章。

### 35/35 Recall Animation Fix, Elemental Rift / Dragon Soul / Elder Execute & Wild Rift UX Polish
- **补齐全部 20/35 位缺失原生 `recall` 动作英雄的回城骨骼动画（`src/engine/AnimationController.ts`）**：
  - 审计全部 35 份 `.lanim` 轨道后，将 `'recall'` 的降级链从僵硬 `idle1` 升级为优先匹配官方真实 `channel` / `channel_windup` / `channel_wndup` / `dance` / `taunt` / `idle4` 骨骼轨道（如拉克丝自动解析为真实 `channel` 聚能引导动作），并叠加轻盈的回城悬浮律动，彻底告别 20 位英雄回城罚站。
- **元素峡谷、四系龙魂与远古巨龙 15% 斩杀机制（`src/gameplay/JungleManager.ts`, `src/gameplay/GameWorld.ts`, `src/ui/HUDManager.ts`）**：
  - 小龙坑按序轮换 **炼狱 / 山脉 / 海洋 / 冰霜** 四系元素亚龙（动态染色龙坑光环、全息符文与名称），任意一方集齐 3 条亚龙立即解锁永久 **元素龙魂**（炼狱爆炸余烬、山脉脱战护盾、海洋命中双回、冰霜减速压制）；
  - 龙魂诞生后下一条自动进化为 **远古巨龙（`1.28×` 体型、`1.55×` 生命、金色龙坑结界）**；击杀获得 90 秒 **远古龙威**，对低于 `15%` 最大生命值的敌方英雄触发金色雷柱直接斩杀（`远古巨龙 · 斩杀!!`）并广播全图播报；
  - HUD 状态条与战绩板实时展示元素龙徽记、永久龙魂与「远古龙威 · 15%斩杀」金标。
- **死亡回放（Death Recap）、技能前摇条、4 向智能信号轮盘与 7 级狗牌按钮（`src/ui/HUDManager.ts`, `src/heroes/skillExecutors.ts`, `src/styles/main.css`, `src/main.ts`）**：
  - **死亡回放面板 (`#death-recap-panel`)**：阵亡复活框下方自动展示击杀者、总承伤、物理（橙）/魔法（紫）/真实（白）三色占比条及前 4 位伤害来源英雄头像与分项伤害；
  - **技能前摇/引导进度条 (`#cast-windup-wrap`)**：为 20 个高辨识度大招与钩爪技能（亚索 R、劫 R、拉克丝 R、伊泽瑞尔 R、机器人 Q、锤石 Q、诺手 Q/R、盖伦 R、女警 R、金克丝 R、卡特 R、女枪 R 等）添加底中金青渐进施法进度条；
  - **4 向按住拖拽智能信号轮盘 (`#ping-wheel-overlay`) + 7 级成就亮狗牌 (`#btn-mastery`)**：短按信号键保持 0 回归即刻发信号，按住拖拽 `>18px` 弹出 4 向轮盘（上进攻 / 下撤退 / 右路上 / 左协助）；信号栏底部新增金色 7 级英雄成就徽章按钮（同步电脑快捷键 `6`），一键头顶亮标并播放真 Riot `mastery_emote.mp3`。

### Root-Cause Bug Fixes
1. **初次用基础骨骼索引表强行映射 `yasuo_skin02.skn` 导致 `157_2.lmesh` 顶点拉扯错位**：
   - **Root Cause**：皮肤 `.skn` 的顶点 `boneIndex` 索引的是该皮肤专属 `.skl` 的 `influences[]` 表，与基础皮肤 `yasuo.skl` 的骨骼编号顺序不同（且多出 4 根护目镜/剑鞘骨骼）。
   - **Fix**：在 `scripts/sync-v230-skins.py` 直接从 Riot Patch 16.23 WAD 通过 `xxh64` 提取每款皮肤原生 `.skl (0x22FD4FC3)` + `.skn`，完整写出该皮肤独立骨骼层级、`rawOrig (transpose(inv(invBind)))`、`rawIncr (transpose(localBind))` 及 `influences[bi]` 精确映射，经 `yasuo.skl` vs `157_0.lmesh` 逐矩阵比对验证误差 `0.000000`。
2. **自定义 `.lmesh` 头部写入 `"157_0.lanim"` 触发二次拼接导致 `157_0.lanim.lanim` 404 且皮肤缺失骨骼动画**：
   - **Root Cause**：`LolModelLoader.ts` 读取 `animFile` 字段时会自动追加 `.lanim` 后缀，写入带扩展名的字符串导致请求双后缀路径。
   - **Fix**：`sync-v230-skins.py` 改为写入纯干名 `f"{key}_0"`，4 款全新建模皮肤 `157_2` / `238_1` / `99_2` / `67_2` 实现 0 404 并完整驱动所有待机/移动/普攻/技能/回城骨骼动画。
3. **20 位无原生 `recall` 轨道英雄回城期间僵直罚站**：
   - **Root Cause**：`AnimationController.buildResolvedMap()` 查不到 `recall` 轨道时直接落回 `idle1`。
   - **Fix**：新增 `['channel', 'channel_windup', 'channel_wndup', 'dance', 'taunt', 'idle4']` 真实官方动作降级链 + 回城微悬浮律动，全 35 英雄回城均生动自然。

### Verification & Test Screenshots (`verify_v230_skins_elemental_ux.mjs`)
- **Build & Subpath**：`tsc --noEmit && vite build` 零报错，`dist/` 零 `/assets/` 绝对根路径泄漏（`CLEAN_SUBPATH_URLS`）；
- **Headless Chrome CDP 全流程 13/13 断言 PASS（Desktop `1280×720` + Mobile `852×393`，`0` HTTP 404、`0` Console Error）**：
  - 图鉴 3D 舞台实测切换 `源计划：风 亚索`（`157_2.lmesh` + `yasuo_skin02_tx_cm.png` HTTP 200，`skinPipCount: 12`）；
  - VS 载入页实测展示 8 张腾讯官版皮肤原画卡 + 金框徽标；
  - 局内实测 `源计划：风 亚索` 骨骼回城（`recallClip: 'recall'`）与 `拉克丝` 回城修复（`recallClip: 'channel'`）；
  - 实测元素峡谷 **远古巨龙**（`dragonElement: 'elder'`）+ 永久 **炼狱龙魂** + `15%` 血量金色雷柱斩杀（`executedByElder: true`）+ 技能前摇条；
  - 实测 **死亡回放**（`totalDamage: 1159`, `sourceRows: 3`, 物理/魔法/真实三色条）与 **4 向智能信号轮盘**（`activePetal: 'attack'`）；
  - 手机横屏 `852×393` 极简 HUD 实测 **冲击之刃 劫**（`238_1.lmesh`）迎战远古巨龙，7 级狗牌按钮、技能引导条、龙魂与远古龙威徽标全部 `inBounds: true` 零遮挡。

| 英雄图鉴 3D 皮肤展台（12 英雄皮肤徽标 + 源计划：风亚索原生骨骼动画与皮肤胶囊条） | VS 载入页官方皮肤原画卡（8 款腾讯官版皮肤加载卡 + 金色主题边框与皮肤徽章） |
| :---: | :---: |
| ![英雄图鉴源计划亚索3D展示](./docs/releases/v2.3.0/01_gallery_project_yasuo_skin.jpg) | ![VS载入页官版皮肤卡片](./docs/releases/v2.3.0/02_vs_loading_official_skin_cards.jpg) |

| 局内源计划：风亚索实景（菲涅尔轮廓缘光 + 完整回城骨骼动画 + 右上角金色 7 级狗牌按钮） | 元素峡谷远古巨龙 + 永久炼狱龙魂 + 远古龙威 15% 斩杀 + 底部大招聚能进度条 |
| :---: | :---: |
| ![局内源计划亚索菲涅尔回城](./docs/releases/v2.3.0/03_ingame_project_yasuo_fresnel_recall.jpg) | ![远古巨龙龙魂与施法引导条](./docs/releases/v2.3.0/04_elemental_elder_dragon_soul_execute.jpg) |

| 阵亡死亡回放面板（击杀者、总承伤、物/法/真三色占比条与伤害来源）+ 4 向拖拽信号轮盘 | 手机横屏 `852×393` 极简通透 HUD（冲击之刃·劫迎战远古巨龙 + 瞬狱影杀阵聚能条零遮挡） |
| :---: | :---: |
| ![死亡回放与4向智能信号轮盘](./docs/releases/v2.3.0/05_death_recap_and_ping_wheel.jpg) | ![手机横屏852冲击之刃劫与极简HUD](./docs/releases/v2.3.0/06_mobile_852_v230_hud_skins.jpg) |

---

## [v2.2.0] - 2026-11-28
**主题：零中继 6 位纯数字房号 WebRTC P2P 好友联机系统（浏览器房主权威 + 缺人自动 AI 补齐 + 断线托管重连）+ 激活官方 3D 峡谷先锋与召唤撞塔 + 100% 贴图化技能特效与弹道 + Wild Rift 暴击/双穿/吸血/急速/主动附魔 + 12 条真 Riot Patch 16.23 微音效与播报**

### Architecture & Zero-Relay 6-Digit P2P Multiplayer (`src/net/`)
- **`src/net/MqttWssSignal.ts` [NEW]**：零第三方依赖纯 TypeScript MQTT 3.1.1-over-WSS 客户端（并行竞速 `wss://broker.emqx.io:8084/mqtt`、`wss://broker.hivemq.com:8884/mqtt`、`wss://test.mosquitto.org:8081/mqtt`）与同源 `BroadcastChannel('lolmm_p2p_signal_v2')` 双通道轻信令牵线层，内置 `mid` 去重与离线/沙箱韧性；仅收发 ~2 KB WebRTC SDP/ICE 握手包，好友端建立直连后自动断开 MQTT，对局全程零中继流量；
- **`src/net/HostRoomAuthority.ts` [NEW]**：浏览器内房主权威房间状态机，完整承载 6 位纯数字房号（`100000–999999`）、蓝红换位、踢人、选人同步与防重、空位按 5 路分路均衡自动补齐 AI 队友/对手、基于持久 `clientId` 的断线 AI 托管与无缝席位认领；
- **`src/net/P2PStarTransport.ts` [NEW]**：严格星型拓扑（`Host <-> Guest_1..Guest_9`）原生 WebRTC `RTCPeerConnection` 引擎，内置国内+全球 5 路 STUN 池（`stun.miwifi.com` / `stun.hitv.com` / `stun.qq.com` / `stun.cloudflare.com` / `stun.l.google.com`），双 `RTCDataChannel` 通道（`ctrl` 有序可靠承载指令/选人/房间状态；`state` 无序零重传 `maxRetransmits: 0` 承载 20Hz `WorldStatePacket` 彻底消除移动网络队头阻塞），握手超时清晰给出对称型 NAT 中文诊断建议；
- **`src/net/RoomClient.ts` & `src/net/protocol.ts` & `src/ui/HeroSelectUI.ts` & `src/styles/main.css`**：彻底移除 `#wr-relay-url-input` 与所有 WSS/WS 中继服务器输入框与提示文案（原 `server/` 目录仅留仓库归档）；重做 6 格分段纯数字输入组件（`.wr-code6-grid` / `.wr-code-digit`，`inputmode="numeric"` 自动弹数字键盘，支持 6 位粘贴与退格回跳）、大号分组房号（`XXX XXX`）一键复制、精简 `?room=XXXXXX` 邀请链接、绿标 P2P 直连延迟指示与「AI 智能队友 · 缺人自动补齐 AI」席位可视化；新增 `enchant` / `summon_herald` / `mastery` 联机指令及 `NetHeroState` 的 `enchantCd` 与 `stasis(32)` / `heraldEye(64)` / `elder(128)` 状态位同步。

### Official 3D Rift Herald, 100% Textured VFX/Projectiles & Wild Rift Combat Overhaul
- **激活官方 3D 峡谷先锋 (`sru_herald.glb`)**（`src/assets/WorldModelBank.ts`, `src/config/riftMap.ts`, `src/gameplay/JungleManager.ts`, `src/ui/MinimapOverlay.ts`, `src/gameplay/GameWorld.ts`）：
  - 前期 `30s` 于大龙坑刷新官方 3D 峡谷先锋（配备紫色虚空法环与小地图专属先锋之眼图标，`132s` 自动退场由纳什男爵 `135s` 接棒）；
  - 实装**背后弱点之眼机制**（背后普攻引爆 `12%` 最大生命真实伤害，4.5s CD）、击杀掉落 **先锋之眼（95s）**、HUD 右下角动态亮起紫色「召唤先锋」按钮（快捷键 `H`），召唤 **`AlliedHeraldEntity`** 沿最近兵线推进并冲锋撞击敌方防御塔造成 **`1,250` 真实攻城伤害**（自身承受 38% 生命反冲）；
  - 防御塔连击英雄增伤系数由 `0.35/层` 精确校准至 Wild Rift 官方 **`0.40/层`**（封顶 `2.2×`，`src/gameplay/BattlefieldManager.ts`）。
- **100% 官方贴图化技能特效与弹道**（`src/gameplay/ProjectileSystem.ts`, `src/heroes/skillExecutors.ts`, `src/heroes/executors/*.ts`）：
  - 补全剩余无贴图技能 VFX（`291/292` 显式匹配英雄官方贴图）；
  - 将 `ProjectileSystem` 原始塑料 `Sphere/Cone/Cylinder/TorusGeometry` 普攻与技能弹道升级为叠加官方 Riot 贴图粒子核心（`zed/shuriken.webp`, `lux/e_flare.webp`, `lux/r_core.webp`, `ezreal/r_bow.webp`, `ezreal/r_glow.webp`, `common/glow.webp`）。
- **Wild Rift 核心战斗数值 + 鞋子/装备主动附魔**（`src/config/items.ts`, `src/gameplay/HeroEntity.ts`, `src/gameplay/GameWorld.ts`, `src/ui/HUDManager.ts`, `src/input/DesktopInputManager.ts`, `src/main.ts`）：
  - 装备池扩充至 `27` 件（新增腾讯官方图标 `3140` 水银饰带、`3152` 海克斯火箭腰带、`3046` 幻影之舞、`3135` 虚空之杖、`3033` 凡性的提醒），实装真实 **暴击率/暴击伤害（含亚索双倍暴击、无尽 205% 爆伤与金色暴击跳字 + `attack_crit` 原声）**、**护甲穿透/法术穿透**、**物理吸血/全能吸血**、**技能急速 CD 缩减公式 `baseCd * 100 / (100 + haste)`** 与按体型差异化英雄碰撞半径（`0.62 / 0.72 / 0.84`）；
  - 实装三大 Wild Rift 标志性主动附魔：**中娅沙漏·金身（2.5s 实体亮金无敌不可选中）**、**水银饰带（强控期间也可解除硬控并获得 50% 爆发加速）**、**海克斯科技火箭腰带（向前火箭突进 + 5 发扇形魔法飞弹）**，右下角技能轮盘动态呈现圆形主动技按钮（快捷键 `1`）。
- **12 条真 Riot Patch 16.23 Wwise 微音效与播报**（`scripts/sync-v220-micro-audio.py`, `src/assets/AudioManager.ts`, `public/assets/local-manifest.json` → `v2.2.0` / `1,354` 项, `public/sw.js` → `rift-moba-assets-v14`）：
  - 8 条 SFX：`shop_buy`, `shop_sell`, `turret_plate_break`, `recall_complete`, `stasis_zhonya`, `quicksilver_cleanse`, `protobelt_dash`, `mastery_emote`；
  - 4 条国服播报：`shutdown`（终结）、`ace`（团灭）、`herald_slain`（峡谷先锋击杀）、`inhibitor_respawning`（水晶重生）。

### Root-Cause Bug Fixes
1. **同设备双标签页测试/开黑时 `clientId` 碰撞导致无法自连 P2P**：
   - **Root Cause**：`loadPlayerProfile()` 直接共用 `localStorage` 中同一个 `clientId`，导致同一浏览器打开的两个标签页互认同一 peerId。
   - **Fix**：在 `src/config/playerProfile.ts` 新增 `resolveTabClientId()`，借助 `sessionStorage` + 主标签心跳实现同机多标签自动分配独立 `clientId`，同时保留单标签刷新/重连的持久身份认领。
2. **联机对局中好友断线重连后，房主侧房间状态未同步刷新 `connected: true`**：
   - **Root Cause**：`HostRoomAuthority.handleClientMessage('join_room')` 在 `phase === 'playing'` 分支仅向重连 Guest 单播了 `room_state`，未调用 `this.broadcastRoomState()` 同步给房主本地缓存。
   - **Fix**：在 `playing` 重连分支统一调用 `this.broadcastRoomState()`，确保房主与所有好友即时感知重连到位。
3. **装备被动新属性（暴击/穿甲/急速/吸血）未在 `HeroEntity.recomputeStats()` 统一重算 & 客机端装备变更不同步属性显示**：
   - **Root Cause**：`recomputeItemBonuses()` 仅在 `buyItem`/`sellItem` 内调用，未在 `recomputeStats()` 中统一汇总；`GameWorld.applyRemoteWorldSnapshot()` 覆写 `ownedItemIds` 后也未触发重算。
   - **Fix**：在 `HeroEntity.recomputeStats()` 顶部统一调用 `this.recomputeItemBonuses()`，并在客机端检测到 `ownedItemIds` 变化时触发 `h.recomputeStats(false)`。
4. **中娅金身凝滞期间人物透明隐身且头顶错误显示红色「晕眩」**：
   - **Root Cause**：`HeroEntity.updateStealthVisual()` 对所有 `isUntargetable()` 单位统一降透明度为 `0.15`；`OverheadBarsOverlay.renderStatusChips()` 先判定 `isStunned()`（金身期间返回 `true`）。
   - **Fix**：`updateStealthVisual()` 排除 `isInStasis()` 保持实体亮金雕像；`OverheadBarsOverlay` 优先渲染青金色「金身凝滞」状态条。
5. **开局前 30 秒小地图大龙坑倒计时被纳什男爵 `2:15` 遮盖先锋 `30s`**：
   - **Root Cause**：`JungleManager.collectMinimapDots()` 同时输出了同坐标的 `herald` 与 `baron` 预刷新倒计时。
   - **Fix**：当峡谷先锋存活或待刷新时屏蔽男爵预刷新倒计时，先锋退场/被击杀后再平滑接管显示大龙倒计时。

### Verification & Test Screenshots (`verify_v220_p2p_herald_combat.mjs`)
- **Build & Subpath**：`tsc --noEmit && vite build` 零报错，`dist/` 零 `/assets/` 绝对根路径泄漏（`CLEAN_SUBPATH_URLS`）；
- **双浏览器真零中继 6 位数字 P2P 端到端实测（Host `1280×720` + Guest 手机横屏 `852×393`，全程未启动任何中继服务）**：
  - 断言联机弹窗零中继输入框（`hasRelayInput: false`, `digitBoxes: 6`, `mentionsWss: false`）；
  - 房主生成 6 位纯数字房号（`isPure6Digits: true`）→ 手机端输入 6 位数字 WebRTC 直连进房（`hostBadge: "房主 P2P 直连 (1好友)"`, `guestBadge: "P2P 直连 51ms"`, `humans: 2` + 8 AI 自动补齐）→ 选人锁定并同步开打 5v5；
  - 模拟好友断线（`connected: false` 触发 AI 托管）→ 通过 `?room=XXXXXX` 重连成功按 `clientId` 精准认领原席位（`matchingSeatsCount: 1, reconnected: true`）；
- **音频 & 战斗实测**：全部 **`12 / 12`** 新增官方 Wwise MP3 在 Chrome `AudioContext.decodeAudioData()` 解码 100% 通过；峡谷先锋大龙坑刷新、召唤推塔、中娅金身亮金雕像与 100% 暴击跳字（`critChance: 1, armorPen: 24, abilityHaste: 15, enchantCd: 45`）全部断言 PASS，**`0` Console 报错、`0` HTTP 404**。

| 零中继 6 位纯数字好友联机弹窗（彻底移除中继地址栏，6 格纯数字输入直连） | 房主 6 位纯数字开黑房间（`P2P 直连` 绿标 + 2 真人 + 8 AI 自动补齐席位） |
| :---: | :---: |
| ![零中继6位数字好友联机弹窗](./docs/releases/v2.2.0/01_friends_6digit_modal.jpg) | ![房主6位数字房间与AI自动补齐](./docs/releases/v2.2.0/02_p2p_room_host_6digit.jpg) |

| 手机横屏 `852×393` 好友 P2P 直连 5V5 同步实战（小地图先锋 `30s` 倒计时清晰不重叠） | 官方 3D 峡谷先锋 (`sru_herald.glb`) 驻守大龙坑 + 右下角「金身」「先锋」主动技槽位 |
| :---: | :---: |
| ![手机横屏P2P直连5V5同步实战](./docs/releases/v2.2.0/03_p2p_5v5_guest_mobile_852.jpg) | ![官方3D峡谷先锋与主动技槽位](./docs/releases/v2.2.0/04_herald_3d_baron_pit.jpg) |

| 召唤峡谷先锋中路冲锋推塔实景（敌方中一塔激光锁定先锋，先锋之眼消耗） | 中娅金身实体亮金雕像（「金身凝滞」+ 金色「暴击 356!!」跳字 + 底栏 `暴100%`） |
| :---: | :---: |
| ![召唤峡谷先锋中路推进撞塔](./docs/releases/v2.2.0/05_herald_summoned_siege.jpg) | ![中娅金身实体亮金与暴击跳字实测](./docs/releases/v2.2.0/06_zhonya_stasis_crit_hud.jpg) |

---

## [v2.1.0] - 2026-11-28
**主题：真·官方 Riot Patch 16.23 Wwise 局内音频重构（选项 2B 全 35 英雄 Q/W/E/R 独立原声 + 局内中文战斗语音 + 21 条国服女声播报 + 召唤师峡谷/嚎哭深渊双战歌 + 立体声混音与自动闪避）**

### Architecture & Genuine Official Riot Wwise Pipeline (`scripts/sync-v210-official-wwise-audio.py`)
- **原创纯 Python Riot CDN Wwise 解包与母带处理管线**（`scripts/sync-v210-official-wwise-audio.py`，`package.json` 注册 `npm run sync-v210-audio`）：
  - 直接对接 Riot 公开 `sieve.services.riotcdn.net` 实时版本接口拉取 Patch 16.23 `RMAN v2.1` 清单（`603,940` chunks / `4,048` WADs），按 HTTP Byte-Range 仅精准拉取音频银行所在的 `WAD v3.4` 分片（无整包 25GB 下载、零第三方 GPL 代码复制）；
  - 纯 Python 解析 Wwise v145 `.bnk`（`HIRC` 事件图 `CAkEvent -> CAkAction -> Containers -> CAkSound`，FNV-1-32 事件名哈希映射、`DIDX`/`DATA` 媒体块）与 `.wpk`（`r3d2` 容器），经 `ww2ogg`（`packed_codebooks_aoTuV_603.bin`）+ `revorb` 无损解包 `.wem`，再经 `ffmpeg` 完成静音裁切与 EBU R128 响度归一化母带压制（`-15.5 ~ -18.5 LUFS`, True Peak `-1.5 dB`），全量输出 **`333` 条独立官方 MP3 音频**（净增量仅 **`+3.7 MB`**，重建 `public/assets/local-manifest.json` 至 **`v2.1.0` / `1,337` 项 / `117.7 MB`**，升级 `public/sw.js` 缓存至 `rift-moba-assets-v13`）：
  1. **30 项核心局内战斗/召唤师/防御塔/四信号/史诗野怪原声**（`public/assets/audio/sfx/*.mp3`，`0` 重复 MD5）：彻底替换旧版 22 条大厅音效挪用品，实装真正局内 `attack_melee`（盖伦平 A）、`attack_ranged`（艾希弓矢）、`attack_crit`（亚索暴击斩）、`skill_{slash,wind,fire,laser,dash,shield,impact,ult}`、`summoner_{flash,ignite,heal,smite}`、`turret_{lock,shot,destroy}`、`gold`、`level_up`、`recall`、`ward_place`、`kill`、`dragon_roar`、`baron_roar` 以及 **4 套独立官方 Smart Ping**（`ping_attack`、`ping_retreat`、`ping_omw`、`ping_assist`、`ping_alert`）；
  2. **21 条国服官方女声系统播报**（`public/assets/audio/announcer/*.mp3`，`0.50 MB`，`0` 重复 MD5）：自 `Map11.zh_CN.wad.client`（`announcer_global_female1_vo_audio.wpk`）精准映射 `welcome_sr`、`minions_30s`、`minions_spawned`、`first_blood`、`enemy_slain`、`ally_slain`（`KillChampionHeroHeroEnemyTeam`）、`double_kill`、`triple_kill`、`quadra_kill`、`penta_kill`、`killing_spree`、`rampage`、`unstoppable`、`godlike`、`legendary`、`turret_destroyed`、`inhibitor_destroyed`、`dragon_slain`、`baron_slain`、`victory`、`defeat`；
  3. **2 首官方局内战场 BGM 循环**（`public/assets/audio/bgm/ingame_sr.mp3` & `ingame_aram.mp3`，各 `58.0s / 454 KB`）：自 `Map11.wad.client`（`mus_map11_audio.wpk`）与 `Map12.wad.client`（`mus_map12_audio.wpk`）提取完整管弦主题并加平滑淡入淡出循环包络；
  4. **选项 2B：全 35 位可玩英雄独立技能原声 + 国服局内战斗语音（共 `280` 项）**：
     - `140 / 140` 项英雄专属 Q/W/E/R 技能原声（`public/assets/audio/skills/<heroId>_{q,w,e,r}.mp3`，`1.13 MB`，`138/140` 精确命中 `skin0.bin` 技能事件 + `2` 条同英雄银行原声，`0` 重复 MD5）；
     - `140 / 140` 项英雄国服 `zh_CN` 局内战斗语音（`public/assets/audio/vo_ingame/<heroId>_{move,attack,ult,death}.mp3`，`1.36 MB`，`139/140` 精确命中 `zh_CN` 语音事件 + `1` 条同英雄国服语音，`0` 重复 MD5）。

### WebAudio 4-Bus Mixer, Spatial Panning & Gameplay Audio Wiring
- **WebAudio 四总线专业混音台升级**（`src/assets/AudioManager.ts`）：
  - 扩展混音总线为 `sfxGain` + `voGain` + `announcerGain` + `bgmGain` -> `masterGain` -> `DynamicsCompressorNode` 硬件级限幅保护；
  - **立体声左右声像定位（`StereoPannerNode`）**：`playSfx()`、`playSfxBuffer()`、`playHeroSkillSfx()` 与回退合成器全链路支持 `pan ∈ [-0.85, +0.85]`；
  - **有序 FIFO 系统播报队列 + 自动 BGM 侧链闪避（Sidechain Ducking）**：新增 `playAnnouncer()` 与 `clearAnnouncerQueue()`，连续击杀/推塔播报按 `120ms` 广播间隔顺序排播绝不叠音；播报激活时 `bgmGain` 在 `40ms` 内自动轻压至 **`0.50×`**，英雄战斗语音激活时轻压至 **`0.68×`**，结束后平滑回弹至 `1.0×`；静音或退回大厅即刻清空队列并恢复总线；
  - **全 35 英雄按需预解码 + LRU 缓冲管理**：`preloadHeroAudio(heroId)` 在开局与换英雄时零阻塞预解码本英雄 4 技能 + 4 战斗语音 + 7 条高频系统播报；`playHeroSkillSfx()`（`MAX_SKILL_BUFFER_CACHE = 48`）与 `playHeroCombatVo()`（内置反刷屏节流：`move=15s`, `attack=13s`, `ult=5s`, `death=2s`, 全局 `3.5s` 且绝不打断系统播报）。
- **全战场事件无缝接入**（`CombatContext.ts`, `skillExecutors.ts`, `BattlefieldManager.ts`, `GameWorld.ts`, `src/main.ts`）：
  - `GameWorld.computeSpatialAudio()` 将世界坐标 `(srcPos - camFocus)` 投影到当前相机的水平右向量（`camera.quaternion`），在常规蓝方视角与红方 180° 镜像视角下均保持精确的左右声道定位；
  - `executeHeroSkill()` 统一通过 `ctx.setActiveSkillCastAudio()` 自动将全 35 英雄 × 4 技能的首发 `skill_*` 升级为对应 `<heroId>_{q,w,e,r}.mp3`（消除旧版通配音效叠音，保留导弹命中二次 `skill_impact`），玩家施放 R 自动触发 `<heroId>_ult.mp3`；`executeAutoAttack()` 对强化/暴击普攻（伤害 `>= 1.42× AD`，如菲奥娜 E 必暴、凯特琳爆头、盖伦 Q、诺手 W、狗头 Q、机器人 E）路由至 `attack_crit`，并按节流触发 `<heroId>_attack.mp3`；
  - 开局自动启播 `ingame_sr` / `ingame_aram` 战歌并排播 `welcome_sr`；首波出兵触发 `minions_spawned`；击杀/连杀/多杀按 Riot 优先级自动播报 `first_blood` / `double..penta_kill` / `killing_spree..legendary` / `enemy_slain` / `ally_slain` 与受害者 `death` 语音；防御塔/水晶/小龙/大龙触发专属 `turret_destroy` / `dragon_roar` / `baron_roar` + 中文播报；水晶爆炸停止战歌并在盾徽显现时播报 `victory` / `defeat`；4 种战术信号分别触发 `ping_{attack,retreat,omw,assist}`；
  - `src/main.ts` 扩展 `window.__RIFT_VERIFY__.audioOps` 与 `AudioDiagnostics` 完整观测字段。

### Root-Cause Bug Fixes
1. **RMAN / WAD 多帧 ZSTD 分片解包被截断（`782640` vs `782656` / `107400` vs `291292`）**：
   - **Root Cause**：Riot Patch 16.23 部分 Bundle 分片与 `WAD v3.4` 条目采用多帧拼接 ZSTD 流，默认 `ZstdDecompressor().decompress()` 与不带 `read_across_frames=True` 的 `stream_reader()` 均在首帧结束即停止。
   - **Fix**：在 `_parse_manifest()`、`get_chunk()`、`extract_wad_entries()` 全量切换为 `stream_reader(..., read_across_frames=True)` 并校验每块解压字节长度与 RMAN 元数据 `usz` 严格相等。
2. **国服播报 `ally_slain` 初始回退至 `Shutdown`（终结）事件而非原版“我方英雄已被击杀”**：
   - **Root Cause**：Riot 语音事件表将“己方/敌方英雄被击杀”命名为双主语 `Play_vo_Announcer_Female1_KillChampionHeroHeroEnemyTeam`，而非单主语 `KillChampionHeroEnemyTeam`。
   - **Fix**：通过 FNV-1-32 全组合探测定位准确 Wwise 事件 ID，替换为 100% 原汁原味的国服“我方英雄已被击杀”与“你击杀了一名敌方英雄”。
3. **Cloudflare 对 Riot CDN 默认 Python UA 突发限流 `HTTP 403`**：
   - **Root Cause**：`urllib` 默认 `Python-urllib` UA 触发 Riot CDN 边缘风控。
   - **Fix**：统一附带 `User-Agent: RiotClient/1.0` 并增加指数退避重试与本地块缓存，稳定完成 333 项官方音频全量提取。

### Verification & Test Screenshots (`verify_v210_wwise_audio_announcer.mjs`)
- **声学质检（`ffmpeg volumedetect` + MD5 全量扫描）**：全部 **`333 / 333`** 项新建官方 Wwise MP3 均通过验证：**`0` 重复 MD5、`0` 静音、`0` 削波失真**，响度中位数 `-18.3 dB`，峰值中位数 `-2.3 dB`；
- **Build & Subpath Check**：`tsc --noEmit && vite build` 零报错，`dist/` 零 `/assets/` 绝对根路径泄漏（`CLEAN_SUBPATH_URLS`）；
- **Headless Chrome CDP + 真实 `AudioContext.decodeAudioData()` 全量压测**：
  - 全量 **`352 / 352`** 项局内官方音频（21 播报 + 2 局内 BGM + 49 核心 SFX + 140 英雄技能 + 140 英雄战斗语音）在真实 Chrome WebAudio 引擎中 **`100%` 解码成功（`failed=[]`）**；
  - 召唤师峡谷开局实测：`bgmTrack="ingame_sr"`、`lastAnnouncerKey="welcome_sr"`、`bgmDuckMultiplier=0.5`（自动闪避）、队列清空后精确恢复 `1.0`；
  - FIFO 播报队列（`first_blood -> double_kill -> penta_kill`）、`StereoPannerNode` 左右声道定位（`-0.72` / `+0.68`）、4 独立信号音、亚索/阿狸多英雄 Q/W/E/R 技能原声与国服战斗语音、手机 `852×393` 静音联动、嚎哭深渊 `ingame_aram` 自动切换全部断言 PASS；**`0` HTTP 404、`0` Console 报错**。

| 官方 Riot Patch 16.23 Wwise 音频全量声学波形与响度监测看板（333 项资产 · 0 静音 · 0 削波） | 召唤师峡谷开局实测：`ingame_sr` 局内战歌自启 + `welcome_sr` 国服女声播报自动侧链闪避（`0.50×`） |
| :---: | :---: |
| ![v2.1.0官方Wwise声学波形与响度看板](./docs/releases/v2.1.0/01_wwise_waveform_telemetry.jpg) | ![召唤师峡谷开局BGM与欢迎播报实测](./docs/releases/v2.1.0/03_sr_ingame_bgm_announcer.jpg) |

| 中路河道实战：全 35 英雄 Q/W/E/R 独立 Wwise 原声 + 阿狸大招国服语音 + 4 套独立信号 + 左右立体声定位 | 手机灵动岛横屏 `852×393`：局内音频设置（独立 BGM / 音效语音滑块 + 一键静音联动播报与战歌） |
| :---: | :---: |
| ![中路实战35英雄独立技能原声与信号](./docs/releases/v2.1.0/04_mid_combat_35hero_skills_pings.jpg) | ![手机横屏局内音频设置与静音联动](./docs/releases/v2.1.0/05_mobile_852_audio_settings.jpg) |

| 嚎哭深渊（大乱斗）实测：进场自动切换原版极地冰桥管弦战歌 `ingame_aram` |
| :---: |
| ![嚎哭深渊原版局内战歌实测](./docs/releases/v2.1.0/06_aram_ingame_bgm_bridge.jpg) |

---

## [v2.0.0] - 2026-11-28
**主题：英雄联盟手游（Wild Rift）1:1 画面光影、8× 高频手绘地表、透底焦散河道、路边石火盆生态、纤薄血条与手机横屏无底栏极简 HUD（方案 3A）全面升级**

### Architecture & Official Asset Pipeline (`scripts/sync-v200-wildrift-visuals.py`)
- **新增 Wild Rift 视觉与生态资产同步管线** `scripts/sync-v200-wildrift-visuals.py`（`package.json` 注册 `npm run sync-v200-visuals`），从 Riot 2048px 原生峡谷地面贴图与粒子资产提取并合成 **7 项 2D 无缝高频贴图与生态素材**（总增量仅 **`+208 KB`**，重建 `public/assets/local-manifest.json` 至 **`1,026` 项**、`114.0 MB`，升级 `public/sw.js` 缓存至 `rift-moba-assets-v12`）：
  1. `public/assets/world/map/sr_detail_grass.webp`（`512×512`, `50.5 KB`）：自 Riot 2048px `grnd_terrain_r.png` 裁切草地并通过半偏移菱形交叉融合 + 高通去块均衡生成 2D 无缝高频草叶肌理；
  2. `public/assets/world/map/sr_detail_lane_stone.webp`（`512×512`, `66.8 KB`）：自 Riot 2048px `grnd_terrain_m.png` 提取中路石板砖缝与土径微细节；
  3. `public/assets/world/map/sr_detail_base_tile.webp`（`512×512`, `64.2 KB`）：自 Riot 2048px `grnd_terrain_u.png` 提取高地德玛西亚石砖雕纹；
  4. `public/assets/world/map/sr_river_caustics.webp`（`256×256`, `5.2 KB`）：平滑无缝 Voronoi 流动焦散丝带贴图；
  5. `public/assets/world/map/sr_brush_river_reed.webp`（`256×256`, `7.1 KB`）：基于 Riot 原版手绘草丛 `sr_brush_tuft.webp` 调色的浅青灰海沫河道芦苇；
  6. `public/assets/world/map/sr_wildflower_decal.webp`（`256×256`, `3.9 KB`）：自 `grnd_terrain_u.png` 纯色键抠出官方手绘蓝/紫/金野花花瓣（零绿底圆盘光晕）；
  7. `public/assets/vfx/map/torch_flame.webp`（`128×128`, `3.4 KB`）：基于 Riot `ahri_fire_flamecolor.png` 归一化的火盆跃动橙金火焰精灵。

### 3D Rendering, Shader, Ecology & Combat Readability
- **8× 高频地表微细节着色器（0 额外 Draw Call）**（`src/assets/BattlefieldMapBuilder.ts`）：
  - 在 `applyFiveBiomeWallShader()` 内部注入 `rFlat` 平面高频融合分支，按草地/兵线土石/基地石砖三表面权重分支采样（每像素仅 `1–2` 次纹理查询），采用均值守恒高通对比调制 `clamp(1.0 + (detSample - 0.50) * 1.18, 0.58, 1.52)`，使平地清晰度从 `16 px/u` 跃升至 `128+ px/u` 同时保留原版暖绿/赭石色调活力；
- **透底双层 Voronoi 焦散河道着色器**：重构 `createMaskedRiverShaderMaterial()`，淘汰旧版正弦波圆点波纹，改用双层交叉平滑流动焦散丝带 + 明亮青绿浅岸反光（`uDeepColor=0x0f6d88`, `uShallowColor=0x42d6e4`），让河床石块与水流光斑自然透显；
- **Wild Rift 暖阳冷阴光照与 24 座路边石火盆**（`src/engine/RenderEngine.ts` & `src/assets/BattlefieldMapBuilder.ts`）：
  - 抬升 `ACESFilmicToneMapping` 曝光至 `1.24`、暖金主光 `0xfff4d6`（`2.68`）与冷天穹/暖苔藓半球光（`1.66`），并将峡谷远景雾减薄至 `0.0052`；
  - 沿中/上/下路墙肩与蓝红野区路口实例化 **24 座六棱石火盆**（基座 + 炭盆 + 跃动火焰十字片 + 橙暖贴地光晕 `InstancedMesh`，`0` 额外实时点光源开销）；
- **双生态 12 簇摇曳草丛 + 路边手绘野花**：28 处草丛升级为每丛 12 簇饱满立体草片，陆地草丛呈向阳嫩绿，河道草丛自动切换浅青海沫芦苇（`riverBrushInst`），并同步风吹与英雄进草沙沙动画；沿草缘铺设 1 批次透明花瓣野花 `InstancedMesh`；
- **英雄轮廓高光、受击暖金微闪、橙色锁敌连线与白核爆裂冲击**（`HeroEntity.ts` / `VFXManager.ts` / `GameWorld.ts`）：
  - `HeroEntity.attachModel()` 轻量克隆材质外壳（共享 GPU 贴图），附加柔和剪影提亮与 `65ms` 暖金受击微闪 `triggerHitFlash()`；
  - `VFXManager.setTargetLockRing()` 升级为 Wild Rift 橙金锁敌圈（`0xff8c24`）+ 玩家指向当前目标的半透明细金牵引线 `targetAimLine`；`spawnBurst()` 新增 `0xfffbe6` 白核高光冲击帧。

### 1:1 Wild Rift Sleek Overhead Bars & Option 3A Mobile Minimal HUD
- **纤薄 1:1 Wild Rift 头顶血条 + 屏幕防堆叠错位**（`OverheadBarsOverlay.ts` & `main.css`）：
  - 英雄血条瘦身至 `96px×22px`（左侧圆环等级徽章 + 利落 100-HP 刻度条 + 紧凑能量条），小兵血条收窄至 `44px×6px`；
  - `OverheadBarsOverlay.update()` 加入同屏英雄血条抗重叠垂直分离算法，杜绝团战血条糊成一团；
  - 左下角虚拟摇杆重绘为极细半透明双同心环与深色轻薄摇杆头；
- **方案 3A 双端自适应 HUD（手机默认无底栏极简 · 桌面端保留经典底栏 · 设置三档可切）**（`playerProfile.ts`, `types/game.ts`, `GameWorld.ts`, `HUDManager.ts`, `main.css`）：
  - `PlayerSettings` 新增 `hudLayoutMode: 'auto' | 'mobile_minimal' | 'desktop_classic'`（默认 `'auto'`），手机横屏（`<= 960px` 或 `<= 520px` 高）自动启用 `.hud-wr-minimal`，彻底隐藏底部 `.hero-vital-panel` 释放约 **`+14%`** 下半屏垂直视野，同时支持局内设置弹窗实时三档切换；
  - 左上角小地图右侧新增 **4 位队友实时状态头像栏** `#hud-ally-monitors`（血条 + 绿色大招就绪圆点 + 阵亡复活秒数）；小地图正下方收敛为方形金币商店按钮 + 纯图标快捷出装格；
  - 顶部中央新增 **锁定敌方目标状态条** `#hud-target-bar`（头像 + 等级 + 猩红血条与精确数值）；
  - 右下角主普攻键按英雄近/远程属性自动切换 Wild Rift 发光青蓝斜剑 / 发光青蓝长箭 SVG，Q/W/E/R 技能键新增青蓝 SVG 圆环冷却进度弧 `.skill-cd-arc`。

### Root-Cause Bug Fixes（两轮自动化验收 + 逐图目视审校闭环）
1. **首轮高对比受击闪白导致英雄模型瞬间泛白过曝**：
   - **Root Cause**：`HeroEntity.triggerHitFlash()` 初始设置 `emissive=0xfff4e0, emissiveIntensity=0.78`，在 ACES 曝光 `1.24` 下把盖伦/亚索盔甲冲成纯白剪影。
   - **Fix**：调整为 `0xd89238` 暖金微闪（`intensity=0.28`, `65ms`），既保留清晰打击反馈又 100% 保持原版手绘贴图质感。
2. **首轮河道焦散乘法阈值产生白色噪点 & 野花贴图残留绿底圆斑**：
   - **Root Cause**：`c1 * c2 * 1.9` 高频相乘把 Voronoi 节点放大成离散白点；`sr_wildflower_decal.webp` 初始使用亮度径向遮罩，残留了绿色草皮底圆。
   - **Fix**：降低焦散频率至 `7.2` 并改为柔和加权丝带 `(c1 + c2) * 0.48 + c1 * c2 * 0.36`；改用蓝紫/金黄花瓣严格色键抠图（`3.9 KB` 纯花瓣零绿底）。
3. **`667×375` 窄屏手机顶部目标血条与右上角战绩条轻度重叠 & 右侧信号栏接近头像锁敌**：
   - **Root Cause**：`667px` 窄屏下右上角保留了 `0兵` 芯片导致左缘触碰居中目标血条。
   - **Fix**：窄屏极简模式隐藏冗余补刀分隔、微调目标血条至 `left: 44.5%` 并收紧信号按钮至 `22–24px`，将头像锁敌列左移留白，实测 `852×393` 与 `667×375` 全元素 0 重叠。
4. **地表单像素 5 次无条件微细节纹理采样降低低端 GPU/软件渲染帧率**：
   - **Root Cause**：首版着色器在平地无条件对草地/石板/基地三贴图共采样 5 次。
   - **Fix**：按表面权重阈值 `> 0.02` 分支裁剪至 `1–2` 次采样，显著提升移动端帧率稳定性。

### Verification & Test Screenshots (`verify_v200_wildrift_visuals_hud.mjs`)
- **Build & Path Audit**：`tsc --noEmit && vite build` 零报错；`dist/` 零 `/assets/` 绝对根路径泄漏（`CLEAN_SUBPATH_URLS`）；
- **Headless Chrome CDP 全端验收**：`852×393`（灵动岛横屏）、`667×375`（iPhone SE 横屏）、`1280×720`（桌面端）全断言通过；7/7 项 `v2.0.0` 新资产 `HTTP 200`，`0` 404、`0` WebGL Shader 警告、`0` Console 报错；`verifyMapOverhaul()` 全部物理与导航断言 100% 绿灯。

| 灵动岛手机横屏 `852×393`：1:1 Wild Rift 无底栏通透 HUD + 青蓝近战剑 + 冷却圆环 + 队友/目标状态条 | iPhone SE `667×375`：远程英雄自动切换青蓝长箭普攻键 + 紧凑青蓝回城条 + 0 重叠排版 |
| :---: | :---: |
| ![852x393手机极简HUD实战](./docs/releases/v2.0.0/01_mobile_852_wr_minimal_combat.jpg) | ![667x375手机极简HUD回城与远程箭](./docs/releases/v2.0.0/02_mobile_667_se_minimal_recall.jpg) |

| 中路近景：8× 高频手绘石板与向阳草地 + 路边燃焰石火盆 + 无绿晕蓝紫野花 + 透底河道 | 河道实战：丝滑青绿透底焦散水流 + 纤薄 1:1 血条 + 橙色锁敌牵引线 + 暖金受击微闪 |
| :---: | :---: |
| ![中路8x高频地表与燃焰石火盆](./docs/releases/v2.0.0/04_midlane_8x_detail_braziers.jpg) | ![河道透底焦散水流与纤薄血条](./docs/releases/v2.0.0/05_river_caustics_reeds_combat.jpg) |

| 蓝 Buff 野区近景：高频苔草土地 + 崖边燃焰火盆 + 精致野花花瓣 + 3D 峭壁 | 桌面端 `1280×720`：保留经典底栏 + 局内设置新增「自动 / 手游极简 / 端游经典」三档 HUD 切换 |
| :---: | :---: |
| ![蓝Buff野区生态与石火盆](./docs/releases/v2.0.0/06_jungle_blue_ecology_flowers.jpg) | ![桌面端HUD布局三档切换设置](./docs/releases/v2.0.0/03_desktop_1280_classic_hud_settings.jpg) |

---

## [v1.9.3] - 2026-11-28
**主题：分路选择页居中大地图重构（去重影、去右上角返回按钮、底部 5 路横条）+ 召唤师峡谷三层真 3D 实体野区/龙坑峭壁、雕塑岩峰与立体三层松冠全面升级**

### Architecture & Official Asset Pipeline (`scripts/sync-v193-official-jungle-walls.py`)
- **新增官方野区/龙坑峭壁与魔沼蛙洞穴 3D 资产同步管线** `scripts/sync-v193-official-jungle-walls.py`（`package.json` 注册 `npm run sync-v193-jungle`），从 Riot CommunityDragon 官方库同步、分层拼合并校验 **4 项自托管官方资产**（总增量仅 **`+117 KB`**，重建 `public/assets/local-manifest.json` 至 **`1,019` 项**、`113.7 MB`，升级 `public/sw.js` 缓存至 `rift-moba-assets-v11`）：
  1. `public/assets/world/map/sr_cliff_dragon_pit.webp`（`17.5 KB`）：提炼自官方 2048px `earth_river_dragoncamp_island_a_1bitalpha.png`，合成青苔顶沿 + 暗岩风化花岗岩 + 龙坑雕拱基座的水平无缝 256×512 分层峭壁贴图；
  2. `public/assets/world/map/sr_jungle_cliff_blue.webp`（`31.6 KB`）：提炼自官方 `earth_south_bluecamp_island_a.png` + `_chunk_jungle_west_island_b`，合成蓝紫玄武岩 + 幽林青苔顶沿的无缝冷色调野区岩壁贴图；
  3. `public/assets/world/map/sr_jungle_cliff_red.webp`（`32.9 KB`）：提炼自官方 `_chunk_jungle_south_island_b`，合成暖岩苔壁 + 雕岩底托的无缝红方野区岩壁贴图；
  4. `public/assets/world/sru_gromp_prop.glb`（`34.8 KB`）：转换自官方 `sru_gromp_prop.skn`（`662` 面）+ 官方贴图，严格执行 glTF 2.0 `0x20` JSON 空格填充并归一化至 `X=[-2.37, 2.37]`, `Y=[0.00, 3.40]`, `Z=[-2.18, 2.18]`，由 `src/assets/WorldModelBank.ts` 在 `preload('mid')` 并行预载并通过 `createGrompPropVisual()` 实装至红蓝魔沼蛙岩壁背侧。

### UI / Layout Refactor (`src/ui/HeroSelectUI.ts` & `src/styles/main.css`)
- **移除右上角返回按钮**：彻底删除 `#btn-role-back`（`↩ 返回房间` / `返回大厅`）DOM 与事件绑定，顶栏仅保留左上角模式标识与正中倒计时标题，避免玩家误触退出选路阶段；
- **消除双地图重影并实现像素级居中**：移除 `.wr-role-screen` 底层重叠的 `sr_champ_intro.jpg` 背景图，将官方 3D 浮空峡谷主图 `pos_map_south.png`（含 5 路可点击点位与动态行军 SVG 路径）作为页面中央唯一主视觉严格居中展示（三端实测 `mapCenterOffsetPx <= 0.008px`）；
- **重构底部 5 路横向停靠栏（`.wr-role-bottom-dock`）**：由原有左右分栏改为底部紧凑双排布局——上排等宽 5 路横条（`单人路 | 打野 | 中路 | 双人路 | 辅助` + 默认召唤师技能图标），下排汇聚选中分路英雄推荐头像、`我方分配` 5 名队友标签与官方发光主确认按钮 `#btn-confirm-role`，在 `1280×720`、`852×393`（灵动岛）与 `667×375`（iPhone SE）下均实现 0 重叠、0 溢出、0 裁切。

### True 3D Solid Cliff & Forest Crown Engine (`BattlefieldMapBuilder.ts` & `RenderEngine.ts`)
- **Layer 1A — 1:1 像素相锁立体地形网格**（`createSculptedRiftTerrainGeometry()`）：
  - 网格拓扑调整为 `PlaneGeometry(159, 159, 159, 159)`（外圈延展至 `±80`），使全部 `160×160` 内部顶点严格相锁于 `RIFT_NAV_SDF` 的 `.5` 像素中心，确保即使 1 格宽的窄野区墙与高地大门侧墙也获得完整实体体积；
  - 抬升曲线收紧饱和深度至 `0.46u`（野区/龙坑）与 `0.50u`（基地石城墙），使所有窄墙（蓝/红 Buff 弯月墙、F6 岩柱、小龙坑壁）皆高耸至 `3.05u–3.45u`（高于英雄、齐平 3.7u 官方基地大门）并开启 `castShadow = true` 与 `receiveShadow = true`；
  - `RenderEngine.ts` 同步校准平行光阴影偏移 `shadow.bias = -0.0005`、`shadow.normalBias = 0.045`，消除高峭壁自阴影条纹；
  - `applyFiveBiomeWallShader()` 升级为 5 生物群落（秩序蓝城墙 / 混沌红城墙 / 大小龙坑苔岩 / 蓝野区玄武岩 / 红野区暖苔岩）立面 + 高台顶面（`rMesaTop`）自动融合着色器，可行走地面（`y == 0`）保持 100% 原版 `sr_full_rift.webp` 锐利度，墙顶彻底清除二维小地图暗色阴影涂抹。
- **Layer 1B — 水密无裂纹 Marching-Squares 3D 斜角崖裙 + 墙脚接触 AO**（`createRiftContourCliffAndShadow()`）：
  - 对 `160×160` 采样网格施加 1 轮轻量 `[1, 2, 1]/4` 可分离平滑消除 45° 斜角锯齿，沿 `iso = -0.10` 提取连续等高线并基于端点连续 SDF 梯度法线 `gradNorm(px, pz)` 焊接相邻段顶点（0 垂直黑缝），4 层陡崖剖面顶部（Tier 3）按实际地形高程内收并压入台面 `0.08u` 之下（含薄墙防穿刺判断 `isThin`），同时生成贴地软接触 AO 阴影带。
- **Layer 2 — 有机多面雕塑 3D 岩体与岩峰**（`createFacetedCliffCragGeo()`）：
  - 以细分二十面体（`IcosahedronGeometry`）叠加确定性岩面凿削位移、三平面分层 UV 与顶部青苔顶点色构建不规则立体巨岩与尖峰（分 5 个 `InstancedMesh` 批次开启 `castShadow = true`），沿大小龙坑、红蓝 Buff、三狼、F6、石甲虫墙肩自然嵌合，严格避开行走路径与 4 座基地大门。
- **Layer 3 — 3 层立体放射松枝冠**（`createLayeredPineCanopyGeo()`）：
  - 基于 Riot 官方手绘松枝扇片 `sr_foliage_canopy.webp`（底部叶柄、顶部扇弧）构建 3 层共 11 片微垂放射松冠，法线向天穹偏置并配自底向上明暗顶点色与柔和林冠漫反射，在 52° MOBA 俯视角下呈现饱满立体的 Summoner's Rift 苍松轮廓，彻底消灭旧版双竖面十字交叉黑片。

### Root-Cause Bug Fixes（四轮自动化验收 + 逐图目视审校闭环）
1. **`smoothstep01()` 降序边界退化导致全图误用小龙坑岩壁贴图**：
   - **Root Cause**：原 `smoothstep01(edge0, edge1, x)` 使用 `Math.max(1e-5, edge1 - edge0)`，当 `classifyRiftWallZone()` 传入降序区间 `smoothstep01(17.5, 11.5, dist)` 时分母被钳制为 `+1e-5`，导致 `pitW` 在全地图恒为 `1.0`，蓝/红野区全部错误渲染小龙坑贴图。
   - **Fix**：重写 `smoothstep01()` 支持任意升降序区间，恢复 5 大生物群落（秩序/混沌城墙、龙坑、蓝野区、红野区）精准分区。
2. **Marching-Squares 分段独立法线导致弯墙出现垂直黑缝**：
   - **Root Cause**：首轮按线段中点统一法线偏移外推，相邻折线段在拐角处端点脱节形成细黑裂纹。
   - **Fix**：改为纯坐标函数 `evalEndpoint(px, pz)` 计算端点共享梯度法线与世界坐标连续 UV `(px + pz) * 0.16`，实现相邻段逐顶点位级焊接（0 裂纹）。
3. **`PlaneGeometry(160, 160, 160, 160)` 半格相移叠加 `Math.max(2.90, ...)` 造成蓝方高地大门左侧出现悬浮薄片墙**：
   - **Root Cause**：`RIFT_NAV_SDF` 像素中心在 `*.5` 坐标而旧地形顶点在整数坐标，导致 `blue_gate_top` 左侧 1 格窄石墙（`+0.5 / -0.5 / +0.5`）插值抵消为 `0.0` 平地，同时崖裙硬钳 `Math.max(2.90, ...)` 凭空拉出一片孤立纸片墙。
   - **Fix**：地形改用 `segs = 159` 与 SDF `.5` 像素中心 1:1 相锁，同时移除崖裙 `2.90` 人为托底、仅按真实高程构建并增加 `isThin` 薄墙内收保护，使大门左右两侧均形成厚重严密的高地石城墙。
4. **首版官方崖壁贴图局部亮黄条带与竖插松树黑 `X` 刀片**：
   - **Root Cause**：官方原图集局部含火炬光照黄斑，且旧版树冠以两片近垂直平面交叉（`tilt = 0.30`），在 52° 俯视角下呈窄黑 `X` 十字。
   - **Fix**：在 `sync-v193-official-jungle-walls.py` 中精选纯净暗苔岩区重新合成三套野区贴图，并将树冠升级为 3 层近水平微垂放射松枝冠 `createLayeredPineCanopyGeo()`。
5. **`1280×720` 分路页底部第 5 位队友名称（`圣光守护`）尾部轻微裁切**：
   - **Root Cause**：`.wr-role-bottom-dock` 最大宽度偏窄且 3 列配比压缩了中间队友列表宽度。
   - **Fix**：将 `.wr-role-bottom-dock` 放宽至 `1140px` 并重平衡网格为 `1.05fr 1.25fr auto`，三端实测全部 5 位队友昵称 100% 完整展示。

### Verification & Test Screenshots
- **构建与子路径校验**：`npm run build` 0 报错（`tsc --noEmit && vite build`，`8.74s`）；`dist/` 零绝对 `/assets/` 路径（`CLEAN_SUBPATH_URLS`）。
- **自动化 CDP 实机验收（`verify_v193_role_center_and_3d_jungle_walls.mjs`）**：
  - 全量断言 **100% PASS**：**6 / 6** 项 v1.9.3 官方新资产均 `HTTP 200` 加载成功、**0 HTTP 404**、**0 WebGL Shader 警告**、**0 控制台报错**；
  - 分路选择页三端几何审计：`1280×720`（`mapCenterOffsetPx = 0.008px`, `hasBackBtn = false`, `mapOverlapsDock = false`, `dockOverflowsBottom = false`）、`852×393` 灵动岛横屏（`mapCenterOffsetPx = 0px`）、`667×375` iPhone SE（`mapCenterOffsetPx = 0px`），全量 `0` 破图；
  - 峡谷物理与门禁零回归：`structureCount = 30`、`campCount = 16`、`minCampSdf = 3.34`、`baseGateCount = 4`、`wallBlocked = true`、`flashWallHopOk = true`、`blastConeHopOk = true`、`sim10sAliveHeroes = 10`。

| 修复前（v1.7.0 左偏地图 + 双图重影 + 右上角返回按钮） | 修复后（v1.9.3 居中单主图 + 底部 5 路横条 + 移除返回按钮） |
| :---: | :---: |
| ![v1.7.0 旧版分路页](./docs/releases/v1.7.0/05_role_select_iso_map_1280.jpg) | ![v1.9.3 居中大地图分路页](./docs/releases/v1.9.3/01_role_select_centered_1280.jpg) |

| 修复前（v1.9.2 低矮柔坡小龙坑壁） | 修复后（v1.9.3 三层真 3D 陡峭苔岩峭壁 + 实景投射阴影） |
| :---: | :---: |
| ![v1.9.2 旧版小龙坑](./docs/releases/v1.9.2/03_mid_river_dragon_triplanar_cliffs.jpg) | ![v1.9.3 真3D小龙坑峭壁](./docs/releases/v1.9.3/03_dragon_pit_true_3d_cliffs.jpg) |

| 修复前（v1.9.2 低矮平缓蓝 Buff 墙体） | 修复后（v1.9.3 蓝紫玄武岩真 3D 陡壁 + 雕塑巨岩 + 3 层立体松冠） |
| :---: | :---: |
| ![v1.9.2 旧版蓝Buff野区](./docs/releases/v1.9.2/04_jungle_blue_buff_stone_walls.jpg) | ![v1.9.3 蓝Buff真3D野区峭壁](./docs/releases/v1.9.3/04_blue_buff_gromp_true_3d_walls.jpg) |

| 红 Buff & F6 暖苔岩真 3D 峭壁与立体松林 | 蓝方高地 3D 德玛西亚石城墙与官方大门严丝合缝 |
| :---: | :---: |
| ![v1.9.3 红Buff与F6真3D岩壁](./docs/releases/v1.9.3/05_red_buff_raptors_true_3d_walls.jpg) | ![v1.9.3 蓝方高地3D城墙与大门](./docs/releases/v1.9.3/06_blue_base_3d_wall_basedoor_match.jpg) |

| 手机灵动岛横屏（852×393）居中大地图与底部 5 路横条 | — |
| :---: | :---: |
| ![v1.9.3 灵动岛手机横屏分路页](./docs/releases/v1.9.3/02_role_select_centered_mobile_852.jpg) | 居中误差 `0px` · 顶部零多余按钮 · 底部 5 路与队友分配零裁切 |

---

## [v1.9.2] - 2026-11-28
**主题：召唤师峡谷 & 嚎哭深渊围墙、基地大门与冰桥护栏 1:1 官方素材全面替换（彻底清零 `BoxGeometry` / `OctahedronGeometry` 占位符，落地 Riot 官方 3D 基地大门、世界空间三平面官方手绘石墙/悬崖立面与大乱斗官方 3D 锁链/雕石护栏/治疗遗物）**

### Architecture & Official Asset Pipeline (`scripts/sync-v192-official-walls-gates.py`)
- **新增官方围墙/基地门/冰桥资产同步管线** `scripts/sync-v192-official-walls-gates.py`（`package.json` 注册 `npm run sync-v192-walls`），从 Riot CommunityDragon 官方库同步、转码并校验 **20 项自托管官方资产**（总增量仅 **`+860 KB`**，重建 `public/assets/local-manifest.json` 至 **`1,015` 项**、`113.6 MB`，升级 `public/sw.js` 缓存至 `rift-moba-assets-v10`）：
  1. **召唤师峡谷官方 3D 基地能量门（`.skn -> .glb`）与屏障/地面符文 VFX**：
     - `public/assets/world/basedoor_order.glb`（`220.9 KB`，源自 `assets/shared/particles/sruap_order_basedoor_rg.skn` + `sruap_order_basedoor.png`，归一化跨度 `X=[-3.40, 3.40]`, `Y=[0, 3.66]`）；
     - `public/assets/world/basedoor_chaos.glb`（`160.0 KB`，源自 `assets/maps/particles/default/sruap_chaos_basedoor_rg.skn` + `sruap_chaos_basedoor.png`，归一化跨度 `X=[-3.40, 3.40]`, `Y=[0, 3.82]`）；
     - 官方双层流动屏障与门禁符文贴图 `public/assets/vfx/map/basedoor_{order,chaos}_{barrier,barrier_mult,glow}.webp`、`basedoor_order_groundglow_{top,bottom}.webp`、`basedoor_chaos_arearing.webp`。
  2. **召唤师峡谷官方手绘红蓝城墙立面无缝贴图**（从 Riot 2048×2048 官方城墙贴图集 `_chunk_base_south_walls_b` / `_chunk_base_north_walls_b` 提取纯不透明石砖条带，通过 `make_seamless_x_strip()` 水平 22% 羽化叠接与 `compose_stratified_wall()` 自上而下分层拼接）：
     - `public/assets/world/map/sr_wall_order_stone.webp`（`15.3 KB`，蓝方德玛西亚青苔压顶 + 雕石砌块 + 青岩基座）；
     - `public/assets/world/map/sr_wall_chaos_stone.webp`（`18.5 KB`，红方诺克萨斯裂石压顶 + 暗曜砌砖 + 铁灰基座）。
  3. **嚎哭深渊（大乱斗）官方 3D 巨型锁链/断崖支撑 + 雕石护栏贴图 + 官方治疗遗物 VFX**：
     - `public/assets/world/ha_chains.glb`（`128.8 KB`，源自 `ha_ap_chains.skn` + `.png`，22u 巨型弗雷尔卓德铁链）；
     - `public/assets/world/ha_cutaway.glb`（`77.2 KB`，源自 `ha_ap_cutaway.skn` + `.png`，桥外断崖石柱支撑）；
     - `public/assets/world/map/aram_lane_walls_stone.webp`（`38.6 KB`，精准裁切自官方 `structure_lane_walls.png`）与 `aram_pillar_stone.webp`（`7.1 KB`，源自 `structure_lane_walls2.png` 雕柱+黄铜环）；
     - `public/assets/vfx/map/ha_relic_{halo,cylinder,spark}.webp`（源自官方 `ha_ap_healthrelic/skins/base/particles/`）。

### 3D Map Rendering Upgrades (`WorldModelBank.ts` / `BattlefieldMapBuilder.ts` / `riftNavData.ts`)
- **`src/assets/WorldModelBank.ts`**：在 `preload('mid')` 并行预载 `basedoor_order.glb` / `basedoor_chaos.glb`，在 `preload('aram')` 并行预载 `ha_chains.glb` / `ha_cutaway.glb`，并新增共享 GPU 几何体与材质的实例化工厂 `createBaseDoorVisual(team)`、`createAramChainsVisual()`、`createAramCutawayVisual()`。
- **召唤师峡谷 4 座官方 3D 基地能量门**（`src/assets/BattlefieldMapBuilder.ts`）：彻底删除 `createBaseEnergyGateVisual()` 中的 `BoxGeometry` 灰方柱与 `OctahedronGeometry` 菱形占位符，改由 Riot 官方 3D 秩序/混沌门座模型 + 双层反向滚动官方能量屏障着色器（`basedoor_*_barrier` × `barrier_mult`）+ 官方地面门禁符文光晕 + 双侧符文光晕共同构成。
- **单 DrawCall 128×128 地形 + 世界空间三平面（Tri-Planar）官方石墙/悬崖立面着色器**（`src/assets/BattlefieldMapBuilder.ts`）：
  - `createSculptedRiftTerrainGeometry()` 网格精度升至 `128×128` 并新增 `aWallBiome` 顶点属性（区分蓝方德玛西亚城墙 / 红方诺克萨斯城墙 / 野区与龙坑苔岩悬崖）；
  - `terrainMat.onBeforeCompile` 注入轻量三平面坡度混合片元着色器（`rSlope = smoothstep(0.975, 0.72, abs(rNorm.y)) * smoothstep(0.04, 0.26, vRiftWPos.y)`）：所有可行走平地（`normal.y == 1, y == 0`）保持 100% 原版 `sr_full_rift.webp` 清晰地表，所有城墙与龙坑/野区陡崖立面按世界坐标投影官方分层石墙或手绘岩壁贴图并辅以墙顶石沿高光，彻底消除斜坡俯视像素拉伸模糊。
- **嚎哭深渊（大乱斗）冰桥全面官方化**（`src/assets/BattlefieldMapBuilder.ts`）：
  - 彻底删除 `BoxGeometry` 黑方块护栏、`OctahedronGeometry` 菱形火盆与 `BoxGeometry` 绿色十字治疗遗物；
  - 新增带斜角城垛剖面与精确外向法线绕序的 `carvedParapetGeo` 单批次 `InstancedMesh` 护栏（映射 `aram_lane_walls_stone.webp`）、八棱雕石灯柱 + 火盆杯 + 官方光晕火焰（映射 `aram_pillar_stone.webp` + `basedoor_*_glow.webp`）、桥外两侧悬挂官方 3D 巨型铁链 `ha_chains.glb` 与桥下断崖岩柱 `ha_cutaway.glb`，以及官方 `ha_relic_halo/cylinder/spark` 立体翡翠光柱治疗遗物祭坛。

### Root-Cause Bug Fixes（自动化审计 + 两轮逐图目视审校闭环）
1. **GLB 2.0 JSON Chunk 尾部空字节（`0x00`）导致 3 个新官模静默加载失败**：
   - **Root Cause**：首轮 `sync-v192-official-walls-gates.py` 对 GLB 的 `JSON` chunk 调用了以 `\x00` 补齐 4 字节对齐的 `pad4()`；glTF 2.0 规范明确要求 JSON chunk 必须以 ASCII 空格 `0x20` 填充（仅 BIN chunk 用 `0x00`），导致 `GLTFLoader.parse()` 内部 `JSON.parse()` 抛出语法异常并静默回退 `null`，`basedoor_order.glb`、`basedoor_chaos.glb`、`ha_chains.glb` 首轮未渲染。
   - **Fix**：修正为严格 `0x20` 空格对齐并在导出阶段强制执行 `assert b"\x00" not in json_bytes` + `json.loads()` 自检；复测后全部 4 座基地大门官模与大乱斗巨型锁链完整渲染。
2. **`local-manifest.json` 的 `files` 字段类型退化引发 14 条可选模型 404 探测**：
   - **Root Cause**：`rebuild_manifest()` 首版将 `files` 写为 `{ path: bytes }` 对象字典而非 `AssetLoader.ts` 预期的字符串数组 `[ path, ... ]`，导致清单校验失效并触发对不存在 `/assets/models/*.glb` 的额外请求。
   - **Fix**：恢复标准清单格式 `{"version":"1.9.2","generatedAt":...,"count":1015,"files":[...]}`，复测全流程降至 **0 HTTP 404**。
3. **召唤师峡谷 4 座基地大门 `yaw` 符号镜像翻转**：
   - **Root Cause**：`src/config/riftNavData.ts` 中原 `RIFT_BASE_GATES` 沿用了未取反的 `atan2(dz, dx)`（`+0.44 / +1.13`），而在 Three.js 右手坐标系中 `rotation.y = yaw` 将局部 `+X` 映射至 `(+cos(yaw), 0, -sin(yaw))`（需取 `-atan2(dz, dx)`），导致首轮能量门斜穿城墙而非顺着墙体缺口对齐。
   - **Fix**：通过解析 `160×160` `RIFT_NAV_FLAGS_ZLIB_B64` 门洞两侧墙体像素精确校准四门朝向为 `-0.44 / -1.13 / 2.01 / 2.70`，令 4 座官方 3D 基地大门严丝合缝卡入官方涂绘石座与弧形城墙缺口。
4. **龙坑/野区悬崖三平面坡度阈值偏陡导致首轮混合权重仅 13%**：
   - **Root Cause**：野区与龙坑斜坡法线 `normal.y ≈ 0.83`，原 `smoothstep(0.92, 0.56, abs(rNorm.y))` 在 `0.83` 处输出仅 `0.16`，致使小龙坑及蓝 Buff 岩壁仍大量透出拉伸糊化的俯视底图。
   - **Fix**：收紧城墙与悬崖倒角高度曲线（`1.85u / 2.05u` 过渡宽度）并将三平面坡度曲线调优为 `smoothstep(0.975, 0.72, abs(rNorm.y))` + 合理提亮石墙/岩壁反照率，确保可行走地面 100% 零干扰的同时让龙坑与野区峭壁呈现锐利岩层质感。

### Verification & Test Screenshots
- **构建与子路径校验**：`npm run build` 0 报错（`tsc --noEmit && vite build`，`8.93s`）；`dist/` 零绝对 `/assets/` 路径（`CLEAN_SUBPATH_URLS`）；4 个新 GLB 均通过 JSON 0x20 对齐与解析校验。
- **自动化 CDP 实机验收（`verify_v192_official_walls_gates.mjs`）**：
  - 全量断言 **100% PASS**：**13 / 13** 项 v1.9.2 核心官方新资产均 `HTTP 200` 加载成功、**0 HTTP 404**、**0 WebGL Shader 警告**、**0 控制台报错**；
  - 召唤师峡谷物理与门禁零回归：`baseGateCount = 4`、`blueGateAllowsAlly = true`、`blueGateBlocksEnemy = true`、`wallBlocked = true`、`flashWallHopOk = true`、`sim10sMinHeroSdf = 1.19`；
  - 嚎哭深渊治疗遗物实机触发验证：`healed = true`、`hpDelta = +166`、`cooldownAfter = 40s`。

| 修复前（v1.9.0 蓝方占位灰柱与菱形） | 修复后（v1.9.2 Riot 官方 3D 秩序大门 + 德玛西亚三平面石城墙） |
| :---: | :---: |
| ![v1.9.0 蓝方占位大门](./docs/releases/v1.9.0/01_blue_base_gates_t3_banners.jpg) | ![v1.9.2 蓝方官方3D大门与石城墙](./docs/releases/v1.9.2/01_blue_base_official_basedoor_walls.jpg) |

| 红方高地近景：Riot 官方 3D 混沌大门 + 诺克萨斯三平面暗石城墙 | 小龙坑近景：官方三平面苔岩峭壁立面（零拉伸糊墙）与炼狱亚龙 |
| :---: | :---: |
| ![v1.9.2 红方官方3D大门与石城墙](./docs/releases/v1.9.2/02_red_base_official_basedoor_walls.jpg) | ![v1.9.2 小龙坑三平面苔岩峭壁](./docs/releases/v1.9.2/03_mid_river_dragon_triplanar_cliffs.jpg) |

| 蓝 Buff 野区近景：立体野区石墙走廊质感与潜行草丛 | 嚎哭深渊近景：官方雕石护栏 + 3D 巨型锁链 + 官方治疗遗物光柱 |
| :---: | :---: |
| ![v1.9.2 蓝Buff野区立体岩壁](./docs/releases/v1.9.2/04_jungle_blue_buff_stone_walls.jpg) | ![v1.9.2 嚎哭深渊官方护栏锁链与治疗遗物](./docs/releases/v1.9.2/05_aram_official_walls_chains_relic.jpg) |

| 修复前（v1.9.0 大乱斗方块护栏与绿十字） | 手机横屏 852×393（灵动岛安全区）蓝方下路官方 3D 大门实景 |
| :---: | :---: |
| ![v1.9.0 大乱斗占位护栏与绿十字](./docs/releases/v1.9.0/07_aram_health_relics_bridge.jpg) | ![v1.9.2 灵动岛852x393蓝方下路大门实景](./docs/releases/v1.9.2/06_mobile_852_island_basedoor_combat.jpg) |

---

## [v1.9.1] - 2026-11-28
**主题：大厅界面 1:1 复刻国服《英雄联盟手游 / Wild Rift》原版按钮与排序（保留 2021 魔女全系动态视频背景，彻底去除多余宣传文案）**

### Architecture & 1:1 Wild Rift CN Home Lobby Refactor
- **UI 模板与交互重构**（`src/ui/HeroSelectUI.ts`）：
  - 彻底移除旧版 `.wr-home-centerpiece` 中央/左下宣传文案（`LEAGUE OF LEGENDS · COVEN 2021` / `召唤师峡谷` / `5V5 经典三路推塔...`）及旧版顶栏画质/主题文字胶囊，保持画面中心 100% 通透展示官方 2021 魔女动态循环视频（`#wr-home-bg-video` + 全部 7 套魔女 MP4 + 经典峡谷选项 + `localStorage` 记忆 + 离屏释放 `releaseLobbyVideo()`）。
  - 新增 19 枚精绘国服手游风格矢量图标常量（`SVG_CN_*`：蓝色晶石棱钻、点券金纹、齿轮、信封、公告板、聊天气泡、双人好友、翡翠 Wi-Fi/电量、金色活动宝箱、翡翠任务瓶、微社区金徽、首充蓝钻、招募小旗、AI 机器人头像、商城金币堆、名片与四宫格 `⊞`），确保 Retina 与移动端横屏零锯齿、零额外 HTTP 请求。
  - **1:1 复刻全部 6 大区域与按钮排序**：
    1. **顶栏（`.wr-cn-topbar`）**：左上双金环圆形头像 + 底部棱形等级徽章 + 昵称 + 细长蔚蓝经验条 + 细金横线下两枚小图标（名片 -> 历史战绩，四宫格 `⊞` `#btn-toggle-bg-picker` -> 2021 魔女动态背景选择器）；顶中蓝色晶石 + 点券 + `+`；顶右严格 5 枚顺序图标（`⚙ 设置`、`✉ 邮箱[金点]`、`📋 活动`、`💬 聊天`、`👥 好友`）+ 细竖线 + 绿色 Wi-Fi/电量状态。
    2. **左侧三联卡组（`.wr-cn-left-stack`）**：突出金色宝箱顶徽的 `8 | 活动进行中` 金框主卡 + 贴附式艾希头像 `奖励 / 等级5` + 贴附式翡翠任务瓶 `任务` 与进度条。
    3. **右侧快捷栏（`.wr-cn-right-stack`）**：顶部并排 `微社区` 与 `首充`；正下方带 `◀` 指示箭头的纵向半透 4 人好友头像快捷列（复用自托管官方英雄头像 `yasuo/ahri/jinx/lux` + 绿/青在线状态点，点击直达跨端联机开黑）。
    4. **左下角聊天条（`.wr-cn-chat-strip`）**：招募 `+` 按钮 + 无边框右渐隐 `系统 | 已加入综合频道` 聊天预览条（支持实时发言并同步预览）。
    5. **右下角核心开战区（`.wr-cn-play-cluster`）**：左侧青蓝光边 `快速开始 人机(入门)` 机器人胶囊（`#btn-quick-start-ai`，点击一键直入匹配队列），无缝嵌套右侧突出底栏之上的超大双金环蓝光圆形 **`开始`** 球（`#btn-home-play`，仅保留纯白「开始」二字，移除旧版 `PLAY` 副标）。
    6. **底部 6 项导航栏（`.wr-cn-bottombar`）**：左起严格按 **`商城`（带金币图标）| `藏品`（右上金点，直达 35 英雄 3D 图鉴）| `备战`（官方装备库）| `排行`（历史战绩）| `背包`（8 套动态背景快捷切换）| `任务`（实时进度中心）** 均分排布。
  - 扩展 `HomeDrawer` 状态联合类型并补齐 7 个轻量化功能弹窗（`settings` / `events` / `mail` / `missions` / `backpack` / `store` / `chat`），实现零死按钮：原顶栏「画质 低/中/高 (`#init-quality-group`)」「静音开关 (`#wr-home-mute`)」「默认地图切换」统一收纳至 `⚙ 系统设置` 弹窗。
- **像素级样式与全端响应式适配**（`src/styles/main.css`）：
  - 新增 `.wr-cn-lobby` 完整桌面端（`1280×720`）与移动端横屏（`max-width: 900px, max-height: 450px`）样式，全面兼容 `--safe-left / --safe-right / --safe-top / --safe-bottom` 灵动岛与刘海安全区。

### Root-Cause Bug Fixes（实机截图逐帧目视审校闭环）
1. **动态壁纸选择器弹窗底部遮挡底栏及副标题裁切**：首轮 `1280×720` 截图发现 `#wr-bg-picker-popover`（锚定于左上 `⊞` 下方 `top: 96px`）使用旧版 `max-height: calc(100% - 124px)` 导致底边越入 `.wr-cn-bottombar` 顶沿，且 4 行卡片在 Flex 压缩下导致 `<small>` 副标题底部被截断；修正 `.wr-cn-bg-popover` 为 `max-height: calc(100% - 166px - var(--safe-top) - var(--safe-bottom))` 并精简卡片为单行标题后，全部 8 套主题零滚动、零裁切、与底栏保持清晰安全间距。
2. **左下聊天条右边界与右侧好友列视觉对齐**：移除 `.wr-cn-chat-bar` 原生 `1px` 四周边框改为无边框线性透明渐隐，并微调 `.wr-cn-promo-row` `padding-right` 使 `首充` 图标精确居中对齐下方 4 人好友列中轴线，与参考图完全一致。

### Verification & Test Screenshots
- **构建与子路径校验**：`npm run build` 0 报错（`tsc --noEmit && vite build`，耗时 `8.50s`）；`dist/` 零绝对 `/assets/` 路径（`CLEAN_SUBPATH_URLS`）。
- **自动化 CDP 验收（`verify_v191_wildrift_1to1_lobby.mjs`）**：
  - 全部断言 **100% PASS**，**0 HTTP 404**，**0 控制台错误**，**0 破图**，**0 越界裁切**，**0 非预期重叠**；
  - 实测默认 `coven_all` 与切换 `coven_ahri` 视频均 `readyState=4`, `1280×720`, `paused=false`, `advanceSec >= 0.57s`；点击圆形「开始」进入组队房间后 `#wr-home-bg-video` 完整释放（`hasVideoEl=false, paused=true`）；点击「快速开始 人机(入门)」直入匹配队列（`#wr-queue-timer`）；
  - 严格 DOM 校验通过：`hasCenterpiece=false`、`hasForbiddenIntro=false`、底栏顺序 `["商城","藏品","备战","排行","背包","任务"]`、顶右顺序 `["btn-open-settings","btn-open-mail","btn-open-notices","btn-open-chat","btn-open-friends"]`、`playText="开始"`（`132×132`, `borderRadius: 50%`）。

| 1280×720 1:1 国服手游大厅 + 2021 魔女全员动态视频 | 点击 ⚙ 齿轮打开系统设置（画质 / 音效 / 地图 / 动态壁纸） |
| :---: | :---: |
| ![1280x720 1:1 国服大厅与魔女动态视频](./docs/releases/v1.9.1/01_lobby_1to1_coven_1280.jpg) | ![系统设置弹窗](./docs/releases/v1.9.1/02_lobby_settings_modal_1280.jpg) |

| 点击左上 ⊞ 切换「魔女·阿狸」动态背景（零遮挡底栏） | 点击底栏「藏品」打开 35 位官方 3D 英雄图鉴 |
| :---: | :---: |
| ![魔女阿狸动态背景与壁纸选择器](./docs/releases/v1.9.1/03_lobby_coven_ahri_picker_1280.jpg) | ![35位官方3D英雄藏品图鉴](./docs/releases/v1.9.1/04_lobby_champions_35_1280.jpg) |

| 手机横屏 667×375（iPhone SE）1:1 紧凑适配无重叠 | 手机横屏 852×393（灵动岛 44px 安全区）1:1 原版排版 |
| :---: | :---: |
| ![手机横屏667x375 1:1大厅](./docs/releases/v1.9.1/05_lobby_mobile_667_1to1.jpg) | ![灵动岛852x393 1:1大厅](./docs/releases/v1.9.1/06_lobby_mobile_852_island_1to1.jpg) |

---

## [v1.9.0] - 2026-11-28
**主题：召唤师峡谷 & 嚎哭深渊 1:1 官方地图全面重构 — 160×160 官方像素校准 SDF 导航网格、3D 雕刻立面峡谷地形与稀疏河道遮罩水体、30 座官方建筑（补齐 6 座 T3 高地塔）、4 座双向阵营水晶能量门、10 株全套交互野区果实（爆裂果实翻墙/占卜花扫图/蜜糖果实）、28 处潜行草丛、闪现/位移真翻墙、AI SDF 墙面避障寻路、嚎哭深渊治疗遗物与官方 CommunityDragon UX 升级小地图**

### Architecture & 1:1 Official Map Asset / NavGrid Pipeline
- **新增 1:1 地图资源修复、官方 3D 道具转码与导航网格编译器** `scripts/sync-v190-1to1-map-overhaul.py`（`package.json` 注册 `npm run sync-v190-map`）：
  - **底图瑕疵像素级修复**：修补 `public/assets/world/map/sr_full_rift.webp`（`2560×2560`）中原始 Riot 地块拼接残留的男爵坑紫红色缺口与抗锯齿紫晕（`20,430 px`）、小龙坑东南壁白色缺口（`1,335 px`）及四角裁切边缘接缝（`6 px`）；
  - **官方小地图与 3D 地形统一仿射锁定**：采用精确校准参数（`MM_SCALE = 1.022`, `MM_DU = -0.010`, `MM_DV = 0.002`）从 CommunityDragon 官方 `assets/maps/info/map11/2dlevelminimap_base_baron1.png` 同步生成 1:1 对齐的 `public/assets/world/map/sr_minimap.webp`、`public/assets/world/map/aram_minimap.webp`，并编译输出 `160×160` 精确欧氏有符号距离场（Exact 2D Felzenszwalb-Huttenlocher EDT）+ 阵营门/河道/高地标志位压缩表 `src/config/riftNavData.ts`（`flags = 2.36 KB b64`, `sdf = 9.45 KB b64`）；
  - **官方 CommunityDragon 3D 地图道具 `.skn -> .glb` 转码**：新增 `plant_blastcone.glb`（84.7 KB）、`plant_scryer.glb`（68.8 KB）、`banner_order.glb`（138.3 KB）、`banner_chaos.glb`（125.3 KB）与 `sru_herald.glb`（485.1 KB）；
  - **官方 CommunityDragon `assets/ux/minimap/` 全套图标同步**：同步 `tower_v2.png`、`inhibitor_v2.png`、`nexus_v2.png`、`shop.png`、`jungle_plant.png`、`herald.png`、`ward_green.png`、全部 4 种信号图标 `ping_attack/retreat/omw/assist.png` 及爆裂果实地面预警环 `vfx/indicators/blastcone_indicator.webp`；
  - 重建 `public/assets/local-manifest.json`（自托管官方资产增至 **995 项**，version `1.9.0`）；升级 `public/sw.js` 缓存至 `rift-moba-assets-v9`。

### Core Gameplay, 3D Terrain & Navigation Systems
1. **1:1 SDF 导航物理、双向基地能量门与真翻墙引擎**（`src/config/riftNavGrid.ts` / `src/config/riftMap.ts` / `src/gameplay/CombatContext.ts` / `src/gameplay/HeroEntity.ts` / `src/gameplay/GameWorld.ts` / `src/gameplay/RiftAI.ts`）：
   - 解码 `pako.inflate()` 压缩的 `160×160` 双线性插值 SDF 与标志位，彻底替换旧版 12 圆形假悬崖（`RIFT_JUNGLE_CLIFFS`），实现全峡谷所有野区岩壁、大小龙坑、边路凹室石柱、红蓝基地弧形城墙的 1:1 实心阻挡与法向切线丝滑贴墙滑行（`clampToRiftNavGrid` / `resolveHeroObstacles`）；
   - **双向阵营基地能量门（4 座）**：`NAV_FLAG_GATE_BLUE / NAV_FLAG_GATE_RED` 实现友方畅通穿越、敌方精准拦截推回；
   - **英雄联盟原版翻墙机制（`resolveRiftBlink`）**：接入闪现（`F`）、全部英雄位移技能（`HeroEntity.dashState`）及爆裂果实弹射，严格遵循「过墙中线即弹出至对岸」规则，实测可干净翻越大龙坑、小龙坑、基地城墙与所有野区岩壁；
   - **AI 1:1 墙面避障转向（`steerDirectionAroundRiftWalls`）**：接入 `RiftAIController`，10 秒 5v5 全图推演实测全部 10 名英雄无卡墙、无穿模（`sim10sMinHeroSdf = 1.19`）。
2. **单 DrawCall 3D 雕刻峡谷地形 + 稀疏河道水体 + 完整地标**（`src/assets/BattlefieldMapBuilder.ts` / `src/assets/WorldModelBank.ts`）：
   - `createSculptedRiftTerrainGeometry()`（`96×96` 精细网格，1 DrawCall）将 `sr_full_rift.webp` 1:1 映射到所有真实隆起的 3D 悬崖、龙坑岩壁与基地高墙，并烘焙顶点色环境光遮蔽（AO）与阵营/龙坑微调色，同时保持所有可行走地面严格 `y = 0` 贴合不浮空；
   - `createMaskedRiverGeometry()` + `createRiverMaskDataTexture()` 仅在 `NAV_FLAG_RIVER` 区块生成稀疏河道三角面（削减 >90% 透明片元过绘），配合 3 遍高斯羽化遮罩、干燥大小龙坑内底及细腻斜向流水波纹，彻底消除旧版矩形水面溢出中路与基地的问题；
   - 沿真实 SDF 崖顶自动栽植手绘松林树冠（自动避开红蓝石质城墙与龙坑视野），并部署 4 座发光 3D 基地能量门、4 座红蓝官方秩序/混沌基地战旗（精准落位官方涂绘石座）及 28 处单批次 `InstancedMesh` 潜行草丛。
3. **30 座像素校准官方建筑 + 16 组重校准野怪 + 10 株全套交互果实 + 嚎哭深渊治疗遗物**（`src/config/riftMap.ts` / `src/gameplay/BattlefieldManager.ts` / `src/gameplay/JungleManager.ts` / `src/gameplay/GameWorld.ts`）：
   - 补齐此前缺失的全部 **6 座 T3 基地高地防御塔**，全图达到 **30 座官方建筑**（22 塔 + 6 水晶 + 2 主枢纽），全部像素级对齐官方涂绘石座，并验证 T1 外塔 5 层镀层（`+80G/层`）；
   - 重新校准 `blue_wolf`、`blue/red_gromp`、`blue/red_krug` 坐标至官方野区石槽中心（16 组野怪 `minCampSdf = 3.34`，非河道野怪距兵线最小距离 `10.64u`，零越界兵线）；
   - `JungleManager` 升级支持全部 **10 株交互野区果实**：2 株蜜糖果实（回复）、4 株爆裂果实（`11.2u` 爆炸击退 + `resolveRiftBlink` 真实翻越大小龙坑与野区高墙）、4 株占卜花朵（向前方 24u 扇形 4 环穿透战争迷雾 8 秒并显形敌方英雄）；
   - 嚎哭深渊（ARAM）新增桥面南北 2 座发光弗雷尔卓德治疗遗物祭坛（踩踏触发 `5.5u` 范围回复 `+18% MaxHP + 65` 与回蓝，40 秒刷新）。
4. **官方 CommunityDragon UX 升级小地图**（`src/ui/MinimapOverlay.ts` / `src/types/game.ts`）：
   - 全面换装官方 `tower_v2.png`、`inhibitor_v2.png`、`nexus_v2.png`，在红蓝泉水显示官方 `shop.png` 商店图标、在野区实时渲染存活果实的 `jungle_plant.png`，并在信号波纹中心渲染官方 `ping_attack/retreat/omw/assist.png` 图标。

### Root-Cause Bug Fixes（两轮自动化 + 人工目视逐帧审图根因闭环）
1. **爆裂果实默认选取导致首测翻墙测试偏航**：`verifyV190MapOverhaul` 原取首个 `blastcone`（`blast_baron` 位于男爵坑西北侧，向西北弹射撞外边界），同时 `9.5u` 距离偏短；现将爆裂果实弹射距离调优为 `11.2u`、`resolveRiftBlink` 前向搜寻扩展至 `6.5u`，并显式校验 `blast_dragon` 翻越龙坑后墙（实测稳定翻越 `11.20u`）。
2. **首轮目视审计发现 4 处视觉瑕疵并当场闭环**：
   - *河道边缘锯齿*：原 `-0.20` 河床凹陷与 `y=-0.025` 水面在 `96×96` 三角边处产生 Z-clip 阶梯；改为全可行走地面 `y=0` + 水面 `y=+0.022`（`polygonOffset`）+ 3 遍高斯羽化遮罩 + 干燥龙坑内底后彻底丝滑。
   - *男爵坑残余抗锯齿紫晕 & 小龙坑后墙白缝*：扩大 `repair_sr_full_rift()` 检测阈值与 UV 范围，第二轮修补 `20,430` 紫晕像素与 `1,335` 白缝像素，实拍 100% 纯净虚空玄武岩。
   - *T3 高地塔偏移石座中心*：通过红蓝基地底图放大十字准星审计，精准修正 `blue_mid_t3`、`red_top_t3`、`red_mid_t3`、`red_bot_t3` 坐标，实拍正中官方圆形石座。
   - *混沌战旗白蓝贴图与比例偏大*：在 `WorldModelBank.createBaseBannerVisual` 接入阵营材质着色（蓝方德玛西亚蔚蓝 / 红方诺克萨斯绯红）与 `0.72×` 比例并落位官方涂绘战旗石座。
3. **无头验证 200 帧同步渲染队列阻塞**：`verifyV190MapOverhaul()` 的 10 秒 5v5 推演改用纯逻辑步进 200 帧 + 末尾单次渲染，消除 200 帧同步 WebGL 指令洪峰，同时 `verifyPeekUv()` 补齐防御塔即时可见性刷新。

### Verification & Test Screenshots（全量 1:1 指标 + 8 幕实机双端验收 0 报错）
- `npm run build`（`tsc --noEmit && vite build`）0 报错，`CLEAN_SUBPATH_URLS` 通过。
- 自动化 CDP 验收脚本 `verify_v190_1to1_map.mjs` 全部通过（**0 HTTP 404、0 控制台报错**）：
  - `structureCount=30 (turretCount=22, t3Count=6, inhibitorCount=6, nexusCount=2)`；`campCount=16 (minCampSdf=3.34, minNonRiverCampLaneDist=10.64)`；`brushCount=28`、`plantCount=10`、`baseGateCount=4`；
  - `wallBlocked=true`、`flashWallHopOk=true (15.61u, landSdf=4.16)`、`blueGateAllowsAlly=true`、`blueGateBlocksEnemy=true`、`blastConeHopOk=true (11.2u)`、`scryerRevealAdded=4`、`t1PlatingPopped=true`；
  - `sim10sAliveHeroes=10`、`sim10sMinHeroSdf=1.19`、`sim10sActiveMinions=24`、`sim10sHeroesMoved=9`；
  - ARAM 治疗遗物实测：`{"healed":true,"hpDelta":166,"cooldownAfter":40}`。

| 蓝方高地全景：蓝方能量门 + 秩序战旗 + 正中石座的 T3 高地塔 + 中路水晶 + 升级小地图 | 中路与精确河道遮罩流水：3 遍高斯羽化零锯齿岸线 + 3D 雕刻河崖 + 河道草丛与迅捷蟹 |
| :---: | :---: |
| ![蓝方高地能量门与T3高地塔](./docs/releases/v1.9.0/01_blue_base_gates_t3_banners.jpg) | ![中路河道3D地形与羽化水体](./docs/releases/v1.9.0/02_mid_river_3d_terrain_brushes.jpg) |

| 小龙坑 1:1 实景：干燥苔石坑底 + 炼狱亚龙 + 河口流水 + 迅捷蟹与蜜糖果实（白缝已 100% 清除） | 男爵坑 1:1 实景：纯净虚空玄武岩坑壁（紫晕 100% 清除）+ 纳什男爵 + 坑后爆裂果实 |
| :---: | :---: |
| ![小龙坑与河口生态](./docs/releases/v1.9.0/03_dragon_pit_blastcone_wallhop.jpg) | ![修复后纯净男爵坑与爆裂果实](./docs/releases/v1.9.0/04_baron_pit_healed_void_canyon.jpg) |

| 蓝方野区 1:1 实景：3D 雕刻野区岩壁走廊 + 蓝 Buff 与魔沼蛙精准落位石槽 | 红方高地镜像全景：绯红能量门 + 混沌战旗 + 正中石座的红方 T3 高地塔与水晶 |
| :---: | :---: |
| ![蓝方野区1比1走廊与野怪](./docs/releases/v1.9.0/05_jungle_blue_gromp_wolf_1to1.jpg) | ![红方高地能量门与T3高地塔](./docs/releases/v1.9.0/06_red_base_fortress_gates.jpg) |

| 嚎哭深渊（ARAM）升级实景：极地桥面发光治疗遗物祭坛 + 守护塔 + 魄罗 + 官方大乱斗小地图 | 手机横屏（852×393 灵动岛适配）：1:1 峡谷实机流畅游玩 + 升级小地图与官方信号图标 |
| :---: | :---: |
| ![嚎哭深渊治疗遗物与魄罗](./docs/releases/v1.9.0/07_aram_health_relics_bridge.jpg) | ![手机横屏852实机1比1峡谷](./docs/releases/v1.9.0/08_mobile_852_1to1_rift_play.jpg) |

---

## [v1.8.2] - 2026-11-27
**主题：大厅官方「魔女 2021」动态背景视频系统 — 直采 CommunityDragon 7 部官方动态循环转码 H.264 跨端自托管、零遮挡电影级构图、多主题即时切换与持久化、Service Worker Byte-Range 透传及切页零残留解码释放**

### Architecture & Official 2021 Coven Animated Video Pipeline
- **新增官方 2021 魔女全系动态视频同步与跨端转码管线** `scripts/sync-v182-coven-lobby-videos.mjs`（`package.json` 新增 `npm run sync-v182-coven`）：
  - 直接从 `https://universe.communitydragon.org/events/2021/coven/videos/` 拉取全部 **7 部官方无缝循环动态原画**（`All.webm` / `Ahri.webm` / `Ashe.webm` / `Malphite.webm` / `Evelynn.webm` / `Cassiopeia.webm` / `Warwick.webm`）；
  - 统一转码为全端兼容（iOS Safari / 微信内置浏览器 / Android / 桌面端）的 **H.264 Main Profile (`yuv420p`, `1280×720`, `25fps`, `-crf 23`, `-an` 剥离 `-91dB` 静音音轨, `-movflags +faststart`)** `.mp4`，并同步抽取每部视频的首帧高清 `.jpg` 垫底海报至 `public/assets/video/coven/`（7 部视频合计仅 **`5.03 MB`** + 7 张海报 **`349.8 KB`**）；
  - 重建 `public/assets/local-manifest.json`（自托管官方资产由 964 项增至 **978 项**，version `1.8.2`）；升级 `public/sw.js` 缓存至 `rift-moba-assets-v8`。

### Core Implementation & Root-Cause Bug Prevention
1. **大厅动态视频主舞台 + 多主题切换器 + 无遮挡构图**（`src/ui/HeroSelectUI.ts` / `src/styles/main.css` / `src/config/playerProfile.ts` / `src/main.ts`）：
   - `PlayerSettings` 新增持久化字段 `lobbyBgTheme: LobbyBgThemeId`（默认 `'coven_all'` 魔女全员动态主视觉），支持在 7 部官方魔女 2021 动态视频（`魔女降临·全员` / `魔女·阿狸` / `魔女·艾希` / `古神·墨菲特` / `魔女·伊芙琳` / `魔女·卡西奥佩娅` / `古神·沃里克`）与 `召唤师峡谷·经典` 之间一键切换并落盘 `localStorage`；
   - 双层零黑屏渲染：底层立即绘制同构图 JPG 海报，顶层 `<video id="wr-home-bg-video" autoplay loop muted playsinline webkit-playsinline preload="auto">` 在 `loadeddata/playing` 后通过 `.is-playing` 420ms 平滑淡入，首触兜底重试 `play()`；
   - 动态视频模式下（`.wr-home-root.has-live-video`），将原先居中会遮挡阿狸/伊芙琳面部的圆形纹章与标题优雅收敛至左下角 `.wr-home-centerpiece.live-corner`，并精细调校 `.wr-home-vignette` 使中心画面 100% 通透生动；
   - 顶部右侧新增极细金线平切风格主题切换按钮 `#btn-toggle-bg-picker` 与毛玻璃弹窗 `#wr-bg-picker-popover`（桌面端 2×4 网格，手机横屏自动切换为 4×2 宽屏无滚动完整 `16:9` 缩略图阵列）。
2. **源素材瑕疵与跨端播放隐患前置根治**：
   - *源片顶缘三角装饰缺口*：单人角色 `.webm` 原片顶部中心残留约 22px 活动官网页眉紫色三角缺口；转码脚本对 6 部单人片统一执行 `crop=iw:ih-24:0:24` 精准裁切后再缩放 `1280×720`，彻底消除边缘穿帮。
   - *iOS Safari `<video>` 无法播放 VP9 `.webm` 与 Service Worker 拦截 `Range` 请求*：全量转码 `H.264 Main Profile yuv420p +faststart`，并在 `public/sw.js` 入口添加 `if (req.headers.has('range')) return;` 透传 HTTP `206 Partial Content` 字节范围流式请求。
   - *局内 3D 渲染零解码占用*：`HeroSelectUI` 新增 `releaseLobbyVideo()`，在离开 `'home'` 进入组队/选人/对局或 `hide()` 时立刻 `pause()` + 清空 `src` + `load()` 彻底释放硬件视频解码器，并监听 `visibilitychange` 切后台自动暂停。
   - *手机横屏弹窗缩略图纵向压扁*：初轮 `852×393` 目视审计发现 2 列 4 行在 `393px` 高度下挤压缩略图纵横比；为 `.wr-bg-opt-thumb` 添加 `flex-shrink: 0`、`.wr-bg-picker-grid` 添加 `align-content: start`，并在 `@media (max-width: 900px), (max-height: 450px)` 切换为 4 列 × 2 行宽屏布局，实测 8 张完整 `16:9` 缩略图一屏无滚动完整呈现。

### Verification & Test Screenshots（7 部动态视频全检 + 双端 CDP 实机验收 0 报错）
- `npm run build`（`tsc --noEmit && vite build`）0 报错，`CLEAN_SUBPATH_URLS` 通过。
- 自动化脚本 `verify_v182_coven_lobby_video.mjs` 全量验证：**0 报错、0 HTTP 404、0 破图、0 越界裁切、0 重叠**：
  - 全部 7 部动态视频均实测达到 `readyState >= 2`、`videoWidth=1280`、`videoHeight=720`、`paused=false`、`isPlayingClass=true`，且 650ms 内帧时间真实推进 `advanceSec = 0.59~1.07s`；
  - 切换 `coven_ahri` 后写入 `localStorage` 并在 `Page.reload()` 刷新后自动恢复播放；
  - 进入组队房间后 `getLobbyVideoState()` 实测 `hasVideoEl=false, paused=true`（零后台解码残留），返回大厅自动恢复循环。

| 桌面端（1280×720）：默认「魔女降临 · 全员」官方动态背景（零面部遮挡） | 桌面端：极细金线毛玻璃主题切换弹窗（7 动态 + 1 经典） |
| :---: | :---: |
| ![魔女全员动态背景](./docs/releases/v1.8.2/01_coven_all_1280.jpg) | ![动态背景主题切换](./docs/releases/v1.8.2/02_theme_picker_1280.jpg) |

| 桌面端：一键切换「魔女 · 阿狸」官方动态循环（已裁切顶缘瑕疵） | 桌面端：一键切换「古神 · 墨菲特」官方月蚀动态循环 |
| :---: | :---: |
| ![魔女阿狸动态背景](./docs/releases/v1.8.2/03_coven_ahri_1280.jpg) | ![古神墨菲特动态背景](./docs/releases/v1.8.2/04_coven_malphite_1280.jpg) |

| 手机横屏（667×375）：魔女全员全屏流畅播放，构图清晰零裁切 | 手机横屏（852×393）：魔女艾希动态背景 + 4×2 宽屏完整 16:9 切换面板 |
| :---: | :---: |
| ![手机横屏魔女全员](./docs/releases/v1.8.2/05_coven_all_mobile_667.jpg) | ![手机横屏4x2切换面板](./docs/releases/v1.8.2/06_coven_ashe_picker_852.jpg) |

---

## [v1.8.1] - 2026-11-27
**主题：全系统深度体检与 16 项根因 BUG 修复 — 音频与语音架构级重构（WebAudio 3 总线动态限幅 + iOS 防静音 + 151 份音频 EBU R128 响度母带 + 补齐 25 英雄中文击杀语音与大招招牌音效 + 空间距离衰减）、战斗结算防双杀/失败技能事务回滚/剑姬格挡与沉默回城修复、红方视角与联机客机同步补全、连续对局水晶爆炸共享 GPU 纹理保护**

### Architecture & Audio Pipeline Overhaul
- **新增全量音频补齐与 EBU R128 母带管线** `scripts/sync-v181-audio-mastering.mjs`（`package.json` 新增 `npm run sync-v181-audio`）：
  - 从 CommunityDragon 官方国服语音/音效源直采并转码补齐 **25 位新增英雄 100% 缺失的官方中文阵亡/击杀语音**（`public/assets/audio/vo/<heroId>_ban.mp3`，使选人语音 `35/35`、击杀语音 `35/35` 双全覆盖）与 **25 位新增英雄大招招牌音效**（`public/assets/audio/sfx/hero_<heroId>.mp3`，达成 `35/35` 全覆盖）；
  - 替换全部 **3 组 MD5 完全一致的重复占位音效**（`lockin_click.mp3` 改为官方 `sfx-cs-lockin-button-click.ogg`，`role_assign.mp3` 改为官方 `sfx-cs-draft-posassign-player.ogg`，`summoner_smite.mp3` 改为官方沃利贝尔雷霆落雷 `106.ogg`）；
  - 对全库 **151 份音频文件**（5 BGM + 76 SFX + 70 VO）统一执行 `silenceremove` 裁切开头静音 + 单声道/44.1kHz 标准化 + 目标分段 EBU R128 响度均衡（VO `-16 LUFS`、SFX `-17 LUFS`、BGM `-22 LUFS`）+ `alimiter=limit=0.80:level=disabled` 真峰值硬限幅保护，并裁切超长冗余尾音（`turret_lock.mp3` `11.65s → 1.36s`、`skill_shield.mp3` `7.68s → 2.06s`、`summoner_ignite.mp3` `6.61s → 2.87s`）；
  - 重建 `public/assets/local-manifest.json`（自托管官方资产由 914 项增至 **964 项**，version `1.8.1`）；升级 `public/sw.js` 静态缓存至 `rift-moba-assets-v7`。
- **重写 `src/assets/AudioManager.ts` 为三总线动态限幅音频引擎**：
  - 构建 `sfxGain / voGain / bgmGain → masterGain → DynamicsCompressorNode(-8dB, 6:1) → destination` 拓扑，提供全局 `pointerdown/touchstart/keydown` capture 解锁、iOS 非标 `'interrupted'` 状态恢复与 `visibilitychange` 切后台自动暂停/返回恢复；
  - 将全部英雄中文语音由 `new Audio()` 迁移至 WebAudio `decodeAudioData` + `AudioBufferSourceNode`（配 24 条 LRU 缓冲与 `voSeq` 世代令牌防止快速切换英雄串音竞态），彻底解决 iOS Safari 在 `requestAnimationFrame` 战斗击杀回调中拦截语音播放及 `HTMLAudioElement.volume` 只读失效问题；
  - 接入每音效键独立节流冷却表（`SFX_COOLDOWN_MS`）、最大 12 路 SFX 并发上限、`onended` 节点主动 `disconnect()` 释放、全量 13 个缺失 `SfxName` 的合成兜底分支，以及 `onMuteChange` 订阅与 `getDiagnostics()` 自动化遥测接口。

### Root-Cause Bug Fixes（16 项深度审计逐项根因、修复方式与技术依据）
| 编号 | 模块 | 问题现象与根因（Root Cause） | 修复方案与修改文件 | 技术/声学/代码依据（Basis） |
| :--- | :--- | :--- | :--- | :--- |
| **BUG-A1** | 音频引擎 / iOS | VO 走 `new Audio()` 被 iOS `rAF` 自动播放策略拦截且 `HTMLAudioElement.volume` 只读恒为 `1.0`；未处理 iOS `'interrupted'` 状态与切后台暂停；`setBgmVolume(0→>0)` 未调用 `play()` 导致 BGM 永久静音 | `src/assets/AudioManager.ts`：三总线 `GainNode` + `DynamicsCompressorNode`、VO 全面迁移 WebAudio 解码播放、监听 `'interrupted'` 与 `visibilitychange`、`setBgmVolume` 恢复时主动触发 `play()` | W3C Web Audio API & Apple WebKit 规范：iOS 上 `HTMLMediaElement.volume` 为只读 `1.0`，且切后台/来电后 `AudioContext.state` 会进入 `'interrupted'` |
| **BUG-A2** | 语音与音效资产 | 25 位新增英雄 100% 缺失中文击杀语音（`vo/<id>_ban.mp3` 仅 10/35）与大招招牌音效（`sfx/hero_<id>.mp3` 仅 10/35），仅旧 10 英雄有完整音效体验 | `scripts/sync-v181-audio-mastering.mjs`：直采 CommunityDragon `zh_CN/champion-ban-vo` 与 `champion-sfx-audios` 补齐 50 份官方音频并写入清单 | CommunityDragon 官方客户端解包库在线实测 25/25 均返回 `HTTP 200`，与既有 10 英雄路径规范完全一致 |
| **BUG-A3** | 声学响度与削波 | `ffmpeg volumedetect/silencedetect` 实测全库 **63 项异常**：响度落差高达 **41.7 dB**（`blitzcrank_choose` `-6.8 dB / 0.0 dB 削波` vs `eog_edge_flare` `-48.5 dB`、`ward_place` `-47.8 dB`、`attack_ranged` `-43.0 dB`）；19 份语音 `0.0 dB` 削波爆音；`turret_lock` 长达 `11.65s` 且含 `0.60s` 开头静音；`home_lobby` 含 `1.14s` 开头静音 | `scripts/sync-v181-audio-mastering.mjs`：全量 151 音频裁切开头静音 + 异常尾音截断 + EBU R128 目标响度均衡 + `alimiter=level=disabled` 留足真峰值余量 | EBU R128 / ITU-R BS.1770 广播响度标准与 LAME MP3 有损压缩编码特性（需留 ≥1dB True Peak 余量防编码重构削波） |
| **BUG-A4** | 局内空间混音 | `GameWorld.playSfx` 无视镜头距离，9 个 AI 在上/下/野区交火时全图 100% 音量轰炸玩家耳朵；旧版 `playAudioBuffer` 直连 `ctx.destination` 导致静音键关不掉正在播放的音效，且缺少并发上限与 `onended` 断连 | `src/gameplay/GameWorld.ts` / `CombatContext.ts` / `BattlefieldManager.ts` / `JungleManager.ts` / `RiftAI.ts` / `AudioManager.ts`：引入 34u 镜头距离衰减曲线（全局事件白名单豁免）、三总线静音、单键冷却节流、12 路复音上限与 `disconnect()` | 移动端 MOBA 音频混音实践：仅聚焦镜头视口内交战音频，过滤跨屏噪声并避免 GC/音频线程过载 |
| **BUG-A5** | 兜底合成器 | `synthSfx` 创建 `master = ctx.createGain()` 后忘记赋 `sfxVolume`（始终满音量输出），且缺少 13 个新版 `SfxName` 的分支 | `src/assets/AudioManager.ts`：所有兜底合成节点统一汇入 `this.sfxGain` 并补全全部 `SfxName` 合成映射 | 离线或 CDN 首帧加载前仍保证严格遵守音量滑块与静音开关 |
| **BUG-A6** | 语音竞态与静音同步 | 快速切换英雄缺少世代令牌导致慢请求覆盖新英雄语音；锁定瞬间同时叠播 `lockin_click` + `champ_lock`；大厅 `#wr-home-mute` 与局内 `#btn-mute` 图标不同步且未持久化 | `src/assets/AudioManager.ts` / `src/config/playerProfile.ts` / `src/main.ts` / `src/ui/HUDManager.ts` / `src/ui/HeroSelectUI.ts`：引入 `voSeq` 令牌、合并锁定音效、持久化 `settings.muted` 并订阅 `onMuteChange` 跨界面同步 | 单一数据源（SSOT）状态同步原则 + 异步竞态取消模式（Generation Token） |
| **BUG-A7** | 重复占位音效 | 全库 MD5 审计查出 **3 组字节完全相同的重复文件**：`lockin_click === skill_slash`、`role_assign === skill_wind`、`summoner_smite === turret_shot` | `scripts/sync-v181-audio-mastering.mjs`：替换为 3 份独立官方 Riot 音效文件并母带归一化 | MD5 哈希去重审计结果，修复后 `DUPLICATE_MD5_GROUPS = 0` |
| **BUG-B1** | 战斗伤害结算 | `GameWorld.dealDamage` 中递归附加伤害（电刑、不灭之握、阿木木诅咒、蕾欧娜日光）在外层 `target.hp -= finalDmg` 之前触发且无 `if (!target.alive)` 拦截；若附加伤害直接斩杀目标，外层继续调用 `handleUnitDeath` 导致**一次击杀双倍人头、双倍死亡、双倍金币** | `src/gameplay/GameWorld.ts`：加入有限数值 `NaN` 守卫，在附加伤害触发前后严格检查 `target.alive`，击杀后立即提前返回 | 代码流静态分析 + `verifyV181CombatFixes()` 构造 12HP 目标触发电刑实测验证 `killsDelta === 1 && deathsDelta === 1` |
| **BUG-B2** | 技能施法事务 | `executeHeroSkill` 在调用具体英雄执行器前先扣除蓝量/能量、打断回城、播放施法动画并叠加锐雯符文被动；涉及 **16 位英雄的 18 个指向/锁定技能** 在范围内无有效目标返回 `false` 时，玩家白白扣蓝并被打断回城 | `src/heroes/skillExecutors.ts`：先记录 `prevResource / prevRecalling / prevBuff`，执行器返回 `false` 时完整事务回滚且跳过动画与被动叠加（同时完整保留安妮 Q 斩杀返蓝、阿卡丽 W 回能等内部奖励） | 事务原子性原则 + 扫描全部 5 路执行器中返回 `false` 的 18 个技能路径 + 墨菲特空放 Q 自动化回归断言 |
| **BUG-B3** | 状态免疫与回城 | `HeroEntity.applyKnockback` 未检查 `isParrying()`（菲奥娜 W 心眼刀）和 `isUntargetable()`（不可选中）；`HeroEntity.startRecall` 未阻止沉默/禁锢/魅惑/变形状态下按 B 回城 | `src/gameplay/HeroEntity.ts`：在 `applyKnockback` 增加格挡反击标记与不可选中拦截，在 `startRecall` 补齐 `isSilenced/isRooted/isCharmed/isPolymorphed` 阻断 | MOBA 核心控场规则一致性 + 剑姬格挡击退/沉默禁止回城自动化实测通过 |
| **BUG-B4** | 红方防御塔警戒 | `BattlefieldManager.ts` 硬编码 `attacker.uid === 'hero_blue_0'` 与 `this.team === 'red'` 判断防御塔锁定警报和 `turret_lock` 音效，导致红方玩家或非 0 号槽位玩家失去被塔锁定的红圈和警报音 | `src/gameplay/BattlefieldManager.ts` / `CombatContext.ts` / `GameWorld.ts`：改为基于 `ctx.getLocalPlayerUid()` 与 `ctx.getLocalTeam()` 动态判断敌我防御塔警戒 | 联机对称阵营架构要求：禁止在逻辑层硬编码蓝方 `hero_blue_0` |
| **BUG-C1** | 联机击杀播报同步 | `handleUnitDeath` 硬编码 `team === 'blue' ? '我方' : '敌方'` 导致红方视角播报敌我颠倒，且直调本地 `callbacks.onAnnounce` 跳过网络事件队列，导致联机客机收不到击杀横幅、`kill` 音效与受害英雄阵亡语音 | `src/gameplay/GameWorld.ts` / `src/net/protocol.ts`：统一改用中性阵营词 `蓝方/红方` 并走 `this.announce()` 广播，联机包新增 `sfx` 与 `vo_ban` 全局事件同步至客机 | 权威主机-客机事件同步协议 + 双浏览器红方客机实机验证收到 `【第一滴血!】蓝方 墨菲特 击杀了 墨菲特！`、`kill` 与 `malphite_ban` |
| **BUG-C2** | 客机野区倒计时 | `NetUnitCompact` 协议未携带野怪 `respawn` 倒计时字段，联机客机小地图缺失河蟹/小龙/男爵实时刷新秒数 | `src/net/protocol.ts` / `src/gameplay/GameWorld.ts`：在 `NetUnitCompact` 新增可选 `respawn?: number` 字段，主机打包并由客机实时写入 `m.respawnTimer` | 协议字段完整度审计 + 客机红方实机小地图同步显示 `crab_top:5s / crab_bot:5s / dragon:18s / baron:58s` |
| **BUG-C3** | 无效静态图标路径 | `src/main.ts` 与 `src/ui/HeroSelectUI.ts` 残留 4 处指向不存在路径 `./assets/ui/summoners/flash.png` 与 `ignite.png` 的兜底 URL（真实路径为 `./assets/ui/skills/summoner_*.png`） | `src/main.ts` / `src/ui/HeroSelectUI.ts`：全量修正 4 处路径为真实文件 | 静态正则全仓库扫描审计，修复后真实 UI/音频/特效失效引用归零 |
| **BUG-D1** | 二次对局 GPU 纹理销毁 | `NexusExplosionCinematic.loadNexusTex` 将纹理缓存在模块级 `nexusTexCache` 但未打 `tex.userData = { shared: true }` 标记；首局结束调用 `disposeObject3D` 时会销毁被缓存的共享 GPU 纹理，导致点击“再来一局”打第二局水晶爆炸时出现黑块/贴图失效 | `src/engine/NexusExplosionCinematic.ts`：为缓存纹理显式标记 `tex.userData = { shared: true }` | Three.js 资源生命周期与 `disposeObject3D` 的 `shared` 白名单机制 + 连续第 2 局水晶爆炸实机截帧验证 |
| **BUG-D2** | 计时器与音频节点泄漏 | `HeroSelectUI` 中 `draft_your_turn` 的 `setTimeout` 未追踪清理（退出选人界面后仍延迟发声），且 `AudioManager` 播放完的 `AudioBufferSourceNode`/`GainNode` 未断连 | `src/ui/HeroSelectUI.ts` / `src/assets/AudioManager.ts`：引入 `draftTurnTimeout` 在 `hide()/clearDraftTimers()` 统一取消，并在节点 `onended` 主动 `disconnect()` | 页面状态机清理完备性 + WebAudio 长时间对局内存防泄漏实践 |

### Verification & Test Screenshots（声学矩阵 + 双端 CDP 全量回归 0 报错）
- **声学母带复测（151 份音频全扫）**：`TOTAL=151 (bgm=5, sfx=76, vo=70)`、`DUPLICATE_MD5_GROUPS=0`、`CLIPPING(>-0.4dB)=0`、`LONG_SFX(>4.5s)=0`、`LEAD_SILENCE(>0.30s)=0`；VO 全库均值收窄至 `-23.0 .. -15.9 dB`（仅 `7.1 dB` 波动，峰值 `-7.4 .. -1.1 dB`），`turret_lock` `1.36s`、`home_lobby` 开头静音 `0.0s`。
- **生产构建**：`npm run build`（`tsc --noEmit && vite build`）0 报错，`CLEAN_SUBPATH_URLS` 通过。
- **自动化全量回归脚本 `verify_v181_full_bug_audit.mjs`（0 报错、0 HTTP 404、0 破图、0 灵动岛越界）**：
  - **Part A 音频运行时**：`hasLimiterGraph=true`、`ctxState="running"`、BGM `0→0.45` 正常恢复（`bgmPaused: true→false`）、快速连切 3 英雄仅播最后一个 `malphite_choose`、新补齐的 `ahri_ban`/`nasus_ban`/`hero_ahri`/`hero_jarvan_iv`/`summoner_smite` 均成功解码进 WebAudio 缓存、10 连发普攻音效精准节流拦截 9 次、大厅静音写入持久化并同步至局内 HUD 图标；
  - **Part B 战斗与空间音效断言**：`doubleKillPrevented=true (killsDelta=1, deathsDelta=1)`、`manaRollbackOk=true`、`recallKeptOnFailedCast=true`、`parryBlockedKnockback=true`、`silenceBlockedRecall=true`、`spatialFilteredDelta=1`；
  - **Part C 连续第 2 局水晶爆炸**：第 1 局爆破 → 点击 `#btn-end-again` 重开第 2 局 → 第 2 局再次爆破水晶，冲击波与光柱贴图渲染完好无 WebGL 报错；
  - **Part D 联机主机（蓝方 `1280×720`）+ 客机（红方 `852×393` 灵动岛横屏）**：客机准确同步 `crab_top:5s / crab_bot:5s / dragon:18s / baron:58s` 四项野区倒计时、正确接收 `【第一滴血!】蓝方 墨菲特 击杀了 墨菲特！` 横幅与 `kill` 音效 + `malphite_ban` 语音，且灵动岛双侧留白 `islandViolations=[]`。

| 大厅静音开关持久化（右上静音图标与状态落盘） | 进入对局后 HUD 静音按钮自动同步大厅状态 |
| :---: | :---: |
| ![大厅静音同步](./docs/releases/v1.8.1/01_lobby_mute_sync.jpg) | ![局内HUD静音同步](./docs/releases/v1.8.1/02_hud_mute_synced.jpg) |

| 战斗 6 项回归验证通过后实机团战（精准 1:0、无双杀、技能与伤害正常） | 连续第 2 局「再来一局」水晶爆炸（共享纹理零黑块、红金光柱完整） |
| :---: | :---: |
| ![战斗修复实测](./docs/releases/v1.8.1/03_combat_fixes_verified.jpg) | ![第2局水晶爆炸](./docs/releases/v1.8.1/04_match2_nexus_explosion_ok.jpg) |

| 好友联机主机（蓝方 1280×720，1ms 延迟，实时全图野区倒计时） | 好友联机客机（红方 852×393 灵动岛横屏，180° 镜像小地图同步野区倒计时 & 击杀播报） |
| :---: | :---: |
| ![联机主机蓝方](./docs/releases/v1.8.1/05_mp_host_blue_1280.jpg) | ![联机客机红方灵动岛](./docs/releases/v1.8.1/06_mp_guest_red_852_island.jpg) |

---

## [v1.8.0] - 2026-11-27
**主题：局内 1:1 官方化总攻 — 手机横屏灵动岛双侧留白 & 底部中央回城条、左下摇杆区 100% 净空、123 项 Riot 官方技能指示器/35 英雄特效全量补齐、峡谷外围群山松林与大小龙坑雕塑、野怪零侵入兵线电子围栏 & 河蟹/大小龙实时刷新与小地图倒计时**

### Architecture & Official Riot In-Game Asset Pipeline
- **新增官方技能指示器、小地图野区图标与 25 新英雄技能贴图同步脚本** `scripts/sync-v180-vfx-indicators.mjs`（`package.json` 新增 `npm run sync-v180-vfx`）：
  - 直接从 CommunityDragon 官方客户端解包仓库同步 **123 项官方第一方局内美术资产**（123/123 成功，0 失败，体积仅 907.8 KB）：
    - **19 项官方通用指示器与地表法阵**（`public/assets/vfx/indicators/*.webp`）：`range_circle.webp`（`directionalcircle.png`）、`line_body.webp`（`locallinemissilebase.png`）、`line_tip.webp`（`locallinemissiletarget.png`）、`cone_overlay.webp`（`sru_plant_dandelion_cone.png`）、`aoe_ring.webp`（`base_aoe_ring.png`）、`aoe_reticle.webp`（`base_cas_aoering_01.png`）、`target_lock.webp`（`circularchampionindicator.png`）、`turret_caution.webp`（`towercautionring_minimal_fountain_white.png`）、`recall_ring.webp`、`recall_glow.webp`、`recall_beam.webp`、`fountain_rune.webp`（`global_ss_teleport_ring.png`）、`buff_blue_ground.webp`、`buff_red_ground.webp`、`dragon_pit_sigil.webp`、`dragon_spawn_ring.webp`、`baron_pit_sigil.webp`、`baron_spawn_wave.webp`、`scuttle_shrine_sigil.webp`。
    - **4 项官方小地图野区/计时图标**（`public/assets/ui/minimap/*.png`）：`scuttle.png`、`small_camp.png`、`timer_grey.png`、`timer_yellow.png`。
    - **100 项 25 新英雄专属技能贴图**（`public/assets/vfx/<heroId>/*.webp`，每英雄 4 张标志性官方贴图，叠加原有 10 英雄达成 **35/35 全英雄池 100% 官方技能贴图覆盖**）。
  - 重建 `public/assets/local-manifest.json`（自托管官方资产总数由 791 项增至 **914 项**，version `1.8.0`）；升级 `public/sw.js` 缓存至 `rift-moba-assets-v6`。

### Core Feature Upgrades & 1:1 Visual Polish
1. **手机横屏灵动岛安全留白 + 底部中央独立回城条 + 左下摇杆区 100% 净空**（`src/ui/HUDManager.ts` / `src/styles/main.css` / `src/input/TouchInputManager.ts`）：
   - 在 `#hud-layer` 的两个手机横屏断点（`740..960px × <=500px` 覆盖 iPhone 14/15/16 Pro/Max 灵动岛与打孔屏，`<=739px × <=480px` 覆盖 iPhone SE）显式注入双侧安全留白变量 `--island-safe-x`（`clamp(44px, 5.5vw, 54px)` / `34px`）与 `max(env(safe-area-inset-*), var(--island-safe-x))`，确保即使浏览器返回 `env(safe-area-inset-*)=0px` 时，左右双侧（无论哪侧旋转握持）所有交互 HUD 与固定摇杆锚点（`TouchInputManager.getFixedAnchor()`）均严格避开灵动岛与圆角遮挡。
   - 将 `#recall-progress-wrap` 从 `.hud-bottom-status` 解耦为独立底部中央引导条（配备官方 `./assets/ui/skills/recall.png` 图标与实时 `回城中 X.Xs` 倒计时），并将 `.hud-bottom-status` 同步居中收敛在底部正中；将手机端 `.hud-topleft-cluster` 重构为 Wild Rift 原版 2 列网格（小地图居左，商店金币 + 一键推荐出装并排居右），总高度压至 `82~92px`，使整个左下角虚拟摇杆象限（`y: 100..393`）**100% 彻底留白无任何 HUD 遮挡**。
2. **全量消除局内占位几何体：官方 3D 指示器 + 35 英雄官方技能贴图 + 联机客机官模小兵**（`src/input/CastIndicator3D.ts` / `src/assets/VfxTextureBank.ts` / `src/engine/VFXManager.ts` / `src/gameplay/HeroEntity.ts` / `src/gameplay/BattlefieldManager.ts` / `src/assets/WorldModelBank.ts` / `src/gameplay/GameWorld.ts` / `src/heroes/executors/*.ts`）：
   - 完全重写 `CastIndicator3D.ts`，移除所有程序化 Canvas2D 绘图，全面接入官方 Riot `range_circle.webp`、`line_body.webp` + `line_tip.webp`、`aoe_ring.webp` + `aoe_reticle.webp`、`cone_overlay.webp` + 双向辉光扇翼导轨。
   - 替换全部旧版 `RingGeometry` 平面占位圈：锁敌脚环（`VFXManager.ts` -> `target_lock.webp`）、3 层立体官方回城法阵与旋转光柱（`HeroEntity.ts` -> `recall_ring` + `recall_glow` + `recall_beam`）、防御塔警戒圈（`BattlefieldManager.ts` -> `turret_caution.webp`）、水晶/泉水/蜜糖果实/饰品眼/路径指引与持久法阵地面贴花（`WorldModelBank.ts` / `GameWorld.ts`）。
   - 为全部 25 位新增英雄的 5 个分路执行器（`topExecutors.ts` / `midExecutors.ts` / `jungleExecutors.ts` / `adcExecutors.ts` / `supportExecutors.ts`）接入专属官方 Riot 贴图与地面法阵（如内瑟斯 E 恕瑞玛法阵、嘉文四世 E 德玛西亚军旗 + R 裂地岩柱与龟裂贴花、阿卡丽 W 霞阵、菲奥娜 R 回血阵、索拉卡 E 沉默法阵等）；并将联机 Guest 端远程同步小兵由旧版 `ConeGeometry`/`SphereGeometry`/`BoxGeometry` 占位几何体升级为 `worldModelBank.createMinionVisual()` 官方 3D GLB 模型。
3. **1:1 官方峡谷外围地貌、大小龙坑与 Buff 巢穴美术补全**（`src/assets/BattlefieldMapBuilder.ts`）：
   - 将地图外围纯色 `#132016` 垫底替换为 `320×320` 无缝平铺官方岩石纹理 `sr_cliff_stone.webp`；
   - 在单次 `InstancedMesh` 中构建 **无缝连续 3D 外围群山峡谷围墙**（每 0.055 UV 密集交叠，全覆盖北/南/西/东四边与四角及双泉水后景），顶部覆盖官方手绘松林树冠 `sr_foliage_canopy.webp`，彻底消除地图边缘纯色绿底与接缝；
   - 为大龙坑与小龙坑分别构建 **开口精准朝向河道的 U 形岩石护墙**，并在男爵坑（`baron_spawn_wave.webp` + 紫色符文环）、小龙坑（`dragon_pit_sigil.webp`）及全部 4 处蓝/红 Buff 巢穴地表镌刻官方旋转符文法阵。
4. **野区严格落位、防入线电子围栏 & 河蟹/大小龙实时刷新与小地图倒计时**（`src/config/riftMap.ts` / `src/gameplay/JungleManager.ts` / `src/ui/MinimapOverlay.ts` / `src/types/game.ts`）：
   - 按官方峡谷底图重新标定全部 16 组野怪巢穴坐标（`RIFT_JUNGLE_CAMPS`），实测所有 12 组常规/Buff 营地距三条兵线中心均 **`>= 12.39u`** 且避开全部野区山体碰撞体；
   - 导出 `getMinDistanceToMinionLanes` 与 `isPointOnMinionLane`，在 `JungleManager.ts` 追击与游走循环中强制叠加 **严格拉脱半径（5.6u/5.0u/0.5u）+ 山体防穿模 + 兵线硬排斥电子围栏**，即使玩家站在兵线内挑衅，野怪也绝不踏入上/中/下三路兵线；
   - 适配手游快节奏刷新时间轴（红蓝 Buff `3s`、小野 `5s`、上下河道迅捷蟹 `12s`、元素亚龙 `25s`、纳什男爵 `65s`），新增未刷新前的 **3D 坑内脉冲倒计时法阵投影**、刷新全图横幅播报 + 出生冲击波特效，以及小地图实时 `M:SS` 倒计时标签与官方迅捷蟹/史诗野怪图标。

### Root-Cause Bug Fixes（实测与多轮目视审计定位）
1. **河道迅捷蟹巡逻方向垂直冲出河道（指向中路/野区）**：
   - *根因*：召唤师峡谷河道沿 NW→SE 对角线 `(+x, +z)` 延伸（与中路 SW→NE `(+x, -z)` 垂直），旧版 `JungleManager.ts` 将河蟹巡逻向量误写为 `(+patrolOffset, -patrolOffset)`，导致河蟹横向走出河道。
   - *修复*：修正巡逻位移为沿河道主轴 `(+0.707, +0.707)` 往复游动，自动化实测 `crab_top` 从 `(-18.84, -18.84)` 顺河游至 `(-20.96, -20.96)`（距中路兵线 `29.48u`）。
2. **手机横屏灵动岛媒体查询选择器错写为 `#hud-root`（实际 DOM 为 `#hud-layer`）& 左上快捷出装垂落侵入摇杆区**：
   - *根因*：`index.html` 中局内 HUD 挂载节点为 `#hud-layer`，旧规则未命中；且 `.hud-topleft-cluster` 垂直堆叠导致高度达 `196px`，底部越过 `y=185` 侵入左摇杆区。
   - *修复*：全量修正 `src/styles/main.css` 与 `src/input/TouchInputManager.ts` 为 `#hud-layer`，并将手机端 `.hud-topleft-cluster` 改为小地图与商店/推荐出装左右并排网格，总高压缩至 `82~92px`。
3. **扇形技能指示器（`CastIndicator3D.ts`）两侧光翼角度符号反转导致“倒 V 汇聚”**：
   - *根因*：`PlaneGeometry` 经 `Euler(-PI/2, 0, rz, 'XYZ')` 变换时先执行 Z 旋转再执行 X 翻转，`coneEdgeLeft/Right` 传入 `-half/+half` 导致远端汇聚至目标而非从施法者脚下张开。
   - *修复*：翻转左右光翼 `rotation.z` 为 `+half / -half` 并按 `sru_plant_dandelion_cone.png` UV 顶点位置校准 `coneMesh` 纵向偏移，使扇形从施法者精准张开覆盖完整射程。
4. **外围峡谷围墙疏漏缝隙 & `baron_pit_sigil.webp` 中心暗色矩形**：
   - *修复*：将外围群山山体间距由 `0.12 UV` 加密至 `0.055 UV` 实现四边 100% 连续无隙交叠，并改用纯圆形无瑕疵的 `baron_spawn_wave.webp` 叠加紫色符文环呈现男爵坑虚空法阵。

### Verification & Test Screenshots（12 幕跨分辨率 CDP 实机验收 + 数学断言全通过）
- `npm run build`（`tsc --noEmit && vite build`）0 报错，`CLEAN_SUBPATH_URLS` 通过。
- 自动化脚本 `verify_v180_ingame_official_polish.mjs` 全量验收：**0 HTTP 404、0 Console/Runtime 报错、0 破图、0 HUD 重叠、0 灵动岛越界、0 左下摇杆区侵入**：
  - `852×393`（iPhone 15/16 Pro 灵动岛）：`leftViolations=[]`, `rightViolations=[]`, `joystickZoneViolations=[]`, `overlaps=[]`, `#recall-progress-wrap` 居中 `cx=426`（`回城中 1.9s`），`.hud-topleft-cluster` 底边仅 `b=100px`；
  - `667×375`（iPhone SE 横屏）：`leftViolations=[]`, `rightViolations=[]`, `joystickZoneViolations=[]`, `overlaps=[]`, `#recall-progress-wrap` 居中 `cx=334`（`回城中 1.5s`）；
  - 全部 4 组临线野怪强拉脱测试（`simulateCampAggro`）：`blue_raptor=14.76u`、`blue_krug=12.39u`、`blue_gromp=14.46u`、`red_krug=12.88u`（全部 `finalDistToHome=0`，零入线）；
  - 目标刷新实测：`t=6.8s` 12 组野怪全刷、`t=14.8s` 双河蟹刷新并沿 NW→SE 河道游动、`t=27.8s` 炼狱亚龙于龙坑苏醒、`t=68.8s` 纳什男爵于男爵坑苏醒。

#### 1) 手机横屏 HUD 对比（旧版左下堆叠 vs v1.8.0 灵动岛双侧留白 + 底部居中回城 + 左下摇杆 100% 净空）
| 优化前：旧版手机横屏（左下拥挤 + 无灵动岛留白） | 优化后：v1.8.0 iPhone 15/16 Pro（`852×393` 灵动岛双侧留白 + 底部居中回城条） |
| :---: | :---: |
| ![Before Mobile HUD](./docs/releases/v1.8.0/before_01_mobile_hud_legacy.jpg) | ![After Island 852](./docs/releases/v1.8.0/01_mobile_island_852_hud.jpg) |

| 优化后：v1.8.0 iPhone SE 横屏（`667×375` 左下摇杆全空白 + 底部居中回城） | 3D 官方回城法阵光柱 + 内瑟斯 E 恕瑞玛官方地面法阵 |
| :---: | :---: |
| ![Mobile SE 667](./docs/releases/v1.8.0/02_mobile_se_667_hud_recall.jpg) | ![Nasus E & Recall](./docs/releases/v1.8.0/07_vfx_nasus_e_recall.jpg) |

#### 2) 1:1 官方 Riot 技能指示器 & 35 英雄专属官方技能特效
| 官方直线技能指示器（阿狸 Q 箭矢 + 方向射程环） | 官方范围落点指示器（墨菲特 R 落点光圈 + 刻度准星） |
| :---: | :---: |
| ![Line Indicator](./docs/releases/v1.8.0/03_indicator_line_ahri.jpg) | ![AoE Indicator](./docs/releases/v1.8.0/04_indicator_aoe_malphite.jpg) |

| 官方扇形技能指示器（厄运小姐 R 扇形光幕 + 辉光边轨） | 新英雄官方技能特效（嘉文四世 E 军旗 + R 裂地岩柱与龟裂法阵） |
| :---: | :---: |
| ![Cone Indicator](./docs/releases/v1.8.0/05_indicator_cone_mf.jpg) | ![Jarvan IV VFX](./docs/releases/v1.8.0/06_vfx_jarvan_r_e.jpg) |

#### 3) 峡谷边缘连续群山松林、野区法阵、河道迅捷蟹 & 大小龙实时刷新
| 上路外弯边缘（连续 3D 苔岩群山 + 茂密松林，告别纯绿空地） | 蓝 Buff 巢穴（严格位于野区 + 官方旋转蓝符文法阵） |
| :---: | :---: |
| ![Top Edge Canyon](./docs/releases/v1.8.0/08_map_edge_top_canyon.jpg) | ![Blue Buff Sigil](./docs/releases/v1.8.0/09_jungle_blue_buff_sigil.jpg) |

| 河道迅捷蟹实时刷新（沿河道巡逻 + 全图播报 + 小地图双蟹标） | 元素亚龙在雕塑 U 形小龙坑苏醒（金焰法阵 + 小地图亮标） |
| :---: | :---: |
| ![Scuttle Crab Live](./docs/releases/v1.8.0/10_river_scuttle_live.jpg) | ![Dragon Pit Live](./docs/releases/v1.8.0/11_dragon_pit_live.jpg) |

| 纳什男爵在紫晶男爵坑苏醒（虚空传送法阵 + 全图播报 + 大龙图标） | — |
| :---: | :---: |
| ![Baron Pit Live](./docs/releases/v1.8.0/12_baron_pit_live.jpg) | 全量 12 幕自动化验收通过 · 0 报错 · 0 破图 · 0 侵入兵线 |

---

## [v1.7.0] - 2026-11-27
**主题：全客户端 6 大核心页面 1:1 Wild Rift 官方架构重构（去 AI 厚重圆角卡片化、13 项官方客户端美术素材同步、对阵加载页 3px 立绘底部超细加载条、桌面与 iPhone SE 横屏零瑕疵对齐）**

### Architecture & Official Client Asset Pipeline
- **新增 Wild Rift 官方客户端美术同步管线** `scripts/sync-wildrift-ui-assets.mjs`（`package.json` 新增 `npm run sync-wildrift-ui`）：
  - 直接从 CommunityDragon 官方客户端解包仓库同步 **13 项第一方客户端 UI 原版素材** 至 `public/assets/ui/client/`：
    - 全景背景：`sr_parties_bg.jpg`（无缝全幅手绘召唤师峡谷山谷）、`sr_gameflow_bg.jpg`（自定义房带右侧栏底图）、`sr_champ_intro.jpg`（选分路峡谷底图）、`aram_parties_bg.jpg`（嚎哭深渊全景）；
    - 匹配确认门户：`sr_ready_check_bg.png`（410×410 原版带底部梯形按钮缺口的圆形山谷门户）、`aram_ready_check_bg.png`；
    - 纹章与选人框架：`banner_ring_main.png`（双折角金色头像外环）、`ring_splash_dashed.png`（598×598 选人罗盘金色刻度圆环）、`ring_splash_outer.png`、`ring_splash_inner.png`、`captain_icon_frame.png`、`summoner_icon_ring.png`、`pos_pin.png`。
  - 重建 `public/assets/local-manifest.json`，自托管官方资产总数由 774 项增至 **791 项**；升级 `public/sw.js` 缓存至 `rift-moba-assets-v5`。

### 6-Screen 1:1 Wild Rift Architectural Overhaul (`src/ui/HeroSelectUI.ts` / `index.html` / `src/main.ts` / `src/styles/main.css`)
1. **主大厅 (`renderHomeLobby` / `.wr-home-root.client-home-1to1`)**：彻底移除厚重深色圆角卡片（`border-radius: 8px~28px`），重构为全屏无缝手绘山谷视野、顶部无边框头像（`captain_icon_frame.png`）与极细分割工具条、中央极细金线双翼标题、底部 `1px` 细线贴边导航与锐角青辉 `开始 PLAY` 按钮。
2. **组队匹配房 (`renderPartyRoom` / `.wr-coop-1to1`)**：1:1 对齐 Wild Rift `CO-OP VS. AI` 页面——顶部悬浮青边弧形模式标签（`.wr-arched-header-tab`）、5 幅自顶垂挂 V 形金尾纹章旗帜（己方实体深蓝金尾挂旗 + `banner_ring_main.png` + 4 席极浅半透线框挂旗）、右下角圆形分路偏好徽章弹窗（`#btn-toggle-party-role`）与贴边锐角 `寻找对局 FIND MATCH`。
3. **好友联机自定义房 (`renderOnlineRoom` / `.wr-custom-room-1to1`)**：1:1 对齐 Wild Rift `CUSTOM` 页面——`sr_gameflow_bg.jpg` 山谷双光束底图、左右两列完全无边框 `1px` 细线 5v5 席位表（当前玩家行采用 `3px #f0d75e` 左侧金边 + 暖金横向渐变扫光）、右侧全高半透房间频道侧栏与底部贴边 `开始选人 START MATCH`。
4. **匹配成功弹窗 (`buildMatchFoundOverlayHtml` / `.wr-mf-portal`)**：1:1 对齐 Wild Rift `Match Found`——重度磨砂遮罩、外层极细金环 + 内层电青动态倒计时环（`r=96`）+ 原版带底部缺口的 `sr_ready_check_bg.png` 圆形山谷门户 + 将官方曲面梯形 `btn_find_match.png`（`接受`）精准嵌入门户底部梯形缺口。
5. **选分路页面 (`renderRoleSelectScreen` / `.wr-role-1to1`)**：摒弃双厚重卡片面板；左侧采用 `radial-gradient` 边缘羽化零边框的官方 `pos_map_south.png` 等距浮空峡谷岛（5 枚定位针与虚线行军轨迹按 `512×288` 等距坐标 `ROLE_ISO_ANCHORS` 精确落位），右侧采用 5 行无卡片 `1px` 细线分路列表 + 推荐召唤师技能图标 + 曲面梯形 `btn_lockin.png` 确认键。
6. **单人 & 联机选英雄 (`renderDraftScreen` / `renderOnlineDraft` / `.wr-cs-root`)**：1:1 对齐 Wild Rift `SELECT YOUR CHAMPION!`——顶部无边框 45° 金线折角标题与大号倒计时、左栏 5 行无框我方头像（左侧 2 枚垂直堆叠召唤师小图标 + 选中行 `3px` 左金条）、中栏 `ring_splash_dashed.png` 刻度罗盘 + 无胶囊图标筛选条 + 5 列 `1:1` 方格头像（名称居中置于方块下方，选中态自动切换为圆金头像 + 四角白色直角定位框）+ 透明曲面梯形 `btn_lockin.png`、右栏紧凑敌方头像条 + 英雄名金分割线 + 可点击圆形 `P/Q/W/E/R` 技能球与详情文案 + 底部符文/召唤师技能栏。
7. **对局加载页 (`index.html` / `src/main.ts` / `.wr-vs-loading-shell`)**：彻底移除旧版中部厚重居中进度条盒子（`.wr-vs-center-strip`），中部改用极细金线 `VS` 分隔带；为双方全部 10 张英雄立绘卡片底部配备贴边 **`3px` 超细独立加载条**（`.wr-vs-card-prog` + `.wr-vs-card-prog-fill`）与独立百分比、基石/召唤师微标；同步在 `?verify=1` 下注入 `window.__RIFT_VERIFY__.previewLoading(pct)` 便于自动化像素级回归验收。

### Root-Cause Bug Fixes（多轮目视审计与跨端 CDP 验收定位）
1. **旧版 `.wr-mf-track` 不透明实心底色遮挡原版山谷门户 + SVG 旋转 `-90deg` 导致 `clip-path` 错切至右侧 3 点钟方向**：
   - *根因*：旧样式 `.wr-mf-track` 携带 `fill: rgba(7,17,34,0.9)`，且 `.wr-mf-svg` 继承 `transform: rotate(-90deg)` 使坐标系旋转 90°。
   - *修复*：显式置空 `.wr-mf-portal .wr-mf-track { fill: none !important; }`，移除 `.wr-mf-svg` 上的旋转剪裁并依靠 `z-index: 4` vs `z-index: 6` 让 `接受` 梯形按键自然衔接在圆环缺口之上，倒计时弧半径同步校准为 `r=96` 紧贴圆环外缘。
2. **`sr_gameflow_bg.jpg` 自带右侧暗边条在全屏页面产生纵缝**：
   - *根因*：官方 `sr_gameflow_bg.jpg` 原为带右侧好友栏的 `CUSTOM` 界面裁切，右侧约 18% 为暗色底条；直接复用于主大厅与组队房会在右侧出现竖向色差接缝。
   - *修复*：主大厅、组队匹配房、选英雄及对局加载页统一切换为全幅无缝 `sr_parties_bg.jpg`，仅在拥有全高右侧聊天栏的联机自定义房保留 `sr_gameflow_bg.jpg` 精准对齐。
3. **`pos_map_south.png` 等距浮空岛定位针坐标偏离 & 矩形边界残留**：
   - *根因*：旧 `mapAnchor` 为正方形小地图坐标（`[0.16, 0.2]` / `[0.82, 0.84]`），且径向羽化半径 `78%` 大于容器半宽 `50%`，导致定位针飘出岛外且边缘保留微弱矩形切边。
   - *修复*：按 `pos_map_south.png`（`512×288`）实测岛屿像素边界校准 `ROLE_ISO_ANCHORS` 与 `ROLE_MAP_PATHS`，并将 `mask-image` 收束至 `ellipse 49% 47% at 50% 50%` 实现零矩形边缘的有机浮空融合。
4. **官方曲面梯形 `btn_lockin.png` 被旧版 `.official-lockin-btn` 矩形边框与 `object-fit: cover` 裁成方框**：
   - *修复*：清除 `.official-lockin-btn` 背景/圆角/边框并切换 `.lockin-bg-img` 为 `object-fit: contain`，还原 Riot 原版透明曲面梯形轮廓。
5. **iPhone SE 横屏（`667×375`）选人页右栏第 4 个召唤师技能右缘裁切 & 选分路页上路/打野定位针碰触**：
   - *根因*：旧媒体查询存在 `.draft-body { grid-template-columns: 110px minmax(0,1fr) 110px !important; }` 强覆写，且 8 枚 20px 图标在 168px 栏内总宽略超右缘；`32px` 定位针在 375px 高屏下间距不足。
   - *修复*：在 `<=820px` 响应式块内精确覆写 `.wr-cs-body.draft-body` 为 `140px minmax(0,1fr) 176px !important` 并收紧符文/召唤师图标为 `18px`，选分路定位针缩至 `25px` 并微调上/野锚点间距，经自动化断言 `.wr-cs-loadout-bar .sum-chip:last-child` 零裁切。

### Verification & Test Screenshots（全量 16 幕桌面 `1280×720` + 手机 `667×375` + 联机双端 CDP 实机验收）
- `npm run build`（`tsc --noEmit && vite build`）0 报错；`CLEAN_SUBPATH_URLS` 通过。
- 自动化脚本 `verify_v170_wildrift_1to1_ui.mjs` 全量 16 幕 DOM/视觉/指标验收 **0 HTTP 404、0 Console 报错、0 破图、0 横向溢出、0 元素裁切、0 非预期重叠**；加载页专项指标严格断言：`{"cardCount":10,"progCount":10,"heights":[3],"maxBottomDelta":1,"hasLegacyCenterStrip":false}`。

#### 1) 重构前后关键页面对比（去 AI 厚重卡片 & 3px 立绘底部细加载条）
| 重构前：旧主大厅（厚重深色圆角卡片风） | 重构后：v1.7.0 主大厅（1:1 无框手绘峡谷 + 贴边锐角 PLAY） |
| :---: | :---: |
| ![Before Home](./docs/releases/v1.7.0/before_01_home_cards.jpg) | ![After Home](./docs/releases/v1.7.0/01_home_lobby_1280.jpg) |

| 重构前：旧加载页（中部粗大盒装进度条） | 重构后：v1.7.0 加载页（极细金线 VS + 10 英雄立绘底部 3px 独立细条） |
| :---: | :---: |
| ![Before Loading](./docs/releases/v1.7.0/before_02_vs_thick_bar.jpg) | ![After Loading](./docs/releases/v1.7.0/07_vs_loading_thin_bars_1280.jpg) |

#### 2) 桌面端 `1280×720` 完整 1:1 Wild Rift 客户端核心流程
| 组队匹配房（顶部弧形标签 + 5 幅垂挂金尾纹章旗帜） | 组队房分路偏好圆盘弹出交互 |
| :---: | :---: |
| ![Co-op Party](./docs/releases/v1.7.0/02_coop_party_banners_1280.jpg) | ![Co-op Popover](./docs/releases/v1.7.0/03_coop_role_popover_1280.jpg) |

| 匹配成功弹窗（原版缺口山谷门户 + 嵌入式曲面梯形接受键） | 选分路页（零边框浮空峡谷岛 + 5 行细线列表） |
| :---: | :---: |
| ![Match Found](./docs/releases/v1.7.0/04_match_found_portal_1280.jpg) | ![Role Select](./docs/releases/v1.7.0/05_role_select_iso_map_1280.jpg) |

| 选英雄界面（罗盘方格 + 圆金四角选中框 + 圆形 P/QWER 技能球） | 联机好友自定义房（双列细线席位 + 右侧聊天栏 + 贴边开始） |
| :---: | :---: |
| ![Champ Select](./docs/releases/v1.7.0/06_champ_select_compass_1280.jpg) | ![Custom Room](./docs/releases/v1.7.0/08_custom_online_room_1280.jpg) |

| 双端联机同步 BP 选人界面（Host 实时同步） | 手机横屏 `844×390` 好友客机自定义房实时聊天与准备 |
| :---: | :---: |
| ![Online Draft](./docs/releases/v1.7.0/09_online_draft_sync_1280.jpg) | ![Guest Custom 844](./docs/releases/v1.7.0/16_mobile_844_guest_custom.jpg) |

#### 3) iPhone SE 手机横屏（`667×375`）全流程零裁切零重叠验收
| 手机横屏 · 主大厅 | 手机横屏 · 组队匹配房 |
| :---: | :---: |
| ![Mobile Home](./docs/releases/v1.7.0/10_mobile_667_home.jpg) | ![Mobile Co-op](./docs/releases/v1.7.0/11_mobile_667_coop_party.jpg) |

| 手机横屏 · 匹配成功门户 | 手机横屏 · 选分路（5 定位针独立无碰触） |
| :---: | :---: |
| ![Mobile Match Found](./docs/releases/v1.7.0/12_mobile_667_match_found.jpg) | ![Mobile Role Select](./docs/releases/v1.7.0/13_mobile_667_role_select.jpg) |

| 手机横屏 · 选英雄（4 符文 + 4 召唤师技能零裁切） | 手机横屏 · 对局加载页（10 立绘底部 3px 细加载条） |
| :---: | :---: |
| ![Mobile Champ Select](./docs/releases/v1.7.0/14_mobile_667_champ_select.jpg) | ![Mobile VS Loading](./docs/releases/v1.7.0/15_mobile_667_vs_loading.jpg) |

---

## [v1.6.0] - 2026-11-27
**主题：新增 25 位 Wild Rift 人气英雄（全池 35 人五路严格均分 7/7/7/7/7）、4 大复用战斗原语、智能辅助 AI、35 英雄滚动筛选选人与弹道/WebGL 底层修复**

### Architecture & Asset Pipeline
- **新增 25 英雄官方资源同步管线** `scripts/sync-25-heroes-assets.mjs`（`package.json` 新增 `npm run sync-25-heroes`）：
  - 全自动下载并校验 25 位新英雄的 100% 自托管官方素材：Riot 原版骨骼模型 `.lmesh` + `.lanim` + 头部声明精确匹配的 UV `.png` 贴图（内置 `raw.githubusercontent.com` / `cdn.jsdelivr.net` / CommunityDragon `skins/base/` 多源回退）、Data Dragon `16.23.1` 头像/加载立绘/QWER 与被动图标、CommunityDragon 国服中文选人语音（经 `ffmpeg` 转码为全端通用 `.mp3`）。
  - 重建 `public/assets/local-manifest.json`，自托管官方资产总数由 499 项扩充至 **774 项**（`public/assets` 总计 `106MB`，最大单文件 `412_0.lanim` `5.1MB`，远低于 GitHub 单文件 100MB 与 Pages 1GB 上限）。
  - 全池 35 英雄完整性探针 **385 / 385 项 100% 通过**（0 缺失、0 坏魔数 `604210091`）；局内模型严格沿用按需加载 `loadHeroModelOnDemand`，每局仅拉取当前出战 10 人，零首屏显存膨胀。
  - 升级 Service Worker 缓存版本 `public/sw.js`（`CACHE_NAME = 'rift-moba-assets-v4'`）。

### Features & Modular Refactoring
- **35 英雄模块化注册表与五路 7/7/7/7/7 元数据同步**：
  - `src/types/hero.ts`：`HeroId` 扩展至 35 枚举，`HeroRole` 补充 `'坦克' | '辅助'`。
  - 按分路拆分配置：`src/heroes/{animHelper,topHeroes,midHeroes,jungleHeroes,adcHeroes,supportHeroes}.ts` 并合入 `src/heroes/heroRegistry.ts`。
  - 同步更新 `src/config/wildriftMeta.ts`（严格 7 上 / 7 中 / 7 野 / 7 射 / 7 辅 `primaryPosition`）、`src/config/riftMap.ts`（`ROLE_META[*].recommendedHeroes` 每路 7 人）、`src/config/keystones.ts`、`src/config/items.ts`、`src/assets/VfxTextureBank.ts`（`Partial<Record<HeroId, string[]>>`）。
  - 联机服务端同步：`server/local-relay.mjs` 与 `server/worker.ts` 同步全 35 英雄池、`ALL_ROLES` 补位与推荐基石符文。
- **4 大可复用战斗引擎原语 & 25 套专属技能执行器**：
  - **原语 1 — 双向强制位移拉回**：`HeroEntity.applyPullToward()` 与 `PullState` 插值循环（驱动布里茨 Q、锤石 Q2/E、阿木木 Q 等拉人/抓人机制）。
  - **原语 2 — 友军增益与状态背包**：`CombatContext.getAlliedHeroes()` + `HeroEntity` `heroBuffs`/`heroCounters`/`heroStrings`（跨死亡持久保留 `nasus_q_stacks` 汲魂层数与 `thresh_souls` 灵魂层数）+ 1.28× 动态体型放大（内瑟斯 R / 璐璐 R）+ Buff 到期结算回调（贾克斯 E、蕾欧娜 W、菲奥娜 W、卡特琳娜 W、菲兹 E）。
  - **原语 3 — 扩展硬控/免伤状态机**：`src/types/combat.ts` 新增 `'polymorph' | 'dodge' | 'parry' | 'charm'`；`HeroEntity.ts` 实现阿狸 E 魅惑强制走向施法者、璐璐 W 变羊封锁普攻/技能、剑姬 W 招架免伤反晕、贾克斯 E 普攻闪避。
  - **原语 4 — 持久地面区域 / 引导波次 / 临时开图视野**：`GameWorld.ts` 新增 `persistentZones`（支持皇子 R 3D 环形石墙碰撞、女警 W / 金克丝 E 夹子手雷、阿卡丽 W 霞阵、内瑟斯 E、阿木木 W、索拉卡 E）、`activeChannels`（卡特 R 可移动死亡莲华、女枪 R 弹幕扇形、剑圣 W 冥想）、`tempVisionReveals`（艾希 E 鹰击长空开图）、`applyTakedownPassives`（卡特/金克丝/剑圣/卡兹克/阿狸/锤石击杀助攻被动）及 `cleanupMatch()` 完整清理。
  - **25 位新英雄模块化技能与被动**：新建 `src/heroes/executors/{execHelpers,topExecutors,midExecutors,jungleExecutors,adcExecutors,supportExecutors}.ts`，统一接入 `src/heroes/skillExecutors.ts`（含普攻强化被动与变羊/魅惑普攻拦截）。
  - **智能辅助 AI & 头顶状态条**：`src/gameplay/RiftAI.ts` 新增 `trySupportAllyAid()`（索拉卡全图 R 残血急救 + W 奶队友、娜美 W/E、璐璐 E/R、锤石 W、拉克丝 W）；`src/ui/OverheadBarsOverlay.ts` 新增 `魅惑`、`变羊`、`无敌招架`、`反击闪避`、`狂野巨大化`、`火箭炮`、`汲魂+N`、`灵魂×N` 状态胶囊。
- **35 英雄滚动筛选选人 & 图鉴 UI**：
  - `src/ui/HeroSelectUI.ts` + `src/styles/main.css`：英雄图鉴与联机选人新增 5 路筛选条（`全部 (35)` + 5×`(7)`），单人选人默认高亮并聚焦当前所选分路（7 人），支持一键切换 `全部 (35)` 触控滚动网格（桌面 5 列 / 手机横屏 `<=820px` 4 列）；ADC/辅助默认推荐治疗。

### Root-Cause Bug Fixes（同步与自动化实机验收定位）
1. **卡兹克（Key `121`）3D 官方贴图在第三方镜像缺失导致 HTTP 404**：
   - *根因*：`tengge1/lol-model-viewer` 仓库遗漏 `textures/121/`，但 `121_0.lmesh` 头部引用 `khazix_base_cm_tx.png`。
   - *修复*：`scripts/sync-25-heroes-assets.mjs` 新增 CommunityDragon `assets/characters/<name>/skins/base/<tex>.png` 精准回退源，成功拉取 `364 KiB` 官方 UV 匹配贴图并经 3D 舞台目视核验无错位。
2. **35 英雄图鉴连续切看 10+ 英雄触发 WebGL 上下文耗尽卡顿**：
   - *根因*：`HeroSelectUI.render()` 每次点击筛选或头像都会重建 `container.innerHTML` 生成新的 `#gallery-stage-3d` DOM 节点，导致 `ChampionStage3D.mount()` 判定 `this.container !== container` 后反复销毁并新建 `THREE.WebGLRenderer`，且 `unmount()` 未调用 `forceContextLoss()`，短时间内堆满浏览器 WebGL 上下文配额（8–16 个）。
   - *修复*：`src/ui/ChampionStage3D.ts` 在已有 `renderer/scene/camera` 时跨 DOM 重建直接复挂原有 Canvas 与 `ResizeObserver`（零上下文重建），并在真正关闭离开时的 `unmount()` 显式调用 `this.renderer.forceContextLoss()` 释放 GPU 资源。
3. **阿狸 Q 回旋弹道缺失敌人碰撞判定 & 低帧率高速直线技能穿模风险**：
   - *根因*：`src/gameplay/ProjectileSystem.ts` 碰撞循环仅判断 `spec.kind === 'linear'`，未包含 `spec.kind === 'boomerang'` 且折返点未重置 `hitIds`（导致阿狸 Q 欺诈宝珠去程法伤与折返真伤均未触发）；同时点距检测在低帧率（`dt=0.05s`）下对 `speed>=28` 的高速钩子/狙击弹道存在步长穿模风险。
   - *修复*：升级 `ProjectileSystem.ts` 为 `prevPosition → position` 连续 2D 扫掠线段碰撞，将 `boomerang` 纳入敌人碰撞判定且在折返顶点 `p.hitIds.clear()`（保持拉克丝 W 护盾棒永不提前消失），同步修正 `src/heroes/executors/midExecutors.ts` 阿狸 Q 折返真伤判定逻辑。

### Verification & Test Screenshots（全量 16 幕 CDP 自动化实机验收）
- `npm run build`（`tsc --noEmit && vite build`）0 报错；`CLEAN_SUBPATH_URLS`（0 个根绝对路径 `/assets/`）通过。
- 端到端 CDP 自动化套件覆盖：图鉴计数严格断言 `{"all":35,"top":7,"roam":7,"mid":7,"bot_adc":7,"bot_sup":7}`、5 路新英雄官方 3D 舞台实测、桌面 `1280×720` 与 iPhone SE `667×375` 横屏 35 英雄布局审计、5 位新英雄局内实战技能断言（布里茨 Q 拉回 `4.8 → 1.55` + R、索拉卡 R 全队 4 队友同时 `+360~+433 HP`、墨菲特 R 群击飞 `["knockup"]`、阿狸 E `["charm"]` + Q 回旋命中 + R 充能、金克丝 Q `jinx_rocket` + W/R 群伤）、双浏览器 `coop_5v5`（Host 阿狸 + Guest 金克丝）联机同步进入峡谷：**0 HTTP 404、0 Console 报错、0 破图、0 横向溢出、0 裁切、0 元素重叠**。

#### 1) 35 英雄图鉴全景与五路新官模 3D 骨骼舞台（含卡兹克 CommunityDragon UV 校验）
| 35 英雄图鉴全景（五路 7/7/7/7/7 筛选 + 阿狸 3D 舞台） | 单人路新英雄 · 墨菲特 3D 官模（单人路 7 人） |
| :---: | :---: |
| ![Gallery 35 All](./docs/releases/v1.6.0/01_gallery_35_all.jpg) | ![Stage Malphite](./docs/releases/v1.6.0/02_stage_malphite.jpg) |

| 打野新英雄 · 卡兹克 3D 官模（CDragon 精准 UV 贴图） | 双人路新英雄 · 金克丝 3D 官模（双人路 7 人） |
| :---: | :---: |
| ![Stage Khazix](./docs/releases/v1.6.0/03_stage_khazix.jpg) | ![Stage Jinx](./docs/releases/v1.6.0/04_stage_jinx.jpg) |

| 辅助新英雄 · 布里茨 3D 官模（辅助 7 人） | 桌面 `1280×720` 选人默认聚焦当前分路（7 人） |
| :---: | :---: |
| ![Stage Blitzcrank](./docs/releases/v1.6.0/05_stage_blitzcrank.jpg) | ![Draft 1280 Lane 7](./docs/releases/v1.6.0/06_draft_1280_lane7.jpg) |

#### 2) 桌面 `1280×720` & 手机横屏 `667×375` 35 英雄滚动选人布局审计
| 桌面 `1280×720` 切换「全部 (35)」5 列触控滚动网格 | iPhone SE `667×375` 横屏 4 列 35 英雄布局（0 重叠/0 溢出） |
| :---: | :---: |
| ![Draft 1280 All 35](./docs/releases/v1.6.0/07_draft_1280_all35.jpg) | ![Draft Mobile 667](./docs/releases/v1.6.0/08_draft_mobile_667.jpg) |

#### 3) 5 位新英雄局内实机技能原语验证（拉回 / 全图群奶 / 群击飞 / 魅惑回旋 / 火箭切换）
| 布里茨 Q 神钩拉回（`4.8 → 1.55`）+ R 静电力场破盾沉默 | 索拉卡 R 全图祈愿群奶（4 队友同步回血 + 金色光环） |
| :---: | :---: |
| ![Ingame Blitzcrank Q R](./docs/releases/v1.6.0/09_ingame_blitzcrank_q_r.jpg) | ![Ingame Soraka R Heal](./docs/releases/v1.6.0/10_ingame_soraka_r_heal.jpg) |

| 墨菲特 R 势不可挡群击飞（同时击飞盖伦与易） | 阿狸 E 魅惑 + Q 回旋宝珠 + R 灵魄突袭 3 段充能 |
| :---: | :---: |
| ![Ingame Malphite R](./docs/releases/v1.6.0/11_ingame_malphite_r_knockup.jpg) | ![Ingame Ahri E Q R](./docs/releases/v1.6.0/12_ingame_ahri_e_charm_r.jpg) |

| 金克丝 Q 鱼骨头火箭炮（`火箭炮` 状态）+ R 死神飞弹群伤 | 双端好友开黑 `coop_5v5` 35 英雄同步选人（阿狸 + 金克丝） |
| :---: | :---: |
| ![Ingame Jinx Q R](./docs/releases/v1.6.0/13_ingame_jinx_q_rocket_r.jpg) | ![MP Coop 35 Draft](./docs/releases/v1.6.0/14_mp_coop_35_draft.jpg) |

| 双端好友开黑实机同屏入场（Host 阿狸 + Guest 金克丝 `1ms`） | — |
| :---: | :---: |
| ![MP Coop Ingame Ahri Jinx](./docs/releases/v1.6.0/15_mp_coop_ingame_ahri_jinx.jpg) | `0 HTTP 404` · `0 Console Error` · `385/385 Assets Verified` |

---

## [v1.5.0] - 2026-11-27 (`d685703`)
**主题：1:1 官方客户端大厅、严格匹配→BP 选人流程、360° 3D 英雄舞台、官方坍塌废墟模型与 4.2s 3D 主水晶爆炸过场**

### Architecture & Asset Pipeline
- **新增官方素材同步管线** `scripts/sync-1to1-official-assets.mjs`（`npm run sync-1to1`）：
  - 从 CommunityDragon / ModelViewer 管线增量拉取 90+ 项官方一手素材，重生成 `public/assets/local-manifest.json`（全量 **499 项官方资源**，`public/assets/` 总计 `38MB`）。
  - 5 个官方 3D 废墟/碎晶模型：`public/assets/world/{nexus,inhibitor}_{blue,red}_destroyed.glb`、`nexus_crystal_shards.glb`。
  - 17 张主水晶爆炸官方 VFX 贴图：`public/assets/vfx/nexus/`（`eog_blackhole`、`ground_scorch`、`{order,chaos}_{runebinding,crackglow,ring,flash,smoke,sparks,bokeh_4x4}`、`distort_shockwave`）。
  - 46 张客户端 UI / 真基石符文 / EoG 盾徽 / 暴击与金币飘字图标：`public/assets/ui/{client,runes,eog,floating}/`。
  - 7 段官方海克斯动态背景视频经 `ffmpeg` 转码为 iOS/微信全端通用 H.264 `yuv420p` `.mp4`（修正奇数宽视频 `party_status_loop.webm` 为 `trunc(min(720,iw)/2)*2`）：`public/assets/video/`。
  - 16 段客户端 BGM/SFX 经 `ffmpeg` 转码为 `.mp3`：`public/assets/audio/{bgm,sfx}/`。
  - 升级 Service Worker 缓存版本 `public/sw.js`（`CACHE_NAME = 'rift-moba-assets-v3'`），新增 `/assets/video/` Cache-First 策略。

### Features & Refactoring
- **4.2s 3D 主水晶爆炸过场系统**：
  - 新增 `src/engine/NexusExplosionCinematic.ts`：四阶段时间轴（`0.0s–0.9s` 360° 圆柱符文与能量柱聚能 + `NormalBlending` 引力黑洞 → `0.9s` 引爆切换官方废墟 + `ground_scorch` + 22 块带重力/反弹物理的 `nexus_crystal_shards.glb` + 3 层冲击波环 + 超新星闪光 + 360° 喷发烟柱 + 24 火星 + 14 个 2×2 UV 切片散景光斑 → `1.85s` 浮现官方 `VICTORY/DEFEAT` 盾徽 → `3.75s` 切换 10 人 MVP 结算面板）。
  - `src/engine/RenderEngine.ts` 新增 `startCinematicFocus()` / `clearCinematicFocus()` / `triggerCameraShake()`；`src/gameplay/BattlefieldManager.ts` 为 `CoreStructureEntity` 增加 `intactGroup`/`destroyedGroup` 切换、`beginNexusPreDetonate()` 与 `shatterIntoRuins()`。
  - `src/net/protocol.ts` 与 `src/gameplay/GameWorld.ts` 新增 `NetWorldEvent` `{ kind: 'nexus_explode' }`，房主爆水晶时同步推送至联机客机播放完整 3D 过场；新增 `?verify=1` 验收钩子 `window.__RIFT_VERIFY__`。
- **1:1 官方客户端主页、零英雄组队房与严格匹配→空槽 BP**：
  - 新增 `src/ui/ChampionStage3D.ts`：可复用 Three.js 3D 官方骨骼展示舞台（支持指针 360° 拖动旋转与自动 `Box3` 镜头适配），同时挂载于英雄图鉴与选人 3D 预览弹窗。
  - 重构 `src/ui/HeroSelectUI.ts`：
    - 主大厅移除 `#wr-showcase-splash` / `.wr-showcase-card`，改为官方峡谷/深渊全景原画 + `lobby_bg_magic.mp4` + 旋转海克斯徽标 + `home_lobby.mp3`。
    - 英雄图鉴移除 `#btn-set-showcase`，纯 3D 观摩不预选角。
    - 组队房移除英雄原画与 `#btn-direct-draft`（跳过匹配按钮），仅展示召唤师头像、官方头像框、段位徽章与 5 路偏好分路切换器，底部接入官方 `btn_find_match.png`。
    - 单人 & 联机选人页（`HeroSelectUI.ts`、`server/local-relay.mjs`、`server/worker.ts`、`src/net/protocol.ts`）统一改为**空槽起手**（`RoomSeat.heroId: HeroId | null`），未选英雄前官方 `btn_lockin.png` 禁用，单人端 AI 蓝红交替渐进锁定并伴随 `slot_spinner_{blue,gold,red}` 与选人音效；替换下拉框为 4 枚官方基石符文图标按钮（`src/config/keystones.ts`）；锁定后进入 **5 秒最终整备倒计时**（`champ_select_final.mp3`）。
  - `src/ui/OverheadBarsOverlay.ts` 接入官方暴击图标（物理/魔法/真伤）与金币飘字图标。

### Root-Cause Bug Fixes（首轮与次轮视觉审查定位）
1. **官方主水晶 / 水晶抑制器地下井筒悬空穿帮**：
   - *根因*：Riot 原版 `nexus_*.obj` 与 `*_destroyed.obj` 包含地下深井筒体（顶点分布直方图显示石质地表环位于 `y=3.5 / 6.05 / 2.0 / 4.0`），脚本按 `minY=0` 归一化后把整个地下筒体抬升到地面以上。
   - *修复*：在 `src/assets/WorldModelBank.ts` 依据实测顶点高度精确设置缩放与负 Y 偏移（`inhibitor` `-3.16/-3.38`，`nexus` `-5.68/-5.74`），同步校准 `src/gameplay/BattlefieldManager.ts` 浮动水晶基准高度至 `2.65` / `1.72`，完整底座与破损坑洞均严丝合缝贴地。
2. **选人界面 3D 展示弹窗频繁重置为空展台**：
   - *根因*：`draftPickInterval` 每 780ms 调用 `this.render()` 全量重建 `container.innerHTML`，反复卸载并打断 `#draft-stage-3d` 异步模型加载。
   - *修复*：`src/ui/HeroSelectUI.ts` 在 `this.draftShow3dModal` 开启期间暂缓整页重建，关闭弹窗时一次性刷新全部 AI 锁定状态。
3. **3D 英雄舞台高体型角色（如亚索）顶部裁切**：
   - *根因*：硬编码固定相机位 `(0, 1.65, 4.1)` 未适配不同容器高宽比与角色身高。
   - *修复*：`src/ui/ChampionStage3D.ts` 在加载完成后计算 `THREE.Box3().setFromObject(model.root)`，动态居中并按 `vFov` 反推相机距离，所有 10 位英雄头脚完整入框。
4. **爆水晶 VFX 贴图出现方形硬边 / 黑洞隐形 / 散景四格齐出**：
   - *根因*：检查原图后确认 `runebinding`/`crackglow`/`smoke` 为 360° 圆柱 UV 展开图，`eog_blackhole` 为纯黑中心透明边缘图（`AdditiveBlending` 下不可见），`bokeh_4x4` 为 2×2 图集，`distort_shockwave` 为法线贴图。
   - *修复*：`src/engine/NexusExplosionCinematic.ts` 改为开放式 `CylinderGeometry` 环绕着色、`eog_blackhole` 改 `NormalBlending`、`bokeh_4x4` 做 2×2 单格 UV 切片、冲击波改用纯加色 `order/chaos_ring.png`。
5. **H.264 `.mp4` 丢失 Alpha 通道导致 `VICTORY` 徽章背后出现黑框与蓝块**：
   - *根因*：Riot 原版 `eog_explode_magic.webm` 依赖 VP9 Alpha 通道，转码 H.264 后透明区变黑且在独立堆叠上下文内无法用 `mix-blend-mode: screen` 穿透背景。
   - *修复*：`src/ui/HUDManager.ts` + `src/styles/main.css` 改用纯 Alpha 通道的官方 `order/chaos_flash.png`、`order/chaos_ring.png`、`celebration_linework.png`、`celebration_ring.png` 组合动效，主水晶冒烟废墟与飞溅碎晶完整透出；同步压暗 `.eog-bg-glow-vid` 至 `opacity: 0.12`。
6. **低帧设备（或 SwiftShader）爆水晶过场与音频不同步**：
   - *根因*：`GameWorld.update()` 统一将 `dt` 截断为 `0.05s`，在 6–10fps 下导致 4.2s 过场被拉长至 12s。
   - *修复*：`src/gameplay/GameWorld.ts` 过场期间向 `nexusCinematic.update()` 与 `renderEngine.followTarget()` 传入 `cinDt = Math.min(0.22, rawDt)`，并在 `RenderEngine.ts` 提高过场镜头跟随系数至 `7.2`。
7. **组队房房主皇冠右偏 & `667×375` 旧符文选择器宽度残留**：
   - *修复*：`src/styles/main.css` 排除 `.wr-crown` 于 `position: relative` 通配规则外，并覆盖 `#keystone-select.keystone-icon-picker` 在 `max-width: 820px` 下的 `max-width: none !important`。

### Verification & Test Screenshots（实机测试与 3D 渲染验收）
- `tsc --noEmit && vite build` 通过；`CLEAN_SUBPATH_URLS`（0 个根绝对路径 `/assets/`）通过。
- 端到端 CDP 自动化验证覆盖 `1280×720` 全流程 + 4 阶段 3D 爆水晶、`667×375` iPhone SE 布局审计、双浏览器（`667×375` Host + `844×390` Guest）联机空槽 BP 同步进入峡谷：**0 HTTP 404、0 Console 报错、0 破图、0 溢出、0 裁切、0 重叠**；GitHub Pages 部署（Run `46001866929`）线上实测全部新资产 `HTTP/2 200`。

#### 1) 客户端主大厅、360° 3D 舞台与严格匹配 → 空槽 BP 全流程
| `1280×720` 1:1 官方主大厅（零预选英雄 + 全景原画 + 动态流光） | `667×375` iPhone SE 极窄横屏布局审计（0 溢出 / 0 重叠） |
| :---: | :---: |
| ![Home Lobby 1280x720](./docs/releases/v1.5.0/01_home_lobby_1280.jpg) | ![Home Lobby Mobile 667x375](./docs/releases/v1.5.0/02_home_lobby_mobile_667.jpg) |

| `ChampionStage3D` 图鉴 360° 官方骨骼展台（`Box3` 自动头脚入框） | 零英雄组队房（`.wr-crown` 居中 + 5 路偏好 + `btn_find_match.png`） |
| :---: | :---: |
| ![3D Champion Gallery Stage](./docs/releases/v1.5.0/03_gallery_3d_stage.jpg) | ![Zero-Hero Party Room](./docs/releases/v1.5.0/04_party_room_zero_hero.jpg) |

| 10 人匹配确认环（`match_found.mp3` + 海克斯光环） | 匹配后 5 分路官方峡谷地图落位 |
| :---: | :---: |
| ![Match Found Ring](./docs/releases/v1.5.0/05_match_found_ring.jpg) | ![Role Select Map](./docs/releases/v1.5.0/06_role_select_map.jpg) |

| 空槽起手 BP（`heroId: null`，未选角前禁用 `btn_lockin.png`） | 选人页 3D 预览弹窗（AI 锁角期间暂缓 DOM 重建，模型稳固渲染） |
| :---: | :---: |
| ![Empty Slot Progressive Draft](./docs/releases/v1.5.0/07_draft_empty_progressive.jpg) | ![Draft 3D Modal](./docs/releases/v1.5.0/08_draft_3d_modal.jpg) |

#### 2) 5 秒整备、官方坍塌废墟贴地校准 & 4.2s 3D 主水晶爆炸全阶段
| 5 秒最终整备阶段（4 枚官方基石符文图标 + 召唤师技能微调） | 官方坍塌水晶抑制器废墟（负 Y 偏移校准，坑座严丝合缝贴地） |
| :---: | :---: |
| ![Draft 5s Finalizing](./docs/releases/v1.5.0/09_draft_finalizing_5s.jpg) | ![Destroyed Inhibitor Ruins](./docs/releases/v1.5.0/10_inhibitor_destroyed_ruins.jpg) |

| 爆水晶 Stage 0（`0.0s–0.9s` 360° 圆柱符文聚能 + `NormalBlending` 引力黑洞） | 爆水晶 Stage 1（`0.9s` 引爆：22 块物理碎晶 + 3 层冲击波 + 圆柱烟柱） |
| :---: | :---: |
| ![Nexus Implosion Stage 0](./docs/releases/v1.5.0/11_nexus_implosion_stage0.jpg) | ![Nexus Detonation Stage 1](./docs/releases/v1.5.0/12_nexus_detonation_shards.jpg) |

| 爆水晶 Stage 2（`1.85s` 纯 Alpha 官方光环 + `VICTORY` 盾徽，废墟清晰透出） | 爆水晶 Stage 3（`3.75s` 10 人全员输出条 + MVP/SVP 战绩结算面板） |
| :---: | :---: |
| ![Nexus Victory Crest Stage 2](./docs/releases/v1.5.0/13_nexus_victory_crest.jpg) | ![EoG 10-Player MVP Dashboard](./docs/releases/v1.5.0/14_eog_10p_mvp_dashboard.jpg) |

---

## [v1.4.0] - 2026-11-27 (`2513b79`)
**主题：好友实时联机开黑、红方 180° 手游镜像视角、iOS 全端 MP3 音频与手机端极限横屏零重叠打磨**

### Key Changes
- **多人联机中继与权威同步**：新增 `server/worker.ts`（Cloudflare Workers + Durable Objects）、`server/local-relay.mjs`（零依赖 Node.js RFC 6455 WS 中继）、`src/net/protocol.ts`、`src/net/RoomClient.ts`；支持 `coop_5v5` / `custom_5v5` / `aram_duel`、房间码/邀请链接、换位、踢人、20Hz 房主状态广播与 60fps 客机插值、断线 AI 自动接管与无缝重连。
- **红蓝双视角完全解耦**：清除全项目蓝队硬编码，红方在 `RenderEngine.ts` / `MinimapOverlay.ts` / `TouchInputManager.ts` / `DesktopInputManager.ts` / `OverheadBarsOverlay.ts` 联动 180° 镜像旋转。
- **iOS/微信全端音频与 PWA 基建**：`scripts/transcode-ios-audio.mjs` 将 60 份 `.ogg` 转码为 `.mp3`（音频体积 `-57%`）；新增 `public/manifest.json`、`public/sw.js`、局内设置抽屉、快捷战术聊天、3 分钟投降投票、4 大基石符文玩法与 10 人 MVP/SVP 战绩面板 + `960×540` 战绩卡 PNG 导出。

### Root-Cause Bug Fixes
- 修复 `TouchInputManager.ts` 多指同时按住普攻与补兵松手后 `.pressed` 卡死（改为 `Map<pointerId, ...>` 独立追踪）。
- 修复 Lv.1 未学技能拖动误弹出取消施法区（`pointerdown` 前校验 `.unlearned`/`.on-cd`）。
- 修复 `667×375` 选人底栏向右溢出红队 `65px`、局内血条面板与技能轮盘重叠 `94×44px`、顶部播报撞击战绩条。
- 修复 `local-relay.mjs` 的 `MiniWS.close()` 提前置位导致漏触发 `onClose`，并在 `src/main.ts` 补充 `pagehide` 钩子实现毫秒级断线 AI 托管。

### Verification & Regression Screenshots（修复前后对比 & 双端联机实测）
| 修复前：`667×375` 选人底栏向右溢出红队 `65px` | 修复后：`667×375` 选人底栏完全贴合（0 溢出） |
| :---: | :---: |
| ![667 Draft Before Fix](./docs/releases/v1.4.0/01_mobile_667_draft_before.jpg) | ![667 Draft After Fix](./docs/releases/v1.4.0/02_mobile_667_draft_after.jpg) |

| 修复前：`667×375` 底部血条面板与技能轮盘重叠 `94×44px` | 修复后：`667×375` 局内 HUD 紧凑分层（0 重叠） |
| :---: | :---: |
| ![667 In-Game Before Fix](./docs/releases/v1.4.0/03_mobile_667_ingame_before.jpg) | ![667 In-Game After Fix](./docs/releases/v1.4.0/04_mobile_667_ingame_after.jpg) |

| 好友联机房间（`coop_5v5` / `custom_5v5` / `aram_duel` + 房间码与邀请链接） | 联机断线测试：`pagehide` 毫秒级触发 `[AI托管]` 并持续推线作战 |
| :---: | :---: |
| ![Online Room Host](./docs/releases/v1.4.0/05_online_room_host.jpg) | ![Multiplayer AI Takeover Scoreboard](./docs/releases/v1.4.0/08_mp_ai_takeover_scoreboard.jpg) |

| 5V5 内战实测：蓝方房主视角（左下泉水 → 右上进攻） | 5V5 内战实测：红方客机 180° 镜像视角（左下红方泉水 → 右上进攻，小地图联动旋转） |
| :---: | :---: |
| ![Multiplayer Blue Host](./docs/releases/v1.4.0/06_mp_blue_host.jpg) | ![Multiplayer Red Guest Mirrored](./docs/releases/v1.4.0/07_mp_red_guest_mirrored.jpg) |

---

## [v1.3.0] - 2026-11-27 (`cc25671` / `b406a98`)
**主题：全量 408 项官方素材激活、手游客户端主页/匹配雷达/分路落位与 6 项试玩 Bug 修复**

### Key Changes
- 重构客户端主页、组队房、匹配雷达、10 人匹配确认环、5 分路官方地图落位页与 5V5 对阵加载屏；新增备战装备性价比（Gold Efficiency）图鉴与泉水 NPC 商店老板、河道蜜糖果实。
- 激活全部 408/408 项本地官方素材（官方桌面指针、官方高画质峡谷/深渊加载壁纸、官方胜利/失败牌匾、AD/AP/护甲小图标、野区 Buff 圆形徽章、官方技能升级按钮与击杀播报头像）。
- 修复极地大乱斗选人禁用惩戒、野区蓝红 Buff 与河蟹刷野 AI、技能范围提示及端到端试玩暴露的 6 项交互缺陷。

### Verification Screenshots
| 备战装备性价比（Gold Efficiency）图鉴校验 | 召唤师峡谷泉水 NPC 商店老板与官方建筑材质 |
| :---: | :---: |
| ![Armory Gold Efficiency](./docs/releases/v1.3.0/01_armory_gold_efficiency.jpg) | ![Fountain Shopkeeper](./docs/releases/v1.3.0/02_fountain_shopkeeper.jpg) |

| 河道蜜糖果实拾取回复验证 | 嚎哭深渊极地大乱斗实测（禁用惩戒 + 冰桥推塔） |
| :---: | :---: |
| ![River Honeyfruit](./docs/releases/v1.3.0/03_river_honeyfruit.jpg) | ![ARAM Howling Abyss](./docs/releases/v1.3.0/04_aram_howling_abyss.jpg) |

---

## [v1.2.0] - 2026-11-27 (`6da5c0f` / `5f1c894` / `9dc6f59`)
**主题：完整 5V5 三路召唤师峡谷、野区生态、战争迷雾与手游核心规则对齐**

### Key Changes
- 从中路 1v1 升级为完整 5V5 三路召唤师峡谷（上/野/中/下/辅），内置 9 名自动补位 AI、防御塔镀层、水晶抑制器与主水晶推塔链。
- 新增完整野区 3D 官方野怪（红/蓝 Buff、蛤蟆、三狼、F6、石甲虫、河蟹、元素亚龙、纳什男爵）、惩戒技能、战争迷雾与草丛隐匿、饰品眼、小地图拖动侦查与 4 键战术信号。
- 对齐手游 P0 规则：Lv.1 仅点 1 技能（Lv.5 解锁大招）、泉水商店限制与小件合成抵扣/70% 卖装、三键普攻弧（英雄/补兵/推塔）与头像锁敌。

### Verification Screenshots
| 5V5 三路峡谷中路河道团战实测 | 野区 3D 苍蓝雕纹魔像（蓝 Buff）与惩戒刷野 |
| :---: | :---: |
| ![5v5 Mid River Clash](./docs/releases/v1.2.0/01_5v5_mid_river_clash.jpg) | ![Jungle Blue Buff](./docs/releases/v1.2.0/02_jungle_blue_buff.jpg) |

| 战争迷雾、饰品眼点亮视野与 4 键战术信号 | 泉水装备商店抽屉（小件合成抵扣 + 70% 卖装） |
| :---: | :---: |
| ![Ward Fog and Ping](./docs/releases/v1.2.0/03_ward_fog_and_ping.jpg) | ![Fountain Shop Drawer](./docs/releases/v1.2.0/04_fountain_shop_drawer.jpg) |

---

## [v1.0.0 - v1.1.0] - 2026-11-26 ~ 2026-11-27 (`33210b1` ~ `363dc41`)
**主题：项目初始化、GPU 骨骼蒙皮 60fps 管线、官方建筑模型与双召唤师技能**

### Key Changes
- 搭建 Three.js + TypeScript + Vite 移动端优先 3D MOBA 引擎与 GitHub Pages 自动部署流。
- 接入 10 位官方骨骼英雄模型（亚索、劫、盲僧、盖伦、锐雯、诺手、伊泽瑞尔、薇恩、安妮、拉克丝）、官方小兵/多阶段防御塔/提伯斯/劫分身模型、官方像素拼接峡谷地图、手绘草丛与头顶血条，优化 GPU 蒙皮渲染达成 60fps 流畅运行。
- 修复蓝红双侧防御塔、泉水方尖碑与水晶抑制器朝向，全部正向面向中路来敌方向。
