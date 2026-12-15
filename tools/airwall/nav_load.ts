// 只读：加载原版 aimesh_ngrid（wad 解出的 raw）与游戏实际使用的 navgrid.bin
import fs from 'node:fs';
import { parseNavGrid, type NavGrid as RawNav } from '../../src/assets/formats/riot/navgrid';
export const ROOT = new URL('../../', import.meta.url).pathname;
export const RAW = (map: string, f = 'aipath') => `${ROOT}assets_riot/raw/assets/maps/navgrid/${map}/${f}.aimesh_ngrid`;
export function loadRaw(map: string, f = 'aipath'): RawNav { return parseNavGrid(new Uint8Array(fs.readFileSync(RAW(map, f)))); }
export function loadGame(map: string) {
  const PUB = `${ROOT}assets_riot/public`;
  const m = JSON.parse(fs.readFileSync(`${PUB}/riot/map/${map}/map.json`, 'utf8')); const nb = fs.readFileSync(`${PUB}/riot/map/${map}/${m.navgrid.file}`);
  const N = m.navgrid.width * m.navgrid.height; const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength);
  return { h: m.navgrid, flags: new Uint16Array(ab, m.navgrid.flagsOffset, N), heights: new Float32Array(ab, m.navgrid.heightsOffset, N), map: m };
}
