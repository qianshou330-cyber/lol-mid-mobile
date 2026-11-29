import * as THREE from 'three';
import type { SkillSlot } from '../types/hero';
import type { AttackTargetMode, PingKind, SummonerSlot } from '../types/game';
import { viewportStage } from '../ui/ViewportStage';

export interface DesktopInputCallbacks {
  onMoveVector: (dx: number, dz: number) => void;
  onMoveTarget?: (worldPoint: THREE.Vector3, showRipple: boolean) => void;
  onSkillCast: (slot: SkillSlot, worldPoint: THREE.Vector3 | null) => void;
  onSummonerCast: (slot: SummonerSlot, worldPoint: THREE.Vector3 | null) => void;
  onAutoAttack: (mode: AttackTargetMode) => void;
  onRecall: () => void;
  onPlaceWard: () => void;
  onPing: (kind: PingKind) => void;
  onBootEnchant?: () => void;
  onSummonHerald?: () => void;
  onMasteryEmote?: () => void;
  onFirstGesture: () => void;
}

/**
 * Optional PC keyboard + mouse raycast controller (Right-Click Move + Arrow keys + QWER + DF + 1/H/6 + A/X/C + B)
 * so the user can play effortlessly on desktop alongside mobile touch.
 */
export class DesktopInputManager {
  private readonly keys = new Set<string>();
  private readonly callbacks: DesktopInputCallbacks;
  private readonly camera: THREE.Camera;
  private readonly raycaster = new THREE.Raycaster();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly mouseNdc = new THREE.Vector2(0, 0);
  private hasMousePos = false;
  private rightDragging = false;
  private lastDragEmitMs = 0;
  private enabled = false;
  private mirroredView = false;

  constructor(camera: THREE.Camera, callbacks: DesktopInputCallbacks) {
    this.camera = camera;
    this.callbacks = callbacks;

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('blur', this.onBlur);
  }

  public setMirroredView(mirrored: boolean): void {
    this.mirroredView = mirrored;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.keys.clear();
      this.rightDragging = false;
      this.emitMove();
    }
  }

  private updateNdc(e: MouseEvent): void {
    const pt = viewportStage.toStagePoint(e.clientX, e.clientY);
    const { width, height } = viewportStage.getSize();
    this.mouseNdc.x = (pt.x / Math.max(1, width)) * 2 - 1;
    this.mouseNdc.y = -(pt.y / Math.max(1, height)) * 2 + 1;
    this.hasMousePos = true;
  }

  private onMouseMove = (e: MouseEvent): void => {
    this.updateNdc(e);
    if (this.rightDragging && this.enabled && this.callbacks.onMoveTarget) {
      const now = performance.now();
      if (now - this.lastDragEmitMs >= 80) {
        this.lastDragEmitMs = now;
        const pt = this.getMouseWorldPoint();
        if (pt) this.callbacks.onMoveTarget(pt, false);
      }
    }
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (!this.enabled || e.button !== 2 || !this.callbacks.onMoveTarget) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('.hud-interactive, button, select, input, textarea, .scoreboard-modal, .shop-drawer')) return;
    this.callbacks.onFirstGesture();
    this.updateNdc(e);
    const pt = this.getMouseWorldPoint();
    if (pt) {
      this.rightDragging = true;
      this.lastDragEmitMs = performance.now();
      this.callbacks.onMoveTarget(pt, true);
    }
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (e.button === 2) {
      this.rightDragging = false;
    }
  };

  private getMouseWorldPoint(): THREE.Vector3 | null {
    if (!this.hasMousePos) return null;
    this.raycaster.setFromCamera(this.mouseNdc, this.camera);
    const out = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.groundPlane, out) ? out : null;
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.enabled) return;
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA') return;
    this.callbacks.onFirstGesture();

    const k = e.key.toLowerCase();

    if (k.startsWith('arrow')) {
      e.preventDefault();
      this.keys.add(k);
      this.emitMove();
      return;
    }

    if (e.repeat) return;

    if (k === 'q') this.callbacks.onSkillCast('Q', this.getMouseWorldPoint());
    else if (k === 'w') this.callbacks.onSkillCast('W', this.getMouseWorldPoint());
    else if (k === 'e') this.callbacks.onSkillCast('E', this.getMouseWorldPoint());
    else if (k === 'r') this.callbacks.onSkillCast('R', this.getMouseWorldPoint());
    else if (k === 'd') this.callbacks.onSummonerCast('D', this.getMouseWorldPoint());
    else if (k === 'f') this.callbacks.onSummonerCast('F', this.getMouseWorldPoint());
    else if (k === 'a' || k === ' ') {
      e.preventDefault();
      this.callbacks.onAutoAttack('hero');
    } else if (k === 'x') {
      this.callbacks.onAutoAttack('minion');
    } else if (k === 'c') {
      this.callbacks.onAutoAttack('turret');
    } else if (k === 'b') {
      this.callbacks.onRecall();
    } else if (k === '4') {
      this.callbacks.onPlaceWard();
    } else if (k === '1') {
      this.callbacks.onBootEnchant?.();
    } else if (k === 'h') {
      this.callbacks.onSummonHerald?.();
    } else if (k === '6') {
      this.callbacks.onMasteryEmote?.();
    } else if (k === 'g') {
      this.callbacks.onPing('attack');
    } else if (k === 'v') {
      this.callbacks.onPing('retreat');
    } else if (k === 't') {
      this.callbacks.onPing('assist');
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    const k = e.key.toLowerCase();
    if (this.keys.delete(k)) {
      this.emitMove();
    }
  };

  private onBlur = (): void => {
    this.rightDragging = false;
    if (this.keys.size > 0) {
      this.keys.clear();
      this.emitMove();
    }
  };

  private emitMove(): void {
    let dx = 0;
    let dz = 0;
    if (this.keys.has('arrowleft')) dx -= 1;
    if (this.keys.has('arrowright')) dx += 1;
    if (this.keys.has('arrowup')) dz -= 1;
    if (this.keys.has('arrowdown')) dz += 1;
    const len = Math.hypot(dx, dz);
    if (len > 0) {
      const sign = this.mirroredView ? -1 : 1;
      dx = (dx / len) * sign;
      dz = (dz / len) * sign;
    }
    this.callbacks.onMoveVector(dx, dz);
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('blur', this.onBlur);
  }
}
