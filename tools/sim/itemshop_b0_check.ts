/** 局内商店第 0 批自检：素材 / 布局 / 提示模板齐全，3175 的 wad 属性读数，wad 与 Data Dragon 属性差异表（写到 gaps/itemshop/0/stat_gaps.md）。
 *  用法：npx tsx tools/sim/itemshop_b0_check.ts */
import fs from 'node:fs';
import { loadShop } from '../../src/game/sim/shop';
import L from '../../config/itemshop_layout.json';
import WAD from '../../config/items_wad.json';

const PUB = 'assets_riot/public';
(globalThis as any).fetch = async (url: string) => { const p = PUB + url; const b = fs.readFileSync(p); return { ok: true, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; };
let fail = 0;
function ok(name: string, cond: boolean, detail = '') { if (cond) console.log(`  ok  ${name}${detail ? '  ' + detail : ''}`); else { console.log(`  FAIL ${name}${detail ? '  ' + detail : ''}`); fail++; } }

const ver = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/current.json`, 'utf8')).version;
const GA = '.gap_assets/public/riot';
const wad = (WAD as any).items as Record<string, any>;
const E = (L as any).elements as Record<string, any>;
const tips = JSON.parse(fs.readFileSync(`${GA}/itemshop/tips.zh_CN.json`, 'utf8'));
const dd = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/${ver}/data/zh_CN/item.json`, 'utf8')).data as Record<string, any>;

console.log('layout');
const els = Object.values(E);
ok('layout 元素数 701', els.length === 701, String(els.length));
const texs = [...new Set(els.map(e => e.tex).filter(Boolean))] as string[];
const missingPng = texs.filter(t => !fs.existsSync(`${GA}/ux/itemshop/${t.split('/').pop()!.replace('.tex', '.png')}`) && !fs.existsSync(`${GA}/ux/lol/${t.split('/').pop()!.replace('.tex', '.png')}`));
// clarity_abilityatlas / clarity_hudatlas 是已有的 HUD 图集（M5 已转），不在本批转
ok('商店用到的图集 png 都在', missingPng.every(t => /clarity_/.test(t)), `缺：${missingPng.join(',') || '无'}`);
ok('有 UiElementTextData / IconData / GroupButtonData', ['UiElementTextData', 'UiElementIconData', 'UiElementGroupButtonData'].every(t => els.some(e => e.type === t)));
const hud = (L as any).hud;
ok('HudItemShopData 7 个分组（独特/初始/基础/出众/史诗/传说/神话）', hud.groups?.length === 7, JSON.stringify(hud.groups?.map((g: any) => g.name)));
ok('statFilters 15 项', Object.keys(hud.statFilters ?? {}).length === 15);
ok('defaultPotion 6 项', hud.defaultPotion?.length === 6, hud.defaultPotion?.join(','));

console.log('提示模板（每个商店里的装备都要有 wad 的 TooltipShop 模板）');
for (const [map, expect] of [['map12', 179], ['map11', 185]] as const) {
  const shop = await loadShop(ver, map);
  ok(`${map} 商店件数 ${expect}`, shop.length === expect, String(shop.length));
  const noTip = shop.filter(s => !tips.items[s.id]?.shop), noWad = shop.filter(s => !wad[s.id]);
  ok(`${map} 每件都有提示模板`, noTip.length === 0, noTip.map(s => s.id).join(',') || '');
  ok(`${map} 每件都有 wad 条目`, noWad.length === 0, noWad.map(s => s.id).join(',') || '');
}

console.log('灵能使之靴 3175（程序点名）');
const b = wad['3175'];
ok('wad 平穿 mFlatMagicPenetrationMod = 20', b?.stats?.mFlatMagicPenetrationMod === 20);
ok('wad 法穿% mPercentMagicPenetrationMod = 0.08', Math.abs((b?.stats?.mPercentMagicPenetrationMod ?? 0) - 0.08) < 1e-6);
ok('wad 移速 45', b?.stats?.mFlatMovementSpeedMod === 45);
const t3175 = tips.items['3175']?.shop ?? '';
ok('原版提示模板含 @FlatMagicPenetrationMod@ 和 @PercentMagicPenetrationMod*100@', t3175.includes('@FlatMagicPenetrationMod@') && t3175.includes('@PercentMagicPenetrationMod*100@'));
ok('DD 的 stats 只有移速（所以只按 DD 画会漏）', JSON.stringify(Object.keys(dd['3175']?.stats ?? {})) === '["FlatMovementSpeedMod"]', JSON.stringify(dd['3175']?.stats));

console.log('wad 与 Data Dragon 属性差异（商店面板如果只按 DD 画，会缺这些）');
// wad 属性键 → DD 属性键（wad 有而 DD 没有对应键的归为「DD 无」）
const MAP: Record<string, string | null> = {
  mFlatHPPoolMod: 'FlatHPPoolMod', mFlatHPRegenMod: 'FlatHPRegenMod', flatMPPoolMod: 'FlatMPPoolMod', flatMPRegenMod: 'FlatMPRegenMod', percentBaseMPRegenMod: null, mPercentBaseHPRegenMod: null,
  mFlatPhysicalDamageMod: 'FlatPhysicalDamageMod', mFlatMagicDamageMod: 'FlatMagicDamageMod', mFlatArmorMod: 'FlatArmorMod', mFlatSpellBlockMod: 'FlatSpellBlockMod', mPercentAttackSpeedMod: 'PercentAttackSpeedMod',
  mPercentMultiplicativeAttackSpeedMod: null, mFlatMovementSpeedMod: 'FlatMovementSpeedMod', mPercentMovementSpeedMod: 'PercentMovementSpeedMod', mFlatCritChanceMod: 'FlatCritChanceMod', mFlatCritDamageMod: null,
  mPercentLifeStealMod: 'PercentLifeStealMod', PercentOmnivampMod: null, mAbilityHasteMod: null, mPercentCooldownMod: null, PhysicalLethality: null, mFlatArmorPenetrationMod: null, mPercentArmorPenetrationMod: null,
  mFlatMagicPenetrationMod: null, mPercentMagicPenetrationMod: null, mPercentTenacityItemMod: null, mPercentSlowResistMod: null, mPercentHealingAmountMod: null, mFlatAttackRangeMod: null };
const LABEL: Record<string, string> = { percentBaseMPRegenMod: '基础法力回复%', mPercentBaseHPRegenMod: '基础生命回复%', mPercentMultiplicativeAttackSpeedMod: '乘算攻速', mFlatCritDamageMod: '暴击伤害', PercentOmnivampMod: '全能吸血', mAbilityHasteMod: '技能急速',
  flatMPRegenMod: '固定法力回复', mPercentCooldownMod: '冷却缩减%', PhysicalLethality: '穿甲', mFlatArmorPenetrationMod: '固定护甲穿透', mPercentArmorPenetrationMod: '护甲穿透%', mFlatMagicPenetrationMod: '固定法术穿透', mPercentMagicPenetrationMod: '法术穿透%',
  mPercentTenacityItemMod: '韧性', mPercentSlowResistMod: '减速抗性', mPercentHealingAmountMod: '治疗与护盾强度', mFlatAttackRangeMod: '攻击距离' };
const gapBy: Record<string, { map12: string[]; rift: string[] }> = {};
const shop12 = await loadShop(ver, 'map12'), shop11 = await loadShop(ver, 'map11');
const ids12 = new Set(shop12.map(s => s.id));
for (const s of shop11) {
  const w = wad[s.id]; if (!w) continue;
  for (const [k, v] of Object.entries(w.stats ?? {}) as [string, number][]) {
    if (!v || !(k in MAP)) continue;
    const ddk = MAP[k]; const has = ddk ? !!dd[s.id]?.stats?.[ddk] : false;
    if (has) continue;
    (gapBy[k] ??= { map12: [], rift: [] })[ids12.has(s.id) ? 'map12' : 'rift'].push(`${s.id}`);
  }
}
for (const s of shop12) if (!shop11.find(x => x.id === s.id)) { /* 只在大乱斗卖的（极少）也算 */
  const w = wad[s.id]; if (!w) continue;
  for (const [k, v] of Object.entries(w.stats ?? {}) as [string, number][]) { if (!v || !(k in MAP)) continue; const ddk = MAP[k]; if (ddk ? !!dd[s.id]?.stats?.[ddk] : false) continue; (gapBy[k] ??= { map12: [], rift: [] }).map12.push(`${s.id}`); }
}
const md: string[] = ['# 商店属性面板缺口：wad 有、Data Dragon `stats` 没有（只按 DD 画面板会漏）', '', `版本 DD ${ver} zh_CN；大乱斗商店 ${shop12.length} 件，峡谷商店 ${shop11.length} 件（现行 loadShop 过滤）。`, '', '| wad 属性键 | 面板名 | 大乱斗件数 | 峡谷独有件数 | 件（编号） |', '|---|---|---|---|---|'];
for (const [k, g] of Object.entries(gapBy).sort((a, b) => (b[1].map12.length + b[1].rift.length) - (a[1].map12.length + a[1].rift.length))) {
  const ids = [...new Set([...g.map12, ...g.rift])]; md.push(`| \`${k}\` | ${LABEL[k] ?? k} | ${new Set(g.map12).size} | ${new Set(g.rift).size} | ${ids.slice(0, 60).join(' ')}${ids.length > 60 ? ' …' : ''} |`);
}
md.push('', '说明：「峡谷独有件数」是只在峡谷商店（Map11）里、大乱斗店里没有的件；两图都卖的计在大乱斗。灵能使之靴 3175 是峡谷独有，wad 平穿 20 / 法穿 8% / 移速 45，DD 只有移速 45。');
const dst = '/workspace/share/aram3d/gaps/itemshop/0/stat_gaps.md'; fs.mkdirSync('/workspace/share/aram3d/gaps/itemshop/0', { recursive: true }); fs.writeFileSync(dst, md.join('\n') + '\n');
console.log(md.slice(5).join('\n'));
ok('3175 在峡谷 mFlatMagicPenetrationMod 缺口表里', gapBy.mFlatMagicPenetrationMod?.rift.includes('3175') ?? false);
ok('3175 在峡谷 mPercentMagicPenetrationMod 缺口表里', gapBy.mPercentMagicPenetrationMod?.rift.includes('3175') ?? false);
console.log(fail ? `\nFAILED ${fail}` : '\nALL OK'); process.exit(fail ? 1 : 0);
