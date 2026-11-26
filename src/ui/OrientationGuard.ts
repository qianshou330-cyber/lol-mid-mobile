/**
 * Prompts mobile users in portrait mode to rotate to landscape for ergonomic
 * two-thumb MOBA play, while offering a fullscreen lock helper and dismiss option.
 */
export class OrientationGuard {
  private readonly overlay: HTMLElement;
  private dismissed = false;

  constructor() {
    this.overlay = document.getElementById('orientation-overlay')!;
    const btnFullscreen = document.getElementById('btn-request-fullscreen');
    const btnDismiss = document.getElementById('btn-dismiss-orientation');

    btnFullscreen?.addEventListener('click', () => {
      void this.tryLockLandscape();
    });

    btnDismiss?.addEventListener('click', () => {
      this.dismissed = true;
      this.overlay.classList.add('hidden');
    });

    window.addEventListener('resize', this.check);
    window.addEventListener('orientationchange', this.check);
    this.check();
  }

  private check = (): void => {
    const isNarrowTouch = ('ontouchstart' in window || navigator.maxTouchPoints > 0) && window.innerWidth < 520;
    const isPortrait = isNarrowTouch && window.innerHeight > window.innerWidth * 1.15;
    if (!isPortrait) {
      this.dismissed = false;
      this.overlay.classList.add('hidden');
      return;
    }
    if (!this.dismissed) {
      this.overlay.classList.remove('hidden');
    }
  };

  private async tryLockLandscape(): Promise<void> {
    try {
      const el = document.documentElement;
      if (el.requestFullscreen) {
        await el.requestFullscreen();
      }
      const orient = screen.orientation as ScreenOrientation & {
        lock?: (o: string) => Promise<void>;
      };
      if (orient?.lock) {
        await orient.lock('landscape');
      }
    } catch {
      // Ignore if browser disallows orientation lock
    }
    this.check();
  }

  public dispose(): void {
    window.removeEventListener('resize', this.check);
    window.removeEventListener('orientationchange', this.check);
  }
}
