/** 数据层：Data Dragon（本地缓存版本），只读 JSON，不依赖 three。 */
const ROOT = '/riot/ddragon';
export interface ChampionData {
  id: string; key: string; name: string; title: string; tags: string[];
  stats: Record<string, number>;
  spells: { id: string; name: string; image: string; cooldown: number[]; cost: number[]; range: number[]; description: string }[];
  passive: { name: string; image: string; description: string };
  skins: { num: number; name: string }[];
  icon: string;
}
let version: string | null = null;
export async function ddragonVersion() {
  if (!version) version = (await (await fetch(`${ROOT}/current.json`)).json()).version as string;
  return version;
}
const cache = new Map<string, Promise<ChampionData>>();
export function loadChampion(id: string): Promise<ChampionData> {
  if (!cache.has(id)) cache.set(id, (async () => {
    const v = await ddragonVersion(); const base = `${ROOT}/${v}`;
    const d = (await (await fetch(`${base}/data/zh_CN/champion/${id}.json`)).json()).data[id];
    return {
      id: d.id, key: d.key, name: d.name, title: d.title, tags: d.tags, stats: d.stats,
      spells: d.spells.map((s: any) => ({ id: s.id, name: s.name, image: `${base}/img/spell/${s.image.full}`, cooldown: s.cooldown, cost: s.cost, range: s.range, description: String(s.description ?? '') })),
      passive: { name: d.passive.name, image: `${base}/img/passive/${d.passive.image.full}`, description: String(d.passive.description ?? '') },
      skins: d.skins.map((s: any) => ({ num: s.num, name: s.name })),
      icon: `${base}/img/champion/${d.image.full}`,
    };
  })());
  return cache.get(id)!;
}
