import { LANE_HALF_LENGTH, SQRT1_2 } from '../config/constants';
import { riftWorldToUv } from '../config/riftMap';
import { HERO_LIST } from '../heroes/heroRegistry';
import type { HeroId } from '../types/hero';
import type { MapTheme, MinimapUnitDot } from '../types/game';

/**
 * Authentic Wild Rift corner minimap backed 100% by official Riot textures:
 * - Full 3-Lane Summoner's Rift: ./assets/world/map/sr_minimap.webp (1:1 UV mapped!)
 * - Howling Abyss (ARAM): ./assets/world/map/aram_minimap.webp
 * - Official Riot Minimap icons for Turrets (tower.png), Inhibitors (inhibitor.png), Nexuses (nexus.png)
 * - Cached circular Official Riot Champion Portraits for all 10 Heroes (zero per-frame allocations!)
 */
export class MinimapOverlay {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly backdropCanvas: HTMLCanvasElement;
  private readonly backdropCtx: CanvasRenderingContext2D;

  private readonly srImg = new Image();
  private readonly aramImg = new Image();
  private readonly towerImg = new Image();
  private readonly inhibImg = new Image();
  private readonly nexusImg = new Image();
  private srLoaded = false;
  private aramLoaded = false;
  private cachedTheme: MapTheme | null = null;
  private backdropDirty = true;

  private blueTowerIcon: HTMLCanvasElement | null = null;
  private redTowerIcon: HTMLCanvasElement | null = null;
  private blueInhibIcon: HTMLCanvasElement | null = null;
  private redInhibIcon: HTMLCanvasElement | null = null;
  private blueNexusIcon: HTMLCanvasElement | null = null;
  private redNexusIcon: HTMLCanvasElement | null = null;

  /** Pre-clipped circular offscreen official Riot hero portraits keyed by `${heroId}_${tone}` */
  private readonly portraitCache = new Map<string, HTMLCanvasElement>();
  private readonly heroRawImgs = new Map<HeroId, HTMLImageElement>();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.backdropCanvas = document.createElement('canvas');
    this.backdropCanvas.width = canvas.width;
    this.backdropCanvas.height = canvas.height;
    this.backdropCtx = this.backdropCanvas.getContext('2d')!;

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
      this.blueTowerIcon = this.buildTintedIcon(this.towerImg, '#38bdf8', 20);
      this.redTowerIcon = this.buildTintedIcon(this.towerImg, '#f43f5e', 20);
    };
    this.towerImg.src = './assets/ui/minimap/tower.png';

    this.inhibImg.onload = () => {
      this.blueInhibIcon = this.buildTintedIcon(this.inhibImg, '#38bdf8', 18);
      this.redInhibIcon = this.buildTintedIcon(this.inhibImg, '#f43f5e', 18);
    };
    this.inhibImg.src = './assets/ui/minimap/inhibitor.png';

    this.nexusImg.onload = () => {
      this.blueNexusIcon = this.buildTintedIcon(this.nexusImg, '#38bdf8', 22);
      this.redNexusIcon = this.buildTintedIcon(this.nexusImg, '#f43f5e', 22);
    };
    this.nexusImg.src = './assets/ui/minimap/nexus.png';

    // Preload all 10 official Riot hero avatars for crisp circular minimap portraits
    for (const h of HERO_LIST) {
      const img = new Image();
      img.onload = () => {
        this.heroRawImgs.set(h.id, img);
        this.portraitCache.set(`${h.id}_self`, this.buildCirclePortrait(img, '#fef08a', '#2ec46c', 22));
        this.portraitCache.set(`${h.id}_blue`, this.buildCirclePortrait(img, '#38bdf8', '#091428', 18));
        this.portraitCache.set(`${h.id}_red`, this.buildCirclePortrait(img, '#f43f5e', '#1a060a', 18));
      };
      img.src = h.avatarPath;
    }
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
    // Slight zoom to trim Riot's black avatar border nicely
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

    if (theme === 'aram') {
      if (this.aramLoaded) {
        ctx.save();
        ctx.globalAlpha = 0.94;
        ctx.drawImage(this.aramImg, 0, 0, w, h);
        ctx.restore();
      }
    } else if (this.srLoaded) {
      ctx.save();
      ctx.globalAlpha = 0.96;
      ctx.drawImage(this.srImg, 0, 0, w, h);
      ctx.restore();
    }

    this.cachedTheme = theme;
    this.backdropDirty = false;
  }

  public render(
    theme: MapTheme,
    units: readonly MinimapUnitDot[],
    guidePath?: readonly { x: number; z: number }[],
  ): void {
    if (this.backdropDirty || this.cachedTheme !== theme) {
      this.rebuildBackdrop(theme);
    }

    const w = this.canvas.width;
    const h = this.canvas.height;
    const ctx = this.ctx;

    ctx.drawImage(this.backdropCanvas, 0, 0);

    const aramSpan = LANE_HALF_LENGTH * SQRT1_2 * 1.18;
    const mapX = (wx: number) =>
      theme === 'aram' ? ((wx / aramSpan) * 0.44 + 0.5) * w : riftWorldToUv(wx, 0).u * w;
    const mapY = (wz: number) =>
      theme === 'aram' ? ((wz / aramSpan) * 0.44 + 0.5) * h : riftWorldToUv(0, wz).v * h;

    // 0. Glowing golden Lane Guidance Line on minimap while player walks to chosen lane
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

    // 1. 3-Lane Minions
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.kind !== 'minion') continue;
      ctx.fillStyle = u.team === 'blue' ? '#60a5fa' : '#f87171';
      ctx.beginPath();
      ctx.arc(mapX(u.x), mapY(u.z), 1.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Official Riot Inhibitor & Nexus Minimap Icons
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

    // 3. Official Riot Turret Minimap Icons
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

    // 4. Official Circular Champion Portraits (AI Heroes first, Player Hero on top!)
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.kind !== 'hero' || u.isPlayer) continue;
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
      if (u.kind !== 'hero' || !u.isPlayer) continue;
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
  }
}
