import { BLUE_FOUNTAIN_POS, LANE_HALF_LENGTH, RED_FOUNTAIN_POS, SQRT1_2 } from '../config/constants';
import { RIFT_FOUNTAINS, RIFT_WORLD_SIZE, riftWorldToUv, uvToRiftWorld } from '../config/riftMap';
import { HERO_LIST } from '../heroes/heroRegistry';
import type { HeroId } from '../types/hero';
import type {
  MapTheme,
  MinimapPingRipple,
  MinimapUnitDot,
  MinimapVisionCircle,
  PingKind,
} from '../types/game';
import { viewportStage } from './ViewportStage';

export interface MinimapCallbacks {
  onPeekWorld?: (worldX: number, worldZ: number) => void;
  onPeekEnd?: () => void;
}

/**
 * Authentic Wild Rift corner minimap backed 100% by official Riot textures:
 * - Official 3-lane Rift map (sr_minimap.webp) & Howling Abyss (aram_minimap.webp)
 * - Smooth offscreen Fog of War shadow mask with real-time allied vision punch-outs
 * - Official CommunityDragon UX icons for Turrets (v2), Inhibitors (v2), Nexuses (v2),
 *   Fountain Shops, Jungle Camps, Interactive Plants, Dragon, Baron, Wards & Tactical Pings!
 * - Cached circular Official Riot Champion Portraits for all 35 Heroes
 * - Live Ping ripples, Camera Viewport box, and press-and-drag camera scouting!
 */
export class MinimapOverlay {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly backdropCanvas: HTMLCanvasElement;
  private readonly backdropCtx: CanvasRenderingContext2D;
  private readonly fogCanvas: HTMLCanvasElement;
  private readonly fogCtx: CanvasRenderingContext2D;
  private readonly callbacks: MinimapCallbacks;

  private readonly srImg = new Image();
  private readonly aramImg = new Image();
  private readonly towerImg = new Image();
  private readonly inhibImg = new Image();
  private readonly nexusImg = new Image();
  private readonly campImg = new Image();
  private readonly blueBuffImg = new Image();
  private readonly redBuffImg = new Image();
  private readonly dragonImg = new Image();
  private readonly baronImg = new Image();
  private readonly scuttleImg = new Image();
  private readonly smallCampImg = new Image();
  private readonly timerGreyImg = new Image();
  private readonly timerYellowImg = new Image();
  private readonly wardBlueImg = new Image();
  private readonly champDeadImg = new Image();
  private readonly shopImg = new Image();
  private readonly plantImg = new Image();
  private readonly pingImgs: Record<PingKind, HTMLImageElement> = {
    attack: new Image(),
    retreat: new Image(),
    omw: new Image(),
    assist: new Image(),
  };
  private readonly pingLoaded: Record<PingKind, boolean> = {
    attack: false,
    retreat: false,
    omw: false,
    assist: false,
  };

  private srLoaded = false;
  private aramLoaded = false;
  private campLoaded = false;
  private blueBuffLoaded = false;
  private redBuffLoaded = false;
  private dragonLoaded = false;
  private baronLoaded = false;
  private scuttleLoaded = false;
  private smallCampLoaded = false;
  private timerGreyLoaded = false;
  private timerYellowLoaded = false;
  private wardLoaded = false;
  private champDeadLoaded = false;
  private shopLoaded = false;
  private plantLoaded = false;
  private cachedTheme: MapTheme | null = null;
  private backdropDirty = true;
  private mirroredView = false;
  private draggingPeek = false;
  private activePointerId: number | null = null;

  public setMirroredView(mirrored: boolean): void {
    if (this.mirroredView !== mirrored) {
      this.mirroredView = mirrored;
      this.backdropDirty = true;
    }
  }

  private blueTowerIcon: HTMLCanvasElement | null = null;
  private redTowerIcon: HTMLCanvasElement | null = null;
  private blueInhibIcon: HTMLCanvasElement | null = null;
  private redInhibIcon: HTMLCanvasElement | null = null;
  private blueNexusIcon: HTMLCanvasElement | null = null;
  private redNexusIcon: HTMLCanvasElement | null = null;

  /** Pre-clipped circular offscreen official Riot hero portraits keyed by `${heroId}_${tone}` */
  private readonly portraitCache = new Map<string, HTMLCanvasElement>();
  /** Pre-baked 64x64 radial feather stamp (replaces 40+ per-frame CanvasRadialGradient allocations!) */
  private readonly visionStampCanvas: HTMLCanvasElement;
  private lastRenderAtMs = 0;

  constructor(canvas: HTMLCanvasElement, callbacks: MinimapCallbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.callbacks = callbacks;

    this.backdropCanvas = document.createElement('canvas');
    this.backdropCanvas.width = canvas.width;
    this.backdropCanvas.height = canvas.height;
    this.backdropCtx = this.backdropCanvas.getContext('2d')!;

    this.fogCanvas = document.createElement('canvas');
    this.fogCanvas.width = canvas.width;
    this.fogCanvas.height = canvas.height;
    this.fogCtx = this.fogCanvas.getContext('2d')!;

    this.visionStampCanvas = document.createElement('canvas');
    this.visionStampCanvas.width = 64;
    this.visionStampCanvas.height = 64;
    const vctx = this.visionStampCanvas.getContext('2d')!;
    const stampGrad = vctx.createRadialGradient(32, 32, 17.6, 32, 32, 32);
    stampGrad.addColorStop(0, 'rgba(0,0,0,1)');
    stampGrad.addColorStop(1, 'rgba(0,0,0,0)');
    vctx.fillStyle = stampGrad;
    vctx.fillRect(0, 0, 64, 64);

    this.srImg.onload = () => {
      this.srLoaded = true;
      this.backdropDirty = true;
    };
    this.srImg.src = './assets/world/map/sr_minimap.webp';

    this.aramImg.onload = () => {
      this.aramLoaded = true;
      this.backdropDirty = true;
    };
    this.aramImg.src = './assets/world/map/aram_minimap.webp';

    this.towerImg.onload = () => {
      this.blueTowerIcon = this.buildTintedIcon(this.towerImg, '#38bdf8', 22);
      this.redTowerIcon = this.buildTintedIcon(this.towerImg, '#f43f5e', 22);
    };
    this.towerImg.onerror = () => {
      if (!this.towerImg.src.endsWith('tower.png')) this.towerImg.src = './assets/ui/minimap/tower.png';
    };
    this.towerImg.src = './assets/ui/minimap/tower_v2.png';

    this.inhibImg.onload = () => {
      this.blueInhibIcon = this.buildTintedIcon(this.inhibImg, '#38bdf8', 20);
      this.redInhibIcon = this.buildTintedIcon(this.inhibImg, '#f43f5e', 20);
    };
    this.inhibImg.onerror = () => {
      if (!this.inhibImg.src.endsWith('inhibitor.png')) this.inhibImg.src = './assets/ui/minimap/inhibitor.png';
    };
    this.inhibImg.src = './assets/ui/minimap/inhibitor_v2.png';

    this.nexusImg.onload = () => {
      this.blueNexusIcon = this.buildTintedIcon(this.nexusImg, '#38bdf8', 24);
      this.redNexusIcon = this.buildTintedIcon(this.nexusImg, '#f43f5e', 24);
    };
    this.nexusImg.onerror = () => {
      if (!this.nexusImg.src.endsWith('nexus.png')) this.nexusImg.src = './assets/ui/minimap/nexus.png';
    };
    this.nexusImg.src = './assets/ui/minimap/nexus_v2.png';

    this.campImg.onload = () => { this.campLoaded = true; };
    this.campImg.src = './assets/ui/minimap/camp.png';

    this.blueBuffImg.onload = () => { this.blueBuffLoaded = true; };
    this.blueBuffImg.src = './assets/ui/minimap/blue_buff.png';

    this.redBuffImg.onload = () => { this.redBuffLoaded = true; };
    this.redBuffImg.src = './assets/ui/minimap/red_buff.png';

    this.dragonImg.onload = () => { this.dragonLoaded = true; };
    this.dragonImg.src = './assets/ui/minimap/dragon_infernal.png';

    this.baronImg.onload = () => { this.baronLoaded = true; };
    this.baronImg.src = './assets/ui/minimap/baron.png';

    this.scuttleImg.onload = () => { this.scuttleLoaded = true; };
    this.scuttleImg.src = './assets/ui/minimap/scuttle.png';

    this.smallCampImg.onload = () => { this.smallCampLoaded = true; };
    this.smallCampImg.src = './assets/ui/minimap/small_camp.png';

    this.timerGreyImg.onload = () => { this.timerGreyLoaded = true; };
    this.timerGreyImg.src = './assets/ui/minimap/timer_grey.png';

    this.timerYellowImg.onload = () => { this.timerYellowLoaded = true; };
    this.timerYellowImg.src = './assets/ui/minimap/timer_yellow.png';

    this.wardBlueImg.onload = () => { this.wardLoaded = true; };
    this.wardBlueImg.src = './assets/ui/minimap/ward_blue.png';

    this.champDeadImg.onload = () => { this.champDeadLoaded = true; };
    this.champDeadImg.src = './assets/ui/minimap/champ_dead.png';

    this.shopImg.onload = () => { this.shopLoaded = true; };
    this.shopImg.src = './assets/ui/minimap/shop.png';

    this.plantImg.onload = () => { this.plantLoaded = true; };
    this.plantImg.src = './assets/ui/minimap/jungle_plant.png';

    (['attack', 'retreat', 'omw', 'assist'] as PingKind[]).forEach((k) => {
      this.pingImgs[k].onload = () => { this.pingLoaded[k] = true; };
      this.pingImgs[k].src = `./assets/ui/minimap/ping_${k}.png`;
    });

    // Preload all 35 official Riot hero avatars for crisp circular minimap portraits
    for (const h of HERO_LIST) {
      const img = new Image();
      img.onload = () => {
        this.portraitCache.set(`${h.id}_self`, this.buildCirclePortrait(img, '#fef08a', '#2ec46c', 22));
        this.portraitCache.set(`${h.id}_blue`, this.buildCirclePortrait(img, '#38bdf8', '#091428', 18));
        this.portraitCache.set(`${h.id}_red`, this.buildCirclePortrait(img, '#f43f5e', '#1a060a', 18));
      };
      img.src = h.avatarPath;
    }

    this.bindPeekDrag();
  }

  private bindPeekDrag(): void {
    const emitFromEvent = (e: PointerEvent) => {
      const rect = viewportStage.toStageRect(this.canvas.getBoundingClientRect());
      if (rect.width <= 0 || rect.height <= 0) return;
      const pt = viewportStage.toStagePoint(e.clientX, e.clientY);
      const rawU = Math.max(0.03, Math.min(0.97, (pt.x - rect.left) / rect.width));
      const rawV = Math.max(0.03, Math.min(0.97, (pt.y - rect.top) / rect.height));
      const u = this.mirroredView ? 1 - rawU : rawU;
      const v = this.mirroredView ? 1 - rawV : rawV;
      if (this.cachedTheme === 'aram') {
        const aramSpan = LANE_HALF_LENGTH * SQRT1_2 * 1.18;
        const wx = ((u - 0.5) / 0.44) * aramSpan;
        const wz = ((v - 0.5) / 0.44) * aramSpan;
        this.callbacks.onPeekWorld?.(wx, wz);
      } else {
        const wPos = uvToRiftWorld(u, v);
        this.callbacks.onPeekWorld?.(wPos.x, wPos.z);
      }
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.draggingPeek = true;
      this.activePointerId = e.pointerId;
      try {
        this.canvas.setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore NotFoundError on cancelled or synthetic pointer events
      }
      emitFromEvent(e);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.draggingPeek || e.pointerId !== this.activePointerId) return;
      e.stopPropagation();
      emitFromEvent(e);
    });

    const endDrag = (e: PointerEvent) => {
      if (!this.draggingPeek || e.pointerId !== this.activePointerId) return;
      this.draggingPeek = false;
      this.activePointerId = null;
      this.callbacks.onPeekEnd?.();
    };
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);
  }

  private buildTintedIcon(img: HTMLImageElement, tint: string, sz: number): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = sz;
    c.height = sz;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0, sz, sz);
    g.globalCompositeOperation = 'multiply';
    g.fillStyle = tint;
    g.fillRect(0, 0, sz, sz);
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(img, 0, 0, sz, sz);
    g.globalCompositeOperation = 'source-over';
    return c;
  }

  private buildCirclePortrait(
    img: HTMLImageElement,
    ringColor: string,
    outerGlow: string,
    sz: number,
  ): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = sz;
    c.height = sz;
    const g = c.getContext('2d')!;
    const cx = sz * 0.5;
    const r = sz * 0.44;

    g.save();
    g.beginPath();
    g.arc(cx, cx, r, 0, Math.PI * 2);
    g.clip();
    const pad = sz * 0.06;
    g.drawImage(img, -pad, -pad, sz + pad * 2, sz + pad * 2);
    g.restore();

    g.strokeStyle = outerGlow;
    g.lineWidth = 2.6;
    g.beginPath();
    g.arc(cx, cx, r, 0, Math.PI * 2);
    g.stroke();

    g.strokeStyle = ringColor;
    g.lineWidth = 1.8;
    g.beginPath();
    g.arc(cx, cx, r - 0.5, 0, Math.PI * 2);
    g.stroke();

    return c;
  }

  private rebuildBackdrop(theme: MapTheme): void {
    const w = this.backdropCanvas.width;
    const h = this.backdropCanvas.height;
    const ctx = this.backdropCtx;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = theme === 'aram' ? '#091829' : '#0b191c';
    ctx.fillRect(0, 0, w, h);

    const drawMapImage = (img: HTMLImageElement, alpha: number) => {
      ctx.save();
      ctx.globalAlpha = alpha;
      if (this.mirroredView) {
        ctx.translate(w * 0.5, h * 0.5);
        ctx.rotate(Math.PI);
        ctx.drawImage(img, -w * 0.5, -h * 0.5, w, h);
      } else {
        ctx.drawImage(img, 0, 0, w, h);
      }
      ctx.restore();
    };

    if (theme === 'aram') {
      if (this.aramLoaded) {
        drawMapImage(this.aramImg, 0.94);
      }
    } else if (this.srLoaded) {
      drawMapImage(this.srImg, 0.96);
    }

    this.cachedTheme = theme;
    this.backdropDirty = false;
  }

  public render(
    theme: MapTheme,
    units: readonly MinimapUnitDot[],
    guidePath?: readonly { x: number; z: number }[],
    visionSources?: readonly MinimapVisionCircle[],
    pings?: readonly MinimapPingRipple[],
    cameraFocus?: { x: number; z: number },
    force = false,
  ): void {
    const nowMs = performance.now();
    const themeChanged = this.cachedTheme !== theme;
    if (!force && !this.backdropDirty && !themeChanged && nowMs - this.lastRenderAtMs < 96) {
      return;
    }
    this.lastRenderAtMs = nowMs;

    if (this.backdropDirty || themeChanged) {
      this.rebuildBackdrop(theme);
    }

    const w = this.canvas.width;
    const h = this.canvas.height;
    const ctx = this.ctx;

    ctx.drawImage(this.backdropCanvas, 0, 0);

    const aramSpan = LANE_HALF_LENGTH * SQRT1_2 * 1.18;
    const mapX = (wx: number) => {
      const x = theme === 'aram' ? ((wx / aramSpan) * 0.44 + 0.5) * w : riftWorldToUv(wx, 0).u * w;
      return this.mirroredView ? w - x : x;
    };
    const mapY = (wz: number) => {
      const y = theme === 'aram' ? ((wz / aramSpan) * 0.44 + 0.5) * h : riftWorldToUv(0, wz).v * h;
      return this.mirroredView ? h - y : y;
    };

    // 0. Wild Rift Fog of War shadow overlay with pre-baked 64x64 feathered vision stamps (zero GC!)
    if (theme === 'mid' && visionSources && visionSources.length > 0) {
      const fctx = this.fogCtx;
      fctx.globalCompositeOperation = 'source-over';
      fctx.clearRect(0, 0, w, h);
      fctx.fillStyle = 'rgba(4, 10, 22, 0.54)';
      fctx.fillRect(0, 0, w, h);

      fctx.globalCompositeOperation = 'destination-out';
      const pxPerWorld = w / RIFT_WORLD_SIZE;
      for (let i = 0; i < visionSources.length; i++) {
        const vs = visionSources[i];
        const vx = mapX(vs.x);
        const vy = mapY(vs.z);
        const vr = vs.radius * pxPerWorld;
        fctx.drawImage(this.visionStampCanvas, vx - vr, vy - vr, vr * 2, vr * 2);
      }
      fctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(this.fogCanvas, 0, 0);
    }

    // 1. Glowing golden Lane Guidance Line on minimap while player walks to chosen lane
    if (guidePath && guidePath.length >= 2) {
      ctx.save();
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(mapX(guidePath[0].x), mapY(guidePath[0].z));
      for (let i = 1; i < guidePath.length; i++) {
        ctx.lineTo(mapX(guidePath[i].x), mapY(guidePath[i].z));
      }
      ctx.stroke();
      const dest = guidePath[guidePath.length - 1];
      ctx.setLineDash([]);
      ctx.strokeStyle = '#0ac8b9';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(mapX(dest.x), mapY(dest.z), 5.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 2. Official Riot Jungle Camp, Blue/Red Buff, Scuttle Crab, Infernal Dragon, Baron & Live Respawn Timers
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.kind === 'monster') {
        const px = mapX(u.x);
        const py = mapY(u.z);
        if (u.respawnSec && u.respawnSec > 0) {
          // Pre-spawn / Respawn countdown state!
          if (u.campKind === 'dragon' || u.campKind === 'herald' || u.campKind === 'baron' || u.campKind === 'crab') {
            ctx.save();
            ctx.globalAlpha = 0.45;
            if (u.campKind === 'dragon' && this.dragonLoaded) {
              ctx.drawImage(this.dragonImg, px - 6, py - 6, 12, 12);
            } else if ((u.campKind === 'baron' || u.campKind === 'herald') && this.baronLoaded) {
              ctx.drawImage(this.baronImg, px - 6.5, py - 6.5, 13, 13);
            } else if (u.campKind === 'crab' && this.scuttleLoaded) {
              ctx.drawImage(this.scuttleImg, px - 4.5, py - 4.5, 9, 9);
            }
            ctx.globalAlpha = 1;
            const mins = Math.floor(u.respawnSec / 60);
            const secs = u.respawnSec % 60;
            const label = mins > 0 ? `${mins}:${String(secs).padStart(2, '0')}` : `${secs}s`;
            ctx.font = 'bold 8.5px system-ui, -apple-system, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const tw = ctx.measureText(label).width + 5;
            ctx.fillStyle = 'rgba(6, 14, 28, 0.86)';
            ctx.fillRect(px - tw * 0.5, py + 4.5, tw, 9.5);
            ctx.fillStyle =
              u.campKind === 'baron'
                ? '#e9d5ff'
                : u.campKind === 'herald'
                  ? '#d8b4fe'
                  : u.campKind === 'dragon'
                    ? '#fdba74'
                    : '#7dd3fc';
            ctx.fillText(label, px, py + 9.4);
            ctx.restore();
          } else {
            const timerImg = u.respawnSec <= 15 ? this.timerYellowImg : this.timerGreyImg;
            const loaded = u.respawnSec <= 15 ? this.timerYellowLoaded : this.timerGreyLoaded;
            if (loaded) {
              ctx.save();
              ctx.globalAlpha = 0.85;
              ctx.drawImage(timerImg, px - 4.5, py - 4.5, 9, 9);
              ctx.restore();
            }
          }
          continue;
        }
        if (u.campKind === 'dragon' && this.dragonLoaded) {
          ctx.drawImage(this.dragonImg, px - 7, py - 7, 14, 14);
        } else if (u.campKind === 'herald') {
          ctx.save();
          ctx.fillStyle = '#a855f7';
          ctx.strokeStyle = '#f3e8ff';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(px, py, 5.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#fef08a';
          ctx.beginPath();
          ctx.arc(px, py, 1.9, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else if (u.campKind === 'baron' && this.baronLoaded) {
          ctx.drawImage(this.baronImg, px - 7.5, py - 7.5, 15, 15);
        } else if (u.campKind === 'crab' && this.scuttleLoaded) {
          ctx.drawImage(this.scuttleImg, px - 5.5, py - 5.5, 11, 11);
        } else if (u.campKind === 'blue' && this.blueBuffLoaded) {
          ctx.drawImage(this.blueBuffImg, px - 5.5, py - 5.5, 11, 11);
        } else if (u.campKind === 'red' && this.redBuffLoaded) {
          ctx.drawImage(this.redBuffImg, px - 5.5, py - 5.5, 11, 11);
        } else if (this.smallCampLoaded) {
          ctx.drawImage(this.smallCampImg, px - 4, py - 4, 8, 8);
        } else if (this.campLoaded) {
          ctx.drawImage(this.campImg, px - 4, py - 4, 8, 8);
        } else {
          ctx.fillStyle = u.campKind === 'baron' ? '#c084fc' : '#facc15';
          ctx.beginPath();
          ctx.arc(px, py, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (u.kind === 'plant') {
        const px = mapX(u.x);
        const py = mapY(u.z);
        if (this.plantLoaded) {
          ctx.save();
          ctx.globalAlpha = 0.88;
          ctx.drawImage(this.plantImg, px - 3.5, py - 3.5, 7, 7);
          ctx.restore();
        } else {
          ctx.fillStyle = u.plantKind === 'blastcone' ? '#fb923c' : u.plantKind === 'scryer' ? '#38bdf8' : '#4ade80';
          ctx.beginPath();
          ctx.arc(px, py, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (u.kind === 'ward') {
        const px = mapX(u.x);
        const py = mapY(u.z);
        if (this.wardLoaded) {
          ctx.drawImage(this.wardBlueImg, px - 5, py - 5, 10, 10);
        } else {
          ctx.fillStyle = '#38bdf8';
          ctx.beginPath();
          ctx.arc(px, py, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 2.5 Official CommunityDragon Fountain Shop Icons at Blue & Red Fountains
    if (this.shopLoaded) {
      const bf = theme === 'aram' ? BLUE_FOUNTAIN_POS : RIFT_FOUNTAINS.blue;
      const rf = theme === 'aram' ? RED_FOUNTAIN_POS : RIFT_FOUNTAINS.red;
      const bpx = mapX(bf.x);
      const bpy = mapY(bf.z);
      const rpx = mapX(rf.x);
      const rpy = mapY(rf.z);
      ctx.save();
      ctx.globalAlpha = 0.92;
      ctx.drawImage(this.shopImg, bpx - 5.5, bpy - 5.5, 11, 11);
      ctx.drawImage(this.shopImg, rpx - 5.5, rpy - 5.5, 11, 11);
      ctx.restore();
    }

    // 3. 3-Lane Minions (visible only!)
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.kind !== 'minion') continue;
      ctx.fillStyle = u.team === 'blue' ? '#60a5fa' : '#f87171';
      ctx.beginPath();
      ctx.arc(mapX(u.x), mapY(u.z), 1.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Official Riot Inhibitor & Nexus Minimap Icons
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.kind !== 'inhibitor' && u.kind !== 'nexus') continue;
      const px = mapX(u.x);
      const py = mapY(u.z);
      if (u.kind === 'nexus') {
        const icon = u.team === 'blue' ? this.blueNexusIcon : this.redNexusIcon;
        if (icon) {
          ctx.drawImage(icon, px - 7, py - 7, 14, 14);
          continue;
        }
      } else {
        const icon = u.team === 'blue' ? this.blueInhibIcon : this.redInhibIcon;
        if (icon) {
          ctx.drawImage(icon, px - 5.5, py - 5.5, 11, 11);
          continue;
        }
      }
      ctx.fillStyle = u.team === 'blue' ? '#38bdf8' : '#f43f5e';
      ctx.strokeStyle = '#091428';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(px, py, u.kind === 'nexus' ? 5.2 : 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // 5. Official Riot Turret Minimap Icons
    const tSz = theme === 'aram' ? 14 : 9.5;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.kind !== 'turret') continue;
      const px = mapX(u.x);
      const py = mapY(u.z);
      const icon = u.team === 'blue' ? this.blueTowerIcon : this.redTowerIcon;
      if (icon) {
        ctx.drawImage(icon, px - tSz * 0.5, py - tSz * 0.55, tSz, tSz * 1.08);
      } else {
        ctx.fillStyle = u.team === 'blue' ? '#38bdf8' : '#ef4444';
        ctx.fillRect(px - 3, py - 3, 6, 6);
      }
    }

    // 6. Official Circular Champion Portraits (Dead X markers first, then AI Heroes, Player Hero on top!)
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.kind !== 'hero' || !u.dead) continue;
      const px = mapX(u.x);
      const py = mapY(u.z);
      if (this.champDeadLoaded) {
        ctx.save();
        ctx.globalAlpha = 0.82;
        ctx.drawImage(this.champDeadImg, px - 5.5, py - 5.5, 11, 11);
        ctx.restore();
      }
    }
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.kind !== 'hero' || u.isPlayer || u.dead) continue;
      const px = mapX(u.x);
      const py = mapY(u.z);
      const portrait = u.heroId ? this.portraitCache.get(`${u.heroId}_${u.team}`) : undefined;
      if (portrait) {
        ctx.drawImage(portrait, px - 6.5, py - 6.5, 13, 13);
      } else {
        ctx.fillStyle = u.team === 'blue' ? '#38bdf8' : '#f43f5e';
        ctx.strokeStyle = '#091428';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(px, py, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.kind !== 'hero' || !u.isPlayer || u.dead) continue;
      const px = mapX(u.x);
      const py = mapY(u.z);
      const portrait = u.heroId ? this.portraitCache.get(`${u.heroId}_self`) : undefined;
      if (portrait) {
        ctx.drawImage(portrait, px - 8, py - 8, 16, 16);
      } else {
        ctx.fillStyle = '#2ec46c';
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(px, py, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // 7. Expanding Official CommunityDragon Tactical Ping Ripples & Icons
    if (pings && pings.length > 0) {
      const pingColors: Record<PingKind, string> = {
        attack: '#ef4444',
        retreat: '#facc15',
        omw: '#38bdf8',
        assist: '#4ade80',
      };
      ctx.save();
      for (let i = 0; i < pings.length; i++) {
        const pg = pings[i];
        const t = Math.min(1, pg.age / Math.max(0.1, pg.duration));
        const px = mapX(pg.x);
        const py = mapY(pg.z);
        const pulse = (pg.age * 1.4) % 1;
        ctx.strokeStyle = pingColors[pg.kind];
        ctx.globalAlpha = Math.max(0, (1 - t) * (1 - pulse * 0.6));
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(px, py, 4 + pulse * 14, 0, Math.PI * 2);
        ctx.stroke();

        if (this.pingLoaded[pg.kind]) {
          ctx.globalAlpha = Math.max(0, 1 - t * 0.85);
          ctx.drawImage(this.pingImgs[pg.kind], px - 6.5, py - 6.5, 13, 13);
        }
      }
      ctx.restore();
    }

    // 8. Crisp White Camera Frustum Frame (shows live camera peek position!)
    if (cameraFocus && theme === 'mid') {
      const cx = mapX(cameraFocus.x);
      const cy = mapY(cameraFocus.z);
      const bw = 24;
      const bh = 15;
      ctx.save();
      ctx.strokeStyle = this.draggingPeek ? '#fde047' : 'rgba(255, 255, 255, 0.78)';
      ctx.lineWidth = this.draggingPeek ? 1.8 : 1.2;
      ctx.strokeRect(
        Math.max(1, Math.min(w - bw - 1, cx - bw * 0.5)),
        Math.max(1, Math.min(h - bh - 1, cy - bh * 0.5)),
        bw,
        bh,
      );
      ctx.restore();
    }
  }
}
