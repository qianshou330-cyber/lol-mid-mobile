import type { SkillSlot } from '../types/hero';
import type { AttackTargetMode, SummonerSlot } from '../types/game';
import type { JoystickMode } from '../config/playerProfile';
import { viewportStage } from '../ui/ViewportStage';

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
 * - 90-degree virtual-landscape stage coordinate mapping via ViewportStage
 */
export class TouchInputManager {
  private readonly callbacks: TouchInputCallbacks;
  private readonly joystickLayer: HTMLElement;
  private readonly joystickBase: HTMLElement;
  private readonly joystickKnob: HTMLElement;

  private movePointerId: number | null = null;
  private moveFallbackTouchId: number | null = null;
  private moveTouchId: number | null = null;
  private moveSawNativeTouch = false;
  private moveOriginX = 0;
  private moveOriginY = 0;
  private lastMoveVecX = 0;
  private lastMoveVecZ = 0;
  private moveLastEventMs = 0;
  private pointerCancelRecoveredCount = 0;

  /** Active touches in stage space keyed by Touch.identifier for spurious pointercancel recovery */
  private activeTouches = new Map<number, { x: number; y: number }>();
  private watchdogTimer: number | null = null;
  private unsubViewport: (() => void) | null = null;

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

  private static readonly EXACT_CONTROL_SELECTOR =
    'button, a, select, input, textarea, [role="button"], #hud-minimap-canvas, .minimap-panel, .quick-buy-pill, .shop-drawer, .scoreboard-modal, .hud-settings-modal, .hud-exit-modal, .hud-chat-menu, .hud-surrender-card, .hero-vital-panel';

  constructor(callbacks: TouchInputCallbacks) {
    this.callbacks = callbacks;
    this.joystickLayer = document.getElementById('joystick-layer')!;
    this.joystickBase = document.getElementById('joystick-base')!;
    this.joystickKnob = document.getElementById('joystick-knob')!;

    window.addEventListener('pointerdown', this.onWindowPointerDown, { passive: false });
    window.addEventListener('pointermove', this.onWindowPointerMove, { passive: false });
    window.addEventListener('pointerup', this.onWindowPointerUp, { passive: false });
    window.addEventListener('pointercancel', this.onWindowPointerCancel, { passive: false });

    // Native physical TouchEvent reconciliation prevents browser multi-touch pointercancel from killing joystick
    window.addEventListener('touchstart', this.onWindowTouchStart, { passive: true });
    window.addEventListener('touchmove', this.onWindowTouchMove, { passive: true });
    window.addEventListener('touchend', this.onWindowTouchEnd, { passive: true });
    window.addEventListener('touchcancel', this.onWindowTouchEnd, { passive: true });

    window.addEventListener('resize', this.onWindowResize);
    this.unsubViewport = viewportStage.onChange(() => this.onWindowResize());
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  private isMoveActive(): boolean {
    return this.movePointerId !== null || this.moveFallbackTouchId !== null;
  }

  private shouldShowIdleGuide(): boolean {
    if (!this.enabled) return false;
    if (this.joystickMode === 'fixed') return true;
    const hudEl = document.getElementById('hud-layer');
    if (hudEl && hudEl.classList.contains('hud-wr-minimal') && !hudEl.classList.contains('hidden')) {
      return true;
    }
    const { width } = viewportStage.getSize();
    const isTouchLike = 'ontouchstart' in window || navigator.maxTouchPoints > 0 || width <= 960;
    return isTouchLike && Boolean(hudEl && !hudEl.classList.contains('hidden'));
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
    if (this.isMoveActive()) return;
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

  private resolveHudSafeLeftPx(): number {
    const hudEl = document.getElementById('hud-layer') ?? document.documentElement;
    const hudStyle = getComputedStyle(hudEl);
    const rawHud = hudStyle.getPropertyValue('--hud-safe-left').trim();
    if (/^\d/.test(rawHud)) {
      const parsedHud = Number.parseFloat(rawHud);
      if (Number.isFinite(parsedHud)) return parsedHud;
    }
    const topLeft = hudEl.querySelector<HTMLElement>('.hud-topleft-cluster');
    if (topLeft) {
      const leftPx = Number.parseFloat(getComputedStyle(topLeft).left);
      if (Number.isFinite(leftPx) && leftPx > 8) {
        return Math.max(0, leftPx - 8);
      }
    }
    const rawSafe = hudStyle.getPropertyValue('--safe-left').trim();
    if (/^\d/.test(rawSafe)) {
      const parsedSafe = Number.parseFloat(rawSafe);
      if (Number.isFinite(parsedSafe)) return parsedSafe;
    }
    const rootSafe = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-left'));
    return Number.isFinite(rootSafe) ? rootSafe : 0;
  }

  private getFixedAnchor(): { x: number; y: number } {
    const { width: w, height: h } = viewportStage.getSize();
    const safeLeft = this.resolveHudSafeLeftPx();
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

  private startWatchdog(): void {
    if (this.watchdogTimer !== null) return;
    this.watchdogTimer = window.setInterval(() => {
      if (!this.isMoveActive()) {
        this.stopWatchdog();
        return;
      }
      if (this.moveFallbackTouchId !== null && !this.activeTouches.has(this.moveFallbackTouchId)) {
        this.releaseMovementJoystick();
        return;
      }
      if (
        this.movePointerId !== null &&
        this.moveSawNativeTouch &&
        this.activeTouches.size === 0 &&
        performance.now() - this.moveLastEventMs > 450
      ) {
        this.releaseMovementJoystick();
      }
    }, 150);
  }

  private stopWatchdog(): void {
    if (this.watchdogTimer !== null) {
      window.clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }

  private findNearestLeftZoneTouch(refX: number, refY: number): { id: number; x: number; y: number } | null {
    const { width: w, height: h } = viewportStage.getSize();
    let bestId: number | null = null;
    let bestDist = Infinity;
    let bestPt: { x: number; y: number } | null = null;
    for (const [tid, pt] of this.activeTouches.entries()) {
      if (pt.x > w * 0.56 || pt.y < h * 0.14) continue;
      const d = Math.hypot(pt.x - refX, pt.y - refY);
      if (d < bestDist) {
        bestDist = d;
        bestId = tid;
        bestPt = pt;
      }
    }
    return bestId !== null && bestPt ? { id: bestId, x: bestPt.x, y: bestPt.y } : null;
  }

  private releaseMovementJoystick(): void {
    this.movePointerId = null;
    this.moveFallbackTouchId = null;
    this.moveTouchId = null;
    this.moveSawNativeTouch = false;
    this.stopWatchdog();
    if (this.shouldShowIdleGuide()) {
      this.showFixedJoystickIdle(this.joystickMode !== 'fixed');
    } else {
      this.joystickLayer.classList.add('hidden');
      this.joystickBase.classList.remove('idle-guide');
    }
    this.lastMoveVecX = 0;
    this.lastMoveVecZ = 0;
    this.callbacks.onMoveVector(0, 0);
  }

  private onWindowTouchStart = (e: TouchEvent): void => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      const pt = viewportStage.toStagePoint(t.clientX, t.clientY);
      this.activeTouches.set(t.identifier, pt);
    }
    if (this.movePointerId !== null && this.moveTouchId === null) {
      const match = this.findNearestLeftZoneTouch(this.moveOriginX, this.moveOriginY);
      if (match) {
        this.moveTouchId = match.id;
        this.moveSawNativeTouch = true;
      }
    }
  };

  private onWindowTouchMove = (e: TouchEvent): void => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      const pt = viewportStage.toStagePoint(t.clientX, t.clientY);
      this.activeTouches.set(t.identifier, pt);
      if (this.enabled && this.moveFallbackTouchId === t.identifier) {
        this.moveLastEventMs = performance.now();
        this.updateMoveFromPoint(pt.x, pt.y);
      }
    }
  };

  private onWindowTouchEnd = (e: TouchEvent): void => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      this.activeTouches.delete(t.identifier);
      if (this.moveFallbackTouchId === t.identifier) {
        this.releaseMovementJoystick();
      } else if (this.moveTouchId === t.identifier) {
        this.moveTouchId = null;
      }
    }
  };

  private onWindowResize = (): void => {
    if (!this.enabled) return;
    if (!this.isMoveActive()) {
      this.refreshIdleGuide();
      return;
    }
    const { width: w, height: h } = viewportStage.getSize();
    const pad = 58;
    this.moveOriginX = Math.max(pad, Math.min(w * 0.48, this.moveOriginX));
    this.moveOriginY = Math.max(h * 0.24, Math.min(h - pad, this.moveOriginY));
    this.joystickBase.style.left = `${this.moveOriginX}px`;
    this.joystickBase.style.top = `${this.moveOriginY}px`;
  };

  private onWindowBlur = (): void => {
    if (!this.enabled) return;
    this.activeTouches.clear();
    if (this.isMoveActive() || this.aimPointerId !== null || this.attackPointers.size > 0) {
      this.resetAll();
      if (this.shouldShowIdleGuide()) {
        this.showFixedJoystickIdle(this.joystickMode !== 'fixed');
      }
    }
  };

  private onVisibilityChange = (): void => {
    if (document.hidden) {
      this.onWindowBlur();
    }
  };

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
        const rect = viewportStage.toStageRect(el.getBoundingClientRect());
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
        const rect = viewportStage.toStageRect(el.getBoundingClientRect());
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

    // Only dynamically spawn left joystick when touching empty left-side arena surface
    if (this.isMoveActive()) return;
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest(TouchInputManager.EXACT_CONTROL_SELECTOR)) return;

    const { width: w, height: h } = viewportStage.getSize();
    const pt = viewportStage.toStagePoint(e.clientX, e.clientY);
    if (pt.x < w * 0.52 && pt.y > h * 0.16) {
      e.preventDefault();
      this.movePointerId = e.pointerId;
      this.moveFallbackTouchId = null;
      this.moveLastEventMs = performance.now();
      const matchedTouch = this.findNearestLeftZoneTouch(pt.x, pt.y);
      this.moveTouchId = matchedTouch ? matchedTouch.id : null;
      this.moveSawNativeTouch = Boolean(matchedTouch);

      // Capture pointer on the canvas surface when possible so edge drags never lose pointermove
      if (target && target instanceof HTMLElement && typeof target.setPointerCapture === 'function') {
        try {
          target.setPointerCapture(e.pointerId);
        } catch {
          // Synthetic events or non-capturable elements safely ignored
        }
      }

      if (this.joystickMode === 'fixed') {
        const anchor = this.getFixedAnchor();
        this.moveOriginX = anchor.x;
        this.moveOriginY = anchor.y;
      } else {
        const pad = 58;
        this.moveOriginX = Math.max(pad, Math.min(w * 0.46, pt.x));
        this.moveOriginY = Math.max(h * 0.28, Math.min(h - pad, pt.y));
      }

      this.joystickLayer.classList.remove('hidden');
      this.joystickBase.classList.remove('idle-guide');
      this.joystickBase.style.left = `${this.moveOriginX}px`;
      this.joystickBase.style.top = `${this.moveOriginY}px`;
      this.joystickKnob.style.transform = 'translate(-50%, -50%)';
      this.startWatchdog();
      if (this.joystickMode === 'fixed') {
        this.updateMoveFromPoint(pt.x, pt.y);
      } else {
        this.lastMoveVecX = 0;
        this.lastMoveVecZ = 0;
        this.callbacks.onMoveVector(0, 0);
      }
    }
  };

  private updateMoveFromPoint(stageX: number, stageY: number): void {
    const dx = stageX - this.moveOriginX;
    const dy = stageY - this.moveOriginY;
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
    this.lastMoveVecX = mapped.x;
    this.lastMoveVecZ = mapped.z;
    this.callbacks.onMoveVector(mapped.x, mapped.z);
  }

  private onWindowPointerMove = (e: PointerEvent): void => {
    if (!this.enabled) return;

    if (e.pointerId === this.movePointerId) {
      e.preventDefault();
      this.moveLastEventMs = performance.now();
      const pt = viewportStage.toStagePoint(e.clientX, e.clientY);
      this.updateMoveFromPoint(pt.x, pt.y);
    }

    if (e.pointerId === this.aimPointerId && (this.aimSlot || this.aimSummonerSlot)) {
      e.preventDefault();
      const pt = viewportStage.toStagePoint(e.clientX, e.clientY);
      const dx = pt.x - this.aimOriginX;
      const dy = pt.y - this.aimOriginY;
      const dist = Math.hypot(dx, dy);
      const isCancelling = this.isPointInsideCancelZone(pt.x, pt.y);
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

  private releaseAttackPointer(pointerId: number): void {
    const atkEntry = this.attackPointers.get(pointerId);
    if (!atkEntry) return;
    this.attackPointers.delete(pointerId);
    atkEntry.el.classList.remove('pressed');
    if (this.attackPointers.size === 0) {
      this.callbacks.onAutoAttackEnd();
    } else {
      const lastRemaining = Array.from(this.attackPointers.values()).pop();
      if (lastRemaining) {
        this.callbacks.onAutoAttackStart(lastRemaining.mode);
      }
    }
  }

  private onWindowPointerCancel = (e: PointerEvent): void => {
    // 1. Release attack pointer safely
    this.releaseAttackPointer(e.pointerId);

    // 2. Spurious multi-touch pointercancel recovery for movement joystick!
    if (e.pointerId === this.movePointerId) {
      const surviving =
        (this.moveTouchId !== null && this.activeTouches.has(this.moveTouchId)
          ? { id: this.moveTouchId, ...this.activeTouches.get(this.moveTouchId)! }
          : this.findNearestLeftZoneTouch(this.moveOriginX, this.moveOriginY));

      if (surviving) {
        // Physical thumb is STILL down! Keep joystick visible & seamlessly continue via TouchEvent!
        this.pointerCancelRecoveredCount++;
        this.movePointerId = null;
        this.moveFallbackTouchId = surviving.id;
        this.moveTouchId = surviving.id;
        this.moveLastEventMs = performance.now();
        this.joystickLayer.classList.remove('hidden');
        this.joystickBase.classList.remove('idle-guide');
        this.updateMoveFromPoint(surviving.x, surviving.y);
      } else {
        this.releaseMovementJoystick();
      }
    }

    // 3. Cancel aim cleanly without misfiring skills
    if (e.pointerId === this.aimPointerId) {
      if (this.aimSlot) {
        const slot = this.aimSlot;
        const aim = this.currentAim ?? {
          slot,
          dirX: 0,
          dirZ: 0,
          distanceRatio: 0,
          isQuickTap: false,
          isCancelling: true,
        };
        aim.isCancelling = true;
        this.aimPointerId = null;
        this.aimSlot = null;
        this.currentAim = null;
        this.setCancelZoneVisible(false, false);
        this.callbacks.onSkillRelease(slot, aim);
      } else if (this.aimSummonerSlot) {
        const slot = this.aimSummonerSlot;
        const aim = this.currentSummonerAim ?? {
          slot,
          dirX: 0,
          dirZ: 0,
          distanceRatio: 0,
          isQuickTap: false,
          isCancelling: true,
        };
        aim.isCancelling = true;
        this.aimPointerId = null;
        this.aimSummonerSlot = null;
        this.currentSummonerAim = null;
        this.setCancelZoneVisible(false, false);
        this.callbacks.onSummonerRelease(slot, aim);
      }
    }
  };

  private onWindowPointerUp = (e: PointerEvent): void => {
    // 1. Release independent attack pointer if matched
    this.releaseAttackPointer(e.pointerId);

    // 2. Release movement joystick pointer
    if (e.pointerId === this.movePointerId) {
      this.releaseMovementJoystick();
    }

    // 3. Release skill or summoner aiming pointer
    if (e.pointerId === this.aimPointerId && this.aimSlot) {
      const slot = this.aimSlot;
      const pt = viewportStage.toStagePoint(e.clientX, e.clientY);
      const aim = this.currentAim ?? {
        slot,
        dirX: 0,
        dirZ: 0,
        distanceRatio: 0.65,
        isQuickTap: true,
        isCancelling: this.isPointInsideCancelZone(pt.x, pt.y),
      };
      aim.isCancelling = aim.isCancelling || this.isPointInsideCancelZone(pt.x, pt.y);

      this.aimPointerId = null;
      this.aimSlot = null;
      this.currentAim = null;
      this.setCancelZoneVisible(false, false);
      this.callbacks.onSkillRelease(slot, aim);
    } else if (e.pointerId === this.aimPointerId && this.aimSummonerSlot) {
      const slot = this.aimSummonerSlot;
      const pt = viewportStage.toStagePoint(e.clientX, e.clientY);
      const aim = this.currentSummonerAim ?? {
        slot,
        dirX: 0,
        dirZ: 0,
        distanceRatio: 0.85,
        isQuickTap: true,
        isCancelling: this.isPointInsideCancelZone(pt.x, pt.y),
      };
      aim.isCancelling = aim.isCancelling || this.isPointInsideCancelZone(pt.x, pt.y);

      this.aimPointerId = null;
      this.aimSummonerSlot = null;
      this.currentSummonerAim = null;
      this.setCancelZoneVisible(false, false);
      this.callbacks.onSummonerRelease(slot, aim);
    }
  };

  private isPointInsideCancelZone(stageX: number, stageY: number): boolean {
    if (!this.cancelZoneEl) return false;
    const rect = viewportStage.toStageRect(this.cancelZoneEl.getBoundingClientRect());
    const pad = 18; // generous mobile hit padding
    return (
      stageX >= rect.left - pad &&
      stageX <= rect.right + pad &&
      stageY >= rect.top - pad &&
      stageY <= rect.bottom + pad
    );
  }

  private setCancelZoneVisible(visible: boolean, active: boolean): void {
    if (!this.cancelZoneEl) return;
    this.cancelZoneEl.classList.toggle('visible', visible);
    this.cancelZoneEl.classList.toggle('active', active);
  }

  public getDiagnostics(): {
    enabled: boolean;
    active: boolean;
    movePointerId: number | null;
    moveFallbackTouchId: number | null;
    joystickVisible: boolean;
    isIdleGuide: boolean;
    lastMoveVecX: number;
    lastMoveVecZ: number;
    pointerCancelRecoveredCount: number;
    activeTouchCount: number;
  } {
    return {
      enabled: this.enabled,
      active: this.isMoveActive(),
      movePointerId: this.movePointerId,
      moveFallbackTouchId: this.moveFallbackTouchId,
      joystickVisible: !this.joystickLayer.classList.contains('hidden'),
      isIdleGuide: this.joystickBase.classList.contains('idle-guide'),
      lastMoveVecX: Number(this.lastMoveVecX.toFixed(3)),
      lastMoveVecZ: Number(this.lastMoveVecZ.toFixed(3)),
      pointerCancelRecoveredCount: this.pointerCancelRecoveredCount,
      activeTouchCount: this.activeTouches.size,
    };
  }

  public resetAll(): void {
    this.movePointerId = null;
    this.moveFallbackTouchId = null;
    this.moveTouchId = null;
    this.moveSawNativeTouch = false;
    this.stopWatchdog();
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
    this.joystickBase.classList.remove('idle-guide');
    this.setCancelZoneVisible(false, false);
    this.lastMoveVecX = 0;
    this.lastMoveVecZ = 0;
    this.callbacks.onMoveVector(0, 0);
    this.callbacks.onAutoAttackEnd();
  }

  public dispose(): void {
    this.resetAll();
    this.unsubViewport?.();
    this.unsubViewport = null;
    window.removeEventListener('pointerdown', this.onWindowPointerDown);
    window.removeEventListener('pointermove', this.onWindowPointerMove);
    window.removeEventListener('pointerup', this.onWindowPointerUp);
    window.removeEventListener('pointercancel', this.onWindowPointerCancel);
    window.removeEventListener('touchstart', this.onWindowTouchStart);
    window.removeEventListener('touchmove', this.onWindowTouchMove);
    window.removeEventListener('touchend', this.onWindowTouchEnd);
    window.removeEventListener('touchcancel', this.onWindowTouchEnd);
    window.removeEventListener('resize', this.onWindowResize);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
  }
}
