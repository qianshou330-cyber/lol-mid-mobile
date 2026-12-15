/**
 * gap B7 联机能力位（程序批准由程序2提交；Worker 不改）：客户端 welcome 后把能力位报给房主，房主开局时按全房能力位决定 NetSetup 带不带 summoners。
 * 纯函数放这里（不依赖 DOM / 网络），netFlow.ts 调用，tools/sim/net_caps_check.ts 单测。
 */
import type { NetHuman, NetSumSetup, NetRuneSetup } from './lockstep';
import type { RunePage } from '../game/sim/runeCatalog';
/** 本客户端的能力位。sum1 = 认 NetSetup.summoners v1 + 选人页召唤师技能（act 'sum'）；rune1 = 认 NetSetup.runes v1 + 选人页符文（act 'rune'，gameplay1 B2 WR4） */
export const CLIENT_CAPS = ['sum1', 'rune1'];
/** 房主收 caps 的上限（程序要求）：只取前 16 项，每项截到 32 字符 */
export const CAPS_MAX = 16, CAP_LEN = 32;
/** 房主收到的 d.caps → 能力集合；不是数组 = null（忽略这条消息）。先截前 16 项再丢掉非字符串（非字符串也占名额），字符串截到 32 字符 */
export function parseCaps(raw: unknown): Set<string> | null {
  if (!Array.isArray(raw)) return null;
  return new Set(raw.slice(0, CAPS_MAX).filter((x): x is string => typeof x === 'string').map(x => x.slice(0, CAP_LEN)));
}
/** 带不带 summoners 字段：每个真人座位（房主自己除外）都报过 sum1 才带；否则 undefined（本局所有人都没有召唤师技能，和旧版一样） */
export function summonersFor(humans: readonly NetHuman[], caps: ReadonlyMap<string, ReadonlySet<string>>, selfCid: string,
  sum: { loadout: NetSumSetup['loadout']; ai?: boolean } | undefined): NetSumSetup | undefined {
  if (!sum) return undefined;
  const allNew = humans.every(h => h.cid === selfCid || caps.get(h.cid)?.has('sum1') === true);
  return allNew ? { v: 1, loadout: sum.loadout, ai: !!sum.ai } : undefined;
}

/** gameplay1 B2 WR4：带不带 runes 字段：每个真人座位（房主自己除外）都报过 rune1、且至少一页自选才带；否则 undefined（全员用默认页） */
export function runesFor(humans: readonly NetHuman[], caps: ReadonlyMap<string, ReadonlySet<string>>, selfCid: string, pages: Record<number, RunePage> | undefined): NetRuneSetup | undefined {
  if (!pages || !Object.keys(pages).length) return undefined;
  return humans.every(h => h.cid === selfCid || caps.get(h.cid)?.has('rune1') === true) ? { v: 1, pages } : undefined;
}
