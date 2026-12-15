# wrfx 第七轮（全程离线，没有占锁、没有开 Chrome）

分支 gap/vfx_ingame。**本轮所有改动都没有真实渲染复核**——按「每次改动后必须真实对局 E2E」的要求，下一次占锁（segR7.sh）跑完之前一律只算「已改，未验证」。

## 1. 艾希 R 拖尾回归（P1）
- 代码里确认：不是单个参数。第六轮把 trail_geo_calib 1.67→1.32 缩窄了青色边缘；而 RiftCombatFx 通用弹道丝带（riftVfx/combatFx.ts，白色热芯，第五/六轮完全相同）盖在拖尾中央，把 measure_cap 的青色掩膜（v>0.6、s>0.25、色相 170–225，取最大连通域）从中间切开，只剩一条边缘被计入 → 量到 0.25（非线性）。
- 改动：combatFx 增加 skipProj 钩子，gameApp 接上 skipProj = p => wrfx.owns(p)，wrfx 自己拥有的艾希 R 弹道不再画通用白芯丝带；trail_alpha 0.34→0.5 补亮度。trail_geo_calib 保持 1.32（审片：肉眼已接近官方，不再整体放宽回 r5 的 1.43H；目标 0.9–1.1H）。
- 命中：impact_quad_calib 3.98→4.11（半径 1.89H→约 2.0H，由 r5/r6 两点线性插值，推断）；impact_add_gain 0.15→0.10；hitmist_rgb 205,232,250→170,220,250（让命中色往 150,228,252 靠，r6 量到 199,248,252）。
- 命中霜雾（审片：几乎没有）：hitmist_n 10→24，alpha 0.75→0.9，size_over_h 1.1→1.5，spread_over_h 0.9→1.0，ms 900→1400。雾面片现在带 mask 0.55 软圆形遮罩。

## 2. 回城到达（P2）
- 原因：不是缺素材。recallFx 的 hideFx 在 wrfx 开启时把原版 home 和 arrive 两套粒子**一起**隐掉，日志里的 ok:false 就是这个故意的隐藏（第六轮已关 Effekseer Light，原版 teleportarrive 也一起被隐）。
- 改动：recallFx 新增 hideArrive=false，hideFx 只隐 home/引导部分，到达播原版 Shared/Particles/teleportarrive（颜色来自 wad color_bluefade 蓝渐变）。
- 兜底（URL 参数 ?wrarrive=wr）：wrfx 用 wad 贴图重建的蓝白到达闪光（地面脉冲环 60→120、地面柔光 350、Skybeam 150×1900 宽度曲线、Skylight 190）；?wrarrive=off 全关。尺寸/曲线来自 wad，**颜色、压缩系数、透明度是「非 wad 读数」（推断）**，都在 recall.json 的 arrive_* 里，逐条带 src。
- **审片提到的 0:13–0:14 黄绿大圆盘没有定位**：它不来自原版到达（r6 里被隐）、不来自 Efk Light（已关）；r5/r6/before 里 f266–280 都有同样的淡色底，疑似场景/地面光照或 wrfx 自己的 ground 层（ground_rgb 40,130,220 加色叠在绿草地上）。segR7 里 vfx_ingame.ts 现在每帧记录活着的 svfx 系统（trace[].sv）和 Effekseer 活着数量（efkLive），拿到录屏后直接按帧对出是哪一层，不需要再占锁二分。

## 3. 塔爆烟与碎片（P3）
- 直边三角雾的根因：图集 2×2 的 cellQuad(0,0.5) 跨过格线（UV 越界到相邻格），再加面片本身是方的，被裁出直边。改成四个正确格子（ATLAS_CELLS）+ 面片局部坐标的软圆形遮罩（mats.ts mask，参数 dust_mask 0.55）。
- 碎片「纯白灰块」的根因：fxMat 之前只用贴图 alpha，不用贴图 RGB。新增 texCol（贴图 RGB 参与着色），碎石层/烟层都打开；白色加色三角层 debris_alpha 0.9→0.5、debris_fill 0.28→0.12，debris_rgb 150,140,125→210,195,170，debris_tex_alpha 0.85→0.95。保留第五轮的三角碎片。
- 更密更久：dust_n 14→28，dust_alpha 0.7→0.95，dust2_alpha 0.45→0.7，dust_ms 1800→2800，dust_size_over_h 0.7→0.9，dust_rgb 120,118,112→190,185,175，dust2_rgb 170,190,205→200,215,230。
- 未排除：原版 svfx Shatter_03（DarkDustring/LightBlueDust/Rubble）不在 wrfx 隐藏范围内，白块/三角有可能是它。segR7 的 trace.sv 会列出塔爆时活着的 svfx 系统。

## 4. 护盾（P4）
- screen_calib 1.1850→1.0973（实测外缘 1.041H，目标 0.964H，按 1.185×0.964/1.041 缩放）。
- 边缘色 rim_rgb 214,196,130→222,170,70（r6 量到 213,223,178 偏绿白：加色叠在绿草上；目标 187,173,109，金色往 G/B 下拉）；rim_alpha 1→1.25（审片：缺亮金边光）；inner_alpha 0.12→0.06（审片：偏棕偏暗）。

## 5. E2E 站点缺 Effekseer 运行时（P5）
- 原因：vite 生产配置 publicDir=false，/vfx/efk/ 不会被打进包，第六轮站点漏拷。
- tools/wrfx/assemble_e2e_site.sh：构建（E2E_HOOKS=1 ARAM3D_RIFT=1）→ 硬链接 riot/riot_m512/local/ref → 拷 vfx/efk → 跑检查；tools/wrfx/check_site_assets.py（原 check_site_textures.py）文末新增 Effekseer 检查：effekseer.min.js、effekseer.wasm、efkFx.ts 里引用的所有 .efkefc、fx/Parts、fx/Texture。自测：r6 站点报缺 8 项；补拷 vfx/efk 后缺 0。

## 6. turretfront 能否验证「塔前单位的遮挡」（P6，只是方案）
现状：第五/六轮把玩家放在塔后方（T.z+200）。屏幕上塔核心在身体上方，塔前（靠镜头一侧，T.z−）的单位头顶只有约 180 高，在屏幕上落在核心下方，几乎不会和核心重叠，所以现有场景验证不了「塔前单位挡住特效」。
方案：新场景 turretocc，用相机射线反算站位——取核心世界点 C（高度约 300–600），沿 相机→C 的射线，在高度约 100（单位胸口）处取其地面投影点作为站位，单位就同时处在镜头与核心之间且屏幕上盖住核心中心；放一个高体积的己方单位（英雄/小兵）。两次录制（wrfx 开 / 关，或仅关核心层）逐像素差分，期望：单位轮廓内像素基本一致（特效被单位遮挡），轮廓外有爆炸；若单位轮廓内也有塔核颜色，说明该层 depthTest 关了（现在 fxMat 的 beam/light 层是 depthTest:false，是否需要保留要逐层判定）。预计 10–15 s 录制，可放进下一次时隙；这里不写代码因为没法离线验证相机 API。

## 自测
- npx tsc --noEmit -p .：0 错误。
- npx tsx tools/sim/combatfx_ribbon_check.ts：ALL OK（3 项 PASS）。
- python3 tools/wrfx/check_params.py（新）：代码引用的 172 个时间线参数都存在、175 个参数全带 src，问题 0。
- check_site_assets.py：补拷 vfx/efk 的站点 MISSING 0、Effekseer 缺 0；未补拷的 r6 站点正确报缺 8 项。
- 行尾注释吞代码扫描（tools/lint/trailingCommentCode，临时拷入后已删）：我改的文件 0 命中；全仓 3 处未白名单命中都是别人的文件（src/app/frontWR5.ts:380、src/ui/touch/mobileHud.ts:97、src/ui/touch/wrStyle.ts:402），未动。

## 占锁方案
- 锁外先做（我已做 / 见最终报告）：E2E 树合并本分支 → assemble_e2e_site.sh 重建 /workspace/vfx_ingame_e2e_site_r7。
- 一次时隙命令：flock -w 900 /workspace/share/aram3d/chrome.lock timeout --kill-after=5 475 bash /tmp/vfx_ingame/segR7.sh（副本 tools/wrfx/segR7.sh）。≤475s：阿狸 Q 复录（≤40s）→ asheR / shield / recall(原版到达) / turret / recall(?wrarrive=wr，目录后缀 _wr) / turretfront（总预算 CAP−150s，每段 ≤100s）→ 艾希 E2E（剩余时间，>30s 才跑）。录屏输出 /tmp/vfx_r7cap（不覆盖 r6），E2E 输出 round7/e2e。
- 拿到录屏后（锁外）：measure_cap.py 量化 → compose.py 对比 → 按 trace.sv 定位黄绿圆盘和塔爆白块/三角。


---
# 第七轮 实测结果（占锁录制后追加）

## 占锁时间（北京时间）
- 排队 2026-12-15 09:29:26（flock -w 5400，超时线 10:59:26）；**取锁 10:18:10，释放 10:25:10**（segR7.sh 用时 420s，rc=0）。
- 退出清理：本脚本之外新增的 chrome 残留 0，端口 4275/4276 已释放。
- 实际跑了：阿狸 Q 复录 → asheR → shield → recall（原版到达）→ turret → recall（?wrarrive=wr）→ 艾希 E2E。**turretocc / turretfront / asheR(?wrskipribbon=1) 因时间预算不足被跳过（el=294s，E2E 预留 150s），未录。**

## 量化对比（measure_cap.py，同 r6 口径；r6 数据 = 复算，含新增「青+白掩膜」拖尾宽）
| 指标 | 官方 | r6 | r7 |
|---|---|---|---|
| 拖尾宽/身高（青色掩膜，旧口径） | 1.13 | 0.25 | 0.57 |
| 拖尾宽/身高（青+白掩膜，去白芯影响） | 1.13 | 0.98 | 1.02 |
| 拖尾长/身高 | 3.35 | 2.93（青+白 3.33） | 3.40 |
| 命中等效半径/身高 | 2.0 | 1.89 | 1.90 |
| 命中颜色 RGB | 150,228,252 | 199,248,252 | 199,247,253 |
| 命中 峰值→消散 | 383 ms | 300 | 500 |
| 护盾外缘半径/身高（只算队友盾） | 0.964 | 1.041 | 0.977 |
| 护盾外缘颜色（只算队友盾） | 187,173,109 | 213,223,178 | 227,220,170 |
| 回城环外径/血条宽 | 0.968 | 0.929 | 0.929 |
| 回城环颜色 | 118,245,251 | 177,255,251 | 177,255,251 |
| 塔核颜色 / 像素 | 115,222,243 | 111,233,253 / 460 | 同 r6（未动） |
（r6 的「护盾 1.49 / 弹出 2266 ms」是旧口径把拉克丝自己的盾算进去了；上表用 ally_only。）

## 艾希 R
- 结论：**r6 的 0.25 是量法问题**，不是回归：青+白掩膜量 r6 = 0.98H（官方 1.13H）。所以 r7 默认**不跳过**通用丝带（?wrskipribbon=1 才跳），trail_alpha 回 0.34，trail_geo_calib 1.32→1.4 → 实测 1.02H、长 3.40H（官方 3.35H）。
- 命中半径 1.89→1.90H（几乎没动，impact_quad_calib 4.11 的效果被命中冰雾/辉光盖住）；命中颜色仍偏白 199,247,253（目标 150,228,252）→ **未达标**。
- 霜雾：24 团、1.4 s，目测明显比 r6 厚（review/asheR_frostmist_*）。
- E2E：casts 20 / release 20 / hit 20 / hitFlash 20，errFramesMax 0，页面错误 0，checks 空；站点日志 404 数 0，effekseer 运行时已被请求且命中。**20/20。**（fps 5.7 是 swiftshader 软渲染 E2E 的固有帧率。）

## 回城到达与「黄绿大圆盘」定位
- 原版 teleportarrive 现在 ok:true，trace.sv 显示 f261 起 teleportarrive 5–6 个发射器在场；录屏里是**青蓝色**（wad color_bluefade 起效），不再是 before 里的黄绿色粗光柱。?wrarrive=wr 重建版也能出（arrives=1），较淡。
- 黄绿大圆盘：逐帧统计黄绿像素占比（去 HUD）——f240 = 0.04%，f262 = 0.04%，**f266（传送落地、镜头切到基地）四种模式（before / r6 / r7 / r7_wr）全是 4.5%**，之后 before 8–11%、r6 6–9%、r7 4.5–8%。即：它在传送落地那一帧随镜头切到基地出现，与 wrfx 无关，是基地台地地形的苔绿色（以及 before 里原版黄绿色到达光柱）。r7 因到达改成蓝色，黄绿占比 f274 从 6.2%→4.8%，f278 5.8%→4.5%。同时 trace.sv 里恒在场的 Thresh_Base_Idle_Ground（3 发射器）是场景里被钉在基地的其他英雄的待机地面特效，也可能参与（未隔离验证，推断）。
- 未达标/未验证：回城环颜色 177,255,251（目标 118,245,251）偏白，这轮没动。

## 塔爆
- 软圆遮罩 + 四个正确图集格：r6 里 f66 的大直边三角形烟（review/turret_smoke_debris_*）在 r7 变成柔和灰烟云，f66 / f90 更浓更久（dust_ms 2.8s）。
- **白色/黄色方块的来源已定位**：trace.sv 显示塔被摧毁后 f45–f147 原版 HA_AP_Order_Turret_Shatter_03_Right（3–8 发射器）一直在场，没被 wrfx 隐藏；改前（?wrfx=0）录屏的 f52/f56/f66 同样出现白色/黄色方块，所以它们是原版 Shatter_03 的无贴图碎片，不是 wrfx 的三角碎片（r7 里剩下的白色小三角 = 第五轮保留的 wrfx 三角碎片，橙色三角 = 原版）。f48 左侧淡色斜带也是改前就有的原版特效。
- **离线修复（已提交，未录屏）**：StructureVfx 新增 skipSystem 钩子，wrfx 开着时跳过 /Turret_Shatter_03/（?wrshatter=keep 恢复原版）。需要下个时隙重录 turret 验证。

## 护盾
- 外缘 1.041→0.977H（官方 0.964H）✔；颜色 213,223,178→227,220,170，仍偏亮偏白（官方 187,173,109）**未达标**，目测金色边在（review/shield_zoom_r6_r7），亮金光晕不足。

## 阿狸 Q 首帧
- r7 复录：前 10 帧最大白色连通块范围 10 px（无长光束）；整段最大 78 px（正常弹体辉光）。对照 r6 录屏同位置 f7 出现过 228 px 的白色长条。截图 review/ahri_q_first_frames_r7.png。

## 产出路径
- 对比视频（4.3 MB，49 s，官方｜r6｜r7，回城段加 r7_wr 共 4 栏）：round7/ingame_compare_all_r7.mp4；分段 round7/video/cmp_{asheR,shield,recall,turret}_r7.mp4。
- 关键帧 round7/review/*_r6_r7.png（含 zoom 版）、ahri_q_first_frames_r7.png；E2E round7/e2e/；量化 round7/cap_measure_r7.json、cap_measure_r6_wc.json。
- 录屏原图 /tmp/vfx_r7cap（asheR_after、shield_after、recall_after、recall_after_wr、turret_after + 各 .json，含 trace.sv）。

## 下一个时隙（segR8.sh）
turret（验证跳过 Shatter_03）→ turretocc（塔前单位遮挡）→ turretfront → 艾希 E2E；约 330 s。命令：flock -w 5400 /workspace/share/aram3d/chrome.lock timeout --kill-after=5 475 bash /tmp/vfx_ingame/segR8.sh
仍低于目标：命中颜色偏白；护盾边颜色偏亮；回城环颜色偏白；命中半径 1.90（目标 2.0）；塔前遮挡未验证。
