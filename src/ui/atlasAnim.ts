/**
 * 原版 UiElementEffectAnimationData：从图集第一帧 UV 起，按行排列的逐帧动画。
 * 只换 crop，不改模拟状态。
 */
import { Icon, type UiLayer, type Rect } from './ui';

export type AtlasAnimSpec = {
  uv: number[];
  frames: number;
  fps: number;
  framesPerRow: number;
  atlasSize: number;
};

export class AtlasAnim {
  icon: Icon;
  playing = false;
  private t0 = 0;

  constructor(ui: UiLayer, rect: Rect, z: number, url: string, private spec: AtlasAnimSpec) {
    this.icon = new Icon(ui, rect, url, z, { crop: this.crop(0) });
    this.icon.setVisible(false);
  }

  private crop(i: number): [number, number, number, number] {
    const { uv, framesPerRow, atlasSize } = this.spec;
    const fw = uv[2] - uv[0], fh = uv[3] - uv[1];
    const col = i % framesPerRow, row = Math.floor(i / framesPerRow);
    const x0 = uv[0] + col * fw, y0 = uv[1] + row * fh;
    return [x0 / atlasSize, y0 / atlasSize, (x0 + fw) / atlasSize, (y0 + fh) / atlasSize];
  }

  play(now: number) {
    this.playing = true;
    this.t0 = now;
    this.setFrame(0);
    this.icon.setVisible(true);
  }

  update(now: number) {
    if (!this.playing) return;
    const i = Math.floor((now - this.t0) * this.spec.fps);
    if (i >= this.spec.frames) { this.playing = false; this.icon.setVisible(false); return; }
    this.setFrame(i);
  }

  private setFrame(i: number) {
    this.icon.opts.crop = this.crop(Math.max(0, i));
    this.icon.layout(this.icon.rect);
  }

  setVisible(v: boolean) { if (!v) this.playing = false; this.icon.setVisible(v); }
}
