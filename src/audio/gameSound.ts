import { audio, BANK_BOOST_DB, type PlayOpts } from './audio';
import MAP from '../../config/audio_map.json';
import type { World, Unit, Projectile, GameEvent } from '../game/sim/world';
import type { Slot } from '../game/sim/data';
import { announcer } from './announcer';
import { SUMMONER_CFG } from '../game/sim/summoners'; // M5.3b
/** 建筑死亡声音参数：水晶死亡动作演出跳过片头时，声音从同一时刻开始（gameApp 设置） */
export const structSound = { nexusOffset: 0 };
/** M5 塔攻击：external=true 时塔的蓄力/发射/命中声音由 render/turretAttackFx 按原版 VFX 数据播（与特效同一时钟），这里不再播通用事件 */
export const turretSound = { external: false, /** M5.5：峡谷泉水塔由 FountainFx 按 wad 数据出声，不走通用塔声 */ shrineFx: false };
/**
 * 对局声音（polish）：全部是客户端原版 Wwise 事件（tools/audio/fetch_audio.py 解出来的 /riot/audio/<组>/），事件名见 config/audio_map.json 和下面的常量。
 * 只挂钩不改模拟：包一层 World.damage / spawnProjectile / cmdMove / cmdAttack，再读 GameEvent。
 * 英雄语音只用 zh_CN 包。小兵死亡：原版银行里的死亡事件没有名字，按客观分析推测对应（MINION_DEATH，依据见 README）。
 */
type ChampMap = { sfx: string; vo: string; slots: Partial<Record<Slot, { cast?: string; missile?: string; hit?: string }>>; attack: Record<string, string>; voice: Record<string, string> };
const CH = (MAP as any).champions as Record<string, ChampMap>;
const SIDE = (u: Unit) => (u.team === 100 ? 'Order' : 'Chaos');
const MINION: Record<string, string> = { melee: 'Melee', ranged: 'Ranged', siege: 'Siege', super: 'Super' };
/** 推测（README「小兵死亡」）：npc_global_minions_sfx 里 4 个无名事件 → 4 种小兵死亡；红蓝两方共用 */
const MINION_DEATH: Record<string, string> = { melee: '#1374813589', ranged: '#2190257779', siege: '#3846292019', super: '#3862718185' };
const BLD_LOOP_DIST = 3200; // A12 建筑常驻循环声静音距离（设计值，推测；泉水离己方枢纽约 1800，3200 让在泉水能隐约听到）
const MAPG = 'env_map12', BLD = 'buildings', MIN = 'minions', EOG = 'eog', GP = 'gameplay', MUS = 'mus_map12';
export const SHARED_GROUPS = [MAPG, BLD, MIN, EOG, GP, MUS, 'announcer'];
/** gameplay1 A5b：峡谷音乐 = Map11.wad 的 MUS_Map11 银行（本机已有的银行文件解码到 assets_ref，tools/audio/decode_local_group.py；缺文件就静音） */
const MUS11 = 'mus_map11'; audio.setBase(MUS11, '/ref/gameplay1/audio/mus_map11');
/** M5.3 峡谷野怪：Map11.wad 的 NPC_Map11_*_SFX 银行（tools/audio/fetch_audio.py；无名事件按哈希精确反查命名 tools/audio/guess_monster_events.py） */
const DRAGON_BANK: Record<string, string> = { air: 'cloud', fire: 'infernal', earth: 'mountain', water: 'ocean', hextech: 'hextech', chemtech: 'chemtech', elder: 'elder' };
export const MONSTER_GROUPS = ['sru_red', 'sru_blue', 'sru_red_base_voidborn', 'sru_blue_base_voidborn', 'sru_gromp', 'sru_krug', 'sru_krugmini', 'sru_krugminimini', 'sru_murkwolf', 'sru_murkwolfmini',
  'sru_razorbeak', 'sru_razorbeakmini', 'sru_crab', 'sru_horde', 'sru_riftherald', 'sru_baron', 'sru_dragons', ...Object.values(DRAGON_BANK).map(t => 'sru_dragons_' + t)];
/** 野怪 → 银行：红/蓝 buff 按皮肤（skin0 经典 → NPC_Map11_Red/Blue_SFX；当前皮肤 → *_Base_Voidborn_SFX）；元素龙 = 通用龙银行 + 元素银行 */
function monsterGroups(u: Unit): string[] {
  const model: string = (u as any).model ?? u.sub; const sub = u.sub.replace(/_mercenary$/, '');
  if (sub === 'sru_red' || sub === 'sru_blue') return [/_skin0$/.test(model) ? sub : sub + '_base_voidborn'];
  const d = /^sru_dragon_(\w+)$/.exec(sub); if (d) return ['sru_dragons_' + (DRAGON_BANK[d[1]] ?? d[1]), 'sru_dragons'];
  return [sub];
}
/** 按动作取事件（同类多个变体随机挑一个；_OLD 旧版事件不用） */
const MON_RX: Record<string, RegExp> = {
  cast: /(BasicAttack\d*|_Attack|Fireball\d*)_(OnCast|cast)$/i, hit: /(BasicAttack\d*|_Attack|Fireball)_(OnHit|OnHitLocation|hit)$/i, missile: /_OnMissileLaunch$/i,
  death: /_death\d?(_cast|_buffactivate|_vox_cast)?$/i, spawn: /_(spawn|SpawnIn)(_cast|_buffactivate|_vox)?$/i, aggro: /_(n2a|n2al|aggro\d?|alert\d?|Idle_Aggro_In|idle_angry_vox)(_buffactiv(e|ate))?$/i,
};

/** M5.3c 史诗野怪公告音：原版死亡回响（*_death_reverb，全图 2D 播放）+ 龙魂到手（ENV_Map11_SRX_Elemental_Global_SFX） */
const SRX = 'srx_global';
const EPIC_REVERB: Record<string, [string, string]> = {
  baron: ['sru_baron', 'Play_sfx_SRU_Baron_death_reverb'], herald: ['sru_riftherald', 'Play_sfx_SRU_RiftHerald_death_reverb'],
  dragon: ['sru_dragons', 'Play_sfx_SRU_Dragon_death_reverb'], elder: ['sru_dragons_elder', 'Play_sfx_SRU_Dragon_Elder_death_reverb'], horde: ['sru_horde', 'Play_sfx_SRU_Horde_Boss_Death_vox_reverb'],
};
const SOUL_SFX: Record<string, string> = { fire: 'Infernal', earth: 'Mountain', water: 'Ocean', air: 'Cloud', hextech: 'Hextech', chemtech: 'Chemtech' };
type MusicSeg = { seg: number[]; dur: number; loop: number };
export class GameSound {
  W!: World; player!: Unit;
  private lastCast = new Map<Unit, { slot: Slot; t: number }>();
  private voCd = new Map<Unit, number>();
  private orderCd = 0; private lastOrder: string = '';
  private bgm: number[] = []; private amb: number[] = [];
  private timers: { t: number; f: () => void }[] = []; private dueBuf: { t: number; f: () => void }[] = [];
  private active = false;

  /** 加载本局用到的银行索引（英雄 sfx/vo + 公共组） */
  async preload(champIds: string[]) {
    const gs = [...SHARED_GROUPS]; for (const id of champIds) { const c = CH[id]; if (c) gs.push(c.sfx, c.vo); }
    if (this.W?.jungle) gs.push(...MONSTER_GROUPS, SRX, 'env_map11_ambience', 'env_global_emitters', 'env_map11_bloom');
    if (this.W?.classic) gs.push(MUS11);
    await Promise.all(gs.map(g => audio.loadGroup(g)));
  }
  attach(W: World, player: Unit) {
    this.W = W; this.player = player; this.active = false; announcer.reset(W, player); this.lastCast.clear(); this.voCd.clear();
    const self = this;
    const dmg = W.damage.bind(W);
    W.damage = function (src: Unit | null, t: Unit, raw: number, type: any, isAttack?: boolean, opts?: { proc?: boolean; pet?: boolean }) { const was = t.alive && !t.invuln; const r = dmg(src, t, raw, type, isAttack, opts); if (src && was && raw > 0) self.onDamage(src, t, !!isAttack); return r; } as any;
    const sp = W.spawnProjectile.bind(W);
    W.spawnProjectile = function (o: any) { const p = sp(o); self.onProjectile(p); return p; } as any;
    const mv = W.cmdMove.bind(W);
    W.cmdMove = function (u: Unit, x: number, z: number, ...rest: any[]) { if (u === self.player) self.onOrder('move', `${Math.round(x / 300)},${Math.round(z / 300)}`); return (mv as any)(u, x, z, ...rest); } as any; // 空气墙修复 #1 补：透传 cmdMove 后面的参数（峡谷摇杆的 joy），不透传时摇杆修复在真游戏里不生效；大乱斗 / 桌面不带额外参数，行为不变
    const at = W.cmdAttack.bind(W);
    W.cmdAttack = function (u: Unit, t: Unit) { if (u === self.player && t.alive && t.team !== u.team) self.onOrder('attack', 't' + t.id); return at(u, t); } as any;
  }
  private p(u: { x: number; z: number }): [number, number] { return [u.x, u.z]; }
  /** M5 塔攻击（turretAttackFx）：buildings 银行里的原版事件；快进/静音时不播 */
  turretEv(name: string | undefined, pos: [number, number]) { if (this.active) this.ev(BLD, name, { pos }); }
  /** M5.5 泉水激光（fountainFx）：任意银行的原版事件，返回播放 id（循环事件靠 fxStop 停）；快进/静音时不播 */
  fxEv(group: string, name: string, pos: [number, number], own = false): number[] { return this.active ? this.ev(group, name, own ? {} : { pos }) : []; }
  fxStop(ids: number[]) { for (const id of ids) audio.stop(id, 0.3); }
  /** 峡谷泉水塔的声音由 FountainFx 负责（大乱斗的泉水塔不变） */
  private ownShrine(u: Unit) { return u.sub === 'shrine' && turretSound.shrineFx && !!this.W?.classic; }
  private ev(g: string, name: string | undefined, o: PlayOpts = {}) { if (!name) return []; return audio.eventNow(g, name, o); }
  private now() { return this.W?.time ?? 0; }
  /** 野怪声音：在该野怪的银行里按动作挑一个原版事件播放 */
  private monCache = new Map<string, [string, string][]>();
  private mon(u: Unit, act: string, at: { x: number; z: number } = u, db = 0) {
    const gs = monsterGroups(u); const key = gs.join('+') + ':' + act; let list = this.monCache.get(key);
    if (!list) {
      list = []; for (const g of gs) { const ev = (audio as any).groups.get(g)?.__v?.events as Record<string, unknown> | undefined; if (!ev) continue;
        const ns = Object.keys(ev).filter(n => n.startsWith('Play_') && !/_OLD$/i.test(n) && MON_RX[act].test(n)); const pref = ns.filter(n => /_SRU_\w+BasicAttack/.test(n)); for (const n of (pref.length ? pref : ns)) list.push([g, n]);
        if (list.length) break; }
      if ((audio as any).groups.get(gs[0])?.__v) this.monCache.set(key, list);
    }
    if (!list.length) return; const [g, n] = list[Math.floor(Math.random() * list.length)];
    const epic = /dragon|baron|riftherald/.test(u.sub);
    this.ev(g, n, { pos: this.p(at), db, maxDist: epic ? 4000 : 2500 });
  }
  private monAggro = new Map<Unit, number>();
  /** 史诗野怪被击杀：死亡回响全图播；虚空幼虫整窝清完才播一次（推测：原版 Horde_Boss 回响只有一条，逐只播会叠）；龙魂到手：拿魂方播该元素龙魂音，对面播远处版 */
  private epicStinger(e: Extract<GameEvent, { t: 'monsterKill' }>) {
    const J = this.W?.jungle; if (!J || !['baron', 'herald', 'dragon', 'horde'].includes(e.kind)) return;
    if (e.kind === 'horde' && J.camps.find(c => c.def.id === e.camp)?.up) return;
    const r = EPIC_REVERB[e.kind === 'dragon' && e.type === 'elder' ? 'elder' : e.kind]; if (r) this.ev(r[0], r[1], { bus: 'sfx' });
    const tm = e.team, so = tm ? J.soul[tm] : null;
    if (e.kind === 'dragon' && tm && so && e.type !== 'elder' && J.dragons[tm].length === 4) // 第 4 条元素龙 = 拿到龙魂（与击杀提示同一判定）
      this.after(1.2, () => this.ev(SRX, tm === this.player.team ? `Play_sfx_Env_Map11_SRX_Dragon_${SOUL_SFX[so] ?? 'Infernal'}_Soul_buffactivate` : 'Play_sfx_Env_Map11_SRX_Dragon_Soul_Far_buffactivate', { bus: 'sfx' }));
  }

  /** 开局：嚎哭深渊原版音乐（mus_map12_phase_select 切换容器里任选一个播放列表：前奏段播一次，主段无限循环）+ 环境底噪 */
  startMap() {
    this.stopAll(0); this.active = true; announcer.mute = false; this.brushIn.clear();
    if (this.W?.classic) {
      // gameplay1 A5（只峡谷）：map11.bin 的 MusicAudioDataProperties.ambientEvent = Play_sfx_Env_Map11_Ambience（env_map11_ambience 银行，wad 原版 -16 dB）。
      // 音乐（A5b，MUS_Map11 银行解码结果）：开局不放。银行里能「放音乐」的事件只有 phase_select_base（选人阶段主题，另有 _transition 停掉它——推断是选人→进局，未核实）、
      // player_health_dead / _revive（阵亡 / 复活）、phase_victory / defeat_base（终局）；location_base / jungle / baron 只调总线音量，不放曲子。循环标志银行解析器没读出来，环境底噪按惯例循环（未核实）。
      this.amb = this.ev('env_map11_ambience', 'Play_sfx_Env_Map11_Ambience', { bus: 'sfx', loop: true, fadeIn: 3, tag: 'amb' });
      this.bgm = [];
    } else {
      this.amb = this.ev(MAPG, 'Play_sfx_Env_Map12_Ambience_base', { bus: 'sfx', loop: true, fadeIn: 3, tag: 'amb' });
      this.bgm = this.music('mus_map12_phase_select', 4, 2);
    }
    this.after(1.5, () => { if (this.W && this.W.time < 8) announcer.welcome(); }); // 快进不走 frame，1.5s 定时器会拖到第一次实时录段，开局欢迎只在开局几秒内播
  }
  /** A5b 峡谷：阵亡 → Play_mus_map11_player_health_dead（13 s 前奏 + 48 s 循环段）；复活 → _revive（12 s 一段），并按 wad 的 Stop 过渡 3 s 停掉阵亡曲 */
  private deadIds: number[] = [];
  private deadMusic() { this.deadIds.forEach(id => audio.stop(id, 0.5)); this.deadIds = this.music('Play_mus_map11_player_health_dead', 0, 0, MUS11); this.bgm.push(...this.deadIds); }
  private reviveMusic() { this.deadIds.forEach(id => audio.stop(id, 3)); this.bgm = this.bgm.filter(id => !this.deadIds.includes(id)); this.deadIds = []; this.bgm.push(...this.music('Play_mus_map11_player_health_revive', 0, 0, MUS11)); }
  private music(name: string, delay = 0, fadeIn = 0, G = MUS): number[] {
    const gi = (audio as any).groups.get(G)?.__v; const ev = gi?.events[name]; if (!ev) { audio.missing.add(`${G}:${name}`); return []; }
    let n = ev; const v = (n.v ?? 0);
    const pl: { mq: MusicSeg[]; v?: number } = n.ms ? n.ms[Math.floor(Math.random() * n.ms.length)] : n;
    const ids: number[] = []; let t = delay;
    for (const s of pl.mq) {
      for (const w of s.seg) ids.push(audio.play(`${audio.gurl(G)}/${w}.ogg`, { bus: 'music', db: BANK_BOOST_DB + v + (pl.v ?? 0), delay: t, loop: s.loop === 0, fadeIn: t === delay ? fadeIn : 0, tag: 'bgm' }));
      if (s.loop === 0) break; t += s.dur * Math.max(1, s.loop);
    }
    return ids;
  }
  stopAll(fade = 1) { [...this.bgm, ...this.amb].forEach(id => audio.stop(id, fade)); this.bgm = []; this.amb = []; this.timers = []; this.sumBuffs = []; this.sumTp.clear(); this.deadIds = []; this.bldStop(fade); }
  /** 快进（调试 / 截图跳时间）时不出声 */
  quiet<T>(f: () => T): T { const a = this.active, m = announcer.mute; this.active = false; announcer.mute = true; try { return f(); } finally { this.active = a; announcer.mute = m; } }
  detach() { this.stopAll(1.5); this.active = false; announcer.mute = true; }

  private brushIn = new Set<number>();
  /** 草丛移动：播原版 Emitter_Brush_OnMovement（进入）与 Emitter_Brush_movement（在草里移动）。默认地图没有进出粒子，不另做。 */
  private brushSeen = new Set<number>();
  private brushSfx() {
    if (!this.active || !this.W?.classic) return;
    const seen = this.brushSeen; seen.clear(); // r3_aram_alloc：复用 Set（原每帧 new Set）
    for (const u of this.W.units) {
      if (!u.alive || u.isStructure || u.inBrush < 0) continue;
      const moving = Math.hypot(u.x - u.px, u.z - u.pz) > 4 || (u.path && u.path.length > 0);
      if (!moving) continue;
      seen.add(u.id);
      const entered = !this.brushIn.has(u.id);
      if (entered) {
        this.brushIn.add(u.id);
        if (audio.limit('brushOn' + u.id, 1, 0.4)) this.ev('env_global_emitters', 'Play_sfx_Env_Global_Emitter_Brush_OnMovement', { pos: this.p(u), maxDist: 2200 });
      }
      if (audio.limit('brushMv' + u.id, 1, 0.7)) this.ev('env_map11_ambience', 'Play_sfx_Env_Map11_Emitter_Brush_movement', { pos: this.p(u), maxDist: 2200 });
    }
    for (const id of this.brushIn) if (!seen.has(id)) this.brushIn.delete(id); // Set 遍历中删当前项安全，不再 [...] 拷贝
  }
  /** A12 峡谷建筑常驻循环声：buildings 银行的 sruap_{order|chaos}_{inhibitor|nexus}_alive_loop（原版事件；wad 里是循环事件，衰减距离没有——用 audio 的 3D 默认曲线，600 内满音量、3200 处静音，设计值，推测）。
   *  建筑活着就循环、被摧毁就停（兵营重生后再起）；音量每帧跟镜头走（audio.follow）。只峡谷。 */
  private bld = new Map<Unit, number>(); private bldT = 0;
  private bldLoops(dt: number) {
    const W = this.W; if (!W?.classic) return;
    for (const [u, id] of this.bld) { if (!u.alive || !audio.isLive(id)) { audio.stop(id, 0.6); this.bld.delete(u); } else audio.follow(id); }
    this.bldT -= dt; if (this.bldT > 0) return; this.bldT = 0.5; // 起循环只每 0.5 秒查一次
    for (const u of W.units) {
      if (this.bld.has(u) || !u.alive || (u.kind !== 'inhibitor' && u.kind !== 'nexus')) continue;
      const ids = this.ev(BLD, `Play_sfx_Env_sruap_${u.team === 100 ? 'order' : 'chaos'}_${u.kind}_alive_loop`, { pos: this.p(u), maxDist: BLD_LOOP_DIST, loop: true, tag: 'bldLoop' });
      if (ids[0]) this.bld.set(u, ids[0]);
    }
  }
  private bldStop(fade: number) { for (const id of this.bld.values()) audio.stop(id, fade); this.bld.clear(); }
  /** r3_candidate2 分配：listener 由调用方每帧传 [x,z] 新数组 → 改传两个标量，原地写 audio.listener（audio.ts 只读它的 [0]/[1]，不保存引用；数值与原来相同） */
  frame(dt: number, lx: number, lz: number) {
    const L = audio.listener; L[0] = lx; L[1] = lz;
    if (this.active) { announcer.frame(dt); this.brushSfx(); this.sumFrame(); this.bldLoops(dt); } else if (this.bld.size) this.bldStop(0.5);
    // r3_aram_alloc：到期回调——原地压缩（保留 t > 0，顺序不变，NaN 与原来一样被丢弃），到期项进复用缓冲后按原顺序执行；先压缩后执行，回调里 after() 照样追加
    if (this.timers.length) {
      const ts = this.timers, d = this.dueBuf; d.length = 0; let w = 0;
      for (let i = 0; i < ts.length; i++) { const tm = ts[i]; tm.t -= dt; if (tm.t <= 0) d.push(tm); else if (tm.t > 0) ts[w++] = tm; }
      ts.length = w; for (let i = 0; i < d.length; i++) d[i].f(); d.length = 0;
    }
  }
  private after(s: number, f: () => void) { this.timers.push({ t: s, f }); }
  /** gap B8 召唤师技能声音：全部是 gameplay 银行原版事件，事件名在 config/summoners.json spells.*.sound。
   *  cast = 施法者处；hit = 目标处；buffOn = 带 buff 的单位（屏障 / 幽灵 = 自己，点燃 / 虚弱 = 目标）；buffOff 在 buff 消失时（frame 里只读模拟状态检查）。
   *  雪球：一段 cast + launch（施法者），命中 hit / 落空 miss（summonerFx 事件）；二段冲刺没有单独事件（银行里没有）。传送见 sumFx。 */
  private sumBuffs: { u: Unit; on: () => boolean; off: string }[] = [];
  private sumTp = new Map<Unit, number[]>();
  private sumCast(e: Extract<GameEvent, { t: 'summoner' }>) {
    const S = SUMMONER_CFG.spells[e.spell]?.sound; if (!S || !this.active) return; const u = e.u, t = e.target, W = this.W;
    if (e.spell === 'SummonerSnowball') { if (e.tier === 0) { this.ev(GP, S.cast, { pos: this.p(u) }); this.ev(GP, S.launch, { pos: this.p(u) }); } return; }
    this.ev(GP, S.cast, { pos: this.p(u) });
    if (t) this.ev(GP, S.hit, { pos: this.p(t) });
    const bu = e.spell === 'SummonerDot' || e.spell === 'SummonerExhaust' ? t : u; if (!bu || !S.buffOn) return;
    this.ev(GP, S.buffOn, { pos: this.p(bu) });
    if (!S.buffOff) return;
    const on = e.spell === 'SummonerDot' ? () => !!W?.summoners?.dots.some(d => d.t === bu && d.left > 0)
      : () => bu.alive && bu.buffs.some(b => b.data?.summoner === e.spell && b.until > (W?.time ?? 0) && (b.kind !== 'shield' || (b.amount ?? 0) > 0));
    this.sumBuffs = this.sumBuffs.filter(b => !(b.u === bu && b.off === S.buffOff)); this.sumBuffs.push({ u: bu, on, off: S.buffOff });
  }
  private sumFx(e: Extract<GameEvent, { t: 'summonerFx' }>) {
    const S = SUMMONER_CFG.spells[e.spell]?.sound; if (!S || !this.active) return; const u = e.u;
    if (e.spell === 'SummonerSnowball') { if (e.ev === 'hit' && e.target) this.ev(GP, S.hit, { pos: this.p(e.target) }); else if (e.ev === 'miss') this.ev(GP, S.miss, { pos: [e.x, e.z] }); return; }
    if (e.spell !== 'SummonerTeleport' && e.spell !== 'S12_SummonerTeleportUpgrade') return;
    if (e.ev === 'channel') { this.sumTp.set(u, this.ev(GP, S.channel, { pos: this.p(u) })); this.ev(GP, S.marker, { pos: [e.x, e.z] }); }
    else if (e.ev === 'arrive') { this.sumTp.delete(u); this.ev(GP, S.arrive, { pos: this.p(u) }); }
    else if (e.ev === 'interrupt') { const ids = this.sumTp.get(u); if (ids) ids.forEach(id => audio.stop(id, 0.2)); this.sumTp.delete(u); }
    else if (e.ev === 'upgrade') this.ev(GP, S.upgrade, { pos: this.p(u) });
  }
  private sumFrame() {
    if (!this.sumBuffs.length) return;
    const keep: typeof this.sumBuffs = [];
    for (const b of this.sumBuffs) { if (b.on()) keep.push(b); else if (b.u.alive) this.ev(GP, b.off, { pos: this.p(b.u) }); }
    this.sumBuffs = keep;
  }

  // ---------- 英雄语音（zh_CN） ----------
  private vo(u: Unit, key: string, o: { chance?: number; cd?: number; force?: boolean } = {}) {
    const c = u.def && CH[u.def.id]; const name = c?.voice[key]; if (!c || !name) return;
    const t = this.now(); if (!o.force && (this.voCd.get(u) ?? -99) > t) return;
    if (Math.random() > (o.chance ?? 1)) return;
    this.voCd.set(u, t + (o.cd ?? 5));
    // 2D 台词（移动 / 攻击指令）只有自己听得到，和原版一样；3D 台词按位置衰减
    const twoD = /2D/.test(name);
    if (twoD && u !== this.player) return;
    this.ev(c.vo, name, { bus: 'voice', pos: twoD ? undefined : this.p(u), maxDist: 3000 });
  }
  private onOrder(kind: 'move' | 'attack', key: string) {
    if (!this.active) return; const t = this.now();
    if (key === this.lastOrder || t < this.orderCd) { this.lastOrder = key; return; }
    this.lastOrder = key; this.orderCd = t + 7 + Math.random() * 5;
    this.vo(this.player, kind, { chance: 0.7, cd: 2 });
  }

  // ---------- 事件 ----------
  onEvent(e: GameEvent) {
    if (this.W) announcer.onEvent(e);
    if (!this.active) return;
    switch (e.t) {
      case 'summoner': this.sumCast(e); return; // M5.3b 惩戒命中 + gap B8 其余召唤师技能（gameplay 银行原版事件）
      case 'summonerFx': this.sumFx(e); return; // gap B8：雪球命中 / 落空、传送引导 / 到达 / 打断 / 升级
      case 'anim': {
        const u = e.u;
        if (u.kind === 'champion' && u.def) {
          const c = CH[u.def.id]; if (!c) return;
          if (e.clip === 'attack') { if (audio.limit('atk' + u.id, 1, 0.08)) this.ev(c.sfx, c.attack.cast, { pos: this.p(u) }); return; }
          this.lastCast.set(u, { slot: e.clip, t: this.now() });
          this.ev(c.sfx, c.slots[e.clip]?.cast, { pos: this.p(u) });
          this.vo(u, e.clip, { chance: u === this.player ? 0.75 : 0.35, cd: u === this.player ? 3 : 8 });
        } else if (u.kind === 'turret' && e.clip === 'attack' && u.target && !(turretSound.external && u.sub !== 'shrine') && !this.ownShrine(u)) {
          if (u.target.kind === 'champion') this.ev(BLD, 'Play_sfx_Env_TurretChampionBasicAttack_cast', { pos: this.p(u) });
        } else if (u.kind === 'monster' && e.clip === 'attack') {
          const T = this.now(); if ((this.monAggro.get(u) ?? -99) < T - 8) this.mon(u, 'aggro'); this.monAggro.set(u, T);
          if (audio.limit('mon' + u.id, 1, 0.15)) this.mon(u, 'cast');
        } else if (u.kind === 'minion' && e.clip === 'attack') {
          const m = MINION[u.sub]; if (!m || !audio.limit('mcast', 3, 0.3)) return;
          this.ev(MIN, `Play_sfx_HA_${SIDE(u)}Minion${m}BasicAttack_OnCast`, { pos: this.p(u), db: -3 });
        }
        return;
      }
      case 'death': {
        const u = e.u;
        if (u.kind === 'monster') { this.monAggro.delete(u); this.mon(u, 'death'); return; }
        if (u.kind === 'minion') { const d = MINION_DEATH[u.sub]; if (d && audio.limit('mdeath', 3, 0.3)) this.ev(MIN, d, { pos: this.p(u) }); return; }
        if (u.kind === 'champion') { this.vo(u, 'death', { force: true }); if (u === this.player) { this.ev(GP, 'Play_sfx_Death_Self', { bus: 'sfx' }); if (this.W?.classic) this.deadMusic(); } }
        else if (u.kind === 'turret') this.ev(MAPG, `Play_sfx_Env_Turret_map12_${SIDE(u)}Turret_break03`, { pos: this.p(u), maxDist: 8000 });
        else if (u.kind === 'inhibitor') this.ev(MAPG, `Play_sfx_Env_map12_${SIDE(u).toLowerCase()}_inhibitor_death_cast`, { pos: this.p(u), maxDist: 8000 });
        else if (u.kind === 'nexus') { this.ev(EOG, u.team === 100 ? 'Play_sfx_Env_Global_EoG_OrderNexus_death_oc' : 'Play_sfx_Env_Global_EoG_ChaosNexus_death_cast', { maxDist: 99999, offset: structSound.nexusOffset }); }
        return;
      }
      case 'spawn': if (e.u.kind === 'monster') this.mon(e.u, 'spawn', e.u, -3); return;
      case 'monsterKill': this.epicStinger(e); return;
      // gameplay2 B4：镀层（buildings 银行原版事件 Play_sfx_Env_Turret_Palisades_reward / _shutdown；触发时机推断：打掉一块 / 旧版 14:00 脱落）
      case 'plate': this.ev(BLD, 'Play_sfx_Env_Turret_Palisades_reward', { pos: this.p(e.u) }); return;
      case 'plateFall': for (const u of e.us) this.ev(BLD, 'Play_sfx_Env_Turret_Palisades_shutdown', { pos: this.p(u) }); return;
      // gameplay2 B5：远古龙处决（ENV_Map11_SRX_Elemental_Global_SFX 原版事件 ElderDragonMissile_hit；用在处决上是推断）；其余龙魂触发本机银行没有专门事件 → 静音
      case 'riftFx': if (e.ev === 'elderExec') this.ev(SRX, 'Play_sfx_Env_Map11_SRX_ElderDragonMissile_hit', { pos: [e.x, e.z] }); return;
      // gameplay2 B6：河蟹神龛出现（sru_crab 银行里的 Crab_ward_cast）；buffactivate 在拿移速时播
      case 'shrine': this.ev('sru_crab', 'Play_sfx_SRU_Crab_ward_cast', { pos: [e.x, e.z] }); return;
      case 'kill': if (e.killer?.kind === 'champion' && e.victim.kind === 'champion') this.vo(e.killer, 'kill', { chance: 0.8, cd: 3 }); return;
      case 'respawn': if (e.u === this.player) { this.ev(GP, 'Play_sfx_Respawn_respawn'); if (this.W?.classic) this.reviveMusic(); } return;
      case 'level': if (e.u === this.player) this.ev(GP, 'Play_sfx_levelup_levelup'); return;
      case 'end': {
        this.bgm.forEach(id => audio.stop(id, 2.5)); this.bgm = [];
        const win = e.winner === this.player.team; const rift = !!this.W?.classic;
        this.after(OUTRO_MUSIC_DELAY, () => {
          this.ev(EOG, win ? 'Play_sfx_Env_SRUAP_Victory_Banner' : 'Play_sfx_Evn_SRUAP_Defeat_Banner', { bus: 'sfx' }); announcer.end(win);
          this.bgm = rift ? this.music(win ? 'Play_mus_map11_phase_victory_base' : 'Play_mus_map11_phase_defeat_base', 0, 0, MUS11) : this.music(win ? 'mus_map12_victory' : 'mus_map12_defeat'); // A5b：峡谷用 map11.bin 默认 victoryMusicID / defeatMusicID
        });
        return;
      }
    }
  }
  private onDamage(src: Unit, t: Unit, isAttack: boolean) {
    if (!this.active) return;
    if (src.kind === 'champion' && src.def) {
      const c = CH[src.def.id]; if (!c) return;
      if (isAttack) { if (audio.limit('ah' + src.id, 1, 0.08)) this.ev(c.sfx, c.attack.hit, { pos: this.p(t) }); return; }
      const lc = this.lastCast.get(src); if (!lc || this.now() - lc.t > 4) return;
      if (audio.limit('sh' + src.id + lc.slot, 2, 0.2)) this.ev(c.sfx, c.slots[lc.slot]?.hit, { pos: this.p(t) });
    } else if (src.kind === 'turret' && isAttack && !(turretSound.external && src.sub !== 'shrine') && !this.ownShrine(src)) {
      this.ev(BLD, t.kind === 'champion' ? 'Play_sfx_Env_TurretChampionBasicAttack_hit' : 'Play_sfx_Env_TurretBasicAttack_hit', { pos: this.p(t) });
    } else if (src.kind === 'monster' && isAttack) {
      if (audio.limit('monh' + src.id, 1, 0.15)) this.mon(src, 'hit', t);
    } else if (src.kind === 'minion' && isAttack) {
      const m = MINION[src.sub]; if (!m || !audio.limit('mhit', 3, 0.3)) return;
      this.ev(MIN, `Play_sfx_HA_${SIDE(src)}Minion${m}BasicAttack_OnHit`, { pos: this.p(t), db: -3 });
    }
  }
  private onProjectile(p: Projectile) {
    if (!this.active) return; const u = p.owner;
    if (u.kind === 'champion' && u.def) {
      const c = CH[u.def.id]; if (!c) return;
      if (p.vfx && p.vfx === u.def.spells.basicAttack?.projectile && p.homing) { this.ev(c.sfx, c.attack.missile, { pos: this.p(u) }); return; }
      const lc = this.lastCast.get(u); if (lc && this.now() - lc.t < 2 && audio.limit('sm' + u.id + lc.slot, 1, 0.15)) this.ev(c.sfx, c.slots[lc.slot]?.missile, { pos: this.p(u) });
    } else if (u.kind === 'turret' && !(turretSound.external && u.sub !== 'shrine') && !this.ownShrine(u)) {
      this.ev(BLD, p.homing?.kind === 'champion' ? 'Play_sfx_Env_TurretChampionBasicAttack_missilelaunch' : 'Play_sfx_Env_TurretBasicAttack_missilelaunch', { pos: this.p(u) });
    } else if (u.kind === 'monster') {
      if (audio.limit('monm' + u.id, 1, 0.15)) this.mon(u, 'missile');
    } else if (u.kind === 'minion' && u.sub === 'siege' && u.team === 200 && audio.limit('msg', 2, 0.3)) {
      this.ev(MIN, 'Play_sfx_HA_ChaosMinionSiegeBasicAttack_OnMissileCast', { pos: this.p(u), db: -3 });
    }
  }
}
/** 结算：横幅出现时（gameApp 的 OUTRO.slowDur 真实秒之后）放胜负音乐 */
export let OUTRO_MUSIC_DELAY = 3.2;
export function setOutroMusicDelay(s: number) { OUTRO_MUSIC_DELAY = s; }
export const gameSound = new GameSound();
