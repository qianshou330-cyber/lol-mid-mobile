/**
 * gameplay1 B2（手游版）：符文目录 —— 结构、槽位、中文名、是否实现、页面校验。模拟和选人界面共用，不依赖 World。
 * 结构（LoL Wiki「WR:Rune」，非官方，推测，未核实）：1 基石（13 选 1）+ 主系 3 格（同一系每格选 1）+ 副系 1 格（另一系任意 1 个）；没有属性碎片。
 * 系：精密 Precision / 主宰 Domination / 坚决 Resolve / 启迪 Sorcery（手游 7.x 第四系英文 Sorcery，牵手称「启迪」）。
 * 槽位来源 Template:WR_rune_path_infobox/<系>；参考手游 7.3g。中文名：端游有同名符文的沿用端游译名，其余是本组自译（推测）。
 */
export type RunePath = 'Precision' | 'Domination' | 'Resolve' | 'Sorcery';
export const RUNE_PATHS: RunePath[] = ['Precision', 'Domination', 'Resolve', 'Sorcery'];
export const PATH_ZH: Record<RunePath, string> = { Precision: '精密', Domination: '主宰', Resolve: '坚决', Sorcery: '启迪' };
/** 占位图标配色（不下载任何图标：纯色圆 + 字） */
export const PATH_COLOR: Record<RunePath | 'Keystone', number> = { Keystone: 0xe8dcc0, Precision: 0xc8aa6e, Domination: 0xd44242, Resolve: 0x5fae5f, Sorcery: 0x9b72d8 };

export interface RuneInfo { id: string; en: string; zh: string; short: string; path: RunePath | 'Keystone'; slot: number; impl: boolean; desc: string }
const K = (id: string, en: string, zh: string, short: string, desc: string, impl = true): RuneInfo => ({ id, en, zh, short, path: 'Keystone', slot: 0, impl, desc });
const R = (path: RunePath, slot: number) => (id: string, en: string, zh: string, short: string, desc: string, impl = true): RuneInfo => ({ id, en, zh, short, path, slot, impl, desc });

/** 基石（游戏内顺序同 Template:WR_rune_path_infobox/Keystone） */
export const KEYSTONES: RuneInfo[] = [
  K('Electrocute', 'Electrocute', '电刑', '电', '3 秒内对同一英雄命中 3 次，落雷造成适应伤害'),
  K('DarkHarvest', 'Dark Harvest', '黑暗收割', '收', '攻击生命低于 50% 的英雄造成额外伤害并收集灵魂'),
  K('Empowerment', 'Empowerment', '强化', '强', '连续普攻同一英雄 3 次造成额外伤害，之后对英雄增伤'),
  K('LethalTempo', 'Lethal Tempo', '致命节奏', '节', '普攻英雄叠攻速，满层发射额外弹道'),
  K('FleetFootwork', 'Fleet Footwork', '迅捷步法', '步', '移动和普攻充能，满能量的普攻回血并加速'),
  K('Conqueror', 'Conqueror', '征服者', '征', '命中英雄叠 AD / AP，满层获得全能吸血'),
  K('Grasp', 'Grasp of the Undying', '不灭之握', '握', '战斗中充能，满层普攻英雄造成伤害、回血并永久加生命'),
  K('Guardian', 'Guardian', '守护者', '守', '守护附近友军，受到大量伤害时双方获得护盾'),
  K('Aery', 'Aery', '艾黎', '艾', '攻击敌人或强化友军时派出艾黎造成伤害或护盾'),
  K('ArcaneComet', 'Arcane Comet', '奥术彗星', '彗', '技能伤害英雄召唤彗星，每次命中后下一颗更强'),
  K('PhaseRush', 'Phase Rush', '相位猛冲', '冲', '4 秒内命中英雄 3 次获得移速和技能急速'),
  K('FirstStrike', 'First Strike', '先攻', '先', '先手造成伤害获得金币和额外真实伤害'),
  K('IceOverlord', 'Ice Overlord', '冰霜霸主', '冰', '定身英雄后形成减速冰区、获得双抗并爆炸'),
];
const P = R('Precision', 1), P2 = R('Precision', 2), P3 = R('Precision', 3);
const D = R('Domination', 1), D2 = R('Domination', 2), D3 = R('Domination', 3);
const S = R('Resolve', 1), S2 = R('Resolve', 2), S3 = R('Resolve', 3);
const O = R('Sorcery', 1), O2 = R('Sorcery', 2), O3 = R('Sorcery', 3);
export const MINORS: RuneInfo[] = [
  P('Brutal', 'Brutal', '凶狠', '凶', '普攻对英雄造成额外适应伤害'),
  P('Triumph', 'Triumph', '凯旋', '凯', '参与击杀回复已损生命和法力，并获得移速'),
  P('BattleZeal', 'Battle Zeal', '战斗狂热', '狂', '英雄战斗中基础技能伤害逐秒提高'),
  P2('LastStand', 'Last Stand', '最后抵抗', '抵', '自身已损生命越多，对英雄伤害越高'),
  P2('CutDown', 'Cut Down', '砍倒', '砍', '对 60% 以上生命的英雄增伤'),
  P2('CoupDeGrace', 'Coup de Grace', '致命一击', '致', '对 40% 以下生命的英雄增伤'),
  P3('LegendAlacrity', 'Legend: Alacrity', '传说：欢欣', '欢', '击杀积分叠攻速'),
  P3('LegendHaste', 'Legend: Haste', '传说：急速', '急', '击杀积分叠技能急速'),
  P3('LegendBloodline', 'Legend: Bloodline', '传说：血统', '血', '击杀积分叠全能吸血'),
  D('CheapShot', 'Cheap Shot', '恶意中伤', '恶', '对受控制的英雄造成额外真实伤害'),
  D('SuddenImpact', 'Sudden Impact', '突然冲击', '突', '冲刺后伤害英雄造成额外真实伤害'),
  D('EmpoweredAttack', 'Empowered Attack', '强化攻击', '击', '下次普攻对英雄造成额外伤害'),
  D2('ChainAssault', 'Chain Assault', '连锁攻击', '锁', '技能命中英雄后，接下来两次伤害附带额外伤害'),
  D2('Tyrant', 'Tyrant', '暴君', '暴', '对 50% 以下生命的英雄造成额外伤害'),
  D2('Hubris', 'Hubris', '狂妄', '妄', '击杀英雄叠层，短时间获得 AD / AP'),
  D3('EyeballCollection', 'Eyeball Collection', '眼球收集', '眼', '参与击杀永久获得适应之力'),
  D3('RelentlessHunter', 'Relentless Hunter', '无情猎手', '猎', '脱战移速，参与击杀叠移速'),
  D3('ZombieWard', 'Zombie Ward', '僵尸守卫', '僵', '击杀守卫召唤僵尸守卫（未实现：没有可击杀的守卫）', false),
  S('Demolish', 'Demolish', '爆破', '爆', '普攻防御塔 3 次造成额外物理伤害'),
  S('FontOfLife', 'Font of Life', '生命源泉', '泉', '命中英雄时治疗自己和最残的友军'),
  S('CourageOfTheColossus', 'Courage of the Colossus', '巨像的勇气', '巨', '定身英雄后获得护盾'),
  S3('Unshakeable', 'Unshakeable', '不动如山', '山', '附近敌方英雄越多，双抗越高'), // Wiki 两处都写第 1 格；wildriftalpha 达瑞斯 / 阿木木 / 锤石三页都放第 3 格 → 按第 3 格（推测，未核实）
  S2('SecondWind', 'Second Wind', '复苏之风', '风', '持续回血，受英雄伤害后额外回复'),
  S2('NullifyingOrb', 'Nullifying Orb', '无效化之法球', '球', '生命降到 35% 以下前获得护盾'),
  S2('BonePlating', 'Bone Plating', '骸骨镀层', '骨', '受英雄伤害后，接下来 3 次伤害降低'),
  S3('Overgrowth', 'Overgrowth', '过度生长', '长', '附近单位死亡永久增加生命'),
  S3('Revitalize', 'Revitalize', '复苏', '苏', '治疗和护盾效果提高'),
  S3('Perseverance', 'Perseverance', '坚持', '持', '韧性；被定身时获得双抗'),
  O('AxiomArcanist', 'Axiom Arcanist', '公理秘术师', '秘', '大招效果提高，参与击杀减大招冷却'),
  O('ManaflowBand', 'Manaflow Band', '法力流系带', '流', '技能命中英雄永久增加最大法力'),
  O('Botanist', 'Botanist', '植物学家', '植', '摧毁植物获得金币（未实现：没有植物）', false),
  O('Hexflash', 'Hexflash', '海克斯闪现', '闪', '闪现冷却时可用蓄力闪烁（未实现）', false),
  O2('Transcendence', 'Transcendence', '超然', '超', '技能急速；9 级起技能命中减冷却'),
  O2('Celerity', 'Celerity', '迅捷', '迅', '移速加成更有效'),
  O2('AbsoluteFocus', 'Absolute Focus', '绝对专注', '专', '生命高于 70% 时获得 AD / AP'),
  O3('Scorch', 'Scorch', '灼烧', '灼', '技能伤害英雄后附带灼烧'),
  O3('NimbusCloak', 'Nimbus Cloak', '灵光披风', '披', '施放召唤师技能后获得移速'),
  O3('GatheringStorm', 'Gathering Storm', '风暴聚集', '聚', '随时间获得 AD / AP'),
  O3('IxtaliSeedjar', 'Ixtali Seedjar', '伊克斯塔利种子罐', '罐', '收集植物种子（未实现：没有植物）', false),
];
export const RUNE_INFO: Record<string, RuneInfo> = Object.fromEntries([...KEYSTONES, ...MINORS].map(r => [r.id, r]));
export const pathSlots = (p: RunePath, slot: number) => MINORS.filter(r => r.path === p && r.slot === slot);

/** 一页符文（手游结构） */
export interface RunePage { keystone: string; primary: RunePath; minors: [string, string, string]; secondary: RunePath; secMinor: string }
/** 合法：基石在 13 个里；主系三格依次来自主系第 1/2/3 格；副系 ≠ 主系，副系符文属于副系 */
export function validRunePage(p: unknown): p is RunePage {
  const x = p as RunePage; if (!x || typeof x !== 'object') return false;
  if (!KEYSTONES.some(k => k.id === x.keystone)) return false;
  if (!RUNE_PATHS.includes(x.primary) || !RUNE_PATHS.includes(x.secondary) || x.primary === x.secondary) return false;
  if (!Array.isArray(x.minors) || x.minors.length !== 3) return false;
  for (let i = 0; i < 3; i++) { const r = RUNE_INFO[x.minors[i]]; if (!r || r.path !== x.primary || r.slot !== i + 1) return false; }
  const s = RUNE_INFO[x.secMinor]; return !!s && s.path === x.secondary;
}
/** 页里全部符文 id（基石 + 4 个系符文） */
/** round3 sim_alloc：每次伤害 / 每 tick 每英雄都会调用，改成按页对象缓存数组（调用方只读，只用 includes）；缓存命中前逐项核对页内容，页被原地改过也不会返回旧值 */
const PR_CACHE = new WeakMap<object, string[]>();
export const pageRunes = (p: RunePage): string[] => {
  const m = p.minors; let a = PR_CACHE.get(p);
  if (a && a.length === 5 && m.length === 3 && a[0] === p.keystone && a[1] === m[0] && a[2] === m[1] && a[3] === m[2] && a[4] === p.secMinor) return a;
  a = [p.keystone, ...m, p.secMinor]; PR_CACHE.set(p, a); return a;
};
