import type { SkillSlot } from '../types/hero';
import type { AttackTargetMode, SummonerSlot } from '../types/game';
import type { JoystickMode } from '../config/playerProfile';

export interface SkillAimState {
  slot: SkillSlot;
  /** Normalized aim vector in ground XZ space */
  dirX: number;
  dirZ: number;
  /** Normalized magnitude [0..1] for circle landing range */
  distanceRatio: number;
  /** True when user barely dragged (<14px) -> smart-cast auto lock */
  isQuickTap: boolean;
  /** True when finger is inside Cancel Cast Zone */
  isCancelling: boolean;
}

export interface SummonerAimState {
  slot: SummonerSlot;
  dirX: number;
  dirZ: number;
  distanceRatio: number;
  isQuickTap: boolean;
  isCancelling: boolean;
}

export interface TouchInputCallbacks {
  onMoveVector: (dx: number, dz: number) => void;
  onAutoAttackStart: (mode: AttackTargetMode) => void;
  onAutoAttackEnd: () => void;
  onRecallTap: () => void;
  onSkillAimStart: (slot: SkillSlot, aim: SkillAimState) => void;
  onSkillAimMove: (slot: SkillSlot, aim: SkillAimState) => void;
  onSkillRelease: (slot: SkillSlot, aim: SkillAimState) => void;
  onSummonerAimStart: (slot: SummonerSlot, aim: SummonerAimState) => void;
  onSummonerAimMove: (slot: SummonerSlot, aim: SummonerAimState) => void;
  onSummonerRelease: (slot: SummonerSlot, aim: SummonerAimState) => void;
  onFirstGesture: () => void;
}

const JOYSTICK_MAX_RADIUS = 54;
const SKILL_DRAG_MAX_RADIUS = 72;
const QUICK_TAP_THRESHOLD_PX = 14;

/**
 * True multi-touch input controller isolating left-hand movement (movePointerId),
 * right-hand skill/summoner aiming/dragging (aimPointerId), and independent per-button
 * attack presses (attackPointers) via PointerEvents.
 *
 * Also supports:
 * - Dynamic vs Fixed left joystick modes + sensitivity scaling
 * - 180-degree mirrored Red-side input transform (Wild Rift inverted perspective)
 * - Automatic blocking when modal HUD overlays (shop/scoreboard/settings/eog) are open
 */
export class TouchInputManager {
  private readonly callbacks: TouchInputCallbacks;
  private readonly joystickLayer: HTMLElement;
  private readonly joystickBase: HTMLElement;
  private readonly joystickKnob: HTMLElement;

  private movePointerId: number | null = null;
  private moveOriginX = 0;
  private moveOriginY = 0;

  private aimPointerId: number | null = null;
  private aimSlot: SkillSlot | null = null;
  private aimSummonerSlot: SummonerSlot | null = null;
  private aimOriginX = 0;
  private aimOriginY = 0;
  private currentAim: SkillAimState | null = null;
  private currentSummonerAim: SummonerAimState | null = null;

  /** Independent pointer tracking per attack button so multi-touch switches never stick `.pressed` */
  private attackPointers = new Map<number, { el: HTMLElement; mode: AttackTargetMode }>();
  private cancelZoneEl: HTMLElement | null = null;
  private enabled = false;

  private joystickMode: JoystickMode = 'dynamic';
  private sensitivity = 1.0;
  private mirroredView = false;

  constructor(callbacks: TouchInputCallbacks) {
    this.callbacks = callbacks;
    this.joystickLayer = document.getElementById('joystick-layer')!;
    this.joystickBase = document.getElementById('joystick-base')!;
    this.joystickKnob = document.getElementById('joystick-knob')!;

    window.addEventListener('pointerdown', this.onWindowPointerDown, { passive: false });
    window.addEventListener('pointermove', this.onWindowPointerMove, { passive: false });
    window.addEventListener('pointerup', this.onWindowPointerUp, { passive: false });
    window.addEventListener('pointercancel', this.onWindowPointerUp, { passive: false });
  }

  private shouldShowIdleGuide(): boolean {
    if (!this.enabled) return false;
    if (this.joystickMode === 'fixed') return true;
    const hudEl = document.getElementById('hud-layer');
    return Boolean(hudEl && hudEl.classList.contains('hud-wr-minimal') && !hudEl.classList.contains('hidden'));
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.resetAll();
    } else if (this.shouldShowIdleGuide()) {
      this.showFixedJoystickIdle(this.joystickMode !== 'fixed');
    }
  }

  public setJoystickConfig(mode: JoystickMode, sensitivity: number): void {
    this.joystickMode = mode;
    this.sensitivity = Math.max(0.7, Math.min(1.4, sensitivity));
    this.refreshIdleGuide();
  }

  public refreshIdleGuide(): void {
    if (this.movePointerId !== null) return;
    if (this.shouldShowIdleGuide()) {
      this.showFixedJoystickIdle(this.joystickMode !== 'fixed');
    } else {
      this.joystickLayer.classList.add('hidden');
      this.joystickBase.classList.remove('idle-guide');
    }
  }

  /** When Red-side 180-degree Wild Rift mirror camera is active, invert screen->world XZ vectors */
  public setMirroredView(mirrored: boolean): void {
    this.mirroredView = mirrored;
  }

  public setCancelZoneElement(el: HTMLElement | null): void {
    this.cancelZoneEl = el;
  }

  private getFixedAnchor(): { x: number; y: number } {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const hudEl = document.getElementById('hud-layer') ?? document.documentElement;
    const safeLeftStr = getComputedStyle(hudEl).getPropertyValue('--safe-left');
    const safeLeft = Number.parseFloat(safeLeftStr) || 0;
    return {
      x: Math.max(76 + safeLeft, Math.min(138 + safeLeft, w * 0.13 + safeLeft)),
      y: Math.max(h * 0.56, h - 86),
    };
  }

  private showFixedJoystickIdle(isSubtleGuide = false): void {
    const { x, y } = this.getFixedAnchor();
    this.moveOriginX = x;
    this.moveOriginY = y;
    this.joystickLayer.classList.remove('hidden');
    this.joystickBase.classList.toggle('idle-guide', isSubtleGuide);
    this.joystickBase.style.left = `${x}px`;
    this.joystickBase.style.top = `${y}px`;
    this.joystickKnob.style.transform = 'translate(-50%, -50%)';
  }

  private isAnyBlockingOverlayOpen(): boolean {
    const ids = ['shop-drawer', 'hud-scoreboard-modal', 'hud-settings-modal', 'match-end-overlay', 'hud-exit-modal'];
    for (let i = 0; i < ids.length; i++) {
      const el = document.getElementById(ids[i]);
      if (el && !el.classList.contains('hidden')) return true;
    }
    return false;
  }

  private mapDir(dx: number, dz: number): { x: number; z: number } {
    return this.mirroredView ? { x: -dx, z: -dz } : { x: dx, z: dz };
  }

  public bindSkillButton(el: HTMLElement, slot: SkillSlot): void {
    el.addEventListener(
      'pointerdown',
      (e: PointerEvent) => {
        if (!this.enabled) return;
        // Ignore clicks on nested level-up '+' button
        if ((e.target as HTMLElement).closest('.skill-lvl-btn')) return;

        e.preventDefault();
        e.stopPropagation();
        this.callbacks.onFirstGesture();

        // Do not open cancel-cast-zone or lock aimPointerId for unlearned / unavailable skills!
        if (el.classList.contains('unlearned') || el.classList.contains('disabled')) {
          return;
        }
        const cdMask = el.querySelector<HTMLElement>('.skill-cd-mask');
        if (cdMask && !cdMask.classList.contains('hidden')) {
          return;
        }

        if (this.aimPointerId !== null) return;
        this.aimPointerId = e.pointerId;
        this.aimSlot = slot;
        this.aimSummonerSlot = null;
        const rect = el.getBoundingClientRect();
        this.aimOriginX = rect.left + rect.width * 0.5;
        this.aimOriginY = rect.top + rect.height * 0.5;

        const initial: SkillAimState = {
          slot,
          dirX: 0,
          dirZ: 0,
          distanceRatio: 0.65,
          isQuickTap: true,
          isCancelling: false,
        };
        this.currentAim = initial;
        this.currentSummonerAim = null;
        this.setCancelZoneVisible(true, false);
        this.callbacks.onSkillAimStart(slot, initial);
      },
      { passive: false },
    );
  }

  public bindSummonerButton(el: HTMLElement, slot: SummonerSlot): void {
    el.addEventListener(
      'pointerdown',
      (e: PointerEvent) => {
        if (!this.enabled) return;
        e.preventDefault();
        e.stopPropagation();
        this.callbacks.onFirstGesture();

        const cdMask = el.querySelector<HTMLElement>('.skill-cd-mask');
        if (el.classList.contains('disabled') || (cdMask && !cdMask.classList.contains('hidden'))) {
          return;
        }

        if (this.aimPointerId !== null) return;
        this.aimPointerId = e.pointerId;
        this.aimSlot = null;
        this.aimSummonerSlot = slot;
        const rect = el.getBoundingClientRect();
        this.aimOriginX = rect.left + rect.width * 0.5;
        this.aimOriginY = rect.top + rect.height * 0.5;

        const initial: SummonerAimState = {
          slot,
          dirX: 0,
          dirZ: 0,
          distanceRatio: 0.85,
          isQuickTap: true,
          isCancelling: false,
        };
        this.currentAim = null;
        this.currentSummonerAim = initial;
        this.setCancelZoneVisible(true, false);
        this.callbacks.onSummonerAimStart(slot, initial);
      },
      { passive: false },
    );
  }

  public bindAttackButton(el: HTMLElement, mode: AttackTargetMode = 'hero'): void {
    el.addEventListener(
      'pointerdown',
      (e: PointerEvent) => {
        if (!this.enabled) return;
        e.preventDefault();
        e.stopPropagation();
        this.callbacks.onFirstGesture();

        // Clear any stale pointer previously bound to the exact same element
        for (const [pid, entry] of this.attackPointers.entries()) {
          if (entry.el === el) {
            this.attackPointers.delete(pid);
          }
        }
        this.attackPointers.set(e.pointerId, { el, mode });
        el.classList.add('pressed');
        this.callbacks.onAutoAttackStart(mode);
      },
      { passive: false },
    );
  }

  public bindRecallButton(el: HTMLElement): void {
    el.addEventListener(
      'pointerdown',
      (e: PointerEvent) => {
        if (!this.enabled) return;
        e.preventDefault();
        e.stopPropagation();
        this.callbacks.onFirstGesture();
        this.callbacks.onRecallTap();
      },
      { passive: false },
    );
  }

  private onWindowPointerDown = (e: PointerEvent): void => {
    if (!this.enabled) return;
    // Ignore non-primary mouse buttons (e.g. desktop right-click to move!)
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this.callbacks.onFirstGesture();

    // Prevent joystick spawn when Shop, Scoreboard, Settings, or Victory overlay is open
    if (this.isAnyBlockingOverlayOpen()) return;

    // Only dynamically spawn left joystick when touching empty left-lower arena surface
    if (this.movePointerId !== null) return;
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest('button, select, input, textarea, .hud-interactive, .hero-vital-panel')) return;

    const w = window.innerWidth;
    const h = window.innerHeight;
    if (e.clientX < w * 0.5 && e.clientY > h * 0.22) {
      e.preventDefault();
      this.movePointerId = e.pointerId;
      if (this.joystickMode === 'fixed') {
        const anchor = this.getFixedAnchor();
        this.moveOriginX = anchor.x;
        this.moveOriginY = anchor.y;
      } else {
        const pad = 64;
        this.moveOriginX = Math.max(pad, Math.min(w * 0.44, e.clientX));
        this.moveOriginY = Math.max(h * 0.34, Math.min(h - pad, e.clientY));
      }

      this.joystickLayer.classList.remove('hidden');
      this.joystickBase.classList.remove('idle-guide');
      this.joystickBase.style.left = `${this.moveOriginX}px`;
      this.joystickBase.style.top = `${this.moveOriginY}px`;
      this.joystickKnob.style.transform = 'translate(-50%, -50%)';
      if (this.joystickMode === 'fixed') {
        this.updateMoveFromPoint(e.clientX, e.clientY);
      } else {
        this.callbacks.onMoveVector(0, 0);
      }
    }
  };

  private updateMoveFromPoint(clientX: number, clientY: number): void {
    const dx = clientX - this.moveOriginX;
    const dy = clientY - this.moveOriginY;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, JOYSTICK_MAX_RADIUS);
    const nx = dist > 2 ? dx / dist : 0;
    const ny = dist > 2 ? dy / dist : 0;

    const knobX = nx * clamped;
    const knobY = ny * clamped;
    this.joystickKnob.style.transform = `translate(calc(-50% + ${knobX.toFixed(1)}px), calc(-50% + ${knobY.toFixed(1)}px))`;

    const effectiveRadius = (JOYSTICK_MAX_RADIUS * 0.65) / this.sensitivity;
    const strength = dist < 6 ? 0 : Math.min(1, clamped / Math.max(16, effectiveRadius));
    const mapped = this.mapDir(nx * strength, ny * strength);
    this.callbacks.onMoveVector(mapped.x, mapped.z);
  }

  private onWindowPointerMove = (e: PointerEvent): void => {
    if (!this.enabled) return;

    if (e.pointerId === this.movePointerId) {
      e.preventDefault();
      this.updateMoveFromPoint(e.clientX, e.clientY);
    }

    if (e.pointerId === this.aimPointerId && (this.aimSlot || this.aimSummonerSlot)) {
      e.preventDefault();
      const dx = e.clientX - this.aimOriginX;
      const dy = e.clientY - this.aimOriginY;
      const dist = Math.hypot(dx, dy);
      const isCancelling = this.isPointInsideCancelZone(e.clientX, e.clientY);
      const isQuickTap = dist < QUICK_TAP_THRESHOLD_PX;
      const rawDirX = dist > 1 ? dx / dist : 0;
      const rawDirZ = dist > 1 ? dy / dist : 0;
      const mapped = this.mapDir(rawDirX, rawDirZ);
      const distanceRatio = Math.min(1, (dist * this.sensitivity) / SKILL_DRAG_MAX_RADIUS);

      if (this.aimSlot) {
        const aim: SkillAimState = {
          slot: this.aimSlot,
          dirX: mapped.x,
          dirZ: mapped.z,
          distanceRatio,
          isQuickTap,
          isCancelling,
        };
        this.currentAim = aim;
        this.setCancelZoneVisible(true, isCancelling);
        this.callbacks.onSkillAimMove(this.aimSlot, aim);
      } else if (this.aimSummonerSlot) {
        const aim: SummonerAimState = {
          slot: this.aimSummonerSlot,
          dirX: mapped.x,
          dirZ: mapped.z,
          distanceRatio,
          isQuickTap,
          isCancelling,
        };
        this.currentSummonerAim = aim;
        this.setCancelZoneVisible(true, isCancelling);
        this.callbacks.onSummonerAimMove(this.aimSummonerSlot, aim);
      }
    }
  };

  private onWindowPointerUp = (e: PointerEvent): void => {
    // 1. Release independent attack pointer if matched
    const atkEntry = this.attackPointers.get(e.pointerId);
    if (atkEntry) {
      this.attackPointers.delete(e.pointerId);
      atkEntry.el.classList.remove('pressed');
      if (this.attackPointers.size === 0) {
        this.callbacks.onAutoAttackEnd();
      } else {
        // Keep auto-attacking using the remaining held attack button mode
        const lastRemaining = Array.from(this.attackPointers.values()).pop();
        if (lastRemaining) {
          this.callbacks.onAutoAttackStart(lastRemaining.mode);
        }
      }
    }

    // 2. Release movement joystick pointer
    if (e.pointerId === this.movePointerId) {
      this.movePointerId = null;
      if (this.shouldShowIdleGuide()) {
        this.showFixedJoystickIdle(this.joystickMode !== 'fixed');
      } else {
        this.joystickLayer.classList.add('hidden');
        this.joystickBase.classList.remove('idle-guide');
      }
      this.callbacks.onMoveVector(0, 0);
    }

    // 3. Release skill or summoner aiming pointer
    if (e.pointerId === this.aimPointerId && this.aimSlot) {
      const slot = this.aimSlot;
      const aim = this.currentAim ?? {
        slot,
        dirX: 0,
        dirZ: 0,
        distanceRatio: 0.65,
        isQuickTap: true,
        isCancelling: this.isPointInsideCancelZone(e.clientX, e.clientY),
      };
      aim.isCancelling = aim.isCancelling || this.isPointInsideCancelZone(e.clientX, e.clientY);

      this.aimPointerId = null;
      this.aimSlot = null;
      this.currentAim = null;
      this.setCancelZoneVisible(false, false);
      this.callbacks.onSkillRelease(slot, aim);
    } else if (e.pointerId === this.aimPointerId && this.aimSummonerSlot) {
      const slot = this.aimSummonerSlot;
      const aim = this.currentSummonerAim ?? {
        slot,
        dirX: 0,
        dirZ: 0,
        distanceRatio: 0.85,
        isQuickTap: true,
        isCancelling: this.isPointInsideCancelZone(e.clientX, e.clientY),
      };
      aim.isCancelling = aim.isCancelling || this.isPointInsideCancelZone(e.clientX, e.clientY);

      this.aimPointerId = null;
      this.aimSummonerSlot = null;
      this.currentSummonerAim = null;
      this.setCancelZoneVisible(false, false);
      this.callbacks.onSummonerRelease(slot, aim);
    }
  };

  private isPointInsideCancelZone(x: number, y: number): boolean {
    if (!this.cancelZoneEl) return false;
    const rect = this.cancelZoneEl.getBoundingClientRect();
    const pad = 18; // generous mobile hit padding
    return (
      x >= rect.left - pad &&
      x <= rect.right + pad &&
      y >= rect.top - pad &&
      y <= rect.bottom + pad
    );
  }

  private setCancelZoneVisible(visible: boolean, active: boolean): void {
    if (!this.cancelZoneEl) return;
    this.cancelZoneEl.classList.toggle('visible', visible);
    this.cancelZoneEl.classList.toggle('active', active);
  }

  public resetAll(): void {
    this.movePointerId = null;
    this.aimPointerId = null;
    this.aimSlot = null;
    this.aimSummonerSlot = null;
    this.currentAim = null;
    this.currentSummonerAim = null;
    for (const entry of this.attackPointers.values()) {
      entry.el.classList.remove('pressed');
    }
    this.attackPointers.clear();
    this.joystickLayer.classList.add('hidden');
    this.setCancelZoneVisible(false, false);
    this.callbacks.onMoveVector(0, 0);
    this.callbacks.onAutoAttackEnd();
  }

  public dispose(): void {
    this.resetAll();
    window.removeEventListener('pointerdown', this.onWindowPointerDown);
    window.removeEventListener('pointermove', this.onWindowPointerMove);
    window.removeEventListener('pointerup', this.onWindowPointerUp);
    window.removeEventListener('pointercancel', this.onWindowPointerUp);
  }
}
