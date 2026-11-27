# 开发者技术更新与修复记录（Developer Changelog）

> **仓库维护规范**：本仓库实行**双更新日志 + 实测截图制度**。每次功能迭代、Bug 修复或资源同步推送前，必须将自动化/实机验收截图压缩保存至 `docs/releases/vX.Y.Z/*.jpg`，并同步更新且嵌入以下两份文档：
> - 面向程序员：[CHANGELOG_DEV.md](./CHANGELOG_DEV.md)（架构变更、文件清单、根因分析、渲染/协议/性能细节、自动化验收数据与修复前后对比/技术实测截图）
> - 面向玩家：[PATCH_NOTES_PLAYER.md](./PATCH_NOTES_PLAYER.md)（通俗易懂的版本公告、新玩法介绍、体验修复说明与实机效果图，不含代码术语）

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
