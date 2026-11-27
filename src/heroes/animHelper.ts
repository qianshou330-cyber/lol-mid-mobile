import type { AnimationMap } from '../types/hero';

export function defaultAnimMap(extra?: Partial<AnimationMap>): AnimationMap {
  return {
    idle: ['idle1', 'idle', 'idle2', 'idle_base', 'stand', ...(extra?.idle ?? [])],
    run: ['run', 'run_haste', 'run_base', 'walk', 'move', ...(extra?.run ?? [])],
    attack: ['attack1', 'attack2', 'crit', 'attack', 'attack3', ...(extra?.attack ?? [])],
    spellQ: ['spell1', 'spell1a', 'q', ...(extra?.spellQ ?? [])],
    spellW: ['spell2', 'w', ...(extra?.spellW ?? [])],
    spellE: ['spell3', 'e', ...(extra?.spellE ?? [])],
    spellR: ['spell4', 'r', 'channel', ...(extra?.spellR ?? [])],
    recall: ['recall', 'channel', 'idle1', ...(extra?.recall ?? [])],
    death: ['death', 'die', ...(extra?.death ?? [])],
  };
}
