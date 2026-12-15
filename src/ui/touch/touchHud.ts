import { hudSound } from '../../audio/hudSound'; // gameplay1 A2
import { applyRefHud } from './refArt';
import type { Unit } from '../../game/sim/world';
import { spellInfo, canCast } from '../../game/sim/spells';
import { SLOTS, type Slot } from '../../game/sim/data';
import { SUM_SLOTS, type SumSlot } from '../../game/sim/summoners';
import { alliedEntrance } from '../../game/sim/hexgates';
import { summonerIcon } from '../summonerBar';
import CFG from '../../../config/touch_controls.json';
import { touchMove, touchStop, touchAttack, touchCast, touchSummoner, touchRankUp, touchRecall, touchHexgate, touchUseItem, touchWard, touchMinimapLook } from './touchCommands';
import { pickAttackTarget, pickLastHitTarget, pickTurretTarget, autoCastTarget, aimUnit, lockable } from './touchTargets';
import { sumAimKind, sumAimRange, sumAutoTarget, sumAutoPoint, sumPick, sumShape, type AimKind, type SumShape } from '../summonerAim'; // gap B6
import { TOUCH_CSS } from './touchStyle';
import { MOBILE_CSS } from './mobileStyle';
import { ART_CSS } from './art';
import { MobileHud, arcScale, type MobileHudHost } from './mobileHud';
import { MobileShop } from './mobileShop';
import { MobileExtras, EXTRAS_CSS } from './mobileExtras'; // 峡谷手机版 B3
import { onViewportChange } from './frontView';
import { WARD_CFG } from '../../game/sim/wards';
import { WrAbilityInfo } from './wrAbility'; import { WrNexusIntro, wrIntroShared } from './wrIntro'; // gap/wr_ui batch2：峡谷长按技能键 → 技能说明（大乱斗不建）
import { TRINKET_ID } from '../wardHud';

/**
 * 手机版 M1：横屏触控层（DOM 自己画，不用参考图、不引入新素材；技能 / 召唤师图标复用包里已有的 Data Dragon / 原版图标）。
 * - 左下：浮动虚拟摇杆（左侧区域任意位置按下即出现），每 1/30 秒把方向变成一次移动指令。
 * - 右下：大普攻键（英雄优先）+ 小「补刀」键（小兵 / 野怪血量最低，其次建筑）；外围弧形 Q/W/E，R 在上方。
 *   技能：点按 = 自动施放；按住拖动 = 瞄准（地面画原版指示器，复用 gap #7 SpellTargeting），松手施放；拖到右上「取消」区松手 = 不施放。
 *   冷却遮罩 + 秒数、法力不足变蓝、未学习变灰、可加点时左上角「+」。
 * - 中下：两个召唤师技能（大乱斗没有召唤师技能，World.summoners = null，按钮显示为空）、回城、传送门（离己方入口近时出现）。
 * - 左侧：商店。
 * - 竖屏：整屏提示「请横屏玩」（所有阶段，复用 #tc-rotate）；Android 进对局第一次触摸时尝试全屏 + 锁横屏，失败忽略；iOS 只提示。
 * - 防误触：touch-action:none、禁止选择 / 长按菜单 / 双击缩放 / 下拉刷新；每个控件按 pointerId 各自跟踪，可多指同时操作。
 * 只读模拟状态；所有指令走 touchCommands.ts。只在 wantTouchUi() 为真时由 gameApp 挂载，桌面版不挂。
 * M2：手机 HUD（mobileHud.ts）、手机商店（mobileShop.ts）、装备主动 / 饰品 / 控制守卫键（右侧一列 / 回城左边，点按 = 用，拖动 = 瞄准落点）；
 *   商店键挪到小地图下面的金币行；取消区挪到技能轮盘左上（不压右上比分栏）。
 *   M1 的全屏「吃触摸」层去掉了：改成在 window 捕获阶段拦画布上的触摸——落在电脑版留下来的 WebGL 按钮（画质 / 声音 / 面板 / 死亡回放）上就放行，
 *   其余吃掉（不平移镜头、不误点 3D 场景、不误点藏起来的电脑版物品栏）；镜头解锁时，空白处拖动 = 平移镜头（走 touchMinimapLook）。
 */
/** 有主动效果的装备（与 src/game/sim/items.ts Items.activate() 的 case 列表一致；那边是私有方法，这里只读抄一份，自测脚本会核对） */
export const ACTIVE_ITEM_IDS = ['2003', '2031', '2138', '2139', '2140', '2420', '3157', '3077', '3074', '6698', '3140', '3139', '2065', '2522', '3107', '3109', '3142', '3143', '3146', '3152', '3190', '3222', '3748', '4003', '4004', '6631'];
type ItemKey = number | 'trinket' | 'control';
const C = CFG as any; const HU = C.hud;
export interface TouchHudHost extends MobileHudHost {
  shopOpen(): boolean;
  /** 画布上 (client px) 有没有可见的 WebGL 按钮（电脑版留下来的画质 / 声音 / 面板 / 死亡回放） */
  uiButtonAt(x: number, y: number): boolean;
  /** 世界坐标 → 屏幕（client px） */
  screenOf(x: number, z: number): { x: number; y: number };
  /** 屏幕（client px） → 地面世界坐标 */
  ground(px: number, py: number): [number, number];
  /** gap #7 技能指示器（只用公开成员） */
  targeting: { active: Slot | null; wantsIndicator(s: Slot): boolean; mouseAt(x: number, y: number): void; cancel(): void };
  /** gap B6：D/F 拖动瞄准的地面范围指示（只显示） */
  sumAim?: { show(s: SumShape): void; hide(): void };
  /** 峡谷手机版 B3：给了才建增益栏 / 目标框 / 点选单位（gameApp 只在 !NO_RIFT 时给；生产大乱斗包不给 = 触控层与原来相同） */
  extras?: { unitAt(x: number, y: number): Unit | null };
  /** audit_2 P1-5：小地图按住看视野松手后重新锁定镜头（不播锁定音效；gameApp 每帧 lerp 平滑回弹） */
  relockCam?(): void;
}
/** audit_2 P0-1 / P1-4：瞄准类控件共用字段。dx0/dy0 = 手指按下点（点按 / 拖拽从这里算）；vx/vy = 已钳到 aimR 的屏幕拖拽相对向量（每帧按英雄当前位置重算 aim） */
type AimBase = { ox: number; oy: number; dx0: number; dy0: number; vx: number; vy: number; drag: boolean; aim: [number, number] | null; cancel: boolean };
/** audit_2 P1-6：普攻大键 auto（英雄优先，吃头像锁定）/ 补兵键 minion / 推塔键 turret */
export type AtkMode = 'auto' | 'minion' | 'turret';
type Ctl = ({ kind: 'item'; key: ItemKey; el: HTMLElement } & AimBase) | { kind: 'mm'; relock: boolean } | { kind: 'pan'; x: number; y: number } | { kind: 'joy' } | ({ kind: 'skill'; slot: Slot } & AimBase) | { kind: 'attack'; mode: AtkMode } | { kind: 'tap'; el: HTMLElement; fn: () => void; always?: boolean } | ({ kind: 'sum'; slot: SumSlot; el: HTMLElement; sk: AimKind } & AimBase);

const el = (tag: string, cls: string, parent: HTMLElement, html = '') => { const e = document.createElement(tag); e.className = cls; if (html) e.innerHTML = html; parent.appendChild(e); return e; };
const SWORD = ''; // 图在 art.ts
const PAWN = ''; // 图在 art.ts
const RECALL = ''; // 图在 art.ts
/** audit_2 P1-6：推塔键图标（程序画的塔形 SVG，非原版素材） */
const TOWER = '<svg viewBox="0 0 24 24" fill="none" stroke="#e6d3a3" stroke-width="1.8" stroke-linejoin="round"><path d="M7 21h10M8 21l1-11h6l1 11M7 10h10l-1-4H8zM10 6V3h4v3"/></svg>';
export class TouchHud {
  root: HTMLElement; private rotate: HTMLElement; private cap: HTMLElement;
  private refRift: boolean | null = null; // T-32 P2：上次按哪种地图挂过 ref-* 类
  private joyBase: HTMLElement; private joyKnob: HTMLElement; private joyZone: HTMLElement;
  private atk: HTMLElement; private lastHit: HTMLElement; private turretKey: HTMLElement; private lockEls: { el: HTMLElement; id: number | null; url: string; st: string; sid: number; sok: boolean; ssel: boolean }[] = []; private cancelEl: HTMLElement; private aimRing: HTMLElement; private aimKnob: HTMLElement;
  private skills: { slot: Slot; b: HTMLElement; cd: HTMLElement; cdt: HTMLElement; plus: HTMLElement; url: string; st: string; sr: number; sp: number; sc: number | string; so: boolean; sl: boolean }[] = [];
  private sums: { slot: SumSlot; b: HTMLElement; cd: HTMLElement; cdt: HTMLElement; url: string; st: string; sp: number; sc: number }[] = [];
  private recallB: HTMLElement; private gateB: HTMLElement;
  private items: { el: HTMLElement; cd: HTMLElement; cdt: HTMLElement; badge: HTMLElement; key: number | null; url: string; st: string; sid: string; sp: number; sc: number | string; sb: string }[] = [];
  private wards: { el: HTMLElement; cd: HTMLElement; cdt: HTMLElement; badge: HTMLElement; key: 'trinket' | 'control'; url: string; st: string; wt: string; wl: number; wn: number }[] = [];
  private taps = new Map<HTMLElement, () => void>();
  mobile: MobileHud; shop: MobileShop; private joyTop = 0;
  /** 峡谷手机版 B3（见 mobileExtras.ts）；h.extras 没给 = null */
  extras: MobileExtras | null = null; private tapSel: { id: number; x: number; y: number; t: number } | null = null;
  private ctl = new Map<number, Ctl>();
  private joy: { id: number; cx: number; cy: number; x0: number; y0: number; fx: number; fy: number; vx: number; vy: number; moved: boolean } | null = null; private joyTimer = 0;
  /** audit_2 P1-3：普攻指令下发后的保护窗（performance.now() ms）；窗口内 / 前摇中摇杆不发 move，前摇结束自动恢复移动 = 走A */
  private atkGuardUntil = 0;
  /** audit_2 P1-7：头像锁敌目标（只界面状态，贯通普攻大键 / 点按技能 / 召唤师自动选敌；补兵、推塔键不受影响） */
  private lock: Unit | null = null;
  /** 测试钩子 H7（只读）：当前锁定目标 id，没有 = null */
  get lockTarget(): number | null { return this.lock ? this.lock.id : null; }
  /** r3 gap #7：正按着普攻 / 补兵 / 推塔键（只读，gameApp 据此显示英雄脚下的普攻范围圈） */
  get attackHeld(): boolean { return this.atkHeld > 0; }
  private atkHeld = 0; private atkTimer = 0; private H = 1; private Wd = 1; private fsTried = false;
  /** 自测 / README 用：最近的触控动作 */
  log: string[] = [];
  constructor(private h: TouchHudHost) {
    const st = document.createElement('style'); st.id = 'tc-style'; st.textContent = TOUCH_CSS + MOBILE_CSS + (h.extras ? EXTRAS_CSS : '') + ART_CSS; document.head.appendChild(st);
    // viewport：禁止缩放；刘海屏铺满（安全区由 CSS env() 留边）
    let vp = document.querySelector('meta[name=viewport]') as HTMLMetaElement | null; if (!vp) { vp = document.createElement('meta'); vp.name = 'viewport'; document.head.appendChild(vp); }
    vp.content = 'width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover';
    const stop = (e: Event) => e.preventDefault();
    document.addEventListener('contextmenu', stop); document.addEventListener('gesturestart', stop); document.addEventListener('dblclick', stop);
    document.addEventListener('touchmove', e => { if (e.cancelable) e.preventDefault(); }, { passive: false }); // 下拉刷新 / 双指缩放
    document.addEventListener('touchstart', e => { if (e.touches.length > 1 && e.cancelable) e.preventDefault(); }, { passive: false });

    this.rotate = el('div', '', document.body, '<div class="tc-phone"></div><div>请横屏玩</div><small>横屏才能操作</small>'); this.rotate.id = 'tc-rotate';
    this.root = el('div', '', document.body); this.root.id = 'tc-root'; if (h.extras) this.root.classList.add('rift'); // B3c：!NO_RIFT 才给 extras，用来挂 ≥12px / ≥44px 的样式和布局
    this.cap = el('div', 'tc-cap', this.root); // M2：只剩占位，不再吃触摸（改成 gate()：画布触摸在 window 捕获阶段判断）
    this.joyZone = el('div', 'tc-joyzone tc-ctl', this.root);
    this.joyBase = el('div', 'tc-joybase', this.root); this.joyKnob = el('div', 'tc-joyknob', this.joyBase);
    this.aimRing = el('div', 'tc-aimring', this.root); this.aimKnob = el('div', 'tc-aimknob', this.aimRing);
    this.cancelEl = el('div', 'tc-cancel', this.root, '<span>取消</span>');
    this.atk = el('div', 'tc-btn tc-atk tc-ctl', this.root, SWORD);
    this.lastHit = el('div', 'tc-btn tc-small tc-ctl tc-cs', this.root, PAWN); this.lastHit.dataset.testid = 'minionKey';
    this.turretKey = el('div', 'tc-btn tc-small tc-ctl tc-tw', this.root, TOWER); this.turretKey.dataset.testid = 'turretKey'; // audit_2 P1-6：推塔键（大乱斗 / 峡谷统一显示）
    for (let i = 0; i < 5; i++) { // audit_2 P1-7：敌方英雄头像锁敌（大乱斗 / 峡谷统一，不依赖 extras）
      const e = el('div', 'tc-btn tc-lock tc-ctl', this.root); e.dataset.testid = 'portrait-' + i; this.lockEls.push({ el: e, id: null, url: '', st: '', sid: NaN, sok: false, ssel: false });
      this.taps.set(e, () => this.toggleLock(i));
    }
    for (const slot of SLOTS) {
      const b = el('div', 'tc-btn tc-skill tc-ctl', this.root); b.dataset.slot = slot;
      const cd = el('div', 'tc-cd', b), cdt = el('div', 'tc-cdt', b); el('div', 'tc-key', b, slot);
      const plus = el('div', 'tc-plus tc-ctl', this.root, '+'); plus.dataset.slot = slot;
      this.skills.push({ slot, b, cd, cdt, plus, url: '', st: '', sr: NaN, sp: NaN, sc: '', so: false, sl: false });
    }
    for (const slot of SUM_SLOTS) {
      const b = el('div', 'tc-btn tc-sum tc-ctl empty', this.root); /* 先按「空」画，有召唤师技能时 update 换图标 */ b.dataset.slot = slot; const cd = el('div', 'tc-cd', b), cdt = el('div', 'tc-cdt', b); el('div', 'tc-key', b, slot);
      this.sums.push({ slot, b, cd, cdt, url: '', st: '', sp: NaN, sc: NaN });
    }
    this.recallB = el('div', 'tc-btn tc-small tc-ctl tc-recall', this.root, RECALL);
    this.gateB = el('div', 'tc-btn tc-small tc-ctl tc-gate', this.root, '<b>传送</b>');
    // M2：手机 HUD（小地图 / 头像 / 金币 + 商店键 / 比分 / 计分板 / 镜头锁定），建在摇杆区之后，点得到
    this.mobile = new MobileHud(this.root, h, (e, fn) => this.taps.set(e, fn));
    for (let i = 0; i < HU.itemMax; i++) { const b = el('div', 'tc-btn tc-item tc-ctl', this.root); this.items.push({ el: b, cd: el('div', 'tc-cd', b), cdt: el('div', 'tc-cdt', b), badge: el('div', 'tc-badge', b), key: null, url: '', st: '', sid: '', sp: NaN, sc: '', sb: '' }); }
    for (const key of ['trinket', 'control'] as const) { const b = el('div', 'tc-btn tc-item tc-ward tc-ctl', this.root); b.dataset.ward = key; this.wards.push({ el: b, cd: el('div', 'tc-cd', b), cdt: el('div', 'tc-cdt', b), badge: el('div', 'tc-badge', b), key, url: '', st: '', wt: '', wl: NaN, wn: NaN }); }
    this.shop = new MobileShop(h);
    if (h.extras) this.extras = new MobileExtras(this.root, (e, fn) => this.taps.set(e, fn)); // 峡谷手机版 B3
    window.addEventListener('pointerdown', e => this.gate(e), { capture: true });
    if (this.extras) window.addEventListener('pointerup', e => this.tapEnd(e), { capture: true }); // 峡谷手机版 B3：点选单位

    this.root.addEventListener('pointerdown', e => this.down(e));
    this.root.addEventListener('pointermove', e => this.move(e));
    this.root.addEventListener('pointerup', e => this.up(e, false));
    this.root.addEventListener('pointercancel', e => this.up(e, true));
    this.root.addEventListener('lostpointercapture', e => { if (this.ctl.has(e.pointerId)) this.up(e, true); });
    window.addEventListener('blur', () => this.reset()); // audit_2 P2-2：失焦 / 切后台放掉所有控件（摇杆 interval、普攻 interval、瞄准）
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.reset(); });
    onViewportChange(() => this.layout()); // M2c：resize / orientationchange / visualViewport resize 之后隔 rAF、120、400、1000 ms 再排一次（iOS 转屏时 innerWidth 可能还是旧值）
    this.layout(); const tick = () => { this.update(); requestAnimationFrame(tick); }; requestAnimationFrame(tick);
  }

  // ---------------- 布局 ----------------
  private safe() { const cs = getComputedStyle(this.root); const n = (k: string) => parseFloat(cs.getPropertyValue(k)) || 0; return { l: n('--sl'), r: n('--sr'), b: n('--sb'), t: n('--st') }; }
  private place(e: HTMLElement, cx: number, cy: number, r: number) { Object.assign(e.style, { left: `${cx - r}px`, top: `${cy - r}px`, width: `${2 * r}px`, height: `${2 * r}px` }); e.dataset.cx = String(cx); e.dataset.cy = String(cy); e.dataset.r = String(r); }
  layout() {
    const W = window.innerWidth, H = window.innerHeight; this.Wd = W; this.H = H; const L = C.layout; const s = this.safe();
    const u = Math.min(H, W * 0.5); // 横屏按高度算；极窄横屏时按宽度一半兜底
    // T-31（gap hud_arc）：右下 = 普攻键为圆心的四分之一弧 Q W E R，位置 / 尺寸按参考图量出来的（config arc 段，目测估计）；每个控件钳进安全区，视觉矩形 = 命中矩形（元素本身）
    const A = C.arc, g = arcScale(W, H); const RX = (x: number) => W - (A.ref[0] - x) * g.kx, RY = (y: number) => y * g.ky;
    const put = (e: HTMLElement, x: number, y: number, r: number) => { const cx = Math.min(W - s.r - r, Math.max(s.l + r, RX(x))), cy = Math.min(H - s.b - r, Math.max(s.t + r, RY(y))); this.place(e, cx, cy, r); return [cx, cy] as const; };
    put(this.atk, A.atk[0], A.atk[1], A.atk[2] * g.ks);
    for (const k of this.skills) {
      const ri = A.skillR * g.ks, ro = ri * A.skillHalo; const [x, y] = put(k.b, A.skill[k.slot][0], A.skill[k.slot][1], ro);
      k.b.style.borderWidth = `${(ro - ri).toFixed(2)}px`; // 外圈暗色晕 = 命中区；图标圆在里面（CSS：background-clip:padding-box）
      const pr = A.plusR * g.ks, px = Math.min(W - s.r - pr, Math.max(s.l + pr, x + A.plusD[0] * g.ks)), py = Math.min(H - s.b - pr, Math.max(s.t + pr, y + A.plusD[1] * g.ks)); this.place(k.plus, px, py, pr);
    }
    // T-31 hud_fix2：峡谷把补刀键挪到普攻正下方（原饰品位），饰品/插眼挪到技能弧右上（原药瓶位）；主动道具键两边都去掉。大乱斗补刀/饰品位保持原位（饰品位本来就是空的）。
    const rift = !!this.h.world()?.classic; // 峡谷 3 路才挪补刀/插眼；大乱斗保持原位（不能用 #tc-root.rift：本地 dev 的 NO_RIFT=false，两张图都会挂 .rift）
    this.root.classList.toggle('map11', rift); // T-32 官方素材：峡谷局内才挂 .map11（金币 / 齿轮 / VS / Beaufort 只换峡谷，大乱斗不挂、样式不变）
    if (this.refRift !== rift) { this.refRift = rift; applyRefHud(this.root, rift); } // T-32 P2：峡谷局内 HUD 换参考截图裁图（探测到能加载才换，大乱斗不换）
    // audit_2 P1-6（策划拍板）：两张图统一 = 补兵键在普攻左下（riftLastHit 位）、推塔键在普攻右上（lastHit 位，与 R / 普攻圆心距 ≥ 48 参考 px）
    const mk = A.minionKey ?? A.riftLastHit, tk = A.turretKey ?? A.lastHit;
    put(this.lastHit, mk[0], mk[1], (mk[2] ?? A.lastHit[2]) * g.ks); put(this.turretKey, tk[0], tk[1], (tk[2] ?? A.lastHit[2]) * g.ks);
    const LH = A.lockHeads; if (LH) this.lockEls.forEach((k, i) => put(k.el, LH.x0 + i * LH.step, LH.y, LH.r * g.ks)); // audit_2 P1-7：技能轮盘左上方横排（避开取消区）
    this.sums.forEach((k, i) => put(k.b, A.sum[i][0], A.sum[i][1], A.sumR * g.ks));
    put(this.recallB, A.recall[0], A.recall[1], A.recall[2] * g.ks); put(this.gateB, A.ctl[0], A.ctl[1], A.ctl[2] * g.ks);
    const mh = this.mobile.layout(W, H, s, u); this.joyTop = Math.max(H * 0.3, mh.joyTop); this.extras?.layout(this.root);
    this.place(this.cancelEl, W - s.r - u * C.cast.cancelAt[0], s.t + u * C.cast.cancelAt[1], u * 0.09);
    // gameplay1 A7（只峡谷）：主动道具键放在饰品 / 插眼键左侧、技能弧上方（riftItems，设计值非 wad）；半径 ≥ 22 css px = 命中区直径 ≥ 44；大乱斗仍按原 items（并且 hideActiveItems 继续藏）
    this.items.forEach((k, i) => {
      if (rift && A.riftItems) { const it = A.riftItems[i] ?? A.riftItems[A.riftItems.length - 1]; put(k.el, it[0], it[1], Math.max(A.riftItemMinR ?? 22, A.itemR * g.ks)); return; }
      const it = A.items[i] ?? A.items[A.items.length - 1]; put(k.el, it[0], it[1], A.itemR * g.ks);
    });
    this.wards.forEach((k, i) => {
      if (i === 0 && rift && A.riftWard) put(k.el, A.riftWard[0], A.riftWard[1], A.riftWard[2] * g.ks);
      else put(k.el, i === 0 ? A.trinket[0] : A.ctl[0], i === 0 ? A.trinket[1] : A.ctl[1], (i === 0 ? A.trinket[2] : A.ctl[2]) * g.ks);
    });
    Object.assign(this.joyZone.style, { left: '0px', top: `${this.joyTop}px`, width: `${W * C.joystick.zoneW}px`, height: `${H - this.joyTop}px` });
    const jr = A.joy[2] * g.ks; this.joyHome = [Math.max(s.l + jr + 4, A.joy[0] * g.kx), Math.min(H - s.b - jr - 2, RY(A.joy[1]))]; this.place(this.joyBase, this.joyHome[0], this.joyHome[1], jr); this.place(this.joyKnob, jr, jr, A.joy[3] * g.ks);
    const ar = u * C.cast.aimRadiusH; this.aimR = ar; this.place(this.aimKnob, ar, ar, u * 0.05);
  }
  private joyHome: [number, number] = [0, 0]; private aimR = 100;
  /** gap/wr_ui batch2：峡谷长按技能键 450ms（没拖动）→ 技能说明浮层；松手 / 拖动瞄准就收起。只在 world().classic 时建，大乱斗不走 */
  private wrHold: { id: number; slot: Slot; t0: number } | null = null; wrAbi: WrAbilityInfo | null = null;
  private wrAbiTick() {
    const h = this.wrHold; if (!h) return; const c = this.ctl.get(h.id) as any; const P = this.h.player();
    if (!c || c.kind !== 'skill' || !P) { this.wrHold = null; this.wrAbi?.hide(); return; }
    if (c.drag) { this.wrAbi?.hide(); return; }
    if (performance.now() - h.t0 >= 450 && this.wrAbi?.slot !== h.slot) (this.wrAbi ??= new WrAbilityInfo()).show(P, h.slot);
  }
  wrIntroEl: WrNexusIntro | null = null;
  /** 截图 / 自测：显示 / 收起开局目标说明（只峡谷） */
  wrIntro(on: boolean) { if (!this.h.world()?.classic) return false; if (on) { this.reset(true); (this.wrIntroEl ??= wrIntroShared()).show(); } else this.wrIntroEl?.hide(); return true; }
  /** 截图 / 自测：直接显示某个技能的说明（slot 省略 = 收起）；只峡谷 */
  wrAbility(slot?: Slot) { const P = this.h.player(); if (!slot || !P || !this.h.world()?.classic) { this.wrAbi?.hide(); return false; } (this.wrAbi ??= new WrAbilityInfo()).show(P, slot); return true; }

  // ---------------- 指针 ----------------
  private hit(e: PointerEvent): HTMLElement | null {
    const t = e.target as HTMLElement; return t.closest?.('.tc-plus, .tc-btn, .tc-joyzone, .tc-tap, .tc-mm') as HTMLElement | null;
  }
  private down(e: PointerEvent) {
    e.preventDefault(); this.tryFullscreen();
    const t = this.hit(e); if (!t || this.ctl.has(e.pointerId)) return;
    try { this.root.setPointerCapture(e.pointerId); } catch { /* 合成事件可能没有活动指针 */ }
    const P = this.h.player();
    if (t.classList.contains('tc-plus')) { const i = SLOTS.indexOf(t.dataset.slot as Slot); hudSound.riftPlay('levelUpClick'); const ok = touchRankUp(this.h, i); this.note(`加点 ${t.dataset.slot} → ${ok}`); this.ctl.set(e.pointerId, { kind: 'tap', el: t, fn: () => { if (ok) hudSound.riftPlay('levelUpRelease'); }, always: true }); return; } // gameplay1 A2：加点按下 / 松开音（只峡谷）；always：按下后「+」可能因点数 / 等级限制马上隐藏，松开音不看手指还在不在按钮上
    if (t === this.joyZone) {
      if (this.joy) return; const jr = Number(this.joyBase.dataset.r); const s = this.safe();
      const cx = Math.max(s.l + jr, Math.min(e.clientX, this.Wd * C.joystick.zoneW)), cy = Math.min(Math.max(e.clientY, this.joyTop + jr * 0.5), this.H - s.b - jr);
      this.joy = { id: e.pointerId, cx, cy, x0: e.clientX, y0: e.clientY, fx: e.clientX, fy: e.clientY, vx: 0, vy: 0, moved: false }; this.place(this.joyBase, cx, cy, jr); this.joyBase.classList.add('on'); this.joyMove(e.clientX, e.clientY);
      this.ctl.set(e.pointerId, { kind: 'joy' }); this.joyTimer = window.setInterval(() => this.joyTick(), 1000 / C.joystick.tickHz); return;
    }
    if (t === this.atk || t === this.lastHit || t === this.turretKey) {
      const mode: AtkMode = t === this.lastHit ? 'minion' : t === this.turretKey ? 'turret' : 'auto'; this.ctl.set(e.pointerId, { kind: 'attack', mode }); t.classList.add('down'); this.atkHeld++;
      this.attackNow(mode); if (!this.atkTimer) this.atkTimer = window.setInterval(() => this.attackHold(), C.attack.retargetSec * 1000); return;
    }
    const slot = t.dataset.slot;
    if (t.classList.contains('tc-skill') && slot) { this.ctl.set(e.pointerId, { kind: 'skill', slot: slot as Slot, ox: Number(t.dataset.cx), oy: Number(t.dataset.cy), dx0: e.clientX, dy0: e.clientY, vx: 0, vy: 0, drag: false, aim: null, cancel: false }); t.classList.add('down'); if (this.h.world()?.classic) this.wrHold = { id: e.pointerId, slot: slot as Slot, t0: performance.now() }; return; }
    if (t.classList.contains('tc-sum') && slot) { const W = this.h.world(); const st = W?.summoners?.get(P as Unit, slot as SumSlot); this.ctl.set(e.pointerId, { kind: 'sum', slot: slot as SumSlot, el: t, ox: Number(t.dataset.cx), oy: Number(t.dataset.cy), dx0: e.clientX, dy0: e.clientY, vx: 0, vy: 0, sk: W && P && st ? sumAimKind(W, P, st) : 'self', drag: false, aim: null, cancel: false }); t.classList.add('down'); return; } // gap B6：点按 / 拖动瞄准（见 sumMove / sumEnd）
    if (t === this.recallB) { this.ctl.set(e.pointerId, { kind: 'tap', el: t, fn: () => { touchRecall(this.h); this.note('回城'); } }); t.classList.add('down'); return; }
    const tf = this.taps.get(t); if (tf) { this.ctl.set(e.pointerId, { kind: 'tap', el: t, fn: () => { tf(); this.note(`点按 ${t.className.split(' ').filter(c => c.startsWith('mh-') || c === 'tc-shop').join('.')}`); } }); t.classList.add('down'); return; }
    if (t.classList.contains('tc-mm')) { this.ctl.set(e.pointerId, { kind: 'mm', relock: this.h.camLocked() }); /* audit_2 P1-5：记下按下前是否锁定，松手回弹 */ const w = this.mobile.mmLook(e.clientX, e.clientY, true); this.note(`小地图 → ${w ? w.map(Math.round).join(',') : null}`); return; }
    if (t.classList.contains('tc-item')) { const key = this.itemKey(t); if (key === null) return; this.ctl.set(e.pointerId, { kind: 'item', key, el: t, ox: Number(t.dataset.cx), oy: Number(t.dataset.cy), dx0: e.clientX, dy0: e.clientY, vx: 0, vy: 0, drag: false, aim: null, cancel: false }); t.classList.add('down'); return; }
    if (t === this.gateB) { this.ctl.set(e.pointerId, { kind: 'tap', el: t, fn: () => this.note(`传送门 → ${touchHexgate(this.h)}`) }); t.classList.add('down'); return; }
  }
  private move(e: PointerEvent) {
    const c = this.ctl.get(e.pointerId); if (!c) return; e.preventDefault();
    if (c.kind === 'joy') this.joyMove(e.clientX, e.clientY);
    else if (c.kind === 'skill') this.aimMove(c, e.clientX, e.clientY);
    else if (c.kind === 'item') this.itemAimMove(c, e.clientX, e.clientY);
    else if (c.kind === 'sum') this.sumMove(c, e.clientX, e.clientY);
    else if (c.kind === 'mm') this.mobile.mmLook(e.clientX, e.clientY);
    else if (c.kind === 'pan') this.panMove(c, e.clientX, e.clientY);
  }
  private up(e: PointerEvent, cancelled: boolean) {
    if (this.wrHold?.id === e.pointerId) { this.wrHold = null; this.wrAbi?.hide(); }
    const c = this.ctl.get(e.pointerId); if (!c) return; this.ctl.delete(e.pointerId);
    if (c.kind === 'joy') this.joyEnd();
    else if (c.kind === 'attack') { (c.mode === 'minion' ? this.lastHit : c.mode === 'turret' ? this.turretKey : this.atk).classList.remove('down'); this.atkHeld = Math.max(0, this.atkHeld - 1); if (!this.atkHeld) { clearInterval(this.atkTimer); this.atkTimer = 0; } }
    else if (c.kind === 'skill') this.aimEnd(c, cancelled);
    else if (c.kind === 'item') this.itemEnd(c, cancelled);
    else if (c.kind === 'sum') this.sumEnd(c, cancelled);
    else if (c.kind === 'mm') { if (c.relock && !this.h.camLocked()) { this.h.relockCam?.(); this.note('小地图松手 → 镜头回弹'); } } // audit_2 P1-5：按住看视野，松手回到英雄（gameApp 每帧 lerp 平滑跟随）
    else if (c.kind === 'tap') { c.el.classList.remove('down'); const r = c.el.getBoundingClientRect(); if (!cancelled && (c.always || (e.clientX >= r.left - 8 && e.clientX <= r.right + 8 && e.clientY >= r.top - 8 && e.clientY <= r.bottom + 8))) c.fn(); }
  }

  // ---------------- 摇杆 ----------------
  private joyMove(x: number, y: number) {
    const j = this.joy; if (!j) return; const R = Number(this.joyBase.dataset.r); let dx = x - j.cx, dy = y - j.cy; const L = Math.hypot(dx, dy);
    j.fx = x; j.fy = y; if (L > R) { dx *= R / L; dy *= R / L; } j.vx = dx / R; j.vy = dy / R; this.place(this.joyKnob, R + dx, R + dy, R * C.arc.joy[3] / C.arc.joy[2]);
  }
  private joyTick() {
    const j = this.joy; const P = this.h.player(); if (!j || !P) return;
    const R = Number(this.joyBase.dataset.r); const m = Math.hypot(j.vx, j.vy);
    // audit_2 P1-1 / P1-2：死区内（方向向量 < deadzone，或手指离按下点 < deadzone×R —— 底盘被安全区 / 底边钳制时按下不漂移）→ 不发 move；之前走过就补一次停止
    if (m < C.joystick.deadzone || Math.hypot(j.fx - j.x0, j.fy - j.y0) < C.joystick.deadzone * R) {
      if (j.moved && !P.target && !P.pending && !this.atkHeld) { touchStop(this.h); j.moved = false; this.note('摇杆回中 → 停止'); }
      return;
    }
    if (performance.now() < this.atkGuardUntil || P.windup) return; // audit_2 P1-3：普攻保护窗 / 前摇中不发 move（不取消攻击），前摇结束自动恢复移动 = 走A；按住普攻不再整体屏蔽摇杆
    const d = this.screenDirToWorld(P, j.vx / m, j.vy / m); if (!d) return;
    if (touchMove(this.h, P.x + d[0] * C.joystick.moveAhead, P.z + d[1] * C.joystick.moveAhead)) j.moved = true;
  }
  private joyEnd() {
    const j = this.joy; this.joy = null; clearInterval(this.joyTimer); this.joyTimer = 0; this.joyBase.classList.remove('on');
    const R = Number(this.joyBase.dataset.r); this.place(this.joyBase, this.joyHome[0], this.joyHome[1], R); this.place(this.joyKnob, R, R, R * C.arc.joy[3] / C.arc.joy[2]);
    const P = this.h.player(); if (j?.moved && P && !P.target && !P.pending && !this.atkHeld) { touchStop(this.h); this.note('摇杆松开 → 停止'); }
  }
  /** 屏幕方向（单位向量，y 向下）→ 世界方向：以英雄在屏幕上的位置为起点投到地面上（镜头怎么转都对） */
  private screenDirToWorld(P: Unit, sx: number, sy: number): [number, number] | null {
    const p = this.h.screenOf(P.x, P.z); const k = Math.min(this.H, this.Wd) * 0.25; const [gx, gz] = this.h.ground(p.x + sx * k, p.y + sy * k);
    const [ox, oz] = this.h.ground(p.x, p.y); const dx = gx - ox, dz = gz - oz; const L = Math.hypot(dx, dz); return L > 1e-3 ? [dx / L, dz / L] : null;
  }

  // ---------------- 普攻 ----------------
  /** audit_2 P1-6：auto = 英雄优先、其次最近单位（吃头像锁定 / 点选）；minion = 小兵 / 野怪最低血量（没有才回退建筑）；turret = 只找建筑（没有回退默认普攻，不吃锁定） */
  private attackNow(mode: AtkMode) {
    const W = this.h.world(), P = this.h.player(); if (!W || !P) return;
    const nm = mode === 'minion' ? '补兵' : mode === 'turret' ? '推塔' : '普攻';
    const t = mode === 'minion' ? pickLastHitTarget(W, P) : mode === 'turret' ? (pickTurretTarget(W, P) ?? pickAttackTarget(W, P, null)) : pickAttackTarget(W, P, this.prefer());
    if (t) {
      const ok = touchAttack(this.h, t); this.note(`${nm} → ${t.kind}:${t.name || t.id}`);
      if (ok) this.atkGuardUntil = performance.now() + Math.max(150, (P.windupFrac / Math.max(0.2, P.attackSpeed)) * 1000 + 50); // audit_2 P1-3 保护窗
    } else this.note(`${nm} → 附近没有目标`);
  }
  /** 按住普攻：摇杆在推（不在死区）时以摇杆移动为主，不重找目标；摇杆在死区 / 没按摇杆时，目标没了再找 */
  private attackHold() {
    const P = this.h.player(); if (!P || !this.atkHeld) return;
    const j = this.joy; if (j && Math.hypot(j.vx, j.vy) >= C.joystick.deadzone) return;
    if (!P.target || !P.target.alive) { const a = [...this.ctl.values()].filter((c): c is Extract<Ctl, { kind: 'attack' }> => c.kind === 'attack'); this.attackNow(a.length ? a[a.length - 1].mode : 'auto'); }
  }
  /** audit_2 P1-7：普攻大键 / 点按技能 / 召唤师自动选敌的优先目标 = 头像锁定，其次峡谷点选 */
  private prefer(): Unit | null { return this.lock ?? this.extras?.selected ?? null; }
  /** r3_aram_alloc：复用缓冲（原 units.filter().slice(0,5)，同样取前 5 个敌方英雄）。调用方只在当次调用内取用 */
  private lockBuf: Unit[] = [];
  private lockEnemies(W: NonNullable<ReturnType<TouchHudHost['world']>>, P: Unit) { const o = this.lockBuf; o.length = 0; const us = W.units; for (let i = 0; i < us.length && o.length < 5; i++) { const u = us[i]; if (u.kind === 'champion' && u.team !== P.team) o.push(u); } return o; }
  private toggleLock(i: number) {
    const W = this.h.world(), P = this.h.player(); if (!W || !P) return; const u = this.lockEnemies(W, P)[i];
    if (!u) return; if (this.lock === u) { this.lock = null; this.note('头像锁敌 → 解锁'); return; }
    if (!lockable(W, P, u)) { this.note('头像锁敌 → ' + (u.name || u.id) + ' 不可选'); return; }
    this.lock = u; this.note('头像锁敌 → ' + (u.name || u.id));
  }
  private updateLock(W: NonNullable<ReturnType<TouchHudHost['world']>>, P: Unit) {
    const L = this.lock; if (L && (!lockable(W, P, L) || Math.hypot(L.x - P.x, L.z - P.z) > (C.lock?.dropDist ?? 1800))) { this.lock = null; this.note('头像锁敌 → 自动解绑'); } // 死亡 / 丢视野 / 不可选中 / 超出搜索余量
    const es = this.lockEnemies(W, P);
    for (let i = 0; i < this.lockEls.length; i++) { // r3_aram_alloc：forEach 闭包 + 模板串键 → 下标循环 + 三个值比较
      const k = this.lockEls[i]; const u = es[i] ?? null; const url = u?.def?.dd.icon ?? ''; if (url !== k.url) { k.url = url; k.el.style.backgroundImage = url ? 'url("' + url + '")' : ''; }
      k.id = u ? u.id : null; const ok = !!u && lockable(W, P, u); const uid = u ? u.id : 0, sel = !!u && this.lock === u; if (k.sid === uid && k.sok === ok && k.ssel === sel) continue; k.sid = uid; k.sok = ok; k.ssel = sel;
      k.el.classList.toggle('on', !!u); k.el.classList.toggle('dim', !!u && !ok); k.el.classList.toggle('sel', !!u && this.lock === u);
      if (u) k.el.dataset.uid = String(u.id); else delete k.el.dataset.uid;
    }
  }
  /** audit_2 P1-4：拖拽相对向量 (vx, vy) + 英雄当前位置 → 世界落点（每帧 / 松手都重算，指示器与施法同一套坐标） */
  private aimWorld(P: Unit, c: AimBase, range: number): [number, number] | null {
    const L = Math.hypot(c.vx, c.vy); if (L < 1e-6) return [P.x, P.z];
    const d = this.screenDirToWorld(P, c.vx / L, c.vy / L); if (!d) return null; const f = Math.min(1, L / this.aimR);
    return [P.x + d[0] * range * f, P.z + d[1] * range * f];
  }
  private skillRange(P: Unit, slot: Slot) { return Math.min(spellInfo(P, slot).range || 600, 3000); }
  /** audit_2 P0-1：拖拽判定 + 相对向量都从手指按下点算（按钮边缘起手也是 0 偏移）；返回 false = 仍算点按 */
  private dragVec(c: AimBase, x: number, y: number) {
    let dx = x - c.dx0, dy = y - c.dy0; const L = Math.hypot(dx, dy);
    if (!c.drag && L < C.cast.tapPx) return false; c.drag = true;
    const R = this.aimR; if (L > R) { dx *= R / L; dy *= R / L; } c.vx = dx; c.vy = dy; return true;
  }
  /** 每帧：拖拽中的技能 / 装备 / 召唤师按英雄当前位置重算落点并刷新指示器 */
  private refreshAims(P: Unit) {
    const W = this.h.world(); if (!W) return;
    for (const c of this.ctl.values()) {
      if (c.kind === 'skill' && c.drag) { const a = this.aimWorld(P, c, this.skillRange(P, c.slot)); if (!a) continue; c.aim = a; const tg = this.h.targeting; if (!c.cancel && tg.active === c.slot) { const s = this.h.screenOf(a[0], a[1]); tg.mouseAt(s.x, s.y); } }
      else if (c.kind === 'item' && c.drag) { const a = this.aimWorld(P, c, this.itemRange(c.key)); if (a) c.aim = a; }
      else if (c.kind === 'sum' && c.drag) { const st = W.summoners?.get(P, c.slot); const rg = st ? sumAimRange(st) : 0; if (!st || rg <= 0) continue; const a = this.aimWorld(P, c, rg); if (!a) continue; c.aim = a; if (!c.cancel) this.h.sumAim?.show(sumShape(P, st, c.sk, a[0], a[1])); }
    }
  }

  // ---------------- 技能瞄准 ----------------
  private aimMove(c: Extract<Ctl, { kind: 'skill' }>, x: number, y: number) {
    const P = this.h.player(); if (!P) return;
    if (!this.dragVec(c, x, y)) return; const R = this.aimR; // audit_2 P0-1：点按 / 拖拽从按下点算
    this.place(this.aimRing, c.ox, c.oy, R); this.place(this.aimKnob, R + c.vx, R + c.vy, Number(this.aimKnob.dataset.r)); this.aimRing.classList.add('on'); this.cancelEl.classList.add('on');
    const cr = this.cancelEl.getBoundingClientRect(); const ccx = (cr.left + cr.right) / 2, ccy = (cr.top + cr.bottom) / 2;
    c.cancel = Math.hypot(x - ccx, y - ccy) <= cr.width / 2 + 6; this.cancelEl.classList.toggle('hot', c.cancel);
    const a = this.aimWorld(P, c, this.skillRange(P, c.slot)); if (!a) return; c.aim = a; // audit_2 P1-4：相对向量 → 当前位置落点
    const tg = this.h.targeting;
    if (c.cancel) { if (tg.active) tg.cancel(); return; }
    if (tg.wantsIndicator(c.slot) && canCast(this.h.world()!, P, c.slot)) { const s = this.h.screenOf(c.aim[0], c.aim[1]); tg.mouseAt(s.x, s.y); tg.active = c.slot; }
  }
  private aimEnd(c: Extract<Ctl, { kind: 'skill' }>, cancelled: boolean) {
    const k = this.skills.find(s => s.slot === c.slot); k?.b.classList.remove('down');
    this.aimRing.classList.remove('on'); this.cancelEl.classList.remove('on', 'hot');
    if (this.h.targeting.active) this.h.targeting.cancel();
    const W = this.h.world(), P = this.h.player(); if (!W || !P) return;
    if (cancelled || c.cancel) { this.note(`技能 ${c.slot} 取消`); return; }
    if (c.drag) c.aim = this.aimWorld(P, c, this.skillRange(P, c.slot)) ?? c.aim; // audit_2 P1-4：松手按英雄当前位置重算
    if (c.drag && c.aim) { const r = touchCast(this.h, c.slot, c.aim[0], c.aim[1], aimUnit(W, P, c.aim[0], c.aim[1], c.slot)); this.note(`技能 ${c.slot} 瞄准 (${Math.round(c.aim[0])},${Math.round(c.aim[1])}) → ${r}`); return; }
    const a = autoCastTarget(W, P, c.slot, this.prefer()); const r = touchCast(this.h, c.slot, a.x, a.z, a.unit); this.note(`技能 ${c.slot} 点按 → ${a.unit ? a.unit.kind + ':' + (a.unit.name || a.unit.id) : '无目标'} → ${r}`);
  }

  // ---------------- gap B6：召唤师技能（D / F）点按 / 拖动 ----------------
  /** 点按：自身类直接放；单位类自动选目标（传送没有，要拖）；落点 / 方向类朝自动落点（雪球朝最近敌方英雄、没有朝面向；闪现朝正在走的方向）。拖动：point / dir 拖出范围指示，松手放；unit 拖到目标附近松手放；拖进取消圈 = 取消 */
  private sumMove(c: Extract<Ctl, { kind: 'sum' }>, x: number, y: number) {
    const W = this.h.world(), P = this.h.player(); const st = W?.summoners?.get(P as Unit, c.slot); if (!W || !P || !st || c.sk === 'self') return;
    if (!this.dragVec(c, x, y)) return; const R = this.aimR; // audit_2 P0-1
    this.place(this.aimRing, c.ox, c.oy, R); this.place(this.aimKnob, R + c.vx, R + c.vy, Number(this.aimKnob.dataset.r)); this.aimRing.classList.add('on'); this.cancelEl.classList.add('on');
    const cr = this.cancelEl.getBoundingClientRect(); const ccx = (cr.left + cr.right) / 2, ccy = (cr.top + cr.bottom) / 2;
    c.cancel = Math.hypot(x - ccx, y - ccy) <= cr.width / 2 + 6; this.cancelEl.classList.toggle('hot', c.cancel);
    const range = sumAimRange(st);
    if (range > 0) { const a = this.aimWorld(P, c, range); if (!a) return; c.aim = a; } // audit_2 P1-4
    else c.aim = this.h.ground(x, y); // 没有射程的（传送）：落点 = 手指下的地面
    if (c.cancel) this.h.sumAim?.hide(); else this.h.sumAim?.show(sumShape(P, st, c.sk, c.aim[0], c.aim[1]));
  }
  private sumEnd(c: Extract<Ctl, { kind: 'sum' }>, cancelled: boolean) {
    c.el.classList.remove('down'); this.aimRing.classList.remove('on'); this.cancelEl.classList.remove('on', 'hot'); this.h.sumAim?.hide();
    const W = this.h.world(), P = this.h.player(); const st = W?.summoners?.get(P as Unit, c.slot); if (!W || !P || !st) return;
    if (cancelled || c.cancel) { this.note(`召唤师 ${c.slot} 取消`); return; }
    if (c.drag && sumAimRange(st) > 0) c.aim = this.aimWorld(P, c, sumAimRange(st)) ?? c.aim; // audit_2 P1-4
    if (c.drag && c.aim) {
      const pk = sumPick(W, P, st, c.sk, c.aim[0], c.aim[1], null, C.cast.aimPick); const r = touchSummoner(this.h, c.slot, pk.target, pk.x, pk.z);
      this.note(`召唤师 ${c.slot} 瞄准 (${Math.round(c.aim[0])},${Math.round(c.aim[1])}) → ${r}`); return;
    }
    if (c.sk === 'point' || c.sk === 'dir') { const [ax, az] = sumAutoPoint(W, P, st); this.note(`召唤师 ${c.slot} 点按 → ${touchSummoner(this.h, c.slot, null, ax, az)}`); return; }
    this.note(`召唤师 ${c.slot} 点按 → ${touchSummoner(this.h, c.slot, c.sk === 'unit' ? sumAutoTarget(W, P, st, this.prefer()) : null)}`);
  }

  // ---------------- 每帧：只读模拟状态刷新按钮 ----------------
  private update() {
    const game = this.h.phase() === 'game'; this.root.classList.toggle('game', game); if (game !== this.wasGame) { this.wasGame = game; if (game) this.layout(); } // T-31：#tc-root 在对局外是 display:none（矩形全 0），增益栏 / 目标框要等进了对局再按真实矩形排一次
    if (!game) { if (this.wrIntroEl?.shown) this.wrIntroEl.hide(); if (this.wrHold || this.wrAbi?.slot) { this.wrHold = null; this.wrAbi?.hide(); } if (this.ctl.size) this.reset(); this.lock = null; return; } // audit_2 P2-1：离开对局放掉控件（原来被拼进上一行的行尾注释）；开局说明 / 技能说明收起移到 return 之前
    const shop = this.h.shopOpen(); this.root.classList.toggle('shop', shop); if (shop && !this.wasShop) this.reset(true); this.wasShop = shop; // 商店刚打开：放掉摇杆 / 瞄准（商店键本身的点按保留，好让它能关上）
    // 开局目标说明不再在进图后弹（牵手 12-13：应该在选英雄之前）：改由 front.ts 在匹配确认之后、showRiftSelect 之前显示；这里只保留 wrIntro() 截图钩子，离开对局时收起
    if (!game && this.wrIntroEl?.shown) this.wrIntroEl.hide();
    if (this.wrHold || this.wrAbi?.slot) { if (!game || shop) { this.wrHold = null; this.wrAbi?.hide(); } else this.wrAbiTick(); }
    const W = this.h.world(), P = this.h.player(); if (!W || !P) return;
    this.root.classList.toggle('dead', !P.alive);
    this.mobile.update(W, P, performance.now()); this.updateItems(W, P);
    this.extras?.update(W, P, P.target);
    this.updateLock(W, P); this.refreshAims(P); // audit_2 P1-7 头像锁敌；P1-4 拖拽落点每帧按英雄当前位置重算 // B3：增益栏 / 目标框（没点选时显示自己正在打的目标）
    for (const k of this.skills) {
      const i = SLOTS.indexOf(k.slot); const s = P.spells[i]; if (!s) continue;
      const url = P.def?.dd.spells[i]?.image ?? ''; if (url !== k.url) { k.url = url; k.b.style.backgroundImage = url ? `url("${url}")` : ''; }
      const info = spellInfo(P, k.slot); const cd = Math.max(0, s.cd); const f = cd > 0 ? Math.min(1, cd / Math.max(0.1, s.maxCd || info.cd)) : 0;
      const oom = s.rank > 0 && P.mp < info.cost; const plus = P.manualLevel && P.points > 0 && W.canRank(P, i);
      const sp = Math.round(f * 100), sc = cd > 0 ? (cd >= 1 ? Math.ceil(cd) : cd.toFixed(1)) : ''; if (k.sr === s.rank && k.sp === sp && k.sc === sc && k.so === oom && k.sl === plus) continue; k.sr = s.rank; k.sp = sp; k.sc = sc; k.so = oom; k.sl = plus; // r3_aram_alloc：模板串键 → 五个值比较
      k.b.classList.toggle('off', s.rank === 0); k.b.classList.toggle('oom', oom);
      k.cd.style.background = f > 0 ? `conic-gradient(rgba(0,0,0,.68) ${f * 360}deg, transparent 0)` : ''; k.cdt.textContent = cd > 0 ? (cd >= 1 ? String(Math.ceil(cd)) : cd.toFixed(1)) : '';
      k.plus.classList.toggle('on', plus);
    }
    const S = W.summoners;
    for (const k of this.sums) {
      const s = S?.get(P, k.slot) ?? null; const url = s ? summonerIcon(s, P) : ''; if (url !== k.url) { k.url = url; k.b.style.backgroundImage = url ? `url("${url}")` : ''; k.b.classList.toggle('empty', !url); }
      if (!s) continue;
      if (s.cd > 1e8) { // 传送引导 / 飞行、雪球标记窗口（cd = 1e9 占位）：不画遮罩，格子里显示这一段还剩几秒（与桌面 SummonerBar 一致）
        const tp = S!.tps.get(P), mk = S!.marks.get(P); const rem = tp ? tp.until - W.time : mk?.phase === 'mark' ? mk.until - W.time : 0; const st2 = `act|${rem.toFixed(1)}`; if (st2 === k.st) continue; k.st = st2; k.sp = NaN;
        k.cd.style.background = ''; k.cdt.textContent = rem > 0 ? rem.toFixed(1) : ''; continue;
      }
      const re = s.rechargeAt !== null ? Math.max(0, s.rechargeAt - W.time) : 0; const left = s.ammo <= 0 ? Math.max(re, s.cd) : s.cd;
      const f = left > 0 ? Math.min(1, left / Math.max(0.1, s.maxCd || 1)) : 0; const sp = Math.round(f * 100), sc = Math.ceil(left); if (k.sp === sp && k.sc === sc) continue; k.sp = sp; k.sc = sc; k.st = '';
      k.cd.style.background = f > 0 ? `conic-gradient(rgba(0,0,0,.68) ${f * 360}deg, transparent 0)` : ''; k.cdt.textContent = left > 0 ? String(Math.ceil(left)) : '';
    }
    this.recallB.classList.toggle('off', !W.classic); // 大乱斗原版没有回城（recall.ts：只在峡谷开启），按钮置灰
    const g = alliedEntrance(W, P); this.gateB.classList.toggle('on', !!g && P.alive && Math.hypot(g.x - P.x, g.z - P.z) <= C.hexgate.showWithin);
  }
  /** 离开对局 / 打开商店：放掉所有按着的控件 */
  private wasShop = false; private wasGame = false;
  private reset(keepTaps = false) {
    for (const [id, c] of [...this.ctl]) { if (keepTaps && c.kind === 'tap') continue; this.ctl.delete(id); if (c.kind === 'joy') { this.joy = null; clearInterval(this.joyTimer); this.joyTimer = 0; this.joyBase.classList.remove('on'); } }
    this.atkHeld = 0; clearInterval(this.atkTimer); this.atkTimer = 0; this.h.sumAim?.hide(); this.aimRing.classList.remove('on'); this.cancelEl.classList.remove('on', 'hot');
    this.root.querySelectorAll('.down').forEach(e => e.classList.remove('down')); if (this.h.targeting.active) this.h.targeting.cancel();
  }
  // ---------------- M2：画布触摸闸门（替代 M1 的全屏吃触摸层） ----------------
  private gate(e: PointerEvent) {
    if (e.pointerType === 'mouse') return; const t = e.target as HTMLElement | null; if (!t || t.tagName !== 'CANVAS' || this.root.contains(t) || this.h.phase() !== 'game') return; // 手机小地图自己也是 canvas，不拦
    this.tryFullscreen(); if (this.h.uiButtonAt(e.clientX, e.clientY)) { this.note('放行 WebGL 按钮'); return; } // 画质 / 声音 / 面板 / 死亡回放
    e.stopImmediatePropagation(); e.preventDefault();
    if (this.extras) this.tapSel = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() }; // B3：短按（不拖）画面 = 选中单位，见 tapEnd
    if (!this.h.camLocked() && !this.ctl.has(e.pointerId) && !this.h.shopOpen()) { try { this.root.setPointerCapture(e.pointerId); } catch { /* 合成事件 */ } this.ctl.set(e.pointerId, { kind: 'pan', x: e.clientX, y: e.clientY }); }
  }
  /** 峡谷手机版 B3：画面上短按（移动 < 10px、< 350ms）= 选中手指下的单位（敌我都可，目标框显示；普攻键优先打它）；点空地 = 取消选中。只改界面状态，不下指令 */
  private tapEnd(e: PointerEvent) {
    const t = this.tapSel; if (!t || t.id !== e.pointerId || !this.extras) return; this.tapSel = null;
    if (Math.hypot(e.clientX - t.x, e.clientY - t.y) > 10 || performance.now() - t.t > 350 || this.h.phase() !== 'game') return;
    const u = this.h.extras?.unitAt(t.x, t.y) ?? null; const P = this.h.player();
    this.extras.selected = u && u !== P ? u : null; this.note(`点选 → ${u ? `${u.kind}:${u.name || u.id}` : '空'}`);
  }
  /** 镜头解锁时空白处拖动：手指下的地面点跟着手指走（屏幕中心投到地面，再平移） */
  private panMove(c: Extract<Ctl, { kind: 'pan' }>, x: number, y: number) {
    const [ax, az] = this.h.ground(c.x, c.y), [bx, bz] = this.h.ground(x, y), [cx, cz] = this.h.ground(this.Wd / 2, this.H / 2);
    c.x = x; c.y = y; if (![ax, az, bx, bz, cx, cz].every(Number.isFinite)) return; touchMinimapLook(this.h, cx + ax - bx, cz + az - bz);
  }

  // ---------------- M2：装备主动 / 饰品 / 控制守卫 ----------------
  private itemKey(t: HTMLElement): ItemKey | null { const w = t.dataset.ward; if (w === 'trinket' || w === 'control') return w; const i = t.dataset.item; return i === undefined || i === '' ? null : Number(i); }
  private itemRange(key: ItemKey): number {
    const W = this.h.world(), P = this.h.player(); const wc = WARD_CFG as any;
    if (key === 'trinket') { const sl = P && W?.wards?.trinketState(P).slot; return (sl === 'blue' ? wc.blue : wc.yellow).placeRange; }
    if (key === 'control') return wc.control.placeRange; return HU.itemAimRange;
  }
  /** 拖动 = 瞄准落点（眼 / 控制守卫、救赎 World.itemNeedsGround）；其它主动拖动松手也照样用；拖到取消区 = 不用 */
  private itemAimMove(c: Extract<Ctl, { kind: 'item' }>, x: number, y: number) {
    const P = this.h.player(); if (!P) return;
    if (!this.dragVec(c, x, y)) return; const R = this.aimR; // audit_2 P0-1
    this.place(this.aimRing, c.ox, c.oy, R); this.place(this.aimKnob, R + c.vx, R + c.vy, Number(this.aimKnob.dataset.r)); this.aimRing.classList.add('on'); this.cancelEl.classList.add('on');
    const cr = this.cancelEl.getBoundingClientRect(); c.cancel = Math.hypot(x - (cr.left + cr.right) / 2, y - (cr.top + cr.bottom) / 2) <= cr.width / 2 + 6; this.cancelEl.classList.toggle('hot', c.cancel);
    const a = this.aimWorld(P, c, this.itemRange(c.key)); if (a) c.aim = a; // audit_2 P1-4
  }
  private itemEnd(c: Extract<Ctl, { kind: 'item' }>, cancelled: boolean) {
    c.el.classList.remove('down'); this.aimRing.classList.remove('on'); this.cancelEl.classList.remove('on', 'hot');
    const W = this.h.world(), P = this.h.player(); if (!W || !P) return;
    if (cancelled || c.cancel) { this.note(`装备 ${c.key} 取消`); return; }
    if (c.drag) c.aim = this.aimWorld(P, c, this.itemRange(c.key)) ?? c.aim; // audit_2 P1-4
    const at = c.drag && c.aim ? { x: c.aim[0], z: c.aim[1] } : { x: P.x, z: P.z }; // 点按：落在脚下（推断，手机版常见做法）
    if (c.key === 'trinket' || c.key === 'control') { const r = touchWard(this.h, c.key, at.x, at.z); this.note(`饰品 ${c.key} (${Math.round(at.x)},${Math.round(at.z)}) → ${r}`); return; }
    const ground = W.itemNeedsGround(P, c.key); const id = P.items[c.key]; const r = touchUseItem(this.h, c.key, ground ? at : undefined);
    this.note(`装备 ${c.key}:${id}${ground ? ` (${Math.round(at.x)},${Math.round(at.z)})` : ''} → ${r}`);
  }
  /** 只读：有主动的装备 → 右侧一列按钮（冷却遮罩 + 秒数 + 药水层数）；峡谷的饰品 / 控制守卫 → 回城左边 */
  private slotIds: string[] = []; private slotKs: number[] = [];
  private shopIcon(id: string) { const l = this.h.shop.shop(); for (let i = 0; i < l.length; i++) if (l[i].id === id) return l[i].icon ?? ''; return ''; }
  private updateItems(W: NonNullable<ReturnType<TouchHudHost['world']>>, P: Unit) {
    const hideItems = !!(C as any).arc?.hideActiveItems && !W.classic; // T-31 hud_fix2 藏了药瓶/主动道具键；gameplay1 A7：峡谷放出来（大乱斗仍藏；桌面物品栏和数字键还在）
    // r3_aram_alloc：有主动效果的装备槽——收集到复用的并行数组（原 map→filter→slice，同样顺序、最多 items.length 个），不建对象数组 / 闭包
    const sIds = this.slotIds, sKs = this.slotKs; let ns = 0;
    if (!hideItems) for (let k = 0; k < P.items.length && ns < this.items.length; k++) { const id = P.items[k]; if (id && ACTIVE_ITEM_IDS.includes(id)) { sIds[ns] = id; sKs[ns] = k; ns++; } }
    for (let i = 0; i < this.items.length; i++) {
      const b = this.items[i]; const has = i < ns; b.el.classList.toggle('on', has); if (!has) { if (b.key !== null) { b.key = null; b.el.dataset.item = ''; b.st = ''; b.sp = NaN; } continue; }
      const xid = sIds[i], xk = sKs[i];
      b.key = xk; b.el.dataset.item = String(xk); b.el.dataset.id = xid; const url = this.shopIcon(xid); if (url !== b.url) { b.url = url; b.el.style.backgroundImage = url ? `url("${url}")` : ''; }
      const cd = W.items?.itemCd(P, xk) ?? 0, mx = Math.max(0.1, W.items?.itemMaxCd(P, xk) ?? 0), f = cd > 0 ? Math.min(1, cd / mx) : 0; const badge = W.items?.cons.badge(P, xid) ?? '';
      const sp = Math.round(f * 100), sc = cd > 0 ? (cd >= 1 ? Math.ceil(cd) : cd.toFixed(1)) : ''; if (b.sid === xid && b.sp === sp && b.sc === sc && b.sb === badge) continue; b.sid = xid; b.sp = sp; b.sc = sc; b.sb = badge;
      b.cd.style.background = f > 0 ? `conic-gradient(rgba(0,0,0,.68) ${f * 360}deg, transparent 0)` : ''; b.cdt.textContent = cd > 0 ? (cd >= 1 ? String(Math.ceil(cd)) : cd.toFixed(1)) : ''; b.badge.textContent = badge === '1' && xid === '2003' ? '' : badge;
    }
    const ts = W.wards?.trinketState(P) ?? null;
    for (const b of this.wards) {
      const tid = !ts ? '' : b.key === 'trinket' ? (ts.slot ? TRINKET_ID[ts.slot] : '') : '2055'; b.el.classList.toggle('on', !!tid); if (!tid || !ts) continue;
      const url = this.shopIcon(tid); if (url !== b.url) { b.url = url; b.el.style.backgroundImage = url ? `url("${url}")` : ''; }
      let left = 0, n = 0;
      if (b.key === 'trinket') { const cd = Math.max(ts.placeCd, ts.slot === 'oracle' && ts.oracleUntil > W.time ? ts.oracleUntil - W.time : 0); left = ts.charges < 1 && ts.rechargeAt > 0 ? Math.max(0, ts.rechargeAt - W.time) : cd; n = ts.charges; }
      else n = ts.controlCharges;
      const wl = Math.ceil(left * 10); if (b.wt === tid && b.wl === wl && b.wn === n) continue; b.wt = tid; b.wl = wl; b.wn = n;
      b.el.classList.toggle('off', n < 1 && (b.key === 'control' || left <= 0)); b.cdt.textContent = left > 0 ? (left >= 1 ? String(Math.ceil(left)) : left.toFixed(1)) : ''; b.cd.style.background = left > 0 ? 'rgba(0,0,0,.55)' : ''; b.badge.textContent = String(n);
    }
  }
  private tryFullscreen() {
    if (this.fsTried || this.h.phase() !== 'game' || new URLSearchParams(location.search).get('fs') === '0') return; this.fsTried = true;
    const d = document.documentElement as any; if (document.fullscreenElement || !d.requestFullscreen) return;
    Promise.resolve(d.requestFullscreen({ navigationUI: 'hide' })).then(() => (screen.orientation as any)?.lock?.('landscape')).catch(() => { /* iOS / 不支持：只靠竖屏提示 */ });
  }
  private note(s: string) { this.log.push(`${Math.round(performance.now())} ${s}`); if (this.log.length > 200) this.log.shift(); }
}

/** gameApp 接线：只在触屏设备上调用 */
export function mountTouchHud(h: TouchHudHost) { return new TouchHud(h); }
