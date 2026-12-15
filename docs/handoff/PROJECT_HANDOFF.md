> 注：本文写于 2026-12-13（截至 e4365d5），只作历史背景；最新状态见 [STATUS_20261215.md](./STATUS_20261215.md)。

# aram3d 项目交接文档（PROJECT_HANDOFF · 公开脱敏版）

- 整理：德邦总管，2026-12-13（北京时间 UTC+8）
- 来源：内部交接文档与 v7 报告，已去除所有服务器地址、IP、端口、账号、凭证路径与部署包细节。
- 占位符约定：`<TEST_SERVER_URL>` = 测试服访问地址；`<DEPLOY_ENV_FILE>` = 部署凭证文件；`<RELEASES_DIR>` = 服务器上的 release 目录；`<WORKTREE>` = 本地代码工作区根目录。这些值请向项目负责人索取，**不要写进文档、日志、提交信息或聊天**。
- 路径约定：下文以仓库相对路径为主；交付物（报告、截图、视频）放在仓库外的共享交付目录，不进 git。

---

## 1. 当前状态总览

| 项 | 值 |
|---|---|
| 项目 | aram3d：网页 3D 版极地大乱斗 + 召唤师峡谷，手机端按 Wild Rift 1:1 复刻 |
| 移动端基准 | iPhone 16 横屏 852×393 @2x |
| 分支 | `gap/release_full` |
| 线上测试服 | **`7eeab14`**（v6，2026-12-13 13:32 北京时间部署） |
| 线上回滚点 | `7661f55`（v3） |
| 本地 HEAD 未部署 | **`e4365d5`**：Blender v7 R2 精修已完成并本地提交 `e4365d5`（父提交 `702e9dc`，2026-12-13 15:40 北京时间；`tsc` 0 error，`gp1_rift_check` 128 项全通过；未部署、未 push，等用户验收） |
| 上一本地提交 | `702e9dc`（Blender v7 3D 胜利演出第一弹，2026-12-13 14:47 北京时间） |
| 本地工作区 | 干净（无未提交改动） |
| v7 运行时素材 | `ref/wr/v7/victory_v7.glb` 更新为 366,072 B（gzip 108,683 B），未上线 |

---

## 2. 仓库结构

### 2.1 顶层
| 路径 | 说明 |
|---|---|
| `src/` | 全部前端与游戏源码 |
| `config/` | 数值 / 布局 JSON（`champions.json`、`maps.json`、`runes_wr.json`、`items.json` 等） |
| `tools/` | 工具与测试脚本：`wr_ui/`、`shots/`、`sim/`、`deploy/`、`ui/`、`rift_only/`、`rift_hud/`、`blender/` 等 |
| `workers/rooms/` | 联机房间服务（`room.js`、`wrangler.toml`） |
| `functions/` | 部署相关函数 |
| `.gap_assets/` | 本机素材层软链，gitignore |
| `assets_ref/`（软链） | 运行时参考素材，gitignore，运行时经 `/ref/…` 提供 |
| `assets_riot/`（软链） | Riot 资产，gitignore |
| `docs/` | `01_格式调研与计划.md` … `06_M4_英雄接入.md`、`hud/` 等；本交接包放在 `docs/handoff/` |
| `game.html` / `index.html` / `map.html` / `site.html` | 页面入口（手机峡谷试玩常用 `game.html?touch=1&s3tc=0&map=map11`） |
| `vite.config.ts` / `vite.prod.config.ts` | 开发 / 生产构建配置 |

### 2.2 核心模块地图（`src/`）
| 目录 | 职责 | 纯前端 UI 修复可否改动 |
|---|---|---|
| `src/app/` | 应用与前端流程：`front.ts`、`frontWR.ts`、`frontWR4.ts`、`frontWR5.ts`、`frontMobile*.ts`、`gameApp.ts`、`wrStage3d.ts`、`store.ts` 等 | 前端页面部分可以；`gameApp.ts` 只改表现 / 演出相关 |
| `src/ui/` | 局内 HUD：`ui.ts`、`itemShop.ts`、`runePicker.ts`、`endBanner.ts`、`minimap.ts` 等 | 可以 |
| `src/ui/touch/` | 手机触屏 UI：`touchHud.ts`、`wrIntro.ts`（分路图）、`wrStyle.ts`、`riftEnd.ts`（胜利 / MVP / 结算）、`riftShop.ts`、`riftScoreboard.ts`、`riftSettings.ts`、`victoryFx.ts`、`victory3d.ts`（v7 新增，3D 牌匾）、`wrLottie.ts`、`stageVeil.ts`（v6 转场层） | 可以 |
| `src/render/` | 渲染与特效：`riftTerrainView.ts`、`nexusFx.ts`、`nexusBurstV7.ts`（v7 新增爆炸粒子）、`vfx/` 等 | 谨慎，只调表现参数 |
| `src/game/` | 玩法模拟：`sim/`、`nav.ts`、`roles.ts`、`tick.ts` 等 | **禁止** |
| `src/net/` | 联机：`lockstep.ts`、`netClient.ts`、`netFlow.ts` 等 | **禁止** |
| `workers/` | 房间服务 | **禁止** |
| `src/assets/` `src/audio/` `src/data/` `src/input/` `src/vendor/` | 资产加载、音频、数据、输入、lottie-web（MIT） | 视任务而定 |

### 2.3 仓库外共享交付目录（不进 git）
交付物按轮次放在共享目录的 `gaps/<轮次>/` 下，例如：
| 目录 | 内容 |
|---|---|
| `gaps/wr_ui/` | WR 手机端 UI 素材与官方参考（`refs/`、`assets_ref/wr/` 运行时素材、`ASSETS_MANIFEST.md`） |
| `gaps/pixel_fix_v3/` | v3（`7661f55`）修复报告与对比图 |
| `gaps/full_playtest_v4/` | 闭环试玩（`f43894a` / `de32718`）报告、视频、帧 |
| `gaps/pixel_fix_v5/` | v5（`1202ce5`）审计与修复报告 |
| `gaps/intro_timing_fix/` | 分路图时机修复（`55411a6`）验证 |
| `gaps/video_pixel_1to1_v6/` | v6（`b06456d` / `7eeab14`）审计、报告、闭环视频 |
| `gaps/blender_victory_v7/` | v7（`702e9dc`）与 R2（`e4365d5`）报告 `REPORT_V7.md`、演示视频、前后对比图 |
| `gaps/deploy_*/` | 历次部署记录（**含服务器细节，不得公开**） |

这些交付物含官方参考截图与视频，属于版权素材，**不得上传到公开仓库**。

---

## 3. 最近提交链（时间为北京时间）
| 提交 | 阶段 | 说明（摘要） | 状态 |
|---|---|---|---|
| `e4365d5` | v7 R2 | 对照官方像素级精修：爆炸去过曝、暗棕红烟环；大块后仰蔚蓝冰晶牌匾 + 亮青裂纹 + 加厚金框；干脆闪光切古铜；细长半透青羽翼；胜利页去掉蓝光柱与白环（5 个前端 / 工具文件，+107 / −73，未触碰 `src/game/`、`src/net/`、`workers/`） | 本地已提交，未部署，等验收 |
| `702e9dc` | v7 第一弹 | Blender 3D 胜利演出第一弹：水晶爆炸 WR 棕红烟环 + 冰蓝碎晶 / 星火；冰蓝碎晶聚拢 + 金框入场拼合金色牌匾；3D 金蓝羽翼展开与呼吸微动；去掉金牌匾前的电脑版蓝色横幅；`?v7=0` 回退 `7eeab14`；新增 `tools/blender/victory_v7.py` | 本地已提交，未部署，等验收 |
| `7eeab14` | v6 R2 | 过渡层在 flow.update 之后同帧补查（消除备战→加载首帧灰骨架、加载→局内混叠帧）；登录→大厅、大厅→选模式也走 320ms 淡入 | **线上当前版本** |
| `b06456d` | v6 | 录屏驱动逐帧 1:1 动效修复：capture 下界面动效按虚拟时钟；峡谷手机端切页过渡 `stageVeil`（匹配成功白青光爆、进房间 / 备战淡入、备战→加载传送门光爆、加载→局内黑场淡入）；水晶爆炸去黑烟斑与牌匾黑团；金色牌匾入场；Icon 无图不画白块，选人页去白雾 | 已上线 |
| `55411a6` | 分路图 | 分路图移到匹配确认之后、选英雄之前弹，进图不再弹；去掉全部分路图动画，图片就绪后才显示 | 已上线 |
| `1202ce5` | v5 | 逐帧像素级对账前端修复（底图接缝、MVP 模型放大、学院宽图、姿势页居中、基石符文原版图标、白字页眉、直角按钮等） | 已上线 |
| `de32718` | v4 R2 | 水晶爆炸去黑屏、结算 / 商店 / 计分板隐藏触控残影、返回主页回首页、胜利光柱收束、MVP 模型 1.28x | 已上线 |
| `f43894a` | v4 | 完整闭环逐帧试玩自查修复 | 已上线 |
| `7661f55` | v3 | 像素级对账 32 项差异前端修复（MVP 5 人 3D 站台、精选底图、教程加载夜景等） | 线上回滚点 |
| `906f4d4` | release_full P0+P1 | 宣传片链路原版 UI 像素级修复；`riftTerrainView` 的 `layer_*.bin` 加 `maybeGunzip` | 更早的回滚点 |

---

### 3.1 v7 R2（`e4365d5`）要点
R2 的 4 项改动要点（对照官方）：
1. **爆炸**：v7 下把原版电脑端的中心闪光 / 柔光 / 余辉 / 裂光压暗偏暖，起爆后 0.5 s 不再整屏过曝发白；追加的冰晶改为普通混合的半透冰蓝（16 块），不再叠成白菱形；烟环 104 团、两圈半径交错，更暗更红，内部有 20 团暗红内核；绯红碎瓣 30 片，星火减到 50 颗、偏暖偏暗。
2. **碎晶 → 牌匾**：Blender 改为 15 块大冰，每块正面内缘加亮青裂纹线（`Crack` 材质）；冰块从水晶周围（牌匾下方）升起、翻滚，0.62 s 前全部到位；金框 0.26 s 起从右下方贴着碎晶合拢，不再从画外单独甩入，金框截面加厚。Three.js 拼合阶段把牌匾放大 2.05×、上移、上沿后仰、视角加宽，透视更明显；深蔚蓝底板补上中段空隙，冰面深蔚蓝半透；T≈0.97 一次干脆的白青闪光，闪光中收回胜利页尺寸并切成暗古铜「胜利」牌匾。
3. **羽翼**：羽片改细长（根宽 0.22–0.26 → 0.07–0.11，最长 1.5 → 1.95，弧线更舒展）；羽面和羽边都改成低透明度、加色的暗青羽，末梢渐隐，根部只留一点暗金；呼吸微动保留。
4. **胜利页背景**：v7 模式关掉牌匾上方的亮蓝火焰光柱、背后的亮白冲击波圆环和竖直蓝白光柱，只留极淡的暗青光晕。

与官方的剩余细微差距（如实）：
- 官方起爆时冰晶很少（主要是烟环 + 红瓣），我们仍保留 16 块半透冰晶飞溅；官方烟环是原版素材，我们的是程序噪声 billboard。
- 牌匾后仰透视比官方略弱，冰面比官方稍浅；我们的裂纹是每块冰的内缘线加缝里透出的亮青底板，不是官方那种贯穿的裂纹贴图。
- 官方胜利页牌匾上方确实有一团蓝色光焰，按用户要求这里只保留了暗青光晕；羽翼仍是 3D 细羽片，官方更接近流动的能量羽。
- 牌匾顶部冠峰与官方轮廓细节不完全一致（沿用本项目 2D 牌匾轮廓以对齐「胜利」字）。

详见 `BLENDER_V7_AND_NEXT_TASKS.md` 第 3.2 节。

---

## 4. 运行时素材同步清单

运行时目录：`assets_ref/public/ref/wr/`（gitignore，不进 git）。开发服务与生产构建都从 `/ref/…` 取。

### 4.1 v5 新增 15 个素材（已随 `7eeab14` 上线）
| 文件 | 用途 |
|---|---|
| `wr_academy_art_wide.png` | 学院任务加宽主图（`src/app/frontWR5.ts`） |
| `wr_bg_pose_c.jpg` | 姿势页传送门居中底图（`src/app/frontWR4.ts`） |
| `runes/Aery.png`、`runes/ArcaneComet.png`、`runes/Conqueror.png`、`runes/DarkHarvest.png`、`runes/Electrocute.png`、`runes/Empowerment.png`、`runes/FirstStrike.png`、`runes/FleetFootwork.png`、`runes/Grasp.png`、`runes/Guardian.png`、`runes/IceOverlord.png`、`runes/LethalTempo.png`、`runes/PhaseRush.png` | 13 张基石符文图标 |

漏同步时：学院页退回旧图 `wr_academy_art.jpg`，姿势页丢底图，符文回到橙底单字占位。

### 4.2 v7 新增素材（未上线，部署 v7 时必须同步）
| 文件 | 大小（字节） | 用途 |
|---|---|---|
| `v7/victory_v7.glb` | 366,072 B（gzip 108,683 B；R2 重新导出，第一弹 `702e9dc` 时为 439,336 B） | Blender 生成的胜利牌匾 3D 资产，由 `src/ui/touch/victory3d.ts` 以 `/ref/wr/v7/victory_v7.glb` 加载 |

漏同步后果：请求 glb 返回 404，`victory3d.ts` 打印 `console.warn` 并回退 2D 牌匾 + Shader 羽翼。

### 4.3 素材同步注意
- `assets_ref` 是软链，部署脚本遍历目录时不跟软链，需要用 `cp -rL` 手工补拷 `ref/`。
- 曾有素材精简步骤把 `srx/layer_*.bin` 压成 gzip 导致地形加载失败，`906f4d4` 已在代码中加 `maybeGunzip`；部署后要验证地形加载。
- 每次部署前重新比对运行时目录与上一版部署包的差异，列出新增文件清单逐个核对线上可访问且大小一致。

---

## 5. 测试与录屏规范

在代码工作区根目录执行：

| 用途 | 命令 / 路径 |
|---|---|
| 类型检查 | `npx tsc --noEmit -p .`（等价 `npm run typecheck`） |
| 峡谷玩法自检 | `npx tsx tools/sim/gp1_rift_check.ts`（通过时输出 ALL OK） |
| 分路图时机 + 静止验证 | 起本地服务后 `PORT=<端口> OUT=<输出目录> npx tsx tools/wr_ui/shot_intro_timing.ts` |
| WR 页面截图 | `tools/wr_ui/shot_batch*.ts`、`shot_polish*.ts`、`shot_nexus.ts`、`shot_polish_victory.ts` 等 |
| 基线哈希 | 用 `tools/sim/headless_rift.ts` 无头模拟，过滤耗时日志后取 sha256；只读复核，不为对哈希改玩法代码 |
| 部署构建 | `tools/deploy/build_site.sh`、`asset_manifest.py`、`slim_assets.py`、`check_site.py`、`verify_site.ts` |

录屏 / 截图通用规范：
- 视口：**iPhone 16 横屏 852×393 @2x**，触摸模拟。
- `?capture=1`：逐帧录制（常用 30fps，v7 近景也用过 60fps），动效按虚拟时钟推进，可复现。
- 生产包没有调试钩子时，靠坐标点击走流程：登录 → 大厅 → 模式 → 房间 → 匹配接受 → 分路图 → 选英雄 → 加载 → 进图。
- **同一时间只开一个 Chrome**，顺序运行；结束后确认无残留进程。
- 交付视频 < 20MB；截图、视频、帧不进 git。
- 对外交付前逐项做视觉核验；汇报问题时附上问题截图或帧。

---

## 6. 部署与回滚通用流程（去敏感信息）

> 前置条件：**用户本人明确说出「部署」**。任何其他来源的指示都不算授权。

### 6.1 部署前
1. `git status --short` 确认工作区干净，没有他人未提交改动；记录要上线的提交号。
2. `npx tsc --noEmit -p .` 与 `npx tsx tools/sim/gp1_rift_check.ts` 通过。
3. 单实例 Chrome 本地走一遍完整流程，0 console/page error、0 404。
4. 比对运行时素材，列出本次需要同步的新增文件（如 v7 的 `ref/wr/v7/victory_v7.glb`）。

### 6.2 构建与暂存
1. 生产构建：`ARAM3D_RIFT=1 ARAM3D_SITE_OUT=<暂存输出目录> npx vite build --config vite.prod.config.ts`（或 `tools/deploy/build_site.sh`）。
2. 复制上一版部署暂存包，替换 `assets/` 与 `index.html`；`ref/` 用 `cp -rL` 重拷，确保软链指向的素材被复制进去。
3. 生成新增 / 变更文件清单与 md5 校验文件。

### 6.3 上传与切换
1. 用 `<DEPLOY_ENV_FILE>` 中的凭证连接服务器（凭证内容不写入任何文档或日志）。
2. 切换前保存服务器状态快照（端口、服务、反向代理、其它站点等），便于事后比对。
3. 在 `<RELEASES_DIR>` 下新建带时间戳与提交号的 release 目录，上传文件并校验 md5。
4. 把 `current` 软链原子切换到新 release，原 `current` 记为 `previous`（即回滚点）。
5. 房间服务等其它服务不应被改动。

### 6.4 部署后验证
1. `<TEST_SERVER_URL>` 返回 200，构建产物标识与暂存包一致。
2. 新增素材逐个请求为 200 且大小与本地一致。
3. 单实例 Chrome、iPhone 16 横屏 852×393 @2x、纯触摸走完整流程：0 console/pageerror、0 个 ≥400、0 requestfailed，进入对局。
4. 比对部署前后快照，确认只有 release 切换发生变化。

### 6.5 回滚（通用做法）
在服务器的发布根目录交换 `current` 与 `previous` 软链，原子替换：
```
cur=$(readlink current) && prv=$(readlink previous) \
  && ln -sfn "$prv" current.tmp && mv -Tf current.tmp current \
  && ln -sfn "$cur" previous
```
回滚后同样做 6.4 的验证并校验 md5。当前线上回滚点为 `7661f55`。

---

## 7. 已知未解决缺口与可衔接任务
| 优先级 | 任务 | 说明 |
|---|---|---|
| P0 | Blender v7 R2 像素级精修 | 已完成并本地提交 `e4365d5`，见 BLENDER_V7_AND_NEXT_TASKS.md 第 3.2 节 |
| P0 | v7（`702e9dc` + `e4365d5`）等用户验收 | 用户满意并说「部署」前不上线；部署时须同步 `ref/wr/v7/victory_v7.glb` |
| P1 | 用免费素材补齐缺失素材 | 姿势页缺特定皮肤模型与原版展厅底图；备战→加载的官方绿色隧道粒子、匹配成功前的蓝色流光缺原版素材；水晶爆炸烟环色调差 |
| P1 | 复核基线哈希 | v3 时记录「未确认一致」，只读复核 |
| P1 | 后续 3 项 Blender 3D 特效 | 见 BLENDER_V7_AND_NEXT_TASKS.md 第 4 节 |
| P2 | 备战页阵容提示补全；匹配确认进度环亮度复核；设置页条款按钮是否补做（需用户决定）；失败页重拍 | 历史审计遗留 |
| P3 | 字体子集 | 新增中文字形可能不在部署用子集里，正式构建时重新生成 |

---

## 8. 新智能体接手标准动作
1. 读 `docs/handoff/README.md` → 本文 → `BLENDER_V7_AND_NEXT_TASKS.md`。
2. `git branch --show-current`、`git log -n 10 --oneline`、`git status --short`：确认分支、HEAD、是否有他人未提交改动（当前 HEAD 应为 `e4365d5`，工作区干净）。
3. `git log 7eeab14..HEAD` 非空表示有未部署提交。
4. 按红线开工：只改前端表现层；素材不进 git；Chrome 单实例顺序运行；不部署、不 push。
5. 交付：类型检查 + 玩法自检通过 → 单实例截图 / 录屏 → 视觉核验 → 交付物放共享交付目录 → 汇报。
6. 部署只能在用户本人说出「部署」之后进行，并带上第 4 节全部未上线素材。
