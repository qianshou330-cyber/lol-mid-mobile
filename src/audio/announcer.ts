import { audio } from './audio';
import type { World, Unit, GameEvent } from '../game/sim/world';
/**
 * 播报员（polish）：嚎哭深渊原版默认播报 Announcer_Global_Female1_VO（map12.bin 的 FeatureAudioDataProperties 指定），只用 Map12.zh_CN 包。
 * 规则照原版：一次只播一条，排队不重叠；同时触发的按优先级（多杀 > 一血 > 终结 > 连杀 > 普通击杀），过期（6 秒）的丢弃。
 * 视角：玩家 = You，玩家队 = YourTeam，对面 = EnemyTeam。
 * M5.3c 峡谷：Map11.zh_CN 里的同名银行与 Map12.zh_CN 逐字节相同（cmp 核对），峡谷专属条目只有 KillWorm（纳什男爵）/ KillDragon（巨龙）× Blue / Red / purple，
 *   按击杀方队伍颜色播（purple = 旧版“紫色方”叫法，和 Red 同义，不用）；包里没有抢夺 / 龙魂 / 远古龙 / 峡谷先锋 / 虚空幼虫的专门语音，这几种不另播（音效见 gameSound.epicStinger）。
 */
const G = 'announcer';
const F = (s: string) => `Play_vo_Announcer_Female1_${s}`;
const MULTI = ['', '', 'DoubleKill', 'TripleKill', 'QuadraKill', 'PentaKill'];
const SPREE: [number, string][] = [[8, 'Legendary'], [7, 'Godlike'], [6, 'Dominating'], [5, 'Unstoppable'], [4, 'Rampage'], [3, 'KillingSpree']];
/** 多杀窗口：原版 10 秒；四杀后五杀 30 秒 */
const UNDER_ATK_GAP = 30; // A10 同类建筑「正在遭受攻击」最短间隔（秒，设计值，推测）
const MULTI_WIN = 10, PENTA_WIN = 30, STALE = 6, GAP = 0.35;
type Item = { name: string; pri: number; t: number };
export class Announcer {
  W!: World; me!: Unit;
  private q: Item[] = []; private busy = 0; private t = 0;
  private streak = new Map<Unit, number>(); private multi = new Map<Unit, { n: number; at: number }>();
  private underAtk = new Map<string, number>(); // A10：建筑类别 → 上次播「正在遭受攻击」的时间
  private firstTurret = true; private soon = new Set<Unit>(); private minionsAnnounced = false;
  log: { t: number; name: string }[] = [];
  /** 快进 / 开局前：照常记连杀、多杀状态，但不出声 */
  mute = true;
  reset(W: World, me: Unit) { this.W = W; this.me = me; this.q = []; this.busy = 0; this.t = 0; this.streak.clear(); this.multi.clear(); this.firstTurret = true; this.underAtk.clear(); this.soon.clear(); this.minionsAnnounced = false; this.log = []; this.mute = true; }
  private side(u: Unit) { return u.team === this.me.team ? 'YourTeam' : 'EnemyTeam'; }
  private who(u: Unit) { return u === this.me ? 'You' : 'Hero'; }
  say(name: string, pri: number) {
    if (this.mute) return; if (!audio.has(G, name)) { audio.missing.add(`${G}:${name}`); return; } this.q.push({ name, pri, t: this.t }); this.q.sort((a, b) => b.pri - a.pri || a.t - b.t); }
  private dur(name: string) {
    const p = (audio as any).groups.get(G)?.__v; const ev = p?.events[name]; const durs = p?.durs ?? {}; let m = 0;
    const walk = (n: any, d = 0) => { if (!n) return; if (Array.isArray(n)) return n.forEach(x => walk(x, d)); const dd = d + (n.d ?? 0); if (n.w !== undefined) m = Math.max(m, dd + (durs[n.w] ?? 3)); ['r', 'q', 'l', 'c'].forEach(k => n[k] && walk(n[k], dd)); };
    walk(ev); return m || 3;
  }
  frame(dt: number) {
    this.t += dt; this.busy -= dt;
    if (!this.W) return;
    for (const u of this.W.units) if (u.kind === 'inhibitor' && !u.alive && !this.soon.has(u) && u.respawnAt - this.W.time <= 15) { this.soon.add(u); this.say(F(`InhibitorRespawnSoon${this.side(u)}`), 30); }
    { const q = this.q; let w = 0; for (let k = 0; k < q.length; k++) { const i = q[k]; if (this.t - i.t < STALE) q[w++] = i; } q.length = w; } // r3_aram_alloc：原地过滤（顺序不变），不再每帧 filter 建数组 + 闭包
    if (this.busy <= 0 && this.q.length) { const i = this.q.shift()!; audio.eventNow(G, i.name, { bus: 'voice' }); this.log.push({ t: this.t, name: i.name }); this.busy = this.dur(i.name) + GAP; }
  }
  welcome() { this.say(F(this.W?.jungle ? 'StartGameMessage2Map11' : 'StartGameMessage2Map12'), 60); } // 欢迎来到召唤师峡谷 / 嚎哭深渊
  onEvent(e: GameEvent) {
    if (!this.W) return;
    switch (e.t) {
      case 'spawn': if (e.u.kind === 'minion' && !this.minionsAnnounced) { this.minionsAnnounced = true; this.say(F('MinionSpawn'), 50); } return; // 全军出击
      case 'kill': if (e.victim.kind === 'champion') this.champKill(e.killer, e.victim, e.first); return;
      case 'death': {
        const u = e.u;
        if (u.kind === 'champion') this.multi.delete(u);
        if (u.kind === 'turret' && u.sub !== 'shrine') { this.say(F(`TurretLost${this.firstTurret ? 'FirstBlood' : ''}${this.side(u)}`), 40); this.firstTurret = false; }
        if (u.kind === 'inhibitor') { this.soon.delete(u); this.say(F(`InhibitorLost${this.side(u)}`), 45); }
        return;
      }
      case 'damage': this.underAttack(e.u, e.src); return;
      case 'respawn': if (e.u.kind === 'inhibitor') this.say(F(`InhibitorRespawn${this.side(e.u)}`), 30); return;
      case 'plateWarn': this.say(F('TurretPlatingFall30Seconds'), 35); return; // gameplay2 B4：旧版 14:00 镀层脱落预告（开关默认关；播报员银行原版事件）
      case 'plateFall': this.say(F('TurretPlatingFallOff'), 35); return;
      case 'monsterKill': { // 峡谷：纳什男爵 / 巨龙（含远古龙、抢夺）按击杀方队伍颜色
        if (!e.team || (e.kind !== 'baron' && e.kind !== 'dragon')) return;
        this.say(F(`${e.kind === 'baron' ? 'KillWorm' : 'KillDragon'}${e.team === 100 ? 'Blue' : 'Red'}`), e.kind === 'baron' ? 48 : 47); return;
      }
    }
  }
  /** A10 峡谷：己方防御塔 / 水晶（兵营）/ 枢纽被敌方英雄打 → TurretUnderAttack / DampenerUnderAttack / NexusUnderAttack（播报员银行里有，Blue / Red = 被打建筑的队伍颜色，推测）。
   *  触发规则 wad 里没有，按设计值（推测）：只认敌方英雄造成的伤害（兵线打塔不报）、泉水塔不报、同一类别每 30 秒最多一次（首次被打立刻报），只播己方建筑。只峡谷。 */
  private underAttack(u: Unit, src: Unit | null) {
    if (!this.W.classic || !src || src.kind !== 'champion' || src.team === u.team || u.team !== this.me.team) return;
    const cat = u.kind === 'turret' && u.sub !== 'shrine' ? 'Turret' : u.kind === 'inhibitor' ? 'Dampener' : u.kind === 'nexus' ? 'Nexus' : '';
    if (!cat) return; const last = this.underAtk.get(cat); if (last !== undefined && this.W.time - last < UNDER_ATK_GAP) return;
    this.underAtk.set(cat, this.W.time); this.say(F(`${cat}UnderAttack${u.team === 100 ? 'Blue' : 'Red'}`), 25);
  }
  /** 结算横幅出现时 */
  end(win: boolean) { this.q = []; this.say(`Play_vo_Announcer_Global_Female1_On${win ? 'Victory' : 'Defeat'}`, 100); this.busy = 0; }
  private champKill(killer: Unit | null, victim: Unit, first: boolean) {
    const vStreak = this.streak.get(victim) ?? 0; this.streak.set(victim, 0);
    if (!killer || killer.kind !== 'champion') {
      const k = killer?.kind === 'turret' ? 'Turret' : 'Minion';
      this.say(F(victim === this.me ? `KillChampion${k}YouEnemyTeam` : `KillChampion${k}Hero${victim.team === this.me.team ? 'EnemyTeam' : 'YourTeam'}`), 10);
    } else {
      const s = (this.streak.get(killer) ?? 0) + 1; this.streak.set(killer, s);
      const m = this.multi.get(killer); const t = this.W.time;
      const n = m && t - m.at <= (m.n === 4 ? PENTA_WIN : MULTI_WIN) ? Math.min(5, m.n + 1) : 1; this.multi.set(killer, { n, at: t });
      const who = this.who(killer), side = this.side(killer);
      if (n >= 2) this.say(F(`${MULTI[n]}${who}${side}`), 70 + n);
      else if (first) this.say(F(`FirstBlood${who}${side}`), 65);
      else if (vStreak >= 3) this.say(F(`Shutdown${who}${side}`), 55);
      else { const sp = SPREE.find(([k]) => s >= k); if (sp) this.say(F(`${sp[1]}${who}${side}`), 50 + sp[0]);
        else this.say(F(killer === this.me ? 'KillChampionYouHeroYourTeam' : victim === this.me ? 'KillChampionHeroYouEnemyTeam' : `KillChampionHeroHero${side}`), 20); }
    }
    // 团灭
    if (this.W.units.filter(u => u.kind === 'champion' && u.team === victim.team).every(u => !u.alive || u === victim)) this.say(F(`Ace${victim.team === this.me.team ? 'EnemyTeam' : 'YourTeam'}`), 35);
  }
}
export const announcer = new Announcer();
if (__DEBUG_HOOKS__) (window as any).__announcer = announcer;
