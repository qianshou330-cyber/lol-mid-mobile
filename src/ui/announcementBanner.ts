/** M5.3c 中部击杀公告横幅。
 *  布局 / 贴图：UI.wad AnnouncementBanners/ClassicBase（SourceResolution 1600×1200）+ assets/ux/announcements。
 *  文案：zh_CN lol.stringtable 原 key（OnKill/OnSteal + YourTeam/EnemyTeam 等），缺的不编造。
 *  样式：AnnouncementStyleTwoIconsFlanking（左右图标夹文字）/ AnnouncementStyleOneIcon（头顶图标，一血 / 团灭 / 五杀）。
 *  只读模拟事件，不改伤害或状态。
 */
import { Label, Icon, FONT_TITLE, FONT_CJK, TEXT, type UiLayer } from './ui';
import type { World, Unit, GameEvent, Team } from '../game/sim/world';

const SRC_W = 1600, SRC_H = 1200, BASE = '/riot/hud/announce';
const HOLD = 3, FADE = 0.2, STALE = 6; // 秒；MinAnnouncementDuration 3.0，OnHide 0.2，排队过期 6（与播报员一致）
const Z = { bg: 16, under: 17, glow: 17, icon: 18, ring: 19, text: 20 };

const DRAGON_KEY: Record<string, string> = {
  fire: 'Fire', water: 'Water', earth: 'Earth', air: 'Air', hextech: 'Hextech', chemtech: 'Chemtech', elder: 'Elder',
};
const DRAGON_ICON: Record<string, string> = {
  fire: `${BASE}/dragon_circle_fire.png`, water: `${BASE}/dragon_circle_water.png`,
  earth: `${BASE}/dragon_circle_earth.png`, air: `${BASE}/dragon_circle_air.png`,
  hextech: `${BASE}/dragon_circle_hextech.png`, chemtech: `${BASE}/dragon_circle_chemtech.png`,
  elder: `${BASE}/dragon_circle.png`,
};
const OBJ_ICON = {
  baron: `${BASE}/baron_circle.png`, herald: `${BASE}/sruriftherald_circle.png`,
  horde: `${BASE}/sru_voidgrub_circle.png`, dragon: `${BASE}/dragon_circle.png`,
};
const ZH: Record<string, string> = {
  'game_announcement_OnKillWorm_YourTeam': '我方队伍已经击杀了纳什男爵!',
  'game_announcement_OnKillWorm_EnemyTeam': '敌方队伍已经击杀了纳什男爵!',
  'game_announcement_OnStealWorm_YourTeam': '己方抢到了纳什男爵!',
  'game_announcement_OnStealWorm_EnemyTeam': '敌方抢到了纳什男爵!',
  'game_announcement_OnKillRiftHerald_YourTeam': '我方已击败峡谷先锋！',
  'game_announcement_OnKillRiftHerald_EnemyTeam': '敌方已击败峡谷先锋！',
  'game_announcement_OnStealRiftHerald_YourTeam': '己方抢到了峡谷先锋!',
  'game_announcement_OnStealRiftHerald_EnemyTeam': '敌方抢到了峡谷先锋!',
  'game_announcement_OnSummonRiftHerald_YourTeam': '我方已召唤峡谷先锋！',
  'game_announcement_OnSummonRiftHerald_EnemyTeam': '敌方已召唤峡谷先锋！',
  'game_announcement_OnKillFireDragon_YourTeam': '我方队伍已经击杀了炼狱亚龙！',
  'game_announcement_OnKillFireDragon_EnemyTeam': '敌方队伍已经击杀了炼狱亚龙！',
  'game_announcement_OnKillWaterDragon_YourTeam': '我方队伍已经击杀了海洋亚龙！',
  'game_announcement_OnKillWaterDragon_EnemyTeam': '敌方队伍已经击杀了海洋亚龙！',
  'game_announcement_OnKillEarthDragon_YourTeam': '我方队伍已经击杀了山脉亚龙！',
  'game_announcement_OnKillEarthDragon_EnemyTeam': '敌方队伍已经击杀了山脉亚龙！',
  'game_announcement_OnKillAirDragon_YourTeam': '我方队伍已经击杀了云霄亚龙！',
  'game_announcement_OnKillAirDragon_EnemyTeam': '敌方队伍已经击杀了云霄亚龙！',
  'game_announcement_OnKillHextechDragon_YourTeam': '我方队伍已经击杀了海克斯科技亚龙！',
  'game_announcement_OnKillHextechDragon_EnemyTeam': '敌方队伍已经击杀了海克斯科技亚龙！',
  'game_announcement_OnKillChemtechDragon_YourTeam': '我方队伍已经击杀了炼金科技亚龙！',
  'game_announcement_OnKillChemtechDragon_EnemyTeam': '敌方队伍已经击杀了炼金科技亚龙！',
  'game_announcement_OnKillElderDragon_YourTeam': '我方队伍已经击杀了远古巨龙！',
  'game_announcement_OnKillElderDragon_EnemyTeam': '敌方队伍已经击杀了远古巨龙！',
  'game_announcement_OnStealFireDragon_YourTeam': '己方抢到了炼狱亚龙!',
  'game_announcement_OnStealFireDragon_EnemyTeam': '敌方抢到了炼狱亚龙!',
  'game_announcement_OnStealWaterDragon_YourTeam': '己方抢到了海洋亚龙!',
  'game_announcement_OnStealWaterDragon_EnemyTeam': '敌方抢到了海洋亚龙!',
  'game_announcement_OnStealEarthDragon_YourTeam': '己方抢到了山脉亚龙!',
  'game_announcement_OnStealEarthDragon_EnemyTeam': '敌方抢到了山脉亚龙!',
  'game_announcement_OnStealAirDragon_YourTeam': '己方抢到了云霄亚龙!',
  'game_announcement_OnStealAirDragon_EnemyTeam': '敌方抢到了云霄亚龙!',
  'game_announcement_OnStealHextechDragon_YourTeam': '己方抢到了海克斯科技亚龙！',
  'game_announcement_OnStealHextechDragon_EnemyTeam': '敌方抢到了海克斯科技亚龙！',
  'game_announcement_OnStealChemtechDragon_YourTeam': '己方抢到了炼金科技亚龙！',
  'game_announcement_OnStealChemtechDragon_EnemyTeam': '敌方抢到了炼金科技亚龙！',
  'game_announcement_OnStealElderDragon_YourTeam': '己方抢到了远古巨龙!',
  'game_announcement_OnStealElderDragon_EnemyTeam': '敌方抢到了远古巨龙！',
  'game_announcement_OnKillVoidgrubs_YourTeam': '我方已经击杀了虚空巢虫！',
  'game_announcement_OnKillVoidgrubs_EnemyTeam': '敌方已经击杀了虚空巢虫！',
  'game_announcement_OnStealVoidgrubs_YourTeam': '我方队伍抢到了虚空巢虫！',
  'game_announcement_OnStealVoidgrubs_EnemyTeam': '敌方队伍抢到了虚空巢虫！',
  'game_announcement_OnFirstBlood': '第一滴血!',
  'game_announcement_OnAce': '团灭!',
  'game_announcement_OnChampionShutdownAnnouncement': '终结!',
  'game_announcement_OnChampionPentaKillAnnouncement': '五杀!',
  'game_announcement_OnChampionQuadraKillAnnouncement': '四杀!',
  'game_announcement_OnChampionTripleKillAnnouncement': '三杀!',
  'game_announcement_OnChampionDoubleKillAnnouncement': '双杀!',
  'game_announcement_OnChampionKill_you_hero': '你已被击杀',
  'game_announcement_OnChampionKill_you_minion': '你已经阵亡',
  'game_announcement_OnChampionKill_you_turret': '你已经阵亡',
  'game_announcement_OnTurretDie_YourTeam': '我方防御塔已被摧毁!',
  'game_announcement_OnTurretDie_EnemyTeam': '敌方防御塔已被摧毁!',
  'game_announcement_OnTurretFirstBlood_YourTeam': '敌方摧毁了第一座塔！',
  'game_announcement_OnTurretFirstBlood_EnemyTeam': '我方摧毁了第一座塔！',
  'game_announcement_OnDampenerDie_YourTeam': '敌方将派出超级士兵!',
  'game_announcement_OnDampenerDie_EnemyTeam': '我方将派出超级士兵!',
  'game_announcement_OnKillingSpreeSet1': '@srctr name@ 正在大杀特杀!',
  'game_announcement_OnKillingSpreeSet2': '@srctr name@ 已经接近暴走了!',
  'game_announcement_OnKillingSpreeSet3': '@srctr name@ 已经无人能挡了!',
  'game_announcement_OnKillingSpreeSet4': '@srctr name@ 已经主宰比赛了!',
  'game_announcement_OnKillingSpreeSet5': '@srctr name@ 已经接近神啦!',
  'game_announcement_OnKillingSpreeSet6': '@srctr name@ 已经超神啦!',
};

type Style = 'two' | 'one' | 'text';
interface SideIcon { url: string; ally: boolean }
export interface BannerAnn {
  id: string; pri: number; text: string; style: Style; ally: boolean;
  left?: SideIcon; right?: SideIcon; top?: SideIcon;
  bg?: string; // announcementicons 里裁出的双杀/五杀等背景
  gold?: number; // T-33 V2：击杀赏金（kill 事件的 gold，只读；手游样式显示小字，WebGL 原样式不画）
  at: number; // 入队时的对局时间
}

const MULTI_TXT = ['', '', 'OnChampionDoubleKillAnnouncement', 'OnChampionTripleKillAnnouncement', 'OnChampionQuadraKillAnnouncement', 'OnChampionPentaKillAnnouncement'];
const MULTI_PRI = [0, 0, 76, 78, 82, 97];
const SPREE: [number, number][] = [[8, 6], [7, 6], [6, 5], [5, 4], [4, 3], [3, 1]]; // 连杀数 → OnKillingSpreeSetN

function t(key: string, vars?: Record<string, string>) {
  let s = ZH[key] ?? '';
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`@${k}@`, v);
  return s;
}
function sideKey(me: Unit, team: Team) { return team === me.team ? 'YourTeam' : 'EnemyTeam'; }
function portrait(u: Unit | null | undefined) { return u?.kind === 'champion' ? u.def?.dd?.icon as string | undefined : undefined; }
function iconAlly(me: Unit, u: Unit | null | undefined, fallbackTeam?: Team | null) {
  const team = u?.team ?? fallbackTeam; return team == null ? true : team === me.team;
}

export class AnnouncementBanner {
  private w = 1280; private h = 720; private s = 0.6; private ox = 0;
  private text!: Label;
  private under!: Icon; private bg!: Icon;
  private leftIcon!: Icon; private leftRing!: Icon; private leftGlow!: Icon;
  private rightIcon!: Icon; private rightRing!: Icon; private rightGlow!: Icon;
  private topIcon!: Icon; private topRing!: Icon; private topGlow!: Icon;
  private all: { setVisible(v: boolean): unknown; setOpacity?(a: number): unknown; text?: any }[] = [];
  private q: BannerAnn[] = [];
  private cur: BannerAnn | null = null;
  private shownAt = 0;
  private phase: 'off' | 'in' | 'hold' | 'out' = 'off';
  private dmg = new Map<number, { 100: number; 200: number }>();
  private streak = new Map<Unit, number>();
  private multi = new Map<Unit, { n: number; at: number }>();
  private firstTurret = true;
  private last: BannerAnn | null = null; // 录屏 / 调试
  constructor(private ui: UiLayer) {}

  build(w: number, h: number) {
    this.resize(w, h);
    const I = (url: string | null, z: number, opts?: ConstructorParameters<typeof Icon>[4]) => new Icon(this.ui, { x: 0, y: 0, w: 1, h: 1 }, url, z, opts);
    this.bg = I(null, Z.bg);
    this.under = I(null, Z.under);
    this.leftGlow = I(null, Z.glow); this.leftIcon = I(null, Z.icon, { round: true, fit: 'cover' }); this.leftRing = I(`${BASE}/gold_ring.png`, Z.ring);
    this.rightGlow = I(null, Z.glow); this.rightIcon = I(null, Z.icon, { round: true, fit: 'cover' }); this.rightRing = I(`${BASE}/gold_ring.png`, Z.ring);
    this.topGlow = I(null, Z.glow); this.topIcon = I(null, Z.icon, { round: true, fit: 'cover' }); this.topRing = I(`${BASE}/gold_ring.png`, Z.ring);
    this.text = new Label(this.ui, 0, 0, '', { font: FONT_TITLE, size: 24, color: TEXT, anchorX: 'center', z: Z.text, maxWidth: 720 });
    this.all = [this.bg, this.under, this.leftGlow, this.leftIcon, this.leftRing, this.rightGlow, this.rightIcon, this.rightRing, this.topGlow, this.topIcon, this.topRing, this.text];
    this.hideAll();
  }
  resize(w: number, h: number) {
    this.w = w; this.h = h; this.s = h / SRC_H; this.ox = w / 2 - (SRC_W / 2) * this.s;
    if (this.cur) this.layout(this.cur, 1);
  }
  /** round3 P2：进结算页时清掉局内播报（队列 + 正在显示的 + 播报层），并且在下一次 reset()（新对局）前不再接收 / 显示任何播报；不动击杀统计 */
  clear() {
    this.q = []; this.cur = null; this.phase = 'off'; this.shownAt = 0; this.closed = true;
    this.hideAll();
  }
  private closed = false;
  reset() {
    this.closed = false;
    this.q = []; this.cur = null; this.phase = 'off'; this.shownAt = 0;
    this.dmg.clear(); this.streak.clear(); this.multi.clear(); this.firstTurret = true; this.last = null;
    this.hideAll();
  }
  get current() { return this.cur; }
  get history() { return this.last; }
  /** M5.4：普通击杀横幅的可见性（全局事件仍显示）。未设置 = 全显示 */
  see: ((u: Unit) => boolean) | null = null;
  /** T-33 V2：另一套画法（峡谷触屏 = riftAnnounce.ts 的 DOM 横幅）。未设置 = 原 WebGL 横幅（大乱斗 / 桌面不变）；排队 / 优先级 / 文案都还是这里定 */
  dom: { show(a: BannerAnn): void; alpha(a: number): void; hide(): void } | null = null;

  /** 录屏 / 调试：直接排队一条，不经过事件 */
  enqueue(a: Omit<BannerAnn, 'at'>, now: number) { if (this.closed) return; this.push({ ...a, at: now }); }

  onEvents(events: GameEvent[], W: World, me: Unit) {
    if (this.closed) return;
    for (const e of events) {
      if (e.t === 'damage' && e.u.kind === 'monster' && e.src?.kind === 'champion') {
        const rec = this.dmg.get(e.u.id) ?? { 100: 0, 200: 0 };
        rec[e.src.team as 100 | 200] += e.amount; this.dmg.set(e.u.id, rec);
      }
    }
    for (const e of events) this.handle(e, W, me);
  }

  update(now: number) {
    if (this.closed) return;
    { const q = this.q; let w = 0; for (let i = 0; i < q.length; i++) { const a = q[i]; if (now - a.at < STALE) q[w++] = a; } q.length = w; } // r3_aram_alloc：原地保留未过期项（顺序不变），不再每帧 filter 建新数组 + 闭包
    if (this.phase === 'off') { if (this.q.length) this.show(this.q.shift()!, now); return; }
    if (!this.cur) { this.phase = 'off'; return; }
    const t = now - this.shownAt;
    if (this.phase === 'in') {
      const a = Math.min(1, t / FADE); this.setAlpha(a);
      if (t >= FADE) { this.phase = 'hold'; this.setAlpha(1); }
    } else if (this.phase === 'hold') {
      // 更高优先级到达则提前收
      if (this.q[0] && this.q[0].pri > this.cur.pri && t >= 0.45) this.phase = 'out', this.shownAt = now - 0;
      else if (t >= HOLD) { this.phase = 'out'; this.shownAt = now; }
    } else if (this.phase === 'out') {
      const a = 1 - Math.min(1, t / FADE); this.setAlpha(a);
      if (t >= FADE) { this.hideAll(); this.cur = null; this.phase = 'off'; if (this.q.length) this.show(this.q.shift()!, now); }
    }
  }

  private handle(e: GameEvent, W: World, me: Unit) {
    const now = W.time;
    if (e.t === 'monsterKill') this.onMonster(e, W, me, now);
    else if (e.t === 'kill') {
      if (e.victim.kind === 'champion') this.onChamp(e.killer, e.victim, e.first, W, me, now, e.gold);
      else if (e.victim.kind === 'turret' && e.victim.sub !== 'shrine') this.onTurret(e.killer, e.victim, me, now);
      else if (e.victim.kind === 'inhibitor') this.onInhib(e.victim, me, now);
    } else if (e.t === 'death' && e.u.kind === 'champion') this.multi.delete(e.u);
  }

  private onMonster(e: Extract<GameEvent, { t: 'monsterKill' }>, W: World, me: Unit, now: number) {
    if (!e.killer || !e.team) return;
    if (!['dragon', 'baron', 'herald', 'horde'].includes(e.kind)) return;
    if (e.kind === 'horde') {
      const c = W.jungle?.camps.find(c => c.def.id === e.camp);
      if (c && c.units.some(u => u.alive && u !== e.victim)) return; // 原版 OnKillVoidgrubs：整窝清完再出
    }
    const typ = e.kind === 'dragon' ? (e.type ?? 'fire') : e.kind;
    const steal = this.isSteal(e.victim, e.team);
    const side = sideKey(me, e.team);
    let key = '';
    if (e.kind === 'baron') key = `game_announcement_${steal ? 'OnStealWorm' : 'OnKillWorm'}_${side}`;
    else if (e.kind === 'herald') key = `game_announcement_${steal ? 'OnStealRiftHerald' : 'OnKillRiftHerald'}_${side}`;
    else if (e.kind === 'horde') key = `game_announcement_${steal ? 'OnStealVoidgrubs' : 'OnKillVoidgrubs'}_${side}`;
    else {
      const dk = DRAGON_KEY[typ] ?? 'Fire';
      key = `game_announcement_${steal ? 'OnSteal' : 'OnKill'}${dk}Dragon_${side}`;
    }
    const text = t(key); if (!text) return;
    const obj = e.kind === 'dragon' ? (DRAGON_ICON[typ] ?? OBJ_ICON.dragon) : OBJ_ICON[e.kind as keyof typeof OBJ_ICON];
    const left = portrait(e.killer);
    this.push({
      id: `${e.kind}:${typ}:${e.team}:${steal ? 'steal' : 'kill'}`, pri: steal ? 79 : 78, text, style: 'two',
      ally: e.team === me.team,
      left: left ? { url: left, ally: iconAlly(me, e.killer) } : undefined,
      right: { url: obj, ally: e.team === me.team },
      at: now,
    });
    this.dmg.delete(e.victim.id);
  }

  private onChamp(killer: Unit | null, victim: Unit, first: boolean, W: World, me: Unit, now: number, gold = 0) {
    const vStreak = this.streak.get(victim) ?? 0; this.streak.set(victim, 0);
    const kp = portrait(killer), vp = portrait(victim);
    const kAlly = iconAlly(me, killer);
    const vAlly = iconAlly(me, victim);
    const seen = !this.see || (killer ? this.see(killer) : false) || this.see(victim);
    const two = (text: string, pri: number, bg?: string, style: Style = 'two'): BannerAnn => ({
      id: `ck:${pri}:${text}`, pri, text, style, ally: !!(killer && killer.team === me.team),
      left: kp ? { url: kp, ally: kAlly } : undefined,
      right: vp ? { url: vp, ally: vAlly } : undefined,
      top: style === 'one' && kp ? { url: kp, ally: kAlly } : undefined,
      bg, at: now, gold: killer?.kind === 'champion' && gold > 0 ? gold : undefined,
    });
    const show = (a: BannerAnn, always = false) => { if (always || seen) this.push(a); };
    if (!killer || killer.kind !== 'champion') {
      if (victim === me) {
        const k = killer?.kind === 'turret' ? 'you_turret' : 'you_minion';
        const text = t(`game_announcement_OnChampionKill_${k}`) || t('game_announcement_OnChampionKill_you_hero');
        if (text) show(two(text, 69));
      }
    } else {
      const s = (this.streak.get(killer) ?? 0) + 1; this.streak.set(killer, s);
      const m = this.multi.get(killer);
      const n = m && now - m.at <= (m.n === 4 ? 30 : 10) ? Math.min(5, m.n + 1) : 1;
      this.multi.set(killer, { n, at: now });
      const ally = killer.team === me.team;
      const tone = ally ? 'blue' : 'red';
      if (n >= 2) {
        const text = t(`game_announcement_${MULTI_TXT[n]}`);
        if (n === 5) show(two(text, MULTI_PRI[n], `${BASE}/bg_penta_${tone}.png`, 'one'), true);
        else show(two(text, MULTI_PRI[n], `${BASE}/bg_${n === 2 ? 'double' : n === 3 ? 'triple' : 'quadra'}_${tone}.png`));
      } else if (first) {
        const text = t('game_announcement_OnFirstBlood');
        if (text) show({ id: 'firstblood', pri: 92, text, style: 'one', ally, top: kp ? { url: kp, ally: kAlly } : undefined, right: vp ? { url: vp, ally: vAlly } : undefined, at: now, gold: gold > 0 ? gold : undefined }, true);
        // 一血仍用 OneIcon（头顶击杀者）；右侧被害头像原版此样式没有，这里不加以免改样式
      } else if (vStreak >= 3) {
        const text = t('game_announcement_OnChampionShutdownAnnouncement');
        if (text) show(two(text, 77));
      } else {
        const sp = SPREE.find(([k]) => s >= k);
        if (sp) {
          const text = t(`game_announcement_OnKillingSpreeSet${sp[1]}`, { 'srctr name': killer.name });
          if (text) show(two(text, 70));
        } else if (victim === me) {
          const text = t('game_announcement_OnChampionKill_you_hero');
          if (text) show(two(text, 69));
        } else {
          // 普通英雄击杀：原版 TwoIconsFlanking，stringtable 没有 hero_hero 中间文案，只出左右头像
          show(two('', 69));
        }
      }
    }
    const team = victim.team;
    if (W.units.filter(u => u.kind === 'champion' && u.team === team).every(u => !u.alive || u === victim)) {
      const text = t('game_announcement_OnAce');
      const last = killer && killer.kind === 'champion' ? killer : victim;
      const url = portrait(last);
      if (text) show({ id: 'ace', pri: 76, text, style: 'one', ally: team !== me.team, top: url ? { url, ally: iconAlly(me, last) } : undefined, at: now }, true);
    }
  }

  private onTurret(killer: Unit | null, victim: Unit, me: Unit, now: number) {
    const first = this.firstTurret; this.firstTurret = false;
    // OnTurretFirstBlood：YourTeam = 己方塔被拆（敌方拿一塔）。与 stringtable 一致。
    const side = sideKey(me, victim.team);
    const key = first ? `game_announcement_OnTurretFirstBlood_${side}` : `game_announcement_OnTurretDie_${side}`;
    const text = t(key); if (!text) return;
    const left = portrait(killer);
    this.push({ id: `turret:${first}`, pri: first ? 79 : 78, text, style: left ? 'two' : 'text', ally: victim.team !== me.team,
      left: left ? { url: left, ally: iconAlly(me, killer) } : undefined, at: now });
  }
  private onInhib(victim: Unit, me: Unit, now: number) {
    const text = t(`game_announcement_OnDampenerDie_${sideKey(me, victim.team)}`);
    if (text) this.push({ id: 'inhib', pri: 81, text, style: 'text', ally: victim.team !== me.team, at: now });
  }

  private isSteal(victim: Unit, team: Team) {
    const rec = this.dmg.get(victim.id) ?? { 100: 0, 200: 0 };
    const other = (team === 100 ? 200 : 100) as 100 | 200;
    return rec[other] > rec[team as 100 | 200];
  }
  private push(a: BannerAnn) {
    if (this.closed) return;
    this.q.push(a); this.q.sort((x, y) => y.pri - x.pri || x.at - y.at);
  }
  private show(a: BannerAnn, now: number) {
    this.cur = a; this.last = a; this.shownAt = now; this.phase = 'in';
    this.layout(a, 0);
  }

  private sx(x: number) { return this.ox + x * this.s; }
  private sy(y: number) { return y * this.s; }
  private place(ic: Icon, x: number, y: number, w: number, h: number, url?: string | null, vis = true) {
    ic.layout({ x: this.sx(x), y: this.sy(y), w: w * this.s, h: h * this.s });
    ic.setVisible(vis && !!url);
    if (vis && url) ic.setUrl(url);
    ic.setOpacity?.(vis ? 1 : 0);
  }
  private glowUrl(side: 'left' | 'right' | 'top', ally: boolean) {
    return `${BASE}/glow_${side}_${ally ? 'blue' : 'red'}.png`;
  }
  private layout(a: BannerAnn, alpha: number) {
    this.hideAll();
    if (this.dom) { this.dom.show(a); this.dom.alpha(alpha); return; } // T-33 V2：峡谷触屏走手游样式（riftAnnounce.ts），WebGL 节点保持隐藏
    const fontSrc = a.style === 'one' && /血|灭|杀/.test(a.text) ? 48 : 36;
    this.text.text.fontSize = Math.max(16, fontSrc * this.s);
    this.text.font = /[\u3400-\u9fff]/.test(a.text) && a.text.length > 6 ? FONT_CJK : FONT_TITLE;
    this.text.set(a.text);
    this.text.move(this.sx(790), this.sy(149));
    this.text.setVisible(!!a.text);
    if (this.text.text) this.text.text.fillOpacity = alpha;

    if (a.bg) {
      // 各多杀背景的原版 pos/size 见 layout json；这里按种类铺在文字后
      const bgBox = a.bg.includes('penta') ? [580, 37, 439, 291]
        : a.bg.includes('quadra') ? [610, 110, 379, 145]
        : a.bg.includes('triple') && a.bg.includes('red') ? [621, 71, 357, 206]
        : a.bg.includes('triple') ? [624, 102, 354, 154]
        : [630, 72, 336, 204];
      this.place(this.bg, bgBox[0], bgBox[1], bgBox[2], bgBox[3], a.bg, true);
    }
    const under = a.ally ? `${BASE}/underline_blue.png` : `${BASE}/underline_red.png`;
    this.place(this.under, 630, 198, 340, 57, under, true);

    const textW = this.measure(a.text, fontSrc);
    // 默认左右图标几乎贴在 790 两侧；有文字时按字宽撑开（原版运行时排版，bin 里是静止坐标）
    const gap = 18;
    const leftX = a.text ? 790 - textW / 2 - gap - 66 : 716;
    const rightX = a.text ? 790 + textW / 2 + gap : 818;
    if (a.style === 'two') {
      this.placeSide('left', a.left, leftX, 140);
      this.placeSide('right', a.right, rightX, 140);
    } else if (a.style === 'one') {
      this.placeSide('top', a.top, 767, 71);
    }
    this.setAlpha(alpha);
  }
  private placeSide(side: 'left' | 'right' | 'top', ic: SideIcon | undefined, contentX: number, contentY: number) {
    if (!ic) return;
    const ring = side === 'top' ? this.topRing : side === 'left' ? this.leftRing : this.rightRing;
    const glow = side === 'top' ? this.topGlow : side === 'left' ? this.leftGlow : this.rightGlow;
    const icon = side === 'top' ? this.topIcon : side === 'left' ? this.leftIcon : this.rightIcon;
    // 相对 AnnBanner*Icon_content 的 ring/glow 偏移（classicbase）
    const ringOff = side === 'top' ? [-6, -6] : [-6, -6];
    const glowOff = side === 'top' ? [-13, -15] : side === 'left' ? [-15, -13] : [-5, -13];
    const glowSize = side === 'top' ? [94, 86] : [86, 94];
    this.place(glow, contentX + glowOff[0], contentY + glowOff[1], glowSize[0], glowSize[1], this.glowUrl(side, ic.ally));
    this.place(icon, contentX, contentY, 66, 65, ic.url);
    this.place(ring, contentX + ringOff[0], contentY + ringOff[1], 80, 80, `${BASE}/gold_ring.png`);
  }
  private measure(s: string, fontSrc: number) {
    if (!s) return 36;
    let w = 0; for (const ch of s) w += /[\u3400-\u9fff]/.test(ch) ? fontSrc : fontSrc * 0.55;
    return w;
  }
  private setAlpha(a: number) {
    if (this.dom) { this.dom.alpha(a); return; }
    for (const n of this.all) {
      if (!n) continue;
      if (n.text) { n.text.fillOpacity = a; const m = n.text.material as { opacity?: number } | undefined; if (m) m.opacity = 1; }
      n.setOpacity?.(a);
    }
  }
  private hideAll() { for (const n of this.all) n.setVisible(false); this.dom?.hide(); }
}
