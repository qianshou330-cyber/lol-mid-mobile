/** gap 召唤师技能 B1：无界面工具（headless / headless_rift / 自检）共用的召唤师技能规则加载与开局装配。
 *  规则：assets_riot/public/riot/rules/summoners.json（M5.3b 惩戒）∪ summoners_ext.json（B0 导出；程序2 本机放 .gap_assets/public，和 dev server 同样的后备顺序）。
 *  参数：sum=default（按 config/summoners.json defaults 表）| sum=技能D,技能F（10 个座位都一样）| 不给 = 不装配（旧哈希）；sumai=0 电脑不放（惩戒除外）。 */
import fs from 'node:fs';
import { mergeSummonerRules, defaultLoadoutFor, type SummonersRules, type SumSetup, type SumLoadout } from '../../src/game/sim/summoners';
import type { World } from '../../src/game/sim/world';

const PUB = 'assets_riot/public', GAP = '.gap_assets/public';
const readJson = (rel: string) => { for (const b of [PUB, GAP]) { const p = `${b}${rel}`; if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8')); } return undefined; };
/** classic = 峡谷：summoners.json + ext；大乱斗：同样合并（大乱斗只有装配非空时 World 才会用到） */
export function loadSummonerRules(): SummonersRules | undefined { return mergeSummonerRules(readJson('/riot/rules/summoners.json'), readJson('/riot/rules/summoners_ext.json')); }
/** 按命令行参数生成开局装配；不给 sum 返回 null（不调用 configureSummoners，和旧版完全一样） */
export function sumSetupFromArgs(w: World, kv: Map<string, string>): SumSetup | null {
  const v = kv.get('sum'); if (!v) return null;
  const loadout: SumLoadout = {};
  for (const u of w.champions()) {
    const seat = (u.team === 100 ? 0 : 5) + u.slot;
    if (v === 'default') loadout[seat] = defaultLoadoutFor(w.classic, u.ai.role as string | undefined, u.def?.dd?.tags);
    else { const [d, f] = v.split(','); loadout[seat] = [d || null, f || null]; }
  }
  return { loadout, ai: kv.get('sumai') !== '0' };
}
/** 施放统计（只在带 sum 时打印到 stderr，stdout 与旧版逐字节可比） */
export function sumCastCounter() {
  const n: Record<string, number> = {}; const fail: Record<string, number> = {};
  return { on(e: any) { if (e.t === 'summoner') n[e.spell] = (n[e.spell] ?? 0) + 1; else if (e.t === 'summonerFail') { const k = `${e.spell}:${e.reason}`; fail[k] = (fail[k] ?? 0) + 1; } }, text() { return `召唤师技能施放 ${JSON.stringify(n)} 失败 ${JSON.stringify(fail)}`; } };
}
