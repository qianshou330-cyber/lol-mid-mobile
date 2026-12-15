import * as THREE from 'three';
import type { StructureVfx, Attachment } from './vfx/runtime';
import type { Unit, World } from '../game/sim/world';

/**
 * M5.3c 峡谷野怪特效（只读模拟状态，不改伤害 / 野区逻辑）：
 *   男爵光环：SRX_Buf_Baron + Child；给了 monster/baron 的存活英雄。
 *   元素亚龙层数：SRX_Drake_Buf_{Infernal,Ocean,Mountain,Cloud}；海克斯 / 炼金本包没有 Drake_Buf。
 *   龙魂：海克斯 / 炼金有持久 Soul_Buff；炼金获得时再播一次 Soul_Persistent（+ Child）。
 *         经典四系在本包 map11.bin 里没有持久 Soul_Buff，沿用对应 Drake_Buf 图标。
 *   远古龙：Flames_Buff 持久；Activation_Buff 在获得时播一次。Burn（对受害者 DoT）本批不做。
 *   峡谷先锋（map11 Shared/Particles）：引导召唤 SRU_RiftHerald_Summon_Channel；
 *         冲撞 SRT_2024_RiftHerald_SledDash / SledImpact（SledBeam / SledAbsorb 一并发出，时点为推断：模拟冲撞是瞬间结算）。
 *         先锋之眼持有者：旧 troybin（DATA.wad 哈希表有路径、无文件）改为挂 cdragon/shared 的现代
 *         SRU_RiftHerald_Buff_Ready（拿到时一次性）和 SRU_RiftHerald_Constant_Buff（持有期间持续）。
 *         来源见 tools/convert/vfx_jungle.py 头注释。红/蓝 buff 仍用旧格式 troybin，不改。
 *         SRT_2024_RiftHerald_Shield 本包有定义，模拟没有护盾状态，不挂。
 *   虚空幼虫 / 巢虫：按敌方队伍的 grubs 层数，把 SRT_2024_Horde_DoT_{Tar,InhibTar,NexusTar}_1..5
 *         挂到对应建筑上（6 层仍用 _5，本包没有 _6）。Horde_Shield / Horde_Summoner_Cas 本包有定义，
 *         模拟没有护盾或虚空螨施法事件，本批不挂。
 *   男爵死亡：SRU_Baron_Base_Death + Death_child（角色 skin0.bin，不在 map11 Particles/Default）。
 *   旧格式 troybin（DATA.wad，用户已批准）：小兵男爵光环 meleemin_shield + minionlines（半径与模拟 baronAura=900 相同，只读）；
 *         红/蓝 buff 持有者身上 sru_junglebuff_redbuff_health / bluebuff_mana。
 *         SRU_Baron_death_sound.troybin 只是 Play_sfx_SRU_Baron_death_cast 的声音引用，上一批已播，不重复挂。
 */
const P = 'Maps/Shipping/Map11/Particles/Default/';
const S = 'Shared/Particles/';
const DRAKE: Record<string, string> = {
  fire: P + 'SRX_Drake_Buf_Infernal',
  water: P + 'SRX_Drake_Buf_Ocean',
  earth: P + 'SRX_Drake_Buf_Mountain',
  air: P + 'SRX_Drake_Buf_Cloud',
};
const BARON = [P + 'SRX_Buf_Baron', P + 'SRX_Buf_Baron_Child'];
const ELDER = P + 'SRX_Elder_Drake_Flames_Buff';
const ELDER_ON = P + 'SRX_Elder_Drake_Activation_Buff';
const SOUL_HEX = P + 'SRE_Dragon_Hextech_Soul_Buff';
const SOUL_CHEM = P + 'SRE_Dragon_ChemTech_Soul_Buff';
const SOUL_CHEM_ON = [P + 'SRE_Dragon_ChemTech_Soul_Persistent', P + 'SRE_Dragon_Chemtech_Soul_Persistent_Child'];

const HERALD_SUMMON = S + 'SRU_RiftHerald_Summon_Channel';
const HERALD_READY = S + 'SRU_RiftHerald_Buff_Ready';     // 拿到先锋之眼时一次性
const HERALD_HOLD = S + 'SRU_RiftHerald_Constant_Buff';   // 持有期间持续（地上触须）
const HERALD_DASH = S + 'SRT_2024_RiftHerald_SledDash';
const HERALD_IMPACT = S + 'SRT_2024_RiftHerald_SledImpact';
const HERALD_BEAM = S + 'SRT_2024_RiftHerald_SledBeam';   // 推断：与冲撞同时播
const HERALD_ABSORB = S + 'SRT_2024_RiftHerald_SledAbsorb'; // 推断：与冲撞同时播
const BARON_DEATH = [
  'Characters/SRU_Baron/Skins/Skin0/Particles/SRU_Baron_Base_Death',
  'Characters/SRU_Baron/Skins/Skin0/Particles/SRU_Baron_Base_Death_child',
];
const DOT: Record<'turret' | 'inhibitor' | 'nexus', string[]> = {
  turret: [1, 2, 3, 4, 5].map(n => S + `SRT_2024_Horde_DoT_Tar_${n}`),
  inhibitor: [1, 2, 3, 4, 5].map(n => S + `SRT_2024_Horde_DoT_InhibTar_${n}`),
  nexus: [1, 2, 3, 4, 5].map(n => S + `SRT_2024_Horde_DoT_NexusTar_${n}`),
};

// 旧格式 troybin（DATA.wad）。路径与转换器 tools/convert/vfx_troybin.py 的 PATH_PREFIX 一致。
const L = 'DATA/Particles/';
const MINION_BARON = [L + 'sru_junglebuff_baron_meleemin_shield', L + 'sru_junglebuff_baron_minionlines'];
const RED_BODY = L + 'sru_junglebuff_redbuff_health';
const BLUE_BODY = L + 'sru_junglebuff_bluebuff_mana';
/** 与 BARON_WIKI.aura 相同（gameplay1 R1：900 → 1450，Wiki），只读复制，不改模拟。 */
const BARON_AURA = 1450;

function lcg(seed: number) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
// r3_aram_alloc：循环版（原 buffs.some(闭包)，每个英雄每帧调 4~5 次）；结果相同
const hasMonster = (u: Unit, ty: string) => { const bs = u.buffs; for (let i = 0; i < bs.length; i++) { const b = bs[i]; if (b.kind === 'monster' && b.data?.type === ty) return true; } return false; };
const NO_PATHS: string[] = []; // 只读共享空数组（wantedMinionBaron 对绝大多数单位返回它）
const WANT = { persist: [] as string[], oneshot: [] as string[] }; // wanted() 复用的结果缓冲：调用方只在取到结果后立即遍历 / includes，期间不再调用 wanted
const structKind = (u: Unit): 'turret' | 'inhibitor' | 'nexus' | null =>
  u.kind === 'nexus' ? 'nexus' : u.kind === 'inhibitor' ? 'inhibitor' : u.kind === 'turret' ? 'turret' : null;

type Slot = { att: Attachment; path: string; persist: boolean };

export class JungleAura {
  rand = lcg(0xba20d1);
  ready: Promise<void>;
  log: { t: number; u: number; system: string; ev: string }[] = [];
  private slots = new Map<string, Slot>();
  private seen = new Set<string>(); // 已播过的一次性（获得男爵/龙魂/远古时）
  private live = new Set<string>(); // update 内的「本帧应存在的持续光环」，成员复用（每帧 clear）
  private logAt = 0; // 已处理到的 jungle.log 下标
  private alpha = 1;
  /** 单位蒙皮网格（海克斯龙魂等 Avatar 叠层） */
  skinOf?: (u: Unit) => THREE.SkinnedMesh | null;
  constructor(public svfx: StructureVfx, public ground: (x: number, z: number) => number) {
    this.ready = svfx.preloadPack('jungle').then(() => undefined);
  }
  private note(u: Unit | { id: number }, system: string, ev: string) {
    this.log.push({ t: performance.now() / 1000, u: u.id, system, ev });
    if (this.log.length > 300) this.log.splice(0, 80);
  }
  private target(u: Unit, allowDead = false) {
    const ground = this.ground;
    const getA = () => this.alpha;
    return {
      pos: (out: THREE.Vector3) => {
        if (!allowDead && !u.alive) return false;
        const a = getA(); const x = u.px + (u.x - u.px) * a, z = u.pz + (u.z - u.pz) * a;
        out.set(x, ground(x, z), z); return true;
      },
      yaw: () => u.face,
      skinned: () => this.skinOf?.(u) ?? null,
    };
  }
  /** 钉在世界坐标，不随单位死亡结束（死亡粒子 / 冲撞命中） */
  private pin(x: number, z: number, yaw?: number) {
    const y = this.ground(x, z);
    return { pos: (out: THREE.Vector3) => { out.set(x, y, z); return true; }, yaw: yaw != null ? () => yaw : undefined };
  }
  private attachTo(target: { pos: (out: THREE.Vector3) => boolean; yaw?: () => number }, path: string, persist: boolean, key: string, who: Unit | { id: number }): boolean {
    const cur = this.slots.get(key);
    if (cur && !cur.att.done) return true;
    const att = this.svfx.attach(path, target, {
      noRotate: true, rand: this.rand, ground: this.ground,
      untilStopped: persist, end: persist ? 'fade' : 'stop', fadeOut: persist ? 0.4 : undefined,
    });
    if (!att) { this.note(who, path, 'fail'); return false; }
    this.slots.set(key, { att, path, persist }); this.note(who, path, persist ? 'attach' : 'oneshot');
    return true;
  }
  private attach(u: Unit, path: string, persist: boolean): boolean {
    return this.attachTo(this.target(u), path, persist, `${u.id}|${path}`, u);
  }
  private drop(key: string, fade: boolean) {
    const s = this.slots.get(key); if (!s) return;
    if (fade && s.persist) s.att.fadeOut(0.4); else s.att.stop();
    this.slots.delete(key);
  }
  private wanted(W: World, u: Unit): { persist: string[]; oneshot: string[] } {
    const persist = WANT.persist, oneshot = WANT.oneshot; persist.length = 0; oneshot.length = 0; // r3_aram_alloc：复用缓冲，不再每英雄每帧建 2 个数组 + 1 个对象
    if (hasMonster(u, 'baron')) for (let i = 0; i < BARON.length; i++) persist.push(BARON[i]);
    if (hasMonster(u, 'red')) persist.push(RED_BODY);
    if (hasMonster(u, 'blue')) persist.push(BLUE_BODY);
    if (hasMonster(u, 'elder')) { persist.push(ELDER); oneshot.push(ELDER_ON); }
    // 只读 ai.heraldEye（到期时刻），不改模拟。到期或放出后 wanted 不再包含，persist 会 fade。
    if ((u.ai?.heraldEye ?? 0) > W.time) { persist.push(HERALD_HOLD); oneshot.push(HERALD_READY); }
    const J = W.jungle; if (!J) return WANT;
    const seen = new Set<string>();
    for (const ty of J.dragons[u.team] ?? []) {
      if (ty === 'elder' || seen.has(ty)) continue; seen.add(ty);
      const p = DRAKE[ty]; if (p) persist.push(p);
    }
    const soul = J.soul[u.team];
    if (soul === 'hextech') persist.push(SOUL_HEX);
    if (soul === 'chemtech') { persist.push(SOUL_CHEM); oneshot.push(...SOUL_CHEM_ON); }
    return WANT;
  }
  /** 敌方建筑上的巢虫层数视觉：蓝方层数挂红方建筑，反之亦然。 */
  /** 友方小兵在持有男爵 buff 的友方英雄 900 范围内：挂旧格式身上光环（只读，对位 jungle.baronNear）。 */
  private wantedMinionBaron(W: World, u: Unit): string[] {
    if (u.kind !== 'minion' || !u.alive) return NO_PATHS;
    const r2 = BARON_AURA * BARON_AURA; const us = W.units;
    for (let i = 0; i < us.length; i++) { // 原 units.some(闭包)：同条件、同顺序，找到第一个就返回
      const o = us[i];
      if (o.kind !== 'champion' || !o.alive || o.team !== u.team || !hasMonster(o, 'baron')) continue;
      const dx = o.x - u.x, dz = o.z - u.z; if (dx * dx + dz * dz < r2) return MINION_BARON;
    }
    return NO_PATHS;
  }
  private wantedDot(W: World, u: Unit): string | null {
    const k = structKind(u); if (!k || !u.alive) return null;
    const J = W.jungle; if (!J) return null;
    const foe = u.team === 100 ? 200 : 100;
    const g = J.grubs[foe as 100 | 200] ?? 0;
    if (g <= 0) return null;
    return DOT[k][Math.min(g, 5) - 1] ?? null;
  }
  private drainLog(W: World) {
    const J = W.jungle; if (!J) return;
    const rows = J.log;
    if (this.logAt > rows.length) this.logAt = 0;
    for (; this.logAt < rows.length; this.logAt++) {
      const e = rows[this.logAt];
      if (e.ev === 'herald_summon') this.onHeraldSummon(W, e);
      else if (e.ev === 'herald_charge') this.onHeraldCharge(W, e);
      else if (e.ev === 'baron') this.onBaronDeath(W);
    }
  }
  private onHeraldSummon(W: World, e: { t?: number; team?: number; who?: string; camp?: string }) {
    const team = e.team;
    const h = [...(W.jungle?.heralds ?? [])].reverse().find(u => u.team === team) ||
      W.units.find(u => u.sub === 'sru_riftherald_mercenary' && u.team === team);
    const owner = W.units.find(u => u.kind === 'champion' && u.name === e.who && (team == null || u.team === team));
    const at = h || owner;
    if (!at) { this.note({ id: -1 }, HERALD_SUMMON, 'fail-no-unit'); return; }
    this.attachTo(this.pin(at.x, at.z, at.face), HERALD_SUMMON, false, `summon|${at.id}|${e.t ?? W.time}|${HERALD_SUMMON}`, at);
  }
  private onHeraldCharge(W: World, e: { t?: number; team?: number; camp?: string }) {
    const h = (W.jungle?.heralds ?? []).find(u => u.team === e.team && u.ai?.charged) ||
      (W.jungle?.heralds ?? []).find(u => u.team === e.team);
    const tur: Unit | undefined = h?.ai?.turret || W.units.find(u => u.isStructure && u.name === e.camp);
    if (h) {
      // Dash 跟先锋；Beam / Absorb 钉在冲撞瞬间（模拟没有蓄力窗，推断）
      this.attachTo(this.target(h, true), HERALD_DASH, false, `dash|${h.id}|${W.time}|${HERALD_DASH}`, h);
      this.attachTo(this.pin(h.x, h.z, h.face), HERALD_BEAM, false, `beam|${h.id}|${W.time}|${HERALD_BEAM}`, h);
      this.attachTo(this.pin(h.x, h.z, h.face), HERALD_ABSORB, false, `abs|${h.id}|${W.time}|${HERALD_ABSORB}`, h);
    }
    if (tur) {
      this.attachTo(this.pin(tur.x, tur.z, tur.face), HERALD_IMPACT, false, `imp|${tur.id}|${W.time}|${HERALD_IMPACT}`, tur);
    }
    if (!h && !tur) this.note({ id: -1 }, HERALD_IMPACT, 'fail-no-unit');
  }
  private onBaronDeath(W: World) {
    const c = W.jungle?.camps.find(c => c.def.kind === 'baron');
    const u = (c?.units ?? []).slice().reverse()[0] || W.units.find(x => (x.sub === 'sru_baron' || x.name === '纳什男爵'));
    if (!u) { this.note({ id: -1 }, BARON_DEATH[0], 'fail-no-unit'); return; }
    const t = this.pin(u.x, u.z, u.face);
    for (const path of BARON_DEATH) {
      this.attachTo(t, path, false, `bdeath|${u.id}|${W.time}|${path}`, u);
    }
  }
  update(W: World | null, alpha: number) {
    this.alpha = alpha;
    if (!W) return;
    this.drainLog(W);
    const live = this.live; live.clear();
    for (const u of W.units) {
      if (u.kind === 'champion') {
        if (!u.alive) continue;
        const w = this.wanted(W, u);
        for (const path of w.persist) { const key = `${u.id}|${path}`; live.add(key); this.attach(u, path, true); }
        for (const path of w.oneshot) {
          const mark = `${u.id}|once|${path}`;
          if (this.seen.has(mark)) continue;
          if (this.attach(u, path, false)) this.seen.add(mark);
        }
        continue;
      }
      for (const path of this.wantedMinionBaron(W, u)) {
        const key = `${u.id}|${path}`; live.add(key); this.attach(u, path, true);
      }
      const dot = this.wantedDot(W, u);
      if (dot) { const key = `${u.id}|${dot}`; live.add(key); this.attach(u, dot, true); }
    }
    if (this.slots.size) for (const [key, s] of this.slots) { // 直接遍历（Map 遍历中删当前项是安全的；循环内不会新增项），不再 [...keys()] 拷贝
      if (s.att.done) { this.slots.delete(key); continue; }
      if (s.persist && !live.has(key)) this.drop(key, true);
    }
    // 对应光环没了（死亡 / 到期 / 丢魂）后，下次再获得时重播一次性
    if (this.seen.size) for (const mark of this.seen) { // 同上：Set 遍历中删当前项安全
      const id = Number(mark.split('|')[0]);
      const path = mark.slice(mark.indexOf('|once|') + 6);
      const u = W.units.find(x => x.id === id && x.kind === 'champion');
      if (!u) { this.seen.delete(mark); continue; }
      if (!this.wanted(W, u).oneshot.includes(path)) this.seen.delete(mark);
    }
  }
  clear() {
    for (const s of this.slots.values()) s.att.stop();
    this.slots.clear(); this.seen.clear(); this.logAt = 0;
  }
  /** 调试：当前挂着的光环 / 特效数 */
  get count() { return [...this.slots.values()].filter(s => !s.att.done).length; }
}
