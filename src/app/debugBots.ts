/**
 * r3 leakfix：调试用「固定电脑英雄阵容」。只在 __DEBUG_HOOKS__ 下由 front.ts 的 showLoading 调用（生产包里调用点和本模块一起被摇树去掉）。
 * 用法：URL 加 ?bots=Ashe,Garen,Annie,Lux,Jinx,Ezreal,Caitlyn,Ahri2,...（逗号分隔，最多 9 个，大小写不敏感）。
 * 顺序 = 除玩家之外的座位：先是蓝方其余 4 个座位（按座位序），再是红方 5 个座位（按座位序）。
 * 只改 app 层「前端选人结果 → startMatch」之间的座位英雄；玩家自己的座位不动；不碰 src/game（模拟层的确定性不受影响，照常吃 startMatch 的阵容）。
 * 不认识 / 不可玩的 id、空位：该座位保留选人页原来的结果，并记进 unknown。给的少于 9 个：多出来的座位保留原结果。
 */
export interface SeatLike { champ: string | null }
export interface DebugBotsResult { changed: number; applied: string[]; unknown: string[] }

export function applyDebugBots(blue: SeatLike[], red: SeatLike[], meI: number, spec: string | null | undefined, playable: readonly string[]): DebugBotsResult {
  const out: DebugBotsResult = { changed: 0, applied: [], unknown: [] };
  if (!spec) return out;
  const canon = new Map(playable.map(id => [id.toLowerCase(), id] as const));
  const seats: SeatLike[] = [...blue.filter((_s, i) => i !== meI), ...red];
  const want = spec.split(',').map(s => s.trim());
  for (let i = 0; i < seats.length && i < want.length; i++) {
    if (!want[i]) continue;
    const id = canon.get(want[i].toLowerCase());
    if (!id) { out.unknown.push(want[i]); continue; }
    if (seats[i].champ !== id) { seats[i].champ = id; out.changed++; }
    out.applied.push(id);
  }
  return out;
}
