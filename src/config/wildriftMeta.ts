import type { RoleSlotId } from '../types/game';
import type { HeroId } from '../types/hero';

/**
 * League of Legends: Wild Rift Champion Metadata modeled after `iArmanKarimi/wildrift-champions-api`
 * (official wildrift.leagueoflegends.com role tags, 1-3 difficulty scale, primary Rift position, and tactical tip).
 */
export interface WildRiftChampionProfile {
  heroId: HeroId;
  wrRoles: string[];
  difficulty: 1 | 2 | 3;
  primaryPosition: RoleSlotId;
  secondaryPosition?: RoleSlotId;
  quote: string;
  playstyleTip: string;
}

export const WILDRIFT_CHAMPION_PROFILES: Record<HeroId, WildRiftChampionProfile> = {
  yasuo: {
    heroId: 'yasuo',
    wrRoles: ['战士', '刺客'],
    difficulty: 3,
    primaryPosition: 'mid',
    secondaryPosition: 'top',
    quote: '死亡如风，常伴吾身。',
    playstyleTip: '借小兵 E 踏前斩拉近身位，攒两层 Q 旋风击飞秒接 R 狂风绝息斩。',
  },
  zed: {
    heroId: 'zed',
    wrRoles: ['刺客'],
    difficulty: 3,
    primaryPosition: 'mid',
    secondaryPosition: 'roam',
    quote: '无形之刃，最为致命。',
    playstyleTip: 'W 影奥义分身与本体双飞镖消耗，大招禁奥义瞬狱影杀阵收割脆皮。',
  },
  lee_sin: {
    heroId: 'lee_sin',
    wrRoles: ['战士', '刺客'],
    difficulty: 3,
    primaryPosition: 'roam',
    secondaryPosition: 'top',
    quote: '我用双手成就你的梦想。',
    playstyleTip: '红蓝双 Buff 速刷 3 级控河道蟹，Q 二段突进接 R 猛龙摆尾踢回敌方核心。',
  },
  ezreal: {
    heroId: 'ezreal',
    wrRoles: ['射手', '法师'],
    difficulty: 2,
    primaryPosition: 'bot_adc',
    secondaryPosition: 'mid',
    quote: '是时候展现真正的技术了！',
    playstyleTip: '利用 Q 秘术射击远距离消耗与缩减全技能冷却，E 奥术跃迁灵活拉扯。',
  },
  lux: {
    heroId: 'lux',
    wrRoles: ['法师', '辅助'],
    difficulty: 1,
    primaryPosition: 'bot_sup',
    secondaryPosition: 'mid',
    quote: '用光芒照亮前路！',
    playstyleTip: 'Q 光之束缚定身后秒接 E 透光奇点与 R 终极闪光，W 曲光屏障为队友套盾。',
  },
  darius: {
    heroId: 'darius',
    wrRoles: ['战士', '坦克'],
    difficulty: 2,
    primaryPosition: 'top',
    secondaryPosition: 'roam',
    quote: '诺克萨斯，即将崛起！',
    playstyleTip: '外圈 Q 大杀四方回血并叠满 5 层出血血怒，触发诺克萨斯断头台斩杀刷新。',
  },
  garen: {
    heroId: 'garen',
    wrRoles: ['战士', '坦克'],
    difficulty: 1,
    primaryPosition: 'top',
    secondaryPosition: 'bot_sup',
    quote: '人在塔在，德玛西亚万岁！',
    playstyleTip: 'Q 致命打击加速沉默切入，E 审判旋转破甲，低血量接 R 德玛西亚正义真伤斩杀。',
  },
  riven: {
    heroId: 'riven',
    wrRoles: ['战士', '刺客'],
    difficulty: 3,
    primaryPosition: 'top',
    secondaryPosition: 'roam',
    quote: '断剑重铸之日，骑士归来之时。',
    playstyleTip: '三段 Q 折翼之舞穿插普攻打出光速连招，E 勇往直前套盾追击接疾风斩收尾。',
  },
  annie: {
    heroId: 'annie',
    wrRoles: ['法师', '辅助'],
    difficulty: 1,
    primaryPosition: 'mid',
    secondaryPosition: 'bot_sup',
    quote: '你看见过我的小熊吗？',
    playstyleTip: '叠满 4 层嗜火被动后闪现召唤 R 提伯斯群体晕眩开团，爆发秒杀敌方后排。',
  },
  vayne: {
    heroId: 'vayne',
    wrRoles: ['射手', '刺客'],
    difficulty: 3,
    primaryPosition: 'bot_adc',
    secondaryPosition: 'top',
    quote: '让我们来猎杀那些陷入黑暗中的人吧。',
    playstyleTip: '利用 Q 闪避突袭与 R 终极时刻隐身风筝，W 圣银弩箭三环百分比真伤融化坦克。',
  },
};

export function getWildRiftProfile(heroId: HeroId): WildRiftChampionProfile {
  return WILDRIFT_CHAMPION_PROFILES[heroId];
}
