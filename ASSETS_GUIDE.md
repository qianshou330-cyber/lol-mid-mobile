# 素材对接与原版资源替换指南 (`ASSETS_GUIDE.md`)

本项目内置**多源零报错资源加载管线**，所有静态路径均采用相对路径 `./assets/...` 且已在 `vite.config.ts` 配置 `base: './'`，可直接打包部署到 **GitHub Pages**。

---

## 一、开箱即用的资源加载优先级

### 1. 3D 英雄与地图模型（三级优先级，严格按需加载）
1. **最高优先 — 本机解包 `.glb`（放入 `public/assets/models/`）**
   - 英雄覆盖路径：
     - `public/assets/models/yasuo.glb`（亚索）
     - `public/assets/models/yasuo_project.glb`（**原计划：风 亚索专属皮肤插槽**，在选人界面下拉切换！）
     - `public/assets/models/lee_sin.glb`（盲僧）
     - `public/assets/models/ezreal.glb`（伊泽瑞尔）
     - `public/assets/models/garen.glb`（盖伦）
     - `public/assets/models/annie.glb`（安妮）
     - `public/assets/models/lux.glb`（拉克丝）
     - `public/assets/models/zed.glb`（劫）
     - `public/assets/models/riven.glb`（锐雯）
     - `public/assets/models/darius.glb`（诺克萨斯之手）
     - `public/assets/models/vayne.glb`（薇恩）
   - 地图覆盖路径：
     - `public/assets/models/map_mid.glb`（召唤师峡谷中路地形）
     - `public/assets/models/map_aram.glb`（嚎哭深渊大乱斗原版地图，在选人界面切至“大乱斗”生效）
2. **第二优先 — 官方自托管世界模型、贴图与英雄骨骼（全自动一键同步，无需本地客户端）**
   - **10 位英雄真实 3D 模型与骨骼动画**（`public/assets/lol_models/`，`.lmesh` + `.lanim` + `.png`）：
     ```bash
     npm run sync-models
     ```
   - **官方小兵（含炮车）、现代 SRX/大乱斗多阶段破损防御塔、塔顶魔晶、泉水方尖碑、提伯斯、魄罗彩蛋、SRX/大乱斗手绘地形与小地图、10 英雄官方 VFX 粒子贴图、HUD/小地图图标与英雄标志性音效/中文语音**（来自 CommunityDragon 官方解包源，已自动压缩打包为轻量 `.glb` / WebP / OGG）：
     - 小兵 & 炮车 & 提伯斯 & 魄罗：`public/assets/world/minion_{blue,red}_{melee,caster,siege}.glb`、`tibbers.glb`、`poro.glb`
     - 现代 SRX / 嚎哭深渊防御塔、塔顶魔晶与泉水方尖碑：`turret_{blue,red,aram}_{base,stage1,stage2,rubble}.glb`、`turret_crystal_{blue,red}.glb`、`fountain_{blue,red}.glb`
     - 召唤师峡谷 SRX / 嚎哭深渊地图与官方小地图：`public/assets/world/map/*.webp`（含 `sr_minimap.webp`、`aram_minimap.webp`）
     - 10 英雄官方 Riot VFX 特效贴图：`public/assets/vfx/<hero>/*.webp`
     - 官方被动 / 多段重施 / 回城 / 普攻 / 小地图防御塔图标：`public/assets/ui/passives/*.png`、`public/assets/ui/skills/*.png`、`public/assets/ui/minimap/tower.png`
     - 10 位英雄官方标志性大招 SFX 与中文击杀/退场语音：`public/assets/audio/sfx/hero_<id>.ogg`、`public/assets/audio/vo/<id>_ban.ogg`
     ```bash
     npm run sync-world
     ```
3. **离线兜底 — 程序化 3D 模型与零报错降级**
   - 无网络或模型缺失时自动平滑降级，零报错运行。

---

### 2. 2D 图标、立绘与语音/音效
- **本地优先路径**（可直接手动覆盖或通过脚本一键拉取）：
  - 英雄头像：`public/assets/ui/champions/<id>.png`
  - 英雄立绘：`public/assets/ui/splash/<id>.jpg`
  - 技能图标（含动态多段重施、回城、普攻）：`public/assets/ui/skills/<id>_q.png`（及 `yasuo_q3.png`、`lee_sin_q2.png`、`zed_w2.png`、`recall.png`、`attack.png` 等）
  - 被动技能图标：`public/assets/ui/passives/<id>_passive.png`
  - 小地图防御塔图标：`public/assets/ui/minimap/tower.png`
  - 装备图标：`public/assets/ui/items/<itemId>.png`
  - 中文选人/击杀退场语音：`public/assets/audio/vo/<id>_choose.ogg`、`public/assets/audio/vo/<id>_ban.ogg`
  - 局内英雄标志性大招与技能音效：`public/assets/audio/sfx/hero_<id>.ogg` 及自定义覆盖 `<sfxName>.ogg` / `.mp3`
- **一键将 Riot Data Dragon 图标 + 国服立绘 + CommunityDragon 中文选人语音固化到本地**：
  ```bash
  npm run sync-assets
  ```

---

## 二、从本机《英雄联盟》客户端提取 `.glb` 与音效流程

参考工具链：**`CommunityDragon/CDTB`** / **`Obsidian`** + **`lol2gltf`**

1. **提取大乱斗地图 / 原计划亚索模型**：
   - 使用 **Obsidian** 打开本地客户端 `Game/DATA/FINAL/Champions/Yasuo.wad.client`（或 `Maps/Shipping/Map12.wad.client` 嚎哭深渊大乱斗）。
   - 提取目标皮肤的 `.skn`、`.skl`、对应 `.tex`/`.dds` 贴图和 `animations/` 目录下的 `.anm` 动作文件。
   - 使用 `lol2gltf` 导出为单个 `.glb` 文件：
     ```bash
     lol2gltf skn2gltf -m yasuo_skin02.skn -k yasuo_skin02.skl -a animations/ -o public/assets/models/yasuo_project.glb
     ```
2. **模型朝向与骨骼动画自动校验**：
   - 将 `.glb` 放入 `public/assets/models/` 并刷新页面后，打开浏览器 DevTools 控制台：
     - `ModelLoader` 会自动把模型按包围盒归一化至标准身高（`targetHeight`，约 1.95 单位）并贴地对齐；
     - 控制台会自动分组打印 `[ModelLoader] 动画轨道数` 与所有真实 `AnimationClip` 名称，以及 `[AnimationController] 模糊动作映射结果`。
   - 如果某个解包模型正面朝反或动作名较特殊，只需微调 `src/heroes/heroRegistry.ts` 中对应英雄的 `modelYawOffset`（如设为 `Math.PI`）或 `animationMap` 候选词数组即可。
3. **本机客户端音效提取**：
   - 参考 `CommunityDragon/CDTB` 解析客户端 `.wpk`/`.bnk` Wwise 音频包，转为 `.ogg` 或 `.mp3` 放入 `public/assets/audio/sfx/` 即可自动覆盖默认 Web Audio 合成音效。

---

## 三、一键打包与部署到 GitHub Pages

1. 本地打包验证：
   ```bash
   npm run build
   npm run preview
   ```
2. 推送至 GitHub 仓库的 `main` 或 `master` 分支，并在仓库 **Settings → Pages → Build and deployment → Source** 中选择 **GitHub Actions**，仓库内置的 `.github/workflows/deploy.yml` 将自动构建 `dist/` 并发布。
