export interface StageSize {
  width: number;
  height: number;
  isVirtualLandscape: boolean;
  physicalW: number;
  physicalH: number;
}

export interface StagePoint {
  x: number;
  y: number;
}

export interface StageRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface ViewportStageDiagnostics extends StageSize {
  hasVirtualLandscapeClass: boolean;
  hasCompactLandscapeClass: boolean;
  isTouchDevice: boolean;
  fullscreenRequested: boolean;
  isFullscreen: boolean;
}

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
};

type FullscreenHtmlElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

type LockableOrientation = ScreenOrientation & {
  lock?: (orientation: string) => Promise<void>;
};

/**
 * Full-bleed auto-landscape stage manager (v2.8.0 Module 6, Decision D1).
 *
 * - Eliminates `#orientation-overlay` completely: portrait viewports (`ph > pw * 1.02`)
 *   immediately render inside a 90° clockwise full-bleed virtual landscape stage (`html.virtual-landscape`)
 *   whose CSS container (`#app { container: stage / size; }`) exposes logical landscape width/height.
 * - Maps physical client coordinates & DOMRects cleanly into logical stage space via exact
 *   90° CW inverse transforms (`x = clientY`, `y = physicalW - clientX`).
 * - Strictly on mobile/touch devices (`'ontouchstart' in window || navigator.maxTouchPoints > 0`),
 *   attempts silent landscape orientation lock at startup and silent fullscreen + landscape lock
 *   on first user pointer interaction (never blocking clicks; desktop stays normal windowed).
 * - Exits `html.virtual-landscape` immediately upon physical landscape rotation and notifies subscribers.
 */
export class ViewportStage {
  private state: StageSize;
  private initialized = false;
  private attemptedAutoFullscreen = false;
  private readonly listeners = new Set<(size: StageSize) => void>();
  private settleTimers: number[] = [];
  private rafSyncId: number | null = null;

  constructor() {
    this.state = this.measure();
  }

  public init(): void {
    if (this.initialized) {
      this.sync();
      return;
    }
    this.initialized = true;
    this.sync();

    window.addEventListener('resize', this.scheduleSync, { passive: true });
    window.addEventListener('orientationchange', this.onOrientationChange, { passive: true });
    window.visualViewport?.addEventListener('resize', this.scheduleSync, { passive: true });
    document.addEventListener('fullscreenchange', this.scheduleSync, { passive: true });
    document.addEventListener('webkitfullscreenchange', this.scheduleSync, { passive: true });

    // D1 locked rule: mobile/touch devices ONLY — never request fullscreen on non-touch desktop
    if (this.isMobileTouchDevice()) {
      this.trySilentOrientationLock();
      window.addEventListener('pointerdown', this.onFirstTouchPointerDown, {
        capture: true,
        passive: true,
      });
    }
  }

  public isMobileTouchDevice(): boolean {
    if (typeof window === 'undefined') return false;
    return 'ontouchstart' in window || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);
  }

  public hasAttemptedAutoFullscreen(): boolean {
    return this.attemptedAutoFullscreen;
  }

  public isVirtualLandscape(): boolean {
    return this.state.isVirtualLandscape;
  }

  public getSize(): StageSize {
    return { ...this.state };
  }

  public getStageSize(): StageSize {
    return this.getSize();
  }

  public getDiagnostics(): ViewportStageDiagnostics {
    const doc = document as FullscreenDocument;
    return {
      ...this.state,
      hasVirtualLandscapeClass: document.documentElement.classList.contains('virtual-landscape'),
      hasCompactLandscapeClass: document.documentElement.classList.contains('compact-landscape'),
      isTouchDevice: this.isMobileTouchDevice(),
      fullscreenRequested: this.attemptedAutoFullscreen,
      isFullscreen: Boolean(doc.fullscreenElement || doc.webkitFullscreenElement),
    };
  }

  public toStagePoint(clientX: number, clientY: number): StagePoint {
    if (!this.state.isVirtualLandscape) {
      return { x: clientX, y: clientY };
    }
    return {
      x: clientY,
      y: this.state.physicalW - clientX,
    };
  }

  public toStageRect(rect: DOMRect): StageRect {
    if (!this.state.isVirtualLandscape) {
      return {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      };
    }
    const left = rect.top;
    const right = rect.bottom;
    const top = this.state.physicalW - rect.right;
    const bottom = this.state.physicalW - rect.left;
    return {
      left,
      top,
      right,
      bottom,
      width: Math.max(0, right - left),
      height: Math.max(0, bottom - top),
    };
  }

  public onChange(cb: (size: StageSize) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  public sync(): void {
    const next = this.measure();
    const prev = this.state;
    const changed =
      next.width !== prev.width ||
      next.height !== prev.height ||
      next.isVirtualLandscape !== prev.isVirtualLandscape ||
      next.physicalW !== prev.physicalW ||
      next.physicalH !== prev.physicalH;

    this.state = next;

    const root = document.documentElement;
    root.classList.toggle('virtual-landscape', next.isVirtualLandscape);
    root.classList.toggle('compact-landscape', next.height <= 460);
    root.style.setProperty('--stage-w', `${next.width}px`);
    root.style.setProperty('--stage-h', `${next.height}px`);

    if (changed) {
      const snapshot = { ...next };
      for (const cb of this.listeners) {
        try {
          cb(snapshot);
        } catch {
          // Isolate listener errors so other viewport consumers still sync
        }
      }
    }
  }

  public tryAutoFullscreenAndLandscape(): void {
    if (!this.isMobileTouchDevice()) return;
    this.attemptedAutoFullscreen = true;

    try {
      const doc = document as FullscreenDocument;
      const docEl = document.documentElement as FullscreenHtmlElement;
      const isAlreadyFs = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
      if (!isAlreadyFs) {
        if (typeof docEl.requestFullscreen === 'function') {
          const p = docEl.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
          if (p && typeof p.catch === 'function') {
            void p.catch(() => {});
          }
        } else if (typeof docEl.webkitRequestFullscreen === 'function') {
          const p = docEl.webkitRequestFullscreen();
          if (p && typeof (p as Promise<void>).catch === 'function') {
            void (p as Promise<void>).catch(() => {});
          }
        }
      }
    } catch {
      // Silently ignore rejected or unsupported fullscreen calls
    }

    this.trySilentOrientationLock();
  }

  private trySilentOrientationLock(): void {
    if (!this.isMobileTouchDevice()) return;
    try {
      const orient = screen.orientation as LockableOrientation | undefined;
      if (orient && typeof orient.lock === 'function') {
        const p = orient.lock('landscape');
        if (p && typeof p.catch === 'function') {
          void p.catch(() => {});
        }
      }
    } catch {
      // Silently ignore browsers where orientation.lock is unavailable (e.g. iOS Safari)
    }
  }

  private measure(): StageSize {
    if (typeof window === 'undefined') {
      return { width: 1280, height: 720, isVirtualLandscape: false, physicalW: 1280, physicalH: 720 };
    }
    const vv = window.visualViewport;
    const rawW = vv && vv.width > 0 ? vv.width : window.innerWidth;
    const rawH = vv && vv.height > 0 ? vv.height : window.innerHeight;
    const physicalW = Math.max(1, Math.round(rawW || 1280));
    const physicalH = Math.max(1, Math.round(rawH || 720));
    const isVirtualLandscape = physicalH > physicalW * 1.02;
    const width = isVirtualLandscape ? physicalH : physicalW;
    const height = isVirtualLandscape ? physicalW : physicalH;
    return { width, height, isVirtualLandscape, physicalW, physicalH };
  }

  private onFirstTouchPointerDown = (e: PointerEvent): void => {
    if (!this.isMobileTouchDevice()) return;
    // Only trigger fullscreen on genuine touch/pen interaction (never desktop mouse)
    if (e.pointerType === 'mouse') return;
    window.removeEventListener('pointerdown', this.onFirstTouchPointerDown, { capture: true });
    this.tryAutoFullscreenAndLandscape();
  };

  private scheduleSync = (): void => {
    if (this.rafSyncId !== null) return;
    this.rafSyncId = window.requestAnimationFrame(() => {
      this.rafSyncId = null;
      this.sync();
    });
  };

  private onOrientationChange = (): void => {
    this.sync();
    this.clearSettleTimers();
    this.settleTimers.push(
      window.setTimeout(() => this.sync(), 120),
      window.setTimeout(() => this.sync(), 350),
    );
  };

  private clearSettleTimers(): void {
    for (const id of this.settleTimers) {
      window.clearTimeout(id);
    }
    this.settleTimers = [];
  }

  public dispose(): void {
    if (!this.initialized) return;
    this.initialized = false;
    window.removeEventListener('resize', this.scheduleSync);
    window.removeEventListener('orientationchange', this.onOrientationChange);
    window.visualViewport?.removeEventListener('resize', this.scheduleSync);
    document.removeEventListener('fullscreenchange', this.scheduleSync);
    document.removeEventListener('webkitfullscreenchange', this.scheduleSync);
    window.removeEventListener('pointerdown', this.onFirstTouchPointerDown, { capture: true });
    this.clearSettleTimers();
    if (this.rafSyncId !== null) {
      window.cancelAnimationFrame(this.rafSyncId);
      this.rafSyncId = null;
    }
  }
}

export const viewportStage = new ViewportStage();
