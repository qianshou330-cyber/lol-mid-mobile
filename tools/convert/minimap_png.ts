// M5 小地图：把 fetch_minimap.py 拉好的原版小地图资源解码成 png，放到 assets_riot/public/riot/minimap/（不进 git）。
//   底图：Map11/Map12 MapSkins/Default.mMinimapBackgroundConfig.mDefaultTextureName
//   边框：clientstates/gameplay/ux/lol/lolminimap/uibase → Minimap/MinimapFrame（clarity_hudatlas.tex 里的子区域）
//   计时框：MinimapTimer/MinimapTimerGroup/MinimapTimerFrame（neutraltimersatlas.tex 子区域）
//   图标：assets/ux/minimap/icons/*.tex；图标尺寸/队伍色等定义抄自 gameplay.lolminimap.bin MinimapData（_meta/minimap_defs.json）
// 只做解码 + 裁切，不改像素。用法: npx tsx tools/convert/minimap_png.ts
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { parseTexture } from '../../src/assets/formats/riot/tex';
import { decode, png } from './png_util';

const ROOT = join(import.meta.dirname, '../..'); const RAW = join(ROOT, 'assets_riot/raw'); const OUT = join(ROOT, 'assets_riot/public/riot/minimap');
mkdirSync(join(OUT, 'icons'), { recursive: true });
const defs = JSON.parse(readFileSync(join(RAW, '_meta/minimap_defs.json'), 'utf8'));
const tex = (p: string) => { const t = parseTexture(new Uint8Array(readFileSync(join(RAW, p)))); return { w: t.width, h: t.height, px: decode(t) }; };
const crop = (img: { w: number; px: Uint8Array }, [x0, y0, x1, y1]: number[]) => { const w = x1 - x0, h = y1 - y0, o = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) o.set(img.px.subarray(((y0 + y) * img.w + x0) * 4, ((y0 + y) * img.w + x1) * 4), y * w * 4); return { w, h, px: o }; };
const save = (name: string, i: { w: number; h: number; px: Uint8Array }) => { writeFileSync(join(OUT, name), png(i.px, i.w, i.h)); console.log(name, i.w + 'x' + i.h); };

const out: any = { source: 'gameplay.lolminimap.bin / lolminimap/uibase / map1x.bin MinimapBackgroundConfig', maps: {}, layout: defs.layout, icons: {} };
// 底图 + 世界→底图映射
//  峡谷：Map11 MapSkins/*/mCustomMinimapBackgrounds 里同一张底图 mSize = 14850×14850（原点 0,0）
//  嚎哭深渊：Map12.bin 没写 mSize；用 Riot 开发者文档给的 Map12 小地图边界 min(-28,-19) max(12849,12858)（README 注明，叠图核对过）
const MAPS: Record<string, { x0: number; z0: number; x1: number; z1: number; note: string }> = {
  map11: { x0: 0, z0: 0, x1: 14850, z1: 14850, note: 'map11.bin mCustomMinimapBackgrounds mSize 14850' },
  map12: { x0: -28, z0: -19, x1: 12849, z1: 12858, note: 'Riot developer docs (maps) minimap bounds; map12.bin has no mSize' },
};
for (const [m, b] of Object.entries<any>(defs.backgrounds)) { save(`${m}.png`, tex(b.default)); out.maps[m] = { image: `${m}.png`, src: b.default, ...MAPS[m] }; }
const fr = defs.layout['Minimap/MinimapFrame']; save('frame.png', crop(tex(fr.tex), fr.uv));
const tf = defs.layout['MinimapTimer/MinimapTimerGroup/MinimapTimerFrame']; save('timerframe.png', crop(tex(tf.tex), tf.uv));
// 用到的图标：名字 → 原版定义（尺寸、默认比例）+ 贴图
const USE: Record<string, { def?: string; tex: string; size?: number[]; scale?: number; note?: string }> = {
  turret: { def: '{803e9ed7}', tex: 'icon_ui_tower_minimap', note: '与参考图同款 v2 塔图标；尺寸取同族 icon_ui_tower_minimap_*_palisades 定义 44×45、0.5' },
  turret_med: { def: '{803e9ed7}', tex: 'icon_ui_tower_minimap_med' }, turret_low: { def: '{803e9ed7}', tex: 'icon_ui_tower_minimap_low' },
  inhibitor: { def: '#3', tex: 'icon_ui_inhibitor_minimap_v2', size: [48, 48], scale: 0.3, note: 'v2 图标无单独定义：用 #3 Inhibitor 尺寸 48，比例按参考图取 0.3' },
  nexus: { def: '{061e551a}', tex: 'icon_ui_nexus_minimap_v2' },
  champion: { def: '#0', tex: 'mapcircle' }, champion_dead: { def: 'Champion_Dead', tex: 'champion_dead' },
  minion: { def: '#7', tex: 'minionmapcircle' },
  LesserCamp: { def: '{c06922d2}', tex: 'smallcamp' }, RedCamp: { def: 'RedCamp', tex: 'red' }, BlueCamp: { def: 'BlueCamp', tex: 'blue' },
  Dragon: { def: 'Dragon', tex: 'dragon' }, Baron: { def: 'Baron', tex: 'baron' }, SRU_RiftHerald: { def: 'SRU_RiftHerald', tex: 'riftherald' }, Horde: { def: 'Horde', tex: 'grub' },
  fire: { def: 'DragonFireMinimap', tex: 'dragon_infernal' }, water: { def: 'DragonWaterMinimap', tex: 'dragon_ocean' }, earth: { def: 'DragonEarthMinimap', tex: 'dragon_mountain' },
  air: { def: 'DragonAirMinimap', tex: 'dragon_cloud' }, elder: { def: 'DragonElderMinimap', tex: 'dragon_elder' },
  hextech: { def: 'DragonFireMinimap', tex: 'dragon_hextech', note: '海克斯龙定义名没反查出来，尺寸同其它元素龙 50/0.3' }, chemtech: { def: 'DragonFireMinimap', tex: 'dragon_chemtech', note: '化学科技龙定义名没反查出来，尺寸同其它元素龙 50/0.3' },
  timer_soon: { def: '{4fb1819f}', tex: 'timergrey' }, timer_imminent: { def: '{1f1c6cf4}', tex: 'timeryellow' },
  timer_soon_epic: { def: '{04906ca8}', tex: 'timergrey' }, timer_imminent_epic: { def: '{0f20578d}', tex: 'timeryellow' },
  shop: { def: '#6', tex: 'shop' },
  // M5.4 第 2 批：原版守卫小地图图标（MinimapData Ward / {792c58fb} / JammerDevice / {d016da57}）
  ward_green: { def: 'Ward', tex: 'minimap_ward_green_full' },
  ward_green_low: { def: '{d016da57}', tex: 'minimap_ward_green_low' },
  ward_green_enemy: { def: 'Ward', tex: 'minimap_ward_green_enemy_new' },
  ward_blue: { def: '{792c58fb}', tex: 'minimap_ward_blue_full' },
  jammer: { def: 'JammerDevice', tex: 'minimap_jammer_friendly' },
  jammer_enemy: { def: 'JammerDevice', tex: 'minimap_jammer_enemy' },
};

for (const [k, u] of Object.entries(USE)) {
  const d = u.def ? defs.icons[u.def] : null; const src = `assets/ux/minimap/icons/${u.tex}.tex`;
  if (!existsSync(join(RAW, src))) { console.warn('MISSING', src); continue; }
  if (!existsSync(join(OUT, 'icons', `${u.tex}.png`))) save(`icons/${u.tex}.png`, tex(src));
  out.icons[k] = { image: `icons/${u.tex}.png`, src, def: u.def, size: u.size ?? d?.size, scale: u.scale ?? d?.min, color: d?.color, teamColors: d?.teamColors, note: u.note };
}
out.timers = defs.timers;
writeFileSync(join(OUT, 'minimap.json'), JSON.stringify(out, null, 1)); console.log('minimap.json', Object.keys(out.icons).length, 'icons');
