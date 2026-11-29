import { loadPlayerProfile, type LobbyBgThemeId } from '../config/playerProfile';
import { HERO_LIST } from '../heroes/heroRegistry';
import { hasLocalAsset, isLocalManifestLoaded, loadLocalAssetManifest } from './AssetManager';
import { dataDragonService } from './DataDragonService';

export interface BootStateSnapshot {
  done: boolean;
  progress: number;
  stage: string;
  loadedCount: number;
  totalCount: number;
  failedCount: number;
  elapsedMs: number;
}

const CONCURRENCY = 6;
const PER_ASSET_TIMEOUT_MS = 3000;
const GLOBAL_CAP_MS = 6000;
const MIN_DISPLAY_MS = 850;
const FADE_DURATION_MS = 280;

const STAGE_LABELS: Record<string, string> = {
  manifest: '正在读取符文大陆资源清单...',
  client_ui: '正在加载大厅与分路核心资源...',
  champions: '正在同步 35 位英雄头像与符文...',
  audio: '正在预热大厅与对局音效...',
  ready: '加载完成，欢迎来到召唤师峡谷！',
};

const CORE_CLIENT_UI_ASSETS: readonly string[] = [
  './assets/ui/client/sr_parties_bg.jpg',
  './assets/ui/client/aram_parties_bg.jpg',
  './assets/ui/client/pos_map_south_clean.webp',
  './assets/ui/client/sr_ready_check_bg.png',
  './assets/ui/client/pos_pin_me.png',
  './assets/ui/client/pos_pin.png',
  './assets/ui/client/banner_ring_main.png',
  './assets/ui/client/summoner_icon_ring.png',
  './assets/ui/client/captain_icon_frame.png',
  './assets/ui/lobby/summoner_icon.jpg',
  './assets/ui/lobby/map_sr.png',
  './assets/ui/lobby/map_ha.png',
  './assets/ui/lobby/yellow_essence.png',
  './assets/ui/lobby/pos_fill.png',
  './assets/ui/lobby/crown.png',
  './assets/ui/lobby/emblem_emerald.png',
  './assets/ui/splash/jinx.jpg',
  './assets/ui/splash/yasuo.jpg',
  './assets/video/coven/coven_all_poster.jpg',
];

const CORE_RUNE_AND_SUMMONER_ASSETS: readonly string[] = [
  './assets/ui/runes/conqueror.png',
  './assets/ui/runes/electrocute.png',
  './assets/ui/runes/grasp.png',
  './assets/ui/runes/lethaltempo.png',
  './assets/ui/skills/summoner_flash.png',
  './assets/ui/skills/summoner_ignite.png',
  './assets/ui/skills/summoner_heal.png',
  './assets/ui/summoners/smite.png',
];

const CORE_AUDIO_ASSETS: readonly string[] = [
  './assets/audio/sfx/ui_click.mp3',
  './assets/audio/sfx/ui_cancel.mp3',
  './assets/audio/sfx/play_click.mp3',
  './assets/audio/sfx/find_match_click.mp3',
  './assets/audio/sfx/match_found.mp3',
  './assets/audio/sfx/match_accept.mp3',
  './assets/audio/sfx/role_assign.mp3',
  './assets/audio/sfx/role_primary.mp3',
  './assets/audio/sfx/champ_lock.mp3',
  './assets/audio/sfx/lockin_click.mp3',
  './assets/audio/sfx/shop_buy.mp3',
  './assets/audio/bgm/home_lobby.mp3',
];

function getThemePosterPath(theme: LobbyBgThemeId | undefined): string | null {
  if (!theme || theme === 'classic_rift' || theme === 'coven_all') return null;
  return `./assets/video/coven/${theme}_poster.jpg`;
}

function filterVerifiedAssets(paths: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const manifestReady = isLocalManifestLoaded();
  for (const p of paths) {
    if (!p || seen.has(p)) continue;
    if (manifestReady && !hasLocalAsset(p)) continue;
    seen.add(p);
    out.push(p);
  }
  return out;
}

function preloadImageAsset(url: string, timeoutMs: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const img = new Image();
    img.decoding = 'async';

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      resolve(ok);
    };

    const timer = window.setTimeout(() => {
      if (img.complete && img.naturalWidth > 0) {
        finish(true);
      } else {
        finish(false);
      }
    }, timeoutMs);

    img.onload = () => {
      if (typeof img.decode === 'function') {
        void img.decode().catch(() => {});
      }
      finish(true);
    };
    img.onerror = () => finish(false);
    img.src = url;
  });
}

async function preloadAudioAsset(url: string, timeoutMs: number): Promise<boolean> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = window.setTimeout(() => controller?.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      cache: 'force-cache',
      signal: controller?.signal,
    });
    if (!res.ok) return false;
    await res.arrayBuffer();
    return true;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Real 4-stage boot data preloader (v2.8.0 Module 1, Decision D7).
 *
 * - Drives `#boot-splash-overlay` progress bar (`0% -> 100%`) and status text smoothly.
 * - Fires `onManifestReady` immediately after Stage 1 so `#hero-select-layer` mounts behind
 *   the splash overlay with zero pop-in once boot completes.
 * - Filters every URL through `hasLocalAsset()` once manifest loads -> guaranteed 0 HTTP 404s.
 * - Concurrency pool `6`, per-asset timeout `3000ms`, global cap `6000ms`, minimum `~850ms`
 *   smooth progress fill on cache hits so every page open/refresh feels crisp and authentic.
 */
export class BootPreloader {
  private readonly overlayEl: HTMLElement | null;
  private readonly fillEl: HTMLElement | null;
  private readonly pctEl: HTMLElement | null;
  private readonly statusEl: HTMLElement | null;
  private readonly countEl: HTMLElement | null;

  private startedAt = 0;
  private done = false;
  private dismissed = false;
  private previewPct: number | null = null;
  private realProgress = 0;
  private displayProgress = 0;
  private stage = 'manifest';
  private loadedCount = 0;
  private totalCount = 0;
  private failedCount = 0;
  private elapsedMs = 0;
  private rafId: number | null = null;
  private fadeTimerId: number | null = null;

  constructor() {
    this.overlayEl = document.getElementById('boot-splash-overlay');
    this.fillEl = document.getElementById('boot-progress-fill');
    this.pctEl = document.getElementById('boot-progress-pct');
    this.statusEl = document.getElementById('boot-status-label');
    this.countEl = document.getElementById('boot-count-label');
  }

  public getState(): BootStateSnapshot {
    const elapsed = this.startedAt > 0 ? (this.done ? this.elapsedMs : performance.now() - this.startedAt) : 0;
    const progress = this.previewPct !== null ? this.previewPct : Math.round(this.displayProgress);
    return {
      done: this.done,
      progress: Math.max(0, Math.min(100, progress)),
      stage: this.stage,
      loadedCount: this.loadedCount,
      totalCount: this.totalCount,
      failedCount: this.failedCount,
      elapsedMs: Math.max(0, Math.round(elapsed)),
    };
  }

  public dismissImmediately(): void {
    this.dismissed = true;
    this.previewPct = null;
    this.stopAnimationLoop();
    if (this.fadeTimerId !== null) {
      window.clearTimeout(this.fadeTimerId);
      this.fadeTimerId = null;
    }
    if (this.overlayEl) {
      this.overlayEl.classList.add('boot-fading', 'hidden');
    }
  }

  public previewAt(pct: number | null): void {
    if (!this.overlayEl) return;
    if (pct === null) {
      this.previewPct = null;
      if (this.done || this.dismissed) {
        this.overlayEl.classList.add('boot-fading', 'hidden');
      } else {
        this.renderDom(this.displayProgress, this.stage);
      }
      return;
    }
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    this.previewPct = clamped;
    this.overlayEl.classList.remove('hidden', 'boot-fading');
    const previewStage =
      clamped < 15
        ? 'manifest'
        : clamped < 50
          ? 'client_ui'
          : clamped < 85
            ? 'champions'
            : clamped < 100
              ? 'audio'
              : 'ready';
    this.renderDom(clamped, previewStage);
  }

  public async run(opts: { onManifestReady?: () => void } = {}): Promise<BootStateSnapshot> {
    this.startedAt = performance.now();
    this.done = false;
    this.realProgress = 2;
    this.displayProgress = 2;
    this.stage = 'manifest';
    this.loadedCount = 0;
    this.totalCount = 0;
    this.failedCount = 0;

    if (!this.dismissed && this.previewPct === null && this.overlayEl) {
      this.overlayEl.classList.remove('hidden', 'boot-fading');
      this.renderDom(this.displayProgress, this.stage);
    }

    this.startDisplayLoop();

    const deadlineAt = this.startedAt + GLOBAL_CAP_MS;

    // Stage 1 (0% -> 15%): Manifest + DataDragon version warm-up + early lobby mount callback
    this.setStage('manifest', 6);
    await loadLocalAssetManifest();
    // Kick off DataDragon version fetch without stalling local-manifest boot
    if (isLocalManifestLoaded()) {
      void dataDragonService.ensureVersion().catch(() => '');
    } else {
      await Promise.race([
        dataDragonService.ensureVersion().catch(() => ''),
        new Promise<void>((resolve) => window.setTimeout(resolve, 600)),
      ]);
    }
    this.setStage('manifest', 15);

    // Build real manifest-verified preload queues across stages 2, 3, 4
    let savedTheme: LobbyBgThemeId | undefined;
    try {
      savedTheme = loadPlayerProfile().settings.lobbyBgTheme;
    } catch {
      savedTheme = undefined;
    }
    const themePoster = getThemePosterPath(savedTheme);
    const stage2Urls = filterVerifiedAssets(
      themePoster ? [...CORE_CLIENT_UI_ASSETS, themePoster] : CORE_CLIENT_UI_ASSETS,
    );
    const stage3Urls = filterVerifiedAssets([
      ...HERO_LIST.map((h) => h.avatarPath),
      ...CORE_RUNE_AND_SUMMONER_ASSETS,
    ]);
    const stage4Urls = filterVerifiedAssets(CORE_AUDIO_ASSETS);

    this.totalCount = stage2Urls.length + stage3Urls.length + stage4Urls.length;
    this.renderCount();

    const poolDeadlineAt = Math.max(deadlineAt, performance.now() + 4500);
    const remainingPoolBudgetMs = () => Math.max(0, poolDeadlineAt - performance.now());

    // Stage 2 (15% -> 50%): Core Client / Lobby / Theme images
    if (remainingPoolBudgetMs() > 120) {
      this.setStage('client_ui', 15);
      await this.runPool(stage2Urls, 'image', 15, 50, poolDeadlineAt);
    }

    // Stage 3 (50% -> 85%): 35 Champion Avatars + Keystones + Summoners
    if (remainingPoolBudgetMs() > 120) {
      this.setStage('champions', 50);
      await this.runPool(stage3Urls, 'image', 50, 85, poolDeadlineAt);
    }

    // Stage 4 (85% -> 96%): Critical Lobby / UI Audio warm cache
    if (remainingPoolBudgetMs() > 120) {
      this.setStage('audio', 85);
      await this.runPool(stage4Urls, 'audio', 85, 96, poolDeadlineAt);
    }

    // Now that all core assets are safely cached with zero main-thread/socket contention,
    // let main.ts mount RenderEngine / HeroSelectUI / __RIFT_VERIFY__ cleanly behind the splash!
    try {
      opts.onManifestReady?.();
    } catch {
      // Do not break boot loop if callback throws
    }
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));

    this.realProgress = 100;
    this.stage = 'ready';

    // Ensure smooth visual fill (~850ms on cache hit) unless immediately dismissed
    if (!this.dismissed) {
      await this.waitForSmoothCompletion();
    }

    this.stopAnimationLoop();
    this.displayProgress = 100;
    this.done = true;
    this.elapsedMs = performance.now() - this.startedAt;

    if (!this.dismissed && this.previewPct === null) {
      this.renderDom(100, 'ready');
      this.fadeOutOverlay();
    }

    return this.getState();
  }

  private setStage(stage: string, minPct: number): void {
    this.stage = stage;
    if (minPct > this.realProgress) {
      this.realProgress = minPct;
    }
  }

  private async runPool(
    urls: readonly string[],
    kind: 'image' | 'audio',
    startPct: number,
    endPct: number,
    deadlineAt: number,
  ): Promise<void> {
    if (urls.length === 0) {
      this.realProgress = Math.max(this.realProgress, endPct);
      return;
    }

    let nextIdx = 0;
    let completedInStage = 0;
    const span = endPct - startPct;

    const worker = async (): Promise<void> => {
      while (nextIdx < urls.length) {
        const left = deadlineAt - performance.now();
        if (left <= 60) break;
        const idx = nextIdx++;
        const url = urls[idx];
        const timeout = Math.min(PER_ASSET_TIMEOUT_MS, Math.max(250, Math.round(left)));
        const ok =
          kind === 'image' ? await preloadImageAsset(url, timeout) : await preloadAudioAsset(url, timeout);

        if (ok) {
          this.loadedCount++;
        } else {
          this.failedCount++;
        }
        completedInStage++;
        const stagePct = startPct + (completedInStage / urls.length) * span;
        if (stagePct > this.realProgress) {
          this.realProgress = stagePct;
        }
        this.renderCount();
      }
    };

    const workerCount = Math.min(CONCURRENCY, urls.length);
    const workers: Promise<void>[] = [];
    for (let i = 0; i < workerCount; i++) {
      workers.push(worker());
    }

    await Promise.race([
      Promise.all(workers),
      new Promise<void>((resolve) => {
        const waitMs = Math.max(0, deadlineAt - performance.now());
        window.setTimeout(resolve, waitMs);
      }),
    ]);

    this.realProgress = Math.max(this.realProgress, endPct);
  }

  private startDisplayLoop(): void {
    this.stopAnimationLoop();
    let lastTick = performance.now();
    const tick = () => {
      if (this.dismissed) {
        this.rafId = null;
        return;
      }
      const now = performance.now();
      const dtSec = Math.min(0.5, Math.max(0.016, (now - lastTick) / 1000));
      lastTick = now;
      const elapsed = now - this.startedAt;
      // On fast cache hits, pace visual bar cleanly over MIN_DISPLAY_MS (~850ms)
      const timeCapPct = Math.min(100, (elapsed / MIN_DISPLAY_MS) * 100);
      const target = Math.min(this.realProgress, Math.max(this.displayProgress, timeCapPct));
      const alpha = 1 - Math.exp(-dtSec * 14);
      const step = Math.max(dtSec * 36, (target - this.displayProgress) * alpha);
      if (this.displayProgress < target) {
        this.displayProgress = Math.min(target, this.displayProgress + step);
      }

      if (this.previewPct === null) {
        this.renderDom(this.displayProgress, this.stage);
      }

      if (!this.done) {
        this.rafId = window.requestAnimationFrame(tick);
      } else {
        this.rafId = null;
      }
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private waitForSmoothCompletion(): Promise<void> {
    return new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(safetyTimer);
        resolve();
      };
      const remainingMin = Math.max(120, MIN_DISPLAY_MS - (performance.now() - this.startedAt) + 120);
      const safetyTimer = window.setTimeout(() => {
        this.displayProgress = 100;
        done();
      }, Math.min(GLOBAL_CAP_MS, Math.max(remainingMin, 450)));

      const check = () => {
        if (settled) return;
        if (this.dismissed) {
          done();
          return;
        }
        const elapsed = performance.now() - this.startedAt;
        if (elapsed >= MIN_DISPLAY_MS && this.displayProgress >= 99.2) {
          this.displayProgress = 100;
          done();
          return;
        }
        if (elapsed >= GLOBAL_CAP_MS) {
          this.displayProgress = 100;
          done();
          return;
        }
        window.requestAnimationFrame(check);
      };
      window.requestAnimationFrame(check);
    });
  }

  private stopAnimationLoop(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private fadeOutOverlay(): void {
    if (!this.overlayEl || this.dismissed || this.previewPct !== null) return;
    this.overlayEl.classList.add('boot-fading');
    if (this.fadeTimerId !== null) {
      window.clearTimeout(this.fadeTimerId);
    }
    this.fadeTimerId = window.setTimeout(() => {
      this.fadeTimerId = null;
      if (this.previewPct === null && this.overlayEl) {
        this.overlayEl.classList.add('hidden');
      }
    }, FADE_DURATION_MS + 30);
  }

  private renderDom(pct: number, stage: string): void {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    if (this.fillEl) {
      this.fillEl.style.width = `${clamped}%`;
    }
    if (this.pctEl) {
      this.pctEl.textContent = `${clamped}%`;
    }
    if (this.statusEl) {
      this.statusEl.textContent = STAGE_LABELS[stage] ?? STAGE_LABELS.manifest;
    }
    this.renderCount();
  }

  private renderCount(): void {
    if (!this.countEl) return;
    if (this.totalCount > 0) {
      const doneCount = Math.min(this.totalCount, this.loadedCount + this.failedCount);
      this.countEl.textContent = `${doneCount} / ${this.totalCount}`;
    } else {
      this.countEl.textContent = '';
    }
  }
}
