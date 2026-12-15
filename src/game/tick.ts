/** 游戏逻辑层（纯逻辑，不 import three）。M0 只放固定步长时钟，M1 起在这里写系统。 */
export const TICK_HZ = 30;
export class FixedTicker {
  private acc = 0; tick = 0;
  constructor(private step: (tick: number) => void, readonly dt = 1 / TICK_HZ) {}
  /** 推进真实时间，返回插值系数 alpha（渲染层用） */
  advance(seconds: number): number {
    this.acc += Math.min(seconds, 0.25);
    while (this.acc >= this.dt) { this.step(this.tick++); this.acc -= this.dt; }
    return this.acc / this.dt;
  }
}
