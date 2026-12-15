// 动画图（animationGraphData 的 mClipDataMap）解析：逻辑动作 → 一个 .anm 文件。
// v2（heroes20）：按 clip 类型选「最标准」的一条，规则写在 docs/04_英雄20.md：
//   Atomic → 直接取文件
//   Sequencer → 先取名字以父 clip 名开头、且不是过渡段(In/Enter/Out/To...)的那段；没有时：动作取第一段，循环(idle/run)取最后一段
//   ConditionBool → 先走 False 分支（常态；True 多是 Q 增益/回城加速等特殊状态）
//   Parametric / ConditionFloat → 取参数最接近 0 的那段（正前方）
//   Selector → 概率最高的一段（并列取第一个）
//   Parallel → 取没有 mMaskDataName 的全身段（武器/手臂/上半身遮罩叠加层不取），并列时取骨骼轨道多的
//   Sequencer 里动作先取非过渡段（Teemo R：Spell4_In→主段→收招，取主段）
// 候选名找不到时，按前缀（Spell1… / Attack1…）找非过渡段、名字最短的；再不行就试哈希过的常见名；最后才接受过渡段。
import type { LogicalClip } from '../../src/assets/model';

export type Graph = Record<string, any>;
export interface Resolved { clip: string; file: string; how: string; masked?: boolean }
const TRANSITION = /(^|_)(to|in|out|exit|enter|winddown|windup|wndup|leadout|homeguard|haste|fast|slow)(_|$|idle|run)|to_?idle|to_?run|_in$|runin/i;

export function fnv1a(s: string) { let h = 0x811c9dc5; for (const c of s.toLowerCase()) { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h >>> 0; }
export function clipKey(g: Graph, name: string): string | null {
  if (g[name]) return name;
  const lk = Object.keys(g).find(k => k.toLowerCase() === name.toLowerCase()); if (lk) return lk;
  const hk = `{${fnv1a(name).toString(16).padStart(8, '0')}}`; return g[hk] ? hk : null;
}
const LOOP = new Set<LogicalClip>(['idle', 'run']);

export function resolveClip(g: Graph, name: string, role: LogicalClip, tracks: (file: string) => number, depth = 0): Resolved | null {
  const k = clipKey(g, name); if (!k || depth > 8) return null;
  const c = g[k]; const t = c?.__type as string | undefined;
  const file = c?.mAnimationResourceData?.mAnimationFilePath;
  if (file) return { clip: k, file: String(file).toLowerCase(), how: 'atomic', masked: !!c.mMaskDataName };
  const sub = (n: string, how: string) => { const x = resolveClip(g, n, role, tracks, depth + 1); return x ? { clip: `${k}→${x.clip}`, file: x.file, how: `${how}>${x.how}`, masked: x.masked } : null; };
  const first = (names: string[], how: string) => { for (const n of names) { const x = sub(n, how); if (x) return x; } return null; };
  if (t === 'SequencerClipData') {
    const list: string[] = c.mClipNameList ?? [];
    const base = k.replace(/^\{.*\}$/, '').toLowerCase();
    const named = base ? list.filter(n => n.toLowerCase() !== base && n.toLowerCase().startsWith(base.replace(/\d+$/, '')) && !TRANSITION.test(n)) : [];
    // 动作：先取非过渡段（哈希名不知道原名，按非过渡处理），再按原顺序；循环：倒序（最后一段是循环段）
    const order = LOOP.has(role) ? [...list].reverse() : [...list.filter(n => !TRANSITION.test(n)), ...list.filter(n => TRANSITION.test(n))];
    return first([...named, ...order], 'seq');
  }
  if (t === 'ConditionBoolClipData') return first([c.mFalseConditionClipName, c.mTrueConditionClipName].filter(Boolean), 'cond');
  if (t === 'ParametricClipData' || t === 'ConditionFloatClipData') {
    const pairs: any[] = c.mParametricPairDataList ?? c.mConditionFloatPairDataList ?? [];
    const sorted = [...pairs].sort((a, b) => Math.abs(a.mValue ?? 0) - Math.abs(b.mValue ?? 0));
    return first(sorted.map(p => p.mClipName).filter(Boolean), 'param');
  }
  if (t === 'SelectorClipData') {
    const pairs: any[] = c.mSelectorPairDataList ?? [];
    const sorted = [...pairs].map((p, i) => ({ p, i })).sort((a, b) => (b.p.mProbability ?? 0) - (a.p.mProbability ?? 0) || a.i - b.i);
    return first(sorted.map(x => x.p.mClipName).filter(Boolean), 'select');
  }
  if (t === 'ParallelClipData') {
    const outs = (c.mClipNameList ?? []).map((n: string) => sub(n, 'parallel')).filter(Boolean) as Resolved[];
    outs.sort((a, b) => Number(!!a.masked) - Number(!!b.masked) || tracks(b.file) - tracks(a.file)); // 没有遮罩（全身 Default 轨）的优先
    return outs[0] ?? null;
  }
  // 其他类型：按出现顺序取第一个可解析的引用
  const refs: string[] = [];
  const walk = (o: any) => { if (typeof o === 'string') { const kk = clipKey(g, o); if (kk && kk !== k) refs.push(o); } else if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') Object.values(o).forEach(walk); };
  walk(c);
  return first(refs, t ?? '?');
}

export const CANDIDATES: Record<LogicalClip, string[]> = {
  idle: ['Idle1', 'Idle', 'Idle_Base', 'Idle01'], run: ['Run', 'Run_Normal', 'Run_Base', 'Run1'], attack: ['Attack1', 'Attack1a', 'Attack1_BASE', 'Attack', 'AttackSelector'],
  Q: ['Spell1'], W: ['Spell2'], E: ['Spell3_Generic', 'Spell3'], R: ['Spell4'], death: ['Death', 'Death_Base'], spawn: [], recall: [], recall_loop: [],
};
const PREFIX: Record<LogicalClip, RegExp> = { idle: /^idle/i, run: /^run/i, attack: /^attack1?/i, Q: /^spell1(?!\d)/i, W: /^spell2(?!\d)/i, E: /^spell3(?!\d)/i, R: /^spell4(?!\d)/i, death: /^death/i, spawn: /^spawn$/i, recall: /^recall$/i, recall_loop: /^recall_loop$/i };
const HASH_GUESS: Partial<Record<LogicalClip, string[]>> = {
  Q: ['Spell1_Base', 'Spell1_Cast', 'Spell1A', 'Spell1_0', 'Spell1_Throw'], W: ['Spell2_Base', 'Spell2_Cast', 'Spell2_SlashStab', 'Spell2_Slash', 'Spell2_Stab', 'Spell2A', 'Spell2_0'],
  E: ['Spell3_Base', 'Spell3_Cast', 'Spell3_0'], R: ['Spell4_Base', 'Spell4_Cast', 'Spell4_0'], attack: ['Attack1_Base', 'Attack_01', 'Attack1A'],
};

/** override：config/champions.json 里的 clips 字段（逻辑动作 → 图里的 clip 名），优先级最高 */
export function resolveLogical(g: Graph, lc: LogicalClip, tracks: (file: string) => number, override?: string): Resolved | null {
  if (override) { const x = resolveClip(g, override, lc, tracks); if (x) return { ...x, how: 'override>' + x.how }; }
  for (const c of CANDIDATES[lc]) { const x = resolveClip(g, c, lc, tracks); if (x) return x; }
  const names = Object.keys(g).filter(n => !n.startsWith('{') && PREFIX[lc].test(n));
  const pick = (ns: string[]) => { for (const n of ns.sort((a, b) => a.length - b.length || a.localeCompare(b))) { const x = resolveClip(g, n, lc, tracks); if (x) return { ...x, how: 'prefix>' + x.how }; } return null; };
  const r1 = pick(names.filter(n => !TRANSITION.test(n))); if (r1) return r1;
  for (const n of HASH_GUESS[lc] ?? []) { const x = resolveClip(g, n, lc, tracks); if (x) return { ...x, how: `hash(${n})>` + x.how }; }
  return lc === 'idle' || lc === 'run' || lc === 'death' ? null : pick(names.filter(n => TRANSITION.test(n)));
}

/** M0/M1 的旧规则（小兵、建筑等非英雄单位继续用它，保证产物不变）：Sequencer 取最后一段，其余按出现顺序取第一个可解析分支 */
export function resolveLegacy(g: Graph, name: string, depth = 0): Resolved | null {
  const k = clipKey(g, name); if (!k || depth > 6) return null;
  const c = g[k];
  const file = c?.mAnimationResourceData?.mAnimationFilePath;
  if (file) return { clip: k, file: String(file).toLowerCase(), how: 'atomic' };
  const refs: string[] = [];
  const walk = (o: any) => { if (typeof o === 'string') { if (clipKey(g, o) && clipKey(g, o) !== k) refs.push(o); } else if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') Object.values(o).forEach(walk); };
  walk(c);
  if (c?.__type === 'SequencerClipData') refs.reverse();
  for (const r of refs) { const x = resolveLegacy(g, r, depth + 1); if (x) return { clip: `${k}→${x.clip}`, file: x.file, how: 'legacy' }; }
  return null;
}
const LEGACY_CANDIDATES: Record<LogicalClip, string[]> = {
  idle: ['Idle1', 'Idle', 'Idle_Base', 'Idle01'], run: ['Run', 'Run_Normal', 'Run_Base', 'Run1'], attack: ['Attack1', 'Attack1a', 'Attack1_BASE', 'Attack'],
  Q: ['Spell1'], W: ['Spell2'], E: ['Spell3_Generic', 'Spell3'], R: ['Spell4'], death: ['Death', 'Death_Base'], spawn: [], recall: [], recall_loop: [],
};
/** M5.3 野怪：动作名和英雄/小兵不同（男爵 Idle1_Base/Attack2、河蟹 Crab_Spawn、先锋 Idle_Base 等），单独一张候选表；其他种类仍走旧表、产物不变 */
const MONSTER_CANDIDATES: Record<LogicalClip, string[]> = {
  idle: ['Idle_Normal1', 'Idle1_Normal', 'Idle_Normal', 'Idle1', 'Idle1_Base', 'Idle_Base', 'Idle', 'Idle01'], run: ['Run', 'Run_Base', 'Run1', 'Crab_Run'], attack: ['Attack1', 'Attack1_Base', 'Attack1_Mid', 'Attack2', 'Attack'],
  Q: ['Spell1', 'Spell1_Base'], W: ['Spell2', 'Spell2_BASE', 'Spell2_Base'], E: ['Spell3', 'Spell3_Base', 'Dash'], R: ['Spell4', 'Spell5', 'Spell6', 'TowerAttack'], death: ['Death', 'Death_Base'],
  spawn: ['Spawn', 'Spawn2', 'Crab_Spawn', 'Spawn_Placement', 'Idle_Spawn'], recall: [], recall_loop: [],
};
export function resolveLogicalLegacy(g: Graph, lc: LogicalClip, monster = false): Resolved | null {
  if (monster && lc === 'idle') { // 野怪 Idle1 常是“看向/愤怒”选择器，第一个子节点是 lookat/aggro；优先取图里的普通待机原子片段（idle_normal / idle1）
    for (const rx of [/_idle_?normal\d*\.anm$/, /_idle1\.anm$/]) for (const k of Object.keys(g)) { const f = g[k]?.mAnimationResourceData?.mAnimationFilePath; if (f && rx.test(String(f).toLowerCase())) return { clip: k, file: String(f).toLowerCase(), how: 'monster-normal-idle' }; }
  }
  for (const c of (monster ? MONSTER_CANDIDATES : LEGACY_CANDIDATES)[lc]) { const x = resolveLegacy(g, c); if (x) return x; }
  return null;
}
