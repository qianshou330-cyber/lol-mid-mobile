/** 局内商店第 6 批自检：载入图跟随选用皮肤（只认本地已有的原版 load_blue / load_red），HUD 分皮肤方标不存在。
 *  用法：npx tsx tools/sim/itemshop_b6_check.ts [输出 JSON 路径] */
import fs from 'node:fs';
import path from 'node:path';
import { champLoadTex, champTex, SKIN_RED } from '../../src/app/champLoadTex';

const PUB = 'assets_riot/public';
const toDisk = (url: string) => path.join(PUB, url.replace(/^\//, ''));
let fail = 0;
function ok(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  ok  ${name}${detail ? '  ' + detail : ''}`);
  else { console.log(`  FAIL ${name}${detail ? '  ' + detail : ''}`); fail++; }
}

const ids = Object.keys(SKIN_RED);
ok('25 名英雄都有红方皮肤编号', ids.length === 25, String(ids.length));

const missingBlue: string[] = [], missingRed: string[] = [];
for (const id of ids) {
  const red = SKIN_RED[id];
  ok(`${id} 默认皮肤走 load_blue`, champLoadTex(id, 0) === champTex(id, 'load_blue'));
  ok(`${id} 红方皮肤 ${red} 走 load_red`, champLoadTex(id, red) === champTex(id, 'load_red'));
  ok(`${id} 未知皮肤编号退回 load_blue（不编路径）`, champLoadTex(id, 999) === champTex(id, 'load_blue'));
  if (!fs.existsSync(toDisk(champTex(id, 'load_blue')))) missingBlue.push(id);
  if (!fs.existsSync(toDisk(champTex(id, 'load_red')))) missingRed.push(id);
  ok(`${id} 默认方标 icon.png 存在`, fs.existsSync(toDisk(champTex(id, 'icon'))));
}
ok('全部 load_blue.jpg 在本地 public 里', missingBlue.length === 0, missingBlue.join(','));
ok('全部 load_red.jpg 在本地 public 里', missingRed.length === 0, missingRed.join(','));

// HUD 分皮肤方标：本地没有 Ahri_2.png / icon_2.png 这类文件
const extraIcons: string[] = [];
for (const id of ids) {
  const dir = path.join(PUB, 'riot/frontend/champ', id);
  for (const f of fs.readdirSync(dir)) {
    if (/^icon.+\.png$/i.test(f) && f !== 'icon.png') extraIcons.push(`${id}/${f}`);
  }
}
const ddChamp = path.join(PUB, 'riot/ddragon/16.22.1/img/champion');
const ddSkinIcons = fs.existsSync(ddChamp) ? fs.readdirSync(ddChamp).filter(f => /_\d+\.png$/.test(f)) : [];
ok('frontend/champ 里没有分皮肤的方标（只有 icon.png）', extraIcons.length === 0, extraIcons.join(','));
ok('Data Dragon img/champion 里没有 Ahri_2.png 这类分皮肤方标', ddSkinIcons.length === 0, ddSkinIcons.slice(0, 8).join(','));

const report = { champs: ids.length, skinRed: SKIN_RED, missingBlue, missingRed, extraIcons, ddSkinIcons };
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(report, null, 1));
console.log(fail ? `FAIL ${fail}` : 'ALL OK');
process.exit(fail ? 1 : 0);
