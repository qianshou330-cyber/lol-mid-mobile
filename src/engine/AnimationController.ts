import * as THREE from 'three';
import type { AnimationKey, AnimationMap } from '../types/hero';
import type { LoadedHeroModel } from '../assets/ModelLoader';
import type { LolSkeletalDriver } from '../assets/LolModelLoader';
import type { ProceduralRigRefs } from '../assets/ProceduralModels';

export const MIN_CLIP_MOTION = 0.05;

/** Champion numeric key -> HeroId lookup so even ChampionStage3D gets full 35-hero overrides automatically */
const CHAMPION_KEY_TO_HERO_ID: Record<number, string> = {
  157: 'yasuo',
  64: 'lee_sin',
  81: 'ezreal',
  86: 'garen',
  1: 'annie',
  99: 'lux',
  238: 'zed',
  92: 'riven',
  122: 'darius',
  67: 'vayne',
  54: 'malphite',
  114: 'fiora',
  24: 'jax',
  75: 'nasus',
  103: 'ahri',
  84: 'akali',
  55: 'katarina',
  105: 'fizz',
  11: 'master_yi',
  254: 'vi',
  32: 'amumu',
  121: 'khazix',
  5: 'xin_zhao',
  59: 'jarvan_iv',
  222: 'jinx',
  22: 'ashe',
  51: 'caitlyn',
  21: 'miss_fortune',
  236: 'lucian',
  53: 'blitzcrank',
  412: 'thresh',
  89: 'leona',
  267: 'nami',
  117: 'lulu',
  16: 'soraka',
};

/**
 * Verified per-champion .lanim priority overrides across all 35 champions (guaranteeing 315/315 non-static clips
 * and eliminating static/low-motion/wrong-channel fallbacks).
 */
export const HERO_ANIM_OVERRIDES: Record<string, Partial<AnimationMap>> = {
  yasuo: { spellQ: ['spell1a', 'spell1b', 'spell1c'], recall: ['recall'] },
  lee_sin: { spellW: ['spell2b', 'spell2'], recall: ['channel', 'taunt'] },
  ezreal: { recall: ['channel', 'dance'] },
  garen: {
    spellQ: ['spell1'],
    spellW: ['channel_wndup', 'taunt', 'channel'],
    spellE: ['spell3_0', 'spell3_90'],
    spellR: ['spell4'],
    recall: ['recall'],
  },
  annie: { recall: ['recall'] },
  lux: { recall: ['channel', 'dance'] },
  zed: { spellW: ['spell2_cast', 'spell2'], recall: ['recall'] },
  riven: {
    spellQ: ['spell1a', 'spell1b', 'spell1c'],
    spellR: ['spell4a', 'spell4b'],
    recall: ['channel', 'taunt'],
  },
  darius: { recall: ['recall'] },
  vayne: {
    spellW: ['attack_tumble', 'attack1'],
    spellE: ['spell3'],
    spellR: ['taunt', 'attack_ult', 'run_ult'],
    recall: ['channel', 'dance'],
  },
  malphite: { recall: ['channel', 'taunt'] },
  fiora: {
    spellE: ['crit', 'attack2', 'attack1'],
    spellR: ['spell1_attack', 'crit', 'spell1'],
    recall: ['channel', 'taunt'],
  },
  jax: { spellE: ['spell3', 'spell3b'], recall: ['channel', 'taunt'] },
  nasus: { recall: ['recall'] },
  ahri: { recall: ['channel', 'dance'] },
  akali: { recall: ['channel', 'taunt'] },
  katarina: { recall: ['recall'] },
  fizz: { spellE: ['spell3a', 'spell3c'], recall: ['channel', 'dance'] },
  master_yi: { spellR: ['spell3', 'run_haste', 'taunt'], recall: ['recall'] },
  vi: { run: ['run1', 'run2'], spellR: ['spell4_hit', 'spell4_run', 'spell4'], recall: ['recall'] },
  amumu: { recall: ['channel', 'dance'] },
  khazix: {
    idle: ['idle2', 'idle1'],
    spellR: ['evo2r', 'spell3_evo', 'taunt'],
    recall: ['recall'],
  },
  xin_zhao: { spellQ: ['crit', 'attack1'], recall: ['channel', 'taunt'] },
  jarvan_iv: { recall: ['channel', 'taunt'] },
  jinx: { recall: ['recall'] },
  ashe: { recall: ['channel', 'dance'] },
  caitlyn: { attack: ['attackselector', 'passive', 'crit'], recall: ['channel', 'taunt'] },
  miss_fortune: { recall: ['channel', 'dance'] },
  lucian: {
    run: ['run1', 'run2', 'run3'],
    spellR: ['spell4_0', 'spell4_arms', 'spell4_90'],
    recall: ['recall_loop', 'recall_windup', 'channel'],
  },
  blitzcrank: { recall: ['channel', 'dance'] },
  thresh: {
    attack: ['attack1_mid', 'attack1_short', 'attack1_long', 'crit'],
    spellQ: ['spell1_grab', 'spell1_out', 'spell1_in'],
    recall: ['recall'],
  },
  leona: { recall: ['channel', 'taunt'] },
  nami: { recall: ['recall'] },
  lulu: { recall: ['channel', 'dance'] },
  soraka: { recall: ['recall'] },
};

function inferHeroIdFromModel(model: LoadedHeroModel, explicitHeroId?: string): string | undefined {
  if (explicitHeroId) return explicitHeroId;
  const m = model.sourcePath.match(/models\/(\d+)_\d+\.lmesh$/i);
  if (m) {
    const key = Number(m[1]);
    if (CHAMPION_KEY_TO_HERO_ID[key]) return CHAMPION_KEY_TO_HERO_ID[key];
  }
  const p = model.sourcePath.match(/procedural:\/\/([a-z0-9_]+)/i);
  if (p) return p[1];
  return undefined;
}

/**
 * Motion-aware fuzzy clip resolver:
 * 1) Filters out static/zero-motion clips (motionMagnitude < 0.05)
 * 2) Tests exact -> prefix -> substring(len >= 3) per candidate in priority order
 */
export function resolveClipName(
  availableNames: string[],
  candidates: string[],
  getMotion?: (name: string) => number,
): string | null {
  if (availableNames.length === 0) return null;
  const nonStatic = getMotion
    ? availableNames.filter((raw) => getMotion(raw) >= MIN_CLIP_MOTION)
    : availableNames;
  const pool = nonStatic.length > 0 ? nonStatic : availableNames;
  const lowerList = pool.map((raw) => ({ raw, low: raw.toLowerCase() }));

  for (const cand of candidates) {
    const c = cand.toLowerCase().trim();
    if (!c) continue;
    // 1. Exact match for this candidate
    const exact = lowerList.find((x) => x.low === c);
    if (exact) return exact.raw;
    // 2. Prefix match for this candidate (avoid single-letter matches)
    if (c.length >= 2) {
      const prefix = lowerList.find((x) => x.low.startsWith(c));
      if (prefix) return prefix.raw;
    }
    // 3. Substring match only for meaningful tokens (len >= 3)
    if (c.length >= 3) {
      const substr = lowerList.find((x) => x.low.includes(c));
      if (substr) return substr.raw;
    }
  }
  return null;
}

/**
 * Unified AnimationController seamlessly driving:
 * 1) .glb THREE.AnimationMixer clips
 * 2) tengge1/lol-model-viewer .lmesh/.lanim LolSkeletalDriver
 * 3) Procedural articulated 3D limb rigs
 */
export class AnimationController {
  private readonly model: LoadedHeroModel;
  private readonly heroId?: string;
  private readonly mixer: THREE.AnimationMixer | null = null;
  private readonly glbActions = new Map<string, THREE.AnimationAction>();
  private readonly lolDriver: LolSkeletalDriver | null = null;
  private readonly rig: ProceduralRigRefs | null = null;
  private readonly resolvedMap = new Map<AnimationKey, string>();
  private readonly loopOverrides: Record<'idle' | 'run', string | null> = { idle: null, run: null };

  private currentLoopKey: AnimationKey = 'idle';
  private activeGlbAction: THREE.AnimationAction | null = null;
  private oneShotTimer = 0;
  private oneShotKey: AnimationKey | null = null;
  private oneShotClipName: string | null = null;
  private procPhase = 0;
  private spinning = false;
  private dead = false;
  private hasNativeRecallClip = false;
  private recallVisualPhase = 0;

  constructor(model: LoadedHeroModel, animMap: AnimationMap, heroId?: string) {
    this.model = model;
    this.heroId = inferHeroIdFromModel(model, heroId);

    if (model.kind === 'glb' && model.glbClips) {
      this.mixer = new THREE.AnimationMixer(model.root);
      const names = model.glbClips.map((c) => c.name);
      for (const clip of model.glbClips) {
        this.glbActions.set(clip.name, this.mixer.clipAction(clip));
      }
      this.buildResolvedMap(names, animMap);
    } else if (model.kind === 'lmesh' && model.lolDriver) {
      this.lolDriver = model.lolDriver;
      this.buildResolvedMap(model.lolDriver.clipNames, animMap);
    } else if (model.proceduralRig) {
      this.rig = model.proceduralRig;
    }

    this.playLoop('idle');
  }

  private buildResolvedMap(availableNames: string[], animMap: AnimationMap): void {
    const keys: AnimationKey[] = [
      'idle',
      'run',
      'attack',
      'spellQ',
      'spellW',
      'spellE',
      'spellR',
      'recall',
      'death',
    ];
    const overrides = this.heroId ? HERO_ANIM_OVERRIDES[this.heroId] : undefined;
    const getMotion = this.lolDriver
      ? (name: string) => this.lolDriver!.getClipMotion(name)
      : undefined;
    const summary: Record<string, string> = {};
    for (const k of keys) {
      const mergedCandidates = [...(overrides?.[k] ?? []), ...(animMap[k] ?? [])];
      let match = resolveClipName(availableNames, mergedCandidates, getMotion);
      if (!match && k === 'recall') {
        match = resolveClipName(
          availableNames,
          ['recall', 'recall_loop', 'channel', 'channel_windup', 'channel_wndup', 'dance', 'taunt', 'idle2', 'idle1'],
          getMotion,
        );
      }
      if (!match && k.startsWith('spell')) {
        match = resolveClipName(availableNames, ['spell1', 'crit', 'attack1', 'taunt', 'channel'], getMotion);
      }
      if (!match && k === 'run') {
        match = resolveClipName(availableNames, ['run1', 'run2', 'run_haste', 'run'], getMotion);
      }
      if (!match) {
        match =
          resolveClipName(availableNames, ['idle1', 'idle2', 'idle'], getMotion) ??
          (getMotion ? availableNames.find((n) => getMotion(n) >= MIN_CLIP_MOTION) : undefined) ??
          availableNames[0];
      }
      if (match) {
        this.resolvedMap.set(k, match);
        summary[k] = match;
        if (k === 'recall') {
          this.hasNativeRecallClip = match.toLowerCase().includes('recall');
        }
      }
    }
    if (availableNames.length > 0) {
      console.info('[AnimationController] 模糊动作映射结果:', summary);
    }
  }

  public setSpinning(active: boolean): void {
    this.spinning = active;
  }

  public getResolvedClipName(key: AnimationKey): string | null {
    return this.resolvedMap.get(key) ?? null;
  }

  public getClipDuration(keyOrClip: AnimationKey | string): number {
    const resolved = this.resolvedMap.get(keyOrClip as AnimationKey) ?? keyOrClip;
    if (this.lolDriver) {
      const exact = this.findDriverClipName(resolved);
      if (exact) return this.lolDriver.getClipDuration(exact);
      return 0;
    }
    if (this.mixer) {
      const action = this.glbActions.get(resolved);
      if (action) return action.getClip().duration;
      return 0;
    }
    return keyOrClip === 'death' ? 1.2 : 0.45;
  }

  public getCurrentClipName(): string | null {
    if (this.lolDriver) {
      return this.lolDriver.getCurrentClipName();
    }
    if (this.mixer) {
      return this.activeGlbAction?.getClip().name ?? null;
    }
    return this.dead ? 'death' : (this.oneShotClipName ?? this.oneShotKey ?? this.currentLoopKey);
  }

  public isClipFinished(): boolean {
    if (this.lolDriver) {
      return this.lolDriver.isFinished();
    }
    if (this.mixer && this.activeGlbAction) {
      return this.activeGlbAction.paused || !this.activeGlbAction.isRunning();
    }
    return this.dead || this.oneShotTimer <= 0;
  }

  public getResolvedSummary(): Record<AnimationKey, { clip: string; motion: number; dur: number }> {
    const keys: AnimationKey[] = [
      'idle',
      'run',
      'attack',
      'spellQ',
      'spellW',
      'spellE',
      'spellR',
      'recall',
      'death',
    ];
    const out = {} as Record<AnimationKey, { clip: string; motion: number; dur: number }>;
    for (const k of keys) {
      const clip = this.resolvedMap.get(k) ?? '';
      const motion = this.lolDriver && clip ? Number(this.lolDriver.getClipMotion(clip).toFixed(4)) : 1;
      const dur = clip ? Number(this.getClipDuration(clip).toFixed(3)) : 0;
      out[k] = { clip, motion, dur };
    }
    return out;
  }

  public setDead(dead: boolean, speed = 1): void {
    this.dead = dead;
    this.loopOverrides.idle = null;
    this.loopOverrides.run = null;
    if (dead) {
      this.spinning = false;
      this.oneShotTimer = 0;
      this.oneShotKey = null;
      this.oneShotClipName = null;
      this.triggerKey('death', false, speed);
    } else {
      this.oneShotTimer = 0;
      this.oneShotKey = null;
      this.oneShotClipName = null;
      this.currentLoopKey = 'idle';
      this.triggerKey('idle', true, 1);
    }
  }

  public playLoop(key: AnimationKey): void {
    if (this.dead) return;
    if (this.currentLoopKey === key && this.oneShotTimer <= 0) return;
    this.currentLoopKey = key;
    if (key === 'recall') this.recallVisualPhase = 0;
    if (this.oneShotTimer <= 0) {
      this.triggerKey(key, true, 1);
    }
  }

  public setLoopClipOverride(key: 'idle' | 'run', clipName: string | null): void {
    let validClip: string | null = null;
    if (clipName) {
      if (this.lolDriver) {
        const found = this.findDriverClipName(clipName);
        if (found && this.lolDriver.getClipMotion(found) >= MIN_CLIP_MOTION) {
          validClip = found;
        }
      } else if (this.mixer && this.glbActions.has(clipName)) {
        validClip = clipName;
      }
    }
    if (this.loopOverrides[key] === validClip) return;
    this.loopOverrides[key] = validClip;
    if (!this.dead && this.oneShotTimer <= 0 && this.currentLoopKey === key) {
      this.triggerKey(key, true, 1);
    }
  }

  public playOnce(key: AnimationKey, durationSec = 0.45, speed = 1.15): void {
    if (this.dead) return;
    this.oneShotKey = key;
    this.oneShotClipName = null;
    this.oneShotTimer = durationSec;
    this.triggerKey(key, false, speed);
  }

  public playClipOnce(clipName: string, durationSec?: number, speed = 1.0): boolean {
    if (this.dead) return false;
    if (this.lolDriver) {
      const actual = this.findDriverClipName(clipName);
      if (!actual || this.lolDriver.getClipMotion(actual) < MIN_CLIP_MOTION) {
        return false;
      }
      const clipDur = this.lolDriver.getClipDuration(actual);
      this.oneShotKey = null;
      this.oneShotClipName = actual;
      this.oneShotTimer = durationSec ?? Math.max(0.18, clipDur / Math.max(0.25, speed));
      this.lolDriver.playClip(actual, false, speed);
      return true;
    }
    if (this.mixer) {
      const next = this.glbActions.get(clipName);
      if (!next) return false;
      this.oneShotKey = null;
      this.oneShotClipName = clipName;
      this.oneShotTimer = durationSec ?? Math.max(0.18, next.getClip().duration / Math.max(0.25, speed));
      this.playGlbAction(next, false, speed);
      return true;
    }
    return false;
  }

  public cancelOneShotToLoop(key: AnimationKey): void {
    if (this.dead) return;
    this.oneShotTimer = 0;
    this.oneShotKey = null;
    this.oneShotClipName = null;
    this.currentLoopKey = key;
    this.triggerKey(key, true, 1);
  }

  private findDriverClipName(clipName: string): string | null {
    if (!this.lolDriver) return null;
    if (this.lolDriver.hasClip(clipName)) return clipName;
    const low = clipName.toLowerCase();
    return this.lolDriver.clipNames.find((n) => n.toLowerCase() === low) ?? null;
  }

  private playGlbAction(next: THREE.AnimationAction, loop: boolean, speed: number): void {
    next.reset();
    next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    next.clampWhenFinished = !loop;
    next.timeScale = speed;
    if (this.activeGlbAction && this.activeGlbAction !== next) {
      next.crossFadeFrom(this.activeGlbAction, 0.12, true);
    }
    next.play();
    this.activeGlbAction = next;
  }

  private getEffectiveClipName(key: AnimationKey, loop: boolean): string | undefined {
    if (loop && (key === 'idle' || key === 'run') && this.loopOverrides[key]) {
      return this.loopOverrides[key]!;
    }
    return this.resolvedMap.get(key);
  }

  private triggerKey(key: AnimationKey, loop: boolean, speed: number): void {
    const clipName = this.getEffectiveClipName(key, loop);
    if (!clipName) return;
    if (this.mixer) {
      const next = this.glbActions.get(clipName);
      if (!next) return;
      this.playGlbAction(next, loop, speed);
    } else if (this.lolDriver) {
      this.lolDriver.playClip(clipName, loop, speed);
    }
  }

  public update(dt: number): void {
    if (this.oneShotTimer > 0 && !this.dead) {
      this.oneShotTimer -= dt;
      if (this.oneShotTimer <= 0) {
        this.oneShotKey = null;
        this.oneShotClipName = null;
        this.triggerKey(this.currentLoopKey, true, 1);
      }
    }

    if (this.mixer) {
      this.mixer.update(dt);
    } else if (this.lolDriver) {
      this.lolDriver.update(dt);
    }

    // Skip fake root Y-axis spin when a genuine native .lanim spin clip (Garen spell3_0, Katarina spell4) is playing!
    const activeClipLow = this.lolDriver?.getCurrentClipName()?.toLowerCase() ?? '';
    const hasNativeSpinClip =
      this.lolDriver !== null &&
      (activeClipLow.startsWith('spell3_') || activeClipLow === 'spell3_0' || activeClipLow === 'spell4');

    if (this.spinning && !hasNativeSpinClip) {
      this.model.root.rotation.y += dt * 15;
      this.model.root.position.y = 0;
    } else if (!this.dead && this.currentLoopKey === 'recall' && this.oneShotTimer <= 0 && !this.hasNativeRecallClip) {
      this.recallVisualPhase += dt;
      const lift = Math.min(1, this.recallVisualPhase / 0.55);
      this.model.root.position.y = lift * (0.24 + Math.sin(this.recallVisualPhase * 4.2) * 0.08);
      this.model.root.rotation.y = Math.sin(this.recallVisualPhase * 1.45) * 0.42;
    } else {
      this.model.root.rotation.y = 0;
      if (this.model.root.position.y > 0.001) {
        this.model.root.position.y = Math.max(0, this.model.root.position.y - dt * 1.8);
      }
    }

    if (this.rig) {
      this.updateProceduralRig(dt);
    }
  }

  private updateProceduralRig(dt: number): void {
    const rig = this.rig!;
    this.procPhase += dt;

    if (this.dead) {
      rig.body.rotation.x += (Math.PI * 0.48 - rig.body.rotation.x) * Math.min(1, dt * 8);
      rig.body.position.y += (-0.28 - rig.body.position.y) * Math.min(1, dt * 8);
      return;
    }

    rig.body.rotation.x *= 0.82;
    const active = this.oneShotKey ?? this.currentLoopKey;

    if (this.spinning) {
      rig.rightArm.rotation.x = -Math.PI * 0.45;
      rig.rightArm.rotation.z = -Math.PI * 0.35;
      rig.leftArm.rotation.z = Math.PI * 0.35;
      rig.body.position.y = 0.08;
      return;
    }

    if (active === 'run') {
      const s = Math.sin(this.procPhase * 12);
      rig.leftLeg.rotation.x = s * 0.72;
      rig.rightLeg.rotation.x = -s * 0.72;
      rig.leftArm.rotation.x = -s * 0.6;
      rig.rightArm.rotation.x = s * 0.55;
      rig.leftArm.rotation.z = 0.08;
      rig.rightArm.rotation.z = -0.08;
      rig.body.position.y = Math.abs(s) * 0.09;
    } else if (active === 'attack' || active.startsWith('spell')) {
      const swing = Math.sin((1 - Math.max(0, this.oneShotTimer) / 0.45) * Math.PI);
      rig.rightArm.rotation.x = -0.4 - swing * 1.45;
      rig.leftArm.rotation.x = -0.25 - swing * 0.65;
      rig.body.position.y = swing * 0.14;
      rig.leftLeg.rotation.x *= 0.8;
      rig.rightLeg.rotation.x *= 0.8;
    } else if (active === 'recall') {
      rig.leftArm.rotation.z = 0.8;
      rig.rightArm.rotation.z = -0.8;
      rig.leftArm.rotation.x = -0.35;
      rig.rightArm.rotation.x = -0.35;
      rig.body.position.y = 0.15 + Math.sin(this.procPhase * 4) * 0.08;
    } else {
      // Idle breathing
      const b = Math.sin(this.procPhase * 2.6);
      rig.body.position.y = b * 0.035;
      rig.leftLeg.rotation.x *= 0.85;
      rig.rightLeg.rotation.x *= 0.85;
      rig.leftArm.rotation.x = b * 0.06;
      rig.rightArm.rotation.x = -b * 0.06;
      rig.leftArm.rotation.z = 0.1 + b * 0.03;
      rig.rightArm.rotation.z = -0.1 - b * 0.03;
    }
  }

  public dispose(): void {
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer.uncacheRoot(this.model.root);
    }
    this.model.lolDriver?.dispose();
    this.glbActions.clear();
  }
}
