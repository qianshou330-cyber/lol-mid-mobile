import { LANE_HALF_LENGTH, SQRT1_2 } from '../config/constants';
import type { MapTheme, MinimapUnitDot } from '../types/game';

/**
 * Compact Hextech corner minimap backed by official Riot minimap textures:
 * - Summoner's Rift: ./assets/world/map/sr_minimap.webp
 * - Howling Abyss (ARAM): ./assets/world/map/aram_minimap.webp
 * - Official Minimap Tower icon: ./assets/ui/minimap/tower.png
 *
 * Pre-renders the static map backdrop onto an offscreen canvas once per theme
 * so live 10Hz updates perform only a fast single blit + unit dots.
 */
export class MinimapOverlay {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly backdropCanvas: HTMLCanvasElement;
  private readonly backdropCtx: CanvasRenderingContext2D;

  private readonly srImg = new Image();
  private readonly aramImg = new Image();
  private readonly towerImg = new Image();
  private srLoaded = false;
  private aramLoaded = false;
  private towerLoaded = false;
  private cachedTheme: MapTheme | null = null;
  private backdropDirty = true;

  private blueTowerIcon: HTMLCanvasElement | null = null;
  private redTowerIcon: HTMLCanvasElement | null = null;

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
      this.towerLoaded = true;
      this.blueTowerIcon = this.buildTintedTower('#38bdf8');
      this.redTowerIcon = this.buildTintedTower('#f43f5e');
    };
    this.towerImg.src = './assets/ui/minimap/tower.png';
  }

  private buildTintedTower(tint: string): HTMLCanvasElement {
    const sz = 24;
    const c = document.createElement('canvas');
    c.width = sz;
    c.height = sz;
    const g = c.getContext('2d')!;
    g.drawImage(this.towerImg, 0, 0, sz, sz);
    g.globalCompositeOperation = 'multiply';
    g.fillStyle = tint;
    g.fillRect(0, 0, sz, sz);
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(this.towerImg, 0, 0, sz, sz);
    g.globalCompositeOperation = 'source-over';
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
      } else {
        ctx.save();
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.35)';
        ctx.lineWidth = w * 0.24;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(w * 0.12, h * 0.88);
        ctx.lineTo(w * 0.88, h * 0.12);
        ctx.stroke();
        ctx.restore();
      }
    } else if (this.srLoaded) {
      ctx.save();
      ctx.globalAlpha = 0.94;
      ctx.drawImage(this.srImg, 0, 0, w, h);
      ctx.restore();
    } else {
      ctx.strokeStyle = 'rgba(200, 170, 110, 0.35)';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(w * 0.12, h * 0.88);
      ctx.lineTo(w * 0.88, h * 0.12);
      ctx.stroke();
    }

    this.cachedTheme = theme;
    this.backdropDirty = false;
  }

  public render(theme: MapTheme, units: readonly MinimapUnitDot[]): void {
    if (this.backdropDirty || this.cachedTheme !== theme) {
      this.rebuildBackdrop(theme);
    }

    const w = this.canvas.width;
    const h = this.canvas.height;
    const ctx = this.ctx;

    // Single fast GPU blit of the cached official map backdrop
    ctx.drawImage(this.backdropCanvas, 0, 0);

    const span = LANE_HALF_LENGTH * SQRT1_2 * 1.18;
    const mapX = (wx: number) => ((wx / span) * 0.44 + 0.5) * w;
    const mapY = (wz: number) => ((wz / span) * 0.44 + 0.5) * h;

    // 1. Minions
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.kind !== 'minion') continue;
      ctx.fillStyle = u.team === 'blue' ? '#60a5fa' : '#f87171';
      ctx.beginPath();
      ctx.arc(mapX(u.x), mapY(u.z), 2.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Official Turret Icons
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.kind !== 'turret') continue;
      const px = mapX(u.x);
      const py = mapY(u.z);
      const icon = u.team === 'blue' ? this.blueTowerIcon : this.redTowerIcon;
      if (this.towerLoaded && icon) {
        ctx.drawImage(icon, px - 7, py - 8, 14, 15);
      } else {
        ctx.fillStyle = u.team === 'blue' ? '#38bdf8' : '#ef4444';
        ctx.strokeStyle = '#091428';
        ctx.lineWidth = 1.5;
        ctx.fillRect(px - 4.5, py - 4.5, 9, 9);
        ctx.strokeRect(px - 4.5, py - 4.5, 9, 9);
      }
    }

    // 3. Heroes on top
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.kind !== 'hero') continue;
      const px = mapX(u.x);
      const py = mapY(u.z);
      ctx.fillStyle = u.team === 'blue' ? '#0ac8b9' : '#f43f5e';
      ctx.strokeStyle = '#f0e6d2';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, 5.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
}
