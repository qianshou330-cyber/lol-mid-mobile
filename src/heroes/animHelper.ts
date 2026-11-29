import type { AnimationMap } from '../types/hero';

export function defaultAnimMap(extra?: Partial<AnimationMap>): AnimationMap {
  return {
    idle: ['idle1', 'idle', 'idle2', 'idle_base', 'stand', ...(extra?.idle ?? [])],
    run: ['run', 'run1', 'run_haste', 'run_base', 'walk', 'move', ...(extra?.run ?? [])],
    attack: ['attack1', 'attack2', 'attack1_mid', 'attackselector', 'crit', 'attack', 'attack3', ...(extra?.attack ?? [])],
    spellQ: ['spell1', 'spell1a', 'spell1_grab', ...(extra?.spellQ ?? [])],
    spellW: ['spell2', 'spell2_cast', 'spell2b', ...(extra?.spellW ?? [])],
    spellE: ['spell3', 'spell3a', 'spell3_0', ...(extra?.spellE ?? [])],
    spellR: ['spell4', 'spell4a', 'spell4_0', 'spell4_hit', 'channel', ...(extra?.spellR ?? [])],
    recall: ['recall', 'recall_loop', 'channel', 'idle1', ...(extra?.recall ?? [])],
    death: ['death', 'die', ...(extra?.death ?? [])],
  };
}
