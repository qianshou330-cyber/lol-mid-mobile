import { UiLayer, Screen, Panel, Label, Button, Icon, FONT_TITLE, GOLD, GOLD_DIM, TEXT, TEXT_DIM, BLUE, RED } from '../ui/ui';
import { ROSTER, isPlayable, type RosterEntry } from '../data/roster';
import { loadChampion } from '../data/ddragon';
import type { ChampDef } from '../game/sim/data';
import { music, ambience, ui as uiSnd, chooseVo, stopFront, attachUi } from '../audio/sounds';
import { ROLES, ROLE_LABEL, assignRole, botPick, positionsOf, type Role } from '../game/roles';
import { applyDebugBots } from './debugBots'; // r3 leakfix：?bots= 固定电脑英雄（只在 __DEBUG_HOOKS__ 下调用，生产包摇树去掉）
import { AramDraft, DRAFT, mulberry32, loadRerollPoints, saveRerollPoints, creditsOf, pointsPerGame, type Trade, type DEvent } from './aramDraft';
import { availableIds, droppableSkins, ensure, grant, hasActiveWallet, lastGrant, peek, save, unlock, selectSkin, selectedSkin, upgradeShard, disenchantShard, type MatchResult, type GrantSummary } from './wallet';
import { champTex, champLoadTex, SKIN_RED } from './champLoadTex';
export { champTex } from './champLoadTex';
import { STORE_TEX, preloadStore, buildStore, mountEssenceToast, lobbyEssenceText, toastRewardFromGrant, type StoreApi, type ToastReward } from './store';
import { COL_TEX, preloadCollection, buildCollection, type CollectionApi } from './collection';
import { SITE, NO_RIFT } from './site';
import { mLogin, mLobby, mSelect, mLoading, mRiftSelect } from './frontMobile'; // 手机版 M3：触屏横屏的铺满布局（桌面不走）
import { mRiftSelectRef } from './frontMobileRift';
import { mRiftParty2 } from './frontParty';
import { buildWRHome, buildWRMode as buildMode, buildWRFeatured, wrSelect, wrLoading } from './frontWR';
import { buildWRChamp, buildWRPose, buildWRBoard } from './frontWR4';
import { buildWRMissions, buildWREvent, buildWRTutorials, buildWRTLoad, tickWRTLoad } from './frontWR5'; // gap/wr_ui batch4b：峡谷手机端任务 / 学院任务 / 诺克萨斯活动任务 / 教程列表 / 教程加载页（只从 wrHome 进） // gap/wr_ui batch4a：峡谷手机端英雄详情 / 姿势 / 排行榜（只从 wrHome 底栏进） // gap/wr_ui batch1a：峡谷手机端主菜单 / 选模式 / 商城精选 / 匹配确认照 Wild Rift（Interface In Game）重排；旧 frontMode / frontHome / frontAccept 保留未删
import { buildMode2 as _buildModeOld } from './frontMode'; void _buildModeOld; // T-24 ②：选模式页照真机图 ref_05（旧 buildMode / mRiftMode 留在 frontMobileRift.ts 未删）
import { buildHome as _buildHomeOld } from './frontHome'; void _buildHomeOld; // T-24：峡谷手机端大厅主页（只有 m && classic 走） // T-32：峡谷手机端大厅流程照参考图（只有 m && classic 走）
import { SumPicker } from '../ui/sumPicker'; // gap 召唤师技能 B7：选人界面 D/F 两格
import { defaultLoadoutFor } from '../game/sim/summoners';
import { plainText } from './frontMobile';
import { sumChoices, loadSumPick, saveSumPick, validPick, buildLoadout, type SumPick } from './sumLoadout';
import type { SummonersRules, SumLoadout } from '../game/sim/summoners';
import { RunePicker } from '../ui/runePicker'; // gameplay1 B2 手游符文 WR4
import { loadRunePage, saveRunePage, defaultPageFor } from './runeLoadout';
import { WrNexusIntro, wrIntroShared } from '../ui/touch/wrIntro'; // 开局目标说明（分路图）：匹配确认之后、选英雄之前
import { validRunePage, type RunePage } from '../game/sim/runeCatalog';

/**
 * M3 前后流程（全部 WebGL，没有 HTML 叠层）：登录（只有「游客」）→ 大厅 → 匹配（本地模拟，补齐 9 个电脑）→ 确认 →
 * 选英雄（倒计时 / 锁定 / 电脑自动选）→ 加载 → 对局（gameApp）→ 结算（gameApp）→ 回大厅。
 * 时间全部由 update(dt) 推进（不用 setTimeout），截图脚本可以逐帧步进。不联网：名字本地生成，存在 localStorage。
 */
const F = '/riot/frontend/';
export const FRONT_TEX = {
  loginBg: F + 'login/gameflow-background.jpg', logo: F + 'login/lol-logo.png',
  lobbyBg: F + 'lobby/parties-background.jpg', darkBg: F + 'lobby/gameflow-background-dark.jpg', vignette: F + 'lobby/vignette_background.png',
  modeIcon: F + 'lobby/game-select-icon-default.png', modeIconHover: F + 'lobby/game-select-icon-hover.png', modePanel: F + 'lobby/static_game_panel_bg.png',
  play: F + 'lobby/play-button-default.png', playHover: F + 'lobby/play-button-hover.png',
  find: F + 'lobby/button-find-match.png', findOver: F + 'lobby/button-find-match-over.png', findOff: F + 'lobby/button-find-match-disabled.png',
  bannerFilled: F + 'lobby/banner-filled.png', bannerEmpty: F + 'lobby/banner-empty.png', iconRing: F + 'lobby/summoner-icon-ring.png', iconFrame: F + 'lobby/player-icon-frame.png',
  profile: F + 'lobby/profile-icon-29.jpg',
  queueVideo: F + 'queue/queue-delay-bg-loop.webm', queueStatic: F + 'queue/static_queue_delay_bg.jpg',
  rcFrame: F + 'queue/ready-check-main-frame.png', rcBg: F + 'queue/ready-check-background.png', accept: F + 'queue/button-accept-default.png', acceptHover: F + 'queue/button-accept-hover.png', spinner: F + 'queue/spinner.png',
  backBlue: F + 'select/blue-background-backlight-bg.png', backRed: F + 'select/red-background-backlight-bg.png', topDark: F + 'select/top-darkening.png', flyout: F + 'select/champ-select-flyout-background.png',
  lock: F + 'select/button-lockin.png', lockHover: F + 'select/button-lockin-hover.png', lockClick: F + 'select/button-lockin-click.png', lockOff: F + 'select/button-lockin-disable.png',
  dice: F + 'select/dice.png', diceHover: F + 'select/dice-hover.png', diceClick: F + 'select/dice-click.png', diceOff: F + 'select/dice-disable.png',
  trade: F + 'select/button-trade.png', tradeHover: F + 'select/button-trade-hover.png', tradeClick: F + 'select/button-trade-click.png', tradeOff: F + 'select/button-trade-disable.png',
  objBlue: F + 'select/player-object-m.png', objRed: F + 'select/player-object-m-red.png', objRing: F + 'select/player-object-ring.png',
  loadBg: F + 'loading/loading-bg.png', dashes: F + 'loading/inner-dashes.png', lolIcon: F + 'loading/lol_icon.png',
  postBg: F + 'postgame/background.png', frameSmall: F + 'postgame/summoner-icon-frame-small.png',
};
/** M5.2 召唤师峡谷：classic_sru 模式素材、分路图标（rcp-fe-lol-parties）、自选英雄（rcp-fe-lol-champ-select），全部 CommunityDragon 原版 */
const R = F + 'rift/';
export type Pos = Role | 'fill';
/** 客户端分路图标名：top / jungle / middle / bottom / utility / fill */
const POS_ICON: Record<Pos, string> = { top: 'top', jungle: 'jungle', mid: 'middle', bot: 'bottom', support: 'utility', fill: 'fill' };
export const RIFT_TEX = {
  lobbyBg: R + 'parties-background.jpg', darkBg: R + 'gameflow-background-dark.jpg', rcBg: R + 'ready-check-background.png',
  modeIcon: R + 'game-select-icon-default.png', modeIconHover: R + 'game-select-icon-hover.png', flyout: R + 'champ-select-flyout-background.jpg',
  random: R + 'random-champion.png', lockLarge: R + 'icon-lock-large.png', pointer: R + 'action-pointer-blue.png', ring: R + 'player-ring-bright-blue.png',
  magic: R + 'background-magic-blue.png', spinner: R + 'player-object-spinner-blue.png', lineTop: R + 'linework-top.png',
  pos: (p: Pos, v: '' | '-hover' | '-blue' | '-red' = '') => `${R}icon-position-${POS_ICON[p]}${v}.png`,
  banner: (k: 'primary' | 'secondary', p: Pos | null) => `${R}icon-position-banner-${k}-${p ? POS_ICON[p] : 'unselected'}.png`,
  // T-32 官方素材④：位置展示页（準備開戰）用的原版地图 + 我的图钉（frontend/rift/，部署包峡谷前端整目录收；不进 git）。map-south = 我方蓝色基地在左下，map-north = 红方视角
  modeActive: R + 'game-select-icon-active.png', // T-32 官方素材⑤：选模式页「峡谷 5v5」徽章（选中态 100×100；default / hover 见上面 modeIcon*）
  mapSouth: R + 'map-south.png', mapNorth: R + 'map-north.png', pinMe: R + 'pin_me.png',
};
const POS_ALL: Pos[] = ['top', 'jungle', 'mid', 'bot', 'support', 'fill'];
// ---------------- 本地名字（不联网、不收集任何信息） ----------------
const A = ['霜原', '嚎哭', '迷雾', '寒冰', '雪岭', '极光', '冻土', '冰桥', '暮色', '风暴', '晨星', '幽蓝'];
const B = ['魄罗', '旅者', '守望者', '雪人', '行者', '吟游者', '冰熊', '信使', '游侠', '学徒', '巡林人', '织梦者'];
const rnd = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
export function guestName() {
  const k = 'aram3d.guestName'; let n: string | null = null;
  try { n = localStorage.getItem(k); } catch { /* 无痕模式 */ }
  if (!n) { n = `${rnd(A)}${rnd(B)}${100 + Math.floor(Math.random() * 900)}`; try { localStorage.setItem(k, n); } catch { /* 忽略 */ } }
  return n;
}
function botNames(n: number, used: Set<string>) { const out: string[] = []; while (out.length < n) { const s = `${rnd(A)}${rnd(B)}`; if (!used.has(s)) { used.add(s); out.push(s); } } return out; }

export interface Seat { name: string; bot: boolean; champ: string | null; locked: boolean; hoverAt: number; lockAt: number; role?: Role; hover?: string }
export interface FrontCtx {
  ui: UiLayer;
  ready: Promise<void>;
  /** 已加载规则 / 模型可上场的英雄 */
  pool: () => ChampDef[];
  /** 开局：加载模型并进入对局，onProgress(0..1) 报告玩家自己的真实加载进度 */
  startMatch: (blue: string[], red: string[], player: string, onProgress: (p: number) => void) => Promise<void>;
  setPhase: (p: 'front') => void;
  /** M5.2：当前模式（地图在页面加载时就选定：map12 大乱斗 / map11 峡谷）；切换模式 = 带 ?lobby 重新载入另一张地图 */
  mode?: 'aram' | 'classic';
  switchMode?: (m: 'aram' | 'classic') => void;
  /** 联机第 ③ 步：大厅里「联机房间」按钮（打开联机浮层）；不给就不显示 */
  openNet?: () => void;
  /** 手机版 M3：建页前定界面层视窗（触屏 gameApp 才给；返回 true = 这页按手机横屏布局建）。桌面没有 / 恒 false */
  layoutFor?: (stage: string) => boolean;
  /** gap B7：召唤师技能规则（可选技能 / 中文名按 bin mGameModes / zh.name）；不给 = 用 sumLoadout 里的后备表 */
  summonerRules?: () => SummonersRules | undefined;
}
/** 联机第 ③ 步：选英雄的联机接口。房主跑选英雄逻辑（AramDraft）并每 0.25 秒广播快照；队友只显示快照，操作发给房主执行 */
export interface NetSelect {
  host: boolean;
  /** 队友：把操作发给房主 */
  act(a: 'reroll' | 'bench' | 'trade' | 'answer' | 'lock' | 'sum' | 'rune', arg?: string | number | boolean | string[] | RunePage | null): void;
  /** 房主：广播快照 */
  snap(s: DraftSnap): void;
  /** 房主：最终阶段结束，定阵容开局（blue / red = 英雄 id） */
  done(blue: string[], red: string[], sum?: { loadout: SumLoadout; ai: boolean }, runes?: Record<number, RunePage>): void;
}
export interface DraftSnap { seats: any[]; bench: [string[], string[]]; trades: any[]; t: number; events: any[]; selT: number; stage: string; finalT: number }
type Stage = 'login' | 'home' | 'mode' | 'lobby' | 'queue' | 'ready' | 'select' | 'final' | 'loading' | 'store' | 'collection' | 'featured' | 'champ' | 'pose' | 'board' | 'missions' | 'event' | 'tuts' | 'tload' | 'off';
export const SELECT = { time: 30, final: 5, queueMin: 4.5, queueMax: 6.5, readyTime: 12, loadMin: 3 };

export class FrontFlow {
  stage: Stage = 'off'; t = 0; name = '';
  private scr: Record<string, Screen> = {};
  private H: Record<string, any> = {};
  blue: Seat[] = []; red: Seat[] = [];
  private queue = { t: 0, dur: 5, found: 1 };
  private sel = { t: 0, hover: '', locked: false, finalT: 0 };
  /** zh_CN Data Dragon 里 name 是称号（探险家）、title 才是英雄名（伊泽瑞尔）：这里存成 hero=英雄名、epithet=称号 */
  private names: Record<string, { hero: string; epithet: string }> = {};
  private load = { p: [] as number[], rate: [] as number[], player: 0, started: false, done: false, t: 0, resolve: null as null | (() => void) };
  tip = '';
  private storeApi: StoreApi | null = null;
  private colApi: CollectionApi | null = null;
  private pendingToast: (ToastReward & { t: number }) | null = null;
  private settled: GrantSummary | null = null;
  private grantOpts: { time?: number; rng?: () => number } = {};
  constructor(private c: FrontCtx) {
    attachUi(c.ui);
    for (const n of ['login', 'lobby', 'select', 'loading', 'store', 'collection']) this.scr[n] = new Screen(c.ui, 'f_' + n);
    // 背景贴图先排队加载（截图前 idle() 会等）
    Object.values(FRONT_TEX).forEach(u => { if (!u.endsWith('.webm') && !(SITE && (u === FRONT_TEX.logo || u === FRONT_TEX.lolIcon))) c.ui.tex(u, () => {}); }); // 生产版不显示带 LoL 字样的标志
    preloadStore(c.ui);
    preloadCollection(c.ui);
  }
  get ui() { return this.c.ui; }
  get w() { return this.ui.width; } get h() { return this.ui.height; }
  get classic() { return this.c.mode === 'classic'; }
  // ---- gap 召唤师技能 B7：选人界面 D/F 两格 ----
  /** 自己这局选的两格（进选人时按模式读 localStorage，改了就存）；房主还记着队友报来的（座位 → 两格） */
  sumPick: SumPick = ['SummonerFlash', 'SummonerSnowball']; private netSums: Record<number, SumPick> = {};
  private sumRules() { return this.c.summonerRules?.(); }
  /** gameApp 开局用：本模式合法就用这局选的，否则按上次记住的 / 默认 */
  sumPickFor(classic: boolean): SumPick { const r = this.sumRules(); return validPick(classic, this.sumPick, r) ? this.sumPick : loadSumPick(classic, this.blue.find(st => !st.bot)?.role, r); }
  private sumInit(role?: string) { this.sumPick = loadSumPick(this.classic, role, this.sumRules()); this.netSums = {}; this.runePage = loadRunePage(this.classic); this.netRunes = {}; }
  // ---- gameplay1 B2 手游符文 WR4：选人界面的符文页（null = 推荐页，跟随英雄的默认页） ----
  runePage: RunePage | null = null; private netRunes: Record<number, RunePage> = {};
  /** gameApp 开局用：这局的自选页（没选 = null → 模拟用默认页） */
  runePageFor(classic: boolean): RunePage | null { return classic === this.classic ? this.runePage : loadRunePage(classic); }
  /** 自己当前的英雄（大乱斗 = 选人座位上的英雄；峡谷 = 已锁定或正在看的英雄） */
  myChampNow(): string { if (this.classic) { const me = this.blue.find(st => !st.bot) as any; return me?.champ ?? me?.hover ?? this.rs.hover ?? ''; } return this.draft?.seats[this.meI]?.champ ?? ''; }
  mkRunePicker(x: number, y: number, s: number, wr?: { keyX: number; keyS: number }) {
    const classic = this.classic;
    return this.H.sel.rune = new RunePicker(this.ui, { x, y, s, wr, page: this.runePage, recommended: () => defaultPageFor(this.myChampNow()),
      onChange: p => { this.runePage = p; saveRunePage(classic, p); if (this.net && !this.net.host) this.net.act('rune', p); } });
  }
  /** 房主开局：自己 + 队友报来的自选页（座位号 → 页） */
  private netRunePages(): Record<number, RunePage> { const out: Record<number, RunePage> = { ...this.netRunes }; if (this.runePage) out[this.meI] = this.runePage; return out; }
  /** 建两格 + 选择面板（桌面大乱斗 / 峡谷、手机大乱斗都调这个；坐标由各自的版面给） */
  mkSumPicker(x: number, y: number, s: number, gap: number, pop: { x: number; y: number; s: number; cols: number }, names: boolean, runeAt?: { x: number; y: number; s: number; keyX: number; keyS: number }) {
    const classic = this.classic;
    if (runeAt) this.mkRunePicker(runeAt.x, runeAt.y, runeAt.s, { keyX: runeAt.keyX, keyS: runeAt.keyS }); else // release_full P1-4：峡谷手机按手游单行横排（frontWR 传 runeAt）；其余页照旧放在第一格正上方
    this.mkRunePicker(x, y - s - 10, s); // gameplay1 B2 WR4：符文入口放在召唤师技能第一格正上方（所有选人页共用）
    return this.H.sel.sum = new SumPicker(this.ui, { x, y, s, gap, pop, names, choices: sumChoices(classic, this.sumRules()), pick: this.sumPick,
      onChange: p => { this.sumPick = p; saveSumPick(classic, p); if (this.net && !this.net.host) this.net.act('sum', p); } });
  }
  /** 房主开局：真人座位 = 各自报来的两格（房主自己 = sumPick；没报 = 默认表），电脑 = 默认表（按英雄第一个标签）。联机目前只有大乱斗 */
  private netLoadout(blue: string[], red: string[]): { loadout: SumLoadout; ai: boolean } {
    const pool = this.c.pool(); const tags = (id: string) => pool.find(d => d.id === id)?.dd?.tags as string[] | undefined; const D = this.draft;
    const seats = [...blue, ...red].map((id, i) => ({ seat: i, tags: tags(id), pick: i < 5 && !D?.seats[i]?.bot ? (i === this.meI ? this.sumPick : this.netSums[i]) : undefined }));
    return { loadout: buildLoadout(false, seats, this.sumRules()), ai: true };
  }
  /** 峡谷：大厅里选的主 / 副位置（存本机） */
  pos: [Pos | null, Pos | null] = (() => { try { const v = JSON.parse(localStorage.getItem('aram3d.positions') ?? 'null'); if (Array.isArray(v)) return v as [Pos, Pos]; } catch { /* 忽略 */ } return [null, null]; })();
  private bg(url: string, alpha = 1, z = -10, crop?: [number, number, number, number]) { return new Icon(this.ui, this.ui.fullRect(), url, z, { fit: 'cover', opacity: alpha, crop }); } // M2c：触屏缩放进安全区时背景仍铺满整块画布；桌面 fullRect = (0,0,w,h) 不变
  /** 客户端的 gameflow 背景右侧 1/3 是留给好友栏的暗色区域、顶部是导航栏底色：裁掉只用画面部分 */
  static readonly GAMEFLOW_CROP: [number, number, number, number] = [0, 0.09, 0.66, 1];
  private show(n: string) { this.ui.show('f_' + n); this.c.setPhase('front'); }
  /**
   * 手机版 M2c：界面尺寸变了（转屏 / 浏览器工具栏伸缩）时，当前页能不能按新尺寸重建。
   * 只重建不带进行中状态的页（首页 / 大厅空闲 / 商店 / 收藏）；匹配中 / 确认 / 选英雄 / 加载不重建，由 gameApp 按建页时的尺寸等比缩放放进安全区。
   * 只有触屏设备会调（src/ui/touch/frontView.ts）；桌面不走这里。
   */
  canRelayout() { return this.stage === 'login' || this.stage === 'home' || this.stage === 'mode' || this.stage === 'featured' || this.stage === 'champ' || this.stage === 'pose' || this.stage === 'board' || this.stage === 'missions' || this.stage === 'event' || this.stage === 'tuts' || this.stage === 'tload' || this.stage === 'lobby' || this.stage === 'store' || this.stage === 'collection'; }
  /** 峡谷手机端前端页面（登录 / 大厅主页 / 选模式 / 派对房间 / 排队 / 接受 / 选英雄…）用高清像素比；gameApp 每帧读，进局（phase ≠ front）自动回画质档。大乱斗 / 桌面恒 false。 */
  hiRes() { return this.classic && this.m; }
  relayout() {
    if (this.c.layoutFor && this.mobileOk(this.stage) && this.mRelayout()) return; // M3
    if (this.stage === 'login') this.showLogin();
    else if (this.stage === 'lobby') this.showLobby(this.tip);
    else if (this.stage === 'store') { this.stage = 'lobby'; this.openStore(); }
    else if (this.stage === 'collection') { this.stage = 'lobby'; this.openCollection(); }
  }

  // ================= 手机版 M3 =================
  /** 当前页是按手机横屏布局建的（只有触屏 gameApp 给了 layoutFor 才可能为 true；桌面恒 false） */
  m = false;
  private lay(stage: string) { this.m = this.c.layoutFor?.(stage) ?? false; return this.m; }
  /** 有手机横屏布局的阶段：首页 / 大厅 / 匹配 / 确认 / 加载 / 商城 / 藏品，大乱斗选英雄；峡谷自选英雄（峡谷手机版 B3：mRiftSelect，生产大乱斗包进不了峡谷） */
  mobileOk(stage: string) { return stage === 'login' || stage === 'home' || stage === 'mode' || stage === 'featured' || stage === 'champ' || stage === 'pose' || stage === 'board' || stage === 'missions' || stage === 'event' || stage === 'tuts' || stage === 'tload' || stage === 'lobby' || stage === 'queue' || stage === 'ready' || stage === 'loading' || stage === 'store' || stage === 'collection' || stage === 'select' || stage === 'final'; }
  /** 手机布局下尺寸变了（转屏 / 工具栏伸缩）：按新尺寸重建当前页，状态保留。返回 false = 现在不该用手机布局（交回 M2c 的处理） */
  private mRelayout(): boolean {
    const st = this.stage;
    if (st === 'login') { this.showLogin(); return true; }
    if (st === 'home') { this.showHome(); return true; } // T-24：峡谷大厅主页
    if (st === 'featured') { this.showFeatured(); return true; } // gap/wr_ui：商城精选
    if (st === 'champ') { this.showChamp(); return true; } // gap/wr_ui batch4a
    if (st === 'pose') { this.showPose(); return true; }
    if (st === 'board') { this.showBoard(); return true; }
    if (st === 'missions') { this.showMissions(); return true; } // gap/wr_ui batch4b
    if (st === 'event') { this.showEvent(); return true; }
    if (st === 'tuts') { this.showTutorials(); return true; }
    if (st === 'tload') { this.showTLoad(); return true; }
    if (st === 'mode') { this.showMode(); return true; } // T-32：峡谷选模式页（只有峡谷手机版会进这个阶段）
    if (st === 'lobby') { this.showLobby(this.tip); return true; }
    if (st === 'store') { this.openStore(); return true; }
    if (st === 'collection') { this.openCollection(); return true; }
    if (!this.lay(st)) return false;
    if (st === 'queue' || st === 'ready') {
      this.H.lobby?.q?.vid?.dispose(); const s = this.scr.lobby; s.clear(); this.H.lobby = {} as any;
      s.build(() => this.classic ? mRiftParty2(this, '') : mLobby(this, '')); const H = this.H.lobby; // T-32：峡谷走新派对房间布局
      this.setTray(-1); this.refreshPos(); this.setReadyVisible(false);
      H.find.setEnabled(false); H.find.label?.set('匹配中…');
      H.q.vid.setVideo(FRONT_TEX.queueVideo); void H.q.vid.video?.play().catch(() => {}); this.setQueueVisible(true);
      if (st === 'ready') {
        H.q.title.set('已找到对局'); H.q.spin.setVisible(false); this.setReadyVisible(true);
        if (this.accepted) { H.rc.accept.setEnabled(false); H.rc.accept.label?.set('已接受'); H.rc.title.set('等待其他玩家…'); H.rc.decline.setVisible(false); }
      }
      return true;
    }
    if ((st === 'select' || st === 'final') && this.classic) { // 峡谷手机版 B3：峡谷选人按新尺寸重建，悬停 / 锁定 / 筛选状态在 seats / rs 里保留
      if (!this.H.sel?.ally) return false;
      const s = this.scr.select; s.clear(); this.H.sel = {} as any; s.build(() => this.wrSel()); const H = this.H.sel; // T-32：选人页照参考图（旧 mRiftSelect 保留未删）
      if (st === 'final') { H.title.set('最终阶段'); H.phase.set('所有玩家已锁定 · 即将进入游戏'); }
      this.rs.shown = ''; this.riftFilter(this.rs.filter); return true;
    }
    if (st === 'select' || st === 'final') {
      if (!this.draft) return false;
      const s = this.scr.select; s.clear(); s.build(() => mSelect(this)); const H = this.H.sel; const D = this.draft;
      this.sel.hover = ''; this.askId = 0; this.setAsk(null);
      if (st === 'final') { H.title.set('最终阶段'); H.phase.set('所有玩家已锁定 · 即将进入游戏'); }
      const lines = D.events.filter(e => D.seats[e.seat].team === 0).map(e => this.logLine(e)).filter(Boolean).slice(-H.log.length);
      lines.forEach((t, k) => { const l = H.log[H.log.length - lines.length + k]; l.set(t); l.setColor(k === lines.length - 1 ? TEXT : TEXT_DIM); });
      this.refreshSelect(); return true;
    }
    if (st === 'loading') {
      const s = this.scr.loading; s.clear(); const meI = this.net || this.meI ? this.meI : this.blue.findIndex(x => !x.bot);
      s.build(() => this.classic ? this.wrLoad(meI) : mLoading(this, meI)); return true;
    }
    return false;
  }

  // ================= 登录 =================
  showLogin() {
    const s = this.scr.login; s.clear(); this.stage = 'login'; this.lay('login'); const { w, h } = this;
    music(null); // 登录页：不放登录开场音乐 / 音效
    if (this.m) { s.build(() => mLogin(this)); this.show('login'); return; } // M3
    s.build(() => {
      this.bg(FRONT_TEX.loginBg, 1, -10, FrontFlow.GAMEFLOW_CROP);
      new Panel(this.ui, this.ui.fullRect(), { radius: 0, top: 0x010a13, bottom: 0x010a13, border: 0, borderW: 0, alpha: 0.25, z: -9 }); // M2c：铺满整块画布（桌面 = (0,0,w,h)）
      // 不仿官方登录页：没有侧边白色面板、没有输入框；居中静态字标 + 一个「游客」按钮
      if (!SITE) new Icon(this.ui, { x: w / 2 - 210, y: h * 0.2, w: 420, h: 158 }, FRONT_TEX.logo, 2);
      new Label(this.ui, w / 2, h * 0.2 + 170, this.classic ? "SUMMONER'S RIFT · 召唤师峡谷" : 'HOWLING ABYSS · 极地大乱斗', { font: FONT_TITLE, size: 22, color: GOLD, anchorX: 'center' });
      new Label(this.ui, w / 2, h * 0.2 + 204, '本地单机演示 · 5v5 电脑对局', { size: 15, color: TEXT, anchorX: 'center' });
      const bw = 260, bh = 64;
      new Button(this.ui, { x: w / 2 - bw / 2, y: h * 0.62, w: bw, h: bh }, '游客', () => this.guest(), { snd: 'gold', size: 24, skin: { normal: FRONT_TEX.find, hover: FRONT_TEX.findOver }, z: 10 });
      new Label(this.ui, w / 2, h * 0.62 + bh + 16, '以游客身份进入：名字在本机随机生成，不需要也不收集任何账号信息', { size: 13, color: TEXT_DIM, anchorX: 'center' });
      if (!SITE) new Label(this.ui, w / 2, h - 34, '仅在本机运行，不联网', { size: 12, color: TEXT_DIM, anchorX: 'center' });
    });
    this.show('login');
  }
  guest() { if (this.stage !== 'login') return; this.name = guestName(); if (this.classic && this.c.layoutFor?.('home')) { this.showHome(); return; } this.showLobby(); } // T-24：峡谷手机版先进大厅主页（原 T-32 直接进选模式页）
  /** T-24：峡谷手机版大厅主页（国服 7.2）；不是手机横屏布局就直接进大厅 */
  showHome() { this.stage = 'home'; if (!this.lay('home') || !this.classic) { this.stage = 'login'; this.showLobby(); return; } music('music_home'); ambience(null); this.H.lobby?.q?.vid?.dispose(); buildWRHome(this); this.show('home'); }
  /** gap/wr_ui：峡谷手机版「商城 · 精选」（Wild Rift featured）；从主菜单底栏「商城」进，返回回主菜单；英雄 / 皮肤 / 购买进原商城页 */
  featSel = 0; wrModeKey = 'pvp';
  /** gap/wr_ui batch4a：峡谷手机版「英雄详情 / 姿势 / 排行榜」（Wild Rift amumu-champion / champion-pose / champion-leaderboard）；只从 wrHome 底栏「藏品」「排行」进，非峡谷手机布局退回原藏品页 / 主页 */
  wrChamp = 'Amumu'; wrChampFrom: 'home' | 'board' = 'home'; wrAbil = -1; wrPoseSel = 0; wrBoardTab = 0; wrSkin?: Record<string, number>; wrWish?: Record<string, boolean>;
  showChamp(id?: string) { if (!this.classic || !this.lay('champ')) { this.openCollection(); return; } if (id) { this.wrChamp = id; this.wrAbil = -1; } if (this.stage !== 'champ') this.wrPoseSel = 0; this.stage = 'champ'; this.H.lobby?.q?.vid?.dispose(); buildWRChamp(this); this.show('champ'); }
  showPose() { if (!this.classic || !this.lay('pose')) { this.showChamp(); return; } this.stage = 'pose'; buildWRPose(this); this.show('pose'); }
  showBoard() { if (!this.classic || !this.lay('board')) { this.showHome(); return; } this.stage = 'board'; this.wrChampFrom = 'home'; this.H.lobby?.q?.vid?.dispose(); buildWRBoard(this); this.show('board'); }
  /** gap/wr_ui batch4b：峡谷手机版「任务 / 活动任务（学院、诺克萨斯兄弟会）/ 教程列表 / 教程加载页」；只从 wrHome 进，非峡谷手机布局退回主页 */
  wrMisTab = 0; wrEvKey: 'academy' | 'noxian' = 'noxian'; wrEvTab?: number; wrEvDay = 0; wrTutFrom: 'missions' | 'event' | 'home' = 'missions'; wrTutOff = 0; wrTut = 0; wrTLoadP = 0; wrTLoadHold?: number; wrTutDone?: Set<number>;
  showMissions() { if (!this.classic || !this.lay('missions')) { this.showHome(); return; } this.stage = 'missions'; this.H.lobby?.q?.vid?.dispose(); buildWRMissions(this); this.show('missions'); }
  showEvent(key?: 'academy' | 'noxian') { if (!this.classic || !this.lay('event')) { this.showHome(); return; } if (key && key !== this.wrEvKey) { this.wrEvKey = key; this.wrEvTab = undefined; this.wrEvDay = 0; } this.stage = 'event'; this.H.lobby?.q?.vid?.dispose(); buildWREvent(this); this.show('event'); }
  showTutorials() { if (!this.classic || !this.lay('tuts')) { this.showHome(); return; } this.stage = 'tuts'; this.H.lobby?.q?.vid?.dispose(); buildWRTutorials(this); this.show('tuts'); }
  showTLoad() { if (!this.classic || !this.lay('tload')) { this.showHome(); return; } this.stage = 'tload'; buildWRTLoad(this); this.show('tload'); }
  showFeatured() { if (!this.classic || !this.lay('featured')) { this.openStore(); return; } this.stage = 'featured'; this.H.lobby?.q?.vid?.dispose(); buildWRFeatured(this); this.show('featured'); }
  /** T-32：峡谷手机版 ① 选模式页（参考图 ref_05）；不是手机横屏布局就直接进大厅 */
  showMode() { this.stage = 'mode'; if (!this.lay('mode') || !this.classic) { this.stage = 'login'; this.showLobby(); return; } music('music_home'); ambience(null); this.H.lobby?.q?.vid?.dispose(); buildMode(this); this.show('mode'); }
  /** T-32：选模式页 → 派对房间 */
  enterParty() { if (this.stage === 'mode') this.showLobby(); }
  /** 切换模式后重新载入页面：直接回大厅（游客名字存在本机） */
  enterLobby() { this.name = guestName(); this.showLobby(); }

  // ================= 大厅 / 匹配 / 确认 =================
  showLobby(tip = '') {
    music('music_home'); ambience(null);
    this.H.lobby?.q?.vid?.dispose(); const s = this.scr.lobby; s.clear(); this.stage = 'lobby'; this.tip = tip; this.lay('lobby'); const { w, h } = this; const H = this.H.lobby = {} as any;
    this.blue = [this.seat(this.name, false)]; this.red = [];
    if (this.m) { ensure({ playable: this.playableIds() }); s.build(() => this.classic ? mRiftParty2(this, tip) : mLobby(this, tip)); } else s.build(() => { // T-32：峡谷手机版 = 新派对房间（ref_06）
      this.bg(this.classic ? RIFT_TEX.lobbyBg : FRONT_TEX.lobbyBg); this.bg(FRONT_TEX.vignette, 1, -9);
      // 顶栏
      new Panel(this.ui, { x: 0, y: 0, w, h: 76 }, { radius: 0, top: 0x0a1428, bottom: 0x010a13, border: GOLD_DIM, borderW: 0, alpha: 0.9, z: 0 });
      new Panel(this.ui, { x: 0, y: 75, w, h: 1 }, { radius: 0, top: GOLD_DIM, bottom: GOLD_DIM, border: GOLD_DIM, borderW: 0, alpha: 0.8, z: 1 });
      if (!SITE) new Icon(this.ui, { x: 18, y: 8, w: 160, h: 60 }, FRONT_TEX.logo, 2);
      H.play = new Icon(this.ui, { x: 196, y: 10, w: 146, h: 58 }, FRONT_TEX.playHover, 2);
      new Label(this.ui, 262, 27, '大厅', { font: FONT_TITLE, size: 18, color: TEXT, anchorX: 'center', z: 3 });
      new Label(this.ui, 380, 28, this.classic ? '召唤师峡谷 · 匹配模式' : '极地大乱斗', { size: 16, color: GOLD, z: 3 });
      // 顶栏右侧：蓝色精萃余额 + 商城 / 藏品入口（没有存档或 ?seed= / ?capture= 时不显示余额数字）
      ensure({ playable: this.playableIds() });
      const beTxt = lobbyEssenceText();
      if (beTxt) {
        const oe = (peek()?.oe ?? 0).toLocaleString('zh-CN');
        new Icon(this.ui, { x: w - 680, y: 22, w: 32, h: 32 }, COL_TEX.oe, 3);
        H.oe = new Label(this.ui, w - 644, 26, oe, { font: FONT_TITLE, size: 18, color: GOLD, z: 3 });
        new Icon(this.ui, { x: w - 540, y: 20, w: 36, h: 36 }, STORE_TEX.be, 3);
        H.be = new Label(this.ui, w - 500, 26, beTxt, { font: FONT_TITLE, size: 18, color: GOLD, z: 3 });
      }
      new Button(this.ui, { x: w - 400, y: 18, w: 70, h: 40 }, '商城', () => this.openStore(), { snd: 'gold', size: 15, z: 10 });
      new Button(this.ui, { x: w - 324, y: 18, w: 70, h: 40 }, '藏品', () => this.openCollection(), { snd: 'grid', size: 15, z: 10 });
      // 右上：头像 #29 + 名字
      new Icon(this.ui, { x: w - 250, y: 9, w: 58, h: 58 }, FRONT_TEX.profile, 3, { round: true });
      new Icon(this.ui, { x: w - 256, y: 3, w: 70, h: 70 }, FRONT_TEX.iconRing, 4);
      new Label(this.ui, w - 180, 18, this.name, { size: 16, color: TEXT, z: 3 });
      new Label(this.ui, w - 180, 42, '游客 · 本地', { size: 12, color: TEXT_DIM, z: 3 });
      // 左侧：模式卡片
      new Icon(this.ui, { x: 40, y: 110, w: 222, h: 202 }, FRONT_TEX.modePanel, 1);
      new Icon(this.ui, { x: 91, y: 122, w: 120, h: 120 }, this.classic ? RIFT_TEX.modeIconHover : FRONT_TEX.modeIconHover, 2);
      new Label(this.ui, 151, 252, this.classic ? '召唤师峡谷' : '极地大乱斗', { font: FONT_TITLE, size: 20, color: TEXT, anchorX: 'center', z: 3 });
      new Label(this.ui, 151, 280, this.classic ? '匹配模式 · 5v5 · 电脑对手' : '嚎哭深渊 · 5v5 · 电脑对手', { size: 12, color: TEXT_DIM, anchorX: 'center', z: 3 });
      new Label(this.ui, 40, 330, this.classic ? '三条兵线 · 先选分路再自选英雄\n匹配到 9 名电脑玩家（电脑补位）\n玩家按 B 回城 · 电脑会在安全时回城买装备' : '单一路线 · 随机分到 9 名电脑玩家\n不能回城 · 泉水外不能购买\n不提供排位模式', { size: 13, color: TEXT_DIM, lineHeight: 1.6, z: 3 });
      // M5.2 模式切换：两个原版模式图标（大乱斗 / 峡谷），点另一个模式会重新载入那张地图后回到大厅
      // 部署第 ① 步：生产版只打包大乱斗素材（没有峡谷地图），不显示模式切换
      // gap/rift_only ①：峡谷里没有 switchMode（大乱斗入口隐藏）→ 不画「切换模式」；?map=map12 内部进大乱斗时照旧
      if (!NO_RIFT && this.c.switchMode) new Label(this.ui, 40, 420, '切换模式', { font: FONT_TITLE, size: 14, color: GOLD, z: 3 });
      H.modes = NO_RIFT || !this.c.switchMode ? [] : ([['aram', FRONT_TEX.modeIcon, FRONT_TEX.modeIconHover, '极地大乱斗'], ['classic', RIFT_TEX.modeIcon, RIFT_TEX.modeIconHover, '召唤师峡谷']] as const).map(([m, ic, hov, nm], k) => {
        const cur = (m === 'classic') === this.classic; const x = 44 + k * 110, y = 446;
        const b = new Button(this.ui, { x, y, w: 92, h: 92 }, '', () => { if (!cur && this.stage === 'lobby') this.c.switchMode?.(m); }, { snd: cur ? null : 'gold', z: 10, skin: { normal: cur ? hov : ic, hover: hov } }); b.panel.mesh.visible = false;
        new Label(this.ui, x + 46, y + 96, nm + (cur ? '（当前）' : ''), { size: 12, color: cur ? GOLD : TEXT_DIM, anchorX: 'center', z: 3 });
        return b;
      });
      // 中间：5 个队伍横幅（玩家 + 4 个空位，匹配时电脑补齐）
      H.banners = [] as any[];
      const bw = 150, bh = 217, gap = 22, x0 = w / 2 - (5 * bw + 4 * gap) / 2 + 70, y0 = 120;
      for (let i = 0; i < 5; i++) {
        const x = x0 + i * (bw + gap), filled = i === 0;
        const ban = new Icon(this.ui, { x, y: y0, w: bw, h: bh }, filled ? FRONT_TEX.bannerFilled : FRONT_TEX.bannerEmpty, 1);
        const ic = new Icon(this.ui, { x: x + bw / 2 - 38, y: y0 + 46, w: 76, h: 76 }, filled ? FRONT_TEX.profile : null, 2, { round: true }); ic.setVisible(filled);
        const fr = new Icon(this.ui, { x: x + bw / 2 - 44, y: y0 + 40, w: 88, h: 88 }, FRONT_TEX.iconFrame, 3); fr.setVisible(filled);
        const nm = new Label(this.ui, x + bw / 2, y0 + 140, filled ? this.name : '', { size: 14, color: TEXT, anchorX: 'center', z: 4 });
        const sub = new Label(this.ui, x + bw / 2, y0 + 164, filled ? '你 · 队长' : '空位', { size: 12, color: TEXT_DIM, anchorX: 'center', z: 4 });
        // 峡谷：分路图标（自己的横幅可点，电脑在匹配后显示分到的位置）
        const p1 = this.classic ? new Button(this.ui, { x: x + bw / 2 - 44, y: y0 + 176, w: 40, h: 40 }, '', () => { if (i === 0) this.openTray(0); }, { snd: 'grid', z: 10, skin: { normal: RIFT_TEX.banner('primary', i === 0 ? this.pos[0] : null) } }) : null;
        const p2 = this.classic ? new Button(this.ui, { x: x + bw / 2 + 4, y: y0 + 176, w: 40, h: 40 }, '', () => { if (i === 0) this.openTray(1); }, { snd: 'grid', z: 10, skin: { normal: RIFT_TEX.banner('secondary', i === 0 ? this.pos[1] : null) } }) : null;
        [p1, p2].forEach(b => { if (b) { b.panel.mesh.visible = false; b.setVisible(i === 0); } });
        H.banners.push({ ban, ic, fr, nm, sub, p1, p2 });
      }
      if (this.classic) {
        // 原版分路选择托盘：上 / 野 / 中 / 下 / 辅 / 补位
        const tx = x0 - 30, ty = y0 + bh + 44; H.tray = {} as any;
        H.tray.bg = new Panel(this.ui, { x: tx, y: ty, w: 6 * 56 + 24, h: 96 }, { radius: 4, top: 0x0a1428, bottom: 0x010a13, border: GOLD_DIM, borderW: 1.5, alpha: 0.96, z: 30 });
        H.tray.title = new Label(this.ui, tx + 12, ty + 8, '', { size: 13, color: GOLD, z: 32 });
        H.tray.btns = POS_ALL.map((p, k) => { const b = new Button(this.ui, { x: tx + 12 + k * 56, y: ty + 30, w: 48, h: 48 }, '', () => this.pickPos(p), { snd: 'grid', z: 33, skin: { normal: RIFT_TEX.pos(p), hover: RIFT_TEX.pos(p, '-hover') } }); b.panel.mesh.visible = false; return b; });
        H.tray.names = POS_ALL.map((p, k) => new Label(this.ui, tx + 36 + k * 56, ty + 80, ROLE_LABEL[p], { size: 11, color: TEXT_DIM, anchorX: 'center', z: 32 }));
        H.trayAll = [H.tray.bg, H.tray.title, ...H.tray.btns, ...H.tray.names];
        H.posTip = new Label(this.ui, x0 + bw / 2, y0 + bh + 18, '', { size: 12, color: 0xffd36b, anchorX: 'center', z: 3 });
      }
      new Label(this.ui, w / 2 + 70 + (this.classic ? 90 : 0), y0 + bh + 18, '空位会在匹配时由电脑玩家补齐', { size: 13, color: TEXT_DIM, anchorX: 'center' });
      // 底部：寻找对局
      H.find = new Button(this.ui, { x: w / 2 + 70 - 125, y: h - 120, w: 250, h: 62 }, '寻找对局', () => this.findMatch(), { snd: 'find', size: 20, skin: { normal: FRONT_TEX.find, hover: FRONT_TEX.findOver, disabled: FRONT_TEX.findOff }, z: 10 });
      if (this.c.openNet && !this.classic) H.net = new Button(this.ui, { x: w / 2 + 70 + 140, y: h - 112, w: 150, h: 46 }, '联机房间', () => { if (this.stage === 'lobby') this.c.openNet!(); }, { snd: 'gold', size: 17, z: 10 }); // 联机第 ③ 步
      H.tip = new Label(this.ui, w / 2 + 70, h - 46, tip, { size: 14, color: 0xffd36b, anchorX: 'center' });
      // 匹配面板（顶部居中，排队循环视频做底，video 元素只作纹理源）
      H.q = {} as any; const qx = w / 2 - 170, qy = 84;
      // 排队背景：静态底图 + 原版循环视频（webm 带 alpha，只有流光线条，要叠在底图上）
      H.q.bg = new Icon(this.ui, { x: qx, y: qy, w: 340, h: 92 }, FRONT_TEX.queueStatic, 5, { fit: 'cover' });
      H.q.vid = new Icon(this.ui, { x: qx, y: qy, w: 340, h: 92 }, null, 5.5, { fit: 'cover' }); H.q.vid.mat.visible = false;
      H.q.frame = new Panel(this.ui, { x: qx, y: qy, w: 340, h: 92 }, { radius: 2, top: 0x000000, bottom: 0x000000, border: GOLD, borderW: 1.5, alpha: 0.5, z: 6 });
      H.q.title = new Label(this.ui, qx + 18, qy + 12, '正在寻找对局', { font: FONT_TITLE, size: 18, color: TEXT, z: 8 });
      H.q.time = new Label(this.ui, qx + 322, qy + 12, '00:00', { font: FONT_TITLE, size: 18, color: GOLD, anchorX: 'right', z: 8 });
      H.q.found = new Label(this.ui, qx + 18, qy + 44, '', { size: 13, color: TEXT, z: 8 });
      H.q.spin = new Icon(this.ui, { x: qx + 146, y: qy + 11, w: 22, h: 22 }, FRONT_TEX.spinner, 8);
      H.q.cancel = new Button(this.ui, { x: qx + 250, y: qy + 54, w: 76, h: 28 }, '取消', () => this.cancelQueue(), { snd: 'quit', size: 13, z: 9 });
      H.qAll = [H.q.vid, H.q.bg, H.q.frame, H.q.title, H.q.time, H.q.found, H.q.cancel, H.q.spin];
      // 对局确认（Ready Check）
      H.rc = {} as any; const cx = w / 2, cy = h / 2 + 10;
      H.rc.dim = new Panel(this.ui, { x: 0, y: 0, w, h }, { radius: 0, top: 0x000000, bottom: 0x000000, border: 0, borderW: 0, alpha: 0.6, z: 20 });
      H.rc.bg = new Icon(this.ui, { x: cx - 160, y: cy - 220, w: 320, h: 320 }, this.classic ? RIFT_TEX.rcBg : FRONT_TEX.rcBg, 21, { round: true });
      H.rc.frame = new Icon(this.ui, { x: cx - 207, y: cy - 267, w: 414, h: 414 }, FRONT_TEX.rcFrame, 23);
      H.rc.title = new Label(this.ui, cx, cy - 106, '已找到对局！', { font: FONT_TITLE, size: 30, color: TEXT, anchorX: 'center', z: 24 });
      H.rc.sub = new Label(this.ui, cx, cy - 62, this.classic ? '召唤师峡谷 · 匹配模式' : '极地大乱斗 · 嚎哭深渊', { size: 15, color: GOLD, anchorX: 'center', z: 24 });
      H.rc.count = new Label(this.ui, cx, cy - 30, '', { font: FONT_TITLE, size: 22, color: TEXT, anchorX: 'center', z: 24 });
      H.rc.accept = new Button(this.ui, { x: cx - 106, y: cy + 92, w: 212, h: 70 }, '接受！', () => this.accept(), { snd: 'gold', size: 22, skin: { normal: FRONT_TEX.accept, hover: FRONT_TEX.acceptHover }, z: 25 });
      H.rc.decline = new Button(this.ui, { x: cx - 50, y: cy + 172, w: 100, h: 30 }, '拒绝', () => this.decline(), { snd: 'quit', size: 13, z: 25 });
      H.rcAll = Object.values(H.rc);
    });
    this.setQueueVisible(false); this.setReadyVisible(false); this.setTray(-1); this.refreshPos();
    this.show('lobby');
    this.paintToast();
  }
  // ---------- 峡谷分路选择 ----------
  private trayK = -1;
  private setTray(k: number) { const H = this.H.lobby; this.trayK = k; H.trayAll?.forEach((n: any) => n.setVisible(k >= 0)); if (k >= 0) H.tray.title.set(k === 0 ? '选择主要位置' : '选择次要位置'); }
  openTray(k: number) { if (this.stage !== 'lobby') return; this.setTray(this.trayK === k ? -1 : k); }
  pickPos(p: Pos) {
    const k = this.trayK; if (k < 0 || this.stage !== 'lobby') return;
    const o = 1 - k; if (this.pos[o] === p && p !== 'fill') this.pos[o] = this.pos[k]; // 和另一个位置相同时互换（原版行为）
    this.pos[k] = p; if (k === 0 && p === 'fill') this.pos[1] = null; // 主位置选补位就不需要副位置
    try { localStorage.setItem('aram3d.positions', JSON.stringify(this.pos)); } catch { /* 忽略 */ }
    this.setTray(-1); this.refreshPos();
  }
  private posReady() { return !this.classic || (!!this.pos[0] && (this.pos[0] === 'fill' || !!this.pos[1])); }
  private refreshPos() {
    const H = this.H.lobby; if (!this.classic || !H?.banners) return; const b = H.banners[0];
    b.p1.skinIcon?.setUrl(RIFT_TEX.banner('primary', this.pos[0])); b.p2.skinIcon?.setUrl(RIFT_TEX.banner('secondary', this.pos[1]));
    b.p1.opts.skin!.normal = RIFT_TEX.banner('primary', this.pos[0]); b.p2.opts.skin!.normal = RIFT_TEX.banner('secondary', this.pos[1]);
    b.p2.setVisible(this.pos[0] !== 'fill');
    const r = this.posReady(); H.find.setEnabled(r && this.stage === 'lobby');
    H.posTip.set(r ? `${ROLE_LABEL[this.pos[0]!]}${this.pos[0] === 'fill' ? '' : ' / ' + ROLE_LABEL[this.pos[1]!]}` : '请先选择主要位置和次要位置');
    H.posTip.setColor(r ? GOLD : 0xffd36b);
  }
  /** 录屏脚本：分路按钮 / 托盘按钮的屏幕坐标 */
  posBtn(what: 'primary' | 'secondary' | Pos) {
    const H = this.H.lobby; const b: Button | undefined = what === 'primary' ? H?.banners?.[0]?.p1 : what === 'secondary' ? H?.banners?.[0]?.p2 : H?.tray?.btns?.[POS_ALL.indexOf(what as Pos)];
    return b ? { x: b.rect.x + b.rect.w / 2, y: b.rect.y + b.rect.h / 2 } : null;
  }
  private seat(name: string, bot: boolean): Seat { return { name, bot, champ: null, locked: false, hoverAt: 0, lockAt: 0 }; }
  private setQueueVisible(v: boolean) { this.H.lobby.qAll.forEach((n: any) => n.setVisible(v)); }
  private setReadyVisible(v: boolean) { this.H.lobby.rcAll.forEach((n: any) => n.setVisible(v)); }
  findMatch() {
    if (this.stage !== 'lobby' || !this.posReady()) return; const H = this.H.lobby; this.setTray(-1);
    music('music_queue'); this.stage = 'queue'; this.queue = { t: 0, dur: SELECT.queueMin + Math.random() * (SELECT.queueMax - SELECT.queueMin), found: 1 };
    H.find.setEnabled(false); H.find.label?.set('匹配中…'); H.tip.set('');
    if (!H.q.vid.video) H.q.vid.setVideo(FRONT_TEX.queueVideo);
    void H.q.vid.video?.play().catch(() => {});
    this.setQueueVisible(true);
    // 本地模拟：凑齐 9 个电脑（4 名队友 + 5 名对手）
    const used = new Set([this.name]); const n = botNames(9, used);
    this.blue = [this.seat(this.name, false), ...n.slice(0, 4).map(s => this.seat(s, true))]; this.red = n.slice(4).map(s => this.seat(s, true));
    if (this.classic) {
      // 匹配分路：自己按主 / 副位置分配，电脑补齐其余位置（对面 5 个位置各一人）
      const mine = assignRole(this.pos[0] ?? 'fill', this.pos[1] ?? 'fill'); const rest = ROLES.filter(r => r !== mine).sort(() => Math.random() - 0.5);
      this.blue[0].role = mine; rest.forEach((r, k) => (this.blue[k + 1].role = r));
      [...ROLES].sort(() => Math.random() - 0.5).forEach((r, k) => (this.red[k].role = r));
    }
  }
  cancelQueue() { if (this.stage !== 'queue') return; this.H.lobby.q.vid.video?.pause(); this.showLobby('已取消匹配'); }
  accept() {
    if (this.stage !== 'ready') return; const H = this.H.lobby; this.accepted = true;
    H.rc.accept.setEnabled(false); H.rc.accept.label?.set('已接受'); H.rc.title.set('等待其他玩家…'); H.rc.decline.setVisible(false);
  }
  decline() { if (this.stage !== 'ready' || this.accepted) return; this.showLobby('你拒绝了对局'); }
  private accepted = false; private rcT = 0; private acceptedAt = 0;
  private updateLobby(dt: number) {
    const H = this.H.lobby;
    if (this.m && this.classic) H.riftTick?.(dt); // T-32：峡谷派对房间（顶部标签 / 大键两态）
    if (this.stage === 'queue') {
      const q = this.queue; q.t += dt; H.q.vid.mat.visible = !!H.q.vid.mat.map; H.q.spin.mesh.rotation.z = -q.t * 4;
      const found = Math.min(10, 1 + Math.floor((q.t / q.dur) * 9.999)); q.found = found;
      H.q.time.set(`00:${String(Math.floor(q.t)).padStart(2, '0')}`); H.q.found.set(`已找到 ${found} / 10 名玩家（电脑）· 预计 00:0${Math.ceil(q.dur)}`);
      // 队友横幅随匹配进度补上
      for (let i = 1; i < 5; i++) { const on = found >= 1 + i * 2; const b = H.banners[i]; if (on && !b.on) { b.on = true; b.ban.setUrl(FRONT_TEX.bannerFilled); b.ic.setUrl(FRONT_TEX.profile).setVisible(true); b.fr.setVisible(true); b.nm.set(this.blue[i].name); b.sub.set(this.classic ? `电脑玩家 · ${ROLE_LABEL[this.blue[i].role!]}` : '电脑玩家'); if (b.p1) { b.p1.opts.skin!.normal = RIFT_TEX.banner('primary', this.blue[i].role!); b.p1.refresh(); b.p1.setVisible(true); } } }
      if (q.t >= q.dur) { uiSnd('readycheck'); this.stage = 'ready'; this.introGate = 'idle'; this.rcT = 0; this.accepted = false; this.acceptedAt = 0; this.setReadyVisible(true); H.rc.accept.setEnabled(true); H.rc.accept.label?.set('接受！'); H.rc.title.set('已找到对局！'); H.q.title.set('已找到对局'); H.q.spin.setVisible(false); }
    } else if (this.stage === 'ready') {
      this.rcT += dt; const left = Math.max(0, SELECT.readyTime - this.rcT);
      if (this.m && this.classic && H.riftReady) { H.riftReady(dt, left); return; } // T-32：峡谷接受对战：电脑自动接受计数「已接受 n/10」，10/10 才进选人
      H.rc.count.set(this.accepted ? '' : `${Math.ceil(left)}`);
      if (this.accepted) { this.acceptedAt += dt; if (this.acceptedAt > 1.2) { H.q.vid.video?.pause(); void this.showSelect(); } }
      else if (left <= 0) this.showLobby('未在规定时间内接受对局');
    }
  }

  // ================= 选英雄 =================
  private allIds() { return ROSTER.map(r => r.id); }
  /** 可选：配置里标了 playable，且本地规则 / 模型都齐（pool 里有） */
  playableIds() {
    const pool = new Set(this.c.pool().map(d => d.id));
    // 调试 / 截图：?playable=Annie,Ashe,… 只开放这些（模拟 M4 还没给 20 英雄打开 playable 标记时的样子）
    const only = new URLSearchParams(location.search).get('playable')?.split(',').map(s => s.trim().toLowerCase());
    return ROSTER.filter((r: RosterEntry) => isPlayable(r) && pool.has(r.id) && (!only || only.includes(r.id.toLowerCase()))).map(r => r.id);
  }
  // 极地大乱斗：随机分配 + 重随 + 替补席 + 交换（规则在 aramDraft.ts）
  draft: AramDraft | null = null;
  /** 联机第 ③ 步：自己在蓝方的座位（单机 = 0）；联机接口（单机 = null） */
  meI = 0; net: NetSelect | null = null; private snapT = 0;
  /** 联机：进入选英雄。names = 10 个座位的名字（蓝 0–4、红 5–9），humans = 真人座位 */
  async netSelect(o: { net: NetSelect; me: number; names: string[]; humans: number[]; snap?: DraftSnap }) {
    this.net = o.net; this.meI = o.me;
    this.blue = o.names.slice(0, 5).map((n, i) => this.seat(n, !o.humans.includes(i))); this.red = o.names.slice(5).map(n => this.seat(n, true));
    await this.showSelect();
    if (o.snap) this.netSnap(o.snap);
    if (!o.net.host) { o.net.act('sum', this.sumPick); o.net.act('rune', this.runePage); } // gameplay1 B2 WR4：自选符文页也报 // gap B7：进选人先把自己记住的两格报给房主（之后每次改都再报）
  }
  /** 联机（队友）：收到房主的选英雄快照 */
  netSnap(s: DraftSnap) {
    const D = this.draft; if (!D || !this.net || this.net.host) return;
    D.seats = s.seats; D.bench = s.bench; D.trades = s.trades; D.t = s.t; D.events = s.events; this.sel.t = s.selT;
    if (s.stage === 'final' && this.stage === 'select') { this.stage = 'final'; this.H.sel?.title.set('最终阶段'); this.H.sel?.phase.set('所有玩家已锁定 · 即将进入游戏'); }
    this.sel.finalT = s.finalT;
  }
  /** 联机（房主）：执行队友的操作 */
  netAct(seat: number, a: string, arg: any) {
    if (a === 'rune') { if (this.net?.host && seat >= 1 && seat <= 4 && !this.draft?.seats[seat]?.bot && (this.stage === 'select' || this.stage === 'final')) { if (arg === null) delete this.netRunes[seat]; else if (validRunePage(arg)) this.netRunes[seat] = arg; } return; } // gameplay1 B2 WR4
    if (a === 'sum') { if (this.net?.host && seat >= 1 && seat <= 4 && !this.draft?.seats[seat]?.bot && (this.stage === 'select' || this.stage === 'final') && validPick(false, arg, this.c.summonerRules?.())) this.netSums[seat] = [arg[0], arg[1]]; return; } // gap B7：队友的召唤师技能（最终阶段也能改，同原版）
    const D = this.draft; if (!D || !this.net?.host || this.stage !== 'select' || seat < 1 || seat > 4 || D.seats[seat]?.bot) return;
    if (a === 'reroll') { if (D.canReroll(seat)) D.reroll(seat); }
    else if (a === 'bench' && typeof arg === 'string') { if (D.canBench(seat, arg)) D.benchSwap(seat, arg); }
    else if (a === 'trade' && typeof arg === 'number') D.requestTrade(seat, arg);
    else if (a === 'answer') { const p = D.pendingOf(seat); if (p && p.to === seat) D.respond(p.id, !!arg); }
    else if (a === 'lock') { if (!D.seats[seat].locked && !D.pendingOf(seat)) D.lock(seat); }
  }
  private draftSnap(): DraftSnap { const D = this.draft!; return { seats: D.seats.map(s => ({ ...s, taste: {} })), bench: D.bench, trades: D.trades, t: D.t, events: D.events, selT: this.sel.t, stage: this.stage, finalT: this.sel.finalT }; }
  /** 联机：直接进加载（开局参数来自房主；重连时跳过选英雄） */
  async netLoading(o: { blue: string[]; red: string[]; names: string[]; humans: number[]; me: number }) {
    this.meI = o.me; this.stage = 'loading';
    await this.c.ready; // 刷新页面重连时，开局参数可能比页面自己的初始化（地图 / 素材表）先到
    await Promise.all([...o.blue, ...o.red].filter(id => !this.names[id]).map(async id => { try { const d = await loadChampion(id); this.names[id] = { hero: d.title, epithet: d.name }; } catch { this.names[id] = { hero: id, epithet: '' }; } }));
    this.blue = o.blue.map((id, i) => { const st = this.seat(o.names[i] ?? `电脑${i}`, !o.humans.includes(i)); st.champ = id; st.locked = true; return st; });
    this.red = o.red.map((id, i) => { const st = this.seat(o.names[5 + i] ?? `电脑${5 + i}`, true); st.champ = id; st.locked = true; return st; });
    this.showLoading();
  }
  /** 联机结束后回到单机状态 */
  netReset() { this.net = null; this.meI = 0; }
  private rerollPts = 0; private evShown = 0; private diceT = 0;
  /** 开局目标说明（分路图）的闸：匹配确认 10/10 之后、进选英雄之前弹一次，点「确认」才继续 showRiftSelect（牵手 12-13：应该在选英雄之前，不是进图加载完以后）。每台设备一次，?wrintro=1 强制弹，?wrintro=0 / capture 不弹；联机选人（net）不拦 */
  private introGate: 'idle' | 'open' | 'done' = 'idle';
  async showSelect() {
    if (this.classic && !this.net && this.introGate !== 'done') {
      if (this.introGate === 'open') return; // readyTick 每帧都会调 showSelect()，弹出期间直接忽略
      if (WrNexusIntro.want()) {
        this.introGate = 'open'; const I = wrIntroShared();
        I.onClose = () => { I.onClose = undefined; this.introGate = 'done'; void this.showSelect(); };
        I.show(); return;
      }
    }
    this.introGate = 'idle';
    if (this.classic) return this.showRiftSelect();
    this.stage = 'select'; await this.c.ready;
    await Promise.all(this.allIds().map(async id => { try { const d = await loadChampion(id); this.names[id] = { hero: d.title, epithet: d.name }; } catch { this.names[id] = { hero: id, epithet: '' }; } }));
    const s = this.scr.select; s.clear(); this.lay('select'); const { w, h } = this; const H = this.H.sel = {} as any;
    this.sel = { t: 0, hover: '', locked: false, finalT: 0 }; this.sumInit();
    const seed = Number(new URLSearchParams(location.search).get('seed') ?? NaN);
    const rng = isNaN(seed) ? Math.random : mulberry32(seed);
    this.rerollPts = loadRerollPoints();
    // 电脑的重随点：0~2 个随机（原版取决于各自账号积累的积分）
    const init = [...this.blue.map((st, i) => ({ name: st.name, bot: st.bot, team: 0 as const, credits: i === this.meI ? creditsOf(this.rerollPts) : Math.min(2, Math.floor(rng() * 3.2)) })),
      ...this.red.map(st => ({ name: st.name, bot: true, team: 1 as const, credits: Math.min(2, Math.floor(rng() * 3.2)) }))];
    const playable = this.playableIds();
    const allowed = hasActiveWallet() ? availableIds(playable) : null;
    const D = this.draft = new AramDraft(playable, init, rng, allowed); D.planBots(SELECT.time); this.evShown = 0; this.diceT = 0;
    this.syncSeats();
    if (this.m) s.build(() => mSelect(this)); else s.build(() => {
      this.bg(FRONT_TEX.darkBg, 1, -10, FrontFlow.GAMEFLOW_CROP);
      H.splash = new Icon(this.ui, { x: 0, y: 0, w, h }, null, -9, { fit: 'cover', opacity: 0.6 });
      new Icon(this.ui, { x: 0, y: 0, w: 350 * h / 720, h }, FRONT_TEX.backBlue, -8, { opacity: 0.9 });
      const rb = new Icon(this.ui, { x: w - 350 * h / 720, y: 0, w: 350 * h / 720, h }, FRONT_TEX.backRed, -8, { opacity: 0.9 }); rb.mesh.scale.x *= -1;
      new Icon(this.ui, { x: 0, y: 0, w, h: 100 }, FRONT_TEX.topDark, -7);
      new Panel(this.ui, { x: w / 2 - 210, y: 8, w: 420, h: 98 }, { radius: 8, top: 0x000000, bottom: 0x000000, border: 0, borderW: 0, alpha: 0.5, z: -6 });
      H.title = new Label(this.ui, w / 2, 14, '极地大乱斗 · 随机英雄', { font: FONT_TITLE, size: 22, color: TEXT, anchorX: 'center', z: 3 });
      H.timer = new Label(this.ui, w / 2, 42, String(SELECT.time), { font: FONT_TITLE, size: 32, color: GOLD, anchorX: 'center', z: 3 });
      H.phase = new Label(this.ui, w / 2, 84, '可以重随、从「可用」里换英雄，或和队友交换', { size: 13, color: TEXT_DIM, anchorX: 'center', z: 3 });
      // 替补席（原版标题「可用」）：本队重随掉 / 换下来的英雄，点一下换过来
      const bs = 50, bg = 8, bn = 10, bx = w / 2 - (bn * (bs + bg) - bg) / 2 + 24, by = 118;
      new Panel(this.ui, { x: bx - 64, y: by - 8, w: bn * (bs + bg) - bg + 76, h: bs + 40 }, { radius: 4, top: 0x010a13, bottom: 0x010a13, border: GOLD_DIM, borderW: 1, alpha: 0.75, z: -5 });
      new Label(this.ui, bx - 32, by + bs / 2 - 9, '可用', { font: FONT_TITLE, size: 16, color: GOLD, anchorX: 'center', z: 3 });
      H.bench = Array.from({ length: bn }, (_v, k) => {
        const x = bx + k * (bs + bg);
        new Panel(this.ui, { x, y: by, w: bs, h: bs }, { radius: 2, top: 0x0a1428, bottom: 0x0a1428, border: 0x3c3c41, borderW: 1, alpha: 0.9, z: 0 });
        const btn = new Button(this.ui, { x, y: by, w: bs, h: bs }, '', () => this.takeBench(k), { snd: 'grid', z: 10 }); btn.panel.mesh.visible = false;
        const ic = new Icon(this.ui, { x: x + 2, y: by + 2, w: bs - 4, h: bs - 4 }, null, 12); ic.setVisible(false);
        return { btn, ic, id: '' };
      });
      H.benchTip = new Label(this.ui, w / 2 - 6, by + bs + 10, '重新随机的英雄会在这里显示。点击其中一个来替换你的选择。', { size: 12, color: TEXT_DIM, anchorX: 'center', z: 3 });
      // 左：我方 5 人（队友旁边是原版交换按钮）；右：对方 5 人（看不到对方英雄）
      H.ally = this.blue.map((st, i) => this.slot(24, 110 + i * 112, st, 'blue', i === this.meI));
      H.trade = this.blue.map((_st, i) => i === this.meI ? null : new Button(this.ui, { x: 282, y: 110 + i * 112 + 20, w: 44, h: 44 }, '', () => this.askTrade(i), { snd: 'trade', z: 10, skin: { normal: FRONT_TEX.trade, hover: FRONT_TEX.tradeHover, pressed: FRONT_TEX.tradeClick, disabled: FRONT_TEX.tradeOff } }));
      H.enemy = this.red.map((st, i) => this.slot(w - 24 - 250, 110 + i * 112, st, 'red', false));
      // 中：自己的英雄（下方压暗，保证文字在原画上可读）
      new Panel(this.ui, { x: w / 2 - 330, y: h - 262, w: 660, h: 262 }, { radius: 10, top: 0x010a13, bottom: 0x010a13, border: 0, borderW: 0, alpha: 0.55, z: -5 });
      H.pickName = new Label(this.ui, w / 2, h - 250, '', { font: FONT_TITLE, size: 34, color: TEXT, anchorX: 'center', z: 3 });
      H.pickSub = new Label(this.ui, w / 2, h - 204, '', { size: 15, color: GOLD, anchorX: 'center', z: 3 });
      // 事件记录（只显示我方）
      H.log = Array.from({ length: 4 }, (_v, k) => new Label(this.ui, w / 2, h - 172 + k * 18, '', { size: 12, color: TEXT_DIM, anchorX: 'center', z: 3 }));
      // 下：原版骰子（重随）+ 锁定
      H.dice = new Button(this.ui, { x: w / 2 - 316, y: h - 104, w: 136, h: 92 }, '', () => this.rerollMe(), { snd: 'reroll', z: 10, skin: { normal: FRONT_TEX.dice, hover: FRONT_TEX.diceHover, pressed: FRONT_TEX.diceClick, disabled: FRONT_TEX.diceOff } });
      H.diceN = new Label(this.ui, w / 2 - 248, h - 124, '', { font: FONT_TITLE, size: 15, color: GOLD, anchorX: 'center', z: 3 });
      H.lock = new Button(this.ui, { x: w / 2 - 130, y: h - 100, w: 260, h: 72 }, '锁定', () => this.lockIn(), { snd: 'lock', size: 22, font: FONT_TITLE, skin: { normal: FRONT_TEX.lock, hover: FRONT_TEX.lockHover, pressed: FRONT_TEX.lockClick, disabled: FRONT_TEX.lockOff }, z: 10 });
      H.ptsTip = new Label(this.ui, w / 2 + 150, h - 40, '', { size: 12, color: TEXT_DIM, z: 3 }); // gap B7：让出锁定右边给 D/F 两格
      this.mkSumPicker(w / 2 + 150, h - 98, 48, 8, { x: w / 2 + 70, y: h - 270, s: 44, cols: 5 }, true); // gap B7：召唤师技能（原版在锁定按钮右边）
      // 交换请求弹窗（电脑向你发起）
      const px = w / 2 - 230, py = h / 2 - 120; H.ask = {} as any;
      H.ask.bg = new Panel(this.ui, { x: px, y: py, w: 460, h: 186 }, { radius: 4, top: 0x0a1428, bottom: 0x010a13, border: GOLD, borderW: 1.5, alpha: 0.96, z: 30 });
      H.ask.title = new Label(this.ui, w / 2, py + 14, '', { size: 15, color: TEXT, anchorX: 'center', z: 32 });
      H.ask.a = new Icon(this.ui, { x: w / 2 - 120, y: py + 44, w: 64, h: 64 }, null, 32);
      H.ask.b = new Icon(this.ui, { x: w / 2 + 56, y: py + 44, w: 64, h: 64 }, null, 32);
      H.ask.arrow = new Icon(this.ui, { x: w / 2 - 22, y: py + 54, w: 44, h: 44 }, FRONT_TEX.trade, 32);
      H.ask.ok = new Button(this.ui, { x: w / 2 - 150, y: py + 130, w: 130, h: 40 }, '接受', () => this.answer(true), { snd: 'gold', size: 15, z: 33 });
      H.ask.no = new Button(this.ui, { x: w / 2 + 20, y: py + 130, w: 130, h: 40 }, '拒绝', () => this.answer(false), { snd: 'quit', size: 15, z: 33 });
      H.ask.time = new Label(this.ui, px + 446, py + 10, '', { font: FONT_TITLE, size: 14, color: GOLD, anchorX: 'right', z: 32 });
      H.askAll = Object.values(H.ask);
    });
    this.setAsk(null); this.refreshSelect();
    music('music_select'); ambience('amb_select', -12); this.evSnd = 0; this.myChamp = ''; this.tickN = -1;
    this.show('select');
  }
  private syncSeats() { const D = this.draft!; [...this.blue, ...this.red].forEach((st, i) => { st.champ = D.seats[i].champ; st.locked = D.seats[i].locked; }); }
  private slot(x: number, y: number, st: Seat, side: 'blue' | 'red', me: boolean) {
    const ring = new Icon(this.ui, { x, y, w: 84, h: 84 }, side === 'blue' ? FRONT_TEX.objBlue : FRONT_TEX.objRed, 2);
    const ic = new Icon(this.ui, { x: x + 12, y: y + 12, w: 60, h: 60 }, null, 1, { round: true }); ic.setVisible(false);
    const nm = new Label(this.ui, x + 96, y + 18, st.name + (me ? '（你）' : st.bot ? '（电脑）' : ''), { size: 14, color: me ? GOLD : side === 'blue' ? TEXT : TEXT_DIM, z: 3 });
    const sub = new Label(this.ui, x + 96, y + 44, side === 'red' ? '对方玩家' : '', { size: 12, color: TEXT_DIM, z: 3 });
    return { ring, ic, nm, sub, champ: '' };
  }
  private hn(id: string) { return this.names[id]?.hero ?? id; }
  /** 把逻辑状态画到界面上（每帧调用，只在变化时改贴图） */
  private refreshSelect() {
    const D = this.draft, H = this.H.sel; if (!D || !H) return; const me = D.seats[this.meI]; const pend = D.pendingOf(this.meI);
    this.blue.forEach((_st, i) => {
      const s = D.seats[i], u = H.ally[i];
      if (u.champ !== s.champ) { u.champ = s.champ; u.ic.setUrl(champTex(s.champ, 'icon')).setVisible(true); }
      const p = D.pendingOf(i); const busy = p ? (p.from === i ? '发起交换中…' : '收到交换请求…') : '';
      u.sub.set(s.locked ? `已锁定 · ${this.hn(s.champ)}` : `${this.hn(s.champ)}${busy ? ' · ' + busy : ''}`); u.sub.setColor(s.locked ? GOLD : TEXT_DIM);
      const t = H.trade[i]; if (t) t.setEnabled(this.stage === 'select' && D.canTrade(this.meI, i));
    });
    this.red.forEach((_st, i) => { const s = D.seats[5 + i]; H.enemy[i].sub.set(s.locked ? '已锁定' : '对方玩家'); });
    // 替补席
    const b = D.bench[D.seats[this.meI].team];
    H.bench.forEach((x: any, k: number) => {
      const id = b[k] ?? ''; if (x.id !== id) { x.id = id; if (id) x.ic.setUrl(champTex(id, 'icon')); x.ic.setVisible(!!id); }
      x.btn.setEnabled(!!id && this.stage === 'select' && D.canBench(this.meI, id));
      x.ic.setGray?.(!!id && !D.canBench(this.meI, id));
    });
    // 自己
    if (this.sel.hover !== me.champ) {
      this.sel.hover = me.champ; const n = this.names[me.champ];
      H.splash.setUrl(champTex(me.champ, 'splash')); H.pickName.set(n?.hero ?? me.champ); H.pickSub.set(n?.epithet ?? '');
    }
    H.dice.setEnabled(this.stage === 'select' && D.canReroll(this.meI));
    H.diceN.set(`重随 ${me.credits} / 2`);
    H.ptsTip.set(me.credits ? `你有${me.credits}个英雄重随点可用。` : '你没有可用的英雄重随点。');
    H.lock.setEnabled(this.stage === 'select' && !me.locked && !pend); if (me.locked) H.lock.label?.set('已锁定');
    H.sum?.setEnabled(this.stage === 'select' || this.stage === 'final'); // gap B7：锁定后到最终阶段结束前都能改（同原版）
    // 电脑发给你的交换请求
    this.setAsk(pend && pend.to === this.meI ? pend : null);
  }
  private askId = 0;
  private setAsk(tr: Trade | null) {
    const H = this.H.sel; if (!H?.askAll) return; H.askAll.forEach((n: any) => n.setVisible(!!tr));
    if (!tr) { this.askId = 0; return; }
    if (this.askId !== tr.id) {
      this.askId = tr.id; const D = this.draft!; H.sum?.close(); // gap B7：新的交换请求弹出时收起召唤师技能面板（只收一次，之后照样能打开）
      H.ask.title.set(`${D.seats[tr.from].name} 想用「${this.hn(tr.give)}」交换你的「${this.hn(tr.get)}」`);
      H.ask.a.setUrl(champTex(tr.get, 'icon')); H.ask.b.setUrl(champTex(tr.give, 'icon'));
    }
    H.ask.time.set(String(Math.max(0, Math.ceil(DRAFT.tradeTimeout - (this.draft!.t - tr.t0)))));
  }
  rerollMe() {
    const D = this.draft; if (this.stage !== 'select' || !D?.canReroll(this.meI)) return;
    if (this.net && !this.net.host) { this.net.act('reroll'); this.diceT = 0.6; return; }
    if (D.reroll(this.meI)) { this.rerollPts = Math.max(0, this.rerollPts - DRAFT.creditCost); saveRerollPoints(this.rerollPts); this.diceT = 0.6; }
  }
  takeBench(k: number) { const D = this.draft; const id = this.H.sel?.bench[k]?.id; if (this.stage !== 'select' || !D || !id) return; if (this.net && !this.net.host) return this.net.act('bench', id); D.benchSwap(this.meI, id); }
  askTrade(i: number) { const D = this.draft; if (this.stage !== 'select' || !D) return; if (this.net && !this.net.host) return this.net.act('trade', i); D.requestTrade(this.meI, i); }
  answer(ok: boolean) { const D = this.draft; const p = D?.pendingOf(this.meI); if (!D || !p || p.to !== this.meI) return; if (this.net && !this.net.host) return this.net.act('answer', ok); D.respond(p.id, ok); }
  lockIn() {
    const D = this.draft; if (this.stage !== 'select' || !D || D.seats[this.meI].locked || D.pendingOf(this.meI)) return;
    if (this.net && !this.net.host) { this.net.act('lock'); return; }
    D.lock(this.meI); this.sel.locked = true;
  }
  /** 新对局开始时清掉上一局的发放缓存（gameApp 接线调用）。 */
  resetSettle() { this.settled = null; }

  /**
   * 结算屏出现时发放一次（已发放则原样返回，避免点「继续」时再发一次）。
   * grantOpts.time 只给录屏缩短对局用：发放按至少该秒数计算，不满 7 分钟不发的规则仍在；不改模拟。
   */
  settleMatch(result: MatchResult, opts?: { rng?: () => number }): GrantSummary | null {
    if (this.settled) return this.settled;
    if (!hasActiveWallet()) return null;
    const time = this.grantOpts.time != null ? Math.max(result.time, this.grantOpts.time) : result.time;
    const g = grant({ ...result, time }, { ...this.grantOpts, ...opts });
    this.settled = g;
    this.grantOpts = {};
    const reward = toastRewardFromGrant(g);
    if ((reward.be ?? 0) > 0 || (reward.oe ?? 0) > 0 || (reward.shards?.length ?? 0) > 0) {
      this.pendingToast = { ...reward, t: 0 };
    }
    return g;
  }

  /** 本局结束（回大厅时调用）：按原版公式给玩家加重随积分，满 2 个重随点后不再累积；有存档时按方案 A 发放（结算屏已发过则不再发）。 */
  gameFinished(result?: MatchResult, opts?: { rng?: () => number }) {
    const cap = DRAFT.maxCredits * DRAFT.creditCost; if (this.rerollPts < cap) { this.rerollPts = Math.min(cap, this.rerollPts + pointsPerGame(this.playableIds().length)); saveRerollPoints(this.rerollPts); }
    if (result) this.settleMatch(result, opts);
    this.settled = null;
  }
  private logLine(e: DEvent) {
    const D = this.draft!; const n = (i: number) => (i === this.meI ? '你' : D.seats[i].name);
    switch (e.kind) {
      case 'reroll': return `${n(e.seat)} 重随：${this.hn(e.champ2!)} → ${this.hn(e.champ!)}（${this.hn(e.champ2!)} 进入「可用」）`;
      case 'bench': return `${n(e.seat)} 从「可用」换成了 ${this.hn(e.champ!)}`;
      case 'trade_req': return `${n(e.seat)} 向 ${n(e.other!)} 发起交换：${this.hn(e.champ!)} ⇄ ${this.hn(e.champ2!)}`;
      case 'trade_ok': return `${n(e.seat)} 和 ${n(e.other!)} 交换了英雄`;
      case 'trade_no': return `${n(e.seat)} 拒绝了 ${n(e.other!)} 的交换请求`;
      case 'trade_exp': return `${n(e.seat)} 向 ${n(e.other!)} 的交换请求已超时`;
      default: return '';
    }
  }
  private updateSelect(dt: number) {
    const H = this.H.sel; const D = this.draft; if (!H || !D) return; const S = this.sel; S.t += dt;
    if (this.diceT > 0) { this.diceT = Math.max(0, this.diceT - dt); const k = this.diceT / 0.6; H.dice.skinIcon.mesh.rotation.z = Math.sin(k * Math.PI * 4) * 0.35 * k; }
    const guest = !!this.net && !this.net.host;
    if (this.net?.host) { this.snapT += dt; if (this.snapT >= 0.25) { this.snapT = 0; this.net.snap(this.draftSnap()); } }
    if (this.stage === 'select') {
      if (!guest) D.update(dt); // 联机队友：选英雄状态和时间以房主快照为准（两次快照之间时间照常走）
      const left = Math.max(0, SELECT.time - S.t); H.timer.set(String(Math.ceil(left)));
      if (left <= 0 && !guest) D.lockAll(); // 倒计时到：全部自动锁定（未回应的交换作废）
      // 事件记录：只看我方
      for (; this.evShown < D.events.length; this.evShown++) {
        const e = D.events[this.evShown]; if (D.seats[e.seat].team !== 0) continue; const s = this.logLine(e); if (!s) continue;
        for (let k = 0; k < H.log.length - 1; k++) { H.log[k].set(H.log[k + 1].text.text); H.log[k].setColor(TEXT_DIM); }
        H.log[H.log.length - 1].set(s); H.log[H.log.length - 1].setColor(TEXT);
      }
      this.syncSeats(); this.refreshSelect(); this.selectSounds(left);
      if (!guest && D.seats.every(s => s.locked)) { this.stage = 'final'; if (this.net) this.net.snap(this.draftSnap()); S.finalT = 0; H.title.set('最终阶段'); H.phase.set('所有玩家已锁定 · 即将进入游戏'); this.refreshSelect(); }
    } else if (this.stage === 'final') {
      S.finalT += dt; H.timer.set(String(Math.max(0, Math.ceil(SELECT.final - S.finalT))));
      if (guest) { this.syncSeats(); this.refreshSelect(); return; } // 联机队友：等房主的开局消息
      if (S.finalT >= SELECT.final) { if (this.net) { this.stage = 'loading'; const blue = this.blue.map((_s, i) => D.seats[i].champ), red = this.red.map((_s, i) => D.seats[5 + i].champ); this.net.done(blue, red, this.netLoadout(blue, red), this.netRunePages()); } else this.showLoading(); }
    }
  }

  /** 选英雄音效：替补席变化、交换请求 / 结果、自己英雄变了放选择台词、最后 10 秒倒计时滴答 */
  private evSnd = 0; private myChamp = ''; private tickN = -1;
  private selectSounds(left: number) {
    const D = this.draft!;
    for (; this.evSnd < D.events.length; this.evSnd++) {
      const e = D.events[this.evSnd]; const mine = e.seat === this.meI || e.other === this.meI;
      if ((e.kind === 'reroll' || e.kind === 'bench') && D.seats[e.seat].team === 0) uiSnd('bench_update', { db: -4 });
      else if (e.kind === 'trade_req' && e.other === this.meI) uiSnd('trade_rcvd');
      else if (e.kind === 'trade_ok' && mine) uiSnd('trade_ok');
      else if ((e.kind === 'trade_no' || e.kind === 'trade_exp') && mine) uiSnd('trade_no');
    }
    const c = D.seats[this.meI].champ; if (c && c !== this.myChamp) { this.myChamp = c; chooseVo(c); this.H.sel?.rune?.sync(); }
    const n = Math.ceil(left); if (n !== this.tickN) { if (this.tickN > 0 && n <= 10 && n > 0) uiSnd(n <= 3 ? 'tick' : 'tick_small', { db: -4 }); this.tickN = n; }
  }

  // ================= 峡谷：自选英雄（M5.2） =================
  /** 原版匹配模式选人的简化：分路已在匹配时分好；双方同时选、看不到对方英雄；倒计时内悬停 → 锁定；不做禁用 / 召唤师技能 / 符文 */
  private rs = { t: 0, finalT: 0, filter: 'all' as Role | 'all', hover: '', shown: '', page: 0 };
  async showRiftSelect() {
    this.stage = 'select'; await this.c.ready;
    await Promise.all(this.allIds().map(async id => { try { const d = await loadChampion(id); this.names[id] = { hero: d.title, epithet: d.name }; } catch { this.names[id] = { hero: id, epithet: '' }; } }));
    // 按分路排座位（上 / 野 / 中 / 下 / 辅），和对局阵容下标一致
    const byRole = (a: Seat[]) => ROLES.map(r => a.find(st => st.role === r)!);
    this.blue = byRole(this.blue); this.red = byRole(this.red);
    [...this.blue, ...this.red].forEach(st => { st.champ = null; st.hover = ''; st.locked = false; });
    // 电脑：先悬停（2~9 秒）再锁定（悬停后 3~14 秒），按自己的分路挑英雄；锁定时如果被抢了就换
    for (const st of [...this.blue, ...this.red]) if (st.bot) { st.hoverAt = 2 + Math.random() * 7; st.lockAt = st.hoverAt + 3 + Math.random() * 11; }
    if (this.m) for (const st of this.blue) if (st.bot) st.hoverAt *= 0.12; // release_full P1-4：峡谷手机（手游）队友一进选人页就有预选英雄（圆框里显示预选头像，不再是空圈）；锁定时间不变，不额外消耗随机数
    this.rs = { t: 0, finalT: 0, filter: 'all', hover: '', shown: '', page: 0 };
    const s = this.scr.select; s.clear(); this.lay('select'); const { w, h } = this; const H = this.H.sel = {} as any; const me = this.blue.find(st => !st.bot)!; this.sumInit(me.role);
    if (this.m) s.build(() => this.wrSel()); else s.build(() => { // T-32：手机布局照参考图（旧 mRiftSelect 保留未删） // 峡谷手机版 B3：触屏横屏用手机布局（桌面 m 恒 false，走原来这段）
      this.bg(RIFT_TEX.darkBg, 1, -10, FrontFlow.GAMEFLOW_CROP);
      H.splash = new Icon(this.ui, { x: 0, y: 0, w, h }, null, -9, { fit: 'cover', opacity: 0.35 });
      new Icon(this.ui, { x: 0, y: 0, w: 350 * h / 720, h }, FRONT_TEX.backBlue, -8, { opacity: 0.9 });
      const rb = new Icon(this.ui, { x: w - 350 * h / 720, y: 0, w: 350 * h / 720, h }, FRONT_TEX.backRed, -8, { opacity: 0.9 }); rb.mesh.scale.x *= -1;
      new Icon(this.ui, { x: 0, y: 0, w, h: 100 }, FRONT_TEX.topDark, -7);
      new Panel(this.ui, { x: w / 2 - 230, y: 8, w: 460, h: 98 }, { radius: 8, top: 0x000000, bottom: 0x000000, border: 0, borderW: 0, alpha: 0.5, z: -6 });
      H.title = new Label(this.ui, w / 2, 14, '选择你的英雄！', { font: FONT_TITLE, size: 22, color: TEXT, anchorX: 'center', z: 3 });
      H.timer = new Label(this.ui, w / 2, 42, String(SELECT.time), { font: FONT_TITLE, size: 32, color: GOLD, anchorX: 'center', z: 3 });
      H.phase = new Label(this.ui, w / 2, 84, `召唤师峡谷 · 匹配模式 · 你的位置：${ROLE_LABEL[me.role!]}`, { size: 13, color: TEXT_DIM, anchorX: 'center', z: 3 });
      // 左：我方 5 人（分路图标 + 英雄头像 + 名字 / 状态）；右：对方 5 人（只显示分路和是否锁定）
      H.ally = this.blue.map((st, i) => this.riftSlot(24, 110 + i * 112, st, 'blue'));
      H.enemy = this.red.map((st, i) => this.riftSlot(w - 24 - 250, 110 + i * 112, st, 'red'));
      // 中：分路筛选 + 英雄网格（原版方头像，被队友选走的变灰）
      const cs = 64, cg = 10, cols = 7, gx = w / 2 - (cols * (cs + cg) - cg) / 2, gy = 128;
      new Panel(this.ui, { x: gx - 16, y: gy - 14, w: cols * (cs + cg) - cg + 32, h: 4 * (cs + 24) + 64 }, { radius: 4, top: 0x010a13, bottom: 0x010a13, border: GOLD_DIM, borderW: 1, alpha: 0.78, z: -5 });
      H.filters = (['all', ...ROLES] as const).map((r, k) => {
        const x = gx + k * 44, y = gy - 6;
        const b = new Button(this.ui, { x, y, w: 34, h: 34 }, r === 'all' ? '全部' : '', () => this.riftFilter(r), r === 'all' ? { snd: 'grid', size: 11, z: 10 } : { snd: 'grid', z: 10, skin: { normal: RIFT_TEX.pos(r), hover: RIFT_TEX.pos(r, '-hover'), pressed: RIFT_TEX.pos(r, '-blue') } });
        if (r !== 'all') b.panel.mesh.visible = false; return { b, r };
      });
      H.filterName = new Label(this.ui, gx + 6 * 44 + 8, gy + 2, '全部英雄', { size: 13, color: GOLD, z: 3 });
      H.grid = Array.from({ length: 4 * cols }, (_v, k) => {
        const x = gx + (k % cols) * (cs + cg), y = gy + 44 + Math.floor(k / cols) * (cs + 24);
        const fr = new Panel(this.ui, { x: x - 2, y: y - 2, w: cs + 4, h: cs + 4 }, { radius: 1, top: 0x010a13, bottom: 0x010a13, border: 0x3c3c41, borderW: 1.5, alpha: 1, z: 0 });
        const ic = new Icon(this.ui, { x, y, w: cs, h: cs }, null, 1);
        const btn = new Button(this.ui, { x, y, w: cs, h: cs }, '', () => this.riftHover(H.grid[k].id), { snd: 'grid', z: 10 }); btn.panel.mesh.visible = false;
        const nm = new Label(this.ui, x + cs / 2, y + cs + 4, '', { size: 11, color: TEXT_DIM, anchorX: 'center', z: 3 });
        return { fr, ic, btn, nm, id: '' };
      });
      // 下：自己悬停的英雄 + 锁定按钮（原版 lock-in 按钮皮肤）
      new Panel(this.ui, { x: w / 2 - 330, y: h - 150, w: 660, h: 150 }, { radius: 10, top: 0x010a13, bottom: 0x010a13, border: 0, borderW: 0, alpha: 0.55, z: -5 });
      H.pickName = new Label(this.ui, w / 2 - 100, h - 140, '', { font: FONT_TITLE, size: 26, color: TEXT, anchorX: 'center', z: 3 });
      H.pickSub = new Label(this.ui, w / 2 - 100, h - 104, '', { size: 13, color: GOLD, anchorX: 'center', z: 3 });
      H.pickPos = new Label(this.ui, w / 2 - 100, h - 80, '', { size: 12, color: TEXT_DIM, anchorX: 'center', z: 3 });
      H.lock = new Button(this.ui, { x: w / 2 + 40, y: h - 112, w: 260, h: 72 }, '锁定', () => this.riftLock(), { snd: 'lock', size: 22, font: FONT_TITLE, skin: { normal: FRONT_TEX.lock, hover: FRONT_TEX.lockHover, pressed: FRONT_TEX.lockClick, disabled: FRONT_TEX.lockOff }, z: 10 });
      this.mkSumPicker(w / 2 - 318, h - 112, 48, 8, { x: w / 2 - 330, y: h - 286, s: 44, cols: 5 }, true); // gap B7：召唤师技能（峡谷可选惩戒 / 传送，无标记）
    });
    this.riftFilter('all'); this.refreshRift();
    music('music_select'); ambience('amb_select', -12); this.tickN = -1; this.myChamp = '';
    this.show('select');
  }
  /** gap/wr_ui batch1b：峡谷手机端选英雄 + 备战（Wild Rift select-your-champion / choose-your-loadout；旧 mRiftSelectRef 保留未删） */
  private wrDeps() { return { champTex, sumChoices: () => sumChoices(true, this.sumRules()), defaultLoadout: (r: string) => defaultLoadoutFor(true, r as any, undefined) as unknown as string[], loadChampion, plainText, posIcon: (r: string, v: any = '') => RIFT_TEX.pos(r as any, v) }; }
  private wrSel() { wrSelect(this, this.wrDeps()); void mRiftSelectRef; }
  /** gap/wr_ui batch1b：峡谷手机端进局加载页（loading-transition 末帧）；大乱斗仍走 mLoading */
  private wrLoad(meI: number) { const d = this.wrDeps(); wrLoading(this, meI, { champLoadTex, selectedSkin: (id: string) => selectedSkin(id), skinRed: SKIN_RED, sumChoices: d.sumChoices, defaultLoadout: d.defaultLoadout, posIcon: d.posIcon, names: this.names }); }
  private riftSlot(x: number, y: number, st: Seat, side: 'blue' | 'red') {
    const me = !st.bot;
    const ring = new Icon(this.ui, { x, y, w: 84, h: 84 }, side === 'blue' ? FRONT_TEX.objBlue : FRONT_TEX.objRed, 2);
    const ic = new Icon(this.ui, { x: x + 12, y: y + 12, w: 60, h: 60 }, null, 1, { round: true }); ic.setVisible(false);
    const pos = new Icon(this.ui, side === 'blue' ? { x: x + 92, y: y + 14, w: 24, h: 24 } : { x: x + 92, y: y + 14, w: 24, h: 24 }, RIFT_TEX.pos(st.role!, side === 'blue' ? '-blue' : '-red'), 3);
    const nm = new Label(this.ui, x + 122, y + 18, st.name + (me ? '（你）' : st.bot ? '（电脑）' : ''), { size: 14, color: me ? GOLD : side === 'blue' ? TEXT : TEXT_DIM, z: 3 });
    const sub = new Label(this.ui, x + 96, y + 46, '', { size: 12, color: TEXT_DIM, z: 3 });
    const ptr = me ? new Icon(this.ui, { x: x - 18, y: y + 24, w: 18, h: 36 }, RIFT_TEX.pointer, 3) : null;
    return { ring, ic, pos, nm, sub, ptr, champ: '' };
  }
  private riftTaken(exceptMe = true) { return new Set(this.blue.filter(st => !(exceptMe && !st.bot)).map(st => st.locked ? st.champ : st.hover).filter((x): x is string => !!x)); }
  riftFilter(r: Role | 'all') {
    const H = this.H.sel; if (!H?.grid) return; if (this.rs.filter !== r) this.rs.page = 0; this.rs.filter = r;
    // 玩家格子：已拥有 ∪ 本周周免，再 ∩ playableIds（没有资源的英雄不进格子）。电脑池 / 补位 / 分路逻辑不在这里改。
    const allow = new Set(availableIds(this.playableIds()));
    const ids = this.playableIds().filter(id => allow.has(id) && (r === 'all' || positionsOf(id).includes(r))).sort((a, b) => this.hn(a).localeCompare(this.hn(b), 'zh'));
    const pages = Math.max(1, Math.ceil(ids.length / H.grid.length)); this.rs.page = Math.min(this.rs.page, pages - 1); const off = this.rs.page * H.grid.length; // 峡谷手机版 B3：手机格子少时分页（桌面 28 格放得下，page 恒 0）
    H.pageUp?.setEnabled(this.rs.page > 0); H.pageDn?.setEnabled(this.rs.page < pages - 1);
    H.grid.forEach((g: any, k: number) => { const id = ids[k + off] ?? ''; g.id = id; [g.fr, g.ic, g.btn, g.nm].forEach((n: any) => n.setVisible(!!id)); if (id) { g.ic.setUrl(champTex(id, 'icon')); g.nm.set(this.hn(id)); } });
    H.filters.forEach((f: any) => f.b.setActive(f.r === r)); H.filterName.set(r === 'all' ? '全部英雄' : `${ROLE_LABEL[r]}英雄`);
    this.refreshRift();
  }
  /** 峡谷手机版 B3：英雄格翻页（手机布局的 ▲▼） */
  riftPage(d: number) { this.rs.page = Math.max(0, this.rs.page + d); this.riftFilter(this.rs.filter); }
  riftHover(id: string) {
    const me = this.blue.find(st => !st.bot)!; if (this.stage !== 'select' || !id || me.locked || this.riftTaken().has(id)) return;
    if (me.hover !== id) { me.hover = id; chooseVo(id); }
    this.refreshRift();
  }
  riftLock() { const me = this.blue.find(st => !st.bot)!; if (this.stage !== 'select' || me.locked || !me.hover || this.riftTaken().has(me.hover)) return; me.champ = me.hover; me.locked = true; this.refreshRift(); }
  private refreshRift() {
    const H = this.H.sel; if (!H?.ally) return; const me = this.blue.find(st => !st.bot)!; const taken = this.riftTaken();
    this.blue.forEach((st, i) => {
      const u = H.ally[i]; const c = st.locked ? st.champ : st.hover;
      if (u.champ !== (c ?? '')) { u.champ = c ?? ''; if (c) u.ic.setUrl(champTex(c, 'icon')); u.ic.setVisible(!!c); }
      u.ic.setOpacity(st.locked ? 1 : this.m ? 0.9 : 0.55); // release_full P1-4：手机（手游）预选头像接近原版亮度
      u.sub.set(st.locked ? `已锁定 · ${this.hn(st.champ!)}` : c ? `正在选择 · ${this.hn(c)}` : `${ROLE_LABEL[st.role!]} · 正在选择…`); u.sub.setColor(st.locked ? GOLD : TEXT_DIM);
    });
    this.red.forEach((st, i) => { H.enemy[i].sub.set(st.locked ? `${ROLE_LABEL[st.role!]} · 已锁定` : `${ROLE_LABEL[st.role!]} · 正在选择…`); H.enemy[i].sub.setColor(st.locked ? GOLD : TEXT_DIM); });
    H.grid?.forEach((g: any) => { if (!g.id) return; const off = taken.has(g.id) || me.locked && g.id !== me.champ; g.ic.setGray(off); g.btn.setEnabled(this.stage === 'select' && !me.locked && !taken.has(g.id)); g.fr.setColors(0x010a13, 0x010a13, g.id === (me.locked ? me.champ : me.hover) ? GOLD : 0x3c3c41); });
    const cur = me.locked ? me.champ! : me.hover ?? '';
    if (this.rs.shown !== cur) { this.rs.shown = cur; H.onPick?.(cur); H.rune?.sync(); if (cur) { H.splash.setUrl(champTex(cur, 'splash')); H.pickName.set(this.hn(cur)); H.pickSub.set(this.names[cur]?.epithet ?? ''); H.pickPos.set('常用位置：' + positionsOf(cur).map(r => ROLE_LABEL[r]).join(' / ')); } else { H.pickName.set('选择一名英雄'); H.pickSub.set(''); H.pickPos.set(''); } }
    H.lock.setEnabled(this.stage === 'select' && !me.locked && !!me.hover && !taken.has(me.hover)); H.lock.label?.set(me.locked ? '已锁定' : '锁定');
    H.sum?.setEnabled(this.stage === 'select' || this.stage === 'final'); // gap B7
  }
  private updateRiftSelect(dt: number) {
    const H = this.H.sel; if (!H?.ally) return; const S = this.rs; S.t += dt;
    if (this.m && this.classic) H.tick?.(); // T-32：选人页召唤师图标同步 / 最终阶段显示準備開戰页
    if (this.stage === 'select') {
      const left = Math.max(0, SELECT.time - S.t); H.timer.set(String(Math.ceil(left)));
      const pool = this.c.pool().filter(d => this.playableIds().includes(d.id));
      // 电脑：到时间悬停 / 锁定（同一方不重复；双方各自不重复）
      for (const team of [this.blue, this.red]) for (const st of team) {
        if (!st.bot || st.locked) continue;
        const busy = new Set(team.filter(o => o !== st).map(o => o.locked ? o.champ : o.hover).filter((x): x is string => !!x));
        if (team === this.red) this.blue.forEach(o => o.locked && o.champ && busy.add(o.champ)); else this.red.forEach(o => o.locked && o.champ && busy.add(o.champ));
        if (S.t >= st.hoverAt && (!st.hover || busy.has(st.hover))) st.hover = botPick(pool, st.role!, new Set(busy)).id;
        if (S.t >= st.lockAt || left <= 0) { if (!st.hover || busy.has(st.hover)) st.hover = botPick(pool, st.role!, new Set(busy)).id; st.champ = st.hover; st.locked = true; }
      }
      const me = this.blue.find(st => !st.bot)!;
      if (left <= 0 && !me.locked) {
        // 倒计时到还没锁：原版会解散房间；这里按悬停的英雄锁定，没悬停就按自己的位置随机一个（README 记录）
        const busy = this.riftTaken(); this.red.forEach(o => o.champ && busy.add(o.champ));
        if (!me.hover || busy.has(me.hover)) me.hover = botPick(pool, me.role!, new Set(busy)).id;
        me.champ = me.hover; me.locked = true;
      }
      // 我方被别人锁走了自己悬停的英雄 → 清掉悬停
      if (!me.locked && me.hover && this.blue.some(o => o !== me && o.locked && o.champ === me.hover)) me.hover = '';
      this.refreshRift();
      const n = Math.ceil(left); if (n !== this.tickN) { if (this.tickN > 0 && n <= 10 && n > 0) uiSnd(n <= 3 ? 'tick' : 'tick_small', { db: -4 }); this.tickN = n; }
      if ([...this.blue, ...this.red].every(st => st.locked)) { this.stage = 'final'; S.finalT = 0; H.title.set('最终阶段'); H.phase.set('所有玩家已锁定 · 即将进入游戏'); this.refreshRift(); }
    } else if (this.stage === 'final') {
      S.finalT += dt; H.timer.set(String(Math.max(0, Math.ceil(SELECT.final - S.finalT))));
      if (S.finalT >= SELECT.final) this.showLoading();
    }
  }
  /** 录屏脚本：峡谷选人页控件坐标（filter 下标 / 英雄 id / lock） */
  riftPos(what: 'filter' | 'champ' | 'lock', key: number | string = 0) {
    const H = this.H.sel; if (!H?.grid) return null;
    const b: Button | undefined = what === 'lock' ? H.lock : what === 'filter' ? H.filters[key as number]?.b : H.grid.find((g: any) => g.id === key)?.btn;
    return b && b.obj.visible ? { x: b.rect.x + b.rect.w / 2, y: b.rect.y + b.rect.h / 2, enabled: b.enabled } : null;
  }

  // ================= 加载 =================
  showLoading(opts?: { start?: boolean }) {
    stopFront(2);
    this.stage = 'loading'; const s = this.scr.loading; s.clear(); this.lay('loading'); const { w, h } = this; const H = this.H.load = {} as any;
    const all = [...this.blue, ...this.red]; const meI = this.net || this.meI ? this.meI : this.blue.findIndex(st => !st.bot);
    if (__DEBUG_HOOKS__ && !this.net) { const r = applyDebugBots(this.blue, this.red, meI, new URLSearchParams(location.search).get('bots'), this.playableIds()); if (r.applied.length || r.unknown.length) console.info('[debugBots]', JSON.stringify(r)); } // r3 leakfix：?bots=固定电脑英雄（只调试包）
    this.load = { p: all.map(() => 0), rate: all.map(() => 0.12 + Math.random() * 0.25), player: 0, started: false, done: false, t: 0, resolve: null };
    if (this.m) s.build(() => this.classic ? this.wrLoad(meI) : mLoading(this, meI)); else s.build(() => {
      new Panel(this.ui, { x: 0, y: 0, w, h }, { radius: 0, top: 0x010a13, bottom: 0x010a13, border: 0, borderW: 0, alpha: 1, z: -11 });
      this.bg(FRONT_TEX.loadBg);
      // 10.16 加载底图 + 虚线框：两排各 5 张原版加载立绘。蓝方默认 load_blue；红方用 load_red（红方皮肤）。玩家若选用了与红方相同编号的皮肤，自己的那张也改用 load_red（本地仅有这一套原图）。
      const cw = 150, ch = 272, gap = 18; const x0 = w / 2 - (5 * cw + 4 * gap) / 2;
      H.cards = all.map((st, i) => {
        const row = i < 5 ? 0 : 1, x = x0 + (i % 5) * (cw + gap), y = row === 0 ? 34 : h - ch - 50;
        const id = st.champ!;
        new Panel(this.ui, { x: x - 3, y: y - 3, w: cw + 6, h: ch + 6 }, { radius: 2, top: 0x010a13, bottom: 0x010a13, border: row === 0 ? 0x0a96aa : 0xa03030, borderW: 1.5, alpha: 1, z: 0 });
        const me = !st.bot && i === meI;
        const skin = me ? (selectedSkin(id) ?? 0) : (row === 0 ? 0 : (SKIN_RED[id] ?? 0));
        const loadUrl = champLoadTex(id, skin);
        new Icon(this.ui, { x, y, w: cw, h: ch }, loadUrl, 1, { fit: 'cover' });
        new Panel(this.ui, { x, y: y + ch - 62, w: cw, h: 62 }, { radius: 0, top: 0x010a13, bottom: 0x010a13, border: 0, borderW: 0, alpha: 0.78, z: 2 });
        new Label(this.ui, x + cw / 2, y + ch - 58, this.names[id]?.hero ?? id, { size: 15, color: GOLD, anchorX: 'center', z: 3 });
        new Label(this.ui, x + cw / 2, y + ch - 34, st.name + (i === meI ? '（你）' : '') + (st.role ? ` · ${ROLE_LABEL[st.role]}` : ''), { size: 11, color: i === meI ? TEXT : TEXT_DIM, anchorX: 'center', z: 3 });
        new Panel(this.ui, { x: x + 10, y: y + ch - 12, w: cw - 20, h: 5 }, { radius: 1, top: 0x1e2328, bottom: 0x1e2328, border: 0, borderW: 0, alpha: 1, z: 3 });
        const bar = new Panel(this.ui, { x: x + 10, y: y + ch - 12, w: 1, h: 5 }, { radius: 1, top: row === 0 ? BLUE : RED, bottom: row === 0 ? BLUE : RED, border: 0, borderW: 0, alpha: 1, z: 4 });
        const pct = new Label(this.ui, x + cw - 6, y + 6, '0%', { font: FONT_TITLE, size: 13, color: TEXT, anchorX: 'right', z: 4 });
        return { bar, pct, x: x + 10, y: y + ch - 12, w: cw - 20, url: loadUrl, champ: id, skin };
      });
      const cy = h / 2 - 8; const r = 46;
      H.dash = new Icon(this.ui, { x: w / 2 - r, y: cy - r, w: 2 * r, h: 2 * r }, FRONT_TEX.dashes, 2);
      if (!SITE) new Icon(this.ui, { x: w / 2 - 22, y: cy - 24, w: 44, h: 47 }, FRONT_TEX.lolIcon, 3);
      new Label(this.ui, w / 2 - 80, cy - 14, this.classic ? '匹配模式' : '极地大乱斗', { font: FONT_TITLE, size: 20, color: TEXT, anchorX: 'right', z: 3 });
      new Label(this.ui, w / 2 + 80, cy - 14, this.classic ? '召唤师峡谷' : '嚎哭深渊', { font: FONT_TITLE, size: 20, color: TEXT, z: 3 });
      H.status = new Label(this.ui, w - 20, h - 26, '正在加载…', { size: 12, color: TEXT_DIM, anchorX: 'right', z: 3 });
    });
    this.show('loading');
    // 真实加载：英雄 / 小兵 / 建筑模型；进度写到自己的卡片上。opts.start === false 只画加载页（录屏预览），不进对局。
    if (opts?.start === false) return;
    const blue = this.blue.map(s => s.champ!), red = this.red.map(s => s.champ!);
    this.load.started = true;
    void this.c.startMatch(blue, red, blue[Math.max(0, meI)], p => (this.load.player = p));
  }
  private updateLoading(dt: number) {
    const H = this.H.load; if (!H) return; const L = this.load;
    H.dash.mesh.rotation.z -= dt * 0.6; L.t += dt;
    // 电脑玩家的进度是模拟的：自己没加载完前最多到 98%；自己加载完后其余人快速补满
    const fin = !!L.resolve; const meIdx = this.net || this.meI ? this.meI : Math.max(0, this.blue.findIndex(st => !st.bot));
    L.p.forEach((_p, i) => { L.p[i] = i === meIdx ? L.player : Math.min(fin ? 1 : 0.98, L.p[i] + (fin ? 1.2 : L.rate[i] * (0.6 + Math.random())) * dt); });
    if (fin && !L.done && L.t >= SELECT.loadMin && L.p.every(p => p >= 1)) { L.done = true; const r = L.resolve!; L.resolve = null; r(); }
    H.cards.forEach((c: any, i: number) => { const p = L.p[i]; c.bar.layout({ x: c.x, y: c.y, w: Math.max(1, c.w * p), h: 5 }); c.pct.set(`${Math.floor(p * 100)}%`); });
    H.status.set(fin ? '加载完成，等待其他玩家…' : `正在加载模型与贴图… ${Math.floor(L.player * 100)}%`);
  }
  /** 加载结束（gameApp 切到对局 HUD 时调用） */
  finishLoading() { this.stage = 'off'; }
  /** 自己的资源已加载完：等其余卡片补满、且加载页至少停留 SELECT.loadMin 秒后再进对局 */
  loadingDone(): Promise<void> { if (this.stage !== 'loading') return Promise.resolve(); this.load.player = 1; return new Promise(r => { this.load.resolve = r; }); }

  /** T-24：商城 / 藏品是从峡谷大厅主页进的 → 返回大厅主页；其余照旧回大厅 */
  private fromHome = false;
  private backFromShop() { if (this.fromHome) { this.fromHome = false; this.showHome(); } else this.showLobby(); }
  openStore() {
    if (this.stage !== 'lobby' && this.stage !== 'home' && this.stage !== 'collection' && this.stage !== 'store' && this.stage !== 'featured') return;
    if (this.stage === 'home' || this.stage === 'featured') this.fromHome = true; else if (this.stage === 'lobby') this.fromHome = false; // T-24：从大厅主页底部导航进来的，返回回大厅主页
    if (this.stage !== 'store') this.H.lobby?.q?.vid?.dispose();
    this.stage = 'store';
    const s = this.scr.store; s.clear();
    const mobile = this.lay('store');
    this.storeApi = buildStore(this.ui, s, { w: this.w, h: this.h, playable: this.playableIds(), onBack: () => this.backFromShop(), mobile });
    this.show('store');
  }
  openCollection() {
    if (this.stage !== 'lobby' && this.stage !== 'home' && this.stage !== 'store' && this.stage !== 'collection' && this.stage !== 'featured') return;
    if (this.stage === 'home' || this.stage === 'featured') this.fromHome = true; else if (this.stage === 'lobby') this.fromHome = false;
    if (this.stage !== 'collection') this.H.lobby?.q?.vid?.dispose();
    this.stage = 'collection';
    const mobile = this.lay('collection');
    this.colApi = buildCollection(this.ui, this.scr.collection, { w: this.w, h: this.h, playable: this.playableIds(), onBack: () => this.backFromShop(), mobile });
    this.show('collection');
  }
  /** 录屏脚本：在 ?capture= 下强制建一个测试存档并刷新大厅。正式游玩不会走 force。 */
  debugEnsureWallet(opts?: { be?: number; oe?: number; owned?: string[]; level?: number; xp?: number; firstWinAt?: number | null; skinShards?: { champ: string; skin: number }[]; selected?: Record<string, number>; skins?: Record<string, number[]> }) {
    const data = ensure({ force: true, playable: this.playableIds() });
    if (data && opts) {
      if (typeof opts.be === 'number') data.be = opts.be;
      if (typeof opts.oe === 'number') data.oe = opts.oe;
      if (opts.owned) { data.owned = [...opts.owned]; if (!data.starter.length) data.starter = opts.owned.slice(0, 5); }
      if (typeof opts.level === 'number') data.level = opts.level;
      if (typeof opts.xp === 'number') data.xp = opts.xp;
      if ('firstWinAt' in opts) data.firstWinAt = opts.firstWinAt ?? null;
      if (opts.skinShards) data.skinShards = opts.skinShards.map(s => ({ kind: 'skin' as const, champ: s.champ, skin: s.skin }));
      if (opts.skins) data.skins = { ...data.skins, ...opts.skins };
      if (opts.selected) data.selected = { ...data.selected, ...opts.selected };
      save(data);
    }
    this.showLobby();
    return peek();
  }
  debugOpenUnlock(id: string) { if (this.stage !== 'store') this.openStore(); this.storeApi?.openConfirm(id); }
  debugApplyUnlock(id: string) { const r = unlock(id); this.storeApi?.dismissConfirm(); return r; }
  debugSelectSkin(champ: string, skin: number) { return selectSkin(champ, skin); }
  /** 录屏：摆好 5v5 阵容后只画加载页，不开始对局。玩家是蓝方第 1 人，载入图跟 selectedSkin。 */
  async debugPreviewLoading(blue: string[], red: string[]) {
    if (blue.length !== 5 || red.length !== 5) throw new Error('debugPreviewLoading 需要 5v5');
    const ids = [...new Set([...blue, ...red])];
    await Promise.all(ids.map(async id => {
      if (this.names[id]) return;
      try { const d = await loadChampion(id); this.names[id] = { hero: d.title, epithet: d.name }; }
      catch { this.names[id] = { hero: id, epithet: '' }; }
    }));
    this.blue = blue.map((id, i) => { const st = this.seat(i === 0 ? (this.name || '你') : `电脑${i}`, i !== 0); st.champ = id; st.locked = true; return st; });
    this.red = red.map((id, i) => { const st = this.seat(`电脑${i + 5}`, true); st.champ = id; st.locked = true; return st; });
    this.showLoading({ start: false });
    return (this.H.load?.cards ?? []).map((c: any) => ({ url: c.url, champ: c.champ, skin: c.skin }));
  }
  debugUpgradeShard(champ: string, skin: number) { const r = upgradeShard(champ, skin); this.colApi?.dismissConfirm(); return r; }
  debugDisenchantShard(champ: string, skin: number) { const r = disenchantShard(champ, skin); this.colApi?.dismissConfirm(); return r; }
  debugOpenCollection(champ?: string) {
    this.openCollection();
    if (champ) this.colApi?.setChamp(champ);
  }
  debugCollectionConfirm(kind: 'upgrade' | 'disenchant', champ: string, skin: number) {
    if (this.stage !== 'collection') this.debugOpenCollection(champ);
    this.colApi?.openConfirm(kind, champ, skin);
  }

  /** 录屏：强制碎片掷骰 / 指定发放用的对局时长（不改模拟）。 */
  debugSetGrantOpts(opts: { time?: number; drop?: boolean; index?: number; oeRoll?: number } | null) {
    if (!opts) { this.grantOpts = {}; return; }
    const next: { time?: number; rng?: () => number } = {};
    if (opts.time != null) next.time = opts.time;
    if (opts.drop != null || opts.index != null || opts.oeRoll != null) next.rng = this.grantRollRng(opts);
    this.grantOpts = next;
  }

  private grantRollRng(roll: { drop?: boolean; index?: number; oeRoll?: number }): () => number {
    let n = 0;
    const drop = roll.drop !== false;
    const index = roll.index ?? 0;
    const oeRoll = roll.oeRoll;
    return () => {
      n++;
      if (n === 1) return drop ? 0 : 0.99;
      if (drop && n === 2) {
        const pool = droppableSkins();
        if (!pool.length) return 0;
        const i = Math.max(0, Math.min(pool.length - 1, index));
        return (i + 0.5) / pool.length;
      }
      return oeRoll ?? 0.5;
    };
  }

  debugGrant(result: MatchResult, roll?: { drop?: boolean; index?: number; oeRoll?: number }) {
    this.settled = null;
    const rng = roll ? this.grantRollRng(roll) : undefined;
    this.gameFinished(result, rng ? { rng } : {});
    this.showLobby();
    return { wallet: peek(), last: lastGrant() };
  }
  debugDroppable() { return droppableSkins(); }

  private paintToast() {
    if (!this.pendingToast || this.stage !== 'lobby') return;
    mountEssenceToast(this.ui, this.scr.lobby, this.w, this.pendingToast);
  }
  update(dt: number) {
    if (this.pendingToast && this.stage === 'lobby') {
      this.pendingToast.t += dt;
      if (this.pendingToast.t >= 4.5) this.pendingToast = null;
    }
    if (this.stage === 'queue' || this.stage === 'ready') this.updateLobby(dt);
    else if ((this.stage === 'select' || this.stage === 'final') && this.classic) this.updateRiftSelect(dt);
    else if (this.stage === 'select' || this.stage === 'final') this.updateSelect(dt);
    else if (this.stage === 'loading') this.updateLoading(dt);
    else if (this.stage === 'tload') tickWRTLoad(this, dt); // gap/wr_ui batch4b：教程加载页进度
  }
  /** 截图 / 录屏脚本：按按钮文字找屏幕坐标 */
  button(text: string) { const b = this.ui.buttons.find(b => b.label?.text.text === text && b.contains(b.rect.x + 1, b.rect.y + 1)); return b ? { x: b.rect.x + b.rect.w / 2, y: b.rect.y + b.rect.h / 2 } : null; }
  /** 截图 / 录屏脚本：选英雄页控件的屏幕坐标（dice / lock / bench k / trade i / accept / decline） */
  selPos(what: 'dice' | 'lock' | 'bench' | 'trade' | 'accept' | 'decline', i = 0) {
    const H = this.H.sel; if (!H) return null;
    const b: Button | null = what === 'dice' ? H.dice : what === 'lock' ? H.lock : what === 'bench' ? H.bench[i]?.btn : what === 'trade' ? H.trade[i] : what === 'accept' ? H.ask.ok : H.ask.no;
    return b ? { x: b.rect.x + b.rect.w / 2, y: b.rect.y + b.rect.h / 2, enabled: b.enabled } : null;
  }
}
