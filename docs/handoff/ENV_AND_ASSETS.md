# 环境约定和素材准备（2026-12-15，已脱敏）

## 1. 本地端口和服务
| 端口 | 用途 |
|---|---|
| 4230 | `npm run dev`（vite，127.0.0.1，strictPort） |
| 4237 | candidate3 调试包静态服务（alloc 复测用） |
| 4238 | 程序2 的 20 局堆复跑临时包 |
- 候选包都只在本机 127.0.0.1 起服务，**不对外、不生成公开链接**。
- 测试服务器、部署目标的地址和凭据不写进任何文档或仓库；需要时向项目负责人（德邦总管）索取，以 `<TEST_SERVER_URL>`、`<DEPLOY_ENV_FILE>` 指代。

## 2. Chrome 锁
- 所有起浏览器的任务（E2E、录屏、alloc、堆复跑、终验）用 `flock -w` 排队拿本地共享目录下的 `chrome.lock`，同一时间只有一个 headless Chrome。
- 拿锁/放锁要在群里报时间；后台服务启动时关掉锁的文件描述符（`9>&-`），避免子进程占锁。
- 离线 sim（tsx）不需要锁。测量期间不 build。
- 当前排队顺序：alloc 复测（已完成）→ 程序2 20 局复跑 → 终验。

## 3. 素材准备（仓库里没有）
- 运行和测试需要 Riot 原版素材（地图、模型、贴图、特效、音频、bin 数据）。**只能从本机安装的原版游戏客户端自行提取**，按 `tools/convert/`、`tools/fetch/` 里的脚本转换到被 .gitignore 忽略的本地目录（`assets_riot/`、`assets_ref/`、`.gap_assets` 等）。本文档不提供任何下载链接。
- 从参考截图裁出的 UI 素材（`assets_ref/`）按 Riot 素材对待，同样不进仓库。

## 4. 公开仓库里删掉的文件（相对本地 698397a）
| 文件 | 原因 | 怎么补 |
|---|---|---|
| src/ui/touch/art/{hud_atlas,attack,skillring,joybase,mmframe,mmmask}.png | 二进制图片，可能是参考截图/原版衍生 | 本地原仓库里有；或按原版自行制作。代码里 import 了它们，缺失时 vite build 会失败 |
| src/app/art_flow/{bg_aurora,banner_me,banner_ghost,mode_ring}.png | 同上 | 同上 |
| assets_local/billboard/allin_logo.png | 二进制图片 | 向用户索取 |
| config/items_wad.json、config/passives_wad.json | wad 读数表 | 从本机原版提取 bin 后运行 tools/convert/items.py、tools/convert/passives.py 生成 |
| tools/deploy/deploy_pages.sh、tools/deploy/takedown.sh | 部署/下线入口脚本，引用本机凭据文件路径 | 不提供；部署须用户批准后由德邦总管执行 |

.gitignore 已追加规则：图片/模型/音视频/wad/bin 等二进制、`config/*_wad.json`、.env/私钥、上述两个部署脚本。

## 5. 常用命令（在代码根目录）
- 类型检查：`npx tsc --noEmit`
- 行尾注释扫描：`npx tsx tools/lint/trailingCommentCode.ts src`（不要带 --allow）
- 摇杆贴墙测试：`npx tsx tools/airwall/joy_concave_slide_test.ts`
- 丝带自检：`npx tsx tools/sim/combatfx_ribbon_check.ts`
- 无头模拟：`npm run sim`
- 候选包的 run_all、digest、176 局回放脚本在本地共享目录 `gaps/r3_candidate4/`、`gaps/r3_wall_slide2/`，没有进仓库。
