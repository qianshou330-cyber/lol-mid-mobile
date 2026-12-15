// Data Dragon 拉取（离线缓存到 assets_riot/public/riot/ddragon/<ver>/，不进 git）
// 用法: npx tsx tools/fetch/ddragon.ts [版本，默认 versions.json 第 0 项]
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const CHAMPS: string[] = JSON.parse(readFileSync(join(import.meta.dirname, '../../config/champions.json'), 'utf8')).champions.map((c: { id: string }) => c.id);
const BASE = 'https://ddragon.leagueoflegends.com';
const versions: string[] = await (await fetch(`${BASE}/api/versions.json`)).json();
const ver = process.argv[2] ?? versions[0];
console.log('versions.json[0] =', versions[0], '→ 使用', ver);
const OUT = join(import.meta.dirname, '../../assets_riot/public/riot/ddragon', ver);

async function get(rel: string, json = false) {
  const dst = join(OUT, rel);
  if (existsSync(dst)) return;
  const res = await fetch(`${BASE}/cdn/${ver}/${rel}`);
  if (!res.ok) throw new Error(`${res.status} ${rel}`);
  mkdirSync(dirname(dst), { recursive: true });
  writeFileSync(dst, json ? JSON.stringify(await res.json()) : new Uint8Array(await res.arrayBuffer()));
  console.log('OK', rel);
}

await get('data/zh_CN/champion.json', true);
await get('data/zh_CN/item.json', true);
for (const c of CHAMPS) {
  await get(`data/zh_CN/champion/${c}.json`, true);
  const d = JSON.parse(readFileSync(join(OUT, `data/zh_CN/champion/${c}.json`), 'utf8')).data[c];
  await get(`img/champion/${d.image.full}`);
  await get(`img/passive/${d.passive.image.full}`);
  for (const s of d.spells) await get(`img/spell/${s.image.full}`);
}
writeFileSync(join(OUT, '../current.json'), JSON.stringify({ version: ver, latest: versions[0], fetchedAt: new Date().toISOString() }));
