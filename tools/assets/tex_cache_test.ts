// 峡谷手机版 B1 补丁：texCache 释放策略单测（不启浏览器）。证明现有生产包（NO_RIFT=true）手机路径不释放、不走 riot_m512。
// 用法：npx tsx tools/assets/tex_cache_test.ts
import { texCacheFlags } from '../../src/assets/loader';

const cases: { name: string; mobile: boolean; noRift: boolean; release: boolean; useM512: boolean }[] = [
  { name: '生产大乱斗手机（SITE 且无峡谷 = NO_RIFT）', mobile: true,  noRift: true,  release: false, useM512: false },
  { name: '带峡谷的包 / 本地 dev 手机',                 mobile: true,  noRift: false, release: true,  useM512: true },
  { name: '生产大乱斗桌面',                             mobile: false, noRift: true,  release: false, useM512: false },
  { name: '本地 dev 桌面',                               mobile: false, noRift: false, release: false, useM512: false },
];
let bad = 0;
for (const c of cases) {
  const g = texCacheFlags(c.mobile, c.noRift);
  const ok = g.release === c.release && g.useM512 === c.useM512;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${c.name} — mobile=${c.mobile} noRift=${c.noRift} => release=${g.release} useM512=${g.useM512}`);
  if (!ok) bad++;
}
console.log(`${cases.length - bad}/${cases.length} 通过`);
process.exit(bad ? 1 : 0);
