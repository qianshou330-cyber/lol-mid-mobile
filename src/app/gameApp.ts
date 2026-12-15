import type { GrantSummary } from './wallet'; // gap/wr_ui batch2：只用类型（__game.wrEnd）
import * as THREE from 'three';
import { loadIndex, onMapProgress } from '../assets/loader';
import { addViewCore } from './addViewCore'; // r3 leakfix：addView 生命周期核心（抛错 / 重复 id 都不泄漏）
import { MapLoadBar } from '../ui/mapLoadBar'; // 峡谷手机版 B3：分段地图下载进度
import { selectedSkin } from './wallet';
import { loadChampion, ddragonVersion } from '../data/ddragon';
import { NavGrid } from '../game/nav';
import { MapView, FOG } from '../render/mapView';
import { createBillboard } from '../render/billboard';
import { UnitView } from '../render/unitView';
import { WRStage } from './wrStage3d'; // r3 泄漏 round2：回大厅 evict 前先释放离屏舞台模型
import { Animator } from '../render/animator';
import { addUnitLights } from '../render/lighting';
import { Vfx } from '../render/vfx';
import { StructureFx, nexusExplosion, towerCollapse, NEXUS_FX_TEX } from '../render/nexusFx';
import { StructureVfx } from '../render/vfx/runtime';
import { structSound, turretSound } from '../audio/gameSound';
import { TurretAttackFx } from '../render/turretAttackFx';
import { FountainFx } from '../render/fountainFx'; // M5.5 泉水激光
import { RecallFx } from '../render/recallFx'; // M5.5 第 2 批：回城特效 / 声音
import { WrIngameFx, WRFX_ON } from '../render/wrfx'; // gap/vfx_ingame：局内 WR 风格特效（回城 / 塔核心 / 护盾球 / 艾希 R）
import { WardHud, TRINKET_ID } from '../ui/wardHud'; // gap 局内商店第 5 批：饰品槽（键 4）/ 控制守卫槽
import { WARD_CFG } from '../game/sim/wards';
import { RecallButton } from '../ui/recallButton'; // M5.5 第 2 批：HUD 回城按钮
import { RECALL_CFG } from '../game/sim/recall';
import { ChampFx } from '../render/champFx'; // M5 英雄技能原版特效
import AUDIO_MAP from '../../config/audio_map.json';
import { Bloom, bloomOpts, applyBloomTier } from '../render/bloom';
import { beginViewCull, viewOnScreen } from '../render/viewCull'; // 审查 P1-2
import { perfHooks, perfUploads, perfGpu, perfLeaks } from './perfHooks'; // 审查性能批次：只读调试钩子
import { watchGlContext } from './glContext'; // 审查 P1-8
import { mapConfig } from '../game/mapConfig';
import { Minimap, type MmState } from '../ui/minimap';
import { ROSTER, type RosterEntry } from '../data/roster';
import { pickLineup } from '../game/lineup';
import { classicLineup, ROLES, type Role } from '../game/roles';
import { World, Unit, type Team, type Projectile, type BuyResult } from '../game/sim/world';
import { Match } from '../game/sim/match'; // 联机第 ② 步：指令队列 + tick 推进
import { q as qc, type CmdArgs, type CmdType, type CmdResult } from '../game/sim/commands';
import { stateHash } from '../game/sim/stateHash';
import { NetFlow } from '../net/netFlow'; import { NET, netSumSetup, netRuneSetup, type NetGame } from '../net/lockstep'; // 联机第 ③ 步：房间 / 锁步（逻辑都在 src/net/）
import { itemSlotFromHotkey, itemHotkeys } from '../game/sim/items';
import { thinkChampion } from '../game/sim/ai';
import { cmdUseHexgate, pickHexgateAt, alliedEntrance, isTraveling as isHexTraveling } from '../game/sim/hexgates';
import { SPELLS, SHARED_VFX, SLOTS, loadMapRules, loadChampRules, applyAramChampDef, type ChampDef, type Slot } from '../game/sim/data';
import { spellInfo, canCast } from '../game/sim/spells';
import { loadShop, type ShopItem } from '../game/sim/shop';
import { loadRecipes, type RecipeBook } from '../game/sim/recipes'; // gap 局内商店 #2
import { ItemShopUI, type ItemShopHost } from '../ui/itemShop'; // gap 局内商店 #1
import { UiLayer, Screen, Panel, Label, Button, Icon, FONT_TITLE, GOLD, TEXT_DIM, TEXT, BLUE, RED, LOBBY_TEX } from '../ui/ui';
import { GoldFloater } from '../ui/goldText';
import { HealthBars, PlayerResourceBars, barAnchorY } from '../ui/bars';
import { FrontFlow, FRONT_TEX, guestName } from './front';
import { SITE, NO_RIFT } from './site'; // 部署第 ① 步；NO_RIFT 见 site.ts（峡谷手机版 B1）
import { mountEndRewards } from './store';
import { audio } from '../audio/audio';
import { gameSound, setOutroMusicDelay } from '../audio/gameSound';
import { buildVolumePanel } from '../audio/volumePanel';
import { attachUi } from '../audio/sounds';
import { hudSound, SHOP_EVENT_SFX } from '../audio/hudSound'; // gap #3 局内界面音效
import { CombatText, RIFT_MOBILE_TAKEN_YFRAC } from '../ui/combatText'; // gap #1 战斗飘字
import { GameCursor } from '../input/cursor'; import { PlayerControls } from '../input/playerControls'; // gap #7 原版指针 / 攻击移动 / 原地不动
import { MoveClickFx } from '../input/moveClickFx'; // gap #7 右键移动落点（原版 Cursor_Moveto）
import { SpellTargeting } from '../input/targeting'; // gap #7 技能指示器（原版 TargeterDefinition）
import { wantTouchUi } from '../ui/touch/touchDetect'; import { mountTouchHud } from '../ui/touch/touchHud'; // 手机版 M1 触控层（只在触屏设备上挂）
import { FrontView } from '../ui/touch/frontView'; // 手机版 M2c：前端流程转屏重排 / 安全区（只在触屏设备上建）
import { buildRiftEnd } from '../ui/touch/riftEnd'; // T-33 P-A1：峡谷结算「对局总结」（Wild Rift 参考图排版，只峡谷）
import { buildMobileEnd } from '../ui/touch/mobileEnd'; // 手机版 M3：结算页手机横屏布局（只在触屏设备上用）
import { OutlinePass } from '../render/outline'; import { UnitOutlineInput } from '../input/unitOutline'; // gap #7 悬停 / 选中描边（原版 MouseOverEffectData）
import { LevelUpButtons } from '../ui/levelUp'; // gap #2 手动加点
import { AbilityBar, hudBarLayout } from '../ui/abilityBar'; // gap #6 第 1 批：原版技能栏
import { PlayerFrame, buildStatsReadout, fitStatsReadout, xpFill } from '../ui/playerFrame'; // gap #6 第 2 批：原版外框
import { SummonerBar, SUM_BAR_W, summonerIcon } from '../ui/summonerBar'; // M5.3b 召唤师技能栏（D/F）
import { PlayerBuffs } from '../ui/playerBuffs'; // M5.3c 原版 PlayerBuffs 栏
import { TargetFrame } from '../ui/targetFrame'; // gap #6 第 3 批：原版目标框
import { TeamFrames } from '../ui/teamFrames'; // gap #6 第 4 批：左侧队友头像
import { AnnouncementBanner } from '../ui/announcementBanner'; // M5.3c 中部击杀公告横幅
import { DeathRecapPanel } from '../ui/deathRecap'; // gap #8 死亡回放（原版 DeathRecap）
import { EndBanner } from '../ui/endBanner';
import { StageVeil } from '../ui/touch/stageVeil'; // video_pixel_1to1_v6 // gap #9 原版胜负横幅（EoG_Victory_VFX / EoG_Defeat_VFX）
import { SummonerFx } from '../render/summonerFx'; // M5.3b 惩戒原版特效
import { JungleAura } from '../render/jungleAura'; // M5.3c 男爵/小龙/龙魂/远古龙光环
import { AtakhanFx, ATK_TXT } from '../render/atakhanFx'; // gameplay1 batch2 B7 厄塔汗 / 血玫瑰（占位圆圈，只峡谷）
import { WardFx } from '../render/wardFx'; // M5.4 第 2/3 批：眼 / 扫描原版特效音效
import { AimGlow } from '../render/riftVfx/aimGlow'; // gap vfx_aim 模块 A：峡谷 GLSL 发光瞄准指示器
import { RiftCombatFx } from '../render/riftVfx/combatFx'; // gap vfx_aim 模块 B：峡谷光束 / 丝带 / 受击球 / 贴花 / 屏震
import { EfkFx } from '../render/riftVfx/efkFx'; // gap vfx_aim：Effekseer WebGL（外部 MIT 运行时，运行时从 /vfx/efk/ 加载，不进 git）
import { RiftObjFx } from '../render/riftObjFx'; // gameplay2：峡谷目标物占位表现（镀层 / 龙魂 / 神龛 / 守卫台；缺原版素材，程序画）
import { RiftTerrainView } from '../render/riftTerrainView'; // gaps B9：元素峡谷地形显示层（只峡谷）
import { RiftElementsView } from '../render/riftElementsView'; // gaps B9 第 2 阶段：云风带 / 海克斯门显示（只峡谷）
import { bindFogDisplay, loadFogOverlay, updateFogDisplay, playerCanSee, fogSample } from '../render/fogView'; // M5.4 战争迷雾显示层
import { SUMMONER_CFG, type SumSlot, type SumLoadout, type SumSetup, isEpicMonster, defaultLoadoutFor } from '../game/sim/summoners';
import { buildLoadout } from './sumLoadout';
import { buildRuneSetup } from './runeLoadout'; import type { RuneSetup } from '../game/sim/runes'; // gameplay1 B2 WR4 // gap B7：选人页的召唤师技能 → 开局装配
import { sumAimKind, sumPick, sumShape, sumFailTip, sumFailWhy, type SumShape } from '../ui/summonerAim'; import { SumAimFx } from '../render/sumAimFx'; // gap 召唤师技能 B6：D/F 瞄准
import { PerfMon } from '../render/perf'; // 桌面性能：帧率显示 / 分段打点（?fps、?perf）
import { prewarmShaders } from '../render/vfx/warmup'; // 桌面性能：shader 预热
import { Quality, pixelRatioFor } from '../render/quality'; // 桌面性能：画质档
import { vfxPerf, vfxBlend, MAX_PER_EMITTER } from '../render/vfx/runtime';
import { fogPerf, fogLook } from '../render/fogView';
import { TurretRangeFx } from '../render/turretRangeFx'; import { FootRingFx } from '../render/footRing'; // 审查 audit_1 P1-4 / A-P1-7（只峡谷）
import { AttackRangeFx, attackRangeShow } from '../render/attackRangeFx'; // r3 gap #7 英雄普攻范围圈（大乱斗 / 峡谷共用，第一次触发才建）
import { RiftAnnounce } from '../ui/touch/riftAnnounce';
import { RiftDeath } from '../ui/touch/riftDeath'; // A3 峡谷触屏死亡回放（DOM）
import { buildQualityPanel } from '../ui/qualityPanel';
import { NexusBurstV7 } from '../render/nexusBurstV7'; // aram3d v7：WR 水晶爆炸追加粒子（棕红烟环 + 冰蓝碎晶 + 星火 + 冲击波）
import { Victory3DView, V7_ON, V7_HANDOFF, preloadVictory3d } from '../ui/touch/victory3d'; // aram3d v7：Blender 3D 碎晶聚拢 → 金色胜利牌匾

/**
 * 对局（app 层）：选英雄 → 5v5 极地大乱斗 → 结算。逻辑在 game/sim（30Hz 固定步长），这里只做渲染、输入和 WebGL UI。
 * URL：?champ=Ezreal 跳过选英雄 · ?autoplay 玩家也由 AI 操作（录屏用）· ?speed=2 时间倍率 · ?t=秒 快进开局 · ?fog=0 关迷雾 · ?capture 截图模式
 */
THREE.ColorManagement.enabled = false;
const params = new URLSearchParams(location.search);
/** 截图 / 对比用：?seed=N 时用与 tools/sim/headless.ts 相同的 LCG 固定 Math.random（同一种子 = 同一阵容、同一局）；不带 seed 时不变 */
const SEED = Number(params.get('seed') ?? 0);
/** 对局开始 / 快进前各重置一次（加载期间渲染循环也会用 Math.random，次数不固定），这样同一种子同一时刻的对局状态一致 */
function reseed(k: number) { if (!SEED) return; let s = SEED * 1000 + k; Math.random = () => ((s = (s * 16807) % 2147483647) / 2147483647); }
const CAPTURE = params.has('capture'); const AUTOPLAY = params.has('autoplay');
/** gap #2：玩家默认手动加点（Ctrl+QWER / 加点按钮）；?autolevel=1（或 ?autoplay）时玩家和电脑一样自动加点（回归对比用，与改动前逐字节一致） */
const AUTO_LEVEL = AUTOPLAY || params.has('autolevel');
let SPEED = Number(params.get('speed') ?? 1);
const CFG = mapConfig(NO_RIFT ? 'map12' : (params.get('map') ?? 'map11')); // 部署第 ① 步：生产版只打包大乱斗素材，固定 map12。gap/rift_only ①（牵手 12-11「只做峡谷，大乱斗隐藏」）：不带 ?map= 默认进峡谷；?map=map12 仍可进大乱斗（内部 / 测试用）
/** 审查 audit_1 视觉批（只峡谷）：单位光照 / Fresnel / 建筑受雾 / 迷雾柔边 + fogSize / 血条吸附 / heightVis / 塔射程圈 / 脚底圈 / 金身。大乱斗全部不走（像素差 0） */
const RIFT_LOOK = CFG.id === 'map11'; UnitView.riftLook = RIFT_LOOK; fogLook.rift = RIFT_LOOK;
if (CFG.id === 'map11') vfxBlend.keepCanvasAlpha = true; // T-33 水晶爆炸蓝方块：峡谷的叠加 / 减法粒子不改画布 alpha（根因见 src/render/vfx/runtime.ts vfxBlend）；大乱斗不开，材质不变
const PLAYER_TEAM: Team = 100;

const canvas = document.getElementById('gl') as HTMLCanvasElement;
/** 桌面性能：画质档（src/render/quality.ts）。抗锯齿只能在建 WebGL 上下文时定，所以要在 renderer 之前选好档 */
const quality = new Quality();
const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality.antialiasAtStart, preserveDrawingBuffer: CAPTURE });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.setPixelRatio(pixelRatioFor(quality.tier)); // 原来是 min(devicePixelRatio, 2)；现在按画质档封顶（高 1.5 / 中 1.25 / 低 1）
const glCtx = watchGlContext(canvas, () => flashTip('图形上下文丢失，正在恢复…')); // 审查 P1-8：丢失时主循环暂停，恢复后整页重载
if (SITE) renderer.debug.checkShaderErrors = false; // 生产版不逐个读 shader 编译日志（getProgramInfoLog 会等编译完成，卡主线程）；本地 dev 照旧检查
/** 桌面性能：分段打点与帧率显示（只读，不碰 sim） */
const perf = new PerfMon(renderer);
/** AI 计时包装：与直接传 thinkChampion 完全等价（同一函数、同样的调用顺序），只多两次 performance.now() */
const thinkTimed = (w: World, u: Unit) => { perf.begin('ai'); thinkChampion(w, u); perf.end('ai'); };
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x0b1520);
const camera = new THREE.PerspectiveCamera(40, 1, 30, 80000);
const world3 = new THREE.Group(); world3.scale.set(-1, 1, 1); scene.add(world3); perf.scene = scene;
addUnitLights(scene, RIFT_LOOK); // 审查 audit_1 P1-1：峡谷灯光合计 6.1 → 3.4、天光往中性调（大乱斗原值）
const vfx = new Vfx(scene); vfx.hold = t => renderer.initTexture(t); // r3：序列帧克隆贴图死亡即 dispose 的前提——原图 GL 纹理常驻（见 vfx.ts hold）
const sfx = new StructureFx(scene);
/** M5 选择性泛光（开关跟画质档：桌面开、手机关；?bloom=1 强开 / ?bloom=0 强关，参数见 config/bloom.json；审查 P1-1） */
const bloom = new Bloom(renderer, bloomOpts(params));
/** 建筑爆炸：默认用原版 VfxSystemDefinitionData（src/render/vfx）；?fx=old 切回旧的简化粒子（对比用） */
const FX_OLD = new URLSearchParams(location.search).get('fx') === 'old';
const svfx = new StructureVfx(scene, renderer);
/** M5 塔攻击：原版定义（?fx=old = 旧的简化精灵弹体） */
const boneTmp = new THREE.Vector3();
const tfx = FX_OLD ? null : new TurretAttackFx(svfx, (u, name) => {
  const v = views.get(u.id); if (!v || !v.view.root.visible) return null; const b = v.view.bones.find(b => b.name === name); if (!b) return null;
  b.getWorldPosition(boneTmp); return new THREE.Vector3(-boneTmp.x, boneTmp.y, boneTmp.z);
}, (x, z) => (nav ? nav.height(x, z) : 0), (n, pos) => gameSound.turretEv(n, pos));
turretSound.external = !!tfx;
/** M5.5 峡谷泉水激光（旧格式 troybin，DATA.wad）：光束 + 命中点特效 + 激光声；?fx=old 关闭 */
const ffx = FX_OLD ? null : new FountainFx(svfx, (u, name) => {
  const v = views.get(u.id); if (!v || !v.view.root.visible) return null; const n = name.toLowerCase(); const b = v.view.bones.find(b => b.name.toLowerCase() === n); if (!b) return null;
  b.getWorldPosition(boneTmp); return new THREE.Vector3(-boneTmp.x, boneTmp.y, boneTmp.z);
}, (x, z) => (nav ? nav.height(x, z) : 0), (g, n, pos) => gameSound.fxEv(g, n, pos), ids => gameSound.fxStop(ids));
turretSound.shrineFx = !!ffx;
/** 玩家自己的回城声音按非空间播放（到达事件发生在相机/监听点跟过去之前，按旧监听点算距离会被衰减成静音） */
/** M5.5 第 2 批：峡谷回城原版特效（Shared TeleportHome / teleportarrive）+ 声音；只播玩家看得见的单位 */
const rfx = FX_OLD ? null : new RecallFx(svfx, (x, z) => (nav ? nav.height(x, z) : 0), (g, n, pos) => gameSound.fxEv(g, n, pos, !!player && Math.hypot(pos[0] - player.x, pos[1] - player.z) < 60), ids => gameSound.fxStop(ids), u => !!W && (u === player || !state.fog || W.isVisibleTo(u, PLAYER_TEAM))); // ?fog=0（录屏关迷雾）时看得到全图，红方电脑回城的特效 / 声音也要出
/** M5 拉克丝/亚索/金克丝技能特效：原版定义（?fx=old = 旧的 config/spells.json 精灵）；骨骼按名字不分大小写找；原版系统自带的音效（soundOnCreate/Persistent）与 GameSound 已播的事件去重 */
const CH_SFX = (AUDIO_MAP as any).champions as Record<string, { sfx: string; slots: Record<string, Record<string, string>>; attack: Record<string, string> }>;
const chDedupe = new Map<string, Set<string>>();
const cfx = FX_OLD ? null : new ChampFx(svfx, (u, name) => {
  const v = views.get(u.id); if (!v || !v.view.root.visible) return null; const n = name.toLowerCase(); const b = v.view.bones.find(b => b.name.toLowerCase() === n); if (!b) return null;
  b.getWorldPosition(boneTmp); return new THREE.Vector3(-boneTmp.x, boneTmp.y, boneTmp.z);
}, (x, z) => (nav ? nav.height(x, z) : 0), (champ, name, pos) => { const c = CH_SFX[champ]; if (c) audio.eventNow(c.sfx, name, { pos }); }, () => PLAYER_TEAM,
champ => { let s = chDedupe.get(champ); if (!s) { const c = CH_SFX[champ]; s = new Set<string>(); if (c) { Object.values(c.attack ?? {}).forEach(n => s!.add(n)); Object.values(c.slots ?? {}).forEach(o => Object.values(o).forEach(n => s!.add(n))); } chDedupe.set(champ, s); } return s; });
const smfx = FX_OLD ? null : new SummonerFx(svfx, (x, z) => (nav ? nav.height(x, z) : 0), () => player?.team); // M5.3b；gap B8 其余召唤师技能（雪球 / 传送分敌我）
const jfx = FX_OLD || NO_RIFT ? null : new JungleAura(svfx, (x, z) => (nav ? nav.height(x, z) : 0)); // M5.3c
const wfx = FX_OLD || NO_RIFT ? null : new WardFx(svfx, (x, z) => (nav ? nav.height(x, z) : 0)); // M5.4 眼/扫描
const afx = NO_RIFT || CFG.id !== 'map11' ? null : new AtakhanFx(scene, (x, z) => (nav ? nav.height(x, z) : 0)); // 只峡谷才建（大乱斗建了会多造一个 THREE.Group，three 的 generateUUID 多吃 4 次 Math.random，把前端电脑名字 / 排队时长的随机序列往后推）。gameplay1 batch2 B7：厄塔汗 / 血玫瑰占位（没模型；大乱斗没有 atakhan 事件 / 单位，不出任何东西）
const toThree = (x: number, y: number, z: number) => new THREE.Vector3(-x, y, z);
/** 审查复测 M-1（audit_4 P2-5）：写进现成向量的 toThree（热路径用；toThree 本身照旧返回新向量，调用方可能长期持有） */
const toThreeInto = (x: number, y: number, z: number, o: THREE.Vector3) => o.set(-x, y, z);
const ofx = FX_OLD || NO_RIFT ? null : new RiftObjFx(scene, toThree, (x, z) => (nav ? nav.height(x, z) : 0), () => player?.team ?? PLAYER_TEAM, u => views.get(u.id)?.view.root); // gameplay2：峡谷目标物占位表现（只峡谷，大乱斗 update 直接返回）

// ---------------- 相机 ----------------
/** 相机基准值（桌面，逐字不变）：离目标距离 2300、俯角 56°、FOV 40°（见 PerspectiveCamera）。相机离地高度 = sin56°·dist，水平后退 = cos56°·dist。
 *  手机端（quality.mobile = 触屏或安卓移动 GPU）按牵手 2026-12-04 手机实测的主观要求「视角太高，降低 50%」：dist × 0.5 = 1150（高度与水平距离一起乘 0.5，俯角 / FOV 不变）。
 *  这是主观要求，不是 wad 读数。可调：?camscale=<0.3~1.5>（只在手机端生效；=1 回到原来的 2300，桌面忽略此参数，视角永远是 2300）。
 *  T-33 镜头 B（牵手 12-05 15:31 选 B）：峡谷手机端默认 dist 1800（= 2300 × 0.7826）、俯角 56°、FOV 40°；大乱斗手机仍 1150、桌面仍 2300。?camscale 仍然优先。
 *  选 1800（候选 2000 / 1900 / 1800，iPhone 16 横屏 852×393 实测剪影高：英雄盖伦 56 / 60 / 65 px，近战小兵 28 / 30 / 32 px；录屏 kf_t0054_00 / kf_t0020_00 缩到 852 宽，
 *  英雄凯特琳约 69–84 px，人工量）：三档里英雄 / 小兵最大、最接近录屏，视野仍比原来的 1150 宽约 57%。量尺脚本 tools/shots/rift_camb.ts + camb_sil.py。真机未核实。 */
const CAM_DIST_DESKTOP = 2300;
/** 审查 audit_1 A-P1-6：1800 → 1525（= 1800 × 61 / 72：凯特琳预计 61 px，取手游参考 69–84 px 的中间值 72 px；按比例推算，待 tools/shots/rift_camb.ts 同英雄同姿势实测、误差 < 5% 再定稿）。?camscale 仍优先 */
/** 审查复测 G-1 / V-A6（1672052 E2E：1525 时凯特琳显隐差分剪影 58 px，策划 12-13 定目标 72 px ± 5% = 68–76 px）：1525 → 1250。
 *  算法：主体在镜头注视点上，屏高 ∝ 1/dist → h(d) = 58 × 1525 / d；72 px ↔ 1228.5，68–76 px ↔ 1163.8–1300.7。1250 → 70.8 px（量测 ±1 px 仍在 69.6–72.0，区间内留余量）。
 *  650 码射程圈（FOV 40° / 俯角 56° / 852×393 解析投影）：1250 时横向 133–719 px、前沿 y 16 px，在屏内；后沿（镜头一侧）y 525 px 出屏——这一侧在 1525（447）/ 1800（399）也出屏，
 *  要整圈进屏需 dist ≥ 1844，与 68–76 px 不可兼得，按策划「优先英雄占比、保住前方与左右」取 1250。真机手感待 iPhone 16 实测。?camscale 仍优先。非 wad 读数。 */
const CAM_DIST_RIFT_MOBILE = 1250;
const CAM_SCALE = (() => { if (!quality.mobile) return 1; const q = Number(params.get('camscale')); return Number.isFinite(q) && q >= 0.3 && q <= 1.5 && params.get('camscale') !== '' ? q : CFG.id === 'map11' ? CAM_DIST_RIFT_MOBILE / CAM_DIST_DESKTOP : 0.5; })();
const CAM_DIST = CAM_DIST_DESKTOP * CAM_SCALE;
/** 俯角：两处（开局这里 + backToLobby 回大厅重置）都用它。峡谷手机端的目标俯角单独一个常量（镜头 B = 56°，和桌面 / 大乱斗相同），以后改峡谷俯角只改这一处 */
const CAM_PITCH_RIFT_MOBILE_DEG = 56;
const CAM_PITCH = THREE.MathUtils.degToRad(CFG.id === 'map11' && quality.mobile ? CAM_PITCH_RIFT_MOBILE_DEG : 56);
const cam = { target: new THREE.Vector3(), dist: CAM_DIST, pitch: CAM_PITCH, locked: true };
function updateCamera() {
  const p = cam.pitch, d = cam.dist; camera.position.set(cam.target.x, cam.target.y + Math.sin(p) * d, cam.target.z - Math.cos(p) * d);
  camera.lookAt(cam.target); camera.near = Math.max(20, d / 40); camera.far = d * 30 + 60000; camera.updateProjectionMatrix();
}
function lookAt(x: number, z: number) { cam.target.copy(toThree(x, nav ? nav.height(x, z) : -180, z)); updateCamera(); }

// ---------------- 状态 ----------------
let map: MapView; let nav: NavGrid; let W: World; let player: Unit;
/** 审查 audit_1 P1-2：表现层地面高度（峡谷 = nav.heightVis：墙格退回最近可走格高度；大乱斗 = nav.height 原样）。只给指示器 / 射程圈 / 脚底圈 / 召唤师落点用，模拟仍用 nav.height */
const hVis = (x: number, z: number) => (nav ? (RIFT_LOOK ? nav.heightVis(x, z) : nav.height(x, z)) : 0);
let rtv: RiftTerrainView | null = null; // gaps B9
let rev: RiftElementsView | null = null; // gaps B9 第 2 阶段
/** 联机第 ② 步：本局推进器（指令队列 + tick）。玩家操作一律走 order()，不再直接调 World 的修改方法 */
let M: Match | null = null;
/** 联机第 ③ 步：本局的锁步同步（单机 = null） */
let NETG: NetGame | null = null;
/** 本局种子：?seed=N 时固定，否则每局随机（开局前的随机，不属于模拟） */
let matchSeed = 1;
/** 发一条本机玩家的指令。单机延迟 0：立即执行并返回结果（手感、提示和改造前一样）；以后联机延迟 > 0 时返回 undefined、结果走 cb */
function order<T extends CmdType>(type: T, args: CmdArgs[T], cb?: (r: CmdResult) => void): CmdResult {
  if (NETG) { NETG.order(type, args); return undefined; } // 联机第 ③ 步：指令发给房主排程（结果到点后才知道，本地提示跳过）
  if (!M || !player) return undefined; return M.queue.submit(M.seatOf(player), type, args, cb);
}
let shop: ShopItem[] = []; let recipes: RecipeBook | null = null;
let defs: ChampDef[] = []; let pool: ChampDef[] = []; let lineup: RosterEntry[] = [];
const index = new Set<string>();
interface View { u: Unit; view: UnitView; anim: Animator; barY: number; deadT: number; gone?: boolean; wreck?: 'anim' | 'done'; subEv?: { t: number; show?: string[]; hide?: string[] }[]; subVis?: Map<string, boolean>; deathSeen?: boolean }
const views = new Map<number, View>();
const skinOf = (u: Unit) => views.get(u.id)?.view.mesh ?? null;
if (cfx) cfx.skinOf = skinOf;
if (cfx) cfx.animOf = (u: Unit) => views.get(u.id)?.anim.state; // T-21：安妮待机火要知道表现层是否在 idle（只读）
if (jfx) jfx.skinOf = skinOf;
// gap/vfx_ingame：只读模拟；?wrfx=0 关掉（改前对照）。接管的原版粒子由 champFx.skip / recallFx.hideFx 隐藏，声音不变
const wrfx = WRFX_ON && !FX_OLD && CFG.id === 'map11' ? new WrIngameFx({ root: world3, camera, ground: (x, z) => (nav ? nav.height(x, z) : 0), meshOf: u => views.get(u.id)?.view.mesh ?? null,
  heightOf: u => { const v = views.get(u.id); if (!v) return 0; const b = v.view.worldBox(); return b.max.y - Math.max(b.min.y, nav ? nav.height(u.x, u.z) : 0); }, visible: u => !!W && (u === player || !state.fog || W.isVisibleTo(u, PLAYER_TEAM)) }) : null;
if (wrfx) { for (const k of ['Lux_W_tar_shield', 'Ashe_R_mis', 'Ashe_R_Tar']) cfx?.skip.add(k); if (rfx) rfx.hideFx = true; }
// 第七轮：回城到达 ?wrarrive=wad（默认，播原版 teleportarrive）| wr（wrfx 重建的蓝白到达）| off；?wrskipribbon=1 时通用弹道丝带对 wrfx 接管的艾希 R 跳过（默认不跳）
if (wrfx && params.get('wrshatter') !== 'keep') { const q = params.get('wrskipsys'); const rx = q ? new RegExp(q) : null; svfx.skipSystem = n => /Turret_Shatter_03/.test(n) || (rx !== null && rx.test(n)); } /* 第九轮：?wrskipsys=<正则> 调试用，跳过名字匹配的原版系统（定位 Lux W 黄绿圆盘） */ /* 第七轮：塔爆原版 Shatter_03 碎片没贴图（纯白/黄方块，before 录屏里也有），wrfx 开着时跳过；?wrshatter=keep 恢复 */
if (wrfx) { const m = params.get('wrarrive'); wrfx.arriveMode = m === 'wr' || m === 'off' ? m : 'wad'; if (rfx) rfx.hideArrive = wrfx.arriveMode !== 'wad'; }
// 第六轮：wrfx 接管时同时关掉 Effekseer 在回城到家时播的 Light（efk 在首次 riftVfx() 才创建，所以在事件分发处设置）
const props: UnitView[] = [];
const projSprites = new Map<number, { sp: THREE.Sprite; trailT: number; p: Projectile }>();
const relicSprites: THREE.Sprite[] = [];
const missing: string[] = [];
const state = { phase: 'loading' as 'loading' | 'select' | 'game' | 'end' | 'front', pick: '', fps: 0, scoreboard: false, shopOpen: false, mouse: [0, 0] as [number, number], fog: params.get('fog') !== '0' };

// ---------------- UI ----------------
const ui = new UiLayer(canvas); attachUi(ui);
const scrLoading = new Screen(ui, 'loading'), scrSelect = new Screen(ui, 'select'), scrHud = new Screen(ui, 'hud'), scrEnd = new Screen(ui, 'end'), scrOutro = new Screen(ui, 'outro');
const bars = scrHud.build(() => new HealthBars(ui, f => scrHud.build(f))); // gap 头顶血条：原版贴图（src/ui/bars.ts）
if (CFG.id === 'map11' && wantTouchUi()) bars.champScale = 0.54; // release_full P1-1（r3 A19 改 0.54，原 0.6，替代 bars.ts 里的 0.54 上限）：峡谷手机头顶英雄血条 ~92×10 → ~55×6（手游参考约 50×6）；大乱斗 / 桌面不变
if (RIFT_LOOK) bars.snapPR = () => renderer.getPixelRatio(); // 审查 audit_1 P1-3：峡谷血条吸附像素网格 / 刻度宽下限 / 刻度 UV 取 texel 中心
if (CFG.id === 'map11') bars.enableXpRing(u => (W ? xpFill(W, u) : 0)); // gameplay1 xp_ring：只峡谷，头顶血条左边画等级圈 + 经验环（只读 u.xp / u.level，不改模拟）；大乱斗不走
let loadLabel: Label;
const H: Record<string, any> = {};
const goldFx = new GoldFloater(ui, scrHud); // M5 金币飘字
const combatFx = new CombatText(goldFx.layer, () => player ?? null); combatFx.enabled = params.get('combattext') !== '0'; combatFx.rift = CFG.id === 'map11'; combatFx.mobile = CFG.id === 'map11' && quality.mobile; // gameplay1 A1：暴击样式只峡谷；合并 / 位置只手机峡谷 // gap #1 战斗飘字（与金币共用飘字层；?combattext=0 关闭）
hudSound.rift = CFG.id === 'map11';
/** gameplay1 A2：装备买入音分档（按合成配方：无下级 = 基础，有下级且有上级 = 部件，有下级无上级 = 传说） */
function itemTier(id: string): 'buyBasic' | 'buyComponent' | 'buyLegendary' | undefined { const n = shopHost.recipes?.()?.node(id); return !n ? undefined : n.from.length === 0 ? 'buyBasic' : n.into.length > 0 ? 'buyComponent' : 'buyLegendary'; } hudSound.isActive = () => (gameSound as any).active; // gap #3：快进 / 静音时不播

function buildLoading(w: number, h: number) {
  scrLoading.build(() => {
    new Panel(ui, { x: 0, y: 0, w, h }, { radius: 0, top: 0x0a1428, bottom: 0x010a13, border: 0x010a13, borderW: 0, alpha: 1 });
    new Label(ui, w / 2, h / 2 - 60, CFG.titleEn.replace(/ 3D$/, ''), { font: FONT_TITLE, size: 40, color: GOLD, anchorX: 'center' });
    new Label(ui, w / 2, h / 2, `${CFG.mode} · 本地对局`, { size: 20, color: TEXT, anchorX: 'center' });
    loadLabel = new Label(ui, w / 2, h / 2 + 50, '加载中…', { size: 14, color: TEXT_DIM, anchorX: 'center' });
  });
}
function buildSelect(w: number, h: number) {
  scrSelect.clear();
  scrSelect.build(() => {
    new Panel(ui, { x: 0, y: 0, w, h }, { radius: 0, top: 0x0a1428, bottom: 0x010a13, border: 0x010a13, borderW: 0, alpha: 1 });
    new Label(ui, w / 2, 70, 'CHOOSE YOUR CHAMPION', { font: FONT_TITLE, size: 30, color: GOLD, anchorX: 'center' });
    new Label(ui, w / 2, 112, '选择英雄 · 极地大乱斗 5v5（双方同阵容，红方换皮肤）', { size: 15, color: TEXT_DIM, anchorX: 'center' });
    const cw = 150, gap = 22, n = defs.length; const x0 = w / 2 - (n * cw + (n - 1) * gap) / 2; const btns: Button[] = [];
    defs.forEach((d, i) => {
      const x = x0 + i * (cw + gap), y = h / 2 - 130;
      const b = new Button(ui, { x, y, w: cw, h: 200 }, '', () => { state.pick = d.id; btns.forEach((bb, j) => bb.setActive(j === i)); pickLabel.set(`已选择：${d.dd.title} · ${d.dd.name}`); }, { z: 10 });
      const ic = new Icon(ui, { x: x + 15, y: y + 15, w: cw - 30, h: cw - 30 }, d.dd.icon, 12); void ic;
      new Label(ui, x + cw / 2, y + cw - 2, d.dd.title, { size: 17, color: TEXT, anchorX: 'center', z: 12 });
      new Label(ui, x + cw / 2, y + cw + 22, d.dd.name, { size: 12, color: TEXT_DIM, anchorX: 'center', z: 12 });
      btns.push(b);
    });
    const pickLabel = new Label(ui, w / 2, h / 2 + 100, '点击头像选择英雄', { size: 16, color: TEXT, anchorX: 'center' });
    new Button(ui, { x: w / 2 - 110, y: h / 2 + 150, w: 220, h: 50 }, '锁定', () => { if (state.pick) startGame(state.pick); }, { size: 20 });
    new Label(ui, w / 2, h - 50, '右键移动 / 右键敌人普攻 · QWER 施法（对准鼠标）· S 停止 · Tab 计分板 · P 商店 · Y 锁定视角 · 空格回到英雄', { size: 13, color: TEXT_DIM, anchorX: 'center' });
  });
}
/** M5 小地图（src/ui/minimap.ts）：原版底图 / 金框 / 图标画在 canvas 上；MM = 内容区（底图）在 UI 里的位置，点击判定用 */
/** 小地图重画间隔（毫秒，画质档设置：高 33 / 中 50 / 低 100） */
let mmInterval = 33;
const MM = { x: 0, y: 0, s: 230 }; const minimap = new Minimap(CFG.id); let mmTex: THREE.CanvasTexture | null = null; let mmLast = -1;
/** gap B7：底栏（技能栏 / 头像框 / 属性 / 血蓝条 / 装备 / 金币 / 按钮 / buff 区）——坐标都取决于 sumW（有没有 D/F 两格），
 *  按段建（a = 原来的底栏一段，b = buff 区；建的顺序和改动前完全一样，没装配时像素不变），记下建出来的节点，换装配时摘掉重建。 */
let barNodes: THREE.Object3D[] = []; let barSum: boolean | null = null; let barW = 0, barH = 0;
function buildBar(w: number, h: number, rift: boolean, part: 'a' | 'b', L0?: ReturnType<typeof hudBarLayout>, sumHud = rift) {
  const before = new Set(scrHud.root.children);
  if (part === 'a') { barNodes = []; barSum = sumHud; barW = w; barH = h; }
  const L = L0 ?? hudBarLayout(w, h, { sumW: sumHud ? SUM_BAR_W : 0, recWard: rift }); // gap #6 第 1 批：底栏坐标
  if (part === 'a') {
    const { bx, by, bw, bh } = L; H.bar = { bx, by };
    H.frame = new PlayerFrame(ui); H.frame.build(L.qX, L.qY); // gap #6 第 2 批：HUDCenterFrame + 头像框 + 经验弧
    H.portrait = new Icon(ui, { x: L.portraitX, y: L.portraitY, w: L.portraitS, h: L.portraitS }, null, 3, { round: true });
    H.level = new Label(ui, L.levelX, L.levelY, '1', { font: FONT_TITLE, size: L.levelSize, color: 0xffffff, anchorX: 'center', z: 8 });
    const stats = buildStatsReadout(ui, L); H.statsBg = stats.bg; H.stats = stats.label;
    H.ability = new AbilityBar(ui); H.slots = H.ability.build(L.qX, L.qY);
    H.lvUp = new LevelUpButtons(ui, i => { order('rank', { i }); }); H.lvUp.build(H.slots); // gap #2 加点按钮
    H.sum = sumHud ? new SummonerBar(ui) : null; H.sum?.build(L.afterR, L.qY); // M5.3b D/F
    H.rec = rift ? new RecallButton(ui).build(L.recX, L.recY) : null; // M5.5 第 2 批：回城按钮
    H.res = new PlayerResourceBars(ui, { x: L.resX, y: L.resY, w: L.resW, h: L.resHpH }, { x: L.resX, y: L.resMpY, w: L.resW, h: L.resMpH }); // gap 底部血条 / 蓝条：原版贴图
    H.hpL = new Label(ui, L.resX + L.resW / 2, L.resY, '', { size: 11, color: 0xffffff, anchorX: 'center', z: 5 });
    H.mpL = new Label(ui, L.resX + L.resW / 2, L.resMpY - 1, '', { size: 10, color: 0xffffff, anchorX: 'center', z: 5 });
    H.ward = rift ? new WardHud(ui).build(L.wardX, L.recY) : null; // 第 5 批：只峡谷
    const itemKeys = itemHotkeys();
    H.items = [0, 1, 2, 3, 4, 5].map(k => {
      const x = L.itemX + (k % 3) * 44, y = L.itemY + Math.floor(k / 3) * 44;
      new Panel(ui, { x: x - 1, y: y - 1, w: 42, h: 42 }, { radius: 3, z: 2 });
      const icon = new Icon(ui, { x, y, w: 40, h: 40 }, null, 3);
      const cd = new Panel(ui, { x, y, w: 40, h: 0 }, { radius: 0, top: 0x000000, bottom: 0x000000, border: 0x000000, borderW: 0, alpha: 0.62, z: 7 });
      const cdl = new Label(ui, x + 20, y + 12, '', { font: FONT_TITLE, size: 20, color: GOLD, anchorX: 'center', z: 8 });
      new Panel(ui, { x, y, w: 12, h: 13 }, { radius: 1, top: 0x000000, bottom: 0x000000, border: 0x000000, borderW: 0, alpha: 0.55, z: 5 });
      new Label(ui, x + 2, y - 1, itemKeys[k] ?? '', { font: FONT_TITLE, size: 11, color: GOLD, z: 6 });
      const badge = new Label(ui, x + 31, y + 25, '', { font: FONT_TITLE, size: 14, color: 0xffffff, anchorX: 'center', z: 8 }); // 第 5 批：药水叠层 / 复用型药水层数
      return { icon, cd, cdl, x, y, badge };
    }); // gap 装备 #4：键位 1/2/3/5/6/7（4 留给饰品），可点图标，显示冷却
    H.gold = new Label(ui, L.goldX, L.goldY, '', { font: FONT_TITLE, size: 17, color: GOLD, anchorX: 'center' });
    new Button(ui, { x: L.btnX, y: by + 14, w: 78, h: 34 }, '商店', () => toggleShop(), { size: 14, keyHint: 'P' });
    new Button(ui, { x: L.btnX, y: by + 54, w: 78, h: 34 }, '计分板', () => { state.scoreboard = !state.scoreboard; if (state.scoreboard) hudSound.play('scoreOpen'); refreshScoreboard(); }, { size: 13, keyHint: 'Tab' });
    H.lock = new Button(ui, { x: L.btnX, y: by + 94, w: 78, h: 34 }, '锁定视角', () => toggleCamLock(), { size: 12, keyHint: 'Y' }); H.lock.setActive(cam.locked);
  } else {
    H.buffs = new PlayerBuffs(ui); H.buffs.build(L.buffsPosX, L.buffsPosY, L.buffsNegX, L.buffsNegY); // M5.3c + 第 2 批原版区域/边框
  }
  for (const o of scrHud.root.children) if (!before.has(o)) barNodes.push(o);
  return L;
}
/** gap B7：开局按本局装配定 D/F 两格（峡谷恒有；大乱斗 = 装配非空）。只有桌面 HUD 要重建（手机 HUD 的 D/F 是触屏按钮，按装配自己显隐）；和已建的一样就不动 */
function ensureSumHud() {
  if (touchHud) return; const rift = CFG.id === 'map11'; const want = rift || !!W?.summoners?.hasLoadout();
  if (want === barSum) return;
  const gone = new Set(barNodes); barNodes.forEach(o => o.removeFromParent());
  const inGone = (o: THREE.Object3D | null) => { for (; o; o = o.parent) if (gone.has(o)) return true; return false; };
  for (const n of ui.nodes) if (inGone(n.obj)) ui.nodes.delete(n); /* 审查 P1-5：ui.nodes 改 Set */ ui.buttons = ui.buttons.filter(b => !inGone(b.obj));
  scrHud.build(() => { const L = buildBar(barW, barH, rift, 'a', undefined, want); buildBar(barW, barH, rift, 'b', L, want); });
}
function buildHud(w: number, h: number) {
  scrHud.build(() => {
    // 顶部比分
    new Panel(ui, { x: w / 2 - 150, y: 0, w: 300, h: 44 }, { radius: 4, alpha: 0.9 });
    H.score = new Label(ui, w / 2, 9, '0  VS  0', { font: FONT_TITLE, size: 22, color: TEXT, anchorX: 'center' });
    H.blueK = new Label(ui, w / 2 - 60, 11, '', { size: 13, color: BLUE, anchorX: 'center' }); H.redK = new Label(ui, w / 2 + 60, 11, '', { size: 13, color: RED, anchorX: 'center' });
    H.time = new Label(ui, w / 2 + 170, 12, '00:00', { font: FONT_TITLE, size: 18, color: TEXT_DIM });
    H.fps = new Label(ui, 12, 10, '', { size: 12, color: TEXT_DIM });
    H.target = new TargetFrame(ui); H.target.build(w, h); // gap #6 第 3 批：目标信息框
    H.team = new TeamFrames(ui); H.team.onSelect = (u: Unit) => { selIn.selected = u; }; H.team.build(w, h); // gap #6 第 4 批：左侧队友头像
    // 底部技能栏
    // M5.3b：有召唤师技能的地图（峡谷）技能栏加宽，R 右边放 D/F 两格，装备/金币/按钮整体右移；大乱斗布局不变
    // gap B7：大乱斗 D/F 两格按本局装配决定（startGame 里 ensureSumHud 按 W.summoners.hasLoadout() 重建底栏）；建 HUD 时还没有对局，先按没装配建（= 旧布局）
    const rift = CFG.id === 'map11';
    const L = buildBar(w, h, rift, 'a');
    // polish 音频：声音设置（总音量 / 音效 / 音乐 / 语音），WebGL 面板
    H.volBtn = new Button(ui, { x: w - 96, y: 8, w: 84, h: 30 }, '声音', () => { H.vol.toggle(); H.volBtn.setActive(H.vol.shown); if (H.vol.shown && H.qp?.shown) { H.qp.set(false); H.qBtn.setActive(false); } }, { size: 13 });
    H.vol = buildVolumePanel(ui, w - 312, 44);
    // 桌面性能：画质面板（自动 / 高 / 中 / 低 + 帧率显示），与声音面板互斥
    H.qBtn = new Button(ui, { x: w - 186, y: 8, w: 84, h: 30 }, '画质', () => { H.qp.toggle(); H.qBtn.setActive(H.qp.shown); if (H.qp.shown && H.vol.shown) { H.vol.set(false); H.volBtn.setActive(false); } }, { size: 13 });
    H.qp = buildQualityPanel(ui, w - 312, 44, quality, perf);
    // 小地图
    // 原版布局：边框 310×311 贴右下角（SourceResolution 1600×1200，Anchor 1,1）；按屏幕高度缩放，再放大 15%（对应原版小地图缩放设置）
    minimap.place(w, h, Math.max(0.75, h / 1200 * 1.15), 2); { const c = minimap.content; MM.x = c.x; MM.y = c.y; MM.s = c.s; }
    H.minimap = new Icon(ui, minimap.rect, null, 3);
    minimap.canvas.dataset.tex = 'minimap'; /* 审查复测 M-2：上传追踪里的名字 */ mmTex?.dispose(); mmTex = new THREE.CanvasTexture(minimap.canvas); mmTex.colorSpace = THREE.NoColorSpace; mmTex.generateMipmaps = false; mmTex.minFilter = THREE.LinearFilter; H.minimap.setTexture(mmTex);
    // 击杀播报 / 死亡倒计时 / 提示
    H.feed = new Label(ui, w - 16, 54, '', { size: 14, color: TEXT, anchorX: 'right', lineHeight: 1.6 });
    H.dead = new Label(ui, w / 2, h / 2 - 120, '', { font: FONT_TITLE, size: 30, color: RED, anchorX: 'center' });
    H.tip = new Label(ui, w / 2, L.tipY, '', { size: 14, color: 0xffd36b, anchorX: 'center' }); // 上移到官方 Buff 区域之上
    buildBar(w, h, rift, 'b', L);
    H.banner = new AnnouncementBanner(ui); H.banner.build(w, h); // M5.3c 中部击杀公告横幅（SourceResolution 1600×1200）
    if (touchHud && CFG.id === 'map11') H.banner.dom = (H.riftAnn ??= new RiftAnnounce()); // T-33 V2：峡谷触屏 = 手游样式横幅（DOM）；大乱斗 / 桌面仍是 WebGL 原样式
    if (touchHud && CFG.id === 'map11') H.riftDeath ??= new RiftDeath(); // A3：手机阵亡 → 死亡回放卡片（电脑 / 大乱斗不变）
    bindFogDisplay({ // M5.4：血条 / 描边 / 飘字 / 公告 / 小地图 / 特效 的可见性挂接（只在这里集中一次）
      world: () => W, team: () => PLAYER_TEAM, fogOn: () => state.fog, minimap,
      floating: goldFx.layer, banner: H.banner, vfx,
      fxSystems: () => svfx.systems,
    });
    H.recap = new DeathRecapPanel(ui, scrHud); H.recap.build(w, h); // gap #8 死亡回放（SourceResolution 1600×1200，顶部居中）
    // 计分板
    H.sb = new Panel(ui, { x: w / 2 - 470, y: 70, w: 940, h: 440 }, { radius: 6, alpha: 0.96, z: 20 });
    H.sbTitle = new Label(ui, w / 2, 84, '计分板', { font: FONT_TITLE, size: 20, color: GOLD, anchorX: 'center', z: 21 });
    H.sbRows = [] as { icon: Icon; name: Label; kda: Label; items: Icon[] }[];
    for (let i = 0; i < 10; i++) {
      const y = 124 + i * 38 + (i >= 5 ? 14 : 0); const x = w / 2 - 450;
      const icon = new Icon(ui, { x, y, w: 32, h: 32 }, null, 22);
      const name = new Label(ui, x + 42, y + 7, '', { size: 14, color: i < 5 ? BLUE : RED, z: 22 });
      const kda = new Label(ui, x + 240, y + 7, '', { size: 14, color: TEXT, z: 22 });
      const items = [0, 1, 2, 3, 4, 5].map(k => new Icon(ui, { x: x + 640 + k * 36, y, w: 32, h: 32 }, null, 22));
      H.sbRows.push({ icon, name, kda, items });
    }
    H.sbAll = [H.sb, H.sbTitle, ...H.sbRows.flatMap((r: any) => [r.icon, r.name, r.kda, ...r.items])];
    // 商店（gap 局内商店 #1：原版版面，见 src/ui/itemShop.ts）
    if (!H.itemShop) { H.itemShop = new ItemShopUI(ui, scrHud, shopHost); H.itemShop.onEvent((e: { type: string; itemId?: string | null }) => hudSound.shopEvent(e.type, e.itemId ? itemTier(e.itemId) : undefined)); } H.itemShop.build(w, h); // M5.5 第 4 批：商店音效只订阅 UI 事件（不进模拟）
  });
}
function buildShopItems() { H.itemShop?.build(canvas.clientWidth, canvas.clientHeight); }
let tcFlags = ''; function syncTcFlags() { const k = (state.shopOpen ? 's' : '') + (state.scoreboard ? 'b' : ''); if (k === tcFlags) return; const r = document.getElementById('tc-root'); if (!r) return; tcFlags = k; r.classList.toggle('shop-open', !!state.shopOpen); r.classList.toggle('sb-open', !!state.scoreboard); } // full_playtest_v4
function setShop(on: boolean) { state.shopOpen = on; H.itemShop?.setOpen(on && !touchHud); } // 手机版 M2：触屏设备用手机商店（src/ui/touch/mobileShop.ts），电脑版商店不开
function toggleShop() { setShop(!state.shopOpen); }
/** 商店界面只调这个：能不能买由这里（W.canShop / 栏位 / 金币）判断，界面自己不判断；提示文字在这里出 */
const shopHost: ItemShopHost = {
  shop: () => shop, mapId: () => CFG.id, ownedIds: () => (player ? player.items : []), gold: () => (player ? player.gold : 0), canShop: () => !!player && W.canShop(player),
  close: () => setShop(false),
  tryBuy: it => {
    const r = (order('buy', { item: it.id }) ?? 'ok') as BuyResult; // 差价购买 + 栏位 / 金币 / 距离判断都在 world 里（联机第 ② 步：走指令；单机立即执行，结果同步拿到）
    if (r === 'far') flashTip('只能在泉水附近或阵亡时购买'); else if (r === 'full') flashTip('装备栏已满'); else if (r === 'gold') flashTip('金币不足'); else if (r === 'limit') flashTip('已达持有上限（同类药水只能带一种 / 已装备该饰品）'); else if (r === 'level') flashTip('等级不够（需要 9 级）'); else refreshItems();
    return r;
  },
  sell: idx => { const id = player.items[idx]; if (!id) return null; if (!order('sell', { idx })) { flashTip('只能在泉水附近或阵亡时出售'); return null; } refreshItems(); return id; },
  undo: () => { const r = (order('undo', {}) ?? null) as { kind: 'buy' | 'sell'; id: string } | null; if (r) refreshItems(); return r; }, canUndo: () => !!player && W.hist.size(player) > 0 && W.canShop(player),
  champion: () => player?.def?.id ?? '',
  recipes: () => recipes, plan: it => (player && recipes ? recipes.plan(it.id, player.items) : null),
};
let tipUntil = 0; function flashTip(s: string) { H.tip.set(s); tipUntil = performance.now() + 1800; }
function refreshItems() { H.items.forEach((slot: any, k: number) => { const ic = slot.icon ?? slot; const id = player.items[k]; const it = shop.find(s => s.id === id); if (it) { ic.setUrl(it.icon); ic.setVisible(true); } else ic.setVisible(false); }); }
function refreshScoreboard() {
  H.sbAll.forEach((n: any) => n.setVisible(state.scoreboard));
  if (!state.scoreboard) return;
  const list = [...W.champions(100), ...W.champions(200)];
  list.forEach((c, i) => {
    const r = H.sbRows[i]; if (!r) return;
    if (!(r as any).set) { r.icon.setUrl(c.def!.dd.icon); (r as any).set = true; }
    r.name.set(`${c.name}${c === player ? '（你）' : ''}  Lv${c.level}`);
    r.kda.set(`${c.k} / ${c.d} / ${c.a}      补刀 ${c.cs}      金币 ${Math.round(c.goldEarned)}      对英雄伤害 ${Math.round(c.dmgToChamps)}${c.alive ? '' : `   复活 ${Math.ceil(c.respawnAt - W.time)}s`}`);
    r.items.forEach((ic: Icon, k: number) => { const it = shop.find(s => s.id === c.items[k]); if (it) { if ((ic as any).url !== it.icon) { ic.setUrl(it.icon); (ic as any).url = it.icon; } ic.setVisible(true); } else ic.setVisible(false); });
  });
}
function buildEnd(w: number, h: number, winner: Team, show = true) {
  scrEnd.clear();
  if (frontView) { buildEndTouch(winner, show); return; } // 手机版 M3：触屏走手机横屏布局（桌面照旧）
  scrEnd.build(() => {
    const win = winner === PLAYER_TEAM;
    // M3：结算用原版 postgame 背景 + 嚎哭深渊胜负图标（VICTORY/DEFEAT 是 Beaufort 排字，前端素材里没有横幅贴图）
    new Icon(ui, { x: 0, y: 0, w, h }, FRONT_TEX.postBg, -10, { fit: 'cover' });
    new Panel(ui, { x: 0, y: 0, w, h }, { radius: 0, top: 0x000000, bottom: 0x000000, border: 0, borderW: 0, alpha: 0.35, z: -9 });
    new Icon(ui, { x: w / 2 - 260, y: 34, w: 104, h: 104 }, `/riot/frontend/postgame/icon-${win ? 'victory' : 'defeat'}.png`, 2);
    new Label(ui, w / 2 + 20, 56, win ? 'VICTORY' : 'DEFEAT', { font: FONT_TITLE, size: 64, color: win ? GOLD : RED, anchorX: 'center' });
    new Label(ui, w / 2 + 20, 150, `${win ? '胜利' : '失败'} · 用时 ${fmtTime(W.time)}`, { size: 20, color: TEXT, anchorX: 'center' });
    new Panel(ui, { x: w / 2 - 470, y: 200, w: 940, h: 460 }, { radius: 6, alpha: 0.95 });
    // 各列单独排版、居中对齐（等宽空格对不齐）
    const COLS: [string, number][] = [['等级', 300], ['击杀 / 阵亡 / 助攻', 375], ['补刀', 450], ['金币', 505], ['对英雄伤害', 570], ['装备', 748]];
    new Label(ui, w / 2 - 430, 214, '英雄', { size: 13, color: TEXT_DIM });
    COLS.forEach(([t, dx]) => new Label(ui, w / 2 - 430 + dx, 214, t, { size: 13, color: TEXT_DIM, anchorX: 'center' }));
    [...W.champions(100), ...W.champions(200)].forEach((c, i) => {
      const y = 242 + i * 40 + (i >= 5 ? 16 : 0); const x = w / 2 - 430;
      new Icon(ui, { x, y, w: 32, h: 32 }, c.def!.dd.icon, 3);
      new Label(ui, x + 42, y + 7, `${c.name}${c === player ? '（你）' : ''}`, { size: 14, color: c.team === 100 ? BLUE : RED });
      [String(c.level), `${c.k} / ${c.d} / ${c.a}`, String(c.cs), String(Math.round(c.goldEarned)), String(Math.round(c.dmgToChamps))].forEach((t, k) => new Label(ui, x + COLS[k][1], y + 7, t, { size: 14, color: TEXT, anchorX: 'center' }));
      c.items.forEach((id, k) => { const it = shop.find(s => s.id === id); if (it) new Icon(ui, { x: x + 640 + k * 36, y, w: 32, h: 32 }, it.icon, 3); });
    });
    new Button(ui, { x: w / 2 - 110, y: 676, w: 220, h: 52 }, flow ? '继续' : '再来一局', () => { if (flow) backToLobby(); else location.search = ''; }, { size: 18, skin: { normal: FRONT_TEX.find, hover: FRONT_TEX.findOver } });
  });
  const summary = flow?.settleMatch?.({
    winner,
    time: W?.time ?? 0,
    playerWon: !!player && winner === player.team,
    k: player?.k ?? 0,
    d: player?.d ?? 0,
    a: player?.a ?? 0,
  });
  if (summary) mountEndRewards(ui, scrEnd, w, h, summary);
  if (show) ui.show('end'); else scrEnd.setVisible(false);
}
/** 手机版 M3：触屏结算页（接线：数据和桌面版同源，排版在 src/ui/touch/mobileEnd.ts） */
function buildEndTouch(winner: Team, show: boolean, dbgSummary?: GrantSummary) { // dbgSummary：只给 __game.wrEnd 截图用（gap/wr_ui batch2「你获得了」），正常结算不传
  const summary = dbgSummary ?? flow?.settleMatch?.({ winner, time: W?.time ?? 0, playerWon: !!player && winner === player.team, k: player?.k ?? 0, d: player?.d ?? 0, a: player?.a ?? 0 }) ?? null;
  const rows = [...W.champions(100), ...W.champions(200)].map(c => ({ icon: c.def!.dd.icon, name: c.name, me: c === player, blue: c.team === 100, level: c.level, k: c.k, d: c.d, a: c.a, cs: c.cs, gold: Math.round(c.goldEarned), dmg: Math.round(c.dmgToChamps), items: c.items.map(id => shop.find(s => s.id === id)?.icon ?? '') }));
  if (W.classic) { // T-33 P-A1：峡谷走新结算页；大乱斗照旧 mobileEnd
    const icon = (id: string | undefined) => (id ? shop.find(s => s.id === id)?.icon ?? '' : '');
    const rrows = [...W.champions(100), ...W.champions(200)].map(c => ({ champ: c.def!.id, icon: c.def!.dd.icon, name: c.name, me: c === player, blue: c.team === 100, level: c.level, k: c.k, d: c.d, a: c.a, gold: Math.round(c.goldEarned), dmg: Math.round(c.dmgToChamps), items: c.items.map(id => icon(id)),
      trinket: icon(TRINKET_ID[W.wards?.states.get(c)?.slot ?? '']), spells: (W.summoners?.slots(c) ?? []).map(s => summonerIcon(s, c)) }));
    buildRiftEnd({ ui, scr: scrEnd, cw: canvas.clientWidth, ch: canvas.clientHeight, rect: frontView!.safeRect(false), win: winner === PLAYER_TEAM, time: fmtTime(W.time), rows: rrows, summary, key: outro ?? scrEnd,
      button: { label: flow ? '返回大厅' : '再来一局', onClick: () => { if (flow) backToLobby(); else location.search = ''; }, home: flow ? () => backToLobby(true) : undefined } });
    if (show) ui.show('end'); else scrEnd.setVisible(false);
    return;
  }
  buildMobileEnd({ ui, scr: scrEnd, cw: canvas.clientWidth, ch: canvas.clientHeight, rect: frontView!.safeRect(false), win: winner === PLAYER_TEAM, time: fmtTime(W.time), rows, postBg: FRONT_TEX.postBg, summary,
    button: { label: flow ? '继续' : '再来一局', onClick: () => { if (flow) backToLobby(); else location.search = ''; }, skin: { normal: FRONT_TEX.find, hover: FRONT_TEX.findOver } } });
  if (show) ui.show('end'); else scrEnd.setVisible(false);
}
const fmtTime = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

// ---------------- 加载 ----------------
async function loadAll() {
  loadLabel.set('加载地图与导航格…');
  const mlb = new MapLoadBar(t => loadLabel.set(`加载地图与导航格… ${t}`)); const offMapP = onMapProgress((l, t) => mlb.progress(l, t)); // B3：只有分段 map（峡谷包）才有进度；大乱斗单文件包不触发
  if (__DEBUG_HOOKS__) (window as any).__mapLoadBar = mlb;
  map = await MapView.create(renderer, CFG.id).finally(offMapP); world3.add(map.root);
  const billboard = await createBillboard(renderer, { mapId: CFG.id });
  if (billboard) world3.add(billboard);
  await loadFogOverlay(renderer, CFG.id); // M5.4 原版 fogofwaroverlay
  if (CFG.id === 'map11' && !NO_RIFT) { rtv = await RiftTerrainView.create(renderer, map, quality.mobile); if (rtv && params.get('riftinfernal') === '1') rtv.setInfernal(true); rev = new RiftElementsView(renderer, scene, toThree, (x, z) => (nav ? nav.height(x, z) : 0)); if (__DEBUG_HOOKS__) { (window as any).__riftTerrain = rtv; (window as any).__riftEl = rev; } } // gaps B9：数据缺失 = null（不影响对局）
  const nm = map.data.manifest; nav = new NavGrid(nm.navgrid, map.data.navFlags, map.data.navHeights);
  (await loadIndex()).forEach(e => index.add(e.id));
  loadLabel.set(`加载规则数据（${CFG.id}.bin / CommunityDragon / Data Dragon）…`);
  const ver = await ddragonVersion(); ddVerG = ver;
  // 可上场英雄：名单里同时有 技能表 + 规则数据 + 默认/红方皮肤模型 的（并行同事新增的英雄配好数据后自动出现）
  const cands = ROSTER.filter(r => SPELLS[r.id] && index.has(`${r.key}_skin0`) && index.has(`${r.key}_skin${r.red}`));
  const loaded = await Promise.all(cands.map(async r => { try { const [dd, rules] = await Promise.all([loadChampion(r.id), loadChampRules(r.id)]); return { r, d: { id: r.id, key: r.key, name: dd.name, dd, rules, spells: SPELLS[r.id], ranged: dd.stats.attackrange > 300, skinRed: r.red } as ChampDef }; } catch { missing.push(`规则数据：${r.id}`); return null; } }));
  const ok = loaded.filter(Boolean) as { r: RosterEntry; d: ChampDef }[]; defs = ok.slice(0, 5).map(o => o.d); lineup = ok.map(o => o.r); pool = ok.map(o => o.d); // M4：pool = 全部可上场英雄（?blue=&red= 任选），defs = 选英雄页
  const [rules, items, rb] = await Promise.all([loadMapRules(CFG.id), loadShop(ver, CFG.id), loadRecipes(ver)]); shop = items; recipes = rb;
  (window as any).__rules = rules;
  // 预加载特效贴图
  const texs = new Set<string>(); const walk = (o: any) => { if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if ((k === 'tex' || k === 'trail') && typeof v === 'string') texs.add(v); else walk(v); } };
  defs.forEach(d => walk(d.spells)); walk(SHARED_VFX); vfx.preload([...texs]); sfx.preload(NEXUS_FX_TEX); if (!FX_OLD) void svfx.preload();
  if (cfx) { cfx.register(pool); await cfx.ready; } // M5 英雄技能原版特效（defs 先到位，第一发技能就是新特效）
  if (jfx) await jfx.ready; // M5.3c 野怪光环包
  if (smfx) await smfx.packReady; // gap B8 召唤师技能包（缺失也安全）
  if (wfx) await wfx.ready; // M5.4 眼/扫描（大乱斗无守卫，包缺失也安全）
  if (ffx) await ffx.ready; // M5.5 泉水激光包
  if (rfx) await rfx.ready; // M5.5 第 2 批：回城特效包
  return rules;
}

/** 开局。lu 给出时用前后流程选好的阵容（蓝方第 1 位是玩家），onProgress 报告模型加载进度（加载界面用） */
/** r3 整局回大厅泄漏（gpu_fullmatch）：第一次开局前 UI 贴图缓存的快照（回大厅时释放这之后加载的贴图的 GPU 纹理）；lastEvict = 上次回大厅释放的数量（调试钩子读） */
let uiTexMark: Set<string> | null = null; let lastEvict: Record<string, number> | null = null;
async function startGame(champId: string, lu?: { blue: string[]; red: string[] }, onProgress?: (p: number) => void) {
  uiTexMark ??= ui.texMark(); // 只在第一次开局前取一次
  flow?.resetSettle();
  if (!lu) { state.phase = 'loading'; ui.show('loading'); loadLabel.set('进入对局…'); }
  if (!(window as any).__rules && loadReady) await loadReady;
  const rules = (window as any).__rules; reseed(1);
  const np = netFlow?.take() ?? null; NETG = np?.game ?? null; // 联机第 ③ 步：开局参数（种子 / 阵容 / 真人座位）来自房主
  matchSeed = np ? np.setup.seed : SEED || 1 + Math.floor(Math.random() * 2147483645); // 联机第 ② 步：模拟种子（联机由房主广播）
  if (__DEBUG_HOOKS__ && rules.riftTerrain && params.get('riftforce')) { rules.riftTerrain.force = params.get('riftforce')!; rules.riftTerrain.forceAt = Number(params.get('riftat') ?? 0); } if (rules.riftTerrain && params.get('riftinfernal') === '1') rules.riftTerrain.infernal = true; // 第 2 阶段：炼狱残留层开关（默认关） // gaps B9 截图 / 测试：?riftforce=earth&riftat=秒
  W = new World(nav, rules, map.data.manifest.placements, CFG.lanes[CFG.showcaseLane], matchSeed); W.shop = shop; W.recipes = recipes; cfx?.hook(W); const jobs0: Promise<unknown>[] = [];
  { const bs = new URLSearchParams(location.search).get('buffskin'); if (bs && W.jungle) W.jungle.rules.buffSkin = bs; } // M5.3：红/蓝 buff 外观（classic 默认 / current）
  const lp = lu ? { get: (k: string) => (k === 'blue' ? lu.blue.join(',') : k === 'red' ? lu.red.join(',') : null), has: (k: string) => k === 'blue' || k === 'red' } : params;
  // M5.2 峡谷：阵容按分路排（0 上 1 野 2 中 3 下 4 辅），玩家在 ?role= 的位置（缺省中路），其余电脑补位；大乱斗不变
  const classic = W.classic; const myRole = Math.max(0, ROLES.indexOf((params.get('role') ?? 'mid') as Role));
  const LU = classic ? classicLineup(pool, lu ? lu.blue : Object.assign((params.get('blue') ?? '').split(','), { [myRole]: champId }), lu ? lu.red : (params.get('red') ?? '').split(','))
    : pickLineup(pool, lp, champId); // M4：阵容（src/game/lineup.ts）；M3：前后流程选好的阵容走同一函数
  const setRole = (a: Unit, i: number) => { if (classic) { a.ai.role = ROLES[i]; a.ai.off = ROLES[i] === 'support' ? -120 : 0; } else a.ai.off = (i - 2) * 110; };
  const defForMap = (d: ChampDef) => classic ? d : applyAramChampDef(d);
  let got = false; LU.blue.forEach((d, i) => { const me = np ? i === np.seat : !got && d.id === champId && (!classic || !!lu || i === myRole); const a = W.addChampion(defForMap(d), 100, i, me); setRole(a, i); if (me) { player = a; got = true; } });
  LU.red.forEach((d, i) => { const b = W.addChampion(defForMap(d), 200, i); setRole(b, i); });
  { const texs = new Set<string>(); const walk = (o: any) => { if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if ((k === 'tex' || k === 'trail') && typeof v === 'string') texs.add(v); else walk(v); } }; [...LU.blue, ...LU.red].forEach(d => walk(d.spells)); vfx.preload([...texs]); }
  if (np) { // 联机：所有真人座位在每一端都是「玩家控制 + 手动加点」（各端模拟状态必须一致；本机 ?autoplay / ?autolevel 不生效）
    const blueU = W.champions().filter(u => u.team === 100);
    for (const h of np.setup.humans) { const u = blueU.find(x => x.slot === h.seat); if (u) { u.controlled = true; W.setManualLevel(u, true, true); } }
  } else {
    if (AUTOPLAY) player.controlled = false;
    if (!AUTO_LEVEL) W.setManualLevel(player, true, true); // gap #2：玩家手动加点（开局的点退回给玩家自己点）
  }
  { // gap B6/B7：开局装配。联机 = 房主开局参数 NetSetup.summoners（没带 = 不装配 = 旧行为；房主只在全房都是新客户端时才写，见 B7 README）；
    // 单机：?sum=default 按默认表 | ?sum=技能D,技能F 全员相同（B6 调试参数，优先）| 走选人页开局（lu）= 自己选的两格 + 电脑按默认表；直接 ?champ= 进且没 ?sum= = 不装配（旧行为）。?sumai=0 电脑不放
    const sai = params.get('sumai') !== '0';
    let ss: SumSetup | null = null;
    if (np) ss = netSumSetup(np.setup);
    else {
      const sv = params.get('sum');
      if (sv) { const loadout: SumLoadout = {}; for (const u of W.champions()) { const seat = (u.team === 100 ? 0 : 5) + u.slot; if (sv === 'default') loadout[seat] = defaultLoadoutFor(W.classic, u.ai.role as string | undefined, u.def?.dd?.tags); else { const [d, f] = sv.split(','); loadout[seat] = [d || null, f || null]; } } ss = { loadout, ai: sai }; }
      else if (lu && flow) { const pick = flow.sumPickFor(W.classic); ss = { loadout: buildLoadout(W.classic, W.champions().map(u => ({ seat: (u.team === 100 ? 0 : 5) + u.slot, role: u.ai.role as string | undefined, tags: u.def?.dd?.tags, pick: u === player ? pick : undefined })), W.rules.summoners), ai: sai }; }
    }
    if (ss) W.configureSummoners(ss);
    ensureSumHud();
  }
  { // gameplay1 B2 手游符文 WR4：开局配置。联机 = 房主开局参数 NetSetup.runes（没带 = 全员默认页）；单机走选人页 = 自己的自选页（推荐页 = 不配置）。
    // 界面不改世界：只在这里、对局开始前交给 World.runes.configure；没有自选页时不调用（与 WR3 完全相同）
    let rs: RuneSetup | null = null;
    if (np) rs = netRuneSetup(np.setup);
    else if (lu && flow) { const pg = flow.runePageFor(W.classic); if (pg) rs = buildRuneSetup({ [(player.team === 100 ? 0 : 5) + player.slot]: pg }); }
    if (rs && W.runes) { W.runes.configure(rs); for (const u of W.champions()) if (rs.pages[(u.team === 100 ? 0 : 5) + u.slot]) W.champStats(u, false); } // gap B7：桌面 HUD 的 D/F 两格按本局装配
  }
  M = new Match(W, { delay: np ? np.setup.delay : 0, hashEvery: 30 }); // 联机第 ② 步：英雄加完再建（绑定座位）
  NETG?.attach(M);
  gameSound.attach(W, player); jobs0.push(gameSound.preload([...LU.blue, ...LU.red].map(d => d.id)));
  hudSound.attach(W, player); jobs0.push(hudSound.preload()); // gap #3
  // 渲染：建筑（原版摆放）+ 装饰 + 英雄
  const jobs: Promise<unknown>[] = [...jobs0];
  for (const u of W.units) {
    const p = (u as any).placement; if (p) { if (index.has(p.unit)) jobs.push(addView(u, p.unit)); else missing.push(p.name); continue; }
    if (u.kind === 'champion') {
      let skinNo = u.team === 100 ? 0 : u.def!.skinRed;
      if (player && u === player) {
        const sel = selectedSkin(u.def!.id);
        if (typeof sel === 'number' && index.has(`${u.def!.key}_skin${sel}`)) skinNo = sel;
      }
      jobs.push(addView(u, `${u.def!.key}_skin${skinNo}`));
    }
  }
  for (const p of map.data.manifest.placements) {
    if (p.kind !== 'unit' || !p.unit || (p.team === 100 || p.team === 200) && /turret|inhibitor|nexus/.test(p.unit)) continue;
    if (W.units.some(u => (u as any).placement === p)) continue; // M5.2：峡谷红方泉水塔（SRUAP_MageCrystal）已作为对局单位摆放
    if (CFG.skipUnits.some(s => p.unit!.startsWith(s)) || !index.has(p.unit)) continue;
    jobs.push(UnitView.create(renderer, p.unit, 'prop').then(v => { v.root.position.copy(toThree(p.position[0], p.position[1], p.position[2])); v.root.rotation.y = -p.yaw; v.play('idle', { loop: true }); scene.add(v.root); props.push(v); }).catch(() => missing.push(p.name)));
  }
  // 小兵模型预热（几何体/贴图共享）
  for (const s of ['order', 'chaos']) for (const t of ['melee', 'ranged', 'siege', 'super']) jobs.push(UnitView.create(renderer, `${CFG.minionPrefix}${s}minion${t}_skin0`, 'minion').then(v => v.dispose() /* r3 泄漏 round2：预热只为把共享几何 / 材质放进缓存，实例本身不用；原来不 dispose → live 计数每局 +1，小兵共享资源永远 evict 不掉 */).catch(() => missing.push(`${s} ${t} 小兵`)));
  let doneN = 0; jobs.forEach(j => void j.finally(() => onProgress?.(++doneN / jobs.length)));
  await Promise.all(jobs);
  // 血包（原版贴图的简化粒子）
  W.relics.forEach(r => { const s = vfx.sprite({ tex: SHARED_VFX.relic.tex, size: 170, color: SHARED_VFX.relic.color, intensity: 1.3 }); if (s) { s.position.copy(toThree(r.x, nav.height(r.x, r.z) + 70, r.z)); s.visible = false; relicSprites.push(s); } });
  if (!minimap.ready) await minimap.load().catch(e => { console.warn('[minimap] 资源拿不到', e); missing.push('小地图资源'); return minimap; });
  // 快进（截图/调试）
  reseed(2); const ff = NETG ? 0 : Number(params.get('t') ?? 0); for (let t = 0; t < ff; t += 1 / 30) { M!.step(thinkChampion); W.events.length = 0; }
  if (NETG) netCatchUp(); // 联机重连：按指令表从 tick 0 快进到已定稿的 tick
  views.forEach(v => syncView(v, 1));
  H.portrait.setUrl(player.def!.dd.icon); H.ability.setChampion(player.def!.dd);
  refreshItems(); state.scoreboard = false; refreshScoreboard();
  // 桌面性能：开局前 shader 预热 + 贴图预上传（src/render/vfx/warmup.ts），团战第一次放技能 / 第一次看到敌人时不再整帧卡住
  { lookAt(player.x, player.z); const sk = views.get(player.id)?.view.mesh ?? null; perf.prewarmMs = await prewarmShaders(renderer, scene, camera, sk, ui); programsAfterPrewarm = renderer.info.programs?.length ?? 0; perf.progsAtPrewarm = perf.programList(); }
  NETG?.loadedLocal(); // 联机：告诉房主本机加载完了（房主等所有人加载完才开局）
  if (flow && lu) await flow.loadingDone();
  H.banner?.reset(); // M5.3c 中部击杀公告横幅
  H.recap?.reset(); H.riftDeath?.reset(); // gap #8
  lookAt(player.x, player.z); state.phase = 'game'; ui.releaseTex(LOBBY_TEX); /* 审查 P1-6：释放大厅整屏底图（回大厅自动重载） */ ui.show('hud'); flow?.finishLoading();
  setOutroMusicDelay(OUTRO.slowDur); gameSound.startMap();
  FOG.fogOn.value = state.fog ? 1 : 0;
}
/** r3 泄漏 round2：回大厅时 +1。局内异步 addView（野怪 / 守卫 / 小兵出生）若在回大厅之后才加载完，原来照样 scene.add + views.set（views 已清空 → 没人 dispose，
 *  下一局同 id 的新单位 views.set 直接覆盖，旧实例永远留在场景里）。加载完发现代数变了就直接释放 */
let viewGen = 0;
async function addView(u: Unit, id: string) {
  // r3 leakfix 候选 1 + 3：生命周期交给 addViewCore（create 之后任何一步抛错 → 摘表 + dispose；同 id 已有视图 → 见 addViewCore.ts）
  return addViewCore<Unit, UnitView, View>({
    u, gen: viewGen, curGen: () => viewGen, views,
    create: () => UnitView.create(renderer, id, u.kind === 'champion' ? 'hero' : u.kind === 'minion' || u.kind === 'monster' || u.kind === 'ward' ? 'minion' : 'building'),
    build: view => {
      scene.add(view.root); // A-P1-2/5 外观类（只峡谷生效）
      const box = view.worldBox(); const barY = barAnchorY(u, box.max.y); // gap 血条挂点（config/healthbars.json anchor）
      const ref = u.kind === 'champion' ? u.def!.dd.stats.movespeed : u.kind === 'minion' ? 325 : u.kind === 'monster' ? Math.max(250, u.rec.moveSpeed || 335) : 335;
      return { u, view, anim: new Animator(view, ref), barY, deadT: 0 };
    },
    afterSet: v => { syncView(v, 1); v.view.root.rotation.y = -u.face; },
    onError: e => { missing.push(id); console.warn(e); },
  });
}

// ---------------- 视图同步 ----------------
function syncView(v: View, alpha: number) {
  const u = v.u; const x = u.px + (u.x - u.px) * alpha, z = u.pz + (u.z - u.pz) * alpha;
  const p = (u as any).placement; const y = p ? p.position[1] : nav.height(x, z);
  let knock = 0; { const bf = u.buffs; for (let i = 0; i < bf.length; i++) if (bf[i].kind === 'knockup') { knock = 120; break; } } // r3 alloc_p2：原来 some(闭包) 每个单位每帧一个闭包
  v.view.root.position.set(-x, y + knock, z);
}
function processEvents() {
  hudSound.onEvents(W.events); // gap #3：血包拾取 / 技能加点 / 防御塔锁定提示音
  H.banner?.onEvents(W.events, W, player); // M5.3c 中部击杀公告横幅（只读事件，含伤害记账用于抢夺判定）
  H.recap?.onEvents(W.events, W, player); // gap #8 死亡回放（只读事件）
  for (const e of W.events) {
    gameSound.onEvent(e);
    cfx?.onEvent(e); // M5 英雄技能原版特效（同一帧，与 GameSound 同一事件）
    wfx?.onEvent(e); // M5.4 眼/扫描原版特效音效
    ffx?.onEvent(e, W); // M5.5 泉水塔命中点特效
    rfx?.onEvent(e, W); // M5.5 第 2 批：回城特效 / 声音
    wrfx?.onEvent(e, W); // gap/vfx_ingame
    ofx?.onEvent(e, W); // gameplay2：峡谷目标物占位表现（只峡谷）
    if (RIFT_VFX) { riftVfx().onEvent(e); if (efkI && wrfx) efkI.skipRecallArrive = true; efkI?.onEvent(e); } // gap vfx_aim（只峡谷，只读事件）
    if (RIFT_LOOK && e.t === 'item' && e.key === 'stasis') views.get(e.u.id)?.view.setStasis(!!e.on); // 审查 audit_1 A-P1-1：中娅 / 复活甲金身（只读事件）
    switch (e.t) {
      case 'spawn': {
        if (e.u.kind === 'monster' && afx?.claim(e.u)) break; // B7：厄塔汗 / 血玫瑰本机无模型 → 占位圆圈
        if (e.u.kind === 'monster') { const mu = e.u; void addView(mu, (mu as any).model).then(v => { if (v && v.view.data.clips.spawn && mu.alive) v.anim.cast('spawn'); }); break; } // M5.3 野怪：原版模型，出生动作
        if (e.u.kind === 'ward') { void addView(e.u, e.u.ai.model || 'yellowtrinket_skin0'); break; } // M5.4：原版守卫模型
        const side = e.u.team === 100 ? 'order' : 'chaos'; addView(e.u, `${CFG.minionPrefix}${side}minion${e.u.sub}_skin0`); break;
      }
      case 'recall': { const v = views.get(e.u.id); if (v) { if (e.ev === 'start') v.anim.channel(); else if (e.ev === 'interrupt' || e.ev === 'arrive') v.anim.endChannel(); } break; } // M5.5 第 2 批：回城动作（基础皮肤 Recall clip）
      case 'anim': { const v = views.get(e.u.id); if (v) v.anim.cast(e.clip, e.speed); if (tfx && e.u.kind === 'turret' && e.clip === 'attack') tfx.onWindup(e.u); break; }
      case 'vfx': {
        if (!e.s?.tex || cfx?.isOld(e.s)) break; if (tfx && e.s === SHARED_VFX.turret.hit && tfx.ownsHitAt(e.x, e.z)) break; const f = e.follow; const y = nav.height(e.x, e.z);
        vfx.burst(e.s, toThree(e.x, y, e.z), { ground: e.ground, scale: e.scale, follow: f ? () => (f.alive ? toThree(f.x, nav.height(f.x, f.z), f.z) : null) : undefined }); break;
      }
      case 'cone': vfx.cone(e.s, toThree(e.x, nav.height(e.x, e.z), e.z), e.face, e.angle, e.range); break;
      case 'death': { const v = views.get(e.u.id); if (!v) break; v.deadT = 0.001; if (e.u.isStructure) { structureDeath(v); break; } if (!v.view.play('death', { loop: false, fade: 0.1 })) v.view.paused = true; break; }
      case 'respawn': { const v = views.get(e.u.id); if (v) { if (v.wreck) { v.wreck = undefined; void v.view.setSubmeshes((_n, def) => def); } v.deadT = 0; v.gone = false; v.deathSeen = undefined; v.view.root.visible = true; v.view.paused = false; v.anim.state = 'idle'; v.view.play('idle', { loop: true }); v.view.root.scale.y = Math.abs(v.view.root.scale.x); } break; }
      case 'roleQuest': if (player && e.u.team === player.team) { const RQ_TXT: Record<string, string> = { top: '上路任务完成！', mid: '中路任务完成！', bot: '下路任务完成！', jungle: '打野任务完成！', support: '守卫任务完成！' }; feed.unshift({ s: `${e.u.name} (${e.u.name})${RQ_TXT[e.role] ?? '任务完成！'}`, t: performance.now() }); feed.length = Math.min(feed.length, 6); } break; // gameplay1 batch2 B15：友军角色任务完成进队伍消息（stringtable 蓝色 #71BAF6 那组原文「@PlayerAName@ (@PlayerAChamp@)X路任务完成！」；本作没有召唤师名，两处都填英雄名；只峡谷有这个事件）
      case 'level': /* gameplay1 xp_ring：峡谷不再出「升级！」飘字（等级圈代替，见 ui/bars.ts）；升级特效不变 */ if (e.u === player && SHARED_VFX.levelUp) vfx.burst(SHARED_VFX.levelUp, toThree(e.u.x, nav.height(e.u.x, e.u.z), e.u.z), { ground: true, follow: () => toThree(player.x, nav.height(player.x, player.z), player.z) }); break;
      case 'relic': if (relicSprites[e.i]) relicSprites[e.i].visible = e.on; break;
      case 'hexgate': break; // 第 9 项第 3 批：只读事件；飞行靠模拟改坐标，不复用回城动作
      case 'kill': {
        if (e.victim.kind === 'minion' || e.victim.kind === 'ward') break;
        if (e.victim.kind === 'champion' && !e.first && !(playerCanSee(e.victim) || (e.killer && playerCanSee(e.killer)))) break; // M5.4：普通击杀战报在双方都不可见时不进侧边（一血/推塔仍出）
        const who = (u: Unit | null) => (u ? (u.kind === 'champion' ? `${u.team === 100 ? '蓝' : '红'}·${u.name}` : u.kind === 'turret' ? '防御塔' : '小兵') : '小兵');
        const what = e.victim.kind === 'champion' ? `${e.victim.team === 100 ? '蓝' : '红'}·${e.victim.name}` : e.victim.kind === 'turret' ? `${e.victim.team === 100 ? '蓝方' : '红方'}防御塔` : e.victim.kind === 'inhibitor' ? `${e.victim.team === 100 ? '蓝方' : '红方'}水晶枢纽` : '基地水晶';
        feed.unshift({ s: `${e.first ? '【第一滴血】' : ''}${who(e.killer)}  击杀  ${what}`, t: performance.now() }); feed.length = Math.min(feed.length, 6); break;
      }
      case 'monsterKill': { // M5.3：大小龙 / 先锋 / 男爵 / 虚空幼虫击杀提示（M5.3c：去掉己方红/蓝 buff 那条，原版没有）
        if (!['dragon', 'baron', 'herald', 'horde'].includes(e.kind) || !e.killer) break;
        const kn = `${e.killer.team === 100 ? '蓝' : '红'}·${e.killer.name}`;
        feed.unshift({ s: `${kn}  击杀  ${e.victim.name}${e.kind === 'dragon' && e.type !== 'elder' && W.jungle?.soul[e.killer.team] && W.jungle.dragons[e.killer.team].length === 4 ? '（龙魂）' : ''}`, t: performance.now() }); feed.length = Math.min(feed.length, 6); break;
      }
      case 'damage': { const v = views.get(e.u.id); const gy = nav.height(e.u.x, e.u.z); combatFx.onDamage(e, gy + (v ? v.barY * 0.85 : 110), W.time, gy + (v ? v.barY * RIFT_MOBILE_TAKEN_YFRAC : 50)); break; } // gap #1 战斗飘字：只显示与玩家相关的
      case 'heal': case 'manaHeal': { const v = views.get(e.u.id); const y = nav.height(e.u.x, e.u.z) + (v ? v.barY * 0.85 : 110); if (e.t === 'heal') combatFx.onHeal(e, y, W.time); else combatFx.onManaHeal(e, y, W.time); break; } // gap #1 治疗 / 回蓝飘字
      case 'gold': if (e.u === player && e.amount > 0) goldFx.push(e.amount, e.x, e.z, nav.height(e.x, e.z) + 110, W.time); break; // M5 金币飘字：只显示玩家自己获得的
      case 'summonerFx': smfx?.onEvent(e, W); break; // gap B8：雪球 / 传送阶段特效
      case 'summoner': case 'petEvolve': { // M5.3b 惩戒 / 宠物进化：原版特效；惩戒击杀史诗野怪进击杀播报
        smfx?.onEvent(e, W);
        if (e.t === 'summoner' && e.target && !e.target.alive && isEpicMonster(e.target)) { feed.unshift({ s: `${e.u.team === 100 ? '蓝' : '红'}·${e.u.name}  惩戒  ${e.target.name}`, t: performance.now() }); feed.length = Math.min(feed.length, 6); }
        break;
      }
      case 'atakhan': { // gameplay1 batch2 B7（只峡谷）：占位圆圈 + 公告（stringtable 原文）+ 队伍消息
        afx?.onEvent(e, W); const push = (s: string) => { feed.unshift({ s, t: performance.now() }); feed.length = Math.min(feed.length, 6); };
        if (e.ev === 'lock' && e.form && e.side) push(ATK_TXT.lock(e.form, e.side));
        else if (e.ev === 'spawn' && e.form && e.side) H.banner?.enqueue({ id: 'atakhan:spawn', pri: 78, text: ATK_TXT.spawned(e.form, e.side), style: 'text', ally: true }, W.time);
        else if (e.ev === 'slain' && e.team && e.form) { H.banner?.enqueue({ id: `atakhan:${e.team}`, pri: 78, text: ATK_TXT.slain(e.form, e.team === PLAYER_TEAM, false), style: 'text', ally: e.team === PLAYER_TEAM }, W.time); push(`${e.team === 100 ? '蓝方' : '红方'}获得  ${ATK_TXT.reward(e.form)}${e.form === 'ruinous' ? ' · 血花瓣 ×6' : ''}`); }
        else if (e.ev === 'harvest' && e.team && e.n) push(`${e.team === 100 ? '蓝' : '红'}·${e.who?.name ?? ''}  收割血玫瑰  血花瓣 +${e.n}`);
        else if (e.ev === 'falseLife' && e.u) push(`${e.u.team === 100 ? '蓝' : '红'}·${e.u.name}  厄塔汗：伪造生命（凝滞）`);
        break;
      }
      case 'end': startOutro(e.winner, e.nexus); break;
    }
  }
  wrfx?.onStep(W); // gap/vfx_ingame：每个模拟步扫一次艾希 R 弹体（低帧率不漏脱手 / 命中）
  W.events.length = 0;
}
const feed: { s: string; t: number }[] = [];

// ---------------- 建筑摧毁 + 结算前演出（M3） ----------------
const side = (u: Unit) => (u.team === 100 ? 'order' : 'chaos') as 'order' | 'chaos';
/** 建筑被摧毁：水晶 / 水晶枢纽播原版 death 动画，播完切到原版废墟子网格（Khai_destroyed / Destroyed）；防御塔没有 death 动画，直接换原版碎石子网格（*Rubble*）。不再沉到地下。 */
function structureDeath(v: View) {
  const u = v.u; const pos = toThree(u.x, nav.height(u.x, u.z), u.z);
  const red = u.team !== 100;
  if (u.kind === 'turret') {
    v.wreck = 'done'; v.view.paused = true;
    if (FX_OLD) { void v.view.setSubmeshes(n => /rubble/i.test(n)); sfx.play(towerCollapse(side(u)), pos); return; }
    // 原版 Destroyed_seq_B：第 0 帧换 State3 + 碎裂网格粒子（Shatter_03_Right），1.3 秒出 MedRubble_Right
    v.subEv = svfx.clipEvents('turret', red).filter(e => e.type === 'submesh').map(e => ({ t: e.t, show: e.show, hide: e.hide })); v.subVis = new Map();
    applyWreckEvents(v, 0); svfx.play('turret', red, v.view.root); return;
  }
  // 水晶：原版 Death 第 0 帧就显示 Khai_destroyed、隐藏完好网格（动作里的 SubmeshVisibilityEvent，UnitView 按帧触发），
  // 碎裂在动作的约 4.1 秒；演出里跳过前 2.25 秒的晃动，让碎裂对上爆炸特效（慢放中约 1.4 秒真实时间）
  const skip = u.kind === 'nexus' ? NEXUS_DEATH_SKIP : 0;
  if (v.view.play('death', { loop: false, time: skip })) v.wreck = 'anim'; else { v.wreck = 'done'; void v.view.setSubmeshes(n => /destroyed/i.test(n)); }
  v.view.paused = false;
  if (FX_OLD) { if (u.kind === 'inhibitor') sfx.play(towerCollapse(side(u)), pos); if (u.kind === 'nexus') sfx.play(nexusExplosion(side(u)), pos); return; }
  // 原版：系统与死亡动作同在第 0 帧触发；水晶跳过的片头 skip 秒由特效预演、声音从 skip 处开始播（structSound.nexusOffset），三者同一时钟
  if (u.kind === 'inhibitor') svfx.play('inhibitor', red, v.view.root);
  if (u.kind === 'nexus') {
    riftOutroMobile(true); const sys = svfx.play('nexus', red, v.view.root, { startAt: skip, clock: 'nexus' });
    // nexus_v2（德邦 12-07）：峡谷的水晶爆炸不受战争迷雾遮挡（原来敌方水晶附近没有己方视野时，整套爆炸被 fogView.hideFxRoots 藏掉 → 「水晶立着 2 秒什么都没发生」）。只峡谷，大乱斗不变
    if (CFG.id === 'map11') { for (const x of sys) { x.noFog = true; x.tune = RIFT_NEXUS_TUNE; } riftNexusSys.push(...sys); }
  }
}
/** 防御塔死亡后按原版动作里的子网格事件逐个切换 */
/** nexus_v3：峡谷水晶爆炸的参数调整（颜色乘数 / 缩放乘数；非 wad 读数，按参考帧量，README）。smoke = 大烟环 */
/** aram3d v7：原版大烟环调成 WR 手游的暖棕红（?v7=0 保持 7eeab14 的冷灰绿） */
function v7Smoke() { return V7_ON && !FX_OLD; }
const RIFT_NEXUS_TUNE: Record<string, { rgb?: [number, number, number]; scale?: number; radial?: boolean; alpha?: number }> = { smoke: { rgb: v7Smoke() ? [0.66, 0.5, 0.4] : [0.82, 1, 0.88], scale: 1.5, radial: true }, FinalSparks: { radial: true },
  // full_playtest_v4：原版 explosion_fullblack（blackhole 贴图、6500 单位、普通混合）在峡谷近景镜头下把整屏盖成纯黑 2 帧（起爆瞬间 o.t≈3.13 s）→ 缩到水晶周围一圈、透明度 0.25，只留暗角压光
  explosion_fullblack: { scale: 0.35, alpha: 0.25 },
  // aram3d v7 R2（牵手 12-13「像素级 1:1 精修」）：官方起爆是「暗金尖刺爆光 + 压暗画面」，没有整屏过曝白光——原版电脑端中心闪光 / 柔光 / 余辉 / 裂光在 bloom 下叠成 0.5 s 纯白大球，v7 下压暗、偏暖金（非 wad 读数，按参考帧 r_5.2 量）
  ...(v7Smoke() ? { // R5（牵手 12-13「黄不拉几的效果可以去掉」「跟原版根本不一样」）：起爆时罩在水晶上的亮黄 / 黄白大光球、光斑、光环全部关掉，直接过渡到深红裂坑 + 暖棕烟环
    hitFlash: { alpha: 0 }, CenterFlare: { alpha: 0 }, CenterFlare_slowbuild: { alpha: 0 }, Explosion_CenterFlare: { alpha: 0 }, softGlow: { alpha: 0 }, afterGlow: { alpha: 0 },
    LightRays: { alpha: 0 }, GodCrackRays: { alpha: 0 }, Bokeh_Dots: { alpha: 0 }, structureGlow: { alpha: 0 }, GlowMesh: { alpha: 0 }, ringTexture: { alpha: 0 }, ring: { alpha: 0 }, Praxis: { alpha: 0 },
    FinalSparks: { radial: true, alpha: 0.35, rgb: [1, 0.5, 0.35] }, crackGlow: { alpha: 0.5, rgb: [1, 0.25, 0.25] }, CircleFire: { alpha: 0.18, rgb: [0.9, 0.3, 0.25] },
    Explosion_Clumps: { rgb: [0.34, 0.22, 0.17] }, Explosion_DustSpikes: { rgb: [0.5, 0.36, 0.27] } } as RIFT_NEXUS_TUNE_T : {}) };
type RIFT_NEXUS_TUNE_T = Record<string, { rgb?: [number, number, number]; scale?: number; radial?: boolean; alpha?: number }>;
function applyWreckEvents(v: View, t: number) {
  if (!v.subEv?.length || !v.subVis) return; let ch = false;
  while (v.subEv.length && v.subEv[0].t <= t + 1e-6) { const e = v.subEv.shift()!; e.show?.forEach(n => v.subVis!.set(n.toLowerCase(), true)); e.hide?.forEach(n => v.subVis!.set(n.toLowerCase(), false)); ch = true; }
  if (ch) { const m = v.subVis; void v.view.setSubmeshes((n, d) => m.get(n.toLowerCase()) ?? d); }
}
/** 演出参数：慢放倍率 / 慢放时长（真实秒）/ 字样停留 */
/** ?nexusSkip=0：完整播原版 8 秒死亡时间线（与原版录像对时用）；默认 2.25 */
/** nexus_v2（德邦 12-07）：峡谷改为 0.3——参考视频 ref_video_1205 里水晶被拆后约 3.7 s 才出火球（0:01.3 被拆 → 0:05.0 火球，帧见 gaps/gameplay1/nexus_v2/ref_frames），
 *  原版系统爆炸主体在系统时间 4.0 s；金色 LightRays / CenterFlare_slowbuild 在系统 1.0 s 才开始，所以跳过 0.8 s：被拆 0.2 s 就出金光 + 红色吸能光带（InhibitorSuck，0.8–1.9 s），3.2 s 起爆（比参考早约 0.5 s，换「立刻出金光」）。
 *  这些原版发射器原来全被迷雾藏掉了，见 structureDeath。大乱斗仍 2.25。非 wad 读数（按参考帧量）。 */
export const NEXUS_DEATH_SKIP = Number(new URLSearchParams(location.search).get('nexusSkip') ?? (CFG.id === 'map11' ? 0.8 : 2.25));
structSound.nexusOffset = FX_OLD ? 0 : NEXUS_DEATH_SKIP;
/** 水晶死亡动作在演出里的播放倍率（新特效：1.0 实时，与原版声音/特效同一时钟；旧：×1.3） */
const NEXUS_ANIM_RATE = FX_OLD ? 1.3 : 1;
export const OUTRO = { slow: 0.35, slowDur: 3.2, bannerDur: 3.4, camDist: 1750 };
/** T-33（德邦 12-05 13:22）：峡谷单独的结束演出时长（表现层，不进 sim）——录屏 kf_t0002→kf_t0007：水晶爆炸约 4 秒后出 VICTORY 徽章 + 奖励栏。
 *  慢放 2.4 s（横幅在这时出现，原版音效 / 胜负音乐同步）+ 横幅 1.6 s = 4.0 s 进结算第 1 步（胜利页，同一块牌匾 + 奖励栏）。大乱斗保持 3.2 + 3.4。
 *  地图在一次页面加载里不变（换模式会重新加载），所以这里按 CFG.id 改一次；调试脚本仍可改 G.OUTRO。 */
export const OUTRO_RIFT = { slowDur: 5.4, bannerDur: 0.5 }; // video_pixel_1to1_v6：横幅底板白蓝闪光成形（官方「碎晶聚成牌匾」那一闪）后 0.5 s 就交给胜利页自己的爆发 + 牌匾砸落入场，不再先显示一块电脑版银色「胜利」再硬切成金色牌匾
/* nexus_v2（德邦 12-07）：按参考视频重新量（被拆 = 0）：火球 3.7–3.9 s、棕红烟环 3.9–4.8 s、徽章碎晶 4.9 s 起聚、牌匾成形约 6.0 s、奖励栏约 6.9 s 出——火球到碎晶约 1.2 s、到牌匾约 2.3 s。
 *  我们起爆在 3.2 s（见 NEXUS_DEATH_SKIP），横幅 VFX 的底板在 VFX 1.2 s（syncAt）= slowDur 时出现 → slowDur 5.4（VFX 0 s 的碎晶 flipbook 在 4.2 s 开始 = 起爆后 1.0 s），
 *  横幅 1.4 s 后进胜利页（同一块牌匾）共 6.8 s。非 wad 读数（按参考帧量，真机未核实）。 */
/* T-33（牵手 12-05 15:34：手机端峡谷爆炸不如电脑端）重新分配：慢放 2.4 → 2.6、横幅 1.6 不变，共 4.2 s。
 *  注意：水晶死亡动作和爆炸特效走 'nexus' 时钟 = 真实时间（svfx.update 的第二个参数 realDt × NEXUS_ANIM_RATE=1、view.update 同），
 *  慢放 0.35 / 0.6 只作用于模拟和其它特效。爆炸主体在系统时间 4.0（= 跳过的 2.25 s 之后 1.75 s 真实时间）起爆，碎片 shards1 发射到 5.0、DebrisSprites 4.2–4.5 + 寿命 1 s，
 *  所以横幅（在 slowDur 时出现、盖在屏幕中央 = 水晶上）推到 2.6 s：碎裂主体（真实时间 1.75–2.75 s）基本在横幅出现前播完，横幅 1.6 s 里溶解字样走到约 75%（Text Intrp 1.3–3.3）后进胜利页（同一块牌匾）。 */
if (CFG.id === 'map11') Object.assign(OUTRO, OUTRO_RIFT);
/** aram3d v7（Blender 3D 胜利演出）：峡谷手机端胜利不再建电脑版横幅（7eeab14 金牌匾前那 0.4 s 蓝色横幅闪光底板就是它），改成
 *  起爆后约 1.3 s 冰蓝碎晶从水晶处喷出、0.6 s 拼成牌匾面、金框甩入定位，起爆后 2.2 s（= slowDur + bannerDur）交给胜利页（闪光 → 冰晶沉成古铜底 → 「胜利」字 + 3D 羽翼展开）。
 *  按官方录像 ref_video_1205 量：火球 5.2 s → 碎晶 6.5 s → 牌匾成形 7.1 s → 闪光 7.4 s（相对起爆 1.3 / 1.9 / 2.2 s）。失败页 / ?v7=0 仍走 OUTRO_RIFT + EndBanner。 */
export const OUTRO_RIFT_V7 = { slowDur: 5.0, bannerDur: 0.4 };
/** 峡谷：被拆 → 起爆的真实秒数（原版系统爆炸主体 4.0 s − 跳过的片头 NEXUS_DEATH_SKIP） */
const NEXUS_BOOM = 4.0 - NEXUS_DEATH_SKIP;
const v7Rift = () => CFG.id === 'map11' && V7_ON && !FX_OLD;
let burstV7: NexusBurstV7 | null = null; let burstT = 0;
let outro: { t: number; winner: Team; nexus: Unit; banner: boolean; done: boolean; prebuilt?: boolean; cut: 'out' | 'in' | 'none'; cutT: number } | null = null;
/** 转场：镜头离水晶较远时不平移扫过地图，先淡出到黑、直接切到水晶、再淡入 */
const CUT = { far: 1400, out: 0.22, in: 0.35 };
/** T-33：峡谷手机端的结束演出——触屏 HUD 淡出（#tc-root.outro，CSS 在 touchStyle.ts），粒子按满密度播（手机低档默认 40% / 单发射器 96 个，爆炸明显比电脑弱）。
 *  只在 map11 + 手机画质档表时生效；回大厅时 quality.apply() 恢复档位数值、去掉 outro 类。大乱斗不走这里。 */
let riftVfxSaved: { rateScale: number; maxPerEmitter: number } | null = null;
function riftOutroMobile(on: boolean) {
  if (CFG.id !== 'map11' || !quality.mobile) return;
  document.getElementById('tc-root')?.classList.toggle('outro', on);
  if (on) { riftVfxSaved ??= { rateScale: vfxPerf.rateScale, maxPerEmitter: vfxPerf.maxPerEmitter }; vfxPerf.rateScale = 1; vfxPerf.maxPerEmitter = MAX_PER_EMITTER; } else { riftVfxSaved = null; quality.apply(); }
}
/** nexus_v2（德邦 12-07 性能备忘）：峡谷水晶爆炸系统（noFog，不受迷雾裁剪）在演出结束进结算页时 0.6 s 淡出并销毁，
 *  不再带着 structureGlow / GroundScorch（粒子寿命被 MAX_LIFE 截到 30 s）在结算页后面一直画；手机的粒子满密度也在这时恢复成画质档的数值（单发射器上限仍是 MAX_PER_EMITTER=256）。只峡谷 */
let riftNexusSys: { fadeOut(sec?: number): void; disposed: boolean }[] = [];
function riftOutroRelease() {
  if (CFG.id !== 'map11') return;
  for (const s of riftNexusSys) if (!s.disposed) s.fadeOut(0.6);
  riftNexusSys = [];
  if (riftVfxSaved) { vfxPerf.rateScale = riftVfxSaved.rateScale; vfxPerf.maxPerEmitter = riftVfxSaved.maxPerEmitter; riftVfxSaved = null; }
}
function startOutro(winner: Team, nexus: Unit) {
  riftOutroMobile(true);
  const tgt = toThree(nexus.x, nav.height(nexus.x, nexus.z), nexus.z); const far = Math.hypot(cam.target.x - tgt.x, cam.target.z - tgt.z) > CUT.far;
  outro = { t: 0, winner, nexus, banner: false, done: false, cut: far ? 'out' : 'none', cutT: 0 }; W.afterWin = true;
  if (CFG.id === 'map11') { Object.assign(OUTRO, v7Rift() && winner === PLAYER_TEAM ? OUTRO_RIFT_V7 : OUTRO_RIFT); setOutroMusicDelay(OUTRO.slowDur); } // aram3d v7：胜利走 v7 时间轴
  if (v7Rift()) { burstV7?.dispose(); burstV7 = new NexusBurstV7(scene, tgt); burstT = 0; if (winner === PLAYER_TEAM) void preloadVictory3d(); } // aram3d v7
  cam.locked = false; H.lock?.setActive(false); setShop(false); state.scoreboard = false; refreshScoreboard();
  buildOutro(ui.width, ui.height, winner); ui.show('outro');
}
function buildOutro(w: number, h: number, winner: Team) {
  scrOutro.clear();
  scrOutro.build(() => {
    const win = winner === PLAYER_TEAM; H.outro = {} as any;
    H.outro.black = new Panel(ui, { x: 0, y: 0, w, h }, { radius: 0, top: 0x000000, bottom: 0x000000, border: 0x000000, borderW: 0, alpha: 0, z: -2 });
    // 前端素材里没有原版 VICTORY/DEFEAT 横幅贴图（客户端是排字），这里用 Beaufort 字体 + 嚎哭深渊原版胜负图标
    H.outro.dim = new Panel(ui, { x: 0, y: h / 2 - 150, w, h: 300 }, { radius: 0, top: 0x000000, bottom: 0x000000, border: 0x000000, borderW: 0, alpha: 0.45 });
    H.outro.icon = new Icon(ui, { x: w / 2 - 80, y: h / 2 - 190, w: 160, h: 160 }, `/riot/frontend/postgame/icon-${win ? 'victory' : 'defeat'}.png`, 4);
    H.outro.word = new Label(ui, w / 2, h / 2 - 20, win ? 'VICTORY' : 'DEFEAT', { font: FONT_TITLE, size: 110, color: win ? 0xf0e6d2 : 0xe8a8a8, anchorX: 'center', z: 6 });
    H.outro.glow = new Label(ui, w / 2, h / 2 - 20, win ? 'VICTORY' : 'DEFEAT', { font: FONT_TITLE, size: 110, color: win ? GOLD : RED, anchorX: 'center', z: 5 });
    H.outro.sub = new Label(ui, w / 2, h / 2 + 108, win ? '胜利 · 敌方基地水晶已被摧毁' : '失败 · 我方基地水晶已被摧毁', { size: 22, color: TEXT, anchorX: 'center', z: 6 });
  });
  // nexus_v2（德邦 12-07）：峡谷的横幅压在画面上半部、宽约屏宽 42%（参考视频），直接落在胜利页那块牌匾的位置和尺寸上（riftEnd.ts victory()：宽 min(42% 屏宽, 380)、中心 0.356 屏高）。
  // 底板发射器 birthScale 175×90 → 350 粒子单位宽、offset (3, 73)（wad）；大乱斗不传 layout，仍按原版屏幕正中 1600×1200 缩放
  const riftLayout = CFG.id === 'map11' ? (bw: number, bh: number) => { const pw = Math.min(bw * 0.42, 380), k = pw / 350; return { cx: bw / 2 - 3 * k, cy: bh * 0.356 + 73 * k, s: k }; } : undefined;
  if (v7Rift() && winner === PLAYER_TEAM) { // aram3d v7：不建电脑版横幅；Blender 3D 碎晶聚拢层（T = 0 碎晶喷出，T = V7_HANDOFF 进胜利页，牌匾位置 / 尺寸与 riftEnd.ts victory() 一致）
    const cw = canvas.clientWidth, ch = canvas.clientHeight, k = ch / 393, t0 = OUTRO.slowDur + OUTRO.bannerDur - V7_HANDOFF;
    scrOutro.build(() => { new Victory3DView(ui, { x: 0, y: 0, w: cw, h: ch }, cw / 2, 163 * k, 100 * k, () => (outro ? outro.t - t0 : -1), 4); });
    for (const n of ['dim', 'icon', 'word', 'glow', 'sub']) (H.outro as any)[n]?.setVisible?.(false);
  } else { H.endBanner = new EndBanner(ui, scrOutro, winner === PLAYER_TEAM, riftLayout); H.endBanner.hideLegacy(H.outro); } // gap #9 原版胜负横幅（替换上面的排字横幅；转场黑场保留）
  setOutroAlpha(0);
}
function setOutroAlpha(a: number) {
  const o = H.outro; if (!o) return;
  o.dim.mat.uniforms.uAlpha.value = 0.45 * a; o.icon.setOpacity(a);
  for (const l of [o.word, o.sub]) l.text.fillOpacity = a;
  o.glow.text.fillOpacity = a * 0.6; o.glow.text.outlineBlur = 18; o.glow.text.outlineColor = o.glow.text.color; o.glow.text.outlineOpacity = a * 0.8;
  const s = 1.25 - 0.25 * Math.min(1, a); o.word.text.scale.setScalar(s); o.glow.text.scale.setScalar(s);
}
/** 每帧推进演出：返回本帧的时间倍率（慢放） */
function stepOutro(dt: number) {
  const o = outro!; o.t += dt; const n = o.nexus;
  // 镜头：拉到被摧毁的水晶上，缓慢推近
  const tgt = toThree(n.x, nav.height(n.x, n.z), n.z); const k = Math.min(1, dt * 4);
  const black = H.outro.black.mat.uniforms.uAlpha;
  if (o.cut === 'out') { black.value = Math.min(1, o.t / CUT.out); if (black.value >= 1) { cam.target.copy(tgt); cam.dist = OUTRO.camDist - o.t * 60; o.cut = 'in'; o.cutT = o.t; } }
  else if (o.cut === 'in') { black.value = Math.max(0, 1 - (o.t - o.cutT) / CUT.in); if (black.value <= 0) o.cut = 'none'; }
  if (o.cut !== 'out') { cam.target.lerp(tgt, k); cam.dist += (OUTRO.camDist - o.t * 60 - cam.dist) * k; }
  updateCamera();
  H.endBanner?.update(o.t, OUTRO.slowDur); // gap #9 原版胜负横幅（VFX 时间线对齐 OUTRO.slowDur，见 config/end_banner.json）
  if (o.t >= OUTRO.slowDur) { const a = Math.min(1, (o.t - OUTRO.slowDur) / 0.45); setOutroAlpha(a); }
  if (CFG.id === 'map11' && o.cut === 'none') black.value = 0.6 * Math.min(1, Math.max(0, (o.t - (OUTRO.slowDur - 0.9)) / 1.1)); // video_pixel_1to1_v6：官方 WR 爆炸后整屏均匀压暗约 60%，再出 VICTORY；和胜利页底板（0.62）衔接，不跳
  // 结算界面提前 1 秒在后台建好（图标贴图 / 文字排版先加载），切过去时不闪白块
  if (!o.prebuilt && o.t >= OUTRO.slowDur + OUTRO.bannerDur - 1) { o.prebuilt = true; buildEnd(ui.width, ui.height, o.winner, false); }
  if (!o.done && o.t >= OUTRO.slowDur + OUTRO.bannerDur) { o.done = true; state.phase = 'end'; H.banner?.clear(); /* round3 P2：结算页不再压着局内播报（如「我方将派出超级士兵!」） */ ui.show('end'); riftOutroRelease(); }
  return o.t < OUTRO.slowDur ? OUTRO.slow : 0.6;
}

// ---------------- 小地图 ----------------
const minimapToLol = (px: number, py: number) => minimap.uiToLol(px, py);
/** 镜头视锥四角落到地面（LoL 坐标），小地图画镜头框用 */
const mmRay = new THREE.Raycaster(); const mmPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0); const mmHit = new THREE.Vector3();
function cameraFootprint(): [number, number][] | null {
  mmPlane.constant = -cam.target.y; const out: [number, number][] = [];
  for (const [nx, ny] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { mmRay.setFromCamera(new THREE.Vector2(nx, ny), camera); if (!mmRay.ray.intersectPlane(mmPlane, mmHit)) return null; out.push([-mmHit.x, mmHit.z]); }
  return out;
}
/** 小地图一帧的状态（敌方单位按本方视野过滤，M5.4 迷雾接进来后同一个判定） */
function minimapState(): MmState {
  const vis = (u: Unit) => u.team === PLAYER_TEAM || !state.fog || W.isVisibleTo(u, PLAYER_TEAM);
  const EPIC = new Set(['dragon', 'baron', 'herald', 'horde']);
  return {
    T: W.time, playerTeam: PLAYER_TEAM,
    structures: W.units.filter(u => u.isStructure && u.sub !== 'shrine').map(u => ({ x: u.x, z: u.z, kind: u.kind as 'turret' | 'inhibitor' | 'nexus', ally: u.team === PLAYER_TEAM, alive: u.alive, hpPct: u.hp / u.maxHp })),
    camps: (W.jungle?.camps ?? []).map(c => { const live = c.def.kind === 'crab' ? c.units.find(u => u.alive) : undefined; const at = live && vis(live) ? live : null; return { x: at?.x ?? c.def.position[0], z: at?.z ?? c.def.position[1], icon: c.def.icon, type: c.type, up: c.up, nextAt: c.nextAt, epic: EPIC.has(c.def.kind), gone: c.gone }; }),
    minions: W.units.filter(u => u.kind === 'minion' && u.alive && vis(u)).map(u => ({ x: u.x, z: u.z, ally: u.team === PLAYER_TEAM })),
    wards: W.units.filter(u => u.kind === 'ward' && u.alive && vis(u)).map(u => ({ x: u.x, z: u.z, ally: u.team === PLAYER_TEAM, typ: u.ai.wardType as 'yellow' | 'control' | 'blue', hpPct: u.hp / u.maxHp })),
    dead: W.classic ? W.units.filter(u => u.kind === 'champion' && !u.alive && u.team === PLAYER_TEAM).map(u => ({ x: u.x, z: u.z })) /* 阵亡英雄的位置停在死亡点，直到复活 */ : undefined, // A11：峡谷小地图画阵亡的己方英雄（大乱斗不变）
    champions: W.units.filter(u => u.kind === 'champion' && u.alive && vis(u)).map(u => ({ x: u.x, z: u.z, ally: u.team === PLAYER_TEAM, player: u === player, icon: u.def?.dd.icon ?? '', alive: u.alive })),
    frustum: cameraFootprint(),
  };
}

// ---------------- 迷雾贴图 ----------------
let fogMs = 0;
function updateFog(dt: number) { fogMs = updateFogDisplay(dt); } // M5.4：可见度贴图 + 小地图遮罩 + 特效根节点可见性


// ---------------- 输入 ----------------
canvas.addEventListener('contextmenu', e => e.preventDefault());
const uiPos = (e: PointerEvent | MouseEvent) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * (ui.width / r.width), (e.clientY - r.top) * (ui.height / r.height)]; };
let drag: { x: number; y: number; t: THREE.Vector3 } | null = null;
const moveFx = FX_OLD ? null : new MoveClickFx(svfx, (x, z) => (nav ? nav.height(x, z) : 0)); // gap #7
const cursorFx = new GameCursor(canvas, CAPTURE); const ctl = new PlayerControls({ world: () => W, player: () => player, team: PLAYER_TEAM, unitAt: (x, y, en) => unitAtScreen(x, y, en), ground: groundPick, uiBlock: () => state.shopOpen, order, inFlight: () => !!M && !!player && M.queue.inFlight(M.seatOf(player)) > 0 }, cursorFx); // gap #7；联机第 ② 步：order / inFlight
// gap vfx_aim：峡谷技能指示器 / 战斗特效升级 + Effekseer。只在 map11（且非 NO_RIFT 大乱斗生产包）第一次用到时才建对象；大乱斗一个 Object3D / 材质 / script 都不建，不吃 three 的 UUID 随机数。
// ?vfxaim=0 整体关；?aimglow=0 只关发光指示器（回到原版贴图）；?efk=0 只关 Effekseer。全是表现层，只读 W.events / W.projectiles。
const RIFT_VFX = CFG.id === 'map11' && !NO_RIFT && params.get('vfxaim') !== '0';
let turretRangeI: TurretRangeFx | null = null, footRingI: FootRingFx | null = null; // 审查 audit_1（只峡谷，第一次渲染对局帧才建）
let attackRangeI: AttackRangeFx | null = null; // r3 gap #7：电脑按 A / X 选目标期间、手机按住普攻 / 补兵 / 推塔键期间，英雄脚下的普攻范围圈（回大厅 dispose 并置空）
let aimGlowI: AimGlow | null = null, rcfxI: RiftCombatFx | null = null, efkI: EfkFx | null = null;
const riftVisible = (x: number, z: number) => !state.fog || fogSample(x, z) > 0;
const riftBodyY = (u: Unit) => { const v = views.get(u.id); return v ? nav.height(u.x, u.z) + v.barY * 0.55 : null; };
function riftVfx() {
  if (!rcfxI) { rcfxI = new RiftCombatFx({ scene, camera, height: (x, z) => (nav ? nav.height(x, z) : 0), visible: riftVisible, bodyY: riftBodyY, mobile: quality.mobile, playerTeam: () => PLAYER_TEAM }); if (wrfx && params.get('wrskiphit') !== '0') rcfxI.skipHit = (src, slot) => wrfx.ownsHit(src, slot); /* 第九轮：wrfx 接管艾希 R 命中，跳过通用白热命中爆光；?wrskiphit=0 恢复 */ if (wrfx && params.get('wrskipribbon') === '1') rcfxI.skipProj = p => wrfx.owns(p); /* 第七轮：默认保留通用丝带（r6 的 0.25 是量法问题，见 README）；?wrskipribbon=1 才对 wrfx 接管的艾希 R 跳过它 */ if (params.get('efk') !== '0') efkI = new EfkFx(renderer, (x, z) => (nav ? nav.height(x, z) : 0), riftVisible, riftBodyY, quality.mobile); }
  return rcfxI;
}
const tgt = new SpellTargeting({ scene: world3, svfx, world: () => W, player: () => player, height: hVis, ground: groundPick, unitAt: (x, y) => unitAtScreen(x, y, false), canCast: s => canCast(W, player, s), cast: s => castSlot(s), uiBlock: () => state.shopOpen, glow: () => (RIFT_VFX && params.get('aimglow') !== '0' ? (aimGlowI ??= new AimGlow(world3, hVis)) : null) }); // gap #7；gap vfx_aim glow
const outline = new OutlinePass(renderer, id => { const v = views.get(id); if (!v) return null; const u = v.u; return { obj: v.view.root, rel: u === player ? 'self' : (u.team as number) === 300 ? 'neutral' : u.team === PLAYER_TEAM ? 'ally' : 'enemy' }; }); // gap #7
const selIn = new UnitOutlineInput({ world: () => W, player: () => player, team: PLAYER_TEAM, unitAt: (x, y) => unitAtScreen(x, y, false), mouse: () => state.mouse as [number, number], uiBlock: () => state.shopOpen }); // gap #7
if (__DEBUG_HOOKS__) (window as any).__gap7 = { ctl, cursorFx, tgt, moveFx, outline, selIn, screenOf: (u: Unit) => { const v = views.get(u.id); if (!v) return null; const r = canvas.getBoundingClientRect(); const p = v.view.root.position.clone(); p.y += v.barY * 0.45; p.project(camera); return [r.left + (p.x + 1) / 2 * r.width, r.top + (1 - p.y) / 2 * r.height]; } }; // gap #7 录屏用
// 手机版 M1：触控层接线（逻辑在 src/ui/touch/；指令只走 touchCommands.ts 适配层）。桌面（非触屏）不挂，行为不变
const touchHud = wantTouchUi() ? mountTouchHud({
  world: () => W, player: () => player, recall: () => tryRecall(), toggleShop: () => toggleShop(), tip: s => flashTip(s), spellFail: (u, i, c) => hudSound.spellFail(u, i, c), order: (t, a) => order(t, a), // 联机第 ② 步：触控也走指令队列
  phase: () => state.phase, shopOpen: () => state.shopOpen, ground: groundPick, targeting: tgt,
  screenOf: (x, z) => { const r = canvas.getBoundingClientRect(); const v = toThree(x, nav ? nav.height(x, z) : 0, z); v.project(camera); return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height }; },
  // 手机版 M2：镜头 / 计分板 / 小地图 / 商店界面接线（同 Y 键、Tab、小地图左键、商店界面）
  toggleCamLock: () => toggleCamLock(), // 装备主动 / 饰品走 order('useItem'|'ward'|'oracle')（touchCommands.ts），这里只接纯界面动作
  scoreboard: on => { state.scoreboard = on; if (on) hudSound.play('scoreOpen'); refreshScoreboard(); }, lookAt: (x, z) => { cam.locked = false; H.lock?.setActive(false); lookAt(x, z); },
  shop: shopHost, shopSfx: (t, it) => hudSound.shopEvent(t, it ? itemTier(it.id) : undefined), minimap, scoreboardOpen: () => state.scoreboard, camLocked: () => cam.locked, panelOpen: () => !!(H.qp?.shown || H.vol?.shown),
  sumAim: { show: s => sumAimFx.show(s), hide: () => sumAimFx.hide() }, // gap B6：手机 D/F 拖动瞄准的范围指示
  uiButtonAt: (x, y) => !!ui.hit(...ui.clientToUi(x, y)), // M2c：和界面层命中同一套换算（对局里 frame = null，与原来的式子相同）
  relockCam: () => { cam.locked = true; H.lock?.setActive(true); }, // audit_2 P1-5：小地图松手回弹（不播音效）
  extras: NO_RIFT ? undefined : { unitAt: (x, y) => unitAtScreen(x, y, false) }, // 峡谷手机版 B3：增益栏 / 目标框 / 点选单位；生产大乱斗包（NO_RIFT）不给 = 触控层不变
}) : null;
if (__DEBUG_HOOKS__) (window as any).__touch = touchHud;
/** 手机版 M2c：横屏半屏急修 + 安全区（src/ui/touch/frontView.ts）。触屏才建；桌面 null，resize 照旧走 ui.resize */
const frontView = touchHud ? new FrontView({ canvas, ui, front: () => state.phase === 'front' && !!flow, stage: () => flow?.stage ?? '', canRelayout: () => !!flow?.canRelayout(), relayout: () => flow?.relayout(), resize: () => resize(),
  mobileStage: st => !!flow?.mobileOk(st), phase: () => state.phase, endLayout: () => { if (outro && state.phase === 'end') buildEnd(ui.width, ui.height, outro.winner); } }) : null; // M3：手机横屏布局（前端各页 / 结算页）
function itemSlotAt(px: number, py: number): number | null {
  const icons = H.items as { icon: Icon }[] | undefined; if (!icons) return null;
  for (let i = 0; i < icons.length; i++) { const r = icons[i].icon.rect; if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) return i; }
  return null;
}
let ddVerG = '';
let wardAim: 'trinket' | 'control' | null = null; // 第 5 批：饰品 / 控制守卫瞄准态：再按一次同键或左键 = 落在鼠标处，右键 / Esc 取消
let itemAim: number | null = null; // gap 装备 第 6 批：需要点地面的物品栏位（救赎），再按一次同键 = 落在鼠标处
function pressItem(slot: number) {
  if (W.itemNeedsGround(player, slot)) {
    if (itemAim === slot) { const [gx, gz] = groundPick(...state.mouse); useItemP(slot, { x: gx, z: gz }); itemAim = null; } else itemAim = slot;
    return;
  }
  itemAim = null; useItemP(slot);
}
/** 第 3 批：玩家用主动 / 消耗品成功后清撤销栈（Wiki：已使用的装备不能再撤销） */
/** 第 5 批：饰品（键 4）/ 控制守卫。只调 World.wards 的 placeWard / startOracle；落点超出放置距离就取在距离边缘（原版是走过去再放，这里不走位，见 5/README 缺口） */
function pressWard(kind: 'trinket' | 'control') {
  const ws = W.wards; if (!ws || !player.alive) return; const st = ws.trinketState(player);
  if (kind === 'trinket' && st.slot === 'oracle') { wardAim = null; if (!order('oracle', {})) flashTip('扫描透镜还在冷却或没有层数'); return; }
  if (wardAim === kind) { const [gx, gz] = groundPick(...state.mouse); placeWardAt(kind, gx, gz); wardAim = null; } else { wardAim = kind; itemAim = null; }
}
function placeWardAt(kind: 'trinket' | 'control', x: number, z: number) {
  if (!W.wards) return; const st = W.wards.trinketState(player); const type = kind === 'control' ? 'control' : st.slot === 'blue' ? 'blue' : 'yellow'; // 只用来选提示文字
  // 联机第 ② 步：落点夹到放置距离这一步挪进指令执行（commands.ts ward），按执行时英雄位置算
  if (!order('ward', { kind, x: qc(x), z: qc(z) })) flashTip(type === 'control' ? '没有控制守卫（或冷却中）' : '饰品没有层数或冷却中');
}
function useItemP(slot: number, at?: { x: number; z: number }) { order('useItem', at ? { slot, x: qc(at.x), z: qc(at.z) } : { slot }); } // 联机第 ② 步：onHexgateOrder / useItem / 成功清撤销栈都在指令执行里
canvas.addEventListener('pointerdown', e => {
  if (state.phase !== 'game') return; const [px, py] = uiPos(e);
  if (px >= MM.x && px <= MM.x + MM.s && py >= MM.y && py <= MM.y + MM.s) { itemAim = null; const [x, z] = minimapToLol(px, py); if (e.button === 2) order('move', { x: qc(x), z: qc(z) }); else { cam.locked = false; H.lock.setActive(false); lookAt(x, z); } return; }
  if (wardAim !== null) { if (e.button === 0) { const [gx, gz] = groundPick(...state.mouse); placeWardAt(wardAim, gx, gz); } wardAim = null; return; } // 第 5 批：饰品 / 控制守卫落点（左键落下，右键取消）
  if (e.button === 0 && player?.controlled && H.ward) { const k = H.ward.hit(px, py); if (k) { pressWard(k); return; } }
  if (itemAim !== null) { // gap 装备 第 6 批：救赎点地面（CastRange 5500）。左键落点，右键取消
    if (e.button === 0) { const [gx, gz] = groundPick(...state.mouse); useItemP(itemAim, { x: gx, z: gz }); }
    itemAim = null; return;
  }
  if (e.button === 0 && player?.controlled && H.rec?.hit(px, py)) { tryRecall(); return; } // M5.5 第 2 批：点 HUD 回城按钮
  if (e.button === 0 && player?.controlled) { const slot = itemSlotAt(px, py); if (slot !== null) { pressItem(slot); return; } } // gap 装备：点击物品栏图标
  if (tgt.pointerDown(e)) return; // gap #7：指示器左键确认 / 右键取消
  if (ctl.pointerDown(e)) return; // gap #7
  selIn.pointerDown(e); // gap #7 左键点单位 = 选中（不吃事件）：A / X 之后左键、Shift+右键 = 攻击移动
  if (e.button === 2) { rightClick(e.clientX, e.clientY); return; }
  if (e.button === 0) drag = { x: e.clientX, y: e.clientY, t: cam.target.clone() };
});
window.addEventListener('pointerup', () => (drag = null));
canvas.addEventListener('pointermove', e => {
  state.mouse = [e.clientX, e.clientY]; ctl.mouseAt(e.clientX, e.clientY); tgt.mouseAt(e.clientX, e.clientY); // gap #7
  if (sumHold) sumHoldUpdate(); // gap B6
  if (!drag) return; if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6 && cam.locked) { cam.locked = false; H.lock.setActive(false); }
  const k = cam.dist / canvas.clientHeight * 1.1; cam.target.set(drag.t.x + (e.clientX - drag.x) * k, drag.t.y, drag.t.z + (e.clientY - drag.y) * k); updateCamera();
});
canvas.addEventListener('wheel', e => { if (state.shopOpen && H.itemShop) { const r = canvas.getBoundingClientRect(); if (H.itemShop.wheel(e.clientX - r.left, e.clientY - r.top, e.deltaY)) return; } cam.dist = THREE.MathUtils.clamp(cam.dist * Math.pow(1.0015, e.deltaY), 900 * Math.min(1, CAM_SCALE), 4200 * Math.min(1, CAM_SCALE)); /* 桌面 CAM_SCALE=1 → 与原来相同 */ updateCamera(); }, { passive: true });
function groundPick(px: number, py: number) {
  const r = canvas.getBoundingClientRect(); const ndc = new THREE.Vector2(((px - r.left) / r.width) * 2 - 1, -((py - r.top) / r.height) * 2 + 1);
  const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, camera); let y = -185; let hit = new THREE.Vector3();
  for (let i = 0; i < 3; i++) { const t = (y - ray.ray.origin.y) / ray.ray.direction.y; hit = ray.ray.at(t, new THREE.Vector3()); y = nav.height(-hit.x, hit.z); }
  return [-hit.x, hit.z] as [number, number];
}
const uasTmp = new THREE.Vector3();
function unitAtScreen(px: number, py: number, enemyOnly = true) {
  const r = canvas.getBoundingClientRect(); let best: Unit | null = null, bd = 1e9;
  for (const v of views.values()) {
    const u = v.u; if (!u.alive || (enemyOnly && u.team === PLAYER_TEAM) || !W.isVisibleTo(u, PLAYER_TEAM) || u.invuln) continue;
    const p = uasTmp.copy(v.view.root.position); p.y += v.barY * 0.45; p.project(camera); // r3 alloc_p2：复用向量（原来每个单位每次调用 clone 一个）
    const sx = r.left + (p.x + 1) / 2 * r.width, sy = r.top + (1 - p.y) / 2 * r.height;
    const rad = Math.max(28, u.radius / cam.dist * r.height * 1.3); const d = Math.hypot(sx - px, sy - py); if (d < rad && d < bd) { bd = d; best = u; }
  }
  // gameplay2 B8 补充：峡谷植物没有单位模型（不在 views 里），按世界位置 + 半径判定点选；只峡谷（plants 只在 classic 创建），大乱斗 W.plants = null 不进这里
  if (W.plants) for (const u of W.plants.plants) {
    if (!u.alive || (enemyOnly && u.team === PLAYER_TEAM) || !W.isVisibleTo(u, PLAYER_TEAM) || u.invuln || views.has(u.id)) continue;
    const p = toThree(u.x, nav ? nav.height(u.x, u.z) + 60 : 60, u.z); p.project(camera);
    const sx = r.left + (p.x + 1) / 2 * r.width, sy = r.top + (1 - p.y) / 2 * r.height;
    const rad = Math.max(28, u.radius / cam.dist * r.height * 1.3); const d = Math.hypot(sx - px, sy - py); if (d < rad && d < bd) { bd = d; best = u; }
  }
  return best;
}
function hexgateAtScreen(px: number, py: number) {
  const H = W.hexgates; if (!H) return;
  const r = canvas.getBoundingClientRect(); let best: (typeof H.entrances)[number] | undefined, bd = 48;
  for (const g of H.entrances) {
    const p = toThree(g.x, nav.height(g.x, g.z) + 80, g.z); p.project(camera);
    const sx = r.left + (p.x + 1) / 2 * r.width, sy = r.top + (1 - p.y) / 2 * r.height;
    const d = Math.hypot(sx - px, sy - py); if (d < bd) { bd = d; best = g; }
  }
  return best;
}
function rightClick(px: number, py: number) {
  if (!player.alive || !player.controlled) return;
  if (isHexTraveling(W, player)) return; // 飞行中不能改指令（Wiki：travel 不能打断）
  { const F = W.riftTerrain?.fx; if (F?.gates.length) { if (F.isTraveling(player)) return; const [gx, gz] = groundPick(px, py); const g = F.gateAt(gx, gz); if (g && F.canEnter(player, g)) { order('riftgate', { gate: g.idx }); moveFx?.play(g.x, g.z); return; } } } // gaps B9 第 2 阶段：峡谷海克斯门（走指令队列）
  const gate = hexgateAtScreen(px, py) ?? (() => { const [x, z] = groundPick(px, py); return pickHexgateAt(W, x, z); })();
  if (gate) { order('hexgate', { gate: W.hexgates!.entrances.indexOf(gate) }); moveFx?.play(gate.x, gate.z); return; }
  const t = unitAtScreen(px, py);
  if (t && t.targetable !== false && (!t.isStructure || t.targetable)) { order('attack', { target: t.id }); selIn.attacked(t); return; } // gap #7 交互脉冲
  const [x, z] = groundPick(px, py); order('move', { x: qc(x), z: qc(z) }); moveFx?.play(x, z); // gap #7 落点特效
}
window.addEventListener('keydown', e => {
  if (state.phase !== 'game') return; const k = e.key.toLowerCase();
  if (k === 'tab') { e.preventDefault(); if (!state.scoreboard) { state.scoreboard = true; hudSound.play('scoreOpen'); refreshScoreboard(); } return; }
  if (k === 'p') { toggleShop(); return; } if (k === 'escape') { itemAim = null; wardAim = null; tgt.cancel(); sumHoldEnd(false); setShop(false); return; }
  if (k === 'y') { toggleCamLock(); return; }
  if (k === ' ') { lookAt(player.x, player.z); return; }
  if (!player.controlled) return;
  if (ctl.key(e)) return; // gap #7：A / X 攻击移动、J 原地不动（aram.bin 键位）
  if (k === RECALL_CFG.key && W.recall && !e.ctrlKey && !e.altKey && !e.metaKey) { tryRecall(); return; } // M5.5 第 2 批：B 回城（Wiki 默认键）
  if (k === '4' && W.wards && !e.ctrlKey && !e.altKey && !e.metaKey) { pressWard('trinket'); return; } // 第 5 批：饰品键 4
  if (k === 's') { order('stop', {}); return; }
  if (H.lvUp.key(e, player, (i: number) => order('rank', { i }))) return; // gap #2：Ctrl+Q/W/E/R 加点
  const sk = (Object.keys(SUMMONER_CFG.keys) as SumSlot[]).find(s => SUMMONER_CFG.keys[s] === k); // M5.3b D/F 召唤师技能
  if (sk && !e.ctrlKey && !e.altKey && !e.metaKey) { sumKeyDown(sk, e); return; }
  if (!e.ctrlKey && !e.altKey && !e.metaKey) { const itemSlot = itemSlotFromHotkey(k); if (itemSlot !== null) { pressItem(itemSlot); return; } } // gap 装备：1/2/3/5/6/7，不占用 4
  const slot = ({ q: 'Q', w: 'W', e: 'E', r: 'R' } as Record<string, Slot>)[k]; if (!slot) return;
  if (tgt.key(e, slot)) return; // gap #7：普通施法先出指示器（Shift = 快速施法）
  castSlot(slot);
});
/** M5.5 第 2 批：玩家回城（键盘 B / HUD 按钮）。起手 0.5 秒 + 引导 8 秒；移动 / 攻击 / 施法 / 受伤 / 控制 会打断（recall.ts） */
function tryRecall() {
  if (!W.recall) return; const r = order('recall', {}) as string | undefined; if (!r || r === 'off' || r === 'active') return;
  if (r === 'ok') { hudSound.play('recallSelect'); return; }
  flashTip(r === 'dead' ? '' : r === 'busy' ? '正在施法，无法回城' : '被控制中，无法回城');
}
function castSlot(slot: Slot) {
  const [mx, my] = state.mouse; const [x, z] = groundPick(mx, my); const info = spellInfo(player, slot);
  let unit = unitAtScreen(mx, my);
  if (info.cfg?.target === 'unit' && !unit) { unit = W.units.filter(u => u.alive && u.team !== PLAYER_TEAM && !u.isStructure && W.isVisibleTo(u, PLAYER_TEAM) && Math.hypot(u.x - x, u.z - z) < 350).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0] ?? null; }
  const r = order('cast', { slot, x: qc(x), z: qc(z), target: unit ? unit.id : null }); // 联机第 ② 步：onHexgateOrder + tryCast 在指令执行里
  if (!r) hudSound.spellFail(player, SLOTS.indexOf(slot), info.cost); // gap #3
  if (!r) flashTip(player.spells[SLOTS.indexOf(slot)].rank === 0 ? '技能未学习' : player.mp < info.cost ? '法力不足' : info.cfg?.target === 'unit' ? '需要指向敌方目标' : '技能冷却中');
}
/**
 * gap B6 玩家施放召唤师技能（D / F）。四类放法见 src/ui/summonerAim.ts：self / unit 按下就放；point（闪现）/ dir（雪球）按下出范围指示，松开朝鼠标放（点按 = 立刻朝鼠标），Esc / 失焦取消。
 * 只在这里读鼠标 / 模拟状态，放出去走 order('summoner')（指令队列），不在界面回调里改世界。惩戒（unit）的候选顺序与 M5.3b 一致。
 */
let sumHold: SumSlot | null = null;
let sumAimFxI: SumAimFx | null = null; // 第一次出指示才建（没放过召唤师技能的对局：不创建对象，和旧版完全一样）
const sumAimFx = { show: (s: SumShape) => (sumAimFxI ??= new SumAimFx(scene, toThree, hVis)).show(s), hide: () => sumAimFxI?.hide() };
function sumHoldUpdate() {
  if (!sumHold || !W) return; const st = W.summoners?.get(player, sumHold); const kind = st ? sumAimKind(W, player, st) : 'self';
  if (!st || (kind !== 'point' && kind !== 'dir')) { sumHoldEnd(false); return; }
  const [gx, gz] = groundPick(state.mouse[0], state.mouse[1]); sumAimFx.show(sumShape(player, st, kind, gx, gz));
}
function sumHoldEnd(cast: boolean) { const slot = sumHold; sumHold = null; sumAimFx.hide(); if (slot && cast) castSummoner(slot); }
function sumKeyDown(slot: SumSlot, e: KeyboardEvent) {
  if (e.repeat) return; const S = W.summoners; const st = S?.get(player, slot); if (!S || !st) return;
  const kind = sumAimKind(W, player, st);
  if ((kind === 'point' || kind === 'dir') && S.check(player, st, null) === null) { sumHold = slot; sumHoldUpdate(); return; } // 能放才出指示；放不了（冷却 / 定身…）直接走 castSummoner 给提示
  castSummoner(slot);
}
function castSummoner(slot: SumSlot) {
  const S = W.summoners; const st = S?.get(player, slot); if (!S || !st) return;
  const [mx, my] = state.mouse; const [x, z] = groundPick(mx, my); const kind = sumAimKind(W, player, st);
  const pick = sumPick(W, player, st, kind, x, z, unitAtScreen(mx, my, false));
  const args: { slot: SumSlot; target: number | null; x?: number; z?: number } = { slot, target: pick.target ? pick.target.id : null };
  if (pick.x !== undefined && pick.z !== undefined) { args.x = qc(pick.x); args.z = qc(pick.z); }
  if (!order('summoner', args)) flashTip(sumFailTip(st, sumFailWhy(W, player, st, pick.target)));
}
function toggleCamLock() { cam.locked = !cam.locked; H.lock.setActive(cam.locked); hudSound.play(cam.locked ? 'cameraLock' : 'cameraUnlock'); } // gap #3：镜头锁定音
window.addEventListener('blur', () => sumHoldEnd(false)); // gap B6：失焦取消 D/F 瞄准
window.addEventListener('keyup', e => { ctl.keyup(e); /* gap #7 */ if (sumHold && e.key.toLowerCase() === SUMMONER_CFG.keys[sumHold]) sumHoldEnd(true); /* gap B6 */ if (e.key === 'Tab') { e.preventDefault(); state.scoreboard = false; refreshScoreboard(); } });

// ---------------- 主循环 ----------------
function resize() { const w = canvas.clientWidth, h = canvas.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; updateCamera(); if (frontView) frontView.sync(); else ui.resize(w, h); H.banner?.resize(w, h); H.target?.resize(w, h); H.team?.resize(w, h); H.recap?.resize(w, h); H.itemShop?.resize(w, h); }
/** 桌面性能：套用画质档（换档时也走这里）：像素比、粒子密度、小地图 / 迷雾遮罩刷新间隔；热浪扭曲在 frame() 里按档判断 */
quality.onApply = t => {
  const pr = pixelRatioFor(t); if (renderer.getPixelRatio() !== pr) { renderer.setPixelRatio(pr); resize(); }
  applyBloomTier(bloom.o, t.bloom, params); // 审查 P1-1
  vfxPerf.rateScale = t.particleRate; fogPerf.minimapFogInterval = t.minimapMs; mmInterval = t.minimapMs;
  perf.label = quality.label; H.qp?.refresh();
};
quality.apply();
/** T-24（德邦 22:48 选 A → 00:10 改选 C）：峡谷手机端前端页面像素比 = min(DPR, 3) 起步，带帧率自适应；进局或回到大乱斗 / 桌面立刻回画质档上限。
 *  自适应：每 0.5 秒算一次帧率，连续 2 次（≈1 秒）< 55fps 降一档（3 → 2 → 1.5，低于 DPR 的档才有）；
 *          回升有滞后：已降档后连续 16 次（≈8 秒）≥ 58fps 才升一档；升上去后 10 秒内又掉下来 → 这一档封死，本次打开页面期间不再升。
 *          每次换档后 1.5 秒不统计（重建画布 / 着色器编译的卡顿不算）；单帧 ≥ 100ms（切后台 / 卡死）不统计。档位在整个页面生命周期里保留（进局回大厅不重来）。
 *  测试开关：URL 参数 frontpr=<数字> 固定像素比（取 min(DPR, 数字)）并关掉自适应；对比截图 / compare / 录屏（tools/lobby）一律带 frontpr=3。 */
const FRONT_PIXEL_RATIO = 3;
const frontPrParam = params.get('frontpr');
const frontPrFixed = frontPrParam && frontPrParam !== 'auto' && +frontPrParam > 0 ? +frontPrParam : 0;
const frontDpr = () => Math.min(window.devicePixelRatio || 1, FRONT_PIXEL_RATIO);
const frontPrLadder = (() => { const s0 = frontDpr(); return [s0, ...[2, 1.5].filter(v => v < s0)]; })();
const frontAd = { idx: 0, minIdx: 0, bt: 0, bn: 0, low: 0, high: 0, grace: 1.5, t: 0, roseAt: -1e9, active: false, events: [] as { t: number; from: number; to: number; why: string; fps: number }[] };
function frontPrTick(dt: number) {
  const a = frontAd; a.t += Math.min(dt, 0.1);
  if (dt >= 0.1 || document.hidden) { a.bt = a.bn = a.low = a.high = 0; return; }
  if (a.grace > 0) { a.grace -= dt; return; }
  a.bt += dt; a.bn++; if (a.bt < 0.5) return;
  const fps = a.bn / a.bt; a.bt = a.bn = 0;
  a.low = fps < 55 ? a.low + 1 : 0; a.high = fps >= 58 ? a.high + 1 : 0;
  const change = (to: number, why: string) => { a.events.push({ t: +a.t.toFixed(2), from: frontPrLadder[a.idx], to: frontPrLadder[to], why, fps: +fps.toFixed(1) }); a.idx = to; a.grace = 1.5; a.low = a.high = 0; };
  if (a.low >= 2 && a.idx < frontPrLadder.length - 1) { if (a.t - a.roseAt < 10) a.minIdx = a.idx + 1; change(a.idx + 1, '降档'); }
  else if (a.high >= 16 && a.idx > a.minIdx) { a.roseAt = a.t; change(a.idx - 1, '回升'); }
}
function syncPixelRatio() {
  const front = state.phase === 'front' && flow?.hiRes(); let want: number;
  if (!front) { frontAd.grace = 1.5; frontAd.bt = frontAd.bn = frontAd.low = frontAd.high = 0; want = pixelRatioFor(quality.tier); }
  else if (frontPrFixed) want = Math.min(window.devicePixelRatio || 1, frontPrFixed);
  else { frontPrTick(realFrameDt); want = frontPrLadder[frontAd.idx]; }
  if (renderer.getPixelRatio() !== want) { renderer.setPixelRatio(want); resize(); }
}
let realFrameDt = 0.016;
const bloomRoots: THREE.Object3D[] = [];
let realDt = 0; let acc = 0; let frames = 0, fpsT = 0; const STEP = 1 / 30;
function frame(dt: number) {
  audio.tick(dt);
  veilCheck(); // video_pixel_1to1_v6：峡谷手机端切页过渡（见 stageVeil.ts）
  if (state.phase === 'game' || state.phase === 'end') gameSound.frame(dt, -cam.target.x, cam.target.z);
  flow?.update(dt); veilCheck(); stageVeil?.tick(dt); syncPixelRatio(); // v6：flow.update 里切页 / 开局的同一帧就盖上过渡层，不漏首帧
  perf.frameStart();
  if (state.phase === 'front') { renderer.setClearColor(0x010a13, 1); renderer.clear(); ui.render(renderer); perf.frameEnd(false); return; } // 前后流程只画 UI，不画 3D 场景
  if (state.phase === 'game' || state.phase === 'end') {
    const slow = outro && !outro.done ? stepOutro(dt) : outro ? 0.6 : 1;
    perf.begin('sim'); acc += Math.min(0.25, dt) * (outro ? slow : SPEED); if (NETG) netSteps(); else while (acc >= STEP) { M!.step(thinkTimed, STEP); processEvents(); acc -= STEP; } perf.end('sim'); // 联机第 ② 步：tick 开头执行指令 → World.step → 撤销栈清栈（match.ts）
    const alpha = acc / STEP; realDt = dt; renderGame(dt * slow, alpha);
    if (burstV7) { burstT += dt; burstV7.update(burstT - NEXUS_BOOM, renderer.getPixelRatio()); if (burstT > NEXUS_BOOM + 6.5) { burstV7.dispose(); burstV7 = null; } } // aram3d v7：与 outro.t 同一时钟
    if (rtv && W) rtv.update(W); // gaps B9
    if (rev && W) rev.update(W, dt); // gaps B9 第 2 阶段
  }
  const gameView = state.phase === 'game' || state.phase === 'end'; if (gameView) rcfxI?.applyShake(camera, dt); // gap vfx_aim 屏震：只偏移渲染用相机，UI 前还原
  perf.begin('r3d'); renderer.render(scene, camera); perf.end('r3d', true);
  perf.begin('post'); if (bloom.o.enabled && (state.phase === 'game' || state.phase === 'end')) { const rt = bloomRoots; rt.length = 0; rt.push(vfx.root, sfx.root); const ss = svfx.systems; for (let i = 0; i < ss.length; i++) rt.push(ss[i].group); if (burstV7) rt.push(burstV7.glow); bloom.render(camera, rt); } // r3 alloc_p2：原来每帧 map + 两次展开建 3 个数组；顺序同原来
  if (!FX_OLD && quality.tier.distortion) svfx.renderDistortion(camera); // 低档关热浪扭曲（省一次整屏拷贝）
  // gap #7 描边：放在泛光和扭曲之后、UI 之前——描边是清晰的屏幕空间线，放泛光前会被特效光晕盖住、放扭曲前会被热浪扭曲；没有目标时 render 直接返回
  if (state.phase === 'game') outline.render(camera, realDt);
  if (gameView) efkI?.draw(camera); rcfxI?.restoreCamera(camera); // gap vfx_aim：Effekseer 画在泛光 / 描边之后、UI 之前
  perf.end('post', true);
  perf.begin('ui'); ui.render(renderer); perf.end('ui', true);
  perf.frameEnd(state.phase === 'game'); quality.frame(perf.lastMs, state.phase === 'game' && !outro);
  frames++; fpsT += dt; if (fpsT > 0.5) { state.fps = perf.fps; frames = 0; fpsT = 0; } // 桌面性能：原来用截到 0.1 秒的 dt 算，低帧率时会虚高（实际 2 fps 显示 10 fps）；改用真实帧间隔
}
/** 联机第 ③ 步：锁步推进。只跑已定稿的 tick；落后（重连 / 卡顿 / 标签页切到后台）时一帧最多多跑 NET.maxCatchUp 步追上 */
function netSteps() {
  const g = NETG!; g.frame();
  while (acc >= STEP) { if (!g.beforeStep()) { acc = Math.min(acc, STEP); break; } M!.step(thinkTimed, STEP); g.afterStep(); processEvents(); acc -= STEP; }
  for (let k = 0; k < NET.maxCatchUp && g.behind() > g.delay + NET.batch && g.beforeStep(); k++) { M!.step(thinkTimed, STEP); g.afterStep(); processEvents(); }
}
/** 联机重连：开局时按指令表快进（不放特效 / 声音） */
function netCatchUp() { const g = NETG!; let n = 0; const end = g.final; /* 房主的 beforeStep 每步都会把 final 往后推，所以先记下终点 */ while (g.started && !g.needSync && M!.tick <= end && g.beforeStep()) { M!.step(thinkChampion); g.afterStep(); if (W.events.some(e => e.t === 'end')) W.afterWin = true; W.events.length = 0; n++; } /* afterWin 平时由 processEvents 的结束事件置位，快进时也得一致 */ if (n) console.info(`[net] 快进 ${n} tick`); }
const tmp = new THREE.Vector3();
const projLive = new Set<number>();
function renderGame(dt: number, alpha: number) {
  perf.begin('views'); beginViewCull(camera); // 审查 P1-2
  // 单位
  for (const v of views.values()) {
    const u = v.u; syncView(v, alpha);
    const visible = W.isVisibleTo(u, PLAYER_TEAM) || !state.fog;
    if (!u.alive) {
      const t = v.deadT = Math.max(0.001, W.time - (u.deadAt ?? W.time));
      if (v.deathSeen === undefined) v.deathSeen = visible;
      if (u.isStructure) { v.view.root.visible = true; if (v.subEv) applyWreckEvents(v, t); if (v.wreck === 'anim' && (v.view.finished || !v.view.clip || v.view.clipName !== 'death')) { v.wreck = 'done'; void v.view.setSubmeshes(n => /destroyed/i.test(n)); } }
      else if (!v.deathSeen) { v.view.root.visible = false; if ((u.kind === 'minion' || u.kind === 'ward') && t > 2.6 && !v.gone) { v.gone = true; v.view.dispose(); views.delete(u.id); } else if (u.kind === 'monster' && t > 5.5 && !v.gone) { v.gone = true; v.view.dispose(); views.delete(u.id); } }
      else if (u.kind === 'minion' || u.kind === 'ward') { v.view.root.visible = true; if (t > 1.6) v.view.root.position.y -= (t - 1.6) * 200; if (t > 2.6 && !v.gone) { v.gone = true; v.view.dispose(); views.delete(u.id); } }
      else if (u.kind === 'monster') { v.view.root.visible = true; if (t > 4) v.view.root.position.y -= (t - 4) * 150; if (t > 5.5 && !v.gone) { v.gone = true; v.view.dispose(); views.delete(u.id); } } // M5.3 野怪：死亡动作播完再沉下去
      else if (t > 4) v.view.root.visible = false;
      else v.view.root.visible = true;
      // 水晶 death 动画（原版 8 秒）不跟慢放走：按真实时间 ×1.3 播，保证字样消失前播完、换上废墟
      v.view.offscreen = !viewOnScreen(v.view); v.view.update(u.kind === 'nexus' && outro ? realDt * NEXUS_ANIM_RATE : dt); continue;
    }
    if (u.isStructure) { v.view.root.visible = true; if (u.kind === 'turret' && u.windup) v.anim.state !== 'action' && v.anim.cast('attack'); v.view.offscreen = !viewOnScreen(v.view); v.anim.update(dt); continue; }
    v.view.root.visible = visible;
    const moving = W.isMoving(u) && !u.dash; v.anim.setMove(moving ? u.moveSpeed : 0);
    let dy = -u.face - v.view.root.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); v.view.root.rotation.y += dy * Math.min(1, dt * 14);
    v.view.offscreen = !viewOnScreen(v.view); v.anim.update(dt); // 审查 P1-2：离屏 / 迷雾里看不见的单位只推进动作时间
  }
  props.forEach(p => p.update(dt));
  if (RIFT_LOOK) { (turretRangeI ??= new TurretRangeFx(world3, hVis)).update(W, player, dt); (footRingI ??= new FootRingFx(world3, hVis)).update(views.values(), player, PLAYER_TEAM); } // 审查 audit_1 P1-4 / A-P1-7
  { const show = attackRangeShow(state.phase, ctl.mode, !!touchHud?.attackHeld); if (show) (attackRangeI ??= new AttackRangeFx(world3, hVis)).update(W, player, true, player ? views.get(player.id)?.view.root : null); else attackRangeI?.hide(); } // r3 gap #7 普攻范围圈（只读模拟；没触发过不建对象）
  perf.end('views'); perf.begin('fx');
  // 弹道
  const live = projLive; live.clear(); // 审查复测 M-1：模块级 Set 复用，不再每帧 new
  for (const p of W.projectiles) {
    live.add(p.id); let s = projSprites.get(p.id);
    if (!s) { if (!p.vfx?.tex || (tfx && p.owner.kind === 'turret' && p.owner.sub !== 'shrine') || (cfx?.managed(p.owner) && cfx.isOld(p.vfx))) continue; const sp = vfx.sprite(p.vfx); if (!sp) continue; s = { sp, trailT: 0, p }; projSprites.set(p.id, s); }
    const x = p.px + (p.x - p.px) * alpha, z = p.pz + (p.z - p.pz) * alpha; toThreeInto(x, nav.height(x, z) + p.y, z, s.sp.position);
    s.sp.visible = fogSample(x, z) > 0;
    s.trailT -= dt; if (p.vfx?.trail && s.trailT <= 0 && s.sp.visible) { s.trailT = 0.025; vfx.trail(p.vfx.trail, s.sp.position, (p.vfx.size ?? 100) * 0.7, p.vfx); }
  }
  for (const [id, s] of projSprites) if (!live.has(id)) { vfx.removeSprite(s.sp); projSprites.delete(id); }
  relicSprites.forEach((s, i) => { const r = W.relics[i]; s.material.rotation += dt * 0.8; s.position.y = nav.height(r.x, r.z) + 70 + Math.sin(performance.now() / 400 + i) * 12; if (r.up) s.visible = fogSample(r.x, r.z) > 0; });
  if (RIFT_VFX) { riftVfx().update(W, dt, alpha); efkI?.update(dt); aimGlowI?.tick(dt); } // gap vfx_aim
  tfx?.update(W, alpha); cfx?.update(W, alpha); jfx?.update(W, alpha); afx?.update(W, u => !state.fog || W.isVisibleTo(u, PLAYER_TEAM)); wfx?.update(W, alpha); ffx?.update(W, alpha); smfx?.update(W); ofx?.update(W); // gap B8；gameplay2 峡谷目标物
  if (W) wrfx?.update(W); // gap/vfx_ingame
  vfx.update(dt); sfx.update(dt); svfx.update(dt, outro ? realDt * NEXUS_ANIM_RATE : dt);
  perf.end('fx'); perf.begin('fog');
  updateFog(dt); // M5.4：关迷雾时也要走一遍，把特效根节点可见性恢复
  perf.end('fog');
  // 相机
  if (outro) { /* 演出镜头在 stepOutro 里 */ }
  else if (cam.locked && player) { const v = views.get(player.id); if (v) { cam.target.lerp(tmp.set(v.view.root.position.x, nav.height(player.x, player.z), v.view.root.position.z), Math.min(1, dt * 10)); updateCamera(); } }
  else if (!drag) { // 屏幕边缘平移
    const [mx, my] = state.mouse; const r = canvas.getBoundingClientRect(); const m = 12, sp = cam.dist * 1.2 * dt;
    if (mx > r.left && mx < r.right && my > r.top && my < r.bottom) { if (mx < r.left + m) cam.target.x += sp; if (mx > r.right - m) cam.target.x -= sp; if (my < r.top + m) cam.target.z += sp; if (my > r.bottom - m) cam.target.z -= sp; updateCamera(); }
  }
  perf.begin('hud'); updateHud(); perf.end('hud');
}
const barTmp = new THREE.Vector3();
/** r3 alloc_p2：updateHud 的文字缓存（键 = 拼字符串用到的整数 / 数值；Label.set 本来就按文本去重，结果相同） */
const hk = { kb: -1, kr: -1, score: '', t: -1, time: '', hp: NaN, mhp: NaN, hpS: '', mp: NaN, mmp: NaN, mpS: '', gold: NaN, goldS: '', ad: NaN, ap: NaN, ar: NaN, mr: NaN, as: NaN, ms: NaN, stS: '' };
/** 审查复测 M-1：击杀栏字符串缓存（见 updateHud） */
let feedN = -1, feedHead: unknown = null, feedStr = '';
function updateHud() {
  const w = ui.width, h = ui.height;
  // 血条
  bars.begin();
  for (const v of views.values()) {
    const u = v.u; if (!u.alive || !v.view.root.visible || u.sub === 'shrine') continue;
    if (u.kind !== 'champion' && u.kind !== 'minion' && u.kind !== 'monster' && u.kind !== 'ward' && !u.targetable && u.hp >= u.maxHp) continue;
    if (u.kind === 'monster' && (u.team as number) === 300 && u.hp >= u.maxHp && !u.target) continue; // 野怪：满血未交战不显示血条（同原版）
    const p = barTmp.copy(v.view.root.position); p.y += v.barY; p.project(camera); if (p.z > 1) continue; // 桌面性能：复用向量，不再每个单位每帧 clone
    const sx = (p.x + 1) / 2 * w, sy = (1 - p.y) / 2 * h;
    if (touchHud?.mobile.coversBar(sx, sy)) continue; // 手机版 M2：锚点在顶部 HUD 块里的血条不画（不和比分栏叠）；桌面 touchHud = null
    bars.unit(u, sx, sy, u === player ? 'self' : (u.team as number) === 300 ? 'neutral' : u.team === PLAYER_TEAM ? 'ally' : 'enemy'); // gap 原版血条（含名字 / 等级块）
  }
  if (afx) for (const b of afx.barUnits()) { // B7：厄塔汗 / 血玫瑰没有模型视图，通用野怪血条挂在占位圆圈上方（占位）
    const p = barTmp.copy(b.pos); p.y += b.y; p.project(camera); if (p.z > 1) continue; const sx = (p.x + 1) / 2 * w, sy = (1 - p.y) / 2 * h;
    if (touchHud?.mobile.coversBar(sx, sy)) continue; bars.unit(b.u, sx, sy, 'neutral');
  }
  bars.end();
  // 顶部
  // r3 alloc_p2：字符串只在输入变时重拼（fmtTime 只取到秒）
  let kb = 0, kr = 0; for (const c of W.units) if (c.kind === 'champion') { if (c.team === 100) kb += c.k; else if (c.team === 200) kr += c.k; } // 审查复测 M-1：一次遍历（原来 W.champions(100/200) 每帧两次 filter 建数组），求和顺序同原来
  syncTcFlags(); if (kb !== hk.kb || kr !== hk.kr) { hk.kb = kb; hk.kr = kr; hk.score = `${kb}  VS  ${kr}`; } H.score.set(hk.score); const tsec = Math.floor(W.time); if (tsec !== hk.t) { hk.t = tsec; hk.time = fmtTime(W.time); } H.time.set(hk.time); H.fps.set(CAPTURE || perf.shown ? '' : `${state.fps.toFixed(0)} fps${SPEED !== 1 ? ` · ×${SPEED}` : ''}${AUTOPLAY ? ' · 自动操作' : ''}`);
  // 技能栏
  const P = player;
  H.level.set(String(P.level)); H.lvUp.update(W, P); // gap #2
  H.sum?.update(W, P); // M5.3b
  H.rec?.update(W, P); // M5.5 第 2 批：回城按钮（剩余秒数）
  H.ward?.update(W, P, (id: string) => shop.find(s => s.id === id)?.icon ?? (ddVerG ? `/riot/ddragon/${ddVerG}/img/item/${id}.png` : null), wardAim);
  if (touchHud && W.classic) { const ex = (touchHud as any).extras; if (ex) selIn.selected = ex.selected; } // A4：峡谷手机点选目标 → 「选中」描边（config/outline.json；手机没有悬停，只有选中态；大乱斗不变）
  tgt.update(); selIn.update(); // gap #7 指示器 / 描边目标
  H.team?.update(W, P); // gap #6 第 4 批：左侧队友头像只读
  if (!touchHud) H.target?.update(W, P, selIn.hover ?? H.team?.hover ?? selIn.selected, (id: string) => shop.find(s => s.id === id)?.icon ?? (ddVerG ? `/riot/ddragon/${ddVerG}/img/item/${id}.png` : null)); // gap #6 第 3 批：目标框只读 hover/selected // 手机版 M2：目标信息框不画（顶部居中，会压队友头像 / 比分栏）
  ctl.update(); cursorFx.enable(state.phase === 'game'); // gap #7
  H.buffs?.update(W, P); // M5.3c PlayerBuffs
  H.frame?.update(W, P); // gap #6 第 2 批：经验弧
  H.banner?.update(W.time); // M5.3c 中部击杀公告横幅
  if (H.riftDeath) H.recap?.log.update(W, P); // A3：峡谷手机——只读记账（控制时长）；卡片在下面和阵亡文字一起处理
  if (!touchHud) H.recap?.update(W, P); // gap #8 死亡回放（手机版 M2：手机上不画——按 1600×1200 缩到手机高度字太小，且压顶部队友头像；桌面 touchHud = null 不受影响）
  { const ad = Math.round(P.ad), ap = Math.round(P.ap), ar = Math.round(P.armor), mr = Math.round(P.mr), as = P.attackSpeed, ms = Math.round(P.moveSpeed); if (ad !== hk.ad || ap !== hk.ap || ar !== hk.ar || mr !== hk.mr || !Object.is(as, hk.as) || ms !== hk.ms) { hk.ad = ad; hk.ap = ap; hk.ar = ar; hk.mr = mr; hk.as = as; hk.ms = ms; hk.stS = `攻击 ${ad}  法强 ${ap}\n护甲 ${ar}  魔抗 ${mr}\n攻速 ${as.toFixed(2)}  移速 ${ms}`; } H.stats.set(hk.stS); } fitStatsReadout(H.statsBg, H.stats);
  H.ability.update(W, P);
  H.res.update(P);
  { const a = Math.ceil(P.hp), b = Math.round(P.maxHp); if (a !== hk.hp || b !== hk.mhp) { hk.hp = a; hk.mhp = b; hk.hpS = `${a} / ${b}`; } H.hpL.set(hk.hpS); }
  { const a = Math.floor(P.mp), b = Math.round(P.maxMp); if (a !== hk.mp || b !== hk.mmp) { hk.mp = a; hk.mmp = b; hk.mpS = `${a} / ${b}`; } H.mpL.set(hk.mpS); }
  { const g = Math.floor(P.gold); if (g !== hk.gold) { hk.gold = g; hk.goldS = `${g} 金币`; } H.gold.set(hk.goldS); }
  if (P.items.length !== (H.itemsN ?? -1)) { H.itemsN = P.items.length; refreshItems(); }
  H.items.forEach((slot: any, k: number) => {
    const cd = W.items?.itemCd(P, k) ?? 0;
    const max = Math.max(0.1, W.items?.itemMaxCd(P, k) ?? 0);
    const f = cd > 0 && max > 0 ? Math.min(1, cd / max) : 0;
    if (slot.cd) slot.cd.layout({ x: slot.x, y: slot.y + 40 * (1 - f), w: 40, h: 40 * f });
    if (slot.badge) { const id = P.items[k]; const b = id ? W.items?.cons.badge(P, id) ?? '' : ''; slot.badge.set(b === '1' && id === '2003' ? '' : b); }
    if (slot.cdl) slot.cdl.set(cd > 0 ? (cd >= 1 ? String(Math.ceil(cd)) : cd.toFixed(1)) : '');
  }); // gap 装备 #4：物品栏冷却转圈 / 数字
  const rdShown = H.riftDeath ? H.riftDeath.update(P, W, H.recap?.log.snap ?? null) : false; // A3：卡片标题行已写「阵亡 · N 秒后复活」→ 原红字清空，不再和横幅叠
  H.dead.set(P.alive || rdShown ? '' : `阵亡 · ${Math.ceil(P.respawnAt - W.time)} 秒后复活`);
  if (performance.now() > tipUntil) H.tip.set(state.shopOpen ? '' : '');
  H.itemShop?.update();
  const now = performance.now();
  { let n = 0; while (n < feed.length && now - feed[n].t < 9000) n++; // 审查复测 M-1：feed 新的在前（unshift，t 递减）→ 未过期的是前缀；只有前缀长度或第一条变了才重拼字符串（原来每帧 filter/map/join）
    if (n !== feedN || feed[0] !== feedHead) { feedN = n; feedHead = feed[0]; let s = ''; for (let i = 0; i < n; i++) s += (i ? '\n' : '') + feed[i].s; feedStr = s; }
    H.feed.set(feedStr); }
  if (state.scoreboard && ((now / 500) | 0) % 2 === 0) refreshScoreboard();
  // 小地图
  if (minimap.ready && mmTex && (now - mmLast > mmInterval || CAPTURE)) { mmLast = now; minimap.draw(minimapState()); mmTex.needsUpdate = true; }
  if (player) { const v = views.get(player.id); combatFx.onTick(W.time, nav.height(player.x, player.z) + (v ? v.barY * 0.85 : 110)); } // gameplay1 A8 自己被控提示（只峡谷，只读 buff）
  goldFx.update(W.time, camera, w, h); // M5 金币飘字
}
let last = performance.now();
function loop() { if (glCtx.lost) { requestAnimationFrame(loop); return; } /* 审查 P1-8 */ const now = performance.now(); frontView?.sync(); realFrameDt = (now - last) / 1000; frame(Math.min(0.1, realFrameDt)); last = now; if (document.body.dataset.phase !== state.phase) document.body.dataset.phase = state.phase; requestAnimationFrame(loop); } // phase 写到 body 上：生产版首页底部声明只在前端流程显示（site.html 的 CSS）

async function main() {
  resize(); window.addEventListener('resize', resize);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  buildLoading(w, h); const hud0 = new Set(scrHud.root.children); buildHud(w, h); ui.show('loading');
  // 手机版 M2：手机 HUD 已经替代的电脑版 HUD 节点挪进隐藏组；留下击杀横幅 / 阵亡 / 提示 / 画质与声音按钮和面板（挪到手机布局的位置）。桌面不走这里
  touchHud?.mobile.adoptDesktopHud({ root: scrHud.root, created: scrHud.root.children.filter(o => !hud0.has(o)), keep: [H.dead, H.tip, H.qBtn, H.volBtn, ...H.qp.nodes, ...H.vol.nodes, ...(H.banner as any).all].map((n: any) => n.obj), qBtn: H.qBtn, volBtn: H.volBtn, qp: H.qp, vol: H.vol, tip: H.tip, dead: H.dead, quality, perf }); // quality / perf：T-33 峡谷设置页用
  if (!CAPTURE) loop();
  const want = params.get('champ');
  // M3：没有 ?champ 时走完整前后流程（登录 → 大厅 → 匹配 → 选英雄 → 加载）；资源在登录页背后加载
  if (!want && !params.has('legacy')) {
    const ready = loadReady = loadAll().then(() => buildShopItems());
    // M5.2：模式跟地图走（map11 = 召唤师峡谷，其余 = 极地大乱斗）；大厅切换模式 = 带 ?lobby 载入另一张地图后直接回大厅
    const mode = CFG.id === 'map11' ? 'classic' as const : 'aram' as const;
    // gap/rift_only ①：大乱斗入口全部隐藏 → 峡谷里不给 switchMode（大厅主页入口条 / 选模式页 / 桌面与手机大厅的模式切换都按它判断，一起消失）；
    // 只有用内部参数 ?map=map12 进了大乱斗时还保留切换（可以切回峡谷），大乱斗前端画面不变
    const switchMode = (m: 'aram' | 'classic') => { const q = new URLSearchParams(location.search); q.set('map', m === 'classic' ? 'map11' : 'map12'); q.set('lobby', '1'); location.search = q.toString(); };
    flow = new FrontFlow({ ui, ready, pool: () => pool, setPhase: p => (state.phase = p), summonerRules: () => (window as any).__rules?.summoners, startMatch: (blue, red, me, onP) => startGame(me, { blue, red }, onP), mode, switchMode: NO_RIFT || mode === 'classic' ? undefined : switchMode, openNet: mode === 'aram' ? () => netFlow.open() : undefined, layoutFor: frontView ? st => frontView.prepare(st) : undefined });
    if (mode === 'classic' && touchHud) ui.skelOn = () => state.phase === 'front' && !!flow?.m; // gap/rift_only ②：峡谷手机端前端页面的骨架屏（大乱斗 / 桌面 / 对局内不装）
    if (SITE && mode === 'classic') document.title = '召唤师峡谷 3D'; // gap/rift_only ①：生产页标题不再写嚎哭深渊（site.html 是两种包共用的）
    const room = params.get('room'); // 联机第 ③ 步：分享链接 ?room=12345 → 跳过登录页，直接打开联机浮层（填好房号，输名字就能进）
    if (room && /^\d{5}$/.test(room) && mode === 'aram') { flow.enterLobby(); netFlow.open(room); return; }
    if (params.has('lobby')) flow.enterLobby(); else flow.showLogin(); return;
  }
  await loadAll(); buildShopItems();
  if (want && pool.some(d => d.id.toLowerCase() === want.toLowerCase())) await startGame(pool.find(d => d.id.toLowerCase() === want.toLowerCase())!.id);
  else { buildSelect(w, h); state.phase = 'select'; ui.show('select'); }
}
let flow: FrontFlow | null = null;
let loadReady: Promise<void> | null = null;
/** video_pixel_1to1_v6：峡谷手机端切页过渡层（只峡谷 + 触屏） */
const stageVeil = CFG.id === 'map11' && touchHud ? new StageVeil() : null; let veilKey = '';
/** video_pixel_1to1_v6：录屏 ?capture 逐帧步进时，界面动效（wrStyle.onTick 与 DOM 的 CSS 动画 / 过渡）都按虚拟时间推进，视频里看到的就是真机 1:1 的动效节奏；真机不走这里 */
/** video_pixel_1to1_v6：看 phase + 前端 stage 变化，按官方节奏起对应过渡（frame 开头和 flow.update 之后各查一次，切页那一帧就盖上） */
function veilCheck() {
  if (!stageVeil) return; const k = state.phase + ':' + (flow?.stage ?? ''); if (k === veilKey) return;
  const [p0, s0] = veilKey.split(':'); const [p1, s1] = k.split(':'); veilKey = k;
  if (p1 === 'front' && s1 === 'ready' && s0 !== 'ready') stageVeil.play('ready');
  else if (p1 === 'front' && s1 === 'loading' && s0 === 'final') stageVeil.play('portal');
  else if (p1 === 'game' && p0 === 'front') stageVeil.play('game');
  else if (p1 === 'front' && p0 === 'front' && s0 && s0 !== s1 && ['lobby', 'final', 'home', 'mode'].includes(s1) && !['store', 'collection'].includes(s0)) stageVeil.play('fade');
}
const capAnims = new WeakMap<Animation, number>();
function capClock(dt: number) {
  const g = globalThis as any; g.__uiClock = (g.__uiClock ?? performance.now() / 1000) + dt;
  for (const a of document.getAnimations()) { if ((a.effect as any)?.target?.className === '__dot') continue; const t0 = capAnims.get(a); const t = t0 === undefined ? 0 : t0 + dt * 1000; capAnims.set(a, t); try { a.pause(); a.currentTime = t; } catch { /* 已失效 */ } }
}
/** 联机第 ③ 步：房间 / 选英雄 / 锁步对局的接线（src/net/netFlow.ts） */
const netFlow = new NetFlow({ flow: () => flow, defaultName: () => guestName(), tip: s => flashTip(s) });
// 桌面性能：测量脚本的只读探针（?perf 才会被读到）
perf.extra = () => ({ uvAlphaReads: vfxPerf.uvAlphaReads, vfxSystems: svfx.systems.length, vfxCount: svfx.count, programsAfterPrewarm: programsAfterPrewarm });
let programsAfterPrewarm = 0;
const probeV = new THREE.Vector3();
perf.probe = {
  time: () => W?.time ?? 0,
  onScreenChamps: () => { if (!W) return 0; let n = 0; for (const v of views.values()) { if (v.u.kind !== 'champion' || !v.u.alive || !v.view.root.visible) continue; probeV.copy(v.view.root.position).project(camera); if (probeV.z < 1 && Math.abs(probeV.x) < 1 && Math.abs(probeV.y) < 1) n++; } return n; },
};
/** 结算「继续」：页内清掉本局（单位 / 装饰 / 弹道 / 特效 / 演出 / 迷雾），回到大厅（地图和共享几何体保留，下一局不用重载） */
function backToLobby(home = false) { // full_playtest_v4：home = 结算页「返回主页」→ 大厅首页；「再来一局」仍回 5v5 房间
  riftOutroMobile(false); // T-33
  viewGen++; views.forEach(v => v.view.dispose()); views.clear(); props.forEach(p => p.dispose()); props.length = 0;
  projSprites.forEach(s => vfx.removeSprite(s.sp)); projSprites.clear(); relicSprites.forEach(s => vfx.removeSprite(s)); relicSprites.length = 0;
  vfx.update(1e6); sfx.clear(); svfx.clear(); tfx?.clear(); cfx?.clear(); jfx?.clear(); afx?.clear(); wfx?.clear(); smfx?.clear(); ffx?.clear(); rfx?.clear(); wrfx?.clear(); ofx?.clear(); tgt.cancel(); selIn.clear(); outro = null; riftNexusSys = []; burstV7?.dispose(); burstV7 = null; /* aram3d v7 */ feed.length = 0; acc = 0; scrOutro.clear(); H.outro = undefined; H.endBanner = undefined; /* gap #9 */ scrEnd.clear();
  H.banner?.reset(); H.target?.hide(); H.recap?.reset(); H.riftDeath?.reset();
  bars.clear(); turretRangeI?.hide(); footRingI?.hide(); // gap 血条；audit_1 射程圈 / 脚底圈
  attackRangeI?.dispose(); attackRangeI = null; // r3 gap #7：普攻范围圈几何 / 材质释放，下局第一次触发再建
  goldFx.clear(); // M5 金币飘字
  // r3 回大厅泄漏（M-6）：局内独占的 GPU 资源在这里统一释放一次（骨骼贴图已在上面 view.dispose() 里随单位释放）
  rev?.release(); rtv?.release(); // 元素峡谷：云带圈 / 门连线 / 门模型骨骼 / 旋涡贴图；元素地形层的贴图 / 几何 / 材质
  outline.dispose(); // 描边 3 张 RT（下次悬停 / 选中时 ensure 自动重建）
  // r3 整局回大厅泄漏（gpu_fullmatch）：本局按阵容加载、回大厅后不再被任何场景节点引用的缓存（单位模型共享几何 / 材质贴图、旧粒子原图、英雄技能特效包、本局 UI 图标）一次释放；下一局按原路重新加载
  WRStage.freeAll(); // r3 泄漏 round2：结算 MVP 投票页 / 加载页的离屏舞台原来要等下一帧 onTick 才释放模型，赶不上下面的 evict
  { const units = UnitView.evictUnused(), vfxTex = vfx.unloadTextures(), [packTex, packMesh] = svfx.unloadPacks(), uiTex = uiTexMark ? ui.unloadSince(uiTexMark) : 0; lastEvict = { units, vfxTex, packTex, packMesh, uiTex }; }
  H.sbRows.forEach((r: any) => (r.set = false)); H.itemsN = -1; state.scoreboard = false; refreshScoreboard(); setShop(false);
  cam.locked = true; cam.dist = CAM_DIST; cam.pitch = CAM_PITCH; H.lock?.setActive(true); // T-33 镜头 B：俯角跟开局同一个常量
  ctl.cancel(); cursorFx.enable(false); // gap #7
  gameSound.detach(); hudSound.detach(); H.vol?.set(false); H.volBtn?.setActive(false); H.qp?.set(false); H.qBtn?.setActive(false);
  // 商店：把本局结果只读传给发放（不改结算流程、不改 world.ts）。没有存档或 ?seed= / ?capture= 时 grant 不会写盘。
  if (flow) { flow.gameFinished({ winner: W?.winner ?? null, time: W?.time ?? 0, playerWon: !!player && W?.winner === player.team, k: player?.k ?? 0, d: player?.d ?? 0, a: player?.a ?? 0 }); if (home && !NETG) flow.showHome(); else flow.showLobby(); }
  if (NETG) { NETG = null; netFlow.afterGame(); } // 联机：回房间界面
}
const ready = main();

if (__DEBUG_HOOKS__) (window as any).__game = {
  ready, state, cam, camScale: CAM_SCALE, camDistBase: CAM_DIST, get world() { return W; }, get player() { return player; }, get pixelRatio() { return renderer.getPixelRatio(); }, get frontPR() { return { fixed: frontPrFixed, ladder: frontPrLadder, idx: frontAd.idx, ratio: frontPrFixed ? Math.min(window.devicePixelRatio || 1, frontPrFixed) : frontPrLadder[frontAd.idx], t: frontAd.t, events: frontAd.events, minIdx: frontAd.minIdx }; }, get tierPixelRatio() { return pixelRatioFor(quality.tier); }, ui, get frontView() { return frontView; }, // M2c：自测读界面层视窗
  /** 联机第 ② 步：指令队列 / 逐秒哈希 / 开局参数（回放校验用：tools/sim/replay_check.ts） */
  get match() { return M; }, wrEnd: (sum: GrantSummary, lose = false) => { if (W?.classic && touchHud) buildEndTouch(lose ? (PLAYER_TEAM === 100 ? 200 : 100) as Team : PLAYER_TEAM, true, sum); }, // gap/wr_ui batch2 截图：直接出峡谷手机结算（带给定奖励），不改 sim；polish_victory：lose = true 出失败页（只给截图 / 录屏用）
  hash: () => stateHash(W), setup: () => M?.setup(CFG.id), cmdLog: () => M?.queue.log ?? [], hashes: () => M?.hashes ?? [], get banner() { return H.banner; }, get recap() { return H.recap; }, get endBanner() { return H.endBanner; },
  groundPick: (x: number, y: number) => groundPick(x, y), unitAtScreen: (x: number, y: number, enemyOnly = false) => unitAtScreen(x, y, enemyOnly), footprint: () => cameraFootprint(), // phonefix 调试：拾取 / 小地图视野框读数
  /** round3 测试钩子（只读，只在 __DEBUG_HOOKS__ 里，生产包不带）：镜头 FOV / 俯角 / 距离 / 宽高比。pitchDeg = 相机视线相对水平面的俯角（度，由相机世界矩阵的 -Z 轴算出，不是设定值）；distance = cam.dist（离目标距离，世界单位） */
  camera: () => { const m = camera.matrixWorld.elements; const dy = -m[9], dh = Math.hypot(m[8], m[10]); return { fov: camera.fov, pitchDeg: Math.atan2(-dy, dh) * 180 / Math.PI, distance: cam.dist, aspect: camera.aspect }; },
  viewOf: (u: Unit) => views.get(u.id), // phonefix 调试：读动画状态（只在 __DEBUG_HOOKS__ 里，生产包不带）
  step: (dt: number) => { if (CAPTURE) capClock(dt); frame(dt); }, idle: () => ui.idle(), lookAt, speed: (s: number) => (SPEED = s),
  /** 推进 n 秒逻辑（截图用，不渲染） */
  ff: (sec: number) => gameSound.quiet(() => { for (let t = 0; t < sec; t += STEP) { M!.step(thinkChampion, STEP); processEvents(); } }),
  pick: (id: string) => startGame(id), missing, get flow() { return flow; }, backToLobby: () => backToLobby(), bars: () => ({ rectAll: bars.rectAll(), n: bars.n, count: bars.geo.instanceCount, vis: bars.mesh.visible, parent: bars.mesh.parent?.type, rect: [...bars.rect.slice(0, 8)], val: [...bars.val.slice(0, 8)] }), vfxMissing: () => [...vfx.missing],
  perf: perfHooks({ renderer, ui, floating: goldFx.layer, bloom, gl: glCtx, scene }), perfUploads: perfUploads(renderer), perfGpu: perfGpu(renderer), perfLeaks: perfLeaks(() => [scene, ui.scene]), get lastEvict() { return lastEvict; }, /* r3 整局泄漏：GPU 资源创建点登记（调试包） */ // 审查复测 M-2：贴图上传追踪（start/stop/reset，只调试包）
   // 审查性能批次只读钩子（测试 H8/H9/H11）
  info: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, units: W?.units.filter(u => u.alive).length, views: views.size, particles: vfx.count, time: W?.time, winner: W?.winner }),
  scoreboard: (on: boolean) => { state.scoreboard = on; refreshScoreboard(); }, shop: (on: boolean) => setShop(on), get itemShop() { return H.itemShop as ItemShopUI; }, shopHost,
  fog: (on: boolean) => { state.fog = on; FOG.fogOn.value = on ? 1 : 0; },
  visionStats: () => ({ visionMs: W?.visionMs ?? 0, fogMs }),
  fogDebug: () => { const f=W.fog[PLAYER_TEAM]; let n=0; for (let i=0;i<f.length;i++) if(f[i]) n++; const c=minimap.fogCanvas; let a=0; if(c){ const d=c.getContext('2d')!.getImageData(0,0,c.width,c.height).data; for(let i=3;i<d.length;i+=4) if(d[i]>8) a++; } return { classic: W.classic, fogOn: state.fog, fogW: W.fogW, fogH: W.fogH, lit: n, total: f.length, hasFogCanvas: !!c, fogCanvasAlpha: a, overlay: (window as any).__fogOverlay ?? null }; },
  /** 调试：直接摧毁某方建筑（kind = turret/inhibitor/nexus，按离泉水由远到近取第 i 个） */
  destroy: (kind: string, team: Team, i = 0) => { const us = W.units.filter(u => u.kind === kind && u.team === team && u.alive && u.sub !== 'shrine'); const u = us[i]; if (u) W.kill(u, null); return u?.name; },
  get outro() { return outro; }, sumFx: () => smfx, // gap B8 调试：召唤师技能特效日志 / 可播系统
  peek: () => ui.show(), lookNexus: (team: Team) => { const n = W.nexus[team]; cam.locked = false; cam.dist = 1500; lookAt(n.x, n.z); }, sfxCount: () => sfx.count, sfxClear: () => sfx.clear(), svfx, tfx, cfx, jfx, wfx, ffx, rfx, ofx, wrfx, renderer, // gap/vfx_ingame：wrfx / renderer.info（QA 读数）
   bloom, fxOld: FX_OLD, OUTRO, THREE,
  // M5.4 第 2/3 批：眼 / 扫描调试入口（不经商店；程序2 接商店时走同一套 W.wards API）
  grantTrinket: (slot: 'yellow' | 'blue' | 'oracle', who?: Unit) => W.wards?.grantTrinket(who ?? player, slot),
  grantControlWards: (n = 2, who?: Unit) => W.wards?.grantControlWards(who ?? player, n),
  swapTrinket: (slot: 'yellow' | 'blue' | 'oracle', who?: Unit) => W.wards?.swapTrinket(who ?? player, slot),
  placeWard: (typ: 'yellow' | 'control' | 'blue', x: number, z: number, who?: Unit) => W.wards?.placeWard(who ?? player, typ, x, z),
  startOracle: (who?: Unit) => W.wards?.startOracle(who ?? player),
  trinketState: (who?: Unit) => W.wards?.trinketState(who ?? player),
  /** 调试：取某个建筑的 UnitView（核对废墟子网格用） */
  view: (kind: string, team: Team) => { const u = W.units.find(u => u.kind === kind && u.team === team && u.sub !== 'shrine'); return u ? views.get(u.id)?.view : null; }, sfxMissing: () => [...sfx.missing],
  /** 第 9 项第 3 批：给录屏用的接线，与右键同一套 cmdUseHexgate / 投影 */
  useHexgate: (who?: Unit) => { const u = who ?? player; const g = alliedEntrance(W, u); return g ? cmdUseHexgate(W, u, g) : 'denied'; },
  /** gaps B9 第 2 阶段：录屏 / 截图用——玩家用峡谷海克斯门（与右键同一条指令 'riftgate'，下一 tick 由指令队列执行） */
  riftGate: (idx: number) => order('riftgate', { gate: idx }),
  /** gap vfx_aim 调试 / 录屏：峡谷特效实例（大乱斗恒为 null） */
  vfxAim: () => ({ glow: aimGlowI, fx: rcfxI, efk: efkI, enabled: RIFT_VFX }),
  visual: () => ({ riftLook: RIFT_LOOK, turretRange: turretRangeI?.stats ?? null, footRing: footRingI?.stats ?? null, attackRange: attackRangeI?.stats ?? null, camDistRiftMobile: CAM_DIST_RIFT_MOBILE, fogSize: FOG.fogSize.value.toArray(), stasis: [...views.values()].filter(v => v.view.stasis).map(v => ({ id: v.u.id, paused: v.view.paused, gold: (v.view.mesh.material as THREE.Material[]).some(m => m.userData?.stasisGold) })) }), // 审查 audit_1 测试钩子 H3/H4/H5（只读）
  worldToScreen: (x: number, z: number, yOff = 80) => { const r = canvas.getBoundingClientRect(); const v = toThree(x, nav.height(x, z) + yOff, z); v.project(camera); return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height }; },
};
void TEXT;
