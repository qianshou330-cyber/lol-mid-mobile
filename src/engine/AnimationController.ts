import * as THREE from 'three';
import type { AnimationKey, AnimationMap } from '../types/hero';
import type { LoadedHeroModel } from '../assets/ModelLoader';
import type { LolSkeletalDriver } from '../assets/LolModelLoader';
import type { ProceduralRigRefs } from '../assets/ProceduralModels';

/**
 * Fuzzy clip resolver: matches configured candidate tokens against real .glb / .lanim clip names
 * case-insensitively (exact -> prefix -> substring -> regex token fallback).
 */
function resolveClipName(availableNames: string[], candidates: string[]): string | null {
  if (availableNames.length === 0) return null;
  const lowerList = availableNames.map((raw) => ({ raw, low: raw.toLowerCase() }));

  // 1. Exact match
  for (const cand of candidates) {
    const c = cand.toLowerCase();
    const hit = lowerList.find((x) => x.low === c);
    if (hit) return hit.raw;
  }
  // 2. Prefix or token match
  for (const cand of candidates) {
    const c = cand.toLowerCase();
    const hit = lowerList.find((x) => x.low.startsWith(c) || x.low.includes(c));
    if (hit) return hit.raw;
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
  private readonly mixer: THREE.AnimationMixer | null = null;
  private readonly glbActions = new Map<string, THREE.AnimationAction>();
  private readonly lolDriver: LolSkeletalDriver | null = null;
  private readonly rig: ProceduralRigRefs | null = null;
  private readonly resolvedMap = new Map<AnimationKey, string>();

  private currentLoopKey: AnimationKey = 'idle';
  private activeGlbAction: THREE.AnimationAction | null = null;
  private oneShotTimer = 0;
  private oneShotKey: AnimationKey | null = null;
  private procPhase = 0;
  private spinning = false;
  private dead = false;
  private hasNativeRecallClip = false;
  private recallVisualPhase = 0;

  constructor(model: LoadedHeroModel, animMap: AnimationMap) {
    this.model = model;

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
    const summary: Record<string, string> = {};
    for (const k of keys) {
      let match = resolveClipName(availableNames, animMap[k]);
      if (!match && k === 'recall') {
        // 18/20 champions without 'recall' carry genuine Riot 'channel' / 'channel_windup' / 'dance' / 'taunt' clips!
        match = resolveClipName(availableNames, ['channel', 'channel_windup', 'channel_wndup', 'dance', 'taunt', 'idle4']);
      }
      if (!match && k.startsWith('spell')) {
        match = resolveClipName(availableNames, ['spell1', 'attack1', 'channel']);
      }
      if (!match) {
        match = resolveClipName(availableNames, ['idle1', 'idle']) ?? availableNames[0];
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

  public setDead(dead: boolean): void {
    this.dead = dead;
    if (dead) {
      this.oneShotTimer = 0;
      this.oneShotKey = null;
      this.triggerKey('death', false, 1);
    } else {
      this.playLoop('idle');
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

  public playOnce(key: AnimationKey, durationSec = 0.45, speed = 1.15): void {
    if (this.dead) return;
    this.oneShotKey = key;
    this.oneShotTimer = durationSec;
    this.triggerKey(key, false, speed);
  }

  private triggerKey(key: AnimationKey, loop: boolean, speed: number): void {
    if (this.mixer) {
      const clipName = this.resolvedMap.get(key);
      if (!clipName) return;
      const next = this.glbActions.get(clipName);
      if (!next) return;
      next.reset();
      next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
      next.clampWhenFinished = !loop;
      next.timeScale = speed;
      if (this.activeGlbAction && this.activeGlbAction !== next) {
        next.crossFadeFrom(this.activeGlbAction, 0.12, true);
      }
      next.play();
      this.activeGlbAction = next;
    } else if (this.lolDriver) {
      const clipName = this.resolvedMap.get(key);
      if (clipName) {
        this.lolDriver.playClip(clipName, loop, speed);
      }
    }
  }

  public update(dt: number): void {
    if (this.oneShotTimer > 0 && !this.dead) {
      this.oneShotTimer -= dt;
      if (this.oneShotTimer <= 0) {
        this.oneShotKey = null;
        this.triggerKey(this.currentLoopKey, true, 1);
      }
    }

    if (this.mixer) {
      this.mixer.update(dt);
    } else if (this.lolDriver) {
      this.lolDriver.update(dt);
    }

    // Extra visual spin for Garen E & stylized mystical levitation recall channel for non-native recall clips!
    if (this.spinning) {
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
