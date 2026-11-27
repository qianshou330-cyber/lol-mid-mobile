import type { SkillSlot } from '../types/hero';
import type { AttackTargetMode, SummonerSlot } from '../types/game';

export interface SkillAimState {
  slot: SkillSlot;
  /** Normalized aim vector in ground XZ space */
  dirX: number;
  dirZ: number;
  /** Normalized magnitude [0..1] for circle landing range */
  distanceRatio: number;
  /** True when user barely dragged (<12px) -> smart-cast auto lock */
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
 * True multi-touch input controller isolating left-hand movement (movePointerId)
 * and right-hand skill/summoner aiming/dragging (aimPointerId) via PointerEvents.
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

  private attackPointerId: number | null = null;
  private cancelZoneEl: HTMLElement | null = null;
  private enabled = false;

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

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.resetAll();
    }
  }

  public setCancelZoneElement(el: HTMLElement | null): void {
    this.cancelZoneEl = el;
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
        this.attackPointerId = e.pointerId;
        el.classList.add('pressed');
        this.callbacks.onAutoAttackStart(mode);
      },
      { passive: false },
    );
    const release = (e: PointerEvent) => {
      if (e.pointerId === this.attackPointerId) {
        this.attackPointerId = null;
        el.classList.remove('pressed');
        this.callbacks.onAutoAttackEnd();
      }
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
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
    this.callbacks.onFirstGesture();

    // Only dynamically spawn left joystick when touching empty left-lower arena surface
    if (this.movePointerId !== null) return;
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest('button, select, input, .hud-interactive')) return;

    const w = window.innerWidth;
    const h = window.innerHeight;
    if (e.clientX < w * 0.5 && e.clientY > h * 0.22) {
      e.preventDefault();
      this.movePointerId = e.pointerId;
      // Clamp joystick spawn safely within visible margins
      const pad = 68;
      this.moveOriginX = Math.max(pad, Math.min(w * 0.44, e.clientX));
      this.moveOriginY = Math.max(h * 0.35, Math.min(h - pad, e.clientY));

      this.joystickLayer.classList.remove('hidden');
      this.joystickBase.style.left = `${this.moveOriginX}px`;
      this.joystickBase.style.top = `${this.moveOriginY}px`;
      this.joystickKnob.style.transform = 'translate(-50%, -50%)';
      this.callbacks.onMoveVector(0, 0);
    }
  };

  private onWindowPointerMove = (e: PointerEvent): void => {
    if (!this.enabled) return;

    if (e.pointerId === this.movePointerId) {
      e.preventDefault();
      const dx = e.clientX - this.moveOriginX;
      const dy = e.clientY - this.moveOriginY;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(dist, JOYSTICK_MAX_RADIUS);
      const nx = dist > 2 ? dx / dist : 0;
      const ny = dist > 2 ? dy / dist : 0;

      const knobX = nx * clamped;
      const knobY = ny * clamped;
      this.joystickKnob.style.transform = `translate(calc(-50% + ${knobX.toFixed(1)}px), calc(-50% + ${knobY.toFixed(1)}px))`;

      const strength = dist < 6 ? 0 : Math.min(1, clamped / (JOYSTICK_MAX_RADIUS * 0.65));
      // Camera looks straight down -Z with +X right -> screen (dx, dy) maps directly to world (dx, dz)!
      this.callbacks.onMoveVector(nx * strength, ny * strength);
    }

    if (e.pointerId === this.aimPointerId && (this.aimSlot || this.aimSummonerSlot)) {
      e.preventDefault();
      const dx = e.clientX - this.aimOriginX;
      const dy = e.clientY - this.aimOriginY;
      const dist = Math.hypot(dx, dy);
      const isCancelling = this.isPointInsideCancelZone(e.clientX, e.clientY);
      const isQuickTap = dist < QUICK_TAP_THRESHOLD_PX;
      const dirX = dist > 1 ? dx / dist : 0;
      const dirZ = dist > 1 ? dy / dist : 0;
      const distanceRatio = Math.min(1, dist / SKILL_DRAG_MAX_RADIUS);

      if (this.aimSlot) {
        const aim: SkillAimState = {
          slot: this.aimSlot,
          dirX,
          dirZ,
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
          dirX,
          dirZ,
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
    if (e.pointerId === this.movePointerId) {
      this.movePointerId = null;
      this.joystickLayer.classList.add('hidden');
      this.callbacks.onMoveVector(0, 0);
    }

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
      // Final check on release coordinates in case finger jumped directly into cancel zone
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
    const pad = 16; // generous mobile hit padding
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
    this.attackPointerId = null;
    this.joystickLayer.classList.add('hidden');
    this.setCancelZoneVisible(false, false);
    this.callbacks.onMoveVector(0, 0);
    this.callbacks.onAutoAttackEnd();
  }

  public dispose(): void {
    window.removeEventListener('pointerdown', this.onWindowPointerDown);
    window.removeEventListener('pointermove', this.onWindowPointerMove);
    window.removeEventListener('pointerup', this.onWindowPointerUp);
    window.removeEventListener('pointercancel', this.onWindowPointerUp);
  }
}
