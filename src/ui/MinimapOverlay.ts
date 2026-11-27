import { LANE_HALF_LENGTH, SQRT1_2 } from '../config/constants';
import { riftWorldToUv } from '../config/riftMap';
import type { MapTheme, MinimapUnitDot } from '../types/game';

/**
 * Compact Hextech corner minimap backed by official Riot minimap textures:
 * - Full 3-Lane Summoner's Rift: ./assets/world/map/sr_minimap.webp (1:1 UV mapped!)
 * - Howling Abyss (ARAM): ./assets/world/map/aram_minimap.webp
 * - Renders ALL 16 Turrets, 6 Inhibitors, 2 Nexuses, 3-lane Minions, 10 Heroes,
 *   AND the glowing Lane Guidance Route from Fountain to the player's chosen lane!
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
    const sz = 20;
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
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.35)';
        ctx.lineWidth = w * 0.24;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(w * 0.12, h * 0.88);
        ctx.lineTo(w * 0.88, h * 0.12);
        ctx.stroke();
      }
    } else if (this.srLoaded) {
      ctx.save();
      ctx.globalAlpha = 0.96;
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
      ctx.arc(mapX(u.x), mapY(u.z), 1.7, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Inhibitors & Nexuses
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.kind !== 'inhibitor' && u.kind !== 'nexus') continue;
      const px = mapX(u.x);
      const py = mapY(u.z);
      const isNex = u.kind === 'nexus';
      ctx.fillStyle = u.team === 'blue' ? '#38bdf8' : '#f43f5e';
      ctx.strokeStyle = '#091428';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(px, py, isNex ? 5.2 : 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // 3. Official Turret Icons
    const tSz = theme === 'aram' ? 14 : 9.5;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.kind !== 'turret') continue;
      const px = mapX(u.x);
      const py = mapY(u.z);
      const icon = u.team === 'blue' ? this.blueTowerIcon : this.redTowerIcon;
      if (this.towerLoaded && icon) {
        ctx.drawImage(icon, px - tSz * 0.5, py - tSz * 0.55, tSz, tSz * 1.08);
      } else {
        ctx.fillStyle = u.team === 'blue' ? '#38bdf8' : '#ef4444';
        ctx.fillRect(px - 3, py - 3, 6, 6);
      }
    }

    // 4. AI Heroes first, Player Hero on very top with bright gold/cyan ring!
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.kind !== 'hero' || u.isPlayer) continue;
      const px = mapX(u.x);
      const py = mapY(u.z);
      ctx.fillStyle = u.team === 'blue' ? '#38bdf8' : '#f43f5e';
      ctx.strokeStyle = '#091428';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px, py, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.kind !== 'hero' || !u.isPlayer) continue;
      const px = mapX(u.x);
      const py = mapY(u.z);
      ctx.fillStyle = '#2ec46c';
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(px, py, 4.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
}
