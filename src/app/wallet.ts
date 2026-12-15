/**
 * 客户端钱包 / 存档（蓝色精萃、拥有的英雄和皮肤）。
 * 只存在 localStorage（键名见 config/store.json 的 key，默认 aram3d.wallet.v1），不联网。
 *
 * 过滤规则：没有存档，或 URL 带 ?seed= / ?capture= 时，视为全部拥有、无选定皮肤。
 * 存档只在正常进入大厅时创建（没有上述查询参数）。这样以前的录屏脚本（普遍带 capture=1，许多还带 seed=）不会被自动建档，拥有过滤也不会打乱对比。
 */
import cfg from '../../config/store.json';

export const WALLET_KEY = (cfg as StoreCfg).key ?? 'aram3d.wallet.v1';

export type TeamId = 100 | 200;

export interface MatchResult {
  winner: TeamId | null;
  time: number;
  playerWon: boolean;
  k: number;
  d: number;
  a: number;
}

export interface ChampShard { kind: 'champ'; cost: number; champ?: string }
export interface SkinShard { kind: 'skin'; champ: string; skin: number }
export type Shard = ChampShard | SkinShard;

export interface GrantLine {
  reason: 'xp' | 'level' | 'firstWin' | 'shard' | 'disenchant' | 'perGame' | 'other';
  be?: number;
  oe?: number;
  xp?: number;
  level?: number;
  shard?: Shard;
  note?: string;
}

export interface GrantSummary {
  skipped?: string;
  xpGained: number;
  beGained: number;
  oeGained: number;
  newLevel: number;
  lines: GrantLine[];
}

export interface WalletData {
  v: 1;
  be: number;
  oe: number;
  owned: string[];
  /** champId -> 已拥有的皮肤编号（0 = 默认皮肤，创建时自动拥有） */
  skins: Record<string, number[]>;
  /** champId -> 选用的皮肤编号 */
  selected: Record<string, number>;
  xp: number;
  level: number;
  firstWinAt: number | null;
  starter: string[];
  log: { at: number; lines: GrantLine[] }[];
  champShards: ChampShard[];
  skinShards: SkinShard[];
}

type StoreCfg = {
  key?: string;
  champions: { id: string; be: number }[];
  skins: { champ: string; id: number; rp: number; legacy: boolean; listed?: boolean; nameZh?: string | null }[];
  starterCount: number;
  pendingUser: {
    legacyShardDrop: { value: boolean; status: string };
    shardDropRate: { value: number | null; status: string };
    beAfter30: { value: number; status: string };
  };
  weekly: { count: number };
  xp: {
    minGameSec: number;
    winPerSec: number; winBase: number;
    lossPerSec: number; lossBase: number;
    xpToNext: Record<string, number>;
    xpCycleFrom50: number[];
  };
  milestones: Record<string, { be?: number; shards?: number[] }>;
  firstWin: { be: number; resetHours: number };
  disenchant: { champShardOfBe: Record<string, number>; unlockCostFactor: number };
  orangeEssence?: { upgradeSubtract: number; disenchantFactor: number; perGame?: { enabled: boolean; min?: number; max?: number; amount?: number | null } };
};

const C = cfg as StoreCfg;

export function allChampIds(): string[] {
  return C.champions.map(c => c.id);
}

export function priceOf(id: string): number {
  return C.champions.find(c => c.id === id)?.be ?? 0;
}

/** 截图 / 录屏 / 带种子：不建档、不过滤拥有。 */
export function isPassthrough(search = typeof location !== 'undefined' ? location.search : ''): boolean {
  const q = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  return q.has('seed') || q.has('capture');
}

export interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }

let mem: StorageLike | null = null;

/** 测试用：注入存储。传 null 则恢复真实 localStorage（若有）。 */
export function setWalletStorage(s: StorageLike | null) { mem = s; }

function store(): StorageLike | null {
  if (mem) return mem;
  try { if (typeof localStorage !== 'undefined') return localStorage; } catch { /* 无痕模式 */ }
  return null;
}

function migrate(raw: unknown): WalletData | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Partial<WalletData> & { v?: number };
  if (o.v !== 1) return null;
  const ids = new Set(allChampIds());
  const owned = Array.isArray(o.owned) ? o.owned.filter(id => ids.has(id)) : [];
  const skins: Record<string, number[]> = {};
  if (o.skins && typeof o.skins === 'object') {
    for (const [k, v] of Object.entries(o.skins)) {
      if (!ids.has(k) || !Array.isArray(v)) continue;
      skins[k] = [...new Set(v.map(n => +n).filter(n => n >= 0))];
    }
  }
  const selected: Record<string, number> = {};
  if (o.selected && typeof o.selected === 'object') {
    for (const [k, v] of Object.entries(o.selected)) {
      if (ids.has(k) && Number.isFinite(+v)) selected[k] = +v;
    }
  }
  return {
    v: 1,
    be: Math.max(0, Math.floor(Number(o.be) || 0)),
    oe: Math.max(0, Math.floor(Number(o.oe) || 0)),
    owned,
    skins,
    selected,
    xp: Math.max(0, Math.floor(Number(o.xp) || 0)),
    level: Math.max(1, Math.floor(Number(o.level) || 1)),
    firstWinAt: typeof o.firstWinAt === 'number' && o.firstWinAt > 0 ? o.firstWinAt : null,
    starter: Array.isArray(o.starter) ? o.starter.filter(id => ids.has(id)) : [],
    log: Array.isArray(o.log) ? o.log.slice(-200) : [],
    champShards: Array.isArray(o.champShards) ? o.champShards : [],
    skinShards: Array.isArray(o.skinShards) ? o.skinShards : [],
  };
}

export function load(): WalletData | null {
  const s = store(); if (!s) return null;
  try {
    const t = s.getItem(WALLET_KEY); if (!t) return null;
    return migrate(JSON.parse(t));
  } catch { return null; }
}

/**
 * 录屏脚本调用 ensure({ force: true }) 之后，本页把这份存档视为已启用。
 * 默认（没有 force）在 ?seed= / ?capture= 下即使本地有旧档也不启用，以免打乱以前的对比脚本。
 */
let forceActive = false;

export function save(data: WalletData): void {
  const s = store(); if (!s) return;
  try { s.setItem(WALLET_KEY, JSON.stringify(data)); } catch { /* 配额或无痕 */ }
}

export function clearSave(): void {
  forceActive = false;
  const s = store(); if (!s) return;
  try { s.removeItem(WALLET_KEY); } catch { /* 忽略 */ }
}

/** 有存档且当前不是 passthrough 模式，才按拥有过滤。force 测试存档例外。 */
export function hasActiveWallet(search?: string): boolean {
  if (forceActive && load() !== null) return true;
  return !isPassthrough(search) && load() !== null;
}

function independentRng(seed?: number): () => number {
  // 不使用 Math.random，避免和 ?seed= 覆盖的对局 rng 搅在一起。
  let a = (seed ?? (typeof crypto !== 'undefined' && 'getRandomValues' in crypto
    ? crypto.getRandomValues(new Uint32Array(1))[0]
    : Date.now())) >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickStarter(playable: string[], rng: () => number, n: number): string[] {
  const pool = [...new Set(playable.filter(id => allChampIds().includes(id)))].sort();
  const out: string[] = [];
  const rest = pool.slice();
  while (out.length < Math.min(n, rest.length)) {
    const i = Math.floor(rng() * rest.length);
    out.push(rest.splice(i, 1)[0]);
  }
  return out.sort();
}

export interface EnsureOpts {
  /** 录屏脚本建一个可重复的测试存档时用。默认遇到 ?seed= / ?capture= 不建档。 */
  force?: boolean;
  playable?: string[];
  rng?: () => number;
  search?: string;
}

function blank(starter: string[]): WalletData {
  const skins: Record<string, number[]> = {};
  for (const id of starter) skins[id] = [0];
  return {
    v: 1, be: 0, oe: 0, owned: [...starter], skins, selected: {},
    xp: 0, level: 1, firstWinAt: null, starter: [...starter], log: [],
    champShards: [], skinShards: [],
  };
}

/** 只在正常进大厅时建档。已有存档则原样返回。passthrough 且非 force 时返回 null、不写盘。 */
export function ensure(opts: EnsureOpts = {}): WalletData | null {
  const search = opts.search ?? (typeof location !== 'undefined' ? location.search : '');
  if (opts.force) forceActive = true;
  if (!opts.force && isPassthrough(search)) return null; // 有旧档也不在 seed/capture 下启用
  const existing = load();
  if (existing) return existing;
  const playable = opts.playable ?? allChampIds();
  const starter = pickStarter(playable, opts.rng ?? independentRng(), C.starterCount);
  const data = blank(starter);
  save(data);
  return data;
}

export function weeklyFree(playable?: string[], at = new Date()): string[] {
  const ids = [...new Set((playable ?? allChampIds()).filter(id => allChampIds().includes(id)))].sort();
  const n = C.weekly?.count ?? 3;
  if (ids.length === 0 || n <= 0) return [];
  const { year, week } = isoWeek(at);
  const rng = independentRng(year * 1000 + week);
  const rest = ids.slice();
  const out: string[] = [];
  while (out.length < Math.min(n, rest.length)) {
    const i = Math.floor(rng() * rest.length);
    out.push(rest.splice(i, 1)[0]);
  }
  return out.sort();
}

/** ISO 年 + 周号（周一起算）。只取决于本机日期，不对局随机。 */
export function isoWeek(d: Date): { year: number; week: number } {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const year = t.getUTCFullYear();
  const yearStart = new Date(Date.UTC(year, 0, 1));
  const week = Math.ceil((((t.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return { year, week };
}

/** 玩家可上场的英雄。passthrough 时返回全部 playable。有存档时 = 已拥有 ∪ 本周周免，再与 playable 求交。 */
export function availableIds(playable: string[], search?: string, at?: Date): string[] {
  const pool = playable.filter(id => allChampIds().includes(id));
  if (!hasActiveWallet(search)) return pool.slice();
  const data = load()!;
  const allow = new Set([...data.owned, ...weeklyFree(pool, at)]);
  return pool.filter(id => allow.has(id));
}

export function owned(search?: string): string[] {
  if (!hasActiveWallet(search)) return allChampIds().slice();
  return load()!.owned.slice();
}

export function owns(id: string, search?: string): boolean {
  if (!hasActiveWallet(search)) return true;
  return load()!.owned.includes(id);
}

export function selectedSkin(champId: string, search?: string): number | null {
  if (!hasActiveWallet(search)) return null;
  const data = load(); if (!data) return null;
  const n = data.selected[champId];
  return Number.isFinite(n) ? n : null;
}

export function unlock(champId: string, search?: string): { ok: boolean; reason?: string } {
  if (isPassthrough(search) && !hasActiveWallet(search)) return { ok: false, reason: 'passthrough' };
  const data = load(); if (!data) return { ok: false, reason: 'no-save' };
  if (!allChampIds().includes(champId)) return { ok: false, reason: 'unknown' };
  if (data.owned.includes(champId)) return { ok: false, reason: 'owned' };
  const price = priceOf(champId);
  if (data.be < price) return { ok: false, reason: 'not-enough' };
  data.be -= price;
  data.owned.push(champId);
  data.owned.sort();
  data.skins[champId] = [...new Set([...(data.skins[champId] ?? []), 0])];
  save(data);
  return { ok: true };
}

export function xpToNext(level: number): number {
  if (level < 50) {
    const v = C.xp.xpToNext[String(level)];
    return typeof v === 'number' ? v : C.xp.xpCycleFrom50[0];
  }
  const c = C.xp.xpCycleFrom50;
  return c[(level - 50) % c.length];
}

export function matchXp(result: MatchResult): number {
  if (result.time < C.xp.minGameSec) return 0;
  const { winPerSec, winBase, lossPerSec, lossBase } = C.xp;
  const raw = result.playerWon ? result.time * winPerSec + winBase : result.time * lossPerSec + lossBase;
  return Math.max(0, Math.round(raw));
}

function grantChampShards(data: WalletData, costs: number[], lines: GrantLine[]): void {
  const unowned = allChampIds().filter(id => !data.owned.includes(id));
  for (const cost of costs) {
    const same = unowned.filter(id => priceOf(id) === cost && !data.champShards.some(s => s.champ === id));
    const pickFrom = same.length ? same : unowned.filter(id => !data.champShards.some(s => s.champ === id));
    if (pickFrom.length) {
      const champ = pickFrom[Math.floor(independentRng()() * pickFrom.length)];
      const shard: ChampShard = { kind: 'champ', cost, champ };
      data.champShards.push(shard);
      lines.push({ reason: 'shard', shard, note: `升级奖励：${cost} 档英雄碎片` });
    } else {
      const be = (C.disenchant.champShardOfBe as Record<string, number>)[String(cost)] ?? Math.round(cost * 0.4);
      data.be += be;
      lines.push({ reason: 'disenchant', be, note: `该档没有未拥有英雄，按分解值发放 ${be}` });
    }
  }
}

function droppableSkinPool(data: WalletData): { champ: string; id: number }[] {
  const allowLegacy = !!C.pendingUser.legacyShardDrop.value;
  return C.skins.filter(s => {
    if (s.legacy && !allowLegacy) return false;
    if ((data.skins[s.champ] ?? []).includes(s.id)) return false;
    if (data.skinShards.some(x => x.champ === s.champ && x.skin === s.id)) return false;
    return true;
  }).map(s => ({ champ: s.champ, id: s.id }));
}

export function droppableSkins(search?: string): SkinRow[] {
  if (!hasActiveWallet(search)) return [];
  const data = load(); if (!data) return [];
  const ids = new Set(droppableSkinPool(data).map(s => `${s.champ}:${s.id}`));
  return allSkinRows().filter(s => ids.has(`${s.champ}:${s.id}`));
}

function tryDropSkinShard(data: WalletData, rng: () => number, lines: GrantLine[]): void {
  const pool = droppableSkinPool(data);
  if (!pool.length) {
    lines.push({ reason: 'other', note: '皮肤碎片奖池为空（已拥有或仅剩限定），本局不掉' });
    return;
  }
  const pick = pool[Math.floor(rng() * pool.length)];
  const shard: SkinShard = { kind: 'skin', champ: pick.champ, skin: pick.id };
  data.skinShards.push(shard);
  lines.push({ reason: 'shard', shard, note: '对局掉落皮肤碎片（非原版近似掉率）' });
}

/** 用独立随机数取闭区间整数。不用对局模拟的 rng，避免同种子哈希被商店发放改掉。 */
function rollInclusive(rng: () => number, min: number, max: number): number {
  const lo = Math.min(Math.floor(min), Math.floor(max));
  const hi = Math.max(Math.floor(min), Math.floor(max));
  return lo + Math.floor(rng() * (hi - lo + 1));
}

/**
 * 方案 A：对局结束发放。不满 7 分钟不发。
 * 皮肤碎片：按 pendingUser.shardDropRate（非原版近似值）独立掷骰；10 款限定皮肤不进奖池。
 * 橙色精萃：perGame.enabled 时随机发放 min–max（含两端；非原版，用户 2026-11-23 确认），胜负都发。
 * 30 级以后不再按等级发精萃（beAfter30 已确认为 0，照原版）。
 * 随机数只用 opts.rng 或 independentRng，绝不调用对局模拟的 rng。
 */
export function grant(result: MatchResult, opts: { now?: number; search?: string; rng?: () => number } = {}): GrantSummary {
  const empty: GrantSummary = { xpGained: 0, beGained: 0, oeGained: 0, newLevel: load()?.level ?? 1, lines: [] };
  if (!hasActiveWallet(opts.search)) return { ...empty, skipped: 'passthrough-or-no-save' };
  const data = load()!;
  const now = opts.now ?? Date.now();
  const lines: GrantLine[] = [];
  if (result.time < C.xp.minGameSec) {
    const sum = { skipped: 'too-short', xpGained: 0, beGained: 0, oeGained: 0, newLevel: data.level, lines };
    return sum;
  }
  const xpGained = matchXp(result);
  data.xp += xpGained;
  lines.push({ reason: 'xp', xp: xpGained });
  while (data.xp >= xpToNext(data.level)) {
    data.xp -= xpToNext(data.level);
    data.level += 1;
    const ms = C.milestones[String(data.level)];
    let be = data.level > 30 ? (C.pendingUser.beAfter30.value ?? 0) : (ms?.be ?? 0);
    if (be) { data.be += be; lines.push({ reason: 'level', level: data.level, be }); }
    else lines.push({ reason: 'level', level: data.level, be: 0 });
    if (ms?.shards?.length) grantChampShards(data, ms.shards, lines);
  }
  const fw = C.firstWin;
  const resetMs = (fw.resetHours ?? 20) * 3600 * 1000;
  if (result.playerWon && fw.be > 0 && (data.firstWinAt === null || now - data.firstWinAt >= resetMs)) {
    data.be += fw.be;
    data.firstWinAt = now;
    lines.push({ reason: 'firstWin', be: fw.be });
  }
  const pg = C.orangeEssence?.perGame;
  const rate = C.pendingUser.shardDropRate.value;
  const needRng = (typeof rate === 'number' && rate > 0) || !!pg?.enabled;
  const rng = needRng ? (opts.rng ?? independentRng()) : () => 0;
  if (typeof rate === 'number' && rate > 0) {
    if (rng() < rate) tryDropSkinShard(data, rng, lines);
  }
  if (pg?.enabled) {
    const min = pg.min, max = pg.max;
    if (typeof min === 'number' && typeof max === 'number' && Number.isFinite(min) && Number.isFinite(max)) {
      const oe = rollInclusive(rng, min, max);
      if (oe > 0) {
        data.oe += oe;
        lines.push({ reason: 'perGame', oe, note: '对局结束发放橙色精萃（非原版，用户 2026-11-23 确认）' });
      }
    }
  }
  const beGained = lines.reduce((s, l) => s + (l.be ?? 0), 0);
  const oeGained = lines.reduce((s, l) => s + (l.oe ?? 0), 0);
  data.log.push({ at: now, lines });
  if (data.log.length > 200) data.log.splice(0, data.log.length - 200);
  save(data);
  return { xpGained, beGained, oeGained, newLevel: data.level, lines };
}

export function lastGrant(): { at: number; lines: GrantLine[] } | null {
  const data = load(); if (!data || !data.log.length) return null;
  return data.log[data.log.length - 1];
}

export function peek(): WalletData | null { return load(); }

export type SkinRow = { champ: string; id: number; rp: number; legacy: boolean; listed?: boolean; nameZh?: string | null };

export function allSkinRows(): SkinRow[] { return (C.skins ?? []) as SkinRow[]; }
export function listedSkinRows(): SkinRow[] { return allSkinRows().filter(s => s.listed !== false && !s.legacy); }
export function skinRow(champ: string, id: number): SkinRow | undefined { return allSkinRows().find(s => s.champ === champ && s.id === id); }
export function skinName(champ: string, id: number): string {
  if (id === 0) return '默认皮肤';
  const r = skinRow(champ, id);
  return r?.nameZh || `${champ} 皮肤 ${id}`;
}

/** 升级费用 = RP − 300。出处：Wiki《Hextech Crafting》，非 wad。 */
export function upgradeCost(rp: number): number {
  const sub = C.orangeEssence?.upgradeSubtract ?? 300;
  return Math.max(0, rp - sub);
}
/** 分解得 RP 的 20% 橙色精萃（四舍五入到整数）。出处同上。 */
export function disenchantOeOf(rp: number): number {
  const f = C.orangeEssence?.disenchantFactor ?? 0.2;
  return Math.max(0, Math.round(rp * f));
}

export function ownsSkin(champ: string, skin: number, search?: string): boolean {
  if (!hasActiveWallet(search)) return true;
  const data = load(); if (!data) return false;
  if (skin === 0) return data.owned.includes(champ) || !!(data.skins[champ]?.includes(0));
  return !!(data.skins[champ]?.includes(skin));
}

export function upgradeShard(champ: string, skin: number, search?: string): { ok: boolean; reason?: string; oe?: number } {
  if (isPassthrough(search) && !hasActiveWallet(search)) return { ok: false, reason: 'passthrough' };
  const data = load(); if (!data) return { ok: false, reason: 'no-save' };
  const row = skinRow(champ, skin);
  if (!row) return { ok: false, reason: 'unknown' };
  const i = data.skinShards.findIndex(s => s.champ === champ && s.skin === skin);
  if (i < 0) return { ok: false, reason: 'no-shard' };
  if (ownsSkin(champ, skin, search) && (data.skins[champ] ?? []).includes(skin)) return { ok: false, reason: 'owned' };
  const cost = upgradeCost(row.rp);
  if (data.oe < cost) return { ok: false, reason: 'not-enough', oe: cost };
  data.oe -= cost;
  data.skinShards.splice(i, 1);
  data.skins[champ] = [...new Set([...(data.skins[champ] ?? []), 0, skin])];
  if (data.selected[champ] == null) data.selected[champ] = skin;
  save(data);
  return { ok: true, oe: cost };
}

export function disenchantShard(champ: string, skin: number, search?: string): { ok: boolean; reason?: string; oe?: number } {
  if (isPassthrough(search) && !hasActiveWallet(search)) return { ok: false, reason: 'passthrough' };
  const data = load(); if (!data) return { ok: false, reason: 'no-save' };
  const row = skinRow(champ, skin);
  if (!row) return { ok: false, reason: 'unknown' };
  const i = data.skinShards.findIndex(s => s.champ === champ && s.skin === skin);
  if (i < 0) return { ok: false, reason: 'no-shard' };
  const oe = disenchantOeOf(row.rp);
  data.oe += oe;
  data.skinShards.splice(i, 1);
  save(data);
  return { ok: true, oe };
}

export function selectSkin(champ: string, skin: number, search?: string): { ok: boolean; reason?: string } {
  if (isPassthrough(search) && !hasActiveWallet(search)) return { ok: false, reason: 'passthrough' };
  const data = load(); if (!data) return { ok: false, reason: 'no-save' };
  if (!ownsSkin(champ, skin, search) && !(skin === 0 && data.owned.includes(champ))) return { ok: false, reason: 'not-owned' };
  if (skin !== 0 && !skinRow(champ, skin)) return { ok: false, reason: 'unknown' };
  data.selected[champ] = skin;
  if (skin === 0) data.skins[champ] = [...new Set([...(data.skins[champ] ?? []), 0])];
  save(data);
  return { ok: true };
}

