import type { KeystoneId } from '../types/game';
import type { HeroId } from '../types/hero';

export interface KeystoneConfig {
  id: KeystoneId;
  name: string;
  shortTag: string;
  desc: string;
  color: string;
  /** Reuses crisp official Riot stat icon assets so zero unverified external URLs are introduced */
  iconPath: string;
}

export const KEYSTONE_LIST: KeystoneConfig[] = [
  {
    id: 'conqueror',
    name: '征服者',
    shortTag: '持续增伤',
    desc: '对英雄造成伤害叠加层数（最高5层），每层提升自适应攻击/法强，满层附带 8% 全能吸血。',
    color: '#f59e0b',
    iconPath: './assets/ui/runes/conqueror.png',
  },
  {
    id: 'electrocute',
    name: '电刑',
    shortTag: '三击爆发',
    desc: '3 秒内对同一敌方英雄命中 3 次攻击或技能，召唤落雷造成额外自适应爆发伤害（冷却 16s）。',
    color: '#ef4444',
    iconPath: './assets/ui/runes/electrocute.png',
  },
  {
    id: 'lethal_tempo',
    name: '致命节奏',
    shortTag: '极限攻速',
    desc: '普攻敌方英雄叠加攻速（最高5层 +45% 攻速），适合射手与普攻战士持续输出。',
    color: '#38bdf8',
    iconPath: './assets/ui/runes/lethaltempo.png',
  },
  {
    id: 'grasp',
    name: '不灭之握',
    shortTag: '换血回血',
    desc: '每 4 秒下一次对英雄普攻附带最大生命值 4% 额外魔法伤害、回复生命并永久提升 8 最大生命值。',
    color: '#22c55e',
    iconPath: './assets/ui/runes/grasp.png',
  },
];

export const KEYSTONE_BY_ID: Record<KeystoneId, KeystoneConfig> = KEYSTONE_LIST.reduce(
  (acc, k) => {
    acc[k.id] = k;
    return acc;
  },
  {} as Record<KeystoneId, KeystoneConfig>,
);

export function getRecommendedKeystone(heroId: HeroId): KeystoneId {
  switch (heroId) {
    case 'zed':
    case 'annie':
    case 'lux':
    case 'ahri':
    case 'akali':
    case 'katarina':
    case 'fizz':
    case 'khazix':
    case 'nami':
    case 'lulu':
    case 'soraka':
      return 'electrocute';
    case 'vayne':
    case 'ezreal':
    case 'jinx':
    case 'ashe':
    case 'caitlyn':
    case 'miss_fortune':
    case 'lucian':
    case 'master_yi':
    case 'jax':
      return 'lethal_tempo';
    case 'garen':
    case 'darius':
    case 'malphite':
    case 'nasus':
    case 'amumu':
    case 'blitzcrank':
    case 'thresh':
    case 'leona':
      return 'grasp';
    default:
      return 'conqueror';
  }
}
