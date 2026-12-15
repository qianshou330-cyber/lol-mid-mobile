> 注：本文写于 2026-12-13（截至 e4365d5），只作历史背景；最新状态见 [STATUS_20261215.md](./STATUS_20261215.md)。

# Blender v7 胜利演出与后续 3D 特效任务（公开脱敏版）

- 整理：德邦总管，2026-12-13（北京时间 UTC+8）
- 占位符：`<BLENDER_BIN>` = Blender 4.2 LTS 可执行文件（本机 `which blender` 为空时用完整路径）；`<WORKTREE>` = 代码工作区根目录。

---

## 1. Blender 4.2 无头建模 → GLB 管线规范

### 1.1 环境与生成命令
- Blender：4.2 LTS，无头模式运行；不需要 GPU。
- 生成脚本（已进 git）：`tools/blender/victory_v7.py`。
- 在仓库根目录运行，**输出路径写绝对路径**：

```bash
cd <WORKTREE>
<BLENDER_BIN> -b --factory-startup --python tools/blender/victory_v7.py -- $PWD/assets_ref/public/ref/wr/v7/victory_v7.glb
```

- 预览：可用 Cycles CPU 渲染若干帧 png 检查模型与动画。
- ⚠️ 坑：曾出现 Blender 生成进程空转 40 多分钟、占满 1 核的情况。运行后用 `pgrep -af blender` 确认没有残留；长时间不退出就检查脚本。
- 产物 `victory_v7.glb` 是运行时素材，放 `assets_ref/public/ref/wr/v7/`，**不进 git**。

### 1.2 脚本结构（`victory_v7.py`）
1. 读取命令行 `--` 之后的输出路径；清空场景（`read_factory_settings(use_empty=True)`）；场景 30 fps，帧范围 0–1.8 s；固定随机种子保证可复现。
2. 材质：按**名字**创建，Three.js 端按名字替换为自定义材质。
3. 轮廓：牌匾外轮廓直接取 `src/ui/touch/victoryFx.ts` 的 `PLATE`（1024×512 画布、中心 (512,280)、plateW 322），按比例换算到 3D，保证 3D 牌匾与 2D「胜利」字对齐。
4. 建模：
   - 金框：沿轮廓扫掠自定义截面（外圈鼓包 + 暗铜沟槽 + 内唇），另加冠峰、两侧尖刺、银青刃片、中央宝石、牌匾底板 `FieldBack`。
   - 碎晶：2D Voronoi 胞与牌匾面求交，逐块挤成多面体晶块，正面微隆起；节点名 `Shard_XX`，父节点 `Shards`。
   - 羽翼：两侧各 3 层弯曲羽片，外圈金边 + 内面羽面；节点 `WingL/WingR`、`FeatherL_XX/FeatherR_XX`。
5. 动画：单条场景动画，关键帧插值 BEZIER（AUTO_CLAMPED）；出现前的隐藏缩放用 CONSTANT 插值，避免「从 0 长出来」。
6. 导出：`export_scene.gltf`，GLB，`export_yup=True`，`export_animation_mode='SCENE'`，`export_frame_step=2`（按 15 fps 采样），带材质 / UV / 法线，不导出相机与灯光。

### 1.3 坐标与单位
- Blender 中在 XZ 平面建模（X 右、Z 上、−Y 朝镜头）；导出 glTF 后为 X 右、Y 上、+Z 朝镜头。
- 1 单位 = 胜利页 `unit`（100 px × 屏高 / 393）。

### 1.4 命名约定
| 类型 | 名字 |
|---|---|
| 材质 | `Gold`、`Bronze`、`Silver`、`FieldBack`、`Gem`、`Ice`、`Crack`（R2 新增）、`WingIce`、`WingRim` |
| 节点 | 根 `VictoryV7`，`Frame`、`Shards`、`Shard_XX`、`WingL/WingR`、`FeatherL_XX/FeatherR_XX` |

新资产沿用「材质按名字替换、节点按名字查找」的约定，名字写进脚本注释。

### 1.5 体积控制
单个 glb 目标几百 KB。第一弹 439,336 B（gzip 约 169 KB）；R2 为 366,072 B（gzip 108,683 B）。减面手段：轮廓采样点减半、倒角段数 2、羽片分段 10、动画降采样。

---

## 2. Three.js 加载与材质约束（沿用 v7 做法）
1. 用 `three/examples/jsm/loaders/GLTFLoader.js` 加载 `/ref/wr/v7/<name>.glb`，结果缓存为 Promise；失败时 `console.warn` 并回退旧的 2D / Shader 表现，不抛错。
2. **不新开 WebGL 上下文**：用独立 `THREE.Scene` + `PerspectiveCamera` 把 3D 画进离屏 `WebGLRenderTarget`（sRGB、4×MSAA、透明底），再用 UI 面片以预乘混合贴回 `UiLayer`（见 `src/ui/touch/victory3d.ts` 的 `Victory3DView`）。因此写进 RT 的半透明材质要按**预乘**输出。
3. 按 glb 内材质名字替换为自定义 ShaderMaterial / MeshStandardMaterial。
4. 动画用 `AnimationMixer`，设 `clipAction.time = T` 后 `mixer.update(0)` 定格。**不要用 `mixer.setTime`**：`LoopOnce` 播完会被暂停回 0 帧（v7 曾因此胜利页 1.2 s 后 3D 消失）。
5. 时间轴只由演出时间推导（录屏 `?capture=1` 虚拟时钟一致、可 seek），不依赖真实墙钟。
6. 加载期间计入 `ui.pending`，截图脚本的空闲等待会等它。
7. 呼吸 / 循环微动这类程序动画，作用在**额外套的枢轴节点**上；直接改被动画轨道控制的节点 quaternion 会累积漂移。
8. 运行时素材只放 `assets_ref/public/ref/wr/…`，不进 git；部署时随 `ref/` 用 `cp -rL` 同步。

---

## 3. v7 胜利演出

### 3.1 第一弹（本地提交 `702e9dc`，基于 `7eeab14`，未部署、未 push）
- 内容：
  - 水晶爆炸追加 WR 风格粒子：冲击波 + 暖棕红翻滚烟环 + 冰蓝碎晶 / 绯红碎瓣 / 星火飞溅。
  - 结束演出不再建电脑版横幅（去掉金牌匾前约 0.4 s 的蓝色横幅），改为冰蓝碎晶从水晶处喷出、旋转聚拢拼成牌匾面、金框入场定位。
  - 进胜利页后闪光 → 冰晶沉成深古铜底 → 「胜利」字浮现 → 3D 金蓝羽翼逐片展开并循环呼吸微动。
  - 胜利页保留中文「胜利」字、「继续」键与 0.62 透出压暗战局底板。
- 改动文件：修改 `src/app/gameApp.ts`、`src/ui/touch/riftEnd.ts`、`src/ui/touch/victoryFx.ts`；新增 `src/ui/touch/victory3d.ts`、`src/render/nexusBurstV7.ts`、`tools/blender/victory_v7.py`。未触碰 `src/game/`、`src/net/`、`workers/`。
- 开关：`?v7=0` 关闭 v7，回到 `7eeab14` 的电脑版横幅 + 2D 牌匾 + Shader 羽翼。失败页不受影响。
- 时间轴：峡谷胜利 `OUTRO_RIFT_V7 = { slowDur: 5.0, bannerDur: 0.4 }`；3D 时间轴 T = 0 碎晶喷出，T = 0.9（`V7_HANDOFF`）进胜利页，胜利页用 `T = 0.9 + VictoryFx.t` 接着走。
- 验证：类型检查 0 error；`gp1_rift_check` ALL OK；近景录屏 0 console/page error、0 404。
- 第一弹已知局限：
  - 起爆瞬间冰蓝碎晶受原版火球高光影响偏白；烟环是程序噪声 billboard。
  - 官方碎晶从爆炸四周升起、在屏幕中央汇成冰晶牌匾；第一弹碎晶从水晶处喷出后聚拢，金框从右侧甩入，轨迹不完全一致，拼合时有短暂空隙。
  - 3D 羽翼是金边 + 冰蓝羽面的立体羽片，官方更像细长半透明的能量光翎；胜利页背后白色冲击波圆环偏亮。
  - 牌匾顶部冠峰与官方轮廓细节不完全一致。

### 3.2 R2 像素级精修（**已完成并本地提交 `e4365d5`**）
- **R2 精修已完成并本地提交 `e4365d5`**（父提交 `702e9dc`，2026-12-13 15:40 北京时间；`tsc` 0 error，`gp1_rift_check` 128 项全通过；未部署、未 push，等用户验收）。
- 改动文件（5 个，+107 / −73）：`src/app/gameApp.ts`、`src/render/nexusBurstV7.ts`、`src/ui/touch/victory3d.ts`、`src/ui/touch/victoryFx.ts`、`tools/blender/victory_v7.py`。未触碰 `src/game/`、`src/net/`、`workers/`。
- `victory_v7.glb` 更新为 **366,072 B（gzip 108,683 B）**（第一弹时为 439,336 B）。第一弹的 glb 已被 R2 覆盖；要还原，可在 `702e9dc` 上重跑 `tools/blender/victory_v7.py`。
- 录屏验证：R2 终版 721 帧（60 fps，iPhone 16 横屏 852×393 @2x，单实例 Chrome），console/page error 0，404 为 0；与官方参考逐帧对照。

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

---

## 4. 排队的后续 3 项 Blender 3D 特效任务
前提：v7（第一弹 / R2）等用户验收。用户满意后按顺序做；每项都录近景视频 + 官方对比图放共享交付目录，只本地提交，用户说「部署」前不上线。

| 顺序 | 任务 | 官方参考 | 现状 / 接入点 | 建议做法 |
|---|---|---|---|---|
| ① | 备战 → 加载的 **3D 蓝光传送门环与绿色能量隧道** | WR 参考视频「加载过渡」；v6 对比图第 3 排 | 现为 `src/ui/touch/stageVeil.ts` 的传送门中心白青光爆近似 | Blender 做传送门环（多层旋转环 + 符文）与绿色能量隧道管（螺旋 UV 流动），导出 glb + 动画；Three.js 按第 2 节离屏渲染叠在转场层，隧道内壁用流动 UV + 加色 |
| ② | **MVP 5 人立体石台 / 脚下旋转符文阵 / 选人舞台光效** | 官方选人页、MVP 投票页参考图 | MVP 页在 `src/ui/touch/riftEnd.ts` 的 `vote()`（`VOTE_SLOTS`，离屏 3D 舞台）；选人 / 备战舞台 `src/app/wrStage3d.ts` | Blender 做石台底座、旋转符文阵圆盘（可平铺发光贴图）、背景能量光柱；注意 MVP 模型比例与站位不要被遮挡 |
| ③ | 局内 **3D 回城法阵 / 防御塔水晶发光核心 / 护盾球 / 大招弹道模型** | 官方对局录屏 | 局内特效在 `src/render/vfx/`、`src/render/nexusFx.ts` | Blender 建模导出 glb，接入世界 3D 场景（非 UI 层）；只改表现层，**不碰 `src/game/`** |

---

## 5. 接手检查清单
- [ ] `cd <WORKTREE> && git log -n 5 --oneline && git status --short`：确认 HEAD 为 `e4365d5`、工作区是否干净，以及是否有其他人的未提交改动；不要覆盖。
- [ ] `ls -la assets_ref/public/ref/wr/v7/`：确认 glb 存在且为 R2 版本（366,072 B）；缺失时按 1.1 重新生成。
- [ ] `npx tsc --noEmit -p .`
- [ ] `npx tsx tools/sim/gp1_rift_check.ts`（期望 ALL OK）
- [ ] 录屏 / 截图：iPhone 16 横屏 852×393 @2x，`?capture=1`；`?v7=0` 可录旧版对照。
- [ ] **Chrome 单实例顺序运行**；结束后 `pgrep -af chrome`、`pgrep -af blender` 确认无残留。
- [ ] 改动不触碰 `src/game/`、`src/net/`、`workers/`；截图、视频、glb 不进 git。
- [ ] 对照官方参考逐帧视觉核验后，本地提交并汇报。
- [ ] 部署只能在用户本人说「部署」后进行，并同步第 `PROJECT_HANDOFF.md` 第 4 节全部未上线素材（含 `ref/wr/v7/victory_v7.glb`）。
