import { LANE_HALF_LENGTH, SQRT1_2 } from '../config/constants';
import type { MapTheme, MinimapUnitDot } from '../types/game';

/**
 * Compact Hextech corner minimap backed by the official Summoner's Rift minimap texture
 * (./assets/world/map/sr_minimap.webp), plotting live heroes, turrets, and minion waves.
 */
export class MinimapOverlay {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly srImg = new Image();
  private srLoaded = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.srImg.onload = () => {
      this.srLoaded = true;
    };
    this.srImg.src = './assets/world/map/sr_minimap.webp';
  }

  public render(theme: MapTheme, units: readonly MinimapUnitDot[]): void {
    const w = this.canvas.width;
    const h = this.canvas.height;
    const ctx = this.ctx;

    ctx.clearRect(0, 0, w, h);

    // Rich Rift/Abyss backdrop
    ctx.fillStyle = theme === 'aram' ? '#091829' : '#0b191c';
    ctx.fillRect(0, 0, w, h);

    if (theme === 'aram') {
      // Diagonal Howling Abyss bridge silhouette
      ctx.save();
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.35)';
      ctx.lineWidth = w * 0.24;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(w * 0.12, h * 0.88);
      ctx.lineTo(w * 0.88, h * 0.12);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.65)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(w * 0.12, h * 0.88);
      ctx.lineTo(w * 0.88, h * 0.12);
      ctx.stroke();
      ctx.restore();
    } else if (this.srLoaded) {
      // Draw official Summoner's Rift minimap cleanly zoomed slightly onto the mid corridor
      ctx.save();
      ctx.globalAlpha = 0.92;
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

    // World range: diagonal mid lane spans x,z in [-26, +26] (since LANE_HALF_LENGTH * SQRT1_2 ≈ 25.5)
    const span = LANE_HALF_LENGTH * SQRT1_2 * 1.18;
    const mapX = (wx: number) => ((wx / span) * 0.44 + 0.5) * w;
    const mapY = (wz: number) => ((wz / span) * 0.44 + 0.5) * h;

    // Draw minions first, then turrets, then heroes on top
    for (const u of units) {
      if (u.kind !== 'minion') continue;
      const px = mapX(u.x);
      const py = mapY(u.z);
      ctx.fillStyle = u.team === 'blue' ? '#60a5fa' : '#f87171';
      ctx.beginPath();
      ctx.arc(px, py, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const u of units) {
      if (u.kind !== 'turret') continue;
      const px = mapX(u.x);
      const py = mapY(u.z);
      ctx.fillStyle = u.team === 'blue' ? '#38bdf8' : '#ef4444';
      ctx.strokeStyle = '#091428';
      ctx.lineWidth = 1.5;
      ctx.fillRect(px - 4.5, py - 4.5, 9, 9);
      ctx.strokeRect(px - 4.5, py - 4.5, 9, 9);
    }

    for (const u of units) {
      if (u.kind !== 'hero') continue;
      const px = mapX(u.x);
      const py = mapY(u.z);
      ctx.fillStyle = u.team === 'blue' ? '#0ac8b9' : '#f43f5e';
      ctx.strokeStyle = '#f0e6d2';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
}
