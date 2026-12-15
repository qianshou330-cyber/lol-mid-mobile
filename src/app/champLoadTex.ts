/**
 * 载入图路径：只用本地已有的原版图（assets_riot/public/riot/frontend/champ/<id>/load_blue.jpg 与 load_red.jpg）。
 * load_red.jpg 对应该英雄的红方皮肤（config/champions.json 的 red，与商店可选用的那一款编号相同）。
 * 没有对应原图时退回默认 load_blue.jpg，不画替补。HUD 方标没有分皮肤的原图，不在这里处理。
 */
import CHAMP_CFG from '../../config/champions.json';

const F = '/riot/frontend/';
export const SKIN_RED: Record<string, number> = Object.fromEntries(
  (CHAMP_CFG as { champions: { id: string; red: number }[] }).champions.map(c => [c.id, c.red]),
);

export function champTex(id: string, k: 'icon' | 'splash' | 'load_blue' | 'load_red') {
  return `${F}champ/${id}/${k}.${k === 'icon' ? 'png' : 'jpg'}`;
}

export function champLoadTex(id: string, skin = 0): string {
  const red = SKIN_RED[id];
  if (skin && red && skin === red) return champTex(id, 'load_red');
  return champTex(id, 'load_blue');
}
