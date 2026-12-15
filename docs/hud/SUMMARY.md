# 第 6 项 HUD 总结

程序2 在 `gap/p0` 上做的局内 HUD。逻辑在 `src/ui` 新文件里，`gameApp.ts` 只做挂接。UI 只读模拟状态。头顶血条 / 防御塔血条（`bars.ts`）和闪现（D 格）不归本线。已合进 master 的提交如下（均为 程序2）。

## 提交一览

| 提交 | 说明 |
|---|---|
| `a473fd4`（`a473fd4e1bbab74cb89a9ee768fc3aaed5792117`） | 第 1 批：原版技能栏（被动格、耗蓝、冷却遮罩、等级小格、提示框） |
| `1507593`（`1507593f5ffb3dbd209c92a0bbc11c713c8ab4cd`） | 第 2 批：原版外框和 Buff 栏 |
| `3aa275c`（`3aa275cc34bc9a866cfb99f426c79db33910740f`） | 第 3 批：原版目标框（选中 / 悬停） |
| `20f87cd`（`20f87cde1cfc3aa0f95c2b1240b6900e1ea6c4d7`） | 第 4 批顺手修：击杀公告不再压住目标框 |
| `f040efa`（`f040efaa91c8cf3888dd6a932f687198ca15844a`） | 第 4 批：原版左侧队友头像 |
| （本提交） | 收尾：技能栏光泽 / 闪光，队友大招流光，本总结 |

交付目录：`/workspace/share/aram3d/gaps/hud/`（`1_abilitybar`、`2_frame_buffs`、`3_target`、`4_allies`、`5_abilityatlas`）。本文件在仓库里是 `docs/hud/SUMMARY.md`，交付目录另放一份 `gaps/hud/SUMMARY.md`。

每批都跑过 tsc、26 项 check，大乱斗种子 1/2/3 与峡谷种子 1 的 stdout 哈希与基线一致，未改过：

| 局 | stdout sha256 |
|---|---|
| 大乱斗种子 1 | `b4b1ec971b8973bf85033f7a9abe1517d9270ac767b94095e9b6a46f460be21b` |
| 大乱斗种子 2 | `b2851885c2df99aac8d883be9b694f9c88dfebe4a281f43a1d4ff7ce934e0955` |
| 大乱斗种子 3 | `fc1734b46d26d22fee50ddddf93cddadf8453015bdf547cbb640963eaeebbf02` |
| 峡谷种子 1 | `c50282141a49c1e3a54e2eca8b69f393832c597125dcff9f70bd49227163dcf1` |

## 拉取记录

Riot 原版资源都不进 git，运行时不联网。流程与本地 wad 缓存相同：manifest 16.22（id `6EDAD6B3C9806CB9`）+ wadfetch，文件放 `.gap_assets/`。

### 第 1、2 批

没有从 CDN 新拉 chunk。技能栏和外框用的 `clarity_hudatlas.tex`、playerframe/uibase、`fonts.bin` 当时本地已经有（先前 HUD 工作落地在 `.gap_assets/`）。

### 第 3 批（目标框）

时间：2026-11-24 09:50:48 CST（北京时间）。只拉两个 chunk。明细 `gaps/hud/3_target/FETCH.json`。

| chunk | 文件 | 解出 sha256 见该批 README / FETCH |
|---|---|---|
| `B3BDA4B6720C9842` | targetframe/uibase | 压缩 3000 / 目标 2990 |
| `46B2864E3549A017` | gameplay.targetframe.bin | 压缩 1085 / 目标 1075 |

### 第 4 批（队友头像）

时间：2026-11-24 10:34:30 CST（北京时间）。只拉批准的 6 个 chunk。明细 `gaps/hud/4_allies/FETCH.json`。

| chunk | 解出路径 | 解出字节 | sha256 |
|---|---|---|---|
| `5C27F702DEF39D9C` | teamframes 场景（存成 `teamframes.scene`） | 244 | `4cd6bdfb731f04181cfb405b7ce328f50f995a4d7ab93b06c25b9070c11b320d` |
| `621B4E8426BA09B2` | teamframes/uibase | 24318 | `e508c1d85c3c6d17a6f2d446c71388afdc29ec12824371fc56654bd387f85720` |
| `49BB29FF344616D1` | teamframes/uiflipped | 349 | `1aebd208e6bb94a036efab8485835b92a69626e5c31222b4fa881701c5f620b7` |
| `5262584CFF10B7F4` | teamframes/uiframesonleft | 188 | `82ed0ae0701774c3f29f150e36d5a89c3360f69232a8bfa684846348c9d8960e` |
| `23DE5E0E9D37F70B` | gameplay.teamframes.bin | 16915 | `6caf030488cebe3b9c805cc8d809a8d3ab0f2a64a165265dc9648afed5a9c80f` |
| `42A944EC8295DF4F` | teamframes/atlas_0.tex | 65548 | `b1b641e45376664396cc62c029c7ebbb0f68628fe6c010df433268f004edc385` |

框、血条、大招底、死亡框走本地已有的 `clarity_hudatlas`。

### 收尾（光泽 / 闪光 / 大招流光）

时间：2026-11-24 11:18:19 CST（北京时间）。只拉 `assets/ux/lol/clarity_abilityatlas.tex` 对应的 2 个 chunk。明细 `gaps/hud/5_abilityatlas/FETCH.json`。

| chunk | 压缩 / 解压目标 |
|---|---|
| `4235E7B203B4F830` | 157267 / 157252 |
| `A75502DE4FDF2224` | 107900 / 107888 |

解出 tex 1048588 B，sha256 `0e7cbe8631dbde00c5a490f499166e3006a73a1b7f2c8364c94c948fad06b6a4`。这张图集没有再引用别的缺失文件。

## 缺口

分三类。未再从外网拉贴图，也没有自绘顶替。

### 不拉的（程序已决定，或已同意先不拉）

| 资源 | 说明 |
|---|---|
| `assets/ux/lol/statspanel_atlas.tex` | 第 3 批目标框属性和移速图标。只显示数字。 |
| `assets/ux/lol/perksatlas.tex` | 第 3 批目标框符文/特性图标。 |
| `assets/ux/lol/clarity_resourceatlas.tex` | 第 3 批部分资源条皮肤。法力蓝 / 能量黄走已有 hudatlas。 |
| `assets/ux/menu/voicepanelatlas.tex` | VoiceChatHalo。没有语音，不拉。 |
| `assets/ux/lol/objectivealignment_atlas.tex` | 目标投票图标。没有投票，不拉。 |
| teamframesreplay uibase（`128F8457D2394398`）和 `gameplay.teamframesreplay.bin`（`227956A02D17DD7A`） | 观战版队友栏，第 4 批不拉。 |
| lolemotes `uiteamframeonleft`（`B5EEBB1F1621B985`）、`uiflippedteamframeonleft`（`E8C88EA5D6FEF602`） | 表情，第 4 批不拉。 |
| enemyrespawntimers `teamframesonleft`（`0B59C60F6F276A94`） | 敌方复活计时，第 4 批不拉。 |

### 没实现的

| 项 | 说明 |
|---|---|
| 观战版目标框技能栏和经验条 | 第 3 批双方同意不做。 |
| ToggleFX | 技能栏切换技能的边光，图集已有，要切换状态，收尾未接。 |
| CooldownGemSheenFX | 冷却宝石上的光泽，与 SheenFX 几乎同位置同动画，叠上会重影，未接。 |
| 击掌、我的错（Reciprocity） | 图标在已拉取的 teamframes atlas 里，程序决定不接。 |
| VoiceChatHalo、目标投票 | 缺图集，且没有语音 / 投票状态。 |
| 闪现（D 格） | 不归本线。 |
| 目标框野怪头像 | 本地没有原版 square 头像。 |
| 被动冷却数字 / 径向遮罩 | 模拟层未跟踪被动冷却（第 1 批已记）。被动格上的 Sheen / Glint 已挂接但不会触发。 |
| U+2060 粘连「80%」 | 第 3 批约定先看字体。两份提示字体 cmap 都没有这个字符，会显示成方框，按约定不插入，保持为已知问题。 |
| `TeamFrame0_Icon_BaseMaterial` | dump 时遇到 cdtb 不认识的 BinType 77 被跳过；头像由运行时给 Icon_Data 赋值，不影响布局。 |
| `uiflipped` 左下横条变体 | 第 4 批用的是 uiframesonleft 竖列，不用这条。 |

### 未核实的

| 项 | 说明 |
|---|---|
| 目标框屏幕位置 | 官方场景没有 Position / Anchor。水平居中，顶边 `max(比分条 44px, 332 × h/1200)`，332 用来躲开公告区域（含五杀背景底 328），公告位置不动。 |
| 队友栏 Anchor (0, 0.5) | 按源坐标 (2, 180) 左上直接 × `h/1200`，没有把区域竖直中心对齐到屏幕 50%。 |
| CooldownJumpEffect 阈值 | GlintFX 的触发条件 wad 只写了字段名。实现为：冷却剩余时间一次减少超过 0.25 秒且仍在冷却中。 |
| 队友栏排序 | 峡谷按分路（上 / 野 / 中 / 下 / 辅，去掉自己），大乱斗按单位 id。不是 wad 读数。 |

## 适配（有意识的非原样，不是缺口里的「没做」）

- 等级字体继续用官方 `HUD_LevelTiny`（源 11px），720p 下缩到约 7px，字偏小，按程序要求不改。
- 峡谷底栏血条仍宽 260（官方槽更宽），把位置让给回城 / 饰品，避免挤小地图。
- 官方 Buff 区域与加点按钮重叠约 40px，本栏把 Buff 区上移，避免挡住「+」。
- 属性读数用半透明底板和描边（官方走缺的 statspanel）。
- 没有公告时，目标框仍留在公告区域以下，比分条和目标框之间会空一段。
- 提示框全局 `overflowWrap=break-word`（程序同意保持全局）。

## 每批要点（便于对照交付）

- **技能栏**：`src/ui/abilityBar.ts`，`hudBarLayout()`。坐标按官方 64→56 同一比例。收尾补上冷却完成光泽和冷却跳变闪光。
- **外框和 Buff**：`src/ui/playerFrame.ts`，PlayerBuffs 只补不推倒。
- **目标框**：`src/ui/targetFrame.ts`，只读 `selIn.hover ?? selected`（第 4 批起也认队友栏悬停）。覆盖英雄、小兵、防御塔、野怪（野怪无头像）。
- **公告修复**：只改 `targetFrameLayout()`，不改公告位置。
- **队友头像**：`src/ui/teamFrames.ts`，左侧竖列来自 uiframesonleft。点击只设置已有 `UnitOutlineInput.selected`。收尾补上大招流光。
