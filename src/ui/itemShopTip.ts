/**
 * 局内商店 · 装备提示文本（gap 局内商店 第 1 批，程序2）
 * 模板：原版 zh_CN 提示模板（tools/convert/itemshop_tips.py 从 wad 字符串表转出：config 外的 .gap_assets/public/riot/itemshop/tips.zh_CN.json）。
 * 数值：config/items_wad.json（bin 转换）的 stats / dataValues（ARAM 再叠 dataValuesAram），不用 Data Dragon 的 description，
 * 所以 DD 缺的属性（法术穿透 / 穿甲 / 技能急速 / 全能吸血 / 韧性 …）也能显示（例如 3175 灵能使之靴 20 点固定法穿 + 8% 法穿）。
 * 纯函数、无副作用，不碰模拟层。
 */
export interface TipItemWad { price?: number; stats?: Record<string, number>; dataValues?: Record<string, number>; dataValuesAram?: Record<string, number>; calculations?: Record<string, any>; requiredBuffCurrencyName?: string }
export interface TipData { items: Record<string, { name: string; shop: string }>; dyn: Record<string, string | null> }
export interface TipCtx { price: number; aram: boolean }
export interface TipOut { name: string; cost: number; brief: string; text: string; ranges: Record<number, number>; unresolved: string[] }

/** 标签颜色（原版颜色表未转出：这几个色值是目测，标「未核实」）。 */
export const TAG_COLOR: Record<string, number> = {
  attention: 0xffd966, passive: 0xff9f33, active: 0xff9f33, keyword: 0xe8c27a, status: 0xb08cff, rules: 0xf0e6d2, flavorText: 0x9a9484,
  gold: 0xffd966, OnHit: 0xff9f33, physicalDamage: 0xff8c4a, magicDamage: 0x4ab8ff, trueDamage: 0xffffff, healing: 0x4ade80, shield: 0xd4d4d4,
  scaleAD: 0xff8c4a, scaleAP: 0x4ab8ff, scaleHealth: 0x4ade80, scaleMana: 0x4ab8ff, scaleArmor: 0xffd966, scaleMR: 0x7fd6ff, scaleLethality: 0xff8c4a,
  rarityMythic: 0xff6bd6, rarityLegendary: 0xff9f33, rarityGeneric: 0xcccccc, speed: 0xffd966, buffedStat: 0x4ade80, nerfedStat: 0xe84057, br: 0, itemName: 0,
};
const BASE = 0xf0e6d2;

const fmt = (v: number) => { const r = Math.round(v * 100) / 100; return String(Math.abs(r) < 1e-9 ? 0 : r); };
const lc = (s: string) => s.toLowerCase();

export function renderTip(id: string, tips: TipData, wad: TipItemWad | undefined, ctx: TipCtx): TipOut | null {
  const t = tips.items[id]; if (!t) return null;
  const dv: Record<string, number> = { ...(wad?.dataValues ?? {}), ...(ctx.aram ? wad?.dataValuesAram ?? {} : {}) };
  const dvl = new Map(Object.entries(dv).map(([k, v]) => [lc(k), v])); const stl = new Map<string, number>();
  for (const [k, v] of Object.entries(wad?.stats ?? {})) { stl.set(lc(k), v); stl.set(lc(k.replace(/^m(?=[A-Z])/, '')), v); }
  const unresolved: string[] = [];
  /** 只算纯静态的计算项：公式部件全是常数 / 具名数据值（mDisplayAsPercent 再 ×100）。依赖英雄属性 / 等级的（StatBy… / ByCharLevel… / Ranged 修正）算不了，返回 undefined（界面显示「?」，列入未做）。 */
  const calc = (name: string): number | undefined => {
    const c = wad?.calculations?.[name]; if (!c || c.__type !== 'GameCalculation' || !Array.isArray(c.mFormulaParts) || !c.mFormulaParts.length) return undefined;
    let sum = 0;
    for (const p of c.mFormulaParts) {
      if (p.__type === 'NumberCalculationPart') sum += p.mNumber; else if (p.__type === 'NamedDataValueCalculationPart') { const v = dvl.get(lc(p.mDataValue)); if (v === undefined) return undefined; sum += v; } else return undefined;
    }
    return c.mDisplayAsPercent ? sum * 100 : sum;
  };
  const lookup = (name: string): number | undefined => { if (name === 'Value') return ctx.price; const k = lc(name); return dvl.get(k) ?? stl.get(k) ?? stl.get('m' + k) ?? calc(name); };
  let s = t.shop.replace(/@ItemActiveness@/g, 'Passive').replace(/@ChampRange@/g, 'Melee');
  for (let i = 0; i < 6 && /\{\{/.test(s); i++) s = s.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, n) => tips.dyn[n] ?? '');
  s = s.replace(/@([A-Za-z0-9_]+)(?:([*/])(-?[\d.]+))?@/g, (m, n, op, k) => {
    const v = lookup(n); if (v === undefined) { unresolved.push(n); return '<nerfedStat>?</nerfedStat>'; }
    return fmt(op === '*' ? v * Number(k) : op === '/' ? v / Number(k) : v);
  });
  // 需要「事迹」（Feats）才能买的件（3175）：事迹系统没做，购买不受限，所以不显示"锁定至任务完成为止"那行规则
  if (wad?.requiredBuffCurrencyName) s = s.replace(/<rules>[\s\S]*?<\/rules>/g, '');
  s = s.replace(/%i:[^%]*%/g, '');
  // 取出标题行 / 简述，再把 mainText 解析成带色段落
  const grab = (tag: string) => { const m = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(s); return m ? m[1] : ''; };
  const plain = (x: string) => x.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const name = plain(grab('titleLeft')) || t.name; const brief = plain(grab('subtitleLeft')); const right = plain(grab('subtitleRight'));
  const main = grab('mainText').replace(/<section>\s*<\/section>/g, '').replace(/<section>/g, '\u0001').replace(/<\/section>/g, '');
  const body = (right ? `<keyword>${right}</keyword>\u0001` : '') + main;
  // 解析标签：cur = 带标记的纯文本，marks = [下标, 颜色]
  let cur = ''; const stack: number[] = [BASE]; const marks: [number, number][] = [[0, BASE]];
  const re = /<(\/?)([A-Za-z]+)([^>]*)>|([^<]+)/g; let m: RegExpExecArray | null;
  const mark = () => marks.push([cur.length, stack[stack.length - 1]]);
  while ((m = re.exec(body))) {
    if (m[4] !== undefined) { cur += m[4].replace(/\u0001/g, '\n\n'); continue; }
    const close = !!m[1], tag = m[2];
    if (tag === 'br') { cur += '\n'; continue; }
    if (tag === 'font') { if (close) stack.pop(); else { const c = /color\s*=\s*'?"?#([0-9a-fA-F]{6})/.exec(m[3]); stack.push(c ? parseInt(c[1], 16) : stack[stack.length - 1]); } mark(); continue; }
    if (tag in TAG_COLOR && TAG_COLOR[tag] !== 0) { if (close) stack.pop(); else stack.push(TAG_COLOR[tag]); mark(); }
  }
  // 整理空白：去前导换行、3 个以上连续换行折成 2 个、结尾空白；keep[] 记哪些字符保留，色表下标按前缀和重映射
  const keep: boolean[] = []; let nl = 0, text = '';
  for (let i = 0; i < cur.length; i++) {
    const ch = cur[i]; let k = true;
    if (ch === '\n') { nl++; if (!text.length || nl > 2) k = false; } else nl = 0;
    keep.push(k); if (k) text += ch;
  }
  const trimmed = text.trimEnd(); const map: number[] = []; let n = 0;
  for (let i = 0; i <= cur.length; i++) { map.push(n); if (i < cur.length && keep[i]) n++; }
  const ranges: Record<number, number> = {};
  for (const [pos, c] of marks) ranges[Math.min(map[pos], trimmed.length)] = c;
  return { name, cost: ctx.price, brief, text: trimmed, ranges, unresolved };
}
